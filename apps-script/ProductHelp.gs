/**
 * Messenger sales answers: what most customers ask right after seeing an ad ("বোরকা এর দাম কি?", "নতুন ডিজাইন আছে কি?",
 * a photo + "price", "কটন?", "সাইজ কত") gets product cards with photo, price, fabric and size at once, and then one
 * short question. Prices, sizes and stock come only from the published catalog, never from a guess.
 * Called from msgrBuildSmartReply_ (WhatsAppCatalogBot.gs) and messengerWebhook_ (Code.gs).
 *
 * Also keeps the "BotHealth" tab: one row per Page with the token state and the reason the last automatic answer
 * was refused, so a silent bot is noticed. No token and no customer data is ever written there.
 */
var PH_MAX_CARDS_ = 8;                 // Messenger allows 10 cards in one message
var PH_CARDS_SECONDS_ = 600;           // the same set of cards is not sent twice within this time
var PH_ALERT_SECONDS_ = 900;           // photo alerts to the owner: at most one in this time
var PH_HEALTH_SHEET_ = 'BotHealth';

// words → catalog categories
var PH_CATEGORIES_ = [
  ['বোরকা|বোরখা|বুরকা|বুরখা|আবায়া|আবায়া|\\bbork(h)?a|\\bburk(h)?a|\\bburqa|\\babaya', ['abaya', 'embroidery', 'cover-up']],
  ['থ্রি ?-?পিস|\\bthree ?-?piece|\\b3 ?-?piece', ['three-piece-dress']],
  ['টু ?-?পিস|\\btwo ?-?piece|\\b2 ?-?piece|ড্রেস|জামা|কামিজ|\\bdress|\\bkam[ei][ez]z?|\\bjama\\b', ['premium-two-piece', 'three-piece-dress']],
  ['কুর্তি|টপস|\\bkurti|\\btops\\b', ['tops-kurti']],
  ['পাঞ্জাবি|পাঞ্জাবী|\\bpanjabi|\\bpunjabi', ['panjabi']],
  ['হিজাব|খিমার|\\bhijab|\\bkhimar', ['hijab', 'cover-up']],
  ['কাফতান|\\bkaftan', ['kaftan']]
];
var PH_PICTURE_WORDS_ = 'ছবি|পিক|দেখান|দেখাও|দেখতে চাই|\\bpic|\\bphoto|\\bpicture|\\bdekhan|\\bdekhao|\\bchobi';
var PH_FABRIC_WORDS_ = 'কাপড়|কাপড়|কাপর|ফেব্রিক|সুতি|সুতির|কটন|মেটেরিয়াল|ম্যাটেরিয়াল|কোয়ালিটি|\\bfabric|\\bkapor|\\bsuti|\\bcotton|\\bmaterial|\\bquality';
var PH_SIZE_WORDS_ = 'সাইজ|মাপ|লম্বা|(^|\\s)লং(\\s|$)|বডি|\\bsize|\\blong\\b|\\bbody\\b|\\blength';
// "I'll take it", "is it available", "other colours": about a design, without naming it.
var PH_BUY_WORDS_ = 'নিব|নিবো|নেব|নিতে চাই|লাগবে|কালার|(^|\\s)রঙ|\\bnibo|\\bnebo|\\blagbe|\\bavailable|\\bcolou?r|\\bhow much|\\bin stock';
var PH_OTHER_WORDS_ = 'আরো|আরও|অন্য|নতুন|\\bother|\\bmore\\b|\\bnew\\b|\\bonno|\\baro\\b';
// Words of ordinary questions that never name one design.
var PH_FILLER_ = ' এর এটা এটার এইটা এইটার এগুলো এগুলোর এইগুলো সেই যেই গুলো গুলোর আপু ভাই ভাইয়া দাম কত কতো প্রাইস প্রাইজ মূল্য টাকা কি কী আছে আছেকি আপনার আপনাদের স্টোরে পেজ পেজে নতুন সব ' +
  'ডিজাইন কালেকশন ছবি পিক দেন দিন দেখান দেখাও জানতে চাই চাইছি চায় আমি করে নিব নিবো নেব লাগবে কাপড় কাপড় কাপর ফেব্রিক সুতি সুতির কটন মেটেরিয়াল কোয়ালিটি কেমন সাইজ মাপ লম্বা লং বডি হবে পাওয়া যাবে ভিতর তো না ' +
  'আরো আরও অন্য কালার রঙ রং বোরকা বোরখা বুরকা বুরখা আবায়া আবায়া টু-পিস টুপিস থ্রি-পিস থ্রিপিস পিস টু থ্রি সেট ড্রেস জামা কামিজ কুর্তি টপস হিজাব পাঞ্জাবি পাঞ্জাবী ' +
  'price prices koto dam rate how much is it this ata eta eita ei er ta taka apu vai bhai ki ache nibo lagbe pic pics photo den din dekhan new design collection available still ' +
  'fabric kapor suti cotton material quality size long body length borka borkha burka burkha burqa abaya abayas dress kamiz kameez kurti tops hijab panjabi two three piece set colour color onno aro pp hi hello ok ';

