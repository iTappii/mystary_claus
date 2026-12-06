import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { Delete, Loader2, Lock, RotateCcw, Sparkles, Unlock, X } from 'lucide-react';
import { triggerHaptic } from '../../lib/telegram';

interface SafeLockMiniGameModalProps {
  open: boolean;
  alreadyCompleted: boolean;
  onClose: () => void;
  onWin: () => Promise<void>;
}

const SYMBOLS = ['❄️', '🎄', '🎁', '⭐', '🔔', '🕯️'] as const;
const CODE_LENGTH = 3;
const MAX_ATTEMPTS = 6;

interface AttemptRow {
  guess: string[];
  exact: number;
  misplaced: number;
}

function generateSecretCode(): string[] {
  const pool = [...SYMBOLS];
  const code: string[] = [];
  for (let i = 0; i < CODE_LENGTH; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    code.push(pool.splice(idx, 1)[0]);
  }
  return code;
}

function evaluateGuess(secret: string[], guess: string[]): { exact: number; misplaced: number } {
  let exact = 0;
  let misplaced = 0;
  for (let i = 0; i < secret.length; i++) {
    if (guess[i] === secret[i]) {
      exact += 1;
    } else if (secret.includes(guess[i])) {
      misplaced += 1;
    }
  }
  return { exact, misplaced };
}

