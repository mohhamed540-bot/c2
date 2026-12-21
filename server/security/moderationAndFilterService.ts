import { sharedClusterStore, type ClusterModerationSnapshot } from '../cluster/sharedClusterStore.ts';
import {
  emitToAuthorizedStaff,
  getRoleLevel,
  hasPermission,
  isStaffUser,
  isSupremeHassan,
  isUsernameSupremeHassan,
  saveAuditLogs
} from '../config/configStore.ts';
import { dataManager } from '../data/dataAdapter.ts';
import {
  broadcastRoomMicSlots,
  broadcastRoomUsers,
  emitPresenceDelta,
  emitRegisteredMemberDelta,
  emitRoomPresenceDelta,
  releaseUserMic
} from '../realtime/presenceAndBroadcastService.ts';
import {
  areFingerprintsFromSameDevice,
  getCrossBrowserHwId,
  getHardwareCore,
  getPersistentUid,
  normalizeDeviceFingerprint,
  parseFingerprintComponents
} from '../security/deviceFingerprint.ts';
import {
  isBannableIp,
  persistActiveSessions,
  revokeUserSessionTokens
} from '../security/sessionAndIdentityService.ts';
import {
  activeSessions,
  bannedDeviceFingerprints,
  bannedIps,
  bannedRecords,
  bannedUsers,
  filterAlerts,
  fingerprintToAccountsMap,
  getRegisteredMember,
  getRegisteredMemberByOriginalUsername,
  getServerIo,
  ipFilterViolationsMap,
  ipToAccountsMap,
  ipToFingerprintMap,
  jailedIps,
  jailedRecords,
  jailedUsernames,
  kickedCooldownMap,
  mutedDeviceFingerprints,
  mutedIps,
  mutedRecords,
  mutedUsers,
  registeredMembers,
  serverRuntimeHooks,
  serverState,
  users
} from '../state/serverState.ts';
import type {
  ActiveMuteMatchResult,
  BannedRecord,
  ConnectedUser,
  FilterAlert,
  JailedRecord,
  MonitorEvent,
  MutedRecord
} from '../types.ts';
import { serverLogger as logger } from '../utils/logger.ts';
import { RETENTION_HARD_CAPS } from '../utils/retentionAndMediaPolicy.ts';
import { sanitizeText } from '../utils/textAndCssSanitizers.ts';

export function canPerformModeration(
  actor: ConnectedUser,
  target: { id?: string; username: string; role: string } | undefined,
  action: string
): { allowed: boolean; reason?: string } {
  if (isSupremeHassan(actor)) {
    return { allowed: true };
  }
  const actorLevel = getRoleLevel(actor.role);

  if (target) {
    if (
      target.id &&
      target.id === actor.id &&
      (action === 'kick' ||
        action === 'kickFromRoom' ||
        action === 'ban' ||
        action === 'mute' ||
        action === 'muteVoice' ||
        action === 'deleteAvatar' ||
        action === 'jailUser' ||
        action === 'deleteAccount')
    ) {
      return { allowed: false, reason: 'لا يمكنك تطبيق العقوبات على نفسك.' };
    }
    if (
      target.username.toLowerCase() === actor.username.toLowerCase() &&
      (action === 'kick' ||
        action === 'kickFromRoom' ||
        action === 'ban' ||
        action === 'jailUser' ||
        action === 'deleteAccount')
    ) {
      return { allowed: false, reason: 'لا يمكنك تطبيق هذا الإجراء على حسابك الشخصي.' };
    }

    const targetLevel = getRoleLevel(target.role);
    const isSelfTarget = target.username.toLowerCase() === actor.username.toLowerCase();

    if (targetLevel >= actorLevel && !(action === 'toggleRoyalEntry' && isSelfTarget && hasPermission(actor.role, 'canManageRoyalEntry'))) {
      return {
        allowed: false,
        reason: `لا تملك صلاحية التحكم برتبة مساوية أو أعلى منك (رقم رتبتك: ${actorLevel}، ورقم رتبة المستهدف: ${targetLevel}). يستطيع العضو فقط التحكم بمن هم أقل منه رقماً.`
      };
    }
  }

  const actionPermissionMap: Record<string, string> = {
    ban: 'canBan',
    tempBan: 'canTempBan',
    unban: 'canUnban',
    kick: 'canKick',
    kickFromRoom: 'canKick',
    mute: 'canMute',
    unmute: 'canMute',
    unmuteText: 'canMute',
    getMutedList: 'canMute',
    muteVoice: 'canMuteVoice',
    unmuteVoice: 'canMuteVoice',
    pullMic: 'canPullMic',
    warn: 'canWarn',
    jailUser: 'canJail',
    unjailUser: 'canUnjail',
    deleteAvatar: 'canDeleteAvatar',
    updateAvatar: 'canEditMemberProfile',
    updateQuote: 'canEditMemberProfile',
    updateUsername: 'canEditMemberProfile',
    updateDisplayName: 'canEditMemberProfile',
    toggleRoyalEntry: 'canManageRoyalEntry',
    updateLikes: 'canEditLikes',
    updatePoints: 'canEditPoints',
    updateRole: 'canChangeRoles',
    updatePassword: 'canChangeMemberPassword',
    moveRoom: 'canMoveUsers',
    pullAllUsers: 'canMoveUsers',
    lockRoomChat: 'canLockRoom',
    setSlowMode: 'canSetSlowMode',
    lockRoomVoice: 'canLockVoice',
    toggleDeletedNotice: 'canChangeRoomSettings',
    setRoomPassword: 'canChangeRoomSettings',
    createRoom: 'canChangeRoomSettings',
    editRoom: 'canChangeRoomSettings',
    deleteRoom: 'canChangeRoomSettings',
    globalClearChat: 'canClearRoomChat',
    globalBroadcast: 'canBroadcast',
    adminSiren: 'canBroadcast',
    deleteAccount: 'canDeleteAccounts',
    revealNicks: 'canRevealNicks',
    resetName: 'canEditMemberProfile',
    assignHonorBadge: 'canAssignBadge',
    broadcastMessage: 'canBroadcast'
  };

  const requiredPerm = actionPermissionMap[action];
  if (!requiredPerm) {
    return { allowed: false, reason: 'عفواً، هذا الإجراء غير متاح أو لا تملك صلاحية تنفيذه.' };
  }
  const hasAccess =
    action === 'tempBan'
      ? hasPermission(actor.role, 'canTempBan') || hasPermission(actor.role, 'canBan')
      : action === 'createRoom'
        ? hasPermission(actor.role, 'canChangeRoomSettings') ||
          hasPermission(actor.role, 'canManageRooms') ||
          hasPermission(actor.role, 'canCreateRooms')
        : action === 'editRoom' || action === 'deleteRoom'
          ? hasPermission(actor.role, 'canChangeRoomSettings') || hasPermission(actor.role, 'canManageRooms')
          : hasPermission(actor.role, requiredPerm);
  if (!hasAccess) {
    return {
      allowed: false,
      reason: `عفواً، رتبتك لا تملك الصلاحية المطلوبة (${requiredPerm}) لتنفيذ هذا الإجراء.`
    };
  }

  return { allowed: true };
}

export function canModerateAuthorContent(
  actor: ConnectedUser,
  authorUsername: string,
  permKey?: string,
  opts?: { isEdit?: boolean }
): boolean {
  if (authorUsername.toLowerCase() === actor.username.toLowerCase()) return true;
  if (isSupremeHassan(actor)) return true;
  const actorLevel = getRoleLevel(actor.role);
  const liveAuthor = users.find((u) => u.username.toLowerCase() === authorUsername.toLowerCase());
  const regAuthor = getRegisteredMember(authorUsername)?.member;
  const authorRole = liveAuthor?.role || regAuthor?.role || 'member';
  const authorLevel = getRoleLevel(authorRole);
  if (authorLevel >= actorLevel) return false;
  if (opts?.isEdit) {
    return actor.role === 'admin' || actorLevel >= getRoleLevel('admin');
  }
  return permKey ? hasPermission(actor.role, permKey) : false;
}

export function logMonitorEvent(type: MonitorEvent['type'], description: string, actor: string, target?: string) {
  const io = getServerIo();
  const event: MonitorEvent = {
    id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    type,
    description,
    actor,
    target,
    time: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    timestamp: Date.now()
  };
  serverState.monitorLogs.unshift(event);
  if (serverState.monitorLogs.length > RETENTION_HARD_CAPS.MONITOR_LOGS_RAM_CAP) {
    serverState.monitorLogs.length = RETENTION_HARD_CAPS.MONITOR_LOGS_RAM_CAP;
  }
  saveAuditLogs();

  users.forEach((u) => {
    if (isStaffUser(u)) {
      io.to(u.id).emit('monitorEvent', event);
    }
  });
}

export function addFingerprintToBanSet(fp?: string) {
  if (!fp) return;
  const trimmed = fp.trim();
  if (!trimmed || trimmed === 'FP-DEV-STANDARD') return;
  bannedDeviceFingerprints.add(trimmed);
  const uid = getPersistentUid(trimmed);
  if (uid) {
    bannedDeviceFingerprints.add(`UID:${uid}`);
  }
  const core = getHardwareCore(trimmed);
  if (core) {
    bannedDeviceFingerprints.add(core);
  }
  const crossHw = getCrossBrowserHwId(trimmed);
  if (crossHw) {
    bannedDeviceFingerprints.add(`HW:${crossHw}`);
  }
}

export function getAllBanRecordIps(r: BannedRecord): string[] {
  const list = new Set<string>();
  const addIp = (ip?: string) => {
    if (!ip || typeof ip !== 'string') return;
    const t = ip.trim();
    const low = t.toLowerCase();
    if (
      !t ||
      low === '127.0.0.1' ||
      low === '::1' ||
      low === 'localhost' ||
      low === '0.0.0.0' ||
      low === '192.168.1.100' ||
      low === '192.168.1.1' ||
      low === 'unknown' ||
      t === 'غير مسجل' ||
      t === 'غير متوفر'
    ) {
      return;
    }
    list.add(t);
  };
  addIp(r.ip);
  if (Array.isArray(r.ips)) {
    r.ips.forEach((ip) => addIp(ip));
  }
  return Array.from(list);
}

