import OpenAI from 'openai';
import type { FastifyInstance } from 'fastify';
import { type Currency, formatMoney, SendAiMessageSchema } from '@mystery-claus/shared';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth } from '../auth/auth.middleware.js';
import {
  extractUrlsFromText,
  parseMarketplaceUrl,
  type ParsedMarketplaceProduct,
} from '../marketplace/marketplace.service.js';

function createDeepSeekClient(): OpenAI | null {
  if (!env.DEEPSEEK_API_KEY) return null;
  return new OpenAI({
    apiKey: env.DEEPSEEK_API_KEY,
    baseURL: env.DEEPSEEK_BASE_URL,
  });
}

function buildKaspiSearchUrl(query: string): string {
  return `https://kaspi.kz/shop/search/?text=${encodeURIComponent(query)}`;
}

function buildWbSearchUrl(query: string): string {
  return `https://www.wildberries.ru/catalog/0/search.aspx?search=${encodeURIComponent(query)}`;
}

function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Ignore invalid URL
  }
  return null;
}

export async function registerAiRoutes(app: FastifyInstance): Promise<void> {
  // Get AI Wishlist chat history
  app.get<{ Params: { id: string } }>(
    '/api/groups/:id/ai-wishlist/messages',
    { preHandler: [requireAuth] },
    async (request) => {
      const member = await prisma.groupMember.findUnique({
        where: {
          groupId_userId: { groupId: request.params.id, userId: request.currentUser!.id },
        },
        include: {
          wishlist: {
            include: {
              aiMessages: { orderBy: { createdAt: 'asc' } },
            },
          },
        },
      });

      if (!member) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      return {
        messages: (member.wishlist?.aiMessages ?? []).map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          createdAt: m.createdAt.toISOString(),
        })),
      };
    },
  );

  // Send message to DeepSeek Wishlist Assistant (auto-parses Kaspi/WB/Ozon URLs & pins items!)
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/ai-wishlist/messages',
    { preHandler: [requireAuth] },
    async (request) => {
      const { content } = SendAiMessageSchema.parse(request.body);
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const member = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: {
          group: true,
          wishlist: {
            include: {
              items: { orderBy: { createdAt: 'desc' } },
              aiMessages: { orderBy: { createdAt: 'desc' }, take: 20 },
            },
          },
        },
      });

      if (!member) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      const wishlist =
        member.wishlist ??
        (await prisma.wishlist.create({
          data: { memberId: member.id },
          include: { items: true, aiMessages: true },
        }));

      const groupCurrency = member.group.currency as Currency;
      const budgetFormatted = formatMoney(member.group.budgetAmount, groupCurrency);

      // Persist user message
      const userMsg = await prisma.aiChatMessage.create({
        data: {
          wishlistId: wishlist.id,
          role: 'user',
          content,
        },
      });

      // Automatically detect & parse any Kaspi / WB / Ozon / store URLs in the user's message
      const urls = extractUrlsFromText(content);
      const parsedProducts: ParsedMarketplaceProduct[] = [];
      for (const u of urls) {
        try {
          const parsed = await parseMarketplaceUrl(u, groupCurrency);
          parsedProducts.push(parsed);
        } catch {
          // Ignore invalid URLs
        }
      }

      const pinnedItems: Array<{ id: string; title: string; price: number | null }> = [];
      const client = createDeepSeekClient();

      // Fallback mode if DEEPSEEK_API_KEY is not configured yet: still pin links & evaluate budget!
      if (!client) {
        let replyText = '';
        if (parsedProducts.length > 0) {
          for (const p of parsedProducts) {
            const fitsBudget =
              p.price !== null ? p.price <= member.group.budgetAmount : null;
            const created = await prisma.wishlistItem.create({
              data: {
                wishlistId: wishlist.id,
                title: p.title,
                url: p.url,
                imageUrl: p.imageUrl,
                price: p.price,
                currency: p.currency,
                marketplace: p.marketplace,
                fitsBudget,
                comment: 'Закреплено из ссылки в чате',
              },
            });
            pinnedItems.push({ id: created.id, title: created.title, price: created.price });
          }

          const summary = parsedProducts
            .map((p) => {
              const priceStr = p.price
                ? formatMoney(p.price, p.currency)
                : 'цена не определена автоматически';
              const budgetNote =
                p.price !== null
                  ? p.price <= member.group.budgetAmount
                    ? '✅ укладывается в бюджет'
                    : `⚠️ превышает бюджет группы (${budgetFormatted})`
                  : 'ℹ️ проверь цену на странице магазина';
              return `• **${p.title}** (${priceStr}) — ${budgetNote}`;
            })
            .join('\n');

          replyText = `Закрепил товар(ы) по ссылке в твоём вишлисте:\n${summary}`;
        } else {
          const searchLink = buildKaspiSearchUrl(content.slice(0, 60));
          replyText = `Я получил твоё пожелание! Бюджет этой группы — **${budgetFormatted}**.\n\nПосмотри подходящие варианты на Kaspi Магазине: ${searchLink} и просто скинь мне ссылку сюда — я сразу закреплю товар в твоём вишлисте!`;
        }

        const assistantMsg = await prisma.aiChatMessage.create({
          data: {
            wishlistId: wishlist.id,
            role: 'assistant',
            content: replyText,
          },
        });

        return {
          userMessage: userMsg,
          assistantMessage: assistantMsg,
          pinnedItems,
        };
      }

      // Build rich system context for DeepSeek
      const parsedContext =
        parsedProducts.length > 0
          ? `\n\nРаспознанные ссылки из последнего сообщения пользователя:\n${JSON.stringify(parsedProducts, null, 2)}\nОбязательно оцени попадание в бюджет и закрепи товар(ы) через tool \`pin_wishlist_item\`, если пользователь прислал ссылку на желаемый подарок.`
          : '';

      const systemPrompt = `Ты — дружелюбный, объективный новогодний ИИ-ассистент Mystery Claus («Тайный Санта»).
Твоя задача: помочь участнику составить идеальный, реалистичный вишлист для его Тайного Санты.

Параметры группы:
- Название: ${member.group.title}
- Бюджет подарка: ${budgetFormatted} (число: ${member.group.budgetAmount} ${groupCurrency})
- Текущие позиции вишлиста: ${JSON.stringify(wishlist.items.map((i) => ({ title: i.title, price: i.price })))}
- Что точно не дарить: ${wishlist.antiWishlist || 'не указано'}
- Размеры: ${wishlist.sizes || 'не указано'}

Правила:
1. Всегда объективно оценивай, укладываются ли пожелания в бюджет ${budgetFormatted}. Если дороже — честно скажи и предложи 2–3 крутые альтернативы в рамках бюджета.
2. Помогай подбирать товары на Kaspi Магазине (и WB/Ozon). Давай прямые ссылки поиска на Kaspi в формате https://kaspi.kz/shop/search/?text=<запрос> и честно уточняй, что цена и сроки доставки ориентировочные, пока пользователь не скинет конкретную ссылку товара.
3. Если пользователь прислал ссылку (Kaspi, WB, Ozon и др.) или подтвердил конкретный товар — ОБЯЗАТЕЛЬНО вызови инструмент \`pin_wishlist_item\`, чтобы закрепить товар в вишлисте.
4. Если пользователь назвал размеры, интересы или что точно НЕ дарить — вызови инструмент \`update_wishlist_details\`.
5. Отвечай кратко, по делу и празднично на языке пользователя.${parsedContext}`;

      const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
        {
          type: 'function',
          function: {
            name: 'pin_wishlist_item',
            description: 'Закрепить конкретный товар или идею подарка в вишлисте пользователя',
            parameters: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Название товара' },
                price: { type: 'number', description: 'Ориентировочная или точная цена' },
                url: { type: 'string', description: 'Ссылка на товар или поиск Kaspi/WB/Ozon' },
                imageUrl: { type: 'string', description: 'URL фото товара, если есть' },
                marketplace: {
                  type: 'string',
                  enum: ['kaspi', 'wildberries', 'ozon', 'other'],
                },
                comment: { type: 'string', description: 'Короткий комментарий / размер / цвет' },
              },
              required: ['title'],
            },
          },
        },
        {
          type: 'function',
          function: {
            name: 'update_wishlist_details',
            description: 'Обновить общие поля вишлиста: что точно не дарить, размеры, заметки об интересах',
            parameters: {
              type: 'object',
              properties: {
                antiWishlist: { type: 'string' },
                sizes: { type: 'string' },
                notes: { type: 'string' },
              },
            },
          },
        },
      ];

      const history: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
        { role: 'system', content: systemPrompt },
        ...[...wishlist.aiMessages].reverse().map((m) => ({
          role: m.role as 'user' | 'assistant',
          content: m.content,
        })),
        { role: 'user', content },
      ];

      let replyText = '';
      try {
        const completion = await client.chat.completions.create({
          model: env.DEEPSEEK_MODEL,
          messages: history,
          tools,
          temperature: 0.7,
        });

        const firstMsg = completion.choices[0]?.message;

        if (firstMsg?.tool_calls && firstMsg.tool_calls.length > 0) {
          const toolResults: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];

          for (const call of firstMsg.tool_calls) {
            if (call.type !== 'function') continue;
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(call.function.arguments || '{}');
            } catch {
              args = {};
            }

            if (call.function.name === 'pin_wishlist_item' && typeof args.title === 'string') {
              const price =
                typeof args.price === 'number' && Number.isFinite(args.price)
                  ? Math.round(args.price)
                  : null;
              const fitsBudget = price !== null ? price <= member.group.budgetAmount : null;
              const created = await prisma.wishlistItem.create({
                data: {
                  wishlistId: wishlist.id,
                  title: args.title.slice(0, 190),
                  price,
                  currency: groupCurrency,
                  url: sanitizeHttpUrl(args.url),
                  imageUrl: sanitizeHttpUrl(args.imageUrl),
                  marketplace: typeof args.marketplace === 'string' ? args.marketplace : 'kaspi',
                  comment: typeof args.comment === 'string' ? args.comment : null,
                  fitsBudget,
                },
              });
              pinnedItems.push({ id: created.id, title: created.title, price: created.price });
              toolResults.push({
                role: 'tool',
                tool_call_id: call.id,
                content: JSON.stringify({ pinned: true, id: created.id, fitsBudget }),
              });
            } else if (call.function.name === 'update_wishlist_details') {
              await prisma.wishlist.update({
                where: { id: wishlist.id },
                data: {
                  ...(typeof args.antiWishlist === 'string'
                    ? { antiWishlist: args.antiWishlist }
                    : {}),
                  ...(typeof args.sizes === 'string' ? { sizes: args.sizes } : {}),
                  ...(typeof args.notes === 'string' ? { notes: args.notes } : {}),
                },
              });
              toolResults.push({
                role: 'tool',
                tool_call_id: call.id,
                content: JSON.stringify({ updated: true }),
              });
            } else {
              toolResults.push({
                role: 'tool',
                tool_call_id: call.id,
                content: JSON.stringify({ skipped: true }),
              });
            }
          }

          const followUp = await client.chat.completions.create({
            model: env.DEEPSEEK_MODEL,
            messages: [...history, firstMsg, ...toolResults],
            temperature: 0.7,
          });
          replyText =
            followUp.choices[0]?.message?.content ||
            'Обновил твой вишлист! Можешь добавить ещё пожелания или скинуть ссылку с Kaspi/WB/Ozon.';
        } else {
          replyText = firstMsg?.content || 'Расскажи подробнее, что бы ты хотел получить!';
        }
      } catch (err) {
        app.log.error(err, '[DeepSeek] AI chat error');
        replyText =
          'Не удалось связаться с DeepSeek прямо сейчас. Вы можете добавить товары вручную или по ссылке выше!';
      }

      const assistantMsg = await prisma.aiChatMessage.create({
        data: {
          wishlistId: wishlist.id,
          role: 'assistant',
          content: replyText,
        },
      });

      return {
        userMessage: userMsg,
        assistantMessage: assistantMsg,
        pinnedItems,
      };
    },
  );

  // AI Gift Ideas for the GIVER (based on their assigned receiver's wishlist & budget)
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/ai-gift-ideas',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: true },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      const assignment = await prisma.assignment.findUnique({
        where: { giverMemberId: myMember.id },
        include: {
          receiverMember: {
            include: {
              user: { select: { displayName: true } },
              wishlist: { include: { items: true } },
            },
          },
        },
      });

      if (!assignment) {
        throw new AppError(400, 'NOT_DRAWN', 'Жеребьёвка ещё не проведена');
      }

      const w = assignment.receiverMember.wishlist;
      const currency = myMember.group.currency as Currency;
      const budget = myMember.group.budgetAmount;
      const client = createDeepSeekClient();

      if (!client) {
        const baseIdea = w?.items[0]?.title || 'Новогодний подарочный набор';
        return {
          ideas: [
            {
              title: `${baseIdea} (или стильный аналог)`,
              approxPrice: formatMoney(Math.round(budget * 0.85), currency),
              reason: 'Основано на вишлисте получателя и бюджете группы',
              kaspiSearchUrl: buildKaspiSearchUrl(baseIdea),
              wbSearchUrl: buildWbSearchUrl(baseIdea),
            },
            {
              title: 'Премиальный термостакан + ароматный кофе/чай',
              approxPrice: formatMoney(Math.round(budget * 0.7), currency),
              reason: 'Универсальный уютный зимний подарок в рамках бюджета',
              kaspiSearchUrl: buildKaspiSearchUrl('термокружка подарочная'),
              wbSearchUrl: buildWbSearchUrl('термокружка подарочная'),
            },
            {
              title: 'Настольная игра или уютный плед',
              approxPrice: formatMoney(Math.round(budget * 0.8), currency),
              reason: 'Отлично подходит для зимних вечеров',
              kaspiSearchUrl: buildKaspiSearchUrl('настольная игра подарок'),
              wbSearchUrl: buildWbSearchUrl('настольная игра подарок'),
            },
          ],
        };
      }

      const prompt = `Придумай 4 конкретные идеи новогоднего подарка для участника «${assignment.receiverMember.user.displayName}».
Бюджет: строго до ${formatMoney(budget, currency)}.
Вишлист: ${JSON.stringify(w?.items.map((i) => ({ title: i.title, comment: i.comment, price: i.price })) || [])}
Интересы/заметки: ${w?.notes || 'не указано'}
Размеры: ${w?.sizes || 'не указано'}
Что точно НЕ дарить: ${w?.antiWishlist || 'нет ограничений'}

Верни строго JSON-объект вида:
{ "ideas": [ { "title": "...", "approxPrice": "...", "reason": "...", "searchQuery": "..." } ] }`;

      try {
        const completion = await client.chat.completions.create({
          model: env.DEEPSEEK_MODEL,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'You are a helpful Secret Santa gift advisor. Output valid JSON only.' },
            { role: 'user', content: prompt },
          ],
          temperature: 0.8,
        });

        const parsed = JSON.parse(completion.choices[0]?.message?.content || '{"ideas":[]}') as {
          ideas?: Array<{
            title: string;
            approxPrice: string;
            reason: string;
            searchQuery?: string;
          }>;
        };

        return {
          ideas: (parsed.ideas || []).slice(0, 5).map((idea) => ({
            title: idea.title,
            approxPrice: idea.approxPrice,
            reason: idea.reason,
            kaspiSearchUrl: buildKaspiSearchUrl(idea.searchQuery || idea.title),
            wbSearchUrl: buildWbSearchUrl(idea.searchQuery || idea.title),
          })),
        };
      } catch (err) {
        app.log.error(err, '[DeepSeek] Gift ideas error');
        throw new AppError(502, 'AI_UNAVAILABLE', 'Не удалось получить идеи от DeepSeek');
      }
    },
  );
}
