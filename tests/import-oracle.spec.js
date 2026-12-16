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

// Oracle script in the style of a class exercise: inline PK, COMMENT ON, lower-case references to an upper-case table
const cols = (n) => Array.from({ length: n }, (_, i) => `  f${i} VARCHAR2(20) NULL,`).join('\n');
const SQL = `
CREATE TABLE BOSS(
  BOSSNO NUMBER(5) NOT NULL PRIMARY KEY,
  NAME VARCHAR(20) NOT NULL
);
COMMENT ON TABLE BOSS is '관리자';
COMMENT ON COLUMN BOSS.BOSSNO is '관리자 번호';
CREATE TABLE big(
  bigno NUMBER(10) NOT NULL PRIMARY KEY,
  bossno NUMBER(5) NOT NULL,
${cols(24)}
  rdate DATE NOT NULL,
  FOREIGN KEY (bossno) REFERENCES boss (bossno)
);
COMMENT ON COLUMN big.rdate is '등록일';
CREATE TABLE s1(s1no NUMBER(10) PRIMARY KEY);
CREATE TABLE s2(s2no NUMBER(10) PRIMARY KEY);
CREATE TABLE below(belowno NUMBER(10) PRIMARY KEY, bigno NUMBER(10) NULL,
  FOREIGN KEY (bigno) REFERENCES BIG (bigno));
`;

async function importSql(page, asLogical) {
  await page.click('[data-cmd=import]');
  await page.fill('#imIn', SQL);
  if (asLogical) await page.check('#imLogical');
  await page.click('#imGo');
}

const saved = (page, id) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), 'erd:d:' + id);

test('imported comments stay as comments, names stay physical, tables do not overlap', async ({ page }) => {
  await enter(page, 'imp-ora');
  await importSql(page, false);
  await expect(page.locator('.erd-table')).toHaveCount(5);
  await page.waitForTimeout(300);
  const d = await saved(page, 'imp-ora');
  const boss = d.tables.find((t) => t.physical === 'BOSS');
  expect(boss.logical).toBe('BOSS');
  expect(boss.comment).toBe('관리자');
  expect(boss.columns[0]).toMatchObject({ logical: 'BOSSNO', comment: '관리자 번호', pk: true });
  const big = d.tables.find((t) => t.physical === 'big');
  expect(big.columns.find((c) => c.physical === 'rdate')).toMatchObject({ logical: 'rdate', comment: '등록일' });
  // references match table names regardless of case
  expect(d.relations).toHaveLength(2);
  expect(d.settings.dialect).toBe('oracle');

  // the long table must not run into the table placed under it
  const boxes = await page.locator('.erd-table').evaluateAll((els) => els.map((el) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [ax, ay, aw, ah] = boxes[i], [bx, by, bw, bh] = boxes[j];
    expect(ax + aw <= bx || bx + bw <= ax || ay + ah <= by || by + bh <= ay, `tables ${i} and ${j} overlap`).toBe(true);
  }
});

test('the import option can still turn comments into logical names', async ({ page }) => {
  await enter(page, 'imp-ora2');
  await importSql(page, true);
  await expect(page.locator('.erd-table')).toHaveCount(5);
  await page.waitForTimeout(300);
  const d = await saved(page, 'imp-ora2');
  const boss = d.tables.find((t) => t.physical === 'BOSS');
  expect(boss.logical).toBe('관리자');
  expect(boss.columns[0].logical).toBe('관리자 번호');
  // the choice is remembered for the next import
  await page.click('[data-cmd=import]');
  await expect(page.locator('#imLogical')).toBeChecked();
});

test('imported keys become identifying relations like drawn ones', async ({ page }) => {
  await enter(page, 'imp-ident');
  await page.click('[data-cmd=import]');
  await page.fill('#imIn', `
CREATE TABLE p1(pid NUMBER(10) NOT NULL PRIMARY KEY, pname VARCHAR2(20) NOT NULL);
CREATE TABLE c_comp(pid NUMBER(10) NOT NULL, seq NUMBER(5) NOT NULL, PRIMARY KEY (pid, seq), FOREIGN KEY (pid) REFERENCES p1 (pid));
CREATE TABLE c_one(pid NUMBER(10) NOT NULL PRIMARY KEY, FOREIGN KEY (pid) REFERENCES p1 (pid));
CREATE TABLE c_non(cno NUMBER(10) NOT NULL PRIMARY KEY, pid NUMBER(10) NOT NULL UNIQUE, FOREIGN KEY (pid) REFERENCES p1 (pid));
CREATE TABLE c_alt(pid NUMBER(10) NOT NULL, ano NUMBER(5) NOT NULL);
ALTER TABLE c_alt ADD CONSTRAINT pk_c_alt PRIMARY KEY (pid, ano);
ALTER TABLE c_alt ADD CONSTRAINT fk_c_alt FOREIGN KEY (pid) REFERENCES p1 (pid);`);
  await page.click('#imGo');
  await expect(page.locator('.erd-table')).toHaveCount(5);
  await page.waitForTimeout(300);
  const d = await saved(page, 'imp-ident');
  const rel = (name) => d.relations.find((r) => d.tables.find((t) => t.id === r.to).physical === name);
  expect(rel('c_comp')).toMatchObject({ identifying: true, card: 'z-n' });
  expect(rel('c_one')).toMatchObject({ identifying: true, card: 'z-n' });
  expect(rel('c_non')).toMatchObject({ identifying: false, card: 'z-n' });
  expect(rel('c_alt')).toMatchObject({ identifying: true, card: 'z-n' });
  // the inherited key column follows the table's own key column
  const cols = (name) => d.tables.find((t) => t.physical === name).columns.map((c) => c.physical);
  expect(cols('c_comp')).toEqual(['seq', 'pid']);
  expect(cols('c_alt')).toEqual(['ano', 'pid']);
  // identifying lines are drawn solid, others dashed
  const dashed = (name) => page.locator(`g.rel[data-rel="${rel(name).id}"] polyline:not(.hit)`).first().getAttribute('stroke-dasharray');
  expect(await dashed('c_comp')).toBeNull();
  expect(await dashed('c_non')).toBe('5 3');
});
