import { test, expect } from '@playwright/test';

const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36';
const APK_URL = 'https://github.com/BIltonBB/NuVerter/releases/download/v1.1.54/NuVerter_1.1.54_android.apk';

async function mockAndroid(page, { withApk = true } = {}) {
  await page.route(/https:\/\/api\.github\.com\/repos\/BIltonBB\/NuVerter\/releases\/latest/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      tag_name: 'v1.1.54',
      html_url: 'https://github.com/BIltonBB/NuVerter/releases/tag/v1.1.54',
      assets: withApk ? [{ name: 'NuVerter_1.1.54_android.apk', browser_download_url: APK_URL }] : []
    })
  }));
  await page.addInitScript(() => {
    window.__nvCalls = [];
    window.__TAURI__ = {
      core: {
        invoke: (cmd, args) => {
          window.__nvCalls.push({ cmd, args });
          if (cmd === 'check_update') return Promise.reject(new Error('desktop only'));
          if (cmd === 'get_app_version') return Promise.resolve('1.1.53');
          if (cmd === 'install_update') return Promise.resolve('/data/user/0/com.nuverter.studio/cache/NuVerter-update.apk');
          if (cmd === 'plugin:android-installer|can_install') return Promise.resolve(true);
          if (cmd === 'plugin:android-installer|install') return Promise.resolve();
          return Promise.resolve(null);
        }
      },
      dialog: { save: () => Promise.resolve('') }
    };
    try {
      localStorage.setItem('NuVerter-prefs', JSON.stringify({ seenWelcome: true }));
      localStorage.setItem('NuVerter-launched', '1');
    } catch {}
  });
  await page.goto('/index.html');
}

const calls = (page) => page.evaluate(() => window.__nvCalls);

test.describe('Android in-app updates', () => {
  test.use({ userAgent: ANDROID_UA });

  test('installs the APK instead of opening GitHub', async ({ page }) => {
    await mockAndroid(page);
    const modal = page.locator('#nv-update-modal');
    await expect(modal).toBeVisible({ timeout: 12000 });

    await modal.locator('#upd-yes').click();
    await expect.poll(async () => (await calls(page)).some((c) => c.cmd === 'install_update')).toBe(true);
    await expect.poll(async () => (await calls(page)).some((c) => c.cmd === 'plugin:android-installer|install')).toBe(true);

    const recorded = await calls(page);
    expect(recorded.find((c) => c.cmd === 'install_update').args).toMatchObject({ url: APK_URL });
    expect(recorded.find((c) => c.cmd === 'plugin:android-installer|install').args).toMatchObject({
      path: '/data/user/0/com.nuverter.studio/cache/NuVerter-update.apk'
    });
    expect(recorded.some((c) => c.cmd === 'open_url'), 'no browser fallback').toBe(false);
  });

  test('does not prompt or open a browser while the APK is not attached yet', async ({ page }) => {
    await mockAndroid(page, { withApk: false });
    await page.waitForTimeout(5000);
    await expect(page.locator('#nv-update-modal')).toHaveCount(0);
    const recorded = await calls(page);
    expect(recorded.some((c) => c.cmd === 'open_url'), 'no browser fallback').toBe(false);
    expect(recorded.some((c) => c.cmd === 'install_update'), 'no install attempt').toBe(false);
  });
});

test('web APK button never downloads an older release while a new one is building', async ({ page }) => {
  await page.route(/api\.github\.com\/repos\/BIltonBB\/NuVerter\/releases\/latest/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ tag_name: 'v1.1.55', html_url: 'https://github.com/BIltonBB/NuVerter/releases/tag/v1.1.55', assets: [] })
  }));
  await page.route(/api\.github\.com\/repos\/BIltonBB\/NuVerter\/releases\?per_page=10/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{ tag_name: 'v1.1.53', assets: [{ name: 'NuVerter_1.1.53_android.apk', browser_download_url: APK_URL }] }])
  }));
  await page.addInitScript(() => {
    try {
      localStorage.setItem('NuVerter-prefs', JSON.stringify({ seenWelcome: true }));
      localStorage.setItem('NuVerter-launched', '1');
    } catch {}
  });
  await page.goto('/index.html');

  let downloaded = false;
  let popup = false;
  page.on('download', () => { downloaded = true; });
  page.on('popup', () => { popup = true; });
  await page.evaluate(() => window.openAndroidAppInfo());
  await expect(page.locator('text=APK not ready yet')).toBeVisible();
  expect(downloaded, 'no outdated APK download').toBe(false);
  expect(popup, 'no automatic GitHub page').toBe(false);
});
