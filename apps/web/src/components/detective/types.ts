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
    emojiA: '🗓️',
    emojiB: '🔥',
    labelKeyA: 'detective.vibeDrinkA',
    labelKeyB: 'detective.vibeDrinkB',
    defaultA: 'За неделю заранее',
    defaultB: 'В последний день в панике',
    promptKey: 'detective.vibeDrinkPrompt',
    defaultPrompt: 'Выбор подарка',
  },
  {
    key: 'schedule',
    emojiA: '🎉',
    emojiB: '🍊',
    labelKeyA: 'detective.vibeScheduleA',
    labelKeyB: 'detective.vibeScheduleB',
    defaultA: 'Шумная тусовка до утра',
    defaultB: 'Уютно дома с мандаринами',
    promptKey: 'detective.vibeSchedulePrompt',
    defaultPrompt: 'Новогодняя ночь',
  },
  {
    key: 'pet',
    emojiA: '🎙️',
    emojiB: '⚡',
    labelKeyA: 'detective.vibePetA',
    labelKeyB: 'detective.vibePetB',
    defaultA: 'Голосовые и стикеры',
    defaultB: 'Коротко и по делу',
    promptKey: 'detective.vibePetPrompt',
    defaultPrompt: 'В переписке',
  },
  {
    key: 'season',
    emojiA: '⏱️',
    emojiB: '😎',
    labelKeyA: 'detective.vibeSeasonA',
    labelKeyB: 'detective.vibeSeasonB',
    defaultA: 'Всегда заранее',
    defaultB: 'Опаздываю красиво',
    promptKey: 'detective.vibeSeasonPrompt',
    defaultPrompt: 'Пунктуальность',
  },
  {
    key: 'taste',
    emojiA: '🎿',
    emojiB: '🥗',
    labelKeyA: 'detective.vibeTasteA',
    labelKeyB: 'detective.vibeTasteB',
    defaultA: 'Бодро на прогулку',
    defaultB: 'Доедаю оливье в пижаме',
    promptKey: 'detective.vibeTastePrompt',
    defaultPrompt: 'Утро 1 января',
  },
];
