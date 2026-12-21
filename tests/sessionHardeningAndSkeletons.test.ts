import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function createSwHarness(options?: { preSeededSession?: Record<string, unknown> | null; delayOpenMs?: number }) {
  const listeners = new Map<string, (evt: Record<string, unknown>) => void>();
  const storeData = new Map<string, Record<string, unknown>>();
  if (options?.preSeededSession) {
    storeData.set('active', options.preSeededSession);
  }

  let putCalls = 0;
  let deleteCalls = 0;
  const openOps: Array<() => void> = [];

  const mockIndexedDB = {
    open: () => {
      const req: Record<string, unknown> = {
        result: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null
      };
      const finishOpen = () => {
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => ({}),
          close: () => {},
          transaction: () => {
            const tx: Record<string, unknown> = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore: () => ({
                get: (key: string) => {
                  const getReq: Record<string, unknown> = {
                    result: storeData.get(key) || undefined,
                    onsuccess: null,
                    onerror: null
                  };
                  queueMicrotask(() => {
                    if (typeof getReq.onsuccess === 'function') getReq.onsuccess();
                    if (typeof tx.oncomplete === 'function') tx.oncomplete();
                  });
                  return getReq;
                },
                put: (value: Record<string, unknown>) => {
                  putCalls += 1;
                  storeData.set(String(value.key || 'active'), { ...value });
                  queueMicrotask(() => {
                    if (typeof tx.oncomplete === 'function') tx.oncomplete();
                  });
                },
                delete: (key: string) => {
                  deleteCalls += 1;
                  storeData.delete(key);
                  queueMicrotask(() => {
                    if (typeof tx.oncomplete === 'function') tx.oncomplete();
                  });
                }
              })
            };
            return tx;
          }
        };
        req.result = db;
        if (typeof req.onsuccess === 'function') req.onsuccess();
      };

      if (options?.delayOpenMs) {
        setTimeout(finishOpen, options.delayOpenMs);
      } else {
        openOps.push(finishOpen);
        queueMicrotask(finishOpen);
      }
      return req;
    },
    deleteDatabase: () => ({})
  };

  let bcInstance: { onmessage: ((ev: { data: Record<string, unknown> }) => void) | null } | null = null;
  class MockBroadcastChannel {
    onmessage: ((ev: { data: Record<string, unknown> }) => void) | null = null;
    constructor() {
      bcInstance = this;
    }
    postMessage() {}
    close() {}
  }

  const swSrc = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
  const selfObj: Record<string, unknown> = {
    location: { origin: 'https://hassan2031.onrender.com' },
    clients: {
      claim: async () => {},
      matchAll: async () => []
    },
    skipWaiting: () => {},
    addEventListener: (type: string, fn: (evt: Record<string, unknown>) => void) => {
      listeners.set(type, fn);
    },
    registration: {
      sync: { register: async () => {} },
      periodicSync: { register: async () => {} },
      showNotification: async () => {}
    }
  };

  const sandbox = {
    self: selfObj,
    indexedDB: mockIndexedDB,
    BroadcastChannel: MockBroadcastChannel,
    caches: {
      keys: async () => [],
      delete: async () => true,
      open: async () => ({
        keys: async () => [],
        match: async () => undefined,
        put: async () => {},
        delete: async () => true
      })
    },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }),
    URL,
    Response,
    Headers,
    Set,
    Map,
    Date,
    Promise,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask
  };

  vm.runInNewContext(swSrc, sandbox, { filename: 'public/sw.js' });

  const waitEvent = async (type: string, eventObj: Record<string, unknown>) => {
    const handler = listeners.get(type);
    assert.ok(handler, `SW handler ${type} must exist`);
    const pending: Array<Promise<unknown>> = [];
    handler({
      ...eventObj,
      waitUntil: (p: Promise<unknown>) => pending.push(Promise.resolve(p))
    });
    await Promise.all(pending);
  };

  return {
    waitEvent,
    storeData,
    getPutCalls: () => putCalls,
    getDeleteCalls: () => deleteCalls,
    getBc: () => bcInstance
  };
}

