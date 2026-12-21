import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import {
  buildDisconnectLeaveRoomMessage,
  shouldEmitDisconnectLeaveMessage
} from '../server/utils/disconnectLeaveMessage';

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

async function waitForServerReady(baseUrl: string, child: ChildProcess, timeoutMs = 25000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Session test server exited prematurely with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.status === 200) return;
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/health`);
}

function waitForEvent<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  predicate: (payload: T) => boolean = () => true,
  timeoutMs = 15000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for socket event "${event}" after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();

    const handler = (payload: T) => {
      try {
        if (!predicate(payload)) return;
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(payload);
      } catch (err) {
        clearTimeout(timer);
        socket.off(event, handler);
        reject(err);
      }
    };
    socket.on(event, handler);
  });
}

interface JoinSuccessData {
  cookieGrant?: string;
  user: {
    id: string;
    username: string;
    role?: string;
    room?: string;
    micSlot?: number | null;
    sessionToken?: string;
    presenceState?: string;
  };
}

async function connectAndJoin(
  baseUrl: string,
  payload: {
    username: string;
    loginType: 'visitor' | 'register' | 'member';
    password?: string;
    deviceFingerprint: string;
    room?: string;
  }
): Promise<{ socket: Socket; loginData: JoinSuccessData }> {
  const socket = createSocketClient(baseUrl, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    timeout: 8000
  });

  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Socket connect timeout')), 8000);
    t.unref?.();
    socket.once('connect', () => {
      clearTimeout(t);
      resolve();
    });
    socket.once('connect_error', (err) => {
      clearTimeout(t);
      reject(err);
    });
  });

  const loginPromise = Promise.race([
    waitForEvent<JoinSuccessData>(socket, 'loginSuccess'),
    waitForEvent<string>(socket, 'loginError').then((errMsg) => {
      throw new Error(`loginError for ${payload.username}: ${errMsg}`);
    })
  ]);

  socket.emit('joinRoom', {
    username: payload.username,
    room: payload.room || 'الغرفة العامة',
    loginType: payload.loginType,
    password: payload.password,
    deviceFingerprint: payload.deviceFingerprint
  });

  const loginData = await loginPromise;
  return { socket, loginData };
}

async function exchangeCookie(baseUrl: string, cookieGrant?: string): Promise<string> {
  assert.ok(cookieGrant, 'Expected cookieGrant on loginSuccess');
  const exchangeRes = await fetch(`${baseUrl}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: baseUrl },
    body: JSON.stringify({ grant: cookieGrant })
  });
  assert.equal(exchangeRes.status, 200);
  const setCookies = exchangeRes.headers.getSetCookie ? exchangeRes.headers.getSetCookie() : [];
  return setCookies.map((c) => c.split(';')[0]).join('; ');
}

test('Client/SW browser-close & presence sync guards are in place', () => {
  const root = process.cwd();
  const swSource = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  assert.match(swSource, /performPresenceClosing/);
  assert.match(swSource, /\/api\/presence-closing/);
  assert.match(swSource, /handleAppClosingCheck/);
  assert.match(swSource, /if\s*\(\s*clientsList\.length\s*===\s*0\s*\)/);

  const keepAliveHelper = fs.readFileSync(path.join(root, 'src/utils/serviceWorkerKeepAlive.ts'), 'utf8');
  assert.match(keepAliveHelper, /if\s*\(\s*mode\s*===\s*'closing'\s*\)/);
  assert.match(keepAliveHelper, /mode\s*===\s*'closing'\s*\?\s*'APP_CLOSING'\s*:\s*'APP_BACKGROUNDED'/);

  const registerChatSrc = fs.readFileSync(
    path.join(root, 'src/services/socket/registerMessagesAndPmSocketEvents.ts'),
    'utf8'
  );
  assert.match(registerChatSrc, /type\s*===\s*'leave'\s*\|\|\s*\(user\.presenceState\s*===\s*'offline'\s*&&\s*!user\.isBot\)/);

  const registerSocialSrc = fs.readFileSync(path.join(root, 'src/services/socket/registerSocialAndMediaSocketEvents.ts'), 'utf8');
  assert.match(registerSocialSrc, /type\s*===\s*'leave'\s*\|\|\s*\(user\.presenceState\s*===\s*'offline'\s*&&\s*!user\.isBot\)/);

  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /u\.presenceState\s*!==\s*'offline'\s*\|\|\s*Boolean\(u\.isBot\)/);

  const adminSecuritySrc = fs.readFileSync(path.join(root, 'src/components/admin/AdminSecurityTab.tsx'), 'utf8');
  assert.match(adminSecuritySrc, /offlineGraceSeconds\s*\?\?\s*60/);
});

