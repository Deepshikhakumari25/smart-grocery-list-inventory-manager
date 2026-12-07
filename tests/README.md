# Cross-Application & End-to-End Tests

- **API unit** (`apps/api/src/**/*.spec.ts`): run `npm run test:api` (41 tests).
  Use `--maxWorkers=2` on memory-constrained machines.
- **API e2e** (`apps/api/test/*.e2e-spec.ts`): run `npm run test:api:e2e`.
  Requires PostgreSQL + Redis running (`npm run infra:up`), migrations applied
  and seed data present. Uses the dev database — keep specs read-only or
  create isolated fixtures.
- **Ingest** (`apps/ingest/app/tests/`): run `npm run test:ingest` (11 tests).
- **Web**: `cd apps/web && npx next build` type-checks every route.
- **Browser E2E**: `cd tests && node e2e.mjs` — 24 functional checks against the
  live stack (web :3100, api :4100): register, login, dashboard metrics,
  inventory create/edit, grocery list + checklist + receive, suggestions,
  recipes, store/aisle UI, notification prefs, all secondary pages, SSE live
  indicator, offline mutation queue → sync, manifest + service worker, offline
  page. Failure screenshots land in `tests/failures/`.
- **Screenshots/portfolio assets**: `cd tests && node screenshots.mjs`.
  Requires web (:3100), api (:4100) and ingest (:8100) running with seeded data.
  Captures spec-named desktop (1440×900, `01–16`), mobile (390×844, `01–05`),
  feature, GitHub social, LinkedIn (1200×627 project + 6 feature cards) and
  Instagram (7× 1080×1350) assets into `screenshots/` and `portfolio/`.
