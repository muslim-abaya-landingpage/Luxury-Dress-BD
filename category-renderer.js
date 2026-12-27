/* ============================================================================
   category-renderer.js — ফাইলের মূল সেকশনগুলো (উপর থেকে নিচে সাজানো):

   1. CSS LINK করা / ক্যাটাগরি কী হেল্পার              (এখান থেকে শুরু)
   2. কার্ট স্টেট ও কার্টে প্রোডাক্ট যোগ করার লজিক        ("shopCartCtx" থেকে)
   3. কোয়ান্টিটি স্টেপার (+/- বাটন)                     ("buildShopCardQtyStepper")
   4. কুইক-ভিউ মডাল — গ্যালারি/HTML বিল্ডার              ("collectGalleryImages")
   5. কুইক-ভিউ মডাল — ইভেন্ট বাইন্ডিং                    ("bindPqvInteractions")
   6. মোবাইল স্টিকি অর্ডার বার                          ("ensureStickyOrderBarStyles")
   7. কুইক-ভিউ প্যানেলের সম্পূর্ণ HTML                    ("buildQuickViewPanelHtml")
   8. গ্লোবাল ক্লিক হ্যান্ডলার (কার্ট/বাই নাউ ক্লিক ধরা)   ("onGlobalShopCartClick")
   9. পেজ বুট/ইনিশিয়ালাইজেশন শিডিউলিং                   ("getShopBootSpec")
   10. সাইডবার ও ফিল্টার (কালার, প্রাইস, ক্যাটাগরি লিস্ট)  ("getCategoryNavList")
   11. ★ প্রোডাক্ট কার্ডের ছবি ব্লক                       ("buildCardImageBlock")
   12. ★ প্রোডাক্ট কার্ডের মূল HTML — কার্ট বাটন/Send
       Message/দাম/নাম সব এখানে তৈরি হয়                  ("buildProductCard")
   13. URL / ক্যাটাগরি কী রাউটিং হেল্পার                 ("getPageSearchQuery")
   14. ক্যাটাগরি পেজ কন্ট্রোল বাইন্ডিং (ফিল্টার/সর্ট)      ("bindShopCategoryControls")
   15. SPA নেভিগেশন (মেনু ক্লিকে রিলোড ছাড়া পেজ বদলানো)   ("softSwitchShopCategory")
   16. ★ ক্যাটাগরি পেজ রেন্ডার — পেজ লোড হলে এখান থেকেই
       সব শুরু হয়                                        ("renderCategory")

   ★ চিহ্নিত সেকশনগুলোই সবচেয়ে বেশি এডিট করা লাগতে পারে (বাটনের লেখা/আইকন,
   কার্ড লেআউট)। বাকিগুলো মূলত ভেতরের লজিক — হাত না দেওয়াই ভালো।
   ============================================================================ */

function productStockStatus(p) {
  if (window.maCatalog && typeof window.maCatalog.getStockStatus === "function") {
    return window.maCatalog.getStockStatus(p);
  }
  if (typeof window.getStockStatus === "function") {
    return window.getStockStatus(p);
  }
  return {
    inStock: true,
    qty: null,
    label: "In Stock",
    badge: "In Stock",
    buttonLabel: "Add to Cart"
  };
}
/** Same stock row as the order check (colour · size, size, colour, pool); see product-utils.js stockLineKey. */
function shopStockLineKey(product, line) {
  var keyFn = window.stockLineKey || (window.maCatalog && window.maCatalog.stockLineKey);
  if (typeof keyFn === "function") return keyFn(product, line);
  return String((line && (line.size || line.selectedSize || line.color)) || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function productIsInStock(p) {
  return productStockStatus(p).inStock !== false;
}
function stockImageBadgeHtml(p) {
  var st = productStockStatus(p);
  if (!st.inStock) {
    return '<span class="product-sale-badge product-soldout-badge">Sold Out</span>';
  }
  // No "In Stock" badge on cards (the top-right corner holds the wishlist heart).
  return '<span class="product-sale-badge">Sale</span>';
}

function ensureCategoryStyles() {
  if (!document.getElementById("ma-card-btn-row")) {
    var btnCss = document.createElement("style");
    btnCss.id = "ma-card-btn-row";
    btnCss.textContent =
      // Even cards (do not remove; tests/e2e/card-alignment.spec.cjs checks it): same height per row, the
      // price/order row sits at the bottom. The title keeps its own natural height (1 or 2 lines, whatever it
      // needs) instead of always reserving 2 lines, so a short name does not leave an empty gap above the price.
      ".product-grid>.card{display:flex!important;flex-direction:column!important;height:100%}" +
      ".product-grid>.card>.card-foot{display:flex!important;flex-direction:column!important;flex:1 1 auto!important}" +
      ".product-grid>.card .card-bottom-row{margin-top:auto!important;padding-top:8px!important}" +
      // Narrow screens: override this injected row rule after it is created.
      "@media(max-width:640px){" +
      "body.shop-page .product-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}" +
      "body.shop-page .product-grid>.card{min-width:0!important;max-width:100%!important;overflow:hidden!important;box-sizing:border-box!important}" +
      "body.shop-page .product-grid>.card>.card-foot{min-width:0!important;max-width:100%!important;box-sizing:border-box!important}" +
      "body.shop-page .product-grid>.card .card-title-btn{min-width:0!important;max-width:100%!important;flex:1 1 100%!important}" +
      "body.shop-page .product-grid>.card .card-title-text{display:-webkit-box!important;-webkit-box-orient:vertical!important;-webkit-line-clamp:2!important;overflow:hidden!important;overflow-wrap:anywhere!important;line-height:1.35!important;min-height:0!important}" +
      "body.shop-page .product-grid>.card .card-bottom-row{min-width:0!important}" +
      "body.shop-page .product-grid>.card .card-cta{flex:0 0 auto!important;min-height:40px!important;padding:0 14px!important;font-size:12px!important}" +
      "body.shop-page .wrap{padding-left:12px!important;padding-right:12px!important}" +
      "}" +
      "@media(max-width:360px){body.shop-page .product-grid{gap:7px!important}body.shop-page .product-grid>.card .card-cta{font-size:11px!important;min-height:38px!important;padding:0 10px!important}}";
    document.head.appendChild(btnCss);
  }
  // ⚠️ SPEED FIX — this used to unconditionally overwrite .href on links
  // that the page's own <head> already declares, using DIFFERENT
  // cache-busting query strings ("?v=20260603vc14" here vs
  // "?v=20260603wholesale" / "?v=20260603cart14" in the HTML). A stylesheet
  // <link> re-fetches whenever its href string changes, so on every single
  // category-page load this silently downloaded category-sidebar.css (45KB),
  // qty-stepper.css, and shop-page.css a SECOND time under a different URL —
  // pure wasted bandwidth/latency, on top of whatever the HTML already loaded.
  // Fix: only set href when WE create the link (page didn't already have
  // one). If the HTML already declared it, leave its href alone.
  var link =
    document.getElementById("category-sidebar-css") ||
    document.querySelector('link[href*="category-sidebar.css"]');
  if (!link) {
    link = document.createElement("link");
    link.id = "category-sidebar-css";
    link.rel = "stylesheet";
    link.href = "/category-sidebar.css?v=a2802331aca08263";
    document.head.appendChild(link);
  }
  var qtyLink =
    document.getElementById("qty-stepper-css") ||
    document.querySelector('link[href*="qty-stepper.css"]');
  if (!qtyLink) {
    qtyLink = document.createElement("link");
    qtyLink.id = "qty-stepper-css";
    qtyLink.rel = "stylesheet";
    qtyLink.href = "/qty-stepper.css?v=cb5533d3baadf468";
    document.head.appendChild(qtyLink);
  }
  // shop-page.css: only touch it if this page genuinely never declared it
  // (it always does on shop/category pages) — otherwise leave the
  // HTML-declared version alone so it isn't fetched twice.
  var shopLink = document.querySelector('link[href*="shop-page.css"]');
  if (!shopLink) {
    shopLink = document.createElement("link");
    shopLink.rel = "stylesheet";
    shopLink.href = "/shop-page.css?v=f0ba02db5efc956f";
    document.head.appendChild(shopLink);
  }
}

/** Category key on <html> (SEO) or <body> (legacy SPA). */
function getShopCategoryKey() {
  var root = document.documentElement;
  var body = document.body;
  var raw =
    (root && root.getAttribute("data-shop-category")) ||
    (body && body.getAttribute("data-shop-category")) ||
    shopCartCtx.categoryKey ||
    "";
  var key = String(raw).trim();
  key = key.replace(/^\/+|\/+$/g, "");
  key = key.replace(/[^A-Za-z0-9_/-]/g, "");
  return key;
}

function setShopCategoryKey(key) {
  if (!key) return;
  var root = document.documentElement;
  var body = document.body;
  
  // সেফটি কন্ডিশন: HTML উপাদানগুলো আসলেই রেডি কি না তা চেক করা
  if (root && typeof root.setAttribute === "function") {
    root.setAttribute("data-shop-category", key);
  }
  if (body && typeof body.setAttribute === "function") {
    body.setAttribute("data-shop-category", key);
  }
}
// আপনার ফাইলের পরবর্তী ফাংশনটি ঠিক এখান থেকে স্বাভাবিকভাবে চলতে থাকবে...
function maShopBagIcon(size) {
  // size না থাকলে বা ভুল থাকলে ডিফল্ট ১৮ হবে
  var s = parseInt(size, 10) || 18; 
  return (
    '<span class="ma-shop-bag-ico muslim-abaya-btn-ico" aria-hidden="true">' +
    '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
    '<path d="M6 6h15l-1.5 9h-12z"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>' +
    '<path d="M6 6L5 3H2"/></svg></span>'
  );
}
function fireShopViewContent(product, categoryKey) {
  if (!product) return;
  var cat =
    categoryKey ||
    getShopCategoryKey() ||
    "";
  var defaultType =
    typeof getDefaultProductType === "function" ? getDefaultProductType(product, cat) : "";
  var price =
    typeof resolveProductPrice === "function"
      ? resolveProductPrice(product, cat, defaultType)
      : parseInt(product.price, 10) || 0;
  var payload = {
    content_type: "product",
    currency: "BDT",
    content_ids: [String(product.id || product.name || "")],
    content_name: String(product.name || ""),
    value: price
  };
  if (cat) payload.content_category = cat;
  if (typeof pushTrackingEvent === "function") {
    pushTrackingEvent("ViewContent", payload);
  } else if (typeof window !== "undefined") {
    window.dataLayer = window.dataLayer || [];
    var dlPayload = Object.assign({ event: "ViewContent" }, payload);
    if (typeof applyMetaTrackingFields === "function") {
      dlPayload = applyMetaTrackingFields(dlPayload);
    }
    window.dataLayer.push(dlPayload);
  }
}
function displayFabricLabel(fabric, fallback) {
  var raw = String(fabric || "").trim() || String(fallback || "Premium Georgette").trim();
  if (typeof formatFabricLabelEn === "function") return formatFabricLabelEn(raw);
  return raw;
}
function syncShopScrollHeights() {
  if (!document.body || !document.body.classList.contains("shop-page")) return;
  var header = document.getElementById("site-header-mount");
  var root = document.documentElement;
  if (header && header.offsetHeight) {
    root.style.setProperty("--site-header-h", header.offsetHeight + "px");
  }
}
function bindShopScrollHeights() {
  if (window.__shopScrollHeightsBound) return;
  window.__shopScrollHeightsBound = true;
  syncShopScrollHeights();
  window.addEventListener("resize", syncShopScrollHeights);
  if (typeof ResizeObserver !== "undefined") {
    var ro = new ResizeObserver(syncShopScrollHeights);
    ["site-header-mount", "site-footer-mount"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) ro.observe(el);
    });
  }
  window.setTimeout(syncShopScrollHeights, 500);
  window.setTimeout(syncShopScrollHeights, 1500);
}
function markCategoryReady() {
  document.documentElement.classList.add("category-ready");
  bindShopScrollHeights();
}
function shopBreadcrumbVariants(html) {
  return {
    mobile: html.replace(
      "class='shop-breadcrumb'",
      "class='shop-breadcrumb shop-breadcrumb--mobile'"
    ),
    desktop: html.replace(
      "class='shop-breadcrumb'",
      "class='shop-breadcrumb shop-breadcrumb--desktop'"
    ),
  };
}
function shopHref(route) {
  if (typeof window.siteHref === "function") return window.siteHref(route);
  var r = String(route || "/").split("?")[0];
  var query =
    String(route || "").indexOf("?") >= 0
      ? "?" + String(route).split("?").slice(1).join("?")
      : "";
  if (!r || r === "/") {
    if (typeof window !== "undefined" && window.location && window.location.protocol !== "file:")
      return "/" + query;
    return "index.html" + query;
  }
  if (r.charAt(0) === "/") r = r.slice(1);
  if (!/\.html?$/i.test(r)) r += ".html";
  return r + query;
}
function fixShopPageLinks(root) {
  if (!root) return;
  root.querySelectorAll("a[href]").forEach(function (a) {
    var href = a.getAttribute("href") || "";
    if (
      !href ||
      href.indexOf("http") === 0 ||
      href.indexOf("mailto:") === 0 ||
      href.indexOf("tel:") === 0 ||
      href.indexOf("#") === 0
    )
      return;
    if (href.charAt(0) === "/" || /^\/[A-Za-z]:/.test(href)) {
      a.setAttribute("href", shopHref(href));
    }
  });
}
/* ----------------------------------------------------------------------
   SECTION 2: কার্ট স্টেট ও কার্টে প্রোডাক্ট যোগ করার লজিক
   কোন প্রোডাক্ট কার্টে আছে, কত quantity, সাইজ/টাইপ অনুযায়ী মার্জ করা —
   এই লজিক এখানে। সাধারণত এখানে হাত না দেওয়াই নিরাপদ।
   ---------------------------------------------------------------------- */
var shopCartCtx = {
  root: null,
  products: [],
  categoryKey: "",
  gridHtml: null,
  gridClassName: "",
  lastCartAddKey: "",
  lastCartAddAt: 0
};
function getActivePqvScope() {
  var root = shopCartCtx.root;
  if (root && root.classList.contains("shop-product-detail") && root.querySelector(".pqv-muslim-abaya")) {
    return root;
  }
  return null;
}
function productFullPageHref(product) {
  var id = product && product.id ? String(product.id) : "";
  if (!id) return "product.html";
  return "product.html?id=" + encodeURIComponent(id);
}
function syncShopCartBadge() {
  if (typeof syncCartBadgeFromStore === "function") {
    syncCartBadgeFromStore();
    return;
  }
  var lines = typeof loadStoreCart === "function" ? loadStoreCart({ readOnly: true }) : [];
  if (typeof refreshCartBadgeUI === "function") refreshCartBadgeUI(lines);
  else if (typeof updateCartBadge === "function") updateCartBadge(lines);
}
function resolveTwoPieceCartLength(item, sizeValue) {
  var picked = String(sizeValue || "").trim();
  if (/^Palazzo\s/i.test(picked)) {
    // Only a palazzo length was chosen: keep the product's dress length in front of it.
    var cfgP = typeof getTwoPieceSizeConfig === "function" ? getTwoPieceSizeConfig(item) : null;
    return ((cfgP && cfgP.lengthSizeLabel) || "37-38 inch") + " · " + picked;
  }
  if (picked) return picked;
  if (item && Array.isArray(item.sizeSpecs) && item.sizeSpecs.length) {
    return item.sizeSpecs
      .map(function (row) {
        var label = String((row && row.label) || "").trim();
        var value = String((row && row.value) || "").trim();
        return (label + " " + value).trim();
      })
      .filter(Boolean)
      .join(" | ");
  }
  var tpCfg = typeof getTwoPieceSizeConfig === "function" ? getTwoPieceSizeConfig(item) : null;
  return (tpCfg && tpCfg.lengthSizeLabel) || "37-38 inch";
}
function resolveTwoPieceCartBody(item, bodyValueOpt) {
  var picked = String(bodyValueOpt || "").trim();
  if (picked) return picked;
  var tpCfg = typeof getTwoPieceSizeConfig === "function" ? getTwoPieceSizeConfig(item) : null;
  return (tpCfg && tpCfg.bodySizeLabel) || "42 (Free size)";
}
/** Size Manager fields for this product (size-storefront.js), or null when it keeps the old size pickers. */
function shopSizeTemplate(p, categoryKey) {
  return window.maSizeStore ? window.maSizeStore.resolveFor(p, categoryKey) : null;
}
function buildShopCartLineSizeKey(item, sizeValue, categoryKey, bodyValueOpt, sizedOpt) {
  if (sizedOpt) return sizedOpt.size;
  var isAbaya = typeof isAbayaProduct === "function" && isAbayaProduct(item, categoryKey);
  var isTwoPiece = typeof isTwoPieceProduct === "function" && isTwoPieceProduct(item, categoryKey);
  if (isTwoPiece && typeof formatTwoPieceCartSize === "function") {
    return formatTwoPieceCartSize(
      resolveTwoPieceCartLength(item, sizeValue),
      resolveTwoPieceCartBody(item, bodyValueOpt)
    );
  }
  var abayaCfg = isAbaya && typeof getAbayaSizeConfig === "function" ? getAbayaSizeConfig(item) : null;
  var pickedLength =
    String(sizeValue || "").trim() ||
    (abayaCfg ? abayaCfg.lengthSizes[0] : "50");
  if (isAbaya && typeof formatAbayaCartSize === "function") {
    return formatAbayaCartSize(pickedLength, bodyValueOpt);
  }
  return pickedLength;
}
function shopCartHasMatchingLine(item, sizeValue, categoryKey, bodyValueOpt, sizedOpt) {
  var id = String(item && item.id || "").trim();
  if (!id) return false;
  var sizeKey = buildShopCartLineSizeKey(item, sizeValue, categoryKey, bodyValueOpt, sizedOpt);
  var probe = {
    id: id,
    size: sizeKey,
    color: (item && (item.color || item.colorLabel)) || "",
    colorLabel: (item && (item.colorLabel || item.color)) || "",
    productType: (item && (item._cartType || item.productType)) || "",
    category: categoryKey || (item && item.category) || ""
  };
  var mergeKey =
    typeof cartLineMergeKey === "function"
      ? cartLineMergeKey(probe)
      : id + "|" + sizeKey;
  var lines = typeof loadStoreCart === "function" ? loadStoreCart({ readOnly: true }) : [];
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (!line) continue;
    var lineKey =
      typeof cartLineMergeKey === "function"
        ? cartLineMergeKey(line)
        : String(line.id || "") + "|" + String(line.size || line.selectedSize || "");
    if (lineKey === mergeKey) return true;
  }
  return false;
}
/** Product Manager variation (own price / sale / on-off) for a cart line, or null. Same rule as the order server. */
function shopLineVariation(item, line) {
  if (!item || !Array.isArray(item.variations) || !item.variations.length) return null;
  var fn = window.maCatalog && window.maCatalog.variationFor;
  return typeof fn === "function" ? fn(item, line) : null;
}
/** Charges the matching variation's own price (switched-off variations are refused when adding to the cart). */
function applyShopLineVariation(item, line) {
  var v = shopLineVariation(item, line);
  if (v && v.enabled !== false && parseInt(v.price, 10) > 0) line.price = parseInt(v.price, 10);
  return line;
}
function buildShopCartLineItem(item, qtyToAdd, sizeValue, categoryKeyOpt, selectedTypeOpt, bodyValueOpt, sizedOpt) {
  if (sizedOpt) return buildShopTemplateCartLine(item, qtyToAdd, categoryKeyOpt, selectedTypeOpt, sizedOpt);
  var categoryKey =
    categoryKeyOpt ||
    (item && item.category) ||
    getShopCategoryKey() ||
    "";
  var isAbaya = typeof isAbayaProduct === "function" && isAbayaProduct(item, categoryKey);
  var isTwoPiece = typeof isTwoPieceProduct === "function" && isTwoPieceProduct(item, categoryKey);
  var abayaCfg = isAbaya && typeof getAbayaSizeConfig === "function" ? getAbayaSizeConfig(item) : null;
  var pickedLength = isTwoPiece
    ? resolveTwoPieceCartLength(item, sizeValue)
    : String(sizeValue || "").trim() ||
      (abayaCfg ? abayaCfg.lengthSizes[0] : "50");
  var cat = typeof findCatalogByName === "function" ? findCatalogByName(item.name) : null;
  var pickedSize = pickedLength;
  var pickedType = selectedTypeOpt || item._cartType || "";
  /** কাস্টমার body-size pill থেকে যা সিলেক্ট করেছে (bodyValueOpt) — সেটাই
   *  আসল সোর্স অফ ট্রুথ। কিছু সিলেক্ট না করলে (ফিক্সড বডি সাইজ প্রোডাক্টে
   *  pill থাকেই না) ক্যাটাগরি/প্রোডাক্টের static bodySizeLabel-এ ফলব্যাক
   *  করবে — আগের আচরণ অক্ষুণ্ণ থাকলো। */
  var pickedBodyLabel = String(bodyValueOpt || "").trim();
  var resolvedBodyLabel = isTwoPiece
    ? resolveTwoPieceCartBody(item, bodyValueOpt)
    : pickedBodyLabel || (isAbaya && abayaCfg ? abayaCfg.bodySizeLabel : "");
  var unitPrice = resolveProductPrice(item, categoryKey, pickedType);
  var cartName = item.name;
  if (pickedType) cartName += " (" + pickedType + ")";
  var measureText = item._measureText != null ? String(item._measureText) : getSelectedMeasuresText(null, -1, item);
  var sizeLabel =
    (isAbaya && typeof formatAbayaCartSize === "function"
      ? formatAbayaCartSize(pickedLength, resolvedBodyLabel)
      : isTwoPiece && typeof formatTwoPieceCartSize === "function"
        ? formatTwoPieceCartSize(pickedLength, resolvedBodyLabel)
        : "Size " + pickedSize) + measureText;
  cartName += " (" + sizeLabel + ")";
  return applyShopLineVariation(item, {
    id: item.id || (cat ? cat.id : ""),
    name: cartName,
    price: unitPrice,
    quantity: parseInt(qtyToAdd, 10) || 1,
    image: item.image || (cat && cat.image) || "",
    color: item.color || "",
    colorLabel: item.colorLabel || "",
    fabric: item.fabric || "",
    description: item.description || item.fabric || "",
    size:
      (isAbaya && typeof formatAbayaCartSize === "function"
        ? formatAbayaCartSize(pickedLength, resolvedBodyLabel)
        : isTwoPiece && typeof formatTwoPieceCartSize === "function"
          ? formatTwoPieceCartSize(pickedLength, resolvedBodyLabel)
          : pickedSize) + measureText,
    lengthSize: isAbaya || isTwoPiece ? pickedLength : "",
    bodySize: resolvedBodyLabel,
    productType: pickedType,
    category: item.category || categoryKey || "",
    categoryLabel: item.categoryLabel || ""
  });
}
/** A cart line for the Size Manager fields: the checked size text plus the measurement choices. */
function buildShopTemplateCartLine(item, qtyToAdd, categoryKeyOpt, selectedTypeOpt, sized) {
  var categoryKey = categoryKeyOpt || (item && item.category) || getShopCategoryKey() || "";
  var cat = typeof findCatalogByName === "function" ? findCatalogByName(item.name) : null;
  var pickedType = selectedTypeOpt || item._cartType || "";
  var cartName = item.name;
  if (pickedType) cartName += " (" + pickedType + ")";
  if (sized.size) cartName += " (" + sized.size + ")";
  return applyShopLineVariation(item, {
    id: item.id || (cat ? cat.id : ""),
    name: cartName,
    price: resolveProductPrice(item, categoryKey, pickedType),
    quantity: parseInt(qtyToAdd, 10) || 1,
    image: item.image || (cat && cat.image) || "",
    color: item.color || "",
    colorLabel: item.colorLabel || "",
    fabric: item.fabric || "",
    description: item.description || item.fabric || "",
    size: sized.size,
    measurements: sized.measurements,
    productType: pickedType,
    category: item.category || categoryKey || "",
    categoryLabel: item.categoryLabel || ""
  });
}
/**
 * Order Now (popup checkout): the same line Add to Cart would make, with the same variation and stock
 * checks, but the cart is left alone. Returns { line, cap } (cap = units in stock, null = not tracked)
 * or null after telling the customer why it cannot be ordered.
 */
function shopPrepareDirectOrderLine(item, qtyToAdd, sizeValue, categoryKeyOpt, bodyValueOpt, sizedOpt) {
  var requiredGlobal = Array.isArray(item && item.globalAttributes) ? item.globalAttributes.filter(function (a) { return a && a.variation === true && Array.isArray(a.terms) && a.terms.length; }) : [];
  if (requiredGlobal.length) {
    alert("এই পণ্যের বিশেষ ভ্যারিয়েশন নির্বাচন করতে পণ্যের বিস্তারিত পেজ খুলুন।");
    return null;
  }
  if (!productIsInStock(item)) return null;
  var line = buildShopCartLineItem(item, qtyToAdd, sizeValue, categoryKeyOpt, item._cartType || "", bodyValueOpt, sizedOpt);
  var pickedVariation = shopLineVariation(item, line);
  if (pickedVariation && (pickedVariation.enabled === false || pickedVariation.stockStatus === "outofstock")) {
    alert("দুঃখিত, নির্বাচিত কালার/সাইজটি এখন পাওয়া যাচ্ছে না। অন্য কালার বা সাইজ বেছে নিন।");
    return null;
  }
  var cap = null;
  var stockQtyFn = window.getStockQty || (window.maCatalog && window.maCatalog.getStockQty);
  if (typeof stockQtyFn === "function") {
    var c = stockQtyFn(item, line.size || line.selectedSize || line.color || "", line.color || "");
    if (c === 0) {
      alert("দুঃখিত, এই সাইজটি বর্তমানে স্টকে নেই। অন্য সাইজ বেছে নিন।");
      return null;
    }
    if (typeof c === "number") {
      cap = c;
      line.quantity = Math.min(parseInt(line.quantity, 10) || 1, c);
    }
  }
  return { line: line, cap: cap };
}
function shopGoToCheckoutWithLine(cartItem, qty, selectedSize, categoryKey, selectedBodyValue, sized) {
  if (!shopCartHasMatchingLine(cartItem, selectedSize, categoryKey, selectedBodyValue, sized)) {
    shopAddProductToCart(cartItem, qty, selectedSize, categoryKey, selectedBodyValue, sized);
  }
  var checkoutHref =
    typeof window.siteHref === "function" ? window.siteHref("/checkout") : "checkout.html";
  var cartLines =
    typeof loadStoreCart === "function" ? loadStoreCart({ readOnly: true }) : [];
  if (!cartLines.length) {
    alert("Please add at least one product to your cart.");
    return;
  }
  if (typeof flushStoreCartForCheckout === "function") {
    flushStoreCartForCheckout(cartLines);
  } else if (typeof persistStoreCart === "function") {
    persistStoreCart(cartLines);
    if (typeof markStoreCartSession === "function") markStoreCartSession();
  }
  window.location.href = checkoutHref;
}
function shopAddProductToCart(item, qtyToAdd, sizeValue, categoryKeyOpt, bodyValueOpt, sizedOpt) {
  if (!productIsInStock(item)) return;
  var categoryKey =
    categoryKeyOpt ||
    (item && item.category) ||
    getShopCategoryKey() ||
    "";
  var isAbaya = typeof isAbayaProduct === "function" && isAbayaProduct(item, categoryKey);
  var isTwoPiece = typeof isTwoPieceProduct === "function" && isTwoPieceProduct(item, categoryKey);
  var abayaCfg = isAbaya && typeof getAbayaSizeConfig === "function" ? getAbayaSizeConfig(item) : null;
  var pickedLength = isTwoPiece
    ? resolveTwoPieceCartLength(item, sizeValue)
    : String(sizeValue || "").trim() || (abayaCfg ? abayaCfg.lengthSizes[0] : "50");
  var pickedSizeEarly = sizedOpt ? sizedOpt.size : pickedLength;
  var addGuardKey =
    (item.id || item.name || "") +
    "|" +
    pickedSizeEarly +
    "|" +
    String(bodyValueOpt || "") +
    "|" +
    String((item && (item.color || item.colorLabel)) || "");
  var now = Date.now();
  if (addGuardKey === shopCartCtx.lastCartAddKey && now - shopCartCtx.lastCartAddAt < 450) return;
  shopCartCtx.lastCartAddKey = addGuardKey;
  shopCartCtx.lastCartAddAt = now;
  var line = buildShopCartLineItem(item, qtyToAdd, sizeValue, categoryKeyOpt, item._cartType || "", bodyValueOpt, sizedOpt);
  var pickedVariation = shopLineVariation(item, line);
  if (pickedVariation && (pickedVariation.enabled === false || pickedVariation.stockStatus === "outofstock")) {
    alert("দুঃখিত, নির্বাচিত কালার/সাইজটি এখন পাওয়া যাচ্ছে না। অন্য কালার বা সাইজ বেছে নিন।");
    return;
  }
  var stockQtyFn = window.getStockQty || (window.maCatalog && window.maCatalog.getStockQty);
  var variantTrackedFn = window.hasTrackedStockVariants || (window.maCatalog && window.maCatalog.hasTrackedStockVariants);
  if (typeof stockQtyFn === "function") {
    var variantKey = shopStockLineKey(item, line);
    var cap = stockQtyFn(item, line.size || line.selectedSize || line.color || "", line.color || "");
    if (cap === 0) {
      alert("দুঃখিত, এই সাইজটি বর্তমানে স্টকে নেই। অন্য সাইজ বেছে নিন।");
      return;
    }
    if (typeof cap === "number") {
      var perVariant = typeof variantTrackedFn === "function" ? variantTrackedFn(item) : false;
      var currentCart = typeof loadStoreCart === "function" ? loadStoreCart({ readOnly: true }) : [];
      var already = currentCart.reduce(function (sum, existing) {
        var existingKey = shopStockLineKey(item, existing);
        return sum + (String(existing.id) === String(line.id) && (!perVariant || existingKey === variantKey) ? parseInt(existing.quantity, 10) || 0 : 0);
      }, 0);
      var room = cap - already;
      if (room <= 0) {
        alert("এই সাইজের আর স্টক নেই।");
        return;
      }
      line.quantity = Math.min(parseInt(line.quantity, 10) || 1, room);
    }
  }
  var updated = [];
  if (typeof addOrMergeStoreCartItem === "function") {
    updated = addOrMergeStoreCartItem(
      typeof loadStoreCart === "function" ? loadStoreCart({ readOnly: true }) : [],
      line
    );
  }
  if (typeof afterCartMutation === "function") afterCartMutation(updated);

  if (typeof pushTrackingEvent === "function") {
    pushTrackingEvent("AddToCart", {
      content_ids: [line.id || item.name],
      content_name: item.name,
      content_type: "product",
      value: line.price,
      currency: "BDT",
      quantity: line.quantity
    });
  }
  if (typeof showCartAddedToast === "function") {
    showCartAddedToast({
      name: item.name || line.name,
      image: line.image,
      price: line.price
    });
  }
  refreshShopCardsAfterCartChange();
}
function parseWholesaleQtyValue(raw) {
  var digits = toAsciiDigits(raw).replace(/\D/g, "");
  var n = parseInt(digits, 10);
  if (!n || n < 0) return 0;
  if (n > 999) return 999;
  return n;
}
function getPqvWholesaleEntries(scopeRoot) {
  var out = [];
  if (!scopeRoot) return out;
  scopeRoot.querySelectorAll(".pqv-wh-qty-input[data-wh-size]").forEach(function (input) {
    var qty = parseWholesaleQtyValue(input.value);
    if (qty <= 0) return;
    out.push({
      size: input.getAttribute("data-wh-size") || "",
      qty: qty
    });
  });
  return out;
}
function shopAddBulkProductsToCart(item, entries, categoryKey, selectedType) {
  if (!item || !entries || !entries.length) return 0;
  if (!productIsInStock(item)) return 0;
  var cart = typeof loadStoreCart === "function" ? loadStoreCart({ readOnly: true }) : [];
  var addedLines = 0;
  var totalQty = 0;
  var firstLine = null;
  entries.forEach(function (entry) {
    var qty = parseInt(entry.qty, 10) || 0;
    if (qty <= 0 || !entry.size) return;
    var line = buildShopCartLineItem(item, qty, entry.size, categoryKey, selectedType || "");
    var stockQtyFn = window.getStockQty || (window.maCatalog && window.maCatalog.getStockQty);
    var variantTrackedFn = window.hasTrackedStockVariants || (window.maCatalog && window.maCatalog.hasTrackedStockVariants);
    if (typeof stockQtyFn === "function") {
      var variantKey = shopStockLineKey(item, line);
      var cap = stockQtyFn(item, line.size || line.selectedSize || line.color || "", line.color || "");
      if (cap === 0) return;
      if (typeof cap === "number") {
        var perVariant = typeof variantTrackedFn === "function" ? variantTrackedFn(item) : false;
        var already = cart.reduce(function (sum, existing) {
          var existingKey = shopStockLineKey(item, existing);
          return sum + (String(existing.id) === String(line.id) && (!perVariant || existingKey === variantKey) ? parseInt(existing.quantity, 10) || 0 : 0);
        }, 0);
        var room = cap - already;
        if (room <= 0) return;
        line.quantity = Math.min(parseInt(line.quantity, 10) || 1, room);
      }
    }
    if (typeof addOrMergeStoreCartItem === "function") {
      cart = addOrMergeStoreCartItem(cart, line);
    } else {
      cart.push(line);
    }
    if (!firstLine) firstLine = line;
    addedLines += 1;
    totalQty += parseInt(line.quantity, 10) || 0;
  });
  if (!addedLines) return 0;
  if (typeof persistStoreCart === "function") persistStoreCart(cart);
  if (typeof afterCartMutation === "function") afterCartMutation(cart);
  if (typeof pushTrackingEvent === "function") {
    pushTrackingEvent("AddToCart", {
      content_ids: [firstLine && firstLine.id ? firstLine.id : item.name],
      content_name: item.name,
      content_type: "product",
      value: firstLine ? firstLine.price * totalQty : 0,
      currency: "BDT",
      quantity: totalQty
    });
  }
  if (typeof showCartAddedToast === "function") {
    showCartAddedToast({
      name: (item.name || "Product") + " · " + totalQty + " pcs (" + addedLines + " sizes)",
      image: firstLine && firstLine.image ? firstLine.image : item.image,
      price: firstLine ? firstLine.price : resolveProductPrice(item, categoryKey, selectedType || "")
    });
  }
  refreshShopCardsAfterCartChange();
  return totalQty;
}
function resetShopCartContext() {
  shopCartCtx.root = null;
  shopCartCtx.products = [];
  shopCartCtx.categoryKey = "";
}
function getSelectedBodyValueForIdx(scopeRoot, idx) {
  if (!scopeRoot) return "";
  var bodyPill = scopeRoot.querySelector(
    ".pqv-body-opt.is-active[data-product-idx='" + idx + "']"
  );
  return bodyPill ? bodyPill.getAttribute("data-body-value") || "" : "";
}
function getSelectedPalazzoForIdx(scopeRoot, idx) {
  if (!scopeRoot) return "";
  var pill = scopeRoot.querySelector(
    ".pqv-palazzo-opt.is-active[data-product-idx='" + idx + "']"
  );
  return pill ? pill.getAttribute("data-palazzo-value") || "" : "";
}
/* Owner's own measurements (Product Manager → Size & measurements), e.g. Pant Crotch Depth.
   Each is a row of pills; the first value is chosen at the start, like the other size pills.
   They go into the cart size text as " · Pant Crotch Depth: 11" (Operations.gs opsOwnMeasures_). */
