import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  serializeNumberMap,
  serializeStringMap,
  stabilizeNumberMap,
  stabilizeStringArrayMap,
  stabilizeStringMap,
  stabilizeStyleMap
} from '../src/utils/lookupIndexStabilizer';
import {
  getRelativeTimeSubscriberCount,
  getRelativeTimeTickSnapshot,
  subscribeRelativeTimeTick,
  triggerRelativeTimeTickNow
} from '../src/utils/relativeTimeStore';
import {
  getActiveMsgMenuId,
  getActiveMsgMenuSubscriberCount,
  isMsgMenuOpenSnapshot,
  setActiveMsgMenuId,
  subscribeActiveMsgMenu,
  toggleActiveMsgMenuId,
  closeActiveMsgMenu
} from '../src/utils/msgMenuStore';
import { buildUserLookupIndex } from '../src/utils/userLookupIndex';
import {
  getIsPmUserTypingSnapshot,
  getPmTypingSnapshot,
  getPmTypingSubscriberCount,
  getRoomTypingSnapshot,
  getRoomTypingSubscriberCount,
  isPmTypingTimerActive,
  isRoomTypingTimerActive,
  pruneStalePmTyping,
  pruneStaleRoomTyping,
  resetAllTypingStores,
  setPmTypingUsers,
  setRoomTypingUsers,
  subscribePmTyping,
  subscribeRoomTyping,
  TYPING_STALE_MS
} from '../src/utils/typingStore';

test('lookupIndexStabilizer preserves Map references when entries are unchanged', () => {
  const prevStr = new Map([
    ['alice', 'https://cdn.example.com/a.webp'],
    ['bob', 'https://cdn.example.com/b.webp']
  ]);
  const sameStr = new Map([
    ['alice', 'https://cdn.example.com/a.webp'],
    ['bob', 'https://cdn.example.com/b.webp']
  ]);
  const changedStr = new Map([
    ['alice', 'https://cdn.example.com/a2.webp'],
    ['bob', 'https://cdn.example.com/b.webp']
  ]);
  assert.equal(stabilizeStringMap(prevStr, sameStr), prevStr);
  assert.equal(stabilizeStringMap(prevStr, changedStr), changedStr);

  const prevNum = new Map([['alice', 5]]);
  const sameNum = new Map([['alice', 5]]);
  const changedNum = new Map([['alice', 6]]);
  assert.equal(stabilizeNumberMap(prevNum, sameNum), prevNum);
  assert.equal(stabilizeNumberMap(prevNum, changedNum), changedNum);

  const prevArr = new Map([['alice', ['g1', 'g2']]]);
  const sameArr = new Map([['alice', ['g1', 'g2']]]);
  const changedArr = new Map([['alice', ['g1', 'g3']]]);
  assert.equal(stabilizeStringArrayMap(prevArr, sameArr), prevArr);
  assert.equal(stabilizeStringArrayMap(prevArr, changedArr), changedArr);

  const prevStyle = new Map([['alice', { nameColor: '#fff', textColor: '#ccc', nameGradient: undefined }]]);
  const sameStyle = new Map([['alice', { nameColor: '#fff', textColor: '#ccc', nameGradient: undefined }]]);
  const changedStyle = new Map([['alice', { nameColor: '#f00', textColor: '#ccc', nameGradient: undefined }]]);
  assert.equal(stabilizeStyleMap(prevStyle, sameStyle), prevStyle);
  assert.equal(stabilizeStyleMap(prevStyle, changedStyle), changedStyle);

  const reversedStr = new Map([
    ['bob', 'https://cdn.example.com/b.webp'],
    ['alice', 'https://cdn.example.com/a.webp']
  ]);
  assert.equal(serializeStringMap(prevStr), serializeStringMap(reversedStr));
  assert.notEqual(serializeStringMap(prevStr), serializeStringMap(changedStr));
  assert.equal(serializeNumberMap(prevNum), serializeNumberMap(sameNum));
  assert.notEqual(serializeNumberMap(prevNum), serializeNumberMap(changedNum));
});

