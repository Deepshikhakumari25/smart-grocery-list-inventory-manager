# Smart Grocery List & Inventory Manager

AI-enabled household, hostel mess, tiffin service, and café inventory, expiry, grocery planning, recipe matching, price comparison, and receipt OCR platform.

## Architecture Overview

- `apps/api`: NestJS REST API (`TypeScript` strict mode, Prisma ORM, PostgreSQL, Redis/BullMQ, JWT refresh rotation, Swagger OpenAPI).
- `apps/ingest`: FastAPI microservice (`Python 3.14`, modular `OcrProvider` & `BarcodeProvider` interfaces, PDF/text receipt parsing, Open Food Facts lookup with resilient fallback).
- `apps/web`: Next.js 16 PWA frontend (React 19, TypeScript) — dashboard, inventory & FEFO lots, expiry alerts, grocery lists, smart suggestions/restock forecasts, recipes, price history & store comparison, receipt OCR review, barcode scan, notifications, household management, analytics, offline support via service worker, realtime household sync over SSE, and notification delivery workers (in-app + optional SMTP email / Web Push).
- `infra`: Docker Compose setup for PostgreSQL 16, Redis 7, FastAPI Ingest, and NestJS API.
- `docs`: Architecture guide and continuation audit.
- `screenshots/`, `portfolio/`: Playwright-captured app screenshots and LinkedIn/Instagram assets.

## Quickstart

1. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   *(Default local ports are set to `POSTGRES_PORT=5435`, `REDIS_PORT=6381`, `API_PORT=4100`, `INGEST_PORT=8100` to avoid collisions with existing local services.)*

2. Start PostgreSQL and Redis:
   ```bash
   npm run infra:up
   ```

3. Install Node dependencies & run Prisma migrations + seed:
   ```bash
   npm install
   npm run prisma:generate
   npm run prisma:migrate
   npm run prisma:seed
   ```

4. Install Python dependencies for FastAPI Ingest:
   ```bash
   cd apps/ingest
   pip install -r requirements.txt
   ```

5. Run services:
   ```bash
   npm run dev:api
   npm run dev:ingest
   npm run dev:web
   ```
   - Web PWA: `http://localhost:3100` (demo login: `alice@example.com` / `Password123!`)
   - Swagger UI: `http://localhost:4100/api/docs`
   - FastAPI Docs: `http://localhost:8100/docs`

6. Run tests:
   ```bash
   npm run test:api
   npm run test:api:e2e   # needs DB migrated + seeded
   npm run test:ingest
   cd apps/web && npx next build   # type-checks all web routes
   cd tests && node screenshots.mjs # Playwright screenshots (services must be running)
   ```
