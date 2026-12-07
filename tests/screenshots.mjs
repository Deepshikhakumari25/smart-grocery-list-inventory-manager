// Screenshot automation for Smart Grocery PWA.
// Captures genuine screenshots from the running app (web :3100, api :4100).
// Usage: node screenshots.mjs   (expects services already running)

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
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"], button.btn');
  await page.waitForURL(`${BASE}/`, { timeout: 20000 });
  await page.waitForTimeout(1500);
}

const DESKTOP_PAGES = [
  ['dashboard.png', '/'],
  ['inventory.png', '/inventory'],
  ['inventory-lowstock.png', '/inventory?filter=low'],
  ['expiry.png', '/expiry'],
  ['grocery-lists.png', '/grocery'],
  ['suggestions.png', '/suggestions'],
  ['recipes.png', '/recipes'],
  ['prices.png', '/prices'],
  ['receipts.png', '/receipts'],
  ['scan-barcode.png', '/scan'],
  ['notifications.png', '/notifications'],
  ['household.png', '/household'],
  ['analytics.png', '/analytics'],
  ['activity.png', '/activity'],
  ['settings.png', '/settings'],
];

const MOBILE_PAGES = [
  ['mobile-dashboard.png', '/'],
  ['mobile-inventory.png', '/inventory'],
  ['mobile-grocery.png', '/grocery'],
  ['mobile-suggestions.png', '/suggestions'],
  ['mobile-scan.png', '/scan'],
];

