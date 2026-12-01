export const HOME_BENEFITS_FILE = 'home-benefits.json';
export const DEFAULT_HOME_BENEFITS = Object.freeze({
  version: 1,
  enabled: true,
  eyebrow: 'তাসনিম · ২৪/৭ পাশে',
  heading: 'যে ঝামেলাগুলো তাসনিম সামলায়',
  cards: [
    { problemEmoji: '৫০ 😴', problemTitle: 'রাত ২টায় ৫০টা মেসেজ জমে', problemDescription: 'সকালে উত্তর দেওয়ার আগেই কাস্টমার অন্য পেজে চলে যায়।', solutionEmoji: '⚡ 🤖', solutionTitle: 'তাসনিম ২৪/৭ সাথে সাথে উত্তর দেয়', solutionDescription: 'রাত হোক বা দিন — একটাও মেসেজ, একটাও কাস্টমার মিস নয়।' },
    { problemEmoji: '📩', problemTitle: 'একসাথে অনেক মেসেজ — হাতে অসম্ভব', problemDescription: 'unread জমতে জমতে অর্ডার হাতছাড়া হয়ে যায়।', solutionEmoji: '✅', solutionTitle: 'বট একসাথে সব সামলায়', solutionDescription: 'প্রতিটা কাস্টমার সাথে সাথে উত্তর পায় — unread শূন্য।' },
    { problemEmoji: '↩️ 🎭', problemTitle: 'ফেক অর্ডার, কুরিয়ার রিটার্ন — টাকা লস', problemDescription: 'ভুয়া অর্ডারে ডেলিভারি খরচ আর সময় দুটোই যায়।', solutionEmoji: '🛡️', solutionTitle: 'শিপের আগেই ফেক যাচাই', solutionDescription: 'কাস্টমারের কুরিয়ার হিস্ট্রি দেখে ঝুঁকি বুঝে নিন — লস কমে।' },
    { problemEmoji: '💰 ? 💸', problemTitle: 'বিক্রি হচ্ছে, কিন্তু লাভ কই?', problemDescription: 'কোন অর্ডারে কত থাকল — হিসাব নেই, শেষে লস।', solutionEmoji: '📈 📊', solutionTitle: 'ডেলিভারড অর্ডারে আসল লাভ পরিষ্কার', solutionDescription: 'কেনা দাম বাদে কত থাকল — এক নজরে dashboard-এ।' },
    { problemEmoji: '⌨️ ⌛', problemTitle: 'দাম-ছবি-ঠিকানা হাতে টাইপ, দিন শেষ', problemDescription: 'একজন কাস্টমারের পেছনেই ঘণ্টার পর ঘণ্টা।', solutionEmoji: '🚀 🤖', solutionTitle: 'বট নিজে অর্ডার নেয়, ছবি পাঠায়', solutionDescription: 'আপনি শুধু ডেলিভারি দেন — বাকিটা তাসনিম সামলায়।' }
  ],
  featureGroups: [
    { id: 'bot', title: 'বট যা বোঝে ও বলে', features: [
      { id: 'bn-chat', icon: '💬', title: '২৪/৭ বাংলা ও Banglish', description: 'আঞ্চলিক ভাষা, বানান-ভুল ও Banglish বুঝে দিন-রাত উত্তর দেয়।', plan: 'সব প্ল্যানে' },
      { id: 'product-media', icon: '🖼️', title: 'পণ্যের ছবি ও ভিডিও পাঠায়', description: 'সঠিক ডিজাইন, কালার ও পণ্যের ছবি কাস্টমারকে পাঠায়।', plan: 'সব প্ল্যানে' },
      { id: 'customer-vision', icon: '👁️', title: 'কাস্টমারের ছবি ও ভয়েস বোঝে', description: 'ছবিতে পণ্য বা কালার এবং ভয়েস-নোটের কথা বুঝে উত্তর দেয়।', plan: 'Growth+' },
      { id: 'smart-bargain', icon: '🤝', title: 'স্মার্ট দামাদামি', description: 'আপনার সীমার মধ্যে ধাপে ধাপে ছাড় দেয়; একদাম নিয়মও রাখা যায়।', plan: 'Growth+' },
      { id: 'voice-reply', icon: '🎤', title: 'ভয়েসে জবাব, নিজের কণ্ঠে', description: 'বাংলা ভয়েস রিপ্লাই বা Business প্ল্যানে নিজের রেকর্ডেড লাইন।', plan: 'ওয়ালেট' },
      { id: 'memory-learning', icon: '🧠', title: 'মনে রাখে, নিজে শেখে', description: 'রিটার্ন কাস্টমার চিনে এবং দুর্বল উত্তরের ধরন উন্নত করে।', plan: 'সব প্ল্যানে' }
    ] },
    { id: 'orders', title: 'অর্ডার ও কুরিয়ার', features: [
      { id: 'chat-order', icon: '🛒', title: 'চ্যাট থেকেই অর্ডার', description: 'নাম, ফোন, ঠিকানা, সাইজ, কালার ও প্যাকেজ বুঝে অর্ডার বানায়।', plan: 'সব প্ল্যানে' },
      { id: 'courier', icon: '🚚', title: 'Steadfast + Pathao', description: 'এক ক্লিকে বুকিং এবং কাস্টমারকে আসল ডেলিভারি স্ট্যাটাস জানায়।', plan: 'সব প্ল্যানে' },
      { id: 'fake-order', icon: '🛡️', title: 'ফেক অর্ডার আগেই ধরে', description: 'ফোন নম্বরের কুরিয়ার ইতিহাস দেখে শিপের আগে ঝুঁকি জানায়।', plan: 'Growth+' },
      { id: 'advance-guard', icon: '💳', title: 'হাই-রিস্ক অ্যাডভান্স গার্ড', description: 'ঝুঁকিপূর্ণ অর্ডারে বিকাশ অগ্রিম চায়; আপনার অনুমোদন ছাড়া শিপ করে না।', plan: 'Business+' },
      { id: 'follow-up', icon: '⏰', title: 'ফলো-আপ ও আপসেল', description: 'অসম্পূর্ণ অর্ডার ফিরিয়ে আনে এবং ডেলিভারির পর নতুন অফার দেয়।', plan: 'Growth+' },
      { id: 'profit-stock', icon: '🧾', title: 'লাভ-লোকসান · ইনভেন্টরি', description: 'কেনা দামসহ প্রকৃত লাভ, স্টক-মূল্য ও লো-স্টক দেখায়।', plan: 'সব প্ল্যানে' }
    ] },
    { id: 'marketing', title: 'মার্কেটিং ও ট্র্যাকিং', features: [
      { id: 'meta-capi', icon: '🎯', title: 'Meta Purchase (CAPI)', description: 'শুধু আসল অর্ডারের Purchase ইভেন্ট Meta Ads Manager-এ পাঠায়।', plan: 'Growth+' },
      { id: 'ad-orders', icon: '📣', title: 'বিজ্ঞাপন থেকে সরাসরি অর্ডার', description: 'কাস্টমার কোন বিজ্ঞাপন দেখে এসেছে বুঝে সেই পণ্য নিয়েই কথোপকথন শুরু করে।', plan: 'Growth+' },
      { id: 'alapi-ads', icon: '🚀', title: 'ড্যাশবোর্ড থেকেই অ্যাড চালান', description: 'Campaign, budget, boost, lead form ও lead এক জায়গা থেকে সামলান।', plan: 'Growth+' },
      { id: 'ad-reports', icon: '📈', title: 'অ্যাড রিপোর্ট', description: 'কোন বিজ্ঞাপন থেকে কত আলাপ, অর্ডার, খরচ ও লাভ—এক নজরে।', plan: 'Growth+' },
      { id: 'landing-builder', icon: '🌐', title: 'ল্যান্ডিং পেজ বিল্ডার', description: 'অর্ডার ফর্ম, thank-you page, Pixel ও CAPI সহ পেজ তৈরি করুন।', plan: 'Business+' },
      { id: 'page-moderation', icon: '📢', title: 'পেজে পোস্ট · কমেন্ট মডারেশন', description: 'ড্যাশবোর্ড থেকে অফার পোস্ট করুন এবং কমেন্ট সামলান।', plan: 'Business+' },
      { id: 'meta-labels', icon: '🏷️', title: 'Meta ইনবক্সে অটো-লেবেল', description: 'অর্ডার, অসম্পূর্ণ ও কমপ্লেইন মেসেজ আলাদা লেবেল পায়।', plan: 'সব প্ল্যানে' },
      { id: 'ai-copy', icon: '✨', title: 'AI পণ্য-বিবরণ · AI খসড়া', description: 'পণ্যের বর্ণনা ও ইনবক্স রিপ্লাইয়ের খসড়া তৈরি করে।', plan: 'Growth+' }
    ] },
    { id: 'team', title: 'দল, সহকারী ও অ্যাপ', features: [
      { id: 'staff', icon: '👥', title: 'স্টাফ ব্যবস্থাপনা', description: 'আসন, পারমিশন, হাজিরা, ছুটি, বেতন ও অর্ডারের দায়িত্ব সামলান।', plan: 'সব প্ল্যানে' },
      { id: 'whatsapp-assistant', icon: '🔔', title: 'WhatsApp-এ সহকারী', description: 'নতুন অর্ডার, অভিযোগ, অসম্পূর্ণ অর্ডার, নোট ও রিমাইন্ডার পান।', plan: 'ফ্রি + অ্যাড-অন' },
      { id: 'mobile-app', icon: '📱', title: 'ফোনে অ্যাপ', description: 'ফোন বা কম্পিউটারে অ্যাপের মতো ব্যবহার করুন; অর্ডারে নোটিফিকেশন পান।', plan: 'সব প্ল্যানে' },
      { id: 'support-wallet', icon: '🎫', title: 'সাপোর্ট টিকেট · ওয়ালেট · রেফারেল', description: 'ড্যাশবোর্ড থেকেই টিকেট, প্রিপেইড ওয়ালেট ও রেফারেল সামলান।', plan: 'সব প্ল্যানে' },
      { id: 'business-types', icon: '🏪', title: '১৩ ধরনের ব্যবসা', description: 'ব্যবসার ধরন অনুযায়ী বট ও ড্যাশবোর্ডের অভিজ্ঞতা সাজান।', plan: 'সব প্ল্যানে' },
      { id: 'unified-inbox', icon: '💬', title: 'Facebook · WhatsApp · Instagram', description: 'Messenger, WhatsApp ও Instagram DM এক ইনবক্সে পরিচালনা করুন।', plan: 'সব প্ল্যানে' }
    ] }
  ]
});

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function cleanEmoji(value, fallback) {
  const emoji = String(value || '').trim();
  return emoji && Array.from(emoji).length <= 8 && !/[<>\u0000-\u001f]/.test(emoji) ? emoji : fallback;
}

