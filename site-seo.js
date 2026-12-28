/**
 * Page-level SEO: meta, canonical, Open Graph, JSON-LD, Facebook/social connect block.
 */
(function (global) {
  var CFG = global.SITE_SEO || {};
  var SITE = String(CFG.siteUrl || "https://muslimabaya.com").replace(/\/$/, "");
  var BRAND = CFG.brand || "Muslim Abaya";
  var DEFAULT_IMG = CFG.defaultImage || SITE + "/images/Baby-Pink-Floral-Print-Muslim-Abaya.jpeg";
  var SOCIAL = CFG.social || {};

  function normalizePath(pathname) {
    var p = String(pathname || "/");
    p = p.replace(/\/index\.html$/i, "/");
    p = p.replace(/\.html$/i, "");
    if (p.length > 1 && p.charAt(p.length - 1) === "/") p = p.slice(0, -1);
    return p || "/";
  }

  function pathToCanonical(path) {
    if (path === "/" || path === "") return SITE + "/";
    return SITE + path;
  }

  function upsertMeta(selector, attr, key, content) {
    if (!content) return;
    var el = document.querySelector(selector);
    if (!el) {
      el = document.createElement("meta");
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    el.setAttribute("content", content);
  }

  function upsertLink(rel, href) {
    if (!href) return;
    var el = document.querySelector('link[rel="' + rel + '"]');
    if (!el) {
      el = document.createElement("link");
      el.setAttribute("rel", rel);
      document.head.appendChild(el);
    }
    el.setAttribute("href", href);
  }

  function upsertJsonLd(id, data) {
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement("script");
      el.type = "application/ld+json";
      el.id = id;
      document.head.appendChild(el);
    }
    el.textContent = JSON.stringify(data);
  }

  function findCategoryMeta(key) {
    if (!key) return null;
    var cats = CFG.categories || {};
    if (cats[key]) return cats[key];
    var sections = global.CATALOG_SECTIONS || [];
    for (var i = 0; i < sections.length; i++) {
      if (sections[i].key === key) {
        var label = sections[i].menuBn || sections[i].menu || key;
        return {
          title: label + " | " + BRAND,
          description:
            label +
            " কালেকশন — প্রিমিয়াম মডেস্ট ফ্যাশন, ক্যাশ অন ডেলিভারি। " +
            BRAND +
            " (muslimabaya.com)।"
        };
      }
    }
    return null;
  }

  function findProductById(id) {
    if (!id || !global.CATEGORY_PRODUCTS) return null;
    for (var cat in global.CATEGORY_PRODUCTS) {
      if (global.CATEGORY_PRODUCTS.hasOwnProperty(cat)) {
        var list = global.CATEGORY_PRODUCTS[cat];
        if (Array.isArray(list)) {
          for (var i = 0; i < list.length; i++) {
            var p = list[i];
            if (p && (p.id === id || p.catalogId === id)) {
              return {
                product: p,
                category: cat
              };
            }
          }
        }
      }
    }
    return null;
  }

  function resolvePageMeta() {
    var path = normalizePath(global.location && global.location.pathname);
    var pages = CFG.pages || {};

    // Check if there is a product id specified in the query parameter or hash
    var productId = null;
    if (global.location) {
      if (global.location.hash) {
        var hashMatch = global.location.hash.match(/[#&]p=([^&]+)/);
        if (hashMatch) {
          try {
            productId = decodeURIComponent(hashMatch[1]);
          } catch (e) {}
        }
      }
      if (!productId && global.location.search) {
        var searchParams = new URLSearchParams(global.location.search);
        productId = searchParams.get('p') || searchParams.get('product') || searchParams.get('id');
      }
    }

    if (productId) {
      var prodData = findProductById(productId);
      if (prodData) {
        var p = prodData.product;
        var cat = prodData.category;
        // Same title / description as the server-built page (product-utils.js productSeo): a manual or
        // approved SEO title / description wins, otherwise the automatic one.
        var seo = global.maCatalog && typeof global.maCatalog.productSeo === "function" ? global.maCatalog.productSeo(p) : null;
        var pTitle = seo ? seo.title : (p.seoTitle || (p.name || BRAND) + " | Muslim Abaya Bangladesh");
        var pDesc = seo ? seo.description : (p.seoDescription || p.name || "");
        var pInStock = global.maCatalog && typeof global.maCatalog.isInStock === "function" ? global.maCatalog.isInStock(p) : !(p.inStock === false || p.stock === 0);

        return {
          path: path,
          meta: {
            title: pTitle,
            description: pDesc.trim(),
            image: resolveProductImageUrl(p),
            ogType: "product",
            robots: "index, follow",
            priceAmount: p.price,
            inStock: pInStock
          },
          categoryKey: cat,
          productId: productId
        };
      }
    }

    if (pages[path]) return { path: path, meta: pages[path] };

    var root = document.documentElement;
    var body = document.body;
    var catKey =
      (root && root.getAttribute("data-shop-category")) ||
      (body && body.getAttribute("data-shop-category"));
    if (catKey) {
      var cm = findCategoryMeta(catKey);
      if (cm) return { path: path, meta: cm, categoryKey: catKey };
    }
    return {
      path: path,
      meta: {
        title: BRAND + " | muslimabaya.com",
        description:
          BRAND +
          " — বাংলাদেশে প্রিমিয়াম আবায়া ও মডেস্ট ফ্যাশন। ক্যাশ অন ডেলিভারি।"
      }
    };
  }

  function homeSeoManaged() {
    return (
      document.documentElement.getAttribute("data-seo-managed") === "full" ||
      !!document.querySelector('meta[property="og:url"][content="https://muslimabaya.com/"]')
    );
  }

  function applyDocumentMeta(info) {
    var meta = info.meta || {};
    var canonical = pathToCanonical(info.path);
    var title = meta.title || BRAND;
    var desc = meta.description || "";
    var image = meta.image || DEFAULT_IMG;

    if (title && document.title !== title) document.title = title;

    upsertMeta('meta[name="description"]', "name", "description", desc);
    upsertMeta('meta[name="robots"]', "name", "robots", meta.robots || "index, follow");
    upsertLink("canonical", canonical);

    upsertMeta('meta[property="og:site_name"]', "property", "og:site_name", BRAND);
    upsertMeta('meta[property="og:locale"]', "property", "og:locale", CFG.locale || "bn_BD");
    upsertMeta('meta[property="og:title"]', "property", "og:title", title);
    upsertMeta('meta[property="og:description"]', "property", "og:description", desc);
    upsertMeta('meta[property="og:image"]', "property", "og:image", image);
    upsertMeta('meta[property="og:type"]', "property", "og:type", meta.ogType || "website");
    upsertMeta('meta[property="og:url"]', "property", "og:url", canonical);

    upsertMeta('meta[name="twitter:card"]', "name", "twitter:card", "summary_large_image");
    upsertMeta('meta[name="twitter:title"]', "name", "twitter:title", title);
    upsertMeta('meta[name="twitter:description"]', "name", "twitter:description", desc);
    upsertMeta('meta[name="twitter:image"]', "name", "twitter:image", image);

    if (meta.ogType === "product") {
      upsertMeta('meta[property="product:price:amount"]', "property", "product:price:amount", String(meta.priceAmount || ""));
      upsertMeta('meta[property="product:price:currency"]', "property", "product:price:currency", "BDT");
      upsertMeta('meta[property="product:availability"]', "property", "product:availability", meta.inStock === false ? "out of stock" : "in stock");
      upsertMeta('meta[property="og:price:amount"]', "property", "og:price:amount", String(meta.priceAmount || ""));
      upsertMeta('meta[property="og:price:currency"]', "property", "og:price:currency", "BDT");
    } else {
      var pa = document.querySelector('meta[property="product:price:amount"]');
      if (pa) pa.parentNode.removeChild(pa);
      var pc = document.querySelector('meta[property="product:price:currency"]');
      if (pc) pc.parentNode.removeChild(pc);
      var pav = document.querySelector('meta[property="product:availability"]');
      if (pav) pav.parentNode.removeChild(pav);
      var opa = document.querySelector('meta[property="og:price:amount"]');
      if (opa) opa.parentNode.removeChild(opa);
      var opc = document.querySelector('meta[property="og:price:currency"]');
      if (opc) opc.parentNode.removeChild(opc);
    }

    if (!document.querySelector('link[rel="sitemap"]')) {
      var sm = document.createElement("link");
      sm.rel = "sitemap";
      sm.type = "application/xml";
      sm.title = "Sitemap";
      sm.href = "/sitemap.xml";
      document.head.appendChild(sm);
    }
    if (!document.getElementById("ma-seo-css")) {
      var css = document.createElement("link");
      css.id = "ma-seo-css";
      css.rel = "stylesheet";
      css.href = "/site-seo.css?v=82803d40fdef6615";
      document.head.appendChild(css);
    }
    if (/\/signin$|\/signup$/.test(info.path)) {
      upsertMeta('meta[name="robots"]', "name", "robots", "noindex, follow");
    }
  }

  function buildOrganizationSchema() {
    var sameAs = [];
    ["facebook", "instagram", "youtube", "tiktok", "pinterest"].forEach(function (k) {
      if (SOCIAL[k]) sameAs.push(SOCIAL[k]);
    });
    return {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": SITE + "/#organization",
      name: BRAND,
      alternateName: ["muslimabaya", "muslimabaya.com"],
      url: SITE + "/",
      logo: CFG.logoImage || SITE + "/assets/brand/muslim-abaya-logo-icon-512.png",
      sameAs: sameAs,
      contactPoint: {
        "@type": "ContactPoint",
        telephone: CFG.phone || "+8801551642683",
        contactType: "customer service",
        areaServed: "BD",
        availableLanguage: ["bn", "en"]
      }
    };
  }

  function buildBreadcrumbSchema(path, categoryLabel) {
    var items = [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" }
    ];
    if (categoryLabel && path !== "/") {
      items.push({
        "@type": "ListItem",
        position: 2,
        name: categoryLabel,
        item: pathToCanonical(path)
      });
    } else if (path !== "/") {
      var pageName = (CFG.pages[path] && CFG.pages[path].title) || path.replace(/^\//, "");
      items.push({
        "@type": "ListItem",
        position: 2,
        name: pageName.split("|")[0].trim(),
        item: pathToCanonical(path)
      });
    }
    return {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: items
    };
  }

  function resolveProductImageUrl(p) {
    if (!p) return DEFAULT_IMG;
    var raw = p.image || p.img || "";
    if (/^https?:\/\//i.test(raw)) return raw;
    if (raw.charAt(0) === "/") return SITE + raw;
    return SITE + "/" + String(raw).replace(/^\.\//, "");
  }

  function buildProductListSchema(path, categoryKey) {
    var products =
      categoryKey && global.CATEGORY_PRODUCTS && global.CATEGORY_PRODUCTS[categoryKey];
    if (!products || !products.length) return null;
    var list = products.slice(0, 36).map(function (p, i) {
      var price = parseFloat(p.price) || 0;
      return {
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "Product",
          name: String(p.name || p.id || "Product"),
          image: resolveProductImageUrl(p),
          sku: String(p.id || ""),
          brand: { "@type": "Brand", name: BRAND },
          offers: {
            "@type": "Offer",
            price: price,
            priceCurrency: "BDT",
            availability: "https://schema.org/" + (p.inStock === false || (p.stock != null && Number(p.stock) <= 0) ? "OutOfStock" : "InStock"),
            url: SITE + "/product/" + encodeURIComponent(p.id)
          }
        }
      };
    });
    return {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: (CFG.categories && CFG.categories[categoryKey] && CFG.categories[categoryKey].title) || categoryKey,
      numberOfItems: products.length,
      itemListElement: list
    };
  }

  function buildCollectionSchema(path, categoryKey, label) {
    var count = 0;
    if (categoryKey && global.CATEGORY_PRODUCTS && global.CATEGORY_PRODUCTS[categoryKey]) {
      count = global.CATEGORY_PRODUCTS[categoryKey].length;
    }
    return {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: label || categoryKey,
      url: pathToCanonical(path),
      description: (CFG.categories && CFG.categories[categoryKey] && CFG.categories[categoryKey].description) || "",
      numberOfItems: count,
      isPartOf: { "@id": SITE + "/#website" }
    };
  }

  function applyStructuredData(info) {
    if (homeSeoManaged()) return;
    upsertJsonLd("ma-seo-organization", buildOrganizationSchema());
    var label = "";
    if (info.categoryKey && global.CATALOG_SECTIONS) {
      global.CATALOG_SECTIONS.forEach(function (s) {
        if (s.key === info.categoryKey) label = s.menuBn || s.menu || s.key;
      });
    }
    upsertJsonLd("ma-seo-breadcrumb", buildBreadcrumbSchema(info.path, label));
    if (info.categoryKey) {
      upsertJsonLd(
        "ma-seo-collection",
        buildCollectionSchema(info.path, info.categoryKey, label)
      );
      var itemList = buildProductListSchema(info.path, info.categoryKey);
      if (itemList) upsertJsonLd("ma-seo-product-list", itemList);
    }
  }

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function apply() {
    // Generated product pages already have stable, product-specific HTML meta.
    if (document.documentElement.hasAttribute('data-product-id')) return;
    var info = resolvePageMeta();
    var path = normalizePath(global.location && global.location.pathname);

    // If we have a product ID, we ALWAYS apply product-specific meta and bypass homeSeoManaged()
    if (info.productId || !homeSeoManaged()) {
      applyDocumentMeta(info);
      applyStructuredData(info);
    }

    global.__maSiteSeoApplied = true;
  }

  function scheduleCategorySchemaRefresh() {
    var root = document.documentElement;
    var body = document.body;
    var key =
      (root && root.getAttribute("data-shop-category")) ||
      (body && body.getAttribute("data-shop-category"));

    var hasProductId = false;
    if (global.location) {
      if (global.location.hash && global.location.hash.indexOf('p=') !== -1) {
        hasProductId = true;
      } else {
        var searchParams = new URLSearchParams(global.location.search);
        if (searchParams.get('p') || searchParams.get('product') || searchParams.get('id')) {
          hasProductId = true;
        }
      }
    }

    if (!key && !hasProductId) return;
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (global.CATEGORY_PRODUCTS || tries > 40) {
        clearInterval(timer);
        if (global.CATEGORY_PRODUCTS) {
          global.__maSiteSeoApplied = false;
          apply();
        }
      }
    }, 150);
  }

  if (global.addEventListener) {
    global.addEventListener("hashchange", function () {
      global.__maSiteSeoApplied = false;
      apply();
    });
  }

  global.MaSiteSeo = { apply: apply, pathToCanonical: pathToCanonical };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      apply();
      scheduleCategorySchemaRefresh();
    });
  } else {
    apply();
    scheduleCategorySchemaRefresh();
  }
})(typeof window !== "undefined" ? window : this);

