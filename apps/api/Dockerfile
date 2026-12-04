FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
RUN pnpm install --no-frozen-lockfile

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN pnpm --filter @mystery-claus/shared build
RUN pnpm --filter @mystery-claus/api db:generate
RUN pnpm --filter @mystery-claus/api build

EXPOSE 4000
CMD ["sh", "-c", "pnpm --filter @mystery-claus/api db:deploy && pnpm --filter @mystery-claus/api start"]
