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
BullMQ `smart-grocery-notifications` queue), `analytics`, `activity`,
`households`, `users`, `auth`, `health`.

## Frontend structure (`apps/web/src`)

- `lib/api.ts` — fetch client, token storage, refresh rotation, household header.
- `lib/auth.tsx` — AuthProvider (user, households, login/register/logout/switch).
- `lib/types.ts` — API DTO types; `lib/toast.tsx` — toast notifications.
- `components/AppShell.tsx` — sidebar nav + topbar + unread badge polling.
- `components/ui.tsx` — Card/Modal/Field/Badge/EmptyState/table helpers.
- `app/` — routes: `/` dashboard, `/inventory`, `/expiry`, `/grocery`(+`/[id]`),
  `/suggestions`, `/recipes`, `/prices`, `/receipts`, `/scan`,
  `/notifications`, `/household`, `/analytics`, `/activity`, `/settings`,
  `/login`, `/register`, `/offline`.
- `public/sw.js` — service worker: network-first navigations & API GETs with
  cache fallback, cache-first static assets, `/offline` fallback page.
  Registered by `components/ServiceWorkerRegister.tsx`.

## Testing

- API unit: `npm run test:api` (jest, `apps/api/src/**/*.spec.ts`)
- API e2e: `npm run test:api:e2e` (`apps/api/test/*.e2e-spec.ts`, needs DB+seed)
- Ingest: `npm run test:ingest` (pytest, `apps/ingest/app/tests`)
- Web: `next build` type-checks all routes; E2E/screenshot automation in
  `tests/screenshots.mjs` (Playwright, real browser against running services)

## Known gaps / future work

- No WebSocket/SSE realtime channel — clients poll (notifications badge 60s).
  Consider NestJS WS gateway or SSE for household sync.
- Notification delivery is in-app only; BullMQ queue ready for email/push worker.
- PaddleOCR provider optional; default `lightweight` handles text receipts.
- Store aisles UI is API-complete but not surfaced in the web UI yet.
