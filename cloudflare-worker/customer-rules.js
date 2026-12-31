// Customer payment rule: what the customer is told before and after ordering. The decision for an order is made by the
// Apps Script when it saves the order (apps-script/CustomerRules.gs); this copy only makes the answer instant.
// D1 (binding DB): customer_rules is replaced as a whole about every 5 minutes from a signed Apps Script request.
const SYNC_EVERY_MS = 4.5 * 60 * 1000;
const STALE_MS = 6 * 60 * 60 * 1000;
const CLAIM_TRIES = 30;
const CLAIM_WAIT_MS = 12000;
// A TrxID sent again moments ago may not be in the sheet's answer yet.
const REJECT_GRACE_MS = 2 * 60 * 1000;
// advance_claims.sent: 0 = not in the sheet yet, 1 = the owner has it, 2 = refused (used TrxID, or rejected by the owner)
const SQL = [
  'CREATE TABLE IF NOT EXISTS customer_rules (phone TEXT PRIMARY KEY, rule TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS advance_claims (event_id TEXT PRIMARY KEY, phone TEXT NOT NULL, method TEXT NOT NULL, trx TEXT NOT NULL, created_at INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0)'
];
const DECIDE_TRIES = 4;
const DECIDE_PAUSE_MS = 2000;
const EVENT_ID_RE = /^[A-Za-z0-9_.:-]{1,100}$/;

/** Any way of writing a Bangladesh mobile number → 01XXXXXXXXX, else ''. Same as customerRulePhone_. */
export function rulePhone(value) {
  let d = String(value == null ? '' : value).replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09E6)).replace(/\D/g, '');
  d = d.replace(/^0+(?=880)/, '');
  if (d.startsWith('880')) d = d.slice(3);
  d = '0' + d.replace(/^0+/, '');
  return /^01[3-9]\d{8}$/.test(d) ? d : '';
}

async function askSheet(env, apiUrl, type, purpose, body, fetchImpl) {
  const payload = JSON.stringify({ ...body, at: Date.now() });
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(env.TELEGRAM_BOT_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(purpose + '|' + payload)));
  const res = await fetchImpl(apiUrl, {
    method: 'POST', redirect: 'follow',
    body: new URLSearchParams({ RecordType: type, Payload: payload, Signature: 'sha256=' + Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('') })
  });
  return res.json();
}

async function readState(env) {
  try {
    const row = await env.DB.prepare("SELECT value FROM site_settings WHERE key = 'customer_rule_state'").first();
    return (row && JSON.parse(row.value)) || {};
  } catch (e) { return {}; }
}

/** Cron: refresh the copy, and send TrxIDs whose order was not in the sheet yet. */
export async function syncCustomerRules(env, apiUrl, { fetch: fetchImpl = fetch, now = Date.now() } = {}) {
  if (!env.DB || !env.TELEGRAM_BOT_TOKEN) return 'not_configured';
  for (const sql of SQL) await env.DB.prepare(sql).run();
  const open = await env.DB.prepare('SELECT event_id, phone, trx FROM advance_claims WHERE sent = 0 AND tries < ? ORDER BY created_at LIMIT 10').bind(CLAIM_TRIES).all();
  for (const c of open.results || []) await sendClaim(env, apiUrl, c, fetchImpl);
  const state = await readState(env);
  if (now - Number(state.at || 0) < SYNC_EVERY_MS) return 'fresh';
  const r = await askSheet(env, apiUrl, 'CustomerRulesExport', 'customer-rules', {}, fetchImpl);
  if (!r || r.ok !== true || !Array.isArray(r.rows)) throw new Error('customer_rules_export:' + ((r && r.error) || 'BAD_ANSWER'));
  // The owner rejected these payments: let the customer send the right TrxID.
  for (const id of (Array.isArray(r.rejected) ? r.rejected : []).slice(0, 300)) {
    if (EVENT_ID_RE.test(String(id))) await env.DB.prepare('UPDATE advance_claims SET sent = 2 WHERE event_id = ? AND sent = 1 AND created_at < ?').bind(String(id), now - REJECT_GRACE_MS).run();
  }
  const rows = r.rows.filter((x) => Array.isArray(x) && rulePhone(x[0]) === x[0] && ['cod', 'review'].includes(x[1]));
  // A number that is not in the list pays first. The list is written only when it changed (D1's free daily writes).
  const list = JSON.stringify(rows.sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const sig = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(list))).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
  const next = JSON.stringify({ on: r.on === true, dhaka: Number(r.dhaka) || 0, outside: Number(r.outside) || 0, at: now, sig });
  await env.DB.batch((state.sig === sig ? [] : [
    env.DB.prepare('DELETE FROM customer_rules'),
    env.DB.prepare("INSERT INTO customer_rules (phone, rule) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)").bind(list)
  ]).concat([
    env.DB.prepare("INSERT INTO site_settings (key, value, updated_at, updated_by) VALUES ('customer_rule_state', ?, ?, 'cron') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
      .bind(next, Math.floor(now / 1000))
  ]));
  return 'synced';
}