function phFold_(text) { return String(text || '').normalize('NFC').toLowerCase(); }

/** Words of the message that can name one design ("butterfly", "কালো"), without question words and category names. */
function phNameWords_(rawText) {
  var filler = phFold_(PH_FILLER_);
  return waQueryTokens_(phFold_(rawText).replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' '))
    .filter(function (t) { return t.length >= 3 && !/^[\d০-৯]+$/.test(t) && filler.indexOf(' ' + t + ' ') === -1; });
}

function phCategories_(rawText) {
  var t = custNorm_(rawText);
  for (var i = 0; i < PH_CATEGORIES_.length; i++) if (custHas_(t, PH_CATEGORIES_[i][0])) return PH_CATEGORIES_[i][1];
  return [];
}

/** Products a customer can order now. "… - Back" / "- Side" entries are other photos of the same design. */
function phAvailable_(products) {
  var live = {};
  try { live = liveStockOverrides_(); } catch (e) {}
  return (products || []).filter(function (p) {
    if (!p || !p.id || !(Number(p.price) > 0 || p.priceByType)) return false;
    if (/\s-\s*(back|side|detail|front)\s*$/i.test(p.name)) return false;
    if (Object.prototype.hasOwnProperty.call(live, p.id)) return live[p.id] === true;
    return !(p.stock === 0 || p.stock === '0');
  });
}

/** Cards for a general question: the asked categories in order, else some of the most asked ones. */
function phBrowse_(products, categories) {
  if (categories.length) {
    var out = [];
    categories.forEach(function (c) { products.forEach(function (p) { if (p.category === c) out.push(p); }); });
    return out.slice(0, PH_MAX_CARDS_);
  }
  var of = function (c, n) { return products.filter(function (p) { return p.category === c; }).slice(0, n); };
  return of('abaya', 4).concat(of('premium-two-piece', 4)).slice(0, PH_MAX_CARDS_);
}

function phFind_(products, id) {
  return products.filter(function (p) { return p.id === id; })[0] || null;
}

function phSizes_(p) {
  var s = (p.sizes || []).map(String);
  var plain = s.length > 2 && s.every(function (x) { return /^\d+$/.test(x); });
  return plain ? s[0] + '-' + s[s.length - 1] : s.join(', ');
}

/** ৳799 - ৳1350, without the price of the hijab alone, which would make a set look cheaper than it is. */
function phCardPrice_(p) {
  var v = p.priceByType ? Object.keys(p.priceByType).filter(function (k) { return !/^\s*hijab/i.test(k); }).map(function (k) { return Number(p.priceByType[k]); }).filter(function (n) { return n > 0; }) : [];
  if (!v.length) return waFormatPrice_(p).replace(' (টাইপভেদে)', '');
  var min = Math.min.apply(null, v), max = Math.max.apply(null, v);
  return min === max ? '৳' + min : '৳' + min + ' - ৳' + max;
}

/** Card subtitles hold 80 characters. */
function phCardLine_(p) {
  return [phCardPrice_(p), p.fabric || '', phSizes_(p) ? 'সাইজ ' + phSizes_(p) : ''].filter(Boolean).join(' · ');
}

function phImage_(p) {
  if (!p.image) return '';
  var url = /^https?:\/\//i.test(p.image) ? p.image : 'https://muslimabaya.com' + (p.image.charAt(0) === '/' ? '' : '/') + p.image;
  return encodeURI(decodeURI(url));
}

