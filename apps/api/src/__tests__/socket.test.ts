import http from 'node:http';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
  },
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: prismaMock,
}));

import { closeSocket, emitToUser, getIO, initSocket } from '../lib/socket.js';
import {
  JWT_AUDIENCE,
  JWT_ISSUER,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from '../modules/auth/auth.utils.js';

type SocketMiddleware = (socket: Socket, next: (err?: Error) => void) => void | Promise<void>;

interface MockSocket {
  handshake: {
    auth: Record<string, unknown>;
    headers: {
      cookie?: string;
    };
  };
  data: Record<string, unknown>;
  join: ReturnType<typeof vi.fn>;
}

function createMockSocket(options: {
  authToken?: string;
  cookie?: string;
} = {}): MockSocket {
  return {
    handshake: {
      auth: options.authToken !== undefined ? { token: options.authToken } : {},
      headers: options.cookie !== undefined ? { cookie: options.cookie } : {},
    },
    data: {},
    join: vi.fn(),
  };
}

describe('Socket.IO authentication middleware & room membership', () => {
  let httpServer: http.Server;
  let io: SocketIOServer;
  let capturedMiddlewares: SocketMiddleware[];

  async function runAuthAndConnect(socket: MockSocket): Promise<Error | undefined> {
    expect(capturedMiddlewares.length).toBeGreaterThan(0);

    for (const middleware of capturedMiddlewares) {
      const error = await new Promise<Error | undefined>((resolve, reject) => {
        try {
          const maybePromise = middleware(socket as unknown as Socket, (err?: Error) => {
            resolve(err);
          });
          if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
            (maybePromise as Promise<void>).catch(reject);
          }
        } catch (err) {
          reject(err);
        }
      });

      if (error) {
        return error;
      }
    }

    const connectionListeners = io.listeners('connection') as Array<(s: Socket) => void>;
    for (const listener of connectionListeners) {
      listener(socket as unknown as Socket);
    }

    return undefined;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    capturedMiddlewares = [];

    const originalUse = SocketIOServer.prototype.use;
    vi.spyOn(SocketIOServer.prototype, 'use').mockImplementation(function (
      this: SocketIOServer,
      fn,
    ) {
      capturedMiddlewares.push(fn as SocketMiddleware);
      return originalUse.call(this, fn);
    });

    httpServer = http.createServer();
    io = initSocket(httpServer);
  });

  afterEach(async () => {
    await closeSocket();
    vi.restoreAllMocks();
    if (httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    }
  });

  it('authenticates valid JWT via handshake.auth.token and joins user:<id>', async () => {
    const token = signSessionToken('usr_auth_1', 2);
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'usr_auth_1',
      isDeleted: false,
      tokenVersion: 2,
    });

    const socket = createMockSocket({ authToken: token });
    const err = await runAuthAndConnect(socket);

    expect(err).toBeUndefined();
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'usr_auth_1' },
      select: { id: true, isDeleted: true, tokenVersion: true },
    });
    expect(socket.data.userId).toBe('usr_auth_1');
    expect(socket.join).toHaveBeenCalledTimes(1);
    expect(socket.join).toHaveBeenCalledWith('user:usr_auth_1');
  });

  it('authenticates valid JWT via Cookie: mc_token=... and joins user:<id>', async () => {
    const token = signSessionToken('usr_cookie_1', 0);
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'usr_cookie_1',
      isDeleted: false,
      tokenVersion: 0,
    });

    const socket = createMockSocket({
      cookie: `theme=dark; ${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; locale=kk`,
    });
    const err = await runAuthAndConnect(socket);

    expect(err).toBeUndefined();
    expect(socket.data.userId).toBe('usr_cookie_1');
    expect(socket.join).toHaveBeenCalledWith('user:usr_cookie_1');
  });

  it('rejects malformed percent-encoding cookie (Cookie: mc_token=%ZZ%) cleanly without throwing URIError', async () => {
    const badSocket = createMockSocket({
      cookie: `${SESSION_COOKIE_NAME}=%ZZ%`,
    });
    const err = await runAuthAndConnect(badSocket);

    expect(err).toBeInstanceOf(Error);
    expect(err?.message).toBe('UNAUTHORIZED');
    expect(badSocket.join).not.toHaveBeenCalled();
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();

    // Ensure middleware continues working cleanly for subsequent valid sockets
    const validToken = signSessionToken('usr_after_bad_cookie', 0);
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'usr_after_bad_cookie',
      isDeleted: false,
      tokenVersion: 0,
    });
    const okSocket = createMockSocket({ authToken: validToken });
    const okErr = await runAuthAndConnect(okSocket);
    expect(okErr).toBeUndefined();
    expect(okSocket.join).toHaveBeenCalledWith('user:usr_after_bad_cookie');
  });

  it('rejects revoked JWT when user.tokenVersion !== payload.tv', async () => {
    const staleToken = signSessionToken('usr_revoked', 1);
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'usr_revoked',
      isDeleted: false,
      tokenVersion: 2,
    });

    const socket = createMockSocket({ authToken: staleToken });
    const err = await runAuthAndConnect(socket);

    expect(err).toBeInstanceOf(Error);
    expect(err?.message).toBe('UNAUTHORIZED');
    expect(socket.data.userId).toBeUndefined();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('rejects deleted user (user.isDeleted === true)', async () => {
    const token = signSessionToken('usr_deleted', 0);
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'usr_deleted',
      isDeleted: true,
      tokenVersion: 0,
    });

    const socket = createMockSocket({ authToken: token });
    const err = await runAuthAndConnect(socket);

    expect(err).toBeInstanceOf(Error);
    expect(err?.message).toBe('UNAUTHORIZED');
    expect(socket.data.userId).toBeUndefined();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('rejects non-existent user when prisma.user.findUnique returns null', async () => {
    const token = signSessionToken('usr_missing', 0);
    prismaMock.user.findUnique.mockResolvedValue(null);

    const socket = createMockSocket({ authToken: token });
    const err = await runAuthAndConnect(socket);

    expect(err).toBeInstanceOf(Error);
    expect(err?.message).toBe('UNAUTHORIZED');
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('rejects missing JWT', async () => {
    const socket = createMockSocket();
    const err = await runAuthAndConnect(socket);

    expect(err).toBeInstanceOf(Error);
    expect(err?.message).toBe('UNAUTHORIZED');
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('rejects tampered and wrong-secret JWTs', async () => {
    const forgedToken = jwt.sign({ sub: 'usr_hacker', tv: 0 }, 'wrong-signing-secret', {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: '1h',
    });

    const forgedSocket = createMockSocket({ authToken: forgedToken });
    const forgedErr = await runAuthAndConnect(forgedSocket);
    expect(forgedErr).toBeInstanceOf(Error);
    expect(forgedErr?.message).toBe('UNAUTHORIZED');
    expect(forgedSocket.join).not.toHaveBeenCalled();

    const malformedSocket = createMockSocket({ authToken: 'not.a.valid.jwt' });
    const malformedErr = await runAuthAndConnect(malformedSocket);
    expect(malformedErr).toBeInstanceOf(Error);
    expect(malformedErr?.message).toBe('UNAUTHORIZED');
    expect(malformedSocket.join).not.toHaveBeenCalled();
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it('emits events to user:<id> room via emitToUser and cleans up cleanly on closeSocket', async () => {
    expect(getIO()).toBe(io);

    const emitSpy = vi.fn();
    const toSpy = vi.spyOn(io, 'to').mockReturnValue({
      emit: emitSpy,
    } as unknown as ReturnType<SocketIOServer['to']>);

    emitToUser('usr_room_1', 'notification:new', { id: 'n1', type: 'DRAW_COMPLETED' });

    expect(toSpy).toHaveBeenCalledWith('user:usr_room_1');
    expect(emitSpy).toHaveBeenCalledWith('notification:new', {
      id: 'n1',
      type: 'DRAW_COMPLETED',
    });

    await closeSocket();
    expect(getIO()).toBeNull();

    // Calling emitToUser after closeSocket is a safe no-op
    expect(() => emitToUser('usr_room_1', 'notification:new', {})).not.toThrow();
  });
});
