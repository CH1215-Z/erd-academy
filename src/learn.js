// SQL to learn from the student's own ERD: JOINs along its relations (INNER and LEFT, with what
// each returns), the four CRUD statements for a table with the order the keys impose, relations in
// plain words, and what a database error message means for this ERD.
import { CARDS } from './render.js';
import { quoteName as q } from './sql.js';
import { generateDummy } from './dummy.js';

const nm = (t) => (t.logical && t.logical !== t.physical ? `${t.logical}(${t.physical})` : t.physical);
const short = (t) => t.logical || t.physical;

// the relations that join the chosen tables: shortest paths from the first one
function joinTree(d, ids) {
  const adj = new Map(d.tables.map((t) => [t.id, []]));
  for (const r of d.relations) { if (r.from === r.to) continue; adj.get(r.from)?.push({ r, to: r.to }); adj.get(r.to)?.push({ r, to: r.from }); }
  const inTree = new Set([ids[0]]), steps = [], unreached = [];
  for (const goal of ids.slice(1)) {
    if (inTree.has(goal)) continue;
    const prev = new Map(), queue = [...inTree];
    for (const s of queue) prev.set(s, null);
    let found = null;
    while (queue.length && !found) {
      const at = queue.shift();
      for (const e of adj.get(at) || []) if (!prev.has(e.to)) { prev.set(e.to, { from: at, r: e.r }); if (e.to === goal) { found = goal; break; } queue.push(e.to); }
    }
    if (!found) { unreached.push(goal); continue; }
    const path = [];
    for (let at = goal; prev.get(at); at = prev.get(at).from) path.unshift({ ...prev.get(at), to: at });
    for (const p of path) { if (inTree.has(p.to)) continue; steps.push(p); inTree.add(p.to); }
  }
  return { steps, unreached };
}

function aliases(tables) {
  const used = new Set(), out = new Map();
  for (const t of tables) {
    const base = t.physical.split(/[_\W]+/).filter(Boolean).map((w) => w[0]).join('').toLowerCase() || 't';
    let a = base, i = 2;
    while (used.has(a)) a = `${base}${i++}`;
    used.add(a); out.set(t.id, a);
  }
  return out;
}
// columns worth showing: the key, then a name or title, then a date or amount
function showCols(t) {
  const pick = [], has = (c) => pick.includes(c);
  const pk = t.columns.filter((c) => c.pk);
  pick.push(...pk.slice(0, 1));
  const re = [/name|title|subject|nm$|이름|제목|명$/i, /status|state|상태/i, /price|amount|qty|total|금액|수량/i, /date|_at$|dt$|일시|일자/i];
  for (const r of re) { const c = t.columns.find((x) => !has(x) && (r.test(x.physical) || r.test(x.logical || ''))); if (c && pick.length < 3) pick.push(c); }
  for (const c of t.columns) if (pick.length < 2 && !has(c)) pick.push(c);
  return pick;
}

