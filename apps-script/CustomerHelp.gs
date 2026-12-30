/**
 * What a customer gets from the bot on WhatsApp and Messenger, besides product search (WhatsAppCatalogBot.gs):
 * a tap menu, order status from the customer's own number, delivery/size/payment/return answers in Bangla, English
 * and Banglish, an answer to photos and voice messages, and silence while a person of the shop is talking.
 */
var CUST_HUMAN_SECONDS_ = 3 * 3600;    // the bot stays quiet this long after a person's answer
var CUST_GENERIC_SECONDS_ = 3600;      // the "I did not understand" answer: at most once an hour per chat
var CUST_MEDIA_SECONDS_ = 600;         // several photos in a row get one answer
var CUST_AUTO_ECHO_MS_ = 20000;        // a Page answer this soon after the customer is Meta's own automatic reply
var CUST_TRACK_URL_ = 'https://muslimabaya.com/order-track';

// id → [WhatsApp title (max 24), description (max 72), Messenger title (max 20)]
var CUST_MENU_ = {
  products: ['🛍️ পণ্য ও দাম', 'সব ডিজাইন ও দাম দেখুন', '🛍️ পণ্য ও দাম'],
  howto: ['📝 অর্ডার করব', 'কীভাবে অর্ডার করবেন', '📝 অর্ডার করব'],
  status: ['📦 আমার অর্ডার', 'অর্ডার এখন কোথায় আছে', '📦 আমার অর্ডার'],
  delivery: ['🚚 ডেলিভারি', 'চার্জ ও কত দিন লাগে', '🚚 ডেলিভারি'],
  size: ['📏 সাইজ', 'সঠিক সাইজ বেছে নিন', '📏 সাইজ'],
  payment: ['💳 পেমেন্ট', 'কীভাবে টাকা দেবেন', '💳 পেমেন্ট'],
  'return': ['↩️ রিটার্ন', 'সমস্যা হলে কী করবেন', '↩️ রিটার্ন'],
  human: ['🙋 কথা বলতে চাই', 'আমাদের টিম উত্তর দেবে', '🙋 কথা বলতে চাই']
};

