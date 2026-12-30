/* Admin → আজকের কাজ: everything that waits for a person, in the order it should be done: call, send to the courier,
   follow a late parcel, settle returned and partial parcels. Reads AdminOrderList + AdminReturnList; saves with the same
   requests as the order pages (AdminOrderUpdate, AdminSendCourier), after reading the order again. */
(function (root) {
  "use strict";
  var HOUR = 3600000, DAY = 24 * HOUR;
  var RULES = { recallHours: 3, oldDays: 30, lateInside: 5, lateOutside: 7, lateWindow: 90, manyCalls: 3 };

  function text(v) { return String(v == null ? "" : v).trim(); }
  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }
  /** "dd-MM-yyyy HH:mm(:ss)" (Dhaka) or an ISO time -> ms, or null. */
  function when(value) {
    var m = /^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(text(value));
    if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)) - 6 * HOUR;
    var t = Date.parse(text(value));
    return Number.isFinite(t) ? t : null;
  }
  function stamp(now) {
    var s = new Date(now + 6 * HOUR).toISOString();
    return s.slice(8, 10) + "-" + s.slice(5, 7) + "-" + s.slice(0, 4) + " " + s.slice(11, 16);
  }

  // Unanswered calls live in the order's admin note, so every phone and computer sees them. One mark, counted up.
  var CALL_MARK = /📞 ফোন ধরেনি ×(\d+) \((\d{2}-\d{2}-\d{4} \d{2}:\d{2})\)/;
  function calls(note) {
    var m = CALL_MARK.exec(text(note));
    return m ? { count: Number(m[1]), at: when(m[2]) } : { count: 0, at: null };
  }
  function addCall(note, now) {
    note = text(note).replace(/^'/, "");
    var mark = "📞 ফোন ধরেনি ×" + (calls(note).count + 1) + " (" + stamp(now) + ")";
    if (CALL_MARK.test(note)) return note.replace(CALL_MARK, mark);
    return (mark + (note ? " | " + note : "")).slice(0, 500);
  }

  function status(o) { return text(o.status).toLowerCase(); }
  function isSent(o) { return !!(text(o.tracking) || text(o.consignmentId)); }
  function isDhaka(o) { var d = text(o.district).toLowerCase(); return /ভিতরে|inside/.test(d) || /^(ঢাকা|dhaka)$/.test(d); }
  function toCall(o) { return !isSent(o) && /^(|pending|no response)$/.test(status(o)); }
  function toSend(o) { return !isSent(o) && /^(confirmed|processing)$/.test(status(o)); }

  /** Pure: orders -> { call, later, send, late, old } */
  function build(orders, now) {
    var out = { call: [], later: [], send: [], late: [], old: [] }, open = {};
    (orders || []).forEach(function (o) {
      if (o && !o.isTestOrder && text(o.phone) && (toCall(o) || toSend(o))) open[o.phone] = (open[o.phone] || 0) + 1;
    });
    (orders || []).forEach(function (o) {
      if (!o || !text(o.orderId) || o.isTestOrder) return;
      var at = when(o.time), age = at == null ? null : Math.max(0, now - at), days = age == null ? null : Math.floor(age / DAY);
      var row = { order: o, at: at, age: age, days: days, calls: calls(o.adminNote), sameNumber: open[o.phone] || 0 };
      if (toCall(o) || toSend(o)) {
        if (o.oldRecord || (days != null && days > RULES.oldDays)) out.old.push(row);
        else if (toSend(o)) out.send.push(row);
        else if (status(o) === "no response" && row.calls.at != null && now - row.calls.at < RULES.recallHours * HOUR) out.later.push(row);
        else out.call.push(row);
        return;
      }
      var courier = text(o.courierStatus).toLowerCase();
      if (status(o) !== "shipped" || /delivered|cancel|return|partial/.test(courier)) return;
      row.hold = /hold/.test(courier);
      if (days != null && days > RULES.lateWindow) return;
      if (row.hold || (days != null && days >= (isDhaka(o) ? RULES.lateInside : RULES.lateOutside))) out.late.push(row);
    });
    function newest(a, b) { return (b.at || 0) - (a.at || 0); }
    function oldest(a, b) { return (a.at || 0) - (b.at || 0); }
    out.call.sort(newest); // a fresh order is the easiest to confirm
    out.later.sort(function (a, b) { return a.calls.at - b.calls.at; });
    out.send.sort(oldest);
    out.late.sort(function (a, b) { return a.hold !== b.hold ? (a.hold ? -1 : 1) : oldest(a, b); });
    out.old.sort(newest);
    return out;
  }

  /** Reads the order again, checks it still needs this, then saves. Resolves { result: "saved" | "changed", order, hooks }. */
  function change(admin, id, still, fieldsFor) {
    return admin.call("AdminOrderGet", { OrderId: id }).then(function (r) {
      var fresh = r.order || {};
      if (!still(fresh)) return { result: "changed", order: fresh };
      return admin.call("AdminOrderUpdate", Object.assign({ OrderId: id }, fieldsFor(fresh))).then(function (res) {
        return { result: "saved", order: res.order || fresh, hooks: res.hooks || {} };
      });
    });
  }

  var api = { RULES: RULES, when: when, calls: calls, addCall: addCall, build: build, change: change, toCall: toCall, toSend: toSend };
  if (typeof module === "object" && module.exports) { module.exports = api; return; }
  root.MaToday = api;

  /* ---------------- page ---------------- */
  var doc = root.document, state = { orders: null, returns: null, returnsError: "", loadedAt: 0, busy: false, tab: "call" };
  function $(id) { return doc.getElementById(id); }
  function esc(s) { return text(s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function bn(n) { return String(n).replace(/\d/g, function (d) { return "০১২৩৪৫৬৭৮৯"[d]; }); }
  function money(n) { return "৳" + num(n).toLocaleString("en-US", { maximumFractionDigits: 0 }); }
  function ago(ms) {
    if (ms == null) return "সময় জানা নেই";
    var m = Math.floor(ms / 60000);
    if (m < 60) return bn(Math.max(1, m)) + " মিনিট আগে";
    if (m < 1440) return bn(Math.floor(m / 60)) + " ঘণ্টা আগে";
    return bn(Math.floor(m / 1440)) + " দিন আগে";
  }
  var STATUS = { pending: "অপেক্ষমাণ", "no response": "ফোন ধরেনি", confirmed: "নিশ্চিত", processing: "প্রস্তুত হচ্ছে", shipped: "কুরিয়ারে", delivered: "ডেলিভারি হয়েছে", cancelled: "বাতিল", fake: "Fake" };
  function statusLabel(s) { return STATUS[text(s).toLowerCase()] || text(s) || "অপেক্ষমাণ"; }

  var EMPTY = {
    call: "এখন ফোন দেওয়ার মতো কোনো অর্ডার নেই।", send: "কুরিয়ারে পাঠানো বাকি নেই।",
    late: "কোনো পার্সেল দেরিতে নেই।", back: "ফেরত বা আংশিক ডেলিভারির কোনো কাজ বাকি নেই।"
  };
  function chips(kind, r) {
    var o = r.order, list = [];
    if (kind === "call" || kind === "later") {
      if (r.calls.count) list.push([r.calls.count >= RULES.manyCalls ? "bad" : "warn", bn(r.calls.count) + " বার ধরেনি"]);
      else if (status(o) === "no response") list.push(["warn", "ফোন ধরেনি"]);
    }
    if (kind === "late") list.push(r.hold ? ["bad", "হোল্ড: কুরিয়ার কাস্টমারকে পাচ্ছে না"] : ["warn", bn(r.days) + " দিন হয়ে গেছে"]);
    if (kind === "send" && r.days >= 1) list.push(["warn", bn(r.days) + " দিন ধরে বাকি"]);
    if (o.blocked) list.push(["bad", "নম্বর ব্লক করা"]);
    else if (o.risk === "high") list.push(["bad", "ঝুঁকি বেশি"]);
    else if (o.risk === "medium" || o.reviewNeeded) list.push(["warn", "যাচাই করে নিন"]);
    if (r.sameNumber > 1) list.push(["warn", "একই নম্বরে " + bn(r.sameNumber) + "টি অর্ডার"]);
    return list.map(function (c) { return '<span class="td-chip is-' + c[0] + '">' + esc(c[1]) + "</span>"; }).join("");
  }
  function buttons(kind, r) {
    var o = r.order, id = esc(o.orderId), tools = root.MaOrderTools, out = [];
    var tel = text(o.phone).replace(/[^\d+]/g, ""), wa = tools ? tools.waUrl(o) : "";
    function b(act, label, cls) { return '<button type="button" class="adm-btn' + (cls ? " " + cls : "") + '" data-act="' + act + '" data-id="' + id + '">' + label + "</button>"; }
    if (tel) out.push('<a class="adm-btn td-tel" href="tel:' + esc(tel) + '">কল দিন</a>');
    if (wa && kind !== "late") out.push('<a class="adm-btn" href="' + esc(wa) + '" target="_blank" rel="noopener">WhatsApp</a>');
    if (kind === "call" || kind === "later") {
      out.push(b("confirm", "কনফার্ম", "adm-btn-primary"), b("missed", "ফোন ধরেনি"), b("cancel", "বাতিল"));
      var advance = tools && (o.risk === "high" || o.risk === "medium") ? tools.advanceUrl(o) : "";
      if (advance) out.push('<a class="adm-btn" href="' + esc(advance) + '" target="_blank" rel="noopener">অগ্রিম চান</a>');
    } else if (kind === "send") {
      out.push(b("send", (/^pathao$/i.test(text(o.courier)) ? "Pathao" : "Steadfast") + "-এ পাঠান", "adm-btn-primary"), b("cancel", "বাতিল"));
    }
    return out.join("");
  }
  function card(kind, r) {
    var o = r.order, items = (o.items || []).slice(0, 2).map(function (x) { return text(x).slice(0, 90); }).filter(Boolean);
    var more = (o.items || []).length - items.length;
    return '<li class="td-card" data-card="' + esc(o.orderId) + '"><div class="td-top"><div><b class="td-name">' + esc(o.name || "নাম নেই") + '</b><a class="td-id" href="admin-order.html?id=' + encodeURIComponent(o.orderId) + '">' + esc(o.orderId) + "</a></div>" +
      '<div class="td-sum"><b>' + money(o.total) + "</b><small>" + esc(ago(r.age)) + "</small></div></div>" +
      '<p class="td-line">' + esc(o.phone) + (text(o.address) ? " · " + esc(text(o.address).slice(0, 110)) : "") + "</p>" +
      (items.length ? '<p class="td-line is-soft">' + items.map(esc).join("<br>") + (more > 0 ? "<br>আরও " + bn(more) + "টি পণ্য" : "") + "</p>" : "") +
      '<div class="td-chips">' + chips(kind, r) + "</div>" +
      '<div class="td-acts">' + buttons(kind, r) + '</div><p class="td-msg" role="status" hidden></p></li>';
  }
  function backCard(x) {
    var partial = !!x.needsAmount;
    return '<li class="td-card"><div class="td-top"><div><b class="td-name">' + esc(x.customer || "নাম নেই") + '</b><a class="td-id" href="admin-order.html?id=' + encodeURIComponent(x.orderId) + '">' + esc(x.orderId) + '</a></div><div class="td-sum"><b>' + money(x.total) + "</b><small>" + esc(x.courier || "") + "</small></div></div>" +
      '<p class="td-line is-soft">' + (partial ? "আংশিক ডেলিভারি: কাস্টমার কী রেখেছে ও কত টাকা দিয়েছে লিখতে হবে। তার আগে বিক্রিতে ধরা হয় না।" : "পার্সেল ফেরত আসছে। হাতে পেলে “বুঝে পেয়েছি” চাপুন।") + "</p>" +
      '<div class="td-acts"><a class="adm-btn' + (partial ? " adm-btn-primary" : "") + '" href="courier-management.html#returns">' + (partial ? "হিসাব মেলান" : "ফেরত পার্সেল দেখুন") + "</a></div></li>";
  }
  var SHOW = 30;
  function list(id, kind, rows, emptyText) {
    $(id).innerHTML = rows.length ? rows.slice(0, SHOW).map(function (r) { return kind === "back" ? backCard(r) : card(kind, r); }).join("") +
      (rows.length > SHOW ? '<li class="td-empty">আরও ' + bn(rows.length - SHOW) + "টি আছে। ওপরেরগুলো শেষ করলে বাকিগুলো আসবে।</li>" : "")
      : '<li class="td-empty">' + esc(emptyText) + "</li>";
  }
  function paint() {
    if (!state.orders) return;
    var t = build(state.orders, Date.now());
    var back = state.returns ? state.returns.slice().sort(function (a, b) { return (b.needsAmount ? 1 : 0) - (a.needsAmount ? 1 : 0); }) : [];
    var counts = { call: t.call.length, send: t.send.length, late: t.late.length, back: back.length };
    Object.keys(counts).forEach(function (k) {
      $("tdCount-" + k).textContent = k === "back" && !state.returns ? "—" : bn(counts[k]);
      var on = state.tab === k;
      $("tdTab-" + k).classList.toggle("is-active", on);
      $("tdTab-" + k).setAttribute("aria-selected", String(on));
      $("tdTab-" + k).tabIndex = on ? 0 : -1;
      $("tdPanel-" + k).hidden = !on;
    });
    list("tdList-call", "call", t.call, EMPTY.call);
    $("tdLater").hidden = !t.later.length;
    $("tdLaterCount").textContent = bn(t.later.length);
    list("tdList-later", "later", t.later, "");
    list("tdList-send", "send", t.send, EMPTY.send);
    list("tdList-late", "late", t.late, EMPTY.late);
    if (state.returns) list("tdList-back", "back", back, EMPTY.back);
    else $("tdList-back").innerHTML = '<li class="td-empty">' + esc(state.returnsError || "লোড হচ্ছে…") + "</li>";
    $("tdOld").hidden = !t.old.length;
    $("tdOldCount").textContent = bn(t.old.length);
    var left = counts.call + counts.send + counts.late + counts.back;
    $("tdSummary").textContent = left ? "মোট " + bn(left) + "টি কাজ বাকি" : (state.returns ? "আজকের সব কাজ শেষ" : "");
  }

  function readOrders() {
    var all = [];
    function page(cursor, n) {
      var q = { Limit: 300 };
      if (cursor) q.Cursor = cursor;
      return root.MaAdmin.call("AdminOrderList", q, { timeoutMs: 60000, maxAgeMs: 0 }).then(function (r) {
        all = all.concat(r.orders || []);
        // Newest first: once a page is older than the window, nothing earlier is today's work.
        var last = all.length ? when(all[all.length - 1].time) : null;
        var done = !r.nextCursor || n >= 10 || (last != null && Date.now() - last > (RULES.lateWindow + 30) * DAY);
        return done ? all : page(r.nextCursor, n + 1);
      });
    }
    return page(0, 1);
  }
  function load() {
    if (state.busy) return;
    state.busy = true;
    $("tdState").textContent = state.orders ? "আপডেট হচ্ছে…" : "অর্ডার লোড হচ্ছে…";
    $("tdState").className = "ms-state";
    root.MaAdmin.call("AdminReturnList", {}, { timeoutMs: 60000, maxAgeMs: 0 }).then(function (r) { state.returns = r.pending || []; state.returnsError = ""; }, function (e) {
      if (!state.returns) state.returnsError = "ফেরত পার্সেল লোড হয়নি: " + text(e && e.message);
    }).then(paint);
    readOrders().then(function (orders) {
      state.orders = orders; state.loadedAt = Date.now();
      $("tdState").textContent = "সর্বশেষ আপডেট " + bn(stamp(state.loadedAt).slice(11));
      paint();
    }, function (e) {
      $("tdState").textContent = "অর্ডার লোড হয়নি: " + text(e && e.message) + (state.orders ? " · আগের তালিকা দেখানো হচ্ছে" : " · Refresh চাপুন");
      $("tdState").className = "ms-state ms-error";
    }).then(function () { state.busy = false; });
  }

  function find(id) { return (state.orders || []).find(function (o) { return o.orderId === id; }); }
  function put(order) {
    state.orders = state.orders.map(function (o) { return o.orderId === order.orderId ? Object.assign({}, o, order) : o; });
  }
  function toast(msg, bad) {
    var n = $("tdToast");
    n.textContent = msg; n.className = "td-toast" + (bad ? " is-bad" : ""); n.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { n.hidden = true; }, bad ? 9000 : 4500);
  }
  function busy(el, on) { el.querySelectorAll("button").forEach(function (b) { b.disabled = on; }); el.classList.toggle("is-busy", on); }
  function fail(el, err) {
    busy(el, false);
    var m = el.querySelector(".td-msg");
    m.textContent = err && err.code ? (err.message || "সেভ হয়নি।") : "সার্ভার থেকে নিশ্চিত উত্তর আসেনি। Refresh চেপে অর্ডারের অবস্থা মিলিয়ে নিন, তারপর আবার চেষ্টা করুন।";
    m.hidden = false;
  }
  function saved(o, r, message) {
    put(r.order);
    toast(r.result === "changed" ? o.orderId + ": কিছু বদলানো হয়নি, অর্ডারটি এর মধ্যেই “" + statusLabel(r.order.status) + "” হয়ে গেছে।" : message, r.result === "changed");
    paint();
  }
  function act(kind, id, el) {
    var o = find(id);
    if (!o || el.classList.contains("is-busy")) return;
    el.querySelector(".td-msg").hidden = true;
    if (kind === "cancel") {
      root.MaOrderCancel.open(o, "cancel", statusLabel, function (order, result) { saved(o, { order: order, result: result === "changed" ? "changed" : "saved" }, id + " বাতিল হয়েছে।"); });
      return;
    }
    if (kind === "send") {
      var due = Math.max(0, num(o.due)), courier = /^pathao$/i.test(text(o.courier)) ? "Pathao" : "Steadfast";
      if (!root.confirm(courier + "-এ পার্সেল পাঠাবেন?\n\n" + o.orderId + " · " + text(o.name) + "\n" + text(o.phone) + "\n" + text(o.address) + "\n\nবাকি টাকা: " + money(due))) return;
      busy(el, true);
      root.MaAdmin.call("AdminSendCourier", { OrderId: id }, { timeoutMs: 60000 }).then(function (r) {
        saved(o, { result: "saved", order: r.order || Object.assign({}, o, { status: "Shipped", tracking: r.tracking, consignmentId: r.consignmentId }) }, id + " " + courier + "-এ পাঠানো হয়েছে। ট্র্যাকিং: " + text(r.tracking));
      }, function (e) { fail(el, e); });
      return;
    }
    busy(el, true);
    change(root.MaAdmin, id, toCall, function (fresh) {
      return kind === "confirm" ? { Status: "Confirmed" } : { Status: "No Response", AdminNote: addCall(fresh.adminNote, Date.now()) };
    }).then(function (r) {
      var sent = r.hooks && r.hooks.courier === "SENT";
      saved(o, r, kind === "confirm" ? id + (sent ? " কনফার্ম হয়েছে, কুরিয়ারেও পাঠানো হয়েছে।" : " কনফার্ম হয়েছে। এখন “কুরিয়ারে দিন” তালিকায় আছে।") : id + " লেখা হয়েছে। " + bn(RULES.recallHours) + " ঘণ্টা পর আবার তালিকায় আসবে।");
    }, function (e) { fail(el, e); });
  }
  function show(tab) { state.tab = tab; paint(); }

  root.MaAdminShell.start(load);
  $("tdMain").addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"), t = e.target.closest("[data-tab]");
    if (b) act(b.getAttribute("data-act"), b.getAttribute("data-id"), b.closest(".td-card"));
    else if (t) show(t.getAttribute("data-tab"));
  });
  $("tdTabs").addEventListener("keydown", function (e) {
    var keys = ["call", "send", "late", "back"], step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    show(keys[(keys.indexOf(state.tab) + step + 4) % 4]);
    $("tdTab-" + state.tab).focus();
  });
  // Back from the phone app after a call: fresh list, without touching a card that is being saved.
  doc.addEventListener("visibilitychange", function () {
    if (!doc.hidden && state.loadedAt && Date.now() - state.loadedAt > 2 * 60000 && !doc.querySelector(".td-card.is-busy,dialog[open]")) load();
  });
})(typeof window !== "undefined" ? window : globalThis);
