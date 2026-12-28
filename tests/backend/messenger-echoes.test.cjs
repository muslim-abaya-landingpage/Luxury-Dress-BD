// Messenger inbox: replies the Page sends from Meta Business Suite / the Messenger app (echo events) are
// shown in the admin inbox, without doubling replies the admin inbox or the site's bot already recorded.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const start = source.indexOf('function messengerWebhook_(');
const end = source.indexOf('\n}\n', source.indexOf('function inboxProfile_(')) + 3;
const pick = (name) => { const m = source.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}', 'm')); assert.ok(m, name); return m[0]; };
const code = source.slice(start, source.indexOf('\n}\n', start) + 3) + '\n' +
  source.slice(source.indexOf('var MSGR_PAGE_ID ='), end) + '\n' + pick('formatCell_');

function fakeSheet(rows) {
  return {
    rows,
    getDataRange() { return { getValues: () => rows.map((r) => r.slice()) }; },
    getLastRow() { return rows.length; },
    getLastColumn() { return Math.max(...rows.map((r) => r.length)); },
    getRange(r, c, nr = 1, nc = 1) {
      return {
        getValues: () => rows.slice(r - 1, r - 1 + nr).map((row) => { const out = []; for (let i = 0; i < nc; i++) out.push(row[c - 1 + i] === undefined ? '' : row[c - 1 + i]); return out; }),
        getValue: () => (rows[r - 1] || [])[c - 1],
        setValue: (v) => { while (rows.length < r) rows.push([]); rows[r - 1][c - 1] = v; },
        setValues: (vals) => { vals.forEach((vr, i) => { while (rows.length < r + i) rows.push([]); vr.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = v; }); }); },
      };
    },
    appendRow(r) { rows.push(r.slice()); },
  };
}

function setup() {
  const contacts = fakeSheet([['PSID'], ['P1', '', new Date(0), new Date(1000), '', '381729145014885', 'নতুন']]);
  const messages = fakeSheet([['Time', 'PageId', 'PSID', 'Direction', 'Text', 'MID', 'By', 'Attachments']]);
  const ctx = {
    Date, JSON, Math, Number, String, Array, Object, isFinite, parseInt,
    SpreadsheetApp: { getActive: () => ({ getSheetByName: (n) => (n === 'MessengerContacts' ? contacts : messages), insertSheet: () => { throw Error('no'); } }) },
    ensureSheet_: () => messages,
    CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k.indexOf('MSGR_PAGE_TOKEN') === 0 ? 'tok' : '') }) },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 400, getContentText: () => JSON.stringify({ error: { code: 100, error_subcode: 2018218, message: 'No profile available for this user.' } }) }) },
    ContentService: { createTextOutput: (t) => t },
    Utilities: { formatDate: (d) => d.toISOString() },
    buildMessengerAutoReply_: () => '', messengerGreetingText_: () => '', sendMessengerText_: () => ({ ok: true }),
    getAdminsSheet_: () => fakeSheet([[]]),
  };
  vm.runInNewContext(code + '\nthis.messengerWebhook_ = messengerWebhook_; this.msgrContactFromRow_ = msgrContactFromRow_; this.getMessengerProfile_ = getMessengerProfile_;', ctx);
  return { ctx, contacts, messages };
}
const hook = (ctx, ev) => ctx.messengerWebhook_({ postData: { contents: JSON.stringify({ entry: [{ id: '381729145014885', messaging: [Object.assign({ sender: { id: 'P1' } }, ev)] }] }) } });


const PAGE = '381729145014885';
const echo = (ctx, message) => hook(ctx, { sender: { id: PAGE }, recipient: { id: 'P1' }, message: Object.assign({ is_echo: true }, message) });

test('a reply typed in Meta Business Suite is saved as an outgoing message for that customer', () => {
  const { ctx, contacts, messages } = setup();
  echo(ctx, { mid: 'm.mbs1', text: 'ফুল নাম ঠিকানা দিন' });
  assert.equal(messages.rows.length, 2);
  const row = messages.rows[1];
  assert.equal(row[2], 'P1');
  assert.equal(row[3], 'out');
  assert.equal(row[4], 'ফুল নাম ঠিকানা দিন');
  assert.equal(row[5], 'm.mbs1');
  assert.equal(row[6], 'Facebook inbox');
  const c = ctx.msgrContactFromRow_(contacts.rows[1]);
  assert.equal(c.unread, 0);
});

test('the same echo delivered twice is saved once', () => {
  const { ctx, messages } = setup();
  echo(ctx, { mid: 'm.dup', text: 'hi' });
  echo(ctx, { mid: 'm.dup', text: 'hi' });
  assert.equal(messages.rows.length, 2);
});

test('echoes of messages sent from the admin inbox are skipped; bot replies are labelled Bot', () => {
  const { ctx, messages } = setup();
  echo(ctx, { mid: 'm.admin', text: 'from admin', metadata: 'ma_admin' });
  assert.equal(messages.rows.length, 1);
  echo(ctx, { mid: 'm.bot', text: 'auto reply', metadata: 'ma_bot' });
  assert.equal(messages.rows.length, 2);
  assert.equal(messages.rows[1][6], 'Bot');
});

test('a photo sent from Meta Business Suite keeps its attachment', () => {
  const { ctx, messages } = setup();
  echo(ctx, { mid: 'm.img', attachments: [{ type: 'image', payload: { url: 'https://scontent.example/p.jpg' } }] });
  assert.equal(messages.rows.length, 2);
  assert.equal(messages.rows[1][3], 'out');
  assert.match(messages.rows[1][7], /p\.jpg/);
});

test('our own sends are tagged so their echoes are recognised', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
  assert.equal((src.match(/metadata: 'ma_admin'/g) || []).length, 3, 'admin text, product card and photo');
  const cards = fs.readFileSync(path.join(__dirname, '../../apps-script/ProductHelp.gs'), 'utf8');
  assert.equal((src.match(/metadata: 'ma_bot'/g) || []).length, 1, 'bot text');
  assert.equal((cards.match(/metadata: 'ma_bot'/g) || []).length, 1, 'bot product cards');
  assert.match(src, /'message_reads', 'message_deliveries', 'message_echoes'/);
});

test('a customer\'s reply keeps which message it answers, and a reaction lands on that message', () => {
  const { ctx, messages } = setup();
  echo(ctx, { mid: 'm.price', text: '৯৯০ টাকা' });
  hook(ctx, { message: { mid: 'm.ans', text: 'নিব', reply_to: { mid: 'm.price' } } });
  assert.equal(messages.rows[2][8], 'm.price');
  hook(ctx, { reaction: { mid: 'm.price', emoji: '👍', action: 'react' } });
  assert.equal(messages.rows.length, 3);
  assert.equal(JSON.parse(messages.rows[1][9]).them, '👍');
  hook(ctx, { reaction: { mid: 'm.price', action: 'unreact' } });
  assert.equal(messages.rows[1][9], '');
});
