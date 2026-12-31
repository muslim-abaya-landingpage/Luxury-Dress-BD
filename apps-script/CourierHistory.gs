/**
 * A customer's delivery record from the shop's OWN courier accounts (the keys already saved for booking parcels), so the
 * "সব কুরিয়ারে চেক করুন" button works without any other service. SmartPOS, when its key is saved, adds the couriers the
 * shop has no account with. SmartPOS is asked only when a person presses the button; the customer payment rule asks
 * Pathao and Steadfast once for a new customer's order (courierRecordForRule_).
 *
 * Steadfast  GET  /fraud_check/score/{phone}: ratios, a volume range ("2", "25+") and merchant reports. The older
 *            /fraud_check/{phone} was retired on 27 Sep 2026 and answers 0 for everybody, so it must not be used.
 *            A wrong key is never retried: ten 401s lock the shop's key for an hour, parcel booking included.
 * Pathao     POST user/success {phone}: counts, or only a rating when Pathao hides the counts.
 *
 * Unknown numbers stay null; they are never shown as 0. Nothing is written to the sheet or the log. An answer is kept in
 * the script cache for six hours under a hash of the phone, because Steadfast allows only a few lookups.
 */
var COURIER_HISTORY_CACHE_S_ = 6 * 60 * 60;

function courierHistoryNum_(v) { return v === '' || v == null || typeof v === 'boolean' || !isFinite(Number(v)) ? null : Number(v); }

function courierHistoryCached_(name, phone, ask) {
  var cache = null, key = '';
  try {
    cache = CacheService.getScriptCache();
    key = 'courier_hist_' + name + '_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, phone));
    var hit = cache.get(key);
    if (hit) return JSON.parse(hit);
  } catch (cacheErr) {}
  var res = ask(phone);
  if (res && res.ok) { try { cache.put(key, JSON.stringify(res), COURIER_HISTORY_CACHE_S_); } catch (putErr) {} }
  return res;
}

function courierHistorySteadfast_(phone) {
  var keys = getSteadfastKeys_();
  if (!keys.apiKey || !keys.secretKey) return { ok: false, off: true, courier: 'Steadfast', message: 'key সেট করা নেই' };
  var code = 0, body = {};
  try {
    var r = UrlFetchApp.fetch('https://portal.packzy.com/api/v1/fraud_check/score/' + phone, {
      method: 'get', muteHttpExceptions: true, headers: { 'Api-Key': keys.apiKey, 'Secret-Key': keys.secretKey, Accept: 'application/json' }
    });
    code = r.getResponseCode();
    body = JSON.parse(r.getContentText() || '{}') || {};
  } catch (err) { if (!code) return { ok: false, courier: 'Steadfast', message: 'সংযোগ করা যায়নি' }; }
  if (code === 429) return { ok: false, code: 429, courier: 'Steadfast', message: 'আজকের চেকের সীমা শেষ' + (courierHistoryNum_(body.limit) ? ' (' + Number(body.limit) + 'টি)' : '') };
  if (code === 401 || code === 403) return { ok: false, code: 401, courier: 'Steadfast', message: 'key গ্রহণ করেনি' };
  var ratio = courierHistoryNum_(body.delivery_ratio), range = String(body.volume_range == null ? '' : body.volume_range).trim().slice(0, 12);
  if (code !== 200 || body.error || !('delivery_ratio' in body || 'volume_range' in body)) return { ok: false, courier: 'Steadfast', message: 'ফল দেয়নি (HTTP ' + code + ')' };
  var done = courierHistoryNum_(body.delivered_count), failed = courierHistoryNum_(body.cancelled_count);
  var cancel = courierHistoryNum_(body.cancellation_ratio);
  var none = range === '0' || (!range && !ratio && !cancel && !done && !failed);
  var total = none ? 0 : done != null && failed != null ? done + failed : /^\d+$/.test(range) ? Number(range) : null;
  return { ok: true, courier: 'Steadfast', total: total, totalText: none || total != null ? '' : range, success: none ? 0 : done, cancelled: none ? 0 : failed,
    successRate: none ? null : ratio, returnRate: none ? null : cancel, reports: courierHistoryNum_(body.total_reports) || 0, rating: '' };
}

