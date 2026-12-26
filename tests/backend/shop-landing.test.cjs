// shop.muslimabaya.com edited in the admin panel: the saved content, its public API, the shop's own Worker, and the
// order it sends, checked with the order server's rules on the real catalog. Nothing goes to Cloudflare or Google.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '../..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const lib = (f) => import(path.join(root, f));
const ORIGIN = 'https://muslimabaya.com', SHOP = 'https://shop.muslimabaya.com';

function fakeD1(migrated = true) {
  const db = new DatabaseSync(':memory:');
  if (migrated) db.exec(read('migrations/d1/0008_shop_landing.sql'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    _run: () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => list.map((s) => s._run()) };
}
const makeEnv = (over = {}) => ({ ORDERS_DB: fakeD1(), ASSETS: { fetch: async (r) => { const f = path.join(root, new URL(r.url).pathname); return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response('', { status: 404 }); } }, ...over });
const login = async (_u, init) => new Response(JSON.stringify(init.body.get('Token') === 'owner' ? { ok: true, isOwner: true, role: 'admin', email: 'owner@example.com' } : init.body.get('Token') === 'staff' ? { ok: true, isOwner: false, role: 'staff' } : { ok: false, error: 'NOT_LOGGED_IN' }));
async function admin(env, action, body = {}, token = 'owner') {
  const { handleShopLandingAdmin } = await lib('functions/api/shop-landing-admin.js');
  const res = await handleShopLandingAdmin(new Request(ORIGIN + '/api/shop-landing-admin', { method: 'POST', body: JSON.stringify({ Token: token, action, ...body }) }), env, { fetch: login, cache: null });
  return { status: res.status, ...(await res.json()) };
}
async function live(env) {
  const { handleShopLanding } = await lib('functions/api/shop-landing.js');
  const res = await handleShopLanding(new Request(ORIGIN + '/api/shop-landing'), env, { cache: null });
  return { status: res.status, ...(await res.json()) };
}
const shopConfig = () => { const box = { window: {}, location: { search: '' } }; vm.runInNewContext(read('landing-shop/config.js'), box); return JSON.parse(JSON.stringify(box.window.LANDING_CONFIG)); };

/** The shop's Worker with a stand-in for the network: `api` answers the content request, orders are collected. */
let copy = 0;
async function shopWorker(api) {
  const file = path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shop-')), `worker${++copy}.mjs`);
  fs.writeFileSync(file, read('landing-shop/_worker.js'));
  const worker = (await import(file)).default, orders = [], rewrites = {};
  const original = { fetch: globalThis.fetch, HTMLRewriter: globalThis.HTMLRewriter };
  const run = async (request) => {
    globalThis.fetch = async (url, init) => {
      if (String(url) === ORIGIN + '/api/shop-landing') return api();
      if (/^https:\/\/script\.google\.com\//.test(String(url))) { orders.push(new URLSearchParams(init.body)); return new Response('Success|MA-1'); }
      throw new Error('unexpected request ' + url);
    };
    globalThis.HTMLRewriter = class { on(s, h) { (rewrites[s] ||= []).push(h); return this; } transform(r) { return r; } };
    try { return await worker.fetch(request, { ASSETS: { fetch: async (r) => { assert.equal(r.headers.get('If-None-Match'), null); return new Response('<html></html>', { headers: { 'Content-Type': 'text/html', ETag: '"x"' } }); } } }, { waitUntil() {} }); }
    finally { Object.assign(globalThis, original); }
  };
  return { run, orders, rewrites };
}
const orderForm = (cfg, cart, area, over = {}) => {
  const lines = cart.map(([id, size, qty]) => ({ p: cfg.products.find((x) => x.id === id), size, qty }));
  const pieces = lines.reduce((n, l) => n + l.qty, 0), sub = lines.reduce((n, l) => n + l.p.price * l.qty, 0);
  const charge = cfg.order.freeDeliveryQty && pieces >= cfg.order.freeDeliveryQty ? 0 : cfg.deliveryAreas.find((a) => a.id === area).charge;
  return { RecordType: 'Order', SiteTs: String(Date.now() - 60000), Name: 'Ayesha Khatun', Phone: '01712345678', Address: 'House 1, Road 2, Mirpur', District: area === 'inside' ? 'Dhaka' : 'ঢাকা সিটির বাইরে', Quantity: String(pieces), Total: String(sub + charge), Design: lines.map((l) => l.p.name).join('\n'), Site: 'shop', DeliveryArea: area,
    CartJSON: JSON.stringify(lines.map((l) => ({ id: l.p.id, name: l.p.name, qty: l.qty, price: l.p.price, size: l.size, variant: '' }))), ...over };
};
const post = (form) => new Request(SHOP + '/api/order', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: SHOP }, body: new URLSearchParams(form) });
async function verdict(order) {
  const { checkOrderPairs } = await lib('cloudflare-worker/order-validate.js');
  return checkOrderPairs([...order], JSON.parse(read('catalog-validation.json')), null);
}

