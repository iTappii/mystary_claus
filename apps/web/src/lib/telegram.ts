import WebApp from '@twa-dev/sdk';

export function isTelegramMiniApp(): boolean {
  try {
    return Boolean(WebApp?.initData && WebApp.initData.length > 0);
  } catch {
    return false;
  }
}

export function initTelegramMiniApp(): void {
  try {
    if (isTelegramMiniApp()) {
      WebApp.ready();
      WebApp.expand();
      WebApp.setHeaderColor('#0B1622');
      WebApp.setBackgroundColor('#0B1622');
    }
  } catch {
    // Running in regular browser outside Telegram
  }
}

export function getTelegramInitData(): string | null {
  try {
    return WebApp?.initData || null;
  } catch {
    return null;
  }
}

export function triggerHaptic(type: 'light' | 'medium' | 'success' = 'light'): void {
  try {
    if (!isTelegramMiniApp()) return;
    if (type === 'success') {
      WebApp.HapticFeedback.notificationOccurred('success');
    } else {
      WebApp.HapticFeedback.impactOccurred(type);
    }
  } catch {
    // Ignore outside Telegram
  }
}
