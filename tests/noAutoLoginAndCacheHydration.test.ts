import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('cold-open socket connect never auto-logs in saved members while preserving /admin return and live reconnect', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/services/socket/registerSessionAndAuthSocketEvents.ts'),
    'utf8'
  );

  // Must not auto-restore a saved member username on cold open
  assert.equal(src.includes('savedMemberRoom'), false, 'savedMemberRoom auto-login must be removed');
  assert.equal(src.includes('targetRestoreRoom'), false, 'targetRestoreRoom cold-open auto-login must be removed');

  // Must preserve live-session same-tab reconnect and explicit /admin return context
  assert.match(src, /if \(currentUserRef\.current\) \{\s*const emitCurrentRestore = \(\) =>/);
  assert.match(src, /if \(pendingAdminRoom\) \{/);
  assert.match(src, /peekPendingAdminReturnRoom\(\)/);
});

test('main.tsx allows sufficient time for IndexedDB delta cache hydration and clientDeltaCache supports late hydration', () => {
  const mainSrc = fs.readFileSync(path.join(process.cwd(), 'src/main.tsx'), 'utf8');
  assert.match(mainSrc, /hydrateDeltaCacheFromIndexedDb\(400\)/);

  const deltaSrc = fs.readFileSync(path.join(process.cwd(), 'src/utils/clientDeltaCache.ts'), 'utf8');
  assert.match(deltaSrc, /if \(timedOut\) \{/);
  assert.match(deltaSrc, /idbReadPromise\.then\(\(lateLoaded\) =>/);
  assert.match(deltaSrc, /const isStillEmpty =/);
  assert.match(deltaSrc, /applyLoadedState\(lateLoaded, false\)/);
});