function courierHistoryPathao_(phone) {
  var cfg = pathaoProps_();
  if (!cfg.clientId || !cfg.clientSecret || !cfg.username || !cfg.password) return { ok: false, off: true, courier: 'Pathao', message: 'key সেট করা নেই' };
  var code = 0, body = {}, token;
  try { token = pathaoAccessToken_(); } catch (tokenErr) { return { ok: false, code: 401, courier: 'Pathao', message: 'লগইন যাচাই হয়নি' }; }
  var urls = [cfg.baseUrl + '/aladdin/api/v1/user/success', 'https://merchant.pathao.com/api/v1/user/success'];
  for (var i = 0; i < urls.length; i++) {
    code = 0; body = {};
    try {
      var r = UrlFetchApp.fetch(urls[i], { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, payload: JSON.stringify({ phone: phone }) });
      code = r.getResponseCode();
      body = JSON.parse(r.getContentText() || '{}') || {};
    } catch (err) {}
    if (code === 200 && body.data) break;
  }
  var d = body.data;
  if (code !== 200 || !d || typeof d !== 'object') return { ok: false, courier: 'Pathao', message: code ? 'ফল দেয়নি (HTTP ' + code + ')' : 'সংযোগ করা যায়নি' };
  var c = d.customer && typeof d.customer === 'object' ? d.customer : {};
  var rating = String(d.customer_rating || c.rating || '').toLowerCase().trim();
  if (!/^(excellent|good|regular|new|fraud)_customer$/.test(rating)) rating = '';
  var pick = function (names) { for (var k = 0; k < names.length; k++) { var v = courierHistoryNum_(c[names[k]]); if (v == null) v = courierHistoryNum_(d[names[k]]); if (v != null) return v; } return null; };
  var shown = d.show_count !== false;
  var total = shown ? pick(['total_delivery', 'total_deliveries', 'total']) : null, ok = shown ? pick(['successful_delivery', 'successful_deliveries', 'success']) : null;
  if (rating === 'new_customer' && total == null) { total = 0; ok = 0; }
  if (total == null && !rating) return { ok: false, courier: 'Pathao', message: 'এই অ্যাকাউন্টে কাস্টমারের তথ্য দেখায়নি' };
  return { ok: true, courier: 'Pathao', total: total, totalText: '', success: ok, cancelled: total != null && ok != null ? Math.max(0, total - ok) : null,
    successRate: total && ok != null ? Math.round(ok / total * 100) : null, returnRate: null, reports: 0, rating: rating };
}

var COURIER_GOOD_PARCELS_ = 3, COURIER_GOOD_RATE_ = 80;

/** 'good' = at least 3 parcels and 80% delivered (or the courier's own good rating), 'bad', or '' = says too little. */
function courierRecordVerdict_(r) {
  if (!r || !r.ok) return '';
  if (r.rating === 'fraud_customer' || r.reports > 0) return 'bad';
  var n = r.total != null ? r.total : parseInt(String(r.totalText || '').replace(/[^\d].*$/, ''), 10) || 0;
  if (n >= 2 && r.successRate != null && r.successRate < 60) return 'bad';
  if (n >= COURIER_GOOD_PARCELS_ && r.successRate != null) return r.successRate >= COURIER_GOOD_RATE_ ? 'good' : '';
  return n === 0 && r.total === 0 ? '' : /^(excellent|good)_customer$/.test(r.rating || '') ? 'good' : '';
}

function courierRecordText_(r) {
  if (!r.ok) return r.courier + ': ' + r.message;
  if (r.total === 0) return r.courier + ': আগের পার্সেল নেই';
  var n = r.total != null ? r.total : r.totalText;
  var parts = [n ? n + 'টি পার্সেল' : '', r.successRate != null ? Math.round(r.successRate) + '% সফল' : '', r.reports > 0 ? r.reports + 'টি অভিযোগ' : '',
    !n && r.rating ? { excellent_customer: 'খুব ভালো কাস্টমার', good_customer: 'ভালো কাস্টমার', regular_customer: 'নিয়মিত কাস্টমার', new_customer: 'নতুন কাস্টমার', fraud_customer: 'ঝুঁকিপূর্ণ কাস্টমার' }[r.rating] : ''].filter(Boolean);
  return r.courier + ': ' + (parts.join(', ') || 'তথ্য অসম্পূর্ণ');
}

/**
 * One automatic question to one courier. After a failure it rests, because this runs without a person watching: ten
 * refused keys at Steadfast would also stop parcel booking.
 */
