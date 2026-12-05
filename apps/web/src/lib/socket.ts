import { io, type Socket } from 'socket.io-client';
import { getStoredToken } from './api';

const SOCKET_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '') || undefined;

let socket: Socket | null = null;
let socketToken: string | null = null;

type SocketListener = (sock: Socket | null) => void;
const socketListeners = new Set<SocketListener>();

function notifySocketListeners(nextSocket: Socket | null): void {
  for (const listener of socketListeners) {
    try {
      listener(nextSocket);
    } catch {
      // Never allow one subscriber failure to break others
    }
  }
}

export function connectSocket(): Socket {
  const currentToken = getStoredToken();

  if (socket && socketToken === currentToken && (socket.connected || socket.active)) {
    return socket;
  }

  if (socket) {
    socket.disconnect();
    socket = null;
  }

  socketToken = currentToken;
  socket = io(SOCKET_URL, {
    withCredentials: true,
    auth: {
      token: currentToken || undefined,
    },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });

  notifySocketListeners(socket);
  return socket;
}

export function getSocket(): Socket | null {
  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
    socketToken = null;
    notifySocketListeners(null);
  }
}

export function onSocketChange(cb: SocketListener): () => void {
  socketListeners.add(cb);
  cb(socket);
  return () => {
    socketListeners.delete(cb);
  };
}

export function subscribeSocketEvent<T = unknown>(
  event: string,
  handler: (payload: T) => void,
): () => void {
  let boundSocket: Socket | null = null;

  const unsubscribe = onSocketChange((nextSocket) => {
    if (boundSocket) {
      boundSocket.off(event, handler);
      boundSocket = null;
    }
    if (nextSocket) {
      boundSocket = nextSocket;
      boundSocket.on(event, handler);
    }
  });

  return () => {
    unsubscribe();
    if (boundSocket) {
      boundSocket.off(event, handler);
      boundSocket = null;
    }
  };
}
