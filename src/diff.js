// Two versions of one ERD side by side: what was added, removed and changed, the ALTER script
// that takes a database from the old version to the new one, and putting back one table or one
// column from an older version. Tables and columns are matched by id first (a snapshot keeps the
// ids), then by physical name (an ERD imported again from SQL has new ids).
import { colType } from './render.js';
import { constraintNames, cleanConstraints } from './constraints.js';
import { columnSql, columnDefault, mapType, quoteName as q, sqlString as str, checkFor, exportSql } from './sql.js';

const low = (s) => String(s || '').toLowerCase();
const arr = (x) => (Array.isArray(x) ? x : []);
const tName = (t) => t.physical || t.logical || '?';
const tComment = (t) => t.comment || (t.logical && t.logical !== t.physical ? t.logical : '');
const cComment = (c) => c.comment || (c.logical && c.logical !== c.physical ? c.logical : '');

export const FIELD_KO = {
  physical: '물리명', logical: '논리명', comment: '설명', type: '타입', pk: 'PK', nn: 'NOT NULL', uq: 'UNIQUE', ai: '자동 증가', def: '기본값',
  card: '카디널리티', identifying: '식별 관계', name: '제약조건 이름', cols: '컬럼', expr: '조건', unique: 'UNIQUE 인덱스',
};

// pair up a's and b's items: same id first, then the same key
function pairUp(as, bs, key) {
  const pairs = [], usedB = new Set();
  const byId = new Map(bs.map((x) => [x.id, x]));
  const rest = [];
  for (const a of as) {
    const b = byId.get(a.id);
    if (b) { pairs.push([a, b]); usedB.add(b); } else rest.push(a);
  }
  const left = bs.filter((b) => !usedB.has(b));
  for (const a of rest) {
    const k = key(a);
    const b = k && left.find((x) => !usedB.has(x) && key(x) === k);
    if (b) { pairs.push([a, b]); usedB.add(b); } else pairs.push([a, null]);
  }
  for (const b of bs) if (!usedB.has(b)) pairs.push([null, b]);
  return pairs;
}

function colFields(d, c) {
  return { physical: c.physical, logical: c.logical || '', type: String(colType(d, c) || ''), pk: !!c.pk, nn: !!c.nn, uq: !!c.uq, ai: !!c.ai,
    def: String(c.def || (c.domainId ? ((d.domains || []).find((x) => x.id === c.domainId)?.def || '') : '')), comment: c.comment || '' };
}
function changes(a, b, fields) {
  const out = [];
  for (const f of fields) if (JSON.stringify(a[f]) !== JSON.stringify(b[f])) out.push({ field: f, from: a[f], to: b[f] });
  return out;
}