function productOwnMeasures(p) {
  return p && Array.isArray(p.measures) ? p.measures.filter(function (m) {
    return m && m.name && Array.isArray(m.values) && m.values.length;
  }) : [];
}
function buildPqvMeasuresHtml(p, idx) {
  return productOwnMeasures(p).map(function (m, mi) {
    return '<div class="pqv-field pqv-field-size pqv-field-measure"><div class="pqv-field-head"><span class="pqv-field-label">' +
      escapeHtml(m.name) + '</span><span class="pqv-field-unit">inch</span></div><div class="pqv-opt-group pqv-opt-group-wrap">' +
      m.values.map(function (v, i) {
        return '<button type="button" class="pqv-opt-btn pqv-measure-opt' + (i === 0 ? " is-active" : "") +
          '" data-product-idx="' + idx + '" data-measure-i="' + mi + '" data-measure-value="' + escapeHtml(v) +
          '" aria-pressed="' + (i === 0 ? "true" : "false") + '">' + escapeHtml(v) + "</button>";
      }).join("") + "</div></div>";
  }).join("");
}
/** " · Name: value" for every own measurement (the picked pill, or the first value when there are no pills). */
function getSelectedMeasuresText(scopeRoot, idx, p) {
  return productOwnMeasures(p).map(function (m, mi) {
    var pill = scopeRoot && scopeRoot.querySelector(
      ".pqv-measure-opt.is-active[data-product-idx='" + idx + "'][data-measure-i='" + mi + "']"
    );
    var v = pill ? pill.getAttribute("data-measure-value") || "" : m.values[0];
    return v ? " \u00b7 " + m.name + ": " + v : "";
  }).join("");
}
// Returns "" when the view has no length/size control (e.g. a free-size two-piece): the cart line then uses the
// product's own default (two-piece "37-38 inch", abaya its first length). Never guess the abaya length "50" here —
// that put "Length 50" on free-size two-piece orders while the page showed 37-38 inch.
function getSelectedSizeForIdx(scopeRoot, idx) {
  if (!scopeRoot) return "";
  var lengthVal = "";
  var activePill = scopeRoot.querySelector(
    ".pqv-length-opt.is-active[data-product-idx='" + idx + "']"
  );
  if (activePill) {
    lengthVal = activePill.getAttribute("data-length-value") || "50";
  } else {
    activePill = scopeRoot.querySelector(
      ".pqv-size-opt.is-active[data-product-idx='" + idx + "']"
    );
    if (activePill) {
      lengthVal = activePill.getAttribute("data-size-value") || "50";
    } else {
      var sizeEl = scopeRoot.querySelector("[data-size-idx='" + idx + "']");
      lengthVal = sizeEl ? sizeEl.value : "";
    }
  }
  var palazzoVal = getSelectedPalazzoForIdx(scopeRoot, idx);
  if (palazzoVal) {
    return (String(lengthVal || "").trim() ? String(lengthVal).trim() + " · " : "") + "Palazzo " + palazzoVal;
  }
  return lengthVal;
}
const toAsciiDigits = (str) => 
  String(str || "").replace(/[০-৯]/g, d => String.fromCharCode(d.charCodeAt(0) - 2486));
  
function parsePqvQtyValue(raw) {
  var digits = toAsciiDigits(raw).replace(/\D/g, "");
  var n = parseInt(digits, 10);
  if (!n || n < 1) return 1;
  if (n > 99) return 99;
  return n;
}
function setPqvQtyInput(el, n) {
  if (!el) return;
  el.value = String(parsePqvQtyValue(n));
}
function getPqvQuantity(modal) {
  if (!modal) return 1;
  var qtyEl = modal.querySelector("#pqvQty");
  return parsePqvQtyValue(qtyEl ? qtyEl.value : 1);
}
function shopProductHasTypeChoice(p, categoryKey) {
  return getProductTypes(p, categoryKey).length > 1;
}
function getShopCartQtyForProduct(p) {
  if (!p) return 0;
  var lines = typeof loadStoreCart === "function" ? loadStoreCart({ readOnly: true }) : [];
  var pid = String(p.id || "").trim();
  var baseName = getProductBaseName(p.name).toLowerCase();
  var total = 0;
  lines.forEach(function (line) {
    if (!line) return;
    if (pid && String(line.id || "").trim() === pid) {
      total += parseInt(line.quantity, 10) || 0;
      return;
    }
    var lineName = String(line.name || "").replace(/\s*\([^)]*\)\s*$/g, "").trim().toLowerCase();
    if (baseName && lineName.indexOf(baseName) === 0) {
      total += parseInt(line.quantity, 10) || 0;
    }
  });
  return total;
}
function getShopCardQty(root, idx) {
  if (!root) return 1;
  var el = root.querySelector('.shop-card-qty-val[data-product-idx="' + idx + '"]');
  return parsePqvQtyValue(el ? el.textContent : 1);
}
function setShopCardQty(root, idx, n) {
  if (!root) return;
  var qty = parsePqvQtyValue(n);
  var val = root.querySelector('.shop-card-qty-val[data-product-idx="' + idx + '"]');
  var minus = root.querySelector(
    '.shop-card-qty-btn[data-shop-qty="minus"][data-product-idx="' + idx + '"]'
  );
  if (val) val.textContent = String(qty);
  if (minus) minus.disabled = qty <= 1;
}
/* ----------------------------------------------------------------------
   SECTION 3: কোয়ান্টিটি স্টেপার (+ / - বাটন) — প্রোডাক্ট কার্টে থাকলে
   এই ছোট বক্সটা দেখায় যাতে quantity বাড়ানো-কমানো যায়।
   ---------------------------------------------------------------------- */