test('the first content is the same as the shop page has in its own config.js', async () => {
  const { DEFAULT_CONTENT: d } = await lib('functions/_lib/shop/defaults.js');
  const c = shopConfig();
  for (const part of ['brand', 'hero', 'sections', 'order']) for (const key of Object.keys(d[part])) assert.deepEqual(d[part][key], c[part][key], part + '.' + key);
  assert.deepEqual(d.reviews, c.reviews.map((r) => r.image));
  d.products.forEach((p, i) => { for (const k of ['id', 'name', 'details', 'image', 'catalogId', 'productType', 'color']) assert.equal(p[k], c.products[i][k], k); });
  const { cleanContent } = await lib('functions/_lib/shop/content.js');
  assert.deepEqual(cleanContent(d), d, 'the first content passes the form check unchanged');
});

test('the prices built into the shop page match the catalog, so it also sells correctly without the main site', async () => {
  const { live: now } = await live(makeEnv()), c = shopConfig();
  assert.deepEqual(now.products.map((p) => [p.id, p.price, p.catalogId, p.productType, p.orderSizes]), c.products.map((p) => [p.id, p.price, p.catalogId, p.productType, p.orderSizes]));
  assert.deepEqual(now.deliveryAreas, c.deliveryAreas);
  assert.equal(now.order.freeDeliveryQty, c.order.freeDeliveryQty);
});

for (const [name, api] of [['saved content', async () => new Response(JSON.stringify(await live(makeEnv())))], ['main site unreachable', async () => { throw new Error('down'); }]]) {
  test('orders from the shop page are accepted by the order rules: ' + name, async () => {
    const shop = await shopWorker(api), cfg = name === 'saved content' ? (await live(makeEnv())).live : shopConfig();
    const carts = [[['hafeza-set', '54', 1]], [['hijab-niqab', '', 2]], [['hafeza-set', '50', 1], ['hijab-niqab', '', 1]], [['hafeza-set', '58', 2], ['hijab-niqab', '', 1]]];
    for (const area of ['inside', 'outside']) for (const cart of carts) {
      const form = orderForm(cfg, cart, area);
      assert.equal(await (await shop.run(post(form))).text(), 'Success|MA-1');
      const sent = shop.orders.at(-1), result = await verdict(sent);
      assert.equal(result.ok, true, `${area} ${JSON.stringify(cart)}: ${result.code}`);
      assert.equal(sent.get('PriceCheck'), 'OK');
      assert.equal(sent.get('Design'), form.Design, 'the names the customer saw are kept');
    }
    assert.equal((await verdict(new URLSearchParams(orderForm(cfg, carts[0], 'inside')))).code, 'UNKNOWN_PRODUCT', 'without the Worker step the order server would refuse it');
  });
}

