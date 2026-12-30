/**
 * SmartPOS Fraud Checker integration.
 * API keys live only in Script Properties; customer phones/results are not logged or persisted.
 * A staff member must explicitly click the check button for one ready order.
 */
var SMARTPOS_API_BASE_ = 'https://fraudchecker.smartposbd.com/api/v1';
var SMARTPOS_SITE_DOMAIN_ = 'muslimabaya.com';
var SMARTPOS_FREE_DAILY_LIMIT_ = 20;
var SMARTPOS_DAILY_COUNT_PROP_ = 'SMARTPOS_DAILY_CHECK_COUNT';
var SMARTPOS_DAILY_DATE_PROP_ = 'SMARTPOS_DAILY_CHECK_DATE';

function smartposFetch_(method, path, apiKey, phone) {
  var options = {
    method: String(method || 'get').toLowerCase(),
    headers: {
      'X-API-KEY': apiKey,
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'X-Domain': SMARTPOS_SITE_DOMAIN_,
      'Origin': 'https://' + SMARTPOS_SITE_DOMAIN_,
      'Referer': 'https://' + SMARTPOS_SITE_DOMAIN_ + '/admin-setup'
    },
    muteHttpExceptions: true,
    followRedirects: false
  };
  if (phone) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify({ phone: phone });
  }
  var response = UrlFetchApp.fetch(SMARTPOS_API_BASE_ + path, options);
  var body = {};
  try { body = JSON.parse(response.getContentText() || '{}'); } catch (parseErr) {}
  return { code: response.getResponseCode(), body: body };
}

function saveSmartPosFraudApiKey_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var apiKey = String(param_(e, 'ApiKey') || '').trim();
  if (apiKey.length < 20 || apiKey.length > 512 || /\s/.test(apiKey)) {
    return { ok: false, error: 'INVALID_SMARTPOS_KEY', message: 'SmartPOS API key-টি সম্পূর্ণ পেস্ট করুন; ফাঁকা স্থান রাখা যাবে না।' };
  }
  try {
    // Quota request verifies the credential without sending any customer phone number.
    var check = smartposFetch_('get', '/quota', apiKey, '');
    if (check.code !== 200 || !check.body || check.body.status !== 'success' || check.body.error) {
      return { ok: false, error: 'SMARTPOS_KEY_INVALID', message: 'SmartPOS API key যাচাই হয়নি। SmartPOS dashboard-এ key সক্রিয় কি না দেখুন; ভুল/পুরোনো key সংরক্ষণ করা হয়নি।' };
    }
    var props = PropertiesService.getScriptProperties();
    props.setProperty('SMARTPOS_FRAUD_API_KEY', apiKey);
    props.setProperty('SMARTPOS_FRAUD_VERIFIED_AT', new Date().toISOString());
    var quota = check.body.data || {};
    return {
      ok: true,
      message: 'SmartPOS API key যাচাই করে Apps Script-এ নিরাপদে সংরক্ষণ হয়েছে; কোনো customer phone পাঠানো হয়নি।',
      quota: smartposQuotaSummary_(quota)
    };
  } catch (err) {
    return { ok: false, error: 'SMARTPOS_VERIFY_FAILED', message: 'SmartPOS-এ key যাচাই করা যায়নি; key সংরক্ষণ হয়নি। নেটওয়ার্ক বা API key যাচাই করে আবার চেষ্টা করুন।' };
  }
}

function smartposQuotaSummary_(quota) {
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  return {
    used: num(quota.used != null ? quota.used : quota.searches_used),
    remaining: num(quota.remaining != null ? quota.remaining : quota.searches_remaining),
    limit: num(quota.limit != null ? quota.limit : (quota.daily_limit != null ? quota.daily_limit : quota.total)),
    resetsAt: typeof quota.resets_at === 'string' ? quota.resets_at.slice(0, 40) : ''
  };
}

function smartposDailyUsage_(props) {
  var today = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd');
  var savedDate = String(props.getProperty(SMARTPOS_DAILY_DATE_PROP_) || '');
  var count = savedDate === today ? Math.max(0, Math.floor(Number(props.getProperty(SMARTPOS_DAILY_COUNT_PROP_)) || 0)) : 0;
  return {
    date: today,
    count: count,
    freePlanLimit: SMARTPOS_FREE_DAILY_LIMIT_,
    remainingEstimate: Math.max(0, SMARTPOS_FREE_DAILY_LIMIT_ - count),
    resetsAt: today + ' 00:00 Asia/Dhaka'
  };
}

