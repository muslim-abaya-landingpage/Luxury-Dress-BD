const { test, expect } = require('@playwright/test');

test.describe('desktop category bar', () => {
  test('every category opens a bar with its own links and newest product; the menu fits', async ({ page }) => {
    for (const width of [1200, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/index.html');
      await expect(page.locator('.desktop-menu .nav-community')).toHaveAttribute('href', /\/community/);
      expect(await page.locator('.desktop-menu').evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1);
    }
    const mega = page.locator('#maMega');
    const keys = await page.locator('.desktop-menu a[data-mega]').evaluateAll((a) => a.filter((x) => x.offsetParent).map((x) => x.dataset.mega));
    expect(keys.length).toBeGreaterThanOrEqual(6);
    for (const key of keys) {
      const top = page.locator(`.desktop-menu a[data-mega="${key}"]`);
      if (!(await top.isVisible())) continue; // a sold-out category leaves the menu once the live stock is known
      await top.hover();
      await expect(top).toHaveAttribute('aria-expanded', 'true');
      await expect(mega.locator('.mega-head a')).toHaveAttribute('href', await top.getAttribute('href'));
      const wrong = await page.evaluate((k) => {
        const own = window.CATEGORY_PRODUCTS[k].map((p) => '/product/' + encodeURIComponent(p.id));
        return [...document.querySelectorAll('#maMega a[href^="/product/"]')].map((a) => a.getAttribute('href')).filter((h) => !own.includes(h));
      }, key);
      expect(wrong, key).toEqual([]);
      await expect(mega.locator('.mega-card')).toBeVisible();
    }
    await page.locator('.desktop-menu a[data-mega="abaya"]').hover();
    await expect(mega.locator('.mega-subs')).toContainText('EMBROIDERY');
    await expect(mega.locator('.mega-subs')).toContainText('BORKA');
    await page.mouse.move(700, 850);
    await expect(mega).toBeHidden();
  });

  test('the picture follows the name under the mouse, in every category', async ({ page }) => {
    test.slow(); // it grows with the number of products
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/index.html');
    const card = page.locator('#maMega .mega-card');
    const keys = await page.locator('.desktop-menu a[data-mega]').evaluateAll((a) => a.filter((x) => x.offsetParent).map((x) => x.dataset.mega));
    for (const key of keys) {
      const top = page.locator(`.desktop-menu a[data-mega="${key}"]`);
      if (!(await top.isVisible())) continue; // a sold-out category leaves the menu once the live stock is known
      await top.hover();
      await expect(top).toHaveAttribute('aria-expanded', 'true');
      const links = page.locator('#maMega .mega-list a');
      const n = await links.count(), pictures = new Set();
      for (let i = 0; i < n; i++) {
        await links.nth(i).hover();
        // Everything about one name is read in a single step: the menu has dozens of names, and a step for each detail
        // took this test over its time limit on a busy machine.
        const read = () => page.evaluate((k) => {
          const a = document.querySelectorAll('#maMega .mega-list a')[k], c = document.querySelector('#maMega .mega-card');
          const href = a.getAttribute('href'), src = c.querySelector('img').getAttribute('src'), file = (u) => String(u || '').split('/').pop();
          const p = href.startsWith('/product/') ? Object.values(window.CATEGORY_PRODUCTS).flat().find((x) => '/product/' + encodeURIComponent(x.id) === href) : null;
          return { name: a.querySelector('span').textContent, href, src, cardName: c.querySelector('b').textContent, cardHref: c.getAttribute('href'),
            ownPhoto: !href.startsWith('/product/') || (!!p && [file(p.imageCard), file(p.image)].includes(file(src))) };
        }, i);
        await expect.poll(async () => { const r = await read(); return r.cardName === r.name && r.cardHref === r.href; }, { message: `${key}: name ${i + 1}` }).toBe(true);
        const now = await read();
        pictures.add(now.src);
        expect(now.ownPhoto, now.href).toBe(true);
      }
      if (n > 3) expect(pictures.size).toBeGreaterThan(2);
    }
  });

  test('keyboard: arrow down goes into the bar, Escape comes back', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/index.html');
    const top = page.locator('.desktop-menu a[data-mega="tops-kurti"]');
    await top.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#maMega .mega-head a')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#maMega')).toBeHidden();
    await expect(top).toBeFocused();
  });
});