async function main() {
  const browser = await chromium.launch();

  // ---------- Desktop ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [console.error]', m.text().slice(0, 160)); });
  page.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 200)));

  await login(page);

  for (const [name, path] of DESKTOP_PAGES) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' }).catch(() => {});
    await shot(page, DIRS.desktop, name);
  }

  // Grocery list detail (first active list)
  await page.goto(`${BASE}/grocery`, { waitUntil: 'networkidle' });
  const firstList = page.locator('tbody tr.clickable').first();
  if (await firstList.count()) {
    await firstList.click();
    await page.waitForTimeout(1500);
    await shot(page, DIRS.desktop, 'grocery-list-detail.png');
    await shot(page, DIRS.features, 'feature-grocery-checklist.png');
  }

  // Feature shots: modals & interactions
  await page.goto(`${BASE}/inventory`, { waitUntil: 'networkidle' });
  const addBtn = page.locator('button:has-text("Add item")').first();
  if (await addBtn.count()) {
    await addBtn.click();
    await page.waitForTimeout(600);
    await shot(page, DIRS.features, 'feature-add-item-modal.png');
    await page.keyboard.press('Escape');
  }

  await page.goto(`${BASE}/receipts`, { waitUntil: 'networkidle' });
  const receiptRow = page.locator('tbody tr.clickable').first();
  if (await receiptRow.count()) {
    await receiptRow.click();
    await page.waitForTimeout(1500);
    await shot(page, DIRS.features, 'feature-receipt-review.png');
    await page.keyboard.press('Escape');
  } else {
    await shot(page, DIRS.features, 'feature-receipts-empty.png');
  }

  await page.goto(`${BASE}/suggestions`, { waitUntil: 'networkidle' });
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

  // Login & register pages (logged-out look) — open in fresh context
  const pub = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pubPage = await pub.newPage();
  await pubPage.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await shot(pubPage, DIRS.desktop, 'login.png');
  await pubPage.goto(`${BASE}/register`, { waitUntil: 'networkidle' });
  await shot(pubPage, DIRS.desktop, 'register.png');
  await pub.close();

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
    await mp.goto(`${BASE}${path}`, { waitUntil: 'networkidle' }).catch(() => {});
    await shot(mp, DIRS.mobile, name);
  }
  await mctx.close();

  // ---------- GitHub social preview (uses real dashboard screenshot) ----------
  const dashPath = join(DIRS.desktop, 'dashboard.png');
  const gh = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await gh.setContent(`
    <html><body style="margin:0">
      <div style="width:1200px;height:630px;display:flex;background:linear-gradient(120deg,#0f172a 0%,#14532d 60%,#16a34a 100%);font-family:Segoe UI,sans-serif;color:#fff;overflow:hidden">
        <div style="flex:1;padding:60px;display:flex;flex-direction:column;justify-content:center">
          <div style="font-size:26px;font-weight:700;margin-bottom:14px">🧺 Smart Grocery List & Inventory Manager</div>
          <div style="font-size:17px;line-height:1.6;color:#d1fae5;max-width:520px">
            AI-enabled pantry tracking with FEFO expiry alerts, smart restock
            predictions, recipe matching, price comparison and receipt OCR —
            Next.js PWA · NestJS · FastAPI · PostgreSQL · Redis/BullMQ.
          </div>
          <div style="margin-top:26px;font-size:14px;color:#86efac">nestjs · fastapi · prisma · postgres · redis · bullmq · pwa · ocr</div>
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

  // ---------- LinkedIn 1200x627 ----------
  const li = await browser.newPage({ viewport: { width: 1200, height: 627 } });
  await li.setContent(`
    <html><body style="margin:0">
      <div style="width:1200px;height:627px;display:flex;background:#0f172a;font-family:Segoe UI,sans-serif;color:#fff;overflow:hidden">
        <div style="flex:1.1;padding:56px;display:flex;flex-direction:column;justify-content:center">
          <div style="display:flex;align-items:center;gap:14px;margin-bottom:22px">
            <div style="width:52px;height:52px;border-radius:14px;background:linear-gradient(135deg,#16a34a,#22c55e);display:grid;place-items:center;font-size:28px">🧺</div>
            <div style="font-size:30px;font-weight:800">Smart Grocery</div>
          </div>
          <div style="font-size:34px;font-weight:800;line-height:1.2;margin-bottom:18px">Never guess what's in your pantry again.</div>
          <div style="font-size:16px;line-height:1.7;color:#94a3b8;max-width:560px">
            Full-stack inventory manager: lot-level FEFO tracking, expiry alerts,
            AI restock predictions, recipe matching, multi-store price history,
            receipt OCR via FastAPI, and an installable offline-first PWA.
          </div>
          <div style="margin-top:30px;display:flex;gap:10px;flex-wrap:wrap">
            ${['Next.js 16 PWA','NestJS 11','FastAPI','Prisma + PostgreSQL','Redis + BullMQ','Receipt OCR','Barcode lookup','Jest + Pytest + Playwright'].map(t => `<span style="background:#1e293b;border:1px solid #334155;border-radius:999px;padding:7px 14px;font-size:13px">${t}</span>`).join('')}
          </div>
        </div>
        <div style="flex:1;height:627px;overflow:hidden;position:relative;background:linear-gradient(160deg,#14532d,#166534)">
          <img src="file:///${dashPath.replace(/\\\\/g, '/')}" style="position:absolute;top:30px;left:30px;width:660px;border-radius:16px;box-shadow:0 24px 70px rgba(0,0,0,.45)"/>
        </div>
      </div>
    </body></html>`);
  await li.waitForTimeout(800);
  await li.screenshot({ path: join(DIRS.linkedin, 'linkedin-project-1200x627.png') });
  console.log('✓ linkedin-project-1200x627.png');
  await li.close();

  // ---------- Instagram: 7 slides 1080x1350 ----------
  const slides = [
    {
      title: 'Smart Grocery List & Inventory Manager',
      sub: 'AI-enabled pantry & kitchen inventory platform',
      img: 'dashboard.png', accent: '#16a34a',
    },
    {
      title: '📦 Lot-level inventory with FEFO',
      sub: 'Every stock lot tracked with expiry, cost & store — usable vs expired stock computed automatically.',
      img: 'inventory.png', accent: '#0ea5e9',
    },
    {
      title: '⏳ Expiry alerts that matter',
      sub: 'Buckets for expired / 1d / 3d / 7d with notification rules per user.',
      img: 'expiry.png', accent: '#d97706',
    },
    {
      title: '✨ Smart restock suggestions',
      sub: 'Low-stock detection + statistical run-out forecasts from real consumption history.',
      img: 'suggestions.png', accent: '#8b5cf6',
    },
    {
      title: '🧾 Receipt OCR import',
      sub: 'FastAPI ingest service extracts line items → review → confirm into inventory & price history.',
      img: 'receipts.png', accent: '#dc2626',
    },
    {
      title: '🍳 Recipe matching',
      sub: 'See which recipes you can cook now and push missing ingredients to a grocery list.',
      img: 'recipes.png', accent: '#f59e0b',
    },
    {
      title: '📱 Installable offline-first PWA',
      sub: 'Next.js 16 · NestJS 11 · FastAPI · PostgreSQL · Redis/BullMQ — open source on GitHub.',
      img: 'mobile-dashboard.png', accent: '#16a34a', mobile: true,
    },
  ];

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    const imgPath = join(DIRS.desktop, s.img);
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