export function getAllRecordFingerprints(r: BannedRecord): string[] {
  const list = new Set<string>();
  const addFp = (fp?: string) => {
    const norm = normalizeDeviceFingerprint(fp);
    if (norm && norm !== 'FP-DEV-STANDARD') list.add(norm);
  };
  addFp(r.deviceFingerprint);
  if (Array.isArray(r.deviceFingerprints)) {
    r.deviceFingerprints.forEach((f) => addFp(f));
  }
  return Array.from(list);
}

export function removeFingerprintFromBanSet(fp?: string) {
  if (!fp) return;
  const trimmed = fp.trim();
  if (!trimmed) return;
  const uid = getPersistentUid(trimmed);
  const core = getHardwareCore(trimmed);
  const crossHw = getCrossBrowserHwId(trimmed);
  const allActiveFps = Array.from(bannedRecords.values()).flatMap((r) => getAllRecordFingerprints(r));
  const activeUids = new Set(allActiveFps.map((f) => getPersistentUid(f)).filter(Boolean));
  const activeCores = new Set(allActiveFps.map((f) => getHardwareCore(f)).filter(Boolean));
  const activeCrossHws = new Set(allActiveFps.map((f) => getCrossBrowserHwId(f)).filter(Boolean));

  if (!allActiveFps.includes(trimmed)) {
    bannedDeviceFingerprints.delete(trimmed);
  }
  if (uid && !activeUids.has(uid)) {
    bannedDeviceFingerprints.delete(`UID:${uid}`);
  }
  if (core && !activeCores.has(core)) {
    bannedDeviceFingerprints.delete(core);
  }
  if (crossHw && !activeCrossHws.has(crossHw)) {
    bannedDeviceFingerprints.delete(`HW:${crossHw}`);
  }

  for (const entry of Array.from(bannedDeviceFingerprints)) {
    if (entry.startsWith('UID:')) {
      const eUid = entry.slice(4);
      if (uid && eUid === uid && !activeUids.has(eUid)) {
        bannedDeviceFingerprints.delete(entry);
      }
      continue;
    }
    if (entry.startsWith('HW:')) {
      const eHw = entry.slice(3);
      if (crossHw && eHw === crossHw && !activeCrossHws.has(eHw)) {
        bannedDeviceFingerprints.delete(entry);
      }
      continue;
    }
    const eUid = getPersistentUid(entry);
    const eCore = getHardwareCore(entry);
    const eHw = getCrossBrowserHwId(entry);
    const matchesTarget =
      entry === trimmed ||
      (uid && eUid === uid) ||
      (core && (entry === core || eCore === core)) ||
      (crossHw && eHw === crossHw) ||
      areFingerprintsFromSameDevice(trimmed, entry).match;
    if (!matchesTarget) continue;
    const claimedByOtherRecord = allActiveFps.some(
      (afp) =>
        afp === entry ||
        (eUid && getPersistentUid(afp) === eUid) ||
        (eCore && getHardwareCore(afp) === eCore) ||
        (eHw && getCrossBrowserHwId(afp) === eHw) ||
        areFingerprintsFromSameDevice(afp, entry).match
    );
    if (!claimedByOtherRecord) {
      bannedDeviceFingerprints.delete(entry);
    }
  }
}

export function recordBanBypassAttempt(
  matchedRecord: BannedRecord | undefined,
  clientIp?: string,
  incomingFp?: string,
  usernameLower?: string
) {
  const hasIp = Boolean(clientIp && isBannableIp(clientIp));
  if (hasIp) bannedIps.add(clientIp!.trim());
  const normFp = normalizeDeviceFingerprint(incomingFp);
  if (normFp && normFp !== 'FP-DEV-STANDARD') {
    addFingerprintToBanSet(normFp);
  }

  const targetRecords: BannedRecord[] = [];
  if (matchedRecord) {
    targetRecords.push(matchedRecord);
  } else {
    for (const r of bannedRecords.values()) {
      const rLow = r.username.toLowerCase();
      const rIps = getAllBanRecordIps(r);
      const rFps = getAllRecordFingerprints(r);
      if (
        (usernameLower && rLow === usernameLower) ||
        (hasIp && rIps.includes(clientIp!.trim())) ||
        (normFp && normFp !== 'FP-DEV-STANDARD' && rFps.some((rfp) => rfp === normFp || areFingerprintsFromSameDevice(normFp, rfp).match))
      ) {
        targetRecords.push(r);
      }
    }
  }

  targetRecords.forEach((rec) => {
    if (hasIp) {
      const cleanIp = clientIp!.trim();
      if (!Array.isArray(rec.ips)) {
        rec.ips = getAllBanRecordIps(rec);
      }
      if (!rec.ips.includes(cleanIp)) rec.ips.push(cleanIp);
      if (!rec.ip) rec.ip = cleanIp;
    }
    if (normFp && normFp !== 'FP-DEV-STANDARD') {
      if (!Array.isArray(rec.deviceFingerprints)) {
        rec.deviceFingerprints = getAllRecordFingerprints(rec);
      }
      if (!rec.deviceFingerprints.includes(normFp)) rec.deviceFingerprints.push(normFp);
      if (!rec.deviceFingerprint) rec.deviceFingerprint = normFp;
    }
  });
}

export function collectBanTargetIdentity(primaryUsername: string, extraIp?: string) {
  const cleanName = primaryUsername.trim();
  const lowerName = cleanName.toLowerCase();
  const liveTarget = users.find((u) => u.username.toLowerCase() === lowerName);
  const regFound = getRegisteredMember(cleanName);
  const regTarget = regFound?.member;

  const allIps = new Set<string>();
  const addIp = (ip?: string) => {
    if (ip && isBannableIp(ip)) allIps.add(ip.trim());
  };
  addIp(extraIp);
  addIp(liveTarget?.ipAddress);
  addIp(regTarget?.ipAddress);
  if (Array.isArray(regTarget?.ipHistory)) {
    regTarget.ipHistory.forEach((ip) => addIp(ip));
  }
  for (const [ip, nicks] of ipToAccountsMap.entries()) {
    if (Array.from(nicks).some((n) => n.toLowerCase() === lowerName)) {
      addIp(ip);
    }
  }
  for (const sObj of activeSessions.values()) {
    if (sObj.user?.username?.toLowerCase() === lowerName) {
      addIp(sObj.user.ipAddress);
    }
  }

  const allFps = new Set<string>();
  const addFp = (fp?: unknown) => {
    const norm = normalizeDeviceFingerprint(fp);
    if (norm && norm !== 'FP-DEV-STANDARD') allFps.add(norm);
  };
  addFp(liveTarget?.deviceFingerprint);
  addFp(regTarget?.deviceFingerprint);
  if (Array.isArray(regTarget?.fingerprintHistory)) {
    regTarget.fingerprintHistory.forEach((f) => addFp(f));
  }
  allIps.forEach((ip) => {
    if (ipToFingerprintMap.has(ip)) addFp(ipToFingerprintMap.get(ip));
  });
  for (const sObj of activeSessions.values()) {
    if (sObj.user?.username?.toLowerCase() === lowerName) {
      addFp(sObj.user.deviceFingerprint);
    }
  }

  const associatedAccounts = new Set<string>([cleanName]);
  const addAccount = (acc?: string) => {
    const c = (acc || '').trim();
    if (!c || isUsernameSupremeHassan(c) || serverRuntimeHooks.isBotUsername(c)) return;
    associatedAccounts.add(c);
  };

  allIps.forEach((ip) => {
    ipToAccountsMap.get(ip)?.forEach((acc) => addAccount(acc));
    for (const [mName, mData] of Object.entries(registeredMembers)) {
      if (mData && (mData.ipAddress === ip || (Array.isArray(mData.ipHistory) && mData.ipHistory.includes(ip)))) {
        addAccount(mName);
      }
    }
  });

  allFps.forEach((fpItem) => {
    fingerprintToAccountsMap.get(fpItem)?.forEach((acc) => addAccount(acc));
    const uid = getPersistentUid(fpItem);
    if (uid) fingerprintToAccountsMap.get(`UID:${uid}`)?.forEach((acc) => addAccount(acc));
    const core = getHardwareCore(fpItem);
    if (core) {
      fingerprintToAccountsMap.get(core)?.forEach((acc) => addAccount(acc));
      fingerprintToAccountsMap.get(`CORE:${core}`)?.forEach((acc) => addAccount(acc));
    }
    const crossHw = getCrossBrowserHwId(fpItem);
    if (crossHw && crossHw !== 'hwerr') {
      fingerprintToAccountsMap.get(`HW:${crossHw}`)?.forEach((acc) => addAccount(acc));
    }
    const comps = parseFingerprintComponents(fpItem);
    if (comps?.webglHash && comps?.audioHash && comps.webglHash !== 'wglerr' && comps.audioHash !== 'auderr') {
      fingerprintToAccountsMap
        .get(`HARDWARE:${comps.os}_${comps.cores}_${comps.webglHash}_${comps.audioHash}`)
        ?.forEach((acc) => addAccount(acc));
    }
  });

  associatedAccounts.forEach((acc) => {
    const m = getRegisteredMember(acc)?.member;
    if (m) {
      addIp(m.ipAddress);
      if (Array.isArray(m.ipHistory)) m.ipHistory.forEach((ip) => addIp(ip));
      addFp(m.deviceFingerprint);
      if (Array.isArray(m.fingerprintHistory)) m.fingerprintHistory.forEach((f) => addFp(f));
    }
  });

  const targetIpsList = Array.from(allIps);
  const targetFingerprintsList = Array.from(allFps);
  return {
    liveTarget,
    regTarget,
    targetIp: targetIpsList[0],
    targetIpsList,
    targetFingerprint: targetFingerprintsList[0],
    targetFingerprintsList,
    associatedAccounts: Array.from(associatedAccounts)
  };
}

