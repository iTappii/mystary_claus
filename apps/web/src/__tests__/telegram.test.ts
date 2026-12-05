/// <reference path="../../../api/node_modules/vitest/globals.d.ts" />

interface MockWebApp {
  initData: string;
  initDataUnsafe: {
    start_param?: string;
    user?: {
      language_code?: string;
    };
  };
  openTelegramLink: ReturnType<typeof vi.fn>;
  openLink: ReturnType<typeof vi.fn>;
  HapticFeedback: {
    impactOccurred: ReturnType<typeof vi.fn>;
    notificationOccurred: ReturnType<typeof vi.fn>;
    selectionChanged: ReturnType<typeof vi.fn>;
  };
}

const mockWebApp = vi.hoisted((): MockWebApp => ({
  initData: '',
  initDataUnsafe: {},
  openTelegramLink: vi.fn(),
  openLink: vi.fn(),
  HapticFeedback: {
    impactOccurred: vi.fn(),
    notificationOccurred: vi.fn(),
    selectionChanged: vi.fn(),
  },
}));

vi.mock('@twa-dev/sdk', () => ({
  default: mockWebApp,
}));

import {
  getTelegramLanguage,
  getTelegramStartParam,
  isTelegramWebApp,
  openExternalLink,
  openTelegramLink,
  triggerHaptic,
} from '../lib/telegram';

function resetMockWebApp(): void {
  mockWebApp.initData = '';
  mockWebApp.initDataUnsafe = {};
  mockWebApp.openTelegramLink.mockReset();
  mockWebApp.openLink.mockReset();
  mockWebApp.HapticFeedback.impactOccurred.mockReset();
  mockWebApp.HapticFeedback.notificationOccurred.mockReset();
  mockWebApp.HapticFeedback.selectionChanged.mockReset();
}

describe('telegram utilities', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    resetMockWebApp();
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
    vi.restoreAllMocks();
  });

  it('detects Telegram WebApp status via initData', () => {
    expect(isTelegramWebApp()).toBe(false);

    mockWebApp.initData = 'query_id=AAHdF6IQ&user=%7B%7D';
    expect(isTelegramWebApp()).toBe(true);
  });

  it('extracts and normalizes Telegram language codes', () => {
    mockWebApp.initDataUnsafe = { user: { language_code: 'kk' } };
    expect(getTelegramLanguage()).toBeNull();

    mockWebApp.initData = 'auth_date=1700000000';
    expect(getTelegramLanguage()).toBe('kk');

    mockWebApp.initDataUnsafe = { user: { language_code: 'kz-KZ' } };
    expect(getTelegramLanguage()).toBe('kk');

    mockWebApp.initDataUnsafe = { user: { language_code: 'en-US' } };
    expect(getTelegramLanguage()).toBe('en');

    mockWebApp.initDataUnsafe = { user: { language_code: 'ru-RU' } };
    expect(getTelegramLanguage()).toBe('ru');

    mockWebApp.initDataUnsafe = { user: { language_code: 'de' } };
    expect(getTelegramLanguage()).toBeNull();

    mockWebApp.initDataUnsafe = {};
    expect(getTelegramLanguage()).toBeNull();
  });

  it('extracts and trims Telegram start_param safely', () => {
    mockWebApp.initDataUnsafe = { start_param: 'MC-7X4K9' };
    expect(getTelegramStartParam()).toBeNull();

    mockWebApp.initData = 'auth_date=1700000000';
    expect(getTelegramStartParam()).toBe('MC-7X4K9');

    mockWebApp.initDataUnsafe = { start_param: '  join_MC-999  ' };
    expect(getTelegramStartParam()).toBe('join_MC-999');

    mockWebApp.initDataUnsafe = { start_param: '   ' };
    expect(getTelegramStartParam()).toBeNull();
  });

  it('safely handles openTelegramLink, openExternalLink, and triggerHaptic in Node without window', () => {
    Reflect.deleteProperty(globalThis, 'window');

    expect(() => openTelegramLink('https://t.me/mystery_claus_bot')).not.toThrow();
    expect(() => openExternalLink('https://kaspi.kz')).not.toThrow();
    expect(() => triggerHaptic('light')).not.toThrow();

    expect(mockWebApp.openTelegramLink).not.toHaveBeenCalled();
    expect(mockWebApp.openLink).not.toHaveBeenCalled();
    expect(mockWebApp.HapticFeedback.impactOccurred).not.toHaveBeenCalled();
  });

  it('falls back to window.open and window.location.href outside Telegram', () => {
    const openMock = vi.fn().mockReturnValue({});
    const location = { href: '' };
    Object.defineProperty(globalThis, 'window', {
      value: { open: openMock, location },
      configurable: true,
      writable: true,
    });

    openTelegramLink('https://t.me/mystery_claus_bot?start=abc');
    expect(openMock).toHaveBeenCalledWith(
      'https://t.me/mystery_claus_bot?start=abc',
      '_blank',
      'noopener,noreferrer',
    );
    expect(location.href).toBe('');

    openMock.mockReturnValueOnce(null);
    openExternalLink('https://example.com/gift');
    expect(location.href).toBe('https://example.com/gift');
  });

  it('uses Telegram WebApp link methods when inside Telegram and falls back if they throw', () => {
    mockWebApp.initData = 'auth_date=1700000000';

    openTelegramLink('https://t.me/mystery_claus_bot');
    expect(mockWebApp.openTelegramLink).toHaveBeenCalledWith('https://t.me/mystery_claus_bot');

    openExternalLink('https://kaspi.kz/shop');
    expect(mockWebApp.openLink).toHaveBeenCalledWith('https://kaspi.kz/shop');

    const openMock = vi.fn().mockReturnValue({});
    Object.defineProperty(globalThis, 'window', {
      value: { open: openMock, location: { href: '' } },
      configurable: true,
      writable: true,
    });
    mockWebApp.openLink.mockImplementationOnce(() => {
      throw new Error('unsupported');
    });

    openExternalLink('https://ozon.ru/item');
    expect(openMock).toHaveBeenCalledWith(
      'https://ozon.ru/item',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('dispatches all HapticFeedback types inside Telegram', () => {
    mockWebApp.initData = 'auth_date=1700000000';

    triggerHaptic();
    expect(mockWebApp.HapticFeedback.impactOccurred).toHaveBeenCalledWith('light');

    triggerHaptic('medium');
    triggerHaptic('heavy');
    expect(mockWebApp.HapticFeedback.impactOccurred).toHaveBeenCalledWith('medium');
    expect(mockWebApp.HapticFeedback.impactOccurred).toHaveBeenCalledWith('heavy');

    triggerHaptic('success');
    triggerHaptic('warning');
    triggerHaptic('error');
    expect(mockWebApp.HapticFeedback.notificationOccurred).toHaveBeenCalledWith('success');
    expect(mockWebApp.HapticFeedback.notificationOccurred).toHaveBeenCalledWith('warning');
    expect(mockWebApp.HapticFeedback.notificationOccurred).toHaveBeenCalledWith('error');

    triggerHaptic('selection');
    expect(mockWebApp.HapticFeedback.selectionChanged).toHaveBeenCalledTimes(1);
  });
});
