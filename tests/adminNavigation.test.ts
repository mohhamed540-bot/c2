import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isStandaloneAppMode,
  isMobileClientEnvironment,
  shouldOpenAdminAsInAppOverlay,
  shouldOpenAdminInSameWindow,
  buildStandaloneAdminPanelUrl,
  buildReturnToChatUrl,
  resolveAdminReturnAction,
  markInternalAdminNavigation,
  shouldSuppressBeforeUnload,
  resetInternalAdminNavigationForTests,
  markPendingAdminReturnRoom,
  markPendingAdminSwitchRoom,
  consumePendingAdminSwitchRoom,
  peekPendingAdminReturnRoom,
  clearPendingAdminReturnRoom,
  hasPendingAdminReturnContext,
  consumeAdminReturnUrlParams,
  ADMIN_RETURN_ROOM_KEY,
  ADMIN_SWITCH_ROOM_KEY,
  ADMIN_INTERNAL_NAV_KEY,
  ADMIN_RETURN_ROOM_TTL_MS,
  type StorageLike
} from '../src/utils/adminNavigation';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    }
  };
}

test('isStandaloneAppMode detects iOS standalone, CSS display-mode, and Android TWA referrer', () => {
  assert.equal(isStandaloneAppMode(null, null), false);
  assert.equal(
    isStandaloneAppMode({ navigator: { standalone: true } }, { referrer: '' }),
    true
  );
  assert.equal(
    isStandaloneAppMode(
      { matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }) },
      { referrer: '' }
    ),
    true
  );
  assert.equal(
    isStandaloneAppMode(
      { matchMedia: (q) => ({ matches: q === '(display-mode: fullscreen)' }) },
      { referrer: '' }
    ),
    true
  );
  assert.equal(
    isStandaloneAppMode(
      { matchMedia: () => ({ matches: false }) },
      { referrer: 'android-app://com.example.chat' }
    ),
    true
  );
  assert.equal(
    isStandaloneAppMode(
      { navigator: { standalone: false }, matchMedia: () => ({ matches: false }) },
      { referrer: 'https://example.com/' }
    ),
    false
  );
});

test('isMobileClientEnvironment and shouldOpenAdminAsInAppOverlay detect PWA and mobile vs desktop browser', () => {
  assert.equal(isMobileClientEnvironment(null), false);
  assert.equal(
    isMobileClientEnvironment({
      innerWidth: 390,
      navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }
    }),
    true
  );
  assert.equal(
    isMobileClientEnvironment({
      innerWidth: 900,
      matchMedia: (q) => ({ matches: q === '(pointer: coarse)' })
    }),
    true
  );
  assert.equal(
    isMobileClientEnvironment({
      innerWidth: 640,
      navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 0 },
      matchMedia: () => ({ matches: false })
    }),
    true
  );
  assert.equal(
    isMobileClientEnvironment({
      innerWidth: 1440,
      navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 },
      matchMedia: () => ({ matches: false })
    }),
    false
  );

  // Desktop standalone PWA -> opens in-app overlay so live chat does not reload
  assert.equal(
    shouldOpenAdminAsInAppOverlay(
      {
        innerWidth: 1440,
        navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 },
        matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' })
      },
      {}
    ),
    true
  );

  // Mobile normal browser -> MUST open /admin in a separate tab/page (not overlay)
  assert.equal(
    shouldOpenAdminAsInAppOverlay(
      {
        innerWidth: 390,
        navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 },
        matchMedia: () => ({ matches: false })
      },
      {}
    ),
    false
  );

  // Mobile standalone PWA -> opens in-app overlay so installed app without tabs stays connected
  assert.equal(
    shouldOpenAdminAsInAppOverlay(
      {
        innerWidth: 390,
        navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 },
        matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' })
      },
      {}
    ),
    true
  );

  // Desktop normal browser -> opens /admin in a separate tab
  assert.equal(
    shouldOpenAdminAsInAppOverlay(
      {
        innerWidth: 1440,
        navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 },
        matchMedia: () => ({ matches: false })
      },
      {}
    ),
    false
  );
});

