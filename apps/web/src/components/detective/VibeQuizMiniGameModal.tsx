import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Loader2, Sparkles, X } from 'lucide-react';
import type { VibeChoice, VibeQuestionKey } from '@mystery-claus/shared/constants';
import { triggerHaptic } from '../../lib/telegram';
import { VIBE_QUESTIONS } from './types';

interface VibeQuizMiniGameModalProps {
  open: boolean;
  mode: 'santa' | 'guess';
  initialAnswers?: Record<VibeQuestionKey, VibeChoice> | null;
  onClose: () => void;
  onSubmit: (answers: Record<VibeQuestionKey, VibeChoice>) => Promise<void>;
}

export function VibeQuizMiniGameModal({
  open,
  mode,
  initialAnswers,
  onClose,
  onSubmit,
}: VibeQuizMiniGameModalProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Partial<Record<VibeQuestionKey, VibeChoice>>>({});
  const [submitting, setSubmitting] = useState(false);
  const advanceTimerRef = useRef<number | null>(null);

  const clearAdvanceTimer = () => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  };

  useEffect(() => {
    clearAdvanceTimer();
    if (open) {
      setStep(0);
      setAnswers(initialAnswers ?? {});
      setSubmitting(false);
    }
    return clearAdvanceTimer;
  }, [open, initialAnswers]);

  const currentQuestion = VIBE_QUESTIONS[step];
  const allAnswered = VIBE_QUESTIONS.every((q) => Boolean(answers[q.key]));

  const handleChoose = (choice: VibeChoice) => {
    if (!currentQuestion || submitting) return;
    triggerHaptic('selection');
    const nextAnswers = { ...answers, [currentQuestion.key]: choice };
    setAnswers(nextAnswers);

    if (step < VIBE_QUESTIONS.length - 1) {
      clearAdvanceTimer();
      advanceTimerRef.current = window.setTimeout(() => {
        advanceTimerRef.current = null;
        setStep((s) => Math.min(VIBE_QUESTIONS.length - 1, s + 1));
      }, 180);
    }
  };

  const handleConfirm = async () => {
    if (!allAnswered || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(answers as Record<VibeQuestionKey, VibeChoice>);
      triggerHaptic('success');
      onClose();
    } finally {
      setSubmitting(false);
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
            className="glass-card w-full max-w-sm rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-white">
                  {mode === 'santa'
                    ? `🎅 ${t('detective.vibeSantaModalTitle', { defaultValue: 'Твой вайб-профиль Санты' })}`
                    : `☕ ${t('detective.vibeGuessModalTitle', { defaultValue: 'Угадай вайб своего Санты' })}`}
                </h3>
                <p className="text-[11px] text-slate-300">
                  {mode === 'santa'
                    ? t('detective.vibeSantaModalDesc', {
                        defaultValue:
                          'Ответь на 5 быстрых дилемм о себе — твой получатель будет угадывать твой вайб!',
                      })
                    : t('detective.vibeGuessModalDesc', {
                        defaultValue:
                          'Попробуй угадать 5 привычек своего Тайного Санты и открой его вайб-портрет!',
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

            {/* Step Dots */}
            <div className="flex items-center justify-center gap-1.5">
              {VIBE_QUESTIONS.map((q, idx) => {
                const answered = Boolean(answers[q.key]);
                const active = idx === step;
                return (
                  <button
                    key={q.key}
                    type="button"
                    onClick={() => setStep(idx)}
                    className={`h-2 rounded-full transition-all ${
                      active
                        ? 'w-7 bg-festive-gold'
                        : answered
                          ? 'w-2.5 bg-emerald-400'
                          : 'w-2.5 bg-white/20'
                    }`}
                    aria-label={`${idx + 1}`}
                  />
                );
              })}
            </div>

            {/* Current Dilemma Card */}
            {currentQuestion && (
              <motion.div
                key={currentQuestion.key}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-3"
              >
                <p className="text-center text-xs font-bold uppercase tracking-wider text-festive-gold">
                  {step + 1} / {VIBE_QUESTIONS.length} ·{' '}
                  {t(currentQuestion.promptKey, { defaultValue: currentQuestion.defaultPrompt })}
                </p>

                <div className="grid grid-cols-2 gap-3">
                  {(['A', 'B'] as const).map((choice) => {
                    const selected = answers[currentQuestion.key] === choice;
                    const emoji = choice === 'A' ? currentQuestion.emojiA : currentQuestion.emojiB;
                    const label =
                      choice === 'A'
                        ? t(currentQuestion.labelKeyA, { defaultValue: currentQuestion.defaultA })
                        : t(currentQuestion.labelKeyB, { defaultValue: currentQuestion.defaultB });

                    return (
                      <button
                        key={choice}
                        type="button"
                        onClick={() => handleChoose(choice)}
                        className={`flex flex-col items-center justify-center gap-2 rounded-2xl border p-4 text-center transition active:scale-95 ${
                          selected
                            ? 'border-festive-gold bg-festive-gold/20 shadow-[0_0_20px_rgba(245,196,81,0.25)]'
                            : 'border-white/15 bg-winter-900/75 hover:border-festive-gold/50'
                        }`}
                      >
                        <span className="text-3xl">{emoji}</span>
                        <span className="text-xs font-extrabold text-white">{label}</span>
                        {selected && <CheckCircle2 className="h-4 w-4 text-festive-gold" />}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* Submit once all 5 answered */}
            <button
              type="button"
              disabled={!allAnswered || submitting}
              onClick={() => void handleConfirm()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-festive-gold to-amber-400 py-3 text-xs font-extrabold text-winter-950 shadow-lg transition hover:brightness-105 disabled:opacity-40"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>
                {mode === 'santa'
                  ? t('detective.vibeSaveSantaBtn', { defaultValue: 'Сохранить мой вайб' })
                  : t('detective.vibeRevealBtn', { defaultValue: 'Открыть вайб-портрет Санты' })}
              </span>
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
