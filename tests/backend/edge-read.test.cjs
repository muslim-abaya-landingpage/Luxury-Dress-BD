// Cloudflare fast read path: the generated core + read-only sheet stand-in must give exactly the
// answer Apps Script gives for AdminOrderList / AdminOrderGet, and must never write.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const lib = (f) => import(path.join(root, 'functions', f));
const DHAKA = 6 * 3600000;
const EPOCH = Date.UTC(1899, 11, 30);
const NOW = Date.UTC(2026, 9, 21, 6, 0, 0); // 21 Oct 2026 12:00 Dhaka

function serialOf(date) { return (date.getTime() + DHAKA - EPOCH) / 86400000; }
function fmt(date) {
  const d = new Date(date.getTime() + DHAKA);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

// Apps Script-style truth values (Date objects where the sheet has dates).
function fixture() {
  const header = ['তারিখ', 'নাম', 'মোবাইল', 'পরিমাণ', 'ডেলিভারি চার্জ', 'ঠিকানা', 'ডিজাইন', 'সাইজ', 'মোট টাকা', 'অর্ডার আইডি', 'স্ট্যাটাস'];
  while (header.length < 47) header.push('');
  ['Admin Note', 'Courier Note', 'Advance', 'Discount', 'Assigned To', 'Source', 'Courier'].forEach((h, i) => { header[40 + i] = h; });
  const row = (date, name, phone, id, status, extra = {}) => {
    const r = new Array(47).fill('');
    r[0] = date; r[1] = name; r[2] = phone; r[3] = 1; r[4] = 70; r[5] = 'House 1, Mirpur, Dhaka'; r[6] = '1. Abaya Black'; r[7] = 'M';
    r[8] = 1520; r[9] = id; r[10] = status; Object.keys(extra).forEach((k) => { r[k] = extra[k]; });
    return r;
  };
  const orders = [header,
    row(new Date(NOW - 5 * 86400000), 'Rina', '01711111111', 'MA-1', 'Delivered', { 13: 'Delivered' }),
    row(new Date(NOW - 2 * 86400000), 'Sumi', '01722222222', 'MA-2', 'Confirmed', { 43: 100, 41: 'call first' }),
    row(new Date(NOW - 3600000), 'Rina', '01711111111', 'MA-3', 'Pending', { 34: 'EID10', 35: 50 }),
    row('12-10-2026', 'Text Date', 1733333333, 'MA-4', 'Cancelled'),
  ];
  const sessions = [['Token', 'Email', 'Phone', 'Name', 'CreatedAt', 'ExpiresAt', 'Role'],
    ['tok-admin', 'owner@example.com', '01700000000', 'Owner', new Date(NOW - 3600000), new Date(Date.UTC(2100, 0, 1)), 'admin'],
    ['tok-old', 'owner@example.com', '01700000000', 'Owner', new Date(NOW - 9e8), new Date(NOW - 1000), 'admin']];
  const admins = [['Email', 'Phone', 'Name', 'PasswordHash', 'Salt', 'Status', 'CreatedAt', 'Role', 'UpdatedAt'],
    ['owner@example.com', '01700000000', 'Owner', 'h', 's', 'active', new Date(NOW - 9e9), 'admin']];
  const blocked = [['Phone', 'Reason', 'BlockedAt', 'BlockedBy'], ['01722222222', 'fake', new Date(NOW - 86400000), 'Owner']];
  const stock = [['Product ID', 'Product Name', 'Category', 'Variant', 'Tracked', 'Available', 'Reserved', 'LowStockThreshold', 'UpdatedAt', 'UpdatedBy'],
    ['ABY-1', 'Abaya Black', 'abaya', 'M', true, 0, 0, '', new Date(NOW - 86400000), 'Owner'],
    ['ABY-1', 'Abaya Black', 'abaya', 'L', true, 1, 0, 3, new Date(NOW - 86400000), 'Owner'],
    ['HJB-2', 'Hijab', '', 'Free', false, 9, 0, '', 'text date', '']];
  orders[3][32] = JSON.stringify([{ id: 'ABY-1', name: 'Abaya Black', qty: 1, size: 'M', category: 'abaya' }]);
  orders[2][32] = JSON.stringify([{ id: 'HJB-2', name: 'Hijab', qty: 2 }]);
  orders[2][36] = 'Facebook';
  const msgr = [['PSID', 'Name', 'FirstSeen', 'LastSeen', 'FromAd', 'PageId', 'Status', 'AssignedTo', 'LastMessage', 'LastDirection', 'Unread', 'OrderId', 'OrderValue', 'PurchaseSent', 'Notes', 'ProfilePic'],
    ['111', 'Ayesha', new Date(NOW - 9e7), new Date(NOW - 600000), 'yes', '', 'New', '', 'দাম কত?', 'in', 2, '', '', '', '', ''],
    ['222', 'Karim', new Date(NOW - 9e7), new Date(NOW - 9e6), '', '', 'New', '', 'ok', 'out', 0, '', '', '', '', ''],
    ['333', 'Follower Seller', new Date(NOW - 9e7), new Date(NOW - 5e6), '', '', 'স্প্যাম', '', 'ফলোয়ার কিনুন', 'in', 1, '', '', '', '', '']];
  const msgs = [['Time', 'PageId', 'PSID', 'Direction', 'Text', 'MID', 'By', 'Attachments'],
    [new Date(NOW - 700000), '964928770039259', '222', 'in', 'hi', 'm1', '', ''],
    [new Date(NOW - 600000), '964928770039259', '222', 'out', 'hello', '', 'Owner', ''],
    [new Date(NOW - 500000), '964928770039259', '111', 'in', 'দাম কত?', 'm2', '', '']];
  const ledger = [['Timestamp', 'Product ID', 'Variant', 'ChangeType', 'QtyBefore', 'QtyAfter', 'ReservedBefore', 'ReservedAfter', 'Reason', 'OrderId', 'Admin'],
    [new Date(NOW - 86400000), 'ABY-1', 'M', 'ORDER_RESERVE', 1, 0, 0, 1, 'order', 'MA-3', 'system'],
    [new Date(NOW - 3600000), 'HJB-2', 'Free', 'MANUAL', 5, 9, 0, 0, 'restock', '', 'Owner']];
  const carts = [['Phone', 'Name', 'CartSummary', 'CartValue', 'CreatedAt', 'UpdatedAt', 'Status'],
    ['01755555555', 'Mita', 'Abaya Black × 1', 1450, new Date(NOW - 2 * 86400000), new Date(NOW - 86400000), 'open'],
    ['01755555556', 'Old', 'x', 10, new Date(NOW - 30 * 86400000), new Date(NOW - 20 * 86400000), 'open']];
  const waitlist = [['ProductId', 'ProductName', 'Contact', 'IsEmail', 'CreatedAt', 'Notified', 'Variant'], ['ABY-1', 'Abaya Black', '01766666666', 'no', new Date(NOW - 86400000), '', 'M']];
  const reorder = [['OrderId', 'Phone', 'Name', 'CouponCode', 'CreatedAt', 'Contacted'], ['MA-1', '01711111111', 'Rina', 'BACK10', new Date(NOW - 86400000), '']];
  return { 'Online Order': orders, Sessions: sessions, Admins: admins, Blocked: blocked, StockVariants: stock, MessengerContacts: msgr,
    MessengerMessages: msgs, StockLedger: ledger, AbandonedCarts: carts, StockWaitlist: waitlist, ReorderOffers: reorder };
}

// What the Sheets API would return for those values (serials + formatted copy; trailing blanks trimmed).
function apiCopies(values) {
  const trim = (row) => { const r = row.slice(); while (r.length && (r[r.length - 1] === '' || r[r.length - 1] == null)) r.pop(); return r; };
  const raw = values.map((row) => trim(row.map((v) => (v instanceof Date ? serialOf(v) : v))));
  const formatted = values.map((row) => trim(row.map((v) => (v instanceof Date ? fmt(v) : typeof v === 'number' ? String(v) : v))));
  return { raw, formatted };
}

function withNow(fn) {
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } static [Symbol.hasInstance](x) { return x instanceof RealDate; } }
  global.Date = FakeDate;
  // Keep the fixture clock active while promises settle. Otherwise
  // date-dependent session checks race with the real wall clock.
  var result;
  try { result = fn(); }
  catch (err) { global.Date = RealDate; throw err; }
  if (result && typeof result.then === 'function') {
    return Promise.resolve(result).finally(() => { global.Date = RealDate; });
  }
  global.Date = RealDate;
  return result;
}

