import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BG_ASPECT_MAX_BYTES,
  BG_ASPECT_MAX_ENTRIES,
  IGNORED_USERS_LOCAL_CAP,
  IGNORED_USERS_LOCAL_MAX_BYTES,
  PM_FOLDER_LOCAL_CAP,
  PM_FOLDER_LOCAL_MAX_BYTES,
  STARRED_MESSAGES_LOCAL_CAP,
  STARRED_MESSAGES_LOCAL_MAX_BYTES,
  STARRED_TEXT_MAX_LEN,
  compactBgDimensionsEntries,
  compactStarredMessagesForStorage,
  compactStringListForStorage
} from '../src/utils/compactLocalStorage';
import { saveUserPrefs, loadUserPrefs } from '../src/utils/userPrefsStorage';

test('compactStarredMessagesForStorage enforces 20-item cap, 160-char truncation, field stripping, and <= 4KB limit', () => {
  const shortList = Array.from({ length: 65 }, (_, i) => ({
    id: `msg-${i}`,
    username: `user_${i}`,
    displayName: `user_${i}`,
    text: `رسالة محفوظة رقم ${i}`,
    time: '12:30',
    extraMediaPayload: 'x'.repeat(2000)
  }));
  const shortCompacted = compactStarredMessagesForStorage(shortList);
  assert.equal(shortCompacted.length, 20);
  assert.ok(JSON.stringify(shortCompacted).length <= STARRED_MESSAGES_LOCAL_MAX_BYTES);
  for (const item of shortCompacted) {
    assert.equal('extraMediaPayload' in item, false);
    assert.equal('displayName' in item, false, 'Redundant identical displayName should be omitted');
  }

  const hugeList = Array.from({ length: 65 }, (_, i) => ({
    id: `msg-${i}`,
    username: `user_${i}`,
    displayName: `user_${i}`,
    text: 'أ'.repeat(300),
    time: '12:30'
  }));

  const compacted = compactStarredMessagesForStorage(hugeList);
  assert.ok(compacted.length > 0 && compacted.length <= STARRED_MESSAGES_LOCAL_CAP);
  assert.ok(JSON.stringify(compacted).length <= STARRED_MESSAGES_LOCAL_MAX_BYTES);
  for (const item of compacted) {
    assert.ok(item.text.length <= STARRED_TEXT_MAX_LEN);
  }

  // Byte budget still enforced when IDs/usernames are near max length
  const denseList = Array.from({ length: 20 }, (_, i) => ({
    id: `id-${String(i).padStart(2, '0')}-${'a'.repeat(70)}`,
    username: `u-${'b'.repeat(60)}`,
    displayName: `D-${'c'.repeat(60)}`,
    text: 't'.repeat(160),
    time: '2026-12-12 06:00'
  }));
  const denseCompacted = compactStarredMessagesForStorage(denseList);
  assert.ok(JSON.stringify(denseCompacted).length <= STARRED_MESSAGES_LOCAL_MAX_BYTES);
  assert.ok(denseCompacted.length > 0 && denseCompacted.length < 20);
});

test('compactBgDimensionsEntries enforces 80-entry cap, skips data URIs, and stays <= 4KB', () => {
  const entries: Array<[string, number]> = [
    ['data:image/png;base64,AAAA', 1.5],
    [`https://res.cloudinary.com/demo/image/upload/${'x'.repeat(300)}.webp`, 2.0]
  ];
  for (let i = 0; i < 150; i++) {
    entries.push([`https://res.cloudinary.com/demo/image/upload/v1/bg_${i}.webp`, 3.33333]);
  }

  const compacted = compactBgDimensionsEntries(entries);
  const keys = Object.keys(compacted);
  assert.ok(keys.length <= BG_ASPECT_MAX_ENTRIES);
  assert.ok(JSON.stringify(compacted).length <= BG_ASPECT_MAX_BYTES);
  assert.equal(compacted['data:image/png;base64,AAAA'], undefined);
  // Keeps newest entries
  assert.equal(compacted['https://res.cloudinary.com/demo/image/upload/v1/bg_149.webp'], 3.3333);
  assert.equal(compacted['https://res.cloudinary.com/demo/image/upload/v1/bg_0.webp'], undefined);
});