export function liftComprehensiveBan(targetIdentifier: string): {
  removedRecordsCount: number;
  clearedAccounts: string[];
  clearedIps: string[];
  clearedFingerprintsCount: number;
} {
  const cleanId = (targetIdentifier || '').trim();
  const lowerId = cleanId.toLowerCase();
  if (!cleanId) {
    return { removedRecordsCount: 0, clearedAccounts: [], clearedIps: [], clearedFingerprintsCount: 0 };
  }

  const visitedAccounts = new Set<string>();
  const visitedIps = new Set<string>();
  const visitedFps = new Set<string>();
  const matchedRecordKeys = new Set<string>();

  const accountQueue: string[] = [];
  const ipQueue: string[] = [];
  const fpQueue: string[] = [];

  const enqueueAccount = (rawName?: string) => {
    const clean = (rawName || '').trim();
    if (!clean) return;
    const low = clean.toLowerCase();
    if (isUsernameSupremeHassan(low) || serverRuntimeHooks.isBotUsername(clean)) return;
    if (!visitedAccounts.has(low)) {
      visitedAccounts.add(low);
      accountQueue.push(low);
    }
    const byKey = getRegisteredMember(clean);
    if (byKey) {
      const kLow = byKey.key.toLowerCase();
      if (!visitedAccounts.has(kLow)) {
        visitedAccounts.add(kLow);
        accountQueue.push(kLow);
      }
      const origLow = byKey.member.originalUsername?.trim().toLowerCase();
      if (origLow && !visitedAccounts.has(origLow)) {
        visitedAccounts.add(origLow);
        accountQueue.push(origLow);
      }
    }
    const byOrig = getRegisteredMemberByOriginalUsername(clean);
    if (byOrig) {
      const kLow = byOrig.key.toLowerCase();
      if (!visitedAccounts.has(kLow)) {
        visitedAccounts.add(kLow);
        accountQueue.push(kLow);
      }
    }
  };

  const enqueueIp = (rawIp?: string) => {
    if (!rawIp || typeof rawIp !== 'string') return;
    const t = rawIp.trim();
    if (!isBannableIp(t)) return;
    if (!visitedIps.has(t)) {
      visitedIps.add(t);
      ipQueue.push(t);
    }
  };

  const enqueueFp = (rawFp?: unknown) => {
    const norm = normalizeDeviceFingerprint(rawFp);
    if (!norm || norm === 'FP-DEV-STANDARD') return;
    if (!visitedFps.has(norm)) {
      visitedFps.add(norm);
      fpQueue.push(norm);
    }
  };

  const enqueueRecord = (recKeyLower: string, rec: BannedRecord) => {
    matchedRecordKeys.add(recKeyLower);
    enqueueAccount(rec.username);
    getAllBanRecordIps(rec).forEach(enqueueIp);
    getAllRecordFingerprints(rec).forEach(enqueueFp);
  };

  const doesFpPairMatch = (fpA: string, fpB: string): boolean => {
    if (fpA === fpB) return true;
    const uidA = getPersistentUid(fpA);
    const uidB = getPersistentUid(fpB);
    if (uidA && uidB && uidA === uidB) return true;
    const coreA = getHardwareCore(fpA);
    const coreB = getHardwareCore(fpB);
    if (coreA && coreB && coreA === coreB) return true;
    const hwA = getCrossBrowserHwId(fpA);
    const hwB = getCrossBrowserHwId(fpB);
    if (hwA && hwB && hwA !== 'hwerr' && hwA === hwB) return true;
    return areFingerprintsFromSameDevice(fpA, fpB).match;
  };

  if (isBannableIp(cleanId) && (bannedIps.has(cleanId) || ipToAccountsMap.has(cleanId))) {
    enqueueIp(cleanId);
  }
  if (
    cleanId.includes('||') ||
    cleanId.startsWith('UID:') ||
    cleanId.startsWith('HW:') ||
    bannedDeviceFingerprints.has(cleanId) ||
    fingerprintToAccountsMap.has(cleanId)
  ) {
    if (cleanId.startsWith('UID:')) {
      fingerprintToAccountsMap.get(cleanId)?.forEach(enqueueAccount);
    } else if (cleanId.startsWith('HW:')) {
      fingerprintToAccountsMap.get(cleanId)?.forEach(enqueueAccount);
    } else {
      enqueueFp(cleanId);
    }
  }
  enqueueAccount(cleanId);

  for (const [k, v] of bannedRecords.entries()) {
    const vIps = getAllBanRecordIps(v);
    const vFps = getAllRecordFingerprints(v);
    if (v.username.toLowerCase() === lowerId || v.ip === cleanId || vIps.includes(cleanId) || vFps.includes(cleanId)) {
      enqueueRecord(k, v);
    }
  }

  let safetySteps = 0;
  while ((accountQueue.length > 0 || ipQueue.length > 0 || fpQueue.length > 0) && safetySteps < 2000) {
    safetySteps++;

    while (accountQueue.length > 0) {
      const accLower = accountQueue.shift()!;
      const rec = bannedRecords.get(accLower);
      if (rec) enqueueRecord(accLower, rec);

      const reg = getRegisteredMember(accLower)?.member || getRegisteredMemberByOriginalUsername(accLower)?.member;
      if (reg) {
        enqueueIp(reg.ipAddress);
        if (Array.isArray(reg.ipHistory)) reg.ipHistory.forEach(enqueueIp);
        enqueueFp(reg.deviceFingerprint);
        if (Array.isArray(reg.fingerprintHistory)) reg.fingerprintHistory.forEach(enqueueFp);
      }

      users.forEach((u) => {
        if (u.username.toLowerCase() === accLower) {
          enqueueIp(u.ipAddress);
          enqueueFp(u.deviceFingerprint);
        }
      });
      for (const sObj of activeSessions.values()) {
        if (sObj.user?.username?.toLowerCase() === accLower) {
          enqueueIp(sObj.user.ipAddress);
          enqueueFp(sObj.user.deviceFingerprint);
        }
      }
      for (const [ip, nicks] of ipToAccountsMap.entries()) {
        if (Array.from(nicks).some((n) => n.toLowerCase() === accLower)) {
          enqueueIp(ip);
        }
      }
    }

    while (ipQueue.length > 0) {
      const ip = ipQueue.shift()!;
      ipToAccountsMap.get(ip)?.forEach(enqueueAccount);
      const mappedFp = ipToFingerprintMap.get(ip);
      if (mappedFp) enqueueFp(mappedFp);

      for (const [mName, mData] of Object.entries(registeredMembers)) {
        if (mData && (mData.ipAddress === ip || (Array.isArray(mData.ipHistory) && mData.ipHistory.includes(ip)))) {
          enqueueAccount(mName);
        }
      }
      users.forEach((u) => {
        if (u.ipAddress === ip) {
          enqueueAccount(u.username);
          enqueueFp(u.deviceFingerprint);
        }
      });
      for (const sObj of activeSessions.values()) {
        if (sObj.user?.ipAddress === ip) {
          enqueueAccount(sObj.user.username);
          enqueueFp(sObj.user.deviceFingerprint);
        }
      }
      for (const [k, r] of bannedRecords.entries()) {
        if (r.ip === ip || getAllBanRecordIps(r).includes(ip)) {
          enqueueRecord(k, r);
        }
      }
    }

    while (fpQueue.length > 0) {
      const fp = fpQueue.shift()!;
      fingerprintToAccountsMap.get(fp)?.forEach(enqueueAccount);
      const uid = getPersistentUid(fp);
      if (uid) fingerprintToAccountsMap.get(`UID:${uid}`)?.forEach(enqueueAccount);
      const core = getHardwareCore(fp);
      if (core) {
        fingerprintToAccountsMap.get(core)?.forEach(enqueueAccount);
        fingerprintToAccountsMap.get(`CORE:${core}`)?.forEach(enqueueAccount);
      }
      const crossHw = getCrossBrowserHwId(fp);
      if (crossHw && crossHw !== 'hwerr') {
        fingerprintToAccountsMap.get(`HW:${crossHw}`)?.forEach(enqueueAccount);
      }
      const comps = parseFingerprintComponents(fp);
      if (comps?.webglHash && comps?.audioHash && comps.webglHash !== 'wglerr' && comps.audioHash !== 'auderr') {
        fingerprintToAccountsMap
          .get(`HARDWARE:${comps.os}_${comps.cores}_${comps.webglHash}_${comps.audioHash}`)
          ?.forEach(enqueueAccount);
      }

      for (const [mName, mData] of Object.entries(registeredMembers)) {
        if (!mData) continue;
        const mFps = [mData.deviceFingerprint, ...(Array.isArray(mData.fingerprintHistory) ? mData.fingerprintHistory : [])].filter(Boolean) as string[];
        for (const mf of mFps) {
          if (doesFpPairMatch(fp, mf)) {
            enqueueAccount(mName);
            enqueueFp(mf);
            break;
          }
        }
      }

      users.forEach((u) => {
        if (u.deviceFingerprint && doesFpPairMatch(fp, u.deviceFingerprint)) {
          enqueueAccount(u.username);
          enqueueFp(u.deviceFingerprint);
        }
      });
      for (const sObj of activeSessions.values()) {
        if (sObj.user?.deviceFingerprint && doesFpPairMatch(fp, sObj.user.deviceFingerprint)) {
          enqueueAccount(sObj.user.username);
          enqueueFp(sObj.user.deviceFingerprint);
        }
      }
      for (const [k, r] of bannedRecords.entries()) {
        const rFps = getAllRecordFingerprints(r);
        if (rFps.some((rfp) => doesFpPairMatch(fp, rfp))) {
          enqueueRecord(k, r);
        }
      }
      for (const bfp of bannedDeviceFingerprints) {
        if (!bfp.startsWith('UID:') && !bfp.startsWith('HW:') && doesFpPairMatch(fp, bfp)) {
          enqueueFp(bfp);
        }
      }
    }
  }

  matchedRecordKeys.forEach((k) => bannedRecords.delete(k));

  visitedAccounts.forEach((accLower) => {
    if (!bannedRecords.has(accLower)) {
      bannedUsers.delete(accLower);
    }
  });
  bannedUsers.delete(lowerId);

  const clearedIps: string[] = [];
  visitedIps.forEach((ip) => {
    const otherUsesIp = Array.from(bannedRecords.values()).some((r) => r.ip === ip || getAllBanRecordIps(r).includes(ip));
    if (!otherUsesIp) {
      bannedIps.delete(ip);
      clearedIps.push(ip);
    }
    ipFilterViolationsMap.delete(ip);
  });
  if (bannedIps.has(cleanId)) {
    const otherUsesRaw = Array.from(bannedRecords.values()).some((r) => r.ip === cleanId || getAllBanRecordIps(r).includes(cleanId));
    if (!otherUsesRaw) {
      bannedIps.delete(cleanId);
      if (!clearedIps.includes(cleanId)) clearedIps.push(cleanId);
    }
  }

  visitedFps.forEach((fpItem) => {
    removeFingerprintFromBanSet(fpItem);
  });
  if (cleanId.startsWith('UID:') || cleanId.startsWith('HW:') || cleanId.includes('||')) {
    bannedDeviceFingerprints.delete(cleanId);
    removeFingerprintFromBanSet(cleanId);
  }

  return {
    removedRecordsCount: matchedRecordKeys.size,
    clearedAccounts: Array.from(visitedAccounts),
    clearedIps,
    clearedFingerprintsCount: visitedFps.size
  };
}

