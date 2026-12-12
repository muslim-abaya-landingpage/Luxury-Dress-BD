/**
 * ফুটারের সব টেক্সট/লিংক এক জায়গায় — এখানে বদলালে পুরো সাইটের ফুটারে লাগবে।
 * site-footer.js এই ফাইলের window.SITE_FOOTER_CONFIG থেকে ডেটা পড়ে।
 * (নিরাপত্তার জন্য site-footer.js এ ফলব্যাক ভ্যালুও আছে — এই ফাইল মিসিং থাকলেও সাইট ভাঙবে না)
 */
window.SITE_FOOTER_CONFIG = {
  contact: {
    email: "muslimabaya@gmail.com",
    phone: "+880 1971-642683",
    phoneTel: "+8801971642683",
    whatsapp: "https://wa.me/8801971642683",
    address: "832, West Rasulpur, Kamrangirchar, Dhaka-1211, Bangladesh"
  },

  supportChat: {
    supabaseUrl: "https://aajeqlgwlracqnfycdnb.supabase.co",
    supabaseKey: "sb_publishable_U0lwxeyIQnccV8kMWUResw_drNDxbfM",
    turnstileSiteKey: "0x4AAAAAAFfxnZO3GtKn9kh3"
  },

  social: {
    facebook: "https://www.facebook.com/muslimabayaofficial/",
    instagram: "https://www.instagram.com/muslimabaya.shop/",
    youtube: "https://www.youtube.com/@luxurydress_shop",
    tiktok: "https://www.tiktok.com/@muslimabaya.shop",
    linkedin: "https://www.linkedin.com/in/muslimabayabd",
    pinterest: "https://www.pinterest.com/muslimabayabd/"
  },

  /** ফুটারের উপরের ট্রাস্ট ব্যাজ স্ট্রিপ — যত খুশি আইটেম যোগ/বাদ দিতে পারবেন */
  trustBadges: ["Cash on Delivery", "Nationwide Delivery", "Easy Return Policy"],

  brand: {
    name: "Muslim Abaya",
    description:
      "Premium modest fashion in Bangladesh — abayas, two-piece sets & embroidery. Comfortable fabrics, video-verified products, cash on delivery.",
    whatsappCtaText: "WhatsApp Order"
  },

  newsletter: {
    heading: "Newsletter",
    note: "New collections &amp; offers — email or mobile",
    successTitle: "Subscription complete",
    successText: "Your details are saved. We will notify you about new collections soon."
  },

  copyrightHtml: "Copyright &copy; 2026 Muslim Abaya. All Rights Reserved."
};
