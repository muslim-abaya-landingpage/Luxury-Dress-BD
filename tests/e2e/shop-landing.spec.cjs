// shop.muslimabaya.com editor in a browser, then the shop page itself with the saved content: the real handlers and
// catalog of this checkout, a node:sqlite copy of the D1 table. Nothing goes to Cloudflare, Google, Meta or TikTok.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { product } = require('./_catalog.cjs');

const root = path.resolve(__dirname, '../..');
const lib = (f) => import(path.join(root, 'functions', f));
const SHOTS = process.env.LP_SHOTS; // optional folder for screenshots
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png' };
const FULL_SET = product('ABY-HAFEZA-1').priceByType['Full Set Borka+Hijab+Niqab'];

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(root, 'migrations/d1/0008_shop_landing.sql'), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    _run: () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (l) => l.map((s) => s._run()) };
}

async function setup(page) {
  const { handleShopLandingAdmin } = await lib('api/shop-landing-admin.js');
  const { handleShopLanding } = await lib('api/shop-landing.js');
  const env = { ORDERS_DB: fakeD1(), ASSETS: { fetch: async (r) => { const f = path.join(root, new URL(r.url).pathname); return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response('', { status: 404 }); } } };
  const owner = { ok: true, role: 'admin', isOwner: true, token: 'tok-owner', email: 'owner@example.com' };
  const deps = { cache: null, fetch: async () => new Response(JSON.stringify(owner)) };
  const orders = [];
  await page.route('**/*', (route) => (/^http:\/\/127\.0\.0\.1/.test(route.request().url()) ? route.fallback() : route.abort()));
  await page.route('**/api/shop-landing-admin', async (route) => {
    const res = await handleShopLandingAdmin(new Request(route.request().url(), { method: 'POST', body: route.request().postData() }), env, deps);
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
  });
  await page.route('**/api/admin-read', (route) => route.fulfill({ contentType: 'application/json', headers: { 'X-MA-Source': 'edge' }, body: JSON.stringify(owner) }));
  await page.route('https://script.google.com/**', (route) => route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(owner) }));
  // The shop's files, with the saved content put in the page as its Worker does.
  await page.route('https://shop.muslimabaya.com/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/order') { orders.push(new URLSearchParams(route.request().postData())); return route.fulfill({ body: 'Success|MA-TEST' }); }
    let file = path.join(root, 'landing-shop', url.pathname === '/' ? 'index.html' : url.pathname);
    if (!fs.existsSync(file)) file += '.html';
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    let body = fs.readFileSync(file);
    if (url.pathname === '/') {
      const { live } = await (await handleShopLanding(new Request('https://muslimabaya.com/api/shop-landing'), env, { cache: null })).json();
      body = String(body).replace('</head>', () => '<script>window.SHOP_LIVE=' + JSON.stringify(live).replace(/</g, '\\u003c') + '</script></head>');
    }
    return route.fulfill({ contentType: TYPES[path.extname(file)] || 'text/plain', body });
  });
  await page.addInitScript(() => {
    localStorage.setItem('ma_admin_session', JSON.stringify({ token: 'tok-owner', role: 'admin', email: 'owner@example.com', expires: Date.now() + 3600000 }));
    sessionStorage.setItem('ma_admin_verified_at', JSON.stringify({ token: 'tok-owner', at: Date.now() }));
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  return { errors, orders };
}
const noSideScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const shot = async (page, name, fullPage = false) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage }); };

for (const [name, viewport] of [['phone', { width: 375, height: 812 }], ['desktop', { width: 1366, height: 860 }]]) {
  test('owner edits shop.muslimabaya.com and a customer orders from it: ' + name, async ({ page }) => {
    await page.setViewportSize(viewport);
    const { errors, orders } = await setup(page);
    await page.goto('/admin-shop-landing.html');
    const first = page.locator('.sl-product').first();
    await expect(first.locator('.sl-price b')).toHaveText('৳' + FULL_SET);
    await expect(first.locator('.sl-price a')).toHaveAttribute('href', 'product-manager.html?edit=' + product('ABY-HAFEZA-1').id);
    await expect(page.locator('.adm-sidebar-nav a[aria-current=page]')).toHaveText('shop.muslimabaya.com');
    await expect(page.locator('#slImages figure')).toHaveCount(8);
    await noSideScroll(page);
    await shot(page, 'shop-admin-' + name);
    await shot(page, 'shop-admin-full-' + name, true);

    await first.locator('[data-p=name]').fill('হাফেজা সেট (নতুন)');
    await page.fill('[data-text="hero.announcement"]', 'আজই অর্ডার করুন');
    await page.locator('#slImages [data-move="1"]').first().click();
    await page.locator('#slReviews [data-move="0"]').first().click();
    await page.fill('[data-text="brand.phone"]', '123');
    await page.click('#slSave');
    await expect(page.locator('#slNote')).toContainText('১১ ডিজিট');
    await page.fill('[data-text="brand.phone"]', '01551642683');
    await page.click('#slSave');
    await expect(page.locator('#slNote')).toContainText('সেভ হয়েছে');
    await expect(page.locator('#slVersions option')).toHaveCount(2);

    await page.goto('https://shop.muslimabaya.com/');
    await expect(page.locator('#announcementText')).toHaveText('আজই অর্ডার করুন');
    await expect(page.locator('#mainImage')).toHaveAttribute('src', 'images/display/black-1.webp');
    const card = page.locator('[data-product="hafeza-set"]');
    await expect(card.locator('.product-name')).toHaveText('হাফেজা সেট (নতুন)');
    await noSideScroll(page);
    await shot(page, 'shop-page-' + name);
    await card.locator('.select-action').click();
    await card.locator('[data-size="54"]').click();
    await page.fill('#name', 'Ayesha Khatun');
    await page.fill('#phone', '01712345678');
    await page.fill('#address', 'House 1, Road 2, Mirpur');
    await page.locator('[name="area_choice"][value="inside"]').check({ force: true });
    const digits = async (id) => (await page.locator(id).textContent()).replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/\D/g, '');
    expect(await digits('#total')).toBe(String(FULL_SET + 80));
    for (let i = 0; i < 2; i++) await card.locator('[data-step="1"]').click();
    expect(await digits('#total')).toBe(String(FULL_SET * 3)); // three pieces: free delivery, as on the main site
    await page.click('#submit');
    await expect.poll(() => orders.length).toBe(1);
    expect(orders[0].get('Total')).toBe(String(FULL_SET * 3));
    expect(errors).toEqual([]);
  });
}
