import { FormEvent, ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Gift,
  Link2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  Currency,
  DELIVERY_PROVIDERS,
  formatMoney,
  localizeDeliveryProvider,
} from '@mystery-claus/shared/constants';
import { apiRequest, getLocalizedErrorMessage, isSafeHttpUrl } from '../lib/api';
import { openExternalLink, triggerHaptic } from '../lib/telegram';
import { ConfirmModal } from './ConfirmModal';
import { WishlistSkeleton } from './Skeleton';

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
  allowAnonymousDelivery?: boolean;
  onUpdated?: () => void;
}

const TRAILING_PUNCT_RE = /[.,;:!?)]+$/;

function renderFormattedInline(text: string, keyPrefix: string, isUserBubble: boolean): ReactNode[] {
  // Tokenize markdown links [label](https://...), bare https:// URLs, and **bold** spans safely without HTML injection.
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

export function WishlistTab({
  groupId,
  allowAnonymousDelivery = true,
  onUpdated,
}: WishlistTabProps) {
  const { t, i18n } = useTranslation();
  const idPrefix = useId();

  const [wishlist, setWishlist] = useState<WishlistDto | null>(null);
  const [budgetAmount, setBudgetAmount] = useState(0);
  const [currency, setCurrency] = useState<Currency>('KZT');
  const [loading, setLoading] = useState(true);
  const [mobileMode, setMobileMode] = useState<'ai' | 'manual'>('manual');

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
  const [partialParseNotice, setPartialParseNotice] = useState(false);
  const [previewImgBroken, setPreviewImgBroken] = useState(false);
  const [addingItem, setAddingItem] = useState(false);

  // Inline item edit state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editComment, setEditComment] = useState('');
  const [savingEditItem, setSavingEditItem] = useState(false);

  // Delete item confirmation modal state
  const [itemToDelete, setItemToDelete] = useState<WishlistItemDto | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);

  // Track broken thumbnail URLs cleanly
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // AI chat state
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
      setError(getLocalizedErrorMessage(err, t, 'wishlist.loadError'));
    } finally {
      setLoading(false);
    }
  }, [groupId, t]);

  useEffect(() => {
    void loadWishlist();
  }, [loadWishlist]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages.length]);

  const handleParseUrl = async () => {
    if (!itemUrl.trim()) return;
    setParsingUrl(true);
    setPartialParseNotice(false);
    setError(null);
    try {
      const res = await apiRequest<{
        product: {
          title: string;
          price: number | null;
          imageUrl: string | null;
          marketplace: string;
          partial?: boolean;
        };
      }>('/api/marketplace/parse', {
        method: 'POST',
        body: JSON.stringify({ url: itemUrl.trim() }),
      });
      if (res.product.title) setItemTitle(res.product.title);
      if (res.product.price !== null) setItemPrice(String(res.product.price));
      if (res.product.imageUrl) {
        setItemImage(res.product.imageUrl);
        setPreviewImgBroken(false);
      }
      setItemMarketplace(res.product.marketplace);
      setPartialParseNotice(Boolean(res.product.partial));
      triggerHaptic('light');
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'wishlist.parseError'));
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
          price: itemPrice ? Math.round(Number(itemPrice)) : null,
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
      setPartialParseNotice(false);
      setPreviewImgBroken(false);
      triggerHaptic('success');
      await loadWishlist();
      onUpdated?.();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'wishlist.addError'));
    } finally {
      setAddingItem(false);
    }
  };

  const startEditItem = (item: WishlistItemDto) => {
    setEditingItemId(item.id);
    setEditTitle(item.title);
    setEditPrice(item.price !== null ? String(item.price) : '');
    setEditUrl(item.url || '');
    setEditImageUrl(item.imageUrl || '');
    setEditComment(item.comment || '');
    setError(null);
  };

  const cancelEditItem = () => {
    setEditingItemId(null);
  };

  const handleSaveEditItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItemId || !editTitle.trim()) return;
    setSavingEditItem(true);
    setError(null);
    try {
      const res = await apiRequest<{ item: WishlistItemDto }>(
        `/api/groups/${groupId}/my-wishlist/items/${editingItemId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            title: editTitle.trim(),
            price: editPrice !== '' ? Math.round(Number(editPrice)) : null,
            url: editUrl.trim() || null,
            imageUrl: editImageUrl.trim() || null,
            comment: editComment.trim() || null,
          }),
        },
      );
      setWishlist((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) => (it.id === res.item.id ? res.item : it)),
            }
          : prev,
      );
      setBrokenImages((prev) => {
        if (!prev[res.item.id]) return prev;
        const copy = { ...prev };
        delete copy[res.item.id];
        return copy;
      });
      setEditingItemId(null);
      triggerHaptic('success');
      onUpdated?.();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'wishlist.addError'));
    } finally {
      setSavingEditItem(false);
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!itemToDelete) return;
    setDeletingItem(true);
    setError(null);
    try {
      await apiRequest(`/api/groups/${groupId}/my-wishlist/items/${itemToDelete.id}`, {
        method: 'DELETE',
      });
      setItemToDelete(null);
      if (editingItemId === itemToDelete.id) {
        setEditingItemId(null);
      }
      triggerHaptic('success');
      await loadWishlist();
      onUpdated?.();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
      setItemToDelete(null);
    } finally {
      setDeletingItem(false);
    }
  };

  const handleSaveMeta = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (allowAnonymousDelivery && needsDelivery) {
      if (!deliveryCity.trim() || !pickupPointAddress.trim()) {
        setError(
          t('wishlist.deliveryFieldsRequired', {
            defaultValue: 'Укажите город и адрес ПВЗ / постамата для анонимной доставки.',
          }),
        );
        return;
      }
    }

    setSavingMeta(true);
    setMetaSaved(false);
    try {
      await apiRequest(`/api/groups/${groupId}/my-wishlist`, {
        method: 'PATCH',
        body: JSON.stringify({
          antiWishlist: antiWishlist.trim() || null,
          sizes: sizes.trim() || null,
          notes: notes.trim() || null,
          ...(allowAnonymousDelivery
            ? {
                needsDelivery,
                deliveryCity: needsDelivery ? deliveryCity.trim() || null : null,
                deliveryProvider: needsDelivery ? deliveryProvider : null,
                pickupPointAddress: needsDelivery ? pickupPointAddress.trim() || null : null,
                pickupPointNote: needsDelivery ? pickupPointNote.trim() || null : null,
              }
            : {}),
        }),
      });
      setMetaSaved(true);
      triggerHaptic('success');
      onUpdated?.();
      window.setTimeout(() => setMetaSaved(false), 3000);
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    } finally {
      setSavingMeta(false);
    }
  };

  const sendAiPrompt = async (rawText: string, restoreOnError: boolean) => {
    const text = rawText.trim();
    if (!text || aiSending) return;
    if (restoreOnError) {
      setAiInput('');
    }
    setAiSending(true);
    setError(null);

    const tmpId = `tmp-${Date.now()}`;
    setAiMessages((prev) => [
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

      await loadWishlist();
      onUpdated?.();

      if (res.pinnedItems.length > 0) {
        triggerHaptic('success');
        setPinnedToast(
          t('wishlist.pinnedToast', {
            items: res.pinnedItems.map((i) => i.title).join(', '),
          }),
        );
        window.setTimeout(() => setPinnedToast(null), 5000);
      }
    } catch (err) {
      // Remove optimistic message and restore input so the user doesn't lose what they typed
      setAiMessages((prev) => prev.filter((m) => m.id !== tmpId));
      if (restoreOnError) {
        setAiInput(text);
      }
      setError(getLocalizedErrorMessage(err, t, 'wishlist.aiError'));
    } finally {
      setAiSending(false);
    }
  };

  const handleSendAi = async (e: FormEvent) => {
    e.preventDefault();
    await sendAiPrompt(aiInput, true);
  };

  const handleQuickBuildFromAi = () => {
    const prompt = t('aiTab.insertToWishlistPrompt', {
      defaultValue: 'Добавь выбранные и согласованные в нашем диалоге идеи подарков в мой вишлист.',
    });
    void sendAiPrompt(prompt, false);
  };

  if (loading || !wishlist) {
    return <WishlistSkeleton />;
  }

  const formattedBudget = formatMoney(budgetAmount, currency, i18n.language);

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
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-festive-red/40 bg-festive-red/15 px-4 py-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {pinnedToast && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-3 text-xs text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{pinnedToast}</span>
        </div>
      )}

      {/* Mobile Mode Switcher (AI Assistant vs Manual Wishlist & PVZ) */}
      <div
        role="tablist"
        aria-label={t('group.tabs.wishlist')}
        className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-winter-950/60 p-1 lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileMode === 'manual'}
          onClick={() => setMobileMode('manual')}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
            mobileMode === 'manual'
              ? 'bg-festive-gold text-winter-950 shadow'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Gift className="h-3.5 w-3.5" />
          <span>{t('wishlist.modeManual', { defaultValue: 'Вишлист и ПВЗ' })}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mobileMode === 'ai'}
          onClick={() => setMobileMode('ai')}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
            mobileMode === 'ai'
              ? 'bg-festive-gold text-winter-950 shadow'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Bot className="h-3.5 w-3.5" />
          <span>{t('wishlist.modeAi', { defaultValue: 'ИИ-помощник' })}</span>
        </button>
      </div>

      {/* Desktop 12-col Split Layout (5 cols AI, 7 cols Wishlist + Details) */}
      <div className="lg:grid lg:grid-cols-12 lg:items-start lg:gap-5 space-y-5 lg:space-y-0">
        {/* AI Wishlist Assistant */}
        <div
          className={`lg:col-span-5 glass-card rounded-3xl p-5 flex flex-col ${
            mobileMode === 'ai' ? 'block' : 'hidden lg:flex'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-festive-gold/15 text-festive-gold">
                <Bot className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-white">{t('wishlist.aiTitle')}</h2>
                <p className="text-[11px] text-slate-400">
                  {t('wishlist.aiSubtitle', { budget: formattedBudget })}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 max-h-80 lg:max-h-[420px] min-h-[200px] space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-winter-950/60 p-3.5">
            {aiMessages.length === 0 ? (
              <div className="py-3 text-center text-xs text-slate-400 space-y-3">
                <Sparkles className="mx-auto h-6 w-6 text-festive-gold/80" />
                <p>{t('wishlist.aiEmptyPrompt')}</p>
                <p className="text-[11px] text-slate-500">
                  {t('wishlist.aiExample', { budget: formattedBudget })}
                </p>
                <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                  {starterSuggestions.map((suggestion, index) => (
                    <button
                      key={index}
                      type="button"
                      disabled={aiSending}
                      onClick={() => void sendAiPrompt(suggestion, false)}
                      className="rounded-xl border border-festive-gold/30 bg-festive-gold/10 px-2.5 py-1.5 text-left text-[11px] font-medium text-amber-100 transition hover:bg-festive-gold/20 disabled:opacity-50"
                    >
                      ✨ {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              aiMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-festive-red text-white rounded-br-sm'
                        : 'border border-white/10 bg-winter-800/90 text-slate-100 rounded-bl-sm'
                    }`}
                  >
                    {renderFormattedInline(msg.content, msg.id, msg.role === 'user')}
                  </div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {aiMessages.length > 0 && (
            <button
              type="button"
              disabled={aiSending}
              onClick={handleQuickBuildFromAi}
              className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-festive-gold/35 bg-festive-gold/10 px-3 py-2 text-xs font-bold text-festive-gold transition hover:bg-festive-gold/20 disabled:opacity-50"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>
                {t('wishlist.quickBuildFromAi', {
                  defaultValue: 'Собрать / обновить вишлист из диалога',
                })}
              </span>
            </button>
          )}

          <form onSubmit={handleSendAi} className="mt-3 flex gap-2">
            <input
              type="text"
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              placeholder={t('wishlist.aiPlaceholder')}
              aria-label={t('wishlist.aiPlaceholder')}
              className="flex-1 rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
            />
            <button
              type="submit"
              disabled={aiSending || !aiInput.trim()}
              aria-label={t('wishlist.send')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-festive-gold px-3.5 py-2.5 text-xs font-bold text-winter-950 transition hover:brightness-105 disabled:opacity-50"
            >
              {aiSending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">{t('wishlist.send')}</span>
            </button>
          </form>
        </div>

        {/* Manual Wishlist + Details & PVZ Column */}
        <div
          className={`lg:col-span-7 space-y-5 ${
            mobileMode === 'manual' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Wishlist Items + Add by Marketplace Link */}
          <div className="glass-card rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">
                {t('wishlist.myWishes', { count: wishlist.items.length })}
              </h2>
              <span className="text-xs text-festive-gold font-semibold">
                {t('wishlist.budgetLabel', { budget: formattedBudget })}
              </span>
            </div>

            {wishlist.items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-festive-gold/25 bg-winter-950/40 p-6 text-center space-y-2">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-festive-gold/15 text-festive-gold">
                  <Gift className="h-5 w-5" />
                </div>
                <p className="text-sm font-bold text-white">
                  {t('wishlist.emptyItemsTitle', { defaultValue: 'Ваш вишлист пока пуст' })}
                </p>
                <p className="mx-auto max-w-sm text-xs text-slate-400">
                  {t('wishlist.emptyItemsDesc', {
                    defaultValue:
                      'Добавьте желания вручную, вставьте ссылку с Kaspi / WB / Ozon или попросите ИИ-помощника подобрать варианты.',
                  })}
                </p>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {wishlist.items.map((item) => {
                  const isEditing = editingItemId === item.id;
                  const showThumb = Boolean(item.imageUrl && !brokenImages[item.id]);

                  if (isEditing) {
                    return (
                      <form
                        key={item.id}
                        onSubmit={handleSaveEditItem}
                        className="sm:col-span-2 rounded-2xl border border-festive-gold/40 bg-winter-950/80 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-festive-gold">
                            {t('wishlist.editItem', { defaultValue: 'Редактировать' })}
                          </span>
                          <button
                            type="button"
                            onClick={cancelEditItem}
                            aria-label={t('wishlist.cancelEdit', { defaultValue: 'Отмена' })}
                            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            required
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            placeholder={t('wishlist.titlePlaceholder')}
                            aria-label={t('wishlist.titlePlaceholder')}
                            className="sm:col-span-2 rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                          />
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={editPrice}
                            onChange={(e) => setEditPrice(e.target.value)}
                            placeholder={t('wishlist.pricePlaceholder', { currency })}
                            aria-label={t('wishlist.pricePlaceholder', { currency })}
                            className="rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                          />
                        </div>

                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            type="url"
                            value={editUrl}
                            onChange={(e) => setEditUrl(e.target.value)}
                            placeholder={t('wishlist.urlPlaceholder')}
                            aria-label={t('wishlist.urlPlaceholder')}
                            className="rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                          />
                          <input
                            type="url"
                            value={editImageUrl}
                            onChange={(e) => setEditImageUrl(e.target.value)}
                            placeholder={t('wishlist.imageUrlPlaceholder', {
                              defaultValue: 'Ссылка на фото товара (необязательно)',
                            })}
                            aria-label={t('wishlist.imageUrlPlaceholder', {
                              defaultValue: 'Ссылка на фото товара (необязательно)',
                            })}
                            className="rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                          />
                        </div>

                        <input
                          type="text"
                          value={editComment}
                          onChange={(e) => setEditComment(e.target.value)}
                          placeholder={t('wishlist.commentPlaceholder')}
                          aria-label={t('wishlist.commentPlaceholder')}
                          className="w-full rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                        />

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={cancelEditItem}
                            disabled={savingEditItem}
                            className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/5 disabled:opacity-50"
                          >
                            {t('wishlist.cancelEdit', { defaultValue: 'Отмена' })}
                          </button>
                          <button
                            type="submit"
                            disabled={savingEditItem || !editTitle.trim()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-festive-gold px-3.5 py-1.5 text-xs font-bold text-winter-950 hover:brightness-105 disabled:opacity-50"
                          >
                            {savingEditItem && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            <span>{t('wishlist.saveItem', { defaultValue: 'Сохранить' })}</span>
                          </button>
                        </div>
                      </form>
                    );
                  }

                  return (
                    <div
                      key={item.id}
                      className="flex gap-3 rounded-2xl border border-white/10 bg-winter-950/60 p-3.5"
                    >
                      {showThumb ? (
                        <img
                          src={item.imageUrl!}
                          alt={item.title}
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                          }
                          className="h-16 w-16 shrink-0 rounded-xl object-cover bg-winter-800"
                        />
                      ) : item.imageUrl ? (
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-winter-800/80 text-festive-gold/60">
                          <Gift className="h-6 w-6" aria-hidden="true" />
                        </div>
                      ) : null}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-white line-clamp-2">
                            {item.title}
                          </p>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditItem(item)}
                              aria-label={t('wishlist.editItem', {
                                defaultValue: 'Редактировать',
                              })}
                              title={t('wishlist.editItem', { defaultValue: 'Редактировать' })}
                              className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-festive-gold"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setItemToDelete(item)}
                              aria-label={t('wishlist.deleteItemConfirm', {
                                defaultValue: 'Удалить',
                              })}
                              title={t('wishlist.deleteItemConfirm', { defaultValue: 'Удалить' })}
                              className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {item.price !== null && (
                            <span className="text-xs font-bold text-festive-gold">
                              {formatMoney(item.price, item.currency, i18n.language)}
                            </span>
                          )}
                          {item.fitsBudget === true && (
                            <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              {t('wishlist.fitsBudget')}
                            </span>
                          )}
                          {item.fitsBudget === false && (
                            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                              {t('wishlist.overBudget')}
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

                        {isSafeHttpUrl(item.url) && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              e.preventDefault();
                              openExternalLink(item.url!);
                            }}
                            className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:underline"
                          >
                            <span>{t('wishlist.openLink')}</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick Manual / Link Add Form */}
            <form
              onSubmit={handleAddItem}
              className="rounded-2xl border border-white/10 bg-winter-950/50 p-4 space-y-3"
            >
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-200">{t('wishlist.addManualTitle')}</p>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  {t('wishlist.parseExplain')}
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="url"
                  value={itemUrl}
                  onChange={(e) => {
                    setItemUrl(e.target.value);
                    if (partialParseNotice) setPartialParseNotice(false);
                  }}
                  placeholder={t('wishlist.urlPlaceholder')}
                  aria-label={t('wishlist.urlPlaceholder')}
                  className="min-w-0 flex-1 rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                />
                <button
                  type="button"
                  disabled={parsingUrl || !itemUrl.trim()}
                  onClick={handleParseUrl}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-festive-gold/35 bg-festive-gold/15 px-3 py-2 text-xs font-bold text-festive-gold transition hover:bg-festive-gold/25 disabled:opacity-50"
                >
                  {parsingUrl ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" />
                  )}
                  <span>{t('wishlist.parseButton')}</span>
                </button>
              </div>

              {partialParseNotice && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t('wishlist.partialParseNotice', {
                      defaultValue:
                        'Магазин ограничил автозаполнение — проверьте и дополните название и цену вручную.',
                    })}
                  </span>
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  value={itemTitle}
                  onChange={(e) => setItemTitle(e.target.value)}
                  placeholder={t('wishlist.titlePlaceholder')}
                  aria-label={t('wishlist.titlePlaceholder')}
                  className="sm:col-span-2 rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                />
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={itemPrice}
                  onChange={(e) => setItemPrice(e.target.value)}
                  placeholder={t('wishlist.pricePlaceholder', { currency })}
                  aria-label={t('wishlist.pricePlaceholder', { currency })}
                  className="rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2.5">
                {isSafeHttpUrl(itemImage.trim()) && !previewImgBroken && (
                  <img
                    src={itemImage.trim()}
                    alt={itemTitle || 'Preview'}
                    onError={() => setPreviewImgBroken(true)}
                    className="h-10 w-10 shrink-0 rounded-xl border border-white/15 object-cover bg-winter-800"
                  />
                )}
                <input
                  type="url"
                  value={itemImage}
                  onChange={(e) => {
                    setItemImage(e.target.value);
                    setPreviewImgBroken(false);
                  }}
                  placeholder={t('wishlist.imageUrlPlaceholder', {
                    defaultValue: 'Ссылка на фото товара (необязательно)',
                  })}
                  aria-label={t('wishlist.imageUrlPlaceholder', {
                    defaultValue: 'Ссылка на фото товара (необязательно)',
                  })}
                  className="flex-1 rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                />
              </div>

              <input
                type="text"
                value={itemComment}
                onChange={(e) => setItemComment(e.target.value)}
                placeholder={t('wishlist.commentPlaceholder')}
                aria-label={t('wishlist.commentPlaceholder')}
                className="w-full rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
              />

              <button
                type="submit"
                disabled={addingItem || !itemTitle.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-festive-pine px-4 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
              >
                {addingItem ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                <span>{t('wishlist.addButton')}</span>
              </button>
            </form>
          </div>

          {/* Anti-Wishlist, Sizes & Anonymous PVZ Delivery */}
          <form onSubmit={handleSaveMeta} className="glass-card rounded-3xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-white">{t('wishlist.detailsTitle')}</h2>

            <div>
              <label
                htmlFor={`${idPrefix}-anti`}
                className="mb-1 block text-xs font-medium text-rose-200"
              >
                {t('wishlist.antiWishlistLabel')}
              </label>
              <textarea
                id={`${idPrefix}-anti`}
                rows={2}
                value={antiWishlist}
                onChange={(e) => setAntiWishlist(e.target.value)}
                placeholder={t('wishlist.antiWishlistPlaceholder')}
                className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`${idPrefix}-sizes`}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  {t('wishlist.sizesLabel')}
                </label>
                <input
                  id={`${idPrefix}-sizes`}
                  type="text"
                  value={sizes}
                  onChange={(e) => setSizes(e.target.value)}
                  placeholder={t('wishlist.sizesPlaceholder')}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-notes`}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  {t('wishlist.notesLabel')}
                </label>
                <input
                  id={`${idPrefix}-notes`}
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('wishlist.notesPlaceholder')}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                />
              </div>
            </div>

            {allowAnonymousDelivery && (
              <div className="rounded-2xl border border-festive-pine/35 bg-festive-pine/10 p-4 space-y-3">
                <label
                  htmlFor={`${idPrefix}-needs-delivery`}
                  className="flex items-center gap-2.5 cursor-pointer"
                >
                  <input
                    id={`${idPrefix}-needs-delivery`}
                    type="checkbox"
                    checked={needsDelivery}
                    onChange={(e) => setNeedsDelivery(e.target.checked)}
                    className="h-4 w-4 accent-festive-gold"
                  />
                  <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-200">
                    <MapPin className="h-4 w-4" />
                    <span>{t('wishlist.deliveryToggle')}</span>
                  </span>
                </label>

                <p className="text-[11px] text-slate-300">{t('wishlist.deliveryDesc')}</p>

                {needsDelivery && (
                  <div className="grid gap-2.5 sm:grid-cols-2 pt-1">
                    <select
                      aria-label={t('wishlist.deliveryToggle')}
                      value={deliveryProvider}
                      onChange={(e) => setDeliveryProvider(e.target.value)}
                      className="rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white"
                    >
                      {DELIVERY_PROVIDERS.map((p) => (
                        <option key={p} value={p}>
                          {localizeDeliveryProvider(p, i18n.language)}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      required
                      value={deliveryCity}
                      onChange={(e) => setDeliveryCity(e.target.value)}
                      placeholder={t('wishlist.cityPlaceholder')}
                      aria-label={t('wishlist.cityPlaceholder')}
                      className="rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                    />

                    <input
                      type="text"
                      required
                      value={pickupPointAddress}
                      onChange={(e) => setPickupPointAddress(e.target.value)}
                      placeholder={t('wishlist.pickupAddressPlaceholder')}
                      aria-label={t('wishlist.pickupAddressPlaceholder')}
                      className="sm:col-span-2 rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                    />

                    <input
                      type="text"
                      value={pickupPointNote}
                      onChange={(e) => setPickupPointNote(e.target.value)}
                      placeholder={t('wishlist.pickupNotePlaceholder')}
                      aria-label={t('wishlist.pickupNotePlaceholder')}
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
                  {t('wishlist.saved')}
                </span>
              ) : (
                <span />
              )}

              <button
                type="submit"
                disabled={savingMeta}
                className="inline-flex items-center gap-2 rounded-xl bg-festive-gold px-5 py-2.5 text-xs font-bold text-winter-950 transition hover:brightness-105 disabled:opacity-60"
              >
                {savingMeta ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                <span>{t('wishlist.saveButton')}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Delete Wishlist Item Confirmation Modal */}
      <ConfirmModal
        open={Boolean(itemToDelete)}
        variant="danger"
        loading={deletingItem}
        title={t('wishlist.deleteItemTitle', { defaultValue: 'Удалить желание?' })}
        description={
          itemToDelete
            ? t('wishlist.deleteItemDesc', {
                title: itemToDelete.title,
                defaultValue: 'Удалить «{{title}}» из вашего вишлиста?',
              })
            : undefined
        }
        confirmLabel={t('wishlist.deleteItemConfirm', { defaultValue: 'Удалить' })}
        cancelLabel={t('profile.cancel', { defaultValue: 'Отмена' })}
        onConfirm={handleConfirmDeleteItem}
        onCancel={() => {
          if (!deletingItem) setItemToDelete(null);
        }}
      />
    </div>
  );
}
