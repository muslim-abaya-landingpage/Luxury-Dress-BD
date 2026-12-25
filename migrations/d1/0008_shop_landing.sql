-- shop.muslimabaya.com texts, photos and product choice, edited in the admin panel (database "ma-orders": Pages
-- binding ORDERS_DB). Only adds a table; nothing that exists is changed.
-- One row per save, the newest one is live, so an earlier save can be brought back.
-- content_json never holds a price: prices come from the catalog product each time the page is opened.
CREATE TABLE IF NOT EXISTS shop_landing_versions (
  version INTEGER PRIMARY KEY,
  content_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL DEFAULT ''
);
