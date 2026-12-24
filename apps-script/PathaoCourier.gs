/**
 * Pathao Courier adapter.
 * Credentials must live in Apps Script Script Properties; never return or log them.
 * Required properties: PATHAO_CLIENT_ID, PATHAO_CLIENT_SECRET, PATHAO_USERNAME,
 * PATHAO_PASSWORD, PATHAO_STORE_ID. Optional: PATHAO_BASE_URL,
 * PATHAO_TRACK_URL_TEMPLATE.
 */
var PATHAO_DEFAULT_BASE_URL_ = 'https://api-hermes.pathao.com';

function pathaoProps_() {
  var p = PropertiesService.getScriptProperties();
  return {
    clientId: String(p.getProperty('PATHAO_CLIENT_ID') || '').trim(),
    clientSecret: String(p.getProperty('PATHAO_CLIENT_SECRET') || '').trim(),
    username: String(p.getProperty('PATHAO_USERNAME') || '').trim(),
    password: String(p.getProperty('PATHAO_PASSWORD') || '').trim(),
    storeId: String(p.getProperty('PATHAO_STORE_ID') || '').trim(),
    baseUrl: String(p.getProperty('PATHAO_BASE_URL') || PATHAO_DEFAULT_BASE_URL_).trim().replace(/\/+$/, ''),
    trackTemplate: String(p.getProperty('PATHAO_TRACK_URL_TEMPLATE') || '').trim()
  };
}

function pathaoIssueToken_(candidate) {
  var cfg = candidate || pathaoProps_();
  if (!cfg.clientId || !cfg.clientSecret || !cfg.username || !cfg.password || !cfg.storeId) {
    return { ok: false, message: 'Pathao credentials বা PATHAO_STORE_ID সেট করা নেই।' };
  }
  var response;
  try {
    response = UrlFetchApp.fetch(cfg.baseUrl + '/aladdin/api/v1/issue-token', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, username: cfg.username, password: cfg.password, grant_type: 'password' })
    });
  } catch (err) {
    return { ok: false, message: 'Pathao token endpoint-এ পৌঁছানো যায়নি।' };
  }
  var body = {};
  try { body = JSON.parse(response.getContentText() || '{}'); } catch (parseErr) {}
  var token = String(body.access_token || '').trim();
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || !token) {
    return { ok: false, message: 'Pathao credentials যাচাই হয়নি (HTTP ' + response.getResponseCode() + ')।' };
  }
  var expires = Number(body.expires_in || 86400);
  var expiresAt = String(Date.now() + Math.max(300, expires - 120) * 1000);
  // Credentials still being checked (Setup form) are not saved here, and neither is their token.
  if (!candidate) pathaoStoreToken_(token, expiresAt);
  return { ok: true, token: token, expiresAt: expiresAt };
}

function pathaoStoreToken_(token, expiresAt) {
  var props = PropertiesService.getScriptProperties();
  props.setProperty('PATHAO_ACCESS_TOKEN', token);
  props.setProperty('PATHAO_TOKEN_EXPIRES_AT', expiresAt);
}

/**
 * Admin → Setup form (owner only). Checks the login and the Store ID with Pathao first; nothing is saved
 * unless both are right. No order is created and no secret is returned.
 */