// Mobile "Menu" tab opens a mega-menu (Collections pills + a Subcategory
// accordion for Abaya), styled after a competitor's app. Covers: opening the
// panel, the default Abaya subcategory accordion, switching to a category
// with no subcategories, and that it still closes normally.

test.describe('mobile category mega-menu', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/index.html');
    await page.waitForSelector('#mobileMenuPanel');
  });

  test('opens with Collections pills and an Abaya subcategory accordion', async ({ page }) => {
    await page.locator('#mbn-menu').click();
    await expect(page.locator('#mobileMenuPanel')).toHaveClass(/active/);

    const pills = page.locator('.mnp-collections .mnp-pill');
    await expect(pills.first()).toBeVisible();
    await expect(page.locator('.mnp-pill-active')).toContainText('ABAYA');

    const subcat = page.locator('#mnpSubcat');
    await expect(subcat).toBeVisible();
    await expect(subcat.locator('.mnp-subcat-all')).toContainText('ABAYA');
    // Karchupi has no live products right now, so (like the rest of the site's
    // nav) it is left out of the accordion rather than linking to an empty page.
    await expect(subcat.locator('.mnp-subcat-list li')).toHaveCount(1);
    await expect(subcat.locator('.mnp-subcat-list')).toContainText('EMBROIDERY');
  });

  test('switching to a category without subcategories replaces the accordion', async ({ page }) => {
    await page.locator('#mbn-menu').click();
    await page.locator('.mnp-pill', { hasText: 'HIJAB' }).click();
    await expect(page.locator('.mnp-pill-active')).toContainText('HIJAB');
    const subcat = page.locator('#mnpSubcat');
    await expect(subcat.locator('.mnp-subcat-all')).toContainText('HIJAB');
    await expect(subcat.locator('.mnp-subcat-list')).toHaveCount(0);
  });

  test('subcategory link navigates to the real category page', async ({ page }) => {
    await page.locator('#mbn-menu').click();
    await page.locator('#mnpSubcat .mnp-subcat-list a', { hasText: 'EMBROIDERY' }).click();
    await page.waitForURL(/\/embroidery/);
  });

  test('Information and WhatsApp support rows are present, and the panel closes', async ({ page }) => {
    await page.locator('#mbn-menu').click();
    await expect(page.locator('.mnp-info-btn', { hasText: 'আমাদের সম্পর্কে' })).toHaveAttribute('href', /\/about/);
    await expect(page.locator('.mnp-info-btn', { hasText: 'সাহায্য ও সাপোর্ট' })).toHaveAttribute('href', /\/help/);
    await expect(page.locator('.mnp-help-card')).toHaveAttribute('href', /wa\.me/);

    await page.locator('.mnp-close').click();
    await expect(page.locator('#mobileMenuPanel')).not.toHaveClass(/active/);
  });

  test('community card, hide toggle, and wishlist/account links', async ({ page }) => {
    await page.locator('#mbn-menu').click();
    await expect(page.locator('.mnp-community-card')).toHaveAttribute('href', /\/community/);
    const subcat = page.locator('#mnpSubcat');
    await subcat.locator('.mnp-subcat-toggle').click();
    await expect(subcat).toHaveClass(/is-collapsed/);
    await expect(subcat.locator('.mnp-subcat-all')).toBeHidden();
    await subcat.locator('.mnp-subcat-toggle').click();
    await expect(subcat.locator('.mnp-subcat-all')).toBeVisible();
    await subcat.locator('.mnp-subcat-hide').click();
    await expect(subcat).toHaveClass(/is-collapsed/);
    await expect(page.locator('.mnp-info-btn', { hasText: 'পছন্দের তালিকা' })).toHaveAttribute('href', /\/wishlist/);
    await expect(page.locator('.mnp-info-btn', { hasText: 'আমার অ্যাকাউন্ট' })).toHaveAttribute('href', /\/account/);
  });
});

test.describe('mobile bottom bar', () => {
  test('has Category, Community, Home, Chat and Menu', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/index.html');
    const bar = page.locator('#mobile-bottom-nav');
    await expect(bar).toBeVisible();
    await expect(bar.locator('[data-mbn-route="category"]')).toHaveAttribute('href', /\/category/);
    await expect(bar.locator('[data-mbn-route="community"]')).toHaveAttribute('href', /\/community/);
    await expect(bar.locator('[data-mbn-route="home"]')).toHaveClass(/is-active/);
    await expect(bar.locator('#mbn-chat')).toBeVisible();
    await expect(bar.locator('#mbn-menu')).toBeVisible();
  });
});
