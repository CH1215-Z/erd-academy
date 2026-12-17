// Table constraints beyond the column flags: CHECK conditions, UNIQUE over several columns and
// indexes, plus the names every constraint gets in SQL. Shared by the editor, the SQL export and
// import, the checks and the MCP server, so all of them name things the same way.
//
// On a table (each list is left out when empty, so older diagrams stay as they were):
//   checks:  [{ id, name, expr }]                       expr is SQL, e.g. "is_active IN ('Y', 'N')"
//   uniques: [{ id, name, cols: [columnId, ...] }]      columns in key order
//   indexes: [{ id, name, unique, cols: [{ id: columnId, desc }], expr }]  expr: a function-based index
// On a relation: name, the FOREIGN KEY constraint's own name ('' = made from the child's columns).

export const NAME_MAX = { oracle: 128, postgresql: 63, mysql: 64, mssql: 128, sqlite: 128 };
// Oracle before 12.2 allowed 30 characters; the checks mention it.
export const ORACLE_OLD_MAX = 30;

const rid = (p) => p + Math.random().toString(36).slice(2, 10);
const arr = (v) => (Array.isArray(v) ? v : []);

function hash4(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36).toUpperCase().padStart(4, '0').slice(-4);
}

// a name cut to the DBMS limit; what was cut is replaced by a short hash so two long names stay apart
export function fitName(base, max) {
  if (base.length <= max) return base;
  return `${base.slice(0, max - 5).replace(/_+$/, '')}_${hash4(base)}`;
}

// Keep the lists well formed: known columns only, no empty entries. Returns the table.
export function cleanConstraints(t) {
  const ids = new Set(arr(t.columns).map((c) => c.id));
  const checks = arr(t.checks).filter((k) => k && typeof k === 'object')
    .map((k) => ({ id: String(k.id || rid('k')), name: String(k.name || '').trim(), expr: String(k.expr ?? '') }));
  const uniques = arr(t.uniques).filter((u) => u && typeof u === 'object').map((u) => {
    const cols = [...new Set(arr(u.cols).map(String).filter((id) => ids.has(id)))];
    return { id: String(u.id || rid('u')), name: String(u.name || '').trim(), cols };
  }).filter((u) => u.cols.length);
  const indexes = arr(t.indexes).filter((x) => x && typeof x === 'object').map((x) => {
    const seen = new Set();
    const cols = arr(x.cols).map((c) => (typeof c === 'string' ? { id: c } : c))
      .filter((c) => c && ids.has(String(c.id)) && !seen.has(String(c.id)) && seen.add(String(c.id)))
      .map((c) => ({ id: String(c.id), ...(c.desc ? { desc: true } : {}) }));
    const expr = String(x.expr || '').trim();
    return { id: String(x.id || rid('i')), name: String(x.name || '').trim(), unique: !!x.unique, cols: expr ? [] : cols, ...(expr ? { expr } : {}) };
  }).filter((x) => x.cols.length || x.expr);
  for (const [k, v] of [['checks', checks], ['uniques', uniques], ['indexes', indexes]]) {
    if (v.length) t[k] = v; else delete t[k];
  }
  return t;
}

// after a table is copied with new column ids: point the lists at the new columns and drop the
// copied constraint names, which would clash with the original's
export function remapConstraints(t, map) {
  const m = (id) => map[id] || id;
  if (t.checks) t.checks = t.checks.map((k) => ({ ...k, id: rid('k'), name: '' }));
  if (t.uniques) t.uniques = t.uniques.map((u) => ({ ...u, id: rid('u'), name: '', cols: u.cols.map(m) }));
  if (t.indexes) t.indexes = t.indexes.map((x) => ({ ...x, id: rid('i'), name: '', cols: x.cols.map((c) => ({ ...c, id: m(c.id) })) }));
  return t;
}

export const newCheck = (expr = '', name = '') => ({ id: rid('k'), name, expr });
export const newUnique = (cols = [], name = '') => ({ id: rid('u'), name, cols });
export const newIndex = (cols = [], { unique = false, name = '', expr = '' } = {}) => ({ id: rid('i'), name, unique, cols: cols.map((c) => (typeof c === 'string' ? { id: c } : c)), ...(expr ? { expr } : {}) });

