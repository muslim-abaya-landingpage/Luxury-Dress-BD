import { scoreFraudRisk } from './fraud-risk.js';
import { persistFraudReview } from './fraud-review.js';
import { handleFraudAdmin } from './fraud-admin.js';
import { checkOrderPairs, edgeErrorText } from './order-validate.js';
import { advanceFor, rulePhone, handleAdvanceStatus, handleAdvanceClaim, syncCustomerRules } from './customer-rules.js';
import { takeLanding, shopLanding, saveLandingOrder, markRejectedLandingOrders, firstProductId } from './landing-orders.js';
import { handleTrackingAdmin, resolveTrackingProfile, encryptToken, decryptTrackingToken, claimTrackingEvent, releaseTrackingEvent, logTrackingEvent, enqueueTrackingRetry, decryptTrackingPayload } from './tracking-admin.js';
// Muslim Abaya first-party tracking worker.
// Routes: muslimabaya.com/gtm.js*  (GTM loader, unchanged)
//         muslimabaya.com/_ma/*    (Meta Conversions API endpoint, added 2026-10-23)
//
// Secrets / vars (set in Cloudflare dashboard → Workers → white-lab-3589 → Settings → Variables and Secrets):
//   META_CAPI_TOKEN      (Secret)     Meta Conversions API access token. Without it, events are accepted and dropped.
//                                     A token saved on the admin's Meta Pixel Settings page (encrypted in D1) is used first.
//   META_TEST_EVENT_CODE (Text, opt.) e.g. TEST12345 — sends events to Events Manager → Test Events only.
//   MA_DEBUG             (Text, opt.) "1" makes /_ma/e return Meta's/TikTok's response (for testing). Remove afterwards.
//   TIKTOK_EAPI_TOKEN    (Secret)     TikTok Events API access token. Without it, TikTok sending is skipped.
//   TIKTOK_TEST_EVENT_CODE (Text, opt.) TikTok test event code — events go to TikTok's Test Events only.
//   WHATSAPP_ACCESS_TOKEN    (Secret)   Meta WhatsApp Cloud API token. Order OTP (added 2026-11-21) is
//                                       fully OFF without this + WHATSAPP_PHONE_NUMBER_ID + OTP_TOKEN_SECRET.
//   WHATSAPP_PHONE_NUMBER_ID (Text)     The sending number's Phone Number ID (NOT the WABA ID).
//   OTP_TOKEN_SECRET         (Secret)   32+ random chars, same idea as DEVICE_TOKEN_SECRET. Signs the
//                                       short-lived "verified" token checkout.html sends back after OTP.
//   WHATSAPP_OTP_TEMPLATE        (Text, opt.) Approved AUTHENTICATION template name. Default "order_otp".
//   WHATSAPP_OTP_TEMPLATE_LANG   (Text, opt.) Template language code. Default "bn".
//   WHATSAPP_OTP_BUTTON_SUBTYPE  (Text, opt.) Only set if the template has a copy-code/one-tap OTP button
//                                       (see docs/WHATSAPP-OTP-SETUP-BN.md) — most basic templates don't.
// See docs/WHATSAPP-OTP-SETUP-BN.md for what to set these to and how to get them from Meta.
//
// Admin-managed tracking IDs (added 2026-11-21): the Meta Pixel ID and TikTok Pixel ID can be
// changed from the admin panel (admin-tracking-settings.html) without a code deploy. They are
// stored in D1 (table site_settings) and read on every request that needs them — the /gtm.js
// proxy below rewrites the browser pixel init call, and the CAPI sender below uses the same value
// for server-side events. The constants below are only the fallback used before any value is saved.
// ADMIN_API_URL (Text, opt.) overrides the Apps Script URL used to verify the admin session token
// that authorizes GET/POST /_ma/admin/settings; defaults to the one baked into site-api-config.js.

const META_PIXEL_ID = '1141629002088045';
const META_API_VERSION = 'v26.0';
const ALLOWED_HOSTS = ['muslimabaya.com', 'www.muslimabaya.com', 'shop.muslimabaya.com', 'luluatunnoor.muslimabaya.com'];
// Landing-page hosts (same landing-shop template): get the server-side relay script injected into their HTML.
const LANDING_HOSTS = ['shop.muslimabaya.com', 'luluatunnoor.muslimabaya.com'];
const ALLOWED_EVENTS = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase', 'Lead'];
// Events the muslimabaya.com browser may not send through /_ma/e (Purchase comes only from Apps Script on Confirmed).
const BROWSER_BLOCKED_EVENTS = ['Purchase'];
const MAX_BODY_BYTES = 16384;
const DEFAULT_ADMIN_API_URL = 'https://script.google.com/macros/s/AKfycbxZv7KU0JMY90576HoRF8wtHmEgW2ggkTxAoQKjO6on1cactlDgJDhoRLndCh3kK_hz/exec';

const FBC_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const FBC_PATTERN = /^fb\.(\d)\.(\d{13})\.([A-Za-z0-9_-]{10,500})$/;
function fbcNow(value) {
  const now = Number(value);
  return Number.isFinite(now) ? Math.trunc(now) : Date.now();
}
export function validMetaFbc(raw, nowMs = Date.now()) {
  const value = String(raw || '');
  const match = FBC_PATTERN.exec(value);
  if (!match) return '';
  const createdAt = Number(match[2]);
  const now = fbcNow(nowMs);
  return createdAt <= now && now - createdAt <= FBC_MAX_AGE_MS ? value : '';
}
export function resolveMetaFbc(existing, fbclid, nowMs = Date.now()) {
  const now = fbcNow(nowMs);
  const current = validMetaFbc(existing, now);
  const clickId = String(fbclid || '').trim();
  if (!/^[A-Za-z0-9_-]{10,500}$/.test(clickId)) return current;
  if (current && current.slice(current.lastIndexOf('.') + 1) === clickId) return current;
  return `fb.1.${now}.${clickId}`;
}

// ---------------- Admin-managed site settings (D1 key/value) ----------------
async function getSiteSetting(env, key) {
  if (!env.DB) return '';
  try {
    const row = await env.DB.prepare('SELECT value FROM site_settings WHERE key = ?').bind(key).first();
    return row && row.value ? String(row.value) : '';
  } catch (e) { return ''; }
}
async function setSiteSetting(env, key, value, who) {
  if (!env.DB) throw new Error('NO_DB');
  await env.DB.prepare(
    'INSERT INTO site_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by'
  ).bind(key, String(value), Math.floor(Date.now() / 1000), String(who || '')).run();
}
// Meta Pixel Settings (admin): the on/off switch and the Conversions API token.
// The switch is off only when it was saved as "off"; a D1 error leaves tracking on, as it was before the switch.
async function metaTrackingOff(env) { return (await getSiteSetting(env, 'meta_tracking')) === 'off'; }
async function metaCapiToken(env) {
  const saved = await getSiteSetting(env, 'meta_capi_token');
  if (saved) {
    try {
      const token = await decryptTrackingToken(saved, env);
      if (token) return token;
    } catch (e) { console.log('meta_token_unreadable', String(e && e.message).slice(0, 80)); }
  }
  return env.META_CAPI_TOKEN || '';
}
async function tiktokToken(env) {
  const saved = await getSiteSetting(env, 'tiktok_eapi_token');
  if (saved) {
    try {
      const token = await decryptTrackingToken(saved, env);
      if (token) return token;
    } catch (e) { console.log('tiktok_token_unreadable', String(e && e.message).slice(0, 80)); }
  }
  return env.TIKTOK_EAPI_TOKEN || '';
}
// Same check as metaCapiTokenCheck_ in Code.gs: one event marked as a test, so it never counts as real data.
async function checkMetaToken(token, pixelId) {
  let data = {};
  try {
    const r = await fetch('https://graph.facebook.com/' + META_API_VERSION + '/' + encodeURIComponent(pixelId) + '/events', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ access_token: token, test_event_code: 'TOKENCHECK', data: [{ event_name: 'PageView', event_time: Math.floor(Date.now() / 1000),
        action_source: 'system_generated', event_id: 'token_check_' + Date.now(), user_data: { external_id: [await sha256('token-check')] } }] })
    });
    data = await r.json();
    if (r.ok && !data.error) return { ok: true };
  } catch (e) { return { ok: false, error: 'META_UNREACHABLE', status: 502 }; }
  // Meta can repeat a malformed token in its message.
  return { ok: false, error: 'TOKEN_REFUSED', status: 400, message: String((data.error && data.error.message) || '').split(token).join('…').slice(0, 300) };
}
// Loaded before the tags in gtm.js: the GTM Pixel tag sees a ready fbq and neither loads fbevents.js nor sends anything.
const META_OFF_JS = 'window.fbq=function(){};window.fbq.getState=function(){return{};};window._fbq=window.fbq;\n';
// Owner's Meta "Test Event Code" (Events Manager → Test events), set from the admin tracking page.
// Stored as {code, until}; it switches itself off at `until` so it can never be left on by mistake.
// Only applied to events from a browser marked as the owner's own device (cookie ma_own_device=1),
// so customers' events always stay real.
export const META_TEST_CODE_MS = 2 * 60 * 60 * 1000;
// First-party visitor ID (cart-utils.js visitorId(): "v." + 24 hex). Used as Meta/TikTok external_id when the
// page sent none (e.g. the first PageView, which fires before the site scripts create the ID).
export function validVisitorId(v) {
  const id = String(v || '').trim();
  return /^v\.[a-z0-9]{8,40}$/.test(id) ? id : '';
}
export function newVisitorId() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return 'v.' + Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}
export function parseMetaTestCode(raw, nowMs = Date.now()) {
  try {
    const v = JSON.parse(String(raw || ''));
    const code = String((v && v.code) || '').trim();
    const until = Number(v && v.until) || 0;
    return /^[A-Za-z0-9_-]{3,40}$/.test(code) && until > nowMs ? { code, until } : null;
  } catch (e) { return null; }
}
export async function metaTestEventCodeFor(request, env, nowMs = Date.now()) {
  if (env.META_TEST_EVENT_CODE) return env.META_TEST_EVENT_CODE;
  const cookies = parseCookies(request.headers.get('Cookie'));
  if (cookies.ma_own_device !== '1') return '';
  const t = parseMetaTestCode(await getSiteSetting(env, 'meta_test_event_code'), nowMs);
  return t ? t.code : '';
}
// Confirms the admin session token with the same Apps Script backend admin-login.html already
// trusts (RecordType AdminVerify — the exact call admin-api.js's verifySession() makes), so this
// worker never has to know the admin password or keep its own login system.
const ADMIN_HARD_FAILURES = ['INVALID_TOKEN', 'EXPIRED', 'NOT_ADMIN', 'NO_TOKEN', 'BLOCKED'];
// Returns the admin record ({ ok: true, ... }) or { ok: false, error, status } with the REAL reason:
// a rate limit or an Apps Script outage is no longer reported as INVALID_TOKEN.
// No Worker-side cache: Apps Script caches verified sessions itself and invalidates them at once when
// a staff account is blocked or changed, so every check here sees revocations immediately.
async function verifyAdminToken(env, token, deps = {}) {
  if (!token) return { ok: false, error: 'NO_TOKEN', status: 401 };
  const fetchImpl = deps.fetch || fetch;
  const apiUrl = env.ADMIN_API_URL || DEFAULT_ADMIN_API_URL;
  const body = new URLSearchParams({ RecordType: 'AdminVerify', Token: token });
  let res;
  try {
    const r = await fetchImpl(apiUrl, { method: 'POST', body });
    res = JSON.parse(await r.text());
  } catch (e) { return { ok: false, error: 'VERIFY_UNAVAILABLE', status: 503 }; }
  if (res && res.ok) {
    // Staff with a custom role (Admin → Staff → roles) may use a route here only if it names a
    // permission their role has; settings routes name none, so such staff are refused there.
    if (res.role === 'staff' && res.staffRole) {
      const granted = Array.isArray(res.permissions) ? res.permissions : [];
      if (!deps.permission || !granted.includes(deps.permission)) return { ok: false, error: 'FORBIDDEN', status: 403 };
    }
    return res;
  }
  const error = res && res.error ? String(res.error) : 'VERIFY_UNAVAILABLE';
  if (ADMIN_HARD_FAILURES.includes(error)) return { ok: false, error, status: 401 };
  if (error === 'RATE_LIMIT') return { ok: false, error, status: 429 };
  return { ok: false, error: 'VERIFY_UNAVAILABLE', status: 503 };
}
export { verifyAdminToken };
// JSON reply for a failed check, or null when the admin is verified.
function adminDenied(admin) {
  if (admin && admin.ok !== false) return null;
  return json({ ok: false, error: (admin && admin.error) || 'INVALID_TOKEN' }, (admin && admin.status) || 401);
}
function isLikelyPixelId(v) {
  // Meta/TikTok pixel IDs are plain numeric or alphanumeric tokens; this just keeps obviously
  // wrong input (HTML, scripts, empty) out of a value that gets spliced into served JavaScript.
  return typeof v === 'string' && /^\d{6,40}$/.test(v);
}
// TikTok pixel IDs mix capital letters and digits (D6FK9GBC77UC649NNCP0).
function isLikelyTikTokPixelId(v) {
  return typeof v === 'string' && /^[A-Za-z0-9]{10,40}$/.test(v);
}
const PAYMENT_PLAN_CHANGED_MESSAGE = 'পেমেন্টের এই অপশনটি এখন বন্ধ আছে। পেজটি রিফ্রেশ করে অন্য অপশন বেছে অর্ডার করুন।';
const ORDER_SETTINGS_DEFAULTS = Object.freeze({
  // mobileVerification = paid WhatsApp OTP for risky orders. Off (default) = free: the owner checks them by WhatsApp or phone.
  mobileVerification: false, confirmationSms: false, locationFields: true,
  vpnProtection: true, duplicateBlock: true, duplicateWindowMinutes: 10,
  courierProtection: true, courierSuccessRatio: 50,
  // Checkout "এখন কত দেবেন": which choices the customer sees. cod = everything on delivery.
  codAllowed: true, advanceDelivery: true, advancePercentEnabled: true, advancePercent: 30, advanceFull: true
});
export function sanitizeOrderSettings(input) {
  const v = input && typeof input === 'object' ? input : {};
  const out = {
    mobileVerification: v.mobileVerification === true,
    confirmationSms: v.confirmationSms === true,
    locationFields: v.locationFields !== false,
    vpnProtection: v.vpnProtection !== false,
    duplicateBlock: v.duplicateBlock !== false,
    duplicateWindowMinutes: Number(v.duplicateWindowMinutes == null ? 10 : v.duplicateWindowMinutes),
    courierProtection: v.courierProtection !== false,
    courierSuccessRatio: Number(v.courierSuccessRatio == null ? 50 : v.courierSuccessRatio),
    codAllowed: v.codAllowed !== false,
    advanceDelivery: v.advanceDelivery !== false,
    advancePercentEnabled: v.advancePercentEnabled !== false,
    advancePercent: Number(v.advancePercent == null ? 30 : v.advancePercent),
    advanceFull: v.advanceFull !== false
  };
  if (!Number.isInteger(out.duplicateWindowMinutes) || out.duplicateWindowMinutes < 1 || out.duplicateWindowMinutes > 1440) return null;
  if (!Number.isInteger(out.courierSuccessRatio) || out.courierSuccessRatio < 0 || out.courierSuccessRatio > 100) return null;
  if (!Number.isInteger(out.advancePercent) || out.advancePercent < 5 || out.advancePercent > 90) return null;
  // At least one way to order must stay open.
  if (!out.codAllowed && !out.advanceDelivery && !out.advancePercentEnabled && !out.advanceFull) return null;
  return out;
}
/** Plan keys the checkout may send (PaymentPlan) and the settings switch that allows each. */
export const PAYMENT_PLAN_SWITCH = Object.freeze({ cod: 'codAllowed', delivery: 'advanceDelivery', percent: 'advancePercentEnabled', full: 'advanceFull' });
export function publicPaymentSettings(settings) {
  return {
    codAllowed: !!settings.codAllowed, advanceDelivery: !!settings.advanceDelivery,
    advancePercentEnabled: !!settings.advancePercentEnabled, advancePercent: settings.advancePercent, advanceFull: !!settings.advanceFull
  };
}
/** The plan this order uses; '' when the checkout sent a plan the owner has switched off.
 *  Forms that send no plan key (quick-order popup, landing pages: COD only) are read from the
 *  payment method and are not blocked, so turning a switch off never breaks those forms. */
export function resolvePaymentPlan(settings, planRaw, method) {
  const plan = String(planRaw || '').trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(PAYMENT_PLAN_SWITCH, plan)) {
    return (!method || /cash\s*on\s*delivery/i.test(String(method))) ? 'cod' : 'full';
  }
  return settings[PAYMENT_PLAN_SWITCH[plan]] ? plan : '';
}
async function readOrderSettings(env) {
  const raw = await getSiteSetting(env, 'order_settings');
  let parsed = {};
  try { parsed = raw ? JSON.parse(raw) : {}; } catch (e) {}
  return Object.assign({}, ORDER_SETTINGS_DEFAULTS, sanitizeOrderSettings(parsed) || {});
}
async function handlePaymentSettingsGet(env) {
  const settings = await readOrderSettings(env);
  return new Response(JSON.stringify({ ok: true, payment: publicPaymentSettings(settings) }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' }
  });
}
async function handleOrderSettingsGet(request, env, url) {
  const admin = await verifyAdminToken(env, url.searchParams.get('token') || '');
  { const denied = adminDenied(admin); if (denied) return denied; }
  const settings = await readOrderSettings(env);
  return json({ ok: true, settings, integrations: { whatsappOtp: !!(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.OTP_TOKEN_SECRET), smsGateway: !!(env.SMS_GATEWAY_URL && env.SMS_GATEWAY_TOKEN) } });
}
async function handleOrderSettingsPost(request, env) {
  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'BAD_JSON' }, 400); }
  const admin = await verifyAdminToken(env, body && body.token);
  { const denied = adminDenied(admin); if (denied) return denied; }
  const settings = sanitizeOrderSettings(body && body.settings);
  if (!settings) return json({ ok: false, error: 'INVALID_SETTINGS' }, 400);
  try {
    await setSiteSetting(env, 'order_settings', JSON.stringify(settings), admin.email || admin.name || 'admin');
    return json({ ok: true, settings });
  } catch (e) { return json({ ok: false, error: 'SAVE_FAILED' }, 503); }
}
async function handleAdminSettingsGet(request, env, url) {
  const token = url.searchParams.get('token') || '';
  const admin = await verifyAdminToken(env, token);
  { const denied = adminDenied(admin); if (denied) return denied; }
  const [meta, tiktok, testRaw, off, savedToken, capiToken, ttToken] = await Promise.all([
    getSiteSetting(env, 'meta_pixel_id'),
    getSiteSetting(env, 'tiktok_pixel_id'),
    getSiteSetting(env, 'meta_test_event_code'),
    metaTrackingOff(env),
    getSiteSetting(env, 'meta_capi_token'),
    metaCapiToken(env),
    tiktokToken(env)
  ]);
  const test = parseMetaTestCode(testRaw);
  return json({ ok: true, meta_pixel_id: meta || META_PIXEL_ID, tiktok_pixel_id: tiktok || TIKTOK_PIXEL_ID, meta_pixel_is_default: !meta, tiktok_pixel_is_default: !tiktok,
    // Only whether the server token is set. The token itself is never sent to a browser.
    meta_tracking_on: !off, meta_capi_token_set: !!capiToken, tiktok_token_set: !!ttToken, meta_capi_token_from_admin: !!savedToken, meta_test_event_code: test ? test.code : '', meta_test_event_until: test ? test.until : 0 });
}
async function handleAdminSettingsPost(request, env) {
  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'BAD_JSON' }, 400); }
  const admin = await verifyAdminToken(env, body && body.token);
  { const denied = adminDenied(admin); if (denied) return denied; }
  const who = admin.email || admin.name || 'admin';
  const updates = {};
  if (body.meta_pixel_id != null && String(body.meta_pixel_id).trim() !== '') {
    const v = String(body.meta_pixel_id).trim();
    if (!isLikelyPixelId(v)) return json({ ok: false, error: 'INVALID_META_PIXEL_ID' }, 400);
    updates.meta_pixel_id = v;
  }
  if (body.tiktok_pixel_id != null && String(body.tiktok_pixel_id).trim() !== '') {
    const v = String(body.tiktok_pixel_id).trim();
    if (!isLikelyTikTokPixelId(v)) return json({ ok: false, error: 'INVALID_TIKTOK_PIXEL_ID' }, 400);
    updates.tiktok_pixel_id = v;
  }
  if (body.meta_test_event_code != null) {
    const v = String(body.meta_test_event_code).trim();
    if (v && !/^[A-Za-z0-9_-]{3,40}$/.test(v)) return json({ ok: false, error: 'INVALID_TEST_EVENT_CODE' }, 400);
    updates.meta_test_event_code = v ? JSON.stringify({ code: v, until: Date.now() + META_TEST_CODE_MS }) : '';
  }
  // The switch and the token stop or redirect the shop's sales data, so only the owner may change them.
  if ((body.meta_tracking != null || body.meta_capi_token != null || body.tiktok_token != null) && admin.role !== 'admin') return json({ ok: false, error: 'OWNER_ONLY' }, 403);
  if (body.meta_tracking != null) {
    if (body.meta_tracking !== 'on' && body.meta_tracking !== 'off') return json({ ok: false, error: 'INVALID_META_TRACKING' }, 400);
    updates.meta_tracking = body.meta_tracking;
  }
  if (body.meta_capi_token != null) {
    const token = String(body.meta_capi_token).replace(/\s+/g, '');
    if (!/^[A-Za-z0-9_|.-]{50,1000}$/.test(token)) return json({ ok: false, error: 'INVALID_TOKEN_FORMAT' }, 400);
    const pixelId = updates.meta_pixel_id || (await getSiteSetting(env, 'meta_pixel_id')) || env.META_PIXEL_ID || META_PIXEL_ID;
    const check = await checkMetaToken(token, pixelId);
    if (!check.ok) return json({ ok: false, error: check.error, message: check.message || '' }, check.status);
    try { updates.meta_capi_token = await encryptToken(token, env); }
    catch (e) { return json({ ok: false, error: 'TOKEN_ENCRYPTION_UNAVAILABLE' }, 503); }
  }
  if (body.tiktok_token != null) {
    const token = String(body.tiktok_token).replace(/\s+/g, '');
    if (!/^[A-Za-z0-9_|.-]{20,1000}$/.test(token)) return json({ ok: false, error: 'INVALID_TOKEN_FORMAT' }, 400);
    try { updates.tiktok_eapi_token = await encryptToken(token, env); }
    catch (e) { return json({ ok: false, error: 'TOKEN_ENCRYPTION_UNAVAILABLE' }, 503); }
  }
  if (!Object.keys(updates).length) return json({ ok: false, error: 'NOTHING_TO_SAVE' }, 400);
  try { for (const k of Object.keys(updates)) await setSiteSetting(env, k, updates[k], who); }
  catch (e) { return json({ ok: false, error: 'SAVE_FAILED' }, 503); }
  if (updates.tiktok_eapi_token) updates.tiktok_eapi_token = 'saved';
  if (updates.meta_capi_token) updates.meta_capi_token = 'saved'; // the token never goes back to the browser
  const test = parseMetaTestCode(updates.meta_test_event_code);
  return json({ ok: true, saved: updates, meta_test_event_until: test ? test.until : 0 });
}

