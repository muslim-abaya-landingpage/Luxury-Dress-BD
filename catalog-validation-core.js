/* Builds the product list in catalog-validation.json (the server-side price/size check for orders).
   Shared by scripts/build-catalog-validation.mjs (website build) and product-publisher.js (instant
   live update), so both produce exactly the same data. Runs with only `window` set up by
   product-config.js, product-utils.js, category-products.js, product-links-data.js and
   product-catalog-sync.js (in that order); it must not touch the DOM, the network or storage. */
window.__maBuildValidationProducts = function (w) {
  // Published products, plus Scheduled ones (Publish box date): those can be ordered the moment they go live,
  // without waiting for the next build. Draft, Pending, Private and Trash stay out.
  var all = w.maCatalog.normalizeAll(w.CATEGORY_PRODUCTS, w.PRODUCT_LINKS_DATA || {}, { includeUnpublished: true });
  var catalog = {};
  Object.keys(all).forEach(function (k) {
    catalog[k] = all[k].filter(function (p) {
      return p && p.isImageView !== true && (w.maCatalog.isPublishedProduct(p) || (w.maCatalog.isScheduledProduct && w.maCatalog.isScheduledProduct(p) &&
        p.status !== 'draft' && p.status !== 'trash' && p.status !== 'pending' && p.visibility !== 'private'));
    });
  });
  var products = [];
  Object.keys(catalog).forEach(function (category) {
    catalog[category].forEach(function (p) {
      var ab = w.isAbayaProduct(p, category), tp = w.isTwoPieceProduct(p, category);
      var cfg = ab ? w.getAbayaSizeConfig(p) : tp ? w.getTwoPieceSizeConfig(p) : null;
      var sc = w.SITE_LINKS && w.SITE_LINKS.sizeChart;
      var custom = (sc && sc.byCategory && sc.byCategory[category] && sc.byCategory[category].customSize) ||
        (sc && sc.default && sc.default.customSize) || [];
      // Scheduled sale (saleFrom / saleTo): send the sale prices plus the regular prices and the dates, so the
      // order server picks the right one at order time (not at build time). See Operations.gs opsSaleOff_.
      var sale = p._saleRaw || null;
      products.push({
        id: p.id, sku: String(p.sku || '').trim() || p.id, name: p.name, category: category, price: sale ? sale.price : p.price,
        prices: (sale ? sale.priceByType : p.priceByType) || null, sizes: p.sizes || [],
        bodySizes: (cfg && cfg.bodySizes) || [], bodyLabel: (cfg && cfg.bodySizeLabel) || '',
        lengths: ab ? (p.lengthSizes || p.sizes || cfg.lengthSizes) : [],
        dressLengths: (cfg && cfg.dressLengths) || [], palazzoLengths: (cfg && cfg.palazzoLengths) || [],
        lengthLabel: (cfg && cfg.lengthSizeLabel) || '',
        custom: custom, kind: ab ? 'abaya' : tp ? 'two-piece' : 'simple',
        // Size Manager: the old size lists, so the order check keeps existing products' sizes (size-core.js).
        sizeLegacy: w.getSizeLegacySlots(p, category)
      });
      var row0 = products[products.length - 1];
      // Old links of a renamed product (Product Manager slug change): orders and carts that still carry
      // an old ID are matched to this product (Operations.gs opsVerifiedPricing_, cart-drawer.js).
      if (Array.isArray(p.formerIds) && p.formerIds.length) {
        var formerIds = p.formerIds.map(String).filter(function (x) { return /^[A-Za-z0-9][A-Za-z0-9_-]{1,100}$/.test(x) && x !== p.id; }).slice(0, 10);
        if (formerIds.length) row0.formerIds = formerIds;
      }
      if (p.soldIndividually) row0.soldIndividually = true;
      // Owner's own measurements (e.g. Pant Crotch Depth): the order check accepts only these values.
      if (Array.isArray(p.measures) && p.measures.length) {
        row0.measures = p.measures.map(function (m) { return { name: m.name, values: m.values.slice() }; });
      }
      if (p.virtual) row0.virtual = true;
      // Out of stock in the published catalog (Stock 0 / "Out of stock", or every variation sold out or off):
      // the order server refuses it, so a direct product link or an old cart cannot buy it either.
      // The admin's live "In stock" switch (LiveStockOverrides) can still allow it; counted stock is checked too.
      if (w.maCatalog.isInStock && !w.maCatalog.isInStock(p)) row0.soldOut = true;
      if (sale) {
        if (sale.from != null) row0.saleFrom = sale.from;
        if (sale.to != null) row0.saleTo = sale.to;
        if (sale.regularPrice > 0) row0.regularPrice = sale.regularPrice;
        if (sale.regularPriceByType) row0.regularPrices = sale.regularPriceByType;
      }
      // Product Manager variations: only what the order price check needs (no SKU/photo; the before-sale
      // price only when the sale has dates).
      if (Array.isArray(p.globalAttributes) && p.globalAttributes.length) {
        row0.globalAttributes = p.globalAttributes.filter(function (a) { return a && a.variation === true && Array.isArray(a.terms) && a.terms.length; }).map(function (a) {
          return { id: String(a.id || "").slice(0, 40), variation: true };
        });
      }
      var vlist = sale ? sale.variations : p.variations;
      if (Array.isArray(vlist) && vlist.length) {
        row0.variations = vlist.map(function (v) {
          var row = {};
          ['type', 'color', 'size', 'sku'].forEach(function (k) { if (v[k]) row[k] = v[k]; });
          if (Array.isArray(v.globalAttributes)) row.globalAttributes = v.globalAttributes.slice(0, 20).map(function (a) {
            if (!a || !a.id || !(a.termId || a.valueId)) return null;
            return { id: String(a.id).slice(0, 40), termId: String(a.termId || a.valueId).slice(0, 50), name: String(a.name || a.id).slice(0, 60), term: String(a.term || a.value || a.termId).slice(0, 60) };
          }).filter(Boolean);
          if (v.price > 0) row.price = v.price;
          if (sale && v.regularPrice > 0) row.regularPrice = v.regularPrice;
          var vw = (v.saleFrom || v.saleTo) && w.maCatalog.saleWindow ? w.maCatalog.saleWindow(v) : null;
          if (vw && vw.from != null) row.saleFrom = vw.from;
          if (vw && vw.to != null) row.saleTo = vw.to;
          // Disabled or out of stock (Stock status without counted stock): the order server refuses it.
          if (v.enabled === false || v.stockStatus === 'outofstock') row.enabled = false;
          return row;
        });
      }
    });
  });
  var ids = {};
  products.forEach(function (p) { if (ids[p.id]) throw Error('Duplicate product IDs'); ids[p.id] = true; });
  return products;
};
// Delivery charge for the order server (Store settings in Product Manager → SITE_LINKS.delivery).
window.__maValidationDelivery = function (w) {
  return w.maDelivery ? w.maDelivery.settings() : { dhaka: 80, outside: 150, freeQty: 3 };
};
window.__maValidationSources = ['product-config.js', 'product-utils.js', 'category-products.js', 'product-links-data.js', 'product-catalog-sync.js'];
