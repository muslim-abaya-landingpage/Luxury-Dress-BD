const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const checkout = read('checkout.html');
const code = read('apps-script/Code.gs');
const admin = read('apps-script/AdminOrders.gs');
const conversions = read('apps-script/ServerConversions.gs');
const list = read('admin-orders.html');
const detail = read('admin-order.html');
const tools = read('admin-order-tools.js');
const profit = read('apps-script/ProductProfit.gs');

test('owner-only checkout mode sends a test marker, while server validates the owner phone', () => {
  assert.match(checkout, /window\.MaTestOrderMode=true/);
  assert.match(checkout, /if \(window\.MaTestOrderMode === true\) formData\.append\('TestOrder', '1'\)/);
  assert.match(code, /param_\(e, 'TestOrder'\)[\s\S]*isOwnTestPhone_\(validated\.phone\)/);
  assert.match(code, /if \(testOrderRequested && !testOrder\) throw new Error\('TEST_ORDER_PHONE_REQUIRED'\)/);
  assert.match(code, /admIsTestOrderDataRow_\(r\)\) continue/);
  assert.match(profit, /admIsTestOrderDataRow_\(r\)\) continue/g);
  assert.match(code, /setValue\('TEST'\)/);
  assert.match(code, /reservedVariantCount = testOrder \? 0 : reserveStockForOrderItems_/);
  assert.match(code, /admIsTestOrderRow_\(sheet, row\)\) \{[\s\S]*?testStage === 'RESERVED'/);
  assert.match(code, /!testOrder && pricing\.couponRowIndex != null/);
});

test('test-order marker has its own stable Online Order column and old owner-phone orders remain recognizable', () => {
  assert.match(admin, /var ADM_COL_TEST_ORDER = 47;/);
  assert.match(admin, /var ADM_LAST_COL = 46;/);
  assert.match(code, /function ensureOnlineOrderTestOrderHeader_\(sheet\)/);
  assert.match(code, /current !== 'Test Order'/);
  assert.match(admin, /hasTestFlagHeader && rowCount \? sheet\.getRange/);
  assert.match(admin, /isTestOrder: admIsTestOrderDataRow_\(r\)/);
  assert.match(admin, /function admIsTestOrderRow_/);
  assert.match(admin, /counts\.test\+\+[\s\S]*?counts\.real\+\+/);
});

test('test orders never auto-dispatch to couriers or emit confirmed/delivered/refund conversion events', () => {
  assert.match(code, /if \(testOrder\) \{[\s\S]*?courier dispatch disabled[\s\S]*?\} else maybeAutoCourierAfterWebOrder_/);
  assert.match(admin, /if \(admIsTestOrderRow_\(sheet, row\)\) return \{ ok: false, error: 'TEST_ORDER_BLOCKED'/);
  assert.match(admin, /if \(admIsTestOrderRow_\(sheet, row\)\) return \{ capi: 'SKIP_TEST_ORDER'/);
  assert.match(admin, /if \(\(!isTestOrder \|\| releaseTestReservation\) && \(newStatus !== prevStatus \|\| releaseHeld\)/);
  assert.match(admin, /releaseTestReservation/);
  assert.match(code, /testStage === 'RESERVED' && \(newStatus === 'Cancelled' \|\| newStatus === 'Fake'\)/);
  assert.match(code, /admIsTestOrderRow_\(sheet, row\)\) return;/);
  assert.match(code, /code: 'SKIP_TEST_ORDER'/);
  assert.match(conversions, /scSendDeliveredEventForRow_\(sheet, row, vals, info\)[\s\S]*?SKIP_TEST_ORDER/);
  assert.match(conversions, /scSendCancelEventsForRow_\(sheet, row, vals, info, status\)[\s\S]*?SKIP_TEST_ORDER/);
});

test('admin UI automatically recognizes owner test-phone orders when a cached/older API response omits the flag', () => {
  assert.ok(list.includes('ownerTestPhoneSuffixes = ["1551642683", "1971642683"]'));
  assert.ok(list.includes('function isOwnerTestOrder(o)'));
  assert.ok(list.includes('markTestOrders(res.orders || [])'));
  assert.ok(list.includes('counts.test = Math.max'));
  assert.ok(detail.includes('ownerTestPhone'));
  assert.ok(detail.includes('if (ownerTestPhone) o.isTestOrder = true'));
});

test('admin orders page separates genuine orders from archived test, cancelled and fake orders', () => {
  assert.match(list, /archiveView \? "archive" : "active"/);
  assert.match(list, /\["archive", "All archived"\].*\["test", "Test orders"\]/);
  assert.match(list, /\["active", "New"\], \["all", "All"\][\s\S]*\["old", "Old records"\]/);
  assert.match(list, /var isArchived = isTest \|\| isCancelled \|\| isFake/);
  assert.match(list, /filter === "cancelled" && \(isTest \|\| !isCancelled\)/);
  assert.match(list, /filter === "fake" && \(isTest \|\| !isFake\)/);
  assert.match(list, /OrderView: archiveView \? "archive" : "real"/);
  assert.match(list, /counts\.archive = counts\.test \+ cancelledCount \+ fakeCount/);
  assert.match(list, /if \(archiveView\) \{[\s\S]*?ordInsights["']\)\.hidden = true/);
  assert.match(list, /Number\(archiveView \? counts\.archive : counts\.real\)/);
  assert.match(list, /ma-test-order-badge/);
  assert.match(list, /analyze\(all\.filter\(function \(o\) \{ return !o\.isTestOrder; \}\)\)/);
  assert.match(admin, /var orderView = String\(param_\(e, 'OrderView'\) \|\| 'real'\)/);
  assert.match(admin, /var isArchivedOrder = order\.isTestOrder \|\| \/\^\(cancelled\|canceled\|fake\|fraud\)\$\//);
  assert.match(admin, /orderView === 'archive' \? !isArchivedOrder : isArchivedOrder/);
  assert.match(detail, /id="oTestOrderBadge" hidden>TEST ORDER/);
  assert.match(detail, /cbtn\.disabled = !!o\.isTestOrder/);
  assert.match(tools, /TEST ORDER — কুরিয়ারে পাঠানো যাবে না/);
});
