// Owner replies in Telegram to a website-chat alert → saved as a team message in that customer's chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { handleTelegramHook, telegramHookSecret, ensureTelegramHook, supabaseServerHeaders } = await import(path.join(root, 'cloudflare-worker/worker.js'));

function memDb(seedMap = {}) {
  const map = new Map(Object.entries(seedMap).map(([k, v]) => [Number(k), v]));
  const updates = new Set(); const flags = new Map();
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => {
      if (/INSERT OR IGNORE INTO chat_tg_updates/.test(sql)) { const had = updates.has(args[0]); updates.add(args[0]); return { meta: { changes: had ? 0 : 1 } }; }
      if (/INSERT OR REPLACE INTO chat_tg_map/.test(sql)) { map.set(Number(args[0]), args[1]); return { meta: { changes: 1 } }; }
      if (/INSERT OR REPLACE INTO kv_flags/.test(sql)) { const m = /VALUES \('([a-z_]+)', (\?|'1'), \?\)/.exec(sql); flags.set(m[1], { v: m[2] === '?' ? args[0] : '1', updated_at: args[args.length - 1] }); return { meta: { changes: 1 } }; }
      return { meta: {} };
    },
    first: async () => {
      if (/FROM chat_tg_map/.test(sql)) return map.has(Number(args[0])) ? { conversation_id: map.get(Number(args[0])) } : null;
      if (/FROM kv_flags/.test(sql)) { const f = flags.get('tg_hook_checked'); return f ? { updated_at: f.updated_at } : null; }
      return null;
    },
  });
  return { prepare: (sql) => stmt(sql), map, flags };
}
function fetchMock(opts = {}) {
  const calls = [];
  globalThis.fetch = async (url, o = {}) => {
    calls.push({ url: String(url), o });
    const u = new URL(String(url));
    if (u.hostname === 'aajeqlgwlracqnfycdnb.supabase.co') return new Response('', { status: opts.insertStatus || 201 });
    if (u.hostname === 'script.google.com') { if (opts.gasDown) throw new Error('down'); return new Response(JSON.stringify(opts.gas || { ok: true, to: '+8801700000000' })); }
    if (u.pathname.endsWith('/getWebhookInfo')) return new Response(JSON.stringify({ ok: true, result: { url: opts.currentHook || '' } }));
    return new Response('{"ok":true,"result":{"message_id":999}}');
  };
  return calls;
}
const baseEnv = (extra = {}) => ({ TELEGRAM_BOT_TOKEN: 'BOT', TELEGRAM_CHAT_ID: '42', SUPABASE_SERVICE_ROLE_KEY: 'SERVICE', ...extra });
async function hook(env, update, secret) {
  const s = secret === undefined ? await telegramHookSecret(env) : secret;
  return handleTelegramHook(new Request('https://muslimabaya.com/_ma/tg-hook', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': s }, body: JSON.stringify(update) }), env);
}
const replyUpdate = (id, text, replyTo = 500, chat = 42) => ({ update_id: id, message: { message_id: 700 + id, chat: { id: chat }, from: { id: 7 }, text, reply_to_message: { message_id: replyTo } } });

test('a Reply to a chat alert is saved as a team message in that conversation, and the owner gets ✅', async () => {
  const env = baseEnv({ DB: memDb({ 500: 'conv-1' }) });
  const calls = fetchMock();
  assert.equal((await hook(env, replyUpdate(1, 'জি আপু, ৪৪ সাইজ আছে'))).status, 200);
  const ins = calls.find((c) => c.url.endsWith('/rest/v1/support_messages'));
  assert.equal(ins.o.headers.apikey, 'SERVICE');
  const row = JSON.parse(ins.o.body);
  assert.deepEqual([row.conversation_id, row.sender_role, row.body], ['conv-1', 'agent', 'জি আপু, ৪৪ সাইজ আছে']);
  const confirm = calls.find((c) => c.url.endsWith('/sendMessage'));
  assert.match(JSON.parse(confirm.o.body).text, /✅/);
  // a Reply to the owner's own message continues the same chat; the same update twice is used once
  assert.equal(env.DB.map.get(701), 'conv-1');
  await hook(env, replyUpdate(1, 'আবার'));
  assert.equal(calls.filter((c) => c.url.endsWith('/rest/v1/support_messages')).length, 1);
});

test('wrong secret, other chats, non-replies and replies to other alerts are ignored', async () => {
  const env = baseEnv({ DB: memDb({ 500: 'conv-1' }) });
  const calls = fetchMock();
  assert.equal((await hook(env, replyUpdate(2, 'x'), 'wrong')).status, 403);
  await hook(env, replyUpdate(3, 'x', 500, 99));
  await hook(env, { update_id: 4, message: { message_id: 1, chat: { id: 42 }, text: 'hello' } });
  await hook(env, replyUpdate(5, 'x', 12345));
  assert.equal(calls.length, 0);
});

test('without the Supabase server key the owner is told the setup step; a photo reply is explained', async () => {
  let calls = fetchMock();
  await hook(baseEnv({ SUPABASE_SERVICE_ROLE_KEY: '', DB: memDb({ 500: 'c' }) }), replyUpdate(6, 'hi'));
  assert.match(JSON.parse(calls.find((c) => c.url.endsWith('/sendMessage')).o.body).text, /SUPABASE_SERVICE_ROLE_KEY/);
  calls = fetchMock();
  await hook(baseEnv({ DB: memDb({ 500: 'c' }) }), { update_id: 7, message: { message_id: 9, chat: { id: 42 }, photo: [{}], reply_to_message: { message_id: 500 } } });
  assert.match(JSON.parse(calls.find((c) => c.url.endsWith('/sendMessage')).o.body).text, /শুধু লেখা/);
});

test('webhook setup: sets it when the bot has none, leaves another address alone, checks at most hourly', async () => {
  let env = baseEnv({ DB: memDb() });
  let calls = fetchMock();
  await ensureTelegramHook(env);
  const set = calls.find((c) => c.url.endsWith('/setWebhook'));
  const body = JSON.parse(set.o.body);
  assert.equal(body.url, 'https://muslimabaya.com/_ma/tg-hook');
  assert.equal(body.secret_token, await telegramHookSecret(env));
  calls.length = 0;
  await ensureTelegramHook(env);
  assert.equal(calls.length, 0, 'second run within the hour does nothing');
  env = baseEnv({ DB: memDb() });
  calls = fetchMock({ currentHook: 'https://example.supabase.co/functions/v1/telegram-support?x=1' });
  await ensureTelegramHook(env);
  assert.equal(calls.filter((c) => c.url.endsWith('/setWebhook')).length, 0);
  assert.equal(env.DB.flags.get('tg_hook_other').v, 'https://example.supabase.co/functions/v1/telegram-support');
});

test('server key headers: new sb_secret key only as apikey; legacy JWT key also as Bearer', () => {
  const n = supabaseServerHeaders('sb_secret_abc123');
  assert.equal(n.apikey, 'sb_secret_abc123'); assert.equal(n.Authorization, undefined);
  const j = supabaseServerHeaders('aaa.bbb.ccc');
  assert.equal(j.Authorization, 'Bearer aaa.bbb.ccc');
});

test('a Reply to a WhatsApp alert goes to Apps Script signed, once, and the owner is told what happened', async () => {
  const { createHmac } = await import('node:crypto');
  const alert = (id, extra = {}) => ({ update_id: id, message: { message_id: 800 + id, chat: { id: 42 }, from: { id: 7 }, text: '১২০০ টাকা', reply_to_message: { message_id: 501, from: { id: 1, is_bot: true }, text: '💬 নতুন WhatsApp মেসেজ\nAyesha' }, ...extra } });
  const gas = (calls) => calls.filter((c) => new URL(c.url).hostname === 'script.google.com');
  const said = (calls) => calls.filter((c) => c.url.endsWith('/sendMessage')).map((c) => JSON.parse(c.o.body).text);
  const env = baseEnv({ DB: memDb() });
  let calls = fetchMock();
  await hook(env, alert(20)); await hook(env, alert(20));
  assert.equal(gas(calls).length, 1);
  const form = new URLSearchParams(gas(calls)[0].o.body);
  assert.equal(form.get('RecordType'), 'WhatsAppTelegramReply');
  assert.equal(form.get('Signature'), 'sha256=' + createHmac('sha256', 'BOT').update('wa-tg-reply|' + form.get('Payload')).digest('hex'));
  const p = JSON.parse(form.get('Payload'));
  assert.deepEqual([p.replyTo, p.messageId, p.text], [501, 820, '১২০০ টাকা']);
  assert.match(said(calls)[0], /✅.*\+8801700000000/);
  calls = fetchMock({ gas: { ok: false, error: 'SEND_FAILED', message: '২৪ ঘণ্টা পেরিয়েছে' } });
  await hook(env, alert(21)); assert.match(said(calls)[0], /❌.*২৪ ঘণ্টা/);
  calls = fetchMock({ gasDown: true });
  await hook(env, alert(22)); assert.equal(gas(calls).length, 1, 'never retried'); assert.match(said(calls)[0], /নিশ্চিত হওয়া যায়নি/);
  calls = fetchMock();
  await hook(env, alert(23, { text: undefined, photo: [{}] })); assert.equal(gas(calls).length, 0); assert.match(said(calls)[0], /শুধু লেখা/);
  calls = fetchMock();
  await hook(env, alert(25, { reply_to_message: { message_id: 502, from: { id: 1, is_bot: true }, caption: '💬 নতুন WhatsApp মেসেজ\nAyesha\n📷 ছবি' } }));
  assert.equal(gas(calls).length, 1, 'a Reply to a photo alert');
  // an order alert from the same bot is still ignored
  calls = fetchMock();
  await hook(env, alert(24, { reply_to_message: { message_id: 9, from: { id: 1, is_bot: true }, text: '🛒 নতুন অর্ডার' } }));
  assert.equal(calls.length, 0);
});