test('shouldOpenAdminInSameWindow mirrors standalone mode', () => {
  assert.equal(
    shouldOpenAdminInSameWindow(
      { matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }) },
      {}
    ),
    true
  );
  assert.equal(
    shouldOpenAdminInSameWindow(
      { matchMedia: () => ({ matches: false }) },
      {}
    ),
    false
  );
});

test('buildStandaloneAdminPanelUrl adds pwa=1 when standalone and preserves tab/theme/from', () => {
  assert.equal(
    buildStandaloneAdminPanelUrl('moderation', undefined, { standalone: false }),
    '/admin?tab=moderation&from=chat'
  );
  assert.equal(
    buildStandaloneAdminPanelUrl('colors', 'royal-gold', { standalone: true }),
    '/admin?tab=colors&from=chat&pwa=1&theme=royal-gold'
  );
});

test('buildReturnToChatUrl encodes admin return and optional switchRoom parameters', () => {
  assert.equal(buildReturnToChatUrl(), '/?from=admin');
  assert.equal(
    buildReturnToChatUrl({ fromAdmin: true, switchRoom: 'اليمن' }),
    '/?from=admin&switchRoom=%D8%A7%D9%84%D9%8A%D9%85%D9%86'
  );
  assert.equal(buildReturnToChatUrl({ fromAdmin: false }), '/');
});

test('resolveAdminReturnAction navigates in-app in PWA or when history exists, never calling window.close()', () => {
  assert.equal(
    resolveAdminReturnAction({
      isStandalone: true,
      isPwaParam: true,
      isOpenedFromChat: true,
      historyLength: 2,
      hasOpener: false
    }),
    'navigate_chat'
  );

  assert.equal(
    resolveAdminReturnAction({
      isStandalone: true,
      isPwaParam: false,
      isOpenedFromChat: true,
      historyLength: 1,
      hasOpener: false
    }),
    'navigate_chat'
  );

  assert.equal(
    resolveAdminReturnAction({
      isStandalone: false,
      isPwaParam: false,
      isOpenedFromChat: true,
      historyLength: 2,
      hasOpener: false
    }),
    'navigate_chat'
  );

  assert.equal(
    resolveAdminReturnAction({
      isStandalone: false,
      isPwaParam: false,
      isOpenedFromChat: false,
      historyLength: 1,
      hasOpener: false
    }),
    'navigate_chat'
  );

  assert.equal(
    resolveAdminReturnAction({
      isStandalone: false,
      isPwaParam: false,
      isOpenedFromChat: true,
      historyLength: 1,
      hasOpener: false
    }),
    'close_tab_with_fallback'
  );
});

test('markInternalAdminNavigation suppresses beforeunload across memory and storage within TTL window', () => {
  const storage = createMemoryStorage();
  resetInternalAdminNavigationForTests(storage);
  assert.equal(shouldSuppressBeforeUnload(1000, storage), false);

  markInternalAdminNavigation(3000, 1000, storage);
  assert.equal(storage.getItem(ADMIN_INTERNAL_NAV_KEY), '4000');
  assert.equal(shouldSuppressBeforeUnload(1000, storage), true);
  assert.equal(shouldSuppressBeforeUnload(4000, storage), true);

  // Even after clearing in-memory suppression (e.g. separate page load), storage TTL holds until expired
  resetInternalAdminNavigationForTests(null);
  assert.equal(shouldSuppressBeforeUnload(3500, storage), true);
  assert.equal(shouldSuppressBeforeUnload(4001, storage), false);
  assert.equal(storage.getItem(ADMIN_INTERNAL_NAV_KEY), null);
});

