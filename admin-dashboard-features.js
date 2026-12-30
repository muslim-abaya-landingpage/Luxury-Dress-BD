(function () {
  "use strict";

  var ALERT_POLL_MS = 5 * 60 * 1000;
  var DASHBOARD_CACHE_MS = 60 * 1000;
  var TASK_LIMIT = 1000;
  var state = {
    alertBusy: false,
    taskBusy: false,
    stockBaseline: false,
    inboxBaseline: false,
    stockSignature: [],
    inboxUnread: {},
    desktopEnabled: false,
    analyticsBusy: false,
    lifetimeBusy: false,
    lastTaskRefresh: 0
  };

  function byId(id) { return document.getElementById(id); }
  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function money(value) {
    var amount = Number(value) || 0;
    return "৳" + amount.toLocaleString("en-US", { maximumFractionDigits: 0 });
  }
  function percent(value) { return ((Number(value) || 0) * 100).toFixed(1) + "%"; }
  function safeText(value, fallback) { return String(value == null || value === "" ? (fallback || "—") : value); }
  function errorText(error) {
    var message = String(error && (error.code || error.message) || "").toUpperCase();
    if (/INVALID_TOKEN|EXPIRED|NOT_ADMIN|NO_TOKEN|NOT_LOGGED_IN/.test(message)) return "অ্যাডমিন সেশন শেষ হয়েছে—আবার লগ ইন করুন।";
    if (/TIMEOUT/.test(message)) return "সার্ভার সাড়া দিতে সময় নিচ্ছে—কিছুক্ষণ পরে আবার চেষ্টা করুন।";
    if (message.indexOf("API_MISSING") !== -1) return "অ্যাডমিন API কনফিগার করা নেই।";
    if (message.indexOf("INVALID_DATE_RANGE") !== -1) return "তারিখের সীমা সঠিক নয়।";
    return "সার্ভার থেকে ডেটা পাওয়া যায়নি। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।";
  }
  function setStatus(id, text, isError) {
    var node = byId(id);
    if (!node) return;
    node.textContent = text;
    node.classList.toggle("is-error", !!isError);
  }
  function cachedResult(recordType, fields, maxAgeMs) {
    if (!window.MaAdmin || typeof MaAdmin.cached !== "function") return null;
    try { return MaAdmin.cached(recordType, fields, maxAgeMs == null ? ALERT_POLL_MS : maxAgeMs); } catch (e) { return null; }
  }
  function dateTimeDhaka() {
    return new Intl.DateTimeFormat("bn-BD", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(new Date());
  }
  function storedDesktopOptIn() {
    try { return localStorage.getItem("ma_admin_desktop_alerts") === "1"; } catch (e) { return false; }
  }
  function setDesktopOptIn(value) {
    state.desktopEnabled = !!value;
    try { localStorage.setItem("ma_admin_desktop_alerts", state.desktopEnabled ? "1" : "0"); } catch (e) {}
    updateDesktopButton();
  }
  function updateDesktopButton() {
    var button = byId("admDesktopAlerts");
    if (!button) return;
    if (!("Notification" in window)) {
      button.hidden = true;
      setStatus("admDesktopStatus", "এই ব্রাউজারে ডেস্কটপ নোটিফিকেশন সমর্থিত নয়।", false);
      return;
    }
    button.hidden = false;
    var granted = Notification.permission === "granted";
    var enabled = granted && state.desktopEnabled;
    button.textContent = enabled ? "ডেস্কটপ অ্যালার্ট বন্ধ করুন" : "ডেস্কটপ অ্যালার্ট চালু করুন";
    button.setAttribute("aria-pressed", enabled ? "true" : "false");
    if (Notification.permission === "denied") setStatus("admDesktopStatus", "ব্রাউজার সেটিংসে নোটিফিকেশন ব্লক করা আছে।", true);
    else if (enabled) setStatus("admDesktopStatus", "অ্যালার্ট শুধু এই ড্যাশবোর্ড খোলা থাকলে দেখাবে।", false);
    else setStatus("admDesktopStatus", "অনুমতি দিলে নতুন অ্যালার্ট ডেস্কটপে দেখানো হবে।", false);
  }
  function requestDesktopPermission() {
    if (!("Notification" in window)) return;
    if (state.desktopEnabled && Notification.permission === "granted") {
      setDesktopOptIn(false);
      return;
    }
    Notification.requestPermission().then(function (permission) {
      if (permission === "granted") setDesktopOptIn(true);
      else {
        setDesktopOptIn(false);
        setStatus("admDesktopStatus", permission === "denied" ? "ব্রাউজার সেটিংসে নোটিফিকেশন ব্লক করা আছে।" : "নোটিফিকেশন অনুমতি দেওয়া হয়নি।", true);
      }
    }).catch(function () { setStatus("admDesktopStatus", "নোটিফিকেশন অনুমতি নেওয়া যায়নি।", true); });
  }
  function desktopNotify(title, body, tag) {
    if (!state.desktopEnabled || !("Notification" in window) || Notification.permission !== "granted") return;
    try { new Notification(title, { body: body, tag: tag, icon: "favicon.ico", renotify: false }); } catch (e) {}
  }
  function stockKey(item) { return [item.productId || "", item.variant || "", item.status || ""].join("|"); }
  function inboxKey(contact) { return [contact.pageId || "", contact.psid || ""].join("|"); }

  function renderStockAlerts(items, defaultThreshold) {
    var node = byId("admStockAlerts");
    if (!node) return;
    var inventoryItems = Array.isArray(items) ? items.filter(function (item) { return !!item; }) : [];
    var productIds = Object.create(null);
    inventoryItems.forEach(function (item) { var id = String(item.productId || item.productName || "").trim(); if (id) productIds[id] = true; });
    var productCount = byId("admOverviewProducts");
    if (productCount) productCount.textContent = Object.keys(productIds).length.toLocaleString("en-US");
    var tracked = inventoryItems.filter(function (item) { return item.tracked && (item.status === "LOW" || item.status === "OUT"); });
    var lowStockProducts = Object.create(null);
    tracked.forEach(function (item) { var id = String(item.productId || item.productName || "").trim(); if (id) lowStockProducts[id] = true; });
    var lowStockCount = byId("admOverviewLowStock");
    if (lowStockCount) lowStockCount.textContent = Object.keys(lowStockProducts).length.toLocaleString("en-US");
    var out = tracked.filter(function (item) { return item.status === "OUT"; });
    var low = tracked.filter(function (item) { return item.status === "LOW"; });
    byId("admStockAlertCount").textContent = tracked.length.toLocaleString("en-US");
    byId("admStockAlertCount").classList.toggle("is-danger", out.length > 0);
    if (!tracked.length) {
      node.innerHTML = '<div class="adm-feature-empty">কোনো পণ্যের স্টক সতর্কসীমার নিচে নেই। (সাধারণ সতর্কসীমা: ' + escapeHtml(defaultThreshold || 5) + 'টি)</div>';
      return tracked;
    }
    node.innerHTML = tracked.slice(0, 6).map(function (item) {
      var isOut = item.status === "OUT";
      return '<a class="adm-alert-item ' + (isOut ? "is-danger" : "is-warning") + '" href="stock-analytics.html">' +
        '<span class="adm-alert-mark" aria-hidden="true">' + (isOut ? "!" : "↓") + '</span>' +
        '<span class="adm-alert-copy"><b>' + escapeHtml(item.productName || item.productId || "প্রোডাক্ট") + (item.variant ? " · " + escapeHtml(item.variant) : "") + '</b>' +
        '<small>' + (isOut ? "স্টক শেষ" : "কম স্টক") + " · আছে " + escapeHtml(item.available) + " · সতর্কসীমা " + escapeHtml(item.threshold == null ? defaultThreshold || 5 : item.threshold) + '</small></span></a>';
    }).join("") + (tracked.length > 6 ? '<a class="adm-feature-more" href="stock-analytics.html">আরও ' + (tracked.length - 6) + 'টি দেখুন →</a>' : "");
    return tracked;
  }

  function renderInboxAlerts(result) {
    var node = byId("admInboxAlerts");
    if (!node) return [];
    var contacts = Array.isArray(result && result.contacts) ? result.contacts : [];
    var unread = contacts.filter(function (contact) { return Number(contact && contact.unread) > 0; });
    var count = Number(result && result.stats && result.stats.unread);
    if (!Number.isFinite(count)) count = unread.length;
    byId("admInboxAlertCount").textContent = count.toLocaleString("en-US");
    byId("admInboxAlertCount").classList.toggle("is-danger", count > 0);
    if (!count) {
      node.innerHTML = '<div class="adm-feature-empty">এখন কোনো অপঠিত মেসেজ নেই।</div>';
      return unread;
    }
    if (!unread.length) {
      node.innerHTML = '<a class="adm-alert-item is-warning" href="admin-inbox.html"><span class="adm-alert-mark" aria-hidden="true">✉</span><span class="adm-alert-copy"><b>' + count + 'টি কথোপকথনে অপঠিত মেসেজ</b><small>সরাসরি ইনবক্সে দেখুন</small></span></a>';
      return unread;
    }
    node.innerHTML = unread.slice(0, 5).map(function (contact) {
      return '<a class="adm-alert-item is-warning" href="admin-inbox.html"><span class="adm-alert-mark" aria-hidden="true">✉</span><span class="adm-alert-copy"><b>' + escapeHtml(contact.name || "Messenger গ্রাহক") + '</b><small>' + Number(contact.unread || 0) + 'টি অপঠিত · ' + escapeHtml(contact.lastMessage || "নতুন বার্তা") + '</small></span></a>';
    }).join("") + '<a class="adm-feature-more" href="admin-inbox.html">সব অপঠিত দেখুন →</a>';
    return unread;
  }

  function refreshAlerts(force) {
    if (state.alertBusy || document.hidden || !window.MaAdmin || !MaAdmin.getSession || !MaAdmin.getSession()) return Promise.resolve();
    var cachedStock = cachedResult("AdminStockVariantsList", { Search: "", StockStatus: "all", Category: "", CategoryMap: "" }, DASHBOARD_CACHE_MS);
    var cachedInbox = cachedResult("InboxList", { Unread: "1", Limit: 300 }, DASHBOARD_CACHE_MS);
    var hasCached = !!cachedStock || !!cachedInbox;
    var currentStock = cachedStock ? (renderStockAlerts(cachedStock.items, cachedStock.defaultThreshold) || []) : [];
    var currentInbox = cachedInbox ? (renderInboxAlerts(cachedInbox) || []) : [];
    if (!force && cachedStock && cachedInbox) {
      state.stockSignature = currentStock.map(stockKey).sort(); state.stockBaseline = true;
      state.inboxUnread = {}; currentInbox.forEach(function (contact) { state.inboxUnread[inboxKey(contact)] = Number(contact.unread) || 0; }); state.inboxBaseline = true;
      setStatus("admAlertState", "সাম্প্রতিক সংরক্ষিত ডেটা দেখানো হচ্ছে · লাইভ যাচাই করতে আপডেট চাপুন", false);
      return Promise.resolve();
    }
    state.alertBusy = true;
    setStatus("admAlertState", hasCached ? "সংরক্ষিত ডেটা দেখানো হচ্ছে · লাইভ আপডেট যাচাই হচ্ছে…" : "অ্যালার্ট আপডেট হচ্ছে…", false);
    var cacheAge = force ? 0 : DASHBOARD_CACHE_MS;
    var stockPromise = MaAdmin.getStockVariants({ stockStatus: "all", timeoutMs: 15000, maxAgeMs: cacheAge }).then(function (res) { return { ok: true, data: res }; }, function (error) { return { ok: false, error: error }; });
    var inboxPromise = MaAdmin.inboxCall("InboxList", { Unread: "1", Limit: 300 }, { edgeSummary: true, timeoutMs: 15000, maxAgeMs: cacheAge }).then(function (res) { return { ok: true, data: res }; }, function (error) { return { ok: false, error: error }; });
    // Each card renders as soon as its own data arrives (the inbox is slower and must not hold up stock).
    stockPromise = stockPromise.then(function (stockResult) {
      var stockNode = byId("admStockAlerts");
      if (stockResult.ok) currentStock = renderStockAlerts(stockResult.data.items, stockResult.data.defaultThreshold) || [];
      else if (stockNode && !cachedStock) stockNode.innerHTML = '<div class="adm-feature-error" role="alert">' + escapeHtml(errorText(stockResult.error)) + '</div>';
      return stockResult;
    });
    inboxPromise = inboxPromise.then(function (inboxResult) {
      var inboxNode = byId("admInboxAlerts");
      if (inboxResult.ok) currentInbox = renderInboxAlerts(inboxResult.data) || [];
      else if (inboxNode && !cachedInbox) inboxNode.innerHTML = '<div class="adm-feature-error" role="alert">' + escapeHtml(errorText(inboxResult.error)) + '</div>';
      return inboxResult;
    });
    return Promise.all([stockPromise, inboxPromise]).then(function (results) {
      var stockResult = results[0], inboxResult = results[1];

      var stockSignature = currentStock.map(stockKey).sort();
      var inboxMap = {};
      currentInbox.forEach(function (contact) { inboxMap[inboxKey(contact)] = Number(contact.unread) || 0; });
      if (stockResult.ok) {
        var oldStock = Object.create(null);
        state.stockSignature.forEach(function (key) { oldStock[key] = true; });
        var newStock = stockSignature.filter(function (key) { return !oldStock[key]; });
        if (state.stockBaseline && newStock.length) desktopNotify("স্টক অ্যালার্ট", newStock.length + "টি নতুন পণ্য কম/শেষ স্টকে", "ma-low-stock");
        state.stockSignature = stockSignature;
        state.stockBaseline = true;
      }
      if (inboxResult.ok) {
        var newConversations = Object.keys(inboxMap).filter(function (key) { return !state.inboxUnread[key] || inboxMap[key] > state.inboxUnread[key]; });
        if (state.inboxBaseline && newConversations.length) desktopNotify("Messenger-এ নতুন বার্তা", newConversations.length + "টি বার্তালাপে অপঠিত বার্তা আছে", "ma-inbox-unread");
        state.inboxUnread = inboxMap;
        state.inboxBaseline = true;
      }
      var failed = (!stockResult.ok ? 1 : 0) + (!inboxResult.ok ? 1 : 0);
      var statusText = failed ? failed + "টি উৎস আপডেট হয়নি" + (hasCached ? " · সংরক্ষিত ডেটা দেখানো হচ্ছে" : "") + " · শেষ চেষ্টা " + dateTimeDhaka() : "সর্বশেষ আপডেট " + dateTimeDhaka();
      setStatus("admAlertState", statusText + " (বাংলাদেশ সময়)", failed > 0);
    }).finally(function () { state.alertBusy = false; });
  }

  function ageLabel(task) {
    if (task.dateUnknown) return "সময় যাচাই দরকার";
    return AdminDashboardLogic.formatAge(task.ageMs);
  }
  function renderTasks(result) {
    var node = byId("admPriorityTasks");
    if (!node) return;
    var orders = Array.isArray(result && result.orders) ? result.orders : [];
    var allTasks = AdminDashboardLogic.buildPriorityTasks(orders, Date.now());
    // Orders older than 90 days are kept on purpose (owner's decision) and would otherwise bury today's work.
    var OLD_MS = 90 * 24 * 3600 * 1000;
    var tasks = allTasks.filter(function (task) { return task.dateUnknown || task.ageMs == null || task.ageMs <= OLD_MS; });
    var oldCount = allTasks.length - tasks.length;
    var oldNote = oldCount ? '<a class="adm-feature-more adm-old-note" href="admin-orders.html">৯০ দিনের বেশি পুরোনো ' + oldCount.toLocaleString("en-US") + 'টি অর্ডার এই তালিকায় দেখানো হচ্ছে না — অর্ডার প্যানেলে দেখুন →</a>' : "";
    var overdue = tasks.filter(function (task) { return task.overdue; }).length;
    var pending = tasks.filter(function (task) { return task.status === "pending"; }).length;
    byId("admTaskPendingCount").textContent = pending.toLocaleString("en-US");
    byId("admTaskOverdueCount").textContent = overdue.toLocaleString("en-US");
    byId("admTaskScope").textContent = "সাম্প্রতিক " + orders.length.toLocaleString("en-US") + " / " + Number(result && result.counts && result.counts.all || orders.length).toLocaleString("en-US") + " অর্ডার যাচাই করা হয়েছে";
    if (!tasks.length) {
      node.innerHTML = '<div class="adm-feature-empty">এই মুহূর্তে কোনো জরুরি কাজ নেই ✓</div>' + oldNote;
      return;
    }
    node.innerHTML = tasks.slice(0, 10).map(function (task) {
      var order = task.order;
      var className = task.overdue ? "is-overdue" : (task.dateUnknown ? "is-unknown" : "is-open");
      var stateText = task.overdue ? AdminDashboardLogic.formatOverdue(task.overdueMs) : (task.dateUnknown ? "তারিখ যাচাই দরকার" : (task.status === "pending" ? "অপেক্ষমাণ · " + ageLabel(task) : ""));
      var taskHref = task.orderId ? "admin-order.html?id=" + encodeURIComponent(task.orderId) : "admin-orders.html";
      return '<div class="adm-task-row ' + className + '"><span class="adm-task-priority" aria-hidden="true"></span>' +
        '<div class="adm-task-main"><b>' + escapeHtml(order.name || "গ্রাহক") + ' · #' + escapeHtml(task.orderId || "—") + '</b>' +
        '<span>' + escapeHtml(task.statusLabel) + ' · ' + escapeHtml(order.time || "তারিখ নেই") + ' · ' + escapeHtml(stateText || ageLabel(task)) + '</span></div>' +
        '<div class="adm-task-value">' + money(order.total) + '</div>' +
        '<a class="adm-task-open" href="' + escapeHtml(taskHref) + '" aria-label="অর্ডার ' + escapeHtml(task.orderId || "বিস্তারিত") + ' খুলুন">দেখুন →</a></div>';
    }).join("") + (tasks.length > 10 ? '<a class="adm-feature-more" href="admin-orders.html">আরও ' + (tasks.length - 10) + 'টি কাজ অর্ডার প্যানেলে দেখুন →</a>' : "") + oldNote;
  }
  function refreshTasks(force) {
    if (state.taskBusy || document.hidden || !window.MaAdmin || !MaAdmin.getSession || !MaAdmin.getSession()) return Promise.resolve();
    if (!force && Date.now() - state.lastTaskRefresh < ALERT_POLL_MS) return Promise.resolve();
    var cached = cachedResult("AdminOrderList", { Limit: TASK_LIMIT }, DASHBOARD_CACHE_MS);
    if (cached) renderTasks(cached);
    if (!force && cached) { state.lastTaskRefresh = Date.now(); setStatus("admTaskState", "সাম্প্রতিক সংরক্ষিত ডেটা দেখানো হচ্ছে · লাইভ যাচাই করতে Refresh চাপুন", false); return Promise.resolve(); }
    state.taskBusy = true;
    setStatus("admTaskState", cached ? "সংরক্ষিত ডেটা দেখানো হচ্ছে · লাইভ আপডেট যাচাই হচ্ছে…" : "অর্ডার যাচাই হচ্ছে…", false);
    return MaAdmin.call("AdminOrderList", { Limit: TASK_LIMIT }, { timeoutMs: 15000, maxAgeMs: force ? 0 : DASHBOARD_CACHE_MS }).then(function (result) {
      renderTasks(result);
      state.lastTaskRefresh = Date.now();
      setStatus("admTaskState", "সর্বশেষ যাচাই " + dateTimeDhaka() + " · দেরি ধরা হয়: অপেক্ষমাণ ১ ঘণ্টা, নিশ্চিত ২৪ ঘণ্টা, কুরিয়ারে পাঠানো ৪৮ ঘণ্টা পার হলে", false);
    }).catch(function (error) {
      var message = errorText(error);
      setStatus("admTaskState", cached ? message + " · আগের ডেটা দেখানো হচ্ছে" : message, true);
      if (!cached) {
        byId("admPriorityTasks").innerHTML = '<div class="adm-feature-error" role="alert">' + escapeHtml(message) + ' <button type="button" id="admRetryTasks">আবার চেষ্টা করুন</button></div>';
        byId("admRetryTasks").addEventListener("click", function () { refreshTasks(true); });
      }
    }).finally(function () { state.taskBusy = false; });
  }

  function rangeLabel(data) {
    if (data.range === "all") return "সমস্ত সময়" + (data.from ? " · " + data.from + " – " + data.to : "");
    return data.from === data.to ? data.from : data.from + " – " + data.to;
  }
  function renderMonths(rows) {
    var node = byId("admSalesMonths");
    rows = Array.isArray(rows) ? rows.slice(-12) : [];
    if (!rows.length) { node.innerHTML = '<div class="adm-feature-empty">এই সময়সীমায় মাসিক বিক্রয় ডেটা নেই।</div>'; return; }
    var max = Math.max.apply(null, rows.map(function (row) { return Number(row.revenue) || 0; }).concat([1]));
    node.innerHTML = rows.slice().reverse().map(function (row) {
      var value = Number(row.revenue) || 0;
      var width = Math.max(value > 0 ? 2 : 0, Math.round(value / max * 100));
      return '<div class="adm-month-row"><span class="adm-month-label">' + escapeHtml(row.month || "—") + '</span><span class="adm-month-bar"><i style="width:' + width + '%"></i></span><b>' + money(value) + '</b><small>' + Number(row.orders || 0) + ' অর্ডার</small></div>';
    }).join("");
  }
  function renderRanked(nodeId, rows, primary, secondary, emptyMessage) {
    var node = byId(nodeId);
    rows = Array.isArray(rows) ? rows.slice(0, 8) : [];
    if (!rows.length) { node.innerHTML = '<div class="adm-feature-empty">' + escapeHtml(emptyMessage || "এই সময়সীমায় তথ্য নেই।") + '</div>'; return; }
    node.innerHTML = rows.map(function (row) {
      return '<div class="adm-report-row"><span>' + escapeHtml(row[primary] || "—") + '</span><b>' + escapeHtml(row[secondary] || 0) + '</b></div>';
    }).join("");
  }
  // Order source report: orders, delivered and delivery success % per platform (Facebook/TikTok/Google…)
  // and per campaign/ad. Success % = delivered ÷ orders, so orders still on the way pull it down for now.
  function sourcePlatform(source) {
    var s = String(source || "").trim();
    var cut = s.search(/ Ads\b| · /);
    return (cut > 0 ? s.slice(0, cut) : s) || "—";
  }
  function sourceRow(label, orders, delivered, strong) {
    orders = Number(orders) || 0; delivered = Number(delivered) || 0;
    var rate = orders ? percent(delivered / orders) : "—";
    return '<div class="adm-report-row adm-source-row' + (strong ? ' adm-source-total' : '') + '"><span title="' + escapeHtml(label) + '">' + escapeHtml(label) + '</span>' +
      '<b>' + orders.toLocaleString("en-US") + ' অর্ডার · ' + delivered.toLocaleString("en-US") + ' ডেলিভার্ড · ' + rate + '</b></div>';
  }
  function renderSources(rows) {
    var node = byId("admReportSources");
    rows = Array.isArray(rows) ? rows.filter(function (r) { return r && Number(r.orders) > 0; }) : [];
    if (!rows.length) { node.innerHTML = '<div class="adm-feature-empty">এই সময়সীমায় সোর্সের তথ্য নেই।</div>'; return; }
    var platforms = {};
    rows.forEach(function (r) {
      var p = sourcePlatform(r.source);
      if (!platforms[p]) platforms[p] = { orders: 0, delivered: 0 };
      platforms[p].orders += Number(r.orders) || 0;
      platforms[p].delivered += Number(r.delivered) || 0;
    });
    var platformRows = Object.keys(platforms).map(function (p) { return { name: p, orders: platforms[p].orders, delivered: platforms[p].delivered }; })
      .sort(function (a, b) { return b.orders - a.orders; });
    var detail = rows.slice().sort(function (a, b) { return (Number(b.orders) || 0) - (Number(a.orders) || 0); }).slice(0, 12);
    node.innerHTML = '<div class="adm-source-head">প্ল্যাটফর্ম অনুযায়ী</div>' +
      platformRows.map(function (p) { return sourceRow(p.name, p.orders, p.delivered, true); }).join("") +
      '<div class="adm-source-head">ক্যাম্পেইন / বিজ্ঞাপন অনুযায়ী</div>' +
      detail.map(function (r) { return sourceRow(r.source || "—", r.orders, r.delivered, false); }).join("") +
      '<div class="adm-source-note">ডেলিভারি % = ডেলিভার্ড ÷ মোট অর্ডার। পথে থাকা অর্ডার ডেলিভার হলে হার বাড়বে।</div>';
  }
  // Sales value without cancelled/returned orders (fake orders are already left out by the server).
  // Older Apps Script versions do not send netOrderValue; then the plain order value is used.
  function netValue(summary) {
    return typeof summary.netOrderValue === "number" ? summary.netOrderValue : Number(summary.totalOrderValue) || 0;
  }
  // Delivery success among orders that are finished (delivered, cancelled or returned). Orders still
  // pending or on the way are left out, so a busy week does not look like a bad delivery rate.
  function finishedDeliveryRate(summary) {
    var delivered = Number(summary.deliveredCount) || 0;
    var finished = delivered + (Number(summary.cancelledCount) || 0) + (Number(summary.returnedCount) || 0);
    return finished ? delivered / finished : 0;
  }
  function renderAnalytics(data) {
    if (!data || data.range !== byId("admReportRange").value || !Array.isArray(data.salesByMonth) || typeof data.undatedOrderCount !== "number") {
      throw new Error("RANGE_NOT_SUPPORTED");
    }
    var summary = data.summary || {};
    byId("admReportRangeLabel").textContent = rangeLabel(data);
    byId("admReportOrders").textContent = Number(summary.totalOrders || 0).toLocaleString("en-US");
    byId("admReportOrderValue").textContent = money(summary.totalOrderValue);
    renderOverview(data);
    if (window.MaDashOverview) window.MaDashOverview.render(data);
    byId("admReportDeliveredValue").textContent = money(summary.deliveredSalesValue);
    byId("admReportDelivered").textContent = Number(summary.deliveredCount || 0).toLocaleString("en-US");
    byId("admReportCancelRate").textContent = percent(summary.cancellationRate);
    byId("admReportDeliveryRate").textContent = percent(finishedDeliveryRate(summary));
    byId("admUndatedNote").hidden = !(Number(data.undatedOrderCount) > 0);
    if (Number(data.undatedOrderCount) > 0) byId("admUndatedNote").textContent = Number(data.undatedOrderCount) + "টি তারিখহীন অর্ডার সব সময়ের মোট সংখ্যা/মূল্যে অন্তর্ভুক্ত; মাসিক চার্টে নেই।";
    renderMonths(data.salesByMonth);
    renderRanked("admReportProducts", data.topProducts, "name", "qty");
    renderSources(data.sourceBreakdown);
    var note = data.sourceMessage || "";
    if (data.range === "all") note = "পূর্ণ সময়ের অর্ডার হিসাব" + (note ? " · " + note : "");
    setStatus("admReportState", note || ("রিপোর্ট আপডেট " + dateTimeDhaka() + " (বাংলাদেশ সময়)"), false);
    byId("admReportBody").hidden = false;
    byId("admReportError").hidden = true;
    window.__maDashboardSalesReport = data;
    byId("admReportExport").disabled = false;
  }
  function loadLifetimeTopProducts() {
    // The dashboard page shows this list itself (admin-dashboard-overview.js).
    if (window.MaDashOverview || state.lifetimeBusy || !window.MaAdmin || !MaAdmin.getAnalyticsV2) return Promise.resolve();
    state.lifetimeBusy = true;
    var node = byId("admOverviewTopProducts");
    if (node) node.innerHTML = '<div class="adm-feature-empty">সব সময়ের বিক্রির তথ্য লোড হচ্ছে…</div>';
    return MaAdmin.getAnalyticsV2({ range: "all" }).then(function (data) {
      if (!data || data.range !== "all" || !Array.isArray(data.topProducts)) throw new Error("LIFETIME_REPORT_INVALID");
      renderRanked("admOverviewTopProducts", data.topProducts, "name", "qty", "এখনো নিশ্চিত, পাঠানো বা ডেলিভারি সম্পন্ন অর্ডার থেকে পণ্যের বিক্রির তথ্য পাওয়া যায়নি।");
    }).catch(function () {
      if (node) node.innerHTML = '<div class="adm-feature-error">লাইফটাইম বিক্রির তালিকা লোড হয়নি। আপডেট চাপুন।</div>';
    }).finally(function () { state.lifetimeBusy = false; });
  }
  var RANGE_NAMES = { today: "আজ", "7d": "গত ৭ দিন", "30d": "গত ৩০ দিন", month: "এই মাস", all: "সব সময়", custom: "" };
  /** Top KPI cards follow the chosen range when the server sends the full summary (pending/customers). */
  function renderOverview(data) {
    var summary = data.summary || {};
    var full = typeof summary.pendingCount === "number" && typeof summary.customerCount === "number";
    if (!full && data.range !== "all") return;
    var set = function (id, value) { var node = byId(id); if (node) node.textContent = value; };
    var n = function (v) { return Number(v || 0).toLocaleString("en-US"); };
    set("admOverviewOrders", n(summary.totalOrders));
    set("admOverviewRevenue", money(netValue(summary)));
    if (!full) return;
    set("admOverviewCustomers", n(summary.customerCount));
    set("admOverviewPending", n(summary.pendingCount));
    set("admOverviewDelivered", n(summary.deliveredCount));
    set("admOverviewCancelled", n(Number(summary.cancelledCount || 0) + Number(summary.returnedCount || 0)));
    window.__maOverviewFromServer = data.range;
    var label = (RANGE_NAMES[data.range] || "") || rangeLabel(data);
    Array.prototype.forEach.call(document.querySelectorAll("[data-kpi-scope]"), function (node) {
      node.textContent = node.parentNode.querySelector("#admOverviewRevenue") ? label + " · লাভ নয়" : label;
    });
    var note = byId("dzScopeNote");
    if (note) note.textContent = "সময়সীমা: " + rangeLabel(data) + " · পুরো অর্ডার শিট থেকে হিসাব" + (summary.repeatCustomerCount ? " · " + n(summary.repeatCustomerCount) + " জন একাধিকবার কিনেছেন" : "") + ".";
  }
  function syncRangeChips() {
    var value = byId("admReportRange").value;
    var picker = byId("dzRange");
    if (picker) picker.value = value;
    var custom = byId("dzRangeCustom");
    if (custom) custom.hidden = value !== "custom";
  }
  function chooseRange(range) {
    byId("admReportRange").value = range;
    try { localStorage.setItem("ma_dash_range", range); } catch (e) {}
    toggleCustomDates();
    syncRangeChips();
    if (range === "custom") {
      var from = byId("dzFrom");
      if (from && !from.value) from.focus();
      return;
    }
    loadAnalytics();
  }
  function initRangeChips() {
    var box = byId("dzRange");
    if (!box) return;
    var saved = "";
    try { saved = localStorage.getItem("ma_dash_range") || ""; } catch (e) {}
    if (saved && saved !== "custom" && byId("admReportRange").querySelector('option[value="' + saved + '"]')) byId("admReportRange").value = saved;
    box.addEventListener("change", function () { chooseRange(box.value); });
    byId("dzRangeGo").addEventListener("click", function () {
      byId("admReportFrom").value = byId("dzFrom").value;
      byId("admReportTo").value = byId("dzTo").value;
      loadAnalytics();
    });
    byId("admReportRange").addEventListener("change", syncRangeChips);
    syncRangeChips();
    if (byId("admReportRange").value !== "custom") loadAnalytics();
  }
  var analyticsSeq = 0;
  function loadAnalytics() {
    if (!window.MaAdmin || !MaAdmin.getSession || !MaAdmin.getSession()) return Promise.resolve();
    // A newer range choice always wins: an older reply that arrives late is ignored instead of
    // being shown as an error ("range not supported") or overwriting the new range's numbers.
    var seq = ++analyticsSeq;
    var range = byId("admReportRange").value;
    var from = byId("admReportFrom").value;
    var to = byId("admReportTo").value;
    if (range === "custom") {
      if (!from || !to || from > to) {
        setStatus("admReportState", "নিজস্ব সময়সীমার জন্য সঠিক শুরুর ও শেষের তারিখ দিন।", true);
        return Promise.resolve();
      }
    }
    state.analyticsBusy = true;
    if (window.MaDashOverview) window.MaDashOverview.busy(true);
    window.__maDashboardSalesReport = null;
    byId("admReportExport").disabled = true;
    byId("admReportBody").hidden = true;
    byId("admReportLoad").disabled = true;
    byId("admReportLoad").textContent = "লোড হচ্ছে…";
    setStatus("admReportState", "সার্ভার থেকে রিপোর্ট তৈরি হচ্ছে…", false);
    byId("admReportError").hidden = true;
    return MaAdmin.getAnalyticsV2({ range: range, from: from, to: to }).then(function (data) {
      if (seq !== analyticsSeq) return;
      renderAnalytics(data);
    }).catch(function (error) {
      if (seq !== analyticsSeq) return;
      var message = String(error && error.message || "");
      if (message === "RANGE_NOT_SUPPORTED") message = "এই Apps Script deployment-এ পূর্ণসময়ের রিপোর্ট সমর্থিত নয়। Backend source sync করে নতুন Apps Script version deploy করতে হবে।";
      else message = errorText(error);
      byId("admReportError").textContent = message;
      byId("admReportError").hidden = false;
      byId("admReportBody").hidden = true;
      setStatus("admReportState", "রিপোর্ট লোড হয়নি।", true);
      if (window.MaDashOverview) window.MaDashOverview.fail(message);
    }).finally(function () {
      if (seq !== analyticsSeq) return;
      state.analyticsBusy = false;
      if (window.MaDashOverview) window.MaDashOverview.busy(false);
      byId("admReportLoad").disabled = false;
      byId("admReportLoad").textContent = "রিপোর্ট দেখুন";
    });
  }
  function csvCell(value) {
    var text = String(value == null ? "" : value);
    if (/^[\s]*[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }
  function exportCsv() {
    var data = window.__maDashboardSalesReport;
    if (!data) return;
    var summary = data.summary || {};
    var lines = [
      ["সময়সীমা", rangeLabel(data)].map(csvCell).join(","),
      ["মোট অর্ডার", summary.totalOrders || 0].map(csvCell).join(","),
      ["মোট অর্ডার মূল্য (৳)", summary.totalOrderValue || 0].map(csvCell).join(","),
      ["ডেলিভারি সম্পন্ন অর্ডারের মূল্য (৳)", summary.deliveredSalesValue || 0].map(csvCell).join(","),
      ["ডেলিভারি সম্পন্ন অর্ডার", summary.deliveredCount || 0].map(csvCell).join(","),
      ["বাতিল/রিটার্ন হার", percent(summary.cancellationRate)].map(csvCell).join(","),
      ["বাতিল/ফেরত বাদে অর্ডার মূল্য (৳)", netValue(summary)].map(csvCell).join(","),
      ["ডেলিভারি সফলতার হার (শেষ হওয়া অর্ডারে)", percent(finishedDeliveryRate(summary))].map(csvCell).join(","),
      "",
      ["মাস", "অর্ডার", "অর্ডার মূল্য (৳)", "ডেলিভারি সম্পন্ন অর্ডার", "ডেলিভারি সম্পন্ন মূল্য (৳)"].map(csvCell).join(",")
    ];
    (data.salesByMonth || []).forEach(function (row) {
      lines.push([row.month, row.orders, row.revenue, row.deliveredOrders, row.deliveredSales].map(csvCell).join(","));
    });
    var blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = "muslim-abaya-sales-report-" + String(data.range || "all") + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function toggleCustomDates() {
    byId("admReportCustomDates").hidden = byId("admReportRange").value !== "custom";
  }

  function init() {
    if (!window.MaAdmin || !MaAdmin.getSession || !MaAdmin.getSession()) return;
    updateDesktopButton();
    state.desktopEnabled = storedDesktopOptIn() && ("Notification" in window) && Notification.permission === "granted";
    updateDesktopButton();
    byId("admDesktopAlerts").addEventListener("click", requestDesktopPermission);
    byId("admAlertsRefresh").addEventListener("click", function () { refreshAlerts(true); });
    byId("admTasksRefresh").addEventListener("click", function () { refreshTasks(true); });
    byId("admReportLoad").addEventListener("click", loadAnalytics);
    byId("admRefresh").addEventListener("click", function () { refreshAlerts(true); refreshTasks(true); loadLifetimeTopProducts(); if (window.MaDashOverview || document.querySelector(".adm-dashboard-reports[open]")) loadAnalytics(); });
    byId("admReportRange").addEventListener("change", function () { toggleCustomDates(); if (this.value !== "custom") loadAnalytics(); });
    byId("admReportExport").addEventListener("click", exportCsv);
    initRangeChips();
    toggleCustomDates();
    loadLifetimeTopProducts();
    refreshAlerts();
    refreshTasks(false);
    var reportSection = document.querySelector(".adm-dashboard-reports");
    if (reportSection) reportSection.addEventListener("toggle", function () { if (reportSection.open && !window.__maDashboardSalesReport) loadAnalytics(); });
    window.setInterval(function () {
      if (document.hidden) return;
      refreshAlerts();
      refreshTasks(false);
    }, ALERT_POLL_MS);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        refreshAlerts();
        refreshTasks(false);
      }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