export async function processTrackingRetryQueue(env) {
  if (!env.DB) return;
  const now = Math.floor(Date.now() / 1000);
  // Recover leases left by an interrupted invocation.
  await env.DB.prepare(
    "UPDATE tracking_event_queue SET status = 'pending', next_attempt_at = ?, updated_at = ? WHERE status = 'processing' AND updated_at < ?"
  ).bind(now, now, now - 300).run().catch(() => {});
  let due;
  try {
    due = await env.DB.prepare(
      "SELECT q.id, q.profile_id, q.provider, q.event_id, q.encrypted_payload, q.attempt_count, " +
      "p.meta_pixel_id, p.tiktok_pixel_id, p.meta_token_ciphertext, p.tiktok_token_ciphertext, " +
      "p.enabled AS profile_enabled, p.config_json " +
      "FROM tracking_event_queue q JOIN tracking_profiles p ON p.id = q.profile_id " +
      "WHERE q.status = 'pending' AND q.next_attempt_at <= ? ORDER BY q.next_attempt_at ASC LIMIT 20"
    ).bind(now).all();
  } catch (error) { return; }

  const delays = [60, 300, 1800, 7200, 21600, 43200];
  for (const row of (due.results || [])) {
    const lease = await env.DB.prepare(
      "UPDATE tracking_event_queue SET status = 'processing', attempt_count = attempt_count + 1, updated_at = ? WHERE id = ? AND status = 'pending'"
    ).bind(now, row.id).run().catch(() => null);
    if (!lease || Number(lease.meta && lease.meta.changes || 0) !== 1) continue;

    const attempt = Number(row.attempt_count || 0) + 1;
    let payload;
    let token = '';
    let response;
    let responseData = {};
    let errorCode = '';
    try {
      payload = await decryptTrackingPayload(row.encrypted_payload, env);

      // Re-check live profile, domain mapping, and event switches at retry time. A queued
      // event must not outlive an admin disable action or move to an unmapped hostname.
      let retryConfig = {};
      try { retryConfig = JSON.parse(row.config_json || '{}'); } catch (error) {}
      const retryHostname = cleanStr(payload.hostname, 253).toLowerCase().replace(/\.$/, '');
      const retryEvent = cleanStr(payload.eventName, 80);
      let domainEnabled = false;
      if (retryHostname) {
        const domainRow = await env.DB.prepare(
          'SELECT id FROM tracking_domains WHERE profile_id = ? AND hostname = ? AND enabled = 1 LIMIT 1'
        ).bind(row.profile_id, retryHostname).first();
        domainEnabled = !!domainRow;
      }
      const eventSwitches = retryConfig.events && typeof retryConfig.events === 'object' ? retryConfig.events : {};
      if (Number(row.profile_enabled) !== 1 || !domainEnabled || eventSwitches[retryEvent] === false) {
        const reason = Number(row.profile_enabled) !== 1 ? 'PROFILE_DISABLED' : (!domainEnabled ? 'DOMAIN_NOT_MAPPED' : 'EVENT_DISABLED');
        await env.DB.prepare("UPDATE tracking_event_queue SET status = 'dead', last_error_code = ?, updated_at = ? WHERE id = ?")
          .bind(reason, Math.floor(Date.now() / 1000), row.id).run();
        await releaseTrackingEvent(env, row.profile_id, row.provider, row.event_id);
        await logTrackingEvent(env, { profileId: row.profile_id, hostname: retryHostname, provider: row.provider,
          eventName: retryEvent, eventId: row.event_id, status: 'skipped', errorCode: reason });
        continue;
      }

      const ciphertext = row.provider === 'meta' ? row.meta_token_ciphertext : row.tiktok_token_ciphertext;
      token = await decryptTrackingToken(ciphertext, env);
      if (!token || typeof payload.body !== 'string' || payload.body.length > 180000) throw new Error('RETRY_PAYLOAD_INVALID');

      if (row.provider === 'meta') {
        if (!/^\d{6,40}$/.test(String(row.meta_pixel_id || ''))) throw new Error('META_PIXEL_NOT_CONFIGURED');
        const endpoint = 'https://graph.facebook.com/' + META_API_VERSION + '/' + encodeURIComponent(row.meta_pixel_id) + '/events?access_token=' + encodeURIComponent(token);
        response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload.body });
        try { responseData = await response.json(); } catch (error) {}
        if (response.ok && !responseData.error) errorCode = '';
        else errorCode = cleanStr(responseData.error && responseData.error.code || 'META_API_ERROR', 80);
      } else if (row.provider === 'tiktok') {
        if (!/^\d{6,40}$/.test(String(row.tiktok_pixel_id || ''))) throw new Error('TIKTOK_PIXEL_NOT_CONFIGURED');
        response = await fetch(TIKTOK_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Access-Token': token }, body: payload.body });
        try { responseData = await response.json(); } catch (error) {}
        if (response.ok && Number(responseData.code) === 0) errorCode = '';
        else errorCode = cleanStr(responseData.code || 'TIKTOK_API_ERROR', 80);
      } else {
        throw new Error('RETRY_PROVIDER_UNSUPPORTED');
      }
    } catch (error) {
      errorCode = cleanStr(error && error.message || 'RETRY_DELIVERY_ERROR', 80);
    }

    const ok = response ? response.ok && (row.provider === 'meta' ? !responseData.error : Number(responseData.code) === 0) : false;
    const retryable = !ok && (!response || response.status === 429 || response.status >= 500);
    const hostname = cleanStr(payload && payload.hostname, 253);
    const eventName = cleanStr(payload && payload.eventName, 80) || 'Unknown';
    const httpStatus = response ? response.status : null;

    if (ok) {
      await env.DB.prepare("UPDATE tracking_event_queue SET status = 'sent', last_error_code = NULL, updated_at = ? WHERE id = ?")
        .bind(Math.floor(Date.now() / 1000), row.id).run();
      await logTrackingEvent(env, { profileId: row.profile_id, hostname, provider: row.provider, eventName, eventId: row.event_id, status: 'sent', httpStatus });
    } else if (retryable && attempt < delays.length) {
      const retryAt = Math.floor(Date.now() / 1000) + delays[Math.min(attempt - 1, delays.length - 1)];
      await env.DB.prepare("UPDATE tracking_event_queue SET status = 'pending', next_attempt_at = ?, last_error_code = ?, updated_at = ? WHERE id = ?")
        .bind(retryAt, errorCode || 'RETRYABLE_ERROR', Math.floor(Date.now() / 1000), row.id).run();
      await logTrackingEvent(env, { profileId: row.profile_id, hostname, provider: row.provider, eventName, eventId: row.event_id, status: 'accepted', httpStatus, errorCode: 'RETRY_SCHEDULED' });
    } else {
      await env.DB.prepare("UPDATE tracking_event_queue SET status = 'dead', last_error_code = ?, updated_at = ? WHERE id = ?")
        .bind(errorCode || 'RETRY_EXHAUSTED', Math.floor(Date.now() / 1000), row.id).run();
      await releaseTrackingEvent(env, row.profile_id, row.provider, row.event_id);
      await logTrackingEvent(env, { profileId: row.profile_id, hostname, provider: row.provider, eventName, eventId: row.event_id, status: 'failed', httpStatus, errorCode: errorCode || 'RETRY_EXHAUSTED' });
    }
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/_ma/order') {
      return handleOrder(request, env, ctx);
    }
    if (path === '/_ma/order-status') {
      return handleOrderStatus(env, url);
    }
    if (path === '/_ma/chat-notify' && request.method === 'POST') {
      return handleChatNotify(request, env);
    }
    if (path === '/_ma/tg-hook' && request.method === 'POST') {
      return handleTelegramHook(request, env);
    }
    if (path === '/_ma/otp/send') {
      return handleOtpSend(request, env);
    }
    if (path === '/_ma/otp/verify') {
      return handleOtpVerify(request, env);
    }
    if (path === '/_ma/repeat') {
      return handleRepeatCheck(request, env, url);
    }
    if (path === '/_ma/advance' && request.method === 'GET') {
      return handleAdvanceStatus(env, url, env.ADMIN_API_URL || DEFAULT_ADMIN_API_URL);
    }
    if (path === '/_ma/advance/claim') {
      return handleAdvanceClaim(request, env, ctx, env.ADMIN_API_URL || DEFAULT_ADMIN_API_URL);
    }
    if (path === '/_ma/view') {
      return handleLiveView(request, env, url);
    }
    if (path === '/_ma/count') {
      return handleProductCount(request, env);
    }
    if (path === '/_ma/admin/product-stats' && request.method === 'GET') {
      return handleProductStats(request, env, url);
    }
    if (path === '/_ma/payment-settings' && request.method === 'GET') {
      return handlePaymentSettingsGet(env);
    }
    if (path === '/_ma/admin/order-settings' && request.method === 'GET') {
      return handleOrderSettingsGet(request, env, url);
    }
    if (path === '/_ma/admin/order-settings' && request.method === 'POST') {
      return handleOrderSettingsPost(request, env);
    }
    if (path === '/_ma/admin/fraud') {
      return handleFraudAdmin(request, env, (e, t, d) => verifyAdminToken(e, t, Object.assign({ permission: 'orders.manage' }, d || {})));
    }
    if (path === '/_ma/admin/tracking') {
      return handleTrackingAdmin(request, env, url, verifyAdminToken);
    }
    if (path === '/_ma/admin/settings' && request.method === 'GET') {
      return handleAdminSettingsGet(request, env, url);
    }
    if (path === '/_ma/admin/settings' && request.method === 'POST') {
      return handleAdminSettingsPost(request, env);
    }
    if (path.startsWith('/_ma/')) {
      return handleEvent(request, env, ctx, url);
    }

    // Landing page order submit: same safety net as the main site (save first, retry later).
    if (url.hostname === 'shop.muslimabaya.com' && path === '/api/order' && request.method === 'POST') {
      return handleLandingOrder(request, env, ctx);
    }
    // Landing pages (shop. and luluatunnoor.muslimabaya.com, Cloudflare Pages): add the server-side relay
    // script to HTML. Everything else (e.g. luluatunnoor's own /api/order) passes straight to Pages unchanged.
    if (LANDING_HOSTS.includes(url.hostname)) {
      return serveLanding(request, env);
    }

    // ---------- original behaviour (unchanged) ----------
    const cookieHeader = request.headers.get('Cookie') || '';
    const cookies = {};
    cookieHeader.split(';').forEach((c) => { const idx = c.indexOf('='); if (idx > -1) { const k = c.slice(0, idx).trim(); const v = c.slice(idx + 1).trim(); if (k) cookies[k] = v; } });
    const setCookies = [];
    const twoYears = 63072000;
    const fbcMaxAgeSeconds = 90 * 24 * 60 * 60;
    const cookieDomain = ALLOWED_HOSTS.includes(url.hostname.toLowerCase()) ? '; Domain=.muslimabaya.com' : '';
    function ensureCookie(name, value) { setCookies.push(name + '=' + value + '; Max-Age=' + twoYears + '; Path=/' + cookieDomain + '; Secure; SameSite=Lax'); }
    if (path === '/gtm.js' && !validVisitorId(cookies['_ma_vid'])) {
      setCookies.push('_ma_vid=' + newVisitorId() + '; Max-Age=31536000; Path=/' + cookieDomain + '; Secure; SameSite=Lax');
    }
    let fbp = cookies['_fbp'];
    if (!fbp) { fbp = 'fb.1.' + Date.now() + '.' + Math.floor(Math.random() * 10000000000); }
    ensureCookie('_fbp', fbp);
    const existingFbc = validMetaFbc(cookies['_fbc']);
    const fbc = resolveMetaFbc(cookies['_fbc'], url.searchParams.get('fbclid'));
    if (fbc !== existingFbc || (!existingFbc && cookies['_fbc'])) {
      if (cookies['_fbc']) {
        const expired = '; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/';
        setCookies.push('_fbc=' + expired + '; Secure; SameSite=Lax');
        if (cookieDomain) setCookies.push('_fbc=' + expired + cookieDomain + '; Secure; SameSite=Lax');
      }
      if (fbc) setCookies.push('_fbc=' + encodeURIComponent(fbc) + '; Max-Age=' + fbcMaxAgeSeconds + '; Path=/' + cookieDomain + '; Secure; SameSite=Lax');
    }
    let resp;
    if (path === '/gtm.js') {
      const mappedBrowserProfile = await resolveTrackingProfile(url.hostname, env);
      if (!ALLOWED_HOSTS.includes(url.hostname.toLowerCase()) && !mappedBrowserProfile) return new Response('Forbidden', { status: 403 });
      const gtmUrl = 'https://www.googletagmanager.com/gtm.js' + url.search;
      const upstream = await fetch(gtmUrl, { headers: { 'User-Agent': request.headers.get('User-Agent') || '' } });
      let body = await upstream.text();
      // Admin-managed pixel IDs (see handleAdminSettingsPost above): rewrite every occurrence of
      // the GTM container's built-in Meta/TikTok pixel init calls to the currently saved ID, so
      // the admin panel's "save" is the one place that changes the live pixel — no GTM edit, no
      // redeploy. If nothing has been saved yet, the container's own hardcoded ID passes through
      // unchanged (the regexes just rewrite digits-for-digits, same length rules as isLikelyPixelId).
      const [legacyMetaOverride, legacyTiktokOverride, metaOff] = await Promise.all([
        getSiteSetting(env, 'meta_pixel_id'),
        getSiteSetting(env, 'tiktok_pixel_id'),
        metaTrackingOff(env)
      ]);
      // Mapped domains must never inherit another profile's global Pixel IDs.
      const metaOverride = mappedBrowserProfile
        ? (mappedBrowserProfile.metaPixelId || '000000000000000000')
        : legacyMetaOverride;
      const tiktokOverride = mappedBrowserProfile
        ? (mappedBrowserProfile.tiktokPixelId || '000000000000000000')
        : legacyTiktokOverride;
      if (metaOverride) {
        body = body
          .replace(/(fbq\(\s*"init"\s*,\s*")(\d+)(")/g, '$1' + metaOverride + '$3')
          .replace(/(fbq\(\s*"set"\s*,\s*"agent"\s*,\s*"gtmss"\s*,\s*")(\d+)(")/g, '$1' + metaOverride + '$3')
          .replace(/(facebook\.com\/tr\?id=)(\d+)/g, '$1' + metaOverride);
      }
      if (tiktokOverride) {
        body = body.split(TIKTOK_PIXEL_ID).join(tiktokOverride);
      }
      if (metaOff && !mappedBrowserProfile) body = META_OFF_JS + body;
      resp = new Response(body, upstream);
      resp.headers.set('Cache-Control', mappedBrowserProfile ? 'private, max-age=60' : 'public, max-age=300');
      if (mappedBrowserProfile) resp.headers.set('Vary', 'Host');
      resp.headers.set('Content-Type', 'application/javascript; charset=utf-8');
    } else if (path === '/gtag/js') {
      const gtagUrl = 'https://www.googletagmanager.com/gtag/js' + url.search;
      const upstream = await fetch(gtagUrl);
      resp = new Response(upstream.body, upstream);
    } else if (path === '/health') {
      resp = new Response(JSON.stringify({ ok: true, service: 'ma-track' }), { headers: { 'Content-Type': 'application/json' } });
    } else {
      resp = new Response('Not found', { status: 404 });
    }
    resp = new Response(resp.body, resp);
    for (const c of setCookies) { resp.headers.append('Set-Cookie', c); }
    resp.headers.set('Access-Control-Allow-Origin', 'https://muslimabaya.com');
    return resp;
  },

  // Cron trigger: deliver queued orders that could not reach the Apps Script yet.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(processOrderQueue(env));
    if (!env.IS_PREVIEW) ctx.waitUntil(syncCustomerRules(env, env.ADMIN_API_URL || DEFAULT_ADMIN_API_URL).catch((e) => console.log('customer_rules_sync_error', String(e).slice(0, 200))));
    if (!env.IS_PREVIEW) ctx.waitUntil(ensureTelegramHook(env).catch((e) => console.log('tg_hook_setup_error', String(e))));
    ctx.waitUntil(processTrackingRetryQueue(env));
    // Reliable clock for the website's scheduled jobs (sale start/end and scheduled-publish rebuilds, daily SEO
    // audit): /api/cron-tick decides what is due. Separate from the order queue; a failure here changes nothing else.
    if (!env.IS_PREVIEW) ctx.waitUntil(fetch('https://muslimabaya.com/api/cron-tick', { method: 'POST', headers: { 'User-Agent': 'MuslimAbaya-Worker-Cron' } }).catch(() => {}));
    // Tracking diagnostics use bounded retention; missing migration is intentionally non-fatal.
    if (env.DB) {
      const now = Math.floor(Date.now() / 1000);
      ctx.waitUntil(Promise.all([
        env.DB.prepare('DELETE FROM tracking_event_dedup WHERE expires_at <= ?').bind(now).run().catch(() => {}),
        env.DB.prepare('DELETE FROM tracking_event_log WHERE created_at < ?').bind(now - 90 * 86400).run().catch(() => {}),
        env.DB.prepare("DELETE FROM tracking_event_queue WHERE status IN ('sent', 'dead') AND updated_at < ?").bind(now - 30 * 86400).run().catch(() => {})
      ]));
    }
  }
};

// ---------------- Order safety net (added 2026-10-23) ----------------
// Checkout posts the order here instead of straight to the Apps Script. The order is
// saved in D1 first, then forwarded. If Google fails (error page, timeout, overload),
// the order stays queued and the cron retries it until the sheet accepts it, so a
// Google outage can no longer silently lose an order.
// D1 binding: DB. Optional secrets for alerts: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
// IP tracking & blocking (2026-10-24): every order attempt's IP is logged in order_ip_log and an
// order from a blocked IP (blocked_ips, managed from the admin order page) is refused. Schema:
// cloudflare-worker/schema-ip.sql. Any D1 error in this part lets the order through unchanged.

const ORDER_HOSTS = ['muslimabaya.com', 'www.muslimabaya.com'];
const ORDER_TARGET_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;
const ORDER_EVENT_ID_RE = /^[A-Za-z0-9_.:-]{1,100}$/;
const ORDER_TIMEOUT_MS = 90000;
const ORDER_MAX_ATTEMPTS = 12;
const QUEUE_CLAIM_MS = 5 * 60 * 1000;
const QUEUE_LATE_ALERT_AT = 4;
// How long a website order waits for the Apps Script before the customer is told "Success" (the rest runs in the background).
const FAST_ORDER_WAIT_MS = 1500;
const ORDER_MAX_PAYLOAD = 200000;

function textOut(body, status, extra) {
  const h = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' };
  if (extra) for (const k in extra) h[k] = extra[k];
  return new Response(body, { status: status || 200, headers: h });
}

function pairsToForm(pairs) {
  const fd = new FormData();
  for (const [k, v] of pairs) fd.append(k, v);
  return fd;
}

function pairValue(pairs, key) {
  const p = pairs.find((x) => x[0] === key);
  return p ? String(p[1]) : '';
}

// Returns {kind:'success'|'rejected'|'duplicate'|'transient', text, orderId}
async function forwardOrder(target, pairs) {
  pairs = withPreferredOrderId(pairs);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ORDER_TIMEOUT_MS);
  try {
    // Apps Script answers the POST with a 302 to script.googleusercontent.com, which must be
    // fetched with GET (as browsers do). Following it with POST makes Google return 400.
    let res = await fetch(target, { method: 'POST', body: pairsToForm(pairs), redirect: 'manual', signal: ctrl.signal });
    const loc = res.headers.get('Location');
    if (res.status >= 300 && res.status < 400 && loc) {
      res = await fetch(new URL(loc, target).toString(), { method: 'GET', redirect: 'follow', signal: ctrl.signal });
    }
    const text = String(await res.text() || '').trim();
    if (text.indexOf('Success') === 0) {
      const orderId = text.indexOf('|') !== -1 ? text.split('|')[1].trim() : '';
      return { kind: 'success', text, orderId };
    }
    if (text.indexOf('Error|') === 0) {
      if (text.indexOf('DUPLICATE_ORDER') !== -1) return { kind: 'duplicate', text };
      return { kind: 'rejected', text };
    }
    return { kind: 'transient', text: 'HTTP ' + res.status + ' ' + text.slice(0, 200) };
  } catch (e) {
    return { kind: 'transient', text: 'FETCH ' + String(e && e.name === 'AbortError' ? 'TIMEOUT' : e).slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}

// The Apps Script writes the row in the first seconds but answers only after alerts, photos and courier checks
// (8–28 s, sometimes longer). Cloudflare cancels waitUntil() work 30 s after the response, so a later answer was
// lost and the order stayed "sending" until the cron repeated it. This asks the script directly whether the order
// is saved: {state: 'saved'|'working'|'none'|'unknown', orderId}. Read-only (orderSavedCheck_ in Code.gs).
const SAVED_CHECK_GAPS_MS = [18000, 7000];
const SAVED_CHECK_STALE_MS = 60 * 1000;
async function askOrderSaved(target, pairs) {
  if (!ORDER_TARGET_RE.test(String(target || ''))) return { state: 'unknown' };
  try {
    const signal = AbortSignal.timeout(6000);
    const body = pairsToForm([['RecordType', 'OrderSavedCheck'], ['EventID', pairValue(pairs, 'EventID')], ['Phone', pairValue(pairs, 'Phone')]]);
    let res = await fetch(target, { method: 'POST', body, redirect: 'manual', signal });
    const loc = res.headers.get('Location');
    if (res.status >= 300 && res.status < 400 && loc) res = await fetch(new URL(loc, target).toString(), { method: 'GET', redirect: 'follow', signal });
    const r = JSON.parse(await res.text());
    if (!r || r.ok !== true) return { state: 'unknown' };
    if (r.state === 'saved') return /^MA-[\d-]{6,30}$/.test(String(r.orderId)) ? { state: 'saved', orderId: String(r.orderId) } : { state: 'unknown' };
    return { state: r.state === 'working' || r.state === 'none' ? r.state : 'unknown' };
  } catch (e) { return { state: 'unknown' }; }
}
const savedResult = (orderId) => ({ kind: 'success', text: 'Success|' + orderId, orderId });

/** The order's own answer, or "saved" from askOrderSaved when that is known first. */
export async function orderOutcome(target, pairs, forwarding, gaps = SAVED_CHECK_GAPS_MS) {
  let answered = false;
  const answer = forwarding.then((r) => { answered = true; return r; });
  const check = async () => {
    for (const ms of gaps) {
      let timer;
      await Promise.race([answer, new Promise((resolve) => { timer = setTimeout(resolve, ms); })]);
      clearTimeout(timer);
      if (answered) break;
      const r = await askOrderSaved(target, pairs);
      if (r.state === 'saved') return savedResult(r.orderId);
    }
    return answer;
  };
  return Promise.race([answer, check()]);
}

function backoffMs(attempts) {
  return Math.min(Math.pow(2, attempts), 60) * 60 * 1000; // 2,4,8,...,60 minutes
}

async function sendAlert(env, text, pairs) {
  console.log('order_alert', text.slice(0, 500));
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  try {
    await fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: text.slice(0, 3500) })
    });
  } catch (e) { console.log('telegram_error', String(e)); }
  if (Array.isArray(pairs)) await sendOrderPhotos(env, pairs);
}