export function SafeLockMiniGameModal({
  open,
  alreadyCompleted,
  onClose,
  onWin,
}: SafeLockMiniGameModalProps) {
  const { t } = useTranslation();
  const [secret, setSecret] = useState<string[]>(() => generateSecretCode());
  const [current, setCurrent] = useState<string[]>([]);
  const [history, setHistory] = useState<AttemptRow[]>([]);
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [submitting, setSubmitting] = useState(false);

  const resetGame = useCallback(() => {
    setSecret(generateSecretCode());
    setCurrent([]);
    setHistory([]);
    setStatus('playing');
    setSubmitting(false);
  }, []);

  useEffect(() => {
    if (open) {
      resetGame();
    }
  }, [open, resetGame]);

  const handlePickSymbol = (sym: string) => {
    if (status !== 'playing' || current.length >= CODE_LENGTH || current.includes(sym)) return;
    triggerHaptic('selection');
    setCurrent((prev) => [...prev, sym]);
  };

  const handleBackspace = () => {
    if (status !== 'playing' || current.length === 0) return;
    triggerHaptic('light');
    setCurrent((prev) => prev.slice(0, -1));
  };

  const handleSubmitAttempt = () => {
    if (status !== 'playing' || current.length !== CODE_LENGTH) return;
    const { exact, misplaced } = evaluateGuess(secret, current);
    const nextHistory = [...history, { guess: current, exact, misplaced }];
    setHistory(nextHistory);
    setCurrent([]);

    if (exact === CODE_LENGTH) {
      triggerHaptic('success');
      setStatus('won');
      if (!alreadyCompleted) {
        setSubmitting(true);
        void onWin().finally(() => setSubmitting(false));
      }
    } else if (nextHistory.length >= MAX_ATTEMPTS) {
      triggerHaptic('error');
      setStatus('lost');
    } else {
      triggerHaptic('light');
    }
  };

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
            className="glass-card w-full max-w-sm rounded-3xl p-5 space-y-3.5 max-h-[88dvh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-1.5 text-base font-extrabold text-white">
                  {status === 'won' ? (
                    <Unlock className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Lock className="h-4 w-4 text-festive-gold" />
                  )}
                  <span>{t('detective.safeTitle', { defaultValue: 'Взлом сейфа Санты' })}</span>
                </h3>
                <p className="text-[11px] text-slate-300">
                  {t('detective.safeSubtitle', {
                    attempts: MAX_ATTEMPTS,
                    defaultValue: `Подбери 3 разных символа за ${MAX_ATTEMPTS} попыток. 🟢 — на месте, 🟡 — есть в коде`,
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

            {/* Attempt History */}
            <div className="space-y-1.5">
              {Array.from({ length: MAX_ATTEMPTS }).map((_, rowIdx) => {
                const row = history[rowIdx];
                const isCurrentRow = rowIdx === history.length && status === 'playing';
                return (
                  <div
                    key={rowIdx}
                    className={`flex items-center justify-between rounded-xl border px-3 py-1.5 ${
                      isCurrentRow
                        ? 'border-festive-gold/55 bg-festive-gold/10'
                        : 'border-white/10 bg-winter-950/60'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-4 text-[10px] font-bold text-slate-500">
                        #{rowIdx + 1}
                      </span>
                      {Array.from({ length: CODE_LENGTH }).map((__, colIdx) => {
                        const val = row
                          ? row.guess[colIdx]
                          : isCurrentRow
                            ? current[colIdx]
                            : null;
                        return (
                          <span
                            key={colIdx}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-winter-900 text-lg"
                          >
                            {val ?? '·'}
                          </span>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1 min-w-[54px] justify-end">
                      {row ? (
                        <>
                          {Array.from({ length: row.exact }).map((__, i) => (
                            <span
                              key={`e-${i}`}
                              title="На своём месте"
                              className="h-3 w-3 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]"
                            />
                          ))}
                          {Array.from({ length: row.misplaced }).map((__, i) => (
                            <span
                              key={`m-${i}`}
                              title="Есть в коде, но в другом месте"
                              className="h-3 w-3 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.7)]"
                            />
                          ))}
                          {Array.from({ length: CODE_LENGTH - row.exact - row.misplaced }).map(
                            (__, i) => (
                              <span
                                key={`n-${i}`}
                                className="h-2.5 w-2.5 rounded-full border border-white/15 bg-white/5"
                              />
                            ),
                          )}
                        </>
                      ) : (
                        <span className="text-[10px] text-slate-500">—</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Symbol Keypad */}
            {status === 'playing' && (
              <div className="space-y-2.5 pt-1">
                <div className="grid grid-cols-6 gap-1.5">
                  {SYMBOLS.map((sym) => {
                    const usedInCurrent = current.includes(sym);
                    return (
                      <button
                        key={sym}
                        type="button"
                        disabled={usedInCurrent || current.length >= CODE_LENGTH}
                        onClick={() => handlePickSymbol(sym)}
                        className={`flex h-11 items-center justify-center rounded-xl border text-xl transition ${
                          usedInCurrent
                            ? 'border-festive-gold/30 bg-festive-gold/10 opacity-40'
                            : 'border-white/15 bg-winter-800 hover:border-festive-gold/60 active:scale-95'
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={current.length === 0}
                    onClick={handleBackspace}
                    className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-winter-900 px-3.5 py-2.5 text-xs font-bold text-slate-200 disabled:opacity-40"
                  >
                    <Delete className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={current.length !== CODE_LENGTH}
                    onClick={handleSubmitAttempt}
                    className="flex-1 rounded-xl bg-gradient-to-r from-festive-gold to-amber-400 py-2.5 text-xs font-extrabold text-winter-950 transition hover:brightness-105 disabled:opacity-45"
                  >
                    {t('detective.safeCheckBtn', { defaultValue: 'Проверить код' })}
                  </button>
                </div>
              </div>
            )}

            {status === 'won' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl border border-emerald-400/40 bg-emerald-500/15 p-3.5 text-center space-y-2.5"
              >
                <p className="text-xs font-extrabold text-emerald-200">
                  🔓 {t('detective.safeWonTitle', { defaultValue: 'Сейф взломан!' })}
                </p>
                <p className="text-[11px] text-slate-200">
                  {alreadyCompleted
                    ? t('detective.miniGameReplayWon', {
                        defaultValue: 'Ты снова прошёл игру! Зацепка уже открыта на доске.',
                      })
                    : t('detective.safeWonDesc', {
                        defaultValue:
                          'Замороженный секретный документ появился на доске — сотри иней!',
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
                  {t('detective.safeLostTitle', {
                    code: secret.join(' '),
                    defaultValue: `Замок заблокирован! Код был: ${secret.join(' ')}`,
                  })}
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
