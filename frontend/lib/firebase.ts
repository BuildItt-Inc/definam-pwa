import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getMessaging, getToken, onMessage, type Messaging } from 'firebase/messaging';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyB7WiyEMDutwpVTC2SlvBZ1eO_IBAykC-A',
  authDomain: 'recall-sr.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'recall-sr',
  storageBucket: 'recall-sr.firebasestorage.app',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '687015329695',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '1:687015329695:web:17db4b9d91fcb4fdc207aa',
};

const DEFAULT_VAPID_KEY =
  'BPrUUZ-krMP5PzHIbClw3MA2_SG5-a_asn9FtUjTd2enKejZc1GgzY-KdxqVXqyIAg-xTGTpMBLD8aY24pKxK80';

const FCM_TOKEN_STORAGE_KEY = 'definam_fcm_token';
const FCM_USER_STORAGE_KEY = 'definam_fcm_user_id';
const NOTIF_PROMPT_DISMISSED_KEY = 'recall_notif_prompt_dismissed';

let app: FirebaseApp | null = null;
let messaging: Messaging | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (typeof window === 'undefined') return null;
  if (!app && !getApps().length) {
    app = initializeApp(firebaseConfig);
  } else if (!app) {
    app = getApps()[0];
  }
  return app;
}

export function getFirebaseMessaging(): Messaging | null {
  if (typeof window === 'undefined') return null;
  const appInstance = getFirebaseApp();
  if (!appInstance) return null;

  if (!messaging && 'serviceWorker' in navigator) {
    try {
      messaging = getMessaging(appInstance);
    } catch (err) {
      console.warn('Firebase messaging initialization failed:', err);
    }
  }
  return messaging;
}

export function getFcmDeviceType(): 'ios_web' | 'web' {
  if (typeof navigator === 'undefined') return 'web';
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios_web' : 'web';
}

export function getStoredFcmToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(FCM_TOKEN_STORAGE_KEY);
}

export function setStoredFcmToken(token: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(FCM_TOKEN_STORAGE_KEY, token);
}

export function getStoredFcmUserId(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(FCM_USER_STORAGE_KEY);
}

export function markFcmTokenSyncedForUser(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  if (userId) {
    localStorage.setItem(FCM_USER_STORAGE_KEY, userId);
  }
}

export function clearStoredFcmToken(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(FCM_TOKEN_STORAGE_KEY);
  localStorage.removeItem(FCM_USER_STORAGE_KEY);
}

export function isNotificationPromptDismissed(): boolean {
  if (typeof window === 'undefined') return true;
  return localStorage.getItem(NOTIF_PROMPT_DISMISSED_KEY) === '1';
}

export function dismissNotificationPrompt(): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(NOTIF_PROMPT_DISMISSED_KEY, '1');
}

async function waitForActiveServiceWorker(
  reg: ServiceWorkerRegistration,
  timeoutMs: number = 12000,
): Promise<ServiceWorkerRegistration | null> {
  if (reg.active) return reg;

  const worker = reg.installing || reg.waiting;
  if (!worker) return null;

  const activated = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      worker.removeEventListener('statechange', onStateChange);
      resolve(Boolean(reg.active));
    }, timeoutMs);

    const onStateChange = () => {
      if (reg.active || worker.state === 'activated') {
        clearTimeout(timer);
        worker.removeEventListener('statechange', onStateChange);
        resolve(true);
      } else if (worker.state === 'redundant') {
        clearTimeout(timer);
        worker.removeEventListener('statechange', onStateChange);
        resolve(Boolean(reg.active));
      }
    };

    worker.addEventListener('statechange', onStateChange);
  });

  return activated && reg.active ? reg : null;
}

/**
 * Resolve the single PWA service worker registration at scope '/'.
 * Never registers a second service worker scope so push subscriptions stay 1:1.
 */