async function makeCores() {
  const { createCore } = await lib('_lib/gs-core.js');
  const { buildEnv, toAppsScriptValues } = await lib('_lib/sheets-shim.js');
  const data = fixture();
  const truth = { spreadsheetId: 'SHEET', url: 'https://docs.google.com/spreadsheets/d/SHEET/edit', timeZone: 'Asia/Dhaka', scriptId: 'SCRIPT', sheets: {} };
  const edge = { ...truth, sheets: {} };
  Object.keys(data).forEach((name, i) => {
    truth.sheets[name] = { id: i + 1, values: data[name], rowCount: 1000, columnCount: 50 };
    const { raw, formatted } = apiCopies(data[name]);
    edge.sheets[name] = { id: i + 1, values: toAppsScriptValues(raw, formatted, 'Asia/Dhaka'), rowCount: 1000, columnCount: 50 };
  });
  return { truth: createCore(buildEnv(truth)), edge: createCore(buildEnv(edge)), buildEnv, createCore, truthSnap: truth };
}

test('generated core is in sync with the Apps Script sources', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-gs-core.mjs'), '--check'], { stdio: 'pipe' });
});

test('serial dates become the same instants Apps Script returns', async () => {
  const { serialToDate, formatDate } = await lib('_lib/sheets-shim.js');
  const d = new Date(Date.UTC(2026, 9, 20, 8, 30, 15));
  assert.equal(serialToDate(serialOf(d), 'Asia/Dhaka').getTime(), d.getTime());
  assert.equal(formatDate(d, 'GMT+6', 'dd-MM-yyyy HH:mm'), '20-10-2026 14:30');
  assert.equal(formatDate(d, 'Asia/Dhaka', 'yyyy-MM-dd'), '2026-10-20');
});

