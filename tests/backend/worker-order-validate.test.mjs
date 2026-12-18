// The Worker checks an order with a word-for-word copy of the Apps Script rules (cloudflare-worker/order-validate.js,
// built by scripts/build-worker-order-validate.mjs). These tests make sure the copy is current and that it reaches
// the same verdict as the Apps Script itself for every product in the catalog.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSource, extractFunction } from '../../scripts/build-worker-order-validate.mjs';
import { checkOrderPairs, edgeErrorText, EDGE_BLOCK_CODES } from '../../cloudflare-worker/order-validate.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const catalog = JSON.parse(read('catalog-validation.json'));

test('generated order-validate.js is up to date with the Apps Script source', () => {
  assert.equal(read('cloudflare-worker/order-validate.js'), buildSource(),
    'run: node scripts/build-worker-order-validate.mjs');
});

// The Apps Script's own functions, run as they are.
function appsScript() {
  const ctx = {
    console, Logger: { log() {} }, Utilities: {}, UrlFetchApp: {}, SpreadsheetApp: {}, LockService: {}, Session: {},
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) }
  };
  vm.createContext(ctx);
  vm.runInContext(read('apps-script/SizeCore.gs'), ctx);
  vm.runInContext(read('apps-script/Operations.gs'), ctx);
  vm.runInContext('this.opsCatalog_ = function () { return __cat; };', ctx);
  ctx.__cat = catalog;
  return ctx;
}

function sizeCandidates(p) {
  const out = new Set(['', 'Body 999 · Length 999']);
  (p.sizes || []).forEach((s) => out.add(typeof s === 'object' ? String(s.value) : String(s)));
  const bodies = (p.bodySizes && p.bodySizes.length) ? p.bodySizes : [p.bodyLabel].filter(Boolean);
  const lens = (p.dressLengths && p.dressLengths.length) ? p.dressLengths : (p.lengths || []);
  bodies.slice(0, 3).forEach((b) => {
    if (p.lengthLabel) out.add('Body ' + b + ' · Length ' + p.lengthLabel);
    lens.slice(0, 2).forEach((l) => {
      out.add('Body ' + b + ' · Length ' + l);
      (p.palazzoLengths || []).slice(0, 1).forEach((pl) => out.add('Body ' + b + ' · Length ' + l + ' · Palazzo ' + pl));
    });
  });
  out.add('Custom (L:44 / W:40)');
  return [...out];
}

function pairsFor(line, total, district) {
  return Object.entries({
    RecordType: 'Order', SiteTs: String(Date.now() - 60000), _hp: '', Name: 'Parity Test', Phone: '01971642683',
    Address: 'Parity test address, Dhaka', District: district, Quantity: String(line.qty), Total: String(total),
    Design: '1. ' + line.name, Product_1: '1. ' + line.name, CartJSON: JSON.stringify([line]), CouponCode: ''
  });
}

test('worker check gives the Apps Script verdict for every catalog product and size', () => {
  const gs = appsScript();
  const delivery = catalog.delivery || {};
  const dhaka = Number.isFinite(parseInt(delivery.dhaka, 10)) ? parseInt(delivery.dhaka, 10) : 80;
  let compared = 0, accepted = 0;
  for (const p of catalog.products) {
    const types = p.prices ? Object.keys(p.prices) : [''];
    for (const productType of types.slice(0, 2)) {
      for (const size of sizeCandidates(p)) {
        const line = { id: p.id, name: p.name, qty: 1, price: p.price, size, color: '', productType, category: p.category };
        let expected;
        try {
          const subtotal = gs.opsLinePrice_(JSON.parse(JSON.stringify(line)), p);
          const charge = p.virtual === true ? 0 : dhaka;
          expected = { ok: true, total: subtotal + charge };
        } catch (err) {
          expected = { ok: false, code: String(err.message || err) };
        }
        const got = checkOrderPairs(pairsFor(line, expected.ok ? expected.total : 1000, 'ঢাকা'), catalog);
        if (expected.ok) {
          assert.equal(got.ok, true, p.id + ' "' + size + '" ' + productType + ' → ' + JSON.stringify(got));
          accepted++;
        } else {
          assert.equal(got.ok, false, p.id + ' "' + size + '"');
          assert.equal(got.code, expected.code, p.id + ' "' + size + '"');
        }
        compared++;
      }
    }
  }
  assert.ok(compared > 300, 'compared ' + compared);
  assert.ok(accepted > 50, 'accepted ' + accepted);
});

