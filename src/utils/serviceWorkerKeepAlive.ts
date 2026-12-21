/**
 * Service Worker Background Persistence & Socket Handoff Bridge
 * -------------------------------------------------------------
 * Coordinates between the main React / Socket.IO runtime and /sw.js so that:
 * 1. User session credentials are persisted inside Service Worker IndexedDB.
 * 2. When mobile devices lock screens, switch apps, or suspend/close the chat tab,
 *    the Service Worker keeps pulsing /api/presence-heartbeat + Background Sync +
 *    Periodic Background Sync to preserve the user's 'online' state.
 * 3. If the Service Worker detects the page's WebSocket dropped while a window client
 *    is still resident in memory, it immediately wakes the client to reconnect.
 */

import { getApiBaseUrl } from './apiBase';
import type { ServiceWorkerRegistrationWithSync } from '../types/domExtensions';

export interface SwSessionPayload {
  hasActiveSession?: boolean;
  username: string;
  room: string;
  keepOnline?: boolean;
  socketConnected?: boolean;
  presenceState?: 'online' | 'away';
  appVisible?: boolean;
}

const PRESENCE_SYNC_TAG = 'chathassan-presence-sync';
const PERIODIC_SYNC_TAG = 'chathassan-presence-keepalive';

let swRegistration: ServiceWorkerRegistration | null = null;
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let swChannel: BroadcastChannel | null = null;
let swInitialized = false;
let latestSession: SwSessionPayload | null = null;
let onReconnectCallback: (() => void) | null = null;
let lastSwPingAt = 0;

function getApiOrigin(): string {
  const configured = getApiBaseUrl();
  if (configured) return configured;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return '';
}

function getSwChannel(): BroadcastChannel | null {
  if (swChannel) return swChannel;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      swChannel = new BroadcastChannel('chathassan_sw_channel');
    } catch {
      swChannel = null;
    }
  }
  return swChannel;
}

export async function getSharedSwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  if (swRegistration) return swRegistration;
  if (swRegistrationPromise) return swRegistrationPromise;
  swRegistrationPromise = (async () => {
    try {
      const existing = await navigator.serviceWorker.getRegistration('/');
      if (existing) {
        swRegistration = existing;
        return existing;
      }
      const reg = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none'
      });
      swRegistration = reg;
      return reg;
    } catch {
      return null;
    } finally {
      swRegistrationPromise = null;
    }
  })();
  return swRegistrationPromise;
}

async function getReadyRegistration(): Promise<ServiceWorkerRegistration | null> {
  return getSharedSwRegistration();
}

function postMessageToSw(payload: Record<string, unknown>, transfer?: Transferable[]): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  const target =
    navigator.serviceWorker.controller ||
    swRegistration?.active ||
    swRegistration?.waiting ||
    swRegistration?.installing;

  if (target) {
    try {
      if (transfer && transfer.length > 0) {
        target.postMessage(payload, transfer);
      } else {
        target.postMessage(payload);
      }
      return;
    } catch {}
  }

  // Fallback via BroadcastChannel if controller hasn't claimed yet
  if (!transfer || transfer.length === 0) {
    try {
      getSwChannel()?.postMessage(payload);
    } catch {}
  }
}

async function registerBackgroundSyncTags(reg: ServiceWorkerRegistration | null): Promise<void> {
  if (!reg) return;
  const extReg = reg as ServiceWorkerRegistrationWithSync;
  try {
    const syncMgr = extReg.sync;
    if (syncMgr && typeof syncMgr.register === 'function') {
      await syncMgr.register(PRESENCE_SYNC_TAG).catch(() => {});
    }
  } catch {}

  try {
    const periodicMgr = extReg.periodicSync;
    if (periodicMgr && typeof periodicMgr.register === 'function') {
      let granted = true;
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        try {
          const status = await navigator.permissions.query({
            name: 'periodic-background-sync' as PermissionName
          });
          granted = status.state === 'granted';
        } catch {
          // Some browsers allow register() directly on installed PWAs without permissions.query support
        }
      }
      if (granted) {
        await periodicMgr
          .register(PERIODIC_SYNC_TAG, { minInterval: 60 * 1000 })
          .catch(() => {});
      }
    }
  } catch {}
}

