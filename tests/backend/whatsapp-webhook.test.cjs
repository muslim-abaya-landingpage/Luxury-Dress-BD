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
const helpSource = fs.readFileSync(path.join(__dirname, '../../apps-script/CustomerHelp.gs'), 'utf8');
const botSource = fs.readFileSync(path.join(__dirname, '../../apps-script/WhatsAppCatalogBot.gs'), 'utf8');
const alwaysSource = fs.readFileSync(path.join(__dirname, '../../apps-script/WhatsAppAlways.gs'), 'utf8');
const confirmSource = ['WhatsAppConfirm.gs', 'OrderMessage.gs', 'WhatsAppShipped.gs'].map((f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8')).join('\n');
const alertSource = ['OrderSync.gs', 'WhatsAppAssistant.gs'].map((f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8')).join('\n');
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
  const outgoing = [], orders = [], http = [];
  const alerts = [];
  const props = { WHATSAPP_APP_SECRET: appSecret, WHATSAPP_PHONE_NUMBER_ID: '123456789012345', TELEGRAM_BOT_TOKEN: 'BOT', TELEGRAM_CHAT_ID: '42', WHATSAPP_ACCESS_TOKEN: 'WATOKEN' };
  const cacheStore = {}, relayMap = fakeSheet([['Time', 'Key', 'CustomerId']]);
  relayMap.getLastRow = () => relayMap.rows.length;
  relayMap.deleteRows = (from, n) => relayMap.rows.splice(from - 1, n);
  const ctx = {
    WA_CHANNEL_ID_: 'whatsapp', MSGR_STATUSES: ['নতুন'],
    MC: { PSID: 1, NAME: 2, FIRST: 3, LAST: 4, FROM_AD: 5, PAGE: 6, STATUS: 7, ASSIGNED: 8, LAST_MSG: 9, LAST_DIR: 10, UNREAD: 11, ORDER_ID: 12, ORDER_VALUE: 13, PURCHASE_SENT: 14, NOTES: 15, PROFILE: 16, SEEN: 17, DELIVERED: 18, LAST_IN: 19, AD: 20, FOLLOWED: 21, LINK: 22 },
    MC_HEADERS: ['PSID', 'Name', 'FirstSeen', 'LastSeen', 'FromAd', 'PageId', 'Status', 'AssignedTo', 'LastMessage', 'LastDirection', 'Unread', 'OrderId', 'OrderValue', 'PurchaseSent', 'Notes', 'ProfilePic', 'SeenUpTo', 'DeliveredUpTo', 'LastIncoming', 'AdId', 'FollowUpAt', 'OrderLink'],
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || '', setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: { formatDate: (d, z, f) => { const x = new Date(d.getTime() + 6 * 3600000).toISOString(); return f === 'H' ? String(+x.slice(11, 13)) : x.slice(0, 7); }, Charset: { UTF_8: 'UTF-8' }, DigestAlgorithm: { MD5: 'md5' }, computeDigest: (a, v) => v, base64EncodeWebSafe: (v) => String(v), computeHmacSha256Signature: (value, key) => Array.from(crypto.createHmac('sha256', key).update(value, 'utf8').digest()).map((b) => b > 127 ? b - 256 : b) },
    ContentService: { createTextOutput: (value) => ({ text: String(value), setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    chatOrderFromSent_: (...a) => { (ctx.chatSent = ctx.chatSent || []).push(a); return null; }, chatOrderFromStaff_: () => null, // ChatOrder.gs, tested in chat-order.test.cjs
    param_: (event, key) => event[key],
    msgrMessagesSheet_: () => messages,
    msgrContactsSheet_: () => { if (options.contactsUnavailable) throw new Error('temporary spreadsheet outage'); return contacts; },
    msgrFindContactRow_: (rows, pageId, psid) => { for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(psid) && String(rows[i][5]) === String(pageId)) return i + 1; return -1; },
    msgrAttachments_: (items) => items || [],
    CacheService: { getScriptCache: () => ({ get: (k) => cacheStore[k] || null, put: (k, v) => { cacheStore[k] = v; } }) },
    SpreadsheetApp: { flush() {}, getActive: () => ({ getSheetByName: () => relayMap }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ensureSheet_: () => fakeSheet([['Keywords']]),
    opsDeliverySettings_: () => ({ dhaka: 80, outside: 150, freeQty: 3 }),
    opsDeliveryCharge_: (d, q) => (q >= 3 ? 0 : d === 'ঢাকা' ? 80 : 150),
    normalizePhone_: (v) => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('880')) d = '0' + d.slice(3); return d; },
    COURIER_APPROVAL_OWNER_PHONE_: '01551642683', waAssistantCheckComplaint_: () => false,
    submitWhatsappMiniOrder: (o) => { orders.push(o); return { ok: true, orderId: 'MA-20261225-1111' }; },
    UrlFetchApp: { fetch: (url, o = {}) => {
      http.push({ url, o });
      const reply = (body, code = 200) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body), getBlob: () => blob });
      const blob = { type: '', setContentType(t) { this.type = t; return this; }, getContentType() { return this.type; }, setName() { return this; } };
      if (/graph\.facebook\.com.*\/messages$/.test(url)) {
        const p = JSON.parse(o.payload);
        if (options.menuFails && p.type === 'interactive') return reply({ error: { message: 'no' } }, 400);
        outgoing.push({ to: p.to, text: p.interactive ? p.interactive.body.text : (p.image || {}).caption || '', type: p.type, payload: p });
        return reply({ messages: [{ id: 'out-mid-' + outgoing.length }] });
      }
      if (/message_templates/.test(url)) return o.method === 'post' ? reply({ id: 't1' }) : reply({ data: options.template ? [{ name: 'ma_order_alert', language: 'bn', status: options.template }] : [] });
      if (/\/media$/.test(url)) return reply({ id: 'up-1' });
      if (/sendPhoto$/.test(url)) { alerts.push(o.payload.caption); return options.photoFails ? reply({ ok: false }, 400) : reply({ ok: true, result: { message_id: 500 + alerts.length } }); }
      if (/graph\.facebook\.com\/v23\.0\/media-/.test(url)) return reply({ url: 'https://lookaside.fbsbx.com/x', mime_type: 'image/jpeg', file_size: options.bigPhoto ? 9e6 : 1000 });
      if (/muslimabaya\.com\/images\//.test(url)) { blob.type = 'image/jpeg'; return reply({}, options.noCopy ? 404 : 200); }
      return reply({});
    } },
    messengerGreetingText_: () => 'স্বাগতম',
    sendWhatsAppText_: (to, text) => { outgoing.push({ to, text }); return options.sendFails && options.sendFails === to ? { ok: false, message: 'window closed' } : { ok: true, messageId: 'out-mid-' + outgoing.length }; },
    sendTelegramText_: (text) => { if (options.telegramDown) throw new Error('telegram down'); alerts.push(text); return { ok: true, messageId: String(500 + alerts.length) }; },
    recordAutomationLog_: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(helpSource + '\n' + botSource + '\n' + alwaysSource + '\n' + confirmSource + '\n' + relaySource + '\n' + gasFns(['msgrCellMs_', 'normalizeMsgrText_', 'parseWhatsappOrderText_', 'buildMessengerAutoReplyWithMatch_', 'whatsappSignatureValid_', 'hmacSha256Matches_', 'whatsappMessageLabel_', 'whatsappWebhookMessageText_', 'whatsappNotifyOwner_', 'handleWhatsAppWebhookRelay_', 'msgrHasMessageMid_', 'msgrRecordMessage_']), ctx);
  ctx.waFetchCatalogProducts_ = () => options.products || [];
  ctx.waFindLatestOrderByPhone_ = (p) => (options.orderOf && options.orderOf === ctx.normalizePhone_(p) ? { orderId: 'MA-20261011-4777', status: 'Shipped' } : null);
  ctx.lookupOrderStatusForMessenger_ = (id) => (id.toUpperCase() === 'MA-20261011-4777' ? [['11-10-2026', '', '', '', '', '', '', '1280', 'MA-20261011-4777', 'Shipped']] : []);
  ctx.whatsappSetupGraphGet_ = (p) => { const res = ctx.UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + p, {}); return { code: res.getResponseCode(), body: JSON.parse(res.getContentText()) }; };
  ctx.whatsappSetupSafeError_ = (b) => (b.error || {}).message || '';
  return { ctx, messages, contacts, outgoing, alerts, props, relayMap, orders, http, cacheStore };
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
  const privacyCtx = { custOrderReply_: () => '', custTopic_: () => '', custTopicText_: () => '', normalizeMsgrText_: (text) => String(text).toLowerCase().trim(), lookupOrderStatusForMessenger_: () => { throw new Error('phone lookup must not happen'); } };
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

test('an order summary written to the API number by a staff phone is answered with the order; a customer\'s own is not taken', () => {
  const h = gasContext(), asked = [];
  h.ctx.chatOrderFromStaff_ = (t, by) => { asked.push([t, by]); return /মোট/.test(t) ? { ok: true, message: '✅ অর্ডার MA-9' } : null; };
  deliver(h, say(STAFF, 'o1', 'নাম: সুমি মোট: ৫৮০')); assert.equal(h.outgoing.at(-1).to, STAFF); assert.match(h.outgoing.at(-1).text, /MA-9/);
  deliver(h, say(CUSTOMER, 'o2', 'নাম: সুমি মোট: ৫৮০')); assert.equal(asked.length, 1);
  assert.equal((h.ctx.chatSent || []).length, 0, 'bot answers are never read as a summary');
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
  vm.runInContext(gasFns(['messengerGreetingText_']), h.ctx);
  const texts = ['hi', 'কিছু একটা'].map((q) => h.ctx.buildMessengerAutoReplyWithMatch_(q).text);
  texts.forEach((t) => { assert.match(t, /01971642683/); assert.doesNotMatch(h.ctx.waOwnChannelText_(t), /01971642683/); });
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

const topicOf = (() => { const h = gasContext(); return (q) => h.ctx.custTopic_(q); })();
test('customer questions in Bangla, English and Banglish reach the right answer', () => {
  const cases = {
    greeting: ['hello', 'Hi', 'হ্যালো আপু', 'আসসালামু আলাইকুম'],
    price: ['price', 'দাম কত?', 'dam koto', 'price koto apu'],
    delivery: ['ডেলিভারি চার্জ কত?', 'delivery charge koto', 'কতদিন লাগবে', 'অর্ডার করলে কবে পাব'],
    status: ['আমার অর্ডার কোথায়', 'অর্ডারের খবর কি', 'order status', 'amar order kothay', 'পার্সেল পাইনি'],
    howto: ['কিভাবে অর্ডার করব', 'order korte chai', 'how to order'],
    size: ['size koto', 'সাইজ কি আছে'], payment: ['bkash e payment kora jabe', 'cod ache?'],
    'return': ['return kora jabe', 'ফেরত দেওয়া যাবে'], human: ['কারো সাথে কথা বলতে চাই', 'admin ache?'], thanks: ['ধন্যবাদ', 'ok', 'আচ্ছা'],
    '': ['code ta den', 'হুম দেখি', 'Maroon set ta ache?'],
  };
  for (const [topic, list] of Object.entries(cases)) for (const q of list) assert.equal(topicOf(q), topic, q);
  assert.equal(topicOf('আমার অর্ডার কোথায়'.normalize('NFD')), 'status', 'both spellings of য়');
});

test('order IDs are found anywhere in a message; ordinary words are never taken for one', () => {
  const { ctx } = gasContext();
  for (const q of ['MA-20261011-4777', 'আমার অর্ডার ma-20261011-4777 কোথায়?', 'MA 20261011 4777', 'MA-২০২৬১০১১-৪৭৭৭']) assert.match(ctx.custOrderReply_(q), /MA-20261011-4777[\s\S]*কুরিয়ারে/, q);
  assert.match(ctx.custOrderReply_('MA-20260101-9999'), /খুঁজে পাইনি/);
  for (const q of ['hello', 'price', 'delivery', 'ABY-1001', 'Dhaka1212']) assert.equal(ctx.custOrderReply_(q), '', q);
});

test('delivery answer uses the shop settings and the status answer uses the sender\'s own number', () => {
  const h = gasContext({ orderOf: '01700000000' });
  deliver(h, say(CUSTOMER, 'q1', 'ডেলিভারি চার্জ কত?'));
  assert.match(h.outgoing.at(-1).text, /ঢাকা: ৳80[\s\S]*বাইরে: ৳150[\s\S]*3টি/);
  deliver(h, say(CUSTOMER, 'q2', 'আমার অর্ডার কোথায়'));
  assert.match(h.outgoing.at(-1).text, /MA-20261011-4777[\s\S]*কুরিয়ারে পাঠানো/);
  deliver(h, say('8801800000001', 'q3', 'আমার অর্ডার কোথায়'));
  assert.doesNotMatch(h.outgoing.at(-1).text, /4777/, 'never another person\'s order');
  assert.match(h.outgoing.at(-1).text, /order-track/);
});

test('a new customer gets the menu within WhatsApp limits; a tap is answered; without the menu the text still goes', () => {
  let h = gasContext({ orderOf: '01700000000' });
  deliver(h, say(CUSTOMER, 'q1', 'hello'));
  const list = h.outgoing[0].payload.interactive;
  assert.equal(h.outgoing.length, 1); assert.equal(list.type, 'list');
  assert.ok(list.action.button.length <= 20 && list.action.sections[0].title.length <= 24);
  const rows = list.action.sections[0].rows;
  assert.ok(rows.length <= 10); rows.forEach((x) => assert.ok(x.title.length <= 24 && x.description.length <= 72, x.title));
  h.ctx.custQuickReplies_().forEach((x) => assert.ok(x.title.length <= 20, x.title));
  rows.forEach((x, i) => {
    deliver(h, { from: CUSTOMER, id: 'tap' + i, type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: x.id, title: x.title } } });
    assert.ok(h.outgoing.at(-1).text.length > 30, x.id); assert.equal(h.outgoing.length, i + 2);
  });
  assert.equal(h.messages.rows.some((x) => x[4] === rows[0].title), true, 'the inbox shows what was tapped');
  h = gasContext({ menuFails: true });
  deliver(h, say(CUSTOMER, 'q1', 'hello'));
  assert.equal(h.outgoing.length, 1); assert.equal(h.outgoing[0].type, undefined);
});

test('the bot is quiet while a person answers, but still takes an order ID', () => {
  const h = gasContext();
  deliver(h, say(CUSTOMER, 'q1', 'দাম কত?'));
  h.ctx.waRelaySend_(CUSTOMER, '১২০০ টাকা', 'Telegram');
  const n = h.outgoing.length;
  deliver(h, say(CUSTOMER, 'q2', 'একটু কম হবে?')); deliver(h, say(CUSTOMER, 'q3', 'delivery charge?'));
  assert.equal(h.outgoing.length, n);
  assert.equal(h.contacts.rows[1][10], 2, 'and the chat waits for the person');
  deliver(h, say(CUSTOMER, 'q4', 'MA-20261011-4777'));
  assert.equal(h.outgoing.length, n + 1);
  // Business Suite's instant reply is not a person
  h.ctx.custNoteOutgoing_('P', 'x', 'Facebook inbox', Date.now() - 3000); assert.equal(h.ctx.custHumanActive_('P', 'x'), false);
  h.ctx.custNoteOutgoing_('P', 'x', 'Facebook inbox', Date.now() - 60000); assert.equal(h.ctx.custHumanActive_('P', 'x'), true);
});

test('the "did not understand" answer comes once an hour', () => {
  const h = gasContext();
  deliver(h, say(CUSTOMER, 'q1', 'হুম দেখি')); deliver(h, say(CUSTOMER, 'q2', 'হুম দেখি আবার')); deliver(h, say(CUSTOMER, 'q3', 'দাম কত'));
  assert.equal(h.outgoing.length, 2);
});

test('a customer photo reaches Telegram and the staff phone, is answered once, and keeps its caption', () => {
  const photo = (id, caption) => ({ from: CUSTOMER, id, type: 'image', image: { id: 'media-1', caption } });
  let h = gasContext();
  deliver(h, say(STAFF, 's1', 'hi'));
  deliver(h, photo('p1', 'এটার দাম কত?')); deliver(h, photo('p2'));
  assert.match(h.alerts[0], /^💬 নতুন WhatsApp মেসেজ[\s\S]*📷 ছবি: এটার দাম কত\?/);
  const copies = h.outgoing.filter((o) => o.to === STAFF && o.type === 'image');
  assert.equal(copies.length, 2); assert.equal(copies[0].payload.image.id, 'up-1'); assert.match(copies[0].text, /এটার দাম কত/);
  assert.equal(h.outgoing.filter((o) => o.to === CUSTOMER).length, 1, 'several photos, one answer');
  assert.equal(h.ctx.waRelayFind_('tg:501'), CUSTOMER, 'a Reply to the photo goes to the customer');
  assert.equal(h.http.filter((c) => /lookaside/.test(c.url))[0].o.headers.Authorization, 'Bearer WATOKEN');
  h = gasContext({ photoFails: true }); deliver(h, photo('p1')); assert.equal(h.alerts.length, 2, 'falls back to the text alert');
  h = gasContext({ bigPhoto: true }); deliver(h, photo('p1')); assert.equal(h.http.some((c) => /sendPhoto/.test(c.url)), false); assert.match(h.alerts[0], /ছবি/);
});

test('an order written in the chat is priced by the shop and its total includes delivery', () => {
  const products = [{ id: 'A1', name: 'Maroon Abaya Set', price: 1200, image: '', tags: [], sizes: [] }];
  const order = (extra) => { const h = gasContext({ products }); deliver(h, say(CUSTOMER, 'o1', 'নাম: আয়েশা\nমোবাইল: ০১৭০০০০০০০০\nপণ্য: Maroon Abaya Set\n' + extra)); assert.equal(h.orders.length, 1, extra); return { ...h.orders[0], said: h.outgoing.at(-1).text }; };
  let o = order('জেলা: ঢাকা\nঠিকানা: House 5, Road 2, Mirpur\nপরিমাণ: ২');
  assert.deepEqual([o.phone, o.qty, o.total, o.district], ['01700000000', '2', '2480', 'ঢাকা']); assert.match(o.said, /ডেলিভারি ৳80 সহ/);
  assert.equal(order('ঠিকানা: House 5, Mirpur, Dhaka\nপরিমাণ: 1').total, '1280');
  assert.equal(order('জেলা: যশোর\nঠিকানা: House 5, Dhaka Road\nপরিমাণ: 1').total, '1350');
  o = order('জেলা: ঢাকা\nঠিকানা: House 5, Road 2, Mirpur\nপরিমাণ: 3'); assert.equal(o.total, '3600'); assert.match(o.said, /ফ্রি/);
  o = order('জেলা: ঢাকা\nঠিকানা: House 5, Road 2, Mirpur\nমোট: 100'); assert.equal(o.total, '1280', 'not the amount typed'); assert.match(o.notes, /গ্রাহকের লেখা মোট: 100/);
});

test('product photos reach WhatsApp as JPEG: WebP ones through their copy', () => {
  const h = gasContext();
  assert.equal(h.ctx.waJpegUrl_('/images/a b.webp'), 'https://muslimabaya.com/images/wa/images/a%20b.webp.jpg');
  assert.equal(h.ctx.waJpegUrl_('https://muslimabaya.com/images/a%20b.WebP'), 'https://muslimabaya.com/images/wa/images/a%20b.WebP.jpg');
  assert.equal(h.ctx.waJpegUrl_('/images/x.jpeg'), 'https://muslimabaya.com/images/x.jpeg');
  assert.equal(h.ctx.waJpegUrl_('https://images.muslimabaya.com/images/uploads/t.webp'), 'https://muslimabaya.com/images/wa/r2/images/uploads/t.webp.jpg');
  assert.equal(h.ctx.waJpegUrl_('https://example.com/x.jpg'), '');
  const products = [{ id: 'A1', name: 'Maroon Abaya Set', price: 1200, image: '/images/m.webp', tags: [], sizes: [] }];
  const c = gasContext({ products }); deliver(c, say(CUSTOMER, 'q1', 'Maroon Abaya')); deliver(c, say('8801800000001', 'q2', 'Maroon Abaya'));
  assert.equal(c.outgoing.filter((o) => o.type === 'image' && o.payload.image.id === 'up-1').length, 2);
  assert.equal(c.http.filter((x) => /\/media$/.test(x.url)).length, 1, 'uploaded once');
  const no = gasContext({ products, noCopy: true }); deliver(no, say(CUSTOMER, 'q1', 'Maroon Abaya'));
  assert.equal(no.outgoing.some((o) => o.type === 'image'), false); assert.match(no.outgoing.at(-1).text, /product\/A1/);
});

test('a new order goes to every open staff phone with its photo; a closed phone is named in the Telegram alert', () => {
  const setup = () => {
    const h = gasContext(), real = { t: h.ctx.sendTelegramText_, w: h.ctx.sendWhatsAppText_ };
    vm.runInContext('var console = { error() {} };\n' + alertSource, h.ctx);
    h.ctx.sendTelegramText_ = real.t; h.ctx.sendWhatsAppText_ = real.w; h.ctx.recordAutomationLog_ = () => {};
    h.ctx.orderAlertProductImages_ = () => ({ T1: { image: 'https://muslimabaya.com/images/t.webp', colors: {}, multi: false } });
    return h;
  };
  const items = [{ id: 'T1', name: 'Two-Piece', qty: 1 }];
  const tgText = (h) => h.http.filter((c) => /api\.telegram.*sendMessage/.test(c.url)).map((c) => JSON.parse(c.o.payload).text);
  let h = setup();
  h.ctx.sendNewOrderAlertOnce_('MA-1', 'নতুন online order এসেছে', items);
  assert.equal(h.outgoing.length, 0);
  assert.match(tgText(h)[0], /কপি এখন বন্ধ: 01971642683, 01551642683/);
  h.props['WA_STAFF_LAST_IN_8801551642683'] = String(Date.now());
  h.ctx.sendNewOrderAlertOnce_('MA-1', 'নতুন online order এসেছে', items);
  assert.equal(h.outgoing.filter((o) => o.to === '8801551642683').length, 2, 'sent once the phone is open: text and photo');
  h.props['WA_STAFF_LAST_IN_8801971642683'] = String(Date.now());
  h.outgoing.length = 0;
  h.ctx.sendNewOrderAlertOnce_('MA-2', 'নতুন online order এসেছে', items);
  for (const phone of ['8801551642683', '8801971642683']) {
    const got = h.outgoing.filter((o) => o.to === phone);
    assert.match(got[0].text, /🔔 নতুন online order/); assert.equal(got[1].type, 'image'); assert.match(got[1].text, /MA-2 · পণ্য 1\/1[\s\S]*product\/T1/);
  }
  assert.doesNotMatch(tgText(h).at(-1), /বন্ধ/);
  h.ctx.sendNewOrderAlertOnce_('MA-2', 'নতুন online order এসেছে', items);
  assert.equal(h.outgoing.length, 4, 'never twice');
});

const OWNER2 = '8801551642683', H = 3600000;
const dhaka = (text) => Date.parse(text + '+06:00');
test('free mode: a staff phone is asked once, by day, before its 24 hours end, and a tap keeps it on', () => {
  const h = gasContext(), realNow = Date.now;
  h.ctx.Date = Date;
  const at = (t, f) => { Date.now = () => t; try { return f(); } finally { Date.now = realNow; } };
  const last = dhaka('2026-12-25T15:00:00');
  h.props['WA_STAFF_LAST_IN_' + STAFF] = String(last);
  const check = (t) => at(dhaka(t), () => h.ctx.waKeepOpenCheck_());
  assert.equal(check('2026-12-26T09:00:00'), 0, 'too early');
  assert.equal(check('2026-12-26T12:00:00'), 1); assert.equal(check('2026-12-26T12:15:00'), 0, 'once');
  const ask = h.outgoing[0].payload.interactive;
  assert.equal(h.outgoing[0].to, STAFF); assert.equal(ask.type, 'button'); assert.ok(ask.action.buttons[0].reply.title.length <= 20);
  deliver(h, { from: STAFF, id: 'tap', type: 'interactive', context: { id: 'out-mid-1' }, interactive: { type: 'button_reply', button_reply: { id: 'staff_on', title: 'x' } } });
  assert.match(h.outgoing.at(-1).text, /চালু আছে/); assert.equal(h.ctx.waStaffWindowOpen_(STAFF), true);
  // written at 2 at night: asked the evening before, never at night
  h.props['WA_STAFF_LAST_IN_' + STAFF] = String(dhaka('2026-12-27T02:00:00'));
  assert.equal(check('2026-12-27T19:00:00'), 0); assert.equal(check('2026-12-27T20:30:00'), 1); assert.equal(check('2026-12-28T01:00:00'), 0);
});

test('free mode: the last free messages of the month are kept for customers', () => {
  const h = gasContext();
  h.props['WA_STAFF_LAST_IN_' + STAFF] = String(Date.now());
  const month = new Date(Date.now() + 6 * H).toISOString().slice(0, 7);
  h.props.WA_SENT_COUNT = JSON.stringify({ month, free: 799, paid: 0 });
  assert.deepEqual([...h.ctx.waOpenStaff_()], [STAFF]);
  h.ctx.waCountSent_(false);
  assert.match(h.alerts.at(-1), /ফ্রি WhatsApp মেসেজ/); assert.equal(h.ctx.waOpenStaff_().length, 0);
  deliver(h, say(CUSTOMER, 'q1', 'hello')); assert.equal(h.outgoing.length, 1); assert.equal(h.outgoing[0].to, CUSTOMER);
  h.props.WA_ALWAYS_ON = 'true'; assert.equal(h.ctx.waOpenStaff_().length, 1, 'no limit once the owner pays');
  h.props.WA_ALWAYS_ON = 'false'; h.props.WA_SENT_COUNT = JSON.stringify({ month: '2020-01', free: 999 }); assert.equal(h.ctx.waOpenStaff_().length, 1, 'a new month starts at zero');
});

test('the paid template is never used unless switched on, and only for a phone whose 24 hours are over', () => {
  const order = 'নতুন online order এসেছে\nOrder ID: MA-1\nCustomer: Ayesha\nPhone: 01700000000\nপণ্য: Two\n Piece\nTotal: ৳910\nStatus: Pending';
  const h = gasContext({ template: 'APPROVED' }); h.props.WHATSAPP_BUSINESS_ACCOUNT_ID = '1';
  h.props['WA_STAFF_LAST_IN_' + STAFF] = String(Date.now());
  assert.equal(h.ctx.waSendOrderTemplate_(order), 0); assert.equal(h.outgoing.length, 0);
  assert.equal(h.ctx.waAlwaysAdmin_('AdminWaAlwaysSet', true).ok, true);
  assert.equal(h.ctx.waSendOrderTemplate_(order), 1);
  assert.equal(h.outgoing[0].to, OWNER2);
  const p = h.outgoing[0].payload.template;
  assert.deepEqual(p.components[0].parameters.map((x) => x.text), ['MA-1', 'Ayesha, 01700000000', 'Two', '910']);
  assert.equal(h.ctx.waCount_().paid, 1); assert.equal(h.ctx.waCount_().free, 0);
  deliver(h, { from: OWNER2, id: 'tap', type: 'button', context: { id: 'out-mid-1' }, button: { text: 'বিস্তারিত দেখুন' } });
  assert.match(h.outgoing.at(-1).text, /Order ID: MA-1[\s\S]*Total: ৳910/, 'the tap shows the whole order');
  assert.equal(h.ctx.waSendOrderTemplate_(order), 0, 'and now the phone is open: free');
  assert.equal(h.ctx.waAlwaysAdmin_('AdminWaAlwaysSet', false).whatsapp.always, false);
});

test('the switch needs an approved template, and creating one sends no message', () => {
  for (const template of ['', 'PENDING', 'REJECTED']) {
    const h = gasContext({ template });
    assert.equal(h.ctx.waAlwaysAdmin_('AdminWaAlwaysSet', true).error, 'TEMPLATE_NOT_READY'); assert.equal(h.ctx.waAlwaysOn_(), false);
  }
  const h = gasContext(); h.props.WHATSAPP_BUSINESS_ACCOUNT_ID = '1';
  assert.equal(h.ctx.waAlwaysAdmin_('AdminWaTemplateCreate', false).ok, true);
  const made = JSON.parse(h.http.find((c) => c.o.method === 'post').o.payload);
  assert.equal(made.category, 'UTILITY'); assert.equal(made.components[0].example.body_text[0].length, 4);
  assert.ok(made.components[1].buttons[0].text.length <= 25); assert.equal(h.outgoing.length, 0);
});

test('a missing payment card is told on Telegram once', () => {
  const h = gasContext(), bad = [{ status: 'failed', errors: [{ code: 131042 }] }];
  h.ctx.waPaymentProblem_([{ status: 'delivered' }]); assert.equal(h.alerts.length, 0);
  h.ctx.waPaymentProblem_(bad); h.ctx.waPaymentProblem_(bad); assert.equal(h.alerts.length, 1);
});

// ---- order confirmation with photo, and the automatic thank-you (WhatsAppConfirm.gs) ----

function confirmContext(options = {}) {
  const h = gasContext(options), sheet = fakeSheet([['Time', 'OrderId', 'Phone', 'Name', 'MessageId', 'Answer']]);
  sheet.getLastRow = () => sheet.rows.length; sheet.deleteRows = () => {};
  h.confirmRows = sheet.rows;
  h.ctx.waConfirmSheet_ = () => sheet;
  h.ctx.CacheService.getScriptCache().remove || (h.ctx.CacheService = { getScriptCache: () => ({ get: (k) => h.cacheStore[k] || null, put: (k, v) => { h.cacheStore[k] = v; }, remove: (k) => { delete h.cacheStore[k]; } }) });
  h.props.WHATSAPP_BUSINESS_ACCOUNT_ID = '1';
  h.order = { orderId: 'MA-1', name: 'Rahima', phone: '01700000000', items: ['Set [Color: Black]'], size: 'Body 46\nLength 52', total: 2535, due: 2535, address: 'Teknaf', district: '', cartItems: [{ id: 'set', color: 'black' }], ...options.order };
  h.ctx.adminOrderGet_ = (e) => (e.Token === 'good' ? { ok: true, order: h.order } : { ok: false, error: 'INVALID_TOKEN' });
  h.ctx.orderAlertProductImages_ = () => ({});
  h.ctx.orderAlertPhotoFor_ = () => options.photo || { url: 'https://muslimabaya.com/images/black.webp', exact: true };
  h.ctx.orderAlertAbsoluteImageUrl_ = (u) => (/^https?:/.test(u) ? u : 'https://muslimabaya.com' + u);
  h.ctx.orderAlertStoreImage_ = (u) => (/^https:\/\/((images|www)\.)?muslimabaya\.com\//.test(u) ? u : '');
  h.send = (more) => JSON.parse(JSON.stringify(h.ctx.waConfirmSend_({ Token: 'good', OrderId: 'MA-1', ...more })));
  h.open = () => { deliver(h, say(CUSTOMER, 'first', 'hello')); h.outgoing.length = 0; h.alerts.length = 0; };
  return h;
}

test('confirmation: refused without a login; never paid unless switched on', () => {
  const h = confirmContext();
  assert.equal(h.ctx.waConfirmSend_({ Token: 'bad', OrderId: 'MA-1' }).error, 'INVALID_TOKEN');
  assert.equal(h.send().error, 'WINDOW_CLOSED'); assert.equal(h.outgoing.length, 0); assert.equal(h.confirmRows.length, 1);
  assert.equal(h.send().error, 'WINDOW_CLOSED', 'a refusal does not block the next try');
});

test('confirmation inside 24 hours is free: photo, details and buttons; yes gets one thank-you', () => {
  const h = confirmContext(); h.open();
  assert.deepEqual(h.send(), { ok: true, photo: true, paid: false });
  const p = h.outgoing[0].payload;
  assert.equal(p.to, CUSTOMER); assert.equal(p.interactive.header.image.id, 'up-1');
  assert.match(p.interactive.body.text, /MA-1[\s\S]*2,535/); assert.ok(p.interactive.body.text.length <= 1024);
  p.interactive.action.buttons.forEach((b) => assert.ok(b.reply.title.length <= 20, b.reply.title));
  assert.equal(h.send().error, 'BUSY'); h.cacheStore['wa_confirm_busy_MA-1'] = null;
  assert.equal(h.send().error, 'ALREADY_SENT');
  h.outgoing.length = 0;
  const tap = { from: CUSTOMER, id: 'tap1', type: 'interactive', interactive: { button_reply: { id: 'cfm_yes:MA-1', title: 'হ্যাঁ' } } };
  deliver(h, tap); deliver(h, tap); deliver(h, { ...tap, id: 'tap2' });
  assert.equal(h.outgoing.length, 1); assert.match(h.outgoing[0].text, /ধন্যবাদ Rahima[\s\S]*MA-1/);
  assert.equal(h.alerts.filter((a) => /"হ্যাঁ" বলেছেন/.test(a)).length, 1);
  assert.equal(h.confirmRows[1][5], 'yes');
});

test('a long order goes as plain text first, then the buttons', () => {
  const h = confirmContext({ order: { cartItems: [], items: Array.from({ length: 12 }, (x, i) => 'Long Product Name For Testing ' + i + ' [Color: Classic Black] (Body 46 · Length 52) × 1 = ৳100') } }); h.open();
  assert.equal(h.send().ok, true);
  const all = h.outgoing.map((o) => o.payload), plain = all.findIndex((p) => p && p.type === 'text'), box = all.findIndex((p) => p && p.type === 'interactive');
  assert.ok(plain >= 0 && plain < box); assert.match(all[plain].text.body, /12\) Long Product/);
  assert.ok(all[box].interactive.body.text.length < 1024);
});

test('a typed yes answers the waiting order only; other words go to the usual bot', () => {
  for (const [text, yes] of [['Ha', true], ['হ্যাঁ', true], ['জি ঠিক আছে আপু', true], ['ok', true], ['OK.', true], ['ঠিক নাই', false], ['ha size 50 den', false], ['ঠিক আছে?', false], ['না', false], ['হ্যাঁ ২টা', false]]) {
    const h = confirmContext(); h.open(); h.send(); h.outgoing.length = 0;
    deliver(h, say(CUSTOMER, 'r1', text));
    assert.equal(h.confirmRows[1][5], yes ? 'yes' : 'waiting', text);
    assert.equal(h.outgoing.some((o) => /সম্মতি পেয়েছি/.test(o.text)), yes, text);
  }
  const none = confirmContext(); none.open(); deliver(none, say(CUSTOMER, 'r2', 'ha'));
  assert.ok(!none.outgoing.some((o) => /সম্মতি/.test(o.text)), 'no confirmation was sent');
  const old = confirmContext(); old.open(); old.send(); old.confirmRows[1][0] = new Date(Date.now() - 4 * 86400000); old.outgoing.length = 0;
  deliver(old, say(CUSTOMER, 'r3', 'ha')); assert.equal(old.confirmRows[1][5], 'waiting');
});

test('a customer cannot answer for another phone, and "change" asks what', () => {
  const h = confirmContext(); h.open(); h.send(); h.outgoing.length = 0;
  deliver(h, { from: '8801800000000', id: 'x', type: 'button', button: { payload: 'cfm_yes:MA-1', text: 'হ্যাঁ' } });
  assert.equal(h.confirmRows[1][5], 'waiting'); assert.equal(h.outgoing.length, 0);
  deliver(h, { from: CUSTOMER, id: 'y', type: 'button', button: { payload: 'cfm_edit:MA-1', text: 'বদলাতে চাই' } });
  assert.match(h.outgoing[0].text, /কী বদলাতে চান/); assert.equal(h.confirmRows[1][5], 'edit');
});

test('paid confirmation: approved template, photo header, one-line values, working buttons', () => {
  const h = confirmContext({ order: { name: '' } });
  const list = (status) => { h.ctx.waTemplateStatus_ = () => ({ status }); };
  list('PENDING'); assert.equal(h.ctx.waConfirmAdmin_('AdminWaConfirmSet', true).error, 'TEMPLATE_NOT_READY');
  list('APPROVED'); assert.equal(h.ctx.waConfirmAdmin_('AdminWaConfirmSet', true).confirm.paid, true);
  assert.deepEqual(h.send(), { ok: true, photo: true, paid: true });
  const t = h.outgoing[0].payload.template;
  assert.equal(t.name, 'ma_order_confirm'); assert.equal(t.components[0].parameters[0].image.id, 'up-1');
  assert.equal(t.components[1].parameters.length, 7); t.components[1].parameters.forEach((x) => assert.ok(x.text && !/\n/.test(x.text)));
  assert.equal(t.components[2].parameters[0].payload, 'cfm_yes:MA-1');
  assert.equal(h.ctx.waCount_().paid, 1);
  const req = h.ctx.waConfirmTemplateRequest_('H'); assert.equal((req.components[1].text.match(/\{\{\d\}\}/g) || []).length, 7);
  assert.equal(req.components[1].example.body_text[0].length, 7);
  req.components[2].buttons.forEach((b) => assert.ok(b.text.length <= 25));
  h.ctx.waConfirmFailed_([{ id: 'out-mid-1', status: 'failed', errors: [{ title: 'Undeliverable' }] }]);
  assert.equal(h.confirmRows[1][5], 'failed'); assert.match(h.alerts.at(-1), /পৌঁছায়নি/);
});

test('confirmation photo: never another colour; the page may name only our own photos', () => {
  const wrong = { photo: { url: 'https://muslimabaya.com/images/red.webp', exact: false } };
  const h = confirmContext(wrong); h.open();
  assert.equal(h.send({ Photos: 'https://evil.example/x.jpg' }).photo, false);
  assert.ok(!h.http.some((c) => /evil|red\.webp/.test(c.url)));
  const ok = confirmContext(wrong); ok.open();
  assert.equal(ok.send({ Photos: '/images/black.webp' }).photo, true);
});

test('invoice PDF: only a real PDF, only inside 24 hours, once a minute', () => {
  const Pdf = Buffer.from('%PDF-1.4 test').toString('base64'), h = confirmContext(), send = (f) => h.ctx.waInvoiceSend_({ Token: 'good', OrderId: 'MA-1', Pdf, ...f });
  h.ctx.Utilities.base64Decode = (x) => [...Buffer.from(x, 'base64')];
  h.ctx.Utilities.newBlob = (bytes, type, name) => ({ getContentType: () => type, name });
  assert.equal(send({ Token: 'bad' }).error, 'INVALID_TOKEN');
  assert.equal(send().error, 'WINDOW_CLOSED');
  h.open();
  assert.equal(send({ Pdf: Buffer.from('<html>').toString('base64') }).error, 'BAD_PDF'); assert.equal(h.outgoing.length, 0);
  assert.equal(send().ok, true);
  const p = h.outgoing[0].payload; assert.equal(p.to, CUSTOMER); assert.equal(p.document.filename, 'Invoice MA-1.pdf'); assert.equal(p.document.id, 'up-1');
  assert.equal(send().error, 'BUSY'); assert.equal(h.outgoing.length, 1);
});

// ---- tracking number to the customer when the parcel is booked (WhatsAppShipped.gs) ----

function shippedContext(options = {}) {
  const h = confirmContext(options);
  h.ctx.waAssistantShippedEnabled_ = () => !options.off;
  vm.runInContext(/function courierCodAmount_\([\s\S]*?\n\}/.exec(fs.readFileSync(path.join(__dirname, '../../apps-script/AdminOrders.gs'), 'utf8').replace(/\r\n/g, '\n'))[0], h.ctx);
  h.parcel = { orderId: 'MA-1', name: 'Rahima', phone: '01700000000', courier: 'Steadfast', tracking: 'SFR123', consignmentId: '99', payment: 'Cash On Delivery', total: 2535, advance: 150 };
  h.tell = (more) => h.ctx.waShippedNotify_({ ...h.parcel, ...more });
  return h;
}

test('shipped message: nothing is sent, and nothing paid, when the customer has not written in 24 hours', () => {
  const h = shippedContext(); h.props.WA_CONFIRM_PAID_ON = 'true'; h.props.WA_ALWAYS_ON = 'true';
  assert.equal(h.tell(), 'window_closed'); assert.equal(h.outgoing.length, 0);
});

test('shipped message: free text once, with tracking number and the amount the courier collects', () => {
  const h = shippedContext(); h.open();
  const seen = h.messages.rows.map((r) => r[5]); assert.ok(seen.includes('out-mid-1'), 'the greeting used this id');
  h.messages.rows.length = 1; // open() restarts the fake ids, and the inbox keeps one row per id
  assert.equal(h.tell(), 'sent'); assert.equal(h.tell(), 'already_sent'); assert.equal(h.outgoing.length, 1);
  const p = h.outgoing[0].payload; assert.equal(p.type, 'text'); assert.equal(p.to, CUSTOMER);
  assert.match(p.text.body, /MA-1[\s\S]*Steadfast[\s\S]*SFR123[\s\S]*2,385 টাকা[\s\S]*order-track/);
  const row = h.messages.rows.at(-1); assert.equal(row[3], 'out'); assert.match(row[4], /SFR123/);
  assert.equal(h.tell({ tracking: 'SFR124', courier: 'Pathao' }), 'sent', 'booked again with a new number');
  assert.match(h.outgoing[1].payload.text.body, /Pathao/);
});

test('shipped message: switch, missing tracking, bad phone and the free limit stop it; a failure never throws', () => {
  const off = shippedContext({ off: true }); off.open(); assert.equal(off.tell(), 'off');
  const h = shippedContext(); h.open();
  assert.equal(h.tell({ tracking: '', consignmentId: '' }), 'no_tracking'); assert.equal(h.tell({ phone: '123' }), 'bad_phone');
  assert.equal(h.ctx.waShippedNotify_(null), 'no_tracking');
  const count = h.ctx.waCount_; h.ctx.waCount_ = () => ({ free: 800, paid: 0 }); assert.equal(h.tell(), 'free_used_up'); h.ctx.waCount_ = count;
  h.ctx.waPostMessage_ = () => { throw new Error('down'); }; assert.equal(h.tell(), 'failed'); assert.equal(h.outgoing.length, 0);
  h.ctx.admIsTestOrderRow_ = () => true; assert.equal(h.ctx.waShippedNotifyRow_({}, 2), 'test_order');
});

test('shipped message: every way a parcel is booked calls it, after the booking is saved', () => {
  const adm = fs.readFileSync(path.join(__dirname, '../../apps-script/AdminOrders.gs'), 'utf8');
  assert.equal((adm.match(/return admTellShipped_\(adminSendCourierCore_\(/g) || []).length, 2);
  assert.equal((adm.match(/adminSendCourierCore_\(/g) || []).length, 3, 'a new caller must tell the customer too');
  assert.equal((gasSource.match(/waShippedNotifyRow_\(/g) || []).length, 2);
  assert.equal((gasSource.match(/= steadfastPlaceOrder_\(/g) || []).length, 2, 'a new booking path must tell the customer too');
});
