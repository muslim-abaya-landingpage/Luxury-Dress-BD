// WhatsApp webhook security, relay, Apps Script processing and idempotency contracts.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const relayPath = path.join(__dirname, '../../functions/api/whatsapp-webhook.js');
const gasSource = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const gasFns = (names) => names.map((name) => {
  const start = gasSource.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, 'missing ' + name);
  let depth = 0, opened = false;
  for (let i = gasSource.indexOf('{', start); i < gasSource.length; i++) {
    if (gasSource[i] === '{') { depth++; opened = true; }
    else if (gasSource[i] === '}' && opened && --depth === 0) return gasSource.slice(start, i + 1);
  }
  throw new Error('unterminated ' + name);
}).join('\n');
const relaySource = fs.readFileSync(path.join(__dirname, '../../apps-script/WhatsAppRelay.gs'), 'utf8');
const appSecret = 'test-wa-app-secret-123456';
const hmac = (raw) => 'sha256=' + crypto.createHmac('sha256', appSecret).update(raw, 'utf8').digest('hex');
const okResponse = (body) => new Response(body, { status: 200 });

async function relayModule() { return import(path.resolve(relayPath)); }

function fakeSheet(rows) {
  return {
    rows,
    getDataRange() { return { getValues: () => rows.map((r) => r.slice()) }; },
    appendRow(row) { rows.push(row.slice()); },
    getRange(r, c, nr = 1, nc = 1) {
      return {
        setValues(values) { values.forEach((line, ri) => { while (rows.length < r + ri) rows.push([]); for (let ci = 0; ci < nc; ci++) rows[r - 1 + ri][c - 1 + ci] = line[ci]; }); },
        setValue(value) { while (rows.length < r) rows.push([]); rows[r - 1][c - 1] = value; },
        getValue() { return (rows[r - 1] || [])[c - 1]; }
      };
    }
  };
}

function gasContext(options = {}) {
  const messages = fakeSheet([['Time', 'PageId', 'PSID', 'Direction', 'Text', 'MID', 'By', 'Attachments']]);
  const contacts = fakeSheet([['PSID', 'Name', 'FirstSeen', 'LastSeen', 'FromAd', 'PageId', 'Status', 'AssignedTo', 'LastMessage', 'LastDirection', 'Unread', 'OrderId', 'OrderValue', 'PurchaseSent', 'Notes', 'ProfilePic', 'SeenUpTo', 'DeliveredUpTo']]);
  const outgoing = [];
  const alerts = [];
  const props = { WHATSAPP_APP_SECRET: appSecret, WHATSAPP_PHONE_NUMBER_ID: '123456789012345', TELEGRAM_BOT_TOKEN: 'BOT' };
  const cacheStore = {}, relayMap = fakeSheet([['Time', 'Key', 'CustomerId']]);
  relayMap.getLastRow = () => relayMap.rows.length;
  relayMap.deleteRows = (from, n) => relayMap.rows.splice(from - 1, n);
  const ctx = {
    WA_CHANNEL_ID_: 'whatsapp', MSGR_STATUSES: ['নতুন'],
    MC: { PSID: 1, NAME: 2, FIRST: 3, LAST: 4, FROM_AD: 5, PAGE: 6, STATUS: 7, ASSIGNED: 8, LAST_MSG: 9, LAST_DIR: 10, UNREAD: 11, ORDER_ID: 12, ORDER_VALUE: 13, PURCHASE_SENT: 14, NOTES: 15, PROFILE: 16, SEEN: 17, DELIVERED: 18 },
    MC_HEADERS: ['PSID', 'Name', 'FirstSeen', 'LastSeen', 'FromAd', 'PageId', 'Status', 'AssignedTo', 'LastMessage', 'LastDirection', 'Unread', 'OrderId', 'OrderValue', 'PurchaseSent', 'Notes', 'ProfilePic', 'SeenUpTo', 'DeliveredUpTo'],
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || '', setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: { Charset: { UTF_8: 'UTF-8' }, computeHmacSha256Signature: (value, key) => Array.from(crypto.createHmac('sha256', key).update(value, 'utf8').digest()).map((b) => b > 127 ? b - 256 : b) },
    ContentService: { createTextOutput: (value) => ({ text: String(value), setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    param_: (event, key) => event[key],
    msgrMessagesSheet_: () => messages,
    msgrContactsSheet_: () => { if (options.contactsUnavailable) throw new Error('temporary spreadsheet outage'); return contacts; },
    msgrFindContactRow_: (rows, pageId, psid) => { for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(psid) && String(rows[i][5]) === String(pageId)) return i + 1; return -1; },
    msgrAttachments_: (items) => items || [],
    CacheService: { getScriptCache: () => ({ get: (k) => cacheStore[k] || null, put: (k, v) => { cacheStore[k] = v; } }) },
    SpreadsheetApp: { flush() {}, getActive: () => ({ getSheetByName: () => relayMap }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    buildMessengerAutoReply_: () => 'দাম ও পণ্যের তথ্য দেখুন: https://muslimabaya.com',
    messengerGreetingText_: () => 'স্বাগতম',
    sendWhatsAppText_: (to, text) => { outgoing.push({ to, text }); return options.sendFails && options.sendFails === to ? { ok: false, message: 'window closed' } : { ok: true, messageId: 'out-mid-' + outgoing.length }; },
    sendTelegramText_: (text) => { if (options.telegramDown) throw new Error('telegram down'); alerts.push(text); return { ok: true, messageId: String(500 + alerts.length) }; },
    recordAutomationLog_: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(relaySource + '\n' + gasFns(['whatsappSignatureValid_', 'hmacSha256Matches_', 'whatsappMessageLabel_', 'whatsappWebhookMessageText_', 'whatsappNotifyOwner_', 'handleWhatsAppWebhookRelay_', 'msgrHasMessageMid_', 'msgrRecordMessage_']), ctx);
  return { ctx, messages, contacts, outgoing, alerts, props, relayMap };
}

function waPayload(message, phoneNumberId = '123456789012345') {
  return JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: {
    metadata: { phone_number_id: phoneNumberId }, contacts: [{ wa_id: message.from, profile: { name: 'Ayesha' } }], messages: [message]
  } }] }] });
}

