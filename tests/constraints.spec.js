import { test, expect } from '@playwright/test';
import { exportSql, importSql } from '../src/sql.js';
import { attachImported, importedFkName, constraintNames } from '../src/constraints.js';
import { checkSchema } from '../src/schemaCheck.js';

// Oracle script with the cases from the class project: two keys to the same table, a key to
// itself, CHECK, UNIQUE over several columns and indexes (one function-based)
const ORACLE = `
CREATE TABLE MAP_NODES (
  NODE_ID NUMBER(19) NOT NULL,
  NAME VARCHAR2(50) NOT NULL,
  IS_ACTIVE CHAR(1) DEFAULT 'Y' NOT NULL CHECK (IS_ACTIVE IN ('Y', 'N')),
  PARENT_ID NUMBER(19),
  CONSTRAINT PK_MAP_NODES PRIMARY KEY (NODE_ID)
);
CREATE TABLE MAP_EDGES (
  EDGE_ID NUMBER(19) NOT NULL,
  START_NODE_ID NUMBER(19) NOT NULL,
  END_NODE_ID NUMBER(19) NOT NULL,
  DISTANCE NUMBER(10,2),
  STARTED_AT DATE,
  ENDED_AT DATE,
  ROI CLOB,
  CONSTRAINT PK_MAP_EDGES PRIMARY KEY (EDGE_ID),
  CONSTRAINT CK_EDGE_DIFF CHECK (START_NODE_ID <> END_NODE_ID),
  CHECK (DISTANCE > 0),
  CONSTRAINT UQ_EDGE_PAIR UNIQUE (START_NODE_ID, END_NODE_ID)
);
ALTER TABLE MAP_EDGES ADD CONSTRAINT FK_MAP_NODES_TO_MAP_EDGES FOREIGN KEY (START_NODE_ID) REFERENCES MAP_NODES (NODE_ID);
ALTER TABLE MAP_EDGES ADD CONSTRAINT FK_MAP_NODES_TO_MAP_EDGES FOREIGN KEY (END_NODE_ID) REFERENCES MAP_NODES (NODE_ID);
ALTER TABLE MAP_NODES ADD CONSTRAINT FK_NODE_PARENT FOREIGN KEY (PARENT_ID) REFERENCES MAP_NODES (NODE_ID);
ALTER TABLE MAP_EDGES ADD CONSTRAINT CK_EDGE_TIME CHECK (ENDED_AT >= STARTED_AT);
ALTER TABLE MAP_EDGES ADD CONSTRAINT CK_ROI CHECK (ROI IS JSON);
CREATE INDEX IDX_EDGES_END ON MAP_EDGES (END_NODE_ID DESC, DISTANCE);
CREATE UNIQUE INDEX UX_ACTIVE_NAME ON MAP_NODES (CASE WHEN IS_ACTIVE = 'Y' THEN NAME END);
CREATE SEQUENCE SEQ_NODES START WITH 1;
`;

// the diagram an import makes, built the way the editor and the MCP server do
function diagramOf(sql, dialect = 'oracle') {
  const res = importSql(sql);
  let n = 0;
  const uid = (p) => `${p}${++n}`;
  const d = { name: 't', tables: [], relations: [], domains: [], settings: { dialect } };
  for (const it of res.tables) {
    const t = { id: uid('t'), physical: it.physical, logical: it.logical, comment: '', columns: it.columns.map((c) => ({ id: uid('c'), domainId: '', ...c })) };
    attachImported(t, it);
    d.tables.push(t);
  }
  const T = (x) => d.tables.find((t) => t.physical === x);
  for (const fk of res.fks) {
    const p = T(fk.parent), c = T(fk.child);
    const name = importedFkName(fk, res.fks);
    d.relations.push({ id: uid('r'), from: p.id, to: c.id, card: 'z-n', ...(name ? { name } : {}),
      cols: fk.pcols.map((x, i) => ({ parent: p.columns.find((k) => k.physical === x).id, child: c.columns.find((k) => k.physical === fk.cols[i]).id })) });
  }
  return { d, res };
}
const fkNames = (sql) => [...sql.matchAll(/ADD CONSTRAINT (\S+) FOREIGN KEY/g)].map((m) => m[1]);

test('two keys to the same table get their own constraint names', () => {
  const { d } = diagramOf(ORACLE);
  const sql = exportSql(d, 'oracle');
  expect(fkNames(sql)).toEqual(['FK_MAP_EDGES_START_NODE_ID', 'FK_MAP_EDGES_END_NODE_ID', 'FK_NODE_PARENT']);
  // and every constraint and index name in the script is used once
  const all = [...sql.matchAll(/(?:CONSTRAINT|INDEX) (\S+)/g)].map((m) => m[1]);
  expect(new Set(all).size).toBe(all.length);
});

