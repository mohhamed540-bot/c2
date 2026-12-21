import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { io as createSocketClient, type Socket as ClientSocket } from 'socket.io-client';
import type { Server as SocketIOServer, Socket as ServerSocket } from 'socket.io';
import { attachAppearanceAndMembershipHandlers } from '../server/sockets/appearanceAndMembershipHandlers.ts';
import { attachEmblemsGiftsAndRolesHandlers } from '../server/sockets/emblemsGiftsAndRolesHandlers.ts';
import { THEME_STYLES } from '../src/constants/themeStylesMap.ts';
import {
  DEFAULT_THEME_ID,
  DEFAULT_THEME_STYLE,
  ensureThemeStyleLoaded,
  getCachedThemeStyle,
  hasCachedThemeStyle,
  registerThemeStyle
} from '../src/constants/themeStyles.ts';
import { readDeltaCache, saveDeltaCachePatch } from '../src/utils/clientDeltaCache.ts';
import { DEFAULT_EMBLEMS } from '../src/utils/emblemsSystem.ts';

function createMockSocketHarness(initialAppearance: Record<string, unknown>) {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const socketEmits: Array<{ event: string; payload: unknown }> = [];
  const ioEmits: Array<{ event: string; payload: unknown }> = [];
  let appearance = { ...initialAppearance };
  let saveCalls = 0;

  const mockSocket = {
    id: 'sock-admin-1',
    on(event: string, fn: (...args: unknown[]) => unknown) {
      handlers.set(event, fn);
    },
    emit(event: string, payload: unknown) {
      socketEmits.push({ event, payload });
    }
  };

  const mockIo = {
    emit(event: string, payload: unknown) {
      ioEmits.push({ event, payload });
    }
  };

  const adminUser = {
    id: 'sock-admin-1',
    username: 'حسان',
    displayName: 'حسان',
    role: 'owner',
    room: 'الغرفة العامة'
  };

  return {
    handlers,
    socketEmits,
    ioEmits,
    getAppearance: () => appearance,
    getSaveCalls: () => saveCalls,
    deps: {
      io: mockIo as unknown as SocketIOServer,
      users: [adminUser] as never[],
      registeredMembers: {},
      activeSessions: new Map(),
      getGlobalAppearance: () => appearance as never,
      getGlobalAppearanceSyncPayload: () => ({
        ...(appearance as Record<string, unknown>),
        ...(typeof appearance.theme === 'string' && THEME_STYLES[appearance.theme]
          ? { activeThemeStyle: THEME_STYLES[appearance.theme] }
          : {})
      }) as never,
      getThemeStyle: (themeId?: string) => (themeId ? THEME_STYLES[themeId] : undefined),
      membershipDesignCatalog: {
        customFrames: [],
        customBgs: [],
        deletedPresetFrameIds: [],
        deletedPresetBgIds: []
      },
      findSocketUser: (id: string) => (id === 'sock-admin-1' ? (adminUser as never) : undefined),
      isSupremeHassan: (u?: { role?: string } | string | null) =>
        (typeof u === 'string' ? u : u?.role) === 'owner',
      hasPermission: () => true,
      getRoleLevel: () => 100,
      getRegisteredMember: () => null,
      sanitizeText: (s?: string | null) => String(s || '').trim(),
      sanitizeUrl: (u?: string | null) => String(u || '').trim(),
      sanitizeCssColor: (v?: string | null) => (typeof v === 'string' && v.trim() ? v.trim() : undefined),
      sanitizeCssValue: (v?: string | null) => (typeof v === 'string' && v.trim() ? v.trim() : undefined),
      sanitizeBgAspect: (v: unknown) => (typeof v === 'number' ? v : undefined),
      ensureMediaUrlNotBase64: async (u?: string) => u,
      toPublicConnectedUser: (u: unknown) => u as never,
      unlinkCatalogUploadIfUnused: () => {},
      saveGlobalAppearance: async () => {
        saveCalls += 1;
      },
      saveMembershipDesignCatalog: async () => {},
      saveMembers: () => {},
      persistActiveSessions: () => {},
      broadcastRoomUsers: () => {},
      emitRoomPresenceDelta: () => {},
      broadcastAllUsers: () => {},
      emitPresenceDelta: () => {},
      broadcastAllRegisteredMembers: () => {},
      emitRegisteredMemberDelta: () => {},
      broadcastRecentLoginsToLobby: () => {},
      logMonitorEvent: () => {}
    },
    mockSocket: mockSocket as unknown as ServerSocket
  };
}