test('compactStringListForStorage deduplicates case-insensitively and enforces count and byte caps', () => {
  const raw = ['Alice', 'alice', '  Bob  ', '', 123, ...Array.from({ length: 120 }, (_, i) => `User_${i}_${'z'.repeat(40)}`)];
  const pmList = compactStringListForStorage(raw, PM_FOLDER_LOCAL_CAP, PM_FOLDER_LOCAL_MAX_BYTES);
  assert.ok(pmList.length <= PM_FOLDER_LOCAL_CAP);
  assert.ok(JSON.stringify(pmList).length <= PM_FOLDER_LOCAL_MAX_BYTES);
  assert.equal(pmList[0], 'Alice');
  assert.equal(pmList[1], 'Bob');

  const ignoredList = compactStringListForStorage(raw, IGNORED_USERS_LOCAL_CAP, IGNORED_USERS_LOCAL_MAX_BYTES);
  assert.ok(ignoredList.length <= IGNORED_USERS_LOCAL_CAP);
  assert.ok(JSON.stringify(ignoredList).length <= IGNORED_USERS_LOCAL_MAX_BYTES);
});

test('public/sw.js restricts font Cache Storage exclusively to core Cairo/Inter fonts', () => {
  const swSource = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
  const patternMatch = swSource.match(/isCoreFontAsset\s*=\s*([\s\S]*?);\s*if\s*\(isCoreFontAsset\)/);
  assert.ok(patternMatch, 'Expected isCoreFontAsset filter in public/sw.js');

  const coreRegexMatch = swSource.match(/\/\^\\\/fonts\\\/\(\?:cairo\|inter\)-\[a-z0-9_-\]\+\\\.woff2\$\/i/);
  assert.ok(coreRegexMatch, 'Expected core Cairo/Inter regex in public/sw.js');

  const coreFontRegex = /^\/fonts\/(?:cairo|inter)-[a-z0-9_-]+\.woff2$/i;
  const isCore = (p: string) => p === '/fonts/fonts.css' || coreFontRegex.test(p);

  assert.equal(isCore('/fonts/fonts.css'), true);
  assert.equal(isCore('/fonts/cairo-01.woff2'), true);
  assert.equal(isCore('/fonts/inter-09.woff2'), true);

  // Decorative fonts must bypass Service Worker Cache Storage
  assert.equal(isCore('/fonts/secondary-fonts.css'), false);
  assert.equal(isCore('/fonts/amiri.css'), false);
  assert.equal(isCore('/fonts/amiri-01.woff2'), false);
  assert.equal(isCore('/fonts/almarai-01.woff2'), false);
  assert.equal(isCore('/fonts/tajawal-01.woff2'), false);
  assert.equal(isCore('/fonts/aref-ruqaa-01.woff2'), false);
  assert.equal(isCore('/fonts/noto-naskh-arabic-01.woff2'), false);
});

test('userPrefsStorage strictly caps persisted preferences within 4.6 KB and strips data URIs', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevLocalStorage = (globalThis as Record<string, unknown>).localStorage;

  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); }
  };

  Object.defineProperty(globalThis, 'window', { value: { localStorage: mockStorage }, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: mockStorage, configurable: true, writable: true });

  try {
    saveUserPrefs({
      username: 'Tester',
      displayName: 'مختبر',
      avatarUrl: 'data:image/png;base64,' + 'A'.repeat(20000),
      wallpaper: 'https://res.cloudinary.com/demo/image/upload/' + 'w'.repeat(400),
      nameGradient: 'g'.repeat(4500)
    });
    const raw = store.get('hassanpro_user_prefs') || '';
    assert.ok(raw.length > 0 && raw.length <= 4600);
    const loaded = loadUserPrefs();
    assert.equal(loaded.avatarUrl, undefined);
    assert.equal(loaded.username, 'Tester');
  } finally {
    if (prevWindow === undefined) Reflect.deleteProperty(globalThis, 'window');
    else Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
    if (prevLocalStorage === undefined) Reflect.deleteProperty(globalThis, 'localStorage');
    else Object.defineProperty(globalThis, 'localStorage', { value: prevLocalStorage, configurable: true, writable: true });
  }
});