test('names stay unique when the made-up ones would clash, and fit the DBMS limit', () => {
  const { d } = diagramOf(ORACLE);
  // a hand-made name that the rule would also make
  d.relations[2].name = 'FK_MAP_EDGES_START_NODE_ID';
  const N = constraintNames(d, 'oracle');
  const names = d.relations.map((r) => N.fk.get(r.id));
  expect(new Set(names).size).toBe(3);
  expect(names[2]).toBe('FK_MAP_EDGES_START_NODE_ID');
  expect(names[0]).toBe('FK_MAP_EDGES_START_NODE_ID_2');
  // PostgreSQL cuts names at 63 characters; the cut ones stay apart
  const long = 'A_VERY_LONG_TABLE_NAME_FOR_THE_PARKING_LOT_MANAGEMENT_SYSTEM';
  const { d: d2 } = diagramOf(`CREATE TABLE P (ID INT PRIMARY KEY);
    CREATE TABLE ${long} (ID INT PRIMARY KEY, FIRST_PARENT_REFERENCE_ID INT, FIRST_PARENT_REFERENCE_ID2 INT);
    ALTER TABLE ${long} ADD FOREIGN KEY (FIRST_PARENT_REFERENCE_ID) REFERENCES P (ID);
    ALTER TABLE ${long} ADD FOREIGN KEY (FIRST_PARENT_REFERENCE_ID2) REFERENCES P (ID);`, 'postgresql');
  const pg = fkNames(exportSql(d2, 'postgresql'));
  expect(pg).toHaveLength(2);
  expect(pg.every((x) => x.length <= 63)).toBe(true);
  expect(pg[0]).not.toBe(pg[1]);
  // a clash between two names the user gave is an error before export
  d.relations[0].name = 'CK_EDGE_DIFF';
  expect(checkSchema(d, 'oracle').find((x) => x.code === 'name_duplicate')?.message).toContain('CK_EDGE_DIFF');
});

test('CHECK, UNIQUE over several columns and indexes are written in order and survive a round trip', () => {
  const { d, res } = diagramOf(ORACLE);
  expect(res.warnings).toEqual(['CREATE SEQUENCE SEQ_NODES — ERD에 담지 않는 객체라 건너뛰었어요.']);
  const sql = exportSql(d, 'oracle');
  for (const s of [
    "CONSTRAINT CK_MAP_NODES_IS_ACTIVE CHECK (IS_ACTIVE IN ('Y', 'N'))",
    'CONSTRAINT CK_EDGE_DIFF CHECK (START_NODE_ID <> END_NODE_ID)',
    'CONSTRAINT CK_MAP_EDGES_DISTANCE CHECK (DISTANCE > 0)',
    'CONSTRAINT CK_EDGE_TIME CHECK (ENDED_AT >= STARTED_AT)',
    'CONSTRAINT CK_ROI CHECK (ROI IS JSON)',
    'CONSTRAINT UQ_EDGE_PAIR UNIQUE (START_NODE_ID, END_NODE_ID)',
    'CREATE INDEX IDX_EDGES_END ON MAP_EDGES (END_NODE_ID DESC, DISTANCE);',
    "CREATE UNIQUE INDEX UX_ACTIVE_NAME ON MAP_NODES (CASE WHEN IS_ACTIVE = 'Y' THEN NAME END);",
  ]) expect(sql).toContain(s);
  // CREATE TABLE → FOREIGN KEY → INDEX
  expect(sql.lastIndexOf('CREATE TABLE')).toBeLessThan(sql.indexOf('FOREIGN KEY'));
  expect(sql.lastIndexOf('FOREIGN KEY')).toBeLessThan(sql.indexOf('CREATE INDEX'));
  // exported and read back: nothing lost
  const { d: again } = diagramOf(sql);
  const sum = (x) => x.tables.map((t) => [t.physical, t.columns.length, (t.checks || []).map((k) => k.expr), (t.uniques || []).length, (t.indexes || []).length]);
  expect(sum(again)).toEqual(sum(d));
  expect(again.relations.length).toBe(d.relations.length);
  expect(exportSql(again, 'oracle').replace(/-- generated.*\n/, '')).toBe(sql.replace(/-- generated.*\n/, ''));
});

