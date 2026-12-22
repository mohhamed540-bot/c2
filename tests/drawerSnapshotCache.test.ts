import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRAWER_SNAPSHOT_MAX_BYTES,
  DRAWER_SNAPSHOT_MAX_MEMBERS,
  DRAWER_SNAPSHOT_MAX_WALL_POSTS,
  compactMembersForSnapshot,
  compactWallPostsForSnapshot,
  serializeDrawerSnapshot,
  saveDrawerSnapshotCache,
  readDrawerSnapshotCache
} from '../src/utils/drawerSnapshotCache';
import {
  APP_LOCAL_KEYS,
  ACCOUNT_SCOPED_LOCAL_KEYS,
  clearAccountScopedLocalStorage
} from '../src/utils/storageKeys';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    }
  };
  (globalThis as unknown as { window: { localStorage: Storage } }).window = {
    localStorage: mockStorage
  };
  return store;
}

test('compactMembersForSnapshot enforces 30-item cap, forces offline state, and strips IP/device/data URI fields', () => {
  const members = Array.from({ length: 45 }, (_, i) => ({
    username: `user_${i}`,
    displayName: `عضو ${i}`,
    role: 'member',
    flag: 'SA',
    statusQuote: 'حالة طويلة جداً '.repeat(12),
    isOnline: true,
    presenceState: 'online' as const,
    avatarUrl: i === 0 ? 'data:image/png;base64,AAAA' : `https://res.cloudinary.com/demo/image/upload/v1/u_${i}.webp`,
    nameBannerUrl: `https://res.cloudinary.com/demo/image/upload/v1/b_${i}.webp`,
    ipAddress: '1.2.3.4',
    ipHistory: ['1.2.3.4'],
    deviceInfo: 'iPhone',
    deviceFingerprint: 'fp_secret'
  }));

  const compact = compactMembersForSnapshot(members);
  assert.equal(compact.length, DRAWER_SNAPSHOT_MAX_MEMBERS);
  assert.equal(compact[0].isOnline, false);
  assert.equal(compact[0].presenceState, 'offline');
  assert.equal(compact[0].avatarUrl, undefined, 'data: URI avatars must be stripped');
  assert.equal(compact[1].avatarUrl, 'https://res.cloudinary.com/demo/image/upload/v1/u_1.webp');
  assert.equal('ipAddress' in compact[0], false);
  assert.equal('ipHistory' in compact[0], false);
  assert.equal('deviceInfo' in compact[0], false);
  assert.equal('deviceFingerprint' in compact[0], false);
  assert.ok(compact[0].statusQuote.length <= 60);
});

test('compactWallPostsForSnapshot caps at 10, strips comments/likedUsers/data URIs, and keeps safe preview URL', () => {
  const posts = Array.from({ length: 20 }, (_, i) => ({
    id: `post_${i}`,
    username: `author_${i}`,
    text: 'نص تجريبي '.repeat(40),
    time: 'منذ دقيقة',
    likes: i,
    commentsCount: i * 2,
    comments: [{ id: 'c1', username: 'x', text: 'comment', time: 'now' }],
    likedUsers: ['u1', 'u2'],
    mediaUrl: i === 0
      ? 'data:video/mp4;base64,AAAA'
      : `https://res.cloudinary.com/demo/image/upload/v1/p_${i}.jpg`,
    mediaType: 'image' as const,
    timestamp: Date.now() - i * 1000
  }));

  const compact = compactWallPostsForSnapshot(posts);
  assert.equal(compact.length, DRAWER_SNAPSHOT_MAX_WALL_POSTS);
  assert.equal(compact[0].mediaUrl, undefined, 'data: URI media must be stripped');
  assert.equal(compact[1].mediaUrl, 'https://res.cloudinary.com/demo/image/upload/v1/p_1.jpg');
  assert.equal(compact[1].mediaType, 'image');
  assert.equal('comments' in compact[0], false);
  assert.equal('likedUsers' in compact[0], false);
  assert.ok(compact[0].text.length <= 220);
});

