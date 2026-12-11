// Returned parcels: which shipped orders still have a parcel to receive back, and which were received.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../apps-script/AdminOrders.gs'), 'utf8');
const pick = (name) => { const m = src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}', 'm')); assert.ok(m, name); return m[0]; };
const marker = src.match(/var ADM_RETURN_RECEIVED_MARKERS = [^\n]+/)[0];
const ctx = {};
vm.runInNewContext([marker, pick('admReturnReceived_'), pick('admReturnKind_'), 'this.kind = admReturnKind_; this.got = admReturnReceived_;'].join('\n'), ctx);

test('only shipped orders with a returned, cancelled or partial courier status need receiving', () => {
  assert.equal(ctx.kind({ tracking: 'T1', courierStatus: 'cancelled' }), 'full');
  assert.equal(ctx.kind({ consignmentId: 'C1', courierStatus: 'partial_delivered' }), 'partial');
  assert.equal(ctx.kind({ tracking: 'T1', status: 'Cancelled', courierStatus: '' }), 'full');
  assert.equal(ctx.kind({ tracking: 'T1', courierStatus: 'delivered' }), '');
  assert.equal(ctx.kind({ status: 'Cancelled' }), '', 'never shipped: nothing comes back');
});

test('the receive button and Scan to Return both count as received', () => {
  assert.equal(ctx.got('x | ফেরত বুঝে পাওয়া গেছে (পুরো ফেরত, অবস্থা: ভালো) 2026-12-12'), true);
  assert.equal(ctx.got('ফেরত: কুরিয়ার থেকে প্যাকেজ ফেরত এসেছে (স্ক্যান)'), true);
  assert.equal(ctx.got('call later'), false);
});

test('AdminReturnList is routed and token-gated', () => {
  assert.match(src, /case 'AdminReturnList': return admReturnList_\(e\);/);
  assert.match(pick('admReturnList_'), /verifyAdminSession_\(param_\(e, 'Token'\)\)/);
  const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
  assert.match(code, /'AdminReturnList'/);
});
