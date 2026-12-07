# Cross-Application & End-to-End Tests

- **API unit** (`apps/api/src/**/*.spec.ts`): run `npm run test:api`.
- **API e2e** (`apps/api/test/*.e2e-spec.ts`): run `npm run test:api:e2e`.
  Requires PostgreSQL + Redis running (`npm run infra:up`), migrations applied
  and seed data present. Uses the dev database — keep specs read-only or
  create isolated fixtures.
- **Ingest** (`apps/ingest/app/tests/`): run `npm run test:ingest`.
- **Web**: `cd apps/web && npx next build` type-checks every route.
- **Browser E2E / screenshots**: `cd tests && npm install && node screenshots.mjs`.
  Requires web (:3100), api (:4100) and ingest (:8100) running with seeded data.
  Captures desktop (1440×900), mobile (390×844), feature, GitHub social,
  LinkedIn (1200×627) and Instagram (7× 1080×1350) assets into
  `screenshots/` and `portfolio/`.