async function resolveMessagingServiceWorker(): Promise<ServiceWorkerRegistration> {
  // Clean up any legacy isolated FCM push scope registration from older builds.
  void navigator.serviceWorker
    .getRegistration('/firebase-cloud-messaging-push-scope')
    .then((legacyReg) => legacyReg?.unregister())
    .catch(() => {});

  const existingRoot = await navigator.serviceWorker.getRegistration('/');
  if (existingRoot?.active) {
    return existingRoot;
  }

  if (existingRoot && (existingRoot.installing || existingRoot.waiting)) {
    const readyRoot = await waitForActiveServiceWorker(existingRoot, 12000);
    if (readyRoot?.active) return readyRoot;
  }

  const registeredRoot = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  if (registeredRoot.active) return registeredRoot;

  const readyRoot = await waitForActiveServiceWorker(registeredRoot, 12000);
  if (readyRoot?.active) return readyRoot;

  console.warn('Service worker activation failed:', {
    installing: registeredRoot.installing?.state ?? null,
    waiting: registeredRoot.waiting?.state ?? null,
  });
  throw new Error('Could not activate notification service worker. Refresh the page and try again.');
}

export async function requestNotificationPermissionAndGetToken(): Promise<string | null> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    throw new Error('Notifications are not supported in this browser.');
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Push notifications require a supported browser or Home Screen app.');
  }

  // Must be called directly within user gesture (critical for iOS)
  const permission = await Notification.requestPermission();
  if (permission === 'denied') {
    dismissNotificationPrompt();
    throw new Error('Notifications are blocked by your browser. Enable permissions in site settings.');
  }
  if (permission !== 'granted') {
    return null;
  }

  const msg = getFirebaseMessaging();
  if (!msg) {
    throw new Error('Could not initialize push notifications on this device.');
  }

  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY || DEFAULT_VAPID_KEY;
  const serviceWorkerRegistration = await resolveMessagingServiceWorker();

  try {
    const token = await getToken(msg, {
      vapidKey,
      serviceWorkerRegistration,
    });

    if (token) {
      setStoredFcmToken(token);
      dismissNotificationPrompt();
      return token;
    }
    throw new Error('Push service did not return a device token. Please try again.');
  } catch (err) {
    console.error('Failed to get FCM token:', err);
    const rawMsg = err instanceof Error ? err.message : '';
    if (/push service error|AbortError/i.test(rawMsg)) {
      throw new Error(
        'Push service blocked by browser or privacy shield. Try disabling ad/tracker blocking for this site.',
      );
    }
    throw err instanceof Error ? err : new Error('Could not register device for notifications.');
  }
}

/**
 * Silently obtains or refreshes the FCM token when Notification.permission is 'granted'.
 * Reports changed=true if the token rotated or has not yet been synced for currentUserId.
 */
export async function syncNotificationTokenIfPermitted(
  currentUserId?: string | null,
): Promise<{
  token: string | null;
  changed: boolean;
}> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return { token: null, changed: false };
  }

  try {
    const msg = getFirebaseMessaging();
    if (!msg) return { token: null, changed: false };
    const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY || DEFAULT_VAPID_KEY;
    const serviceWorkerRegistration = await resolveMessagingServiceWorker();
    const prevToken = getStoredFcmToken();
    const prevUserId = getStoredFcmUserId();
    const token = await getToken(msg, { vapidKey, serviceWorkerRegistration });
    if (!token) return { token: null, changed: false };

    const tokenChanged = token !== prevToken;
    const userChanged = Boolean(currentUserId) && prevUserId !== currentUserId;
    if (tokenChanged) {
      setStoredFcmToken(token);
    }
    return { token, changed: tokenChanged || userChanged };
  } catch {
    return { token: null, changed: false };
  }
}

export function onForegroundMessage(
  callback: (payload: { title?: string; body?: string; data?: Record<string, string> }) => void,
): () => void {
  const msg = getFirebaseMessaging();
  if (!msg) return () => {};

  return onMessage(msg, (payload) => {
    const title = payload.notification?.title || payload.data?.title;
    const body = payload.notification?.body || payload.data?.body;
    const data = (payload.data as Record<string, string>) || {};
    callback({ title, body, data });
  });
}
