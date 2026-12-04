import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ru from '../locales/ru.json';
import kk from '../locales/kk.json';
import en from '../locales/en.json';

const savedLang =
  typeof window !== 'undefined' ? window.localStorage.getItem('mc_locale') : null;

void i18n.use(initReactI18next).init({
  resources: {
    ru: { translation: ru },
    kk: { translation: kk },
    en: { translation: en },
  },
  lng: savedLang && ['ru', 'kk', 'en'].includes(savedLang) ? savedLang : 'ru',
  fallbackLng: 'ru',
  interpolation: {
    escapeValue: false,
  },
});

export function setLocale(locale: 'ru' | 'kk' | 'en'): void {
  void i18n.changeLanguage(locale);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem('mc_locale', locale);
  }
}

export function getDateLocale(lang?: string): string {
  if (lang === 'kk') return 'kk-KZ';
  if (lang === 'en') return 'en-US';
  return 'ru-RU';
}

export default i18n;
