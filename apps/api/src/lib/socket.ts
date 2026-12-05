import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { prisma } from './prisma.js';
import { getAllowedOrigins } from './security.js';
import {
  isTokenVersionValid,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '../modules/auth/auth.utils.js';

let io: SocketIOServer | null = null;

export function initSocket(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: getAllowedOrigins(),
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      extractCookie(socket.handshake.headers.cookie, SESSION_COOKIE_NAME);

    if (!token) {
      return next(new Error('UNAUTHORIZED'));
    }

    try {
      const payload = verifySessionToken(token);
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, isDeleted: true, tokenVersion: true },
      });
      if (!user || user.isDeleted || !isTokenVersionValid(user.tokenVersion, payload)) {
        return next(new Error('UNAUTHORIZED'));
      }
      socket.data.userId = user.id;
      return next();
    } catch {
      return next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId as string | undefined;
    if (userId) {
      void socket.join(`user:${userId}`);
    }
  });

  return io;
}

export function getIO(): SocketIOServer | null {
  return io;
}

export async function closeSocket(): Promise<void> {
  if (!io) return;
  const server = io;
  io = null;
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  if (!io) return;
  io.to(`user:${userId}`).emit(event, payload);
}

function extractCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) {
      try {
        return decodeURIComponent(v.join('='));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}