// Product id -> absolute photo URL from the live catalog file (same parsing as Apps Script).
export function parseCatalogImages(text) {
  const map = {};
  const blocks = String(text || '').split(/\bid:\s*"/);
  for (let i = 1; i < blocks.length; i++) {
    const id = blocks[i].slice(0, blocks[i].indexOf('"'));
    const m = /\bimage:\s*"([^"]+)"/.exec(blocks[i]);
    if (!id || !m || map[id]) continue;
    let url = m[1].trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://muslimabaya.com' + (url.startsWith('/') ? '' : '/') + url;
    try { url = encodeURI(decodeURI(url)); } catch (e) {}
    map[id] = url;
  }
  return map;
}

function photoColorKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, '-').replace(/^-|-$/g, '');
}

// Product id -> { colors: { colour key: absolute photo URL }, multi } from the live catalog file.
export function parseCatalogColorImages(text) {
  const map = {};
  const blocks = String(text || '').split(/\bid:\s*"/);
  for (let i = 1; i < blocks.length; i++) {
    const id = blocks[i].slice(0, blocks[i].indexOf('"'));
    if (!id || map[id]) continue;
    let rows = [];
    const cv = /^\s*colorVariants:\s*(\[.*\]),?\s*$/m.exec(blocks[i]);
    if (cv) { try { rows = JSON.parse(cv[1]) || []; } catch (e) { rows = []; } }
    const label = /^\s*colorLabel:\s*"([^"]*)"/m.exec(blocks[i]);
    const colors = {};
    for (const row of rows) {
      if (!row || !row.image) continue;
      let url = String(row.image).trim();
      if (!/^https?:\/\//i.test(url)) url = 'https://muslimabaya.com' + (url.startsWith('/') ? '' : '/') + url;
      try { url = encodeURI(decodeURI(url)); } catch (e) {}
      for (const name of [row.color, row.colorLabel]) { const key = photoColorKey(name); if (key && !colors[key]) colors[key] = url; }
    }
    map[id] = { colors, multi: rows.length > 1 || (!!label && label[1].split(/[,;|]/).filter((x) => x.trim()).length > 1) };
  }
  return map;
}

// The photo of the piece the customer chose: the bag line's own photo (Image_N, store photos only), else the
// chosen colour's photo, else the main photo (exact: false when the product has several colours).
export function orderLinePhoto(item, lineImage, images, colorImages) {
  const own = String(lineImage || '').trim();
  if (/^https:\/\/((images|www)\.)?muslimabaya\.com\/\S+$/i.test(own)) return { url: own, exact: true };
  const id = String((item && item.id) || '');
  const entry = colorImages[id];
  const byColor = entry && entry.colors[photoColorKey(item.color)];
  if (byColor) return { url: byColor, exact: true };
  return { url: images[id] || '', exact: !(entry && entry.multi) };
}

// One photo per ordered product (max 10), in the chosen colour, after an order alert, so the owner can see what was ordered.
// Falls back to a text line with the product link if Telegram refuses the photo. Never throws.
async function sendOrderPhotos(env, pairs) {
  try {
    let cart = [];
    try { cart = JSON.parse(String(pairValue(pairs, 'CartJSON') || '[]')); } catch (e) { cart = []; }
    const items = (Array.isArray(cart) ? cart : []).map((it, index) => ({ it, lineImage: pairValue(pairs, 'Image_' + (index + 1)) }))
      .filter((x) => x.it && (x.it.id || x.it.name)).slice(0, 10);
    if (!items.length) return;
    let images = {}, colorImages = {};
    try {
      const res = await fetch('https://muslimabaya.com/category-products.js', { cf: { cacheTtl: 3600, cacheEverything: true } });
      if (res.ok) { const text = await res.text(); images = parseCatalogImages(text); colorImages = parseCatalogColorImages(text); }
    } catch (e) { images = {}; colorImages = {}; }
    const api = 'https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN;
    for (let i = 0; i < items.length; i++) {
      const it = items[i].it;
      const picked = orderLinePhoto(it, items[i].lineImage, images, colorImages);
      const link = it.id ? 'https://muslimabaya.com/product/' + encodeURIComponent(String(it.id)) : '';
      const caption = '🛍️ পণ্য ' + (i + 1) + '/' + items.length + '\n' + String(it.name || it.id || '').slice(0, 200) +
        (it.productType ? '\nধরন: ' + String(it.productType).slice(0, 80) : '') +
        (it.color ? '\nরং: ' + it.color : '') + (it.size ? '\nসাইজ: ' + String(it.size).slice(0, 200) : '') +
        '\nপরিমাণ: ' + (Number(it.qty) || 1) + (Number(it.price) > 0 ? '\nদাম: ৳' + Math.round(Number(it.price)) : '') + (picked.url && !picked.exact ? '\n⚠️ এই রঙের আলাদা ছবি নেই, এটি পণ্যের মূল ছবি' : '') + (link ? '\n' + link : '');
      const photo = picked.url;
      let ok = false;
      if (photo) ok = !!(await tgSendImage(api, env.TELEGRAM_CHAT_ID, photo, caption));
      if (!ok && link) {
        try {
          await fetch(api + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: caption }) });
        } catch (e) {}
      }
    }
  } catch (e) { console.log('telegram_photo_error', String(e)); }
}

export function orderSummary(row) {
  // Everything the owner needs to call the customer and enter the order by hand, without opening D1.
  let pairs = row.pairs || null;
  if (!pairs && row.payload) pairs = decodeOrderPayload(row.payload, row.event_id).pairs;
  const get = (k) => (Array.isArray(pairs) ? String(pairValue(pairs, k) || '') : '').trim();
  let sizes = '';
  try {
    const cart = JSON.parse(get('CartJSON') || '[]');
    if (Array.isArray(cart)) sizes = cart.map((it) => [it && it.productType, it && it.size].map((x) => String(x || '').trim()).filter(Boolean).join(' · ')).filter(Boolean).join(' | ');
  } catch (e) { sizes = ''; }
  const lines = ['নাম: ' + (row.name || get('Name')), 'ফোন: ' + (row.phone || get('Phone'))];
  const address = get('Address'), district = get('District') || get('Thana');
  if (address) lines.push('ঠিকানা: ' + address.slice(0, 300) + (district ? ' (' + district + ')' : ''));
  const design = get('Design');
  if (design) lines.push('পণ্য: ' + design.slice(0, 400));
  if (sizes) lines.push('সাইজ: ' + sizes.slice(0, 300));
  const pay = get('PaymentMethod'), note = get('SpecialNotes');
  if (pay) lines.push('পেমেন্ট: ' + pay);
  if (note) lines.push('নোট: ' + note.slice(0, 200));
  lines.push('মোট: ৳' + (row.total || get('Total')));
  lines.push('EventID: ' + row.event_id);
  return lines.join('\n');
}

function orderSummaryFromPairs(eventId, pairs) {
  return orderSummary({ event_id: eventId, name: pairValue(pairs, 'Name'), phone: pairValue(pairs, 'Phone'), total: pairValue(pairs, 'Total'), pairs });
}

// A queued order is retried minutes or hours later, but Apps Script refuses an order whose page
// timestamp (SiteTs) is older than 30 minutes (EXPIRED, an anti-bot check). The Worker already accepted
// this order when it was fresh, so a retry carries a fresh SiteTs instead of losing the order.
/**
 * The hidden trap field "_hp" is only a hint, never a reason to lose an order: phone autofill (Facebook's in-app
 * browser) can put the customer's own name in it, and the Apps Script then refused a real order as SPAM.
 * It is always sent on empty. A value the customer did not type elsewhere in the form is written in the note,
 * so the owner checks that order by phone.
 */
export const TRAP_NOTE = '⚠ যাচাই করুন: ফর্মের লুকানো ঘর ভরা ছিল (বট হতে পারে)।';
export function clearTrapField(pairs) {
  const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const trap = norm(((pairs || []).find(([k]) => k === '_hp') || [])[1]);
  if (!trap) return pairs;
  const typed = ['Name', 'Phone', 'Address', 'Email'].map((key) => norm(((pairs || []).find(([k]) => k === key) || [])[1])).filter(Boolean);
  const autofill = typed.some((v) => v === trap || (trap.length >= 3 && v.indexOf(trap) !== -1));
  let noted = false;
  const out = pairs.map(([k, v]) => {
    if (k === '_hp') return [k, ''];
    if (k === 'SpecialNotes' && !autofill && !noted) { noted = true; return [k, v ? v + '\n' + TRAP_NOTE : TRAP_NOTE]; }
    return [k, v];
  });
  if (!autofill && !noted) out.push(['SpecialNotes', TRAP_NOTE]);
  return out;
}

export function refreshSiteTsForRetry(pairs, now) {
  const ts = String((now || Date.now()) - 5000);
  let found = false;
  const out = (pairs || []).map(([k, v]) => { if (k === 'SiteTs') { found = true; return [k, ts]; } return [k, v]; });
  if (!found) out.push(['SiteTs', ts]);
  return out;
}

function scoreWorkerOrderRisk(signals) {
  return scoreFraudRisk(signals);
}

async function assessWorkerOrderRisk(env, eventId, ip, phoneRaw, now, deviceHash) {
  const phone = localPhone(phoneRaw);
  const signals = { samePhoneAttempts10m: 0, ipAttempts30m: 0, distinctPhones30m: 0, sameDeviceAttempts24h: 0 };
  try {
    if (phone) {
      const own = await env.DB.prepare("SELECT COUNT(*) AS n FROM order_ip_log WHERE phone = ? AND created_at >= ? AND event_id <> ? AND outcome <> 'blocked'")
        .bind(phone, now - 10 * 60 * 1000, eventId).first();
      signals.samePhoneAttempts10m = Number(own && own.n) || 0;
    }
    if (ip) {
      const shared = await env.DB.prepare("SELECT COUNT(*) AS n, COUNT(DISTINCT NULLIF(phone, '')) AS phones FROM order_ip_log WHERE ip = ? AND created_at >= ? AND event_id <> ? AND outcome <> 'blocked'")
        .bind(ip, now - 30 * 60 * 1000, eventId).first();
      signals.ipAttempts30m = Number(shared && shared.n) || 0;
      signals.distinctPhones30m = Number(shared && shared.phones) || 0;
    }
  } catch (e) {
    // Risk telemetry is best-effort: a D1 issue must never prevent a customer order.
    console.log('order_risk_query_error', String(e).slice(0, 200));
  }
  if (deviceHash) {
    try {
      const device = await env.DB.prepare('SELECT COUNT(*) AS n FROM device_order_log WHERE device_hash = ? AND created_at >= ? AND event_id <> ?')
        .bind(deviceHash, now - 24 * 60 * 60 * 1000, eventId).first();
      signals.sameDeviceAttempts24h = Number(device && device.n) || 0;
    } catch (e) { console.log('device_risk_query_error', String(e).slice(0, 160)); }
  }
  return Object.assign(scoreWorkerOrderRisk(signals), signals);
}

function encodeOrderPayload(pairs, risk, riskEventId) {
  return JSON.stringify({ version: 2, pairs: withPreferredOrderId(pairs), risk: risk || null, riskEventId: riskEventId || '' });
}

function decodeOrderPayload(raw, fallbackEventId) {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return { pairs: parsed, risk: null, riskEventId: fallbackEventId || '' };
    if (parsed && Array.isArray(parsed.pairs)) return {
      pairs: parsed.pairs,
      risk: parsed.risk || null,
      riskEventId: parsed.riskEventId || fallbackEventId || ''
    };
  } catch (e) {}
  return { pairs: null, risk: null, riskEventId: fallbackEventId || '' };
}

// Result of the paid WhatsApp OTP, kept with the order: PhoneCheck for the owner's alert, and a note when not verified.
export const UNVERIFIED_NOTE = '⚠ ফোন যাচাই হয়নি (WhatsApp কোড দেওয়া হয়নি)।';
export function markPhoneCheck(pairs, verified) {
  const out = pairs.filter(([k]) => k !== 'PhoneCheck').map(([k, v]) => [k, v]);
  out.push(['PhoneCheck', verified ? 'verified' : 'unverified']);
  if (verified) return out;
  const note = out.find(([k]) => k === 'SpecialNotes');
  if (!note) out.push(['SpecialNotes', UNVERIFIED_NOTE]);
  else if (String(note[1]).indexOf(UNVERIFIED_NOTE) === -1) note[1] = note[1] ? note[1] + '\n' + UNVERIFIED_NOTE : UNVERIFIED_NOTE;
  return out;
}
function phoneCheckLine(pairs) {
  if (pairValue(pairs, 'PhoneCheck') === 'verified') return '✅ ফোন WhatsApp OTP দিয়ে যাচাই হয়েছে।\n';
  const phone = localPhone(pairValue(pairs, 'Phone'));
  return '📵 ফোন যাচাই হয়নি — কনফার্মের আগে কল বা WhatsApp করুন।\n' + (phone ? 'https://wa.me/' + toWhatsAppPhone(phone) + '\n' : '');
}

function workerRiskAlert(env, eventId, pairs, risk, orderId) {
  if (!risk || risk.level === 'low') return;
  const label = risk.level === 'high' ? 'উচ্চ' : 'রিভিউ';
  const reason = (risk.reasons || []).join(' · ') || 'অল্প সময়ে একাধিক অর্ডার-চেষ্টা';
  return sendAlert(env, '⚠️ অর্ডারটি ম্যানুয়াল রিভিউ করুন (Worker ঝুঁকি ' + label + ', ' + risk.score + '/100)।\n' +
    'Order ID: ' + (orderId || 'পাওয়া যায়নি') + '\n' + reason + '\n' + phoneCheckLine(pairs) + orderSummaryFromPairs(eventId, pairs));
}

/**
 * Repeat-customer check for the checkout page: as soon as a valid phone is typed, the page asks
 * whether that number has a past non-blocked order (last 180 days, same window as order_ip_log's
 * retention) and shows a small "স্বাগতম, আবার এসেছেন" note if so. Returns only a boolean — no name,
 * no order count, no history — so this cannot be used to enumerate anything about a phone number
 * beyond "has ordered here before".
 */
async function handleRepeatCheck(request, env, url) {
  if (request.method !== 'GET') return textOut('Method not allowed', 405, { Allow: 'GET' });
  const srcHost = hostOf(request.headers.get('Origin') || '') || hostOf(request.headers.get('Referer') || '');
  if (srcHost && !ORDER_HOSTS.includes(srcHost)) return textOut('Forbidden', 403);
  if (!env.DB) return jsonText({ ok: true, repeat: false });
  const phone = rulePhone(url.searchParams.get('phone') || '');
  if (!phone) return jsonText({ ok: true, repeat: false });
  try {
    const row = await env.DB.prepare("SELECT 1 AS x FROM order_ip_log WHERE phone = ? AND outcome <> 'blocked' LIMIT 1").bind(phone).first();
    const pay = await advanceFor(env, phone);
    return jsonText(Object.assign({ ok: true, repeat: !!row }, pay.advance ? pay : {}));
  } catch (e) {
    console.log('repeat_check_error', String(e).slice(0, 150));
    return jsonText({ ok: true, repeat: false });
  }
}

function jsonText(obj) {
  return new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// আসল "এই মুহূর্তে X জন দেখছেন" কাউন্টার — কোনো বানানো/র‍্যান্ডম সংখ্যা না।
// প্রোডাক্ট পেজ খোলা থাকলে ব্রাউজার প্রতি ~25s এ একটা heartbeat পাঠায়; সেশন আইডি
// sessionStorage-এ থাকা একটা র‍্যান্ডম আইডি মাত্র, কোনো ব্যক্তিগত তথ্য না।
const VIEW_ACTIVE_MS = 90 * 1000;
const VIEW_STALE_MS = 10 * 60 * 1000;
const VIEW_ID_RE = /^[A-Za-z0-9_.-]{1,80}$/;

async function handleLiveView(request, env, url) {
  if (request.method !== 'POST') return textOut('Method not allowed', 405, { Allow: 'POST' });
  const srcHost = hostOf(request.headers.get('Origin') || '') || hostOf(request.headers.get('Referer') || '');
  if (srcHost && !ORDER_HOSTS.includes(srcHost)) return textOut('Forbidden', 403);
  if (!env.DB) return jsonText({ ok: true, viewing: 0 });
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return jsonText({ ok: true, viewing: 0 });
  }
  const productId = String((body && body.productId) || '').slice(0, 80);
  const sessionId = String((body && body.sessionId) || '').slice(0, 80);
  if (!VIEW_ID_RE.test(productId) || !VIEW_ID_RE.test(sessionId)) {
    return jsonText({ ok: true, viewing: 0 });
  }
  const now = Date.now();
  try {
    await env.DB.prepare(
      'INSERT INTO product_live_views (session_id, product_id, last_seen) VALUES (?, ?, ?) ' +
      'ON CONFLICT(session_id, product_id) DO UPDATE SET last_seen = excluded.last_seen'
    ).bind(sessionId, productId, now).run();
    // আলাদা cron ছাড়াই টেবিল ছোট রাখতে, সুযোগ পেলে পুরনো রো মুছে ফেলা হচ্ছে।
    await env.DB.prepare('DELETE FROM product_live_views WHERE last_seen < ?').bind(now - VIEW_STALE_MS).run();
    const row = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM product_live_views WHERE product_id = ? AND last_seen >= ?'
    ).bind(productId, now - VIEW_ACTIVE_MS).first();
    return jsonText({ ok: true, viewing: (row && row.n) || 0 });
  } catch (e) {
    console.log('live_view_error', String(e).slice(0, 150));
    return jsonText({ ok: true, viewing: 0 });
  }
}

// ---------------- Product views and cart adds (Admin → Reports → Product) ----------------
// One number per product per Bangladesh day. No visitor, IP or session is stored.
const PRODUCT_DAILY_SQL = 'CREATE TABLE IF NOT EXISTS product_daily (day TEXT NOT NULL, product_id TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, carts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, product_id))';
const dhakaDay = (ms) => new Date(ms + 6 * 3600000).toISOString().slice(0, 10);
async function handleProductCount(request, env) {
  if (request.method !== 'POST') return textOut('Method not allowed', 405, { Allow: 'POST' });
  const srcHost = hostOf(request.headers.get('Origin') || '') || hostOf(request.headers.get('Referer') || '');
  if (!ORDER_HOSTS.includes(srcHost) && srcHost !== 'shop.muslimabaya.com') return textOut('Forbidden', 403);
  if (!env.DB || /bot|crawl|spider|headless|lighthouse/i.test(request.headers.get('User-Agent') || '')) return noContent();
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 2000)); } catch (e) { return textOut('Bad request', 400); }
  const id = String((body && body.id) || '');
  const kind = body && body.kind;
  if (!VIEW_ID_RE.test(id) || (kind !== 'view' && kind !== 'cart')) return textOut('Bad request', 400);
  const add = () => env.DB.prepare(
    'INSERT INTO product_daily (day, product_id, views, carts) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(day, product_id) DO UPDATE SET views = views + excluded.views, carts = carts + excluded.carts'
  ).bind(dhakaDay(Date.now()), id, kind === 'view' ? 1 : 0, kind === 'cart' ? 1 : 0).run();
  try { await add(); }
  catch (e) {
    // First use: the table does not exist yet.
    try { await env.DB.prepare(PRODUCT_DAILY_SQL).run(); await add(); }
    catch (e2) { console.log('product_count_error', String(e2).slice(0, 150)); }
  }
  return noContent();
}
async function handleProductStats(request, env, url) {
  const admin = await verifyAdminToken(env, url.searchParams.get('token') || '', { permission: 'reports.view' });
  { const denied = adminDenied(admin); if (denied) return denied; }
  const from = url.searchParams.get('from') || '';
  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) return json({ ok: false, error: 'INVALID_DATE' }, 400);
  try {
    await env.DB.prepare(PRODUCT_DAILY_SQL).run();
    const first = await env.DB.prepare('SELECT MIN(day) AS d FROM product_daily').first();
    const rows = await env.DB.prepare('SELECT product_id, SUM(views) AS views, SUM(carts) AS carts FROM product_daily WHERE day >= ? GROUP BY product_id ORDER BY views DESC LIMIT 1000').bind(from).all();
    const products = {};
    for (const r of rows.results || []) products[r.product_id] = { views: r.views, carts: r.carts };
    return json({ ok: true, since: (first && first.d) || '', products });
  } catch (e) { return json({ ok: false, error: 'STATS_UNAVAILABLE' }, 503); }
}

