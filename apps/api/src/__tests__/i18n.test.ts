import { describe, expect, it } from 'vitest';
import type { DeliveryStatus } from '@mystery-claus/shared';
import {
  type BackendLocale,
  type BackendTranslationKey,
  getDeliveryStatusLabel,
  localeFromTelegramCode,
  normalizeLocale,
  tBackend,
} from '../lib/i18n.js';
import { escapeHtml } from '../modules/notifications/notifications.service.js';

const ALL_LOCALES: readonly BackendLocale[] = ['ru', 'kk', 'en'];

const ALL_DELIVERY_STATUSES: readonly DeliveryStatus[] = [
  'NONE',
  'PREPARING',
  'SHIPPED',
  'READY_FOR_PICKUP',
  'DELIVERED',
];

const TEMPLATE_TEST_PARAMS: Record<BackendTranslationKey, Record<string, string | number>> = {
  'notif.drawCompleted.title': { groupTitle: 'Office Santa' },
  'notif.drawCompleted.body': {},
  'notif.drawFailedNotEnough.title': { groupTitle: 'Office Santa' },
  'notif.drawFailedNotEnough.body': {},
  'notif.drawFailedImpossible.title': { groupTitle: 'Office Santa' },
  'notif.drawFailedImpossible.body': {},
  'notif.drawFailedMutual.title': { groupTitle: 'Office Santa' },
  'notif.drawFailedMutual.body': {},
  'notif.chatFromSanta.title': {},
  'notif.chatFromSanta.body': { groupTitle: 'Office Santa', preview: 'Привет!' },
  'notif.chatFromRecipient.title': {},
  'notif.chatFromRecipient.body': { groupTitle: 'Office Santa', preview: 'Спасибо!' },
  'notif.giftBought.title': {},
  'notif.giftBought.body': { groupTitle: 'Office Santa' },
  'notif.deliveryUpdated.title': { groupTitle: 'Office Santa' },
  'notif.deliveryUpdated.body': {
    statusText: 'Shipped',
    trackingSuffix: ' Code: KZ-999',
  },
  'notif.deliveryUpdated.trackingSuffix': { trackingCode: 'KZ-999' },
  'notif.giftReceived.title': {},
  'notif.giftReceived.body': { groupTitle: 'Office Santa' },
  'notif.reminder3d.title': { groupTitle: 'Office Santa' },
  'notif.reminder3d.body': {},
  'notif.reminder1d.title': { groupTitle: 'Office Santa' },
  'notif.reminder1d.body': {},
  'notif.eventDay.title': { groupTitle: 'Office Santa' },
  'notif.eventDay.body': {},
  'notif.eventOverdue.title': { groupTitle: 'Office Santa' },
  'notif.eventOverdue.body': {},
  'notif.revealAvailable.title': { groupTitle: 'Office Santa' },
  'notif.revealAvailable.body': {},
  'notif.thankYouReceived.title': {},
  'notif.thankYouReceived.body': { groupTitle: 'Office Santa', preview: 'Лучший подарок!' },
  'notif.detectiveRoundAdded.title': { groupTitle: 'Office Santa' },
  'notif.detectiveRoundAdded.body': { roundTitle: 'Улика #1' },
  'notif.detectiveClueSubmitted.title': {},
  'notif.detectiveClueSubmitted.body': { groupTitle: 'Office Santa' },
  'notif.dropoutReassigned.title': { groupTitle: 'Office Santa' },
  'notif.dropoutReassigned.body': {},
  'delivery.status.NONE': {},
  'delivery.status.PREPARING': {},
  'delivery.status.SHIPPED': {},
  'delivery.status.READY_FOR_PICKUP': {},
  'delivery.status.DELIVERED': {},
  'chat.secretSantaName': {},
  'user.deletedName': {},
  'app.openButton': {},
  'email.openButton': {},
  'bot.privateChatOnly': {},
  'bot.invalidToken': {},
  'bot.authConfirmed': { name: 'Алия' },
  'bot.linkConfirmed': {},
  'bot.alreadyLinked': {},
  'bot.welcome': {},
};

