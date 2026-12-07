# Smart Grocery List & Inventory Manager

A full-stack, household-scale **grocery procurement & inventory platform**: lot-level stock tracking with FEFO expiry management, smart restock suggestions driven by real consumption history, recipe matching, multi-store price comparison, aisle-based store planning, receipt OCR import, and an installable offline-first PWA with real-time household sync.

Built as a modular monorepo for households, hostels, messes, tiffin services and small cafés.

## Business problem

Households and small food businesses routinely lose money and food to three problems:

1. **Invisible inventory** — nobody knows exactly what is in stock, where it is, or what it cost.
2. **Expiry waste** — items spoil because nobody is warned early enough (FEFO is manual or nonexistent).
3. **Reactive shopping** — lists are written from memory; purchasing duplicates stock and misses gaps.

## Proposed solution

One shared household workspace where every stock movement, purchase and consumption is recorded once, then used to:

- track inventory at **lot level** (quantity, cost, expiry, store, aisle),
- raise **expiry and low-stock alerts** before stock is lost,
- generate **statistical restock forecasts** from real consumption history,
- match **recipes** against what is actually usable right now,
- compare **prices across stores** and map products to physical **store aisles**,
- import purchases via **receipt OCR** and **barcode lookup**,
- keep the household in sync **in real time** (SSE) and keep working **offline** (PWA + queued mutations).

## Key features

- **Dashboard** — live metrics: inventory items, low stock, expiry buckets, pending grocery items, expired lots, waste ratio, 30-day spend, recent activity & notifications. All figures come from real API data.
- **Inventory** — items, lots, FEFO/FIFO consumption, stock receiving, search/filter/sort, archive.
- **Expiry alerts** — expired / ≤1d / ≤3d / ≤7d buckets with per-user notification rules.
- **Grocery lists** — shared lists, checklist, quick-add, explicit *receive-into-inventory* workflow (checking an item never silently stocks it).
- **Smart suggestions** — low-stock rules + statistical run-out forecasts; predictions are clearly labelled as such.
- **Recipes** — ingredient availability, missing-ingredient detection, push-to-grocery-list.
- **Prices** — per-store price history and comparison.
- **Stores & aisles** — model each store's physical layout; map items to aisles for aisle-ordered shopping.
- **Receipts** — upload → FastAPI OCR → review/confirm → inventory + price history.
- **Barcode** — scan/lookup with Open Food Facts fallback.
- **Notifications** — in-app feed, per-user preferences, BullMQ workers for scheduled evaluation and delivery (in-app always; SMTP email and Web Push available when configured).
- **Household** — members, roles, invitations, shared visibility with strict isolation.
- **Analytics & activity** — consumption trends, waste analysis, household audit trail.
- **Realtime** — SSE household sync (`/api/v1/realtime/stream`) with auto-reconnect, resync-on-connect and a polling fallback.
- **PWA** — installable manifest + service worker, offline page, IndexedDB mutation outbox with idempotency keys, online/offline indicator.

## Screenshots

Captured from the running app by `tests/screenshots.mjs` (Playwright, seeded demo data — no fabricated UI):

| Desktop (1440×900) | Mobile (390×844) |
|---|---|
| `screenshots/desktop/01-login.png` … `16-store-and-aisle-management.png` | `screenshots/mobile/01-mobile-dashboard.png` … `05-mobile-notifications.png` |

Functional states: `screenshots/features/` (add-item modal, grocery checklist, receipt review, restock forecast, recipe matches, store-aisle mapping, notification prefs, offline mode).

Portfolio assets: `portfolio/linkedin/` (project card + 6 feature cards, 1200×627) and `portfolio/instagram/` (`slide-1..7.png`, 1080×1350). GitHub social preview: `screenshots/github/social-preview.png`.

## Technology stack

| Layer | Tech |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, PWA (manifest + service worker + IndexedDB outbox) |
| API | NestJS 11, TypeScript strict, Prisma ORM, JWT access/refresh rotation, class-validator DTOs, Swagger |
| Ingest | FastAPI (Python 3.14), pluggable OCR providers (lightweight default, optional PaddleOCR), receipt parser, Open Food Facts barcode lookup |
| Data | PostgreSQL 16, Redis 7, BullMQ queues/workers |
| Realtime | Server-Sent Events with household-scoped auth |
| Infra | Docker Compose (postgres, redis, api, ingest, web), multi-stage Dockerfiles |
| Testing | Jest (unit + e2e/Supertest), Pytest, Playwright, Playwright screenshot automation |

## Architecture

```
Browser (Next.js PWA :3100)
   │  REST /api/v1/*  +  SSE /api/v1/realtime/stream
   ▼
NestJS API (:4100) ── Prisma ──▶ PostgreSQL (:5435)
   │                                ▲
   ├── BullMQ workers (Redis :6381) ─┘  notification evaluate/deliver, scheduled jobs
   └── HTTP ──▶ FastAPI ingest (:8100)  OCR + barcode providers
```

