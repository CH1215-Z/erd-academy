import { test, expect } from '@playwright/test';

// Fake class code only; no classroom writes or realtime connections.
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', route => route.fulfill({
    json: route.request().url().endsWith('/join_class')
      ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
  }));
  // two diagrams already kept in this browser, plus the one we open
  await page.addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    const t = (n) => ({ id: 't' + n, logical: n, physical: n, color: 'default', x: 40, y: 40, columns: [] });
    const d = (id, name, at) => {
      localStorage.setItem(`erd:d:${id}`, JSON.stringify({ id, name, tables: [t(name)], relations: [], memos: [], domains: [] }));
      localStorage.setItem(`erd:snap:${id}`, '[]');
      localStorage.setItem(`erd:log:${id}`, '[]');
      return { id, name, tables: 1, updated: at };
    };
    localStorage.setItem('erd:list', JSON.stringify([d('del-old', 'OLD_ONE', Date.now() - 1000), d('del-keep', 'KEEP_ONE', Date.now() - 5000)]));
  });
});

async function enter(page, id) {
  await page.goto(`/?id=${id}`);
  if (await page.locator('#jCode').isVisible()) {
    await page.fill('#jCode', 'TEST');
    await page.fill('#jNick', '학생');
    await page.click('#joinForm button');
  }
  await expect(page.locator('#leftbar')).toBeVisible();
}

const card = (page, id) => page.locator(`.gl-card[data-src="local"][data-id="${id}"]`);
const stored = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
const listed = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('erd:list') || '[]').map((x) => x.id));

test('a browser diagram is deleted from the gallery after a second click', async ({ page }) => {
  await enter(page, 'del-cur');
  await page.click('[data-cmd=gallery]');
  const del = card(page, 'del-old').locator('[data-gl=del]');
  await del.click();
  await expect(del).toHaveText('정말 삭제');
  // any other click cancels the armed delete
  await page.click('#glQ');
  await page.locator('.gl-card').first().locator('.gl-info').click();
  await page.click('[data-gl=src][data-v=all]');
  await expect(card(page, 'del-old').locator('[data-gl=del]')).not.toHaveText('정말 삭제');
  await card(page, 'del-old').locator('[data-gl=del]').click();
  await card(page, 'del-old').locator('[data-gl=del]').click();
  await expect(card(page, 'del-old')).toHaveCount(0);
  await expect(card(page, 'del-keep')).toHaveCount(1);
  expect(await stored(page, 'erd:d:del-old')).toBeNull();
  expect(await stored(page, 'erd:snap:del-old')).toBeNull();
  expect(await stored(page, 'erd:log:del-old')).toBeNull();
  expect(await listed(page)).not.toContain('del-old');
  // the open diagram is untouched
  await expect(page).toHaveURL(/id=del-cur/);
});

test('deleting the open diagram moves on to another one and does not come back', async ({ page }) => {
  await enter(page, 'del-old');
  await page.click('[data-cmd=gallery]');
  const del = card(page, 'del-old').locator('[data-gl=del]');
  await del.click();
  await del.click();
  await expect(page).toHaveURL(/id=del-keep/);
  await expect(page.locator('.erd-table')).toContainText('KEEP_ONE');
  expect(await stored(page, 'erd:d:del-old')).toBeNull();
  expect(await listed(page)).not.toContain('del-old');
});

test('settings can delete this diagram too', async ({ page }) => {
  await enter(page, 'del-keep');
  await page.click('[data-cmd=settings]');
  const del = page.locator('#stDelete');
  await del.click();
  await expect(del).toContainText('정말 삭제');
  await del.click();
  await expect(page).toHaveURL(/id=del-old/);
  expect(await stored(page, 'erd:d:del-keep')).toBeNull();
  expect(await listed(page)).not.toContain('del-keep');
});
