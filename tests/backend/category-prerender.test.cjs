// scripts/build-fast-photos.mjs + scripts/build-category-prerender.mjs: category pages arrive with their first products
// already in the page, and every small photo spot uses a small copy.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const pre = () => import(path.join(root, 'scripts/build-category-prerender.mjs'));
const fast = () => import(path.join(root, 'scripts/build-fast-photos.mjs'));

test('a category page gets its first cards, visible before any script runs', async () => {
  const { loadRenderer, prerenderCategory, CARDS } = await pre();
  const part = loadRenderer('premium-two-piece').__maCategoryPrerender('premium-two-piece', CARDS);
  const cards = part.html.match(/<article /g) || [];
  assert.ok(cards.length > 0 && cards.length <= CARDS, cards.length + ' cards');
  assert.doesNotMatch(part.html, /card-img-hover/, 'no second photo that phones never show');
  const out = prerenderCategory(read('premium-two-piece.html'), part);
  assert.match(out, /<html[^>]* class="category-ready">/);
  assert.equal(out.split('data-prerendered="1"').length, 2);
  assert.match(out, /<link rel="preload" as="image"[^>]*fetchpriority="high">/);
  assert.equal(prerenderCategory(out, part), out, 'a second run changes nothing');
  assert.ok(out.includes('<!--ma-static-list-->'), 'the list for search engines stays');
});

test('sold-out products are not in the first screen when the store hides them', async () => {
  const { loadRenderer } = await pre();
  const ctx = loadRenderer('abaya');
  ctx.SITE_LINKS = Object.assign({}, ctx.SITE_LINKS, { hideOutOfStock: true });
  const list = ctx.CATEGORY_PRODUCTS.abaya;
  const gone = list[0];
  gone.stock = false; gone.inStock = false; gone.stockStatus = 'outofstock'; gone.stockQty = 0;
  const part = ctx.__maCategoryPrerender('abaya', 4);
  assert.doesNotMatch(part.html, /premium-card is-oos/);
});

test('only the first two photos load at once; the rest are started afterwards', async () => {
  const { loadRenderer } = await pre();
  const ctx = loadRenderer('premium-two-piece');
  const { html } = ctx.__maCategoryPrerender('premium-two-piece', 6);
  const pics = html.match(/<picture class="card-img-picture">[\s\S]*?<\/picture>/g);
  assert.equal(pics.length, 6);
  assert.deepEqual(pics.map((p) => p.includes('data-defer-src="')), [false, false, true, true, true, true]);
  assert.doesNotMatch(html, /<span class='cat-tile-photo'><img src='(?!data:)/, 'tiles wait');
  assert.doesNotMatch(html, / style="--sw:url\(/, 'photo colour dots wait');
  assert.equal(ctx.holdPhotos('<b style="--sw:#111"></b>', 0), '<b style="--sw:#111"></b>', 'plain colour dots show at once');
});

test('a quote in a photo address or name cannot break out of an attribute', async () => {
  const { loadRenderer } = await pre();
  assert.equal(loadRenderer('abaya').escapeHtml(`a' onerror='x" <b>`), 'a&#39; onerror=&#39;x&quot; &lt;b&gt;');
});

test('/borka and an empty category', async () => {
  const { loadRenderer } = await pre();
  assert.match(loadRenderer('borka').__maCategoryPrerender('borka', 2).html, /<article /);
  assert.equal(loadRenderer('no-such-category').__maCategoryPrerender('no-such-category', 2), null);
});

test('the page of a product saved after the deploy never shows the abaya cards', async () => {
  const { loadRenderer, prerenderCategory } = await pre();
  const { serveProductPage } = await import(path.join(root, 'functions/_lib/live-catalog.js'));
  const abaya = prerenderCategory(read('abaya.html'), loadRenderer('abaya').__maCategoryPrerender('abaya', 4), { hideSoldOut: true });
  const state = { sha: 'a'.repeat(40), savedAt: Date.now(), files: {}, index: { 'NEW-1': 'tops-kurti' }, names: { 'NEW-1': 'New kurti' } };
  const env = {
    STOCK_DB: { prepare: () => ({ bind: () => ({ first: async () => ({ v: JSON.stringify(state) }) }) }) },
    ASSETS: { fetch: async (r) => (/\/abaya$/.test(new URL(r.url).pathname) ? new Response(abaya) : new Response('', { status: 404 })) },
  };
  const res = await serveProductPage(new Request('https://muslimabaya.com/product/NEW-1'), env, 'NEW-1', async () => new Response('', { status: 404 }));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /data-product-id="NEW-1"/);
  assert.doesNotMatch(html, /ma-prerender|data-prerendered|category-ready|rel="preload" as="image"/);
});

test('small copies: every photo of a product is covered, a broken photo keeps the original', async () => {
  const { wantedPhotos, makeFastPhotos, photoKey } = await fast();
  const host = 'https://images.muslimabaya.com/images/uploads/';
  const want = wantedPhotos({ x: [{ image: host + 'a.webp', imageCard: host + 'a-card.webp', images: [host + 'b.webp', 'https://other.example/z.jpg'],
    colorVariants: [{ image: host + 'c.webp' }], variations: [{ image: '/images/d.webp' }] }] });
  assert.deepEqual(Object.fromEntries(want), { [host + 'a-card.webp']: 'ct', [host + 'a.webp']: 'mt', [host + 'b.webp']: 't', [host + 'c.webp']: 't', 'images/d.webp': 't' });
  want.delete('images/d.webp');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fast-'));
  const sharp = () => { const s = { rotate: () => s, resize: () => s, webp: () => s, toBuffer: async () => Buffer.from('small') }; return s; };
  const fetchImpl = async (u) => (u.endsWith('b.webp') ? new Response('', { status: 404 }) : new Response('x'.repeat(100), { headers: { 'content-type': 'image/webp' } }));
  const { map, made, failed } = await makeFastPhotos(want, { sharp, fetchImpl, dir });
  assert.equal(made, 5); assert.equal(failed, 1);
  assert.equal(map[host + 'b.webp'], undefined);
  assert.equal(fs.readdirSync(dir).length, 5);
  assert.equal((await makeFastPhotos(want, { sharp: null })).failed, want.size, 'no sharp: nothing is made, nothing breaks');
  assert.equal(photoKey('https://muslimabaya.com/images/d.webp?v=1'), 'images/d.webp');

  const ctx = { window: {}, console };
  vm.createContext(ctx); vm.runInContext(read('product-utils.js'), ctx);
  const w = ctx.window;
  assert.equal(w.maFastPhoto(host + 'a.webp', 't'), '');
  w.MA_FAST_PHOTOS = map;
  for (const kind of ['m', 't']) assert.ok(fs.existsSync(path.join(dir, path.basename(w.maFastPhoto(host + 'a.webp', kind)))));
  assert.equal(w.maFastPhoto(host + 'a.webp', 'c'), '');
  assert.match(w.maCardColors.swatch('Floral print', host + 'c.webp'), /^url\(\/images\/fast\/[0-9a-f]+-t\.webp\)/);
});

test('the build runs the steps in the right order', () => {
  const build = read('scripts/build-cloudflare.mjs');
  const at = ['build-fast-photos', 'build-product-seo', 'build-home-prerender', 'build-catalog-asset-versions', 'build-seo-settings', 'build-category-prerender', 'build-seo-audit'].map((s) => build.indexOf('scripts/' + s));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  assert.ok(at[0] > 0);
});
