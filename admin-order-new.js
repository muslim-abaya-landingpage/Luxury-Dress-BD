/**
 * Muslim Abaya — "নতুন অর্ডার" page (admin-order-new.html), laid out like WooCommerce → Orders → Add new.
 * Saves in ONE step with AdminOrderCreate: items as cart lines (stock is reserved like a website order),
 * exact date/charge/discount/coupon/advance/status/source, Blocked list and risk note.
 * Pure helpers are exported for tests.
 */
(function (root) {
  "use strict";

  var STATUSES = ["Pending", "Confirmed", "Processing", "Shipped", "Delivered", "Cancelled"];

  function num(v) { var n = Number(String(v == null ? "" : v).replace(/[^\d.\-]/g, "")); return isFinite(n) ? n : 0; }
  function money(n) { return "৳" + Math.round(Number(n) || 0).toLocaleString("en-US"); }
  function clean(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }

  /** One line per item, in the same shape the checkout writes, so reports and invoices read it. */
  function itemLine(it) {
    var bits = [clean(it.name)];
    if (clean(it.type)) bits.push(clean(it.type));
    if (clean(it.size)) bits.push("Size " + clean(it.size));
    var qty = Math.max(1, Math.round(num(it.qty)) || 1);
    return bits.join(" · ") + " × " + qty + " pcs = " + money(num(it.price) * qty);
  }

  function totals(items, shipping, discount, coupon, advance) {
    var subtotal = 0, qty = 0;
    (items || []).forEach(function (it) { var q = Math.max(1, Math.round(num(it.qty)) || 1); qty += q; subtotal += num(it.price) * q; });
    var ship = Math.max(0, num(shipping)), disc = Math.max(0, num(discount)), cp = Math.max(0, num(coupon));
    var total = Math.max(0, subtotal + ship - disc - cp);
    var adv = Math.max(0, num(advance));
    return { qty: qty, subtotal: subtotal, shipping: ship, discount: disc, coupon: cp, total: total, advance: adv, due: Math.max(0, total - adv) };
  }

  /** District → delivery charge: Store settings (SITE_LINKS.delivery) when loaded, else the checkout's own list. */
  function chargeFor(district, districts) {
    var d = clean(district);
    var hit = (districts || []).filter(function (x) { return x.bn === d || x.en === d; })[0];
    var set = typeof window !== "undefined" && window.SITE_LINKS && window.SITE_LINKS.delivery;
    if (set && hit) {
      var n = parseInt(hit.bn === "ঢাকা" ? set.dhaka : set.outside, 10);
      if (n >= 0) return n;
    }
    return hit ? num(hit.fee) : 150;
  }

  /** The same rule as the shop: enough pieces ship free, else by district (or by "ঢাকার ভিতরে/বাইরে" when no district is known). */
  function autoCharge(district, zone, qty, districts, set) {
    set = set || {};
    var free = parseInt(set.freeQty, 10);
    if (free > 0 && qty >= free) return 0;
    if (!clean(district) && zone === "dhaka") return chargeFor("ঢাকা", districts);
    return chargeFor(district, districts);
  }

  /** Price of one piece that makes the message's total come out, else 0. */
  function impliedPrice(total, shipping, discount, qty) {
    var each = (num(total) - num(shipping) + num(discount)) / Math.max(1, num(qty) || 1);
    return num(total) > 0 && each > 0 && Math.floor(each) === each ? each : 0;
  }
  /** Products sold at exactly this price (index and type), those in the written size first and alone when there are any. */
  function atPrice(catalog, price, size, matchSize) {
    if (!(price > 0)) return [];
    var hits = [];
    catalog.forEach(function (c, i) {
      var p = c.p, types = p.priceByType ? Object.keys(p.priceByType) : [""];
      types.filter(function (t) { return num(t ? p.priceByType[t] : p.price) === price; }).slice(0, 1).forEach(function (t) { hits.push({ index: i, type: t, sized: !!size && !!matchSize(size, p.lengthSizes || p.sizes || []) }); });
    });
    var sized = hits.filter(function (h) { return h.sized; });
    return (sized.length ? sized : hits).slice(0, 12);
  }

  /** Latest details per phone from loaded orders, for the "Customer" search. */
  function customers(orders) {
    var map = {};
    (orders || []).forEach(function (o) {
      var phone = String(o.phone || "").replace(/\D/g, "");
      if (!/^01\d{9}$/.test(phone)) return;
      var c = map[phone] || (map[phone] = { phone: phone, name: "", address: "", district: "", orders: 0 });
      c.orders++;
      if (!c.name && o.name) c.name = clean(o.name);
      if (!c.address && o.address) c.address = clean(o.address);
      if (!c.district && o.district) c.district = clean(o.district);
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }

  function validate(state) {
    var b = state.billing || {}, s = state.shipping || {};
    if (clean(b.name).length < 2) return "ক্রেতার নাম দিন (Billing)।";
    if (!/^01\d{9}$/.test(String(b.phone || "").replace(/\D/g, ""))) return "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (Billing)।";
    if (clean(s.address).length < 8) return "পূর্ণ ঠিকানা দিন (Shipping)।";
    if (clean(s.address).length > 400) return "ঠিকানা ৪০০ অক্ষরের মধ্যে রাখুন (Shipping)।";
    if (!state.items || !state.items.length) return "অন্তত একটি পণ্য যোগ করুন (Add item)।";
    if (state.items.some(function (it) { return !clean(it.name) || num(it.price) <= 0; })) return "প্রতিটি পণ্যের নাম ও দাম দিন।";
    var t = totals(state.items, state.shippingCharge, state.discount, state.coupon && state.coupon.amount, state.advance);
    if (t.total < 1) return "মোট টাকা শূন্য হতে পারে না।";
    if (t.advance > t.total) return "অগ্রিম মোট টাকার বেশি হতে পারে না।";
    if (STATUSES.indexOf(state.status) === -1) return "স্ট্যাটাস বাছুন।";
    return "";
  }

  /** "Name [Color: Navy Blue]", the same text a website order has, so the sheet, courier and preview photo know the colour. */
  function nameWithColour(it) {
    var colour = clean(it.color).replace(/[\[\]]/g, " ").trim();
    if (!colour) return clean(it.name);
    var tag = " [Color: " + colour + "]";
    return clean(it.name).slice(0, 150 - tag.length).trim() + tag;
  }

  /** The colours of a catalog product, each with its own photo. */
  function coloursOf(p) {
    var seen = {};
    return ((p && Array.isArray(p.colorVariants)) ? p.colorVariants : []).map(function (v) {
      return { label: clean(v && (v.colorLabel || v.color)), image: (v && v.image) || "" };
    }).filter(function (c) { return c.label && !seen[c.label] && (seen[c.label] = true); });
  }

  /**
   * Every photo of a product, once each: its colours first (with or without a photo), then the gallery photos that
   * belong to no colour, numbered "ছবি 1", "ছবি 2"… → [{ src, colour, n }]
   */
  function photosOf(p) {
    var out = coloursOf(p).map(function (c) { return { src: c.image, colour: c.label, n: 0 }; }), seen = {}, n = 0;
    var key = function (u) { return String(u || "").replace(/^https?:\/\/(?:www\.)?muslimabaya\.com/i, "").replace(/^\/+/, ""); };
    out.forEach(function (x) { if (x.src) seen[key(x.src)] = true; });
    [p && p.image].concat((p && Array.isArray(p.images)) ? p.images : []).forEach(function (u) {
      u = u && typeof u === "object" ? u.image || u.src : u;
      if (!u || seen[key(u)]) return;
      seen[key(u)] = true; out.push({ src: u, colour: "", n: ++n });
    });
    return out;
  }

  /** True when the size was typed by the admin and is not one of the product's own sizes. */
  function sizeByHand(it) { return !!(it && it.sku && clean(it.size) && it.sizes && it.sizes.length && it.sizes.map(clean).indexOf(clean(it.size)) === -1); }

  /** The single AdminOrderCreate payload. The server recomputes totals and the coupon itself. */
  function payloads(state) {
    var t = totals(state.items, state.shippingCharge, state.discount, state.coupon && state.coupon.amount, state.advance);
    var when = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(clean(state.date)) || [];
    var items = state.items.map(function (it) {
      return { stockSize: (it.sku && it.part && root.MaOrderPaste && root.MaOrderPaste.stockSize(it.part, it.size)) || undefined, id: clean(it.sku), name: nameWithColour(it), type: clean(it.type), size: clean(it.size), category: clean(it.category),
        price: num(it.price), qty: Math.max(1, Math.round(num(it.qty)) || 1) };
    });
    var create = {
      AllowUntracked: state.items.some(sizeByHand) ? "1" : "", Name: clean(state.billing.name), Phone: String(state.billing.phone).replace(/\D/g, ""), Email: clean(state.billing.email),
      District: clean(state.shipping.district), Address: clean(state.shipping.address), CourierNote: clean(state.shipping.courierNote),
      ItemsJSON: JSON.stringify(items), Charge: t.shipping, Discount: t.discount, Advance: t.advance,
      CouponCode: state.coupon && state.coupon.code ? state.coupon.code : "",
      Status: state.status, Date: when[1] || "", Time: when[2] || "",
      Payment: clean(state.payment) || "Cash On Delivery", Txn: clean(state.txn),
      Source: clean(state.source) || "Other",
      // A gallery photo without a colour name has no field of its own in an order, so it is written in the note.
      AdminNote: [clean(state.note)].concat(state.items.filter(function (it) { return it.photoNo; }).map(function (it) { return clean(it.name).slice(0, 60) + ": গ্যালারির ছবি " + it.photoNo; })).filter(Boolean).join(" | ")
    };
    return { create: create, totals: t };
  }

  var api = { STATUSES: STATUSES, itemLine: itemLine, totals: totals, chargeFor: chargeFor, autoCharge: autoCharge, impliedPrice: impliedPrice, atPrice: atPrice, customers: customers, validate: validate, payloads: payloads, sizeByHand: sizeByHand, coloursOf: coloursOf, photosOf: photosOf };
  root.MaNewOrder = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  if (typeof document === "undefined") return;

  /* ---------------------------------- page ---------------------------------- */
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(msg, bad) { if (root.MaPanel && root.MaPanel.toast) root.MaPanel.toast(msg, bad); }

  var pasteCtx = null, pasted = null, autoNote = "";
  var state = { items: [], coupon: null, autoShip: false, zone: "" }, districts = [], customerList = [], catalog = [], busy = false;

  function dhakaNow() {
    var d = new Date(Date.now() + 6 * 3600000);
    return { date: d.toISOString().slice(0, 10), hh: d.toISOString().slice(11, 13), mm: d.toISOString().slice(14, 16) };
  }

  function readForm() {
    state.date = $("noDate").value && $("noHour").value !== "" && $("noMin").value !== ""
      ? $("noDate").value + "T" + String($("noHour").value).padStart(2, "0") + ":" + String($("noMin").value).padStart(2, "0") : "";
    state.status = $("noStatus").value;
    state.billing = { name: $("noName").value, phone: $("noPhone").value, email: $("noEmail").value };
    state.shipping = { address: $("noAddress").value, district: $("noDistrict").value, courierNote: $("noCourierNote").value };
    state.shippingCharge = $("noShipping").value;
    state.discount = $("noDiscount").value;
    state.advance = $("noAdvance").value;
    state.payment = $("noPayment").value;
    state.txn = $("noTxn").value;
    state.source = $("noSource").value;
    state.note = $("noNote").value;
  }

  function summary(id, lines) {
    var parts = lines.filter(function (x) { return clean(x); });
    $(id).innerHTML = parts.length ? parts.map(esc).join("<br>") : '<span class="no-muted">' + (id === "noBillView" ? "No billing address set." : "No shipping address set.") + "</span>";
  }
  function paintAddresses() {
    var ok = !!(root.MaCourierCheck && root.MaCourierCheck.cleanPhone($("noPhone").value));
    $("noFraud").disabled = $("noHistory").disabled = !ok || !root.MaFraudModal;
    summary("noBillView", [$("noName").value, $("noPhone").value, $("noEmail").value]);
    summary("noShipView", [$("noAddress").value, $("noDistrict").value]);
  }

  function paintItems() {
    var body = $("noItems");
    if (!state.items.length) {
      body.innerHTML = '<tr class="no-empty"><td colspan="5">কোনো পণ্য যোগ করা হয়নি। নিচে "Add item(s)" চাপুন।</td></tr>';
    } else {
      body.innerHTML = state.items.map(function (it, i) {
        return '<tr><td class="no-item">' + (it.image ? '<span class="no-item-img"><img src="' + esc(it.image) + '" alt="" loading="lazy"></span>' : "") + '<b>' + esc(it.name) + "</b>" + (it.color || it.type || it.photoNo ? '<small>' + esc([it.color ? "Color: " + it.color : "", it.photoNo ? "গ্যালারির ছবি " + it.photoNo : "", it.type].filter(Boolean).join(" · ")) + "</small>" : "") + (it.sku ? '<small class="no-sku">SKU: ' + esc(it.sku) + "</small>" : "") +
          '<label class="no-item-size">Size <input class="no-in" data-i="' + i + '" data-k="size" maxlength="40" list="noSizes' + i + '" value="' + esc(it.size) + '" placeholder="সাইজ লিখুন"></label><datalist id="noSizes' + i + '">' + (it.sizes || []).map(function (s) { return '<option value="' + esc(s) + '">'; }).join("") + "</datalist></td>" +
          '<td><input class="no-mini" type="number" min="1" step="1" data-i="' + i + '" data-k="price" value="' + esc(it.price) + '" aria-label="দাম"></td>' +
          '<td><input class="no-mini no-qty" type="number" min="1" step="1" data-i="' + i + '" data-k="qty" value="' + esc(it.qty) + '" aria-label="পরিমাণ"></td>' +
          "<td>" + money(num(it.price) * Math.max(1, num(it.qty))) + "</td>" +
          '<td><button type="button" class="no-x" data-del="' + i + '" aria-label="পণ্য সরান">×</button></td></tr>';
      }).join("");
    }
    paintTotals();
    if (pasted) paintPaste();
  }

  function paintTotals() {
    applyCharge();
    readForm();
    var t = totals(state.items, state.shippingCharge, state.discount, state.coupon && state.coupon.amount, state.advance);
    $("noSub").textContent = money(t.subtotal);
    $("noShipLine").textContent = money(t.shipping);
    $("noDiscLine").textContent = "−" + money(t.discount);
    $("noCouponRow").hidden = !state.coupon;
    if (state.coupon) { $("noCouponLbl").textContent = "Coupon (" + state.coupon.code + "):"; $("noCouponLine").textContent = "−" + money(t.coupon); }
    $("noTotal").textContent = money(t.total);
    $("noDue").textContent = money(t.due);
    $("noTitleTotal").textContent = t.qty ? "· " + t.qty + " পিস · " + money(t.total) : "";
  }

  /** After a message was pasted the charge follows district and pieces, until someone types a charge by hand. */
  function applyCharge() {
    if (!state.autoShip) return;
    $("noShipping").value = autoCharge($("noDistrict").value, state.zone, totals(state.items).qty, districts, root.SITE_LINKS && root.SITE_LINKS.delivery);
  }

  /* ---- Add item dialog ---- */
  var picked = null, pickedPhoto = null; // pickedPhoto: a gallery photo that belongs to no colour
  function photoOf(p) { return (p && (p.image || (Array.isArray(p.images) && p.images[0]))) || ""; }
  function thumb(p, cls) {
    var src = photoOf(p);
    return '<span class="' + cls + '">' + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async">' : "") + "</span>";
  }
  function loadCatalog() {
    var all = root.CATEGORY_PRODUCTS || {};
    catalog = [];
    Object.keys(all).forEach(function (cat) {
      (all[cat] || []).forEach(function (p) {
        if (!p || !p.name) return;
        var hay = [p.name, p.id, p.categoryLabel, cat, p.colorLabel].concat(Array.isArray(p.tags) ? p.tags : []).join(" ").toLowerCase();
        catalog.push({ p: p, cat: cat, label: p.name + " · " + (p.id || ""), hay: hay });
      });
    });
    // The datalist keeps the exact "name · SKU" labels (tests and typed-in labels still work).
    $("noProdList").innerHTML = catalog.map(function (x) { return '<option value="' + esc(x.label) + '">'; }).join("");
    paintGrid();
  }
  /** Photo cards for the search box: every word typed must appear in the name, SKU, category, colour or tags. */
  function paintGrid() {
    var q = clean($("noProdSearch").value).toLowerCase();
    var words = q ? q.split(" ") : [];
    var hits = catalog.filter(function (x) { return words.every(function (w) { return x.hay.indexOf(w) !== -1; }); });
    // While searching, every colour is its own card with its own photo; the full list keeps one card a product.
    var cards = [];
    hits.forEach(function (x) {
      var cs = q ? coloursOf(x.p).filter(function (c) { return c.image; }) : [];
      if (cs.length > 1) cs.forEach(function (c) { cards.push({ x: x, colour: c.label, src: c.image }); }); else cards.push({ x: x, colour: "", src: photoOf(x.p) });
    });
    var shown = cards.slice(0, 60);
    $("noProdCount").textContent = catalog.length ? (hits.length ? hits.length + "টি পণ্য" + (cards.length > hits.length ? " · " + cards.length + "টি ছবি" : "") + (cards.length > shown.length ? " · প্রথম " + shown.length + "টি দেখানো হচ্ছে" : "") : "কোনো পণ্য মেলেনি") : "পণ্যের তালিকা লোড হয়নি";
    $("noProdGrid").innerHTML = shown.map(function (card) {
      var x = card.x, i = catalog.indexOf(x), p = x.p, more = card.colour ? 0 : photosOf(p).filter(function (f) { return f.src; }).length;
      var price = p.priceByType ? Math.min.apply(null, Object.keys(p.priceByType).map(function (k) { return num(p.priceByType[k]) || Infinity; })) : num(p.price);
      return '<button type="button" class="no-prod-card' + (picked === x ? " is-on" : "") + '" role="option" aria-selected="' + (picked === x) + '" data-pi="' + i + '" data-colour="' + esc(card.colour) + '">' + thumb({ image: card.src }, "no-prod-img") +
        (more > 1 ? '<span class="no-prod-more">' + more + "টি ছবি</span>" : "") + '<span class="no-prod-name">' + esc(p.name) + "</span>" + (card.colour ? '<b class="no-prod-colour">' + esc(card.colour) + "</b>" : "") + '<span class="no-prod-meta">' + (isFinite(price) && price > 0 ? money(price) : "") + (p.id ? " · " + esc(p.id) : "") + "</span></button>";
    }).join("");
  }
  function choose(hit) {
    picked = hit || null; pickedPhoto = null;
    var p = hit && hit.p;
    $("noProdPick").hidden = !p;
    $("noProdGrid").hidden = !!p; $("noProdCount").hidden = !!p;
    if (!p) return;
    $("noProdImg").innerHTML = photoOf(p) ? '<img src="' + esc(photoOf(p)) + '" alt="">' : "";
    $("noProdName").textContent = p.name;
    $("noProdSku").textContent = p.id ? "SKU " + p.id : "";
    var colours = coloursOf(p);
    $("noColourWrap").hidden = !colours.length;
    $("noColour").innerHTML = (colours.length > 1 ? '<option value="">— রং বাছুন —</option>' : "") + colours.map(function (c) { return '<option value="' + esc(c.label) + '">' + esc(c.label) + "</option>"; }).join("");
    if (colours.length === 1) paintColour();
    var types = p.priceByType ? Object.keys(p.priceByType) : [];
    $("noTypeWrap").hidden = !types.length;
    $("noType").innerHTML = types.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + " — " + money(p.priceByType[t]) + "</option>"; }).join("");
    if (types.indexOf("Full Set") !== -1) $("noType").value = "Full Set";
    var sizes = p.lengthSizes || p.sizes || [];
    $("noSize").innerHTML = '<option value="">— সাইজ —</option>' + sizes.map(function (s) { return '<option>' + esc(s) + "</option>"; }).join("") + '<option value="__own">✏️ অন্য সাইজ লিখুন…</option>';
    $("noSizeOwn").value = ""; paintSizeOwn();
    $("noItemPrice").value = types.length ? p.priceByType[$("noType").value] : (p.price || "");
    $("noItemQty").value = 1;
    prefill(p, types, sizes, colours);
    paintPhotos();
  }
  /** Size, colour, type and pieces the customer wrote, for the product being picked by hand. */
  function prefill(p, types, sizes, colours) {
    var w = pasted && pasted.want, P = root.MaOrderPaste;
    if (!w || !P) return;
    var size = P.matchSize(w.size, sizes), type = P.matchType(w.text, types), colour = P.matchColour(w.text, colours.map(function (c) { return c.label; }));
    if (size) $("noSize").value = size;
    else if (w.size) { $("noSize").value = "__own"; $("noSizeOwn").value = w.size; } // written by the customer, not in this product's list
    paintSizeOwn();
    if (type) { $("noType").value = type; $("noItemPrice").value = p.priceByType[type]; }
    if (colour) { $("noColour").value = colour; paintColour(); }
    if (w.qty) $("noItemQty").value = w.qty;
  }
  function paintSizeOwn() { $("noSizeOwn").hidden = $("noSize").value !== "__own"; }
  function pickedSize() { return $("noSize").value === "__own" ? clean($("noSizeOwn").value) : $("noSize").value; }
  function pickedColour() {
    var label = $("noColour").value;
    return (picked && coloursOf(picked.p).filter(function (c) { return c.label === label; })[0]) || null;
  }
  /** The dialog photo follows the chosen colour; a colour without a photo shows none, never another colour. */
  function paintColour() {
    var c = pickedColour(), src = pickedPhoto ? pickedPhoto.src : c ? c.image : photoOf(picked && picked.p);
    $("noProdImg").innerHTML = src ? '<img src="' + esc(src) + '" alt="">' : "";
    paintPhotos();
  }
  /** All photos of the chosen product. A tap picks the colour (or the plain gallery photo) and marks it. */
  function paintPhotos() {
    var list = picked ? photosOf(picked.p) : [], colour = $("noColour").value;
    $("noPhotos").hidden = list.length < 2;
    $("noPhotos").innerHTML = list.length < 2 ? "" : list.map(function (f, i) {
      var on = f.colour ? f.colour === colour : !!pickedPhoto && pickedPhoto.n === f.n, label = f.colour || "ছবি " + f.n;
      return '<button type="button" class="no-photo' + (on ? " is-on" : "") + '" data-photo="' + i + '" aria-pressed="' + on + '">' + thumb({ image: f.src }, "no-prod-img") + "<span>" + (on ? "✓ " : "") + esc(label) + "</span></button>";
    }).join("");
  }
  function takePhoto(i) {
    var f = picked && photosOf(picked.p)[i]; if (!f) return;
    if (f.colour) { $("noColour").value = f.colour; pickedPhoto = null; }
    else pickedPhoto = pickedPhoto && pickedPhoto.n === f.n ? null : f;
    paintColour();
  }
  function pickProduct() {
    var v = $("noProdSearch").value, hit = catalog.filter(function (x) { return x.label === v; })[0];
    if (hit) choose(hit);
  }
  function addPicked() {
    var hit = picked;
    if (!hit) { toast("তালিকা থেকে একটি পণ্য বাছুন", true); return; }
    var price = num($("noItemPrice").value), qty = Math.max(1, Math.round(num($("noItemQty").value)) || 1);
    if (price <= 0) { toast("দাম দিন", true); return; }
    var colour = pickedColour();
    if (!colour && coloursOf(hit.p).length) { toast("পণ্যের রং বাছুন", true); $("noColour").focus(); return; }
    if ($("noSize").value === "__own" && !pickedSize()) { toast("সাইজ লিখুন", true); $("noSizeOwn").focus(); return; }
    state.items.push({ part: hit.p, sizes: (hit.p.lengthSizes || hit.p.sizes || []).map(String), name: hit.p.name, sku: hit.p.id || "", category: hit.cat || "", color: colour ? colour.label : "", image: pickedPhoto ? pickedPhoto.src : colour ? colour.image : photoOf(hit.p), photoNo: pickedPhoto ? pickedPhoto.n : 0, type: $("noTypeWrap").hidden ? "" : $("noType").value, size: pickedSize(), price: price, qty: qty });
    itemAdded();
    $("noAddDialog").close();
    paintItems();
  }
  function addCustom() {
    var name = clean($("noCustName").value), price = num($("noCustPrice").value), qty = Math.max(1, Math.round(num($("noCustQty").value)) || 1);
    if (name.length < 2 || price <= 0) { toast("পণ্যের নাম ও দাম দিন", true); return; }
    state.items.push({ name: name, sku: "", type: "", size: clean($("noCustSize").value), price: price, qty: qty });
    itemAdded();
    $("noAddDialog").close();
    paintItems();
  }
  function itemAdded() { if (pasted && pasted.want) { pasted.want = null; paintPaste(); } }
  function openAdd() {
    ["noProdSearch", "noCustName", "noCustPrice", "noCustSize"].forEach(function (id) { $(id).value = ""; });
    $("noCustQty").value = 1;
    choose(null);
    paintGrid();
    $("noAddDialog").showModal();
    $("noProdSearch").focus();
  }

  /* ---- a whole WhatsApp message pasted into the address box ---- */
  var PASTE_FIELDS = ["noName", "noPhone", "noAddress", "noDistrict", "noShipping", "noSource", "noNote", "noCourierNote"];
  function takePaste(text, before) {
    var P = root.MaOrderPaste;
    if (!P || !clean(text) || busy || !districts.length) return false;
    if (!pasteCtx) pasteCtx = { ownPhones: ["01971642683", "01551642683", "01947186391"], catalog: catalog, coloursOf: coloursOf, places: P.buildPlaces(districts, root.CHECKOUT_UPAZILAS_BY_DISTRICT, root.CHECKOUT_UPAZILA_BN_TO_EN) };
    var r = P.parse(text, pasteCtx);
    if (!r.full) return false;
    var undo = { values: {}, items: state.items.slice(), autoShip: state.autoShip, zone: state.zone, autoNote: autoNote };
    PASTE_FIELDS.forEach(function (id) { undo.values[id] = $(id).value; });
    if (before != null) undo.values.noAddress = before;

    var got = [], check = r.doubts.slice();
    // A new message is a new customer: nothing of the earlier one may stay behind in these boxes.
    $("noName").value = r.name.slice(0, 80); $("noPhone").value = r.phone; $("noAddress").value = r.address;
    if (r.name) got.push("নাম"); else check.unshift("নাম পাওয়া যায়নি, লিখে দিন");
    if (r.phone) got.push("মোবাইল"); else check.unshift("সঠিক মোবাইল নম্বর পাওয়া যায়নি");
    if (r.address) got.push("ঠিকানা"); else check.unshift("ঠিকানা পাওয়া যায়নি");
    state.zone = r.zone; state.autoShip = true;
    setDistrict(r.district);
    if (r.district) got.push("জেলা: " + r.district);
    if ($("noSource").value === "Other" && !inboxSource()) $("noSource").value = lastSource();

    state.items = state.items.filter(function (it) { return !it.pasted; });
    var open = null;
    r.items.forEach(function (it) {
      var hit = catalog[it.index], p = hit.p, name = p.name;
      if (it.needColour || !(it.price > 0)) { open = open || { hit: hit, it: it }; check.push("“" + name + "”: " + (it.needColour ? "রং বেছে দিন" : "দাম দিন")); return; }
      var c = coloursOf(p).filter(function (x) { return x.label === it.colour; })[0];
      state.items.push({ part: p, sizes: (p.lengthSizes || p.sizes || []).map(String), name: name, sku: p.id || "", category: hit.cat || "", color: c ? c.label : "", image: c ? c.image : photoOf(p), type: it.type, size: it.size, price: it.price, qty: it.qty, pasted: true });
      got.push("পণ্য: " + name + " (" + money(it.price) + " × " + it.qty + ")");
      it.doubts.forEach(function (d) { check.push("“" + name + "”: " + d); });
    });
    var want = null, wantText = "";
    if (open) want = { hit: open.hit, size: open.it.wantSize, qty: open.it.qty, text: clean(text), query: "" };
    else if (!r.items.length && !state.items.length) {
      want = Object.assign({ query: r.query }, r.loose);
      wantText = ((r.query ? "“" + r.query + "” তালিকায় নিশ্চিতভাবে মেলেনি" : "কোন পণ্য তা মেসেজে নেই") + ", পণ্য বাছুন; দাম নিজে বসবে");
    }
    if (r.discount) check.push("মেসেজে ছাড় ৳" + r.discount + " লেখা আছে। ঠিক হলে Discount ঘরে বসান");
    if (r.advance) check.push("মেসেজে অগ্রিম ৳" + r.advance + " লেখা আছে। টাকা এসেছে নিশ্চিত হয়ে Advance ঘরে বসান");
    if (r.siteOrder) check.unshift("এটি ওয়েবসাইটে করা অর্ডারের মেসেজ। অর্ডারটি আগে থেকেই তালিকায় থাকতে পারে, দেখে নিন");

    var courier = $("noCourierNote"), line2 = r.phone2 ? "বিকল্প নম্বর: " + r.phone2 : "";
    courier.value = clean(courier.value.replace(/বিকল্প নম্বর: 01\d{9}/, ""));
    if (line2) { courier.value = (line2 + (courier.value ? " " + courier.value : "")).slice(0, 300); got.push("বিকল্প নম্বর"); }
    var note = $("noNote"), manual = note.value.replace(autoNote, "").trim();
    autoNote = r.rest.length ? ("মেসেজে লেখা: " + r.rest.join("; ")).slice(0, 220) : "";
    note.value = [autoNote, manual].filter(Boolean).join("\n").slice(0, 300);

    paintItems();
    var old = customerList.filter(function (c) { return c.phone === r.phone; })[0];
    pasted = { got: got, check: check, want: want, wantText: wantText, total: r.total || (r.items.length ? 0 : r.stated), undo: undo, original: String(text), old: old ? old.orders : 0 };
    if ($("noStatusMsg").classList.contains("is-error")) { $("noStatusMsg").textContent = ""; $("noStatusMsg").className = "no-msg"; }
    $("noCustomer").value = ""; $("noCustHint").textContent = "";
    paintAddresses(); paintPaste(); courierCheck();
    return true;
  }
  function paintPaste() {
    var box = $("noPasteBox");
    box.hidden = !pasted;
    if (!pasted) { box.innerHTML = ""; return; }
    var ship = $("noShipping").value, disc = $("noDiscount").value;
    var t = totals(state.items, ship, disc, state.coupon && state.coupon.amount, 0), fit = "", offers = "";
    if (pasted.total && state.items.length && !pasted.want && t.total !== pasted.total) {
      var can = state.items.length === 1 ? impliedPrice(pasted.total, ship, t.discount + t.coupon, state.items[0].qty) : t.total > pasted.total;
      fit = '<p class="no-paste-fit">মেসেজে মোট ৳' + pasted.total + ", এখানে হিসাব " + money(t.total) + "।" + (can ? ' <button type="button" class="no-btn" data-paste="fit">' + (state.items.length === 1 ? "দাম ৳" + can + " করুন" : "৳" + (t.total - pasted.total) + " ছাড় দিন") + "</button>" : "") + "</p>";
    }
    if (pasted.want && !pasted.want.hit && pasted.total) {
      var each = impliedPrice(pasted.total, ship, disc, pasted.want.qty), list = atPrice(catalog, each, pasted.want.size, root.MaOrderPaste.matchSize);
      if (each) offers = "<p>মোট ৳" + pasted.total + " − ডেলিভারি " + money(num(ship)) + " = পণ্যের দাম <b>৳" + each + "</b>" + (num(pasted.want.qty) > 1 ? " × " + pasted.want.qty : "") + (list.length ? "। এই দামের পণ্য, চাপলেই বসবে" + (pasted.want.size && !list[0].sized ? " (সাইজ " + esc(pasted.want.size) + " এগুলোর তালিকায় নেই, মিলিয়ে নিন)" : "") + ":" : "। তালিকায় এই দামের পণ্য নেই।") + "</p>" +
        (list.length ? '<div class="no-paste-offers">' + list.map(function (h) { var p = catalog[h.index].p; return '<button type="button" class="no-prod-card" data-paste="offer" data-offer="' + h.index + '" data-type="' + esc(h.type) + '">' + thumb(p, "no-prod-img") + '<span class="no-prod-name">' + esc(p.name) + "</span></button>"; }).join("") + "</div>" : "");
    }
    var check = pasted.check.concat(pasted.want && pasted.wantText ? [pasted.wantText] : []);
    box.innerHTML = '<p class="no-paste-ok">✓ মেসেজ থেকে বসানো হয়েছে: ' + esc(pasted.got.concat("ডেলিভারি চার্জ " + (num(ship) ? money(num(ship)) : "ফ্রি")).join(" · ")) + "</p>" +
      (pasted.old ? '<p>এই নম্বরে আগের অর্ডার: ' + pasted.old + "টি</p>" : "") +
      (check.length ? '<ul class="no-paste-check">' + check.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul>" : "") + offers + fit +
      '<div class="no-paste-acts">' + (pasted.want ? '<button type="button" class="no-btn no-btn-dark" data-paste="pick">' + (pasted.want.hit ? "রং ও সাইজ বাছুন" : "পণ্য বাছুন") + "</button>" : "") +
      '<button type="button" class="no-btn" data-paste="undo">আগের মতো করুন</button></div>' +
      "<details><summary>মূল মেসেজ দেখুন</summary><pre>" + esc(pasted.original) + "</pre></details>";
  }
  function undoPaste() {
    var u = pasted && pasted.undo; if (!u) return;
    state.items = u.items; state.autoShip = u.autoShip; state.zone = u.zone; autoNote = u.autoNote;
    PASTE_FIELDS.forEach(function (id) { $(id).value = u.values[id]; });
    pasted = null;
    paintItems(); paintAddresses(); paintPaste(); courierCheck();
  }
  /** One tap on a suggested product. Colour or size still open → the usual window, already filled in. */
  function takeOffer(index, type) {
    var hit = catalog[index]; if (!hit) return;
    openAdd(); choose(hit);
    if (type) { $("noType").value = type; $("noItemPrice").value = hit.p.priceByType[type]; }
    var sizes = hit.p.lengthSizes || hit.p.sizes || [];
    if (sizes.length === 1 && !(pasted.want && pasted.want.size)) $("noSize").value = sizes[0];
    if ((!coloursOf(hit.p).length || pickedColour()) && (!sizes.length || ($("noSize").value && $("noSize").value !== "__own"))) addPicked();
  }
  /** Makes the sum here equal the total written in the message. */
  function fitTotal() {
    if (!pasted || !pasted.total || !state.items.length) return;
    var t = totals(state.items, $("noShipping").value, $("noDiscount").value, state.coupon && state.coupon.amount, 0);
    if (state.items.length === 1) { var each = impliedPrice(pasted.total, t.shipping, t.discount + t.coupon, state.items[0].qty); if (each) state.items[0].price = each; }
    else if (t.total > pasted.total) $("noDiscount").value = t.discount + t.total - pasted.total;
    paintItems();
  }
  /** Messages come from WhatsApp or Messenger: the one last chosen by hand is used for the next pasted message. */
  function lastSource() { try { var v = localStorage.getItem("ma_paste_source"); return v === "Facebook" || v === "Instagram" ? v : "WhatsApp"; } catch (e) { return "WhatsApp"; } }
  function pickPasted() {
    var w = pasted && pasted.want; if (!w) return;
    openAdd();
    if (w.hit) choose(w.hit);
    else if (w.query) {
      $("noProdSearch").value = w.query; paintGrid();
      if (!$("noProdGrid").children.length) { $("noProdSearch").value = ""; paintGrid(); }
    }
  }
  function wirePaste() {
    var box = $("noAddress"), before = box.value;
    box.addEventListener("focus", function () { before = box.value; });
    box.addEventListener("paste", function (e) {
      var text = e.clipboardData && e.clipboardData.getData("text/plain");
      if (text && takePaste(text)) { e.preventDefault(); before = box.value; }
    });
    // Some phone keyboards insert the clipboard as typed text, with no paste event.
    box.addEventListener("input", function (e) {
      var grew = box.value.length - before.length, was = before;
      before = box.value;
      if (grew < 15 || /delete|history/i.test(e.inputType || "")) return;
      var at = box.selectionStart, chunk = box.value.slice(Math.max(0, at - grew), at);
      if (takePaste(was ? chunk : box.value, was)) before = box.value;
    });
    $("noPasteBox").addEventListener("click", function (e) {
      var b = e.target.closest("[data-paste]"); if (!b) return;
      var what = b.getAttribute("data-paste");
      if (what === "undo") undoPaste(); else if (what === "fit") fitTotal(); else if (what === "offer") takeOffer(+b.getAttribute("data-offer"), b.getAttribute("data-type")); else pickPasted();
    });
    $("noSource").addEventListener("change", function () { if (pasted) { try { localStorage.setItem("ma_paste_source", this.value); } catch (e) {} } });
  }

  /* ---- coupon ---- */
  function applyCoupon() {
    var code = clean(prompt("কুপন কোড লিখুন", "") || "").toUpperCase();
    if (!code) return;
    readForm();
    var sub = totals(state.items).subtotal;
    root.MaAdmin.call("AdminCouponCheck", { Code: code, Subtotal: sub }).then(function (r) {
      var amount = num(r && (r.discount != null ? r.discount : r.amount));
      if (!(r && r.ok !== false) || amount <= 0) throw new Error((r && r.message) || "কুপনটি বৈধ নয়");
      state.coupon = { code: code, amount: amount };
      paintTotals();
      toast("কুপন যোগ হয়েছে: −" + money(amount));
    }).catch(function (err) { toast((err && err.message) || "কুপনটি বৈধ নয়", true); });
  }

  /* ---- customer search ---- */
  function fillCustomer() {
    var v = $("noCustomer").value;
    var c = customerList.filter(function (x) { return (x.name + " · " + x.phone) === v || x.phone === v.replace(/\D/g, ""); })[0];
    if (!c) return;
    $("noName").value = c.name; $("noPhone").value = c.phone; courierCheck();
    $("noAddress").value = c.address; if (c.district) setDistrict(c.district);
    $("noCustHint").textContent = "আগের অর্ডার: " + c.orders + "টি। ঠিকানা আগের অর্ডার থেকে বসানো হয়েছে, মিলিয়ে নিন।";
    paintAddresses(); paintTotals();
  }
  function courierCheck() { if (root.MaCourierCheck && root.MaCourierCheck.onPhone) root.MaCourierCheck.onPhone($("noPhone").value); }
  function setDistrict(d) {
    var sel = $("noDistrict");
    if (!Array.prototype.some.call(sel.options, function (o) { return o.value === d; })) { var o = document.createElement("option"); o.value = d; o.textContent = d; sel.appendChild(o); }
    sel.value = d;
    $("noShipping").value = chargeFor(d, districts);
  }

  /* ---- opened from the inbox (?inbox=<page>&psid=<id>&name=&phone=) ---- */
  function inboxSource() {
    try {
      var q = new URLSearchParams(location.search);
      var page = (q.get("inbox") || "").trim(), psid = (q.get("psid") || "").trim();
      if (!/^[\w.-]{1,40}$/.test(page) || !/^[\w.:+-]{1,128}$/.test(psid)) return null;
      return { page: page, psid: psid, name: (q.get("name") || "").trim().slice(0, 80) };
    } catch (e) { return null; }
  }
  /** Address and size the customer wrote in that chat; handed over in this tab only, never in the link. */
  function fillFromChat(src) {
    var d = null;
    try { d = JSON.parse(sessionStorage.getItem("ma_inbox_order") || "null"); sessionStorage.removeItem("ma_inbox_order"); } catch (e) {}
    if (!d || !src || d.page !== src.page || d.psid !== src.psid) return;
    if (d.name) $("noName").value = String(d.name).slice(0, 80);
    if (d.address) { $("noAddress").value = String(d.address).slice(0, 220); $("noCustHint").textContent = "ঠিকানা চ্যাট থেকে বসানো হয়েছে। ঠিকানা, জেলা ও ডেলিভারি চার্জ মিলিয়ে নিন।"; }
    if (d.size && !$("noNote").value) $("noNote").value = "চ্যাটে বলা সাইজ: " + String(d.size).slice(0, 20);
    paintAddresses(); paintTotals();
  }
  /** Marks the chat "অর্ডার কনফার্ম" with this order's ID and value (the inbox's conversion count). */
  function linkInbox(src, orderId, order) {
    var total = order && (order.total || order.grandTotal || order.totalAmount);
    var fields = { PageId: src.page, PSID: src.psid, Status: "অর্ডার কনফার্ম", OrderId: orderId };
    if (total) fields.OrderValue = String(total);
    return root.MaAdmin.inboxCall("InboxUpdate", fields).then(function () { return true; }, function () { return false; });
  }

  /* ---- create ---- */
  function create() {
    if (busy) return;
    readForm();
    var problem = validate(state);
    if (problem) { toast(problem, true); $("noStatusMsg").textContent = problem; $("noStatusMsg").className = "no-msg is-error"; return; }
    var p = payloads(state), action = $("noAction").value;
    busy = true; $("noCreate").disabled = true; $("noCreate").textContent = "তৈরি হচ্ছে…";
    var msg = $("noStatusMsg"); msg.className = "no-msg"; msg.textContent = "অর্ডার তৈরি হচ্ছে…";
    var orderId = "";
    var agreed = {}; // what the admin has said yes to so far
    function doCreate(extra) { Object.assign(agreed, extra || {}); return root.MaAdmin.call("AdminOrderCreate", Object.assign({}, p.create, agreed)); }
    doCreate().catch(function (err) {
      if (err && err.code === "PHONE_BLOCKED" && confirm("এই নম্বরটি Blocked তালিকায় আছে। তবুও অর্ডার তৈরি করবেন?")) return doCreate({ AllowBlocked: "1" });
      throw err;
    }).catch(function (err) {
      if (err && err.code === "VARIANT_NOT_TRACKED" && confirm("এই পণ্যের বাছা রং বা সাইজের স্টক সেট করা নেই।\n\nস্টক থেকে পিস না কমিয়ে অর্ডারটি তৈরি করবেন?")) return doCreate({ AllowUntracked: "1" });
      throw err;
    }).then(function (res) {
      orderId = res.orderId;
      if (res.stockNote) toast(res.stockNote, true);
      return root.MaAdmin.call("AdminOrderGet", { OrderId: orderId }).catch(function () { return {}; });
    }).then(function (res) {
      if (action === "courier") return root.MaAdmin.call("AdminSendCourier", { OrderId: orderId }).then(function () { return res; });
      return res;
    }).then(function (res) {
      var src = inboxSource();
      if (!src) return { res: res, inbox: null };
      return linkInbox(src, orderId, res && res.order).then(function (ok) { return { res: res, inbox: { ok: ok, src: src } }; });
    }).then(function (out) {
      var res = out.res, inbox = out.inbox;
      if (action === "print" && root.MaInvoice && res && res.order) root.MaInvoice.print(res.order);
      msg.className = "no-msg is-ok";
      msg.innerHTML = "✅ অর্ডার <b>" + esc(orderId) + "</b> তৈরি হয়েছে" + (action === "courier" ? " ও Steadfast-এ পাঠানো হয়েছে" : "") + '। <a href="admin-order.html?id=' + encodeURIComponent(orderId) + '">অর্ডারটি খুলুন →</a> · <a href="admin-order-new.html">আরেকটি নতুন অর্ডার</a>' +
        (inbox ? (inbox.ok ? ' · ✅ চ্যাটে অর্ডারটি যুক্ত হয়েছে — <a href="admin-inbox.html">ইনবক্সে ফিরুন</a>' : ' · ⚠️ চ্যাটে অর্ডার যুক্ত করা যায়নি; ইনবক্সের ডান প্যানেলে অর্ডার ID লিখে দিন।') : '');
      $("noCreate").textContent = "তৈরি হয়েছে";
      toast("অর্ডার " + orderId + " তৈরি হয়েছে");
    }).catch(function (err) {
      busy = false;
      $("noCreate").disabled = false; $("noCreate").textContent = "Create";
      msg.className = "no-msg is-error";
      msg.innerHTML = esc((err && err.message) || "অর্ডার তৈরি করা যায়নি") + (orderId ? ' — অর্ডার ' + esc(orderId) + ' তৈরি হয়েছে, বাকিটা <a href="admin-order.html?id=' + encodeURIComponent(orderId) + '">অর্ডার পেজে</a> ঠিক করুন।' : "");
    });
  }

  function trash() {
    if (!confirm("ফর্মের সব তথ্য মুছে নতুন করে শুরু করবেন?")) return;
    location.href = "admin-order-new.html";
  }


  function loadDistricts() {
    return fetch("/checkout-location-labels.js").then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      var m = /CHECKOUT_DISTRICTS\s*=\s*(\[[\s\S]*?\]);/.exec(t || "");
      districts = m ? JSON.parse(m[1]) : [];
    }).catch(function () { districts = []; }).then(function () {
      var sel = $("noDistrict");
      sel.innerHTML = '<option value="">— জেলা বাছুন —</option>' + districts.map(function (d) { return '<option value="' + esc(d.bn) + '">' + esc(d.bn) + " (" + esc(d.en) + ")</option>"; }).join("");
    });
  }

  function loadCustomers() {
    return root.MaAdmin.call("AdminOrderList", { Limit: 300 }).then(function (res) {
      customerList = customers(res.orders || []);
      $("noCustList").innerHTML = customerList.map(function (c) { return '<option value="' + esc(c.name + " · " + c.phone) + '">'; }).join("");
      $("noNextId").textContent = "নতুন";
      // Opened from the customer profile (?phone=01…): fill that customer's last name and address.
      var askPhone = "";
      try { askPhone = (new URLSearchParams(location.search).get("phone") || "").replace(/\D/g, "").slice(-11); } catch (qErr) {}
      var fromInbox = inboxSource();
      if (fromInbox && fromInbox.name && !$("noName").value) $("noName").value = fromInbox.name;
      if (/^01\d{9}$/.test(askPhone) && !$("noPhone").value) {
        $("noCustomer").value = askPhone;
        fillCustomer();
        if (!$("noPhone").value) $("noPhone").value = askPhone;
        courierCheck();
      }
      if (fromInbox) fillFromChat(fromInbox);
    }).catch(function () {});
  }

  function boot() {
    if (!$("noForm")) return;
    var now = dhakaNow();
    $("noDate").value = now.date; $("noHour").value = now.hh; $("noMin").value = now.mm;
    $("noStatus").innerHTML = STATUSES.map(function (s) { return "<option>" + s + "</option>"; }).join("");
    paintItems(); paintAddresses();
    $("noFraud").addEventListener("click", function () { root.MaFraudModal.open($("noPhone").value); });
    $("noHistory").addEventListener("click", function () { root.MaFraudModal.history($("noPhone").value); });
    $("noForm").addEventListener("input", function (e) {
      // An old "please fill X" message must not stay on screen after the person has fixed the field.
      if ($("noStatusMsg").classList.contains("is-error") && !busy) { $("noStatusMsg").textContent = ""; $("noStatusMsg").className = "no-msg"; }
      if (e.target.id === "noShipping") state.autoShip = false; // typed by hand: leave it alone
      if (e.target.id === "noPhone") { courierCheck(); paintAddresses(); }
      if (e.target.matches("[data-i]")) { var it = state.items[+e.target.getAttribute("data-i")]; it[e.target.getAttribute("data-k")] = e.target.value; var row = e.target.closest("tr"); row.cells[3].textContent = money(num(it.price) * Math.max(1, num(it.qty))); }
      paintTotals();
    });
    $("noItems").addEventListener("click", function (e) { var b = e.target.closest("[data-del]"); if (!b) return; state.items.splice(+b.getAttribute("data-del"), 1); paintItems(); });
    $("noDistrict").addEventListener("change", function () { $("noShipping").value = chargeFor(this.value, districts); paintAddresses(); paintTotals(); });
    $("noCustomer").addEventListener("change", fillCustomer);
    $("noAddBtn").addEventListener("click", openAdd);
    $("noCouponBtn").addEventListener("click", applyCoupon);
    $("noCouponRemove").addEventListener("click", function () { state.coupon = null; paintTotals(); });
    $("noRecalc").addEventListener("click", function () { paintItems(); toast("হিসাব আবার করা হয়েছে"); });
    $("noColour").addEventListener("change", function () { pickedPhoto = null; paintColour(); });
    $("noProdSearch").addEventListener("change", pickProduct);
    $("noProdSearch").addEventListener("input", function () { if (picked) choose(null); paintGrid(); });
    $("noProdGrid").addEventListener("click", function (e) { var c = e.target.closest("[data-pi]"); if (!c) return; choose(catalog[+c.getAttribute("data-pi")]); if (c.getAttribute("data-colour")) { $("noColour").value = c.getAttribute("data-colour"); paintColour(); } });
    $("noPhotos").addEventListener("click", function (e) { var c = e.target.closest("[data-photo]"); if (c) takePhoto(+c.getAttribute("data-photo")); });
    $("noProdChange").addEventListener("click", function () { choose(null); paintGrid(); $("noProdSearch").focus(); });
    $("noSize").addEventListener("change", function () { paintSizeOwn(); if (!$("noSizeOwn").hidden) $("noSizeOwn").focus(); });
    $("noType").addEventListener("change", function () { if (picked && picked.p.priceByType) $("noItemPrice").value = picked.p.priceByType[this.value]; });
    $("noAddPicked").addEventListener("click", addPicked);
    $("noAddCustom").addEventListener("click", addCustom);
    $("noAddClose").addEventListener("click", function () { $("noAddDialog").close(); });
    $("noForm").addEventListener("submit", function (e) { e.preventDefault(); create(); });
    $("noTrash").addEventListener("click", trash);
    document.querySelectorAll(".no-box-toggle").forEach(function (b) { b.addEventListener("click", function () { var box = b.closest(".no-box"); box.classList.toggle("is-closed"); b.setAttribute("aria-expanded", String(!box.classList.contains("is-closed"))); }); });
    loadCatalog();
    loadDistricts();
    wirePaste();
    var start = root.MaPanel && root.MaPanel.init ? root.MaPanel.init("orders", { localSessionOnly: true }) : Promise.resolve(true);
    Promise.resolve(start).then(function (s) { if (s) loadCustomers(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})(typeof window !== "undefined" ? window : globalThis);
