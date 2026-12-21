import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  RETENTION_HARD_CAPS,
  pruneOfflinePmQueue,
  evictOldestListBuckets,
  setBoundedLruMapEntry,
  addBoundedSetMapEntry,
  pruneBoundedPushSubscriptionsMap
} from '../server/utils/retentionAndMediaPolicy.ts';
import {
  registerMediaRefCollector,
  registerMediaDeleter,
  scheduleOrphanMediaCleanup,
  drainOrphanMediaCleanup,
  getPendingOrphanMediaCount
} from '../server/media/orphanMediaGc.ts';
import { registerBackupService } from '../server/http/backupRoutes.ts';
import {
  ACCOUNT_SCOPED_LOCAL_KEYS,
  clearAccountScopedLocalStorage
} from '../src/utils/storageKeys.ts';
import {
  PER_CHAT_PM_PIN_CAP,
  PER_CHAT_PM_PIN_PREFIX,
  getPerChatPmPinKey,
  hasPerChatPmPin,
  removePerChatPmPin,
  setPerChatPmPin,
  verifyPerChatPmPin
} from '../src/utils/pmPinStorage.ts';
import {
  cleanupLegacyBloatedLocalStorage,
  hydrateDeltaCacheFromIndexedDb,
  saveDeltaCachePatch
} from '../src/utils/clientDeltaCache.ts';

function createMockLocalStorage() {
  const store = new Map<string, string>();
  return {
    store,
    storage: {
      get length() {
        return store.size;
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null;
      },
      getItem(k: string) {
        return store.get(k) ?? null;
      },
      setItem(k: string, v: string) {
        store.set(k, String(v));
      },
      removeItem(k: string) {
        store.delete(k);
      },
      clear() {
        store.clear();
      }
    }
  };
}