async function handleOrder(request, env, ctx) {
  if (request.method !== 'POST') return textOut('Method not allowed', 405, { Allow: 'POST' });
  const srcHost = hostOf(request.headers.get('Origin') || '') || hostOf(request.headers.get('Referer') || '');
  if (!ORDER_HOSTS.includes(srcHost)) return textOut('Forbidden', 403);
  if (!env.DB) return textOut('Order queue unavailable', 503);

  let form;
  try { form = await request.formData(); } catch (e) { return textOut('Bad request', 400); }
  const target = String(form.get('_ma_target') || '');
  if (!ORDER_TARGET_RE.test(target)) return textOut('Bad request', 400);
  let pairs = [];
  for (const [k, v] of form.entries()) if (k !== '_ma_target' && k !== 'ClientIP' && typeof v === 'string') pairs.push([k, v]);
  pairs = clearTrapField(pairs);
  // The OTP fields and PhoneCheck are read or set here only, never passed on from the browser.
  const otpUi = pairValue(pairs, 'OtpUi'), otpToken = pairValue(pairs, 'OtpToken'), otpSkip = pairValue(pairs, 'OtpSkip');
  pairs = pairs.filter(([k]) => !['OtpUi', 'OtpToken', 'OtpSkip', 'PhoneCheck'].includes(k));
  const taken = takeLanding(pairs); // which landing page and ad: kept beside the order, never sent to the sheet
  pairs = taken.pairs;
  if (pairValue(pairs, 'RecordType') !== 'Order') return textOut('Bad request', 400);
  // Server-side tracking: the shopper's IP is only known here, so pass it on for the
  // confirmed-order Purchase event (Meta client_ip_address / TikTok context.ip).
  // A ClientIP sent by the browser is dropped above, so it cannot be spoofed.
  const shopperIp = String(request.headers.get('CF-Connecting-IP') || '').trim();
  if (/^[0-9A-Fa-f:.]{3,45}$/.test(shopperIp)) pairs.push(['ClientIP', shopperIp]);
  const eventId = pairValue(pairs, 'EventID');
  if (!ORDER_EVENT_ID_RE.test(eventId)) return textOut('Bad request', 400);
  const payload = JSON.stringify(pairs);
  if (payload.length > ORDER_MAX_PAYLOAD) return textOut('Payload too large', 413);

  const now = Date.now();
  const orderSettings = await readOrderSettings(env);
  const plan = resolvePaymentPlan(orderSettings, pairValue(pairs, 'PaymentPlan'), pairValue(pairs, 'PaymentMethod'));
  if (!plan) return textOut('Error|' + PAYMENT_PLAN_CHANGED_MESSAGE);
  const device = await resolveDeviceToken(request, env, now);
  const existing = await env.DB.prepare('SELECT status, attempts, order_id, last_response FROM order_inbox WHERE event_id = ?').bind(eventId).first();
  if (existing && existing.status === 'saved') {
    return withDeviceCookie(textOut(existing.last_response && existing.last_response.indexOf('Success') === 0 ? existing.last_response : 'Success|' + (existing.order_id || '')), device);
  }
  const ipInfo = clientIpInfo(request);
  const ipBlock = await findIpBlock(env, ipInfo.ip, now);
  if (ipBlock) {
    const alertNeeded = await logOrderIp(env, eventId, ipInfo, pairs, 'blocked', now);
    if (alertNeeded) ctx.waitUntil(sendAlert(env, '⛔ ব্লক করা IP থেকে অর্ডারের চেষ্টা আটকানো হয়েছে।\n' + orderSummaryFromPairs(eventId, pairs) + '\nIP: ' + ipInfo.ip + (ipBlock.reason ? '\nব্লকের কারণ: ' + ipBlock.reason : '')));
    return textOut('Error|' + IP_BLOCKED_MESSAGE);
  }
  const orderEmail = normalizeEmail(pairValue(pairs, 'Email'));
  const emailBlock = await findEmailBlock(env, orderEmail, now);
  if (emailBlock) {
    const alertNeeded = await logOrderIp(env, eventId, ipInfo, pairs, 'blocked', now);
    if (alertNeeded) ctx.waitUntil(sendAlert(env, '⛔ ব্লক করা ইমেইল থেকে অর্ডারের চেষ্টা আটকানো হয়েছে।\n' + orderSummaryFromPairs(eventId, pairs) + '\nইমেইল: ' + orderEmail + (emailBlock.reason ? '\nব্লকের কারণ: ' + emailBlock.reason : '')));
    return textOut('Error|' + EMAIL_BLOCKED_MESSAGE);
  }
  await logOrderIp(env, eventId, ipInfo, pairs, 'received', now);
  const deviceAttempts = await logDeviceOrderAttempt(env, eventId, device.hash, pairValue(pairs, 'Phone'), now);
  const deviceFp = normalizeDeviceFp(pairValue(pairs, 'DeviceFP'));
  const fpAttempts = await logDeviceFpAttempt(env, eventId, deviceFp, pairValue(pairs, 'Phone'), now);
  const worstDeviceAttempts = Math.max(deviceAttempts, fpAttempts);
  if ((device.hash || deviceFp) && worstDeviceAttempts >= DEVICE_ORDER_HARD_LIMIT) {
    const alertNeeded = await logOrderIp(env, eventId, ipInfo, pairs, 'blocked', now);
    if (alertNeeded) ctx.waitUntil(sendAlert(env, '⛔ একই ডিভাইস থেকে ২৪ ঘণ্টায় অনেক অর্ডার-চেষ্টা, নতুন অর্ডার আটকানো হয়েছে।\n' + orderSummaryFromPairs(eventId, pairs) + '\nডিভাইস-চেষ্টা (২৪ ঘণ্টা): ' + (worstDeviceAttempts + 1)));
    return textOut('Error|' + DEVICE_BLOCKED_MESSAGE);
  }
  const risk = await assessWorkerOrderRisk(env, eventId, ipInfo.ip, pairValue(pairs, 'Phone'), now, device.hash);
  // The fingerprint can only raise this signal, never lower it: a device with no cookie yet
  // (fresh browser) still gets scored by its fingerprint history, and vice versa.
  risk.sameDeviceAttempts24h = worstDeviceAttempts;
  if (orderSettings.vpnProtection) Object.assign(risk, classifyNetwork(request.cf));
  // Recalculate the action after the authoritative insert/count. Updating only the
  // signal field would leave score/action stale (e.g. allow with 3 prior device orders).
  Object.assign(risk, scoreWorkerOrderRisk(risk));

  // Pass owner-controlled duplicate policy to the canonical Apps Script order handler.
  pairs.push(['DuplicateBlock', orderSettings.duplicateBlock ? 'true' : 'false']);
  // Payment plan: the owner's setting, not the browser, decides the advance percent.
  pairs.push(['PaymentPlanChecked', plan]);
  pairs.push(['AdvancePercentSetting', String(orderSettings.advancePercent)]);
  pairs.push(['DuplicateWindowMinutes', String(orderSettings.duplicateWindowMinutes)]);
  pairs.push(['CourierProtection', orderSettings.courierProtection ? 'true' : 'false']);
  pairs.push(['CourierSuccessRatio', String(orderSettings.courierSuccessRatio)]);
  // Paid WhatsApp OTP: only when the owner switched it on (Order Settings; off = free manual check), only for a
  // review/high order, and only for a form that can ask for the code (OtpUi). The held order is stored complete,
  // so processOrderQueue can send it to the sheet as "not verified" if the customer never comes back.
  const wantsOtp = !!otpUi && orderSettings.mobileVerification && otpConfigured(env) && risk.level !== 'low';
  if (wantsOtp) {
    const verified = await verifyOtpToken(env, otpToken, pairValue(pairs, 'Phone'), now);
    const skipped = !verified && !!otpSkip && existing && existing.status === 'awaiting_otp';
    if (!verified && !skipped) {
      const heldPayload = encodeOrderPayload(pairs, risk, eventId);
      if (existing) {
        await env.DB.prepare("UPDATE order_inbox SET payload = ?, target = ?, status = 'awaiting_otp', updated_at = ? WHERE event_id = ?")
          .bind(heldPayload, target, now, eventId).run();
      } else {
        await env.DB.prepare("INSERT INTO order_inbox (event_id, created_at, updated_at, status, attempts, next_at, target, payload, name, phone, total) VALUES (?, ?, ?, 'awaiting_otp', 0, 0, ?, ?, ?, ?, ?)")
          .bind(eventId, now, now, target, heldPayload, pairValue(pairs, 'Name').slice(0, 120), pairValue(pairs, 'Phone').slice(0, 40), pairValue(pairs, 'Total').slice(0, 20)).run();
      }
      await saveLandingOrder(env.DB, eventId, taken.landing, { productId: firstProductId(pairValue(pairs, 'CartJSON')), total: pairValue(pairs, 'Total'), now });
      return withDeviceCookie(textOut('NeedsOtp|' + eventId), device);
    }
    pairs = markPhoneCheck(pairs, verified);
  }

  const storedPayload = encodeOrderPayload(pairs, risk, eventId);
  if (existing) {
    await env.DB.prepare("UPDATE order_inbox SET payload = ?, target = ?, status = 'sending', updated_at = ? WHERE event_id = ?")
      .bind(storedPayload, target, now, eventId).run();
  } else {
    await env.DB.prepare("INSERT INTO order_inbox (event_id, created_at, updated_at, status, attempts, next_at, target, payload, name, phone, total) VALUES (?, ?, ?, 'sending', 0, 0, ?, ?, ?, ?, ?)")
      .bind(eventId, now, now, target, storedPayload, pairValue(pairs, 'Name').slice(0, 120), pairValue(pairs, 'Phone').slice(0, 40), pairValue(pairs, 'Total').slice(0, 20)).run();
  }
  await saveLandingOrder(env.DB, eventId, taken.landing, { productId: firstProductId(pairValue(pairs, 'CartJSON')), total: pairValue(pairs, 'Total'), now });
  const priorAttempts = existing ? Number(existing.attempts) || 0 : 0;

  // Phase 1 of orders-in-a-database: the Worker checks product, size, variation, measurements and price itself,
  // with the Apps Script's own rules (order-validate.js, generated from apps-script/*.gs). Switch in D1
  // site_settings "edge_order_validation": off (as before) | shadow (check and record only) | on (refuse a wrong
  // order at once, instead of saying "Success" and having the Apps Script reject it later). A problem of the
  // check itself (catalog not loading, timeout) never refuses an order: the Apps Script decides as before.
  const edgeMode = await edgeValidationMode(env);
  if (edgeMode === 'shadow') {
    ctx.waitUntil(runEdgeCheck(env, eventId, pairs, edgeMode).catch((e) => console.log('edge_check_error', String(e).slice(0, 160))));
  } else if (edgeMode === 'on') {
    const edge = await runEdgeCheck(env, eventId, pairs, edgeMode).catch(() => null);
    if (edge && !edge.ok && !edge.infra && priorAttempts === 0) {
      const text = edgeErrorText(edge.code);
      await env.DB.prepare("UPDATE order_inbox SET status = 'rejected', last_response = ?, updated_at = ? WHERE event_id = ?")
        .bind(text, Date.now(), eventId).run();
      ctx.waitUntil(setOrderIpOutcome(env, eventId, 'rejected', ''));
      return textOut(text);
    }
  }

  // The Apps Script usually needs 8–25 s. The order is already stored above, so the customer does not wait for
  // it: if Google has not answered within FAST_ORDER_WAIT_MS, answer "Success" now and let the request finish in
  // the background (settleBackgroundOrder). A later rejection is sent to the owner as an alert to call the
  // customer, the same as the existing retry queue does.
  const forwarding = forwardOrder(target, pairs);
  const quick = await Promise.race([
    forwarding.then((res) => ({ res })),
    new Promise((resolve) => setTimeout(() => resolve(null), FAST_ORDER_WAIT_MS))
  ]);
  if (!quick) {
    ctx.waitUntil(orderOutcome(target, pairs, forwarding)
      .then((res) => settleBackgroundOrder(env, eventId, pairs, risk, priorAttempts + 1, res))
      .catch((e) => console.log('order_background_error', eventId, String(e).slice(0, 200))));
    return withDeviceCookie(textOut('Success|' + landingRef(eventId), 200, { 'X-MA-Queued': '1' }), device);
  }
  const r = quick.res;
  const attempts = priorAttempts + 1;
  const done = Date.now();
  if (r.kind === 'success') {
    await env.DB.prepare("UPDATE order_inbox SET status = 'saved', attempts = ?, order_id = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
      .bind(attempts, r.orderId || '', r.text, done, eventId).run();
    const review = risk.level !== 'low';
    if (review) ctx.waitUntil(persistFraudReview(env.DB, { eventId, orderId: r.orderId, risk, now: done }).catch((e) => console.log('fraud_review_persist_error', String(e).slice(0, 160))));
    ctx.waitUntil(setOrderIpOutcome(env, eventId, review ? 'risk_review' : 'saved', r.orderId));
    if (review) ctx.waitUntil(workerRiskAlert(env, eventId, pairs, risk, r.orderId));
    return withDeviceCookie(textOut(r.text), device);
  }
  if (r.kind === 'duplicate' && priorAttempts > 0) {
    // The Apps Script sets its duplicate flag before writing the row, so this does
    // not prove the earlier attempt was saved — a human must check.
    await env.DB.prepare("UPDATE order_inbox SET status = 'needs_attention', attempts = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
      .bind(attempts, r.text, done, eventId).run();
    ctx.waitUntil(sendAlert(env, '🔎 একটা অর্ডার শিটে আছে কিনা মিলিয়ে দেখুন (আগের চেষ্টার উত্তর আসেনি, এখন "ডুপ্লিকেট" বলছে)।\n' + orderSummaryFromPairs(eventId, pairs)));
    ctx.waitUntil(setOrderIpOutcome(env, eventId, 'needs_attention', ''));
    return withDeviceCookie(textOut('Success|'), device);
  }
  if (r.kind === 'rejected' || r.kind === 'duplicate') {
    await env.DB.prepare("UPDATE order_inbox SET status = 'rejected', attempts = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
      .bind(attempts, r.text, done, eventId).run();
    ctx.waitUntil(setOrderIpOutcome(env, eventId, 'rejected', ''));
    return textOut(r.text);
  }
  // Google did not answer properly: keep the order and retry in the background.
  await env.DB.prepare("UPDATE order_inbox SET status = 'retry', attempts = ?, next_at = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
    .bind(attempts, done + backoffMs(1), r.text, done, eventId).run();
  ctx.waitUntil(setOrderIpOutcome(env, eventId, 'queued', ''));
  return withDeviceCookie(textOut('Success|', 200, { 'X-MA-Queued': '1' }), device);
}

// ---------------- Landing page orders (added 2026-10-31) ----------------
// shop.muslimabaya.com posts its order form (urlencoded) to its own Pages Function /api/order,
// which writes it to the sheet. The live request is passed through to that function unchanged
// (so the customer's IP and headers reach it exactly as before); the Worker only keeps a copy in
// D1 first. The landing page treats only "Success|<id>" (HTTP 2xx) as success and "Error|..." as a
// real rejection; anything else (error page, timeout, crash) used to show the customer an error and
// the order was gone. Now such orders are kept and retried, and the customer gets a reference.
const LANDING_RETRY_URL = 'https://muslimabaya-shop-landing.pages.dev/api/order';
const LANDING_TARGET = 'landing:' + LANDING_RETRY_URL;

function classifyLanding(status, text) {
  text = String(text || '').trim();
  if (status >= 200 && status < 300 && text.indexOf('Success|') === 0 && text.slice(8).trim()) {
    return { kind: 'success', text, orderId: text.slice(8).trim() };
  }
  if (text.indexOf('Error|') === 0) {
    if (text.indexOf('DUPLICATE_ORDER') !== -1) return { kind: 'duplicate', text };
    return { kind: 'rejected', text };
  }
  return { kind: 'transient', text: 'HTTP ' + status + ' ' + text.slice(0, 200) };
}

// The landing function used to send the order's "Lead" to Meta with its own copy of the token. It now leaves that to
// this Worker (header X-MA-Meta) and answers with the value it checked, so the switch and the token of the Meta Pixel
// Settings page cover the landing page too. No value in the answer = an older landing deploy that sent it itself.
const WORKER_SENDS_META = { 'X-MA-Meta': 'worker' };
const LEAD_VALUE_HEADER = 'X-MA-Lead-Value';
async function sendLandingLead(env, pairs, leadValue, request) {
  try {
    if (leadValue === null || leadValue === undefined || await metaTrackingOff(env)) return;
    const token = await metaCapiToken(env);
    if (!token) return;
    const cookies = parseCookies(request ? request.headers.get('Cookie') : '');
    const phone = normalizePhone(pairValue(pairs, 'Phone'));
    const user = {
      client_ip_address: (request && request.headers.get('CF-Connecting-IP')) || undefined,
      client_user_agent: (request && request.headers.get('User-Agent')) || undefined,
      ph: phone ? [await sha256(phone)] : undefined,
      external_id: cookies.ma_vid ? [await sha256(cookies.ma_vid)] : undefined,
      fbp: cleanStr(pairValue(pairs, 'FBP'), 200),
      fbc: validMetaFbc(pairValue(pairs, 'FBC')) || undefined
    };
    const home = 'https://shop.muslimabaya.com', source = pairValue(pairs, 'EventSourceUrl');
    const event = { event_name: 'Lead', event_time: Math.floor(Date.now() / 1000), event_id: pairValue(pairs, 'EventID'), action_source: 'website',
      event_source_url: hostOf(source) === 'shop.muslimabaya.com' ? source.slice(0, 1000) : home, user_data: user, custom_data: { currency: 'BDT', value: Number(leadValue) || 0 } };
    const pixelId = (await getSiteSetting(env, 'meta_pixel_id')) || env.META_PIXEL_ID || META_PIXEL_ID;
    const r = await fetch('https://graph.facebook.com/' + META_API_VERSION + '/' + pixelId + '/events?access_token=' + encodeURIComponent(token),
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: [event] }) });
    console.log(r.ok ? 'landing_lead_ok' : 'landing_lead_error', r.status, event.event_id);
  } catch (e) { console.log('landing_lead_error', String(e && e.message).slice(0, 120)); }
}

async function forwardLandingRetry(pairs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ORDER_TIMEOUT_MS);
  try {
    const res = await fetch(LANDING_RETRY_URL, {
      // No Origin header: the landing Worker refuses a request whose Origin differs from its own
      // host (pages.dev here); a server-to-server request without Origin is accepted.
      method: 'POST', headers: WORKER_SENDS_META, body: new URLSearchParams(pairs), signal: ctrl.signal
    });
    return { ...classifyLanding(res.status, await res.text()), leadValue: res.headers.get(LEAD_VALUE_HEADER) };
  } catch (e) {
    return { kind: 'transient', text: 'FETCH ' + String(e && e.name === 'AbortError' ? 'TIMEOUT' : e).slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}

// The order ID the customer is shown when the Worker answers before the Apps Script does. It has the sheet's own
// format (MA-yyyyMMdd-NNNN) and is sent to the Apps Script as PreferredOrderId, which saves the order under it
// (unless that ID is already taken that day), so the customer's number and the admin's number are the same.
// Built only from the EventID, so a retry of the same order always gets the same ID.
function landingRef(eventId) {
  const id = String(eventId || '');
  const m = /(\d{13})/.exec(id);
  const ms = m ? Number(m[1]) : Date.now();
  const d = new Date(ms + 6 * 3600 * 1000); // Asia/Dhaka (UTC+6, no DST)
  const date = d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return 'MA-' + date + '-' + (1000 + (h % 9000));
}

function withPreferredOrderId(pairs) {
  const eventId = pairValue(pairs, 'EventID');
  if (!eventId || pairs.some((x) => x[0] === 'PreferredOrderId')) return pairs;
  return pairs.concat([['PreferredOrderId', landingRef(eventId)]]);
}

async function handleLandingOrder(request, env, ctx) {
  // Anything unexpected here must never block an order: fall back to the plain pass-through.
  let pairs = null, eventId = '';
  try {
    const ct = request.headers.get('Content-Type') || '';
    if (env.DB && ct.indexOf('application/x-www-form-urlencoded') !== -1) {
      const raw = await request.clone().text();
      if (raw.length <= ORDER_MAX_PAYLOAD) {
        pairs = clearTrapField([...new URLSearchParams(raw).entries()]);
        eventId = pairValue(pairs, 'EventID');
        if (!ORDER_EVENT_ID_RE.test(eventId)) pairs = null;
      }
    }
  } catch (e) { pairs = null; }
  if (!pairs) return fetch(request);

  const now = Date.now();
  const riskEventId = 'landing:' + eventId;
  const ipInfo = clientIpInfo(request);
  let risk = null;
  let existing = null;
  try {
    existing = await env.DB.prepare('SELECT status, attempts, order_id, last_response FROM order_inbox WHERE event_id = ?').bind(eventId).first();
    if (existing && existing.status === 'saved' && existing.last_response) return textOut(existing.last_response);
    if (existing && existing.status === 'retry') return textOut('Success|' + landingRef(eventId), 200, { 'X-MA-Queued': '1' });
    await logOrderIp(env, riskEventId, ipInfo, pairs, 'received', now);
    risk = await assessWorkerOrderRisk(env, riskEventId, ipInfo.ip, pairValue(pairs, 'Phone'), now);
    Object.assign(risk, classifyNetwork(request.cf));
    Object.assign(risk, scoreWorkerOrderRisk(risk));
    const payload = encodeOrderPayload(pairs, risk, riskEventId);
    if (existing) {
      await env.DB.prepare("UPDATE order_inbox SET payload = ?, target = ?, status = 'sending', updated_at = ? WHERE event_id = ?").bind(payload, LANDING_TARGET, now, eventId).run();
    } else {
      await env.DB.prepare("INSERT INTO order_inbox (event_id, created_at, updated_at, status, attempts, next_at, target, payload, name, phone, total) VALUES (?, ?, ?, 'sending', 0, 0, ?, ?, ?, ?, ?)")
        .bind(eventId, now, now, LANDING_TARGET, payload, pairValue(pairs, 'Name').slice(0, 120), pairValue(pairs, 'Phone').slice(0, 40), pairValue(pairs, 'Total').slice(0, 20)).run();
    }
  } catch (e) {
    console.log('landing_order_db_error', String(e).slice(0, 200));
    return fetch(request);
  }
  await saveLandingOrder(env.DB, eventId, shopLanding(new URL(request.url).hostname, pairValue(pairs, 'EventSourceUrl')),
    { productId: firstProductId(pairValue(pairs, 'CartJSON')), total: pairValue(pairs, 'Total'), now });
  const attempts = (existing ? Number(existing.attempts) || 0 : 0) + 1;

  let res = null, text = '', r;
  try {
    const headers = new Headers(request.headers);
    for (const [k, v] of Object.entries(WORKER_SENDS_META)) headers.set(k, v);
    res = await fetch(new Request(request, { headers }));
    text = await res.text();
    r = classifyLanding(res.status, text);
  } catch (e) {
    r = { kind: 'transient', text: 'FETCH ' + String(e).slice(0, 200) };
  }
  const done = Date.now();
  const upd = (status, extraSql, binds) => env.DB.prepare('UPDATE order_inbox SET status = ?, attempts = ?, last_response = ?, updated_at = ?' + extraSql + ' WHERE event_id = ?')
    .bind(status, attempts, r.text, done, ...binds, eventId).run().catch((e) => console.log('landing_order_db_error', String(e).slice(0, 200)));

  if (r.kind === 'success') {
    ctx.waitUntil(upd('saved', ', order_id = ?', [r.orderId]));
    ctx.waitUntil(sendLandingLead(env, pairs, res.headers.get(LEAD_VALUE_HEADER), request));
    const review = risk.level !== 'low';
    if (review) ctx.waitUntil(persistFraudReview(env.DB, { eventId, orderId: r.orderId, risk, now: done }).catch((e) => console.log('fraud_review_persist_error', String(e).slice(0, 160))));
    ctx.waitUntil(setOrderIpOutcome(env, riskEventId, review ? 'risk_review' : 'saved', r.orderId));
    if (review) ctx.waitUntil(workerRiskAlert(env, eventId, pairs, risk, r.orderId));
  } else if (r.kind === 'rejected' || r.kind === 'duplicate') {
    ctx.waitUntil(upd('rejected', '', []));
    ctx.waitUntil(setOrderIpOutcome(env, riskEventId, 'rejected', ''));
  } else {
    await upd('retry', ', next_at = ?', [done + backoffMs(1)]);
    ctx.waitUntil(setOrderIpOutcome(env, riskEventId, 'queued', ''));
    console.log('landing_order_queued', eventId, r.text.slice(0, 200));
    return textOut('Success|' + landingRef(eventId), 200, { 'X-MA-Queued': '1' });
  }
  // Return the landing function's own answer unchanged.
  const h = new Headers(res.headers);
  h.delete('Content-Length'); h.delete('Content-Encoding'); h.delete(LEAD_VALUE_HEADER);
  return new Response(text, { status: res.status, headers: h });
}

// ---------------- Worker-side order check (phase 1) ----------------
const EDGE_MODES = ['off', 'shadow', 'on'];
const EDGE_CHECK_TIMEOUT_MS = 2500;
const EDGE_CATALOG_TTL_MS = 60 * 1000;
const EDGE_CATALOG_LAST_GOOD_MS = 6 * 60 * 60 * 1000;
let edgeModeCache = { value: 'off', at: 0 };
let edgeCatalogCache = { data: null, at: 0 };
let edgeSizeCache = { data: null, at: 0 };

async function edgeValidationMode(env) {
  const now = Date.now();
  if (now - edgeModeCache.at < 30 * 1000) return edgeModeCache.value;
  const v = String(await getSiteSetting(env, 'edge_order_validation') || 'off').trim().toLowerCase();
  edgeModeCache = { value: EDGE_MODES.includes(v) ? v : 'off', at: now };
  return edgeModeCache.value;
}

async function fetchJsonWithTimeout(url, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'Cache-Control': 'no-cache' } });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// The same catalog file the Apps Script reads (opsCatalog_: 60 s cache, last good copy for 6 h).
async function edgeCatalog() {
  const now = Date.now();
  if (edgeCatalogCache.data && now - edgeCatalogCache.at < EDGE_CATALOG_TTL_MS) return edgeCatalogCache.data;
  const data = await fetchJsonWithTimeout('https://muslimabaya.com/catalog-validation.json?catalog_check=' + now, 1500);
  if (data && data.version === 1 && Array.isArray(data.products) && data.products.length) {
    edgeCatalogCache = { data, at: now };
    return data;
  }
  return edgeCatalogCache.data && now - edgeCatalogCache.at < EDGE_CATALOG_LAST_GOOD_MS ? edgeCatalogCache.data : null;
}

