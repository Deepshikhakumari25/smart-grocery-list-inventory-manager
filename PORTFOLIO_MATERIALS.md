# Portfolio Materials — Smart Grocery List & Inventory Manager

## Project summary

A production-style full-stack platform for household and small-food-business grocery procurement and inventory management. It unifies lot-level stock tracking, FEFO expiry alerts, statistical restock forecasting, recipe matching, multi-store price history, aisle-based store planning, receipt OCR import and barcode lookup — delivered through an installable, offline-capable PWA with real-time household synchronization.

- **Repository:** https://github.com/Deepshikhakumari25/smart-grocery-list-inventory-manager
- **Live demo (local):** web `:3100` · API `:4100` (Swagger `/api/docs`) · ingest `:8100` (`/docs`)

## Business problem

Households and small food operations lose money to invisible inventory, expiry waste and reactive shopping. This app makes stock, expiry, prices and consumption visible in one shared workspace so purchasing becomes planned instead of guessed.

## Target users

- Families and shared households
- Hostels, messes and tiffin services
- Small cafés / cloud kitchens managing dry-goods and fresh stock

## Industry relevance

Procurement management, food-waste reduction, inventory optimization, retail price intelligence, and smart-home/IoT-adjacent household tooling. Demonstrates full-stack product thinking: domain modeling (lots/FEFO), background job processing, OCR/ML-adjacent ingest, PWA/offline UX and realtime collaboration.

## Technology stack

Next.js 16 · React 19 · TypeScript · Tailwind CSS · PWA (service worker + IndexedDB) · NestJS 11 · Prisma · PostgreSQL 16 · Redis 7 · BullMQ · FastAPI · SSE · Jest · Pytest · Playwright · Docker Compose

## Main features

- Lot-level inventory with FEFO/FIFO consumption and explicit receive workflow
- Expiry buckets + low-stock + statistical restock forecasts
- Recipe matching against usable stock; push missing ingredients to lists
- Store/aisle modeling with item→aisle mapping
- Price history & comparison across stores
- Receipt OCR (FastAPI ingest) with review/confirm flow; barcode lookup
- Household members, roles, invitations; strict household isolation
- Notifications: in-app feed, preferences, BullMQ workers; optional SMTP email & Web Push (env-gated)
- Analytics & activity audit trail
- SSE realtime sync + offline mutation queue (idempotent, syncs on reconnect)

## Technical highlights

- **Modular monorepo**: 3 deployables (Next.js PWA, NestJS API ~20 modules, FastAPI ingest) + Docker Compose.
- **Realtime done right**: SSE with per-connection JWT + household-membership auth, resync-on-connect so REST stays the source of truth, auto-reconnect with backoff, polling fallback, no duplicate listeners.
- **Background jobs**: BullMQ workers for notification evaluation/delivery with idempotency keys, retry/backoff, audit table and graceful degradation when Redis is down.
- **Offline-first PWA**: service worker (network-first navigations, cache-first assets, API GET cache fallback), IndexedDB outbox with idempotency keys for offline grocery mutations.
- **Fixed real bugs during hardening**: service worker was caching.put()-ing the infinite SSE stream → destabilized the worker and aborted unrelated API fetches (fixed by excluding `/realtime/`); bootstrap cleared the session on any transient error (now retries and only drops on 401); JWT leaked into HTTP logs via `?token=` (now redacted); `maxStockQty: null` crashed item creation (fixed).

## Testing evidence

| Suite | Command | Result |
|---|---|---|
| API unit (Jest) | `npm run test:api` | 41/41 pass |
| API e2e (Supertest) | `npm run test:api:e2e` | 6/6 pass (incl. SSE auth, household isolation, live event) |
| Ingest (Pytest) | `npm run test:ingest` | 11/11 pass |
| Web type-check/build | `npx next build` | pass |
| Browser E2E (Playwright) | `cd tests && node e2e.mjs` | 24/24 checks pass |
| Docker stack | `docker compose --profile app up -d` | all 5 services healthy |

## Screenshot & asset directories

- `screenshots/desktop/` — 01–16 numbered captures @1440×900
- `screenshots/mobile/` — 01–05 numbered captures @390×844
- `screenshots/features/` — functional states (modals, checklist, receipt review, forecast, recipe matches, aisle mapping, prefs, offline)
- `screenshots/github/social-preview.png` — repo social card
- `portfolio/linkedin/` — `linkedin-project-1200x627.png` + 6 feature cards @1200×627
- `portfolio/instagram/` — `slide-1.png` … `slide-7.png` @1080×1350

## LinkedIn assets

`portfolio/linkedin/linkedin-project-1200x627.png` (project overview) plus `linkedin-dashboard`, `linkedin-inventory`, `linkedin-suggestions`, `linkedin-analytics`, `linkedin-ocr`, `linkedin-stores` — all 1200×627, real screenshots embedded.

## Instagram assets

Seven-slide carousel `portfolio/instagram/slide-1..7.png` (1080×1350): intro → dashboard → inventory/FEFO → expiry & restock → OCR/barcode → analytics/value → tech stack + repo name.

## Future scope

- Redis pub/sub fan-out for multi-instance realtime
- Deeper OCR→price-history automation
- Web Push delivery once VAPID keys are provisioned
- Expanded Playwright coverage (receipt confirm, invites)

## Talking points for interviews

- "Why SSE over WebSocket?" — no extra deps, auto-reconnect, fits JWT/HTTP, REST stays source of truth.
- "How do you prevent duplicate notifications?" — idempotency keys + delivery audit table.
- "How does offline work?" — IndexedDB outbox, queued mutations with idempotency, status indicator, sync on reconnect.
- "How is household data isolated?" — guards on every endpoint + membership re-check on every SSE connection.
