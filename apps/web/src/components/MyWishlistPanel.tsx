import { FormEvent, useCallback, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Ban,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Gift,
  Link2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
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

interface MyWishlistPanelProps {
  groupId: string;
  allowAnonymousDelivery?: boolean;
  refreshKey?: number;
  onUpdated?: () => void;
  onOpenAiTab?: () => void;
}

export function MyWishlistPanel({
  groupId,
  allowAnonymousDelivery = true,
  refreshKey = 0,
  onUpdated,
  onOpenAiTab,
}: MyWishlistPanelProps) {
  const { t, i18n } = useTranslation();
  const idPrefix = useId();

  const [wishlist, setWishlist] = useState<WishlistDto | null>(null);
  const [budgetAmount, setBudgetAmount] = useState(0);
  const [currency, setCurrency] = useState<Currency>('KZT');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [addFormOpen, setAddFormOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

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

  // Add item state
  const [itemUrl, setItemUrl] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemImage, setItemImage] = useState('');
  const [itemComment, setItemComment] = useState('');
  const [itemMarketplace, setItemMarketplace] = useState('');
  const [parsingUrl, setParsingUrl] = useState(false);
  const [partialParseNotice, setPartialParseNotice] = useState(false);
  const [addingItem, setAddingItem] = useState(false);

  // Edit item state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editComment, setEditComment] = useState('');
  const [savingEditItem, setSavingEditItem] = useState(false);

  const [itemToDelete, setItemToDelete] = useState<WishlistItemDto | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const loadWishlist = useCallback(async () => {
    try {
      const wRes = await apiRequest<{
        budgetAmount: number;
        currency: Currency;
        wishlist: WishlistDto;
      }>(`/api/groups/${groupId}/my-wishlist`);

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
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'wishlist.loadError'));
    } finally {
      setLoading(false);
    }
  }, [groupId, t]);

  useEffect(() => {
    void loadWishlist();
  }, [loadWishlist, refreshKey]);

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
      if (res.product.imageUrl) setItemImage(res.product.imageUrl);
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
      setAddFormOpen(false);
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
    setEditComment(item.comment || '');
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
            comment: editComment.trim() || null,
          }),
        },
      );
      setWishlist((prev) =>
        prev
          ? { ...prev, items: prev.items.map((it) => (it.id === res.item.id ? res.item : it)) }
          : prev,
      );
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
    try {
      await apiRequest(`/api/groups/${groupId}/my-wishlist/items/${itemToDelete.id}`, {
        method: 'DELETE',
      });
      setItemToDelete(null);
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
    if (allowAnonymousDelivery && needsDelivery && (!deliveryCity.trim() || !pickupPointAddress.trim())) {
      setError(
        t('wishlist.deliveryFieldsRequired', {
          defaultValue: 'Укажите город и адрес ПВЗ / постамата для анонимной доставки.',
        }),
      );
      return;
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
      window.setTimeout(() => setMetaSaved(false), 2600);
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    } finally {
      setSavingMeta(false);
    }
  };

  if (loading || !wishlist) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-festive-gold" />
      </div>
    );
  }

  const formattedBudget = formatMoney(budgetAmount, currency, i18n.language);

  return (
    <div className="space-y-3.5">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200/45 bg-black/45 px-3 py-2 text-xs text-rose-100 backdrop-blur-sm"
        >
          {error}
        </div>
      )}

      {/* Top Row: Budget + AI Shortcut */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-lg border border-amber-200/25 bg-black/25 px-2.5 py-1 text-[11px] font-bold text-amber-200">
          {t('wishlist.budgetLabel', { budget: formattedBudget })}
        </span>

        <div className="flex items-center gap-1.5">
          {onOpenAiTab && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onOpenAiTab();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200/80 bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 px-3 py-1.5 text-[11px] font-extrabold text-slate-950 shadow-md shadow-amber-950/40 transition hover:brightness-110 active:scale-[0.98]"
            >
              <Bot className="h-3.5 w-3.5" />
              <span>{t('wishlist.fillWithAi', { defaultValue: 'Собрать с ИИ' })}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setAddFormOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-300/35 bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-sm shadow-black/25 transition hover:bg-emerald-500"
          >
            {addFormOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            <span>{t('wishlist.addShort', { defaultValue: 'Добавить' })}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Manual Add / Parse Link Form */}
      {addFormOpen && (
        <form
          onSubmit={handleAddItem}
          className="space-y-2.5 rounded-2xl border border-amber-200/25 bg-black/30 p-3.5 backdrop-blur-sm"
        >
          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-amber-100/50" />
              <input
                type="url"
                value={itemUrl}
                onChange={(e) => setItemUrl(e.target.value)}
                placeholder={t('wishlist.urlPlaceholder')}
                className="w-full rounded-xl border border-amber-200/20 bg-black/35 pl-8 pr-2.5 py-2 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
              />
            </div>
            <button
              type="button"
              disabled={parsingUrl || !itemUrl.trim()}
              onClick={handleParseUrl}
              className="shrink-0 rounded-xl border border-amber-200/40 bg-festive-gold/20 px-3 py-2 text-[11px] font-bold text-amber-100 transition hover:bg-festive-gold/30 disabled:opacity-45"
            >
              {parsingUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('wishlist.parseButton')}
            </button>
          </div>

          {partialParseNotice && (
            <p className="flex items-center gap-1 text-[11px] text-amber-200">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{t('wishlist.partialParseNotice')}</span>
            </p>
          )}

          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              required
              value={itemTitle}
              onChange={(e) => setItemTitle(e.target.value)}
              placeholder={t('wishlist.titlePlaceholder')}
              className="col-span-2 rounded-xl border border-amber-200/20 bg-black/35 px-3 py-2 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
            />
            <input
              type="number"
              min={0}
              step={1}
              value={itemPrice}
              onChange={(e) => setItemPrice(e.target.value)}
              placeholder={t('wishlist.pricePlaceholder', { currency })}
              className="rounded-xl border border-amber-200/20 bg-black/35 px-2.5 py-2 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
            />
          </div>

          <input
            type="text"
            value={itemComment}
            onChange={(e) => setItemComment(e.target.value)}
            placeholder={t('wishlist.commentPlaceholder')}
            className="w-full rounded-xl border border-amber-200/20 bg-black/35 px-3 py-2 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
          />

          <button
            type="submit"
            disabled={addingItem || !itemTitle.trim()}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-festive-gold py-2 text-xs font-extrabold text-stone-950 shadow-sm shadow-black/20 transition hover:brightness-105 disabled:opacity-50"
          >
            {addingItem ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            <span>{t('wishlist.addButton')}</span>
          </button>
        </form>
      )}

      {/* Items List */}
      {wishlist.items.length === 0 ? (
        <div className="space-y-2 rounded-2xl border border-dashed border-amber-200/30 bg-black/25 p-5 text-center backdrop-blur-sm">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl border border-amber-200/25 bg-festive-gold/20 text-amber-200">
            <Gift className="h-5 w-5" />
          </div>
          <p className="text-xs font-bold text-amber-50">
            {t('wishlist.emptyItemsTitle', { defaultValue: 'Ваш вишлист пока пуст' })}
          </p>
          <p className="text-[11px] leading-relaxed text-amber-100/75">
            {t('wishlist.emptyItemsDesc', {
              defaultValue:
                'Добавьте желания вручную, вставьте ссылку или попросите ИИ-помощника собрать вишлист за вас.',
            })}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {wishlist.items.map((item) => {
            const isEditing = editingItemId === item.id;
            const showThumb = Boolean(item.imageUrl && !brokenImages[item.id]);

            if (isEditing) {
              return (
                <form
                  key={item.id}
                  onSubmit={handleSaveEditItem}
                  className="space-y-2 rounded-2xl border border-amber-200/40 bg-black/40 p-3 backdrop-blur-sm"
                >
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="col-span-2 rounded-xl border border-amber-200/20 bg-black/40 px-2.5 py-1.5 text-xs text-amber-50 focus:border-festive-gold focus:outline-none"
                    />
                    <input
                      type="number"
                      min={0}
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      placeholder={currency}
                      className="rounded-xl border border-amber-200/20 bg-black/40 px-2.5 py-1.5 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    value={editComment}
                    onChange={(e) => setEditComment(e.target.value)}
                    placeholder={t('wishlist.commentPlaceholder')}
                    className="w-full rounded-xl border border-amber-200/20 bg-black/40 px-2.5 py-1.5 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingItemId(null)}
                      className="rounded-lg border border-white/20 bg-black/25 px-2.5 py-1 text-[11px] text-amber-100/85 hover:bg-black/40"
                    >
                      {t('profile.cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={savingEditItem}
                      className="rounded-lg bg-festive-gold px-3 py-1 text-[11px] font-bold text-stone-950"
                    >
                      {t('profile.save')}
                    </button>
                  </div>
                </form>
              );
            }

            return (
              <div
                key={item.id}
                className="flex items-start gap-3 rounded-2xl border border-amber-200/20 bg-black/25 p-3 backdrop-blur-sm"
              >
                {showThumb ? (
                  <img
                    src={item.imageUrl!}
                    alt={item.title}
                    onError={() => setBrokenImages((prev) => ({ ...prev, [item.id]: true }))}
                    className="h-12 w-12 shrink-0 rounded-xl border border-amber-200/20 object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-amber-200/20 bg-festive-gold/15 text-amber-200">
                    <Gift className="h-5 w-5" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold leading-snug text-amber-50">{item.title}</p>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEditItem(item)}
                        aria-label={t('wishlist.editItem', { defaultValue: 'Редактировать' })}
                        className="rounded-lg p-1 text-amber-100/70 hover:bg-white/10 hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setItemToDelete(item)}
                        aria-label={t('wishlist.deleteItemConfirm')}
                        className="rounded-lg p-1 text-amber-100/70 hover:bg-black/40 hover:text-rose-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {item.price !== null && (
                      <span className="rounded-md border border-amber-200/20 bg-black/35 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                        {formatMoney(item.price, item.currency, i18n.language)}
                      </span>
                    )}
                    {item.fitsBudget === true && (
                      <span className="rounded-md border border-emerald-300/25 bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                        ✓ {t('wishlist.fitsBudget')}
                      </span>
                    )}
                    {item.fitsBudget === false && (
                      <span className="rounded-md border border-amber-300/25 bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                        {t('wishlist.overBudget')}
                      </span>
                    )}
                    {item.url && isSafeHttpUrl(item.url) && (
                      <button
                        type="button"
                        onClick={() => openExternalLink(item.url!)}
                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-200 hover:text-white hover:underline"
                      >
                        <span>{t('wishlist.openLink')}</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>

                  {item.comment && (
                    <p className="mt-1 text-[11px] text-amber-100/75">{item.comment}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Wishlist Profile: Sizes + Interests/Hobbies (directly in main wishlist!) */}
      <form
        onSubmit={handleSaveMeta}
        className="space-y-3 rounded-2xl border border-amber-200/25 bg-black/25 p-3.5 backdrop-blur-sm"
      >
        <div className="flex items-center gap-2 text-xs font-extrabold text-amber-200">
          <Sparkles className="h-3.5 w-3.5 text-festive-gold" />
          <span>
            {t('wishlist.interestsAndSizesTitle', {
              defaultValue: 'Интересы, хобби и размеры',
            })}
          </span>
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-notes`}
            className="mb-1 block text-[11px] font-medium text-amber-100/85"
          >
            {t('wishlist.notesLabel')}
          </label>
          <textarea
            id={`${idPrefix}-notes`}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('wishlist.notesPlaceholder')}
            className="w-full rounded-xl border border-amber-200/20 bg-black/35 px-3 py-2 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-sizes`}
            className="mb-1 block text-[11px] font-medium text-amber-100/85"
          >
            {t('wishlist.sizesLabel')}
          </label>
          <input
            id={`${idPrefix}-sizes`}
            type="text"
            value={sizes}
            onChange={(e) => setSizes(e.target.value)}
            placeholder={t('wishlist.sizesPlaceholder')}
            className="w-full rounded-xl border border-amber-200/20 bg-black/35 px-3 py-2 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={savingMeta}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300/25 bg-festive-pine py-2 text-xs font-bold text-white shadow-sm shadow-black/20 transition hover:brightness-110 disabled:opacity-50"
        >
          {savingMeta ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : metaSaved ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          <span>{metaSaved ? t('wishlist.saved') : t('profile.save', { defaultValue: 'Сохранить' })}</span>
        </button>
      </form>

      {/* Separate Anti-Wishlist Card */}
      <form
        onSubmit={handleSaveMeta}
        className="space-y-2.5 rounded-2xl border border-rose-300/40 bg-black/45 p-3.5 shadow-inner shadow-black/25 backdrop-blur-sm"
      >
        <div className="flex items-center gap-2 text-xs font-extrabold text-rose-100">
          <Ban className="h-3.5 w-3.5 text-rose-400" />
          <span>
            {t('wishlist.antiWishlistTitle', {
              defaultValue: 'Анти-вишлист',
            })}
          </span>
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-anti`}
            className="mb-1 block text-[11px] font-medium text-rose-100/85"
          >
            {t('wishlist.antiWishlistLabel')}
          </label>
          <textarea
            id={`${idPrefix}-anti`}
            rows={2}
            value={antiWishlist}
            onChange={(e) => setAntiWishlist(e.target.value)}
            placeholder={t('wishlist.antiWishlistPlaceholder')}
            className="w-full rounded-xl border border-rose-300/30 bg-black/45 px-3 py-2 text-xs text-white placeholder:text-rose-100/45 focus:border-rose-300 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={savingMeta}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-300/40 bg-rose-500/25 py-2 text-xs font-bold text-rose-50 transition hover:bg-rose-500/35 disabled:opacity-50"
        >
          {savingMeta ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : metaSaved ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          <span>
            {metaSaved
              ? t('wishlist.saved')
              : t('wishlist.saveAntiWishlist', { defaultValue: 'Сохранить анти-вишлист' })}
          </span>
        </button>
      </form>

      {/* Collapsible Anonymous PVZ Delivery */}
      {allowAnonymousDelivery && (
        <div className="overflow-hidden rounded-2xl border border-amber-200/20 bg-black/25 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setDetailsOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-bold text-amber-50 hover:bg-white/5"
          >
            <span className="flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5 text-festive-gold" />
              <span>{t('wishlist.deliveryToggle')}</span>
            </span>
            {detailsOpen ? (
              <ChevronUp className="h-4 w-4 text-amber-200/80" />
            ) : (
              <ChevronDown className="h-4 w-4 text-amber-200/80" />
            )}
          </button>

          {detailsOpen && (
            <form onSubmit={handleSaveMeta} className="space-y-3 border-t border-amber-200/15 p-3.5">
              <div className="space-y-2.5 rounded-xl border border-amber-200/15 bg-black/25 p-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-amber-50">
                  <input
                    type="checkbox"
                    checked={needsDelivery}
                    onChange={(e) => setNeedsDelivery(e.target.checked)}
                    className="h-4 w-4 accent-festive-gold"
                  />
                  <span>{t('wishlist.deliveryToggle')}</span>
                </label>

                {needsDelivery && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={deliveryCity}
                        onChange={(e) => setDeliveryCity(e.target.value)}
                        placeholder={t('wishlist.cityPlaceholder')}
                        className="rounded-xl border border-amber-200/20 bg-black/35 px-2.5 py-2 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
                      />
                      <select
                        value={deliveryProvider}
                        onChange={(e) => setDeliveryProvider(e.target.value)}
                        className="rounded-xl border border-amber-200/20 bg-black/35 px-2.5 py-2 text-xs text-amber-50 focus:border-festive-gold focus:outline-none"
                      >
                        {DELIVERY_PROVIDERS.map((p) => (
                          <option key={p} value={p} className="bg-stone-900 text-amber-50">
                            {localizeDeliveryProvider(p, i18n.language)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      type="text"
                      value={pickupPointAddress}
                      onChange={(e) => setPickupPointAddress(e.target.value)}
                      placeholder={t('wishlist.pickupAddressPlaceholder')}
                      className="w-full rounded-xl border border-amber-200/20 bg-black/35 px-2.5 py-2 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
                    />
                    <input
                      type="text"
                      value={pickupPointNote}
                      onChange={(e) => setPickupPointNote(e.target.value)}
                      placeholder={t('wishlist.pickupNotePlaceholder')}
                      className="w-full rounded-xl border border-amber-200/20 bg-black/35 px-2.5 py-2 text-xs text-amber-50 placeholder:text-amber-100/45 focus:border-festive-gold focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={savingMeta}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300/25 bg-festive-pine py-2 text-xs font-bold text-white shadow-sm shadow-black/20 transition hover:brightness-110 disabled:opacity-50"
              >
                {savingMeta ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : metaSaved ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{metaSaved ? t('wishlist.saved') : t('wishlist.saveButton')}</span>
              </button>
            </form>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(itemToDelete)}
        loading={deletingItem}
        variant="danger"
        title={t('wishlist.deleteItemTitle')}
        description={t('wishlist.deleteItemDesc')}
        confirmLabel={t('wishlist.deleteItemConfirm')}
        cancelLabel={t('profile.cancel')}
        onConfirm={handleConfirmDeleteItem}
        onCancel={() => {
          if (!deletingItem) setItemToDelete(null);
        }}
      />
    </div>
  );
}
