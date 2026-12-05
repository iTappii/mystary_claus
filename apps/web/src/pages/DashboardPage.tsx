import { FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Bell,
  Check,
  Copy,
  Crown,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { Currency, formatMoney } from '@mystery-claus/shared/constants';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { Avatar } from '../components/Avatar';
import { GiftBox3D, type GiftBoxState } from '../components/GiftBox3D';
import { apiRequest, copyToClipboard, getLocalizedErrorMessage } from '../lib/api';
import { triggerHaptic } from '../lib/telegram';

interface GroupSummary {
  id: string;
  title: string;
  inviteCode: string;
  budgetAmount: number;
  currency: Currency;
  drawAt: string;
  eventDate: string;
  status: 'OPEN' | 'DRAWN' | 'REVEALED';
  isOrganizer: boolean;
  memberCount: number;
}

interface OpenedCeremony {
  groupId: string;
  mode: 'created' | 'joined';
  title?: string;
  inviteCode?: string;
}

function defaultDateTimeLocal(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { unreadCount, lastNotification } = useNotifications();
  const navigate = useNavigate();

  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Interactive 3D Gift & Ceremony state
  const [giftState, setGiftState] = useState<GiftBoxState>('idle');
  const [ceremony, setCeremony] = useState<OpenedCeremony | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Bottom-sheet Create Group modal & inline Join-by-code panel
  const [createOpen, setCreateOpen] = useState(false);
  const [joinExpanded, setJoinExpanded] = useState(false);

  // Create form state
  const [title, setTitle] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('15000');
  const [currency, setCurrency] = useState<Currency>('KZT');
  const [drawAt, setDrawAt] = useState(() => defaultDateTimeLocal(5));
  const [eventDate, setEventDate] = useState(() => defaultDateTimeLocal(14));
  const [allowAnonymousDelivery, setAllowAnonymousDelivery] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Join form state
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const lastHandledNotifIdRef = useRef<string | null>(null);
  const createTitleId = useId();
  const joinCodeInputId = useId();

  const loadGroups = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoadingGroups(true);
      setLoadError(null);
      try {
        const res = await apiRequest<{ groups: GroupSummary[] }>('/api/groups');
        setGroups(res.groups);
      } catch (err) {
        setLoadError(getLocalizedErrorMessage(err, t, 'dashboard.loadError'));
      } finally {
        setLoadingGroups(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (!lastNotification) return;
    if (lastHandledNotifIdRef.current === lastNotification.id) return;
    if (
      lastNotification.type === 'DRAW_COMPLETED' ||
      lastNotification.type === 'REVEAL_AVAILABLE'
    ) {
      lastHandledNotifIdRef.current = lastNotification.id;
      void loadGroups({ silent: true });
    }
  }, [lastNotification, loadGroups]);

  const openCreateModal = () => {
    triggerHaptic('light');
    setTitle('');
    setBudgetAmount('15000');
    setCurrency('KZT');
    setDrawAt(defaultDateTimeLocal(5));
    setEventDate(defaultDateTimeLocal(14));
    setAllowAnonymousDelivery(true);
    setCreateError(null);
    setCreateOpen(true);
  };

  const toggleJoinPanel = () => {
    triggerHaptic('selection');
    setJoinError(null);
    setJoinExpanded((prev) => !prev);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      triggerHaptic('error');
      setCreateError(t('errors.VALIDATION_ERROR'));
      return;
    }

    const parsedBudget = Number(budgetAmount);
    if (
      !Number.isFinite(parsedBudget) ||
      !Number.isInteger(parsedBudget) ||
      parsedBudget < 100 ||
      parsedBudget > 10_000_000
    ) {
      triggerHaptic('error');
      setCreateError(t('errors.VALIDATION_ERROR'));
      return;
    }

    const drawDateObj = new Date(drawAt);
    const eventDateObj = new Date(eventDate);

    if (Number.isNaN(drawDateObj.getTime()) || Number.isNaN(eventDateObj.getTime())) {
      triggerHaptic('error');
      setCreateError(t('errors.INVALID_DATES'));
      return;
    }

    if (drawDateObj.getTime() <= Date.now()) {
      triggerHaptic('error');
      setCreateError(t('dashboard.drawInPastError'));
      return;
    }

    if (eventDateObj.getTime() < drawDateObj.getTime()) {
      triggerHaptic('error');
      setCreateError(t('dashboard.eventAfterDrawError'));
      return;
    }

    setCreating(true);
    setGiftState('charging');
    try {
      const res = await apiRequest<{
        group: { id: string; title: string; inviteCode: string };
      }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          title: trimmedTitle,
          budgetAmount: parsedBudget,
          currency,
          drawAt: drawDateObj.toISOString(),
          eventDate: eventDateObj.toISOString(),
          allowAnonymousDelivery,
        }),
      });
      triggerHaptic('success');
      setCreateOpen(false);
      setGiftState('opening');
      setCeremony({
        groupId: res.group.id,
        mode: 'created',
        title: res.group.title,
        inviteCode: res.group.inviteCode,
      });
    } catch (err) {
      triggerHaptic('error');
      setGiftState('idle');
      setCreateError(getLocalizedErrorMessage(err, t, 'home.createError'));
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setJoinError(null);

    const trimmedCode = joinCode.trim().toUpperCase();
    if (trimmedCode.length < 4) {
      triggerHaptic('error');
      setJoinError(t('errors.VALIDATION_ERROR'));
      return;
    }

    setJoining(true);
    setGiftState('charging');
    try {
      const res = await apiRequest<{ groupId: string }>('/api/groups/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: trimmedCode }),
      });
      triggerHaptic('success');
      setJoinExpanded(false);
      setGiftState('opening');
      setCeremony({
        groupId: res.groupId,
        mode: 'joined',
        inviteCode: trimmedCode,
      });
    } catch (err) {
      triggerHaptic('error');
      setGiftState('idle');
      setJoinError(getLocalizedErrorMessage(err, t, 'home.joinError'));
    } finally {
      setJoining(false);
    }
  };

  const handleCopyInviteCode = async (code: string) => {
    const ok = await copyToClipboard(code);
    if (ok) {
      triggerHaptic('success');
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  const formattedUnread = unreadCount > 9 ? '9+' : String(unreadCount);

  return (
    <div className="flex flex-1 flex-col pt-3">
      {/* Minimal TMA Header: Brand mark on left, Notifications + Profile Avatar on top-right */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-winter-900/70 px-3 py-1.5 backdrop-blur-md">
          <span aria-hidden="true" className="text-sm">
            🎅
          </span>
          <span className="text-xs font-extrabold tracking-tight text-white">
            {t('app.name')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/notifications"
            aria-label={t('nav.notifications')}
            className="relative flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-winter-900/75 text-slate-200 backdrop-blur-md transition hover:border-festive-gold/40 hover:text-festive-gold"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[9px] font-bold text-white">
                {formattedUnread}
              </span>
            )}
          </Link>

          <Link
            to="/profile"
            aria-label={t('nav.profile')}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-festive-gold/35 bg-winter-900/75 p-0.5 backdrop-blur-md transition hover:border-festive-gold"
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

      {/* === CENTER HERO: DYNAMIC 3D GIFT BOX === */}
      <div className="flex flex-1 flex-col items-center justify-center py-4">
        <div className="relative flex flex-col items-center">
          <GiftBox3D
            state={giftState}
            size={146}
            onTap={() => {
              if (!ceremony) {
                setGiftState('charging');
                window.setTimeout(() => setGiftState((s) => (s === 'charging' ? 'idle' : s)), 420);
              }
            }}
          />

          <AnimatePresence mode="wait">
            {ceremony ? (
              /* === GIFT OPENED CEREMONY VIEW (Sketch Screen #2) === */
              <motion.div
                key="ceremony"
                initial={{ opacity: 0, y: 20, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.45, delay: 0.2 }}
                className="mt-2 w-full max-w-xs space-y-3 text-center"
              >
                <div className="inline-flex items-center gap-1.5 rounded-full border border-festive-gold/40 bg-festive-gold/15 px-3 py-1 text-[11px] font-bold text-festive-gold">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {ceremony.mode === 'created'
                      ? t('home.ceremonyCreatedBadge', { defaultValue: 'Ты стал организатором!' })
                      : t('home.ceremonyJoinedBadge', { defaultValue: 'Подарок открыт!' })}
                  </span>
                </div>

                {ceremony.title && (
                  <h2 className="text-xl font-extrabold text-white">{ceremony.title}</h2>
                )}

                {ceremony.mode === 'created' && ceremony.inviteCode && (
                  <button
                    type="button"
                    onClick={() => void handleCopyInviteCode(ceremony.inviteCode!)}
                    className="mx-auto inline-flex items-center gap-2 rounded-2xl border border-festive-gold/45 bg-winter-950/80 px-4 py-2 font-mono text-sm font-extrabold tracking-wider text-festive-gold shadow-lg"
                  >
                    <span>{ceremony.inviteCode}</span>
                    {copiedCode ? (
                      <Check className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('success');
                    navigate(`/groups/${ceremony.groupId}`);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-festive-gold via-amber-300 to-festive-gold py-3.5 text-sm font-extrabold text-winter-950 shadow-[0_10px_28px_-6px_rgba(245,196,81,0.65)] transition hover:brightness-105 active:scale-[0.98]"
                >
                  <span>{t('home.enterGroupBtn', { defaultValue: 'Перейти в группу' })}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </motion.div>
            ) : (
              /* === DEFAULT START MENU: STRICTLY 2 PRIMARY BUTTONS === */
              <motion.div
                key="actions"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className="w-full max-w-sm space-y-3"
              >
                <div className="text-center">
                  <h1 className="text-xl font-extrabold tracking-tight text-white">
                    {t('home.heroTitle', { defaultValue: 'Тайный Санта' })}
                  </h1>
                  <p className="mt-1 text-xs text-slate-400">
                    {t('home.heroHint', {
                      defaultValue: 'Покрути подарок или начни игру с друзьями',
                    })}
                  </p>
                </div>

                {/* The 2 Primary Buttons */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="group flex flex-col items-center justify-center gap-2 rounded-3xl border border-festive-gold/40 bg-gradient-to-b from-[#b91c30] to-[#7c1220] px-3 py-4 text-center shadow-[0_12px_28px_-8px_rgba(185,28,48,0.65)] transition hover:brightness-110 active:scale-[0.97]"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15 text-amber-200 shadow-inner">
                      <Plus className="h-5 w-5" />
                    </span>
                    <span className="text-xs font-extrabold text-white">
                      {t('home.createGroup')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleJoinPanel}
                    className={`group flex flex-col items-center justify-center gap-2 rounded-3xl border px-3 py-4 text-center transition active:scale-[0.97] ${
                      joinExpanded
                        ? 'border-festive-gold/60 bg-winter-800/95 shadow-[0_10px_24px_-8px_rgba(245,196,81,0.35)]'
                        : 'border-white/15 bg-winter-900/80 hover:border-festive-pine/60'
                    }`}
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-festive-pine/20 text-emerald-300 shadow-inner">
                      <KeyRound className="h-5 w-5" />
                    </span>
                    <span className="text-xs font-extrabold text-white">
                      {t('home.joinGroup')}
                    </span>
                  </button>
                </div>

                {/* Inline Expandable Code Input right below the 2 buttons (matching bottom-left sketch!) */}
                <AnimatePresence>
                  {joinExpanded && (
                    <motion.form
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      onSubmit={handleJoin}
                      className="overflow-hidden"
                    >
                      <div className="glass-card mt-1 space-y-2.5 rounded-3xl p-4">
                        <label
                          htmlFor={joinCodeInputId}
                          className="block text-[11px] font-semibold text-slate-300"
                        >
                          {t('home.joinCodeLabel')}
                        </label>
                        {joinError && (
                          <div
                            role="alert"
                            className="rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200"
                          >
                            {joinError}
                          </div>
                        )}
                        <div className="flex gap-2">
                          <input
                            id={joinCodeInputId}
                            type="text"
                            required
                            autoFocus
                            value={joinCode}
                            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                            placeholder="MC-XXXXX"
                            className="flex-1 rounded-2xl border border-white/15 bg-winter-950/85 px-3.5 py-2.5 text-center font-mono text-sm font-extrabold tracking-widest text-festive-gold placeholder:text-slate-600 focus:border-festive-gold focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={joining}
                            className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-festive-pine px-4 py-2.5 text-xs font-extrabold text-white transition hover:brightness-110 disabled:opacity-55"
                          >
                            {joining ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <ArrowRight className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* === COMPACT MY GROUPS LIST (For returning players, clean below fold) === */}
      {!ceremony && (groups.length > 0 || loadError) && (
        <section className="mt-2 space-y-2.5 pb-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {t('home.myGroups', { count: groups.length })}
            </h2>
          </div>

          {loadError ? (
            <div className="glass-card flex items-center justify-between gap-2 rounded-2xl border-festive-red/40 p-3 text-xs text-rose-200">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void loadGroups()}
                className="rounded-xl bg-festive-gold px-2.5 py-1.5 font-bold text-winter-950"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : loadingGroups ? null : (
            <div className="space-y-2">
              {groups.map((g) => {
                const statusInfo =
                  g.status === 'OPEN'
                    ? {
                        dot: 'bg-emerald-400',
                        textClass: 'text-emerald-300/90',
                        label:
                          g.memberCount < 3
                            ? t('dashboard.groupStateOpenNeedMore', {
                                count: g.memberCount,
                                defaultValue: `Сбор участников (${g.memberCount} из 3 мин.)`,
                              })
                            : t('dashboard.groupStateOpenReady', {
                                defaultValue: 'Сбор участников · готова к жеребьёвке',
                              }),
                      }
                    : g.status === 'DRAWN'
                      ? {
                          dot: 'bg-festive-gold',
                          textClass: 'text-amber-200/90',
                          label: t('dashboard.groupStateDrawn', {
                            defaultValue: 'Жеребьёвка прошла · обмен подарками',
                          }),
                        }
                      : {
                          dot: 'bg-sky-400',
                          textClass: 'text-sky-300/90',
                          label: t('dashboard.groupStateRevealed', {
                            defaultValue: 'Итоги раскрыты · все Санты известны',
                          }),
                        };

                return (
                  <Link
                    key={g.id}
                    to={`/groups/${g.id}`}
                    className="glass-card flex items-center justify-between gap-3 rounded-2xl px-4 py-3 transition hover:border-festive-gold/45 active:scale-[0.99]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-white">{g.title}</span>
                        {g.isOrganizer && (
                          <Crown className="h-3.5 w-3.5 shrink-0 text-festive-gold" />
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono text-festive-gold/80">{g.inviteCode}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {g.memberCount}
                        </span>
                        <span>·</span>
                        <span>{formatMoney(g.budgetAmount, g.currency, i18n.language)}</span>
                      </div>
                      <div
                        className={`mt-1.5 flex items-center gap-1.5 text-[11px] font-medium ${statusInfo.textClass}`}
                      >
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusInfo.dot}`} />
                        <span className="truncate">{statusInfo.label}</span>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* === CREATE GROUP BOTTOM SHEET MODAL === */}
      <AnimatePresence>
        {createOpen && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center"
            onClick={(e) => {
              if (e.target === e.currentTarget && !creating) setCreateOpen(false);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby={createTitleId}
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 40 }}
              className="glass-card w-full max-w-md rounded-3xl p-5 max-h-[90dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 id={createTitleId} className="text-base font-extrabold text-white">
                    {t('home.createModalTitle')}
                  </h2>
                  <p className="text-[11px] text-festive-gold">
                    {t('home.organizerRoleHint', {
                      defaultValue: 'Вы станете организатором и ведущим игры',
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setCreateOpen(false)}
                  aria-label={t('profile.cancel')}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {createError && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200"
                >
                  {createError}
                </div>
              )}

              <form onSubmit={handleCreate} className="mt-4 space-y-3.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    {t('home.groupTitleLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={t('home.groupTitlePlaceholder')}
                    className="w-full rounded-xl border border-white/15 bg-winter-950/75 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      {t('home.budgetLabel')}
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      required
                      min={100}
                      max={10000000}
                      step={1}
                      value={budgetAmount}
                      onChange={(e) => setBudgetAmount(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-winter-950/75 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      {t('home.currencyLabel')}
                    </label>
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as Currency)}
                      className="w-full rounded-xl border border-white/15 bg-winter-950/75 px-3 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                    >
                      <option value="KZT">₸ KZT</option>
                      <option value="RUB">₽ RUB</option>
                      <option value="USD">$ USD</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      {t('home.drawAtLabel')}
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={drawAt}
                      onChange={(e) => setDrawAt(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-winter-950/75 px-3 py-2 text-xs text-white focus:border-festive-gold focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      {t('home.eventDateLabel')}
                    </label>
                    <input
                      type="datetime-local"
                      required
                      min={drawAt}
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-winter-950/75 px-3 py-2 text-xs text-white focus:border-festive-gold focus:outline-none"
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/10 bg-winter-950/55 p-3 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={allowAnonymousDelivery}
                    onChange={(e) => setAllowAnonymousDelivery(e.target.checked)}
                    className="h-4 w-4 accent-festive-gold"
                  />
                  <span>{t('home.allowDeliveryLabel')}</span>
                </label>

                <button
                  type="submit"
                  disabled={creating}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-festive-red to-rose-600 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-festive-red/30 transition hover:brightness-110 disabled:opacity-55"
                >
                  {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{t('home.createSubmit')}</span>
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