test('disconnectLeaveMessage helper builds room-scoped notices and skips lobby/waiting/ghost', () => {
  assert.equal(shouldEmitDisconnectLeaveMessage({ room: 'الغرفة العامة', waitingRoomId: '__waiting_room__' }), true);
  assert.equal(shouldEmitDisconnectLeaveMessage({ room: 'خارج الغرف', waitingRoomId: '__waiting_room__' }), false);
  assert.equal(shouldEmitDisconnectLeaveMessage({ room: '__waiting_room__', waitingRoomId: '__waiting_room__' }), false);
  assert.equal(shouldEmitDisconnectLeaveMessage({ room: 'الغرفة العامة', wasWaiting: true, waitingRoomId: '__waiting_room__' }), false);
  assert.equal(shouldEmitDisconnectLeaveMessage({ room: 'الغرفة العامة', isGhost: true, waitingRoomId: '__waiting_room__' }), false);

  const netMsg = buildDisconnectLeaveRoomMessage({
    user: { username: 'Ali', displayName: 'علي', room: 'السعودية' },
    reason: 'offline_grace_expired',
    time: '07:30',
    timestamp: 1700000000000,
    waitingRoomId: '__waiting_room__'
  });
  assert.ok(netMsg);
  assert.equal(netMsg.room, 'السعودية');
  assert.equal(netMsg.badge, 'مغادرة 🚪');
  assert.match(netMsg.text, /غادر Ali الدردشة \(انقطع الاتصال\)/);

  const closeMsg = buildDisconnectLeaveRoomMessage({
    user: { username: 'Sara', room: 'الغرفة العامة' },
    reason: 'browser_close',
    time: '07:31',
    waitingRoomId: '__waiting_room__'
  });
  assert.ok(closeMsg);
  assert.equal(closeMsg.room, 'الغرفة العامة');
  assert.match(closeMsg.text, /غادر Sara الدردشة بإغلاق المتصفح/);
});