test('AdminOrderList and AdminOrderGet match the Apps Script answer exactly', async () => {
  const { truth, edge } = await makeCores();
  for (const p of [{ Token: 'tok-admin' }, { Token: 'tok-admin', Limit: '2' }, { Token: 'tok-admin', Limit: '2', Cursor: '3' }]) {
    const a = withNow(() => truth.adminOrderList_({ parameter: p }));
    const b = withNow(() => edge.adminOrderList_({ parameter: p }));
    assert.equal(a.ok, true);
    assert.equal(JSON.stringify(b), JSON.stringify(a));
  }
  const full = withNow(() => edge.adminOrderList_({ parameter: { Token: 'tok-admin', OrderView: 'real' } }));
  assert.deepEqual(full.orders.map((o) => o.orderId), ['MA-3', 'MA-2', 'MA-1']);
  const archive = withNow(() => edge.adminOrderList_({ parameter: { Token: 'tok-admin', OrderView: 'archive' } }));
  assert.deepEqual(archive.orders.map((o) => o.orderId), ['MA-4']);
  assert.equal(full.counts.today, 1);
  assert.equal(full.orders.find((o) => o.orderId === 'MA-2').blocked, true);
  for (const id of ['MA-1', 'MA-3', 'MA-4']) {
    const a = withNow(() => truth.adminOrderGet_({ parameter: { Token: 'tok-admin', OrderId: id } }));
    const b = withNow(() => edge.adminOrderGet_({ parameter: { Token: 'tok-admin', OrderId: id } }));
    assert.equal(a.ok, true);
    assert.equal(JSON.stringify(b), JSON.stringify(a));
  }
  const got = withNow(() => edge.adminOrderGet_({ parameter: { Token: 'tok-admin', OrderId: 'MA-3' } }));
  assert.equal(got.order.couponCode, 'EID10');
  assert.equal(got.history.stats.total, 1);
  assert.equal(got.prevId, 'MA-2');
  assert.equal(got.nextId, 'MA-4');
});