test('serializeDrawerSnapshot strictly obeys <=16KB cap and save/read/logout cleanup work properly', () => {
  const store = installMockLocalStorage();
  assert.ok(
    (ACCOUNT_SCOPED_LOCAL_KEYS as readonly string[]).includes(APP_LOCAL_KEYS.DRAWER_SNAPSHOT_CACHE),
    'DRAWER_SNAPSHOT_CACHE must be cleared on logout'
  );

  const members = Array.from({ length: 30 }, (_, i) => ({
    username: `member_${i}`,
    displayName: `العضو رقم ${i} اسم طويل للاختبار`,
    role: 'vip',
    flag: 'SA',
    statusQuote: 'مقولة اختبارية طويلة نسبياً للتأكد من حد الحجم الصارم',
    isOnline: true,
    avatarUrl: `https://res.cloudinary.com/demo/image/upload/v1700000001/avatars/member_${i}_very_long_path_segment.webp`,
    nameBannerUrl: `https://res.cloudinary.com/demo/image/upload/v1700000001/banners/banner_${i}_very_long_path_segment.webp`
  }));
  const wallPosts = Array.from({ length: 10 }, (_, i) => ({
    id: `post_${i}`,
    username: `author_${i}`,
    text: 'منشور تجريبي طويل لاختبار حد الستة عشر كيلوبايت '.repeat(5),
    time: 'الآن',
    likes: 3,
    commentsCount: 1,
    mediaUrl: `https://res.cloudinary.com/demo/image/upload/v1700000001/wall/media_${i}_long.webp`,
    mediaType: 'image' as const
  }));

  const json = serializeDrawerSnapshot({ members, wallPosts });
  assert.ok(json && json.length <= DRAWER_SNAPSHOT_MAX_BYTES);

  assert.equal(saveDrawerSnapshotCache({ members, wallPosts }), true);
  assert.ok(store.has(APP_LOCAL_KEYS.DRAWER_SNAPSHOT_CACHE));

  const restored = readDrawerSnapshotCache();
  assert.ok(restored.members.length > 0);
  assert.equal(restored.members[0].isOnline, false);

  clearAccountScopedLocalStorage();
  assert.equal(store.has(APP_LOCAL_KEYS.DRAWER_SNAPSHOT_CACHE), false);
  const afterLogout = readDrawerSnapshotCache();
  assert.equal(afterLogout.members.length, 0);
  assert.equal(afterLogout.wallPosts.length, 0);
  assert.equal(afterLogout.membersVersion, undefined);
  assert.equal(afterLogout.wallVersion, undefined);
});

test('drawerSnapshotCache persists version tags only for full untruncated snapshots', () => {
  installMockLocalStorage();

  const smallMembers = Array.from({ length: 5 }, (_, i) => ({
    username: `m_${i}`,
    role: 'member',
    flag: 'SA',
    statusQuote: 'hi',
    isOnline: false
  }));
  const smallWall = Array.from({ length: 4 }, (_, i) => ({
    id: `w_${i}`,
    username: `m_${i}`,
    text: 'hello',
    time: 'now',
    likes: 0,
    commentsCount: 0
  }));

  assert.equal(
    saveDrawerSnapshotCache({
      members: smallMembers,
      wallPosts: smallWall,
      membersVersion: 'mem-v5:pub',
      wallVersion: 'wall-v4'
    }),
    true
  );
  const fullRestored = readDrawerSnapshotCache();
  assert.equal(fullRestored.membersVersion, 'mem-v5:pub');
  assert.equal(fullRestored.wallVersion, 'wall-v4');

  // Truncated lists must drop version tags so server never replies NotModified for a partial list
  const overCapMembers = Array.from({ length: DRAWER_SNAPSHOT_MAX_MEMBERS + 5 }, (_, i) => ({
    username: `m_${i}`,
    role: 'member',
    flag: 'SA',
    statusQuote: 'hi',
    isOnline: false
  }));
  const overCapWall = Array.from({ length: DRAWER_SNAPSHOT_MAX_WALL_POSTS + 3 }, (_, i) => ({
    id: `w_${i}`,
    username: `m_${i}`,
    text: 'hello',
    time: 'now',
    likes: 0,
    commentsCount: 0
  }));
  assert.equal(
    saveDrawerSnapshotCache({
      members: overCapMembers,
      wallPosts: overCapWall,
      membersVersion: 'mem-v35:pub',
      wallVersion: 'wall-v13'
    }),
    true
  );
  const truncatedRestored = readDrawerSnapshotCache();
  assert.equal(truncatedRestored.membersVersion, undefined);
  assert.equal(truncatedRestored.wallVersion, undefined);

  // Lossy entries (stripped backgrounds, frames, likes, comments, or long text) must omit version tags
  assert.equal(
    saveDrawerSnapshotCache({
      members: [{ ...smallMembers[0], memberBg: 'https://res.cloudinary.com/demo/bg.webp', likes: 5 }],
      wallPosts: [{ ...smallWall[0], likedUsers: ['m_0'], comments: [{ id: 'c1', username: 'm_0', text: 'hi', time: 'now' }] }],
      membersVersion: 'mem-lossy:pub',
      wallVersion: 'wall-lossy'
    }),
    true
  );
  const lossyRestored = readDrawerSnapshotCache();
  assert.equal(lossyRestored.membersVersion, undefined);
  assert.equal(lossyRestored.wallVersion, undefined);
  assert.equal(lossyRestored.members.length, 1, 'Preview snapshot is still returned immediately');
  assert.equal(lossyRestored.wallPosts.length, 1, 'Preview snapshot is still returned immediately');

  // Legacy entries lacking membersComplete / wallComplete must not emit version tags
  const rawLegacy = JSON.stringify({
    members: smallMembers,
    wallPosts: smallWall,
    membersVersion: 'legacy-m',
    wallVersion: 'legacy-w',
    savedAt: Date.now()
  });
  (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage.setItem(
    APP_LOCAL_KEYS.DRAWER_SNAPSHOT_CACHE,
    rawLegacy
  );
  const legacyRestored = readDrawerSnapshotCache();
  assert.equal(legacyRestored.membersVersion, undefined);
  assert.equal(legacyRestored.wallVersion, undefined);
});