/** { advance: true, dhaka, outside } when this number pays the delivery charge first; otherwise { advance: false }. */
export async function advanceFor(env, phoneRaw, now = Date.now()) {
  const phone = rulePhone(phoneRaw), none = { advance: false };
  if (!phone || !env.DB) return none;
  const state = await readState(env);
  // An old copy could ask a known customer for money: say nothing, the sheet still decides.
  if (!state.on || now - Number(state.at || 0) > STALE_MS) return none;
  try {
    const row = await env.DB.prepare('SELECT rule FROM customer_rules WHERE phone = ?').bind(phone).first();
    return !row || row.rule === 'advance' ? { advance: true, dhaka: state.dhaka, outside: state.outside } : none;
  } catch (e) { return none; }
}

const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

async function orderOf(env, eventId) {
  if (!env.DB || !EVENT_ID_RE.test(eventId)) return null;
  const row = await env.DB.prepare('SELECT status, order_id, payload, phone, total FROM order_inbox WHERE event_id = ?').bind(eventId).first();
  if (!row || row.status === 'rejected') return null;
  const field = {};
  try {
    const p = JSON.parse(row.payload);
    for (const [k, v] of Array.isArray(p) ? p : p.pairs || []) if (!(k in field)) field[k] = v;
  } catch (e) {}
  return { row, field };
}

/** The sheet's own decision for this order (it also looks at the couriers' records). null = no answer in time. */
async function decidedInSheet(env, apiUrl, eventId, phone, fetchImpl, pauseMs) {
  for (let i = 0; i < DECIDE_TRIES; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, pauseMs));
    try {
      const r = await askSheet(env, apiUrl, 'AdvanceState', 'advance-state', { eventId, phone }, (u, o) => fetchImpl(u, { ...o, signal: AbortSignal.timeout(8000) }));
      if (r && r.ok && r.state !== 'PENDING') return { needed: ['DUE', 'CLAIMED', 'REJECTED'].includes(r.state), amount: Number(r.amount) || 0 };
    } catch (e) { console.log('advance_state_error', String(e).slice(0, 150)); }
  }
  return null;
}

/** GET /_ma/advance?event=<EventID>[&wait=1]: does this order still need the advance? Known only to the browser that ordered. */
export async function handleAdvanceStatus(env, url, apiUrl, { fetch: fetchImpl = fetch, pauseMs = DECIDE_PAUSE_MS } = {}) {
  const o = await orderOf(env, url.searchParams.get('event') || '');
  if (!o) return reply({ ok: true, required: false });
  const paid = o.field.PaymentPlanChecked && o.field.PaymentPlanChecked !== 'cod';
  const rule = paid ? { advance: false } : await advanceFor(env, o.row.phone);
  if (!rule.advance) return reply({ ok: true, required: false });
  const fee = String(o.field.District || '').trim() === 'ঢাকা' ? rule.dhaka : rule.outside;
  const total = Math.round(Number(o.row.total) || 0);
  let claim = null;
  try { claim = await env.DB.prepare('SELECT sent FROM advance_claims WHERE event_id = ?').bind(url.searchParams.get('event')).first(); } catch (e) {}
  let amount = total > 0 ? Math.min(total, fee) : fee;
  if (!claim && apiUrl && env.TELEGRAM_BOT_TOKEN) {
    const eventId = url.searchParams.get('event');
    // Say at once that it is being looked at; the page asks again with wait=1.
    if (url.searchParams.get('wait') !== '1') return reply({ ok: true, required: false, checking: true });
    const d = await decidedInSheet(env, apiUrl, eventId, rulePhone(o.row.phone), fetchImpl, pauseMs);
    if (d && !d.needed) return reply({ ok: true, required: false });
    if (d && d.amount) amount = d.amount;
  }
  return reply({ ok: true, required: true, amount, orderId: o.row.order_id || '', claimed: !!claim && claim.sent !== 2, refused: !!claim && claim.sent === 2 });
}

