// Website chat → owner's Telegram through the Worker (/_ma/chat-notify), with the order-alert bot and chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { handleChatNotify, chatNotifyText, chatProductId, tgSendImage } = await import(path.join(root, 'cloudflare-worker/worker.js'));
const MID = '11111111-2222-4333-8444-555555555555';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.payload.signature';

function fakeDb() {
  const seen = new Set();
  return { prepare: (sql) => ({ bind: (...a) => ({ run: async () => {
    if (/^INSERT/.test(sql)) { const had = seen.has(a[0]); seen.add(a[0]); return { meta: { changes: had ? 0 : 1 } }; }
    if (/^DELETE/.test(sql)) { seen.delete(a[0]); return { meta: { changes: 1 } }; }
    return { meta: {} };
  } }), run: async () => ({ meta: {} }) }) };
}
function setup(msg, conv) {
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const u = new URL(String(url));
    if (u.hostname === 'aajeqlgwlracqnfycdnb.supabase.co' && u.pathname.endsWith('/support_messages')) return new Response(JSON.stringify(msg ? [msg] : []), { status: 200 });
    if (u.hostname === 'aajeqlgwlracqnfycdnb.supabase.co' && u.pathname.endsWith('/support_conversations')) return new Response(JSON.stringify(conv ? [conv] : []), { status: 200 });
    if (u.hostname === 'aajeqlgwlracqnfycdnb.supabase.co' && u.pathname.startsWith('/storage/v1/object/sign/support-attachments/')) return new Response(JSON.stringify({ signedURL: '/object/sign/support-attachments/c1/a.jpg?token=abc' }), { status: 200 });
    if (u.hostname === 'api.telegram.org') return new Response('{"ok":true}', { status: globalThis.__tgPhotoFails && /sendPhoto/.test(u.pathname) ? 400 : 200 });
    return new Response('nope', { status: 404 });
  };
  return calls;
}
const env = () => ({ TELEGRAM_BOT_TOKEN: 'BOT', TELEGRAM_CHAT_ID: '42', DB: fakeDb() });
const req = (body) => new Request('https://muslimabaya.com/_ma/chat-notify', { method: 'POST', body: JSON.stringify(body) });
const fresh = { id: MID, conversation_id: 'c1', sender_role: 'customer', body: 'এই সাইজটা আছে?', created_at: new Date().toISOString() };

test('a fresh customer message goes to Telegram once, read back with the visitor\'s own session', async () => {
  const calls = setup(fresh, { customer_name: 'Rina', customer_phone: '01700000000', page_path: '/product/DR-8' });
  const e = env();
  const r = await (await handleChatNotify(req({ message_id: MID, access_token: TOKEN }), e)).json();
  assert.equal(r.ok, true);
  const sb = calls.find((c) => c.url.includes('/support_messages'));
  assert.equal(sb.opts.headers.Authorization, 'Bearer ' + TOKEN);
  const tg = calls.filter((c) => new URL(c.url).hostname === 'api.telegram.org');
  assert.equal(tg.length, 1);
  const sent = JSON.parse(tg[0].opts.body);
  assert.equal(sent.chat_id, '42');
  assert.match(sent.text, /এই সাইজটা আছে\?/);
  assert.match(sent.text, /Rina · 01700000000/);
  assert.match(sent.text, /muslimabaya\.com\/product\/DR-8/);
  const again = await (await handleChatNotify(req({ message_id: MID, access_token: TOKEN }), e)).json();
  assert.equal(again.skipped, 'already_sent');
  assert.equal(calls.filter((c) => new URL(c.url).hostname === 'api.telegram.org').length, 1);
});

test('not the visitor\'s message (RLS returns nothing), a team message, or an old message is not sent', async () => {
  for (const [msg, expect] of [[null, 404], [{ ...fresh, sender_role: 'agent' }, 404], [{ ...fresh, created_at: '2020-01-01T00:00:00Z' }, 200]]) {
    const calls = setup(msg, null);
    const res = await handleChatNotify(req({ message_id: MID, access_token: TOKEN }), env());
    assert.equal(res.status, expect);
    assert.equal(calls.filter((c) => new URL(c.url).hostname === 'api.telegram.org').length, 0);
  }
});

test('bad input is refused; missing Telegram settings are skipped', async () => {
  setup(fresh, null);
  assert.equal((await handleChatNotify(req({ message_id: 'x', access_token: TOKEN }), env())).status, 400);
  const r = await (await handleChatNotify(req({ message_id: MID, access_token: TOKEN }), { DB: fakeDb() })).json();
  assert.equal(r.skipped, 'not_configured');
});