// the columns a CHECK condition mentions, in the order they first appear
export function checkColumns(t, expr) {
  const bare = String(expr || '').replace(/'(?:[^']|'')*'/g, ' ');
  const words = bare.match(/[A-Za-z_][\w$#]*/g) || [];
  const out = [];
  for (const w of words) {
    const c = t.columns.find((x) => x.physical.toLowerCase() === w.toLowerCase());
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

const colName = (t, id) => t.columns.find((c) => c.id === id)?.physical;

// Every constraint and index name for one dialect. Names the user set are kept as they are (clashes
// are reported in `problems`); the rest are made from the table and column names and numbered when
// they would clash with anything else in the schema (Oracle and PostgreSQL share one namespace for
// tables, constraints and indexes, so one rule fits all).
export function constraintNames(d, dialect = 'mysql') {
  const max = NAME_MAX[dialect] || 64;
  const used = new Map();
  const problems = [];
  const out = { pk: new Map(), uq: new Map(), unique: new Map(), check: new Map(), fk: new Map(), index: new Map(), problems };
  const tables = arr(d.tables);
  const byId = new Map(tables.map((t) => [t.id, t]));
  for (const t of tables) used.set(String(t.physical).toLowerCase(), `테이블 ${t.physical}`);
  const own = (name, label, table) => {
    const k = name.toLowerCase();
    if (name.length > max) problems.push({ level: 'error', table, message: `${label}의 이름 ${name}이(가) ${max}자를 넘어요.`, code: 'name_too_long' });
    if (used.has(k)) problems.push({ level: 'error', table, message: `${label}의 이름 ${name}이(가) ${used.get(k)}와(과) 같아요. 제약조건과 인덱스 이름은 겹치면 안 돼요.`, code: 'name_duplicate' });
    else used.set(k, label);
    return name;
  };
  const take = (base, label) => {
    let n = fitName(base, max);
    for (let i = 2; used.has(n.toLowerCase()); i++) n = fitName(`${base}_${i}`, max);
    used.set(n.toLowerCase(), label);
    return n;
  };
  const relName = (r) => {
    const p = byId.get(r.from), c = byId.get(r.to);
    return `${p?.physical} → ${c?.physical} 관계`;
  };
  // names given by hand first, so a made-up name never takes one of them
  for (const t of tables) {
    for (const u of arr(t.uniques)) if (u.name) out.unique.set(u.id, own(u.name, `${t.physical}의 UNIQUE`, t.physical));
    for (const k of arr(t.checks)) if (k.name) out.check.set(k.id, own(k.name, `${t.physical}의 CHECK`, t.physical));
    for (const x of arr(t.indexes)) if (x.name) out.index.set(x.id, own(x.name, `${t.physical}의 인덱스`, t.physical));
  }
  for (const r of arr(d.relations)) if (r.name) out.fk.set(r.id, own(String(r.name), relName(r), byId.get(r.to)?.physical));
  for (const t of tables) {
    const T = t.physical;
    if (t.columns.some((c) => c.pk)) out.pk.set(t.id, take(`PK_${T}`, `${T}의 기본키`));
    for (const c of t.columns) if (c.uq && !c.pk) out.uq.set(c.id, take(`UQ_${T}_${c.physical}`, `${T}.${c.physical}의 UNIQUE`));
    for (const u of arr(t.uniques)) if (!u.name) out.unique.set(u.id, take(`UQ_${T}_${u.cols.map((id) => colName(t, id)).filter(Boolean).join('_')}`, `${T}의 UNIQUE`));
    arr(t.checks).forEach((k, i) => {
      if (k.name) return;
      const c = checkColumns(t, k.expr)[0];
      out.check.set(k.id, take(`CK_${T}_${c ? c.physical : i + 1}`, `${T}의 CHECK`));
    });
  }
  for (const r of arr(d.relations)) {
    if (r.name) continue;
    const c = byId.get(r.to);
    if (!c) continue;
    const cols = arr(r.cols).map((p) => colName(c, p.child)).filter(Boolean);
    out.fk.set(r.id, take(`FK_${c.physical}_${cols.join('_') || 'REF'}`, relName(r)));
  }
  for (const t of tables) {
    for (const x of arr(t.indexes)) {
      if (x.name) continue;
      const cols = x.expr ? 'EXPR' : x.cols.map((c) => colName(t, c.id)).filter(Boolean).join('_');
      out.index.set(x.id, take(`${x.unique ? 'UX' : 'IDX'}_${t.physical}_${cols}`, `${t.physical}의 인덱스`));
    }
  }
  return out;
}

// Imported constraints name their columns; put them on the new table by column id.
export function attachImported(t, it) {
  const byName = (n) => t.columns.find((c) => c.physical.toLowerCase() === String(n).toLowerCase());
  t.checks = arr(it.checks).filter((k) => String(k.expr || '').trim()).map((k) => newCheck(k.expr, k.name || ''));
  t.uniques = arr(it.uniques).map((u) => newUnique(u.cols.map((n) => byName(n)?.id).filter(Boolean), u.name || ''));
  t.indexes = arr(it.indexes).map((x) => newIndex(x.cols.map((c) => ({ id: byName(c.name)?.id, ...(c.desc ? { desc: true } : {}) })).filter((c) => c.id), { unique: x.unique, name: x.name || '', expr: x.expr || '' }));
  return cleanConstraints(t);
}

// The FOREIGN KEY name to keep from an imported script: not when two keys share it (the old
// FK_<parent>_TO_<child> names did), and not that old made-up form, so the new rule names them.
export function importedFkName(fk, fks) {
  const n = String(fk.name || '');
  if (!n) return '';
  if (fks.filter((x) => String(x.name || '').toLowerCase() === n.toLowerCase()).length > 1) return '';
  if (n.toLowerCase() === `fk_${fk.parent}_to_${fk.child}`.toLowerCase()) return '';
  return n;
}
