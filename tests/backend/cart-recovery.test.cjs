// Abandoned-cart recovery: an order in the same checkout is not a "recovery"; one after a follow-up is.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const pick = (name) => { const m = src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}', 'm')); assert.ok(m, name); return m[0]; };

function run(row) {
  const rows = [['Phone', 'Name', 'CartSummary', 'CartValue', 'CreatedAt', 'UpdatedAt', 'Status', 'Alerted'], row.slice()];
  const sheet = {
    getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }),
    getLastColumn: () => Math.max(...rows.map((r) => r.length)),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => [rows[r - 1].slice(c - 1, c - 1 + nc)],
      setValue: (v) => { rows[r - 1][c - 1] = v; },
    }),
  };
  const ctx = { Date, String, Number, isFinite, normalizePhone_: (p) => p, ensureAbandonedCartsSheet_: () => sheet };
  vm.runInNewContext(pick('findAbandonedCartRow_') + '\n' + pick('markCartConverted_') + '\nthis.f = markCartConverted_;', ctx);
  ctx.f(row[0]);
  return rows[1][6];
}

test('ordering in the same checkout is converted, not recovered', () => {
  assert.equal(run(['017', 'A', 'x', 900, new Date(), new Date(), 'open', '']), 'converted');
});
test('ordering after a follow-up, an alert or an hour later is recovered', () => {
  assert.equal(run(['017', 'A', 'x', 900, new Date(), new Date(), 'contacted', '']), 'recovered');
  assert.equal(run(['017', 'A', 'x', 900, new Date(), new Date(), 'open', 'alerted:x']), 'recovered');
  assert.equal(run(['017', 'A', 'x', 900, new Date(), new Date(Date.now() - 2 * 3600e3), 'open', '']), 'recovered');
});
