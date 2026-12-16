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
    const t = (id, name, x, y) => ({ id, logical: name, physical: name, color: 'default', x, y, columns: [{ id: id + 'c', logical: 'ID', physical: 'ID', type: 'NUMBER', pk: true, nn: true, comment: '' }] });
    localStorage.setItem('erd:d:dk-1', JSON.stringify({ id: 'dk-1', name: 'DK', relations: [], domains: [], settings: { snap: false, grid: false, dialect: 'mysql' },
      memos: [{ id: 'm1', x: 103, y: 400, w: 160, h: 90, text: '메모' }],
      tables: [t('ta', 'AAA', 103, 107), t('tb', 'BBB', 500, 107)] }));
    localStorage.setItem('erd:list', JSON.stringify([{ id: 'dk-1', name: 'DK', tables: 2, updated: 1000 }]));
  });
  await page.goto('/?id=dk-1');
  await page.fill('#jCode', 'TEST');
  await page.fill('#jNick', '학생');
  await page.click('#joinForm button');
  await expect(page.locator('#leftbar')).toBeVisible();
});

const pos = (page) => page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem('erd:d:dk-1'));
  return { tables: d.tables.map((t) => [t.physical, t.x, t.y]), memos: d.memos.map((m) => [m.x, m.y]) };
});
async function drag(page, sel, dx, dy, keys = []) {
  // the canvas redraws once after loading; wait until the element has settled in place
  let b = null;
  await expect.poll(async () => (b = await page.locator(sel).boundingBox())).not.toBeNull();
  const x = b.x + 30, y = b.y + 8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const k of keys) await page.keyboard.down(k);
  for (let i = 1; i <= 6; i++) await page.mouse.move(x + dx * i / 6, y + dy * i / 6);
  await page.mouse.up();
  for (const k of keys) await page.keyboard.up(k);
  await page.waitForTimeout(600);
}
const head = (id) => `.erd-table[data-id="${id}"] .t-head`;

test('Shift keeps a table moving straight across or straight down', async ({ page }) => {
  await drag(page, head('ta'), 120, 35, ['Shift']);
  expect((await pos(page)).tables[0]).toEqual(['AAA', 223, 107]);
  await drag(page, head('ta'), 20, 90, ['Shift']);
  expect((await pos(page)).tables[0]).toEqual(['AAA', 223, 197]);
});

test('Shift works for memos too', async ({ page }) => {
  await drag(page, '.erd-memo[data-memo="m1"]', 15, 80, ['Shift']);
  expect((await pos(page)).memos[0]).toEqual([103, 480]);
});

test('Alt snaps to the 10px grid while dragging', async ({ page }) => {
  await drag(page, head('ta'), 52, 31, ['Alt']);
  const [, x, y] = (await pos(page)).tables[0];
  expect(x % 10).toBe(0);
  expect(y % 10).toBe(0);
});

test('Ctrl drops a copy and leaves the original; one undo removes the copy', async ({ page }) => {
  await drag(page, head('ta'), 0, 200, ['Control']);
  const p = await pos(page);
  expect(p.tables).toHaveLength(3);
  expect(p.tables[0]).toEqual(['AAA', 103, 107]);
  expect(p.tables[2][1]).toBe(103);
  expect(p.tables[2][2]).toBe(307);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(600);
  expect((await pos(page)).tables).toHaveLength(2);
});

test('Ctrl and Shift together drop a copy straight below', async ({ page }) => {
  await drag(page, head('tb'), 25, 180, ['Control', 'Shift']);
  const p = await pos(page);
  expect(p.tables).toHaveLength(3);
  expect(p.tables[2].slice(1)).toEqual([500, 287]);
});

test('Shift-click still adds and removes tables from the selection', async ({ page }) => {
  await page.click(head('ta'));
  await page.click(head('tb'), { modifiers: ['Shift'] });
  await expect(page.locator('.erd-table.sel')).toHaveCount(2);
  await page.click(head('tb'), { modifiers: ['Shift'] });
  await expect(page.locator('.erd-table.sel')).toHaveCount(1);
});