test('each DBMS gets what it can run, and is told what was left out', () => {
  const { d } = diagramOf(ORACLE);
  const my = exportSql(d, 'mysql');
  expect(my).toContain('CHECK (JSON_VALID(`ROI`))'.replace('`ROI`', 'ROI'));
  expect(my).toContain("ON `MAP_NODES` ((CASE WHEN IS_ACTIVE = 'Y' THEN NAME END))");
  expect(my).toContain('`NAME` VARCHAR(50)');
  const pg = exportSql(d, 'postgresql');
  expect(pg).not.toContain('CK_ROI');
  expect(pg).toContain('-- 이 DBMS로는 만들지 않은 것:');
  expect(pg).toContain('NAME VARCHAR(50)');
  const ms = exportSql(d, 'mssql');
  expect(ms).toContain('ISJSON(ROI) = 1');
  expect(ms).not.toContain('UX_ACTIVE_NAME] ON');
  expect(ms).toContain('함수 기반 인덱스 UX_ACTIVE_NAME');
  // Oracle refuses a second index on an already indexed column list (ORA-01408)
  d.tables[1].indexes.push({ id: 'ix-dup', name: '', unique: false, cols: [{ id: d.tables[1].columns[1].id }, { id: d.tables[1].columns[2].id }] });
  const ora = exportSql(d, 'oracle');
  expect(ora).not.toContain('CREATE INDEX IDX_MAP_EDGES_START_NODE_ID_END_NODE_ID');
  expect(ora).toContain('ORA-01408');
  expect(checkSchema(d, 'oracle').find((x) => x.code === 'index_duplicate')?.level).toBe('error');
  expect(checkSchema(d, 'postgresql').find((x) => x.code === 'index_duplicate')?.level).toBe('warn');
});

test('the checks find what would stop the script', () => {
  const { d } = diagramOf(`
    CREATE TABLE "USER" (USER_ID NUMBER(10) PRIMARY KEY, LOGIN VARCHAR2(20) DEFAULT guest, POINT NUMBER(5) DEFAULT 'abc');
    CREATE TABLE ORDERS (ORDER_ID NUMBER(10) PRIMARY KEY, USER_ID NUMBER(12) NOT NULL, NOTE VARCHAR2(10), ACTIVE CHAR(1),
      CONSTRAINT CK_A CHECK (ACTIVE IN ('Y', 'N')), CONSTRAINT CK_B CHECK (CREATED_AT < SYSDATE));
    CREATE TABLE A (A_ID NUMBER(10) PRIMARY KEY, B_ID NUMBER(10));
    CREATE TABLE B (B_ID NUMBER(10) PRIMARY KEY, A_ID NUMBER(10));
    ALTER TABLE ORDERS ADD FOREIGN KEY (USER_ID) REFERENCES "USER" (USER_ID);
    ALTER TABLE A ADD FOREIGN KEY (B_ID) REFERENCES B (B_ID);
    ALTER TABLE B ADD FOREIGN KEY (A_ID) REFERENCES A (A_ID);`);
  // conditions with mistakes, as a student might type them in the panel
  const orders = d.tables.find((t) => t.physical === 'ORDERS');
  orders.checks = [{ id: 'k1', name: '', expr: "ACTIVE IN ('Y', 'N'" }, { id: 'k2', name: '', expr: 'NOTE IS NOT NULL AND CREATED_AT < SYSDATE' }];
  const codes = checkSchema(d, 'oracle').map((x) => `${x.level}:${x.code}`);
  for (const c of ['warn:reserved_word', 'error:default_quote', 'error:default_type', 'warn:fk_length', 'error:check_syntax', 'error:check_nondeterministic', 'warn:check_unknown', 'info:fk_cycle', 'info:fk_index']) {
    expect(codes).toContain(c);
  }
  // a key to a column that is neither PK nor UNIQUE
  const a = d.tables.find((t) => t.physical === 'A');
  d.relations[1].cols[0].parent = d.tables.find((t) => t.physical === 'B').columns[1].id;
  expect(checkSchema(d, 'oracle').map((x) => x.code)).toContain('fk_not_key');
  expect(a).toBeTruthy();
});

