-- Phase 1 of moving orders to a database (database "ma-orders", the Worker's DB binding).
--
-- orders: one row per website order the Worker checked and accepted (same rules as the Apps Script, copied into
--   cloudflare-worker/order-validate.js). The Google Sheet still gets every order through the Apps Script as
--   before; the sheet's order ID is in order_inbox.order_id (join on event_id). Later phases move the admin panel,
--   courier and stock here.
-- order_edge_checks: what the Worker's check said for each order, to compare with the Apps Script's answer while
--   the switch is on "shadow" (site_settings key edge_order_validation = off | shadow | on).
CREATE TABLE IF NOT EXISTS orders (
  event_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL DEFAULT '[]',
  qty INTEGER NOT NULL DEFAULT 0,
  subtotal INTEGER NOT NULL DEFAULT 0,
  delivery_charge INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  coupon_code TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at);
CREATE INDEX IF NOT EXISTS orders_phone ON orders (phone);

CREATE TABLE IF NOT EXISTS order_edge_checks (
  event_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  mode TEXT NOT NULL,
  verdict TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS order_edge_checks_created ON order_edge_checks (created_at);