test('updateGlobalAppearance emits ONLY changed fields (delta) and omits customThemes', async () => {
  const harness = createMockSocketHarness({
    theme: 'pearl-gray-calm',
    fontFamily: 'Cairo',
    fontWeight: 'normal',
    wallpaper: 'none',
    bubbleStyle: 'default',
    bannerUrl: 'https://cdn.example.com/banner.webp',
    logoUrl: 'https://cdn.example.com/logo.webp',
    customThemes: [
      { id: 'custom-1', name: 'ثيم خاص', colors: { appBg: '#111111' }, createdAt: 100 }
    ]
  });

  attachAppearanceAndMembershipHandlers(harness.mockSocket, harness.deps);

  const updateHandler = harness.handlers.get('updateGlobalAppearance');
  assert.ok(updateHandler);

  // 1) Change only fontFamily -> emit strictly { fontFamily: 'Amiri' }
  let ack1: { ok?: boolean } = {};
  await updateHandler(
    {
      theme: 'pearl-gray-calm',
      fontFamily: 'Amiri',
      fontWeight: 'normal',
      wallpaper: 'none',
      bubbleStyle: 'default',
      bannerUrl: 'https://cdn.example.com/banner.webp',
      logoUrl: 'https://cdn.example.com/logo.webp'
    },
    (res: { ok?: boolean }) => {
      ack1 = res;
    }
  );
  assert.equal(ack1.ok, true);
  assert.equal(harness.ioEmits.length, 1);
  assert.equal(harness.ioEmits[0].event, 'globalAppearanceUpdated');
  assert.deepEqual(harness.ioEmits[0].payload, { fontFamily: 'Amiri' });
  assert.equal('customThemes' in (harness.ioEmits[0].payload as Record<string, unknown>), false);

  // 2) No-op re-submit with identical values -> 0 new broadcasts, 0 extra saves
  const savesBeforeNoop = harness.getSaveCalls();
  let ack2: { ok?: boolean } = {};
  await updateHandler(
    {
      theme: 'pearl-gray-calm',
      fontFamily: 'Amiri',
      fontWeight: 'normal'
    },
    (res: { ok?: boolean }) => {
      ack2 = res;
    }
  );
  assert.equal(ack2.ok, true);
  assert.equal(harness.ioEmits.length, 1);
  assert.equal(harness.getSaveCalls(), savesBeforeNoop);

  // 3) Switch built-in theme -> emit { theme, activeThemeStyle } only
  await updateHandler({ theme: 'imperial-obsidian-gold' }, () => {});
  assert.equal(harness.ioEmits.length, 2);
  assert.deepEqual(harness.ioEmits[1].payload, {
    theme: 'imperial-obsidian-gold',
    activeThemeStyle: THEME_STYLES['imperial-obsidian-gold']
  });
});

