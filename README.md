# 🎅 Mystery Claus — Анонимный «Тайный Санта»

Полноценное адаптивное веб-приложение (с поддержкой запуска как **Telegram Mini App**) и **Telegram-бот** для автоматизированного и строго анонимного обмена новогодними подарками.

## Возможности

### Основной функционал
- **Вход и профиль:** авто-вход внутри Telegram Mini App (HMAC-SHA256 `initData` + экран повтора при cold start), вход через Telegram-бота в браузере (с отменой/повтором и авто-проверкой при возврате из Telegram), вход/регистрация по Email + пароль (`bcryptjs`, constant-time login), привязка Telegram в 1 клик, выбор эмодзи/URL или **загрузка фото аватара** (`POST /api/me/avatar`), **удаление аккаунта** с очисткой PII и безопасной передачей роли организатора в активных группах.
- **Группы:** создание, редактирование и удаление (`OPEN`) групп — бюджет + валюта (`₸/₽/$`), дедлайн жеребьёвки, дата вручения, код группы (`MC-XXXXX`) + инвайт-ссылка `/join/:code` и TMA `start_param` deep-link, управление участниками до жеребьёвки, участие в нескольких группах.
- **Вишлист:** добавление, редактирование (`PATCH`) и удаление позиций (с проверкой бюджета и учётом несовпадения валют), размеры, заметки, поле **«что точно не дарить»**.
- **Серверная жеребьёвка с исключениями:** транзакция с row-level блокировкой `SELECT ... FOR UPDATE`, `crypto.randomInt`, исключения (односторонние и взаимные), распределение «по кругу» без самодарения и без взаимных пар (`A ↔ B`), опциональное разрешение 2-циклов (`avoidMutualPairs: false`), полиномиальный fallback (Хопкрофт–Карп) для больших графов, ручной запуск + авто-крон по дате (с однократным уведомлением организатора при невозможности жеребьёвки).
- **Строгая анонимность:** API никогда не отдаёт пары до статуса `REVEALED`, включая организатора; организатор видит только общий прогресс и независимые флаги «купил / получил».
- **Анонимный чат (2 канала):** «Мой получатель: [Имя]» и «Мой Тайный Санта» на Socket.IO с доставкой в реальном времени, бейджами непрочитанных, мгновенной синхронизацией прочтения (`POST /chat/:channel/read`), курсорной пагинацией и авто-ресинхронизацией после переподключения.
- **Многоканальные уведомления:** Telegram-бот (приоритет, строго в личных сообщениях) → In-App колокольчик + живые тосты → Email fallback (SMTP) + крон напоминаний за 3 дня и за 1 день до вручения.
- **Праздничный адаптивный дизайн:** зимняя тема, настраиваемый снег (с учётом `prefers-reduced-motion`), скелетоны загрузки, модалки подтверждения, доступность (ARIA / клавиатура), нативная интеграция Telegram Mini App (`BackButton`, `openTelegramLink`, safe-area, хаптики).

### Бонусные функции
- **ИИ-помощник вишлиста и идеи подарка (DeepSeek API):** диалог в split-view с кликабельными ссылками, промпт-подсказками, оценкой бюджета и закреплением товаров через function calling + ИИ-подсказки подарка со ссылками поиска на **Kaspi, Wildberries и Ozon**.
- **Парсер маркетплейсов (Kaspi / Wildberries / Ozon):** автозаполнение названия, фото, цены и проверки бюджета с защитой от SSRF и DNS-rebinding.
- **Анонимная доставка через ПВЗ:** получатель указывает только город и ближайший ПВЗ/постамат (без домашнего адреса и телефона); даритель анонимно передаёт трек-номер и статусы доставки.
- **Раскрытие в день вручения:** ручное или автоматическое по крону в дату `eventDate` — 3D-флип карточки с конфетти, полная круговая цепочка обмена и благодарность с загрузкой фото подарка.
- **Полная локализация (Frontend + Backend + Bot):** Русский (`RU`), Казахский (`KK`), Английский (`EN`).

---

## Безопасность и Production Hardening
- **JWT + отзыв сессий:** `HS256` с проверкой `iss`/`aud` и `tokenVersion` (мгновенная инвалидация токенов при выходе и удалении аккаунта — как в HTTP API, так и в Socket.IO).
- **Защита API:** встроенный rate-limiter по роутам (`429 RATE_LIMITED`), security headers (`nosniff`, `Referrer-Policy`, `Permissions-Policy`, `HSTS` в prod, `CSP: sandbox` на `/uploads/*`), CSRF-проверка `Origin`/`Referer` для cookie-мутаций, редактирование секретов в логах Pino.
- **SSRF-защита парсера:** блокировка всех приватных/зарезервированных IPv4/IPv6 диапазонов (включая NAT64/6to4/mapped), проверка редиректов и пиннинг провалидированного IP против DNS-rebinding TOCTOU.
- **Приватность Telegram-бота:** жёсткая проверка `chat.type === 'private'` в `/start`, чтобы личные уведомления никогда не уходили в групповые чаты.
- **Мульти-инстанс крон и Graceful Shutdown:** PostgreSQL advisory lock (`pg_try_advisory_lock`), атомарные флаги напоминаний, пробы `/api/live` и `/api/health`, корректная остановка cron/bot/Socket.IO/SMTP/Fastify/Prisma.
- **Контейнеризация и CI:** multi-stage non-root `apps/api/Dockerfile` с `prisma migrate deploy` и `HEALTHCHECK`, `.dockerignore`, GitHub Actions CI (`.github/workflows/ci.yml`), кэш-заголовки в `apps/web/vercel.json`.

---

## Стек
- **Monorepo:** TypeScript + `pnpm workspaces` (`apps/web`, `apps/api`, `packages/shared`)
- **Frontend:** React 19, Vite (lazy route splitting), Tailwind CSS, Framer Motion, `i18next`, `@twa-dev/sdk`, Socket.IO Client
- **Backend:** Node.js 22+, Fastify, **Prisma ORM + PostgreSQL (migrations)**, Socket.IO, `grammY` (Telegram Bot), `node-cron`, DeepSeek API (OpenAI SDK), Nodemailer, Vitest

---

## Локальный запуск

```bash
# 1. Поднять PostgreSQL (по умолчанию порт 5433)
docker compose up -d

# 2. Создать .env на основе примера и заполнить DATABASE_URL / JWT_SECRET
cp .env.example .env

# 3. Установить зависимости, собрать shared и применить миграции Prisma
pnpm install
pnpm --filter @mystery-claus/shared build
pnpm db:generate
pnpm --filter @mystery-claus/api db:deploy

# 4. Запустить все проверки типов, тесты (Backend + Frontend) и сборку
pnpm typecheck
pnpm test
pnpm build

# 5. Запустить API + Web в dev-режиме
pnpm dev
```

Приложение откроется на `http://localhost:5173`, API на `http://localhost:4000` (health: `/api/health`, liveness: `/api/live`).

## Production-деплой
- **Backend (Render / Railway / VPS):** собирайте из корня репозитория с помощью `apps/api/Dockerfile`; подключите persistent disk на `/app/apps/api/uploads` для загружаемых фото/аватаров и задайте `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` (минимум 32 символа), `APP_PUBLIC_URL`, `TELEGRAM_BOT_TOKEN`, `DEEPSEEK_API_KEY`.
- **Frontend (Vercel):** корневая директория `apps/web`, переменная `VITE_API_URL` (URL API), SPA-маршрутизация и заголовки настроены в `apps/web/vercel.json`.
