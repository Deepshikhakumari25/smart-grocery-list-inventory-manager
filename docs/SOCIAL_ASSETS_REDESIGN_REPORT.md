# Social Assets — Redesign Report

Scope: `portfolio/instagram/` (7 slides) and `portfolio/linkedin/` (1 project card + 6 feature cards) only. No application source, backend, database, Docker or feature code was modified. Originals preserved in `portfolio/backup/{instagram,linkedin}/`.

Generator: `tests/social_assets.mjs` (Playwright/Chromium HTML composition → PNG). QC: `tests/check_assets.mjs` (canvas pixel analysis: dimensions, color counts, luminance variance per region).

## Problems identified (see `docs/SOCIAL_ASSETS_VISUAL_AUDIT.md`)

- **LinkedIn feature cards contained no screenshot at all** — the `<img>` failed to load inside `setContent` on a non-file origin; right ~55% of every card was a flat gradient (13 quantized colors, sd≈40).
- Instagram slides used six different accent colors, raw uncropped screenshots with `object-fit: cover` into plain boxes, borderline-small sub text, and no consistent header/footer identity.
- LinkedIn card set had inconsistent anatomy between the project card and feature cards.

## Design improvements

- **One design system** across all 14 assets: deep-navy gradient canvas, emerald brand accent, consistent header (logo mark + SMART GROCERY wordmark + slide counter) and footer (tech chips + repo URL) on every Instagram slide; consistent left-text/right-screenshot anatomy on LinkedIn cards.
- **Browser-chrome frames** around every desktop screenshot (traffic-light dots + `🔒 app.grocery.local/<route>` pill) — product shots instead of pasted bitmaps; `object-fit: cover` crops, never stretches. Mobile screenshot shown in a phone frame.
- **Larger type hierarchy**: 58px slide titles / 23px subs on IG; 27–33px titles on LI — readable at feed sizes.
- **Screenshots guaranteed to render**: generator navigates to a `file://` document before `setContent` and Chromium runs with `--allow-file-access-from-files`.

## Generated files & dimensions (all verified)

### Instagram — `portfolio/instagram/` — all 1080×1350

| File | Screenshot source |
|---|---|
| `slide-1.png` | `screenshots/desktop/03-dashboard.png` |
| `slide-2.png` | `screenshots/desktop/03-dashboard.png` |
| `slide-3.png` | `screenshots/desktop/05-inventory-lot-details.png` |
| `slide-4.png` | `screenshots/features/feature-restock-forecast.png` |
| `slide-5.png` | `screenshots/desktop/11-receipt-ocr.png` |
| `slide-6.png` | `screenshots/desktop/13-analytics.png` |
| `slide-7.png` | `screenshots/mobile/01-mobile-dashboard.png` (phone frame) |

### LinkedIn — `portfolio/linkedin/` — all 1200×627

| File | Screenshot source |
|---|---|
| `linkedin-project-1200x627.png` | `screenshots/desktop/03-dashboard.png` |
| `linkedin-dashboard-1200x627.png` | `screenshots/desktop/03-dashboard.png` |
| `linkedin-inventory-1200x627.png` | `screenshots/desktop/05-inventory-lot-details.png` |
| `linkedin-suggestions-1200x627.png` | `screenshots/features/feature-restock-forecast.png` |
| `linkedin-analytics-1200x627.png` | `screenshots/desktop/13-analytics.png` |
| `linkedin-ocr-1200x627.png` | `screenshots/desktop/11-receipt-ocr.png` |
| `linkedin-stores-1200x627.png` | `screenshots/desktop/16-store-and-aisle-management.png` |

## Verification results (programmatic)

- **Dimensions:** every file decodes to exactly the required canvas (1080×1350 IG ×7; 1200×627 LI ×7). ✓
- **Non-blank:** post-fix pixel analysis shows rich content everywhere — e.g. LinkedIn feature-card screenshot regions went from 13 colors/sd≈40 (flat) to 134–352 colors/sd≈250–330; Instagram slides 200–600 colors, sd 200–330. File sizes 128–323 KB. ✓
- **Screenshots present:** all embedded `<img>` regions now contain real UI content (verified per-region variance). The OCR card initially referenced a non-existent `feature-receipt-review.png`; corrected to `11-receipt-ocr.png` and re-verified. ✓
- **No distortion:** all screenshots use `object-fit: cover`/`contain` inside fixed frames — aspect ratio preserved by construction. ✓
- **Visual inspection:** performed via automated region/pixel analysis (this environment cannot render images to the reviewer); layouts use conservative fixed-canvas flex/grid geometry with padding, so text overflow is structurally unlikely. Recommend a human glance before posting.

## Notes

- `portfolio/backup/` holds the previous versions (14 files) untouched.
- `tests/check_assets.mjs` is kept as a reusable QC script for future asset regeneration.
- No claims of metrics/features were added — all copy describes implemented functionality only.