function withMockBrowserGlobals<T>(
  localStore: ReturnType<typeof createMockLocalStorage>['storage'],
  fn: () => Promise<T> | T
): Promise<T> | T {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: localStore,
      addEventListener: () => {}
    },
    configurable: true,
    writable: true
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStore,
    configurable: true,
    writable: true
  });

  const restore = () => {
    if (prevWindow === undefined) Reflect.deleteProperty(globalThis, 'window');
    else Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
    if (prevLocalStorage === undefined) Reflect.deleteProperty(globalThis, 'localStorage');
    else Object.defineProperty(globalThis, 'localStorage', { value: prevLocalStorage, configurable: true, writable: true });
  };

  try {
    const out = fn();
    if (out && typeof (out as Promise<T>).then === 'function') {
      return (out as Promise<T>).finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test('Server retention helpers bound offline PM queues, evict oldest buckets, and enforce LRU UID cap', () => {
  const now = 1_750_000_000_000;
  const maxAgeMs = 10 * 24 * 60 * 60 * 1000;
  const queue = [
    { id: 'old-expired', timestamp: now - maxAgeMs - 5_000, mediaUrl: '/uploads/expired.webp' },
    { id: 'recent-1', timestamp: now - 5_000 },
    { id: 'recent-2', timestamp: now - 4_000 },
    { id: 'recent-3', timestamp: now - 3_000 },
    { id: 'recent-4', timestamp: now - 2_000 }
  ];

  const { kept, removed } = pruneOfflinePmQueue(queue, 3, maxAgeMs, now);
  assert.deepEqual(
    kept.map((m) => m.id),
    ['recent-2', 'recent-3', 'recent-4']
  );
  assert.deepEqual(
    removed.map((m) => m.id),
    ['old-expired', 'recent-1']
  );

  // Evict empty and oldest-activity buckets when Map exceeds maxBuckets
  const buckets = new Map<string, Array<{ id: string; timestamp?: number }>>([
    ['empty-pair', []],
    ['oldest-pair', [{ id: 'a1', timestamp: 1000 }]],
    ['middle-pair', [{ id: 'b1', timestamp: 2000 }]],
    ['newest-pair', [{ id: 'c1', timestamp: 3000 }]]
  ]);
  const evicted = evictOldestListBuckets(buckets, 2);
  assert.equal(buckets.has('empty-pair'), false);
  assert.equal(buckets.has('oldest-pair'), false);
  assert.equal(buckets.has('middle-pair'), true);
  assert.equal(buckets.has('newest-pair'), true);
  assert.equal(evicted.length, 1);
  assert.equal(evicted[0]?.key, 'oldest-pair');

  // LRU bounded Map keeps most recently touched entries up to cap
  const uidMap = new Map<string, string>();
  setBoundedLruMapEntry(uidMap, 'uid_1', 'alice', 3);
  setBoundedLruMapEntry(uidMap, 'uid_2', 'bob', 3);
  setBoundedLruMapEntry(uidMap, 'uid_3', 'carol', 3);
  // Touch uid_1 so uid_2 becomes oldest
  setBoundedLruMapEntry(uidMap, 'uid_1', 'alice', 3);
  setBoundedLruMapEntry(uidMap, 'uid_4', 'dave', 3);
  assert.equal(uidMap.size, 3);
  assert.equal(uidMap.has('uid_2'), false);
  assert.equal(uidMap.has('uid_1'), true);
  assert.equal(uidMap.has('uid_3'), true);
  assert.equal(uidMap.has('uid_4'), true);

  assert.ok(RETENTION_HARD_CAPS.OFFLINE_PM_PER_USER_CAP <= 100);
  assert.ok(RETENTION_HARD_CAPS.OFFLINE_PM_TOTAL_USERS_CAP <= 1000);
  assert.ok(RETENTION_HARD_CAPS.PRIVATE_CHAT_PAIRS_RAM_CAP <= 1000);
  assert.ok(RETENTION_HARD_CAPS.UID_TO_USERNAME_MAP_CAP <= 3000);
});

test('clientDeltaCache no longer writes dead chathassan_delta_versions_v1 key and deletes legacy copies', async () => {
  const { store, storage } = createMockLocalStorage();
  store.set('chathassan_delta_versions_v1', JSON.stringify({ versions: { emblems: 'old-v1' } }));
  store.set('chathassan_delta_cache_v1', JSON.stringify({ versions: { roles: 'r1' }, data: {}, updatedAt: 100 }));

  await withMockBrowserGlobals(storage, async () => {
    cleanupLegacyBloatedLocalStorage(true);
    assert.equal(store.has('chathassan_delta_versions_v1'), false);
    assert.equal(store.has('chathassan_delta_cache_v1'), false);

    await hydrateDeltaCacheFromIndexedDb(50);
    saveDeltaCachePatch({
      versions: { emblems: 'v99', rooms: 'v44' },
      data: {
        rooms: [{ id: 'general', name: 'الغرفة العامة', desc: 'ترحيب', isPasswordProtected: false, voiceLimit: 0, activeVoiceCount: 0 }]
      }
    });

    assert.equal(
      store.has('chathassan_delta_versions_v1'),
      false,
      'Dead chathassan_delta_versions_v1 must never be re-written to localStorage'
    );
  });
});

test('pmPinStorage caps per-chat PIN entries at PER_CHAT_PM_PIN_CAP via MRU eviction and clears on removal', async () => {
  const { store, storage } = createMockLocalStorage();

  await withMockBrowserGlobals(storage, async () => {
    const totalInserted = PER_CHAT_PM_PIN_CAP + 8;
    for (let i = 0; i < totalInserted; i++) {
      await setPerChatPmPin('hassan', `partner_${i}`, '1234');
    }

    const pinKeys = Array.from(store.keys()).filter((k) => k.startsWith(PER_CHAT_PM_PIN_PREFIX));
    assert.equal(pinKeys.length, PER_CHAT_PM_PIN_CAP);
    assert.equal(hasPerChatPmPin('hassan', 'partner_0'), false, 'Oldest per-chat PIN should be evicted');
    assert.equal(
      hasPerChatPmPin('hassan', `partner_${totalInserted - 1}`),
      true,
      'Newest per-chat PIN must remain retained'
    );

    const verified = await verifyPerChatPmPin('hassan', `partner_${totalInserted - 1}`, '1234');
    assert.equal(verified, true);

    removePerChatPmPin('hassan', `partner_${totalInserted - 1}`);
    assert.equal(store.has(getPerChatPmPinKey('hassan', `partner_${totalInserted - 1}`)), false);
  });
});

test('clearAccountScopedLocalStorage wipes all account-scoped keys and mic check drops sessionStorage duplication', () => {
  const { store, storage } = createMockLocalStorage();
  for (const key of ACCOUNT_SCOPED_LOCAL_KEYS) {
    store.set(key, '["demo"]');
  }
  store.set('hassanpro_master_volume', '80');

  withMockBrowserGlobals(storage, () => {
    clearAccountScopedLocalStorage();
    for (const key of ACCOUNT_SCOPED_LOCAL_KEYS) {
      assert.equal(store.has(key), false, `Expected ${key} to be cleared`);
    }
    assert.equal(store.get('hassanpro_master_volume'), '80', 'Device audio preferences must stay intact');
  });

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.doesNotMatch(appSrc, /sessionStorage\.setItem\(['"]ch_mic_checked['"]/);
  const micHookSrc = fs.readFileSync(path.join(process.cwd(), 'src/hooks/useVoiceMicController.ts'), 'utf8');
  assert.doesNotMatch(micHookSrc, /sessionStorage\.getItem\(['"]ch_mic_checked['"]/);
});

test('backupRoutes skips ephemeral disk snapshots in production without persistent disk while keeping direct export active', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hassanpro-backup-guard-'));
  const prevNodeEnv = process.env.NODE_ENV;
  const prevBackupsDir = process.env.BACKUPS_DIR;
  const prevRailwayVol = process.env.RAILWAY_VOLUME_MOUNT_PATH;
  const prevAllowEphemeral = process.env.ALLOW_EPHEMERAL_LOCAL_FALLBACK;

  process.env.NODE_ENV = 'production';
  delete process.env.BACKUPS_DIR;
  delete process.env.RAILWAY_VOLUME_MOUNT_PATH;
  delete process.env.ALLOW_EPHEMERAL_LOCAL_FALLBACK;

  const savedStore = new Map<string, unknown>([
    ['auto_backup_settings', { enabled: true, intervalHours: 24, retentionCount: 7, lastBackupAt: 0 }],
    [
      'backup_snapshots_meta',
      [
        {
          filename: 'hassanpro-backup-2026-01-01T00-00-00-abc123.json.gz',
          sizeBytes: 1234,
          createdAt: Date.now() - 86400_000,
          trigger: 'auto'
        }
      ]
    ]
  ]);

  const app = express();
  app.use(express.json());
  const svc = registerBackupService(app, {
    baseDir: tmpRoot,
    loadSync: <T>(key: string, def: T) => (savedStore.has(key) ? (savedStore.get(key) as T) : def),
    save: async (key: string, data: unknown) => {
      savedStore.set(key, data);
    },
    getExportSnapshotData: () => ({
      rooms: [],
      rolesConfig: [],
      rolePermissions: {},
      globalAppearance: {},
      chatShortcuts: [],
      serverSecurity: {},
      registeredMembers: {},
      wallPosts: []
    }),
    verifyAdminSession: () => ({ user: { username: 'admin' } }),
    isValidSameOriginMutation: () => true,
    logMonitorEvent: () => {}
  });
  svc.loadAutoBackupState();
  svc.scheduleAutoBackupLoop();

  const server = await new Promise<import('http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as import('net').AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const listRes = await fetch(`${baseUrl}/api/admin/backups`, {
      headers: { Authorization: 'Bearer fake-admin-tok' }
    });
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as {
      ok: boolean;
      diskPersistenceAvailable: boolean;
      settings: { enabled: boolean };
      snapshots: unknown[];
    };
    assert.equal(listData.diskPersistenceAvailable, false);
    assert.equal(listData.settings.enabled, false);
    assert.deepEqual(listData.snapshots, []);
    assert.deepEqual(savedStore.get('backup_snapshots_meta'), []);
    assert.equal(
      fs.existsSync(path.join(tmpRoot, 'backups')),
      false,
      'Should not create futile backups directory on ephemeral FS'
    );

    const runRes = await fetch(`${baseUrl}/api/admin/backups/run`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fake-admin-tok', 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(runRes.status, 400);

    const enableRes = await fetch(`${baseUrl}/api/admin/backups/settings`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fake-admin-tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true })
    });
    assert.equal(enableRes.status, 400);

    const exportRes = await fetch(`${baseUrl}/api/admin/backup-export`, {
      headers: { Authorization: 'Bearer fake-admin-tok' }
    });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.headers.get('content-type'), 'application/gzip');
    const buf = Buffer.from(await exportRes.arrayBuffer());
    assert.ok(buf.length > 20);
  } finally {
    svc.stopAutoBackupTimers();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevBackupsDir === undefined) delete process.env.BACKUPS_DIR;
    else process.env.BACKUPS_DIR = prevBackupsDir;
    if (prevRailwayVol === undefined) delete process.env.RAILWAY_VOLUME_MOUNT_PATH;
    else process.env.RAILWAY_VOLUME_MOUNT_PATH = prevRailwayVol;
    if (prevAllowEphemeral === undefined) delete process.env.ALLOW_EPHEMERAL_LOCAL_FALLBACK;
    else process.env.ALLOW_EPHEMERAL_LOCAL_FALLBACK = prevAllowEphemeral;
  }
});

test('addBoundedSetMapEntry bounds both Map keys and per-key Set values via LRU eviction', () => {
  const fpMap = new Map<string, Set<string>>();
  addBoundedSetMapEntry(fpMap, 'fp_1', 'acc_1', 3, 2);
  addBoundedSetMapEntry(fpMap, 'fp_1', 'acc_2', 3, 2);
  addBoundedSetMapEntry(fpMap, 'fp_1', 'acc_3', 3, 2);
  assert.deepEqual(Array.from(fpMap.get('fp_1') || []), ['acc_2', 'acc_3']);

  addBoundedSetMapEntry(fpMap, 'fp_2', 'bob', 3, 2);
  addBoundedSetMapEntry(fpMap, 'fp_3', 'carol', 3, 2);
  // Touch fp_1 so fp_2 becomes oldest and gets evicted when fp_4 is added
  addBoundedSetMapEntry(fpMap, 'fp_1', 'acc_2', 3, 2);
  addBoundedSetMapEntry(fpMap, 'fp_4', 'dave', 3, 2);

  assert.equal(fpMap.size, 3);
  assert.equal(fpMap.has('fp_2'), false);
  assert.equal(fpMap.has('fp_1'), true);
  assert.deepEqual(Array.from(fpMap.get('fp_1') || []), ['acc_3', 'acc_2']);
  assert.ok(RETENTION_HARD_CAPS.FINGERPRINT_MAP_CAP <= 5000);
  assert.ok(RETENTION_HARD_CAPS.IP_ACCOUNTS_MAP_CAP <= 2000);
});

test('pruneBoundedPushSubscriptionsMap expires stale entries and caps total users by recency', () => {
  const now = 1_800_000_000_000;
  const maxAgeMs = 90 * 24 * 60 * 60 * 1000;
  const subs = new Map<string, Array<{ endpoint: string; updatedAt?: number }>>([
    ['expired_user', [{ endpoint: 'https://push.example/1', updatedAt: now - maxAgeMs - 5_000 }]],
    ['empty_user', []],
    ['older_user', [{ endpoint: 'https://push.example/2', updatedAt: now - 20_000 }]],
    ['newer_user', [{ endpoint: 'https://push.example/3', updatedAt: now - 5_000 }]],
    ['newest_user', [{ endpoint: 'https://push.example/4', updatedAt: now - 1_000 }]]
  ]);

  const changed = pruneBoundedPushSubscriptionsMap(subs, 2, maxAgeMs, now);
  assert.equal(changed, true);
  assert.equal(subs.has('expired_user'), false);
  assert.equal(subs.has('empty_user'), false);
  assert.equal(subs.has('older_user'), false);
  assert.equal(subs.has('newer_user'), true);
  assert.equal(subs.has('newest_user'), true);
});

test('orphanMediaGc bounds pending destroy queue and drains safely while respecting active URLs', async () => {
  const deletedUrls: string[] = [];
  const activeUrl = '/uploads/still_in_use.webp';
  registerMediaRefCollector({
    getAllActiveUrls: () => new Set([activeUrl])
  });
  registerMediaDeleter(async (url) => {
    deletedUrls.push(url);
    return true;
  });

  // Drain anything left from prior code paths first
  await drainOrphanMediaCleanup(500);
  assert.equal(getPendingOrphanMediaCount(), 0);

  const overflowCount = RETENTION_HARD_CAPS.ORPHAN_MEDIA_QUEUE_CAP + 15;
  const batch: string[] = [activeUrl];
  for (let i = 0; i < overflowCount; i++) {
    batch.push(`/uploads/orphan_${i}.webp`);
  }
  scheduleOrphanMediaCleanup(batch);
  assert.equal(getPendingOrphanMediaCount(), RETENTION_HARD_CAPS.ORPHAN_MEDIA_QUEUE_CAP);

  const drainRes = await drainOrphanMediaCleanup(2000);
  assert.equal(drainRes.remaining, 0);
  assert.equal(getPendingOrphanMediaCount(), 0);
  assert.equal(deletedUrls.includes(activeUrl), false, 'Active URL must never be deleted');
  assert.ok(deletedUrls.includes(`/uploads/orphan_${overflowCount - 1}.webp`), 'Newest orphan URLs should be retained and deleted');
});

test('bot.ts and server.ts wire stale daily reply cleanup and shutdown orphan media drain', () => {
  const botSrc = fs.readFileSync(path.join(process.cwd(), 'bot.ts'), 'utf8');
  assert.match(botSrc, /consumeBotReplyBudget[\s\S]*oldestKey[\s\S]*!oldestKey\.startsWith\(todayPrefix\)/);
  assert.match(botSrc, /pruneStaleBotMaps[\s\S]*!k\.startsWith\(todayPrefix\)/);

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.match(serverSrc, /drainOrphanMediaCleanup\(1500\)/);
  assert.match(serverSrc, /pruneStalePushSubscriptions\(now\)/);
  assert.match(serverSrc, /RETENTION_HARD_CAPS\.FINGERPRINT_MAP_CAP/);
});