// ------------------------------------------------------------------ the editor
test.describe('editor', () => {
  test.beforeEach(async ({ page }) => {
    await page.routeWebSocket('**/*.supabase.co/**', () => {});
    await page.route('**/*.supabase.co/**', (route) => route.fulfill({
      json: route.request().url().endsWith('/login') ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
    }));
    await page.goto('/?id=cons-test');
    await page.fill('#jName', '학생');
    await page.fill('#jPin', '1234');
    await page.click('#joinForm button');
    await expect(page.locator('#leftbar')).toBeVisible();
  });

  async function importText(page, sql) {
    await page.click('[data-cmd=import]');
    await page.fill('#imIn', sql);
    await page.click('#imGo');
  }

  test('CHECK, UNIQUE and indexes are made in the table panel and come out in the SQL', async ({ page }) => {
    await importText(page, `CREATE TABLE parking_space (space_id BIGINT PRIMARY KEY, zone_id BIGINT NOT NULL, space_number VARCHAR(10) NOT NULL, is_active CHAR(1) NOT NULL, width INT);`);
    await expect(page.locator('.erd-table')).toHaveCount(1);
    // from the table's info window
    await page.locator('.erd-table .t-head').first().click();
    await page.locator('.tt-b[data-tt=info]').click();
    await page.locator('[data-cons-open]').click();
    const box = page.locator('details.cons');
    await expect(box).toHaveAttribute('open', '');
    // Y/N check on is_active
    await box.locator('#ckKind').selectOption('yn');
    await box.locator('#ckCol').selectOption({ label: 'is_active' });
    await box.locator('[data-act=ckadd]').click();
    await expect(page.locator('[data-k="k.expr"]')).toHaveValue("is_active IN ('Y', 'N')");
    // a positive width, written by hand
    await page.locator('details.cons #ckKind').selectOption('custom');
    await page.locator('details.cons [data-act=ckadd]').click();
    await page.locator('[data-k="k.expr"]').last().fill('width > 0');
    await page.locator('[data-k="k.expr"]').last().press('Enter');
    // UNIQUE (zone_id, space_number)
    await page.locator('#uqCol1').selectOption({ label: 'zone_id' });
    await page.locator('#uqCol2').selectOption({ label: 'space_number' });
    await page.locator('[data-act=uqadd]').click();
    await expect(page.locator('details.cons .ccol')).toHaveText([/zone_id/, /space_number/]);
    // an index on width, sorted the other way
    await page.locator('#ixCol').selectOption({ label: 'width' });
    await page.locator('[data-act=ixadd]').click();
    await page.locator('.ccol-dir').click();
    await expect(page.locator('.ccol-dir')).toHaveText('DESC');
    await expect(page.locator('details.cons summary small')).toHaveText('CHECK 2 · UNIQUE 1 · 인덱스 1');

    await page.click('[data-cmd=export]');
    await page.locator('#exDialect').selectOption('postgresql');
    const sql = await page.locator('#exOut').inputValue();
    expect(sql).toContain("CONSTRAINT CK_parking_space_is_active CHECK (is_active IN ('Y', 'N'))");
    expect(sql).toContain('CONSTRAINT CK_parking_space_width CHECK (width > 0)');
    expect(sql).toContain('CONSTRAINT UQ_parking_space_zone_id_space_number UNIQUE (zone_id, space_number)');
    expect(sql).toContain('CREATE INDEX IDX_parking_space_width ON parking_space (width DESC);');
    await expect(page.locator('#exCheck summary')).toContainText('실행을 막는 문제 없음');
    await page.keyboard.press('Escape');

    // kept after a reload, and gone with the column it used
    await page.reload();
    await expect(page.locator('#leftbar')).toBeVisible();
    await page.locator('.erd-table .t-head').first().click();
    await page.locator('.tt-b[data-tt=info]').click();
    await expect(page.locator('[data-cons-open]')).toContainText('4개');
    await page.locator('[data-cons-open]').click();
    await expect(page.locator('details.cons summary small')).toHaveText('CHECK 2 · UNIQUE 1 · 인덱스 1');
    await page.locator('[data-colcard]').filter({ has: page.locator('[data-k="c.physical"][value="width"]') }).locator('[data-act=coldel]').click();
    await expect(page.locator('details.cons summary small')).toHaveText('CHECK 2 · UNIQUE 1 · 인덱스 0');
    await page.click('[data-cmd=export]');
    await expect(page.locator('#exCheck summary')).toContainText('막힐 곳 1개');
    await expect(page.locator('#exCheck')).toContainText('CHECK (width > 0)');
  });

  test('an SQL import keeps constraints and says what it left out; a relation name can be set', async ({ page }) => {
    await importText(page, `CREATE TABLE MAP_NODES (NODE_ID NUMBER(19) PRIMARY KEY, IS_ACTIVE CHAR(1) CHECK (IS_ACTIVE IN ('Y','N')));
CREATE TABLE MAP_EDGES (EDGE_ID NUMBER(19) PRIMARY KEY, START_NODE_ID NUMBER(19) NOT NULL, END_NODE_ID NUMBER(19) NOT NULL, UNIQUE (START_NODE_ID, END_NODE_ID));
ALTER TABLE MAP_EDGES ADD CONSTRAINT FK_MAP_NODES_TO_MAP_EDGES FOREIGN KEY (START_NODE_ID) REFERENCES MAP_NODES (NODE_ID);
ALTER TABLE MAP_EDGES ADD CONSTRAINT FK_MAP_NODES_TO_MAP_EDGES FOREIGN KEY (END_NODE_ID) REFERENCES MAP_NODES (NODE_ID);
CREATE INDEX IDX_END ON MAP_EDGES (END_NODE_ID);
CREATE SEQUENCE SEQ_EDGES;
CREATE OR REPLACE VIEW V_EDGES AS SELECT * FROM MAP_EDGES;`);
    await expect(page.locator('.modal')).toContainText('CHECK 1, UNIQUE 1, 인덱스 1 포함');
    await expect(page.locator('.import-skip li')).toHaveText([/SEQUENCE SEQ_EDGES/, /VIEW V_EDGES/]);
    await page.locator('.modal [data-close].btn').click();
    await expect(page.locator('.erd-table')).toHaveCount(2);
    await page.click('[data-cmd=export]');
    let sql = await page.locator('#exOut').inputValue();
    expect(fkNames(sql)).toEqual(['FK_MAP_EDGES_START_NODE_ID', 'FK_MAP_EDGES_END_NODE_ID']);
    expect(sql).toContain('CREATE INDEX IDX_END ON MAP_EDGES (END_NODE_ID);');
    await page.keyboard.press('Escape');
    // name the second key by hand from the relation panel
    await page.locator('.erd-table', { hasText: 'MAP_EDGES' }).locator('.t-head').click();
    await page.locator('button.lt[data-cmd=panel]').click();
    await page.locator('[data-act=selrel]').nth(1).click();
    const nm = page.locator('[data-k="r.name"]');
    await expect(nm).toHaveAttribute('placeholder', 'FK_MAP_EDGES_END_NODE_ID');
    await nm.fill('FK_EDGE_END');
    await nm.press('Enter');
    await page.click('[data-cmd=export]');
    sql = await page.locator('#exOut').inputValue();
    expect(fkNames(sql)).toEqual(['FK_MAP_EDGES_START_NODE_ID', 'FK_EDGE_END']);
  });
});

