'use strict';
// Order time must stay text so Google Sheets cannot read 06-12-2026 (6 Dec) as 12 June.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
function fnFrom(source, name) {
  const s = source.indexOf('function ' + name + '(');
  assert.ok(s !== -1, name);
  let depth = 0;
  for (let i = source.indexOf('{', s); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(s, i + 1);
  }
  throw new Error('unterminated ' + name);
}

test('order time cell is set to text before the row is written', () => {
  const log = [];
  const ctx = {
    onlineOrderHasSizeColumn_: () => false,
    formatOnlineOrderSizes_: () => '',
    lastOnlineOrderDataRow_: () => 9,
    SpreadsheetApp: { flush: () => {} },
    formatOnlineOrderDisplay_: () => {},
    writeRowAt_: (sheet, row, values) => log.push(['write', row, values[0]]),
  };
  vm.createContext(ctx);
  vm.runInContext(fnFrom(code, 'appendOnlineOrderRowLocked_'), ctx);
  const sheet = { getRange: (r, c) => ({ setNumberFormat: (f) => { log.push(['format', r, c, f]); } }) };
  const row = ctx.appendOnlineOrderRowLocked_(sheet, ['06-12-2026 02:20:00', 'Name', '01712345678'], '');
  assert.equal(row, 10);
  assert.equal(JSON.stringify(log), JSON.stringify([['format', 10, 1, '@'], ['write', 10, '06-12-2026 02:20:00']]));
});
