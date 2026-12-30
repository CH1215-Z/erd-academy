import { test, expect } from '@playwright/test';
import { hexOf, paint, hslOf, hslHex, inkOn, tableInks } from '../src/colors.js';
import { themeOf } from '../src/render.js';

test('only real colour codes are taken', () => {
  expect(['ff6b35', ' #FF6B35 ', '#f63'].map(hexOf)).toEqual(['#FF6B35', '#FF6B35', '#FF6633']);
  expect(['#ff6b3580', '#ff6b35ff'].map(hexOf)).toEqual(['#FF6B3580', '#FF6B35']);
  expect(inkOn('#FFFFFF', 'dark', 'light') + inkOn('#FFFFFF10', 'dark', 'light')).toBe('darklight');
  for (const x of ['', null, '#12', '#12345', '#ff6b35"', 'red', '#000;background:url(x)']) expect(hexOf(x)).toBe(null);
  expect(paint({ blue: '#00f', none: 'x' }, '#000"><img>', 'blue')).toBe('#00f');
  expect(paint({ blue: '#00f' }, 'constructor', 'blue')).toBe('#00f');
  for (const x of ['#000000', '#FFFFFF', '#FF6B35', '#123456', '#00AA55', '#7B2CBF']) expect(hslHex(hslOf(x))).toBe(x);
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
  await page.fill('.cp-hex', 'zzz');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cp-err')).toContainText('#FF6B35');
  await expect(t).toHaveCSS('background-color', 'rgb(25, 25, 25)');
  await page.fill('.cp-hex', 'ff6b35');
  await page.keyboard.press('Enter');
  await expect(t).toHaveCSS('background-color', 'rgb(255, 107, 53)');
  await expect(pop(page).locator('.cp-recent button')).toHaveCount(1);
  await expect(pop(page).locator('.cp-recent button')).toHaveAttribute('aria-pressed', 'true');
  // one row, however many there are
  const cells = page.locator('.cp-recent > *');
  await expect(cells).toHaveCount(10);
  expect(await cells.evaluateAll((els) => new Set(els.map((x) => x.offsetTop)).size)).toBe(1);
  await page.fill('.cp-hex', '#123456');
  await page.click('.cp-code [type=submit]');
  await expect.poll(async () => (await saved(page)).tables[0].color).toBe('#123456');
  await page.keyboard.press('Escape');
  await expect(pop(page)).toHaveCount(0);
  await expect(t).toHaveClass(/sel/);
  await page.keyboard.press('Control+z');
  await expect(t).toHaveCSS('background-color', 'rgb(255, 107, 53)');
  await expect.poll(async () => (await saved(page)).tables[0].color).toBe('#FF6B35');
  await page.reload();
  await expect(t).toHaveCSS('background-color', 'rgb(255, 107, 53)');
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
  await pop(page).locator('.cp-grid [data-color="#E8242B"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-shape=s1] svg [fill="#ABCDEF"][stroke="#E8242B"]')).toHaveCount(1);

  await page.mouse.click(370, 480);
  await expect(page.locator('.lnk.sel')).toHaveCount(1);
  await page.click('[data-tt=color]');
  await page.fill('.cp-hex', '#00AA55');
  await page.keyboard.press('Enter');
  await expect(page.locator('.lnk .ln')).toHaveCSS('stroke', 'rgb(0, 170, 85)');
  await page.keyboard.press('Escape');
  await expect.poll(async () => { const d = await saved(page); return [d.memos[0].color, d.shapes[0].fill, d.shapes[0].stroke, d.shapes[1].fill, d.links[0].color]; }).toEqual(['#102030', '#ABCDEF', '#E8242B', 'white', '#00AA55']);
});