/** Everything a buyer asks about one design, ending in one easy question. */
function phDetailText_(p) {
  var prices = p.priceByType ? Object.keys(p.priceByType).filter(function (k) { return Number(p.priceByType[k]) > 0; }) : [];
  var d = opsDeliverySettings_();
  return '🛍️ ' + p.name +
    (prices.length ? '\n💰 দাম:\n' + prices.map(function (k) { return '• ' + k + ': ৳' + p.priceByType[k]; }).join('\n') : '\n💰 দাম: ' + waFormatPrice_(p)) +
    (p.fabric ? '\n🧵 কাপড়: ' + p.fabric : '') +
    ((p.sizes || []).length ? '\n📏 সাইজ: ' + p.sizes.join(', ') : '') +
    '\n🚚 ডেলিভারি: ঢাকা ৳' + d.dhaka + ', ঢাকার বাইরে ৳' + d.outside + '\n💵 পণ্য হাতে পেয়ে টাকা দেবেন' +
    '\n\nআপনার কোন সাইজ লাগবে? 🌸\nঅর্ডার করতে নাম, মোবাইল নম্বর, ঠিকানা ও সাইজ এখানেই লিখে দিন, অথবা: ' + waProductUrl_(p);
}

/** Up to 10 products side by side: photo, price · fabric · size, "অর্ডার করুন" and "দাম ও সাইজ". */
function phSendCards_(pageId, psid, products) {
  var build = function (withPhotos) {
    return products.map(function (p) {
      var url = waProductUrl_(p);
      var el = { title: String(p.name).slice(0, 80), subtitle: phCardLine_(p).slice(0, 80), default_action: { type: 'web_url', url: url },
        buttons: [{ type: 'postback', title: 'দাম ও সাইজ', payload: 'prod_' + p.id }, { type: 'web_url', url: url, title: 'অর্ডার করুন' }] };
      if (withPhotos && phImage_(p)) el.image_url = phImage_(p);
      return el;
    });
  };
  var message = function (elements) {
    return { metadata: 'ma_bot', attachment: { type: 'template', payload: { template_type: 'generic', elements: elements } } };
  };
  var sent = msgrPostMessage_(pageId, psid, message(build(true)));
  // Meta refuses the whole message for one photo it cannot read (code 100): then the same cards without photos.
  if (!sent.ok && sent.code === 100) sent = msgrPostMessage_(pageId, psid, message(build(false)));
  return sent;
}

/**
 * The answer to a product question on Messenger, else null (the caller goes on with its usual answers).
 * Same shape as msgrBuildSmartReply_. The product last talked about is remembered for an hour, so "কটন?" or
 * "সাইজ কত?" after a card is answered for that design.
 */
function phAnswer_(pageId, psid, rawText, products) {
  var key = 'msgr:' + pageId + ':' + psid, t = custNorm_(rawText), topic = custTopic_(rawText);
  var stock = phAvailable_(products);
  if (!stock.length || topic === 'payment' || topic === 'return' || topic === 'greeting') return null;
  var cats = phCategories_(rawText), words = phNameWords_(rawText);
  var fabric = custHas_(t, PH_FABRIC_WORDS_), size = topic === 'size' || custHas_(t, PH_SIZE_WORDS_);
  var picture = custHas_(t, PH_PICTURE_WORDS_), price = topic === 'price' || custHas_(t, 'প্রাইস|প্রাইজ|\\bprices?\\b') || custHas_(t, PH_BUY_WORDS_);

  var named = words.length ? waMatchCatalogProducts_(words.join(' '), stock) : [];
  if (named.length) {
    // One clear winner is described in full; several (e.g. only a colour was named) are shown side by side.
    var score = function (p) { var hay = waSearchableText_(p); return words.filter(function (w) { return hay.indexOf(w) !== -1; }).length; };
    if (named.length > 1 && score(named[0]) > score(named[1])) named = [named[0]];
    return phShow_(pageId, psid, key, named, named.map(function (p) { return p.id; }).join(','));
  }
  var last = waRecallInterest_(key);
  var known = last && !cats.length && !picture ? stock.filter(function (p) { return p.name === last; })[0] : null;
  if (known && (fabric || size || price)) return { text: phDetailText_(known), imagesSent: 0, specific: true, productInterest: true };
  // "price?" right after an ad is about that ad's design; "other designs" is not.
  if ((price || fabric || size || picture || cats.length) && !custHas_(t, PH_OTHER_WORDS_)) {
    var fromAd = phAdProducts_(pageId, psid, stock).filter(function (p) { return !cats.length || cats.indexOf(p.category) !== -1; });
    if (fromAd.length) return phShow_(pageId, psid, key, fromAd, fromAd.map(function (p) { return p.id; }).join(','));
  }
  if (cats.length || price || picture || fabric || size || topic === 'products') {
    var list = phBrowse_(stock, cats);
    return list.length ? phShow_(pageId, psid, key, list, cats.join(',') || 'mix') : null;
  }
  return null;
}

/** Products of the ad this chat came from (InboxSales.gs); [] when unknown. */
function phAdProducts_(pageId, psid, stock) {
  try { return typeof inboxAdProducts_ === 'function' ? inboxAdProducts_(pageId, psid, stock) : []; } catch (e) { return []; }
}