describe('Backend i18n utilities', () => {
  describe('normalizeLocale', () => {
    it('normalizes supported locales including mixed case, whitespace, and region suffixes', () => {
      expect(normalizeLocale('ru')).toBe('ru');
      expect(normalizeLocale('kk')).toBe('kk');
      expect(normalizeLocale('en')).toBe('en');
      expect(normalizeLocale('EN-US')).toBe('en');
      expect(normalizeLocale('kk_KZ')).toBe('kk');
      expect(normalizeLocale('  Ru-RU  ')).toBe('ru');
    });

    it('falls back to ru for unsupported, empty, null, or undefined locales', () => {
      expect(normalizeLocale('uk')).toBe('ru');
      expect(normalizeLocale('de')).toBe('ru');
      expect(normalizeLocale('fr-FR')).toBe('ru');
      expect(normalizeLocale('')).toBe('ru');
      expect(normalizeLocale(null)).toBe('ru');
      expect(normalizeLocale(undefined)).toBe('ru');
    });
  });

  describe('localeFromTelegramCode', () => {
    it('maps Telegram language_code values accurately', () => {
      expect(localeFromTelegramCode('ru')).toBe('ru');
      expect(localeFromTelegramCode('kk')).toBe('kk');
      expect(localeFromTelegramCode('kk-KZ')).toBe('kk');
      expect(localeFromTelegramCode('kk_KZ')).toBe('kk');
      expect(localeFromTelegramCode('en')).toBe('en');
      expect(localeFromTelegramCode('en-US')).toBe('en');
      expect(localeFromTelegramCode('en_GB')).toBe('en');
      expect(localeFromTelegramCode('uk')).toBe('ru');
      expect(localeFromTelegramCode(undefined)).toBe('ru');
      expect(localeFromTelegramCode(null)).toBe('ru');
      expect(localeFromTelegramCode('')).toBe('ru');
    });
  });

  describe('tBackend notification & message templates', () => {
    const allKeys = Object.keys(TEMPLATE_TEST_PARAMS) as BackendTranslationKey[];

    it('renders every template key across ru, kk, and en with interpolated params and zero unresolved placeholders', () => {
      for (const key of allKeys) {
        const params = TEMPLATE_TEST_PARAMS[key];
        const paramEntries = Object.entries(params);

        for (const locale of ALL_LOCALES) {
          const rendered = tBackend(locale, key, paramEntries.length > 0 ? params : undefined);
          expect(rendered.trim().length, `${locale}:${key} should be non-empty`).toBeGreaterThan(0);
          expect(rendered, `${locale}:${key} must not have unresolved {{...}}`).not.toMatch(
            /\{\{[^}]+\}\}/,
          );
          expect(rendered, `${locale}:${key} must not have unresolved {...}`).not.toMatch(
            /\{[a-zA-Z0-9_]+\}/,
          );

          for (const [, expectedVal] of paramEntries) {
            expect(rendered, `${locale}:${key} must interpolate param "${expectedVal}"`).toContain(
              String(expectedVal),
            );
          }
        }
      }
    });

    it('produces distinct localized strings for ru, kk, and en', () => {
      expect(tBackend('ru', 'chat.secretSantaName')).toBe('Тайный Санта');
      expect(tBackend('kk', 'chat.secretSantaName')).toBe('Құпия Аяз Ата');
      expect(tBackend('en', 'chat.secretSantaName')).toBe('Secret Santa');

      const drawRu = tBackend('ru', 'notif.drawCompleted.title', { groupTitle: 'Team' });
      const drawKk = tBackend('kk', 'notif.drawCompleted.title', { groupTitle: 'Team' });
      const drawEn = tBackend('en', 'notif.drawCompleted.title', { groupTitle: 'Team' });
      expect(new Set([drawRu, drawKk, drawEn]).size).toBe(3);
    });

    it('falls back to ru when given an unsupported locale', () => {
      expect(tBackend('uk', 'chat.secretSantaName')).toBe('Тайный Санта');
      expect(tBackend(undefined, 'app.openButton')).toBe(tBackend('ru', 'app.openButton'));
    });
  });

  describe('getDeliveryStatusLabel', () => {
    it('returns non-empty localized labels for all 5 DeliveryStatus values across ru/kk/en', () => {
      for (const locale of ALL_LOCALES) {
        const seenLabels = new Set<string>();
        for (const status of ALL_DELIVERY_STATUSES) {
          const label = getDeliveryStatusLabel(locale, status);
          expect(label.trim().length, `${locale}:${status} must be non-empty`).toBeGreaterThan(0);
          expect(label).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
          seenLabels.add(label);
        }
        expect(seenLabels.size, `${locale} should have 5 distinct status labels`).toBe(5);
      }
    });

    it('falls back to NONE status label for unknown delivery status values', () => {
      for (const locale of ALL_LOCALES) {
        expect(getDeliveryStatusLabel(locale, 'UNKNOWN_STATUS')).toBe(
          getDeliveryStatusLabel(locale, 'NONE'),
        );
      }
    });
  });

  describe('escapeHtml', () => {
    it('escapes &, <, >, ", and \' characters', () => {
      expect(escapeHtml('&')).toBe('&amp;');
      expect(escapeHtml('<')).toBe('&lt;');
      expect(escapeHtml('>')).toBe('&gt;');
      expect(escapeHtml('"')).toBe('&quot;');
      expect(escapeHtml("'")).toBe('&#39;');
    });

    it('neutralizes combined HTML/XSS payloads while preserving safe text', () => {
      const payload = `<script>alert("xss" & 'injection')</script>`;
      expect(escapeHtml(payload)).toBe(
        '&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;injection&#39;)&lt;/script&gt;',
      );
      expect(escapeHtml('С Новым Годом 2026!')).toBe('С Новым Годом 2026!');
    });
  });
});
