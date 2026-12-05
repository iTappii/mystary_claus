import type { FastifyRequest } from 'fastify';
import type { User } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import {
  SESSION_COOKIE_NAME,
  isTokenVersionValid,
  verifySessionToken,
  type SessionTokenPayload,
} from './auth.utils.js';

declare module 'fastify' {
  interface FastifyRequest {
    currentUser?: User;
  }
}

export async function requireAuth(request: FastifyRequest): Promise<void> {
  const authHeader = request.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
  const cookieToken = request.cookies?.[SESSION_COOKIE_NAME];
  const token = bearerToken || cookieToken;

  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  let payload: SessionTokenPayload;
  try {
    payload = verifySessionToken(token);
  } catch {
    throw new AppError(401, 'INVALID_TOKEN', 'Session expired or invalid');
  }

  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!user || user.isDeleted || !isTokenVersionValid(user.tokenVersion, payload)) {
    throw new AppError(401, 'UNAUTHORIZED', 'Account not found or session revoked');
  }

  request.currentUser = user;
}