test('compaction helpers preserve non-matching displayName and safely handle corrupted non-array inputs', () => {
  const starred = compactStarredMessagesForStorage([
    {
      id: 'm1',
      username: 'hassan',
      displayName: 'حسان البرو',
      text: '',
      time: '06:00'
    },
    null,
    'corrupted'
  ]);
  assert.equal(starred.length, 1);
  assert.equal(starred[0]?.displayName, 'حسان البرو');

  assert.deepEqual(compactStarredMessagesForStorage(null as unknown as unknown[]), []);
  assert.deepEqual(compactStarredMessagesForStorage({} as unknown as unknown[]), []);
  assert.deepEqual(compactStringListForStorage(null as unknown as unknown[]), []);
  assert.deepEqual(compactStringListForStorage({ foo: 'bar' } as unknown as unknown[]), []);
});

test('bgDimensionsCache auto-compacts oversized legacy data on hydration and deletes invalid payloads', async () => {
  const store = new Map<string, string>();
  const legacyEntries: Record<string, number> = {};
  for (let i = 0; i < 150; i++) {
    legacyEntries[`https://res.cloudinary.com/demo/image/upload/v1/legacy_${i}.webp`] = 2.5;
  }
  store.set('hassan_member_bg_aspect_v1', JSON.stringify(legacyEntries));

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); }
  };
  Object.defineProperty(globalThis, 'window', { value: { localStorage: mockStorage }, configurable: true, writable: true });

  try {
    const mod = await import('../src/utils/bgDimensionsCache');
    const latest = mod.getCachedBgAspect('https://res.cloudinary.com/demo/image/upload/v1/legacy_149.webp');
    assert.equal(latest, 2.5);
    const evicted = mod.getCachedBgAspect('https://res.cloudinary.com/demo/image/upload/v1/legacy_0.webp');
    assert.equal(evicted, undefined);

    // Wait past the 200ms debounce so schedulePersist compacts localStorage in-place
    await new Promise((r) => setTimeout(r, 260));
    const persistedRaw = store.get('hassan_member_bg_aspect_v1') || '{}';
    const persistedParsed = JSON.parse(persistedRaw) as Record<string, number>;
    assert.ok(Object.keys(persistedParsed).length <= BG_ASPECT_MAX_ENTRIES);
    assert.ok(persistedRaw.length <= BG_ASPECT_MAX_BYTES);
  } finally {
    if (prevWindow === undefined) Reflect.deleteProperty(globalThis, 'window');
    else Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
  }
});