export function cleanExpiredBans(): boolean {
  const now = Date.now();
  let changed = false;
  const expiredUsernames = new Set<string>();
  for (const [key, record] of Array.from(bannedRecords.entries())) {
    if (record.ipExpiresAt && record.ipExpiresAt > 0 && record.ipExpiresAt <= now) {
      const expiredIps = getAllBanRecordIps(record);
      if (expiredIps.length > 0 || record.ip) {
        record.ip = undefined;
        record.ips = [];
        record.ipExpiresAt = undefined;
        expiredIps.forEach((ip) => {
          const stillUsed = Array.from(bannedRecords.values()).some(
            (r) =>
              (!r.ipExpiresAt || r.ipExpiresAt > now) &&
              (r.ip === ip || getAllBanRecordIps(r).includes(ip))
          );
          if (!stillUsed) {
            bannedIps.delete(ip);
          }
        });
        changed = true;
        logMonitorEvent('ban', `انتهت صلاحية حظر IP المشترك (CGNAT 24h) للعضو [${record.username}] مع بقاء حظر بصمة الجهاز والاسم سارياً.`, 'النظام الأمني');
      } else {
        record.ipExpiresAt = undefined;
      }
    }
    if (record.expiresAt && record.expiresAt > 0 && record.expiresAt <= now) {
      expiredUsernames.add(record.username);
      bannedRecords.delete(key);
      bannedUsers.delete(record.username.toLowerCase());
      const recIps = getAllBanRecordIps(record);
      recIps.forEach((ip) => {
        const otherUsesIp = Array.from(bannedRecords.values()).some((r) => r.ip === ip || getAllBanRecordIps(r).includes(ip));
        if (!otherUsesIp) {
          bannedIps.delete(ip);
        }
        ipToAccountsMap.get(ip)?.forEach((acc) => {
          if (!bannedRecords.has(acc.toLowerCase())) {
            bannedUsers.delete(acc.toLowerCase());
            expiredUsernames.add(acc);
          }
        });
      });
      getAllRecordFingerprints(record).forEach((fpItem) => {
        removeFingerprintFromBanSet(fpItem);
        fingerprintToAccountsMap.get(fpItem)?.forEach((acc) => {
          if (!bannedRecords.has(acc.toLowerCase())) {
            bannedUsers.delete(acc.toLowerCase());
            expiredUsernames.add(acc);
          }
        });
        const uid = getPersistentUid(fpItem);
        if (uid) {
          fingerprintToAccountsMap.get(`UID:${uid}`)?.forEach((acc) => {
            if (!bannedRecords.has(acc.toLowerCase())) {
              bannedUsers.delete(acc.toLowerCase());
              expiredUsernames.add(acc);
            }
          });
        }
        const core = getHardwareCore(fpItem);
        if (core) {
          fingerprintToAccountsMap.get(core)?.forEach((acc) => {
            if (!bannedRecords.has(acc.toLowerCase())) {
              bannedUsers.delete(acc.toLowerCase());
              expiredUsernames.add(acc);
            }
          });
        }
      });
      changed = true;
      logMonitorEvent('ban', `انتهت مدة الحظر المؤقت تلقائياً للمستخدم [${record.username}] (${record.ip || 'بدون IP'})`, 'النظام الأمني');
    }
  }
  if (changed) {
    saveBans();
    emitToAuthorizedStaff('bannedListUpdated', Array.from(bannedRecords.values()), 'canUnban');
    expiredUsernames.forEach((uname) => {
      if (getRegisteredMember(uname)) {
        emitRegisteredMemberDelta('upsert', uname);
      }
    });
  }
  return changed;
}

export function saveBans(opts: { skipClusterSync?: boolean } = {}) {
  try {
    const data = {
      records: Array.from(bannedRecords.values()),
      ips: Array.from(bannedIps),
      deviceFingerprints: Array.from(bannedDeviceFingerprints)
    };
    dataManager.saveBans(data);
    if (!opts.skipClusterSync && sharedClusterStore.getStatus().redisConnected) {
      syncModerationSnapshotToCluster();
    }
  } catch (err) {
    logger.error('Error saving bans:', err);
  }
}

export function loadBans() {
  try {
    const seed = {
      records: [
        {
          username: 'spammer_bot',
          ip: '192.168.1.105',
          reason: 'إرسال روابط دعائية مخالفة وإزعاج الأعضاء',
          bannedBy: 'admin',
          timestamp: Date.now() - 3600000
        },
        {
          username: 'bad_user_99',
          ip: '10.0.0.44',
          reason: 'تلفظ بكلمات خادشة للحياء والآداب العامة',
          bannedBy: 'Sajan',
          timestamp: Date.now() - 7200000
        }
      ],
      ips: ['192.168.1.105', '10.0.0.44'],
      deviceFingerprints: []
    };
    const parsed = dataManager.loadBansSync(seed);
    if (parsed && typeof parsed === 'object') {
      bannedRecords.clear();
      bannedUsers.clear();
      bannedIps.clear();
      bannedDeviceFingerprints.clear();
    }
    if (parsed && Array.isArray(parsed.records)) {
      const nowLoad = Date.now();
      parsed.records.forEach((r: BannedRecord) => {
        bannedRecords.set(r.username.toLowerCase(), r);
        bannedUsers.add(r.username.toLowerCase());
        if (!r.ipExpiresAt || r.ipExpiresAt > nowLoad) {
          getAllBanRecordIps(r).forEach((ip) => bannedIps.add(ip));
        }
        getAllRecordFingerprints(r).forEach((fp) => addFingerprintToBanSet(fp));
      });
    }
    if (parsed && Array.isArray(parsed.ips)) {
      const nowLoad = Date.now();
      const activeIpsFromRecords = new Set<string>();
      for (const r of bannedRecords.values()) {
        if (!r.ipExpiresAt || r.ipExpiresAt > nowLoad) {
          getAllBanRecordIps(r).forEach((ip) => activeIpsFromRecords.add(ip));
        }
      }
      parsed.ips.forEach((ip: string) => {
        const hasExpiredOnly = Array.from(bannedRecords.values()).some(
          (r) => r.ipExpiresAt && r.ipExpiresAt <= nowLoad && (r.ip === ip || getAllBanRecordIps(r).includes(ip))
        );
        if (!hasExpiredOnly || activeIpsFromRecords.has(ip)) {
          bannedIps.add(ip);
        }
      });
    }
    if (parsed && Array.isArray(parsed.deviceFingerprints)) {
      parsed.deviceFingerprints.forEach((fp: string) => addFingerprintToBanSet(fp));
    }
  } catch (err) {
    logger.error('Error loading bans:', err);
  }
}

export function saveJailed(opts: { skipClusterSync?: boolean } = {}) {
  try {
    const data = {
      records: Array.from(jailedRecords.values()),
      ips: Array.from(jailedIps)
    };
    dataManager.saveJailed(data);
    if (!opts.skipClusterSync && sharedClusterStore.getStatus().redisConnected) {
      syncModerationSnapshotToCluster();
    }
  } catch (err) {
    logger.error('Error saving jailed records:', err);
  }
}

export function loadJailed() {
  try {
    const parsed = dataManager.loadJailedSync<{ records: JailedRecord[]; ips: string[] }>({ records: [], ips: [] });
    if (parsed && Array.isArray(parsed.records)) {
      parsed.records.forEach((r: JailedRecord) => {
        jailedRecords.set(r.username.toLowerCase(), r);
        jailedUsernames.add(r.username.toLowerCase());
        if (r.ip) jailedIps.add(r.ip);
      });
    }
    if (parsed && Array.isArray(parsed.ips)) {
      parsed.ips.forEach((ip: string) => jailedIps.add(ip));
    }
  } catch (err) {
    logger.error('Error loading jailed records:', err);
  }
}

