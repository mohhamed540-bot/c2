import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DRAWER_SKELETON_DELAY_MS,
  DRAWER_SYNC_COOLDOWN_MS,
  KEEP_ALIVE_DRAWERS,
  isKeepAliveDrawer,
  shouldPrefetchDrawers,
  shouldSkipDrawerSync
} from '../src/utils/drawerCachePolicy';

test('drawerCachePolicy identifies keep-alive drawers and excludes profile modal', () => {
  assert.deepEqual([...KEEP_ALIVE_DRAWERS], ['rooms', 'users', 'wall', 'pm', 'settings']);
  for (const key of KEEP_ALIVE_DRAWERS) {
    assert.equal(isKeepAliveDrawer(key), true);
  }
  assert.equal(isKeepAliveDrawer('profile'), false);
  assert.equal(isKeepAliveDrawer('none'), false);
});

test('shouldPrefetchDrawers skips weak network, Data Saver, slow-2g, and 2g', () => {
  assert.equal(shouldPrefetchDrawers('weak', { effectiveType: '4g', saveData: false }), false);
  assert.equal(shouldPrefetchDrawers('high', { effectiveType: '4g', saveData: true }), false);
  assert.equal(shouldPrefetchDrawers('balanced', { effectiveType: 'slow-2g' }), false);
  assert.equal(shouldPrefetchDrawers('balanced', { effectiveType: '2g' }), false);
  assert.equal(shouldPrefetchDrawers('balanced', { effectiveType: '3g', saveData: false }), true);
  assert.equal(shouldPrefetchDrawers('high', { effectiveType: '4g', saveData: false }), true);
  assert.equal(shouldPrefetchDrawers('auto', null), true);
});

test('shouldSkipDrawerSync respects cache presence, cooldown, and version mismatch', () => {
  const now = 100_000;
  assert.equal(
    shouldSkipDrawerSync({ lastFetchedAt: now - 5_000, now, hasCachedData: true }),
    true
  );
  assert.equal(
    shouldSkipDrawerSync({ lastFetchedAt: now - DRAWER_SYNC_COOLDOWN_MS - 1, now, hasCachedData: true }),
    false
  );
  assert.equal(
    shouldSkipDrawerSync({ lastFetchedAt: now - 1_000, now, hasCachedData: false }),
    false
  );
  assert.equal(
    shouldSkipDrawerSync({
      lastFetchedAt: now - 1_000,
      now,
      hasCachedData: true,
      hasVersionMismatch: true
    }),
    false
  );
  assert.equal(
    shouldSkipDrawerSync({ lastFetchedAt: 0, now, hasCachedData: true }),
    false
  );
});

test('AppDrawersHost, SettingsDrawer, drawers, images, and App.tsx prevent flicker and reserve calm theme-matched spaces', () => {
  const root = process.cwd();
  const hostSrc = fs.readFileSync(path.join(root, 'src/components/AppDrawersHost.tsx'), 'utf8');
  assert.match(hostSrc, /FreezeWhenHidden/);
  assert.equal(hostSrc.includes('animate-pulse'), false, 'DrawerLoadingSkeleton must stay calm without pulse flashing');
  assert.match(hostSrc, /isLightTheme/);
  assert.match(hostSrc, /bg-white/);
  assert.ok(DRAWER_SKELETON_DELAY_MS >= 100 && DRAWER_SKELETON_DELAY_MS <= 300);
  assert.match(hostSrc, /shouldPrefetchDrawers/);
  assert.match(hostSrc, /querySelectorAll\('video'\)/);
  assert.match(hostSrc, /\{showProfile && profileProps && \(/);

  const settingsSrc = fs.readFileSync(path.join(root, 'src/components/SettingsDrawer.tsx'), 'utf8');
  assert.match(settingsSrc, /closest\('\.hidden'\)/);
  assert.match(settingsSrc, /isOpen = true/);

  for (const drawerFile of [
    'src/components/RoomsDrawerPanel.tsx',
    'src/components/WallDrawerPanel.tsx',
    'src/components/PrivateChatDrawerPanel.tsx',
    'src/components/SettingsDrawer.tsx'
  ]) {
    const src = fs.readFileSync(path.join(root, drawerFile), 'utf8');
    assert.equal(
      src.includes('animate-in slide-in-from-right'),
      false,
      `${drawerFile} must not replay slide-in animation on keep-alive switches`
    );
  }

  const membersSrc = fs.readFileSync(path.join(root, 'src/components/MembersRosterDrawer.tsx'), 'utf8');
  assert.equal(
    membersSrc.includes('opacity-0 transition-opacity duration-150 ease-out'),
    false,
    'MembersRosterDrawer card background must not flash from opacity-0'
  );

  const imgSrc = fs.readFileSync(path.join(root, 'src/components/ResilientMediaImage.tsx'), 'utf8');
  assert.match(imgSrc, /bg-slate-100\/80/);

  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /isLightTheme=\{isLightTheme\}/);
  assert.match(appSrc, /shouldSkipDrawerSync/);
  assert.match(appSrc, /if \(!hasRegMembersLoadedRef\.current\)\s*\{\s*setIsLoadingRegisteredMembers\(true\)/);
});
