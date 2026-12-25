/* Dedicated shop subdomain. Keep the base catalog and order proxy intact. */
window.LANDING_CONFIG.brand.siteUrl = 'https://shop.muslimabaya.com/';
/* Texts, photos, products and prices saved in the admin panel; _worker.js puts them in the page as SHOP_LIVE. */
if (window.SHOP_LIVE) for (const [key, value] of Object.entries(window.SHOP_LIVE)) {
  const own = window.LANDING_CONFIG[key];
  window.LANDING_CONFIG[key] = Array.isArray(value) ? value : { ...own, ...value };
}