test('a photo-only message says so', () => {
  assert.match(chatNotifyText({ body: '', attachment_path: 'x.jpg' }, null), /📎 ছবি\/ফাইল/);
});

test('a photo from the customer reaches Telegram as a photo, with the alert as caption', async () => {
  globalThis.__tgPhotoFails = false;
  const calls = setup({ ...fresh, body: '', attachment_path: 'c1/a.jpg', attachment_mime: 'image/jpeg' }, null);
  const r = await (await handleChatNotify(req({ message_id: MID, access_token: TOKEN }), env())).json();
  assert.equal(r.ok, true);
  const sign = calls.find((c) => c.url.includes('/storage/v1/object/sign/'));
  assert.equal(sign.opts.headers.Authorization, 'Bearer ' + TOKEN);
  const photo = calls.find((c) => new URL(c.url).pathname.endsWith('/sendPhoto'));
  const sent = JSON.parse(photo.opts.body);
  assert.equal(sent.photo, 'https://aajeqlgwlracqnfycdnb.supabase.co/storage/v1/object/sign/support-attachments/c1/a.jpg?token=abc');
  assert.match(sent.caption, /📎 ছবি\/ফাইল/);
  assert.equal(calls.filter((c) => new URL(c.url).pathname.endsWith('/sendMessage')).length, 0);
});

test('if Telegram refuses the photo link, the Worker uploads the image itself; a PDF goes as a document', async () => {
  globalThis.__tgPhotoFails = true;
  let calls = setup({ ...fresh, attachment_path: 'c1/a.jpg', attachment_mime: 'image/jpeg' }, null);
  assert.equal((await (await handleChatNotify(req({ message_id: MID, access_token: TOKEN }), env())).json()).ok, true);
  const doc = calls.find((c) => new URL(c.url).pathname.endsWith('/sendDocument'));
  assert.ok(doc && doc.opts.body instanceof FormData, 'image uploaded as a file');
  assert.equal(doc.opts.body.get('chat_id'), '42');
  assert.match(String(doc.opts.body.get('caption')), /এই সাইজটা আছে/);
  assert.equal(calls.filter((c) => new URL(c.url).pathname.endsWith('/sendMessage')).length, 0);
  globalThis.__tgPhotoFails = false;
  calls = setup({ ...fresh, attachment_path: 'c1/order.pdf', attachment_mime: 'application/pdf' }, null);
  await handleChatNotify(req({ message_id: MID, access_token: TOKEN }), env());
  assert.ok(calls.some((c) => new URL(c.url).pathname.endsWith('/sendDocument')));
});

test('a message about a product arrives as that product\'s photo, with the alert as caption', async () => {
  globalThis.__tgPhotoFails = false;
  const calls = setup({ ...fresh, body: 'পণ্য: Co-ord Set (৳650)\nhttps://muslimabaya.com/product/DR-7' }, { page_path: '/' });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url) === 'https://muslimabaya.com/category-products.js') { calls.push({ url: String(url), opts }); return new Response('[{\n id: "DR-7",\n name: "Co-ord",\n image: "/images/co-ord.webp",\n}]', { status: 200 }); }
    return realFetch(url, opts);
  };
  const r = await (await handleChatNotify(req({ message_id: MID, access_token: TOKEN }), env())).json();
  assert.equal(r.ok, true);
  const photo = calls.find((c) => new URL(c.url).pathname.endsWith('/sendPhoto'));
  const sent = JSON.parse(photo.opts.body);
  assert.equal(sent.photo, 'https://muslimabaya.com/images/co-ord.webp');
  assert.match(sent.caption, /↩️ উত্তর দিতে/);
  assert.equal(calls.filter((c) => new URL(c.url).pathname.endsWith('/sendMessage')).length, 0);
});

test('product id comes from a product link in the text, else the product page the customer was on', () => {
  assert.equal(chatProductId({ body: 'https://muslimabaya.com/product/DR-7 hi' }, { page_path: '/product/X' }), 'DR-7');
  assert.equal(chatProductId({ body: 'hi' }, { page_path: '/product/elegant-set' }), 'elegant-set');
  assert.equal(chatProductId({ body: 'hi' }, { page_path: '/premium-two-piece' }), '');
});

test('image sender: if every way fails it returns null (caller then sends the text alert)', async () => {
  globalThis.fetch = async () => new Response('no', { status: 400 });
  assert.equal(await tgSendImage('https://api.telegram.org/botX', '42', 'https://muslimabaya.com/a.webp', 'cap'), null);
});