test('pending admin return & switch room survive StrictMode peeks and 30-min admin sessions', () => {
  const storage = createMemoryStorage();
  assert.equal(peekPendingAdminReturnRoom(storage, 1000), null);

  markPendingAdminReturnRoom('روم الأصدقاء', storage, 1000);
  // Peeking multiple times (e.g. React StrictMode double mount) must keep the room intact
  assert.equal(peekPendingAdminReturnRoom(storage, 1500), 'روم الأصدقاء');
  assert.equal(peekPendingAdminReturnRoom(storage, 2000), 'روم الأصدقاء');

  // Survives long moderation sessions (e.g. 30 minutes) within 4-hour default TTL
  assert.equal(peekPendingAdminReturnRoom(storage, 1000 + 30 * 60 * 1000), 'روم الأصدقاء');

  // Expired after explicit maxAgeMs (or default TTL)
  assert.equal(peekPendingAdminReturnRoom(storage, 1000 + 125_000, 120_000), null);
  assert.equal(storage.getItem(ADMIN_RETURN_ROOM_KEY), null);
  assert.ok(ADMIN_RETURN_ROOM_TTL_MS >= 4 * 60 * 60 * 1000);

  // Switch room takes precedence and clears once consumed
  markPendingAdminReturnRoom('الغرفة العامة', storage, 5000);
  markPendingAdminSwitchRoom('روم خاص', storage, 5050);
  assert.equal(peekPendingAdminReturnRoom(storage, 5100), 'روم خاص');
  assert.equal(consumePendingAdminSwitchRoom(storage, 5150), 'روم خاص');
  assert.equal(storage.getItem(ADMIN_SWITCH_ROOM_KEY), null);
  assert.equal(consumePendingAdminSwitchRoom(storage, 5160), null);

  clearPendingAdminReturnRoom(storage);
  assert.equal(peekPendingAdminReturnRoom(storage, 5200), null);
});

test('hasPendingAdminReturnContext & consumeAdminReturnUrlParams work across URL params, referrer, and StrictMode', () => {
  const storage = createMemoryStorage();
  let currentUrl = '/?from=admin&switchRoom=%D8%A7%D9%84%D8%B3%D8%B9%D9%88%D8%AF%D9%8A%D8%A9&keep=1#section';
  const replacedUrls: string[] = [];

  const mockWin = {
    location: {
      origin: 'https://chat.example.com',
      pathname: '/',
      get search() {
        const qIdx = currentUrl.indexOf('?');
        const hIdx = currentUrl.indexOf('#');
        if (qIdx === -1) return '';
        return hIdx === -1 ? currentUrl.slice(qIdx) : currentUrl.slice(qIdx, hIdx);
      },
      get hash() {
        const hIdx = currentUrl.indexOf('#');
        return hIdx === -1 ? '' : currentUrl.slice(hIdx);
      }
    },
    history: {
      state: { existing: true },
      replaceState: (_d: unknown, _u: string, nextUrl?: string | URL | null) => {
        if (typeof nextUrl === 'string') {
          currentUrl = nextUrl;
          replacedUrls.push(nextUrl);
        }
      }
    }
  };

  assert.equal(hasPendingAdminReturnContext(mockWin, { referrer: '' }, storage, 1000), true);
  const consumed = consumeAdminReturnUrlParams(mockWin, storage, 1000);
  assert.equal(consumed.fromAdmin, true);
  assert.equal(consumed.switchRoom, 'السعودية');
  assert.deepEqual(replacedUrls, ['/?keep=1#section']);
  // StrictMode second pass after URL strip still finds the stored marker!
  assert.equal(hasPendingAdminReturnContext(mockWin, { referrer: '' }, storage, 1010), true);
  assert.equal(consumePendingAdminSwitchRoom(storage, 1020), 'السعودية');

  // Same-origin /admin referrer also detects admin return even without URL params
  clearPendingAdminReturnRoom(storage);
  assert.equal(
    hasPendingAdminReturnContext(
      { location: { origin: 'https://chat.example.com', search: '' } },
      { referrer: 'https://chat.example.com/admin?tab=moderation&pwa=1' },
      storage,
      2000
    ),
    true
  );
  assert.equal(
    hasPendingAdminReturnContext(
      { location: { origin: 'https://chat.example.com', search: '' } },
      { referrer: 'https://evil.example.com/admin' },
      storage,
      2000
    ),
    false
  );
});