test('public/sw.js unconditionally deletes stale IDB session after SW restart and blocks queued writes after CLEAR_SESSION', async () => {
  // Simulate a fresh SW restart where a pre-seeded stale record exists on disk
  const harness = createSwHarness({
    preSeededSession: {
      key: 'active',
      hasActiveSession: true,
      username: 'StaleUser',
      room: 'الغرفة العامة',
      keepOnline: true
    }
  });

  // Immediately send CLEAR_SESSION BEFORE activate/read completes
  await harness.waitEvent('message', { data: { type: 'CLEAR_SESSION' } });
  assert.equal(harness.getDeleteCalls(), 1, 'CLEAR_SESSION must delete even without prior in-memory flag');
  assert.equal(harness.storeData.has('active'), false, 'Pre-seeded stale IDB record must be removed');

  // Race: queue APP_BACKGROUNDED write then immediately CLEAR_SESSION before IDB finishes
  const bgPromise = harness.waitEvent('message', {
    data: {
      type: 'APP_BACKGROUNDED',
      socketConnected: true,
      keepOnline: true,
      room: 'الغرفة العامة'
    }
  });
  const clearPromise = harness.waitEvent('message', { data: { type: 'CLEAR_SESSION' } });
  await Promise.all([bgPromise, clearPromise]);

  assert.equal(
    harness.storeData.has('active'),
    false,
    'Stale queued write before CLEAR_SESSION must not resurrect session in IDB'
  );
  assert.ok(harness.getDeleteCalls() >= 2, 'Each CLEAR_SESSION must invoke IDB delete');
});

test('public/sw.js handles BroadcastChannel CLEAR_SESSION and prevents stale session resurrection', async () => {
  const harness = createSwHarness({
    preSeededSession: {
      key: 'active',
      hasActiveSession: true,
      username: 'TabUser',
      room: 'الغرفة العامة',
      keepOnline: true
    }
  });

  const bc = harness.getBc();
  assert.ok(bc && typeof bc.onmessage === 'function', 'BroadcastChannel listener must be initialized');

  bc.onmessage({ data: { type: 'REGISTER_SESSION', username: 'TabUser', keepOnline: true, appVisible: false, socketConnected: false } });
  bc.onmessage({ data: { type: 'CLEAR_SESSION' } });

  await new Promise((r) => setTimeout(r, 30));
  assert.equal(harness.storeData.has('active'), false, 'BroadcastChannel CLEAR_SESSION must delete session and cancel queued write');
  assert.ok(harness.getDeleteCalls() >= 1);
});

test('LiveKit admin token and removeLiveKitParticipant enforce Twirp eviction safely without throwing', async () => {
  const {
    toLiveKitHttpBaseUrl,
    createLiveKitRoomAdminToken,
    createLiveKitRoomToken,
    removeLiveKitParticipant
  } = await import('../server/audio/sfuAdapter');

  assert.equal(toLiveKitHttpBaseUrl('wss://demo.livekit.cloud/'), 'https://demo.livekit.cloud');
  assert.equal(toLiveKitHttpBaseUrl('ws://localhost:7880'), 'http://localhost:7880');

  const prevUrl = process.env.LIVEKIT_URL;
  const prevKey = process.env.LIVEKIT_API_KEY;
  const prevSecret = process.env.LIVEKIT_API_SECRET;
  try {
    delete process.env.LIVEKIT_URL;
    delete process.env.LIVEKIT_API_KEY;
    delete process.env.LIVEKIT_API_SECRET;
    const unconfigured = await removeLiveKitParticipant({ roomName: 'room-1', identity: 'alice' });
    assert.deepEqual(unconfigured, { ok: false, skipped: true });

    process.env.LIVEKIT_URL = 'wss://hassan-test.livekit.cloud';
    process.env.LIVEKIT_API_KEY = 'APItestkey';
    process.env.LIVEKIT_API_SECRET = 'supersecretvalue1234567890';

    const roomTok = createLiveKitRoomToken({ roomName: 'room-1', identity: 'alice', canPublish: true });
    assert.ok(roomTok);
    const roomPayload = JSON.parse(Buffer.from(roomTok.token.split('.')[1], 'base64url').toString('utf8'));
    assert.equal(roomPayload.exp - roomPayload.nbf - 10, 7200, 'Default LiveKit room token TTL stays 7200s until auto-refresh exists');

    const adminTok = createLiveKitRoomAdminToken('room-1', 60);
    assert.ok(adminTok);
    assert.equal(adminTok.httpUrl, 'https://hassan-test.livekit.cloud');
    const adminPayload = JSON.parse(Buffer.from(adminTok.token.split('.')[1], 'base64url').toString('utf8'));
    assert.equal(adminPayload.video.room, 'room-1');
    assert.equal(adminPayload.video.roomAdmin, true);

    // 200 OK
    let capturedUrl = '';
    let capturedAuth = '';
    let capturedBody = '';
    const okRes = await removeLiveKitParticipant({
      roomName: 'room-1',
      identity: 'alice',
      fetchImpl: async (url, init) => {
        capturedUrl = String(url);
        capturedAuth = String((init?.headers as Record<string, string>)?.Authorization || '');
        capturedBody = String(init?.body || '');
        return new Response('{}', { status: 200 });
      }
    });
    assert.equal(okRes.ok, true);
    assert.equal(capturedUrl, 'https://hassan-test.livekit.cloud/twirp/livekit.RoomService/RemoveParticipant');
    assert.ok(capturedAuth.startsWith('Bearer '));
    assert.deepEqual(JSON.parse(capturedBody), { room: 'room-1', identity: 'alice' });

    // 404 participant not found -> treated as safe skip
    const notFoundRes = await removeLiveKitParticipant({
      roomName: 'room-1',
      identity: 'ghost',
      fetchImpl: async () => new Response('not found', { status: 404 })
    });
    assert.deepEqual(notFoundRes, { ok: true, skipped: true, status: 404 });

    // 500 server error -> ok: false without throwing
    const errRes = await removeLiveKitParticipant({
      roomName: 'room-1',
      identity: 'alice',
      fetchImpl: async () => new Response('boom', { status: 500 })
    });
    assert.equal(errRes.ok, false);
    assert.equal(errRes.status, 500);

    // Network exception -> ok: false without throwing
    const netRes = await removeLiveKitParticipant({
      roomName: 'room-1',
      identity: 'alice',
      fetchImpl: async () => {
        throw new Error('network down');
      }
    });
    assert.equal(netRes.ok, false);
    assert.equal(netRes.error, 'network down');
  } finally {
    if (prevUrl === undefined) delete process.env.LIVEKIT_URL;
    else process.env.LIVEKIT_URL = prevUrl;
    if (prevKey === undefined) delete process.env.LIVEKIT_API_KEY;
    else process.env.LIVEKIT_API_KEY = prevKey;
    if (prevSecret === undefined) delete process.env.LIVEKIT_API_SECRET;
    else process.env.LIVEKIT_API_SECRET = prevSecret;
  }
});

