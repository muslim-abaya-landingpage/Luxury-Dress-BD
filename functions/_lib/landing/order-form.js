/**
 * The cash-on-delivery order form of a landing page. The server writes the form and its data (from the catalog);
 * landing-order.js works out the total, checks the fields and sends the order the same way as the site's popup.
 */
import { esc, taka, srcOf, absolute } from './text.js';

// The 64 districts, spelled as in checkout-location-labels.js (a test keeps them the same).
export const DISTRICTS = 'ঢাকা,গাজীপুর,নারায়ণগঞ্জ,নরসিংদী,মুন্সীগঞ্জ,টাঙ্গাইল,কিশোরগঞ্জ,ময়মনসিংহ,ফরিদপুর,রাজবাড়ী,মাদারীপুর,গোপালগঞ্জ,শরীয়তপুর,জামালপুর,শেরপুর,নেত্রকোনা,বাগেরহাট,বান্দরবান,বরগুনা,বরিশাল,ভোলা,বগুড়া,ব্রাহ্মণবাড়িয়া,চাঁদপুর,চাঁপাইনবাবগঞ্জ,চট্টগ্রাম,চুয়াডাঙ্গা,কুমিল্লা,কক্সবাজার,দিনাজপুর,ফেনী,গাইবান্ধা,হবিগঞ্জ,যশোর,ঝালকাঠি,ঝিনাইদহ,জয়পুরহাট,খাগড়াছড়ি,খুলনা,কুড়িগ্রাম,কুষ্টিয়া,লক্ষ্মীপুর,লালমনিরহাট,মাগুরা,মানিকগঞ্জ,মেহেরপুর,মৌলভীবাজার,নওগাঁ,নড়াইল,নাটোর,নীলফামারী,নোয়াখালী,পাবনা,পঞ্চগড়,পটুয়াখালী,পিরোজপুর,রাজশাহী,রাঙ্গামাটি,রংপুর,সাতক্ষীরা,সিরাজগঞ্জ,সুনামগঞ্জ,সিলেট,ঠাকুরগাঁও'.split(',');

/** True when the product can be ordered inside the landing page. */
export const hasOrderForm = (product) => Boolean(product.inStock && product.orderChoices);

/** The data landing-order.js works with. Prices are for display: the order server checks them again. */
export function orderData(page, product, catalog) {
  return {
    page: page.id, id: product.id, name: product.name, category: product.category, price: product.price,
    types: product.orderTypes.length ? product.orderTypes : product.types,
    colors: product.colors.map((c) => ({ label: c.label, value: c.value, image: c.image ? absolute(c.image) : '' })),
    choices: product.orderChoices.map((g) => g.options.map((o) => o[1])),
    image: product.images[0] ? absolute(product.images[0]) : '',
    delivery: catalog.delivery, whatsapp: /^https:\/\/wa\.me\/\d+$/.test(catalog.whatsapp) ? catalog.whatsapp : '',
  };
}

const picks = (name, legend, items, checked) => '<fieldset class="of-pick" data-f="' + name + '"><legend>' + esc(legend) + '</legend><div class="of-opts">' +
  items.map((html, i) => '<label><input type="radio" name="' + name + '" value="' + i + '"' + (i === checked ? ' checked' : '') + '><span>' + html + '</span></label>').join('') +
  '</div><p class="of-err">' + esc(legend) + ' বেছে নিন।</p></fieldset>';
const field = (key, label, control, error) => '<div class="of-f" data-f="' + key + '"><label for="of-' + key + '">' + label + '</label>' + control + '<p class="of-err">' + error + '</p></div>';

