// Social asset generator v2 — Instagram carousel + LinkedIn cards.
// Renders HTML compositions in headless Chromium and screenshots them.
// file:// images require navigating to a file:// page first (setContent on
// about:blank blocks file images) — see gotoFileOrigin().
// Usage: node social_assets.mjs

import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));
const SHOTS = join(ROOT, 'screenshots');
const OUT_IG = join(ROOT, 'portfolio', 'instagram');
const OUT_LI = join(ROOT, 'portfolio', 'linkedin');
for (const d of [OUT_IG, OUT_LI]) mkdirSync(d, { recursive: true });

const f = (p) => 'file:///' + p.replace(/\\/g, '/');
const img = (rel, dir = 'desktop') => f(join(SHOTS, dir, rel));

// ---------- shared design tokens ----------
const BRAND = {
  bg: 'linear-gradient(165deg,#0B1220 0%,#101B31 55%,#0E1B2E 100%)',
  accent: '#34D399',
  accentDim: '#10B981',
  ink: '#F1F5F9',
  sub: '#94A3B8',
  line: 'rgba(255,255,255,.10)',
  card: 'rgba(255,255,255,.045)',
};

const LOGO = `<span style="display:inline-grid;place-items:center;width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,#10B981,#34D399);font-size:19px;box-shadow:0 4px 14px rgba(52,211,153,.35)">🧺</span>`;
const REPO = 'github.com/Deepshikhakumari25/smart-grocery-list-inventory-manager';

// Browser-chrome frame around a screenshot — never stretches (object-fit:cover).
const frame = (src, route, h = 470, radius = 14) => `
  <div style="width:100%;border-radius:${radius}px;overflow:hidden;background:#0A0F1C;border:1px solid ${BRAND.line};box-shadow:0 30px 80px rgba(0,0,0,.55)">
    <div style="display:flex;align-items:center;gap:8px;padding:10px 14px;background:#111A2E;border-bottom:1px solid ${BRAND.line}">
      <span style="display:flex;gap:6px"><i style="width:10px;height:10px;border-radius:50%;background:#FF5F57;display:block"></i><i style="width:10px;height:10px;border-radius:50%;background:#FEBC2E;display:block"></i><i style="width:10px;height:10px;border-radius:50%;background:#28C840;display:block"></i></span>
      <span style="margin-left:10px;flex:1;max-width:340px;background:#0B1220;border:1px solid ${BRAND.line};border-radius:999px;padding:5px 14px;font-size:12px;color:#7C8AA5;font-family:ui-monospace,monospace">🔒 app.grocery.local${route}</span>
    </div>
    <div style="height:${h}px;overflow:hidden;background:#0B1220">
      <img src="${src}" style="width:100%;height:100%;object-fit:cover;object-position:top center;display:block"/>
    </div>
  </div>`;

// Phone frame for mobile screenshots (object-fit:contain — no crop).
const phoneFrame = (src, h = 560) => `
  <div style="display:flex;justify-content:center">
    <div style="width:270px;border-radius:36px;padding:12px;background:#0A0F1C;border:1px solid ${BRAND.line};box-shadow:0 30px 80px rgba(0,0,0,.55)">
      <div style="border-radius:26px;overflow:hidden;background:#0B1220;height:${h}px">
        <img src="${src}" style="width:100%;height:100%;object-fit:cover;object-position:top center;display:block"/>
      </div>
    </div>
  </div>`;

