/* ==========================================================================
   Muslim Abaya — Product detail page (product.html)
   Reads the product id from ?id=... , finds it inside window.CATEGORY_PRODUCTS
   (same data source as the homepage / category pages), and renders an
   Muslim Abaya product page: gallery, color/type + size pickers, quantity,
   Add to Cart / Buy Now / Send Message, Description/Specification tabs,
   and a Related Products row.
   ========================================================================== */
(function () {
  "use strict";

  var TK = "\u09F3";
  var state = {
    product: null,
    category: "",
    galleryImages: [],
    activeImage: 0,
    selectedType: "",
    selectedSize: "",
    selectedBody: "",
    selectedDressLength: "",
    selectedSleeveLength: "",
    selectedPalazzoLength: "",
    selectedColor: "",
    selectedColorLabel: "",
    selectedGlobalAttributes: {},
    qty: 1
  };

  function $(id) { return document.getElementById(id); }

  function href(path) {
    if (typeof window.siteHref === "function") return window.siteHref(path);
    return path;
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function resolveImg(raw) {
    if (window.maCatalog && typeof window.maCatalog.resolveImageUrl === "function") {
      return window.maCatalog.resolveImageUrl(raw);
    }
    return raw || "";
  }

  function waLink() {
    return (
      (window.SITE_LINKS && window.SITE_LINKS.order && window.SITE_LINKS.order.whatsapp) ||
      "https://wa.me/8801551642683"
    );
  }

  function siteDefaults(catKey) {
    var links = window.SITE_LINKS || {};
    var defs = links.defaults || {};
    var byCat = (defs.byCategory || {})[catKey] || {};
    return { base: defs, cat: byCat };
  }

  function getIdFromUrl() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("id")) return params.get("id");
    var hash = window.location.hash || "";
    var m = hash.match(/[#&]p=([^&]+)/);
    if (m) return decodeURIComponent(m[1]);
    return "";
  }

  /* Strip " - Back" / " - Side" suffixes to find a product's base/group name */
  function baseName(name) {
    return String(name || "").replace(/\s*-\s*(back|side)\s*$/i, "").trim();
  }

  function isVariantSuffix(name) {
    return /\s*-\s*(back|side)\s*$/i.test(String(name || ""));
  }

  function findProductEverywhere(id) {
    var cats = window.CATEGORY_PRODUCTS || {};
    var keys = Object.keys(cats);
    for (var i = 0; i < keys.length; i++) {
      var list = cats[keys[i]] || [];
      for (var j = 0; j < list.length; j++) {
        if (list[j] && String(list[j].id) === String(id) && !list[j]._extraCategory) {
          return { product: list[j], category: keys[i], list: list };
        }
      }
    }
    return null;
  }

  /* Build this product's gallery: primary image, extra photos, then any
     separately mapped color images. Duplicate URLs are kept only once. */
  function buildGallery(product, list) {
    var seen = {};
    var out = [];
    function pushRaw(raw) {
      var img = resolveImg(raw);
      if (!img || seen[img]) return;
      seen[img] = true;
      out.push(img);
    }

    pushRaw(product.image || product.img);
    if (Array.isArray(product.images) && product.images.length) {
      product.images.forEach(function (raw) { pushRaw(raw); });
    } else {
      // Legacy behavior: add any "- Back" / "- Side" variant siblings.
      var base = baseName(product.name).toLowerCase();
      list.forEach(function (p) {
        if (!p || p === product) return;
        if (baseName(p.name).toLowerCase() === base && isVariantSuffix(p.name)) {
          pushRaw(p.image || p.img);
        }
      });
    }
    if (Array.isArray(product.colorVariants)) {
      product.colorVariants.forEach(function (row) { if (row) pushRaw(row.image || row.src); });
    }

    if (!out.length) out.push("images/Baby-Pink-Floral-Print.jpeg");
    return out;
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
    return words.join(" ").replace(/\b\w/g, function (ch) {
      return ch.toUpperCase();
    });
  }

  function colorKeyFromLabel(label) {
    return String(label || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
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
          var image = resolveImg(row.image || row.src || "");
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
    // Some imported products store multiple available colors as one comma-separated label.
    // Render each color as its own selectable option instead of one combined button.
    var labelList = String(p.colorLabel || "").split(/[,，;；|]/).map(function (v) { return v.trim(); }).filter(Boolean);
    if (labelList.length > 1) {
      var colorImages = Array.isArray(p.images) ? p.images : [];
      var parsedVariants = labelList.map(function (label) {
        var key = colorKeyFromLabel(label);
        var image = "";
        // Map only when a filename clearly identifies the selected color.
        colorImages.some(function (raw) {
          var filename = String(raw || "").split("/").pop().toLowerCase();
          var normalized = filename.replace(/[^a-z0-9]+/g, "-");
          if (key && ("-" + normalized + "-").indexOf("-" + key + "-") !== -1) {
            image = resolveImg(raw); return true;
          }
          return false;
        });
        return { color: key, colorLabel: label, image: image };
      });
      return typeof window.maAssignColorVariantImages === "function" ? window.maAssignColorVariantImages(p, parsedVariants) : parsedVariants;
    }
    var gallery = Array.isArray(p.images) && p.images.length ? p.images : [];
    var looksLikeColors = String(p.colorLabel || p.color || "").toLowerCase().indexOf("multiple") !== -1;
    if (!looksLikeColors && gallery.length > 1) {
      looksLikeColors = true;
      gallery.forEach(function (raw) {
        if (/(^|[-_\s])(back|side)(\.|[-_\s]|$)/i.test(String(raw || ""))) looksLikeColors = false;
      });
    }
    if (looksLikeColors && gallery.length > 1) {
      var seen = {};
      var out = [];
      gallery.forEach(function (raw) {
        var image = resolveImg(raw);
        if (!image || seen[image]) return;
        seen[image] = true;
        var colorLabel = colorLabelFromImageUrl(image);
        out.push({
          color: colorKeyFromLabel(colorLabel),
          colorLabel: colorLabel,
          image: image
        });
      });
      if (out.length > 1) return out;
    }
    if (p.color || p.colorLabel) {
      return [
        {
          color: String(p.color || colorKeyFromLabel(p.colorLabel)),
          colorLabel: String(p.colorLabel || p.color || ""),
          image: resolveImg(p.image || p.img)
        }
      ];
    }
    return [];
  }

  function typePriceFrom(p) {
    var map = p && p.priceByType;
    if (!map) return null;
    return map;
  }

  function basePrice() {
    var p = state.product;
    var map = typePriceFrom(p);
    if (map) {
      var key = state.selectedType || Object.keys(map)[0];
      var v = parseInt(map[key], 10);
      if (v) return v;
    }
    return parseInt(p && p.price, 10) || siteDefaults(state.category).base.price || 550;
  }

  function selectedGlobalRows() {
    var p = state.product || {};
    return (Array.isArray(p.globalAttributes) ? p.globalAttributes : []).filter(function (a) {
      return a && a.variation === true && a.id && Array.isArray(a.terms) && a.terms.length;
    }).map(function (a) {
      var termId = state.selectedGlobalAttributes[a.id];
      var term = a.terms.filter(function (t) { return t && t.id === termId; })[0];
      return term ? { id: a.id, termId: term.id, name: a.name || a.id, term: term.name } : null;
    }).filter(Boolean);
  }

  function selectedGlobalStockSuffix() {
    return selectedGlobalRows().slice().sort(function (a, b) { return String(a.id).localeCompare(String(b.id)); }).map(function (a) {
      return "Global[" + a.id + "=" + a.termId + "]";
    }).join(" · ");
  }

  /** Product Manager variation (own price / sale / on-off) for what is selected now, or null. */
  function currentVariation() {
    var p = state.product;
    if (!p || !Array.isArray(p.variations) || !p.variations.length || !window.maCatalog || typeof window.maCatalog.variationFor !== "function") return null;
    var size = "";
    try { size = selectedVariant() || ""; } catch (_) { size = ""; }
    return window.maCatalog.variationFor(p, { productType: state.selectedType || "", color: state.selectedColor || p.color || "", size: size, globalAttributes: selectedGlobalRows() });
  }

  function currentPrice() {
    var v = currentVariation();
    if (v && v.enabled !== false && parseInt(v.price, 10) > 0) return parseInt(v.price, 10);
    return basePrice();
  }

  function renderPrice() {
    var map = typePriceFrom(state.product);
    var price = currentPrice();
    var html = TK + price;
    var variations = Array.isArray(state.product && state.product.variations) ? state.product.variations : [];
    var v = currentVariation();
    if (variations.length && v && v.enabled !== false) {
      // A variation is chosen: its own price, crossed-out regular price when it is on sale.
      var was = parseInt(v.regularPrice, 10);
      html = was > price ? "<del class='ma-price-was'>" + TK + was + "</del> <span class='ma-price-now'>" + TK + price + "</span>" : TK + price;
    } else if (variations.length) {
      var all = variations.filter(function (x) { return x && x.enabled !== false && parseInt(x.price, 10) > 0; }).map(function (x) { return parseInt(x.price, 10); });
      if (map) Object.keys(map).forEach(function (k) { var n = parseInt(map[k], 10); if (n) all.push(n); });
      else all.push(basePrice());
      var low = Math.min.apply(null, all), high = Math.max.apply(null, all);
      html = low < high ? TK + low + "<span class='from'>starting from</span>" : TK + low;
    } else if (map) {
      var vals = Object.keys(map).map(function (k) { return parseInt(map[k], 10) || 0; }).filter(Boolean);
      if (vals.length > 1) html = TK + Math.min.apply(null, vals) + "<span class='from'>starting from</span>";
      else html = TK + price;
    }
    $("pdPrice").innerHTML = html;
  }

  function imageAlt(src, i) {
    var fn = window.productImageAlt || (window.maCatalog && window.maCatalog.imageAlt);
    return typeof fn === "function" ? fn(state.product, src, i) : state.product.name + (i > 0 ? " " + (i + 1) : "");
  }

  function renderGallery() {
    var thumbsEl = $("pdThumbs");
    var mainImg = $("pdMainImg");
    thumbsEl.innerHTML = state.galleryImages
      .map(function (img, i) {
        return (
          "<button type='button' class='pd-thumb" + (i === state.activeImage ? " is-active" : "") +
          "' data-idx='" + i + "'><img src='" + escapeHtml(img) + "' alt='" + escapeHtml(imageAlt(img, i)) + "'></button>"
        );
      })
      .join("");
    mainImg.src = state.galleryImages[state.activeImage];
    mainImg.alt = imageAlt(state.galleryImages[state.activeImage], state.activeImage);
    mainImg.onerror = function () {
      mainImg.onerror = null;
      mainImg.src = "/images/Baby-Pink-Floral-Print.jpeg";
    };
    thumbsEl.querySelectorAll(".pd-thumb").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.activeImage = parseInt(btn.getAttribute("data-idx"), 10) || 0;
        syncColorFromGallery();
        renderGallery();
        renderColorOptions();
        renderDescription();
    updateSendMessageLink();
      });
    });
  }

  function syncColorFromGallery() {
    var variants = getProductColorVariants(state.product);
    if (variants.length < 2) return;
    var img = state.galleryImages[state.activeImage] || "";
    for (var i = 0; i < variants.length; i++) {
      if (variants[i].image === img) {
        state.selectedColor = variants[i].color;
        state.selectedColorLabel = variants[i].colorLabel;
        return;
      }
    }
  }

  function applyColorVariant(variant) {
    if (!variant) return false;
    state.selectedColor = variant.color || "";
    state.selectedColorLabel = variant.colorLabel || "";
    var img = resolveImg(variant.image || "");
    if (!img) return false;
    var gi = state.galleryImages.indexOf(img);
    if (gi < 0) {
      state.galleryImages.push(img);
      gi = state.galleryImages.length - 1;
    }
    state.activeImage = gi;
    return true;
  }

  function renderColorOptions() {
    var el = $("pdColorPickGroup");
    if (!el) return;
    var variants = getProductColorVariants(state.product);
    if (variants.length < 2) {
      if (state.product.colorLabel || state.product.color) {
        var one = state.product.colorLabel || state.product.color;
        el.innerHTML =
          "<div class='pd-option-label'>Color</div>" +
          "<div class='pd-option-row'><button type='button' class='pd-option-btn is-active'>" +
          escapeHtml(one) +
          "</button></div>";
        state.selectedColor = state.product.color || colorKeyFromLabel(one);
        state.selectedColorLabel = one;
        return;
      }
      el.innerHTML = "";
      return;
    }
    if (!variants.some(function (row) { return row.color === state.selectedColor; })) {
      applyColorVariant(variants[0]);
    }
    el.innerHTML =
      "<div class='pd-option-label'>Color</div>" +
      "<div class='pd-option-row'>" +
      variants
        .map(function (row) {
          return (
            "<button type='button' class='pd-option-btn" +
            (row.color === state.selectedColor ? " is-active" : "") +
            "' data-color='" +
            escapeHtml(row.color) +
            "' data-label='" +
            escapeHtml(row.colorLabel) +
            "' data-image='" +
            escapeHtml(row.image || "") +
            "'>" +
            escapeHtml(row.colorLabel) +
            "</button>"
          );
        })
        .join("") +
      "</div>";
    el.querySelectorAll(".pd-option-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        applyColorVariant({
          color: btn.getAttribute("data-color") || "",
          colorLabel: btn.getAttribute("data-label") || "",
          image: btn.getAttribute("data-image") || ""
        });
        renderGallery();
        renderColorOptions();
        renderDescription();
    updateSendMessageLink();
        applyStockUi();
      });
    });
  }

  function shiftGallery(dir) {
    var n = state.galleryImages.length;
    if (!n) return;
    state.activeImage = (state.activeImage + dir + n) % n;
    syncColorFromGallery();
    renderGallery();
    renderColorOptions();
    renderDescription();
    updateSendMessageLink();
  }

  function renderOptionGroup(containerId, label, options, selectedKey, onPick) {
    var el = $(containerId);
    if (!options || !options.length) {
      el.innerHTML = "";
      return;
    }
    el.innerHTML =
      "<div class='pd-option-label'>" + escapeHtml(label) + "</div>" +
      "<div class='pd-option-row'>" +
      options
        .map(function (opt) {
          return (
            "<button type='button' class='pd-option-btn" +
            (opt === selectedKey ? " is-active" : "") +
            "' data-val='" + escapeHtml(opt) + "'>" + escapeHtml(opt) + "</button>"
          );
        })
        .join("") +
      "</div>";
    el.querySelectorAll(".pd-option-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        onPick(btn.getAttribute("data-val"));
      });
    });
  }

  function renderTypeOptions() {
    var map = typePriceFrom(state.product);
    var types = map ? Object.keys(map) : (state.product.types || []);
    if (!types.length) { $("pdColorGroup").innerHTML = ""; return; }
    if (!state.selectedType) state.selectedType = types[0];
    renderOptionGroup("pdColorGroup", "Type", types, state.selectedType, function (val) {
      state.selectedType = val;
      renderTypeOptions();
      renderPrice();
      updateSendMessageLink();
    });
  }

  function renderSizeOptions() {
    var el = $("pdSizeGroup");
    // Size Manager: the published measurement fields replace the old pickers when this product uses them.
    var tpl = window.maSizeStore ? window.maSizeStore.resolveFor(state.product, state.category) : null;
    var keep = state.sizeTemplate && tpl && state.sizeTemplate.templateId === tpl.templateId ? state.sizeValues : null;
    state.sizeTemplate = tpl;
    if (tpl) {
      el.innerHTML = window.maSizeStore.html(tpl, {
        fieldClass: "pd-sz-field", labelClass: "pd-option-label", rowClass: "pd-option-row", btnClass: "pd-option-btn", values: keep
      });
    } else if (!renderLegacySizeOptions(el)) {
      renderGlobalVariationOptions(el);
      return;
    }
    renderSizeHelpers(el, !!tpl);
    renderGlobalVariationOptions(el);
  }

  function renderGlobalVariationOptions(el) {
    var p = state.product || {};
    var attrs = (Array.isArray(p.globalAttributes) ? p.globalAttributes : []).filter(function (a) {
      return a && a.variation === true && a.id && Array.isArray(a.terms) && a.terms.length;
    });
    var holder = el.querySelector("#pdGlobalAttributeGroup");
    if (!holder) { holder = document.createElement("div"); holder.id = "pdGlobalAttributeGroup"; el.appendChild(holder); }
    holder.innerHTML = "";
    attrs.forEach(function (attr) {
      var terms = attr.terms.filter(function (term) { return term && term.id && term.name; });
      if (!terms.length) return;
      if (!state.selectedGlobalAttributes[attr.id] || !terms.some(function (term) { return term.id === state.selectedGlobalAttributes[attr.id]; })) {
        state.selectedGlobalAttributes[attr.id] = terms[0].id;
      }
      var group = document.createElement("div");
      group.className = "pd-global-variation-group";
      group.id = "pdGlobalAttr-" + attr.id;
      group.innerHTML = "<div class='pd-option-label'>" + escapeHtml(attr.name) + "</div><div class='pd-option-row'>" +
        terms.map(function (term) {
          return "<button type='button' class='pd-option-btn" + (term.id === state.selectedGlobalAttributes[attr.id] ? " is-active" : "") + "' data-global-term='" + escapeHtml(term.id) + "'>" + escapeHtml(term.name) + "</button>";
        }).join("") + "</div>";
      group.querySelectorAll("[data-global-term]").forEach(function (button) {
        button.addEventListener("click", function () {
          state.selectedGlobalAttributes[attr.id] = button.getAttribute("data-global-term");
          renderGlobalVariationOptions(el);
          renderPrice();
          updateSendMessageLink();
          applyStockUi();
        });
      });
      holder.appendChild(group);
    });
  }

  function renderLegacySizeOptions(el) {
    var ab = window.isAbayaProduct && window.isAbayaProduct(state.product, state.category);
    var tp = window.isTwoPieceProduct && window.isTwoPieceProduct(state.product, state.category);
    var cfg = ab ? window.getAbayaSizeConfig(state.product) : tp ? window.getTwoPieceSizeConfig(state.product) : null;
    var sizes = state.product.sizes || siteDefaults(state.category).cat.sizes || siteDefaults(state.category).base.sizes || [];
    var mainOptions = tp && cfg && cfg.bodySizes && cfg.bodySizes.length ? cfg.bodySizes.map(String) : sizes.map(String);
    if (!mainOptions.length && tp && cfg && cfg.bodySizeLabel) mainOptions = [String(cfg.bodySizeLabel)];
    if (!mainOptions.length) { el.innerHTML = ""; return false; }
    if (!state.selectedSize || mainOptions.indexOf(String(state.selectedSize)) < 0) state.selectedSize = mainOptions[0];
    renderOptionGroup("pdSizeGroup", tp ? "Body Size" : "Size", mainOptions, state.selectedSize, function (val) {
      state.selectedSize = val;
      renderSizeOptions();
      updateSendMessageLink();
      applyStockUi();
    });
    function extraOptions(id, label, options, key) {
      if (!options || !options.length) return;
      options = options.map(String);
      if (!state[key] || options.indexOf(String(state[key])) < 0) state[key] = options[0];
      var box = document.createElement("div"); box.id = id; el.appendChild(box);
      renderOptionGroup(id, label, options, state[key], function (value) { state[key] = value; renderSizeOptions(); updateSendMessageLink(); applyStockUi(); });
    }
    if (ab) extraOptions("pdBodyOptions", "Body", cfg.bodySizes && cfg.bodySizes.length ? cfg.bodySizes : [cfg.bodySizeLabel], "selectedBody");
    if (tp && cfg) {
      extraOptions("pdDressOptions", "Dress Length (inches)", cfg.dressLengths, "selectedDressLength");
      extraOptions("pdSleeveOptions", "Sleeve Length (inches)", cfg.sleeveSizes, "selectedSleeveLength");
      extraOptions("pdPalazzoOptions", "Palazzo Length (inches)", cfg.palazzoLengths, "selectedPalazzoLength");
    }
    return true;
  }

  function renderSizeHelpers(el, isTemplate) {
    var chartData =
      (window.SITE_LINKS &&
        window.SITE_LINKS.sizeChart &&
        (window.SITE_LINKS.sizeChart.byCategory || {})[state.category]) ||
      (window.SITE_LINKS && window.SITE_LINKS.sizeChart && window.SITE_LINKS.sizeChart.default);
    if (chartData && Array.isArray(chartData.customSize) && chartData.customSize.length) {
      var row = el.querySelector(".pd-option-row");
      if (isTemplate) {
        // After the measurement fields, not inside the first one.
        row = document.createElement("div");
        row.className = "pd-option-row";
        el.appendChild(row);
      }
      if (row && typeof window.openCustomSizeModal === "function") {
        row.insertAdjacentHTML(
          "beforeend",
          "<button type='button' class='pd-option-btn pd-custom-size-btn' id='pdCustomSizeBtn'>Custom Size</button>"
        );
        var customBtn = document.getElementById("pdCustomSizeBtn");
        if (customBtn) {
          customBtn.addEventListener("click", function () {
            window.openCustomSizeModal({
              id: state.product.id,
              name: state.product.name,
              price: currentPrice(),
              image: (state.galleryImages && state.galleryImages[0]) || state.product.image,
              category: state.category
              ,productType: state.selectedType || ""
            });
          });
        }
      }
    }
    if (chartData) {
      el.querySelector(".pd-option-label").insertAdjacentHTML(
        "beforeend",
        " <button type='button' class='pd-size-chart-link' id='pdSizeChartBtn'>Size Chart</button>"
      );
      var chartBtn = document.getElementById("pdSizeChartBtn");
      if (chartBtn) {
        chartBtn.addEventListener("click", function () {
          openPdSizeChartModal(chartData);
        });
      }
    }
  }

  function buildPdSizeChartTableHtml(data) {
    if (!data) return "";
    var html = "";
    if (Array.isArray(data.regularFit) && data.regularFit.length) {
      html +=
        '<div class="pd-sc-card"><div class="pd-sc-card-title">Regular Fit (Inch)</div>' +
        "<table><thead><tr><th>Size</th><th>Length</th><th>Width</th><th>Sleeve</th></tr></thead><tbody>" +
        data.regularFit
          .map(function (row) {
            return (
              "<tr><td>" + escapeHtml(row.size) + "</td><td>" + escapeHtml(row.length) +
              "</td><td>" + escapeHtml(row.width) + "</td><td>" + escapeHtml(row.sleeve) + "</td></tr>"
            );
          })
          .join("") +
        "</tbody></table></div>";
    }
    if (Array.isArray(data.customSize) && data.customSize.length) {
      html +=
        '<div class="pd-sc-card"><div class="pd-sc-card-title">Custom Size Charge</div>' +
        "<table><thead><tr><th>Length</th><th>Extra</th><th>Width</th><th>Extra</th></tr></thead><tbody>" +
        data.customSize
          .map(function (row) {
            return (
              "<tr><td>" + escapeHtml(row.length) + "</td><td>" +
              (row.lengthExtra ? "৳" + escapeHtml(row.lengthExtra) : "—") +
              "</td><td>" + escapeHtml(row.width) + "</td><td>" +
              (row.widthExtra ? "৳" + escapeHtml(row.widthExtra) : "—") + "</td></tr>"
            );
          })
          .join("") +
        "</tbody></table></div>";
    }
    return html;
  }

  function ensurePdSizeChartModal() {
    if (document.getElementById("pdSizeChartModal")) return;
    var el = document.createElement("div");
    el.id = "pdSizeChartModal";
    el.className = "pd-sc-overlay";
    el.innerHTML =
      '<div class="pd-sc-dialog" role="dialog" aria-modal="true" aria-label="Size chart">' +
      '<button type="button" class="pd-sc-close" data-pd-sc-close="1" aria-label="Close">&times;</button>' +
      '<div class="pd-sc-title">Size Chart</div>' +
      '<div id="pdSizeChartBody"></div>' +
      "</div>";
    document.body.appendChild(el);
    el.addEventListener("click", function (ev) {
      if (ev.target === el || ev.target.closest("[data-pd-sc-close]")) {
        el.classList.remove("is-open");
      }
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") el.classList.remove("is-open");
    });
  }

  function openPdSizeChartModal(data) {
    ensurePdSizeChartModal();
    var modal = document.getElementById("pdSizeChartModal");
    var body = document.getElementById("pdSizeChartBody");
    if (!modal || !body) return;
    body.innerHTML = buildPdSizeChartTableHtml(data);
    modal.classList.add("is-open");
  }

  function renderQty() {
    $("pdQtyVal").textContent = state.qty;
    updateSendMessageLink();
  }

  function renderBreadcrumb() {
    var secs = window.CATALOG_SECTIONS || [];
    var meta = null;
    for (var i = 0; i < secs.length; i++) {
      if (secs[i].key === state.category) { meta = secs[i]; break; }
    }
    var catLabel = (meta && meta.menu) || state.category;
    var catHref = href((meta && meta.path) || "/" + state.category);
    $("pdBreadcrumb").innerHTML =
      "<a href='" + escapeHtml(href("/")) + "'>Home</a>" +
      "<span class='sep'>/</span>" +
      "<a href='" + escapeHtml(catHref) + "'>" + escapeHtml(catLabel) + "</a>" +
      "<span class='sep'>/</span>" +
      "<span class='current'>" + escapeHtml(state.product.name) + "</span>";
  }

  function renderDescription() {
    var links = window.SITE_LINKS || {};
    var notes = links.productNotes || {};
    var html = notes[state.category] || notes.default || "";
    var safe = window.maCatalog && window.maCatalog.safeHtml;
    $("pdDescPanel").innerHTML = state.product.descriptionHtml && safe
      ? "<div class='pd-desc-html'>" + safe(state.product.descriptionHtml) + "</div>" + html
      : state.product.detailNote
      ? "<p>" + escapeHtml(state.product.detailNote) + "</p>" + html
      : html;

    var rows = [];
    if (state.product.fabric) rows.push(["Fabric", state.product.fabric]);
    var sizes = state.product.sizes || [];
    if (sizes.length) rows.push(["Available Sizes", sizes.join(", ")]);
    if (state.product.bodySizes && state.product.bodySizes.length) rows.push(["Body sizes", state.product.bodySizes.join(", ") + " inches"]);
    if (state.product.sleeveSizes && state.product.sleeveSizes.length) rows.push(["Sleeve sizes", state.product.sleeveSizes.join(", ") + " inches"]);
    if (state.product.palazzoLengths && state.product.palazzoLengths.length) rows.push(["Pajama / Palazzo lengths", state.product.palazzoLengths.join(", ") + " inches"]);
    if (state.selectedColorLabel || state.product.colorLabel) {
      rows.push(["Color", state.selectedColorLabel || state.product.colorLabel]);
    }
    if (Array.isArray(state.product.globalAttributes)) {
      state.product.globalAttributes.forEach(function (attribute) {
        if (!attribute || attribute.visible === false || !attribute.name || !Array.isArray(attribute.terms)) return;
        var values = attribute.terms.map(function (term) { return term && term.name ? String(term.name) : ""; }).filter(Boolean);
        if (values.length) rows.push([attribute.name, values.join(", ")]);
      });
    }
    if (state.product.weight) rows.push(["Weight", state.product.weight + " kg"]);
    var dims = [state.product.dimLength, state.product.dimWidth, state.product.dimHeight].filter(function (x) { return x; });
    if (dims.length) rows.push(["Dimensions", dims.join(" × ") + " cm"]);
    rows.push(["SKU", state.product.sku || state.product.id]);
    if (state.product.gtin) rows.push(["GTIN", state.product.gtin]);
    $("pdSpecPanel").innerHTML =
      "<table class='pd-spec-table'>" +
      rows.map(function (r) {
        return "<tr><td>" + escapeHtml(r[0]) + "</td><td>" + escapeHtml(r[1]) + "</td></tr>";
      }).join("") +
      "</table>";
  }

  function initTabs() {
    document.querySelectorAll(".pd-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        document.querySelectorAll(".pd-tab").forEach(function (t) { t.classList.remove("active"); });
        document.querySelectorAll(".pd-tab-panel").forEach(function (p) { p.classList.remove("active"); });
        tab.classList.add("active");
        var target = tab.getAttribute("data-tab") === "spec" ? "pdSpecPanel" : "pdDescPanel";
        $(target).classList.add("active");
      });
    });
  }

  function pickReviews(max) {
    var all = window.SITE_REVIEWS || [];
    return all.slice(0, max);
  }

  function initialsFor(name) {
    var n = String(name || "").trim();
    if (!n) return "?";
    var parts = n.split(/\s+/);
    var first = parts[0].charAt(0);
    return first.toUpperCase();
  }

  function reviewCardHtml(r) {
    var avatar = r.photo
      ? "<img class='pd-review-photo' src='" + escapeHtml(r.photo) + "' alt='" + escapeHtml(r.name) + "' loading='lazy' onerror=\"this.onerror=null;this.style.display='none'\">"
      : "<div class='pd-review-avatar'>" + escapeHtml(initialsFor(r.name)) + "</div>";
    return (
      "<div class='pd-review-card'>" +
      avatar +
      "<div class='pd-review-body'>" +
      "<p class='pd-review-quote'>" + escapeHtml(r.quote) + "</p>" +
      "<div class='pd-review-name'>" + escapeHtml(r.name) + "</div>" +
      "</div>" +
      "</div>"
    );
  }

  var reviewsShown = 4;
  var REVIEWS_INTERVAL = 4500;
  var reviewsTimer = null;

  function renderReviews(direction) {
    var all = window.SITE_REVIEWS || [];
    var section = document.getElementById("pdReviewsSection");
    if (!all.length) { if (section) section.style.display = "none"; return; }
    var row = $("pdReviewsRow");
    row.classList.remove("pd-slide-in-right", "pd-slide-in-left");
    row.innerHTML = pickReviews(reviewsShown).map(reviewCardHtml).join("");
    // Force reflow so the animation class re-triggers every rotation.
    void row.offsetWidth;
    row.classList.add(direction === "prev" ? "pd-slide-in-left" : "pd-slide-in-right");
  }

  function shiftReviews(dir) {
    var all = window.SITE_REVIEWS || [];
    if (all.length <= reviewsShown) return;
    // rotate the array so different reviews surface on next/prev clicks
    if (dir > 0) all.push(all.shift());
    else all.unshift(all.pop());
    renderReviews(dir > 0 ? "next" : "prev");
  }

  function startReviewsAutoplay() {
    stopReviewsAutoplay();
    var all = window.SITE_REVIEWS || [];
    if (all.length <= reviewsShown) return;
    reviewsTimer = setInterval(function () { shiftReviews(1); }, REVIEWS_INTERVAL);
  }

  function stopReviewsAutoplay() {
    if (reviewsTimer) { clearInterval(reviewsTimer); reviewsTimer = null; }
  }

  function selectRelatedProducts(list, current) {
    var currentId = current && current.id != null ? String(current.id) : "";
    var currentBase = baseName(current && current.name).toLowerCase();
    var seenBase = {};
    return (Array.isArray(list) ? list : []).filter(function (p) {
      if (!p || p.id == null || !String(p.id).trim() || !String(p.name || "").trim()) return false;
      if (String(p.id) === currentId || p.isImageView === true) return false;
      if (p.status === "draft" || p.status === "trash" || p.status === "pending" || isVariantSuffix(p.name)) return false;
      if (window.maCatalog && window.maCatalog.listable && !window.maCatalog.listable(p, "shop")) return false;
      var b = baseName(p.name).toLowerCase();
      if (!b || b === currentBase || seenBase[b]) return false;
      var rawImage = p.image || p.img || (Array.isArray(p.images) && p.images[0]) || "";
      if (!resolveImg(rawImage)) return false;
      seenBase[b] = true;
      return true;
    }).slice(0, 8);
  }

  function relatedImageCandidates(product) {
    var raw = [];
    function add(value) {
      if (typeof value === "string" && value.trim() && raw.indexOf(value.trim()) === -1) raw.push(value.trim());
    }
    add(product && (product.image || product.img));
    add(product && product.imageCard);
    if (product && Array.isArray(product.images)) product.images.forEach(add);
    return raw.map(resolveImg).filter(function (url, index, urls) {
      return !!url && urls.indexOf(url) === index;
    });
  }

  function renderRelated(list) {
    var current = state.product;
    var items = selectRelatedProducts(list, current);
    // A stock update redraws the row only when the products in it actually change (no image flicker).
    var relRow = $("pdRelatedRow");
    if (relRow && typeof relRow.getAttribute === "function") {
      var relKey = items.map(function (p) { return String(p.id); }).join("|");
      if (relRow.getAttribute("data-rel-key") === relKey && relRow.children && relRow.children.length) return;
      relRow.setAttribute("data-rel-key", relKey);
    }

    var secs = window.CATALOG_SECTIONS || [];
    var meta = null;
    for (var i = 0; i < secs.length; i++) {
      if (secs[i].key === state.category) { meta = secs[i]; break; }
    }
    $("pdSeeAll").href = href((meta && meta.path) || "/" + state.category);

    $("pdRelatedRow").innerHTML = items
      .map(function (p) {
        var images = relatedImageCandidates(p);
        var img = images[0] || "images/Baby-Pink-Floral-Print.jpeg";
        var fallbacks = images.slice(1).concat(["images/Baby-Pink-Floral-Print.jpeg"]);
        var price = parseInt(p.price, 10) || 550;
        return (
          "<a class='pd-rel-card' href='" + escapeHtml(href("/product/" + encodeURIComponent(p.id))) + "'>" +
          "<img data-related-src='" + escapeHtml(img) + "' data-related-fallbacks='" + escapeHtml(JSON.stringify(fallbacks)) + "' alt='" + escapeHtml(p.name) + "' loading='lazy'>" +
          "<div class='pd-rel-info'>" +
          "<div class='name'>" + escapeHtml(p.name) + "</div>" +
          "<div class='price'>" + TK + price + "</div>" +
          "</div>" +
          "</a>"
        );
      })
      .join("");

    var relatedImages = $("pdRelatedRow").querySelectorAll(".pd-rel-card img[data-related-fallbacks]");
    relatedImages.forEach(function (image) {
      image.addEventListener("error", function () {
        var fallbacks = [];
        try { fallbacks = JSON.parse(image.getAttribute("data-related-fallbacks") || "[]"); } catch (_) {}
        var next = fallbacks.shift();
        image.setAttribute("data-related-fallbacks", JSON.stringify(fallbacks));
        if (next && next !== image.getAttribute("src")) image.src = next;
        else {
          image.onerror = null;
          var card = image.closest(".pd-rel-card");
          if (card) card.remove();
        }
      });
    });
    // Start loading only after every card has its fallback handler attached.
    relatedImages.forEach(function (image) {
      image.src = image.getAttribute("data-related-src") || "images/Baby-Pink-Floral-Print.jpeg";
    });
  }

  function selectedVariant() {
    if (state.sizeTemplate) return window.maSizeStore.check(state.sizeTemplate, $("pdSizeGroup")).size;
    var p = state.product, s = String(state.selectedSize || "");
    if (!s || /^Custom/i.test(s)) return s;
    if (window.isAbayaProduct && window.isAbayaProduct(p, state.category)) {
      var ab = window.getAbayaSizeConfig(p);
      return "Body " + (state.selectedBody || ab.bodySizeLabel) + " · Length " + s;
    }
    if (window.isTwoPieceProduct && window.isTwoPieceProduct(p, state.category)) {
      var tp = window.getTwoPieceSizeConfig(p);
      var bodyMatch = /Body\s+(\d+)/i.exec(s);
      var body = /^\d+$/.test(s) ? s : (bodyMatch ? bodyMatch[1] : tp.bodySizeLabel);
      var parts = body ? ["Body " + body] : [];
      var dressLength = state.selectedDressLength || (!tp.dressLengths ? tp.lengthSizeLabel : "");
      if (dressLength) parts.push("Length " + dressLength);
      if (state.selectedSleeveLength) parts.push("Sleeve " + state.selectedSleeveLength);
      if (state.selectedPalazzoLength) parts.push("Palazzo " + state.selectedPalazzoLength);
      return parts.join(" · ");
    }
    return s;
  }

  function buildCartLine() {
    var price = currentPrice();
    /** কাস্টমার গ্যালারিতে যেই ছবিটা (thumbnail) সিলেক্ট করে দেখছিল, ঠিক
     *  সেই ছবিটাই cart/checkout-এ preview হিসেবে যাবে — আগে সবসময় শুধু
     *  ডিফল্ট প্রথম ছবি (state.product.image) যেত, ব্যবহারকারী গ্যালারিতে
     *  যা-ই দেখুক না কেন। এতে id/name/price/quantity লজিকের কোনো
     *  পরিবর্তন হয় না, শুধু cart-এর preview ছবিটা এখন সঠিকভাবে মেলে। */
    var activeGalleryImg =
      state.galleryImages && state.galleryImages.length
        ? state.galleryImages[state.activeImage]
        : "";
    // Keep the selected color's mapped image with the order, even if another gallery
    // thumbnail was browsed afterward. Never infer a color-image mapping from order alone.
    var mappedColor = getProductColorVariants(state.product).filter(function (v) {
      return v.color === state.selectedColor && v.image;
    })[0];
    var img = (mappedColor && mappedColor.image) || activeGalleryImg || resolveImg(state.product.image || state.product.img);
    var chosenVariation = currentVariation();
    var line = {
      id: state.product.id,
      name: state.product.name,
      price: price,
      quantity: state.qty,
      image: img,
      category: state.category,
      color: state.selectedColor || state.product.color || "",
      colorLabel: state.selectedColorLabel || state.product.colorLabel || "",
      fabric: state.product.fabric || "",
      size: selectedVariant(),
      productType: state.selectedType || "",
      globalAttributes: selectedGlobalRows(),
      variationSku: chosenVariation && chosenVariation.sku ? chosenVariation.sku : ""
    };
    if (state.sizeTemplate) {
      var sized = window.maSizeStore.check(state.sizeTemplate, $("pdSizeGroup"));
      if (sized.ok) line.measurements = sized.measurements;
    }
    return line;
  }

  function stockStatus() {
    var p = state.product;
    var picked = currentVariation();
    // A variation switched off in Product Manager cannot be bought (the order server refuses it too).
    if (picked && picked.enabled === false) return { inStock: false, label: "Unavailable", buttonLabel: "Unavailable", qty: 0 };
    if (picked && picked.stockStatus === "outofstock") return { inStock: false, label: "Out of Stock", buttonLabel: "Out of Stock", qty: 0 };
    var requiredGlobal = (Array.isArray(p && p.globalAttributes) ? p.globalAttributes : []).filter(function (a) { return a && a.variation === true && Array.isArray(a.terms) && a.terms.length; });
    var selectedGlobal = selectedGlobalRows();
    if (requiredGlobal.length && (selectedGlobal.length !== requiredGlobal.length || !picked)) return { inStock: false, label: "Select an available option", buttonLabel: "Select options", qty: 0 };
    var baseVariant = selectedVariant() || state.selectedColor || "";
    var globalSuffix = selectedGlobalStockSuffix();
    var variant;
    if (globalSuffix) {
      var typeKey = state.selectedType ? "Type[" + state.selectedType + "]" : "";
      var colorSize = state.selectedColor && baseVariant && state.selectedColor !== baseVariant ? state.selectedColor + " · " + baseVariant : baseVariant;
      variant = [colorSize, typeKey, globalSuffix].filter(Boolean).join(" · ");
    } else {
      // Keep the legacy colour/size stock lookup unchanged for existing products.
      variant = selectedVariant() || state.selectedColor || "";
    }
    if (window.maCatalog && typeof window.maCatalog.getStockStatus === "function") {
      return window.maCatalog.getStockStatus(p, variant, state.selectedColor || "");
    }
    if (typeof window.getStockStatus === "function") return window.getStockStatus(p, variant, state.selectedColor || "");
    return { inStock: true, label: "In Stock", buttonLabel: "Add to Cart", qty: null };
  }

  function applyStockUi() {
    if (state.product && Array.isArray(state.product.variations) && state.product.variations.length) renderPrice();
    var st = stockStatus();
    var stockEl = $("pdStock");
    var addBtn = $("pdAddCart");
    var buyBtn = $("pdBuyNow");
    var stickyCart = document.querySelector("#stickyOrderBar .sob-cart");
    var stickyBuy = document.querySelector("#stickyOrderBar .sob-buy");
    if (stockEl) {
      stockEl.textContent = st.label;
      stockEl.classList.toggle("is-oos", !st.inStock);
    }
    if (addBtn) {
      addBtn.disabled = !st.inStock;
      addBtn.textContent = st.buttonLabel;
    }
    if (buyBtn) buyBtn.disabled = !st.inStock;
    var notifyBtn = $("pdNotifyBtn");
    if (notifyBtn) notifyBtn.style.display = st.inStock || st.label === "Unavailable" ? "none" : "";
    if (stickyCart) {
      stickyCart.disabled = !st.inStock;
      stickyCart.textContent = st.inStock ? "Add to Cart" : st.buttonLabel;
    }
    if (stickyBuy) stickyBuy.disabled = !st.inStock;
    document.body.classList.toggle("pd-oos", !st.inStock);
  }

  window.addEventListener("ma:stock-updated", function () {
    // Per-size stock switches a product back to the old pickers (size-storefront.js), so redraw if that changed.
    if (state.product && window.maSizeStore &&
        !!window.maSizeStore.resolveFor(state.product, state.category) !== !!state.sizeTemplate) {
      renderSizeOptions();
      updateSendMessageLink();
    }
    applyStockUi();
    // Related Products and "You may also like": a product that went out of stock (or came back) is
    // left out or shown again by the "Hide out-of-stock products" store setting, without a reload.
    if (state.product && $("pdRelatedRow")) renderRelated((window.CATEGORY_PRODUCTS || {})[state.category] || []);
    refreshListedCards();
  });

  function refreshListedCards() {
    var cats = window.CATEGORY_PRODUCTS || {};
    Array.prototype.forEach.call(document.querySelectorAll("[data-ma-list-pid]"), function (card) {
      var id = card.getAttribute("data-ma-list-pid"), hit = null;
      Object.keys(cats).some(function (k) { return (cats[k] || []).some(function (x) { if (x && String(x.id) === id) { hit = x; return true; } return false; }); });
      card.hidden = !!(hit && window.maCatalog && window.maCatalog.listable && !window.maCatalog.listable(hit, "shop"));
    });
  }

  /** False (and the missing measurement is shown) while the Size Manager fields are not filled in correctly. */
  function sizeChoiceReady() {
    return !state.sizeTemplate || window.maSizeStore.check(state.sizeTemplate, $("pdSizeGroup"), true).ok;
  }

  function addToCart(silent) {
    if (!stockStatus().inStock) return;
    var line = buildCartLine();
    var existing = typeof window.loadStoreCart === "function" ? window.loadStoreCart({ readOnly: true }) : [];
    var merged = typeof window.addOrMergeStoreCartItem === "function"
      ? window.addOrMergeStoreCartItem(existing, line)
      : existing.concat([line]);
    if (typeof window.markStoreCartSession === "function") window.markStoreCartSession();
    if (typeof window.afterCartMutation === "function") window.afterCartMutation(merged);
    if (typeof window.pushTrackingEvent === "function") {
      window.pushTrackingEvent("AddToCart", {
        content_ids: [state.product.id],
        content_name: state.product.name,
        content_type: "product",
        value: line.price * line.quantity,
        currency: "BDT"
      });
    }
    if (!silent && typeof window.showCartAddedToast === "function") {
      window.showCartAddedToast({ name: state.product.name, image: line.image, price: line.price });
    }
  }

  function updateSendMessageLink() {
    var msgLink = $("pdSendMsg");
    if (!msgLink || !state.product) return;
    var line = buildCartLine();
    var msgText = [
      "আসসালামু আলাইকুম, আমি এই পণ্যটি WhatsApp-এ অর্ডার করতে চাই:",
      "পণ্য: " + line.name,
      "পণ্য আইডি: " + line.id,
      "একক দাম: ৳" + line.price,
      "পরিমাণ: " + line.quantity,
      line.size ? "সাইজ: " + line.size : "",
      (line.colorLabel || line.color) ? "রং: " + (line.colorLabel || line.color) : "",
      line.productType ? "ধরন: " + line.productType : "",
      "পণ্যের লিংক: " + window.location.href
    ].filter(Boolean).join("\n");
    msgLink.textContent = "মেসেজ করুন";
    msgLink.setAttribute("aria-label", line.name + " সম্পর্কে মেসেজ করুন");
  }

  function wireActions() {
    $("pdQtyMinus").addEventListener("click", function () {
      state.qty = Math.max(1, state.qty - 1);
      renderQty();
    });
    $("pdQtyPlus").addEventListener("click", function () {
      var st = stockStatus();
      if (!st.inStock) return;
      if (typeof st.qty === "number") {
        state.qty = Math.min(st.qty, state.qty + 1);
      } else {
        state.qty = state.qty + 1;
      }
      renderQty();
    });
    
    if ($("pdNotifyBtn")) {
      $("pdNotifyBtn").addEventListener("click", function () {
        if (!state.selectedSize) { alert("আগে প্রয়োজনীয় সাইজটি বেছে নিন।"); return; }
        var contact = window.prompt("স্টকে এলে জানাতে আপনার ফোন নম্বর বা ইমেইল লিখুন:");
        if (!contact) return;
        var p = state.product || {};
        var apiUrl = typeof window.getSiteApiUrl === "function" ? window.getSiteApiUrl() : "";
        if (!apiUrl) { alert("দুঃখিত, এখন এই সুবিধাটি কাজ করছে না।"); return; }
        var btn = $("pdNotifyBtn");
        btn.disabled = true;
        var prevText = btn.textContent;
        btn.textContent = "পাঠানো হচ্ছে…";
        var body = new URLSearchParams();
        body.append("RecordType", "NotifyBackInStockV2");
        body.append("ProductId", String(p.id || ""));
        body.append("ProductName", String(p.name || ""));
        body.append("Contact", contact);
        body.append("Variant", selectedVariant());
        body.append("ProductType", state.selectedType || "");
        fetch(apiUrl, { method: "POST", mode: "cors", cache: "no-store", credentials: "omit", body: body })
          .then(function (response) { return response.json(); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.message || "অনুরোধ সংরক্ষণ হয়নি");
            btn.textContent = "অনুরোধ পাঠানো হয়েছে ✓";
          })
          .catch(function (err) {
            btn.disabled = false;
            btn.textContent = prevText;
            alert(err.message || "দুঃখিত, একটি সমস্যা হয়েছে। আবার চেষ্টা করুন।");
          });
      });
    }
    var productMessageButton = $("pdSendMsg");
    if (productMessageButton) productMessageButton.addEventListener("click", function (event) {
      event.preventDefault();
      if (!sizeChoiceReady()) return;
      var line = buildCartLine();
      if (typeof window.maOpenProductChat !== "function") { alert("চ্যাট লোড হচ্ছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।"); return; }
      window.maOpenProductChat({ id: line.id, name: line.name, price: line.price, quantity: line.quantity,
        image: resolveImg(line.image), size: line.size, color: line.colorLabel || line.color,
        variant: line.productType, url: window.location.href });
    });
    $("pdSizeGroup").addEventListener("ma:size-change", function () {
      state.sizeValues = window.maSizeStore.read($("pdSizeGroup"));
      updateSendMessageLink();
      applyStockUi();
    });
    $("pdAddCart").addEventListener("click", function (e) {
      if (!sizeChoiceReady()) return;
      addToCart(false);
      var btn = e.currentTarget;
      var original = btn.textContent;
      btn.classList.add("is-added");
      btn.textContent = "Added ✓";
      setTimeout(function () {
        btn.classList.remove("is-added");
        btn.textContent = original;
      }, 1500);
    });
    $("pdBuyNow").addEventListener("click", function () {
      if (!sizeChoiceReady()) return;
      addToCart(true);
      window.location.href = href("/checkout");
    });
    updateSendMessageLink();
  }

  function renderShell() {
    var main = $("pdMain");
    main.innerHTML =
      "<nav class='pd-breadcrumb' id='pdBreadcrumb'></nav>" +
      "<div class='pd-layout'>" +
      "<div class='pd-gallery'>" +
      "<div class='pd-thumbs' id='pdThumbs'></div>" +
      "<div class='pd-main-image'>" +
      "<button type='button' class='pd-gallery-arrow prev' id='pdGalPrev' aria-label='Previous image'>&#8249;</button>" +
      "<img id='pdMainImg' src='' alt=''>" +
      "<button type='button' class='pd-gallery-arrow next' id='pdGalNext' aria-label='Next image'>&#8250;</button>" +
      "</div>" +
      "</div>" +
      "<div class='pd-info'>" +
      "<h1 class='pd-name' id='pdName'></h1>" +
      "<div class='pd-price' id='pdPrice'></div>" +
      "<div class='pd-shortnote' id='pdShortNote'></div>" +
      "<div class='pd-option-group' id='pdColorPickGroup'></div>" +
      "<div class='pd-option-group' id='pdColorGroup'></div>" +
      "<div class='pd-option-group' id='pdSizeGroup'></div>" +
      "<div class='pd-qty-row'>" +
      "<span>Quantity:</span>" +
      "<div class='pd-qty-stepper'><button type='button' id='pdQtyMinus'>−</button><span id='pdQtyVal'>1</span><button type='button' id='pdQtyPlus'>+</button></div>" +
      "<span class='pd-stock' id='pdStock'></span>" +
      "</div>" +
      "<div class='pd-actions'>" +
      "<button type='button' class='pd-btn pd-btn-outline' id='pdAddCart'>Add to Cart</button>" +
      "<button type='button' class='pd-btn pd-btn-dark' id='pdBuyNow' lang='bn'>অর্ডার করুন</button>" +
      "<button type='button' class='pd-btn pd-btn-outline' id='pdNotifyBtn' style='display:none'>স্টকে এলে জানান</button>" +
      "<button type='button' class='pd-btn pd-btn-whatsapp' id='pdSendMsg'>মেসেজ করুন</button>" +
      "</div>" +
      "<div class='pdp-purchase-assurance' role='note' aria-label='Delivery and payment information'>" +
      "<p><strong>ডেলিভারি:</strong> ঢাকার ভিতরে ৳80 · ঢাকার বাইরে ৳150 · ৩ বা তার বেশি আইটেমে ফ্রি</p>" +
      "<p><strong>পেমেন্ট:</strong> Cash on Delivery, bKash, Nagad ও Bank Transfer</p>" +
      "<a href='/refund.html'>রিটার্ন ও এক্সচেঞ্জ নীতি দেখুন</a>" +
      "</div>" +
      "</div>" +
      "</div>" +
      "<div class='pd-bottom-grid'>" +
      "<div class='pd-tabs-section'>" +
      "<div class='pd-tabs'>" +
      "<button type='button' class='pd-tab active' data-tab='desc'>Description</button>" +
      "<button type='button' class='pd-tab' data-tab='spec'>Specification</button>" +
      "</div>" +
      "<div class='pd-tab-panel active' id='pdDescPanel'></div>" +
      "<div class='pd-tab-panel' id='pdSpecPanel'></div>" +
      "</div>" +
      "<section class='pd-related'>" +
      "<div class='pd-related-head'><h2>Related Products</h2><a id='pdSeeAll' href='#'>See All</a></div>" +
      "<div class='pd-related-row' id='pdRelatedRow'></div>" +
      "</section>" +
      "</div>" +
      "<section class='pd-reviews' id='pdReviewsSection'>" +
      "<div class='pd-reviews-head'><h2>What Our Customers Say</h2>" +
      "<div class='pd-reviews-nav'>" +
      "<button type='button' id='pdRevPrev' aria-label='Previous reviews'>&#8249;</button>" +
      "<button type='button' id='pdRevNext' aria-label='Next reviews'>&#8250;</button>" +
      "</div></div>" +
      "<div class='pd-reviews-row' id='pdReviewsRow'></div>" +
      "</section>";

    $("pdRevPrev").addEventListener("click", function () {
      shiftReviews(-1);
      startReviewsAutoplay();
    });
    $("pdRevNext").addEventListener("click", function () {
      shiftReviews(1);
      startReviewsAutoplay();
    });
    $("pdReviewsSection").addEventListener("mouseenter", stopReviewsAutoplay);
    $("pdReviewsSection").addEventListener("mouseleave", startReviewsAutoplay);
    $("pdGalPrev").addEventListener("click", function () { shiftGallery(-1); });
    $("pdGalNext").addEventListener("click", function () { shiftGallery(1); });
    initTabs();
  }

  function renderNotFound() {
    $("pdMain").innerHTML =
      "<div class='pd-notfound'><h2>Product not found</h2>" +
      "<p>The item you're looking for may have been removed or the link is incorrect.</p>" +
      "<p><a href='" + escapeHtml(href("/")) + "'>Go back to Home</a></p></div>";
  }

  function ensureStickyOrderBarStyles() {
    if (document.getElementById("sticky-order-bar-style")) return;
    var style = document.createElement("style");
    style.id = "sticky-order-bar-style";
    style.textContent =
      "#stickyOrderBar{position:fixed;left:0;right:0;bottom:calc(var(--pd-mobile-nav-offset,64px) + 8px);z-index:600;" +
      "background:#fff;border-top:1px solid #ececec;box-shadow:0 -3px 14px rgba(0,0,0,.08);" +
      "display:none;padding:10px 14px;gap:10px;}" +
      "@media (min-width:769px){#stickyOrderBar{display:none !important;}}" +
      "#stickyOrderBar.is-visible{display:flex;}" +
      "#stickyOrderBar .sob-btn{flex:1;border-radius:10px;border:1.5px solid #111;" +
      "background:#fff;color:#111;font-size:13.5px;font-weight:700;padding:12px 0;cursor:pointer;" +
      "font-family:inherit;text-align:center;text-decoration:none;min-height:48px;box-sizing:border-box;}" +
      "#stickyOrderBar .sob-buy{background:#111;color:#fff;}" +
      "body.cart-drawer-open #stickyOrderBar{display:none !important;}" +
      "@media (max-width:768px){body.pd-sticky-open{padding-bottom:calc(var(--pd-mobile-nav-offset,64px) + 90px) !important;}}" +
      "@media (max-height:420px) and (orientation:landscape){#stickyOrderBar{bottom:calc(env(safe-area-inset-bottom,0px) + 8px);}" +
      "body.pd-sticky-open{padding-bottom:calc(90px + env(safe-area-inset-bottom,0px)) !important;}}";
    document.head.appendChild(style);
  }

  var stickyOrderObserver = null;
  var stickyNavMutationObserver = null;
  var stickyNavResizeObserver = null;
  var stickyLayoutHandler = null;
  var stickyVisibilityHandler = null;

  function syncStickyOrderBarLayout() {
    var nav = document.getElementById("mobile-bottom-nav");
    var offset = 64;
    if (nav) {
      var navStyle = typeof window.getComputedStyle === "function" ? window.getComputedStyle(nav) : null;
      if (navStyle && navStyle.display === "none") {
        offset = 0;
      } else {
        var navRect = nav.getBoundingClientRect();
        if (navRect && navRect.height > 0) {
          offset = Math.max(0, Math.ceil(window.innerHeight - navRect.top));
        }
      }
    }
    document.documentElement.style.setProperty("--pd-mobile-nav-offset", offset + "px");
  }

  function initStickyOrderBar() {
    teardownStickyOrderBar();
    var actionsRow = document.querySelector(".pd-actions");
    if (!actionsRow || typeof IntersectionObserver !== "function") return;
    ensureStickyOrderBarStyles();

    var bar = document.getElementById("stickyOrderBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "stickyOrderBar";
      bar.setAttribute("role", "region");
      bar.setAttribute("aria-label", "Quick purchase actions");
      document.body.appendChild(bar);
    }
    bar.innerHTML =
      '<button type="button" class="sob-btn sob-cart">Add to Cart</button>' +
      '<button type="button" class="sob-btn sob-buy" lang="bn">অর্ডার করুন</button>';

    stickyLayoutHandler = syncStickyOrderBarLayout;
    window.addEventListener("resize", stickyLayoutHandler, { passive: true });
    window.addEventListener("orientationchange", stickyLayoutHandler, { passive: true });
    if (typeof ResizeObserver === "function") {
      stickyNavResizeObserver = new ResizeObserver(syncStickyOrderBarLayout);
      var nav = document.getElementById("mobile-bottom-nav");
      if (nav) stickyNavResizeObserver.observe(nav);
    }
    if (typeof MutationObserver === "function") {
      stickyNavMutationObserver = new MutationObserver(function () {
        var nav = document.getElementById("mobile-bottom-nav");
        if (nav && stickyNavResizeObserver) stickyNavResizeObserver.observe(nav);
        syncStickyOrderBarLayout();
      });
      stickyNavMutationObserver.observe(document.body, { childList: true });
    }
    syncStickyOrderBarLayout();

    stickyVisibilityHandler = function () {
      var scrolledPast = actionsRow.getBoundingClientRect().bottom < 0;
      bar.classList.toggle("is-visible", scrolledPast);
      document.body.classList.toggle("pd-sticky-open", scrolledPast);
    };
    window.addEventListener("scroll", stickyVisibilityHandler, { passive: true });

    bar.querySelector(".sob-cart").addEventListener("click", function () {
      var realBtn = $("pdAddCart");
      if (realBtn) realBtn.click();
    });
    bar.querySelector(".sob-buy").addEventListener("click", function () {
      var realBtn = $("pdBuyNow");
      if (realBtn) realBtn.click();
    });

    stickyOrderObserver = new IntersectionObserver(stickyVisibilityHandler, { threshold: 0 });
    stickyOrderObserver.observe(actionsRow);
    stickyVisibilityHandler();
  }

  function teardownStickyOrderBar() {
    if (stickyOrderObserver) {
      stickyOrderObserver.disconnect();
      stickyOrderObserver = null;
    }
    if (stickyNavMutationObserver) {
      stickyNavMutationObserver.disconnect();
      stickyNavMutationObserver = null;
    }
    if (stickyNavResizeObserver) {
      stickyNavResizeObserver.disconnect();
      stickyNavResizeObserver = null;
    }
    if (stickyLayoutHandler) {
      window.removeEventListener("resize", stickyLayoutHandler);
      window.removeEventListener("orientationchange", stickyLayoutHandler);
      stickyLayoutHandler = null;
    }
    if (stickyVisibilityHandler) {
      window.removeEventListener("scroll", stickyVisibilityHandler);
      stickyVisibilityHandler = null;
    }
    var bar = document.getElementById("stickyOrderBar");
    if (bar) bar.classList.remove("is-visible");
    document.body.classList.remove("pd-sticky-open");
    document.documentElement.style.removeProperty("--pd-mobile-nav-offset");
  }

  // Password protected (Publish box → Visibility). Only hides the page: the catalog file is public.
  function passwordGate() {
    var p = state.product;
    if (!p || p.visibility !== "password" || !p.postPassword) return false;
    var key = "ma_pw_" + p.id;
    try { if (sessionStorage.getItem(key) === "1") return false; } catch (e) {}
    var main = document.getElementById("pdMain");
    if (!main) return false;
    main.innerHTML = "<div class='pd-pass' style='max-width:420px;margin:48px auto;padding:24px;border:1px solid #e5e7eb;border-radius:10px;text-align:center'>" +
      "<h1 style='font-size:20px;margin:0 0 8px'>" + escapeHtml(p.name) + "</h1>" +
      "<p style='color:#555'>This content is password protected. To view it please enter your password below:</p>" +
      "<form id='pdPassForm'><input type='password' id='pdPassInput' aria-label='Password' style='width:100%;padding:10px;margin:8px 0;border:1px solid #ccc;border-radius:6px'>" +
      "<button type='submit' class='pd-btn pd-btn-dark' style='width:100%'>Enter</button><p id='pdPassMsg' style='color:#b42318;min-height:1em'></p></form></div>";
    document.getElementById("pdPassForm").addEventListener("submit", function (e) {
      e.preventDefault();
      if (document.getElementById("pdPassInput").value === p.postPassword) {
        try { sessionStorage.setItem(key, "1"); } catch (err) {}
        window.location.reload();
      } else document.getElementById("pdPassMsg").textContent = "Wrong password.";
    });
    return true;
  }

  // WooCommerce fields from Product Manager: short description, external / grouped products, upsells,
  // sold individually, reviews on/off.
  function applyWooExtras() {
    var p = state.product, cm = window.maCatalog || {};
    var shortEl = $("pdShortNote");
    if (p.shortDescription && cm.safeHtml && shortEl) shortEl.innerHTML = cm.safeHtml(p.shortDescription);
    if (p.soldIndividually) {
      state.qty = 1;
      ["pdQtyMinus", "pdQtyPlus"].forEach(function (id) { var b = document.getElementById(id); if (b) { b.disabled = true; b.style.visibility = "hidden"; } });
      var qv = document.getElementById("pdQtyVal"); if (qv) { qv.textContent = "1"; qv.title = "Sold individually — 1 per order"; }
    }
    var actions = document.querySelector(".pd-actions");
    if (p.productType === "external" && p.externalUrl && actions && /^https?:\/\//i.test(p.externalUrl)) {
      actions.innerHTML = "<a class='pd-btn pd-btn-dark' id='pdExternalBuy' href='" + escapeHtml(p.externalUrl) + "' target='_blank' rel='nofollow noopener sponsored'>" + escapeHtml(p.buttonText || "Buy product") + "</a>";
      var qtyRow = document.querySelector(".pd-qty-row");
      if (qtyRow) qtyRow.style.display = "none";
    }
    function findById(id) {
      var cats = window.CATEGORY_PRODUCTS || {}, hit = null;
      Object.keys(cats).some(function (k) { return (cats[k] || []).some(function (x) { if (x && String(x.id) === String(id) && !x._extraCategory) { hit = x; return true; } return false; }); });
      return hit;
    }
    function miniCards(ids, listed) {
      return ids.map(findById).filter(Boolean).map(function (x) {
        var img = resolveImg(x.imageCard || x.image || "");
        // listed: a shop list (upsells) — data-ma-list-pid lets a stock change hide or show the card again.
        return "<a class='pd-woo-card' href='" + escapeHtml(href("/product/" + encodeURIComponent(x.id))) + "'" +
          (listed ? " data-ma-list-pid='" + escapeHtml(x.id) + "'" + (window.maCatalog && window.maCatalog.listable && !window.maCatalog.listable(x, "shop") ? " hidden" : "") : "") + ">" +
          (img ? "<img src='" + escapeHtml(img) + "' alt='" + escapeHtml(x.name) + "' loading='lazy'>" : "") +
          "<span>" + escapeHtml(x.name) + "</span><b>৳" + escapeHtml(x.price) + "</b></a>";
      }).join("");
    }
    if (p.productType === "grouped" && Array.isArray(p.groupedProducts) && p.groupedProducts.length) {
      var html = miniCards(p.groupedProducts);
      if (html && actions) {
        actions.insertAdjacentHTML("beforebegin", "<div class='pd-grouped'><h2 style='font-size:16px;margin:12px 0 8px'>This set includes</h2><div class='pd-woo-row'>" + html + "</div></div>");
        actions.style.display = "none";
        var qr = document.querySelector(".pd-qty-row"); if (qr) qr.style.display = "none";
      }
    }
    if (Array.isArray(p.upsells) && p.upsells.length) {
      var up = miniCards(p.upsells, true);
      var related = document.querySelector(".pd-related");
      if (up && related) related.insertAdjacentHTML("beforebegin", "<section class='pd-related pd-upsells'><div class='pd-related-head'><h2>You may also like…</h2></div><div class='pd-woo-row'>" + up + "</div></section>");
    }
    if (p.reviewsAllowed === false) {
      var rev = document.getElementById("pdReviewsSection");
      if (rev) rev.style.display = "none";
    }
    if (!document.getElementById("pdWooCss")) {
      var st = document.createElement("style");
      st.id = "pdWooCss";
      st.textContent = ".pd-woo-row{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px}.pd-woo-card{display:block;color:inherit;text-decoration:none;font-size:14px}.pd-woo-card[hidden]{display:none}" +
        ".pd-woo-card img{display:block;width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:6px;margin-bottom:6px}.pd-woo-card span{display:block}.pd-woo-card b{display:block;margin-top:2px}" +
        ".pd-desc-html img{max-width:100%;height:auto}.pd-desc-html blockquote{margin:0 0 1em;padding-left:12px;border-left:3px solid #ddd}.pd-shortnote p{margin:0 0 .5em}";
      document.head.appendChild(st);
    }
  }

  function render() {
    if (passwordGate()) return;
    renderShell();
    renderBreadcrumb();
    $("pdName").textContent = state.product.name;
    $("pdPageTitle").textContent = state.product.name + " | Muslim Abaya";
    var descLink = document.getElementById("pdCanonical");
    if (descLink) descLink.href = window.location.href;

    var shortNotes = (window.SITE_LINKS && window.SITE_LINKS.productShortNotes) || {};
    $("pdShortNote").textContent = shortNotes[state.category] || shortNotes.default || "";

    renderColorOptions();
    renderTypeOptions();
    renderSizeOptions();
    renderPrice();
    renderQty();
    renderGallery();
    renderDescription();
    updateSendMessageLink();
    wireActions();

    var listForRelated = (window.CATEGORY_PRODUCTS || {})[state.category] || [];
    renderRelated(listForRelated);
    renderReviews();
    startReviewsAutoplay();
    initStickyOrderBar();
    applyStockUi();
    applyWooExtras();
  }

  function boot() {
    var id = getIdFromUrl();
    if (!id || !window.CATEGORY_PRODUCTS) {
      var tries = 0;
      var iv = setInterval(function () {
        tries++;
        if (window.CATEGORY_PRODUCTS || tries > 40) {
          clearInterval(iv);
          proceed(id || getIdFromUrl());
        }
      }, 150);
      return;
    }
    proceed(id);
  }

  function proceed(id) {
    if (!id) { renderNotFound(); return; }
    var found = findProductEverywhere(id);
    if (!found) { renderNotFound(); return; }
    state.product = found.product;
    state.category = found.category;
    state.galleryImages = buildGallery(found.product, found.list);
    render();
  }

  // Refresh an already-open product tab when a catalog save becomes available.
  // Keep the chosen options when still valid; never assume a save succeeded.
  function normalizeCatalogAfterRefresh() {
    if (typeof window.applyProductLinks === "function") {
      window.applyProductLinks();
    } else if (window.maCatalog && typeof window.maCatalog.normalizeAll === "function") {
      window.CATEGORY_PRODUCTS = window.maCatalog.normalizeAll(
        window.CATEGORY_PRODUCTS || {},
        window.PRODUCT_LINKS_DATA || window.PRODUCT_IMAGE_LISTS || {}
      );
      if (typeof window.syncCatalogFromSections === "function") window.syncCatalogFromSections();
    }
  }

  function didRefreshedCatalogChange(previousProduct, previousList, nextProduct, nextList) {
    return JSON.stringify(nextProduct) !== previousProduct || JSON.stringify(nextList || []) !== previousList;
  }

  var catalogRefreshing = false, lastCatalogRefresh = 0;
  function refreshCurrentProduct() {
    if (catalogRefreshing || document.hidden || !state.product || Date.now() - lastCatalogRefresh < 9000) return;
    catalogRefreshing = true;
    lastCatalogRefresh = Date.now();
    var previous = JSON.stringify(state.product);
    var previousList = JSON.stringify((window.CATEGORY_PRODUCTS || {})[state.category] || []);
    var selectedSize = state.selectedSize, selectedColor = state.selectedColor;
    var loader = document.createElement("script");
    loader.src = "/category-products.js?product_refresh=" + Date.now();
    loader.onload = function () {
      catalogRefreshing = false;
      loader.remove();
      normalizeCatalogAfterRefresh();
      var found = findProductEverywhere(getIdFromUrl());
      if (!found) { state.product = null; renderNotFound(); return; }
      if (!didRefreshedCatalogChange(previous, previousList, found.product, found.list)) return;
      state.product = found.product;
      state.category = found.category;
      state.galleryImages = buildGallery(found.product, found.list);
      var sizes = Array.isArray(found.product.sizes) ? found.product.sizes.map(String) : [];
      state.selectedSize = sizes.indexOf(String(selectedSize)) >= 0 ? selectedSize : "";
      var colors = getProductColorVariants(found.product);
      state.selectedColor = colors.some(function(c) { return c.color === selectedColor; }) ? selectedColor : "";
      if (!state.selectedColor) state.selectedColorLabel = "";
      state.activeImage = 0;
      render();
    };
    loader.onerror = function () { catalogRefreshing = false; loader.remove(); };
    document.head.appendChild(loader);
  }
  window.addEventListener("focus", refreshCurrentProduct);
  document.addEventListener("visibilitychange", function() { if (!document.hidden) refreshCurrentProduct(); });
  if (typeof setInterval === 'function') setInterval(refreshCurrentProduct, 20000);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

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
