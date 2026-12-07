// Screenshot automation for Smart Grocery PWA.
// Captures genuine screenshots from the running app (web :3100, api :4100).
// Usage: node screenshots.mjs   (expects services already running)
//
// Output layout (Master Prompt 2 spec):
//   screenshots/desktop/   01..16 numbered desktop captures @1440x900
//   screenshots/mobile/    01..05 numbered mobile captures @390x844
//   screenshots/features/  functional-state captures
//   screenshots/github/    social-preview.png
//   portfolio/linkedin/    linkedin-project-1200x627.png + feature cards
//   portfolio/instagram/   slide-1..7.png @1080x1350

import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.WEB_URL || 'http://localhost:3100';
const EMAIL = 'alice@example.com';
const PASSWORD = 'Password123!';

const DIRS = {
  desktop: join(ROOT, 'screenshots', 'desktop'),
  mobile: join(ROOT, 'screenshots', 'mobile'),
  features: join(ROOT, 'screenshots', 'features'),
  github: join(ROOT, 'screenshots', 'github'),
  linkedin: join(ROOT, 'portfolio', 'linkedin'),
  instagram: join(ROOT, 'portfolio', 'instagram'),
};
for (const d of Object.values(DIRS)) mkdirSync(d, { recursive: true });

const shot = async (page, path, name, opts = {}) => {
  await page.waitForTimeout(opts.wait ?? 1200);
  await page.screenshot({ path: join(path, name), fullPage: !!opts.full });
  console.log('✓', name);
};

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button.btn');
  await page.waitForURL(`${BASE}/`, { timeout: 25000 });
  await page.waitForTimeout(2000);
}

const goto = async (page, path, ms = 2000) => {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(ms);
};

// Spec-ordered desktop pages (login/register captured separately, logged-out).
const DESKTOP_PAGES = [
  ['03-dashboard.png', '/'],
  ['04-inventory.png', '/inventory'],
  ['06-grocery-list.png', '/grocery'],
  ['07-restock-suggestions.png', '/suggestions'],
  ['08-expiry-alerts.png', '/expiry'],
  ['09-recipes.png', '/recipes'],
  ['10-barcode-scanner.png', '/scan'],
  ['11-receipt-ocr.png', '/receipts'],
  ['12-price-comparison.png', '/prices'],
  ['13-analytics.png', '/analytics'],
  ['14-household-management.png', '/household'],
  ['15-notifications.png', '/notifications'],
  ['16-store-and-aisle-management.png', '/stores'],
];

// Extra desktop captures (kept for portfolio flexibility)
const DESKTOP_EXTRA = [
  ['activity.png', '/activity'],
  ['settings.png', '/settings'],
  ['inventory-lowstock.png', '/inventory?filter=low'],
];

const MOBILE_PAGES = [
  ['01-mobile-dashboard.png', '/'],
  ['02-mobile-inventory.png', '/inventory'],
  ['03-mobile-grocery-list.png', '/grocery'],
  ['04-mobile-suggestions.png', '/suggestions'],
  ['05-mobile-notifications.png', '/notifications'],
];

const MOBILE_EXTRA = [
  ['mobile-scan.png', '/scan'],
];

