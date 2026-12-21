import { useEffect, useRef, useCallback } from 'react';
import type { MutableRefObject } from 'react';
import type { Socket } from 'socket.io-client';
import type { User } from '../types/chat';
import {
  setRoomTypingUsers,
  setPmTypingUsers,
  type PmTypingEntry
} from '../utils/typingStore';

export type { PmTypingEntry };

export interface UseTypingIndicatorsParams {
  socket: Socket | null;
  currentUser: User | null;
  selectedPmUser: User | null;
  hideTypingAndReadRef: MutableRefObject<boolean>;
}

export function useTypingIndicators({
  socket,
  currentUser,
  selectedPmUser,
  hideTypingAndReadRef
}: UseTypingIndicatorsParams) {
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSelfTypingRef = useRef<boolean>(false);

  const pmTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSelfPmTypingRef = useRef<boolean>(false);

  // Broadcast typing status to room (إرسال إشعار الكتابة للغرفة الحالية)
  const notifyTyping = useCallback(
    (isTyping: boolean) => {
      if (!socket || !currentUser || !currentUser.room || currentUser.room === 'خارج الغرف') return;
      if (isTyping) {
        if (!isSelfTypingRef.current) {
          isSelfTypingRef.current = true;
          socket.emit('typing', { isTyping: true });
        }
        if (typingTimeoutRef.current) {
          clearTimeout(typingTimeoutRef.current);
        }
        typingTimeoutRef.current = setTimeout(() => {
          isSelfTypingRef.current = false;
          socket.emit('typing', { isTyping: false });
        }, 3000);
      } else if (isSelfTypingRef.current) {
        isSelfTypingRef.current = false;
        if (typingTimeoutRef.current) {
          clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = null;
        }
        socket.emit('typing', { isTyping: false });
      }
    },
    [socket, currentUser]
  );

  // Reset self room-typing state cleanly when changing rooms
  const currentRoomId = currentUser?.room || '';
  useEffect(() => {
    if (!isSelfTypingRef.current && !typingTimeoutRef.current) return;
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    isSelfTypingRef.current = false;
  }, [currentRoomId]);

  // Clean up typing timeouts on unmount
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      if (pmTypingTimeoutRef.current) {
        clearTimeout(pmTypingTimeoutRef.current);
        pmTypingTimeoutRef.current = null;
      }
      isSelfTypingRef.current = false;
      isSelfPmTypingRef.current = false;
    };
  }, []);

  // Broadcast typing status to current PM partner (إرسال إشعار جاري الكتابة في الخاص)
  const notifyPmTyping = useCallback(
    (isTyping: boolean) => {
      if (!socket || !selectedPmUser || hideTypingAndReadRef.current) return;
      if (isTyping) {
        if (!isSelfPmTypingRef.current) {
          isSelfPmTypingRef.current = true;
          socket.emit('pmTyping', { toId: selectedPmUser.id, toUsername: selectedPmUser.username, isTyping: true });
        }
        if (pmTypingTimeoutRef.current) {
          clearTimeout(pmTypingTimeoutRef.current);
        }
        pmTypingTimeoutRef.current = setTimeout(() => {
          isSelfPmTypingRef.current = false;
          pmTypingTimeoutRef.current = null;
          socket.emit('pmTyping', { toId: selectedPmUser.id, toUsername: selectedPmUser.username, isTyping: false });
        }, 3000);
      } else if (isSelfPmTypingRef.current) {
        isSelfPmTypingRef.current = false;
        if (pmTypingTimeoutRef.current) {
          clearTimeout(pmTypingTimeoutRef.current);
          pmTypingTimeoutRef.current = null;
        }
        socket.emit('pmTyping', { toId: selectedPmUser.id, toUsername: selectedPmUser.username, isTyping: false });
      }
    },
    [socket, selectedPmUser, hideTypingAndReadRef]
  );

  // When switching or closing the selected PM partner, emit stop for the previous target cleanly
  const prevPmTargetRef = useRef<{ id?: string; username?: string } | null>(null);
  useEffect(() => {
    const prev = prevPmTargetRef.current;
    const nextUsername = selectedPmUser?.username;
    if (prev && prev.username && prev.username !== nextUsername && isSelfPmTypingRef.current) {
      isSelfPmTypingRef.current = false;
      if (pmTypingTimeoutRef.current) {
        clearTimeout(pmTypingTimeoutRef.current);
        pmTypingTimeoutRef.current = null;
      }
      socket?.emit('pmTyping', { toId: prev.id, toUsername: prev.username, isTyping: false });
    }
    prevPmTargetRef.current = selectedPmUser ? { id: selectedPmUser.id, username: selectedPmUser.username } : null;
  }, [selectedPmUser, socket]);

  const stopPmTypingForTarget = useCallback(
    (toId: string | undefined, toUsername: string | undefined) => {
      const partnerRaw = (toUsername || '').trim();
      if (isSelfPmTypingRef.current && socket && partnerRaw) {
        isSelfPmTypingRef.current = false;
        if (pmTypingTimeoutRef.current) {
          clearTimeout(pmTypingTimeoutRef.current);
          pmTypingTimeoutRef.current = null;
        }
        socket.emit('pmTyping', { toId, toUsername: partnerRaw, isTyping: false });
      }
    },
    [socket]
  );

  return {
    setTypingUsers: setRoomTypingUsers,
    notifyTyping,
    setPmTypingUsers,
    notifyPmTyping,
    stopPmTypingForTarget
  };
}