// Size Manager configuration (opsSizeConfig_), only needed when a cart line carries measurement choices.
async function edgeSizeConfig() {
  const now = Date.now();
  if (edgeSizeCache.data && now - edgeSizeCache.at < EDGE_CATALOG_TTL_MS) return edgeSizeCache.data;
  const data = await fetchJsonWithTimeout('https://muslimabaya.com/api/size-config?check=' + now, 1500);
  if (data && data.ok === true) {
    edgeSizeCache = { data: data.config || null, at: now };
    return edgeSizeCache.data;
  }
  return edgeSizeCache.data && now - edgeSizeCache.at < EDGE_CATALOG_LAST_GOOD_MS ? edgeSizeCache.data : null;
}

async function edgeCheckOrder(pairs) {
  const catalog = await edgeCatalog();
  if (!catalog) return { ok: false, code: 'CATALOG_UNAVAILABLE', infra: true };
  const needsSize = /"measurements"\s*:\s*\[\s*\{/.test(pairValue(pairs, 'CartJSON'));
  const sizeConfig = needsSize ? await edgeSizeConfig() : null;
  return checkOrderPairs(pairs, catalog, sizeConfig);
}

/** Runs the check (bounded by EDGE_CHECK_TIMEOUT_MS), records it, and stores an accepted order in D1 "orders". */
async function runEdgeCheck(env, eventId, pairs, mode) {
  const started = Date.now();
  const result = await Promise.race([
    edgeCheckOrder(pairs),
    new Promise((resolve) => setTimeout(() => resolve({ ok: false, code: 'EDGE_TIMEOUT', infra: true }), EDGE_CHECK_TIMEOUT_MS))
  ]);
  const ms = Date.now() - started;
  const verdict = result.ok ? 'ok' : (result.infra ? 'skip' : 'reject');
  try {
    await env.DB.prepare('INSERT OR REPLACE INTO order_edge_checks (event_id, created_at, mode, verdict, code, ms) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(eventId, started, mode, verdict, String(result.code || '').slice(0, 80), ms).run();
  } catch (e) { console.log('edge_check_log_error', String(e).slice(0, 160)); }
  if (result.ok) {
    try {
      const total = Math.round(Number(String(pairValue(pairs, 'Total')).replace(/[^\d.]/g, '')) || 0);
      const items = (result.items || []).map((it) => ({ id: it.id, name: it.name, qty: it.qty, price: it.price, size: it.size, color: it.color, productType: it.productType }));
      await env.DB.prepare('INSERT OR IGNORE INTO orders (event_id, created_at, status, name, phone, address, district, items_json, qty, subtotal, delivery_charge, total, coupon_code, payment_method, note, source) VALUES (?, ?, \'new\', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(eventId, started, pairValue(pairs, 'Name').slice(0, 120), pairValue(pairs, 'Phone').slice(0, 40), pairValue(pairs, 'Address').slice(0, 500),
          pairValue(pairs, 'District').slice(0, 60), JSON.stringify(items).slice(0, 20000), items.reduce((s, it) => s + (Number(it.qty) || 0), 0),
          Math.round(result.subtotal || 0), Math.round(result.charge || 0), total, pairValue(pairs, 'CouponCode').slice(0, 40),
          pairValue(pairs, 'PaymentMethod').slice(0, 60), pairValue(pairs, 'SpecialNotes').slice(0, 500), pairValue(pairs, 'Source').slice(0, 60))
        .run();
    } catch (e) { console.log('edge_order_store_error', String(e).slice(0, 160)); }
  }
  return result;
}

/**
 * Final outcome of an order the customer was told "Success" for before the Apps Script answered.
 * The checkout page asks this for a short while so a later rejection is shown to the customer instead of
 * only reaching the owner as an alert. Answers only a state and the Apps Script's own customer-facing
 * message — never names, phones or other order details.
 */
function orderStatusFromRow(row) {
  if (!row) return { state: 'unknown' };
  const status = String(row.status || '');
  const resp = String(row.last_response || '');
  if (status === 'saved') return { state: 'saved', orderId: String(row.order_id || '') };
  if (status === 'sending' || status === 'retry') return { state: 'pending' };
  if ((status === 'needs_attention' || status === 'rejected') && resp.indexOf('Error|') === 0) {
    // "Duplicate" usually means the earlier attempt was saved: not something to alarm the customer about.
    if (resp.indexOf('DUPLICATE_ORDER') !== -1) return { state: 'check' };
    const message = resp.slice(6).replace(/\s*\([A-Z_]{3,40}\)\s*$/, '').trim().slice(0, 300);
    return { state: 'rejected', message };
  }
  if (status === 'needs_attention' || status === 'rejected' || status === 'failed') return { state: 'check' };
  return { state: 'pending' };
}

async function handleOrderStatus(env, url) {
  const id = String(url.searchParams.get('id') || '');
  if (!/^order_[A-Za-z0-9_-]{6,80}$/.test(id) || !env.DB) return jsonOut({ state: 'unknown' }, 200);
  const row = await env.DB.prepare('SELECT status, last_response, order_id FROM order_inbox WHERE event_id = ?').bind(id).first();
  return jsonOut(orderStatusFromRow(row), 200);
}

/** Outcome of an order the customer was already told "Success" for (FAST_ORDER_WAIT_MS passed). */
async function settleBackgroundOrder(env, eventId, pairs, risk, attempts, r) {
  const t = Date.now();
  if (r.kind === 'success') {
    await env.DB.prepare("UPDATE order_inbox SET status = 'saved', attempts = ?, order_id = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
      .bind(attempts, r.orderId || '', r.text, t, eventId).run();
    const review = risk && risk.level !== 'low';
    if (review) await persistFraudReview(env.DB, { eventId, orderId: r.orderId, risk, now: t }).catch((e) => console.log('fraud_review_persist_error', String(e).slice(0, 160)));
    await setOrderIpOutcome(env, eventId, review ? 'risk_review' : 'saved', r.orderId);
    if (review) await workerRiskAlert(env, eventId, pairs, risk, r.orderId);
    return;
  }
  if (r.kind === 'rejected' || r.kind === 'duplicate') {
    await env.DB.prepare("UPDATE order_inbox SET status = 'needs_attention', attempts = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
      .bind(attempts, r.text, t, eventId).run();
    await setOrderIpOutcome(env, eventId, 'needs_attention', '');
    await sendAlert(env, (r.kind === 'duplicate'
      ? '🔎 একটা অর্ডার শিটে আছে কিনা মিলিয়ে দেখুন ("ডুপ্লিকেট" বলছে)। না থাকলে গ্রাহককে ফোন করুন।\n'
      : '⚠️ একটা অর্ডার শিটে ঢোকেনি (Apps Script ফিরিয়ে দিয়েছে)। গ্রাহক "সফল" দেখেছেন — ফোন করুন।\n') +
      orderSummaryFromPairs(eventId, pairs) + '\nকারণ: ' + r.text, pairs);
    return;
  }
  await env.DB.prepare("UPDATE order_inbox SET status = 'retry', attempts = ?, next_at = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
    .bind(attempts, t + backoffMs(attempts), r.text, t, eventId).run();
  await setOrderIpOutcome(env, eventId, 'queued', '');
}

// An order still waiting for its WhatsApp code after OTP_HOLD_MS (page closed, code never came) is sent to the sheet
// anyway, marked "not verified": every order a customer places is kept, whether paid OTP is still on or not.
async function releaseUnverifiedOrders(env, now) {
  const held = await env.DB.prepare("SELECT event_id, payload FROM order_inbox WHERE status = 'awaiting_otp' AND updated_at < ? ORDER BY created_at LIMIT 10")
    .bind(now - OTP_HOLD_MS).all();
  for (const row of (held.results || [])) {
    const { pairs, risk, riskEventId } = decodeOrderPayload(row.payload, row.event_id);
    if (!Array.isArray(pairs)) continue;
    const marked = markPhoneCheck(pairs, false);
    await env.DB.prepare("UPDATE order_inbox SET payload = ?, status = 'retry', next_at = ?, updated_at = ? WHERE event_id = ? AND status = 'awaiting_otp'")
      .bind(encodeOrderPayload(marked, risk, riskEventId), now, now, row.event_id).run();
    const mode = await edgeValidationMode(env);
    if (mode === 'shadow' || mode === 'on') await runEdgeCheck(env, row.event_id, marked, mode).catch(() => null);
  }
}

async function processOrderQueue(env) {
  if (!env.DB) return;
  const now = Date.now();
  await releaseUnverifiedOrders(env, now).catch((e) => console.log('otp_release_error', String(e).slice(0, 160)));
  // No answer came back in time: ask whether the sheet has the order. Saved = done; never arrived = send it now.
  const late = await env.DB.prepare("SELECT event_id, attempts, target, payload FROM order_inbox WHERE status = 'sending' AND updated_at < ? AND target NOT LIKE 'landing:%' ORDER BY created_at LIMIT 5")
    .bind(now - SAVED_CHECK_STALE_MS).all();
  for (const row of (late.results || [])) {
    const { pairs, risk } = decodeOrderPayload(row.payload, row.event_id);
    if (!Array.isArray(pairs)) continue;
    const r = await askOrderSaved(row.target, pairs);
    if (r.state === 'saved') await settleBackgroundOrder(env, row.event_id, pairs, risk, (Number(row.attempts) || 0) + 1, savedResult(r.orderId));
    else if (r.state === 'none') await env.DB.prepare("UPDATE order_inbox SET status = 'retry', next_at = ? WHERE event_id = ? AND status = 'sending'").bind(now, row.event_id).run();
  }
  // Still running or no clear answer after 5 minutes: treat it as needing a retry.
  await env.DB.prepare("UPDATE order_inbox SET status = 'retry', next_at = ? WHERE status = 'sending' AND updated_at < ?")
    .bind(now, now - 5 * 60 * 1000).run();
  const due = await env.DB.prepare("SELECT * FROM order_inbox WHERE status = 'retry' AND next_at <= ? ORDER BY created_at LIMIT 10").bind(now).all();
  for (const row of (due.results || [])) {
    const decoded = decodeOrderPayload(row.payload, row.event_id);
    const pairs = Array.isArray(decoded.pairs) ? refreshSiteTsForRetry(clearTrapField(decoded.pairs), now) : null;
    if (!Array.isArray(pairs)) continue;
    row.pairs = pairs;
    // Claim the row first: with a full queue one run takes longer than the 2 minutes to the next, and that run
    // must not send the same order too. If this run dies, the order is due again after the claim.
    const claimed = await env.DB.prepare("UPDATE order_inbox SET next_at = ? WHERE event_id = ? AND status = 'retry' AND next_at = ? RETURNING event_id")
      .bind(Date.now() + QUEUE_CLAIM_MS, row.event_id, row.next_at).first();
    if (!claimed) continue;
    const r = String(row.target || '').indexOf('landing:') === 0 ? await forwardLandingRetry(pairs) : await forwardOrder(row.target, pairs);
    const attempts = (Number(row.attempts) || 0) + 1;
    const t = Date.now();
    if (r.kind === 'success') {
      await env.DB.prepare("UPDATE order_inbox SET status = 'saved', attempts = ?, order_id = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
        .bind(attempts, r.orderId || '', r.text, t, row.event_id).run();
      await sendLandingLead(env, pairs, r.leadValue); // landing orders only: others have no leadValue
      const review = decoded.risk && decoded.risk.level !== 'low';
      if (review) await persistFraudReview(env.DB, { eventId: row.event_id, orderId: r.orderId, risk: decoded.risk, now: t }).catch((e) => console.log('fraud_review_persist_error', String(e).slice(0, 160)));
      await setOrderIpOutcome(env, decoded.riskEventId || row.event_id, review ? 'risk_review' : 'saved', r.orderId);
      if (review) await workerRiskAlert(env, row.event_id, pairs, decoded.risk, r.orderId);
    } else if (r.kind === 'duplicate') {
      await env.DB.prepare("UPDATE order_inbox SET status = 'needs_attention', attempts = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
        .bind(attempts, r.text, t, row.event_id).run();
      await sendAlert(env, '🔎 একটা অর্ডার শিটে আছে কিনা মিলিয়ে দেখুন (আগের চেষ্টার উত্তর আসেনি, এখন "ডুপ্লিকেট" বলছে)। না থাকলে গ্রাহককে ফোন করুন।\n' + orderSummary(row), row.pairs);
    } else if (r.kind === 'rejected') {
      // The customer was already told the order went through — a human must follow up.
      await env.DB.prepare("UPDATE order_inbox SET status = 'needs_attention', attempts = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
        .bind(attempts, r.text, t, row.event_id).run();
      await sendAlert(env, '⚠️ একটা অর্ডার শিটে ঢোকেনি (Apps Script ফিরিয়ে দিয়েছে)। গ্রাহককে ফোন করুন।\n' + orderSummary(row) + '\nকারণ: ' + r.text, row.pairs);
    } else if (attempts >= ORDER_MAX_ATTEMPTS) {
      await env.DB.prepare("UPDATE order_inbox SET status = 'needs_attention', attempts = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
        .bind(attempts, r.text, t, row.event_id).run();
      await sendAlert(env, '⚠️ একটা অর্ডার অনেকবার চেষ্টার পরও শিটে পাঠানো যায়নি। অর্ডারটা Cloudflare D1-এ নিরাপদে আছে।\n' + orderSummary(row) + '\nশেষ উত্তর: ' + r.text, row.pairs);
    } else {
      await env.DB.prepare("UPDATE order_inbox SET status = 'retry', attempts = ?, next_at = ?, last_response = ?, updated_at = ? WHERE event_id = ?")
        .bind(attempts, t + backoffMs(attempts), r.text, t, row.event_id).run();
      // Once, after about a quarter of an hour: the owner can call the customer while the retries go on.
      if (attempts === QUEUE_LATE_ALERT_AT) {
        await sendAlert(env, '⏳ একটা অর্ডার শিটে উঠতে দেরি হচ্ছে। অর্ডারটা নিরাপদে আছে, নিজে থেকেই আবার চেষ্টা চলছে।\n' + orderSummary(row) + '\nশেষ উত্তর: ' + r.text, row.pairs);
      }
    }
  }
  // Recover a review write that failed after the customer order was already saved.
  // Limit reconciliation to recent records so deployment does not backfill the historical inbox.
  try {
    const missingReviews = await env.DB.prepare(
      "SELECT o.event_id, o.order_id, o.payload, o.updated_at " +
      "FROM order_inbox o LEFT JOIN fraud_reviews r ON r.event_id = o.event_id " +
      "LEFT JOIN fraud_review_events e ON e.review_id = r.review_id AND e.action = 'created' " +
      "WHERE o.status = 'saved' AND o.updated_at >= ? AND (r.review_id IS NULL OR e.event_record_id IS NULL) " +
      "ORDER BY o.updated_at DESC LIMIT 50"
    ).bind(now - 24 * 60 * 60 * 1000).all();
    for (const row of (missingReviews.results || [])) {
      const decoded = decodeOrderPayload(row.payload, row.event_id);
      if (decoded.risk && decoded.risk.level !== 'low') {
        await persistFraudReview(env.DB, { eventId: row.event_id, orderId: row.order_id, risk: decoded.risk, now: Number(row.updated_at) || now });
      }
    }
  } catch (e) {
    console.log('fraud_review_reconcile_error', String(e).slice(0, 160));
  }
  await markRejectedLandingOrders(env.DB);
  // Keep personal data only as long as needed.
  await env.DB.prepare("DELETE FROM order_inbox WHERE status IN ('saved', 'rejected') AND updated_at < ?").bind(now - 30 * 24 * 3600 * 1000).run();
  await cleanupIpTables(env, now);
}

// ---------------- IP tracking & blocking (added 2026-10-24) ----------------

const IP_BLOCKED_MESSAGE = 'দুঃখিত, এই ইন্টারনেট সংযোগ থেকে এখন অনলাইনে অর্ডার নেওয়া যাচ্ছে না। WhatsApp-এ অর্ডার করুন।';
const IP_LOG_KEEP_MS = 180 * 24 * 3600 * 1000;
const IP_ALERT_GAP_MS = 60 * 60 * 1000;

// ---------------- Email blocking (added 2026-11-21) ----------------
// Schema: cloudflare-worker/schema-email.sql. Any D1 error lets the order through unchanged,
// same as the IP check above.

const EMAIL_BLOCKED_MESSAGE = 'দুঃখিত, এই ইমেইল দিয়ে এখন অনলাইনে অর্ডার নেওয়া যাচ্ছে না। WhatsApp-এ অর্ডার করুন।';

// email-guard:begin
/** Normalised email (trimmed, lowercased), or '' when it doesn't look like an email. */
function normalizeEmail(v) {
  const s = String(v || '').trim().toLowerCase();
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}
// email-guard:end

// The block that covers this email, or null. A D1 problem must never stop an order, so errors -> null.
async function findEmailBlock(env, email, now) {
  if (!email) return null;
  try {
    return await env.DB.prepare('SELECT email, reason, expires_at FROM blocked_emails WHERE email = ? AND (expires_at IS NULL OR expires_at > ?) LIMIT 1')
      .bind(email, now).first();
  } catch (e) {
    console.log('email_block_check_error', String(e).slice(0, 200));
    return null;
  }
}

// ---------------- Device order limit (added 2026-11-21) ----------------
// scoreFraudRisk already flags 3+ orders from one signed device as a soft "review" signal
// (never rejects by itself). This is the hard stop above that: once the SAME device has made
// this many order attempts in the last 24h (device_order_log, already written below), the next
// attempt is refused outright, same shape as the IP/email checks above. A device with no signed
// cookie (device.hash === '') is never hard-blocked here — it would be indistinguishable from
// every other anonymous visitor.
const DEVICE_ORDER_HARD_LIMIT = 8;
const DEVICE_BLOCKED_MESSAGE = 'দুঃখিত, এই ডিভাইস থেকে আজ অনেক অর্ডারের চেষ্টা হয়েছে। WhatsApp-এ অর্ডার করুন।';

// ip-guard:begin
const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/** Expands an IPv6 address to 8 lowercase groups without leading zeros, or returns null. */
function ipv6Groups(ip) {
  let s = String(ip || '').trim().toLowerCase();
  if (!s || s.indexOf(':') === -1 || !/^[0-9a-f:.]+$/.test(s)) return null;
  let tail = [];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    if (!IPV4_RE.test(v4[1])) return null;
    const p = v4[1].split('.').map(Number);
    tail = [((p[0] << 8) | p[1]).toString(16), ((p[2] << 8) | p[3]).toString(16)];
    s = s.slice(0, -v4[1].length);
    if (s.endsWith(':') && !s.endsWith('::')) s = s.slice(0, -1);
  }
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const rest = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const known = head.length + rest.length + tail.length;
  if (parts.length === 1 && known !== 8) return null;
  if (parts.length === 2 && known > 7) return null;
  const fill = parts.length === 2 ? new Array(8 - known).fill('0') : [];
  const groups = head.concat(fill, rest, tail);
  if (groups.length !== 8) return null;
  for (let i = 0; i < 8; i++) {
    if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
    groups[i] = parseInt(groups[i], 16).toString(16);
  }
  return groups;
}

/** Normalised address ("1.2.3.4", or IPv6 in full 8-group form), or '' when invalid. */
function normalizeIp(ip) {
  const s = String(ip || '').trim();
  if (IPV4_RE.test(s)) return s;
  const g = ipv6Groups(s);
  if (!g) return '';
  // IPv4-mapped IPv6 (::ffff:1.2.3.4) is the IPv4 address.
  if (g.slice(0, 5).every((x) => x === '0') && g[5] === 'ffff') {
    const a = parseInt(g[6], 16), b = parseInt(g[7], 16);
    return [a >> 8, a & 255, b >> 8, b & 255].join('.');
  }
  return g.join(':');
}

/** What a block stores: the IPv4 address itself, or the IPv6 /64 network ("2001:db8:0:1::/64"). */
function ipBlockKey(ip) {
  const n = normalizeIp(ip);
  if (!n) return '';
  if (n.indexOf(':') === -1) return n;
  return n.split(':').slice(0, 4).join(':') + '::/64';
}

/** Every stored block that would cover this address (exact address and, for IPv6, its /64). */
function ipBlockKeys(ip) {
  const n = normalizeIp(ip);
  if (!n) return [];
  const key = ipBlockKey(n);
  return key === n ? [n] : [n, key];
}

/** Bangladesh mobile number as 01XXXXXXXXX ('' when it is not one). */
function localPhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 13 && d.indexOf('880') === 0) d = d.slice(2);
  else if (d.length === 10 && d.charAt(0) === '1') d = '0' + d;
  return /^01\d{9}$/.test(d) ? d : '';
}

/** Short device text from a User-Agent, e.g. "Android · Chrome". */
function deviceLabel(ua) {
  const s = String(ua || '');
  if (!s) return '';
  const os = /iPhone|iPad|iPod/.test(s) ? 'iPhone/iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS X/.test(s) ? 'Mac' : /Linux/.test(s) ? 'Linux' : 'অন্যান্য';
  const app = /FBAN|FBAV|FB_IAB/.test(s) ? 'Facebook app' : /Instagram/.test(s) ? 'Instagram app' : /musical_ly|TikTok|BytedanceWebview/.test(s) ? 'TikTok app'
    : /SamsungBrowser/.test(s) ? 'Samsung Internet' : /OPR\/|Opera/.test(s) ? 'Opera' : /Edg\//.test(s) ? 'Edge' : /CriOS|Chrome\//.test(s) ? 'Chrome'
    : /Firefox|FxiOS/.test(s) ? 'Firefox' : /Safari/.test(s) ? 'Safari' : 'Browser';
  return os + ' · ' + app;
}
// ip-guard:end

function clientIpInfo(request) {
  const cf = request.cf || {};
  return {
    ip: normalizeIp(request.headers.get('CF-Connecting-IP') || ''),
    country: String(cf.country || '').slice(0, 4),
    asn: Number(cf.asn) || null,
    asOrg: String(cf.asOrganization || '').slice(0, 120),
    ua: String(request.headers.get('User-Agent') || '').slice(0, 300)
  };
}

// ---------------- Network classification for fraud-risk.js (added 2026-11-21) ----------------
// fraud-risk.js has had vpnOrProxy/hostingNetwork signal slots since it was written, but nothing
// populated them ("remain inactive until trusted server-side evidence is available"). This fills
// them from Cloudflare's own free request.cf.asn/asOrganization -- no paid IP-intelligence API.
// It is a known-ASN/known-brand heuristic, not a lookup service: it under-detects (a VPN riding on
// a generic cloud ASN only trips hostingNetwork, not vpnOrProxy) but never claims more than the ASN
// data actually shows. Real Bangladeshi shoppers order from mobile/broadband ISPs (Grameenphone,
// Banglalink, Robi, Link3, Carnival, BDCOM, Amber IT, etc.), never from a cloud compute ASN.
const HOSTING_ASNS = new Set([
  16509, 14618, 8987,       // Amazon (AWS, incl. AWS Global Accelerator)
  15169, 396982,            // Google (incl. Google Cloud)
  8075, 8068,                // Microsoft Azure
  14061,                      // DigitalOcean
  16276,                      // OVH
  24940,                      // Hetzner
  63949,                      // Linode (Akamai)
  20473, 40021,               // Vultr (Choopa / The Constant Company)
  31898, 60592,                // Oracle Cloud
  45102,                       // Alibaba Cloud
  9009,                        // M247 (hosting; also widely used by consumer VPN services)
  60781, 51167,                 // Leaseweb, Contabo
  202425                       // IP Volume (common low-cost VPS/proxy host)
]);
const VPN_ORG_RE = /nordvpn|expressvpn|protonvpn|surfshark|private internet access|\bpia\b|cyberghost|mullvad|ipvanish|tunnelbear|windscribe|purevpn|vyprvpn|hide\.?me|zenmate|hotspot ?shield|psiphon|betternet/i;

function classifyNetwork(cf) {
  const asn = Number(cf && cf.asn) || 0;
  const org = String((cf && cf.asOrganization) || '');
  return { hostingNetwork: HOSTING_ASNS.has(asn), vpnOrProxy: VPN_ORG_RE.test(org) };
}

// The block that covers this IP, or null. A D1 problem must never stop an order, so errors -> null.
async function findIpBlock(env, ip, now) {
  const keys = ipBlockKeys(ip);
  if (!keys.length) return null;
  try {
    const marks = keys.map(() => '?').join(', ');
    return await env.DB.prepare('SELECT ip, reason, expires_at FROM blocked_ips WHERE ip IN (' + marks + ') AND (expires_at IS NULL OR expires_at > ?) LIMIT 1')
      .bind(...keys, now).first();
  } catch (e) {
    console.log('ip_block_check_error', String(e).slice(0, 200));
    return null;
  }
}

// Records the attempt. For a blocked attempt, returns true when no blocked attempt from this IP was
// logged in the last hour (so a retry loop sends one alert, not hundreds).
async function logOrderIp(env, eventId, info, pairs, outcome, now) {
  try {
    let alert = false;
    if (outcome === 'blocked') {
      const recent = await env.DB.prepare("SELECT 1 AS x FROM order_ip_log WHERE ip = ? AND outcome = 'blocked' AND created_at > ? LIMIT 1")
        .bind(info.ip, now - IP_ALERT_GAP_MS).first();
      alert = !recent;
    }
    await env.DB.prepare('INSERT INTO order_ip_log (event_id, created_at, ip, country, asn, as_org, user_agent, phone, name, total, outcome) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(event_id) DO UPDATE SET ip = excluded.ip, country = excluded.country, asn = excluded.asn, as_org = excluded.as_org, user_agent = excluded.user_agent, outcome = excluded.outcome')
      .bind(eventId, now, info.ip || null, info.country || null, info.asn, info.asOrg || null, info.ua || null,
        localPhone(pairValue(pairs, 'Phone')) || pairValue(pairs, 'Phone').slice(0, 40), pairValue(pairs, 'Name').slice(0, 120), pairValue(pairs, 'Total').slice(0, 20), outcome)
      .run();
    return alert;
  } catch (e) {
    console.log('ip_log_error', String(e).slice(0, 200));
    return false;
  }
}

async function setOrderIpOutcome(env, eventId, outcome, orderId) {
  try {
    await env.DB.prepare("UPDATE order_ip_log SET outcome = ?, order_id = COALESCE(NULLIF(?, ''), order_id) WHERE event_id = ?")
      .bind(outcome, String(orderId || ''), eventId).run();
  } catch (e) {
    console.log('ip_outcome_error', String(e).slice(0, 200));
  }
}

async function cleanupIpTables(env, now) {
  try {
    await env.DB.prepare('DELETE FROM order_ip_log WHERE created_at < ?').bind(now - IP_LOG_KEEP_MS).run();
    await env.DB.prepare('DELETE FROM device_order_log WHERE created_at < ?').bind(now - IP_LOG_KEEP_MS).run();
    await env.DB.prepare('DELETE FROM device_fp_log WHERE created_at < ?').bind(now - IP_LOG_KEEP_MS).run();
    await env.DB.prepare('DELETE FROM blocked_ips WHERE expires_at IS NOT NULL AND expires_at < ?').bind(now).run();
  } catch (e) {
    console.log('ip_cleanup_error', String(e).slice(0, 200));
  }
}


// ---------------- Pseudonymous first-party device token ----------------
// This is a rotating server-issued browser token, NOT a hardware fingerprint.
// Clearing cookies / private browsing / another browser creates a new identifier.
const DEVICE_COOKIE = 'ma_device';
const DEVICE_TOKEN_TTL = 180 * 24 * 60 * 60;

async function deviceHmac(secret, value) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function resolveDeviceToken(request, env, now) {
  if (!env.DEVICE_TOKEN_SECRET || String(env.DEVICE_TOKEN_SECRET).length < 32) return { hash: '', cookie: '' };
  const cookies = parseCookies(request.headers.get('Cookie') || '');
  const token = String(cookies[DEVICE_COOKIE] || '');
  const parts = token.split('.');
  if (parts.length === 3 && /^[a-f0-9-]{20,80}$/i.test(parts[0]) && /^\d{10,13}$/.test(parts[1])) {
    const expires = Number(parts[1]);
    const payload = parts[0] + '.' + parts[1];
    if (expires > Math.floor(now / 1000) && expires < Math.floor(now / 1000) + DEVICE_TOKEN_TTL + 86400) {
      const expected = await deviceHmac(env.DEVICE_TOKEN_SECRET, payload);
      if (parts[2].length === expected.length && parts[2] === expected) {
        return { hash: await sha256('ma-device-v1:' + parts[0]), cookie: '' };
      }
    }
  }
  const id = crypto.randomUUID();
  const expires = Math.floor(now / 1000) + DEVICE_TOKEN_TTL;
  const payload = id + '.' + expires;
  const signature = await deviceHmac(env.DEVICE_TOKEN_SECRET, payload);
  const value = payload + '.' + signature;
  return {
    hash: await sha256('ma-device-v1:' + id),
    cookie: DEVICE_COOKIE + '=' + value + '; Max-Age=' + DEVICE_TOKEN_TTL + '; Path=/; Domain=.muslimabaya.com; Secure; HttpOnly; SameSite=Lax'
  };
}

function withDeviceCookie(response, device) {
  if (!device || !device.cookie) return response;
  const headers = new Headers(response.headers);
  headers.append('Set-Cookie', device.cookie);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function logDeviceOrderAttempt(env, eventId, deviceHash, phone, now) {
  if (!deviceHash) return 0;
  try {
    await env.DB.prepare('INSERT INTO device_order_log (event_id, device_hash, created_at, phone) VALUES (?, ?, ?, ?) ON CONFLICT(event_id) DO NOTHING')
      .bind(eventId, deviceHash, now, localPhone(phone) || '').run();
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM device_order_log WHERE device_hash = ? AND created_at >= ? AND event_id <> ?')
      .bind(deviceHash, now - 24 * 60 * 60 * 1000, eventId).first();
    return Number(row && row.n) || 0;
  } catch (e) {
    console.log('device_order_log_error', String(e).slice(0, 160));
    return 0;
  }
}

// ---------------- Device fingerprint (added 2026-11-21) ----------------
// checkout.html computes this client-side (canvas/WebGL/screen/font-ish traits, hashed with
// SHA-256 before it ever leaves the browser) and sends it as DeviceFP. It is a second, independent
// device signal alongside the ma_device cookie above: this one survives a cleared cookie or a
// private window, the cookie survives neither. Schema: cloudflare-worker/schema-device-fp.sql.
// Same fail-open rule as every other D1-backed check here: an error never blocks an order.
const DEVICE_FP_RE = /^[a-f0-9]{32,128}$/;

function normalizeDeviceFp(v) {
  const s = String(v || '').trim().toLowerCase();
  return DEVICE_FP_RE.test(s) ? s : '';
}

async function logDeviceFpAttempt(env, eventId, fpHash, phone, now) {
  if (!fpHash) return 0;
  try {
    await env.DB.prepare('INSERT INTO device_fp_log (event_id, fp_hash, created_at, phone) VALUES (?, ?, ?, ?) ON CONFLICT(event_id) DO NOTHING')
      .bind(eventId, fpHash, now, localPhone(phone) || '').run();
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM device_fp_log WHERE fp_hash = ? AND created_at >= ? AND event_id <> ?')
      .bind(fpHash, now - 24 * 60 * 60 * 1000, eventId).first();
    return Number(row && row.n) || 0;
  } catch (e) {
    console.log('device_fp_log_error', String(e).slice(0, 160));
    return 0;
  }
}

// ---------------- WhatsApp order OTP (added 2026-11-21) ----------------
// Only asked for when an order's own fraud-risk score (scoreFraudRisk, above) is already
// review/high -- most orders never touch any of this. Needs three things set as Worker secrets/vars
// and the "Paid WhatsApp OTP" switch in Order Settings before it does anything (see docs/WHATSAPP-OTP-SETUP-BN.md): WHATSAPP_ACCESS_TOKEN,
// WHATSAPP_PHONE_NUMBER_ID and OTP_TOKEN_SECRET (32+ random chars, same idea as
// DEVICE_TOKEN_SECRET above). Without all three, this feature is entirely inactive: handleOrder
// never asks for a code, exactly like before this was added. Schema: cloudflare-worker/schema-otp.sql.
const OTP_SEND_WINDOW_MS = 60 * 60 * 1000;
const OTP_SEND_MAX_PER_WINDOW = 5;
const OTP_RESEND_COOLDOWN_MS = 55 * 1000;
const OTP_CODE_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_WRONG_ATTEMPTS = 5;
const OTP_TOKEN_TTL_MS = 30 * 60 * 1000;
const OTP_HOLD_MS = 15 * 60 * 1000; // longer than a code lives, so a customer still typing is never overtaken
const OTP_DAILY_MAX = 50; // each code costs money: upper limit for the whole shop in 24 hours
const OTP_TEMPLATE_NAME = 'order_otp';
const OTP_TEMPLATE_LANG = 'bn';

function otpConfigured(env) {
  return !!(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.OTP_TOKEN_SECRET && env.DB);
}

function toWhatsAppPhone(localPhoneDigits) {
  // 01XXXXXXXXX -> 8801XXXXXXXXX (Bangladesh E.164 without the leading '+', as Cloud API expects).
  return '880' + localPhoneDigits.slice(1);
}

function jsonOut(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

async function readFormOrigin(request) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return null;
  try {
    const text = await request.text();
    if (text.length > 2048) return null;
    return new URLSearchParams(text);
  } catch (e) {
    return null;
  }
}

async function sendWhatsAppOtpMessage(env, phoneDigits, code) {
  const url = 'https://graph.facebook.com/v21.0/' + env.WHATSAPP_PHONE_NUMBER_ID + '/messages';
  const templateName = env.WHATSAPP_OTP_TEMPLATE || OTP_TEMPLATE_NAME;
  const lang = env.WHATSAPP_OTP_TEMPLATE_LANG || OTP_TEMPLATE_LANG;
  const components = [{ type: 'body', parameters: [{ type: 'text', text: code }] }];
  // Meta stores the "Copy code" button of an authentication template as a URL button and needs the code in it too.
  // WHATSAPP_OTP_BUTTON_SUBTYPE = "none" is for a template without a button.
  const button = env.WHATSAPP_OTP_BUTTON_SUBTYPE || 'url';
  if (button !== 'none') {
    components.push({ type: 'button', sub_type: button, index: '0', parameters: [{ type: 'text', text: code }] });
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.WHATSAPP_ACCESS_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: toWhatsAppPhone(phoneDigits),
      type: 'template',
      template: { name: templateName, language: { code: lang }, components },
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error('whatsapp_send_failed:' + res.status + ':' + text.slice(0, 200));
  return text;
}

async function handleOtpSend(request, env) {
  if (request.method !== 'POST') return jsonOut({ ok: false, error: 'METHOD' }, 405);
  if (!otpConfigured(env)) return jsonOut({ ok: false, error: 'NOT_CONFIGURED', message: 'ফোন ভেরিফিকেশন এখন চালু নেই।' }, 503);
  const form = await readFormOrigin(request);
  if (!form) return jsonOut({ ok: false, error: 'BAD_REQUEST' }, 400);
  const phone = localPhone(form.get('Phone'));
  if (!phone) return jsonOut({ ok: false, error: 'INVALID_PHONE', message: 'সঠিক ফোন নম্বর দিন।' }, 400);
  if (!(await readOrderSettings(env)).mobileVerification) return jsonOut({ ok: false, error: 'SWITCHED_OFF', message: 'ফোন ভেরিফিকেশন এখন চালু নেই।' }, 503);
  const now = Date.now();
  try {
    // A paid message goes only to the phone of an order that is waiting for it, never to any number someone posts here.
    const held = await env.DB.prepare("SELECT phone FROM order_inbox WHERE event_id = ? AND status = 'awaiting_otp'").bind(String(form.get('EventID') || '')).first();
    if (!held || localPhone(held.phone) !== phone) return jsonOut({ ok: false, error: 'NO_ORDER', message: 'কোড পাঠানো যায়নি। কোড ছাড়াই অর্ডার পাঠাতে পারবেন।' }, 400);
    const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM order_otp_log WHERE created_at >= ?').bind(now - 24 * 60 * 60 * 1000).first();
    if (today && Number(today.n) >= OTP_DAILY_MAX) return jsonOut({ ok: false, error: 'DAILY_LIMIT', message: 'এখন কোড পাঠানো যাচ্ছে না। কোড ছাড়াই অর্ডার পাঠাতে পারবেন।' }, 429);
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n, MAX(created_at) AS last FROM order_otp_log WHERE phone = ? AND created_at >= ?')
      .bind(phone, now - OTP_SEND_WINDOW_MS).first();
    if (recent && Number(recent.n) >= OTP_SEND_MAX_PER_WINDOW) {
      return jsonOut({ ok: false, error: 'RATE_LIMIT', message: 'অনেকবার কোড চাওয়া হয়েছে, কিছুক্ষণ পর আবার চেষ্টা করুন।' }, 429);
    }
    if (recent && recent.last && now - Number(recent.last) < OTP_RESEND_COOLDOWN_MS) {
      return jsonOut({ ok: false, error: 'COOLDOWN', message: 'একটু আগেই কোড পাঠানো হয়েছে, কিছুক্ষণ অপেক্ষা করুন।' }, 429);
    }
    const code = String(100000 + Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    const otpHash = await deviceHmac(env.OTP_TOKEN_SECRET, phone + ':' + code);
    await env.DB.prepare('INSERT INTO order_otp_log (phone, otp_hash, created_at, expires_at, attempts) VALUES (?, ?, ?, ?, 0)')
      .bind(phone, otpHash, now, now + OTP_CODE_TTL_MS).run();
    await sendWhatsAppOtpMessage(env, phone, code);
    return jsonOut({ ok: true });
  } catch (e) {
    console.log('otp_send_error', String(e).slice(0, 300));
    return jsonOut({ ok: false, error: 'SEND_FAILED', message: 'কোড পাঠানো যায়নি, একটু পর আবার চেষ্টা করুন।' }, 503);
  }
}

async function issueOtpToken(env, phone, now) {
  const expiry = now + OTP_TOKEN_TTL_MS;
  const payload = phone + '.' + expiry;
  const sig = await deviceHmac(env.OTP_TOKEN_SECRET, payload);
  return payload + '.' + sig;
}

async function verifyOtpToken(env, token, phoneRaw, now) {
  if (!otpConfigured(env) || !token) return false;
  const phone = localPhone(phoneRaw);
  const parts = String(token).split('.');
  if (parts.length !== 3 || parts[0] !== phone) return false;
  const expiry = Number(parts[1]);
  if (!Number.isFinite(expiry) || expiry < now) return false;
  const expected = await deviceHmac(env.OTP_TOKEN_SECRET, parts[0] + '.' + parts[1]);
  return parts[2].length === expected.length && parts[2] === expected;
}

async function handleOtpVerify(request, env) {
  if (request.method !== 'POST') return jsonOut({ ok: false, error: 'METHOD' }, 405);
  if (!otpConfigured(env)) return jsonOut({ ok: false, error: 'NOT_CONFIGURED', message: 'ফোন ভেরিফিকেশন এখন চালু নেই।' }, 503);
  const form = await readFormOrigin(request);
  if (!form) return jsonOut({ ok: false, error: 'BAD_REQUEST' }, 400);
  const phone = localPhone(form.get('Phone'));
  const code = String(form.get('Code') || '').trim();
  if (!phone || !/^\d{4,8}$/.test(code)) return jsonOut({ ok: false, error: 'BAD_REQUEST', message: 'সঠিক কোড দিন।' }, 400);
  const now = Date.now();
  try {
    const row = await env.DB.prepare('SELECT id, otp_hash, expires_at, attempts FROM order_otp_log WHERE phone = ? ORDER BY created_at DESC LIMIT 1')
      .bind(phone).first();
    if (!row) return jsonOut({ ok: false, error: 'NO_CODE', message: 'আগে একটা কোড চান।' }, 400);
    if (now > Number(row.expires_at)) return jsonOut({ ok: false, error: 'EXPIRED', message: 'কোডের মেয়াদ শেষ, নতুন কোড চান।' }, 400);
    if (Number(row.attempts) >= OTP_MAX_WRONG_ATTEMPTS) return jsonOut({ ok: false, error: 'LOCKED', message: 'অনেকবার ভুল হয়েছে, নতুন কোড চান।' }, 400);
    const candidate = await deviceHmac(env.OTP_TOKEN_SECRET, phone + ':' + code);
    if (candidate.length !== row.otp_hash.length || candidate !== row.otp_hash) {
      await env.DB.prepare('UPDATE order_otp_log SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
      return jsonOut({ ok: false, error: 'WRONG_CODE', message: 'ভুল কোড।' }, 400);
    }
    await env.DB.prepare('UPDATE order_otp_log SET verified_at = ? WHERE id = ?').bind(now, row.id).run();
    const token = await issueOtpToken(env, phone, now);
    return jsonOut({ ok: true, token });
  } catch (e) {
    console.log('otp_verify_error', String(e).slice(0, 300));
    return jsonOut({ ok: false, error: 'VERIFY_FAILED', message: 'এই মুহূর্তে যাচাই করা যাচ্ছে না।' }, 503);
  }
}

// ---------------- Meta Conversions API ----------------

function noContent(extra) {
  const h = { 'Cache-Control': 'no-store' };
  if (extra) for (const k in extra) h[k] = extra[k];
  return new Response(null, { status: 204, headers: h });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

function hostOf(value) {
  try { return new URL(value).hostname; } catch (e) { return ''; }
}

function parseCookies(header) {
  const out = {};
  (header || '').split(';').forEach((c) => {
    const i = c.indexOf('=');
    if (i > -1) { const k = c.slice(0, i).trim(); if (k) out[k] = c.slice(i + 1).trim(); }
  });
  return out;
}

async function sha256(value) {
  const data = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const isHashed = (v) => /^[a-f0-9]{64}$/.test(v);

async function hashField(value, normalize) {
  if (value === undefined || value === null) return undefined;
  let v = String(value).trim();
  if (!v) return undefined;
  if (isHashed(v.toLowerCase())) return v.toLowerCase();
  v = normalize ? normalize(v) : v.toLowerCase();
  if (!v) return undefined;
  return sha256(v);
}

// Bangladesh numbers: 01XXXXXXXXX -> 8801XXXXXXXXX ; digits only, no '+'
function normalizePhone(v) {
  let d = String(v).replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 11 && d.charAt(0) === '0') d = '88' + d;
  if (d.length === 10 && d.charAt(0) === '1') d = '880' + d;
  return d;
}

function normalizeName(v) {
  return String(v).trim().toLowerCase().replace(/[\s.,'"\-]+/g, '');
}

function num(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : undefined;
}

function cleanStr(v, max) {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  return s ? s.slice(0, max || 200) : undefined;
}

function cleanContents(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const it of list.slice(0, 50)) {
    if (!it || typeof it !== 'object') continue;
    const id = cleanStr(it.id || it.item_id || it.content_id, 100);
    if (!id) continue;
    const c = { id };
    const q = parseInt(it.quantity, 10);
    if (q > 0) c.quantity = q;
    const p = num(it.item_price !== undefined ? it.item_price : it.price);
    if (p !== undefined) c.item_price = p;
    out.push(c);
  }
  return out.length ? out : undefined;
}


async function handleProfileEvent(request, env, ctx, url, body, profile, hostname) {
  const eventName = String(body.event_name || '');
  const eventId = cleanStr(body.event_id, 120);
  const cookies = parseCookies(request.headers.get('Cookie'));
  const u = body.user_data && typeof body.user_data === 'object' ? body.user_data : {};
  const cd = body.custom_data && typeof body.custom_data === 'object' ? body.custom_data : {};
  const customData = {
    currency: cleanStr(cd.currency, 3) || 'BDT',
    value: num(cd.value),
    contents: cleanContents(cd.contents),
    content_type: cleanStr(cd.content_type, 20),
    order_id: cleanStr(cd.order_id, 120),
    num_items: num(cd.num_items)
  };
  if (customData.contents) customData.content_ids = customData.contents.map((item) => item.id);
  for (const key of Object.keys(customData)) if (customData[key] === undefined) delete customData[key];
  if (eventName === 'PageView' || eventName === 'Lead') delete customData.currency;

  const sourceUrlCandidate = cleanStr(body.event_source_url, 1000);
  const sourceUrl = sourceUrlCandidate && hostOf(sourceUrlCandidate) === hostname
    ? sourceUrlCandidate
    : (request.headers.get('Referer') || undefined);
  const matching = new Set(profile.config.advancedMatching || []);
  const userData = {
    client_ip_address: request.headers.get('CF-Connecting-IP') || undefined,
    client_user_agent: request.headers.get('User-Agent') || undefined,
    fbp: cleanStr(cookies['_fbp'] || u.fbp, 200),
    fbc: validMetaFbc(cookies['_fbc']) || validMetaFbc(u.fbc) || undefined
  };
  if (matching.has('em')) {
    const em = await hashField(u.em || u.email);
    if (em) userData.em = [em];
  }
  if (matching.has('ph')) {
    const ph = await hashField(u.ph || u.phone, normalizePhone);
    if (ph) userData.ph = [ph];
  }
  if (matching.has('fn')) {
    const fn = await hashField(u.fn || u.first_name, normalizeName);
    if (fn) userData.fn = [fn];
  }
  if (matching.has('ln')) {
    const ln = await hashField(u.ln || u.last_name, normalizeName);
    if (ln) userData.ln = [ln];
  }
  if (matching.has('external_id')) {
    const ext = await hashField(u.external_id, (value) => String(value).trim().toLowerCase());
    if (ext) userData.external_id = [ext];
  }
  if (userData.em || userData.ph) userData.country = [await sha256('bd')];
  for (const key of Object.keys(userData)) if (userData[key] === undefined) delete userData[key];

  let metaToken = '';
  let tiktokToken = '';
  try {
    if (profile.metaTokenCiphertext) metaToken = await decryptTrackingToken(profile.metaTokenCiphertext, env);
    if (profile.tiktokTokenCiphertext) tiktokToken = await decryptTrackingToken(profile.tiktokTokenCiphertext, env);
  } catch (error) {
    const code = String(error && error.message || 'TOKEN_DECRYPT_FAILED').slice(0, 80);
    if (profile.metaPixelId) ctx.waitUntil(logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'meta', eventName, eventId, status: 'failed', errorCode: code }));
    if (profile.tiktokPixelId) ctx.waitUntil(logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'tiktok', eventName, eventId: body.tt_event_id, status: 'failed', errorCode: code }));
    return noContent({ 'X-MA-TRACKING': 'credential-error' });
  }

  const tasks = [];
  if (profile.config.events[eventName] === false) {
    if (profile.metaPixelId) tasks.push(logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'meta', eventName, eventId, status: 'skipped', errorCode: 'EVENT_DISABLED' }));
    if (profile.tiktokPixelId) tasks.push(logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'tiktok', eventName, eventId: body.tt_event_id, status: 'skipped', errorCode: 'EVENT_DISABLED' }));
    ctx.waitUntil(Promise.all(tasks));
    return noContent({ 'X-MA-TRACKING': 'event-disabled' });
  }

  if (profile.metaPixelId && metaToken) {
    const claimed = await claimTrackingEvent(env, profile.id, 'meta', eventId);
    if (!claimed) {
      tasks.push(logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'meta', eventName, eventId, status: 'duplicate', errorCode: 'DUPLICATE_EVENT' }));
    } else {
      const event = {
        event_name: eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: eventId,
        action_source: 'website',
        event_source_url: sourceUrl,
        user_data: userData
      };
      if (Object.keys(customData).length) event.custom_data = customData;
      const payload = { data: [event] };
      const testCode = await metaTestEventCodeFor(request, env);
      if (testCode) payload.test_event_code = testCode;
      const endpoint = 'https://graph.facebook.com/' + META_API_VERSION + '/' + encodeURIComponent(profile.metaPixelId) + '/events?access_token=' + encodeURIComponent(metaToken);
      const send = fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        .then(async (response) => {
          let data = {};
          try { data = await response.json(); } catch (error) {}
          const ok = response.ok && !(data.error);
          const retryable = !ok && (response.status === 429 || response.status >= 500);
          let queued = false;
          if (retryable) {
            try { queued = await enqueueTrackingRetry(env, { profileId: profile.id, provider: 'meta', eventId, payload: { hostname, eventName, body: JSON.stringify(payload) } }); } catch (error) {}
          }
          if (!ok && !queued) await releaseTrackingEvent(env, profile.id, 'meta', eventId);
          await logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'meta', eventName, eventId,
            status: ok ? 'sent' : (queued ? 'accepted' : 'failed'), httpStatus: response.status,
            errorCode: ok ? '' : (queued ? 'QUEUED_RETRY' : cleanStr(data.error && data.error.code || 'META_API_ERROR', 80)),
            traceId: cleanStr(data.fbtrace_id, 120) });
        }).catch(async () => {
          let queued = false;
          try { queued = await enqueueTrackingRetry(env, { profileId: profile.id, provider: 'meta', eventId, payload: { hostname, eventName, body: JSON.stringify(payload) } }); } catch (error) {}
          if (!queued) await releaseTrackingEvent(env, profile.id, 'meta', eventId);
          await logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'meta', eventName, eventId, status: queued ? 'accepted' : 'failed', errorCode: queued ? 'QUEUED_RETRY' : 'NETWORK_ERROR' });
        });
      tasks.push(send);
    }
  } else if (profile.metaPixelId) {
    tasks.push(logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'meta', eventName, eventId, status: 'skipped', errorCode: 'META_TOKEN_NOT_CONFIGURED' }));
  }

  const ttEventId = cleanStr(body.tt_event_id || eventId, 120);
  if (profile.tiktokPixelId && tiktokToken && ttEventId) {
    const claimed = await claimTrackingEvent(env, profile.id, 'tiktok', ttEventId);
    if (!claimed) {
      tasks.push(logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'tiktok', eventName, eventId: ttEventId, status: 'duplicate', errorCode: 'DUPLICATE_EVENT' }));
    } else {
      const profileEnv = Object.assign({}, env, { TIKTOK_EAPI_TOKEN: tiktokToken });
      const ttRequest = await buildTikTok(request, profileEnv, body, u, cookies, customData, sourceUrl, profile);
      if (ttRequest) {
        const send = fetch(TIKTOK_ENDPOINT, ttRequest).then(async (response) => {
          let data = {};
          try { data = await response.json(); } catch (error) {}
          const ok = response.ok && Number(data.code) === 0;
          const retryable = !ok && (response.status === 429 || response.status >= 500);
          let queued = false;
          if (retryable) {
            try { queued = await enqueueTrackingRetry(env, { profileId: profile.id, provider: 'tiktok', eventId: ttEventId, payload: { hostname, eventName, body: ttRequest.body } }); } catch (error) {}
          }
          if (!ok && !queued) await releaseTrackingEvent(env, profile.id, 'tiktok', ttEventId);
          await logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'tiktok', eventName, eventId: ttEventId,
            status: ok ? 'sent' : (queued ? 'accepted' : 'failed'), httpStatus: response.status,
            errorCode: ok ? '' : (queued ? 'QUEUED_RETRY' : cleanStr(data.code || 'TIKTOK_API_ERROR', 80)),
            traceId: cleanStr(data.request_id, 120) });
        }).catch(async () => {
          let queued = false;
          try { queued = await enqueueTrackingRetry(env, { profileId: profile.id, provider: 'tiktok', eventId: ttEventId, payload: { hostname, eventName, body: ttRequest.body } }); } catch (error) {}
          if (!queued) await releaseTrackingEvent(env, profile.id, 'tiktok', ttEventId);
          await logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'tiktok', eventName, eventId: ttEventId, status: queued ? 'accepted' : 'failed', errorCode: queued ? 'QUEUED_RETRY' : 'NETWORK_ERROR' });
        });
        tasks.push(send);
      }
    }
  } else if (profile.tiktokPixelId) {
    tasks.push(logTrackingEvent(env, { profileId: profile.id, hostname, provider: 'tiktok', eventName, eventId: ttEventId, status: 'skipped', errorCode: 'TIKTOK_TOKEN_OR_EVENT_ID_MISSING' }));
  }
  if (tasks.length) ctx.waitUntil(Promise.all(tasks));
  return noContent({ 'X-MA-TRACKING': 'profile-routed' });
}