export function orderFormHtml({ page, product, catalog, preview, version }) {
  const data = orderData(page, product, catalog), d = catalog.delivery;
  const only = product.orderChoices.filter((g) => g.options.length === 1).map((g) => g.label + ' ' + g.options[0][0]);
  const one = (list) => (list.length === 1 ? 0 : -1);
  return '<section class="order" id="order"><h2>অর্ডার করুন</h2><p class="of-lead">পণ্য হাতে পেয়ে টাকা দিন। আগে কোনো টাকা লাগবে না।</p>' +
    '<form class="of" novalidate autocomplete="on">' +
    (data.types.length ? picks('type', 'কী নেবেন', data.types.map((t) => esc(t.name) + ' <b>' + taka(t.price) + '</b>'), 0) : '') +
    (product.colors.length > 1 ? picks('color', 'রং', product.colors.map((c) => (c.image ? '<img src="' + esc(srcOf(c.image)) + '" alt="" width="36" height="45" loading="lazy" decoding="async">' : '') + esc(c.label)), 0) : '') +
    product.orderChoices.map((g, i) => (g.options.length > 1 ? picks('size' + i, g.label, g.options.map((o) => esc(o[0])), one(g.options)) : '')).join('') +
    (only.length ? '<p class="of-only">সাইজ: ' + esc(only.join(', ')) + '</p>' : '') +
    '<div class="of-qty"><span id="of-qtyl">পরিমাণ</span><div role="group" aria-labelledby="of-qtyl"><button type="button" data-q="-1" aria-label="একটি কমান">&minus;</button><output data-o="qty" aria-live="polite">1</output><button type="button" data-q="1" aria-label="একটি বাড়ান">+</button></div></div>' +
    field('name', 'আপনার নাম', '<input id="of-name" name="name" type="text" autocomplete="name" maxlength="80">', 'আপনার নাম লিখুন।') +
    field('phone', 'মোবাইল নম্বর', '<input id="of-phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel" maxlength="17" placeholder="01XXXXXXXXX">', 'সঠিক ১১ ডিজিটের মোবাইল নম্বর লিখুন।') +
    '<div class="of-2">' +
    field('district', 'জেলা', '<select id="of-district" name="district"><option value="">জেলা বেছে নিন</option>' + DISTRICTS.map((x) => '<option>' + x + '</option>').join('') + '</select>', 'জেলা বেছে নিন।') +
    field('upazila', 'উপজেলা / থানা', '<select id="of-upazila" name="upazila" disabled><option value="">আগে জেলা বেছে নিন</option></select>', 'উপজেলা বা থানা বেছে নিন।') +
    '</div>' +
    field('address', 'পূর্ণ ঠিকানা', '<textarea id="of-address" name="address" rows="2" maxlength="300" autocomplete="street-address" placeholder="বাসা, রোড, গ্রাম বা এলাকা"></textarea>', 'বাসা, রোড বা এলাকা সহ ঠিকানা লিখুন।') +
    '<dl class="of-sum" aria-live="polite"><div><dt>পণ্যের দাম</dt><dd data-o="sub">' + taka(data.types.length ? data.types[0].price : data.price) + '</dd></div><div><dt>ডেলিভারি চার্জ</dt><dd data-o="fee">জেলা বেছে নিন</dd></div><div class="of-total"><dt>সর্বমোট</dt><dd data-o="total">' + taka(data.types.length ? data.types[0].price : data.price) + '</dd></div></dl>' +
    '<p class="of-hint">ঢাকা ' + taka(d.dhaka) + ', ঢাকার বাইরে ' + taka(d.outside) + (d.freeQty > 0 ? ', ' + d.freeQty + 'টি বা বেশি নিলে ডেলিভারি ফ্রি' : '') + '।</p>' +
    '<div class="of-alert" role="alert" hidden></div>' +
    '<button type="submit" class="cta of-go"' + (preview ? ' disabled' : '') + '><span data-o="go">অর্ডার কনফার্ম করুন</span></button>' +
    '<p class="of-hint">' + (preview ? 'প্রিভিউতে অর্ডার পাঠানো যায় না।' : 'অর্ডারের পর আমরা কল করে কনফার্ম করব।') + '</p></form>' +
    '<noscript><a class="cta" href="/product/' + encodeURIComponent(product.id) + '">এখান থেকে অর্ডার করুন</a></noscript></section>' +
    (preview ? '' : '<script type="application/json" id="lpOrder">' + JSON.stringify(data).replace(/</g, '\\u003c') + '</script>' +
      ['site-api-config.js', 'cart-utils.js', 'landing-order.js'].map((f) => '<script defer src="/' + f + '?v=' + esc(version) + '"></script>').join(''));
}

export const ORDER_CSS = `
.order{max-width:720px;margin:0 auto;padding:40px 16px 0;scroll-margin-top:8px}
.of-lead{color:#4a4a4a;margin:-6px 0 18px}
.of fieldset{border:0;margin:0 0 18px;padding:0;min-width:0}
.of legend,.of-f label,.of-qty>span{display:block;padding:0;margin:0 0 7px;font-weight:600;font-size:15px}
.of-opts{display:flex;flex-wrap:wrap;gap:8px}
.of-opts label{position:relative;display:block}
.of-opts input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.of-opts span{display:flex;align-items:center;gap:8px;min-height:46px;min-width:52px;justify-content:center;padding:6px 14px;border:1px solid #cfcfcf;background:#fff}
.of-opts img{width:36px;height:45px;object-fit:cover;margin:0 0 0 -8px}
.of-opts input:checked+span{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)}
.of-opts input:focus-visible+span{outline:2px solid var(--ink);outline-offset:3px}
.of-only{margin:0 0 18px}
.of-qty{margin-bottom:18px}.of-qty div{display:inline-flex;border:1px solid #cfcfcf}
.of-qty button{width:48px;height:46px;border:0;background:none;font:inherit;font-size:21px;cursor:pointer}.of-qty button:disabled{color:#a8a8a8;cursor:default}
.of-qty output{min-width:40px;line-height:46px;text-align:center;font-weight:700}
.of-f{margin-bottom:16px;min-width:0}
.of-f input,.of-f select,.of-f textarea{display:block;width:100%;min-height:50px;padding:11px 13px;border:1px solid #8c8c8c;border-radius:0;background:#fff;color:var(--ink);font:inherit;font-size:16px}
.of-f textarea{resize:vertical;min-height:78px}.of-f select:disabled{background:var(--soft);color:#6b6b6b}
.of-err{display:none;color:#a3182b;font-size:14px;margin-top:5px}
.bad>.of-err{display:block}.bad>input,.bad>select,.bad>textarea,.bad .of-opts span{border-color:#a3182b}
dl.of-sum{margin:8px 0 0;padding:6px 16px;background:var(--soft);border:0}
.of-sum>div,.of-sum>div:last-child{display:flex;justify-content:space-between;padding:7px 0;border:0}.of-sum dd{font-weight:600}
.of-sum>.of-total{border-top:1px solid #dcd7cf;font-size:19px}.of-sum .of-total dt{font-size:inherit;color:var(--ink);font-weight:700}.of-sum .of-total dd{font-weight:700}
.of-hint{margin-top:9px;font-size:14px;color:#555}
.of-alert{margin-top:14px;padding:11px 14px;background:#fbeaec;color:#7d1020;white-space:pre-line}
.of-go{width:100%;border:0;margin-top:16px;cursor:pointer;font-family:inherit}.of-go:disabled{background:#767676;cursor:default}
.of-done{padding:24px 16px;border:1px solid var(--ink);text-align:center}.of-done dl{text-align:left}.of-done p{margin-top:8px}.of-done .wa{margin-top:18px}
.bar[hidden]{display:none}
@media(min-width:560px){.of-2{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}}`;