- **REST is the source of truth**; SSE only signals *that* something changed — clients refetch.
- Household isolation is enforced by guards on every domain endpoint and re-validated on every SSE connection; users only receive events for households they belong to.
- Notification delivery is idempotent (`notificationId:userId:channel` keys) with audit rows in `notification_deliveries`.

See `docs/ARCHITECTURE.md` for module details and `docs/PROJECT_CONTINUATION_AUDIT.md` / `docs/MASTER_PROMPT_1_COMPLETION_REPORT.md` / `docs/MASTER_PROMPT_2_COMPLETION_REPORT.md` for phase reports.

## Modules

`auth` · `users` · `households` · `inventory` (items/lots/FEFO/consumption) · `grocery-lists` · `suggestions` (low-stock, expiry, forecasts, recipes) · `recipes` · `prices` · `stores` (stores/aisles/item-mapping) · `receipts` · `barcodes` · `notifications` (+ BullMQ workers, email/push adapters) · `analytics` · `activity` · `realtime` (SSE) · `health` · `queue`

## Installation

### Prerequisites

- Node.js 20+, npm
- Python 3.12+ (for the ingest service)
- Docker Desktop (for PostgreSQL/Redis and the full stack)

### Option A — full Docker stack (recommended)

```bash
cp .env.example .env
docker compose --env-file .env --profile app up -d --build
```

Services: Postgres (`:5435`), Redis (`:6381`), API (`:4100`, Swagger at `/api/docs`), Ingest (`:8100`, docs at `/docs`), Web PWA (`:3100`).

### Option B — local development

```bash
cp .env.example .env
npm install
npm run prisma:generate && npm run prisma:migrate && npm run prisma:seed
npm run infra:up                                   # postgres + redis only
docker compose --env-file .env --profile app up -d ingest   # or run ingest natively
npm run dev:api & npm run dev:web                  # api :4100, web :3100
cd apps/ingest && pip install -r requirements.txt && uvicorn app.main:app --port 8100
```

Demo login: `alice@example.com` / `Password123!`

## Environment setup

See `.env.example`. Highlights:

- `DATABASE_URL`, `REDIS_URL` — wired automatically in Compose.
- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` — **must** be changed for any non-local deployment.
- `SMTP_*` — optional; when unset, email delivery is disabled and the reason is recorded (never faked).
- `VAPID_*` — optional; required only for Web Push delivery.
- `OCR_PROVIDER` — `lightweight` (default, no models) or `paddle` (optional, heavyweight).

## Tests

```bash
npm run test:api          # Jest unit — 41 tests
npm run test:api:e2e      # Supertest e2e — 6 tests (needs DB+Redis)
npm run test:ingest       # Pytest — 11 tests
cd apps/web && npx next build   # type-checks all routes
cd tests && node e2e.mjs       # Playwright functional E2E — 24 checks
cd tests && node screenshots.mjs # captures all screenshot/portfolio assets
```

## PWA, offline & realtime

- `manifest.webmanifest` + generated PNG icons (192/512, maskable) → installable.
- `public/sw.js` — navigations network-first → `/offline`; `/_next/static` cache-first; API GETs network-first with cache fallback; **never caches tokens or mutations**; SSE stream excluded from interception.
- `lib/offline.ts` — IndexedDB outbox: offline grocery-list mutations are queued with idempotency keys and flushed on reconnect; the topbar shows Offline / pending / failed counts.
- `lib/realtime.ts` — singleton SSE connection per household, auto-reconnect, `realtime.resync` on connect, silent refetches (no full reloads), slow polling fallback.

## Security considerations

- JWT access/refresh rotation; refresh tokens stored hashed server-side.
- Household-scoped authorization on every endpoint; SSE connections re-validate membership.
- No secrets in the repo (`.env` is git-ignored); `.env.example` contains placeholders only.
- HTTP logs redact `token`/`key`/`code` query params (SSE auth).
- Push/email adapters are env-gated and never claim delivery without provider confirmation.
- Screenshots use seeded demo data only — no personal information.

## Known limitations

- SSE realtime is in-process: a multi-instance API deployment would need a Redis pub/sub fan-out (single instance is fine for the Compose stack).
- Email/push delivery requires real `SMTP_*`/`VAPID_*` credentials — disabled by default.
- OCR accuracy depends on the provider; `lightweight` handles clean digital receipts, `paddle` improves scanned ones at the cost of a heavy model.
- Offline support covers queued grocery-list mutations and cached reads; complex offline edits are out of scope.

## Future improvements

- Redis-backed realtime fan-out for horizontal scaling.
- Receipt line-item → price-history auto-matching improvements.
- Push notification delivery once VAPID keys are provisioned.
- More Playwright coverage (receipt confirm flow, household invites).

## Repository

`github.com/Deepshikhakumari25/smart-grocery-list-inventory-manager` — see `PORTFOLIO_MATERIALS.md` for the portfolio summary.
