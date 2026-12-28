// Community feed (/api/community-feed + GetCommunityFeed) and customer account (/account) backend.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const URL1 = 'https://images.muslimabaya.com/reviews/2026/11111111-2222-3333-4444-555555555555.webp';
const gsDir = path.join(__dirname, '../../apps-script');
const read = (f) => fs.readFileSync(path.join(gsDir, f), 'utf8');
const pickFrom = (src) => (name) => { const m = src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}', 'm')); assert.ok(m, name); return m[0]; };

test('community feed API: keeps only our photo URLs, caches good replies only', async () => {
  const { handleCommunityFeed } = await import('../../functions/api/community-feed.js');
  const store = new Map();
  const cache = { match: async (k) => store.get(k.url), put: async (k, r) => store.set(k.url, r) };
  let calls = 0;
  const good = async () => { calls++; return new Response(JSON.stringify({ ok: true, posts: [
    { productId: 'A', name: 'Sumi', rating: 9, comment: 'ভালো', photos: [URL1, 'https://evil.example/x.webp'] },
    { productId: 'B', name: 'X', rating: 5, comment: '', photos: ['https://evil.example/y.webp'] },
  ] })); };
  const r1 = await (await handleCommunityFeed(new Request('https://muslimabaya.com/api/community-feed'), {}, { fetch: good, cache })).json();
  assert.equal(r1.posts.length, 1);
  assert.deepEqual(r1.posts[0].photos, [URL1]);
  assert.equal(r1.posts[0].rating, 5);
  await handleCommunityFeed(new Request('https://muslimabaya.com/api/community-feed'), {}, { fetch: good, cache });
  assert.equal(calls, 1);
  const bad = await handleCommunityFeed(new Request('https://muslimabaya.com/api/community-feed'), {}, { fetch: async () => { throw Error('x'); }, cache: { match: async () => null, put: async () => { throw Error('no'); } } });
  assert.equal(bad.headers.get('Cache-Control'), 'no-store');
});

test('GetCommunityFeed: only Approved reviews, with text or photos, newest first', () => {
  const src = read('ReviewPhotos.gs');
  const pick = pickFrom(src);
  const rows = [
    ['ReviewID', 'ProductID', 'ProductName', 'Name', 'Rating', 'Comment', 'Date', 'Status', 'VerifiedPurchase', 'VerifiedOrderId', 'Photos'],
    ['r1', 'A', 'Abaya', 'Old', 5, 'পুরনো', '1 Nov', 'Approved', true, 'MA-1', ''],
    ['r2', 'B', 'Kurti', 'Hidden', 5, 'অপেক্ষায়', '2 Nov', 'Pending', false, '', ''],
    ['r3', 'C', 'Kaftan', 'New', 4, '', '3 Nov', 'Approved', false, '', JSON.stringify([URL1])],
    ['r4', 'D', 'Hijab', 'Empty', 4, '', '4 Nov', 'Approved', false, '', ''],
  ];
  const ctx = { JSON, String, Number, Array, Math, Date, REVIEW_PHOTO_URL_RE_: /^https:\/\/images\.muslimabaya\.com\/reviews\/\d{4}\/[a-f0-9-]{36}\.webp$/,
    getReviewsSheet_: () => ({ getDataRange: () => ({ getValues: () => rows }) }), Utilities: { formatDate: () => 'x' } };
  vm.runInNewContext(['reviewPhotos_', 'reviewRowPhotos_', 'getCommunityFeed_'].map(pick).join('\n') + '\nthis.feed=getCommunityFeed_;', ctx);
  const r = JSON.parse(JSON.stringify(ctx.feed({})));
  assert.equal(r.ok, true);
  assert.deepEqual(r.posts.map((p) => p.name), ['New', 'Old']);
  assert.deepEqual(r.posts[0].photos, [URL1]);
  assert.match(read('Code.gs'), /type === 'GetCommunityFeed'/);
});

