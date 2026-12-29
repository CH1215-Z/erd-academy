import { test, expect } from '@playwright/test';
import { hexOf, paint } from '../src/colors.js';
import { themeOf } from '../src/render.js';

test('only real colour codes are taken', () => {
  expect(['ff6b35', ' #FF6B35 ', '#f63'].map(hexOf)).toEqual(['#FF6B35', '#FF6B35', '#FF6633']);
  for (const x of ['', null, '#12', '#12345', '#ff6b35"', 'red', '#000;background:url(x)']) expect(hexOf(x)).toBe(null);
  expect(paint({ blue: '#00f', none: 'x' }, '#000"><img>', 'blue')).toBe('#00f');
  expect(paint({ blue: '#00f' }, 'constructor', 'blue')).toBe('#00f');
  expect(themeOf('constructor').mini).toBe(themeOf('default').mini);
});

const doc = {
  id: 'colors', name: 'COLORS', relations: [], domains: [], msgs: [], settings: {}, viewport: { x: 0, y: 0, zoom: 1 },
  tables: [{ id: 't1', logical: 'A', physical: 'A', color: 'default', x: 100, y: 80, columns: [{ id: 'c1', logical: 'ID', physical: 'ID', type: 'INT', pk: true, nn: true }] }],
  memos: [{ id: 'm1', text: '메모', color: 'yellow', x: 100, y: 260, w: 200, h: 100 }],
  shapes: [{ id: 's1', kind: 'process', x: 100, y: 450, w: 140, h: 60, text: '도형', fill: 'white', stroke: 'default' }, { id: 's2', kind: 'process', x: 500, y: 450, w: 140, h: 60, text: '끝', fill: 'white', stroke: 'default' }],
  links: [{ id: 'l1', from: 's1', to: 's2', start: 'none', end: 'arrow', route: 'straight', label: '', color: 'default' }],
};
async function open(page) {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', (route) => route.fulfill({
    json: route.request().url().endsWith('/login') ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
  }));
  await page.addInitScript((d) => { if (!localStorage.getItem('erd:d:colors')) localStorage.setItem('erd:d:colors', JSON.stringify(d)); }, doc);
  await page.goto('/?id=colors');
  await page.fill('#jName', '학생');
  await page.fill('#jPin', '1234');
  await page.click('#joinForm button');
  await expect(page.locator('.erd-table')).toHaveCount(1);
}
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('erd:d:colors')));
const pop = (page) => page.locator('.tt-pop');

test('a table takes any colour code; the picker stays beside it', async ({ page }) => {
  await open(page);
  const t = page.locator('.erd-table');
  await t.locator('.t-phy').click();
  await page.click('[data-tt=color]');
  const a = await t.boundingBox(), b = await pop(page).boundingBox();
  expect(b.x).toBeGreaterThan(a.x + a.width);
  await expect(pop(page).locator('.cp-grid').nth(1).locator('button')).toHaveCount(36);
  await page.fill('.cp-hex', 'zzz');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cp-err')).toContainText('#FF6B35');
  await expect(t).toHaveCSS('background-color', 'rgb(25, 25, 25)');
  await page.fill('.cp-hex', 'ff6b35');
  await page.keyboard.press('Enter');
  await expect(t).toHaveCSS('background-color', 'rgb(172, 72, 36)');
  await expect(pop(page).locator('.cp-recent button')).toHaveCount(1);
  await expect(pop(page).locator('.cp-recent button')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.tt-pop [type=color]').evaluate((el) => { el.value = '#123456'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect.poll(async () => (await saved(page)).tables[0].color).toBe('#123456');
  await page.keyboard.press('Escape');
  await expect(pop(page)).toHaveCount(0);
  await expect(t).toHaveClass(/sel/);
  await page.keyboard.press('Control+z');
  await expect(t).toHaveCSS('background-color', 'rgb(172, 72, 36)');
  await expect.poll(async () => (await saved(page)).tables[0].color).toBe('#FF6B35');
  await page.reload();
  await expect(t).toHaveCSS('background-color', 'rgb(172, 72, 36)');
});

test('memos, shapes and lines use the same picker', async ({ page }) => {
  await open(page);
  const memo = page.locator('.erd-memo');
  await memo.click();
  await page.click('[data-tt=color]');
  await page.fill('.cp-hex', '#102030');
  await page.click('.cp-code [type=submit]');
  await expect(memo).toHaveCSS('background-color', 'rgb(16, 32, 48)');
  await expect(memo).toHaveCSS('color', 'rgb(245, 245, 245)');
  await page.keyboard.press('Escape');

  await page.locator('[data-shape=s1]').click();
  await page.click('[data-tt=color]');
  await page.fill('.cp-hex', '#ABCDEF');
  await page.keyboard.press('Enter');
  await page.click('[data-part=stroke]');
  await pop(page).locator('[data-color=red]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-shape=s1] svg [fill="#ABCDEF"][stroke="#d0453b"]')).toHaveCount(1);

  await page.mouse.click(370, 480);
  await expect(page.locator('.lnk.sel')).toHaveCount(1);
  await page.click('[data-tt=color]');
  await page.fill('.cp-hex', '#00AA55');
  await page.keyboard.press('Enter');
  await expect(page.locator('.lnk .ln')).toHaveCSS('stroke', 'rgb(0, 170, 85)');
  await page.keyboard.press('Escape');
  await expect.poll(async () => { const d = await saved(page); return [d.memos[0].color, d.shapes[0].fill, d.shapes[0].stroke, d.shapes[1].fill, d.links[0].color]; }).toEqual(['#102030', '#ABCDEF', 'red', 'white', '#00AA55']);
});

test('swatches come round or square, and the choice is kept', async ({ page }) => {
  await open(page);
  await page.locator('.t-phy').click();
  await page.click('[data-tt=color]');
  const cell = pop(page).locator('.sw').first();
  await expect(cell).toHaveCSS('border-radius', '50%');
  await page.click('[data-look=square]');
  await expect(cell).toHaveCSS('border-radius', '4px');
  await page.reload();
  await page.locator('.t-phy').click();
  await page.click('[data-tt=color]');
  await expect(cell).toHaveCSS('border-radius', '4px');
  await page.click('[data-look=round]');
  await expect(cell).toHaveCSS('border-radius', '50%');
  expect((await saved(page)).tables[0].color).toBe('default');
});