test('Wake RTT spikes do not oscillate Cloudinary avatar URLs or quality profile, while lazy voice decode & dynamic Socket auth stay active', async () => {
  const {
    markForegroundReturnForQualityEngine,
    reportSocketRttLatency,
    getEffectiveQualityProfile,
    setServerChatQualitySettings,
    setUserLocalWeakNetOverride,
    QUALITY_PRESET_TEMPLATES
  } = await import('../src/utils/networkQualityEngine');
  const { optimizeCloudinaryImageUrl } = await import('../src/utils/mediaUrl');

  setServerChatQualitySettings(QUALITY_PRESET_TEMPLATES.auto);
  setUserLocalWeakNetOverride('inherit');

  const sampleAvatar = 'https://res.cloudinary.com/demo/image/upload/v1700000001/avatars/user1.png';
  const sampleBanner = 'https://res.cloudinary.com/demo/image/upload/v1700000001/banners/banner1.png';
  const beforeAvatarUrl = optimizeCloudinaryImageUrl(sampleAvatar, { isAvatar: true });
  const beforeBannerUrl = optimizeCloudinaryImageUrl(sampleBanner, { maxWidth: 150 });

  // Single wake-up latency spike immediately after returning to foreground must be ignored
  markForegroundReturnForQualityEngine();
  reportSocketRttLatency(620);
  const afterWakeSpikeProfile = getEffectiveQualityProfile();
  const afterWakeSpikeAvatarUrl = optimizeCloudinaryImageUrl(sampleAvatar, { isAvatar: true });
  const afterWakeSpikeBannerUrl = optimizeCloudinaryImageUrl(sampleBanner, { maxWidth: 150 });
  assert.equal(afterWakeSpikeAvatarUrl, beforeAvatarUrl, 'Avatar URL must stay identical across wake RTT spikes');
  assert.equal(afterWakeSpikeBannerUrl, beforeBannerUrl, 'Banner/UI asset URL must stay identical across wake RTT spikes');
  assert.notEqual(afterWakeSpikeProfile.effectiveMode, 'weak');

  const root = process.cwd();
  const regSocketSrc = fs.readFileSync(path.join(root, 'src/services/registerChatSocketEvents.ts'), 'utf8');
  assert.match(regSocketSrc, /auth:\s*\(cb:\s*\([^)]+\)\s*=>\s*void\)\s*=>/);
  assert.doesNotMatch(regSocketSrc, /s\.emit\('syncChatConfig'/);

  const voiceSrc = fs.readFileSync(path.join(root, 'src/components/VoiceNoteModule.tsx'), 'utf8');
  assert.match(voiceSrc, /decodeRealWaveformOnDemand/);

  const swSrc = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  assert.match(swSrc, /isAlreadyLiveInForeground/);

  const serverSrc = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
  assert.match(serverSrc, /'\/uploads'[\s\S]{0,400}Cache-Control',\s*'public, max-age=86400'/);
  assert.doesNotMatch(serverSrc, /'\/uploads'[\s\S]{0,400}31536000,\s*immutable/);

  const loginSrc = fs.readFileSync(path.join(root, 'src/components/LoginScreen.tsx'), 'utf8');
  assert.match(loginSrc, /optimizeCloudinaryImageUrl\(falconAvatarIcon,\s*\{\s*isAvatar:\s*true/);
});

test('clientDeltaCache dehydrates built-in default emblems, strips volatile live telemetry, and suppresses no-op IDB write signatures', async () => {
  const {
    buildCompactIdbRecord,
    computeIdbWriteSignature,
    rehydrateEmblemsConfigFromIdb
  } = await import('../src/utils/clientDeltaCache');
  const {
    DEFAULT_EMBLEMS,
    DEFAULT_FALCON_AVATAR_ICON,
    DEFAULT_FALCON_CHAT_BANNER
  } = await import('../src/utils/emblemsSystem');

  const shiftedDefaults = DEFAULT_EMBLEMS.map((e, idx) => ({
    ...e,
    createdAt: 1700000000000 + idx
  }));
  const customEmblem = {
    id: 'custom-vip-1',
    type: 'gift' as const,
    title: 'Custom VIP',
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/custom.webp',
    createdAt: 1700000009999,
    createdBy: 'admin'
  };

  const rawState = {
    versions: {
      emblems: 'v10',
      rooms: 'v4',
      roomStats: 'live-123',
      recentLogins: 'live-456',
      registeredMembers: 'live-789'
    },
    data: {
      emblemsConfig: {
        items: [...shiftedDefaults, customEmblem],
        emojiSize: 'default' as const,
        falconChatBanner: DEFAULT_FALCON_CHAT_BANNER,
        falconAvatarIcon: DEFAULT_FALCON_AVATAR_ICON
      },
      rooms: [
        {
          id: 'general',
          name: 'الغرفة العامة',
          desc: 'ترحيب',
          activeVoiceCount: 7,
          membersCount: 42
        } as never
      ],
      roomStats: [
        { roomName: 'الغرفة العامة', totalMessages: 900, activeUsers: 42 } as never
      ],
      recentLogins: [
        { username: 'Visitor_1', displayName: 'زائر', timestamp: 1700000000000 } as never
      ]
    },
    updatedAt: 1000
  };

  const compactRecord = buildCompactIdbRecord(rawState);
  const serializedSize = JSON.stringify(compactRecord).length;
  assert.ok(serializedSize <= 5 * 1024, `Expected dehydrated IDB record <= 5 KB, got ${serializedSize} B`);
  assert.equal(compactRecord.data.roomStats, undefined);
  assert.equal(compactRecord.data.recentLogins, undefined);
  assert.equal(compactRecord.versions.roomStats, undefined);
  assert.equal(compactRecord.versions.recentLogins, undefined);
  assert.equal((compactRecord.versions as Record<string, unknown>).registeredMembers, undefined);
  assert.equal(compactRecord.data.rooms?.[0]?.activeVoiceCount, 0);
  assert.equal('membersCount' in (compactRecord.data.rooms?.[0] || {}), false);

  const rehydrated = rehydrateEmblemsConfigFromIdb(compactRecord.data.emblemsConfig);
  assert.ok(rehydrated);
  assert.equal(rehydrated.items.length, DEFAULT_EMBLEMS.length + 1);
  assert.equal(rehydrated.falconChatBanner, DEFAULT_FALCON_CHAT_BANNER);
  assert.equal(rehydrated.falconAvatarIcon, DEFAULT_FALCON_AVATAR_ICON);
  assert.ok(rehydrated.items.some((i) => i.id === 'custom-vip-1'));

  const changedVolatileCopy = buildCompactIdbRecord({
    ...rawState,
    versions: { ...rawState.versions, roomStats: 'live-999', recentLogins: 'live-888' },
    data: {
      ...rawState.data,
      rooms: [{ id: 'general', name: 'الغرفة العامة', desc: 'ترحيب', activeVoiceCount: 12, membersCount: 99 } as never]
    },
    updatedAt: 999999
  });
  assert.equal(computeIdbWriteSignature(compactRecord), computeIdbWriteSignature(changedVolatileCopy));
});

test('Service Worker suppresses redundant IDB writes and rejects oversized chunked responses without Content-Length', async () => {
  const vm = await import('node:vm');
  const swSource = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');

  let putCalls = 0;
  let storedValue: Record<string, unknown> | null = null;
  const deletedDatabases: string[] = [];
  const cachePuts: Array<{ cacheName: string; url: string }> = [];
  const listeners = new Map<string, (event: unknown) => void>();

  const mockDb = {
    objectStoreNames: { contains: () => true },
    transaction: (_storeName: string, mode: string) => {
      const tx: Record<string, unknown> = {
        objectStore: () => ({
          get: () => {
            const req: Record<string, unknown> = { result: storedValue };
            queueMicrotask(() => {
              if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
              if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
            });
            return req;
          },
          put: (val: Record<string, unknown>) => {
            if (mode === 'readwrite') {
              putCalls += 1;
              storedValue = val;
            }
            queueMicrotask(() => {
              if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
            });
          },
          delete: () => {
            storedValue = null;
            queueMicrotask(() => {
              if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
            });
          }
        })
      };
      return tx;
    },
    close() {}
  };

  const sandbox = {
    URL,
    Response,
    BroadcastChannel: class {
      postMessage() {}
      set onmessage(_fn: unknown) {}
    },
    indexedDB: {
      open: () => {
        const req: Record<string, unknown> = { result: mockDb };
        queueMicrotask(() => {
          if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
        });
        return req;
      },
      deleteDatabase: (name: string) => {
        deletedDatabases.push(name);
      }
    },
    caches: {
      keys: async () => [],
      delete: async () => true,
      open: async (cacheName: string) => ({
        keys: async () => [],
        match: async () => undefined,
        put: async (req: { url?: string } | string) => {
          cachePuts.push({ cacheName, url: typeof req === 'string' ? req : req.url || '' });
        },
        addAll: async () => {}
      })
    },
    fetch: async () => {
      const bigBody = 'x'.repeat(200 * 1024);
      return {
        ok: true,
        status: 200,
        type: 'basic',
        headers: { get: () => null },
        clone() {
          return this;
        },
        async arrayBuffer() {
          return new TextEncoder().encode(bigBody).buffer;
        }
      };
    },
    self: {
      location: { origin: 'https://chat.example.com' },
      clients: {
        matchAll: async () => [{ visibilityState: 'visible', postMessage() {} }],
        claim: async () => {}
      },
      skipWaiting: async () => {},
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        listeners.set(type, fn);
      }
    },
    setTimeout,
    clearTimeout,
    Promise,
    Set,
    Number,
    Boolean,
    String,
    Array,
    Object,
    Date
  };

  vm.runInNewContext(swSource, sandbox);

  const waitEvent = async (type: string, eventObj: Record<string, unknown>) => {
    const handler = listeners.get(type);
    assert.ok(handler, `Expected ${type} listener`);
    const pending: Array<Promise<unknown>> = [];
    handler({
      ...eventObj,
      waitUntil: (p: Promise<unknown>) => pending.push(Promise.resolve(p)),
      respondWith: (p: Promise<unknown>) => pending.push(Promise.resolve(p))
    });
    await Promise.all(pending);
  };

  await waitEvent('activate', {});
  assert.ok(deletedDatabases.includes('hassanpro_fp_db'));
  assert.ok(deletedDatabases.includes('chathassan_byte_budget_v1'));

  await waitEvent('message', {
    data: {
      type: 'REGISTER_SESSION',
      username: 'Guest_1',
      room: 'الغرفة العامة',
      keepOnline: true,
      socketConnected: true,
      appVisible: true,
      presenceState: 'online'
    }
  });
  assert.equal(putCalls, 1);

  await waitEvent('message', {
    data: {
      type: 'UPDATE_SESSION_PRESENCE',
      room: 'الغرفة العامة',
      socketConnected: true,
      appVisible: true
    }
  });
  await waitEvent('message', {
    data: {
      type: 'KEEP_ALIVE_PING',
      room: 'الغرفة العامة',
      socketConnected: true,
      appVisible: true,
      force: false
    }
  });
  assert.equal(putCalls, 1, 'Repeated matching presence/keepalive messages must not rewrite IndexedDB');

  // Chunked navigation response > 128 KB without Content-Length must NOT enter Cache Storage
  await waitEvent('fetch', {
    request: {
      method: 'GET',
      mode: 'navigate',
      url: 'https://chat.example.com/'
    }
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(cachePuts.length, 0);
});

test('Service Worker performs 0 IDB puts/deletes across 4 foreground login/logout cycles and only persists on background handoff', async () => {
  const vm = await import('node:vm');
  const swSource = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');

  let putCalls = 0;
  let deleteCalls = 0;
  let storedValue: Record<string, unknown> | null = null;
  const listeners = new Map<string, (event: unknown) => void>();

  const mockDb = {
    objectStoreNames: { contains: () => true },
    transaction: (_storeName: string, mode: string) => {
      const tx: Record<string, unknown> = {
        objectStore: () => ({
          get: () => {
            const req: Record<string, unknown> = { result: storedValue };
            queueMicrotask(() => {
              if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
              if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
            });
            return req;
          },
          put: (val: Record<string, unknown>) => {
            if (mode === 'readwrite') {
              putCalls += 1;
              storedValue = val;
            }
            queueMicrotask(() => {
              if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
            });
          },
          delete: () => {
            if (mode === 'readwrite') {
              deleteCalls += 1;
              storedValue = null;
            }
            queueMicrotask(() => {
              if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
            });
          }
        })
      };
      return tx;
    },
    close() {}
  };

  const sandbox = {
    URL,
    Response,
    BroadcastChannel: class {
      postMessage() {}
      set onmessage(_fn: unknown) {}
    },
    indexedDB: {
      open: () => {
        const req: Record<string, unknown> = { result: mockDb };
        queueMicrotask(() => {
          if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
        });
        return req;
      },
      deleteDatabase: () => {}
    },
    caches: {
      keys: async () => [],
      delete: async () => true,
      open: async () => ({
        keys: async () => [],
        match: async () => undefined,
        put: async () => {},
        addAll: async () => {}
      })
    },
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, activeSocketAlive: true })
    }),
    self: {
      location: { origin: 'https://chat.example.com' },
      clients: {
        matchAll: async () => [{ visibilityState: 'visible', postMessage() {} }],
        claim: async () => {}
      },
      skipWaiting: async () => {},
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        listeners.set(type, fn);
      }
    },
    setTimeout,
    clearTimeout,
    Promise,
    Set,
    Number,
    Boolean,
    String,
    Array,
    Object,
    Date
  };

  vm.runInNewContext(swSource, sandbox);

  const waitEvent = async (type: string, eventObj: Record<string, unknown>) => {
    const handler = listeners.get(type);
    assert.ok(handler);
    const pending: Array<Promise<unknown>> = [];
    handler({
      ...eventObj,
      waitUntil: (p: Promise<unknown>) => pending.push(Promise.resolve(p))
    });
    await Promise.all(pending);
  };

  await waitEvent('activate', {});

  // 4 full foreground login -> room update -> logout cycles must do ZERO IDB writes/deletes
  for (let i = 0; i < 4; i++) {
    await waitEvent('message', {
      data: {
        type: 'REGISTER_SESSION',
        username: `User_${i}`,
        room: 'الغرفة العامة',
        keepOnline: true,
        socketConnected: true,
        appVisible: true,
        persistToIdb: false
      }
    });
    await waitEvent('message', {
      data: {
        type: 'UPDATE_SESSION_PRESENCE',
        room: `Room_${i}`,
        socketConnected: true,
        appVisible: true,
        persistToIdb: false
      }
    });
    await waitEvent('message', {
      data: { type: 'CLEAR_SESSION' }
    });
  }

  assert.equal(putCalls, 0, 'Foreground login/logout cycles must not write to SW IndexedDB');
  assert.equal(
    deleteCalls,
    4,
    'Every CLEAR_SESSION/logout must unconditionally delete SW IndexedDB session'
  );

  // Now backgrounding with keepOnline: true MUST persist to IDB, and subsequent logouts MUST unconditionally delete
  await waitEvent('message', {
    data: {
      type: 'REGISTER_SESSION',
      username: 'BgUser',
      room: 'الغرفة العامة',
      keepOnline: true,
      socketConnected: true,
      appVisible: true,
      persistToIdb: false
    }
  });
  await waitEvent('message', {
    data: {
      type: 'APP_BACKGROUNDED',
      socketConnected: true,
      keepOnline: true,
      room: 'الغرفة العامة'
    }
  });
  assert.equal(putCalls, 1, 'Background handoff with keepOnline must persist session to SW IndexedDB');

  await waitEvent('message', { data: { type: 'CLEAR_SESSION' } });
  await waitEvent('message', { data: { type: 'CLEAR_SESSION' } });
  assert.equal(
    deleteCalls,
    6,
    'Every logout/CLEAR_SESSION must unconditionally execute IDB delete even across SW restarts'
  );
});