test('relativeTimeStore manages subscriptions cleanly and notifies listeners on tick', () => {
  const beforeTick = getRelativeTimeTickSnapshot();
  let calls = 0;
  const unsub1 = subscribeRelativeTimeTick(() => {
    calls += 1;
  });
  const unsub2 = subscribeRelativeTimeTick(() => {
    calls += 1;
  });
  assert.equal(getRelativeTimeSubscriberCount(), 2);

  triggerRelativeTimeTickNow();
  assert.equal(getRelativeTimeTickSnapshot(), beforeTick + 1);
  assert.equal(calls, 2);

  unsub1();
  assert.equal(getRelativeTimeSubscriberCount(), 1);
  unsub2();
  assert.equal(getRelativeTimeSubscriberCount(), 0);
});

test('ChatRoomMessageRow avoids heavy backdrop-blur on glass bubbles and transition-all', () => {
  const rowSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ChatRoomMessageRow.tsx'), 'utf8');
  assert.equal(rowSrc.includes('backdrop-blur-md'), false);
  assert.equal(rowSrc.includes('transition-all'), false);

  const pmRowSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/PrivateMessageRow.tsx'), 'utf8');
  assert.equal(pmRowSrc.includes('transition-all'), false);
  assert.equal(pmRowSrc.includes('backdrop-blur-md'), false);

  const wallSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WallDrawerPanel.tsx'), 'utf8');
  assert.equal(wallSrc.includes('transition-all'), false);
  assert.equal(wallSrc.includes('backdrop-blur-xs'), false);

  const pmDrawerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/PrivateChatDrawerPanel.tsx'), 'utf8');
  assert.equal(pmDrawerSrc.includes('transition-all'), false);
  assert.equal(pmDrawerSrc.includes('backdrop-blur-md'), false);

  const streamSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/RoomMessageStream.tsx'), 'utf8');
  assert.equal(streamSrc.includes('displayRoomMessages.length > 40'), true);
  assert.equal(streamSrc.includes('overscan: 6'), true);
  assert.equal(streamSrc.includes("contain: 'style'"), true);

  const mainSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf8');
  assert.equal(mainSrc.includes('hasInlineBootPayload'), true);
  assert.equal(mainSrc.includes('Promise.race'), true);
});

test('msgMenuStore toggles, closes, and notifies subscribers cleanly', () => {
  closeActiveMsgMenu();
  let notifications = 0;
  const unsub = subscribeActiveMsgMenu(() => {
    notifications += 1;
  });
  assert.equal(getActiveMsgMenuSubscriberCount(), 1);
  assert.equal(getActiveMsgMenuId(), null);

  toggleActiveMsgMenuId('m1');
  assert.equal(getActiveMsgMenuId(), 'm1');
  assert.equal(isMsgMenuOpenSnapshot('m1'), true);
  assert.equal(isMsgMenuOpenSnapshot('m2'), false);
  assert.equal(notifications, 1);

  toggleActiveMsgMenuId('m1');
  assert.equal(getActiveMsgMenuId(), null);
  assert.equal(notifications, 2);

  setActiveMsgMenuId('m2');
  assert.equal(getActiveMsgMenuId(), 'm2');
  setActiveMsgMenuId('m2');
  assert.equal(notifications, 3);

  closeActiveMsgMenu();
  assert.equal(getActiveMsgMenuId(), null);
  unsub();
  assert.equal(getActiveMsgMenuSubscriberCount(), 0);
});

