/* Spoken new-order alert (loaded by admin-app.js only when there is something to say).
   Three ways, best first:
   1) the device's own Bangla voice (Android phones, Microsoft Edge) reads the whole sentence;
   2) no Bangla voice (usual on Chrome for Windows): ready-made Bangla recordings in audio/order-voice/
      are played one after another: sentence, each part of the name, the amount;
   3) a name that has no recording is read by the browser's Hindi/English voice between the recordings.
   The recordings are made by scripts/build-order-voice.py from the lists below. */
(function (root) {
  "use strict";
  var DIR = "/audio/order-voice/";
  // file name = first Latin spelling | Bangla | other Latin spellings
  var NAMES = [
    "ayesha|আয়েশা|aysha aisha ayisha aesha aycha", "fatema|ফাতেমা|fatima fatama fathema phatema", "khadija|খাদিজা|khadiza khatija kadija", "mariam|মরিয়ম|maryam moriom mariyam moriam morium marium",
    "sumaiya|সুমাইয়া|sumaya sumiya somaiya", "sadia|সাদিয়া|sadiya sadiah", "nusrat|নুসরাত|nushrat nusrath", "jannat|জান্নাত|zannat jannath jannatul zannatul", "tasnim|তাসনিম|tasneem taznim", "tanjila|তানজিলা|tanzila",
    "sharmin|শারমিন|sarmin sharmeen", "nasrin|নাসরিন|nasreen nasrine", "yasmin|ইয়াসমিন|iasmin yesmin yeasmin jasmin jesmin jasmine", "shirin|শিরিন|shireen sirin", "parvin|পারভীন|parveen parvine", "shahnaz|শাহনাজ|shanaz sahnaz shahanaz",
    "rokeya|রোকেয়া|rokea rukaiya rukaya rukeya", "rabeya|রাবেয়া|rabea rabia rabiya", "salma|সালমা|", "sultana|সুলতানা|soltana", "begum|বেগম|begom", "khatun|খাতুন|khatoon katun", "akter|আক্তার|akther aktar akhter akhtar actar", "banu|বানু|bano",
    "bibi|বিবি|", "nahar|নাহার|naher", "jahan|জাহান|", "ara|আরা|", "islam|ইসলাম|eslam", "rahman|রহমান|rohman rahaman", "ahmed|আহমেদ|ahmad ahamed ahmmed", "hossain|হোসেন|hossen hosen hussain hosain husain hussen", "hasan|হাসান|hassan",
    "ali|আলী|aly", "khan|খান|", "chowdhury|চৌধুরী|chowdhuri choudhury chaudhury chowdury", "mia|মিয়া|miah miya mea", "sarkar|সরকার|sarker sorkar", "sikder|শিকদার|shikder sikdar", "mollah|মোল্লা|molla mulla", "sheikh|শেখ|shekh sheik shaikh",
    "uddin|উদ্দিন|udin", "haque|হক|hoque huq hoq haq", "alam|আলম|", "kabir|কবির|kobir", "karim|করিম|korim", "rahim|রহিম|rohim", "abdul|আব্দুল|abdool abdol", "abdullah|আব্দুল্লাহ|abdulla", "mohammad|মোহাম্মদ|mohammed muhammad md mohamad mohd muhammed",
    "mst|মোসাম্মৎ|most mosammat mosammot musammat mossammat", "rafiqul|রফিকুল|rofiqul rafikul rofikul", "shafiqul|শফিকুল|shofiqul safiqul shafikul", "nazrul|নজরুল|nozrul", "aminul|আমিনুল|", "saiful|সাইফুল|", "jahangir|জাহাঙ্গীর|jahangeer", "mizanur|মিজানুর|mijanur",
    "habibur|হাবিবুর|", "mahbub|মাহবুব|mahabub", "masud|মাসুদ|masood", "rana|রানা|", "sohel|সোহেল|shohel", "rubel|রুবেল|", "sumon|সুমন|suman shumon", "sajib|সজীব|sojib shojib", "rakib|রাকিব|", "sakib|সাকিব|shakib", "arif|আরিফ|", "asif|আসিফ|",
    "imran|ইমরান|emran", "faruk|ফারুক|faruq farooq", "mamun|মামুন|", "shahin|শাহিন|sahin shaheen", "milon|মিলন|milan", "ripon|রিপন|", "liton|লিটন|", "jamal|জামাল|", "kamal|কামাল|", "babul|বাবুল|", "anwar|আনোয়ার|anowar anower anwer", "delwar|দেলোয়ার|delowar delower",
    "monir|মনির|", "monira|মনিরা|munira", "zakir|জাকির|jakir", "nur|নূর|noor nour", "nurun|নুরুন|", "nurul|নুরুল|", "nurjahan|নুরজাহান|noorjahan", "amena|আমেনা|amina", "halima|হালিমা|", "hasina|হাসিনা|", "rahima|রহিমা|rohima", "karima|করিমা|", "salina|সেলিনা|selina",
    "taslima|তাসলিমা|", "tahmina|তাহমিনা|", "farzana|ফারজানা|farjana", "farhana|ফারহানা|", "rehana|রেহানা|", "ruksana|রুকসানা|rukhsana roksana ruxana", "shabnam|শবনম|sabnam shobnom", "sabina|সাবিনা|", "sabrina|সাবরিনা|", "samira|সামিরা|", "samia|সামিয়া|samiya",
    "lamia|লামিয়া|lamiya", "nadia|নাদিয়া|nadiya", "sania|সানিয়া|saniya", "tania|তানিয়া|taniya", "sonia|সোনিয়া|soniya", "maria|মারিয়া|mariya", "afia|আফিয়া|afiya", "raisa|রাইসা|", "nafisa|নাফিসা|nafesa", "anika|আনিকা|", "anisa|আনিসা|", "arifa|আরিফা|", "asma|আসমা|",
    "afroza|আফরোজা|afroja", "afrin|আফরিন|afreen", "bithi|বীথি|", "bristi|বৃষ্টি|brishti", "champa|চম্পা|", "dilruba|দিলরুবা|", "dina|দিনা|", "ela|এলা|", "eva|ইভা|", "eti|ইতি|", "farida|ফরিদা|forida", "ferdousi|ফেরদৌসী|ferdowsi", "ferdous|ফেরদৌস|ferdaus ferdus",
    "habiba|হাবিবা|", "hafsa|হাফসা|", "hena|হেনা|", "hira|হীরা|", "humaira|হুমায়রা|humayra", "ishrat|ইশরাত|israt esrat", "jesmin|জেসমিন|", "jui|জুঁই|", "jumana|জুমানা|", "kakoli|কাকলি|kakuli", "keya|কেয়া|", "khaleda|খালেদা|", "kohinur|কোহিনুর|", "kulsum|কুলসুম|kulsuma",
    "laila|লায়লা|layla laili", "lima|লিমা|", "lipi|লিপি|", "liza|লিজা|lija", "lubna|লুবনা|", "lucky|লাকি|laki", "mahfuza|মাহফুজা|", "mahmuda|মাহমুদা|", "mahmud|মাহমুদ|mahmood", "maisha|মাইশা|", "mahi|মাহি|", "mim|মীম|meem", "mithila|মিথিলা|", "mitu|মিতু|",
    "momena|মোমেনা|", "momtaz|মমতাজ|mamtaz", "morsheda|মোর্শেদা|", "moni|মনি|", "mou|মৌ|mow", "moushumi|মৌসুমি|mousumi", "munni|মুন্নি|", "mukta|মুক্তা|", "nargis|নার্গিস|", "naima|নাইমা|", "nahida|নাহিদা|", "nahid|নাহিদ|", "nazma|নাজমা|najma", "nazmul|নাজমুল|najmul",
    "nazia|নাজিয়া|", "nila|নীলা|neela", "nipa|নিপা|", "nishat|নিশাত|", "nishi|নিশি|", "nowrin|নওরিন|naurin nourin", "nova|নোভা|", "oishi|ঐশী|oishee", "papia|পাপিয়া|", "poly|পলি|poli", "popy|পপি|popi", "priya|প্রিয়া|pria", "puja|পূজা|pooja", "purnima|পূর্ণিমা|",
    "rima|রিমা|reema", "rimi|রিমি|", "rina|রিনা|", "rini|রিনি|", "ritu|রিতু|", "riya|রিয়া|ria", "rifat|রিফাত|", "rubina|রুবিনা|", "ruma|রুমা|", "rumi|রুমি|", "rumana|রুমানা|", "rupa|রূপা|", "rozina|রোজিনা|rojina", "rozi|রোজি|rosy rosie", "runa|রুনা|", "saima|সায়মা|sayma",
    "saida|সাঈদা|sayeda saeda", "safia|সাফিয়া|", "sathi|সাথী|sathy", "shaila|শায়লা|", "shakila|শাকিলা|", "shamima|শামীমা|samima", "shamim|শামীম|samim", "shanta|শান্তা|", "shapla|শাপলা|", "shathi|শাথী|", "sheuly|শিউলি|shiuli sheuli", "shila|শিলা|sheela", "shilpi|শিল্পী|",
    "shima|সীমা|sima seema", "shova|শোভা|", "siddika|সিদ্দিকা|siddiqua siddiqa siddika", "siddique|সিদ্দিক|siddiq siddik", "smriti|স্মৃতি|", "suchona|সূচনা|", "sumi|সুমি|", "suraiya|সুরাইয়া|suraya", "surma|সুরমা|", "swarna|স্বর্ণা|sorna shorna", "swapna|স্বপ্না|shopna sopna",
    "tamanna|তামান্না|", "tanha|তানহা|", "tanvir|তানভীর|tanveer", "tanjina|তানজিনা|tanzina", "tarin|তারিন|", "taiba|তাইবা|tayeba", "tisha|তিশা|", "tithi|তিথি|", "toma|তমা|", "trisha|তৃষা|", "umme|উম্মে|umma", "urmi|ঊর্মি|", "wahida|ওয়াহিদা|", "zakia|জাকিয়া|jakia",
    "zinia|জিনিয়া|", "zohra|জোহরা|johra", "sraboni|শ্রাবণী|shraboni", "shaon|শাওন|", "sabbir|সাব্বির|", "shuvo|শুভ|shuvro", "siam|সিয়াম|", "tuhin|তুহিন|", "tareq|তারেক|tarek", "saidur|সাইদুর|", "sadek|সাদেক|", "selim|সেলিম|salim", "sharif|শরিফ|shorif", "shahid|শহীদ|shohid",
    "shahidul|শহীদুল|shohidul sahidul", "shah|শাহ|", "raju|রাজু|", "ratan|রতন|roton", "riad|রিয়াদ|riyad", "robin|রবিন|", "roni|রনি|rony", "ruhul|রুহুল|", "polash|পলাশ|palash", "parvez|পারভেজ|", "omar|ওমর|umar", "osman|ওসমান|usman", "nayeem|নাঈম|naim nayem", "nasir|নাসির|",
    "murad|মুরাদ|", "mostafa|মোস্তফা|mustafa", "mustafizur|মোস্তাফিজুর|mostafizur", "motiur|মতিউর|", "mosharraf|মোশাররফ|mosharrof", "manik|মানিক|", "lokman|লোকমান|", "khalid|খালিদ|khaled", "kawsar|কাওসার|kausar kaosar", "jony|জনি|joni", "jewel|জুয়েল|juel", "joy|জয়|", "ibrahim|ইব্রাহিম|",
    "ismail|ইসমাইল|", "iqbal|ইকবাল|", "humayun|হুমায়ুন|", "harun|হারুন|", "golam|গোলাম|gulam", "forhad|ফরহাদ|farhad", "foysal|ফয়সাল|faisal foisal", "fahim|ফাহিম|", "bappy|বাপ্পি|bappi", "belal|বেলাল|bilal", "azad|আজাদ|", "aziz|আজিজ|", "ashraf|আশরাফ|", "ashik|আশিক|ashiq",
    "atik|আতিক|", "amir|আমির|", "alamin|আল আমিন|", "al|আল|", "akash|আকাশ|", "akram|আকরাম|", "abu|আবু|", "abul|আবুল|", "bin|বিন|", "binte|বিনতে|", "das|দাস|", "roy|রায়|ray", "saha|সাহা|", "paul|পাল|pal", "dey|দে|", "sharma|শর্মা|", "rani|রানী|", "debnath|দেবনাথ|", "ghosh|ঘোষ|",
    "talukder|তালুকদার|talukdar", "howlader|হাওলাদার|hawlader", "bhuiyan|ভূঁইয়া|bhuiya bhuyan", "gazi|গাজী|gaji", "kazi|কাজী|kaji", "mir|মীর|", "munshi|মুন্সী|", "patwary|পাটোয়ারী|patwari", "biswas|বিশ্বাস|", "mondal|মন্ডল|mandal", "majumder|মজুমদার|mazumder", "pramanik|প্রামাণিক|",
    "matubbar|মাতুব্বর|", "bepari|বেপারী|", "fakir|ফকির|", "syed|সৈয়দ|sayed", "mrs|মিসেস|", "mr|মিস্টার|", "madam|ম্যাডাম|", "apu|আপু|", "bhai|ভাই|", "mitali|মিতালী|", "mahin|মাহিন|", "muna|মুনা|", "mona|মোনা|", "muslima|মুসলিমা|", "marufa|মারুফা|", "maruf|মারুফ|", "masuma|মাসুমা|",
    "mehjabin|মেহজাবিন|mehzabin", "meherun|মেহেরুন|", "nesa|নেছা|nessa nisa", "nasima|নাসিমা|", "tuz|তুজ|tuj", "nilufa|নিলুফা|nilufar", "tahera|তাহেরা|", "tahsin|তাহসিন|", "tahiya|তাহিয়া|", "tuba|তুবা|", "zara|জারা|jara", "zarin|জারিন|jarin", "sneha|স্নেহা|", "sinthia|সিনথিয়া|cynthia sinthiya",
    "simu|শিমু|shimu", "sifat|সিফাত|", "shammi|শাম্মী|", "sanjida|সানজিদা|sanzida", "sakina|সাকিনা|", "sajeda|সাজেদা|", "saleha|সালেহা|", "shefali|শেফালী|", "shahida|শাহিদা|", "shahana|শাহানা|", "rasheda|রাশেদা|rashida", "rashed|রাশেদ|rashid", "rasel|রাসেল|russel", "razia|রাজিয়া|rajia"
  ];
  var ONES = ("শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ এগারো বারো তেরো চৌদ্দ পনেরো ষোলো সতেরো আঠারো উনিশ বিশ একুশ বাইশ তেইশ চব্বিশ পঁচিশ ছাব্বিশ সাতাশ আটাশ ঊনত্রিশ ত্রিশ একত্রিশ বত্রিশ তেত্রিশ চৌত্রিশ পঁয়ত্রিশ ছত্রিশ সাঁইত্রিশ আটত্রিশ ঊনচল্লিশ চল্লিশ একচল্লিশ বিয়াল্লিশ তেতাল্লিশ চুয়াল্লিশ পঁয়তাল্লিশ ছেচল্লিশ সাতচল্লিশ আটচল্লিশ ঊনপঞ্চাশ পঞ্চাশ " +
    "একান্ন বায়ান্ন তিপ্পান্ন চুয়ান্ন পঞ্চান্ন ছাপ্পান্ন সাতান্ন আটান্ন ঊনষাট ষাট একষট্টি বাষট্টি তেষট্টি চৌষট্টি পঁয়ষট্টি ছেষট্টি সাতষট্টি আটষট্টি ঊনসত্তর সত্তর একাত্তর বাহাত্তর তিয়াত্তর চুয়াত্তর পঁচাত্তর ছিয়াত্তর সাতাত্তর আটাত্তর ঊনআশি আশি একাশি বিরাশি তিরাশি চুরাশি পঁচাশি ছিয়াশি সাতাশি আটাশি ঊননব্বই নব্বই একানব্বই বিরানব্বই তিরানব্বই চুরানব্বই পঁচানব্বই ছিয়ানব্বই সাতানব্বই আটানব্বই নিরানব্বই").split(" ");
  var HUNDREDS = " একশো দুইশো তিনশো চারশো পাঁচশো ছয়শো সাতশো আটশো নয়শো".split(" ");
  var PHRASES = {
    "p-new": "আপনার একটি নতুন অর্ডার এসেছে।",
    "p-many": "আপনার কয়েকটি নতুন অর্ডার এসেছে।",
    "p-by": "অর্ডার করেছেন",
    "p-last": "সর্বশেষ অর্ডার করেছেন",
    "p-total": "মোট মূল্য",
    "p-thousand": "হাজার",
    "p-taka": "টাকা।"
  };

  // ---- names -------------------------------------------------------------------------------------
  function nfc(s) { return String(s || "").normalize("NFC").replace(/\u09AF\u09BC/g, "\u09DF").replace(/\u09A1\u09BC/g, "\u09DC").replace(/\u09A2\u09BC/g, "\u09DD"); }
  // Spelling differences that do not change the sound: long/short vowels, ণ/ন, ষ/স/শ, য/জ, chandrabindu.
  function bnKey(s) { return nfc(s).replace(/[\u200b-\u200d\u0981\u09CD]/g, "").replace(/ী/g, "ি").replace(/ূ/g, "ু").replace(/ঈ/g, "ই").replace(/ঊ/g, "উ").replace(/ণ/g, "ন").replace(/[ষস]/g, "শ").replace(/য(?!়)/g, "জ").replace(/ছ/g, "শ").replace(/ৎ/g, "ত"); }
  function latinKey(s) {
    return String(s || "").toLowerCase().replace(/[^a-z]/g, "").replace(/ee|ea/g, "i").replace(/oo|ou/g, "u").replace(/ph/g, "f").replace(/q/g, "k").replace(/z/g, "j").replace(/w/g, "o").replace(/y/g, "i").replace(/([a-z])\1+/g, "$1").replace(/h$/, "");
  }
  var byLatin = {}, byBangla = {}, bySound = {};
  NAMES.forEach(function (line) {
    var f = line.split("|"), item = { id: f[0], bn: nfc(f[1]) };
    [f[0]].concat(f[2].split(" ")).forEach(function (w) { if (w && !byLatin[w]) byLatin[w] = item; });
    if (!byBangla[bnKey(f[1])]) byBangla[bnKey(f[1])] = item;
  });
  Object.keys(byLatin).forEach(function (w) { var k = latinKey(w); if (k.length > 3 && !bySound[k]) bySound[k] = byLatin[w]; });
  [["মোঃ", "mohammad"], ["মো", "mohammad"], ["মোহাম্মাদ", "mohammad"], ["মুহাম্মদ", "mohammad"], ["মোছাঃ", "mst"], ["মোছা", "mst"], ["মোসাঃ", "mst"], ["মোসা", "mst"], ["মোছাম্মৎ", "mst"], ["আক্তার", "akter"], ["আখতার", "akter"], ["আয়শা", "ayesha"], ["হোসাইন", "hossain"], ["হুসাইন", "hossain"], ["মারিয়াম", "mariam"]]
    .forEach(function (a) { var k = bnKey(a[0]); if (!byBangla[k]) byBangla[k] = byLatin[a[1]]; });

  /** "Mst. Ayesha Akter" → [{word, id, bn}]; id is empty when there is no recording for that part. */
  function nameParts(name) {
    return nfc(name).replace(/[.,;:_|()\[\]{}"'*#@!?\/\\+=<>~^&\d০-৯-]+/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 4).map(function (w) {
      var hit = /[a-z]/i.test(w) ? byLatin[w.toLowerCase()] || bySound[latinKey(w)] : byBangla[bnKey(w)];
      return { word: w, id: hit ? hit.id : "", bn: hit ? hit.bn : "" };
    }).filter(function (p) { return p.id || /[a-z\u0980-\u09ff]/i.test(p.word); });
  }
  function spokenName(name) { return nameParts(name).map(function (p) { return p.bn || p.word; }).join(" "); }

  // ---- amount ------------------------------------------------------------------------------------
  // Everyday amounts are recorded as whole phrases ("এক হাজার" + "দুইশো পঞ্চাশ টাকা"); others are put together from words.
  function wholeAmount(n) { return n > 0 && n < 1000 && [0, 5, 9].indexOf(n % 10) !== -1; }
  function words(n) { return [HUNDREDS[Math.floor(n / 100)], n % 100 ? ONES[n % 100] : ""].filter(Boolean).map(function (w) { return w.trim(); }).filter(Boolean).join(" "); }
  function amountClips(total) {
    var n = Math.round(Number(total) || 0), out = [];
    if (n < 1 || n > 99999) return [];
    var th = Math.floor(n / 1000), rest = n % 1000;
    if (th && th <= 20) out.push("t-" + th); else if (th) out.push("d-" + th, "p-thousand");
    if (wholeAmount(rest)) return out.concat("a-" + rest);
    if (rest >= 100) out.push("h-" + Math.floor(rest / 100));
    if (rest % 100) out.push("d-" + rest % 100);
    return out.concat("p-taka");
  }
  function amountWords(total) {
    var n = Math.round(Number(total) || 0);
    if (n < 1 || n > 99999) return "";
    return [n >= 1000 ? ONES[Math.floor(n / 1000)] + " হাজার" : "", words(n % 1000)].filter(Boolean).join(" ");
  }
  /** Every recording: { file id: text }. Used by scripts/build-order-voice.py and the tests. */
  function recordings() {
    var out = {}, i;
    Object.keys(PHRASES).forEach(function (k) { out[k] = PHRASES[k]; });
    for (i = 1; i < 100; i++) out["d-" + i] = ONES[i];
    for (i = 1; i < 10; i++) out["h-" + i] = HUNDREDS[i];
    for (i = 1; i <= 20; i++) out["t-" + i] = ONES[i] + " হাজার";
    for (i = 1; i < 1000; i++) if (wholeAmount(i)) out["a-" + i] = words(i) + " টাকা।";
    NAMES.forEach(function (n) { var f = n.split("|"); out["n-" + f[0]] = nfc(f[1]); });
    return out;
  }

  /** info: { count, name, total } — name/total may be missing (then they are not mentioned). */
  function sentence(info) {
    var many = Number(info.count) > 1, name = spokenName(info.name), amount = many ? "" : amountWords(info.total);
    var first = many ? "আপনার " + (Number(info.count) < 100 ? ONES[Number(info.count)] + "টি" : "অনেকগুলো") + " নতুন অর্ডার এসেছে।" : PHRASES["p-new"];
    return first + (name ? " " + (many ? PHRASES["p-last"] : PHRASES["p-by"]) + " " + name + "।" : "") + (amount ? " " + PHRASES["p-total"] + " " + amount + " টাকা।" : "");
  }
  /** The same message as recordings: strings are files, { say } is a name part for the browser's voice. */
  function plan(info) {
    var many = Number(info.count) > 1, parts = nameParts(info.name), out = [many ? "p-many" : "p-new"];
    if (parts.length) {
      out.push(many ? "p-last" : "p-by");
      // One voice per name: if any part has no recording, the browser's voice reads the whole name.
      if (parts.every(function (p) { return p.id; })) parts.forEach(function (p) { out.push("n-" + p.id); });
      else out.push({ say: parts.map(function (p) { return p.bn || p.word; }).join(" "), latin: parts.map(function (p) { return p.word; }).join(" ") });
    }
    var amount = many ? [] : amountClips(info.total);
    if (amount.length) out = out.concat("p-total", amount);
    return out;
  }

  // ---- speaking ----------------------------------------------------------------------------------
  var synth = root.speechSynthesis;
  function voices() {
    return new Promise(function (resolve) {
      if (!synth || !root.SpeechSynthesisUtterance) return resolve([]);
      var list = synth.getVoices() || [];
      if (list.length) return resolve(list);
      var done = false, finish = function () { if (!done) { done = true; resolve(synth.getVoices() || []); } };
      try { synth.addEventListener("voiceschanged", finish, { once: true }); } catch (e) {}
      setTimeout(finish, 1500);
    });
  }
  function pick(list, lang) {
    var match = list.filter(function (v) { return new RegExp("^" + lang + "([-_]|$)", "i").test(v.lang || ""); });
    return match.filter(function (v) { return /[-_]BD$/i.test(v.lang); })[0] || match[0] || null;
  }
  function utter(text, voice, rate) {
    return new Promise(function (resolve, reject) {
      var u = new root.SpeechSynthesisUtterance(text), started = false;
      u.voice = voice; u.lang = voice.lang; u.rate = rate || 0.95; u.volume = 1;
      var fail = function (why) { clearTimeout(noStart); clearTimeout(tooLong); try { synth.cancel(); } catch (e) {} reject(new Error(why)); };
      var noStart = setTimeout(function () { if (!started) fail("NO_START"); }, 5000);
      var tooLong = setTimeout(function () { fail("TOO_LONG"); }, 25000);
      u.onstart = function () { started = true; clearTimeout(noStart); };
      u.onend = function () { clearTimeout(noStart); clearTimeout(tooLong); resolve(true); };
      u.onerror = function (e) { fail(e && e.error || "ERROR"); };
      root.__maOrderUtterance = u; // Chrome drops an utterance nobody refers to, and onend never comes
      synth.speak(u);
    });
  }
  var buffers = {};
  function clip(ctx, id) {
    if (!buffers[id]) buffers[id] = fetch(DIR + id + ".mp3").then(function (r) { if (!r.ok) throw new Error("CLIP_" + r.status); return r.arrayBuffer(); })
      .then(function (b) { return new Promise(function (ok, no) { ctx.decodeAudioData(b, ok, no); }); })
      .catch(function (e) { delete buffers[id]; throw e; });
    return buffers[id];
  }
  function playClip(ctx, buffer) {
    return new Promise(function (resolve) {
      var s = ctx.createBufferSource();
      s.buffer = buffer; s.connect(ctx.destination);
      s.onended = resolve; setTimeout(resolve, buffer.duration * 1000 + 1500);
      s.start();
    });
  }
  function toDevanagari(s) { return nfc(s).replace(/\u09DF/g, "য়").replace(/[\u0980-\u09FF]/g, function (c) { return c === "\u09CE" ? "त्" : String.fromCharCode(c.charCodeAt(0) - 0x80); }); }
  function sayName(step, list) {
    var hi = pick(list, "hi"), en = pick(list, "en");
    if (hi) return utter(toDevanagari(step.say), hi, 0.9);
    if (en && !/[\u0980-\u09ff]/.test(step.latin)) return utter(step.latin, en, 0.9);
    return Promise.reject(new Error("NO_VOICE"));
  }
  function playPlan(ctx, steps, list) {
    var canName = pick(list, "hi") || pick(list, "en");
    var at = steps.findIndex(function (s) { return s.say; });
    if (at > 0 && (!canName || (!pick(list, "hi") && /[\u0980-\u09ff]/.test(steps[at].latin)))) steps = steps.slice(0, at - 1).concat(steps.slice(at + 1)); // leave out "ordered by" too
    return Promise.all(steps.map(function (s, i) { return s.say ? null : i ? clip(ctx, s).catch(function () { return null; }) : clip(ctx, s); })).then(function (loaded) {
      return steps.reduce(function (before, s, i) {
        return before.then(function () { return s.say ? sayName(s, list).catch(function () {}) : loaded[i] ? playClip(ctx, loaded[i]) : null; });
      }, Promise.resolve());
    }).then(function () { return "clips"; });
  }
  /** Resolves with "device" or "clips": which voice was used. */
  function speak(info, ctx) {
    return voices().then(function (list) {
      var bn = pick(list, "bn");
      if (!bn) return playPlan(ctx, plan(info), list);
      return utter(sentence(info), bn).then(function () { return "device"; }, function () { return playPlan(ctx, plan(info), list); });
    });
  }

  root.MaOrderVoice = { speak: speak, sentence: sentence, plan: plan, nameParts: nameParts, toDevanagari: toDevanagari, recordings: recordings, NAMES: NAMES };
})(typeof window !== "undefined" ? window : globalThis);
