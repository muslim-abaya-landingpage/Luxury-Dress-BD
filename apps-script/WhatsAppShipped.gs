/**
 * "আপনার পার্সেল কুরিয়ারে বুক করা হয়েছে" on WhatsApp: goes to the customer by itself, once, when an order gets its
 * courier tracking number (order page, automatic courier, the owner's WhatsApp approval or the sheet's menu).
 *
 * Free only: WhatsApp allows plain text within 24 hours of the customer's own last message to our number. Outside it
 * nothing is sent, and no paid template is ever used here. Switch: admin-whatsapp-assistant.html ("shipped").
 */
var WA_SHIPPED_ONCE_SECONDS_ = 21600;

function waShippedText_(o) {
  var due = courierCodAmount_(o.payment, o.total, o.advance); // exactly what the courier was told to collect
  return 'আসসালামু আলাইকুম' + (o.name ? ' ' + String(o.name).trim().slice(0, 60) : '') + ',\n\n' +
    'আপনার পার্সেল কুরিয়ারে বুক করা হয়েছে, শিগগিরই পৌঁছে যাবে ইনশাআল্লাহ। 🚚\n\n' +
    '📦 অর্ডার: ' + o.orderId + '\n' +
    'কুরিয়ার: ' + (/^pathao$/i.test(String(o.courier || '')) ? 'Pathao' : 'Steadfast') + '\n' +
    'ট্র্যাকিং নম্বর: ' + (o.tracking || o.consignmentId) + '\n' +
    (due > 0 ? 'ডেলিভারির সময় দেবেন: ' + waConfirmMoney_(due) + ' টাকা\n' : '') +
    '\nসময়: ঢাকায় ২-৩ দিন, ঢাকার বাইরে ৩-৫ দিন।\nঅর্ডারের খবর দেখুন: ' + CUST_TRACK_URL_ +
    '\n\nপার্সেল পেয়ে কোনো সমস্যা হলে ২৪ ঘণ্টার মধ্যে এখানেই জানাবেন।\nMuslim Abaya-র সাথে থাকার জন্য ধন্যবাদ। 🌸';
}

/** o: an order as admRowToOrder_ gives it, tracking included. Returns what happened. Never throws: the parcel is already booked. */
function waShippedNotify_(o) {
  try {
    if (!waAssistantShippedEnabled_()) return 'off';
    if (!o || !o.orderId || !(o.tracking || o.consignmentId)) return 'no_tracking';
    var to = waConfirmPhone_(o.phone), props = PropertiesService.getScriptProperties();
    if (!to) return 'bad_phone';
    if (!props.getProperty('WHATSAPP_ACCESS_TOKEN') || !props.getProperty('WHATSAPP_PHONE_NUMBER_ID')) return 'not_set_up';
    if (!waCustomerOpen_(to)) return 'window_closed';
    // The last free messages of the month are kept for answers to customers.
    if (waCount_().free >= WA_FREE_MONTHLY_ - WA_FREE_RESERVE_) return 'free_used_up';
    var cache = CacheService.getScriptCache(), key = 'wa_shipped_' + o.orderId + '_' + (o.tracking || o.consignmentId);
    if (cache.get(key)) return 'already_sent';
    cache.put(key, '1', WA_SHIPPED_ONCE_SECONDS_);
    var text = waShippedText_(o), sent = waPostMessage_(to, { type: 'text', text: { preview_url: false, body: text } });
    if (!sent.ok && !sent.unsure) return 'failed';
    try { msgrRecordMessage_(WA_CHANNEL_ID_, to, 'out', text, sent.messageId || '', 'Bot', '', [], o.name); } catch (inboxErr) {}
    return sent.unsure ? 'unsure' : 'sent';
  } catch (e) { return 'failed'; }
}

/** The same for a row of the order sheet that has just been given its tracking number. */
function waShippedNotifyRow_(sheet, row) {
  try {
    if (admIsTestOrderRow_(sheet, row)) return 'test_order';
    return waShippedNotify_(admRowToOrder_(readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0], row));
  } catch (e) { return 'failed'; }
}
