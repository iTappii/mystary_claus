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
import { initSocket } from './lib/socket.js';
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
import { registerRevealRoutes } from './modules/reveal/reveal.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../uploads');

export async function buildApp() {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const app = Fastify({
    logger: env.NODE_ENV !== 'test',
  });

  await app.register(cors, {
    origin: env.APP_PUBLIC_URL.split(',').map((s) => s.trim()),
    credentials: true,
  });

  await app.register(cookie);

  await app.register(multipart, {
    limits: {
      fileSize: 5 * 1024 * 1024, // 5 MB max for gift thank-you photos & avatars
      files: 1,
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

    app.log.error(error);
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unexpected server error',
      },
    });
  });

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

  return app;
}

async function start() {
  const app = await buildApp();
  await app.ready();

  initSocket(app.server);

  await app.listen({
    port: env.PORT,
    host: '0.0.0.0',
  });

  await startTelegramBot();
  startScheduler();

  const shutdown = async () => {
    app.log.info('Shutting down Mystery Claus API...');
    stopScheduler();
    await stopTelegramBot();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  start().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