export function getAllMuteRecordFingerprints(r: MutedRecord): string[] {
  const list = new Set<string>();
  if (r.deviceFingerprint) list.add(r.deviceFingerprint);
  if (Array.isArray(r.deviceFingerprints)) {
    r.deviceFingerprints.forEach((f) => {
      if (f) list.add(f);
    });
  }
  return Array.from(list);
}

export function getAllMuteRecordIps(r: MutedRecord): string[] {
  const list = new Set<string>();
  if (r.ip && isBannableIp(r.ip)) list.add(r.ip);
  if (Array.isArray(r.ips)) {
    r.ips.forEach((ip) => {
      if (ip && isBannableIp(ip)) list.add(ip);
    });
  }
  return Array.from(list);
}

export function addFingerprintToMuteSet(fp?: string) {
  if (!fp) return;
  const trimmed = fp.trim();
  if (!trimmed || trimmed === 'FP-DEV-STANDARD') return;
  mutedDeviceFingerprints.add(trimmed);
  const uid = getPersistentUid(trimmed);
  if (uid) {
    mutedDeviceFingerprints.add(`UID:${uid}`);
  }
  const core = getHardwareCore(trimmed);
  if (core) {
    mutedDeviceFingerprints.add(core);
  }
  const crossHw = getCrossBrowserHwId(trimmed);
  if (crossHw) {
    mutedDeviceFingerprints.add(`HW:${crossHw}`);
  }
}

export function removeFingerprintFromMuteSet(fp?: string) {
  if (!fp) return;
  const trimmed = fp.trim();
  if (!trimmed) return;
  const uid = getPersistentUid(trimmed);
  const core = getHardwareCore(trimmed);
  const crossHw = getCrossBrowserHwId(trimmed);
  const allActiveFps = Array.from(mutedRecords.values()).flatMap((r) => getAllMuteRecordFingerprints(r));
  if (!allActiveFps.includes(trimmed)) {
    mutedDeviceFingerprints.delete(trimmed);
  }
  if (uid && !allActiveFps.some((f) => getPersistentUid(f) === uid)) {
    mutedDeviceFingerprints.delete(`UID:${uid}`);
  }
  if (core && !allActiveFps.some((f) => getHardwareCore(f) === core)) {
    mutedDeviceFingerprints.delete(core);
  }
  if (crossHw && !allActiveFps.some((f) => getCrossBrowserHwId(f) === crossHw)) {
    mutedDeviceFingerprints.delete(`HW:${crossHw}`);
  }
}

export function saveMutes(opts: { skipClusterSync?: boolean } = {}) {
  try {
    const data = {
      records: Array.from(mutedRecords.values()),
      ips: Array.from(mutedIps),
      deviceFingerprints: Array.from(mutedDeviceFingerprints)
    };
    dataManager.saveMuted(data);
    if (!opts.skipClusterSync && sharedClusterStore.getStatus().redisConnected) {
      syncModerationSnapshotToCluster();
    }
  } catch (err) {
    logger.error('Error saving muted records:', err);
  }
}

export function loadMutes() {
  try {
    mutedRecords.clear();
    mutedUsers.clear();
    mutedIps.clear();
    mutedDeviceFingerprints.clear();
    const parsed = dataManager.loadMutedSync<{ records: MutedRecord[]; ips: string[]; deviceFingerprints?: string[] }>({
      records: [],
      ips: [],
      deviceFingerprints: []
    });
    if (parsed && Array.isArray(parsed.records)) {
      parsed.records.forEach((r: MutedRecord) => {
        if (!r || !r.username) return;
        const normalized: MutedRecord = {
          ...r,
          muteText: Boolean(r.muteText),
          muteVoice: Boolean(r.muteVoice)
        };
        if (!normalized.muteText && !normalized.muteVoice) return;
        mutedRecords.set(normalized.username.toLowerCase(), normalized);
        mutedUsers.add(normalized.username.toLowerCase());
        getAllMuteRecordIps(normalized).forEach((ip) => mutedIps.add(ip));
        getAllMuteRecordFingerprints(normalized).forEach((fp) => addFingerprintToMuteSet(fp));
      });
    }
    if (parsed && Array.isArray(parsed.ips)) {
      parsed.ips.forEach((ip: string) => {
        if (isBannableIp(ip)) mutedIps.add(ip);
      });
    }
    if (parsed && Array.isArray(parsed.deviceFingerprints)) {
      parsed.deviceFingerprints.forEach((fp: string) => addFingerprintToMuteSet(fp));
    }
  } catch (err) {
    logger.error('Error loading muted records:', err);
  }
}

export function findActiveMuteMatch(username?: string, clientIp?: string, rawFp?: unknown): ActiveMuteMatchResult {
  const cleanName = (username || '').trim();
  const lowerName = cleanName.toLowerCase();
  if (lowerName) {
    if (isSupremeHassan(lowerName) || serverRuntimeHooks.isBotUsername(cleanName)) {
      return { isMuted: false, muteText: false, muteVoice: false };
    }
    const reg = getRegisteredMember(cleanName)?.member;
    if (reg && isSupremeHassan(reg.role)) {
      return { isMuted: false, muteText: false, muteVoice: false };
    }
  }

  const incomingFp = normalizeDeviceFingerprint(rawFp);
  const incomingUid = getPersistentUid(incomingFp);
  const incomingCore = getHardwareCore(incomingFp);
  const incomingCrossHw = getCrossBrowserHwId(incomingFp);
  const coreAccounts = incomingCore ? fingerprintToAccountsMap.get(incomingCore) : undefined;
  const isCoreSharedWithInnocent = coreAccounts
    ? Array.from(coreAccounts).some((acc) => !mutedUsers.has(acc.toLowerCase()))
    : false;
  const crossHwAccounts = incomingCrossHw ? fingerprintToAccountsMap.get(`HW:${incomingCrossHw}`) : undefined;
  const isCrossHwSharedWithInnocent = crossHwAccounts
    ? Array.from(crossHwAccounts).some((acc) => !mutedUsers.has(acc.toLowerCase()))
    : false;
  const hasBannableIp = Boolean(clientIp && isBannableIp(clientIp));

  const matchedRecordsList: MutedRecord[] = [];
  for (const r of mutedRecords.values()) {
    const recIps = getAllMuteRecordIps(r);
    const nameHit = Boolean(lowerName && r.username.toLowerCase() === lowerName);
    const ipHit = Boolean(hasBannableIp && ((r.ip && isBannableIp(r.ip) && r.ip === clientIp) || recIps.includes(clientIp!)));
    let fpHit = false;
    if (incomingFp) {
      const recFps = getAllMuteRecordFingerprints(r);
      fpHit = recFps.some(
        (rfp) =>
          rfp === incomingFp ||
          (incomingUid && getPersistentUid(rfp) === incomingUid) ||
          (!isCoreSharedWithInnocent && incomingCore && getHardwareCore(rfp) === incomingCore) ||
          (!isCrossHwSharedWithInnocent && incomingCrossHw && getCrossBrowserHwId(rfp) === incomingCrossHw) ||
          areFingerprintsFromSameDevice(incomingFp, rfp).match
      );
    }
    if (nameHit || ipHit || fpHit) {
      matchedRecordsList.push(r);
    }
  }

  let muteText = matchedRecordsList.some((r) => r.muteText);
  let muteVoice = matchedRecordsList.some((r) => r.muteVoice);
  let primaryMatch: MutedRecord | undefined = matchedRecordsList[0];

  const isNameMuted = Boolean(lowerName && mutedUsers.has(lowerName));
  const isIpMuted = Boolean(hasBannableIp && mutedIps.has(clientIp!));
  const accountsForIp = hasBannableIp ? ipToAccountsMap.get(clientIp!) : undefined;
  const isIpAssociatedWithMuted = accountsForIp
    ? Array.from(accountsForIp).some((acc) => mutedUsers.has(acc.toLowerCase()))
    : false;
  const isFpMuted = Boolean(
    (incomingFp && mutedDeviceFingerprints.has(incomingFp)) ||
      (incomingUid && mutedDeviceFingerprints.has(`UID:${incomingUid}`)) ||
      (!isCoreSharedWithInnocent && incomingCore && mutedDeviceFingerprints.has(incomingCore)) ||
      (!isCrossHwSharedWithInnocent && incomingCrossHw && mutedDeviceFingerprints.has(`HW:${incomingCrossHw}`))
  );
  const accountsForFp =
    (incomingFp ? fingerprintToAccountsMap.get(incomingFp) : undefined) ||
    (!isCoreSharedWithInnocent && incomingCore ? fingerprintToAccountsMap.get(incomingCore) : undefined);
  const isFpAssociatedWithMuted = accountsForFp
    ? Array.from(accountsForFp).some((acc) => mutedUsers.has(acc.toLowerCase()))
    : false;

  if (matchedRecordsList.length === 0 && (isNameMuted || isIpMuted || isIpAssociatedWithMuted || isFpMuted || isFpAssociatedWithMuted)) {
    const associatedAccounts = new Set<string>();
    if (lowerName) associatedAccounts.add(lowerName);
    accountsForIp?.forEach((a) => associatedAccounts.add(a.toLowerCase()));
    accountsForFp?.forEach((a) => associatedAccounts.add(a.toLowerCase()));
    for (const acc of associatedAccounts) {
      const rec = mutedRecords.get(acc);
      if (rec) {
        matchedRecordsList.push(rec);
        if (rec.muteText) muteText = true;
        if (rec.muteVoice) muteVoice = true;
      }
    }
    primaryMatch = matchedRecordsList[0];
    if (!primaryMatch) {
      muteText = true;
      muteVoice = true;
    }
  }

  return {
    isMuted: Boolean(muteText || muteVoice),
    muteText,
    muteVoice,
    matchedRecord: primaryMatch
  };
}

