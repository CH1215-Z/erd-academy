import { test, expect } from '@playwright/test';

// Shortcut guide, typed zoom, table lock, owner, align and spacing.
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

test('shortcut guide and typed zoom', async ({ page }) => {
  await open(page);
  await page.locator('#canvas').click({ position: { x: 700, y: 400 } });
  await page.keyboard.press('?');
  await expect(page.locator('.modal')).toContainText('단축키 안내');
  await expect(page.locator('.keys-grid')).toContainText('그룹으로 묶기');
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  await page.click('[data-cmd=keys]');
  await expect(page.locator('.keys-grid')).toBeVisible();
  await page.keyboard.press('Escape');
  const zp = page.locator('#zoomPct');
  await zp.fill('150');
  await zp.press('Enter');
  await expect(zp).toHaveValue('150%');
  await expect(page.locator('#world')).toHaveAttribute('style', /scale\(1\.5\)/);
  await zp.fill('2x');
  await zp.press('Enter');
  await expect(zp).toHaveValue('200%');
  await zp.fill('9999');
  await zp.press('Enter');
  await expect(zp).toHaveValue('300%');
});

test('a locked table stays, an owner is shown, and tables line up with even gaps', async ({ page }) => {
  await open(page);
  await T(page, 'AA').locator('.t-head').click();
  await page.evaluate(() => document.body.classList.add('panel-open'));
  // owner: typed, or "나"
  await page.fill('#panel [data-k="t.owner"]', '김담당');
  await page.keyboard.press('Enter');
  await expect(T(page, 'AA').locator('.t-owner')).toHaveText('김담당');
  await page.click('#panel [data-act=ownerme]');
  await expect(T(page, 'AA').locator('.t-owner')).toHaveText('학생');
  // lock: dragging, arrow keys and auto layout leave it where it is
  await page.check('#panel [data-k="t.locked"]');
  await expect(T(page, 'AA').locator('.t-lock')).toHaveCount(1);
  const box = await T(page, 'AA').locator('.t-head').boundingBox();
  await page.mouse.move(box.x + 10, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 90, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.toast')).toContainText('위치가 잠겨');
  await page.click('[data-cmd=arrange]');
  await page.click('[data-lay=grid]');
  await page.waitForTimeout(700);
  let d = await stored(page);
  expect(d.tables.find((t) => t.id === 'AA')).toMatchObject({ x: 100, y: 100, owner: '학생', locked: true });
  // unlocked, the arrow keys nudge 10px (Shift: 1px)
  await T(page, 'AA').locator('.t-head').click();
  await page.uncheck('#panel [data-k="t.locked"]');
  await T(page, 'AA').locator('.t-head').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(async () => { const t = (await stored(page)).tables.find((x) => x.id === 'AA'); return [t.x, t.y]; }).toEqual([110, 101]);

  // three tables: top edges lined up from the bar above them, then 50px apart
  await T(page, 'BB').locator('.t-head').click();
  await T(page, 'CC').locator('.t-head').click({ modifiers: ['Shift'] });
  await T(page, 'DD').locator('.t-head').click({ modifiers: ['Shift'] });
  await page.click('[data-tt="align:top"]');
  await expect.poll(async () => new Set((await stored(page)).tables.filter((t) => t.id !== 'AA').map((t) => t.y)).size).toBe(1);
  await page.fill('#gapPx', '50');
  await page.click('#panel [data-act=align][data-a=hdist]');
  await page.waitForTimeout(700);
  d = await stored(page);
  const xs = await page.evaluate(() => [...document.querySelectorAll('.erd-table')].filter((e) => e.dataset.id !== 'AA').map((e) => ({ id: e.dataset.id, x: parseFloat(e.style.left), w: e.offsetWidth })).sort((a, b) => a.x - b.x));
  expect(xs[1].x - (xs[0].x + xs[0].w)).toBe(50);
  expect(xs[2].x - (xs[1].x + xs[1].w)).toBe(50);
});