function loadAccount(customers, sessions, orders) {
  const pick = pickFrom(read('CustomerAccount.gs'));
  const sheetOf = (rows) => ({
    getDataRange: () => ({ getValues: () => rows }),
    getRange: (r, c, nr, nc) => ({
      getValues: () => [rows[r - 1].slice(c - 1, c - 1 + (nc || 1))],
      setValue: (v) => { rows[r - 1][c - 1] = v; },
      setValues: (vals) => { vals[0].forEach((v, i) => { rows[r - 1][c - 1 + i] = v; }); },
    }),
    deleteRow: (r) => rows.splice(r - 1, 1),
  });
  const customersSheet = sheetOf(customers), sessionsSheet = sheetOf(sessions);
  const ctx = {
    JSON, String, Number, Array, Math, Date, Object,
    param_: (e, k) => (e.parameter[k] == null ? '' : e.parameter[k]),
    verifySession_: (t) => { const s = sessions.find((x) => x[0] === t); return s ? { ok: true, email: s[1], phone: s[2], name: s[3], role: s[6] || 'customer' } : { ok: false }; },
    getCustomersSheet_: () => customersSheet, getSessionsSheet_: () => sessionsSheet,
    normalizeEmail_: (v) => String(v || '').trim().toLowerCase(),
    normalizePhone_: (v) => String(v || '').replace(/[^\d]/g, ''),
    findCustomerByPhone_: (p) => { const r = customers.slice(1).find((x) => String(x[1]) === p); return r ? { email: r[0] } : null; },
    hashPassword_: (p) => ({ hash: 'h:' + p, salt: 's' }),
    verifyPassword_: (p, salt, hash) => 'h:' + p === hash,
    windowRateLimit_: () => {},
    readOnlineOrderRows_: () => orders,
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => ({}) }) },
    Utilities: { getUuid: () => 'uuid-1' },
  };
  const names = ['customerAccountHeaders_', 'customerAccountRow_', 'customerAddresses_', 'customerProfile_', 'customerOrdersFor_', 'customerAccount_', 'customerProfileSave_', 'customerPasswordChange_', 'customerAddressesSave_'];
  vm.runInNewContext('var CUSTOMER_GENDERS_ = ["", "female", "male", "other"]; var CUSTOMER_ADDRESS_MAX_ = 5;\n' + names.map(pick).join('\n') +
    '\n' + read('OrderTrack.gs') + '\nthis.account=customerAccount_;this.save=customerProfileSave_;this.pw=customerPasswordChange_;this.addr=customerAddressesSave_;', ctx);
  return ctx;
}

const custHeader = ['Email', 'Phone', 'Name', 'PasswordHash', 'Salt', 'Status', 'CreatedAt', 'UpdatedAt', 'Gender', 'Addresses'];
function order(phone, id, coupon, discount) {
  const r = new Array(40).fill('');
  r[0] = '2026-12-01T10:00:00Z'; r[2] = phone; r[6] = 'Abaya'; r[7] = 1500; r[8] = id; r[9] = 'Delivered'; r[33] = coupon || ''; r[34] = discount || '';
  return r;
}

test('account: needs a valid customer session and returns only that phone\'s orders', () => {
  const customers = [custHeader.slice(), ['a@x.com', '01711111111', 'Ayesha', 'h:oldpass1', 's', 'active', '', '', 'female', '']];
  const sessions = [['Token'], ['tok', 'a@x.com', '01711111111', 'Ayesha', '', '', 'customer'], ['adm', 'a@x.com', '', '', '', '', 'admin']];
  const orders = [['h'], order('01711111111', 'MA-1', 'EID10', 150), order('01999999999', 'MA-2'), order('01711111111', 'MA-3', 'EID10', 100)];
  const ctx = loadAccount(customers, sessions, orders);
  assert.equal(ctx.account({ parameter: { Token: 'nope' } }).error, 'AUTH_REQUIRED');
  assert.equal(ctx.account({ parameter: { Token: 'adm' } }).error, 'AUTH_REQUIRED');
  const r = JSON.parse(JSON.stringify(ctx.account({ parameter: { Token: 'tok' } })));
  assert.equal(r.ok, true);
  assert.deepEqual(r.orders.map((o) => o.orderId), ['MA-3', 'MA-1']);
  assert.equal(r.vouchers.length, 1);
  assert.equal(r.vouchers[0].uses, 2);
  assert.equal(r.vouchers[0].saved, 250);
  assert.equal(r.profile.gender, 'female');
  assert.equal(r.profile.hasPassword, true);
  assert.equal(JSON.stringify(r).indexOf('h:oldpass1'), -1, 'password hash never leaves the server');
});