// ------------------------------------------------------------------ comparing
export function diffErd(A, B) {
  const tables = [], relations = [];
  const tmap = new Map(), cmap = new Map(); // a id -> b id
  const S = { tables_added: 0, tables_removed: 0, tables_changed: 0, columns_added: 0, columns_removed: 0, columns_changed: 0,
    relations_added: 0, relations_removed: 0, relations_changed: 0, constraints_changed: 0 };
  for (const [ta, tb] of pairUp(arr(A.tables), arr(B.tables), (t) => low(t.physical))) {
    if (ta && tb) {
      tmap.set(ta.id, tb.id);
      for (const [ca, cb] of pairUp(arr(ta.columns), arr(tb.columns), (c) => low(c.physical))) if (ca && cb) cmap.set(ca.id, cb.id);
    }
  }
  const colB = (t, id) => t.columns.find((c) => c.id === id);
  for (const [ta, tb] of pairUp(arr(A.tables), arr(B.tables), (t) => low(t.physical))) {
    if (!ta) { S.tables_added++; S.columns_added += tb.columns.length; tables.push({ status: 'added', a: null, b: tb, id: tb.id, name: tName(tb), changes: [], columns: tb.columns.map((c) => ({ status: 'added', a: null, b: c, name: c.physical, changes: [] })), constraints: [] }); continue; }
    if (!tb) { S.tables_removed++; S.columns_removed += ta.columns.length; tables.push({ status: 'removed', a: ta, b: null, id: ta.id, name: tName(ta), changes: [], columns: ta.columns.map((c) => ({ status: 'removed', a: c, b: null, name: c.physical, changes: [] })), constraints: [] }); continue; }
    const tch = changes({ physical: ta.physical, logical: ta.logical || '', comment: ta.comment || '' }, { physical: tb.physical, logical: tb.logical || '', comment: tb.comment || '' }, ['physical', 'logical', 'comment']);
    const columns = [];
    for (const [ca, cb] of pairUp(ta.columns, tb.columns, (c) => low(c.physical))) {
      if (!ca) { S.columns_added++; columns.push({ status: 'added', a: null, b: cb, name: cb.physical, changes: [] }); continue; }
      if (!cb) { S.columns_removed++; columns.push({ status: 'removed', a: ca, b: null, name: ca.physical, changes: [] }); continue; }
      const ch = changes(colFields(A, ca), colFields(B, cb), ['physical', 'logical', 'type', 'pk', 'nn', 'uq', 'ai', 'def', 'comment']);
      if (ch.length) { S.columns_changed++; columns.push({ status: 'changed', a: ca, b: cb, name: cb.physical, changes: ch }); }
    }
    // constraints, in b's column names
    const cn = (t, ids) => ids.map((id) => colB(t, id)?.physical || '?');
    const constraints = [];
    const cons = (kind, as, bs, key, view) => {
      for (const [x, y] of pairUp(as, bs, key)) {
        if (x && y) {
          const ch = changes(view(x, ta), view(y, tb), Object.keys(view(y, tb)));
          if (ch.length) constraints.push({ kind, status: 'changed', a: x, b: y, label: view(y, tb).label || '', changes: ch.filter((c) => c.field !== 'label') });
        } else constraints.push({ kind, status: x ? 'removed' : 'added', a: x, b: y, label: view(x || y, x ? ta : tb).label, changes: [] });
      }
    };
    const pkA = ta.columns.filter((c) => c.pk).map((c) => cmap.get(c.id) || `-${c.id}`).join(','), pkB = tb.columns.filter((c) => c.pk).map((c) => c.id).join(',');
    if (pkA !== pkB) constraints.push({ kind: 'pk', status: !pkA ? 'added' : !pkB ? 'removed' : 'changed', label: `PRIMARY KEY (${tb.columns.filter((c) => c.pk).map((c) => c.physical).join(', ') || '없음'})`,
      changes: [{ field: 'cols', from: ta.columns.filter((c) => c.pk).map((c) => c.physical).join(', '), to: tb.columns.filter((c) => c.pk).map((c) => c.physical).join(', ') }] });
    const ukey = (t) => (u) => u.cols.map((id) => low(colB(t, id)?.physical)).join(',');
    cons('check', arr(ta.checks), arr(tb.checks), (k) => low(k.expr).replace(/\s+/g, ' '), (k) => ({ label: `CHECK (${k.expr})`, name: k.name || '', expr: k.expr }));
    cons('unique', arr(ta.uniques), arr(tb.uniques), (u) => (ta.uniques?.includes(u) ? ukey(ta)(u) : ukey(tb)(u)),
      (u, t) => ({ label: `UNIQUE (${cn(t, u.cols).join(', ')})`, name: u.name || '', cols: cn(t, u.cols).join(', ') }));
    const ikey = (t) => (x) => x.expr ? low(x.expr) : x.cols.map((c) => low(colB(t, c.id)?.physical) + (c.desc ? ' desc' : '')).join(',');
    cons('index', arr(ta.indexes), arr(tb.indexes), (x) => (ta.indexes?.includes(x) ? ikey(ta)(x) : ikey(tb)(x)),
      (x, t) => { const cols = x.expr || x.cols.map((c) => (colB(t, c.id)?.physical || '?') + (c.desc ? ' DESC' : '')).join(', '); return { label: `${x.unique ? 'UNIQUE ' : ''}INDEX (${cols})`, name: x.name || '', cols, unique: !!x.unique }; });
    S.constraints_changed += constraints.length;
    if (tch.length || columns.length || constraints.length) {
      S.tables_changed++;
      tables.push({ status: 'changed', a: ta, b: tb, id: tb.id, name: tName(tb), changes: tch, columns, constraints });
    }
  }
  // relations: by id, then by the tables and the child's columns
  const T = (d, id) => arr(d.tables).find((t) => t.id === id);
  const rView = (d, r) => {
    const p = T(d, r.from), c = T(d, r.to);
    return { label: `${p?.physical || '?'} → ${c?.physical || '?'}`, cols: r.cols.map((x) => c?.columns.find((k) => k.id === x.child)?.physical || '?').join(', '),
      card: r.card || '', identifying: !!r.identifying, name: r.name || '' };
  };
  const rKey = (d) => (r) => { const v = rView(d, r); return low(`${v.label}|${v.cols}`); };
  const relKeyA = rKey(A), relKeyB = rKey(B);
  const aRels = arr(A.relations), bRels = arr(B.relations);
  for (const [ra, rb] of pairUp(aRels, bRels, (r) => (aRels.includes(r) ? relKeyA(r) : relKeyB(r)))) {
    if (ra && rb) {
      const ch = changes(rView(A, ra), rView(B, rb), ['cols', 'card', 'identifying', 'name']);
      if (ch.length) { S.relations_changed++; relations.push({ status: 'changed', a: ra, b: rb, label: rView(B, rb).label, changes: ch }); }
    } else {
      S[ra ? 'relations_removed' : 'relations_added']++;
      relations.push({ status: ra ? 'removed' : 'added', a: ra, b: rb, label: ra ? rView(A, ra).label : rView(B, rb).label, cols: ra ? rView(A, ra).cols : rView(B, rb).cols, changes: [] });
    }
  }
  const order = { removed: 0, changed: 1, added: 2 };
  tables.sort((x, y) => order[x.status] - order[y.status] || x.name.localeCompare(y.name));
  const total = Object.values(S).reduce((s, n) => s + n, 0);
  return { summary: S, total, tables, relations, tmap, cmap };
}

