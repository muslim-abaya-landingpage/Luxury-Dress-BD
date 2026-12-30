// Saving many variation quantities at once (5 colours × 7 sizes): one read, no lost answers, and a renamed
// colour takes its stock along.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../..');
const code = fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8');
function fnSource(name) {
  const start = code.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' missing');
  let depth = 0;
  for (let i = code.indexOf('{', start); i < code.length; i++) {
    if (code[i] === '{') depth++; else if (code[i] === '}' && --depth === 0) return code.slice(start, i + 1);
  }
}
const plain = (v) => JSON.parse(JSON.stringify(v));

function sheet(rows) {
  const s = { rows, reads: 0,
    getDataRange: () => ({ getValues: () => { s.reads++; return rows.map((r) => r.slice()); } }),
    getLastRow: () => rows.length,
    getRange: (r, c, h, w) => ({ setValues: (vals) => {
      assert.equal(vals.length, h); vals.forEach((line, i) => { assert.equal(line.length, w);
        rows[r - 1 + i] = rows[r - 1 + i] || []; line.forEach((v, k) => { rows[r - 1 + i][c - 1 + k] = v; }); });
    } }) };
  return s;
}
function commit(stockRows, batch) {
  const stock = sheet([['h', '', '', '', '', '', '', '', '', '']].concat(stockRows));
  const ledger = sheet([['h']]);
  const ctx = { Date, param_: (e, k) => e[k], verifyAdminSession_: () => ({ ok: true, email: 'owner' }),
    ensureStockVariantsSheet_: () => stock, ensureStockLedgerSheet_: () => ledger,
    SpreadsheetApp: { flush() {} }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) } };
  vm.createContext(ctx);
  ['normStockVariant_', 'stockVariantCompareKey_', 'findStockVariantRowIndex_', 'commitAdminStockCsvBatch_'].forEach((n) => vm.runInContext(fnSource(n), ctx));
  const res = plain(ctx.commitAdminStockCsvBatch_({ RowsJSON: JSON.stringify(batch) }));
  return { res, stock, ledger };
}

test('35 rows are saved with a fixed number of sheet reads', () => {
  const batch = [];
  ['a', 'b', 'c', 'd', 'e'].forEach((c) => [38, 40, 42, 44, 46, 48, 50].forEach((n) =>
    batch.push({ productId: 'P', productName: 'N', category: 'premium-two-piece', variant: c + ' · Body ' + n, qty: 15, reason: 'r' })));
  const { res, stock, ledger } = commit([], batch);
  assert.equal(res.applied, 35);
  assert.equal(stock.rows.length, 36);
  assert.equal(ledger.rows.length, 36);
  assert.ok(stock.reads <= 2, 'reads: ' + stock.reads);
  assert.deepEqual(stock.rows[35].slice(0, 8), ['P', 'N', 'premium-two-piece', 'e · Body 50', true, 15, 0, '']);
});

test('an existing row keeps its reserved pieces and threshold; other rows are untouched', () => {
  const { res, stock } = commit([['X', 'X', 'c', '', true, 4, 1, 2, 'old', 'x'], ['P', 'Old', 'tops-kurti', 'Black · 38', false, 3, 2, 5, 'old', 'x']],
    [{ productId: 'P', productName: 'New', category: 'premium-two-piece', variant: 'black · 38', qty: 9, reason: 'r' }]);
  assert.equal(res.applied, 1);
  assert.equal(stock.rows.length, 3);
  assert.deepEqual(stock.rows[2].slice(0, 8), ['P', 'New', 'premium-two-piece', 'Black · 38', true, 9, 2, 5]);
  assert.deepEqual(stock.rows[1], ['X', 'X', 'c', '', true, 4, 1, 2, 'old', 'x']);
});

test('untrack stops counting an old row, keeps its number, and never creates one', () => {
  const { res, stock } = commit([['P', 'N', 'c', 'yellow · Body 38', true, 15, 0, '', 'old', 'x']],
    [{ productId: 'P', variant: 'yellow · Body 38', untrack: true, reason: 'r' }, { productId: 'P', variant: 'none · Body 38', untrack: true, reason: 'r' }]);
  assert.equal(res.applied, 1); assert.equal(res.skipped, 1);
  assert.equal(stock.rows.length, 2);
  assert.equal(stock.rows[1][4], false); assert.equal(stock.rows[1][5], 15);
});

test('a bad quantity is still skipped', () => {
  const { res } = commit([], [{ productId: 'P', variant: 'a', qty: '', reason: 'r' }, { productId: 'P', variant: 'b', qty: -1, reason: 'r' }]);
  assert.equal(res.applied, 0); assert.equal(res.skipped, 2);
});

