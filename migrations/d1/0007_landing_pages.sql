-- Landing Page Manager, phase 1 (database "ma-orders": Pages binding ORDERS_DB, Worker binding DB).
-- Only adds new tables; nothing that exists is changed.
--
-- landing_pages: one row per landing page. Product name, price, stock, sizes and colours are never copied here:
--   the page reads them from the catalog by product_id each time it is opened. overrides_json holds only the
--   texts, photos and SEO the owner typed for this page.
--   status: draft | published | archived | deleted (deleted rows stay, so later order reports keep the page name).
--   version goes up on every save; an edit made on an old copy is refused instead of overwriting a newer one.
-- landing_page_slugs: every address a page has had. The current one is landing_pages.slug; the older ones redirect.
CREATE TABLE IF NOT EXISTS landing_pages (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  product_id TEXT NOT NULL,
  template TEXT NOT NULL DEFAULT 'premium-fashion',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived', 'deleted')),
  overrides_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  updated_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS landing_pages_status ON landing_pages (status, updated_at);
CREATE INDEX IF NOT EXISTS landing_pages_product ON landing_pages (product_id);

CREATE TABLE IF NOT EXISTS landing_page_slugs (
  slug TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS landing_page_slugs_page ON landing_page_slugs (page_id);
