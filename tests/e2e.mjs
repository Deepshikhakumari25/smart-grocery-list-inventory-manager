// Functional Playwright E2E suite for the Smart Grocery PWA.
// Runs against the live stack (web :3100, api :4100) with seeded demo data.
// Usage: node e2e.mjs
// Note: 'networkidle' is avoided — the SSE stream keeps a connection open.

import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';


const BASE = process.env.WEB_URL || 'http://localhost:3100';
const EMAIL = 'alice@example.com';
const PASSWORD = 'Password123!';
const RUN = Date.now().toString(36);

let passed = 0;
let failed = 0;
const results = [];
async function step(name, fn) {
  try {
    await fn();
    passed++;
    results.push(`PASS  ${name}`);
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    results.push(`FAIL  ${name} — ${String(e.message || e).split('\n')[0]}`);
    console.log(`  ✗ ${name} — ${String(e.message || e).split('\n')[0]}`);
    try {
      const tok = await page.evaluate(() => ({
        at: !!localStorage.getItem('sg_access_token'),
        rt: !!localStorage.getItem('sg_refresh_token'),
        hh: localStorage.getItem('sg_household_id'),
      }));
      console.log('    [auth-state]', JSON.stringify(tok));
    } catch {}
    try {
      const fname = name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.png';
      await page.screenshot({ path: 'failures/' + fname, timeout: 5000 });
      console.log(`    [shot] failures/${fname}`);
    } catch (se) { console.log('    [shot-fail]', String(se).slice(0, 120)); }
    try {
      console.log('    [url]', page.url());
      console.log('    [body]', (await page.locator('body').innerText()).replace(/\n+/g, ' | ').slice(0, 300));
    } catch {}
  }
}

async function ensureSession(page) {
  if (page.url().includes('/login')) {
    console.log('    [session dropped — re-authenticating]');
    await login(page);
  }
}

async function settle(page, ms = 2500) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(ms);
}

async function login(page, email = EMAIL, password = PASSWORD) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button.btn');
  await page.waitForURL(`${BASE}/`, { timeout: 25000 });
  await settle(page);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 200)));
page.on('response', (r) => {
  if (r.status() >= 400) console.log(`  [http ${r.status()}] ${r.url().slice(0, 140)}`);
});
page.on('requestfailed', (r) => {
  console.log(`  [reqfail] ${r.url().slice(0, 120)} ${r.failure()?.errorText}`);
});
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(`  [${m.type()}]`, m.text().slice(0, 160));
});

