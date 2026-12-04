import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Currency, DELIVERY_PROVIDERS, formatMoney } from '@mystery-claus/shared';
import { ApiError, apiRequest } from '../lib/api';

interface WishlistItemDto {
  id: string;
  title: string;
  comment: string | null;
  url: string | null;
  imageUrl: string | null;
  price: number | null;
  currency: Currency;
  marketplace: string | null;
  fitsBudget: boolean | null;
}

interface WishlistDto {
  id: string;
  antiWishlist: string | null;
  sizes: string | null;
  notes: string | null;
  needsDelivery: boolean;
  deliveryCity: string | null;
  deliveryProvider: string | null;
  pickupPointAddress: string | null;
  pickupPointNote: string | null;
  items: WishlistItemDto[];
}

interface AiMessageDto {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

interface WishlistTabProps {
  groupId: string;
  allowAnonymousDelivery: boolean;
  onUpdated?: () => void;
}

export function WishlistTab({ groupId, allowAnonymousDelivery, onUpdated }: WishlistTabProps) {
  const [wishlist, setWishlist] = useState<WishlistDto | null>(null);
  const [budgetAmount, setBudgetAmount] = useState(0);
  const [currency, setCurrency] = useState<Currency>('KZT');
  const [loading, setLoading] = useState(true);

  // Meta & PVZ fields
  const [antiWishlist, setAntiWishlist] = useState('');
  const [sizes, setSizes] = useState('');
  const [notes, setNotes] = useState('');
  const [needsDelivery, setNeedsDelivery] = useState(false);
  const [deliveryCity, setDeliveryCity] = useState('');
  const [deliveryProvider, setDeliveryProvider] = useState<string>(DELIVERY_PROVIDERS[0]);
  const [pickupPointAddress, setPickupPointAddress] = useState('');
  const [pickupPointNote, setPickupPointNote] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaSaved, setMetaSaved] = useState(false);

