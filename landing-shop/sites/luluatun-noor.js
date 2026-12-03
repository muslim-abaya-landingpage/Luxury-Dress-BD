/* Luluatun Noor client profile. Preview with ?site=luluatun-noor or its dedicated subdomain. */
(() => {
  const c = window.LANDING_CONFIG;
  c.theme.activePreset = 'blackGold';
  c.theme.custom = {primary:'#242321',primary2:'#373531',accent:'#B79A68',accent2:'#D9C39B',background:'#F5F3EE',surface:'#FFFFFF',surface2:'#EFede7',text:'#242321',muted:'#77736B',border:'#E3DED4',danger:'#A9433B',success:'#47745B',onPrimary:'#FFFFFF',onAccent:'#242321'};
  c.brand.name = 'Luluatun Noor';
  c.brand.pageTitle = 'Luluatun Noor | প্রিমিয়াম বোরকা, হিজাব ও নিকাব';
  c.brand.description = 'Luluatun Noor-এর প্রিমিয়াম বোরকা সেট। বোরকা, হুডি হিজাব ও ২ পার্ট নোজ নিকাব। ক্যাশ অন ডেলিভারি।';
  c.brand.siteUrl = location.origin + '/';
  c.brand.agencyName = 'Webzo BD';
  c.brand.agencyUrl = 'https://www.facebook.com/webzobd/';
  c.brand.facebookUrl = '';
  c.brand.tiktokUrl = '';
  c.brand.phone = '01551642683';

  c.hero.galleryStyle = 'glass3d';
  c.hero.galleryAutoPlay = true;
  c.hero.galleryInterval = 3500;
  c.hero.galleryLightbox = true;
  c.hero.galleryZoom = true;
  c.hero.gallerySidePreview = true;
  c.hero.announcement = 'সারা বাংলাদেশে ক্যাশ অন ডেলিভারি';
  c.hero.images = [
    'images/luluatunnoor.webp',
    'images/luluatunnoor-side.webp',
    'images/luluatunnoor-front-detail.webp',
    'images/luluatunnoor-back.webp',
    'images/luluatunnoor-niqab.webp'
  ];
  c.hero.imageAlt = 'Luluatun Noor কালো বোরকা সেট';
  c.hero.badge = 'বিশেষ অফার';
  c.hero.caption = 'প্রিমিয়াম সেট — বোরকা, হুডি হিজাব ও নিকাব';
  c.hero.offerNote = 'ক্যাশ অন ডেলিভারি • অগ্রিম পেমেন্ট প্রয়োজন নেই';
  c.hero.buttonText = 'অর্ডার করুন';
  c.hero.offerEndsAt = '';
  c.hero.sessionMinutes = 0;

  c.sectionVisibility = {
    features: true,
    countdown: false,
    reviews: false,
    products: true,
    order: true
  };
  c.sections.featuresTitle = 'সেটের বৈশিষ্ট্য';
  c.sections.features = [
    'বোরকা: অরিজিনাল প্রিমিয়াম দুবাই চেরি ফ্যাব্রিক',
    'বোরকার ঘের: ১৮০ ইঞ্চির বেশি',
    'বোরকার সাইজ: ৪৮, ৫০, ৫২, ৫৪, ৫৬ ও ৫৮ ইঞ্চি',
    'হুডি হিজাব: মোট ৫ পার্ট — পেছনে ৩ পার্ট, সামনে ২ পার্ট',
    'হুডি হিজাবের মাপ: পেছনে ৫৬ ইঞ্চি, সামনে ৪৫ ইঞ্চি',
    'হিজাব ও নিকাব: অরিজিনাল চায়না সফট জর্জেট ফ্যাব্রিক',
    'নিকাব: ২ পার্ট নোজ নিকাব, সামনের অংশ ২৫ ইঞ্চি',
    'সারা বাংলাদেশে ক্যাশ অন ডেলিভারি'
  ];
  c.sections.contactTitle = 'অর্ডার সংক্রান্ত প্রয়োজনে যোগাযোগ করুন';
  c.sections.contactCaption = 'WhatsApp-এ মেসেজ করুন';
  c.sections.contactButton = 'WhatsApp';
  c.sections.productsTitle = 'আপনার পছন্দের সেট নির্বাচন করুন';
  c.sections.orderTitle = 'অর্ডার সম্পন্ন করুন';

  c.products = [
    {
      id: 'luluatun-noor-full-set',
      name: 'প্রিমিয়াম ফুল সেট',
      details: '(বোরকা + হুডি হিজাব + ২ পার্ট নোজ নিকাব)',
      price: 2900,
      image: 'images/luluatunnoor.webp',
      sizes: ['48','50','52','54','56','58'],
      inStock: true,
      maxQty: 5,
      stockBySize: {'48':true,'50':true,'52':true,'54':true,'56':true,'58':true},
      variants: [{
        id: 'black',
        name: 'Black',
        swatch: '#111111',
        image: 'images/luluatunnoor.webp',
        price: 2900,
        stockBySize: {'48':true,'50':true,'52':true,'54':true,'56':true,'58':true}
      }]
    },
    {
      id: 'luluatun-noor-hijab-niqab',
      name: 'হিজাব + নিকাব সেট',
      details: '(হুডি হিজাব + ২ পার্ট নোজ নিকাব)',
      price: 1650,
      image: 'images/luluatunnoor-niqab.webp',
      sizes: [],
      inStock: true,
      maxQty: 5
    }
  ];
  c.deliveryAreas = [
    {id:'inside', label:'ঢাকার ভিতরে', charge:80},
    {id:'outside', label:'ঢাকার বাইরে', charge:120}
  ];
  c.reviews = [];
  c.discount = {
    enabled: true,
    type: 'fixed',
    value: 400,
    products: ['luluatun-noor-full-set'],
    startsAt: '',
    endsAt: '',
    label: 'অফার ৳২,৫০০'
  };
  c.order = {
    freeShippingThreshold: 0,
    coupons: [],
    mode: 'apps-script',
    apiUrl: '/api/order',
    whatsappNumber: '8801551642683',
    paymentText: 'ক্যাশ অন ডেলিভারি — অগ্রিম পেমেন্ট প্রয়োজন নেই'
  };
  c.marketing = {
    gtmId: '',
    ga4MeasurementId: '',
    ga4LeadViaServer: false,
    metaPixelId: '1141629002088045',
    tiktokPixelId: '',
    trackingMode: 'direct',
    googleAdsConversionId: '',
    googleAdsConversionLabel: '',
    clarityId: '',
    firePurchaseOnOrderSubmit: false
  };
})();
