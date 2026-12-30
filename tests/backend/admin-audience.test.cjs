// Admin → বিজ্ঞাপনের অডিয়েন্স: lists built from the shop's own orders (apps-script/AdminAudience.gs).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8');

function orderRow(day, name, phone, total, status, courier) {
  const r = new Array(13).fill('');
  r[0] = day; r[1] = name; r[2] = phone; r[7] = total; r[8] = 'MA-' + Math.random(); r[9] = status; r[12] = courier || '';
  return r;
}

function run(params, { orders, carts = [], blocked = {}, role = 'owner', imports = [], optouts = [], contacts = [], messages = [] }) {
  const listSheet = (list) => ({
    getLastRow: () => list.length + 1,
    getRange: (r, c, nr) => ({ getValues: () => list.slice(r - 2, r - 2 + nr), setNumberFormat() {}, setValues: (v) => { list.push(...v); } }),
    deleteRow: (r) => { list.splice(r - 2, 1); },
  });
  const importSheet = {
    getLastRow: () => imports.length + 1,
    getRange: (r, c, nr) => ({
      getValues: () => imports.slice(r - 2, r - 2 + nr),
      setNumberFormat() {},
      setValues: (v) => { v.forEach((x) => imports.push(x)); },
      clearContent: () => { imports.length = 0; },
    }),
  };
  const ctx = {
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ensureSheet_: (n) => (n === 'AudienceOptOut' ? listSheet(optouts) : importSheet),
    MSGR_SHEET: 'MessengerContacts', MSGR_MSG_SHEET: 'MessengerMessages', MC_HEADERS: new Array(22), MC: { LAST: 4 }, WA_CHANNEL_ID_: 'whatsapp', WA_STAFF_PHONES_: ['8801971642683'],
    MSGR_CONFIRMED_STATUS: 'won', MSGR_DELIVERED_STATUS: 'done', msgrContactFromRow_: (r) => r[21],
    String, Number, Object, Array, Math, Date, parseInt, isFinite, JSON,
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => (n === 'AudienceImport' ? importSheet : n === 'AudienceOptOut' ? listSheet(optouts) : n === 'MessengerContacts' ? listSheet(contacts) : n === 'MessengerMessages' ? listSheet(messages) : { getLastRow: () => orders.length + 1 }) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(read('AdminOrders.gs'), ctx);
  vm.runInContext(read('AdminAudience.gs'), ctx);
  vm.runInContext(read('InboxSales.gs').match(/function inboxPhonesIn_[\s\S]*?\n\}/)[0], ctx);
  Object.assign(ctx, {
    verifyAdminSession_: (t) => (t === 'tok' ? { ok: true, role: role === 'owner' ? 'admin' : 'staff' } : { ok: false, error: 'INVALID_TOKEN' }),
    requireOwnerAdmin_: (v) => (v.role === 'admin' ? null : { ok: false, error: 'OWNER_ONLY' }),
    param_: (e, k) => (e.parameter[k] == null ? '' : e.parameter[k]),
    normalizePhone_: (p) => String(p || '').replace(/\D/g, '').replace(/^880/, '0').slice(-11),
    dayKeyFromCell_: (v) => String(v || '').slice(0, 10),
    readOnlineOrderRows_: () => orders,
    admBlockedMap_: () => blocked,
    ensureAbandonedCartsSheet_: () => ({ getDataRange: () => ({ getValues: () => [['Phone'], ...carts] }) }),
  });
  const handler = params.RecordType === 'AdminAudienceOptOut' ? ctx.adminAudienceOptOut_ : /^AdminAudienceImport/.test(params.RecordType) ? ctx.adminAudienceImport_ : ctx.adminAudienceExport_;
  return JSON.parse(JSON.stringify(handler({ parameter: Object.assign({ Token: 'tok' }, params) })));
}

const ORDERS = [
  orderRow('2026-01-05', 'Rina Akter', '01711111111', 1500, 'Delivered'),
  orderRow('2026-11-01', 'Rina Akter', '01711111111', 2000, 'Delivered'),
  orderRow('2026-11-02', 'Karim', '01722222222', 1200, 'Delivered'),
  orderRow('2026-11-03', 'Fake Guy', '01733333333', 900, 'Fake'),
  orderRow('2026-11-04', 'Nusrat Jahan', '01744444444', 1100, 'Pending'),
  orderRow('2026-11-05', 'Twice Cancel', '01755555555', 800, 'Cancelled'),
  orderRow('2026-11-06', 'Twice Cancel', '01755555555', 800, 'Confirmed', 'Returned'),
];