export async function initServiceWorkerKeepAlive(options?: {
  onReconnectRequested?: () => void;
}): Promise<ServiceWorkerRegistration | null> {
  if (options?.onReconnectRequested) {
    onReconnectCallback = options.onReconnectRequested;
  }

  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  if (!swInitialized) {
    swInitialized = true;

    const handleSwSignal = (data: unknown) => {
      if (!data || typeof data !== 'object') return;
      const signal = data as { type?: string };
      if (signal.type === 'SW_RECONNECT_SOCKET' && onReconnectCallback) {
        onReconnectCallback();
      }
    };

    navigator.serviceWorker.addEventListener('message', (event) => {
      handleSwSignal(event.data);
    });

    const bc = getSwChannel();
    if (bc) {
      bc.onmessage = (event) => {
        handleSwSignal(event.data);
      };
    }

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (latestSession) {
        syncServiceWorkerSession(latestSession).catch(() => {});
      }
    });
  }

  try {
    const reg = await getSharedSwRegistration();
    if (reg) {
      reg.update().catch(() => {});
    }

    if (latestSession) {
      await syncServiceWorkerSession(latestSession);
    }
    return reg;
  } catch {
    return null;
  }
}

export async function syncServiceWorkerSession(session: SwSessionPayload): Promise<void> {
  if (!session?.username) return;
  latestSession = { ...session, hasActiveSession: true };

  const appVisible = typeof session.appVisible === 'boolean'
    ? session.appVisible
    : (typeof document !== 'undefined' ? document.visibilityState === 'visible' : true);
  const socketConnected = session.socketConnected !== false;
  const keepOnline = session.keepOnline !== false;
  const persistToIdb = keepOnline && (!appVisible || !socketConnected);

  const reg = await getReadyRegistration();
  postMessageToSw({
    type: 'REGISTER_SESSION',
    hasActiveSession: true,
    username: session.username,
    room: session.room || 'الغرفة العامة',
    apiOrigin: getApiOrigin(),
    keepOnline,
    socketConnected,
    presenceState: session.presenceState || 'online',
    appVisible,
    persistToIdb
  });

  await registerBackgroundSyncTags(reg);
}

export function updateServiceWorkerPresence(patch: {
  room?: string;
  keepOnline?: boolean;
  socketConnected?: boolean;
  appVisible?: boolean;
  presenceState?: 'online' | 'away';
}): void {
  if (latestSession) {
    const unchanged =
      (!patch.room || latestSession.room === patch.room) &&
      (typeof patch.keepOnline !== 'boolean' || latestSession.keepOnline === patch.keepOnline) &&
      (typeof patch.socketConnected !== 'boolean' || latestSession.socketConnected === patch.socketConnected) &&
      (typeof patch.appVisible !== 'boolean' || latestSession.appVisible === patch.appVisible) &&
      (!patch.presenceState || latestSession.presenceState === patch.presenceState);
    if (unchanged) return;

    latestSession = {
      ...latestSession,
      ...(patch.room ? { room: patch.room } : {}),
      ...(typeof patch.keepOnline === 'boolean' ? { keepOnline: patch.keepOnline } : {}),
      ...(typeof patch.socketConnected === 'boolean' ? { socketConnected: patch.socketConnected } : {}),
      ...(typeof patch.appVisible === 'boolean' ? { appVisible: patch.appVisible } : {}),
      ...(patch.presenceState ? { presenceState: patch.presenceState } : {})
    };
  }
  const mergedAppVisible =
    typeof patch.appVisible === 'boolean'
      ? patch.appVisible
      : typeof latestSession?.appVisible === 'boolean'
        ? latestSession.appVisible
        : (typeof document !== 'undefined' ? document.visibilityState === 'visible' : true);
  const mergedSocketConnected =
    typeof patch.socketConnected === 'boolean'
      ? patch.socketConnected
      : latestSession?.socketConnected !== false;
  const mergedKeepOnline =
    typeof patch.keepOnline === 'boolean'
      ? patch.keepOnline
      : latestSession?.keepOnline !== false;
  postMessageToSw({
    type: 'UPDATE_SESSION_PRESENCE',
    ...patch,
    persistToIdb: mergedKeepOnline && (!mergedAppVisible || !mergedSocketConnected)
  });
}

