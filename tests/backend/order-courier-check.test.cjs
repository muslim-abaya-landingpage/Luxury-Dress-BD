'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const box = { module: { exports: {} } };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../admin-order-courier-check.js'), 'utf8'), box);
const cc = box.module.exports;

test('phone is cleaned from Bangla digits and +880 form', () => {
  assert.equal(cc.cleanPhone('০১৭১২৩৪৫৬৭৮'), '01712345678');
  assert.equal(cc.cleanPhone('+8801712345678'), '01712345678');
  assert.equal(cc.cleanPhone('0171'), '');
});

test('own history summary counts fake, cancelled and returned as failed', () => {
  const own = { ok: true, stats: { total: 5, delivered: 3, cancelled: 1, fake: 0, returned: 1, pending: 0, active: 0 }, successRate: 60, risk: 'medium', blocked: false };
  const s = cc.summarize(own, null);
  assert.deepEqual([s.source, s.total, s.success, s.cancelled, s.successRate, s.risk], ['own', 5, 3, 2, 60, 'medium']);
  assert.equal(cc.summarize({ ok: true, stats: own.stats, risk: 'low', blocked: true }, null).risk, 'high');
});

test('courier result wins over own history and fills a missing success rate', () => {
  const sp = { ok: true, risk: 'unknown', couriers: [
    { courier: 'Steadfast', total: 3, success: 2, cancelled: 1, successRate: null },
    { courier: 'Pathao', total: null, success: null, cancelled: null, successRate: 95 }
  ] };
  const rows = cc.courierRows(sp);
  assert.equal(rows[0].successRate, 67);
  assert.equal(rows[1].successRate, 95);
  const s = cc.summarize({ ok: true, stats: { total: 1, delivered: 1, cancelled: 0, fake: 0, returned: 0 } }, sp);
  assert.deepEqual([s.source, s.total, s.success, s.cancelled, s.successRate, s.risk], ['couriers', 3, 2, 1, 67, 'medium']);
});

test('finds the last mobile number the customer typed in chat', () => {
  assert.equal(cc.findPhone(['দাম কত?', 'আমার নাম রিমা, ০১৭১২-৩৪৫৬৭৮', 'ঠিকানা মিরপুর']), '01712345678');
  assert.equal(cc.findPhone(['call 01812 345 678', '+8801912345678 এটা নতুন']), '01912345678');
  assert.equal(cc.findPhone(['order MA-123', 'price 1250']), '');
});