export function joinSql(d, tableIds, { kind = 'inner', dialect = 'mysql' } = {}) {
  const ids = tableIds.filter((id) => d.tables.some((t) => t.id === id));
  if (ids.length < 2) return { sql: '', explain: ['테이블을 두 개 이상 고르세요.'] };
  const { steps, unreached } = joinTree(d, ids);
  const T = (id) => d.tables.find((t) => t.id === id);
  const used = [T(ids[0]), ...steps.map((s) => T(s.to))];
  const A = aliases(used);
  const Q = (s) => q(s, dialect);
  const word = kind === 'left' ? 'LEFT JOIN' : 'JOIN';
  const sel = [];
  for (const t of used) for (const c of showCols(t)) sel.push(`${A.get(t.id)}.${Q(c.physical)}`);
  const lines = [`SELECT ${sel.join(',\n       ')}`, `  FROM ${Q(used[0].physical)} ${A.get(used[0].id)}`];
  const explain = [];
  for (const s of steps) {
    const r = s.r, t = T(s.to);
    const p = T(r.from), c = T(r.to);
    const on = r.cols.map((x) => `${A.get(c.id)}.${Q(c.columns.find((k) => k.id === x.child)?.physical || '?')} = ${A.get(p.id)}.${Q(p.columns.find((k) => k.id === x.parent)?.physical || '?')}`).join(' AND ');
    lines.push(`  ${word} ${Q(t.physical)} ${A.get(t.id)}`, `    ON ${on}`);
    const down = s.to === r.to; // walking from parent to child
    const card = CARDS[r.card] || CARDS['z-n'];
    explain.push(`${short(p)}와 ${short(c)}: ${c.physical}의 외래키 ${r.cols.map((x) => c.columns.find((k) => k.id === x.child)?.physical).join(', ')}가 ${p.physical}의 기본키를 가리켜요. ${down ? `${short(p)} 한 행에 ${short(c)} 행이 ${/many/i.test(card.child) ? '여러 개 붙을 수 있어서, 결과 행 수가 늘어날 수 있어요' : '하나만 붙어요'}.` : `${short(c)} 한 행에 붙는 ${short(p)} 행은 하나뿐이라 행 수가 늘지 않아요.`}`);
  }
  const first = short(used[0]);
  if (kind === 'left') explain.push(`LEFT JOIN은 ${first}의 행을 모두 남겨요. 짝이 되는 행이 없으면 오른쪽 테이블의 컬럼은 NULL로 나와요. 예: ${steps.length ? short(T(steps[0].to)) : '상대'} 행이 없는 ${first} 행도 결과에 나와요.`);
  else explain.push(`INNER JOIN(JOIN)은 양쪽에 짝이 있는 행만 남겨요. ${steps.length ? `${short(T(steps[0].to))} 행과 짝이 없는 ${first} 행은 결과에서 빠져요.` : ''} 빠지면 안 되는 행이 있으면 LEFT JOIN을 쓰세요.`);
  if (unreached.length) explain.push(`${unreached.map((id) => T(id).physical).join(', ')}는 관계로 이어져 있지 않아 조인에 넣지 못했어요.`);
  return { sql: `${lines.join('\n')};`, explain, tables: used.map((t) => t.physical) };
}

export function crudSql(d, tableId, { dialect = 'mysql' } = {}) {
  const t = d.tables.find((x) => x.id === tableId);
  if (!t) return { sql: '', explain: [] };
  const Q = (s) => q(s, dialect);
  const pk = t.columns.filter((c) => c.pk);
  const sample = generateDummy({ ...d, tables: d.tables }, { dialect, rows: 1, tables: new Set([t.id]), seed: 3 });
  const insert = (sample.sql.match(/^INSERT INTO .*$/m) || [''])[0];
  const where = pk.length ? pk.map((c) => `${Q(c.physical)} = :${c.physical.toLowerCase()}`).join(' AND ') : '/* 기본키가 없어요: 한 행을 고를 조건을 쓰세요 */ 1 = 0';
  const upd = t.columns.find((c) => !c.pk && !d.relations.some((r) => r.to === t.id && r.cols.some((x) => x.child === c.id))) || t.columns.find((c) => !c.pk);
  const parents = d.relations.filter((r) => r.to === t.id && r.from !== t.id).map((r) => d.tables.find((x) => x.id === r.from)).filter(Boolean);
  const children = d.relations.filter((r) => r.from === t.id && r.to !== t.id).map((r) => d.tables.find((x) => x.id === r.to)).filter(Boolean);
  const sql = [
    `-- 1. 넣기 (Create)`, insert || `INSERT INTO ${Q(t.physical)} (...) VALUES (...);`, '',
    `-- 2. 읽기 (Read)`, `SELECT * FROM ${Q(t.physical)} WHERE ${where};`, '',
    `-- 3. 고치기 (Update)`, upd ? `UPDATE ${Q(t.physical)}\n   SET ${Q(upd.physical)} = :${upd.physical.toLowerCase()}\n WHERE ${where};` : '-- 고칠 수 있는 일반 컬럼이 없어요.', '',
    `-- 4. 지우기 (Delete)`, `DELETE FROM ${Q(t.physical)} WHERE ${where};`,
  ].join('\n');
  const explain = [
    `:이름 자리는 값을 넣을 자리(바인드 변수)예요. 실제로 쓸 때 값으로 바꾸세요.`,
    pk.length ? `WHERE에 기본키(${pk.map((c) => c.physical).join(', ')})를 써서 한 행만 고르고 바꿔요. WHERE를 빼면 모든 행이 바뀌거나 지워져요.` : `${t.physical}에는 기본키가 없어서 한 행만 정확히 고를 수 없어요. 기본키를 먼저 정하세요.`,
    parents.length ? `넣기 전에: 외래키가 가리키는 ${parents.map(short).join(', ')}의 행이 먼저 있어야 해요. 없으면 외래키 오류가 나요.` : `${short(t)}는 다른 테이블을 가리키지 않아서 바로 넣을 수 있어요.`,
    children.length ? `지우기 전에: ${children.map(short).join(', ')}의 행이 이 행을 가리키고 있으면 지울 수 없어요. 자식 행을 먼저 지우거나, 외래키에 ON DELETE CASCADE를 정해야 해요.` : `${short(t)}를 가리키는 테이블이 없어서 바로 지울 수 있어요.`,
  ];
  return { sql, explain };
}

