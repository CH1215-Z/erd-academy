import { test, expect } from '@playwright/test';
import { untangle, lineStats } from '../src/untangle.js';

// ------------------------------------------------------------------ untangling, without a browser
test('swapping table places cuts crossing lines and never overlaps tables', () => {
  // a 4 x 4 grid whose relations jump across it: the lines cross each other and other tables
  const d = { tables: [], relations: [], settings: {} };
  const rects = {};
  for (let i = 0; i < 16; i++) {
    const id = `t${i}`;
    const t = { id, physical: id, x: (i % 4) * 320, y: Math.floor(i / 4) * 200, columns: [{ id: `${id}c`, physical: 'id', type: 'INT', pk: true }] };
    d.tables.push(t);
    rects[id] = { x: t.x, y: t.y, w: 200, h: 100 };
  }
  for (let i = 0; i < 16; i += 1) { const j = (i * 7 + 5) % 16; if (j !== i) d.relations.push({ id: `r${i}`, from: `t${i}`, to: `t${j}`, card: 'z-n', cols: [] }); }
  const before = lineStats(d, rects).crossings;
  const res = untangle(d, rects);
  expect(before).toBeGreaterThan(5);
  expect(res.before.crossings).toBe(before);
  expect(res.after.crossings).toBeLessThan(before);
  expect(res.after.crossings).toBeLessThanOrEqual(before / 2);
  const boxes = d.tables.map((t) => ({ ...rects[t.id], x: t.x, y: t.y }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  }
});

// ------------------------------------------------------------------ the editor
test.describe('editor view options', () => {
  test.use({ actionTimeout: 6000 });
  test.beforeEach(async ({ page }) => {
    await page.routeWebSocket('**/*.supabase.co/**', () => {});
    await page.route('**/*.supabase.co/**', (route) => route.fulfill({
      json: route.request().url().endsWith('/login') ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
    }));
    await page.goto('/?id=view-test');
    await page.fill('#jName', '학생');
    await page.fill('#jPin', '1234');
    await page.click('#joinForm button');
    await expect(page.locator('#leftbar')).toBeVisible();
    await page.click('[data-cmd=import]');
    await page.fill('#imIn', `CREATE TABLE member (member_id BIGINT PRIMARY KEY, name VARCHAR(50), email VARCHAR(80));
CREATE TABLE orders (order_id BIGINT PRIMARY KEY, member_id INT NOT NULL, memo VARCHAR(100),
  FOREIGN KEY (member_id) REFERENCES member(member_id));
CREATE TABLE item (item_id BIGINT PRIMARY KEY, order_id BIGINT, FOREIGN KEY (order_id) REFERENCES orders(order_id));
CREATE TABLE note (note_id BIGINT PRIMARY KEY);`);
    await page.click('#imGo');
    await expect(page.locator('.erd-table')).toHaveCount(4);
  });
  const table = (page, name) => page.locator('.erd-table', { has: page.locator('.t-head', { hasText: name }) });

  test('a selected table shows its parents and children, the others fade', async ({ page }) => {
    await table(page, 'orders').locator('.t-head').click();
    await expect(page.locator('#world')).toHaveClass(/focus-on/);
    await expect(table(page, 'member')).toHaveClass(/f-parent/);
    await expect(table(page, 'item')).toHaveClass(/f-child/);
    await expect(table(page, 'note')).toHaveClass(/f-dim/);
    await expect(page.locator('.focus-legend')).toContainText('부모 1');
    // turned off in the view menu
    await page.click('[data-cmd=viewmenu]');
    await page.locator('.view-pop [data-vfocus]').uncheck();
    await expect(page.locator('#world')).not.toHaveClass(/focus-on/);
  });

  test('columns: all, keys only, names only; and relation lines hidden', async ({ page }) => {
    await page.click('[data-cmd=viewmenu]');
    const pop = page.locator('.view-pop');
    await pop.locator('[data-vcol=keys]').click();
    const orders = table(page, 'orders');
    await expect(orders).toContainText('member_id');
    await expect(orders).not.toContainText('memo');
    await expect(orders.locator('.t-more')).toContainText('컬럼 1개');
    await pop.locator('[data-vcol=none]').click();
    await expect(orders).not.toContainText('order_id');
    await expect(orders).toHaveClass(/cols-none/);
    await pop.locator('[data-vrel]').uncheck();
    await expect(page.locator('#rels')).toBeHidden();
    // kept for the next visit
    await page.reload();
    await expect(page.locator('#rels')).toBeHidden();
    await expect(page.locator('.erd-table.cols-none').first()).toBeVisible();
  });

  test('foreign keys are matched to their parent key, and undo brings them back', async ({ page }) => {
    // the child's logical name drifts from its parent key
    await table(page, 'orders').locator('.t-head').click();
    await page.locator('button.lt[data-cmd=panel]').click().catch(() => {});
    const fk = page.locator('[data-k="c.logical"]').nth(1);
    await fk.fill('주문자 번호');
    await fk.press('Enter');
    await page.click('[data-cmd=settings]');
    await page.click('#stFkSync');
    const row = page.locator('.fs-tbl tbody tr').filter({ hasText: 'orders.member_id' });
    await expect(row).toContainText('주문자 번호');
    await page.click('#fsGo');
    await expect(fk).toHaveValue('member_id');
    await page.keyboard.press('Control+z');
    await expect(fk).toHaveValue('주문자 번호');
    // the relation can keep its own names
    await page.click('[data-cmd=settings]');
    await page.click('#stFkSync');
    await expect(page.locator('.fs-tbl')).toBeVisible();
  });

  test('a snapshot is compared with now: summary, ALTER SQL, one column and one table back', async ({ page }) => {
    await page.click('[data-panel=snapshots]');
    await page.fill('#snapName', '처음');
    await page.click('[data-act=snapsave]');
    await expect(page.locator('li.snap')).toHaveCount(1);
    // change a type and delete a table
    await table(page, 'member').locator('.t-head').click();
    const type = page.locator('[data-k="c.type"]').nth(1);
    await type.fill('VARCHAR(120)');
    await type.press('Enter');
    await table(page, 'note').locator('.t-head').click();
    await page.keyboard.press('Delete');
    await expect(page.locator('.erd-table')).toHaveCount(3);
    await page.click('[data-panel=snapshots]');
    await page.click('[data-act=snapcompare]');
    const dlg = page.locator('.modal');
    await expect(dlg.locator('.cmp-sum')).toContainText('삭제된 테이블1개');
    await expect(dlg.locator('.cmp-sum')).toContainText('수정된 컬럼1개');
    await expect(dlg.locator('.cmp-list')).toContainText('타입 VARCHAR(50) → VARCHAR(120)');
    await dlg.locator('[data-ctab=sql]').click();
    await dlg.locator('#cmpDialect').selectOption('postgresql');
    await expect(dlg.locator('#cmpSql')).toHaveValue(/ALTER COLUMN name TYPE VARCHAR\(120\)/);
    await expect(dlg.locator('#cmpSql')).toHaveValue(/DROP TABLE note;/);
    await dlg.locator('[data-ctab=diff]').click();
    // the column alone goes back, after the check
    await dlg.locator('.cs-changed [data-rs]').first().click();
    await expect(page.locator('.rs-list').first()).toContainText('member.name 컬럼의 타입');
    await page.click('[data-rs-go]');
    await expect(dlg.locator('.cmp-sum')).not.toContainText('수정된 컬럼');
    await expect(dlg.locator('.cmp-sum')).toContainText('삭제된 테이블1개');
    // the dropped table comes back too, and the marks go once nothing differs
    await dlg.locator('.ct-removed [data-rs]').click();
    await page.click('[data-rs-go]');
    await expect(dlg).toContainText('두 버전의 테이블·컬럼·관계·제약조건이 같아요');
    await expect(page.locator('.erd-table')).toHaveCount(4);
    await page.keyboard.press('Escape');
  });

  test('changed tables are marked on the canvas', async ({ page }) => {
    await page.click('[data-panel=snapshots]');
    await page.click('[data-act=snapsave]');
    await page.click('[data-cmd=import]');
    await page.fill('#imIn', 'CREATE TABLE coupon (coupon_id BIGINT PRIMARY KEY);');
    await page.click('#imGo');
    await page.click('[data-act=snapcompare]');
    await page.click('#cmpMark');
    await expect(table(page, 'coupon')).toHaveClass(/d-added/);
    await expect(page.locator('.diff-bar')).toContainText('비교 중');
    await page.click('.diff-bar [data-act=diffoff]');
    await expect(page.locator('.diff-bar')).toHaveCount(0);
    await expect(table(page, 'coupon')).not.toHaveClass(/d-added/);
  });
});
