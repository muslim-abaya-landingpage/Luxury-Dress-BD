(function () {
  "use strict";
  var ALL_KEYS = ["abaya", "cover-up", "premium-two-piece", "tops-kurti", "embroidery", "hijab", "panjabi", "three-piece-dress"];
  var sections = (window.CATALOG_SECTIONS || []).filter(function (s) { return ALL_KEYS.indexOf(s.key) !== -1; });
  var mount = document.getElementById("plSections");
  if (!mount) return;
  var state = {};
  var activeKey = sections[0] ? sections[0].key : "";
  var searchTerm = "";
  var dirty = false;

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }
  function getData() { return window.PRODUCT_LINKS_DATA || window.PRODUCT_IMAGE_LISTS || {}; }
  function productList(key) { return (window.CATEGORY_PRODUCTS && window.CATEGORY_PRODUCTS[key]) || []; }
  function imageOf(p) { return p && (p.image || p.img || p.imageCard) || ""; }
  function urlList(key) { return Array.isArray(getData()[key]) ? getData()[key].filter(Boolean).map(String) : []; }
  function productsFor(key) {
    var rows = productList(key).filter(function (p) { return p && imageOf(p); });
    var ordered = urlList(key);
    if (!ordered.length) return rows;
    var byImage = rows.slice();
    var result = [];
    ordered.forEach(function (url) {
      var i = byImage.findIndex(function (p) { return imageOf(p) === url; });
      if (i !== -1) result.push(byImage.splice(i, 1)[0]);
    });
    return result.concat(byImage);
  }
  function markDirty() { dirty = true; updateSummary(); }
  function toast(message) {
    var el = document.getElementById("plToast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    window.setTimeout(function () { el.classList.remove("show"); }, 3200);
  }
  function updateSummary() {
    var total = 0, active = 0;
    sections.forEach(function (s) {
      var list = state[s.key] || [];
      total += list.length;
      active += list.filter(function (p) { return p.enabled; }).length;
    });
    var count = document.getElementById("plSummary");
    if (count) count.textContent = active + " selected · " + total + " catalog products";
    var status = document.getElementById("plSaveStatus");
    if (status) status.textContent = dirty ? "Unsaved changes" : "All changes exported";
  }
  function renderTabs() {
    var tabs = document.getElementById("plCategoryTabs");
    if (!tabs) return;
    tabs.innerHTML = sections.map(function (s) {
      var n = (state[s.key] || []).filter(function (p) { return p.enabled; }).length;
      return '<button type="button" class="pl-tab' + (s.key === activeKey ? ' is-active' : '') + '" data-category="' + esc(s.key) + '">' +
        '<span>' + esc(s.menu) + '</span><small>' + n + ' selected</small></button>';
    }).join("");
    tabs.querySelectorAll("[data-category]").forEach(function (button) {
      button.addEventListener("click", function () {
        activeKey = button.getAttribute("data-category");
        renderTabs(); renderActive();
      });
    });
  }
  function renderActive() {
    var host = document.getElementById("plActiveCategory");
    var sec = sections.find(function (s) { return s.key === activeKey; });
    if (!host || !sec) return;
    var all = state[activeKey] || [];
    var visible = all.filter(function (p) {
      return !searchTerm || (String(p.name || "").toLowerCase().indexOf(searchTerm) !== -1) ||
        (String(p.id || "").toLowerCase().indexOf(searchTerm) !== -1);
    });
    host.innerHTML = '<div class="pl-category-heading"><div><span class="pl-eyebrow">CATEGORY PAGE</span><h2>' + esc(sec.menu) +
      '</h2><p>' + esc(sec.page) + ' · ' + all.length + ' products</p></div><a class="pl-preview-page" href="' + esc(sec.page) + '" target="_blank" rel="noopener">Open page ↗</a></div>' +
      '<div class="pl-list-toolbar"><label class="pl-search"><span>Search products</span><input id="plSearch" type="search" placeholder="Product name or ID…" value="' + esc(searchTerm) + '"></label>' +
      '<div class="pl-order-hint">Use ↑ ↓ to change display order</div></div>' +
      '<div class="pl-product-list">' + (visible.length ? visible.map(function (p) {
        var index = all.indexOf(p);
        var image = imageOf(p);
        return '<article class="pl-product-row' + (p.enabled ? '' : ' is-muted') + '" data-index="' + index + '">' +
          '<label class="pl-include"><input type="checkbox" data-toggle="' + index + '"' + (p.enabled ? ' checked' : '') + '><span class="sr-only">Show product</span></label>' +
          '<img class="pl-product-image" src="' + esc(image) + '" alt="" loading="lazy" onerror="this.classList.add(\'is-broken\');this.removeAttribute(\'src\')">' +
          '<div class="pl-product-info"><strong>' + esc(p.name || "Unnamed product") + '</strong><small>' + esc(p.id || "No product ID") + '</small></div>' +
          '<div class="pl-product-price">' + (p.price != null ? '৳' + esc(p.price) : '—') + '</div>' +
          '<div class="pl-row-actions"><button type="button" data-up="' + index + '" aria-label="Move up" title="Move up"' + (index === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" data-down="' + index + '" aria-label="Move down" title="Move down"' + (index === all.length - 1 ? ' disabled' : '') + '>↓</button></div></article>';
      }).join("") : '<div class="pl-empty">No matching products found in this category.</div>') + '</div>';
    var search = document.getElementById("plSearch");
    if (search) search.addEventListener("input", function () { searchTerm = search.value.trim().toLowerCase(); renderActive(); var next = document.getElementById("plSearch"); if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); } });
    host.querySelectorAll("[data-toggle]").forEach(function (el) {
      el.addEventListener("change", function () { all[Number(el.getAttribute("data-toggle"))].enabled = el.checked; markDirty(); renderTabs(); renderActive(); });
    });
    host.querySelectorAll("[data-up],[data-down]").forEach(function (el) {
      el.addEventListener("click", function () {
        var from = Number(el.hasAttribute("data-up") ? el.getAttribute("data-up") : el.getAttribute("data-down"));
        var to = from + (el.hasAttribute("data-up") ? -1 : 1);
        if (to < 0 || to >= all.length) return;
        var moved = all.splice(from, 1)[0]; all.splice(to, 0, moved);
        markDirty(); renderActive();
      });
    });
  }
  function buildState() {
    sections.forEach(function (sec) {
      var ordered = productsFor(sec.key);
      var selectedUrls = urlList(sec.key);
      state[sec.key] = ordered.map(function (p) {
        return { id: p.id || "", name: p.name || "", image: imageOf(p), price: p.price, enabled: !selectedUrls.length || selectedUrls.indexOf(imageOf(p)) !== -1 };
      });
    });
  }
  function collect() {
    var out = {};
    sections.forEach(function (sec) {
      var rows = (state[sec.key] || []).filter(function (p) { return p.enabled && p.image; });
      if (rows.length) out[sec.key] = rows.map(function (p) { return p.image; });
    });
    return out;
  }
  function download(content, filename) {
    var blob = new Blob([content], {type:"text/javascript;charset=utf-8"});
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a"); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function generateFile(data) {
    var lines = ["/** Product image order/visibility overrides. Generated by Product Links Manager. */", "window.PRODUCT_LINKS_DATA = {"];
    sections.forEach(function (sec, i) {
      lines.push("  " + JSON.stringify(sec.key) + ": " + JSON.stringify(data[sec.key] || []) + (i < sections.length - 1 ? "," : ""));
    });
    lines.push("};", "");
    return lines.join("\n");
  }
  document.getElementById("plSave").addEventListener("click", function () {
    download(generateFile(collect()), "product-links-data.js");
    toast("Backup file downloaded. This does not publish — use \"Publish to Live Site\" for that.");
  });
  document.getElementById("plPublish").addEventListener("click", function () {
    var btn = document.getElementById("plPublish");
    if (!window.MaAdmin || typeof window.MaAdmin.publishFile !== "function") {
      toast("Publish feature not available — অ্যাডমিন সেশন লোড হয়নি, পেজ রিলোড করে আবার চেষ্টা করুন।");
      return;
    }
    var content = generateFile(collect());
    btn.disabled = true;
    var originalLabel = btn.textContent;
    btn.textContent = "Publishing…";
    window.MaAdmin.publishFile("product-links-data.js", content, "Update product-links-data.js — Product Link Manager থেকে")
      .then(function (res) {
        btn.disabled = false;
        btn.textContent = originalLabel;
        if (res && res.ok) {
          dirty = false; updateSummary();
          toast("লাইভ সাইটে পাবলিশ হয়েছে। প্রায় ১ মিনিটের মধ্যে ডিপ্লয় হয়ে যাবে।");
        } else {
          toast("পাবলিশ ব্যর্থ: " + ((res && (res.message || res.error)) || "অজানা সমস্যা") + " — নিচে \"Export Changes\" দিয়ে ফাইল ডাউনলোড করে ম্যানুয়ালি বসাতে পারেন।");
        }
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = originalLabel;
        toast("পাবলিশ ব্যর্থ: " + (err && err.message || err) + " — নিচে \"Export Changes\" দিয়ে ফাইল ডাউনলোড করে ম্যানুয়ালি বসাতে পারেন।");
      });
  });
  document.getElementById("plImport").addEventListener("click", function () {
    buildState(); dirty = true; renderTabs(); renderActive(); updateSummary();
    toast("Latest Product Manager catalog loaded. Review selections and order, then export.");
  });
  document.getElementById("plPreview").addEventListener("click", function () {
    window.PRODUCT_LINKS_DATA = collect();
    if (typeof window.applyProductLinks === "function") window.applyProductLinks();
    toast("Preview data applied in this browser session. Open a category page to review.");
  });
  buildState(); renderTabs(); renderActive(); updateSummary();
})();