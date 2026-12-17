(function () {
  var ROW_CIRCLES = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩", "⑪", "⑫"];

  var mountLayout = document.getElementById("pmLayout");
  var catListEl = document.getElementById("pmCatList");
  var mainEl = document.getElementById("pmMain");
  if (!mountLayout || !catListEl || !mainEl) return;

  var sections = [];
  var products = {};
  var ALL_PRODUCTS_KEY = "__all_products__";
  var activeKey = ALL_PRODUCTS_KEY;
  var allSearchTerm = "";
  var overviewCategory = "";
  var overviewStock = "";
  var overviewSelected = {};
  var overviewPage = 1;
  var overviewPageSize = 20;
  var savedSnapshot = "";
  var stockPublishing = false;
  function catalogSnapshot() { return JSON.stringify([sections, products, categoryTypePrices]); }
  var categoryTypePrices = {};
  var searchTerm = "";
  var bulkSelected = {};
  var IMG_MAX_W = 1600;
  var IMG_CARD_MAX_W = 800;
  var IMG_QUALITY = 0.82;
  var IMG_GALLERY_MAX_W = 1600;
  // Six extra photos plus the main photo makes seven visible product photos.
  var MAX_GALLERY_IMAGES = 6;

  function slugify(text) {
    return String(text || "")
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-");
  }

  function cloneJson(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadState() {
    sections = cloneJson(window.CATALOG_SECTIONS || []);
    products = cloneJson(window.CATEGORY_PRODUCTS || {});
    sections.forEach(function (sec) {
      if (!Array.isArray(products[sec.key])) products[sec.key] = [];
    });
    window.CATEGORY_PRODUCTS = products;
    if (typeof window.applyProductLinks === "function") {
      window.applyProductLinks();
      products = cloneJson(window.CATEGORY_PRODUCTS || {});
    }
    var rawCatalog = window.MA_RAW_CATEGORY_PRODUCTS || {};
    Object.keys(products).forEach(function (key) {
      if (!Array.isArray(products[key])) return;
      products[key].forEach(function (product) {
        var raw = (rawCatalog[key] || []).find(function (row) { return row && row.id === product.id && row.name === product.name; });
        if (!raw) return;
        Object.keys(raw).forEach(function (fieldName) {
          if (fieldName === "__proto__" || fieldName === "constructor" || fieldName === "prototype") return;
          if (!Object.prototype.hasOwnProperty.call(product, fieldName)) product[fieldName] = cloneJson(raw[fieldName]);
        });
      });
    });
    // Keep data-only categories visible and included when exporting the catalog.
    Object.keys(products).forEach(function (key) {
      if (!Array.isArray(products[key]) || sections.some(function (s) { return s.key === key; })) return;
      sections.push({ key: key, menu: key.toUpperCase(), menuBn: key,
        page: key + ".html", path: "/" + key });
    });
    if (!activeKey && sections[0]) activeKey = sections[0].key;
    loadCategoryTypePrices();
  }

  function getCategoryTypeMeta(catKey) {
    var cat =
      window.SITE_LINKS &&
      window.SITE_LINKS.defaults &&
      window.SITE_LINKS.defaults.byCategory &&
      window.SITE_LINKS.defaults.byCategory[catKey];
    if (!cat || !Array.isArray(cat.types) || cat.types.length < 2) return null;
    return {
      types: cat.types.slice(),
      priceByType: cat.priceByType ? cloneJson(cat.priceByType) : {},
      typePriceGap: cat.typePriceGap || 200
    };
  }

  function loadCategoryTypePrices() {
    categoryTypePrices = {};
    sections.forEach(function (sec) {
      var meta = getCategoryTypeMeta(sec.key);
      if (meta) categoryTypePrices[sec.key] = cloneJson(meta.priceByType);
    });
  }

  function ensureProductPriceByType(p, catKey) {
    var meta = getCategoryTypeMeta(catKey);
    if (!meta) return;
    if (!p.priceByType || typeof p.priceByType !== "object") {
      p.priceByType = cloneJson(categoryTypePrices[catKey] || meta.priceByType);
    }
  }

  function applyTypePricesToAllProducts(catKey) {
    var map = categoryTypePrices[catKey];
    if (!map) return;
    (products[catKey] || []).forEach(function (p) {
      p.priceByType = cloneJson(map);
      var full = map["Full Set"];
      if (full != null) p.price = parseInt(full, 10) || p.price;
    });
    toast("এই ক্যাটাগরির সব প্রোডাক্টে Type দাম লাগানো হয়েছে");
    renderMain();
  }

  function defaultProduct(sec) {
    var defs =
      window.SITE_LINKS &&
      window.SITE_LINKS.defaults &&
      window.SITE_LINKS.defaults.byCategory &&
      window.SITE_LINKS.defaults.byCategory[sec.key];
    var global = (window.SITE_LINKS && window.SITE_LINKS.defaults) || {};
    var n = (products[sec.key] || []).length + 1;
    var priceByType = categoryTypePrices[sec.key]
      ? cloneJson(categoryTypePrices[sec.key])
      : defs && defs.priceByType
        ? cloneJson(defs.priceByType)
        : null;
    var basePrice = (defs && defs.price) || global.price || 550;
    if (priceByType && priceByType["Full Set"] != null) {
      basePrice = parseInt(priceByType["Full Set"], 10) || basePrice;
    }
    return {
      id: (sec.key.toUpperCase().replace(/-/g, "") || "CAT") + "-NEW-" + n,
      name: "New Product " + n,
      image: "images/Baby-Pink-Floral-Print.jpeg",
      link: sec.path || "/" + sec.key,
      price: basePrice,
      color: "",
      colorLabel: "",
      fabric: (defs && defs.fabric) || global.fabric || "",
      sizes: (defs && defs.sizes && defs.sizes.slice()) || ["Free Size"],
      priceByType: priceByType
    };
  }

  function toast(msg) {
    var el = document.getElementById("pmToast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    setTimeout(function () {
      el.classList.remove("show");
    }, 4000);
  }

  function updateBulkToolbar() {
    var countEl = document.getElementById("pmBulkCount");
    var actionsEl = document.getElementById("pmBulkActions");
    var selectAllEl = document.getElementById("pmSelectAll");
    if (!countEl) return;
    var sec = getActiveSection();
    var prefix = sec ? sec.key + "#" : "___none___#";
    var n = Object.keys(bulkSelected).filter(function (k) {
      return k.indexOf(prefix) === 0;
    }).length;
    countEl.textContent = n ? n + " টি নির্বাচিত" : "";
    if (actionsEl) actionsEl.hidden = n === 0;
    if (selectAllEl && n === 0) selectAllEl.checked = false;
  }

  function jsStr(s) {
    return (
      '"' +
      String(s == null ? "" : s)
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\r/g, "")
        .replace(/\n/g, "\\n") +
      '"'
    );
  }

  function jsKey(k) {
    // NOTE: a hyphen is NOT a valid character in a bare JS object key/identifier
    // (e.g. "cover-up", "premium-two-piece", "tops-kurti" MUST be quoted, or the
    // generated file throws "Unexpected token '-'" and the whole category list
    // silently renders empty on the live site). Do not add "-" back into this
    // character class.
    return /^[a-zA-Z_$][\w$]*$/.test(k) ? k : '"' + k + '"';
  }

  function sizesToInput(sizes) {
    if (Array.isArray(sizes)) return sizes.join(", ");
    return String(sizes || "");
  }

  function inputToSizes(text) {
    return String(text || "")
      .split(/[,，]/)
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
  }

  function renderCatList() {
    catListEl.innerHTML = "";
    var allItem = document.createElement("li");
    var allButton = document.createElement("button");
    allButton.type = "button";
    allButton.className = "pm-cat-btn" + (activeKey === ALL_PRODUCTS_KEY ? " is-active" : "");
    var total = sections.reduce(function (n, s) { return n + (products[s.key] || []).length; }, 0);
    allButton.innerHTML = "সব প্রোডাক্ট<small>" + total + " এন্ট্রি · " + sections.length + " ক্যাটাগরি</small>";
    allButton.addEventListener("click", function () {
      activeKey = ALL_PRODUCTS_KEY;
      renderCatList();
      renderMain();
    });
    allItem.appendChild(allButton);
    catListEl.appendChild(allItem);
    sections.forEach(function (sec, idx) {
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pm-cat-btn" + (sec.key === activeKey ? " is-active" : "");
      var count = (products[sec.key] || []).length;
      btn.innerHTML =
        (sec.row || ROW_CIRCLES[idx] || idx + 1) +
        " " +
        (sec.menuBn || sec.menu) +
        "<small>" +
        count +
        " প্রোডাক্ট · " +
        sec.page +
        "</small>";
      btn.addEventListener("click", function () {
        activeKey = sec.key;
        searchTerm = "";
        renderCatList();
        renderMain();
      });
      li.appendChild(btn);
      catListEl.appendChild(li);
    });
  }

  function getActiveSection() {
    return sections.find(function (s) {
      return s.key === activeKey;
    });
  }

  function renderMain() {
    if (activeKey === ALL_PRODUCTS_KEY) {
      renderAllProducts();
      return;
    }
    var sec = getActiveSection();
    if (!sec) {
      mainEl.innerHTML = '<p class="pm-empty">বাম থেকে ক্যাটাগরি বেছে নিন</p>';
      return;
    }

    var list = products[sec.key] || [];
    bulkSelected = {};
    mainEl.innerHTML =
      '<div class="pm-cat-head">' +
      "<div><h2>" +
      (sec.row || "") +
      " " +
      (sec.menuBn || "") +
      " · " +
      sec.menu +
      "</h2>" +
      '<p class="pl-section-meta">পেজ: <code>' +
      sec.page +
      "</code> · URL: <code>" +
      (sec.path || "/" + sec.key) +
      '</code></p>' +
      '<div class="pm-how-it-works">' +
      "<strong>কীভাবে কাজ করে:</strong> বামে যে ক্যাটাগরি বেছে নিয়েছেন (<em>" +
      escapeHtml(sec.menuBn || sec.menu) +
      "</em>) — প্রোডাক্ট যোগ করলে <strong>সিরিয়াল অনুযায়ী</strong> সেই পেজে + (চালু থাকলে) হোমে দেখাবে। " +
      "খালি ক্যাটাগরিতে কিছু যাবে না। শুধু ছবি, দাম, সাইজ, রঙ লিখুন।" +
      "</div>" +
      '<div class="pm-links-row">' +
      '<a href="' +
      sec.page +
      '" target="_blank" rel="noopener">পেজ দেখুন →</a>' +
      "</div></div>" +
      '<div><button type="button" class="pl-btn pl-btn-secondary" id="pmAddProduct">+ প্রোডাক্ট যোগ</button> ' +
      '<button type="button" class="pl-btn pl-btn-secondary" id="pmEditCat">ক্যাটাগরি এডিট</button></div></div>' +
      buildCategoryTypePricePanel(sec.key) +
      '<div class="pm-search-row"><input type="search" id="pmSearch" placeholder="নাম দিয়ে প্রোডাক্ট খুঁজুন..." value="' +
      escapeAttr(searchTerm) +
      '"><span class="pm-search-count" id="pmSearchCount"></span></div>' +
      "<div class=\"pm-bulk-row\" id=\"pmBulkRow\"><label class=\"pm-bulk-selectall\"><input type=\"checkbox\" id=\"pmSelectAll\"> সব নির্বাচন করুন</label><span class=\"pm-bulk-count\" id=\"pmBulkCount\"></span><div class=\"pm-bulk-actions\" id=\"pmBulkActions\" hidden><button type=\"button\" class=\"pl-btn pl-btn-secondary\" id=\"pmBulkStockOn\">🟢 স্টকে আছে করুন</button><button type=\"button\" class=\"pl-btn pl-btn-secondary\" id=\"pmBulkStockOff\">🔴 স্টক নেই করুন</button><button type=\"button\" class=\"pl-btn pl-btn-secondary\" id=\"pmBulkPrice\">মূল্য পরিবর্তন (%)</button><button type=\"button\" class=\"pl-btn pl-btn-secondary\" id=\"pmBulkDelete\" style=\"color:#b32d2e\">মুছুন</button></div></div>" +
      '<div class="pm-product-list" id="pmProductList"></div>';

    bindCategoryTypePricePanel(sec.key);

    function applyFilter() {
      var t = searchTerm.trim().toLowerCase();
      if (!t) return list;
      return list.filter(function (p) {
        return String(p.name || "").toLowerCase().indexOf(t) !== -1 ||
          String(p.id || "").toLowerCase().indexOf(t) !== -1;
      });
    }

    function renderList() {
      var filtered = applyFilter();
      var listEl = document.getElementById("pmProductList");
      var countEl = document.getElementById("pmSearchCount");
      var t = searchTerm.trim();
      listEl.innerHTML = "";
      if (!list.length) {
        listEl.innerHTML = '<p class="pm-empty">এখনো প্রোডাক্ট নেই — 「+ প্রোডাক্ট যোগ」 চাপুন</p>';
      } else if (!filtered.length) {
        listEl.innerHTML = '<p class="pm-empty">এই নামে কোনো প্রোডাক্ট পাওয়া যায়নি</p>';
      } else {
        filtered.forEach(function (p) {
          listEl.appendChild(buildProductCard(sec.key, p, list.indexOf(p)));
        });
      }
      if (countEl) countEl.textContent = t ? filtered.length + " / " + list.length + " প্রোডাক্ট" : "";
    }

    renderList();

    document.getElementById("pmSearch").addEventListener("input", function (e) {
      searchTerm = e.target.value;
      renderList();
    });

    document.getElementById("pmAddProduct").addEventListener("click", function () {
      list.push(defaultProduct(sec));
      products[sec.key] = list;
      renderCatList();
      renderMain();
    });

    document.getElementById("pmEditCat").addEventListener("click", function () {
      openCategoryModal(sec);
    });
  function getSelectedIdxs() {
      var prefix = sec.key + "#";
      var idxs = [];
      Object.keys(bulkSelected).forEach(function (k) {
        if (k.indexOf(prefix) === 0) {
          var idx = parseInt(k.slice(prefix.length), 10);
          if (!isNaN(idx) && list[idx]) idxs.push(idx);
        }
      });
      return idxs;
    }

    var selectAllEl = document.getElementById("pmSelectAll");
    if (selectAllEl) {
      selectAllEl.addEventListener("change", function (e) {
        var checked = e.target.checked;
        var filtered = applyFilter();
        filtered.forEach(function (p) {
          var idx = list.indexOf(p);
          var key = sec.key + "#" + idx;
          if (checked) bulkSelected[key] = true;
          else delete bulkSelected[key];
        });
        renderList();
        updateBulkToolbar();
      });
    }

    var bulkStockOnBtn = document.getElementById("pmBulkStockOn");
    if (bulkStockOnBtn) {
      bulkStockOnBtn.addEventListener("click", function () {
        var idxs = getSelectedIdxs();
        if (!idxs.length) return;
        idxs.forEach(function (i) {
          delete list[i].inStock;
          if (typeof list[i].stock === "number" && list[i].stock <= 0) delete list[i].stock;
        });
        bulkSelected = {};
        renderCatList();
        renderMain();
        toast(idxs.length + " টি প্রোডাক্ট স্টকে আছে করা হয়েছে (Save চাপুন)");
      });
    }

    var bulkStockOffBtn = document.getElementById("pmBulkStockOff");
    if (bulkStockOffBtn) {
      bulkStockOffBtn.addEventListener("click", function () {
        var idxs = getSelectedIdxs();
        if (!idxs.length) return;
        idxs.forEach(function (i) {
          list[i].stock = 0;
          list[i].inStock = false;
        });
        bulkSelected = {};
        renderCatList();
        renderMain();
        toast(idxs.length + " টি প্রোডাক্ট স্টক নেই করা হয়েছে (Save চাপুন)");
      });
    }

    var bulkPriceBtn = document.getElementById("pmBulkPrice");
    if (bulkPriceBtn) {
      bulkPriceBtn.addEventListener("click", function () {
        var idxs = getSelectedIdxs();
        if (!idxs.length) return;
        var input = prompt("কত শতাংশ দাম পরিবর্তন করবেন? (বাড়াতে যেমন 10, কমাতে -10)", "10");
        if (input === null) return;
        var pct = parseFloat(input);
        if (isNaN(pct)) {
          toast("সঠিক সংখ্যা দিন");
          return;
        }
        idxs.forEach(function (i) {
          var pr = list[i];
          if (typeof pr.price === "number") pr.price = Math.max(0, Math.round(pr.price * (1 + pct / 100)));
          if (pr.priceByType) {
            Object.keys(pr.priceByType).forEach(function (tk) {
              var v = parseInt(pr.priceByType[tk], 10);
              if (!isNaN(v)) pr.priceByType[tk] = Math.max(0, Math.round(v * (1 + pct / 100)));
            });
          }
        });
        bulkSelected = {};
        renderMain();
        toast(idxs.length + " টি প্রোডাক্টের দাম " + (pct >= 0 ? "+" : "") + pct + "% পরিবর্তন হয়েছে (Save চাপুন)");
      });
    }

    var bulkDeleteBtn = document.getElementById("pmBulkDelete");
    if (bulkDeleteBtn) {
      bulkDeleteBtn.addEventListener("click", function () {
        var idxs = getSelectedIdxs();
        if (!idxs.length) return;
        if (!confirm(idxs.length + " টি প্রোডাক্ট মুছে ফেলবেন?")) return;
        idxs
          .sort(function (a, b) {
            return b - a;
          })
          .forEach(function (i) {
            list.splice(i, 1);
          });
        bulkSelected = {};
        renderCatList();
        renderMain();
        toast("নির্বাচিত প্রোডাক্ট মুছে ফেলা হয়েছে (Save চাপুন)");
      });
    }
  }

  function renderAllProducts() {
    overviewSelected = {};
    var rows = [];
    sections.forEach(function (sec) {
      (products[sec.key] || []).forEach(function (p, index) {
        rows.push({ section: sec, product: p, index: index });
      });
    });
    var outOfStockCount = rows.filter(function (row) {
      return row.product.inStock === false || (typeof row.product.stock === "number" && row.product.stock <= 0);
    }).length;
    var inStockCount = rows.length - outOfStockCount;
    mainEl.innerHTML = '<div class="pm-cat-head"><div><h2>সব ক্যাটাগরির প্রোডাক্ট</h2>' +
      '<p class="pl-section-meta">নাম, SKU বা ক্যাটাগরি দিয়ে খুঁজুন। সম্পাদনা করতে সংশ্লিষ্ট ক্যাটাগরি খুলুন।</p></div>' +
      '<button type="button" class="pl-btn pl-btn-primary" id="pmAllQuickUpload">+ নতুন পণ্য যোগ</button></div>' +
      '<nav class="pm-status-tabs" aria-label="স্টক অনুযায়ী পণ্য ফিল্টার">' +
      '<button type="button" data-overview-stock="" class="' + (overviewStock === "" ? "is-active" : "") + '">সব পণ্য <span>(' + rows.length + ')</span></button>' +
      '<button type="button" data-overview-stock="in" class="' + (overviewStock === "in" ? "is-active" : "") + '">স্টকে আছে <span>(' + inStockCount + ')</span></button>' +
      '<button type="button" data-overview-stock="out" class="' + (overviewStock === "out" ? "is-active" : "") + '">স্টক নেই <span>(' + outOfStockCount + ')</span></button></nav>' +
      '<div class="pm-search-row"><input type="search" id="pmAllSearch" placeholder="সব ক্যাটাগরিতে খুঁজুন…" value="' + escapeAttr(allSearchTerm) +
      '"><span id="pmAllCount" class="pm-search-count"></span></div>' +
      '<div class="pm-overview-tools"><label>ক্যাটাগরি <select id="pmOverviewCategory"><option value="">সব ক্যাটাগরি</option>' + sections.map(function (sec) { return '<option value="' + escapeAttr(sec.key) + '"' + (overviewCategory === sec.key ? ' selected' : '') + '>' + escapeHtml(sec.menuBn || sec.menu || sec.key) + '</option>'; }).join('') + '</select></label>' +
      '<label>স্টক <select id="pmOverviewStock"><option value="">সব স্টক</option><option value="in"' + (overviewStock === 'in' ? ' selected' : '') + '>স্টকে আছে</option><option value="out"' + (overviewStock === 'out' ? ' selected' : '') + '>স্টক নেই</option></select></label>' +
      '<button type="button" class="pl-btn" id="pmSelectVisible">এই পৃষ্ঠার পণ্য নির্বাচন</button><button type="button" class="pl-btn" id="pmClearSelection">নির্বাচন বাতিল</button>' +
      '<span id="pmOverviewSelected" role="status"></span><button type="button" class="pl-btn" id="pmOverviewOff">নির্বাচিত স্টক নেই করুন</button><button type="button" class="pl-btn" id="pmOverviewOn">নির্বাচিত স্টকে আনুন</button></div>' +
      '<div class="pm-pager pm-pager-top" id="pmPagerTop"></div>' +
      '<div class="pm-overview-wrap"><table class="pm-overview"><thead><tr><th>বাছাই</th><th>প্রোডাক্ট / SKU</th><th>ক্যাটাগরি</th><th>বেস দাম</th><th>স্টক</th><th>সম্পাদনা</th></tr></thead><tbody id="pmAllRows"></tbody></table></div>' +
      '<div class="pm-pager pm-pager-bottom" id="pmPagerBottom"></div>';
    document.getElementById("pmAllQuickUpload").addEventListener("click", function () {
      var quickUpload = document.getElementById("pmQuickUpload");
      if (quickUpload) quickUpload.click();
    });
    document.querySelectorAll("[data-overview-stock]").forEach(function (button) {
      button.addEventListener("click", function () {
        overviewStock = button.getAttribute("data-overview-stock");
        overviewPage = 1;
        overviewSelected = {};
        document.getElementById("pmOverviewStock").value = overviewStock;
        draw();
      });
    });
    function draw() {
      var term = allSearchTerm.trim().toLowerCase();
      var visible = rows.filter(function (row) {
        var p = row.product, s = row.section;
        var out = p.inStock === false || (typeof p.stock === "number" && p.stock <= 0);
        if (overviewCategory && s.key !== overviewCategory) return false;
        if (overviewStock === "out" && !out || overviewStock === "in" && out) return false;
        return [p.name, p.id, s.key, s.menu, s.menuBn].join(" ").toLowerCase().indexOf(term) !== -1;
      });
      document.getElementById("pmAllCount").textContent = visible.length + " / " + rows.length + " এন্ট্রি";
      var pageCount = Math.max(1, Math.ceil(visible.length / overviewPageSize));
      overviewPage = Math.min(Math.max(1, overviewPage), pageCount);
      var pageStart = (overviewPage - 1) * overviewPageSize;
      var pageRows = visible.slice(pageStart, pageStart + overviewPageSize);
      var pageFirstItem = visible.length ? pageStart + 1 : 0;
      var pageLastItem = Math.min(pageStart + overviewPageSize, visible.length);
      var pagerMarkup = '<span>' + pageFirstItem + '–' + pageLastItem + ' / ' + visible.length + '</span>' +
        '<label>প্রতি পৃষ্ঠায় <select class="pm-page-size" aria-label="প্রতি পৃষ্ঠায় পণ্যের সংখ্যা">' +
        [20, 50, 100].map(function (size) { return '<option value="' + size + '"' + (overviewPageSize === size ? ' selected' : '') + '>' + size + '</option>'; }).join('') +
        '</select></label><div class="pm-pager-actions"><button type="button" data-pm-page="' + (overviewPage - 1) + '"' + (overviewPage <= 1 ? ' disabled' : '') + '>← আগে</button>' +
        '<span>পৃষ্ঠা ' + overviewPage + ' / ' + pageCount + '</span><button type="button" data-pm-page="' + (overviewPage + 1) + '"' + (overviewPage >= pageCount ? ' disabled' : '') + '>পরের →</button></div>';
      document.getElementById("pmPagerTop").innerHTML = pagerMarkup;
      document.getElementById("pmPagerBottom").innerHTML = pagerMarkup;
      document.querySelectorAll("[data-pm-page]").forEach(function (button) {
        button.addEventListener("click", function () {
          overviewPage = parseInt(button.getAttribute("data-pm-page"), 10) || 1;
          draw();
        });
      });
      document.querySelectorAll(".pm-page-size").forEach(function (select) {
        select.addEventListener("change", function () {
          overviewPageSize = parseInt(select.value, 10) || 20;
          overviewPage = 1;
          draw();
        });
      });
      document.getElementById("pmAllRows").innerHTML = pageRows.map(function (row) {
        var p = row.product, s = row.section;
        var out = p.inStock === false || (typeof p.stock === "number" && p.stock <= 0);
        var selectionKey = JSON.stringify([s.key, row.index]);
        return '<tr><td><input type="checkbox" class="pm-overview-check" data-select-cat="' + escapeAttr(s.key) + '" data-select-index="' + row.index + '" aria-label="' + escapeAttr((p.name || 'Product') + ' নির্বাচন') + '"' + (overviewSelected[selectionKey] ? ' checked' : '') + '></td><td><div class="pm-overview-product"><span class="pm-overview-photo">' + (p.image ? '<img loading="lazy" decoding="async" src="' + escapeAttr(p.image) + '" alt="' + escapeAttr(p.name || 'Product') + '">' : '<span>ছবি নেই</span>') + '</span><div><strong>' + escapeHtml(p.name || "Product") + '</strong><small>' + escapeHtml(p.id || "SKU নেই") +
          '</small></div></div></td><td>' + escapeHtml(s.menuBn || s.menu || s.key) + '</td><td>৳' + (parseInt(p.price, 10) || 0) +
          '</td><td><button type="button" class="pl-btn pm-overview-stock" data-stock-cat="' + escapeAttr(s.key) + '" data-stock-index="' + row.index + '" aria-pressed="' + out + '">' + (out ? '🔴 স্টক নেই' : '🟢 স্টকে আছে') + '</button>' +
          '</td><td><button type="button" class="pl-btn pl-btn-secondary" data-pm-cat="' + escapeAttr(s.key) +
          '" data-pm-index="' + row.index + '">এডিট</button></td></tr>';
      }).join("") || '<tr><td colspan="6" class="pm-empty">কোনো প্রোডাক্ট পাওয়া যায়নি</td></tr>';
      var selectedKeys = Object.keys(overviewSelected);
      document.getElementById("pmOverviewSelected").textContent = selectedKeys.length + "টি নির্বাচিত";
      document.getElementById("pmOverviewOff").disabled = !selectedKeys.length;
      document.getElementById("pmOverviewOn").disabled = !selectedKeys.length;
      document.querySelectorAll(".pm-overview-photo img").forEach(function (img) {
        img.addEventListener("error", function () {
          img.parentNode.textContent = "ছবি লোড হয়নি";
        });
      });
      document.querySelectorAll(".pm-overview-check").forEach(function (input) {
        input.addEventListener("change", function () {
          var key = JSON.stringify([input.getAttribute("data-select-cat"), parseInt(input.getAttribute("data-select-index"), 10)]);
          if (input.checked) overviewSelected[key] = true; else delete overviewSelected[key];
          draw();
        });
      });
      document.getElementById("pmSelectVisible").onclick = function () { pageRows.forEach(function (row) { overviewSelected[JSON.stringify([row.section.key, row.index])] = true; }); draw(); };
      document.querySelectorAll("[data-stock-cat]").forEach(function (button) {
        button.addEventListener("click", function () {
          var p = products[button.getAttribute("data-stock-cat")][parseInt(button.getAttribute("data-stock-index"), 10)];
          publishStockToggle(p, draw);
        });
      });
      document.querySelectorAll("[data-pm-cat]").forEach(function (button) {
        button.addEventListener("click", function () {
          overviewSelected = {};
          activeKey = button.getAttribute("data-pm-cat");
          var index = parseInt(button.getAttribute("data-pm-index"), 10);
          searchTerm = "";
          renderCatList();
          renderMain();
          var cards = document.querySelectorAll(".pm-product-card");
          if (cards[index]) cards[index].scrollIntoView({ block: "start" });
        });
      });
    }
    document.getElementById("pmAllSearch").addEventListener("input", function (e) { allSearchTerm = e.target.value; overviewPage = 1; overviewSelected = {}; draw(); });
    document.getElementById("pmOverviewCategory").addEventListener("change", function (e) { overviewCategory = e.target.value; overviewPage = 1; overviewSelected = {}; draw(); });
    document.getElementById("pmOverviewStock").addEventListener("change", function (e) { overviewStock = e.target.value; overviewPage = 1; overviewSelected = {}; draw(); });
    document.getElementById("pmClearSelection").addEventListener("click", function () { overviewSelected = {}; draw(); });
    function bulkStock(out) {
      Object.keys(overviewSelected).forEach(function (key) {
        var ref = JSON.parse(key), p = (products[ref[0]] || [])[ref[1]];
        if (!p) return;
        if (out) { p.stock = 0; p.inStock = false; }
        else { delete p.inStock; if (typeof p.stock === "number" && p.stock <= 0) delete p.stock; }
      });
      overviewSelected = {}; draw();
      setSaveStatus("নির্বাচিত পণ্যের স্টক বদলেছে — Save Data চাপুন।");
    }
    document.getElementById("pmOverviewOff").addEventListener("click", function () { bulkStock(true); });
    document.getElementById("pmOverviewOn").addEventListener("click", function () { bulkStock(false); });
    draw();
  }

  function buildCategoryTypePricePanel(catKey) {
    var meta = getCategoryTypeMeta(catKey);
    if (!meta) return "";
    var map = categoryTypePrices[catKey] || meta.priceByType || {};
    var fields = meta.types
      .map(function (typeName) {
        var safeKey = typeName.replace(/"/g, "&quot;");
        return (
          '<div class="pm-field"><label>' +
          escapeHtml(typeName) +
          ' (৳)</label><input type="number" data-cat-type-price="' +
          safeKey +
          '" value="' +
          (map[typeName] != null ? map[typeName] : "") +
          '"></div>'
        );
      })
      .join("");
    return (
      '<section class="pm-type-price-banner" id="pmTypePriceBanner">' +
      "<h3>এই ক্যাটাগরির Type দাম (সব প্রোডাক্টে লাগে)</h3>" +
      '<p class="pm-type-hint">যেমন আবায়া: Full Set ৯৯৯, Abaya Only ৭৯৯ — এখানে বদলালে এক ক্লিকে সব প্রোডাক্টে দেওয়া যায়।</p>' +
      '<div class="pm-product-body pm-type-price-grid">' +
      fields +
      "</div>" +
      '<button type="button" class="pl-btn pl-btn-secondary" id="pmApplyTypePrices">সব প্রোডাক্টে এই দাম লাগান</button>' +
      "</section>"
    );
  }

  function bindCategoryTypePricePanel(catKey) {
    var banner = document.getElementById("pmTypePriceBanner");
    if (!banner) return;
    var meta = getCategoryTypeMeta(catKey);
    if (!meta) return;
    if (!categoryTypePrices[catKey]) categoryTypePrices[catKey] = {};

    banner.querySelectorAll("[data-cat-type-price]").forEach(function (inp) {
      inp.addEventListener("input", function () {
        var typeName = inp.getAttribute("data-cat-type-price");
        categoryTypePrices[catKey][typeName] = parseInt(inp.value, 10) || 0;
      });
    });

    var applyBtn = document.getElementById("pmApplyTypePrices");
    if (applyBtn) {
      applyBtn.addEventListener("click", function () {
        applyTypePricesToAllProducts(catKey);
      });
    }
  }

  function buildTypePriceFields(catKey, p) {
    var meta = getCategoryTypeMeta(catKey);
    if (!meta) return "";
    ensureProductPriceByType(p, catKey);
    return meta.types
      .map(function (typeName) {
        var val = (p.priceByType && p.priceByType[typeName]) || "";
        return field("typePrice:" + typeName, typeName + " (৳)", val, "number");
      })
      .join("");
  }

  function publishStockToggle(p, redraw) {
    if (stockPublishing || document.getElementById("pmSave").disabled) return Promise.resolve(false);
    if (!window.MaAdmin || !window.MaAdmin.isLoggedIn || !window.MaAdmin.isLoggedIn()) {
      setSaveStatus("স্টক বদলাতে Admin লগইন করুন। কোনো পরিবর্তন হয়নি।");
      toast("Admin লগইন প্রয়োজন।");
      return Promise.resolve(false);
    }
    if (savedSnapshot !== catalogSnapshot()) {
      setSaveStatus("অন্য সম্পাদনা সেভ করা বাকি। আগে Save Data চাপুন, তারপর এক ক্লিকে স্টক বদলান।");
      return Promise.resolve(false);
    }
    var old = { stock: p.stock, inStock: p.inStock };
    toggleStock(p);
    var content = generateProductsFile();
    stockPublishing = true;
    document.getElementById("pmSave").disabled = true;
    redraw();
    setSaveStatus("স্টক স্বয়ংক্রিয়ভাবে সেভ হচ্ছে…");
    return Promise.resolve().then(function () {
      return window.MaAdmin.publishFile("category-products.js", content, "Update product stock — " + (p.id || p.name || "Product"));
    }).then(function (result) {
      if (!result || !result.ok) throw new Error(result && (result.message || result.error) || "সেভ ব্যর্থ");
      // Mark only this stock change saved; preserve warnings for edits made during the request.
      var baseline = JSON.parse(savedSnapshot);
      Object.keys(products).forEach(function (key) {
        var index = products[key].indexOf(p);
        if (index >= 0 && baseline[1][key] && baseline[1][key][index]) {
          var row = baseline[1][key][index];
          if (p.stock === undefined) delete row.stock; else row.stock = p.stock;
          if (p.inStock === undefined) delete row.inStock; else row.inStock = p.inStock;
        }
      });
      savedSnapshot = JSON.stringify(baseline);
      setSaveStatus("✅ স্টক সেভ হয়েছে। ওয়েবসাইটের Deploy শেষ হলে আপডেট দেখা যাবে।");
      return true;
    }).catch(function (error) {
      if (old.stock === undefined) delete p.stock; else p.stock = old.stock;
      if (old.inStock === undefined) delete p.inStock; else p.inStock = old.inStock;
      setSaveStatus("⚠️ স্টক সেভ হয়নি: " + error.message + " — আগের স্টক ফিরিয়ে দেওয়া হয়েছে।");
      return false;
    }).then(function (ok) {
      stockPublishing = false;
      document.getElementById("pmSave").disabled = false;
      renderMain();
      return ok;
    });
  }

  function toggleStock(p) {
    if (p.inStock === false || (typeof p.stock === "number" && p.stock <= 0)) {
      delete p.inStock;
      if (typeof p.stock === "number" && p.stock <= 0) delete p.stock;
    } else {
      p.stock = 0;
      p.inStock = false;
    }
  }

  function setSaveStatus(message) {
    var el = document.getElementById("pmSaveStatus");
    if (el) el.textContent = message;
  }

  function buildProductCard(catKey, p, idx) {
    ensureProductPriceByType(p, catKey);
    var card = document.createElement("article");
    var outOfStock = p.inStock === false || (typeof p.stock === "number" && p.stock <= 0);
    if (typeof window.isInStock === "function") {
      outOfStock = !window.isInStock(p);
    }
    card.className = "pm-product-card" + (outOfStock ? " pm-product-oos" : "");
    if (outOfStock) {
      card.style.opacity = "0.75";
      card.style.borderLeft = "4px solid #c0392b";
    }
    var meta = getCategoryTypeMeta(catKey);
    var priceLabel = meta ? "বেস দাম (৳) — সাধারণত Full Set" : "দাম (৳)";
    var stockBtnStyle = outOfStock
      ? "padding:4px 10px;font-size:12px;background:#c0392b;color:#fff;border-color:#c0392b"
      : "padding:4px 10px;font-size:12px;background:#2e8b57;color:#fff;border-color:#2e8b57";
    var bulkKey = catKey + "#" + idx;
    var isBulkChecked = !!bulkSelected[bulkKey];
    card.innerHTML =
      '<div class="pm-product-head"><label class="pm-bulk-check-wrap"><input type="checkbox" class="pm-bulk-check"' +
      (isBulkChecked ? ' checked' : '') +
      '></label><strong>#' +
      (idx + 1) +
      " — " +
      escapeHtml(p.name || "Product") +
      '</strong><span style="display:flex;gap:6px">' +
      '<button type="button" class="pl-btn pm-stock-toggle" style="' +
      stockBtnStyle +
      '">' +
      (outOfStock ? "🔴 স্টক নেই — চালু করতে চাপুন" : "🟢 স্টকে আছে — বন্ধ করতে চাপুন") +
      "</button>" +
      '<button type="button" class="pl-btn pl-btn-secondary pm-dup" style="padding:4px 10px;font-size:12px">কপি করুন</button>' +
      '<button type="button" class="pl-btn pl-btn-secondary pm-del" style="padding:4px 10px;font-size:12px">মুছুন</button>' +
      "</span></div>" +
      '<div class="pm-product-body">' +
      buildImageUploader(p) +
      buildGalleryUploader(p) +
      field("name", "নাম", p.name) +
      buildTypePriceFields(catKey, p) +
      field("price", priceLabel, p.price, "number") +
      field("fabric", "ফ্যাব্রিক", p.fabric) +
      field("colorLabel", "রঙ (দেখানো)", p.colorLabel) +
      field("color", "রঙ কোড (black/maroon)", p.color) +
      field("sizes", "সাইজ (কমা দিয়ে)", sizesToInput(p.sizes)) +
      field("id", "SKU / ID", p.id) +
      field("stock", "ক্যাটালগের পণ্য-স্তরের স্টক (সার্ভার স্টক-শিট/সাইজ-স্টক থাকলে তা অগ্রাধিকার পাবে)", p.stock == null ? "" : p.stock, "number") +
      fieldWide("image", "ছবির URL (অটো-পূরণ হয় আপলোড করলে, বা নিজে বসান)", p.image) +
      fieldWide("videoUrl", "ভিডিও লিংক — YouTube অথবা Facebook (অপশনাল — বসালেই হোমপেজের \"Watch & Shop\"-এ অটো দেখাবে)", p.videoUrl) +
      "</div>";

    card.querySelectorAll("[data-f]").forEach(function (inp) {
      inp.addEventListener("input", function () {
        var f = inp.getAttribute("data-f");
        if (f === "price") p.price = parseInt(inp.value, 10) || 0;
        else if (f === "stock") {
          if (inp.value === "") {
            delete p.stock;
            delete p.inStock;
          } else {
            p.stock = Math.max(0, parseInt(inp.value, 10) || 0);
            if (p.stock === 0) p.inStock = false;
            else delete p.inStock;
          }
        }
        else if (f && f.indexOf("typePrice:") === 0) {
          var typeName = f.slice("typePrice:".length);
          if (!p.priceByType) p.priceByType = {};
          p.priceByType[typeName] = parseInt(inp.value, 10) || 0;
        } else if (f === "sizes") p.sizes = inputToSizes(inp.value);
        else p[f] = inp.value;
        var strong = card.querySelector(".pm-product-head strong");
        if (strong) strong.textContent = "#" + (idx + 1) + " — " + (p.name || "Product");
        renderCatList();
      });
    });

    card.querySelector(".pm-stock-toggle").addEventListener("click", function () {
      publishStockToggle(p, renderMain);
    });

    card.querySelector(".pm-del").addEventListener("click", function () {
      if (!confirm("এই প্রোডাক্ট মুছবেন?")) return;
      products[catKey].splice(idx, 1);
      renderCatList();
      renderMain();
    });

    card.querySelector(".pm-dup").addEventListener("click", function () {
      var copy = cloneJson(p);
      copy.name = (p.name || "Product") + " (কপি)";
      copy.id = (p.id || "SKU") + "-COPY-" + Date.now().toString().slice(-5);
      products[catKey].splice(idx + 1, 0, copy);
      renderCatList();
      renderMain();
      toast("প্রোডাক্ট কপি হয়েছে — উপরে এডিট করে Save করুন");
    });

    wireImageUploader(card, p);
    wireGalleryUploader(card, p);
    (function () {
      var pv = card.querySelector(".pm-dropzone-preview");
      if (pv && p.image) probeImage(resolveImgForPreview(p.image), function (ok) { if (!ok) pv.classList.add("is-broken"); });
    })();

    var bulkCheckEl = card.querySelector(".pm-bulk-check");
    if (bulkCheckEl) {
      bulkCheckEl.addEventListener("change", function () {
        if (bulkCheckEl.checked) bulkSelected[bulkKey] = true;
        else delete bulkSelected[bulkKey];
        updateBulkToolbar();
      });
    }

    return card;
  }

  // ── ভাঙা ছবি শনাক্ত: একবার নতুন করে চেষ্টা (সদ্য আপলোড/ডিপ্লয় দেরি), না হলে লাল চিহ্ন ──
  function watchImg(img, holder) {
    if (!img || !holder) return;
    var retried = false;
    function mark() {
      holder.classList.add("is-broken");
      holder.title = "ছবি লোড হয়নি: " + (img.getAttribute("data-orig") || img.getAttribute("src"));
    }
    img.setAttribute("data-orig", img.getAttribute("src"));
    img.addEventListener("error", function () {
      if (!retried) {
        retried = true;
        var o = img.getAttribute("data-orig");
        setTimeout(function () { img.src = o + (o.indexOf("?") === -1 ? "?" : "&") + "r=" + Date.now(); }, 1200);
        return;
      }
      mark();
    });
    img.addEventListener("load", function () { holder.classList.remove("is-broken"); holder.removeAttribute("title"); });
    if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) img.dispatchEvent(new Event("error"));
  }

  function probeImage(url, cb) {
    var im = new Image();
    var done = false;
    function fin(ok) { if (!done) { done = true; cb(ok); } }
    im.onload = function () { fin(true); };
    im.onerror = function () { fin(false); };
    setTimeout(function () { fin(false); }, 15000);
    im.src = url;
  }

  // ── সব ছবি যাচাই: ভাঙা/ডুপ্লিকেট খুঁজে এক ক্লিকে ঠিক ──
  function checkAllImages() {
    var entries = [];
    Object.keys(products).forEach(function (cat) {
      (products[cat] || []).forEach(function (p) {
        var seen = {};
        if (p.image) { entries.push({ cat: cat, p: p, kind: "main", url: p.image }); seen[p.image] = true; }
        (Array.isArray(p.images) ? p.images : []).forEach(function (u) {
          entries.push({ cat: cat, p: p, kind: seen[u] ? "dup" : "gallery", url: u });
          seen[u] = true;
        });
      });
    });
    var bg = document.createElement("div");
    bg.className = "pm-modal";
    bg.innerHTML = '<div class="pm-modal-box" style="max-width:720px;max-height:86vh;overflow:auto"><h3>ছবি যাচাই</h3><div id="pmChkBody">যাচাই হচ্ছে… 0/' + entries.length + '</div><div class="pm-modal-actions"><button type="button" class="pl-btn pl-btn-secondary" id="pmChkClose">বন্ধ করুন</button></div></div>';
    document.body.appendChild(bg);
    bg.querySelector("#pmChkClose").addEventListener("click", function () { bg.remove(); });
    var body = bg.querySelector("#pmChkBody");
    var idx = 0, finished = 0, active = 0, bad = [];
    function next() {
      while (active < 6 && idx < entries.length) {
        (function (e) {
          active++;
          if (e.kind === "dup") { e.broken = "dup"; bad.push(e); active--; finished++; return; }
          probeImage(resolveImgForPreview(e.url), function (ok) {
            active--; finished++;
            if (!ok) { e.broken = "missing"; bad.push(e); }
            body.textContent = "যাচাই হচ্ছে… " + finished + "/" + entries.length;
            if (finished === entries.length) report(); else next();
          });
        })(entries[idx++]);
      }
      if (finished === entries.length && !body.getAttribute("data-done")) report();
    }
    function report() {
      body.setAttribute("data-done", "1");
      if (!bad.length) { body.innerHTML = '<p style="color:#16794a;font-weight:700">✔ ' + entries.length + 'টি ছবির সবগুলো ঠিক আছে।</p>'; return; }
      body.innerHTML = '<p><b>' + bad.length + 'টি সমস্যা</b> (মোট ' + entries.length + 'টি ছবির মধ্যে)।</p>' +
        '<button type="button" class="pl-btn pl-btn-primary" id="pmChkFixAll">গ্যালারির সব সমস্যাযুক্ত ছবি সরান</button>' +
        '<ul style="list-style:none;margin:12px 0 0;padding:0">' + bad.map(function (e, i) {
          return '<li style="padding:8px 0;border-top:1px solid #eee;font-size:13px"><b>' + escapeAttr(e.p.name || e.p.id) + '</b> · ' + (e.kind === "main" ? "প্রধান ছবি" : "গ্যালারি") + ' — ' +
            (e.broken === "dup" ? "ডুপ্লিকেট" : "লোড হয়নি") + '<br><code style="font-size:11px;word-break:break-all">' + escapeAttr(e.url) + '</code></li>';
        }).join("") + "</ul>";
      var fix = body.querySelector("#pmChkFixAll");
      fix.addEventListener("click", function () {
        var n = 0;
        bad.forEach(function (e) {
          if (e.kind === "main" || !Array.isArray(e.p.images)) return;
          var i = e.p.images.lastIndexOf(e.url);
          if (i !== -1) { e.p.images.splice(i, 1); n++; }
          if (!e.p.images.length) delete e.p.images;
        });
        renderCatList(); renderMain();
        bg.remove();
        toast(n + "টি গ্যালারি ছবি সরানো হয়েছে (Save চাপুন)" + (bad.some(function (e) { return e.kind === "main"; }) ? " — প্রধান ছবির সমস্যা নিজে ঠিক করুন" : ""));
      });
    }
    if (!entries.length) report(); else next();
  }

  // ── ছবি আপলোড: ড্র্যাগ-ড্রপ + লাইভ প্রিভিউ + অটো-অপ্টিমাইজ (WebP, max 1600px) ──
  function buildImageUploader(p) {
    var hasImg = !!(p.image && String(p.image).trim());
    return (
      '<div class="pm-field pm-field-wide pm-uploader">' +
      '<label>প্রধান ছবি <span class="pm-field-hint">Main image</span></label>' +
      '<div class="pm-dropzone">' +
      '<div class="pm-dropzone-preview"' +
      (hasImg ? ' style="background-image:url(\'' + escapeAttr(resolveImgForPreview(p.image)) + '\')"' : "") +
      '>' +
      (hasImg ? "" : '<span class="pm-dropzone-empty">ছবি নেই</span>') +
      "</div>" +
      '<div class="pm-dropzone-drop">' +
      '<div class="pm-dropzone-txt">ছবি টেনে আনুন বা ক্লিক করে বাছাই করুন</div>' +
      '<div class="pm-dropzone-sub">JPG/PNG/WebP • অটো WebP • আলাদা main/images folder</div>' +
      '<div class="pm-dropzone-status" hidden></div>' +
      '<input type="file" accept="image/*" class="pm-file-input" hidden>' +
      "</div>" +
      "</div>" +
      '<button type="button" class="pl-btn pl-btn-secondary pm-media-lib-btn" style="margin-top:6px;padding:4px 10px;font-size:12px">🖼 মিডিয়া লাইব্রেরি থেকে বাছাই করুন</button>' +
      "</div>"
    );
  }

  // সদ্য আপলোড হওয়া ছবি ডিপ্লয় হতে সময় নেয়; তখন লাইভ URL চাইলে 404 আসে (এবং ব্রাউজার/CDN তা মনে রাখতে পারে)।
  // তাই আপলোডের পর লোকাল প্রিভিউ (blob) দেখাই — লাইভ URL-এ অনুরোধই যায় না।
  var localPreviews = {};

  function resolveImgForPreview(src) {
    var s = String(src || "").trim();
    if (!s) return "";
    if (localPreviews[s]) return localPreviews[s];
    if (/^https?:\/\//i.test(s) || /^data:/i.test(s)) return s;
    // GitHub রিপোতে থাকা রিলেটিভ পাথ — সাইট রুট থেকে রেজলভ করার চেষ্টা
    return s.indexOf("/") === 0 ? s : "/" + s;
  }

  function slugifyFileBase(p) {
    var base = String(p.id || p.name || "product")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    return (base || "product") + "-" + Date.now();
  }

  function resizeToWebp(file, maxW, quality) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth || img.width;
        var h = img.naturalHeight || img.height;
        var scale = w > maxW ? maxW / w : 1;
        var cw = Math.round(w * scale);
        var ch = Math.round(h * scale);
        var canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, cw, ch);
        canvas.toBlob(
          function (blob) {
            if (!blob) return reject(new Error("ENCODE_FAILED"));
            resolve(blob);
          },
          "image/webp",
          quality
        );
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("IMAGE_LOAD_FAILED"));
      };
      img.src = url;
    });
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result || "");
        resolve(result.slice(result.indexOf(",") + 1));
      };
      reader.onerror = function () {
        reject(new Error("READ_FAILED"));
      };
      reader.readAsDataURL(blob);
    });
  }

  function wireImageUploader(card, p) {
    var dz = card.querySelector(".pm-dropzone-drop");
    var preview = card.querySelector(".pm-dropzone-preview");
    var input = card.querySelector(".pm-file-input");
    var statusEl = card.querySelector(".pm-dropzone-status");
    var urlInput = card.querySelector('[data-f="image"]');
    if (!dz || !input) return;

    function setStatus(msg, isErr) {
      if (!statusEl) return;
      if (!msg) {
        statusEl.hidden = true;
        return;
      }
      statusEl.hidden = false;
      statusEl.textContent = msg;
      statusEl.style.color = isErr ? "#b32d2e" : "#646970";
    }

    function setPreview(url) {
      preview.style.backgroundImage = "url('" + url + "')";
      preview.innerHTML = "";
    }

    function handleFile(file) {
      if (!file || file.type.indexOf("image/") !== 0) {
        setStatus("শুধু ছবি ফাইল দিন (JPG/PNG/WebP)", true);
        return;
      }
      if (!window.MaAdmin || !window.MaAdmin.isLoggedIn || !window.MaAdmin.isLoggedIn()) {
        setStatus("আপলোডের জন্য Admin লগইন প্রয়োজন", true);
        return;
      }
      setStatus("অপটিমাইজ করা হচ্ছে...");
      var base = slugifyFileBase(p);
      Promise.all([
        resizeToWebp(file, IMG_MAX_W, IMG_QUALITY),
        resizeToWebp(file, IMG_CARD_MAX_W, IMG_QUALITY)
      ])
        .then(function (blobs) {
          setPreview(URL.createObjectURL(blobs[0]));
          setStatus("আপলোড হচ্ছে...");
          return Promise.all([blobToBase64(blobs[0]), blobToBase64(blobs[1])]);
        })
        .then(function (base64s) {
          var mainName = "images/main/" + base + ".webp";
          var cardName = "images/main/cards/" + base + "-card.webp";
          return Promise.all([
            window.MaAdmin.uploadImage(mainName, base64s[0], "image/webp"),
            window.MaAdmin.uploadImage(cardName, base64s[1], "image/webp").catch(function () {
              return { ok: false };
            })
          ]);
        })
        .then(function (results) {
          var mainRes = results[0];
          var cardRes = results[1];
          if (!mainRes || !mainRes.ok) {
            setStatus((mainRes && (mainRes.message || mainRes.error)) || "আপলোড ব্যর্থ হয়েছে", true);
            return;
          }
          p.image = mainRes.path || mainRes.url || p.image;
          if (cardRes && cardRes.ok) {
            p.imageCard = cardRes.path || cardRes.url || "";
          }
          if (urlInput) {
            urlInput.value = p.image;
            urlInput.dispatchEvent(new Event("input", { bubbles: true }));
          }
          setStatus("✅ আপলোড সম্পন্ন — Save চাপতে ভুলবেন না");
        })
        .catch(function (err) {
          setStatus("সমস্যা: " + (err && err.message ? err.message : err), true);
        });
    }

    dz.addEventListener("click", function () {
      input.click();
    });
    input.addEventListener("change", function () {
      if (input.files && input.files[0]) handleFile(input.files[0]);
    });
    dz.addEventListener("dragover", function (e) {
      e.preventDefault();
      dz.classList.add("is-drag");
    });
    dz.addEventListener("dragleave", function () {
      dz.classList.remove("is-drag");
    });
    dz.addEventListener("drop", function (e) {
      e.preventDefault();
      dz.classList.remove("is-drag");
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleFile(f);
    });

    var libBtn = card.querySelector(".pm-media-lib-btn");
    if (libBtn) {
      libBtn.addEventListener("click", function () {
        window.openMediaLibrary(function (path) {
          p.image = path;
          setPreview(resolveImgForPreview(path));
          if (urlInput) {
            urlInput.value = p.image;
            urlInput.dispatchEvent(new Event("input", { bubbles: true }));
          }
          setStatus("✅ মিডিয়া লাইব্রেরি থেকে বাছাই করা হয়েছে — Save চাপতে ভুলবেন না");
        });
      });
    }
  }

  // ── গ্যালারি: একই প্রোডাক্টের অতিরিক্ত ডিজাইন/অ্যাঙ্গল ছবি (কার্ড হোভার + কুইক-ভিউ গ্যালারিতে দেখায়) ──
  function buildGalleryUploader(p) {
    var imgs = Array.isArray(p.images) ? p.images : [];
    var thumbs = imgs
      .map(function (url, i) {
        return (
          '<div class="pm-gallery-thumb" draggable="true" data-gi="' +
          i +
          '"><img src="' +
          escapeAttr(resolveImgForPreview(url)) +
          '" alt="" loading="lazy">' +
          '<div class="pm-gallery-thumb-actions">' +
          '<button type="button" class="pm-gallery-move" data-dir="-1" data-gi="' +
          i +
          '"' +
          (i === 0 ? " disabled" : "") +
          ' aria-label="বামে সরান">←</button>' +
          '<button type="button" class="pm-gallery-remove" data-gi="' +
          i +
          '" aria-label="মুছুন">×</button>' +
          '<button type="button" class="pm-gallery-move" data-dir="1" data-gi="' +
          i +
          '"' +
          (i === imgs.length - 1 ? " disabled" : "") +
          ' aria-label="ডানে সরান">→</button>' +
          "</div></div>"
        );
      })
      .join("");
    var canAdd = imgs.length < MAX_GALLERY_IMAGES;
    var addTile = canAdd
      ? '<div class="pm-gallery-add">' +
        '<div class="pm-gallery-add-txt">+ ছবি যোগ</div><small class="pm-gallery-add-hint">একসাথে একাধিক</small>' +
        '<input type="file" accept="image/*" multiple class="pm-gallery-file-input" hidden>' +
        "</div>"
      : "";
    var libAddTile = canAdd
      ? '<div class="pm-gallery-add pm-gallery-lib-add">' +
        '<div class="pm-gallery-add-txt">🖼 লাইব্রেরি থেকে</div>' +
        "</div>"
      : "";
    return (
      '<div class="pm-field pm-field-wide pm-uploader pm-gallery-uploader">' +
      '<label>অতিরিক্ত ডিজাইন/অ্যাঙ্গল ছবি <span class="pm-field-hint">সর্বোচ্চ ৪টি</span></label><div class="pm-gallery-caption">কার্ডে হোভার ও কুইক-ভিউতে দেখাবে</div>' +
      '<div class="pm-gallery-grid">' +
      thumbs +
      addTile +
      libAddTile +
      "</div>" +
      '<div class="pm-gallery-status" hidden></div>' +
      "</div>"
    );
  }

  function wireGalleryUploader(card, p) {
    var wrap = card.querySelector(".pm-gallery-uploader");
    if (!wrap) return;
    var statusEl = wrap.querySelector(".pm-gallery-status");

    function setStatus(msg, isErr) {
      if (!statusEl) return;
      if (!msg) {
        statusEl.hidden = true;
        return;
      }
      statusEl.hidden = false;
      statusEl.textContent = msg;
      statusEl.style.color = isErr ? "#b32d2e" : "#646970";
    }

    wrap.querySelectorAll(".pm-gallery-thumb img").forEach(function (im) { watchImg(im, im.closest(".pm-gallery-thumb")); });

    function rerender() {
      var holder = document.createElement("div");
      holder.innerHTML = buildGalleryUploader(p);
      var newWrap = holder.firstChild;
      wrap.replaceWith(newWrap);
      wireGalleryUploader(card, p);
    }

    wrap.querySelectorAll(".pm-gallery-remove").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var i = parseInt(btn.getAttribute("data-gi"), 10);
        if (!confirm("এই গ্যালারি ছবিটা সরাবেন?")) return;
        p.images.splice(i, 1);
        if (!p.images.length) delete p.images;
        rerender();
        toast("গ্যালারি ছবি সরানো হয়েছে (Save চাপুন)");
      });
    });

    wrap.querySelectorAll(".pm-gallery-move").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var i = parseInt(btn.getAttribute("data-gi"), 10);
        var dir = parseInt(btn.getAttribute("data-dir"), 10);
        var j = i + dir;
        if (j < 0 || j >= p.images.length) return;
        var tmp = p.images[i];
        p.images[i] = p.images[j];
        p.images[j] = tmp;
        rerender();
      });
    });

    var dragSrcIdx = null;
    wrap.querySelectorAll(".pm-gallery-thumb").forEach(function (thumb) {
      thumb.addEventListener("dragstart", function (e) {
        dragSrcIdx = parseInt(thumb.getAttribute("data-gi"), 10);
        thumb.classList.add("is-dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          try {
            e.dataTransfer.setData("text/plain", String(dragSrcIdx));
          } catch (err) {}
        }
      });
      thumb.addEventListener("dragend", function () {
        thumb.classList.remove("is-dragging");
        wrap.querySelectorAll(".pm-gallery-thumb").forEach(function (t) {
          t.classList.remove("is-drag-over");
        });
        dragSrcIdx = null;
      });
      thumb.addEventListener("dragover", function (e) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        thumb.classList.add("is-drag-over");
      });
      thumb.addEventListener("dragleave", function () {
        thumb.classList.remove("is-drag-over");
      });
      thumb.addEventListener("drop", function (e) {
        e.preventDefault();
        thumb.classList.remove("is-drag-over");
        var targetIdx = parseInt(thumb.getAttribute("data-gi"), 10);
        if (dragSrcIdx === null || isNaN(targetIdx) || dragSrcIdx === targetIdx) return;
        var moved = p.images.splice(dragSrcIdx, 1)[0];
        p.images.splice(targetIdx, 0, moved);
        dragSrcIdx = null;
        rerender();
        toast("গ্যালারি ছবির ক্রম পরিবর্তন হয়েছে (Save চাপুন)");
      });
    });

    var addTile = wrap.querySelector(".pm-gallery-add:not(.pm-gallery-lib-add)");
    if (addTile) {
      var input = addTile.querySelector(".pm-gallery-file-input");

      function uploadGalleryFile(file, n) {
        var base = slugifyFileBase(p) + "-g" + n;
        var localBlob = null;
        return resizeToWebp(file, IMG_GALLERY_MAX_W, IMG_QUALITY)
          .then(function (blob) {
            localBlob = blob;
            return blobToBase64(blob);
          })
          .then(function (base64) {
            return window.MaAdmin.uploadImage("images/gallery/" + base + ".webp", base64, "image/webp");
          })
          .then(function (res) {
            if (!res || !res.ok) throw new Error((res && (res.message || res.error)) || "আপলোড ব্যর্থ হয়েছে");
            if (!Array.isArray(p.images)) p.images = [];
            var savedPath = res.path || res.url;
            if (localBlob && savedPath) localPreviews[savedPath] = URL.createObjectURL(localBlob);
            p.images.push(savedPath);
          });
      }

      function handleGalleryFiles(fileList) {
        var files = Array.prototype.slice.call(fileList || []).filter(function (f) { return f && f.type.indexOf("image/") === 0; });
        if (!files.length) {
          setStatus("শুধু ছবি ফাইল দিন (JPG/PNG/WebP)", true);
          return;
        }
        if (!window.MaAdmin || !window.MaAdmin.isLoggedIn || !window.MaAdmin.isLoggedIn()) {
          setStatus("আপলোডের জন্য Admin লগইন প্রযোজন", true);
          return;
        }
        var have = Array.isArray(p.images) ? p.images.length : 0;
        var room = MAX_GALLERY_IMAGES - have;
        var skipped = files.length - room;
        if (room <= 0) {
          setStatus("সর্বোচ্চ " + MAX_GALLERY_IMAGES + "টি গ্যালারি ছবি রাখা যায়", true);
          return;
        }
        files = files.slice(0, room);
        var done = 0, failed = 0, lastErr = "";
        var chain = Promise.resolve();
        files.forEach(function (f, i) {
          chain = chain.then(function () {
            setStatus("আপলোড হচ্ছে " + (i + 1) + "/" + files.length + " …");
            return uploadGalleryFile(f, have + i + 1).then(function () { done++; }, function (err) {
              failed++;
              lastErr = err && err.message ? err.message : String(err);
            });
          });
        });
        chain.then(function () {
          rerender();
          var msg = done + "টি গ্যালারি ছবি যোগ হয়েছে";
          if (skipped > 0) msg += " (" + skipped + "টি বাদ — সর্বোচ্চ " + MAX_GALLERY_IMAGES + "টি)";
          if (failed) msg += " · " + failed + "টি ব্যর্থ: " + lastErr;
          toast(done ? msg + " (Save চাপুন)" : msg);
        });
      }

      addTile.addEventListener("click", function () {
        input.click();
      });
      input.addEventListener("change", function () {
        if (input.files && input.files.length) handleGalleryFiles(input.files);
        input.value = "";
      });
      addTile.addEventListener("dragover", function (e) {
        e.preventDefault();
        addTile.classList.add("is-drag");
      });
      addTile.addEventListener("dragleave", function () {
        addTile.classList.remove("is-drag");
      });
      addTile.addEventListener("drop", function (e) {
        e.preventDefault();
        addTile.classList.remove("is-drag");
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) handleGalleryFiles(e.dataTransfer.files);
      });
    }

    var libAddTile = wrap.querySelector(".pm-gallery-lib-add");
    if (libAddTile) {
      libAddTile.addEventListener("click", function () {
        window.openMediaLibrary(function (path) {
          if (!Array.isArray(p.images)) p.images = [];
          if (p.images.length >= MAX_GALLERY_IMAGES) {
            toast("সর্বোচ্চ " + MAX_GALLERY_IMAGES + "টি গ্যালারি ছবি রাখা যাবে");
            return;
          }
          p.images.push(path);
          setStatus("");
          rerender();
          toast("গ্যালারি ছবি যোগ হয়েছে (Save চাপুন)");
        });
      });
    }
  }

  function field(name, label, value, type) {
    return (
      '<div class="pm-field"><label>' +
      label +
      '</label><input type="' +
      (type || "text") +
      '" data-f="' +
      name +
      '" value="' +
      escapeAttr(value) +
      '"></div>'
    );
  }

  function fieldWide(name, label, value) {
    return (
      '<div class="pm-field pm-field-wide"><label>' +
      label +
      '</label><input type="text" data-f="' +
      name +
      '" value="' +
      escapeAttr(value) +
      '"></div>'
    );
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function escapeAttr(s) {
    return escapeHtml(s).replace(/"/g, "&quot;");
  }

  function openCategoryModal(secOrNull) {
    var modal = document.getElementById("pmCatModal");
    var isNew = !secOrNull;
    var sec = secOrNull || {
      key: "",
      menu: "",
      menuBn: "",
      page: "",
      path: ""
    };
    modal.hidden = false;
    document.getElementById("pmCatModalTitle").textContent = isNew
      ? "নতুন ক্যাটাগরি"
      : "ক্যাটাগরি এডিট";
    document.getElementById("pmCatKey").value = sec.key;
    document.getElementById("pmCatKey").disabled = !isNew;
    document.getElementById("pmCatMenu").value = sec.menu || "";
    document.getElementById("pmCatMenuBn").value = sec.menuBn || "";
    document.getElementById("pmCatPage").value = sec.page || "";
    document.getElementById("pmCatPath").value = sec.path || "";

    document.getElementById("pmCatMenu").oninput = document.getElementById(
      "pmCatMenuBn"
    ).oninput = function () {
      if (isNew) {
        var slug = slugify(document.getElementById("pmCatMenu").value);
        if (slug) {
          document.getElementById("pmCatKey").value = slug;
          document.getElementById("pmCatPage").value = slug + ".html";
          document.getElementById("pmCatPath").value = "/" + slug;
        }
      }
    };

    document.getElementById("pmCatSave").onclick = function () {
      var key = document.getElementById("pmCatKey").value.trim();
      var menu = document.getElementById("pmCatMenu").value.trim();
      var menuBn = document.getElementById("pmCatMenuBn").value.trim();
      var page = document.getElementById("pmCatPage").value.trim();
      var path = document.getElementById("pmCatPath").value.trim();
      if (!key || !menu) {
        toast("Key ও মেনু নাম দিন");
        return;
      }
      if (!page) page = key + ".html";
      if (!path) path = "/" + key;
      if (!menuBn) menuBn = menu;

      var row = ROW_CIRCLES[sections.length] || String(sections.length + 1);
      var entry = { key: key, row: row, menu: menu, menuBn: menuBn, page: page, path: path };

      if (isNew) {
        if (sections.some(function (s) {
          return s.key === key;
        })) {
          toast("এই key আগে থেকেই আছে");
          return;
        }
        sections.push(entry);
        products[key] = [];
        activeKey = key;
      } else {
        var i = sections.findIndex(function (s) {
          return s.key === sec.key;
        });
        if (i >= 0) {
          var oldKey = sections[i].key;
          sections[i] = entry;
          if (oldKey !== key && products[oldKey]) {
            products[key] = products[oldKey];
            delete products[oldKey];
          }
          activeKey = key;
        }
      }
      modal.hidden = true;
      renderCatList();
      renderMain();
      toast(isNew ? "ক্যাটাগরি যোগ হয়েছে — সেভ করুন" : "আপডেট হয়েছে — সেভ করুন");
    };
  }

  function productToJsLines(p, indent) {
    var ind = indent || "    ";
    var lines = [ind + "{"];
    var order = ["id", "name", "image", "imageCard", "images", "price", "stock", "color", "colorLabel", "fabric", "sizes", "detailNote", "types"];
    order.forEach(function (k) {
      if (k === "images") {
        if (Array.isArray(p.images) && p.images.length) {
          lines.push(ind + "  images: [" + p.images.map(function (s) {
            return jsStr(s);
          }).join(", ") + "],");
        }
        return;
      }
      if (p[k] == null || p[k] === "") return;
      if (k === "sizes" && Array.isArray(p.sizes)) {
        lines.push(ind + "  sizes: [" + p.sizes.map(function (s) {
          return jsStr(s);
        }).join(", ") + "],");
      } else if (k === "types" && Array.isArray(p.types)) {
        lines.push(ind + "  types: [" + p.types.map(function (s) {
          return jsStr(s);
        }).join(", ") + "],");
      } else if (k === "price") {
        lines.push(ind + "  price: " + (parseInt(p.price, 10) || 0) + ",");
      } else if (k === "stock") {
        lines.push(ind + "  stock: " + (parseInt(p.stock, 10) || 0) + ",");
      } else if (k === "name") {
        // A stray space typed before/after the name must not reach the site or the cart.
        lines.push(ind + "  name: " + jsStr(String(p.name).trim()) + ",");
      } else {
        lines.push(ind + "  " + k + ": " + jsStr(p[k]) + ",");
      }
    });
    if (p.inStock === false) {
      lines.push(ind + "  inStock: false,");
    }
    if (p.priceByType && typeof p.priceByType === "object") {
      var keys = Object.keys(p.priceByType);
      if (keys.length) {
        lines.push(ind + "  priceByType: {");
        keys.forEach(function (tk, ti) {
          lines.push(
            ind +
              '    "' +
              tk.replace(/"/g, '\\"') +
              '": ' +
              (parseInt(p.priceByType[tk], 10) || 0) +
              (ti < keys.length - 1 ? "," : "")
          );
        });
        lines.push(ind + "  },");
      }
    }
    // Preserve variant data and future product fields even when this editor has
    // no dedicated control for them. Saving must not silently strip catalog data.
    Object.keys(p).forEach(function (key) {
      if (order.indexOf(key) !== -1 || key === "inStock" || key === "priceByType" || key === "_catalogNormalized") return;
      var value = JSON.stringify(p[key]);
      if (value !== undefined) lines.push(ind + "  " + jsKey(key) + ": " + value + ",");
    });
    if (lines[lines.length - 1].slice(-1) === ",") {
      lines[lines.length - 1] = lines[lines.length - 1].slice(0, -1);
    }
    lines.push(ind + "}");
    return lines;
  }

  function generateSectionsFile() {
    var lines = [
      "/**",
      " * ক্যাটাগরি সারি — মেনু ও HTML পেজ (product-manager.html থেকে আপডেট)",
      " * আপডেট: " + new Date().toISOString().slice(0, 10),
      " */",
      "window.CATALOG_SECTIONS = ["
    ];
    sections.forEach(function (sec, idx) {
      lines.push("  {");
      lines.push("    key: " + jsStr(sec.key) + ",");
      lines.push("    row: " + jsStr(sec.row || ROW_CIRCLES[idx] || "") + ",");
      lines.push("    menu: " + jsStr(sec.menu) + ",");
      lines.push("    menuBn: " + jsStr(sec.menuBn) + ",");
      lines.push("    page: " + jsStr(sec.page) + ",");
      lines.push("    path: " + jsStr(sec.path) + "");
      lines.push("  }" + (idx < sections.length - 1 ? "," : ""));
    });
    lines.push("];");
    lines.push("");
    return lines.join("\n");
  }

  function generateProductsFile() {
    var lines = [
      "/**",
      " * প্রোডাক্ট ডেটা — product-manager.html থেকে এডিট করুন",
      " * আপডেট: " + new Date().toISOString().slice(0, 10),
      " */",
      "window.CATEGORY_PRODUCTS = {"
    ];
    sections.forEach(function (sec, sIdx) {
      var list = products[sec.key] || [];
      lines.push("  " + jsKey(sec.key) + ": [");
      list.forEach(function (p, pIdx) {
        var plines = productToJsLines(p, "    ");
        if (pIdx < list.length - 1) plines[plines.length - 1] += ",";
        lines = lines.concat(plines);
      });
      lines.push("  ]" + (sIdx < sections.length - 1 ? "," : ""));
    });
    lines.push("};");
    lines.push("");
    lines.push("/** @deprecated — product-catalog-sync.js স্বয়ংক্রিয় বানায় */");
    lines.push("window.CATEGORY_META = {};");
    lines.push("window.CATEGORY_NAV = [];");
    lines.push("");
    return lines.join("\n");
  }

  function generateCategoryHtml(sec) {
    var title = (sec.menuBn || sec.menu) + " Collection | Muslim Abaya";
    return (
      '<!DOCTYPE html>\n<html lang="bn">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n  <title>' +
      title +
      '</title>\n  <link rel="preconnect" href="https://fonts.googleapis.com">\n  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Hind+Siliguri:wght@400;600;700&display=swap" rel="stylesheet">\n  <link rel="stylesheet" href="site-header.css">\n  <link rel="stylesheet" href="site-footer.css">\n  <link rel="stylesheet" href="shop-page.css?v=474313ab9fc66a60">\n  <link rel="stylesheet" href="category-sidebar.css?v=3c76955e979b087e" id="category-sidebar-css">\n</head>\n<body data-shop-category="' +
      sec.key +
      '">\n  <div id="site-header-mount"></div>\n  <main class="wrap"><div id="list"></div></main>\n  <div id="site-footer-mount"></div>\n  <script defer src="cart-utils.js"></script>\n  <script defer src="site-header.js"></script>\n  <script defer src="product-catalog-sections.js"></script>\n  <script defer src="product-catalog-sync.js"></script>\n  <script defer src="product-config.js"></script>\n  <script defer src="product-utils.js"></script>\n  <script defer src="category-products.js"></script>\n  <script defer src="product-links-data.js"></script>\n  <script defer src="product-catalog-loader.js"></script>\n  <script defer src="category-renderer.js"></script>\n  <script defer src="site-footer.js"></script>\n  <script defer src="shop-category-boot.js"></script>\n</body>\n</html>\n'
    );
  }

  function generateRedirectsSnippet() {
    var lines = ["# নতুন ক্যাটাগরি — _redirects ফাইলের শপ বিভাগে যোগ করুন:", ""];
    sections.forEach(function (sec) {
      var slug = sec.path.replace(/^\//, "") || sec.key;
      lines.push("/" + slug + "              /" + sec.page + "              200");
    });
    lines.push("");
    lines.push("# .html → clean URL (301):");
    sections.forEach(function (sec) {
      lines.push("/" + sec.page + "              " + sec.path + "              301");
    });
    return lines.join("\n");
  }

  function download(content, filename) {
    var blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function collectProductLinkUrls() {
    var data = {};
    sections.forEach(function (sec) {
      var urls = (products[sec.key] || [])
        .map(function (p) {
          return String(p.image || "").trim();
        })
        .filter(Boolean);
      if (urls.length) data[sec.key] = urls;
    });
    return data;
  }

  function generateProductLinksFile() {
    var data = collectProductLinkUrls();
    var lines = [
      "/**",
      " * ═══ সব ক্যাটাগরির প্রোডাক্ট ছবির লিংক — এক জায়গা ═══",
      " * এডিট: product-manager.html (প্রতি প্রোডাক্টে ছবির URL) → সেভ",
      " * আপডেট: " + new Date().toISOString().slice(0, 10),
      " */",
      "window.PRODUCT_LINKS_DATA = {"
    ];
    sections.forEach(function (sec, idx) {
      var key = sec.key;
      var urls = data[key] || [];
      var keyStr = /^[a-z_$][\w$]*$/i.test(key) ? key : '"' + key + '"';
      lines.push("  " + keyStr + ": [");
      urls.forEach(function (url) {
        lines.push(
          '    "' +
            String(url).replace(/\\/g, "\\\\").replace(/"/g, '\\"') +
            '",'
        );
      });
      lines.push("  ]" + (idx < sections.length - 1 ? "," : ""));
    });
    lines.push("};");
    lines.push("");
    return lines.join("\n");
  }

  function generateProductConfigFile() {
    var cfg = cloneJson(window.SITE_LINKS || {});
    if (!cfg.defaults) cfg.defaults = {};
    if (!cfg.defaults.byCategory) cfg.defaults.byCategory = {};
    Object.keys(categoryTypePrices).forEach(function (catKey) {
      if (!cfg.defaults.byCategory[catKey]) cfg.defaults.byCategory[catKey] = {};
      cfg.defaults.byCategory[catKey].priceByType = cloneJson(categoryTypePrices[catKey]);
      var full = categoryTypePrices[catKey]["Full Set"];
      if (full != null) cfg.defaults.byCategory[catKey].price = parseInt(full, 10);
    });
    var lines = [
      "/**",
      " * সাইট কনফিগ — product-manager.html থেকে আপডেট",
      " * আপডেট: " + new Date().toISOString().slice(0, 10),
      " */",
      "window.SITE_LINKS = " + JSON.stringify(cfg, null, 2) + ";",
      ""
    ];
    return lines.join("\n");
  }

  function stripHomeLinksFromProducts() {
    sections.forEach(function (sec) {
      (products[sec.key] || []).forEach(function (p) {
        var lk = String(p.link || "").trim();
        if (!lk || lk === "/" || lk === "index.html" || lk === sec.path) delete p.link;
      });
    });
  }

  // নতুন: GitHub-এ অটো-পাবলিশ (লগইন করা থাকলে) — ব্যর্থ হলেও নিচের local download
  // ব্যাকআপ হিসেবে সবসময় থেকে যাবে, তাই ডেটা হারানোর ঝুঁকি নেই।
  function publishFilesToGitHub(files) {
    if (!window.MaAdmin || !window.MaAdmin.isLoggedIn || !window.MaAdmin.isLoggedIn()) {
      return Promise.resolve({ attempted: false });
    }
    var results = [];
    return files
      .reduce(function (chain, f) {
        return chain.then(function () {
          return window.MaAdmin.publishFile(f.path, f.content, f.message).then(function (res) {
            results.push({ path: f.path, res: res });
          });
        });
      }, Promise.resolve())
      .then(function () {
        return { attempted: true, results: results };
      });
  }

  // ── মিডিয়া লাইব্রেরি: GitHub রিপোর সব ছবি (images/ ফোল্ডার) এক জায়গায়
  // ব্রাউজ/সার্চ/ডিলিট/বাছাই — WordPress-স্টাইল কেন্দ্রীয় Media Library ──
  var mediaLibState = { images: null, loading: false, filter: "", onSelect: null };

  function ensureMediaLibraryDom() {
    if (document.getElementById("pmMediaLibModal")) return;
    var style = document.createElement("style");
    style.textContent =
      "#pmMediaLibModal{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px}" +
      "#pmMediaLibModal[hidden]{display:none}" +
      ".pm-ml-box{background:#fff;border-radius:10px;max-width:960px;width:100%;max-height:86vh;display:flex;flex-direction:column;overflow:hidden}" +
      ".pm-ml-head{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e2e2e2}" +
      ".pm-ml-head h3{margin:0;font-size:16px}" +
      ".pm-ml-close{border:none;background:none;font-size:20px;cursor:pointer;color:#555;line-height:1}" +
      ".pm-ml-search{padding:10px 18px;border-bottom:1px solid #eee}" +
      ".pm-ml-search input{width:100%;padding:8px 10px;border:1px solid #ccc;border-radius:6px;font-size:14px;box-sizing:border-box}" +
      ".pm-ml-body{flex:1;overflow:auto;padding:14px 18px}" +
      ".pm-ml-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px}" +
      ".pm-ml-item{position:relative;border:1px solid #e2e2e2;border-radius:8px;overflow:hidden;cursor:pointer;background:#fafafa}" +
      ".pm-ml-item img{display:block;width:100%;height:100px;object-fit:cover;background:#eee}" +
      ".pm-ml-item .pm-ml-path{font-size:10px;color:#666;padding:4px 6px;word-break:break-all;line-height:1.3;max-height:34px;overflow:hidden}" +
      ".pm-ml-item:hover{border-color:#8a6d3b}" +
      ".pm-ml-del{position:absolute;top:4px;right:4px;background:rgba(211,47,47,.9);color:#fff;border:none;border-radius:50%;width:22px;height:22px;font-size:13px;cursor:pointer;line-height:1}" +
      ".pm-ml-empty{color:#777;padding:30px;text-align:center;font-size:14px}" +
      ".pm-ml-foot{padding:10px 18px;border-top:1px solid #eee;font-size:12px;color:#777}";
    document.head.appendChild(style);

    var modal = document.createElement("div");
    modal.id = "pmMediaLibModal";
    modal.hidden = true;
    modal.innerHTML =
      '<div class="pm-ml-box">' +
      '<div class="pm-ml-head"><h3>মিডিয়া লাইব্রেরি</h3><button type="button" class="pm-ml-close" aria-label="বন্ধ করুন">×</button></div>' +
      '<div class="pm-ml-search"><input type="search" id="pmMlSearch" placeholder="ফাইলের নাম দিয়ে খুঁজুন..."></div>' +
      '<div class="pm-ml-body"><div class="pm-ml-grid" id="pmMlGrid"><p class="pm-ml-empty">লোড হচ্ছে...</p></div></div>' +
      '<div class="pm-ml-foot" id="pmMlFoot"></div>' +
      "</div>";
    document.body.appendChild(modal);

    modal.querySelector(".pm-ml-close").addEventListener("click", closeMediaLibrary);
    modal.addEventListener("click", function (e) {
      if (e.target === modal) closeMediaLibrary();
    });
    document.getElementById("pmMlSearch").addEventListener("input", function (e) {
      mediaLibState.filter = e.target.value || "";
      renderMediaLibGrid();
    });
  }

  function closeMediaLibrary() {
    var modal = document.getElementById("pmMediaLibModal");
    if (modal) modal.hidden = true;
  }

  function renderMediaLibGrid() {
    var grid = document.getElementById("pmMlGrid");
    var foot = document.getElementById("pmMlFoot");
    if (!grid) return;
    if (mediaLibState.loading) {
      grid.innerHTML = '<p class="pm-ml-empty">লোড হচ্ছে...</p>';
      if (foot) foot.textContent = "";
      return;
    }
    var images = mediaLibState.images || [];
    var t = mediaLibState.filter.trim().toLowerCase();
    var filtered = t
      ? images.filter(function (im) {
          return String(im.path || "").toLowerCase().indexOf(t) !== -1;
        })
      : images;
    if (!filtered.length) {
      grid.innerHTML =
        '<p class="pm-ml-empty">' +
        (images.length ? "এই নামে কোনো ছবি পাওয়া যায়নি" : "কোনো ছবি নেই — আগে প্রোডাক্টে ছবি আপলোড করুন") +
        "</p>";
      if (foot) foot.textContent = "";
      return;
    }
    grid.innerHTML = "";
    filtered.forEach(function (im) {
      var item = document.createElement("div");
      item.className = "pm-ml-item";
      item.innerHTML =
        '<img src="' +
        escapeAttr(im.url || resolveImgForPreview(im.path)) +
        '" alt="" loading="lazy">' +
        '<div class="pm-ml-path">' +
        escapeHtml(im.path) +
        "</div>" +
        '<button type="button" class="pm-ml-del" title="মুছুন">×</button>';
      item.addEventListener("click", function (e) {
        if (e.target.classList.contains("pm-ml-del")) return;
        if (typeof mediaLibState.onSelect === "function") {
          mediaLibState.onSelect(im.path);
        }
        closeMediaLibrary();
      });
      item.querySelector(".pm-ml-del").addEventListener("click", function (e) {
        e.stopPropagation();
        if (!confirm("এই ছবিটা স্থায়ীভাবে মুছবেন?\n" + im.path)) return;
        if (!window.MaAdmin || !window.MaAdmin.deleteImage) return;
        window.MaAdmin.deleteImage(im.path).then(function (res) {
          if (!res || !res.ok) {
            toast((res && (res.message || res.error)) || "ছবি মুছতে ব্যর্থ হয়েছে");
            return;
          }
          mediaLibState.images = (mediaLibState.images || []).filter(function (x) {
            return x.path !== im.path;
          });
          renderMediaLibGrid();
          toast("ছবি মুছে ফেলা হয়েছে");
        });
      });
      grid.appendChild(item);
    });
    if (foot) foot.textContent = filtered.length + " / " + images.length + " ছবি";
  }

  function loadMediaLibImages(force) {
    if (mediaLibState.images && !force) {
      renderMediaLibGrid();
      return;
    }
    if (!window.MaAdmin || !window.MaAdmin.listImages) {
      var grid = document.getElementById("pmMlGrid");
      if (grid) grid.innerHTML = '<p class="pm-ml-empty">MaAdmin.listImages পাওয়া যায়নি</p>';
      return;
    }
    mediaLibState.loading = true;
    renderMediaLibGrid();
    window.MaAdmin.listImages()
      .then(function (res) {
        mediaLibState.loading = false;
        if (!res || !res.ok) {
          mediaLibState.images = [];
          renderMediaLibGrid();
          var grid = document.getElementById("pmMlGrid");
          if (grid) {
            grid.innerHTML =
              '<p class="pm-ml-empty">' +
              escapeHtml((res && (res.message || res.error)) || "ছবির তালিকা আনা যায়নি") +
              "</p>";
          }
          return;
        }
        mediaLibState.images = res.images || [];
        renderMediaLibGrid();
      })
      .catch(function (err) {
        mediaLibState.loading = false;
        mediaLibState.images = [];
        renderMediaLibGrid();
        var grid = document.getElementById("pmMlGrid");
        if (grid) {
          grid.innerHTML =
            '<p class="pm-ml-empty">সমস্যা: ' + escapeHtml(err && err.message ? err.message : String(err)) + "</p>";
        }
      });
  }

  function openMediaLibrary(onSelect) {
    if (!window.MaAdmin || !window.MaAdmin.isLoggedIn || !window.MaAdmin.isLoggedIn()) {
      toast("মিডিয়া লাইব্রেরি ব্যবহার করতে Admin লগইন প্রয়োজন");
      return;
    }
    ensureMediaLibraryDom();
    mediaLibState.onSelect = onSelect;
    mediaLibState.filter = "";
    var searchInput = document.getElementById("pmMlSearch");
    if (searchInput) searchInput.value = "";
    document.getElementById("pmMediaLibModal").hidden = false;
    loadMediaLibImages(false);
  }
  window.openMediaLibrary = openMediaLibrary;

  function saveAll() {
    var saveButton = document.getElementById("pmSave");
    if (saveButton.disabled) return;
    stripHomeLinksFromProducts();

    var sectionsContent = generateSectionsFile();
    var productsContent = generateProductsFile();
    var linksContent = generateProductLinksFile();
    var configContent = Object.keys(categoryTypePrices).length ? generateProductConfigFile() : null;

    function downloadAllLocal() {
      download(sectionsContent, "product-catalog-sections.js");
      setTimeout(function () {
        download(productsContent, "category-products.js");
      }, 400);
      setTimeout(function () {
        download(linksContent, "product-links-data.js");
      }, 800);
      if (configContent) {
        setTimeout(function () {
          download(configContent, "product-config.js");
        }, 1200);
      }
    }

    var newSections = sections.filter(function (sec) {
      var orig = (window.CATALOG_SECTIONS || []).find(function (s) {
        return s.key === sec.key;
      });
      return !orig;
    });

    // নতুন ক্যাটাগরি HTML ফাইল অটো-পাবলিশ হয় না — ম্যানুয়াল আপলোড লাগবে,
    // তাই এক্ষেত্রে লোকাল ডাউনলোড দরকারই থাকে।
    if (newSections.length) {
      downloadAllLocal();
      setTimeout(function () {
        newSections.forEach(function (sec, i) {
          setTimeout(function () {
            download(generateCategoryHtml(sec), sec.page);
          }, i * 350);
        });
      }, 800);
      setTimeout(function () {
        download(generateRedirectsSnippet(), "_redirects-new-categories.txt");
      }, 800 + newSections.length * 400);
      toast("৩টি+ ফাইল ডাউনলোড হয়েছে (+ নতুন ক্যাটাগরি HTML — এগুলো ম্যানুয়ালি আপলোড করুন)");
      return;
    }

    // GitHub-এ অটো-পাবলিশ চেষ্টা (Admin লগইন থাকলেই কাজ করবে)। শুধু লগইন করা না
    // থাকলে বা পাবলিশ ব্যর্থ হলেই লোকাল ফাইল ডাউনলোড হবে (ব্যাকআপ হিসেবে) —
    // সফল হলে আর অটো-ডাউনলোড হবে না।
    var publishingSnapshot = catalogSnapshot();
    saveButton.disabled = true;
    setSaveStatus("GitHub-এ সেভ হচ্ছে… অপেক্ষা করুন।");
    toast("GitHub-এ পাবলিশ হচ্ছে...");

    var files = [
      { path: "category-products.js", content: productsContent, message: "Update products — Admin Panel থেকে" },
      { path: "product-links-data.js", content: linksContent, message: "Update product links — Admin Panel থেকে" },
      { path: "product-catalog-sections.js", content: sectionsContent, message: "Update catalog sections — Admin Panel থেকে" }
    ];
    if (configContent) {
      files.push({ path: "product-config.js", content: configContent, message: "Update product config — Admin Panel থেকে" });
    }

    publishFilesToGitHub(files).then(function (out) {
      saveButton.disabled = false;
      if (!out.attempted) {
        setSaveStatus("সাইটে সেভ হয়নি। Admin লগইন প্রয়োজন; ব্যাকআপ ফাইল ডাউনলোড হয়েছে।");
        downloadAllLocal();
        toast("লোকাল ফাইল ডাউনলোড হয়েছে — GitHub অটো-পাবলিশের জন্য Admin লগইন করুন (admin-login.html)");
        return;
      }
      var failed = out.results.filter(function (r) {
        return !r.res || !r.res.ok;
      });
      if (!failed.length) {
        savedSnapshot = publishingSnapshot;
        setSaveStatus("✅ GitHub-এ সেভ হয়েছে। সাইটের Deploy শেষ হলে পরিবর্তন দেখা যাবে।");
        toast("✅ GitHub-এ সেভ সফল! সাইটের Deploy সম্পন্ন হওয়া পর্যন্ত অপেক্ষা করুন।");
      } else {
        setSaveStatus("⚠️ কিছু ফাইল সেভ হয়নি। আবার Save চাপুন; ব্যাকআপ ডাউনলোড হয়েছে।");
        downloadAllLocal();
        var firstErr = failed[0].res ? failed[0].res.message || failed[0].res.error : "অজানা সমস্যা";
        toast(
          "⚠️ " + failed.length + "টি ফাইল পাবলিশ ব্যর্থ (" + firstErr + ") — ডাউনলোড হওয়া ফাইল ম্যানুয়ালি আপলোড করুন"
        );
      }
    }).catch(function () {
      saveButton.disabled = false;
      setSaveStatus("⚠️ সংযোগ সমস্যায় সেভ নিশ্চিত হয়নি। আবার Save চাপুন।");
      toast("সেভ ব্যর্থ — আবার চেষ্টা করুন।");
    });
  }

  document.getElementById("pmSave").addEventListener("click", saveAll);
  var chkBtn = document.getElementById("pmCheckImages");
  if (chkBtn) chkBtn.addEventListener("click", checkAllImages);

  document.getElementById("pmReload").addEventListener("click", function () {
    if (savedSnapshot !== catalogSnapshot() && !confirm("সেভ না করা পরিবর্তন বাদ দিয়ে আবার লোড করবেন?")) return;
    loadState();
    savedSnapshot = catalogSnapshot();
    overviewSelected = {};
    renderCatList();
    renderMain();
    setSaveStatus("সাইটের বর্তমান ডেটা লোড হয়েছে।");
    toast("সাইট থেকে আবার লোড হয়েছে");
  });

  document.getElementById("pmAddCategory").addEventListener("click", function () {
    openCategoryModal(null);
  });

  document.getElementById("pmCatModalClose").addEventListener("click", function () {
    document.getElementById("pmCatModal").hidden = true;
  });

  loadState();
  renderCatList();
  renderMain();
  savedSnapshot = catalogSnapshot();
  window.addEventListener("beforeunload", function (event) {
    if (savedSnapshot !== catalogSnapshot()) { event.preventDefault(); event.returnValue = ""; }
  });
})();