async function main() {
  const browser = await chromium.launch();

  // ---------- Logged-out pages ----------
  const pub = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pubPage = await pub.newPage();
  await pubPage.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await shot(pubPage, DIRS.desktop, '01-login.png');
  await pubPage.goto(`${BASE}/register`, { waitUntil: 'domcontentloaded' });
  await shot(pubPage, DIRS.desktop, '02-register.png');
  await pub.close();

  // ---------- Desktop ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [console.error]', m.text().slice(0, 160)); });
  page.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 200)));

  await login(page);

  for (const [name, path] of DESKTOP_PAGES) {
    await goto(page, path);
    await shot(page, DIRS.desktop, name);
  }
  for (const [name, path] of DESKTOP_EXTRA) {
    await goto(page, path);
    await shot(page, DIRS.desktop, name);
  }

  // 05 — inventory lot details: open first item's detail modal
  await goto(page, '/inventory');
  const itemRow = page.locator('tbody tr').first();
  if (await itemRow.count()) {
    await itemRow.click();
    await page.waitForTimeout(1500);
    await shot(page, DIRS.desktop, '05-inventory-lot-details.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  } else {
    await shot(page, DIRS.desktop, '05-inventory-lot-details.png', { wait: 500 });
  }

  // Grocery list detail
  await goto(page, '/grocery');
  const firstList = page.locator('tbody tr.clickable').first();
  if (await firstList.count()) {
    await firstList.click();
    await page.waitForTimeout(1500);
    await shot(page, DIRS.desktop, '06-grocery-list-detail.png');
    await shot(page, DIRS.features, 'feature-grocery-checklist.png');
  }

  // Feature shots: modals & interactions
  await goto(page, '/inventory');
  const addBtn = page.locator('button:has-text("Add item")').first();
  if (await addBtn.count()) {
    await addBtn.click();
    await page.waitForTimeout(700);
    await shot(page, DIRS.features, 'feature-add-item-modal.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }

  await goto(page, '/receipts');
  const receiptRow = page.locator('tbody tr.clickable').first();
  if (await receiptRow.count()) {
    await receiptRow.click();
    await page.waitForTimeout(1500);
    await shot(page, DIRS.features, 'feature-receipt-review.png');
    await page.keyboard.press('Escape');
  } else {
    await shot(page, DIRS.features, 'feature-receipts-empty.png');
  }

  await goto(page, '/suggestions');
  const forecastTab = page.locator('.tabs button:has-text("forecast")');
  if (await forecastTab.count()) {
    await forecastTab.click();
    await page.waitForTimeout(1200);
    await shot(page, DIRS.features, 'feature-restock-forecast.png');
  }
  const recipesTab = page.locator('.tabs button:has-text("Recipe")');
  if (await recipesTab.count()) {
    await recipesTab.click();
    await page.waitForTimeout(1200);
    await shot(page, DIRS.features, 'feature-recipe-matches.png');
  }

  // Store & aisle mapping detail
  await goto(page, '/stores');
  const storeItem = page.locator('.check-item').first();
  if (await storeItem.count()) {
    await storeItem.click();
    await page.waitForTimeout(1500);
    await shot(page, DIRS.features, 'feature-store-aisle-mapping.png');
  }

  // Notification preferences modal
  await goto(page, '/notifications');
  const prefsBtn = page.locator('button:has-text("Preferences")');
  if (await prefsBtn.count()) {
    await prefsBtn.click();
    await page.waitForTimeout(800);
    await shot(page, DIRS.features, 'feature-notification-prefs.png');
    await page.keyboard.press('Escape');
  }

  // Offline mode indicator (context goes offline; app shows Offline badge)
  await ctx.setOffline(true);
  await page.waitForTimeout(1500);
  await shot(page, DIRS.features, 'feature-offline-mode.png');
  await ctx.setOffline(false);
  await page.waitForTimeout(1500);

  // ---------- Mobile ----------
  const mctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
  });
  const mp = await mctx.newPage();
  await login(mp);
  for (const [name, path] of MOBILE_PAGES) {
    await goto(mp, path, 1800);
    await shot(mp, DIRS.mobile, name);
  }
  for (const [name, path] of MOBILE_EXTRA) {
    await goto(mp, path, 1800);
    await shot(mp, DIRS.mobile, name);
  }
  await mctx.close();

  // ---------- GitHub social preview (uses real dashboard screenshot) ----------
  const dashPath = join(DIRS.desktop, '03-dashboard.png');
  const gh = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await gh.setContent(`
    <html><body style="margin:0">
      <div style="width:1200px;height:630px;display:flex;background:linear-gradient(120deg,#0f172a 0%,#14532d 60%,#16a34a 100%);font-family:Segoe UI,sans-serif;color:#fff;overflow:hidden">
        <div style="flex:1;padding:60px;display:flex;flex-direction:column;justify-content:center">
          <div style="font-size:26px;font-weight:700;margin-bottom:14px">🧺 Smart Grocery List & Inventory Manager</div>
          <div style="font-size:17px;line-height:1.6;color:#d1fae5;max-width:520px">
            Household inventory, FEFO expiry alerts, smart restock suggestions,
            recipe matching, price history, receipt OCR and aisle-based store
            planning — installable offline-first PWA with live household sync.
          </div>
          <div style="margin-top:26px;font-size:14px;color:#86efac">next.js pwa · nestjs · fastapi · prisma · postgres · redis/bullmq · sse · ocr</div>
        </div>
        <div style="width:560px;height:630px;overflow:hidden;position:relative">
          <img src="file:///${dashPath.replace(/\\\\/g, '/')}" style="position:absolute;top:-40px;right:-30px;width:640px;border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.15)"/>
        </div>
      </div>
    </body></html>`);
  await gh.waitForTimeout(800);
  await gh.screenshot({ path: join(DIRS.github, 'social-preview.png') });
  console.log('✓ social-preview.png');
  await gh.close();

  // ---------- LinkedIn 1200x627 project overview ----------
  const liCard = (inner) => `
    <html><body style="margin:0">
      <div style="width:1200px;height:627px;display:flex;background:#0f172a;font-family:Segoe UI,sans-serif;color:#fff;overflow:hidden">
        ${inner}
      </div>
    </body></html>`;

  const li = await browser.newPage({ viewport: { width: 1200, height: 627 } });
  await li.setContent(liCard(`
        <div style="flex:1.1;padding:56px;display:flex;flex-direction:column;justify-content:center">
          <div style="display:flex;align-items:center;gap:14px;margin-bottom:22px">
            <div style="width:52px;height:52px;border-radius:14px;background:linear-gradient(135deg,#16a34a,#22c55e);display:grid;place-items:center;font-size:28px">🧺</div>
            <div style="font-size:30px;font-weight:800">Smart Grocery</div>
          </div>
          <div style="font-size:34px;font-weight:800;line-height:1.2;margin-bottom:18px">Never guess what's in your pantry again.</div>
          <div style="font-size:16px;line-height:1.7;color:#94a3b8;max-width:560px">
            Full-stack household inventory manager: lot-level FEFO tracking, expiry
            alerts, statistical restock forecasts, recipe matching, multi-store
            price history, aisle-based store planning, receipt OCR and real-time
            sync — all inside an installable offline-first PWA.
          </div>
          <div style="margin-top:30px;display:flex;gap:10px;flex-wrap:wrap">
            ${['Next.js 16 PWA', 'NestJS 11', 'FastAPI', 'Prisma + PostgreSQL', 'Redis + BullMQ', 'SSE realtime', 'Receipt OCR', 'Playwright'].map((t) => `<span style="background:#1e293b;border:1px solid #334155;border-radius:999px;padding:7px 14px;font-size:13px">${t}</span>`).join('')}
          </div>
        </div>
        <div style="flex:1;height:627px;overflow:hidden;position:relative;background:linear-gradient(160deg,#14532d,#166534)">
          <img src="file:///${dashPath.replace(/\\\\/g, '/')}" style="position:absolute;top:30px;left:30px;width:660px;border-radius:16px;box-shadow:0 24px 70px rgba(0,0,0,.45)"/>
        </div>`));
  await li.waitForTimeout(800);
  await li.screenshot({ path: join(DIRS.linkedin, 'linkedin-project-1200x627.png') });
  console.log('✓ linkedin-project-1200x627.png');

  // Additional LinkedIn feature cards (1200x627 each)
  const liFeatures = [
    ['linkedin-dashboard-1200x627.png', '03-dashboard.png', '📊', 'Live household dashboard', 'Real metrics only: inventory value, low stock, expiry buckets, pending grocery items, waste ratio and recent activity — synced in real time over SSE.'],
    ['linkedin-inventory-1200x627.png', '04-inventory.png', '📦', 'Lot-level inventory with FEFO', 'Every stock lot carries quantity, cost, expiry and store. Usable vs expired stock is computed automatically so nothing silently spoils.'],
    ['linkedin-suggestions-1200x627.png', '07-restock-suggestions.png', '✨', 'Smart restock & expiry engine', 'Low-stock rules plus statistical run-out forecasts from real consumption history — recommendations clearly separated from facts.'],
    ['linkedin-analytics-1200x627.png', '13-analytics.png', '📈', 'Analytics without invented metrics', 'Consumption trends, expiry/waste analysis and restock patterns built strictly on recorded household data.'],
    ['linkedin-ocr-1200x627.png', '11-receipt-ocr.png', '🧾', 'Receipt OCR import pipeline', 'FastAPI ingest service extracts receipt line items, then a review-and-confirm flow turns them into inventory and price history.'],
    ['linkedin-stores-1200x627.png', '16-store-and-aisle-management.png', '🗺️', 'Aisle-based store planning', 'Model each store\'s physical layout and map products to aisles so shopping lists follow the store, not the pantry.'],
  ];
  for (const [out, img, icon, title, sub] of liFeatures) {
    const imgPath = join(DIRS.desktop, img);
    await li.setContent(liCard(`
        <div style="flex:1;padding:56px;display:flex;flex-direction:column;justify-content:center">
          <div style="font-size:64px;margin-bottom:18px">${icon}</div>
          <div style="font-size:32px;font-weight:800;line-height:1.2;margin-bottom:16px">${title}</div>
          <div style="font-size:16px;line-height:1.7;color:#94a3b8;max-width:540px">${sub}</div>
          <div style="margin-top:26px;font-size:13px;color:#16a34a;font-weight:700">Smart Grocery · Full-stack PWA</div>
        </div>
        <div style="flex:1.2;height:627px;overflow:hidden;position:relative;background:#0b1220">
          <img src="file:///${imgPath.replace(/\\\\/g, '/')}" style="position:absolute;top:20px;left:20px;width:700px;border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.5)"/>
        </div>`));
    await li.waitForTimeout(500);
    await li.screenshot({ path: join(DIRS.linkedin, out) });
    console.log('✓', out);
  }
  await li.close();

  // ---------- Instagram: 7 slides 1080x1350 ----------
  const slides = [
    {
      title: 'Smart Grocery List & Inventory Manager',
      sub: 'AI-enabled pantry & kitchen inventory platform — track stock, beat expiry, shop smarter.',
      img: '03-dashboard.png', accent: '#16a34a',
    },
    {
      title: '📦 Lot-level inventory with FEFO',
      sub: 'Every stock lot tracked with expiry, cost & store — usable vs expired stock computed automatically.',
      img: '04-inventory.png', accent: '#0ea5e9',
    },
    {
      title: '⏳ Expiry alerts that matter',
      sub: 'Buckets for expired / 1d / 3d / 7d with per-user notification rules and live alerts.',
      img: '08-expiry-alerts.png', accent: '#d97706',
    },
    {
      title: '✨ Smart restock suggestions',
      sub: 'Low-stock detection + statistical run-out forecasts from real consumption history.',
      img: '07-restock-suggestions.png', accent: '#8b5cf6',
    },
    {
      title: '🧾 Receipt OCR + barcode lookup',
      sub: 'FastAPI ingest extracts line items → review → confirm into inventory & price history.',
      img: '11-receipt-ocr.png', accent: '#dc2626',
    },
    {
      title: '📈 Analytics & business value',
      sub: 'Less food waste, full inventory visibility, smarter procurement — all from real household data.',
      img: '13-analytics.png', accent: '#f59e0b',
    },
    {
      title: '📱 Installable offline-first PWA',
      sub: 'Next.js 16 · NestJS 11 · FastAPI · PostgreSQL · Redis/BullMQ · SSE realtime — open source on GitHub.',
      img: '01-mobile-dashboard.png', accent: '#16a34a', dir: 'mobile', mobile: true,
    },
  ];

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    const imgPath = join(DIRS[s.dir ?? 'desktop'], s.img);
    const fileUrl = `file:///${imgPath.replace(/\\\\/g, '/')}`;
    const pg = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
    await pg.setContent(`
      <html><body style="margin:0">
        <div style="width:1080px;height:1350px;display:flex;flex-direction:column;background:linear-gradient(170deg,#0f172a,#1e293b);font-family:Segoe UI,sans-serif;color:#fff;overflow:hidden">
          <div style="padding:64px 64px 30px">
            <div style="font-size:15px;letter-spacing:.2em;color:${s.accent};font-weight:700;margin-bottom:18px">SMART GROCERY · ${String(i + 1).padStart(2, '0')}/07</div>
            <div style="font-size:52px;font-weight:800;line-height:1.15;margin-bottom:20px">${s.title}</div>
            <div style="font-size:22px;line-height:1.5;color:#cbd5e1;max-width:900px">${s.sub}</div>
          </div>
          <div style="flex:1;margin:0 48px 48px;border-radius:28px;overflow:hidden;box-shadow:0 40px 100px rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.12);position:relative">
            <img src="${fileUrl}" style="width:100%;height:100%;object-fit:${s.mobile ? 'contain' : 'cover'};object-position:top;background:#0f172a"/>
          </div>
        </div>
      </body></html>`);
    await pg.waitForTimeout(700);
    await pg.screenshot({ path: join(DIRS.instagram, `slide-${i + 1}.png`) });
    console.log(`✓ slide-${i + 1}.png`);
    await pg.close();
  }

  await ctx.close();
  await browser.close();
  console.log('Done.');
}

main().catch((e) => { console.error(e); process.exit(1); });
