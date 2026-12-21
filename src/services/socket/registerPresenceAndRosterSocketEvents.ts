import type { Socket } from 'socket.io-client';
import { resolveMemberBgUrl } from '../../constants/membershipDesigns';
import { seedBgAspect } from '../../utils/bgDimensionsCache';
import type { RegisteredMemberSummary, User } from '../../types/chat';
import type { RegisterChatSocketEventsParams } from '../registerChatSocketEvents';
import { closeActiveMsgMenu } from '../../utils/msgMenuStore';
import { createSocketEventRegistry } from './socketEventRegistry';

export interface PresenceAndRosterSocketBridgeContext {
  socket: Socket;
  params: RegisterChatSocketEventsParams;
}

export function registerPresenceAndRosterSocketEvents(ctx: PresenceAndRosterSocketBridgeContext): () => void {
  const { socket: s, params } = ctx;
  const reg = createSocketEventRegistry(s);
  const {
    currentUserRef,
    allConnectedUsersRef,
    regMembersVersionRef,
    setOnlineCount,
    setAllConnectedUsers,
    setCurrentUser,
    setRosterUsers,
    setRegisteredMembersCount,
    setIsLoadingRegisteredMembers,
    setAllRegisteredMembers
  } = params;

  reg.on('onlineCountUpdated', (count: number) => {
    setOnlineCount(count);
  });

  reg.on('allUsers', (users: User[]) => {
    const uniqueUsers = new Map<string, User>();
    for (const user of users || []) {
      if (user && user.username) {
        uniqueUsers.set(user.username.trim().toLowerCase(), user);
      }
    }
    const userList = Array.from(uniqueUsers.values());
    allConnectedUsersRef.current = userList;
    setAllConnectedUsers(userList);
  });

  reg.on('leftRoomSuccess', () => {
    closeActiveMsgMenu();
    setCurrentUser((prev) => (prev ? { ...prev, room: 'خارج الغرف', micSlot: null, isVoice: false } : null));
    setRosterUsers([]);
    const cUser = currentUserRef.current;
    if (cUser) {
      const lowerSelf = cUser.username.toLowerCase();
      const updatedUser: User = {
        ...cUser,
        room: 'خارج الغرف',
        micSlot: null,
        isVoice: false,
        presenceState: cUser.presenceState || 'online'
      };
      const prevList = allConnectedUsersRef.current;
      const exists = prevList.some((u) => u.username.toLowerCase() === lowerSelf);
      const nextList = exists
        ? prevList.map((u) => (u.username.toLowerCase() === lowerSelf ? updatedUser : u))
        : [updatedUser, ...prevList];
      allConnectedUsersRef.current = nextList;
      setAllConnectedUsers(nextList);
    }
  });

  reg.on('registeredMembersMeta', (meta: { version?: string; count?: number }) => {
    if (meta?.version) regMembersVersionRef.current = meta.version;
    if (typeof meta?.count === 'number') setRegisteredMembersCount(meta.count);
  });

  reg.on('registeredMembersCountUpdated', (payload: { count?: number }) => {
    if (typeof payload?.count === 'number') {
      setRegisteredMembersCount(payload.count);
    }
  });

  reg.on('registeredMembersNotModified', () => {
    setIsLoadingRegisteredMembers(false);
  });

  reg.on('allRegisteredMembers', (members: RegisteredMemberSummary[]) => {
    const list = Array.isArray(members) ? members : [];
    for (const m of list) {
      if (m && typeof m.memberBgAspect === 'number') {
        const url = resolveMemberBgUrl(m.memberBg || m.profileBg);
        if (url) seedBgAspect(url, m.memberBgAspect);
      }
    }
    setAllRegisteredMembers(list);
    setRegisteredMembersCount(list.length);
    setIsLoadingRegisteredMembers(false);
  });

  reg.on(
    'registeredMemberDelta',
    (payload: {
      type: 'upsert' | 'delete';
      member?: RegisteredMemberSummary;
      username?: string;
      previousUsername?: string;
      count?: number;
    }) => {
      if (!payload) return;
      if (typeof payload.count === 'number') {
        setRegisteredMembersCount(payload.count);
      }
      if (payload.type === 'delete') {
        const removeLower = String(payload.username || payload.previousUsername || '')
          .trim()
          .toLowerCase();
        if (!removeLower) return;
        setAllRegisteredMembers((prev) => {
          const next = prev.filter((m) => (m.username || '').trim().toLowerCase() !== removeLower);
          return next.length === prev.length ? prev : next;
        });
        return;
      }
      const inc = payload.member;
      if (!inc?.username) return;
      if (typeof inc.memberBgAspect === 'number') {
        const url = resolveMemberBgUrl(inc.memberBg || inc.profileBg);
        if (url) seedBgAspect(url, inc.memberBgAspect);
      }
      const targetLower = inc.username.trim().toLowerCase();
      const prevLower = String(payload.previousUsername || '').trim().toLowerCase();
      setAllRegisteredMembers((prev) => {
        const idx = prev.findIndex((m) => {
          const mLower = (m.username || '').trim().toLowerCase();
          return mLower === targetLower || (prevLower !== '' && mLower === prevLower);
        });
        if (idx !== -1) {
          const next = [...prev];
          next[idx] = { ...prev[idx], ...inc };
          return next;
        }
        return [inc, ...prev];
      });
    }
  );

  reg.on('userPresenceUpdated', ({ username, state, suspended }: { userId: string; username: string; state: 'online' | 'away' | 'offline'; suspended?: boolean }) => {
    const lowerTarget = (username || '').trim().toLowerCase();
    if (!lowerTarget) return;
    const isSuspended = state === 'offline' && Boolean(suspended);

    setRosterUsers((prev) => {
      if (state === 'offline' && !isSuspended) {
        const next = prev.filter((u) => u.username.trim().toLowerCase() !== lowerTarget);
        return next.length === prev.length ? prev : next;
      }
      let changed = false;
      const next = prev.map((u) => {
        if (
          u.username.trim().toLowerCase() === lowerTarget &&
          (u.presenceState !== state || Boolean(u.isSuspendedReconnect) !== isSuspended)
        ) {
          changed = true;
          return { ...u, presenceState: state, isSuspendedReconnect: isSuspended };
        }
        return u;
      });
      return changed ? next : prev;
    });

    const prevConnected = allConnectedUsersRef.current;
    if (state === 'offline' && !isSuspended) {
      const nextConnected = prevConnected.filter((u) => u.username.trim().toLowerCase() !== lowerTarget);
      if (nextConnected.length !== prevConnected.length) {
        allConnectedUsersRef.current = nextConnected;
        setAllConnectedUsers(nextConnected);
        setOnlineCount(nextConnected.filter((u) => u.presenceState !== 'offline').length);
      }
    } else {
      let changed = false;
      const nextConnected = prevConnected.map((u) => {
        if (
          u.username.trim().toLowerCase() === lowerTarget &&
          (u.presenceState !== state || Boolean(u.isSuspendedReconnect) !== isSuspended)
        ) {
          changed = true;
          return { ...u, presenceState: state, isSuspendedReconnect: isSuspended };
        }
        return u;
      });
      if (changed) {
        allConnectedUsersRef.current = nextConnected;
        setAllConnectedUsers(nextConnected);
        setOnlineCount(nextConnected.filter((u) => u.presenceState !== 'offline').length);
      }
    }

    setAllRegisteredMembers((prev) => {
      let changed = false;
      const next = prev.map((member) => {
        if (member.username.trim().toLowerCase() !== lowerTarget) return member;
        const nextIsOnline = state !== 'offline';
        const nextRoom =
          state === 'offline' && !isSuspended
            ? 'خارج الغرف'
            : allConnectedUsersRef.current.find((user) => user.username.trim().toLowerCase() === lowerTarget)?.room ||
              member.currentRoom;
        if (
          member.isOnline === nextIsOnline &&
          member.presenceState === state &&
          member.currentRoom === nextRoom
        ) {
          return member;
        }
        changed = true;
        return {
          ...member,
          isOnline: nextIsOnline,
          presenceState: state,
          currentRoom: nextRoom
        };
      });
      return changed ? next : prev;
    });

    if (currentUserRef.current && currentUserRef.current.username.trim().toLowerCase() === lowerTarget) {
      setCurrentUser((prev) =>
        prev && (prev.presenceState !== state || Boolean(prev.isSuspendedReconnect) !== isSuspended)
          ? { ...prev, presenceState: state, isSuspendedReconnect: isSuspended }
          : prev
      );
    }
  });

  return () => {
    reg.cleanup();
  };
}
