/**
 * Muslim Abaya — Create Order: turns one pasted WhatsApp message into order fields.
 * Pure text reading (no page access, nothing is sent anywhere). Whatever is unsure is returned as a doubt for a
 * person to check, never silently guessed. Used by admin-order-new.js; exported for tests.
 */
(function (root) {
  "use strict";
  var LETTER = "\\p{L}\\p{M}\\p{N}";

  function nfc(s) { return String(s == null ? "" : s).normalize("NFC").replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, ""); }
  function digits(s) { return nfc(s).replace(/[০-৯]/g, function (c) { return String("০১২৩৪৫৬৭৮৯".indexOf(c)); }); }
  function clean(s) { return nfc(s).replace(/\s+/g, " ").replace(/^[\s:：ঃ=\-–—.,।;|*\[\]]+|[\s,;।|*\[\]:=\-–—]+$/g, "").trim(); }
  /** Spelling-tolerant form: ী/ি, ূ/ু, ণ/ন, শ/ষ/স, ঁ and punctuation do not matter. */
  function norm(s) {
    return digits(s).toLowerCase().replace(/ী/g, "ি").replace(/ূ/g, "ু").replace(/ণ/g, "ন").replace(/[শষ]/g, "স").replace(/[ঁ'’]/g, "")
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").replace(/ঃ/g, " ").replace(/\s+/g, " ").trim();
  }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  /* ---------------- phone ---------------- */
  var PHONE = /(?<!\d)(?:\+?\s?88[\s\-]*)?0?[\s\-]?1[3-9](?:[\s\-]?\d){8}(?!\d)/g;
  function phoneOf(m) {
    var d = m.replace(/\D/g, "").replace(/^880?(?=1[3-9]\d{8}$)/, "").replace(/^88(?=01)/, "");
    if (/^1[3-9]\d{8}$/.test(d) && /88/.test(m.slice(0, 5))) d = "0" + d;
    return /^01[3-9]\d{8}$/.test(d) ? d : "";
  }

  /* ---------------- district ---------------- */
  var ALIASES = { "ঢাকা": "dhaka city|ঢাকা সিটি", "চট্টগ্রাম": "chattogram|chottogram|ctg|chittagang|চিটাগাং|চট্রগ্রাম|চিটাগং", "কুমিল্লা": "cumilla|কুমিলা", "বরিশাল": "barishal", "বগুড়া": "bogra", "যশোর": "jessore|jashor|যশোহর",
    "কক্সবাজার": "coxs bazar|cox bazar|coxbazar|coxsbazar|কক্স বাজার", "ঝালকাঠি": "jhalokathi|jhalakathi|jhalakati|ঝালকাঠী", "নেত্রকোনা": "netrakona|netrokona", "মৌলভীবাজার": "moulvi bazar|maulvibazar|মৌলভী বাজার|মৌলবীবাজার", "চাঁপাইনবাবগঞ্জ": "chapai nawabganj|chapai|nawabganj sadar|চাঁপাই নবাবগঞ্জ|চাপাই",
    "ব্রাহ্মণবাড়িয়া": "brahmanbaria|b baria|bbaria|বি বাড়িয়া|বিবাড়িয়া|ব্রাহ্মনবাড়িয়া|ব্রাহ্মণ বাড়িয়া", "মুন্সীগঞ্জ": "munshigonj|munsiganj", "নারায়ণগঞ্জ": "narayangonj|narayongonj|naraynganj|narayangong", "গাজীপুর": "gazipur|gajipur", "সিলেট": "sylet|silet", "নোয়াখালী": "noakhali", "লক্ষ্মীপুর": "laxmipur|lakshmipur|laksmipur|লক্ষিপুর|লক্ষীপুর", "টাঙ্গাইল": "tangail|টাংগাইল",
    "ময়মনসিংহ": "mymensing|moymonsingh|ময়মনসিং|মোমেনশাহী", "ঝিনাইদহ": "jhenaidaha|jhinaidah", "খাগড়াছড়ি": "khagrachari", "হবিগঞ্জ": "habigonj|hobigonj", "সুনামগঞ্জ": "sunamgonj", "সিরাজগঞ্জ": "sirajgonj|shirajganj", "মানিকগঞ্জ": "manikgonj", "কিশোরগঞ্জ": "kishorganj|kishoregonj|kishorgonj", "গোপালগঞ্জ": "gopalgonj", "রাঙ্গামাটি": "রাঙামাটি", "পঞ্চগড়": "panchagar", "ঠাকুরগাঁও": "thakurgoan" };
  var DIVISIONS = ["ঢাকা", "চট্টগ্রাম", "রাজশাহী", "খুলনা", "বরিশাল", "সিলেট", "রংপুর", "ময়মনসিংহ"];
  // Well-known areas by the spelling people really type; these come before the thana list.
  var AREAS = {
    "ঢাকা": "মিরপুর|উত্তরা|ধানমন্ডি|ধানমণ্ডি|মোহাম্মদপুর|গুলশান|বনানী|বাড্ডা|রামপুরা|বনশ্রী|খিলগাঁও|খিলগাও|যাত্রাবাড়ী|মগবাজার|মালিবাগ|শ্যামলী|ফার্মগেট|তেজগাঁও|তেজগাও|লালবাগ|কামরাঙ্গীরচর|কামরাঙ্গীর চর|কামরাঙ্গিরচর|হাজারীবাগ|ডেমরা|সাভার|আশুলিয়া|কেরানীগঞ্জ|কেরাণীগঞ্জ|বসুন্ধরা|পল্টন|মতিঝিল|পুরান ঢাকা|আজিমপুর|জিগাতলা|রায়েরবাগ|শনির আখড়া|বাসাবো|মুগদা|খিলক্ষেত|দক্ষিণখান|উত্তরখান|কাফরুল|আগারগাঁও|পল্লবী|ধামরাই|দোহার|বারিধারা|মহাখালী|শাহবাগ|কলাবাগান|রায়েরবাজার|আদাবর|কল্যাণপুর|গাবতলী ঢাকা|mirpur|uttara|dhanmondi|mohammadpur|mohammodpur|gulshan|banani|badda|rampura|banasree|banosree|khilgaon|jatrabari|moghbazar|mogbazar|malibagh|shyamoli|farmgate|tejgaon|lalbagh|kamrangirchar|kamrangir char|hazaribagh|demra|savar|ashulia|keraniganj|keranigonj|bashundhara|bosundhora|paltan|motijheel|azimpur|jigatola|basabo|mugda|khilkhet|dakshinkhan|uttarkhan|kafrul|agargaon|pallabi|dhamrai|baridhara|mohakhali|shahbag|kalabagan|adabor|kallyanpur",
    "গাজীপুর": "টঙ্গী|টংগী|কোনাবাড়ী|বোর্ড বাজার|কাশিমপুর|tongi|konabari|board bazar",
    "নারায়ণগঞ্জ": "চাষাড়া|ফতুল্লা|সিদ্ধিরগঞ্জ|সোনারগাঁও|রূপগঞ্জ|chashara|fatullah|fotulla|siddhirganj|sonargaon|rupganj",
    "চট্টগ্রাম": "আগ্রাবাদ|হালিশহর|পাহাড়তলী|পতেঙ্গা|নাসিরাবাদ|বহদ্দারহাট|হাটহাজারী|সীতাকুণ্ড|পটিয়া|agrabad|halishahar|pahartali|patenga|nasirabad|bahaddarhat|hathazari|sitakunda|patiya"
  };
  var TWIN_AREA = { "মিরপুর": "কুষ্টিয়া", "mirpur": "কুষ্টিয়া", "মোহাম্মদপুর": "মাগুরা", "mohammadpur": "মাগুরা" };
  // One name, two well-known places: never guessed.
  var EITHER = { "গাবতলী": ["ঢাকা", "বগুড়া"], "gabtoli": ["ঢাকা", "বগুড়া"], "gabtali": ["ঢাকা", "বগুড়া"], "শাহজাহানপুর": ["ঢাকা", "বগুড়া"], "শাজাহানপুর": ["ঢাকা", "বগুড়া"], "shahjahanpur": ["ঢাকা", "বগুড়া"] };
  var ALSO_NAMES = ["রুমা", "ruma", "মদন", "madan"].map(norm); // thanas that are common first names
  var GENERIC_THANA = /^(airport|university|new market|kotwali|bandar|cantonment|বন্দর|কোতয়ালি|sadar)$/i;
  var SUFFIX = "(?:র|ের|এর|তে|ে|য়)?";
  var NOT_PLACE_AFTER = "(?! (?:রোড|মহাসড়ক|হাইওয়ে|সড়ক|বাস|ব্যাংক|লেন|road|rd|highway|bank|lane|trunk))";

  function buildPlaces(districts, upazilas, upazilaEn) {
    var out = { districts: [], places: [], byNorm: {} };
    (districts || []).forEach(function (d) {
      out.byNorm[norm(d.bn)] = d.bn;
      var names = [d.bn, d.en].concat((ALIASES[d.bn] || "").split("|")).map(norm).filter(Boolean);
      out.districts.push({ bn: d.bn, names: names });
    });
    var known = {}; // normalised place → [district…]
    Object.keys(AREAS).forEach(function (bn) { AREAS[bn].split("|").forEach(function (a) { known[norm(a)] = { of: [bn], area: a }; }); });
    Object.keys(EITHER).forEach(function (a) { known[norm(a)] = { of: EITHER[a], area: a }; });
    Object.keys(upazilas || {}).forEach(function (raw) {
      var bn = out.byNorm[norm(raw)]; if (!bn) return;
      upazilas[raw].forEach(function (u) {
        if (/[()]/.test(u) || /সদর|sadar/i.test(u)) return;
        [u, (upazilaEn || {})[u]].forEach(function (label) {
          var k = norm(label || ""); if (!k || k.length < 4 || GENERIC_THANA.test(k) || ALSO_NAMES.indexOf(k) !== -1) return;
          if (out.districts.some(function (d) { return d.names.indexOf(k) !== -1; })) return; // same word as a district
          var hit = known[k];
          if (hit && hit.area) return;
          if (!hit) known[k] = { of: [bn] }; else if (hit.of.indexOf(bn) === -1) hit.of.push(bn);
        });
      });
    });
    Object.keys(known).forEach(function (k) { out.places.push({ name: k, of: known[k].of }); });
    return out;
  }
  function hitAt(text, name) { var m = new RegExp("(?:^| )" + esc(name) + SUFFIX + NOT_PLACE_AFTER + "(?= |$)", "u").exec(text); return m ? m.index : -1; }

  /** { district, zone: "dhaka"|"outside"|"", doubt } from address text. */
  function district(address, places) {
    var t = norm(address), zone = "";
    if (/ঢাকার? বাই?রে|outside dhaka/.test(t)) zone = "outside"; else if (/ঢাকার? ভ[িে]তরে|ঢাকার? মধ্যে|inside dhaka/.test(t)) zone = "dhaka";
    t = t.replace(/ঢাকার? (?:বাই?রে|ভ[িে]তরে|মধ্যে)|(?:outside|inside) dhaka/g, " ").replace(/বিভাগ [^ ]+|[^ ]+ (?:বিভাগ|division)(?= |$)/g, " ").replace(/\s+/g, " ").trim();
    var found = [];
    places.districts.forEach(function (d) {
      var at = -1, sure = false;
      d.names.forEach(function (n) {
        at = Math.max(at, hitAt(t, n));
        if (new RegExp("(?:^| )(?:(?:জেলা|zila|zilla|jela|district|dist) " + esc(n) + "|" + esc(n) + " (?:জেলা|zila|zilla|jela|district|dist))(?= |$)").test(t)) sure = true;
      });
      if (at >= 0 || sure) found.push({ bn: d.bn, at: at, sure: sure });
    });
    var spots = places.places.filter(function (p) { return hitAt(t, p.name) >= 0; });
    var pick = null, doubt = "";
    var sure = found.filter(function (f) { return f.sure; });
    if (sure.length === 1) return { district: sure[0].bn, zone: zone, doubt: "" };
    if (found.length) {
      found.sort(function (a, b) { return a.at - b.at; });
      var small = found.filter(function (f) { return DIVISIONS.indexOf(f.bn) === -1; }); // "গাজীপুর, ঢাকা": the division comes last
      var list = small.length ? small : found.filter(function (f) { return found.length === 1 || f.bn !== "ঢাকা"; });
      pick = list[list.length - 1].bn;
      if (list.length > 1) doubt = "একাধিক জেলার নাম আছে (" + found.map(function (f) { return f.bn; }).join(", ") + ")";
      var other = spots.filter(function (p) { return p.of.indexOf(pick) === -1; }), same = spots.filter(function (p) { return p.of.indexOf(pick) !== -1; });
      if (!doubt && other.length && !same.length && found.length === 1 && DIVISIONS.indexOf(pick) !== -1 && other[0].of.length === 1) doubt = "এলাকাটি " + other[0].of[0] + " জেলার হতে পারে";
    } else if (spots.length) {
      var common = spots.reduce(function (acc, p) { var x = acc.filter(function (d) { return p.of.indexOf(d) !== -1; }); return x.length ? x : acc; }, spots[0].of.slice());
      var agree = spots.every(function (p) { return p.of.indexOf(common[0]) !== -1; });
      if (common.length === 1) {
        pick = common[0];
        if (!agree) doubt = "এলাকার নাম একাধিক জেলায় মেলে";
        else {
          var twin = spots.length === 1 && TWIN_AREA[Object.keys(TWIN_AREA).filter(function (k) { return norm(k) === spots[0].name; })[0]];
          if (twin && !new RegExp(esc(spots[0].name) + " ?\\d|সেকসন|section|ডিওএইচএস|dohs").test(t)) doubt = twin + " জেলাতেও এই নামের এলাকা আছে";
        }
      } else doubt = "এলাকাটি কোন জেলার বোঝা যায়নি (" + common.join(" / ") + ")";
    }
    if (!pick && zone === "dhaka") pick = "ঢাকা";
    if (pick && zone && (pick === "ঢাকা") !== (zone === "dhaka")) doubt = doubt || "জেলা ও ঢাকার ভিতরে/বাইরে লেখা মিলছে না";
    return { district: pick || "", zone: zone, doubt: doubt };
  }

  /* ---------------- labels ---------------- */
  var NO = "(?:\\s*(?:নাম্বার|নম্বর|নাম্বর|নং|number|num|no\\.?))?";
  var LABELS = [
    ["keep", "(?:গ্রামের|থানার|জেলার|রোডের|এলাকার|বাবার|পিতার|স্বামীর|বাসার|বাড়ির|দোকানের|মার্কেটের|house|village|shop|father'?s?)\\s*(?:নাম|name)"],
    ["skip", "অর্ডার\\s*(?:আইডি|নং)|order\\s*id|সাবটোটাল|subtotal"],
    ["product", "(?:প্রোডাক্ট|প্রডাক্ট|পণ্য)(?:ের|টির)?\\s*(?:নাম|কোড|লিংক)?|products?(?:\\s*(?:name|code|link))?|item|sku|code|কোড|মডেল|model"],
    ["advance", "অগ্রিম|অ্যাডভান্স|এডভান্স|advance"],
    ["discount", "ডিসকাউন্ট|ছাড়|discount"],
    ["delivery", "(?:ডেলিভারি|ডেলিভারী|delivery|shipping|কুরিয়ার)(?:\\s*(?:চার্জ|charge|fee))?"],
    ["name", "(?:(?:আপনার|আমার|পূর্ণ|কাস্টমারের|কাস্টমার|ক্রেতার|গ্রাহকের|full|my|customer|receiver)\\s*)?(?:নাম|name|nam)"],
    ["phone", "(?:(?:আপনার|আমার|বিকল্প|my|alternative)\\s*)?(?:মোবাইল|মোবাঃ?|ফোন|হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ|mobile|mobail|phone|whatsapp|contact|cell|call|নাম্বার|নম্বর|number)" + NO],
    ["address", "(?:(?:আপনার|আমার|পূর্ণ|সম্পূর্ণ|বিস্তারিত|বর্তমান|ডেলিভারি|full|my|delivery|shipping)\\s*)*(?:ঠিকানা|ঠিকানাটা|address|addres|adress|adrs|thikana|লোকেশন|location)"],
    ["thana", "থানা|উপজেলা|thana|upazila|upozila"],
    ["district", "জেলা|zila|zilla|jela|district|dist"],
    ["division", "বিভাগ|division"],
    ["size", "সাইজ|সাইয|মাপ|size|লং|লম্বা|long"],
    ["colour", "কালার|রং|রঙ|colou?r"],
    ["qty", "পরিমাণ|পরিমান|সংখ্যা|qty|quantity"],
    ["total", "সর্বমোট|মোট(?:\\s*(?:দাম|টাকা|বিল))?|(?:grand\\s*)?total|bill|বিল"],
    ["price", "দাম|মূল্য|price"],
    ["note", "নোট|note|মন্তব্য"]
  ];
  var ANY = LABELS.map(function (l) { return "(" + l[1] + ")"; }).join("|");
  var WITH_SEP = new RegExp("(^|[\\s,;।|\\[(\\u27e7])(?:" + ANY + ")\\s*(?:[:：ঃ=]+\\s*[-–—]?|[-–—]+)\\s*", "giu");
  var BARE = new RegExp("^\\W{0,3}(?:" + ANY + ")(?:\\s+(?=\\S)|$)", "iu");
  function kindOf(groups) { for (var i = 0; i < LABELS.length; i++) if (groups[i] != null) return LABELS[i][0]; return ""; }

  /* ---------------- items ---------------- */
  var SIZE = "(?:3\\d|4\\d|5\\d|60|x{0,3}l|xs|s|m|free(?:\\s*size)?|ফ্রি(?:\\s*সাইজ)?)";
  var WORDNUM = { "এক": 1, "একটা": 1, "একটি": 1, "দুই": 2, "দুইটা": 2, "দুটি": 2, "দুইটি": 2, "দুটা": 2, "তিন": 3, "তিনটা": 3, "তিনটি": 3, "চার": 4, "চারটা": 4, "চারটি": 4, "পাঁচ": 5, "পাঁচটা": 5, "পাঁচটি": 5 };
  function sizeIn(s, labelled) {
    var t = digits(s).toLowerCase().trim();
    var m = new RegExp("^(?:" + (labelled ? "হবে\\s*|body\\s*|বডি\\s*" : "") + ")?(" + SIZE + ")(?:\\s*(?:inch|ইঞ্চি|\"|''))?$").exec(t) || new RegExp("(?:সাইজ|মাপ|লং|লম্বা|size|long)\\s*(?:হবে\\s*)?(" + SIZE + ")(?![a-z0-9])").exec(t) || new RegExp("(?:^|[^a-z0-9])(" + SIZE + ")\\s*(?:সাইজ|ইঞ্চি|size|inch)").exec(t);
    if (!m && labelled) m = new RegExp("(?:^|[^a-z0-9])(" + SIZE + ")(?![a-z0-9])").exec(t);
    return m ? m[1].toUpperCase() : "";
  }
  function qtyIn(s, labelled) {
    var t = digits(s).toLowerCase();
    var m = /(?:^|[^\d])(\d{1,2})\s*(?:পিস|পিছ|পিচ|পিজ|টা|টি|খানা|pcs|pc|pieces?|pis|ta)(?![a-z\p{L}])/u.exec(t) || (labelled && /^\D{0,3}(\d{1,2})(?!\d)/.exec(t));
    if (m) return Number(m[1]) || 0;
    var w = new RegExp("(?:^|\\s)(" + Object.keys(WORDNUM).sort(function (a, b) { return b.length - a.length; }).join("|") + ")(?:\\s*(?:পিস|পিছ|পিচ|সেট))?(?=\\s|$)", "u").exec(nfc(s));
    return w && (labelled || /টা|টি|পিস|পিছ|পিচ|সেট/.test(w[0])) ? WORDNUM[w[1]] : 0;
  }
  function moneyIn(s, labelled) {
    var t = digits(s).replace(/(\d),(?=\d{2,3})/g, "$1");
    var m = /(?:৳|tk\.?|bdt)\s*(\d{2,6})(?!\d)/i.exec(t) || /(?:^|\D)(\d{2,6})\s*(?:টাকা|টাকায়|taka|tk|৳|\/-|\/=)/i.exec(t) || (labelled && /(\d{2,6})(?!\d)/.exec(t));
    return m ? Number(m[1]) : 0;
  }
  var COLOURS = { "কালো": "black", "ব্ল্যাক": "black", "সাদা": "white", "হোয়াইট": "white", "লাল": "red", "রেড": "red", "মেরুন": "maroon", "নেভি": "navy", "নেভী": "navy", "নীল": "blue", "ব্লু": "blue", "আকাশি": "sky blue", "আকাশী": "sky blue", "গোলাপি": "pink", "গোলাপী": "pink", "পিংক": "pink", "পিচ": "peach", "বেগুনি": "purple", "বেগুনী": "purple", "ল্যাভেন্ডার": "lavender", "ধূসর": "grey", "ছাই": "grey", "অ্যাশ": "grey", "এশ": "grey", "ash": "grey", "gray": "grey", "গ্রে": "grey", "কফি": "coffee", "বাদামি": "brown", "ব্রাউন": "brown", "অলিভ": "olive", "সবুজ": "green", "টিল": "teal", "ক্যামেল": "camel", "ম্যাজেন্টা": "magenta", "চারকোল": "charcoal", "বেইজ": "beige", "রয়েল": "royal", "হলুদ": "yellow", "সিলভার": "silver", "খাকি": "khaki", "মিন্ট": "mint" };
  var COLOUR_MAP = {}; Object.keys(COLOURS).forEach(function (k) { COLOUR_MAP[norm(k)] = COLOURS[k]; });
  var COLOUR_WORDS = {}; Object.keys(COLOURS).forEach(function (k) { COLOURS[k].split(" ").forEach(function (w) { COLOUR_WORDS[w] = 1; }); }); ["dark", "light", "royal", "rose", "indigo", "burgundy", "multicolor"].forEach(function (w) { COLOUR_WORDS[w] = 1; });
  function colourWords(s) { return norm(s).split(" ").map(function (w) { return COLOUR_MAP[w] || w; }).join(" ").split(" ").filter(function (w) { return COLOUR_WORDS[w]; }); }
  /** The one product colour these words mean, or "" when none or several fit. */
  function matchColour(text, labels) {
    var t = " " + norm(text) + " ";
    var exact = labels.filter(function (l) { return norm(l) && t.indexOf(" " + norm(l) + " ") !== -1; }).sort(function (a, b) { return norm(b).length - norm(a).length; });
    if (exact.length) return exact[0];
    var want = colourWords(text); if (!want.length) return "";
    var hits = labels.filter(function (l) { var w = norm(l).replace(/gray/g, "grey").split(" "); return want.every(function (x) { return w.indexOf(x) !== -1; }); });
    var same = hits.filter(function (l) { return norm(l).split(" ").length === want.length; });
    return same.length === 1 ? same[0] : hits.length === 1 ? hits[0] : "";
  }
  function matchSize(want, sizes) {
    sizes = (sizes || []).map(String);
    if (!want) return "";
    var w = String(want).toLowerCase().replace(/ফ্রি.*/, "free").replace(/^free.*/, "free");
    var same = sizes.filter(function (s) { return s.toLowerCase() === w; })[0];
    return same || sizes.filter(function (s) { return new RegExp("(?:^|[^a-z0-9])" + esc(w) + "(?![a-z0-9])", "i").test(s.split("(")[0]) || (w === "free" && /free/i.test(s)); })[0] || "";
  }
  function matchType(text, types) {
    var t = norm(text);
    if (/(?:সুধু|only)/.test(t)) { var only = types.filter(function (x) { return /only/i.test(x); }); if (only.length === 1) return only[0]; }
    var direct = types.filter(function (x) { return (" " + t + " ").indexOf(" " + norm(x) + " ") !== -1; }).sort(function (a, b) { return b.length - a.length; })[0];
    if (direct) return direct;
    return /ফুল সেট|full set|ফুলসেট|fullset/.test(t) ? types.filter(function (x) { return /^full/i.test(x); })[0] || "" : "";
  }

  /** Replaces product links, SKUs and full product names in the text with ⟦index⟧ marks. */
  function markProducts(text, catalog) {
    var ids = {};
    catalog.forEach(function (c, i) { var id = String(c.p.id || "").toLowerCase(); if (id && ids[id] == null) ids[id] = i; });
    var badLink = false;
    var out = text.replace(/(?:https?:\/\/|www\.|muslimabaya\.com\/)\S+/gi, function (url) {
      var u = url; try { u = decodeURIComponent(url); } catch (e) {}
      var parts = u.split(/[\/?#&=]+/).map(function (x) { return x.replace(/\.html$/i, "").replace(/[)\],।.]+$/, "").toLowerCase(); });
      for (var i = parts.length - 1; i >= 0; i--) if (parts[i] && Object.prototype.hasOwnProperty.call(ids, parts[i])) return " ⟦" + ids[parts[i]] + "⟧ ";
      badLink = true; return " ";
    });
    catalog.map(function (c, i) { return { i: i, w: nfc(c.p.name).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean) }; }).filter(function (x) { return x.w.length > 1; })
      .sort(function (a, b) { return b.w.join(" ").length - a.w.join(" ").length; })
      .forEach(function (x) {
        // Names are never matched across lines or inside a mark already made.
        out = out.replace(new RegExp("(?<![" + LETTER + "\\u27e6])" + x.w.map(esc).join("[^\\p{L}\\p{M}\\p{N}\\n\\u27e6\\u27e7]+") + "(?![" + LETTER + "])", "giu"), " ⟦" + x.i + "⟧ ");
      });
    Object.keys(ids).filter(function (id) { return /[\d-]/.test(id) && id.length >= 4; }).sort(function (a, b) { return b.length - a.length; }).forEach(function (id) {
      out = out.replace(new RegExp("(?<![\\w\\-])" + esc(id) + "(?![\\w\\-])", "gi"), " ⟦" + ids[id] + "⟧ ");
    });
    return { text: out, badLink: badLink };
  }

  /* ---------------- segment tests ---------------- */
  var GREETING = /^(?:আস+[\s]*সালামু?|আসসালা|সালাম|ওয়ালাইকুম|assala|salam|hi+|hello|hey|hlw|জি|জ্বি|ji|yes|হ্যাঁ|হা|ok|okay|ওকে|আচ্ছা|আপু|আপা|ভাইয়া|ভাই|apu|vaiya|bhaiya|ধন্যবাদ|thanks?|thank you|dhonnobad|please|প্লিজ)(?=$|[\s,।!.])/i;
  var SENTENCE = /[?？]|নিব|নেব|নিতে|লাগবে|চাই|চাচ্ছি|দিবেন|দেবেন|দিয়েন|দিয়েন|পাঠা|করবেন|করেন|করব|অর্ডার|কনফার্ম|বিকাশ|নগদ|কত|কবে|ডেলিভারি|ডেলিভারী|আগে কল|\b(?:order|confirm|please|want|need|send|deliver\w*|nibo|lagbe|chai|diben|bkash|nagad|trxid|txn|koto|kobe|cod|cash on)\b/i;
  var ADDRESS_WORD = /জেলা|থানা|উপজেলা|রোড|সড়ক|গলি|গ্রাম|ইউনিয়ন|বাসা|বাড়ি|বাড়ী|ফ্ল্যাট|ফ্লাট|সেক্টর|ব্লক|পোস্ট|ডাকঘর|বাজার|কলেজ|স্কুল|মাদ্রাসা|মসজিদ|সদর|তলা|লেন|মোড়|এলাকা|হাউজ|হাউস|পাশে|সামনে|বিপরীতে|\b(?:house|home|road|rd|sector|block|flat|floor|village|vill|post|po|ps|thana|upazila|zila|district|bazar|bazaar|sadar|lane|school|college|mosque|area|para|near|tower|apartment|holding|ward)\b/i;
  var PLACE_END = /(?:পুর|গঞ্জ|নগর|পাড়া|বাজার|হাট|গাঁও|গাও|খালী|খালি|ডাঙ্গা|বাড়ী|বাড়ি|কান্দি|চর|তলী|পট্টি|pur|ganj|gonj|nagar|nogor|para|bazar|hat|gaon|khali|danga|kandi)$/i;
  var NAME_NOT_PLACE = /^(?:নূপুর|নুপুর|nupur|noopur)$/i;

  function parse(input, ctx) {
    ctx = ctx || {};
    var catalog = ctx.catalog || [], places = ctx.places || buildPlaces(ctx.districts, ctx.upazilas, ctx.upazilaEn);
    var out = { full: false, name: "", phone: "", phone2: "", address: "", district: "", zone: "", items: [], query: "", loose: null, stated: 0, total: 0, charge: null, discount: 0, advance: 0, rest: [], doubts: [], siteOrder: false };
    var text = nfc(input).replace(/\r\n?/g, "\n");
    out.siteOrder = /অর্ডার আইডি\s*[:：]|New order\s*[–-]\s*Muslim Abaya|\bMA-\d{8}-\d{3,}/i.test(text);
    var headerPhone = "", own = ctx.ownPhones || []; // the shop's own numbers are never the customer's
    // Copying several WhatsApp messages adds "[4:10 PM, 12/30/2026] Name: " before each one.
    text = text.split("\n").map(function (l) {
      var m = /^\s*\[[^\]]*\d{1,2}[:.]\d{2}[^\]]*\]\s*([^:\n]{1,60}):\s?/.exec(l) || /^\s*\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4},?\s+\d{1,2}[:.]\d{2}[^-\n]{0,12}-\s*([^:\n]{1,60}):\s?/.exec(l);
      if (!m) return l;
      var p = digits(m[1]).match(PHONE); if (p && !headerPhone && own.indexOf(phoneOf(p[0])) === -1) headerPhone = phoneOf(p[0]);
      return l.slice(m[0].length);
    }).filter(function (l) { return !/^\s*(?:New order\s*[–-].*|<Media omitted>|\[[^\]]*\]|.*ওয়েবসাইটে অর্ডার করেছি।?)\s*$/i.test(l); }).join("\n").replace(/[*_~]{1,3}(?=\S)|(?<=\S)[*~]{1,3}/g, "");

    var marked = markProducts(text, catalog); text = marked.text;
    var phones = [];
    // Bangla digits are one character each, so positions in digits(text) and text agree.
    var flat = digits(text), cut = "", last = 0;
    flat.replace(PHONE, function (m, at) { var p = phoneOf(m); if (!p) return m; if (phones.indexOf(p) === -1 && own.indexOf(p) === -1) phones.push(p); cut += text.slice(last, at) + "\u0002"; last = at + m.length; return m; });
    text = cut + text.slice(last);
    out.phone = phones[0] || headerPhone; out.phone2 = phones[1] || "";

    // One label per line.
    var labelled = 0;
    text = text.replace(WITH_SEP, function (m, pre) {
      var g = Array.prototype.slice.call(arguments, 2, 2 + LABELS.length), k = kindOf(g);
      if (k === "keep") return m;
      if (k !== "skip") labelled++;
      return (pre === "\u27e7" ? pre : "") + "\n\u0001" + k + "\u0001";
    });
    text = text.replace(new RegExp("\u0002\\s*(?=(?:" + ANY + ")\\s+\\S)", "giu"), "\u0002\n"); // "… 017… ঠিকানা মিরপুর"
    var lines = text.split("\n").map(function (l) {
      var m = /^\s*\u0001(\w+)\u0001(.*)$/.exec(l); if (m) return { kind: m[1], value: m[2] };
      var b = BARE.exec(l);
      if (b) { var k = kindOf(b.slice(1, 1 + LABELS.length)); if (/^(name|phone|address|size|colour|qty|advance|district)$/.test(k) && !SENTENCE.test(l)) { labelled++; return { kind: k, value: l.slice(b[0].length) }; } }
      return { kind: "", value: l };
    });

    var events = [], addr = [], extra = [], waiting = "", nameLoose = null;
    function ev(k, v, src) { events.push({ k: k, v: v, src: src }); }
    function products(s) { return s.replace(/⟦(\d+)⟧/g, function (_, i) { ev("product", Number(i)); return " , "; }); }
    function isPlace(p) { var d = district(p, places); return !!(d.district || d.zone || /কোন জেলার/.test(d.doubt)); }
    function looksName(p) {
      if (p.length < 2 || p.length > 40 || /\d/.test(digits(p)) || SENTENCE.test(p) || GREETING.test(p) || ADDRESS_WORD.test(p) || isPlace(p)) return false;
      var w = p.split(" "); if (w.length > 5 || colourWords(p).length === w.length) return false;
      return !w.some(function (x) { return PLACE_END.test(x) && !NAME_NOT_PLACE.test(x); });
    }
    function itemBits(s) {
      var got = false, v;
      if ((v = sizeIn(s))) { ev("size", v); got = true; }
      if ((v = qtyIn(s))) { ev("qty", v); got = true; }
      if ((v = moneyIn(s))) { ev("price", v); got = true; }
      return got;
    }
    function free(line, nearPhone) {
      line.replace(/⟦(\d+)⟧/g, ",\u0003$1,").split(/[,;|\n\u0002]|।/).forEach(function (raw) {
        if (raw.charAt(0) === "\u0003") { ev("product", Number(raw.slice(1))); return; } // in reading order, so "A ৫২, B ৩৮" keeps each size with its product
        if (/^\s*(?:[()\s]*|\d{1,2}[.)]|বিকল্প|অথবা|or)\s*$/i.test(raw)) return; // list numbers and joining words
        var p = clean(raw.replace(/\s+(?:ও|আর|এবং|and)\s*$/i, "")); if (!p) return;
        var b = BARE.exec(p), bk = b && b[0].length < p.length ? kindOf(b.slice(1, 1 + LABELS.length)) : "";
        if (bk === "colour" && colourWords(p.slice(b[0].length)).length) { ev("colour", p.slice(b[0].length)); return; }
        var wordy = ADDRESS_WORD.test(p), soloSize = sizeIn(p) && p.split(" ").length <= 3;
        if (!wordy || soloSize) {
          if (itemBits(p)) { ev("text", p); if (p.split(" ").length > 6 || SENTENCE.test(p)) extra.push(p); return; }
          var cw = colourWords(p); if (cw.length && cw.length === norm(p).split(" ").length) { ev("text", p); return; }
          if (/^(?:শুধু|only|ফুল সেট|full set)/i.test(p) || /(?:ফুল সেট|full set|only)$/i.test(p)) { ev("text", p); return; }
        }
        if (GREETING.test(p) && !wordy && p.split(" ").length <= 8 && !SENTENCE.test(p)) return;
        if (SENTENCE.test(p) && !(wordy && /\d/.test(digits(p)))) { ev("text", p); extra.push(p); return; }
        if (!out.name && looksName(p) && !addr.length) { out.name = p; return; }
        if (!out.name && looksName(p) && nearPhone && !nameLoose) { nameLoose = p; return; }
        addr.push(p);
      });
    }

    // "শ্যামলী / 017… / বাসা ৫…": a first line alone above the number is the name, even when an area has the same name
    // (শ্যামলী, বনানী), as long as the address itself follows. A district name there stays part of the address.
    var filled = lines.filter(function (l) { return clean(l.value.replace(/\u0002/g, " ")) || l.value.indexOf("\u0002") !== -1; });
    if (filled.length > 2 && !filled[0].kind && !/[\u0002,;|⟦]/.test(filled[0].value) && /^\s*\u0002/.test(filled[1].value) && !lines.some(function (l) { return l.kind === "name"; })) {
      var top = clean(filled[0].value), rest = filled.slice(2).some(function (l) { return l.kind === "address" || (!l.kind && (ADDRESS_WORD.test(l.value) || district(l.value, places).district)); });
      var isDistrict = places.districts.some(function (d) { return d.names.indexOf(norm(top)) !== -1; });
      if (rest && !isDistrict && top.length > 1 && top.length <= 40 && top.split(" ").length <= 4 && !/\d/.test(digits(top)) && !ADDRESS_WORD.test(top) && !SENTENCE.test(top) && !GREETING.test(top) && !colourWords(top).length) { out.name = top; filled[0].value = ""; }
    }

    lines.forEach(function (l, i) {
      var v = clean(l.value.replace(/\u0002/g, " ")), k = l.kind;
      if (!k && waiting && v) { k = waiting; }
      waiting = "";
      if (!k) { if (!clean(l.value) && l.value.indexOf("\u0002") === -1) return; free(l.value, /\u0002/.test((lines[i - 1] || {}).value || "") || /\u0002/.test((lines[i + 1] || {}).value || "") || /\u0002/.test(l.value)); return; }
      if (!v && k !== "phone" && k !== "skip") { waiting = k; return; }
      if (k === "skip") return;
      if (k === "name") { var bits = l.value.split(/[\u0002,;|]/); if (!out.name) out.name = clean(bits[0]).slice(0, 80); if (bits.length > 1) free(bits.slice(1).join(","), false); }
      else if (k === "phone") { if (v) free(l.value, true); }
      else if (k === "address") { products(l.value).split(/[;|\u0002]/).forEach(function (p) { p = clean(p); if (p) addr.push(p); }); }
      else if (k === "thana") addr.push("থানা: " + v);
      else if (k === "district") addr.push("জেলা: " + v);
      else if (k === "division") addr.push("বিভাগ: " + v);
      else if (k === "size") { var s = sizeIn(v, true); if (s) ev("size", s); else ev("text", v); itemRest(v); }
      else if (k === "colour") { ev("colour", v); products(l.value); itemRest(v); }
      else if (k === "qty") { var q = qtyIn(v, true); if (q) ev("qty", q); products(l.value); }
      else if (k === "price") { var m = moneyIn(v, true); if (m) ev("price", m); products(l.value); }
      else if (k === "total") out.total = Math.max(out.total, moneyIn(v, true)); // "মোট দাম" then "সর্বমোট": the last sum is the larger
      else if (k === "advance") out.advance = moneyIn(v, true);
      else if (k === "discount") out.discount = moneyIn(v, true);
      else if (k === "delivery") { var fee = moneyIn(v, true); if (fee) out.charge = fee; else if (/ফ্রি|free|^\D*0\D*$/i.test(digits(v))) out.charge = 0; if (/ঢাকা|dhaka/i.test(v)) addr.push("(" + v + ")"); }
      else if (k === "note") extra.push(v);
      else if (k === "product") { var had = /⟦\d+⟧/.test(l.value), left = clean(products(l.value)); if (!had) { ev("query", v); itemBits(v); ev("text", v); } else if (left) { itemBits(left); ev("text", left); } }
      function itemRest(x) { var qn = qtyIn(x); if (qn) ev("qty", qn); }
    });
    if (!out.name && nameLoose) out.name = nameLoose; else if (nameLoose) addr.push(nameLoose);

    /* address */
    var seen = {};
    out.address = addr.filter(function (p) { var k = norm(p); if (!k || seen[k]) return false; seen[k] = 1; return true; }).join(", ").replace(/\s+([,)])/g, "$1");
    var d = district(out.address, places);
    out.district = d.district; out.zone = d.zone;
    if (out.address && d.doubt) out.doubts.push("জেলা মিলিয়ে নিন: " + d.doubt);
    else if (out.address && !d.district) out.doubts.push("ঠিকানা থেকে জেলা বোঝা যায়নি, জেলা বেছে দিন");

    /* products with their size, colour, quantity */
    var cur = null, base = { texts: [] }, list = [], queries = [];
    events.forEach(function (e) {
      if (e.k === "product") { cur = list.filter(function (x) { return x.index === e.v; })[0]; if (!cur) { cur = { index: e.v, texts: [] }; list.push(cur); } return; }
      var t = cur || base;
      if (e.k === "query") queries.push(e.v);
      else if (e.k === "text") t.texts.push(e.v);
      else if (e.k === "colour") { t.colour = e.v; t.texts.push(e.v); }
      else if (e.k === "size") { if (!t.size) t.size = e.v; else if (t.size !== e.v) t.sizes = (t.sizes || [t.size]).concat(e.v); }
      else if (e.k === "qty") t.qty = e.v;
      else if (e.k === "price") t.price = Math.max(t.price || 0, e.v);
    });
    if (!list.length && queries.length) { // "প্রোডাক্ট: butterfly abaya": only when every word fits exactly one product
      var words = norm(queries[0]).split(" ").filter(function (w) { return w.length > 1 && !COLOUR_MAP[w]; });
      var hits = words.length ? catalog.map(function (c, i) { return { i: i, h: " " + norm(c.p.name + " " + (c.p.id || "")) + " " }; }).filter(function (c) { return words.every(function (w) { return c.h.indexOf(" " + w + " ") !== -1; }); }) : [];
      if (hits.length === 1 && words.length > 1) list.push({ index: hits[0].i, texts: [] });
      out.query = queries[0];
    }
    if (list.length === 1) { var one = list[0]; ["size", "colour", "qty", "price", "sizes"].forEach(function (f) { if (!one[f] && base[f]) one[f] = base[f]; }); one.texts = one.texts.concat(base.texts); }
    out.stated = list.length ? 0 : base.price || out.total || 0;
    out.items = list.map(function (x) {
      var c = catalog[x.index], p = c.p, about = x.texts.join(" , ");
      var labels = (ctx.coloursOf ? ctx.coloursOf(p) : []).map(function (v) { return v.label; });
      var types = p.priceByType ? Object.keys(p.priceByType) : [], sizes = p.lengthSizes || p.sizes || [];
      var it = { index: x.index, qty: x.qty || 1, wantSize: x.size || "", doubts: [] };
      it.colour = matchColour(x.colour || about, labels) || (labels.length === 1 ? labels[0] : "");
      it.needColour = labels.length > 0 && !it.colour;
      it.type = matchType(about, types); it.typeSure = !types.length || types.length === 1 || !!it.type; it.said = x.price || 0;
      if (!it.type && types.length) { it.type = types.indexOf("Full Set") !== -1 ? "Full Set" : types[0]; if (types.length > 1) it.doubts.push("ধরন ধরা হয়েছে “" + it.type + "”, মিলিয়ে নিন"); }
      it.price = Number(types.length ? p.priceByType[it.type] : p.price) || 0;
      it.size = matchSize(x.size, sizes) || (sizes.length === 1 && !x.size ? String(sizes[0]) : "");
      if (x.size && !it.size) it.doubts.push("সাইজ " + x.size + " এই পণ্যে নেই");
      else if (!it.size && sizes.length) it.doubts.push("সাইজ লেখা নেই");
      it.sizeSure = !sizes.length || (!!it.size && !x.sizes);
      if (x.sizes) it.doubts.push("একাধিক সাইজ লেখা আছে (" + x.sizes.join(", ") + ")");
      if (x.price && it.price && x.price !== it.price && x.price !== it.price * it.qty) it.doubts.push("মেসেজে ৳" + x.price + " লেখা, বসানো হয়েছে তালিকার দাম ৳" + it.price);
      return it;
    });
    if (!list.length) out.loose = { size: base.size || "", qty: base.qty || 0, text: base.texts.join(" , ") };
    if (marked.badLink && !list.length) out.doubts.push("মেসেজের লিংকের পণ্যটি তালিকায় পাওয়া যায়নি");
    out.rest = extra.filter(function (x) { return x.split(" ").length > 1; });
    // A bare address stays a bare address; only a real message fills the whole form.
    out.full = !!(phones.length || labelled || list.length || headerPhone);
    return out;
  }

  /**
   * The shop's own order summary, as sent to a customer, checked line by line. Everything must be written and the
   * total must be exactly products + delivery − discount; otherwise "problems" says what to correct and nothing is made.
   * delivery = { dhaka, outside, freeQty }. Returns { problems, items:[{index,type,price,qty,size,colour}], charge, discount, advance, total }.
   */
  function settle(r, catalog, delivery) {
    var out = { problems: [], items: [], charge: 0, discount: r.discount || 0, advance: r.advance || 0, total: r.total || 0 }, P = out.problems;
    if (r.name.length < 2) P.push("নাম লেখা নেই");
    if (!r.phone) P.push("ক্রেতার সঠিক মোবাইল নম্বর নেই");
    if (r.address.length < 8) P.push("পূর্ণ ঠিকানা নেই");
    if (!r.items.length) P.push(r.query ? "“" + r.query + "” কোন পণ্য তা নিশ্চিত হওয়া যায়নি, পণ্যের কোড লিখুন" : "পণ্যের কোড বা পুরো নাম নেই");
    r.items.forEach(function (it) {
      var name = catalog[it.index].p.name;
      if (it.needColour) P.push("“" + name + "”: রং লেখা নেই বা মেলেনি");
      if (!it.sizeSure) P.push("“" + name + "”: " + (it.wantSize ? "সাইজ " + it.wantSize + " মেলেনি" : "সাইজ লেখা নেই"));
      if (it.qty > 100) P.push("“" + name + "”: পরিমাণ ঠিক নেই");
    });
    if (!out.total) P.push("মোট টাকা লেখা নেই");
    if (r.items.length > 8) P.push("একসাথে ৮টির বেশি আলাদা পণ্য হাতে তুলতে হবে");
    if (P.length) return out;

    var qty = r.items.reduce(function (n, it) { return n + it.qty; }, 0), charges;
    var free = delivery.freeQty > 0 && qty >= delivery.freeQty;
    if (r.charge != null) charges = [r.charge];
    else if (free) charges = [0];
    else if (r.district || r.zone) charges = [(r.district ? r.district === "ঢাকা" : r.zone === "dhaka") ? delivery.dhaka : delivery.outside];
    else charges = [delivery.dhaka, delivery.outside];
    // The prices each line may have: the list price of the written type, or the price the shop itself wrote.
    var options = r.items.map(function (it) {
      var p = catalog[it.index].p, types = p.priceByType ? Object.keys(p.priceByType) : [];
      var list = (it.typeSure ? [it.type] : types).map(function (t) { return { type: t, price: Number(types.length ? p.priceByType[t] : p.price) || 0 }; });
      if (it.said) {
        var same = list.filter(function (o) { return o.price === it.said || o.price * it.qty === it.said; });
        if (same.length) return same;
        if (list.length === 1) return [{ type: list[0].type, price: it.said }].concat(it.qty > 1 && it.said % it.qty === 0 ? [{ type: list[0].type, price: it.said / it.qty }] : []);
      }
      return list;
    });
    var fits = [], tried = 0;
    (function walk(i, picked, sum) {
      if (tried++ > 5000) return;
      if (i === options.length) { charges.forEach(function (c) { if (sum + c - out.discount === out.total) fits.push({ picked: picked, charge: c }); }); return; }
      options[i].forEach(function (o) { if (o.price > 0) walk(i + 1, picked.concat(o), sum + o.price * r.items[i].qty); });
    })(0, [], 0);
    if (fits.length !== 1) {
      var first = options.reduce(function (n, o, i) { return n + (o[0] ? o[0].price : 0) * r.items[i].qty; }, 0);
      P.push(fits.length ? "পণ্যের ধরন (Full Set / Abaya Only) লিখে দিন" : "মোট মিলছে না: লেখা ৳" + out.total + ", হিসাবে পণ্য ৳" + first + " + ডেলিভারি ৳" + charges.join("/") + (out.discount ? " − ছাড় ৳" + out.discount : ""));
      return out;
    }
    if (out.advance > out.total) { P.push("অগ্রিম মোট টাকার বেশি"); return out; }
    out.charge = fits[0].charge;
    out.items = r.items.map(function (it, i) { return { index: it.index, type: fits[0].picked[i].type, price: fits[0].picked[i].price, qty: it.qty, size: it.size, colour: it.colour }; });
    return out;
  }

  /**
   * The stock panel's name for a plain size: "48" → "Body 48 · Length 48 · Sleeve 18". Only for products whose own size
   * list is their body sizes; on others a plain number is the length (or unclear), so "" is returned and nothing is guessed.
   * Length, sleeve and palazzo are added when the product has just one of each.
   */
  function stockSize(p, size) {
    var list = function (v) { return (Array.isArray(v) ? v : []).map(function (x) { return String(x).trim(); }).filter(Boolean); };
    var sizes = list(p && p.sizes), body = list(p && p.bodySizes), s = String(size || "").trim();
    if (!/^\d{2}$/.test(s) || !sizes.length || !body.length || (p.lengthSizes && p.lengthSizes.length) || !sizes.every(function (x) { return body.indexOf(x) !== -1; })) return "";
    return ["Body " + s].concat([["Length", p.dressLengths], ["Sleeve", p.sleeveSizes], ["Palazzo", p.palazzoLengths]].map(function (x) { var v = list(x[1]); return v.length === 1 ? x[0] + " " + v[0] : ""; })).filter(Boolean).join(" · ");
  }

  var api = { stockSize: stockSize, parse: parse, settle: settle, district: district, buildPlaces: buildPlaces, matchColour: matchColour, matchSize: matchSize, matchType: matchType };
  root.MaOrderPaste = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