// ---- Product Manager side: colour rename ----
function panel(liveItems) {
  const sent = [];
  const window = { MaAdmin: { getStockVariants: () => Promise.resolve({ ok: true, items: liveItems }),
    commitStockCsv: (rows) => { sent.push(plain(rows)); return Promise.resolve({ ok: true, applied: rows.length, skipped: 0 }); } } };
  window.window = window;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'product-variations-admin.js'), 'utf8'), { window, document: { addEventListener() {} }, console, setTimeout, Promise });
  return { api: window.MaVariationsAdmin, sent, admin: window.MaAdmin };
}
const live = (variant, available) => ({ productId: 'P', variant, available, tracked: true, category: 'c' });

test('a renamed colour takes its counted stock along and the old name stops being counted', async () => {
  const { api, sent } = panel([live('yellow · Body 38', 15), live('white · Body 38', 7)]);
  const p = { id: 'P', name: 'N' };
  api.renameColors(p, { yellow: 'rose' });
  api.renameColors(p, { rose: 'rose-print' });
  assert.equal(api.hasPendingStock(), true);
  await api.flushStock();
  assert.deepEqual(sent[0].map((r) => [r.variant, r.untrack ? 'off' : r.qty]), [['rose-print · Body 38', 15], ['yellow · Body 38', 'off']]);
  assert.equal(api.hasPendingStock(), false);
});

test('two colours that swap names swap their counts; renaming back does nothing', async () => {
  const a = panel([live('red · 38', 1), live('blue · 38', 2)]), p = { id: 'P' };
  a.api.renameColors(p, { red: 'blue', blue: 'red' });
  await a.api.flushStock();
  assert.deepEqual(a.sent[0].map((r) => [r.variant, r.untrack ? 'off' : r.qty]).sort(), [['blue · 38', 1], ['red · 38', 2]]);
  const b = panel([live('red · 38', 1)]);
  b.api.renameColors(p, { red: 'pink' }); b.api.renameColors(p, { pink: 'red' });
  assert.equal(b.api.hasPendingStock(), false);
});

test('a failed save keeps the rename for the next try', async () => {
  const { api, admin } = panel([live('red · 38', 1)]);
  const ok = admin.commitStockCsv;
  admin.commitStockCsv = () => Promise.reject(new Error('REQUEST_TIMEOUT'));
  api.renameColors({ id: 'P' }, { red: 'pink' });
  assert.match(await api.flushStock(), /NOT saved/);
  assert.equal(api.hasPendingStock(), true);
  admin.commitStockCsv = ok;
  assert.match(await api.flushStock(), /Stock saved for 1/);
});

// ---- admin-api: the answer never came ----
function adminApi(rowsAfter) {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i], get length() { return m.size; } }; };
  const localStorage = store(), sessionStorage = store();
  localStorage.setItem('ma_admin_session', JSON.stringify({ token: 't', role: 'admin', expires: Date.now() + 60000 }));
  const window = { MA_ADMIN_CONFIG: { apiUrl: 'https://example.invalid/api' } };
  const ctx = vm.createContext({ window, localStorage, sessionStorage, URLSearchParams, Date, Promise, clearTimeout,
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 30)), location: { pathname: '/x', search: '', href: '' },
    document: { documentElement: { getAttribute: () => null } },
    fetch: (url, o) => new URLSearchParams(o.body).get('RecordType') === 'AdminStockCsvCommit' ? new Promise(() => {}) :
      Promise.resolve({ text: () => Promise.resolve(JSON.stringify({ ok: true, items: rowsAfter })) }) });
  vm.runInContext(fs.readFileSync(path.join(root, 'admin-api.js'), 'utf8'), ctx);
  return window.MaAdmin;
}
test('a lost answer is checked against the live rows before "not saved" is shown', async () => {
  const batch = [{ productId: 'P', variant: 'red · 38', qty: 15 }, { productId: 'P', variant: 'old · 38', untrack: true }];
  const done = await adminApi([{ productId: 'P', variant: 'Red · 38', available: 15, tracked: true }, { productId: 'P', variant: 'old · 38', tracked: false }]).commitStockCsv(batch, false);
  assert.equal(done.confirmed, true);
  await assert.rejects(adminApi([{ productId: 'P', variant: 'red · 38', available: 3, tracked: true }]).commitStockCsv(batch, false), /REQUEST_TIMEOUT/);
});