test('dashboard, verify, fraud, staff and customer reads match Apps Script exactly', async () => {
  const { truth, edge } = await makeCores();
  const cases = [
    (c) => c.verifyAdminSession_('tok-admin'),
    (c) => c.listAdminOrders_({ parameter: { Token: 'tok-admin', Limit: '80' } }),
    (c) => c.adminFraudCheck_({ parameter: { Token: 'tok-admin', Phone: '01711111111', OrderId: 'MA-3' } }),
    (c) => c.adminStaffList_({ parameter: { Token: 'tok-admin' } }),
    (c) => c.adminCustomerLookup_({ parameter: { Token: 'tok-admin', Phone: '01711111111' } }),
    (c) => c.adminCustomerLookup_({ parameter: { Token: 'tok-admin', Phone: '01799999999' } }),
    (c) => c.getAdminStockVariants_({ parameter: { Token: 'tok-admin', StockStatus: 'all' } }),
    (c) => c.getAdminStockVariants_({ parameter: { Token: 'tok-admin', Search: 'aby', CategoryMap: '{"HJB-2":"hijab"}' } }),
    (c) => c.getAdminAnalyticsV2_({ parameter: { Token: 'tok-admin', Range: 'today' } }),
    (c) => c.getAdminAnalyticsV2_({ parameter: { Token: 'tok-admin', Range: '30d' } }),
    (c) => c.getAdminAnalyticsV2_({ parameter: { Token: 'tok-admin', Range: 'all' } }),
    (c) => c.inboxList_({ parameter: { Token: 'tok-admin', Unread: '1', Limit: '300' } }),
    (c) => c.inboxThread_({ parameter: { Token: 'tok-admin', PageId: '964928770039259', PSID: '222' } }),
    (c) => c.getAdminStockLedger_({ parameter: { Token: 'tok-admin', Limit: '50' } }),
    (c) => c.getAdminStockLedger_({ parameter: { Token: 'tok-admin', ProductId: 'ABY-1' } }),
    (c) => c.getAdminGrowthData_({ parameter: { Token: 'tok-admin' } }),
  ];
  for (const run of cases) {
    const a = withNow(() => run(truth));
    const b = withNow(() => run(edge));
    assert.equal(a.ok, true, JSON.stringify(a));
    assert.equal(JSON.stringify(b), JSON.stringify(a));
  }
  assert.equal(withNow(() => edge.listAdminOrders_({ parameter: { Token: 'tok-admin' } })).orders[0].time.length > 0, true);
  // Spam chats: out of the normal list and every count; shown only with their own filter.
  const all = withNow(() => truth.inboxList_({ parameter: { Token: 'tok-admin' } }));
  assert.equal(all.contacts.some((c) => c.psid === '333'), false);
  assert.equal(all.stats.spam, 1);
  assert.equal(all.stats.total, 2);
  assert.equal(all.stats.unread, 1);
  const spamOnly = withNow(() => truth.inboxList_({ parameter: { Token: 'tok-admin', Status: 'স্প্যাম' } }));
  assert.deepEqual(spamOnly.contacts.map((c) => c.psid), ['333']);
  assert.equal(spamOnly.contacts[0].spam, true);
  // 24-hour reply window: the customer's last message time (from the thread when the sheet has no column yet).
  const ayesha = all.contacts.find((c) => c.psid === '111');
  assert.equal(ayesha.lastInMs, NOW - 600000);
  const karim = withNow(() => truth.inboxThread_({ parameter: { Token: 'tok-admin', PageId: '964928770039259', PSID: '222' } }));
  assert.equal(karim.contact.lastInMs, NOW - 700000);
  assert.equal(karim.replyWindowMs, 24 * 3600 * 1000);
  assert.throws(() => withNow(() => edge.inboxThread_({ parameter: { PageId: '964928770039259', PSID: '111' } })), /READ_ONLY/, 'unread chat needs a write');
  const growth = withNow(() => edge.getAdminGrowthData_({ parameter: { Token: 'tok-admin' } }));
  assert.equal(growth.abandonedCarts.length, 1);
  assert.equal(growth.stockWaitlist.length, 1);
});

