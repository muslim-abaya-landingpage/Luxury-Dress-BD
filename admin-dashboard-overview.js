/* Dashboard top part: four totals with a comparison, the last 30 days of orders, best sellers and order status.
   Everything is drawn from the AdminAnalyticsV2 answer that admin-dashboard-features.js already loads for the
   chosen time; only the all-time best sellers (used when the chosen time has none) and the courier balance are
   extra requests. Older servers do not send previous/activity/statusCounts: those parts then say so. */
(function (root) {
  "use strict";
  var NAMES = { today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", all: "All time", custom: "Custom dates" };
  var VERSUS = { today: "vs yesterday", "7d": "vs previous 7 days", "30d": "vs previous 30 days", month: "vs last month", custom: "vs previous period" };
  // Fixed order and colours; neighbours in the ring stay apart for colour-blind readers too.
  var STATUSES = [
    ["pending", "Pending", "admin-orders.html?status=Pending"], ["noresponse", "No Response", "admin-orders.html?status=No%20Response"],
    ["confirmed", "Confirmed", "admin-orders.html?status=Confirmed"], ["shipped", "Shipped", "admin-orders.html?status=Shipped"],
    ["delivered", "Delivered", "admin-orders.html?status=Delivered"], ["fake", "Fake", "admin-orders.html?view=archive&tab=fake"],
    ["cancelled", "Cancelled / returned", "admin-orders.html?view=archive&tab=cancelled"], ["other", "Other", "admin-orders.html"]
  ];

  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }
  function group(n) { return num(n).toLocaleString("en-US", { maximumFractionDigits: 0 }); }

  /** { dir: "up" | "down" | "same" | "", text } for a total and the same total one period earlier. */
  function compare(now, before, range) {
    if (range === "all") return { dir: "", text: "All time" };
    if (before == null) return { dir: "", text: NAMES[range] || "" };
    var versus = VERSUS[range] || VERSUS.custom;
    now = num(now); before = num(before);
    if (now === before) return { dir: "same", text: "Same " + versus };
    if (before <= 0) return { dir: now > before ? "up" : "down", text: "Was " + group(before) + " · " + versus };
    var pct = (now - before) / before * 100;
    return { dir: pct > 0 ? "up" : "down", text: (pct > 0 ? "+" : "−") + Math.abs(pct).toFixed(1).replace(/\.0$/, "") + "% " + versus };
  }

  function statusKey(raw) {
    var s = String(raw || "").trim().toLowerCase();
    if (!s || /pend|অপেক্ষ/.test(s)) return "pending";
    if (s === "no response") return "noresponse";
    if (/fake|fraud/.test(s)) return "fake";
    if (/cancel|return|refund|বাতিল|ফেরত/.test(s)) return "cancelled";
    if (/not[\s_-]*deliver|undeliver|fail|partial/.test(s)) return "other";
    if (/deliver/.test(s)) return "delivered";
    if (/ship/.test(s)) return "shipped";
    if (/confirm|process/.test(s)) return "confirmed";
    return "other";
  }
  /** [{ key, label, href, count }] in the fixed order, only statuses that have orders. */
  function statusRows(data) {
    var counts = {}, s = data.summary || {};
    if (data.statusCounts) Object.keys(data.statusCounts).forEach(function (k) { var g = statusKey(k); counts[g] = (counts[g] || 0) + num(data.statusCounts[k]); });
    else {
      counts = { pending: num(s.pendingCount), confirmed: num(s.confirmedCount), shipped: num(s.shippedCount), delivered: num(s.deliveredCount), cancelled: num(s.cancelledCount) + num(s.returnedCount), fake: num(s.fakeCount) };
      var known = counts.pending + counts.confirmed + counts.shipped + counts.delivered + counts.cancelled;
      if (num(s.totalOrders) > known) counts.other = num(s.totalOrders) - known;
    }
    return STATUSES.filter(function (x) { return counts[x[0]] > 0; }).map(function (x) { return { key: x[0], label: x[1], href: x[2], count: counts[x[0]] }; });
  }
  /** Round steps for the count axis: at most five lines, whole orders only. */
  function axis(max) {
    var step = 1, steps = [1, 2, 5];
    for (var i = 0; Math.ceil(max / step) > 4; i++) step = steps[i % 3] * Math.pow(10, Math.floor(i / 3));
    var top = Math.max(step * Math.ceil(max / step), step * 2), out = [];
    for (var v = 0; v <= top; v += step) out.push(v);
    return out;
  }
  // Old orders kept the size, count and price inside the name: "Baby Pink · Body 42 · Length 50 × 1 pcs = ৳550".
  function shortName(name) { return String(name || "").replace(/\s*(?:\(Body\b|·\s*Body\b|×\s*\d).*$/i, "").trim() || String(name || ""); }
  function nameKey(name) {
    return String(name || "").replace(/^\s*\d+\.\s*/, "").replace(/\s*[×x]\s*\d+.*$/i, "").replace(/(\s*\[[^\]]*\])+\s*(\(.*\))?\s*$/, "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  /**
   * Finds the shop product of a sold row: by ID (also an earlier ID), by the exact name, else by a short old name that
   * begins the name of one product only ("Baby Pink" -> "Baby Pink Floral Print ..."). Two candidates or none = null:
   * a wrong photo is worse than no photo.
   */
  function productFinder(all) {
    var ids = {}, names = {}, old = {};
    Object.keys(all || {}).forEach(function (k) { (Array.isArray(all[k]) ? all[k] : []).forEach(function (p) {
      if (!p) return;
      if (p.id && !ids[p.id]) ids[p.id] = p;
      (Array.isArray(p.formerIds) ? p.formerIds : []).forEach(function (id) { if (!old[id]) old[id] = p; });
      var n = nameKey(p.name); if (n && !names[n]) names[n] = p;
    }); });
    return function (row) {
      var id = String(row.productId || "").split(/::|\||#/)[0], key = nameKey(shortName(row.name));
      var exact = ids[id] || old[id] || names[nameKey(row.name)] || names[key];
      if (exact) return exact;
      if (key.split(" ").length < 2) return null;
      var found = [];
      Object.keys(names).forEach(function (n) { if (n.indexOf(key + " ") === 0 && found.indexOf(names[n]) < 0) found.push(names[n]); });
      return found.length === 1 ? found[0] : null;
    };
  }

  /** Rows of the same shop product (old name, earlier ID, new ID) become one before the best sellers are chosen. */
  function mergeRows(rows, find) {
    var byId = {}, out = [];
    rows.forEach(function (row) {
      var p = find(row), key = p && p.id;
      if (key && byId[key]) { byId[key].qty += num(row.qty); return; }
      var copy = { productId: row.productId, name: row.name, qty: num(row.qty) };
      if (key) byId[key] = copy;
      out.push(copy);
    });
    return out.sort(function (a, b) { return b.qty - a.qty; });
  }

  var api = { mergeRows: mergeRows, compare: compare, statusRows: statusRows, axis: axis, productFinder: productFinder };
  if (typeof module === "object" && module.exports) { module.exports = api; return; }

  var doc = root.document;
  function byId(id) { return doc.getElementById(id); }
  function el(tag, className, text) { var n = doc.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; }
  function svg(tag, attrs) { var n = doc.createElementNS("http://www.w3.org/2000/svg", tag); Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); }); return n; }
  function empty(node, text) { node.replaceChildren(el("p", "dv-empty", text)); }
  function dayLabel(key) { return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(key + "T00:00:00Z")); }

  function paintTrend(id, now, before, range) {
    var node = byId(id), c = compare(now, before, range);
    node.className = "dv-trend" + (c.dir ? " is-" + c.dir : "");
    node.textContent = (c.dir === "up" ? "▲ " : c.dir === "down" ? "▼ " : "") + c.text;
  }
  function paintTotals(data) {
    var s = data.summary || {}, p = data.previous || {}, has = !!data.previous;
    byId("dvItems").textContent = typeof s.itemCount === "number" ? group(s.itemCount) : "—";
    var net = typeof s.netOrderValue === "number" ? s.netOrderValue : s.totalOrderValue;
    paintTrend("dvCmpOrders", s.totalOrders, has ? p.totalOrders : null, data.range);
    paintTrend("dvCmpSales", net, has ? p.netOrderValue : null, data.range);
    paintTrend("dvCmpItems", s.itemCount, has ? p.itemCount : null, data.range);
    paintTrend("dvCmpCustomers", s.customerCount, has ? p.customerCount : null, data.range);
  }

  function paintActivity(days) {
    var box = byId("dvActivity"), facts = byId("dvActivityFacts");
    facts.replaceChildren();
    if (!Array.isArray(days) || !days.length) { empty(box, "The daily numbers are not available yet."); return; }
    var total = 0, best = 0;
    days.forEach(function (d) { total += num(d.orders); best = Math.max(best, num(d.orders)); });
    [["Total", group(total)], ["Avg / day", (total / days.length).toFixed(1).replace(/\.0$/, "")], ["Best", group(best)]].forEach(function (f) {
      var item = el("span", "", f[0] + " "); item.appendChild(el("b", "", f[1])); facts.appendChild(item);
    });
    var ticks = axis(best), top = ticks[ticks.length - 1];
    var plot = el("div", "dv-plot"), grid = el("div", "dv-grid"), bars = el("ul", "dv-bars"), tip = el("div", "dv-tip");
    ticks.forEach(function (t) { var line = el("i", "", String(t)); line.style.bottom = (t / top * 100) + "%"; grid.appendChild(line); });
    grid.setAttribute("aria-hidden", "true"); tip.hidden = true; tip.setAttribute("aria-hidden", "true");
    function show(li, d) {
      tip.replaceChildren(el("b", "", num(d.orders) + (num(d.orders) === 1 ? " order" : " orders")), el("span", "", "৳" + group(d.sales) + " · " + dayLabel(d.day)));
      tip.hidden = false;
      var left = li.offsetLeft + li.offsetWidth / 2, half = tip.offsetWidth / 2;
      tip.style.left = Math.min(Math.max(left, half), bars.offsetWidth - half) + "px";
    }
    function hide() { tip.hidden = true; }
    days.forEach(function (d, i) {
      var n = num(d.orders), li = el("li", "dv-bar" + (n === best && n ? " is-best" : ""));
      li.tabIndex = 0;
      li.setAttribute("aria-label", dayLabel(d.day) + ": " + n + (n === 1 ? " order" : " orders") + ", ৳" + group(d.sales));
      var fill = el("i"); fill.style.height = (n / top * 100) + "%";
      if (n) fill.appendChild(el("b", "", String(n)));
      li.appendChild(fill);
      if (i % 5 === 4) li.appendChild(el("span", "", dayLabel(d.day)));
      li.addEventListener("pointerenter", function () { show(li, d); });
      li.addEventListener("focus", function () { show(li, d); });
      li.addEventListener("pointerleave", hide); li.addEventListener("blur", hide);
      bars.appendChild(li);
    });
    plot.append(grid, bars, tip);
    box.replaceChildren(plot);
  }

  function paintStatus(data) {
    var box = byId("dvStatus"), rows = statusRows(data), total = rows.reduce(function (a, r) { return a + r.count; }, 0);
    byId("dvStatusScope").textContent = NAMES[data.range] || "";
    if (!total) { empty(box, "No orders found for this period."); return; }
    var R = 42, C = 2 * Math.PI * R, gap = rows.length > 1 ? 2 : 0, at = 0;
    var ring = svg("svg", { viewBox: "0 0 100 100", "class": "dv-ring", "aria-hidden": "true" });
    rows.forEach(function (r) {
      var len = r.count / total * C;
      var arc = svg("circle", { cx: 50, cy: 50, r: R, fill: "none", "stroke-width": 13, "stroke-dasharray": Math.max(len - gap, .8) + " " + C, "stroke-dashoffset": -at, transform: "rotate(-90 50 50)", "class": "dv-s-" + r.key });
      var t = svg("title", {}); t.textContent = r.label + ": " + r.count; arc.appendChild(t); ring.appendChild(arc);
      at += len;
    });
    var wrap = el("div", "dv-ring-wrap"), mid = el("p", "dv-ring-mid"), list = el("ul", "dv-legend");
    mid.append(el("b", "", group(total)), el("span", "", total === 1 ? "order" : "orders"));
    wrap.append(ring, mid);
    rows.forEach(function (r) {
      var li = el("li"), a = el("a"); a.href = r.href;
      a.append(el("i", "dv-s-" + r.key), el("span", "", r.label), el("b", "", group(r.count)), el("small", "", Math.round(r.count / total * 100) + "%"));
      li.appendChild(a); list.appendChild(li);
    });
    box.replaceChildren(wrap, list);
  }

  // Photos and prices come from the site's own product list, matched by productFinder.
  var catalog = null;
  function loadCatalog() {
    if (catalog) return catalog;
    catalog = new Promise(function (done) {
      if (root.CATEGORY_PRODUCTS) { done(root.CATEGORY_PRODUCTS); return; }
      var sc = doc.createElement("script");
      sc.src = "/category-products.js?v=" + Math.floor(Date.now() / 3600000);
      sc.onload = function () { done(root.CATEGORY_PRODUCTS || {}); };
      sc.onerror = function () { catalog = null; done({}); };
      doc.head.appendChild(sc);
    }).then(productFinder);
    return catalog;
  }
  var topNo = 0;
  function paintTop(rows, scope) {
    var mine = ++topNo, box = byId("admOverviewTopProducts");
    byId("dvTopScope").textContent = scope;
    if (!rows.length) { empty(box, "No top products found."); return; }
    loadCatalog().then(function (find) {
      if (mine !== topNo) return;
      var table = el("table", "dv-table"), head = el("thead"), tr = el("tr"), body = el("tbody");
      ["Image", "Name", "Sold", "Price"].forEach(function (h) { var th = el("th", "", h); th.scope = "col"; tr.appendChild(th); });
      head.appendChild(tr);
      mergeRows(rows, find).slice(0, 6).forEach(function (row) {
        var p = find(row), line = el("tr"), pic = el("td"), thumb = el("span", "dv-thumb"), name = el("td", "dv-name");
        var src = p && (p.image || (Array.isArray(p.images) && p.images[0]));
        if (src) { var im = new Image(); im.alt = ""; im.loading = "lazy"; im.decoding = "async"; im.onerror = function () { im.remove(); thumb.classList.add("is-none"); }; im.src = src; thumb.appendChild(im); }
        else { thumb.classList.add("is-none"); thumb.title = "This product is no longer in the shop, so it has no photo."; }
        pic.appendChild(thumb);
        name.appendChild(el("span", "", (p && p.name) || shortName(row.name) || "—"));
        line.append(pic, name, el("td", "dv-n", group(row.qty)), el("td", "dv-n", p && num(p.price) ? "৳" + group(p.price) : "—"));
        body.appendChild(line);
      });
      table.append(head, body);
      box.replaceChildren(table);
    });
  }
  var allTime = null;
  function showTop(data) {
    var rows = Array.isArray(data.topProducts) ? data.topProducts : [];
    if (rows.length || data.range === "all") { paintTop(rows, NAMES[data.range] || ""); return; }
    // Nothing sold in this time: the all-time list is more useful than an empty box, and says that it is all-time.
    var mine = ++topNo;
    if (!allTime) allTime = root.MaAdmin.getAnalyticsV2({ range: "all" }).then(function (d) { return (d && d.topProducts) || []; });
    allTime.then(function (list) { if (mine === topNo) paintTop(list, "All time"); }, function () {
      allTime = null;
      if (mine === topNo) paintTop([], NAMES[data.range] || "");
    });
  }

  root.MaDashOverview = {
    render: function (data) {
      byId("dvError").hidden = true;
      if (data.range === "all") allTime = Promise.resolve(data.topProducts || []);
      paintTotals(data); paintActivity(data.activity); paintStatus(data); showTop(data);
    },
    // While another time loads, the last numbers stay in place, dimmed.
    busy: function (on) { doc.querySelector(".adm-main").classList.toggle("dv-busy", !!on); },
    fail: function (message) { var n = byId("dvError"); n.textContent = message; n.hidden = false; }
  };

  // The stock count in the top bar mirrors the stock alert section, so there is one source.
  var stock = byId("admStockAlertCount"), badge = byId("dvStockCount");
  function syncStock() { var t = stock.textContent.trim(); badge.textContent = "(" + (t || "—") + ")"; badge.parentNode.classList.toggle("is-clear", t === "0"); }
  if (stock && badge) { syncStock(); new MutationObserver(syncStock).observe(stock, { childList: true, characterData: true, subtree: true }); }

  var balance = byId("dvBalance");
  if (balance) balance.addEventListener("click", function () {
    balance.disabled = true; balance.textContent = "Checking…"; balance.classList.remove("is-bad");
    root.MaAdmin.call("AdminCourierBalance", {}, { timeoutMs: 20000 }).then(function (r) {
      if (!r || !r.ok || !Number.isFinite(Number(r.balance))) throw new Error((r && r.message) || "");
      balance.textContent = "Steadfast " + (num(r.balance) < 0 ? "−" : "") + "৳" + group(Math.abs(num(r.balance))); balance.title = "Balance held by Steadfast. Press to check again.";
    }).catch(function (err) {
      balance.textContent = "Balance unavailable"; balance.classList.add("is-bad"); balance.title = String(err && err.message || "") || "Try again later.";
    }).then(function () { balance.disabled = false; });
  });
})(typeof window !== "undefined" ? window : globalThis);