function buildShopCardQtyStepper(idx, qty, inCart) {
  var q = parsePqvQtyValue(qty);
  return (
    '<div class="ma-qty-stepper shop-card-qty is-visible' +
    (inCart ? " in-cart" : "") +
    '" data-product-idx="' +
    idx +
   '" role="group" aria-label="Quantity">' +
    '<button type="button" class="ma-qty-stepper__btn shop-card-qty-btn" data-shop-qty="minus" data-product-idx="' +
    idx +
    '" aria-label="Decrease quantity"' +
    (q <= 1 ? " disabled" : "") +
    ">−</button>" +
    '<span class="ma-qty-stepper__value shop-card-qty-val" data-product-idx="' +
    idx +
    '" aria-live="polite">' +
    q +
    "</span>" +
    '<button type="button" class="ma-qty-stepper__btn shop-card-qty-btn" data-shop-qty="plus" data-product-idx="' +
    idx +
    '" aria-label="Increase quantity">+</button>' +
    "</div>"
  );
}
function refreshShopCardsAfterCartChange() {
  var root = shopCartCtx.root;
  var products = shopCartCtx.products;
  if (!root || !products || !products.length) return;
  if (shopCartCtx.gridHtml || getActivePqvScope()) return;
  products.forEach(function (p, idx) {
    var card = root.querySelector('.premium-card[data-product-idx="' + idx + '"]');
    if (!card) return;
    var cartQty = getShopCartQtyForProduct(p);
    var displayQty = cartQty > 0 ? cartQty : getShopCardQty(root, idx);
    card.classList.toggle("in-cart", cartQty > 0);
    var stepper = card.querySelector(".shop-card-qty");
    if (stepper) stepper.classList.toggle("in-cart", cartQty > 0);
    setShopCardQty(root, idx, displayQty);
    var addBtn = card.querySelector(".muslim-abaya-btn-cart[data-product-idx='" + idx + "']");
    if (addBtn) addBtn.classList.toggle("is-active", cartQty > 0);
  });
  syncShopCartBadge();
}
function changeShopCartProductQty(p, delta, categoryKey) {
  var lines = typeof loadStoreCart === "function" ? loadStoreCart({ readOnly: true }) : [];
  var pid = String(p.id || "").trim();
  var lineIdx = -1;
  var i;
  for (i = 0; i < lines.length; i++) {
    if (pid && String(lines[i].id || "").trim() === pid) {
      lineIdx = i;
      break;
    }
  }
  if (lineIdx === -1) {
    if (delta > 0) {
      if (shopProductHasColorChoice(p) || shopProductHasTypeChoice(p, categoryKey) || shopSizeTemplate(p, categoryKey)) {
        var openIdx = -1;
        (shopCartCtx.products || []).forEach(function (row, i) {
          if (row === p) openIdx = i;
        });
        if (openIdx < 0 && p.id) openIdx = findProductIdxById(p.id);
        if (openIdx >= 0) openProductQuickView(openIdx);
        return;
      }
      var defaultSize = Array.isArray(p.sizes) && p.sizes.length ? p.sizes[0] : "50";
      var defaultType = getDefaultProductType(p, categoryKey);
      shopAddProductToCart(Object.assign({}, p, { _cartType: defaultType }), delta, defaultSize, categoryKey);
      if (typeof window.openCartDrawer === "function") window.openCartDrawer();
    }
    return;
  }
  var line = lines[lineIdx];
  var newQty = (parseInt(line.quantity, 10) || 0) + delta;
  var updated;
  if (newQty <= 0) {
    updated = lines.slice(0, lineIdx).concat(lines.slice(lineIdx + 1));
  } else {
    updated = lines.slice();
    updated[lineIdx] = Object.assign({}, line, { quantity: newQty });
  }
  if (typeof persistStoreCart === "function") persistStoreCart(updated);
  if (typeof afterCartMutation === "function") afterCartMutation(updated);
  refreshShopCardsAfterCartChange();
}
function getSelectedTypeForIdx(scopeRoot, idx) {
  if (!scopeRoot) return "";
  var activePill = scopeRoot.querySelector(
    ".pqv-type-opt.is-active[data-product-idx='" + idx + "']"
  );
  return activePill ? activePill.getAttribute("data-type-value") || "" : "";
}
function getProductBaseName(name) {
  return String(name || "")
    .trim()
    .replace(/\s*[-–]\s*(back|side|front|detail|view\s*\d*)\s*$/i, "")
    .replace(/\.{2,}.*$/, "")
    .replace(/\s*\.\s*$/, "")
    .trim();
}
function getProductTypes(p, categoryKey) {
  var types = [];
  if (Array.isArray(p.types) && p.types.length) types = p.types.slice();
  else {
    var defs =
      window.SITE_LINKS &&
      window.SITE_LINKS.defaults &&
      window.SITE_LINKS.defaults.byCategory;
    var cat = defs && categoryKey && defs[categoryKey];
    if (cat && Array.isArray(cat.types) && cat.types.length) types = cat.types.slice();
  }
  if (categoryKey === "premium-two-piece") {
    types = types.filter(function (t) {
      return t !== "Top Only" && t !== "Bottom Only";
    });
  }
  return types;
}
function getCategoryDefaults(categoryKey) {
  var defs =
    window.SITE_LINKS && window.SITE_LINKS.defaults && window.SITE_LINKS.defaults.byCategory;
  return (defs && categoryKey && defs[categoryKey]) || null;
}
function getProductPriceByTypeMap(p, categoryKey) {
  if (p && p.priceByType && typeof p.priceByType === "object") return p.priceByType;
  var cat = getCategoryDefaults(categoryKey);
  if (cat && cat.priceByType) return cat.priceByType;
  return null;
}
function getDefaultProductType(p, categoryKey) {
  var types = getProductTypes(p, categoryKey);
  return types.length ? types[0] : "";
}
function resolveProductPrice(p, categoryKey, typeLabel) {
  var map = getProductPriceByTypeMap(p, categoryKey);
  var type = typeLabel || getDefaultProductType(p, categoryKey);
  if (map && type && map[type] != null) return parseInt(map[type], 10) || 0;
  var base = parseInt(p && p.price, 10) || 550;
  var types = getProductTypes(p, categoryKey);
  if (types.length > 1 && type) {
    var cat = getCategoryDefaults(categoryKey);
    var gap = (cat && cat.typePriceGap) || 200;
    if (/full\s*set/i.test(type)) return base + gap;
    if (/only|abaya|top|bottom|cover/i.test(type)) return base;
  }
  return base;
}
function formatBdtPrice(amount) {
  return "\u09F3" + (parseInt(amount, 10) || 0);
}
function productCardWhatsAppOrderText(p, amount, imageSrc) {
  var imageUrl = "";
  try {
    imageUrl = imageSrc ? new URL(imageSrc, window.location.origin).href : "";
  } catch (e) {
    imageUrl = String(imageSrc || "");
  }
  return [
    "আসসালামু আলাইকুম, আমি এই পণ্যটি অর্ডার করতে চাই:",
    "পণ্যের নাম: " + String((p && p.name) || ""),
    "দাম: " + formatBdtPrice(amount),
    "ছবির লিংক: " + imageUrl
  ].join("\n");
}
function colorLabelDiffersFromName(p, colorLabel) {
  if (!colorLabel) return false;
  var name = String(p && p.name ? p.name : "")
    .trim()
    .toLowerCase();
  var color = String(colorLabel)
    .replace(/<[^>]*>/g, "")
    .trim()
    .toLowerCase();
  return color && color !== name;
}
var PQV_SIZE_LABELS = {
  "50": "Small - 50",
  "52": "Medium - 52",
  "54": "Large - 54",
  "56": "Extra Large - 56",
  "Custom Size": "Custom Size"
};
function formatSizeLabel(size) {
  var s = String(size || "").trim();
  return PQV_SIZE_LABELS[s] || s;
}
function getProductShortNote(p, categoryKey) {
  if (p && p.shortNote) return String(p.shortNote);
  var notes =
    window.SITE_LINKS &&
    window.SITE_LINKS.productShortNotes;
  if (notes && categoryKey && Object.prototype.hasOwnProperty.call(notes, categoryKey)) {
    return notes[categoryKey];
  }
  if (notes && notes.default) return notes.default;
  return "* \"Note: Product color may slightly vary due to photographic lighting sources.\"";
}
function listingCardPrice(p) {
  return parseInt(p && p.price, 10) || 550;
}
/** Card price: "৳1650", or the regular price struck through when the product is on sale. */
function formatCardPriceText(p) {
  var price = listingCardPrice(p);
  return typeof window.maFormatPriceHtml === "function" ? window.maFormatPriceHtml(p, null, price) : "\u09F3" + price;
}
/** Price of one option on the product page, with its "before sale" price when it has one. Numbers only (safe HTML). */
function optionPriceHtml(p, typeLabel, price) {
  var amount = parseInt(price, 10) || 0;
  if (typeof window.maGetSaleInfo !== "function") return formatBdtPrice(amount);
  var info = (typeLabel && window.maGetSaleInfo(p, typeLabel, amount)) ||
    (amount === (parseInt(p && p.price, 10) || 0) ? window.maGetSaleInfo(p, null, amount) : null);
  if (!info) return formatBdtPrice(amount);
  return '<del class="ma-price-was" aria-label="Regular price \u09F3' + info.regular + '">\u09F3' + info.regular + '</del> ' +
    '<span class="ma-price-now">\u09F3' + info.sale + '</span> <span class="ma-price-off">-' + info.percent + '%</span>';
}
function updatePqvPriceDisplay(modal, p, categoryKey, typeLabel) {
  if (!modal || !p) return;
  var el = modal.querySelector("#pqvPrice");
  if (!el) return;
  var price = resolveProductPrice(p, categoryKey, typeLabel);
  el.innerHTML = optionPriceHtml(p, typeLabel, price);
  el.setAttribute("data-price", String(price));
}
function getSizeChartData(categoryKey) {
  var cfg = (window.SITE_LINKS && window.SITE_LINKS.sizeChart) || {};
  var data = (cfg.byCategory && categoryKey && cfg.byCategory[categoryKey]) || cfg.default;
  return data || null;
}
function escapeHtmlText(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
function buildSizeChartTableHtml(data) {
  if (!data) return "";
  var html = "";
  if (Array.isArray(data.regularFit) && data.regularFit.length) {
    var headers = data.headers || {};
    html +=
      '<div class="pqv-sc-card">' +
      '<div class="pqv-sc-card-title">' +
      escapeHtmlText(data.tableTitle || "Regular Fit (Inch)") +
      "</div>" +
      "<table><thead><tr><th>" +
      escapeHtmlText(headers.size || "Size") +
      "</th><th>" +
      escapeHtmlText(headers.length || "Length") +
      "</th><th>" +
      escapeHtmlText(headers.width || "Width") +
      "</th><th>" +
      escapeHtmlText(headers.sleeve || "Sleeve") +
      "</th></tr></thead><tbody>" +
      data.regularFit
        .map(function (row) {
          return (
            "<tr><td>" +
            escapeHtmlText(row.size) +
            "</td><td>" +
            escapeHtmlText(row.length) +
            "</td><td>" +
            escapeHtmlText(row.width) +
            "</td><td>" +
            escapeHtmlText(row.sleeve) +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>";
  }
  if (Array.isArray(data.customSize) && data.customSize.length) {
    html +=
      '<div class="pqv-sc-card">' +
      '<div class="pqv-sc-card-title">Custom Size Charge</div>' +
      "<table><thead><tr><th>Length</th><th>Extra</th><th>Width</th><th>Extra</th></tr></thead><tbody>" +
      data.customSize
        .map(function (row) {
          return (
            "<tr><td>" +
            escapeHtmlText(row.length) +
            "</td><td>" +
            (row.lengthExtra ? "৳" + escapeHtmlText(row.lengthExtra) : "—") +
            "</td><td>" +
            escapeHtmlText(row.width) +
            "</td><td>" +
            (row.widthExtra ? "৳" + escapeHtmlText(row.widthExtra) : "—") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>";
  }
  return html;
}
/* ----------------------------------------------------------------------
   SECTION 4: কুইক-ভিউ মডাল — গ্যালারি ও অন্যান্য HTML বিল্ডার
   প্রোডাক্টে ক্লিক করলে যে পপআপ (Quick View) খোলে, তার ছবি গ্যালারি,
   সাইজ চার্ট, রিলেটেড প্রোডাক্ট ইত্যাদির HTML এখান থেকে তৈরি হয়।
   ---------------------------------------------------------------------- */
function collectGalleryImages(product, allProducts) {
  return withColorPhotos(product, collectGalleryImagesBase(product, allProducts));
}
// Same photo written two ways ("/images/x.webp", "images/x.webp", or with the site address) counts once.
function pqvPhotoKey(src) {
  return String(src || "").replace(/^https?:\/\/(www\.)?muslimabaya\.com/i, "").replace(/[?#].*$/, "").replace(/^\.?\/+/, "");
}
function pqvSamePhoto(a, b) { return !!a && !!b && pqvPhotoKey(a) === pqvPhotoKey(b); }
// Every colour's own photo (Product Manager colour photos and variation photos) belongs in the gallery,
// so choosing a colour can always show it, even when the photo was not added to the product's photo list.
function withColorPhotos(product, list) {
  var out = (list || []).slice();
  var extra = [];
  (Array.isArray(product && product.colorVariants) ? product.colorVariants : []).forEach(function (v) { if (v && v.image) extra.push(v.image); });
  (Array.isArray(product && product.variations) ? product.variations : []).forEach(function (v) { if (v && v.image) extra.push(v.image); });
  extra.forEach(function (u) {
    var src = resolveCardImageSrc({ image: u });
    if (src && !out.some(function (x) { return pqvSamePhoto(x, src); })) out.push(src);
  });
  return out;
}
function collectGalleryImagesBase(product, allProducts) {
  if (Array.isArray(product.images) && product.images.length) {
    var gallery = [resolveCardImageSrc(product)].concat(product.images.map(function (u) {
      return resolveCardImageSrc({ image: u });
    }));
    return gallery.filter(function (src, index) { return src && gallery.indexOf(src) === index; });
  }
  var main = resolveCardImageSrc(product);
  if (!allProducts || !allProducts.length) return main ? [main] : [];

  var base = getProductBaseName(product.name);
  var colorKey = String(product.color || product.colorLabel || "").toLowerCase();
  var related = [];
  var seen = {};

  allProducts.forEach(function (p) {
    if (getProductBaseName(p.name) !== base) return;
    var pColor = String(p.color || p.colorLabel || "").toLowerCase();
    if (colorKey && pColor && pColor !== colorKey) return;
    var src = resolveCardImageSrc(p);
    if (!src || seen[src]) return;
    seen[src] = true;
    related.push({ src: src, name: p.name || "" });
  });
  if (related.length <= 1) return main ? [main] : [];
  related.sort(function (a, b) {
    var rank = function (name) {
      var n = String(name).toLowerCase();
      if (n.indexOf("back") !== -1) return 2;
      if (n.indexOf("side") !== -1) return 3;
      if (n.indexOf("front") !== -1) return 1;
      return 0;
    };
    return rank(a.name) - rank(b.name);
  });
  var urls = related.map(function (r) {
    return r.src;
  });
  if (main && urls.indexOf(main) === -1) urls.unshift(main);
  return urls;
}
function fileNameFromProductUrl(url) {
  var clean = String(url || "").split("?")[0].split("#")[0];
  var parts = clean.split("/");
  var file = parts[parts.length - 1] || "";
  try {
    file = decodeURIComponent(file);
  } catch (e) {}
  return file;
}
function colorLabelFromImageUrl(url) {
  var base = fileNameFromProductUrl(url)
    .replace(/\.(jpe?g|png|webp|gif|avif)$/i, "")
    .replace(/womens?-two-piece-dress/gi, "")
    .replace(/two-piece-dress/gi, "")
    .replace(/premium-tc-cotton/gi, "")
    .replace(/tc-cotton/gi, "")
    .replace(/premium-/gi, "")
    .replace(/-bangladesh.*$/i, "")
    .replace(/muslim-abaya/gi, "")
    .replace(/for-women/gi, "")
    .replace(/\bgowns?\b/gi, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\btc cotton\b/gi, "")
    .replace(/\bprinted\b/gi, "")
    .replace(/\blong kurti\b/gi, "")
    .replace(/\bkurti\b/gi, "")
    .replace(/\bkurta\b/gi, "")
    .replace(/\bdress\b/gi, "")
    .replace(/\bfashion\b/gi, "")
    .replace(/\bwebp\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return "Color";
  var words = base.split(" ").filter(Boolean);
  if (words.length > 3) words = words.slice(0, 3);
  return words
    .join(" ")
    .replace(/\b\w/g, function (ch) {
      return ch.toUpperCase();
    });
}
function colorKeyFromLabel(label) {
  return String(label || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
function galleryLooksLikeColorways(p) {
  if (!p) return false;
  var label = String(p.colorLabel || p.color || "").toLowerCase();
  if (label.indexOf("multiple") !== -1) return true;
  if (Array.isArray(p.colorVariants) && p.colorVariants.length > 1) return true;
  var gallery = Array.isArray(p.images) ? p.images : [];
  if (gallery.length < 2) return false;
  // Owner uploads are additional views, not automatically separate color variants.
  if (gallery.some(function (url) { return /(?:^|\/)images\/(?:gallery|uploads)\//i.test(String(url || "")); })) return false;
  for (var i = 0; i < gallery.length; i++) {
    if (/(^|[-_\s])(back|side)(\.|[-_\s]|$)/i.test(String(gallery[i] || ""))) return false;
  }
  return true;
}
function getProductColorVariants(p) {
  if (!p) return [];
  if (Array.isArray(p.colorVariants) && p.colorVariants.length) {
    // Follow the colors saved in the admin panel, not an older per-photo list (product-utils.js).
    var rows = typeof window.maReconcileColorVariants === "function" ? window.maReconcileColorVariants(p) || p.colorVariants : p.colorVariants;
    if (typeof window.maAssignColorVariantImages === "function") rows = window.maAssignColorVariantImages(p, rows);
    return rows
      .map(function (row) {
        if (!row) return null;
        var image = resolveCardImageSrc({ image: row.image || row.src || "" });
        var colorLabel = String(row.colorLabel || row.label || row.color || "").trim();
        if (!colorLabel && image) colorLabel = colorLabelFromImageUrl(image);
        if (!image && !colorLabel) return null;
        return {
          color: String(row.color || colorKeyFromLabel(colorLabel)),
          colorLabel: colorLabel,
          image: image
        };
      })
      .filter(Boolean);
  }
  var gallery = Array.isArray(p.images) && p.images.length ? p.images : [];
  if (galleryLooksLikeColorways(p) && gallery.length > 1) {
    var seen = {};
    var out = [];
    gallery.forEach(function (raw) {
      var image = resolveCardImageSrc({ image: raw });
      if (!image || seen[image]) return;
      seen[image] = true;
      var colorLabel = colorLabelFromImageUrl(image);
      out.push({
        color: colorKeyFromLabel(colorLabel),
        colorLabel: colorLabel,
        image: image
      });
    });
    if (out.length > 1) return typeof window.maAssignColorVariantImages === "function" ? window.maAssignColorVariantImages(p, out) : out;
  }
  if (p.color || p.colorLabel) {
    return [
      {
        color: String(p.color || colorKeyFromLabel(p.colorLabel)),
        colorLabel: String(p.colorLabel || p.color || ""),
        image: resolveCardImageSrc(p)
      }
    ];
  }
  return [];
}
function shopProductHasColorChoice(p) {
  return getProductColorVariants(p).length > 1;
}
function getSelectedColorVariantForIdx(scopeRoot, idx, product) {
  var variants = getProductColorVariants(product);
  if (scopeRoot) {
    var pill = scopeRoot.querySelector(".pqv-color-opt.is-active[data-product-idx='" + idx + "']");
    if (pill) {
      return {
        color: pill.getAttribute("data-color-value") || "",
        colorLabel: pill.getAttribute("data-color-label") || "",
        image: pill.getAttribute("data-color-image") || ""
      };
    }
  }
  return variants[0] || {
    color: (product && product.color) || "",
    colorLabel: (product && product.colorLabel) || "",
    image: product ? resolveCardImageSrc(product) : ""
  };
}
function applySelectedColorToProduct(product, colorVariant) {
  if (!product) return product;
  if (!colorVariant) return product;
  var next = Object.assign({}, product);
  if (colorVariant.color) next.color = colorVariant.color;
  if (colorVariant.colorLabel) next.colorLabel = colorVariant.colorLabel;
  if (colorVariant.image) next.image = colorVariant.image;
  return next;
}
/* Product-page photos on phones (copies made by scripts/build-card-thumbs.py, automatically on push):
   images/card/<path>.webp (480 px) for gallery thumbnails, images/m900/<path>.webp (900 px) for the
   main photo on phones. Desktop keeps the original photo (needed for zoom). Missing copy → original. */
function pqvLocalPhotoPath(src) {
  var v = String(src || "");
  if (!v || /^(https?:)?\/\//i.test(v) || /[?#]/.test(v)) return null;
  var m = v.match(/^(\/?)(images\/.+)$/i);
  if (!m || /^images\/(card|card-avif|m900|hero-banner)\//i.test(m[2])) return null;
  return { prefix: m[1], path: m[2] };
}
function pqvSmallPhoto(src) {
  var p = pqvLocalPhotoPath(src);
  return p ? p.prefix + "images/card/" + p.path + ".webp" : "";
}
function pqvPhoneSrcset(src) {
  var p = pqvLocalPhotoPath(src);
  if (!p) return "";
  // 1600w is only a selection hint for the original; phones (340 px slot) pick the 900 px copy.
  return encodeCardSrcsetUrl(p.prefix + "images/m900/" + p.path + ".webp") + " 900w, " + encodeCardSrcsetUrl(src) + " 1600w";
}
var PQV_MAIN_SIZES = "(max-width: 700px) 340px, 1600px";
/** Put a photo in the main product image, with the phone copy when there is one. */
function setPqvMainPhoto(img, src) {
  if (!img) return;
  var set = pqvPhoneSrcset(src);
  img.removeAttribute("data-tried-orig");
  if (set) { img.setAttribute("sizes", PQV_MAIN_SIZES); img.setAttribute("srcset", set); }
  else { img.removeAttribute("srcset"); img.removeAttribute("sizes"); }
  img.src = src;
}
function buildPqvThumbsHtml(images, altText, product) {
  var altFn = window.productImageAlt || (window.maCatalog && window.maCatalog.imageAlt);
  return images
    .map(function (src, i) {
      var alt = product && typeof altFn === "function" ? altFn(product, src, i) : altText;
      var esc = escapeHtml(src);
      return (
        '<button type="button" class="pqv-thumb' +
        (i === 0 ? " is-active" : "") +
        '" data-src="' +
        esc +
        '"><img src="' +
        escapeHtml(pqvSmallPhoto(src) || src) +
        '" data-full="' +
        esc +
        '"' + (i > 3 ? ' loading="lazy"' : '') + ' decoding="async" width="96" height="120" onerror="var f=this.getAttribute(\'data-full\');if(f&&this.src.indexOf(\'images/card/\')!==-1){this.src=f}else{this.onerror=null}" alt="' +
        escapeHtml(alt || "") +
        '"></button>'
      );
    })
    .join("");
}
function buildPqvOptionPills(items, idx, extraClass, valueAttr, formatLabel) {
  var attr = valueAttr || "data-size-value";
  var labelFn = typeof formatLabel === "function" ? formatLabel : function (v) {
    return v;
  };
  return items
    .map(function (label, i) {
      var val = String(label);
      return (
        '<button type="button" class="pqv-opt-btn ' +
        (extraClass || "") +
        (i === 0 ? " is-active" : "") +
        '" data-product-idx="' +
        idx +
        '" ' +
        attr +
        '="' +
        escapeHtml(val) +
        '" aria-pressed="' +
        (i === 0 ? "true" : "false") +
        '">' +
        escapeHtml(labelFn(val)) +
        "</button>"
      );
    })
    .join("");
}
function buildPqvTypePills(types, idx, p, categoryKey) {
  return types
    .map(function (label, i) {
      var val = String(label);
      var typePrice = resolveProductPrice(p, categoryKey, val);
      return (
        '<button type="button" class="pqv-opt-btn pqv-type-opt' +
        (i === 0 ? " is-active" : "") +
        '" data-product-idx="' +
        idx +
        '" data-type-value="' +
        escapeHtml(val) +
        '" data-type-price="' +
        typePrice +
        '" aria-pressed="' +
        (i === 0 ? "true" : "false") +
        '">' +
        escapeHtml(val) +
        "</button>"
      );
    })
    .join("");
}
function getProductDescriptionHtml(p, categoryKey) {
  if (p && p.descriptionHtml) return p.descriptionHtml;
  var notes =
    window.SITE_LINKS && window.SITE_LINKS.productNotes && window.SITE_LINKS.productNotes[categoryKey];
  if (notes) return notes;
  if (window.SITE_LINKS && window.SITE_LINKS.productNotes && window.SITE_LINKS.productNotes.default) {
    return window.SITE_LINKS.productNotes.default;
  }
 return (
  "<p><strong>" +
  escapeHtml(p.name) +
  "</strong> — " +
  escapeHtml(displayFabricLabel(p.fabric, "")) +
  " | Premium Muslim Fashion, Delivering Nationwide Across Bangladesh.</p>"
);
}
function buildPqvRelatedHtml(p, idx, allProducts, categoryKey) {
  if (!allProducts || !allProducts.length) return "";
  var myBase = getProductBaseName(p.name);
  var picked = [];
  var seen = {};
  // Like the homepage rows: extra "- Back" / "- Side" photo entries are not separate products.
  function isPrimaryRelated(rp) {
    var s = String(rp && rp.name || "").toLowerCase();
    // Catalog visibility (Hidden / Search only) and the "Hide out-of-stock products" setting, as everywhere else.
    if (window.maCatalog && window.maCatalog.listable && !window.maCatalog.listable(rp, "shop")) return false;
    return s.indexOf("- back") === -1 && s.indexOf("- side") === -1;
  }
  allProducts.forEach(function (rp, ri) {
    if (ri === idx || !rp || !rp.name || !isPrimaryRelated(rp)) return;
    var base = getProductBaseName(rp.name);
    if (base === myBase) return;
    var key = rp.id || rp.name;
    if (seen[key]) return;
    seen[key] = true;
    picked.push({ product: rp, index: ri });
  });
  if (picked.length < 2) {
    allProducts.forEach(function (rp, ri) {
      if (ri === idx || !rp || picked.length >= 4 || !isPrimaryRelated(rp)) return;
      var key = rp.id || rp.name;
      if (seen[key]) return;
      seen[key] = true;
      picked.push({ product: rp, index: ri });
    });
  }
  if (!picked.length) return "";
  // Related Products use the homepage product card (same markup, styles and
  // add-to-cart/message logic as index-home-muslim-abaya.js) in the homepage's
  // 3-per-row slider. Which products are picked is unchanged.
  ensurePqvHomeRelatedCss();
  var sec = pqvHomeSectionMeta(categoryKey);
  var registry = {};
  var cards = picked
    .slice(0, 4)
    .map(function (row) {
      registry[String(row.product.id)] = row.product;
      return pqvHomeCardHtml(row.product);
    })
    .join("");
  window.__pqvHomeRelated = { sec: sec, products: registry };
  var seeAllHref = shopHref("/category");
  return (
    '<section class="pqv-related pqv-home-related" data-cat="' +
    escapeHtml(sec.key) +
    '">' +
    '<div class="home-section-head">' +
    '<h2 class="home-section-title">Related Products</h2>' +
    '<a class="home-section-viewall" href="' +
    escapeHtml(seeAllHref) +
    '">See All</a></div>' +
    '<div class="home-section-body">' +
    "<button type='button' class='home-row-arrow prev' aria-label='Previous'>&#8249;</button>" +
    '<div class="home-row">' +
    cards +
    "</div>" +
    "<button type='button' class='home-row-arrow next' aria-label='Next'>&#8250;</button>" +
    "</div></section>"
  );
}
/* ----------------------------------------------------------------------
   Related Products = homepage product cards.
   Card HTML, add-to-cart and slider behaviour are copied from
   index-home-muslim-abaya.js; styles come from related-home-cards.css
   (generated from the homepage CSS by scripts/build-related-home-cards.mjs).
   ---------------------------------------------------------------------- */
var PQV_HOME_RELATED_CSS = "/related-home-cards.css?v=e490b24d2333dac3";
var PQV_HOME_ROW_INTERVAL = 4500;
var PQV_HOME_CART_ICON =
  "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M3 4h1.6l1.1 11.2A2 2 0 0 0 7.7 17h9.7a2 2 0 0 0 2-1.7L21 8H7'/><circle cx='9' cy='20' r='1.35'/><circle cx='18' cy='20' r='1.35'/></svg>";
function ensurePqvHomeRelatedCss() {
  if (document.getElementById("pqv-home-related-css")) return;
  var link = document.createElement("link");
  link.id = "pqv-home-related-css";
  link.rel = "stylesheet";
  link.href = PQV_HOME_RELATED_CSS;
  document.head.appendChild(link);
}
function pqvHomeSectionMeta(key) {
  var secs = window.CATALOG_SECTIONS || [];
  for (var i = 0; i < secs.length; i++) {
    if (secs[i] && secs[i].key === key) return secs[i];
  }
  return { key: key || "", menu: key || "", path: "/" + (key || "") };
}
function pqvHomeHref(path) {
  if (typeof window.siteHref === "function") return window.siteHref(path);
  return path;
}
function pqvHomeWaLink() {
  return (window.SITE_MEDIA && window.SITE_MEDIA.whatsappOrderLink) || "https://wa.me/8801551642683";
}
/* Category label for a related card: the product's own category (it may differ from the page's). */
function pqvProductCategoryName(p) {
  var all = window.CATEGORY_PRODUCTS || {};
  var keys = Object.keys(all);
  for (var i = 0; i < keys.length; i++) {
    var list = all[keys[i]] || [];
    for (var j = 0; j < list.length; j++) {
      if (list[j] && String(list[j].id) === String(p && p.id)) return pqvCategoryName(keys[i]);
    }
  }
  return "";
}
function pqvHomeCardHtml(p) {
  var img = resolveCardImageSrc(p);
  var card = resolveCardImageCardSrc(p);
  var thumb = card || deriveCardThumbSrc(img) || img;
  var mobileAvif = deriveMobileCardAvifSrc(thumb);
  var dHref = pqvHomeHref("/product/" + encodeURIComponent(p.id || ""));
  var st = productStockStatus(p);
  var outOfStock = st.inStock === false;
  var catName = pqvProductCategoryName(p);
  return (
    "<article class='ah-card" +
    (outOfStock ? " ah-card-oos" : "") +
    "' data-pid='" +
    escapeHtml(p.id) +
    "'>" +
    "<a class='ah-card-media' href='" +
    escapeHtml(dHref) +
    "'>" +
    (outOfStock
      ? "<span class='ah-card-badge ah-card-badge-oos'>Sold Out</span>"
      : "<span class='ah-card-badge'>Sale</span>") +
    "<picture class='ah-card-picture'>" +
    (mobileAvif
      ? "<source media='(max-width: 767px)' type='image/avif' srcset='" + escapeHtml(encodeCardSrcsetUrl(mobileAvif)) + "'>"
      : "") +
    "<img src='" +
    escapeHtml(thumb) +
    "' data-card-src='" +
    escapeHtml(thumb) +
    "' data-full='" +
    escapeHtml(img) +
    "' alt='" +
    escapeHtml(p.name) +
    "' width='480' height='600' loading='lazy' decoding='async'" +
    " onerror=\"var pic=this.parentNode;var av=pic&&pic.tagName==='PICTURE'&&pic.firstElementChild;if(av&&av.tagName==='SOURCE'&&av.type==='image/avif'&&!this.hasAttribute('data-tried-avif')){this.setAttribute('data-tried-avif','1');av.remove();var c=this.getAttribute('data-card-src');if(c){this.src=c;return}}var f=this.getAttribute('data-full');var a=(this.currentSrc||this.src).split('?')[0];if(a.indexOf(location.origin)===0)a=a.slice(location.origin.length);var b=f?f.split('?')[0]:'';if(f&&a!==b){this.src=f;return}this.onerror=null;this.src='/images/Baby-Pink-Floral-Print.jpeg'\">" +
    "</picture>" +
    "</a>" +
    "<div class='ah-card-body'>" +
    // Same layout as the homepage card (index-home-muslim-abaya.js cardHtml): category, name, then
    // price + one "অর্ডার করুন" button that opens the product page (size/colour are chosen there).
    (catName ? "<span class='ah-card-cat'>" + escapeHtml(catName) + "</span>" : "") +
    "<a class='ah-card-name' href='" +
    escapeHtml(dHref) +
    "'>" +
    escapeHtml(p.name) +
    "</a>" +
    (outOfStock ? "<span class='ah-card-stock is-oos'>Out of Stock</span>" : "") +
    "<div class='ah-card-row ah-card-bottom'>" +
    "<span class='ah-card-price'>" +
    formatCardPriceText(p) +
    "</span>" +
    // In stock: straight to the product page (size/colour, then the order button there). Sold out: ask in the live chat.
    (outOfStock
      ? "<button type='button' class='ah-card-cta ah-card-chat' style='border:0;cursor:pointer;gap:4px'" + maChatProductAttrs(p, catName) + "><span aria-hidden='true'>💬</span> চ্যাটে জানুন</button>"
      : "<a class='ah-card-cta' href='" + escapeHtml(dHref) + "'>অর্ডার করুন</a>") +
    "</div>" +
    "</div>" +
    "</article>"
  );
}
/* Data for a "💬 চ্যাটে ..." button: a click opens the site's live chat with this product's card
   (support-chat.js maOpenSupportChatAbout, wired in site-footer.js on every page). */
function maChatProductAttrs(p, cat) {
  return ' data-ma-chat-product="1"' +
    ' data-chat-name="' + escapeHtml(String((p && p.name) || "")) + '"' +
    ' data-chat-price="' + escapeHtml(String(listingCardPrice(p) || (p && p.price) || "")) + '"' +
    ' data-chat-img="' + escapeHtml(String((p && (p.imageCard || p.image)) || "")) + '"' +
    ' data-chat-url="' + escapeHtml("/product/" + encodeURIComponent((p && p.id) || "")) + '"' +
    ' data-chat-stock="' + (p && p.soldOut ? "out" : "in") + '"' +
    ' data-chat-cat="' + escapeHtml(String(cat || (p && (p.categoryLabel || p.category)) || "")) + '"';
}
/* Same as addToCart() in index-home-muslim-abaya.js */
function pqvHomeAddToCart(sec, p) {
  // Products with Size Manager fields need the customer's measurements: open their page instead.
  if (p && p.id && shopSizeTemplate(p, sec.key)) {
    window.location.href = "/product/" + encodeURIComponent(p.id);
    return;
  }
  var price = listingCardPrice(p);
  var line = {
    id: p.id,
    name: p.name,
    price: price,
    quantity: 1,
    image: resolveCardImageSrc(p),
    category: sec.key,
    categoryLabel: sec.menu
  };
  if (typeof window.enrichHomeCartLine === "function") {
    line = window.enrichHomeCartLine(p, line);
  }
  var existing =
    typeof window.loadStoreCart === "function" ? window.loadStoreCart({ readOnly: true }) : [];
  var merged =
    typeof window.addOrMergeStoreCartItem === "function"
      ? window.addOrMergeStoreCartItem(existing, line)
      : existing.concat([line]);
  if (typeof window.markStoreCartSession === "function") {
    window.markStoreCartSession();
  }
  if (typeof window.afterCartMutation === "function") {
    window.afterCartMutation(merged);
  }
  if (typeof window.ensureCartDrawerHtml === "function") {
    window.ensureCartDrawerHtml();
  }
  if (typeof window.openCartDrawer === "function") {
    window.openCartDrawer();
  }
  if (typeof window.pushTrackingEvent === "function") {
    window.pushTrackingEvent("AddToCart", {
      content_ids: [p.id],
      content_name: p.name,
      content_type: "product",
      value: price,
      currency: "BDT"
    });
  }
  if (typeof window.showCartAddedToast === "function") {
    window.showCartAddedToast({
      label: "Product added to cart",
      name: p.name,
      image: resolveCardImageSrc(p),
      price: price
    });
  }
}
function pqvHomeRowAutoplayAllowed() {
  var mm = window.matchMedia;
  return !(mm && mm("(prefers-reduced-motion: reduce)").matches) &&
    !(mm && mm("(max-width: 900px), (pointer: coarse)").matches);
}
function categoryScrollBehavior() {
  var reduceMotion = false;
  try {
    reduceMotion = typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (_) {}
  return reduceMotion ? "auto" : "smooth";
}
function pqvHomeRowCanSlide(rowEl) {
  return rowEl && rowEl.scrollWidth > rowEl.clientWidth + 8;
}
function pqvHomeScrollRowBy(rowEl, dir) {
  if (!pqvHomeRowCanSlide(rowEl)) return;
  var page = Math.max(rowEl.clientWidth * 0.8, 1);
  var max = rowEl.scrollWidth - rowEl.clientWidth;
  if (dir > 0) {
    if (rowEl.scrollLeft >= max - 8) rowEl.scrollTo({ left: 0, behavior: categoryScrollBehavior() });
    else rowEl.scrollBy({ left: page, behavior: categoryScrollBehavior() });
    return;
  }
  if (rowEl.scrollLeft <= 8) rowEl.scrollTo({ left: max, behavior: categoryScrollBehavior() });
  else rowEl.scrollBy({ left: -page, behavior: categoryScrollBehavior() });
}
function pqvHomeStartRowAuto(body, rowEl) {
  if (body.__ahRowTimer) {
    clearInterval(body.__ahRowTimer);
    body.__ahRowTimer = 0;
  }
  if (!pqvHomeRowAutoplayAllowed() || document.hidden || !body.isConnected ||
      body.__ahRowVisible === false || !pqvHomeRowCanSlide(rowEl)) return;
  body.__ahRowTimer = setInterval(function () {
    if (!body.isConnected) {
      clearInterval(body.__ahRowTimer);
      body.__ahRowTimer = 0;
      return;
    }
    if (body.__ahRowPaused || document.hidden) return;
    pqvHomeScrollRowBy(rowEl, 1);
  }, PQV_HOME_ROW_INTERVAL);
}
function bindPqvHomeRelated(root) {
  var section = root && root.querySelector(".pqv-home-related");
  if (!section || section.__ahBound) return;
  section.__ahBound = true;
  section.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-action='add']");
    if (!btn) return;
    e.preventDefault();
    var card = btn.closest(".ah-card");
    var state = window.__pqvHomeRelated;
    if (!card || !state) return;
    var p = state.products[String(card.getAttribute("data-pid"))];
    if (!p || productStockStatus(p).inStock === false) return;
    pqvHomeAddToCart(state.sec, p);
    if (typeof window.playCartButtonAddedUi === "function") {
      window.playCartButtonAddedUi(btn);
    }
  });
  var body = section.querySelector(".home-section-body");
  var rowEl = section.querySelector(".home-row");
  if (!body || !rowEl) return;
  var prevArrow = body.querySelector(".home-row-arrow.prev");
  var nextArrow = body.querySelector(".home-row-arrow.next");
  if (prevArrow) {
    prevArrow.addEventListener("click", function () {
      pqvHomeScrollRowBy(rowEl, -1);
      pqvHomeStartRowAuto(body, rowEl);
    });
  }
  if (nextArrow) {
    nextArrow.addEventListener("click", function () {
      pqvHomeScrollRowBy(rowEl, 1);
      pqvHomeStartRowAuto(body, rowEl);
    });
  }
  body.addEventListener("mouseenter", function () { body.__ahRowPaused = true; });
  body.addEventListener("mouseleave", function () { body.__ahRowPaused = false; });
  body.addEventListener("touchstart", function () { body.__ahRowPaused = true; }, { passive: true });
  body.addEventListener("touchend", function () { body.__ahRowPaused = false; }, { passive: true });
  body.addEventListener("touchcancel", function () { body.__ahRowPaused = false; }, { passive: true });
  if (typeof window.IntersectionObserver === "function") {
    body.__ahRowVisible = false;
    new window.IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        body.__ahRowVisible = entry.isIntersecting;
        pqvHomeStartRowAuto(body, rowEl);
      });
    }, { threshold: 0.05 }).observe(body);
  }
  window.requestAnimationFrame(function () {
    pqvHomeStartRowAuto(body, rowEl);
  });
}
function syncPqvTopOffset() {
  var header = document.getElementById("site-header-mount");
  var h = header && header.offsetHeight ? header.offsetHeight : 0;
  document.documentElement.style.setProperty("--pqv-top-offset", h + "px");
}
function ensureSizeChartModal() {
  if (document.getElementById("sizeChartModal")) return;
  var el = document.createElement("div");
  el.id = "sizeChartModal";
  el.className = "pqv-sc";
  el.hidden = true;
  el.setAttribute("aria-hidden", "true");
  el.innerHTML =
    '<div class="pqv-sc-backdrop" data-sc-close="1"></div>' +
    '<div class="pqv-sc-dialog" role="dialog" aria-modal="true" aria-label="Size chart">' +
    '<button type="button" class="pqv-sc-close" data-sc-close="1" aria-label="Close">&times;</button>' +
    '<div class="pqv-sc-title">Size Chart</div>' +
    '<div id="sizeChartBody"></div>' +
    '<p id="sizeChartError" class="pqv-sc-error" hidden>Size chart is not available right now. Please contact us for size details.</p>' +
    "</div>";
  document.body.appendChild(el);
  el.addEventListener("click", function (ev) {
    if (ev.target.closest("[data-sc-close]")) closeSizeChartModal();
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") closeSizeChartModal();
  });
}
function openSizeChartModal(categoryKey) {
  ensureSizeChartModal();
  var modal = document.getElementById("sizeChartModal");
  var body = document.getElementById("sizeChartBody");
  var err = document.getElementById("sizeChartError");
  if (!modal || !body) return;
  var data = getSizeChartData(categoryKey);
  var html = buildSizeChartTableHtml(data);
  body.innerHTML = html;
  body.hidden = !html;
  if (err) err.hidden = !!html;
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("pqv-sc-open");
}
function closeSizeChartModal() {
  var modal = document.getElementById("sizeChartModal");
  if (!modal) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("pqv-sc-open");
}
function setPqvGallerySlide(modal, slideIndex) {
  if (!modal) return;
  var thumbs = modal.querySelectorAll(".pqv-thumb");
  if (!thumbs.length) return;
  var i = ((slideIndex % thumbs.length) + thumbs.length) % thumbs.length;
  var thumb = thumbs[i];
  var src = thumb.getAttribute("data-src");
  var mainImg = modal.querySelector("#pqvMainImg");
  if (!src || !mainImg) return;
  setPqvMainPhoto(mainImg, src);
  var thumbImg = thumb.querySelector("img");
  if (thumbImg && thumbImg.alt) mainImg.alt = thumbImg.alt;
  thumbs.forEach(function (t, j) {
    t.classList.toggle("is-active", j === i);
  });
  modal.setAttribute("data-pqv-slide", String(i));
      mainImg.style.transform = "";
  mainImg.style.transformOrigin = "center center";
  var stage = modal.querySelector(".pqv-zoom-stage");
  if (stage) stage.classList.remove("is-zooming");
  var colorPills = modal.querySelectorAll(".pqv-color-opt");
  // A photo that belongs to no colour (detail / back view) keeps the chosen colour as it is.
  var colorMatched = Array.prototype.some.call(colorPills, function (pill) {
    return (pill.getAttribute("data-color-image") || "") === src;
  });
  if (colorMatched) colorPills.forEach(function (pill) {
    var match = (pill.getAttribute("data-color-image") || "") === src;
    pill.classList.toggle("is-active", match);
    pill.setAttribute("aria-pressed", match ? "true" : "false");
  });
  if (colorMatched) {
    var specColor = modal.querySelector("#pqvSpecColor");
    var activeColor = modal.querySelector(".pqv-color-opt.is-active");
    if (specColor && activeColor) {
      specColor.textContent = activeColor.getAttribute("data-color-label") || "";
    }
    syncPqvColorStock(modal);
  }
  updatePqvGalleryNav(modal);
  pqvSyncMoreTile(modal);
}
function updatePqvGalleryNav(modal) {
  if (!modal) return;
  var count = modal.querySelectorAll(".pqv-thumb").length;
  var show = count > 1;
  var prev = modal.querySelector(".pqv-nav-prev");
  var next = modal.querySelector(".pqv-nav-next");
  if (prev) prev.hidden = !show;
  if (next) next.hidden = !show;
}
function bindPqvGalleryArrows(modal) {
  if (!modal) return;
  updatePqvGalleryNav(modal);
  if (modal.getAttribute("data-pqv-nav-bound") === "1") return;
  modal.setAttribute("data-pqv-nav-bound", "1");
  modal.addEventListener("click", function (ev) {
    var nav = ev.target.closest("[data-pqv-nav]");
    if (!nav) return;
    ev.preventDefault();
    ev.stopPropagation();
    var i = parseInt(modal.getAttribute("data-pqv-slide") || "0", 10);
    setPqvGallerySlide(modal, pqvNextShownSlide(modal, i, nav.getAttribute("data-pqv-nav") === "prev" ? -1 : 1));
  });
}
/* ----------------------------------------------------------------------
   Gallery organiser (same on every product page and quick view):
   1. Colours: every photo stays in the thumbnail strip on every product (owner's rule, Dec 2026: the
      strip must look the same on all pages); choosing a colour shows and highlights its photo.
      PQV_FILTER_BY_COLOR = true would instead show only the chosen colour's photos.
   2. Desktop: the strip is never taller than the big photo (CSS: .pqv-thumbs.is-organised).
   3. More than PQV_THUMB_LIMIT photos: the last tile shows "+N" and opens every photo.
   ---------------------------------------------------------------------- */
var PQV_THUMB_LIMIT = 5;
var PQV_FILTER_BY_COLOR = false;
function pqvThumbShown(t) {
  return !!t && !t.classList.contains("is-color-hidden") && t.style.display !== "none";
}
/** Index of the next photo in the current colour (photos of other colours are skipped). */
function pqvNextShownSlide(modal, from, dir) {
  var thumbs = modal.querySelectorAll(".pqv-thumb");
  var n = thumbs.length;
  if (!n) return 0;
  for (var step = 1; step <= n; step++) {
    var j = (((from + dir * step) % n) + n) % n;
    if (pqvThumbShown(thumbs[j])) return j;
  }
  return from;
}
function pqvColorPhotoMap(p) {
  // Only colours saved in Product Manager, each with its own photo; never guessed from file names.
  if (!p || !Array.isArray(p.colorVariants) || p.colorVariants.length < 2) return null;
  var map = {}, count = 0;
  getProductColorVariants(p).forEach(function (row) {
    if (row && row.image && !map[row.image]) { map[row.image] = row.color || row.colorLabel || "1"; count++; }
  });
  return count > 1 ? map : null;
}
function pqvApplyColorFilter(modal) {
  var box = modal && modal.querySelector(".pqv-thumbs.is-organised");
  if (!box || box.getAttribute("data-color-filter") !== "1") return;
  var on = modal.querySelector(".pqv-color-opt.is-active");
  var img = on ? on.getAttribute("data-color-image") || "" : "";
  if (!img) return; // a colour without its own photo: keep every photo visible
  box.querySelectorAll(".pqv-thumb[data-pqv-color-photo]").forEach(function (t) {
    t.classList.toggle("is-color-hidden", !pqvSamePhoto(t.getAttribute("data-src"), img));
  });
}
function pqvLayoutThumbs(modal) {
  var box = modal && modal.querySelector(".pqv-thumbs.is-organised");
  if (!box) return;
  var old = box.querySelector(".pqv-thumb-more");
  if (old) old.remove();
  var shown = Array.prototype.filter.call(box.querySelectorAll(".pqv-thumb"), function (t) {
    t.classList.remove("is-collapsed");
    return pqvThumbShown(t);
  });
  box.classList.toggle("is-single", shown.length < 2);
  if (shown.length <= PQV_THUMB_LIMIT) return;
  var keep = PQV_THUMB_LIMIT - 1;
  shown.slice(keep).forEach(function (t) { t.classList.add("is-collapsed"); });
  var first = shown[keep];
  var src = first.getAttribute("data-src") || "";
  var more = document.createElement("button");
  more.type = "button";
  more.className = "pqv-thumb-more";
  more.setAttribute("aria-label", "সব ছবি দেখুন (" + shown.length + "টি)");
  more.innerHTML = '<img src="' + escapeHtml(pqvSmallPhoto(src) || src) + '" alt="" loading="lazy" decoding="async">' +
    '<span class="pqv-thumb-more-count">+' + (shown.length - keep) + "</span>";
  more.addEventListener("click", function () { openPqvAllPhotos(modal); });
  box.insertBefore(more, first);
  pqvSyncMoreTile(modal);
}
/** The "+N" tile is highlighted while one of the photos it holds is in the big frame. */
function pqvSyncMoreTile(modal) {
  var more = modal && modal.querySelector(".pqv-thumb-more");
  if (!more) return;
  more.classList.toggle("is-active", !!modal.querySelector(".pqv-thumb.is-collapsed.is-active"));
}
function openPqvAllPhotos(modal) {
  var thumbs = modal.querySelectorAll(".pqv-thumb");
  var items = [];
  thumbs.forEach(function (t, i) {
    if (!pqvThumbShown(t)) return;
    var im = t.querySelector("img");
    items.push({ i: i, src: t.getAttribute("data-src") || "", alt: im ? im.alt : "", active: t.classList.contains("is-active") });
  });
  if (!items.length) return;
  var prevFocus = document.activeElement;
  var box = document.createElement("div");
  box.className = "pqv-all-photos";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "সব ছবি");
  box.innerHTML = '<div class="pqv-all-photos-panel">' +
    '<div class="pqv-all-photos-head"><span>সব ছবি (' + items.length + ')</span>' +
    '<button type="button" class="pqv-all-photos-close" aria-label="বন্ধ করুন">&times;</button></div>' +
    '<div class="pqv-all-photos-grid">' + items.map(function (it) {
      return '<button type="button" class="pqv-all-photo' + (it.active ? " is-active" : "") + '" data-slide="' + it.i + '">' +
        '<img src="' + escapeHtml(pqvSmallPhoto(it.src) || it.src) + '" data-full="' + escapeHtml(it.src) + '" alt="' + escapeHtml(it.alt) + '" loading="lazy" decoding="async" ' +
        'onerror="var f=this.getAttribute(\'data-full\');if(f&&this.src.indexOf(\'images/card/\')!==-1){this.src=f}else{this.onerror=null}"></button>';
    }).join("") + "</div></div>";
  function close() {
    document.removeEventListener("keydown", onKey, true);
    box.remove();
    document.body.classList.remove("pqv-all-photos-open");
    if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) {}
  }
  function onKey(ev) { if (ev.key === "Escape") { ev.preventDefault(); close(); } }
  box.addEventListener("click", function (ev) {
    var pick = ev.target.closest(".pqv-all-photo");
    if (pick) {
      setPqvGallerySlide(modal, parseInt(pick.getAttribute("data-slide"), 10) || 0);
      close();
      return;
    }
    if (ev.target === box || ev.target.closest(".pqv-all-photos-close")) close();
  });
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(box);
  document.body.classList.add("pqv-all-photos-open");
  var closeBtn = box.querySelector(".pqv-all-photos-close");
  if (closeBtn) closeBtn.focus();
}
function initPqvThumbOrganiser(modal, p) {
  var box = modal && modal.querySelector(".pqv-thumbs");
  if (!box || box.classList.contains("is-organised")) return;
  box.classList.add("is-organised");
  var map = pqvColorPhotoMap(p);
  if (map) {
    if (PQV_FILTER_BY_COLOR) box.setAttribute("data-color-filter", "1");
    box.querySelectorAll(".pqv-thumb").forEach(function (t) {
      var src = t.getAttribute("data-src") || "";
      var hit = map[src];
      if (!hit) Object.keys(map).forEach(function (k) { if (!hit && pqvSamePhoto(k, src)) hit = map[k]; });
      if (hit) t.setAttribute("data-pqv-color-photo", hit);
    });
    // Start on the colour that matches the photo shown first, so photo and colour agree.
    var thumbs = modal.querySelectorAll(".pqv-thumb");
    var start = 0;
    thumbs.forEach(function (t, i) { if (t.classList.contains("is-active")) start = i; });
    if (thumbs[start] && thumbs[start].hasAttribute("data-pqv-color-photo")) setPqvGallerySlide(modal, start);
    modal.querySelectorAll(".pqv-color-opt").forEach(function (pill) {
      pill.addEventListener("click", function () {
        pqvApplyColorFilter(modal);
        pqvLayoutThumbs(modal);
      });
    });
    pqvApplyColorFilter(modal);
  }
  pqvLayoutThumbs(modal);
  // A broken photo hides its own thumbnail later: lay the strip out again.
  if (window.MutationObserver) {
    var pending = false;
    new MutationObserver(function () {
      if (pending) return;
      pending = true;
      setTimeout(function () { pending = false; pqvLayoutThumbs(modal); }, 50);
    }).observe(box, { subtree: true, attributes: true, attributeFilter: ["style"] });
  }
}
/* ----------------------------------------------------------------------
   SECTION 5: কুইক-ভিউ মডাল — ইভেন্ট বাইন্ডিং
   পপআপের ভেতরের বাটন/সাইজ/কালার ক্লিক করলে কী হবে, সেই ইভেন্ট লিসেনার
   এখানে সেট হয়।
   ---------------------------------------------------------------------- */

/** Product page / quick view: shows the chosen variation's own price (crossed-out regular price on sale)
 *  and blocks Add to Cart / Buy Now for a variation that is switched off in Product Manager. */
function refreshPqvVariation(modal, p, categoryKey, idx) {
  if (!modal || !p || !Array.isArray(p.variations) || !p.variations.length) return;
  if (shopSizeTemplate(p, categoryKey)) return; // Size Manager fields: the cart line still gets the variation price
  var type = getSelectedTypeForIdx(modal, idx) || getDefaultProductType(p, categoryKey);
  var item = applySelectedColorToProduct(Object.assign({}, p, { _cartType: type }), getSelectedColorVariantForIdx(modal, idx, p));
  var line = buildShopCartLineItem(item, 1, getSelectedSizeForIdx(modal, idx), categoryKey, type, getSelectedBodyValueForIdx(modal, idx));
  var v = shopLineVariation(item, line);
  var soldOut = !!(v && v.enabled !== false && v.stockStatus === "outofstock");
  var off = !!(v && v.enabled === false) || soldOut;
  var priceEl = modal.querySelector("#pqvPrice");
  if (priceEl && v && !off && parseInt(v.price, 10) > 0) {
    var now = parseInt(v.price, 10), was = parseInt(v.regularPrice, 10);
    priceEl.innerHTML = was > now
      ? '<del class="ma-price-was" aria-label="Regular price \u09F3' + was + '">\u09F3' + was + '</del> <span class="ma-price-now">\u09F3' + now + '</span> <span class="ma-price-off">-' + Math.round((1 - now / was) * 100) + '%</span>'
      : formatBdtPrice(now);
    priceEl.setAttribute("data-price", String(now));
  } else if (priceEl && !off) {
    updatePqvPriceDisplay(modal, p, categoryKey, type);
  }
  // The variation's own photo (Product Manager → Variations → Variation image) is shown when it is chosen.
  if (v && v.image) {
    var file = function (u) { return String(u || "").split(/[?#]/)[0].split("/").pop().toLowerCase(); };
    var thumbs = modal.querySelectorAll(".pqv-thumb");
    for (var t = 0; t < thumbs.length; t++) {
      if (file(thumbs[t].getAttribute("data-src")) !== file(v.image)) continue;
      // Only the photo changes; the chosen colour stays as it is (setPqvGallerySlide would re-pick it).
      var mainImgEl = modal.querySelector("#pqvMainImg");
      // Only an http(s) photo URL is put back into the main image.
      var photoUrl = null;
      try { photoUrl = new URL(thumbs[t].getAttribute("data-src") || "", window.location.href); } catch (e) { photoUrl = null; }
      if (mainImgEl && photoUrl && /^https?:$/.test(photoUrl.protocol)) setPqvMainPhoto(mainImgEl, thumbs[t].getAttribute("data-src"));
      for (var u = 0; u < thumbs.length; u++) thumbs[u].classList.toggle("is-active", u === t);
      modal.setAttribute("data-pqv-slide", String(t));
      break;
    }
  }
  var btn = modal.querySelector(".pqv-act-cart[data-product-idx]:not(.pqv-wholesale-add)");
  var buy = modal.querySelector(".pqv-act-buy");
  var stockEl = modal.querySelector(".pqv-stock");
  if (off) {
    if (btn) { btn.disabled = true; btn.textContent = soldOut ? "Out of Stock" : "Unavailable"; }
    if (buy) buy.disabled = true;
    if (stockEl) { stockEl.classList.add("is-oos"); stockEl.textContent = soldOut ? "Out of stock" : "This option is not available"; }
    modal.setAttribute("data-variation-off", "1");
  } else if (modal.getAttribute("data-variation-off") === "1") {
    modal.removeAttribute("data-variation-off");
    if (btn) btn.disabled = false;
    if (buy) buy.disabled = false;
    syncPqvColorStock(modal);
    refreshOpenProductPanels();
  }
}
function bindPqvInteractions(p, idx, categoryKey, scopeRoot) {
  var modal = scopeRoot || getActivePqvScope();
  if (!modal) return;
  categoryKey =
    categoryKey || modal.getAttribute("data-category-key") || getShopCategoryKey() || "";
  var mainImg = modal.querySelector("#pqvMainImg");
  var imgSrc = resolveCardImageSrc(p);
  modal.setAttribute("data-pqv-slide", "0");
  updatePqvGalleryNav(modal);
  modal.querySelectorAll(".pqv-thumb").forEach(function (thumb, thumbIdx) {
    thumb.addEventListener("click", function () {
      setPqvGallerySlide(modal, thumbIdx);
    });
  });
  bindPqvGalleryArrows(modal);
  syncPqvColorStock(modal);
  modal.querySelectorAll(".pqv-color-opt").forEach(function (btn) {
    btn.addEventListener("click", function () {
      modal.querySelectorAll(".pqv-color-opt").forEach(function (b) {
        if (b.getAttribute("data-product-idx") !== String(idx)) return;
        b.classList.remove("is-active");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("is-active");
      btn.setAttribute("aria-pressed", "true");
      var specColor = modal.querySelector("#pqvSpecColor");
      if (specColor) specColor.textContent = btn.getAttribute("data-color-label") || "";
      syncPqvColorStock(modal);
      refreshPqvVariation(modal, p, categoryKey, idx);
      var img = btn.getAttribute("data-color-image") || "";
      var thumbs = modal.querySelectorAll(".pqv-thumb");
      var shown = false;
      for (var t = 0; t < thumbs.length; t++) {
        if (pqvSamePhoto(thumbs[t].getAttribute("data-src"), img)) {
          setPqvGallerySlide(modal, t);
          shown = true;
          break;
        }
      }
      // Last resort: the colour photo is not in the gallery at all — show it as the main photo anyway.
      if (!shown && img) {
        var mainImg = modal.querySelector("#pqvMainImg");
        if (mainImg) setPqvMainPhoto(mainImg, resolveCardImageSrc({ image: img }) || img);
      }
    });
  });
  modal.querySelectorAll(".pqv-measure-opt").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var mi = btn.getAttribute("data-measure-i");
      modal.querySelectorAll(".pqv-measure-opt[data-measure-i='" + mi + "']").forEach(function (b) {
        if (b.getAttribute("data-product-idx") !== String(idx)) return;
        b.classList.remove("is-active");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("is-active");
      btn.setAttribute("aria-pressed", "true");
    });
  });
  modal.querySelectorAll(".pqv-size-opt, .pqv-length-opt, .pqv-type-opt, .pqv-body-opt, .pqv-palazzo-opt").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var groupClass = btn.classList.contains("pqv-type-opt")
        ? ".pqv-type-opt"
        : btn.classList.contains("pqv-length-opt")
          ? ".pqv-length-opt"
          : btn.classList.contains("pqv-palazzo-opt")
            ? ".pqv-palazzo-opt"
          : btn.classList.contains("pqv-body-opt")
            ? ".pqv-body-opt"
            : ".pqv-size-opt";
      modal.querySelectorAll(groupClass).forEach(function (b) {
        if (b.getAttribute("data-product-idx") !== String(idx)) return;
        b.classList.remove("is-active");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("is-active");
      btn.setAttribute("aria-pressed", "true");
      if (btn.classList.contains("pqv-type-opt")) {
        var typeVal = btn.getAttribute("data-type-value");
        var typePrice = btn.getAttribute("data-type-price");
        if (typePrice) {
          var priceEl = modal.querySelector("#pqvPrice");
          if (priceEl) {
            priceEl.innerHTML = optionPriceHtml(p, typeVal, typePrice);
            priceEl.setAttribute("data-price", typePrice);
          }
        } else {
          updatePqvPriceDisplay(modal, p, categoryKey, typeVal);
        }
        var specType = modal.querySelector("#pqvSpecType");
        if (specType) {
          specType.textContent =
            typeVal +
            " · " +
            formatBdtPrice(typePrice || resolveProductPrice(p, categoryKey, typeVal));
        }
      }
      refreshPqvVariation(modal, p, categoryKey, idx);
    });
  });
  var chartBtn = modal.querySelector("[data-pqv-size-chart]");
  if (chartBtn) {
    chartBtn.addEventListener("click", function () {
      openSizeChartModal(chartBtn.getAttribute("data-chart-category") || "");
    });
  }
  var customSizeBtnEl = modal.querySelector("[data-pqv-custom-size]");
  if (customSizeBtnEl && typeof window.openCustomSizeModal === "function") {
    customSizeBtnEl.addEventListener("click", function () {
      window.openCustomSizeModal({
        id: customSizeBtnEl.getAttribute("data-product-id"),
        name: customSizeBtnEl.getAttribute("data-product-name"),
        price: resolveProductPrice(p, categoryKey, getSelectedTypeForIdx(modal, idx) || getDefaultProductType(p, categoryKey)),
        productType: getSelectedTypeForIdx(modal, idx) || getDefaultProductType(p, categoryKey),
        image: customSizeBtnEl.getAttribute("data-product-image"),
        category: customSizeBtnEl.getAttribute("data-category")
      });
    });
  }
  var jumpDesc = modal.querySelector("[data-pqv-jump-desc]");
  if (jumpDesc) {
    jumpDesc.addEventListener("click", function () {
      var block = modal.querySelector("#pqvDescBlock");
      if (block) block.scrollIntoView({ behavior: categoryScrollBehavior(), block: "start" });
    });
  }
  var qtyInput = modal.querySelector("#pqvQty");
  var minus = modal.querySelector("[data-pqv-qty='minus']");
  var plus = modal.querySelector("[data-pqv-qty='plus']");
  if (qtyInput && minus && plus) {
    minus.addEventListener("click", function () {
      setPqvQtyInput(qtyInput, getPqvQuantity(modal) - 1);
    });
    plus.addEventListener("click", function () {
      setPqvQtyInput(qtyInput, getPqvQuantity(modal) + 1);
    });
  }
  modal.querySelectorAll(".pqv-tab").forEach(function (tab) {
    tab.addEventListener("click", function () {
      var key = tab.getAttribute("data-tab");
      modal.querySelectorAll(".pqv-tab").forEach(function (t) {
        t.classList.toggle("is-active", t === tab);
      });
      modal.querySelectorAll(".pqv-tab-panel").forEach(function (panel) {
        panel.classList.toggle("is-active", panel.getAttribute("data-panel") === key);
      });
    });
  });
  if (mainImg && !mainImg.getAttribute("data-bound")) {
    mainImg.setAttribute("data-bound", "1");
    setPqvMainPhoto(mainImg, imgSrc);
  }
  bindPqvImageZoom(modal);
  initPqvThumbOrganiser(modal, p);
  bindPqvMuslimAbayaExtras(modal);
  bindPqvQtyInput(modal);
  bindPqvWholesale(modal);
  var activeType =
    getSelectedTypeForIdx(modal, idx) || getDefaultProductType(p, categoryKey);
  updatePqvPriceDisplay(modal, p, categoryKey, activeType);
  refreshPqvVariation(modal, p, categoryKey, idx);
}
function bindPqvQtyInput(modal) {
  var qtyInput = modal.querySelector("#pqvQty");
  if (!qtyInput) return;
  setPqvQtyInput(qtyInput, qtyInput.value);
  qtyInput.addEventListener("input", function () {
    setPqvQtyInput(qtyInput, qtyInput.value);
  });
  qtyInput.addEventListener("blur", function () {
    setPqvQtyInput(qtyInput, qtyInput.value);
  });
}
function bindPqvImageZoom(modal) {
  var stage = modal.querySelector(".pqv-zoom-stage");
  var img = modal.querySelector("#pqvMainImg");
  if (!stage || !img) return;
  var zoomScale = 2.2;
  function resetZoom() {
    img.style.transform = "";
    img.style.transformOrigin = "center center";
    stage.classList.remove("is-zooming");
  }
  stage.addEventListener("mousemove", function (e) {
    if (window.matchMedia("(max-width: 900px)").matches) return;
    var rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var x = ((e.clientX - rect.left) / rect.width) * 100;
    var y = ((e.clientY - rect.top) / rect.height) * 100;
    img.style.transformOrigin = x + "% " + y + "%";
    img.style.transform = "scale(" + zoomScale + ")";
    stage.classList.add("is-zooming");
  });

  stage.addEventListener("mouseleave", resetZoom);

  modal.querySelectorAll(".pqv-thumb, .pqv-nav").forEach(function (el) {
    el.addEventListener("click", resetZoom);
  });
}
function getQuickViewModalShellHtml() {
  return (
    '<button type="button" class="pqv-float-close" data-pqv-close="1" aria-label="Close">&times;</button>' +
    '<div class="pqv-dialog" role="dialog" aria-modal="true" aria-labelledby="pqvTitle">' +
    '<div id="pqvBody" class="pqv-body"></div></div>'
  );
}
function ensureQuickViewModal() {
  var existing = document.getElementById("productQuickView");
  if (existing) {
    existing.className = "pqv pqv-overlay";
    if (!existing.querySelector(".pqv-dialog")) {
      existing.innerHTML = getQuickViewModalShellHtml();
    }
    return existing;
  }
  var modal = document.createElement("div");
  modal.id = "productQuickView";
  modal.className = "pqv pqv-overlay";
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
  modal.innerHTML = getQuickViewModalShellHtml();
  document.body.appendChild(modal);
  modal.addEventListener("click", function (ev) {
    if (ev.target === modal || ev.target.closest("[data-pqv-close]")) {
      closeProductQuickView();
    }
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") closeProductQuickView();
  });
  if (!window.__pqvGalleryKeysBound) {
    window.__pqvGalleryKeysBound = true;
    document.addEventListener("keydown", function (ev) {
      var m = getActivePqvScope();
      if (!m) return;
      if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
      ev.preventDefault();
      var i = parseInt(m.getAttribute("data-pqv-slide") || "0", 10);
      setPqvGallerySlide(m, ev.key === "ArrowLeft" ? i - 1 : i + 1);
    });
  }
  return modal;
}
/* ----------------------------------------------------------------------
   SECTION 6: মোবাইল স্টিকি অর্ডার বার
   প্রোডাক্ট পেজে মূল বাটনগুলো স্ক্রল করে পার হলে নিচে ভেসে থাকা বার:
   উপরে ছবি + বাছাই করা রঙ/সাইজ + দাম (চাপলে অপশনে ফিরে যায়),
   নিচে Add to Cart / অর্ডার করুন / Send Message।
   ---------------------------------------------------------------------- */
function ensureStickyOrderBarStyles() {
  if (document.getElementById("sticky-order-bar-style")) return;
  var style = document.createElement("style");
  style.id = "sticky-order-bar-style";
  style.textContent =
    "#stickyOrderBar{position:fixed;left:0;right:0;bottom:calc(64px + env(safe-area-inset-bottom,0px));z-index:600;" +
    "background:#fff;border-top:1px solid #ececec;box-shadow:0 -3px 14px rgba(0,0,0,.08);" +
    "display:none;padding:8px 14px 10px;}" +
    "@media (min-width:769px){#stickyOrderBar{display:none !important;}}" +
    "@media (max-height:420px) and (orientation:landscape){#stickyOrderBar{bottom:0;}#stickyOrderBar .sob-info{display:none;}}" +
    "#stickyOrderBar.is-visible{display:block;}" +
    "body.cart-drawer-open #stickyOrderBar{display:none !important;}" +
    "#stickyOrderBar .sob-info{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;margin:0 0 8px;padding:0;" +
    "border:0;background:none;color:#111;font-family:inherit;text-align:left;cursor:pointer;}" +
    "#stickyOrderBar .sob-img{width:33px;height:44px;flex:none;object-fit:cover;background:#f4f2ef;}" +
    "#stickyOrderBar .sob-text{flex:1;min-width:0;}" +
    "#stickyOrderBar .sob-name,#stickyOrderBar .sob-pick{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
    "#stickyOrderBar .sob-name{font-size:13px;font-weight:600;line-height:1.4;}" +
    "#stickyOrderBar .sob-pick{font-size:12px;line-height:1.5;color:#5f5a54;}" +
    "#stickyOrderBar .sob-pick.is-missing{color:#b42318;font-weight:600;}" +
    "#stickyOrderBar .sob-price{flex:none;font-size:15px;font-weight:700;}" +
    "#stickyOrderBar .sob-was{margin-right:6px;font-size:12px;font-weight:400;color:#77716a;}#stickyOrderBar .sob-was:empty{display:none;}" +
    "#stickyOrderBar .sob-btns{display:flex;gap:8px;}" +
    "#stickyOrderBar .sob-btn{flex:1 1 0;min-width:0;min-height:46px;border-radius:0;border:1.5px solid #111;" +
    "background:#fff;color:#111;font-size:13px;font-weight:700;padding:0 4px;cursor:pointer;" +
    "font-family:inherit;text-align:center;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}" +
    "#stickyOrderBar .sob-btn[hidden]{display:none;}" +
    "#stickyOrderBar .sob-btn:active{opacity:.7;}" +
    "#stickyOrderBar .sob-btn:focus-visible,#stickyOrderBar .sob-info:focus-visible{outline:2px solid #b69655;outline-offset:2px;}" +
    "#stickyOrderBar .sob-buy,#stickyOrderBar.is-oos .sob-msg{background:#111;color:#fff;}" +
    "#stickyOrderBar .sob-buy{flex-grow:1.2;font-size:15px;}" +
    "@media (max-width:389px){#stickyOrderBar{padding-left:10px;padding-right:10px;}#stickyOrderBar .sob-btns{gap:6px;}" +
    "#stickyOrderBar .sob-btn{flex:1 1 auto;padding:0 6px;font-size:12px;white-space:nowrap;}#stickyOrderBar .sob-buy{font-size:14px;}}" +
    "@media (max-width:768px){html body.ma-sob-on{padding-bottom:190px !important;}" +
    // The raised Home circle of the bottom menu would be cut by this bar: keep it inside the menu meanwhile.
    "body.ma-sob-on .mbn-bar-dark .mbn-home-circle{top:4px;width:54px;height:54px;box-shadow:none;}" +
    "body.ma-sob-on #maTrackSwitch{bottom:196px !important;}}" +
    // Before the page's own buttons are reached: one slim line with price and order button, so the photo stays visible.
    "#stickyOrderBar.is-compact.is-visible{display:flex;align-items:center;gap:10px;padding:7px 12px;}" +
    "#stickyOrderBar.is-compact .sob-info{flex:1 1 auto;width:auto;min-width:0;margin:0;}" +
    "#stickyOrderBar.is-compact .sob-img,#stickyOrderBar.is-compact .sob-pick,#stickyOrderBar.is-compact .sob-cart,#stickyOrderBar.is-compact:not(.is-oos) .sob-msg{display:none;}" +
    "#stickyOrderBar.is-compact .sob-info{flex-direction:column;align-items:flex-start;justify-content:center;gap:0;}" +
    "#stickyOrderBar.is-compact .sob-text{flex:none;max-width:100%;}#stickyOrderBar.is-compact .sob-name{font-size:12px;font-weight:400;color:#5f5a54;}" +
    "#stickyOrderBar.is-compact .sob-price{font-size:18px;line-height:1.3;}#stickyOrderBar.is-compact .sob-was{font-size:13px;}" +
    "#stickyOrderBar.is-compact .sob-btns{flex:0 0 auto;}#stickyOrderBar.is-compact .sob-btn{flex:none;min-width:150px;padding:0 16px;font-size:16px;}";
  document.head.appendChild(style);
}

var stickyOrderCleanup = null;

/** Runs the same code as a tap on the page's own Add to Cart / Order button. A scripted .click() cannot be used:
    onGlobalShopCartClick ignores untrusted clicks. Callers pass only real taps (ev.isTrusted). */
function runPqvActionFromStickyBar(realBtn) {
  if (!realBtn || realBtn.disabled) return;
  if (realBtn.tagName === "A") { realBtn.click(); return; } // external product: just a link
  onGlobalShopCartClick({ type: "sticky-bar", target: realBtn, preventDefault: function () {}, stopPropagation: function () {} });
}

/** What the customer has chosen so far: {text, missing}. The size text is the one the cart line will carry. */
function getStickyPickText(root, idx, product) {
  if (!product) return { text: "", missing: false };
  var soldOutColour = root.querySelector(".pqv-color-opt.is-active.is-soldout");
  if (soldOutColour) return { text: "এই রঙটি শেষ — অন্য রঙ বেছে নিন", missing: true };
  var categoryKey = getShopCategoryKey() || "";
  var tpl = shopSizeTemplate(product, categoryKey);
  var sized = tpl ? window.maSizeStore.check(tpl, root, false) : null;
  if (sized && !sized.ok) return { text: "সাইজ বেছে নিন", missing: true };
  var type = getSelectedTypeForIdx(root, idx);
  var item = applySelectedColorToProduct(
    Object.assign({}, product, { _cartType: type, _measureText: getSelectedMeasuresText(root, idx, product) }),
    getSelectedColorVariantForIdx(root, idx, product)
  );
  var qty = getPqvQuantity(root);
  var line = buildShopCartLineItem(item, qty, getSelectedSizeForIdx(root, idx), categoryKey, type, getSelectedBodyValueForIdx(root, idx), sized);
  var size = String(line.size || "").trim();
  var parts = [root.querySelector(".pqv-color-opt") ? line.colorLabel : "", /^\d/.test(size) ? "Size " + size : size, type];
  if (qty > 1) parts.push("× " + qty);
  return { text: parts.filter(Boolean).join(" · "), missing: false };
}

function initStickyOrderBar(root) {
  teardownStickyOrderBar();
  var actionsRow = root.querySelector(".pqv-actions-row");
  if (!actionsRow) return;
  ensureStickyOrderBarStyles();

  var bar = document.getElementById("stickyOrderBar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "stickyOrderBar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Quick order");
    document.body.appendChild(bar);
  }
  bar.innerHTML =
    '<button type="button" class="sob-info" aria-label="রঙ ও সাইজ বদলান">' +
    '<img class="sob-img" alt="" width="33" height="44" hidden>' +
    '<span class="sob-text"><span class="sob-name"></span><span class="sob-pick"></span></span>' +
    '<span class="sob-price"><del class="sob-was"></del><span class="sob-now"></span></span></button>' +
    '<div class="sob-btns">' +
    '<button type="button" class="sob-btn sob-cart">Add to Cart</button>' +
    '<button type="button" class="sob-btn sob-buy" lang="bn">অর্ডার করুন</button>' +
    // data-ma-chat-product: the site's live chat opens with this product (same as the page's own chat button).
    '<button type="button" class="sob-btn sob-msg" data-ma-chat-product="1">Send Message</button></div>';

  var el = function (sel) { return bar.querySelector(sel); };
  var cart = el(".sob-cart"), buy = el(".sob-buy"), msg = el(".sob-msg");
  var realCart = function () { return actionsRow.querySelector(".pqv-act-cart"); };
  var realBuy = function () { return actionsRow.querySelector(".pqv-act-buy"); };

  cart.addEventListener("click", function (ev) { if (ev.isTrusted) runPqvActionFromStickyBar(realCart()); });
  buy.addEventListener("click", function (ev) {
    if (!ev.isTrusted) return;
    // From the first screen: with several sizes/colours, show them first, so nobody orders the preselected one unseen.
    if (bar.classList.contains("is-compact") && !choicesSeen && hasChoices()) { showChoices(); return; }
    runPqvActionFromStickyBar(realBuy());
  });
  buy.addEventListener("pointerdown", function () {
    if (typeof window.maLoadCheckoutPopup === "function") window.maLoadCheckoutPopup().catch(function () {});
  }, { passive: true });
  var choicesSeen = false;
  function choicesBox() { return root.querySelector(".pqv-config") || root.querySelector(".pqv-config-left") || actionsRow; }
  function hasChoices() {
    return Array.prototype.some.call(choicesBox().querySelectorAll("button[aria-pressed]"), function (b) {
      return b.parentElement.querySelectorAll(":scope > button[aria-pressed]").length > 1;
    });
  }
  // Every choice in view, with the page's own buttons just above the bottom menu when the screen is tall enough.
  function showChoices() {
    choicesSeen = true;
    var header = document.getElementById("site-header-mount");
    var top = choicesBox().getBoundingClientRect().top - (header ? Math.max(0, header.offsetHeight) : 110) - 8; // under the sticky header
    var bottom = actionsRow.getBoundingClientRect().bottom - (window.innerHeight - 64) + 12;
    window.scrollTo({ top: Math.max(0, window.scrollY + Math.min(top, bottom)), behavior: categoryScrollBehavior() });
  }
  el(".sob-info").addEventListener("click", showChoices);

  // The bar always mirrors the page: photo, choices, price and stock.
  function setText(node, text) { if (node.textContent !== text) node.textContent = text; }
  function sync() {
    var rc = realCart(), rb = realBuy();
    var products = shopCartCtx.products || [];
    var idx = rc ? parseInt(rc.getAttribute("data-product-idx"), 10) : NaN;
    var oos = !!(rc && rc.disabled);
    bar.classList.toggle("is-oos", oos);
    cart.hidden = !rc;
    cart.disabled = oos;
    if (rc) setText(cart, oos ? rc.textContent.trim() || "Out of Stock" : "Add to Cart");
    buy.hidden = !rb || !!rb.disabled;
    if (rb && rb.tagName === "A") setText(buy, rb.textContent.trim());

    var title = root.querySelector("#pqvTitle");
    var price = root.querySelector("#pqvPrice");
    setText(el(".sob-name"), title ? title.textContent.trim() : "");
    // Sale products: the old price is crossed out, and only the current price is bold (no "-10%" tag in this small bar).
    var was = price && price.querySelector(".ma-price-was");
    var now = price && (price.querySelector(".ma-price-now") || price);
    setText(el(".sob-was"), was ? was.textContent.trim() : "");
    setText(el(".sob-now"), now ? now.textContent.trim() : "");
    var pick = isNaN(idx) ? { text: "", missing: false } : getStickyPickText(root, idx, products[idx]);
    setText(el(".sob-pick"), pick.text);
    el(".sob-pick").classList.toggle("is-missing", pick.missing);

    var photo = root.querySelector("#pqvMainImg");
    var src = photo ? photo.currentSrc || photo.src : "";
    var img = el(".sob-img");
    if (src && img.src !== src) { img.src = src; img.hidden = false; }

    var chat = root.querySelector(".pqv-act-chat");
    ["name", "price", "img", "url", "stock", "cat"].forEach(function (k) {
      msg.setAttribute("data-chat-" + k, (chat && chat.getAttribute("data-chat-" + k)) || "");
    });
    if (rc) msg.setAttribute("data-chat-stock", oos ? "out" : "in");
  }
  // Scroll position is checked directly: an IntersectionObserver alone misses a fast flick that jumps past the buttons.
  function place() {
    var row = actionsRow.getBoundingClientRect();
    var fold = window.innerHeight - 64; // top edge of the bottom menu
    if (choicesBox().getBoundingClientRect().bottom < fold) choicesSeen = true;
    var past = actionsRow.isConnected && row.bottom < 110; // under the sticky header: full bar
    var before = actionsRow.isConnected && !past && row.bottom > fold; // not reached yet: slim bar
    var on = past || before;
    if (on === bar.classList.contains("is-visible") && before === bar.classList.contains("is-compact")) return;
    bar.classList.toggle("is-compact", before);
    if (on) sync();
    bar.classList.toggle("is-visible", on);
    document.body.classList.toggle("ma-sob-on", on);
  }
  var placeQueued = false, syncQueued = false;
  function onScroll() {
    if (placeQueued) return;
    placeQueued = true;
    requestAnimationFrame(function () { placeQueued = false; if (stickyOrderCleanup === cleanup) place(); });
  }
  function onChange() {
    if (syncQueued || !bar.classList.contains("is-visible")) return;
    syncQueued = true;
    requestAnimationFrame(function () { syncQueued = false; if (stickyOrderCleanup === cleanup) sync(); });
  }
  var watcher = typeof MutationObserver === "function" ? new MutationObserver(onChange) : null;
  if (watcher) {
    watcher.observe(root.querySelector(".pqv-panel") || root, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "disabled", "src"]
    });
  }
  function cleanup() {
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onScroll);
    root.removeEventListener("input", onChange);
    if (watcher) watcher.disconnect();
  }
  stickyOrderCleanup = cleanup;
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  root.addEventListener("input", onChange);
  sync();
  place();
}

function teardownStickyOrderBar() {
  if (stickyOrderCleanup) {
    stickyOrderCleanup();
    stickyOrderCleanup = null;
  }
  document.body.classList.remove("ma-sob-on");
  var bar = document.getElementById("stickyOrderBar");
  if (bar) bar.classList.remove("is-visible");
}
function closeProductQuickView(skipHistory) {
  if (!skipHistory && document.documentElement.hasAttribute('data-product-id')) {
    // DOM category attributes select a fixed route; they never become a URL.
    var categoryRoutes = {
      abaya: '/abaya', 'cover-up': '/cover-up',
      'premium-two-piece': '/premium-two-piece', 'tops-kurti': '/tops-kurti',
      embroidery: '/embroidery', karchupi: '/karchupi', kaftan: '/kaftan',
      hijab: '/hijab', panjabi: '/panjabi'
    };
    var categoryKey = getShopCategoryKey();
    window.location.href = Object.prototype.hasOwnProperty.call(categoryRoutes, categoryKey)
      ? categoryRoutes[categoryKey] : '/category';
    return;
  }
  teardownStickyOrderBar();
  var root = shopCartCtx.root;
  if (root && shopCartCtx.gridHtml) {
    root.innerHTML = shopCartCtx.gridHtml;
    root.className = shopCartCtx.gridClassName || "";
    shopCartCtx.gridHtml = null;
    shopCartCtx.gridClassName = "";
    document.body.classList.remove("pqv-open", "shop-product-open");
    if (!skipHistory && history.state && history.state.maProduct != null) {
      try {
        history.replaceState({}, "", window.location.pathname + window.location.search);
      } catch (e) {}
    }
    window.scrollTo(0, 0);
    refreshShopCardsAfterCartChange();
    return;
  }
  document.body.classList.remove("pqv-open", "shop-product-open");
}
/*
 * আসল "এই মুহূর্তে কতজন দেখছে" কাউন্টার — কোনো বানানো সংখ্যা না, Cloudflare Worker + D1-এ
 * প্রতি সেশনের heartbeat রেকর্ড হয়ে আসল active viewer গোনা হয়। শুধু আসল প্রোডাক্ট পেজে চলে
 * (data-product-id থাকলে), ক্যাটাগরি গ্রিডের quick-view পপআপে না।
 */
var liveViewTimer = null;
var liveViewSessionId = null;
// One id per browser (localStorage, shared by all its tabs), so the same person with the product open in
// two tabs is counted once in "X জন এখন দেখছেন". Falls back to a per-tab id if localStorage is blocked.
function getLiveViewSessionId() {
  if (liveViewSessionId) return liveViewSessionId;
  var store = null;
  try { store = window.localStorage; store.getItem("ma_vid"); } catch (e) { store = null; }
  if (!store) { try { store = window.sessionStorage; store.getItem("ma_vid"); } catch (e) { store = null; } }
  try { liveViewSessionId = store && store.getItem("ma_vid"); } catch (e) {}
  if (!liveViewSessionId || !/^[A-Za-z0-9_.-]{1,80}$/.test(liveViewSessionId)) {
    liveViewSessionId = "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    try { if (store) store.setItem("ma_vid", liveViewSessionId); } catch (e) {}
  }
  return liveViewSessionId;
}
function pingLiveView(productId) {
  fetch("/_ma/view", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productId: productId, sessionId: getLiveViewSessionId() })
  })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      var badge = document.getElementById("pqvLiveViewing");
      if (!badge) return;
      var n = data && data.ok ? parseInt(data.viewing, 10) || 0 : 0;
      var box = document.getElementById("pqvBrowsing");
      var boxText = box && box.querySelector(".pqv-browsing-text");
      // Real count from /_ma/view; shown only when 2+ people have the page open.
      if (n >= 2) {
        badge.hidden = false;
        badge.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12Z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>' +
          "<span>" + n + " জন এখন দেখছেন</span>";
        if (box && boxText) { box.hidden = false; boxText.textContent = n + " browsing"; }
      } else {
        badge.hidden = true;
        if (box) box.hidden = true;
      }
    })
    .catch(function () {});
}
function stopLiveViewHeartbeat() {
  if (liveViewTimer) {
    clearInterval(liveViewTimer);
    liveViewTimer = null;
  }
}
function startLiveViewHeartbeat(productId) {
  stopLiveViewHeartbeat();
  if (!productId) return;
  pingLiveView(productId);
  liveViewTimer = setInterval(function () { pingLiveView(productId); }, 25000);
}
function openProductQuickView(idx) {
  var products = shopCartCtx.products;
  if (!products || !products[idx]) return;
  var p = products[idx];
  var productId = document.documentElement.getAttribute('data-product-id');
  if (window.location.protocol !== 'file:' && String(productId || '') !== String(p.id)) {
    window.location.href = '/product/' + encodeURIComponent(p.id);
    return;
  }
  var root = shopCartCtx.root || document.getElementById("list");
  if (!root) return;
  var waLink = (window.SITE_MEDIA && window.SITE_MEDIA.whatsappOrderLink) || "https://wa.me/8801551642683";
  var categoryKey = getShopCategoryKey();
  if (!shopCartCtx.gridHtml && root.querySelector("#productGrid")) {
    shopCartCtx.gridHtml = root.innerHTML;
    shopCartCtx.gridClassName = root.className || "";
  }
  var cardQty = getShopCardQty(root, idx);
  var html = buildQuickViewPanelHtml(p, idx, waLink, categoryKey, products);
  root.className = (shopCartCtx.gridClassName || "") + " shop-product-detail";
  root.setAttribute("data-category-key", categoryKey);
  root.innerHTML = html;
  ensureReviewsWidgetLoaded();
  callMAReviewsMount(root, p);
  bindPqvInteractions(p, idx, categoryKey, root);
  try { applyPqvWooExtras(p, root, products); } catch (wooErr) {}
  bindPqvHomeRelated(root);
  initStickyOrderBar(root);
  var pqvQtyInput = root.querySelector("#pqvQty");
  if (pqvQtyInput) setPqvQtyInput(pqvQtyInput, cardQty);
  var legacy = document.getElementById("productQuickView");
  if (legacy) {
    legacy.hidden = true;
    legacy.setAttribute("aria-hidden", "true");
  }
  document.body.classList.remove("pqv-open");
  document.body.classList.add("shop-product-open");
  window.scrollTo(0, 0);
  if (!productId && history.pushState) {
    history.pushState({ maProduct: idx }, "", "#p=" + encodeURIComponent(p.id || String(idx)));
  }
  fireShopViewContent(p, categoryKey);
  updatePqvGalleryNav(root);
  if (productId) {
    applyPqvColorFromUrl(root);
    startLiveViewHeartbeat(p.id);
  } else {
    stopLiveViewHeartbeat();
  }
}
function buildPqvWholesaleSectionHtml(sizes, idx, isAbaya) {
  var sizeLabel = isAbaya ? "Length" : "Size";
  var rows = sizes
    .map(function (sizeVal) {
      var safeSize = escapeHtml(String(sizeVal));
      return (
        '<div class="pqv-wh-row">' +
        '<span class="pqv-wh-size-label">' +
        escapeHtml(sizeLabel) +
        " " +
        escapeHtml(formatSizeLabel(sizeVal)) +
        "</span>" +
        '<div class="ma-qty-stepper pqv-wh-qty" role="group" aria-label="Quantity for size ' +
        safeSize +
        '">' +
        '<button type="button" class="ma-qty-stepper__btn pqv-wh-qty-btn" data-pqv-wh-qty="minus" data-wh-size="' +
        safeSize +
        '" aria-label="Decrease">−</button>' +
        '<input type="text" class="ma-qty-stepper__input pqv-wh-qty-input" data-wh-size="' +
        safeSize +
        '" value="0" inputmode="numeric" pattern="[0-9]*" lang="en" autocomplete="off" aria-label="Quantity">' +
        '<button type="button" class="ma-qty-stepper__btn pqv-wh-qty-btn" data-pqv-wh-qty="plus" data-wh-size="' +
        safeSize +
        '" aria-label="Increase">+</button>' +
        "</div></div>"
      );
    })
    .join("");
  return (
    '<div class="pqv-wholesale" id="pqvWholesale">' +
    '<button type="button" class="pqv-wholesale-toggle" data-pqv-wh-toggle="1" aria-expanded="false">' +
    '<span class="pqv-wholesale-toggle__title">Wholesale order</span>' +
    '<span class="pqv-wholesale-toggle__hint">Multiple sizes · same color</span>' +
    '<span class="pqv-wholesale-toggle__chev" aria-hidden="true">▼</span>' +
    "</button>" +
    '<div class="pqv-wholesale-panel" hidden>' +
    '<p class="pqv-wholesale-hint">Enter quantity for each size. Leave 0 to skip. Example: Length 50 × 5, Length 52 × 10.</p>' +
    '<div class="pqv-wholesale-grid">' +
    rows +
    "</div>" +
    '<p class="pqv-wholesale-total">Total pieces: <strong id="pqvWhTotal">0</strong></p>' +
    '<button type="button" class="pqv-act pqv-act-cart pqv-wholesale-add" data-product-idx="' +
    idx +
    '" data-action="add-bulk" disabled>Add all sizes to cart</button>' +
    "</div></div>"
  );
}
function updatePqvWholesaleTotal(modal) {
  if (!modal) return;
  var totalEl = modal.querySelector("#pqvWhTotal");
  var addBtn = modal.querySelector("[data-action='add-bulk']");
  if (!totalEl || !addBtn) return;
  var total = 0;
  modal.querySelectorAll(".pqv-wh-qty-input[data-wh-size]").forEach(function (input) {
    total += parseWholesaleQtyValue(input.value);
  });
  totalEl.textContent = String(total);
  addBtn.disabled = total <= 0;
  addBtn.textContent = total > 0 ? "Add " + total + " pcs to cart" : "Add all sizes to cart";
}
function resetPqvWholesaleInputs(modal) {
  if (!modal) return;
  modal.querySelectorAll(".pqv-wh-qty-input[data-wh-size]").forEach(function (input) {
    input.value = "0";
  });
  updatePqvWholesaleTotal(modal);
}
function bindPqvWholesale(modal) {
  var block = modal.querySelector("#pqvWholesale");
  if (!block || block.getAttribute("data-wh-bound") === "1") return;
  block.setAttribute("data-wh-bound", "1");
  var toggle = block.querySelector("[data-pqv-wh-toggle]");
  var panel = block.querySelector(".pqv-wholesale-panel");
  if (toggle && panel) {
    toggle.addEventListener("click", function () {
      var open = panel.hidden;
      panel.hidden = !open;
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.classList.toggle("is-open", open);
      if (open) updatePqvWholesaleTotal(modal);
    });
  }
  block.addEventListener("click", function (ev) {
    var btn = ev.target.closest("[data-pqv-wh-qty]");
    if (!btn || !block.contains(btn)) return;
    var sizeKey = btn.getAttribute("data-wh-size") || "";
    var input = modal.querySelector('.pqv-wh-qty-input[data-wh-size="' + sizeKey + '"]');
    if (!input) return;
    var cur = parseWholesaleQtyValue(input.value);
    var next = btn.getAttribute("data-pqv-wh-qty") === "plus" ? cur + 1 : Math.max(0, cur - 1);
    input.value = String(next);
    updatePqvWholesaleTotal(modal);
  });
  block.querySelectorAll(".pqv-wh-qty-input[data-wh-size]").forEach(function (input) {
    input.addEventListener("input", function () {
      input.value = String(parseWholesaleQtyValue(input.value));
      updatePqvWholesaleTotal(modal);
    });
    input.addEventListener("blur", function () {
      input.value = String(parseWholesaleQtyValue(input.value));
      updatePqvWholesaleTotal(modal);
    });
  });
  updatePqvWholesaleTotal(modal);
}
function buildTwoPiecePqvSizeHtml(p, idx, twoPieceCfg, chartBtn, customSizeBtn) {
  var bodyHtml =
    '<div class="pqv-field pqv-field-body"><span class="pqv-field-label">Body Size</span><div class="pqv-opt-group">' +
    (Array.isArray(twoPieceCfg.bodySizes) && twoPieceCfg.bodySizes.length
      ? buildPqvOptionPills(twoPieceCfg.bodySizes, idx, "pqv-body-opt", "data-body-value")
      : '<button type="button" class="pqv-opt-btn is-active" aria-pressed="true" disabled>' +
        escapeHtml(twoPieceCfg.bodySizeLabel) +
        "</button>") +
    "</div></div>";
  var dressLengths = p && Array.isArray(p.dressLengths) ? p.dressLengths : [];
  var palazzoLengths = p && Array.isArray(p.palazzoLengths) ? p.palazzoLengths : [];
  var extraHtml = "";
  if (dressLengths.length) {
    extraHtml +=
      '<div class="pqv-field pqv-field-size"><div class="pqv-field-head"><span class="pqv-field-label">Dress Length</span>' +
      (palazzoLengths.length ? "" : chartBtn) +
      '</div><div class="pqv-opt-group pqv-opt-group-wrap">' +
      buildPqvOptionPills(dressLengths, idx, "pqv-length-opt", "data-length-value") +
      (palazzoLengths.length ? "" : customSizeBtn) +
      "</div></div>";
  }
  if (palazzoLengths.length) {
    extraHtml +=
      '<div class="pqv-field pqv-field-size"><div class="pqv-field-head"><span class="pqv-field-label">Palazzo Length</span>' +
      chartBtn +
      '</div><div class="pqv-opt-group pqv-opt-group-wrap">' +
      buildPqvOptionPills(palazzoLengths, idx, "pqv-palazzo-opt", "data-palazzo-value") +
      customSizeBtn +
      "</div></div>";
  }
  if (!dressLengths.length && !palazzoLengths.length) {
    extraHtml =
      Array.isArray(p.sizeSpecs) && p.sizeSpecs.length
        ? p.sizeSpecs
            .map(function (spec, specI) {
              var isLast = specI === p.sizeSpecs.length - 1;
              return (
                '<div class="pqv-field pqv-field-size"><div class="pqv-field-head"><span class="pqv-field-label">' +
                escapeHtml(spec.label) +
                "</span>" +
                (isLast ? chartBtn : "") +
                '</div><div class="pqv-opt-group pqv-opt-group-wrap">' +
                '<button type="button" class="pqv-opt-btn is-active" aria-pressed="true" disabled>' +
                escapeHtml(spec.value) +
                "</button>" +
                (isLast ? customSizeBtn : "") +
                "</div></div>"
              );
            })
            .join("")
        : '<div class="pqv-field pqv-field-size"><div class="pqv-field-head"><span class="pqv-field-label">Length Size</span>' +
          chartBtn +
          '</div><div class="pqv-opt-group pqv-opt-group-wrap">' +
          '<button type="button" class="pqv-opt-btn is-active" aria-pressed="true" disabled>' +
          escapeHtml(twoPieceCfg.lengthSizeLabel) +
          "</button>" +
          customSizeBtn +
          "</div></div>";
  }
  return bodyHtml + extraHtml;
}
/* ----------------------------------------------------------------------
   SECTION 7: কুইক-ভিউ প্যানেলের সম্পূর্ণ HTML
   প্রোডাক্ট পপআপের পুরো কাঠামো (ছবি, দাম, সাইজ, বাটন) এখানে জোড়া লাগানো
   হয়ে একটা বড় HTML স্ট্রিং তৈরি হয়।
   ---------------------------------------------------------------------- */
function ensureReviewsWidgetLoaded() {
  if (window.MAReviews || document.getElementById("ma-reviews-widget-script")) return;
  var s = document.createElement("script");
  s.id = "ma-reviews-widget-script";
  s.src = "/reviews-widget.js?v=ec6db8f138a02527";
  document.head.appendChild(s);
}
function callMAReviewsMount(root, p, tries) {
  tries = tries || 0;
  if (window.MAReviews) {
    try { window.MAReviews.mount(root, p); } catch (mErr) {}
    return;
  }
  if (tries > 20) return;
  setTimeout(function () { callMAReviewsMount(root, p, tries + 1); }, 150);
}
/* Muslim Abaya product page helpers (breadcrumb, category badge, image counter, colour swatches). */
var PQV_BOLT_ICON = '<svg class="pqv-bolt" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" fill="currentColor"/></svg>';
function pqvSection(categoryKey) {
  var secs = window.CATALOG_SECTIONS || [];
  for (var i = 0; i < secs.length; i++) if (secs[i] && secs[i].key === categoryKey) return secs[i];
  return null;
}
function pqvCategoryName(categoryKey) {
  var sec = pqvSection(categoryKey);
  return (sec && sec.menu) || String(categoryKey || "").replace(/[-_]+/g, " ");
}
function pqvBreadcrumbHtml(p, categoryKey) {
  var sec = pqvSection(categoryKey);
  var catName = pqvCategoryName(categoryKey);
  return '<nav class="pqv-crumbs" aria-label="Breadcrumb"><a href="' + escapeHtml(shopHref("/")) + '">Home</a>' +
    (catName ? '<span class="pqv-crumb-sep" aria-hidden="true">›</span><a href="' + escapeHtml(shopHref((sec && sec.path) || "/" + categoryKey)) + '">' + escapeHtml(catName) + "</a>" : "") +
    '<span class="pqv-crumb-sep" aria-hidden="true">›</span><span class="pqv-crumb-here" aria-current="page">' + escapeHtml(p.name || "") + "</span></nav>";
}
function pqvCounterText(i, total) {
  var pad = function (n) { return n < 10 ? "0" + n : String(n); };
  return pad(Math.min(total, i + 1) || 1) + " / " + pad(Math.max(1, total || 1));
}
var PQV_SWATCH_HEX = {
  black: "#141414", charcoal: "#36454f", grey: "#808080", gray: "#808080", silver: "#c0c0c0", white: "#f5f5f5",
  "off white": "#f3efe6", offwhite: "#f3efe6", cream: "#fffad7", beige: "#dec4a0", camel: "#c19a6b", brown: "#6e4828",
  chocolate: "#522d1e", coffee: "#78553c", maroon: "#6e0f23", "dubai cherry": "#6e0f23", cherry: "#7b1530", red: "#c81e28",
  rust: "#b7410e", orange: "#f08228", mustard: "#e1ad01", yellow: "#fadc3c", olive: "#555f28", green: "#288c3c",
  "bottle green": "#0f4d32", emerald: "#14785a", mint: "#aae1c8", teal: "#008080", "sky blue": "#87ceeb", blue: "#2864c8",
  "royal blue": "#283caa", navy: "#141e50", "navy blue": "#141e50", purple: "#6e328c", lavender: "#bea9e1", mauve: "#966e82",
  pink: "#f596b4", burgundy: "#800020", magenta: "#c2185b", wine: "#722f37", "dark maroon": "#4a0a17", "baby pink": "#f8c8d7", rose: "#be5a6e", peach: "#ffd2b4",
  turquoise: "#40c8c8", lime: "#aad23c", sage: "#96a587", "light green": "#96d28c", khaki: "#aa9b6e", coral: "#fa7d64", "hot pink": "#f03c96",
  "dusty pink": "#cd969b", "light blue": "#afc8e1", violet: "#8c50c8", indigo: "#3c2878", gold: "#c8a03c", plum: "#5a234b", "dark grey": "#4a4a4a", "light grey": "#c8c8c8"
};
function pqvSwatchHex(label) {
  var k = String(label || "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (PQV_SWATCH_HEX[k]) return PQV_SWATCH_HEX[k];
  var words = k.split(" ");
  for (var n = words.length - 1; n >= 0; n--) {
    var two = n > 0 ? words[n - 1] + " " + words[n] : "";
    if (two && PQV_SWATCH_HEX[two]) return PQV_SWATCH_HEX[two];
    if (PQV_SWATCH_HEX[words[n]]) return PQV_SWATCH_HEX[words[n]];
  }
  return "";
}
/* Round colour swatch background: the colour itself; a multi-colour wheel for "Multicolor" /
   "12 Colors"; otherwise the colour's own photo. "" = no swatch (plain text button). */
function pqvSwatchPhoto(image) {
  var img = String(image || "").trim();
  if (img && !/^(https?:)?\//.test(img)) img = "/" + img.replace(/^\.?\//, ""); // product pages live under /product/
  // Zoom into the middle of the garment so the swatch shows the fabric, not the room or the model's face.
  if (img && !/["'()\s]/.test(img)) return "url(" + img + ") center 55%/360% no-repeat";
  return "";
}
function pqvSwatchBg(label, image) {
  var text = String(label || "");
  var patterned = /print|floral|flower|patchwork|multi|\d+\s*colou?rs?|colou?rful|check|stripe|polka|dots?\b|tie.?dye|batik|block/i.test(text);
  // A print looks like its fabric, so its own photo is the swatch (a plain colour would mislead).
  if (patterned && pqvSwatchPhoto(image)) return pqvSwatchPhoto(image);
  var hex = pqvSwatchHex(label);
  if (hex && !patterned) return hex;
  if (patterned) return "conic-gradient(#c81e28,#f08228,#fadc3c,#288c3c,#2864c8,#6e328c,#c81e28)";
  return pqvSwatchPhoto(image);
}
function pqvFitStage(img) {
  var stage = img && img.closest && img.closest(".pqv-main");
  if (!stage || !img.naturalWidth || !img.naturalHeight) return;
  var r = Math.max(0.6, Math.min(1.25, img.naturalWidth / img.naturalHeight));
  stage.style.setProperty("--pqv-ratio", r.toFixed(4));
  stage.classList.add("pqv-main--fit");
}
// One page-wide listener (load events don't bubble, so listen while capturing): catches every new
// big photo, including after a thumbnail / colour change or when the page redraws the gallery.
document.addEventListener("load", function (e) {
  var t = e.target;
  if (t && t.tagName === "IMG" && t.closest && t.closest(".pqv-main")) pqvFitStage(t);
}, true);
function bindPqvMuslimAbayaExtras(modal) {
  if (!modal || modal.getAttribute("data-pqv-muslimabaya") === "1") return;
  modal.setAttribute("data-pqv-muslimabaya", "1");
  // "01 / 02" image counter follows the active thumbnail.
  var thumbsBox = modal.querySelector(".pqv-thumbs");
  var counter = modal.querySelector(".pqv-counter");
  function paintCounter() {
    if (!counter) return;
    // Broken photos get their thumbnail hidden; count only the ones people can see.
    var thumbs = Array.prototype.filter.call(modal.querySelectorAll(".pqv-thumb"), function (t) { return pqvThumbShown(t); });
    var i = 0;
    thumbs.forEach(function (t, j) { if (t.classList.contains("is-active")) i = j; });
    counter.textContent = pqvCounterText(i, thumbs.length);
    counter.hidden = thumbs.length < 2;
  }
  paintCounter();
  if (thumbsBox && window.MutationObserver) new MutationObserver(paintCounter).observe(thumbsBox, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style"] });
  // Big photo always fills its frame (no white bars at the sides), whatever size was uploaded:
  // the frame takes the photo's own shape, kept between 3:5 (tall) and 5:4 (wide); outside that
  // range the photo is trimmed a little at the edges instead of showing bars.
  modal.querySelectorAll(".pqv-main img").forEach(pqvFitStage);
  // Description boxes: opening one closes the others.
  modal.querySelectorAll(".pqv-acc-item").forEach(function (item) {
    item.addEventListener("toggle", function () {
      if (!item.open) return;
      modal.querySelectorAll(".pqv-acc-item").forEach(function (o) { if (o !== item && o.open) o.open = false; });
    });
  });
  // "Color: Maroon" shows the chosen colour by name.
  function paintColorName() {
    var name = modal.querySelector(".pqv-color-name");
    var on = modal.querySelector(".pqv-color-opt.is-active") || modal.querySelector(".pqv-color-opt");
    if (name && on) name.textContent = on.getAttribute("data-color-label") || on.textContent || "";
    // The chosen colour has no photo while others do: say so, the picture shows another colour.
    var group = modal.querySelector(".pqv-color-group");
    if (!group || !on) return;
    var missing = !on.getAttribute("data-color-image") && !!group.querySelector('.pqv-color-opt[data-color-image]:not([data-color-image=""])');
    var warn = group.parentNode.querySelector(".pqv-color-nophoto");
    if (missing && !warn) {
      warn = document.createElement("p");
      warn.className = "pqv-color-nophoto";
      warn.setAttribute("role", "status");
      warn.setAttribute("lang", "bn");
      group.insertAdjacentElement("afterend", warn);
    }
    if (!warn) return;
    warn.hidden = !missing;
    if (missing) warn.textContent = "এই কালারের ছবি এখনো দেওয়া হয়নি। ছবিতে অন্য কালার দেখছেন।";
  }
  paintColorName();
  var colorGroup = modal.querySelector(".pqv-color-group");
  if (colorGroup && window.MutationObserver) new MutationObserver(paintColorName).observe(colorGroup, { subtree: true, attributes: true, attributeFilter: ["class"] });
  // "Your impression · Tap to rate": picking a star opens the review form with that rating chosen.
  var stars = modal.querySelectorAll("[data-pqv-rate]");
  function lightStars(n) { stars.forEach(function (b) { b.classList.toggle("is-lit", Number(b.getAttribute("data-pqv-rate")) <= n); }); }
  stars.forEach(function (b) {
    var n = Number(b.getAttribute("data-pqv-rate")) || 0;
    b.addEventListener("mouseenter", function () { lightStars(n); });
    b.addEventListener("mouseleave", function () { lightStars(Number(modal.getAttribute("data-pqv-rated")) || 0); });
    b.addEventListener("click", function () {
      modal.setAttribute("data-pqv-rated", String(n));
      lightStars(n);
      var scope = modal.closest(".pqv-muslim-abaya") || modal;
      var reviews = scope.querySelector(".pqv-reviews") || document.querySelector(".pqv-reviews");
      if (!reviews) return;
      var form = reviews.querySelector("form");
      var toggle = reviews.querySelector("[data-ma-review-toggle]");
      if (form && toggle && (form.hidden || getComputedStyle(form).display === "none")) toggle.click();
      var pick = reviews.querySelector('.pqv-rate-star[data-rate="' + n + '"]');
      if (pick) pick.click();
      (form || reviews).scrollIntoView({ behavior: categoryScrollBehavior(), block: "center" });
    });
  });
}
/* Description boxes: one open at a time. Texts come from the site's own
   Refund & Return Policy page and Store settings delivery charges, not from any other shop. */
function pqvAccItem(title, bodyHtml, open) {
  return '<details class="pqv-acc-item" name="pqv-acc"' + (open ? " open" : "") + '><summary><span>' + escapeHtml(title) +
    '</span><span class="pqv-acc-icon" aria-hidden="true"></span></summary><div class="pqv-acc-body">' + bodyHtml + "</div></details>";
}
function pqvReturnPolicyHtml() {
  return '<ul class="pqv-acc-list">' +
    "<li>Please tell us about any problem within <strong>24 hours</strong> of receiving your parcel.</li>" +
    "<li>Returned items must be unworn and unwashed, with the original packaging, tags and invoice.</li>" +
    "<li>Exchange is available for size issues, design issues, or if a defective or wrong item was delivered.</li>" +
    "<li>If the mistake is ours (defective or wrong item), Muslim Abaya pays the delivery charge. For a size change you request, you pay the delivery charge.</li>" +
    "<li>Approved refunds are sent to your mobile banking or digital wallet within 7 working days.</li>" +
    '</ul><p class="pqv-acc-more"><a href="' + escapeHtml(shopHref("/refund")) + '">Full Refund &amp; Return Policy</a></p>';
}
function pqvDeliveryHtml() {
  var d = window.maDelivery && typeof window.maDelivery.settings === "function" ? window.maDelivery.settings() : { dhaka: 80, outside: 150, freeQty: 3 };
  return '<ul class="pqv-spec-table pqv-delivery-table">' +
    "<li><span>Inside Dhaka</span><strong>৳" + escapeHtml(String(d.dhaka)) + "</strong></li>" +
    "<li><span>Outside Dhaka</span><strong>৳" + escapeHtml(String(d.outside)) + "</strong></li>" +
    (d.freeQty > 0 ? "<li><span>Free delivery</span><strong>" + escapeHtml(String(d.freeQty)) + " or more pieces</strong></li>" : "") +
    "<li><span>Payment</span><strong>Cash on Delivery</strong></li>" +
    "</ul><p class=\"pqv-acc-more\">Home delivery all over Bangladesh.</p>";
}
function buildQuickViewPanelHtml(p, idx, waLink, categoryKey, allProducts) {
  var defaultType = getDefaultProductType(p, categoryKey);
  var productPrice = listingCardPrice(p);
  var imgFallback = getCategoryFallbackImage(categoryKey || "");
  var gallery = collectGalleryImages(p, allProducts || []);
  var imgSrc = escapeHtml(gallery[0] || resolveCardImageSrc(p));
  var priceText = formatBdtPrice(productPrice);
  var fabricText = escapeHtml(displayFabricLabel(p.fabric, "Premium Georgette"));
  var isAbaya = typeof isAbayaProduct === "function" && isAbayaProduct(p, categoryKey);
  var isTwoPiece = typeof isTwoPieceProduct === "function" && isTwoPieceProduct(p, categoryKey);
  var abayaCfg = isAbaya && typeof getAbayaSizeConfig === "function" ? getAbayaSizeConfig(p) : null;
  var twoPieceCfg = isTwoPiece && typeof getTwoPieceSizeConfig === "function" ? getTwoPieceSizeConfig(p) : null;
  var sizes =
    isAbaya && abayaCfg
      ? abayaCfg.lengthSizes.slice()
      : isTwoPiece && twoPieceCfg
        ? twoPieceCfg.lengthSizes.slice()
      : Array.isArray(p.sizes) && p.sizes.length
        ? p.sizes
        : ["Free Size"];
  var types = getProductTypes(p, categoryKey);
  var lengthVal = p.detailNote ? String(p.detailNote).replace(/^Length:\s*/i, "").trim() : "";
  var colorLabel = p.colorLabel ? escapeHtml(p.colorLabel) : p.color ? escapeHtml(p.color) : "";
  var chartData = getSizeChartData(categoryKey);
  var chartBtn = chartData
    ? '<button type="button" class="pqv-size-chart-link" data-pqv-size-chart="1" data-chart-category="' +
      escapeHtml(categoryKey || "") +
      '"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M3 17 17 3l4 4L7 21H3v-4Z M13 7l2 2 M10 10l2 2 M7 13l2 2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg><span>Size Guide</span></button>'
    : "";
  var customSizeBtn =
    chartData && Array.isArray(chartData.customSize) && chartData.customSize.length
      ? '<button type="button" class="pqv-opt-btn pqv-custom-size-btn" data-pqv-custom-size="1" ' +
        'data-product-id="' + escapeHtml(p.id || "") + '" data-product-name="' + escapeHtml(p.name || "") + '" ' +
        'data-product-price="' + productPrice + '" data-product-image="' + escapeHtml(imgSrc || "") + '" ' +
        'data-category="' + escapeHtml(categoryKey || "") + '">Custom <span aria-hidden="true">✎</span></button>'
      : "";
  var typeField =
    types.length > 1
      ? '<div class="pqv-field"><span class="pqv-field-label">Type</span><div class="pqv-opt-group pqv-type-group">' +
        buildPqvTypePills(types, idx, p, categoryKey) +
        "</div></div>"
      : "";
  var colorVariants = getProductColorVariants(p);
  var colorField = "";
  if (colorVariants.length > 1) {
    colorField =
      '<div class="pqv-field pqv-field-color"><span class="pqv-field-label">Color: <b class="pqv-color-name"></b></span><div class="pqv-opt-group pqv-opt-group-wrap pqv-color-group">' +
      colorVariants
        .map(function (row, i) {
          return (
            '<button type="button" class="pqv-opt-btn pqv-color-opt' +
            (pqvSwatchBg(row.colorLabel || row.color, row.image) ? " pqv-swatch" : "") +
            (i === 0 ? " is-active" : "") +
            '"' + (pqvSwatchBg(row.colorLabel || row.color, row.image) ? ' style="--sw:' + escapeHtml(pqvSwatchBg(row.colorLabel || row.color, row.image)) + '" title="' + escapeHtml(row.colorLabel || row.color) + '"' : "") + ' data-product-idx="' +
            idx +
            '" data-color-value="' +
            escapeHtml(row.color) +
            '" data-color-label="' +
            escapeHtml(row.colorLabel) +
            '" data-color-image="' +
            escapeHtml(row.image || "") +
            '" aria-pressed="' +
            (i === 0 ? "true" : "false") +
            '">' +
            escapeHtml(row.colorLabel) +
            "</button>"
          );
        })
        .join("") +
      "</div></div>";
  } else if (colorLabel && colorLabelDiffersFromName(p, colorLabel)) {
    colorField =
      '<div class="pqv-field pqv-field-color"><span class="pqv-field-label">Color: <b class="pqv-color-name">' + colorLabel + '</b></span><div class="pqv-opt-group">' +
      '<button type="button" class="pqv-opt-btn is-active' + (pqvSwatchBg(p.colorLabel || p.color, p.image) ? ' pqv-swatch" style="--sw:' + escapeHtml(pqvSwatchBg(p.colorLabel || p.color, p.image)) + '" title="' + colorLabel : "") + '" aria-pressed="true">' +
      colorLabel +
      "</button></div></div>";
  }
  var shortNoteRaw = String(getProductShortNote(p, categoryKey) || "").trim();
  var stock = productStockStatus(p);
  var safeHtmlFn = window.maCatalog && window.maCatalog.safeHtml;
  // Product Manager "Product description" (Visual editor): cleaned HTML; older products: plain text.
  var descHtml = (p.descriptionHtml && safeHtmlFn ? '<div class="pd-desc-html">' + safeHtmlFn(p.descriptionHtml) + '</div>'
    : p.detailNote ? '<p>' + escapeHtml(p.detailNote) + '</p>' : '') + getProductDescriptionHtml(p, categoryKey);
  var relatedHtml = buildPqvRelatedHtml(p, idx, allProducts, categoryKey);
  var specRows =
    "<ul class='pqv-spec-table'>" +
    "<li><span>Fabric</span><strong>" +
    fabricText +
    "</strong></li>" +
    (colorVariants.length
      ? "<li><span>Color</span><strong id='pqvSpecColor'>" +
        escapeHtml(colorVariants[0].colorLabel || "") +
        "</strong></li>"
      : colorLabel
        ? "<li><span>Color</span><strong id='pqvSpecColor'>" + colorLabel + "</strong></li>"
        : "") +
    (Array.isArray(p.sizeSpecs) && p.sizeSpecs.length
      ? p.sizeSpecs
          .map(function (spec) {
            return (
              "<li><span>" +
              escapeHtml(spec.label) +
              "</span><strong>" +
              escapeHtml(spec.value) +
              "</strong></li>"
            );
          })
          .join("")
      : lengthVal
        ? "<li><span>Length</span><strong>" + escapeHtml(lengthVal) + "</strong></li>"
        : "") +
    (types.length
      ? "<li><span>Type</span><strong id='pqvSpecType'>" +
        escapeHtml(defaultType) +
        " · " +
        escapeHtml(priceText) +
        "</strong></li>"
      : "") +
    (p.weight ? "<li><span>Weight</span><strong>" + escapeHtml(p.weight) + " kg</strong></li>" : "") +
    ([p.dimLength, p.dimWidth, p.dimHeight].filter(Boolean).length
      ? "<li><span>Dimensions</span><strong>" + escapeHtml([p.dimLength, p.dimWidth, p.dimHeight].filter(Boolean).join(" × ")) + " cm</strong></li>" : "") +
    "<li><span>SKU</span><strong>" +
    escapeHtml(p.sku || p.id || "—") +
    "</strong></li>" +
    (p.gtin ? "<li><span>GTIN</span><strong>" + escapeHtml(p.gtin) + "</strong></li>" : "") +
    (Array.isArray(p.tags) && p.tags.length
      ? "<li class='pqv-spec-tags'><span>Tags</span><strong>" +
        p.tags.map(function (t) {
          return "<a href='" + escapeHtml(shopHref("/category") + "?tag=" + encodeURIComponent(t)) + "'>" + escapeHtml(t) + "</a>";
        }).join(", ") +
        "</strong></li>"
      : "") +
    "</ul>";
  // Size choices sit in one even row of cards (Body | Length… | own measurements, up to 3 per row);
  // Size Chart and Custom Size get their own line under them instead of squeezing into the last card.
  var sizeTools = chartBtn || customSizeBtn ? '<div class="pqv-size-tools">' + customSizeBtn + chartBtn + "</div>" : "";
  var gridChart = chartBtn, gridCustom = customSizeBtn;
  chartBtn = ""; customSizeBtn = "";
  var sizeField =
    isAbaya && abayaCfg
      ? '<div class="pqv-field pqv-field-body"><span class="pqv-field-label">Body Size</span><div class="pqv-opt-group">' +
        (Array.isArray(abayaCfg.bodySizes) && abayaCfg.bodySizes.length
          ? buildPqvOptionPills(abayaCfg.bodySizes, idx, "pqv-body-opt", "data-body-value")
          : '<button type="button" class="pqv-opt-btn is-active" aria-pressed="true" disabled>' +
            escapeHtml(abayaCfg.bodySizeLabel) +
            "</button>") +
        "</div></div>" +
        '<div class="pqv-field pqv-field-size"><div class="pqv-field-head"><span class="pqv-field-label">Length Size</span>' +
        chartBtn +
        '</div><div class="pqv-opt-group pqv-opt-group-wrap">' +
        buildPqvOptionPills(sizes, idx, "pqv-length-opt", "data-length-value", formatSizeLabel) +
        customSizeBtn +
        "</div></div>"
      : isTwoPiece && twoPieceCfg
        ? buildTwoPiecePqvSizeHtml(p, idx, twoPieceCfg, chartBtn, customSizeBtn)
      : '<div class="pqv-field pqv-field-size"><div class="pqv-field-head"><span class="pqv-field-label">Size</span>' +
        chartBtn +
        '</div><div class="pqv-opt-group pqv-opt-group-wrap">' +
        buildPqvOptionPills(sizes, idx, "pqv-size-opt", "data-size-value", formatSizeLabel) +
        customSizeBtn +
        "</div></div>";
  sizeField += buildPqvMeasuresHtml(p, idx);
  var sizeCount = (sizeField.match(/class="pqv-field pqv-field-(?:body|size)/g) || []).length;
  sizeField = '<div class="pqv-size-grid" data-cols="' + Math.max(1, Math.min(3, sizeCount)) + '">' + sizeField + "</div>" + sizeTools;
  chartBtn = gridChart; customSizeBtn = gridCustom;
  var sizeTpl = shopSizeTemplate(p, categoryKey);
  if (sizeTpl) {
    sizeField = window.maSizeStore.html(sizeTpl, {
      fieldClass: "pqv-field pqv-field-size", headClass: "pqv-field-head", labelClass: "pqv-field-label",
      rowClass: "pqv-opt-group pqv-opt-group-wrap", btnClass: "pqv-opt-btn", idx: idx, headExtra: chartBtn
    }) + (customSizeBtn ? '<div class="pqv-field"><div class="pqv-opt-group">' + customSizeBtn + "</div></div>" : "");
  }
  var isPanjabi =
    typeof isPanjabiProduct === "function" &&
    isPanjabiProduct(p, categoryKey);
  // Bulk ordering by size works on the old size list only.
  var showWholesale = !sizeTpl &&
    ((isAbaya && sizes.length > 1) ||
     (!isTwoPiece && !isPanjabi && sizes.length > 1));
  // Product page: no wholesale block (owner's choice, Nov 2026).
  var wholesaleHtml = "";
  return (
    '<div class="pqv-muslim-abaya' + (stock.inStock ? "" : " pqv-is-oos") + '">' +
    '<div class="pqv-top">' +
    '<div class="pqv-gallery">' +
    '<div class="pqv-thumbs">' +
    buildPqvThumbsHtml(gallery, p.name, p) +
    "</div>" +
    '<div class="pqv-main-wrap">' +
    '<div class="pqv-main pqv-zoom-stage">' +
    '<button type="button" class="pqv-nav pqv-nav-prev" data-pqv-nav="prev" aria-label="Previous image" hidden>' +
    '<span aria-hidden="true">&#10094;</span></button>' +
    // Shown only when the product is out of stock (CSS: .pqv-is-oos).
    '<span class="pqv-soldout-ribbon" aria-hidden="true">STOCK OUT</span>' +
    '<img id="pqvMainImg" class="pqv-zoom-img" src="' +
    imgSrc +
    '"' + (pqvPhoneSrcset(imgSrc) ? ' srcset="' + escapeHtml(pqvPhoneSrcset(imgSrc)) + '" sizes="' + PQV_MAIN_SIZES + '"' : "") +
    ' alt="' +
    escapeHtml(typeof window.productImageAlt === "function" ? window.productImageAlt(p, imgSrc, 0) : p.name) +
    '" width="1080" height="1350" fetchpriority="high" decoding="async" onerror="if(this.hasAttribute(\'srcset\')&&!this.hasAttribute(\'data-tried-orig\')){this.setAttribute(\'data-tried-orig\',\'1\');this.removeAttribute(\'srcset\');this.removeAttribute(\'sizes\');return}this.onerror=null;this.src=\'' +
    imgFallback.replace(/'/g, "\\'") +
    '\'">' +
    '<button type="button" class="pqv-nav pqv-nav-next" data-pqv-nav="next" aria-label="Next image" hidden>' +
    '<span aria-hidden="true">&#10095;</span></button>' +
    '<span class="pqv-counter" aria-hidden="true">' + pqvCounterText(0, gallery.length) + "</span>" +
    "</div></div></div>" +
    '<div class="pqv-panel-col">' +
    '<div class="pqv-panel">' +
    pqvBreadcrumbHtml(p, categoryKey) +
    '<div class="pqv-badges">' +
    '<span class="pqv-badge-dark">' + escapeHtml(pqvCategoryName(categoryKey) || "Muslim Abaya") + "</span>" +
    // Real live count only (shown when 2+ people have this page open); never a made-up number.
    '<span class="pqv-live-viewing" id="pqvLiveViewing" hidden></span>' +
    "</div>" +
    '<h1 id="pqvTitle" class="pqv-title" lang="en">' +
    escapeHtml(p.name) +
    "</h1>" +
    '<div class="pqv-price-row">' +
    (shortNoteRaw
      ? (p.shortDescription && safeHtmlFn ? '<div class="pqv-note pqv-short-desc">' + safeHtmlFn(p.shortDescription) + "</div>" : '<p class="pqv-note">' + escapeHtml(shortNoteRaw) + "</p>")
      : '<span class="pqv-note-empty"></span>') +
    '<p class="pqv-price" id="pqvPrice" data-price="' +
    productPrice +
    '">' +
    optionPriceHtml(p, defaultType, productPrice) +
    "</p>" +
    "</div>" +
    '<div class="pqv-oos-banner" role="status">' +
    '<strong>Out of Stock · এই পণ্যটি এখন স্টকে নেই</strong>' +
    '<span>এই মুহূর্তে অর্ডার নেওয়া যাচ্ছে না। নতুন স্টক কবে আসবে জানতে <a href="' + waLink + "?text=" +
    encodeURIComponent(p.name + " \u0995\u09AC\u09C7 \u09B8\u09CD\u099F\u0995\u09C7 \u0986\u09B8\u09AC\u09C7?") +
    '" target="_blank" rel="noopener">আমাদের মেসেজ দিন</a>।</span>' +
    "</div>" +
    '<div class="pqv-options pqv-config' + (isAbaya ? ' pqv-options--abaya' : '') + '">' +
    '<div class="pqv-config-left">' +
    typeField +
    colorField +
    '<div class="pqv-qty-row">' +
    '<span class="pqv-field-label pqv-qty-label">Qty</span>' +
    '<div class="ma-qty-stepper pqv-qty" role="group" aria-label="Quantity">' +
    '<button type="button" class="ma-qty-stepper__btn pqv-qty-btn" data-pqv-qty="minus" aria-label="Decrease quantity">−</button>' +
    '<input type="text" id="pqvQty" class="ma-qty-stepper__input pqv-qty-input" value="1" inputmode="numeric" pattern="[0-9]*" lang="en" autocomplete="off" aria-label="Quantity">' +
    '<button type="button" class="ma-qty-stepper__btn pqv-qty-btn" data-pqv-qty="plus" aria-label="Increase quantity">+</button>' +
    "</div>" +
    // Only shows a message when something is not available ("In Stock" itself is not shown).
    '<span class="pqv-stock' +
    (stock.inStock ? "" : " is-oos") +
    '">' +
    escapeHtml(stock.label) +
    "</span>" +
    "</div>" +
    "</div>" +
    '<div class="pqv-config-right">' +
    sizeField +
    wholesaleHtml +
    "</div>" +
    "</div>" +
    '<div class="pqv-actions-row pqv-actions-row--two">' +
    '<button type="button" class="pqv-act pqv-act-cart" data-product-idx="' +
    idx +
    '" data-action="add"' +
    (stock.inStock ? "" : " disabled") +
    ">" +
    escapeHtml(stock.buttonLabel) +
    "</button>" +
    '<button type="button" class="pqv-act pqv-act-buy" data-product-idx="' +
    idx +
    '" data-action="buy-now"' +
    (stock.inStock ? "" : " disabled") +
    ">" +
    PQV_BOLT_ICON +
    "<span lang='bn' style='letter-spacing:0;font-size:15px'>অর্ডার করুন</span></button>" +
    "</div>" +
    // Ask about this product in the site's own live chat (support-chat.js): the product card and an automatic
    // price/stock answer are shown there, and the question box is pre-filled.
    '<button type="button" class="pqv-act-chat" data-ma-chat-product="1"' +
    ' data-chat-name="' + escapeHtml(String(p.name || "")) + '"' +
    ' data-chat-price="' + escapeHtml(String(p.price || "")) + '"' +
    ' data-chat-img="' + escapeHtml(String(p.image || "")) + '"' +
    ' data-chat-url="' + escapeHtml("/product/" + encodeURIComponent(p.id || "")) + '"' +
    ' data-chat-stock="' + (stock.inStock ? "in" : "out") + '"' +
    ' data-chat-cat="' + escapeHtml(String(p.categoryLabel || categoryKey || p.category || "")) + '">' +
    '<span aria-hidden="true">💬</span> চ্যাটে প্রশ্ন করুন</button>' +
    '<div class="pqv-impression">' +
    '<div class="pqv-impression-head"><span class="pqv-dot-label">Your Impression</span><span class="pqv-impression-hint">Tap to rate</span></div>' +
    '<div class="pqv-impression-row"><div class="pqv-impression-stars" role="group" aria-label="Rate this product">' +
    [1, 2, 3, 4, 5].map(function (n) {
      return '<button type="button" class="pqv-imp-star" data-pqv-rate="' + n + '" aria-label="' + n + ' star">★</button>';
    }).join("") +
    '</div><span class="pqv-impression-note">Verified customer feedback</span></div>' +
    // Reviews live inside this box (no separate "Customer Reviews" section further down):
    // approved reviews show here if there are any; the form opens when a star is tapped.
    '<div class="pqv-reviews pqv-reviews-inline" data-ma-reviews="1"></div>' +
    "</div>" +
    '<div class="pqv-browsing" id="pqvBrowsing" hidden><span class="pqv-live-dot"></span><span class="pqv-browsing-text"></span></div>' +
    '<div class="pqv-acc" id="pqvDescBlock">' +
    pqvAccItem("01. Product Description", descHtml, false) +
    pqvAccItem("02. Fabric & Care", specRows, false) +
    pqvAccItem("03. Exchange, Return & Refund", pqvReturnPolicyHtml(), false) +
    pqvAccItem("04. Delivery Details", pqvDeliveryHtml(), false) +
    "</div>" +
    "</div>" +
    "</div>" +
    "</div>" +
    '<div class="pqv-bottom-row">' +
    relatedHtml +
    "</div>" +
    "</div>"
  );
}
/* ----------------------------------------------------------------------
   SECTION 8: গ্লোবাল ক্লিক হ্যান্ডলার
   পেজের যেকোনো জায়গায় কার্ট বাটন/বাই নাউ ক্লিক হলে সেটা এখানে ধরা হয়ে
   সঠিক প্রোডাক্টের সাথে ম্যাচ করানো হয়।
   ---------------------------------------------------------------------- */
function onGlobalShopCartClick(ev) {
  if (ev.type === "click" && ev.isTrusted === false) return;
  if (ev.target.closest(".ah-card") && !ev.target.closest("#productQuickView")) return;
  if (ev.target.closest("[data-pqv-close]")) {
    if (getActivePqvScope() || shopCartCtx.gridHtml) {
      ev.preventDefault();
      closeProductQuickView();
      return;
    }
  }
  var root = shopCartCtx.root;
  var products = shopCartCtx.products;
  var pqvScope = getActivePqvScope();
  var inProductView = !!pqvScope;
  if (inProductView && pqvScope.contains(ev.target)) {
    var modalQuick = ev.target.closest(".js-quickview-trigger");
    if (modalQuick) {
      ev.preventDefault();
      var mqIdx = parseInt(modalQuick.getAttribute("data-product-idx"), 10);
      if (!isNaN(mqIdx)) openProductQuickView(mqIdx);
      return;
    }
  }
  if (!inProductView) {
    if (!root || !document.body.contains(root)) {
      return;
    }
    if (!products || !products.length || !root.contains(ev.target)) return;
    var qtyBtn = ev.target.closest("[data-shop-qty]");
    if (qtyBtn && root.contains(qtyBtn)) {
      ev.preventDefault();
      ev.stopPropagation();
      var qIdx = parseInt(qtyBtn.getAttribute("data-product-idx"), 10);
      if (isNaN(qIdx) || !products[qIdx]) return;
      var categoryKey =
        getShopCategoryKey() || "";
      var cartQty = getShopCartQtyForProduct(products[qIdx]);
      if (cartQty > 0) {
        changeShopCartProductQty(
          products[qIdx],
          qtyBtn.getAttribute("data-shop-qty") === "plus" ? 1 : -1,
          categoryKey
        );
      } else {
        var next =
          getShopCardQty(root, qIdx) + (qtyBtn.getAttribute("data-shop-qty") === "plus" ? 1 : -1);
        setShopCardQty(root, qIdx, next);
      }
      return;
    }
    var quickTrigger = ev.target.closest(".js-quickview-trigger");
    if (quickTrigger && root.contains(quickTrigger)) {
      ev.preventDefault();
      var qIdx = parseInt(quickTrigger.getAttribute("data-product-idx"), 10);
      if (!isNaN(qIdx)) openProductQuickView(qIdx);
      return;
    }
  }
  var actionEl = ev.target.closest("button[data-action]");
  if (!actionEl) return;
  if (!inProductView && root && !root.contains(actionEl)) return;
  if (inProductView && pqvScope && !pqvScope.contains(actionEl)) return;
  var action = actionEl.getAttribute("data-action");
  var idx = parseInt(actionEl.getAttribute("data-product-idx"), 10);
  if (isNaN(idx) || !products || !products[idx]) return;
  if (action === "quickview") {
    ev.preventDefault();
    openProductQuickView(idx);
    return;
  }
  if (action !== "add" && action !== "buy-now" && action !== "add-bulk") return;
  if (!productIsInStock(products[idx])) {
    ev.preventDefault();
    return;
  }
  var categoryKey =
    getShopCategoryKey() || "";
  if (action === "add-bulk") {
    ev.preventDefault();
    ev.stopPropagation();
    var scopeBulk = inProductView ? pqvScope : root;
    var selectedTypeBulk = inProductView ? getSelectedTypeForIdx(scopeBulk, idx) : "";
    var entries = getPqvWholesaleEntries(scopeBulk);
    if (!entries.length) {
      alert("Enter quantity for at least one size.");
      return;
    }
    var cartItemBulk = applySelectedColorToProduct(
      Object.assign({}, products[idx], { _cartType: selectedTypeBulk }),
      getSelectedColorVariantForIdx(scopeBulk, idx, products[idx])
    );
    var addedQty = shopAddBulkProductsToCart(cartItemBulk, entries, categoryKey, selectedTypeBulk);
    if (addedQty > 0 && scopeBulk) resetPqvWholesaleInputs(scopeBulk);
    if (addedQty > 0 && typeof window.openCartDrawer === "function") window.openCartDrawer();
    return;
  }
  if (
    !inProductView &&
    (shopProductHasTypeChoice(products[idx], categoryKey) || shopProductHasColorChoice(products[idx]) ||
      shopSizeTemplate(products[idx], categoryKey))
  ) {
    ev.preventDefault();
    openProductQuickView(idx);
    return;
  }
  // Order Now on a grid card: the card's size list is hidden, so when there is a real size choice the
  // customer picks it in the quick view first (the popup itself never guesses a size).
  if (!inProductView && action === "buy-now") {
    var cardSizeSel = root.querySelector('.card-size-select[data-size-idx="' + idx + '"]');
    if (cardSizeSel && cardSizeSel.options && cardSizeSel.options.length > 1) {
      ev.preventDefault();
      openProductQuickView(idx);
      return;
    }
  }
  var scope = inProductView ? pqvScope : root;
  // Size Manager fields: stop here (showing what is missing) until they are filled in correctly.
  var sizeTpl = inProductView ? shopSizeTemplate(products[idx], categoryKey) : null;
  var sized = sizeTpl ? window.maSizeStore.check(sizeTpl, scope, true) : null;
  if (sized && !sized.ok) {
    ev.preventDefault();
    ev.stopPropagation();
    return;
  }
  var selectedSize = getSelectedSizeForIdx(scope, idx);
  // A grid card shows palazzo length only as text (no pills), so getSelectedSizeForIdx cannot see it and the
  // order went out as "Body 52 · Length 44" — the server's size check (opsLinePrice_) then rejected it with
  // INVALID_SIZE. One palazzo length: add it. Several: let the customer pick it in the quick view.
  var palazzoList = products[idx] && Array.isArray(products[idx].palazzoLengths) ? products[idx].palazzoLengths : [];
  if (palazzoList.length && !/\bPalazzo\b/i.test(String(selectedSize || ""))) {
    if (palazzoList.length > 1 && !inProductView) {
      ev.preventDefault();
      openProductQuickView(idx);
      return;
    }
    if (palazzoList.length === 1) {
      selectedSize = (String(selectedSize || "").trim() ? String(selectedSize).trim() + " \u00b7 " : "") + "Palazzo " + palazzoList[0];
    }
  }
  var selectedBodyValue = getSelectedBodyValueForIdx(scope, idx);
  var selectedType = inProductView ? getSelectedTypeForIdx(scope, idx) : "";
  var qty = inProductView ? getPqvQuantity(scope) : getShopCardQty(root, idx);
  ev.preventDefault();
  ev.stopPropagation();
  var cartItem = applySelectedColorToProduct(
    Object.assign({}, products[idx], { _cartType: selectedType, _measureText: getSelectedMeasuresText(inProductView ? scope : null, idx, products[idx]) }),
    getSelectedColorVariantForIdx(scope, idx, products[idx])
  );

  if (action === "buy-now") {
    // Open the one-item popup checkout without changing the customer's saved cart.
    // If the popup assets cannot load, preserve the established full-page checkout fallback.
    var directOrder = shopPrepareDirectOrderLine(
      cartItem, qty, selectedSize, categoryKey, selectedBodyValue, sized
    );
    if (!directOrder) return;
    var checkoutFallback = function () {
      shopGoToCheckoutWithLine(cartItem, qty, selectedSize, categoryKey, selectedBodyValue, sized);
    };
    if (typeof window.maOpenCheckoutPopup !== "function" ||
        window.maOpenCheckoutPopup(directOrder.line, {
          stockCap: directOrder.cap,
          sourceProduct: cartItem,
          fallback: checkoutFallback
        }) === false) {
      checkoutFallback();
    }
    return;
  }
  shopAddProductToCart(cartItem, qty, selectedSize, categoryKey, selectedBodyValue, sized);
  if (action === "add") {
    if (typeof window.playCartButtonAddedUi === "function") {
      window.playCartButtonAddedUi(actionEl);
    }
    if (typeof window.openCartDrawer === "function") window.openCartDrawer();
  }
}
if (!window.__maShopCartClickBound) {
  window.__maShopCartClickBound = true;
  document.addEventListener("click", onGlobalShopCartClick);
}
if (!window.__maProductPopBound) {
  window.__maProductPopBound = true;
  window.addEventListener("popstate", function () {
    if (shopCartCtx.gridHtml) closeProductQuickView(true);
  });
}
function findProductIdxById(id) {
  var list = shopCartCtx.products || [];
  var target = String(id);
  for (var i = 0; i < list.length; i++) {
    if (list[i] && String(list[i].id) === target) return i;
  }
  return -1;
}
/* হোম/বাইরে থেকে #p=<id> বা #p-<idx> দিয়ে এসে নির্দিষ্ট প্রোডাক্টের বড় ভিউ খোলে */
/* Product Manager "Preview": the unsaved / draft product from the editor (localStorage, same browser), shown on
   its category page as the product view, with a "Preview" banner. Nothing is published. */
function readPmPreview() {
  var m = /[?&]ma_preview=([^&#]+)/.exec(window.location.search || "");
  if (!m) return null;
  try {
    var data = JSON.parse(localStorage.getItem("ma_pm_preview") || "null");
    if (!data || String(data.id) !== decodeURIComponent(m[1]) || Date.now() - Number(data.at) > 6 * 3600000 || !data.product) return null;
    return data;
  } catch (e) { return null; }
}
function openPmPreview() {
  var pv = readPmPreview();
  if (!pv || !window.maCatalog || typeof window.maCatalog.normalizeProductEntry !== "function") return false;
  var raw = JSON.parse(JSON.stringify(pv.product));
  ["status", "publishDate", "visibility", "postPassword", "catalogVisibility"].forEach(function (k) { delete raw[k]; });
  var n = window.maCatalog.normalizeProductEntry(raw, pv.cat || getShopCategoryKey(), 0);
  if (!n) return false;
  n._pmPreview = true;
  var list = shopCartCtx.products || (shopCartCtx.products = []);
  var at = -1;
  for (var i = 0; i < list.length; i++) if (list[i] && String(list[i].id) === String(n.id)) at = i;
  if (at >= 0) list[at] = n; else { list.push(n); at = list.length - 1; }
  document.documentElement.setAttribute("data-product-id", String(n.id));
  openProductQuickView(at);
  return true;
}
/* WooCommerce fields from Product Manager on the product view: sold individually, external / grouped products,
   upsells ("You may also like…"), reviews on/off, preview banner. */
function applyPqvWooExtras(p, root, allProducts) {
  if (!p || !root) return;
  var esc = escapeHtml;
  // Password protected (Publish box → Visibility). Only hides the view: the catalog file itself is public.
  if (p.visibility === "password" && p.postPassword && !p._pmPreview) {
    var pwKey = "ma_pw_" + p.id, unlocked = false;
    try { unlocked = sessionStorage.getItem(pwKey) === "1"; } catch (e) {}
    if (!unlocked) {
      root.innerHTML = "<div class='pqv-pass' style='max-width:420px;margin:48px auto;padding:24px;border:1px solid #e5e7eb;border-radius:10px;text-align:center'>" +
        "<h1 style='font-size:20px;margin:0 0 8px'>" + esc(p.name) + "</h1><p style='color:#555'>This content is password protected. To view it please enter your password below:</p>" +
        "<form id='pqvPassForm'><input type='password' id='pqvPassInput' aria-label='Password' style='width:100%;padding:10px;margin:8px 0;border:1px solid #ccc;border-radius:6px'>" +
        "<button type='submit' class='pqv-act pqv-act-buy' style='width:100%'>Enter</button><p id='pqvPassMsg' style='color:#b42318;min-height:1em'></p></form></div>";
      root.querySelector("#pqvPassForm").addEventListener("submit", function (e) {
        e.preventDefault();
        if (root.querySelector("#pqvPassInput").value === p.postPassword) { try { sessionStorage.setItem(pwKey, "1"); } catch (err) {} window.location.reload(); }
        else root.querySelector("#pqvPassMsg").textContent = "Wrong password.";
      });
      return;
    }
  }
  if (p._pmPreview) {
    root.insertAdjacentHTML("afterbegin", "<div class='pqv-preview-banner' role='status' style='margin:0 0 12px;padding:10px 14px;border:1px solid #dba617;background:#fcf9e8;border-radius:6px;font-size:14px'>" +
      "<strong>Preview</strong> — this is how the product will look. It is not published; close this tab and go back to Product Manager to save.</div>");
  }
  if (p.soldIndividually) {
    root.querySelectorAll(".pqv-qty-btn").forEach(function (b) { b.disabled = true; b.style.visibility = "hidden"; });
    var q = root.querySelector("#pqvQty"); if (q) { q.value = "1"; q.readOnly = true; q.title = "Sold individually — 1 per order"; }
  }
  var actions = root.querySelector(".pqv-actions-row");
  var qtyRow = root.querySelector(".pqv-qty-row");
  if (p.productType === "external" && p.externalUrl && /^https?:\/\//i.test(p.externalUrl) && actions) {
    actions.className = "pqv-actions-row";
    actions.innerHTML = "<a class='pqv-act pqv-act-buy' href='" + esc(p.externalUrl) + "' target='_blank' rel='nofollow noopener sponsored'>" + esc(p.buttonText || "Buy product") + "</a>";
    if (qtyRow) qtyRow.style.display = "none";
  }
  var all = window.CATEGORY_PRODUCTS || {};
  function byId(id) {
    var hit = null;
    Object.keys(all).some(function (k) { return (all[k] || []).some(function (x) { if (x && String(x.id) === String(id) && !x._extraCategory) { hit = x; return true; } return false; }); });
    return hit;
  }
  function cards(ids) {
    return (ids || []).map(byId).filter(Boolean).map(function (x) {
      var img = resolveCardImageSrc(x);
      return "<a class='pqv-woo-card' href='/product/" + encodeURIComponent(x.id) + "'>" + (img ? "<img src='" + esc(img) + "' alt='" + esc(x.name) + "' loading='lazy'>" : "") +
        "<span>" + esc(x.name) + "</span><b>" + esc(formatBdtPrice(listingCardPrice(x))) + "</b></a>";
    }).join("");
  }
  if (p.productType === "grouped" && Array.isArray(p.groupedProducts) && p.groupedProducts.length && actions) {
    var g = cards(p.groupedProducts);
    if (g) {
      actions.insertAdjacentHTML("beforebegin", "<div class='pqv-grouped'><h3 style='font-size:16px;margin:8px 0'>This set includes</h3><div class='pqv-woo-row'>" + g + "</div></div>");
      actions.style.display = "none";
      if (qtyRow) qtyRow.style.display = "none";
    }
  }
  if (Array.isArray(p.upsells) && p.upsells.length) {
    var up = cards(p.upsells), bottom = root.querySelector(".pqv-bottom-row");
    if (up && bottom) bottom.insertAdjacentHTML("beforebegin", "<section class='pqv-upsells' style='margin:24px 0'><h2 style='font-size:20px;margin:0 0 12px'>You may also like…</h2><div class='pqv-woo-row'>" + up + "</div></section>");
  }
  if (p.reviewsAllowed === false) {
    var rev = root.querySelector(".pqv-impression"); if (rev) rev.style.display = "none";
  }
  if (!document.getElementById("pqvWooCss")) {
    var st = document.createElement("style");
    st.id = "pqvWooCss";
    st.textContent = ".pqv-woo-row{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px}.pqv-woo-card{display:block;color:inherit;text-decoration:none;font-size:14px}" +
      ".pqv-woo-card img{display:block;width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:6px;margin-bottom:6px}.pqv-woo-card span{display:block;line-height:1.3}.pqv-woo-card b{display:block;margin-top:2px}" +
      ".pd-desc-html img{max-width:100%;height:auto}.pd-desc-html blockquote{margin:0 0 1em;padding-left:12px;border-left:3px solid #ddd}.pqv-short-desc p{margin:0 0 .5em}";
    document.head.appendChild(st);
  }
}
function openProductFromLocationHash() {
  if (openPmPreview()) return;
  var hash = window.location.hash || "";
  var idx = -1;
  var productId = document.documentElement.getAttribute('data-product-id');
  if (productId) idx = findProductIdxById(productId);
  var byId = hash.match(/^#p=(.+)$/);
  if (byId) {
    idx = findProductIdxById(decodeURIComponent(byId[1]));
  } else {
    var byIdx = hash.match(/^#p-(\d+)$/);
    if (byIdx) idx = parseInt(byIdx[1], 10);
  }
  if (idx >= 0 && shopCartCtx.products && shopCartCtx.products[idx]) {
    openProductQuickView(idx);
  }
}
window.openProductFromLocationHash = openProductFromLocationHash;
window.openProductQuickView = openProductQuickView;
window.openProductQuickViewById = function (categoryKey, productId) {
  var key = String(categoryKey || "");
  var id = String(productId || "");
  if (!id) return false;
  var list = [];
  if (key && window.CATEGORY_PRODUCTS && window.CATEGORY_PRODUCTS[key]) {
    list = window.CATEGORY_PRODUCTS[key];
  } else {
    var cats = window.CATEGORY_PRODUCTS || {};
    Object.keys(cats).some(function (catKey) {
      var found = (cats[catKey] || []).some(function (row) {
        return row && String(row.id) === id;
      });
      if (!found) return false;
      key = catKey;
      list = cats[catKey];
      return true;
    });
  }
  if (!list || !list.length) return false;
  shopCartCtx.products = list;
  shopCartCtx.categoryKey = key;
  shopCartCtx.root = document.getElementById("list") || document.getElementById("homeSections") || shopCartCtx.root;
  var idx = findProductIdxById(id);
  if (idx < 0) return false;
  openProductQuickView(idx);
  return true;
};
window.closeProductQuickView = closeProductQuickView;
window.syncShopCartBadge = syncShopCartBadge;
window.resetShopCartContext = resetShopCartContext;
/* ----------------------------------------------------------------------
   SECTION 9: পেজ বুট / ইনিশিয়ালাইজেশন শিডিউলিং
   পেজ প্রথমবার লোড হওয়ার সময় কোন ক্যাটাগরি রেন্ডার হবে তা ঠিক করে।
   ---------------------------------------------------------------------- */
function getShopBootSpec() {
  var body = document.body;
  if (!body) return null;
  if (body.getAttribute("data-shop-hub") === "1") return { hub: true };
  var key =
    (document.documentElement && document.documentElement.getAttribute("data-shop-category")) ||
    body.getAttribute("data-shop-category") ||
    "";
  if (key) return { key: key };
  return null;
}
function isShopCategoryRendered() {
  var list = document.getElementById("list");
  if (!list) return false;
  if (list.classList.contains("shop-product-detail")) return true;
  return !!(
    list.querySelector("#productGrid .premium-card") ||
    list.querySelector(".cat-hub-grid .cat-hub-item") ||
    list.querySelector(".ch-more .ch-text") ||
    list.querySelector(".filter-empty")
  );
}
function scheduleShopCategoryBoot(force) {
  var spec = getShopBootSpec();
  if (!spec) return;
  function runBoot() {
    if (!force && isShopCategoryRendered()) return true;
    if (!window.CATEGORY_PRODUCTS) return false;
    if (spec.hub) {
      bootShopPage(function () {
        renderAllCategories();
      });
    } else {
      bootShopPage(function () {
        renderCategory(spec.key);
      });
    }
    return true;
  }
  function start() {
    if (runBoot()) return;
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (runBoot() || tries >= 60) clearInterval(timer);
    }, 50);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
}
window.scheduleShopCategoryBoot = scheduleShopCategoryBoot;
window.isShopCategoryRendered = isShopCategoryRendered;
window.addEventListener("pageshow", function () {
  var spec = getShopBootSpec();
  if (!spec) return;
  if (!isShopCategoryRendered()) {
    resetShopCartContext();
    document.documentElement.classList.remove("category-ready");
    scheduleShopCategoryBoot(true);
  }
});
/* ----------------------------------------------------------------------
   SECTION 10: সাইডবার ও ফিল্টার
   বাম পাশের ক্যাটাগরি লিস্ট, প্রাইস রেঞ্জ স্লাইডার, কালার ফিল্টার —
   সব এই সেকশনের ফাংশনগুলো দিয়ে তৈরি হয়।
   ---------------------------------------------------------------------- */
function getCategoryNavList() {
  if (window.CATEGORY_NAV && window.CATEGORY_NAV.length) {
    return window.CATEGORY_NAV;
  }
  return [];
}
function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
/** Unique color keys from products → one checkbox each (auto from saved colors/colourways). */
function normalizeProductColorFilterKey(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}
function splitProductColorFilterLabels(value) {
  return String(value || "").split(/[,，;；|]/).map(function (label) {
    return label.replace(/\s+/g, " ").trim();
  }).filter(Boolean);
}
/** A product may have several saved colourways; each is a match, not one combined label. */
function getProductColorFilterValues(p) {
  if (!p) return [];
  var variants = Array.isArray(p.colorVariants) ? p.colorVariants : [];
  var values = variants.map(function (row) {
    return row && (row.colorLabel || row.label || row.color);
  }).filter(Boolean);
  if (!values.length) {
    values = splitProductColorFilterLabels(p.colorLabel || "");
    if (values.length === 1 && /^(?:\d+\s+)?colou?rs?$|^multiple colou?rs?$/i.test(values[0])) values = [];
    if (!values.length && p.color) values = splitProductColorFilterLabels(p.color);
  }
  var seen = {};
  return values.filter(function (value) {
    var key = normalizeProductColorFilterKey(value);
    if (!key || seen[key]) return false;
    seen[key] = true;
    return true;
  });
}
function getProductColorFilterEntries(p) {
  return getProductColorFilterValues(p).map(function (label) {
    return { key: normalizeProductColorFilterKey(label), label: label };
  });
}
function getProductColorOptions(products) {
  var seen = {};
  var options = [];
  products.forEach(function (p) {
    getProductColorFilterEntries(p).forEach(function (entry) {
      if (seen[entry.key]) return;
      seen[entry.key] = true;
      options.push(entry);
    });
  });
  options.sort(function (a, b) {
    return a.label.localeCompare(b.label);
  });
  return options;
}
function getPriceBounds(products) {
  var min = 0;
  var max = 5000;
  if (products.length) {
    var prices = products.map(function (p) { return parseInt(p.price, 10) || 550; });
    min = Math.min.apply(null, prices);
    max = Math.max.apply(null, prices);
    if (min === max) max = min + 500;
  }
  return { min: min, max: max };
}
function isGalleryVariantProduct(p) {
  var name = String((p && p.name) || "").toLowerCase();
  return /\s[-–]\s?(back|side|detail)$/.test(name) || /\s(back|side|detail)$/.test(name);
}
function getAllCategoryProducts() {
  var all = window.CATEGORY_PRODUCTS || {};
  var seen = {};
  var products = [];
  Object.keys(all).forEach(function (key) {
    (Array.isArray(all[key]) ? all[key] : []).forEach(function (p) {
      if (!p || !p.name || isGalleryVariantProduct(p)) return;
      var id = String(p.id || p.name).trim().toLowerCase();
      if (seen[id]) return;
      seen[id] = true;
      products.push(p);
    });
  });
  return products;
}
function getFilterOptions(products, field) {
  var seen = {};
  var values = [];
  products.forEach(function (p) {
    var list = field === "sizes" ? (Array.isArray(p.sizes) ? p.sizes : []) : [p[field]];
    list.forEach(function (value) {
      var key = String(value || "").trim();
      if (!key || seen[key]) return;
      seen[key] = true;
      values.push(key);
    });
  });
  return values.sort(function (a, b) {
    var an = parseFloat(a), bn = parseFloat(b);
    if (!isNaN(an) && !isNaN(bn)) return an - bn;
    return a.localeCompare(b);
  });
}
function buildProductListHtml(products) {
  function isPrimaryName(name) {
    var s = String(name || "").toLowerCase();
    return (
      s.indexOf(" - back") === -1 &&
      s.indexOf("- back") === -1 &&
      s.indexOf(" - side") === -1 &&
      s.indexOf("- side") === -1
    );
  }
  var seen = {};
  var items = [];
  products.forEach(function (p, idx) {
    if (!p || !p.name || !isPrimaryName(p.name)) return;
    var key = String(p.name).trim().toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    items.push({ name: p.name, idx: idx });
  });
  if (!items.length) return "";
  return (
    "<nav class='shop-product-list'>" +
    items
      .map(function (item) {
        return (
          "<a href='#p-" + item.idx + "' class='sidebar-product-link' data-idx='" + item.idx + "'>" +
          escapeHtml(item.name) +
          "</a>"
        );
      })
      .join("") +
    "</nav>"
  );
}
// Collapsible filter section: a header row with a chevron that toggles the body open/closed.
// Starts open; the click handler (wired once per render in bindCategoryInteractions) toggles "is-collapsed".
function sidebarFilterSection(key, label, bodyHtml) {
  return (
    "<div class='sidebar-filter sidebar-filter-" + key + "'>" +
    "<button type='button' class='sidebar-filter-toggle' data-filter-toggle aria-expanded='true'>" +
    "<h4>" + escapeHtml(label) + "</h4>" +
    "<span class='filter-chevron' aria-hidden='true'></span>" +
    "</button>" +
    "<div class='sidebar-filter-body'>" + bodyHtml + "</div>" +
    "</div>"
  );
}
function buildShopSidebar(categoryKey, products) {
  var bounds = getPriceBounds(products);
  var colorOptions = getProductColorOptions(products);
  var sizeOptions = getFilterOptions(products, "sizes");
  var categoryOptions = categoryKey ? [] : (window.CATEGORY_NAV || []).filter(function (c) {
    return c && c.key && (window.CATEGORY_PRODUCTS || {})[c.key];
  });
  var colorChecks = colorOptions.length
    ? colorOptions
        .map(function (opt) {
          return (
            "<label class='color-filter-option'>" +
            "<input type='checkbox' class='color-filter-check' value='" +
            escapeHtml(opt.key) +
            "'>" +
            "<span class='color-filter-name'>" +
            escapeHtml(opt.label) +
            "</span>" +
            "</label>"
          );
        })
    .join("")
    : "<p class='color-filter-empty'>No colors listed for this category.</p>";
  var sizeChecks = sizeOptions.length
    ? sizeOptions.map(function (size) {
        return "<label class='size-filter-option'><input type='checkbox' class='size-filter-check' value='" + escapeHtml(size) + "'><span>" + escapeHtml(size) + "</span></label>";
      }).join("")
    : "<p class='color-filter-empty'>No sizes listed.</p>";
  var categoryChecks = categoryOptions.length
    ? categoryOptions.map(function (c) {
        return "<label class='filter-check-option'><input type='checkbox' class='category-filter-check' value='" + escapeHtml(c.key) + "'><span>" + escapeHtml(c.label || c.key) + "</span></label>";
      }).join("")
    : "";
  return (
    "<aside class='shop-sidebar'>" +
    "<div class='shop-filter-head'>" +
    "<strong>Filter</strong>" +
    "<button type='button' class='shop-filter-close' id='shopFilterClose' aria-label='Close filters'>&times;</button>" +
    "</div>" +
    "<a class='sidebar-home' href='" + escapeHtml(shopHref("/")) + "'>&lsaquo; Home</a>" +
    "<a class='sidebar-all-category' href='" + escapeHtml(shopHref("/category")) + "'>All Categories</a>" +
    (categoryChecks
      ? sidebarFilterSection("categories", "Category", "<div class='filter-check-list' id='categoryFilters'>" + categoryChecks + "</div>")
      : "") +
    buildProductListHtml(products) +
    sidebarFilterSection(
      "price",
      "Price Range",
      "<div class='price-slider-wrap'>" +
      "<div class='price-track'><div class='price-track-fill' id='priceTrackFill'></div></div>" +
      "<input type='range' id='priceMin' min='" +
      bounds.min +
      "' max='" +
      bounds.max +
      "' value='" +
      bounds.min +
      "' aria-label='Minimum price'>" +
      "<input type='range' id='priceMax' min='" +
      bounds.min +
      "' max='" +
      bounds.max +
      "' value='" +
      bounds.max +
      "' aria-label='Maximum price'>" +
      "</div>" +
      "<div class='price-labels'>" +
      "<span>Min &#2547; <span id='priceMinLabel'>" +
      bounds.min +
      "</span></span>" +
      "<span>Max &#2547; <span id='priceMaxLabel'>" +
      bounds.max +
      "</span></span>" +
      "</div>"
    ) +
    sidebarFilterSection("colors", "Color", "<div class='color-filter-list' id='colorFilters'>" + colorChecks + "</div>") +
    sidebarFilterSection("sizes", "Size", "<div class='filter-check-list' id='sizeFilters'>" + sizeChecks + "</div>") +
    sidebarFilterSection(
      "availability",
      "Availability",
      "<div class='availability-filter-list' id='availabilityFilters'>" +
      "<label class='availability-filter-option'><input type='checkbox' class='availability-filter-check' value='in-stock'><span class='availability-dot availability-dot-in'></span><span>In stock</span></label>" +
      "<label class='availability-filter-option'><input type='checkbox' class='availability-filter-check' value='out-of-stock'><span class='availability-dot availability-dot-out'></span><span>Out of stock</span></label></div>"
    ) +
    "<button type='button' class='shop-filter-reset' id='shopFilterReset'>Clear all filters</button>" +
    "</aside>"
  );
}
  function resolveCardHoverImage(p, allProducts) {
  var gallery = collectGalleryImages(p, allProducts || []);
  var main = resolveCardImageSrc(p);
  for (var i = 0; i < gallery.length; i++) {
    if (gallery[i] && gallery[i] !== main) return gallery[i];
  }
  return "";
}
/* ----------------------------------------------------------------------
   SECTION 11 ★: প্রোডাক্ট কার্ডের ছবি ব্লক
   কার্ডের উপরের ছবি (হোভার করলে দ্বিতীয় ছবি দেখানো, sale ব্যাজ ইত্যাদি)।
   ---------------------------------------------------------------------- */
/* 480px card thumbnail: images/card/<original path>.webp (falls back to the original on 404) */
function deriveCardThumbSrc(src) {
  if (!src || /^(https?:)?\/\//i.test(src) || /[?#]/.test(src)) return "";
  var m = String(src).replace(/^\.?\//, "");
  // images/uploads/ (Smart Upload) has no images/card/ copy; those products carry imageCard instead.
  if (
    m.indexOf("images/") !== 0 ||
    m.indexOf("images/card/") === 0 ||
    m.indexOf("images/hero-banner/") === 0 ||
    m.indexOf("images/uploads/") === 0
  ) {
    return "";
  }
  // Keep a root-absolute source root-absolute so nested /product/<id> pages stay at the site root.
  var prefix = String(src).charAt(0) === "/" ? "/" : "";
  return prefix + "images/card/" + m + ".webp";
}
function deriveMobileCardAvifSrc(src) {
  var value = String(src || "");
  if (/^(https?:)?\/\//i.test(value) || /[?#]/.test(value)) return "";
  var card = value.match(/^(\/*)images\/card\/(.+)\.webp$/i);
  if (card) return card[1] + "images/card-avif/" + card[2] + ".avif";
  var uploaded = value.match(/^\/*images\/uploads\/[^/?#]+-card\.webp$/i);
  return uploaded ? value.replace(/\.webp$/i, ".avif") : "";
}

function encodeCardSrcsetUrl(src) {
  return String(src || "").split("/").map(function (part) {
    return encodeURIComponent(part);
  }).join("/");
}
function buildCardImageBlock(p, idx, categoryKey, allProducts) {
  var main = resolveCardImageSrc(p);
  var card = resolveCardImageCardSrc(p);
  var hover = resolveCardHoverImage(p, allProducts);
  var imgFallback = getCategoryFallbackImage(categoryKey || "");
  var fb = imgFallback.replace(/'/g, "\\'");
  var hasCard = !!(card && card !== main);
  var thumb = !hasCard ? deriveCardThumbSrc(main) : "";
  // Keep the sharp card-sized WebP source, with a mobile AVIF option and full-photo fallback.
  var primary = hasCard ? card : thumb || main;
  var mobileAvif = deriveMobileCardAvifSrc(primary);
  var avifErrorFallback = mobileAvif
    ? "var pic=this.parentNode;var av=pic&&pic.tagName==='PICTURE'&&pic.firstElementChild;if(av&&av.tagName==='SOURCE'&&av.type==='image/avif'&&!this.hasAttribute('data-tried-avif')){this.setAttribute('data-tried-avif','1');av.remove();var c=this.getAttribute('data-card-src');if(c){this.src=c;return}}"
    : "";
  var errOn = avifErrorFallback + (primary !== main
    ? "var f=this.getAttribute('data-full');if(f&&!this.hasAttribute('data-tried-full')){this.setAttribute('data-tried-full','1');this.removeAttribute('srcset');this.src=f;return}this.onerror=null;this.removeAttribute('srcset');this.src='" + fb + "'"
    : "this.onerror=null;this.removeAttribute('srcset');this.src='" + fb + "'");
  var eager = idx < 2 && document.documentElement.hasAttribute("data-shop-category");
  var hoverHtml = hover
    ? '<img class="card-img-hover" src="' +
      escapeHtml(hover) +
      '" alt="" loading="lazy" decoding="async" aria-hidden="true" onerror="this.removeAttribute(\'src\')">'
    : "";
  var srcsetHtml = "";
  return (
    '<a href="/product/' + encodeURIComponent(p.id) + '" class="img-wrap" data-product-idx="' +
    idx +
    '" aria-label="' +
    escapeHtml("View " + p.name) +
    '">' +
    stockImageBadgeHtml(p) +
    '<span class="card-img-stack">' +
    '<picture class="card-img-picture">' +
    (mobileAvif ? '<source media="(max-width: 767px)" type="image/avif" srcset="' + escapeHtml(encodeCardSrcsetUrl(mobileAvif)) + '">' : "") +
    '<img class="card-img-primary" src="' +
    escapeHtml(primary) +
    '" data-card-src="' + escapeHtml(primary) + '"' +
    (primary !== main ? ' data-full="' + escapeHtml(main) + '"' : "") +
    srcsetHtml +
    ' alt="' +
    escapeHtml(p.name) +
    '"' +
    (eager ? (idx === 0 ? ' fetchpriority="high"' : "") : ' loading="lazy"') +
    ' decoding="async" onerror="' +
    errOn +
    '">' +
    '</picture>' +
    hoverHtml +
    '</span>' +
    '</a>'
  );
}
function resolveCardImageSrc(p) {
  if (!p) return "";
  if (window.maCatalog && typeof window.maCatalog.resolveImageUrl === "function") {
    return window.maCatalog.resolveImageUrl(p.image || "");
  }
  return p.image || "";
}
function resolveCardImageCardSrc(p) {
  if (!p || !p.imageCard) return "";
  if (window.maCatalog && typeof window.maCatalog.resolveImageUrl === "function") {
    return window.maCatalog.resolveImageUrl(p.imageCard);
  }
  return p.imageCard || "";
}
function wrapProductImageLink(innerHtml, p) {
  var pageCfg = window.SITE_LINKS && window.SITE_LINKS.productPage;
  var showLink =
    (pageCfg && pageCfg.enabled) ||
    (window.maCatalog && window.maCatalog.hasExplicitProductLink(p));
  if (!showLink || !p) return innerHtml;
  var href =
    (window.maCatalog && window.maCatalog.resolveProductPageLink(p)) || p.productUrl || p.link || "";
  if (!href) return innerHtml;
  return (
    "<a class='card-img-link' href='" +
    escapeHtml(href) +
    "' aria-label='" +
    escapeHtml("View " + (p.name || "product")) +
    "'>" +
    innerHtml +
    "</a>"
  );
}
/* Colour dots on a product card: tapping one shows that colour's photo on the card, and the card's links
   open the product page with the same colour chosen (?color=, see applyPqvColorFromUrl). */
function chooseCardColor(dot) {
  var card = dot.closest(".premium-card");
  var img = card && card.querySelector(".card-img-primary");
  if (!img) return;
  card.querySelectorAll(".card-color-dot").forEach(function (d) {
    d.classList.toggle("is-active", d === dot);
    d.setAttribute("aria-pressed", d === dot ? "true" : "false");
  });
  var color = dot.getAttribute("data-card-color") || "";
  card.querySelectorAll('a[href^="/product/"]').forEach(function (a) {
    a.setAttribute("href", a.getAttribute("href").split("?")[0] + (color ? "?color=" + encodeURIComponent(color) : ""));
  });
  // The second (hover) photo may be another colour, so it stays hidden once a colour is chosen.
  card.classList.add("has-color-choice");
  var photo = dot.getAttribute("data-card-photo") || "";
  var src = photo || img.getAttribute("data-card-src") || "";
  img.setAttribute("data-color-wanted", src);
  if (!src || img.getAttribute("src") === src) return;
  // The old photo stays until the new one has loaded; only the last tapped colour is shown.
  var next = new Image();
  next.onload = function () {
    if (img.getAttribute("data-color-wanted") !== src) return;
    var pic = img.parentNode;
    if (pic && pic.tagName === "PICTURE") pic.querySelectorAll("source").forEach(function (s) { s.remove(); });
    img.src = src;
  };
  // The photo cannot be loaded: the product's main photo, never the colour that was chosen before.
  next.onerror = function () {
    if (img.getAttribute("data-color-wanted") !== src) return;
    // The address comes from the catalog, not from the page.
    var products = shopCartCtx && shopCartCtx.products;
    var product = Array.isArray(products) ? products[parseInt(card.getAttribute("data-product-idx"), 10)] : null;
    var main = resolveCardImageCardSrc(product) || resolveCardImageSrc(product);
    if (main) img.src = main;
  };
  next.src = src;
}
document.addEventListener("click", function (ev) {
  if (!ev.target.closest) return;
  var dot = ev.target.closest(".card-color-dot");
  if (dot) { chooseCardColor(dot); return; }
  var more = ev.target.closest(".card-color-more");
  if (!more) return;
  var row = more.closest(".card-color-dots");
  var first = row.querySelector(".card-color-dot[hidden]");
  row.querySelectorAll(".card-color-dot[hidden]").forEach(function (d) { d.hidden = false; });
  more.remove();
  if (first) first.focus({ preventScroll: true });
  row.scrollLeft = row.scrollWidth;
});
/** Product page opened from a card with a colour chosen: start on that colour. Unknown colours are ignored. */
function applyPqvColorFromUrl(root) {
  var want = "";
  try { want = (new URLSearchParams(window.location.search).get("color") || "").trim(); } catch (e) {}
  if (!want) return;
  var pill = Array.prototype.find.call(root.querySelectorAll(".pqv-color-opt"), function (b) { return b.getAttribute("data-color-value") === want; });
  if (pill && !pill.classList.contains("is-active")) pill.click();
}
function getCategoryFallbackImage(categoryKey) {
  var fallbacks = {
    abaya: "images/Maroon Abaya Set.jpeg",
    "premium-two-piece": "images/Baby-Pink-Floral-Print.jpeg",
    "cover-up": "images/Royal-Blue-Golden-Floral-Print.jpeg",
    "tops-kurti": "images/Black-White-Polka-Dots.jpeg",
    embroidery: "images/Black-Base-Rose-Floral.jpeg",
    karchupi: "images/Black-Base-Rose-Floral.jpeg",
    kaftan: "images/Baby-Pink-Floral-Print.jpeg",
    hijab: "images/Black-White-Polka-Dots.jpeg",
    panjabi: "images/premium-white-islamic-mens-kurta-full-sleeve-outdoor-portrait-bangladesh.webp"
  };
  return fallbacks[categoryKey] || "images/Baby-Pink-Floral-Print.jpeg";
}
function isPrimaryHubProductName(name) {
  var s = String(name || "").toLowerCase();
  return (
    s.indexOf(" - back") === -1 &&
    s.indexOf("- back") === -1 &&
    s.indexOf(" - side") === -1 &&
    s.indexOf("- side") === -1
  );
}

/* ----------------------------------------------------------------------
   Collection hub (/category): big photo cards, then text cards ("আরও দেখুন").
   Categories, photos and links come from the live catalog, so a new category or
   product added in Product Manager shows here on its own. "?all=1" keeps the old
   all-products list with filters.
   ---------------------------------------------------------------------- */
var COLLECTION_HUB_TAGLINES = {
  abaya: "Timeless Drape",
  "cover-up": "Layered Grace",
  "premium-two-piece": "Everyday Elegance",
  "tops-kurti": "Easy Classics",
  embroidery: "Handcrafted Detail",
  karchupi: "Festive Sparkle",
  kaftan: "Flowing Comfort",
  hijab: "Modest Finish",
  panjabi: "For Him",
  "three-piece-dress": "Complete Sets"
};
var COLLECTION_HUB_PHOTO_CARDS = 6;
function collectionHubImage(key) {
  var list = (window.CATEGORY_PRODUCTS && window.CATEGORY_PRODUCTS[key]) || [];
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    if (!p || p.isImageView === true || p.status === "draft" || p.status === "trash" || p.status === "pending") continue;
    if (!isPrimaryHubProductName(p.name)) continue;
    var src = p.imageCard || resolveCardImageSrc(p);
    if (src) return src;
  }
  return "";
}
function collectionHubCount(key) {
  var list = (window.CATEGORY_PRODUCTS && window.CATEGORY_PRODUCTS[key]) || [];
  return list.filter(function (p) {
    return p && p.isImageView !== true && p.status !== "draft" && p.status !== "trash" && p.status !== "pending" && p.catalogVisibility !== "hidden";
  }).length;
}
function collectionHubEntries() {
  var sections = window.CATALOG_SECTIONS || [];
  var seen = {};
  var out = [];
  sections.forEach(function (sec) {
    // Same rule as the menu: a category with at least one live product is shown, even if its menu
    // switch is off; an empty one is left out.
    if (!sec || !sec.key || seen[sec.key]) return;
    seen[sec.key] = true;
    var count = collectionHubCount(sec.key);
    if (!count) return;
    out.push({
      key: sec.key,
      label: String(sec.menu || sec.key),
      href: sec.path || "/" + sec.key,
      image: collectionHubImage(sec.key),
      count: count,
      tagline: COLLECTION_HUB_TAGLINES[sec.key] || "Muslim Abaya"
    });
  });
  if (!out.length) {
    (window.CATEGORY_NAV || []).forEach(function (c) {
      if (!c || !c.key || seen[c.key]) return;
      seen[c.key] = true;
      out.push({ key: c.key, label: String(c.label || c.key), href: c.href || "/" + c.key, image: c.image || "", count: 0, tagline: COLLECTION_HUB_TAGLINES[c.key] || "Muslim Abaya" });
    });
  }
  return out;
}
function collectionHubPad(n) {
  return (n < 10 ? "0" : "") + n;
}
/* Category page top (Muslim Abaya style): a photo banner with the category name, then a row of
   category chips that scrolls sideways, with a Filter chip at the end. Not on product pages or search. */
function categoryBannerHtml(categoryKey, title, searchQ) {
  if (!categoryKey || searchQ || document.documentElement.hasAttribute("data-product-id")) return "";
  var img = collectionHubImage(categoryKey);
  var entries = collectionHubEntries();
  var chips = entries.map(function (e) {
    var on = e.key === categoryKey;
    return "<a class='cat-chip" + (on ? " is-active" : "") + "' href='" + escapeHtml(shopHref(e.href)) + "'" +
      (on ? " aria-current='page'" : "") + ">" + escapeHtml(e.label) + "</a>";
  }).join("");
  return (
    "<section class='cat-banner' aria-label='" + escapeHtml(title) + "'>" +
    (img ? "<img class='cat-banner-img' src='" + escapeHtml(img) + "' alt='' fetchpriority='high' decoding='async'>" : "") +
    "<span class='cat-banner-shade' aria-hidden='true'></span>" +
    "<span class='cat-banner-tag'>" + escapeHtml(COLLECTION_HUB_TAGLINES[categoryKey] || "Muslim Abaya") + "</span>" +
    "<p class='cat-banner-title' aria-hidden='true'>" + escapeHtml(title) + "</p>" +
    "</section>" +
    "<nav class='cat-chips' aria-label='ক্যাটাগরি'>" +
    "<div class='cat-chips-row'>" + chips + "</div>" +
    "<button type='button' class='cat-chip-filter' data-cat-filter='1'>FILTER " +
    "<svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M4 5h16l-6 7.5V19l-4 1v-7.5z'/></svg></button>" +
    "</nav>"
  );
}
document.addEventListener("click", function (e) {
  var btn = e.target.closest && e.target.closest("[data-cat-filter]");
  if (!btn) return;
  var open = document.getElementById("shopFilterOpen");
  if (open) {
    open.click();
    var panel = document.getElementById("shopFilterPanel") || open;
    if (panel.scrollIntoView && window.innerWidth > 768) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }
});
function renderCollectionHub(root) {
  ensureCategoryStyles();
  var entries = collectionHubEntries();
  var photo = entries.filter(function (e) { return e.image; }).slice(0, COLLECTION_HUB_PHOTO_CARDS);
  var photoKeys = {};
  photo.forEach(function (e) { photoKeys[e.key] = true; });
  var rest = entries.filter(function (e) { return !photoKeys[e.key]; });
  var photoHtml = photo.map(function (e, i) {
    var size = i === 1 || i === 2 ? "is-half" : "is-full";
    return (
      "<a class='ch-card " + size + "' href='" + escapeHtml(shopHref(e.href)) + "'>" +
      "<span class='ch-card-tag'>" + escapeHtml(e.tagline) + "</span>" +
      "<span class='ch-card-no' aria-hidden='true'>" + collectionHubPad(i + 1) + "</span>" +
      "<span class='ch-card-panel' aria-hidden='true'></span>" +
      "<img class='ch-card-img' src='" + escapeHtml(e.image) + "' alt='" + escapeHtml(e.label) + "' " +
      (i < 2 ? "fetchpriority='high'" : "loading='lazy'") + " decoding='async'>" +
      "<span class='ch-card-shade' aria-hidden='true'></span>" +
      "<span class='ch-card-title'>" + escapeHtml(e.label).replace(/\//g, "/<wbr>") + "</span>" +
      "</a>"
    );
  }).join("");
  var textCards = rest.map(function (e, i) {
    return (
      "<a class='ch-text' href='" + escapeHtml(shopHref(e.href)) + "'>" +
      "<span class='ch-text-top'><span class='ch-text-tag'>" + escapeHtml(e.tagline) + "</span>" +
      "<span class='ch-text-no' aria-hidden='true'>+" + (i + 1) + "</span></span>" +
      "<span class='ch-text-title'>" + escapeHtml(e.label) + "</span>" +
      "<span class='ch-text-link'>কালেকশন দেখুন <span aria-hidden='true'>&rarr;</span></span>" +
      "</a>"
    );
  });
  textCards.push(
    "<a class='ch-text ch-text-all' href='" + escapeHtml(shopHref("/category?all=1")) + "'>" +
    "<span class='ch-text-top'><span class='ch-text-tag'>Full Catalogue</span></span>" +
    "<span class='ch-text-title'>সব প্রোডাক্ট</span>" +
    "<span class='ch-text-link'>ফিল্টারসহ সব দেখুন <span aria-hidden='true'>&rarr;</span></span>" +
    "</a>"
  );
  root.className = "ch-page";
  root.innerHTML =
    "<h1 class='ch-sr'>সব ক্যাটাগরি — Muslim Abaya</h1>" +
    "<div class='ch-grid'>" + photoHtml + "</div>" +
    "<h2 class='ch-more-title'>আরও দেখুন</h2>" +
    "<div class='ch-more'>" + textCards.join("") + "</div>";
  fixShopPageLinks(root);
  markCategoryReady();
}
/** All Categories টাইল — category-products.js থেকে প্রথম মূল ছবি (অটো আপডেট) */
function getCategoryHubImage(categoryKey) {
  var list = (window.CATEGORY_PRODUCTS && window.CATEGORY_PRODUCTS[categoryKey]) || [];
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    if (!p || !p.image || !isPrimaryHubProductName(p.name)) continue;
    var img = resolveCardImageSrc(p);
    if (img) return img;
  }
  return getCategoryFallbackImage(categoryKey);
}
function buildCardSpecsBlock(p, fabricText, sizeOptions, idx) {
  var lengthVal = p.detailNote ? String(p.detailNote).replace(/^Length:\s*/i, "").trim() : "";
  var chips =
    "<div class='card-spec-chips'>" +
    "<span class='card-spec-chip'><span class='card-spec-k'>Fabric</span><span class='card-spec-v'>" +
    fabricText +
    "</span></span>";
  if (lengthVal) {
    chips +=
      "<span class='card-spec-chip'><span class='card-spec-k'>Length</span><span class='card-spec-v'>" +
      escapeHtml(lengthVal) +
      "</span></span>";
  }
  chips += "</div>";
  return (
    "<div class='card-specs'>" +
    chips +
    "<div class='card-size-block'>" +
    "<span class='card-size-heading'>Size</span>" +
    "<select class='card-size-select' data-size-idx='" +
    idx +
    "' aria-label='Select Size'>" +
    sizeOptions +
    "</select></div></div>"
  );
}
function buildTwoPieceSizeFields(p) {
  var cfg =
    typeof getTwoPieceSizeConfig === "function"
      ? getTwoPieceSizeConfig(p)
      : { bodySizeLabel: "42 (Free size)", lengthSizeLabel: "37-38 inch" };
  var dressLengths = p && Array.isArray(p.dressLengths) ? p.dressLengths : [];
  var palazzoLengths = p && Array.isArray(p.palazzoLengths) ? p.palazzoLengths : [];
  var hasCustomSpecs = p && Array.isArray(p.sizeSpecs) && p.sizeSpecs.length;
  var lengthRows = "";
  if (dressLengths.length || palazzoLengths.length) {
    if (dressLengths.length) {
      lengthRows +=
        "<div class='card-size-row'><span class='card-size-heading'>Dress Length</span>" +
        "<span class='card-body-size-val'>" +
        escapeHtml(dressLengths.join(", ") + " inches") +
        "</span></div>";
    }
    if (palazzoLengths.length) {
      lengthRows +=
        "<div class='card-size-row'><span class='card-size-heading'>Palazzo Length</span>" +
        "<span class='card-body-size-val'>" +
        escapeHtml(palazzoLengths.join(", ") + " inches") +
        "</span></div>";
    }
  } else if (hasCustomSpecs) {
    lengthRows = p.sizeSpecs
      .map(function (spec) {
        return (
          "<div class='card-size-row'><span class='card-size-heading'>" +
          escapeHtml(spec.label) +
          "</span><span class='card-body-size-val'>" +
          escapeHtml(spec.value) +
          "</span></div>"
        );
      })
      .join("");
  } else {
    lengthRows =
      "<div class='card-size-row'><span class='card-size-heading'>Length Size</span>" +
      "<span class='card-body-size-val'>" +
      escapeHtml(cfg.lengthSizeLabel) +
      "</span></div>";
  }
  return (
    "<div class='card-size-block card-size-block--abaya card-size-block--twopiece'>" +
    "<div class='card-size-row'><span class='card-size-heading'>Body Size</span>" +
    "<span class='card-body-size-val'>" +
    escapeHtml(cfg.bodySizeLabel) +
    "</span></div>" +
    lengthRows +
    "</div>"
  );
}
function buildAbayaSizeFields(idx, lengthSizes, p) {
  var cfg = typeof getAbayaSizeConfig === "function" ? getAbayaSizeConfig(p) : { bodySizeLabel: "46 [Free size]", lengthSizes: ["50", "52", "54", "56"] };
  var lengths = lengthSizes && lengthSizes.length ? lengthSizes : cfg.lengthSizes;
  var sizeOptions = lengths
    .map(function (s, i) {
      return (
        "<option value='" +
        escapeHtml(s) +
        "'" +
        (i === 0 ? " selected" : "") +
        ">" +
        escapeHtml(typeof formatSizeLabel === "function" ? formatSizeLabel(s) : s) +
        "</option>"
      );
    })
    .join("");
  return (
    "<div class='card-size-block card-size-block--abaya'>" +
    "<div class='card-size-row'><span class='card-size-heading'>Body Size</span>" +
    "<span class='card-body-size-val'>" +
    escapeHtml(cfg.bodySizeLabel) +
    "</span></div>" +
    "<div class='card-size-row'><span class='card-size-heading'>Length Size</span>" +
    "<select class='card-size-select' data-size-idx='" +
    idx +
    "' aria-label='Length size'>" +
    sizeOptions +
    "</select></div></div>"
  );
}
function buildDetailSpecsBlock(p, fabricText, sizeOptions, idx, categoryKey) {
  var lengthVal = p.detailNote ? String(p.detailNote).replace(/^Length:\s*/i, "").trim() : "";
  var isAbaya = typeof isAbayaProduct === "function" && isAbayaProduct(p, categoryKey);
  var isTwoPiece = typeof isTwoPieceProduct === "function" && isTwoPieceProduct(p, categoryKey);

  var sizeBlock = isAbaya
    ? buildAbayaSizeFields(idx, typeof getAbayaSizeConfig === "function" ? getAbayaSizeConfig(p).lengthSizes : null, p)
    : isTwoPiece
      ? buildTwoPieceSizeFields(p)
      : "<div class='card-size-block detail-size-block'>" +
        "<span class='card-size-heading'>Size</span>" +
        "<select class='card-size-select' data-size-idx='" +
        idx +
        "' aria-label='Select Size'>" +
        sizeOptions +
        "</select></div>";

  return (
    "<ul class='detail-spec-list'>" +
    "<li><span class='detail-spec-k'>Fabric</span><span class='detail-spec-v'>" +
    fabricText +
    "</span></li>" +
    (lengthVal
      ? "<li><span class='detail-spec-k'>Length</span><span class='detail-spec-v'>" + escapeHtml(lengthVal) + "</span></li>"
      : "") +
    "</ul>" +
    sizeBlock
  );
}
/* ============================================================================
   SECTION 12 ★★: প্রোডাক্ট কার্ডের মূল HTML (buildProductCard)
   ক্যাটাগরি পেজে প্রতিটা প্রোডাক্টের কার্ড (ছবি, নাম, দাম, সাইজ, কার্ট
   বাটন, Send Message বাটন) এই ফাংশন থেকেই তৈরি হয়।

   এখানে দুইটা মোড আছে:
   - detailMode = true  → বড় ডিটেইল কার্ড (Add to Cart লেখা সহ, Order Now,
     Message Us — এই তিনটা বাটন)
   - detailMode = false → সাধারণ গ্রিড কার্ড (নিচে "কার্ট বাটন" কমেন্ট দ্রষ্টব্য)

   👉 কার্ট আইকন-বাটন ও "Send Message" বাটনের HTML নিচে খুঁজে নিন —
      কমেন্ট "কার্ট বাটন + Send Message এখানে" লেখা জায়গাটায়।
   ============================================================================ */
function buildProductCard(p, idx, waLink, detailMode, categoryKey, allProducts) {
  var defaultType = getDefaultProductType(p, categoryKey);
  var listingAmount = listingCardPrice(p);
  var productPrice = detailMode
    ? resolveProductPrice(p, categoryKey, defaultType)
    : listingAmount;
  var imgFallback = getCategoryFallbackImage(categoryKey || "");
  var priceText = detailMode ? optionPriceHtml(p, defaultType, productPrice) : formatCardPriceText(p);
  var fabricText = escapeHtml(displayFabricLabel(p.fabric, detailMode ? "Dubai Cherry" : "Premium Georgette"));
  var isAbaya = typeof isAbayaProduct === "function" && isAbayaProduct(p, categoryKey);
  var isTwoPiece = typeof isTwoPieceProduct === "function" && isTwoPieceProduct(p, categoryKey);
  var abayaCfg = isAbaya && typeof getAbayaSizeConfig === "function" ? getAbayaSizeConfig(p) : null;
  var twoPieceCfg = isTwoPiece && typeof getTwoPieceSizeConfig === "function" ? getTwoPieceSizeConfig(p) : null;
  var sizes =
    isAbaya && abayaCfg
      ? abayaCfg.lengthSizes.slice()
      : isTwoPiece && twoPieceCfg
        ? twoPieceCfg.lengthSizes.slice()
      : Array.isArray(p.sizes) && p.sizes.length
        ? p.sizes
        : detailMode
          ? ["Free Size"]
          : ["Free Size"];
  var sizeOptions = sizes
    .map(function (s, i) {
      var label =
        isAbaya && typeof formatSizeLabel === "function"
          ? formatSizeLabel(s)
          : isTwoPiece
            ? s
          : s;
      return "<option value='" + escapeHtml(s) + "'" + (i === 0 ? " selected" : "") + ">" + escapeHtml(label) + "</option>";
    })
    .join("");

  var colorAttr = p.color ? " data-color='" + escapeHtml(p.color) + "'" : "";
  var stock = productStockStatus(p);
  var waOrderText = encodeURIComponent(
    productCardWhatsAppOrderText(p, productPrice, resolveCardImageSrc(p))
  );
  // Grid-card category label + colour dots: "ABAYA · 3 COLORS" above the name,
  // small round swatches below it. Only shown when there is more than one saved colour.
  var gridCatLabel = escapeHtml(pqvCategoryName(categoryKey));
  // Once colours have their own photos, a colour without one gets no dot here: tapping it could only show another
  // colour's dress. It can still be chosen on the product page, which says that its photo is missing.
  var gridColorVariants = getProductColorVariants(p);
  var gridWithPhoto = gridColorVariants.filter(function (row) { return !!row.image; });
  if (gridWithPhoto.length) gridColorVariants = gridWithPhoto;
  // Up to 6 colours fit in one row; with more, 5 are shown and "+N" opens the rest (the row then slides sideways).
  var GRID_COLOR_DOTS_MAX = gridColorVariants.length > 6 ? 5 : 6;
  var gridColorDotsHtml = "";
  if (gridColorVariants.length > 1) {
    var gridShownColor = -1;
    gridColorVariants.forEach(function (row, i) {
      if (gridShownColor < 0 && row.image && pqvSamePhoto(row.image, resolveCardImageSrc(p))) gridShownColor = i;
    });
    gridColorDotsHtml =
      '<div class="card-color-dots" role="group" aria-label="Colors">' +
      gridColorVariants
        .map(function (row, i) {
          var label = row.colorLabel || row.color || "";
          var bg = pqvSwatchBg(label, row.image);
          return (
            '<button type="button" class="card-color-dot' + (i === gridShownColor ? " is-active" : "") + '"' +
            (i >= GRID_COLOR_DOTS_MAX ? " hidden" : "") +
            ' data-card-color="' + escapeHtml(row.color || "") + '"' +
            // No photo of its own: the card goes back to the product's main photo.
            ' data-card-photo="' + escapeHtml(i === gridShownColor ? "" : row.image || "") + '"' +
            ' aria-pressed="' + (i === gridShownColor ? "true" : "false") + '" aria-label="' + escapeHtml(label) + '"' +
            (bg ? ' style="--sw:' + escapeHtml(bg) + '"' : "") +
            (label ? ' title="' + escapeHtml(label) + '"' : "") +
            "></button>"
          );
        })
        .join("") +
      (gridColorVariants.length > GRID_COLOR_DOTS_MAX
        ? '<button type="button" class="card-color-more" aria-label="Show all colors">+' + (gridColorVariants.length - GRID_COLOR_DOTS_MAX) + "</button>"
        : "") +
      "</div>";
  }

  if (detailMode) {
    return (
      '<article class="premium-card premium-card-detail' +
      (stock.inStock ? "" : " is-oos") +
      '" data-product-idx="' +
      idx +
      '" data-price="' +
      productPrice +
      '"' +
      colorAttr +
      ">" +
      '<div class="detail-media">' +
      stockImageBadgeHtml(p) +
      wrapProductImageLink(
        '<img src="' +
          escapeHtml(resolveCardImageSrc(p)) +
          '" alt="' +
          escapeHtml(p.name) +
          '" loading="lazy" decoding="async" onerror="this.onerror=null;this.src=\'' +
          imgFallback.replace(/'/g, "\\'") +
          '\'">',
        p
      ) +
      "</div>" +
      '<div class="detail-content">' +
      "<h3>" +
      escapeHtml(p.name) +
      "</h3>" +
      '<p class="detail-price">' +
      priceText +
      "</p>" +
      buildDetailSpecsBlock(p, fabricText, sizeOptions, idx, categoryKey) +
      buildShopCardQtyStepper(idx, 1, getShopCartQtyForProduct(p) > 0) +
      '<div class="detail-actions">' +
      '<button type="button" class="msg-btn btn-add-cart" data-product-idx="' +
      idx +
      '" data-action="add"' +
      (stock.inStock ? "" : " disabled") +
      ">" +
      escapeHtml(stock.buttonLabel) +
      "</button>" +
'<button type="button" class="msg-btn btn-buy-now" data-product-idx="' +
idx +
'" data-action="buy-now"' +
(stock.inStock ? "" : " disabled") +
">" +
maShopBagIcon(16) +
'<span lang="en">Order Now</span></button>' +
"<a href='" +
waLink +
"?text=" +
waOrderText +
"' target='_blank' rel='noopener' class='msg-btn btn-msg'>Message Us</a>" +
"</div>" +
"</div>" +
"</article>"
);
}
  var cartQty = getShopCartQtyForProduct(p);
  var inCart = cartQty > 0;
  return (
    '<article class="card premium-card' +
    (inCart ? " in-cart" : "") +
    (stock.inStock ? "" : " is-oos") +
    '" data-product-idx="' +
    idx +
    '" data-price="' +
    productPrice +
    '"' +
    colorAttr +
    ">" +
    buildCardImageBlock(p, idx, categoryKey, allProducts) +
    '<div class="card-foot">' +
    '<div class="card-meta">' +
    (gridCatLabel
      ? '<div class="card-cat-row"><span class="card-cat" lang="en">' +
        gridCatLabel +
        "</span>" +
        (gridColorVariants.length > 1
          ? '<span class="card-color-count">' + gridColorVariants.length + " COLORS</span>"
          : "") +
        "</div>"
      : "") +
    '<a href="/product/' + encodeURIComponent(p.id) + '" class="card-title-btn" data-product-idx="' +
    idx +
    '"><span class="card-title-text" lang="en">' +
    escapeHtml(p.name) +
    "</span></a>" +
    gridColorDotsHtml +
    "</div>" +
    "<select class='card-size-select card-size-mobile' data-size-idx='" +
    idx +
    "' aria-hidden='true' tabindex='-1'>" +
    sizeOptions +
    "</select>" +
    // Single order button: straight to the same on-site quick-view / popup checkout
    // the old "অর্ডার করুন" button opened — only the separate "Add to Cart" button is gone.
    // 📝 এখানে কোয়ান্টিটি স্টেপার (+/-) বসানো হয় না ইচ্ছাকৃতভাবে — গ্রিড
    // কার্ডে সেটা shop-page.css দিয়ে সবসময় display:none করা থাকে (শুধু
    // quick-view/ডিটেইল পেজে দেখানো হয়)। আগে এখানেও stepper-এর HTML
    // বসানো হতো, যার ফলে পেজ রিফ্রেশ করলে CSS লোড হওয়ার আগের এক ঝলকের
    // জন্য stepper দেখা যেত, তারপর CSS লোড হলে হঠাৎ অদৃশ্য হয়ে যেত (এটাই
    // "রিফ্রেশ দিলে পরিমাণ দেখা যায় আবার নাই হয়ে যায়" সমস্যার কারণ ছিল)।
    '<div class="card-bottom-row">' +
    '<span class="card-price">' +
    priceText +
    "</span>" +
    // In stock: straight to the product page (size/colour, then the order button there). Sold out: ask in the live chat.
    (stock.inStock
      ? '<a class="card-cta" href="/product/' + encodeURIComponent(p.id) + '"><span lang="bn">অর্ডার করুন</span></a>'
      : '<button type="button" class="card-cta card-chat"' + maChatProductAttrs(p, pqvCategoryName(categoryKey)) + "><span lang='bn'>💬 চ্যাটে জানুন</span></button>") +
"</div></div></article>"
);

}
/* ----------------------------------------------------------------------
   SECTION 13: URL / ক্যাটাগরি কী রাউটিং হেল্পার
   URL থেকে সার্চ কোয়েরি, ক্যাটাগরি কী বের করা, লিংক ঠিক করা ইত্যাদি।
   ---------------------------------------------------------------------- */
function getPageSearchQuery() {
  try {
    return (new URLSearchParams(window.location.search).get("q") || "").trim();
  } catch (e) {
    return "";
  }
}
function getPageTagQuery() {
  try {
    return (new URLSearchParams(window.location.search).get("tag") || "").trim().slice(0, 60);
  } catch (e) {
    return "";
  }
}
function normalizeCategoryHrefPath(href) {
  if (!href) return "";
  try {
    if (href.indexOf("http") === 0 || href.indexOf("//") === 0) {
      var u = new URL(href, window.location.href);
      if (u.origin !== window.location.origin) return "";
      href = u.pathname;
    }
  } catch (urlErr) {}
  var path = String(href).split("?")[0].split("#")[0].replace(/\\/g, "/");
  if (/^[A-Za-z]:/.test(path)) path = path.replace(/^[A-Za-z]:[/\\]+/, "");
  path = path.replace(/^\.\//, "");
  if (path.charAt(0) !== "/") path = "/" + path;
  if (/\.html?$/i.test(path)) {
    path = path.replace(/\.html?$/i, "");
    if (!path) path = "/";
  }
  return path.toLowerCase();
}
function resolveCategoryKeyFromHref(href) {
  var path = normalizeCategoryHrefPath(href);
  if (!path || path === "/category" || path === "/") return null;
  var nav = getCategoryNavList();
  var i;
  for (i = 0; i < nav.length; i++) {
    var c = nav[i];
    var candidates = [
      c.href,
      "/" + c.key,
      c.key + ".html",
      "/" + c.key + ".html"
    ];
    for (var j = 0; j < candidates.length; j++) {
      if (normalizeCategoryHrefPath(candidates[j]) === path) return c.key;
    }
  }
  var slug = path.replace(/^\//, "");
  if (window.CATEGORY_PRODUCTS && Object.prototype.hasOwnProperty.call(window.CATEGORY_PRODUCTS, slug)) {
    return slug;
  }
  return null;
}
function isSpaShopCategoryKey(key) {
  if (!key || key === "video") return false;
  return !!(window.CATEGORY_PRODUCTS && Object.prototype.hasOwnProperty.call(window.CATEGORY_PRODUCTS, key));
}
function getCategoryPageUrl(key) {
  var nav = getCategoryNavList();
  var i;
  for (i = 0; i < nav.length; i++) {
    if (nav[i].key === key) return shopHref(nav[i].href || "/" + key);
  }
  return shopHref("/" + key);
}
function updateCategoryDocumentTitle(key) {
  if (document.documentElement.hasAttribute('data-product-id')) return;
  var meta = (window.CATEGORY_META || {})[key];
  document.title = meta && meta.title ? meta.title + " Collection | Muslim Abaya" : "Muslim Abaya";
}
function collectCategoryViewData(categoryKey) {
  var allProducts = window.CATEGORY_PRODUCTS || {};
  var categoryMeta = window.CATEGORY_META || {};
  var searchQ = getPageSearchQuery();
  var tagQ = getPageTagQuery();
  var products;

  if (tagQ && window.maSearch) {
    products = window.maSearch.collectProductsByTag(allProducts, tagQ);
    if (categoryKey) products = products.filter(function (p) { return (allProducts[categoryKey] || []).indexOf(p) !== -1; });
    searchQ = "";
  } else if (searchQ && window.maSearch) {
    if (categoryKey) {
      products = window.maSearch.collectProductsInCategory(allProducts, categoryKey, searchQ, categoryMeta);
    } else {
      products = window.maSearch.collectProducts(allProducts, searchQ, categoryMeta);
    }
  } else {
    products = categoryKey ? (allProducts[categoryKey] || []).slice() : getAllCategoryProducts();
    if (!categoryKey && window.maCatalog && window.maCatalog.newestUploadsFirst) products = window.maCatalog.newestUploadsFirst(products);
  }
  // WooCommerce "Catalog visibility": Shop only / Search results only / Hidden.
  if (window.maCatalog && typeof window.maCatalog.listable === "function") {
    var listWhere = (searchQ || tagQ) ? "search" : "shop";
    var pageProductId = document.documentElement.getAttribute("data-product-id") || "";
    products = products.filter(function (p) { return window.maCatalog.listable(p, listWhere, { ignoreStock: true }) || (pageProductId && String(p.id) === pageProductId); });
  }
  var title = tagQ
    ? 'Tag: ' + tagQ
    : searchQ
    ? 'Search: "' + searchQ + '"'
    : (categoryKey ? ((categoryMeta[categoryKey] && categoryMeta[categoryKey].title) || categoryKey.toUpperCase()) : "All Categories");
  var waLink = (window.SITE_MEDIA && window.SITE_MEDIA.whatsappOrderLink) || "https://wa.me/8801551642683";
  var breadcrumb = (searchQ || tagQ)
    ? "<nav class='shop-breadcrumb' aria-label='Breadcrumb'>" +
      "<a href='" + escapeHtml(shopHref("/")) + "'>Home</a><span>&rsaquo;</span><strong>" + (tagQ ? "Tag" : "Search") + "</strong><span>&rsaquo;</span><strong>" +
      escapeHtml(tagQ || searchQ) +
      "</strong></nav>"
    : "<nav class='shop-breadcrumb' aria-label='Breadcrumb'>" +
      "<a href='" + escapeHtml(shopHref("/")) + "'>Home</a><span>&rsaquo;</span><a href='" +
      escapeHtml(shopHref("/category")) + "'>Category</a><span>&rsaquo;</span><strong>" +
      escapeHtml(title) +
      "</strong></nav>";
  return {
    products: products,
    title: title,
    categoryKey: categoryKey,
    searchQ: searchQ,
    waLink: waLink,
    breadcrumb: breadcrumb,
    detailMode: false
  };
}
/* ----------------------------------------------------------------------
   SECTION 14: ক্যাটাগরি পেজ কন্ট্রোল বাইন্ডিং
   ফিল্টার প্যানেল খোলা/বন্ধ, সর্ট ড্রপডাউন, প্রাইস স্লাইডার, কালার
   চেকবক্স — এসবের ইভেন্ট এখানে বাইন্ড হয়।
   ---------------------------------------------------------------------- */
function bindShopCategoryControls(root, products) {
  if (!root || !products || !products.length) {
    syncShopCartBadge();
    return;
  }
  var filterState = { colors: [], sizes: [], categories: [], availability: [], priceMin: null, priceMax: null };
  var filterApplyFrame = null;
  var filterBindingEpoch = (root.__maCategoryFilterEpoch || 0) + 1;
  root.__maCategoryFilterEpoch = filterBindingEpoch;
  function scheduleFilterApply() {
    if (filterApplyFrame !== null) return;
    var run = function () {
      filterApplyFrame = null;
      if (root.__maCategoryFilterEpoch !== filterBindingEpoch) return;
      applyFilters();
    };
    if (typeof window.requestAnimationFrame === "function") {
      filterApplyFrame = window.requestAnimationFrame(run);
    } else {
      filterApplyFrame = window.setTimeout(run, 16);
    }
  }
  function applyFilters() {
    var grid = root.querySelector("#productGrid");
    var countEl = root.querySelector("#shopCount");
    if (!grid) return;
    var cardsEls = grid.querySelectorAll(".premium-card");
    var visible = 0;
    cardsEls.forEach(function (card) {
      var idx = parseInt(card.getAttribute("data-product-idx"), 10);
      var p = products[idx];
      if (!p) return;
      var price = parseInt(p.price, 10) || 550;
      var show = true;
      if (filterState.colors.length) {
        var productColorKeys = getProductColorFilterEntries(p).map(function (entry) { return entry.key; });
        if (!filterState.colors.some(function (key) { return productColorKeys.indexOf(key) !== -1; })) show = false;
      }
      if (filterState.sizes.length) {
        var productSizes = Array.isArray(p.sizes) ? p.sizes.map(String) : [];
        if (!filterState.sizes.some(function (size) { return productSizes.indexOf(size) !== -1; })) show = false;
      }
      if (filterState.categories.length && filterState.categories.indexOf(String(p.category || "")) === -1) show = false;
      if (filterState.availability.length) {
        var inStock = productIsInStock(p);
        if (filterState.availability.length === 1 && ((filterState.availability[0] === "in-stock") !== inStock)) show = false;
      }
      if (filterState.priceMin !== null && price < filterState.priceMin) show = false;
      if (filterState.priceMax !== null && price > filterState.priceMax) show = false;
      card.classList.toggle("is-hidden", !show);
      // Store setting "Hide out-of-stock products": sold-out cards are hidden by CSS, not counted here.
      if (show && !(document.documentElement.classList.contains("ma-hide-oos") && card.classList.contains("is-oos"))) visible++;
    });
  if (countEl) countEl.textContent = visible + " items";
  var empty = grid.querySelector(".filter-empty-dynamic");
  if (empty) empty.remove();
  if (visible === 0) {
  var el = document.createElement("p");
  el.className = "filter-empty filter-empty-dynamic";
  el.textContent = "No products found for this filter.";
  grid.appendChild(el);
    }
  }
  function updatePriceTrack(event) {
    var minInput = root.querySelector("#priceMin");
    var maxInput = root.querySelector("#priceMax");
    var fill = root.querySelector("#priceTrackFill");
    if (!minInput || !maxInput || !fill) return;

    var min = parseInt(minInput.min, 10);
    var max = parseInt(minInput.max, 10);
    var lo = parseInt(minInput.value, 10);
    var hi = parseInt(maxInput.value, 10);

    if (lo > hi) {
      var t = lo;
      lo = hi;
      hi = t;
      minInput.value = lo;
      maxInput.value = hi;
    }
    filterState.priceMin = lo;
    filterState.priceMax = hi;
    var minLbl = root.querySelector("#priceMinLabel");
    var maxLbl = root.querySelector("#priceMaxLabel");
    if (minLbl) minLbl.textContent = String(lo);
    if (maxLbl) maxLbl.textContent = String(hi);
    var range = max - min || 1;
    fill.style.left = ((lo - min) / range) * 100 + "%";
    fill.style.width = ((hi - lo) / range) * 100 + "%";
    if (event && event.type === "input") scheduleFilterApply();
    else applyFilters();
  }
  var priceMin = root.querySelector("#priceMin");
  var priceMax = root.querySelector("#priceMax");
  if (priceMin) priceMin.addEventListener("input", updatePriceTrack);
  if (priceMax) priceMax.addEventListener("input", updatePriceTrack);
  updatePriceTrack();
  var colorFilterWrap = root.querySelector("#colorFilters");
  if (colorFilterWrap) {
    colorFilterWrap.addEventListener("change", function (ev) {
      if (!ev.target.classList.contains("color-filter-check")) return;
      filterState.colors = [];
      colorFilterWrap.querySelectorAll(".color-filter-check:checked").forEach(function (cb) {
        filterState.colors.push(cb.value);
      });
      scheduleFilterApply();
    });
  }
  function bindCheckboxFilter(id, className, stateKey) {
    var wrap = root.querySelector(id);
    if (!wrap) return;
    wrap.addEventListener("change", function (ev) {
      if (!ev.target.classList.contains(className)) return;
      filterState[stateKey] = Array.prototype.slice.call(wrap.querySelectorAll("." + className + ":checked")).map(function (cb) { return cb.value; });
      scheduleFilterApply();
    });
  }
  bindCheckboxFilter("#sizeFilters", "size-filter-check", "sizes");
  bindCheckboxFilter("#categoryFilters", "category-filter-check", "categories");
  bindCheckboxFilter("#availabilityFilters", "availability-filter-check", "availability");
  var resetButton = root.querySelector("#shopFilterReset");
  if (resetButton) {
    resetButton.addEventListener("click", function () {
      root.querySelectorAll(".color-filter-check, .size-filter-check, .category-filter-check, .availability-filter-check").forEach(function (cb) { cb.checked = false; });
      if (priceMin) priceMin.value = priceMin.min;
      if (priceMax) priceMax.value = priceMax.max;
      filterState.colors = [];
      filterState.sizes = [];
      filterState.categories = [];
      filterState.availability = [];
      updatePriceTrack({ type: "input" });
    });
  }
  syncShopCartBadge();
  refreshShopCardsAfterCartChange();
  if (!root.dataset.shopDrawerWired) {
    root.dataset.shopDrawerWired = "1";
    // Keeps the switch's ON/OFF text, aria-pressed and knob position correct for the current
    // breakpoint. Called after every toggle, and again if the viewport crosses 961px without a
    // click (e.g. rotating a tablet, or resizing a desktop window), via the matchMedia listener below.
    function syncFilterSwitchVisual(open) {
      var openBtn = root.querySelector("#shopFilterOpen");
      if (!openBtn) return;
      // On a phone, "open" is the drawer showing. On desktop the same click instead hides the
      // always-visible sidebar column (see the CSS), so the switch reads the opposite way there.
      var isDesktop = window.matchMedia("(min-width: 961px)").matches;
      var visible = isDesktop ? !open : open;
      openBtn.setAttribute("aria-pressed", visible ? "true" : "false");
      var stateEl = openBtn.querySelector(".shop-filter-switch-state");
      if (stateEl) stateEl.textContent = visible ? "ON" : "OFF";
      var switchEl = openBtn.querySelector(".shop-filter-switch");
      if (switchEl) switchEl.classList.toggle("is-off", !visible);
    }
    function setFilterDrawer(open) {
      var panel = root.querySelector("#shopFilterPanel");
      var backdrop = root.querySelector("#shopFilterBackdrop");
      var openBtn = root.querySelector("#shopFilterOpen");
      if (!panel) return;
      document.body.classList.toggle("shop-filter-open", open);
      panel.classList.toggle("is-open", open);
      if (backdrop) {
        backdrop.hidden = !open;
        backdrop.classList.toggle("is-visible", open);
      }
      if (openBtn) {
        openBtn.setAttribute("aria-expanded", open ? "true" : "false");
      }
      syncFilterSwitchVisual(open);
    }
    if (window.matchMedia) {
      var shopFilterBreakpoint = window.matchMedia("(min-width: 961px)");
      var onShopFilterBreakpointChange = function () {
        syncFilterSwitchVisual(document.body.classList.contains("shop-filter-open"));
      };
      if (typeof shopFilterBreakpoint.addEventListener === "function") {
        shopFilterBreakpoint.addEventListener("change", onShopFilterBreakpointChange);
      } else if (typeof shopFilterBreakpoint.addListener === "function") {
        // Older Safari/WebView fallback.
        shopFilterBreakpoint.addListener(onShopFilterBreakpointChange);
      }
    }
    // Delegated on `root` (the persistent #list container) rather than on the individual
    // buttons/panel, because a category switch (softSwitchShopCategory) or a second boot render
    // replaces #shopFilterOpen/#shopFilterPanel/#shopFilterBackdrop with fresh elements — a
    // listener bound directly to those would be left on the orphaned old node. `root` itself is
    // never replaced, only its contents, so this keeps working across re-renders.
    root.addEventListener("click", function (ev) {
      if (ev.target.closest("#shopFilterOpen")) {
        setFilterDrawer(!document.body.classList.contains("shop-filter-open"));
        return;
      }
      if (ev.target.closest("#shopFilterClose")) {
        setFilterDrawer(false);
        return;
      }
      if (ev.target.closest("#shopFilterBackdrop")) {
        setFilterDrawer(false);
        return;
      }
      if (!ev.target.closest("#shopFilterPanel")) return;
      var sectionToggle = ev.target.closest("[data-filter-toggle]");
      if (sectionToggle) {
        var section = sectionToggle.closest(".sidebar-filter");
        if (section) {
          var collapsed = section.classList.toggle("is-collapsed");
          sectionToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
        }
        return;
      }
      var productLink = ev.target.closest(".sidebar-product-link");
      if (productLink) {
        ev.preventDefault();
        var idx = parseInt(productLink.getAttribute("data-idx"), 10);
        if (!isNaN(idx) && typeof window.openProductQuickView === "function") {
          window.openProductQuickView(idx);
        }
        if (window.matchMedia("(max-width: 960px)").matches) {
          setFilterDrawer(false);
        }
        return;
      }
      if (ev.target.closest(".color-filter-option, .sidebar-cat-link")) {
        if (window.matchMedia("(max-width: 960px)").matches) {
          setFilterDrawer(false);
        }
      }
    });
  }
  var sortSelect = root.querySelector("#shopSort");
  if (sortSelect && !sortSelect.dataset.sortWired) {
    sortSelect.dataset.sortWired = "1";
    sortSelect.addEventListener("change", function () {
      var grid = root.querySelector("#productGrid");
      if (!grid) return;
      var productList = shopCartCtx.products || [];
      var cards = Array.prototype.slice.call(grid.querySelectorAll(".premium-card:not(.premium-card-detail)"));
      var mode = sortSelect.value;
      cards.sort(function (a, b) {
        var ia = parseInt(a.getAttribute("data-product-idx"), 10);
        var ib = parseInt(b.getAttribute("data-product-idx"), 10);
        var pa = productList[ia];
        var pb = productList[ib];
        if (!pa || !pb) return 0;
        if (mode === "price-asc") {
          return (parseInt(pa.price, 10) || 0) - (parseInt(pb.price, 10) || 0);
        }
        if (mode === "price-desc") {
          return (parseInt(pb.price, 10) || 0) - (parseInt(pa.price, 10) || 0);
        }
        if (mode === "name-asc") {
          return String(pa.name || "").localeCompare(String(pb.name || ""));
        }
        if (mode === "newest") {
          if (window.maCatalog && window.maCatalog.addedTime) return window.maCatalog.addedTime(pb) - window.maCatalog.addedTime(pa) || ia - ib;
          return String(pb.dateAdded || "").localeCompare(String(pa.dateAdded || "")) || ia - ib;
        }
        return ia - ib;
      });
      cards.forEach(function (card) {
        grid.appendChild(card);
      });
    });
  }
}
/* ----------------------------------------------------------------------
   SECTION 15: SPA নেভিগেশন
   মেনুতে ক্যাটাগরিতে ক্লিক করলে পুরো পেজ রিলোড না করে শুধু কন্টেন্ট
   বদলে দেওয়ার লজিক (URL-ও আপডেট হয়, browser back/forward কাজ করে)।
   ---------------------------------------------------------------------- */
/* Category introduction + questions & answers written into this page's HTML by the SEO Manager
   (scripts/build-seo-settings.mjs). The introduction goes under the category heading and the questions
   under the products, inside the product column; both are shown
   only while the category they were written for is on screen (menu clicks switch categories in place). */
var maCatContent = null;
function syncCategoryContent(categoryKey, root) {
  try {
    if (!maCatContent) maCatContent = { intro: document.getElementById("maCatIntro"), faq: document.getElementById("maCatFaq") };
    var intro = maCatContent.intro, faq = maCatContent.faq;
    var show = function (el) { return !!el && el.getAttribute("data-cat") === String(categoryKey || ""); };
    if (intro) {
      var top = root && root.querySelector(".shop-top");
      if (top && top.nextSibling !== intro) top.parentNode.insertBefore(intro, top.nextSibling);
      intro.hidden = !show(intro);
    }
    if (faq) {
      var main = root && root.querySelector(".shop-main");
      if (main && main.lastChild !== faq) main.appendChild(faq);
      faq.hidden = !show(faq);
    }
  } catch (e) {}
}
function softSwitchShopCategory(categoryKey) {
  ensureCategoryStyles();
  var root = document.getElementById("list");
  if (!root || !root.querySelector(".shop-layout")) {
    renderCategory(categoryKey);
    return;
  }
  var view = collectCategoryViewData(categoryKey);
  if (categoryKey && !view.searchQ && !view.products.length) {
    renderCategory(categoryKey);
    return;
  }
  root.classList.add("shop-cat-switching");
  var crumbs = shopBreadcrumbVariants(view.breadcrumb);
  var mob = root.querySelector(".shop-breadcrumb--mobile");
  var desk = root.querySelector(".shop-breadcrumb--desktop");
  if (mob) mob.outerHTML = crumbs.mobile;
  if (desk) desk.outerHTML = crumbs.desktop;
  var oldBanner = root.querySelector(".cat-banner"), oldChips = root.querySelector(".cat-chips");
  if (oldBanner || oldChips) {
    var chipScroll = oldChips && oldChips.querySelector(".cat-chips-row") ? oldChips.querySelector(".cat-chips-row").scrollLeft : 0;
    var holder = document.createElement("div");
    holder.innerHTML = categoryBannerHtml(categoryKey, view.title, view.searchQ);
    if (oldChips) oldChips.remove();
    if (oldBanner) oldBanner.replaceWith.apply(oldBanner, Array.prototype.slice.call(holder.childNodes));
    var row = root.querySelector(".cat-chips-row");
    if (row) row.scrollLeft = chipScroll;
  }
  var panel = root.querySelector("#shopFilterPanel");
  if (panel) {
    var sidebar = buildShopSidebar(view.searchQ ? "" : categoryKey, view.products);
    var sidebarHtml = sidebar.replace(
      "class='shop-sidebar'",
      "class='shop-sidebar' id='shopFilterPanel'"
    );
    panel.outerHTML = sidebarHtml;
    fixShopPageLinks(root);
  }
  var titleEl = root.querySelector(".shop-title");
  var countEl = root.querySelector("#shopCount");
  var grid = root.querySelector("#productGrid");
  if (titleEl) titleEl.textContent = view.title;
  if (countEl) countEl.textContent = view.products.length + " items";
  if (grid) {
    var cards = view.products
      .map(function (p, idx) {
        return buildProductCard(
          p,
          idx,
          view.waLink,
          view.detailMode,
          categoryKey,
          view.products
        );
      })
      .join("");
    grid.innerHTML =
  cards ||
  "<p class='filter-empty'>" +
    (view.searchQ
      ? 'No products found for "' + escapeHtml(view.searchQ) + '". Try another keyword or browse categories.'
      : "No products have been added to this category yet.") +
    "</p>";
    grid.className = "product-grid" + (view.detailMode ? " product-grid-detail" : "");
  }
  var sortSelect = root.querySelector("#shopSort");
  if (sortSelect) sortSelect.value = "default";
  setShopCategoryKey(categoryKey);
  updateCategoryDocumentTitle(categoryKey);
  shopCartCtx.root = root;
  shopCartCtx.products = view.products;
  try {
    bindShopCategoryControls(root, view.products);
  } catch (switchErr) {
    if (typeof console !== "undefined" && console.error) {
      console.error("softSwitchShopCategory failed:", switchErr);
    }
  }
  syncCategoryContent(categoryKey, root);
  markCategoryReady();
  if (typeof window.syncSiteHeaderOffset === "function") window.syncSiteHeaderOffset();
  window.requestAnimationFrame(function () {
    root.classList.remove("shop-cat-switching");
  });
}
function navigateShopCategory(categoryKey, href, replaceState) {
  if (!categoryKey || !isSpaShopCategoryKey(categoryKey)) return false;
  var current = getShopCategoryKey();
  if (current === categoryKey && !replaceState) return true;
  var url = href || getCategoryPageUrl(categoryKey);
  var state = { maShopCategory: categoryKey };
  if (replaceState) {
    history.replaceState(state, "", url);
  } else {
    history.pushState(state, "", url);
  }
  softSwitchShopCategory(categoryKey);
  return true;
}
function initShopCategorySpaNav() {
  // Product pages must navigate to collection pages with their own HTML SEO.
  if (document.documentElement.hasAttribute('data-product-id')) return;
  if (window.__shopCategorySpaInit) return;
  window.__shopCategorySpaInit = true;
  document.addEventListener("click", function (e) {
    if (!getShopCategoryKey()) return;
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var link = e.target.closest(".sidebar-cat-link, .desktop-menu a, #mobileMenuPanel a, .cat-chip[href]");
    if (!link) return;
    var key = resolveCategoryKeyFromHref(link.getAttribute("href"));
    if (!key || !isSpaShopCategoryKey(key)) return;
    e.preventDefault();
    if (key === getShopCategoryKey()) return;
    if (typeof window.toggleAbayaMenu === "function") {
      var menu = document.getElementById("mobileMenuPanel");
      if (menu && menu.classList.contains("active")) window.toggleAbayaMenu();
    }
    navigateShopCategory(key, link.getAttribute("href"));
  });
  window.addEventListener("popstate", function () {
    if (!getShopCategoryKey()) return;
    var key = resolveCategoryKeyFromHref(window.location.pathname);
    if (key && isSpaShopCategoryKey(key)) {
      setShopCategoryKey(key);
      updateCategoryDocumentTitle(key);
      softSwitchShopCategory(key);
    }
  });
  var bootKey = getShopCategoryKey();
  if (bootKey && history.replaceState) {
    history.replaceState({ maShopCategory: bootKey }, "", window.location.href);
  }
}
/* ============================================================================
   SECTION 16 ★: ক্যাটাগরি পেজ রেন্ডার
   পেজ লোড হলে এখান থেকেই সব শুরু হয়: সাইডবার + কার্ড গ্রিড বসানো,
   breadcrumb বসানো, ইভেন্ট বাইন্ড করা।
   ============================================================================ */
function renderAllCategories() {
  var root = document.getElementById("list");
  if (!root) return;
  var searchQ = getPageSearchQuery() || getPageTagQuery();
  if (searchQ && window.maSearch) {
    renderCategory("");
    return;
  }
  // The photo hub is shown only for a plain /category visit. Any other query (all=1, search, tag,
  // filters, sort) keeps the full product list; ad/tracking parameters do not count.
  var showAll = false;
  try {
    new URLSearchParams(window.location.search).forEach(function (v, k) {
      if (!/^(utm_[a-z_]+|fbclid|gclid|ttclid|msclkid|ref)$/i.test(k)) showAll = true;
    });
  } catch (e) {}
  if (showAll) {
    renderCategory("");
    return;
  }
  renderCollectionHub(root);
  return;
  /* Legacy category tile hub retained below for rollback/reference. */
  root.className = "cat-hub-page";
  if (typeof window.syncCatalogFromSections === "function") {
    window.syncCatalogFromSections();
  }
  var nav = window.CATEGORY_NAV || [];
  var tiles = nav.map(function (c) {
    var img = getCategoryHubImage(c.key) || c.image || "images/Baby-Pink-Floral-Print.jpeg";
    return (
      "<a class='cat-hub-item' href='" +
      escapeHtml(shopHref(c.href || "#")) +
      "'>" +
      "<div class='cat-hub-circle'><img src='" +
      img +
      "' alt='" +
      escapeHtml(c.label) +
      "' loading='lazy' decoding='async' onerror=\"this.onerror=null;this.src='images/Baby-Pink-Floral-Print.jpeg'\"></div>" +
      "<span class='cat-hub-label'>" +
      escapeHtml(c.label) +
      "</span></a>"
  );
  }).join("");
  root.innerHTML =
    "<nav class='cat-hub-breadcrumb' aria-label='Breadcrumb'>" +
    "<a href='" + escapeHtml(shopHref("/")) + "'>Home</a><span>&rsaquo;</span><strong>All Categories</strong></nav>" +
    "<h1 class='cat-hub-title'>All Categories</h1>" +
    "<div class='cat-hub-grid'>" +
    tiles +
    "</div>";
  fixShopPageLinks(root);
  markCategoryReady();
}
function renderCategory(categoryKey) {
  ensureCategoryStyles();
  var root = document.getElementById("list");
  if (!root) {
    markCategoryReady();
    return;
  }
  root.className = "";
  var view = collectCategoryViewData(categoryKey);
  var products = view.products;
  var searchQ = view.searchQ;
  var title = view.title;
  var waLink = view.waLink;
  var breadcrumb = view.breadcrumb;
  var detailMode = view.detailMode;
  if (categoryKey && !searchQ && !products.length) {
    var soonTitle = title;
    var soonCrumb =
      "<nav class='shop-breadcrumb' aria-label='Breadcrumb'>" +
      "<a href='" +
      escapeHtml(shopHref("/")) +
      "'>Home</a><span>&rsaquo;</span><a href='" +
      escapeHtml(shopHref("/category")) +
      "'>Category</a><span>&rsaquo;</span><strong>" +
      escapeHtml(soonTitle) +
      "</strong></nav>";
    root.innerHTML =
      soonCrumb +
      "<div class='shop-empty-soon'>" +
  "<h1 class='shop-empty-soon-title'>" +
  escapeHtml(soonTitle) +
  "</h1>" +
  "<p class='shop-empty-soon-text'>Products in this category have not been set up yet. They will be added soon.</p>" +
  "<div class='shop-empty-soon-actions'>" +
  "<a class='shop-empty-soon-btn' href='" +
  escapeHtml(shopHref("/abaya")) +
  "'>View ABAYA</a>" +
  "<a class='shop-empty-soon-btn shop-empty-soon-btn--dark' href='" +
  escapeHtml(shopHref("/premium-two-piece")) +
  "'>PREMIUM TWO-PIECE</a>" +
  "</div></div>";
fixShopPageLinks(root);
markCategoryReady();
return;
  }
  var sidebar = buildShopSidebar(searchQ ? "" : categoryKey, products);
  var cards = products.map(function (p, idx) {
  return buildProductCard(p, idx, waLink, detailMode, categoryKey, products);
  }).join("");
  var sidebarHtml = sidebar.replace(
    "class='shop-sidebar'",
    "class='shop-sidebar' id='shopFilterPanel'"
  );
  var shopTitleTag = document.documentElement.hasAttribute('data-product-id') ? 'h2' : 'h1';
  var crumbs = shopBreadcrumbVariants(breadcrumb);
  var bannerHtml = categoryBannerHtml(categoryKey, title, searchQ);
  root.innerHTML =
  bannerHtml +
  crumbs.mobile +
    "<div class='shop-mobile-toolbar'>" +
    "<button type='button' class='shop-filter-open' id='shopFilterOpen' aria-pressed='true' aria-expanded='false' aria-controls='shopFilterPanel'>" +
    "<span class='shop-filter-switch'><span class='shop-filter-switch-state'>ON</span><span class='shop-filter-switch-knob'></span></span>" +
    "<span class='shop-filter-open-label'>Filter</span></button>" +
    "<label class='shop-sort-wrap'>Sort By" +
    "<select id='shopSort' class='shop-sort-select' aria-label='Sort products'>" +
    "<option value='default'>Default</option>" +
    "<option value='price-asc'>Price: Low to High</option>" +
    "<option value='price-desc'>Price: High to Low</option>" +
    "<option value='name-asc'>Name: A-Z</option>" +
    "<option value='newest'>Newest</option>" +
    "</select></label></div>" +
    "<div class='shop-filter-backdrop' id='shopFilterBackdrop' hidden></div>" +
    "<div class='shop-layout'>" +
    "<div class='shop-sidebar-col'>" + crumbs.desktop + sidebarHtml + "</div>" +
    "<section class='shop-main'>" +
    // The category name is the page's main heading; on a product page the product name is.
    "<div class='shop-top'><" + shopTitleTag + " class='shop-title'>" +
    escapeHtml(title) +
    "</" + shopTitleTag + "><span class='shop-count' id='shopCount' hidden>" +
    products.length +
   " items</span></div>" +
"<div class='product-grid" + (detailMode ? " product-grid-detail" : "") + "' id='productGrid'>" +
(cards ||
  "<p class='filter-empty'>" +
  (searchQ
    ? 'No products found for "' + escapeHtml(searchQ) + '". Try another keyword or browse categories.'
    : "No products have been added to this category yet.") +
  "</p>") +
"</div></section></div>" +
"";
  fixShopPageLinks(root);
  syncCategoryContent(categoryKey, root);
  shopCartCtx.root = root;
  shopCartCtx.products = products;
  if (!products.length) {
    markCategoryReady();
    syncShopCartBadge();
    initShopCategorySpaNav();
    return;
  }
  try {
    bindShopCategoryControls(root, products);
  } catch (renderErr) {
    if (typeof console !== "undefined" && console.error) {
      console.error("renderCategory failed:", renderErr);
    }
  } finally {
    markCategoryReady();
    initShopCategorySpaNav();
    if (typeof window.syncSiteHeaderOffset === "function") {
      window.syncSiteHeaderOffset();
    }
    try {
      openProductFromLocationHash();
    } catch (hashErr) {}
  }
}
function bootShopPage(run) {
  function start() {
    document.body.classList.add("shop-page");
    run();
    window.requestAnimationFrame(function () {
      if (typeof window.syncSiteHeaderOffset === "function") {
        window.syncSiteHeaderOffset();
      }
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
}
window.bootShopCategory = function (categoryKey) {
  bootShopPage(function () {
    renderCategory(categoryKey);
  });
};
window.bootAllCategories = function () {
  bootShopPage(function () {
    renderAllCategories();
  });
};
function refreshVisibleShopStockCards() {
  var grid = document.getElementById("productGrid");
  var products = shopCartCtx && shopCartCtx.products;
  if (!grid || !Array.isArray(products)) return;

  Array.prototype.forEach.call(grid.querySelectorAll(".premium-card[data-product-idx]"), function (card) {
    var index = parseInt(card.getAttribute("data-product-idx"), 10);
    var product = products[index];
    if (!product) return;

    var status = productStockStatus(product);
    card.classList.toggle("is-oos", !status.inStock);

    var saleBadge = card.querySelector(".product-sale-badge");
    var inStockBadge = card.querySelector(".product-instock-badge");
    if (saleBadge) {
      saleBadge.classList.toggle("product-soldout-badge", !status.inStock);
      saleBadge.textContent = status.inStock ? "Sale" : "Sold Out";
    }
    // Cards no longer show an "In Stock" badge; drop any left in older markup.
    if (inStockBadge) inStockBadge.remove();

    var addButton = card.querySelector(".muslim-abaya-btn-cart, .detail-actions .btn-add-cart");
    if (addButton) {
      addButton.disabled = !status.inStock;
      addButton.classList.toggle("is-oos", !status.inStock);
      addButton.setAttribute("aria-label", status.inStock ? "Add to Cart" : "Out of Stock");
      var label = addButton.querySelector("[data-cart-label]");
      if (label) label.textContent = status.inStock ? "Add to Cart" : "Out of Stock";
      else addButton.textContent = status.buttonLabel;
    }

    var buyButton = card.querySelector(".detail-actions .btn-buy-now");
    if (buyButton) buyButton.disabled = !status.inStock;

    var cta = card.querySelector(".card-cta:not([data-ma-chat-product])");
    if (cta) {
      cta.disabled = !status.inStock;
      var ctaLabel = cta.querySelector("[lang='bn']");
      if (ctaLabel) ctaLabel.textContent = status.inStock ? "অর্ডার করুন" : "Out of Stock";
    }
  });
}
/** Stock of one colour from its own rows ("navy" or "navy · 52"); null when that colour has no counted rows. */
function shopColorStockQty(product, color) {
  var variants = product && product.stockVariants && typeof product.stockVariants === "object" ? product.stockVariants : null;
  var key = String(color || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!variants || !key) return null;
  var found = false;
  var total = Object.keys(variants).reduce(function (sum, k) {
    var nk = String(k).replace(/\s+/g, " ").trim().toLowerCase();
    var row = variants[k];
    if ((nk === key || nk.indexOf(key + " \u00b7 ") === 0) && row && row.tracked === true) {
      found = true;
      return sum + Math.max(0, parseInt(row.available, 10) || 0);
    }
    return sum;
  }, 0);
  return found ? total : null;
}
/** Quick view: a colour whose rows are all 0 is marked sold out, and choosing it disables Add to Cart / Buy Now. */
function syncPqvColorStock(root) {
  var products = shopCartCtx && shopCartCtx.products;
  if (!root || !Array.isArray(products)) return;
  var btn = root.querySelector(".pqv-act-cart[data-product-idx]:not(.pqv-wholesale-add)");
  var product = btn && products[parseInt(btn.getAttribute("data-product-idx"), 10)];
  if (!product) return;
  var status = productStockStatus(product);
  var activeSoldOut = false;
  Array.prototype.forEach.call(root.querySelectorAll(".pqv-color-opt"), function (pill) {
    var qty = status.inStock ? shopColorStockQty(product, pill.getAttribute("data-color-value")) : null;
    var soldOut = qty === 0;
    pill.classList.toggle("is-soldout", soldOut);
    if (soldOut) pill.setAttribute("title", "Sold out in this color");
    else pill.removeAttribute("title");
    if (soldOut && pill.classList.contains("is-active")) activeSoldOut = true;
  });
  if (!status.inStock) return; // whole product out of stock: refreshOpenProductPanels already shows it
  var stockEl = root.querySelector(".pqv-stock");
  if (stockEl) {
    stockEl.classList.toggle("is-oos", activeSoldOut);
    stockEl.textContent = activeSoldOut ? "This color is sold out" : status.label;
  }
  btn.disabled = activeSoldOut;
  btn.textContent = activeSoldOut ? "Out of Stock" : status.buttonLabel;
  var buy = root.querySelector(".pqv-act-buy");
  if (buy) buy.disabled = activeSoldOut;
}
// The open product page / quick view follows live stock changes too (stock-sync runs after first paint).
function refreshOpenProductPanels() {
  var products = shopCartCtx && shopCartCtx.products;
  if (!Array.isArray(products)) return;
  Array.prototype.forEach.call(document.querySelectorAll(".pqv-muslim-abaya"), function (root) {
    var btn = root.querySelector(".pqv-act-cart[data-product-idx]:not(.pqv-wholesale-add)");
    var product = btn && products[parseInt(btn.getAttribute("data-product-idx"), 10)];
    if (!product) return;
    var status = productStockStatus(product);
    root.classList.toggle("pqv-is-oos", !status.inStock);
    var stockEl = root.querySelector(".pqv-stock");
    if (stockEl) { stockEl.classList.toggle("is-oos", !status.inStock); stockEl.textContent = status.label; }
    btn.disabled = !status.inStock;
    btn.textContent = status.buttonLabel;
    var buy = root.querySelector(".pqv-act-buy");
    if (buy) buy.disabled = !status.inStock;
    syncPqvColorStock(root);
    // A switched-off variation stays blocked when live stock refreshes (refreshPqvVariation).
    if (root.closest("[data-variation-off]") || root.querySelector("[data-variation-off]")) {
      btn.disabled = true;
      btn.textContent = "Unavailable";
      if (buy) buy.disabled = true;
    }
  });
}
window.addEventListener("ma:stock-updated", refreshVisibleShopStockCards);
window.addEventListener("ma:stock-updated", refreshOpenProductPanels);

scheduleShopCategoryBoot();
window.addEventListener("load", function () {
  if (getShopBootSpec() && !isShopCategoryRendered()) {
    scheduleShopCategoryBoot(true);
  }
});

/* ছবি রিকভারি: সদ্য আপলোড/ডিপ্লয়ের আগে ব্যর্থ হওয়া লোকাল ছবি একবার ক্যাশ-বাস্ট করে আবার চেষ্টা; তবুও না হলে গ্যালারি থাম্বনেইল লুকায় */
(function () {
  if (window.__maImgRecover) return;
  window.__maImgRecover = true;
  document.addEventListener("error", function (e) {
    var img = e.target;
    if (!img || img.tagName !== "IMG") return;
    var src = img.getAttribute("src") || "";
    if (!src || /^(data:|blob:|https?:)/i.test(src) && src.indexOf(location.origin) !== 0) return;
    if (src.indexOf("images/") === -1) return;
    if (!img.__maRetry) {
      img.__maRetry = 1;
      var sep = src.indexOf("?") === -1 ? "?" : "&";
      setTimeout(function () { img.src = src + sep + "rcb=" + Date.now(); }, 800);
      return;
    }
    var thumb = img.closest && img.closest(".pqv-thumb, .pd-thumb");
    if (thumb) thumb.style.display = "none";
  }, true);
})();

/* "এই পণ্য নিয়ে চ্যাট করুন" (product view): opens the site's live chat with this product (support-chat.js
   maOpenSupportChatAbout). The chat script is loaded lazily by the footer, so load it here if it is not there yet;
   if it cannot load (or the chat is off on this page), fall back to WhatsApp with the same text. */
(function () {
  if (window.__maProductChatBound) return;
  window.__maProductChatBound = true;
  document.addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest && ev.target.closest("[data-ma-chat-product]");
    if (!b) return;
    ev.preventDefault();
    var info = { name: b.getAttribute("data-chat-name"), price: b.getAttribute("data-chat-price"),
      img: b.getAttribute("data-chat-img"), url: b.getAttribute("data-chat-url"), stock: b.getAttribute("data-chat-stock"),
      cat: b.getAttribute("data-chat-cat") };
    var wa = function () {
      var link = info.url || ""; try { link = new URL(link, location.href).href; } catch (e) {}
      var waBase = (window.SITE_FOOTER_CONFIG && window.SITE_FOOTER_CONFIG.contact && window.SITE_FOOTER_CONFIG.contact.whatsapp) || "https://wa.me/8801551642683";
      window.location.href = String(waBase).split("?")[0] + "?text=" + encodeURIComponent("এই পণ্যটি নিয়ে জানতে চাই: " + (info.name || "") + "\n" + link);
    };
    if (typeof window.maOpenSupportChatAbout === "function") { window.maOpenSupportChatAbout(info); return; }
    // An older chat script is already running (tab opened before an update): reload once so the new one shows the card.
    if (window.__maSupportChat) {
      try { sessionStorage.setItem("maChatAbout", JSON.stringify(info)); location.reload(); return; } catch (e) { wa(); return; }
    }
    var s = document.createElement("script");
    s.src = "/support-chat.js?v=a481a34f33e1d939"; // the build stamps the real content hash here (build-catalog-asset-versions.mjs)
    s.async = true;
    s.onload = function () {
      var tries = 0;
      (function go() {
        if (typeof window.maOpenSupportChatAbout === "function") { window.maOpenSupportChatAbout(info); return; }
        if (++tries < 20) setTimeout(go, 100); else wa();
      })();
    };
    s.onerror = wa;
    (document.head || document.documentElement).appendChild(s);
  });
})();
