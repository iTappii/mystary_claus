import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  Crown,
  HelpCircle,
  Loader2,
  Minus,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DetectiveClueType,
  DetectiveMiniGameType,
  SuspectBoardStatus,
  VibeChoice,
  VibeQuestionKey,
} from '@mystery-claus/shared/constants';
import { apiRequest, getLocalizedErrorMessage } from '../lib/api';
import { triggerHaptic } from '../lib/telegram';
import { Avatar } from './Avatar';
import { ConfirmModal } from './ConfirmModal';
import { RevealTab } from './RevealTab';
import { DetectiveMiniGamesSection } from './detective/DetectiveMiniGamesSection';
import { DetectiveSuspectBoard } from './detective/DetectiveSuspectBoard';
import type {
  DetectiveVibeStateDto,
  MiniGameProgressDto,
  SuspectMarkDto,
} from './detective/types';

interface DetectiveRoundDto {
  id: string;
  orderIndex: number;
  title: string;
  prompt: string;
  clueType: DetectiveClueType;
  createdAt: string;
  receivedClue: {
    content: string;
    isAuto: boolean;
    createdAt: string;
  } | null;
  mySubmittedClue: {
    content: string;
    updatedAt: string;
  } | null;
}

interface SantaGuessDto {
  id: string;
  guessedMemberId: string;
  guessedName: string;
  guessedAvatarUrl: string | null;
  isCorrect: boolean;
  createdAt: string;
}

interface SuspectDto {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

interface DetectiveStateDto {
  status: 'OPEN' | 'DRAWN' | 'REVEALED';
  isOrganizer: boolean;
  guessAttemptsLimit: number;
  guessUnlockDelayHours: number;
  guessCooldownHours: number;
  attemptsUsed: number;
  attemptsRemaining: number;
  canGuessNow: boolean;
  guessLockReason: 'INITIAL_LOCK' | 'COOLDOWN' | null;
  nextGuessAt: string | null;
  hasSolved: boolean;
  solvedSanta: { displayName: string; avatarUrl: string | null } | null;
  rounds: DetectiveRoundDto[];
  myGuesses: SantaGuessDto[];
  suspects: SuspectDto[];
  miniGames: MiniGameProgressDto[];
  vibe: DetectiveVibeStateDto;
  suspectMarks: SuspectMarkDto[];
  organizerStats?: {
    totalMembers: number;
    solvedCount: number;
    totalGuesses: number;
    roundsCount: number;
  };
}

function formatCountdown(iso: string | null): string {
  if (!iso) return '';
  const diffMs = Math.max(0, new Date(iso).getTime() - Date.now());
  const totalMins = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) {
    return `${days} дн. ${hours} ч.`;
  }
  if (hours > 0) {
    return `${hours} ч. ${mins} мин.`;
  }
  return `${Math.max(1, mins)} мин.`;
}

interface DetectiveRevealTabProps {
  groupId: string;
  status: 'OPEN' | 'DRAWN' | 'REVEALED';
  isOrganizer: boolean;
  onRevealed: () => Promise<void>;
}

const BRANCH_SLOTS = [
  { id: 0, x: 18, y: 21, rotate: -10 },
  { id: 1, x: 82, y: 32, rotate: 8 },
  { id: 2, x: 20, y: 79, rotate: 7 },
  { id: 3, x: 81, y: 70, rotate: -9 },
] as const;

const CENTER_POS = { x: 50, y: 50 };

function SantaHatSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 152"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        {/* Rich velvet crimson gradients */}
        <radialGradient id="santa-velvet-main" cx="42%" cy="28%" r="68%">
          <stop offset="0%" stopColor="#ff4d5e" />
          <stop offset="35%" stopColor="#d91e36" />
          <stop offset="72%" stopColor="#9e0e22" />
          <stop offset="100%" stopColor="#5c0713" />
        </radialGradient>
        <linearGradient id="santa-velvet-tail" x1="95" y1="20" x2="144" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#c8192e" />
          <stop offset="52%" stopColor="#990d1f" />
          <stop offset="100%" stopColor="#520610" />
        </linearGradient>
        <linearGradient id="santa-velvet-fold" x1="48" y1="30" x2="115" y2="85" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4a040d" stopOpacity="0.6" />
          <stop offset="55%" stopColor="#7a0918" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#4a040d" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="santa-velvet-sheen" x1="25" y1="16" x2="96" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.42" />
          <stop offset="55%" stopColor="#ffd1d6" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        {/* Fluffy shaded white fur gradients */}
        <linearGradient id="santa-fur-cuff" x1="16" y1="44" x2="108" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="50%" stopColor="#f4f6fa" />
          <stop offset="85%" stopColor="#dce3ee" />
          <stop offset="100%" stopColor="#b8c4d6" />
        </linearGradient>
        <radialGradient id="santa-pompom-grad" cx="38%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#f1f5f9" />
          <stop offset="88%" stopColor="#cbd5e1" />
          <stop offset="100%" stopColor="#94a3b8" />
        </radialGradient>
        <filter id="santa-soft-shadow" x="-15%" y="-15%" width="130%" height="135%">
          <feDropShadow dx="0" dy="6" stdDeviation="4.5" floodColor="#000000" floodOpacity="0.48" />
        </filter>
      </defs>

      {/* Subtle cast shadow beneath the hat on the corner of the board */}
      <path
        d="M22 72C44 68 88 78 112 96C124 105 130 124 128 134C118 132 106 116 94 102C72 88 38 82 22 72Z"
        fill="rgba(0,0,0,0.34)"
      />

      {/* Hanging velvet tail draping down the right corner of the frame */}
      <path
        d="M84 19C112 22 132 42 138 72C142 90 140 108 135 120C125 117 118 108 113 94C108 79 102 68 90 62L84 19Z"
        fill="url(#santa-velvet-tail)"
      />

      {/* Main velvet crown perched diagonally over the corner */}
      <path
        d="M24 58C26 30 48 11 78 12C104 13 124 30 132 54C122 46 110 46 102 56C95 65 96 78 100 88L24 58Z"
        fill="url(#santa-velvet-main)"
      />

      {/* Deep fabric drape crease shadow where hat bends over the board corner */}
      <path
        d="M66 30C84 32 100 44 108 62C112 72 115 84 120 96C110 86 102 74 96 64C88 50 76 40 60 36C62 33 64 31 66 30Z"
        fill="url(#santa-velvet-fold)"
      />

      {/* Soft velvet highlight ridge */}
      <path
        d="M36 46C44 26 64 17 88 20C98 21 107 26 114 33C102 27 89 24 76 25C58 27 46 36 39 50L36 46Z"
        fill="url(#santa-velvet-sheen)"
      />

      {/* Secondary soft fold highlight on hanging tail */}
      <path
        d="M116 40C125 50 131 68 132 88"
        stroke="rgba(255,220,225,0.24)"
        strokeWidth="3.5"
        strokeLinecap="round"
      />

      {/* Fluffy scalloped white fur cuff wrapping the corner */}
      <g filter="url(#santa-soft-shadow)">
        <path
          d="M16 53C12 58 14 66 20 69C24 73 32 74 38 73C44 77 52 78 59 77C66 82 75 84 82 83C88 89 97 92 104 90C111 88 114 81 111 74C108 68 102 65 96 64C90 59 82 57 75 58C68 53 60 51 53 52C46 47 38 46 31 48C24 46 18 48 16 53Z"
          fill="url(#santa-fur-cuff)"
          stroke="#cbd5e1"
          strokeWidth="0.9"
        />
        {/* Soft plush fur-tuft highlights */}
        <path
          d="M24 55C32 52 42 54 50 58M58 60C68 59 78 63 86 68M92 71C98 73 103 76 105 80"
          stroke="#ffffff"
          strokeWidth="2.6"
          strokeLinecap="round"
          opacity="0.85"
        />
        <path
          d="M22 65C34 69 48 72 62 74C76 77 90 82 102 85"
          stroke="#94a3b8"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.35"
        />
      </g>

      {/* Plush hanging fluffy pom-pom at the bottom-right tip */}
      <g filter="url(#santa-soft-shadow)">
        <path
          d="M134 109C141 108 147 113 148 119C152 124 151 132 146 136C143 142 136 145 130 143C123 144 117 139 116 133C113 128 114 120 119 116C122 110 128 107 134 109Z"
          fill="url(#santa-pompom-grad)"
          stroke="#cbd5e1"
          strokeWidth="0.9"
        />
        <circle cx="128" cy="121" r="5" fill="#ffffff" opacity="0.85" />
        <circle cx="137" cy="118" r="3" fill="#ffffff" opacity="0.7" />
      </g>
    </svg>
  );
}

