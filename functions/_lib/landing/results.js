/**
 * Visitors and orders per landing page (tables of migrations/d1/0009_landing_results.sql). Orders are written by the
 * Worker (cloudflare-worker/landing-orders.js). Page 'shop' is shop.muslimabaya.com. Days are Dhaka dates.
 */
const DAY = 86400000, DHAKA = 6 * 3600000;
export const SHOP_PAGE = 'shop';
export const dhakaDay = (ms) => new Date(ms + DHAKA).toISOString().slice(0, 10);
const line = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** One row per page, day and visitor; true when it was kept. Only a published page is counted. */
export async function recordVisit(db, input, now) {
  const page = String((input && input.page) || ''), visitor = String((input && input.visitor) || '');
  if (!/^v\.[a-z0-9]{8,40}$/.test(visitor)) return false;
  if (page !== SHOP_PAGE) {
    if (!/^lp_[0-9a-f]{18}$/.test(page)) return false;
    if (!await db.prepare("SELECT id FROM landing_pages WHERE id = ? AND status = 'published'").bind(page).first()) return false;
  }
  await db.prepare('INSERT OR IGNORE INTO landing_visits (page_id, day, visitor, utm_source, utm_campaign) VALUES (?, ?, ?, ?, ?)')
    .bind(page, dhakaDay(now), visitor, line(input.source, 80), line(input.campaign, 150)).run();
  return true;
}

const ORDERS = "FROM landing_orders l LEFT JOIN order_inbox o ON o.event_id = l.event_id WHERE l.rejected = 0 AND COALESCE(o.status, '') <> 'rejected' AND l.created_at >= ?";

/**
 * The figures of the last `days` Dhaka days (0 = all): {total, pages: {id: {visitors, orders, value}}, ads: [...]}.
 * Orders are the ones customers placed; whether they were confirmed or delivered is in the order sheet.
 * null = the tables are not there yet.
 */
export async function results(db, days, now) {
  days = [1, 7, 30, 90].includes(Number(days)) ? Number(days) : 0;
  const from = days ? dhakaDay(now - (days - 1) * DAY) : '';
  const fromMs = days ? Date.parse(from + 'T00:00:00Z') - DHAKA : 0;
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
  try {
    const [visits, everyone, orders, adVisits, adOrders] = await Promise.all([
      all('SELECT page_id, COUNT(DISTINCT visitor) AS n FROM landing_visits WHERE day >= ? GROUP BY page_id', from),
      all('SELECT COUNT(DISTINCT visitor) AS n FROM landing_visits WHERE day >= ?', from),
      all('SELECT l.page_id, COUNT(*) AS n, SUM(l.total) AS value ' + ORDERS + ' GROUP BY l.page_id', fromMs),
      all('SELECT page_id, utm_source, utm_campaign, COUNT(DISTINCT visitor) AS n FROM landing_visits WHERE day >= ? GROUP BY page_id, utm_source, utm_campaign', from),
      all('SELECT l.page_id, l.utm_source, l.utm_campaign, COUNT(*) AS n, SUM(l.total) AS value ' + ORDERS + ' GROUP BY l.page_id, l.utm_source, l.utm_campaign', fromMs),
    ]);
    const pages = {}, ads = new Map();
    const at = (id) => (pages[id] = pages[id] || { visitors: 0, orders: 0, value: 0 });
    visits.forEach((r) => { at(r.page_id).visitors = r.n; });
    orders.forEach((r) => { at(r.page_id).orders = r.n; at(r.page_id).value = r.value || 0; });
    const ad = (r) => {
      const key = JSON.stringify([r.page_id, r.utm_source, r.utm_campaign]);
      if (!ads.has(key)) ads.set(key, { page: r.page_id, source: r.utm_source, campaign: r.utm_campaign, visitors: 0, orders: 0, value: 0 });
      return ads.get(key);
    };
    adVisits.forEach((r) => { ad(r).visitors = r.n; });
    adOrders.forEach((r) => { ad(r).orders = r.n; ad(r).value = r.value || 0; });
    const total = { visitors: everyone[0].n, orders: 0, value: 0 };
    Object.values(pages).forEach((p) => { total.orders += p.orders; total.value += p.value; });
    return { days, total, pages, ads: [...ads.values()].sort((a, b) => b.orders - a.orders || b.visitors - a.visitors).slice(0, 200) };
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return null;
    throw e;
  }
}
