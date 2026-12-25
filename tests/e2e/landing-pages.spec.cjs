// Landing Page Manager in a browser: the admin page and /lp/ pages against the real handlers, with a node:sqlite
// copy of the D1 tables and the catalog files of this checkout. Nothing goes to Cloudflare, Google or Meta.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { product } = require('./_catalog.cjs');

const root = path.resolve(__dirname, '../..');
const lib = (f) => import(path.join(root, 'functions', f));
const SHOTS = process.env.LP_SHOTS; // optional folder for screenshots

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(root, 'migrations/d1/0007_landing_pages.sql'), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    _run: () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (l) => { db.exec('BEGIN'); try { const o = l.map((s) => s._run()); db.exec('COMMIT'); return o; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}

async function setup(page) {
  const { handleLandingAdmin } = await lib('api/landing-admin.js');
  const { serveLanding } = await lib('_lib/landing/serve.js');
  const env = { ORDERS_DB: fakeD1(), ASSETS: { fetch: async (r) => { const f = path.join(root, new URL(r.url).pathname); return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response('', { status: 404 }); } } };
  const owner = { ok: true, role: 'admin', isOwner: true, token: 'tok-owner', email: 'owner@example.com' };
  const deps = { cache: null, fetch: async () => new Response(JSON.stringify(owner)) };
  const answer = async (route, res) => route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
  await page.route('**/*', (route) => (/^http:\/\/127\.0\.0\.1/.test(route.request().url()) ? route.fallback() : route.abort()));
  await page.route('**/api/landing-admin', async (route) => answer(route, await handleLandingAdmin(new Request(route.request().url(), { method: 'POST', body: route.request().postData() }), env, deps)));
  await page.route('**/lp/**', async (route) => answer(route, await serveLanding(new Request(route.request().url()), env, deps)));
  await page.route('**/api/admin-read', (route) => route.fulfill({ contentType: 'application/json', headers: { 'X-MA-Source': 'edge' }, body: JSON.stringify(owner) }));
  await page.route('https://script.google.com/**', (route) => route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(owner) }));
  await page.addInitScript(() => {
    if (window !== window.top) return; // the preview frame is sandboxed and has no storage
    localStorage.setItem('ma_admin_session', JSON.stringify({ token: 'tok-owner', role: 'admin', email: 'owner@example.com', expires: Date.now() + 3600000 }));
    sessionStorage.setItem('ma_admin_verified_at', JSON.stringify({ token: 'tok-owner', at: Date.now() }));
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  return errors;
}
const noSideScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

for (const [name, viewport] of [['phone', { width: 375, height: 812 }], ['desktop', { width: 1366, height: 860 }]]) {
  test('owner creates, publishes, edits, duplicates and removes a landing page: ' + name, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors = await setup(page);
    const p = product('TP-6');
    await page.goto('/admin-landing-pages.html');
    await expect(page.locator('#lpTotal')).toHaveText('0');
    await expect(page.locator('.adm-sidebar-nav a[aria-current=page]')).toHaveText('Landing Pages');
    await page.click('#lpNew');
    await page.fill('#lpPickSearch', p.id);
    await page.locator('#lpPick button[data-id="' + p.id + '"]').click();
    const frame = page.frameLocator('#lpFrame');
    await expect(frame.locator('h1')).toHaveText(p.name.trim().replace(/\s+/g, ' '));
    await page.fill('#lpTitle', 'ঈদ কালেকশন');
    await page.fill('#lpSlug', 'eid-set');
    await page.locator('#lpImages button').nth(1).click();
    await expect(frame.locator('h1')).toHaveText('ঈদ কালেকশন');
    await expect(frame.locator('.track img')).toHaveCount(1);
    await noSideScroll(page);
    await shot(page, 'admin-edit-' + name);
    await page.click('#lpPublish');
    await expect(page.locator('#lpNotice')).toContainText('/lp/eid-set');
    await expect(page.locator('#lpPublished')).toHaveText('1');
    await noSideScroll(page);
    await shot(page, 'admin-list-' + name);

    await page.locator('[data-act=edit]').click();
    await page.fill('#lpOffer', 'আজকের অফার');
    await page.click('#lpPublish');
    await expect(page.locator('#lpNotice')).toContainText('প্রকাশিত');
    await page.locator('[data-act=duplicate]').click();
    await expect(page.locator('.lp-row')).toHaveCount(2);
    await page.locator('.lp-row [data-act=delete]').click();
    await expect(page.locator('.lp-row')).toHaveCount(1);

    await page.goto('/lp/eid-set?utm_source=facebook&fbclid=xyz');
    await expect(page.locator('h1')).toHaveText('ঈদ কালেকশন');
    await expect(page.locator('.offer')).toHaveText('আজকের অফার');
    await expect(page.locator('.cta:visible').first()).toHaveAttribute('href', new RegExp('^/product/' + p.id + '\\?utm_source=facebook&fbclid=xyz$'));
    await noSideScroll(page);

    await page.goto('/admin-landing-pages.html');
    await page.locator('[data-act=unpublish]').click();
    await expect(page.locator('#lpPublished')).toHaveText('0');
    expect(errors).toEqual([]);
  });

  test('public page works with many photos: ' + name, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors = await setup(page);
    await page.goto('/admin-landing-pages.html');
    await page.click('#lpNew');
    await page.locator('#lpPick button[data-id="' + product('ABY-MAROON-1').id + '"]').click();
    await page.click('#lpPublish');
    await expect(page.locator('#lpPublished')).toHaveText('1');
    await page.goto('/admin-landing-pages.html');
    const many = product('DR-01');
    await page.click('#lpNew');
    await page.locator('#lpPick button[data-id="' + many.id + '"]').click();
    await page.click('#lpPublish');
    await expect(page.locator('#lpPublished')).toHaveText('2');
    const href = await page.locator('.lp-row a').first().getAttribute('href');
    await page.goto(href);
    await page.locator('.thumbs button').nth(1).click();
    await expect(page.locator('.thumbs button').nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.bar')).toBeVisible({ visible: name === 'phone' });
    await noSideScroll(page);
    await shot(page, 'lp-many-' + name);
    await page.goto('/lp/maroon-abaya-set');
    await shot(page, 'lp-single-' + name);
    expect(errors).toEqual([]);
  });
}
