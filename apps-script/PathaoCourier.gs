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

function pathaoIssueToken_() {
  var cfg = pathaoProps_();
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
  var props = PropertiesService.getScriptProperties();
  props.setProperty('PATHAO_ACCESS_TOKEN', token);
  props.setProperty('PATHAO_TOKEN_EXPIRES_AT', String(Date.now() + Math.max(300, expires - 120) * 1000));
  return { ok: true, token: token };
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
    recipient_phone: String(order.recipientPhone || order.phone || '').replace(/\D/g, '').slice(-15),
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
  if (!result.ok) return { ok: false, error: 'PATHAO_ORDER_FAILED', status: result.status, message: 'Pathao order তৈরি হয়নি (HTTP ' + result.status + ')।' };
  return { ok: true, response: result.body, consignmentId: result.body.data && (result.body.data.consignment_id || result.body.data.consignmentId) };
}

function pathaoTrackOrder_(identifier) {
  var cfg = pathaoProps_();
  var id = encodeURIComponent(String(identifier || '').trim());
  if (!id) return { ok: false, error: 'MISSING_IDENTIFIER' };
  var template = cfg.trackTemplate || '/aladdin/api/v1/orders/{id}';
  var result = pathaoApiRequest_('get', template.replace('{id}', id), null);
  return result.ok ? { ok: true, response: result.body } : { ok: false, status: result.status, error: 'PATHAO_TRACK_FAILED' };
}