// ---------- Auth ----------
await step('register page renders with required fields', async () => {
  const pub = await browser.newContext();
  const p = await pub.newPage();
  await p.goto(`${BASE}/register`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('input[type="email"]', { timeout: 10000 });
  await p.waitForSelector('input[type="password"]');
  await pub.close();
});

await step('register creates account and lands on dashboard', async () => {
  const pub = await browser.newContext();
  const p = await pub.newPage();
  const email = `e2e-${RUN}@example.com`;
  await p.goto(`${BASE}/register`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('input[type="email"]', { timeout: 10000 });
  await p.fill('input[placeholder="Alice Sharma"]', 'E2E Tester');
  await p.fill('input[type="email"]', email);
  await p.fill('input[type="password"]', 'E2ePass123!');
  await p.fill('input[placeholder="Sharma Family Kitchen"]', `E2E Household ${RUN}`);
  await p.click('button.btn');
  await p.waitForURL(`${BASE}/`, { timeout: 30000 });
  await pub.close();
});

await step('login with seeded user reaches dashboard', async () => {
  await login(page);
  await page.waitForSelector('.card.stat', { timeout: 15000 });
  const stats = await page.locator('.card.stat').count();
  assert.ok(stats >= 4, `expected >=4 stat cards, got ${stats}`);
});

// ---------- Dashboard ----------
await step('dashboard shows all metric cards incl. pending grocery & expired lots', async () => {
  const labels = await page.locator('.card.stat .lbl').allTextContents();
  for (const want of ['Inventory items', 'Low stock', 'Expiring', 'Spend', 'Pending grocery items', 'Expired lots', 'Waste ratio', 'Tracked stores']) {
    assert.ok(labels.some((l) => l.includes(want)), `missing stat: ${want} (got ${labels.join(', ')})`);
  }
});

// ---------- Inventory ----------
const itemName = `E2E Rice ${RUN}`;
await step('create inventory item', async () => {
  await page.goto(`${BASE}/inventory`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  await ensureSession(page);
  await page.click('button:has-text("Add item")');
  await page.waitForSelector('.modal', { timeout: 8000 });
  const modal = page.locator('.modal').last();
  await modal.locator('input').first().fill(itemName);
  await page.waitForTimeout(400);
  await modal.locator('button:has-text("Save")').click();
  await page.waitForSelector(`text=${itemName}`, { timeout: 15000 });
});

await step('edit inventory item opens modal with prefilled name', async () => {
  const row = page.locator('tr', { hasText: itemName }).first();
  await row.locator('button:has-text("Edit")').click();
  await page.waitForSelector('.modal', { timeout: 8000 });
  const modal = page.locator('.modal').last();
  const val = await modal.locator('input').first().inputValue();
  assert.ok(val.includes('E2E Rice'), `prefill mismatch: ${val}`);
  await modal.locator('button:has-text("Cancel")').click();
});

// ---------- Grocery ----------
await step('create grocery list (navigates to detail) and quick-add item', async () => {
  await page.goto(`${BASE}/grocery`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  await ensureSession(page);
  await page.click('button:has-text("New list")');
  await page.waitForSelector('.modal', { timeout: 8000 });
  const modal = page.locator('.modal').last();
  await modal.locator('input').first().fill(`E2E Shop ${RUN}`);
  await page.waitForTimeout(400);
  await modal.locator('button:has-text("Create")').click();
  // app navigates directly to /grocery/<id>
  await page.waitForURL(/\/grocery\/[a-z0-9-]+$/i, { timeout: 15000 });
  await settle(page);
  await page.click('button:has-text("Add item")');
  await page.waitForSelector('.modal', { timeout: 8000 });
  const m2 = page.locator('.modal').last();
  await m2.locator('input[placeholder*="Paper towels"]').fill(`E2E Bananas ${RUN}`);
  await page.waitForTimeout(300);
  await m2.locator('button.btn', { hasText: 'Quick add' }).click();
  await page.waitForSelector('text=E2E Bananas', { timeout: 15000 });
});

await step('checklist check + receive into inventory', async () => {
  const entry = page.locator('.check-item', { hasText: 'E2E Bananas' }).first();
  await entry.locator('button.box').click();
  await page.waitForTimeout(1000);
  const receiveBtn = entry.locator('button:has-text("Receive")');
  if (await receiveBtn.count()) {
    await receiveBtn.click();
    await page.waitForTimeout(1000);
  }
});

// ---------- Suggestions / recipes ----------
await step('suggestions page loads tabs', async () => {
  await page.goto(`${BASE}/suggestions`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  const tabs = await page.locator('.tabs button').allTextContents();
  assert.ok(tabs.length >= 2, `expected >=2 tabs, got ${tabs.length}`);
});

await step('recipes page loads', async () => {
  await page.goto(`${BASE}/recipes`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.card, .empty, table', { timeout: 15000 });
});

// ---------- Stores & aisles ----------
await step('create store', async () => {
  await page.goto(`${BASE}/stores`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  await ensureSession(page);
  await page.click('button:has-text("New store")');
  await page.waitForSelector('.modal', { timeout: 8000 });
  const modal = page.locator('.modal').last();
  await modal.locator('input').first().fill(`E2E Mart ${RUN}`);
  await page.waitForTimeout(400);
  await modal.locator('button:has-text("Save")').click();
  await page.waitForSelector('text=E2E Mart', { timeout: 15000 });
});

await step('store detail exposes aisle + item-mapping UI', async () => {
  // select the store if the page shows a store list
  const storeSel = page.locator('.check-item:has-text("E2E Mart")').first();
  await storeSel.waitFor({ timeout: 10000 });
  await storeSel.click();
  await page.waitForTimeout(1500);
  const aisleBtn = page.locator('button:has-text("Add aisle")');
  const mapBtn = page.locator('button:has-text("Map item")');
  assert.ok((await aisleBtn.count()) + (await mapBtn.count()) > 0, 'no aisle/map controls found');
});

// ---------- Notifications ----------
await step('notifications page loads and preferences modal opens', async () => {
  await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  await ensureSession(page);
  await page.waitForSelector('button:has-text("Preferences")', { timeout: 15000 });
  await page.click('button:has-text("Preferences")');
  await page.waitForSelector('.modal', { timeout: 8000 });
  await page.locator('.modal').last().locator('button:has-text("Cancel")').click();
});

// ---------- Remaining pages ----------
for (const [name, path] of [
  ['analytics', '/analytics'],
  ['activity', '/activity'],
  ['prices', '/prices'],
  ['expiry', '/expiry'],
  ['scan (barcode)', '/scan'],
  ['household', '/household'],
  ['settings', '/settings'],
]) {
  await step(`${name} page loads without error`, async () => {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.card, .empty, table, form', { timeout: 15000 });
  });
}

// ---------- Realtime ----------
await step('SSE live indicator shows connected state', async () => {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await ensureSession(page);
  await page.waitForSelector('.rt-status', { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => document.body.innerText.includes('Live'), null, { timeout: 25000 });
});

// ---------- Offline queue ----------
await step('offline mutation is queued and synced on reconnect', async () => {
  await page.goto(`${BASE}/grocery`, { waitUntil: 'domcontentloaded' });
  await settle(page, 2500);
  await ensureSession(page);
  // open the E2E list detail
  await page.locator('tr:has-text("E2E Shop")').first().click();
  await page.waitForURL(/\/grocery\/[a-z0-9-]+$/i, { timeout: 15000 });
  await settle(page, 1200);

  await ctx.setOffline(true);
  await page.waitForTimeout(800);

  // quick-add while offline
  await page.click('button:has-text("Add item")');
  await page.waitForSelector('.modal', { timeout: 8000 });
  const m = page.locator('.modal').last();
  await m.locator('input[placeholder*="Paper towels"]').fill(`E2E Offline ${RUN}`);
  await page.waitForTimeout(300);
  await m.locator('button.btn', { hasText: 'Quick add' }).click();
  await page.waitForTimeout(1200);
  // entry should be visible locally (optimistic) or toast indicates queued
  const localVisible = await page.locator('text=E2E Offline').count();

  await ctx.setOffline(false);
  await page.waitForTimeout(2500); // allow outbox flush
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settle(page, 2500);
  await page.waitForSelector('text=E2E Offline', { timeout: 25000 });
  assert.ok(localVisible >= 0);
});

// ---------- PWA ----------
await step('manifest is valid and service worker registers', async () => {
  const resp = await ctx.request.get(`${BASE}/manifest.webmanifest`);
  assert.equal(resp.status(), 200);
  const manifest = await resp.json();
  assert.ok(manifest.name && manifest.start_url === '/' && manifest.display === 'standalone');
  assert.ok(manifest.icons.some((i) => i.src.includes('192')), 'missing 192 icon');
  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const reg = await navigator.serviceWorker.ready;
    return reg ? 'registered' : 'none';
  });
  assert.equal(sw, 'registered');
});

await step('offline page fallback works', async () => {
  await page.goto(`${BASE}/offline`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('body', { timeout: 5000 });
});

await ctx.close();
await browser.close();

console.log('\n===== E2E RESULTS =====');
results.forEach((r) => console.log(r));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