/** Sends the cards unless this set was just sent. A refused send is forgotten, so the next question tries again. */
function phCardsOnce_(pageId, psid, setName, list) {
  if (!custOnce_('cards_' + setName, pageId, psid, PH_CARDS_SECONDS_)) return 'already';
  if (phSendCards_(pageId, psid, list).ok) return 'sent';
  try { CacheService.getScriptCache().remove(custKey_('cards_' + setName, pageId, psid)); } catch (e) {}
  return 'failed';
}

function phShow_(pageId, psid, key, list, setName) {
  var cards = phCardsOnce_(pageId, psid, list.length === 1 ? list[0].id : setName, list);
  if (list.length === 1) {
    waRememberInterest_(key, list[0].name);
    return { text: phDetailText_(list[0]), imagesSent: cards === 'sent' ? 1 : 0, specific: true, productInterest: true };
  }
  if (cards === 'already') {
    return { text: 'উপরের প্রতিটি ছবির নিচে দাম, কাপড় ও সাইজ লেখা আছে। যেটা পছন্দ, সেটার "দাম ও সাইজ" বাটনে চাপুন। 🌸', imagesSent: 0, specific: true, productInterest: true };
  }
  if (cards === 'failed') return { text: waBuildCatalogReplyText_(list.slice(0, 3)), imagesSent: 0, specific: true, productInterest: true };
  return { text: '👆 ছবিগুলো পাশে টেনে দেখুন, প্রতিটির নিচে দাম, কাপড় ও সাইজ আছে।\n\nকোনটা পছন্দ হয়েছে? সেটার "দাম ও সাইজ" বাটনে চাপুন। 🌸', imagesSent: list.length, specific: true, productInterest: true };
}

/** "দাম ও সাইজ" on a card. '' when the design is gone. */
function phPickedText_(pageId, psid, payload) {
  var products = [];
  try { products = phAvailable_(waFetchCatalogProducts_()); } catch (e) {}
  var p = phFind_(products, String(payload).slice(5));
  if (!p) return 'দুঃখিত, এই ডিজাইনটা এখন নেই। অন্য ডিজাইন দেখতে "নতুন ডিজাইন" লিখুন।';
  waRememberInterest_('msgr:' + pageId + ':' + psid, p.name);
  return phDetailText_(p);
}

/**
 * A photo or a shared post: the bot cannot tell which design it is, so it says so, shows the current designs, and
 * tells the owner that a price is waiting.
 */
function phPhotoText_(pageId, psid) {
  var cards = '', adText = '';
  try {
    var stock = phAvailable_(waFetchCatalogProducts_()), fromAd = phAdProducts_(pageId, psid, stock);
    if (fromAd.length) adText = phShow_(pageId, psid, 'msgr:' + pageId + ':' + psid, fromAd, fromAd.map(function (p) { return p.id; }).join(',')).text;
    var list = adText ? [] : phBrowse_(stock, []);
    if (list.length) cards = phCardsOnce_(pageId, psid, 'mix', list);
  } catch (e) {}
  try {
    if (custOnce_('photo', 'all', 'owner', PH_ALERT_SECONDS_)) sendTelegramText_('📷 Messenger-এ গ্রাহক ছবি পাঠিয়ে দাম জানতে চাইছেন · ' + msgrPageName_(pageId) + '\n\nদ্রুত উত্তর দিন: https://muslimabaya.com/admin-inbox');
  } catch (e2) {}
  if (adText) return '📷 ছবি পেয়েছি, আমাদের টিম মিলিয়ে দেখবে। আপনি যে বিজ্ঞাপন থেকে এসেছেন, সেটির তথ্য:\n\n' + adText;
  return '📷 ছবি পেয়েছি। এই ডিজাইনের দাম ও সাইজ আমাদের টিম দেখে জানাবে।' +
    (cards === 'sent' || cards === 'already' ? '\n\nউপরের কার্ডে আমাদের আরও ডিজাইনের দাম আছে। একই ডিজাইন পেলে "দাম ও সাইজ" চাপুন, এখনই জানতে পারবেন।' : '\n\nএখনই দাম দেখতে পণ্যের নাম লিখুন, বা এখানে দেখুন: https://muslimabaya.com');
}

// ---- sending, and noticing when it fails ----

