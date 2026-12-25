/**
 * The landing page templates. A template only sets the order of the parts (page.js makes them) and the look, so
 * changing the template of a page never loses its texts, photos or orders. Palettes keep text contrast above 4.5:1.
 */
const buyBox = (p) => '<div class="info">' + p.lead + p.buttons + p.details + p.facts + '</div>';

export const TEMPLATE_LIST = [
  {
    id: 'premium-fashion', name: 'Premium Fashion', fits: '',
    note: 'সাদা ও শান্ত। ছবি এক পাশে, তথ্য অন্য পাশে। যেকোনো পোশাকের জন্য।',
    layout: (p) => '<div class="main">' + p.shots + buyBox(p) + '</div>' + p.order + p.about,
    css: '',
  },
  {
    id: 'single-product', name: 'Single Product', fits: '',
    note: 'এক কলামের ছোট পেজ। দাম ও ছবির ঠিক পরেই অর্ডার ফর্ম। একটি পণ্যের বিজ্ঞাপনের জন্য।',
    layout: (p) => '<div class="one"><div class="info">' + p.lead + '</div>' + p.shots + (p.order || '<div class="info">' + p.buttons + '</div>') + '<div class="info">' + p.facts + p.details + '</div>' + p.about + '</div>',
    css: `
:root{--ink:#1c2420;--soft:#eef3ef;--hover:#33413a}
.one{max-width:640px;margin:0 auto}.one .info:first-child{text-align:center;padding-bottom:18px}.one .price{justify-content:center}
.one .order{padding-top:28px}.one .cta{background:#0f6b3c}.one .cta:hover{background:#0b5430}.one .cta:disabled{background:#767676}.bar .cta{background:#0f6b3c}
@media(min-width:860px){.one .shots{position:static}.one .info{padding:26px 16px 0}.one .track img{aspect-ratio:1/1}.one h1{font-size:30px}}`,
  },
  {
    id: 'abaya-collection', name: 'Abaya Collection', fits: 'abaya', more: true,
    note: 'গাঢ় হেডার ও উষ্ণ রং। নিচে একই কালেকশনের আরও ছয়টি পোশাক দেখায়।',
    layout: (p) => '<div class="main">' + p.shots + buyBox(p) + '</div>' + p.about + p.order + p.more,
    css: `
:root{--bg:#fbf7f2;--ink:#3a2418;--soft:#f0e6da;--hover:#573a2a}
.top{background:var(--ink);color:#fbf7f2;border:0}.offer{background:#e8d8c4;color:var(--ink)}.bar{background:var(--bg)}
h1{font-weight:600}.order{margin-top:44px;padding:32px 16px;background:#fff}.order+.more{margin-top:44px}
.more{padding:44px 16px 0}.more>div{display:grid;grid-template-columns:1fr 1fr;gap:20px 12px}.more a{text-decoration:none}
.more img{width:100%;height:auto;aspect-ratio:4/5;object-fit:cover;object-position:center top;background:var(--soft)}.more b,.more span{display:block;font-size:15px;line-height:1.45;margin-top:7px}.more span{margin-top:1px}.more b{font-weight:400}.more span{font-weight:700}
@media(min-width:860px){.info{padding:34px;background:#fff}.main{gap:28px}.order{padding:40px}.more>div{grid-template-columns:repeat(3,1fr);gap:28px 20px}}`,
  },
  {
    id: 'two-piece-dress', name: 'Two-Piece Dress', fits: 'premium-two-piece', photoGrid: true,
    note: 'সব ছবি একসাথে সাজানো, স্লাইড করতে হয় না। কয়েকটি রং বা ছবির সেটের জন্য।',
    layout: (p) => '<div class="info intro">' + p.lead + p.buttons + '</div>' + p.shots + '<div class="info specs"><h2>মাপ ও রং</h2>' + p.details + p.facts + '</div>' + p.order + p.about,
    css: `
:root{--ink:#4a1f33;--soft:#f9eef2;--hover:#66314b}
.top{border:0}.offer{background:var(--soft);color:var(--ink);font-weight:600}
.intro{max-width:720px;margin:0 auto;text-align:center;padding-bottom:26px}.intro .price{justify-content:center}.intro .wa{border-color:#d9b9c6}
.track{display:grid;grid-template-columns:1fr 1fr;gap:6px;overflow:visible;background:none;padding:0 6px}.track img:first-child{grid-column:1/-1}
.specs{max-width:720px;margin:0 auto;padding-top:38px}.specs dl{margin-top:0}
@media(min-width:860px){.intro{padding-top:44px}.shots{position:static}.track{grid-template-columns:repeat(4,1fr);gap:10px;padding:0 24px}.track img:first-child{grid-column:1/3;grid-row:1/3;height:100%}.track img:only-child{grid-column:1/-1;justify-self:center;max-width:560px;height:auto}}`,
  },
  {
    id: 'panjabi', name: 'Panjabi', fits: 'panjabi',
    note: 'নেভি রঙের পরিষ্কার পেজ। মাপের তালিকা সবার আগে। পুরুষদের পোশাকের জন্য।',
    layout: (p) => '<div class="main"><div class="info">' + p.lead + p.details + p.buttons + p.facts + '</div>' + p.shots + '</div>' + p.order + p.about,
    css: `
:root{--ink:#14284b;--soft:#edf1f7;--hover:#233e6d}
.top{background:var(--ink);color:#fff;border:0}.offer{background:var(--soft);color:var(--ink);font-weight:600}
.main{display:flex;flex-direction:column}.main .shots{order:-1}
.details{border:1px solid #c9d3e4;padding:0 14px}.details>div:last-child{border-bottom:0}.details dt{color:#4a5b7a}
.chips>*{border-color:var(--ink);font-weight:600}
@media(min-width:860px){.main{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr)}.main .shots{order:0}}`,
  },
];

export const templateOf = (id) => TEMPLATE_LIST.find((t) => t.id === id) || TEMPLATE_LIST[0];