// ---------- Instagram ----------
const IG_SLIDES = [
  {
    n: 1,
    kicker: 'FULL-STACK PRODUCT · OPEN SOURCE',
    title: 'Smart Grocery List &<br/>Inventory Manager',
    sub: 'One shared workspace for stock, expiry, shopping and spending — lot-level tracking, smart restock forecasts and receipt OCR inside an installable offline-first PWA.',
    body: frame(img('03-dashboard.png'), '', 560),
    chips: ['Next.js 16', 'NestJS 11', 'FastAPI', 'PostgreSQL', 'Redis · BullMQ', 'PWA + SSE'],
  },
  {
    n: 2,
    kicker: 'LIVE DASHBOARD',
    title: 'Every number on this dashboard<br/>comes from real data',
    sub: 'Inventory items, low stock, expiry buckets, pending grocery items, expired lots, waste ratio and 30-day spend — synced live over SSE, never fabricated.',
    body: frame(img('03-dashboard.png'), '', 560),
    chips: ['SSE realtime sync', 'Offline-first PWA', 'Household isolation'],
  },
  {
    n: 3,
    kicker: 'INVENTORY & EXPIRY',
    title: 'Lot-level stock with FEFO<br/>expiry management',
    sub: 'Every lot tracks quantity, cost, expiry and store. Usable vs expired stock is computed automatically so nothing silently spoils.',
    body: frame(img('05-inventory-lot-details.png'), '/inventory', 560),
    chips: ['FEFO / FIFO', 'Expiry buckets 1d·3d·7d', 'Stock receiving'],
  },
  {
    n: 4,
    kicker: 'SMART SUGGESTIONS',
    title: 'Restock forecasts from<br/>real consumption history',
    sub: 'Low-stock rules plus statistical run-out predictions — clearly labelled as predictions, never mixed with facts.',
    body: frame(img('feature-restock-forecast.png', 'features'), '/suggestions', 560),
    chips: ['Low-stock engine', 'Run-out forecasts', 'Recipe matches'],
  },
  {
    n: 5,
    kicker: 'OCR & BARCODE',
    title: 'Receipts become inventory.<br/>Barcodes become products.',
    sub: 'A FastAPI ingest service extracts receipt line items for review-and-confirm; barcode lookup resolves products via Open Food Facts.',
    body: frame(img('11-receipt-ocr.png'), '/receipts', 430),
    chips: ['Receipt OCR review', 'Confirm → inventory', 'Barcode lookup'],
  },
  {
    n: 6,
    kicker: 'ANALYTICS & VALUE',
    title: 'Less waste. Better visibility.<br/>Smarter procurement.',
    sub: 'Consumption trends, expiry/waste analysis and restock patterns — built strictly on recorded household data.',
    body: frame(img('13-analytics.png'), '/analytics', 560),
    chips: ['Waste ratio tracking', 'Spend awareness', 'Activity audit trail'],
  },
  {
    n: 7,
    kicker: 'TECHNOLOGY',
    title: 'Modern stack, end to end',
    sub: 'A modular monorepo: installable PWA, NestJS API with BullMQ workers, FastAPI OCR ingest — orchestrated with Docker.',
    body: phoneFrame(img('01-mobile-dashboard.png', 'mobile'), 540),
    chips: ['Next.js · React · TS', 'NestJS · Prisma · PG', 'Redis · BullMQ', 'FastAPI · Docker', 'Jest · Pytest · Playwright'],
  },
];

function igHTML(s) {
  return `
  <div style="width:1080px;height:1350px;display:flex;flex-direction:column;background:${BRAND.bg};font-family:'Segoe UI',system-ui,sans-serif;color:${BRAND.ink};overflow:hidden;padding:56px 64px 44px;box-sizing:border-box">
    <div style="display:flex;align-items:center;justify-content:space-between">
      <div style="display:flex;align-items:center;gap:12px;font-weight:800;font-size:22px;letter-spacing:.14em">${LOGO}<span>SMART GROCERY</span></div>
      <div style="font-size:14px;letter-spacing:.18em;color:${BRAND.accent};font-weight:700;background:rgba(52,211,153,.10);border:1px solid rgba(52,211,153,.25);border-radius:999px;padding:8px 18px">${String(s.n).padStart(2, '0')} / 07</div>
    </div>
    <div style="margin-top:34px">
      <div style="font-size:15px;letter-spacing:.24em;color:${BRAND.accent};font-weight:700;margin-bottom:16px">${s.kicker}</div>
      <div style="font-size:58px;font-weight:800;line-height:1.08;letter-spacing:-.5px;margin-bottom:16px">${s.title}</div>
      <div style="font-size:23px;line-height:1.5;color:${BRAND.sub};max-width:920px">${s.sub}</div>
    </div>
    <div style="flex:1;margin-top:30px;min-height:0;display:flex;align-items:center">${s.body}</div>
    <div style="margin-top:26px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
      ${s.chips.map((c) => `<span style="background:${BRAND.card};border:1px solid ${BRAND.line};border-radius:999px;padding:9px 18px;font-size:17px;color:#CBD5E1">${c}</span>`).join('')}
      <span style="margin-left:auto;font-size:13px;color:#5B6B85;font-family:ui-monospace,monospace">${REPO}</span>
    </div>
  </div>`;
}

// ---------- LinkedIn ----------
function liProjectHTML() {
  return `
  <div style="width:1200px;height:627px;display:flex;background:${BRAND.bg};font-family:'Segoe UI',system-ui,sans-serif;color:${BRAND.ink};overflow:hidden">
    <div style="flex:1.05;padding:48px 20px 48px 52px;display:flex;flex-direction:column;justify-content:center">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px">
        <span style="display:inline-grid;place-items:center;width:46px;height:46px;border-radius:13px;background:linear-gradient(135deg,#10B981,#34D399);font-size:25px;box-shadow:0 6px 18px rgba(52,211,153,.35)">🧺</span>
        <span style="font-size:26px;font-weight:800;letter-spacing:.02em">Smart Grocery</span>
      </div>
      <div style="font-size:33px;font-weight:800;line-height:1.16;letter-spacing:-.4px;margin-bottom:16px">Never guess what's in your pantry again.</div>
      <div style="font-size:15.5px;line-height:1.65;color:${BRAND.sub};max-width:520px">
        Lot-level inventory with FEFO expiry tracking, statistical restock forecasts, recipe matching, multi-store price history, aisle-based store planning and receipt OCR — inside an installable offline-first PWA with live household sync.
      </div>
      <div style="margin-top:24px;display:flex;gap:8px;flex-wrap:wrap">
        ${['Next.js 16 PWA', 'NestJS 11', 'FastAPI', 'Prisma + PostgreSQL', 'Redis + BullMQ', 'SSE realtime', 'Receipt OCR', 'Jest · Pytest · Playwright'].map((t) => `<span style="background:rgba(255,255,255,.05);border:1px solid ${BRAND.line};border-radius:999px;padding:6px 13px;font-size:12.5px;color:#CBD5E1">${t}</span>`).join('')}
      </div>
      <div style="margin-top:22px;font-size:12.5px;color:#5B6B85;font-family:ui-monospace,monospace">${REPO}</div>
    </div>
    <div style="flex:1;padding:34px 44px 34px 0;display:flex;align-items:center">
      ${frame(img('03-dashboard.png'), '', 520, 16)}
    </div>
  </div>`;
}

