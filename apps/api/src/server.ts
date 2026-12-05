import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { AppError } from './lib/errors.js';
import {
  getAllowedOrigins,
  registerCsrfProtection,
  registerRateLimiter,
  registerSecurityHeaders,
} from './lib/security.js';
import { closeSocket, initSocket } from './lib/socket.js';
import { startTelegramBot, stopTelegramBot } from './bot/index.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';
import { registerAuthRoutes } from './modules/auth/auth.routes.js';
import { registerProfileRoutes } from './modules/profile/profile.routes.js';
import { registerGroupRoutes } from './modules/groups/groups.routes.js';
import { registerMarketplaceRoutes } from './modules/marketplace/marketplace.routes.js';
import { registerWishlistRoutes } from './modules/wishlist/wishlist.routes.js';
import { registerAiRoutes } from './modules/ai/ai.routes.js';
import { registerChatRoutes } from './modules/chat/chat.routes.js';
import { registerDeliveryRoutes } from './modules/delivery/delivery.routes.js';
import { registerNotificationRoutes } from './modules/notifications/notifications.routes.js';
import {
  closeMailer,
  setNotificationLogger,
} from './modules/notifications/notifications.service.js';
import { registerRevealRoutes } from './modules/reveal/reveal.routes.js';
import { registerDetectiveRoutes } from './modules/detective/detective.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../uploads');
const webDistDir = path.resolve(__dirname, '../../web/dist');
const webIndexHtmlPath = path.join(webDistDir, 'index.html');

export async function buildApp() {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const app = Fastify({
    trustProxy: true,
    logger:
      env.NODE_ENV === 'test'
        ? false
        : {
            redact: ['req.headers.authorization', 'req.headers.cookie', 'body.password'],
          },
  });

  await app.register(cors, {
    origin: getAllowedOrigins(),
    credentials: true,
  });

  await app.register(cookie);

  registerSecurityHeaders(app);
  registerCsrfProtection(app);
  registerRateLimiter(app);

  await app.register(multipart, {
    limits: {
      fileSize: 5 * 1024 * 1024, // 5 MB max for gift thank-you photos & avatars
      files: 1,
      fields: 10,
      fieldSize: 16 * 1024,
      parts: 12,
    },
  });

  await app.register(fastifyStatic, {
    root: uploadsDir,
    prefix: '/uploads/',
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      });
    }

    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request payload',
          details: error.flatten(),
        },
      });
    }

    const fastifyErr = error as { statusCode?: unknown; code?: unknown; message?: unknown };
    if (
      typeof fastifyErr.statusCode === 'number' &&
      fastifyErr.statusCode >= 400 &&
      fastifyErr.statusCode < 500
    ) {
      const code =
        typeof fastifyErr.code === 'string' && fastifyErr.code.length > 0
          ? fastifyErr.code
          : 'REQUEST_ERROR';
      const message =
        typeof fastifyErr.message === 'string' && fastifyErr.message.length > 0
          ? fastifyErr.message
          : 'Bad request';
      return reply.status(fastifyErr.statusCode).send({
        error: {
          code,
          message,
        },
      });
    }

    app.log.error(error);
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unexpected server error',
      },
    });
  });

  app.get('/api/live', async () => ({
    ok: true,
    status: 'alive',
    timestamp: new Date().toISOString(),
  }));

  app.get('/api/health', async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ok',
        service: 'mystery-claus-api',
        database: 'connected',
        timestamp: new Date().toISOString(),
      };
    } catch {
      return reply.status(503).send({
        status: 'degraded',
        service: 'mystery-claus-api',
        database: 'disconnected',
        timestamp: new Date().toISOString(),
      });
    }
  });

  await registerAuthRoutes(app);
  await registerProfileRoutes(app);
  await registerGroupRoutes(app);
  await registerMarketplaceRoutes(app);
  await registerWishlistRoutes(app);
  await registerAiRoutes(app);
  await registerChatRoutes(app);
  await registerDeliveryRoutes(app);
  await registerNotificationRoutes(app);
  await registerRevealRoutes(app);
  await registerDetectiveRoutes(app);

  if (env.NODE_ENV !== 'test' && fs.existsSync(webIndexHtmlPath)) {
    const indexHtml = fs.readFileSync(webIndexHtmlPath, 'utf-8');

    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      decorateReply: false,
      wildcard: false,
      index: false,
    });

    app.setNotFoundHandler(async (request, reply) => {
      const urlPath = request.url.split('?')[0] || '/';
      if (
        request.method === 'GET' &&
        !urlPath.startsWith('/api/') &&
        !urlPath.startsWith('/uploads/')
      ) {
        return reply
          .header('Cache-Control', 'no-cache, no-store, must-revalidate')
          .type('text/html; charset=utf-8')
          .send(indexHtml);
      }
      return reply.status(404).send({
        error: {
          code: 'NOT_FOUND',
          message: 'Route not found',
        },
      });
    });
  }

  return app;
}

async function start() {
  const app = await buildApp();
  await app.ready();
  setNotificationLogger(app.log);

  initSocket(app.server);

  await app.listen({
    port: env.PORT,
    host: '0.0.0.0',
  });

  await startTelegramBot();
  startScheduler();

  let shuttingDown = false;
  const shutdown = async (reason: string, exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;

    const forceExitTimer = setTimeout(() => {
      console.error(`Forced exit after shutdown timeout (${reason})`);
      process.exit(exitCode || 1);
    }, 10_000);
    forceExitTimer.unref();

    app.log.info({ reason }, 'Shutting down Mystery Claus API...');
    try {
      await stopScheduler();
      await stopTelegramBot();
      await closeSocket();
      closeMailer();
      await app.close();
      await prisma.$disconnect();
    } catch (err) {
      app.log.error(err, 'Error during graceful shutdown');
      clearTimeout(forceExitTimer);
      process.exit(1);
    }

    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  };

  process.on('SIGINT', () => void shutdown('SIGINT', 0));
  process.on('SIGTERM', () => void shutdown('SIGTERM', 0));
  process.on('unhandledRejection', (reason) => {
    app.log.error({ err: reason }, 'Unhandled promise rejection');
  });
  process.on('uncaughtException', (err) => {
    app.log.fatal({ err }, 'Uncaught exception');
    void shutdown('uncaughtException', 1);
  });
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  start().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
