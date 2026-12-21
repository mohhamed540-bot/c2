import type { Socket } from 'socket.io-client';

export type SocketEventHandler = (...args: never[]) => void;

export interface SocketEventRegistry {
  on: <H extends SocketEventHandler>(event: string, handler: H) => void;
  cleanup: () => void;
}

export function createSocketEventRegistry(socket: Socket): SocketEventRegistry {
  const registered: Array<[string, (...args: unknown[]) => void]> = [];
  return {
    on<H extends SocketEventHandler>(event: string, handler: H): void {
      const listener = handler as unknown as (...args: unknown[]) => void;
      registered.push([event, listener]);
      socket.on(event, listener);
    },
    cleanup(): void {
      for (const [event, listener] of registered) {
        socket.off(event, listener);
      }
      registered.length = 0;
    }
  };
}
