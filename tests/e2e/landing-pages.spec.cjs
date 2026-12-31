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
  for (const f of ['0007_landing_pages', '0009_landing_results']) db.exec(fs.readFileSync(path.join(root, 'migrations/d1/' + f + '.sql'), 'utf8'));
  db.exec('CREATE TABLE order_inbox (event_id TEXT PRIMARY KEY, status TEXT)');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    _run: () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (l) => { db.exec('BEGIN'); try { const o = l.map((s) => s._run()); db.exec('COMMIT'); return o; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}

async function setup(page) {
  const { handleLandingAdmin } = await lib('api/landing-admin.js');
  const { serveLanding } = await lib('_lib/landing/serve.js');
  const env = { ORDERS_DB: fakeD1(), ASSETS: { fetch: async (r) => { const f = path.join(root, new URL(r.url).pathname); return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response('', { status: 404 }); } } };
  const owner = { ok: true, role: 'admin', isOwner: true, token: 'tok-owner', email: 'owner@example.com' };
  const deps = { cache: null, fetch: async () => new Response(JSON.stringify(owner)) };
  const answer = async (route, res) => route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
  await page.route('**/*', (route) => (/^http:\/\/127\.0\.0\.1/.test(route.request().url()) ? route.fallback() : route.abort()));
  // Product photos live on the shop's photo address; outside addresses are blocked above, so answer with a small picture.
  await page.route(/images\.muslimabaya\.com/, (route) => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }));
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
  Object.defineProperty(errors, 'db', { value: env.ORDERS_DB.raw });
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
    await expect(page.locator('.cta:visible').first()).toHaveAttribute('href', '#order');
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
    // A two-piece starts with its own template, which shows every photo at once and has no thumbnails.
    await expect(page.locator('#lpTemplate')).toHaveValue('two-piece-dress');
    await page.selectOption('#lpTemplate', 'premium-fashion');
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

  test('a customer orders on the landing page: ' + name, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors = await setup(page);
    const orders = [];
    let answer = 'Error|এই মুহূর্তে স্টক নেই।';
    await page.route('https://script.google.com/**', (route) => {
      const body = new URLSearchParams(route.request().postData() || '');
      if (body.get('RecordType') === 'Order') orders.push([...body.entries()]);
      return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, body: body.get('RecordType') === 'Order' ? answer : JSON.stringify({ ok: true, role: 'admin', isOwner: true, token: 'tok-owner' }) });
    });
    await page.goto('/admin-landing-pages.html');
    await page.click('#lpNew');
    await page.locator('#lpPick button[data-id="' + product('ABY-MAROON-1').id + '"]').click();
    await expect(page.frameLocator('#lpFrame').locator('.of-go')).toBeDisabled();
    await page.click('#lpPublish');
    await expect(page.locator('#lpPublished')).toHaveText('1');
    const href = await page.locator('.lp-row a').first().getAttribute('href');
    await page.goto(href + '?utm_source=facebook&utm_campaign=Eid');
    await page.locator('.cta:visible').first().click();
    const box = page.locator('#order');
    await expect(box).toBeInViewport();
    await expect(page.locator('.bar')).toBeHidden();
    await box.locator('.of-go').click();
    await expect(box.locator('.bad')).toHaveCount(6);
    expect(orders).toEqual([]);
    await shot(page, 'lp-form-errors-' + name);
    await box.locator('[data-f=type] label', { hasText: 'Abaya Only' }).click();
    await box.locator('[data-f=size0] label').last().click();
    await box.locator('[data-f=size1] label', { hasText: '54' }).click();
    await page.fill('#of-name', 'Test Buyer');
    await page.fill('#of-phone', '+৮৮০১৭১২৩৪৫৬৭৮');
    await page.selectOption('#of-district', 'ঢাকা');
    await page.selectOption('#of-upazila', 'সাভার');
    await page.fill('#of-address', 'House 1, Road 2');
    const price = product('ABY-MAROON-1').priceByType['Abaya Only'];
    const taka = (n) => '৳' + n.toLocaleString('en-US');
    await expect(box.locator('[data-o=total]')).toHaveText(taka(price + 80));
    await page.selectOption('#of-district', 'সিলেট');
    await expect(box.locator('[data-o=total]')).toHaveText(taka(price + 150));
    await expect(page.locator('#of-upazila')).toHaveValue('');
    await page.selectOption('#of-upazila', { index: 1 });
    await box.locator('[data-q="1"]').click(); await box.locator('[data-q="1"]').click();
    await expect(box.locator('[data-o=fee]')).toHaveText('ফ্রি');
    await noSideScroll(page);
    if (SHOTS) await box.screenshot({ path: path.join(SHOTS, 'lp-form-' + name + '.png') });
    await box.locator('.of-go').click();
    await expect(box.locator('.of-alert')).toHaveText('এই মুহূর্তে স্টক নেই।');
    answer = 'Success|MA-20261225-0042';
    await box.locator('.of-go').click();
    await expect(box.locator('.of-done')).toContainText('MA-20261225-0042');
    await shot(page, 'lp-done-' + name);
    expect(orders).toHaveLength(2);
    const [first, second] = orders.map((o) => Object.fromEntries(o));
    expect(second.EventID).toBe(first.EventID); // the same details keep their number, so a retry is never a second order
    expect([second.Phone, second.District, second.Quantity, second.Total]).toEqual(['01712345678', 'সিলেট', '3', String(price * 3)]);
    expect(second.Source).toBe('Facebook · Eid');
    expect(second.LandingPage).toBeUndefined();
    const { checkOrderPairs } = await import(path.join(root, 'cloudflare-worker/order-validate.js'));
    const res = checkOrderPairs(orders[1].map(([k, v]) => [k, k === 'SiteTs' ? String(Date.now() - 20000) : v]), JSON.parse(fs.readFileSync(path.join(root, 'catalog-validation.json'), 'utf8')), null);
    expect(res.code || 'ok').toBe('ok');
    expect(errors).toEqual([]);
  });

  test('visitors and orders show in the admin panel: ' + name, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors = await setup(page);
    await page.goto('/admin-landing-pages.html');
    await expect(page.locator('#lpVisitors')).toHaveText('0');
    await page.click('#lpNew');
    await page.locator('#lpPick button[data-id="' + product('ABY-MAROON-1').id + '"]').click();
    await page.click('#lpPublish');
    await expect(page.locator('#lpPublished')).toHaveText('1');
    const id = errors.db.prepare('SELECT id FROM landing_pages').get().id, day = new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);
    for (const v of ['a', 'b', 'c', 'd']) errors.db.prepare('INSERT INTO landing_visits (page_id, day, visitor, utm_source, utm_campaign) VALUES (?, ?, ?, ?, ?)').run(id, day, 'v.' + v.repeat(10), 'facebook', 'Eid <b>');
    errors.db.prepare('INSERT INTO landing_orders (event_id, page_id, created_at, total, utm_source, utm_campaign) VALUES (?, ?, ?, 1330, ?, ?)').run('o1', id, Date.now(), 'facebook', 'Eid <b>');
    await page.reload();
    await expect(page.locator('#lpRate')).toHaveText('25.0%');
    await expect(page.locator('.lp-row')).toContainText('ভিজিটর 4 · অর্ডার 1');
    await page.goto('/admin-landing-analytics.html');
    await expect(page.locator('.adm-sidebar-nav a[aria-current=page]')).toHaveText('Analytics');
    await expect(page.locator('#laVisitors')).toHaveText('4');
    await expect(page.locator('#laPages tr')).toContainText('25.0%');
    await expect(page.locator('#laAds tr')).toContainText('Eid <b>');
    await page.selectOption('#laDays', '1');
    await expect(page.locator('#laValue')).toHaveText('৳1,330');
    await noSideScroll(page);
    await shot(page, 'analytics-' + name);
    expect(errors).toEqual([]);
  });
}