async function handleEvent(request, env, ctx, url) {
  if (url.pathname !== '/_ma/e') return new Response('Not found', { status: 404 });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });

  // Resolve a mapped hostname first. Unmapped legacy hosts keep the existing single-site route.
  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const srcHost = (hostOf(origin) || hostOf(referer)).toLowerCase();
  const requestHost = url.hostname.toLowerCase();
  if (!srcHost || srcHost !== requestHost) return new Response('Forbidden', { status: 403 });
  const mappedProfile = await resolveTrackingProfile(srcHost, env);
  if (!ALLOWED_HOSTS.includes(srcHost) && !mappedProfile) return new Response('Forbidden', { status: 403 });

  const len = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (len > MAX_BODY_BYTES) return new Response('Payload too large', { status: 413 });
  let body;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return new Response('Payload too large', { status: 413 });
    body = JSON.parse(text);
  } catch (e) {
    return new Response('Bad request', { status: 400 });
  }
  if (!body || typeof body !== 'object') return new Response('Bad request', { status: 400 });
  if (mappedProfile) {
    const profileEventName = String(body.event_name || '');
    const profileEventId = cleanStr(body.event_id, 120);
    if (!ALLOWED_EVENTS.includes(profileEventName) || !profileEventId) return new Response('Bad request', { status: 400 });
    return handleProfileEvent(request, env, ctx, url, body, mappedProfile, srcHost);
  }

  const eventName = String(body.event_name || '');
  const eventId = cleanStr(body.event_id, 120);
  if (!ALLOWED_EVENTS.includes(eventName) || !eventId) return new Response('Bad request', { status: 400 });
  // Owner rule: Meta/TikTok get a Purchase only from the order sheet (Apps Script) once an order is
  // Confirmed. A Purchase posted by a browser could be a fake or test order, so it is never forwarded.
  if (BROWSER_BLOCKED_EVENTS.includes(eventName)) return noContent({ 'X-MA-CAPI': 'purchase-server-only' });

  const debug = env.MA_DEBUG === '1';
  // The switch stops Meta only; TikTok's copy of the event is still sent below.
  const [metaOff, metaToken] = await Promise.all([metaTrackingOff(env), metaCapiToken(env)]);
  if (!metaToken) return debug ? json({ skipped: 'META_CAPI_TOKEN not set' }) : noContent({ 'X-MA-CAPI': 'no-token' });

  const cookies = parseCookies(request.headers.get('Cookie'));
  const u = body.user_data && typeof body.user_data === 'object' ? body.user_data : {};

  const userData = {
    client_ip_address: request.headers.get('CF-Connecting-IP') || undefined,
    client_user_agent: request.headers.get('User-Agent') || undefined,
    fbp: cleanStr(cookies['_fbp'] || u.fbp, 200),
    fbc: validMetaFbc(cookies['_fbc']) || validMetaFbc(u.fbc) || undefined
  };
  const em = await hashField(u.em || u.email);
  const ph = await hashField(u.ph || u.phone, normalizePhone);
  const fn = await hashField(u.fn || u.first_name, normalizeName);
  const ln = await hashField(u.ln || u.last_name, normalizeName);
  const ext = await hashField(u.external_id || validVisitorId(cookies._ma_vid), (v) => String(v).trim().toLowerCase());
  if (em) userData.em = [em];
  if (ph) userData.ph = [ph];
  if (fn) userData.fn = [fn];
  if (ln) userData.ln = [ln];
  if (ext) userData.external_id = [ext];
  if (em || ph) userData.country = [await sha256('bd')];
  for (const k of Object.keys(userData)) if (userData[k] === undefined) delete userData[k];

  const cd = body.custom_data && typeof body.custom_data === 'object' ? body.custom_data : {};
  const customData = {
    currency: cleanStr(cd.currency, 3) || 'BDT',
    value: num(cd.value),
    contents: cleanContents(cd.contents),
    content_type: cleanStr(cd.content_type, 20),
    order_id: cleanStr(cd.order_id, 120),
    num_items: num(cd.num_items)
  };
  if (customData.contents) customData.content_ids = customData.contents.map((c) => c.id);
  for (const k of Object.keys(customData)) if (customData[k] === undefined) delete customData[k];
  if (eventName === 'PageView' || eventName === 'Lead') { delete customData.currency; }

  let sourceUrl = cleanStr(body.event_source_url, 1000);
  if (!sourceUrl || !ALLOWED_HOSTS.includes(hostOf(sourceUrl))) sourceUrl = referer || undefined;

  const event = {
    event_name: eventName,
    event_time: Math.floor(Date.now() / 1000),
    event_id: eventId,
    action_source: 'website',
    event_source_url: sourceUrl,
    user_data: userData
  };
  if (Object.keys(customData).length) event.custom_data = customData;

  const payload = { data: [event] };
  const testCode = await metaTestEventCodeFor(request, env);
  if (testCode) payload.test_event_code = testCode;

  const pixelId = (await getSiteSetting(env, 'meta_pixel_id')) || env.META_PIXEL_ID || META_PIXEL_ID;
  const endpoint = 'https://graph.facebook.com/' + META_API_VERSION + '/' + pixelId + '/events?access_token=' + encodeURIComponent(metaToken);
  const send = metaOff ? null : fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });

  // TikTok Events API (only when its token is set and the browser sent a TikTok event_id)
  const ttReq = await buildTikTok(request, env, body, u, cookies, customData, sourceUrl);
  const ttSend = ttReq ? fetch(TIKTOK_ENDPOINT, ttReq) : null;

  if (debug) {
    const r = send ? await send : { status: 'off' };
    let metaBody = null;
    try { if (send) metaBody = await r.json(); } catch (e) { metaBody = null; }
    let tiktok = null;
    if (ttSend) {
      const tr = await ttSend;
      let tb; try { tb = await tr.json(); } catch (e) { tb = null; }
      tiktok = { status: tr.status, body: tb, sent: JSON.parse(ttReq.body).data[0] };
      tiktok.sent = { event: tiktok.sent.event, event_id: tiktok.sent.event_id, user_keys: Object.keys(tiktok.sent.user), properties: tiktok.sent.properties };
    }
    return json({ meta_status: r.status, meta: metaBody, sent_event: { event_name: event.event_name, event_id: event.event_id, user_data_keys: Object.keys(userData), custom_data: event.custom_data }, tiktok });
  }

  // Success lines carry only the event name, event_id and Meta's counters (no customer data, no token),
  // so Workers Logs can show which events Meta accepted and match them with the browser Pixel's eventID.
  if (send) ctx.waitUntil(send.then((r) => r.text().then((t) => {
    if (!r.ok) return console.log('meta_capi_error', r.status, t.slice(0, 500));
    let b = {}; try { b = JSON.parse(t) || {}; } catch (e) {}
    console.log('meta_capi_ok', JSON.stringify({ event_name: eventName, event_id: eventId, events_received: b.events_received, fbtrace_id: b.fbtrace_id, test: !!payload.test_event_code }));
  })).catch((e) => console.log('meta_capi_fetch_error', String(e))));
  if (ttSend) {
    ctx.waitUntil(ttSend.then((r) => r.text().then((t) => {
      // TikTok answers HTTP 200 with a non-zero "code" on errors.
      let c = null; try { c = JSON.parse(t).code; } catch (e) {}
      if (!r.ok || c !== 0) console.log('tiktok_eapi_error', r.status, t.slice(0, 500));
      else console.log('tiktok_eapi_ok', JSON.stringify({ event_name: eventName, event_id: String(body.tt_event_id || '').slice(0, 120) }));
    })).catch((e) => console.log('tiktok_eapi_fetch_error', String(e))));
  }
  return noContent();
}

