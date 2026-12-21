import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  getFlagFromCountryCode,
  toPublicMediaUrl,
  hashPassword,
  verifyPassword,
  getDefaultEngagement,
  calculateEngagementStars,
  pruneExpiredMemberPerks,
  sanitizeBgAspect
} from '../server/utils/passwordAndMediaUtils.ts';
import {
  computeVersionHash,
  getRegisteredMember,
  resolveUserDisplayName,
  registeredMembers,
  serverState
} from '../server/state/serverState.ts';
import {
  rebuildCompiledShortcuts,
  expandShortcuts,
  getPublicServerSecurity,
  hasPermission
} from '../server/config/configStore.ts';

test('metadata.json matches platform name and description in index.html while preserving capabilities', () => {
  const root = process.cwd();
  const metadata = JSON.parse(fs.readFileSync(path.join(root, 'metadata.json'), 'utf8')) as {
    name: string;
    description: string;
    requestFramePermissions?: string[];
    majorCapabilities?: string[];
  };
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

  const titleMatch = indexHtml.match(/<title>([^<]+)<\/title>/i);
  const descMatch = indexHtml.match(/<meta\s+name="description"\s+content="([^"]+)"\s*\/>/i);

  assert.ok(titleMatch, 'index.html must contain <title>');
  assert.ok(descMatch, 'index.html must contain <meta name="description">');
  assert.equal(metadata.name, titleMatch[1].trim());
  assert.equal(metadata.description, descMatch[1].trim());
  assert.ok(Array.isArray(metadata.requestFramePermissions) && metadata.requestFramePermissions.includes('microphone'));
  assert.ok(Array.isArray(metadata.majorCapabilities) && metadata.majorCapabilities.includes('MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API'));
});

test('server.ts is modularized into smaller domain files while keeping runtime contracts', () => {
  const root = process.cwd();
  const serverSource = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
  const lineCount = serverSource.split('\n').length;

  assert.ok(lineCount < 1100, `Expected modular server.ts under 1100 lines, got ${lineCount}`);

  const requiredModules = [
    './server/types.ts',
    './server/state/serverState.ts',
    './server/config/configStore.ts',
    './server/security/sessionAndIdentityService.ts',
    './server/realtime/presenceAndBroadcastService.ts',
    './server/security/moderationAndFilterService.ts',
    './server/data/contentAndRetentionService.ts',
    './server/http/presenceAndStaticRoutes.ts',
    './server/sockets/connectionEntrypoint.ts'
  ];

  for (const modImport of requiredModules) {
    assert.ok(serverSource.includes(modImport), `server.ts must import ${modImport}`);
    const absMod = path.join(root, modImport.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(absMod), `Expected module file to exist: ${modImport}`);
  }
});

test('extracted password, media, and engagement helpers behave deterministically', () => {
  assert.equal(getFlagFromCountryCode('SA'), '🇸🇦');
  assert.equal(getFlagFromCountryCode('US'), '🇺🇸');
  assert.equal(getFlagFromCountryCode('invalid'), '');

  assert.equal(toPublicMediaUrl('http://localhost:3000/uploads/demo.webp'), '/uploads/demo.webp');
  assert.equal(toPublicMediaUrl('uploads/photo.png'), '/uploads/photo.png');

  const hashed = hashPassword('StrongPass!2026');
  assert.ok(hashed.startsWith('$2a$') || hashed.startsWith('$2b$'));
  assert.equal(hashPassword(hashed), hashed);
  assert.equal(verifyPassword('StrongPass!2026', hashed), true);
  assert.equal(verifyPassword('WrongPass', hashed), false);
  assert.equal(verifyPassword('legacy123', 'legacy123'), true);

  const eng = getDefaultEngagement();
  assert.equal(eng.starsLevel, 0);
  const leveled = calculateEngagementStars({ ...eng, activeTimeMinutes: 120, messagesSent: 250 });
  assert.ok(leveled.starsLevel >= 1);
  assert.ok(leveled.progressPercent >= 0 && leveled.progressPercent <= 100);

  assert.equal(sanitizeBgAspect(2.34567), 2.3457);
  assert.equal(sanitizeBgAspect(0.01), 0.25);
  assert.equal(sanitizeBgAspect('invalid'), undefined);

  const expiredAt = Date.now() - 10_000;
  const activeAt = Date.now() + 60_000;
  const memberSample = {
    password: 'h',
    role: 'member' as const,
    flag: '🇸🇦',
    statusQuote: 'اختبار',
    likes: 0,
    points: 0,
    avatarFrame: 'gold-frame',
    nameGradient: 'sunset-grad',
    tempPerks: [
      { id: '1', type: 'frame', value: 'gold-frame', expiresAt: expiredAt },
      { id: '2', type: 'color', value: 'sunset-grad', expiresAt: activeAt }
    ]
  };
  const perkRes = pruneExpiredMemberPerks(memberSample, undefined, Date.now());
  assert.equal(perkRes.changed, true);
  assert.equal(perkRes.styleChanged, true);
  assert.equal(memberSample.avatarFrame, undefined);
  assert.equal(memberSample.nameGradient, 'sunset-grad');
});

test('extracted serverState and configStore helpers preserve lookup, hashing, shortcuts, and security shape', () => {
  const h1 = computeVersionHash({ a: 1, b: 'x' });
  const h2 = computeVersionHash({ a: 1, b: 'x' });
  assert.equal(h1, h2);
  assert.equal(h1.length, 12);

  const testUserKey = '__ModularTestUser__';
  registeredMembers[testUserKey] = {
    originalUsername: testUserKey,
    displayName: 'مختبر النظام',
    password: 'x',
    role: 'member',
    flag: '🇸🇦',
    statusQuote: 'عضو اختبار',
    likes: 0,
    points: 0
  };
  try {
    const found = getRegisteredMember(testUserKey.toLowerCase());
    assert.ok(found);
    assert.equal(found.key, testUserKey);
    assert.equal(resolveUserDisplayName(testUserKey.toLowerCase()), 'مختبر النظام');
  } finally {
    delete registeredMembers[testUserKey];
  }

  const prevShortcuts = [...serverState.chatShortcuts];
  try {
    serverState.chatShortcuts = [
      { id: 'sc-1', trigger: 'هلا', replacement: 'أهلاً وسهلاً', createdAt: Date.now() }
    ];
    rebuildCompiledShortcuts();
    assert.equal(expandShortcuts('هلا بالجميع'), 'أهلاً وسهلاً بالجميع');
  } finally {
    serverState.chatShortcuts = prevShortcuts;
    rebuildCompiledShortcuts();
  }

  const sec = getPublicServerSecurity(serverState.serverSecurity);
  assert.equal(typeof sec.offlineGraceSeconds, 'number');
  assert.equal(typeof sec.waitingRoomMode, 'string');
  assert.equal(hasPermission('hassan', 'canAccessControlPanel'), true);
});