function smartposRecordDailyAttempt_() {
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var usage = smartposDailyUsage_(props);
    usage.count++;
    usage.remainingEstimate = Math.max(0, usage.freePlanLimit - usage.count);
    props.setProperty(SMARTPOS_DAILY_DATE_PROP_, usage.date);
    props.setProperty(SMARTPOS_DAILY_COUNT_PROP_, String(usage.count));
    return usage;
  } finally {
    lock.releaseLock();
  }
}

function getSmartPosQuotaStatus_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var props = PropertiesService.getScriptProperties();
  var dailyUsage = smartposDailyUsage_(props);
  var apiKey = String(props.getProperty('SMARTPOS_FRAUD_API_KEY') || '').trim();
  if (!apiKey) return { ok: true, configured: false, providerOk: false, dailyUsage: dailyUsage, quota: null, message: 'API key সংরক্ষণ করা নেই।' };
  try {
    var response = smartposFetch_('get', '/quota', apiKey, '');
    if (response.code !== 200 || !response.body || response.body.status !== 'success' || response.body.error) {
      return { ok: true, configured: true, providerOk: false, dailyUsage: dailyUsage, quota: null, message: 'SmartPOS account quota এখন পড়া যায়নি; key, সংযোগ বা provider status যাচাই করুন।' };
    }
    return {
      ok: true,
      configured: true,
      providerOk: true,
      dailyUsage: dailyUsage,
      quota: smartposQuotaSummary_(response.body.data || {}),
      checkedAt: Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd HH:mm:ss'),
      message: 'SmartPOS account quota হালনাগাদ হয়েছে।'
    };
  } catch (err) {
    return { ok: true, configured: true, providerOk: false, dailyUsage: dailyUsage, quota: null, message: 'SmartPOS account quota-তে সংযোগ করা যায়নি; পরে আবার চেষ্টা করুন।' };
  }
}

function smartposPhone_(value) {
  var bn = '০১২৩৪৫৬৭৮৯';
  var digits = String(value == null ? '' : value).replace(/[০-৯]/g, function (d) { return String(bn.indexOf(d)); }).replace(/\D/g, '');
  if (digits.indexOf('00880') === 0) digits = digits.slice(2);
  if (digits.indexOf('8801') === 0 && digits.length === 13) digits = '0' + digits.slice(3);
  else if (digits.length === 10 && digits.charAt(0) === '1') digits = '0' + digits;
  return /^01\d{9}$/.test(digits) ? digits : '';
}

function smartposNumber_(data, keys) {
  for (var i = 0; i < keys.length; i++) {
    var value = data && data[keys[i]];
    if (value !== '' && value != null && isFinite(Number(value))) return Number(value);
  }
  return null;
}

function smartposRiskLabel_(data) {
  var raw = String(data && (data.risk_level || data.risk || data.risk_status || data.status || '') || '').toLowerCase().trim();
  if (/^(high|medium|low|new|unknown)$/.test(raw)) return raw;
  if (raw.indexOf('high') !== -1) return 'high';
  if (raw.indexOf('moderate') !== -1 || raw.indexOf('medium') !== -1) return 'medium';
  if (raw.indexOf('safe') !== -1 || raw.indexOf('low') !== -1) return 'low';
  if (raw.indexOf('new') !== -1) return 'new';
  return 'unknown';
}

function smartposCourierMetrics_(data) {
  var source = data && (data.response || data.couriers || data.courier_data || data.courier_stats || data.courier_breakdown);
  if (!source) return [];
  var rows = Array.isArray(source) ? source : Object.keys(source).map(function (name) {
    var row = source[name] && typeof source[name] === 'object' ? source[name] : {};
    row = Object.assign({}, row, { courier: row.courier || row.name || name });
    return row;
  });
  var allowedNames = { steadfast: 'Steadfast', pathao: 'Pathao', redx: 'RedX', paperfly: 'Paperfly', carrybee: 'CarryBee', sundarban: 'Sundarban', ecourier: 'eCourier', 'e-courier': 'eCourier', 'delivery tiger': 'Delivery Tiger' };
  return rows.slice(0, 8).map(function (row) {
    if (!row || typeof row !== 'object') return null;
    var rawName = String(row.courier || row.name || row.provider || '').toLowerCase().trim();
    var name = allowedNames[rawName];
    if (!name) return null;
    var metrics = row.data && typeof row.data === 'object' ? row.data : row;
    return {
      courier: name,
      total: smartposNumber_(metrics, ['total_parcel', 'total', 'total_orders']),
      success: smartposNumber_(metrics, ['success_parcel', 'success', 'delivered', 'delivered_parcel']),
      cancelled: smartposNumber_(metrics, ['cancel_parcel', 'cancelled', 'cancelled_parcel', 'returned']),
      successRate: smartposNumber_(metrics, ['success_rate', 'successRate', 'delivery_rate', 'deliveredPercentage']),
      returnRate: smartposNumber_(metrics, ['returnPercentage'])
    };
  }).filter(Boolean);
}

