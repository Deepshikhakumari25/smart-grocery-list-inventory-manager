# Social Assets — Visual Audit (pre-redesign)

Method: programmatic pixel analysis (`tests/check_assets.mjs`, canvas sampling at 4px stride, 4-bit color quantization) + source review of `tests/screenshots.mjs` generation code. Backups of all originals saved to `portfolio/backup/`.

## Instagram slides (`portfolio/instagram/slide-1..7.png`, 1080×1350)

Dimensions are correct (all exactly 1080×1350, ~133–146 KB). Problems found:

1. **Inconsistent accent colors per slide** (`#16a34a`, `#0ea5e9`, `#d97706`, `#8b5cf6`, `#dc2626`, `#f59e0b`) — no single brand identity; carousel looks like six unrelated designs.
2. **Screenshot treatment is crude** — raw `<img>` with `object-fit: cover` + `object-position: top` into a plain rounded box. App UI is cropped arbitrarily at the bottom; no device/browser chrome, so screenshots look like pasted bitmaps rather than product shots.
3. **Text hierarchy is flat** — 52px title, 22px sub, 15px kicker; sub-text is borderline small for mobile viewing at typical Instagram feed sizes.
4. **No footer/branding continuity** — no repo link, no consistent footer element; slide 7 carries the only stack mention.
5. **Layout is top-heavy text + bottom image** with a large empty gradient gap; spacing rhythm inconsistent between slides.

## LinkedIn assets (`portfolio/linkedin/`, 1200×627)

1. **CRITICAL — feature cards have no screenshot.** All six `linkedin-*-1200x627.png` cards measure only ~19–24 KB; pixel analysis shows the right ~55% of canvas has **13 quantized colors / sd≈40 — a flat gradient**. The `<img>` failed to render (file:// image inside `setContent` on a non-file origin is blocked). Cards are text-on-gradient only — they do not show the product at all.
2. `linkedin-project-1200x627.png` (126 KB) is the only card where the screenshot region has real content, but the screenshot is placed raw (no frame), slightly overlapping edges, and the layout is dense.
3. **Inconsistent card anatomy** — feature cards use a different structure (big emoji + title + sub) vs the project card (logo + chips + image), so the set doesn't read as one system.
4. Text sizes are small for LinkedI's feed cropping (title 32px on 1200px canvas ≈ 3% — readable but tight; descriptions ~16px).

## Screenshot sources

All sources are genuine captures under `screenshots/desktop|mobile|features/` — no fabricated UI was found. The defect is presentation, not source imagery.

## Redesign requirements applied

- Single design system: deep-navy gradient canvas, emerald brand accent, consistent header (logo mark + wordmark + slide counter) and footer (tech chips + repo URL) on every asset.
- Screenshots presented inside a styled **browser/device frame** (title bar + URL pill) with `object-fit: cover` cropping — never stretched.
- Larger, hierarchically clearer type; mobile-readable sizes.
- LinkedIn feature cards rebuilt so the screenshot actually renders (verified via pixel check after generation).
