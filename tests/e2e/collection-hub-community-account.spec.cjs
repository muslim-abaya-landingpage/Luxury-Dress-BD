// /category collection hub, /community feed and /account page (phone + desktop). The Apps Script API and
// the community feed are mocked, so no real customer data is used.
const { test, expect } = require('@playwright/test');

const PHOTO = 'https://images.muslimabaya.com/reviews/2026/11111111-2222-3333-4444-555555555555.webp';

test.describe('collection hub', () => {
  for (const width of [390, 1280]) {
    test(`/category shows photo cards then text cards @${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/category.html');
      const cards = page.locator('.ch-grid .ch-card');
      await expect(cards.first()).toBeVisible();
      expect(await cards.count()).toBeGreaterThanOrEqual(3);
      await expect(cards.first().locator('.ch-card-title')).toHaveText(/\S/);
      await expect(cards.first()).toHaveAttribute('href', /\/[a-z-]+/);
      await expect(page.locator('.ch-more-title')).toHaveText('আরও দেখুন');
      await expect(page.locator('.ch-text-all')).toHaveAttribute('href', /category\?all=1/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
  test('?all=1 still lists every product with filters', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/category.html?all=1');
    await expect(page.locator('.product-grid > .card').first()).toBeVisible();
    await expect(page.locator('.ch-grid')).toHaveCount(0);
  });
});

test.describe('community feed', () => {
  const posts = [
    { id: 'p1', kind: 'review', body: 'খুব সুন্দর', photos: [PHOTO], poll: [], product: { id: 'ABY-MAROON-1', name: 'Maroon Abaya Set', image: '', price: 1250 }, name: 'Sumaiya', verified: true, createdAt: Date.now() - 864e5, reactionTotal: 2, reactions: { love: 2, dua: 0, like: 0 }, comments: 1 },
    { id: 'p2', kind: 'poll', body: 'কোন ফেব্রিক?', photos: [], poll: ['Cherry', 'Nidha'], votes: [1, 3], product: null, name: 'Nadia', verified: false, createdAt: Date.now() - 36e5, reactionTotal: 0, reactions: { love: 0, dua: 0, like: 0 }, comments: 0 },
  ];
  async function mock(page, calls) {
    await page.route(/images\.muslimabaya\.com/, (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: '' }));
    await page.route('**/api/community**', async (route) => {
      const req = route.request();
      if (req.method() === 'GET') {
        const u = new URL(req.url());
        if (u.searchParams.get('post')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, post: Object.assign({}, posts[0], { commentList: [{ id: 'c1', name: 'Rumi', body: 'মাশাআল্লাহ', createdAt: Date.now() }] }) }) });
        const tab = u.searchParams.get('tab') || 'all';
        const list = tab === 'all' ? posts : posts.filter((p) => p.kind === tab);
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, posts: list, next: '', total: list.length, stories: [{ id: 'p1', name: 'Sumaiya', photo: PHOTO, kind: 'review' }] }) });
      }
      const body = JSON.parse(req.postData() || '{}');
      calls.push(body);
      let out = { ok: true, reactions: {}, votes: {}, saved: {}, posts: [] };
      if (body.action === 'react') out = { ok: true, reactions: { love: 3, dua: 0, like: 0 }, reactionTotal: 3, mine: body.reaction };
      if (body.action === 'vote') out = { ok: true, votes: [2, 3], mine: body.option };
      if (body.action === 'save') out = { ok: true, saved: true };
      if (body.action === 'comment') out = { ok: true, comment: { id: 'c2', name: 'Ayesha', body: body.body, createdAt: Date.now() } };
      if (body.action === 'create') out = { ok: true, id: 'p9', status: 'pending' };
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(out) });
    });
  }

  test('reading is public; tabs, poll results and shop-the-look show', async ({ page }) => {
    const calls = [];
    await mock(page, calls);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/community.html');
    await expect(page.locator('.cf-post')).toHaveCount(2);
    await expect(page.locator('.cf-story:not(.cf-story-me)')).toHaveCount(1);
    await expect(page.locator('.cf-shop').first()).toContainText('Maroon Abaya Set');
    await expect(page.locator('.cf-poll-opt').nth(1)).toContainText('75%');
    await page.locator('[data-cf-tab="poll"]').click();
    await expect(page.locator('.cf-post')).toHaveCount(1);
    await expect(page.locator('#mobile-bottom-nav [data-mbn-route="community"]')).toHaveClass(/is-active/);
    // signed out: a like asks for sign-in in a box and the page stays
    await page.locator('[data-cf-tab="all"]').click();
    await page.locator('[data-cf-like="p1"]').click();
    await expect(page.locator('#cfAsk')).toBeVisible();
    await expect(page.locator('#cfAskGo')).toHaveAttribute('href', '/signin?next=' + encodeURIComponent('/community?post=p1'));
    await page.locator('.cf-ask-no').click();
    await expect(page.locator('#cfAsk')).toBeHidden();
    expect(page.url()).toContain('/community');
    expect(calls.length).toBe(0);
  });

  for (const width of [390, 1280]) {
    test(`signed out: Saved, Notifications and the post form open; the draft survives sign-in @${width}px`, async ({ page }) => {
      const calls = [];
      await mock(page, calls);
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/community.html');
      await expect(page.locator('.cf-post')).toHaveCount(2);
      await page.locator('[data-cf-tab="saved"]').click();
      await expect(page.locator('#cfStatus')).toContainText('এখনো কিছু সেভ করেননি');
      await expect(page.locator('.cf-post')).toHaveCount(0);
      await page.locator('#cfStatus [data-cf-view="feed"]').click();
      await expect(page.locator('.cf-post')).toHaveCount(2);
      await expect(page.locator('#cfStatus')).toBeHidden();
      await page.locator('.cf-hero-tools [data-cf-notify]').click();
      await expect(page.locator('#cfNotifyList a')).toHaveAttribute('href', /^\/signin\?next=/);
      await page.keyboard.press('Escape');
      await page.locator('.cf-prompt').click();
      await page.locator('[data-cf-kind="poll"]').click();
      await page.locator('#cfBody').fill('কোন রং ভালো?');
      await page.locator('[name="opt0"]').fill('কালো');
      await page.locator('#cfSubmit').click();
      await expect(page.locator('#cfAsk')).toBeVisible();
      expect(await page.evaluate(() => { const b = document.querySelector('#cfAskGo').getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2).id; })).toBe('cfAskGo'); // above the form
      expect(calls.length).toBe(0);
      const next = new URL(await page.locator('#cfAskGo').getAttribute('href'), 'https://x.test').searchParams.get('next');
      expect(next).toBe('/community?compose=draft');
      await page.evaluate(() => localStorage.setItem('ma_auth_session', JSON.stringify({ token: 't1', name: 'Ayesha', expires: Date.now() + 864e5 })));
      await page.goto('/community.html?compose=draft');
      await expect(page.locator('#cfBody')).toHaveValue('কোন রং ভালো?');
      await expect(page.locator('[name="opt0"]')).toHaveValue('কালো');
      await page.locator('#cfSubmit').click();
      await expect(page.locator('#cfComposer')).toBeHidden();
      expect(calls.find((c) => c.action === 'create').post).toMatchObject({ kind: 'poll', body: 'কোন রং ভালো?' });
    });
  }

  test('an expired sign-in stays quiet while reading', async ({ page }) => {
    await mock(page, []);
    await page.route('**/api/community', (r) => (r.request().method() === 'POST' ? r.fulfill({ json: { ok: false, error: 'AUTH_REQUIRED' } }) : r.fallback()));
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('ma_auth_session', JSON.stringify({ token: 'old', name: 'Ayesha', expires: Date.now() + 864e5 })));
    await page.goto('/community.html');
    await expect(page.locator('.cf-post')).toHaveCount(2);
    await expect(page.locator('#cfAsk')).toBeHidden();
    expect(page.url()).toContain('/community');
  });

  test('signed in: react, vote, save, comment and create a post', async ({ page }) => {
    const calls = [];
    await mock(page, calls);
    await page.addInitScript(() => localStorage.setItem('ma_auth_session', JSON.stringify({ token: 't1', email: 'a@example.com', name: 'Ayesha', expires: Date.now() + 864e5 })));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/community.html');
    await page.locator('[data-cf-like="p1"]').click();
    await expect(page.locator('[data-cf-like="p1"]')).toContainText('3');
    await page.locator('.cf-poll-opt').first().click();
    await expect(page.locator('.cf-poll-opt').first()).toHaveClass(/is-mine/);
    await page.locator('[data-cf-save="p1"]').first().click();
    await expect(page.locator('.cf-post[data-id="p1"] [data-cf-save]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('.cf-post[data-id="p1"] .cf-text').click();
    await expect(page.locator('#cfDetail')).toBeVisible();
    await expect(page.locator('.cf-comments')).toContainText('মাশাআল্লাহ');
    await page.locator('#cfCommentForm input').fill('খুব সুন্দর লাগছে');
    await page.locator('#cfCommentForm button').click();
    await expect(page.locator('.cf-comments')).toContainText('খুব সুন্দর লাগছে');
    await page.locator('[data-cf-close="detail"]').click();
    await page.locator('.cf-prompt').click();
    await expect(page.locator('#cfComposer')).toBeVisible();
    await expect(page.locator('#cfPollEdit')).toBeHidden(); // poll fields only for a poll
    await expect(page.locator('#cfComposeForm [name="size"]')).toBeVisible();
    await page.locator('[data-cf-kind="poll"]').click();
    await expect(page.locator('#cfComposeForm [name="size"]')).toBeHidden();
    await page.locator('#cfBody').fill('কোন রং?');
    await page.locator('[name="opt0"]').fill('কালো');
    await page.locator('[name="opt1"]').fill('মেরুন');
    await page.locator('#cfSubmit').click();
    await expect(page.locator('#cfComposer')).toBeHidden();
    const create = calls.find((c) => c.action === 'create');
    expect(create.post).toMatchObject({ kind: 'poll', body: 'কোন রং?', poll: ['কালো', 'মেরুন'] });
    expect(create.token).toBe('t1');
    expect(calls.map((c) => c.action)).toEqual(expect.arrayContaining(['react', 'vote', 'save', 'comment', 'create']));
  });

  for (const width of [390, 1280]) {
    test(`Explore, Reels, About and Notifications @${width}px`, async ({ page }) => {
      const calls = [], gets = [];
      await mock(page, calls);
      page.on('request', (r) => { if (r.method() === 'GET' && /\/api\/community\?/.test(r.url())) gets.push(new URL(r.url()).searchParams.get('media')); });
      await page.addInitScript(() => localStorage.setItem('ma_auth_session', JSON.stringify({ token: 't1', email: 'a@example.com', name: 'Ayesha', expires: Date.now() + 864e5 })));
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/community.html');
      const nav = page.locator(width > 768 ? '.cf-side' : '.cf-bnav');
      await page.locator('#cfAboutBtn').click();
      await expect(page.locator('#cfAbout')).toBeVisible();
      await page.locator('#cfAboutBtn').click();
      await nav.locator('[data-cf-view="explore"]').click();
      await expect(page.locator('.cf-tile')).toHaveCount(2);
      await page.locator('[data-cf-mode="list"]').click();
      await expect(page.locator('.cf-post')).toHaveCount(2);
      await nav.locator('[data-cf-view="reels"]').click();
      await expect(page.locator('.cf-reel-head')).toBeVisible();
      await expect.poll(() => gets.filter(Boolean)).toEqual(['any', 'video']);
      await page.locator('.cf-hero-tools [data-cf-notify]').click();
      await expect(page.locator('#cfNotifyList')).toContainText('নতুন কিছু নেই');
      await page.keyboard.press('Escape');
      await expect(page.locator('#cfNotify')).toBeHidden();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }

  for (const width of [390, 1280]) {
    test(`Shop opens exactly the tagged product, in the colour of the photo, and puts it in the bag @${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await mock(page, []);
      const tag = { id: 'premium-cy-fabric-burqa-set-stylish-modest-wear', name: 'Old name', image: '', price: 1 };
      await page.route('**/api/community?**', async (r) => {
        tag.image = await page.evaluate((id) => Object.values(window.CATEGORY_PRODUCTS).flat().find((p) => p.id === id).colorVariants[2].image, tag.id);
        await r.fulfill({ json: { ok: true, posts: [Object.assign({}, posts[0], { product: tag })], next: '', total: 1, stories: [] } });
      });
      await page.goto('/community.html');
      const want = await page.evaluate((id) => { const p = Object.values(window.CATEGORY_PRODUCTS).flat().find((x) => x.id === id); return { name: p.name, price: '৳' + Number(p.price).toLocaleString('en-IN'), color: p.colorVariants[2].colorLabel }; }, tag.id);
      await expect(page.locator('.cf-shop strong')).toHaveText(want.name); // today's name, not the one saved in the post
      await page.locator('.cf-shop-btn').click();
      const bar = page.locator('.ma-psheet.is-side');
      await expect(bar.locator('.ma-psheet-name')).toHaveText(want.name);
      await expect(bar.locator('.ma-psheet-bag[data-ready="1"]')).toBeVisible({ timeout: 15000 });
      await expect(bar.locator('.pqv-color-opt.is-active')).toHaveAttribute('data-color-label', want.color);
      await expect(bar.locator('.ma-psheet-total')).toContainText(want.color);
      await expect(bar.locator('.ma-psheet-total')).toContainText(want.price);
      const box = await bar.locator('.ma-psheet-box').boundingBox();
      expect(Math.round(box.x + box.width)).toBe(width);
      await bar.locator('.ma-psheet-bag').click();
      await expect(bar).toHaveCount(0);
      const lines = await page.evaluate(() => window.loadStoreCart({ readOnly: true }));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ id: tag.id, colorLabel: want.color });
      expect('৳' + Number(lines[0].price).toLocaleString('en-IN')).toBe(want.price);
    });
  }

  test('empty feed says so (no sample posts)', async ({ page }) => {
    await page.route('**/api/community**', (r) => r.fulfill({ contentType: 'application/json', body: '{"ok":true,"posts":[],"next":"","total":0,"stories":[]}' }));
    await page.goto('/community.html');
    await expect(page.locator('#cfStatus')).toContainText('এখনো কোনো পোস্ট');
    await expect(page.locator('.cf-post')).toHaveCount(0);
  });
});

