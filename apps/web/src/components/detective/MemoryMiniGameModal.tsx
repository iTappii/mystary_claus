import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { Loader2, RotateCcw, Sparkles, X } from 'lucide-react';
import { triggerHaptic } from '../../lib/telegram';

interface MemoryMiniGameModalProps {
  open: boolean;
  alreadyCompleted: boolean;
  onClose: () => void;
  onWin: () => Promise<void>;
}

const SYMBOLS = ['🎄', '🎁', '❄️', '⛄', '🔔', '⭐'] as const;
const MAX_MOVES = 14;

interface CardItem {
  uid: number;
  symbol: string;
  matched: boolean;
}

function createShuffledDeck(): CardItem[] {
  const doubled = [...SYMBOLS, ...SYMBOLS];
  for (let i = doubled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [doubled[i], doubled[j]] = [doubled[j], doubled[i]];
  }
  return doubled.map((symbol, uid) => ({ uid, symbol, matched: false }));
}

export function MemoryMiniGameModal({
  open,
  alreadyCompleted,
  onClose,
  onWin,
}: MemoryMiniGameModalProps) {
  const { t } = useTranslation();
  const [deck, setDeck] = useState<CardItem[]>(() => createShuffledDeck());
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [locked, setLocked] = useState(false);
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [submitting, setSubmitting] = useState(false);
  const mismatchTimerRef = useRef<number | null>(null);

  const clearMismatchTimer = useCallback(() => {
    if (mismatchTimerRef.current !== null) {
      window.clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
    }
  }, []);

  const resetGame = useCallback(() => {
    clearMismatchTimer();
    setDeck(createShuffledDeck());
    setFlippedIndices([]);
    setMoves(0);
    setLocked(false);
    setStatus('playing');
    setSubmitting(false);
  }, [clearMismatchTimer]);

  useEffect(() => {
    if (open) {
      resetGame();
    } else {
      clearMismatchTimer();
    }
    return clearMismatchTimer;
  }, [open, resetGame, clearMismatchTimer]);

  const handleCardClick = (index: number) => {
    if (locked || status !== 'playing') return;
    if (deck[index].matched || flippedIndices.includes(index)) return;

    triggerHaptic('selection');
    const nextFlipped = [...flippedIndices, index];
    setFlippedIndices(nextFlipped);

    if (nextFlipped.length === 2) {
      const nextMoves = moves + 1;
      setMoves(nextMoves);
      const [firstIdx, secondIdx] = nextFlipped;
      const isMatch = deck[firstIdx].symbol === deck[secondIdx].symbol;

      if (isMatch) {
        triggerHaptic('success');
        const nextDeck = deck.map((c, idx) =>
          idx === firstIdx || idx === secondIdx ? { ...c, matched: true } : c,
        );
        setDeck(nextDeck);
        setFlippedIndices([]);

        if (nextDeck.every((c) => c.matched)) {
          setStatus('won');
          if (!alreadyCompleted) {
            setSubmitting(true);
            void onWin().finally(() => setSubmitting(false));
          }
        }
      } else {
        setLocked(true);
        clearMismatchTimer();
        mismatchTimerRef.current = window.setTimeout(() => {
          mismatchTimerRef.current = null;
          setFlippedIndices([]);
          setLocked(false);
          if (nextMoves >= MAX_MOVES) {
            triggerHaptic('error');
            setStatus('lost');
          }
        }, 680);
      }
    }
  };

  const matchedPairs = deck.filter((c) => c.matched).length / 2;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center"
          onClick={() => {
            if (!submitting) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-card w-full max-w-sm rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-white">
                  🎄 {t('detective.memoryTitle', { defaultValue: 'Новогодний Мемори' })}
                </h3>
                <p className="text-[11px] text-slate-300">
                  {t('detective.memorySubtitle', {
                    max: MAX_MOVES,
                    defaultValue: `Найди все 6 пар за ${MAX_MOVES} ходов и получи шифр имени`,
                  })}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-winter-950/70 px-3.5 py-2 text-xs font-bold">
              <span className="text-slate-300">
                {t('detective.memoryPairs', {
                  found: matchedPairs,
                  total: SYMBOLS.length,
                  defaultValue: `Пары: ${matchedPairs}/${SYMBOLS.length}`,
                })}
              </span>
              <span
                className={
                  MAX_MOVES - moves <= 3 ? 'text-rose-300' : 'text-festive-gold'
                }
              >
                {t('detective.memoryMovesLeft', {
                  left: Math.max(0, MAX_MOVES - moves),
                  defaultValue: `Осталось ходов: ${Math.max(0, MAX_MOVES - moves)}`,
                })}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {deck.map((card, idx) => {
                const isUp = card.matched || flippedIndices.includes(idx);
                return (
                  <button
                    key={card.uid}
                    type="button"
                    disabled={isUp || locked || status !== 'playing'}
                    onClick={() => handleCardClick(idx)}
                    className={`relative flex aspect-square items-center justify-center rounded-2xl border text-2xl transition-all duration-200 ${
                      card.matched
                        ? 'border-emerald-400/50 bg-emerald-500/15 scale-[0.97]'
                        : isUp
                          ? 'border-festive-gold/70 bg-festive-gold/15'
                          : 'border-white/15 bg-gradient-to-br from-winter-800 to-winter-950 hover:border-festive-gold/40 active:scale-95'
                    }`}
                  >
                    <motion.span
                      initial={false}
                      animate={{ rotateY: isUp ? 0 : 180, opacity: isUp ? 1 : 0.45 }}
                      transition={{ duration: 0.2 }}
                    >
                      {isUp ? card.symbol : '❓'}
                    </motion.span>
                  </button>
                );
              })}
            </div>

            {status === 'won' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl border border-emerald-400/40 bg-emerald-500/15 p-3.5 text-center space-y-2.5"
              >
                <p className="text-xs font-extrabold text-emerald-200">
                  🎉 {t('detective.memoryWonTitle', { defaultValue: 'Отличная память!' })}
                </p>
                <p className="text-[11px] text-slate-200">
                  {alreadyCompleted
                    ? t('detective.miniGameReplayWon', {
                        defaultValue: 'Ты снова прошёл игру! Зацепка уже открыта на доске.',
                      })
                    : t('detective.memoryWonDesc', {
                        defaultValue:
                          'Замороженная зацепка «Шифр имени» появилась в разделе мини-игр — сотри иней!',
                      })}
                </p>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-festive-gold py-2.5 text-xs font-extrabold text-winter-950"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>{t('detective.goToReward', { defaultValue: 'Забрать зацепку' })}</span>
                </button>
              </motion.div>
            )}

            {status === 'lost' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl border border-rose-400/35 bg-rose-500/15 p-3.5 text-center space-y-2.5"
              >
                <p className="text-xs font-extrabold text-rose-200">
                  {t('detective.memoryLostTitle', { defaultValue: 'Ходы закончились!' })}
                </p>
                <button
                  type="button"
                  onClick={resetGame}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/15 py-2 text-xs font-bold text-white hover:bg-white/20"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('detective.tryAgain', { defaultValue: 'Попробовать ещё раз' })}</span>
                </button>
              </motion.div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
