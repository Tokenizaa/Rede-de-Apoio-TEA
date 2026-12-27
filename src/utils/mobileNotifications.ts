export interface MobileNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  data?: {
    notificationId?: string;
    conversationId?: string;
    postId?: string;
    contentId?: string;
    groupId?: string;
    eventId?: string;
    targetTab?: string;
  };
  onDesktopClick?: () => void;
}

export type ShowNotificationResult =
  | { ok: true; via: 'service-worker' | 'window' }
  | { ok: false; reason: 'unsupported' | 'permission-denied' | 'ios-install-required' | 'failed'; message?: string };

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches
    || (window.navigator as { standalone?: boolean }).standalone === true;
}

export function getNotificationSupportStatus(): {
  permission: NotificationPermission | 'unsupported';
  iosNeedsInstall: boolean;
  hasServiceWorker: boolean;
} {
  const hasNotification = typeof window !== 'undefined' && 'Notification' in window;
  const hasServiceWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const iosNeedsInstall = isIOSDevice() && !isStandalonePWA();
  return {
    permission: hasNotification ? Notification.permission : 'unsupported',
    iosNeedsInstall,
    hasServiceWorker,
  };
}

/**
 * Displays a notification using the Service Worker Registration API first
 * (required on Android Chrome and iOS Safari PWAs, where `new Notification(...)`
 * throws `TypeError: Illegal constructor`). Falls back to `new Notification(...)`
 * only when no active Service Worker is available on desktop browsers.
 */
export async function showDeviceNotification(
  payload: MobileNotificationPayload,
): Promise<ShowNotificationResult> {
  if (typeof window === 'undefined') {
    return { ok: false, reason: 'unsupported' };
  }

  const support = getNotificationSupportStatus();
  if (support.permission === 'unsupported') {
    if (support.iosNeedsInstall) {
      return { ok: false, reason: 'ios-install-required' };
    }
    return { ok: false, reason: 'unsupported' };
  }
  if (support.permission !== 'granted') {
    return { ok: false, reason: 'permission-denied' };
  }

  const options: NotificationOptions & { renotify?: boolean } = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag,
    renotify: Boolean(payload.tag),
    data: payload.data ?? {},
  };

  if (support.hasServiceWorker) {
    try {
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2500)),
      ]);
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(payload.title, options);
        return { ok: true, via: 'service-worker' };
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      // Still attempt desktop fallback below if applicable.
      if (isIOSDevice() || /mobile|android/i.test(navigator.userAgent)) {
        return { ok: false, reason: 'failed', message: msg };
      }
    }
  }

  try {
    const browserNotif = new Notification(payload.title, options);
    if (payload.onDesktopClick) {
      browserNotif.onclick = () => {
        window.focus();
        payload.onDesktopClick?.();
        browserNotif.close();
      };
    }
    return { ok: true, via: 'window' };
  } catch (error) {
    return {
      ok: false,
      reason: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
