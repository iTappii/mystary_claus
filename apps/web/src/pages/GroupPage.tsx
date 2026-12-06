import { FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Ban,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  ExternalLink,
  Gift,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  Search,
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
  localizeDeliveryProvider,
} from '@mystery-claus/shared/constants';
import {
  ApiError,
  apiRequest,
  copyToClipboard,
  getLocalizedErrorMessage,
  isSafeHttpUrl,
} from '../lib/api';
import { isTelegramWebApp, openExternalLink, openTelegramLink, triggerHaptic } from '../lib/telegram';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { Avatar } from '../components/Avatar';
import { ParticipantsGraph } from '../components/ParticipantsGraph';
import { MyWishlistPanel } from '../components/MyWishlistPanel';
import { AiWishlistTab } from '../components/AiWishlistTab';
import { DetectiveRevealTab } from '../components/DetectiveRevealTab';
import { DrawCeremonyModal } from '../components/DrawCeremonyModal';
import { AnonymousChatTab, type ChatUnreadCounts } from '../components/AnonymousChatTab';
import { ConfirmModal } from '../components/ConfirmModal';
import { GroupSkeleton } from '../components/Skeleton';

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

interface AiGiftIdeaDto {
  title: string;
  approxPrice: string;
  reason: string;
  kaspiSearchUrl: string;
  wbSearchUrl: string;
  ozonSearchUrl?: string;
}

type MainSection = 'members' | 'ai' | 'reveal';
type WishlistSubTab = 'mine' | 'recipient';
type EditSheetSection = 'members' | 'exclusions' | 'settings';

const GROUP_REFRESH_NOTIFICATION_TYPES = new Set([
  'DRAW_COMPLETED',
  'DELIVERY_UPDATED',
  'GIFT_BOUGHT',
  'GIFT_RECEIVED',
  'REVEAL_AVAILABLE',
  'THANK_YOU_RECEIVED',
  'DETECTIVE_ROUND_ADDED',
  'DETECTIVE_CLUE_SUBMITTED',
]);

function toDateTimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function GroupPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { socket, lastNotification } = useNotifications();
  const editModalTitleId = useId();

  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTabParam = searchParams.get('tab');
  const initialChannelParam: 'recipient' | 'santa' =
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

  // Core 3-Tab Navigation + 2 Wishlist Sub-tabs under Participants
  const [mainTab, setMainTab] = useState<MainSection>(() => {
    if (rawTabParam === 'ai') return 'ai';
    if (rawTabParam === 'reveal') return 'reveal';
    return 'members';
  });
  const [wishlistSubTab, setWishlistSubTab] = useState<WishlistSubTab>(() =>
    rawTabParam === 'recipient' ? 'recipient' : 'mine',
  );
  const [wishlistRefreshKey, setWishlistRefreshKey] = useState(0);

  // Anonymous Chat Drawer (available post-draw)
  const [chatDrawerOpen, setChatDrawerOpen] = useState(rawTabParam === 'chat');
  const [chatInitialChannel, setChatInitialChannel] = useState<'recipient' | 'santa'>(
    initialChannelParam,
  );

  // Toast / Copy feedback
  const [copiedCode, setCopiedCode] = useState(false);
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const copyToastTimerRef = useRef<number | null>(null);
  const lastHandledNotifIdRef = useRef<string | null>(null);

  // Organizer Edit Bottom Sheet
  const [organizerSheetOpen, setOrganizerSheetOpen] = useState(false);
  const [editSheetTab, setEditSheetTab] = useState<EditSheetSection>('members');

  // Exclusions form inside Organizer Edit Sheet
  const [fromMemberId, setFromMemberId] = useState('');
  const [toMemberId, setToMemberId] = useState('');
  const [mutual, setMutual] = useState(true);
  const [savingExclusion, setSavingExclusion] = useState(false);

  // Draw state
  const [drawConfirmOpen, setDrawConfirmOpen] = useState(false);
  const [drawCeremonyOpen, setDrawCeremonyOpen] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [offerMutualPairsRetry, setOfferMutualPairsRetry] = useState(false);
  const [allowMutualPairs, setAllowMutualPairs] = useState(false);

  // Member remove / leave / delete group
  const [memberToRemove, setMemberToRemove] = useState<GroupMemberDto | null>(null);
  const [removingMember, setRemovingMember] = useState(false);
  const [deleteGroupConfirmOpen, setDeleteGroupConfirmOpen] = useState(false);
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // Edit group settings state
  const [editTitle, setEditTitle] = useState('');
  const [editBudget, setEditBudget] = useState('');
  const [editCurrency, setEditCurrency] = useState<Currency>('KZT');
  const [editDrawAt, setEditDrawAt] = useState('');
  const [editEventDate, setEditEventDate] = useState('');
  const [editAllowDelivery, setEditAllowDelivery] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Giver delivery & status controls (inside Recipient Wishlist sub-tab)
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus>('SHIPPED');
  const [deliveryCarrier, setDeliveryCarrier] = useState<string>(DELIVERY_PROVIDERS[0]);
  const [trackingCode, setTrackingCode] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [deliveryFormOpen, setDeliveryFormOpen] = useState(false);
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [deliverySaved, setDeliverySaved] = useState(false);
  const [togglingBought, setTogglingBought] = useState(false);
  const [togglingReceived, setTogglingReceived] = useState(false);
  const [recipientError, setRecipientError] = useState<string | null>(null);
  const [brokenRecipientImages, setBrokenRecipientImages] = useState<Record<string, boolean>>({});

  // AI gift ideas for giver
  const [aiIdeas, setAiIdeas] = useState<AiGiftIdeaDto[]>([]);
  const [loadingIdeas, setLoadingIdeas] = useState(false);
  const [aiIdeasError, setAiIdeasError] = useState<string | null>(null);

  const showCopyToast = useCallback((message: string) => {
    if (copyToastTimerRef.current !== null) window.clearTimeout(copyToastTimerRef.current);
    setCopyToast(message);
    copyToastTimerRef.current = window.setTimeout(() => {
      setCopyToast(null);
      copyToastTimerRef.current = null;
    }, 2000);
  }, []);

  useEffect(() => {
    return () => {
      if (copyToastTimerRef.current !== null) window.clearTimeout(copyToastTimerRef.current);
    };
  }, []);

  const selectMainTab = useCallback(
    (next: MainSection) => {
      triggerHaptic('selection');
      setMainTab(next);
      setSearchParams({ tab: next }, { replace: true });
    },
    [setSearchParams],
  );

  // Deep-link sync from notifications / URL params
  useEffect(() => {
    if (!rawTabParam) return;
    if (rawTabParam === 'ai') {
      setMainTab('ai');
    } else if (rawTabParam === 'reveal') {
      setMainTab('reveal');
    } else if (rawTabParam === 'recipient') {
      setMainTab('members');
      setWishlistSubTab('recipient');
    } else if (rawTabParam === 'wishlist') {
      setMainTab('members');
      setWishlistSubTab('mine');
    } else if (rawTabParam === 'chat' && group && group.status !== 'OPEN') {
      setChatInitialChannel(initialChannelParam);
      setChatDrawerOpen(true);
    }
  }, [rawTabParam, initialChannelParam, group]);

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
      // Best-effort
    }
  }, []);

  const loadGroup = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiRequest<{ group: GroupDetailDto }>(`/api/groups/${id}`);
      setGroup(res.group);
      setError(null);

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
            aRes.assignment.deliveryStatus === 'NONE' ||
              aRes.assignment.deliveryStatus === 'DELIVERED'
              ? 'SHIPPED'
              : aRes.assignment.deliveryStatus,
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
      setError(getLocalizedErrorMessage(err, t, 'group.loadError'));
    } finally {
      setLoading(false);
    }
  }, [id, loadChatUnread, t]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  // Auto-play the first-person Santa Sack Draw Ceremony once for every participant after draw
  useEffect(() => {
    if (!group || group.status !== 'DRAWN' || !assignment) return;
    const seenKey = `mc_draw_ceremony_seen_${group.id}`;
    try {
      if (window.localStorage.getItem(seenKey) === '1') return;
      window.localStorage.setItem(seenKey, '1');
    } catch {
      // Ignore storage failures in private webviews
    }
    setDrawCeremonyOpen(true);
  }, [group, assignment]);

  // Refresh unread chat counts cleanly when chat drawer closes
  const closeChatDrawer = useCallback(() => {
    setChatDrawerOpen(false);
    if (id && group && group.status !== 'OPEN') {
      void loadChatUnread(id);
    }
  }, [id, group, loadChatUnread]);

  // Live Socket.IO unread chat badge listener
  useEffect(() => {
    if (!id || chatDrawerOpen || !socket) return;
    const handleIncoming = (payload: { groupId: string; channel: 'recipient' | 'santa' }) => {
      if (payload.groupId !== id) return;
      setChatUnread((prev) => ({
        recipient: prev.recipient + (payload.channel === 'recipient' ? 1 : 0),
        santa: prev.santa + (payload.channel === 'santa' ? 1 : 0),
        total: prev.total + 1,
      }));
    };
    socket.on('chat:message', handleIncoming);
    return () => {
      socket.off('chat:message', handleIncoming);
    };
  }, [id, chatDrawerOpen, socket]);

  // Auto-refresh on live notifications
  useEffect(() => {
    if (!id || !lastNotification) return;
    if (lastHandledNotifIdRef.current === lastNotification.id) return;
    if (
      GROUP_REFRESH_NOTIFICATION_TYPES.has(lastNotification.type) &&
      lastNotification.linkUrl?.includes(`/groups/${id}`)
    ) {
      lastHandledNotifIdRef.current = lastNotification.id;
      void loadGroup();
    }
  }, [id, lastNotification, loadGroup]);

  const openOrganizerSheet = () => {
    if (!group || !group.isOrganizer) return;
    setEditTitle(group.title);
    setEditBudget(String(group.budgetAmount));
    setEditCurrency(group.currency);
    setEditDrawAt(toDateTimeLocal(group.drawAt));
    setEditEventDate(toDateTimeLocal(group.eventDate));
    setEditAllowDelivery(group.allowAnonymousDelivery);
    setEditError(null);
    setDrawError(null);
    setEditSheetTab('members');
    setOrganizerSheetOpen(true);
  };

  const handleCopyCode = async () => {
    if (!group) return;
    const copied = await copyToClipboard(group.inviteCode);
    if (copied) {
      triggerHaptic('success');
      setCopiedCode(true);
      showCopyToast(t('group.codeCopiedToast', { defaultValue: 'Код скопирован!' }));
      window.setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  const handleCopyInviteLink = async () => {
    if (!group) return;
    const botUsername = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME || 'MysteryClausBot').replace(
      /^@/,
      '',
    );
    const url = isTelegramWebApp()
      ? `https://t.me/${botUsername}?start=join_${encodeURIComponent(group.inviteCode)}`
      : `${window.location.origin}/join/${group.inviteCode}`;
    const copied = await copyToClipboard(url);
    if (copied) {
      triggerHaptic('success');
      showCopyToast(t('group.copied'));
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!group) return;
    setEditError(null);
    if (editDrawAt && editEventDate && new Date(editEventDate) < new Date(editDrawAt)) {
      setEditError(t('errors.INVALID_DATES'));
      return;
    }

    setSavingEdit(true);
    try {
      await apiRequest(`/api/groups/${group.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle.trim(),
          budgetAmount: Math.round(Number(editBudget)),
          currency: editCurrency,
          drawAt: new Date(editDrawAt).toISOString(),
          eventDate: new Date(editEventDate).toISOString(),
          allowAnonymousDelivery: editAllowDelivery,
        }),
      });
      triggerHaptic('success');
      setOrganizerSheetOpen(false);
      await loadGroup();
    } catch (err) {
      setEditError(getLocalizedErrorMessage(err, t, 'group.editError'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmRemoveMember = async () => {
    if (!group || !memberToRemove) return;
    setRemovingMember(true);
    setDrawError(null);
    try {
      await apiRequest(`/api/groups/${group.id}/members/${memberToRemove.id}`, {
        method: 'DELETE',
      });
      triggerHaptic('success');
      setMemberToRemove(null);
      await loadGroup();
    } catch (err) {
      setDrawError(getLocalizedErrorMessage(err, t, 'group.members.removeError'));
      setMemberToRemove(null);
    } finally {
      setRemovingMember(false);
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
      triggerHaptic('light');
      await loadGroup();
    } catch (err) {
      setDrawError(getLocalizedErrorMessage(err, t, 'group.exclusions.addError'));
    } finally {
      setSavingExclusion(false);
    }
  };

  const handleDeleteExclusion = async (exclusionId: string) => {
    if (!group) return;
    try {
      await apiRequest(`/api/groups/${group.id}/exclusions/${exclusionId}`, {
        method: 'DELETE',
      });
      triggerHaptic('light');
      await loadGroup();
    } catch (err) {
      setDrawError(getLocalizedErrorMessage(err, t));
    }
  };

  const handleRunDraw = async () => {
    if (!group) return;
    setDrawing(true);
    setDrawError(null);
    try {
      await apiRequest(`/api/groups/${group.id}/draw`, {
        method: 'POST',
        body: JSON.stringify({ avoidMutualPairs: !allowMutualPairs }),
      });
      triggerHaptic('success');
      setDrawConfirmOpen(false);
      setOrganizerSheetOpen(false);
      setOfferMutualPairsRetry(false);
      await loadGroup();
      setMainTab('members');
      setWishlistSubTab('recipient');
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'NO_SOLUTION_WITHOUT_MUTUAL_PAIRS' ||
          err.code === 'ONLY_MUTUAL_PAIRS_POSSIBLE')
      ) {
        setOfferMutualPairsRetry(true);
      }
      setDrawError(getLocalizedErrorMessage(err, t, 'group.draw.error'));
      setDrawConfirmOpen(false);
    } finally {
      setDrawing(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!group) return;
    setDeletingGroup(true);
    try {
      await apiRequest(`/api/groups/${group.id}`, { method: 'DELETE' });
      triggerHaptic('success');
      navigate('/', { replace: true });
    } catch (err) {
      setEditError(getLocalizedErrorMessage(err, t));
      setDeletingGroup(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!group) return;
    setLeaving(true);
    try {
      await apiRequest(`/api/groups/${group.id}/leave`, { method: 'POST' });
      triggerHaptic('success');
      navigate('/', { replace: true });
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'group.leaveError'));
      setLeaving(false);
    }
  };

  const handleToggleBought = async () => {
    if (!group || !assignment || assignment.giftReceived) return;
    setTogglingBought(true);
    setRecipientError(null);
    try {
      await apiRequest(`/api/groups/${group.id}/my-assignment/bought`, {
        method: 'PATCH',
        body: JSON.stringify({ value: !assignment.giftBought }),
      });
      triggerHaptic('success');
      await loadGroup();
    } catch (err) {
      setRecipientError(getLocalizedErrorMessage(err, t));
    } finally {
      setTogglingBought(false);
    }
  };

  const handleToggleReceived = async () => {
    if (!group || !incoming) return;
    setTogglingReceived(true);
    setRecipientError(null);
    try {
      await apiRequest(`/api/groups/${group.id}/my-incoming/received`, {
        method: 'PATCH',
        body: JSON.stringify({ value: !incoming.giftReceived }),
      });
      triggerHaptic('success');
      await loadGroup();
    } catch (err) {
      setRecipientError(getLocalizedErrorMessage(err, t));
    } finally {
      setTogglingReceived(false);
    }
  };

  const handleSaveDelivery = async (e: FormEvent) => {
    e.preventDefault();
    if (!group || assignment?.giftReceived) return;
    setSavingDelivery(true);
    setDeliverySaved(false);
    setRecipientError(null);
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
      window.setTimeout(() => setDeliverySaved(false), 2600);
    } catch (err) {
      setRecipientError(getLocalizedErrorMessage(err, t));
    } finally {
      setSavingDelivery(false);
    }
  };

  const handleLoadAiIdeas = async () => {
    if (!group) return;
    setLoadingIdeas(true);
    setAiIdeasError(null);
    try {
      const res = await apiRequest<{ ideas: AiGiftIdeaDto[] }>(
        `/api/groups/${group.id}/ai-gift-ideas`,
        { method: 'POST' },
      );
      setAiIdeas(res.ideas);
      triggerHaptic('light');
    } catch (err) {
      setAiIdeasError(getLocalizedErrorMessage(err, t, 'group.recipient.aiIdeasError'));
    } finally {
      setLoadingIdeas(false);
    }
  };

  if (loading) {
    return <GroupSkeleton />;
  }

  if (error || !group) {
    return (
      <div className="glass-card mx-auto mt-10 max-w-sm rounded-3xl p-6 text-center">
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

  const botUsername = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME || 'MysteryClausBot').replace(
    /^@/,
    '',
  );
  const telegramInviteUrl = `https://t.me/${botUsername}?start=join_${encodeURIComponent(
    group.inviteCode,
  )}`;
  const telegramShareUrl = `https://t.me/share/url?url=${encodeURIComponent(
    telegramInviteUrl,
  )}&text=${encodeURIComponent(
    t('group.shareTelegramText', { title: group.title, code: group.inviteCode }),
  )}`;

  const myMember = group.members.find((m) => m.id === group.myMemberId);
  const canRunDraw = group.status === 'OPEN' && group.members.length >= 3;

  const topTabs: Array<{ id: MainSection; label: string; icon: typeof Users }> = [
    { id: 'members', label: t('group.tabs.membersShort', { defaultValue: 'Участники' }), icon: Users },
    { id: 'ai', label: t('group.tabs.aiShort', { defaultValue: 'ИИ' }), icon: Bot },
    { id: 'reveal', label: t('group.tabs.reveal'), icon: Search },
  ];

  return (
    <div className="flex flex-1 flex-col gap-3.5 pt-3">
      {/* === COMPACT TMA TOP BAR (Back <-  |  Code / Chat  |  Profile Avatar) === */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            to="/"
            aria-label={t('group.myGroups')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-winter-900/75 text-slate-200 transition hover:border-festive-gold/40 hover:text-festive-gold"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-extrabold text-white">{group.title}</h1>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-festive-gold/90 hover:text-festive-gold"
            >
              <span>{group.inviteCode}</span>
              {copiedCode ? <Check className="h-2.5 w-2.5 text-emerald-400" /> : <Copy className="h-2.5 w-2.5" />}
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {group.status === 'OPEN' ? (
            <button
              type="button"
              onClick={() => openTelegramLink(telegramShareUrl)}
              aria-label={t('group.shareTelegram')}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-sky-400/35 bg-sky-500/15 text-sky-300 transition hover:bg-sky-500/25"
            >
              <Send className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setChatInitialChannel(
                  chatUnread.santa > 0 && chatUnread.recipient === 0
                    ? 'santa'
                    : initialChannelParam,
                );
                setChatDrawerOpen(true);
              }}
              aria-label={t('group.tabs.chat')}
              className="relative flex h-9 w-9 items-center justify-center rounded-full border border-festive-gold/35 bg-festive-gold/15 text-festive-gold transition hover:bg-festive-gold/25"
            >
              <MessageCircle className="h-4 w-4" />
              {chatUnread.total > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[9px] font-bold text-white">
                  {chatUnread.total > 9 ? '9+' : chatUnread.total}
                </span>
              )}
            </button>
          )}

          <Link
            to="/profile"
            aria-label={t('nav.profile')}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-festive-gold/35 bg-winter-900/75 p-0.5"
          >
            <Avatar
              avatarUrl={user?.avatarUrl}
              name={user?.displayName}
              size="sm"
              className="!h-full !w-full !border-0"
            />
          </Link>
        </div>
      </div>

      {/* === 3 EQUAL-WIDTH SYMMETRIC TOP PILL TABS === */}
      <div
        role="tablist"
        aria-label={group.title}
        className="grid grid-cols-3 gap-1.5 rounded-full border border-white/10 bg-winter-950/80 p-1 backdrop-blur-md"
      >
        {topTabs.map((item) => {
          const active = mainTab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectMainTab(item.id)}
              className={`relative flex h-9 w-full items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-extrabold transition-colors duration-200 ${
                active
                  ? 'text-winter-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="group-top-pill"
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className="absolute inset-0 rounded-full bg-gradient-to-r from-festive-gold via-amber-300 to-festive-gold shadow-[0_6px_18px_-4px_rgba(245,196,81,0.55)]"
                />
              )}
              <Icon className="relative z-10 h-3 w-3 shrink-0" />
              <span className="relative z-10 whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* === MAIN SECTION CONTENT === */}
      <AnimatePresence mode="wait">
        {mainTab === 'members' && (
          <motion.div
            key="members-tab"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="space-y-3.5"
          >
            {/* Interactive Floating 2-Degree Avatar Graph + Dark-Red / Gray Edit Button */}
            <ParticipantsGraph
              members={group.members}
              myMemberId={group.myMemberId}
              isOrganizer={group.isOrganizer}
              groupStatus={group.status}
              exclusions={exclusions}
              onEditClick={openOrganizerSheet}
            />

            {/* Organizer Aggregate Progress Bar (strictly anonymous — no pair names) */}
            {group.isOrganizer && group.status !== 'OPEN' && group.progress.total > 0 && (
              <div className="relative overflow-hidden rounded-2xl border border-festive-gold/30 bg-gradient-to-br from-[#0f2b2a]/95 via-[#0d1f2e]/95 to-[#2b101c]/90 px-3.5 pb-3 pt-3.5 shadow-[0_12px_28px_-10px_rgba(0,0,0,0.65)] backdrop-blur-md space-y-2.5">
                {/* Top glowing fairy-light garland */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-3"
                >
                  <div className="absolute inset-x-3 top-1 h-px bg-gradient-to-r from-transparent via-festive-gold/30 to-transparent" />
                  <div className="flex items-center justify-around px-4 pt-0.5">
                    {[
                      { color: '#fde047', glow: 'rgba(253,224,71,0.85)' },
                      { color: '#f87171', glow: 'rgba(248,113,113,0.85)' },
                      { color: '#34d399', glow: 'rgba(52,211,153,0.85)' },
                      { color: '#fbbf24', glow: 'rgba(251,191,36,0.85)' },
                      { color: '#60a5fa', glow: 'rgba(96,165,250,0.85)' },
                      { color: '#fde047', glow: 'rgba(253,224,71,0.85)' },
                      { color: '#f87171', glow: 'rgba(248,113,113,0.85)' },
                      { color: '#34d399', glow: 'rgba(52,211,153,0.85)' },
                    ].map((bulb, idx) => (
                      <span
                        key={idx}
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor: bulb.color,
                          boxShadow: `0 0 6px 1px ${bulb.glow}`,
                        }}
                      />
                    ))}
                  </div>
                </div>

                {/* Subtle corner frost & snowflake accents */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute -right-4 -top-4 h-16 w-16 rounded-full bg-festive-gold/10 blur-xl"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute -bottom-5 -left-4 h-16 w-16 rounded-full bg-festive-pine/15 blur-xl"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute right-2 top-2 text-lg leading-none text-festive-frost/10"
                >
                  ❄
                </span>
                <span
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute bottom-1 left-1.5 text-sm leading-none text-festive-gold/15"
                >
                  ❄
                </span>

                {/* Header row */}
                <div className="relative z-10 flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-extrabold tracking-tight">
                    <span aria-hidden="true" className="text-sm leading-none">
                      🎄
                    </span>
                    <span className="bg-gradient-to-r from-white via-amber-100 to-festive-gold bg-clip-text text-transparent">
                      {t('group.progress.title', { defaultValue: 'Прогресс группы' })}
                    </span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[10px] font-medium text-festive-frost/80 backdrop-blur-sm">
                    <span aria-hidden="true">🔒</span>
                    <span>
                      {t('group.progress.anonymousNote', { defaultValue: 'без имён пар' })}
                    </span>
                  </span>
                </div>

                {/* Side-by-side festive progress meters */}
                <div className="relative z-10 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-festive-gold/15 bg-black/20 p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="inline-flex items-center gap-1 font-medium text-amber-100/85">
                        <span aria-hidden="true">🎁</span>
                        <span>{t('group.progress.bought', { defaultValue: 'Куплено' })}</span>
                      </span>
                      <span className="font-extrabold tabular-nums text-festive-gold drop-shadow-[0_0_8px_rgba(245,196,81,0.35)]">
                        {group.progress.bought}/{group.progress.total}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full border border-white/10 bg-black/35 p-[1px]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-400 via-festive-gold to-yellow-200 shadow-[0_0_10px_rgba(245,196,81,0.6)] transition-all duration-500"
                        style={{
                          width: `${Math.round((group.progress.bought / group.progress.total) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-festive-pine/20 bg-black/20 p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-100/85">
                        <span aria-hidden="true">✨</span>
                        <span>{t('group.progress.received', { defaultValue: 'Получено' })}</span>
                      </span>
                      <span className="font-extrabold tabular-nums text-emerald-300 drop-shadow-[0_0_8px_rgba(52,211,153,0.35)]">
                        {group.progress.received}/{group.progress.total}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full border border-white/10 bg-black/35 p-[1px]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-festive-pine to-teal-300 shadow-[0_0_10px_rgba(52,211,153,0.55)] transition-all duration-500"
                        style={{
                          width: `${Math.round((group.progress.received / group.progress.total) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Organizer Pre-Draw Readiness Banner (Minimum 3 Members Rule) */}
            {group.status === 'OPEN' && group.isOrganizer && (
              <div className="glass-card rounded-2xl border-festive-gold/25 p-3.5 space-y-2.5">
                {drawError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200"
                  >
                    {drawError}
                    {offerMutualPairsRetry && (
                      <label className="mt-2 flex cursor-pointer items-center gap-2 text-amber-200">
                        <input
                          type="checkbox"
                          checked={allowMutualPairs}
                          onChange={(e) => setAllowMutualPairs(e.target.checked)}
                          className="h-3.5 w-3.5 accent-festive-gold"
                        />
                        <span>{t('group.allowMutualPairsOption')}</span>
                      </label>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-white">
                      {canRunDraw
                        ? t('group.draw.readyTitle', { defaultValue: 'Готовы к жеребьёвке!' })
                        : t('group.draw.needMoreTitle', {
                            count: group.members.length,
                            defaultValue: `Участников: ${group.members.length} из 3`,
                          })}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {canRunDraw
                        ? t('group.draw.readyDesc', {
                            defaultValue: 'Нажми, чтобы распределить Тайных Сант',
                          })
                        : t('errors.NOT_ENOUGH_MEMBERS')}
                    </p>
                  </div>

                  {canRunDraw ? (
                    <button
                      type="button"
                      disabled={drawing}
                      onClick={() => setDrawConfirmOpen(true)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-festive-red to-rose-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-lg shadow-festive-red/30 transition hover:brightness-110"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      <span>{t('group.draw.shortBtn', { defaultValue: 'Жеребьёвка' })}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCopyInviteLink}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-festive-gold/35 bg-festive-gold/15 px-3 py-2 text-xs font-bold text-festive-gold"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>{t('group.copyLink')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* === 2 WISHLIST TABS BELOW THE GRAPH (Festive Christmas Letter Frame) === */}
            <div className="festive-wishlist-frame">
              <div className="festive-wishlist-sheet p-3.5 space-y-3.5">
                {/* Two Sub-tab Pills: "Ваш вишлист" & "Вишлист дарящему" */}
                <div
                  role="tablist"
                  className="grid grid-cols-2 gap-1.5 rounded-2xl border border-amber-200/20 bg-black/30 p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={wishlistSubTab === 'mine'}
                    onClick={() => {
                      triggerHaptic('selection');
                      setWishlistSubTab('mine');
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-extrabold transition ${
                      wishlistSubTab === 'mine'
                        ? 'bg-[#fff9ec] text-[#5c0d19] shadow-sm'
                        : 'text-amber-50/85 hover:text-white'
                    }`}
                  >
                    <span>{t('group.subtabs.myWishlist', { defaultValue: 'Ваш вишлист' })}</span>
                    {myMember?.hasWishlist && (
                      <CheckCircle2
                        className={`h-3.5 w-3.5 shrink-0 ${
                          wishlistSubTab === 'mine' ? 'text-emerald-700' : 'text-emerald-300'
                        }`}
                      />
                    )}
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={wishlistSubTab === 'recipient'}
                    onClick={() => {
                      triggerHaptic('selection');
                      setWishlistSubTab('recipient');
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-extrabold transition ${
                      wishlistSubTab === 'recipient'
                        ? 'bg-[#fff9ec] text-[#5c0d19] shadow-sm'
                        : 'text-amber-50/85 hover:text-white'
                    }`}
                  >
                    {group.status === 'OPEN' && <Lock className="h-3 w-3 shrink-0 opacity-75" />}
                    <span className="truncate">
                      {t('group.subtabs.recipientWishlist', { defaultValue: 'Вишлист дарящему' })}
                    </span>
                  </button>
                </div>

                {/* Sub-tab Content */}
                {wishlistSubTab === 'mine' ? (
                  <MyWishlistPanel
                    groupId={group.id}
                    allowAnonymousDelivery={group.allowAnonymousDelivery}
                    refreshKey={wishlistRefreshKey}
                    onUpdated={() => void loadGroup()}
                    onOpenAiTab={() => selectMainTab('ai')}
                  />
                ) : group.status === 'OPEN' ? (
                  /* Before Draw: Clearly state draw hasn't started yet */
                  <div className="rounded-2xl border border-dashed border-amber-200/25 bg-black/25 p-6 text-center space-y-2.5">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-festive-gold/30 bg-festive-gold/15 text-festive-gold">
                      <Lock className="h-5 w-5" />
                    </div>
                    <h3 className="text-sm font-extrabold text-white">
                      {t('group.recipientLockedTitle', {
                        defaultValue: 'Жеребьёвка ещё не началась',
                      })}
                    </h3>
                    <p className="mx-auto max-w-xs text-xs leading-relaxed text-amber-100/75">
                      {t('group.recipientLockedDesc', {
                        defaultValue:
                          'Как только организатор запустит жеребьёвку (минимум 3 участника), здесь откроется человек, которому вы дарите подарок, и его вишлист.',
                      })}
                    </p>
                  </div>
                ) : assignment ? (
                  /* After Draw: Recipient Wishlist + Gift Controls + Delivery + Chat Button */
                  <div className="space-y-3.5">
                    {recipientError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-300/35 bg-black/35 px-3 py-2 text-xs text-rose-100"
                      >
                        {recipientError}
                      </div>
                    )}

                    {/* Assigned Recipient Header Card */}
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200/25 bg-black/30 p-3.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar
                          avatarUrl={assignment.receiver.avatarUrl}
                          name={assignment.receiver.displayName}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-festive-gold">
                            {t('group.recipient.youAreSantaFor')}
                          </p>
                          <p className="truncate text-base font-extrabold text-white">
                            {assignment.receiver.displayName}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            setDrawCeremonyOpen(true);
                          }}
                          title={t('drawCeremony.replayTitle', { defaultValue: 'Повторить анимацию свитка' })}
                          aria-label={t('drawCeremony.replayTitle', { defaultValue: 'Повторить анимацию свитка' })}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-festive-gold/30 bg-festive-gold/15 text-festive-gold transition hover:bg-festive-gold/25"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            setChatInitialChannel('recipient');
                            setChatDrawerOpen(true);
                          }}
                          className="relative inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-100/20 bg-black/35 px-3 py-2 text-[11px] font-bold text-white hover:border-festive-gold/50"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-festive-gold" />
                          <span>{t('group.tabs.chat')}</span>
                          {chatUnread.recipient > 0 && (
                            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[9px] font-bold text-white">
                              {chatUnread.recipient}
                            </span>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Recipient's Wishlist Items */}
                    {assignment.receiver.wishlist &&
                    assignment.receiver.wishlist.items.length > 0 ? (
                      <div className="space-y-2">
                        {assignment.receiver.wishlist.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-start gap-3 rounded-2xl border border-amber-100/15 bg-black/25 p-3"
                          >
                            {item.imageUrl && !brokenRecipientImages[item.id] ? (
                              <img
                                src={item.imageUrl}
                                alt={item.title}
                                onError={() =>
                                  setBrokenRecipientImages((p) => ({ ...p, [item.id]: true }))
                                }
                                className="h-12 w-12 shrink-0 rounded-xl border border-amber-100/15 object-cover"
                              />
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-festive-gold/15 text-festive-gold">
                                <Gift className="h-5 w-5" />
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-white">{item.title}</p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {item.price !== null && (
                                  <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                                    {formatMoney(item.price, item.currency, i18n.language)}
                                  </span>
                                )}
                                {item.url && isSafeHttpUrl(item.url) && (
                                  <button
                                    type="button"
                                    onClick={() => openExternalLink(item.url!)}
                                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-sky-300 hover:underline"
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
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-amber-100/15 bg-black/25 p-4 text-center text-xs text-amber-100/75">
                        {t('group.recipient.emptyWishlist')}
                      </div>
                    )}

                    {/* Recipient Preferences (Sizes / Anti-wishlist / Notes / PVZ) */}
                    {assignment.receiver.wishlist &&
                      (assignment.receiver.wishlist.sizes ||
                        assignment.receiver.wishlist.antiWishlist ||
                        assignment.receiver.wishlist.notes ||
                        assignment.receiver.wishlist.needsDelivery) && (
                        <div className="space-y-1.5 rounded-2xl border border-amber-100/15 bg-black/25 p-3 text-xs">
                          {assignment.receiver.wishlist.sizes && (
                            <p className="text-amber-50">
                              <span className="font-bold text-festive-gold">
                                {t('wishlist.sizesLabel')}:{' '}
                              </span>
                              {assignment.receiver.wishlist.sizes}
                            </p>
                          )}
                          {assignment.receiver.wishlist.antiWishlist && (
                            <p className="text-rose-100">
                              <span className="font-bold text-rose-300">
                                {t('wishlist.antiWishlistLabel')}:{' '}
                              </span>
                              {assignment.receiver.wishlist.antiWishlist}
                            </p>
                          )}
                          {assignment.receiver.wishlist.notes && (
                            <p className="text-amber-50/90">
                              <span className="font-bold text-amber-100">
                                {t('wishlist.notesLabel')}:{' '}
                              </span>
                              {assignment.receiver.wishlist.notes}
                            </p>
                          )}
                          {assignment.receiver.wishlist.needsDelivery && (
                            <div className="mt-2 rounded-xl border border-sky-300/25 bg-black/25 p-2.5 text-[11px] text-sky-100">
                              <p className="flex items-center gap-1 font-bold text-sky-300">
                                <MapPin className="h-3.5 w-3.5" />
                                <span>{t('group.recipient.anonymousDeliveryTitle')}</span>
                              </p>
                              <p className="mt-1">
                                {assignment.receiver.wishlist.deliveryCity} ·{' '}
                                {assignment.receiver.wishlist.deliveryProvider
                                  ? localizeDeliveryProvider(
                                      assignment.receiver.wishlist.deliveryProvider,
                                      i18n.language,
                                    )
                                  : ''}
                              </p>
                              <p className="font-semibold">
                                {assignment.receiver.wishlist.pickupPointAddress}
                              </p>
                              {assignment.receiver.wishlist.pickupPointNote && (
                                <p className="text-sky-100/80">
                                  {assignment.receiver.wishlist.pickupPointNote}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                    {/* Quick Actions: Bought Toggle + AI Ideas */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={togglingBought || assignment.giftReceived}
                        onClick={handleToggleBought}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-extrabold transition ${
                          assignment.giftBought
                            ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                            : 'border-amber-100/20 bg-black/30 text-white hover:border-festive-gold/50'
                        }`}
                      >
                        {togglingBought ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {assignment.giftBought
                            ? t('group.recipient.giftBoughtDone')
                            : t('group.recipient.markGiftBought')}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={loadingIdeas}
                        onClick={handleLoadAiIdeas}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-festive-gold/35 bg-festive-gold/15 py-2.5 text-xs font-extrabold text-festive-gold transition hover:bg-festive-gold/25 disabled:opacity-50"
                      >
                        {loadingIdeas ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        <span>{t('group.recipient.aiIdeasButton')}</span>
                      </button>
                    </div>

                    {aiIdeasError && (
                      <p className="text-xs text-rose-200">{aiIdeasError}</p>
                    )}

                    {aiIdeas.length > 0 && (
                      <div className="space-y-2 rounded-2xl border border-amber-200/25 bg-black/30 p-3">
                        {aiIdeas.map((idea, idx) => (
                          <div key={idx} className="rounded-xl border border-amber-100/15 bg-black/25 p-2.5 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-bold text-white">{idea.title}</p>
                              <span className="shrink-0 text-[10px] font-bold text-festive-gold">
                                {idea.approxPrice}
                              </span>
                            </div>
                            <p className="text-[11px] text-amber-100/75">{idea.reason}</p>
                            <div className="flex gap-2 pt-1">
                              {isSafeHttpUrl(idea.kaspiSearchUrl) && (
                                <button
                                  type="button"
                                  onClick={() => openExternalLink(idea.kaspiSearchUrl)}
                                  className="text-[10px] font-bold text-sky-300 hover:underline"
                                >
                                  Kaspi ↗
                                </button>
                              )}
                              {isSafeHttpUrl(idea.wbSearchUrl) && (
                                <button
                                  type="button"
                                  onClick={() => openExternalLink(idea.wbSearchUrl)}
                                  className="text-[10px] font-bold text-purple-300 hover:underline"
                                >
                                  WB ↗
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Collapsible Delivery Status Form (if enabled) */}
                    {group.allowAnonymousDelivery && !assignment.giftReceived && (
                      <div className="rounded-2xl border border-amber-100/15 bg-black/25 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setDeliveryFormOpen((v) => !v)}
                          className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-bold text-amber-50"
                        >
                          <span className="flex items-center gap-2">
                            <Truck className="h-3.5 w-3.5 text-sky-300" />
                            <span>{t('group.recipient.relayTrackingTitle')}</span>
                          </span>
                          {deliveryFormOpen ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </button>

                        {deliveryFormOpen && (
                          <form
                            onSubmit={handleSaveDelivery}
                            className="space-y-2.5 border-t border-amber-100/15 p-3.5"
                          >
                            <div className="grid grid-cols-2 gap-2">
                              <select
                                value={deliveryStatus}
                                onChange={(e) => setDeliveryStatus(e.target.value as DeliveryStatus)}
                                className="rounded-xl border border-amber-100/20 bg-black/35 px-2.5 py-2 text-xs text-white"
                              >
                                <option value="PREPARING">{t('group.deliveryStatus.PREPARING')}</option>
                                <option value="SHIPPED">{t('group.deliveryStatus.SHIPPED')}</option>
                                <option value="READY_FOR_PICKUP">
                                  {t('group.deliveryStatus.READY_FOR_PICKUP')}
                                </option>
                              </select>
                              <select
                                value={deliveryCarrier}
                                onChange={(e) => setDeliveryCarrier(e.target.value)}
                                className="rounded-xl border border-amber-100/20 bg-black/35 px-2.5 py-2 text-xs text-white"
                              >
                                {DELIVERY_PROVIDERS.map((p) => (
                                  <option key={p} value={p}>
                                    {localizeDeliveryProvider(p, i18n.language)}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <input
                              type="text"
                              value={trackingCode}
                              onChange={(e) => setTrackingCode(e.target.value)}
                              placeholder={t('group.recipient.trackingPlaceholder')}
                              className="w-full rounded-xl border border-amber-100/20 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-amber-100/50"
                            />
                            <input
                              type="text"
                              value={deliveryNote}
                              onChange={(e) => setDeliveryNote(e.target.value)}
                              placeholder={t('group.recipient.deliveryNotePlaceholder')}
                              className="w-full rounded-xl border border-amber-100/20 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-amber-100/50"
                            />
                            <button
                              type="submit"
                              disabled={savingDelivery}
                              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-500 py-2 text-xs font-extrabold text-winter-950"
                            >
                              {savingDelivery && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              <span>
                                {deliverySaved
                                  ? t('group.recipient.deliverySent')
                                  : t('group.recipient.updateDelivery')}
                              </span>
                            </button>
                          </form>
                        )}
                      </div>
                    )}

                    {/* Incoming Gift Status Card */}
                    {incoming && (
                      <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-100/15 bg-black/25 px-3.5 py-2.5">
                        <div className="flex items-center gap-2 text-xs">
                          <Package className="h-4 w-4 text-festive-gold" />
                          <span className="text-amber-50">
                            {incoming.giftReceived
                              ? t('group.incomingReceived')
                              : incoming.deliveryStatus !== 'NONE'
                                ? t(`group.deliveryStatus.${incoming.deliveryStatus}`)
                                : incoming.giftBought
                                  ? t('group.incomingBought')
                                  : t('group.incomingChoosing')}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={togglingReceived}
                          onClick={handleToggleReceived}
                          className={`shrink-0 rounded-xl px-2.5 py-1.5 text-[11px] font-bold ${
                            incoming.giftReceived
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-festive-pine text-white'
                          }`}
                        >
                          {incoming.giftReceived
                            ? '✓'
                            : t('group.markReceived')}
                        </button>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Subtle Leave Group action for non-organizer (before reveal; auto-heals pairs if DRAWN!) */}
            {group.status !== 'REVEALED' && !group.isOrganizer && (
              <button
                type="button"
                onClick={() => setLeaveConfirmOpen(true)}
                className="mx-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-slate-400 hover:text-rose-300"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t('group.leaveButton')}</span>
              </button>
            )}
          </motion.div>
        )}

        {mainTab === 'ai' && (
          <motion.div
            key="ai-tab"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
          >
            <AiWishlistTab
              groupId={group.id}
              budgetAmount={group.budgetAmount}
              currency={group.currency}
              onWishlistUpdated={() => {
                setWishlistRefreshKey((k) => k + 1);
                void loadGroup();
              }}
              onGoToWishlist={() => {
                setWishlistSubTab('mine');
                selectMainTab('members');
              }}
            />
          </motion.div>
        )}

        {mainTab === 'reveal' && (
          <motion.div
            key="reveal-tab"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
          >
            <DetectiveRevealTab
              groupId={group.id}
              status={group.status}
              isOrganizer={group.isOrganizer}
              progress={group.progress}
              onRevealed={loadGroup}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* === ORGANIZER EDIT BOTTOM SHEET (Triggered by Dark-Red Edit Button on Graph) === */}
      <AnimatePresence>
        {organizerSheetOpen && group.isOrganizer && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center"
            onClick={() => setOrganizerSheetOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby={editModalTitleId}
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 40 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-card flex max-h-[86dvh] w-full max-w-md flex-col rounded-3xl overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-white/10 bg-[#4b101b]/70 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <Crown className="h-4 w-4 text-festive-gold" />
                  <h2 id={editModalTitleId} className="text-sm font-extrabold text-white">
                    {t('graph.organizerEditTitle', { defaultValue: 'Управление группой' })}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setOrganizerSheetOpen(false)}
                  className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* 3 Inner Tabs: Участники | Исключения | Настройки */}
              <div className="grid grid-cols-3 gap-1 border-b border-white/10 bg-winter-950/60 p-2">
                {(
                  [
                    { id: 'members', label: t('group.tabs.membersShort', { defaultValue: 'Участники' }) },
                    { id: 'exclusions', label: t('group.exclusions.shortTab', { defaultValue: 'Пары-табу' }) },
                    { id: 'settings', label: t('group.settingsShort', { defaultValue: 'Настройки' }) },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setEditSheetTab(st.id)}
                    className={`rounded-xl py-2 text-xs font-bold transition ${
                      editSheetTab === st.id
                        ? 'bg-[#7c1625] text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
                {drawError && (
                  <div className="rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200">
                    {drawError}
                  </div>
                )}

                {editSheetTab === 'members' && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-400">
                      {group.status === 'OPEN'
                        ? t('graph.removeMembersHint', {
                            defaultValue: 'Вы можете удалить участника до начала жеребьёвки.',
                          })
                        : group.status === 'DRAWN'
                          ? 'Если участник слился после жеребьёвки, его можно удалить — система автоматически переподберёт пары по похожему вишлисту (или на оставшегося без дарителя), чтобы никто не остался без подарка.'
                          : t('graph.drawDoneMembersHint', {
                              defaultValue: 'Жеребьёвка уже проведена — состав участников зафиксирован.',
                            })}
                    </p>
                    {group.members.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2.5 rounded-2xl border border-white/10 bg-winter-950/60 px-3 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar avatarUrl={m.avatarUrl} name={m.displayName} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-white">{m.displayName}</p>
                            <p className="text-[10px] text-slate-400">
                              {m.isOrganizer
                                ? t('home.organizerBadge')
                                : m.hasWishlist
                                  ? t('group.members.wishlistFilled')
                                  : t('group.members.wishlistEmpty')}
                            </p>
                          </div>
                        </div>

                        {group.status !== 'REVEALED' && !m.isOrganizer && (
                          <button
                            type="button"
                            onClick={() => setMemberToRemove(m)}
                            aria-label={t('group.members.removeTitle')}
                            className="rounded-xl border border-festive-red/35 bg-festive-red/15 p-2 text-rose-300 transition hover:bg-festive-red/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {editSheetTab === 'exclusions' && (
                  <div className="space-y-3.5">
                    {group.status === 'OPEN' ? (
                      <p className="text-xs leading-relaxed text-slate-300">
                        {t('group.exclusions.familyHint', {
                          defaultValue:
                            'Выберите участников, которым нельзя дарить друг другу подарки (например, члены семьи или пары) — жеребьёвка исключит их совпадение.',
                        })}
                      </p>
                    ) : (
                      <div className="rounded-2xl border border-amber-300/25 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100">
                        {t('group.exclusions.drawDoneHint', {
                          defaultValue:
                            'Жеребьёвка уже проведена — пары-табу можно настроить только до жеребьёвки.',
                        })}
                      </div>
                    )}

                    {group.status === 'OPEN' && (
                      <form onSubmit={handleAddExclusion} className="space-y-2.5 rounded-2xl border border-white/10 bg-winter-950/65 p-3">
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            required
                            value={fromMemberId}
                            onChange={(e) => setFromMemberId(e.target.value)}
                            className="rounded-xl border border-white/15 bg-winter-900 px-2.5 py-2 text-xs text-white"
                          >
                            <option value="">{t('group.exclusions.member1Placeholder')}</option>
                            {group.members.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.displayName}
                              </option>
                            ))}
                          </select>

                          <select
                            required
                            value={toMemberId}
                            onChange={(e) => setToMemberId(e.target.value)}
                            className="rounded-xl border border-white/15 bg-winter-900 px-2.5 py-2 text-xs text-white"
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
                        </div>

                        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
                          <input
                            type="checkbox"
                            checked={mutual}
                            onChange={(e) => setMutual(e.target.checked)}
                            className="h-4 w-4 accent-festive-gold"
                          />
                          <span>{t('group.exclusions.mutual')}</span>
                        </label>

                        <button
                          type="submit"
                          disabled={
                            savingExclusion || !fromMemberId || !toMemberId || fromMemberId === toMemberId
                          }
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#7c1625] py-2 text-xs font-extrabold text-white transition hover:bg-[#931c2e] disabled:opacity-45"
                        >
                          {savingExclusion ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Ban className="h-3.5 w-3.5" />
                          )}
                          <span>{t('group.exclusions.addButton')}</span>
                        </button>
                      </form>
                    )}

                    {exclusions.length === 0 ? (
                      <p className="py-3 text-center text-xs text-slate-500">
                        {t('group.exclusions.empty', { defaultValue: 'Пока нет исключений' })}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {exclusions.map((ex) => (
                          <div
                            key={ex.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-festive-red/25 bg-festive-red/10 px-3 py-2 text-xs"
                          >
                            <span className="truncate font-semibold text-rose-100">
                              {ex.fromName} ✕ {ex.toName}
                            </span>
                            {group.status === 'OPEN' && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteExclusion(ex.id)}
                                className="rounded-lg p-1 text-rose-300 hover:bg-festive-red/25"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {editSheetTab === 'settings' && (
                  <div className="space-y-3.5">
                    {editError && (
                      <div className="rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200">
                        {editError}
                      </div>
                    )}

                    {group.status === 'OPEN' ? (
                      <form onSubmit={handleSaveSettings} className="space-y-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-300">
                            {t('home.groupTitleLabel')}
                          </label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={80}
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="w-full rounded-xl border border-white/15 bg-winter-950/75 px-3 py-2 text-xs text-white"
                          />
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="number"
                            required
                            min={100}
                            max={10000000}
                            value={editBudget}
                            onChange={(e) => setEditBudget(e.target.value)}
                            className="col-span-2 rounded-xl border border-white/15 bg-winter-950/75 px-3 py-2 text-xs text-white"
                          />
                          <select
                            value={editCurrency}
                            onChange={(e) => setEditCurrency(e.target.value as Currency)}
                            className="rounded-xl border border-white/15 bg-winter-950/75 px-2.5 py-2 text-xs text-white"
                          >
                            <option value="KZT">₸ KZT</option>
                            <option value="RUB">₽ RUB</option>
                            <option value="USD">$ USD</option>
                          </select>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-1 block text-[10px] text-slate-400">
                              {t('home.drawAtLabel')}
                            </label>
                            <input
                              type="datetime-local"
                              required
                              value={editDrawAt}
                              onChange={(e) => setEditDrawAt(e.target.value)}
                              className="w-full rounded-xl border border-white/15 bg-winter-950/75 px-2 py-2 text-[11px] text-white"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[10px] text-slate-400">
                              {t('home.eventDateLabel')}
                            </label>
                            <input
                              type="datetime-local"
                              required
                              value={editEventDate}
                              onChange={(e) => setEditEventDate(e.target.value)}
                              className="w-full rounded-xl border border-white/15 bg-winter-950/75 px-2 py-2 text-[11px] text-white"
                            />
                          </div>
                        </div>

                        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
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
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-festive-gold py-2.5 text-xs font-extrabold text-winter-950"
                        >
                          {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>{t('profile.save')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeleteGroupConfirmOpen(true)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-festive-red/35 bg-festive-red/10 py-2 text-xs font-bold text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{t('group.deleteGroup')}</span>
                        </button>
                      </form>
                    ) : (
                      <p className="text-xs text-slate-400">
                        {t('errors.GROUP_NOT_OPEN')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* === ANONYMOUS CHAT BOTTOM SHEET DRAWER (Post-Draw) === */}
      <AnimatePresence>
        {chatDrawerOpen && group.status !== 'OPEN' && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-2 backdrop-blur-sm sm:items-center"
            onClick={closeChatDrawer}
          >
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 40 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-card w-full max-w-md rounded-3xl p-4 max-h-[88dvh] overflow-y-auto"
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-white">{t('group.tabs.chat')}</h2>
                <button
                  type="button"
                  onClick={closeChatDrawer}
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <AnonymousChatTab
                groupId={group.id}
                initialChannel={chatInitialChannel}
                recipientName={assignment?.receiver.displayName}
                onUnreadChange={setChatUnread}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Copy Toast */}
      {copyToast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-festive-gold/45 bg-winter-950/95 px-4 py-2 text-xs font-bold text-festive-gold shadow-2xl"
        >
          {copyToast}
        </div>
      )}

      {/* First-Person Santa Sack Draw Ceremony Modal */}
      <DrawCeremonyModal
        open={drawCeremonyOpen}
        groupTitle={group.title}
        receiver={assignment?.receiver ?? null}
        onClose={() => setDrawCeremonyOpen(false)}
        onGoToRecipient={() => {
          setDrawCeremonyOpen(false);
          setMainTab('members');
          setWishlistSubTab('recipient');
        }}
      />

      {/* Confirm Modals */}
      <ConfirmModal
        open={drawConfirmOpen}
        loading={drawing}
        title={t('group.confirmDrawTitle')}
        description={t('group.confirmDrawDesc')}
        confirmLabel={t('group.confirmDrawAction')}
        cancelLabel={t('profile.cancel')}
        onConfirm={handleRunDraw}
        onCancel={() => {
          if (!drawing) setDrawConfirmOpen(false);
        }}
      />

      <ConfirmModal
        open={Boolean(memberToRemove)}
        loading={removingMember}
        variant="danger"
        title={t('group.confirmRemoveMemberTitle')}
        description={t('group.confirmRemoveMemberDesc')}
        confirmLabel={t('group.confirmRemoveMemberAction')}
        cancelLabel={t('profile.cancel')}
        onConfirm={handleConfirmRemoveMember}
        onCancel={() => {
          if (!removingMember) setMemberToRemove(null);
        }}
      />

      <ConfirmModal
        open={deleteGroupConfirmOpen}
        loading={deletingGroup}
        variant="danger"
        title={t('group.confirmDeleteGroupTitle')}
        description={t('group.confirmDeleteGroupDesc')}
        confirmLabel={t('group.confirmDeleteGroupAction')}
        cancelLabel={t('profile.cancel')}
        onConfirm={handleDeleteGroup}
        onCancel={() => {
          if (!deletingGroup) setDeleteGroupConfirmOpen(false);
        }}
      />

      <ConfirmModal
        open={leaveConfirmOpen}
        loading={leaving}
        variant="danger"
        title={t('group.leaveConfirmTitle')}
        description={t('group.leaveConfirmBody', { title: group.title })}
        confirmLabel={t('group.leaveConfirmButton')}
        cancelLabel={t('group.leaveCancel')}
        onConfirm={handleLeaveGroup}
        onCancel={() => {
          if (!leaving) setLeaveConfirmOpen(false);
        }}
      />
    </div>
  );
}