test('expired, unknown and missing tokens are refused', async () => {
  const { edge } = await makeCores();
  assert.equal(withNow(() => edge.adminOrderList_({ parameter: { Token: 'tok-old' } })).error, 'EXPIRED');
  assert.equal(withNow(() => edge.adminOrderList_({ parameter: { Token: 'nope' } })).error, 'INVALID_TOKEN');
  assert.equal(withNow(() => edge.adminOrderGet_({ parameter: {} })).ok, false);
});

test('the stand-in refuses every write', async () => {
  const { buildEnv, createCore, truthSnap } = await makeCores();
  const snap = { ...truthSnap, sheets: { ...truthSnap.sheets } };
  delete snap.sheets.Sessions; // verifySession_ would have to create the sheet
  const core = createCore(buildEnv(snap));
  assert.throws(() => withNow(() => core.adminOrderList_({ parameter: { Token: 'tok-admin' } })), /READ_ONLY/);
});

test('endpoint: full request through mocked Google APIs', async () => {
  const { handleAdminRead } = await lib('api/admin-read.js');
  const { _resetTokenCache } = await lib('_lib/google-auth.js');
  const { _resetMetaCache } = await lib('_lib/sheet-snapshot.js');
  _resetTokenCache(); _resetMetaCache();
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = JSON.stringify({ client_email: 'reader@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  const data = fixture();
  const names = Object.keys(data);
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    calls.push(String(url));
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
      assert.match(String(init.body), /assertion=[\w-]+\.[\w-]+\.[\w-]+/);
      return ok({ access_token: 'AT', expires_in: 3600 });
    }
    assert.equal(init.headers.Authorization, 'Bearer AT');
    if (/values:batchGet/.test(url)) {
      const formatted = /FORMATTED_VALUE/.test(url) && !/UNFORMATTED/.test(url);
      const asked = new URL(url).searchParams.getAll('ranges').map((r) => r.replace(/^'|'$/g, '').replace(/''/g, "'"));
      asked.forEach((n) => assert.ok(names.includes(n), 'unknown tab ' + n));
      return ok({ valueRanges: asked.map((n) => ({ values: apiCopies(data[n])[formatted ? 'formatted' : 'raw'] })) });
    }
    return ok({ spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/SHEET/edit', properties: { timeZone: 'Asia/Dhaka' },
      sheets: names.map((n, i) => ({ properties: { title: n, sheetId: i + 1, gridProperties: { rowCount: 1000, columnCount: 50 } } })).concat([{ properties: { title: 'Products', sheetId: 99 } }]) });
  };
  const req = (body, headers = {}) => new Request('https://muslimabaya.com/api/admin-read', { method: 'POST', body: new URLSearchParams(body), headers });
  const env = { GOOGLE_SA_JSON: sa, SHEET_ID: 'SHEET' };

  const res = await withNow(() => handleAdminRead(req({ RecordType: 'AdminOrderList', Token: 'tok-admin', Limit: '80' }), env, { fetch: fakeFetch, now: () => NOW }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('X-MA-Source'), 'edge');
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.orders.length, 3, 'default order view excludes cancelled orders');
  const archiveRes = await withNow(() => handleAdminRead(req({ RecordType: 'AdminOrderList', Token: 'tok-admin', Limit: '80', OrderView: 'archive' }), env, { fetch: fakeFetch, now: () => NOW }));
  assert.equal(archiveRes.status, 200);
  assert.deepEqual((await archiveRes.json()).orders.map((o) => o.orderId), ['MA-4'], 'OrderView must pass through the Cloudflare read endpoint');
  assert.ok(!calls.some((u) => /Products/.test(decodeURIComponent(u))), 'only the needed tabs are read');

  const declined = await handleAdminRead(req({ RecordType: 'AdminOrderList', Token: 'nope' }), env, { fetch: fakeFetch, now: () => NOW });
  assert.equal(declined.status, 409);
  assert.equal((await handleAdminRead(req({ RecordType: 'AdminOrderUpdate', Token: 'tok-admin' }), env, { fetch: fakeFetch })).status, 400);
  assert.equal((await handleAdminRead(req({ RecordType: 'AdminOrderList', Token: 'x' }), {}, { fetch: fakeFetch })).status, 503);
  assert.equal((await handleAdminRead(req({ RecordType: 'AdminOrderList', Token: 'x' }, { Origin: 'https://evil.example' }), env, { fetch: fakeFetch })).status, 403);
  assert.equal(calls.filter((u) => u.startsWith('https://oauth2')).length, 1, 'access token is reused');

  calls.length = 0;
  const verify = await handleAdminRead(req({ RecordType: 'AdminVerify', Token: 'tok-admin' }), env, { fetch: fakeFetch, now: () => NOW + 1000 });
  assert.equal(verify.status, 200);
  const tabs = calls.filter((u) => /batchGet/.test(u)).flatMap((u) => new URL(u).searchParams.getAll('ranges'));
  assert.deepEqual([...new Set(tabs)].sort(), ["'Admins'", "'Sessions'"], 'login check reads only the login tabs');
  const unreadChat = await handleAdminRead(req({ RecordType: 'InboxThread', Token: 'tok-admin', PageId: '964928770039259', PSID: '111' }), env, { fetch: fakeFetch, now: () => NOW + 2000 });
  assert.equal(unreadChat.status, 409, 'marking a chat read is left to Apps Script');
  assert.equal((await unreadChat.json()).reason, 'NEEDS_WRITE');

  const { handleHealth, _resetHealthCache } = await lib('api/admin-read.js');
  _resetHealthCache();
  const health = await handleHealth(env, { fetch: fakeFetch, now: () => NOW });
  const hb = await health.json();
  assert.equal(health.status, 200);
  assert.equal(hb.ok, true);
  assert.deepEqual(Object.keys(hb).sort(), ['ms', 'ok'], 'health answer carries no sheet data');
  const before = calls.length;
  assert.equal((await handleHealth(env, { fetch: fakeFetch, now: () => NOW + 30000 })).status, 200);
  assert.equal(calls.length, before, 'a repeat check within a minute does not read the sheet again');
  _resetHealthCache();
  assert.equal((await handleHealth({}, { fetch: fakeFetch })).status, 503);
});