export function explainRelation(d, r) {
  const p = d.tables.find((t) => t.id === r.from), c = d.tables.find((t) => t.id === r.to);
  if (!p || !c) return [];
  const card = CARDS[r.card] || CARDS['z-n'];
  const fk = r.cols.map((x) => c.columns.find((k) => k.id === x.child)).filter(Boolean);
  const pk = r.cols.map((x) => p.columns.find((k) => k.id === x.parent)).filter(Boolean);
  const required = fk.length && fk.every((k) => k.nn || k.pk);
  const many = { zeroMany: '없거나 여러 개', oneMany: '한 개 이상', many: '여러 개', zeroOne: '없거나 한 개', exactlyOne: '꼭 한 개', one: '한 개' }[card.child] || card.label;
  const out = [];
  if (r.from === r.to) out.push(`${nm(p)}는 자기 자신을 가리켜요 (${fk.map((k) => k.physical).join(', ')} → ${pk.map((k) => k.physical).join(', ')}). 상위·하위처럼 같은 종류끼리의 계층을 나타내요.`);
  else {
    out.push(`${short(p)} 하나에 ${short(c)}는 ${many} 있을 수 있어요.`);
    out.push(`${short(c)} 하나는 ${required ? `반드시 ${short(p)} 하나에 속해요 (외래키가 NOT NULL).` : `${short(p)}에 속하지 않을 수도 있어요 (외래키가 NULL 허용).`}`);
  }
  out.push(`외래키 ${c.physical}.${fk.map((k) => k.physical).join(', ')}는 ${p.physical}.${pk.map((k) => k.physical).join(', ')}에 있는 값만 받아요. 없는 ${short(p)}를 가리키는 ${short(c)}가 생기지 않게 막는 것을 참조 무결성이라고 해요.`);
  out.push(`그래서 ${short(c)}를 넣기 전에 ${short(p)}가 있어야 하고, ${short(p)}를 지우기 전에 그것을 가리키는 ${short(c)}를 먼저 지우거나 옮겨야 해요.`);
  if (r.identifying) out.push(`식별 관계예요: 외래키가 ${c.physical}의 기본키에 들어가 있어서, ${short(c)}는 ${short(p)} 없이는 존재할 수 없고 ${short(p)}의 키로 구별돼요.`);
  else out.push(`비식별 관계예요: 외래키가 기본키 밖에 있어서 ${short(c)}는 자기 키로 구별돼요.`);
  return out;
}

