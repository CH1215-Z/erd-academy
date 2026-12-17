import { test, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { exportSql, importSql } from '../src/sql.js';
import { attachImported, importedFkName } from '../src/constraints.js';
import { generateDummy } from '../src/dummy.js';
import { designReview } from '../src/designReview.js';
import { matchRequirements } from '../src/requirements.js';
import { joinSql } from '../src/learn.js';
import { alterSql } from '../src/diff.js';
import { docsMarkdown } from '../src/docs.js';

function diagramOf(sql) {
  const res = importSql(sql);
  let n = 0;
  const uid = (p) => `${p}${++n}`;
  const d = { name: 't', tables: [], relations: [], domains: [], settings: {} };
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
  return d;
}
// runs in a real SQLite: the script must execute, and every key must point at a row
function sqlite(...scripts) {
  const db = new DatabaseSync(':memory:');
  for (const s of scripts) db.exec(s);
  return { fk: db.prepare('PRAGMA foreign_key_check').all(), count: (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, all: (q) => db.prepare(q).all() };
}

const SHOP = `
CREATE TABLE MEMBER (MEMBER_ID NUMBER(19) PRIMARY KEY, LOGIN_ID VARCHAR2(30) NOT NULL UNIQUE, NAME VARCHAR2(30) NOT NULL, EMAIL VARCHAR2(100) UNIQUE,
  IS_ACTIVE CHAR(1) DEFAULT 'Y' NOT NULL CHECK (IS_ACTIVE IN ('Y','N')), BIRTH DATE);
CREATE TABLE MAP_NODES (NODE_ID NUMBER(19) PRIMARY KEY, NAME VARCHAR2(50) NOT NULL, PARENT_ID NUMBER(19));
CREATE TABLE MAP_EDGES (EDGE_ID NUMBER(19) PRIMARY KEY, START_NODE_ID NUMBER(19) NOT NULL, END_NODE_ID NUMBER(19) NOT NULL, DISTANCE NUMBER(10,2), STARTED_AT DATE, ENDED_AT DATE, CONFIDENCE NUMBER(4,3),
  CONSTRAINT CK_EDGE_DIFF CHECK (START_NODE_ID <> END_NODE_ID), CHECK (DISTANCE > 0), CHECK (CONFIDENCE BETWEEN 0 AND 1), CONSTRAINT CK_T CHECK (ENDED_AT >= STARTED_AT), CONSTRAINT UQ_EDGE UNIQUE (START_NODE_ID, END_NODE_ID));
CREATE TABLE ORDERS (ORDER_ID NUMBER(19) PRIMARY KEY, MEMBER_ID NUMBER(19) NOT NULL, STATUS VARCHAR2(20) NOT NULL CHECK (STATUS IN ('READY','PAID','SHIPPED')), TOTAL_PRICE NUMBER(12) CHECK (TOTAL_PRICE >= 0), ORDERED_AT TIMESTAMP);
CREATE TABLE ORDER_ITEM (ORDER_ID NUMBER(19) NOT NULL, LINE_NO NUMBER(5) NOT NULL, QTY NUMBER(5) NOT NULL CHECK (QTY > 0), PRIMARY KEY (ORDER_ID, LINE_NO));
ALTER TABLE MAP_NODES ADD FOREIGN KEY (PARENT_ID) REFERENCES MAP_NODES (NODE_ID);
ALTER TABLE MAP_EDGES ADD FOREIGN KEY (START_NODE_ID) REFERENCES MAP_NODES (NODE_ID);
ALTER TABLE MAP_EDGES ADD FOREIGN KEY (END_NODE_ID) REFERENCES MAP_NODES (NODE_ID);
ALTER TABLE ORDERS ADD FOREIGN KEY (MEMBER_ID) REFERENCES MEMBER (MEMBER_ID);
ALTER TABLE ORDER_ITEM ADD FOREIGN KEY (ORDER_ID) REFERENCES ORDERS (ORDER_ID);`;

test('test data goes into a real database: parents first, keys that exist, UNIQUE and CHECK kept', () => {
  const d = diagramOf(SHOP);
  const r = generateDummy(d, { dialect: 'sqlite', rows: 40, seed: 11 });
  expect(r.order.slice(0, 2)).toEqual(['MEMBER', 'MAP_NODES']);
  const db = sqlite(exportSql(d, 'sqlite'), r.sql);
  expect(db.fk).toEqual([]);
  for (const t of ['MEMBER', 'MAP_NODES', 'MAP_EDGES', 'ORDERS', 'ORDER_ITEM']) expect(db.count(t)).toBe(40);
  expect(db.all('SELECT COUNT(*) AS n FROM MAP_EDGES WHERE ENDED_AT < STARTED_AT OR START_NODE_ID = END_NODE_ID')[0].n).toBe(0);
  // the same seed makes the same rows; Oracle gets its date syntax
  expect(generateDummy(d, { dialect: 'sqlite', rows: 40, seed: 11 }).sql).toBe(r.sql);
  const ora = generateDummy(d, { dialect: 'oracle', rows: 2 }).sql;
  expect(ora).toMatch(/TO_DATE\('2024-\d\d-\d\d \d\d:\d\d:00', 'YYYY-MM-DD HH24:MI:SS'\)/);
  expect(ora).toContain('COMMIT;');
});

test('an ALTER script runs on the database built from the older version, with its rows', () => {
  const A = diagramOf(SHOP);
  const B = JSON.parse(JSON.stringify(A));
  const m = B.tables.find((t) => t.physical === 'MEMBER');
  m.columns.push({ id: 'cx', physical: 'PHONE', type: 'VARCHAR2(20)' });
  m.columns.find((c) => c.physical === 'NAME').physical = 'FULL_NAME';
  const o = B.tables.find((t) => t.physical === 'ORDERS');
  o.indexes = [{ id: 'i1', name: '', unique: false, cols: [{ id: o.columns.find((c) => c.physical === 'ORDERED_AT').id }] }];
  B.tables.push({ id: 'tn', physical: 'COUPON', columns: [{ id: 'k1', physical: 'COUPON_ID', type: 'NUMBER(10)', pk: true }, { id: 'k2', physical: 'CODE', type: 'VARCHAR2(20)', uq: true }] });
  const db = sqlite(exportSql(A, 'sqlite'), generateDummy(A, { dialect: 'sqlite', rows: 5 }).sql, alterSql(A, B, 'sqlite'), generateDummy(B, { dialect: 'sqlite', rows: 3, tables: new Set(['tn']) }).sql);
  expect(db.fk).toEqual([]);
  expect(db.all('SELECT FULL_NAME, PHONE FROM MEMBER').length).toBe(5);
  expect(db.count('COUPON')).toBe(3);
});

test('the design review finds broken normal forms, repeated data and missing keys, with reasons', () => {
  const d = diagramOf(`
    CREATE TABLE member (member_id INT PRIMARY KEY, name VARCHAR(30), phone1 VARCHAR(20), phone2 VARCHAR(20), password VARCHAR(20), use_yn CHAR(1), dept_id INT, dept_name VARCHAR(30));
    CREATE TABLE product (product_id INT PRIMARY KEY, product_name VARCHAR(50), price INT);
    CREATE TABLE orders (order_id INT PRIMARY KEY, member_id INT, member_name VARCHAR(30), coupon_id INT);
    CREATE TABLE order_item (order_id INT NOT NULL, product_id INT NOT NULL, product_name VARCHAR(50), qty INT, PRIMARY KEY (order_id, product_id));
    CREATE TABLE coupon (coupon_id INT PRIMARY KEY);
    ALTER TABLE orders ADD FOREIGN KEY (member_id) REFERENCES member(member_id);
    ALTER TABLE order_item ADD FOREIGN KEY (order_id) REFERENCES orders(order_id);
    ALTER TABLE order_item ADD FOREIGN KEY (product_id) REFERENCES product(product_id);`);
  const got = designReview(d).map((x) => `${x.category}:${x.table}.${x.column || ''}`);
  for (const k of ['1nf:member.phone1', '2nf:order_item.product_name', 'duplicate:orders.member_name', '3nf:member.dept_name', 'missing_relation:orders.coupon_id',
    'cardinality:orders.member_id', 'constraint:member.use_yn', 'constraint:product.price', 'privacy:member.password']) expect(got).toContain(k);
  expect(designReview(d).every((x) => x.why && x.confirm)).toBe(true);
});

test('requirements are matched by their words, compounds included', () => {
  const d = diagramOf(`CREATE TABLE member (member_id INT PRIMARY KEY, name VARCHAR(30), email VARCHAR(80));
    CREATE TABLE orders (order_id INT PRIMARY KEY, member_id INT, ordered_at TIMESTAMP, total_price INT);`);
  d.tables[0].logical = '회원'; d.tables[1].logical = '주문';
  const r = matchRequirements(d, '요구사항:\n1. 회원은 이름과 이메일을 등록한다.\n2. 주문일시와 금액이 저장되어야 한다.\n- 배송 상태를 조회할 수 있어야 한다.');
  expect([r.total, r.done, r.partial, r.missing]).toEqual([3, 2, 0, 1]);
  expect(r.items[2].missing).toEqual(['배송', '상태']);
});

test('JOINs follow the relations and run; documents list every constraint', () => {
  const d = diagramOf(SHOP);
  const T = (n) => d.tables.find((t) => t.physical === n).id;
  const j = joinSql(d, [T('MEMBER'), T('ORDER_ITEM')], { kind: 'left', dialect: 'sqlite' });
  expect(j.sql).toContain('LEFT JOIN ORDERS o\n    ON o.MEMBER_ID = m.MEMBER_ID\n  LEFT JOIN ORDER_ITEM oi\n    ON oi.ORDER_ID = o.ORDER_ID');
  const db = sqlite(exportSql(d, 'sqlite'), generateDummy(d, { dialect: 'sqlite', rows: 6 }).sql);
  expect(db.all(j.sql.replace(/;$/, '')).length).toBeGreaterThanOrEqual(6);
  const md = docsMarkdown(d, ['constraints', 'indexes'], 'oracle');
  for (const s of ['| MAP_EDGES | CK_EDGE_DIFF | CHECK |  | START_NODE_ID <> END_NODE_ID |', '| MAP_EDGES | UQ_EDGE | UNIQUE | START_NODE_ID, END_NODE_ID |  |', '| ORDER_ITEM | PK_ORDER_ITEM | Y | ORDER_ID, LINE_NO | 기본키가 만드는 인덱스 |']) expect(md).toContain(s);
});

// ------------------------------------------------------------------ the editor
test.describe('editor study tools', () => {
  test.use({ actionTimeout: 6000 });
  test.beforeEach(async ({ page }) => {
    await page.routeWebSocket('**/*.supabase.co/**', () => {});
    await page.route('**/*.supabase.co/**', (route) => route.fulfill({
      json: route.request().url().endsWith('/login') ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
    }));
    await page.goto('/?id=study-test');
    await page.fill('#jName', '학생');
    await page.fill('#jPin', '1234');
    await page.click('#joinForm button');
    await expect(page.locator('#leftbar')).toBeVisible();
    await page.click('[data-cmd=import]');
    await page.fill('#imIn', `CREATE TABLE member (member_id BIGINT PRIMARY KEY, name VARCHAR(30) NOT NULL, password VARCHAR(20));
CREATE TABLE orders (order_id BIGINT PRIMARY KEY, member_id BIGINT NOT NULL, member_name VARCHAR(30), status VARCHAR(10), FOREIGN KEY (member_id) REFERENCES member(member_id));`);
    await page.click('#imGo');
    await expect(page.locator('.erd-table')).toHaveCount(2);
  });

  test('review, requirements, test data and SQL lessons in one window', async ({ page }) => {
    await page.click('.ed-top-right [data-cmd=study]');
    const dlg = page.locator('.modal');
    await expect(dlg.locator('.rv-sum')).toContainText('중복 컬럼');
    await expect(dlg.locator('.rv-list').first()).toContainText('근거');
    // requirements are kept with the ERD
    await dlg.locator('[data-st=req]').click();
    await dlg.locator('#reqText').fill('1. 회원은 이름을 등록한다.\n2. 리뷰를 작성한다.');
    await dlg.locator('#reqGo').click();
    await expect(dlg.locator('.req-sum')).toContainText('반영 1개');
    await expect(dlg.locator('.req-sum')).toContainText('미반영 1개');
    // test data
    await dlg.locator('[data-st=dummy]').click();
    await dlg.locator('#dmRows').fill('3');
    await dlg.locator('#dmGo').click();
    await expect(dlg.locator('#dmSql')).toHaveValue(/INSERT INTO `orders`/);
    // a JOIN of the two tables
    await dlg.locator('[data-st=learn]').click();
    await dlg.locator('#lnDialect').selectOption('postgresql');
    await dlg.locator('#lnGo').click();
    await expect(dlg.locator('#lnSql')).toHaveValue(/JOIN orders o\n    ON o.member_id = m.member_id/);
    await dlg.locator('#lnMode').selectOption('err');
    await dlg.locator('#lnErr').fill('ERROR 1452: Cannot add or update a child row: a foreign key constraint fails (orders)');
    await dlg.locator('#lnGo').click();
    await expect(dlg.locator('.ln-explain')).toContainText('부모 행 없음');
    // reopened later: the requirements are still there
    await page.keyboard.press('Escape');
    await page.locator('[data-close]').first().click().catch(() => {});
    await page.click('.ed-top-right [data-cmd=study]');
    await page.locator('.modal [data-st=req]').click();
    await expect(page.locator('#reqText')).toHaveValue('1. 회원은 이름을 등록한다.\n2. 리뷰를 작성한다.');
    await expect(page.locator('.req-sum')).toContainText('전체 요구사항 2개');
  });

  test('design documents come out of the export window', async ({ page }) => {
    await page.click('[data-cmd=export]');
    await page.click('[data-tab=docs]');
    const dl = page.waitForEvent('download');
    await page.click('#docMd');
    const file = await dl;
    // a stored (uncompressed) zip: the Markdown is readable inside it
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(await file.path()).toString('utf8');
    expect(text).toContain('_설계서.md');
    expect(text).toContain('## 테이블 관계 정의서');
    expect(text).toContain('| FK_orders_member_id | member | member_id | orders | member_id |');
  });
});

test('PostgreSQL dummy data moves the identity sequence of an upper-case key by its stored name', () => {
  const d = { name: 't', tables: [{ id: 'r', physical: 'ROLES', logical: 'ROLES', columns: [
    { id: 'a', physical: 'ROLE_ID', logical: 'ROLE_ID', type: 'NUMBER(19)', pk: true, ai: true },
    { id: 'b', physical: 'ROLE_NAME', logical: 'ROLE_NAME', type: 'VARCHAR2(30)', nn: true }] }], relations: [], domains: [], settings: { dialect: 'oracle' } };
  const sql = generateDummy(d, { dialect: 'postgresql', rows: 2 }).sql;
  expect(sql).toContain("pg_get_serial_sequence('ROLES', 'role_id')");
  expect(sql).toContain('(SELECT MAX(ROLE_ID) FROM ROLES)');
});

test('Oracle dummy data moves the identity past the rows it put in', () => {
  const d = { name: 't', tables: [{ id: 'r', physical: 'ROLES', logical: 'ROLES', columns: [
    { id: 'a', physical: 'ROLE_ID', logical: 'ROLE_ID', type: 'NUMBER(19)', pk: true, ai: true },
    { id: 'b', physical: 'ROLE_NAME', logical: 'ROLE_NAME', type: 'VARCHAR2(30)', nn: true }] }], relations: [], domains: [], settings: { dialect: 'oracle' } };
  const sql = generateDummy(d, { dialect: 'oracle', rows: 2 }).sql;
  expect(sql).toMatch(/INSERT INTO ROLES[^\n]*\n[^\n]*\nALTER TABLE ROLES MODIFY ROLE_ID GENERATED BY DEFAULT AS IDENTITY \(START WITH LIMIT VALUE\);/);
});