test('AdminOrderList labels each order from the same phone\'s EARLIER orders only', async () => {
  const { edge } = await makeCores();
  const res = withNow(() => edge.adminOrderList_({ parameter: { Token: 'tok-admin' } }));
  const by = Object.fromEntries(res.orders.map((o) => [o.orderId, o]));
  assert.equal(by['MA-1'].customerProfile.type, 'new');          // Rina's first order
  assert.equal(by['MA-3'].customerProfile.type, 'returning');    // Rina again, MA-1 was delivered
  assert.equal(by['MA-3'].customerProfile.delivered, 1);
  assert.equal(by['MA-3'].reviewNeeded, false);
  assert.equal(by['MA-2'].reviewNeeded, false);                  // blocked phone, but already Confirmed
  assert.equal(res.counts.review, 0);
});

test('a Pending order from a phone with an earlier Fake order is flagged for review', async () => {
  const { createCore } = await lib('_lib/gs-core.js');
  const { buildEnv } = await lib('_lib/sheets-shim.js');
  const data = fixture();
  const orders = data['Online Order'];
  const fakeRow = orders[1].slice(); fakeRow[2] = '01799999999'; fakeRow[9] = 'MA-F1'; fakeRow[10] = 'Fake'; fakeRow[13] = '';
  const nextRow = orders[3].slice(); nextRow[2] = '01799999999'; nextRow[9] = 'MA-F2'; nextRow[10] = 'Pending';
  orders.push(fakeRow, nextRow);
  const snap = { spreadsheetId: 'SHEET', url: 'u', timeZone: 'Asia/Dhaka', scriptId: 'S', sheets: {} };
  Object.keys(data).forEach((name, i) => { snap.sheets[name] = { id: i + 1, values: data[name], rowCount: 1000, columnCount: 50 }; });
  const core = createCore(buildEnv(snap));
  const res = withNow(() => core.adminOrderList_({ parameter: { Token: 'tok-admin' } }));
  const f2 = res.orders.find((o) => o.orderId === 'MA-F2');
  assert.equal(f2.risk, 'high');
  assert.equal(f2.reviewNeeded, true);
  assert.equal(f2.customerProfile.fake, 1);
  const archive = withNow(() => core.adminOrderList_({ parameter: { Token: 'tok-admin', OrderView: 'archive' } }));
  assert.equal(archive.orders.find((o) => o.orderId === 'MA-F1').customerProfile.type, 'new');
  assert.equal(res.counts.review, 1);
  assert.equal(res.counts.Fake, 1);
});