test('forceDisconnectUserSessions invokes removeLiveKitParticipant safely and AppDrawersHost renders skeletons for all 6 drawers', () => {
  const root = process.cwd();
  const sessionSvc = fs.readFileSync(path.join(root, 'server/security/sessionAndIdentityService.ts'), 'utf8');
  assert.match(sessionSvc, /removeLiveKitParticipant/);
  assert.match(sessionSvc, /evictedLiveKitKeys/);
  assert.match(sessionSvc, /WAITING_ROOM_ID/);

  const drawersSrc = fs.readFileSync(path.join(root, 'src/components/AppDrawersHost.tsx'), 'utf8');
  assert.equal(drawersSrc.includes('fallback={null}'), false, 'AppDrawersHost must not have fallback={null}');
  for (const variant of ['rooms', 'users', 'wall', 'pm', 'settings', 'profile']) {
    assert.ok(
      drawersSrc.includes(`<DrawerLoadingSkeleton variant="${variant}" isLightTheme={isLightTheme} />`),
      `Missing DrawerLoadingSkeleton for ${variant}`
    );
  }
  assert.match(drawersSrc, /lazyWithRetry/);
  assert.match(drawersSrc, /onClick=\{onCloseDrawer\}/);
});

test('VoiceNoteModule skips waveform decode on weak/saveData/2g connections and keeps preload=none', () => {
  const voiceSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/VoiceNoteModule.tsx'), 'utf8');
  assert.match(voiceSrc, /a\.preload\s*=\s*'none'/);
  assert.match(voiceSrc, /shouldSkipWaveformDecode\(getEffectiveQualityProfile\(\)\.effectiveMode,\s*navConn\)/);

  // Extract and verify pure helper logic directly
  const match = voiceSrc.match(/export function shouldSkipWaveformDecode\([\s\S]*?\n\}/);
  assert.ok(match, 'shouldSkipWaveformDecode helper must exist');
  const jsBody = match[0]
    .replace('export function shouldSkipWaveformDecode(', 'function shouldSkipWaveformDecode(')
    .replace(/effectiveMode\?:\s*string,/, 'effectiveMode,')
    .replace(/conn\?:\s*\{[^}]*\}\s*\|\s*null/, 'conn')
    .replace(/\):\s*boolean\s*\{/, ') {');
  const fn = vm.runInNewContext(`${jsBody}; shouldSkipWaveformDecode;`) as (
    effectiveMode?: string,
    conn?: { saveData?: boolean; effectiveType?: string } | null
  ) => boolean;

  assert.equal(fn('weak', null), true);
  assert.equal(fn('high', { saveData: true, effectiveType: '4g' }), true);
  assert.equal(fn('balanced', { effectiveType: 'slow-2g' }), true);
  assert.equal(fn('balanced', { effectiveType: '2g' }), true);
  assert.equal(fn('balanced', { effectiveType: '3g' }), false);
  assert.equal(fn('high', { saveData: false, effectiveType: '4g' }), false);
  assert.equal(fn('auto', null), false);
});