function checkSmartPosFraudForOrder_(e) {
  var orderRes = adminOrderGet_(e);
  if (!orderRes || !orderRes.ok || !orderRes.order) return orderRes || { ok: false, error: 'NOT_FOUND', message: 'অর্ডার পাওয়া যায়নি।' };
  var order = orderRes.order;
  var courierState = String(order.courierStatus || '').toLowerCase();
  if (!/^(confirmed|processing)$/i.test(String(order.status || '')) || order.tracking || order.consignmentId || order.blocked || /in_review|shipped|transit|deliver|return|cancel|fake/i.test(courierState)) {
    return { ok: false, error: 'ORDER_NOT_READY', message: 'শুধু Confirmed/Processing, ব্লকলিস্টে নেই এবং এখনো কুরিয়ারে না-পাঠানো অর্ডার যাচাই করা যাবে।' };
  }
  var phone = smartposPhone_(order.phone);
  if (!phone) return { ok: false, error: 'INVALID_ORDER_PHONE', message: 'অর্ডারের ফোন নম্বরটি যাচাইয়ের উপযোগী নয়; কোনো নম্বর কুরিয়ারে পাঠানো হয়নি।' };
  var result = typeof courierCheckPhone_ === 'function' ? courierCheckPhone_(phone) : smartposCheckPhone_(phone); // CourierHistory.gs
  if (result.ok) result.orderId = String(order.orderId || '');
  return result;
}

/**
 * Courier history for one phone typed on the Add order page, before any order exists.
 * Any signed-in admin/staff may run it; a person must click the button each time (no auto lookups),
 * so the free daily quota is spent only when someone asks.
 */
function checkSmartPosFraudForPhone_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var phone = smartposPhone_(param_(e, 'Phone'));
  if (!phone) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন; কোনো নম্বর কুরিয়ারে পাঠানো হয়নি।' };
  return typeof courierCheckPhone_ === 'function' ? courierCheckPhone_(phone) : smartposCheckPhone_(phone); // CourierHistory.gs
}

/** Shared SmartPOS lookup for one already-normalised phone. */
function smartposCheckPhone_(phone) {
  var apiKey = String(PropertiesService.getScriptProperties().getProperty('SMARTPOS_FRAUD_API_KEY') || '').trim();
  if (!apiKey) return { ok: false, error: 'SMARTPOS_NOT_CONFIGURED', message: 'SmartPOS API key সেট করা নেই। Setup & Status-এ key যাচাই করে Save করুন।' };
  try {
    // Count this integration's request attempt before the network call; it contains no customer data.
    var dailyUsage = smartposRecordDailyAttempt_();
    var response = smartposFetch_('post', '/fraud-check', apiKey, phone);
    if (response.code !== 200 || !response.body || !response.body.status || response.body.error) {
      return { ok: false, error: 'SMARTPOS_CHECK_FAILED', message: 'SmartPOS এই মুহূর্তে যাচাইয়ের ফল দেয়নি। API key, quota ও সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।' };
    }
    var data = response.body;
    var score = smartposNumber_(data, ['score', 'fraud_score', 'risk_score']);
    var risk = smartposRiskLabel_(data);
    if (risk === 'unknown' && score != null) risk = score >= 80 ? 'low' : score >= 50 ? 'medium' : 'high';
    return {
      ok: true,
      provider: 'SmartPOS',
      dailyUsage: dailyUsage,
      score: score,
      risk: risk,
      totalParcel: smartposNumber_(data, ['total_parcel', 'total']),
      successParcel: smartposNumber_(data, ['success_parcel', 'success']),
      cancelParcel: smartposNumber_(data, ['cancel_parcel', 'cancelled', 'cancel']),
      successRate: smartposNumber_(data, ['success_rate', 'successRate']),
      couriers: smartposCourierMetrics_(data),
      communityReports: Array.isArray(data.community_reports) ? data.community_reports.length : 0,
      unresolvedReports: smartposNumber_(data, ['unresolved_reports']),
      checkedAt: new Date().toISOString()
    };
  } catch (err) {
    // Do not log or echo the customer phone, API key, request body, or provider response.
    return { ok: false, error: 'SMARTPOS_CHECK_FAILED', message: 'SmartPOS-এ সংযোগ করা যায়নি। পরে আবার চেষ্টা করুন।' };
  }
}
