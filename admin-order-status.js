/* Courier text is shown verbatim; shop workflow remains a separate field. */
(function (root) {
  'use strict';
  function describe(order) {
    order = order || {};
    var status = String(order.status || 'Pending').trim();
    var raw = String(order.courierStatus || '').trim();
    var hasRecord = Boolean(order.tracking || order.consignmentId || raw);
    var key = String(hasRecord ? raw : status).toLowerCase();
    var badgeKey = key === 'delivered' ? 'delivered' : /^(cancelled|returned)$/.test(key) ? 'cancelled' : key === 'confirmed' ? 'confirmed' : 'pending';
    return { orderLabel: hasRecord ? (raw || 'স্ট্যাটাস পাওয়া যায়নি') : status,
      orderRaw: status, hasCourier: hasRecord, courierLabel: raw || 'স্ট্যাটাস পাওয়া যায়নি',
      badgeKey: badgeKey,
      note: 'কুরিয়ার থেকে পাওয়া মূল স্ট্যাটাস। পোর্টালের ধাপ বা অবস্থান অনুমান করা হয় না; সর্বশেষ ট্র্যাকিং দেখতে অর্ডার খুলুন।' };
  }
  /* Same rule as the Returned parcels list on the server (admReturnKind_ / admReturnReceived_).
     'amount' = partial delivery whose money is not entered yet, 'coming' = the parcel is not in hand yet,
     'items' = delivered, but some pieces are still coming back, 'received' = in hand, '' = nothing comes back. */
  function returnState(order) {
    order = order || {};
    var status = String(order.status || '').trim().toLowerCase(), courier = String(order.courierStatus || '').toLowerCase();
    if (!(order.tracking || order.consignmentId) || status === 'fake') return '';
    var partial = courier.indexOf('partial') !== -1;
    if (!partial && !/return|cancel/.test(courier) && status !== 'cancelled') return '';
    if (partial && !/^(delivered|cancelled|returned)$/.test(status)) return 'amount';
    if (/ফেরত বুঝে পাওয়া গেছে|কুরিয়ার থেকে প্যাকেজ ফেরত এসেছে/.test(String(order.adminNote || ''))) return 'received';
    return status === 'delivered' ? (partial ? 'items' : '') : 'coming';
  }
  var api = { describe: describe, returnState: returnState };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MaOrderStatus = api;
})(typeof window !== 'undefined' ? window : this);