// common error messages, with what they mean and what to do
const ERRORS = [
  { re: /ORA-00942|1146|no such table|relation .* does not exist|Invalid object name/i, code: '테이블 없음', cause: '그 이름의 테이블이 없어요. 만들기 전에 썼거나, 이름·대소문자·스키마가 달라요.', fix: 'CREATE TABLE이 먼저 실행됐는지, 따옴표로 감싼 이름의 대소문자가 맞는지 보세요.' },
  { re: /ORA-02291|1452|violates foreign key constraint .*is not present|FOREIGN KEY constraint failed|conflicted with the FOREIGN KEY/i, code: '부모 행 없음 (외래키)', cause: '외래키에 넣은 값이 부모 테이블에 없어요.', fix: '부모 행을 먼저 넣고 자식 행을 넣으세요. INSERT 순서를 부모 → 자식으로 바꾸세요.' },
  { re: /ORA-02292|1451|is still referenced|violates foreign key constraint .* on table|REFERENCE constraint/i, code: '자식 행 있음 (외래키)', cause: '이 행을 가리키는 자식 행이 있어서 지우거나 키를 바꿀 수 없어요.', fix: '자식 행을 먼저 지우거나, 외래키에 ON DELETE CASCADE / SET NULL을 정하세요.' },
  { re: /ORA-00001|1062|duplicate key|UNIQUE constraint failed|Duplicate entry|Violation of (PRIMARY|UNIQUE) KEY/i, code: '값 중복 (기본키·UNIQUE)', cause: '기본키나 UNIQUE 컬럼에 이미 있는 값을 또 넣었어요.', fix: '값을 바꾸거나, 자동 증가 번호가 이미 넣은 값과 겹치지 않는지 보세요.' },
  { re: /ORA-01400|1048|null value in column|NOT NULL constraint failed|Cannot insert the value NULL/i, code: 'NOT NULL 위반', cause: 'NOT NULL 컬럼에 값을 넣지 않았어요.', fix: '그 컬럼에 값을 넣거나 기본값(DEFAULT)을 정하세요.' },
  { re: /ORA-12899|1406|value too long|String or binary data would be truncated/i, code: '값이 너무 김', cause: '컬럼 길이보다 긴 값을 넣었어요. Oracle의 VARCHAR2는 바이트 단위라 한글 한 글자가 3바이트예요.', fix: '컬럼 길이를 늘리거나 VARCHAR2(n CHAR)로 바꾸세요.' },
  { re: /ORA-02290|3819|violates check constraint|CHECK constraint failed|conflicted with the CHECK/i, code: 'CHECK 위반', cause: 'CHECK 조건에 맞지 않는 값을 넣었어요.', fix: '조건(예: IN 목록, 범위)에 맞는 값인지 보세요.' },
  { re: /ORA-00904|1054|column .* does not exist|no such column|Invalid column name/i, code: '컬럼 없음', cause: '그 이름의 컬럼이 없어요. 오타, 별칭, 대소문자를 보세요.', fix: 'SELECT의 테이블 별칭과 컬럼 이름이 ERD와 같은지 보세요.' },
  { re: /ORA-00955|1050|already exists/i, code: '이미 있음', cause: '같은 이름의 테이블·제약조건·인덱스가 이미 있어요.', fix: '이름을 바꾸거나, 스크립트를 다시 돌릴 때는 먼저 DROP 하세요.' },
  { re: /ORA-02264|ORA-02261|constraint .* already exists|Duplicate foreign key constraint name|1826/i, code: '제약조건 이름 중복', cause: '같은 이름의 제약조건이 이미 있어요.', fix: '제약조건 이름을 겹치지 않게 바꾸세요. 내보내기의 이름 자동 짓기를 쓰면 겹치지 않아요.' },
  { re: /ORA-02270|1822|there is no unique constraint matching|Failed to add the foreign key constraint/i, code: '외래키 대상이 키가 아님', cause: '외래키가 가리키는 부모 컬럼이 기본키도 UNIQUE도 아니에요.', fix: '부모 쪽 컬럼을 기본키나 UNIQUE로 만드세요.' },
  { re: /ORA-02267|3780|incompatible|are of different types/i, code: '외래키 타입 불일치', cause: '외래키와 부모 키의 타입·길이가 달라요.', fix: '참조키 맞추기로 외래키 타입을 부모와 같게 하세요.' },
  { re: /ORA-02449|unique\/primary keys in table referenced by foreign keys|cannot drop table .* because other objects depend/i, code: '참조 중인 테이블 삭제', cause: '다른 테이블이 이 테이블을 가리키고 있어 지울 수 없어요.', fix: '자식 테이블을 먼저 지우거나, Oracle은 DROP TABLE ... CASCADE CONSTRAINTS를 쓰세요.' },
  { re: /ORA-01408|Duplicate key name/i, code: '같은 컬럼의 인덱스 중복', cause: '같은 컬럼 목록에 인덱스가 이미 있어요 (기본키·UNIQUE도 인덱스예요).', fix: '그 인덱스는 빼세요.' },
  { re: /ORA-00907|ORA-00933|ORA-00936|1064|syntax error|near ".*": syntax error|Incorrect syntax/i, code: '문법 오류', cause: '괄호, 쉼표, 예약어 위치가 맞지 않아요. 다른 DBMS 문법을 썼을 수도 있어요.', fix: '오류 위치 앞뒤의 괄호와 쉼표를 보고, 내보내기에서 지금 쓰는 DBMS를 골랐는지 확인하세요.' },
  { re: /ORA-00903|ORA-00904.*invalid identifier|reserved/i, code: '예약어 이름', cause: 'USER, ORDER 같은 예약어를 테이블·컬럼 이름으로 썼어요.', fix: '이름을 바꾸세요 (예: ORDER → ORDERS).' },
  { re: /ORA-01722|invalid input syntax for type|Incorrect integer value|Conversion failed/i, code: '숫자 변환 실패', cause: '숫자 컬럼에 숫자가 아닌 값을 넣었어요.', fix: '값의 따옴표와 형식을 보세요.' },
  { re: /ORA-01843|ORA-01861|invalid input syntax for type (date|timestamp)|Incorrect (date|datetime) value/i, code: '날짜 형식 오류', cause: '날짜 문자열 형식이 DB 설정과 달라요.', fix: "Oracle은 TO_DATE('2024-01-31', 'YYYY-MM-DD')처럼 형식을 적어 주세요." },
];
export function explainError(d, message) {
  const msg = String(message || '').trim();
  if (!msg) return null;
  const hit = ERRORS.find((e) => e.re.test(msg));
  const related = [];
  for (const t of d.tables) {
    if (new RegExp(`\\b${t.physical}\\b`, 'i').test(msg)) related.push(t.physical);
    for (const c of t.columns) if (c.physical.length > 2 && new RegExp(`\\b${c.physical}\\b`, 'i').test(msg) && !related.includes(`${t.physical}.${c.physical}`)) related.push(`${t.physical}.${c.physical}`);
  }
  for (const r of d.relations) if (r.name && new RegExp(`\\b${r.name}\\b`, 'i').test(msg)) {
    const p = d.tables.find((t) => t.id === r.from), c = d.tables.find((t) => t.id === r.to);
    related.push(`관계 ${r.name}: ${p?.physical} → ${c?.physical}`);
  }
  return hit ? { kind: hit.code, cause: hit.cause, fix: hit.fix, related: related.slice(0, 8) }
    : { kind: '알 수 없는 오류', cause: '목록에 없는 오류예요.', fix: '오류 번호(ORA-xxxxx, 숫자 코드)로 검색하거나, AI에 이 메시지와 ERD를 함께 보여 주세요.', related: related.slice(0, 8) };
}
