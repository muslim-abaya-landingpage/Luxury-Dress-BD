// Inbox: reply to one message, reactions, and new messages appearing without disturbing what is being typed.
const { test, expect } = require('@playwright/test');
const PAGE_ID = '381729145014885';

async function open(page, undo = 0) {
  const now = Date.now();
  await page.addInitScript((n) => { window.MA_INBOX_UNDO_SECONDS = n; }, undo);
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin",name:"Owner"});}};' }));
  await page.route('https://graph.facebook.com/**', (r) => r.abort());
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `
    window.__calls = []; window.__fail = '';
    var P='${PAGE_ID}', now=${now};
    var C = ['a','b'].map(function (id, i) { return { pageId:P, pageName:'Muslim Abaya', psid:id, name:id==='a'?'Sumi':'Karim', lastSeenMs:now-60000*(i+1), lastInMs:now-60000*(i+1), lastMessage:'price', lastDirection:'in', unread:0, status:'নতুন' }; });
    window.__msgs = { a: [
      { direction:'out', by:'Bot', text:'ড্রেসটির ছবি পাঠান।', timeMs:now-90000000, mid:'m_bot', time:'x' },
      { direction:'in', text:'price', timeMs:now-120000, mid:'m_price', time:'x' },
      { direction:'in', text:'size ache?', timeMs:now-60000, mid:'m_size', time:'x', replyTo:'m_bot', reactions:{} },
      { direction:'in', text:'পুরোনো', timeMs:now-60000, time:'x' } ], b: [{ direction:'in', text:'hi', timeMs:now, mid:'m_hi', time:'x' }] };
    window.__arrive = function (t) { window.__msgs.a.push({ direction:'in', text:t, timeMs:Date.now(), mid:'m_'+Math.random(), time:'x' }); C[0].lastSeenMs = Date.now(); C[0].lastMessage = t; C[0].unread = 1; };
    window.MaAdmin = { cached:function(){return null;}, logout:function(){}, getSession:function(){return {token:'t'};},
      inboxCall:function (type, f) {
        window.__calls.push([type, f]);
        if (type === 'InboxQuickGet') return Promise.resolve({ ok:true, replies:['ক্যাশ অন ডেলিভারি আছে'] });
        if (type === 'InboxThread' || type === 'InboxProfile') { var c = C.filter(function (x) { return x.psid === f.PSID; })[0]; return Promise.resolve(JSON.parse(JSON.stringify({ ok:true, contact:c, messages:window.__msgs[f.PSID] }))); }
        if (type === 'InboxReply') { if (window.__fail) return Promise.reject(new Error(window.__fail)); window.__msgs[f.PSID].push({ direction:'out', by:'Owner', text:f.Text, timeMs:Date.now(), mid:'m_o'+window.__calls.length, replyTo:f.ReplyTo||'', time:'x' }); return Promise.resolve({ ok:true, quoted:!!f.ReplyTo }); }
        if (type === 'InboxReact') return Promise.resolve({ ok:true });
        return Promise.resolve(JSON.parse(JSON.stringify({ ok:true, pages:[{ id:P, name:'Muslim Abaya', connected:true }], statuses:['নতুন'], team:[], contacts:C, stats:{ total:2, unread:0, fromAd:0, confirmed:0, byPage:{} } })));
      } };` }));
  await page.goto('/admin-inbox.html');
  await page.locator('.ibx-item[data-psid="a"]').click();
  await expect(page.locator('.ibx-line')).toHaveCount(4);
}
const last = (page, type) => page.evaluate((t) => window.__calls.filter((c) => c[0] === t).pop()?.[1], type);

test('reply to a chosen message: button, preview, sent with its id, quoted in the chat', async ({ page }) => {
  await open(page);
  await expect(page.locator('.ibx-line').nth(2).locator('.ibx-quote')).toContainText('ড্রেসটির ছবি পাঠান');
  await expect(page.locator('[data-reply="3"]')).toHaveCount(0); // no message id: Meta cannot quote it
  await expect(page.locator('[data-reply="1"]')).toBeVisible();
  await page.locator('[data-reply="1"]').click();
  await expect(page.locator('#ibxReplyBar')).toContainText('Sumi');
  await expect(page.locator('#ibxReplyBar')).toContainText('price');
  await expect(page.locator('#ibxText')).toBeFocused();
  await page.locator('#ibxText').fill('৯৯০ টাকা');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ibx-line')).toHaveCount(5);
  await expect(page.locator('.ibx-line').last().locator('.ibx-quote')).toContainText('price');
  expect((await last(page, 'InboxReply')).ReplyTo).toBe('m_price');
  await expect(page.locator('#ibxReplyBar')).toBeHidden();
  await page.locator('#ibxText').fill('ধন্যবাদ');
  await page.locator('#ibxSend').click();
  await expect(page.locator('.ibx-line')).toHaveCount(6);
  expect((await last(page, 'InboxReply')).ReplyTo).toBeUndefined();
});

