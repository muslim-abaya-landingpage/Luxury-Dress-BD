/* Homepage: the free-delivery strip follows Product Manager → Store settings (hidden when free delivery is off). */
(function () {
  "use strict";
  function apply() {
    if (!window.maDelivery) return;
    var n = window.maDelivery.settings().freeQty;
    var offer = document.getElementById("homeFreeDeliveryOffer"), text = document.getElementById("homeFreeDeliveryText");
    if (offer) offer.hidden = !(n > 0);
    if (text && n > 0) text.textContent = n === 1 ? "Free delivery on every order" : "Free delivery on " + n + "+ items";
  }
  apply();
  window.addEventListener("load", apply, { once: true });
})();
