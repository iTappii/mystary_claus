import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ru from '../locales/ru.json';
import kk from '../locales/kk.json';
import en from '../locales/en.json';

export type SupportedLocale = 'ru' | 'kk' | 'en';

const SUPPORTED_LOCALES: readonly SupportedLocale[] = ['ru', 'kk', 'en'];

const DOCUMENT_TITLES: Record<SupportedLocale, string> = {
  ru: 'Mystery Claus — Тайный Санта',
  kk: 'Mystery Claus — Құпия Аяз Ата',
  en: 'Mystery Claus — Secret Santa',
};

function isSupportedLocale(value: string | null | undefined): value is SupportedLocale {
  return Boolean(value && (SUPPORTED_LOCALES as readonly string[]).includes(value));
}

function readSavedLocale(): SupportedLocale | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('mc_locale');
    return isSupportedLocale(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function hasSavedLocale(): boolean {
  return readSavedLocale() !== null;
}

function syncDocumentLocale(locale: SupportedLocale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.title = DOCUMENT_TITLES[locale];
}

const initialLang: SupportedLocale = readSavedLocale() ?? 'ru';

void i18n.use(initReactI18next).init({
  resources: {
    ru: { translation: ru },
    kk: { translation: kk },
    en: { translation: en },
  },
  lng: initialLang,
  fallbackLng: 'ru',
  interpolation: {
    escapeValue: false,
  },
});

syncDocumentLocale(initialLang);

export function setLocale(
  locale: SupportedLocale,
  options?: { persist?: boolean },
): void {
  const safeLocale: SupportedLocale = isSupportedLocale(locale) ? locale : 'ru';
  void i18n.changeLanguage(safeLocale);
  syncDocumentLocale(safeLocale);

  if (options?.persist !== false && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem('mc_locale', safeLocale);
    } catch {
      // Ignore storage write errors (e.g. private browsing restrictions)
    }
  }
}

export function getDateLocale(lang?: string): string {
  if (lang === 'kk') return 'kk-KZ';
  if (lang === 'en') return 'en-US';
  return 'ru-RU';
}

export default i18n;