/** One spelling for letters that can be typed two ways (য়, ড়), lower case, one space. */
function custNorm_(text) {
  return String(text || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}
function custHas_(text, words) { return new RegExp(words.normalize('NFC')).test(text); }

/** What the message is about: a CUST_MENU_ id, 'price', 'greeting', 'thanks', or ''. The order of the checks matters. */
function custTopic_(rawText) {
  var t = custNorm_(rawText);
  if (!t) return '';
  if (/^(ধন্যবাদ|thanks?|thank you|thnx|tnx|ok|okay|ওকে|আচ্ছা|ঠিক আছে|জি|জ্বি)[\s!.,।🌸❤️👍🙏😊]*$/u.test(t)) return 'thanks';
  if (custHas_(t, 'অর্ডার|\\border|পার্সেল|\\bparcel') && custHas_(t, 'কোথায়|\\sকই|স্ট্যাটাস|status|অবস্থা|খবর|ট্র্যাক|track|পাইনি|পাই নি|পাই নাই|আসেনি|আসে নি|কবে পা|কখন পা|\\bkothay|\\bkoi\\b|\\bpai ?n[ia]') &&
    !custHas_(t, 'করলে|\\bkorle')) return 'status';
  if (custHas_(t, 'মানুষের সাথে|মানুষের সঙ্গে|কথা বলতে|কথা বলব|এজেন্ট|এডমিন|অ্যাডমিন|কল দেন|কল দিন|কল করেন|কল করুন|ফোন দেন|ফোন দিন|\\bagent\\b|\\badmin\\b|\\bhuman\\b|call me|kotha bol')) return 'human';
  if (custHas_(t, '(কিভাবে|কীভাবে|\\bkivabe|\\bkibhabe|\\bhow).*(অর্ডার|\\border|কিনব|কিনতে)|(অর্ডার|\\border).*(কিভাবে|কীভাবে|\\bkivabe|\\bkibhabe|করতে চাই|করব|korte chai|korbo)')) return 'howto';
  if (custHas_(t, 'ডেলিভারি|\\bdelivery|\\bdelivary|\\bshipping|শিপিং|কুরিয়ার|\\bcourier|কতদিন|কত দিন|\\bkoto ?din|কবে পাব|কখন পাব|\\bkobe pab')) return 'delivery';
  if (custHas_(t, 'পেমেন্ট|\\bpayment|বিকাশ|\\bbkash|নগদ|\\bnagad|ক্যাশ|\\bcod\\b')) return 'payment';
  if (custHas_(t, 'রিটার্ন|\\breturn|এক্সচেঞ্জ|\\bexchange|ফেরত|রিফান্ড|\\brefund|বদলা')) return 'return';
  if (custHas_(t, 'সাইজ|\\bsize|মাপ')) return 'size';
  if (custHas_(t, 'দাম|মূল্য|\\bprice|\\brate\\b|\\bdam\\b|কত|\\bkoto\\b')) return 'price';
  if (custHas_(t, 'ডিজাইন|কালেকশন|\\bcollection|\\bdesign|কি কি আছে|কী কী আছে|ki ki ache')) return 'products';
  if (custHas_(t, '(^|[\\s,!.])(hi+|hello|hlw|hey|salam|assalam\\S*|হাই|হ্যালো|সালাম|আসসালামু|আসসালামুয়ালাইকুম|শুরু|start)([\\s,!.।]|$)')) return 'greeting';
  return '';
}

/** Bangla digits as 0-9. */
function custDigits_(text) {
  return String(text || '').replace(/[০-৯]/g, function (d) { return String(d.charCodeAt(0) - 0x9E6); });
}

/** " · সাইজ: 52" from "সাইজ: ৫২" / "size 52" in an order message, else ''. */
function custSizeNote_(rawText) {
  var m = /(?:সাইজ|size)\s*[:=\-–]?\s*([0-9]{2}|xxl|xl|[sml])(?![0-9a-z])/i.exec(custDigits_(rawText));
  return m ? ' · সাইজ: ' + m[1].toUpperCase() : '';
}

/** The order ID written anywhere in the message ("MA-20261011-4777"; Bangla digits and spaces are fine), else ''. */
function custOrderId_(rawText) {
  var t = custDigits_(rawText).toUpperCase();
  var m = /(?:^|[^A-Z0-9])MA[-_\s]?(\d{8})[-_\s]?(\d{4})(?!\d)/.exec(t);
  if (m) return 'MA-' + m[1] + '-' + m[2];
  m = /(?:^|[^A-Z0-9])(MA-[A-Z]+-[A-Z0-9]{2,})/.exec(t);
  return m ? m[1] : '';
}

function custStatusBn_(status) {
  var map = { Pending: 'অর্ডার পেয়েছি, নিশ্চিত করার অপেক্ষায়', 'No Response': 'অর্ডার পেয়েছি, ফোনে কথা বলে নিশ্চিত করার অপেক্ষায়', Confirmed: 'নিশ্চিত হয়েছে ✓', Processing: 'প্যাকিং চলছে',
    Shipped: 'কুরিয়ারে পাঠানো হয়েছে 🚚', Delivered: 'ডেলিভারি হয়েছে ✅', Cancelled: 'বাতিল হয়েছে', Fake: 'যাচাইয়ের অপেক্ষায়' };
  return map[String(status || 'Pending')] || String(status);
}

function custOrderText_(orderId) {
  var found = lookupOrderStatusForMessenger_(orderId);
  if (!found || !found.length) return '';
  var row = found[0];
  return '📦 অর্ডার আইডি: ' + row[8] + '\nঅবস্থা: ' + custStatusBn_(row[9]) + '\nমোট: ৳' + row[7] + '\nতারিখ: ' + row[0] + '\n\nবিস্তারিত: ' + CUST_TRACK_URL_;
}

/** Answer to a message that holds an order ID; '' when it holds none. */
function custOrderReply_(rawText) {
  var id = custOrderId_(rawText);
  if (id) return custOrderText_(id) || 'এই অর্ডার আইডি খুঁজে পাইনি: ' + id + '\nআইডিটা মিলিয়ে আবার পাঠান, অথবা মোবাইল নম্বর দিয়ে দেখুন: ' + CUST_TRACK_URL_;
  // Older IDs without "MA-": only when such an order really exists, so "hello" or a product code is never taken for one.
  var whole = String(rawText || '').trim();
  return /^[a-z]{1,4}[-_]?[0-9a-z]{4,}$/i.test(whole) && /\d/.test(whole) ? custOrderText_(whole) : '';
}

/** Order status of the person writing. phone: a WhatsApp number (proved by WhatsApp itself); orderId: known in the chat. */
function custStatusText_(who) {
  who = who || {};
  var id = String(who.orderId || '');
  if (!id && who.phone) {
    var order = null;
    try { order = waFindLatestOrderByPhone_(who.phone); } catch (e) {}
    if (order) id = order.orderId;
  }
  var text = id ? custOrderText_(id) : '';
  if (text) return who.phone ? 'আপনার সর্বশেষ অর্ডার:\n\n' + text : text;
  return (who.phone ? 'এই নম্বরে কোনো অর্ডার পাইনি। অন্য নম্বরে অর্ডার করে থাকলে ' : 'অর্ডারের খবর জানতে ') +
    'অর্ডার আইডি পাঠান (যেমন MA-20261225-1234), অথবা মোবাইল নম্বর দিয়ে এখানে দেখুন:\n' + CUST_TRACK_URL_;
}

function custDeliveryText_() {
  var s = opsDeliverySettings_();
  return '🚚 ডেলিভারি চার্জ:\n• ঢাকা: ৳' + s.dhaka + '\n• ঢাকার বাইরে: ৳' + s.outside +
    (s.freeQty > 0 ? '\n• একসাথে ' + s.freeQty + 'টি বা বেশি পণ্যে ফ্রি 🎁' : '') +
    '\n\nসময়: ঢাকায় ২-৩ দিন, ঢাকার বাইরে ৩-৫ দিন।\nপণ্য হাতে পেয়ে টাকা দেওয়া যায়।';
}

/** The answer for one topic. who: see custStatusText_. */
function custTopicText_(topic, who) {
  var designs = '• আবায়া: https://muslimabaya.com/abaya\n• প্রিমিয়াম টু-পিস: https://muslimabaya.com/premium-two-piece\n• কুর্তি ও টপস: https://muslimabaya.com/tops-kurti\n• সব পণ্য: https://muslimabaya.com';
  switch (topic) {
    case 'products': return '🛍️ ডিজাইন ও দাম দেখুন:\n\n' + designs + '\n\nকোনোটা পছন্দ হলে নাম বা ছবি এখানে পাঠান।';
    case 'price': return '💰 প্রতিটি পণ্যের সাথে দাম লেখা আছে:\n\n' + designs + '\n\nপণ্যের নাম লিখলে এখনই দাম জানাবো। ছবি পাঠালে আমাদের টিম দেখে জানাবে।';
    case 'howto': return '📝 দুইভাবে অর্ডার করা যায়:\n\n১) ওয়েবসাইটে পণ্য বেছে "অর্ডার করুন" চাপুন: https://muslimabaya.com\n\n২) এখানেই এভাবে লিখে পাঠান:\nনাম: \nমোবাইল: \nজেলা: \nঠিকানা: \nপণ্য: \nপরিমাণ: ১\n\nআমরা ফোন করে নিশ্চিত করব। পণ্য হাতে পেয়ে টাকা দেওয়া যায়।';
    case 'status': return custStatusText_(who);
    case 'delivery': return custDeliveryText_();
    case 'payment': return '💳 পেমেন্ট মাধ্যম: ক্যাশ অন ডেলিভারি (COD), বিকাশ ও নগদ।\nঅর্ডার করার সময় আপনি পছন্দমতো মাধ্যম বেছে নিতে পারবেন।';
    case 'return': return '↩️ পণ্যে সমস্যা থাকলে পার্সেল পাওয়ার ২৪ ঘণ্টার মধ্যে পরিষ্কার ছবিসহ এখানেই জানান। পণ্য অব্যবহৃত ও ট্যাগসহ থাকতে হবে।\n\nপলিসি: https://muslimabaya.com/refund';
    case 'size': return '📏 প্রতিটি পণ্যের পেজে সাইজ ও মাপ দেওয়া আছে। সাইজ চার্ট: https://muslimabaya.com/size-chart\n\nনিশ্চিত না হলে পণ্যের নাম, আপনার উচ্চতা ও বডির মাপ লিখে পাঠান, আমাদের টিম সাইজ বলে দেবে।';
    case 'human': return '🙋 জি, আমাদের টিম এখানেই আপনাকে উত্তর দেবে। এর মধ্যে আপনার প্রশ্নটা লিখে রাখুন, তাহলে দ্রুত সাহায্য করতে পারব।';
    case 'thanks': return '🌸 ধন্যবাদ! আর কিছু জানার থাকলে লিখুন।';
    case 'greeting': return messengerGreetingText_();
  }
  return '';
}

/** Questions answered before product search: their words ("delivery", "order") are never a product. */
function custPriorityReply_(rawText, who) {
  var order = custOrderReply_(rawText);
  if (order) return order;
  var topic = custTopic_(rawText);
  return { status: 1, human: 1, howto: 1, delivery: 1, thanks: 1 }[topic] ? custTopicText_(topic, who) : '';
}

// ---- a person is answering ----

function custKey_(kind, pageId, id) { return 'cust_' + kind + '_' + pageId + '_' + id; }

/** Called for every outgoing message. A person's answer keeps the bot quiet for a while. */
function custNoteOutgoing_(pageId, id, by, lastInMs) {
  if (!by || by === 'Bot' || by === 'System') return;
  // Business Suite's own instant reply looks like a person's answer, but comes within seconds.
  if (by === 'Facebook inbox' && lastInMs && Date.now() - lastInMs < CUST_AUTO_ECHO_MS_) return;
  try { CacheService.getScriptCache().put(custKey_('human', pageId, id), '1', CUST_HUMAN_SECONDS_); } catch (e) {}
}

function custHumanActive_(pageId, id) {
  try { return CacheService.getScriptCache().get(custKey_('human', pageId, id)) === '1'; } catch (e) { return false; }
}

/** True the first time in the given number of seconds. */
function custOnce_(kind, pageId, id, seconds) {
  try {
    var cache = CacheService.getScriptCache(), key = custKey_(kind, pageId, id);
    if (cache.get(key)) return false;
    cache.put(key, '1', seconds);
  } catch (e) {}
  return true;
}

function custMediaReply_(type) {
  if (type === 'image') return '📷 ছবি পেয়েছি। আমাদের টিম দেখে দাম ও সাইজ জানাবে।\n\nএখনই দাম দেখতে পণ্যের নাম লিখুন, বা এখানে দেখুন: https://muslimabaya.com';
  if (type === 'audio' || type === 'video') return '🎤 আপনার মেসেজ পেয়েছি। আমাদের টিম দেখে/শুনে উত্তর দেবে। দ্রুত উত্তরের জন্য লিখেও পাঠাতে পারেন।';
  return '';
}

/**
 * The bot's answer to one WhatsApp message: { text, menu }. Empty text = say nothing.
 * While a person is answering, only a complete order, an order ID or a menu tap is answered.
 */
function custWhatsAppAnswer_(to, message, isNew) {
  var human = custHumanActive_(WA_CHANNEL_ID_, to), who = { phone: to };
  var picked = custPickedTopic_(message);
  if (picked) return { text: custTopicText_(picked, who), menu: false };
  if (message.type !== 'text') {
    var ack = human ? '' : custMediaReply_(message.type);
    return { text: ack && custOnce_('media', WA_CHANNEL_ID_, to, CUST_MEDIA_SECONDS_) ? ack : '', menu: false };
  }
  var raw = String((message.text && message.text.body) || '');
  if (human) return { text: waTryAutoCreateOrder_(to, raw) || custOrderReply_(raw), menu: false };
  var smart;
  try { smart = waBuildSmartReply_(to, raw, !isNew); } catch (smartErr) {
    try { recordAutomationLog_('WHATSAPP_SMART_REPLY', false, 0, 0, String(smartErr && smartErr.message || smartErr).slice(0, 200)); } catch (logErr) {}
    smart = buildMessengerAutoReplyWithMatch_(raw);
  }
  var greeting = custTopic_(raw) === 'greeting', generic = smart.specific === false;
  if (generic && !custOnce_('generic', WA_CHANNEL_ID_, to, CUST_GENERIC_SECONDS_)) return { text: '', menu: false };
  return { text: isNew && !greeting ? messengerGreetingText_() + '\n\n' + smart.text : smart.text, menu: isNew || greeting || generic };
}

/** The menu row or button the customer tapped: a CUST_MENU_ id, else ''. */
function custPickedTopic_(message) {
  var i = (message && message.interactive) || {};
  var m = /^menu_([a-z]+)$/.exec(String((i.list_reply || i.button_reply || {}).id || ''));
  return m && Object.prototype.hasOwnProperty.call(CUST_MENU_, m[1]) ? m[1] : '';
}

/** Text with a "মেনু" button on WhatsApp (free inside the 24-hour window). Falls back to plain text. */
function custSendWhatsApp_(to, text, withMenu) {
  if (withMenu) {
    var rows = Object.keys(CUST_MENU_).map(function (id) { return { id: 'menu_' + id, title: CUST_MENU_[id][0], description: CUST_MENU_[id][1] }; });
    var sent = waPostMessage_(to, { type: 'interactive', interactive: { type: 'list', body: { text: String(text).slice(0, 2000) },
      action: { button: '☰ মেনু দেখুন', sections: [{ title: 'কী জানতে চান?', rows: rows }] } } });
    if (sent.ok || sent.unsure) return sent;
  }
  return sendWhatsAppText_(to, text);
}

/** Quick-reply buttons for Messenger. */
function custQuickReplies_() {
  return Object.keys(CUST_MENU_).map(function (id) { return { content_type: 'text', title: CUST_MENU_[id][2], payload: 'menu_' + id }; });
}

/** One Cloud API message. unsure = no answer from Meta, so it may have been sent: never send it again. */
function waPostMessage_(to, body) {
  var props = PropertiesService.getScriptProperties();
  var token = String(props.getProperty('WHATSAPP_ACCESS_TOKEN') || '').trim(), phoneId = String(props.getProperty('WHATSAPP_PHONE_NUMBER_ID') || '').trim();
  if (!token || !phoneId) return { ok: false, code: 'MISSING_CONFIG' };
  var payload = { messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to) };
  Object.keys(body).forEach(function (k) { payload[k] = body[k]; });
  var res;
  try {
    res = UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + encodeURIComponent(phoneId) + '/messages', { method: 'post', contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token }, payload: JSON.stringify(payload), muteHttpExceptions: true });
  } catch (err) { return { ok: false, unsure: true, code: 'NETWORK_ERROR' }; }
  var out = {};
  try { out = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
  var id = out.messages && out.messages[0] && out.messages[0].id;
  if (id) waCountSent_(body.type === 'template');
  return id ? { ok: true, messageId: String(id) } : { ok: false, code: 'GRAPH_API_ERROR', message: String((out.error || {}).message || '').slice(0, 220) };
}