test('every product and type offered in the editor can be ordered for the price it shows', async () => {
  const env = makeEnv(), got = await admin(env, 'get');
  assert.equal(got.status, 200);
  assert.ok(got.products.length > 5);
  const { resolveContent } = await lib('functions/_lib/shop/content.js');
  const { loadCatalog } = await lib('functions/_lib/landing/catalog.js');
  const catalog = await loadCatalog(env, ORIGIN, { cache: null }), refused = [];
  for (const p of got.products) for (const t of p.types) for (const askSize of [true, false]) {
    const cfg = resolveContent({ ...got.content, products: [{ id: 'x', name: 'X', details: '', image: 'images/black.webp', catalogId: p.id, productType: t.name, color: '', askSize }] }, catalog);
    const line = cfg.products[0];
    for (const [size, orderSize] of Object.entries(line.orderSizes)) {
      const form = orderForm(cfg, [['x', size, 1]], 'inside', { District: 'ঢাকা' });
      form.CartJSON = JSON.stringify([{ id: line.catalogId, name: 'X', qty: 1, price: line.price, size: orderSize, productType: line.productType }]);
      const v = await verdict(new URLSearchParams(form));
      if (!v.ok) refused.push([p.id, t.name, size, v.code].join(' | '));
    }
  }
  assert.deepEqual(refused, []);
});

test('saving: owner only, versions, conflicts and earlier saves', async () => {
  const env = makeEnv();
  assert.equal((await admin(env, 'get', {}, 'staff')).error, 'OWNER_ONLY');
  assert.equal((await admin(env, 'get', {}, 'nobody')).status, 401);
  const first = await admin(env, 'get');
  assert.equal(first.version, 0);
  const content = structuredClone(first.content);
  content.hero.announcement = '  ঈদ   অফার ';
  content.products[0].name = 'নতুন নাম';
  content.products[0].price = 1; // a price sent by the form is not kept
  const saved = await admin(env, 'save', { version: 0, content });
  assert.equal(saved.version, 1);
  assert.equal(saved.content.hero.announcement, 'ঈদ অফার');
  assert.equal('price' in saved.content.products[0], false);
  assert.equal((await admin(env, 'save', { version: 0, content })).error, 'CONFLICT');
  assert.equal((await admin(env, 'save', { version: 7, content })).error, 'CONFLICT');
  assert.equal((await admin(env, 'open', { version: 0 })).content.products[0].name, first.content.products[0].name);
  assert.equal((await admin(env, 'open', { version: 5 })).error, 'VERSION_NOT_FOUND');
  const now = await live(env);
  assert.equal(now.version, 1);
  assert.equal(now.live.products[0].name, 'নতুন নাম');
  assert.equal(now.live.products[0].price, 2385);
  assert.equal(JSON.stringify(now).includes('owner@example.com'), false, 'the public answer does not name the editor');
});

test('the form refuses what would break the page', async () => {
  const env = makeEnv(), { content } = await admin(env, 'get');
  const bad = async (change) => { const c = structuredClone(content); change(c); return (await admin(env, 'save', { version: 0, content: c })).error; };
  assert.equal(await bad((c) => { c.hero.images = []; }), 'NO_IMAGE');
  for (const u of ['javascript:alert(1)', 'http://x.example/a.webp', 'images/../admin.html', 'https://x.example/a")', '/images/a.webp']) assert.equal(await bad((c) => { c.hero.images = [u]; }), 'BAD_IMAGE', u);
  assert.equal(await bad((c) => { c.brand.phone = '123'; }), 'BAD_PHONE');
  assert.equal(await bad((c) => { c.brand.pageTitle = ' '; }), 'MISSING_TEXT');
  assert.equal(await bad((c) => { c.hero.offerEndsAt = 'soon'; }), 'BAD_DATE');
  assert.equal(await bad((c) => { c.products = []; }), 'BAD_PRODUCTS');
  assert.equal(await bad((c) => { c.products[1].id = c.products[0].id; }), 'BAD_PRODUCTS');
  assert.equal(await bad((c) => { c.products[0].catalogId = 'NOPE'; }), 'PRODUCT_NOT_FOUND');
  assert.equal(await bad((c) => { c.products[0].productType = 'Nope'; }), 'TYPE_NOT_FOUND');
  assert.equal((await admin(env, 'get')).version, 0);
});

test('the API answers 503 before the table exists, so the shop keeps its own content', async () => {
  assert.equal((await live(makeEnv({ ORDERS_DB: fakeD1(false) }))).status, 503);
  assert.equal((await admin(makeEnv({ ORDERS_DB: fakeD1(false) }), 'get')).error, 'NOT_MIGRATED');
});

