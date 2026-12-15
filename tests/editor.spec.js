import { test, expect } from '@playwright/test';

// No credentials, classroom writes or realtime connections in these tests.
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', route => route.fulfill({
    json: route.request().url().endsWith('/join_class')
      ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
  }));
  await page.goto('/?id=test');
});

test('mobile preview, lesson navigation and teacher login', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const topic of ['수강 신청', '도서 대출', '병원 예약']) {
    await expect(page.locator('.lesson')).toContainText(topic);
    await page.locator('.entity').last().click();
    await expect(page.getByRole('dialog')).toContainText('외래 키');
    await page.keyboard.press('Escape');
    await page.getByLabel('다음 예제').click();
  }
  await page.getByText('선생님 관리').click();
  await expect(page.locator('#admForm')).toBeVisible();
});

async function enter(page) {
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

test('toolbar, views, selection and container movement', async ({ page }) => {
  await enter(page);
  for (const name of ['shapes', 'seq', 'flow', 'uml']) await page.click(`[data-sub="${name}"]`);
  await expect(page.locator('.tool-column')).toHaveCount(4);
  for (const name of ['shapes', 'seq', 'flow', 'uml']) await page.click(`[data-sub="${name}"]`);
  for (const [key, mode] of Object.entries({ s: 'select', g: 'range', h: 'hand', n: 'table', m: 'memo' })) {
    await page.keyboard.press(key);
    await expect(page.locator('#canvas')).toHaveAttribute('data-mode', mode);
  }
  const entity = await table(page, 180, 220, '회원', 'members');
  for (const [key, view] of Object.entries({ e: 'physical', w: 'logical', q: 'both' })) {
    await page.keyboard.press(key);
    await expect(page.locator('[data-view].on')).toHaveAttribute('data-view', view);
  }
  const drag = async (x, y, endX, endY) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 8 });
    await page.mouse.up();
  };
  await page.click('[data-tool=container]');
  await drag(100, 120, 680, 480);
  const before = await entity.boundingBox();
  await drag(160, 121, 200, 161);
  expect((await entity.boundingBox()).x).toBe(before.x + 40);
  await page.keyboard.press('Control+z');
  expect((await entity.boundingBox()).x).toBe(before.x);
});

test('seven relation tools, inherited keys, undo and cycle prevention', async ({ page }) => {
  await enter(page);
  const parent = await table(page, 180, 220, '회원', 'members');
  const child = await table(page, 730, 325, '주문', 'orders');
  const connect = async (key, from, to) => {
    await page.keyboard.press(key);
    await from.locator('.t-head').click();
    await to.locator('.t-head').click();
  };
  for (let i = 1; i <= 7; i++) {
    await connect(String(i), parent, child);
    await page.click('.rel-pop [data-ident="0"]');
    await expect(child).toContainText('members_id');
    await expect(child.locator('.pk')).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(child.locator('tr')).toHaveCount(1);
  }
  await connect('1', parent, child);
  await page.click('.rel-pop [data-ident="1"]');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  await expect(child.locator('.pk')).toHaveCount(2);
  await connect('2', child, parent);
  await expect(page.locator('.rel-pop [data-ident="1"]')).toBeDisabled();
  await page.keyboard.press('Escape');
  await parent.locator('tr [data-f=logical]').first().click();
  await page.click('[data-rt=key]');
  await expect(parent.locator('.pk')).toHaveCount(1);
  await page.click('[data-tt=addcol]');
  await page.fill('.inline-edit', '이메일');
  await page.keyboard.press('Shift+Enter');
  await page.click('[data-rt=key]');
  await expect(child.locator('.pk')).toHaveCount(3);
  await page.click('[data-rt=key]');
  await expect(child.locator('.pk')).toHaveCount(2);
  await page.keyboard.press('Insert');
  await page.fill('.inline-edit', '이름');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(parent.locator('tr').nth(1)).toContainText('이름');
});