test('saveCustomTheme and deleteCustomTheme emit incremental deltas instead of full customThemes', async () => {
  const existingCustomThemes = Array.from({ length: 30 }, (_, i) => ({
    id: `custom-${i}`,
    name: `قالب ${i}`,
    colors: { appBg: '#000000' },
    createdAt: 1000 - i
  }));
  const harness = createMockSocketHarness({
    theme: 'custom-0',
    fontFamily: 'Cairo',
    customThemes: existingCustomThemes
  });

  attachAppearanceAndMembershipHandlers(harness.mockSocket, harness.deps);
  const saveHandler = harness.handlers.get('saveCustomTheme');
  const deleteHandler = harness.handlers.get('deleteCustomTheme');
  assert.ok(saveHandler && deleteHandler);

  // Save a 31st custom theme with applyNow=true -> evicts custom-29, emits delta without customThemes array
  await saveHandler(
    {
      id: 'custom-new',
      name: 'قالب جديد',
      colors: { appBg: '#123456' },
      applyNow: true
    },
    () => {}
  );
  assert.equal(harness.ioEmits.length, 1);
  const savePayload = harness.ioEmits[0].payload as Record<string, unknown>;
  assert.equal('customThemes' in savePayload, false);
  assert.equal(savePayload.theme, 'custom-new');
  assert.equal(savePayload.customThemeDeleteId, 'custom-29');
  assert.equal((savePayload.customThemeUpsert as { id?: string })?.id, 'custom-new');

  // Delete active custom theme -> falls back to default pearl-gray-calm with activeThemeStyle delta
  await deleteHandler({ themeId: 'custom-new' }, () => {});
  assert.equal(harness.ioEmits.length, 2);
  const deleteActivePayload = harness.ioEmits[1].payload as Record<string, unknown>;
  assert.equal('customThemes' in deleteActivePayload, false);
  assert.deepEqual(deleteActivePayload, {
    customThemeDeleteId: 'custom-new',
    theme: DEFAULT_THEME_ID,
    activeThemeStyle: THEME_STYLES[DEFAULT_THEME_ID]
  });

  // Delete inactive custom theme -> emits only customThemeDeleteId
  await deleteHandler({ themeId: 'custom-0' }, () => {});
  assert.equal(harness.ioEmits.length, 3);
  assert.deepEqual(harness.ioEmits[2].payload, { customThemeDeleteId: 'custom-0' });

  // Evicting the currently active oldest custom theme (applyNow=false) resets theme + sends activeThemeStyle
  const activeEvictList = Array.from({ length: 30 }, (_, i) => ({
    id: `custom-${i}`,
    name: `قالب ${i}`,
    colors: { appBg: '#000000' },
    createdAt: 1000 - i
  }));
  const harnessEvict = createMockSocketHarness({
    theme: 'custom-29',
    fontFamily: 'Cairo',
    customThemes: activeEvictList
  });
  attachAppearanceAndMembershipHandlers(harnessEvict.mockSocket, harnessEvict.deps);
  const saveEvictHandler = harnessEvict.handlers.get('saveCustomTheme')!;
  await saveEvictHandler(
    {
      id: 'custom-31',
      name: 'قالب 31',
      colors: { appBg: '#654321' },
      applyNow: false
    },
    () => {}
  );
  assert.equal(harnessEvict.ioEmits.length, 1);
  const evictDelta = harnessEvict.ioEmits[0].payload as Record<string, unknown>;
  assert.equal(evictDelta.customThemeDeleteId, 'custom-29');
  assert.equal(evictDelta.theme, DEFAULT_THEME_ID);
  assert.deepEqual(evictDelta.activeThemeStyle, THEME_STYLES[DEFAULT_THEME_ID]);
});

test('updateFalconAssets emits only modified banner/logo/icon fields in globalAppearanceUpdated', async () => {
  const harness = createMockSocketHarness({
    theme: 'pearl-gray-calm',
    bannerUrl: 'https://cdn.example.com/old-banner.png',
    logoUrl: 'https://cdn.example.com/logo.png',
    appIconUrl: 'https://cdn.example.com/icon.png',
    customThemes: [{ id: 'c1', name: 'x', colors: { appBg: '#000' }, createdAt: 1 }]
  });

  attachEmblemsGiftsAndRolesHandlers(harness.mockSocket, {
    ...(harness.deps as unknown as Parameters<typeof attachEmblemsGiftsAndRolesHandlers>[1]),
    clientIp: '127.0.0.1',
    chatHistory: [],
    wallPosts: [],
    chatRooms: [],
    emblemsConfig: {
      items: DEFAULT_EMBLEMS,
      emojiSize: 'default',
      falconChatBanner: 'https://cdn.example.com/old-banner.png',
      falconAvatarIcon: 'https://cdn.example.com/logo.png',
      appIconUrl: 'https://cdn.example.com/icon.png'
    },
    getGeneralWelcomeSettings: () => ({ enabled: false, message: '', title: '' }),
    getRolesConfig: () => [],
    setRolesConfig: () => {},
    rolePermissions: {},
    sanitizeSafeGiftOrEmblemUrl: (u?: string | null) => String(u || ''),
    canUseLocalMediaFallback: () => true,
    toPublicMediaUrl: (u: string) => u,
    checkHttpRateLimitAsync: async () => true,
    getCurrentTimeString: () => '12:00',
    pruneRoomChatHistory: () => {},
    saveEmblems: async () => {},
    saveGeneralWelcome: () => {},
    saveRolesConfig: () => {},
    saveRolePermissions: () => {},
    saveHistory: () => {},
    saveWallPosts: () => {}
  });

  const falconHandler = harness.handlers.get('updateFalconAssets');
  assert.ok(falconHandler);

  await falconHandler(
    {
      falconChatBanner: 'https://cdn.example.com/new-banner.png',
      falconAvatarIcon: 'https://cdn.example.com/logo.png'
    },
    () => {}
  );

  const appearanceBroadcast = harness.ioEmits.find((e) => e.event === 'globalAppearanceUpdated');
  assert.ok(appearanceBroadcast, 'Expected globalAppearanceUpdated emission');
  assert.deepEqual(appearanceBroadcast.payload, {
    bannerUrl: 'https://cdn.example.com/new-banner.png'
  });
});