export function pingServiceWorkerKeepAlive(
  socketConnected: boolean,
  source: string = 'worker',
  bypassThrottle = false
): void {
  const isForegroundVisible =
    typeof document !== 'undefined' && document.visibilityState === 'visible';
  if (!bypassThrottle && isForegroundVisible && socketConnected) return;
  const now = Date.now();
  const minGapMs = socketConnected ? 50000 : 18000;
  if (!bypassThrottle && now - lastSwPingAt < minGapMs) return;
  lastSwPingAt = now;

  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  try {
    if (typeof MessageChannel !== 'undefined') {
      const channel = new MessageChannel();
      channel.port1.onmessage = (event) => {
        const res = event.data;
        if (res && res.activeSocketAlive === false && onReconnectCallback) {
          onReconnectCallback();
        }
      };
      postMessageToSw(
        {
          type: 'KEEP_ALIVE_PING',
          socketConnected,
          appVisible: isForegroundVisible,
          force: bypassThrottle,
          room: latestSession?.room,
          source,
          ts: now
        },
        [channel.port2]
      );
      return;
    }
  } catch {}

  postMessageToSw({
    type: 'KEEP_ALIVE_PING',
    socketConnected,
    appVisible: isForegroundVisible,
    force: bypassThrottle,
    room: latestSession?.room,
    source,
    ts: now
  });
}

export function handoffToServiceWorkerBackground(
  mode: 'background' | 'closing',
  socketConnected: boolean
): void {
  const apiOrigin = getApiOrigin();
  postMessageToSw({
    type: mode === 'closing' ? 'APP_CLOSING' : 'APP_BACKGROUNDED',
    socketConnected,
    keepOnline: latestSession?.keepOnline !== false,
    room: latestSession?.room,
    username: latestSession?.username,
    apiOrigin
  });

  if (mode === 'closing') {
    // Do NOT emit /api/presence-heartbeat on tab/browser close; SW verifies whether it's a reload
    // or a real close and sends /api/presence-closing if zero window clients remain.
    return;
  }

  // Register one-off background sync so OS wakes SW if network pauses during transition
  if (swRegistration) {
    registerBackgroundSyncTags(swRegistration).catch(() => {});
  }

  // Zero-latency keepalive fetch fallback using HttpOnly cookies so server keeps 'online' state even if OS suspends tab
  if (
    latestSession?.hasActiveSession &&
    latestSession?.username &&
    (typeof navigator === 'undefined' || navigator.onLine !== false)
  ) {
    const url = apiOrigin ? `${apiOrigin}/api/presence-heartbeat` : '/api/presence-heartbeat';
    const body = JSON.stringify({
      username: latestSession.username,
      room: latestSession.room || 'الغرفة العامة',
      keepOnline: latestSession.keepOnline !== false,
      presenceState: latestSession.presenceState || 'online',
      appVisible: typeof document !== 'undefined' ? document.visibilityState === 'visible' : false,
      socketConnected,
      source: 'keepalive-background'
    });

    try {
      fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest'
        },
        keepalive: true,
        cache: 'no-store',
        body
      }).catch(() => {});
    } catch {}
  }
}

export function clearServiceWorkerSession(): void {
  const hadSession = Boolean(latestSession);
  latestSession = null;
  if (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    (hadSession || navigator.serviceWorker.controller || swRegistration)
  ) {
    postMessageToSw({ type: 'CLEAR_SESSION' });
  }
}