export function syncMuteRecordOnReentry(username: string, clientIp: string, incomingFp: string, match: ActiveMuteMatchResult) {
  if (!match.isMuted) return;
  const clean = username.trim();
  const lower = clean.toLowerCase();
  if (!lower || isSupremeHassan(lower) || serverRuntimeHooks.isBotUsername(clean)) return;

  let changed = false;
  if (!mutedUsers.has(lower)) {
    mutedUsers.add(lower);
    changed = true;
  }
  if (isBannableIp(clientIp) && !mutedIps.has(clientIp)) {
    mutedIps.add(clientIp);
    changed = true;
  }
  if (incomingFp && incomingFp !== 'FP-DEV-STANDARD' && !mutedDeviceFingerprints.has(incomingFp)) {
    addFingerprintToMuteSet(incomingFp);
    changed = true;
  }

  const rec = match.matchedRecord;
  if (rec) {
    if (isBannableIp(clientIp)) {
      if (!rec.ip) rec.ip = clientIp;
      if (!Array.isArray(rec.ips)) rec.ips = rec.ip && isBannableIp(rec.ip) ? [rec.ip] : [];
      if (!rec.ips.includes(clientIp)) {
        rec.ips.push(clientIp);
        changed = true;
      }
    }
    if (incomingFp && incomingFp !== 'FP-DEV-STANDARD') {
      if (!rec.deviceFingerprint) rec.deviceFingerprint = incomingFp;
      if (!Array.isArray(rec.deviceFingerprints)) {
        rec.deviceFingerprints = rec.deviceFingerprint ? [rec.deviceFingerprint] : [];
      }
      if (!rec.deviceFingerprints.includes(incomingFp)) {
        rec.deviceFingerprints.push(incomingFp);
        changed = true;
      }
    }
    if (rec.username.toLowerCase() !== lower) {
      logMonitorEvent(
        'mute',
        `🔇 رصد وتطبيق الإسكات المستمر تلقائياً على [${clean}] (يطابق بصمة/IP العضو المسكت [${rec.username}] - IP: ${clientIp})`,
        'النظام الأمني',
        clean
      );
    }
  }
  if (changed) {
    saveMutes();
  }
}

export function applyPersistentMute(
  targetUsernameInput: string,
  options: { muteText: boolean; muteVoice: boolean; reason?: string; actorName: string }
): { ok: boolean; error?: string; record?: MutedRecord } {
  const io = getServerIo();
  const cleanInput = targetUsernameInput.trim();
  if (!cleanInput) return { ok: false, error: 'لم يتم تحديد اسم العضو.' };

  const liveTarget = users.find((u) => u.username.toLowerCase() === cleanInput.toLowerCase());
  const regResult = getRegisteredMember(cleanInput);
  const regTarget = regResult?.member;
  const uName = regResult?.key || liveTarget?.username || cleanInput;
  const lowerUName = uName.toLowerCase();

  if (
    isSupremeHassan(lowerUName) ||
    (liveTarget && isSupremeHassan(liveTarget)) ||
    (regTarget && isSupremeHassan(regTarget.role))
  ) {
    return { ok: false, error: 'لا يمكن إسكات الإدارة العليا.' };
  }
  if (liveTarget?.isBot || serverRuntimeHooks.isBotUsername(uName)) {
    return { ok: false, error: 'لا يمكن تطبيق الإسكات الدائم على البوتات.' };
  }

  const allTargetIps = new Set<string>();
  const addIpIfValid = (ip?: string) => {
    if (ip && isBannableIp(ip)) allTargetIps.add(ip.trim());
  };
  addIpIfValid(liveTarget?.ipAddress);
  addIpIfValid(regTarget?.ipAddress);
  if (Array.isArray(regTarget?.ipHistory)) {
    regTarget.ipHistory.forEach((ip) => addIpIfValid(ip));
  }
  for (const [ip, nicks] of ipToAccountsMap.entries()) {
    if (Array.from(nicks).some((n) => n.toLowerCase() === lowerUName)) {
      addIpIfValid(ip);
    }
  }
  for (const sObj of activeSessions.values()) {
    if (sObj.user?.username?.toLowerCase() === lowerUName) {
      addIpIfValid(sObj.user.ipAddress);
    }
  }

  const existingRecord = mutedRecords.get(lowerUName);
  if (existingRecord) {
    getAllMuteRecordIps(existingRecord).forEach((ip) => allTargetIps.add(ip));
  }
  const targetIpsList = Array.from(allTargetIps);
  const primaryIp = targetIpsList[0];

  const allTargetFps = new Set<string>();
  const addFpIfValid = (fp?: unknown) => {
    const norm = normalizeDeviceFingerprint(fp);
    if (norm && norm !== 'FP-DEV-STANDARD') allTargetFps.add(norm);
  };
  addFpIfValid(liveTarget?.deviceFingerprint);
  addFpIfValid(regTarget?.deviceFingerprint);
  if (Array.isArray(regTarget?.fingerprintHistory)) {
    regTarget.fingerprintHistory.forEach((f) => addFpIfValid(f));
  }
  targetIpsList.forEach((ip) => {
    if (ipToFingerprintMap.has(ip)) addFpIfValid(ipToFingerprintMap.get(ip));
  });
  for (const sObj of activeSessions.values()) {
    if (sObj.user?.username?.toLowerCase() === lowerUName) {
      addFpIfValid(sObj.user.deviceFingerprint);
    }
  }
  if (existingRecord) {
    getAllMuteRecordFingerprints(existingRecord).forEach((f) => addFpIfValid(f));
  }
  const targetFingerprintsList = Array.from(allTargetFps);
  const primaryFingerprint = targetFingerprintsList[0];

  const canMuteAccount = (acc: string) => {
    const cleanAcc = acc.trim();
    const low = cleanAcc.toLowerCase();
    if (!low || isSupremeHassan(low) || serverRuntimeHooks.isBotUsername(cleanAcc)) return false;
    const r = getRegisteredMember(cleanAcc)?.member;
    if (r && isSupremeHassan(r.role)) return false;
    return true;
  };

  const affectedMuteAccounts = new Set<string>();
  const addMutedAcc = (acc: string) => {
    const low = acc.trim().toLowerCase();
    if (!low) return;
    mutedUsers.add(low);
    affectedMuteAccounts.add(low);
  };
  if (canMuteAccount(uName)) addMutedAcc(uName);
  targetIpsList.forEach((ip) => mutedIps.add(ip));
  targetFingerprintsList.forEach((fpItem) => {
    addFingerprintToMuteSet(fpItem);
    const accs = fingerprintToAccountsMap.get(fpItem);
    if (accs) accs.forEach((acc) => { if (canMuteAccount(acc)) addMutedAcc(acc); });
    const uid = getPersistentUid(fpItem);
    const uidAccs = uid ? fingerprintToAccountsMap.get(`UID:${uid}`) : undefined;
    if (uidAccs) uidAccs.forEach((acc) => { if (canMuteAccount(acc)) addMutedAcc(acc); });
    const c = getHardwareCore(fpItem);
    const cAccs = c ? fingerprintToAccountsMap.get(c) : undefined;
    if (cAccs) cAccs.forEach((acc) => { if (canMuteAccount(acc)) addMutedAcc(acc); });
  });
  targetIpsList.forEach((ip) => {
    if (ipToAccountsMap.has(ip)) {
      ipToAccountsMap.get(ip)!.forEach((acc) => {
        if (canMuteAccount(acc)) addMutedAcc(acc);
      });
    }
  });

  const record: MutedRecord = {
    username: uName,
    ip: primaryIp,
    ips: targetIpsList,
    deviceFingerprint: primaryFingerprint,
    deviceFingerprints: targetFingerprintsList,
    muteText: Boolean(existingRecord?.muteText || options.muteText),
    muteVoice: Boolean(existingRecord?.muteVoice || options.muteVoice),
    reason: (options.reason || existingRecord?.reason || 'إسكات إداري دائم').trim(),
    mutedBy: options.actorName,
    timestamp: Date.now()
  };
  mutedRecords.set(lowerUName, record);
  saveMutes();

  const matchesTargetIdentity = (u?: ConnectedUser): boolean => {
    if (!u || u.isBot || isSupremeHassan(u) || serverRuntimeHooks.isBotUsername(u.username)) return false;
    if (u.username.toLowerCase() === lowerUName || mutedUsers.has(u.username.toLowerCase())) return true;
    if (u.ipAddress && isBannableIp(u.ipAddress) && targetIpsList.includes(u.ipAddress)) return true;
    const uFp = normalizeDeviceFingerprint(u.deviceFingerprint);
    if (uFp && targetFingerprintsList.length > 0) {
      const uUid = getPersistentUid(uFp);
      const uCore = getHardwareCore(uFp);
      return targetFingerprintsList.some(
        (tfp) =>
          tfp === uFp ||
          (uUid && getPersistentUid(tfp) === uUid) ||
          (uCore && getHardwareCore(tfp) === uCore) ||
          areFingerprintsFromSameDevice(uFp, tfp).match
      );
    }
    return false;
  };

  for (const sObj of activeSessions.values()) {
    if (matchesTargetIdentity(sObj.user)) {
      sObj.user.isTextMuted = Boolean(sObj.user.isJailed || record.muteText);
      sObj.user.isVoiceMutedByAdmin = Boolean(sObj.user.isJailed || record.muteVoice);
      sObj.user.isMuted = Boolean(sObj.user.isTextMuted || sObj.user.isVoiceMutedByAdmin);
      if (sObj.user.isMuted) {
        sObj.user.isSpeaking = false;
        sObj.user.isSharingMusic = false;
      }
    }
  }
  persistActiveSessions();

  users.forEach((u) => {
    if (matchesTargetIdentity(u)) {
      u.isTextMuted = Boolean(u.isJailed || record.muteText);
      u.isVoiceMutedByAdmin = Boolean(u.isJailed || record.muteVoice);
      u.isMuted = Boolean(u.isTextMuted || u.isVoiceMutedByAdmin);
      if (u.isMuted) {
        u.isSpeaking = false;
        u.isSharingMusic = false;
      }
      affectedMuteAccounts.add(u.username.toLowerCase());
      io.to(u.id).emit('forceVoiceMuteState', {
        muted: Boolean(u.isVoiceMutedByAdmin || u.isTextMuted),
        textMuted: u.isTextMuted,
        voiceMuted: u.isVoiceMutedByAdmin,
        by: options.actorName
      });
      if (u.micSlot !== null || u.isVoice) {
        broadcastRoomMicSlots(u.room);
        io.to(u.room).emit('userVoiceStateChanged', {
          userId: u.id,
          isMuted: u.isMuted,
          isSpeaking: u.isSpeaking
        });
      }
      if (u.room && u.room !== 'خارج الغرف') {
        emitRoomPresenceDelta(u.room, 'update', u);
      }
      emitPresenceDelta('update', u);
    }
  });

  emitToAuthorizedStaff('mutedListUpdated', Array.from(mutedRecords.values()), 'canMute');
  affectedMuteAccounts.forEach((accLower) => {
    if (getRegisteredMember(accLower)) {
      emitRegisteredMemberDelta('upsert', accLower);
    }
  });
  return { ok: true, record };
}

