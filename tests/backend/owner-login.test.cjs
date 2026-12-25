'use strict';
// The owner's login has no end date; staff and customers keep theirs. Logout ends a login on the server.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8').replace(/\r\n/g, '\n');
const code = read('apps-script/Code.gs');
const fn = (name) => { const s = code.indexOf('function ' + name + '('); assert.notEqual(s, -1, name); return code.slice(s, code.indexOf('\n}\n', s) + 3); };

function box(rows) {
  const b = {
    rows, bumped: 0, Date, String,
    Utilities: { getUuid: () => 'u' + (b.n = (b.n || 0) + 1) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getUrl: () => 'x' }), flush() {} }, ScriptApp: { getScriptId: () => 'id' },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    getSessionsSheet_: () => ({ getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }), deleteRow: (n) => rows.splice(n - 1, 1) }),
    appendRow_: (s, r) => rows.push(r), param_: (e, k) => e[k] || '',
    normalizeEmail_: (v) => String(v || '').trim().toLowerCase(), normalizePhone_: (v) => String(v || '').replace(/\D/g, ''),
    bumpAdminAuthGeneration_: () => { b.bumped++; }
  };
  vm.createContext(b);
  vm.runInContext(['createSession_', 'verifySession_', 'logoutAdmin_'].map(fn).join('\n') + '\nfunction verifyAdminSession_(t){return verifySession_(t);}', b);
  return b;
}
const head = ['Token', 'Email', 'Phone', 'Name', 'CreatedAt', 'ExpiresAt', 'Role'];
const day = 86400000;

test('only the owner login has no end date', () => {
  const b = box([head]), u = { email: 'o@x.com', phone: '017', name: 'O' };
  assert.ok(b.createSession_(u, 'admin').expires > Date.now() + 50 * 365 * day);
  for (const [role, days] of [['staff', 7], ['customer', 30]]) {
    const left = b.createSession_(u, role).expires - Date.now();
    assert.ok(Math.abs(left - days * day) < 60000, role);
  }
});

test('logout ends this login; logout-all ends every admin login of the account and nobody else', () => {
  const far = new Date(Date.UTC(2099, 11, 31));
  const make = () => [head, ['a1', 'O@x.com', '017', '', '', far, 'admin'], ['s', 's@x.com', '018', '', '', far, 'staff'], ['c', 'o@x.com', '017', '', '', far, 'customer'], ['a2', 'o@x.com', '017', '', '', far, 'admin'], ['nophone', 'z@x.com', '', '', '', far, 'staff']];
  let b = box(make());
  assert.equal(b.logoutAdmin_({ Token: 'a1' }, false).removed, 1);
  assert.deepEqual(b.rows.slice(1).map((r) => r[0]), ['s', 'c', 'a2', 'nophone']);
  assert.equal(b.verifySession_('a1').error, 'INVALID_TOKEN');
  assert.equal(b.bumped, 1);
  b = box(make());
  assert.equal(b.logoutAdmin_({ Token: 'a2' }, true).removed, 2);
  assert.deepEqual(b.rows.slice(1).map((r) => r[0]), ['s', 'c', 'nophone']);
  assert.equal(b.logoutAdmin_({ Token: 'wrong' }, true).ok, false);
  assert.equal(b.rows.length, 4);
});

test('the admin panel sends both logouts and every staff role may log out', () => {
  assert.match(code, /type === 'AdminLogout' \|\| type === 'AdminLogoutAll'/);
  assert.match(code, /STAFF_ROLE_ALWAYS_ALLOWED_ = \[[^\]]*'AdminLogout', 'AdminLogoutAll'/);
  const api = read('admin-api.js');
  assert.match(api, /logout: logoutHere,\n\s+logoutAll: logoutAll,/);
  assert.match(read('admin-setup.html'), /id="stLogoutAll"/);
  assert.match(read('admin-setup.js'), /MaAdmin\.logoutAll\(\)/);
});
