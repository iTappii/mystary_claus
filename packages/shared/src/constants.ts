export type Currency = 'KZT' | 'RUB' | 'USD';
export type GroupStatus = 'OPEN' | 'DRAWN' | 'REVEALED';
export type DeliveryStatus =
  | 'NONE'
  | 'PREPARING'
  | 'SHIPPED'
  | 'READY_FOR_PICKUP'
  | 'DELIVERED';
export type SenderRole = 'GIVER' | 'RECEIVER';
export type Locale = 'ru' | 'kk' | 'en';
export type ChatChannel = 'recipient' | 'santa';
export type DetectiveClueType =
  | 'SANTA_NOTE'
  | 'AUTO_INITIAL'
  | 'AUTO_NAME_LENGTH'
  | 'AUTO_JOIN_ORDER';

export type DetectiveMiniGameType = 'MEMORY' | 'SAFE_LOCK' | 'VIBE_QUIZ';
export type SuspectBoardStatus = 'NEUTRAL' | 'SUSPECT' | 'RULED_OUT';
export type VibeQuestionKey = 'drink' | 'schedule' | 'pet' | 'season' | 'taste';
export type VibeChoice = 'A' | 'B';

export const VIBE_QUESTION_KEYS: readonly VibeQuestionKey[] = [
  'drink',
  'schedule',
  'pet',
  'season',
  'taste',
] as const;

export const CURRENCY_SYMBOLS: Record<Currency, string> = {
  KZT: '₸',
  RUB: '₽',
  USD: '$',
};

const INTL_LOCALE_MAP: Record<Locale, string> = {
  ru: 'ru-RU',
  kk: 'kk-KZ',
  en: 'en-US',
};

export function formatMoney(
  amount: number,
  currency: Currency,
  locale: Locale | string = 'ru',
): string {
  const intlLocale = INTL_LOCALE_MAP[locale as Locale] ?? 'ru-RU';
  const formatted = new Intl.NumberFormat(intlLocale).format(amount);
  return `${formatted} ${CURRENCY_SYMBOLS[currency]}`;
}

export const PRESET_AVATARS = [
  '🎅',
  '🤶',
  '🦌',
  '⛄',
  '🎄',
  '🎁',
  '❄️',
  '🦊',
  '🐻‍❄️',
  '🦉',
  '🐧',
  '✨',
] as const;

export const DELIVERY_PROVIDERS = [
  'Kaspi Postomat',
  'Wildberries',
  'Ozon',
  'СДЭК',
  'Казпочта',
  'Другое',
] as const;

export type DeliveryProviderValue = (typeof DELIVERY_PROVIDERS)[number];

export const DELIVERY_PROVIDER_LABELS: Record<
  DeliveryProviderValue,
  Record<Locale, string>
> = {
  'Kaspi Postomat': {
    ru: 'Kaspi Postomat',
    kk: 'Kaspi Postomat',
    en: 'Kaspi Postomat',
  },
  Wildberries: {
    ru: 'Wildberries',
    kk: 'Wildberries',
    en: 'Wildberries',
  },
  Ozon: {
    ru: 'Ozon',
    kk: 'Ozon',
    en: 'Ozon',
  },
  СДЭК: {
    ru: 'СДЭК',
    kk: 'СДЭК (CDEK)',
    en: 'CDEK',
  },
  Казпочта: {
    ru: 'Казпочта',
    kk: 'Қазпошта',
    en: 'Kazpost',
  },
  Другое: {
    ru: 'Другое',
    kk: 'Басқа',
    en: 'Other',
  },
};

export function localizeDeliveryProvider(
  provider: string | null | undefined,
  locale: Locale | string = 'ru',
): string {
  if (!provider) return '';
  const loc = (locale === 'kk' || locale === 'en' ? locale : 'ru') as Locale;
  const entry = DELIVERY_PROVIDER_LABELS[provider as DeliveryProviderValue];
  return entry ? entry[loc] : provider;
}

/**
 * Validates that an avatarUrl is either:
 * - A short emoji/preset string (<= 16 chars, no protocol or path chars), OR
 * - A local `/uploads/` path without traversal, OR
 * - A safe `http:` or `https:` URL.
 */
export function isSafeAvatarUrl(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/uploads/')) {
    return !trimmed.includes('..') && !trimmed.includes('\\');
  }
  if (trimmed.includes(':')) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }
  if (trimmed.startsWith('//') || trimmed.includes('<') || trimmed.includes('>')) {
    return false;
  }
  return trimmed.length <= 16;
}
