// /api/best-sellers: IDs from real, confirmed orders only; nothing private in the answer.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = () => import(path.resolve(__dirname, '../../functions/api/best-sellers.js'));
const NOW = Date.UTC(2026, 11, 29);
const row = (daysAgo, status, items) => {
  const r = new Array(40).fill('');
  r[0] = new Date(NOW - daysAgo * 86400000); r[1] = 'Rina'; r[2] = '01711111111'; r[9] = status; r[32] = JSON.stringify(items);
  return r;
};

test('ranks by number of orders; pending, cancelled, fake and old orders do not count', async () => {
  const { rankProducts } = await load();
  const rows = [['header'],
    row(1, 'Delivered', [{ id: 'A', qty: 9 }]), row(2, 'Confirmed', [{ id: 'A' }, { id: 'B' }]),
    row(3, 'Shipped', [{ id: 'B' }]), row(3, 'Processing', { items: [{ productId: 'B' }] }),
    row(1, 'Pending', [{ id: 'P' }]), row(1, 'Pending', [{ id: 'P' }]), row(1, 'Cancelled', [{ id: 'C' }]), row(1, 'Cancelled', [{ id: 'C' }]),
    row(1, 'Fake', [{ id: 'F' }]), row(1, 'Fake', [{ id: 'F' }]), row(200, 'Delivered', [{ id: 'OLD' }]), row(201, 'Delivered', [{ id: 'OLD' }]),
    row(1, 'Delivered', [{ id: 'ONCE' }]), row(1, 'Delivered', [{ id: '<img src=x>' }]), row(1, 'Delivered', [{ id: '<img src=x>' }]),
    Object.assign(row(1, 'Delivered', []), { 32: 'not json' })];
  assert.deepEqual(rankProducts(rows, NOW), ['B', 'A']);
});

test('text dates are read day first', async () => {
  const { cellTime } = await load();
  assert.equal(cellTime('12-10-2026'), Date.UTC(2026, 9, 12));
  assert.equal(cellTime(''), 0);
});

test('not configured or unreadable: a short error, remembered so visitors cannot hammer the sheet', async () => {
  const { handleBestSellers, _reset } = await load();
  _reset();
  assert.equal((await handleBestSellers({}, { now: () => NOW })).status, 503);
  _reset();
  let calls = 0;
  const env = { GOOGLE_SA_JSON: '{}' };
  const deps = { now: () => NOW, fetch: async () => { calls += 1; throw new Error('down'); } };
  const res = await handleBestSellers(env, deps);
  assert.deepEqual(await res.json(), { ok: false, error: 'READ_FAILED' });
  const before = calls;
  await handleBestSellers(env, deps);
  assert.equal(calls, before);
  _reset();
});