export function clearPersistentMute(
  targetIdentifier: string,
  options: { clearText: boolean; clearVoice: boolean; actorName: string }
): { ok: boolean; resolvedUsername: string; remainingTextMuted: boolean; remainingVoiceMuted: boolean } {
  const io = getServerIo();
  const cleanId = targetIdentifier.trim();
  const lowerId = cleanId.toLowerCase();

  let rec = mutedRecords.get(lowerId);
  if (!rec) {
    for (const [, v] of mutedRecords.entries()) {
      const vIps = getAllMuteRecordIps(v);
      const vFps = getAllMuteRecordFingerprints(v);
      if (v.username.toLowerCase() === lowerId || v.ip === cleanId || vIps.includes(cleanId) || vFps.includes(cleanId)) {
        rec = v;
        break;
      }
    }
  }

  const resolvedUsername = rec?.username || cleanId;
  const affectedAccounts = new Set<string>([lowerId, resolvedUsername.toLowerCase()]);
  const affectedIps = new Set<string>();
  const affectedFps = new Set<string>();

  if (rec) {
    getAllMuteRecordIps(rec).forEach((ip) => affectedIps.add(ip));
    getAllMuteRecordFingerprints(rec).forEach((fp) => affectedFps.add(fp));

    if (options.clearText) rec.muteText = false;
    if (options.clearVoice) rec.muteVoice = false;

    if (!rec.muteText && !rec.muteVoice) {
      mutedRecords.delete(rec.username.toLowerCase());

      affectedIps.forEach((ip) => {
        const otherUsesIp = Array.from(mutedRecords.values()).some((r) => getAllMuteRecordIps(r).includes(ip));
        if (!otherUsesIp) mutedIps.delete(ip);
        ipToAccountsMap.get(ip)?.forEach((acc) => affectedAccounts.add(acc.toLowerCase()));
      });

      affectedFps.forEach((fpItem) => {
        removeFingerprintFromMuteSet(fpItem);
        fingerprintToAccountsMap.get(fpItem)?.forEach((acc) => affectedAccounts.add(acc.toLowerCase()));
        const uid = getPersistentUid(fpItem);
        if (uid) fingerprintToAccountsMap.get(`UID:${uid}`)?.forEach((acc) => affectedAccounts.add(acc.toLowerCase()));
        const core = getHardwareCore(fpItem);
        if (core) fingerprintToAccountsMap.get(core)?.forEach((acc) => affectedAccounts.add(acc.toLowerCase()));
      });

      affectedAccounts.forEach((accLower) => {
        if (!mutedRecords.has(accLower)) {
          mutedUsers.delete(accLower);
        }
      });
    } else {
      mutedRecords.set(rec.username.toLowerCase(), rec);
    }
  } else {
    if (options.clearText && options.clearVoice) {
      mutedUsers.delete(lowerId);
      mutedIps.delete(cleanId);
    }
  }

  saveMutes();

  const matchesClearedIdentity = (u?: ConnectedUser): boolean => {
    if (!u) return false;
    if (affectedAccounts.has(u.username.toLowerCase())) return true;
    if (u.ipAddress && isBannableIp(u.ipAddress) && affectedIps.has(u.ipAddress)) return true;
    const uFp = normalizeDeviceFingerprint(u.deviceFingerprint);
    if (uFp && affectedFps.size > 0) {
      const uUid = getPersistentUid(uFp);
      const uCore = getHardwareCore(uFp);
      return Array.from(affectedFps).some(
        (afp) =>
          afp === uFp ||
          (uUid && getPersistentUid(afp) === uUid) ||
          (uCore && getHardwareCore(afp) === uCore) ||
          areFingerprintsFromSameDevice(uFp, afp).match
      );
    }
    return false;
  };

  for (const sObj of activeSessions.values()) {
    if (matchesClearedIdentity(sObj.user)) {
      const m = findActiveMuteMatch(sObj.user.username, sObj.user.ipAddress, sObj.user.deviceFingerprint);
      sObj.user.isTextMuted = Boolean(sObj.user.isJailed || (options.clearText ? m.muteText : (sObj.user.isTextMuted && m.muteText)));
      sObj.user.isVoiceMutedByAdmin = Boolean(sObj.user.isJailed || (options.clearVoice ? m.muteVoice : (sObj.user.isVoiceMutedByAdmin && m.muteVoice)));
      sObj.user.isMuted = Boolean(sObj.user.isTextMuted || sObj.user.isVoiceMutedByAdmin);
    }
  }
  persistActiveSessions();

  users.forEach((u) => {
    if (matchesClearedIdentity(u)) {
      const m = findActiveMuteMatch(u.username, u.ipAddress, u.deviceFingerprint);
      u.isTextMuted = Boolean(u.isJailed || (options.clearText ? m.muteText : (u.isTextMuted && m.muteText)));
      u.isVoiceMutedByAdmin = Boolean(u.isJailed || (options.clearVoice ? m.muteVoice : (u.isVoiceMutedByAdmin && m.muteVoice)));
      u.isMuted = Boolean(u.isTextMuted || u.isVoiceMutedByAdmin);
      affectedAccounts.add(u.username.toLowerCase());

      io.to(u.id).emit('forceVoiceMuteState', {
        muted: Boolean(u.isVoiceMutedByAdmin || u.isTextMuted),
        textMuted: u.isTextMuted,
        voiceMuted: u.isVoiceMutedByAdmin,
        by: options.actorName
      });
      if (u.micSlot !== null || u.isVoice) {
        broadcastRoomMicSlots(u.room);
        io.to(u.room).emit('userVoiceStateChanged', {
          userId: u.id,
          isMuted: u.isMuted,
          isSpeaking: u.isSpeaking
        });
      }
      if (u.room && u.room !== 'خارج الغرف') {
        emitRoomPresenceDelta(u.room, 'update', u);
      }
      emitPresenceDelta('update', u);
    }
  });

  emitToAuthorizedStaff('mutedListUpdated', Array.from(mutedRecords.values()), 'canMute');
  affectedAccounts.forEach((accLower) => {
    if (getRegisteredMember(accLower)) {
      emitRegisteredMemberDelta('upsert', accLower);
    }
  });
  return {
    ok: true,
    resolvedUsername,
    remainingTextMuted: Boolean(rec?.muteText),
    remainingVoiceMuted: Boolean(rec?.muteVoice)
  };
}

export function buildClusterModerationSnapshot(): ClusterModerationSnapshot {
  const bannedObj: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of bannedRecords.entries()) {
    bannedObj[k] = v as unknown as Record<string, unknown>;
  }
  const mutedObj: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of mutedRecords.entries()) {
    mutedObj[k] = v as unknown as Record<string, unknown>;
  }
  const jailedObj: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of jailedRecords.entries()) {
    jailedObj[k] = v as unknown as Record<string, unknown>;
  }
  const kickedObj: Record<string, number> = {};
  const now = Date.now();
  for (const [k, exp] of kickedCooldownMap.entries()) {
    if (exp > now) kickedObj[k] = exp;
  }
  return {
    bannedRecords: bannedObj,
    mutedRecords: mutedObj,
    jailedRecords: jailedObj,
    kickedCooldowns: kickedObj
  };
}

export function syncModerationSnapshotToCluster(): void {
  if (!sharedClusterStore.getStatus().redisConnected) return;
  void sharedClusterStore.syncClusterModerationSnapshot(buildClusterModerationSnapshot());
}

