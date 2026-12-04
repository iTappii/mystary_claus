import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  Calendar,
  Check,
  Copy,
  Crown,
  Gift,
  Loader2,
  MapPin,
  MessageCircle,
  Share2,
  Shuffle,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { Currency, formatMoney } from '@mystery-claus/shared';
import { ApiError, apiRequest } from '../lib/api';
import { Avatar } from '../components/Avatar';
import { WishlistTab } from '../components/WishlistTab';
import { triggerHaptic } from '../lib/telegram';

interface GroupMemberDto {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  isOrganizer: boolean;
  hasWishlist: boolean;
  hasBoughtGift: boolean;
  hasReceivedGift: boolean;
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
  deliveryStatus: string;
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

type GroupTab = 'members' | 'recipient' | 'wishlist' | 'chat';

export function GroupPage() {
  const { id } = useParams<{ id: string }>();
  const [group, setGroup] = useState<GroupDetailDto | null>(null);
  const [exclusions, setExclusions] = useState<ExclusionDto[]>([]);
  const [assignment, setAssignment] = useState<MyAssignmentDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<GroupTab>('members');

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Exclusion form state
  const [fromMemberId, setFromMemberId] = useState('');
  const [toMemberId, setToMemberId] = useState('');
  const [mutual, setMutual] = useState(true);
  const [savingExclusion, setSavingExclusion] = useState(false);

  // Draw state
  const [drawing, setDrawing] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);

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
        const aRes = await apiRequest<{ assignment: MyAssignmentDto | null }>(
          `/api/groups/${id}/my-assignment`,
        );
        setAssignment(aRes.assignment);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось загрузить группу');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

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

