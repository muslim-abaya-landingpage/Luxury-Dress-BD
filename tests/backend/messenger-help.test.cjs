// Messenger: menu buttons, answers to photos, and silence while a person answers (CustomerHelp.gs, messengerWebhook_).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8');
const source = ['Code.gs', 'CustomerHelp.gs', 'WhatsAppCatalogBot.gs', 'ProductHelp.gs'].map(read).join('\n');
const PAGE = '381729145014885';

function sheet(rows) {
  return {
    rows, getLastRow: () => rows.length, getLastColumn: () => Math.max(...rows.map((r) => r.length)),
    getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }), appendRow: (r) => rows.push(r.slice()),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValue: () => (rows[r - 1] || [])[c - 1], getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] || '')),
      setValue: (v) => { rows[r - 1][c - 1] = v; }, setValues: (vals) => vals.forEach((vr, i) => vr.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = v; })),
    }),
  };
}

function setup() {
  const contacts = sheet([['PSID']]), messages = sheet([['Time', 'PageId', 'PSID', 'Direction', 'Text', 'MID', 'By', 'Attachments']]);
  const sent = [], alerts = [], store = {};
  const ctx = vm.createContext({
    Date, JSON, Math, Number, String, Array, Object, isFinite, parseInt, parseFloat, RegExp, encodeURIComponent,
    SpreadsheetApp: { flush() {}, getActive: () => ({ getSheetByName: (n) => (n === 'MessengerContacts' ? contacts : n === 'MessengerMessages' ? messages : null) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => store[k] || null, put: (k, v) => { store[k] = v; }, remove() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
    ContentService: { createTextOutput: (t) => t }, Utilities: {},
  });
  vm.runInContext(source, ctx);
  Object.assign(ctx, {
    ensureSheet_: (n) => (n === 'MessengerMessages' ? messages : sheet([['Keywords']])),
    sendMessengerText_: (pageId, psid, text, quick) => { sent.push({ psid, text, quick }); return { ok: true }; },
    getMessengerProfile_: () => ({ name: 'Ayesha', profile_pic: '' }), getMessengerName_: () => 'Ayesha',
    waFetchCatalogProducts_: () => [], liveStockOverrides_: () => ({}), opsDeliverySettings_: () => ({ dhaka: 80, outside: 150, freeQty: 3 }),
    waAssistantCheckComplaint_: () => false, recordAutomationLog_: () => {}, sendTelegramText_: (t) => { alerts.push(t); return { ok: true }; },
    lookupOrderStatusForMessenger_: (id) => (id === 'MA-20261011-4777' ? [['11-10-2026', '', '', '', '', '', '', '1280', id, 'Shipped']] : []),
  });
  let n = 0;
  const hook = (message, extra = {}) => ctx.messengerWebhook_({ postData: { contents: JSON.stringify({ entry: [{ id: PAGE, messaging: [{ sender: { id: 'P1' }, message: { mid: 'm' + (++n), ...message }, ...extra }] }] }) } });
  return { ctx, sent, alerts, contacts, messages, hook };
}

test('a new Messenger customer gets the buttons, and each button is answered', () => {
  const h = setup();
  h.hook({ text: 'hello' });
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].quick.length, 8);
  assert.doesNotMatch(h.sent[0].text, /খুঁজে পাইনি/);
  h.sent[0].quick.forEach((q, i) => { h.hook({ text: q.title, quick_reply: { payload: q.payload } }); assert.equal(h.sent.length, i + 2, q.payload); });
  assert.equal(h.alerts.length, 1, 'only "talk to a person" alerts the owner');
  h.contacts.rows[1][11] = 'MA-20261011-4777';
  h.hook({ text: 'আমার অর্ডার কোথায়' });
  assert.match(h.sent.at(-1).text, /MA-20261011-4777[\s\S]*কুরিয়ারে/);
});

test('a Messenger photo is acknowledged once; a like sticker is not', () => {
  const h = setup();
  h.hook({ attachments: [{ type: 'image', payload: { sticker_id: 369239263222822 } }] });
  assert.equal(h.sent.length, 0);
  h.hook({ attachments: [{ type: 'image', payload: { url: 'x' } }] }); h.hook({ attachments: [{ type: 'image', payload: { url: 'y' } }] });
  assert.equal(h.sent.length, 1); assert.match(h.sent[0].text, /ছবি পেয়েছি/);
});

test('after a reply from the admin inbox the Messenger bot is quiet, except for an order ID', () => {
  const h = setup();
  h.hook({ text: 'দাম কত' });
  h.ctx.msgrRecordMessage_(PAGE, 'P1', 'out', '১২০০', 'r1', 'Rakib', '');
  const n = h.sent.length;
  h.hook({ text: 'আর কম হবে?' }); h.hook({ text: 'delivery koto din' }); h.hook({ attachments: [{ type: 'image', payload: { url: 'x' } }] });
  assert.equal(h.sent.length, n);
  h.hook({ text: 'MA-20261011-4777' });
  assert.equal(h.sent.length, n + 1);
});

test('a card button and a ready question are answered, also as a postback; a photo reports to the owner', () => {
  const h = setup();
  h.ctx.waFetchCatalogProducts_ = () => [{ id: 'A1', name: 'Butterfly Abaya', price: 1350, category: 'abaya', fabric: 'Dubai Cherry', sizes: ['52'], stock: 5 }];
  h.ctx.msgrPostMessage_ = () => ({ ok: true });
  const tap = (postback) => h.ctx.messengerWebhook_({ postData: { contents: JSON.stringify({ entry: [{ id: PAGE, messaging: [{ sender: { id: 'P2' }, timestamp: 1, postback }] }] }) } });
  tap({ title: 'বোরকার দাম কত?', payload: 'ICE_1' });
  assert.match(h.sent.at(-1).text, /^আসসালামু আলাইকুম![\s\S]*Butterfly Abaya[\s\S]*৳1350/);
  h.ctx.msgrRecordMessage_(PAGE, 'P2', 'out', 'জি আপু', 'r9', 'Rakib', '');
  const n = h.sent.length;
  tap({ title: 'দাম ও সাইজ', payload: 'prod_A1' });
  assert.equal(h.sent.length, n + 1, 'answered even while a person is in the chat');
  h.hook({ attachments: [{ type: 'image', payload: { url: 'x' } }, { type: 'sticker', payload: {} }] });
  assert.equal(h.alerts.length, 0);
  h.hook({ attachments: [{ type: 'fallback', payload: { url: 'x' } }] });
  assert.equal(h.alerts.length, 1); assert.match(h.sent.at(-1).text, /ছবি পেয়েছি/);
});

test('the size written in an order message is kept for the confirmation call', () => {
  const { ctx } = setup();
  assert.equal(ctx.custSizeNote_('নাম: রিনা\nসাইজ: ৫২'), ' · সাইজ: 52');
  assert.equal(ctx.custSizeNote_('size - XL'), ' · সাইজ: XL');
  assert.equal(ctx.custSizeNote_('মোবাইল ০১৭১১১১২২২২'), '');
});