// ---------------- Landing page relay (shop.muslimabaya.com) ----------------
// The landing page's own code pushes every tracked event to dataLayer as
// {event:'view_item'|'add_to_cart'|'begin_checkout', value, items[], event_id}, and uses
// that same event_id for fbq eventID and ttq event_id. This script forwards those three
// events to /_ma/e so Meta CAPI + TikTok Events API get a deduplicated server copy.
// Not forwarded on purpose: page view (browser has no event_id), generate_lead (the
// page's own worker already sends Lead to Meta), purchase (Apps Script sends it on confirm).
const LANDING_RELAY = `(function(){try{
var MAP={view_item:'ViewContent',add_to_cart:'AddToCart',begin_checkout:'InitiateCheckout'};
var seen={};var idx=0;
function send(e){var n=MAP[e.event];if(!n||!e.event_id||seen[e.event_id+n])return;seen[e.event_id+n]=1;
var items=Array.isArray(e.items)?e.items:[];
var body={event_name:n,event_id:String(e.event_id),tt_event_id:String(e.event_id),event_source_url:location.href,referrer:document.referrer||undefined,
user_data:{em:e.user_email||e.email,ph:e.user_phone||e.phone,fn:e.user_first_name||e.first_name,ln:e.user_last_name||e.last_name,external_id:e.external_id,fbp:e.fbp,fbc:e.fbc},
custom_data:{currency:e.currency||'BDT',value:Number(e.value)||0,content_type:'product',
contents:items.map(function(i){return{id:String(i.item_id||i.id||''),quantity:Number(i.quantity)||1,item_price:Number(i.price)||0}})}};
var p=JSON.stringify(body);
try{if(navigator.sendBeacon&&navigator.sendBeacon('/_ma/e',new Blob([p],{type:'application/json'})))return}catch(x){}
try{fetch('/_ma/e',{method:'POST',headers:{'Content-Type':'application/json'},body:p,keepalive:true})}catch(x){}}
function scan(){var dl=window.dataLayer;if(!dl||!dl.length)return;for(;idx<dl.length;idx++){var e=dl[idx];if(e&&typeof e==='object'&&!('length' in e)&&e.event)send(e)}}
setInterval(scan,700);window.addEventListener('pagehide',scan);
}catch(e){}})();`;

// Microsoft Clarity (free session recordings + heatmaps) for the landing page, same
// project as the main site (vxaqs8nk80). Skipped if the page already loads Clarity.
const LANDING_CLARITY = `(function(c,l,a,r,i,t,y){try{
if(l.querySelector('script[src*="clarity.ms/tag/"]'))return;
c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
c[a]("set","site","landing");
// Speed: insert Clarity after the page is shown (first touch/scroll or idle after load); the queue above keeps calls.
var go=function(){if(go.d)return;go.d=1;if(l.querySelector('script[src*="clarity.ms/tag/"]'))return;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);};
["pointerdown","keydown","touchstart","scroll"].forEach(function(e){c.addEventListener(e,go,{once:true,passive:true});});
c.addEventListener("load",function(){setTimeout(go,2500);},{once:true});
}catch(e){}})(window,document,"clarity","script","vxaqs8nk80");`;

async function serveLanding(request, env) {
  const resp = await fetch(request);
  try {
    const ct = resp.headers.get('Content-Type') || '';
    if (request.method !== 'GET' || !resp.ok || !ct.includes('text/html')) return resp;
    // shop. loads the Pixel itself (landing-shop/tracking.js), so the page is told when the switch is off.
    const off = new URL(request.url).hostname === 'shop.muslimabaya.com' && await metaTrackingOff(env) ? '<script data-cfasync="false">window.MA_META_OFF=1</script>' : '';
    return new HTMLRewriter()
      .on('head', { element(el) { el.prepend(off + '<script data-cfasync="false">' + LANDING_RELAY + '</script><script data-cfasync="false">' + LANDING_CLARITY + '</script>', { html: true }); } })
      .transform(resp);
  } catch (e) {
    return resp;
  }
}

// ---------------- TikTok Events API ----------------

