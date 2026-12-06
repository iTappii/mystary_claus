import type {
  DetectiveMiniGameType,
  SuspectBoardStatus,
  VibeChoice,
  VibeQuestionKey,
} from '@mystery-claus/shared/constants';

export interface MiniGameProgressDto {
  gameType: DetectiveMiniGameType;
  completed: boolean;
  isUnlocked: boolean;
  unlockAt: string | null;
  rewardText: string | null;
  alibiMemberId: string | null;
  scratched: boolean;
  completedAt: string | null;
}

export interface DetectiveVibeStateDto {
  mySantaSubmitted: boolean;
  mySantaAnswers: Record<VibeQuestionKey, VibeChoice> | null;
  santaVibeReady: boolean;
  receiverGuesses: Record<VibeQuestionKey, VibeChoice> | null;
  revealedSantaVibe: Record<VibeQuestionKey, VibeChoice> | null;
  matchCount: number | null;
}

export interface SantaChatQuotaDto {
  allowed: number;
  used: number;
  remaining: number;
}

export interface SuspectMarkDto {
  suspectMemberId: string;
  status: SuspectBoardStatus;
  note: string | null;
}

export interface SuspectItemDto {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface VibeQuestionMeta {
  key: VibeQuestionKey;
  emojiA: string;
  emojiB: string;
  labelKeyA: string;
  labelKeyB: string;
  defaultA: string;
  defaultB: string;
  promptKey: string;
  defaultPrompt: string;
}

export const VIBE_QUESTIONS: VibeQuestionMeta[] = [
  {
    key: 'drink',
    emojiA: '☕',
    emojiB: '🍵',
    labelKeyA: 'detective.vibeDrinkA',
    labelKeyB: 'detective.vibeDrinkB',
    defaultA: 'Кофе',
    defaultB: 'Чай',
    promptKey: 'detective.vibeDrinkPrompt',
    defaultPrompt: 'Утренний напиток',
  },
  {
    key: 'schedule',
    emojiA: '🦉',
    emojiB: '🌅',
    labelKeyA: 'detective.vibeScheduleA',
    labelKeyB: 'detective.vibeScheduleB',
    defaultA: 'Сова',
    defaultB: 'Жаворонок',
    promptKey: 'detective.vibeSchedulePrompt',
    defaultPrompt: 'Режим дня',
  },
  {
    key: 'pet',
    emojiA: '🐱',
    emojiB: '🐶',
    labelKeyA: 'detective.vibePetA',
    labelKeyB: 'detective.vibePetB',
    defaultA: 'Котики',
    defaultB: 'Собаки',
    promptKey: 'detective.vibePetPrompt',
    defaultPrompt: 'Кто ближе по духу?',
  },
  {
    key: 'season',
    emojiA: '❄️',
    emojiB: '☀️',
    labelKeyA: 'detective.vibeSeasonA',
    labelKeyB: 'detective.vibeSeasonB',
    defaultA: 'Зима',
    defaultB: 'Лето',
    promptKey: 'detective.vibeSeasonPrompt',
    defaultPrompt: 'Любимое время года',
  },
  {
    key: 'taste',
    emojiA: '🍫',
    emojiB: '🌶️',
    labelKeyA: 'detective.vibeTasteA',
    labelKeyB: 'detective.vibeTasteB',
    defaultA: 'Сладкое',
    defaultB: 'Солёное / острое',
    promptKey: 'detective.vibeTastePrompt',
    defaultPrompt: 'Вкусовой вайб',
  },
];