const STAT_KO = { added: '추가', removed: '삭제', changed: '수정' };
const show = (v) => (typeof v === 'boolean' ? (v ? '켜짐' : '꺼짐') : v === '' || v == null ? '(없음)' : String(v));
export const changeText = (ch) => `${FIELD_KO[ch.field] || ch.field} ${show(ch.from)} → ${show(ch.to)}`;

// the summary as the report shows it
export function summaryLines(S) {
  return [
    ['+', '추가된 테이블', S.tables_added], ['-', '삭제된 테이블', S.tables_removed], ['~', '수정된 테이블', S.tables_changed],
    ['+', '추가된 컬럼', S.columns_added], ['-', '삭제된 컬럼', S.columns_removed], ['~', '수정된 컬럼', S.columns_changed],
    ['+', '추가된 관계', S.relations_added], ['-', '삭제된 관계', S.relations_removed], ['~', '수정된 관계', S.relations_changed],
    ['~', '변경된 제약조건', S.constraints_changed],
  ];
}

// plain JSON for the AI connection
export function diffJson(x) {
  const col = (c) => ({ column: c.name, change: STAT_KO[c.status], ...(c.status === 'changed' ? { details: c.changes.map(changeText) } : { type: (c.a || c.b).type || '' }) });
  return {
    summary: Object.fromEntries(summaryLines(x.summary).map(([, k, n]) => [k, n])),
    tables: x.tables.map((t) => ({ table: t.name, change: STAT_KO[t.status],
      ...(t.changes.length ? { details: t.changes.map(changeText) } : {}),
      ...(t.status === 'changed' && t.columns.length ? { columns: t.columns.map(col) } : {}),
      ...(t.constraints.length ? { constraints: t.constraints.map((k) => ({ constraint: k.label, change: STAT_KO[k.status], ...(k.changes.length && k.status === 'changed' ? { details: k.changes.map(changeText) } : {}) })) } : {}) })),
    relations: x.relations.map((r) => ({ relation: r.label, change: STAT_KO[r.status], ...(r.cols ? { columns: r.cols } : {}), ...(r.changes.length ? { details: r.changes.map(changeText) } : {}) })),
  };
}

