// Guards against losing a website order (18 Dec 2026: an order for "Elegant Dubai Silk Long Shirt",
// size "Body 48 · Length 48 · Palazzo 40", was refused because only the Palazzo 44 sizes were set up
// in StockVariants; the customer had already seen "Success").
// 1. A size that is simply not set up in stock no longer refuses the order: it is saved and flagged.
// 2. A real out-of-stock size still refuses the order.
// 3. A queued retry is not refused as EXPIRED just because it is retried later.
// 4. Problem alerts carry the address, products and sizes so the owner can act without D1.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const code = fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8');
const { orderSummary, refreshSiteTsForRetry, clearTrapField, TRAP_NOTE } = await import(path.join(root, 'cloudflare-worker/worker.js'));

function loadAppsScript() {
  const ctx = { console, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) } };
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: 'Code.gs' });
  return ctx;
}

const HEADER = ['Product ID', 'Product Name', 'Category', 'Variant', 'Tracked', 'Available', 'Reserved'];
const PID = 'elegant-dubai-silk-long-shirt-for-women';
const NAME = 'Elegant Dubai Silk Long Shirt for Women';
const stockRows = (available) => [HEADER,
  [PID, NAME, 'premium-two-piece', 'black · Palazzo 44', 'TRUE', available, 0],
  [PID, NAME, 'premium-two-piece', 'black · Body 48 · Length 48 · Sleeve 18 · Palazzo 44', 'TRUE', available, 0]];
const line = (size) => ({ id: PID, name: NAME, qty: 1, price: 1200, size, color: 'black', category: 'premium-two-piece' });

test('a size missing from the stock setup is flagged, not refused', () => {
  const ctx = loadAppsScript();
  const data = stockRows(12);
  const cart = [line('Body 48 · Length 48 · Palazzo 40')];
  assert.throws(() => ctx.trackedStockRequirements_(cart, data, true), /VARIANT_NOT_TRACKED:/, 'strict mode (admin confirm) still reports the gap');
  assert.doesNotThrow(() => ctx.trackedStockRequirements_(cart, data, false), 'website intake (allowUntracked) does not refuse it');
  const labels = ctx.untrackedStockVariantLabels_(cart, data);
  assert.equal(labels.length, 1);
  assert.match(labels[0], /Elegant Dubai Silk Long Shirt/);
  assert.deepEqual(Array.from(ctx.untrackedStockVariantLabels_([line('Body 48 · Length 48 · Palazzo 44')], data)), [], 'a set-up size is not flagged');
});

test('a real out-of-stock size still refuses the order', () => {
  const ctx = loadAppsScript();
  const reqs = ctx.trackedStockRequirements_([line('Body 48 · Length 48 · Palazzo 44')], stockRows(0), false);
  assert.throws(() => ctx.assertStockRequirementsAvailable_(reqs), /OUT_OF_STOCK:/);
});

test('order intake saves untracked sizes with a note and alerts with address and products', () => {
  assert.match(code, /reserveStockForOrderItems_\(validated\.cartItems, orderId, 'order-intake', \{ allowUntracked: true \}\)/);
  assert.match(code, /trackedStockRequirements_\(cartItems, data, !\(opts && opts\.allowUntracked\)\)/);
  assert.match(code, /STOCK_SETUP_MISSING: /);
  assert.match(code, /'ঠিকানা: ' \+ String\(validated\.address/);
  assert.match(code, /'পণ্য: ' \+ String\(/);
});

test('a queued retry carries a fresh SiteTs so Apps Script does not refuse it as EXPIRED', () => {
  const now = 1797616000000;
  const out = refreshSiteTsForRetry([['Name', 'A'], ['SiteTs', '1797000000000'], ['Phone', '01700000000']], now);
  assert.deepEqual(out, [['Name', 'A'], ['SiteTs', String(now - 5000)], ['Phone', '01700000000']]);
  assert.ok(refreshSiteTsForRetry([['Name', 'A']], now).some(([k, v]) => k === 'SiteTs' && v === String(now - 5000)));
  const worker = fs.readFileSync(path.join(root, 'cloudflare-worker/worker.js'), 'utf8');
  assert.match(worker, /const pairs = Array\.isArray\(decoded\.pairs\) \? refreshSiteTsForRetry\(clearTrapField\(decoded\.pairs\), now\) : null;/);
});

test('problem alerts include address, district, products, sizes and payment', () => {
  const pairs = [['Name', 'Jewel Ahmed'], ['Phone', '01768191192'], ['Address', 'Baby Shop, Madina Market, Sylhet'],
    ['District', 'ঢাকার বাইরে'], ['Design', '1. Elegant Dubai Silk Long Shirt for Women [Color: BLACK]'],
    ['CartJSON', JSON.stringify([{ id: PID, size: 'Body 48 · Length 48 · Palazzo 40' }])],
    ['PaymentMethod', 'Cash On Delivery'], ['Total', '1350']];
  const text = orderSummary({ event_id: 'order_1_x', payload: JSON.stringify({ version: 2, pairs }) });
  for (const want of ['Jewel Ahmed', '01768191192', 'ঠিকানা: Baby Shop, Madina Market, Sylhet (ঢাকার বাইরে)', 'পণ্য: 1. Elegant Dubai Silk',
    'সাইজ: Body 48 · Length 48 · Palazzo 40', 'পেমেন্ট: Cash On Delivery', 'মোট: ৳1350', 'EventID: order_1_x']) assert.ok(text.includes(want), want);
});

test('a filled trap field never loses an order: autofill is cleared, anything else is noted', () => {
  const get = (p, k) => (p.find((x) => x[0] === k) || [])[1];
  const base = [['Name', 'Test  Customer'], ['Phone', '01912345678'], ['Address', 'Test road, Dhaka'], ['SpecialNotes', 'note']];
  const same = clearTrapField([['_hp', 'test customer'], ...base]);
  assert.equal(get(same, '_hp'), ''); assert.equal(get(same, 'SpecialNotes'), 'note');
  const other = clearTrapField([['_hp', 'http://spam.example'], ...base]);
  assert.equal(get(other, '_hp'), ''); assert.equal(get(other, 'SpecialNotes'), 'note\n' + TRAP_NOTE);
  const clean = [['_hp', ''], ...base];
  assert.equal(clearTrapField(clean), clean);
});