test('the shop page gets the saved content, escaped, and the page script uses it', async () => {
  const env = makeEnv(), { content } = await admin(env, 'get');
  content.hero.badge = '</script><b>x'; content.hero.images = ['https://images.muslimabaya.com/a.webp', 'images/black.webp']; content.sections.features = ['<i>এক</i>'];
  assert.equal((await admin(env, 'save', { version: 0, content })).version, 1);
  const shop = await shopWorker(async () => new Response(JSON.stringify(await live(env))));
  const res = await shop.run(new Request(SHOP + '/', { headers: { 'If-None-Match': '"x"' } }));
  assert.equal(res.headers.get('ETag'), null);
  const el = () => { const o = { attrs: {}, append: (h) => { o.html = h; }, setAttribute: (k, v) => { o.attrs[k] = v; }, getAttribute: () => null, setInnerContent: (h) => { o.html = h; } }; return o; };
  const apply = (s) => { const e = el(); shop.rewrites[s].at(-1).element(e); return e; };
  assert.equal(apply('#mainImage').attrs.src, 'https://images.muslimabaya.com/a.webp');
  assert.equal(apply('#featureList').html, '<li>&lt;i&gt;এক&lt;/i&gt;</li>');
  const script = apply('head').html;
  assert.equal(script.split('</script>').length, 2);
  const box = { window: { LANDING_CONFIG: shopConfig() } };
  vm.createContext(box); vm.runInContext(script.slice('<script>'.length, -'</script>'.length), box); vm.runInContext(read('landing-shop/sites/shop.js'), box);
  const c = box.window.LANDING_CONFIG;
  assert.equal(c.hero.badge, '</script><b>x');
  assert.equal(c.hero.galleryStyle, 'glass3d', 'settings the editor does not have stay');
  assert.equal(c.marketing.metaPixelId, shopConfig().marketing.metaPixelId, 'the Pixel is untouched');
  assert.equal(c.order.apiUrl, '/api/order');
  const other = await shopWorker(async () => { throw new Error('must not be asked'); });
  await other.run(new Request('https://offer01.muslimabaya.com/'));
  assert.equal(other.rewrites['#mainImage'], undefined, 'other landing sites are not changed');
});

test('a product with variations by type and size is sold: off sizes hidden, own price used, mixed prices not offered', async () => {
  const { buildCatalog } = await lib('functions/_lib/landing/catalog.js');
  const { orderable } = await lib('functions/_lib/shop/content.js');
  const { readAssignment } = await lib('functions/_lib/landing/js-literal.js');
  const base = { id: 'set-1', name: 'Test Abaya', image: 'a.webp', price: 2000, color: 'black', sizes: ['50', '52', '54'], bodySizes: ['46'], types: ['Full Set', 'Hijab'], priceByType: { 'Full Set': 2000, Hijab: 900 }, category: 'abaya' };
  const view = (variations) => buildCatalog({ products: { abaya: [{ ...base, variations }] }, links: readAssignment(read('product-links-data.js'), 'PRODUCT_LINKS_DATA'), sections: readAssignment(read('product-catalog-sections.js'), 'CATALOG_SECTIONS'), config: readAssignment(read('product-config.js'), 'SITE_LINKS') }).byId.get('set-1');
  const size = (l, more) => ({ type: 'Full Set', size: 'Body 46 · Length ' + l, ...more });
  const ok = orderable(view([size(50, { price: 1900, regularPrice: 2200 }), size(52, { enabled: false }), size(54, { price: 1900 })]), 'Full Set');
  assert.equal(ok.price, 1900);
  assert.deepEqual(ok.orderSizes, { 50: 'Body 46 · Length 50', 54: 'Body 46 · Length 54' });
  assert.equal(orderable(view([size(50, { price: 1900 })]), 'Hijab').price, 900, 'the other type keeps its own price');
  assert.equal(orderable(view([size(50, { price: 1900 })]), 'Full Set').error, 'NOT_SUPPORTED', '50 costs 1900, the rest 2000');
  assert.equal(orderable(view([50, 52, 54].map((l) => size(l, { stockStatus: 'outofstock' }))), 'Full Set').inStock, false);
  assert.equal(orderable(view([size(50, { color: 'red' })]), 'Full Set').error, 'NOT_SUPPORTED', 'variations by colour need a colour choice');
});
