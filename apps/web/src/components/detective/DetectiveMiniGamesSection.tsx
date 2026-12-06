import { FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  Coffee,
  Gamepad2,
  Loader2,
  Lock,
  MessageCircle,
  Play,
  Send,
  Snowflake,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  DetectiveMiniGameType,
  VibeChoice,
  VibeQuestionKey,
} from '@mystery-claus/shared/constants';
import { apiRequest, getLocalizedErrorMessage } from '../../lib/api';
import { triggerHaptic } from '../../lib/telegram';
import { AnonymousChatTab } from '../AnonymousChatTab';
import { MemoryMiniGameModal } from './MemoryMiniGameModal';
import { SafeLockMiniGameModal } from './SafeLockMiniGameModal';
import { ScratchFrostCard } from './ScratchFrostCard';
import { VibeQuizMiniGameModal } from './VibeQuizMiniGameModal';
import {
  VIBE_QUESTIONS,
  type DetectiveVibeStateDto,
  type MiniGameProgressDto,
  type SantaChatQuotaDto,
} from './types';

interface DetectiveMiniGamesSectionProps {
  groupId: string;
  miniGames: MiniGameProgressDto[];
  vibe: DetectiveVibeStateDto;
  santaChatQuota: SantaChatQuotaDto;
  onSantaMessageSent: () => Promise<void> | void;
  onCompleteSoloGame: (gameType: 'MEMORY' | 'SAFE_LOCK') => Promise<void>;
  onScratchReward: (gameType: DetectiveMiniGameType) => Promise<void>;
  onSubmitSantaVibe: (answers: Record<VibeQuestionKey, VibeChoice>) => Promise<void>;
  onSubmitVibeGuess: (guesses: Record<VibeQuestionKey, VibeChoice>) => Promise<void>;
}