function savePathaoConfig_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  function field(name) { return String(param_(e, name) || '').trim(); }
  var cfg = { clientId: field('ClientId'), clientSecret: field('ClientSecret'), username: field('Username'),
    password: field('Password'), storeId: field('StoreId'), baseUrl: pathaoProps_().baseUrl };
  if (!cfg.clientId || !cfg.clientSecret || !cfg.username || !cfg.password || !/^\d{1,12}$/.test(cfg.storeId) ||
      [cfg.clientId, cfg.clientSecret, cfg.username, cfg.password].some(function (x) { return x.length > 512; })) {
    return { ok: false, error: 'INVALID_PATHAO_CONFIG', message: 'পাঁচটি ঘরই পূরণ করুন; Store ID শুধু সংখ্যা হবে।' };
  }
  var issued = pathaoIssueToken_(cfg);
  if (!issued.ok) return { ok: false, error: 'PATHAO_LOGIN_FAILED', message: issued.message + ' কিছু সংরক্ষণ করা হয়নি।' };
  var stores = null;
  try {
    var res = UrlFetchApp.fetch(cfg.baseUrl + '/aladdin/api/v1/stores', {
      method: 'get', headers: { Authorization: 'Bearer ' + issued.token }, muteHttpExceptions: true });
    var body = JSON.parse(res.getContentText() || '{}');
    if (res.getResponseCode() === 200 && body.data && Array.isArray(body.data.data)) stores = body.data;
  } catch (err) {}
  if (!stores) return { ok: false, error: 'PATHAO_STORES_FAILED', message: 'Pathao-র স্টোর তালিকা পাওয়া যায়নি, তাই Store ID যাচাই হয়নি। কিছু সংরক্ষণ করা হয়নি; একটু পরে আবার চেষ্টা করুন।' };
  var store = stores.data.filter(function (s) { return String(s.store_id) === cfg.storeId; })[0];
  // More than one page of stores: the ID may be on a later page, so only a complete list can reject it.
  if (!store && !(Number(stores.last_page) > 1)) {
    return { ok: false, error: 'PATHAO_STORE_NOT_FOUND', message: 'এই Store ID আপনার Pathao অ্যাকাউন্টে নেই। কিছু সংরক্ষণ করা হয়নি।' };
  }
  var props = PropertiesService.getScriptProperties();
  props.setProperty('PATHAO_CLIENT_ID', cfg.clientId);
  props.setProperty('PATHAO_CLIENT_SECRET', cfg.clientSecret);
  props.setProperty('PATHAO_USERNAME', cfg.username);
  props.setProperty('PATHAO_PASSWORD', cfg.password);
  props.setProperty('PATHAO_STORE_ID', cfg.storeId);
  pathaoStoreToken_(issued.token, issued.expiresAt);
  return { ok: true, message: 'Pathao যুক্ত হয়েছে' + (store && store.store_name ? ' · স্টোর: ' + String(store.store_name).slice(0, 80) : '') + '। কোনো অর্ডার তৈরি করা হয়নি।' };
}

function pathaoAccessToken_() {
  var props = PropertiesService.getScriptProperties();
  var token = String(props.getProperty('PATHAO_ACCESS_TOKEN') || '').trim();
  var expiresAt = Number(props.getProperty('PATHAO_TOKEN_EXPIRES_AT') || 0);
  if (token && expiresAt > Date.now() + 60000) return token;
  var issued = pathaoIssueToken_();
  if (!issued.ok) throw new Error(issued.message);
  return issued.token;
}

