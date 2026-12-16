import { test, expect } from '@playwright/test';

// Fake class code only; no classroom writes or realtime connections.
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', route => route.fulfill({
    json: route.request().url().endsWith('/join_class')
      ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
  }));
});

test('moving the view is kept without counting as an edit', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.setItem('erd:d:view-1', JSON.stringify({ id: 'view-1', name: 'VIEW', tables: [{ id: 't1', logical: 'A', physical: 'A', color: 'default', x: 100, y: 100, columns: [] }], relations: [], memos: [], domains: [] }));
    localStorage.setItem('erd:list', JSON.stringify([{ id: 'view-1', name: 'VIEW', tables: 1, updated: 1000 }]));
  });
  await page.goto('/?id=view-1');
  await page.fill('#jCode', 'TEST');
  await page.fill('#jNick', '학생');
  await page.click('#joinForm button');
  await expect(page.locator('#leftbar')).toBeVisible();
  const status = page.locator('#savedState');
  const before = await status.textContent();

  // a trackpad-style scroll pans the canvas
  const box = await page.locator('#canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(30.5, 70.5);
  await expect(status).toHaveText(before);
  await page.waitForTimeout(700);
  const saved = await page.evaluate(() => ({
    view: JSON.parse(localStorage.getItem('erd:d:view-1')).viewport,
    updated: JSON.parse(localStorage.getItem('erd:list'))[0].updated,
  }));
  expect(saved.updated).toBe(1000);
  expect(saved.view).toBeTruthy();

  // the view is where it was left after a reload
  await page.reload();
  if (await page.locator('#jCode').isVisible()) {
    await page.fill('#jCode', 'TEST'); await page.fill('#jNick', '학생'); await page.click('#joinForm button');
  }
  await expect(page.locator('#leftbar')).toBeVisible();
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('erd:d:view-1')).viewport);
  expect(after.x).toBeCloseTo(saved.view.x);
  expect(after.y).toBeCloseTo(saved.view.y);
});