test('buildUserLookupIndex resolves priority from registered -> connected -> roster -> self', () => {
  const index = buildUserLookupIndex(
    [
      {
        username: 'Ali',
        displayName: 'علي مسجل',
        role: 'member',
        flag: '🇸🇦',
        statusQuote: '',
        isOnline: false,
        nameBannerUrl: 'https://cdn.example.com/reg.webp',
        flagNumber: 12
      }
    ],
    [
      {
        id: '1',
        username: 'Ali',
        displayName: 'علي متصل',
        room: 'عام',
        avatarSeed: 'Ali',
        statusQuote: '',
        flag: '🇸🇦',
        role: 'member',
        likes: 0,
        points: 0,
        isVoice: false,
        micSlot: null,
        isMuted: false,
        isTextMuted: false,
        isSpeaking: false,
        nameBannerUrl: 'https://cdn.example.com/conn.webp'
      }
    ],
    [],
    'Ali',
    'https://cdn.example.com/self.webp',
    undefined,
    'علي أنا',
    ['gift-1'],
    99,
    '#ff0',
    '#fff',
    undefined
  );
  assert.equal(index.bannerMap.get('ali'), 'https://cdn.example.com/self.webp');
  assert.equal(index.displayNameMap.get('ali'), 'علي أنا');
  assert.deepEqual(index.giftBadgesMap.get('ali'), ['gift-1']);
  assert.equal(index.flagNumberMap.get('ali'), 99);
});

test('typingStore isolates room and PM subscribers and manages prune timers lazily', () => {
  resetAllTypingStores();
  assert.equal(isRoomTypingTimerActive(), false);
  assert.equal(isPmTypingTimerActive(), false);

  let roomCalls = 0;
  let pmCalls = 0;
  const unsubRoom = subscribeRoomTyping(() => {
    roomCalls += 1;
  });
  const unsubPm = subscribePmTyping(() => {
    pmCalls += 1;
  });
  assert.equal(getRoomTypingSubscriberCount(), 1);
  assert.equal(getPmTypingSubscriberCount(), 1);

  const now = 10_000;
  setRoomTypingUsers([{ userId: 'u1', username: 'Ali', room: 'عام', lastTypedAt: now }]);
  assert.equal(roomCalls, 1);
  assert.equal(pmCalls, 0);
  assert.equal(isRoomTypingTimerActive(), true);
  assert.equal(isPmTypingTimerActive(), false);
  assert.equal(getRoomTypingSnapshot().length, 1);

  setPmTypingUsers({ sara: { username: 'Sara', lastTypedAt: now } });
  assert.equal(roomCalls, 1);
  assert.equal(pmCalls, 1);
  assert.equal(isPmTypingTimerActive(), true);
  assert.equal(getIsPmUserTypingSnapshot('sara'), true);
  assert.equal(getIsPmUserTypingSnapshot('other'), false);

  // Returning the same reference does not notify
  setRoomTypingUsers((prev) => prev);
  setPmTypingUsers((prev) => prev);
  assert.equal(roomCalls, 1);
  assert.equal(pmCalls, 1);

  // Pruning stale entries removes them and stops timers cleanly
  pruneStaleRoomTyping(now + TYPING_STALE_MS - 1);
  assert.equal(getRoomTypingSnapshot().length, 1);
  pruneStaleRoomTyping(now + TYPING_STALE_MS);
  assert.equal(getRoomTypingSnapshot().length, 0);
  assert.equal(isRoomTypingTimerActive(), false);
  assert.equal(roomCalls, 2);

  pruneStalePmTyping(now + TYPING_STALE_MS);
  assert.equal(Object.keys(getPmTypingSnapshot()).length, 0);
  assert.equal(isPmTypingTimerActive(), false);
  assert.equal(pmCalls, 2);

  // Reset stops timers and clears both
  setRoomTypingUsers([{ userId: 'u2', username: 'Omar', room: 'عام', lastTypedAt: now }]);
  setPmTypingUsers({ mona: { username: 'Mona', lastTypedAt: now } });
  resetAllTypingStores();
  assert.equal(getRoomTypingSnapshot().length, 0);
  assert.equal(Object.keys(getPmTypingSnapshot()).length, 0);
  assert.equal(isRoomTypingTimerActive(), false);
  assert.equal(isPmTypingTimerActive(), false);

  unsubRoom();
  unsubPm();
  assert.equal(getRoomTypingSubscriberCount(), 0);
  assert.equal(getPmTypingSubscriberCount(), 0);
});

