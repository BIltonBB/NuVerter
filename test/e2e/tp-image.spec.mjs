import { test, expect } from '@playwright/test';

test('text to paper renders data url image', async ({ page }) => {
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.addInitScript(() => {
    try { localStorage.setItem('NuVerter-prefs', JSON.stringify({ seenWelcome: true })); localStorage.setItem('NuVerter-launched', '1'); } catch {}
  });
  await page.goto('/index.html#utilities');
  const search = page.locator('input[placeholder="Search tools…"]').first();
  await search.click();
  await search.fill('text to paper');
  await page.click('button:has-text("Text to paper")');
  await page.waitForTimeout(200);

  const img = '![dot](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+X0sAAAAASUVORK5CYII=)';
  await page.locator('textarea[data-util="tp-text"]').fill(img + '\n\nHello');
  await page.click('button:has-text("Render paper")');
  await page.waitForTimeout(2000);

  const exportCount = await page.locator('#util-tp-out .tp-export-bar').count();
  expect(exportCount).toBeGreaterThan(0);
  expect(errors, errors.join('\n')).toEqual([]);
});