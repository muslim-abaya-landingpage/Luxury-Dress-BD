// Orders from landing pages: the form offers only what the order server accepts, sends the same fields as the popup
// checkout, and the Worker keeps the page and ad beside the order. Visitors and figures for the admin panel.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '../..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const lib = (f) => import(path.join(root, f));
const PAGE = 'lp_0123456789abcdef01';

function fakeD1(...files) {
  const db = new DatabaseSync(':memory:');
  files.forEach((f) => db.exec(read(f)));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a.map((v) => (v === undefined ? null : v))),
    first: async () => db.prepare(sql).get(...args) || null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql) => stmt(sql), raw: db };
}
const INBOX = `CREATE TABLE order_inbox (event_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, target TEXT NOT NULL,
  payload TEXT NOT NULL, name TEXT, phone TEXT, total TEXT, order_id TEXT, last_response TEXT)`;

async function realCatalog() {
  const { readAssignment } = await lib('functions/_lib/landing/js-literal.js');
  const { buildCatalog } = await lib('functions/_lib/landing/catalog.js');
  return buildCatalog({ products: readAssignment(read('category-products.js'), 'CATEGORY_PRODUCTS'), links: readAssignment(read('product-links-data.js'), 'PRODUCT_LINKS_DATA'),
    sections: readAssignment(read('product-catalog-sections.js'), 'CATALOG_SECTIONS'), config: readAssignment(read('product-config.js'), 'SITE_LINKS') });
}

test('every choice the form offers, for every product, is accepted by the order server at the shown price', async () => {
  const { orderData, hasOrderForm } = await lib('functions/_lib/landing/order-form.js');
  const { checkOrderPairs } = await lib('cloudflare-worker/order-validate.js');
  const catalog = await realCatalog(), rules = JSON.parse(read('catalog-validation.json')), known = new Set(rules.products.map((p) => String(p.id)));
  let tried = 0;
  for (const product of catalog.byId.values()) {
    if (!product.published || !hasOrderForm(product) || !known.has(product.id)) continue;
    const d = orderData({ id: PAGE }, product, catalog);
    let sizes = [[]];
    d.choices.forEach((g) => { sizes = sizes.flatMap((s) => g.map((o) => s.concat(o))); });
    for (const type of d.types.length ? d.types : [{ name: '', price: d.price }]) for (const size of sizes) for (const color of d.colors.length ? d.colors : [{ value: '' }]) {
      const cart = [{ id: d.id, name: d.name, qty: 1, price: type.price, size: size.join(' · '), color: color.value, productType: type.name, category: d.category }];
      const res = checkOrderPairs(Object.entries({ RecordType: 'Order', SiteTs: String(Date.now() - 20000), Name: 'Test Buyer', Phone: '01712345678', Address: 'House 1, Road 2, Dhaka', District: 'ঢাকা', Quantity: '1',
        Design: '1. ' + d.name, Product_1: '1. ' + d.name, ProductSlotCount: '50', PaymentMethod: 'Cash On Delivery', PaymentPlan: 'Cash On Delivery', CartJSON: JSON.stringify(cart), Total: String(type.price + catalog.delivery.dhaka) }), rules, null);
      assert.ok(res.ok, product.id + ' ' + size.join(' · ') + ': ' + res.code);
      tried++;
    }
  }
  assert.ok(tried > 500, String(tried));
});

test('a product with its own measurements or variation prices keeps the button to its own page', async () => {
  const { buildCatalog } = await lib('functions/_lib/landing/catalog.js');
  const { hasOrderForm } = await lib('functions/_lib/landing/order-form.js');
  const one = (extra) => [...buildCatalog({ products: { hijab: [{ id: 'X-1', name: 'X', image: '/x.webp', price: 500, sizes: ['Free'], ...extra }] }, links: { hijab: [] }, sections: [{ key: 'hijab', menu: 'Hijab' }], config: {} }).byId.values()][0];
  assert.equal(hasOrderForm(one({})), true);
  assert.equal(hasOrderForm(one({ variations: [{ size: 'Free', price: 500 }] })), true);
  assert.equal(hasOrderForm(one({ variations: [{ size: 'Free', price: 700 }] })), false);
  assert.equal(hasOrderForm(one({ variations: [{ size: 'Free', price: 500, stockStatus: 'outofstock' }] })), false);
  assert.equal(hasOrderForm(one({ measures: [{ name: 'Chest', values: ['1'] }] })), false);
  assert.equal(hasOrderForm(one({ inStock: false })), false);
});

