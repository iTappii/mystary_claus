import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import {
  Check,
  ClipboardList,
  Crosshair,
  Pencil,
  RotateCcw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type { SuspectBoardStatus } from '@mystery-claus/shared/constants';
import { triggerHaptic } from '../../lib/telegram';
import { Avatar } from '../Avatar';
import type { SuspectItemDto, SuspectMarkDto } from './types';

interface DetectiveSuspectBoardProps {
  suspects: SuspectItemDto[];
  marks: SuspectMarkDto[];
  failedGuessIds: Set<string>;
  alibiMemberIds: Set<string>;
  disabled?: boolean;
  onUpdateMark: (
    suspectMemberId: string,
    status: SuspectBoardStatus,
    note?: string | null,
  ) => Promise<void>;
}

type FilterTab = 'ALL' | 'ACTIVE' | 'SUSPECT' | 'RULED_OUT';

export function DetectiveSuspectBoard({
  suspects,
  marks,
  failedGuessIds,
  alibiMemberIds,
  disabled = false,
  onUpdateMark,
}: DetectiveSuspectBoardProps) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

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
  const suspectCount = enriched.filter((s) => s.status === 'SUSPECT').length;
  const activeCount = enriched.length - ruledOutCount;

  const filtered = useMemo(() => {
    const list = enriched.filter((s) => {
      if (filter === 'ACTIVE') return s.status !== 'RULED_OUT';
      if (filter === 'SUSPECT') return s.status === 'SUSPECT';
      if (filter === 'RULED_OUT') return s.status === 'RULED_OUT';
      return true;
    });
    // Sort: SUSPECT first, then NEUTRAL, then RULED_OUT at the bottom
    const order: Record<SuspectBoardStatus, number> = {
      SUSPECT: 0,
      NEUTRAL: 1,
      RULED_OUT: 2,
    };
    return [...list].sort((a, b) => order[a.status] - order[b.status]);
  }, [enriched, filter]);

  const handleSetStatus = async (
    suspectId: string,
    nextStatus: SuspectBoardStatus,
    currentNote: string,
  ) => {
    if (disabled || savingId === suspectId) return;
    triggerHaptic(nextStatus === 'RULED_OUT' ? 'light' : 'selection');
    setSavingId(suspectId);
    try {
      await onUpdateMark(suspectId, nextStatus, currentNote);
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveNote = async (suspectId: string, currentStatus: SuspectBoardStatus) => {
    if (disabled || savingId === suspectId) return;
    setSavingId(suspectId);
    try {
      await onUpdateMark(suspectId, currentStatus, noteDraft.trim() || null);
      triggerHaptic('success');
      setEditingNoteId(null);
    } finally {
      setSavingId(null);
    }
  };

  if (suspects.length === 0) return null;

  const progressPct = Math.round((ruledOutCount / suspects.length) * 100);

  return (
    <div className="glass-card rounded-3xl p-4 space-y-3.5">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-festive-gold shrink-0" />
          <div>
            <h3 className="text-sm font-extrabold text-white">
              {t('detective.boardTitle', { defaultValue: 'Личная доска подозреваемых' })}
            </h3>
            <p className="text-[11px] text-slate-400">
              {t('detective.boardDesc', {
                defaultValue:
                  'Отмечай подозреваемых, вычёркивай тех, кто точно не дарит, и записывай заметки — это видишь только ты.',
              })}
            </p>
          </div>
        </div>
      </div>

      {/* Deduction Progress Bar */}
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
            {t('detective.boardRemaining', {
              count: activeCount,
              defaultValue: `В круге подозреваемых: ${activeCount}`,
            })}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <motion.div
            initial={false}
            animate={{ width: `${progressPct}%` }}
            transition={{ duration: 0.35 }}
            className="h-full rounded-full bg-gradient-to-r from-festive-red via-amber-400 to-festive-gold"
          />
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            { id: 'ALL', label: t('detective.filterAll', { defaultValue: 'Все' }), count: enriched.length },
            { id: 'ACTIVE', label: t('detective.filterActive', { defaultValue: 'Остались' }), count: activeCount },
            { id: 'SUSPECT', label: t('detective.filterSuspects', { defaultValue: '🎯 Под подозрением' }), count: suspectCount },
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

      {/* Suspects Polaroid Grid */}
      {filtered.length === 0 ? (
        <p className="py-4 text-center text-xs text-slate-400">
          {t('detective.boardEmptyFilter', { defaultValue: 'В этой категории пока никого нет' })}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {filtered.map((s) => {
            const isEditing = editingNoteId === s.id;
            const isRuledOut = s.status === 'RULED_OUT';
            const isSuspect = s.status === 'SUSPECT';

            return (
              <motion.div
                layout
                key={s.id}
                className={`relative flex flex-col justify-between rounded-2xl border p-3 transition ${
                  isRuledOut
                    ? 'border-rose-500/25 bg-rose-950/20'
                    : isSuspect
                      ? 'border-festive-gold/70 bg-festive-gold/10 shadow-[0_0_18px_rgba(245,196,81,0.16)]'
                      : 'border-white/12 bg-winter-950/65'
                }`}
              >
                {/* Top Pushpin / Status Stamp */}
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
                  ) : isSuspect ? (
                    <span className="inline-flex items-center gap-0.5 rounded-md border border-festive-gold/60 bg-festive-gold/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-festive-gold">
                      <Crosshair className="h-2.5 w-2.5" />
                      <span>{t('detective.stampSuspect', { defaultValue: 'ПОДОЗРЕВАЮ' })}</span>
                    </span>
                  ) : isRuledOut ? (
                    <span className="rounded-md border border-rose-400/40 bg-rose-950/60 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-rose-300">
                      {t('detective.stampRuledOut', { defaultValue: 'ВЫЧЕРКНУТ' })}
                    </span>
                  ) : (
                    <span className="h-4" />
                  )}

                  {!disabled && (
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

                {/* Avatar + Name */}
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

                {/* Personal Note Display or Editor */}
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
                        defaultValue: 'Заметка (напр. пьёт кофе)...',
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
                        <span>{t('profile.save', { defaultValue: 'Ок' })}</span>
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
                    disabled={disabled}
                    onClick={() => {
                      setEditingNoteId(s.id);
                      setNoteDraft(s.note);
                    }}
                    className="mb-2 w-full rounded-lg border border-amber-300/20 bg-amber-400/10 px-2 py-1 text-left text-[10px] leading-snug text-amber-100 line-clamp-2"
                  >
                    📝 {s.note}
                  </button>
                ) : null}

                {/* Quick Mark Action Buttons */}
                {!disabled && !s.isOfficiallyEliminated && (
                  <div className="grid grid-cols-2 gap-1 pt-0.5">
                    <button
                      type="button"
                      disabled={savingId === s.id}
                      onClick={() =>
                        void handleSetStatus(
                          s.id,
                          isSuspect ? 'NEUTRAL' : 'SUSPECT',
                          s.note,
                        )
                      }
                      className={`inline-flex items-center justify-center gap-1 rounded-xl border py-1.5 text-[10px] font-bold transition ${
                        isSuspect
                          ? 'border-festive-gold bg-festive-gold text-winter-950'
                          : 'border-white/15 bg-winter-900/80 text-amber-200 hover:border-festive-gold/50'
                      }`}
                    >
                      <Crosshair className="h-3 w-3" />
                      <span>
                        {isSuspect
                          ? t('detective.unmarkShort', { defaultValue: 'Снять' })
                          : t('detective.suspectShort', { defaultValue: 'Он?' })}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={savingId === s.id}
                      onClick={() =>
                        void handleSetStatus(
                          s.id,
                          isRuledOut ? 'NEUTRAL' : 'RULED_OUT',
                          s.note,
                        )
                      }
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
      )}
    </div>
  );
}