test('RoomTypingIndicator avoids heavy blur/transition-all and App.tsx drops typing state', () => {
  const indicatorSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/RoomTypingIndicator.tsx'), 'utf8');
  assert.equal(indicatorSrc.includes('backdrop-blur-md'), false);
  assert.equal(indicatorSrc.includes('transition-all'), false);
  assert.equal(indicatorSrc.includes('useSyncExternalStore'), true);

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.equal(appSrc.includes('typingUsers.length'), false);
  assert.equal(appSrc.includes('<RoomTypingIndicator'), true);
  assert.equal(appSrc.includes('resetAllTypingStores()'), true);
  assert.equal(/\bpmTypingUsers\b/.test(appSrc), false);
});

test('pmBubbleStyles, rows, wall, MicSlotsBar, and battery-saver CSS eliminate heavy repeated effects', () => {
  const pmBubbleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/pmBubbleStyles.ts'), 'utf8');
  assert.equal(pmBubbleSrc.includes('backdrop-blur-md'), false, 'pmBubbleStyles glass bubbles must not use backdrop-blur-md');

  const micSlotsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MicSlotsBar.tsx'), 'utf8');
  assert.equal(micSlotsSrc.includes('transition-all'), false, 'MicSlotsBar must not use transition-all');

  const pmRowSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/PrivateMessageRow.tsx'), 'utf8');
  assert.equal(pmRowSrc.includes('blur-[2px]'), false);
  assert.equal(pmRowSrc.includes('animate-bounce'), false);
  assert.equal(pmRowSrc.includes('animate-ping'), false);

  const roomRowSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ChatRoomMessageRow.tsx'), 'utf8');
  assert.equal(roomRowSrc.includes('blur-[2px]'), false);
  assert.equal(roomRowSrc.includes('animate-bounce'), false);
  assert.equal(roomRowSrc.includes('animate-ping'), false);
  assert.equal(roomRowSrc.includes("filter: 'drop-shadow"), false);

  const wallSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WallDrawerPanel.tsx'), 'utf8');
  assert.equal(wallSrc.includes('drop-shadow-sm'), false);
  assert.equal(wallSrc.includes("filter: 'drop-shadow"), false);
  assert.equal(wallSrc.includes('shadow-xl'), false);

  const pmDrawerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/PrivateChatDrawerPanel.tsx'), 'utf8');
  assert.equal(pmDrawerSrc.includes('animate-ping'), false);
  assert.equal(pmDrawerSrc.includes('animate-bounce'), false);
  assert.equal(pmDrawerSrc.includes('pmTypingUsers'), false);

  const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  const batterySaverBlock = cssSrc.match(/\[data-battery-saver="true"\][\s\S]*?\n\}/);
  assert.ok(batterySaverBlock, 'Expected [data-battery-saver="true"] CSS block');
  assert.equal(cssSrc.includes('[data-battery-saver="true"] .animate-pulse'), true);
  assert.equal(cssSrc.includes('[data-battery-saver="true"] .animate-bounce'), true);
  assert.equal(cssSrc.includes('[data-battery-saver="true"] .animate-ping'), true);
  assert.equal(cssSrc.includes('[data-battery-saver="true"] .backdrop-blur-md'), true);
});

