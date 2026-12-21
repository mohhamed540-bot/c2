import type { Message, PrivateMessage, ReactionDetail, WallPost } from '../types/chat';

function shallowSameReactions(
  a?: Record<string, number | ReactionDetail>,
  b?: Record<string, number | ReactionDetail>
): boolean {
  if (a === b) return true;
  if (!a || !b) return !a && !b;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    const va = a[k];
    const vb = b[k];
    if (va === vb) continue;
    if (typeof va === 'object' && va !== null && typeof vb === 'object' && vb !== null) {
      if (va.count !== vb.count || !shallowSameStringArray(va.users, vb.users)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function shallowSameReactionUsers(
  a?: Record<string, string[]>,
  b?: Record<string, string[]>
): boolean {
  if (a === b) return true;
  if (!a || !b) return !a && !b;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    const arrA = a[k];
    const arrB = b[k];
    if (arrA === arrB) continue;
    if (!arrA || !arrB || arrA.length !== arrB.length) return false;
    for (let j = 0; j < arrA.length; j++) {
      if (arrA[j] !== arrB[j]) return false;
    }
  }
  return true;
}

function shallowSameStringArray(a?: string[], b?: string[]): boolean {
  if (a === b) return true;
  if (!a || !b) return (!a || a.length === 0) && (!b || b.length === 0);
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function shallowSameComments(a?: WallPost['comments'], b?: WallPost['comments']): boolean {
  if (a === b) return true;
  if (!a || !b) return (!a || a.length === 0) && (!b || b.length === 0);
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ca = a[i];
    const cb = b[i];
    if (ca === cb) continue;
    if (!ca || !cb || ca.id !== cb.id || ca.text !== cb.text) return false;
  }
  return true;
}

export function defaultPruneMessagesByRoomLimit(msgs: Message[], roomMax: number): Message[] {
  const limit = Math.max(1, Number(roomMax) || 200);
  if (!Array.isArray(msgs) || msgs.length === 0) return msgs;
  const countByRoom: Record<string, number> = {};
  const keep = new Array<boolean>(msgs.length).fill(true);
  let removed = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (!m) {
      keep[i] = false;
      removed++;
      continue;
    }
    const r = (m.room || 'الغرفة العامة').trim().toLowerCase();
    countByRoom[r] = (countByRoom[r] || 0) + 1;
    if (countByRoom[r] > limit) {
      keep[i] = false;
      removed++;
    }
  }
  return removed > 0 ? msgs.filter((_, idx) => keep[idx]) : msgs;
}

export function appendRoomMessageBounded(
  prev: Message[],
  msg: Message,
  roomMax: number,
  pruneFn: (msgs: Message[], max: number) => Message[] = defaultPruneMessagesByRoomLimit
): Message[] {
  const safe = Array.isArray(prev) ? prev : [];
  const limit = Math.max(1, Number(roomMax) || 200);
  const incoming: Message = msg.deliveryState ? msg : { ...msg, deliveryState: 'sent' as const };

  let matchedIdx = -1;
  for (let i = safe.length - 1; i >= 0; i--) {
    const m = safe[i];
    if (!m) continue;
    if ((incoming.id && m.id === incoming.id) || (incoming.clientTempId && m.clientTempId === incoming.clientTempId)) {
      matchedIdx = i;
      break;
    }
  }

  if (matchedIdx !== -1) {
    const existing = safe[matchedIdx];
    if (
      existing.id === incoming.id &&
      existing.deliveryState === incoming.deliveryState &&
      existing.text === incoming.text &&
      Boolean(existing.isEdited) === Boolean(incoming.isEdited) &&
      Boolean(existing.isDeleted) === Boolean(incoming.isDeleted) &&
      (existing.updatedAt || 0) === (incoming.updatedAt || 0) &&
      shallowSameReactions(existing.reactions, incoming.reactions)
    ) {
      return pruneFn(safe, limit);
    }
    const next = safe.slice();
    next[matchedIdx] = incoming;
    return pruneFn(next, limit);
  }

  const updated = [...safe, incoming];
  return pruneFn(updated, limit);
}

export function prependRoomHistoryPageBounded(
  prev: Message[],
  olderMessages: Message[],
  roomMax: number,
  targetRoom?: string
): Message[] {
  const safe = Array.isArray(prev) ? prev : [];
  if (!Array.isArray(olderMessages) || olderMessages.length === 0) return prev;
  const limit = Math.max(1, Number(roomMax) || 200);
  const targetRoomLower = (targetRoom || olderMessages[0]?.room || '').trim().toLowerCase();

  const existingIds = new Set<string>();
  let currentRoomCount = 0;
  for (let i = 0; i < safe.length; i++) {
    const m = safe[i];
    if (!m) continue;
    if (m.id) existingIds.add(m.id);
    const mRoomLower = (m.room || 'الغرفة العامة').trim().toLowerCase();
    if (!targetRoomLower || mRoomLower === targetRoomLower) {
      currentRoomCount++;
    }
  }

  const remainingCapacity = Math.max(0, limit - currentRoomCount);
  if (remainingCapacity === 0) return prev;

  const uniqueOlder: Message[] = [];
  for (let i = 0; i < olderMessages.length; i++) {
    const m = olderMessages[i];
    if (!m || !m.id || existingIds.has(m.id)) continue;
    existingIds.add(m.id);
    uniqueOlder.push(m.deliveryState ? m : { ...m, deliveryState: 'sent' as const });
  }

  if (uniqueOlder.length === 0) return prev;
  const boundedOlder =
    uniqueOlder.length > remainingCapacity ? uniqueOlder.slice(-remainingCapacity) : uniqueOlder;
  return [...boundedOlder, ...safe];
}

export function editRoomMessageInPlace(
  prev: Message[],
  messageId: string,
  newText: string
): Message[] {
  if (!Array.isArray(prev) || !messageId) return prev;
  const idx = prev.findIndex((m) => m && m.id === messageId);
  if (idx === -1) return prev;
  const target = prev[idx];
  if (target.text === newText && target.isEdited === true) return prev;
  const next = prev.slice();
  next[idx] = { ...target, text: newText, isEdited: true };
  return next;
}

export function deleteRoomMessageInPlace(
  prev: Message[],
  opts: {
    messageId: string;
    showNotice?: boolean;
    isAdminViewer?: boolean;
    deletedBy?: string;
    deletedByRole?: string;
  }
): Message[] {
  if (!Array.isArray(prev) || !opts.messageId) return prev;
  const idx = prev.findIndex((m) => m && m.id === opts.messageId);
  if (idx === -1) return prev;
  if (opts.showNotice && opts.isAdminViewer) {
    const target = prev[idx];
    if (
      target.isDeleted === true &&
      target.deletedBy === opts.deletedBy &&
      target.deletedByRole === opts.deletedByRole &&
      target.text === '' &&
      !target.mediaUrl &&
      !target.voiceNote &&
      !target.replyTo &&
      !target.reactions
    ) {
      return prev;
    }
    const next = prev.slice();
    next[idx] = {
      ...target,
      isDeleted: true,
      deletedBy: opts.deletedBy,
      deletedByRole: opts.deletedByRole,
      text: '',
      mediaUrl: undefined,
      mediaType: undefined,
      mediaAlbum: undefined,
      voiceNote: undefined,
      replyTo: undefined,
      reactions: undefined
    };
    return next;
  }
  const next = prev.slice();
  next.splice(idx, 1);
  return next;
}

export function reactRoomMessageInPlace(
  prev: Message[],
  messageId: string,
  reactions: Record<string, number | ReactionDetail>,
  reactionUsers?: Record<string, string[]>
): Message[] {
  if (!Array.isArray(prev) || !messageId) return prev;
  const idx = prev.findIndex((m) => m && m.id === messageId);
  if (idx === -1) return prev;
  const target = prev[idx];
  if (
    shallowSameReactions(target.reactions, reactions) &&
    (reactionUsers === undefined || shallowSameReactionUsers(target.reactionUsers, reactionUsers))
  ) {
    return prev;
  }
  const next = prev.slice();
  next[idx] = {
    ...target,
    reactions,
    ...(reactionUsers !== undefined ? { reactionUsers } : {})
  };
  return next;
}

export function appendPrivateMessageBounded(
  prev: PrivateMessage[],
  pm: PrivateMessage,
  pmMax: number
): { next: PrivateMessage[]; changed: boolean } {
  const safe = Array.isArray(prev) ? prev : [];
  const limit = Math.max(1, Number(pmMax) || 100);
  const incoming: PrivateMessage = pm.deliveryState ? pm : { ...pm, deliveryState: 'sent' as const };

  let matchedIdx = -1;
  for (let i = safe.length - 1; i >= 0; i--) {
    const m = safe[i];
    if (!m) continue;
    if ((incoming.id && m.id === incoming.id) || (incoming.clientTempId && m.clientTempId === incoming.clientTempId)) {
      matchedIdx = i;
      break;
    }
  }

  if (matchedIdx !== -1) {
    const existing = safe[matchedIdx];
    if (
      existing.id === incoming.id &&
      existing.deliveryState === incoming.deliveryState &&
      existing.text === incoming.text &&
      existing.status === incoming.status &&
      Boolean(existing.isEdited) === Boolean(incoming.isEdited) &&
      existing.readAt === incoming.readAt
    ) {
      if (safe.length <= limit) return { next: prev, changed: false };
      return { next: safe.slice(-limit), changed: true };
    }
    const next = safe.slice();
    next[matchedIdx] = incoming;
    return { next: next.length > limit ? next.slice(-limit) : next, changed: true };
  }

  const updated = [...safe, incoming];
  return { next: updated.length > limit ? updated.slice(-limit) : updated, changed: true };
}

export function prependPrivateHistoryPageBounded(
  prev: PrivateMessage[],
  olderMessages: PrivateMessage[],
  pmMax: number
): PrivateMessage[] {
  const safe = Array.isArray(prev) ? prev : [];
  if (!Array.isArray(olderMessages) || olderMessages.length === 0) return prev;
  const limit = Math.max(1, Number(pmMax) || 100);
  const existingIds = new Set<string>();
  for (let i = 0; i < safe.length; i++) {
    const id = safe[i]?.id;
    if (id) existingIds.add(id);
  }
  const add: PrivateMessage[] = [];
  for (let i = 0; i < olderMessages.length; i++) {
    const m = olderMessages[i];
    if (!m || !m.id || existingIds.has(m.id)) continue;
    existingIds.add(m.id);
    add.push(m);
  }
  if (add.length === 0) return prev;
  const remaining = Math.max(0, limit - safe.length);
  if (remaining === 0) return prev;
  const boundedAdd = add.length > remaining ? add.slice(-remaining) : add;
  return [...boundedAdd, ...safe].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
}

export function editPrivateMessageInPlace(
  prev: PrivateMessage[],
  messageId: string,
  newText: string
): { next: PrivateMessage[]; changed: boolean } {
  if (!Array.isArray(prev) || !messageId) return { next: prev, changed: false };
  const idx = prev.findIndex((pm) => pm && pm.id === messageId);
  if (idx === -1) return { next: prev, changed: false };
  const target = prev[idx];
  if (target.text === newText && target.isEdited === true) return { next: prev, changed: false };
  const next = prev.slice();
  next[idx] = { ...target, text: newText, isEdited: true };
  return { next, changed: true };
}

export function deletePrivateMessageInPlace(
  prev: PrivateMessage[],
  messageId: string
): { next: PrivateMessage[]; changed: boolean } {
  if (!Array.isArray(prev) || !messageId) return { next: prev, changed: false };
  const idx = prev.findIndex((pm) => pm && pm.id === messageId);
  if (idx === -1) return { next: prev, changed: false };
  const next = prev.slice();
  next.splice(idx, 1);
  return { next, changed: true };
}

export function prependWallPostBounded(
  prev: WallPost[],
  newPost: WallPost,
  wallMax: number
): { next: WallPost[]; changed: boolean } {
  const safe = Array.isArray(prev) ? prev : [];
  const limit = Math.max(1, Number(wallMax) || 100);
  const incoming: WallPost = newPost.deliveryState ? newPost : { ...newPost, deliveryState: 'sent' as const };

  const existingIdx = safe.findIndex(
    (p) => p && (p.id === incoming.id || (incoming.clientTempId && p.clientTempId === incoming.clientTempId))
  );

  if (existingIdx !== -1) {
    const existing = safe[existingIdx];
    if (
      existing.id === incoming.id &&
      existing.deliveryState === incoming.deliveryState &&
      existing.text === incoming.text &&
      (existing.updatedAt || 0) === (incoming.updatedAt || 0) &&
      (existing.likes || 0) === (incoming.likes || 0) &&
      (existing.commentsCount || 0) === (incoming.commentsCount || 0)
    ) {
      if (safe.length <= limit) return { next: prev, changed: false };
      return { next: safe.slice(0, limit), changed: true };
    }
    const next = safe.slice();
    next[existingIdx] = incoming;
    return { next: next.length > limit ? next.slice(0, limit) : next, changed: true };
  }

  const next = [incoming, ...safe].slice(0, limit);
  return { next, changed: true };
}

export function updateWallPostInPlace(
  prev: WallPost[],
  updatedPost: WallPost
): { next: WallPost[]; changed: boolean } {
  if (!Array.isArray(prev) || !updatedPost?.id) return { next: prev, changed: false };
  const idx = prev.findIndex((p) => p && p.id === updatedPost.id);
  if (idx === -1) return { next: prev, changed: false };
  const existing = prev[idx];
  const incoming: WallPost = updatedPost.deliveryState
    ? updatedPost
    : { ...updatedPost, deliveryState: 'sent' as const };
  if (
    existing.text === incoming.text &&
    Boolean(existing.isEdited) === Boolean(incoming.isEdited) &&
    (existing.likes || 0) === (incoming.likes || 0) &&
    (existing.commentsCount || 0) === (incoming.commentsCount || 0) &&
    (existing.updatedAt || 0) === (incoming.updatedAt || 0) &&
    existing.deliveryState === incoming.deliveryState &&
    shallowSameStringArray(existing.likedUsers, incoming.likedUsers) &&
    shallowSameComments(existing.comments, incoming.comments)
  ) {
    return { next: prev, changed: false };
  }
  const next = prev.slice();
  next[idx] = incoming;
  return { next, changed: true };
}

export function deleteWallPostInPlace(
  prev: WallPost[],
  postId: string
): { next: WallPost[]; changed: boolean } {
  if (!Array.isArray(prev) || !postId) return { next: prev, changed: false };
  const idx = prev.findIndex((p) => p && p.id === postId);
  if (idx === -1) return { next: prev, changed: false };
  const next = prev.slice();
  next.splice(idx, 1);
  return { next, changed: true };
}

export function mergeWallPostsPageBounded(
  prev: WallPost[],
  incomingPosts: WallPost[],
  wallMax: number
): { next: WallPost[]; changed: boolean } {
  const safe = Array.isArray(prev) ? prev : [];
  if (!Array.isArray(incomingPosts) || incomingPosts.length === 0) {
    return { next: prev, changed: false };
  }
  const limit = Math.max(1, Number(wallMax) || 100);
  const byId = new Map<string, WallPost>();
  for (let i = 0; i < safe.length; i++) {
    const p = safe[i];
    if (p?.id) byId.set(p.id, p);
  }
  let changed = false;
  for (let i = 0; i < incomingPosts.length; i++) {
    const p = incomingPosts[i];
    if (!p?.id) continue;
    const existing = byId.get(p.id);
    if (!existing) {
      byId.set(p.id, p);
      changed = true;
      continue;
    }
    const existingCommentsLen = Array.isArray(existing.comments) ? existing.comments.length : 0;
    const incomingCommentsLen = Array.isArray(p.comments) ? p.comments.length : 0;
    const hasChanged =
      (p.updatedAt || 0) > (existing.updatedAt || 0) ||
      (p.likes || 0) !== (existing.likes || 0) ||
      existingCommentsLen !== incomingCommentsLen ||
      p.text !== existing.text ||
      Boolean(p.isEdited) !== Boolean(existing.isEdited);
    if (hasChanged) {
      byId.set(p.id, p);
      changed = true;
    }
  }
  if (!changed && safe.length <= limit) {
    return { next: prev, changed: false };
  }
  const merged = Array.from(byId.values())
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(0, limit);
  return { next: merged, changed: true };
}