test('the single-size two-piece order from 19-12-2026 is accepted; wrong size and price are refused', () => {
  const line = { id: 'DR-02', name: 'x', qty: 1, price: 550, size: 'Body 42 (Free size) · Length 37-38 inch', color: 'pink', productType: '', category: 'premium-two-piece' };
  assert.equal(checkOrderPairs(pairsFor(line, 630, 'ঢাকা'), catalog).ok, true);
  assert.equal(checkOrderPairs(pairsFor({ ...line, size: 'Body 50 · Length 37-38 inch' }, 630, 'ঢাকা'), catalog).code, 'INVALID_SIZE');
  assert.equal(checkOrderPairs(pairsFor(line, 500, 'ঢাকা'), catalog).code, 'PRICE_CHANGED');
  assert.equal(checkOrderPairs(pairsFor({ ...line, id: 'NO-SUCH' }, 630, 'ঢাকা'), catalog).code, 'UNKNOWN_PRODUCT');
});

test('problems of the check itself never refuse an order', () => {
  const line = { id: 'DR-02', name: 'x', qty: 1, price: 550, size: 'Body 42 (Free size) · Length 37-38 inch', color: '', productType: '', category: '' };
  const noCatalog = checkOrderPairs(pairsFor(line, 630, 'ঢাকা'), null);
  assert.equal(noCatalog.ok, false);
  assert.equal(noCatalog.infra, true);
  const tooFast = checkOrderPairs(pairsFor(line, 630, 'ঢাকা').map(([k, v]) => [k, k === 'SiteTs' ? String(Date.now()) : v]), catalog);
  assert.equal(tooFast.infra, true);
  // A coupon is decided by the Apps Script (the coupon list is in the Google Sheet): the total is not checked.
  const withCoupon = pairsFor(line, 400, 'ঢাকা').map(([k, v]) => [k, k === 'CouponCode' ? 'SAVE' : v]);
  assert.equal(checkOrderPairs(withCoupon, catalog).ok, true);
  assert.ok(!EDGE_BLOCK_CODES.includes('OUT_OF_STOCK'));
});

test('refusal text is the same text the Apps Script answers', () => {
  const ctx = {};
  vm.runInNewContext(extractFunction(read('apps-script/Code.gs'), 'orderErrorMessage_') + '\nthis.f = orderErrorMessage_;', ctx);
  for (const code of ['INVALID_SIZE', 'PRICE_CHANGED', 'UNKNOWN_PRODUCT']) {
    assert.equal(edgeErrorText(code), 'Error|' + ctx.f(code) + ' (' + code + ')');
  }
  assert.equal(edgeErrorText('INVALID_PHONE'), 'Error|' + ctx.f('INVALID_PHONE') + ' (INVALID_PHONE)');
  assert.ok(edgeErrorText('INVALID_SIZE').startsWith('Error|'));
});

test('worker wiring: switch defaults to off, check only refuses first attempts, module is deployed', () => {
  const w = read('cloudflare-worker/worker.js');
  assert.match(w, /import \{ checkOrderPairs, edgeErrorText \} from '\.\/order-validate\.js';/);
  assert.match(w, /getSiteSetting\(env, 'edge_order_validation'\) \|\| 'off'/);
  assert.match(w, /if \(edge && !edge\.ok && !edge\.infra && priorAttempts === 0\)/);
  assert.match(w, /if \(edgeMode === 'shadow'\) \{\s*ctx\.waitUntil\(runEdgeCheck/);
  const wf = read('.github/workflows/worker-deploy.yml');
  assert.match(wf, /order-validate\.js=@cloudflare-worker\/order-validate\.js/);
  assert.match(read('migrations/d1/0006_edge_orders.sql'), /CREATE TABLE IF NOT EXISTS orders/);
});
