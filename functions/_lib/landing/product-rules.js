/**
 * The storefront's own catalog rules (product-utils.js: photos, sale dates, published / scheduled, stock,
 * delivery), loaded once for the server, so a landing page can never show another price than the product page.
 */
import './window-shim.js';
import '../../../product-utils.js';

const win = globalThis.window;
delete globalThis.window;

/** Runs fn(maCatalog) with this catalog's store settings and sections. fn must not be async. */
export function withRules(settings, sections, fn) {
  win.SITE_LINKS = settings || {};
  win.CATALOG_SECTIONS = sections || [];
  return fn(win.maCatalog, win);
}
