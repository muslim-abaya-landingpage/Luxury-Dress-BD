/* InboxSync.gs: chats read or answered in the Messenger app / Business Suite stop showing as unread in the admin inbox. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
const code = read('apps-script/Code.gs');
const fn = (n) => { const m = code.match(new RegExp('function ' + n + '\\([\\s\\S]*?\\n\\}')); assert.ok(m, n); return m[0]; };
const vars = code.match(/var MSGR_STATUSES =[^\n]+/)[0] + '\n' + code.match(/var MSGR_SPAM_STATUS =[^\n]+/)[0] + '\n' + code.match(/var MC = \{[\s\S]*?\};/)[0] + '\n' + code.match(/var MSGR_PAGES = \{[\s\S]*?\};/)[0] + "\nvar MSGR_PAGE_ID = '964928770039259'; var WA_CHANNEL_ID_ = 'whatsapp';";
const PAGE = '1343804848819482';
const NOW = Date.parse('2026-12-30T07:00:00Z');
const min = (n) => new Date(NOW - n * 60000);
const iso = (d) => d.toISOString().replace('.000Z', '+0000');

function sheet(rows) {
  return { rows, appendRow: (r) => rows.push(r.slice()), getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }),
    getRange: (r, c) => ({ setValue: (v) => { rows[r - 1][c - 1] = v; }, setValues: (v) => v[0].forEach((x, i) => { rows[r - 1][c - 1 + i] = x; }) }) };
}
function contact(psid, dir, unread, at, status = 'নতুন', page = PAGE) {
  const r = Array(22).fill(''); r[0] = psid; r[3] = at; r[5] = page; r[6] = status; r[8] = 'Ok'; r[9] = dir; r[10] = unread; r[18] = at; return r;
}
const msg = (psid, dir, text, mid, by, at) => [at, PAGE, psid, dir, text, mid, by || '', '[]', '', ''];
const fb = (id, text, at, from = PAGE, extra = {}) => ({ id, message: text, created_time: iso(at), from: { id: from }, ...extra });

function run(contacts, messages, conv, o = {}) {
  const C = sheet([['PSID'], ...contacts]), M = sheet([['Time'], ...messages]);
  const asked = []; const cache = new Map();
  class D extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } }
  const ctx = {
    Date: D, CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) || null, put: (k, v) => cache.set(k, v) }) },
    msgrContactsSheet_: () => C, msgrMessagesSheet_: () => M, msgrPageToken_: () => 'tok',
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) }, SpreadsheetApp: { flush() {} },
    UrlFetchApp: { fetchAll: (reqs) => reqs.map((q) => {
      asked.push(q); assert.ok(!q.method, 'only reads');
      if (o.during) o.during(C);
      const c = conv[new URL(q.url).searchParams.get('user_id')];
      return { getResponseCode: () => (c && c.error ? 400 : 200), getContentText: () => JSON.stringify(c && c.error ? c : { data: c ? [c] : [] }) };
    }) },
  };
  vm.createContext(ctx);
  vm.runInContext(vars + '\n' + ['msgrCellMs_', 'msgrRowPageId_', 'msgrFindContactRow_', 'msgrAttachments_'].map(fn).join('\n') + '\n' + read('apps-script/InboxSync.gs'), ctx);
  // The sandbox has its own Date class: sheet dates are created there.
  return { sync: () => ctx.inboxSyncFacebook_(), C, M, asked };
}
const conv = (unread, ...messages) => ({ unread_count: unread, messages: { data: messages.reverse() } });
const row = (r) => ({ dir: r[9], unread: r[10], last: r[8] });

test('the customer wrote last and the chat was read in Messenger: no longer unread, nothing else changes', () => {
  const s = run([contact('1', 'in', 4, min(60))], [msg('1', 'in', 'Ok', 'm1', '', min(60))], { 1: conv(0, fb('m1', 'Ok', min(60), '1')) });
  assert.equal(s.sync().changed, 1);
  assert.deepEqual(row(s.C.rows[1]), { dir: 'in', unread: 0, last: 'Ok' });
  assert.equal(s.M.rows.length, 2);
});
test('still unread on Facebook stays unread here', () => {
  const s = run([contact('1', 'in', 2, min(60))], [], { 1: conv(2, fb('m1', 'দাম?', min(60), '1')) });
  assert.equal(s.sync().changed, 0);
  assert.equal(s.C.rows[1][10], 2);
});
test('a reply whose webhook was lost is added at its own time and the chat is answered', () => {
  const s = run([contact('1', 'in', 2, min(60))], [msg('1', 'in', 'দাম?', 'm1', '', min(60))], { 1: conv(0, fb('m1', 'দাম?', min(60), '1'), fb('m2', '৯৯০ টাকা', min(30))) });
  const r = s.sync();
  assert.equal(r.added, 1);
  assert.deepEqual(row(s.C.rows[1]), { dir: 'out', unread: 0, last: '৯৯০ টাকা' });
  assert.equal(s.M.rows[2][6], 'Facebook inbox');
  assert.equal(new Date(s.M.rows[2][0]).getTime(), min(30).getTime());
});
test('a reply already saved without its id is not doubled', () => {
  const s = run([contact('1', 'in', 1, min(20))], [msg('1', 'out', '৯৯০ টাকা', '', 'Hasan', min(30))], { 1: conv(0, fb('m2', '৯৯০ টাকা', min(29)), fb('m3', 'Ok', min(20), '1')) });
  assert.equal(s.sync().added, 0);
  assert.equal(s.M.rows.length, 2);
  assert.equal(s.C.rows[1][10], 0);
});
test('only the bot answered: the chat keeps waiting for a person', () => {
  const s = run([contact('1', 'out', 1, min(30))], [msg('1', 'out', 'স্বাগতম', 'b1', 'Bot', min(30))], { 1: conv(0, fb('m1', 'hi', min(31), '1'), fb('b1', 'স্বাগতম', min(30))) });
  assert.equal(s.sync().changed, 0);
  assert.equal(s.C.rows[1][10], 1);
});
test('a message that arrives while Facebook is being asked is never marked read', () => {
  const s = run([contact('1', 'in', 1, min(60))], [], { 1: conv(0, fb('m1', 'x', min(60), '1')) }, { during: (C) => { C.rows[1][3] = new Date(NOW + 1000); C.rows[1][10] = 2; } });
  assert.equal(s.sync().changed, 0);
  assert.equal(s.C.rows[1][10], 2);
});
test('no unread_count from Facebook, an error, spam and WhatsApp change nothing', () => {
  const s = run([contact('1', 'in', 1, min(60)), contact('2', 'in', 1, min(60)), contact('3', 'in', 1, min(60), 'স্প্যাম'), contact('4', 'in', 1, min(60), 'নতুন', 'whatsapp')], [],
    { 1: { messages: { data: [fb('m1', 'x', min(60), '1')] } }, 2: { error: { message: 'nope' } } });
  const r = s.sync();
  assert.equal(r.changed, 0);
  assert.equal(r.problem, 'nope');
  assert.equal(s.asked.length, 2);
});
test('asked at most once per 50 seconds', () => {
  const s = run([contact('1', 'in', 1, min(60))], [], {});
  s.sync();
  assert.equal(s.sync().skipped, true);
  assert.equal(s.asked.length, 1);
});
test('the page asks for it and staff with the inbox role may use it', () => {
  assert.match(code, /'InboxSync'\] \}/);
  assert.match(code, /type === 'InboxSync'\) return inboxSyncFacebook_\(\)/);
  assert.match(read('admin-inbox.html'), /inboxCall\('InboxSync'/);
});
