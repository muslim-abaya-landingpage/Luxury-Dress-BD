// Store setting "Hide out-of-stock products" (Product Manager → Store settings → SITE_LINKS.hideOutOfStock).
const { test, expect } = require('@playwright/test');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');

async function page(p, on) {
  await p.setContent(`<!doctype html><html><head></head><body>
    <div class="product-grid">
      <article class="card premium-card" id="a">in stock</article>
      <article class="card premium-card is-oos" id="b">sold out</article>
    </div>
    <div class="home-row"><article class="ah-card ah-card-oos" id="c">sold out</article><article class="ah-card" id="d">in stock</article></div>
  </body></html>`);
  await p.addScriptTag({ content: 'window.SITE_LINKS=' + JSON.stringify(on ? { hideOutOfStock: true } : {}) + ';' });
  await p.addScriptTag({ path: path.join(root, 'product-utils.js') });
}

test('off: sold-out cards stay visible', async ({ page: p }) => {
  await page(p, false);
  await expect(p.locator('#b')).toBeVisible();
  await expect(p.locator('#c')).toBeVisible();
});

test('on: sold-out cards are hidden, and come back by themselves when restocked', async ({ page: p }) => {
  await page(p, true);
  await expect(p.locator('#a')).toBeVisible();
  await expect(p.locator('#b')).toBeHidden();
  await expect(p.locator('#c')).toBeHidden();
  await expect(p.locator('#d')).toBeVisible();
  await p.evaluate(() => document.getElementById('b').classList.remove('is-oos')); // live stock update: back in stock
  await expect(p.locator('#b')).toBeVisible();
});

test('homepage bundle (home-catalog-utils.min.js) has the same switch', async ({ page: p }) => {
  await p.setContent('<!doctype html><html><head></head><body><div class="home-row"><article class="ah-card ah-card-oos" id="c">sold out</article></div></body></html>');
  await p.addScriptTag({ content: 'window.SITE_LINKS={hideOutOfStock:true};' });
  await p.addScriptTag({ path: path.join(root, 'home-catalog-utils.min.js') });
  await expect(p.locator('#c')).toBeHidden();
});
