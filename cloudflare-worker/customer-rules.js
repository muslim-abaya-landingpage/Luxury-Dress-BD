// Customer payment rule: what the customer is told before and after ordering. The decision for an order is made by the
// Apps Script when it saves the order (apps-script/CustomerRules.gs); this copy only makes the answer instant.
// D1 (binding DB): customer_rules is replaced as a whole about every 5 minutes from a signed Apps Script request.
const SYNC_EVERY_MS = 4.5 * 60 * 1000;
const STALE_MS = 6 * 60 * 60 * 1000;
const CLAIM_TRIES = 30;
const SQL = [
  'CREATE TABLE IF NOT EXISTS customer_rules (phone TEXT PRIMARY KEY, rule TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS advance_claims (event_id TEXT PRIMARY KEY, phone TEXT NOT NULL, method TEXT NOT NULL, trx TEXT NOT NULL, created_at INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0)'
];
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
  const open = await env.DB.prepare('SELECT event_id, phone, method, trx FROM advance_claims WHERE sent = 0 AND tries < ? ORDER BY created_at LIMIT 10').bind(CLAIM_TRIES).all();
  for (const c of open.results || []) await sendClaim(env, apiUrl, c, fetchImpl);
  const state = await readState(env);
  if (now - Number(state.at || 0) < SYNC_EVERY_MS) return 'fresh';
  const r = await askSheet(env, apiUrl, 'CustomerRulesExport', 'customer-rules', {}, fetchImpl);
  if (!r || r.ok !== true || !Array.isArray(r.rows)) throw new Error('customer_rules_export:' + ((r && r.error) || 'BAD_ANSWER'));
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

/** GET /_ma/advance?event=<EventID>: does this order still need the advance? Known only to the browser that ordered. */
export async function handleAdvanceStatus(env, url) {
  const o = await orderOf(env, url.searchParams.get('event') || '');
  if (!o) return reply({ ok: true, required: false });
  const paid = o.field.PaymentPlanChecked && o.field.PaymentPlanChecked !== 'cod';
  const rule = paid ? { advance: false } : await advanceFor(env, o.row.phone);
  if (!rule.advance) return reply({ ok: true, required: false });
  const fee = String(o.field.District || '').trim() === 'ঢাকা' ? rule.dhaka : rule.outside;
  const total = Math.round(Number(o.row.total) || 0);
  let claim = null;
  try { claim = await env.DB.prepare('SELECT 1 AS x FROM advance_claims WHERE event_id = ?').bind(url.searchParams.get('event')).first(); } catch (e) {}
  return reply({ ok: true, required: true, amount: total > 0 ? Math.min(total, fee) : fee, orderId: o.row.order_id || '', claimed: !!claim });
}

async function sendClaim(env, apiUrl, c, fetchImpl) {
  let done = false;
  try {
    const r = await askSheet(env, apiUrl, 'AdvanceClaim', 'advance-claim', { eventId: c.event_id, phone: c.phone, method: c.method, trx: c.trx }, fetchImpl);
    done = !!(r && r.ok);
  } catch (e) { console.log('advance_claim_error', String(e).slice(0, 150)); }
  await env.DB.prepare('UPDATE advance_claims SET sent = ?, tries = tries + 1 WHERE event_id = ?').bind(done ? 1 : 0, c.event_id).run();
}

/** POST /_ma/advance/claim (EventID, Method, Trx): kept in D1 first, then sent to the sheet, so it is never lost. */
export async function handleAdvanceClaim(request, env, ctx, apiUrl, { fetch: fetchImpl = fetch } = {}) {
  if (request.method !== 'POST') return reply({ ok: false, error: 'METHOD' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return reply({ ok: false, error: 'FORBIDDEN' }, 403);
  const text = await request.text();
  if (text.length > 1000) return reply({ ok: false, error: 'BAD_REQUEST' }, 400);
  const f = new URLSearchParams(text), eventId = f.get('EventID') || '';
  const trx = String(f.get('Trx') || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9]{6,20}$/.test(trx)) return reply({ ok: false, error: 'INVALID_TRX', message: 'সঠিক TrxID লিখুন (ইংরেজি অক্ষর ও সংখ্যা)।' }, 400);
  const o = await orderOf(env, eventId), phone = o && rulePhone(o.row.phone);
  if (!phone) return reply({ ok: false, error: 'NO_ORDER', message: 'অর্ডারটি পাওয়া যায়নি। WhatsApp-এ জানান।' }, 404);
  for (const sql of SQL) await env.DB.prepare(sql).run();
  const claim = { event_id: eventId, phone, method: f.get('Method') === 'Nagad' ? 'Nagad' : 'bKash', trx };
  const put = await env.DB.prepare('INSERT OR IGNORE INTO advance_claims (event_id, phone, method, trx, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(claim.event_id, claim.phone, claim.method, claim.trx, Date.now()).run();
  if (!put.meta || put.meta.changes !== 0) ctx.waitUntil(sendClaim(env, apiUrl, claim, fetchImpl));
  return reply({ ok: true });
}
