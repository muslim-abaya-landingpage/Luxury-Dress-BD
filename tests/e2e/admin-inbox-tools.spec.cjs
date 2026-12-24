// Inbox tools: 24-hour reply window, spam, photo, emoji, team quick replies, order from chat, new-message alert.
const { test, expect } = require('@playwright/test');

const PAGE_ID = '381729145014885';
function contacts(now) {
  return [
    { pageId: PAGE_ID, pageName: 'Muslim Abaya', psid: 'a', name: 'Ayesha', lastSeen: 'আজ', lastSeenMs: now - 60000, lastInMs: now - 21.5 * 3600000, lastMessage: 'দাম কত?', lastDirection: 'in', unread: 1, status: 'নতুন', fromAd: false, assignedTo: '' },
    { pageId: PAGE_ID, pageName: 'Muslim Abaya', psid: 'b', name: 'Karim', lastSeen: 'গতকাল', lastSeenMs: now - 3e8, lastInMs: now - 30 * 3600000, lastMessage: 'ok', lastDirection: 'in', unread: 0, status: 'নতুন', fromAd: false, assignedTo: '' },
  ];
}

async function open(page, opts = {}) {
  const now = Date.now();
  if (opts.undo != null) await page.addInitScript((n) => { window.MA_INBOX_UNDO_SECONDS = n; }, opts.undo);
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin",name:"Owner"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `
    window.__calls = []; window.__unread = 1;
    var C = ${JSON.stringify(contacts(now))};
    window.MaAdmin = { cached: function () { return null; }, logout: function () {}, getSession: function () { return { token: 'tok' }; },
      inboxCall: function (type, f) {
        window.__calls.push([type, f]);
        if (type === 'InboxQuickGet') return Promise.resolve({ ok: true, replies: ${JSON.stringify(opts.quick || [])} });
        if (type === 'InboxQuickSave') return Promise.resolve({ ok: true, replies: JSON.parse(f.Replies) });
        if (type === 'InboxThread' || type === 'InboxProfile') { var c = C.filter(function (x) { return x.psid === f.PSID; })[0]; return Promise.resolve({ ok: true, contact: c, messages: [{ direction: 'in', text: c.lastMessage, time: 'আজ', timeMs: c.lastInMs }] }); }
        if (type === 'InboxUpdate') { C.forEach(function (x) { if (x.psid === f.PSID) { x.status = f.Status; x.spam = f.Status === 'স্প্যাম'; } }); return Promise.resolve({ ok: true }); }
        if (type === 'InboxPhoto') return Promise.resolve({ ok: true, messageId: 'm1' });
        if (type === 'InboxReply') return Promise.resolve({ ok: true, messageId: 'm2' });
        var list = C.filter(function (x) { return f && f.Status ? x.status === f.Status : !x.spam; });
        return Promise.resolve({ ok: true, pages: [{ id: '${PAGE_ID}', name: 'Muslim Abaya', connected: true }], statuses: ['নতুন', 'অর্ডার কনফার্ম', 'স্প্যাম'], team: [], contacts: list,
          stats: { total: list.length, unread: window.__unread, fromAd: 0, confirmed: 0, spam: C.filter(function (x) { return x.spam; }).length, byPage: {} } });
      } };` }));
  await page.route('**/api/inbox-photo', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, url: 'https://images.muslimabaya.com/inbox/202612/' + 'a'.repeat(24) + '.jpg' }) }));
  await page.route('https://graph.facebook.com/**', (r) => r.abort());
  await page.goto('/admin-inbox.html');
  await expect(page.locator('#ibxList .ibx-item')).toHaveCount(2);
}

test('24-hour window: hours left in the chat, an urgent tag in the list, and a warning once it has passed', async ({ page }) => {
  await open(page);
  await expect(page.locator('.ibx-item[data-psid="a"] .ibx-tag.urgent')).toContainText('বাকি');
  await page.locator('.ibx-item[data-psid="a"]').click();
  await expect(page.locator('#ibxWindow .ibx-window.warn')).toContainText('উত্তর দেওয়া যাবে');
  await page.locator('.ibx-item[data-psid="b"]').click();
  await expect(page.locator('#ibxWindow .ibx-window.over')).toContainText('২৪ ঘণ্টা পার');
});

test('spam: the chat leaves the list and comes back from the spam filter', async ({ page }) => {
  await open(page);
  await page.locator('.ibx-item[data-psid="b"]').click();
  page.once('dialog', (d) => d.accept());
  await page.locator('#ibxSpamBtn').click();
  await expect(page.locator('#ibxList .ibx-item')).toHaveCount(1);
  expect(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'InboxUpdate').pop()[1].Status)).toBe('স্প্যাম');
  await page.locator('#fStatus').selectOption('স্প্যাম');
  await expect(page.locator('.ibx-item[data-psid="b"] .ibx-tag.spam')).toHaveText('স্প্যাম');
});

test('photo: shrunk to JPEG, uploaded, then sent to the chat', async ({ page }) => {
  await open(page);
  await page.locator('.ibx-item[data-psid="a"]').click();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const upload = page.waitForRequest('**/api/inbox-photo');
  await page.locator('#ibxPhotoFile').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: png });
  const body = JSON.parse((await upload).postData());
  expect(Buffer.from(body.content, 'base64').subarray(0, 3).toString('hex')).toBe('ffd8ff');
  await expect(page.locator('#ibxNote')).toContainText('ছবি পাঠানো হয়েছে');
  const sent = await page.evaluate(() => window.__calls.filter((c) => c[0] === 'InboxPhoto').pop()[1]);
  expect(sent.PSID).toBe('a');
  expect(sent.Url).toContain('/inbox/202612/');
});

test('emoji goes into the reply; team quick replies come from the server and can be edited', async ({ page }) => {
  await open(page, { quick: ['টিমের উত্তর এক', 'টিমের উত্তর দুই'] });
  await page.locator('.ibx-item[data-psid="a"]').click();
  await page.locator('#ibxEmojiBtn').click();
  await page.locator('[data-emoji="🤲"]').click();
  await expect(page.locator('#ibxText')).toHaveValue('🤲');
  await expect(page.locator('#ibxQuick [data-q="0"]')).toContainText('টিমের উত্তর এক');
  await page.locator('#ibxQuickEdit').click();
  await page.locator('#ibxQuickText').fill('নতুন এক\n\nনতুন দুই\nদ্বিতীয় লাইন');
  await page.locator('#ibxQuickSave').click();
  const saved = await page.evaluate(() => JSON.parse(window.__calls.filter((c) => c[0] === 'InboxQuickSave').pop()[1].Replies));
  expect(saved).toEqual(['নতুন এক', 'নতুন দুই\nদ্বিতীয় লাইন']);
  await expect(page.locator('#ibxQuick [data-q="1"]')).toContainText('নতুন দুই');
});

test('order from chat links to a prefilled new order; unread growth updates the tab title', async ({ page }) => {
  await open(page);
  await page.locator('.ibx-item[data-psid="a"]').click();
  await page.locator('#ibxDetailsBtn').click();
  const href = await page.locator('#ibxOrderLink').getAttribute('href');
  expect(href).toContain('admin-order-new.html?inbox=' + PAGE_ID);
  expect(href).toContain('psid=a');
  expect(href).toContain('name=Ayesha');
  await expect(page).toHaveTitle(/^\(1\) /);
  await page.evaluate(() => { window.__unread = 3; });
  await page.locator('#ibxRefresh').click();
  await expect(page).toHaveTitle(/^\(3\) /);
});

test('undo send: a reply waits with "বাতিল"; cancelling sends nothing and gives the text back, otherwise it goes', async ({ page }) => {
  await open(page, { undo: 2 });
  await page.locator('.ibx-item[data-psid="a"]').click();
  await page.locator('#ibxText').fill('ভুল দাম ৳999');
  await page.locator('#ibxSend').click();
  await expect(page.locator('#ibxUndo')).toContainText('সেকেন্ডে যাবে');
  await expect(page.locator('#ibxText')).toHaveValue('');
  await page.locator('#ibxUndoCancel').click();
  await expect(page.locator('#ibxUndo')).toHaveCount(0);
  await expect(page.locator('#ibxText')).toHaveValue('ভুল দাম ৳999');
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'InboxReply').length)).toBe(0);

  await page.locator('#ibxText').fill('সঠিক দাম ৳1650');
  await page.locator('#ibxSend').click();
  await expect(page.locator('#ibxUndo')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__calls.filter((c) => c[0] === 'InboxReply').length), { timeout: 5000 }).toBe(1);
  expect(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'InboxReply')[0][1].Text)).toBe('সঠিক দাম ৳1650');
  await expect(page.locator('#ibxUndo')).toHaveCount(0);
});

test('message menu on a sent message: correction, copy, and where to unsend (Messenger) or why not (WhatsApp)', async ({ page }) => {
  await open(page, { undo: 0 });
  await page.evaluate(() => {
    const orig = window.MaAdmin.inboxCall;
    window.MaAdmin.inboxCall = (t, f) => t === 'InboxThread'
      ? Promise.resolve({ ok: true, contact: { pageId: '381729145014885', psid: f.PSID, name: 'Ayesha', lastInMs: Date.now() - 3600000 }, messages: [{ direction: 'in', text: 'দাম?', time: 'আজ' }, { direction: 'out', text: 'দাম ৳999', time: 'আজ', by: 'Owner' }] })
      : orig(t, f);
  });
  await page.locator('.ibx-item[data-psid="a"]').click();
  await page.locator('[data-msg-more="1"]').click();
  await expect(page.locator('#ibxMsgMenu')).toContainText('Business Suite-এ গিয়ে Unsend');
  await expect(page.locator('#ibxMsgMenu a[data-mm="unsend"]')).toHaveAttribute('href', /business\.facebook\.com/);
  await page.locator('#ibxMsgMenu [data-mm="fix"]').click();
  await expect(page.locator('#ibxText')).toHaveValue(/আগের মেসেজে ভুল ছিল.*দাম ৳999/);
  await expect(page.locator('#ibxMsgMenu')).toHaveCount(0);
});

test('phone: an open chat fills the screen, the reply box is reachable, and back returns to the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(page.locator('#maMobileNav')).toBeVisible();
  await page.locator('.ibx-item[data-psid="a"]').click();
  await expect(page.locator('#maMobileNav')).toBeHidden();
  const box = await page.locator('#ibxCompose').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(845);
  await page.locator('.ibx-back').click();
  await expect(page.locator('#maMobileNav')).toBeVisible();
  await expect(page.locator('.ibx-item[data-psid="a"]')).toBeVisible();
});