function pathaoApiRequest_(method, path, payload) {
  var cfg = pathaoProps_();
  var token = pathaoAccessToken_();
  var options = { method: method, headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
  if (payload != null) { options.contentType = 'application/json'; options.payload = JSON.stringify(payload); }
  var response = UrlFetchApp.fetch(cfg.baseUrl + path, options);
  var body = {};
  try { body = JSON.parse(response.getContentText() || '{}'); } catch (parseErr) { body.raw = response.getContentText(); }
  if (response.getResponseCode() === 401) {
    PropertiesService.getScriptProperties().deleteProperty('PATHAO_ACCESS_TOKEN');
    PropertiesService.getScriptProperties().deleteProperty('PATHAO_TOKEN_EXPIRES_AT');
  }
  return { ok: response.getResponseCode() >= 200 && response.getResponseCode() < 300, status: response.getResponseCode(), body: body };
}

function pathaoCreateOrder_(order) {
  var cfg = pathaoProps_();
  var payload = {
    store_id: Number(cfg.storeId), merchant_order_id: String(order.merchantOrderId || order.orderId || '').slice(0, 100),
    recipient_name: String(order.recipientName || order.name || '').slice(0, 100),
    recipient_phone: pathaoLocalPhone_(order.recipientPhone || order.phone),
    recipient_address: String(order.recipientAddress || order.address || '').slice(0, 250),
    delivery_type: Number(order.deliveryType || 48), item_type: Number(order.itemType || 2),
    special_instruction: String(order.specialInstruction || '').slice(0, 250), item_quantity: Number(order.itemQuantity || 1),
    item_weight: Number(order.itemWeight || 0.5), amount_to_collect: Number(order.amountToCollect || order.total || 0),
    item_description: String(order.itemDescription || '').slice(0, 250)
  };
  if (!payload.merchant_order_id || !payload.recipient_name || payload.recipient_phone.length < 10 || !payload.recipient_address) {
    return { ok: false, error: 'INVALID_PATHAO_ORDER', message: 'Pathao order-এর merchant ID, নাম, ফোন ও ঠিকানা লাগবে।' };
  }
  var result = pathaoApiRequest_('post', '/aladdin/api/v1/orders', payload);
  if (!result.ok) return { ok: false, error: 'PATHAO_ORDER_FAILED', status: result.status, message: 'Pathao order তৈরি হয়নি (HTTP ' + result.status + ')। ' + pathaoErrorText_(result.body) };
  return { ok: true, response: result.body, consignmentId: result.body.data && (result.body.data.consignment_id || result.body.data.consignmentId) };
}

function pathaoTrackOrder_(identifier) {
  var cfg = pathaoProps_();
  var id = encodeURIComponent(String(identifier || '').trim());
  if (!id) return { ok: false, error: 'MISSING_IDENTIFIER' };
  var template = cfg.trackTemplate || '/aladdin/api/v1/orders/{id}/info';
  var result = pathaoApiRequest_('get', template.replace('{id}', id), null);
  return result.ok ? { ok: true, response: result.body } : { ok: false, status: result.status, error: 'PATHAO_TRACK_FAILED' };
}

// Pathao wants the 11-digit local number (01XXXXXXXXX).
function pathaoLocalPhone_(phone) {
  var d = String(phone || '').replace(/\D/g, '');
  if (d.indexOf('880') === 0) d = d.slice(2);
  if (d.length === 10 && d.charAt(0) === '1') d = '0' + d;
  return d.slice(-11);
}

// Pathao's own reason (validation messages), without echoing anything secret.
function pathaoErrorText_(body) {
  if (!body) return '';
  var parts = [];
  if (body.message) parts.push(String(body.message));
  if (body.errors && typeof body.errors === 'object') {
    Object.keys(body.errors).forEach(function (k) {
      var v = body.errors[k];
      parts.push(k + ': ' + (Array.isArray(v) ? v.join(', ') : String(v)));
    });
  }
  return parts.join(' · ').slice(0, 300);
}

/**
 * Pathao's order status label → the courier-status words the order sheet already uses for Steadfast
 * (delivered, partial_delivered, cancelled, in_review/pending, hold), so the rest of the panel —
 * order status, stock, returns — works the same for both couriers.
 */
function pathaoStatusToCourierStatus_(label) {
  var s = String(label || '').toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (!s) return '';
  if (s.indexOf('partial') !== -1) return 'partial_delivered';
  if (s.indexOf('return') !== -1 || s.indexOf('cancel') !== -1) return 'cancelled';
  // Only the finished word counts: "Assigned for Delivery" / "Out for Delivery" are still on the way.
  if (/\bdelivered\b/.test(s) && !/\b(not|un)\s*delivered\b/.test(s)) return 'delivered';
  if (s.indexOf('hold') !== -1 || s.indexOf('fail') !== -1) return 'hold';
  return 'pending';
}

function pathaoOrderStatus_(consignmentId) {
  var res = pathaoTrackOrder_(consignmentId);
  if (!res.ok) return { ok: false, reason: res.error || 'PATHAO_TRACK_FAILED' };
  var data = (res.response && res.response.data) || {};
  var label = data.order_status_slug || data.order_status || '';
  return { ok: !!label, label: String(label), courierStatus: pathaoStatusToCourierStatus_(label) };
}
