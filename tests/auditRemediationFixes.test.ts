import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { buildAllowedOriginsSet } from '../server/http/authCookieHelpers';
import { getDatabaseConfigFromEnv } from '../server/data/dataAdapter';
import { registerAuthAndUtilityRoutes, type AuthAndUtilityRoutesDeps } from '../server/http/authAndUtilityRoutes';
import { consumePendingNotificationActionFromUrl } from '../src/utils/browserNotifications';
import { detectRealCountry } from '../src/utils/countryDetect';
import { APP_SESSION_KEYS, clearAppSessionStorage } from '../src/utils/storageKeys';
import { DEFAULT_FALCON_CHAT_BANNER } from '../src/utils/emblemsSystem';

function withTempGlobals(overrides: Record<string, unknown>, fn: () => void | Promise<void>) {
  const prev = new Map<string, PropertyDescriptor | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, {
      configurable: true,
      writable: true,
      value: v
    });
  }
  const restore = () => {
    for (const [k, desc] of prev.entries()) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else Reflect.deleteProperty(globalThis, k);
    }
  };
  try {
    const out = fn();
    if (out && typeof (out as Promise<void>).then === 'function') {
      return (out as Promise<void>).finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test('buildAllowedOriginsSet parses comma-separated CORS_ORIGINS alongside CORS_ORIGIN', () => {
  const prevCorsOrigin = process.env.CORS_ORIGIN;
  const prevCorsOrigins = process.env.CORS_ORIGINS;
  try {
    process.env.CORS_ORIGIN = 'https://primary.example.com/';
    process.env.CORS_ORIGINS = ' https://app1.example.com/ , https://app2.example.com ';
    const allowed = buildAllowedOriginsSet();
    assert.equal(allowed.has('https://primary.example.com'), true);
    assert.equal(allowed.has('https://app1.example.com'), true);
    assert.equal(allowed.has('https://app2.example.com'), true);
  } finally {
    if (prevCorsOrigin === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = prevCorsOrigin;
    if (prevCorsOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = prevCorsOrigins;
  }
});

test('GET /api/auth/session returns 200 on ?probe=1 when unauthenticated, while preserving 401 without probe', async () => {
  const app = express();
  const mockDeps = {
    getIo: () => ({} as never),
    dataManager: { getStatus: () => ({ driver: 'json', isCloudConnected: false }) } as never,
    storageManager: { getProviderName: () => 'local', isExternal: () => false } as never,
    clusterStore: { getStatus: () => ({ clusterMode: 'single' }) } as never,
    getPendingCookieGrants: () => new Map(),
    getRegisteredMembers: () => ({}),
    getRegisteredMember: () => null,
    getConnectedUsers: () => [],
    getAdminPanelUsers: () => new Map(),
    resolveVerifiedHttpSession: () => null,
    isValidSameOriginMutation: () => true,
    setAuthCookies: () => {},
    clearAuthCookies: () => {},
    getOpaqueUserId: (u: string) => u,
    isStaffUser: () => false,
    isAdminClaimRequired: () => false,
    hashPassword: (p: string) => p,
    verifyPassword: () => false,
    saveMembers: () => {},
    revokeUserSessionTokens: () => {},
    forceDisconnectUserSessions: () => 0,
    broadcastActiveSessionsUpdate: () => {},
    sanitizeText: (s?: string | null) => String(s || '')
  } satisfies Partial<AuthAndUtilityRoutesDeps> as AuthAndUtilityRoutesDeps;

  registerAuthAndUtilityRoutes(app, mockDeps);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const strictRes = await fetch(`${baseUrl}/api/auth/session`);
    assert.equal(strictRes.status, 401);
    const strictBody = (await strictRes.json()) as { ok?: boolean; authenticated?: boolean };
    assert.equal(strictBody.ok, false);
    assert.equal(strictBody.authenticated, false);

    const probeRes = await fetch(`${baseUrl}/api/auth/session?probe=1`);
    assert.equal(probeRes.status, 200);
    const probeBody = (await probeRes.json()) as { ok?: boolean; authenticated?: boolean };
    assert.equal(probeBody.ok, false);
    assert.equal(probeBody.authenticated, false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
});

test('consumePendingNotificationActionFromUrl parses ?room= deep link and cleans URL history', async () => {
  let replacedUrl = '';
  await withTempGlobals(
    {
      window: {
        location: { href: 'https://chat.example.com/?room=%D8%BA%D8%B1%D9%81%D8%A9%20VIP&foo=bar#hash' },
        history: {
          replaceState: (_state: unknown, _title: string, nextUrl: string) => {
            replacedUrl = nextUrl;
          }
        }
      }
    },
    () => {
      const action = consumePendingNotificationActionFromUrl();
      assert.ok(action);
      assert.equal(action.type, 'room_link');
      assert.equal(action.room, 'غرفة VIP');
      assert.equal(replacedUrl, '/?foo=bar#hash');
    }
  );
});

test('detectRealCountry honors timezone, navigator.languages, and unified SA default', async () => {
  const OrigDateTimeFormat = Intl.DateTimeFormat;
  try {
    // 1. Timezone match (Aden -> YE)
    Intl.DateTimeFormat = function () {
      return { resolvedOptions: () => ({ timeZone: 'Asia/Aden' }) } as unknown as Intl.DateTimeFormat;
    } as unknown as typeof Intl.DateTimeFormat;
    assert.equal(detectRealCountry().flag, '🇾🇪');

    // 2. Language fallback when timezone is unrecognized (Etc/UTC + ar-EG -> EG)
    Intl.DateTimeFormat = function () {
      return { resolvedOptions: () => ({ timeZone: 'Etc/UTC' }) } as unknown as Intl.DateTimeFormat;
    } as unknown as typeof Intl.DateTimeFormat;
    await withTempGlobals({ navigator: { languages: ['en-US', 'ar-EG'], language: 'en-US' } }, () => {
      assert.equal(detectRealCountry().flag, '🇪🇬');
    });

    // 3. Default unified fallback -> SA
    await withTempGlobals({ navigator: { languages: ['en-US'], language: 'en-US' } }, () => {
      assert.equal(detectRealCountry().flag, '🇸🇦');
    });
  } finally {
    Intl.DateTimeFormat = OrigDateTimeFormat;
  }
});

test('clearAppSessionStorage clears app session keys without touching unrelated third-party session keys', async () => {
  const store = new Map<string, string>([
    [APP_SESSION_KEYS.SESSION_TOKEN, 'tok-1'],
    [APP_SESSION_KEYS.ADMIN_INITIAL_TAB, 'rooms'],
    ['ch_custom_temp', 'yes'],
    ['third_party_analytics', 'keep-me']
  ]);

  const mockSessionStorage = {
    get length() {
      return store.size;
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    }
  };

  await withTempGlobals({ window: { sessionStorage: mockSessionStorage } }, () => {
    clearAppSessionStorage();
    assert.equal(store.has(APP_SESSION_KEYS.SESSION_TOKEN), false);
    assert.equal(store.has(APP_SESSION_KEYS.ADMIN_INITIAL_TAB), false);
    assert.equal(store.has('ch_custom_temp'), false);
    assert.equal(store.get('third_party_analytics'), 'keep-me');
  });
});

test('DEFAULT_FALCON_CHAT_BANNER starts empty until a custom banner is uploaded', () => {
  assert.equal(DEFAULT_FALCON_CHAT_BANNER, '');
});

test('quoted MONGODB_URI and CORS_ORIGINS values are cleaned safely', () => {
  const prevMongo = process.env.MONGODB_URI;
  const prevCors = process.env.CORS_ORIGINS;
  try {
    process.env.MONGODB_URI = '"mongodb+srv://user:pass@cluster.example.net/db?retryWrites=true"';
    process.env.CORS_ORIGINS = ' "https://a.example.com/" , \'https://b.example.com\' ';
    const dbCfg = getDatabaseConfigFromEnv();
    assert.equal(dbCfg.driverType, 'mongodb');
    assert.equal(dbCfg.databaseUrl, 'mongodb+srv://user:pass@cluster.example.net/db?retryWrites=true');
    const origins = buildAllowedOriginsSet();
    assert.equal(origins.has('https://a.example.com'), true);
    assert.equal(origins.has('https://b.example.com'), true);
  } finally {
    if (prevMongo === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevMongo;
    if (prevCors === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = prevCors;
  }
});
