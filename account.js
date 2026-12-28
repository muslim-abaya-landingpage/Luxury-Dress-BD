/* account.js — /account: profile, password, orders, vouchers and saved addresses for a signed-in customer.
   Talks to the same Apps Script API as sign-in (RecordType=CustomerAccount, CustomerProfileSave,
   CustomerPasswordChange, CustomerAddressesSave) with the session token. Signed-out visitors go to /signin. */
(function (g) {
  "use strict";
  var doc = g.document;
  var auth = g.MaAuth;
  var root = doc.getElementById("maAccount");
  if (!root) return;

  function $(id) { return doc.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function href(route) { return typeof g.siteHref === "function" ? g.siteHref(route) : route; }
  function toSignin() { g.location.replace("/signin?next=" + encodeURIComponent("/account")); }

  var session = auth && auth.getSession ? auth.getSession() : null;
  if (!session || !session.token) { toSignin(); return; }

  var apiUrl = (g.MA_AUTH_CONFIG && g.MA_AUTH_CONFIG.apiUrl) || "";
  var state = { profile: null, orders: [], vouchers: [] };
  var GENDER = { "": "—", female: "নারী", male: "পুরুষ", other: "অন্যান্য" };
  var ERR = {
    AUTH_REQUIRED: "সেশন শেষ হয়েছে। আবার লগইন করুন।",
    INVALID_NAME: "পুরো নাম লিখুন।",
    INVALID_PHONE: "সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (01XXXXXXXXX)।",
    PHONE_EXISTS: "এই মোবাইল নম্বর অন্য অ্যাকাউন্টে আছে।",
    WEAK_PASSWORD: "কমপক্ষে ৮ অক্ষর, অন্তত একটি অক্ষর ও একটি সংখ্যা দিন।",
    INVALID_PASSWORD: "বর্তমান পাসওয়ার্ড ঠিক নয়।",
    TOO_FAST: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।",
    RATE_LIMIT: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।",
    BAD_ADDRESSES: "ঠিকানা সেভ হয়নি। আবার চেষ্টা করুন।"
  };

  function api(fields) {
    if (!apiUrl) return Promise.reject(new Error("API_MISSING"));
    var body = new URLSearchParams();
    body.append("Token", session.token);
    Object.keys(fields).forEach(function (k) { if (fields[k] != null) body.append(k, String(fields[k])); });
    return fetch(apiUrl, { method: "POST", mode: "cors", credentials: "omit", body: body })
      .then(function (r) { return r.text(); })
      .then(function (t) {
        var j;
        try { j = JSON.parse(t); } catch (e) { j = { ok: false, error: "UNKNOWN" }; }
        if (j && j.error === "AUTH_REQUIRED") {
          if (auth.logout) auth.logout();
          toSignin();
        }
        return j;
      });
  }

  var msgTimer = 0;
  function say(text, bad) {
    var m = $("acMsg");
    m.textContent = text;
    m.hidden = !text;
    m.classList.toggle("is-bad", !!bad);
    clearTimeout(msgTimer);
    if (text && !bad) msgTimer = setTimeout(function () { m.hidden = true; }, 4000);
  }
  function errText(res, fallback) {
    return (res && ERR[res.error]) || (res && res.message) || fallback || "কিছু একটা ঠিকমতো হয়নি। আবার চেষ্টা করুন।";
  }
  function busy(form, on) {
    Array.prototype.forEach.call(form.querySelectorAll("button"), function (b) { b.disabled = on; });
  }

  /* ---------- tabs ---------- */
  function showTab(name) {
    Array.prototype.forEach.call(doc.querySelectorAll("[data-ac-tab]"), function (b) {
      var on = b.getAttribute("data-ac-tab") === name;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    Array.prototype.forEach.call(doc.querySelectorAll("[data-ac-panel]"), function (p) {
      p.hidden = p.getAttribute("data-ac-panel") !== name;
    });
    try { g.history.replaceState(null, "", name === "details" ? "/account" : "/account#" + name); } catch (e) {}
  }

  /* ---------- render ---------- */
  function renderProfile() {
    var p = state.profile || {};
    var name = p.name || session.name || "আমার অ্যাকাউন্ট";
    $("acName").textContent = name;
    $("acName").classList.remove("ac-skel");
    $("acSub").textContent = p.email || p.phone || "";
    $("acAvatar").textContent = String(name).trim().charAt(0).toUpperCase() || "?";
    $("acOrderCount").textContent = String(state.orders.length);
    $("acVName").textContent = p.name || "দেওয়া নেই";
    $("acVPhone").textContent = p.phone || "দেওয়া নেই";
    $("acVEmail").textContent = p.email || "দেওয়া নেই";
    $("acVGender").textContent = GENDER[p.gender || ""] || "—";
    var f = $("acProfileForm");
    f.elements["name"].value = p.name || "";
    f.elements["phone"].value = p.phone || "";
    f.elements["email"].value = p.email || "";
    f.elements["gender"].value = p.gender || "";
    $("acCurrentWrap").hidden = p.hasPassword === false;
  }

  function money(v) {
    var n = Number(String(v || "").replace(/[^\d.]/g, ""));
    return n > 0 ? "৳" + Math.round(n).toLocaleString("en-US") : esc(v || "");
  }
  function dateText(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }
  function statusClass(s) {
    s = String(s || "").toLowerCase();
    if (/deliver|complete|সম্পন্ন/.test(s)) return "is-done";
    if (/cancel|return|fake|বাতিল/.test(s)) return "is-bad";
    if (/ship|courier|transit|confirm|processing/.test(s)) return "is-move";
    return "is-wait";
  }

  function renderOrders() {
    var box = $("acOrders");
    if (!state.orders.length) {
      box.innerHTML = '<div class="ac-empty"><strong>এখনো কোনো অর্ডার নেই</strong>' +
        (state.profile && !state.profile.phone ? "<p>অর্ডার দেখতে “তথ্য” ট্যাবে আপনার মোবাইল নম্বর যোগ করুন — যে নম্বর দিয়ে অর্ডার করেছেন।</p>" : "<p>এই অ্যাকাউন্টের মোবাইল নম্বরে কোনো অর্ডার পাওয়া যায়নি।</p>") +
        '<a class="ac-btn" href="' + esc(href("/category")) + '">কেনাকাটা শুরু করুন</a></div>';
      return;
    }
    box.innerHTML = state.orders.map(function (o) {
      return '<article class="ac-card ac-order">' +
        '<header><strong>' + (o.orderId ? "#" + esc(o.orderId) : "অর্ডার") + '</strong>' +
        '<span class="ac-status ' + statusClass(o.status) + '">' + esc(o.statusText || o.status || "Pending") + "</span></header>" +
        '<p class="ac-order-product">' + esc(o.product) + (o.size ? ' <span>· ' + esc(o.size) + "</span>" : "") + "</p>" +
        '<div class="ac-order-meta"><span>' + esc(dateText(o.date)) + (o.qty ? " · পরিমাণ " + esc(o.qty) : "") + "</span><b>" + money(o.total) + "</b></div>" +
        (o.courierText || o.tracking ? '<p class="ac-order-courier">কুরিয়ার: ' + esc([o.courierText, o.tracking].filter(Boolean).join(" · ")) + "</p>" : "") +
        (o.coupon ? '<p class="ac-order-courier">ভাউচার: ' + esc(o.coupon) + "</p>" : "") +
        "</article>";
    }).join("") +
      '<a class="ac-link" href="' + esc(href("/order-track")) + '">অর্ডার ট্র্যাক পেজে বিস্তারিত দেখুন →</a>';
  }

  function renderVouchers() {
    var box = $("acVouchers");
    var used = state.vouchers.map(function (v) {
      return '<article class="ac-card ac-voucher"><span class="ac-voucher-code">' + esc(v.code) + "</span>" +
        "<span>" + v.uses + " বার ব্যবহার" + (v.saved > 0 ? " · মোট সাশ্রয় ৳" + Math.round(v.saved) : "") +
        (v.lastUsed ? " · শেষবার " + esc(dateText(v.lastUsed)) : "") + "</span></article>";
    }).join("");
    box.innerHTML = (used ? '<h3 class="ac-sub-h">আপনি যে ভাউচার ব্যবহার করেছেন</h3>' + used : "") +
      '<div class="ac-empty">' + (used ? "" : "<strong>এখনো কোনো ভাউচার ব্যবহার করা হয়নি</strong>") +
      "<p>ভাউচার/কুপন কোড থাকলে চেকআউটে “কুপন কোড” ঘরে লিখুন — ছাড় সাথে সাথে বসে যাবে। নতুন অফারের খবর আমাদের Facebook পেজে দেওয়া হয়।</p></div>";
  }

  function renderAddresses() {
    var list = (state.profile && state.profile.addresses) || [];
    var box = $("acAddresses");
    if (!list.length) {
      box.innerHTML = '<div class="ac-empty"><strong>কোনো ঠিকানা সেভ করা নেই</strong><p>ঠিকানা সেভ করে রাখলে পরের অর্ডারে দেখে নিতে সুবিধা হয়।</p></div>';
    } else {
      box.innerHTML = list.map(function (a) {
        return '<article class="ac-card ac-address" data-id="' + esc(a.id) + '">' +
          "<header><strong>" + esc(a.label || "ঠিকানা") + "</strong>" + (a.isDefault ? '<span class="ac-status is-done">ডিফল্ট</span>' : "") + "</header>" +
          "<p>" + esc([a.name, a.phone].filter(Boolean).join(" · ")) + "</p>" +
          "<p>" + esc(a.address) + (a.district ? ", " + esc(a.district) : "") + "</p>" +
          '<div class="ac-actions"><button type="button" class="ac-btn-ghost" data-ac-addr-edit="' + esc(a.id) + '">এডিট</button>' +
          '<button type="button" class="ac-btn-ghost ac-danger" data-ac-addr-del="' + esc(a.id) + '">মুছুন</button></div></article>';
      }).join("");
    }
    $("acAddAddress").hidden = list.length >= 5;
  }

  function renderAll() { renderProfile(); renderOrders(); renderVouchers(); renderAddresses(); }

  /* ---------- load ---------- */
  function load() {
    say("লোড হচ্ছে…");
    api({ RecordType: "CustomerAccount" }).then(function (res) {
      if (!res || !res.ok) { say(errText(res, "অ্যাকাউন্ট লোড হয়নি। পেজটি আবার খুলুন।"), true); return; }
      state.profile = res.profile || {};
      state.orders = Array.isArray(res.orders) ? res.orders : [];
      state.vouchers = Array.isArray(res.vouchers) ? res.vouchers : [];
      say("");
      renderAll();
    }).catch(function () { say("ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।", true); });
  }

  /* ---------- events ---------- */
  function toggleEdit(which, on) {
    var map = { profile: ["acProfileView", "acProfileForm"], password: ["acPasswordView", "acPasswordForm"] };
    if (which === "address") { $("acAddressForm").hidden = !on; if (on) $("acAddressForm").scrollIntoView({ behavior: "smooth", block: "center" }); return; }
    var ids = map[which];
    if (!ids) return;
    $(ids[0]).hidden = on;
    $(ids[1]).hidden = !on;
    if (!on && which === "password") $("acPasswordForm").reset();
    if (!on && which === "profile") renderProfile();
  }

  function openAddressForm(a) {
    var f = $("acAddressForm");
    f.reset();
    f.elements["id"].value = (a && a.id) || "";
    f.elements["label"].value = (a && a.label) || "";
    f.elements["name"].value = (a && a.name) || (state.profile && state.profile.name) || "";
    f.elements["phone"].value = (a && a.phone) || (state.profile && state.profile.phone) || "";
    f.elements["district"].value = (a && a.district) || "";
    f.elements["address"].value = (a && a.address) || "";
    f.elements["isDefault"].checked = !!(a && a.isDefault);
    toggleEdit("address", true);
  }

  function saveAddresses(list, done) {
    api({ RecordType: "CustomerAddressesSave", Addresses: JSON.stringify(list) }).then(function (res) {
      if (!res || !res.ok) { say(errText(res), true); if (done) done(false); return; }
      state.profile.addresses = res.addresses || [];
      renderAddresses();
      say(res.message || "সেভ হয়েছে।");
      if (done) done(true);
    }).catch(function () { say("সেভ হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।", true); if (done) done(false); });
  }

  root.addEventListener("click", function (ev) {
    var t = ev.target.closest ? ev.target.closest("button, a") : null;
    if (!t) return;
    if (t.hasAttribute("data-ac-tab")) { showTab(t.getAttribute("data-ac-tab")); return; }
    if (t.hasAttribute("data-ac-edit")) { toggleEdit(t.getAttribute("data-ac-edit"), true); return; }
    if (t.hasAttribute("data-ac-cancel")) { toggleEdit(t.getAttribute("data-ac-cancel"), false); return; }
    if (t.id === "acAddAddress") { openAddressForm(null); return; }
    var list = (state.profile && state.profile.addresses) || [];
    if (t.hasAttribute("data-ac-addr-edit")) {
      var id = t.getAttribute("data-ac-addr-edit");
      openAddressForm(list.filter(function (a) { return a.id === id; })[0]);
      return;
    }
    if (t.hasAttribute("data-ac-addr-del")) {
      var del = t.getAttribute("data-ac-addr-del");
      if (!g.confirm("এই ঠিকানাটি মুছে ফেলবেন?")) return;
      saveAddresses(list.filter(function (a) { return a.id !== del; }));
      return;
    }
    if (t.id === "acSignOut") {
      if (auth.logout) auth.logout();
      g.location.href = href("/");
    }
  });

  $("acProfileForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target;
    var phone = f.elements["phone"].value.replace(/[^\d]/g, "");
    if (phone && !/^01[3-9]\d{8}$/.test(phone)) { say(ERR.INVALID_PHONE, true); return; }
    busy(f, true);
    api({ RecordType: "CustomerProfileSave", Name: f.elements["name"].value.trim(), Phone: phone, Gender: f.elements["gender"].value }).then(function (res) {
      busy(f, false);
      if (!res || !res.ok) { say(errText(res), true); return; }
      var phoneChanged = (state.profile && state.profile.phone) !== (res.profile && res.profile.phone);
      state.profile = Object.assign({}, state.profile, res.profile || {});
      toggleEdit("profile", false);
      say(res.message || "সেভ হয়েছে।");
      if (phoneChanged) load(); else renderProfile();
    }).catch(function () { busy(f, false); say("সেভ হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।", true); });
  });

  $("acPasswordForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target;
    if (f.elements["next"].value !== f.elements["confirm"].value) { say("নতুন পাসওয়ার্ড দুইবার একই হয়নি।", true); return; }
    if (f.elements["next"].value.length < 8 || !/[A-Za-z]/.test(f.elements["next"].value) || !/\d/.test(f.elements["next"].value)) { say(ERR.WEAK_PASSWORD, true); return; }
    busy(f, true);
    api({ RecordType: "CustomerPasswordChange", CurrentPassword: f.elements["current"].value, NewPassword: f.elements["next"].value }).then(function (res) {
      busy(f, false);
      if (!res || !res.ok) { say(errText(res), true); return; }
      if (state.profile) state.profile.hasPassword = true;
      toggleEdit("password", false);
      renderProfile();
      say(res.message || "পাসওয়ার্ড বদলানো হয়েছে।");
    }).catch(function () { busy(f, false); say("পাসওয়ার্ড বদলানো যায়নি। আবার চেষ্টা করুন।", true); });
  });

  $("acAddressForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target;
    var phone = f.elements["phone"].value.replace(/[^\d]/g, "");
    if (phone && !/^01[3-9]\d{8}$/.test(phone)) { say("ঠিকানার মোবাইল নম্বর ঠিক নয়।", true); return; }
    var entry = { id: f.elements["id"].value || "", label: f.elements["label"].value.trim(), name: f.elements["name"].value.trim(), phone: phone,
      district: f.elements["district"].value.trim(), address: f.elements["address"].value.trim(), isDefault: f.elements["isDefault"].checked };
    var list = ((state.profile && state.profile.addresses) || []).slice();
    if (entry.isDefault) list = list.map(function (a) { return Object.assign({}, a, { isDefault: false }); });
    var idx = -1;
    list.forEach(function (a, i) { if (entry.id && a.id === entry.id) idx = i; });
    if (idx >= 0) list[idx] = entry; else list.push(entry);
    busy(f, true);
    saveAddresses(list, function (ok) { busy(f, false); if (ok) toggleEdit("address", false); });
  });

  var start = String(g.location.hash || "").replace("#", "");
  if (["orders", "vouchers", "addresses"].indexOf(start) !== -1) showTab(start);
  $("acName").textContent = session.name || " ";
  load();
})(window);