test('clientDeltaCache preserves customThemes across appearance patches, skips volatile feed in IDB, and canonicalizes key order', async () => {
  const {
    buildCompactIdbRecord,
    computeIdbWriteSignature,
    saveDeltaCachePatch,
    readDeltaCache
  } = await import('../src/utils/clientDeltaCache');

  const sigA = computeIdbWriteSignature({
    versions: { rooms: 'v1', appearance: 'v2' },
    data: { globalAppearance: { theme: 'pearl-gray-calm', fontFamily: 'Cairo', wallpaper: 'default' } },
    updatedAt: 100
  });
  const sigB = computeIdbWriteSignature({
    versions: { appearance: 'v2', rooms: 'v1' },
    data: { globalAppearance: { wallpaper: 'default', fontFamily: 'Cairo', theme: 'pearl-gray-calm' } },
    updatedAt: 999
  });
  assert.equal(sigA, sigB, 'Key ordering and updatedAt must not alter IDB write signature');

  saveDeltaCachePatch({
    versions: { appearance: 'v5', wall: 'w1', stories: 's1' },
    data: {
      globalAppearance: {
        theme: 'royal-gold',
        customThemes: [{ id: 'custom-1', name: 'مخصص' } as never]
      },
      wallPosts: [{ id: 'p1', username: 'u1', text: 'hello', timestamp: 1 } as never],
      stories: [{ id: 'st1', username: 'u1', mediaUrl: 'https://example.com/1.webp', timestamp: 1 } as never]
    }
  });

  // Subsequent /api/initial-appearance patch without customThemes must NOT erase customThemes
  saveDeltaCachePatch({
    data: {
      globalAppearance: {
        theme: 'royal-gold',
        fontFamily: 'Cairo'
      }
    }
  });

  const mem = readDeltaCache();
  assert.equal(mem.data.globalAppearance?.customThemes?.length, 1);
  assert.equal(mem.data.globalAppearance?.fontFamily, 'Cairo');
  assert.equal(mem.data.wallPosts?.length, 1);
  assert.equal(mem.data.stories?.length, 1);

  const idbRecord = buildCompactIdbRecord(mem);
  assert.equal(idbRecord.data.wallPosts, undefined, 'Volatile wallPosts must stay in RAM and stay out of IDB');
  assert.equal(idbRecord.data.stories, undefined, 'Volatile stories must stay in RAM and stay out of IDB');
  assert.equal(idbRecord.versions.wall, undefined);
  assert.equal(idbRecord.versions.stories, undefined);
});