test('counts only (no rows) for the page load, and it is owner only', () => {
  const res = run({ RecordType: 'AdminAudienceCounts', List: 'buyers' }, { orders: ORDERS });
  assert.equal(res.ok, true);
  assert.equal(res.rows, undefined);
  assert.deepEqual(res.counts, { buyers: 2, repeat: 1, all: 3, abandoned: 0, leads: 0, exclude: 2, optout: 0 });
  assert.equal(run({ RecordType: 'AdminAudienceCounts' }, { orders: ORDERS, role: 'staff' }).error, 'OWNER_ONLY');
});

test('buyers export is in Meta customer-list shape with delivered value', () => {
  const res = run({ RecordType: 'AdminAudienceExport', List: 'buyers' }, { orders: ORDERS });
  const rina = res.rows.find((r) => r.phone === '8801711111111');
  assert.deepEqual(rina, { phone: '8801711111111', fn: 'Rina', ln: 'Akter', country: 'bd', value: 3500 });
  assert.equal(res.rows.length, 2);
});

test('exclude list has Fake, blocked and repeat cancellers; they never appear in other lists', () => {
  const blocked = { '01722222222': true };
  const ex = run({ RecordType: 'AdminAudienceExport', List: 'exclude' }, { orders: ORDERS, blocked });
  assert.deepEqual(ex.rows.map((r) => r.phone).sort(), ['8801722222222', '8801733333333', '8801755555555']);
  const all = run({ RecordType: 'AdminAudienceExport', List: 'all' }, { orders: ORDERS, blocked });
  assert.deepEqual(all.rows.map((r) => r.phone).sort(), ['8801711111111', '8801744444444']);
});

test('Months limits the period, but an old Fake order still excludes the phone', () => {
  const orders = ORDERS.concat([orderRow('2025-01-01', 'Old Faker', '01766666666', 500, 'Fake'), orderRow('2026-11-10', 'Old Faker', '01766666666', 500, 'Delivered')]);
  const res = run({ RecordType: 'AdminAudienceExport', List: 'repeat', Months: '3' }, { orders });
  assert.deepEqual(res.rows, []); // Rina's first delivery is older than 3 months
  const buyers = run({ RecordType: 'AdminAudienceExport', List: 'buyers', Months: '3' }, { orders });
  assert.ok(!buyers.rows.some((r) => r.phone === '8801766666666'));
});

test('abandoned checkout only when no order came from that phone afterwards', () => {
  const carts = [
    ['01799999999', 'New Visitor', 'Abaya', 1500, '2026-11-20', '2026-11-20', 'open'],
    ['01744444444', 'Nusrat Jahan', 'Abaya', 1100, '2026-11-01', '2026-11-01', 'open'], // ordered on 11-04
    ['01733333333', 'Fake Guy', 'Abaya', 900, '2026-11-20', '2026-11-20', 'open'],     // excluded phone
  ];
  const res = run({ RecordType: 'AdminAudienceExport', List: 'abandoned' }, { orders: ORDERS, carts });
  assert.deepEqual(res.rows.map((r) => r.phone), ['8801799999999']);
});

test('a contacted unfinished checkout still counts; names list says who and why', () => {
  const carts = [['01799999999', 'New Visitor', 'Abaya x1', 1500, '2026-11-20', '2026-11-20', 'contacted'], ['01788888888', 'X', 'Abaya', 900, '2026-11-20', '2026-11-20', 'dismissed']];
  const a = run({ RecordType: 'AdminAudiencePeople', List: 'abandoned' }, { orders: ORDERS, carts });
  assert.equal(a.total, 1);
  assert.equal(a.people[0].contacted, true);
  assert.equal(a.people[0].cart, 'Abaya x1');
  const ex = run({ RecordType: 'AdminAudiencePeople', List: 'exclude' }, { orders: ORDERS });
  assert.deepEqual(ex.people.map((p) => p.reason).sort(), ['failed', 'fake']);
  assert.equal(run({ RecordType: 'AdminAudiencePeople', List: 'all' }, { orders: ORDERS, role: 'staff' }).error, 'OWNER_ONLY');
});

