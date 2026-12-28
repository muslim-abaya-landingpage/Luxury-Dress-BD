// Inbox: the ad behind a chat and its products, the follow-up list, and orders matched to chats by phone number.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8').replace(/\r\n/g, '\n');
const code = read('Code.gs'), sales = read('InboxSales.gs'), adm = read('AdminOrders.gs');
const fn = (src, name) => { const s = src.indexOf('\nfunction ' + name + '('); assert.notEqual(s, -1, name); return src.slice(s, src.indexOf('\n}\n', s) + 3); };
const PAGE = '381729145014885', H = 3600000, AD = '120212345678901234';

function sheet(rows) {
  return { rows, getLastColumn: () => Math.max(...rows.map((r) => r.length)), getLastRow: () => rows.length, appendRow: (r) => rows.push(r.slice()),
    getDataRange: () => ({ getValues: () => { const w = Math.max(...rows.map((r) => r.length)); return rows.map((r) => Array.from({ length: w }, (_, i) => (r[i] === undefined ? '' : r[i]))); } }),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValue: () => (rows[r - 1] || [])[c - 1], getValues: () => rows.slice(r - 1, r - 1 + nr).map((x) => Array.from({ length: nc }, (_, i) => (x[c - 1 + i] === undefined ? '' : x[c - 1 + i]))),
      setValue: (v) => { rows[r - 1][c - 1] = v; }, setValues: (vs) => vs.forEach((line, i) => { while (rows.length < r + i) rows.push([]); line.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = v; }); }) }) };
}
function setup(opts = {}) {
  const tabs = { MessengerContacts: sheet([['PSID']]), MessengerMessages: sheet([['Time']]), InboxAds: sheet([['AdId', 'PageId', 'Title', 'Photo', 'ProductIds', 'SetBy', 'FirstSeen', 'LastSeen']]) };
  const removed = [], purchases = [];
  const book = { getSheetByName: (n) => tabs[n], insertSheet: () => { throw Error('no'); } };
  const ctx = { Date, JSON, Math, Object, String, Number, Array, isFinite, isNaN, parseInt, parseFloat, RegExp,
    SpreadsheetApp: { getActive: () => book, getActiveSpreadsheet: () => book, flush() {} },
    ensureSheet_: (n) => tabs[n], param_: (e, k) => (e[k] === undefined ? '' : e[k]), getParams_: (e) => e,
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove: (k) => removed.push(k) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
    Utilities: { formatDate: (d) => new Date(d.getTime() + 6 * H).toISOString().slice(0, 10) },
    WA_LAST_INTEREST_CACHE_PREFIX_: 'int_', waFetchCatalogProducts_: () => [{ id: 'TP-9' }, { id: 'ABY-1' }],
    admGetSheet_: () => ({}), admReadHistory_: () => opts.orders || [], parseOrderValue_: Number, sendMessengerPurchase_: (...a) => { purchases.push(a); return { ok: true }; },
    getAdminsSheet_: () => sheet([['Name']]), getMessengerName_: () => '', getMessengerProfile_: () => ({}) };
  vm.createContext(ctx);
  const vars = code.slice(code.indexOf("var MSGR_PAGE_ID = '964928770039259';\nvar MSGR_DATASET_ID", code.indexOf('// ===== Multi-Page') - 200), code.indexOf('\nfunction msgrPageToken_('));
  vm.runInContext(vars + ['msgrPageToken_', 'msgrPageName_', 'msgrContactsSheet_', 'msgrMessagesSheet_', 'msgrRowPageId_', 'msgrFindContactRow_', 'msgrCellMs_', 'msgrHasMessageMid_', 'msgrAttachments_', 'msgrRecordMessage_', 'msgrNeedsFollowUp_',
    'msgrContactFromRow_', 'msgrMergeContacts_', 'inboxList_', 'inboxUpdate_', 'normalizePhone_', 'dayKeyFromCell_', 'formatCell_', 'isOwnTestPhone_', 'msgrTeamNames_'].map((n) => fn(code, n)).join('\n') + fn(adm, 'admNum_') + '\n' + (/WA_CHANNEL_ID_ *=/.test(vars) ? '' : "var WA_CHANNEL_ID_ = 'whatsapp';\n") + sales, ctx);
  ctx.msgrContactsSheet_(); ctx.msgrMessagesSheet_();
  const contact = (o) => { const M = ctx.MC, r = Array(22).fill(''); const now = Date.now();
    r[M.PSID - 1] = o.psid; r[M.PAGE - 1] = o.page || PAGE; r[M.STATUS - 1] = o.status || 'নতুন'; r[M.FIRST - 1] = new Date(now - (o.first || 48) * H); r[M.LAST - 1] = new Date(now - (o.last || 0) * H);
    r[M.LAST_IN - 1] = new Date(now - (o.lastIn || 0) * H); r[M.LAST_DIR - 1] = o.dir || 'in'; r[M.ORDER_ID - 1] = o.orderId || ''; r[M.LINK - 1] = o.link || ''; r[M.ORDER_VALUE - 1] = o.value || '';
    r[M.FOLLOWED - 1] = o.followed ? new Date(now - o.followed * H) : ''; tabs.MessengerContacts.rows.push(r); return r; };
  const says = (psid, text, ago = 1, page = PAGE) => tabs.MessengerMessages.rows.push([new Date(Date.now() - ago * H), page, psid, 'in', text, 'm' + tabs.MessengerMessages.rows.length]);
  return { ctx, tabs, contact, says, removed, purchases };
}
const day = (ago = 0) => new Date(Date.now() - ago * 24 * H);
const order = (id, phone, status = 'Pending', date = day(), total = 990) => [date, 'N', phone, '', '', '', '', total, id, status, '', '', ''];
const plain = (v) => JSON.parse(JSON.stringify(v));