function courierHistoryAuto_(name, phone, ask) {
  var props = PropertiesService.getScriptProperties(), key = 'COURIER_AUTO_PAUSE_' + name;
  if (Number(props.getProperty(key)) > Date.now()) return { ok: false, courier: name === 'pathao' ? 'Pathao' : 'Steadfast', message: 'আগের চেক ব্যর্থ হওয়ায় কিছুক্ষণ বিরতি' };
  var r = courierHistoryCached_(name, phone, ask);
  if (!r.ok && !r.off) props.setProperty(key, String(Date.now() + (r.code === 401 ? 6 * 3600000 : r.code === 429 ? 3600000 : 600000)));
  return r;
}

/** For the customer payment rule: Pathao first; Steadfast (few free lookups a day) only when Pathao does not settle it. */
function courierRecordForRule_(phone) {
  var out = { verdict: '', text: '' }, said = [];
  [['pathao', courierHistoryPathao_], ['steadfast', courierHistorySteadfast_]].forEach(function (c) {
    if (out.verdict) return;
    var r;
    try { r = courierHistoryAuto_(c[0], phone, c[1]); } catch (err) { r = { ok: false, courier: c[0] === 'pathao' ? 'Pathao' : 'Steadfast', message: 'দেখা যায়নি' }; }
    out.verdict = courierRecordVerdict_(r);
    said.push(courierRecordText_(r));
  });
  out.text = said.join(' · ');
  return out;
}

/** One answer from every connected courier, in the shape the pages already read (couriers, totals, risk). */
function courierCheckPhone_(phone) {
  var asked = [courierHistoryCached_('steadfast', phone, courierHistorySteadfast_), courierHistoryCached_('pathao', phone, courierHistoryPathao_)];
  var smart = null;
  if (String(PropertiesService.getScriptProperties().getProperty('SMARTPOS_FRAUD_API_KEY') || '').trim()) smart = smartposCheckPhone_(phone);
  var rows = asked.filter(function (a) { return a && a.ok; });
  if (smart && smart.ok) (smart.couriers || []).forEach(function (s) {
    var mine = rows.filter(function (r) { return r.courier === s.courier; })[0];
    if (!mine) rows.push(s);
    else if (mine.total == null && s.total != null) { mine.total = s.total; mine.success = s.success; mine.cancelled = s.cancelled; }
  });
  var problems = asked.filter(function (a) { return a && !a.ok; }).map(function (a) { return a.courier + ': ' + a.message; });
  if (smart && !smart.ok) problems.push('SmartPOS: ' + smart.message);
  if (!rows.length) return { ok: false, error: 'COURIER_CHECK_FAILED', message: 'কোনো কুরিয়ার থেকে তথ্য আসেনি। ' + problems.join(' · ') };

  var counted = rows.every(function (r) { return r.total != null && r.success != null; });
  var sum = function (k) { return rows.reduce(function (t, r) { return t + (Number(r[k]) || 0); }, 0); };
  var total = counted ? sum('total') : null, rates = rows.map(function (r) { return r.successRate; }).filter(function (x) { return x != null; });
  // Without every count a true average is not possible: the lowest courier rate is the careful one to show.
  var rate = counted ? (total ? Math.round(sum('success') / total * 100) : null) : rates.length ? Math.min.apply(null, rates) : null;
  var reports = sum('reports'), ratings = rows.map(function (r) { return r.rating || ''; });
  var risk = rate != null ? (rate >= 80 ? 'low' : rate >= 50 ? 'medium' : 'high') : total === 0 && !problems.length ? 'new' : 'unknown';
  if (risk === 'unknown' && ratings.some(function (x) { return /^(excellent|good)_/.test(x); })) risk = 'low';
  if (reports > 0 && risk !== 'high') risk = 'medium';
  if (ratings.indexOf('fraud_customer') !== -1) risk = 'high';
  return { ok: true, provider: rows.map(function (r) { return r.courier; }).join(', '), score: null, risk: risk,
    totalParcel: total, successParcel: counted ? sum('success') : null, cancelParcel: counted ? sum('cancelled') : null, successRate: rate, lowestRate: !counted && rates.length > 1,
    couriers: rows, reports: reports, problems: problems, communityReports: smart && smart.ok ? smart.communityReports : 0,
    dailyUsage: smart && smart.ok ? smart.dailyUsage : null, checkedAt: new Date().toISOString() };
}
