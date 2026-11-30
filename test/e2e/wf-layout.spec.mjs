import { test } from '@playwright/test';
test('wf layout', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('NuVerter-prefs', JSON.stringify({ seenWelcome: true })); localStorage.setItem('NuVerter-launched', '1'); } catch {} });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/index.html#workflow');
  await page.waitForTimeout(500);
  const info = await page.evaluate(() => {
    const pick = (sel) => { const el=document.querySelector(sel); return el ? { w: el.clientWidth, cls: el.className } : null; };
    return {
      layout: pick('.wf-layout'),
      left: pick('.wf-left'),
      right: pick('.wf-right'),
      stage: pick('.wf-stage'),
      main: pick('.wf-stage-main'),
      rail: pick('.wf-stage-rail'),
      canvas: pick('.wf-canvas'),
      layoutGrid: getComputedStyle(document.querySelector('.wf-layout')).gridTemplateColumns,
      stageGrid: getComputedStyle(document.querySelector('.wf-stage')).gridTemplateColumns
    };
  });
  console.log('WFINFO=' + JSON.stringify(info));
});