test('earlier customers: import cleans, counts as buyers without doubling, keeps Fake out, and can be cleared', () => {
  const imports = [];
  const rows = [{ phone: '8801788888888', name: '=Salma', value: 1800 }, { phone: '01711111111', name: 'Rina', value: 900 },
    { phone: '01733333333', name: 'Fake Guy' }, { phone: '01788888888' }, { phone: '123' }];
  const send = (type, more) => run(Object.assign({ RecordType: type }, more), { orders: ORDERS, imports });
  assert.deepEqual(send('AdminAudienceImport', { Rows: JSON.stringify(rows) }), { ok: true, added: 3, invalid: 1, duplicate: 1 });
  assert.equal(imports[0][1], 'Salma');
  const buyers = send('AdminAudienceExport', { List: 'buyers' });
  assert.equal(buyers.rows.find((r) => r.phone === '8801711111111').value, 3500); // own orders win, not doubled
  assert.equal(buyers.rows.find((r) => r.phone === '8801788888888').value, 1800);
  assert.equal(buyers.counts.buyers, 3);
  assert.equal(buyers.counts.repeat, 1);
  assert.ok(!buyers.rows.some((r) => r.phone === '8801733333333'));
  assert.deepEqual(send('AdminAudienceImportClear'), { ok: true, removed: 3 });
  assert.equal(send('AdminAudienceCounts').counts.buyers, 2);
  assert.equal(run({ RecordType: 'AdminAudienceImport', Rows: JSON.stringify(rows) }, { orders: ORDERS, role: 'staff' }).error, 'OWNER_ONLY');
});

const contact = (o) => { const r = new Array(22).fill(''); r[3] = '2026-12-01'; r[21] = Object.assign({ psid: '', name: '', pageId: 'P', pageName: 'Page', status: 'new', orderId: '', lastDirection: 'in', lastMessage: '', spam: false, fromAd: false }, o); return r; };

test('message leads: known number, never ordered, not spam, not the shop itself', () => {
  const contacts = [
    contact({ psid: '8801788888888', name: 'Lamia', pageId: 'whatsapp', pageName: 'WhatsApp Business', fromAd: true }),
    contact({ psid: '8801711111111', name: 'Rina', pageId: 'whatsapp' }),       // already a customer
    contact({ psid: '8801971642683', name: 'Shop', pageId: 'whatsapp' }),       // staff phone
    contact({ psid: '8801799999999', pageId: 'whatsapp', spam: true }),
    contact({ psid: '555', name: 'Mim', lastMessage: 'ok' }),
    contact({ psid: '556', name: 'NoPhone', lastMessage: 'dam koto?' }),
    contact({ psid: '557', name: 'OutOnly', lastDirection: 'out', lastMessage: 'call 01755555550' }),
  ];
  const say = (psid, dir, text) => ['2026-12-01', 'P', psid, dir, text];
  const messages = [say('555', 'in', 'আমার নাম্বার ০১৭৬৬-৬৬৬৬৬৬, ঢাকা'), say('555', 'in', 'apnader number 01971642683?'), say('555', 'in', 'ok'), say('556', 'in', 'dam koto?'), say('557', 'out', 'call 01755555550')];
  const res = run({ RecordType: 'AdminAudiencePeople', List: 'leads' }, { orders: ORDERS, contacts, messages });
  assert.deepEqual(res.people.map((p) => p.phone), ['01788888888', '01766666666']);
  assert.equal(res.people[0].fromAd, true);
});

test('a customer who wants no ads leaves every list and can come back', () => {
  const optouts = [];
  const send = (type, more) => run(Object.assign({ RecordType: type }, more), { orders: ORDERS, optouts });
  assert.equal(send('AdminAudienceOptOut', { Phone: '+880 1711-111111', Name: 'Rina' }).ok, true);
  send('AdminAudienceOptOut', { Phone: '01711111111' });
  assert.equal(optouts.length, 1);
  const c = send('AdminAudienceCounts').counts;
  assert.deepEqual([c.buyers, c.repeat, c.all, c.optout], [1, 0, 2, 1]);
  assert.equal(send('AdminAudiencePeople', { List: 'optout' }).people[0].name, 'Rina');
  assert.equal(send('AdminAudienceExport', { List: 'optout' }).rows, undefined);
  send('AdminAudienceOptOut', { Phone: '01711111111', Off: '1' });
  assert.equal(send('AdminAudienceCounts').counts.buyers, 2);
  assert.equal(send('AdminAudienceOptOut', { Phone: '12' }).error, 'INVALID_PHONE');
});
