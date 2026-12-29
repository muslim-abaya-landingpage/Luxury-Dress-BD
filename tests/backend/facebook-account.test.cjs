/* Server side of Facebook sign-in (Code.gs facebookLogin_): accounts with and without an email. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8');
const code = read('Code.gs');
const fn = (name) => code.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}'))[0];

function setup(profile, debug = {}) {
  const customers = [['Email', 'Phone', 'Name', 'H', 'S', 'Status', 'C', 'U'], ['sumi@example.com', '01712345678', 'Sumi', 'h', 's', 'active', '', '']];
  const sessions = [['Token', 'Email', 'Phone', 'Name', 'CreatedAt', 'ExpiresAt', 'Role']];
  const wrap = (rows) => ({ rows, getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }), getRange: (r, c, n, m) => ({ getValues: () => [[...Array(m || 1)].map((_, k) => rows[r - 1][c - 1 + k] || '')], setValue() {} }) });
  let n = 0;
  const ctx = {
    param_: (e, k) => String(e.parameter[k] || ''), getAuthSecret_: () => 'x', sanitizeCellText_: (v, m) => String(v || '').slice(0, m),
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => '1' }) }, normalizePhone_: (v) => String(v || ''),
    UrlFetchApp: { fetch: (u) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(/debug_token/.test(u) ? { data: { is_valid: true, app_id: '1', user_id: profile.id, ...debug } } : profile) }) },
    Utilities: { getUuid: () => 'u' + (++n) }, getCustomersSheet_: () => wrap(customers), getSessionsSheet_: () => wrap(sessions), appendRow_: (s, r) => s.rows.push(r),
  };
  vm.createContext(ctx);
  vm.runInContext(['normalizeEmail_', 'isFacebookKey_', 'publicSession_', 'findCustomerByEmail_', 'findCustomerByPhone_', 'createSession_', 'verifySession_', 'registerUser_', 'facebookLogin_'].map(fn).join('\n') + '\n' + read('CustomerAccount.gs'), ctx);
  return { ctx, customers, login: () => ctx.facebookLogin_({ parameter: { AccessToken: 'tok' } }) };
}

test('no email: one account per Facebook ID, reused next time, key never shown as an email', () => {
  const s = setup({ id: '12345', name: 'Ayesha' });
  const a = s.login(), b = s.login();
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(s.customers.length, 3);
  assert.equal(s.customers[2][0], 'fb-12345@facebook.invalid');
  assert.equal(a.email, '');
  assert.equal(a.accountId, 'fb-12345');
  const found = s.ctx.customerAccountRow_({ parameter: { Token: a.token } });
  assert.equal(found.row, 3);
  assert.equal(s.ctx.customerProfile_(found.values).email, '');
});
test('two people without an email never share an account', () => {
  const s = setup({ id: '111', name: 'A' });
  s.login();
  s.customers.push(['fb-222@facebook.invalid', '', 'B', '', '', 'active']);
  assert.equal(s.login().accountId, 'fb-111');
});
test('with an email the existing account is used', () => {
  const s = setup({ id: '12345', name: 'X', email: 'Sumi@Example.com' });
  assert.equal(s.login().email, 'sumi@example.com');
  assert.equal(s.customers.length, 2);
});
test('blocked Facebook accounts stay out, and a wrong app or person is refused', () => {
  const s = setup({ id: '9999', name: 'X' });
  s.customers.push(['fb-9999@facebook.invalid', '', 'X', '', '', 'blocked']);
  assert.equal(s.login().error, 'BLOCKED');
  assert.equal(setup({ id: '5555' }, { app_id: '2' }).login().error, 'INVALID_FACEBOOK_TOKEN');
  assert.equal(setup({ id: '5555' }, { user_id: '6666' }).login().error, 'INVALID_FACEBOOK_TOKEN');
});
test('nobody can sign up with the internal key as an email', () => {
  const s = setup({ id: '1234' });
  const r = s.ctx.registerUser_({ parameter: { Name: 'x', Phone: '01700000000', Email: 'fb-1234@facebook.invalid', Password: 'abcd12345' } });
  assert.equal(r.error, 'INVALID_EMAIL');
  assert.equal(s.customers.length, 2);
});
test('no sign-in code is mailed to the internal key', () => {
  assert.match(read('CustomerAccountCodes.gs'), /facebook\\\.invalid\$\/\.test\(email\)\) email = ''/);
});
