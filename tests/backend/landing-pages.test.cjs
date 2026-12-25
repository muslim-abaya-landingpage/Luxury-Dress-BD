// Landing Page Manager: catalog reading, D1 store, owner API and the public /lp/ page, on a node:sqlite copy of
// the tables in migrations/d1/0007_landing_pages.sql. Nothing goes to Cloudflare, Google or Meta.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '../..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const lib = (f) => import(path.join(root, 'functions', f));
const ORIGIN = 'https://muslimabaya.com';

function fakeD1(migrated = true) {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    _run: () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  if (migrated) db.exec(read('migrations/d1/0007_landing_pages.sql'));
  return {
    prepare: (sql) => stmt(sql), _db: db,
    batch: async (list) => { db.exec('BEGIN'); try { const out = list.map((s) => s._run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}

const CATALOG = `/* note */ window.CATEGORY_PRODUCTS = {
  abaya: [
    { id: "A-1", name: "Elegant Abaya", image: "/images/a 1.jpeg", images: ["/images/a2.webp"], price: 1500, regularPrice: 1800, sizes: ["52","54"], fabric: "Cherry", colorVariants: [{color:"black",colorLabel:"Black",image:"/images/a2.webp"}], formerIds: ["OLD-1"], descriptionHtml: "<p>Soft &amp; light</p><script>alert(1)</script><ul><li>One</li></ul>", },
    { id: "A-2", name: "Draft Abaya", image: "/images/d.webp", price: 900, status: "draft" },
    { id: "A-3", name: "Sold <b>Out</b> \\"Abaya\\"", image: "/images/s.webp", price: 900, inStock: false, types: ["Set","Only"], priceByType: {"Set": 900, "Only": 700} },
  ],
};`;
const files = (catalog = CATALOG) => ({
  '/category-products.js': catalog, '/product-links-data.js': 'window.PRODUCT_LINKS_DATA = { abaya: [] };',
  '/product-catalog-sections.js': 'window.CATALOG_SECTIONS = [{ key: "abaya", menu: "Abaya" }];',
  '/product-config.js': 'window.SITE_LINKS = {"catalog":{"mode":"overlay"},"order":{"whatsapp":"https://wa.me/8801000000000"},"delivery":{"dhaka":70,"outside":130,"freeQty":0}};',
  '/live-build.json': JSON.stringify({ sha: 'f'.repeat(40), commitTime: 1, history: [] }),
});
const makeEnv = (over = {}) => {
  const served = over.files || files();
  return { ORDERS_DB: fakeD1(), ASSETS: { fetch: async (r) => { const b = served[new URL(r.url).pathname]; return b ? new Response(b) : new Response('', { status: 404 }); } }, ...over };
};
const loginFetch = async (_u, init) => {
  const t = init.body.get('Token');
  return new Response(JSON.stringify(t === 'owner' ? { ok: true, isOwner: true, role: 'admin', email: 'owner@example.com' } : t === 'staff' ? { ok: true, isOwner: false, role: 'staff' } : { ok: false, error: 'NOT_LOGGED_IN' }));
};
async function fresh() {
  (await lib('_lib/landing/catalog.js'))._resetCatalogMemo();
  (await lib('_lib/live-catalog.js'))._resetDeployedMemo();
}
async function call(env, action, body = {}, { token = 'owner', headers = {} } = {}) {
  const { handleLandingAdmin } = await lib('api/landing-admin.js');
  const res = await handleLandingAdmin(new Request(ORIGIN + '/api/landing-admin', { method: 'POST', headers, body: JSON.stringify({ Token: token, action, ...body }) }), env, { fetch: loginFetch, cache: null });
  return { status: res.status, ...(await res.json()) };
}
async function open(env, url, method = 'GET') {
  const { serveLanding } = await lib('_lib/landing/serve.js');
  return serveLanding(new Request(ORIGIN + url, { method }), env, { cache: null });
}
test.beforeEach(fresh);

test('literal reader gives exactly what the browser gets from the real catalog files, without running them', async () => {
  const { readAssignment, parseLiteral } = await lib('_lib/landing/js-literal.js');
  const sandbox = { window: {} };
  for (const [f, n] of [['category-products.js', 'CATEGORY_PRODUCTS'], ['product-links-data.js', 'PRODUCT_LINKS_DATA'], ['product-catalog-sections.js', 'CATALOG_SECTIONS'], ['product-config.js', 'SITE_LINKS']]) {
    vm.runInNewContext(read(f), sandbox);
    assert.deepEqual(JSON.parse(JSON.stringify(readAssignment(read(f), n))), JSON.parse(JSON.stringify(sandbox.window[n])), f);
  }
  assert.deepEqual(parseLiteral(`{a:'x\\'y\\u0041',"b":[1,-2.5e2,],/*c*/ d:null, // e\n}`), { a: "x'yA", b: [1, -250], d: null });
  for (const bad of ['alert(1)', '{a:b()}', '"open', '{a:1', '[1 2]', '`${x}`']) assert.throws(() => parseLiteral(bad), /BAD_LITERAL/);
});

test('every real product: landing price, regular price and stock equal the storefront and the order server file', async () => {
  const { readAssignment } = await lib('_lib/landing/js-literal.js');
  const { buildCatalog } = await lib('_lib/landing/catalog.js');
  const win = { addEventListener() {} };
  const box = vm.createContext({ window: win });
  for (const f of ['product-config.js', 'product-catalog-sections.js', 'product-links-data.js', 'category-products.js', 'product-utils.js']) vm.runInContext(read(f), box);
  const shop = win.maCatalog.normalizeAll(win.CATEGORY_PRODUCTS, win.PRODUCT_LINKS_DATA);
  const c = buildCatalog({ products: readAssignment(read('category-products.js'), 'CATEGORY_PRODUCTS'), links: readAssignment(read('product-links-data.js'), 'PRODUCT_LINKS_DATA'), sections: readAssignment(read('product-catalog-sections.js'), 'CATALOG_SECTIONS'), config: readAssignment(read('product-config.js'), 'SITE_LINKS') });
  const order = new Map(JSON.parse(read('catalog-validation.json')).products.map((p) => [String(p.id), p]));
  let n = 0;
  Object.values(shop).flat().filter((p) => !p._extraCategory).forEach((p) => {
    const v = c.byId.get(String(p.id));
    assert.ok(v && v.published, p.id);
    assert.equal(v.price, p.price, p.id);
    assert.equal(v.inStock, win.maCatalog.isInStock(p), p.id);
    assert.equal(v.images[0].replace(/^\//, ''), String(p.image).replace(/^\//, ''), p.id);
    if (order.has(String(p.id)) && !p._saleRaw) assert.equal(v.price, order.get(String(p.id)).price, p.id);
    n++;
  });
  assert.ok(n > 0);
  assert.equal(globalThis.window, undefined, 'the server never keeps a fake window');
});

test('create → publish → open: catalog facts, own texts, SEO, one GTM loader, ad details passed on', async () => {
  const env = makeEnv();
  const made = await call(env, 'create', { productId: 'A-1', overrides: { title: 'ঈদ <i>অফার</i>', offer: 'Eid', price: 1, stock: 99, seoTitle: 'Eid Abaya' } });
  assert.equal(made.status, 200);
  assert.equal(made.page.slug, 'elegant-abaya');
  assert.equal(made.page.status, 'draft');
  assert.deepEqual(Object.keys(made.page.overrides).sort(), ['offer', 'seoTitle', 'title'], 'price and stock can not be overridden');
  assert.equal((await open(env, '/lp/elegant-abaya')).status, 404, 'a draft is not public');
  assert.equal((await call(env, 'publish', { id: made.page.id })).page.status, 'published');
  const res = await open(env, '/lp/elegant-abaya?utm_source=facebook&fbclid=abc&evil=%22x');
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /<title>Eid Abaya<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/muslimabaya\.com\/lp\/elegant-abaya">/);
  assert.match(html, /৳1,500/); assert.match(html, /<del>৳1,800<\/del>/);
  assert.match(html, /ঢাকা ৳70, ঢাকার বাইরে ৳130/);
  assert.match(html, /ঈদ &lt;i&gt;অফার/);
  assert.match(html, /<a class="cta" href="#order">/); assert.match(html, /<form class="of"/);
  assert.ok(!html.includes('evil') && !html.includes('alert(1)') && html.includes('Soft &amp; light') && html.includes('<li>One</li>'));
  assert.equal(html.split('GTM-ML7RL6BR').length - 1, 1);
  assert.ok(!/fbq\(|connect\.facebook\.net|1141629002088045|access_token/i.test(html), 'no second Pixel and no token');
  const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)[1]);
  assert.equal(ld.offers.price, '1500'); assert.equal(ld.image[0], 'https://muslimabaya.com/images/a%201.jpeg');
  assert.equal(await (await open(env, '/lp/elegant-abaya', 'HEAD')).text(), '');
});

test('the GTM loader is the same as on the checkout page', async () => {
  const { GTM_SNIPPET } = await lib('_lib/landing/page.js');
  assert.ok(read('checkout.html').includes('<script>' + GTM_SNIPPET + '</script>'));
});

test('a price change in the catalog shows on the page; nothing is copied into the landing table', async () => {
  const env = makeEnv();
  const { page } = await call(env, 'create', { productId: 'A-1' });
  await call(env, 'publish', { id: page.id });
  await fresh();
  env.ASSETS = makeEnv({ files: files(CATALOG.replace('price: 1500', 'price: 1450')) }).ASSETS;
  assert.match(await (await open(env, '/lp/elegant-abaya')).text(), /৳1,450/);
  const row = JSON.stringify(env.ORDERS_DB._db.prepare('SELECT * FROM landing_pages').all());
  assert.ok(!row.includes('1500'));
});

test('an unsaved deploy: the newest admin save is used, and a renamed product ID still works', async () => {
  const live = { sha: 'a'.repeat(40), savedAt: Date.now(), liveAssets: [], files: { 'category-products.js': CATALOG.replace('price: 1500', 'price: 1333') } };
  const env = makeEnv({ STOCK_DB: { prepare: () => ({ bind: () => ({ first: async () => ({ v: JSON.stringify(live) }) }) }) } });
  const { page } = await call(env, 'create', { productId: 'OLD-1' });
  assert.equal(page.productId, 'A-1');
  env.ORDERS_DB._db.exec("UPDATE landing_pages SET product_id = 'OLD-1'");
  await call(env, 'publish', { id: page.id });
  assert.match(await (await open(env, '/lp/elegant-abaya')).text(), /৳1,333/);
});

test('sold out, price range and hostile product names', async () => {
  const env = makeEnv();
  const { page } = await call(env, 'create', { productId: 'A-3', slug: 'Sold Out!' });
  assert.equal(page.slug, 'sold-out');
  await call(env, 'publish', { id: page.id });
  const html = await (await open(env, '/lp/sold-out')).text();
  assert.match(html, /স্টক শেষ/); assert.match(html, /৳700 – ৳900/); assert.match(html, /OutOfStock/);
  assert.ok(!html.includes('<b>Out</b>'));
});

test('addresses: unique, automatic -2, old ones redirect with the query, never handed to another page', async () => {
  const env = makeEnv();
  const a = (await call(env, 'create', { productId: 'A-1' })).page;
  const b = (await call(env, 'create', { productId: 'A-1' })).page;
  assert.equal(b.slug, 'elegant-abaya-2');
  assert.equal((await call(env, 'update', { id: b.id, version: 1, slug: 'elegant-abaya' })).error, 'SLUG_TAKEN');
  assert.equal((await call(env, 'update', { id: b.id, version: 1, slug: 'আবায়া' })).error, 'BAD_SLUG');
  await call(env, 'publish', { id: a.id });
  assert.equal((await call(env, 'update', { id: a.id, version: 2, slug: 'eid-abaya' })).page.slug, 'eid-abaya');
  const moved = await open(env, '/lp/elegant-abaya?fbclid=1');
  assert.equal(moved.status, 301); assert.equal(moved.headers.get('location'), ORIGIN + '/lp/eid-abaya?fbclid=1');
  assert.equal((await open(env, '/lp/Eid-Abaya/')).headers.get('location'), ORIGIN + '/lp/eid-abaya');
  assert.equal((await call(env, 'create', { productId: 'A-1', slug: 'elegant-abaya' })).error, 'SLUG_TAKEN');
  assert.equal((await call(env, 'update', { id: a.id, version: 3, slug: 'elegant-abaya' })).page.slug, 'elegant-abaya', 'a page may take its own old address back');
  assert.equal((await open(env, '/lp/eid-abaya')).headers.get('location'), ORIGIN + '/lp/elegant-abaya');
});

test('status flow: stale edits refused, unpublish, archive, restore, delete frees the address', async () => {
  const env = makeEnv();
  const { page } = await call(env, 'create', { productId: 'A-1', overrides: { title: 'T' } });
  await call(env, 'publish', { id: page.id });
  assert.equal((await call(env, 'update', { id: page.id, version: 1, name: 'old copy' })).error, 'CONFLICT');
  assert.equal((await call(env, 'delete', { id: page.id })).error, 'BAD_STATUS', 'a live page can not be deleted');
  const copy = (await call(env, 'duplicate', { id: page.id })).page;
  assert.deepEqual([copy.status, copy.overrides.title, copy.slug], ['draft', 'T', 'elegant-abaya-2']);
  await call(env, 'unpublish', { id: page.id });
  assert.equal((await open(env, '/lp/elegant-abaya')).status, 404);
  await call(env, 'archive', { id: page.id });
  assert.equal((await call(env, 'publish', { id: page.id })).error, 'BAD_STATUS');
  assert.equal((await call(env, 'restore', { id: page.id })).page.status, 'draft');
  assert.equal((await call(env, 'delete', { id: page.id })).ok, true);
  assert.equal((await call(env, 'get', { id: page.id })).error, 'PAGE_NOT_FOUND');
  assert.deepEqual((await call(env, 'list')).pages.map((p) => p.id), [copy.id]);
  assert.equal((await call(env, 'create', { productId: 'A-1' })).page.slug, 'elegant-abaya');
});

test('an unpublished or missing product can not be published and hides the page', async () => {
  const env = makeEnv();
  const { page } = await call(env, 'create', { productId: 'A-2' });
  assert.equal((await call(env, 'publish', { id: page.id })).error, 'PRODUCT_NOT_PUBLISHED');
  assert.equal((await call(env, 'create', { productId: 'NOPE' })).error, 'PRODUCT_NOT_FOUND');
  env.ORDERS_DB._db.exec("UPDATE landing_pages SET status = 'published'");
  const res = await open(env, '/lp/' + page.slug);
  assert.equal(res.status, 404); assert.equal(res.headers.get('x-robots-tag'), 'noindex');
});

test('owner only: login, staff, other sites, size and missing tables', async () => {
  const env = makeEnv();
  assert.equal((await call(env, 'list', {}, { token: '' })).status, 401);
  assert.equal((await call(env, 'list', {}, { token: 'bad' })).status, 401);
  assert.equal((await call(env, 'list', {}, { token: 'staff' })).status, 403);
  assert.equal((await call(env, 'list', {}, { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call(env, 'create', { productId: 'A-1', name: 'x'.repeat(70000) })).status, 413);
  assert.equal((await call(env, 'create', { productId: 'A-1', overrides: { images: ['javascript:alert(1)'] } })).error, 'BAD_IMAGE');
  assert.equal((await call(makeEnv({ ORDERS_DB: fakeD1(false) }), 'list')).error, 'NOT_MIGRATED');
  assert.equal((await open(makeEnv({ ORDERS_DB: fakeD1(false) }), '/lp/any-page')).status, 404);
});

test('preview shows unsaved edits, stores nothing, is not tracked or indexed', async () => {
  const env = makeEnv();
  const { html } = await call(env, 'preview', { productId: 'A-1', overrides: { title: 'Unsaved' } });
  assert.match(html, /<h1>Unsaved<\/h1>/); assert.match(html, /noindex/);
  assert.ok(!html.includes('GTM-'));
  assert.equal((await call(env, 'list')).pages.length, 0);
});

test('routing: /lp/ reaches Functions and the middleware', async () => {
  assert.ok(JSON.parse(read('_routes.json')).include.includes('/lp/*'));
  const { onRequest } = await lib('_middleware.js');
  const res = await onRequest({ request: new Request(ORIGIN + '/lp/none'), env: makeEnv(), next: () => new Response('static') });
  assert.equal(res.status, 404); assert.match(await res.text(), /পেজটি এখন নেই/);
});

test('migration only adds tables and can be undone', () => {
  const up = read('migrations/d1/0007_landing_pages.sql');
  assert.ok(!/\b(DROP|ALTER|DELETE|UPDATE)\b/.test(up.replace(/--.*$/gm, '')));
  const db = new DatabaseSync(':memory:');
  db.exec(up); db.exec(up); db.exec(read('migrations/d1/0007_landing_pages.down.sql'));
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type = 'table'").get().n, 0);
});

test('htmlToLines keeps only the text, whatever the markup looks like', async () => {
  const { htmlToLines } = await import('../../functions/_lib/landing/catalog.js');
  assert.deepEqual(htmlToLines('<p>A &amp; B</p><ul><li>x</li><li>y</li></ul>'), ['A & B', '• x', '• y']);
  assert.deepEqual(htmlToLines('a<script>alert(1)</script>b<STYLE>p{}</STYLE >c'), ['a b c']);
  assert.ok(!/<|alert/.test(htmlToLines('<scr<script>ipt>alert(1)</script>y').join('')));
  assert.deepEqual(htmlToLines('size < 40'), ['size < 40']);
});

test('templates: every one shows the same facts and one order form, and changing it keeps texts and photos', async () => {
  const env = makeEnv();
  const { templates } = await call(env, 'list');
  assert.deepEqual(templates.map((t) => t.id), ['premium-fashion', 'single-product', 'abaya-collection', 'two-piece-dress', 'panjabi']);
  let { page } = await call(env, 'create', { productId: 'A-1', slug: 'one', overrides: { title: 'Eid title', description: 'Own text', images: ['/images/a2.webp'] } });
  ({ page } = await call(env, 'publish', { id: page.id }));
  const looks = new Set();
  for (const t of templates) {
    const before = page;
    ({ page } = await call(env, 'update', { id: page.id, version: page.version, template: t.id }));
    assert.equal(page.template, t.id);
    assert.deepEqual([page.slug, page.status, page.overrides], [before.slug, before.status, before.overrides]);
    const html = await (await open(env, '/lp/one')).text();
    const preview = (await call(env, 'preview', { productId: 'A-1', template: t.id, overrides: page.overrides })).html;
    assert.ok(html.includes('class="t-' + t.id + '"') && preview.includes('class="t-' + t.id + '"'));
    for (const once of ['<h1>Eid title</h1>', 'id="order"', 'Own text', 'class="track"', 'class="facts"', 'id="lpOrder"']) assert.equal(html.split(once).length - 1, 1, t.id + ' ' + once);
    assert.ok(html.includes('৳1,500'));
    assert.ok(!/undefined|\[object/.test(html), t.id);
    looks.add(html.replace(/<style>[\s\S]*?<\/style>/, '').replace('t-' + t.id, ''));
  }
  assert.ok(looks.size >= 4, 'the templates order the parts differently');
  assert.equal((await call(env, 'update', { id: page.id, version: page.version, template: 'nope' })).error, 'BAD_TEMPLATE');
});
