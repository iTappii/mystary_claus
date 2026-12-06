import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Send,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { Currency, formatMoney } from '@mystery-claus/shared/constants';
import { apiRequest, getLocalizedErrorMessage, isSafeHttpUrl } from '../lib/api';
import { openExternalLink, triggerHaptic } from '../lib/telegram';

interface AiMessageDto {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

interface AiWishlistTabProps {
  groupId: string;
  budgetAmount: number;
  currency: Currency;
  onWishlistUpdated?: () => void;
  onGoToWishlist?: () => void;
}

const TRAILING_PUNCT_RE = /[.,;:!?)]+$/;

function stripLegacyDsml(raw: string): string {
  if (!raw || !/DSML/i.test(raw)) return raw;
  return raw
    .replace(
      /<\s*[|｜]+\s*DSML\s*[|｜]+\s*(?:function_)?calls\s*>[\s\S]*?(?:<\/\s*[|｜]+\s*DSML\s*[|｜]+\s*(?:function_)?calls\s*>|$)/gi,
      '',
    )
    .replace(/<\s*\/?\s*[|｜]+\s*DSML[\s\S]*?(?:>|$)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function renderFormattedInline(text: string, keyPrefix: string, isUserBubble: boolean): ReactNode[] {
  const tokenRe = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+|\*\*[^*]+\*\*)/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      const inner = token.slice(2, -2);
      nodes.push(
        <strong key={key} className="font-bold text-white">
          {renderFormattedInline(inner, `${key}-b`, isUserBubble)}
        </strong>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
        const [, label, href] = linkMatch;
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.preventDefault();
              openExternalLink(href);
            }}
            className={`inline-flex items-center gap-0.5 break-all underline underline-offset-2 ${
              isUserBubble
                ? 'text-amber-100 hover:text-white'
                : 'text-sky-300 hover:text-festive-gold'
            }`}
          >
            <span>{label}</span>
            <ExternalLink className="inline h-3 w-3 shrink-0" aria-hidden="true" />
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else {
      const trailingMatch = TRAILING_PUNCT_RE.exec(token);
      const cleanUrl = trailingMatch ? token.slice(0, -trailingMatch[0].length) : token;
      const trailing = trailingMatch ? trailingMatch[0] : '';

      if (isSafeHttpUrl(cleanUrl)) {
        nodes.push(
          <span key={key}>
            <a
              href={cleanUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternalLink(cleanUrl);
              }}
              className={`inline-flex items-center gap-0.5 break-all underline underline-offset-2 ${
                isUserBubble
                  ? 'text-amber-100 hover:text-white'
                  : 'text-sky-300 hover:text-festive-gold'
              }`}
            >
              <span>{cleanUrl}</span>
              <ExternalLink className="inline h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
            {trailing}
          </span>,
        );
      } else {
        nodes.push(token);
      }
    }

    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function ElfHelperSvg({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="elf-hat-grad" x1="18" y1="8" x2="78" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="52%" stopColor="#059669" />
          <stop offset="100%" stopColor="#065f46" />
        </linearGradient>
        <linearGradient id="elf-hat-band" x1="20" y1="42" x2="76" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="65%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
        <radialGradient id="elf-face-grad" cx="46%" cy="38%" r="60%">
          <stop offset="0%" stopColor="#ffe5cf" />
          <stop offset="72%" stopColor="#f8c8a2" />
          <stop offset="100%" stopColor="#e5a97c" />
        </radialGradient>
        <radialGradient id="elf-bell-grad" cx="35%" cy="30%" r="68%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="60%" stopColor="#f5c451" />
          <stop offset="100%" stopColor="#b45309" />
        </radialGradient>
        <linearGradient id="elf-collar-grad" x1="22" y1="74" x2="74" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="100%" stopColor="#991b1b" />
        </linearGradient>
      </defs>

      {/* Festive sparkles around the elf */}
      <path d="M13 24L15 28L19 30L15 32L13 36L11 32L7 30L11 28Z" fill="#fde047" opacity="0.9" />
      <circle cx="83" cy="36" r="2.2" fill="#fde047" opacity="0.85" />
      <circle cx="19" cy="14" r="1.7" fill="#6ee7b7" opacity="0.85" />

      {/* Pointed elf ears */}
      <path d="M24 57C14 54 11 49 12 46C16 45 22 48 26 52Z" fill="#f3bd93" stroke="#d99666" strokeWidth="1" />
      <path d="M72 57C82 54 85 49 84 46C80 45 74 48 70 52Z" fill="#f3bd93" stroke="#d99666" strokeWidth="1" />

      {/* Festive red tunic shoulders & zigzag elf collar */}
      <path d="M26 88C28 77 37 73 48 73C59 73 68 77 70 88H26Z" fill="url(#elf-collar-grad)" />
      <path
        d="M27 77L34 83L41 77L48 84L55 77L62 83L69 77L65 73H31L27 77Z"
        fill="#10b981"
        stroke="#047857"
        strokeWidth="0.9"
      />
      <circle cx="48" cy="83" r="2.4" fill="url(#elf-bell-grad)" />

      {/* Warm friendly face */}
      <ellipse cx="48" cy="59" rx="22" ry="19.5" fill="url(#elf-face-grad)" />

      {/* Soft chestnut bangs peeking under hat */}
      <path
        d="M29 48C33 44 39 43 44 47C47 43 53 43 57 47C61 44 65 45 67 49C62 48 58 49 54 51C50 48 45 48 41 51C36 49 32 49 29 48Z"
        fill="#7c4a26"
      />

      {/* Twinkling eyes */}
      <circle cx="39.5" cy="57.5" r="2.8" fill="#1e293b" />
      <circle cx="56.5" cy="57.5" r="2.8" fill="#1e293b" />
      <circle cx="40.5" cy="56.4" r="1" fill="#ffffff" />
      <circle cx="57.5" cy="56.4" r="1" fill="#ffffff" />

      {/* Rosy winter cheeks & cute nose */}
      <ellipse cx="33.5" cy="63" rx="4.2" ry="2.4" fill="#fb7185" opacity="0.45" />
      <ellipse cx="62.5" cy="63" rx="4.2" ry="2.4" fill="#fb7185" opacity="0.45" />
      <ellipse cx="48" cy="61" rx="2.3" ry="1.8" fill="#e59a6f" />

      {/* Warm happy smile */}
      <path
        d="M41.5 66C44 69.5 52 69.5 54.5 66"
        stroke="#7c2d12"
        strokeWidth="2.1"
        strokeLinecap="round"
      />

      {/* Tall tilted emerald elf hat */}
      <path
        d="M24 46C26 24 44 10 66 13C76 14 82 20 84 27C77 24 71 25 66 30C63 34 65 40 70 46H24Z"
        fill="url(#elf-hat-grad)"
      />
      {/* Red festive stripe on hat */}
      <path
        d="M30 37C41 31 54 31 66 36"
        stroke="#ef4444"
        strokeWidth="3.5"
        strokeLinecap="round"
        opacity="0.9"
      />
      {/* Golden jingle bell on hat tip */}
      <circle cx="84.5" cy="27.5" r="5" fill="url(#elf-bell-grad)" stroke="#92400e" strokeWidth="0.8" />
      <path d="M82 28.5C83.8 29.8 85.4 29.8 87 28.5" stroke="#78350f" strokeWidth="1" strokeLinecap="round" />

      {/* Fluffy white fur trim band */}
      <path
        d="M22 45C20 48 22 52 26 52C31 53 38 51 48 51C58 51 65 53 70 52C74 52 76 48 74 45C68 42 58 41 48 41C38 41 28 42 22 45Z"
        fill="url(#elf-hat-band)"
        stroke="#cbd5e1"
        strokeWidth="0.9"
      />
    </svg>
  );
}