const LI_FEATURES = [
  ['linkedin-dashboard-1200x627.png', '📊', 'Live household dashboard', 'Real metrics only — inventory, low stock, expiry buckets, pending items, waste ratio and spend, synced over SSE.', '03-dashboard.png', ''],
  ['linkedin-inventory-1200x627.png', '📦', 'Lot-level inventory · FEFO', 'Every stock lot carries quantity, cost, expiry and store; usable vs expired stock is computed automatically.', '05-inventory-lot-details.png', '/inventory'],
  ['linkedin-suggestions-1200x627.png', '✨', 'Smart restock & expiry engine', 'Low-stock rules plus statistical run-out forecasts from real consumption history.', 'feature-restock-forecast.png', '/suggestions', 'features'],
  ['linkedin-analytics-1200x627.png', '📈', 'Analytics without invented metrics', 'Consumption trends, expiry/waste analysis and restock patterns from recorded household data.', '13-analytics.png', '/analytics'],
  ['linkedin-ocr-1200x627.png', '🧾', 'Receipt OCR import pipeline', 'FastAPI ingest extracts line items; a review-and-confirm flow turns them into inventory and price history.', '11-receipt-ocr.png', '/receipts'],
  ['linkedin-stores-1200x627.png', '🗺️', 'Aisle-based store planning', 'Model each store\'s physical layout and map products to aisles for aisle-ordered shopping.', '16-store-and-aisle-management.png', '/stores'],
];

function liFeatureHTML([, icon, title, desc, shot, route, dir = 'desktop']) {
  const src = shot.endsWith('.png') && dir === 'features' ? img(shot, 'features') : img(shot);
  return `
  <div style="width:1200px;height:627px;display:flex;background:${BRAND.bg};font-family:'Segoe UI',system-ui,sans-serif;color:${BRAND.ink};overflow:hidden">
    <div style="flex:0 0 470px;padding:44px 28px 44px 48px;display:flex;flex-direction:column;justify-content:center">
      <div style="font-size:46px;margin-bottom:16px">${icon}</div>
      <div style="font-size:27px;font-weight:800;line-height:1.18;letter-spacing:-.3px;margin-bottom:14px">${title}</div>
      <div style="font-size:15px;line-height:1.6;color:${BRAND.sub};margin-bottom:20px">${desc}</div>
      <div style="font-size:11.5px;color:${BRAND.accent};font-weight:700;letter-spacing:.12em">SMART GROCERY · FULL-STACK PWA</div>
    </div>
    <div style="flex:1;padding:30px 44px 30px 8px;display:flex;align-items:center">
      ${frame(src, route, 500, 14)}
    </div>
  </div>`;
}

// ---------- render ----------
async function gotoFileOrigin(page) {
  // file:// images only load when the page itself is a file:// document.
  await page.goto(f(join(ROOT, 'README.md')), { waitUntil: 'domcontentloaded' });
}

async function render(page, html, w, h, out) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<!doctype html><html><body style="margin:0">${html}</body></html>`);
  await page.waitForTimeout(900); // let images decode
  await page.screenshot({ path: out });
  console.log('✓', out.split(/[\\/]/).pop());
}

const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 627 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await gotoFileOrigin(page);

for (const s of IG_SLIDES) {
  await page.setViewportSize({ width: 1080, height: 1350 });
  await page.setContent(`<!doctype html><html><body style="margin:0">${igHTML(s)}</body></html>`);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(OUT_IG, `slide-${s.n}.png`) });
  console.log(`✓ slide-${s.n}.png`);
}

await page.setViewportSize({ width: 1200, height: 627 });
await page.setContent(`<!doctype html><html><body style="margin:0">${liProjectHTML()}</body></html>`);
await page.waitForTimeout(900);
await page.screenshot({ path: join(OUT_LI, 'linkedin-project-1200x627.png') });
console.log('✓ linkedin-project-1200x627.png');

for (const feat of LI_FEATURES) {
  await page.setContent(`<!doctype html><html><body style="margin:0">${liFeatureHTML(feat)}</body></html>`);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(OUT_LI, feat[0]) });
  console.log(`✓ ${feat[0]}`);
}

await browser.close();
console.log('Done.');