test.describe('account page', () => {
  test('signed-out visitors go to sign-in', async ({ page }) => {
    await page.goto('/account.html');
    await page.waitForURL(/\/signin/);
    expect(page.url()).toContain('next=%2Faccount');
  });

  test('signed-in: details, orders, vouchers, addresses and profile save', async ({ page }) => {
    const calls = [];
    let profile = { email: 'a@example.com', phone: '01711111111', name: 'Ayesha', gender: '', hasPassword: true, addresses: [] };
    await page.route(/script\.google\.com/, async (route) => {
      const body = new URLSearchParams(route.request().postData() || '');
      const type = body.get('RecordType');
      calls.push(type);
      let out = { ok: false, error: 'UNKNOWN' };
      if (type === 'CustomerAccount') out = { ok: true, profile, orders: [{ orderId: 'MA-101', date: '2026-12-01T10:00:00Z', product: 'Maroon Abaya', size: '52', qty: 1, total: 1450, status: 'Delivered', coupon: 'EID10' }], vouchers: [{ code: 'EID10', uses: 1, saved: 150, lastUsed: '2026-12-01T10:00:00Z' }] };
      if (type === 'CustomerProfileSave') { profile = Object.assign({}, profile, { name: body.get('Name'), gender: body.get('Gender') }); out = { ok: true, profile, message: 'তথ্য সেভ হয়েছে।' }; }
      if (type === 'CustomerAddressesSave') { profile.addresses = JSON.parse(body.get('Addresses')).map((a, i) => Object.assign({ id: 'id' + i }, a)); out = { ok: true, addresses: profile.addresses, message: 'ঠিকানা সেভ হয়েছে।' }; }
      await route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(out) });
    });
    await page.addInitScript(() => localStorage.setItem('ma_auth_session', JSON.stringify({ token: 't1', email: 'a@example.com', phone: '01711111111', name: 'Ayesha', expires: Date.now() + 864e5 })));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/account.html');
    await expect(page.locator('#acVName')).toHaveText('Ayesha');
    await expect(page.locator('#acOrderCount')).toHaveText('1');

    await page.locator('[data-ac-edit="profile"]').click();
    await page.locator('#acProfileForm [name="name"]').fill('Ayesha Khan');
    await page.locator('#acProfileForm [name="gender"]').selectOption('female');
    await page.locator('#acProfileForm button[type="submit"]').click();
    await expect(page.locator('#acVName')).toHaveText('Ayesha Khan');
    await expect(page.locator('#acVGender')).toHaveText('নারী');

    await page.locator('[data-ac-tab="orders"]').click();
    await expect(page.locator('.ac-order')).toContainText('MA-101');
    await page.locator('[data-ac-tab="vouchers"]').click();
    await expect(page.locator('.ac-voucher-code')).toHaveText('EID10');
    await page.locator('[data-ac-tab="addresses"]').click();
    await page.locator('#acAddAddress').click();
    await page.locator('#acAddressForm [name="label"]').fill('বাসা');
    await page.locator('#acAddressForm [name="address"]').fill('Mirpur 10, Dhaka');
    await page.locator('#acAddressForm button[type="submit"]').click();
    await expect(page.locator('.ac-address')).toContainText('Mirpur 10');
    expect(calls).toEqual(expect.arrayContaining(['CustomerAccount', 'CustomerProfileSave', 'CustomerAddressesSave']));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
