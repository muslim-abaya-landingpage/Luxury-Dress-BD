-- Undo 0007_landing_pages.sql. Deletes every landing page; products and orders are not touched.
DROP TABLE IF EXISTS landing_page_slugs;
DROP TABLE IF EXISTS landing_pages;
