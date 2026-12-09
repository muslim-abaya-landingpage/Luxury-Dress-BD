/* community.js — /community: approved customer reviews and photos (from /api/community-feed).
   Shows only posts the owner approved in Admin → Reviews. If there are none, says so — no sample posts. */
(function () {
  "use strict";
  var grid = document.getElementById("cfGrid");
  var status = document.getElementById("cfStatus");
  if (!grid) return;
  var posts = [];
  var filter = "all";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function stars(n) {
    n = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
    return "★★★★★".slice(0, n) + '<span class="cf-off">' + "★★★★★".slice(0, 5 - n) + "</span>";
  }
  function href(route) { return typeof window.siteHref === "function" ? window.siteHref(route) : route; }
  function initial(name) { var t = String(name || "?").trim(); return esc(t ? t.charAt(0).toUpperCase() : "?"); }

  function card(p) {
    var photos = p.photos || [];
    var media = "";
    if (photos.length) {
      media = '<div class="cf-media cf-media-' + Math.min(photos.length, 3) + '">' + photos.map(function (u, i) {
        return '<button type="button" class="cf-photo" data-cf-photo="' + esc(u) + '" aria-label="ছবি বড় করে দেখুন">' +
          '<img src="' + esc(u) + '" alt="' + esc(p.productName) + ' — ক্রেতার ছবি ' + (i + 1) + '" loading="lazy" decoding="async"></button>';
      }).join("") + "</div>";
    }
    return '<article class="cf-post' + (photos.length ? " has-photo" : "") + '">' +
      media +
      '<div class="cf-body">' +
      '<div class="cf-user"><span class="cf-avatar" aria-hidden="true">' + initial(p.name) + '</span>' +
      '<span class="cf-who"><strong>' + esc(p.name || "ক্রেতা") + "</strong>" +
      (p.verifiedPurchase ? '<span class="cf-ver">✓ যাচাইকৃত ক্রেতা</span>' : "") + "</span>" +
      (p.date ? '<time class="cf-date">' + esc(p.date) + "</time>" : "") + "</div>" +
      '<div class="cf-stars" aria-label="' + (Math.round(p.rating) || 0) + ' / 5">' + stars(p.rating) + "</div>" +
      (p.comment ? '<p class="cf-text">' + esc(p.comment) + "</p>" : "") +
      (p.productId ? '<a class="cf-shop" href="' + esc(href("/product/" + encodeURIComponent(p.productId))) + '"><span>' + esc(p.productName || "পোশাকটি") +
        '</span><b>ডিজাইনটি দেখুন →</b></a>' : "") +
      "</div></article>";
  }

  function render() {
    var list = posts.filter(function (p) {
      if (filter === "photos") return p.photos && p.photos.length;
      if (filter === "verified") return p.verifiedPurchase;
      return true;
    });
    grid.innerHTML = list.map(card).join("");
    if (!posts.length) status.textContent = "এখনো কোনো পোস্ট প্রকাশ হয়নি। প্রথম রিভিউটা আপনিই দিন!";
    else if (!list.length) status.textContent = "এই বাছাইয়ে কোনো পোস্ট নেই।";
    else status.textContent = list.length + "টি পোস্ট";
  }

  document.addEventListener("click", function (ev) {
    var t = ev.target.closest ? ev.target.closest("[data-cf-filter]") : null;
    if (t) {
      filter = t.getAttribute("data-cf-filter");
      document.querySelectorAll("[data-cf-filter]").forEach(function (b) {
        var on = b === t;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      render();
      return;
    }
    var ph = ev.target.closest ? ev.target.closest("[data-cf-photo]") : null;
    if (ph) {
      var src = ph.getAttribute("data-cf-photo");
      if (window.MAReviewPhoto) window.MAReviewPhoto.open(src); else window.open(src, "_blank", "noopener");
    }
  });

  fetch("/api/community-feed")
    .then(function (r) { return r.json(); })
    .then(function (j) {
      posts = (j && j.ok && Array.isArray(j.posts) ? j.posts : []).filter(function (p) { return p && (p.comment || (p.photos && p.photos.length)); });
      render();
    })
    .catch(function () { status.textContent = "ফিড লোড হয়নি। একটু পরে আবার চেষ্টা করুন।"; });
})();