test('the ad is read from message.referral (Messenger) and referral (WhatsApp); other links are not ads', () => {
  const { ctx } = setup();
  const ad = ctx.msgrAdReferral_({ message: { text: 'price', referral: { ad_id: AD, source: 'ADS', ads_context_data: { ad_title: '=নীল ড্রেস', photo_url: 'https://x.fbcdn.net/a.jpg' } } } });
  assert.deepEqual([ad.id, ad.title, ad.photo], [AD, 'নীল ড্রেস', 'https://x.fbcdn.net/a.jpg']);
  assert.equal(ctx.msgrAdReferral_({ referral: { source: 'SHORTLINK', ref: 'x' } }), null);
  assert.equal(ctx.msgrAdReferral_({ message: { text: 'hi' } }), null);
  assert.equal(ctx.waAdReferral_({ referral: { source_type: 'ad', source_id: AD, headline: 'H' } }).id, AD);
  assert.equal(ctx.waAdReferral_({ referral: { source_type: 'post', source_id: '12345' } }), null);
});

test('an ad is stored once with its full id, staff set its products, and the chat finds them', () => {
  const h = setup(); h.contact({ psid: 'P1' }); h.contact({ psid: 'P2' });
  const ad = { id: AD, title: 'নীল ড্রেস', photo: '', hints: [] };
  h.ctx.inboxStoreAd_(PAGE, 'P1', ad); h.ctx.inboxStoreAd_(PAGE, 'P2', ad);
  assert.equal(h.tabs.InboxAds.rows.length, 2);
  assert.equal(h.tabs.MessengerContacts.rows[1][19], 'ad:' + AD);
  assert.ok(h.removed.includes('int_msgr:' + PAGE + ':P1'));
  const stock = [{ id: 'TP-9' }];
  assert.equal(h.ctx.inboxAdProducts_(PAGE, 'P1', stock).length, 0);
  assert.equal(h.ctx.inboxAdProduct_({ AdId: AD, ProductIds: 'NOPE' }, {}).error, 'UNKNOWN_PRODUCT');
  assert.equal(h.ctx.inboxAdProduct_({ AdId: AD, ProductIds: 'TP-9,ABY-1' }, { name: 'Hasan' }).ok, true);
  assert.deepEqual(plain(h.ctx.inboxAdProducts_(PAGE, 'P2', stock)), [{ id: 'TP-9' }], 'only what is in stock');
  assert.deepEqual(plain(h.ctx.inboxAds_().ads[0].productIds), ['TP-9', 'ABY-1']);
});

test('a product id inside the ad is trusted; a title is not', () => {
  const h = setup(); h.contact({ psid: 'P1' });
  h.ctx.inboxStoreAd_(PAGE, 'P1', { id: AD, title: 'ABY-1', photo: '', hints: ['tp-9'] });
  h.ctx.inboxStoreAd_(PAGE, 'P1', { id: '99999999', title: 'ABY-1', photo: '', hints: [undefined] });
  assert.equal(h.tabs.InboxAds.rows[1][4], 'TP-9'); assert.equal(h.tabs.InboxAds.rows[2][4], '');
});

test('follow-up list: silent 2 h, inside 24 h, no order, not yet followed up; the soonest to expire first', () => {
  const h = setup();
  h.contact({ psid: 'late', dir: 'out', last: 20, lastIn: 21 }); h.contact({ psid: 'early', dir: 'out', last: 3, lastIn: 4 });
  h.contact({ psid: 'justnow', dir: 'out', last: 1, lastIn: 1.5 }); h.contact({ psid: 'closed', dir: 'out', last: 25, lastIn: 26 });
  h.contact({ psid: 'wrote', dir: 'in', last: 5, lastIn: 5 }); h.contact({ psid: 'ordered', dir: 'out', last: 5, lastIn: 6, orderId: 'MA-1' });
  h.contact({ psid: 'done', dir: 'out', last: 5, lastIn: 8, followed: 5 }); h.contact({ psid: 'spam', dir: 'out', last: 5, lastIn: 6, status: 'স্প্যাম' });
  const res = h.ctx.inboxList_({ FollowUp: '1' });
  assert.deepEqual(plain(res.contacts.map((c) => c.psid)), ['late', 'early']);
  assert.equal(res.stats.followUp, 2); assert.equal(res.stats.ordered, 1); assert.equal(res.stats.confirmed, 0);
});

