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

test('AppDrawersHost, LoginScreen, SettingsDrawer, drawers, images, and App.tsx prevent flicker, scope Escape, and prefetch all 5 drawers', () => {
  const root = process.cwd();
  const hostSrc = fs.readFileSync(path.join(root, 'src/components/AppDrawersHost.tsx'), 'utf8');
  assert.match(hostSrc, /FreezeWhenHidden/);
  assert.equal(hostSrc.includes('animate-pulse'), false, 'DrawerLoadingSkeleton must stay calm without pulse flashing');
  assert.match(hostSrc, /isLightTheme/);
  assert.match(hostSrc, /bg-white/);
  assert.ok(DRAWER_SKELETON_DELAY_MS >= 100 && DRAWER_SKELETON_DELAY_MS <= 300);
  assert.match(hostSrc, /scheduleMainDrawerPrefetch/);
  assert.match(hostSrc, /querySelectorAll\('video'\)/);
  assert.match(hostSrc, /\{showProfile && profileProps && \(/);
  assert.match(hostSrc, /isOpen=\{showRooms\}/);
  assert.match(hostSrc, /isOpen=\{showUsers\}/);
  assert.match(hostSrc, /isOpen=\{showWall\}/);
  assert.match(hostSrc, /isOpen=\{showPm\}/);
  assert.match(hostSrc, /isOpen=\{showSettings\}/);
  assert.match(hostSrc, /bg-black\/10/);
  assert.equal(hostSrc.includes('bg-black/50'), false, 'AppDrawersHost backdrop must stay subtle without dimming flash');

  const loadersSrc = fs.readFileSync(path.join(root, 'src/utils/drawerChunkLoaders.ts'), 'utf8');
  assert.match(loadersSrc, /shouldPrefetchDrawers/);
  assert.match(loadersSrc, /loadRoomsDrawer\(\)/);
  assert.match(loadersSrc, /loadUsersDrawer\(\)/);
  assert.match(loadersSrc, /loadWallDrawer\(\)/);
  assert.match(loadersSrc, /loadPmDrawer\(\)/);
  assert.match(loadersSrc, /loadSettingsDrawer\(\)/);

  const loginSrc = fs.readFileSync(path.join(root, 'src/components/LoginScreen.tsx'), 'utf8');
  assert.match(loginSrc, /scheduleMainDrawerPrefetch\(LOGIN_IDLE_PREFETCH_DELAY_MS\)/);
  assert.match(loginSrc, /name=\{activeTab === 'member' \? 'username' : undefined\}/);
  assert.match(loginSrc, /autoComplete=\{activeTab === 'member' \? 'username' : 'off'\}/);
  assert.match(loginSrc, /autoComplete=\{activeTab === 'register' \? 'new-password' : activeTab === 'member' \? 'current-password' : 'off'\}/);

  const settingsSrc = fs.readFileSync(path.join(root, 'src/components/SettingsDrawer.tsx'), 'utf8');
  assert.match(settingsSrc, /closest\('\.hidden'\)/);
  assert.match(settingsSrc, /isOpen = true/);

  for (const drawerFile of [
    'src/components/RoomsDrawerPanel.tsx',
    'src/components/MembersRosterDrawer.tsx',
    'src/components/WallDrawerPanel.tsx',
    'src/components/PrivateChatDrawerPanel.tsx'
  ]) {
    const src = fs.readFileSync(path.join(root, drawerFile), 'utf8');
    assert.equal(
      src.includes('useEscapeKey(true,'),
      false,
      `${drawerFile} must guard useEscapeKey with isOpen so hidden keep-alive drawers never swallow Escape`
    );
  }

  for (const drawerFile of [
    'src/components/RoomsDrawerPanel.tsx',
    'src/components/WallDrawerPanel.tsx',
    'src/components/PrivateChatDrawerPanel.tsx',
    'src/components/SettingsDrawer.tsx',
    'src/components/MemberProfileDrawer.tsx'
  ]) {
    const src = fs.readFileSync(path.join(root, drawerFile), 'utf8');
    assert.equal(
      src.includes('animate-in slide-in-from-right'),
      false,
      `${drawerFile} must not replay slide-in animation on open or keep-alive switches`
    );
  }

  const wallSrc = fs.readFileSync(path.join(root, 'src/components/WallDrawerPanel.tsx'), 'utf8');
  assert.match(wallSrc, /عرض الصورة/);
  assert.match(wallSrc, /placeholder="اكتب منشوراً\.\.\."/);
  assert.equal(wallSrc.includes('getCloudinaryBlurredPreviewUrl'), false, 'WallDrawerPanel must not auto-download blurred image previews');
  assert.equal(wallSrc.includes('ResilientMediaImage'), false, 'WallDrawerPanel must render click-to-load button instead of auto-loading images');
  assert.equal(wallSrc.includes('blur-[2px]'), false, 'WallDrawerPanel must not render blurred image previews');
  assert.equal(wallSrc.includes('animate-pulse'), false, 'WallDrawerPanel skeleton must stay calm without pulse flashing');

  const roomRowSrc = fs.readFileSync(path.join(root, 'src/components/ChatRoomMessageRow.tsx'), 'utf8');
  assert.match(roomRowSrc, /عرض الصورة/);
  assert.equal(roomRowSrc.includes('getCloudinaryBlurredPreviewUrl'), false, 'ChatRoomMessageRow must not auto-download blurred image previews');

  const pmRowSrc = fs.readFileSync(path.join(root, 'src/components/PrivateMessageRow.tsx'), 'utf8');
  assert.match(pmRowSrc, /عرض الصورة/);
  assert.equal(pmRowSrc.includes('getCloudinaryBlurredPreviewUrl'), false, 'PrivateMessageRow must not auto-download blurred image previews');

  const membersSrc = fs.readFileSync(path.join(root, 'src/components/MembersRosterDrawer.tsx'), 'utf8');
  assert.equal(
    membersSrc.includes('opacity-0 transition-opacity duration-150 ease-out'),
    false,
    'MembersRosterDrawer card background must not flash from opacity-0'
  );
  assert.equal(membersSrc.includes('animate-pulse'), false, 'MembersRosterDrawer skeleton must stay calm without pulse flashing');

  const imgSrc = fs.readFileSync(path.join(root, 'src/components/ResilientMediaImage.tsx'), 'utf8');
  assert.match(imgSrc, /bg-slate-100\/80/);

  assert.match(hostSrc, /DRAWER_SKELETON_DELAY_MS/);
  assert.match(hostSrc, /if \(!showSkeleton\)/);

  const navSrc = fs.readFileSync(path.join(root, 'src/components/RoomBottomNavBar.tsx'), 'utf8');
  assert.match(navSrc, /loadSettingsDrawer\(\)/);
  assert.match(navSrc, /loadWallDrawer\(\)/);
  assert.match(navSrc, /loadRoomsDrawer\(\)/);
  assert.match(navSrc, /loadPmDrawer\(\)/);
  assert.match(navSrc, /loadUsersDrawer\(\)/);
  assert.match(navSrc, /onPointerDown/);

  assert.match(wallSrc, /isLoadingWallPosts/);
  assert.match(wallSrc, /جاري تحميل المنشورات\.\.\./);

  assert.match(loginSrc, /جاري الاتصال وتحديث قائمة المتصلين\.\.\./);
  assert.match(loginSrc, /!isConnected && onlineCount === 0 && allConnectedUsers\.length === 0/);

  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /const \[onlineCount, setOnlineCount\] = useState\(0\)/);
  assert.match(appSrc, /isLoadingWallPosts/);
  assert.match(appSrc, /isLightTheme=\{isLightTheme\}/);
  assert.match(appSrc, /shouldSkipDrawerSync/);
  assert.match(appSrc, /if \(!hasRegMembersLoadedRef\.current\)\s*\{\s*setIsLoadingRegisteredMembers\(true\)/);
  assert.match(appSrc, /const AppRoomEnhancementsHost = lazyWithRetry/);
  assert.match(appSrc, /const AppAudioAndMediaModalsHost = lazyWithRetry/);
  assert.match(appSrc, /const AppMemberAndThemeModalsHost = lazyWithRetry/);
});