  const handleRemoveMember = async (memberId: string) => {
    if (!group) return;
    try {
      await apiRequest(`/api/groups/${group.id}/members/${memberId}`, { method: 'DELETE' });
      await loadGroup();
    } catch (err) {
      setDrawError(err instanceof ApiError ? err.message : 'Не удалось удалить участника');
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
      setDrawError(err instanceof ApiError ? err.message : 'Не удалось добавить исключение');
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
      setDrawError(err instanceof ApiError ? err.message : 'Не удалось провести жеребьёвку');
    } finally {
      setDrawing(false);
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
      setDrawError(err instanceof ApiError ? err.message : 'Не удалось получить идеи от ИИ');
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
        <p className="text-sm text-rose-200">{error || 'Группа не найдена'}</p>
        <Link
          to="/"
          className="mt-4 inline-block rounded-xl bg-festive-gold px-4 py-2 text-xs font-bold text-winter-950"
        >
          Назад к группам
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top bar with Back link & Pinned Copyable Invite Code in corner */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-festive-gold"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Мои группы</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyCode}
            title="Нажмите, чтобы скопировать код группы"
            className="inline-flex items-center gap-1.5 rounded-xl border border-festive-gold/40 bg-festive-gold/15 px-3 py-1.5 font-mono text-xs font-bold text-festive-gold transition hover:bg-festive-gold/25"
          >
            <span>{group.inviteCode}</span>
            {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>

          {group.status === 'OPEN' && (
            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-winter-800/80 px-3 py-1.5 text-xs font-semibold text-white transition hover:border-festive-gold/40"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Скопировано</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Ссылка</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Group Summary Card */}
      <div className="glass-card rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-white">{group.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1">
                <Gift className="h-3.5 w-3.5 text-festive-gold" />
                Бюджет: <strong className="text-white">{formatMoney(group.budgetAmount, group.currency)}</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Shuffle className="h-3.5 w-3.5 text-sky-300" />
                Жеребьёвка: {new Date(group.drawAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-festive-pine" />
                Вручение: {new Date(group.eventDate).toLocaleDateString('ru-RU')}
              </span>
            </div>
          </div>
        </div>

        {/* Aggregate Progress (never leaks pairs) */}
        {group.status !== 'OPEN' && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-winter-950/60 p-3">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Куплено подарков</span>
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
                <span className="text-slate-300">Получено подарков</span>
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
      </div>

      {/* Navigation Tabs */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
          <span>Участники ({group.members.length})</span>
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
          <span>Мой вишлист</span>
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
          <span>Кому я дарю</span>
        </button>

        <button
          type="button"
          disabled={group.status === 'OPEN'}
          onClick={() => setTab('chat')}
          className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-bold transition disabled:opacity-40 ${
            tab === 'chat'
              ? 'border-festive-gold bg-festive-gold text-winter-950'
              : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
          }`}
        >
          <MessageCircle className="h-4 w-4" />
          <span>Анонимный чат</span>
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
            <h2 className="text-sm font-bold text-white">Список участников</h2>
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
                        {m.hasWishlist ? 'Вишлист заполнен ✓' : 'Вишлист ещё не заполнен'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {group.status !== 'OPEN' && (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <span
                          className={`rounded-lg px-2 py-0.5 font-medium ${
                            m.hasBoughtGift
                              ? 'bg-festive-gold/20 text-festive-gold'
                              : 'bg-white/5 text-slate-400'
                          }`}
                        >
                          {m.hasBoughtGift ? 'Купил 🎁' : 'Выбирает'}
                        </span>
                        <span
                          className={`rounded-lg px-2 py-0.5 font-medium ${
                            m.hasReceivedGift
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-white/5 text-slate-400'
                          }`}
                        >
                          {m.hasReceivedGift ? 'Получил ✅' : 'Ждёт'}
                        </span>
                      </div>
                    )}

                    {group.isOrganizer && group.status === 'OPEN' && !m.isOrganizer && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m.id)}
                        title="Удалить участника"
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

          {/* Organizer Exclusions + Draw Now */}
          {group.isOrganizer && group.status === 'OPEN' && (
            <div className="glass-card rounded-3xl p-5 space-y-5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Ban className="h-4 w-4 text-festive-gold" />
                  <span>Исключения (кто кому НЕ дарит)</span>
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Например, супруги или члены семьи. Алгоритм сам подстроится, чтобы никто не дарил
                  себе или своему дарителю.
                </p>

                <form onSubmit={handleAddExclusion} className="mt-3 grid gap-2 sm:grid-cols-3">
                  <select
                    value={fromMemberId}
                    onChange={(e) => setFromMemberId(e.target.value)}
                    className="rounded-xl border border-white/15 bg-winter-950/70 px-3 py-2 text-xs text-white"
                  >
                    <option value="">Участник 1...</option>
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
                    <option value="">Не дарит участнику 2...</option>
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
                    Добавить исключение
                  </button>
                </form>

                <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mutual}
                    onChange={(e) => setMutual(e.target.checked)}
                    className="accent-festive-gold"
                  />
                  <span>В обе стороны (пара не дарит друг другу)</span>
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
                      ? `Нужно минимум 3 участника (сейчас ${group.members.length})`
                      : 'Провести жеребьёвку сейчас'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: MY RECIPIENT */}
      {tab === 'recipient' && assignment && (
        <div className="glass-card rounded-3xl p-6 space-y-5">
          <div className="flex items-center gap-4">
            <Avatar
              avatarUrl={assignment.receiver.avatarUrl}
              name={assignment.receiver.displayName}
              size="xl"
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-festive-gold">
                Ты — Тайный Санта для:
              </p>
              <h2 className="text-2xl font-extrabold text-white">
                {assignment.receiver.displayName}
              </h2>
            </div>
          </div>

          {assignment.receiver.wishlist?.needsDelivery && (
            <div className="rounded-2xl border border-festive-pine/40 bg-festive-pine/15 p-4 text-xs text-slate-200">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <MapPin className="h-4 w-4" />
                <span>Анонимная доставка (ПВЗ рядом с домом)</span>
              </div>
              <p className="mt-1">
                {assignment.receiver.wishlist.deliveryProvider} ·{' '}
                {assignment.receiver.wishlist.deliveryCity} —{' '}
                {assignment.receiver.wishlist.pickupPointAddress}
              </p>
              {assignment.receiver.wishlist.pickupPointNote && (
                <p className="mt-1 text-slate-300">{assignment.receiver.wishlist.pickupPointNote}</p>
              )}
            </div>
          )}

          {assignment.receiver.wishlist?.antiWishlist && (
            <div className="rounded-2xl border border-festive-red/30 bg-festive-red/10 p-4 text-xs">
              <p className="font-bold text-rose-200">Что точно НЕ дарить:</p>
              <p className="mt-1 text-slate-200">{assignment.receiver.wishlist.antiWishlist}</p>
            </div>
          )}

          {assignment.receiver.wishlist?.sizes && (
            <div className="rounded-2xl border border-white/10 bg-winter-950/50 p-4 text-xs">
              <p className="font-bold text-festive-gold">Размеры и заметки:</p>
              <p className="mt-1 text-slate-200">{assignment.receiver.wishlist.sizes}</p>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-white">Вишлист получателя</h3>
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
                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-block text-xs font-semibold text-sky-300 underline"
                        >
                          Открыть товар →
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Получатель пока не добавил конкретные товары — можно спросить в анонимном чате!
              </p>
            )}
          </div>

          {/* AI Gift Ideas for Giver */}
          <div className="border-t border-white/10 pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">Подсказки подарка от ИИ (DeepSeek)</h3>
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
                <span>Подобрать идеи</span>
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
                      <a
                        href={idea.kaspiSearchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-rose-300 hover:underline"
                      >
                        Найти на Kaspi →
                      </a>
                      <a
                        href={idea.wbSearchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-purple-300 hover:underline"
                      >
                        Найти на WB →
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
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

      {tab === 'chat' && (
        <div className="glass-card rounded-3xl p-6 text-center text-sm text-slate-300">
          <MessageCircle className="mx-auto mb-2 h-8 w-8 text-festive-gold" />
          Модуль анонимного чата (2 канала) и релея доставки подключается в Фазе 4!
        </div>
      )}
    </div>
  );
}