/** 'ok' | 'used' | 'later' (the order is not in the sheet yet, or Google did not answer: the cron tries again). */
async function sendClaim(env, apiUrl, c, fetchImpl) {
  let state = 'later';
  try {
    const r = await askSheet(env, apiUrl, 'AdvanceClaim', 'advance-claim', { eventId: c.event_id, phone: c.phone, trx: c.trx }, fetchImpl);
    if (r && r.ok) state = 'ok';
    else if (r && r.error === 'TRX_USED') state = 'used';
  } catch (e) { console.log('advance_claim_error', String(e).slice(0, 150)); }
  await env.DB.prepare('UPDATE advance_claims SET sent = ?, tries = tries + 1 WHERE event_id = ? AND trx = ?').bind(state === 'ok' ? 1 : state === 'used' ? 2 : 0, c.event_id, c.trx).run();
  return state;
}

const TRX_USED = { ok: false, error: 'TRX_USED', message: 'এই TrxID আগেই ব্যবহার করা হয়েছে বা মেলেনি। bKash মেসেজ দেখে সঠিক TrxID লিখুন।' };

/** POST /_ma/advance/claim (EventID, Trx): kept in D1 first, then sent to the sheet, so it is never lost. It is only
 *  a claim — the order waits until the owner has seen the money in the bKash account. */
export async function handleAdvanceClaim(request, env, ctx, apiUrl, { fetch: fetchImpl = fetch, waitMs = CLAIM_WAIT_MS } = {}) {
  if (request.method !== 'POST') return reply({ ok: false, error: 'METHOD' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return reply({ ok: false, error: 'FORBIDDEN' }, 403);
  const text = await request.text();
  if (text.length > 1000) return reply({ ok: false, error: 'BAD_REQUEST' }, 400);
  const f = new URLSearchParams(text), eventId = f.get('EventID') || '';
  const trx = String(f.get('Trx') || '').replace(/\s+/g, '').toUpperCase();
  if (!/^(?!01\d{9}$)[A-Z0-9]{8,12}$/.test(trx)) return reply({ ok: false, error: 'INVALID_TRX', message: 'সঠিক TrxID লিখুন। bKash-এর মেসেজে TrxID-এর পরে যে অক্ষর ও সংখ্যা আছে সেটাই।' }, 400);
  const o = await orderOf(env, eventId), phone = o && rulePhone(o.row.phone);
  if (!phone) return reply({ ok: false, error: 'NO_ORDER', message: 'অর্ডারটি পাওয়া যায়নি। WhatsApp-এ জানান।' }, 404);
  for (const sql of SQL) await env.DB.prepare(sql).run();
  const mine = await env.DB.prepare('SELECT trx, sent FROM advance_claims WHERE event_id = ?').bind(eventId).first();
  if (mine && mine.sent !== 2) return reply({ ok: true });
  const taken = await env.DB.prepare('SELECT 1 AS x FROM advance_claims WHERE trx = ? AND event_id <> ?').bind(trx, eventId).first();
  if (taken || (mine && mine.trx === trx)) return reply(TRX_USED, 409);
  await env.DB.prepare("INSERT INTO advance_claims (event_id, phone, method, trx, created_at) VALUES (?, ?, 'bKash', ?, ?) ON CONFLICT(event_id) DO UPDATE SET trx = excluded.trx, created_at = excluded.created_at, sent = 0, tries = 0 WHERE advance_claims.sent = 2")
    .bind(eventId, phone, trx, Date.now()).run();
  const sending = sendClaim(env, apiUrl, { event_id: eventId, phone, trx }, fetchImpl);
  ctx.waitUntil(sending);
  const state = await Promise.race([sending, new Promise((resolve) => setTimeout(() => resolve('later'), waitMs))]);
  return state === 'used' ? reply(TRX_USED, 409) : reply({ ok: true });
}
