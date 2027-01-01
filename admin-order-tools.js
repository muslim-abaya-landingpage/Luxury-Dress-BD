/**
 * Muslim Abaya — order panel tools (admin-orders.html + admin-order.html).
 *  - WhatsApp-এ কনফার্ম: wa.me লিংক, অর্ডারের বিবরণ আগে থেকে লেখা
 *  - অগ্রিম ডেলিভারি চার্জ চান: নতুন / ঝুঁকিপূর্ণ কাস্টমারের জন্য bKash নম্বরসহ মেসেজ
 *  - রিভিউ চান: Delivered অর্ডারে Google রিভিউ লিংকসহ ধন্যবাদ মেসেজ
 *  - বাতিল/Fraud/রিটার্নের কারণ: Admin Note-এ "[কারণ: …]" ট্যাগ হিসেবে
 *  - একসাথে অনেক অর্ডার: প্যাকিং স্লিপ প্রিন্ট ও Steadfast-এ পাঠানো
 *  - রিপোর্ট: জেলা, পণ্য ও বাতিলের কারণ অনুযায়ী
 * Pure helpers are exported for tests; DOM wiring runs only when the page has the matching elements.
 */
(function (root) {
  "use strict";

  var REASONS = ["সাইজ মেলেনি", "পছন্দ হয়নি", "ফোন ধরেনি", "ঠিকানা ভুল / পাওয়া যায়নি", "দাম বেশি মনে হয়েছে", "দেরিতে পৌঁছেছে", "ক্রেতা অর্ডার করেননি (Fraud)", "অন্য কারণ"];
  var REASON_STATUSES = /^(cancelled|canceled|fake|returned|return)$/i;
  var REASON_TAG = /\[কারণ:\s*([^\]]+)\]/;

  function text(v) { return String(v == null ? "" : v).trim(); }
  function num(v) { var n = parseFloat(String(v == null ? "" : v).replace(/[^\d.\-]/g, "")); return isFinite(n) ? n : 0; }
  function money(n) { return "৳" + Math.round(Number(n) || 0).toLocaleString("en-US"); }

  /** 01XXXXXXXXX → 8801XXXXXXXXX; anything else → "" (no link). */
  function waPhone(phone) {
    var d = String(phone || "").replace(/\D/g, "");
    if (/^8801\d{9}$/.test(d)) return d;
    if (/^01\d{9}$/.test(d)) return "88" + d;
    if (/^1\d{9}$/.test(d)) return "880" + d;
    return "";
  }

  function itemsOf(o) {
    if (o && o.items && o.items.length) return o.items;
    return String((o && o.design) || "").split(/\n/).map(function (s) { return s.replace(/^\d+\.\s*/, "").trim(); }).filter(Boolean);
  }

  /**
   * What the customer chose of a product sold as a set or in parts: { text, full }, or null when the product has no types.
   * "Only Abaya" and "Abaya Only" are two spellings of the same choice.
   */
  function typeLabel(type) {
    var t = text(type);
    if (!t) return null;
    if (/full|ফুল/i.test(t)) return { text: "ফুল সেট · " + t, full: true };
    if (/^(only\s+abaya|abaya\s+only)$/i.test(t)) return { text: "শুধু আবায়া (ফুল সেট নয়)", full: false };
    if (/\bonly\b|শুধু/i.test(t)) return { text: t + " (ফুল সেট নয়)", full: false };
    return { text: t, full: false };
  }
  function typeBadge(type) {
    var l = typeLabel(type);
    return l ? '<span class="ot-type' + (l.full ? " is-full" : "") + '">' + l.text.replace(/[&<>"]/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }) + "</span>" : "";
  }

  /* ORDER-MESSAGE-START — also used on the server: scripts/build-order-message.mjs copies this part to apps-script/OrderMessage.gs. */
  /** One ordered product as the customer should read it: { name, type, color, size, qty, price (null = not known) }. */
  function orderMessageLines(o) {
    var clean = function (v) { return String(v == null ? "" : v).replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim(); };
    var raw = o.items && o.items.length ? o.items : String(o.design || "").split(/\n/);
    raw = raw.map(function (x) { return clean(x).replace(/^\d+\.\s+/, ""); }).filter(Boolean);
    var cart = (o.cartItems || []).filter(function (c) { return c && (c.name || c.id); });
    var sizes = String(o.size || "").split(/\n/).map(clean).filter(Boolean);
    var sizeOf = function (i) {
      if (raw.length === 1 && sizes.length) return sizes.join(" · ").replace(/^1\.\s*/, "");
      var hit = sizes.filter(function (l) { return l.indexOf((i + 1) + ".") === 0; })[0];
      return hit ? hit.replace(/^\d+\.\s*/, "") : "";
    };
    return raw.map(function (line, i) {
      var c = cart.length === raw.length ? cart[i] : {}, m, t = line, r = { name: "", type: clean(c.productType), color: "", size: clean(c.size), qty: Number(c.qty) || 0, price: null };
      if ((m = /=\s*৳\s*([\d,]+(?:\.\d+)?)\s*$/.exec(t))) { r.price = Number(m[1].replace(/,/g, "")); t = t.slice(0, m.index).trim(); }
      if ((m = /[×x]\s*(\d+)\s*(?:pcs?|টি|পিস)?\s*$/i.exec(t)) || (m = /\(\s*(\d+)\s*(?:টি|pcs?|পিস)?\s*\)\s*$/i.exec(t))) { r.qty = r.qty || Number(m[1]); t = t.slice(0, m.index).trim(); }
      if (r.price == null && Number(c.price) > 0) r.price = Number(c.price) * (r.qty || 1);
      if ((m = /\[Color:\s*([^\]]+)\]/i.exec(t))) { r.color = m[1].trim(); t = t.replace(m[0], "").replace(/\s+/g, " ").trim(); }
      else r.color = clean(c.color);
      // The type and size have their own lines below the name.
      var tail = [r.type, r.size].filter(Boolean).join(" · ");
      if (tail && t.slice(-(tail.length + 2)) === "(" + tail + ")") t = t.slice(0, -(tail.length + 2)).trim();
      if (!r.size && t.indexOf("Body ") === -1) r.size = sizeOf(i);
      if (/সংরক্ষিত নেই|নির্বাচন করা হয়নি/.test(r.size)) r.size = "";
      r.name = t; r.qty = r.qty || 1;
      return r;
    });
  }
  /** The order check sent to the customer on WhatsApp (*bold* is WhatsApp's own). Same look for every category. */
  function orderMessageText(o, ask) {
    var clean = function (v) { return String(v == null ? "" : v).replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim(); };
    var n = function (v) { var x = parseFloat(String(v == null ? "" : v).replace(/[^\d.\-]/g, "")); return isFinite(x) ? x : 0; };
    var tk = function (v) { return "৳" + String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); };
    var type = function (t) {
      if (/full|ফুল/i.test(t)) return "*ফুল সেট* (" + t + ")";
      if (/^(only\s+abaya|abaya\s+only)$/i.test(t)) return "*শুধু আবায়া* (ফুল সেট নয়)";
      return "*" + t + "*" + (/\bonly\b|শুধু/i.test(t) ? " (ফুল সেট নয়)" : "");
    };
    var size = function (t) { return t.replace(/\bBody\s+/gi, "বডি ").replace(/\bPalazzo(?:\s+Length)?\s+/gi, "পালাজো ").replace(/\bSleeve(?:\s+Length)?\s+/gi, "হাতা ").replace(/\bLength\s+/gi, "লম্বা "); };
    var items = orderMessageLines(o), total = n(o.total), charge = n(o.charge), advance = n(o.advance), off = n(o.discount) + n(o.couponDiscount);
    var due = o.due != null && o.due !== "" ? n(o.due) : Math.max(0, total - advance), goods = total - charge + off;
    // Prices of the single products only when they add up to what the order says (an edited order may not).
    var sum = items.reduce(function (s, it) { return it.price == null ? NaN : s + it.price; }, 0), priced = items.length > 0 && Math.abs(sum - goods) < 1;
    var bar = "━━━━━━━━━━━━━━", out = ["আসসালামু আলাইকুম" + (clean(o.name) ? " *" + clean(o.name) + "*" : "") + ",", "",
      "*Muslim Abaya*-তে অর্ডার করার জন্য ধন্যবাদ।", "পাঠানোর আগে অর্ডারটি একবার মিলিয়ে নিন:", "", "*অর্ডার নম্বর:* " + (clean(o.orderId) || "—"), bar];
    items.forEach(function (it, i) {
      if (i) out.push("");
      out.push("*" + (items.length > 1 ? (i + 1) + ") " : "") + it.name + "*");
      if (it.type) out.push("▪ ধরন: " + type(it.type));
      if (it.color) out.push("▪ রং: " + it.color);
      if (it.size) out.push("▪ মাপ: " + size(it.size));
      out.push("▪ পরিমাণ: " + it.qty + "টি");
      if (priced && items.length > 1) out.push("▪ দাম: " + tk(it.price));
    });
    out.push(bar, "পণ্যের দাম: " + tk(goods), "ডেলিভারি চার্জ: " + (charge > 0 ? tk(charge) : "ফ্রি"));
    if (off > 0) out.push("ছাড়: −" + tk(off));
    out.push("*মোট: " + tk(total) + "*");
    if (advance > 0) out.push("অগ্রিম পেয়েছি: " + tk(advance));
    out.push("*পার্সেল পেয়ে দেবেন: " + tk(due) + "*", bar);
    var address = clean(o.address).replace(/[.,\s]+$/, ""), district = clean(o.district);
    // "ঢাকার বাইরে" is the delivery zone, not a place.
    if (address) out.push("*ঠিকানা:* " + address + (district && !/বাইরে|outside/i.test(district) && address.indexOf(district) === -1 ? ", " + district : ""));
    if (clean(o.phone)) out.push("*মোবাইল:* " + clean(o.phone));
    out.push("", ask || "✅ সব ঠিক থাকলে *হ্যাঁ* লিখে জানান।\nসাইজ, রং বা অন্য কিছু বদলাতে চাইলে এখানেই লিখুন।", "", "ধন্যবাদ, *Muslim Abaya*");
    return out.join("\n");
  }
  /* ORDER-MESSAGE-END */
  function confirmMessage(o) { return orderMessageText(o); }

  /* Public shop contacts used in customer messages. Override with window.MA_SHOP_CONTACT = { bkash, reviewUrl }. */
  var SHOP_DEFAULT = { bkash: "01551642683",
    reviewUrl: "https://search.google.com/local/writereview?placeid=ChIJH42n6d23VTcR5pph1yG8RUQ" };
  function shop() {
    var c = (root && root.MA_SHOP_CONTACT) || {};
    return { bkash: text(c.bkash) || SHOP_DEFAULT.bkash, reviewUrl: text(c.reviewUrl) || SHOP_DEFAULT.reviewUrl };
  }
  function hello(o) { return "আসসালামু আলাইকুম" + (text(o.name) ? " " + text(o.name) : "") + ","; }

  function advanceMessage(o) {
    var charge = num(o.charge), s = shop();
    return [hello(o),
      "Muslim Abaya থেকে বলছি। আপনার অর্ডার " + (text(o.orderId) || "") + " পাঠানোর জন্য প্রস্তুত।", "",
      "অর্ডারটি নিশ্চিত করতে ডেলিভারি চার্জ " + (charge > 0 ? money(charge) : "") + " অগ্রিম পাঠাতে অনুরোধ করছি।",
      "bKash / Nagad (Personal, Send Money): " + s.bkash,
      "টাকা পাঠিয়ে Transaction ID বা স্ক্রিনশট এখানে দিন।", "",
      "বাকি টাকা পণ্য হাতে পেয়ে দেবেন। অগ্রিম টাকা মোট বিল থেকে বাদ যাবে। ধন্যবাদ।"].join("\n");
  }
  function reviewMessage(o) {
    return [hello(o),
      "Muslim Abaya থেকে বলছি। আপনার অর্ডার " + (text(o.orderId) || "") + " পেয়েছেন জেনে ভালো লাগছে, কেনাকাটার জন্য ধন্যবাদ।", "",
      "পণ্য পছন্দ হলে এক মিনিট সময় নিয়ে Google-এ একটি রিভিউ দিলে আমরা খুব উপকৃত হব:",
      shop().reviewUrl, "",
      "কোনো সমস্যা থাকলে এখানেই জানান, আমরা সমাধান করে দেব।"].join("\n");
  }
  /** Why to ask for the delivery charge in advance: "" when there is no reason. history = AdminOrderGet history. */
  function advanceReason(o, history) {
    if (o && o.blocked) return "নম্বর ব্লক করা";
    var risk = history && history.risk, st = (history && history.stats) || {};
    if (risk === "high") return "ঝুঁকি বেশি — আগে অর্ডার ফেরত/বাতিল হয়েছে";
    if (risk === "medium") return "সতর্কতা — আগে কিছু অর্ডার ব্যর্থ";
    if (history && !(Number(st.delivered) > 0)) return "নতুন কাস্টমার — আগে কোনো অর্ডার ডেলিভার হয়নি";
    return "";
  }
  /** The advance request makes sense only before shipping, with a delivery charge and no advance yet. */
  function canAskAdvance(o) {
    if (!o || !waPhone(o.phone) || num(o.advance) > 0 || num(o.charge) <= 0) return false;
    if (text(o.tracking) || text(o.consignmentId)) return false;
    return /^(pending|no response|confirmed|)$/i.test(text(o.status));
  }
  function waText(o, message) { var p = waPhone(o && o.phone); return p ? "https://wa.me/" + p + "?text=" + encodeURIComponent(message) : ""; }
  function advanceUrl(o) { return canAskAdvance(o) ? waText(o, advanceMessage(o)) : ""; }
  function reviewUrl(o) { return o && outcome(o) === "delivered" ? waText(o, reviewMessage(o)) : ""; }

  function waUrl(o) {
    var p = waPhone(o && o.phone);
    return p ? "https://wa.me/" + p + "?text=" + encodeURIComponent(confirmMessage(o)) : "";
  }

  /**
   * True when a save would cancel an order that this page shows as not sent yet: the server then refuses
   * if a parcel was booked meanwhile. Cancelling an order already sent (a returned parcel) stays possible.
   */
  function cancelsUnsent(o, nextStatus) {
    o = o || {};
    return /^cancell?ed$/i.test(text(nextStatus)) && !/^(cancell?ed|shipped|delivered)$/i.test(text(o.status)) &&
      !text(o.tracking) && !text(o.consignmentId) && /^(|not[\s_-]*sent)$/i.test(text(o.courierStatus));
  }
  function needsReason(status) { return REASON_STATUSES.test(text(status)); }
  function reasonOf(note) { var m = REASON_TAG.exec(String(note || "")); return m ? m[1].trim() : ""; }
  function withReason(note, reason) {
    var clean = String(note || "").replace(new RegExp(REASON_TAG.source + "\\s*", "g"), "").trim();
    return reason ? ("[কারণ: " + reason + "]" + (clean ? " " + clean : "")) : clean;
  }

  /** delivered | returned | cancelled | fake | active | unknown — courier text wins when present. */
  function outcome(o) {
    var c = text(o.courierStatus).toLowerCase(), s = text(o.status).toLowerCase();
    if (/partial/.test(c)) return "active";
    if (/return/.test(c)) return "returned";
    if (/cancel/.test(c)) return "cancelled";
    if (/^delivered/.test(c)) return "delivered";
    if (s === "delivered") return "delivered";
    if (s === "fake") return "fake";
    if (s === "cancelled" || s === "canceled") return "cancelled";
    if (s === "returned" || s === "return") return "returned";
    if (/^(pending|no response|confirmed|shipped)$/.test(s) || !s) return "active";
    return "unknown";
  }

  /**
   * Item text comes in several shapes (old and new checkout, hand-typed):
   *  "Black Abaya (Body 42 · Length 52) · Body 42 · Length 52 × 2 pcs = ৳1,100"
   *  "Royal Blue Golden (1টি)"  ·  "Black Base Rose (1), Royal Blue Golden (1)"  ·  "Royal-Blue-Golden-Floral-Print"
   * Returns [{ name, key, qty }]; key is a loose match key so the same product groups together.
   */
  function parseItems(line) {
    var src = text(line);
    if (!src) return [];
    var parts = /\(\s*\d+\s*(টি|pcs?)?\s*\)\s*,/i.test(src) ? src.split(/,\s*(?![^()]*\))/) : [src];
    return parts.map(function (part) {
      var s = text(part), qty = 1, m;
      if ((m = /[×x]\s*(\d+)\s*(pcs?|টি|পিস)?\b/i.exec(s))) qty = parseInt(m[1], 10) || 1;
      else if ((m = /\(\s*(\d+)\s*(টি|pcs?|পিস)?\s*\)\s*$/i.exec(s))) qty = parseInt(m[1], 10) || 1;
      var name = s.split(/\s+[·×=]\s*|\s*\(/)[0].replace(/\s*[×x]\s*\d+.*$/i, "").trim();
      if (name.indexOf(" ") === -1 && /-/.test(name)) name = name.replace(/-+/g, " ");
      name = name.replace(/\s+/g, " ").trim() || "(নাম নেই)";
      return { name: name, key: name.toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, " ").trim(), qty: qty };
    }).filter(function (it) { return it.key; });
  }
  function parseItem(line) { return parseItems(line)[0] || { name: "(নাম নেই)", key: "", qty: 1 }; }

  /* ---- district guess from address (report only; the sheet is never changed) ---- */
  var DISTRICT_ALIAS = { Chittagong: ["chattogram", "ctg"], Barisal: ["barishal"], Bogura: ["bogra"], Jessore: ["jashore"], Comilla: ["cumilla"], "Cox's Bazar": ["coxs bazar", "cox bazar"] };
  var DHAKA_AREAS = ["mirpur", "uttara", "khilkhet", "dhanmondi", "mohammadpur", "badda", "gulshan", "banani", "motijheel", "jatrabari", "rampura", "malibagh", "mohakhali", "tejgaon", "keraniganj", "savar", "ashulia", "demra", "khilgaon", "basundhara", "bashundhara",
    "মিরপুর", "উত্তরা", "খিলক্ষেত", "ধানমন্ডি", "মোহাম্মদপুর", "বাড্ডা", "গুলশান", "বনানী", "মতিঝিল", "যাত্রাবাড়ী", "রামপুরা", "মালিবাগ", "মহাখালী", "তেজগাঁও", "কেরানীগঞ্জ", "সাভার", "আশুলিয়া", "ডেমরা", "খিলগাঁও", "বসুন্ধরা"];
  function normBn(s) {
    return String(s || "").toLowerCase()
      .replace(/ন্জ/g, "ঞ্জ").replace(/ংগ/g, "ঙ্গ").replace(/ড়/g, "ড়").replace(/ঢ়/g, "ঢ়").replace(/য়/g, "য়")
      .replace(/[^a-z\u0980-\u09ff]+/g, " ").replace(/\s+/g, " ").trim();
  }
  /** districts: [{bn,en}] (CHECKOUT_DISTRICTS). Returns the Bengali name only when exactly one district matches. */
  function guessDistrict(address, districts) {
    var a = " " + normBn(address) + " ";
    if (a.trim() === "" || !districts || !districts.length) return "";
    var hits = districts.filter(function (d) {
      var names = [d.bn, d.en].concat(DISTRICT_ALIAS[d.en] || []);
      return names.some(function (n) { var k = normBn(n); return k && a.indexOf(" " + k + " ") !== -1; });
    });
    if (hits.length === 1) return hits[0].bn;
    if (!hits.length && DHAKA_AREAS.some(function (k) { return a.indexOf(" " + normBn(k)) !== -1; })) {
      var dhaka = districts.filter(function (d) { return d.en === "Dhaka"; })[0];
      return dhaka ? dhaka.bn : "";
    }
    return "";
  }

  function emptyRow() { return { orders: 0, delivered: 0, failed: 0, active: 0, value: 0 }; }
  function tally(row, kind, value) {
    row.orders++;
    if (kind === "delivered") { row.delivered++; row.value += value; }
    else if (kind === "returned" || kind === "cancelled" || kind === "fake") row.failed++;
    else row.active++;
  }
  function failRate(r) { var done = r.delivered + r.failed; return done ? Math.round((r.failed / done) * 100) : null; }

  function report(orders, districts) {
    var byDistrict = {}, byProduct = {}, reasons = {}, totals = emptyRow(), guessed = 0;
    (orders || []).forEach(function (o) {
      var kind = outcome(o), value = num(o.total);
      var d = text(o.district);
      if (!d && districts) { d = guessDistrict(o.address, districts); if (d) guessed++; }
      d = d || "জেলা লেখা নেই";
      tally(byDistrict[d] = byDistrict[d] || emptyRow(), kind, value);
      tally(totals, kind, value);
      itemsOf(o).forEach(function (line) { parseItems(line).forEach(function (it) {
        var p = byProduct[it.key] = byProduct[it.key] || { label: it.name, units: 0, deliveredUnits: 0, failedUnits: 0, orders: 0 };
        p.orders++; p.units += it.qty;
        if (kind === "delivered") p.deliveredUnits += it.qty;
        else if (kind === "returned" || kind === "cancelled" || kind === "fake") p.failedUnits += it.qty;
      }); });
      if (kind === "returned" || kind === "cancelled" || kind === "fake") {
        var r = reasonOf(o.adminNote) || "কারণ লেখা হয়নি";
        reasons[r] = (reasons[r] || 0) + 1;
      }
    });
    function rows(map, sortKey) {
      return Object.keys(map).map(function (k) { var r = map[k]; r.key = k; return r; })
        .sort(function (a, b) { return (b[sortKey] - a[sortKey]) || a.key.localeCompare(b.key); });
    }
    return { totals: totals, guessedDistricts: guessed, districts: rows(byDistrict, "orders"), products: rows(byProduct, "units"),
      reasons: Object.keys(reasons).map(function (k) { return { reason: k, count: reasons[k] }; }).sort(function (a, b) { return b.count - a.count; }) };
  }

  /** Which selected orders can be sent to the courier, and why the rest are skipped. */
  function courierPlan(orders) {
    var send = [], skip = [];
    (orders || []).forEach(function (o) {
      var kind = outcome(o);
      if (!text(o.orderId)) skip.push({ o: o, why: "Order ID নেই" });
      else if (o.isTestOrder) skip.push({ o: o, why: "TEST ORDER — কুরিয়ারে পাঠানো যাবে না" });
      else if (text(o.tracking) || text(o.consignmentId)) skip.push({ o: o, why: "আগেই কুরিয়ারে গেছে" });
      else if (kind !== "active") skip.push({ o: o, why: "স্ট্যাটাস " + (text(o.status) || kind) });
      else if (o.blocked) skip.push({ o: o, why: "নম্বর Blocked" });
      else send.push(o);
    });
    return { send: send, skip: skip };
  }

  var api = { orderMessageText: orderMessageText, typeLabel: typeLabel, typeBadge: typeBadge, REASONS: REASONS, waPhone: waPhone, confirmMessage: confirmMessage, waUrl: waUrl, needsReason: needsReason,
    reasonOf: reasonOf, withReason: withReason, outcome: outcome, parseItem: parseItem, parseItems: parseItems, report: report,
    courierPlan: courierPlan, failRate: failRate, guessDistrict: guessDistrict,
    advanceMessage: advanceMessage, reviewMessage: reviewMessage, advanceReason: advanceReason, canAskAdvance: canAskAdvance,
    advanceUrl: advanceUrl, reviewUrl: reviewUrl, cancelsUnsent: cancelsUnsent };
  root.MaOrderTools = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  if (typeof document === "undefined") return;

  /* ---------------- DOM ---------------- */
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function toast(msg, bad) { if (root.MaPanel && root.MaPanel.toast) root.MaPanel.toast(msg, bad); else if (bad) alert(msg); }

  var CSS =
    ".ot-type{display:inline-block!important;margin:5px 0 2px;padding:2px 9px;border-radius:6px;background:#fff1dc;color:#8a4b00;border:1px solid #f0c98a;font-size:12.5px;font-weight:700;line-height:1.5}.ot-type.is-full{background:#e3f6ea;color:#0c6a3a;border-color:#a5dcbc}" +
    ".ot-wa{display:inline-flex;align-items:center;gap:4px;font-size:.78rem;color:#128c4b;text-decoration:none;font-weight:600}.ot-wa:hover{text-decoration:underline}" +
    ".ot-bulk{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0;padding:8px 10px;border-radius:10px;background:rgba(99,91,255,.07)}" +
    ".ot-bulk[hidden]{display:none}.ot-bulk b{margin-right:4px}.ot-sel{width:18px;height:18px;cursor:pointer}" +
    ".ot-report{margin:12px 0}.ot-report summary{cursor:pointer;font-weight:700;padding:6px 0}" +
    ".ot-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-top:8px}.ot-grid>.ot-wide{grid-column:1/-1}.ot-tbl td:first-child{min-width:140px}" +
    ".ot-grid h3{font-size:.95rem;margin:0 0 6px}.ot-tbl{width:100%;border-collapse:collapse;font-size:.85rem}" +
    ".ot-tbl th,.ot-tbl td{padding:5px 6px;border-bottom:1px solid rgba(127,127,127,.18);text-align:right}.ot-tbl th:first-child,.ot-tbl td:first-child{text-align:left}" +
    ".ot-bad{color:#c62828;font-weight:700}.ot-note{font-size:.8rem;opacity:.75;margin:4px 0 0}" +
    ".ot-reasons{display:flex;flex-direction:column;gap:6px}.ot-reasons button{text-align:left}" +
    ".ot-suggest{box-shadow:0 0 0 3px rgba(201,162,74,.35)}";
  function addStyle() { if ($("otStyle")) return; var st = document.createElement("style"); st.id = "otStyle"; st.textContent = CSS; document.head.appendChild(st); }

  /* --- single order page --- */
  function initOrderPage() {
    var head = document.querySelector(".pn-head"), statusSel = $("fStatus"), noteEl = $("fAdminNote");
    if (!head || !statusSel || !noteEl) return;
    addStyle();
    var current = null, lastStatus = "";
    var wa = document.createElement("a");
    wa.className = "pn-btn pn-btn-sm"; wa.id = "otWaConfirm"; wa.target = "_blank"; wa.rel = "noopener";
    wa.textContent = "💬 WhatsApp-এ কনফার্ম"; wa.style.display = "none";
    var pr = document.createElement("button");
    pr.type = "button"; pr.className = "pn-btn pn-btn-sm"; pr.id = "otPrint"; pr.textContent = "🖨 ইনভয়েস"; pr.style.display = "none";
    var dl = document.createElement("button");
    dl.type = "button"; dl.className = "pn-btn pn-btn-sm"; dl.id = "otPdf"; dl.textContent = "⬇ PDF ইনভয়েস"; dl.style.display = "none";
    function waBtn(id, label) {
      var a = document.createElement("a");
      a.className = "pn-btn pn-btn-sm"; a.id = id; a.target = "_blank"; a.rel = "noopener"; a.textContent = label; a.style.display = "none";
      return a;
    }
    var adv = waBtn("otWaAdvance", "💳 অগ্রিম ডেলিভারি চার্জ চান");
    var rev = waBtn("otWaReview", "⭐ রিভিউ চান");
    var mapBtn = $("btnMap"), row = mapBtn && mapBtn.parentNode;
    if (row) { row.insertBefore(wa, mapBtn.nextSibling); row.insertBefore(adv, wa.nextSibling); row.insertBefore(rev, adv.nextSibling); row.insertBefore(pr, rev.nextSibling); row.insertBefore(dl, pr.nextSibling); }
    else { head.appendChild(wa); head.appendChild(adv); head.appendChild(rev); head.appendChild(pr); head.appendChild(dl); }
    wa.addEventListener("click", function () { var o = liveOrder(); if (o) wa.href = waUrl(o) || wa.href; });
    // One click, photo included, from the API number (admin-order-photo.js); needs the admin API.
    var auto = null, resetAuto = null, autoFor = "";
    if (root.MaOrderPhoto && root.MaOrderPhoto.attachAuto && root.MaAdmin) {
      auto = document.createElement("button");
      auto.type = "button"; auto.className = "pn-btn pn-btn-sm"; auto.id = "otWaAuto"; auto.textContent = "⚡ ছবিসহ অটো পাঠান"; auto.style.display = "none";
      wa.parentNode.insertBefore(auto, wa);
      resetAuto = root.MaOrderPhoto.attachAuto(auto, liveOrder, function () { return current; });
    }
    var share = null, sendInvoice = null, resetInvoice = null;
    if (root.MaOrderPhoto && root.MaOrderPhoto.attachInvoice && root.MaInvoice && root.MaInvoice.share) {
      var invoiceBtn = function (id, label) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "pn-btn pn-btn-sm"; b.id = id; b.textContent = label; b.style.display = "none";
        dl.parentNode.insertBefore(b, dl.nextSibling);
        return b;
      };
      if (root.MaAdmin) sendInvoice = invoiceBtn("otInvoiceAuto", "⚡ ইনভয়েস অটো পাঠান");
      share = invoiceBtn("otInvoiceShare", "📤 ইনভয়েস শেয়ার");
      resetInvoice = root.MaOrderPhoto.attachInvoice(share, sendInvoice, liveOrder, function () { return current; });
    }
    var setPhotoOrder = root.MaOrderPhoto && root.MaOrderPhoto.attach ? root.MaOrderPhoto.attach(wa) : null;
    function paintExtra(o) {
      var aUrl = o ? advanceUrl(o) : "", why = aUrl ? advanceReason(o, root.MaOrderHistory) : "";
      adv.style.display = aUrl ? "" : "none";
      if (aUrl) adv.href = aUrl;
      adv.classList.toggle("pn-btn-primary", !!why);
      adv.classList.toggle("ot-suggest", !!why);
      adv.title = why ? "পরামর্শ: " + why + " — পাঠানোর আগে ডেলিভারি চার্জ অগ্রিম নিন" : "কাস্টমারকে bKash-এ ডেলিভারি চার্জ অগ্রিম পাঠাতে বলুন";
      var rUrl = o ? reviewUrl(o) : "";
      rev.style.display = rUrl ? "" : "none";
      if (rUrl) rev.href = rUrl;
    }
    document.addEventListener("ma-order-history", function () { paintExtra(liveOrder()); });
    function liveOrder() {
      if (!current) return null;
      var o = {}; Object.keys(current).forEach(function (k) { o[k] = current[k]; });
      o.name = $("fName") ? $("fName").value : o.name;
      o.address = $("fAddress") ? $("fAddress").value : o.address;
      if ($("fCharge") && $("fCharge").value !== "") o.charge = $("fCharge").value;
      if ($("fAdvance") && $("fAdvance").value !== "") o.advance = $("fAdvance").value;
      return o;
    }
    function onRendered(e) {
      current = e.detail || null; lastStatus = current ? text(current.status) : "";
      var url = current ? waUrl(current) : "";
      wa.style.display = url ? "" : "none";
      if (url) wa.href = url;
      if (auto) {
        auto.style.display = url ? "" : "none";
      }
      if (share) share.style.display = current ? "" : "none";
      if (sendInvoice) sendInvoice.style.display = url ? "" : "none";
      if (current && current.orderId !== autoFor) {
        autoFor = current.orderId;
        if (resetAuto) resetAuto();
        if (resetInvoice) resetInvoice();
      }
      if (setPhotoOrder) setPhotoOrder(url ? current : null);
      pr.style.display = dl.style.display = current && root.MaInvoice ? "" : "none";
      paintExtra(current);
    }
    document.addEventListener("ma-order-rendered", onRendered);
    // The page may paint an order (cached copy or a fast reply) before this runs at DOMContentLoaded.
    if (root.MaOrderCurrent) onRendered({ detail: root.MaOrderCurrent });
    adv.addEventListener("click", function () { var o = liveOrder(); if (o) adv.href = advanceUrl(o) || adv.href; });
    rev.addEventListener("click", function () { var o = liveOrder(); if (o) rev.href = reviewUrl(o) || rev.href; });
    pr.addEventListener("click", function () { var o = liveOrder(); if (o && root.MaInvoice) root.MaInvoice.print(o); });
    dl.addEventListener("click", function () { var o = liveOrder(); if (o && root.MaInvoice) { dl.disabled = true; root.MaInvoice.download(o).then(function () { dl.disabled = false; }); } });
    statusSel.addEventListener("change", function () {
      var next = statusSel.value;
      if (!needsReason(next) || needsReason(lastStatus) && reasonOf(noteEl.value)) { lastStatus = next; return; }
      lastStatus = next;
      askReason(function (reason) { if (reason) noteEl.value = withReason(noteEl.value, reason); });
    });
  }

  function askReason(done) {
    if (!(root.MaPanel && root.MaPanel.openModal)) { done(prompt("কারণ লিখুন (ঐচ্ছিক)", "") || ""); return; }
    root.MaPanel.openModal("কেন বাতিল / ফেরত হলো?",
      '<p class="ot-note">কারণটি Admin Note-এ যোগ হবে, পরে রিপোর্টে কোন কারণ বেশি তা দেখা যাবে। "✓ Update Order" চাপলে সেভ হবে।</p>' +
      '<div class="ot-reasons">' + REASONS.map(function (r) { return '<button type="button" class="pn-btn" data-reason="' + esc(r) + '">' + esc(r) + "</button>"; }).join("") + "</div>");
    var body = $("pnModalBody"), bg = $("pnModal");
    body.addEventListener("click", function pick(ev) {
      var b = ev.target.closest("[data-reason]");
      if (!b) return;
      body.removeEventListener("click", pick);
      var r = b.getAttribute("data-reason");
      if (r === "অন্য কারণ") r = (prompt("কারণ লিখুন", "") || "").trim().slice(0, 80);
      if (bg) bg.classList.remove("open");
      done(r);
    });
  }

  /* --- order list page --- */
  var selected = {};
  function ordersNow() { return (root.MaOrdersState && root.MaOrdersState.all) || []; }
  function filteredOrders() { return (root.MaOrdersState && root.MaOrdersState.filtered) || ordersNow(); }
  function selectedOrders() { return ordersNow().filter(function (o) { return o.orderId && selected[o.orderId]; }); }

  function csvCell(value) {
    var s = String(value == null ? "" : value).replace(/\r?\n/g, " ");
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCsv(list) {
    list = list || [];
    if (!list.length) { toast("Export করার মতো কোনো filtered order নেই", true); return; }
    var headers = ["Order ID", "Date", "Customer", "Phone", "Address", "Items", "Qty", "Total", "Advance", "Due", "Payment", "Order status", "Courier", "Courier status", "Tracking", "Assigned staff", "Source"];
    var rows = list.map(function (o) {
      return [o.orderId, o.time, o.name, o.phone, o.address, itemsOf(o).join(" | "), o.qty, o.total, o.advance, o.due, o.payment, o.status, o.courier, o.courierStatus || "Not sent", o.tracking || o.consignmentId, o.assignedTo, o.source].map(csvCell).join(",");
    });
    var csv = "\ufeff" + headers.map(csvCell).join(",") + "\r\n" + rows.join("\r\n") + "\r\n";
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "muslim-abaya-orders-filtered-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast(list.length + "টি filtered order CSV export হয়েছে");
  }

  /* --- customers CSV: one row per phone, built from all loaded orders --- */
  function safeCell(v) {
    var s = String(v == null ? "" : v);
    return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; // stop spreadsheet formula injection
  }
  function exportCustomersCsv(list) {
    list = list || [];
    var map = {};
    list.forEach(function (o) {
      var d = String(o.phone || "").replace(/[\u09E6-\u09EF]/g, function (c) { return "\u09E6\u09E7\u09E8\u09E9\u09EA\u09EB\u09EC\u09ED\u09EE\u09EF".indexOf(c); }).replace(/\D/g, "");
      if (d.length < 10) return;
      var key = d.slice(-10);
      var c = map[key] || (map[key] = { phone: "0" + key, name: "", address: "", orders: 0, delivered: 0, failed: 0, spent: 0, first: "", last: "" });
      var st = String(o.status || "");
      var isDel = /deliver/i.test(st), isBad = /cancel|return|fake|\u09AC\u09BE\u09A4\u09BF\u09B2|\u09AB\u09C7\u09B0\u09A4/i.test(st);
      c.orders++;
      if (isDel) { c.delivered++; c.spent += Number(o.total) || 0; }
      if (isBad) c.failed++;
      var t = String(o.time || "");
      if (!c.first || t < c.first) c.first = t;
      if (!c.last || t >= c.last) { c.last = t; c.name = o.name || c.name; c.address = o.address || c.address; }
    });
    var rows = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.spent - a.spent; });
    if (!rows.length) { toast("Export করার মতো কাস্টমার নেই", true); return; }
    var headers = ["Customer", "Phone", "Last address", "Total orders", "Delivered", "Cancelled/Returned", "Delivered value", "First order", "Last order"];
    var lines = rows.map(function (c) {
      return [safeCell(c.name), c.phone, safeCell(c.address), c.orders, c.delivered, c.failed, c.spent, c.first, c.last].map(csvCell).join(",");
    });
    var csv = "\ufeff" + headers.map(csvCell).join(",") + "\r\n" + lines.join("\r\n") + "\r\n";
    var url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), a = document.createElement("a");
    a.href = url; a.download = "muslim-abaya-customers-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast(rows.length + " জন কাস্টমার CSV export হয়েছে");
  }

  function refreshBulkTracking(btn) {
    var list = selectedOrders(), eligible = list.filter(function (o) { return text(o.tracking) || text(o.consignmentId); });
    var skipped = list.length - eligible.length;
    if (!eligible.length) { toast("Tracking/consignment ID থাকা কোনো selected order নেই", true); return; }
    if (!confirm(eligible.length + "টি order-এর courier status Steadfast থেকে refresh করবেন?" + (skipped ? "\n" + skipped + "টি order skip হবে — tracking নেই।" : ""))) return;
    btn.disabled = true;
    var ok = 0, failed = [];
    eligible.reduce(function (p, o, i) {
      return p.then(function () {
        btn.textContent = "Sync হচ্ছে " + (i + 1) + "/" + eligible.length + "…";
        return root.MaAdmin.call("AdminCourierTracking", { OrderId: o.orderId, Refresh: "1" }, { maxAgeMs: 0 }).then(function (r) {
          if (!r || r.ok === false) throw new Error((r && r.message) || "status sync ব্যর্থ");
          ok++;
        }).catch(function (err) { failed.push(o.orderId + ": " + (err && err.message || "ব্যর্থ")); });
      });
    }, Promise.resolve()).then(function () {
      btn.disabled = false; btn.textContent = "↻ Courier status sync";
      toast(ok + "টি courier status sync হয়েছে" + (failed.length ? " · ব্যর্থ: " + failed.join("; ") : ""), failed.length > 0);
      var r = $("ordRefresh"); if (r) r.click();
    });
  }

  /** One order: the customer's name. Several: the first name and how many more. */
  function slipsName(list) {
    var first = root.MaInvoice.fileName(list[0]);
    return list.length === 1 ? first : first + " + আরও " + (list.length - 1) + "টি ইনভয়েস";
  }
  function slipsHtml(list) {
    var first = root.MaInvoice.html(list[0]);
    var style = (/<style>([\s\S]*?)<\/style>/.exec(first) || [])[1] || "";
    var pages = list.map(function (o) { return (/<body>([\s\S]*?)<\/body>/.exec(root.MaInvoice.html(o)) || [])[1] || ""; });
    return "<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + slipsName(list).replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</title><style>" + style +
      ".inv{break-after:page;page-break-after:always}.inv:last-child{break-after:auto;page-break-after:auto}</style></head><body>" + pages.join("") + "</body></html>";
  }
  function printSlips(list) {
    if (!list.length || !root.MaInvoice) return;
    var f = document.createElement("iframe");
    f.setAttribute("aria-hidden", "true");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(f);
    var d = f.contentWindow.document; d.open(); d.write(slipsHtml(list)); d.close();
    var done = false;
    function go() { if (done) return; done = true; root.MaInvoice.printFrame(f, slipsName(list)); setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 60000); }
    f.onload = go; setTimeout(go, 500);
  }

  function sendBulk(btn) {
    var plan = courierPlan(selectedOrders());
    if (!plan.send.length) { toast("পাঠানোর মতো অর্ডার নেই" + (plan.skip.length ? " — " + plan.skip.map(function (s) { return (s.o.orderId || "?") + ": " + s.why; }).join(", ") : ""), true); return; }
    var due = plan.send.reduce(function (sum, o) { return sum + (o.due != null ? num(o.due) : Math.max(0, num(o.total) - num(o.advance))); }, 0);
    var msg = plan.send.length + "টি অর্ডার Steadfast-এ পাঠাবেন? মোট COD: " + money(due) + "\n\n" + plan.send.map(function (o) { return o.orderId + " · " + o.name; }).join("\n") +
      (plan.skip.length ? "\n\nবাদ যাবে: " + plan.skip.map(function (s) { return (s.o.orderId || "?") + " (" + s.why + ")"; }).join(", ") : "");
    if (!confirm(msg)) return;
    btn.disabled = true;
    var ok = 0, failed = [];
    plan.send.reduce(function (p, o, i) {
      return p.then(function () {
        btn.textContent = "পাঠানো হচ্ছে " + (i + 1) + "/" + plan.send.length + "…";
        return root.MaAdmin.call("AdminSendCourier", { OrderId: o.orderId }).then(function () { ok++; delete selected[o.orderId]; }, function (err) { failed.push(o.orderId + ": " + (err && err.message || "ব্যর্থ")); });
      });
    }, Promise.resolve()).then(function () {
      btn.disabled = false; btn.textContent = "🚚 Steadfast-এ পাঠান";
      toast(ok + "টি পাঠানো হয়েছে" + (failed.length ? " · ব্যর্থ: " + failed.join("; ") : ""), failed.length > 0);
      var r = $("ordRefresh"); if (r) r.click();
    });
  }

  function paintBulk() {
    var bar = $("otBulk"); if (!bar) return;
    var n = selectedOrders().length;
    // The Orders page has its own always-visible bar; this one then only holds the actions it runs.
    bar.hidden = n === 0 || !!$("ordBulkBar");
    paintBulkBar(n);
    $("otBulkCount").textContent = n + "টি নির্বাচিত";
  }

  // ── Bulk: Status / Source / Assign employee / Assign courier (free — শুধু শিটে লেখে, কোনো API খরচ নেই) ──
  var ORDER_STATUS_LIST = ["Pending", "No Response", "Confirmed", "Processing", "Shipped", "Delivered", "Cancelled", "Fake"];
  var COURIER_NAME_LIST = ["Steadfast", "Pathao", "RedX", "Paperfly", "Manual"];

  /** Shows a button-grid picker in the shared modal; "__other__" prompts for free text before done() runs. */
  function pickFromModal(title, note, options, done) {
    if (!(root.MaPanel && root.MaPanel.openModal)) {
      var v = prompt(title + (note ? "\n" + note : ""), "");
      if (v != null) done(v.trim());
      return;
    }
    root.MaPanel.openModal(title,
      (note ? '<p class="ot-note">' + esc(note) + "</p>" : "") +
      '<div class="ot-reasons">' + options.map(function (o) {
        return '<button type="button" class="pn-btn" data-pick="' + esc(o.value) + '">' + esc(o.label) + "</button>";
      }).join("") + "</div>");
    var body = $("pnModalBody"), bg = $("pnModal");
    body.addEventListener("click", function pick(ev) {
      var b = ev.target.closest("[data-pick]"); if (!b) return;
      body.removeEventListener("click", pick);
      var v = b.getAttribute("data-pick");
      if (v === "__other__") v = (prompt("মান লিখুন", "") || "").trim();
      if (bg) bg.classList.remove("open");
      if (v != null) done(v);
    });
  }

  function askBulkStatus(done) {
    pickFromModal("বাল্ক: Status আপডেট",
      selectedOrders().length + "টি নির্বাচিত অর্ডারের Status একসাথে বদলাবে।",
      ORDER_STATUS_LIST.map(function (s) { return { value: s, label: s === "Fake" ? "Fraud" : s }; }), done);
  }

  function askBulkCourierTag(done) {
    var opts = COURIER_NAME_LIST.map(function (c) { return { value: c, label: c }; });
    opts.push({ value: "", label: "— ফাঁকা করুন —" });
    pickFromModal("বাল্ক: কুরিয়ার সেট করুন",
      selectedOrders().length + "টি অর্ডারের Courier ফিল্ডে নাম বসাবে (রেকর্ড রাখার জন্য — এটি Steadfast-এ পাঠায় না; সেজন্য 🚚 Steadfast-এ পাঠান বাটন ব্যবহার করুন)।",
      opts, done);
  }

  function askBulkSource(done) {
    var defaults = ["Website", "Phone", "Facebook", "Messenger", "Instagram", "Manual"];
    var seen = ordersNow().map(function (o) { return text(o.source); }).filter(Boolean);
    var names = []; defaults.concat(seen).forEach(function (n) { if (names.indexOf(n) === -1) names.push(n); });
    var opts = names.map(function (n) { return { value: n, label: n }; });
    opts.push({ value: "__other__", label: "✏️ অন্য একটি লিখুন" });
    pickFromModal("বাল্ক: Source (বিক্রয়-চ্যানেল) আপডেট",
      selectedOrders().length + "টি অর্ডারের Source একসাথে বদলাবে।", opts, done);
  }

  function askBulkAssign(done) {
    var renderStaffPicker = function (staff) {
      var opts = staff.map(function (n) { return { value: n, label: n }; });
      opts.push({ value: "", label: "— Unassign —" });
      opts.push({ value: "__other__", label: "✏️ অন্য নাম লিখুন" });
      pickFromModal("বাল্ক: কর্মী অ্যাসাইন করুন",
        selectedOrders().length + "টি অর্ডার এই কর্মীকে অ্যাসাইন করবে।", opts, done);
    };
    root.MaAdmin.call("AdminOrderStaff", {}).then(function (r) { renderStaffPicker((r && r.staff) || []); },
      function () { renderStaffPicker([]); });
  }

  /** The SMS page sends it: people and order details travel in this tab's session storage. */
  function askBulkSms() {
    var people = selectedOrders().map(function (o) { return { phone: o.phone, name: o.name, orderId: o.orderId, total: o.total }; });
    try { sessionStorage.setItem("ma_sms_people", JSON.stringify(people)); } catch (e) { toast("এই ব্রাউজারে SMS পেজ খোলা যাচ্ছে না।", true); return; }
    location.href = "admin-sms-settings.html#send";
  }

  function applyBulkField(field, value, btn, idleLabel) {
    var list = selectedOrders();
    if (!list.length) { toast("আগে অন্তত একটি অর্ডার বাছুন।", true); return; }
    btn.disabled = true;
    var ok = 0, failed = [];
    list.reduce(function (p, o, i) {
      return p.then(function () {
        btn.textContent = "আপডেট হচ্ছে " + (i + 1) + "/" + list.length + "…";
        var fields = { OrderId: o.orderId }; fields[field] = value;
        if (field === "Status" && cancelsUnsent(o, value)) fields.OnlyIfNotSent = "1";
        return root.MaAdmin.call("AdminOrderUpdate", fields).then(function () { ok++; }, function (err) {
          failed.push((o.orderId || "?") + ": " + (err && err.message || "ব্যর্থ"));
        });
      });
    }, Promise.resolve()).then(function () {
      btn.disabled = false; btn.textContent = idleLabel;
      toast(ok + "টি অর্ডার আপডেট হয়েছে" + (failed.length ? " · ব্যর্থ: " + failed.join("; ") : ""), failed.length > 0);
      var r = $("ordRefresh"); if (r) r.click();
    });
  }

  // ── The Orders page's bar: choose one or more changes, press Apply once ──
  var BAR_FIELDS = [["ordBulkStatus", "Status"], ["ordBulkSource", "Source"], ["ordBulkAssign", "AssignedTo"], ["ordBulkCourier", "Courier"]];
  var barBusy = false;
  function fillSelect(id, options) {
    var sel = $(id); if (!sel) return;
    sel.innerHTML = '<option value="">' + esc(sel.options[0].textContent) + "</option>" + options.map(function (o) {
      return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + "</option>";
    }).join("");
  }
  function paintBulkBar(n) {
    if (!$("ordBulkBar")) return;
    $("ordSelected").textContent = "Selected (" + n + ")";
    ["ordBulkSms", "ordBulkPrint", "ordBulkApply"].forEach(function (id) { $(id).disabled = !n || barBusy; });
    $("ordBulkClear").hidden = !n;
  }
  /** What Apply will do: the fields to save on every order, and a courier action to run afterwards. */
  function barPlan(values) {
    var fields = {}, then = "";
    BAR_FIELDS.forEach(function (f) {
      var v = text(values[f[0]]); if (!v) return;
      if (f[1] === "Courier" && v.indexOf("set:") !== 0) { then = v; return; }
      fields[f[1]] = v === "set:" || v === "none" ? "" : v.replace(/^set:/, "");
    });
    return { fields: fields, then: then };
  }
  function applyBar() {
    var list = selectedOrders(), values = {};
    BAR_FIELDS.forEach(function (f) { values[f[0]] = $(f[0]).value; });
    var plan = barPlan(values), names = Object.keys(plan.fields), btn = $("ordBulkApply");
    if (!list.length || barBusy) return;
    if (!names.length && !plan.then) { toast("Choose a change first.", true); return; }
    if (/^(Cancelled|Fake)$/.test(plan.fields.Status || "") && !confirm("Mark " + list.length + " order(s) as " + plan.fields.Status + "?")) return;
    var runThen = function () { var b = $({ send: "otSendSel", sync: "otSyncSel" }[plan.then]); if (b) b.click(); };
    var reset = function () { BAR_FIELDS.forEach(function (f) { $(f[0]).value = ""; }); };
    if (!names.length) { reset(); runThen(); return; }
    barBusy = true; btn.disabled = true;
    var ok = 0, failed = [];
    list.reduce(function (p, o, i) {
      return p.then(function () {
        btn.textContent = "Saving " + (i + 1) + "/" + list.length + "…";
        var fields = Object.assign({ OrderId: o.orderId }, plan.fields);
        if ("Status" in plan.fields && cancelsUnsent(o, plan.fields.Status)) fields.OnlyIfNotSent = "1";
        return root.MaAdmin.call("AdminOrderUpdate", fields).then(function () { ok++; }, function (err) {
          failed.push(o.orderId + ": " + (err && err.message || "failed"));
        });
      });
    }, Promise.resolve()).then(function () {
      barBusy = false; btn.textContent = "Apply";
      toast(ok + " order(s) updated" + (failed.length ? " · failed: " + failed.join("; ") : ""), failed.length > 0);
      if (!failed.length) reset();
      paintBulk();
      if (plan.then && !failed.length) runThen();
      else { var r = $("ordRefresh"); if (r) r.click(); }
    });
  }
  function initBulkBar() {
    if (!$("ordBulkBar")) return;
    fillSelect("ordBulkStatus", ORDER_STATUS_LIST.map(function (s) { return [s, s]; }));
    fillSelect("ordBulkSource", ["Website", "Phone", "Facebook", "Messenger", "Instagram", "WhatsApp", "Manual"].map(function (s) { return [s, s]; }));
    fillSelect("ordBulkCourier", [["send", "Send to Steadfast"], ["sync", "Sync courier status"]].concat(
      COURIER_NAME_LIST.map(function (c) { return ["set:" + c, "Set courier: " + c]; }), [["set:", "Clear courier name"]]));
    // Staff names are read once, when the list is first needed.
    var staffAsked = false;
    var askStaff = function () {
      if (staffAsked) return; staffAsked = true;
      root.MaAdmin.call("AdminOrderStaff", {}).then(function (r) {
        var seen = {}, names = ((r && r.staff) || []).concat(ordersNow().map(function (o) { return o.assignedTo; }))
          .map(text).filter(function (n) { if (!n || seen[n]) return false; seen[n] = true; return true; });
        var keep = $("ordBulkAssign").value;
        fillSelect("ordBulkAssign", names.map(function (n) { return [n, n]; }).concat([["none", "Unassign"]]));
        $("ordBulkAssign").value = keep;
      }, function () { staffAsked = false; });
    };
    fillSelect("ordBulkAssign", [["none", "Unassign"]]);
    $("otSelAll").addEventListener("change", askStaff);
    $("ordBody").addEventListener("change", askStaff);
    $("ordBulkAssign").addEventListener("focus", askStaff);
    $("ordBulkApply").addEventListener("click", applyBar);
    $("ordBulkPrint").addEventListener("click", function () { $("otPrintSel").click(); });
    $("ordBulkSms").addEventListener("click", function () { $("otSmsSel").click(); });
    $("ordBulkClear").addEventListener("click", function () { $("otClearSel").click(); });
  }

  function decorateRows() {
    var body = $("ordBody"); if (!body) return;
    var map = {}; ordersNow().forEach(function (o) { if (o.orderId) map[o.orderId] = o; });
    Array.prototype.forEach.call(body.querySelectorAll("tr[data-oid]"), function (tr) {
      var o = map[tr.getAttribute("data-oid")], cb = tr.querySelector(".ot-sel");
      if (cb) cb.checked = !!selected[tr.getAttribute("data-oid")];
      var slot = tr.querySelector(".ot-wa-slot");
      if (o && slot && !slot.firstChild) { var u = waUrl(o); if (u) slot.innerHTML = '<a class="ot-wa" target="_blank" rel="noopener" href="' + esc(u) + '" title="অর্ডার কনফার্ম করতে WhatsApp খুলুন">💬 কনফার্ম</a>'; }
    });
    paintBulk();
  }

  function table(head, rows) {
    return '<table class="ot-tbl"><thead><tr>' + head.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      (rows.length ? rows.join("") : '<tr><td colspan="' + head.length + '">তথ্য নেই</td></tr>') + "</tbody></table>";
  }
  function rateCell(r) { return r == null ? "—" : '<span class="' + (r >= 30 ? "ot-bad" : "") + '">' + r + "%</span>"; }

  var districtList = null, districtLoading = false;
  function loadDistricts() {
    if (districtList || districtLoading) return;
    districtLoading = true;
    fetch("/checkout-location-labels.js").then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      var m = /CHECKOUT_DISTRICTS\s*=\s*(\[[\s\S]*?\]);/.exec(t || "");
      districtList = m ? JSON.parse(m[1]) : [];
    }).catch(function () { districtList = []; }).then(function () { districtLoading = false; paintReport(); });
  }
  function paintReport() {
    var box = $("otReportBody"); if (!box || !$("otReport").open) return;
    loadDistricts();
    var list = ordersNow(), rep = report(list, districtList && districtList.length ? districtList : null), total = root.MaOrdersState && root.MaOrdersState.total;
    box.innerHTML =
      '<p class="ot-note">লোড হওয়া ' + list.length + (total && total > list.length ? " / " + total : "") + 'টি অর্ডারের হিসাব। "ব্যর্থ" মানে বাতিল, Fake বা রিটার্ন। ব্যর্থতার হার = ব্যর্থ ÷ (ডেলিভারড + ব্যর্থ); চলমান অর্ডার এতে ধরা হয়নি।' +
      (rep.guessedDistricts ? " জেলা লেখা না থাকা " + rep.guessedDistricts + "টি অর্ডারের জেলা ঠিকানা থেকে অনুমান করা হয়েছে (শিটে কিছু বদলানো হয়নি)।" : "") + '</p>' +
      '<div class="ot-grid"><div><h3>জেলা অনুযায়ী</h3>' +
      table(["জেলা", "অর্ডার", "ডেলিভারড", "ব্যর্থ", "ব্যর্থতার হার", "ডেলিভারড মূল্য"], rep.districts.map(function (r) {
        return "<tr><td>" + esc(r.key) + "</td><td>" + r.orders + "</td><td>" + r.delivered + "</td><td>" + r.failed + "</td><td>" + rateCell(failRate(r)) + "</td><td>" + money(r.value) + "</td></tr>";
      })) + "</div><div class=\"ot-wide\"><h3>পণ্য অনুযায়ী (পিস)</h3>" +
      table(["পণ্য", "অর্ডার হয়েছে", "ডেলিভারড", "ব্যর্থ", "ব্যর্থতার হার"], rep.products.map(function (p) {
        var done = p.deliveredUnits + p.failedUnits;
        return "<tr><td>" + esc(p.label || p.key) + "</td><td>" + p.units + "</td><td>" + p.deliveredUnits + "</td><td>" + p.failedUnits + "</td><td>" + rateCell(done ? Math.round(p.failedUnits / done * 100) : null) + "</td></tr>";
      })) + '<p class="ot-note">পুরোনো অর্ডারে পণ্যের নাম একেক রকম লেখা থাকায় একই পণ্য আলাদা লাইনে আসতে পারে।</p></div><div><h3>বাতিল / ফেরতের কারণ</h3>' +
      table(["কারণ", "অর্ডার"], rep.reasons.map(function (r) { return "<tr><td>" + esc(r.reason) + "</td><td>" + r.count + "</td></tr>"; })) +
      '<p class="ot-note">অর্ডার Cancelled, Fraud বা Returned করার সময় কারণ বেছে নিলে এখানে যোগ হবে।</p></div></div>';
  }

  function initListPage() {
    var body = $("ordBody"), tableWrap = document.querySelector(".pn-table-wrap");
    if (!body || !tableWrap) return;
    addStyle();
    var bar = document.createElement("div");
    bar.className = "ot-bulk"; bar.id = "otBulk"; bar.hidden = true;
    bar.innerHTML = '<b id="otBulkCount"></b>' +
      '<button type="button" class="pn-btn pn-btn-sm" id="otPrintSel">🖨 প্যাকিং স্লিপ প্রিন্ট</button>' +
      '<button type="button" class="pn-btn pn-btn-sm" id="otSyncSel">↻ Courier status sync</button>' +
      '<button type="button" class="pn-btn pn-btn-sm pn-btn-blue" id="otSendSel">🚚 Steadfast-এ পাঠান</button>' +
      '<button type="button" class="pn-btn pn-btn-sm" id="otStatusSel">📦 Status আপডেট</button>' +
      '<button type="button" class="pn-btn pn-btn-sm" id="otSourceSel">🔖 Source আপডেট</button>' +
      '<button type="button" class="pn-btn pn-btn-sm" id="otAssignSel">🙍 কর্মী অ্যাসাইন</button>' +
      '<button type="button" class="pn-btn pn-btn-sm" id="otCourierTagSel">🏷️ কুরিয়ার সেট করুন</button>' +
      '<button type="button" class="pn-btn pn-btn-sm" id="otSmsSel" title="বাছাই করা অর্ডারে SMS">✉️ SMS পাঠান</button>' +
      '<button type="button" class="pn-btn pn-btn-sm" id="otClearSel">বাছাই মুছুন</button>';
    tableWrap.parentNode.insertBefore(bar, tableWrap);
    var rep = document.createElement("details");
    rep.className = "pn-card ot-report"; rep.id = "otReport";
    rep.innerHTML = "<summary>📊 রিপোর্ট: জেলা, পণ্য ও বাতিলের কারণ</summary><div id=\"otReportBody\"></div>";
    var insights = $("ordInsights");
    (insights && insights.parentNode ? insights.parentNode : tableWrap.parentNode).insertBefore(rep, insights ? insights.nextSibling : bar);
    rep.addEventListener("toggle", paintReport);

    body.addEventListener("change", function (e) {
      var cb = e.target.closest(".ot-sel"); if (!cb) return;
      var id = cb.getAttribute("data-oid"); if (cb.checked) selected[id] = true; else delete selected[id];
      paintBulk();
    });
    var all = $("otSelAll");
    if (all) all.addEventListener("change", function () {
      Array.prototype.forEach.call(body.querySelectorAll(".ot-sel"), function (cb) {
        cb.checked = all.checked; var id = cb.getAttribute("data-oid");
        if (all.checked) selected[id] = true; else delete selected[id];
      });
      paintBulk();
    });
    $("otClearSel").addEventListener("click", function () { selected = {}; if (all) all.checked = false; decorateRows(); });
    $("otPrintSel").addEventListener("click", function () { printSlips(selectedOrders()); });
    $("otSyncSel").addEventListener("click", function () { refreshBulkTracking(this); });
    $("otSendSel").addEventListener("click", function () { sendBulk(this); });
    $("otStatusSel").addEventListener("click", function () {
      if (!selectedOrders().length) { toast("আগে অন্তত একটি অর্ডার বাছুন।", true); return; }
      var btn = this; askBulkStatus(function (v) { if (v) applyBulkField("Status", v, btn, "📦 Status আপডেট"); });
    });
    $("otSourceSel").addEventListener("click", function () {
      if (!selectedOrders().length) { toast("আগে অন্তত একটি অর্ডার বাছুন।", true); return; }
      var btn = this; askBulkSource(function (v) { if (v) applyBulkField("Source", v, btn, "🔖 Source আপডেট"); });
    });
    $("otAssignSel").addEventListener("click", function () {
      if (!selectedOrders().length) { toast("আগে অন্তত একটি অর্ডার বাছুন।", true); return; }
      var btn = this; askBulkAssign(function (v) { if (v != null) applyBulkField("AssignedTo", v, btn, "🙍 কর্মী অ্যাসাইন"); });
    });
    $("otCourierTagSel").addEventListener("click", function () {
      if (!selectedOrders().length) { toast("আগে অন্তত একটি অর্ডার বাছুন।", true); return; }
      var btn = this; askBulkCourierTag(function (v) { if (v != null) applyBulkField("Courier", v, btn, "🏷️ কুরিয়ার সেট করুন"); });
    });
    $("otSmsSel").addEventListener("click", function () {
      if (!selectedOrders().length) { toast("আগে অন্তত একটি অর্ডার বাছুন।", true); return; }
      askBulkSms();
    });
    var exportBtn = $("ordExportFiltered");
    if (exportBtn) exportBtn.addEventListener("click", function () { exportCsv(filteredOrders()); });
    var custBtn = $("ordExportCustomers");
    if (custBtn) custBtn.addEventListener("click", function () { exportCustomersCsv(ordersNow()); });
    document.addEventListener("ma-orders-rendered", function () { if (all) all.checked = false; decorateRows(); paintReport(); });
    initBulkBar();
    decorateRows();
  }

  function boot() { initOrderPage(); initListPage(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})(typeof window !== "undefined" ? window : globalThis);
