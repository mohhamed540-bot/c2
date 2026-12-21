export function getApiBaseUrl(): string {
  const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> })?.env;
  const configured =
    metaEnv?.VITE_SERVER_URL ||
    metaEnv?.VITE_API_URL ||
    '';
  const trimmed = configured.trim().replace(/\/+$/, '');
  if (trimmed) return trimmed;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

const pendingCookieExchanges = new Set<Promise<unknown>>();
let authCookieSynced = false;

export function markAuthCookieSynced(synced: boolean): void {
  authCookieSynced = synced;
}

export function isAuthCookieSynced(): boolean {
  return authCookieSynced;
}

export function trackAuthCookieExchange<T>(promise: Promise<T>): Promise<T> {
  pendingCookieExchanges.add(promise);
  const cleanup = () => {
    pendingCookieExchanges.delete(promise);
  };
  promise.then(cleanup, cleanup);
  return promise;
}

export async function waitForAuthCookieExchange(): Promise<void> {
  while (pendingCookieExchanges.size > 0) {
    const batch = Array.from(pendingCookieExchanges);
    await Promise.allSettled(batch);
  }
}

