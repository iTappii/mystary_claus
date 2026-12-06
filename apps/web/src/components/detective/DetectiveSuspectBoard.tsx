import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  Crosshair,
  Loader2,
  Pencil,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type { SuspectBoardStatus } from '@mystery-claus/shared/constants';
import { triggerHaptic } from '../../lib/telegram';
import { Avatar } from '../Avatar';
import type { SuspectItemDto, SuspectMarkDto } from './types';

interface DetectiveSuspectModalProps {
  open: boolean;
  onClose: () => void;
  suspects: SuspectItemDto[];
  marks: SuspectMarkDto[];
  failedGuessIds: Set<string>;
  alibiMemberIds: Set<string>;
  hasSolved: boolean;
  solvedSanta: { displayName: string; avatarUrl: string | null } | null;
  canGuess: boolean;
  attemptsRemaining: number;
  attemptsLimit: number;
  lockMessage: string | null;
  guessingId: string | null;
  onUpdateMark: (
    suspectMemberId: string,
    status: SuspectBoardStatus,
    note?: string | null,
  ) => Promise<void>;
  onGuessSuspect: (suspect: SuspectItemDto) => Promise<void>;
}

type FilterTab = 'ALL' | 'ACTIVE' | 'RULED_OUT';

export function DetectiveSuspectModal({
  open,
  onClose,
  suspects,
  marks,
  failedGuessIds,
  alibiMemberIds,
  hasSolved,
  solvedSanta,
  canGuess,
  attemptsRemaining,
  attemptsLimit,
  lockMessage,
  guessingId,
  onUpdateMark,
  onGuessSuspect,
}: DetectiveSuspectModalProps) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setEditingNoteId(null);
      setNoteDraft('');
    }
  }, [open]);

  const markMap = useMemo(
    () => new Map(marks.map((m) => [m.suspectMemberId, m])),
    [marks],
  );

  const enriched = useMemo(() => {
    return suspects.map((s) => {
      const m = markMap.get(s.id);
      const isFailedGuess = failedGuessIds.has(s.id);
      const hasOfficialAlibi = alibiMemberIds.has(s.id);
      const isOfficiallyEliminated = isFailedGuess || hasOfficialAlibi;
      const effectiveStatus: SuspectBoardStatus = isOfficiallyEliminated
        ? 'RULED_OUT'
        : (m?.status ?? 'NEUTRAL');

      return {
        ...s,
        status: effectiveStatus,
        note: m?.note ?? '',
        isFailedGuess,
        hasOfficialAlibi,
        isOfficiallyEliminated,
      };
    });
  }, [suspects, markMap, failedGuessIds, alibiMemberIds]);

  const ruledOutCount = enriched.filter((s) => s.status === 'RULED_OUT').length;
  const activeCount = enriched.length - ruledOutCount;
  const mainSuspect = enriched.find((s) => s.status === 'SUSPECT') ?? null;

  const filtered = useMemo(() => {
    const list = enriched.filter((s) => {
      if (filter === 'ACTIVE') return s.status !== 'RULED_OUT';
      if (filter === 'RULED_OUT') return s.status === 'RULED_OUT';
      return true;
    });
    const order: Record<SuspectBoardStatus, number> = {
      SUSPECT: 0,
      NEUTRAL: 1,
      RULED_OUT: 2,
    };
    return [...list].sort((a, b) => order[a.status] - order[b.status]);
  }, [enriched, filter]);

  const handleSetMainSuspect = async (
    suspectId: string,
    currentlyMain: boolean,
    currentNote: string,
  ) => {
    if (hasSolved || savingId) return;
    triggerHaptic('selection');
    setSavingId(suspectId);
    try {
      if (!currentlyMain && mainSuspect && mainSuspect.id !== suspectId) {
        // Keep a single clear Main Suspect pinned to the center black polaroid
        await onUpdateMark(mainSuspect.id, 'NEUTRAL', mainSuspect.note || null);
      }
      await onUpdateMark(
        suspectId,
        currentlyMain ? 'NEUTRAL' : 'SUSPECT',
        currentNote || null,
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleRuleOut = async (
    suspectId: string,
    currentlyRuledOut: boolean,
    currentNote: string,
  ) => {
    if (hasSolved || savingId) return;
    triggerHaptic('light');
    setSavingId(suspectId);
    try {
      await onUpdateMark(
        suspectId,
        currentlyRuledOut ? 'NEUTRAL' : 'RULED_OUT',
        currentNote || null,
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveNote = async (suspectId: string, currentStatus: SuspectBoardStatus) => {
    if (hasSolved || savingId) return;
    setSavingId(suspectId);
    try {
      await onUpdateMark(suspectId, currentStatus, noteDraft.trim() || null);
      triggerHaptic('success');
      setEditingNoteId(null);
    } finally {
      setSavingId(null);
    }
  };

  const progressPct = suspects.length > 0 ? Math.round((ruledOutCount / suspects.length) * 100) : 0;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center"
          onClick={() => {
            if (!guessingId) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 32, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-card w-full max-w-md rounded-3xl p-5 space-y-4 max-h-[86dvh] overflow-y-auto"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-white">
                  🕵️ {t('detective.boardTitle', { defaultValue: 'Досье подозреваемых' })}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {t('detective.boardCenterHint', {
                    defaultValue:
                      'Отмечай «Он?» — выбранный человек появится на чёрной фотке в центре доски как главный подозреваемый.',
                  })}
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(guessingId)}
                onClick={onClose}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Solved Banner */}
            {hasSolved && solvedSanta && (
              <div className="flex items-center gap-3 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 p-3">
                <Avatar avatarUrl={solvedSanta.avatarUrl} name={solvedSanta.displayName} size="md" />
                <div>
                  <p className="text-xs font-extrabold text-emerald-200">
                    🎉 {t('detective.solvedTitle', { defaultValue: 'Дело раскрыто!' })}
                  </p>
                  <p className="text-xs text-white">{solvedSanta.displayName}</p>
                </div>
              </div>
            )}

            {/* Main Suspect Spotlight + Official Guess Trigger */}
            {!hasSolved && mainSuspect && (
              <div className="rounded-2xl border border-festive-gold/55 bg-festive-gold/10 p-3 space-y-2.5">
                <div className="flex items-center gap-3">
                  <Avatar
                    avatarUrl={mainSuspect.avatarUrl}
                    name={mainSuspect.displayName}
                    size="md"
                    className="ring-2 ring-festive-gold"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-festive-gold">
                      🎯 {t('detective.mainSuspectLabel', { defaultValue: 'Главный подозреваемый' })}
                    </p>
                    <p className="truncate text-sm font-extrabold text-white">
                      {mainSuspect.displayName}
                    </p>
                  </div>
                </div>

                {canGuess ? (
                  <button
                    type="button"
                    disabled={Boolean(guessingId)}
                    onClick={() => void onGuessSuspect(mainSuspect)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-festive-red to-rose-600 py-2.5 text-xs font-extrabold text-white shadow transition hover:brightness-110 disabled:opacity-50"
                  >
                    {guessingId === mainSuspect.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {t('detective.accuseMainSuspect', {
                        name: mainSuspect.displayName,
                        remaining: attemptsRemaining,
                        total: attemptsLimit,
                        defaultValue: `Проверить: ${mainSuspect.displayName} (${attemptsRemaining}/${attemptsLimit})`,
                      })}
                    </span>
                  </button>
                ) : lockMessage ? (
                  <p className="text-center text-[10px] font-semibold text-amber-200/85">
                    {lockMessage}
                  </p>
                ) : null}
              </div>
            )}

            {/* Progress Bar */}
            {suspects.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-slate-300">
                    {t('detective.boardEliminated', {
                      ruledOut: ruledOutCount,
                      total: suspects.length,
                      defaultValue: `Исключено: ${ruledOutCount} из ${suspects.length}`,
                    })}
                  </span>
                  <span className="text-festive-gold">
                    {t('detective.attemptsCounter', {
                      remaining: attemptsRemaining,
                      total: attemptsLimit,
                      defaultValue: `Попытки: ${attemptsRemaining} / ${attemptsLimit}`,
                    })}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    initial={false}
                    animate={{ width: `${progressPct}%` }}
                    transition={{ duration: 0.3 }}
                    className="h-full rounded-full bg-gradient-to-r from-festive-red via-amber-400 to-festive-gold"
                  />
                </div>
              </div>
            )}

            {/* Filter Pills */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'ALL', label: t('detective.filterAll', { defaultValue: 'Все' }), count: enriched.length },
                  { id: 'ACTIVE', label: t('detective.filterActive', { defaultValue: 'Остались' }), count: activeCount },
                  { id: 'RULED_OUT', label: t('detective.filterRuledOut', { defaultValue: '❌ Вычеркнуты' }), count: ruledOutCount },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setFilter(tab.id);
                  }}
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                    filter === tab.id
                      ? 'border-festive-gold bg-festive-gold/20 text-festive-gold'
                      : 'border-white/10 bg-winter-950/60 text-slate-300 hover:border-white/25'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>

            {/* Suspects Grid */}
            <div className="grid grid-cols-2 gap-2.5">
              {filtered.map((s) => {
                const isEditing = editingNoteId === s.id;
                const isRuledOut = s.status === 'RULED_OUT';
                const isMain = s.status === 'SUSPECT';

                return (
                  <motion.div
                    layout
                    key={s.id}
                    className={`relative flex flex-col justify-between rounded-2xl border p-3 transition ${
                      isRuledOut
                        ? 'border-rose-500/25 bg-rose-950/20'
                        : isMain
                          ? 'border-festive-gold/80 bg-festive-gold/12 shadow-[0_0_18px_rgba(245,196,81,0.18)]'
                          : 'border-white/12 bg-winter-950/65'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      {s.hasOfficialAlibi ? (
                        <span className="inline-flex items-center gap-0.5 rounded-md border border-sky-400/50 bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-sky-200">
                          <ShieldCheck className="h-2.5 w-2.5" />
                          <span>{t('detective.stampAlibi', { defaultValue: 'АЛИБИ' })}</span>
                        </span>
                      ) : s.isFailedGuess ? (
                        <span className="rounded-md border border-festive-red/60 bg-festive-red/25 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-rose-200">
                          {t('detective.stampChecked', { defaultValue: 'НЕ ОН' })}
                        </span>
                      ) : isMain ? (
                        <span className="inline-flex items-center gap-0.5 rounded-md border border-festive-gold/60 bg-festive-gold/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-festive-gold">
                          <Crosshair className="h-2.5 w-2.5" />
                          <span>{t('detective.stampSuspect', { defaultValue: 'ГЛАВНЫЙ' })}</span>
                        </span>
                      ) : isRuledOut ? (
                        <span className="rounded-md border border-rose-400/40 bg-rose-950/60 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-rose-300">
                          {t('detective.stampRuledOut', { defaultValue: 'ВЫЧЕРКНУТ' })}
                        </span>
                      ) : (
                        <span className="h-4" />
                      )}

                      {!hasSolved && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(isEditing ? null : s.id);
                            setNoteDraft(s.note);
                          }}
                          title={t('detective.editNote', { defaultValue: 'Заметка' })}
                          className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-festive-gold"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                    </div>

                    <div className="my-2 flex flex-col items-center text-center">
                      <div className={`relative ${isRuledOut ? 'opacity-45 grayscale' : ''}`}>
                        <Avatar avatarUrl={s.avatarUrl} name={s.displayName} size="md" />
                        {isRuledOut && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 flex items-center justify-center"
                          >
                            <X className="h-9 w-9 stroke-[3] text-festive-red/90 drop-shadow" />
                          </span>
                        )}
                      </div>
                      <p
                        className={`mt-1.5 max-w-full truncate text-xs font-extrabold ${
                          isRuledOut ? 'text-slate-400 line-through' : 'text-white'
                        }`}
                      >
                        {s.displayName}
                      </p>
                    </div>

                    {isEditing ? (
                      <div className="mb-2 space-y-1.5">
                        <input
                          type="text"
                          maxLength={120}
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSaveNote(s.id, s.status);
                            }
                          }}
                          placeholder={t('detective.notePlaceholder', {
                            defaultValue: 'Заметка...',
                          })}
                          className="w-full rounded-lg border border-festive-gold/40 bg-winter-900 px-2 py-1 text-[10px] text-white placeholder:text-slate-500 focus:outline-none"
                        />
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => void handleSaveNote(s.id, s.status)}
                            className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-festive-gold py-1 text-[10px] font-extrabold text-winter-950"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="rounded-lg border border-white/15 px-2 py-1 text-[10px] text-slate-300"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ) : s.note ? (
                      <button
                        type="button"
                        disabled={hasSolved}
                        onClick={() => {
                          setEditingNoteId(s.id);
                          setNoteDraft(s.note);
                        }}
                        className="mb-2 w-full rounded-lg border border-amber-300/20 bg-amber-400/10 px-2 py-1 text-left text-[10px] leading-snug text-amber-100 line-clamp-2"
                      >
                        📝 {s.note}
                      </button>
                    ) : null}

                    {!hasSolved && !s.isOfficiallyEliminated && (
                      <div className="grid grid-cols-2 gap-1 pt-0.5">
                        <button
                          type="button"
                          disabled={Boolean(savingId)}
                          onClick={() => void handleSetMainSuspect(s.id, isMain, s.note)}
                          className={`inline-flex items-center justify-center gap-1 rounded-xl border py-1.5 text-[10px] font-bold transition ${
                            isMain
                              ? 'border-festive-gold bg-festive-gold text-winter-950'
                              : 'border-white/15 bg-winter-900/80 text-amber-200 hover:border-festive-gold/50'
                          }`}
                        >
                          <Crosshair className="h-3 w-3" />
                          <span>
                            {isMain
                              ? t('detective.unmarkShort', { defaultValue: 'Снять' })
                              : t('detective.suspectShort', { defaultValue: 'Он?' })}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={Boolean(savingId)}
                          onClick={() => void handleToggleRuleOut(s.id, isRuledOut, s.note)}
                          className={`inline-flex items-center justify-center gap-1 rounded-xl border py-1.5 text-[10px] font-bold transition ${
                            isRuledOut
                              ? 'border-white/20 bg-white/10 text-slate-200'
                              : 'border-rose-400/30 bg-rose-950/50 text-rose-200 hover:border-festive-red/60'
                          }`}
                        >
                          {isRuledOut ? (
                            <>
                              <RotateCcw className="h-3 w-3" />
                              <span>{t('detective.restoreShort', { defaultValue: 'Вернуть' })}</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3 w-3" />
                              <span>{t('detective.crossOutShort', { defaultValue: 'Не он' })}</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
