import WebApp from '@twa-dev/sdk';

let telegramInitialized = false;

export type HapticType =
  | 'light'
  | 'medium'
  | 'heavy'
  | 'success'
  | 'warning'
  | 'error'
  | 'selection';

export function isTelegramWebApp(): boolean {
  try {
    return Boolean(WebApp?.initData && WebApp.initData.length > 0);
  } catch {
    return false;
  }
}

export const isTelegramMiniApp = isTelegramWebApp;

function applyTelegramCssVars(): void {
  if (typeof document === 'undefined') return;
  try {
    const root = document.documentElement;
    const stableHeight = WebApp.viewportStableHeight;
    if (typeof stableHeight === 'number' && Number.isFinite(stableHeight) && stableHeight > 0) {
      root.style.setProperty('--tg-viewport-stable-height', `${stableHeight}px`);
    }

    const safeTop =
      (WebApp.safeAreaInset?.top ?? 0) + (WebApp.contentSafeAreaInset?.top ?? 0);
    const safeBottom =
      (WebApp.safeAreaInset?.bottom ?? 0) + (WebApp.contentSafeAreaInset?.bottom ?? 0);

    root.style.setProperty('--tg-safe-top', `${Math.max(0, safeTop)}px`);
    root.style.setProperty('--tg-safe-bottom', `${Math.max(0, safeBottom)}px`);
  } catch {
    // Ignore on unsupported Telegram WebApp versions
  }
}

export function initTelegramWebApp(): void {
  try {
    if (!isTelegramWebApp()) return;

    WebApp.ready();
    WebApp.expand();

    try {
      WebApp.setHeaderColor('#0B1622');
    } catch {
      // Unsupported in older Telegram versions
    }

    try {
      WebApp.setBackgroundColor('#0B1622');
    } catch {
      // Unsupported in older Telegram versions
    }

    try {
      if (typeof WebApp.setBottomBarColor === 'function') {
        WebApp.setBottomBarColor('#0B1622');
      }
    } catch {
      // Unsupported in older Telegram versions
    }

    try {
      if (typeof WebApp.disableVerticalSwipes === 'function') {
        WebApp.disableVerticalSwipes();
      }
    } catch {
      // Unsupported in older Telegram versions
    }

    applyTelegramCssVars();

    if (!telegramInitialized) {
      telegramInitialized = true;
      try {
        WebApp.onEvent('viewportChanged', applyTelegramCssVars);
      } catch {
        // Ignore if event subscription is unavailable
      }
      try {
        WebApp.onEvent('safeAreaChanged', applyTelegramCssVars);
        WebApp.onEvent('contentSafeAreaChanged', applyTelegramCssVars);
      } catch {
        // Ignore on older clients
      }
    }
  } catch {
    // Running in regular browser outside Telegram
  }
}

export const initTelegramMiniApp = initTelegramWebApp;

export function getTelegramInitData(): string | null {
  try {
    return WebApp?.initData || null;
  } catch {
    return null;
  }
}

export function getTelegramStartParam(): string | null {
  try {
    if (!isTelegramWebApp()) return null;
    const param = WebApp.initDataUnsafe?.start_param;
    return typeof param === 'string' && param.trim().length > 0 ? param.trim() : null;
  } catch {
    return null;
  }
}

export function getTelegramLanguage(): 'ru' | 'kk' | 'en' | null {
  try {
    if (!isTelegramWebApp()) return null;
    const raw = WebApp.initDataUnsafe?.user?.language_code?.toLowerCase();
    if (!raw) return null;
    if (raw.startsWith('kk') || raw.startsWith('kz')) return 'kk';
    if (raw.startsWith('en')) return 'en';
    if (raw.startsWith('ru')) return 'ru';
    return null;
  } catch {
    return null;
  }
}

export function setTelegramBackButton(
  visible: boolean,
  onClick?: () => void,
): () => void {
  try {
    if (!isTelegramWebApp() || !WebApp.BackButton) {
      return () => {};
    }

    if (visible && onClick) {
      WebApp.BackButton.onClick(onClick);
      WebApp.BackButton.show();
      return () => {
        try {
          WebApp.BackButton.offClick(onClick);
          WebApp.BackButton.hide();
        } catch {
          // Ignore cleanup errors
        }
      };
    }

    WebApp.BackButton.hide();
    return () => {};
  } catch {
    return () => {};
  }
}

function openUrlInBrowser(url: string): void {
  if (typeof window === 'undefined') return;
  const popup = window.open(url, '_blank', 'noopener,noreferrer');
  if (!popup) {
    window.location.href = url;
  }
}

export function openTelegramLink(url: string): void {
  try {
    if (isTelegramWebApp() && typeof WebApp.openTelegramLink === 'function') {
      WebApp.openTelegramLink(url);
      return;
    }
  } catch {
    // Fall back to standard browser navigation
  }
  openUrlInBrowser(url);
}

export function openExternalLink(url: string): void {
  try {
    if (isTelegramWebApp() && typeof WebApp.openLink === 'function') {
      WebApp.openLink(url);
      return;
    }
  } catch {
    // Fall back to standard browser navigation
  }
  openUrlInBrowser(url);
}

export function triggerHaptic(type: HapticType = 'light'): void {
  try {
    if (!isTelegramWebApp() || !WebApp.HapticFeedback) return;
    if (type === 'success' || type === 'warning' || type === 'error') {
      WebApp.HapticFeedback.notificationOccurred(type);
    } else if (type === 'selection') {
      WebApp.HapticFeedback.selectionChanged();
    } else {
      WebApp.HapticFeedback.impactOccurred(type);
    }
  } catch {
    // Ignore outside Telegram
  }
}
