import { test, expect } from '@playwright/test';

const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36';

async function openTextPaper(page) {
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
  await page.click('button:has-text("Load sample")');
  await page.click('button:has-text("Render paper")');
  await expect(page.locator('#util-tp-out .tp-export-bar')).toHaveCount(1);
  // The mocked Tauri bridge makes the app check GitHub for updates; the modal
  // would otherwise cover the export controls.
  await page.evaluate(() => document.getElementById('nv-update-modal')?.remove());
}

const nativeSaves = (page) => page.evaluate(() => window.__nvNativeSaves.filter(
  (s) => s.cmd === 'dialog.save' || s.cmd === 'save_to_uri'
));

test('text to paper downloads PDF and PNG through the browser on desktop', async ({ page }) => {
  await openTextPaper(page);

  const pdfDownload = page.waitForEvent('download');
  await page.click('button:has-text("Download PDF")');
  expect((await pdfDownload).suggestedFilename()).toBe('text-to-paper.pdf');

  const pngDownload = page.waitForEvent('download');
  await page.click('#util-tp-out a:has-text("Download page 1")');
  expect((await pngDownload).suggestedFilename()).toBe('text-to-paper-1.png');
});

test.describe('Android WebView', () => {
  test.use({ userAgent: ANDROID_UA });

  test.beforeEach(async ({ page }) => {
    // A mocked Tauri bridge makes the app check GitHub for updates; keep it
    // from showing the update modal over the export controls.
    await page.route(/https:\/\/(api\.)?github\.com\/.*/, (route) => route.abort());
    await page.addInitScript(() => {
      window.__nvNativeSaves = [];
      window.__TAURI__ = {
        core: {
          invoke: (cmd, args, options) => {
            window.__nvNativeSaves.push({ cmd, args: Array.from(args || []), uri: options?.headers?.['x-target-uri'] });
            return Promise.resolve();
          }
        },
        dialog: {
          save: (opts) => {
            window.__nvNativeSaves.push({ cmd: 'dialog.save', name: opts?.defaultPath });
            return Promise.resolve('content://com.android.providers.downloads.documents/document/42');
          }
        }
      };
    });
  });

  test('text to paper saves the PDF and PNG through the native save dialog', async ({ page }) => {
    await openTextPaper(page);

    let browserDownload = false;
    page.on('download', () => { browserDownload = true; });

    await page.click('button:has-text("Download PDF")');
    await expect.poll(async () => (await nativeSaves(page)).length).toBe(2);
    const saves = await nativeSaves(page);
    expect(saves[0]).toMatchObject({ cmd: 'dialog.save', name: 'text-to-paper.pdf' });
    expect(saves[1].cmd).toBe('save_to_uri');
    expect(saves[1].uri).toBe('content%3A%2F%2Fcom.android.providers.downloads.documents%2Fdocument%2F42');
    expect(String.fromCharCode(...saves[1].args.slice(0, 5))).toBe('%PDF-');

    await page.evaluate(() => {
      window.__nvNativeSaves.length = 0;
      document.getElementById('nv-update-modal')?.remove();
    });
    await page.click('#util-tp-out a:has-text("Download page 1")');
    await expect.poll(async () => (await nativeSaves(page)).length).toBe(2);
    const pngSaves = await nativeSaves(page);
    expect(pngSaves[0]).toMatchObject({ cmd: 'dialog.save', name: 'text-to-paper-1.png' });
    expect(String.fromCharCode(...pngSaves[1].args.slice(1, 4))).toBe('PNG');
    expect(browserDownload).toBe(false);
  });

  test('other tools blob download links are routed through native save', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('NuVerter-prefs', JSON.stringify({ seenWelcome: true }));
        localStorage.setItem('NuVerter-launched', '1');
      } catch {}
    });
    await page.goto('/index.html');
    await page.evaluate(() => {
      const a = document.createElement('a');
      a.id = 'nv-generic-download';
      a.href = URL.createObjectURL(new Blob(['hello from another tool'], { type: 'text/plain' }));
      a.download = 'generic.txt';
      a.textContent = 'generic download';
      a.style.cssText = 'display:inline-block';
      document.body.appendChild(a);
    });
    await page.evaluate(() => document.getElementById('nv-generic-download').click());
    await expect.poll(async () => (await nativeSaves(page)).length).toBe(2);
    const saves = await nativeSaves(page);
    expect(saves[0]).toMatchObject({ cmd: 'dialog.save', name: 'generic.txt' });
    expect(String.fromCharCode(...saves[1].args)).toBe('hello from another tool');
  });
});