test('reports leave Fake orders out of order and revenue totals and count them separately', async () => {
  const { createCore } = await lib('_lib/gs-core.js');
  const { buildEnv } = await lib('_lib/sheets-shim.js');
  const run = (extraRows) => {
    const data = fixture();
    data['Online Order'].push(...extraRows(data['Online Order']));
    const snap = { spreadsheetId: 'SHEET', url: 'u', timeZone: 'Asia/Dhaka', scriptId: 'S', sheets: {} };
    Object.keys(data).forEach((name, i) => { snap.sheets[name] = { id: i + 1, values: data[name], rowCount: 1000, columnCount: 50 }; });
    return withNow(() => createCore(buildEnv(snap)).getAdminAnalyticsV2_({ parameter: { Token: 'tok-admin', Range: 'all' } }));
  };
  const base = run(() => []);
  const withFake = run((orders) => { const r = orders[1].slice(); r[2] = '01799999999'; r[9] = 'MA-F1'; r[10] = 'Fake'; r[13] = ''; return [r]; });
  assert.equal(base.ok, true);
  assert.equal(withFake.summary.totalOrders, base.summary.totalOrders);
  assert.equal(withFake.summary.totalOrderValue, base.summary.totalOrderValue);
  assert.equal(withFake.summary.customerCount, base.summary.customerCount);
  assert.equal(withFake.summary.fakeCount, 1);
});

test('report source breakdown counts fake, failed and real delivered revenue per ad source', async () => {
  const { createCore } = await lib('_lib/gs-core.js');
  const { buildEnv } = await lib('_lib/sheets-shim.js');
  const data = fixture();
  const orders = data['Online Order'];
  const fakeRow = orders[2].slice(); fakeRow[2] = '01799999999'; fakeRow[9] = 'MA-F1'; fakeRow[10] = 'Fake'; fakeRow[13] = '';
  // Logical column 37 (Source) is raw index 37 here: this fixture has an extra Size column at index 7.
  orders[2][37] = 'Facebook'; fakeRow[37] = 'Facebook';
  orders.push(fakeRow);
  const snap = { spreadsheetId: 'SHEET', url: 'u', timeZone: 'Asia/Dhaka', scriptId: 'S', sheets: {} };
  Object.keys(data).forEach((name, i) => { snap.sheets[name] = { id: i + 1, values: data[name], rowCount: 1000, columnCount: 50 }; });
  const res = withNow(() => createCore(buildEnv(snap)).getAdminAnalyticsV2_({ parameter: { Token: 'tok-admin', Range: 'all' } }));
  const fb = res.sourceBreakdown.find((s) => s.source === 'Facebook');
  assert.ok(fb, JSON.stringify(res.sourceBreakdown));
  assert.equal(fb.fake, 1);
  assert.equal(typeof fb.deliveredValue, 'number');
  assert.ok('successRate' in fb && 'failed' in fb);
});

