// Inbox: answering one chosen message (quoted for the customer), reactions, and what is stored for them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8').replace(/\r\n/g, '\n');
const code = read('Code.gs'), sync = read('OrderSync.gs');
const fn = (src, name) => { const s = src.indexOf('function ' + name + '('); assert.notEqual(s, -1, name); return src.slice(s, src.indexOf('\n}\n', s) + 3); };
const PAGE = '381729145014885';

function setup(answer) {
  const rows = [['Time', 'PageId', 'PSID', 'Direction', 'Text', 'MID', 'By', 'Attachments', 'ReplyTo', 'Reactions'],
    [new Date(1000), PAGE, 'P1', 'in', 'দাম কত?', 'm_abc-1', '', '[]', '', ''],
    [new Date(1000), 'whatsapp', '88017', 'in', 'আছে?', 'wamid.HB=', '', '[]', '', '']];
  const posts = [], recorded = [];
  const sheet = { getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }), getRange: (r, c) => ({ getValue: () => rows[r - 1][c - 1], setValue: (v) => { rows[r - 1][c - 1] = v; } }) };
  const ctx = {
    WA_CHANNEL_ID_: 'whatsapp', chatOrderFromSent_: () => null, MSGR_MSG_SHEET: 'x', ensureSheet_: () => sheet, param_: (e, k) => e[k] || '', msgrPageToken_: () => 'tok',
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'v' }) },
    CacheService: { getScriptCache: () => ({ put() {} }) }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    UrlFetchApp: { fetch: (url, o) => { const body = JSON.parse(o.payload); posts.push(body); const a = (answer && answer(body)) || [200, { message_id: 'm_new', messages: [{ id: 'wamid.new' }] }]; return { getResponseCode: () => a[0], getContentText: () => JSON.stringify(a[1]) }; } },
    msgrRecordMessage_: (...a) => recorded.push(a), recordAutomationLog_() {},
  };
  vm.createContext(ctx);
  vm.runInContext(['msgrMessagesSheet_', 'msgrMid_', 'msgrFindMessageRow_', 'msgrReactions_', 'msgrSetReaction_', 'inboxGraphSend_', 'inboxReact_', 'inboxReply_'].map((n) => fn(code, n)).join('\n') +
    ['waQuoted_', 'sendWhatsAppReaction_', 'sendWhatsAppText_'].map((n) => fn(sync, n)).join('\n'), ctx);
  return { ctx, rows, posts, recorded };
}

test('Messenger reply names the answered message (top-level reply_to) and stores it', () => {
  const h = setup();
  const out = h.ctx.inboxReply_({ PageId: PAGE, PSID: 'P1', Text: '৯৯০ টাকা', ReplyTo: 'm_abc-1' }, { name: 'Hasan' });
  assert.equal(out.ok, true); assert.equal(out.quoted, true);
  assert.deepEqual(h.posts[0].reply_to, { mid: 'm_abc-1' });
  assert.equal(h.posts[0].message.reply_to, undefined);
  assert.equal(h.recorded[0][9], 'm_abc-1');
});

test('an ordinary reply carries no reply_to', () => {
  const h = setup();
  h.ctx.inboxReply_({ PageId: PAGE, PSID: 'P1', Text: 'হাই' }, {});
  assert.equal('reply_to' in h.posts[0], false);
  assert.equal(h.recorded[0][9], '');
});

test('only a refused reference is retried unquoted; a closed 24-hour window is not sent twice', () => {
  const h = setup((b) => (b.reply_to ? [400, { error: { code: 100, message: 'Invalid reply_to' } }] : null));
  const out = h.ctx.inboxReply_({ PageId: PAGE, PSID: 'P1', Text: 'x', ReplyTo: 'm_gone1' }, {});
  assert.equal(out.ok, true); assert.equal(out.quoted, false);
  assert.equal(h.posts.length, 2); assert.equal(h.recorded.length, 1); assert.equal(h.recorded[0][9], '');
  const late = setup(() => [400, { error: { code: 10, error_subcode: 2018278, message: 'outside window' } }]);
  const res = late.ctx.inboxReply_({ PageId: PAGE, PSID: 'P1', Text: 'x', ReplyTo: 'm_abc-1' }, {});
  assert.equal(res.ok, false); assert.match(res.message, /২৪ ঘণ্টা/);
  assert.equal(late.posts.length, 1); assert.equal(late.recorded.length, 0);
});

test('WhatsApp reply uses context.message_id', () => {
  const h = setup();
  assert.equal(h.ctx.inboxReply_({ PageId: 'whatsapp', PSID: '88017', Text: 'আছে', ReplyTo: 'wamid.HB=' }, {}).ok, true);
  assert.deepEqual(h.posts[0].context, { message_id: 'wamid.HB=' });
  assert.equal(h.recorded[0][9], 'wamid.HB=');
});

test('reactions: sent, stored, taken back; only for a message of this chat and a listed emoji', () => {
  const h = setup();
  assert.equal(h.ctx.inboxReact_({ PageId: PAGE, PSID: 'P1', MID: 'm_abc-1', Emoji: '❤️' }).ok, true);
  assert.deepEqual(h.posts[0], { recipient: { id: 'P1' }, sender_action: 'react', payload: { message_id: 'm_abc-1', reaction: '❤️' } });
  assert.equal(JSON.parse(h.rows[1][9]).us, '❤️');
  h.ctx.msgrSetReaction_(PAGE, 'P1', 'm_abc-1', 'them', '👍');
  h.ctx.inboxReact_({ PageId: PAGE, PSID: 'P1', MID: 'm_abc-1', Emoji: '' });
  assert.deepEqual(h.posts[1], { recipient: { id: 'P1' }, sender_action: 'unreact', payload: { message_id: 'm_abc-1' } });
  assert.deepEqual(JSON.parse(h.rows[1][9]), { us: '', them: '👍' });
  assert.equal(h.ctx.inboxReact_({ PageId: PAGE, PSID: 'other', MID: 'm_abc-1', Emoji: '👍' }).error, 'NOT_FOUND');
  assert.equal(h.ctx.inboxReact_({ PageId: PAGE, PSID: 'P1', MID: 'm_abc-1', Emoji: '💣' }).error, 'BAD_EMOJI');
  assert.equal(h.posts.length, 2);
  h.ctx.inboxReact_({ PageId: 'whatsapp', PSID: '88017', MID: 'wamid.HB=', Emoji: '🙏' });
  assert.deepEqual(h.posts[2].reaction, { message_id: 'wamid.HB=', emoji: '🙏' });
});