test('clientDeltaCache merges customThemeUpsert, customThemeDeleteId, and activeThemeStyle cleanly', () => {
  saveDeltaCachePatch({
    versions: { appearance: 'v1' },
    data: {
      globalAppearance: {
        theme: 'imperial-obsidian-gold',
        activeThemeId: 'imperial-obsidian-gold',
        activeThemeStyle: THEME_STYLES['imperial-obsidian-gold'],
        customThemes: [
          {
            id: 'c-keep',
            name: 'ثيم محفوظ',
            colors: { appBg: '#111111' } as never,
            createdAt: 10
          },
          {
            id: 'c-del',
            name: 'ثيم سيحذف',
            colors: { appBg: '#222222' } as never,
            createdAt: 20
          }
        ]
      }
    }
  });

  const afterDelta = saveDeltaCachePatch({
    data: {
      globalAppearance: {
        fontFamily: 'Amiri',
        customThemeUpsert: {
          id: 'c-added',
          name: 'ثيم مضاف',
          colors: { appBg: '#333333' } as never,
          createdAt: 30
        },
        customThemeDeleteId: 'c-del'
      }
    }
  });

  const savedApp = afterDelta.data.globalAppearance!;
  assert.equal(savedApp.fontFamily, 'Amiri');
  assert.equal(savedApp.theme, 'imperial-obsidian-gold');
  assert.deepEqual(
    (savedApp.customThemes || []).map((t) => t.id),
    ['c-added', 'c-keep']
  );
  assert.equal('customThemeUpsert' in savedApp, false);
  assert.equal('customThemeDeleteId' in savedApp, false);
  assert.equal(
    readDeltaCache().data.globalAppearance?.activeThemeStyle?.appBg,
    THEME_STYLES['imperial-obsidian-gold'].appBg
  );
});

