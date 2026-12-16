import { test, expect } from '@playwright/test';

// Fake class code only; no classroom writes or realtime connections.
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', route => route.fulfill({
    json: route.request().url().endsWith('/join_class')
      ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
  }));
  await page.addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    const col = (id, name, comment, pk = false) => ({ id, logical: name, physical: name, type: 'VARCHAR2(20)', pk, nn: pk, comment });
    const t = (id, name, x, cols) => ({ id, logical: name, physical: name, color: 'default', x, y: 60, columns: cols });
    localStorage.setItem('erd:d:cl-1', JSON.stringify({ id: 'cl-1', name: 'CL', relations: [], memos: [], domains: [], tables: [
      t('tm', 'MEMBER', 60, [col('c1', 'MEMBER_ID', '회원 ID', true), col('c2', 'NAME', '이름\n실명'), col('c3', 'PHONE', '')]),
      t('to', 'ORDERS', 600, [col('c4', 'ORDER_ID', '주문 번호', true), col('c5', 'MEMO', '')]),
    ] }));
    localStorage.setItem('erd:list', JSON.stringify([{ id: 'cl-1', name: 'CL', tables: 2, updated: 1000 }]));
  });
});

async function enter(page) {
  await page.goto('/?id=cl-1');
  await page.fill('#jCode', 'TEST');
  await page.fill('#jNick', '학생');
  await page.click('#joinForm button');
  await expect(page.locator('#leftbar')).toBeVisible();
}
const logicals = (page) => page.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem('erd:d:cl-1')).tables.flatMap((t) => t.columns.map((c) => [c.physical, c.logical]))));

test('the table toolbar turns that table\'s comments into logical names, and undo brings them back', async ({ page }) => {
  await enter(page);
  await page.locator('.erd-table[data-id="tm"] .t-head').click();
  await page.click('[data-tt=cmt2log]');
  await expect(page.locator('#toast, .toast').last()).toContainText('2개');
  await page.waitForTimeout(600);
  expect(await logicals(page)).toEqual({ MEMBER_ID: '회원 ID', NAME: '이름', PHONE: 'PHONE', ORDER_ID: 'ORDER_ID', MEMO: 'MEMO' });
  await expect(page.locator('.erd-table[data-id="tm"]')).toContainText('회원 ID');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(600);
  expect((await logicals(page)).MEMBER_ID).toBe('MEMBER_ID');
});

test('settings turns every table\'s comments into logical names', async ({ page }) => {
  await enter(page);
  await page.click('[data-cmd=settings]');
  await page.click('#stCmt2Log');
  await page.waitForTimeout(600);
  expect(await logicals(page)).toEqual({ MEMBER_ID: '회원 ID', NAME: '이름', PHONE: 'PHONE', ORDER_ID: '주문 번호', MEMO: 'MEMO' });
});