// ------------------------------------------------------------------ the ALTER script
export function alterSql(A, B, dialect = 'mysql', x = diffErd(A, B)) {
  const NA = constraintNames(A, dialect), NB = constraintNames(B, dialect);
  const { tmap, cmap } = x;
  const TA = (id) => A.tables.find((t) => t.id === id), TB = (id) => B.tables.find((t) => t.id === id);
  const qa = (n) => q(n, dialect);
  const head = { mysql: 'MySQL / MariaDB', postgresql: 'PostgreSQL', oracle: 'Oracle', mssql: 'SQL Server', sqlite: 'SQLite' }[dialect];
  const drops = [], renames = [], creates = [], cols = [], adds = [], fks = [], idx = [], cmts = [], notes = [], warns = [];
  const sqlite = dialect === 'sqlite', mysql = dialect === 'mysql';
  const added = new Set(x.tables.filter((t) => t.status === 'added').map((t) => t.id));
  const typeChanged = new Set(); // b column ids whose type changes: keys on them are rebuilt
  for (const t of x.tables) for (const c of t.columns) if (c.status === 'changed' && c.changes.some((k) => k.field === 'type')) typeChanged.add(c.b.id);

  // every key, index and constraint as one comparable line in b's ids; a's are translated
  const keyOf = { a: (id) => cmap.get(id) || `a:${id}`, b: (id) => id };
  const tk = { a: (id) => tmap.get(id) || `a:${id}`, b: (id) => id };
  const items = (D, N, side) => {
    const out = [];
    for (const t of D.tables) {
      const pk = t.columns.filter((c) => c.pk);
      if (pk.length) out.push({ kind: 'pk', t, name: N.pk.get(t.id), key: `pk|${tk[side](t.id)}|${pk.map((c) => keyOf[side](c.id)).join(',')}`, cols: pk });
      for (const c of t.columns) if (c.uq && !c.pk) out.push({ kind: 'unique', t, name: N.uq.get(c.id), key: `uq|${tk[side](t.id)}|${keyOf[side](c.id)}`, cols: [c] });
      for (const u of arr(t.uniques)) { const cs = u.cols.map((id) => t.columns.find((c) => c.id === id)).filter(Boolean); if (cs.length) out.push({ kind: 'unique', t, name: N.unique.get(u.id), key: `uq|${tk[side](t.id)}|${cs.map((c) => keyOf[side](c.id)).join(',')}`, cols: cs }); }
      for (const k of arr(t.checks)) if (String(k.expr || '').trim()) out.push({ kind: 'check', t, name: N.check.get(k.id), key: `ck|${tk[side](t.id)}|${low(k.expr).replace(/\s+/g, ' ')}`, expr: k.expr });
      for (const i of arr(t.indexes)) {
        const cs = i.cols.map((p) => ({ c: t.columns.find((c) => c.id === p.id), desc: p.desc })).filter((p) => p.c);
        if (!cs.length && !i.expr) continue;
        out.push({ kind: 'index', t, name: N.index.get(i.id), unique: !!i.unique, expr: i.expr, cols: cs,
          key: `ix|${tk[side](t.id)}|${i.expr ? low(i.expr) : cs.map((p) => keyOf[side](p.c.id) + (p.desc ? ' desc' : '')).join(',')}|${i.unique}` });
      }
    }
    for (const r of D.relations) {
      const p = D.tables.find((t) => t.id === r.from), c = D.tables.find((t) => t.id === r.to);
      if (!p || !c || !r.cols.length) continue;
      const pc = r.cols.map((y) => p.columns.find((k) => k.id === y.parent)), cc = r.cols.map((y) => c.columns.find((k) => k.id === y.child));
      if (pc.some((k) => !k) || cc.some((k) => !k)) continue;
      out.push({ kind: 'fk', t: c, parent: p, name: N.fk.get(r.id), pc, cc,
        key: `fk|${tk[side](c.id)}|${cc.map((k) => keyOf[side](k.id)).join(',')}|${tk[side](p.id)}|${pc.map((k) => keyOf[side](k.id)).join(',')}` });
    }
    return out;
  };
  const ia = items(A, NA, 'a'), ib = items(B, NB, 'b');
  const pkRebuilt = new Set(ib.filter((i) => i.kind === 'pk' && !ia.some((y) => y.key === i.key)).map((i) => i.t.id));
  for (const i of ia) if (i.kind === 'pk' && !ib.some((y) => y.key === i.key) && tmap.has(i.t.id)) pkRebuilt.add(tmap.get(i.t.id));
  // a key over a column whose type changes, or to a primary key that is rebuilt, goes and comes back
  const forced = (i, side) => {
    const id = (c) => (side === 'a' ? cmap.get(c.id) : c.id);
    if (i.kind === 'fk') return [...i.pc, ...i.cc].some((c) => typeChanged.has(id(c))) || pkRebuilt.has(side === 'a' ? tmap.get(i.parent.id) : i.parent.id);
    return mysql && (i.cols || []).some((p) => typeChanged.has(id(p.c || p)));
  };
  const renamed = [];
  const canRename = (i) => (dialect === 'oracle' || dialect === 'postgresql' || dialect === 'mssql') || (mysql && (i.kind === 'index' || i.kind === 'unique' || i.kind === 'pk')) || sqlite;
  const nameOk = (i, j) => i.name === j.name || canRename(j);
  const keysB = new Set(ib.filter((i) => !forced(i, 'b') && ia.some((j) => j.key === i.key && nameOk(j, i))).map((i) => i.key));
  const keysA = new Set(ia.filter((i) => !forced(i, 'a') && keysB.has(i.key)).map((i) => i.key));
  for (const j of ib) {
    const i = keysB.has(j.key) && ia.find((y) => y.key === j.key);
    if (!i || i.name === j.name || sqlite || (mysql && j.kind === 'pk')) continue;
    const t = qa(j.t.physical);
    if (j.kind === 'index') renamed.push(mysql ? `ALTER TABLE ${t} RENAME INDEX ${qa(i.name)} TO ${qa(j.name)};` : dialect === 'mssql' ? `EXEC sp_rename ${str(`${j.t.physical}.${i.name}`)}, ${str(j.name)}, 'INDEX';` : `ALTER INDEX ${qa(i.name)} RENAME TO ${qa(j.name)};`);
    else if (mysql) renamed.push(`ALTER TABLE ${t} RENAME INDEX ${qa(i.name)} TO ${qa(j.name)};`);
    else if (dialect === 'mssql') renamed.push(`EXEC sp_rename ${str(i.name)}, ${str(j.name)}, 'OBJECT';`);
    else renamed.push(`ALTER TABLE ${t} RENAME CONSTRAINT ${qa(i.name)} TO ${qa(j.name)};`);
  }
  const goneTable = (t) => !tmap.has(t.id);
  // ---- drops (old names), keys first
  const dropOrder = { fk: 0, index: 1, unique: 2, check: 3, pk: 4 };
  for (const i of ia.filter((y) => !keysB.has(y.key)).sort((a, b) => dropOrder[a.kind] - dropOrder[b.kind])) {
    if (goneTable(i.t)) continue; // goes with its table
    const t = qa(i.t.physical);
    if (sqlite && i.kind !== 'index') { notes.push(`${i.t.physical}의 ${i.name} 지우기 — SQLite는 제약조건을 따로 지울 수 없어요. 테이블을 새로 만들어 옮겨야 해요.`); continue; }
    if (i.kind === 'fk') drops.push(mysql ? `ALTER TABLE ${t} DROP FOREIGN KEY ${qa(i.name)};` : `ALTER TABLE ${t} DROP CONSTRAINT ${qa(i.name)};`);
    else if (i.kind === 'index') drops.push(mysql || dialect === 'mssql' ? `DROP INDEX ${qa(i.name)} ON ${t};` : `DROP INDEX ${qa(i.name)};`);
    else if (i.kind === 'pk') drops.push(mysql ? `ALTER TABLE ${t} DROP PRIMARY KEY;` : `ALTER TABLE ${t} DROP CONSTRAINT ${qa(i.name)};`);
    else if (i.kind === 'unique') drops.push(mysql ? `ALTER TABLE ${t} DROP INDEX ${qa(i.name)};` : `ALTER TABLE ${t} DROP CONSTRAINT ${qa(i.name)};`);
    else drops.push(mysql ? `ALTER TABLE ${t} DROP CHECK ${qa(i.name)};` : `ALTER TABLE ${t} DROP CONSTRAINT ${qa(i.name)};`);
  }
  // FKs from a table that stays to one that goes were dropped above; the tables themselves now
  for (const t of x.tables.filter((y) => y.status === 'removed')) {
    drops.push(dialect === 'oracle' ? `DROP TABLE ${qa(t.a.physical)} CASCADE CONSTRAINTS;` : `DROP TABLE ${qa(t.a.physical)};`);
    warns.push(`테이블 ${t.a.physical}을(를) 지우면 그 안의 데이터도 모두 사라져요.`);
  }
  // ---- renames
  const renameTable = (from, to) => (dialect === 'mssql' ? `EXEC sp_rename ${str(from)}, ${str(to)};` : mysql ? `RENAME TABLE ${qa(from)} TO ${qa(to)};` : `ALTER TABLE ${qa(from)} RENAME TO ${qa(to)};`);
  const renameCol = (t, from, to) => (dialect === 'mssql' ? `EXEC sp_rename ${str(`${t}.${from}`)}, ${str(to)}, 'COLUMN';` : `ALTER TABLE ${qa(t)} RENAME COLUMN ${qa(from)} TO ${qa(to)};`);
  for (const t of x.tables.filter((y) => y.status === 'changed')) {
    if (t.a.physical !== t.b.physical) renames.push(renameTable(t.a.physical, t.b.physical));
    for (const c of t.columns) if (c.status === 'changed' && c.a.physical !== c.b.physical) renames.push(renameCol(t.b.physical, c.a.physical, c.b.physical));
  }
  renames.push(...renamed);
  // ---- new tables, as the full export writes them (keys to other tables come below)
  if (added.size) {
    const part = exportSql(B, dialect, { only: added, fk: sqlite }).split('\n');
    const body = part.slice(3).join('\n').replace(/\n-- 이 DBMS로는 만들지 않은 것:[\s\S]*$/, '').trim();
    if (body) creates.push(body);
  }
  // ---- columns of the tables that stay
  for (const t of x.tables.filter((y) => y.status === 'changed')) {
    const tb = qa(t.b.physical);
    for (const c of t.columns) {
      if (c.status === 'added') {
        const def = columnSql(B, c.b, dialect);
        cols.push(dialect === 'oracle' ? `ALTER TABLE ${tb} ADD (${def});` : dialect === 'mssql' ? `ALTER TABLE ${tb} ADD ${def};` : `ALTER TABLE ${tb} ADD COLUMN ${def};`);
        if (c.b.nn && !columnDefault(B, c.b, dialect) && !c.b.ai) warns.push(`${t.b.physical}.${c.b.physical}: 이미 행이 있으면 NOT NULL 컬럼 추가가 실패해요. 기본값을 주거나, NULL로 추가해 값을 채운 뒤 NOT NULL로 바꾸세요.`);
        if (c.b.ai && dialect !== 'postgresql') notes.push(`${t.b.physical}.${c.b.physical}: 이미 있는 테이블에 자동 증가 컬럼을 더하는 것은 DBMS마다 제약이 있어요. 실행 결과를 꼭 확인하세요.`);
      } else if (c.status === 'removed') {
        cols.push(`ALTER TABLE ${tb} DROP COLUMN ${qa(c.a.physical)};`);
        warns.push(`${t.b.physical}.${c.a.physical} 컬럼을 지우면 그 데이터가 사라져요.`);
      } else {
        const f = new Set(c.changes.map((k) => k.field));
        const b = c.b, nn = f.has('nn'), ty = f.has('type'), df = f.has('def'), cm = f.has('comment') || f.has('logical');
        if (f.has('ai')) notes.push(`${t.b.physical}.${b.physical}: 자동 증가 설정 변경은 ALTER로 바로 바꾸기 어려워요. 컬럼을 새로 만들어 옮기는 방법을 쓰세요.`);
        if (!(nn || ty || df || (mysql && cm))) continue;
        if (sqlite) { notes.push(`${t.b.physical}.${b.physical}: SQLite는 컬럼의 타입·NOT NULL·기본값을 바꿀 수 없어요. 테이블을 새로 만들어 옮겨야 해요.`); continue; }
        const type = mapType(colType(B, b), dialect), def = columnDefault(B, b, dialect);
        if (mysql) cols.push(`ALTER TABLE ${tb} MODIFY COLUMN ${columnSql(B, b, dialect)};`);
        else if (dialect === 'oracle') {
          const parts = [qa(b.physical)];
          if (ty) parts.push(type);
          if (df) parts.push(`DEFAULT ${def || 'NULL'}`);
          if (nn) parts.push(b.nn ? 'NOT NULL' : 'NULL');
          cols.push(`ALTER TABLE ${tb} MODIFY (${parts.join(' ')});`);
        } else if (dialect === 'postgresql') {
          const parts = [];
          if (ty) parts.push(`ALTER COLUMN ${qa(b.physical)} TYPE ${type}`);
          if (nn) parts.push(`ALTER COLUMN ${qa(b.physical)} ${b.nn ? 'SET' : 'DROP'} NOT NULL`);
          if (df) parts.push(def ? `ALTER COLUMN ${qa(b.physical)} SET DEFAULT ${def}` : `ALTER COLUMN ${qa(b.physical)} DROP DEFAULT`);
          cols.push(`ALTER TABLE ${tb}\n  ${parts.join(',\n  ')};`);
        } else if (dialect === 'mssql') {
          if (ty || nn) cols.push(`ALTER TABLE ${tb} ALTER COLUMN ${qa(b.physical)} ${type}${b.nn ? ' NOT NULL' : ' NULL'};`);
          if (df) {
            if (def) cols.push(`ALTER TABLE ${tb} ADD DEFAULT ${def} FOR ${qa(b.physical)};`);
            if (c.a.def || c.a.domainId) notes.push(`${t.b.physical}.${b.physical}: SQL Server는 기존 기본값 제약조건을 이름으로 먼저 지워야 해요 (sp_help ${t.b.physical}로 이름 확인).`);
          }
        }
        if (ty) {
          const from = String(c.changes.find((k) => k.field === 'type').from), to = String(colType(B, b));
          const n = (s) => Number((/\((\d+)/.exec(s) || [])[1] || 0);
          if (low(from).replace(/\(.*/, '') !== low(to).replace(/\(.*/, '') || n(to) < n(from)) warns.push(`${t.b.physical}.${b.physical}: 타입 ${from} → ${to}. 지금 들어 있는 값이 새 타입에 맞지 않으면 실패하거나 잘려요.`);
        }
        if (nn && b.nn) warns.push(`${t.b.physical}.${b.physical}: NULL인 행이 있으면 NOT NULL로 바꾸지 못해요. 먼저 값을 채우세요.`);
      }
    }
  }
  // ---- new keys and constraints (new names)
  for (const i of ib.filter((y) => !keysA.has(y.key))) {
    if (added.has(i.t.id) && i.kind !== 'fk') continue; // written with the table
    if (added.has(i.t.id) && sqlite && added.has(i.parent?.id)) continue;
    const t = qa(i.t.physical), cl = (cs) => cs.map((p) => qa((p.c || p).physical) + (p.desc ? ' DESC' : '')).join(', ');
    if (sqlite && i.kind !== 'index') { notes.push(`${i.t.physical}의 ${i.name} 추가 — SQLite는 이미 있는 테이블에 제약조건을 더할 수 없어요. 테이블을 새로 만들어 옮겨야 해요.`); continue; }
    if (i.kind === 'pk') adds.push(`ALTER TABLE ${t} ADD CONSTRAINT ${qa(i.name)} PRIMARY KEY (${cl(i.cols)});`);
    else if (i.kind === 'unique') adds.push(`ALTER TABLE ${t} ADD CONSTRAINT ${qa(i.name)} UNIQUE (${cl(i.cols)});`);
    else if (i.kind === 'check') {
      const w = checkFor(i.expr, dialect);
      if (w.sql) adds.push(`ALTER TABLE ${t} ADD CONSTRAINT ${qa(i.name)} CHECK (${w.sql});`); else notes.push(`${i.t.physical}의 CHECK (${i.expr}) — ${w.why}`);
    } else if (i.kind === 'fk') fks.push(`ALTER TABLE ${t}\n  ADD CONSTRAINT ${qa(i.name)} FOREIGN KEY (${cl(i.cc)})\n  REFERENCES ${qa(i.parent.physical)} (${cl(i.pc)});`);
    else if (i.expr) {
      if (dialect === 'mssql') { notes.push(`${i.t.physical}의 함수 기반 인덱스 ${i.name} — SQL Server는 계산 열을 만든 뒤 그 열에 인덱스를 걸어야 해요.`); continue; }
      idx.push(`CREATE ${i.unique ? 'UNIQUE ' : ''}INDEX ${qa(i.name)} ON ${t} (${mysql || dialect === 'postgresql' ? `(${i.expr})` : i.expr});`);
    } else idx.push(`CREATE ${i.unique ? 'UNIQUE ' : ''}INDEX ${qa(i.name)} ON ${t} (${cl(i.cols)});`);
  }
  // ---- comments (the logical name stands in for a missing comment, as in the full export)
  if (!sqlite) {
    for (const t of x.tables.filter((y) => y.status === 'changed')) {
      const tb = qa(t.b.physical);
      if (tComment(t.a) !== tComment(t.b)) {
        const v = tComment(t.b);
        if (mysql) cmts.push(`ALTER TABLE ${tb} COMMENT = ${str(v)};`);
        else if (dialect === 'mssql') cmts.push(`EXEC sp_${tComment(t.a) ? (v ? 'update' : 'drop') : 'add'}extendedproperty 'MS_Description'${v ? `, ${str(v)}` : ''}, 'SCHEMA', 'dbo', 'TABLE', ${str(t.b.physical)};`);
        else cmts.push(`COMMENT ON TABLE ${tb} IS ${str(v)};`);
      }
      for (const c of t.columns) {
        const was = c.status === 'changed' ? cComment(c.a) : '', now = c.status === 'removed' ? '' : cComment(c.b);
        if (c.status === 'removed' || was === now || mysql) continue; // MySQL: MODIFY COLUMN carried it
        if (c.status === 'added' && !now) continue;
        if (dialect === 'mssql') cmts.push(`EXEC sp_${was ? (now ? 'update' : 'drop') : 'add'}extendedproperty 'MS_Description'${now ? `, ${str(now)}` : ''}, 'SCHEMA', 'dbo', 'TABLE', ${str(t.b.physical)}, 'COLUMN', ${str(c.b.physical)};`);
        else cmts.push(`COMMENT ON COLUMN ${tb}.${qa(c.b.physical)} IS ${str(now)};`);
      }
    }
  }
  const sec = (title, list) => (list.length ? [`-- ${title}`, ...list, ''] : []);
  const out = [`-- ${A.name || 'ERD'}: 이전 버전 → 새 버전 (${head})`, ''];
  if (!drops.length && !renames.length && !creates.length && !cols.length && !adds.length && !renamed.length && !fks.length && !idx.length && !cmts.length) {
    out.push('-- 데이터베이스에서 바꿀 것이 없어요. (위치·색·메모 같은 화면 정보만 달라요)', '');
  }
  out.push(...sec('1. 지우기 (외래키 → 인덱스 → 제약조건 → 테이블)', drops), ...sec('2. 이름 바꾸기', renames), ...sec('3. 새 테이블', creates),
    ...sec('4. 컬럼 추가·변경·삭제', cols), ...sec('5. 기본키·UNIQUE·CHECK', adds), ...sec('6. 외래키', fks), ...sec('7. 인덱스', idx), ...sec('8. 설명(주석)', cmts));
  if (warns.length) out.push('-- 실행 전에 확인하세요 (데이터가 있을 때):', ...warns.map((w) => `--   ${w}`), '');
  if (notes.length) out.push('-- 이 DBMS에서 ALTER로 할 수 없어 직접 처리해야 하는 것:', ...notes.map((w) => `--   ${w}`), '');
  return out.join('\n');
}

// ------------------------------------------------------------------ putting one part back
// cur is changed in place; snap is the older version. what: { table } or { table, column } with
// ids from diffErd(snap, cur) (a table's id is cur's when it exists there, else snap's).
// Returns lines describing what was done and what else it touched, for the check before.
export function restorePart(cur, snap, what, x = diffErd(snap, cur)) {
  const done = [], impact = [];
  const te = x.tables.find((t) => (t.b?.id || t.a?.id) === what.table || t.a?.id === what.table);
  if (!te) return { done, impact: ['이 테이블은 두 버전에서 같아요.'] };
  const toCur = (id) => x.cmap.get(id) || id;
  const tCur = (id) => x.tmap.get(id) || id;
  const tableOf = (id) => cur.tables.find((t) => t.id === id);
  const known = [...cur.tables, ...snap.tables];
  const nameOf = (id, d) => (d.tables.find((t) => t.id === id) || known.find((t) => t.id === id))?.physical || '?';
  const relLabel = (r, d = cur) => `${nameOf(r.from, d)} → ${nameOf(r.to, d)}`;
  // relations of the old version that touch these columns or this table and are missing now
  const relink = (touches) => {
    for (const r of snap.relations || []) {
      if (!touches(r)) continue;
      const from = tCur(r.from), to = tCur(r.to);
      const p = tableOf(from), c = tableOf(to);
      if (!p || !c) { impact.push(`관계 ${relLabel(r, snap)}는 상대 테이블이 지금 없어서 다시 만들지 않았어요.`); continue; }
      const cols = r.cols.map((y) => ({ parent: toCur(y.parent), child: toCur(y.child) }));
      if (cols.some((y) => !p.columns.some((k) => k.id === y.parent) || !c.columns.some((k) => k.id === y.child))) { impact.push(`관계 ${relLabel(r, snap)}는 그 컬럼이 지금 없어서 다시 만들지 않았어요.`); continue; }
      const same = (y) => y.from === from && y.to === to && JSON.stringify(y.cols.map((k) => k.child)) === JSON.stringify(cols.map((k) => k.child));
      if (cur.relations.some(same)) continue;
      const { name, ...rest } = r;
      const taken = name && cur.relations.some((y) => y.name === name);
      cur.relations.push({ ...rest, id: cur.relations.some((y) => y.id === r.id) ? `${r.id}_r` : r.id, from, to, cols, ...(name && !taken ? { name } : {}) });
      impact.push(`관계 ${relLabel(cur.relations[cur.relations.length - 1])}를 다시 만들어요.`);
    }
  };
  // relations of cur that point at columns that are gone
  const unlink = () => {
    cur.relations = cur.relations.filter((r) => {
      const p = tableOf(r.from), c = tableOf(r.to);
      const ok = p && c && r.cols.every((y) => p.columns.some((k) => k.id === y.parent) && c.columns.some((k) => k.id === y.child));
      if (!ok) impact.push(`관계 ${relLabel(r)}가 없어져요 (${!p || !c ? '테이블' : '컬럼'}이 없어짐).`);
      return ok;
    });
  };
  if (!what.column) {
    if (te.status === 'added') {
      cur.tables = cur.tables.filter((t) => t.id !== te.b.id);
      done.push(`테이블 ${te.b.physical}을(를) 지워요 (이전 버전에 없던 테이블).`);
      unlink();
    } else if (te.status === 'removed') {
      const t = JSON.parse(JSON.stringify(te.a));
      cur.tables.push(t);
      done.push(`테이블 ${t.physical}을(를) 이전 버전대로 다시 만들어요.`);
      relink((r) => r.from === t.id || r.to === t.id);
    } else {
      const old = JSON.parse(JSON.stringify(te.a));
      const now = te.b;
      const ids = {};
      for (const c of old.columns) { ids[c.id] = toCur(c.id); c.id = ids[c.id]; }
      const m = (id) => ids[id] || id;
      for (const u of old.uniques || []) u.cols = u.cols.map(m);
      for (const i of old.indexes || []) i.cols = i.cols.map((p) => ({ ...p, id: m(p.id) }));
      Object.assign(now, { physical: old.physical, logical: old.logical, comment: old.comment, columns: old.columns });
      for (const k of ['checks', 'uniques', 'indexes']) { if (old[k]) now[k] = old[k]; else delete now[k]; }
      cleanConstraints(now);
      done.push(`테이블 ${now.physical}의 이름·컬럼·제약조건을 이전 버전대로 되돌려요 (위치와 색은 그대로).`);
      unlink();
      relink((r) => tCur(r.from) === now.id || tCur(r.to) === now.id);
    }
    return { done, impact };
  }
  const ce = te.columns.find((c) => (c.b?.id || c.a?.id) === what.column || c.a?.id === what.column);
  if (!ce) return { done, impact: ['이 컬럼은 두 버전에서 같아요.'] };
  const t = tableOf(te.b?.id);
  if (!t) return { done, impact: ['테이블이 지금 없어요. 테이블을 먼저 되돌리세요.'] };
  if (ce.status === 'added') {
    t.columns = t.columns.filter((c) => c.id !== ce.b.id);
    done.push(`${t.physical}.${ce.b.physical} 컬럼을 지워요 (이전 버전에 없던 컬럼).`);
    const before = JSON.stringify([t.uniques, t.indexes]);
    cleanConstraints(t);
    if (JSON.stringify([t.uniques, t.indexes]) !== before) impact.push('이 컬럼을 쓰던 UNIQUE·인덱스도 함께 정리돼요.');
    if ((t.checks || []).some((k) => new RegExp(`\\b${ce.b.physical}\\b`, 'i').test(k.expr))) impact.push('이 컬럼을 쓰는 CHECK 조건이 남아 있어요. 확인하세요.');
    unlink();
  } else if (ce.status === 'removed') {
    const c = JSON.parse(JSON.stringify(ce.a));
    const at = Math.min(te.a.columns.findIndex((k) => k.id === c.id), t.columns.length);
    t.columns.splice(at < 0 ? t.columns.length : at, 0, c);
    done.push(`${t.physical}.${c.physical} 컬럼을 이전 버전대로 다시 만들어요.`);
    relink((r) => r.cols.some((y) => y.child === c.id || y.parent === c.id));
  } else {
    const c = t.columns.find((k) => k.id === ce.b.id);
    for (const k of ['physical', 'logical', 'type', 'domainId', 'pk', 'nn', 'uq', 'ai', 'def', 'comment']) { if (k in ce.a) c[k] = ce.a[k]; else delete c[k]; }
    done.push(`${t.physical}.${c.physical} 컬럼의 ${ce.changes.map((k) => FIELD_KO[k.field] || k.field).join(', ')}을(를) 이전 값으로 되돌려요.`);
    if (ce.changes.some((k) => k.field === 'type' || k.field === 'pk')) {
      const linked = cur.relations.filter((r) => r.cols.some((y) => y.parent === c.id || y.child === c.id));
      for (const r of linked) impact.push(`관계 ${relLabel(r)}의 ${ce.changes.some((k) => k.field === 'pk') ? '키 구성' : '타입'}이 맞는지 확인하세요.`);
    }
  }
  return { done, impact };
}
