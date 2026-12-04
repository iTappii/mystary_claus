import type { FastifyInstance } from 'fastify';
import { ParseMarketplaceUrlSchema } from '@mystery-claus/shared';
import { requireAuth } from '../auth/auth.middleware.js';
import { AppError } from '../../lib/errors.js';
import { parseMarketplaceUrl } from './marketplace.service.js';

export async function registerMarketplaceRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/api/marketplace/parse',
    { preHandler: [requireAuth] },
    async (request) => {
      const { url } = ParseMarketplaceUrlSchema.parse(request.body);
      try {
        const product = await parseMarketplaceUrl(url);
        return { product };
      } catch {
        throw new AppError(400, 'INVALID_URL', 'Некорректная или недопустимая ссылка');
      }
    },
  );
}
