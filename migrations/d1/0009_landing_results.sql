-- Landing Page Manager: which page and which ad an order came from, and visitors per page (database "ma-orders":
-- Pages binding ORDERS_DB, Worker binding DB). Only adds new tables; nothing that exists is changed.
--
-- landing_orders: one row per order sent from a landing page, written by the Worker with the order itself
--   (order_inbox / orders have the order; join on event_id). No name, phone or address here.
--   page_id: landing_pages.id, or 'shop' for shop.muslimabaya.com. rejected = 1 when the order was refused.
-- landing_visits: one row per page, Dhaka date and visitor (a random ID of the browser, no personal data).
CREATE TABLE IF NOT EXISTS landing_orders (
  event_id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  product_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  rejected INTEGER NOT NULL DEFAULT 0,
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  utm_content TEXT NOT NULL DEFAULT '',
  utm_term TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  adset_id TEXT NOT NULL DEFAULT '',
  ad_id TEXT NOT NULL DEFAULT '',
  fbclid TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS landing_orders_page ON landing_orders (page_id, created_at);

CREATE TABLE IF NOT EXISTS landing_visits (
  page_id TEXT NOT NULL,
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  utm_source TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (page_id, day, visitor)
) WITHOUT ROWID;
