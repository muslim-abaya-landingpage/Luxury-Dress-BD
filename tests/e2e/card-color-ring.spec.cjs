// The ring around the selected colour of a product card must be drawn in full (it was cut off on the left).
const { test, expect } = require('@playwright/test');

for (const width of [390, 1280]) {
  for (const path of ['/index.html', '/premium-two-piece.html']) {
    test(`selected colour ring is not cut off: ${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.locator('.card-color-dot.is-active').first()).toBeAttached();
      const cut = await page.evaluate(() => {
        // Select the first colour everywhere: it touches the card's left edge.
        document.querySelectorAll('.card-color-dots').forEach((row) => {
          row.querySelectorAll('.card-color-dot').forEach((d, i) => d.classList.toggle('is-active', i === 0));
          row.scrollLeft = 0;
        });
        const ring = 3, bad = [];
        document.querySelectorAll('.card-color-dot.is-active').forEach((dot) => {
          const q = dot.getBoundingClientRect();
          if (!q.width) return;
          for (let a = dot.parentElement; a && a !== document.body; a = a.parentElement) {
            if (getComputedStyle(a).overflowX === 'visible') continue;
            const box = a.getBoundingClientRect();
            if (q.right > box.left && q.left - ring < box.left - 0.5) { bad.push(a.className); break; }
          }
        });
        return bad;
      });
      expect(cut).toEqual([]);
    });
  }
}