test('WhatsApp GET verification forwards channel and returns challenge only when Apps Script echoes it', async () => {
  const { handleWhatsAppWebhook } = await relayModule();
  const calls = [];
  const fetcher = async (url) => { calls.push(String(url)); return okResponse(new URL(String(url)).searchParams.get('hub.verify_token') === 'right-token' ? 'challenge-99' : 'forbidden'); };
  const good = await handleWhatsAppWebhook(new Request('https://muslimabaya.com/api/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=right-token&hub.challenge=challenge-99'), {}, undefined, { fetch: fetcher });
  assert.equal(good.status, 200);
  assert.equal(await good.text(), 'challenge-99');
  const forwarded = new URL(calls[0]);
  assert.equal(forwarded.searchParams.get('channel'), 'whatsapp');
  assert.equal(forwarded.searchParams.get('hub.challenge'), 'challenge-99');
  const bad = await handleWhatsAppWebhook(new Request('https://muslimabaya.com/api/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=challenge-99'), {}, undefined, { fetch: fetcher });
  assert.equal(bad.status, 403);
});

test('WhatsApp POST immediately acknowledges valid WABA payload and forwards exact raw body plus signature', async () => {
  const { handleWhatsAppWebhook } = await relayModule();
  const raw = '{"object": "whatsapp_business_account", "entry": [], "label":"বাংলা"}';
  const signature = 'sha256=' + 'a'.repeat(64); // Apps Script validates the actual HMAC.
  const calls = [], waits = [];
  const fetcher = async (url, init) => { calls.push({ url: String(url), init }); return okResponse('EVENT_RECEIVED'); };
  const response = await handleWhatsAppWebhook(new Request('https://muslimabaya.com/api/whatsapp-webhook', { method: 'POST', headers: { 'X-Hub-Signature-256': signature }, body: raw }), {}, { waitUntil: (promise) => waits.push(promise) }, { fetch: fetcher });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'EVENT_RECEIVED');
  await Promise.all(waits);
  assert.equal(calls.length, 1);
  const form = new URLSearchParams(calls[0].init.body);
  assert.equal(form.get('RecordType'), 'WhatsAppWebhook');
  assert.equal(form.get('Payload'), raw);
  assert.equal(form.get('Signature'), signature);
});