test('Session lifecycle: offlineGraceSeconds re-arming, browser close, duplicate login & dropped-packet logout', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hassanpro-session-life-'));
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
      SESSION_SECRET: `session-life-${crypto.randomBytes(8).toString('hex')}`,
      MONGODB_URI: '',
      MONGO_URL: '',
      CLOUD_REST_URL: '',
      REDIS_URL: '',
      GEMINI_API_KEY: ''
    }
  });

  const socketsToClose: Socket[] = [];

  try {
    await waitForServerReady(baseUrl, serverProc);

    const adminPass = 'SessionAdmin!2026';
    const claimRes = await fetch(`${baseUrl}/api/auth/claim-admin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: JSON.stringify({ username: 'admin', password: adminPass })
    });
    assert.equal(claimRes.status, 200);

    const adminJoin = await connectAndJoin(baseUrl, {
      username: 'admin',
      loginType: 'member',
      password: adminPass,
      deviceFingerprint: 'fp-session-admin'
    });
    const adminSock = adminJoin.socket;
    socketsToClose.push(adminSock);

    // Configure offlineGraceSeconds = 10s via Control Panel event updateServerSecurity
    const configUpdatedP = waitForEvent<{ offlineGraceSeconds?: number; micGraceSeconds?: number }>(
      adminSock,
      'serverSecurityUpdated',
      (cfg) => cfg?.offlineGraceSeconds === 10
    );
    adminSock.emit('updateServerSecurity', {
      offlineGraceSeconds: 10,
      micGraceSeconds: 8,
      awayDelaySeconds: 15,
      reconnectBannerDelaySeconds: 4
    });
    const syncedConfig = await configUpdatedP;
    assert.equal(syncedConfig.offlineGraceSeconds, 10);

    const baselineStats = (await (await fetch(`${baseUrl}/api/stats`)).json()) as { onlineUsers: number };
    const baselineOnline = baselineStats.onlineUsers;

    await t.test('1. Network drop marks gray suspended state during grace, reconnect before expiry preserves session/mic, and expiry auto-logs out cleanly', async () => {
      const graceJoin = await connectAndJoin(baseUrl, {
        username: 'GraceNetUser',
        loginType: 'register',
        password: 'Password123!',
        deviceFingerprint: 'fp-grace-net-user'
      });
      const sock = graceJoin.socket;
      socketsToClose.push(sock);
      const cookieHeader = await exchangeCookie(baseUrl, graceJoin.loginData.cookieGrant);

      // Occupy mic slot 1
      const micTakenP = waitForEvent<Array<{ slotNumber?: number; user?: { username?: string } | null }>>(
        adminSock,
        'micSlotsUpdated',
        (slots) => Array.isArray(slots) && slots.some((s) => s.slotNumber === 1 && s.user?.username === 'GraceNetUser')
      );
      sock.emit('takeMic', { slotNumber: 1 });
      await micTakenP;

      // Abrupt network drop must immediately broadcast gray suspended state without leave message
      let sawLeaveDuringGrace = false;
      const onMsgCheck = (m: { username?: string; text?: string }) => {
        if (m?.username === 'GraceNetUser' && m?.text?.includes('غادر')) {
          sawLeaveDuringGrace = true;
        }
      };
      adminSock.on('message', onMsgCheck);

      const suspendedPresenceP = waitForEvent<{ username?: string; state?: string; suspended?: boolean }>(
        adminSock,
        'userPresenceUpdated',
        (d) => d?.username === 'GraceNetUser' && d?.state === 'offline' && d?.suspended === true,
        5000
      );
      const suspendedRoomDeltaP = waitForEvent<{ type?: string; user?: { username?: string; presenceState?: string; isSuspendedReconnect?: boolean } }>(
        adminSock,
        'roomPresenceDelta',
        (d) =>
          d?.type === 'update' &&
          d?.user?.username === 'GraceNetUser' &&
          d?.user?.presenceState === 'offline' &&
          d?.user?.isSuspendedReconnect === true,
        5000
      );
      sock.disconnect();
      await Promise.all([suspendedPresenceP, suspendedRoomDeltaP]);
      assert.equal(sawLeaveDuringGrace, false, 'Temporary disconnect within offlineGraceSeconds must NOT emit leave message');

      // Reconnect BEFORE offlineGraceSeconds (10s) expires -> restores seamlessly with mic preserved
      const quickResumeSock = createSocketClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
        extraHeaders: {
          Cookie: cookieHeader
        }
      });
      socketsToClose.push(quickResumeSock);
      await waitForEvent(quickResumeSock, 'connect');
      const quickRestoredP = waitForEvent<JoinSuccessData>(quickResumeSock, 'sessionRestored');
      quickResumeSock.emit('restoreSession', {
        username: 'GraceNetUser',
        room: 'الغرفة العامة',
        deviceFingerprint: 'fp-grace-net-user',
        presenceState: 'online'
      });
      const quickRestored = await quickRestoredP;
      assert.equal(quickRestored.user.username, 'GraceNetUser');
      assert.equal(quickRestored.user.presenceState, 'online');
      assert.equal(quickRestored.user.micSlot, 1);
      adminSock.off('message', onMsgCheck);
      assert.equal(sawLeaveDuringGrace, false);

      // Now drop again and let offlineGraceSeconds (10s) expire -> must emit room leave, free mic, drop stats, and auto-logout
      quickResumeSock.disconnect();
      await new Promise((r) => setTimeout(r, 300));

      // Send a background /api/presence-heartbeat while disconnected
      const hbRes = await fetch(`${baseUrl}/api/presence-heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: cookieHeader
        },
        body: JSON.stringify({
          username: 'GraceNetUser',
          presenceState: 'away',
          room: 'الغرفة العامة',
          background: true,
          appVisible: false
        })
      });
      assert.equal(hbRes.status, 200);
      const hbJson = (await hbRes.json()) as { ok: boolean; activeSocketAlive?: boolean };
      assert.equal(hbJson.ok, true);
      assert.equal(hbJson.activeSocketAlive, false);

      const leaveMsgP = waitForEvent<{ room?: string; username?: string; text?: string }>(
        adminSock,
        'message',
        (m) => m?.username === 'GraceNetUser' && Boolean(m?.text?.includes('غادر GraceNetUser الدردشة')),
        16000
      );
      const leftRoomP = waitForEvent<{ type?: string; user?: { username?: string } }>(
        adminSock,
        'roomPresenceDelta',
        (d) => d?.type === 'leave' && d?.user?.username === 'GraceNetUser',
        16000
      );
      const micFreedP = waitForEvent<Array<{ slotNumber?: number; user?: { username?: string } | null }>>(
        adminSock,
        'micSlotsUpdated',
        (slots) => Array.isArray(slots) && slots.some((s) => s.slotNumber === 1 && !s.user),
        16000
      );
      await Promise.all([leaveMsgP, leftRoomP, micFreedP]);

      // Verify /api/stats does NOT count GraceNetUser as online
      const statsRes = await fetch(`${baseUrl}/api/stats`);
      const stats = (await statsRes.json()) as { onlineUsers: number };
      assert.equal(stats.onlineUsers, baselineOnline);

      // Verify expired grace auto-logged out the session (late restoreSession must fail)
      const expiredSock = createSocketClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
        extraHeaders: {
          Cookie: cookieHeader
        }
      });
      socketsToClose.push(expiredSock);
      await waitForEvent(expiredSock, 'connect');
      const restoreFailedP = waitForEvent<{ reason?: string }>(expiredSock, 'sessionRestoreFailed', () => true, 6000);
      expiredSock.emit('restoreSession', {
        username: 'GraceNetUser',
        room: 'الغرفة العامة',
        deviceFingerprint: 'fp-grace-net-user'
      });
      const failData = await restoreFailedP;
      assert.ok(failData.reason);
      expiredSock.disconnect();
    });

    await t.test('2. /api/presence-closing handles browser close fast (<4s) while page-refresh keepAlivePing cancels it', async () => {
      const closeJoin = await connectAndJoin(baseUrl, {
        username: 'BrowserCloseTester',
        loginType: 'register',
        password: 'Password123!',
        deviceFingerprint: 'fp-browser-close-tester'
      });
      const sock = closeJoin.socket;
      socketsToClose.push(sock);
      const cookieHeader = await exchangeCookie(baseUrl, closeJoin.loginData.cookieGrant);

      // Simulate accidental closing signal followed quickly by keepAlivePing (like F5 reload)
      const reloadCloseRes = await fetch(`${baseUrl}/api/presence-closing`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: cookieHeader
        },
        body: JSON.stringify({
          username: 'BrowserCloseTester',
          sessionToken: closeJoin.loginData.user.sessionToken,
          room: 'الغرفة العامة',
          reason: 'page_reload'
        })
      });
      assert.equal(reloadCloseRes.status, 200);
      sock.emit('keepAlivePing');

      // Wait > 3s and verify user stayed online
      await new Promise((r) => setTimeout(r, 3200));
      const statsDuringReload = await (await fetch(`${baseUrl}/api/stats`)).json() as { onlineUsers: number };
      assert.equal(statsDuringReload.onlineUsers, baselineOnline + 1);

      // Now simulate actual browser close: disconnect + /api/presence-closing -> offline immediately
      const leaveMsgP = waitForEvent<{ room?: string; username?: string; text?: string }>(
        adminSock,
        'message',
        (m) => m?.username === 'BrowserCloseTester' && Boolean(m?.text?.includes('غادر BrowserCloseTester الدردشة بإغلاق المتصفح')),
        5000
      );
      const leaveP = waitForEvent<{ type?: string; user?: { username?: string } }>(
        adminSock,
        'roomPresenceDelta',
        (d) => d?.type === 'leave' && d?.user?.username === 'BrowserCloseTester',
        5000
      );
      sock.disconnect();
      const finalCloseRes = await fetch(`${baseUrl}/api/presence-closing`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: cookieHeader
        },
        body: JSON.stringify({
          username: 'BrowserCloseTester',
          sessionToken: closeJoin.loginData.user.sessionToken,
          room: 'الغرفة العامة',
          reason: 'browser_close'
        })
      });
      assert.equal(finalCloseRes.status, 200);
      const finalCloseData = (await finalCloseRes.json()) as { ok?: boolean; offlineNow?: boolean; scheduledClose?: boolean };
      assert.equal(finalCloseData.ok, true);
      assert.ok(finalCloseData.offlineNow || finalCloseData.scheduledClose, 'Expected offlineNow or scheduledClose');
      const [leaveMsg] = await Promise.all([leaveMsgP, leaveP]);
      assert.equal(leaveMsg.room, 'الغرفة العامة');
    });

    await t.test('3. Duplicate login disconnects old socket cleanly without spawning phantom grace timers that evict the new session', async () => {
      const firstLogin = await connectAndJoin(baseUrl, {
        username: 'DupLoginMember',
        loginType: 'register',
        password: 'Password123!',
        deviceFingerprint: 'fp-dup-member-1'
      });
      const sockA = firstLogin.socket;
      socketsToClose.push(sockA);

      // Occupy mic slot 2 on sockA
      const micOnAP = waitForEvent<Array<{ slotNumber?: number; user?: { username?: string } | null }>>(
        adminSock,
        'micSlotsUpdated',
        (slots) => Array.isArray(slots) && slots.some((s) => s.slotNumber === 2 && s.user?.username === 'DupLoginMember')
      );
      sockA.emit('takeMic', { slotNumber: 2 });
      await micOnAP;

      const forceLogoutP = waitForEvent<string>(sockA, 'forceLogout');
      const secondLogin = await connectAndJoin(baseUrl, {
        username: 'DupLoginMember',
        loginType: 'member',
        password: 'Password123!',
        deviceFingerprint: 'fp-dup-member-2'
      });
      const sockB = secondLogin.socket;
      socketsToClose.push(sockB);
      await forceLogoutP;

      // Take mic slot 2 on sockB and wait beyond offlineGraceSeconds (10s)
      const micOnBP = waitForEvent<Array<{ slotNumber?: number; user?: { username?: string } | null }>>(
        adminSock,
        'micSlotsUpdated',
        (slots) => Array.isArray(slots) && slots.some((s) => s.slotNumber === 2 && s.user?.username === 'DupLoginMember')
      );
      sockB.emit('takeMic', { slotNumber: 2 });
      await micOnBP;

      let sockBEvicted = false;
      adminSock.on('roomPresenceDelta', (d: { type?: string; user?: { username?: string } }) => {
        if (d?.type === 'leave' && d?.user?.username === 'DupLoginMember') {
          sockBEvicted = true;
        }
      });

      await new Promise((r) => setTimeout(r, 11500));
      assert.equal(sockBEvicted, false, 'Old socket disconnect in duplicate login must NOT trigger offline grace timer on active session');
      assert.equal(sockB.connected, true);

      const outP = waitForEvent(sockB, 'loggedOutSuccess');
      sockB.emit('explicitLogout', {});
      await outP;
      sockB.disconnect();
    });

    await t.test('4. HTTP /api/auth/logout with excludeSocketId marks socket for immediate purge even if explicitLogout packet is dropped', async () => {
      const dropJoin = await connectAndJoin(baseUrl, {
        username: 'DroppedLogoutPacket',
        loginType: 'register',
        password: 'Password123!',
        deviceFingerprint: 'fp-drop-logout-packet'
      });
      const sock = dropJoin.socket;
      socketsToClose.push(sock);
      const cookieHeader = await exchangeCookie(baseUrl, dropJoin.loginData.cookieGrant);

      const leaveP = waitForEvent<{ type?: string; user?: { username?: string } }>(
        adminSock,
        'roomPresenceDelta',
        (d) => d?.type === 'leave' && d?.user?.username === 'DroppedLogoutPacket',
        4000
      );

      const httpOut = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: cookieHeader,
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: JSON.stringify({ excludeSocketId: sock.id })
      });
      assert.equal(httpOut.status, 200);

      // Simulate client losing connection before emitting explicitLogout
      sock.disconnect();
      await leaveP;
    });

    await t.test('5. Network disconnect emits leave message ONLY in the user room and never in other rooms', async () => {
      const otherRoomObserver = await connectAndJoin(baseUrl, {
        username: 'SaudiObserver',
        loginType: 'visitor',
        deviceFingerprint: 'fp-saudi-observer',
        room: 'السعودية'
      });
      socketsToClose.push(otherRoomObserver.socket);

      const otherRoomReceivedLeave: Array<{ room?: string; username?: string; text?: string }> = [];
      otherRoomObserver.socket.on('message', (m: { room?: string; username?: string; text?: string }) => {
        if (m?.username === 'NetDropRoomOnly' && m?.text?.includes('غادر')) {
          otherRoomReceivedLeave.push(m);
        }
      });

      const netUser = await connectAndJoin(baseUrl, {
        username: 'NetDropRoomOnly',
        loginType: 'visitor',
        deviceFingerprint: 'fp-net-drop-room-only',
        room: 'الغرفة العامة'
      });
      socketsToClose.push(netUser.socket);

      const roomLeaveMsgP = waitForEvent<{ room?: string; username?: string; text?: string; badge?: string }>(
        adminSock,
        'message',
        (m) => m?.username === 'NetDropRoomOnly' && Boolean(m?.text?.includes('غادر NetDropRoomOnly الدردشة')),
        16000
      );

      netUser.socket.disconnect();
      const leaveMsg = await roomLeaveMsgP;
      assert.equal(leaveMsg.room, 'الغرفة العامة');
      assert.equal(leaveMsg.badge, 'مغادرة 🚪');
      assert.equal(otherRoomReceivedLeave.length, 0, 'Leave message must NOT be sent to other rooms');

      otherRoomObserver.socket.disconnect();
    });

    await t.test('6. Keep-Alive heartbeats preserve yellow away state in background and return to green online in foreground', async () => {
      const bgJoin = await connectAndJoin(baseUrl, {
        username: 'BgYellowTester',
        loginType: 'register',
        password: 'Password123!',
        deviceFingerprint: 'fp-bg-yellow-tester'
      });
      const sock = bgJoin.socket;
      socketsToClose.push(sock);
      const cookieHeader = await exchangeCookie(baseUrl, bgJoin.loginData.cookieGrant);

      const awayP = waitForEvent<{ username?: string; state?: string }>(
        adminSock,
        'userPresenceUpdated',
        (d) => d?.username === 'BgYellowTester' && d?.state === 'away',
        5000
      );
      sock.emit('keepAlivePing', {
        timestamp: Date.now(),
        background: true,
        keepOnline: true,
        presenceState: 'away'
      });
      await awayP;

      // Subsequent background heartbeat via HTTP /api/presence-heartbeat must keep yellow away state (not force green)
      const hbAwayRes = await fetch(`${baseUrl}/api/presence-heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: cookieHeader
        },
        body: JSON.stringify({
          username: 'BgYellowTester',
          keepOnline: true,
          presenceState: 'away',
          appVisible: false
        })
      });
      const hbAwayJson = (await hbAwayRes.json()) as { ok: boolean; presenceState?: string };
      assert.equal(hbAwayJson.ok, true);
      assert.equal(hbAwayJson.presenceState, 'away');

      // Returning to foreground restores green online state immediately
      const onlineP = waitForEvent<{ username?: string; state?: string }>(
        adminSock,
        'userPresenceUpdated',
        (d) => d?.username === 'BgYellowTester' && d?.state === 'online',
        5000
      );
      sock.emit('keepAlivePing', {
        timestamp: Date.now(),
        background: false,
        keepOnline: true,
        presenceState: 'online'
      });
      await onlineP;

      const outP = waitForEvent(sock, 'loggedOutSuccess');
      sock.emit('explicitLogout', {});
      await outP;
      sock.disconnect();
    });

    await t.test('7. Lobby-only (خارج الغرف) disconnect and explicitLogout emit NO room message and update lobby gray status', async () => {
      const lobbyObserver = createSocketClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        forceNew: true
      });
      socketsToClose.push(lobbyObserver);
      await waitForEvent(lobbyObserver, 'initialRoster');

      const outsideMessages: Array<{ username?: string; text?: string }> = [];
      adminSock.on('message', (m: { username?: string; text?: string }) => {
        if (m?.username === 'LobbyOnlyUser' && (m?.text?.includes('غادر') || m?.text?.includes('سجل'))) {
          outsideMessages.push(m);
        }
      });

      const lobbyJoin = await connectAndJoin(baseUrl, {
        username: 'LobbyOnlyUser',
        loginType: 'register',
        password: 'Password123!',
        deviceFingerprint: 'fp-lobby-only-user'
      });
      socketsToClose.push(lobbyJoin.socket);
      const leftToLobbyP = waitForEvent(lobbyJoin.socket, 'leftRoomSuccess', () => true, 5000);
      lobbyJoin.socket.emit('leaveRoom', { room: 'الغرفة العامة' });
      await leftToLobbyP;
      outsideMessages.length = 0;

      const lobbyRecentP = waitForEvent<Array<{ username?: string }>>(
        lobbyObserver,
        'recentLoginsUpdated',
        (list) => Array.isArray(list) && list.some((e) => e.username === 'LobbyOnlyUser'),
        5000
      );
      const offlineDotP = waitForEvent<{ username?: string; state?: string }>(
        adminSock,
        'userPresenceUpdated',
        (d) => d?.username === 'LobbyOnlyUser' && d?.state === 'offline',
        5000
      );
      const outP = waitForEvent(lobbyJoin.socket, 'loggedOutSuccess');
      lobbyJoin.socket.emit('explicitLogout', {});
      await Promise.all([lobbyRecentP, offlineDotP, outP]);
      await new Promise((r) => setTimeout(r, 250));
      assert.equal(outsideMessages.length, 0, 'explicitLogout from خارج الغرف must NOT emit any room message');
      lobbyJoin.socket.disconnect();
      lobbyObserver.disconnect();
    });

    await t.test('8. Admin panel restoreSession + keepAlivePing cancels pending browser_close timer and restores user back to chat room', async () => {
      const staffPass = 'PwaStaff!2026';
      const staffChatJoin = await connectAndJoin(baseUrl, {
        username: 'PwaReturnMember',
        loginType: 'register',
        password: staffPass,
        deviceFingerprint: 'fp-admin-pwa-return',
        room: 'السعودية'
      });
      socketsToClose.push(staffChatJoin.socket);
      const staffCookie = await exchangeCookie(baseUrl, staffChatJoin.loginData.cookieGrant);

      const closeNoticeMessages: Array<{ username?: string; text?: string }> = [];
      const observer = await connectAndJoin(baseUrl, {
        username: 'PwaObserver',
        loginType: 'visitor',
        deviceFingerprint: 'fp-pwa-observer',
        room: 'السعودية'
      });
      socketsToClose.push(observer.socket);
      observer.socket.on('message', (m: { username?: string; text?: string }) => {
        if (m?.username === 'PwaReturnMember' && m?.text?.includes('بإغلاق المتصفح')) {
          closeNoticeMessages.push(m);
        }
      });

      // Simulate browser/SW firing /api/presence-closing right as chat navigates to /admin
      const closingRes = await fetch(`${baseUrl}/api/presence-closing`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: staffCookie
        },
        body: JSON.stringify({ username: 'PwaReturnMember' })
      });
      assert.equal(closingRes.status, 200);

      // Admin panel socket connects quickly and restores with isAdminPanel: true
      const adminPanelSock = createSocketClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
        extraHeaders: { Cookie: staffCookie }
      });
      socketsToClose.push(adminPanelSock);
      await waitForEvent(adminPanelSock, 'connect');

      // Disconnect the old chat socket like a real same-window PWA navigation
      staffChatJoin.socket.disconnect();

      const adminPanelRestoredP = waitForEvent<{ user: { username: string }; room?: string }>(
        adminPanelSock,
        'sessionRestored'
      );
      adminPanelSock.emit('restoreSession', {
        room: 'السعودية',
        presenceState: 'online',
        deviceFingerprint: 'fp-admin-pwa-return',
        isIncognito: false,
        isAdminPanel: true
      });
      await adminPanelRestoredP;

      adminPanelSock.emit('keepAlivePing', { timestamp: Date.now(), source: 'admin-panel' });

      // Wait beyond the 2.5s browser_close timer window — session MUST still be alive
      await new Promise((r) => setTimeout(r, 2700));
      assert.equal(
        closeNoticeMessages.length,
        0,
        'browser_close must NOT fire once /admin panel restores session'
      );

      // Check /api/auth/session is still authenticated before returning to chat
      const authCheck = await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Cookie: staffCookie }
      });
      const authJson = (await authCheck.json()) as { authenticated?: boolean; username?: string };
      assert.equal(authJson.authenticated, true);
      assert.equal(authJson.username, 'PwaReturnMember');

      // Now user clicks "العودة للشات" -> /admin socket disconnects, chat socket connects and restores directly into السعوية
      adminPanelSock.disconnect();
      const returnChatSock = createSocketClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
        extraHeaders: { Cookie: staffCookie }
      });
      socketsToClose.push(returnChatSock);
      await waitForEvent(returnChatSock, 'connect');

      const returnedChatP = waitForEvent<{ user: { username: string; room?: string } }>(
        returnChatSock,
        'sessionRestored'
      );
      returnChatSock.emit('restoreSession', {
        username: 'PwaReturnMember',
        room: 'السعودية',
        deviceFingerprint: 'fp-admin-pwa-return',
        isIncognito: false,
        presenceState: 'online'
      });
      const returnedPayload = await returnedChatP;
      assert.equal(returnedPayload.user.username, 'PwaReturnMember');
      assert.equal(returnedPayload.user.room, 'السعودية');

      returnChatSock.disconnect();
      observer.socket.disconnect();
    });

    await t.test('9. pullMic does not pull mic from a user whose micSlot is null/undefined', async () => {
      const noMicUser = await connectAndJoin(baseUrl, {
        username: 'NoMicVisitor',
        loginType: 'visitor',
        deviceFingerprint: 'fp-nomic-visitor',
        room: 'الغرفة العامة'
      });
      socketsToClose.push(noMicUser.socket);

      let revoked = false;
      noMicUser.socket.on('micRevokedByAdmin', () => {
        revoked = true;
      });

      const pullResult = await new Promise<{ ok?: boolean; error?: string }>((resolve) => {
        adminSock.emit(
          'adminAction',
          { action: 'pullMic', targetUsername: 'NoMicVisitor' },
          (res: { ok?: boolean; error?: string }) => resolve(res || { ok: true })
        );
      });
      assert.equal(pullResult.ok, true);
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(revoked, false, 'pullMic must NOT emit micRevokedByAdmin when target is not on mic');

      noMicUser.socket.disconnect();
    });

    await t.test('10. Separate-tab /admin restoreSession, joinRoom(isAdminPanel), and disconnect never disrupt live chat session', async () => {
      const adminSessionCookie = await exchangeCookie(baseUrl, adminJoin.loginData.cookieGrant);
      let chatForcedLogout = false;
      let chatDisconnected = false;
      const chatLeaveNotices: string[] = [];

      const onForceLogout = () => {
        chatForcedLogout = true;
      };
      const onDisconnect = () => {
        chatDisconnected = true;
      };
      const onMessage = (m: { username?: string; text?: string }) => {
        if (m?.username === 'admin' && (m?.text?.includes('غادر') || m?.text?.includes('خروج'))) {
          chatLeaveNotices.push(m.text || '');
        }
      };

      adminSock.on('forceLogout', onForceLogout);
      adminSock.on('kickedByAdmin', onForceLogout);
      adminSock.on('disconnect', onDisconnect);
      adminSock.on('message', onMessage);

      // Tab 2 (/admin) opens and restores session via cookie with isAdminPanel: true
      const tab2RestoreSock = createSocketClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
        extraHeaders: { Cookie: adminSessionCookie }
      });
      socketsToClose.push(tab2RestoreSock);
      await waitForEvent(tab2RestoreSock, 'connect');

      const restoredP = waitForEvent<{ user: { username: string } }>(tab2RestoreSock, 'sessionRestored');
      tab2RestoreSock.emit('restoreSession', {
        room: 'الغرفة العامة',
        presenceState: 'online',
        deviceFingerprint: 'fp-admin-tab2',
        isIncognito: false,
        isAdminPanel: true
      });
      const restored = await restoredP;
      assert.equal(restored.user.username, 'admin');

      // Tab 2 (/admin) closes cleanly
      tab2RestoreSock.disconnect();
      await new Promise((r) => setTimeout(r, 250));

      assert.equal(chatForcedLogout, false, 'chat tab must NOT receive forceLogout when /admin restores or closes');
      assert.equal(chatDisconnected, false, 'chat tab socket must remain connected');
      assert.equal(chatLeaveNotices.length, 0, 'closing /admin tab must NOT emit leave notice in chat room');

      // Tab 3 (/admin) signs in manually with joinRoom + isAdminPanel: true
      const tab3LoginSock = createSocketClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        forceNew: true
      });
      socketsToClose.push(tab3LoginSock);
      await waitForEvent(tab3LoginSock, 'connect');

      const tab3LoginP = waitForEvent<JoinSuccessData>(tab3LoginSock, 'loginSuccess');
      tab3LoginSock.emit('joinRoom', {
        username: 'admin',
        password: adminPass,
        loginType: 'member',
        room: 'الغرفة العامة',
        deviceFingerprint: 'fp-admin-tab3',
        isAdminPanel: true
      });
      const tab3Joined = await tab3LoginP;
      assert.equal(tab3Joined.user.username, 'admin');
      tab3LoginSock.disconnect();
      await new Promise((r) => setTimeout(r, 250));

      assert.equal(chatForcedLogout, false, 'manual /admin login must NOT kick active chat session');
      assert.equal(chatDisconnected, false, 'chat tab socket must stay connected after manual /admin login');
      assert.equal(chatLeaveNotices.length, 0, 'manual /admin login/close must NOT emit leave notice');

      // Verify live chat socket in Tab 1 can still send & receive room messages uninterrupted
      const echoMsgP = waitForEvent<{ text?: string; username?: string }>(
        adminSock,
        'message',
        (m) => m?.username === 'admin' && m?.text === 'msg-still-alive-after-admin-tab',
        5000
      );
      adminSock.emit('chatMessage', {
        text: 'msg-still-alive-after-admin-tab'
      });
      await echoMsgP;

      adminSock.off('forceLogout', onForceLogout);
      adminSock.off('kickedByAdmin', onForceLogout);
      adminSock.off('disconnect', onDisconnect);
      adminSock.off('message', onMessage);
    });
  } finally {
    for (const s of socketsToClose) {
      try {
        s.disconnect();
      } catch {}
    }
    serverProc.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          serverProc.kill('SIGKILL');
        } catch {}
        resolve();
      }, 3000);
      serverProc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