/** One Messenger message. A token Facebook no longer accepts is fetched again once from the System User token. */
function msgrPostMessage_(pageId, psid, message) {
  var post = function () {
    var token = msgrPageToken_(pageId);
    if (!token) return { ok: false, code: 'NO_TOKEN', error: 'এই Page-এর token সেট করা নেই' };
    try {
      var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/me/messages', {
        method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + token },
        payload: JSON.stringify({ recipient: { id: String(psid) }, messaging_type: 'RESPONSE', message: message }), muteHttpExceptions: true });
      var body = {};
      try { body = JSON.parse(res.getContentText() || '{}') || {}; } catch (e) {}
      if (res.getResponseCode() === 200 && body.message_id) return { ok: true, messageId: String(body.message_id) };
      var err = body.error || {};
      return { ok: false, code: Number(err.code) || res.getResponseCode(),
        error: '#' + (err.code || res.getResponseCode()) + (err.error_subcode ? '/' + err.error_subcode : '') + ' ' + String(err.message || 'Facebook refused').split(token).join('[গোপন]').slice(0, 180) };
    } catch (netErr) { return { ok: false, code: 'NETWORK_ERROR', error: 'Facebook-এ পৌঁছানো যায়নি' }; }
  };
  var out = post();
  if (!out.ok && (out.code === 190 || out.code === 'NO_TOKEN') && custOnce_('token', pageId, 'refresh', 3600)) {
    var renewed = '';
    try { renewed = msgrRefreshFromSystemToken_(); } catch (e) {}
    if (/^নতুন করে/.test(renewed)) out = post();
  }
  phNoteSend_(pageId, out);
  return out;
}

function phHealthSheet_() {
  return ensureSheet_(PH_HEALTH_SHEET_, ['PageId', 'Page', 'Token', 'CanReply', 'LastSentOk', 'LastFailedAt', 'LastError', 'CheckedAt']);
}

function phHealthSet_(pageId, values) {
  var sh = phHealthSheet_(), rows = sh.getDataRange().getValues(), at = -1;
  for (var i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(pageId)) at = i + 1;
  if (at === -1) { sh.appendRow(["'" + pageId, msgrPageName_(pageId), '', '', '', '', '', '']); at = sh.getLastRow(); }
  Object.keys(values).forEach(function (col) { sh.getRange(at, Number(col)).setValue(values[col]); });
}

/** Keeps the last result per Page. A failure is reported to the owner once in 6 hours. Never throws. */
function phNoteSend_(pageId, out) {
  try {
    if (out.ok) {
      if (custOnce_('sentok', pageId, 'health', 600)) phHealthSet_(pageId, { 5: new Date() });
      return;
    }
    if (custOnce_('sentfail', pageId, 'health', 300)) phHealthSet_(pageId, { 6: new Date(), 7: out.error });
    // 551 / 2018278…: this one customer cannot be written to; the bot itself is fine.
    if (out.code === 551 || /\/(2018278|1545041|2018108)\b/.test(out.error)) return;
    if (custOnce_('alert', pageId, 'health', 21600)) monitorNotify_('⚠ Messenger অটো-রিপ্লাই যাচ্ছে না', msgrPageName_(pageId) + '\nকারণ: ' + out.error + '\n\nততক্ষণ গ্রাহকদের Page Inbox থেকে নিজে উত্তর দিন।');
  } catch (e) {}
}

/** Hourly (siteUptimeCheck): is each Page's token alive, and is it allowed to send messages? */
function phHealthCheck_() {
  var out = [];
  Object.keys(MSGR_PAGES).forEach(function (pageId) {
    var token = msgrPageToken_(pageId), state = 'token নেই', can = 'না';
    if (token) {
      var r = msgrGraphGet_('debug_token?input_token=' + encodeURIComponent(token), token), d = r.body.data || {};
      if (r.status !== 200 || r.body.error || d.is_valid === false) {
        state = 'বাতিল: ' + String((d.error && d.error.message) || (r.body.error && r.body.error.message) || r.status).split(token).join('[গোপন]').slice(0, 160);
      } else {
        var scopes = d.scopes || [];
        state = 'চালু · অ্যাপ ' + String(d.app_id || '') + (Number(d.expires_at) ? ' · মেয়াদ ' + Utilities.formatDate(new Date(Number(d.expires_at) * 1000), 'Asia/Dhaka', 'yyyy-MM-dd') : '');
        can = scopes.indexOf('pages_messaging') !== -1 ? 'হ্যাঁ' : 'না: pages_messaging অনুমতি নেই (আছে: ' + scopes.join(', ').slice(0, 200) + ')';
      }
    }
    phHealthSet_(pageId, { 3: state, 4: can, 8: new Date() });
    out.push(pageId.slice(-4) + ':' + can.slice(0, 5));
  });
  return out.join(' ');
}
