// Product cards: tapping a colour dot shows that colour's photo on the card, and the order button opens the
// product page with the same colour already chosen.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const real = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');
const host = 'https://images.muslimabaya.com/images/uploads/';
// A product of its own, so the owner's catalog edits cannot break this test.
const catalog = real + '\n(function(){var a=window.CATEGORY_PRODUCTS.abaya,h=' + JSON.stringify(host) + ';' +
  'var names=["Blue","Red","Green","Grey","Black","Camel","Peach","Navy"];' +
  'var v=names.map(function(n){return {color:n.toLowerCase(),colorLabel:n,image:n==="Grey"?"":h+"t-"+n.toLowerCase()+".webp"};});' +
  'a.push({id:"T-COLOURS",name:"Colour Test Abaya",category:"abaya",price:1500,stock:"in",image:h+"t-blue.webp",imageCard:h+"t-blue-card.webp",' +
  'images:v.slice(1).map(function(x){return x.image;}).filter(Boolean),sizes:"50, 52",color:"blue",colorLabel:names.join(", "),colorVariants:v,dateAdded:"2099-01-01"});})();\n';
const svg = (c) => `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="${c}"/></svg>`;

async function open(page, url) {
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: catalog }));
  await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook|clarity\.ms|script\.google\.com|\/api\/stock/, (r) => r.fulfill({ status: 204, body: '' }));
  await page.route(/images\.muslimabaya\.com/, async (r) => {
    const m = r.request().url().match(/t-([a-z]+)/);
    if (m && m[1] === 'red') await new Promise((ok) => setTimeout(ok, 700)); // a slow photo
    if (m && m[1] === 'camel') return r.fulfill({ status: 404, body: '' }); // a deleted photo
    return r.fulfill({ contentType: 'image/svg+xml', body: svg(m ? m[1] : 'silver') });
  });
  await page.goto(url);
}
const card = (page) => page.locator('.premium-card', { hasText: 'Colour Test Abaya' }).first();
const dot = (page, c) => card(page).locator(`.card-color-dot[data-card-color="${c}"]`);