test('profile save: validates, refuses a phone used by another account, updates sessions', () => {
  const customers = [custHeader.slice(), ['a@x.com', '01711111111', 'Ayesha', 'h:oldpass1', 's', 'active', '', '', '', ''], ['b@x.com', '01822222222', 'B', '', '', 'active', '', '', '', '']];
  const sessions = [['Token'], ['tok', 'a@x.com', '01711111111', 'Ayesha', '', '', 'customer']];
  const ctx = loadAccount(customers, sessions, [['h']]);
  assert.equal(ctx.save({ parameter: { Token: 'tok', Name: 'A' } }).error, 'INVALID_NAME');
  assert.equal(ctx.save({ parameter: { Token: 'tok', Name: 'Ayesha K', Phone: '123' } }).error, 'INVALID_PHONE');
  assert.equal(ctx.save({ parameter: { Token: 'tok', Name: 'Ayesha K', Phone: '01822222222' } }).error, 'PHONE_EXISTS');
  const ok = ctx.save({ parameter: { Token: 'tok', Name: 'Ayesha K', Phone: '01733333333', Gender: 'female' } });
  assert.equal(ok.ok, true);
  assert.equal(customers[1][1], '01733333333');
  assert.equal(customers[1][2], 'Ayesha K');
  assert.equal(customers[1][8], 'female');
  assert.equal(sessions[1][3], 'Ayesha K');
});

test('password change: needs the current password, signs other devices out', () => {
  const customers = [custHeader.slice(), ['a@x.com', '01711111111', 'Ayesha', 'h:oldpass1', 's', 'active', '', '', '', '']];
  const sessions = [['Token'], ['tok', 'a@x.com', '', '', '', '', 'customer'], ['other', 'a@x.com', '', '', '', '', 'customer']];
  const ctx = loadAccount(customers, sessions, [['h']]);
  assert.equal(ctx.pw({ parameter: { Token: 'tok', CurrentPassword: 'wrong', NewPassword: 'newpass12' } }).error, 'INVALID_PASSWORD');
  assert.equal(ctx.pw({ parameter: { Token: 'tok', CurrentPassword: 'oldpass1', NewPassword: 'short' } }).error, 'WEAK_PASSWORD');
  assert.equal(ctx.pw({ parameter: { Token: 'tok', CurrentPassword: 'oldpass1', NewPassword: 'newpass12' } }).ok, true);
  assert.equal(customers[1][3], 'h:newpass12');
  assert.deepEqual(sessions.map((s) => s[0]), ['Token', 'tok']);
});

test('addresses: cleaned, max 5, one default', () => {
  const customers = [custHeader.slice(), ['a@x.com', '01711111111', 'Ayesha', '', '', 'active', '', '', '', '']];
  const sessions = [['Token'], ['tok', 'a@x.com', '', '', '', '', 'customer']];
  const ctx = loadAccount(customers, sessions, [['h']]);
  const six = JSON.stringify(new Array(6).fill({ address: 'Dhaka' }));
  assert.equal(ctx.addr({ parameter: { Token: 'tok', Addresses: six } }).error, 'BAD_ADDRESSES');
  const r0 = ctx.addr({ parameter: { Token: 'tok', Addresses: JSON.stringify([
    { label: 'বাসা', address: 'Mirpur 10', isDefault: true, phone: '01711111111' },
    { label: 'অফিস', address: 'Gulshan', isDefault: true },
    { label: 'ফাঁকা', address: '' },
  ]) } });
  const r = JSON.parse(JSON.stringify(r0));
  assert.equal(r.ok, true);
  assert.equal(r.addresses.length, 2);
  assert.deepEqual(r.addresses.map((a) => a.isDefault), [true, false]);
  assert.equal(JSON.parse(customers[1][9]).length, 2);
});