test('Decorative fonts load strictly on selection, images stay sized, and retry caching stays bounded', async () => {
  const root = process.cwd();
  const fontLoaderSrc = fs.readFileSync(path.join(root, 'src/utils/fontLoader.ts'), 'utf8');
  assert.doesNotMatch(fontLoaderSrc, /ensureAllDecorativeFontsLoaded|secondary-fonts\.css/);

  const themeCenterSrc = fs.readFileSync(path.join(root, 'src/components/ThemeAndWallpaperCenter.tsx'), 'utf8');
  assert.doesNotMatch(themeCenterSrc, /ensureAllDecorativeFontsLoaded|معاينة كل الخطوط|onPointerEnter=\{\(\) => ensureFontLoaded|onFocus=\{\(\) => ensureFontLoaded/);

  const resilientImgSrc = fs.readFileSync(path.join(root, 'src/components/ResilientMediaImage.tsx'), 'utf8');
  assert.doesNotMatch(resilientImgSrc, /retry=\$\{retryNonce\}/);
  assert.match(resilientImgSrc, /retryNonce % 2 === 1[\s\S]*retry=1/);

  const modalsSrc = fs.readFileSync(path.join(root, 'src/components/AudioAlertsAndRevealModals.tsx'), 'utf8');
  assert.match(modalsSrc, /optimizeCloudinaryImageUrl\(data\.avatarUrl,\s*\{\s*isAvatar:\s*true/);
  assert.match(modalsSrc, /optimizeCloudinaryImageUrl\(micActionSlot\.slotUser\.avatarUrl/);

  const wallSrc = fs.readFileSync(path.join(root, 'src/components/WallDrawerPanel.tsx'), 'utf8');
  assert.match(wallSrc, /url:\s*getCloudinaryFullImageUrl\((?:rawWallImgUrl|post\.mediaUrl!)\)\s*\|\|\s*(?:rawWallImgUrl|post\.mediaUrl!)/);

  const bannerSrc = fs.readFileSync(path.join(root, 'src/components/RoomBannerCard.tsx'), 'utf8');
  assert.match(bannerSrc, /maxWidth:\s*640,\s*quality:\s*'eco'/);

  const { getYouTubeThumbnailUrl } = await import('../src/utils/youtube');
  assert.equal(getYouTubeThumbnailUrl('dQw4w9WgXcQ'), 'https://img.youtube.com/vi/dQw4w9WgXcQ/mqdefault.jpg');

  const swKeepAliveSrc = fs.readFileSync(path.join(root, 'src/utils/serviceWorkerKeepAlive.ts'), 'utf8');
  assert.match(swKeepAliveSrc, /persistToIdb/);

  const deltaCacheSrc = fs.readFileSync(path.join(root, 'src/utils/clientDeltaCache.ts'), 'utf8');
  const swSrc = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  const swVerMatch = swSrc.match(/SW_CACHE_VERSION\s*=\s*'([^']+)'/);
  assert.ok(swVerMatch?.[1], 'Expected SW_CACHE_VERSION in public/sw.js');
  assert.ok(
    deltaCacheSrc.includes(`name !== '${swVerMatch[1]}'`),
    `Expected clientDeltaCache cleanup to preserve ${swVerMatch[1]}`
  );
});

test('clientDeltaCache keeps membershipDesignCatalog in RAM only and strips it from IndexedDB payload', async () => {
  const { buildCompactIdbRecord, saveDeltaCachePatch, readDeltaCache } = await import(
    '../src/utils/clientDeltaCache'
  );

  saveDeltaCachePatch({
    versions: { appearance: 'v6', membershipCatalog: 'mc-123' },
    data: {
      membershipDesignCatalog: {
        customFrames: [{ id: 'cf-1', name: 'إطار', imageUrl: 'https://example.com/f.webp' } as never],
        customBgs: [{ id: 'cb-1', name: 'خلفية', imageUrl: 'https://example.com/b.webp', aspectRatio: 2.5 } as never],
        deletedPresetFrameIds: [],
        deletedPresetBgIds: []
      }
    }
  });

  const mem = readDeltaCache();
  assert.equal(mem.data.membershipDesignCatalog?.customFrames.length, 1);

  const idbRecord = buildCompactIdbRecord(mem);
  assert.equal(idbRecord.data.membershipDesignCatalog, undefined);
  assert.equal(Object.hasOwn(idbRecord.data, 'membershipDesignCatalog'), false);
  assert.equal(Object.hasOwn(idbRecord.data, 'wallPosts'), false);
  assert.equal(Object.hasOwn(idbRecord.data, 'stories'), false);
  assert.equal(Object.hasOwn(idbRecord.data, 'recentLogins'), false);
  assert.equal(Object.hasOwn(idbRecord.data, 'roomStats'), false);
  assert.equal((idbRecord.versions as Record<string, unknown>).membershipCatalog, undefined);
});