test('an identity column read back has no made-up DEFAULT, a real one is kept', () => {
  const sql = `CREATE TABLE T1 (
  ID NUMBER(19) GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  ID2 NUMBER(19) GENERATED BY DEFAULT ON NULL AS IDENTITY (START WITH 1),
  ID3 INTEGER GENERATED ALWAYS AS IDENTITY,
  STATUS VARCHAR2(20) DEFAULT 'ACTIVE' NOT NULL,
  CONSTRAINT PK_T1 PRIMARY KEY (ID)
);`;
  const cols = importSql(sql).tables[0].columns;
  expect(cols.map((c) => [c.physical, c.ai, c.def])).toEqual([['ID', true, ''], ['ID2', true, ''], ['ID3', true, ''], ['STATUS', false, "'ACTIVE'"]]);
});

test('Oracle NUMBER keys become integer types elsewhere, so identity keys and their foreign keys run', () => {
  const d = { tables: [
    { id: 'p', physical: 'P', logical: 'P', columns: [{ id: 'a', physical: 'ID', logical: 'ID', type: 'NUMBER(19)', pk: true, ai: true }, { id: 'b', physical: 'RATE', logical: 'RATE', type: 'NUMBER(5,2)' }, { id: 'c', physical: 'YEAR_NO', logical: 'YEAR_NO', type: 'NUMBER(4)' }, { id: 'e', physical: 'CNT', logical: 'CNT', type: 'NUMBER(9)' }, { id: 'f', physical: 'BIG', logical: 'BIG', type: 'NUMBER(30)' }] },
  ], relations: [], domains: [], memos: [], settings: { dialect: 'oracle' } };
  const pg = exportSql(d, 'postgresql');
  expect(pg).toMatch(/ID BIGINT GENERATED BY DEFAULT AS IDENTITY/);
  expect(pg).toMatch(/RATE NUMERIC\(5,2\)/);
  expect(pg).toMatch(/YEAR_NO SMALLINT/);
  expect(pg).toMatch(/CNT INTEGER/);
  expect(pg).toMatch(/BIG NUMERIC\(30\)/);
  expect(exportSql(d, 'mysql')).toMatch(/`ID` BIGINT NOT NULL AUTO_INCREMENT/);
  expect(exportSql(d, 'oracle')).toMatch(/ID NUMBER\(19\) GENERATED BY DEFAULT AS IDENTITY/);
});
