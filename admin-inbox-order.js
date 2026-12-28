/**
 * Muslim Abaya — inbox: which order details a customer has already written in the chat, and which are missing.
 * Reads only the customer's own messages; every value is a suggestion a person checks on the Add order page.
 */
(function (root) {
  "use strict";
  var QUESTION = /[?？]|কত|কবে|চার্জ|দাম|কি না|নাকি|\bprice\b|\bkoto\b|\bcharge\b|\bhow\b|\bwhen\b/i;
  var PLACE = /জেলা|থানা|উপজেলা|রোড|সড়ক|সড়ক|গলি|গ্রাম|ইউনিয়ন|বাসা|বাড়ি|বাড়ি|ফ্ল্যাট|সেক্টর|ব্লক|পোস্ট|ডাকঘর|বাজার|কলেজ|মসজিদ|সদর|ঢাকা|চট্টগ্রাম|সিলেট|খুলনা|রাজশাহী|বরিশাল|রংপুর|ময়মনসিংহ|কুমিল্লা|গাজীপুর|নারায়ণগঞ্জ|মিরপুর|উত্তরা|\b(house|road|sector|block|flat|village|vill|post|thana|upazila|zila|district|bazar|sadar|dhaka|chittagong|chattogram|sylhet|khulna|rajshahi|barisal|rangpur|mymensingh|cumilla|comilla|gazipur|mirpur|uttara)\b/i;
  var SIZE = "(3[0-9]|4[0-9]|5[0-9]|60|x{1,3}l|x{0,2}s|s|m|l|free|ফ্রি)";

  function digits(s) { return String(s == null ? "" : s).normalize("NFC").replace(/[০-৯]/g, function (c) { return String("০১২৩৪৫৬৭৮৯".indexOf(c)); }); }
  function phoneOf(t) { var m = digits(t).replace(/(\d)[ \-](?=\d)/g, "$1").match(/(?:^|\D)(?:\+?88)?(01[3-9]\d{8})(?!\d)/); return m ? m[1] : ""; }
  function clean(s, max) { return String(s || "").replace(/^[\s:：=\-–.,।]+|[\s,;।]+$/g, "").replace(/\s+/g, " ").slice(0, max); }
  function label(line, words) { var m = new RegExp("^\\W{0,4}(?:আপনার\\s*|পূর্ণ\\s*|সম্পূর্ণ\\s*|full\\s*|my\\s*)*(?:" + words + ")\\s*[:：=\\-–]\\s*(.+)$", "i").exec(line); return m ? clean(m[1], 220) : ""; }
  function sizeOf(line) {
    var t = digits(line).toLowerCase().trim();
    var m = new RegExp("^" + SIZE + "$").exec(t) || new RegExp("(?:সাইজ|মাপ|size)\\s*[:：=\\-–]?\\s*(?:হবে\\s*)?" + SIZE + "(?![a-z0-9])").exec(t) || new RegExp("(?:^|[^a-z0-9])" + SIZE + "\\s*(?:সাইজ|size)").exec(t);
    return m ? m[1].toUpperCase() : "";
  }
  function looksName(p) { return p.length >= 2 && p.length <= 40 && !/\d/.test(digits(p)) && p.split(" ").length <= 5 && !QUESTION.test(p) && !PLACE.test(p) && !/অর্ডার|নিব|নেব|লাগবে|চাই|সালাম|\border\b|\bhi\b|\bhello\b|\bok\b/i.test(p); }

  /** { phone, name, address, size } from the customer's messages, oldest first; the newest answer wins. */
  function read(texts) {
    var out = { phone: "", name: "", address: "", size: "" };
    (texts || []).forEach(function (raw) {
      var text = String(raw || "").normalize("NFC");
      if (!text.trim() || /^\[[^\]]*\]$/.test(text.trim())) return; // [image] and other media
      var lines = text.split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean), labelled = false;
      lines.forEach(function (l) {
        var n = label(l, "নাম|name"), a = label(l, "ঠিকানা|address|thikana"), s = sizeOf(l);
        if (n && !phoneOf(n)) { out.name = clean(n, 80); labelled = true; }
        if (a) { out.address = a; labelled = true; }
        if (s) out.size = s;
      });
      var phone = phoneOf(text);
      if (phone) out.phone = phone;
      if (labelled) return;
      if (phone) { // "Sumi, 017…, Mirpur 10, Dhaka" or the same on separate lines
        var parts = text.split(/[\n,;]/).map(function (p) { return clean(p, 200); }).filter(function (p) { return p && !phoneOf(p) && !new RegExp("^(?:সাইজ|size)?\\s*" + SIZE + "$", "i").test(digits(p)) && !/^(?:সাইজ|size)/i.test(p); });
        if (parts.length && looksName(parts[0])) out.name = parts.shift();
        var rest = parts.filter(function (p) { return !QUESTION.test(p); }).join(", ");
        if (rest.length >= 6 && (PLACE.test(rest) || parts.length > 1)) out.address = clean(rest, 220);
      } else if (text.length >= 12 && text.length <= 220 && PLACE.test(text) && !QUESTION.test(text) && !/ডেলিভারি|\bdelivery\b/i.test(text)) out.address = clean(text.replace(/\n/g, ", "), 220);
    });
    return out;
  }

  var FIELDS = [["name", "নাম"], ["phone", "মোবাইল নম্বর"], ["address", "পূর্ণ ঠিকানা"], ["size", "সাইজ"]];
  function missing(info) { return FIELDS.filter(function (f) { return !info[f[0]]; }).map(function (f) { return f[1]; }); }
  /** A short request for only what is still missing; "" when nothing is. */
  function ask(info) {
    var m = missing(info);
    if (!m.length) return "";
    var list = m.length === 1 ? m[0] : m.slice(0, -1).join(", ") + " ও " + m[m.length - 1];
    return "ধন্যবাদ! 🌸 অর্ডারটি সম্পন্ন করতে শুধু আপনার " + list + " লিখে দিন।";
  }

  var api = { read: read, missing: missing, ask: ask, FIELDS: FIELDS };
  root.MaInboxOrder = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