test('registerChatSocketEvents is modularized with zero inline s.on handlers and App.tsx drops migrated transient state', () => {
  const orchestratorSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/registerChatSocketEvents.ts'), 'utf8');
  assert.equal(/\bs\.on\(/.test(orchestratorSrc), false, 'registerChatSocketEvents orchestrator must delegate all s.on handlers');
  assert.equal(orchestratorSrc.includes('cleanupSessionAndAuthEvents()'), true);
  assert.equal(orchestratorSrc.includes('cleanupMessagesAndPmEvents()'), true);
  assert.equal(orchestratorSrc.includes('cleanupConfigSyncEvents()'), true);
  assert.equal(orchestratorSrc.includes('cleanupPresenceAndRosterEvents()'), true);
  assert.equal(orchestratorSrc.includes('cleanupModerationEvents()'), true);
  assert.equal(orchestratorSrc.includes('cleanupRoomAndHistoryEvents()'), true);
  assert.equal(orchestratorSrc.includes('cleanupSocialEvents()'), true);

  const socketModules = [
    'registerConfigSyncSocketEvents.ts',
    'registerMessagesAndPmSocketEvents.ts',
    'registerModerationAndConfigSocketEvents.ts',
    'registerPresenceAndRosterSocketEvents.ts',
    'registerRoomAndHistorySocketEvents.ts',
    'registerSessionAndAuthSocketEvents.ts',
    'registerSocialAndMediaSocketEvents.ts'
  ];
  for (const modFile of socketModules) {
    const modSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/socket', modFile), 'utf8');
    assert.equal(/\bs\.on\(/.test(modSrc), false, `${modFile} must not call s.on( directly`);
    assert.equal(modSrc.includes('createSocketEventRegistry('), true, `${modFile} must use createSocketEventRegistry`);
    assert.equal(modSrc.includes('reg.cleanup()'), true, `${modFile} must call reg.cleanup()`);
  }

  const roomActionsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/hooks/useRoomAndMessageActions.ts'), 'utf8');
  assert.equal(roomActionsSrc.includes('closeActiveMsgMenu()'), true, 'requestRoomSwitch must close active msg menu');

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.equal(appSrc.includes('setEditingMsgText'), false);
  assert.equal(appSrc.includes('useState<MicSlot[]>'), false);
  assert.equal(appSrc.includes('[pingLatency,'), false);
  assert.equal(appSrc.includes('[micTurnTimers,'), false);
  assert.equal(appSrc.includes('[uploadProgress,'), false);
  assert.equal(appSrc.includes('[wallUploadProgress,'), false);
  assert.equal(appSrc.includes('[storyUploadProgress,'), false);
  assert.equal(appSrc.includes('[liveFloatingReactions,'), false);
  assert.equal(appSrc.includes('resetAllMicStateStores()'), true);
  assert.equal(appSrc.includes('resetTransientUiStores()'), true);
  assert.equal(appSrc.includes('closeActiveMsgMenu()'), true);
  assert.equal(appSrc.includes('closeActivePmMenu()'), true);
  assert.equal(appSrc.includes('setMicTurnTimersState({});'), false);
  assert.equal(appSrc.includes('<LiveMicNetQualityPill'), true);
  assert.equal(appSrc.includes('<MainUploadProgressBanner'), true);
  assert.equal(appSrc.includes('<PersistentBackgroundAudioEngine'), true);
  assert.equal(appSrc.includes('<AppRoomEnhancementsHost'), true);
  assert.equal(appSrc.includes('<AppDialogModal'), true);
  assert.equal(appSrc.includes('<AppAudioAndMediaModalsHost'), true);
  assert.equal(appSrc.includes('<AppMemberAndThemeModalsHost'), true);
  assert.equal(appSrc.includes('<AppDrawersHost'), true);

  const memberModalsHostSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AppMemberAndThemeModalsHost.tsx'), 'utf8');
  assert.equal(memberModalsHostSrc.includes('<StoryUploadProgressOverlay'), true);

  const presenceSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/socket/registerPresenceAndRosterSocketEvents.ts'), 'utf8');
  assert.match(presenceSrc, /reg\.on\('leftRoomSuccess',\s*\(\)\s*=>\s*\{\s*closeActiveMsgMenu\(\);/);

  const registrySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/socket/socketEventRegistry.ts'), 'utf8');
  assert.equal(/\bany\b/.test(registrySrc), false, 'socketEventRegistry.ts must not use any');

  assert.equal(appSrc.includes("const handleCloseDrawer = useCallback(() => setActiveDrawer('none'), []);"), true);
  assert.equal(appSrc.includes('onCloseDrawer={handleCloseDrawer}'), true);

  const cleanedUiFiles = [
    'src/App.tsx',
    'src/components/ThemeAndWallpaperCenter.tsx',
    'src/components/RoomAndMemberModals.tsx',
    'src/components/LoginScreen.tsx',
    'src/components/AudioAlertsAndRevealModals.tsx',
    'src/components/PrivateCallOverlay.tsx',
    'src/components/admin/AdminSecurityTab.tsx',
    'src/components/admin/AdminEmblemsTab.tsx',
    'src/components/admin/AdminModerationTab.tsx'
  ];
  for (const rel of cleanedUiFiles) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(src.includes('transition-all'), false, `${rel} must not use transition-all`);
    assert.equal(/backdrop-blur/.test(src), false, `${rel} must not use backdrop-blur`);
    assert.equal(src.includes('animate-bounce'), false, `${rel} must not use animate-bounce`);
    assert.equal(src.includes('animate-ping'), false, `${rel} must not use animate-ping`);
  }

  const widgetsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/TransientUiWidgets.tsx'), 'utf8');
  assert.equal(widgetsSrc.includes('useStoreActiveMicSpeakers'), false);
  assert.equal(widgetsSrc.includes('MainUploadProgressBanner'), true);

  const pmDrawerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/PrivateChatDrawerPanel.tsx'), 'utf8');
  assert.equal(pmDrawerSrc.includes('drop-shadow-xs'), false);
  assert.equal(pmDrawerSrc.includes('closeActivePmMenu()'), true);

  const micSlotsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MicSlotsBar.tsx'), 'utf8');
  assert.equal(micSlotsSrc.includes('drop-shadow-xs'), false);

  const rosterSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MembersRosterDrawer.tsx'), 'utf8');
  assert.equal(rosterSrc.includes('drop-shadow-xs'), false);

  const roomsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/RoomsDrawerPanel.tsx'), 'utf8');
  assert.equal(roomsSrc.includes('drop-shadow'), false);
});

test('micStateStore, pmMenuStore, and transientUiStore manage isolated state and clean resets', async () => {
  const {
    DEFAULT_MIC_SLOTS,
    getLatestMicVolume,
    getLiveMicNetQualitySnapshot,
    getMicSlotsSnapshot,
    getMicTurnTimersSnapshot,
    getPingLatencySnapshot,
    resetAllMicStateStores,
    setLiveMicNetQualityState,
    setMicSlotsState,
    setMicTurnTimersState,
    setMicVolumeState,
    setPingLatencyState,
    subscribeMicSlots,
    subscribePingLatency
  } = await import('../src/utils/micStateStore');
  const {
    closeActivePmMenu,
    getActivePmMenuSubscriberCount,
    isPmMenuOpenSnapshot,
    subscribeActivePmMenu,
    toggleActivePmMenu
  } = await import('../src/utils/pmMenuStore');
  const {
    getLiveFloatingReactionsSnapshot,
    getMainUploadProgressSnapshot,
    getStoryUploadProgressSnapshot,
    getWallUploadProgressSnapshot,
    resetTransientUiStores,
    setLiveFloatingReactionsState,
    setMainUploadProgressState,
    setStoryUploadProgressState,
    setWallUploadProgressState,
    subscribeMainUploadProgress,
    subscribeWallUploadProgress
  } = await import('../src/utils/transientUiStore');

  resetAllMicStateStores();
  let slotCalls = 0;
  let pingCalls = 0;
  const unsubSlots = subscribeMicSlots(() => {
    slotCalls += 1;
  });
  const unsubPing = subscribePingLatency(() => {
    pingCalls += 1;
  });

  setMicVolumeState(0.75);
  assert.equal(getLatestMicVolume(), 0.75);
  assert.equal(slotCalls, 0);
  assert.equal(pingCalls, 0);

  setPingLatencyState(42);
  assert.equal(getPingLatencySnapshot(), 42);
  assert.equal(pingCalls, 1);
  assert.equal(slotCalls, 0);

  const customSlots = DEFAULT_MIC_SLOTS.map((s) => (s.slotNumber === 1 ? { ...s, user: { id: 'u1', username: 'Ali' } as never } : s));
  setMicSlotsState(customSlots);
  assert.equal(getMicSlotsSnapshot()[0].user?.username, 'Ali');
  assert.equal(slotCalls, 1);
  assert.equal(pingCalls, 1);

  setMicTurnTimersState({ 1: { endsAt: 99999, totalSeconds: 60, username: 'Ali' } });
  assert.equal(getMicTurnTimersSnapshot()[1]?.username, 'Ali');

  setLiveMicNetQualityState({ label: 'ممتاز', tone: 'good', jitterMs: 5, lossPct: 0, pingMs: 42 });
  assert.equal(getLiveMicNetQualitySnapshot()?.label, 'ممتاز');

  resetAllMicStateStores();
  assert.equal(getLatestMicVolume(), 0);
  assert.equal(getPingLatencySnapshot(), null);
  assert.equal(getMicSlotsSnapshot(), DEFAULT_MIC_SLOTS);
  assert.equal(Object.keys(getMicTurnTimersSnapshot()).length, 0);
  assert.equal(getLiveMicNetQualitySnapshot(), null);
  unsubSlots();
  unsubPing();

  // pmMenuStore
  closeActivePmMenu();
  let pmMenuCalls = 0;
  const unsubPmMenu = subscribeActivePmMenu(() => {
    pmMenuCalls += 1;
  });
  assert.equal(getActivePmMenuSubscriberCount(), 1);
  toggleActivePmMenu('sara', 'pm1');
  assert.equal(isPmMenuOpenSnapshot('sara', 'pm1'), true);
  assert.equal(isPmMenuOpenSnapshot('ali', 'pm1'), false);
  assert.equal(pmMenuCalls, 1);
  toggleActivePmMenu('sara', 'pm1');
  assert.equal(isPmMenuOpenSnapshot('sara', 'pm1'), false);
  assert.equal(pmMenuCalls, 2);
  unsubPmMenu();
  assert.equal(getActivePmMenuSubscriberCount(), 0);

  // transientUiStore
  resetTransientUiStores();
  let mainCalls = 0;
  let wallCalls = 0;
  const unsubMain = subscribeMainUploadProgress(() => {
    mainCalls += 1;
  });
  const unsubWall = subscribeWallUploadProgress(() => {
    wallCalls += 1;
  });
  setMainUploadProgressState(35);
  setWallUploadProgressState(55);
  setStoryUploadProgressState(80);
  setLiveFloatingReactionsState([{ id: 'r1', emoji: '🔥', left: 30 }]);
  assert.equal(getMainUploadProgressSnapshot(), 35);
  assert.equal(getWallUploadProgressSnapshot(), 55);
  assert.equal(getStoryUploadProgressSnapshot(), 80);
  assert.equal(getLiveFloatingReactionsSnapshot().length, 1);
  assert.equal(mainCalls, 1);
  assert.equal(wallCalls, 1);
  resetTransientUiStores();
  assert.equal(getMainUploadProgressSnapshot(), null);
  assert.equal(getWallUploadProgressSnapshot(), null);
  assert.equal(getStoryUploadProgressSnapshot(), 0);
  assert.equal(getLiveFloatingReactionsSnapshot().length, 0);
  unsubMain();
  unsubWall();
});
