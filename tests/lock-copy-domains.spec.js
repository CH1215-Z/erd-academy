import { test, expect } from '@playwright/test';

// Fake class code only; no classroom writes or realtime connections.
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', route => route.fulfill({
    json: route.request().url().endsWith('/join_class')
      ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
  }));
});

async function enter(page, id) {
  await page.goto(`/?id=${id}`);
  await page.fill('#jCode', 'TEST');
  await page.fill('#jNick', '학생');
  await page.click('#joinForm button');
  await expect(page.locator('#leftbar')).toBeVisible();
}

async function table(page, x, y, logical, physical) {
  await page.keyboard.press('n');
  await page.mouse.click(x, y);
  await page.fill('.inline-edit', logical);
  await page.keyboard.press('Tab');
  await page.fill('.inline-edit', physical);
  await page.keyboard.press('Enter');
  return page.locator('.erd-table').filter({ hasText: physical }).first();
}

test('edit lock blocks changes and unlocks again', async ({ page }) => {
  await enter(page, 'lock-test');
  const t = await table(page, 260, 220, '회원', 'members');
  const lock = page.locator('#btnEditLock');
  await lock.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('body')).toHaveClass(/edit-locked/);

  // table buttons disappear, dragging and deleting do nothing
  await t.locator('.t-head').click();
  await expect(page.locator('[data-tt=addpk]')).toHaveCount(0);
  const before = await t.boundingBox();
  await page.mouse.move(before.x + 20, before.y + 8);
  await page.mouse.down();
  await page.mouse.move(before.x + 140, before.y + 90, { steps: 8 });
  await page.mouse.up();
  expect((await t.boundingBox()).x).toBe(before.x);
  await page.keyboard.press('Delete');
  await expect(page.locator('.erd-table')).toHaveCount(1);
  await page.keyboard.press('n');
  await page.mouse.click(700, 500);
  await expect(page.locator('.erd-table')).toHaveCount(1);

  // view switches still work while locked
  await page.keyboard.press('e');
  await expect(page.locator('[data-view].on')).toHaveAttribute('data-view', 'physical');

  await lock.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await t.locator('.t-head').click();
  await expect(page.locator('[data-tt=addpk]')).toBeVisible();
});

test('copy button opens a separate copy of the diagram', async ({ page }) => {
  await enter(page, 'copy-src');
  await table(page, 260, 220, '회원', 'members');
  await page.click('.ed-top-right [data-cmd=copy]');
  await page.waitForURL((u) => !u.search.includes('copy-src'));
  await expect(page.locator('#title')).toContainText('(사본)');
  await expect(page.locator('.erd-table').filter({ hasText: 'members' })).toHaveCount(1);
  // edits in the copy leave the original alone
  await table(page, 700, 420, '주문', 'orders');
  const original = await page.evaluate(() => JSON.parse(localStorage.getItem('erd:d:copy-src')).tables.length);
  expect(original).toBe(1);
  const list = await page.evaluate(() => JSON.parse(localStorage.getItem('erd:list')).map((x) => x.name));
  expect(list.some((n) => n.includes('(사본)'))).toBe(true);
});

test('domains import from another diagram and skip same names', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const src = { id: 'dom-src', name: '도메인 원본', tables: [], relations: [], memos: [],
      domains: [{ id: 'd1', name: 'MEMO_TXT', type: 'VARCHAR(500)', def: '', comment: '이메일' }, { id: 'd2', name: 'PHONE_X', type: 'VARCHAR(20)', def: '', comment: '' }] };
    localStorage.setItem('erd:d:dom-src', JSON.stringify(src));
    localStorage.setItem('erd:list', JSON.stringify([{ id: 'dom-src', name: '도메인 원본', tables: 0, updated: 1 }]));
  });
  await enter(page, 'dom-dst');
  await page.getByRole('button', { name: '도메인' }).first().click();
  const dlg = page.locator('.modal').filter({ hasText: '도메인' });
  await dlg.locator('[data-add]').click();
  await dlg.locator('.dom-row:last-of-type input[data-f=name]').fill('MEMO_TXT');
  await dlg.locator('.dom-row:last-of-type input[data-f=name]').press('Tab');
  const count = await dlg.locator('.dom-row:not(.head)').count();
  await dlg.locator('[data-imp-open]').click();
  await expect(dlg.locator('#domSrc')).toContainText('도메인 원본');
  await dlg.locator('[data-imp]').click();
  await expect(dlg.locator('.dom-row:not(.head)')).toHaveCount(count + 1);
  await expect(dlg.locator('input[data-f=name][value=PHONE_X]')).toHaveCount(1);
  await expect(dlg.locator('input[data-f=name][value=MEMO_TXT]')).toHaveCount(1);
});
