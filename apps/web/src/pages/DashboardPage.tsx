import { FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Calendar,
  Crown,
  Gift,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { Currency, formatMoney } from '@mystery-claus/shared/constants';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { DashboardSkeleton } from '../components/Skeleton';
import { apiRequest, getLocalizedErrorMessage } from '../lib/api';
import { getDateLocale } from '../lib/i18n';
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

function defaultDateTimeLocal(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { lastNotification } = useNotifications();
  const navigate = useNavigate();
  const dateLocale = getDateLocale(i18n.language);

  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);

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

  // Accessible IDs
  const createTitleId = useId();
  const groupTitleInputId = useId();
  const budgetInputId = useId();
  const currencyInputId = useId();
  const drawAtInputId = useId();
  const eventDateInputId = useId();
  const allowDeliveryInputId = useId();
  const joinTitleId = useId();
  const joinCodeInputId = useId();

  const loadGroups = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const res = await apiRequest<{ groups: GroupSummary[] }>('/api/groups');
        setGroups(res.groups);
      } catch (err) {
        setLoadError(getLocalizedErrorMessage(err, t, 'dashboard.loadError'));
      } finally {
        setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  // Refresh group statuses live when DRAW_COMPLETED or REVEAL_AVAILABLE arrives via Socket.IO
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

  // Close active modal on Escape key
  useEffect(() => {
    if (!createOpen && !joinOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (createOpen && !creating) {
        event.preventDefault();
        setCreateOpen(false);
      } else if (joinOpen && !joining) {
        event.preventDefault();
        setJoinOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [createOpen, joinOpen, creating, joining]);

  const openCreateModal = () => {
    setTitle('');
    setBudgetAmount('15000');
    setCurrency('KZT');
    setDrawAt(defaultDateTimeLocal(5));
    setEventDate(defaultDateTimeLocal(14));
    setAllowAnonymousDelivery(true);
    setCreateError(null);
    setCreateOpen(true);
  };

  const openJoinModal = () => {
    setJoinCode('');
    setJoinError(null);
    setJoinOpen(true);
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
    try {
      const res = await apiRequest<{ group: { id: string } }>('/api/groups', {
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
      navigate(`/groups/${res.group.id}`);
    } catch (err) {
      triggerHaptic('error');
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
    try {
      const res = await apiRequest<{ groupId: string }>('/api/groups/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: trimmedCode }),
      });
      triggerHaptic('success');
      setJoinOpen(false);
      navigate(`/groups/${res.groupId}`);
    } catch (err) {
      triggerHaptic('error');
      setJoinError(getLocalizedErrorMessage(err, t, 'home.joinError'));
    } finally {
      setJoining(false);
    }
  };

  const statusBadge = (status: GroupSummary['status']) => {
    if (status === 'OPEN') {
      return (
        <span className="rounded-full bg-amber-500/15 border border-amber-400/30 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
          {t('home.statusOpen')}
        </span>
      );
    }
    if (status === 'DRAWN') {
      return (
        <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
          {t('home.statusDrawn')}
        </span>
      );
    }
    return (
      <span className="rounded-full bg-festive-gold/20 border border-festive-gold/40 px-2.5 py-0.5 text-[11px] font-semibold text-festive-gold">
        {t('home.statusRevealed')}
      </span>
    );
  };

  if (loading) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="space-y-6">
      {user && !user.telegramLinked && (
        <Link
          to="/profile"
          className="flex items-center justify-between gap-3 rounded-2xl border border-sky-400/35 bg-sky-500/15 px-4 py-3 text-xs sm:text-sm text-sky-100 transition hover:bg-sky-500/20"
        >
          <span className="flex items-center gap-2">
            <Send className="h-4 w-4 shrink-0 text-sky-300" />
            <span>{t('home.connectTgBanner')}</span>
          </span>
          <span aria-hidden="true" className="shrink-0 font-bold text-festive-gold">
            →
          </span>
        </Link>
      )}

      {/* Hero Action Cards */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-3xl p-6 sm:p-8"
      >
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-festive-gold/30 bg-festive-gold/10 px-3 py-1 text-xs font-medium text-festive-gold">
          <Sparkles className="h-3.5 w-3.5" />
          <span>{t('app.name')}</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
          {t('home.welcome', { name: user?.displayName || '' })}
        </h1>
        <p className="mt-1 text-sm text-slate-300">{t('home.subtitle')}</p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={openCreateModal}
            className="group rounded-2xl border border-festive-gold/30 bg-gradient-to-br from-festive-red/25 to-winter-800/80 p-5 text-left transition hover:border-festive-gold/60 hover:scale-[1.01]"
          >
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-festive-red text-white shadow-lg shadow-festive-red/25">
              <Plus className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-white">{t('home.createGroup')}</h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-300">{t('home.createGroupDesc')}</p>
          </button>

          <button
            type="button"
            onClick={openJoinModal}
            className="group rounded-2xl border border-festive-pine/35 bg-gradient-to-br from-festive-pine/25 to-winter-800/80 p-5 text-left transition hover:border-festive-pine/70 hover:scale-[1.01]"
          >
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-festive-pine text-white shadow-lg shadow-festive-pine/25">
              <KeyRound className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-white">{t('home.joinGroup')}</h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-300">{t('home.joinGroupDesc')}</p>
          </button>
        </div>
      </motion.section>

      {/* My Groups List */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-white">
          {t('home.myGroups', { count: groups.length })}
        </h2>

        {loadError ? (
          <div
            role="alert"
            className="glass-card flex flex-col items-center gap-3 rounded-3xl border border-festive-red/40 bg-festive-red/10 p-6 text-center sm:p-8"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-festive-red/40 bg-festive-red/15 text-festive-red">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <p className="max-w-md text-sm font-medium text-rose-100">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadGroups()}
              className="inline-flex items-center gap-2 rounded-xl bg-festive-gold px-4 py-2 text-xs font-bold text-winter-950 transition hover:brightness-105"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('dashboard.retry')}</span>
            </button>
          </div>
        ) : groups.length === 0 ? (
          <div className="glass-card rounded-3xl p-8 text-center">
            <div aria-hidden="true" className="mx-auto mb-3 text-4xl">
              🎄
            </div>
            <p className="text-sm font-medium text-slate-200">{t('home.emptyTitle')}</p>
            <p className="mt-1 text-xs text-slate-400">{t('home.emptyDesc')}</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {groups.map((g) => (
              <Link
                key={g.id}
                to={`/groups/${g.id}`}
                className="glass-card block rounded-2xl p-5 transition hover:border-festive-gold/45 hover:-translate-y-0.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-white">{g.title}</h3>
                      {g.isOrganizer && (
                        <span
                          title={t('home.organizerBadge')}
                          aria-label={t('home.organizerBadge')}
                          className="inline-flex items-center gap-1 rounded-md bg-festive-gold/15 px-1.5 py-0.5 text-[10px] font-semibold text-festive-gold"
                        >
                          <Crown className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-400">{g.inviteCode}</p>
                  </div>
                  {statusBadge(g.status)}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-winter-950/60 px-2.5 py-1">
                    <Gift className="h-3.5 w-3.5 text-festive-gold" />
                    {formatMoney(g.budgetAmount, g.currency, i18n.language)}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-winter-950/60 px-2.5 py-1">
                    <Users className="h-3.5 w-3.5 text-sky-300" />
                    {g.memberCount}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-winter-950/60 px-2.5 py-1">
                    <Calendar className="h-3.5 w-3.5 text-festive-pine" />
                    {new Date(g.eventDate).toLocaleDateString(dateLocale)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Create Group Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) {
              setCreateOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={createTitleId}
            className="glass-card w-full max-w-md rounded-3xl p-6 max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 id={createTitleId} className="text-lg font-extrabold text-white">
                {t('home.createModalTitle')}
              </h2>
              <button
                type="button"
                disabled={creating}
                aria-label={t('profile.cancel')}
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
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

            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor={groupTitleInputId}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  {t('home.groupTitleLabel')}
                </label>
                <input
                  id={groupTitleInputId}
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t('home.groupTitlePlaceholder')}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label
                    htmlFor={budgetInputId}
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    {t('home.budgetLabel')}
                  </label>
                  <input
                    id={budgetInputId}
                    type="number"
                    inputMode="numeric"
                    required
                    min={100}
                    max={10000000}
                    step={1}
                    value={budgetAmount}
                    onChange={(e) => setBudgetAmount(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={currencyInputId}
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    {t('home.currencyLabel')}
                  </label>
                  <select
                    id={currencyInputId}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as Currency)}
                    className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                  >
                    <option value="KZT">₸ KZT</option>
                    <option value="RUB">₽ RUB</option>
                    <option value="USD">$ USD</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor={drawAtInputId}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  {t('home.drawAtLabel')}
                </label>
                <input
                  id={drawAtInputId}
                  type="datetime-local"
                  required
                  value={drawAt}
                  onChange={(e) => setDrawAt(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={eventDateInputId}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  {t('home.eventDateLabel')}
                </label>
                <input
                  id={eventDateInputId}
                  type="datetime-local"
                  required
                  min={drawAt}
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-sm text-white focus:border-festive-gold focus:outline-none"
                />
              </div>

              <label
                htmlFor={allowDeliveryInputId}
                className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-winter-950/50 p-3 text-xs text-slate-200 cursor-pointer"
              >
                <input
                  id={allowDeliveryInputId}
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
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-festive-red to-rose-600 py-3 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-60"
              >
                {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{t('home.createSubmit')}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Join Group Modal */}
      {joinOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget && !joining) {
              setJoinOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={joinTitleId}
            className="glass-card w-full max-w-sm rounded-3xl p-6"
          >
            <div className="flex items-center justify-between">
              <h2 id={joinTitleId} className="text-lg font-extrabold text-white">
                {t('home.joinModalTitle')}
              </h2>
              <button
                type="button"
                disabled={joining}
                aria-label={t('profile.cancel')}
                onClick={() => setJoinOpen(false)}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {joinError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200"
              >
                {joinError}
              </div>
            )}

            <form onSubmit={handleJoin} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor={joinCodeInputId}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  {t('home.joinCodeLabel')}
                </label>
                <input
                  id={joinCodeInputId}
                  type="text"
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="MC-XXXXX"
                  className="w-full rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-3 text-center font-mono text-base font-bold tracking-wider text-festive-gold placeholder:text-slate-600 focus:border-festive-gold focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={joining}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-festive-pine py-3 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-60"
              >
                {joining && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{t('home.joinSubmit')}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
