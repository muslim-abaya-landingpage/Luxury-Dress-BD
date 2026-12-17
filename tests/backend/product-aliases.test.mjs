// A product whose link (slug) was renamed in Product Manager keeps working everywhere: the build
// redirects the old link, carts and orders move to the new ID, and its stock rows are moved.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { aliasPairs, withBlock, run, BEGIN } from '../../scripts/build-product-aliases.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('old links become redirects; a link still used by a product is never redirected', () => {
  const pairs = aliasPairs({
    a: [{ id: 'new-name', formerIds: ['OLD-1', 'old-2', 'new-name'] }, { id: 'OLD-3' }],
    b: [{ id: 'other', formerIds: ['OLD-3', 'bad link!'] }],
  });
  assert.deepEqual(pairs, [{ from: 'OLD-1', to: 'new-name' }, { from: 'old-2', to: 'new-name' }]);
  const text = withBlock('/a /b 301\n', pairs);
  assert.ok(text.startsWith(BEGIN));
  assert.match(text, /\/product\/OLD-1  \/product\/new-name  301/);
  assert.equal(withBlock(text, pairs), text, 'running twice gives the same file');
  assert.equal(withBlock(text, []).trim(), '/a /b 301');
});

test('the build step writes _redirects, seo-redirects.json and removes the stale old page', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-alias-'));
  fs.mkdirSync(path.join(dir, 'product'));
  fs.writeFileSync(path.join(dir, 'category-products.js'), 'window.CATEGORY_PRODUCTS={x:[{id:"new-id",formerIds:["TP-6"]}]};');
  fs.writeFileSync(path.join(dir, '_redirects'), '/x /y 302\n');
  fs.writeFileSync(path.join(dir, 'product', 'TP-6.html'), 'old');
  fs.writeFileSync(path.join(dir, 'product', 'new-id.html'), 'new');
  run(dir);
  assert.match(fs.readFileSync(path.join(dir, '_redirects'), 'utf8'), /\/product\/TP-6  \/product\/new-id  301/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'seo-redirects.json'), 'utf8'))['/product/tp-6'], { to: '/product/new-id', code: 301 });
  assert.equal(fs.existsSync(path.join(dir, 'product', 'TP-6.html')), false);
  assert.equal(fs.existsSync(path.join(dir, 'product', 'new-id.html')), true);
});

test('the Cloudflare build runs the step after the SEO settings', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/build-cloudflare.mjs'), 'utf8');
  assert.ok(src.indexOf("'scripts/build-seo-settings.mjs','scripts/build-product-aliases.mjs'") > 0);
});

test('order pricing accepts an old link and orders it under the current ID', () => {
  const code = fs.readFileSync(path.join(root, 'apps-script/Operations.gs'), 'utf8');
  const start = code.indexOf('function opsVerifiedPricing_');
  const fn = code.slice(start, code.indexOf('\n', start));
  const ctx = { opsCatalog_: () => ({ products: [{ id: 'new-id', formerIds: ['TP-6'], price: 1200 }] }), opsLinePrice_: (it, p) => p.price * (it.qty || 1), validateCouponCode_: () => null, Error, Object };
  vm.createContext(ctx);
  vm.runInContext(fn, ctx);
  const items = [{ id: 'TP-6', qty: 2 }];
  assert.equal(ctx.opsVerifiedPricing_(items, 80, '').subtotal, 2400);
  assert.equal(items[0].id, 'new-id');
  assert.throws(() => ctx.opsVerifiedPricing_([{ id: 'NOPE', qty: 1 }], 80, ''), /UNKNOWN_PRODUCT/);
});

test('stock rows move to the new ID without duplicating a row that already exists', () => {
  const code = fs.readFileSync(path.join(root, 'apps-script/LiveStock.gs'), 'utf8');
  const fn = code.slice(code.indexOf('function adminStockRenameProducts_'));
  const sheet = (rows) => ({ rows, getDataRange() { return { getValues: () => this.rows.map((r) => r.slice()) }; }, getRange(r, c) { const self = this; return { setValue(v) { self.rows[r - 1][c - 1] = v; } }; } });
  const variants = sheet([['Product ID', 'Name', 'Cat', 'Variant'], ['TP-6', 'x', 'c', 'Body 46'], ['TP-6', 'x', 'c', 'Body 48'], ['new-id', 'x', 'c', 'Body 48'], ['KEEP', 'y', 'c', '']]);
  const legacy = sheet([['Product ID', 'Name', 'Qty'], ['TP-6', 'x', 3]]);
  const live = sheet([['Product ID', 'In Stock'], ['TP-6', true], ['new-id', true]]);
  const ctx = {
    verifyAdminSession_: () => ({ ok: true, role: 'admin' }), requireOwnerAdmin_: () => null,
    param_: (e, k) => e.parameter[k] || '', LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ensureStockVariantsSheet_: () => variants, ensureStockSheet_: () => legacy, liveStockSheet_: () => live, String,
  };
  vm.createContext(ctx);
  vm.runInContext(fn, ctx);
  const res = ctx.adminStockRenameProducts_({ parameter: { Token: 't', Pairs: 'TP-6>new-id,bad id>x' } });
  assert.equal(res.ok, true);
  assert.equal(res.moved, 2);
  assert.deepEqual(variants.rows.map((r) => r[0] + '|' + r[3]), ['Product ID|Variant', 'new-id|Body 46', 'TP-6|Body 48', 'new-id|Body 48', 'KEEP|']);
  assert.equal(legacy.rows[1][0], 'new-id');
  assert.equal(live.rows[1][0], 'TP-6', 'the new ID already has its own switch: the old row is left');
  assert.equal(ctx.adminStockRenameProducts_({ parameter: { Token: 't', Pairs: 'TP-6>new-id' } }).moved, 0, 'repeating moves nothing more');
});

test('Product Manager records the old link when a published product is renamed and moves stock after publishing', () => {
  const html = fs.readFileSync(path.join(root, 'product-manager.html'), 'utf8');
  assert.match(html, /var oldSlug = p\.id; p\.id = idv; noteProductRename\(p, oldSlug\);/);
  assert.match(html, /var oldLink = p\.id; p\.id = v; noteProductRename\(p, oldLink\);/);
  assert.match(html, /savedSnapshot=snapshot;rememberPhotoViews\(\);try\{syncRenamedStock\(\);\}catch\(e\)\{\}/);
  const utils = fs.readFileSync(path.join(root, 'product-utils.js'), 'utf8');
  assert.match(utils, /"extraCategories", "formerIds"\]/, 'the catalog keeps formerIds');
});
