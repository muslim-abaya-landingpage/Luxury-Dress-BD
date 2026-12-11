// Pathao: booking from the admin panel and status sync use the same words as Steadfast.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../apps-script/PathaoCourier.gs'), 'utf8');
const ctx = {};
vm.runInNewContext(src + '\nthis.m = pathaoStatusToCourierStatus_; this.ph = pathaoLocalPhone_; this.err = pathaoErrorText_;', ctx);

test('Pathao status labels map to the courier statuses the order sheet uses', () => {
  assert.equal(ctx.m('Delivered'), 'delivered');
  assert.equal(ctx.m('Partial_Delivery'), 'partial_delivered');
  assert.equal(ctx.m('Return'), 'cancelled');
  assert.equal(ctx.m('Returned'), 'cancelled');
  assert.equal(ctx.m('Pickup_Cancelled'), 'cancelled');
  assert.equal(ctx.m('Delivery_Failed'), 'hold');
  assert.equal(ctx.m('On_Hold'), 'hold');
  assert.equal(ctx.m('In_Transit'), 'pending');
  assert.equal(ctx.m('Out_For_Delivery'), 'pending');
  assert.equal(ctx.m(''), '');
});

test('phone numbers are sent as 11-digit local numbers', () => {
  assert.equal(ctx.ph('+8801712345678'), '01712345678');
  assert.equal(ctx.ph('8801712345678'), '01712345678');
  assert.equal(ctx.ph('01712345678'), '01712345678');
  assert.equal(ctx.ph('1712345678'), '01712345678');
});

test('Pathao validation errors are shown', () => {
  assert.equal(ctx.err({ message: 'Invalid', errors: { recipient_address: ['too short'] } }), 'Invalid · recipient_address: too short');
});

test('admin booking accepts a Courier choice and sync routes Pathao orders to Pathao', () => {
  const adm = fs.readFileSync(path.join(__dirname, '../../apps-script/AdminOrders.gs'), 'utf8');
  assert.match(adm, /adminSendCourierCore_\(param_\(e, 'OrderId'\), param_\(e, 'Courier'\)\)/);
  assert.match(adm, /pathaoCreateOrder_\(\{/);
  const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
  assert.match(code, /pathaoOrderStatus_\(cid \|\| tracking\)/);
  const page = fs.readFileSync(path.join(__dirname, '../../admin-order.html'), 'utf8');
  assert.match(page, /AdminSendCourier", \{ OrderId: orderId, Courier: courierPick \}/);
});