test('WhatsApp relay rejects missing or malformed signatures, bad JSON, oversized and wrong-object payloads', async () => {
  const { handleWhatsAppWebhook } = await relayModule();
  const noSig = await handleWhatsAppWebhook(new Request('https://x/api/whatsapp-webhook', { method: 'POST', body: '{"object":"whatsapp_business_account"}' }), {}, undefined, { fetch: async () => okResponse('') });
  assert.equal(noSig.status, 403);
  const badJson = await handleWhatsAppWebhook(new Request('https://x/api/whatsapp-webhook', { method: 'POST', headers: { 'X-Hub-Signature-256': 'sha256=' + 'f'.repeat(64) }, body: '{' }), {}, undefined, { fetch: async () => okResponse('') });
  assert.equal(badJson.status, 400);
  const wrong = await handleWhatsAppWebhook(new Request('https://x/api/whatsapp-webhook', { method: 'POST', headers: { 'X-Hub-Signature-256': 'sha256=' + 'f'.repeat(64) }, body: '{"object":"page"}' }), {}, undefined, { fetch: async () => { throw Error('must not forward'); } });
  assert.equal(await wrong.text(), 'ignored');
  const large = await handleWhatsAppWebhook(new Request('https://x/api/whatsapp-webhook', { method: 'POST', headers: { 'X-Hub-Signature-256': 'sha256=' + 'f'.repeat(64) }, body: ' '.repeat(1024 * 1024 + 1) }), {}, undefined, { fetch: async () => okResponse('') });
  assert.equal(large.status, 413);
});

