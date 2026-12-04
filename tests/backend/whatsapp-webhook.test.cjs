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
  const props = { WHATSAPP_APP_SECRET: appSecret, WHATSAPP_PHONE_NUMBER_ID: '123456789012345' };
  const ctx = {
    WA_CHANNEL_ID_: 'whatsapp', MSGR_STATUSES: ['নতুন'],
    MC: { PSID: 1, NAME: 2, FIRST: 3, LAST: 4, FROM_AD: 5, PAGE: 6, STATUS: 7, ASSIGNED: 8, LAST_MSG: 9, LAST_DIR: 10, UNREAD: 11, ORDER_ID: 12, ORDER_VALUE: 13, PURCHASE_SENT: 14, NOTES: 15, PROFILE: 16, SEEN: 17, DELIVERED: 18 },
    MC_HEADERS: ['PSID', 'Name', 'FirstSeen', 'LastSeen', 'FromAd', 'PageId', 'Status', 'AssignedTo', 'LastMessage', 'LastDirection', 'Unread', 'OrderId', 'OrderValue', 'PurchaseSent', 'Notes', 'ProfilePic', 'SeenUpTo', 'DeliveredUpTo'],
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || '' }) },
    Utilities: { Charset: { UTF_8: 'UTF-8' }, computeHmacSha256Signature: (value, key) => Array.from(crypto.createHmac('sha256', key).update(value, 'utf8').digest()).map((b) => b > 127 ? b - 256 : b) },
    ContentService: { createTextOutput: (value) => ({ text: String(value) }) },
    param_: (event, key) => event[key],
    msgrMessagesSheet_: () => messages,
    msgrContactsSheet_: () => { if (options.contactsUnavailable) throw new Error('temporary spreadsheet outage'); return contacts; },
    msgrFindContactRow_: (rows, pageId, psid) => { for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(psid) && String(rows[i][5]) === String(pageId)) return i + 1; return -1; },
    msgrAttachments_: (items) => items || [],
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    buildMessengerAutoReply_: () => 'দাম ও পণ্যের তথ্য দেখুন: https://muslimabaya.com',
    messengerGreetingText_: () => 'স্বাগতম',
    sendWhatsAppText_: (to, text) => { outgoing.push({ to, text }); return { ok: true, messageId: 'out-mid-1' }; },
    recordAutomationLog_: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(gasFns(['whatsappSignatureValid_', 'whatsappWebhookMessageText_', 'handleWhatsAppWebhookRelay_', 'msgrHasMessageMid_', 'msgrRecordMessage_']), ctx);
  return { ctx, messages, contacts, outgoing };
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