test('public/sw.js aborts in-flight heartbeat after CLEAR_SESSION without resurrecting session or broadcasting reconnect', async () => {
  const swSrc = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
  const listeners = new Map<string, (evt: Record<string, unknown>) => void>();
  const broadcasted: Array<Record<string, unknown>> = [];
  let resolveFetch!: (val: unknown) => void;

  const mockIndexedDB = {
    open: () => {
      const req: Record<string, unknown> = { result: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      queueMicrotask(() => {
        req.result = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => ({}),
          close: () => {},
          transaction: () => {
            const tx: Record<string, unknown> = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore: () => ({
                get: () => {
                  const g: Record<string, unknown> = { result: undefined, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    if (typeof g.onsuccess === 'function') g.onsuccess();
                    if (typeof tx.oncomplete === 'function') tx.oncomplete();
                  });
                  return g;
                },
                put: () => {
                  queueMicrotask(() => {
                    if (typeof tx.oncomplete === 'function') tx.oncomplete();
                  });
                },
                delete: () => {
                  queueMicrotask(() => {
                    if (typeof tx.oncomplete === 'function') tx.oncomplete();
                  });
                }
              })
            };
            return tx;
          }
        };
        if (typeof req.onsuccess === 'function') req.onsuccess();
      });
      return req;
    },
    deleteDatabase: () => ({})
  };

  class MockBc {
    postMessage(msg: Record<string, unknown>) {
      broadcasted.push(msg);
    }
    close() {}
  }

  vm.runInNewContext(swSrc, {
    self: {
      location: { origin: 'https://hassan2031.onrender.com' },
      clients: { claim: async () => {}, matchAll: async () => [] },
      skipWaiting: () => {},
      addEventListener: (t: string, fn: (e: Record<string, unknown>) => void) => listeners.set(t, fn),
      registration: { sync: { register: async () => {} }, periodicSync: { register: async () => {} } }
    },
    indexedDB: mockIndexedDB,
    BroadcastChannel: MockBc,
    caches: { keys: async () => [], delete: async () => true, open: async () => ({}) },
    fetch: () => new Promise((resolve) => { resolveFetch = resolve; }),
    URL,
    Response,
    Headers,
    Set,
    Map,
    Date,
    Promise,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask
  });

  const waitEvent = async (type: string, data: Record<string, unknown>, port?: { postMessage: (m: unknown) => void }) => {
    const h = listeners.get(type);
    assert.ok(h);
    const p: Array<Promise<unknown>> = [];
    h({ data, ports: port ? [port] : [], waitUntil: (pr: Promise<unknown>) => p.push(Promise.resolve(pr)) });
    await Promise.all(p);
  };

  await waitEvent('message', {
    type: 'REGISTER_SESSION',
    username: 'RaceUser',
    room: 'الغرفة العامة',
    keepOnline: true,
    socketConnected: true,
    appVisible: true,
    persistToIdb: false
  });

  let pingResult: Record<string, unknown> | null = null;
  const pingPromise = waitEvent(
    'message',
    { type: 'KEEP_ALIVE_PING', force: true, source: 'test-race' },
    { postMessage: (m) => { pingResult = m as Record<string, unknown>; } }
  );
  // Wait for fetch to be initiated
  await new Promise((r) => setTimeout(r, 15));
  await waitEvent('message', { type: 'CLEAR_SESSION' });
  resolveFetch({ ok: true, status: 200, json: async () => ({ ok: true, activeSocketAlive: false }) });
  await pingPromise;

  assert.equal((pingResult as Record<string, unknown> | null)?.abortedByLogout, true, 'Stale heartbeat must abort after CLEAR_SESSION');
  assert.equal(broadcasted.some((m) => m.type === 'SW_RECONNECT_SOCKET'), false, 'Stale heartbeat must not emit SW_RECONNECT_SOCKET');
});