for (const vp of [{ name: 'phone', width: 360, height: 760 }, { name: 'desktop', width: 1280, height: 900 }]) {
  test.describe(vp.name, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.width < 600 });

    test('a colour dot changes the photo and the order button keeps that colour', async ({ page }) => {
      await open(page, '/abaya');
      const c = card(page), img = c.locator('.card-img-primary');
      await expect(dot(page, 'blue')).toHaveAttribute('aria-pressed', 'true');
      const before = await c.boundingBox();
      await dot(page, 'green').click();
      await expect(img).toHaveAttribute('src', /t-green\.webp$/);
      await expect(dot(page, 'green')).toHaveClass(/is-active/);
      await expect(c.locator('.card-color-dot.is-active')).toHaveCount(1);
      await expect(page).toHaveURL(/\/abaya/); // the tap does not open the product

      // Slow red, then black: the last tapped colour stays.
      await dot(page, 'red').click();
      await dot(page, 'black').click();
      await expect(img).toHaveAttribute('src', /t-black\.webp$/);
      await page.waitForTimeout(900);
      await expect(img).toHaveAttribute('src', /t-black\.webp$/);

      // Grey has no photo: it gets no dot, so a card can never show another colour's dress for it.
      await expect(dot(page, 'grey')).toHaveCount(0);
      await expect(c.locator('.card-color-count')).toHaveText('7 COLORS');

      // "+2" opens the rest without changing the card's size.
      await expect(c.locator('.card-color-dot:visible')).toHaveCount(5);
      await c.locator('.card-color-more').click();
      await expect(c.locator('.card-color-dot:visible')).toHaveCount(7);
      await dot(page, 'navy').click();
      await expect(img).toHaveAttribute('src', /t-navy\.webp$/);
      // This photo cannot be loaded: the main photo, not the navy one from before.
      await dot(page, 'camel').click();
      await expect(img).toHaveAttribute('src', /t-blue-card\.webp$/);
      await dot(page, 'navy').click();
      await expect(img).toHaveAttribute('src', /t-navy\.webp$/);
      const after = await c.boundingBox();
      expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/cards-${vp.name}.png` });

      await c.locator('a.card-cta').click();
      await expect(page).toHaveURL(/\/product\/T-COLOURS\?color=navy/);
    });
  });
}

for (const vp of [{ name: 'phone', width: 360, height: 760 }, { name: 'desktop', width: 1280, height: 900 }]) {
  test(`${vp.name}: homepage and related-product cards have the same colour dots`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await open(page, '/index.html');
    const check = async (c) => {
      await c.scrollIntoViewIfNeeded();
      const img = c.locator('.ah-card-picture img'), before = (await c.boundingBox()).height;
      await expect(c.locator('.card-color-dot:visible')).toHaveCount(5);
      await c.locator('.card-color-dot[data-card-color="green"]').click();
      await expect(img).toHaveAttribute('src', /t-green\.webp$/);
      await expect(c.locator('.card-color-dot.is-active')).toHaveAttribute('data-card-color', 'green');
      for (const a of await c.locator('a[href*="/product/"]').all()) await expect(a).toHaveAttribute('href', '/product/T-COLOURS?color=green');
      await c.locator('.card-color-dot[data-card-color="blue"]').click();
      await expect(img).toHaveAttribute('src', /t-blue-card\.webp$/);
      expect(Math.abs((await c.boundingBox()).height - before)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      if (process.env.SHOT) await c.screenshot({ path: `${process.env.SHOT}/ah-${vp.name}.png` });
    };
    await check(page.locator('.home-row .ah-card[data-pid="T-COLOURS"]').first());
    await page.goto('/product/ABY-MAROON-1');
    await page.evaluate(() => { // make sure the test product is one of the related ones
      const p = Object.values(window.CATEGORY_PRODUCTS).flat().find((x) => x.id === 'T-COLOURS');
      document.querySelector('.pqv-home-related .home-row').insertAdjacentHTML('afterbegin', window.pqvHomeCardHtml(p));
    });
    await check(page.locator('.pqv-home-related .ah-card[data-pid="T-COLOURS"]').first());
  });
}

test('one design saved as a product per colour: the card offers the other colours and opens the right product', async ({ page }) => {
  const add = '(function(){var h=' + JSON.stringify(host) + ';[["K-1","Black",450],["K-2","Red",450],["K-3","Green",999]].forEach(function(x){' +
    'window.CATEGORY_PRODUCTS["tops-kurti"].push({id:x[0],name:"Sibling Maxi Dress - "+x[1],category:"tops-kurti",price:x[2],stock:"in",image:h+"t-"+x[1].toLowerCase()+".webp",sizes:"38",color:x[1].toLowerCase(),colorLabel:x[1]});});})();';
  await open(page, '/abaya');
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: catalog + add }));
  await page.goto('/tops-kurti');
  const c = page.locator('.premium-card', { hasText: 'Sibling Maxi Dress - Black' }).first();
  const idx = await c.getAttribute('data-product-idx');
  const same = page.locator(`.premium-card[data-product-idx="${idx}"]`);
  // Green has another price, so it is not offered as "the same dress in green".
  await expect(same.locator('.card-color-dot')).toHaveCount(2);
  await same.locator('.card-color-dot[data-card-color="red"]').click();
  await expect(same.locator('.card-img-primary')).toHaveAttribute('src', /t-red\.webp$/);
  await expect(same.locator('.card-title-text')).toHaveText('Sibling Maxi Dress - Red');
  await expect(same.locator('a.card-cta')).toHaveAttribute('href', '/product/K-2');
});

test('the product page starts on the colour in the address; an unknown colour changes nothing', async ({ page }) => {
  // ABY-MAROON-1 has a page of its own in the repository; it gets two test colours here.
  const twoColours = catalog + '(function(){var p=window.CATEGORY_PRODUCTS.abaya.find(function(x){return x.id==="ABY-MAROON-1";});' +
    'p.colorLabel="Maroon, Navy";p.color="maroon";p.images=["' + host + 't-navy.webp"];' +
    'p.colorLabel+=", Olive";p.images.push("' + host + 't-extra.webp");' + // an extra view that belongs to no colour
    'p.colorVariants=[{color:"maroon",colorLabel:"Maroon",image:p.image},{color:"navy",colorLabel:"Navy",image:"' + host + 't-navy.webp"},{color:"olive",colorLabel:"Olive",image:""}];})();';
  await open(page, '/abaya');
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: twoColours }));
  await page.goto('/product/ABY-MAROON-1?color=navy');
  await expect(page.locator('.pqv-color-opt.is-active')).toHaveAttribute('data-color-value', 'navy');
  await expect(page.locator('.pqv-color-name')).toHaveText('Navy');
  await expect(page.locator('#pqvMainImg')).toHaveAttribute('src', /t-navy\.webp/);
  // Olive has no photo: the extra view is not passed off as olive, and the customer is told.
  const note = page.locator('.pqv-color-nophoto');
  await expect(note).toHaveCount(0);
  await page.locator('.pqv-color-opt[data-color-value="olive"]').click();
  await expect(note).toBeVisible();
  await expect(page.locator('.pqv-color-opt[data-color-value="olive"]')).toHaveAttribute('data-color-image', '');
  await page.locator('.pqv-color-opt[data-color-value="navy"]').click();
  await expect(note).toBeHidden();
  for (const url of ['/product/ABY-MAROON-1', '/product/ABY-MAROON-1?color=no-such-colour']) {
    await page.goto(url);
    await expect(page.locator('.pqv-color-opt.is-active')).toHaveAttribute('data-color-value', 'maroon');
  }
});
