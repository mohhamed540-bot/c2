import type React from 'react';
import { lazy } from 'react';
import { APP_SESSION_KEYS } from './storageKeys';

let lastDevViteHashCheckAt = 0;
let cachedDevViteHashPromise: Promise<string | null> | null = null;

export async function ensureMatchingDevViteRuntime(): Promise<boolean> {
  if (!import.meta.env.DEV || typeof window === 'undefined' || typeof document === 'undefined') {
    return true;
  }
  const initialHash = document
    .querySelector('meta[name="chathassan-dev-vite-hash"]')
    ?.getAttribute('content')
    ?.trim();
  if (!initialHash) {
    return true;
  }
  const now = Date.now();
  if (!cachedDevViteHashPromise || now - lastDevViteHashCheckAt > 1500) {
    lastDevViteHashCheckAt = now;
    cachedDevViteHashPromise = fetch('/api/dev-vite-hash', {
      credentials: 'same-origin',
      cache: 'no-store'
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { hash?: string } | null) => (typeof data?.hash === 'string' ? data.hash.trim() : null))
      .catch(() => null);
  }
  const liveHash = await cachedDevViteHashPromise;
  if (liveHash && liveHash !== initialHash) {
    try {
      const reloadKey = APP_SESSION_KEYS.CHUNK_RELOAD_AT;
      const lastReloadAt = Number(sessionStorage.getItem(reloadKey) || '0');
      if (!Number.isFinite(lastReloadAt) || Date.now() - lastReloadAt > 15000) {
        sessionStorage.setItem(reloadKey, String(Date.now()));
        window.location.reload();
        return false;
      }
    } catch {}
  }
  return true;
}

// Helper for resilient dynamic imports with automatic retries on network drops / server reloads
export function lazyWithRetry<T extends React.ComponentType<never>>(
  factory: () => Promise<{ default: T }>,
  retries = 3,
  interval = 800
): T {
  const loader = (() =>
    new Promise<{ default: T }>((resolve, reject) => {
      const attempt = async (remaining: number) => {
        const runtimeOk = await ensureMatchingDevViteRuntime();
        if (!runtimeOk) {
          // Reload in progress; keep suspense pending without mounting a mismatched React instance
          return;
        }
        factory()
          .then(resolve)
          .catch((error) => {
            if (remaining <= 0) {
              reject(error);
            } else {
              setTimeout(() => {
                void attempt(remaining - 1);
              }, interval);
            }
          });
      };
      void attempt(retries);
    })) as unknown as Parameters<typeof lazy>[0];
  return lazy(loader) as unknown as T;
}
