/// <reference path="../../../api/node_modules/vitest/globals.d.ts" />
import {
  CURRENCY_SYMBOLS,
  DELIVERY_PROVIDERS,
  DELIVERY_PROVIDER_LABELS,
  PRESET_AVATARS,
  formatMoney,
  isSafeAvatarUrl,
  localizeDeliveryProvider,
  type Currency,
  type Locale,
} from '@mystery-claus/shared';

describe('formatMoney', () => {
  const currencies: Currency[] = ['KZT', 'RUB', 'USD'];
  const locales: { locale: Locale; intl: string }[] = [
    { locale: 'ru', intl: 'ru-RU' },
    { locale: 'kk', intl: 'kk-KZ' },
    { locale: 'en', intl: 'en-US' },
  ];

  it('formats amounts with the right currency symbol across KZT, RUB, USD and ru, kk, en', () => {
    for (const currency of currencies) {
      for (const { locale, intl } of locales) {
        const expectedNumber = new Intl.NumberFormat(intl).format(15000);
        expect(formatMoney(15000, currency, locale)).toBe(
          `${expectedNumber} ${CURRENCY_SYMBOLS[currency]}`,
        );
      }
    }
  });

  it('formats zero and falls back to ru-RU for unknown locales', () => {
    expect(formatMoney(0, 'KZT', 'en')).toBe('0 ₸');
    const fallbackExpected = `${new Intl.NumberFormat('ru-RU').format(2500)} ₽`;
    expect(formatMoney(2500, 'RUB', 'fr')).toBe(fallbackExpected);
  });
});

describe('localizeDeliveryProvider', () => {
  it('localizes every provider in DELIVERY_PROVIDERS across ru, kk, and en', () => {
    const locales: Locale[] = ['ru', 'kk', 'en'];
    for (const provider of DELIVERY_PROVIDERS) {
      for (const locale of locales) {
        const localized = localizeDeliveryProvider(provider, locale);
        expect(localized).toBe(DELIVERY_PROVIDER_LABELS[provider][locale]);
        expect(localized.trim().length).toBeGreaterThan(0);
      }
    }

    expect(localizeDeliveryProvider('СДЭК', 'en')).toBe('CDEK');
    expect(localizeDeliveryProvider('Казпочта', 'kk')).toBe('Қазпошта');
    expect(localizeDeliveryProvider('Казпочта', 'en')).toBe('Kazpost');
    expect(localizeDeliveryProvider('Другое', 'kk')).toBe('Басқа');
    expect(localizeDeliveryProvider('Другое', 'en')).toBe('Other');
  });

  it('handles unknown providers, nullish values, and unknown locales gracefully', () => {
    expect(localizeDeliveryProvider('DHL Express', 'en')).toBe('DHL Express');
    expect(localizeDeliveryProvider('Другое', 'de')).toBe('Другое');
    expect(localizeDeliveryProvider(null, 'ru')).toBe('');
    expect(localizeDeliveryProvider(undefined, 'en')).toBe('');
    expect(localizeDeliveryProvider('', 'kk')).toBe('');
  });
});

describe('isSafeAvatarUrl', () => {
  it('accepts all preset emojis, local /uploads/ paths, and http(s) URLs', () => {
    for (const preset of PRESET_AVATARS) {
      expect(isSafeAvatarUrl(preset), `preset ${preset} should be valid`).toBe(true);
    }

    expect(isSafeAvatarUrl('/uploads/avatars/a.png')).toBe(true);
    expect(isSafeAvatarUrl('/uploads/gifts/photo-123.webp')).toBe(true);
    expect(isSafeAvatarUrl('https://cdn.example.com/avatars/user.png')).toBe(true);
    expect(isSafeAvatarUrl('http://example.com/avatar.jpg')).toBe(true);
    expect(isSafeAvatarUrl('a'.repeat(16))).toBe(true);
  });

  it('rejects dangerous protocols, path traversal, protocol-relative URLs, HTML, and overly long strings', () => {
    expect(isSafeAvatarUrl('')).toBe(false);
    expect(isSafeAvatarUrl('   ')).toBe(false);
    expect(isSafeAvatarUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAvatarUrl('JAVASCRIPT:alert(1)')).toBe(false);
    expect(isSafeAvatarUrl('data:image/svg+xml,<svg/>')).toBe(false);
    expect(isSafeAvatarUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeAvatarUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeAvatarUrl('/uploads/../etc/passwd')).toBe(false);
    expect(isSafeAvatarUrl('/uploads/avatars\\evil.png')).toBe(false);
    expect(isSafeAvatarUrl('//evil.com/avatar.png')).toBe(false);
    expect(isSafeAvatarUrl('<script>')).toBe(false);
    expect(isSafeAvatarUrl('a>b')).toBe(false);
    expect(isSafeAvatarUrl('a'.repeat(17))).toBe(false);
  });
});
