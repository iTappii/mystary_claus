import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Ban,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Gift,
  Loader2,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  PartyPopper,
  Pencil,
  Send,
  Share2,
  Shuffle,
  Sparkles,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import {
  Currency,
  DELIVERY_PROVIDERS,
  DeliveryStatus,
  formatMoney,
} from '@mystery-claus/shared';
import { ApiError, apiRequest, isSafeHttpUrl } from '../lib/api';
import { getDateLocale } from '../lib/i18n';
import { getSocket } from '../lib/socket';
import { Avatar } from '../components/Avatar';
import { WishlistTab } from '../components/WishlistTab';
import { AnonymousChatTab, type ChatUnreadCounts } from '../components/AnonymousChatTab';
import { RevealTab } from '../components/RevealTab';
import { triggerHaptic } from '../lib/telegram';

interface GroupMemberDto {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  isOrganizer: boolean;
  hasWishlist: boolean;
  hasBoughtGift?: boolean;
  hasReceivedGift?: boolean;
}

interface GroupDetailDto {
  id: string;
  title: string;
  inviteCode: string;
  budgetAmount: number;
  currency: Currency;
  drawAt: string;
  eventDate: string;
  allowAnonymousDelivery: boolean;
  status: 'OPEN' | 'DRAWN' | 'REVEALED';
  isOrganizer: boolean;
  myMemberId: string | null;
  members: GroupMemberDto[];
  progress: {
    total: number;
    bought: number;
    received: number;
  };
}

interface ExclusionDto {
  id: string;
  fromMemberId: string;
  toMemberId: string;
  fromName: string;
  toName: string;
}

interface MyAssignmentDto {
  giftBought: boolean;
  giftReceived: boolean;
  deliveryStatus: DeliveryStatus;
  deliveryCarrier: string | null;
  trackingCode: string | null;
  deliveryNote: string | null;
  receiver: {
    displayName: string;
    avatarUrl: string | null;
    wishlist: {
      antiWishlist: string | null;
      sizes: string | null;
      notes: string | null;
      needsDelivery: boolean;
      deliveryCity: string | null;
      deliveryProvider: string | null;
      pickupPointAddress: string | null;
      pickupPointNote: string | null;
      items: Array<{
        id: string;
        title: string;
        comment: string | null;
        url: string | null;
        imageUrl: string | null;
        price: number | null;
        currency: Currency;
        marketplace: string | null;
        fitsBudget: boolean | null;
      }>;
    } | null;
  };
}

interface MyIncomingDto {
  giftBought: boolean;
  giftReceived: boolean;
  deliveryStatus: DeliveryStatus;
  deliveryCarrier: string | null;
  trackingCode: string | null;
  deliveryNote: string | null;
}

type GroupTab = 'members' | 'wishlist' | 'recipient' | 'chat' | 'reveal';

const VALID_TABS: readonly GroupTab[] = ['members', 'wishlist', 'recipient', 'chat', 'reveal'];

function parseTabParam(raw: string | null): GroupTab | null {
  if (raw && (VALID_TABS as readonly string[]).includes(raw)) {
    return raw as GroupTab;
  }
  return null;
}

function toDateTimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function GroupPage() {
  const { t, i18n } = useTranslation();
  const dateLocale = getDateLocale(i18n.language);
  const navigate = useNavigate();

  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const tabParam = parseTabParam(searchParams.get('tab'));
  const initialChannelParam =
    searchParams.get('channel') === 'santa' ? 'santa' : 'recipient';

  const [group, setGroup] = useState<GroupDetailDto | null>(null);
  const [exclusions, setExclusions] = useState<ExclusionDto[]>([]);
  const [assignment, setAssignment] = useState<MyAssignmentDto | null>(null);
  const [incoming, setIncoming] = useState<MyIncomingDto | null>(null);
  const [chatUnread, setChatUnread] = useState<ChatUnreadCounts>({
    recipient: 0,
    santa: 0,
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<GroupTab>(tabParam || 'members');

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedTrack, setCopiedTrack] = useState(false);

  // Exclusion form state
  const [fromMemberId, setFromMemberId] = useState('');
  const [toMemberId, setToMemberId] = useState('');
  const [mutual, setMutual] = useState(true);
  const [savingExclusion, setSavingExclusion] = useState(false);

  // Draw state
  const [drawing, setDrawing] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);

  // Edit group modal state (organizer only, OPEN status)
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editBudget, setEditBudget] = useState('');
  const [editCurrency, setEditCurrency] = useState<Currency>('KZT');
  const [editDrawAt, setEditDrawAt] = useState('');
  const [editEventDate, setEditEventDate] = useState('');
  const [editAllowDelivery, setEditAllowDelivery] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Leave group modal state (non-organizer only, OPEN status)
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  // Giver delivery form state
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus>('SHIPPED');
  const [deliveryCarrier, setDeliveryCarrier] = useState<string>(DELIVERY_PROVIDERS[0]);
  const [trackingCode, setTrackingCode] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [deliverySaved, setDeliverySaved] = useState(false);
  const [togglingBought, setTogglingBought] = useState(false);
  const [togglingReceived, setTogglingReceived] = useState(false);

  // AI gift ideas for giver
  const [aiIdeas, setAiIdeas] = useState<
    Array<{
      title: string;
      approxPrice: string;
      reason: string;
      kaspiSearchUrl: string;
      wbSearchUrl: string;
    }>
  >([]);
  const [loadingIdeas, setLoadingIdeas] = useState(false);

  // Sync tab with URL searchParams (e.g. clicking a live notification toast while on GroupPage)
  useEffect(() => {
    if (tabParam) {
      setTab(tabParam);
    }
  }, [tabParam]);

  const loadChatUnread = useCallback(async (groupId: string) => {
    try {
      const res = await apiRequest<{
        recipient?: number;
        santa?: number;
        total?: number;
        unread?: { recipient?: number; santa?: number; total?: number };
      }>(`/api/groups/${groupId}/chat/unread`);
      const data = res?.unread ?? res;
      const recipient = Number(data?.recipient ?? 0) || 0;
      const santa = Number(data?.santa ?? 0) || 0;
      setChatUnread({
        recipient,
        santa,
        total: Number(data?.total ?? recipient + santa) || 0,
      });
    } catch {
      // Unread endpoint is best-effort
    }
  }, []);

  const loadGroup = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiRequest<{ group: GroupDetailDto }>(`/api/groups/${id}`);
      setGroup(res.group);

      if (res.group.isOrganizer) {
        const exRes = await apiRequest<{ exclusions: ExclusionDto[] }>(
          `/api/groups/${id}/exclusions`,
        );
        setExclusions(exRes.exclusions);
      }

      if (res.group.status !== 'OPEN') {
        const [aRes, inRes] = await Promise.all([
          apiRequest<{ assignment: MyAssignmentDto | null }>(`/api/groups/${id}/my-assignment`),
          apiRequest<{ incoming: MyIncomingDto | null }>(`/api/groups/${id}/my-incoming`),
        ]);
        setAssignment(aRes.assignment);
        setIncoming(inRes.incoming);
        void loadChatUnread(id);

        if (aRes.assignment) {
          setDeliveryStatus(
            aRes.assignment.deliveryStatus === 'NONE' ? 'SHIPPED' : aRes.assignment.deliveryStatus,
          );
          setDeliveryCarrier(
            aRes.assignment.deliveryCarrier ||
              aRes.assignment.receiver.wishlist?.deliveryProvider ||
              DELIVERY_PROVIDERS[0],
          );
          setTrackingCode(aRes.assignment.trackingCode || '');
          setDeliveryNote(aRes.assignment.deliveryNote || '');
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('group.loadError'));
    } finally {
      setLoading(false);
    }
  }, [id, loadChatUnread, t]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  // Increment chat unread badge live when a message arrives while not viewing the chat tab
  useEffect(() => {
    if (!id || tab === 'chat') return;
    const sock = getSocket();
    if (!sock) return;

    const handleIncoming = (payload: { groupId: string; channel: 'recipient' | 'santa' }) => {
      if (payload.groupId !== id) return;
      setChatUnread((prev) => ({
        recipient: prev.recipient + (payload.channel === 'recipient' ? 1 : 0),
        santa: prev.santa + (payload.channel === 'santa' ? 1 : 0),
        total: prev.total + 1,
      }));
    };

    sock.on('chat:message', handleIncoming);
    return () => {
      sock.off('chat:message', handleIncoming);
    };
  }, [id, tab]);

  const handleCopyCode = async () => {
    if (!group) return;
    await navigator.clipboard.writeText(group.inviteCode);
    triggerHaptic('success');
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyInviteLink = async () => {
    if (!group) return;
    const url = `${window.location.origin}/join/${group.inviteCode}`;
    await navigator.clipboard.writeText(url);
    triggerHaptic('success');
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  const openEditModal = () => {
    if (!group) return;
    setEditTitle(group.title);
    setEditBudget(String(group.budgetAmount));
    setEditCurrency(group.currency);
    setEditDrawAt(toDateTimeLocal(group.drawAt));
    setEditEventDate(toDateTimeLocal(group.eventDate));
    setEditAllowDelivery(group.allowAnonymousDelivery);
    setEditError(null);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!group) return;
    setEditError(null);
    setSavingEdit(true);
    try {
      await apiRequest(`/api/groups/${group.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle.trim(),
          budgetAmount: Number(editBudget),
          currency: editCurrency,
          drawAt: new Date(editDrawAt).toISOString(),
          eventDate: new Date(editEventDate).toISOString(),
          allowAnonymousDelivery: editAllowDelivery,
        }),
      });
      triggerHaptic('success');
      setEditOpen(false);
      await loadGroup();
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : t('group.editError'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!group) return;
    setLeaveError(null);
    setLeaving(true);
    try {
      await apiRequest(`/api/groups/${group.id}/leave`, { method: 'POST' });
      triggerHaptic('success');
      navigate('/', { replace: true });
    } catch (err) {
      setLeaveError(err instanceof ApiError ? err.message : t('group.leaveError'));
      setLeaving(false);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!group) return;
    try {
      await apiRequest(`/api/groups/${group.id}/members/${memberId}`, { method: 'DELETE' });
      await loadGroup();
    } catch (err) {
      setDrawError(err instanceof ApiError ? err.message : t('group.members.removeError'));
    }
  };

  const handleAddExclusion = async (e: FormEvent) => {
    e.preventDefault();
    if (!group || !fromMemberId || !toMemberId || fromMemberId === toMemberId) return;
    setSavingExclusion(true);
    setDrawError(null);
    try {
      await apiRequest(`/api/groups/${group.id}/exclusions`, {
        method: 'POST',
        body: JSON.stringify({ fromMemberId, toMemberId, mutual }),
      });
      setFromMemberId('');
      setToMemberId('');
      await loadGroup();
    } catch (err) {
      setDrawError(err instanceof ApiError ? err.message : t('group.exclusions.addError'));
    } finally {
      setSavingExclusion(false);
    }
  };

  const handleDeleteExclusion = async (exclusionId: string) => {
    if (!group) return;
    await apiRequest(`/api/groups/${group.id}/exclusions/${exclusionId}`, { method: 'DELETE' });
    await loadGroup();
  };

  const handleRunDraw = async () => {
    if (!group) return;
    setDrawing(true);
    setDrawError(null);
    try {
      await apiRequest(`/api/groups/${group.id}/draw`, { method: 'POST' });
      triggerHaptic('success');
      await loadGroup();
      setTab('recipient');
    } catch (err) {
      setDrawError(err instanceof ApiError ? err.message : t('group.draw.error'));
    } finally {
      setDrawing(false);
    }
  };

  const handleToggleBought = async () => {
    if (!group || !assignment) return;
    setTogglingBought(true);
    try {
      await apiRequest(`/api/groups/${group.id}/my-assignment/bought`, {
        method: 'PATCH',
        body: JSON.stringify({ value: !assignment.giftBought }),
      });
      triggerHaptic('success');
      await loadGroup();
    } finally {
      setTogglingBought(false);
    }
  };

  const handleToggleReceived = async () => {
    if (!group || !incoming) return;
    setTogglingReceived(true);
    try {
      await apiRequest(`/api/groups/${group.id}/my-incoming/received`, {
        method: 'PATCH',
        body: JSON.stringify({ value: !incoming.giftReceived }),
      });
      triggerHaptic('success');
      await loadGroup();
    } finally {
      setTogglingReceived(false);
    }
  };

  const handleSaveDelivery = async (e: FormEvent) => {
    e.preventDefault();
    if (!group) return;
    setSavingDelivery(true);
    setDeliverySaved(false);
    try {
      await apiRequest(`/api/groups/${group.id}/my-assignment/delivery`, {
        method: 'PATCH',
        body: JSON.stringify({
          deliveryStatus,
          deliveryCarrier,
          trackingCode: trackingCode.trim() || null,
          deliveryNote: deliveryNote.trim() || null,
        }),
      });
      setDeliverySaved(true);
      triggerHaptic('success');
      await loadGroup();
      window.setTimeout(() => setDeliverySaved(false), 3000);
    } finally {
      setSavingDelivery(false);
    }
  };

  const handleLoadAiIdeas = async () => {
    if (!group) return;
    setLoadingIdeas(true);
    try {
      const res = await apiRequest<{
        ideas: Array<{
          title: string;
          approxPrice: string;
          reason: string;
          kaspiSearchUrl: string;
          wbSearchUrl: string;
        }>;
      }>(`/api/groups/${group.id}/ai-gift-ideas`, { method: 'POST' });
      setAiIdeas(res.ideas);
    } catch (err) {
      setDrawError(err instanceof ApiError ? err.message : t('group.recipient.aiIdeasError'));
    } finally {
      setLoadingIdeas(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-festive-gold" />
      </div>
    );
  }

  if (error || !group) {
    return (
      <div className="glass-card mx-auto max-w-md rounded-3xl p-6 text-center">
        <p className="text-sm text-rose-200">{error || t('group.notFound')}</p>
        <Link
          to="/"
          className="mt-4 inline-block rounded-xl bg-festive-gold px-4 py-2 text-xs font-bold text-winter-950"
        >
          {t('group.backToGroups')}
        </Link>
      </div>
    );
  }

  const inviteUrl = `${window.location.origin}/join/${group.inviteCode}`;
  const telegramShareUrl = `https://t.me/share/url?url=${encodeURIComponent(
    inviteUrl,
  )}&text=${encodeURIComponent(
    t('group.shareTelegramText', { title: group.title, code: group.inviteCode }),
  )}`;

  const deliveryStatusLabel = (status: DeliveryStatus): string =>
    t(`group.deliveryStatus.${status}`);

  return (
    <div className="space-y-5">
      {/* Top bar with Back link & Pinned Copyable Invite Code in corner */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-festive-gold"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{t('group.myGroups')}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyCode}
            title={t('group.copyCodeTitle')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-festive-gold/40 bg-festive-gold/15 px-3 py-1.5 font-mono text-xs font-bold text-festive-gold transition hover:bg-festive-gold/25"
          >
            <span>{group.inviteCode}</span>
            {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>

          {group.status === 'OPEN' && (
            <>
              <button
                type="button"
                onClick={handleCopyInviteLink}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-winter-800/80 px-3 py-1.5 text-xs font-semibold text-white transition hover:border-festive-gold/40"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span>{t('group.copied')}</span>
                  </>
                ) : (
                  <>
                    <Share2 className="h-3.5 w-3.5" />
                    <span>{t('group.copyLink')}</span>
                  </>
                )}
              </button>

              <a
                href={telegramShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/30"
              >
                <Send className="h-3.5 w-3.5 text-sky-300" />
                <span>{t('group.shareTelegram')}</span>
              </a>
            </>
          )}
        </div>
      </div>

      {/* Group Summary Card */}
      <div className="glass-card rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-extrabold text-white">{group.title}</h1>

          {group.status === 'OPEN' && group.isOrganizer && (
            <button
              type="button"
              onClick={openEditModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-winter-800/80 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-festive-gold/40 hover:text-festive-gold"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>{t('group.editButton')}</span>
            </button>
          )}

          {group.status === 'OPEN' && !group.isOrganizer && (
            <button
              type="button"
              onClick={() => {
                setLeaveError(null);
                setLeaveConfirmOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-festive-red/35 bg-festive-red/10 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-festive-red/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t('group.leaveButton')}</span>
            </button>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-300">
          <span className="inline-flex items-center gap-1">
            <Gift className="h-3.5 w-3.5 text-festive-gold" />
            {t('group.budget')}{' '}
            <strong className="text-white">{formatMoney(group.budgetAmount, group.currency)}</strong>
          </span>
          <span className="inline-flex items-center gap-1">
            <Shuffle className="h-3.5 w-3.5 text-sky-300" />
            {t('group.drawDate')}{' '}
            {new Date(group.drawAt).toLocaleString(dateLocale, {
              dateStyle: 'short',
              timeStyle: 'short',
            })}
          </span>
          <span className="inline-flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5 text-festive-pine" />
            {t('group.eventDate')} {new Date(group.eventDate).toLocaleDateString(dateLocale)}
          </span>
        </div>

        {/* Aggregate Progress (strictly zero pair leakage) */}
        {group.status !== 'OPEN' && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-winter-950/60 p-3">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">{t('group.boughtProgress')}</span>
                <span className="font-bold text-festive-gold">
                  {group.progress.bought} / {group.progress.total}
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-winter-800">
                <div
                  className="h-full rounded-full bg-festive-gold transition-all"
                  style={{
                    width: `${group.progress.total ? (group.progress.bought / group.progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-winter-950/60 p-3">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">{t('group.receivedProgress')}</span>
                <span className="font-bold text-emerald-400">
                  {group.progress.received} / {group.progress.total}
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-winter-800">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-all"
                  style={{
                    width: `${group.progress.total ? (group.progress.received / group.progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Incoming Gift Status & Anonymous PVZ Tracking Card for Receiver */}
        {group.status !== 'OPEN' && incoming && (
          <div className="mt-4 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-200">
                <Package className="h-4 w-4" />
                <span>{t('group.incomingTitle')}</span>
              </p>
              <p className="text-xs text-slate-200">
                {incoming.giftReceived
                  ? t('group.incomingReceived')
                  : incoming.deliveryStatus !== 'NONE'
                    ? `${deliveryStatusLabel(incoming.deliveryStatus)}${incoming.deliveryCarrier ? ` (${incoming.deliveryCarrier})` : ''}`
                    : incoming.giftBought
                      ? t('group.incomingBought')
                      : t('group.incomingChoosing')}
              </p>

              {incoming.trackingCode && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(incoming.trackingCode || '');
                      setCopiedTrack(true);
                      window.setTimeout(() => setCopiedTrack(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-festive-gold/40 bg-winter-950/70 px-2.5 py-1 font-mono text-xs font-bold text-festive-gold"
                  >
                    <span>
                      {t('group.trackingCodePrefix', { code: incoming.trackingCode })}
                    </span>
                    {copiedTrack ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {incoming.deliveryNote && (
                    <span className="text-[11px] text-slate-300">{incoming.deliveryNote}</span>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={togglingReceived}
              onClick={handleToggleReceived}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                incoming.giftReceived
                  ? 'border border-emerald-400/50 bg-emerald-500/25 text-emerald-100'
                  : 'bg-emerald-500 text-winter-950 hover:brightness-105'
              }`}
            >
              {togglingReceived ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>
                {incoming.giftReceived ? t('group.markReceivedDone') : t('group.markReceived')}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Navigation Tabs */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <button
          type="button"
          onClick={() => setTab('members')}
          className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-bold transition ${
            tab === 'members'
              ? 'border-festive-gold bg-festive-gold text-winter-950'
              : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>{t('group.tabs.members', { count: group.members.length })}</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('wishlist')}
          className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-bold transition ${
            tab === 'wishlist'
              ? 'border-festive-gold bg-festive-gold text-winter-950'
              : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          <span>{t('group.tabs.wishlist')}</span>
        </button>

        <button
          type="button"
          disabled={group.status === 'OPEN'}
          onClick={() => setTab('recipient')}
          className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-bold transition disabled:opacity-40 ${
            tab === 'recipient'
              ? 'border-festive-gold bg-festive-gold text-winter-950'
              : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
          }`}
        >
          <Gift className="h-4 w-4" />
          <span>{t('group.tabs.recipient')}</span>
        </button>

        <button
          type="button"
          disabled={group.status === 'OPEN'}
          onClick={() => setTab('chat')}
          className={`relative flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-bold transition disabled:opacity-40 ${
            tab === 'chat'
              ? 'border-festive-gold bg-festive-gold text-winter-950'
              : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
          }`}
        >
          <MessageCircle className="h-4 w-4" />
          <span>{t('group.tabs.chat')}</span>
          {chatUnread.total > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[10px] font-bold text-white">
              {chatUnread.total > 9 ? '9+' : chatUnread.total}
            </span>
          )}
        </button>

        <button
          type="button"
          disabled={group.status === 'OPEN'}
          onClick={() => setTab('reveal')}
          className={`col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-bold transition disabled:opacity-40 ${
            tab === 'reveal'
              ? 'border-festive-gold bg-festive-gold text-winter-950'
              : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
          }`}
        >
          <PartyPopper className="h-4 w-4" />
          <span>{t('group.tabs.reveal')}</span>
        </button>
      </div>

      {/* TAB: MEMBERS & ORGANIZER CONTROLS */}
      {tab === 'members' && (
        <div className="space-y-5">
          {drawError && (
            <div className="rounded-2xl border border-festive-red/40 bg-festive-red/15 px-4 py-3 text-xs text-rose-200">
              {drawError}
            </div>
          )}

          <div className="glass-card rounded-3xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-white">{t('group.members.title')}</h2>
            <div className="divide-y divide-white/10">
              {group.members.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar avatarUrl={m.avatarUrl} name={m.displayName} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-white">
                          {m.displayName}
                        </span>
                        {m.isOrganizer && <Crown className="h-3.5 w-3.5 text-festive-gold" />}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {m.hasWishlist
                          ? t('group.members.wishlistFilled')
                          : t('group.members.wishlistEmpty')}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {group.status !== 'OPEN' &&
                      group.isOrganizer &&
                      m.hasBoughtGift !== undefined && (
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <span
                            className={`rounded-lg px-2 py-0.5 font-medium ${
                              m.hasBoughtGift
                                ? 'bg-festive-gold/20 text-festive-gold'
                                : 'bg-white/5 text-slate-400'
                            }`}
                          >
                            {m.hasBoughtGift
                              ? t('group.members.bought')
                              : t('group.members.choosing')}
                          </span>
                          {m.hasReceivedGift !== undefined && (
                            <span
                              className={`rounded-lg px-2 py-0.5 font-medium ${
                                m.hasReceivedGift
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-white/5 text-slate-400'
                              }`}
                            >
                              {m.hasReceivedGift
                                ? t('group.members.received')
                                : t('group.members.waiting')}
                            </span>
                          )}
                        </div>
                      )}

                    {group.isOrganizer && group.status === 'OPEN' && !m.isOrganizer && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m.id)}
                        title={t('group.members.removeTitle')}
                        className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:border-festive-red/40 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {group.isOrganizer && group.status === 'OPEN' && (
            <div className="glass-card rounded-3xl p-5 space-y-5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Ban className="h-4 w-4 text-festive-gold" />
                  <span>{t('group.exclusions.title')}</span>
                </h2>
                <p className="mt-1 text-xs text-slate-400">{t('group.exclusions.desc')}</p>

                <form onSubmit={handleAddExclusion} className="mt-3 grid gap-2 sm:grid-cols-3">
                  <select
                    value={fromMemberId}
                    onChange={(e) => setFromMemberId(e.target.value)}
                    className="rounded-xl border border-white/15 bg-winter-950/70 px-3 py-2 text-xs text-white"
                  >
                    <option value="">{t('group.exclusions.member1Placeholder')}</option>
                    {group.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>

                  <select
                    value={toMemberId}
                    onChange={(e) => setToMemberId(e.target.value)}
                    className="rounded-xl border border-white/15 bg-winter-950/70 px-3 py-2 text-xs text-white"
                  >
                    <option value="">{t('group.exclusions.member2Placeholder')}</option>
                    {group.members
                      .filter((m) => m.id !== fromMemberId)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.displayName}
                        </option>
                      ))}
                  </select>

                  <button
                    type="submit"
                    disabled={savingExclusion || !fromMemberId || !toMemberId}
                    className="rounded-xl bg-winter-700 px-3 py-2 text-xs font-bold text-white hover:bg-winter-700/80 disabled:opacity-50"
                  >
                    {t('group.exclusions.addButton')}
                  </button>
                </form>

                <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mutual}
                    onChange={(e) => setMutual(e.target.checked)}
                    className="accent-festive-gold"
                  />
                  <span>{t('group.exclusions.mutual')}</span>
                </label>

                {exclusions.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {exclusions.map((ex) => (
                      <span
                        key={ex.id}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-winter-950/70 px-3 py-1 text-xs text-slate-200"
                      >
                        <span>
                          {ex.fromName} ↛ {ex.toName}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteExclusion(ex.id)}
                          className="text-slate-400 hover:text-rose-300"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-white/10 pt-4">
                <button
                  type="button"
                  disabled={drawing || group.members.length < 3}
                  onClick={handleRunDraw}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-festive-red to-rose-600 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-festive-red/25 transition hover:brightness-110 disabled:opacity-50"
                >
                  {drawing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Shuffle className="h-4 w-4" />
                  )}
                  <span>
                    {group.members.length < 3
                      ? t('group.draw.minMembers', { count: group.members.length })
                      : t('group.draw.runNow')}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: MY WISHLIST + DEEPSEEK AI + PVZ */}
      {tab === 'wishlist' && (
        <WishlistTab
          groupId={group.id}
          allowAnonymousDelivery={group.allowAnonymousDelivery}
          onUpdated={() => void loadGroup()}
        />
      )}

      {/* TAB: MY RECIPIENT + STATUSES + ANONYMOUS PVZ DELIVERY + AI IDEAS */}
      {tab === 'recipient' && assignment && (
        <div className="glass-card rounded-3xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Avatar
                avatarUrl={assignment.receiver.avatarUrl}
                name={assignment.receiver.displayName}
                size="xl"
              />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-festive-gold">
                  {t('group.recipient.youAreSantaFor')}
                </p>
                <h2 className="text-2xl font-extrabold text-white">
                  {assignment.receiver.displayName}
                </h2>
              </div>
            </div>

            <button
              type="button"
              disabled={togglingBought}
              onClick={handleToggleBought}
              className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold transition ${
                assignment.giftBought
                  ? 'border border-festive-gold/50 bg-festive-gold/20 text-festive-gold'
                  : 'bg-festive-gold text-winter-950 hover:brightness-105'
              }`}
            >
              {togglingBought ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Gift className="h-4 w-4" />
              )}
              <span>
                {assignment.giftBought
                  ? t('group.recipient.giftBoughtDone')
                  : t('group.recipient.markGiftBought')}
              </span>
            </button>
          </div>

          {assignment.receiver.wishlist?.needsDelivery && (
            <div className="rounded-2xl border border-festive-pine/40 bg-festive-pine/15 p-4 text-xs text-slate-200 space-y-3">
              <div>
                <div className="flex items-center gap-2 font-bold text-emerald-300">
                  <MapPin className="h-4 w-4" />
                  <span>{t('group.recipient.anonymousDeliveryTitle')}</span>
                </div>
                <p className="mt-1 font-medium text-white">
                  {assignment.receiver.wishlist.deliveryProvider} ·{' '}
                  {assignment.receiver.wishlist.deliveryCity} —{' '}
                  {assignment.receiver.wishlist.pickupPointAddress}
                </p>
                {assignment.receiver.wishlist.pickupPointNote && (
                  <p className="mt-0.5 text-slate-300">
                    {assignment.receiver.wishlist.pickupPointNote}
                  </p>
                )}
              </div>

              {/* Anonymous Tracking / Pickup Code Relay Form */}
              <form
                onSubmit={handleSaveDelivery}
                className="rounded-xl border border-white/10 bg-winter-950/60 p-3.5 space-y-2.5"
              >
                <p className="flex items-center gap-1.5 text-xs font-bold text-festive-gold">
                  <Truck className="h-4 w-4" />
                  <span>{t('group.recipient.relayTrackingTitle')}</span>
                </p>

                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    value={deliveryStatus}
                    onChange={(e) => setDeliveryStatus(e.target.value as DeliveryStatus)}
                    className="rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white"
                  >
                    <option value="PREPARING">{t('group.recipient.statusPreparing')}</option>
                    <option value="SHIPPED">{t('group.recipient.statusShipped')}</option>
                    <option value="READY_FOR_PICKUP">
                      {t('group.recipient.statusReadyForPickup')}
                    </option>
                  </select>

                  <select
                    value={deliveryCarrier}
                    onChange={(e) => setDeliveryCarrier(e.target.value)}
                    className="rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white"
                  >
                    {DELIVERY_PROVIDERS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value)}
                    placeholder={t('group.recipient.trackingPlaceholder')}
                    className="rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                  />

                  <input
                    type="text"
                    value={deliveryNote}
                    onChange={(e) => setDeliveryNote(e.target.value)}
                    placeholder={t('group.recipient.deliveryNotePlaceholder')}
                    className="rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                  />
                </div>

                <div className="flex items-center justify-between">
                  {deliverySaved ? (
                    <span className="text-xs font-semibold text-emerald-300">
                      {t('group.recipient.deliverySent')}
                    </span>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={savingDelivery}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-festive-pine px-4 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-60"
                  >
                    {savingDelivery && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{t('group.recipient.updateDelivery')}</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {assignment.receiver.wishlist?.antiWishlist && (
            <div className="rounded-2xl border border-festive-red/30 bg-festive-red/10 p-4 text-xs">
              <p className="font-bold text-rose-200">{t('group.recipient.antiWishlistTitle')}</p>
              <p className="mt-1 text-slate-200">{assignment.receiver.wishlist.antiWishlist}</p>
            </div>
          )}

          {(assignment.receiver.wishlist?.sizes || assignment.receiver.wishlist?.notes) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {assignment.receiver.wishlist?.sizes && (
                <div className="rounded-2xl border border-white/10 bg-winter-950/50 p-4 text-xs">
                  <p className="font-bold text-festive-gold">{t('group.recipient.sizesTitle')}</p>
                  <p className="mt-1 text-slate-200">{assignment.receiver.wishlist.sizes}</p>
                </div>
              )}
              {assignment.receiver.wishlist?.notes && (
                <div className="rounded-2xl border border-white/10 bg-winter-950/50 p-4 text-xs">
                  <p className="font-bold text-festive-gold">{t('group.recipient.notesTitle')}</p>
                  <p className="mt-1 text-slate-200">{assignment.receiver.wishlist.notes}</p>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-white">{t('group.recipient.wishlistTitle')}</h3>
            {assignment.receiver.wishlist?.items.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {assignment.receiver.wishlist.items.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-white/10 bg-winter-950/60 p-3.5 flex gap-3"
                  >
                    {item.imageUrl && (
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        className="h-16 w-16 rounded-xl object-cover shrink-0 bg-winter-800"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                      {item.price !== null && (
                        <p className="text-xs font-bold text-festive-gold">
                          {formatMoney(item.price, item.currency)}
                        </p>
                      )}
                      {item.comment && (
                        <p className="mt-0.5 text-xs text-slate-400 line-clamp-2">{item.comment}</p>
                      )}
                      {isSafeHttpUrl(item.url) && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-block text-xs font-semibold text-sky-300 underline"
                        >
                          {t('group.recipient.openItem')}
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">{t('group.recipient.emptyWishlist')}</p>
            )}
          </div>

          {/* AI Gift Ideas for Giver */}
          <div className="border-t border-white/10 pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">{t('group.recipient.aiIdeasTitle')}</h3>
              <button
                type="button"
                disabled={loadingIdeas}
                onClick={handleLoadAiIdeas}
                className="inline-flex items-center gap-1.5 rounded-xl bg-festive-gold px-3.5 py-2 text-xs font-bold text-winter-950 transition hover:brightness-105 disabled:opacity-60"
              >
                {loadingIdeas ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{t('group.recipient.aiIdeasButton')}</span>
              </button>
            </div>

            {aiIdeas.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {aiIdeas.map((idea, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl border border-festive-gold/25 bg-winter-950/60 p-3.5 space-y-1.5"
                  >
                    <p className="text-sm font-bold text-white">{idea.title}</p>
                    <p className="text-xs font-semibold text-festive-gold">{idea.approxPrice}</p>
                    <p className="text-xs text-slate-300">{idea.reason}</p>
                    <div className="flex gap-3 pt-1 text-xs font-semibold">
                      {isSafeHttpUrl(idea.kaspiSearchUrl) && (
                        <a
                          href={idea.kaspiSearchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-rose-300 hover:underline"
                        >
                          {t('group.recipient.findOnKaspi')}
                        </a>
                      )}
                      {isSafeHttpUrl(idea.wbSearchUrl) && (
                        <a
                          href={idea.wbSearchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-purple-300 hover:underline"
                        >
                          {t('group.recipient.findOnWb')}
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: 2-CHANNEL ANONYMOUS CHAT */}
      {tab === 'chat' && group.status !== 'OPEN' && (
        <AnonymousChatTab
          groupId={group.id}
          initialChannel={initialChannelParam}
          onUnreadChange={setChatUnread}
        />
      )}

      {/* TAB: REVEAL & THANK-YOU PHOTO */}
      {tab === 'reveal' && group.status !== 'OPEN' && (
        <RevealTab
          groupId={group.id}
          status={group.status}
          isOrganizer={group.isOrganizer}
          onRevealed={loadGroup}
        />
      )}

      {/* Edit Group Modal (Organizer, OPEN) */}
      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="glass-card w-full max-w-md rounded-3xl p-6 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-white">{t('group.editModalTitle')}</h2>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="mt-3 rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200">
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {t('home.groupTitleLabel')}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder={t('home.groupTitlePlaceholder')}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    {t('home.budgetLabel')}
                  </label>
                  <input
                    type="number"
                    required
                    min={100}
                    max={10000000}
                    value={editBudget}
                    onChange={(e) => setEditBudget(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    {t('home.currencyLabel')}
                  </label>
                  <select
                    value={editCurrency}
                    onChange={(e) => setEditCurrency(e.target.value as Currency)}
                    className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                  >
                    <option value="KZT">₸ KZT</option>
                    <option value="RUB">₽ RUB</option>
                    <option value="USD">$ USD</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {t('home.drawAtLabel')}
                </label>
                <input
                  type="datetime-local"
                  required
                  value={editDrawAt}
                  onChange={(e) => setEditDrawAt(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {t('home.eventDateLabel')}
                </label>
                <input
                  type="datetime-local"
                  required
                  value={editEventDate}
                  onChange={(e) => setEditEventDate(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-winter-950/50 p-3 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editAllowDelivery}
                  onChange={(e) => setEditAllowDelivery(e.target.checked)}
                  className="h-4 w-4 accent-festive-gold"
                />
                <span>{t('home.allowDeliveryLabel')}</span>
              </label>

              <button
                type="submit"
                disabled={savingEdit}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-festive-gold py-3 text-sm font-bold text-winter-950 transition hover:brightness-105 disabled:opacity-60"
              >
                {savingEdit && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{t('group.editSave')}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Leave Group Confirmation Modal (Non-organizer, OPEN) */}
      {leaveConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="glass-card w-full max-w-sm rounded-3xl p-6">
            <h3 className="text-lg font-bold text-white">{t('group.leaveConfirmTitle')}</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {t('group.leaveConfirmBody', { title: group.title })}
            </p>

            {leaveError && (
              <div className="mt-3 rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200">
                {leaveError}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={leaving}
                onClick={() => setLeaveConfirmOpen(false)}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5"
              >
                {t('group.leaveCancel')}
              </button>
              <button
                type="button"
                disabled={leaving}
                onClick={handleLeaveGroup}
                className="inline-flex items-center gap-1.5 rounded-xl bg-festive-red px-4 py-2 text-xs font-bold text-white hover:bg-rose-600 disabled:opacity-60"
              >
                {leaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{t('group.leaveConfirmButton')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
