/* Admin → Community: approve / reject customer posts for /community and hide comments. Uses /api/community. */
(function () {
  "use strict";
  var data = { posts: [], comments: [], counts: {} }, status = "pending";
  var KIND = { review: "আউটফিট রিভিউ", look: "স্টাইলিং লুক", poll: "পোল", question: "প্রশ্ন" };
  function byId(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(ms) { return ms ? new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : ""; }
  function adminToken() { var s = window.MaAdmin && MaAdmin.getSession ? MaAdmin.getSession() : null; return s && s.token; }
  function call(body) {
    body.adminToken = adminToken();
    return fetch("/api/community", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function render() {
    ["pending", "approved", "rejected"].forEach(function (k) { byId("cmxCount-" + k).textContent = String(data.counts[k] || 0); });
    var list = byId("cmxList");
    if (status === "comments") {
      byId("cmxStatus").textContent = data.comments.length ? "" : "এখনো কোনো মন্তব্য নেই।";
      list.innerHTML = data.comments.map(function (c) {
        return '<li class="cmx-item" data-comment="' + esc(c.id) + '"><div class="cmx-top"><b>' + esc(c.name) + '</b><span>' + (c.status === "ok" ? "দেখাচ্ছে" : "লুকানো") + '</span><span class="cmx-date">' + esc(when(c.createdAt)) + "</span></div>" +
          '<p class="cmx-text">' + esc(c.body) + '</p><div class="cmx-actions"><a href="/community?post=' + encodeURIComponent(c.postId) + '" target="_blank" rel="noopener">পোস্ট দেখুন</a>' +
          (c.status === "ok" ? '<button type="button" class="cmx-no" data-cact="hidden">লুকান</button>' : '<button type="button" class="cmx-ok" data-cact="ok">আবার দেখান</button>') + "</div></li>";
      }).join("");
      return;
    }
    byId("cmxStatus").textContent = data.posts.length ? "" : (status === "pending" ? "নতুন কোনো পোস্ট অপেক্ষায় নেই।" : "এখানে কোনো পোস্ট নেই।");
    list.innerHTML = data.posts.map(function (p) {
      var actions = (p.status !== "approved" ? '<button type="button" class="cmx-ok" data-act="approved">✓ Approve</button>' : "") +
        (p.status !== "rejected" ? '<button type="button" class="cmx-no" data-act="rejected">✕ Reject</button>' : "") +
        (p.status !== "pending" ? '<button type="button" data-act="pending">অপেক্ষমাণে ফেরত</button>' : "");
      return '<li class="cmx-item" data-id="' + esc(p.id) + '"><div class="cmx-top"><b>' + esc(p.name) + '</b><span class="cmx-kind">' + esc(KIND[p.kind] || p.kind) + "</span>" +
        (p.verified ? '<span class="cmx-ver">✓ যাচাইকৃত · অর্ডার ' + esc(p.orderId) + "</span>" : "") + '<span class="cmx-date">' + esc(when(p.createdAt)) + "</span></div>" +
        (p.body ? '<p class="cmx-text">' + esc(p.body) + "</p>" : "") +
        (p.poll && p.poll.length ? '<ol class="cmx-poll">' + p.poll.map(function (o) { return "<li>" + esc(o) + "</li>"; }).join("") + "</ol>" : "") +
        (p.photos && p.photos.length ? '<div class="cmx-photos">' + p.photos.map(function (u) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener"><img src="' + esc(u) + '" alt="পোস্টের ছবি" loading="lazy"></a>'; }).join("") + "</div>" : "") +
        (p.video ? '<video src="' + esc(p.video) + '" controls preload="metadata" playsinline style="display:block;max-width:220px;max-height:320px;margin:8px 0;background:#000"></video>' : "") +
        (p.product && p.product.id ? '<div>ট্যাগ করা পণ্য: <a href="/product/' + encodeURIComponent(p.product.id) + '" target="_blank" rel="noopener">' + esc(p.product.name || p.product.id) + "</a></div>" : "") +
        '<div class="cmx-actions">' + actions + "</div></li>";
    }).join("");
  }
  function load() {
    byId("cmxStatus").textContent = "লোড হচ্ছে…";
    call({ action: "admin_list", status: status === "comments" ? "pending" : status }).then(function (res) {
      if (!res.ok) throw new Error(res.error === "ADMIN_REQUIRED" ? "আবার লগইন করুন" : (res.error || "ত্রুটি"));
      data = { posts: res.posts || [], comments: res.comments || [], counts: res.counts || {} };
      render();
    }).catch(function (err) { byId("cmxStatus").textContent = "পোস্ট আনা যায়নি: " + (err && err.message || err); });
  }
  document.addEventListener("click", function (ev) {
    var tab = ev.target.closest && ev.target.closest(".cmx-tab");
    if (tab) {
      status = tab.getAttribute("data-status");
      document.querySelectorAll(".cmx-tab").forEach(function (t) { t.classList.toggle("is-active", t === tab); });
      load();
      return;
    }
    var act = ev.target.closest && ev.target.closest("[data-act]");
    if (act) {
      var id = act.closest("[data-id]").getAttribute("data-id");
      act.disabled = true;
      call({ action: "admin_status", postId: id, status: act.getAttribute("data-act") }).then(function (r) {
        if (!r.ok) { act.disabled = false; alert("হয়নি: " + (r.error || "")); return; }
        load();
      });
      return;
    }
    var cact = ev.target.closest && ev.target.closest("[data-cact]");
    if (cact) {
      var cid = cact.closest("[data-comment]").getAttribute("data-comment");
      cact.disabled = true;
      call({ action: "admin_comment", commentId: cid, status: cact.getAttribute("data-cact") }).then(function () { load(); });
    }
  });

  /* ---------------- add a customer's photo received in a chat ---------------- */
  var photos = [], busy = 0, products = [];
  var ADD_ERR = { NAME_REQUIRED: "ক্রেতার নাম লিখুন।", PHOTO_REQUIRED: "অন্তত একটা ছবি দিন।", EMPTY: "অন্তত একটা ছবি দিন।", CONSENT_REQUIRED: "ক্রেতার অনুমতি আছে কি না টিক দিন।", ADMIN_REQUIRED: "আবার লগইন করুন।",
    TOO_MANY: "এক ঘণ্টায় ৯টার বেশি ছবি দেওয়া যায় না। একটু পরে আবার দিন।" };
  function addMsg(t) { byId("cmxAddMsg").textContent = t || ""; }
  function thumbs() {
    byId("cmxThumbs").innerHTML = photos.map(function (p) { return '<img src="' + esc(p.preview) + '" alt="বাছাই করা ছবি">'; }).join("");
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        for (var q = 0.8; q > 0.4; q -= 0.13) {
          var d = c.toDataURL("image/webp", q);
          if (d.indexOf("data:image/webp") !== 0) break;
          if (d.length * 0.75 <= 690000) { resolve(d); return; }
        }
        reject(new Error("ছবিটা তৈরি করা যায়নি। Chrome দিয়ে চেষ্টা করুন।"));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("ছবিটা খোলা যায়নি।")); };
      img.src = url;
    });
  }
  function loadProducts() {
    if (products.length || loadProducts.started) return;
    loadProducts.started = true;
    var s = document.createElement("script");
    s.src = "category-products.js?v=1";
    s.onload = function () {
      var seen = {}, cats = window.CATEGORY_PRODUCTS || {};
      Object.keys(cats).forEach(function (k) {
        (cats[k] || []).forEach(function (p) {
          if (!p || !p.id || !p.name || seen[p.id] || p.isImageView === true || p.status === "draft" || p.status === "trash") return;
          seen[p.id] = 1; products.push(p);
        });
      });
      byId("cmxProducts").innerHTML = products.map(function (p) { return '<option value="' + esc(p.name + " [" + p.id + "]") + '"></option>'; }).join("");
    };
    document.head.appendChild(s);
  }
  byId("cmxAdd").addEventListener("toggle", function () { if (byId("cmxAdd").open) loadProducts(); });
  byId("cmxFile").addEventListener("change", function (ev) {
    var files = Array.prototype.slice.call(ev.target.files || [], 0, 5);
    photos = []; thumbs(); addMsg(files.length ? "ছবি আপলোড হচ্ছে…" : "");
    var batch = photos, failed = "";
    files.reduce(function (chain, f) {
      return chain.then(function () { return shrink(f); }).then(function (d) {
        return fetch("/api/review-photo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: d.split(",")[1] }) })
          .then(function (r) { return r.json(); }).then(function (j) {
            if (!j || !j.ok) throw new Error(ADD_ERR[j && j.error] || "ছবি আপলোড হয়নি।");
            batch.push({ url: j.url, preview: d }); if (batch === photos) thumbs();
          });
      }).catch(function (e) { failed = e.message || "ছবি আপলোড হয়নি।"; });
    }, (busy++, Promise.resolve())).then(function () { busy--; if (batch === photos) addMsg(failed || (batch.length ? batch.length + "টা ছবি তৈরি।" : "")); });
  });
  byId("cmxAddForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target, el = f.elements;
    if (busy) { addMsg("ছবি আপলোড শেষ হওয়া পর্যন্ত অপেক্ষা করুন।"); return; }
    if (!photos.length) { addMsg(ADD_ERR.PHOTO_REQUIRED); return; }
    var typed = el.product.value.trim(), m = /\[([^\]]+)\]$/.exec(typed);
    var p = m ? products.filter(function (x) { return String(x.id) === m[1]; })[0] : null;
    if (typed && !p) { addMsg("পণ্যটা তালিকা থেকে বেছে নিন, অথবা ঘরটা খালি রাখুন।"); return; }
    var image = p ? String(p.imageCard || p.image || "") : "";
    if (image && !/^(\/|https:)/.test(image)) image = "/" + image;
    byId("cmxAddBtn").disabled = true; addMsg("যোগ হচ্ছে…");
    call({ action: "admin_create", post: { name: el.name.value.trim(), body: el.body.value.trim(), size: el.size.value.trim(), source: el.source.value, orderId: el.orderId.value.trim(),
      consent: el.consent.checked, photos: photos.map(function (x) { return x.url; }), product: p ? { id: p.id, name: p.name, image: image, price: p.price || 0 } : null } }).then(function (r) {
      if (!r.ok) throw new Error(ADD_ERR[r.error] || "যোগ হয়নি: " + (r.error || ""));
      f.reset(); photos = []; thumbs();
      addMsg("যোগ হয়েছে। এক মিনিটের মধ্যে সাইটে দেখাবে।");
      document.querySelector('.cmx-tab[data-status="approved"]').click();
    }).catch(function (e) { addMsg(e.message || "যোগ হয়নি।"); }).then(function () { byId("cmxAddBtn").disabled = false; });
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load); else load();
})();