const TIKTOK_PIXEL_ID = 'D6FK9GBC77UC649NNCP0';
const TIKTOK_ENDPOINT = 'https://business-api.tiktok.com/open_api/v1.3/event/track/';
// Our event name -> TikTok standard event (same names the site's own ttq code / GTM TT tags use)
const TIKTOK_EVENT_MAP = { ViewContent: 'ViewContent', AddToCart: 'AddToCart', InitiateCheckout: 'InitiateCheckout', Purchase: 'CompletePayment', Lead: 'SubmitForm' };

// TikTok wants E.164 with '+' before hashing, e.g. +8801712345678
function normalizePhoneE164(v) {
  const d = normalizePhone(v);
  return d ? '+' + d : '';
}

async function buildTikTok(request, env, body, u, cookies, customData, sourceUrl, trackingProfile) {
  // A mapped profile brings its own token in env; the shop's own can also be saved from the admin panel.
  const accessToken = trackingProfile ? env.TIKTOK_EAPI_TOKEN : await tiktokToken(env);
  if (!accessToken) return null;
  const ttEvent = TIKTOK_EVENT_MAP[body.event_name];
  const ttEventId = cleanStr(body.tt_event_id, 120);
  if (!ttEvent || !ttEventId) return null;

  const user = {
    ip: request.headers.get('CF-Connecting-IP') || undefined,
    user_agent: request.headers.get('User-Agent') || undefined,
    ttp: cleanStr(cookies['_ttp'], 200)
  };
  let ttclid = cookies['ttclid'];
  try { ttclid = new URL(sourceUrl || '').searchParams.get('ttclid') || ttclid; } catch (e) {}
  if (ttclid) user.ttclid = cleanStr(ttclid, 500);
  const email = await hashField(u.em || u.email);
  const phone = await hashField(u.ph || u.phone, normalizePhoneE164);
  const ext = await hashField(u.external_id || validVisitorId(cookies._ma_vid), (v) => String(v).trim().toLowerCase());
  if (email) user.email = email;
  if (phone) user.phone = phone;
  if (ext) user.external_id = ext;
  for (const k of Object.keys(user)) if (user[k] === undefined) delete user[k];

  const properties = {};
  if (ttEvent !== 'SubmitForm') {
    properties.currency = customData.currency || 'BDT';
    if (customData.value !== undefined) properties.value = customData.value;
    if (customData.contents) {
      properties.contents = customData.contents.map((c) => {
        const o = { content_id: c.id, content_type: 'product' };
        if (c.quantity) o.quantity = c.quantity;
        if (c.item_price !== undefined) o.price = c.item_price;
        return o;
      });
    }
    properties.content_type = 'product';
    if (customData.order_id) properties.order_id = customData.order_id;
  }

  const page = {};
  if (sourceUrl) page.url = sourceUrl;
  const ref = cleanStr(body.referrer, 1000);
  if (ref) page.referrer = ref;

  const payload = {
    event_source: 'web',
    event_source_id: trackingProfile ? trackingProfile.tiktokPixelId : ((await getSiteSetting(env, 'tiktok_pixel_id')) || env.TIKTOK_PIXEL_ID || TIKTOK_PIXEL_ID),
    data: [{ event: ttEvent, event_time: Math.floor(Date.now() / 1000), event_id: ttEventId, user, page, properties }]
  };
  if (env.TIKTOK_TEST_EVENT_CODE) payload.test_event_code = env.TIKTOK_TEST_EVENT_CODE;
  return { method: 'POST', headers: { 'Content-Type': 'application/json', 'Access-Token': accessToken }, body: JSON.stringify(payload) };
}


// ---------------------------------------------------------------------------------------------------------------
// Website chat → Telegram. The customer's browser posts the id of the message it just sent, with its own Supabase
// session token. The message is read back from Supabase with that token, so row-level security only lets a customer
// report their own message; only fresh customer messages are sent, and each message once (D1). The Telegram bot and
// chat are the ones the order alerts already use (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID secrets), so nothing new has
// to be set up. Supabase URL and key below are the public (publishable) ones the website already ships.
const CHAT_SUPABASE_URL = 'https://aajeqlgwlracqnfycdnb.supabase.co';
const CHAT_SUPABASE_KEY = 'sb_publishable_U0lwxeyIQnccV8kMWUResw_drNDxbfM';

export async function chatAttachmentSignedUrl(attachmentPath, headers) {
  const p = String(attachmentPath || '');
  if (!p || p.length > 500 || p.indexOf('..') >= 0) return '';
  try {
    const encoded = p.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(CHAT_SUPABASE_URL + '/storage/v1/object/sign/support-attachments/' + encoded, {
      method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify({ expiresIn: 600 })
    });
    if (!res.ok) return '';
    const data = await res.json().catch(() => null);
    const signed = String((data && (data.signedURL || data.signedUrl)) || '');
    if (!signed) return '';
    return /^https:\/\//.test(signed) ? signed : CHAT_SUPABASE_URL + '/storage/v1' + (signed.startsWith('/') ? '' : '/') + signed;
  } catch (e) { return ''; }
}

export function chatNotifyText(msg, conv) {
  const lines = ['💬 ওয়েবসাইট চ্যাটে নতুন মেসেজ'];
  const name = String((conv && conv.customer_name) || '').trim();
  const phone = String((conv && conv.customer_phone) || '').trim();
  if (name || phone) lines.push('গ্রাহক: ' + [name, phone].filter(Boolean).join(' · '));
  const pagePath = String((conv && conv.page_path) || '').trim();
  if (pagePath) lines.push('পেজ: https://muslimabaya.com' + (pagePath.startsWith('/') ? '' : '/') + pagePath.slice(0, 200));
  const body = String((msg && msg.body) || '').trim();
  lines.push('মেসেজ: ' + (body ? body.slice(0, 1500) : (msg && msg.attachment_path ? '📎 ছবি/ফাইল' : '—')));
  lines.push('↩️ উত্তর দিতে এই মেসেজে Reply করুন — গ্রাহক চ্যাটেই দেখবেন');
  lines.push('ইনবক্স: https://muslimabaya.com/admin-support-inbox');
  return lines.join('\n');
}

// Send an image to Telegram so it arrives even when Telegram can't use the link itself (webp, or a host it can't
// reach): 1) photo by URL; 2) the Worker downloads it (max 10 MB) and uploads it as a photo; 3) uploaded as a file
// (document), which Telegram accepts for any image type. Returns Telegram's response, or null if all failed.
export async function tgSendImage(api, chatId, url, caption, extra) {
  const base = Object.assign({ chat_id: chatId }, caption ? { caption: String(caption).slice(0, 1000) } : {}, extra || {});
  try {
    const r = await fetch(api + '/sendPhoto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ photo: url }, base)) });
    if (r.ok) return r;
  } catch (e) {}
  let blob = null, type = '';
  try {
    const img = await fetch(url);
    type = String(img.headers.get('content-type') || '').split(';')[0];
    const len = Number(img.headers.get('content-length') || 0);
    if (img.ok && (!len || len <= 10 * 1024 * 1024)) {
      const buf = await img.arrayBuffer();
      if (buf.byteLength && buf.byteLength <= 10 * 1024 * 1024) blob = new Blob([buf], { type: type || 'application/octet-stream' });
    }
  } catch (e) { blob = null; }
  if (!blob) return null;
  const ext = (/image\/(jpeg|png|webp|gif)/.exec(type) || [, 'jpg'])[1].replace('jpeg', 'jpg');
  for (const field of ['photo', 'document']) {
    try {
      const form = new FormData();
      for (const k of Object.keys(base)) form.append(k, typeof base[k] === 'object' ? JSON.stringify(base[k]) : String(base[k]));
      form.append(field, blob, 'image.' + ext);
      const r = await fetch(api + (field === 'photo' ? '/sendPhoto' : '/sendDocument'), { method: 'POST', body: form });
      if (r.ok) return r;
    } catch (e) {}
  }
  return null;
}

// Product id from a chat message: a /product/<id> link in the text, else the page the customer was on.
export function chatProductId(msg, conv) {
  const fromText = /muslimabaya\.com\/product\/([A-Za-z0-9._-]{1,120})/.exec(String((msg && msg.body) || ''));
  if (fromText) return decodeURIComponent(fromText[1]);
  const fromPage = /^\/?product\/([A-Za-z0-9._%-]{1,120})/.exec(String((conv && conv.page_path) || '').trim());
  if (fromPage) { try { return decodeURIComponent(fromPage[1]); } catch (e) { return fromPage[1]; } }
  return '';
}

async function catalogImageFor(productId) {
  if (!productId) return '';
  try {
    const res = await fetch('https://muslimabaya.com/category-products.js', { cf: { cacheTtl: 3600, cacheEverything: true } });
    if (!res.ok) return '';
    return parseCatalogImages(await res.text())[productId] || '';
  } catch (e) { return ''; }
}

export async function handleChatNotify(request, env) {
  const out = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  try {
    const body = await request.json().catch(() => null);
    const messageId = String((body && body.message_id) || '');
    const token = String((body && body.access_token) || '');
    if (!/^[0-9a-f-]{36}$/i.test(messageId) || !/^[A-Za-z0-9._-]{20,4000}$/.test(token)) return out({ ok: false, error: 'bad_request' }, 400);
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return out({ ok: false, skipped: 'not_configured' });
    const headers = { apikey: CHAT_SUPABASE_KEY, Authorization: 'Bearer ' + token };
    const mRes = await fetch(CHAT_SUPABASE_URL + '/rest/v1/support_messages?id=eq.' + messageId + '&select=*', { headers });
    const rows = mRes.ok ? await mRes.json().catch(() => []) : [];
    const msg = Array.isArray(rows) ? rows[0] : null;
    if (!msg || msg.sender_role !== 'customer') return out({ ok: false, error: 'not_found' }, 404);
    if (Date.now() - Date.parse(msg.created_at || 0) > 10 * 60 * 1000) return out({ ok: false, skipped: 'old' });
    if (env.DB) {
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS chat_notify (message_id TEXT PRIMARY KEY, created_at INTEGER)').run();
      const ins = await env.DB.prepare('INSERT OR IGNORE INTO chat_notify (message_id, created_at) VALUES (?, ?)').bind(messageId, Date.now()).run();
      if (!ins.meta || !ins.meta.changes) return out({ ok: true, skipped: 'already_sent' });
    }
    let conv = null;
    try {
      const cRes = await fetch(CHAT_SUPABASE_URL + '/rest/v1/support_conversations?id=eq.' + encodeURIComponent(msg.conversation_id) + '&select=*', { headers });
      const crow = cRes.ok ? await cRes.json().catch(() => []) : [];
      conv = Array.isArray(crow) ? crow[0] : null;
    } catch (e) { conv = null; }
    const api = 'https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN;
    const text = chatNotifyText(msg, conv);
    let tg = null;
    // A photo or file the customer sent: a 10-minute signed link, made with the customer's own session (storage
    // policies let them read only their own conversation folder), is handed to Telegram, which fetches it once and
    // keeps its own copy. Photos arrive as photos; other files (PDF, voice) as documents. Fallback: the text alert.
    const attachUrl = msg.attachment_path ? await chatAttachmentSignedUrl(msg.attachment_path, headers) : '';
    if (attachUrl) {
      const isImage = /^image\//i.test(String(msg.attachment_mime || ''));
      if (isImage) tg = await tgSendImage(api, env.TELEGRAM_CHAT_ID, attachUrl, text);
      else {
        tg = await fetch(api + '/sendDocument', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, caption: text.slice(0, 1000), document: attachUrl })
        }).catch(() => null);
      }
    } else if (text.length <= 1000) {
      // A message about a product (order button, "বিস্তারিত", or sent from a product page): the product's photo
      // with the alert as its caption, so the owner sees which item the customer means.
      const photo = await catalogImageFor(chatProductId(msg, conv));
      if (photo) tg = await tgSendImage(api, env.TELEGRAM_CHAT_ID, photo, text);
    }
    if (!tg || !tg.ok) {
      tg = await fetch(api + '/sendMessage', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: text.slice(0, 4000), link_preview_options: { is_disabled: true } })
      });
    }
    if (!tg.ok && env.DB) await env.DB.prepare('DELETE FROM chat_notify WHERE message_id = ?').bind(messageId).run();
    // Remember which chat this Telegram message belongs to, so a Telegram Reply to it goes back to that customer.
    if (tg.ok && env.DB) {
      try {
        const sent = await tg.clone().json();
        const tgId = sent && sent.result && sent.result.message_id;
        if (tgId) {
          await env.DB.prepare('CREATE TABLE IF NOT EXISTS chat_tg_map (tg_message_id INTEGER PRIMARY KEY, conversation_id TEXT NOT NULL, customer_message_id TEXT, created_at INTEGER)').run();
          await env.DB.prepare('INSERT OR REPLACE INTO chat_tg_map (tg_message_id, conversation_id, customer_message_id, created_at) VALUES (?, ?, ?, ?)').bind(tgId, String(msg.conversation_id), messageId, Date.now()).run();
        }
      } catch (e) { console.log('chat_tg_map_error', String(e)); }
    }
    return out({ ok: tg.ok });
  } catch (e) {
    console.log('chat_notify_error', String(e));
    return out({ ok: false, error: 'failed' }, 500);
  }
}


// ---------------------------------------------------------------------------------------------------------------
// Owner replies from Telegram → the customer's website chat. Telegram posts the owner's messages to /_ma/tg-hook
// (set up by ensureTelegramHook). Only a Reply, in the alert chat (TELEGRAM_CHAT_ID), to a chat alert this Worker
// sent (chat_tg_map) is used; it is saved in Supabase as a team (agent) message, which the customer's open chat
// shows at once. Writing a team message needs Supabase's server key: Worker secret SUPABASE_SERVICE_ROLE_KEY.
// The webhook's secret token is derived from the bot token, so no extra secret is needed for Telegram itself.
const TG_HOOK_URL = 'https://muslimabaya.com/_ma/tg-hook';

export async function telegramHookSecret(env) {
  const data = new TextEncoder().encode(String(env.TELEGRAM_BOT_TOKEN || '') + '|muslimabaya-tg-hook');
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

async function tgReply(env, chatId, replyTo, text) {
  try {
    await fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, reply_parameters: { message_id: replyTo, allow_sending_without_reply: true }, link_preview_options: { is_disabled: true } })
    });
  } catch (e) {}
}

// New-style secret keys (sb_secret_…) go only in the apikey header (they are not JWTs and are refused as a Bearer
// token); a legacy service_role key is a JWT and also goes in Authorization.
export function supabaseServerHeaders(key) {
  const k = String(key || '').trim();
  const h = { apikey: k, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(k)) h.Authorization = 'Bearer ' + k;
  return h;
}

// A Reply to a "new WhatsApp message" alert (sent by Apps Script), or to the owner's own earlier answer, goes to Apps
// Script, which knows the customer and holds the WhatsApp token. Signed with the bot token both sides have. Never
// retried: a lost answer from Apps Script could mean the customer already has the message.
export const WA_ALERT_START = '💬 নতুন WhatsApp মেসেজ';
async function whatsappTelegramReply(env, update, m, replied, ok) {
  const isAlert = String(replied.text || replied.caption || '').startsWith(WA_ALERT_START) && !!(replied.from && replied.from.is_bot);
  const isOwn = !!(replied.from && m.from && !replied.from.is_bot && replied.from.id === m.from.id);
  if (!isAlert && !isOwn) return ok(); // a reply to an order alert or anything else
  const text = String(m.text || '').trim();
  if (!text) { if (isAlert) await tgReply(env, m.chat.id, m.message_id, '⚠️ Telegram থেকে শুধু লেখা উত্তর গ্রাহকের WhatsApp-এ যায়। এটা পাঠানো হয়নি।'); return ok(); }
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS chat_tg_updates (update_id INTEGER PRIMARY KEY, created_at INTEGER)').run();
  const fresh = await env.DB.prepare('INSERT OR IGNORE INTO chat_tg_updates (update_id, created_at) VALUES (?, ?)').bind(Number(update.update_id) || 0, Date.now()).run();
  if (!fresh.meta || !fresh.meta.changes) return ok();
  const payload = JSON.stringify({ replyTo: replied.message_id, messageId: m.message_id, text: text.slice(0, 4000), at: Date.now() });
  let answer = null;
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(env.TELEGRAM_BOT_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('wa-tg-reply|' + payload)));
    const signature = 'sha256=' + Array.from(mac).map((b) => b.toString(16).padStart(2, '0')).join('');
    const res = await fetch(env.ADMIN_API_URL || DEFAULT_ADMIN_API_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, redirect: 'follow',
      body: new URLSearchParams({ RecordType: 'WhatsAppTelegramReply', Payload: payload, Signature: signature }).toString()
    });
    answer = await res.json();
  } catch (e) { console.log('wa_tg_reply_error', String(e)); }
  let note = '';
  if (answer && answer.ok) note = '✅ গ্রাহকের WhatsApp-এ পাঠানো হয়েছে (' + answer.to + ')';
  else if (!answer) note = '⚠️ উত্তরটি গেছে কি না নিশ্চিত হওয়া যায়নি। আবার পাঠানোর আগে ইনবক্সে দেখুন: https://muslimabaya.com/admin-inbox';
  else if (answer.error === 'DUPLICATE' || (answer.error === 'NOT_FOUND' && isOwn)) return ok();
  else if (answer.error === 'NOT_FOUND') note = '⚠️ উত্তরটি যায়নি: এই পুরনো নোটিফিকেশনের গ্রাহক পাওয়া যায়নি। ইনবক্স থেকে দিন: https://muslimabaya.com/admin-inbox';
  else note = '❌ উত্তরটি পাঠানো যায়নি: ' + String(answer.message || answer.error || 'অজানা সমস্যা').slice(0, 300);
  await tgReply(env, m.chat.id, m.message_id, note);
  return ok();
}

export async function handleTelegramHook(request, env) {
  const ok = () => new Response('ok', { status: 200 });
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return ok();
  const got = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (!got || got !== await telegramHookSecret(env)) return new Response('forbidden', { status: 403 });
  const update = await request.json().catch(() => null);
  const m = update && update.message;
  if (!m || !m.chat || String(m.chat.id) !== String(env.TELEGRAM_CHAT_ID)) return ok();
  const replied = m.reply_to_message;
  if (!replied || !replied.message_id || !env.DB) return ok();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS chat_tg_map (tg_message_id INTEGER PRIMARY KEY, conversation_id TEXT NOT NULL, customer_message_id TEXT, created_at INTEGER)').run();
  const row = await env.DB.prepare('SELECT conversation_id FROM chat_tg_map WHERE tg_message_id = ?').bind(replied.message_id).first();
  if (!row) return whatsappTelegramReply(env, update, m, replied, ok);
  // Telegram can deliver an update twice; each update is used once.
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS chat_tg_updates (update_id INTEGER PRIMARY KEY, created_at INTEGER)').run();
  const fresh = await env.DB.prepare('INSERT OR IGNORE INTO chat_tg_updates (update_id, created_at) VALUES (?, ?)').bind(Number(update.update_id) || 0, Date.now()).run();
  if (!fresh.meta || !fresh.meta.changes) return ok();
  const text = String(m.text || m.caption || '').trim();
  if (!text) { await tgReply(env, m.chat.id, m.message_id, '⚠️ এখন Telegram থেকে শুধু লেখা উত্তর গ্রাহকের কাছে যায়। ছবি পাঠাতে ইনবক্স ব্যবহার করুন: https://muslimabaya.com/admin-support-inbox'); return ok(); }
  if (!env.SUPABASE_SERVICE_ROLE_KEY) { await tgReply(env, m.chat.id, m.message_id, '⚙️ উত্তরটি এখনো গ্রাহকের কাছে যায়নি: Cloudflare Worker-এ SUPABASE_SERVICE_ROLE_KEY সেট করা বাকি।'); return ok(); }
  const res = await fetch(CHAT_SUPABASE_URL + '/rest/v1/support_messages', {
    method: 'POST',
    headers: supabaseServerHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
    body: JSON.stringify({ conversation_id: row.conversation_id, sender_role: 'agent', sender_id: null, sender_external_id: 'telegram:' + String((m.from && m.from.id) || ''), body: text.slice(0, 4000) })
  }).catch(() => null);
  if (res && res.ok) {
    // Later replies to this confirmation also go to the same customer.
    await env.DB.prepare('INSERT OR REPLACE INTO chat_tg_map (tg_message_id, conversation_id, customer_message_id, created_at) VALUES (?, ?, NULL, ?)').bind(m.message_id, row.conversation_id, Date.now()).run();
    await tgReply(env, m.chat.id, m.message_id, '✅ গ্রাহকের চ্যাটে পাঠানো হয়েছে');
  } else {
    const detail = res ? res.status : 'network';
    console.log('tg_reply_insert_failed', detail, res ? (await res.text().catch(() => '')).slice(0, 200) : '');
    await tgReply(env, m.chat.id, m.message_id, '❌ উত্তরটি পাঠানো যায়নি (' + detail + ')। ইনবক্স থেকে পাঠান: https://muslimabaya.com/admin-support-inbox');
  }
  return ok();
}

// Points the alert bot's webhook at /_ma/tg-hook, at most once an hour. If the bot already sends its updates to some
// other address, that is left alone and only recorded (D1 kv_flags 'tg_hook_other'), so nothing else breaks.
export async function ensureTelegramHook(env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.DB) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS kv_flags (k TEXT PRIMARY KEY, v TEXT, updated_at INTEGER)').run();
  const last = await env.DB.prepare("SELECT updated_at FROM kv_flags WHERE k = 'tg_hook_checked'").first();
  if (last && Date.now() - Number(last.updated_at || 0) < 3600 * 1000) return;
  await env.DB.prepare("INSERT OR REPLACE INTO kv_flags (k, v, updated_at) VALUES ('tg_hook_checked', '1', ?)").bind(Date.now()).run();
  const api = 'https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN;
  const info = await (await fetch(api + '/getWebhookInfo')).json().catch(() => null);
  const current = String((info && info.result && info.result.url) || '');
  if (current === TG_HOOK_URL) return;
  if (current) {
    await env.DB.prepare("INSERT OR REPLACE INTO kv_flags (k, v, updated_at) VALUES ('tg_hook_other', ?, ?)").bind(current.replace(/[?#].*$/, ''), Date.now()).run();
    return;
  }
  const set = await (await fetch(api + '/setWebhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: TG_HOOK_URL, secret_token: await telegramHookSecret(env), allowed_updates: ['message'] })
  })).json().catch(() => null);
  await env.DB.prepare("INSERT OR REPLACE INTO kv_flags (k, v, updated_at) VALUES ('tg_hook_set', ?, ?)").bind(set && set.ok ? 'ok' : 'failed', Date.now()).run();
}
