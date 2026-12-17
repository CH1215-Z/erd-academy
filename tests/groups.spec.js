import { test, expect } from '@playwright/test';

// Table groups: group boxes around tables, folding, "only this group", lock and arranging.
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', route => route.fulfill({
    json: route.request().url().endsWith('/login')
      ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
  }));
});

const col = (id, name, pk) => ({ id, logical: name, physical: name, type: 'NUMBER', pk: !!pk, nn: !!pk });
const tbl = (id, x, y, cols) => ({ id, logical: id, physical: id, color: 'default', x, y, columns: cols });
const rel = (id, from, pc, to, cc) => ({ id, from, to, card: 'z-n', identifying: false, cols: [{ parent: pc, child: cc }] });

async function open(page) {
  await page.addInitScript(([d]) => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.setItem('erd:d:grp-1', JSON.stringify(d));
    localStorage.setItem('erd:list', JSON.stringify([{ id: 'grp-1', name: 'GRP', tables: 4, updated: 1000 }]));
  }, [{
    id: 'grp-1', name: 'GRP', memos: [], domains: [],
    tables: [
      tbl('AA', 100, 100, [col('a1', 'A_ID', 1)]),
      tbl('BB', 400, 100, [col('b1', 'B_ID', 1), col('b2', 'A_ID')]),
      tbl('CC', 100, 500, [col('c1', 'C_ID', 1), col('c2', 'A_ID')]),
      tbl('DD', 400, 500, [col('d1', 'D_ID', 1), col('d2', 'B_ID')]),
    ],
    relations: [rel('r1', 'AA', 'a1', 'BB', 'b2'), rel('r2', 'AA', 'a1', 'CC', 'c2'), rel('r3', 'BB', 'b1', 'DD', 'd2')],
  }]);
  await page.goto('/?id=grp-1');
  await page.fill('#jName', '학생');
  await page.fill('#jPin', '1234');
  await page.click('#joinForm button');
  await expect(page.locator('#leftbar')).toBeVisible();
}
const T = (page, id) => page.locator(`.erd-table[data-id="${id}"]`);
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('erd:d:grp-1')));

test('tables grouped, renamed, folded, filtered, locked and arranged', async ({ page }) => {
  await open(page);
  // select two tables and group them (Ctrl+G)
  await T(page, 'AA').locator('.t-head').click();
  await T(page, 'BB').locator('.t-head').click({ modifiers: ['Shift'] });
  await page.click('[data-tt=group]');
  await expect(page.locator('.erd-shape.k-group')).toHaveCount(1);
  await expect(page.locator('.grp-box')).toContainText('테이블 2개');
  await page.fill('#panel [data-k="s.text"]', '회원');
  await page.keyboard.press('Enter');
  await expect(page.locator('.erd-shape.k-group .fr-tab')).toContainText('회원');
  await T(page, 'CC').locator('.t-head').click();
  await T(page, 'DD').locator('.t-head').click({ modifiers: ['Shift'] });
  await page.keyboard.press('Control+g');
  await expect(page.locator('.erd-shape.k-group')).toHaveCount(2);
  // relations to the other group are listed
  await expect(page.locator('.grp-links')).toContainText('회원 2');
  await expect.poll(async () => ((await stored(page)).shapes || []).filter((s) => s.kind === 'group').map((s) => s.text).sort()).toEqual(['그룹 2', '회원']);
  let d;

  // folding hides the tables; relations end at the box, the ones inside it disappear
  await expect(page.locator('.rel[data-rel]')).toHaveCount(3);
  const first = page.locator('.erd-shape.k-group').filter({ hasText: '회원' });
  await first.locator('[data-fold]').click();
  await expect(T(page, 'AA')).toHaveCount(0);
  await expect(first).toContainText('테이블 2개');
  await expect(page.locator('.rel[data-rel]')).toHaveCount(2);
  await page.locator('.erd-shape.k-group').filter({ hasText: '그룹 2' }).locator('[data-fold]').click();
  await expect(page.locator('.erd-table')).toHaveCount(0);
  await expect(page.locator('.rel[data-rel]')).toHaveCount(1); // one line between the two boxes
  // folding is personal: the diagram is unchanged, and it stays folded after a reload
  d = await stored(page);
  expect(d.tables.map((t) => t.x)).toEqual([100, 400, 100, 400]);
  await page.reload();
  await expect(page.locator('#leftbar')).toBeVisible();
  await expect(page.locator('.erd-table')).toHaveCount(0);

  // dragging a folded box carries its tables
  // the canvas is drawn again while it loads: wait until the box has a place
  let box = null;
  await expect.poll(async () => (box = await first.locator('.fr-tab').boundingBox())).not.toBeNull();
  await page.mouse.move(box.x + box.width - 4, box.y + 6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 96, box.y + 6, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await stored(page)).tables.find((t) => t.id === 'AA').x).toBe(200);
  expect((await stored(page)).tables.find((t) => t.id === 'CC').x).toBe(100);

  // unfold all from the view menu, then show only one group
  await page.click('[data-cmd=viewmenu]');
  await page.click('[data-vfold="0"]');
  await expect(page.locator('.erd-table')).toHaveCount(4);
  const gid = (await stored(page)).shapes.find((s) => s.text === '그룹 2').id;
  await page.selectOption('[data-vgroup]', gid);
  await expect(page.locator('.erd-table')).toHaveCount(2);
  await expect(T(page, 'CC')).toBeVisible();
  await expect(page.locator('.ed-gview')).toContainText('그룹 2만 보는 중');
  await page.click('[data-gall]');
  await expect(page.locator('.erd-table')).toHaveCount(4);

  // a locked group: neither the box nor its tables move by dragging
  await page.locator('.erd-shape.k-group').filter({ hasText: '그룹 2' }).locator('.fr-tab span[data-sf]').click();
  await page.evaluate(() => document.body.classList.add('panel-open'));
  await page.check('#panel [data-k="s.locked"]');
  await expect(page.locator('.erd-shape.k-group .grp-lock')).toHaveCount(1);
  const head = await T(page, 'CC').boundingBox();
  await page.mouse.move(head.x + 20, head.y + 10);
  await page.mouse.down();
  await page.mouse.move(head.x + 120, head.y + 60, { steps: 6 });
  await page.mouse.up();
  expect((await stored(page)).tables.find((t) => t.id === 'CC').x).toBe(100);

  // group-unit arrange packs each (unlocked) group and fits its box
  await page.click('[data-cmd=arrange]');
  await page.click('[data-lay=boxes]');
  await expect(page.locator('.toast')).toContainText('그룹 1개를 정리했어요');
  await page.waitForTimeout(800);
  d = await stored(page);
  const g1 = d.shapes.find((s) => s.text === '회원');
  for (const id of ['AA', 'BB']) {
    const t = d.tables.find((x) => x.id === id);
    expect(t.x >= g1.x && t.y >= g1.y && t.x < g1.x + g1.w && t.y < g1.y + g1.h).toBe(true);
  }
  expect(d.tables.find((t) => t.id === 'CC').x).toBe(100); // locked group untouched
});
