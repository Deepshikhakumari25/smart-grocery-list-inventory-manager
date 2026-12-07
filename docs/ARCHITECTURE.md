# Architecture

## Services

| Service | Tech | Port | Responsibility |
|---------|------|------|----------------|
| `apps/web` | Next.js 16 (App Router) + React 19, TS | 3100 | PWA frontend — all UI, service worker, offline cache |
| `apps/api` | NestJS 11, Prisma 6, TS strict | 4100 (`/api/v1`) | REST API, JWT auth, household scoping, BullMQ queues |
| `apps/ingest` | FastAPI, Python 3.14 | 8100 | Receipt OCR + barcode lookup microservice |
| PostgreSQL | 16 | 5435 | Primary datastore (Prisma migrations) |
| Redis | 7 | 6381 | BullMQ queues, caching |

## Request flow

- Browser → `apps/web` (Next.js). All API calls go through
  `apps/web/src/lib/api.ts`, which attaches `Authorization: Bearer` and
  `x-household-id` headers, silently rotates the refresh token on 401, and
  unwraps paginated `{ items, meta }` envelopes.
- Receipt upload: web → `POST /api/v1/import/receipts` (multipart) → NestJS →
  FastAPI `/api/v1/receipts/ocr` → OCR provider (lightweight text parser or
  PaddleOCR) → `ReceiptImport` draft → user reviews lines → `confirm` writes
  `InventoryLot`s + `PriceHistory`.
- Barcode: web `/scan` → `GET /api/v1/barcode/lookup/:code` → local
  `BarcodeCache` → FastAPI → Open Food Facts → fallback provider. Manual
  corrections via `PUT /api/v1/barcode/:code/correction` upsert household items.

## Auth & multi-tenancy

- Email/password register+login → access JWT (15m) + rotating refresh token (7d,
  stored hashed in `refresh_tokens`).
- Every household-scoped route requires `x-household-id` header or active
  household; `HouseholdGuard` verifies membership and role.
- Invitations: email + role + expiry token; accept/reject endpoints.

## Domain modules (API)

`inventory` (items, FEFO/FIFO lots, consumption logs, low-stock & expiry
computation in `InventoryCalculationService`), `grocery-lists` (entries,
quick-add, check/receive), `suggestions` (low-stock, expiry buckets,
statistical restock forecasts, recipe match %), `recipes`, `prices`
(per-store history & comparison), `stores` (+aisles, item mapping),
`receipts`, `barcode`, `notifications` (+preferences, manual evaluate,
delivery workers under `notifications/workers/`, BullMQ
`smart-grocery-notifications` queue), `realtime` (SSE household sync),
`analytics`, `activity`, `households`, `users`, `auth`, `health`.

## Frontend structure (`apps/web/src`)

- `lib/api.ts` — fetch client, token storage, refresh rotation, household header.
- `lib/auth.tsx` — AuthProvider (user, households, login/register/logout/switch).
- `lib/types.ts` — API DTO types; `lib/toast.tsx` — toast notifications.
- `components/AppShell.tsx` — sidebar nav + topbar + unread badge + SSE-driven refresh (`lib/realtime.ts`).
- `components/ui.tsx` — Card/Modal/Field/Badge/EmptyState/table helpers.
- `app/` — routes: `/` dashboard, `/inventory`, `/expiry`, `/grocery`(+`/[id]`),
  `/suggestions`, `/recipes`, `/prices`, `/stores`, `/receipts`, `/scan`,
  `/notifications`, `/household`, `/analytics`, `/activity`, `/settings`,
  `/login`, `/register`, `/offline`.
- `lib/offline.ts` — IndexedDB mutation outbox: offline grocery-list writes are
  queued with idempotency keys and flushed on reconnect; the topbar surfaces
  Online/Offline + pending/failed counts (`initOfflineSync` in AppShell).
- `lib/realtime.ts` — singleton SSE client per household (see below).
- `public/sw.js` — service worker (v2): network-first navigations & API GETs
  with cache fallback, cache-first static assets, `/offline` fallback page.
  The `/realtime/` SSE stream is excluded from interception — caching an
  infinite response destabilized the worker and aborted unrelated API fetches.
  Registered by `components/ServiceWorkerRegister.tsx`.
- `public/icon-192.png`, `icon-512.png` — generated PNG icons referenced by
  `manifest.webmanifest` (any + maskable purposes).

## Testing

- API unit: `npm run test:api` (jest, `apps/api/src/**/*.spec.ts`)
- API e2e: `npm run test:api:e2e` (`apps/api/test/*.e2e-spec.ts`, needs DB+seed)
- Ingest: `npm run test:ingest` (pytest, `apps/ingest/app/tests`)
- Web: `next build` type-checks all routes; E2E/screenshot automation in
  `tests/screenshots.mjs` (Playwright, real browser against running services)

## Known gaps / future work

- Realtime household sync is implemented via SSE (`GET /api/v1/realtime/stream`,
  `?token=<jwt>&householdId=<id>`; EventSource can't send headers). Domain
  services emit `emitHouseholdEvent()` after writes; `RealtimeService` fans out
  per-household with 25s heartbeats. The web client (`lib/realtime.ts`) keeps a
  singleton EventSource per household, auto-reconnects with token refresh, and
  emits a `realtime.resync` event on (re)connect so screens refetch REST state.
  A 5-minute polling fallback covers SSE-unavailable scenarios.
- Notification delivery workers: `NotificationWorkerService` consumes the
  BullMQ `smart-grocery-notifications` queue (`notifications:evaluate`,
  `notifications:scheduler:evaluate` hourly repeatable, `notifications:deliver`)
  and falls back to in-process local jobs when Redis is down (3-attempt
  exponential backoff). `NotificationDeliveryService` records every attempt in
  `notification_deliveries` with unique idempotency keys
  (`notificationId:userId:channel`) — DELIVERED rows short-circuit retries.
  Channels: IN_APP (always), EMAIL (SMTP via `SMTP_*` env; SKIPPED with reason
  when unconfigured), PUSH (Web Push/VAPID via `VAPID_*` env +
  `push_subscriptions` table; stale 404/410 subs are pruned). Scheduled digest
  respects `digestHourUtc` in the household timezone. Queue stats are exposed
  via `GET /api/v1/health` (`queue.stats`).
- PaddleOCR provider optional; default `lightweight` handles text receipts.
- Store/aisle API + UI complete: `stores` CRUD + `aisles` CRUD +
  `PUT /stores/:storeId/items/:itemId/aisle` mapping, all household-scoped.
  Frontend: `/stores` page (store list/detail, aisle CRUD, item→aisle mapping
  with search) — Master Prompt 2.
- Offline mutations: grocery quick-add/checklist writes made while offline are
  stored in IndexedDB (`sg-outbox`) with idempotency keys, retried with
  backoff on reconnect, and surfaced as pending/failed in the topbar.
- Auth bootstrap resilience: transient `/auth/me` failures (incl. requests
  aborted during navigation) are retried twice before giving up; tokens are
  only cleared on a definitive 401.