export function sanitizeHomeBenefits(input) {
  const src = input && typeof input === 'object' ? input : {};
  const errors = [];
  const cardsIn = Array.isArray(src.cards) ? src.cards : [];
  if (cardsIn.length !== 5) errors.push('Keep exactly five problem/solution cards.');
  const cards = DEFAULT_HOME_BENEFITS.cards.map((base, i) => {
    const row = cardsIn[i] && typeof cardsIn[i] === 'object' ? cardsIn[i] : {};
    const card = {
      problemEmoji: cleanEmoji(row.problemEmoji, base.problemEmoji),
      problemTitle: cleanText(row.problemTitle, 120),
      problemDescription: cleanText(row.problemDescription, 240),
      solutionEmoji: cleanEmoji(row.solutionEmoji, base.solutionEmoji),
      solutionTitle: cleanText(row.solutionTitle, 120),
      solutionDescription: cleanText(row.solutionDescription, 240)
    };
    ['problemTitle', 'problemDescription', 'solutionTitle', 'solutionDescription'].forEach((key) => {
      if (!card[key]) errors.push('Card ' + (i + 1) + ': ' + key + ' cannot be empty.');
    });
    return card;
  });
  const out = {
    version: 1,
    enabled: src.enabled !== false,
    eyebrow: cleanText(src.eyebrow || DEFAULT_HOME_BENEFITS.eyebrow, 80),
    heading: cleanText(src.heading || DEFAULT_HOME_BENEFITS.heading, 140),
    cards,
    featureGroups: sanitizeFeatureGroups(src.featureGroups)
  };
  if (!out.eyebrow) errors.push('Section label cannot be empty.');
  if (!out.heading) errors.push('Section heading cannot be empty.');
  return { ok: errors.length === 0, settings: out, errors };
}

function sanitizeFeatureGroups(input) {
  const groups = Array.isArray(input) && input.length ? input : DEFAULT_HOME_BENEFITS.featureGroups;
  return groups.map((group, groupIndex) => {
    const baseGroup = DEFAULT_HOME_BENEFITS.featureGroups[groupIndex] || DEFAULT_HOME_BENEFITS.featureGroups[0];
    const features = Array.isArray(group.features) ? group.features : baseGroup.features;
    return {
      id: cleanText(group.id || baseGroup.id, 40),
      title: cleanText(group.title || baseGroup.title, 80),
      features: features.map((feature, featureIndex) => {
        const base = baseGroup.features[featureIndex] || baseGroup.features[0];
        return {
          id: cleanText(feature.id || base.id, 60),
          icon: cleanEmoji(feature.icon, base.icon),
          title: cleanText(feature.title || base.title, 100),
          description: cleanText(feature.description || base.description, 240),
          plan: cleanText(feature.plan || base.plan, 40),
          enabled: feature.enabled !== false
        };
      })
    };
  });
}