for (const [name, viewport] of [['phone', { width: 375, height: 812 }], ['desktop', { width: 1366, height: 860 }]]) {
  test('templates: samples, starting from one, and a working order form in each: ' + name, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize(viewport);
    const errors = await setup(page);
    await page.goto('/admin-landing-templates.html');
    await expect(page.locator('.lt-card')).toHaveCount(5);
    for (let i = 0; i < 5; i++) await expect(page.frameLocator('.lt-card:nth-child(' + (i + 1) + ') iframe').locator('h1')).toBeAttached();
    await noSideScroll(page);
    await shot(page, 'templates-' + name);
    await page.locator('.lt-card a').nth(4).click();
    await expect(page.locator('#lpPickView')).toBeVisible();
    await page.locator('#lpPick button[data-id="' + product('ABY-MAROON-1').id + '"]').click();
    await expect(page.locator('#lpTemplate')).toHaveValue('panjabi');
    await page.fill('#lpTitle', 'নিজের শিরোনাম');
    await page.fill('#lpSlug', 'every-look');
    await page.click('#lpPublish');
    await expect(page.locator('#lpPublished')).toHaveText('1');
    for (const id of ['premium-fashion', 'single-product', 'abaya-collection', 'two-piece-dress', 'panjabi']) {
      await page.goto('/admin-landing-pages.html');
      await page.locator('[data-act=edit]').click();
      await page.selectOption('#lpTemplate', id);
      await expect(page.locator('#lpTemplateNote')).not.toBeEmpty();
      await page.click('#lpPublish');
      await expect(page.locator('#lpNotice')).toContainText('প্রকাশিত');
      await page.goto('/lp/every-look');
      await expect(page.locator('body')).toHaveClass('t-' + id);
      await expect(page.locator('h1')).toHaveText('নিজের শিরোনাম');
      await expect(page.locator('.of-go')).toBeVisible();
      await noSideScroll(page);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'tpl-' + id + '-' + name + '.png'), fullPage: true });
    }
    // The collection template's other products: real photos, links that keep the ad details.
    await page.goto('/admin-landing-pages.html');
    await page.locator('[data-act=edit]').click();
    await page.selectOption('#lpTemplate', 'abaya-collection');
    await page.click('#lpPublish');
    await expect(page.locator('#lpNotice')).toContainText('প্রকাশিত');
    await page.goto('/lp/every-look?utm_source=facebook');
    const more = page.locator('.more a');
    await expect(more).toHaveCount(6);
    await expect(more.first()).toHaveAttribute('href', /utm_source=facebook/);
    for (let i = 0; i < 6; i++) { await more.nth(i).scrollIntoViewIfNeeded(); await expect.poll(() => more.nth(i).locator('img').evaluate((x) => x.naturalWidth)).toBeGreaterThan(0); }
    await shot(page, 'more-' + name);
    expect(errors).toEqual([]);
  });
}