  // Manual / Link item form
  const [itemUrl, setItemUrl] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemImage, setItemImage] = useState('');
  const [itemComment, setItemComment] = useState('');
  const [itemMarketplace, setItemMarketplace] = useState('');
  const [parsingUrl, setParsingUrl] = useState(false);
  const [addingItem, setAddingItem] = useState(false);

  // DeepSeek AI chat state
  const [aiMessages, setAiMessages] = useState<AiMessageDto[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiSending, setAiSending] = useState(false);
  const [pinnedToast, setPinnedToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const loadWishlist = useCallback(async () => {
    try {
      const [wRes, aiRes] = await Promise.all([
        apiRequest<{
          budgetAmount: number;
          currency: Currency;
          wishlist: WishlistDto;
        }>(`/api/groups/${groupId}/my-wishlist`),
        apiRequest<{ messages: AiMessageDto[] }>(`/api/groups/${groupId}/ai-wishlist/messages`),
      ]);

      setBudgetAmount(wRes.budgetAmount);
      setCurrency(wRes.currency);
      setWishlist(wRes.wishlist);
      setAntiWishlist(wRes.wishlist.antiWishlist || '');
      setSizes(wRes.wishlist.sizes || '');
      setNotes(wRes.wishlist.notes || '');
      setNeedsDelivery(wRes.wishlist.needsDelivery);
      setDeliveryCity(wRes.wishlist.deliveryCity || '');
      setDeliveryProvider(wRes.wishlist.deliveryProvider || DELIVERY_PROVIDERS[0]);
      setPickupPointAddress(wRes.wishlist.pickupPointAddress || '');
      setPickupPointNote(wRes.wishlist.pickupPointNote || '');
      setAiMessages(aiRes.messages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось загрузить вишлист');
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    void loadWishlist();
  }, [loadWishlist]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages.length]);

  const handleParseUrl = async () => {
    if (!itemUrl.trim()) return;
    setParsingUrl(true);
    setError(null);
    try {
      const res = await apiRequest<{
        product: {
          title: string;
          price: number | null;
          imageUrl: string | null;
          marketplace: string;
        };
      }>('/api/marketplace/parse', {
        method: 'POST',
        body: JSON.stringify({ url: itemUrl.trim() }),
      });
      setItemTitle(res.product.title);
      if (res.product.price !== null) setItemPrice(String(res.product.price));
      if (res.product.imageUrl) setItemImage(res.product.imageUrl);
      setItemMarketplace(res.product.marketplace);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось распознать ссылку');
    } finally {
      setParsingUrl(false);
    }
  };

  const handleAddItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!itemTitle.trim()) return;
    setAddingItem(true);
    setError(null);
    try {
      await apiRequest(`/api/groups/${groupId}/my-wishlist/items`, {
        method: 'POST',
        body: JSON.stringify({
          title: itemTitle.trim(),
          url: itemUrl.trim() || null,
          imageUrl: itemImage.trim() || null,
          price: itemPrice ? Number(itemPrice) : null,
          currency,
          marketplace: itemMarketplace || null,
          comment: itemComment.trim() || null,
        }),
      });
      setItemTitle('');
      setItemUrl('');
      setItemPrice('');
      setItemImage('');
      setItemComment('');
      setItemMarketplace('');
      await loadWishlist();
      onUpdated?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось добавить товар');
    } finally {
      setAddingItem(false);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    await apiRequest(`/api/groups/${groupId}/my-wishlist/items/${itemId}`, { method: 'DELETE' });
    await loadWishlist();
    onUpdated?.();
  };

  const handleSaveMeta = async (e: FormEvent) => {
    e.preventDefault();
    setSavingMeta(true);
    setMetaSaved(false);
    try {
      await apiRequest(`/api/groups/${groupId}/my-wishlist`, {
        method: 'PATCH',
        body: JSON.stringify({
          antiWishlist: antiWishlist.trim() || null,
          sizes: sizes.trim() || null,
          notes: notes.trim() || null,
          needsDelivery,
          deliveryCity: deliveryCity.trim() || null,
          deliveryProvider: needsDelivery ? deliveryProvider : null,
          pickupPointAddress: pickupPointAddress.trim() || null,
          pickupPointNote: pickupPointNote.trim() || null,
        }),
      });
      setMetaSaved(true);
      onUpdated?.();
      window.setTimeout(() => setMetaSaved(false), 3000);
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSendAi = async (e: FormEvent) => {
    e.preventDefault();
    if (!aiInput.trim() || aiSending) return;
    const text = aiInput.trim();
    setAiInput('');
    setAiSending(true);
    setError(null);

    // Optimistic message
    setAiMessages((prev) => [
      ...prev,
      { id: `tmp-${Date.now()}`, role: 'user', content: text, createdAt: new Date().toISOString() },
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

      await loadWishlist();
      onUpdated?.();

      if (res.pinnedItems.length > 0) {
        setPinnedToast(
          `Закреплено в вишлисте: ${res.pinnedItems.map((i) => i.title).join(', ')}`,
        );
        window.setTimeout(() => setPinnedToast(null), 5000);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ошибка ИИ-ассистента');
    } finally {
      setAiSending(false);
    }
  };

  if (loading || !wishlist) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-7 w-7 animate-spin text-festive-gold" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-2xl border border-festive-red/40 bg-festive-red/15 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {pinnedToast && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{pinnedToast}</span>
        </div>
      )}

      {/* DeepSeek AI Wishlist Assistant */}
      <div className="glass-card rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-festive-gold/15 text-festive-gold">
              <Bot className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">ИИ-помощник вишлиста (DeepSeek)</h2>
              <p className="text-[11px] text-slate-400">
                Оценит бюджет ({formatMoney(budgetAmount, currency)}), подберёт варианты на Kaspi и
                закрепит ссылки с Kaspi / WB / Ozon
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 max-h-72 space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-winter-950/60 p-3.5">
          {aiMessages.length === 0 ? (
            <div className="py-4 text-center text-xs text-slate-400 space-y-2">
              <Sparkles className="mx-auto h-6 w-6 text-festive-gold/70" />
              <p>
                Напишите, что вы любите или хотите на Новый год, либо сразу вставьте ссылку с
                Kaspi, Wildberries или Ozon!
              </p>
              <p className="text-[11px] text-slate-500">
                Пример: «Люблю кофе, настолки и уютные толстовки размера M. Что можно взять до{' '}
                {formatMoney(budgetAmount, currency)}?»
              </p>
            </div>
          ) : (
            aiMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[86%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-festive-red text-white rounded-br-sm'
                      : 'border border-white/10 bg-winter-800/90 text-slate-100 rounded-bl-sm'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))
          )}
          <div ref={chatEndRef} />
        </div>

        <form onSubmit={handleSendAi} className="mt-3 flex gap-2">
          <input
            type="text"
            value={aiInput}
            onChange={(e) => setAiInput(e.target.value)}
            placeholder="Напишите пожелание или вставьте ссылку Kaspi / WB / Ozon..."
            className="flex-1 rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
          />
          <button
            type="submit"
            disabled={aiSending || !aiInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-festive-gold px-4 py-2.5 text-xs font-bold text-winter-950 transition hover:brightness-105 disabled:opacity-50"
          >
            {aiSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span className="hidden sm:inline">Отправить</span>
          </button>
        </form>
      </div>

      {/* Wishlist Items + Add by Marketplace Link */}
      <div className="glass-card rounded-3xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">
            Мои желания ({wishlist.items.length})
          </h2>
          <span className="text-xs text-festive-gold font-semibold">
            Бюджет: {formatMoney(budgetAmount, currency)}
          </span>
        </div>

        {wishlist.items.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {wishlist.items.map((item) => (
              <div
                key={item.id}
                className="flex gap-3 rounded-2xl border border-white/10 bg-winter-950/60 p-3.5"
              >
                {item.imageUrl && (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    className="h-16 w-16 shrink-0 rounded-xl object-cover bg-winter-800"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-white line-clamp-2">{item.title}</p>
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.id)}
                      className="text-slate-400 hover:text-rose-300 shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {item.price !== null && (
                      <span className="text-xs font-bold text-festive-gold">
                        {formatMoney(item.price, item.currency)}
                      </span>
                    )}
                    {item.fitsBudget === true && (
                      <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        В бюджете
                      </span>
                    )}
                    {item.fitsBudget === false && (
                      <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                        Выше бюджета
                      </span>
                    )}
                    {item.marketplace && (
                      <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                        {item.marketplace}
                      </span>
                    )}
                  </div>

                  {item.comment && (
                    <p className="mt-1 text-xs text-slate-400 line-clamp-2">{item.comment}</p>
                  )}

                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:underline"
                    >
                      <span>Открыть ссылку</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Quick Manual / Link Add Form */}
        <form
          onSubmit={handleAddItem}
          className="rounded-2xl border border-white/10 bg-winter-950/50 p-4 space-y-3"
        >
          <p className="text-xs font-bold text-slate-200">
            Добавить позицию вручную или по ссылке Kaspi / WB / Ozon
          </p>

          <div className="flex gap-2">
            <input
              type="url"
              value={itemUrl}
              onChange={(e) => setItemUrl(e.target.value)}
              placeholder="Ссылка на товар (Kaspi / WB / Ozon / любой сайт)"
              className="flex-1 rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
            <button
              type="button"
              disabled={parsingUrl || !itemUrl.trim()}
              onClick={handleParseUrl}
              className="inline-flex items-center gap-1.5 rounded-xl border border-festive-gold/35 bg-festive-gold/15 px-3 py-2 text-xs font-bold text-festive-gold hover:bg-festive-gold/25 disabled:opacity-50"
            >
              {parsingUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
              <span>Подтянуть</span>
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <input
              type="text"
              required
              value={itemTitle}
              onChange={(e) => setItemTitle(e.target.value)}
              placeholder="Название подарка *"
              className="sm:col-span-2 rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
            <input
              type="number"
              min={0}
              value={itemPrice}
              onChange={(e) => setItemPrice(e.target.value)}
              placeholder={`Цена (${currency})`}
              className="rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
          </div>

          <input
            type="text"
            value={itemComment}
            onChange={(e) => setItemComment(e.target.value)}
            placeholder="Комментарий (цвет, размер, аромат...)"
            className="w-full rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
          />

          <button
            type="submit"
            disabled={addingItem || !itemTitle.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-festive-pine px-4 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
          >
            {addingItem ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            <span>Добавить в вишлист</span>
          </button>
        </form>
      </div>

      {/* Anti-Wishlist, Sizes & Anonymous PVZ Delivery */}
      <form onSubmit={handleSaveMeta} className="glass-card rounded-3xl p-5 space-y-4">
        <h2 className="text-sm font-bold text-white">Детали вишлиста и ПВЗ для доставки</h2>

        <div>
          <label className="mb-1 block text-xs font-medium text-rose-200">
            Что точно НЕ дарить (аллергии, нелюбимые вещи)
          </label>
          <textarea
            rows={2}
            value={antiWishlist}
            onChange={(e) => setAntiWishlist(e.target.value)}
            placeholder="Например: без сладкого, не люблю сувениры и кружки, аллергия на цитрусы..."
            className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Размеры (одежда, обувь, кольца)
            </label>
            <input
              type="text"
              value={sizes}
              onChange={(e) => setSizes(e.target.value)}
              placeholder="Одежда M, носки 41-42"
              className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Интересы / хобби
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Кофе, аниме, кемпинг, гаджеты..."
              className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
          </div>
        </div>

        {allowAnonymousDelivery && (
          <div className="rounded-2xl border border-festive-pine/35 bg-festive-pine/10 p-4 space-y-3">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={needsDelivery}
                onChange={(e) => setNeedsDelivery(e.target.checked)}
                className="h-4 w-4 accent-festive-gold"
              />
              <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-200">
                <MapPin className="h-4 w-4" />
                <span>Анонимная доставка — указать ПВЗ / постамат рядом с домом</span>
              </span>
            </label>

            <p className="text-[11px] text-slate-300">
              Ваш домашний адрес и телефон не запрашиваются. Укажите только удобный пункт выдачи
              рядом с домом — даритель отправит подарок туда и передаст вам код получения анонимно.
            </p>

            {needsDelivery && (
              <div className="grid gap-2.5 sm:grid-cols-2 pt-1">
                <select
                  value={deliveryProvider}
                  onChange={(e) => setDeliveryProvider(e.target.value)}
                  className="rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white"
                >
                  {DELIVERY_PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={deliveryCity}
                  onChange={(e) => setDeliveryCity(e.target.value)}
                  placeholder="Город (например, Алматы / Астана)"
                  className="rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                />

                <input
                  type="text"
                  value={pickupPointAddress}
                  onChange={(e) => setPickupPointAddress(e.target.value)}
                  placeholder="Адрес ПВЗ или постамата рядом с домом"
                  className="sm:col-span-2 rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                />

                <input
                  type="text"
                  value={pickupPointNote}
                  onChange={(e) => setPickupPointNote(e.target.value)}
                  placeholder="Подсказка (например, ТРЦ Mega, 1 этаж, постамат №2)"
                  className="sm:col-span-2 rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                />
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          {metaSaved ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              Сохранено!
            </span>
          ) : (
            <span />
          )}

          <button
            type="submit"
            disabled={savingMeta}
            className="inline-flex items-center gap-2 rounded-xl bg-festive-gold px-5 py-2.5 text-xs font-bold text-winter-950 transition hover:brightness-105 disabled:opacity-60"
          >
            {savingMeta ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>Сохранить вишлист и ПВЗ</span>
          </button>
        </div>
      </form>
    </div>
  );
}
