/**
 * GET /api/best-sellers — product IDs that sell best, most ordered first (homepage "বেস্ট সেলার" row).
 *
 * Public, so it returns product IDs only: no quantities, order counts, customers or amounts. Counts real orders
 * from the order sheet (Confirmed, Processing, Shipped, Delivered; never pending, cancelled or fake ones), one
 * vote per order, from the last 90 days. A product needs at least two orders to be listed.
 * Uses the same read-only sheet access as /api/admin-read (GOOGLE_SA_JSON, SHEET_ID).
 */
import { createCore } from '../_lib/gs-core.js';
import { buildEnv } from '../_lib/sheets-shim.js';
import { loadSnapshot } from '../_lib/sheet-snapshot.js';
import { getAccessToken } from '../_lib/google-auth.js';

const DEFAULT_SHEET_ID = '1kHt7Bdd4OnpX0jb1ApBXMZIIYqvmv5q2EyOnPV9HJKo';
const SOLD = new Set(['confirmed', 'processing', 'shipped', 'delivered']);
const DAYS = 90;
const MIN_ORDERS = 2;
const LIMIT = 20;
const TTL_S = 6 * 3600;

/** Time of a date cell: a real date, or text like "12-10-2026" (day first). 0 when unknown. */
export function cellTime(v) {
  if (v && typeof v.getTime === 'function') return v.getTime() || 0;
  const m = /^\s*(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(String(v || ''));
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0;
}

/** rows: order rows in the Apps Script layout (0 date, 9 status, 32 cart JSON), header first. */
export function rankProducts(rows, nowMs) {
  const since = nowMs - DAYS * 86400000;
  const orders = new Map();
  rows.slice(1).forEach((r) => {
    if (!SOLD.has(String(r[9] || '').trim().toLowerCase()) || !(cellTime(r[0]) >= since)) return;
    let items;
    try { items = JSON.parse(String(r[32] || '')); } catch (e) { return; }
    if (items && !Array.isArray(items)) items = items.items;
    if (!Array.isArray(items)) return;
    const ids = new Set(items.map((it) => String((it && (it.id || it.productId || it.productID)) || '').trim()).filter((id) => /^[^\s<>"']{1,120}$/.test(id)));
    ids.forEach((id) => orders.set(id, (orders.get(id) || 0) + 1));
  });
  return [...orders].filter(([, n]) => n >= MIN_ORDERS).sort((a, b) => b[1] - a[1]).slice(0, LIMIT).map(([id]) => id);
}

function json(body, status, maxAge) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': maxAge ? `public, max-age=600, s-maxage=${maxAge}` : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

// One answer is reused for hours (and an error for five minutes), so page views cannot use up the Sheets quota.
let memory = { until: 0, status: 0, body: null };
export function _reset() { memory = { until: 0, status: 0, body: null }; }

export async function handleBestSellers(env, deps = {}) {
  const now = deps.now ? deps.now() : Date.now();
  if (memory.body && now < memory.until) return json(memory.body, memory.status, memory.status === 200 ? TTL_S : 0);
  const keep = (body, status, seconds) => {
    memory = { until: now + seconds * 1000, status, body };
    return json(body, status, status === 200 ? TTL_S : 0);
  };
  if (!env || !env.GOOGLE_SA_JSON) return keep({ ok: false, error: 'NOT_CONFIGURED' }, 503, 300);
  try {
    const fetchImpl = deps.fetch || fetch;
    const token = await getAccessToken(env.GOOGLE_SA_JSON, fetchImpl, now);
    const snapshot = await loadSnapshot({ spreadsheetId: env.SHEET_ID || DEFAULT_SHEET_ID, token, sheets: ['Online Order'], fetchImpl, nowMs: now });
    const shim = buildEnv(snapshot);
    const sheet = shim.SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
    return keep({ ok: true, ids: rankProducts(createCore(shim).readOnlineOrderRows_(sheet), now) }, 200, TTL_S);
  } catch (e) {
    return keep({ ok: false, error: 'READ_FAILED' }, 503, 300);
  }
}

export async function onRequestGet({ request, env, waitUntil }) {
  const cache = globalThis.caches && globalThis.caches.default;
  const key = new Request(new URL('/api/best-sellers', request.url).toString());
  const hit = cache && await cache.match(key);
  if (hit) return hit;
  const res = await handleBestSellers(env);
  if (cache && res.status === 200) waitUntil(cache.put(key, res.clone()));
  return res;
}
