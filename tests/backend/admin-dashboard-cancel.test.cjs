// Dashboard cancel button: which orders get it, and what is sent when it is pressed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function load(file) {
  const scope = { module: { exports: {} } };
  scope.window = undefined;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../..', file), 'utf8'), scope);
  return scope.module.exports;
}
const { actionFor, apply } = load('admin-dashboard-cancel.js');
const { withReason, cancelsUnsent } = load('admin-order-tools.js');

/** A fake server: replies to AdminOrderGet in turn, records updates. */
function server(gets, update) {
  const sent = [];
  return { sent, call(type, fields) {
    if (type === 'AdminOrderGet') return Promise.resolve({ ok: true, order: gets.length > 1 ? gets.shift() : gets[0] });
    sent.push(JSON.parse(JSON.stringify(Object.assign({ type }, fields))));
    return update ? update(fields) : Promise.resolve({ ok: true, order: { orderId: fields.OrderId, status: fields.Status } });
  } };
}

test('only orders that are not with a courier get a button', () => {
  for (const status of ['Pending', 'Confirmed', 'Processing', '']) assert.equal(actionFor({ orderId: 'A', status }), 'cancel', status);
  assert.equal(actionFor({ orderId: 'A', status: 'Cancelled' }), 'restore');
  for (const status of ['Shipped', 'Delivered', 'Fake', 'Returned']) assert.equal(actionFor({ orderId: 'A', status }), '', status);
  assert.equal(actionFor({ orderId: 'A', status: 'Confirmed', tracking: 'T1' }), '');
  assert.equal(actionFor({ orderId: 'A', status: 'Pending', courierStatus: 'pending' }), '');
  assert.equal(actionFor({ orderId: 'A', status: 'Cancelled', consignmentId: '9' }), '');
  assert.equal(actionFor({ orderId: 'A', status: 'Pending', courierStatus: 'Not sent' }), 'cancel');
  assert.equal(actionFor({ orderId: '', status: 'Pending' }), '');
});

test('cancel sends only the status, and the reason joins the existing admin note', async () => {
  let s = server([{ orderId: 'A', status: 'Pending', adminNote: 'call after 5pm' }]);
  assert.equal((await apply(s, 'A', 'cancel', '', withReason)).result, 'saved');
  assert.deepEqual(s.sent, [{ type: 'AdminOrderUpdate', OrderId: 'A', Status: 'Cancelled', OnlyIfNotSent: '1' }]);
  s = server([{ orderId: 'A', status: 'Pending', adminNote: 'call after 5pm' }]);
  await apply(s, 'A', 'cancel', 'টেস্ট অর্ডার', withReason);
  assert.equal(s.sent[0].AdminNote, '[কারণ: টেস্ট অর্ডার] call after 5pm');
});

test('bringing back goes to Pending only and drops the cancel reason', async () => {
  const s = server([{ orderId: 'A', status: 'Cancelled', adminNote: '[কারণ: টেস্ট অর্ডার] call after 5pm' }]);
  await apply(s, 'A', 'restore', '', withReason);
  assert.deepEqual(s.sent, [{ type: 'AdminOrderUpdate', OrderId: 'A', Status: 'Pending', OnlyIfNotSent: '1', AdminNote: 'call after 5pm' }]);
});

test('an order that changed since the list was loaded is left alone', async () => {
  let s = server([{ orderId: 'A', status: 'Shipped', tracking: 'T1' }]);
  assert.equal((await apply(s, 'A', 'cancel', '', withReason)).result, 'changed');
  assert.equal(s.sent.length, 0);
  s = server([{ orderId: 'A', status: 'Cancelled' }]);
  assert.equal((await apply(s, 'A', 'cancel', '', withReason)).result, 'already');
  assert.equal(s.sent.length, 0);
});

test('a lost answer is checked against the order; a refusal is reported', async () => {
  const lost = () => Promise.reject(new Error('REQUEST_TIMEOUT'));
  let s = server([{ orderId: 'A', status: 'Pending' }, { orderId: 'A', status: 'Cancelled' }], lost);
  assert.equal((await apply(s, 'A', 'cancel', '', withReason)).result, 'saved');
  s = server([{ orderId: 'A', status: 'Pending' }], lost);
  await assert.rejects(apply(s, 'A', 'cancel', '', withReason), /REQUEST_TIMEOUT/);
  s = server([{ orderId: 'A', status: 'Pending' }], () => Promise.reject(Object.assign(new Error('no permission'), { code: 'FORBIDDEN' })));
  await assert.rejects(apply(s, 'A', 'cancel', '', withReason), /no permission/);
});

test('a courier booking that wins the race is shown as a changed order', async () => {
  const s = server([{ orderId: 'A', status: 'Pending' }, { orderId: 'A', status: 'Shipped', tracking: 'T1' }],
    () => Promise.reject(Object.assign(new Error('sent'), { code: 'ORDER_WITH_COURIER' })));
  const r = await apply(s, 'A', 'cancel', '', withReason);
  assert.equal(r.result, 'changed');
  assert.equal(r.order.tracking, 'T1');
});

test('order page and bulk update: only cancelling an unsent order asks for the server check', () => {
  assert.equal(cancelsUnsent({ status: 'Pending' }, 'Cancelled'), true);
  assert.equal(cancelsUnsent({ status: 'Confirmed', courierStatus: 'Not sent' }, 'Cancelled'), true);
  assert.equal(cancelsUnsent({ status: 'Pending' }, 'Confirmed'), false);
  assert.equal(cancelsUnsent({ status: 'Shipped' }, 'Cancelled'), false); // returned parcel
  assert.equal(cancelsUnsent({ status: 'Confirmed', tracking: 'T1' }, 'Cancelled'), false);
  assert.equal(cancelsUnsent({ status: 'Cancelled', tracking: '' }, 'Cancelled'), false);
});
