import { test, expect } from '@playwright/test';

test('text to paper renders sample without console errors', async ({ page }) => {
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  await page.addInitScript(() => {
    try {
      localStorage.setItem('NuVerter-prefs', JSON.stringify({ seenWelcome: true }));
      localStorage.setItem('NuVerter-launched', '1');
    } catch {}
  });
  await page.goto('/index.html#utilities');
  const search = page.locator('input[type="search"]').first();
  await search.click();
  await search.fill('text to paper');
  await page.click('button:has-text("Text to paper")');
  await page.waitForTimeout(200);

  await page.click('button:has-text("Load sample")');
  await page.waitForTimeout(100);
  await page.click('button:has-text("Render paper")');
  await page.waitForTimeout(2000);

  const exportCount = await page.locator('#util-tp-out .tp-export-bar').count();
  expect(exportCount).toBeGreaterThan(0);
  expect(errors, errors.join('\n')).toEqual([]);
});
