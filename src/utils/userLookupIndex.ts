import type { User } from '../types/chat';

export interface RegisteredLookupEntry {
  username: string;
  displayName?: string;
  role: string;
  flag: string;
  flagNumber?: number;
  statusQuote: string;
  statusColor?: string;
  nameColor?: string;
  nameGradient?: string;
  avatarUrl?: string;
  avatarFrame?: string;
  memberBg?: string;
  memberBgAspect?: number;
  profileBg?: string;
  nameBannerUrl?: string;
  giftBadges?: string[];
  royalEntryEnabled?: boolean;
  likes?: number;
  points?: number;
  honorBadge?: string;
  isOnline: boolean;
  currentRoom?: string;
  lastSeen?: number;
  presenceState?: 'online' | 'away' | 'offline';
}

export function buildUserLookupIndex(
  allRegisteredMembers: RegisteredLookupEntry[],
  allConnectedUsers: User[],
  rosterUsers: User[],
  selfUsername: string | undefined,
  selfNameBannerUrl: string | undefined,
  selfAvatarUrl: string | undefined,
  selfDisplayName: string | undefined,
  selfGiftBadges: string[] | undefined,
  selfFlagNumber: number | undefined,
  selfNameColor: string | undefined,
  selfTextColor: string | undefined,
  selfNameGradient: string | undefined
) {
  const bannerMap = new Map<string, string>();
  const avatarMap = new Map<string, string>();
  const displayNameMap = new Map<string, string>();
  const giftBadgesMap = new Map<string, string[]>();
  const flagNumberMap = new Map<string, number>();
  const styleMap = new Map<string, { nameColor?: string; textColor?: string; nameGradient?: string }>();
  const regMemberMap = new Map<string, RegisteredLookupEntry>();
  const rosterByLowerMap = new Map<string, User>();
  const connectedByLowerMap = new Map<string, User>();

  for (let i = 0; i < allRegisteredMembers.length; i++) {
    const m = allRegisteredMembers[i];
    if (!m.username) continue;
    const key = m.username.trim().toLowerCase();
    regMemberMap.set(key, m);
    if (m.nameBannerUrl) bannerMap.set(key, m.nameBannerUrl);
    if (m.avatarUrl) avatarMap.set(key, m.avatarUrl);
    displayNameMap.set(key, m.displayName || m.username);
    if (m.giftBadges && m.giftBadges.length > 0) giftBadgesMap.set(key, m.giftBadges);
    if (typeof m.flagNumber === 'number' && m.flagNumber > 0) flagNumberMap.set(key, m.flagNumber);
    if (m.nameColor || m.nameGradient) {
      styleMap.set(key, { nameColor: m.nameColor, nameGradient: m.nameGradient });
    }
  }

  for (let i = 0; i < allConnectedUsers.length; i++) {
    const u = allConnectedUsers[i];
    if (!u.username) continue;
    const key = u.username.trim().toLowerCase();
    connectedByLowerMap.set(key, u);
    if (u.nameBannerUrl) bannerMap.set(key, u.nameBannerUrl);
    if (u.avatarUrl) avatarMap.set(key, u.avatarUrl);
    displayNameMap.set(key, u.displayName || u.username);
    if (u.giftBadges && u.giftBadges.length > 0) giftBadgesMap.set(key, u.giftBadges);
    if (typeof u.flagNumber === 'number' && u.flagNumber > 0) flagNumberMap.set(key, u.flagNumber);
    styleMap.set(key, {
      nameColor: u.nameColor,
      textColor: u.textColor,
      nameGradient: u.nameGradient
    });
  }

  for (let i = 0; i < rosterUsers.length; i++) {
    const u = rosterUsers[i];
    if (!u.username) continue;
    const key = u.username.trim().toLowerCase();
    rosterByLowerMap.set(key, u);
    if (u.nameBannerUrl) bannerMap.set(key, u.nameBannerUrl);
    if (u.avatarUrl) avatarMap.set(key, u.avatarUrl);
    displayNameMap.set(key, u.displayName || u.username);
    if (u.giftBadges && u.giftBadges.length > 0) giftBadgesMap.set(key, u.giftBadges);
    if (typeof u.flagNumber === 'number' && u.flagNumber > 0) flagNumberMap.set(key, u.flagNumber);
    styleMap.set(key, {
      nameColor: u.nameColor,
      textColor: u.textColor,
      nameGradient: u.nameGradient
    });
  }

  if (selfUsername) {
    const key = selfUsername.trim().toLowerCase();
    if (selfNameBannerUrl) bannerMap.set(key, selfNameBannerUrl);
    if (selfAvatarUrl) avatarMap.set(key, selfAvatarUrl);
    displayNameMap.set(key, selfDisplayName || selfUsername);
    if (selfGiftBadges && selfGiftBadges.length > 0) giftBadgesMap.set(key, selfGiftBadges);
    if (typeof selfFlagNumber === 'number' && selfFlagNumber > 0) flagNumberMap.set(key, selfFlagNumber);
    styleMap.set(key, {
      nameColor: selfNameColor,
      textColor: selfTextColor,
      nameGradient: selfNameGradient
    });
  }

  return {
    bannerMap,
    avatarMap,
    displayNameMap,
    giftBadgesMap,
    flagNumberMap,
    styleMap,
    regMemberMap,
    rosterByLowerMap,
    connectedByLowerMap
  };
}
