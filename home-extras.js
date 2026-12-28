/* Homepage extras that wait for the catalogue: best sellers (real confirmed orders, /api/best-sellers), products
   this visitor opened earlier (IDs kept in their own browser by site-header.js), and delivery numbers that follow
   Product Manager → Store settings. Nothing is shown when there is no real data for it. */
(function () {
  "use strict";
  function $(id) { return document.getElementById(id); }
  function bn(n) { return String(n).replace(/\d/g, function (d) { return "০১২৩৪৫৬৭৮৯".charAt(+d); }); }

  function deliveryTexts() {
    if (!window.maDelivery) return;
    var d = window.maDelivery.settings();
    var offer = $("homeFreeDeliveryOffer"), text = $("homeFreeDeliveryText"), faq = $("homeFaqDelivery");
    var free = d.freeQty > 0;
    if (offer) offer.hidden = !free;
    if (text && free) text.textContent = d.freeQty === 1 ? "সব অর্ডারে সারা দেশে ডেলিভারি ফ্রি" : bn(d.freeQty) + "টি বা তার বেশি পণ্যে সারা দেশে ডেলিভারি ফ্রি";
    if (faq) {
      faq.textContent = "ঢাকার ভেতরে ৳" + bn(d.dhaka) + ", ঢাকার বাইরে ৳" + bn(d.outside) + "।" +
        (free ? " একসাথে " + bn(d.freeQty) + "টি বা তার বেশি পণ্য নিলে ডেলিভারি ফ্রি।" : "");
    }
  }

  function recentlyViewed() {
    var ids = [];
    try { ids = JSON.parse(localStorage.getItem("ma_recent_products") || "[]"); } catch (e) {}
    if (Array.isArray(ids) && ids.length) {
      window.maHomeRow($("homeRecentlyViewed"), { key: "recent", title: "সম্প্রতি দেখেছেন", ids: ids, path: "/category?all=1" });
    }
  }

  function bestSellers() {
    var mount = $("homeBestSellers");
    if (!mount || !window.fetch) return;
    fetch("/api/best-sellers", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (j && j.ok && Array.isArray(j.ids)) window.maHomeRow(mount, { key: "best", title: "বেস্ট সেলার", ids: j.ids, min: 4, limit: 10, path: "/category?all=1" });
      })
      .catch(function () {});
  }

  var tries = 0;
  function start() {
    if (!window.maHomeRow || !window.maCatalog || !document.querySelector("#homeSections .home-section .ah-card")) {
      if (tries++ < 60) window.setTimeout(start, 200);
      return;
    }
    deliveryTexts();
    recentlyViewed();
    // Asked for on the first scroll, tap or key: the row is below the first screen, and page loading stays lighter.
    var events = ["scroll", "pointerdown", "keydown", "touchstart"];
    var go = function () {
      events.forEach(function (n) { window.removeEventListener(n, go); });
      bestSellers();
    };
    if (window.scrollY > 0) go();
    else events.forEach(function (n) { window.addEventListener(n, go, { passive: true }); });
  }
  start();
})();