export function DetectiveRevealTab({
  groupId,
  status,
  isOrganizer,
  onRevealed,
}: DetectiveRevealTabProps) {
  const { t } = useTranslation();

  const [data, setData] = useState<DetectiveStateDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Interactive camera zoom / modals state
  const [zoomTarget, setZoomTarget] = useState<
    { kind: 'branch'; idx: number } | { kind: 'center' } | null
  >(null);
  const [inspectedRound, setInspectedRound] = useState<DetectiveRoundDto | null>(null);
  const [guessModalOpen, setGuessModalOpen] = useState(false);
  const [guessingId, setGuessingId] = useState<string | null>(null);
  const [guessFeedback, setGuessFeedback] = useState<{
    type: 'correct' | 'wrong';
    message: string;
  } | null>(null);

  // Santa clue draft state per roundId
  const [clueDrafts, setClueDrafts] = useState<Record<string, string>>({});
  const [savingClueId, setSavingClueId] = useState<string | null>(null);
  const [savedClueId, setSavedClueId] = useState<string | null>(null);

  // Organizer Game Master Panel state
  const [newTitle, setNewTitle] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const [newClueType, setNewClueType] = useState<DetectiveClueType>('SANTA_NOTE');
  const [creatingRound, setCreatingRound] = useState(false);
  const [updatingLimit, setUpdatingLimit] = useState(false);
  const [deletingRoundId, setDeletingRoundId] = useState<string | null>(null);
  const [confirmRevealOpen, setConfirmRevealOpen] = useState(false);
  const [triggeringReveal, setTriggeringReveal] = useState(false);

  const loadDetective = useCallback(async () => {
    try {
      const res = await apiRequest<DetectiveStateDto>(`/api/groups/${groupId}/detective`);
      setData(res);
      setError(null);
      setClueDrafts((prev) => {
        const next = { ...prev };
        for (const r of res.rounds) {
          if (r.mySubmittedClue && next[r.id] === undefined) {
            next[r.id] = r.mySubmittedClue.content;
          }
        }
        return next;
      });
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'reveal.loadError'));
    } finally {
      setLoading(false);
    }
  }, [groupId, t]);

  useEffect(() => {
    void loadDetective();
  }, [loadDetective, status]);

  const handleCreateRound = async (
    titleVal: string,
    promptVal: string,
    typeVal: DetectiveClueType,
  ) => {
    if (!titleVal.trim() || !promptVal.trim()) return;
    setCreatingRound(true);
    setError(null);
    try {
      await apiRequest(`/api/groups/${groupId}/detective/rounds`, {
        method: 'POST',
        body: JSON.stringify({
          title: titleVal.trim(),
          prompt: promptVal.trim(),
          clueType: typeVal,
        }),
      });
      setNewTitle('');
      setNewPrompt('');
      setNewClueType('SANTA_NOTE');
      triggerHaptic('success');
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    } finally {
      setCreatingRound(false);
    }
  };

  const handleSubmitCustomRound = async (e: FormEvent) => {
    e.preventDefault();
    await handleCreateRound(newTitle, newPrompt, newClueType);
  };

  const handleDeleteRound = async (roundId: string) => {
    setDeletingRoundId(roundId);
    try {
      await apiRequest(`/api/groups/${groupId}/detective/rounds/${roundId}`, {
        method: 'DELETE',
      });
      triggerHaptic('light');
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    } finally {
      setDeletingRoundId(null);
    }
  };

  const handleChangeLimit = async (delta: number) => {
    if (!data || updatingLimit) return;
    const nextLimit = Math.max(1, Math.min(10, data.guessAttemptsLimit + delta));
    if (nextLimit === data.guessAttemptsLimit) return;
    setUpdatingLimit(true);
    try {
      await apiRequest(`/api/groups/${groupId}/detective/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ guessAttemptsLimit: nextLimit }),
      });
      triggerHaptic('selection');
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    } finally {
      setUpdatingLimit(false);
    }
  };

  const handleUpdateTiming = async (patch: {
    guessUnlockDelayHours?: number;
    guessCooldownHours?: number;
  }) => {
    if (!data || updatingLimit) return;
    setUpdatingLimit(true);
    try {
      await apiRequest(`/api/groups/${groupId}/detective/settings`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      triggerHaptic('selection');
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    } finally {
      setUpdatingLimit(false);
    }
  };

  const handleSubmitClue = async (roundId: string) => {
    const text = (clueDrafts[roundId] || '').trim();
    if (text.length < 2) return;
    setSavingClueId(roundId);
    setError(null);
    try {
      await apiRequest(`/api/groups/${groupId}/detective/rounds/${roundId}/clue`, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
      });
      triggerHaptic('success');
      setSavedClueId(roundId);
      window.setTimeout(() => setSavedClueId(null), 2200);
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    } finally {
      setSavingClueId(null);
    }
  };

  const handleGuessSuspect = async (suspect: SuspectDto) => {
    setGuessingId(suspect.id);
    setError(null);
    try {
      const res = await apiRequest<{
        isCorrect: boolean;
        attemptsRemaining: number;
        solvedSanta: { displayName: string; avatarUrl: string | null } | null;
      }>(`/api/groups/${groupId}/detective/guess`, {
        method: 'POST',
        body: JSON.stringify({ guessedMemberId: suspect.id }),
      });

      if (res.isCorrect) {
        triggerHaptic('success');
        setGuessFeedback({
          type: 'correct',
          message: t('detective.guessCorrect', {
            name: suspect.displayName,
            defaultValue: `Бинго! Дело раскрыто — твой Тайный Санта: ${suspect.displayName}!`,
          }),
        });
        setGuessModalOpen(false);
      } else {
        triggerHaptic('error');
        setGuessFeedback({
          type: 'wrong',
          message: t('detective.guessWrong', {
            name: suspect.displayName,
            remaining: res.attemptsRemaining,
            defaultValue: `Не угадал! ${suspect.displayName} — не твой Санта. Осталось попыток: ${res.attemptsRemaining}`,
          }),
        });
      }
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    } finally {
      setGuessingId(null);
    }
  };

  const handleTriggerFinalReveal = async () => {
    setTriggeringReveal(true);
    try {
      await apiRequest(`/api/groups/${groupId}/reveal`, { method: 'POST' });
      triggerHaptic('success');
      setConfirmRevealOpen(false);
      await onRevealed();
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'reveal.triggerError'));
      setConfirmRevealOpen(false);
    } finally {
      setTriggeringReveal(false);
    }
  };

  const handleCompleteSoloGame = async (gameType: 'MEMORY' | 'SAFE_LOCK') => {
    setError(null);
    try {
      await apiRequest(`/api/groups/${groupId}/detective/minigames/complete`, {
        method: 'POST',
        body: JSON.stringify({ gameType }),
      });
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    }
  };

  const handleScratchReward = async (gameType: DetectiveMiniGameType) => {
    try {
      await apiRequest(`/api/groups/${groupId}/detective/minigames/scratch`, {
        method: 'POST',
        body: JSON.stringify({ gameType }),
      });
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    }
  };

  const handleSubmitSantaVibe = async (answers: Record<VibeQuestionKey, VibeChoice>) => {
    setError(null);
    try {
      await apiRequest(`/api/groups/${groupId}/detective/vibe/santa`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    }
  };

  const handleSubmitVibeGuess = async (guesses: Record<VibeQuestionKey, VibeChoice>) => {
    setError(null);
    try {
      await apiRequest(`/api/groups/${groupId}/detective/vibe/guess`, {
        method: 'POST',
        body: JSON.stringify({ guesses }),
      });
      await loadDetective();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
    }
  };

  const handleUpdateSuspectMark = async (
    suspectMemberId: string,
    nextStatus: SuspectBoardStatus,
    note?: string | null,
  ) => {
    // Optimistic update so crossing out suspects feels instant and snappy!
    setData((prev) => {
      if (!prev) return prev;
      const existing = prev.suspectMarks.find((m) => m.suspectMemberId === suspectMemberId);
      const nextNote = note === undefined ? (existing?.note ?? null) : note;
      const updatedMarks = existing
        ? prev.suspectMarks.map((m) =>
            m.suspectMemberId === suspectMemberId
              ? { ...m, status: nextStatus, note: nextNote }
              : m,
          )
        : [...prev.suspectMarks, { suspectMemberId, status: nextStatus, note: nextNote }];
      return { ...prev, suspectMarks: updatedMarks };
    });

    try {
      await apiRequest(`/api/groups/${groupId}/detective/board/mark`, {
        method: 'PUT',
        body: JSON.stringify({
          suspectMemberId,
          status: nextStatus,
          ...(note !== undefined ? { note } : {}),
        }),
      });
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t));
      await loadDetective();
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-festive-gold" />
      </div>
    );
  }

  const rounds = data?.rounds ?? [];
  const boardRounds = rounds.slice(0, 4);
  const extraRounds = rounds.slice(4);
  const triedSuspectIds = new Set((data?.myGuesses ?? []).map((g) => g.guessedMemberId));
  const alibiMemberIds = new Set(
    (data?.miniGames ?? [])
      .filter((g) => g.completed && g.scratched && g.alibiMemberId)
      .map((g) => g.alibiMemberId as string),
  );
  const suspectMarkById = new Map(
    (data?.suspectMarks ?? []).map((m) => [m.suspectMemberId, m]),
  );
  const solvedSanta = data?.solvedSanta ?? null;
  const canGuess =
    status === 'DRAWN' &&
    !data?.hasSolved &&
    (data?.attemptsRemaining ?? 0) > 0 &&
    Boolean(data?.canGuessNow);
  const countdownText = formatCountdown(data?.nextGuessAt ?? null);

  const presets: Array<{
    label: string;
    title: string;
    prompt: string;
    clueType: DetectiveClueType;
  }> = [
    {
      label: t('detective.presetInitial', { defaultValue: '🔤 Первая буква имени' }),
      title: t('detective.presetInitialTitle', { defaultValue: 'Первая буква имени' }),
      prompt: t('detective.presetInitialPrompt', {
        defaultValue: 'Авто-улика: с какой буквы начинается имя твоего Санты',
      }),
      clueType: 'AUTO_INITIAL',
    },
    {
      label: t('detective.presetLength', { defaultValue: '🔢 Длина имени' }),
      title: t('detective.presetLengthTitle', { defaultValue: 'Количество букв' }),
      prompt: t('detective.presetLengthPrompt', {
        defaultValue: 'Авто-улика: сколько букв в имени твоего Тайного Санты',
      }),
      clueType: 'AUTO_NAME_LENGTH',
    },
    {
      label: t('detective.presetHobby', { defaultValue: '☕ Хобби / напиток' }),
      title: t('detective.presetHobbyTitle', { defaultValue: 'Любимый ритуал' }),
      prompt: t('detective.presetHobbyPrompt', {
        defaultValue: 'Напиши загадочную подсказку про свой любимый напиток, фильм или хобби',
      }),
      clueType: 'SANTA_NOTE',
    },
    {
      label: t('detective.presetSecret', { defaultValue: '🧩 Тайный факт' }),
      title: t('detective.presetSecretTitle', { defaultValue: 'Тайный факт о Санте' }),
      prompt: t('detective.presetSecretPrompt', {
        defaultValue: 'Оставь факт о себе, по которому внимательный детектив сможет тебя узнать',
      }),
      clueType: 'SANTA_NOTE',
    },
  ];

  const santaNoteRounds = rounds.filter((r) => r.clueType === 'SANTA_NOTE');

  // Camera zoom target transform for the corkboard interior
  const cameraAnimate = (() => {
    if (!zoomTarget) {
      return { scale: 1, x: '0%', y: '0%' };
    }
    if (zoomTarget.kind === 'center') {
      return { scale: 2.05, x: '0%', y: '0%' };
    }
    const slot = BRANCH_SLOTS[zoomTarget.idx];
    const scale = 2.25;
    return {
      scale,
      x: `${(50 - slot.x) * 1.9}%`,
      y: `${(50 - slot.y) * 1.9}%`,
    };
  })();

  const zoomedRound =
    zoomTarget?.kind === 'branch' ? boardRounds[zoomTarget.idx] ?? null : null;

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-festive-red/40 bg-festive-red/15 px-3.5 py-2.5 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {guessFeedback && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
            guessFeedback.type === 'correct'
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100'
              : 'border-festive-red/40 bg-festive-red/15 text-rose-100'
          }`}
        >
          <span>{guessFeedback.message}</span>
          <button
            type="button"
            onClick={() => setGuessFeedback(null)}
            className="rounded-md p-0.5 opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </motion.div>
      )}

      {/* === NEW YEAR DETECTIVE CORKBOARD + WOODEN DESK === */}
      <div className="relative pt-6">
        {/* Realistic Velvet Santa Hat draped & hanging over the top-right corner */}
        <SantaHatSvg className="pointer-events-none absolute -right-5 -top-4 z-40 h-32 w-36 drop-shadow-[0_14px_18px_rgba(0,0,0,0.72)]" />

        {/* Wooden Frame */}
        <div className="detective-wood-frame relative rounded-[24px] p-2.5">
          {/* Subtle Holiday Fairy Lights along top frame */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 top-1 z-30 flex justify-between px-4"
          >
            {['#fde047', '#f87171', '#34d399', '#fbbf24', '#60a5fa', '#f87171'].map((color, i) => (
              <span
                key={i}
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: color,
                  boxShadow: `0 0 8px 2px ${color}`,
                }}
              />
            ))}
          </div>

          {/* Corkboard Interior Canvas with Cinematic Camera Zoom */}
          <div
            onClick={() => {
              if (zoomTarget) {
                triggerHaptic('light');
                setZoomTarget(null);
              }
            }}
            className="detective-corkboard relative h-[316px] w-full overflow-hidden rounded-[16px]"
          >
            {/* Camera Layer: smoothly zooms into clicked sheet and returns on side-click */}
            <motion.div
              animate={cameraAnimate}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              style={{ transformOrigin: '50% 50%' }}
              className="relative h-full w-full"
            >
              {/* Decorative Background Sticky Notes & Taped Clippings for Atmosphere */}
              <div
                aria-hidden="true"
                className="detective-sticky pointer-events-none absolute left-[35%] top-[10%] h-12 w-12 -rotate-6 rounded-[2px] p-1.5 opacity-85"
              >
                <span className="mx-auto block h-1.5 w-1.5 rounded-full bg-red-600 shadow" />
                <p className="mt-1 text-center font-mono text-[8px] font-bold text-amber-950/75">
                  2026
                </p>
                <p className="text-center text-[10px]">❄️</p>
              </div>

              <div
                aria-hidden="true"
                className="detective-sticky pointer-events-none absolute bottom-[10%] left-[37%] h-14 w-14 rotate-3 rounded-[2px] p-1.5 opacity-90"
              >
                <span className="mx-auto block h-1.5 w-1.5 rounded-full bg-red-600 shadow" />
                <p className="mt-1 text-center font-mono text-[7px] font-extrabold uppercase tracking-tighter text-red-900/80">
                  TOP SECRET
                </p>
                <div className="mt-1 space-y-0.5 opacity-40">
                  <div className="h-0.5 w-full bg-amber-950" />
                  <div className="h-0.5 w-3/4 bg-amber-950" />
                </div>
              </div>

              <div
                aria-hidden="true"
                className="detective-paper pointer-events-none absolute right-[32%] top-[14%] h-10 w-10 rotate-12 rounded-[2px] p-1 opacity-75"
              >
                <span className="mx-auto block h-1.5 w-1.5 rounded-full bg-red-600" />
                <p className="mt-1 text-center text-[10px]">🎄</p>
              </div>

              <div
                aria-hidden="true"
                className="detective-paper pointer-events-none absolute bottom-[12%] right-[33%] h-10 w-11 -rotate-6 rounded-[2px] p-1 opacity-80"
              >
                <span className="mx-auto block h-1.5 w-1.5 rounded-full bg-red-600" />
                <p className="mt-1 text-center font-mono text-[7px] font-bold text-slate-700">
                  CLUE
                </p>
              </div>

              {/* Red Detective Strings (SVG connecting all main branches + center dossier) */}
              <svg
                aria-hidden="true"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 z-10 h-full w-full"
              >
                <line
                  x1={BRANCH_SLOTS[0].x}
                  y1={BRANCH_SLOTS[0].y}
                  x2={BRANCH_SLOTS[1].x}
                  y2={BRANCH_SLOTS[1].y}
                  stroke="#dc2626"
                  strokeWidth="0.6"
                  strokeOpacity="0.65"
                />
                <line
                  x1={BRANCH_SLOTS[0].x}
                  y1={BRANCH_SLOTS[0].y}
                  x2={BRANCH_SLOTS[2].x}
                  y2={BRANCH_SLOTS[2].y}
                  stroke="#dc2626"
                  strokeWidth="0.55"
                  strokeOpacity="0.55"
                />
                <line
                  x1={BRANCH_SLOTS[1].x}
                  y1={BRANCH_SLOTS[1].y}
                  x2={BRANCH_SLOTS[3].x}
                  y2={BRANCH_SLOTS[3].y}
                  stroke="#dc2626"
                  strokeWidth="0.55"
                  strokeOpacity="0.55"
                />
                <line
                  x1={BRANCH_SLOTS[2].x}
                  y1={BRANCH_SLOTS[2].y}
                  x2={BRANCH_SLOTS[3].x}
                  y2={BRANCH_SLOTS[3].y}
                  stroke="#dc2626"
                  strokeWidth="0.6"
                  strokeOpacity="0.65"
                />

                {BRANCH_SLOTS.map((slot, idx) => {
                  const hasClue = Boolean(boardRounds[idx]?.receivedClue);
                  return (
                    <line
                      key={slot.id}
                      x1={slot.x}
                      y1={slot.y}
                      x2={CENTER_POS.x}
                      y2={CENTER_POS.y}
                      stroke={hasClue ? '#ef4444' : '#991b1b'}
                      strokeWidth={hasClue ? '0.95' : '0.65'}
                      strokeDasharray={hasClue ? undefined : '2 1.5'}
                      strokeOpacity={hasClue ? 0.92 : 0.65}
                    />
                  );
                })}
              </svg>

              {/* 4 Main Investigation Branch Clue Sheets (Static wrapper prevents any hover drift!) */}
              {BRANCH_SLOTS.map((slot, idx) => {
                const round = boardRounds[idx];
                const clue = round?.receivedClue;
                const isUnlocked = Boolean(clue);

                return (
                  <div
                    key={slot.id}
                    style={{
                      left: `${slot.x}%`,
                      top: `${slot.y}%`,
                      transform: `translate(-50%, -50%) rotate(${slot.rotate}deg)`,
                    }}
                    className="absolute z-20"
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('selection');
                        setZoomTarget({ kind: 'branch', idx });
                      }}
                      className="detective-paper flex h-[92px] w-[86px] cursor-pointer flex-col items-center justify-between rounded-[4px] p-2 text-center transition-transform duration-200 hover:scale-105 active:scale-95"
                    >
                      {/* Glossy 3D Red Pushpin */}
                      <span
                        aria-hidden="true"
                        className="-mt-3 h-3 w-3 rounded-full border border-red-900 bg-gradient-to-br from-red-400 via-red-600 to-red-800 shadow-[0_2px_4px_rgba(0,0,0,0.6)]"
                      />

                      {isUnlocked && round ? (
                        <div className="flex flex-1 flex-col items-center justify-center overflow-hidden">
                          <span className="line-clamp-1 text-[8px] font-extrabold uppercase tracking-wider text-red-700">
                            #{round.orderIndex} {round.title}
                          </span>
                          <p className="mt-1 line-clamp-3 text-[9.5px] font-bold leading-tight text-slate-900">
                            {clue!.content}
                          </p>
                        </div>
                      ) : round ? (
                        <div className="flex flex-1 flex-col items-center justify-center">
                          <span className="line-clamp-1 text-[8px] font-extrabold uppercase text-amber-800">
                            #{round.orderIndex} {round.title}
                          </span>
                          <span className="mt-0.5 font-serif text-2xl font-black text-red-800/80">
                            ?
                          </span>
                          <span className="text-[7.5px] font-semibold text-slate-600">
                            {t('detective.waitingClueShort', { defaultValue: 'Ждём улику' })}
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-1 flex-col items-center justify-center">
                          <span className="font-serif text-3xl font-black text-slate-800/80">?</span>
                          <span className="text-[7.5px] font-semibold uppercase tracking-wide text-slate-500">
                            {t('detective.branchLabel', { num: idx + 1, defaultValue: `Улика #${idx + 1}` })}
                          </span>
                        </div>
                      )}
                    </button>
                  </div>
                );
              })}

              {/* Center Focal Dossier Polaroid (Static wrapper prevents any hover drift!) */}
              <div
                style={{ left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }}
                className="absolute z-30"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHaptic('selection');
                    setZoomTarget({ kind: 'center' });
                  }}
                  className={`detective-polaroid flex h-[118px] w-[104px] cursor-pointer flex-col items-center justify-between rounded-[6px] border-2 p-2 text-center transition-transform duration-200 hover:scale-105 active:scale-95 ${
                    solvedSanta
                      ? 'border-festive-gold shadow-[0_0_24px_rgba(245,196,81,0.55)]'
                      : 'border-slate-200/85'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="-mt-3.5 h-3.5 w-3.5 rounded-full border border-red-950 bg-gradient-to-br from-rose-400 via-red-600 to-red-900 shadow-[0_3px_6px_rgba(0,0,0,0.75)]"
                  />

                  {solvedSanta ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-1">
                      <Avatar
                        avatarUrl={solvedSanta.avatarUrl}
                        name={solvedSanta.displayName}
                        size="md"
                        className="!h-11 !w-11 ring-2 ring-festive-gold"
                      />
                      <span className="max-w-[90px] truncate text-[10px] font-extrabold text-festive-gold">
                        {solvedSanta.displayName}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-1 flex-col items-center justify-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-dashed border-festive-gold/60 bg-festive-gold/10 text-festive-gold">
                        <span className="font-serif text-3xl font-black">?</span>
                      </div>
                      <span className="mt-1.5 text-[9px] font-extrabold uppercase tracking-wide text-amber-100">
                        {status === 'OPEN'
                          ? t('detective.lockedCenter', { defaultValue: 'Досье закрыто' })
                          : t('detective.guessCenter', { defaultValue: 'Кто Санта?' })}
                      </span>
                    </div>
                  )}
                </button>
              </div>
            </motion.div>

            {/* === FOCUSED SHORT DOSSIER OVERLAY (Click anywhere to the side to zoom back out!) === */}
            <AnimatePresence>
              {zoomTarget && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  onClick={() => {
                    triggerHaptic('light');
                    setZoomTarget(null);
                  }}
                  className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
                >
                  {zoomTarget.kind === 'branch' ? (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.86, y: 10 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.88 }}
                      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                      onClick={(e) => e.stopPropagation()}
                      className="detective-paper relative w-[235px] rounded-xl p-4 text-slate-900 shadow-2xl"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute -top-2.5 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full border border-red-900 bg-gradient-to-br from-red-400 to-red-700 shadow"
                      />
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-red-700">
                        {t('detective.branchLabel', {
                          num: zoomTarget.idx + 1,
                          defaultValue: `Улика #${zoomTarget.idx + 1}`,
                        })}
                      </p>
                      <h4 className="mt-1 text-sm font-extrabold text-slate-900">
                        {zoomedRound
                          ? zoomedRound.title
                          : t('detective.lockedCenter', { defaultValue: 'Досье закрыто' })}
                      </h4>

                      <div className="mt-2.5 rounded-lg border border-amber-900/20 bg-amber-50/90 p-2.5">
                        {zoomedRound?.receivedClue ? (
                          <p className="text-xs font-bold leading-relaxed text-slate-900">
                            «{zoomedRound.receivedClue.content}»
                          </p>
                        ) : zoomedRound ? (
                          <p className="text-[11px] leading-relaxed text-slate-700">
                            {zoomedRound.prompt}
                            <span className="mt-1 block italic text-slate-500">
                              {t('detective.waitingClueShort', { defaultValue: 'Ждём улику' })}
                            </span>
                          </p>
                        ) : (
                          <p className="text-[11px] leading-relaxed text-slate-600">
                            {status === 'OPEN'
                              ? t('detective.preDrawDesc')
                              : t('detective.clueNotYetSent')}
                          </p>
                        )}
                      </div>

                      <p className="mt-2.5 text-center text-[10px] font-medium text-slate-500">
                        ← Нажми сбоку, чтобы вернуть общий вид
                      </p>
                    </motion.div>
                  ) : (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.86, y: 10 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.88 }}
                      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                      onClick={(e) => e.stopPropagation()}
                      className="detective-polaroid relative w-[240px] rounded-2xl border-2 border-festive-gold/60 p-4 text-center text-white shadow-2xl space-y-2.5"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute -top-2.5 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full border border-red-900 bg-gradient-to-br from-rose-400 to-red-800 shadow"
                      />
                      {solvedSanta ? (
                        <>
                          <div className="flex justify-center">
                            <Avatar
                              avatarUrl={solvedSanta.avatarUrl}
                              name={solvedSanta.displayName}
                              size="lg"
                            />
                          </div>
                          <p className="text-xs font-bold uppercase tracking-wider text-festive-gold">
                            {t('detective.solvedTitle')}
                          </p>
                          <p className="text-base font-extrabold text-white">
                            {solvedSanta.displayName} 🎉
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-festive-gold">
                            {status === 'OPEN'
                              ? t('detective.lockedCenter')
                              : t('detective.yourInvestigation')}
                          </p>
                          <p className="text-xs leading-relaxed text-slate-300">
                            {status === 'OPEN'
                              ? t('detective.preDrawTitle')
                              : t('detective.attemptsCounter', {
                                  remaining: data?.attemptsRemaining ?? 0,
                                  total: data?.guessAttemptsLimit ?? 3,
                                })}
                          </p>
                          {canGuess && (
                            <button
                              type="button"
                              onClick={() => {
                                setZoomTarget(null);
                                setGuessModalOpen(true);
                              }}
                              className="w-full rounded-xl bg-gradient-to-r from-festive-red to-rose-600 py-2 text-xs font-extrabold text-white shadow"
                            >
                              {t('detective.guessButton')}
                            </button>
                          )}
                        </>
                      )}
                      <p className="text-[10px] text-slate-400">
                        ← Нажми сбоку, чтобы вернуть общий вид
                      </p>
                    </motion.div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Desk Surface Edge & Table Legs (matching user's sketch!) */}
        <div aria-hidden="true" className="mx-3">
          <div className="h-2.5 rounded-b-lg bg-gradient-to-b from-[#4a2811] to-[#291406] shadow-lg" />
          <div className="flex justify-between px-6">
            <div className="h-5 w-2.5 rounded-b bg-gradient-to-b from-[#3d200d] to-[#1a0d04]" />
            <div className="h-5 w-2.5 rounded-b bg-gradient-to-b from-[#3d200d] to-[#1a0d04]" />
          </div>
        </div>
      </div>

      {/* Extra Clue Rounds (if organizer created 5-6 waves) */}
      {extraRounds.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {extraRounds.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setInspectedRound(r)}
              className="detective-paper rounded-xl p-2.5 text-left"
            >
              <span className="text-[10px] font-extrabold uppercase text-red-700">
                #{r.orderIndex} {r.title}
              </span>
              <p className="mt-1 text-xs font-bold text-slate-900 line-clamp-2">
                {r.receivedClue?.content || t('detective.waitingClueShort', { defaultValue: 'Ждём улику...' })}
              </p>
            </button>
          ))}
        </div>
      )}

      {/* === GAME STATUS & GUESSING CONTROLS === */}
      {status === 'OPEN' ? (
        <div className="glass-card rounded-3xl p-5 text-center space-y-2">
          <HelpCircle className="mx-auto h-7 w-7 text-festive-gold" />
          <h3 className="text-sm font-extrabold text-white">
            {t('detective.preDrawTitle', { defaultValue: 'Расследование начнётся после жеребьёвки' })}
          </h3>
          <p className="text-xs leading-relaxed text-slate-300">
            {t('detective.preDrawDesc', {
              defaultValue:
                'Как только организатор проведёт жеребьёвку, на детективном столе появятся улики от твоего Тайного Санты и откроются попытки на разгадку!',
            })}
          </p>
        </div>
      ) : status === 'DRAWN' ? (
        <div className="space-y-3.5">
          {/* Detective Guessing Action Card */}
          <div className="glass-card rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-festive-gold" />
                <h3 className="text-sm font-extrabold text-white">
                  {t('detective.yourInvestigation', { defaultValue: 'Твоё расследование' })}
                </h3>
              </div>
              <span className="rounded-full border border-festive-gold/35 bg-festive-gold/10 px-2.5 py-0.5 text-[11px] font-bold text-festive-gold">
                {t('detective.attemptsCounter', {
                  remaining: data?.attemptsRemaining ?? 0,
                  total: data?.guessAttemptsLimit ?? 3,
                  defaultValue: `Попытки: ${data?.attemptsRemaining ?? 0} / ${data?.guessAttemptsLimit ?? 3}`,
                })}
              </span>
            </div>

            {data?.hasSolved && solvedSanta ? (
              <div className="flex items-center gap-3 rounded-2xl border border-emerald-400/35 bg-emerald-500/15 p-3">
                <Avatar avatarUrl={solvedSanta.avatarUrl} name={solvedSanta.displayName} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold text-emerald-200">
                    🎉 {t('detective.solvedTitle', { defaultValue: 'Дело раскрыто!' })}
                  </p>
                  <p className="text-xs text-white">
                    {t('detective.solvedDesc', {
                      name: solvedSanta.displayName,
                      defaultValue: `Ты верно вычислил своего Тайного Санту: ${solvedSanta.displayName}!`,
                    })}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!canGuess}
                  onClick={() => {
                    triggerHaptic('selection');
                    setGuessModalOpen(true);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-festive-red to-rose-600 py-3 text-xs font-extrabold text-white shadow-lg shadow-festive-red/25 transition hover:brightness-110 active:scale-[0.99] disabled:opacity-45"
                >
                  <Search className="h-4 w-4" />
                  <span>
                    {canGuess
                      ? t('detective.guessButton', { defaultValue: 'Угадать своего Тайного Санту' })
                      : data?.guessLockReason === 'INITIAL_LOCK'
                        ? `🔒 Первая попытка через ${countdownText}`
                        : data?.guessLockReason === 'COOLDOWN'
                          ? `⏳ Следующая попытка через ${countdownText}`
                          : t('detective.outOfAttempts', {
                              defaultValue: 'Попытки закончились — ждём ведущего',
                            })}
                  </span>
                </button>

                {!canGuess && data?.guessLockReason && (
                  <p className="text-center text-[11px] leading-relaxed text-amber-200/85">
                    {data.guessLockReason === 'INITIAL_LOCK'
                      ? `Первые ${Math.round((data.guessUnlockDelayHours || 48) / 24) || 2} дн. после жеребьёвки угадывать нельзя — собирай улики!`
                      : `Попытка перезаряжается каждые ${Math.round((data.guessCooldownHours || 48) / 24) || 2} дн. — скоро откроется новая!`}
                  </p>
                )}

                {(data?.myGuesses.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {data!.myGuesses.map((g) => (
                      <span
                        key={g.id}
                        className="inline-flex items-center gap-1 rounded-full border border-rose-400/30 bg-rose-950/50 px-2.5 py-1 text-[10px] font-semibold text-rose-200 line-through"
                      >
                        <X className="h-3 w-3 text-festive-red no-underline" />
                        <span>{g.guessedName}</span>
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* === DETECTIVE MINI-GAMES (Soft Non-Spoiling Clues + Scratch-off Frost) === */}
          {data && (
            <DetectiveMiniGamesSection
              miniGames={data.miniGames ?? []}
              vibe={
                data.vibe ?? {
                  mySantaSubmitted: false,
                  mySantaAnswers: null,
                  santaVibeReady: false,
                  receiverGuesses: null,
                  revealedSantaVibe: null,
                  matchCount: null,
                }
              }
              onCompleteSoloGame={handleCompleteSoloGame}
              onScratchReward={handleScratchReward}
              onSubmitSantaVibe={handleSubmitSantaVibe}
              onSubmitVibeGuess={handleSubmitVibeGuess}
            />
          )}

          {/* === PERSONAL DETECTIVE SUSPECT BOARD (Cross-out, Suspect & Notes) === */}
          {data && (
            <DetectiveSuspectBoard
              suspects={data.suspects}
              marks={data.suspectMarks ?? []}
              failedGuessIds={triedSuspectIds}
              alibiMemberIds={alibiMemberIds}
              disabled={Boolean(data.hasSolved)}
              onUpdateMark={handleUpdateSuspectMark}
            />
          )}

          {/* Your Duty as Secret Santa: Submit Clues for Published SANTA_NOTE Rounds */}
          {santaNoteRounds.length > 0 && (
            <div className="glass-card rounded-3xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-festive-gold" />
                <div>
                  <h3 className="text-xs font-extrabold text-white">
                    {t('detective.santaTasksTitle', {
                      defaultValue: 'Оставь улики для своего получателя',
                    })}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {t('detective.santaTasksDesc', {
                      defaultValue:
                        'Твой ответ анонимно появится на детективном столе человека, которому ты даришь подарок.',
                    })}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {santaNoteRounds.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-white/10 bg-winter-950/60 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-festive-gold">
                        #{r.orderIndex} {r.title}
                      </span>
                      {r.mySubmittedClue && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>{t('detective.clueSent', { defaultValue: 'Отправлено' })}</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-300">{r.prompt}</p>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={clueDrafts[r.id] ?? ''}
                        onChange={(e) =>
                          setClueDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                        placeholder={t('detective.clueInputPlaceholder', {
                          defaultValue: 'Напиши загадочную подсказку...',
                        })}
                        className="flex-1 rounded-xl border border-white/15 bg-winter-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={
                          savingClueId === r.id || (clueDrafts[r.id] ?? '').trim().length < 2
                        }
                        onClick={() => void handleSubmitClue(r.id)}
                        className="inline-flex items-center justify-center rounded-xl bg-festive-gold px-3 py-2 text-xs font-bold text-winter-950 transition hover:brightness-105 disabled:opacity-45"
                      >
                        {savingClueId === r.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : savedClueId === r.id ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* === ORGANIZER GAME MASTER PANEL (ВЕДУЩИЙ ИГРЫ) === */}
      {isOrganizer && status !== 'REVEALED' && (
        <div className="rounded-3xl border border-[#b91c34]/50 bg-gradient-to-b from-[#43111c]/80 to-winter-950/90 p-4 space-y-4 shadow-xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Crown className="h-4 w-4 text-festive-gold" />
              <h3 className="text-sm font-extrabold text-white">
                {t('detective.hostPanelTitle', { defaultValue: 'Панель ведущего' })}
              </h3>
            </div>
            {data?.organizerStats && (
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold text-amber-200">
                {t('detective.hostSolvedStat', {
                  solved: data.organizerStats.solvedCount,
                  total: data.organizerStats.totalMembers,
                  defaultValue: `Разгадали: ${data.organizerStats.solvedCount}/${data.organizerStats.totalMembers}`,
                })}
              </span>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-slate-300">
            {t('detective.hostPanelDesc', {
              defaultValue:
                'Задавай темп расследования: открывай новые ветви улик и управляй количеством попыток на угадывание.',
            })}
          </p>

          {/* Guess Attempts Stepper + Cooldown Pacing */}
          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-winter-950/70 px-3.5 py-2.5">
              <span className="text-xs font-semibold text-slate-200">
                {t('detective.attemptsLimitLabel', { defaultValue: 'Лимит попыток угадать' })}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={updatingLimit || (data?.guessAttemptsLimit ?? 3) <= 1}
                  onClick={() => void handleChangeLimit(-1)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-winter-800 text-white disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-6 text-center text-sm font-extrabold text-festive-gold">
                  {data?.guessAttemptsLimit ?? 3}
                </span>
                <button
                  type="button"
                  disabled={updatingLimit || (data?.guessAttemptsLimit ?? 3) >= 10}
                  onClick={() => void handleChangeLimit(1)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-winter-800 text-white disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="rounded-2xl border border-white/10 bg-winter-950/70 px-3 py-2 text-[11px] text-slate-300 space-y-1">
                <span className="block font-semibold text-slate-200">Пауза после старта</span>
                <select
                  disabled={updatingLimit}
                  value={data?.guessUnlockDelayHours ?? 48}
                  onChange={(e) =>
                    void handleUpdateTiming({ guessUnlockDelayHours: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-white/15 bg-winter-900 px-2 py-1 text-xs font-bold text-festive-gold"
                >
                  <option value={0}>Сразу (0 ч)</option>
                  <option value={24}>1 день (24 ч)</option>
                  <option value={48}>2 дня (48 ч)</option>
                  <option value={72}>3 дня (72 ч)</option>
                </select>
              </label>

              <label className="rounded-2xl border border-white/10 bg-winter-950/70 px-3 py-2 text-[11px] text-slate-300 space-y-1">
                <span className="block font-semibold text-slate-200">Ресет попытки</span>
                <select
                  disabled={updatingLimit}
                  value={data?.guessCooldownHours ?? 48}
                  onChange={(e) =>
                    void handleUpdateTiming({ guessCooldownHours: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-white/15 bg-winter-900 px-2 py-1 text-xs font-bold text-festive-gold"
                >
                  <option value={0}>Без паузы</option>
                  <option value={24}>Раз в 1 день</option>
                  <option value={48}>Раз в 2 дня</option>
                  <option value={72}>Раз в 3 дня</option>
                </select>
              </label>
            </div>
          </div>

          {/* 1-Tap Quick Clue Presets */}
          {rounds.length < 6 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold text-slate-300">
                {t('detective.quickCluesLabel', { defaultValue: 'Быстро открыть улику:' })}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {presets.map((p, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={creatingRound}
                    onClick={() => void handleCreateRound(p.title, p.prompt, p.clueType)}
                    className="rounded-xl border border-festive-gold/30 bg-festive-gold/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-100 transition hover:bg-festive-gold/20 disabled:opacity-45"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Custom Clue Wave Form */}
          {rounds.length < 6 && (
            <form onSubmit={handleSubmitCustomRound} className="space-y-2 pt-1">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={t('detective.customTitlePlaceholder', { defaultValue: 'Название улики' })}
                  className="col-span-2 rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
                />
                <select
                  value={newClueType}
                  onChange={(e) => setNewClueType(e.target.value as DetectiveClueType)}
                  className="rounded-xl border border-white/15 bg-winter-950/80 px-2 py-2 text-[11px] text-white focus:border-festive-gold focus:outline-none"
                >
                  <option value="SANTA_NOTE">
                    {t('detective.typeSantaNote', { defaultValue: 'От Санты' })}
                  </option>
                  <option value="AUTO_INITIAL">
                    {t('detective.typeInitial', { defaultValue: '1-я буква' })}
                  </option>
                  <option value="AUTO_NAME_LENGTH">
                    {t('detective.typeLength', { defaultValue: 'Длина имени' })}
                  </option>
                  <option value="AUTO_JOIN_ORDER">
                    {t('detective.typeJoinOrder', { defaultValue: 'Порядок входа' })}
                  </option>
                </select>
              </div>
              <input
                type="text"
                required
                minLength={2}
                maxLength={300}
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                placeholder={t('detective.customPromptPlaceholder', {
                  defaultValue: 'Задание или описание для участников...',
                })}
                className="w-full rounded-xl border border-white/15 bg-winter-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
              />
              <button
                type="submit"
                disabled={creatingRound || !newTitle.trim() || !newPrompt.trim()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-festive-gold py-2 text-xs font-extrabold text-winter-950 transition hover:brightness-105 disabled:opacity-45"
              >
                {creatingRound ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                <span>{t('detective.addWaveBtn', { defaultValue: 'Опубликовать улику на стол' })}</span>
              </button>
            </form>
          )}

          {/* Published Rounds Management */}
          {rounds.length > 0 && (
            <div className="space-y-1.5">
              {rounds.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-winter-950/60 px-3 py-2 text-xs"
                >
                  <span className="truncate font-semibold text-slate-200">
                    #{r.orderIndex} {r.title}
                  </span>
                  <button
                    type="button"
                    disabled={deletingRoundId === r.id}
                    onClick={() => void handleDeleteRound(r.id)}
                    aria-label={t('wishlist.deleteItemConfirm')}
                    className="rounded-lg p-1 text-slate-400 hover:bg-festive-red/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Final Reveal Button (when DRAWN) */}
          {status === 'DRAWN' && (
            <button
              type="button"
              onClick={() => setConfirmRevealOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-festive-gold/50 bg-gradient-to-r from-festive-gold to-amber-400 py-3 text-xs font-extrabold text-winter-950 shadow-lg shadow-festive-gold/20 transition hover:brightness-105"
            >
              <Sparkles className="h-4 w-4" />
              <span>{t('reveal.openButton')}</span>
            </button>
          )}
        </div>
      )}

      {/* === FULL REVEAL CHAIN + THANK YOU WALL (when status === REVEALED) === */}
      {status === 'REVEALED' && (
        <RevealTab
          groupId={groupId}
          status={status}
          isOrganizer={isOrganizer}
          onRevealed={onRevealed}
        />
      )}

      {/* === INSPECT CLUE SHEET MODAL === */}
      <AnimatePresence>
        {inspectedRound && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onClick={() => setInspectedRound(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, rotate: -2 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              onClick={(e) => e.stopPropagation()}
              className="detective-paper relative w-full max-w-xs rounded-2xl p-5 text-slate-900"
            >
              <span
                aria-hidden="true"
                className="absolute left-1/2 -top-2.5 h-5 w-5 -translate-x-1/2 rounded-full border-2 border-red-900 bg-gradient-to-br from-red-400 to-red-700 shadow-lg"
              />
              <button
                type="button"
                onClick={() => setInspectedRound(null)}
                className="absolute right-3 top-3 rounded-full p-1 text-slate-500 hover:bg-black/10"
              >
                <X className="h-4 w-4" />
              </button>

              <p className="text-[11px] font-extrabold uppercase tracking-wider text-red-700">
                {t('detective.branchLabel', {
                  num: inspectedRound.orderIndex,
                  defaultValue: `Улика #${inspectedRound.orderIndex}`,
                })}
              </p>
              <h4 className="mt-1 text-base font-extrabold text-slate-900">
                {inspectedRound.title}
              </h4>
              <p className="mt-1 text-xs text-slate-600">{inspectedRound.prompt}</p>

              <div className="mt-4 rounded-xl border border-amber-900/20 bg-amber-50/90 p-3.5">
                {inspectedRound.receivedClue ? (
                  <p className="text-sm font-bold leading-relaxed text-slate-900">
                    «{inspectedRound.receivedClue.content}»
                  </p>
                ) : (
                  <p className="text-xs italic text-slate-600">
                    {t('detective.clueNotYetSent', {
                      defaultValue:
                        'Твой Тайный Санта ещё готовит эту подсказку. Как только он её напишет, она сразу появится здесь!',
                    })}
                  </p>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* === SUSPECT PICKER MODAL (GUESS WHO YOUR SANTA IS) === */}
      <AnimatePresence>
        {guessModalOpen && data && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center"
            onClick={() => {
              if (!guessingId) setGuessModalOpen(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-card w-full max-w-md rounded-3xl p-5 space-y-4 max-h-[82dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-white">
                    {t('detective.pickSuspectTitle', { defaultValue: 'Кто твой Тайный Санта?' })}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {t('detective.attemptsCounter', {
                      remaining: data.attemptsRemaining,
                      total: data.guessAttemptsLimit,
                      defaultValue: `Осталось попыток: ${data.attemptsRemaining} / ${data.guessAttemptsLimit}`,
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(guessingId)}
                  onClick={() => setGuessModalOpen(false)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {data.suspects.map((s) => {
                  const alreadyTried = triedSuspectIds.has(s.id);
                  const hasAlibi = alibiMemberIds.has(s.id);
                  const personalMark = suspectMarkById.get(s.id);
                  const isRuledOutByMe = personalMark?.status === 'RULED_OUT';
                  const isSuspectedByMe = personalMark?.status === 'SUSPECT';
                  const isSubmitting = guessingId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={
                        alreadyTried ||
                        hasAlibi ||
                        Boolean(guessingId) ||
                        data.attemptsRemaining <= 0
                      }
                      onClick={() => void handleGuessSuspect(s)}
                      className={`relative flex flex-col items-center gap-2 rounded-2xl border p-3.5 text-center transition ${
                        alreadyTried || hasAlibi
                          ? 'border-rose-500/25 bg-rose-950/30 opacity-50'
                          : isSuspectedByMe
                            ? 'border-festive-gold/75 bg-festive-gold/10 hover:border-festive-gold active:scale-[0.97]'
                            : isRuledOutByMe
                              ? 'border-white/10 bg-winter-950/50 opacity-60 hover:opacity-90 active:scale-[0.97]'
                              : 'border-white/15 bg-winter-900/75 hover:border-festive-gold/60 active:scale-[0.97]'
                      }`}
                    >
                      <Avatar avatarUrl={s.avatarUrl} name={s.displayName} size="md" />
                      <span
                        className={`max-w-full truncate text-xs font-bold ${
                          alreadyTried || hasAlibi || isRuledOutByMe
                            ? 'text-slate-400 line-through'
                            : 'text-white'
                        }`}
                      >
                        {s.displayName}
                      </span>
                      {hasAlibi ? (
                        <span className="rounded-md border border-sky-400/50 bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-sky-200">
                          {t('detective.stampAlibi', { defaultValue: 'АЛИБИ' })}
                        </span>
                      ) : alreadyTried ? (
                        <span className="rounded-md border border-festive-red/60 bg-festive-red/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-rose-200">
                          {t('detective.ruledOut', { defaultValue: 'НЕ ОН' })}
                        </span>
                      ) : isSuspectedByMe ? (
                        <span className="rounded-md border border-festive-gold/60 bg-festive-gold/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-festive-gold">
                          🎯 {t('detective.stampSuspect', { defaultValue: 'ПОДОЗРЕВАЮ' })}
                        </span>
                      ) : isRuledOutByMe ? (
                        <span className="rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-300">
                          {t('detective.stampRuledOut', { defaultValue: 'ВЫЧЕРКНУТ' })}
                        </span>
                      ) : null}
                      {isSubmitting && (
                        <Loader2 className="h-4 w-4 animate-spin text-festive-gold" />
                      )}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Final Reveal Confirmation Modal */}
      <ConfirmModal
        open={confirmRevealOpen}
        loading={triggeringReveal}
        title={t('reveal.confirmRevealTitle')}
        description={t('reveal.confirmRevealDesc')}
        confirmLabel={t('reveal.confirmRevealAction')}
        cancelLabel={t('profile.cancel')}
        onConfirm={handleTriggerFinalReveal}
        onCancel={() => {
          if (!triggeringReveal) setConfirmRevealOpen(false);
        }}
      />
    </div>
  );
}