export function DetectiveMiniGamesSection({
  groupId,
  miniGames,
  vibe,
  santaChatQuota,
  onSantaMessageSent,
  onCompleteSoloGame,
  onScratchReward,
  onSubmitSantaVibe,
  onSubmitVibeGuess,
}: DetectiveMiniGamesSectionProps) {
  const { t } = useTranslation();

  const [memoryOpen, setMemoryOpen] = useState(false);
  const [safeOpen, setSafeOpen] = useState(false);
  const [vibeModalMode, setVibeModalMode] = useState<'santa' | 'guess' | null>(null);

  // Anonymous message & full chat with Secret Santa (unlocked once user wins any mini-game!)
  const [santaMsg, setSantaMsg] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [msgSent, setMsgSent] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);
  const [santaChatOpen, setSantaChatOpen] = useState(false);

  const memoryProgress = miniGames.find((g) => g.gameType === 'MEMORY');
  const safeProgress = miniGames.find((g) => g.gameType === 'SAFE_LOCK');
  const vibeProgress = miniGames.find((g) => g.gameType === 'VIBE_QUIZ');

  const formatUnlockCountdown = (iso: string | null | undefined): string => {
    if (!iso) return '';
    const diffMs = Math.max(0, new Date(iso).getTime() - Date.now());
    const totalMins = Math.ceil(diffMs / 60_000);
    const days = Math.floor(totalMins / (60 * 24));
    const hours = Math.floor((totalMins % (60 * 24)) / 60);
    const mins = totalMins % 60;
    if (days > 0) return `${days} дн. ${hours} ч.`;
    if (hours > 0) return `${hours} ч.`;
    return `${Math.max(1, mins)} мин.`;
  };

  const safeUnlocked = Boolean(safeProgress?.isUnlocked || safeProgress?.completed);
  const safeCountdown = formatUnlockCountdown(safeProgress?.unlockAt);
  const vibeUnlocked = Boolean(vibeProgress?.isUnlocked || vibeProgress?.completed);
  const vibeCountdown = formatUnlockCountdown(vibeProgress?.unlockAt);

  const completedCount = miniGames.filter((g) => g.completed).length;
  const canWriteToSanta = completedCount > 0;

  const handleSendToSanta = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = santaMsg.trim();
    if (!trimmed || sendingMsg) return;
    setSendingMsg(true);
    setMsgError(null);
    setMsgSent(false);
    try {
      await apiRequest(`/api/groups/${groupId}/chat/santa`, {
        method: 'POST',
        body: JSON.stringify({ text: trimmed }),
      });
      triggerHaptic('success');
      setSantaMsg('');
      setMsgSent(true);
      await onSantaMessageSent();
      window.setTimeout(() => setMsgSent(false), 3000);
    } catch (err) {
      setMsgError(getLocalizedErrorMessage(err, t, 'chat.sendError'));
    } finally {
      setSendingMsg(false);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Main Mini-Games Arcade Card */}
      <div className="glass-card rounded-3xl p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gamepad2 className="h-4 w-4 text-festive-gold shrink-0" />
            <div>
              <h3 className="text-sm font-extrabold text-white">
                {t('detective.miniGamesTitle', { defaultValue: 'Детективные мини-игры' })}
              </h3>
              <p className="text-[11px] text-slate-400">
                {t('detective.miniGamesUnlockChatDesc', {
                  defaultValue:
                    'Выиграй игру, чтобы открыть мягкую зацепку и получить право написать своему Тайному Санте!',
                })}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-festive-gold/35 bg-festive-gold/10 px-2.5 py-0.5 text-[11px] font-bold text-festive-gold">
            {completedCount}/3
          </span>
        </div>

        {/* 3 Mini-Game Launch Cards */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {/* 1. Festive Memory */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setMemoryOpen(true);
            }}
            className={`flex items-center justify-between gap-3 rounded-2xl border p-3 text-left transition active:scale-[0.98] sm:flex-col sm:items-start ${
              memoryProgress?.completed
                ? 'border-emerald-400/35 bg-emerald-500/10'
                : 'border-white/12 bg-winter-950/65 hover:border-festive-gold/50'
            }`}
          >
            <div className="flex items-center gap-2.5 sm:w-full sm:justify-between">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-festive-gold/15 text-xl">
                🎄
              </span>
              <div className="sm:hidden">
                <p className="text-xs font-extrabold text-white">
                  {t('detective.memoryTitle', { defaultValue: 'Новогодний Мемори' })}
                </p>
                <p className="text-[10px] text-slate-400">
                  {t('detective.memoryRewardShort', { defaultValue: 'Награда: шифр имени' })}
                </p>
              </div>
              {memoryProgress?.completed && (
                <CheckCircle2 className="hidden h-4 w-4 text-emerald-400 sm:block" />
              )}
            </div>
            <div className="hidden sm:block">
              <p className="text-xs font-extrabold text-white">
                {t('detective.memoryTitle', { defaultValue: 'Новогодний Мемори' })}
              </p>
              <p className="text-[10px] text-slate-400">
                {t('detective.memoryRewardShort', { defaultValue: 'Награда: шифр имени' })}
              </p>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-[10px] font-extrabold ${
                memoryProgress?.completed
                  ? memoryProgress.scratched
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : 'bg-sky-400/25 text-sky-200'
                  : 'bg-festive-gold text-winter-950'
              }`}
            >
              {memoryProgress?.completed ? (
                memoryProgress.scratched ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    <span>{t('detective.gameDone', { defaultValue: 'Пройдено' })}</span>
                  </>
                ) : (
                  <>
                    <Snowflake className="h-3 w-3" />
                    <span>{t('detective.scratchBadge', { defaultValue: 'Сотри!' })}</span>
                  </>
                )
              ) : (
                <>
                  <Play className="h-3 w-3" />
                  <span>{t('detective.playBtn', { defaultValue: 'Играть' })}</span>
                </>
              )}
            </span>
          </button>

          {/* 2. Safe Lock Mastermind */}
          <button
            type="button"
            disabled={!safeUnlocked}
            onClick={() => {
              triggerHaptic('selection');
              setSafeOpen(true);
            }}
            className={`flex items-center justify-between gap-3 rounded-2xl border p-3 text-left transition sm:flex-col sm:items-start ${
              safeProgress?.completed
                ? 'border-emerald-400/35 bg-emerald-500/10'
                : safeUnlocked
                  ? 'border-white/12 bg-winter-950/65 hover:border-festive-gold/50 active:scale-[0.98]'
                  : 'border-white/10 bg-winter-950/40 opacity-65'
            }`}
          >
            <div className="flex items-center gap-2.5 sm:w-full sm:justify-between">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-festive-red/20 text-festive-gold">
                <Lock className="h-5 w-5" />
              </span>
              <div className="sm:hidden">
                <p className="text-xs font-extrabold text-white">
                  {t('detective.safeTitle', { defaultValue: 'Взлом сейфа' })}
                </p>
                <p className="text-[10px] text-slate-400">
                  {safeUnlocked
                    ? t('detective.safeRewardShort', { defaultValue: 'Награда: алиби / анти-буква' })
                    : safeCountdown
                      ? t('detective.miniGameComingSoonIn', {
                          time: safeCountdown,
                          defaultValue: `Мини-игра скоро будет доступна · через ${safeCountdown}`,
                        })
                      : t('detective.miniGameComingSoon', {
                          defaultValue: 'Мини-игра скоро будет доступна',
                        })}
                </p>
              </div>
              {safeProgress?.completed && (
                <CheckCircle2 className="hidden h-4 w-4 text-emerald-400 sm:block" />
              )}
            </div>
            <div className="hidden sm:block">
              <p className="text-xs font-extrabold text-white">
                {t('detective.safeTitle', { defaultValue: 'Взлом сейфа' })}
              </p>
              <p className="text-[10px] text-slate-400">
                {safeUnlocked
                  ? t('detective.safeRewardShort', { defaultValue: 'Награда: алиби / анти-буква' })
                  : safeCountdown
                    ? t('detective.miniGameComingSoonIn', {
                        time: safeCountdown,
                        defaultValue: `Мини-игра скоро будет доступна · через ${safeCountdown}`,
                      })
                    : t('detective.miniGameComingSoon', {
                        defaultValue: 'Мини-игра скоро будет доступна',
                      })}
              </p>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-[10px] font-extrabold ${
                safeProgress?.completed
                  ? safeProgress.scratched
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : 'bg-sky-400/25 text-sky-200'
                  : safeUnlocked
                    ? 'bg-festive-gold text-winter-950'
                    : 'bg-white/10 text-slate-400'
              }`}
            >
              {safeProgress?.completed ? (
                safeProgress.scratched ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    <span>{t('detective.gameDone', { defaultValue: 'Пройдено' })}</span>
                  </>
                ) : (
                  <>
                    <Snowflake className="h-3 w-3" />
                    <span>{t('detective.scratchBadge', { defaultValue: 'Сотри!' })}</span>
                  </>
                )
              ) : safeUnlocked ? (
                <>
                  <Play className="h-3 w-3" />
                  <span>{t('detective.playBtn', { defaultValue: 'Играть' })}</span>
                </>
              ) : (
                <span>🔒 {t('detective.waitingShort', { defaultValue: 'Скоро' })}</span>
              )}
            </span>
          </button>

          {/* 3. Santa Vibe Quiz */}
          <button
            type="button"
            disabled={!vibeUnlocked || !vibe.santaVibeReady || Boolean(vibeProgress?.completed)}
            onClick={() => {
              triggerHaptic('selection');
              setVibeModalMode('guess');
            }}
            className={`flex items-center justify-between gap-3 rounded-2xl border p-3 text-left transition sm:flex-col sm:items-start ${
              vibeProgress?.completed
                ? 'border-emerald-400/35 bg-emerald-500/10'
                : vibeUnlocked && vibe.santaVibeReady
                  ? 'border-white/12 bg-winter-950/65 hover:border-festive-gold/50 active:scale-[0.98]'
                  : 'border-white/10 bg-winter-950/40 opacity-65'
            }`}
          >
            <div className="flex items-center gap-2.5 sm:w-full sm:justify-between">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
                <Coffee className="h-5 w-5" />
              </span>
              <div className="sm:hidden">
                <p className="text-xs font-extrabold text-white">
                  {t('detective.vibeTitle', { defaultValue: 'Вайб-тест Санты' })}
                </p>
                <p className="text-[10px] text-slate-400">
                  {!vibeUnlocked
                    ? vibeCountdown
                      ? t('detective.miniGameComingSoonIn', {
                          time: vibeCountdown,
                          defaultValue: `Мини-игра скоро будет доступна · через ${vibeCountdown}`,
                        })
                      : t('detective.miniGameComingSoon', {
                          defaultValue: 'Мини-игра скоро будет доступна',
                        })
                    : vibe.santaVibeReady
                      ? t('detective.vibeRewardShort', { defaultValue: 'Угадай 5 привычек Санты' })
                      : t('detective.vibeWaitingSanta', { defaultValue: 'Ждём ответы твоего Санты' })}
                </p>
              </div>
              {vibeProgress?.completed && (
                <CheckCircle2 className="hidden h-4 w-4 text-emerald-400 sm:block" />
              )}
            </div>
            <div className="hidden sm:block">
              <p className="text-xs font-extrabold text-white">
                {t('detective.vibeTitle', { defaultValue: 'Вайб-тест Санты' })}
              </p>
              <p className="text-[10px] text-slate-400">
                {!vibeUnlocked
                  ? vibeCountdown
                    ? t('detective.miniGameComingSoonIn', {
                        time: vibeCountdown,
                        defaultValue: `Мини-игра скоро будет доступна · через ${vibeCountdown}`,
                      })
                    : t('detective.miniGameComingSoon', {
                        defaultValue: 'Мини-игра скоро будет доступна',
                      })
                  : vibe.santaVibeReady
                    ? t('detective.vibeRewardShort', { defaultValue: 'Угадай 5 привычек Санты' })
                    : t('detective.vibeWaitingSanta', { defaultValue: 'Ждём ответы твоего Санты' })}
              </p>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-[10px] font-extrabold ${
                vibeProgress?.completed
                  ? 'bg-emerald-500/20 text-emerald-200'
                  : vibeUnlocked && vibe.santaVibeReady
                    ? 'bg-festive-gold text-winter-950'
                    : 'bg-white/10 text-slate-400'
              }`}
            >
              {vibeProgress?.completed ? (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  <span>{vibe.matchCount ?? 0}/5</span>
                </>
              ) : vibeUnlocked && vibe.santaVibeReady ? (
                <>
                  <Play className="h-3 w-3" />
                  <span>{t('detective.playBtn', { defaultValue: 'Играть' })}</span>
                </>
              ) : (
                <span>🔒 {t('detective.waitingShort', { defaultValue: 'Скоро' })}</span>
              )}
            </span>
          </button>
        </div>

        {/* Reward: Limited messages to your Secret Santa (+2 per won mini-game!) */}
        <div
          className={`rounded-2xl border p-3.5 space-y-2.5 ${
            canWriteToSanta
              ? santaChatQuota.remaining > 0
                ? 'border-emerald-400/35 bg-emerald-500/10'
                : 'border-amber-400/30 bg-amber-500/10'
              : 'border-white/10 bg-winter-950/50'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <MessageCircle
                className={`h-4 w-4 shrink-0 ${
                  canWriteToSanta
                    ? santaChatQuota.remaining > 0
                      ? 'text-emerald-300'
                      : 'text-amber-300'
                    : 'text-slate-500'
                }`}
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold text-white">
                  {canWriteToSanta
                    ? t('detective.writeSantaUnlockedTitle', {
                        defaultValue: 'Напиши своему Тайному Санте!',
                      })
                    : t('detective.writeSantaLockedTitle', {
                        defaultValue: '🔒 Написать своему Тайному Санте',
                      })}
                </p>
                <p className="text-[10px] text-slate-400">
                  {canWriteToSanta
                    ? santaChatQuota.remaining > 0
                      ? t('detective.writeSantaQuotaDesc', {
                          remaining: santaChatQuota.remaining,
                          allowed: santaChatQuota.allowed,
                          defaultValue: `За каждую пройденную игру даётся +2 сообщения Санте. Осталось: ${santaChatQuota.remaining} из ${santaChatQuota.allowed}.`,
                        })
                      : t('detective.santaQuotaExhausted', {
                          defaultValue:
                            'Лимит сообщений исчерпан — пройди следующую мини-игру, чтобы открыть ещё +2 сообщения!',
                        })
                    : t('detective.writeSantaLockedDesc', {
                        defaultValue:
                          'Выиграй мини-игру выше, чтобы открыть 2 сообщения своему Тайному Санте.',
                      })}
                </p>
              </div>
            </div>

            {canWriteToSanta && (
              <span
                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${
                  santaChatQuota.remaining > 0
                    ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                    : 'border-amber-400/40 bg-amber-500/20 text-amber-200'
                }`}
              >
                {santaChatQuota.remaining}/{santaChatQuota.allowed}
              </span>
            )}
          </div>

          {canWriteToSanta && (
            <div className="space-y-2">
              {santaChatQuota.remaining > 0 && (
                <form onSubmit={handleSendToSanta} className="space-y-1.5">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      maxLength={500}
                      value={santaMsg}
                      onChange={(e) => setSantaMsg(e.target.value)}
                      placeholder={t('detective.writeSantaPlaceholder', {
                        defaultValue: 'Например: мы часто видимся на неделе?',
                      })}
                      className="flex-1 rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={sendingMsg || !santaMsg.trim()}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-400 px-3.5 py-2 text-xs font-extrabold text-winter-950 transition hover:brightness-105 disabled:opacity-45"
                    >
                      {sendingMsg ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  {msgSent && (
                    <p className="text-[11px] font-semibold text-emerald-300">
                      ✓{' '}
                      {t('detective.writeSantaSent', {
                        defaultValue: 'Отправлено твоему Тайному Санте в чат!',
                      })}
                    </p>
                  )}
                  {msgError && <p className="text-[11px] text-rose-300">{msgError}</p>}
                </form>
              )}

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setSantaChatOpen(true);
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 py-2 text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-500/25"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>
                  {t('detective.openSantaChatBtn', { defaultValue: 'Открыть чат с Тайным Сантой' })}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Won Soft Clues with Interactive Scratch-off Frost! */}
        {(memoryProgress?.completed && memoryProgress.rewardText) ||
        (safeProgress?.completed && safeProgress.rewardText) ? (
          <div className="space-y-3 border-t border-white/10 pt-3">
            {memoryProgress?.completed && memoryProgress.rewardText && (
              <ScratchFrostCard
                title={t('detective.memoryRewardTitle', {
                  defaultValue: 'Зацепка из Мемори · Шифр имени',
                })}
                rewardText={memoryProgress.rewardText}
                scratched={memoryProgress.scratched}
                onScratched={() => onScratchReward('MEMORY')}
              />
            )}
            {safeProgress?.completed && safeProgress.rewardText && (
              <ScratchFrostCard
                title={t('detective.safeRewardTitle', {
                  defaultValue: 'Зацепка из Сейфа · Секретное досье',
                })}
                rewardText={safeProgress.rewardText}
                scratched={safeProgress.scratched}
                onScratched={() => onScratchReward('SAFE_LOCK')}
              />
            )}
          </div>
        ) : null}

        {/* Unlocked Santa Vibe Portrait */}
        {vibe.revealedSantaVibe && (
          <div className="rounded-2xl border border-festive-gold/30 bg-festive-gold/10 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-festive-gold">
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {t('detective.vibePortraitTitle', { defaultValue: 'Вайб-портрет твоего Санты' })}
                </span>
              </span>
              <span className="rounded-full bg-winter-950/70 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                {t('detective.vibeMatchBadge', {
                  score: vibe.matchCount ?? 0,
                  defaultValue: `Угадано: ${vibe.matchCount ?? 0}/5`,
                })}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VIBE_QUESTIONS.map((q) => {
                const ans = vibe.revealedSantaVibe![q.key];
                const emoji = ans === 'A' ? q.emojiA : q.emojiB;
                const label =
                  ans === 'A'
                    ? t(q.labelKeyA, { defaultValue: q.defaultA })
                    : t(q.labelKeyB, { defaultValue: q.defaultB });
                const matched = vibe.receiverGuesses?.[q.key] === ans;
                return (
                  <span
                    key={q.key}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold ${
                      matched
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100'
                        : 'border-white/15 bg-winter-950/60 text-slate-200'
                    }`}
                  >
                    <span>{emoji}</span>
                    <span>{label}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Santa's Duty: Fill out your own 5 Vibe answers for your recipient */}
      <div className="glass-card flex items-center justify-between gap-3 rounded-2xl border border-festive-gold/25 px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-white">
            🎅{' '}
            {vibe.mySantaSubmitted
              ? t('detective.santaVibeDoneTitle', {
                  defaultValue: 'Твой вайб-профиль для получателя готов!',
                })
              : t('detective.santaVibeTodoTitle', {
                  defaultValue: 'Заполни вайб-тест для своего получателя',
                })}
          </p>
          <p className="text-[11px] text-slate-400">
            {vibe.mySantaSubmitted
              ? t('detective.santaVibeDoneDesc', {
                  defaultValue: 'Твой получатель может пройти мини-игру и угадать твои привычки.',
                })
              : t('detective.santaVibeTodoDesc', {
                  defaultValue:
                    '5 быстрых кликов — и твой получатель сможет сыграть в «Вайб-тест Санты»!',
                })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            setVibeModalMode('santa');
          }}
          className={`shrink-0 rounded-xl px-3 py-2 text-[11px] font-extrabold transition ${
            vibe.mySantaSubmitted
              ? 'border border-white/15 bg-winter-800 text-slate-200 hover:border-festive-gold/50'
              : 'bg-festive-gold text-winter-950 hover:brightness-105'
          }`}
        >
          {vibe.mySantaSubmitted
            ? t('detective.vibeEditBtn', { defaultValue: 'Изменить' })
            : t('detective.vibeFillBtn', { defaultValue: 'Заполнить' })}
        </button>
      </div>

      {/* Modals */}
      <MemoryMiniGameModal
        open={memoryOpen}
        alreadyCompleted={Boolean(memoryProgress?.completed)}
        onClose={() => setMemoryOpen(false)}
        onWin={() => onCompleteSoloGame('MEMORY')}
      />

      <SafeLockMiniGameModal
        open={safeOpen}
        alreadyCompleted={Boolean(safeProgress?.completed)}
        onClose={() => setSafeOpen(false)}
        onWin={() => onCompleteSoloGame('SAFE_LOCK')}
      />

      <VibeQuizMiniGameModal
        open={vibeModalMode !== null}
        mode={vibeModalMode ?? 'santa'}
        initialAnswers={vibeModalMode === 'santa' ? vibe.mySantaAnswers : null}
        onClose={() => setVibeModalMode(null)}
        onSubmit={async (ans) => {
          if (vibeModalMode === 'santa') {
            await onSubmitSantaVibe(ans);
          } else {
            await onSubmitVibeGuess(ans);
          }
        }}
      />

      {/* Full Live Anonymous Chat with Secret Santa (unlocked after winning a mini-game) */}
      <AnimatePresence>
        {santaChatOpen && canWriteToSanta && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center"
            onClick={() => setSantaChatOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-card w-full max-w-md rounded-3xl p-4 max-h-[88dvh] overflow-y-auto"
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-white">
                  🎅 {t('chat.channelSanta', { defaultValue: 'Мой Тайный Санта' })}
                </h2>
                <button
                  type="button"
                  onClick={() => setSantaChatOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <AnonymousChatTab
                groupId={groupId}
                initialChannel="santa"
                singleChannel="santa"
                onMessageSent={() => void onSantaMessageSent()}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