test('relay retries Apps Script delivery when it does not return EVENT_RECEIVED', async () => {
  const { handleWhatsAppWebhook } = await relayModule();
  const calls = [], waits = [];
  const fetcher = async (_url, _init) => { calls.push(1); return okResponse(calls.length === 1 ? 'transient error' : 'EVENT_RECEIVED'); };
  const response = await handleWhatsAppWebhook(new Request('https://x/api/whatsapp-webhook', { method: 'POST', headers: { 'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64) }, body: '{"object":"whatsapp_business_account"}' }), {}, { waitUntil: (p) => waits.push(p) }, { fetch: fetcher });
  assert.equal(response.status, 200);
  await Promise.all(waits);
  assert.equal(calls.length, 2);
});

test('Apps Script HMAC validation accepts the correct secret and rejects forged signatures', () => {
  const { ctx } = gasContext();
  const raw = '{"message":"বাংলা"}';
  assert.equal(ctx.whatsappSignatureValid_(raw, hmac(raw)), true);
  assert.equal(ctx.whatsappSignatureValid_(raw, 'sha256=' + '0'.repeat(64)), false);
  assert.equal(ctx.whatsappSignatureValid_(raw, ''), false);
});

test('Apps Script stores signed inbound WhatsApp text once, replies once, and routes the contact into the inbox', () => {
  const { ctx, messages, contacts, outgoing } = gasContext();
  const raw = waPayload({ from: '8801712345678', id: 'wamid.abc', timestamp: '1', type: 'text', text: { body: 'দাম কত?' } });
  const event = { RecordType: 'WhatsAppWebhook', Payload: raw, Signature: hmac(raw) };
  assert.equal(ctx.handleWhatsAppWebhookRelay_(event).text, 'EVENT_RECEIVED');
  assert.equal(ctx.handleWhatsAppWebhookRelay_(event).text, 'EVENT_RECEIVED');
  assert.equal(messages.rows.length, 3, 'one inbound message and one sent reply are stored');
  assert.equal(messages.rows[1][1], 'whatsapp');
  assert.equal(messages.rows[1][5], 'wamid.abc');
  assert.equal(contacts.rows[1][1], 'Ayesha');
  assert.equal(contacts.rows[1][5], 'whatsapp');
  assert.equal(outgoing.length, 1, 'duplicate webhook does not send a second auto-reply');
});

test('every recorded event waits for the lock and is saved before the next one looks for the contact', () => {
  const { ctx, messages, contacts } = gasContext();
  const steps = []; let busy = false;
  ctx.LockService = { getScriptLock: () => ({ waitLock() { steps.push('lock'); if (busy) throw new Error('busy'); }, releaseLock() { steps.push('release'); } }) };
  ctx.SpreadsheetApp = { flush: () => steps.push('flush') };
  ctx.msgrRecordMessage_('whatsapp', '880170', 'in', '', '', '', 'yes');       // ad click: no message id
  ctx.msgrRecordMessage_('whatsapp', '880170', 'in', 'দাম কত?', 'm-1', '', '');
  assert.deepEqual(steps, ['lock', 'flush', 'release', 'lock', 'flush', 'release']);
  assert.equal(contacts.rows.length, 2, 'one contact row for one customer');
  busy = true; steps.length = 0;
  assert.throws(() => ctx.msgrRecordMessage_('whatsapp', '880170', 'in', 'x', 'm-2', '', ''), /busy/, 'the webhook is retried');
  const before = messages.rows.length;
  ctx.msgrRecordMessage_('whatsapp', '880170', 'out', 'reply', '', 'Bot', '');
  assert.equal(messages.rows.length, before + 1, 'an event nothing retries is not lost');
  assert.equal(steps.includes('release'), false, 'a lock that was not taken is not released');
});

test('Apps Script ignores a forged signature and a phone number from a different WABA sender', () => {
  const { ctx, messages, outgoing } = gasContext();
  const raw = waPayload({ from: '8801712345678', id: 'wamid.wrong-phone', type: 'text', text: { body: 'Hi' } }, '999999999999999');
  const forged = ctx.handleWhatsAppWebhookRelay_({ Payload: raw, Signature: 'sha256=' + '0'.repeat(64) });
  assert.equal(forged.text, 'forbidden');
  const goodSignature = ctx.handleWhatsAppWebhookRelay_({ Payload: raw, Signature: hmac(raw) });
  assert.equal(goodSignature.text, 'EVENT_RECEIVED');
  assert.equal(messages.rows.length, 1);
  assert.equal(outgoing.length, 0);
});

test('Apps Script signals transient webhook processing failure so the relay retries', () => {
  const { ctx } = gasContext({ contactsUnavailable: true });
  const raw = waPayload({ from: '8801712345678', id: 'wamid.retry-me', type: 'text', text: { body: 'দাম?' } });
  const result = ctx.handleWhatsAppWebhookRelay_({ Payload: raw, Signature: hmac(raw) });
  assert.equal(result.text, 'TEMPORARY_ERROR');
});

test('WhatsApp webhook message IDs are durably deduplicated and phone-only order lookup is refused', () => {
  const { ctx, messages } = gasContext();
  const one = ctx.msgrRecordMessage_('whatsapp', '8801712345678', 'in', 'Hello', 'wamid.once', '', '', [], 'Ayesha');
  const two = ctx.msgrRecordMessage_('whatsapp', '8801712345678', 'in', 'Hello', 'wamid.once', '', '', [], 'Ayesha');
  assert.equal(one, true);
  assert.equal(two, false);
  assert.equal(messages.rows.length, 2);
  const privacyCtx = { normalizeMsgrText_: (text) => String(text).toLowerCase().trim(), lookupOrderStatusForMessenger_: () => { throw new Error('phone lookup must not happen'); } };
  vm.createContext(privacyCtx);
  vm.runInContext(gasFns(['buildMessengerAutoReplyWithMatch_', 'buildMessengerAutoReply_']), privacyCtx);
  const reply = privacyCtx.buildMessengerAutoReply_('01712345678');
  assert.match(reply, /নিরাপদ রাখতে/);
  assert.doesNotMatch(reply, /অর্ডার আইডি:|স্ট্যাটাস:/);
});

test('each new customer message alerts the owner on Telegram once, and a Telegram failure never blocks the reply', () => {
  const send = (h, message) => { const raw = waPayload(message); return h.ctx.handleWhatsAppWebhookRelay_({ Payload: raw, Signature: hmac(raw) }).text; };
  const h = gasContext();
  const msg = { from: '8801700000000', id: 'wamid.alert1', type: 'text', text: { body: 'দাম কত?' }, referral: { source_id: '1' } };
  send(h, msg); send(h, msg);
  assert.equal(h.alerts.length, 1);
  assert.match(h.alerts[0], /বিজ্ঞাপন থেকে[\s\S]*Ayesha · \+8801700000000[\s\S]*দাম কত\?[\s\S]*admin-inbox/);
  send(h, { from: '8801700000000', id: 'wamid.alert2', type: 'image', image: { id: '9' } });
  assert.match(h.alerts[1], /ছবি/);
  const down = gasContext({ telegramDown: true });
  assert.equal(send(down, msg), 'EVENT_RECEIVED');
  assert.equal(down.outgoing.length, 1);
});

const deliver = (h, message) => { const raw = waPayload(message); return h.ctx.handleWhatsAppWebhookRelay_({ Payload: raw, Signature: hmac(raw) }).text; };
const STAFF = '8801971642683', CUSTOMER = '8801700000000';
const say = (from, id, body, quoted) => ({ from, id, type: 'text', text: { body }, ...(quoted ? { context: { id: quoted } } : {}) });

test('the staff phone gets a copy of each customer message and its Reply goes to that customer only', () => {
  const h = gasContext();
  deliver(h, say(CUSTOMER, 'c1', 'দাম কত?'));
  assert.equal(h.outgoing.some((o) => o.to === STAFF), false, 'no copy before the staff phone opened its 24 hours');
  assert.match(h.alerts[0], /কপি এখন বন্ধ: 01971642683, 01551642683/);
  deliver(h, say(STAFF, 's1', 'hi'));
  assert.equal(h.outgoing.at(-1).to, STAFF);
  assert.match(h.outgoing.at(-1).text, /২৪ ঘণ্টা/);
  assert.equal(h.contacts.rows.length, 2, 'the staff phone is not stored as a customer');
  assert.equal(h.alerts.length, 1, 'and is not alerted as one');
  deliver(h, say('8801800000000', 'c2', 'অন্য গ্রাহক'));
  deliver(h, say(CUSTOMER, 'c3', 'সাইজ আছে?'));
  assert.match(h.alerts.at(-1), /কপি এখন বন্ধ: 01551642683।/, 'only the phone that is still closed');
  const copyAt = h.outgoing.findIndex((o) => o.to === STAFF && /সাইজ আছে/.test(o.text));
  assert.match(h.outgoing[copyAt].text, /\+8801700000000/);
  const before = h.outgoing.length;
  deliver(h, say(STAFF, 's2', 'জি, আছে', 'out-mid-' + (copyAt + 1)));
  deliver(h, say(STAFF, 's2', 'জি, আছে', 'out-mid-' + (copyAt + 1)));
  const sent = h.outgoing.slice(before);
  assert.deepEqual(JSON.parse(JSON.stringify(sent.map((o) => o.to))), [CUSTOMER, STAFF], 'sent once, then confirmed');
  assert.equal(sent[0].text, 'জি, আছে');
  assert.deepEqual([h.messages.rows.at(-1)[2], h.messages.rows.at(-1)[3], h.messages.rows.at(-1)[6]], [CUSTOMER, 'out', 'WhatsApp 01971642683']);
  // a further Reply to the staff phone's own answer goes to the same customer
  deliver(h, say(STAFF, 's3', 'আরও একটা কথা', 's2'));
  assert.equal(h.outgoing.at(-2).to, CUSTOMER);
});

test('both staff phones get the copy, either can answer, and owner commands still work', () => {
  const h = gasContext(), OWNER = '8801551642683';
  deliver(h, say(STAFF, 'a1', 'hi')); deliver(h, say(OWNER, 'b1', 'hi'));
  let from = h.outgoing.length;
  deliver(h, say(CUSTOMER, 'c1', 'সাইজ আছে?'));
  const at = h.outgoing.findIndex((o, i) => i >= from && o.to === OWNER);
  assert.equal(h.outgoing.slice(from).filter((o) => o.to === STAFF).length, 1);
  assert.ok(at > 0); assert.doesNotMatch(h.alerts.at(-1), /কপি এখন বন্ধ/);
  from = h.outgoing.length;
  deliver(h, say(OWNER, 'b2', 'জি', 'out-mid-' + (at + 1)));
  assert.deepEqual(h.outgoing.slice(from).map((o) => o.to), [CUSTOMER, OWNER]);
  assert.equal(h.messages.rows.at(-1)[6], 'WhatsApp 01551642683');
  const seen = [];
  h.ctx.courierApprovalHandleInboundIfOwner_ = (f, t) => { seen.push(t); return /^APPROVE/.test(t) ? 'অনুমোদিত' : ''; };
  h.ctx.waAssistantHandleInboundIfOwner_ = (f, t) => (/^NOTE /.test(t) ? 'নোট হলো' : '');
  deliver(h, say(OWNER, 'b3', 'APPROVE MA-1', 'some-order-alert')); assert.equal(h.outgoing.at(-1).text, 'অনুমোদিত');
  deliver(h, say(OWNER, 'b4', 'NOTE কল দিতে হবে')); assert.equal(h.outgoing.at(-1).text, 'নোট হলো');
  deliver(h, say(OWNER, 'b5', 'APPROVE দিলাম', 'out-mid-' + (at + 1)));
  assert.equal(seen.includes('APPROVE দিলাম'), false, 'a Reply to a customer copy is always the customer\'s');
  assert.equal(h.contacts.rows.length, 2);
});

test('staff messages that cannot be matched, are not text, or fail are never silently lost', () => {
  const h = gasContext({ sendFails: CUSTOMER });
  deliver(h, say(STAFF, 's1', 'উত্তর', 'unknown-id'));
  assert.deepEqual(h.outgoing.map((o) => o.to), [STAFF]);
  assert.match(h.outgoing[0].text, /যায়নি/);
  h.ctx.waRelayRemember_('wa:copy1', CUSTOMER);
  deliver(h, { from: STAFF, id: 's2', type: 'image', image: { id: '1' }, context: { id: 'copy1' } });
  assert.match(h.outgoing.at(-1).text, /শুধু লেখা/);
  deliver(h, say(STAFF, 's3', 'উত্তর', 'copy1'));
  assert.match(h.outgoing.at(-1).text, /❌[\s\S]*window closed/);
  assert.equal(h.messages.rows.length, 1, 'an answer that did not go is not stored as sent');
  h.props['WA_STAFF_LAST_IN_' + STAFF] = String(Date.now() - 25 * 3600000);
  assert.equal(h.ctx.waStaffWindowOpen_(STAFF), false);
});

test('a signed Telegram Reply is sent once to the right customer; forged, old and unknown ones are refused', () => {
  const h = gasContext();
  deliver(h, say(CUSTOMER, 'c1', 'দাম কত?'));
  const post = (p, key = 'BOT') => {
    const raw = JSON.stringify({ at: Date.now(), ...p });
    return JSON.parse(h.ctx.handleWaTelegramReply_({ Payload: raw, Signature: 'sha256=' + crypto.createHmac('sha256', key).update('wa-tg-reply|' + raw).digest('hex') }).text);
  };
  const n = h.outgoing.length;
  assert.equal(post({ replyTo: 501, messageId: 900, text: 'x' }, 'wrong').error, 'FORBIDDEN');
  assert.equal(post({ replyTo: 501, messageId: 900, text: 'x', at: Date.now() - 3600000 }).error, 'EXPIRED');
  assert.equal(post({ replyTo: 77, messageId: 900, text: 'x' }).error, 'NOT_FOUND');
  assert.equal(h.outgoing.length, n);
  assert.deepEqual(post({ replyTo: 501, messageId: 900, text: '১২০০ টাকা' }), { ok: true, to: '+' + CUSTOMER });
  assert.equal(post({ replyTo: 501, messageId: 900, text: '১২০০ টাকা' }).error, 'DUPLICATE');
  assert.equal(h.outgoing.length, n + 1);
  assert.equal(h.outgoing.at(-1).to, CUSTOMER);
  assert.equal(h.messages.rows.at(-1)[6], 'Telegram');
  assert.equal(post({ replyTo: 900, messageId: 901, text: 'আরও' }).ok, true, 'a Reply to the own answer');
});

test('a bot answer leaves the chat waiting; a person\'s answer clears it', () => {
  const h = gasContext();
  deliver(h, say(CUSTOMER, 'c1', 'দাম কত?'));
  assert.equal(h.messages.rows.at(-1)[6], 'Bot');
  assert.equal(h.contacts.rows[1][10], 1);
  h.ctx.waRelaySend_(CUSTOMER, '১২০০', 'Telegram');
  assert.equal(h.contacts.rows[1][10], 0);
});

test('no bot answer on WhatsApp names the other number', () => {
  const h = gasContext();
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(gasFns(['messengerGreetingText_', 'normalizeMsgrText_', 'buildMessengerAutoReplyWithMatch_']) + '\nfunction lookupOrderStatusForMessenger_() { return []; }', ctx);
  const texts = ['hi', 'কিছু একটা', 'রিটার্ন', 'MA-12345'].map((q) => ctx.buildMessengerAutoReplyWithMatch_(q).text);
  texts.forEach((t) => { assert.match(t, /01971642683/); assert.doesNotMatch(h.ctx.waOwnChannelText_(t), /01971642683|WhatsApp/); });
  assert.match(h.ctx.waOwnChannelText_(texts[2]), /জানতে এখানেই লিখুন/);
});

test('the reply map keeps only recent rows', () => {
  const h = gasContext();
  for (let i = 0; i < 1900; i++) h.ctx.waRelayRemember_('tg:' + i, CUSTOMER);
  assert.ok(h.relayMap.rows.length <= 1801);
  assert.equal(h.relayMap.rows[0][1], 'Key');
  assert.equal(h.ctx.waRelayFind_('tg:1899'), CUSTOMER);
});

test('webhook setup uses the saved credentials, subscribes only messages, and never shows a secret', () => {
  const setup = fs.readFileSync(path.join(__dirname, '../../apps-script/SetupStatus.gs'), 'utf8');
  const run = (hookReply) => {
    const props = { WHATSAPP_ACCESS_TOKEN: 'tok-secret', WHATSAPP_APP_SECRET: 'app-secret', WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'verify-secret', WHATSAPP_PHONE_NUMBER_ID: '11111', WHATSAPP_BUSINESS_ACCOUNT_ID: '22222' };
    const calls = [];
    const c = { PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
      UrlFetchApp: { fetch: (url, o) => { calls.push({ url, o });
        const body = /debug_token/.test(url) ? { data: { app_id: '33333' } } : /33333\/subscriptions/.test(url) ? hookReply : /subscribed_apps/.test(url) ? { success: true } : { id: '11111', display_phone_number: '+880 1' };
        return { getResponseCode: () => body.error ? 400 : 200, getContentText: () => JSON.stringify(body) }; } } };
    vm.createContext(c); vm.runInContext(setup, c);
    let out; try { out = c.whatsappWebhookSetup_(); } catch (err) { out = 'ERR ' + err.message; }
    return { out, calls };
  };
  const good = run({ success: true });
  const hook = good.calls.find((x) => /subscriptions$/.test(x.url)).o;
  assert.equal(hook.payload.fields, 'messages');
  assert.equal(hook.payload.callback_url, 'https://muslimabaya.com/api/whatsapp-webhook');
  assert.equal(good.calls.some((x) => /\/messages/.test(x.url)), false);
  const bad = run({ error: { message: 'bad app-secret verify-secret tok-secret' } });
  assert.match(bad.out, /^ERR /);
  assert.equal(bad.calls.some((x) => /subscribed_apps/.test(x.url)), false);
  for (const text of [good.out, bad.out]) assert.doesNotMatch(text, /tok-secret|app-secret|verify-secret/);
});