test('a customer with two contact rows is one chat, and opening it clears the new-message mark on both', () => {
  const vm = require('node:vm'); const fs = require('node:fs');
  const src = fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8').replace(/\r\n/g, '\n');
  const fn = (name) => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name); return src.slice(i, src.indexOf('\n}\n', i) + 3); };
  const ctx = {}; vm.createContext(ctx); vm.runInContext(fn('msgrMergeContacts_'), ctx);
  const c = (o) => ({ pageId: 'P', psid: '1', status: 'স্প্যাম', unread: 0, lastSeen: 'a', lastSeenMs: 10, lastMessage: 'old', lastDirection: 'in', lastInMs: 5, fromAd: '', ...o });
  const out = ctx.msgrMergeContacts_([c({ unread: 2 }), c({ psid: '2' }), c({ status: 'নতুন', unread: 1, lastSeenMs: 20, lastMessage: 'new' }), c({ pageId: 'Q' })]);
  assert.equal(out.length, 3, 'same person on another Page stays a separate chat');
  assert.equal(out[0].status, 'স্প্যাম', 'the row every write uses decides the status');
  assert.equal(out[0].lastMessage, 'new'); assert.equal(out[0].unread, 3);
});

test('reading a chat with a duplicate contact row resets every row of that customer only', async () => {
  const { createCore } = await lib('_lib/gs-core.js');
  const { buildEnv } = await lib('_lib/sheets-shim.js');
  const data = fixture(); const sheets = {}; const rows = data.MessengerContacts;
  rows.push(['222', 'Karim', new Date(NOW - 9e7), new Date(NOW - 9.1e6), '', '', 'New', '', 'hi', 'in', 1, '', '', '', '', '']);
  Object.keys(data).forEach((name, i) => { sheets[name] = { id: i + 1, values: data[name], rowCount: 1000, columnCount: 50 }; });
  const core = createCore(buildEnv({ spreadsheetId: 'S', url: '', timeZone: 'Asia/Dhaka', scriptId: 'X', sheets }));
  const list = withNow(() => core.inboxList_({ parameter: { Token: 'tok-admin' } }));
  assert.equal(list.contacts.filter((x) => x.psid === '222').length, 1);
  assert.equal(list.stats.total, 2);
  // The read-only copy refuses the write: proof that the second row is reset although the first one is already read.
  assert.throws(() => withNow(() => core.inboxThread_({ parameter: { PageId: '964928770039259', PSID: '222' } })), /READ_ONLY/);
  rows[rows.length - 1][10] = 0;
  assert.equal(withNow(() => core.inboxThread_({ parameter: { PageId: '964928770039259', PSID: '222' } })).ok, true);
});

test('AdminOrderList marks unclosed MA-LEGACY orders older than 45 days as old records, and nothing else', async () => {
  const { createCore } = await lib('_lib/gs-core.js');
  const { buildEnv } = await lib('_lib/sheets-shim.js');
  const data = fixture();
  const orders = data['Online Order'];
  const add = (id, date, status, phone) => { const r = orders[2].slice(); r[0] = date; r[2] = phone; r[9] = id; r[10] = status; r[13] = ''; orders.push(r); };
  add('MA-LEGACY-1', '21-05-2026 09:27:28', '', '01811111111');
  add('MA-LEGACY-2', '06-06-2026 01:00:00', 'Shipped', '01811111112');
  add('MA-LEGACY-3', '21-05-2026 09:27:28', 'Delivered', '01811111113');
  add('MA-LEGACY-4', '20-10-2026 09:27:28', '', '01811111114');      // typed into the sheet yesterday: still work to do
  add('MA-20260521-1', '21-05-2026 09:27:28', 'Pending', '01811111115');
  const snap = { spreadsheetId: 'SHEET', url: 'u', timeZone: 'Asia/Dhaka', scriptId: 'S', sheets: {} };
  Object.keys(data).forEach((name, i) => { snap.sheets[name] = { id: i + 1, values: data[name], rowCount: 1000, columnCount: 50 }; });
  const res = withNow(() => createCore(buildEnv(snap)).adminOrderList_({ parameter: { Token: 'tok-admin' } }));
  assert.deepEqual(res.orders.filter((o) => o.oldRecord).map((o) => o.orderId).sort(), ['MA-LEGACY-1', 'MA-LEGACY-2']);
  assert.deepEqual({ ...res.oldCounts }, { all: 2, Pending: 1, Shipped: 1 });
  assert.equal(res.orders.find((o) => o.orderId === 'MA-LEGACY-1').status, 'Pending', 'the status itself is untouched');
});
