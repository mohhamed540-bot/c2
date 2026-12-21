import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import type { Message, PrivateMessage, WallPost } from '../src/types/chat.ts';
import {
  appendRoomMessageBounded,
  prependRoomHistoryPageBounded,
  editRoomMessageInPlace,
  deleteRoomMessageInPlace,
  reactRoomMessageInPlace,
  appendPrivateMessageBounded,
  prependPrivateHistoryPageBounded,
  editPrivateMessageInPlace,
  deletePrivateMessageInPlace,
  prependWallPostBounded,
  updateWallPostInPlace,
  deleteWallPostInPlace,
  mergeWallPostsPageBounded
} from '../src/utils/messageArrayUpdates.ts';
import { ChatRoomMessageRow } from '../src/components/ChatRoomMessageRow.tsx';
import { RoomMessageStream } from '../src/components/RoomMessageStream.tsx';
import { PrivateMessageRow } from '../src/components/PrivateMessageRow.tsx';
import { PmMessageStream } from '../src/components/PrivateChatDrawerPanel.tsx';
import { WallPostCard } from '../src/components/WallDrawerPanel.tsx';

function makeRoomMsg(id: string, overrides: Partial<Message> = {}): Message {
  return {
    id,
    username: 'alice',
    text: `text-${id}`,
    room: 'الغرفة العامة',
    time: '12:00',
    timestamp: 1_700_000_000_000,
    deliveryState: 'sent',
    ...overrides
  };
}

function makePm(id: string, overrides: Partial<PrivateMessage> = {}): PrivateMessage {
  return {
    id,
    fromId: 'id-alice',
    fromUsername: 'alice',
    toId: 'id-bob',
    toUsername: 'bob',
    text: `pm-${id}`,
    time: '12:00',
    timestamp: 1_700_000_000_000,
    deliveryState: 'sent',
    ...overrides
  };
}

function makeWallPost(id: string, overrides: Partial<WallPost> = {}): WallPost {
  return {
    id,
    username: 'alice',
    text: `post-${id}`,
    time: '12:00',
    timestamp: 1_700_000_000_000,
    likes: 0,
    commentsCount: 0,
    comments: [],
    deliveryState: 'sent',
    ...overrides
  };
}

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
      throw new Error(`Test server exited prematurely with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.status === 200) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/health`);
}

