/* Main admin dashboard: recent orders, KPIs, sync status, and page controls. */
(function () {
  var session = null;

  function statusClass(s) {
    var x = String(s || "").toLowerCase();
    if (x.indexOf("ship") !== -1) return "shipped";
    if (x.indexOf("confirm") !== -1 || x.indexOf("process") !== -1) return "confirmed";
    return "pending";
  }

  // Same number written as 01…, +8801… or 8801… is one customer.
  function phoneKey(phone) {
    var d = String(phone || "").replace(/\D/g, "");
    if (d.indexOf("880") === 0 && d.length >= 12) d = "0" + d.slice(3);
    if (d.length === 10 && d.charAt(0) === "1") d = "0" + d;
    return d;
  }
  function phoneStats(orders) {
    var stats = {};
    orders.forEach(function (o) {
      var p = phoneKey(o.phone);
      if (!p) return;
      if (!stats[p]) stats[p] = { total: 0, badOutcome: 0 };
      stats[p].total++;
      var k = statusKey(o.status);
      if (k === "cancelled" || k === "returned" || k === "fake") stats[p].badOutcome++;
    });
    return stats;
  }

  function waLink(phone, text) {
    var digits = String(phone || "").replace(/\D/g, "");
    if (/^01\d{9}$/.test(digits)) digits = "88" + digits;
    else if (/^1\d{9}$/.test(digits)) digits = "880" + digits;
    return /^8801\d{9}$/.test(digits) ? "https://wa.me/" + digits + "?text=" + encodeURIComponent(text || "") : "";
  }

  window.printInvoice = function (o) { window.MaInvoice.print(o); };
  window.downloadInvoice = function (o) { window.MaInvoice.download(o); };

  var STATUS_COLORS = { pending: "#c9831a", confirmed: "#2a55a8", shipped: "#5b3aa6", delivered: "#16794a", cancelled: "#c0362c", returned: "#c0362c", returning: "#b4540a", fake: "#6b2121", other: "#9aa0a9" };

  // Order of checks matters: "Delivery failed", "Not delivered" or "Return (delivered back)" must not count as delivered.
  function statusKey(s) {
    var x = String(s || "").toLowerCase();
    if (!x || x.indexOf("pend") !== -1 || x === "no response" || x.indexOf("অপেক্ষ") !== -1) return "pending";
    if (x.indexOf("fake") !== -1 || x.indexOf("fraud") !== -1 || x.indexOf("প্রতারণা") !== -1 || x.indexOf("ভুয়া") !== -1) return "fake";
    if (x.indexOf("return") !== -1 || x.indexOf("ফেরত") !== -1 || x.indexOf("refund") !== -1) return "returned";
    if (x.indexOf("cancel") !== -1 || x.indexOf("বাতিল") !== -1) return "cancelled";
    if (/not[\s_-]*deliver|undeliver|deliver(y|ed)?[\s_-]*fail|failed/.test(x)) return "other";
    if (x.indexOf("partial") !== -1) return "other";
    if (x.indexOf("deliver") !== -1 || x.indexOf("ডেলিভারি") !== -1) return "delivered";
    if (x.indexOf("ship") !== -1 || x.indexOf("কুরিয়ার") !== -1) return "shipped";
    if (x.indexOf("confirm") !== -1 || x.indexOf("process") !== -1 || x.indexOf("নিশ্চিত") !== -1) return "confirmed";
    if (x.indexOf("cancel") !== -1 || x.indexOf("বাতিল") !== -1) return "cancelled";
    if (x.indexOf("return") !== -1 || x.indexOf("ফেরত") !== -1) return "returned";
    return "other";
  }

  function parseDate(t) {
    return MaOrderInsights.dateKey(t);
  }
  function num(v) {
    var bn = "০১২৩৪৫৬৭৮৯";
    var text = String(v || "0").replace(/[০-৯]/g, function (d) { return String(bn.indexOf(d)); }).replace(/,/g, "");
    var match = text.match(/-?(?:\d+(?:\.\d*)?|\.\d+)/);
    var amount = match ? Number(match[0]) : 0;
    return Number.isFinite(amount) ? amount : 0;
  }
  function dayKey(d) { return d.toISOString().slice(0, 10); }

  var recentQuery = "";
  var recentOrders = [];
  // Status tabs over the recent orders; they filter the orders already loaded.
  var recentGroup = "all";
  var GROUPS = [["all", "সব"], ["pending", "অপেক্ষমাণ"], ["confirmed", "নিশ্চিত"], ["shipped", "কুরিয়ারে"], ["delivered", "ডেলিভারি"], ["returning", "ফেরত আসছে"], ["cancelled", "বাতিল / ফেরত"]];
  function isReturning(o) { return /^(coming|amount)$/.test(MaOrderStatus.returnState(o)); }
  function groupOf(o) { if (isReturning(o)) return "returning"; var k = statusKey(o.status); return k === "returned" || k === "fake" ? "cancelled" : k; }
  function renderGroups() {
    var counts = { all: recentOrders.length };
    recentOrders.forEach(function (o) { var k = groupOf(o); counts[k] = (counts[k] || 0) + 1; });
    document.getElementById("admRecentGroups").innerHTML = GROUPS.map(function (g) {
      return '<button type="button" data-group="' + g[0] + '" aria-pressed="' + (g[0] === recentGroup) + '">' + g[1] + " <b>" + (counts[g[0]] || 0) + "</b></button>";
    }).join("");
  }
  function mayEditOrders() {
    var s = MaAdmin.getSession && MaAdmin.getSession();
    return !(s && s.role === "staff" && s.staffRole && Array.isArray(s.permissions) && s.permissions.indexOf("orders.manage") === -1);
  }
  function dashboardStatusLabel(value) {
    var raw = String(value || "").trim();
    var key = raw.toLowerCase().replace(/[\s-]+/g, "_");
    var labels = { pending: "অপেক্ষমাণ", no_response: "ফোন ধরেনি", confirmed: "নিশ্চিত", processing: "প্রক্রিয়াধীন", shipped: "কুরিয়ারে পাঠানো", delivered: "ডেলিভারি সম্পন্ন", cancelled: "বাতিল", canceled: "বাতিল", returned: "ফেরত", fake: "প্রতারণা", fraud: "প্রতারণা", not_sent: "পাঠানো হয়নি", in_transit: "কুরিয়ারে চলমান", partial_delivered: "আংশিক ডেলিভারি" };
    if (labels[key]) return labels[key];
    if (/return|refund|ফেরত/i.test(raw)) return "ফেরত";
    if (/cancel|বাতিল/i.test(raw)) return "বাতিল";
    if (/fake|fraud|প্রতারণা/i.test(raw)) return "প্রতারণা";
    if (/deliver|ডেলিভারি/i.test(raw)) return "ডেলিভারি সম্পন্ন";
    if (/ship|courier|কুরিয়ার/i.test(raw)) return "কুরিয়ারে পাঠানো";
    if (/confirm|process|নিশ্চিত/i.test(raw)) return "নিশ্চিত";
    if (/pend|অপেক্ষ/i.test(raw)) return "অপেক্ষমাণ";
    return raw || "অন্যান্য";
  }

  function renderOrders(orders) {
    recentOrders = Array.isArray(orders) ? orders : [];
    renderGroups();
    var canEdit = mayEditOrders();
    var filtered = recentOrders.filter(function(o){ return recentGroup === "all" || groupOf(o) === recentGroup; }).filter(function(o){ return !recentQuery || [o.orderId,o.name,o.phone].join(" ").toLowerCase().indexOf(recentQuery)!==-1; });
    var count = document.getElementById("admRecentCount");
    if(count)count.textContent = recentOrders.length + "টির মধ্যে " + Math.min(8,filtered.length) + "টি দেখানো হচ্ছে";
    var body = document.getElementById("admOrdersBody");
    if (!filtered.length) { body.innerHTML = '<tr><td colspan="7" class="dz-empty">' + (recentQuery || recentGroup !== "all" ? 'লোড করা অর্ডারের মধ্যে মিল পাওয়া যায়নি।' : 'সাম্প্রতিক কোনো অর্ডার পাওয়া যায়নি।') + '</td></tr>'; return; }
    var stats = phoneStats(recentOrders);
    window.__admOrdersById = {};
    body.innerHTML = filtered.slice(0, 8).map(function (o, idx) {
      var rowId = "admOrderRow" + idx;
      window.__admOrdersById[rowId] = o;
      var st = stats[phoneKey(o.phone)] || { total: 0, badOutcome: 0 };
      var tags = "";
      if (st.total >= 2) tags += "<em>পুনরায় অর্ডার করেছেন (" + st.total + ")</em>";
      if (st.badOutcome >= 2) tags += '<em class="bad">⚠️ রিস্কি</em>';
      var key = statusKey(o.status);
      var displayStatus = MaOrderStatus.describe(o);
      var back = MaOrderStatus.returnState(o), returning = isReturning(o);
      var chipKey = returning ? "returning" : back === "received" && key === "cancelled" ? "returned" : key;
      var chipLabel = returning ? "ফেরত আসছে" : chipKey === "returned" ? "ফেরত" : dashboardStatusLabel(displayStatus.orderRaw);
      var backNote = back === "amount" ? "কত টাকা আদায় হয়েছে লেখা বাকি" : back === "items" ? "কিছু পণ্য ফেরত আসছে" : "";
      var hasTotal = !o.totalMissing && o.total !== null && typeof o.total !== "undefined" && String(o.total).trim() !== "" && !(Number(o.total) === 0 && !o.orderId);
      var totalLabel = hasTotal ? "৳" + num(o.total).toLocaleString("en-US") : "মূল্য সংরক্ষিত নেই";
      var confirmMsg = "আসসালামু আলাইকুম " + (o.name || "") + ", আপনার অর্ডার #" + (o.orderId || "") + (hasTotal ? " (" + totalLabel + ")" : "") + " কনফার্ম হয়েছে। শীঘ্রই ডেলিভারি করা হবে, ধন্যবাদ।";
      var orderLink = o.orderId ? '<a class="adm-order-open" href="admin-order.html?id=' + encodeURIComponent(o.orderId) + '">#' + escapeHtml(o.orderId) + '</a>' : '<span class="adm-order-id-missing">ক্রম ' + (idx + 1) + '</span>';
      var productText = (o.design || (Array.isArray(o.items) ? o.items.join(", ") : "") || "পণ্যের বিবরণ নেই").replace(/\s*\n\s*/g, " ").slice(0, 120);
      var wa = waLink(o.phone, confirmMsg);
      var action = canEdit ? MaOrderCancel.actionFor(o) : "";
      var actionButton = action ? '<button type="button" class="' + (action === "cancel" ? "is-danger" : "is-restore") + '" data-order-action="' + action + '" data-row="' + rowId + '">' + (action === "cancel" ? "বাতিল করুন" : "ফিরিয়ে আনুন") + '</button>' : "";
      return '<tr class="adm-recent-order-row" data-order-id="' + escapeHtml(o.orderId || "") + '"' + (groupOf(o) === "cancelled" ? ' data-off="1"' : "") + '>' +
        '<td class="adm-recent-order-id">' + orderLink + '</td>' +
        '<td class="adm-recent-date">' + escapeHtml(o.time || "—") + '</td>' +
        '<td class="adm-recent-customer"><strong>' + escapeHtml(o.name || "—") + '</strong><small>' + escapeHtml(o.phone || "—") + '</small>' + (tags ? '<span class="adm-recent-tags">' + tags + '</span>' : '') + '</td>' +
        '<td class="adm-recent-products">' + escapeHtml(productText) + '</td>' +
        '<td class="adm-recent-total"><strong>' + escapeHtml(totalLabel) + '</strong><small>' + escapeHtml(o.payment || "") + (o.district ? " · " + escapeHtml(o.district) : "") + '</small></td>' +
        '<td class="adm-recent-status" title="' + escapeHtml(displayStatus.note) + '"><span class="dz-chip ' + chipKey + '">' + escapeHtml(chipLabel) + '</span><small class="adm-courier-state">কুরিয়ার: ' + escapeHtml(displayStatus.hasCourier ? dashboardStatusLabel(displayStatus.courierLabel) : 'পাঠানো হয়নি') + '</small>' + (backNote ? '<small class="adm-courier-state">' + backNote + '</small>' : '') + '</td>' +
        '<td><div class="dz-row-actions">' + (wa ? '<a target="_blank" rel="noopener" href="' + wa + '">WhatsApp</a>' : '') + '<button type="button" onclick="printInvoice(window.__admOrdersById[\'' + rowId + '\'])">প্রিন্ট</button><button type="button" onclick="downloadInvoice(window.__admOrdersById[\'' + rowId + '\'])">PDF</button>' + (returning ? '<a href="courier-management.html#returns">' + (back === "amount" ? "হিসাব মেলান" : "বুঝে নিন") + '</a>' : '') + actionButton + '</div></td>' +
        '</tr>';
    }).join("");
  }

  function renderStats(orders) {
    var statsEl = document.getElementById("admStats");
    if (!orders || !orders.length) {
      statsEl.hidden = true;
      document.getElementById("dzWeekTotal").textContent = "";
      document.getElementById("dzBars").innerHTML = '<div class="dz-empty">অর্ডার এলে সাপ্তাহিক চার্ট দেখা যাবে।</div>';
      document.getElementById("dzSplit").innerHTML = "";
      document.getElementById("dzLegend").innerHTML = '<div class="dz-empty">এখনো স্ট্যাটাস ডেটা নেই।</div>';
      document.getElementById("dzDist").innerHTML = "";
      return;
    }
    var revenue = 0, pending = 0, delivered = 0, cancelled = 0, shipped = 0, counts = {}, districts = {}, customers = {};
    var todayKey = MaOrderInsights.dhakaToday(), todayCount = 0, todayRev = 0;
    var days = [];
    var todayParts = todayKey.split("-").map(Number);
    for (var d = 6; d >= 0; d--) { var dt = new Date(Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2] - d)); days.push({ key: dayKey(dt), date: dt, n: 0 }); }
    // Fake orders were never real sales (same rule as the server report): they are shown only in the
    // status split. Cancelled/returned orders count as orders but not as sales value.
    var realOrders = 0;
    orders.forEach(function (o) {
      var amt = num(o.total);
      var k = statusKey(o.status);
      var split = isReturning(o) ? "returning" : k;
      counts[split] = (counts[split] || 0) + 1;
      if (k === "fake") return;
      realOrders++;
      var isSale = k !== "cancelled" && k !== "returned" && split !== "returning";
      if (isSale) revenue += amt;
      if (k === "pending") pending++;
      if (k === "delivered") delivered++;
      if (k === "cancelled" || k === "returned") cancelled++;
      if (k === "shipped" || k === "delivered") shipped++;
      var phone = phoneKey(o.phone);
      if (phone) customers[phone] = true;
      if (o.district) districts[o.district] = (districts[o.district] || 0) + 1;
      var od = parseDate(o.time);
      if (od) {
        var ok = od;
        if (ok === todayKey) { todayCount++; if (isSale) todayRev += amt; }
        days.forEach(function (x) { if (x.key === ok) x.n++; });
      }
    });
    // Once the server report for the chosen date range has filled these cards, the last-100-orders numbers must not overwrite them.
    var SERVER_KPIS = ["admOverviewOrders", "admOverviewRevenue", "admOverviewCustomers", "admOverviewPending", "admOverviewDelivered", "admOverviewCancelled"];
    var overview = function (id, value) { if (window.__maOverviewFromServer && SERVER_KPIS.indexOf(id) !== -1) return; var node = document.getElementById(id); if (node) node.textContent = value; };
    overview("admOverviewOrders", realOrders.toLocaleString("en-US"));
    overview("admOverviewRevenue", "৳" + revenue.toLocaleString("en-US"));
    overview("admOverviewCustomers", Object.keys(customers).length.toLocaleString("en-US"));
    overview("admOverviewPending", pending.toLocaleString("en-US"));
    overview("admOverviewDelivered", delivered.toLocaleString("en-US"));
    overview("admOverviewCancelled", cancelled.toLocaleString("en-US"));
    document.getElementById("admStatCount").textContent = realOrders;
    document.getElementById("admStatRevenue").textContent = "৳" + revenue.toLocaleString("en-US");
    document.getElementById("admStatDeliveredValue").textContent = "৳" + MaOrderInsights.analyze(orders).groups.delivered.value.toLocaleString("en-US");
    document.getElementById("admStatPending").textContent = pending;
    document.getElementById("admStatShipped").textContent = shipped;
    var todayCountNode = document.getElementById("dzTodayCount"); if (todayCountNode) todayCountNode.textContent = todayCount;
    var todayRevenueNode = document.getElementById("dzTodayRev"); if (todayRevenueNode) todayRevenueNode.textContent = "৳" + todayRev.toLocaleString("en-US");
    var ps = phoneStats(orders.filter(function (o) { return statusKey(o.status) !== "fake"; })), rep = 0;
    Object.keys(ps).forEach(function (p) { if (ps[p].total >= 2) rep++; });
    var repeatNode = document.getElementById("dzRepeat"); if (repeatNode) repeatNode.textContent = rep;

    var max = Math.max.apply(null, days.map(function (x) { return x.n; }).concat([1]));
    var names = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহ", "শুক্র", "শনি"];
    document.getElementById("dzWeekTotal").textContent = "মোট " + days.reduce(function (a, x) { return a + x.n; }, 0);
    var weekEl = document.getElementById("dzWeekCount"); if (weekEl) weekEl.textContent = days.reduce(function (a, x) { return a + x.n; }, 0);
    document.getElementById("dzBars").innerHTML = days.map(function (x) {
      return '<div class="dz-bar' + (x.key === todayKey ? " is-today" : "") + '"><em>' + x.n + '</em><div style="height:' + Math.max(3, Math.round(x.n / max * 100)) + '%"></div><span>' + names[x.date.getUTCDay()] + "</span></div>";
    }).join("");

    var order = ["pending", "confirmed", "shipped", "delivered", "returning", "cancelled", "returned", "fake", "other"];
    var labels = { pending: "অপেক্ষমাণ", confirmed: "নিশ্চিত", shipped: "কুরিয়ারে পাঠানো", delivered: "ডেলিভারি সম্পন্ন", returning: "ফেরত আসছে", cancelled: "বাতিল", returned: "ফেরত", fake: "ভুয়া (হিসাবের বাইরে)", other: "অন্যান্য" };
    var present = order.filter(function (k) { return counts[k]; });
    document.getElementById("dzSplit").innerHTML = present.map(function (k) {
      return '<i style="width:' + (counts[k] / orders.length * 100) + "%;background:" + STATUS_COLORS[k] + '"></i>';
    }).join("");
    document.getElementById("dzLegend").innerHTML = present.map(function (k) {
      return '<div><s style="--c:' + STATUS_COLORS[k] + '"></s>' + labels[k] + "<b>" + counts[k] + "</b></div>";
    }).join("");
    var top = Object.keys(districts).sort(function (a, b) { return districts[b] - districts[a]; }).slice(0, 5);
    document.getElementById("dzDist").innerHTML = top.map(function (d) { return "<span>" + escapeHtml(d) + " · " + districts[d] + "</span>"; }).join("");
    statsEl.hidden = false;
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setSyncState(state, text) {
    var status = document.getElementById("admSyncStatus");
    status.className = "adm-sync " + state;
    document.getElementById("admSyncText").textContent = text;
  }

  function friendlyError(err) {
    var code = String(err && (err.code || err.message) || "").toUpperCase();
    if (/INVALID_TOKEN|EXPIRED|NOT_ADMIN|NO_TOKEN|NOT_LOGGED_IN/.test(code)) return "আপনার অ্যাডমিন সেশন শেষ হয়েছে। আবার লগ ইন করে চেষ্টা করুন।";
    if (code.indexOf("API_MISSING") !== -1) return "অ্যাডমিন API কনফিগার করা নেই। সাইট কনফিগারেশন যাচাই করুন।";
    if (code.indexOf("TIMEOUT") !== -1) return "সার্ভার সাড়া দিতে সময় নিচ্ছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।";
    if (code.indexOf("DEPLOY_OLD") !== -1 || code.indexOf("INVALID_RESPONSE") !== -1) return "সার্ভার থেকে অপ্রত্যাশিত উত্তর এসেছে। Apps Script-এর বর্তমান deployment যাচাই করুন।";
    if (code.indexOf("NO_SHEET") !== -1) return "অর্ডার শিট পাওয়া যায়নি। Google Sheet সংযোগ যাচাই করুন।";
    return "সার্ভারের সঙ্গে সংযোগ করা যায়নি। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।";
  }

  function setAdminLink(id, rawUrl, host) {
    var link = document.getElementById(id);
    link.hidden = true;
    try {
      var url = new URL(String(rawUrl || ""));
      if (url.protocol !== "https:" || url.hostname !== host) return;
      link.href = url.href;
      link.hidden = false;
    } catch (e) {}
  }

  var ordersShown = false;
  // Only the newest request may paint: a slower, older answer must not bring back an old status.
  var loadNo = 0;
  var lastLoadAt = 0;
  function applyOrders(res) {
    var orders = Array.isArray(res.orders) ? res.orders : [];
    ordersShown = true;
    document.getElementById("admOrderCount").textContent = orders.length + "টি লোড করা অর্ডার";
    renderOrders(orders);
    renderStats(orders);
    document.getElementById("admOrdersBody").setAttribute("aria-busy", "false");
    if (res.sheetUrl) setAdminLink("admOpenSheet", res.sheetUrl, "docs.google.com");
    if (res.scriptUrl) setAdminLink("admOpenScript", res.scriptUrl, "script.google.com");
  }
  function loadOrders(options) {
    var mine = ++loadNo;
    lastLoadAt = Date.now();
    var cached = MaAdmin.cached("AdminOrders", { Limit: 100 });
    if (cached) {
      applyOrders(cached);
      setSyncState("checking", "সংরক্ষিত ডেটা দেখানো হচ্ছে · লাইভ আপডেট যাচাই হচ্ছে…");
    } else {
      setSyncState("checking", "অর্ডার ডেটা আপডেট হচ্ছে…");
    }
    var btn = document.getElementById("admRefresh");
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.textContent = "আপডেট হচ্ছে…";
    document.getElementById("admOrdersBody").setAttribute("aria-busy", "true");
    return MaAdmin.fetchOrders(100, options).then(function (res) {
      if (mine !== loadNo) return;
      applyOrders(res);
      document.getElementById("admLoadNotice").hidden = true;
      var time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Dhaka" }).format(new Date());
      setSyncState("ok", "সর্বশেষ সফল আপডেট " + time + " (বাংলাদেশ সময়)");
    }).catch(function (err) {
      if (mine !== loadNo) return;
      var message = friendlyError(err);
      setSyncState("error", ordersShown ? "আপডেট ব্যর্থ · আগের ডেটা দেখানো হচ্ছে" : "অর্ডার ডেটা লোড করা যায়নি");
      if (ordersShown) {
        var notice = document.getElementById("admLoadNotice");
        notice.textContent = message + " আগের লোড করা তথ্য অপরিবর্তিত রাখা হয়েছে।";
        notice.hidden = false;
      } else {
        var body = document.getElementById("admOrdersBody");
        body.innerHTML = '<tr><td colspan="7"><div class="dz-error" role="alert"><b>অর্ডার ডেটা পাওয়া যায়নি</b><span>' + escapeHtml(message) + '</span><button type="button" id="admRetry">আবার চেষ্টা করুন</button></div></td></tr>';
        var retry = document.getElementById("admRetry");
        if (retry) retry.addEventListener("click", function () { loadOrders({ maxAgeMs: 0 }); });
      }
    }).then(function () {
      if (mine !== loadNo) return;
      btn.disabled = false;
      btn.setAttribute("aria-busy", "false");
      btn.textContent = "আপডেট";
      document.getElementById("admOrdersBody").setAttribute("aria-busy", "false");
    });
  }

  MaAdminGuard.require().then(function (s) {
    if (!s) return;
    session = s;
    document.getElementById("admUserLabel").textContent =
      (s.name || "Admin") + (s.email ? " · " + s.email : "");
    if (s.sheetUrl) setAdminLink("admOpenSheet", s.sheetUrl, "docs.google.com");
    if (s.scriptUrl) setAdminLink("admOpenScript", s.scriptUrl, "script.google.com");
    loadOrders({ maxAgeMs: 15000 });
  });

  document.getElementById("admRefresh").addEventListener("click", function () { loadOrders({ maxAgeMs: 0 }); });
  document.getElementById("admRecentSearch").addEventListener("input", function(e){ recentQuery=e.target.value.trim().toLowerCase(); renderOrders(recentOrders); });
  document.getElementById("admRecentGroups").addEventListener("click", function (e) {
    var b = e.target.closest("[data-group]");
    if (!b) return;
    recentGroup = b.getAttribute("data-group");
    renderOrders(recentOrders);
    document.querySelector('#admRecentGroups [data-group="' + recentGroup + '"]').focus();
  });
  document.getElementById("admOrdersBody").addEventListener("click", function (e) {
    var b = e.target.closest("[data-order-action]");
    var order = b && window.__admOrdersById[b.getAttribute("data-row")];
    if (!order) return;
    var kind = b.getAttribute("data-order-action");
    MaOrderCancel.open(order, kind, dashboardStatusLabel, function (saved, result) {
      // Show the saved status at once, then read the list again from the sheet.
      recentOrders.forEach(function (o) { if (o.orderId === order.orderId) o.status = saved.status || o.status; });
      renderOrders(recentOrders);
      renderStats(recentOrders);
      var note = document.getElementById("admOrderActionNote");
      note.hidden = result === "changed";
      note.textContent = "✓ #" + order.orderId + (kind === "cancel" ? (result === "already" ? " আগেই বাতিল করা ছিল।" : " বাতিল হয়েছে।") : " আবার চালু আছে। এখন: " + dashboardStatusLabel(saved.status) + "।");
      loadOrders({ maxAgeMs: 0 });
      document.getElementById("admTasksRefresh").click();
    });
  });
  // A status changed in the Sheet (or another tab) shows up when the admin comes back to this tab.
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && session && Date.now() - lastLoadAt > 20000) loadOrders({ maxAgeMs: 0 });
  });
  document.getElementById("admLogout").addEventListener("click", function () {
    MaAdmin.logout();
    location.href = "admin-login.html";
  });

  // Mobile sidebar drawer
  var sidebar = document.getElementById("admSidebar");
  var backdrop = document.getElementById("admSbBackdrop");
  var menuBtn = document.getElementById("admMenuBtn");
  var closeBtn = document.getElementById("admSbClose");
  function openDrawer() { sidebar.classList.add("is-open"); backdrop.classList.add("is-open"); }
  function closeDrawer() { sidebar.classList.remove("is-open"); backdrop.classList.remove("is-open"); }
  if (menuBtn) menuBtn.addEventListener("click", openDrawer);
  if (closeBtn) closeBtn.addEventListener("click", closeDrawer);
  if (backdrop) backdrop.addEventListener("click", closeDrawer);
})();