test('the custom field and transparency', async ({ page }) => {
  await open(page);
  const memo = page.locator('.erd-memo'), hex = page.locator('.cp-hex');
  const color = async () => (await saved(page)).memos[0].color;
  await memo.click();
  await page.click('[data-tt=color]');
  const f = await page.locator('.cp-field').boundingBox();
  await page.mouse.move(f.x + 10, f.y + 10);
  await page.mouse.down();
  await page.mouse.move(f.x + f.width / 3, f.y + f.height / 2, { steps: 4 }); // a third along, half way down: pure green
  const c = hslOf(await hex.inputValue());
  expect(Math.abs(c.h - 120)).toBeLessThan(3);
  expect(Math.abs(c.l - 0.5)).toBeLessThan(0.02);
  await expect(memo).toHaveCSS('background-color', 'rgb(255, 246, 168)'); // not until the button is let go
  await page.mouse.up();
  const green = await hex.inputValue();
  await expect.poll(color).toBe(green);
  // arrow keys move the point, not the memo
  await page.keyboard.press('ArrowDown');
  await expect.poll(color).not.toBe(green);
  expect((await saved(page)).memos[0]).toMatchObject({ x: 100, y: 260 });

  await page.fill('.cp-hex', '#336699');
  await page.keyboard.press('Enter');
  await page.fill('.cp-pct', '50');
  await page.keyboard.press('Tab');
  await expect.poll(color).toBe('#33669980');
  await expect(memo).toHaveCSS('background-color', 'rgba(51, 102, 153, 0.5)');
  await page.locator('.cp-alpha').fill('0');
  await expect.poll(color).toBe('#336699');

  // back to the usual colour
  await page.locator('.cp-grid button').first().click();
  await expect.poll(color).toBe('yellow');
  await page.click('[data-cp=close]');
  await expect(pop(page)).toHaveCount(0);
});

test('bright colours stay bright, with text that can be read', async ({ page }) => {
  await open(page);
  const t = page.locator('.erd-table');
  await t.locator('.t-phy').click();
  await page.click('[data-tt=color]');
  for (const [hex, bg, ink] of [['#F4E81C', 'rgb(244, 232, 28)', 'rgb(34, 34, 34)'], ['#9ACA3C', 'rgb(154, 202, 60)', 'rgb(34, 34, 34)'], ['#6A2D91', 'rgb(106, 45, 145)', 'rgb(255, 255, 255)']]) {
    await page.click(`.cp-grid [data-color="${hex}"]`);
    await expect(t).toHaveCSS('background-color', bg);
    await expect(t.locator('.t-log')).toHaveCSS('color', ink);
  }
  expect(themeOf('yellow').head).toBe('#f4e81c');
});

test('the text colour: chosen, kept readable in the rows, and back to automatic', async ({ page }) => {
  await open(page);
  const t = page.locator('.erd-table'), ink = async (k) => (await saved(page))[k][0].ink;
  await t.locator('.t-phy').click();
  await page.click('[data-tt=color]');
  await page.click('.cp-grid [data-color="#F4E81C"]');
  await page.click('[data-part=tink]');
  await expect(page.locator('.cp-grid [data-color=auto]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('.cp-grid [data-color="#E8242B"]');
  await expect(t.locator('.t-log')).toHaveCSS('color', 'rgb(232, 36, 43)');
  await expect(t).toHaveCSS('background-color', 'rgb(244, 232, 28)');
  await expect.poll(() => ink('tables')).toBe('#E8242B');
  await page.click('.cp-grid [data-color=auto]');
  await expect(t.locator('.t-log')).toHaveCSS('color', 'rgb(34, 34, 34)');
  await expect.poll(() => ink('tables')).toBe(undefined);
  // black on the dark rows could not be read, so those stay white
  const dark = tableInks('#000000', themeOf('#F4E81C'));
  expect([dark.head, dark.pk, dark.body]).toEqual(['#000000', '#000000', '#FFFFFF']);
  await page.keyboard.press('Escape');

  for (const [kind, sel, part, list] of [['memo', '.erd-memo', 'mink', 'memos'], ['shape', '[data-shape=s1]', 'sink', 'shapes']]) {
    await page.click(sel);
    await page.click('[data-tt=color]');
    await page.click(`[data-part=${part}]`);
    await page.click('.cp-grid [data-color="#1C75BC"]');
    await expect(page.locator(kind === 'shape' ? sel + ' .sh-text' : sel)).toHaveCSS('color', 'rgb(28, 117, 188)');
    await expect.poll(() => ink(list)).toBe('#1C75BC');
    await page.keyboard.press('Escape');
  }
});
