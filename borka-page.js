/**
 * /borka — the borka sets of the shop on one page (maCatalog.borkaSets in product-utils.js).
 * Loaded only by borka.html, after product-catalog-loader.js and before category-renderer.js.
 */
(function () {
  if (!window.maCatalog || !window.CATEGORY_PRODUCTS) return;
  window.CATEGORY_PRODUCTS.borka = window.maCatalog.borkaSets(window.CATEGORY_PRODUCTS);
  window.CATEGORY_META = window.CATEGORY_META || {};
  window.CATEGORY_META.borka = { title: "বোরকা কালেকশন (Borka)" };
  // This page is not one of the in-place switching categories: its menu links open normally, so the
  // address, the page title and the products always belong together (also with the Back button).
  window.__shopCategorySpaInit = true;
})();