test('Esc drops the reply; another chat never inherits it; a failed or undone send gives text and reply back', async ({ page }) => {
  await open(page);
  await page.locator('[data-reply="1"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#ibxReplyBar')).toBeHidden();
  await page.locator('[data-reply="2"]').click();
  await page.locator('#ibxText').fill('খসড়া');
  await page.locator('.ibx-item[data-psid="b"]').click();
  await expect(page.locator('.ibx-line')).toHaveCount(1);
  await expect(page.locator('#ibxReplyBar')).toBeHidden();
  await expect(page.locator('#ibxText')).toHaveValue('');
  await page.locator('.ibx-item[data-psid="a"]').click();
  await expect(page.locator('.ibx-line')).toHaveCount(4);
  await expect(page.locator('#ibxText')).toHaveValue('খসড়া');
  await page.locator('[data-reply="1"]').click();
  await page.evaluate(() => { window.__fail = 'যায়নি'; });
  await page.locator('#ibxSend').click();
  await expect(page.locator('#ibxNote')).toContainText('যায়নি');
  await expect(page.locator('#ibxText')).toHaveValue('খসড়া');
  await expect(page.locator('#ibxReplyBar')).toContainText('price');
  await expect(page.locator('.ibx-line')).toHaveCount(4);
});

test('undo gives the chosen message back too', async ({ page }) => {
  await open(page, 5);
  await page.locator('[data-reply="1"]').click();
  await page.locator('#ibxText').fill('ভুল');
  await page.locator('#ibxSend').click();
  await page.locator('#ibxUndoCancel').click();
  await expect(page.locator('#ibxReplyBar')).toContainText('price');
  await expect(page.locator('#ibxText')).toHaveValue('ভুল');
  expect(await last(page, 'InboxReply')).toBeUndefined();
});

test('reaction: picked, sent, shown; quick reply adds to typed text', async ({ page }) => {
  await open(page);
  await page.locator('[data-react="1"]').click();
  await page.locator('#ibxReactMenu [data-emo="❤️"]').click();
  await expect(page.locator('.ibx-reacts')).toContainText('❤️');
  const sent = await last(page, 'InboxReact');
  expect([sent.MID, sent.Emoji]).toEqual(['m_price', '❤️']);
  await page.locator('#ibxText').fill('৯৯০ টাকা');
  await page.locator('#ibxQuick [data-q="0"]').click();
  await expect(page.locator('#ibxText')).toHaveValue('৯৯০ টাকা\nক্যাশ অন ডেলিভারি আছে');
});

test('a new message appears in the open chat while typing continues', async ({ page }) => {
  await page.clock.install();
  await open(page);
  await page.locator('[data-reply="1"]').click();
  await page.locator('#ibxText').fill('লিখছি');
  await page.evaluate(() => window.__arrive('আপু আছেন?'));
  await page.clock.runFor(31000);
  await expect(page.locator('.ibx-line').last()).toContainText('আপু আছেন?');
  await expect(page.locator('#ibxText')).toHaveValue('লিখছি');
  await expect(page.locator('#ibxText')).toBeFocused();
  await expect(page.locator('#ibxReplyBar')).toBeVisible();
});

test('chat keeps a useful height on a 1280×850 screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await open(page);
  expect((await page.locator('#ibxMsgs').boundingBox()).height).toBeGreaterThan(300);
  const box = await page.locator('#ibxCompose').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(850);
});

test('phone: reply, reaction and ⋮ menus work on top of the full-screen chat', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.locator('[data-react="1"]').click();
  await page.locator('#ibxReactMenu [data-emo="👍"]').click();
  await expect(page.locator('.ibx-reacts')).toContainText('👍');
  await page.locator('[data-msg-more="0"]').click();
  await page.locator('#ibxMsgMenu [data-mm="copy"]').click();
  await page.locator('[data-reply="1"]').click();
  await expect(page.locator('#ibxReplyBar')).toBeVisible();
  const box = await page.locator('#ibxCompose').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(845);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('⋮ menu is a narrow upright box beside the message, inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await open(page);
  await page.locator('[data-msg-more="0"]').click();
  const box = await page.locator('#ibxMsgMenu').boundingBox();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  expect(box.width).toBeLessThanOrEqual(260);
  expect(box.x + box.width).toBeLessThanOrEqual(1280);
  expect(box.y + box.height).toBeLessThanOrEqual(850);
});