test('themeStyles separates built-in 38-theme dictionary and loads individual themes lazily', async () => {
  const themeStylesSource = fs.readFileSync(path.join(process.cwd(), 'src/constants/themeStyles.ts'), 'utf8');
  // Must NOT statically import themeStylesMap
  assert.doesNotMatch(themeStylesSource, /^import\s+[^;]*from\s+['"]\.\/themeStylesMap['"]/m);
  assert.match(themeStylesSource, /import\(['"]\.\/themeStylesMap['"]\)/);

  // Default fallback style must always be cached
  assert.equal(hasCachedThemeStyle(DEFAULT_THEME_ID), true);
  assert.deepEqual(getCachedThemeStyle(DEFAULT_THEME_ID), DEFAULT_THEME_STYLE);

  // Registering an active theme caches only that theme
  registerThemeStyle('sunset-bronze', THEME_STYLES['sunset-bronze']);
  assert.equal(hasCachedThemeStyle('sunset-bronze'), true);

  // Fetching a theme on demand caches it cleanly via /api/theme-style/:id
  const prevWin = (globalThis as Record<string, unknown>).window;
  const prevFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  Object.defineProperty(globalThis, 'window', {
    value: { location: { origin: 'http://127.0.0.1:3000', protocol: 'http:', host: '127.0.0.1:3000' } },
    configurable: true,
    writable: true
  });
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requestedUrls.push(url);
    return new Response(
      JSON.stringify({
        success: true,
        id: 'emerald-gold-palace',
        style: THEME_STYLES['emerald-gold-palace']
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const loaded = await ensureThemeStyleLoaded('emerald-gold-palace');
    assert.deepEqual(loaded, THEME_STYLES['emerald-gold-palace']);
    assert.equal(hasCachedThemeStyle('emerald-gold-palace'), true);
    assert.equal(requestedUrls.length, 1);
    assert.match(requestedUrls[0], /\/api\/theme-style\/emerald-gold-palace$/);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWin === undefined) Reflect.deleteProperty(globalThis, 'window');
    else Object.defineProperty(globalThis, 'window', { value: prevWin, configurable: true, writable: true });
  }
});

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealth(baseUrl: string, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited prematurely with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.status === 200) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/health`);
}

test('Live server serves /api/theme-style/:id, activeThemeStyle in initial boot, and delta globalAppearanceUpdated over Socket.IO', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hassanpro-theme-delta-'));
  const uploadsDir = path.join(tmpDir, 'uploads');
  const backupsDir = path.join(tmpDir, 'backups');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxCli = path.resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');

  const serverProc = spawn(process.execPath, [tsxCli, 'server.ts'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      HOST: '127.0.0.1',
      DISABLE_HMR: 'true',
      DATA_DIR: tmpDir,
      UPLOADS_DIR: uploadsDir,
      BACKUPS_DIR: backupsDir,
      ALLOW_EPHEMERAL_LOCAL_FALLBACK: 'true',
      ADMIN_PASSWORD: 'TestAdminPassword123!',
      SESSION_SECRET: `theme-delta-secret-${crypto.randomBytes(8).toString('hex')}`,
      MONGODB_URI: '',
      MONGO_URL: '',
      CLOUD_REST_URL: '',
      REDIS_URL: '',
      GEMINI_API_KEY: ''
    }
  });

  const sockets: ClientSocket[] = [];
  t.after(async () => {
    for (const s of sockets) {
      try {
        s.disconnect();
      } catch {}
    }
    if (serverProc.exitCode === null) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
      if (serverProc.exitCode === null) serverProc.kill('SIGKILL');
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await waitForHealth(baseUrl, serverProc);

  // 1) Initial appearance endpoint includes activeThemeStyle for active built-in theme only
  const initRes = await fetch(`${baseUrl}/api/initial-appearance`);
  assert.equal(initRes.status, 200);
  const initData = (await initRes.json()) as {
    success: boolean;
    theme: string;
    activeThemeStyle?: Record<string, unknown>;
  };
  assert.equal(initData.success, true);
  assert.ok(initData.theme);
  assert.ok(initData.activeThemeStyle, 'Expected activeThemeStyle in /api/initial-appearance');
  assert.equal('themes' in initData, false);

  // 2) Single built-in theme endpoint
  const styleRes = await fetch(`${baseUrl}/api/theme-style/andalusian-jasmine-palace`);
  assert.equal(styleRes.status, 200);
  assert.match(styleRes.headers.get('cache-control') || '', /max-age=86400/);
  const styleJson = (await styleRes.json()) as { success: boolean; id: string; style: Record<string, unknown> };
  assert.equal(styleJson.success, true);
  assert.equal(styleJson.id, 'andalusian-jasmine-palace');
  assert.deepEqual(styleJson.style, THEME_STYLES['andalusian-jasmine-palace']);

  const notFoundRes = await fetch(`${baseUrl}/api/theme-style/nonexistent-theme-999`);
  assert.equal(notFoundRes.status, 404);

  const badReqRes = await fetch(`${baseUrl}/api/theme-style/bad$theme`);
  assert.equal(badReqRes.status, 400);

  // 3) Socket.IO delta broadcast verification with two clients
  const owner = createSocketClient(baseUrl, { transports: ['websocket'], reconnection: false, forceNew: true });
  const listener = createSocketClient(baseUrl, { transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(owner, listener);

  await Promise.all([
    new Promise<void>((res, rej) => {
      owner.once('connect', res);
      owner.once('connect_error', rej);
    }),
    new Promise<void>((res, rej) => {
      listener.once('connect', res);
      listener.once('connect_error', rej);
    })
  ]);

  const joinRoom = (sock: ClientSocket, username: string, loginType: 'visitor' | 'member', fp: string, password?: string) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`join timeout for ${username}`)), 6000);
      sock.once('loginSuccess', () => {
        clearTimeout(timer);
        resolve();
      });
      sock.once('loginError', (msg: string) => {
        clearTimeout(timer);
        reject(new Error(msg));
      });
      sock.emit('joinRoom', { username, room: 'الغرفة العامة', loginType, password, deviceFingerprint: fp });
    });

  await joinRoom(owner, 'admin', 'member', 'fp-owner-delta-1', 'TestAdminPassword123!');
  await joinRoom(listener, 'زائر-اختبار', 'visitor', 'fp-visitor-delta-2');

  const receivedDelta = new Promise<Record<string, unknown>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for globalAppearanceUpdated')), 5000);
    listener.once('globalAppearanceUpdated', (payload: Record<string, unknown>) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

  await new Promise<void>((resolve, reject) => {
    owner.emit('updateGlobalAppearance', { fontFamily: 'Tajawal' }, (ack: { ok?: boolean; error?: string }) => {
      if (ack?.ok) resolve();
      else reject(new Error(ack?.error || 'updateGlobalAppearance failed'));
    });
  });

  const payload = await receivedDelta;
  assert.deepEqual(payload, { fontFamily: 'Tajawal' });

  // 4) Lazy on-demand verification: initialRoster omits stories & membershipDesignCatalog while keeping versions
  const lazyClient = createSocketClient(baseUrl, { transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(lazyClient);
  const initialRosterPromise = new Promise<Record<string, unknown>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for initialRoster')), 5000);
    lazyClient.once('initialRoster', (data: Record<string, unknown>) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
  await new Promise<void>((res, rej) => {
    lazyClient.once('connect', res);
    lazyClient.once('connect_error', rej);
  });
  const initialRoster = await initialRosterPromise;
  assert.equal('stories' in initialRoster, false, 'initialRoster must not eagerly include stories');
  assert.equal(
    'membershipDesignCatalog' in initialRoster,
    false,
    'initialRoster must not eagerly include membershipDesignCatalog'
  );
  const initVersions = (initialRoster.versions || {}) as Record<string, string>;
  assert.ok(initVersions.stories, 'initialRoster.versions must expose stories hash for lazy checks');
  assert.ok(
    initVersions.membershipCatalog,
    'initialRoster.versions must expose membershipCatalog hash for lazy checks'
  );

  // On-demand getMembershipDesignCatalog returns catalog first, then NotModified on matching cachedVersion
  const catalogUpdatedPromise = new Promise<Record<string, unknown>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for membershipDesignCatalogUpdated')), 4000);
    lazyClient.once('membershipDesignCatalogUpdated', (cat: Record<string, unknown>) => {
      clearTimeout(timer);
      resolve(cat);
    });
  });
  lazyClient.emit('getMembershipDesignCatalog', {});
  const catPayload = await catalogUpdatedPromise;
  assert.ok(Array.isArray(catPayload.customFrames));

  const catalogNotModPromise = new Promise<{ version?: string }>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timed out waiting for membershipDesignCatalogNotModified')),
      4000
    );
    lazyClient.once('membershipDesignCatalogNotModified', (res: { version?: string }) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
  lazyClient.emit('getMembershipDesignCatalog', { cachedVersion: initVersions.membershipCatalog });
  const notModRes = await catalogNotModPromise;
  assert.equal(notModRes.version, initVersions.membershipCatalog);
});

test('getMembershipDesignCatalog emits NotModified when cachedVersion matches and Updated otherwise', () => {
  const harness = createMockSocketHarness({ theme: 'pearl-gray-calm' });
  attachAppearanceAndMembershipHandlers(harness.mockSocket, {
    ...harness.deps,
    getConfigVersionsSnapshot: () => ({ membershipCatalog: 'mc-ver-42' })
  });

  const handler = harness.handlers.get('getMembershipDesignCatalog');
  assert.ok(handler);

  handler({ cachedVersion: 'mc-ver-42' });
  assert.equal(harness.socketEmits.length, 1);
  assert.equal(harness.socketEmits[0].event, 'membershipDesignCatalogNotModified');
  assert.deepEqual(harness.socketEmits[0].payload, { version: 'mc-ver-42' });

  handler({ cachedVersion: 'mc-ver-old' });
  assert.equal(harness.socketEmits.length, 2);
  assert.equal(harness.socketEmits[1].event, 'membershipDesignCatalogUpdated');
});

