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
    cards
  };
  if (!out.eyebrow) errors.push('Section label cannot be empty.');
  if (!out.heading) errors.push('Section heading cannot be empty.');
  return { ok: errors.length === 0, settings: out, errors };
}