test('the form sends the same order fields as the popup checkout, and never a Purchase', async () => {
  const names = (src) => new Set([...src.matchAll(/(?:fd\.append|set)\("([A-Za-z_0-9]+)"/g)].map((m) => m[1]).concat([...(/\["SenderNumber"[^\]]*\]/.exec(src) || [''])[0].matchAll(/"(\w+)"/g)].map((m) => m[1])));
  assert.deepEqual([...names(read('landing-order.js'))].sort(), [...names(read('checkout-popup.js'))].sort());
  assert.ok(!/"Purchase"|fbq\(|access_token|1141629002088045/i.test(read('landing-order.js')));
});

test('districts are the shop\'s own list and each has its upazilas', async () => {
  const { DISTRICTS } = await lib('functions/_lib/landing/order-form.js');
  const box = { window: {} };
  vm.runInNewContext(read('checkout-location-labels.js') + '\n' + read('checkout-locations-data.js'), box);
  assert.deepEqual(DISTRICTS, Array.from(box.window.CHECKOUT_DISTRICTS, (d) => d.bn));
  for (const d of DISTRICTS) assert.ok(box.window.CHECKOUT_UPAZILAS_BY_DISTRICT[d].length, d);
});

test('Worker: page and ad are kept beside the order and never reach the sheet or the stored order', async (t) => {
  const worker = (await lib('cloudflare-worker/worker.js')).default;
  const sent = [], realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  let answer = 'Success|MA-20261225-0001';
  globalThis.fetch = async (url, opts) => {
    if (new URL(String(url && url.url ? url.url : url)).hostname === 'script.google.com') { sent.push(String(opts.body)); return new Response(answer); }
    return new Response(answer.startsWith('Success') ? 'Success|MA-20261225-0002' : '{}');
  };
  const DB = fakeD1('migrations/d1/0009_landing_results.sql', 'cloudflare-worker/schema-ip.sql');
  DB.raw.exec(INBOX);
  const post = async (id, landing, env = { DB }) => {
    const fd = new FormData(), wait = [];
    Object.entries({ RecordType: 'Order', EventID: id, Name: 'Test Buyer', Phone: '01712345678', Total: '1650', CartJSON: '[{"id":"A-1","qty":1}]', _ma_target: 'https://script.google.com/macros/s/AKfycbxZv7KU0JMY90576HoRF8wtHmEgW2ggkTxAoQKjO/exec', ...(landing ? { LandingPage: landing } : {}) }).forEach(([k, v]) => fd.append(k, v));
    const req = new Request('https://muslimabaya.com/_ma/order', { method: 'POST', body: fd, headers: { Origin: 'https://muslimabaya.com', 'CF-Connecting-IP': '103.4.5.6' } });
    const res = await worker.fetch(req, env, { waitUntil: (p) => wait.push(p) });
    await Promise.all(wait);
    return res.text();
  };
  const row = (id) => DB.raw.prepare('SELECT * FROM landing_orders WHERE event_id = ?').get(id);
  assert.equal(await post('order_lp_1', JSON.stringify({ page: PAGE, ad: { utm_source: 'facebook', utm_campaign: 'Eid <b>', fbclid: 'abc', evil: 'x' } })), 'Success|MA-20261225-0001');
  const got = row('order_lp_1');
  assert.deepEqual([got.page_id, got.product_id, got.total, got.utm_source, got.utm_campaign, got.fbclid, got.rejected], [PAGE, 'A-1', 1650, 'facebook', 'Eid b', 'abc', 0]);
  assert.ok(sent.length && !sent.join('').includes('LandingPage'));
  assert.ok(!DB.raw.prepare('SELECT payload FROM order_inbox').get().payload.includes('LandingPage'));
  assert.match(await post('order_lp_2', ''), /^Success/); assert.equal(row('order_lp_2'), undefined);
  assert.match(await post('order_lp_3', '{"page":"x\' OR 1"}'), /^Success/); assert.equal(row('order_lp_3'), undefined);

  // The table missing (migration not run yet) must not stop an order.
  const bare = fakeD1('cloudflare-worker/schema-ip.sql'); bare.raw.exec(INBOX);
  assert.match(await post('order_lp_4', JSON.stringify({ page: PAGE }), { DB: bare }), /^Success/);

  // shop.muslimabaya.com: the page's address carries the ad details.
  const body = new URLSearchParams({ RecordType: 'Order', EventID: 'order_shop_1', Phone: '01712345678', Total: '1400', CartJSON: '[{"id":"ABY-HAFEZA-1"}]', EventSourceUrl: 'https://shop.muslimabaya.com/?utm_source=facebook&utm_campaign=Hafeza' });
  await worker.fetch(new Request('https://shop.muslimabaya.com/api/order', { method: 'POST', body: body.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }), { DB }, { waitUntil() {} });
  assert.deepEqual([row('order_shop_1').page_id, row('order_shop_1').product_id, row('order_shop_1').utm_campaign], ['shop', 'ABY-HAFEZA-1', 'Hafeza']);

  const { markRejectedLandingOrders } = await lib('cloudflare-worker/landing-orders.js');
  DB.raw.exec("UPDATE order_inbox SET status = 'rejected' WHERE event_id = 'order_lp_1'");
  await markRejectedLandingOrders(DB);
  assert.equal(row('order_lp_1').rejected, 1);
});

test('visitors and figures: one visitor a day per page, refused orders left out, ads and Dhaka days', async () => {
  const { handleLandingVisit } = await lib('functions/api/landing-visit.js');
  const { results } = await lib('functions/_lib/landing/results.js');
  const DB = fakeD1('migrations/d1/0007_landing_pages.sql', 'migrations/d1/0009_landing_results.sql');
  DB.raw.exec(INBOX);
  DB.raw.exec(`INSERT INTO landing_pages (id, slug, name, product_id, status, created_at, updated_at) VALUES ('${PAGE}', 'a', 'A', 'A-1', 'published', 1, 1), ('lp_ffffffffffffffffff', 'b', 'B', 'A-1', 'draft', 1, 1)`);
  const now = Date.parse('2026-12-25T19:00:00Z'); // 26 December, 1 AM in Dhaka
  const visit = (body, { origin = 'https://muslimabaya.com', at = now, ua = 'Mozilla/5.0 (iPhone)' } = {}) => handleLandingVisit(new Request('https://muslimabaya.com/api/landing-visit', { method: 'POST', headers: { Origin: origin, 'User-Agent': ua }, body: JSON.stringify(body) }), { ORDERS_DB: DB }, { now: () => at });
  const A = 'v.aaaaaaaaaa', B = 'v.bbbbbbbbbb';
  assert.equal((await visit({ page: PAGE, visitor: A, source: 'facebook', campaign: 'Eid' })).status, 204);
  await visit({ page: PAGE, visitor: A });
  await visit({ page: PAGE, visitor: B, }, { at: now - 5 * 86400000 });
  assert.equal((await visit({ page: 'shop', visitor: A }, { origin: 'https://shop.muslimabaya.com' })).headers.get('Access-Control-Allow-Origin'), 'https://shop.muslimabaya.com');
  await visit({ page: 'lp_ffffffffffffffffff', visitor: A }); await visit({ page: PAGE, visitor: 'x' }); await visit({ page: PAGE, visitor: 'v.cccccccccc' }, { origin: 'https://evil.example' });
  await visit({ page: PAGE, visitor: 'v.dddddddddd' }, { ua: 'facebookexternalhit/1.1' });
  assert.deepEqual(DB.raw.prepare('SELECT page_id, day, visitor FROM landing_visits ORDER BY page_id, day').all().map((r) => Object.values(r).join(' ')), [PAGE + ' 2026-12-21 ' + B, PAGE + ' 2026-12-26 ' + A, 'shop 2026-12-26 ' + A]);

  const order = (id, at, source = '') => DB.raw.prepare('INSERT INTO landing_orders (event_id, page_id, created_at, total, utm_source, utm_campaign) VALUES (?, ?, ?, 1000, ?, ?)').run(id, PAGE, at, source, source && 'Eid');
  order('o1', now, 'facebook'); order('o2', now - 5 * 86400000); order('o3', now);
  DB.raw.exec("INSERT INTO order_inbox (event_id, created_at, updated_at, status, target, payload) VALUES ('o3', 1, 1, 'rejected', '', '')");
  const all = await results(DB, 0, now), today = await results(DB, 1, now);
  assert.deepEqual(all.total, { visitors: 2, orders: 2, value: 2000 });
  assert.deepEqual(all.pages[PAGE], { visitors: 2, orders: 2, value: 2000 });
  assert.deepEqual(today.pages[PAGE], { visitors: 1, orders: 1, value: 1000 });
  assert.deepEqual(today.ads[0], { page: PAGE, source: 'facebook', campaign: 'Eid', visitors: 1, orders: 1, value: 1000 });
  assert.equal(await results(fakeD1(), 0, now), null, 'before the migration');
});

test('migration 0009 only adds tables and can be undone', () => {
  const up = read('migrations/d1/0009_landing_results.sql');
  assert.ok(!/\b(DROP|ALTER|DELETE|UPDATE)\b/.test(up.replace(/--.*$/gm, '')));
  const db = new DatabaseSync(':memory:');
  db.exec(up); db.exec(up); db.exec(read('migrations/d1/0009_landing_results.down.sql'));
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type = 'table'").get().n, 0);
});

test('the Worker deploy uploads every file that the Worker imports', () => {
  const fs = require('node:fs'), path = require('node:path');
  const dir = path.resolve(__dirname, '../../cloudflare-worker');
  const deploy = fs.readFileSync(path.resolve(__dirname, '../../.github/workflows/worker-deploy.yml'), 'utf8');
  const seen = new Set(), todo = ['worker.js'];
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const m of fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/^(?:import|export)\b[^;]*?from\s+['"]\.\/([^'"]+)['"]/gm)) todo.push(m[1]);
  }
  assert.ok(seen.has('landing-orders.js') && seen.has('fraud-risk.js'));
  for (const file of seen) assert.ok(deploy.includes('-F "' + file + '=@cloudflare-worker/' + file + ';'), file + ' is not uploaded by worker-deploy.yml');
});