test('forceDisconnectUserSessions evicts LiveKit on clean logout with excludeSocketId and preserves caller on excludeToken', async () => {
  const { forceDisconnectUserSessions } = await import('../server/security/sessionAndIdentityService');
  const { activeSessions, users, setServerIo, serverRuntimeHooks } = await import('../server/state/serverState');

  const prevUrl = process.env.LIVEKIT_URL;
  const prevKey = process.env.LIVEKIT_API_KEY;
  const prevSecret = process.env.LIVEKIT_API_SECRET;
  const prevFetch = globalThis.fetch;
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

  const mockIo = {
    sockets: { sockets: new Map() },
    to: () => ({ emit: () => {} }),
    emit: () => {}
  };
  setServerIo(mockIo as never);
  const origBroadcastSessions = serverRuntimeHooks.broadcastActiveSessionsUpdate;
  serverRuntimeHooks.broadcastActiveSessionsUpdate = () => {};

  process.env.LIVEKIT_URL = 'wss://hassan-evict.livekit.cloud';
  process.env.LIVEKIT_API_KEY = 'APIevictkey';
  process.env.LIVEKIT_API_SECRET = 'evictsecretvalue1234567890';
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body || '{}')) });
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  try {
    // Case 1: Clean logout passes excludeSocketId for the user's only socket (no excludeToken)
    activeSessions.set('tok_logout', {
      sessionToken: 'tok_logout',
      currentSocketId: 'sock_logout_1',
      user: { username: 'LogoutUser', room: 'الغرفة العامة' }
    } as never);
    users.push({ id: 'sock_logout_1', username: 'LogoutUser', room: 'الغرفة العامة', micSlot: null, isVoice: false } as never);

    forceDisconnectUserSessions({
      sessionToken: 'tok_logout',
      username: 'LogoutUser',
      excludeSocketId: 'sock_logout_1',
      event: 'forceLogout',
      bumpVersion: false,
      skipBroadcastSessions: true
    });
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(calls.length, 1, 'Clean logout with excludeSocketId must still evict user from LiveKit');
    assert.deepEqual(calls[0].body, { room: 'الغرفة العامة', identity: 'LogoutUser' });

    // Case 2: "Logout other devices" passes excludeToken -> must NOT evict caller's own room
    calls.length = 0;
    activeSessions.set('tok_keep', {
      sessionToken: 'tok_keep',
      currentSocketId: 'sock_keep',
      user: { username: 'MultiUser', room: 'غرفة أخرى' }
    } as never);
    activeSessions.set('tok_other', {
      sessionToken: 'tok_other',
      currentSocketId: 'sock_other',
      user: { username: 'MultiUser', room: 'غرفة ثانية' }
    } as never);
    users.push(
      { id: 'sock_keep', username: 'MultiUser', room: 'غرفة أخرى', micSlot: null, isVoice: false } as never,
      { id: 'sock_other', username: 'MultiUser', room: 'غرفة ثانية', micSlot: null, isVoice: false } as never
    );

    forceDisconnectUserSessions({
      username: 'MultiUser',
      excludeToken: 'tok_keep',
      excludeSocketId: 'sock_keep',
      event: 'forceLogout',
      bumpVersion: false,
      skipBroadcastSessions: true
    });
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(calls.length, 1, 'Logout other devices must evict only the terminated device room');
    assert.deepEqual(calls[0].body, { room: 'غرفة ثانية', identity: 'MultiUser' });
  } finally {
    activeSessions.delete('tok_logout');
    activeSessions.delete('tok_keep');
    activeSessions.delete('tok_other');
    for (let i = users.length - 1; i >= 0; i--) {
      if (['sock_logout_1', 'sock_keep', 'sock_other'].includes(users[i].id)) users.splice(i, 1);
    }
    serverRuntimeHooks.broadcastActiveSessionsUpdate = origBroadcastSessions;
    globalThis.fetch = prevFetch;
    if (prevUrl === undefined) delete process.env.LIVEKIT_URL;
    else process.env.LIVEKIT_URL = prevUrl;
    if (prevKey === undefined) delete process.env.LIVEKIT_API_KEY;
    else process.env.LIVEKIT_API_KEY = prevKey;
    if (prevSecret === undefined) delete process.env.LIVEKIT_API_SECRET;
    else process.env.LIVEKIT_API_SECRET = prevSecret;
  }
});