test('a second message to a silent customer counts as the follow-up; the bot\'s and quick ones do not', () => {
  const h = setup();
  h.contact({ psid: 'P1', dir: 'out', last: 3, lastIn: 4 }); h.contact({ psid: 'P2', dir: 'out', last: 3, lastIn: 4 }); h.contact({ psid: 'P3', dir: 'out', last: 0.1, lastIn: 1 });
  h.ctx.msgrRecordMessage_(PAGE, 'P1', 'out', 'কনফার্ম করব?', 'a1', 'Hasan', '');
  h.ctx.msgrRecordMessage_(PAGE, 'P2', 'out', 'x', 'a2', 'Bot', '');
  h.ctx.msgrRecordMessage_(PAGE, 'P3', 'out', 'x', 'a3', 'Hasan', '');
  const at = (i) => !!h.tabs.MessengerContacts.rows[i][20];
  assert.deepEqual([at(1), at(2), at(3)], [true, false, false]);
  h.ctx.inboxUpdate_({ PageId: PAGE, PSID: 'P2', FollowUpDone: '1' }, {});
  assert.equal(at(2), true);
});

test('phone numbers are found however they are written', () => {
  const { ctx } = setup();
  const f = (t) => plain(ctx.inboxPhonesIn_(t));
  assert.deepEqual(f('মোবাইল ০১৭১২৩৪৫৬৭৮'), ['01712345678']);
  assert.deepEqual(f('+880 1712-345678'), ['01712345678']);
  assert.deepEqual(f('01712 345 678'), ['01712345678']);
  assert.deepEqual(f('01712345678 2 pcs, 01812345678'), ['01712345678', '01812345678']);
  assert.deepEqual(f('order 1201712345678990'), []);
});

test('an order is linked to the chat that wrote its phone number, without a Purchase to Meta', () => {
  const h = setup({ orders: [order('OLD', '01712345678', 'Delivered', day(30)), order('MA-1', '1712345678'), order('MA-2', '01812345678', 'Confirmed'), order('MA-3', '01912345678', 'Fake'), order('MA-4', '01971642683', 'Confirmed'), order('MA-5', '01612345678', 'Delivered')] });
  h.contact({ psid: 'A' }); h.contact({ psid: 'B' }); h.contact({ psid: 'C' }); h.contact({ psid: 'D' }); h.contact({ psid: 'E', link: 'manual' }); h.contact({ psid: 'A2' });
  h.contact({ psid: '8801612345678', page: 'whatsapp' });
  h.says('A2', '01712345678', 9); h.says('A', 'আমার নম্বর ০১৭১২-৩৪৫৬৭৮', 1); h.says('B', '01812345678'); h.says('C', '01912345678'); h.says('D', '01971642683'); h.says('E', '01812345678');
  const out = h.ctx.inboxLinkOrders_();
  const c = h.tabs.MessengerContacts.rows.slice(1).map((r) => [r[0], r[11], r[6]]);
  assert.deepEqual(plain(c), [['A', 'MA-1', 'নতুন'], ['B', 'MA-2', 'অর্ডার কনফার্ম'], ['C', '', 'নতুন'], ['D', '', 'নতুন'], ['E', '', 'নতুন'], ['A2', '', 'নতুন'], ['8801612345678', 'MA-5', 'ডেলিভারি হয়েছে']]);
  assert.equal(out.linked, 3);
  assert.equal(h.ctx.inboxLinkOrders_().linked, 0, 'a second run changes nothing');
  h.ctx.inboxUpdate_({ PageId: PAGE, PSID: 'B', Status: 'অর্ডার কনফার্ম', OrderId: 'MA-2', OrderValue: '990' }, {});
  assert.equal(h.purchases.length, 0);
  assert.equal(h.ctx.inboxList_({}).stats.ordered, 3);
});

test('a linked order keeps the chat status current; an order removed by staff is not linked again', () => {
  const h = setup({ orders: [order('MA-1', '01712345678', 'Delivered'), order('MA-2', '01812345678', 'Cancelled')] });
  h.contact({ psid: 'A', orderId: 'MA-1', link: 'auto', status: 'অর্ডার কনফার্ম' }); h.contact({ psid: 'B', orderId: 'MA-2', link: 'auto' }); h.contact({ psid: 'M', orderId: 'MA-1', status: 'অর্ডার কনফার্ম' });
  h.says('A', '01712345678');
  assert.equal(h.ctx.inboxLinkOrders_().updated, 2);
  assert.deepEqual(plain(h.tabs.MessengerContacts.rows.slice(1).map((r) => r[6])), ['ডেলিভারি হয়েছে', 'বাতিল', 'অর্ডার কনফার্ম']);
  h.ctx.inboxUpdate_({ PageId: PAGE, PSID: 'A', OrderId: '' }, {});
  h.ctx.inboxUpdate_({ PageId: PAGE, PSID: 'M', OrderId: '' }, {});
  assert.equal(h.ctx.inboxLinkOrders_().linked, 0);
});