function waitForEvent<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  predicate: (payload: T) => boolean = () => true,
  timeoutMs = 8000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for socket event "${event}"`));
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

test('Unit: room bounded add/edit/delete/react/paginate preserve untouched references & enforce room bounds', () => {
  const m1 = makeRoomMsg('r1', { room: 'RoomA', timestamp: 100 });
  const m2 = makeRoomMsg('r2', { room: 'RoomA', timestamp: 200 });
  const mOther = makeRoomMsg('ro1', { room: 'RoomB', timestamp: 150 });
  const initial = [m1, m2, mOther];

  // Append within per-room bound = 3 -> keeps all
  const m3 = makeRoomMsg('r3', { room: 'RoomA', timestamp: 300 });
  const afterAppend1 = appendRoomMessageBounded(initial, m3, 3);
  assert.equal(afterAppend1.length, 4);
  assert.equal(afterAppend1[0], m1);
  assert.equal(afterAppend1[1], m2);
  assert.equal(afterAppend1[2], mOther);
  assert.equal(afterAppend1[3], m3);

  // Append 4th RoomA msg with limit = 3 -> evicts oldest RoomA (m1), preserves m2, mOther, m3 references
  const m4 = makeRoomMsg('r4', { room: 'RoomA', timestamp: 400 });
  const afterAppend2 = appendRoomMessageBounded(afterAppend1, m4, 3);
  assert.deepEqual(
    afterAppend2.map((m) => m.id),
    ['r2', 'ro1', 'r3', 'r4']
  );
  assert.equal(afterAppend2[0], m2);
  assert.equal(afterAppend2[1], mOther);
  assert.equal(afterAppend2[2], m3);
  assert.equal(afterAppend2[3], m4);

  // Duplicate id returns exact previous array reference
  assert.equal(appendRoomMessageBounded(afterAppend2, makeRoomMsg('r4', { room: 'RoomA' }), 3), afterAppend2);

  // Client temp ID reconciliation updates only matching temp entry
  const optimistic = makeRoomMsg('tmp-msg-1', { clientTempId: 'tmp-msg-1', deliveryState: 'queued', room: 'RoomA' });
  const withOpt = appendRoomMessageBounded(afterAppend2, optimistic, 4);
  const confirmed = makeRoomMsg('server-msg-5', { clientTempId: 'tmp-msg-1', room: 'RoomA' });
  const reconciled = appendRoomMessageBounded(withOpt, confirmed, 4);
  assert.equal(reconciled[0], m2);
  assert.equal(reconciled[1], mOther);
  assert.equal(reconciled[reconciled.length - 1].id, 'server-msg-5');
  assert.equal(reconciled[reconciled.length - 1].deliveryState, 'sent');

  // Edit in place: updates only target, sibling objects strictly ===, no-op returns prev
  const edited = editRoomMessageInPlace(afterAppend2, 'r3', 'updated-r3');
  assert.notEqual(edited, afterAppend2);
  assert.equal(edited[0], m2);
  assert.equal(edited[1], mOther);
  assert.equal(edited[3], m4);
  assert.equal(edited[2].text, 'updated-r3');
  assert.equal(edited[2].isEdited, true);
  assert.equal(editRoomMessageInPlace(edited, 'r3', 'updated-r3'), edited);

  // React in place: updates only target, no-op returns prev
  const reacted = reactRoomMessageInPlace(edited, 'r2', { '🔥': 2 }, { '🔥': ['alice', 'bob'] });
  assert.notEqual(reacted, edited);
  assert.equal(reacted[1], mOther);
  assert.equal(reacted[2], edited[2]);
  assert.equal(reacted[3], m4);
  assert.deepEqual(reacted[0].reactions, { '🔥': 2 });
  assert.equal(
    reactRoomMessageInPlace(reacted, 'r2', { '🔥': 2 }, { '🔥': ['alice', 'bob'] }),
    reacted
  );

  // Delete splice vs admin tombstone
  const tombstoned = deleteRoomMessageInPlace(reacted, {
    messageId: 'r3',
    showNotice: true,
    isAdminViewer: true,
    deletedBy: 'admin',
    deletedByRole: 'hassan'
  });
  assert.notEqual(tombstoned, reacted);
  assert.equal(tombstoned.length, reacted.length);
  assert.equal(tombstoned[0], reacted[0]);
  assert.equal(tombstoned[1], mOther);
  assert.equal(tombstoned[2].isDeleted, true);
  assert.equal(tombstoned[2].deletedBy, 'admin');
  assert.equal(
    deleteRoomMessageInPlace(tombstoned, {
      messageId: 'r3',
      showNotice: true,
      isAdminViewer: true,
      deletedBy: 'admin',
      deletedByRole: 'hassan'
    }),
    tombstoned
  );

  const spliced = deleteRoomMessageInPlace(reacted, { messageId: 'r3' });
  assert.deepEqual(
    spliced.map((m) => m.id),
    ['r2', 'ro1', 'r4']
  );
  assert.equal(spliced[0], reacted[0]);
  assert.equal(spliced[1], mOther);
  assert.equal(spliced[2], m4);
  assert.equal(deleteRoomMessageInPlace(spliced, { messageId: 'missing-id' }), spliced);

  // Prepend older page bounded (room limit 3 with 2 existing RoomA msgs -> capacity 1 older msg r1)
  const olderPage = [
    makeRoomMsg('r0', { room: 'RoomA', timestamp: 50 }),
    makeRoomMsg('r1', { room: 'RoomA', timestamp: 100 })
  ];
  const paged = prependRoomHistoryPageBounded(spliced, olderPage, 3, 'RoomA');
  assert.deepEqual(
    paged.map((m) => m.id),
    ['r1', 'r2', 'ro1', 'r4']
  );
  assert.equal(paged[1], reacted[0]);
  assert.equal(paged[2], mOther);
  assert.equal(paged[3], m4);
  // At capacity -> returns exact prev
  assert.equal(prependRoomHistoryPageBounded(paged, olderPage, 3, 'RoomA'), paged);
});

test('Unit: PM and Wall bounded updates preserve untouched references & enforce global bounds', () => {
  const pm1 = makePm('pm1', { timestamp: 100 });
  const pm2 = makePm('pm2', { timestamp: 200 });
  const pm3 = makePm('pm3', { timestamp: 300 });
  const pm4 = makePm('pm4', { timestamp: 400 });

  const pRes = appendPrivateMessageBounded([pm1, pm2, pm3], pm4, 3);
  assert.equal(pRes.changed, true);
  assert.deepEqual(
    pRes.next.map((p) => p.id),
    ['pm2', 'pm3', 'pm4']
  );
  assert.equal(pRes.next[0], pm2);
  assert.equal(pRes.next[1], pm3);
  assert.equal(pRes.next[2], pm4);
  const dupPm = appendPrivateMessageBounded(pRes.next, makePm('pm4'), 3);
  assert.equal(dupPm.changed, false);
  assert.equal(dupPm.next, pRes.next);

  const pmEdited = editPrivateMessageInPlace(pRes.next, 'pm3', 'edited-pm3');
  assert.equal(pmEdited.changed, true);
  assert.equal(pmEdited.next[0], pm2);
  assert.equal(pmEdited.next[2], pm4);
  assert.equal(pmEdited.next[1].text, 'edited-pm3');
  assert.equal(editPrivateMessageInPlace(pmEdited.next, 'pm3', 'edited-pm3').next, pmEdited.next);

  const pmDeleted = deletePrivateMessageInPlace(pmEdited.next, 'pm3');
  assert.equal(pmDeleted.changed, true);
  assert.deepEqual(
    pmDeleted.next.map((p) => p.id),
    ['pm2', 'pm4']
  );
  assert.equal(pmDeleted.next[0], pm2);
  assert.equal(pmDeleted.next[1], pm4);
  assert.equal(deletePrivateMessageInPlace(pmDeleted.next, 'missing-pm').next, pmDeleted.next);

  const pmPaged = prependPrivateHistoryPageBounded(pmDeleted.next, [makePm('pm0', { timestamp: 50 }), pm1], 3);
  assert.deepEqual(
    pmPaged.map((p) => p.id),
    ['pm1', 'pm2', 'pm4']
  );
  assert.equal(pmPaged[1], pm2);
  assert.equal(pmPaged[2], pm4);

  // Wall posts (newest-first prepends, bounded at limit)
  const w3 = makeWallPost('w3', { timestamp: 300 });
  const w2 = makeWallPost('w2', { timestamp: 200 });
  const w1 = makeWallPost('w1', { timestamp: 100 });
  const w4 = makeWallPost('w4', { timestamp: 400 });

  const wallAdded = prependWallPostBounded([w3, w2, w1], w4, 3);
  assert.equal(wallAdded.changed, true);
  assert.deepEqual(
    wallAdded.next.map((w) => w.id),
    ['w4', 'w3', 'w2']
  );
  assert.equal(wallAdded.next[0], w4);
  assert.equal(wallAdded.next[1], w3);
  assert.equal(wallAdded.next[2], w2);
  assert.equal(prependWallPostBounded(wallAdded.next, w4, 3).next, wallAdded.next);

  const wallUpdated = updateWallPostInPlace(wallAdded.next, makeWallPost('w3', { text: 'updated-w3', isEdited: true, timestamp: 300 }));
  assert.equal(wallUpdated.changed, true);
  assert.equal(wallUpdated.next[0], w4);
  assert.equal(wallUpdated.next[2], w2);
  assert.equal(wallUpdated.next[1].text, 'updated-w3');

  const wallDeleted = deleteWallPostInPlace(wallUpdated.next, 'w3');
  assert.equal(wallDeleted.changed, true);
  assert.deepEqual(
    wallDeleted.next.map((w) => w.id),
    ['w4', 'w2']
  );
  assert.equal(wallDeleted.next[0], w4);
  assert.equal(wallDeleted.next[1], w2);
  assert.equal(deleteWallPostInPlace(wallDeleted.next, 'missing-w').next, wallDeleted.next);

  const wallMerged = mergeWallPostsPageBounded(wallDeleted.next, [w1, makeWallPost('w0', { timestamp: 50 })], 3);
  assert.equal(wallMerged.changed, true);
  assert.deepEqual(
    wallMerged.next.map((w) => w.id),
    ['w4', 'w2', 'w1']
  );
  assert.equal(wallMerged.next[0], w4);
  assert.equal(wallMerged.next[1], w2);
});

test('Render Isolation: React.memo components, stable row keys without -idx, and zero full-page reloads', () => {
  const REACT_MEMO_TYPE = Symbol.for('react.memo');
  assert.equal((ChatRoomMessageRow as unknown as { $$typeof?: symbol }).$$typeof, REACT_MEMO_TYPE);
  assert.equal((RoomMessageStream as unknown as { $$typeof?: symbol }).$$typeof, REACT_MEMO_TYPE);
  assert.equal((PrivateMessageRow as unknown as { $$typeof?: symbol }).$$typeof, REACT_MEMO_TYPE);
  assert.equal((PmMessageStream as unknown as { $$typeof?: symbol }).$$typeof, REACT_MEMO_TYPE);
  assert.equal((WallPostCard as unknown as { $$typeof?: symbol }).$$typeof, REACT_MEMO_TYPE);

  const filesWithoutReload = [
    'src/hooks/useRoomAndMessageActions.ts',
    'src/hooks/useCallAndSocialActions.ts',
    'src/services/registerChatSocketEvents.ts',
    'src/services/socket/registerMessagesAndPmSocketEvents.ts',
    'src/services/socket/registerSessionAndAuthSocketEvents.ts'
  ];
  for (const rel of filesWithoutReload) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(
      /location\.reload\s*\(/.test(src),
      false,
      `${rel} must never call location.reload() during message mutations`
    );
  }

  const socialSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/socket/registerSocialAndMediaSocketEvents.ts'),
    'utf8'
  );
  const wallSectionMatch = socialSrc.match(/reg\.on\('wallMetaUpdated'[\s\S]*?reg\.on\('wallPostDeleted'[\s\S]*?\}\);/);
  assert.ok(wallSectionMatch, 'Expected wall post socket handlers in registerSocialAndMediaSocketEvents.ts');
  assert.equal(/location\.reload\s*\(/.test(wallSectionMatch[0]), false);

  const pmPanelSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/PrivateChatDrawerPanel.tsx'), 'utf8');
  assert.equal(
    pmPanelSrc.includes('msg-${pm.id}-${idx}'),
    false,
    'PrivateChatDrawerPanel must use stable msg-${pm.id} keys without array index suffix'
  );
  assert.equal(pmPanelSrc.includes('msg-${pm.id}'), true);

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.equal(
    appSrc.includes('privateMessages.length'),
    false,
    'App.tsx PM read-marking effect should depend on hasUnreadIncomingInActivePm rather than privateMessages.length'
  );
});

test('Integration: Room pin sync & PM edit/delete acks emit targeted delta updates without full reload', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hassanpro-msg-mut-'));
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
      SESSION_SECRET: `mut-secret-${crypto.randomBytes(8).toString('hex')}`,
      MONGODB_URI: '',
      MONGO_URL: '',
      CLOUD_REST_URL: '',
      REDIS_URL: '',
      GEMINI_API_KEY: '',
      ADMIN_PASSWORD: ''
    }
  });

  const logs: string[] = [];
  serverProc.stdout?.on('data', (chunk) => logs.push(String(chunk)));
  serverProc.stderr?.on('data', (chunk) => logs.push(String(chunk)));

  const socketsToClose: Socket[] = [];
  after(async () => {
    for (const s of socketsToClose) {
      try {
        s.disconnect();
      } catch {}
    }
    if (serverProc.exitCode === null) {
      serverProc.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const forceTimer = setTimeout(() => {
          if (serverProc.exitCode === null) serverProc.kill('SIGKILL');
          resolve();
        }, 4000);
        forceTimer.unref?.();
        serverProc.once('exit', () => {
          clearTimeout(forceTimer);
          resolve();
        });
      });
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  try {
    await waitForServerReady(baseUrl, serverProc);
  } catch (err) {
    throw new Error(`${(err as Error).message}\nServer logs:\n${logs.join('')}`, { cause: err });
  }

  const adminPassword = `HassanMut!${crypto.randomBytes(4).toString('hex')}`;
  const claimRes = await fetch(`${baseUrl}/api/auth/claim-admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: baseUrl },
    body: JSON.stringify({ password: adminPassword })
  });
  assert.equal(claimRes.status, 200);

  const openClient = async (): Promise<Socket> => {
    const sock = createSocketClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false
    });
    socketsToClose.push(sock);
    await waitForEvent(sock, 'connect');
    return sock;
  };

  const adminSock = await openClient();
  const memberSock = await openClient();

  const adminLoginPromise = waitForEvent<{ user?: { username: string; role: string } }>(adminSock, 'loginSuccess');
  adminSock.emit('joinRoom', {
    username: 'admin',
    room: 'الغرفة العامة',
    loginType: 'member',
    password: adminPassword,
    deviceFingerprint: 'fp-mut-admin-001'
  });
  const adminRes = await adminLoginPromise;
  assert.equal(adminRes.user?.role, 'hassan');

  const memberLoginPromise = waitForEvent<{ user?: { username: string } }>(memberSock, 'loginSuccess');
  memberSock.emit('joinRoom', {
    username: 'member_mut',
    room: 'الغرفة العامة',
    loginType: 'register',
    password: 'MemberMutPassword123!',
    deviceFingerprint: 'fp-mut-member-001'
  });
  const memberRes = await memberLoginPromise;
  assert.equal(memberRes.user?.username, 'member_mut');

  // 1) Room: send -> pin -> edit -> delete -> verify pinned sync + delta events
  const roomMsgPromise = waitForEvent<Message>(
    adminSock,
    'message',
    (m) => m.username === 'admin' && m.text === 'Original pinned room msg'
  );
  const sendAck = await new Promise<{ ok?: boolean; id?: string }>((resolve) => {
    adminSock.emit('chatMessage', { text: 'Original pinned room msg', clientTempId: 'tmp-room-1' }, resolve);
  });
  assert.equal(sendAck.ok, true);
  const createdRoomMsg = await roomMsgPromise;

  const pinMultiPromise = waitForEvent<Array<{ id: string; text: string }>>(
    memberSock,
    'roomPinnedMessagesUpdated',
    (arr) => Array.isArray(arr) && arr.some((p) => p.id === createdRoomMsg.id)
  );
  const pinAck = await new Promise<{ ok?: boolean }>((resolve) => {
    adminSock.emit('pinRoomMessage', { messageId: createdRoomMsg.id }, resolve);
  });
  assert.equal(pinAck.ok, true);
  const pinnedList1 = await pinMultiPromise;
  assert.equal(pinnedList1[0]?.text, 'Original pinned room msg');

  // Edit room message -> delta chatMessageEdited + synced roomPinnedMessagesUpdated
  const roomEditDeltaPromise = waitForEvent<{ messageId: string; newText: string }>(
    memberSock,
    'chatMessageEdited',
    (p) => p.messageId === createdRoomMsg.id
  );
  const pinEditSyncPromise = waitForEvent<Array<{ id: string; text: string }>>(
    memberSock,
    'roomPinnedMessagesUpdated',
    (arr) => Array.isArray(arr) && arr.some((p) => p.id === createdRoomMsg.id && p.text === 'Edited pinned room msg')
  );
  const editRoomAck = await new Promise<{ ok?: boolean }>((resolve) => {
    adminSock.emit('editChatMessage', { messageId: createdRoomMsg.id, newText: 'Edited pinned room msg' }, resolve);
  });
  assert.equal(editRoomAck.ok, true);
  assert.equal((await roomEditDeltaPromise).newText, 'Edited pinned room msg');
  const pinnedList2 = await pinEditSyncPromise;
  assert.equal(pinnedList2[0]?.text, 'Edited pinned room msg');

  // Delete room message -> delta chatMessageDeleted + pin cleared in roomPinnedMessagesUpdated
  const roomDelDeltaPromise = waitForEvent<{ messageId: string }>(
    memberSock,
    'chatMessageDeleted',
    (p) => p.messageId === createdRoomMsg.id
  );
  const pinDelSyncPromise = waitForEvent<Array<{ id: string }>>(
    memberSock,
    'roomPinnedMessagesUpdated',
    (arr) => Array.isArray(arr) && !arr.some((p) => p.id === createdRoomMsg.id)
  );
  const delRoomAck = await new Promise<{ ok?: boolean }>((resolve) => {
    adminSock.emit('deleteChatMessage', { messageId: createdRoomMsg.id }, resolve);
  });
  assert.equal(delRoomAck.ok, true);
  await roomDelDeltaPromise;
  const pinnedList3 = await pinDelSyncPromise;
  assert.equal(pinnedList3.length, 0);

  // 2) PM: send -> unauthorized edit ack false -> valid edit ack true + delta -> delete ack true + delta
  const pmDeliveredPromise = waitForEvent<PrivateMessage>(
    memberSock,
    'newPrivateMessage',
    (pm) => pm.fromUsername === 'admin' && pm.text === 'Hello PM'
  );
  adminSock.emit('privateMessage', { toUsername: 'member_mut', text: 'Hello PM', clientTempId: 'tmp-pm-1' });
  const createdPm = await pmDeliveredPromise;

  const badEditAck = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
    memberSock.emit('editPrivateMessage', { messageId: createdPm.id, newText: 'Tamper PM' }, resolve);
  });
  assert.equal(badEditAck.ok, false);

  const pmEditDeltaPromise = waitForEvent<{ messageId: string; newText: string }>(
    memberSock,
    'privateMessageEdited',
    (p) => p.messageId === createdPm.id
  );
  const goodEditAck = await new Promise<{ ok: boolean }>((resolve) => {
    adminSock.emit('editPrivateMessage', { messageId: createdPm.id, newText: 'Updated Hello PM' }, resolve);
  });
  assert.equal(goodEditAck.ok, true);
  assert.equal((await pmEditDeltaPromise).newText, 'Updated Hello PM');

  const pmDelDeltaPromise = waitForEvent<{ messageId: string }>(
    memberSock,
    'privateMessageDeleted',
    (p) => p.messageId === createdPm.id
  );
  const goodDelAck = await new Promise<{ ok: boolean }>((resolve) => {
    adminSock.emit('deletePrivateMessage', { messageId: createdPm.id }, resolve);
  });
  assert.equal(goodDelAck.ok, true);
  await pmDelDeltaPromise;
});