export function AiWishlistTab({
  groupId,
  budgetAmount,
  currency,
  onWishlistUpdated,
  onGoToWishlist,
}: AiWishlistTabProps) {
  const { t, i18n } = useTranslation();
  const [messages, setMessages] = useState<AiMessageDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastTurnPinned, setLastTurnPinned] = useState(false);

  // Floating cloud notification ("облачко") that rises upward and fades out
  const [cloudNotice, setCloudNotice] = useState<{ id: number; text: string } | null>(null);
  const cloudTimerRef = useRef<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const formattedBudget = formatMoney(budgetAmount, currency, i18n.language);

  useEffect(() => {
    return () => {
      if (cloudTimerRef.current !== null) {
        window.clearTimeout(cloudTimerRef.current);
      }
    };
  }, []);

  const showFloatingCloud = useCallback((text: string) => {
    if (cloudTimerRef.current !== null) {
      window.clearTimeout(cloudTimerRef.current);
    }
    setCloudNotice({ id: Date.now(), text });
    cloudTimerRef.current = window.setTimeout(() => {
      setCloudNotice(null);
      cloudTimerRef.current = null;
    }, 2700);
  }, []);

  const loadMessages = useCallback(async () => {
    try {
      const res = await apiRequest<{ messages: AiMessageDto[] }>(
        `/api/groups/${groupId}/ai-wishlist/messages`,
      );
      setMessages(res.messages);
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'wishlist.loadError'));
    } finally {
      setLoading(false);
    }
  }, [groupId, t]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const sendPrompt = async (rawText: string, clearInput: boolean) => {
    const text = rawText.trim();
    if (!text || sending) return;
    if (clearInput) setInput('');
    setSending(true);
    setError(null);

    const tmpId = `tmp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: tmpId, role: 'user', content: text, createdAt: new Date().toISOString() },
    ]);

    try {
      const res = await apiRequest<{
        userMessage: AiMessageDto;
        assistantMessage: AiMessageDto;
        pinnedItems: Array<{ id: string; title: string }>;
      }>(`/api/groups/${groupId}/ai-wishlist/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
      });

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tmpId),
        res.userMessage,
        res.assistantMessage,
      ]);

      onWishlistUpdated?.();

      if (res.pinnedItems.length > 0) {
        setLastTurnPinned(true);
        triggerHaptic('success');
        const names = res.pinnedItems.map((i) => i.title).join(', ');
        showFloatingCloud(
          t('wishlist.pinnedToast', {
            items: names,
            defaultValue: `Товары добавлены в вишлист: ${names}`,
          }),
        );
      } else {
        setLastTurnPinned(false);
        triggerHaptic('light');
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tmpId));
      if (clearInput) setInput(text);
      setError(getLocalizedErrorMessage(err, t, 'wishlist.aiError'));
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await sendPrompt(input, true);
  };

  const starterSuggestions = [
    t('wishlist.aiPromptSuggestion1', {
      defaultValue: 'Люблю кофе, настолки и уютные вещи. Подбери идеи в бюджет!',
    }),
    t('wishlist.aiPromptSuggestion2', {
      defaultValue: 'Подбери полезные гаджеты и аксессуары на Kaspi в мой бюджет',
    }),
    t('wishlist.aiPromptSuggestion3', {
      defaultValue: 'Хочу подарок для спорта, путешествий или творчества',
    }),
  ];

  return (
    <div className="relative pt-5">
      {/* Cheerful Christmas Elf Helper peeking cleanly over the top-left edge of the AI chat */}
      <div className="pointer-events-none absolute -top-2.5 left-3.5 z-20">
        <ElfHelperSvg className="h-16 w-16 drop-shadow-[0_10px_14px_rgba(0,0,0,0.65)]" />
      </div>

      <div className="glass-card relative flex h-[calc(100dvh-152px)] min-h-[500px] max-h-[800px] flex-col overflow-hidden rounded-[26px]">
        {/* Clean 1-Row Elf Assistant Header Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-winter-950/65 px-3.5 py-2.5 pl-[80px]">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-xs font-extrabold text-white">
              {t('aiTab.elfTitle', { defaultValue: 'Эльф-вишлист' })}
            </span>
            <span className="rounded-full bg-festive-gold/15 px-2 py-0.5 text-[10px] font-bold text-festive-gold">
              {formattedBudget}
            </span>
          </div>

          {onGoToWishlist && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onGoToWishlist();
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-bold text-slate-200 transition hover:border-festive-gold/40 hover:text-festive-gold"
            >
              <span>{t('aiTab.viewWishlist', { defaultValue: 'Вишлист' })}</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>

      {/* Floating Cloud Notification ("облачко") that rises upward and fades out */}
      <div className="pointer-events-none absolute inset-x-3 top-14 z-30 flex justify-center">
        <AnimatePresence>
          {cloudNotice && (
            <motion.div
              key={cloudNotice.id}
              initial={{ opacity: 0, y: 14, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -44, scale: 0.96 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto flex max-w-[92%] items-center gap-2 rounded-full border border-emerald-300/45 bg-emerald-950/90 px-4 py-2 text-xs font-bold text-emerald-100 shadow-[0_12px_30px_-6px_rgba(16,185,129,0.55)] backdrop-blur-md"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span className="line-clamp-2 leading-snug">{cloudNotice.text}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mt-2 rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {/* Tall, Spacious Messages Stream */}
      <div className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-festive-gold" />
          </div>
        ) : (
          <>
            {/* Proactive Welcome Bubble */}
            <div className="flex justify-start">
              <div className="max-w-[90%] rounded-2xl rounded-bl-sm border border-festive-gold/20 bg-winter-800/90 px-3.5 py-2.5 text-xs leading-relaxed text-slate-100 shadow-sm">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-festive-gold">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{t('aiTab.welcomeBadge', { defaultValue: 'ИИ-помощник Тайного Санты' })}</span>
                </div>
                <p>
                  {t('aiTab.proactiveGreeting', {
                    budget: formattedBudget,
                    defaultValue:
                      'Привет! Давай составим твой идеальный вишлист в рамках бюджета {{budget}}. Расскажи о своих увлечениях, любимых вещах, размерах или скинь ссылки с Kaspi / WB / Ozon — я сам добавлю выбранные подарки в твой вишлист!',
                  })}
                </p>
              </div>
            </div>

            {messages.length === 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {starterSuggestions.map((suggestion, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendPrompt(suggestion, false)}
                    className="rounded-2xl border border-festive-gold/30 bg-festive-gold/10 px-3 py-2 text-left text-[11px] font-medium text-amber-100 transition hover:bg-festive-gold/20 active:scale-[0.98] disabled:opacity-50"
                  >
                    ✨ {suggestion}
                  </button>
                ))}
              </div>
            )}

            {messages.map((msg) => {
              const cleaned =
                msg.role === 'assistant' ? stripLegacyDsml(msg.content) : msg.content;
              if (!cleaned) return null;
              return (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
                      msg.role === 'user'
                        ? 'rounded-br-sm bg-gradient-to-br from-festive-red to-rose-700 text-white'
                        : 'rounded-bl-sm border border-white/10 bg-winter-800/90 text-slate-100'
                    }`}
                  >
                    {renderFormattedInline(cleaned, msg.id, msg.role === 'user')}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-white/10 bg-winter-800/80 px-3.5 py-2 text-xs text-slate-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-festive-gold" />
                  <span>{t('aiTab.thinking', { defaultValue: 'Подбираю идеи...' })}</span>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </>
        )}
      </div>

      {/* Compact 1-Line Quick Sync Action (only after user has replied/chosen in dialogue) + Bottom Input Bar */}
      <div className="border-t border-white/10 bg-winter-950/75 px-3 pt-2 pb-2.5 space-y-2">
        {!lastTurnPinned &&
          messages.filter((m) => m.role === 'user').length >= 2 &&
          messages.filter((m) => m.role === 'assistant').length >= 2 && (
          <button
            type="button"
            disabled={sending}
            onClick={() =>
              void sendPrompt(
                t('aiTab.insertToWishlistPrompt', {
                  defaultValue:
                    'Добавь выбранные и согласованные в нашем диалоге идеи подарков в мой вишлист.',
                }),
                false,
              )
            }
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-300/60 bg-gradient-to-r from-amber-400/20 via-festive-gold/25 to-amber-400/20 px-3 py-1.5 text-[11px] font-bold text-festive-gold shadow-sm transition hover:bg-festive-gold/30 disabled:opacity-50"
          >
            <Wand2 className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {t('aiTab.insertToWishlistBtn', {
                defaultValue: 'Вставить согласованные идеи в мой вишлист',
              })}
            </span>
          </button>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t('wishlist.aiPlaceholder')}
            aria-label={t('wishlist.aiPlaceholder')}
            className="flex-1 rounded-full border border-white/15 bg-winter-900/90 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label={t('wishlist.send')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-festive-gold text-winter-950 shadow-lg shadow-festive-gold/25 transition hover:brightness-105 active:scale-95 disabled:opacity-45"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </div>
      </div>
    </div>
  );
}