export function applyClusterModerationSnapshot(snapshot: ClusterModerationSnapshot): void {
  if (!snapshot || typeof snapshot !== 'object') return;
  const io = getServerIo();
  const now = Date.now();

  if (snapshot.bannedRecords && typeof snapshot.bannedRecords === 'object') {
    bannedRecords.clear();
    bannedUsers.clear();
    bannedIps.clear();
    bannedDeviceFingerprints.clear();
    for (const [key, rawRec] of Object.entries(snapshot.bannedRecords)) {
      const rec = rawRec as unknown as BannedRecord;
      if (!rec || !rec.username) continue;
      bannedRecords.set(key.toLowerCase(), rec);
      bannedUsers.add(rec.username.toLowerCase());
      if (!rec.ipExpiresAt || rec.ipExpiresAt > now) {
        getAllBanRecordIps(rec).forEach((ip) => bannedIps.add(ip));
      }
      getAllRecordFingerprints(rec).forEach((fp) => addFingerprintToBanSet(fp));
    }
    saveBans({ skipClusterSync: true });
  }

  if (snapshot.mutedRecords && typeof snapshot.mutedRecords === 'object') {
    mutedRecords.clear();
    mutedUsers.clear();
    mutedIps.clear();
    mutedDeviceFingerprints.clear();
    for (const [key, rawRec] of Object.entries(snapshot.mutedRecords)) {
      const rec = rawRec as unknown as MutedRecord;
      if (!rec || !rec.username) continue;
      mutedRecords.set(key.toLowerCase(), rec);
      mutedUsers.add(rec.username.toLowerCase());
      getAllMuteRecordIps(rec).forEach((ip) => mutedIps.add(ip));
      getAllMuteRecordFingerprints(rec).forEach((fp) => addFingerprintToMuteSet(fp));
    }
    saveMutes({ skipClusterSync: true });
  }

  if (snapshot.jailedRecords && typeof snapshot.jailedRecords === 'object') {
    jailedRecords.clear();
    jailedUsernames.clear();
    jailedIps.clear();
    for (const [key, rawRec] of Object.entries(snapshot.jailedRecords)) {
      const rec = rawRec as unknown as JailedRecord;
      if (!rec || !rec.username) continue;
      jailedRecords.set(key.toLowerCase(), rec);
      jailedUsernames.add(rec.username.toLowerCase());
      if (rec.ip) jailedIps.add(rec.ip);
    }
    saveJailed({ skipClusterSync: true });
  }

  if (snapshot.kickedCooldowns && typeof snapshot.kickedCooldowns === 'object') {
    kickedCooldownMap.clear();
    for (const [k, exp] of Object.entries(snapshot.kickedCooldowns)) {
      if (typeof exp === 'number' && exp > now) {
        kickedCooldownMap.set(k, exp);
      }
    }
  }

  const impactedRooms = new Set<string>();
  for (const localUser of [...users]) {
    if (isSupremeHassan(localUser)) continue;
    const unameLow = localUser.username.toLowerCase();
    const isBanMatched =
      bannedUsers.has(unameLow) ||
      (Boolean(localUser.ipAddress) && bannedIps.has(localUser.ipAddress!)) ||
      (Boolean(localUser.deviceFingerprint) && bannedDeviceFingerprints.has(localUser.deviceFingerprint!));
    if (isBanMatched) {
      const rec = bannedRecords.get(unameLow);
      const sock = io.sockets.sockets.get(localUser.id);
      if (sock) {
        sock.emit('kickedByAdmin', {
          reason: `🚫 تم حظر دخولك بقرار إداري (${rec?.reason || 'مخالفة القوانين'}).`,
          by: rec?.bannedBy || 'الإدارة'
        });
        try {
          sock.disconnect(true);
        } catch {}
      }
      continue;
    }

    const muteMatch = findActiveMuteMatch(localUser.username, localUser.ipAddress, localUser.deviceFingerprint);
    const shouldTextMute = Boolean(muteMatch.isMuted && muteMatch.muteText);
    const shouldVoiceMute = Boolean(muteMatch.isMuted && muteMatch.muteVoice);
    const shouldJail = jailedUsernames.has(unameLow);
    if (
      Boolean(localUser.isTextMuted) !== shouldTextMute ||
      Boolean(localUser.isVoiceMutedByAdmin) !== shouldVoiceMute ||
      Boolean(localUser.isJailed) !== shouldJail
    ) {
      localUser.isTextMuted = shouldTextMute;
      localUser.isVoiceMutedByAdmin = shouldVoiceMute;
      localUser.isJailed = shouldJail;
      if (shouldVoiceMute && (localUser.micSlot !== null || localUser.isVoice)) {
        releaseUserMic(localUser, localUser.room);
      }
      io.to(localUser.id).emit('userModerationStateUpdated', {
        isTextMuted: shouldTextMute,
        isVoiceMutedByAdmin: shouldVoiceMute,
        isJailed: shouldJail
      });
      if (localUser.room) impactedRooms.add(localUser.room);
    }
  }
  for (const r of impactedRooms) {
    broadcastRoomUsers(r);
  }
}

export function checkAndLogMonitoredWords(
  text: string | undefined | null,
  sender: ConnectedUser,
  context: {
    type: 'room' | 'pm' | 'wall_post' | 'wall_comment';
    targetName?: string;
  }
) {
  if (!text) return;
  const io = getServerIo();
  const clean = sanitizeText(text);
  if (!clean) return;
  const lower = clean.toLowerCase();
  const detectedBadWords = serverState.monitoredWords.filter((w) => lower.includes(w.toLowerCase()));
  if (detectedBadWords.length > 0) {
    const alertObj: FilterAlert = {
      id: `fa-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      username: sender.username,
      avatarUrl: sender.avatarUrl,
      flag: sender.flag,
      room:
        context.type === 'pm'
          ? `الخاص (إلى: @${context.targetName || 'مستلم'})`
          : context.type === 'wall_post'
          ? 'منشور في الحائط'
          : context.type === 'wall_comment'
          ? `تعليق بالحائط (${context.targetName || 'منشور'})`
          : `غرفة: ${context.targetName || sender.room || 'العامة'}`,
      targetUser: context.targetName,
      contextType: context.type,
      matchedWords: detectedBadWords,
      fullMessage: clean,
      timestamp: Date.now(),
      time: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };

    filterAlerts.unshift(alertObj);
    if (filterAlerts.length > 100) filterAlerts.pop();

    users.forEach((u) => {
      if (isStaffUser(u)) {
        io.to(u.id).emit('newFilterAlert', alertObj);
      }
    });

    if (serverState.serverSecurity.autoIpBanEnabled && !isStaffUser(sender)) {
      const senderIp = sender.ipAddress || sender.ip;
      if (senderIp) {
        const now = Date.now();
        const windowMs = (serverState.serverSecurity.autoIpBanWindowMinutes || 10) * 60 * 1000;
        const currentViolations = ipFilterViolationsMap.get(senderIp) || [];
        const recentViolations = currentViolations.filter((v) => now - v.timestamp < windowMs);
        recentViolations.push({
          timestamp: now,
          word: detectedBadWords.join(', '),
          username: sender.username
        });
        ipFilterViolationsMap.set(senderIp, recentViolations);

        const threshold = serverState.serverSecurity.autoIpBanThreshold || 3;
        if (recentViolations.length >= threshold) {
          const durationMins = serverState.serverSecurity.autoIpBanDurationMinutes ?? 60;
          const isPermanent = durationMins <= 0;
          const expiresAt = isPermanent ? undefined : now + durationMins * 60 * 1000;
          const durationLabel = isPermanent
            ? 'باند نهائي'
            : `لمدة ${durationMins >= 60 ? Math.floor(durationMins / 60) + ' ساعة' : durationMins + ' دقيقة'}`;
          const banReason = `حظر IP تلقائي: تكرار مخالفة فلتر الكلمات (${recentViolations.length} مخالفات خلال ${serverState.serverSecurity.autoIpBanWindowMinutes} دقيقة) [${durationLabel}]`;

          const banIdentity = collectBanTargetIdentity(sender.username, senderIp);
          banIdentity.targetIpsList.forEach((ip) => bannedIps.add(ip));
          banIdentity.targetFingerprintsList.forEach((fpItem) => addFingerprintToBanSet(fpItem));
          banIdentity.associatedAccounts.forEach((acc) => bannedUsers.add(acc.toLowerCase()));
          bannedUsers.add(sender.username.toLowerCase());
          bannedRecords.set(sender.username.toLowerCase(), {
            username: sender.username,
            ip: banIdentity.targetIp || senderIp,
            ips: banIdentity.targetIpsList,
            deviceFingerprint: banIdentity.targetFingerprint,
            deviceFingerprints: banIdentity.targetFingerprintsList,
            reason: banReason,
            bannedBy: '🛡️ نظام الحظر التلقائي (Auto IP-Ban)',
            timestamp: now,
            expiresAt,
            banDurationMinutes: durationMins,
            banType: 'auto_filter'
          });
          saveBans();
          emitToAuthorizedStaff('bannedListUpdated', Array.from(bannedRecords.values()), 'canUnban');

          logMonitorEvent(
            'ban',
            `🚨 حظر IP تلقائي: تم حظر [${sender.username}] وعنوان IP [${senderIp}] ${durationLabel} لتكرار مخالفات الفلتر`,
            'النظام الأمني',
            sender.username
          );

          users.forEach((u) => {
            if (isStaffUser(u)) {
              io.to(u.id).emit('systemAlert', `🚨 تم تطبيق حظر IP تلقائي على العضو [${sender.username}] (${durationLabel}) لتكرار مخالفات الفلتر.`);
            }
          });

          if (!isSupremeHassan(sender) && !isUsernameSupremeHassan(sender.username)) {
            revokeUserSessionTokens({ username: sender.username, bumpVersion: true });
          }
          users.forEach((u) => {
            if (isSupremeHassan(u) || isUsernameSupremeHassan(u.username)) return;
            const userIp = u.ipAddress || u.ip;
            if ((userIp && userIp === senderIp) || u.username.toLowerCase() === sender.username.toLowerCase()) {
              revokeUserSessionTokens({ username: u.username, bumpVersion: true });
              const clientSocket = io.sockets.sockets.get(u.id);
              if (clientSocket) {
                clientSocket.emit('forceLogout', {
                  reason: 'auto_filter_ban',
                  message: `🚫 تم حظر عنوان جهازك (IP) تلقائياً ${durationLabel} بسبب تكرار مخالفات فلتر الكلمات المحظورة.`
                });
                clientSocket.disconnect(true);
              }
            }
          });

          ipFilterViolationsMap.delete(senderIp);
        }
      }
    }
  }
}

serverRuntimeHooks.findActiveMuteMatch = findActiveMuteMatch;
serverRuntimeHooks.logMonitorEvent = logMonitorEvent;
serverRuntimeHooks.applyClusterModerationSnapshot = (snapshot) =>
  applyClusterModerationSnapshot(snapshot as ClusterModerationSnapshot);
