// SQL DDL export (MySQL, PostgreSQL, Oracle) and import (CREATE TABLE / ALTER TABLE ... FOREIGN KEY / COMMENT ON).
import { colType } from './render.js';
import { constraintNames } from './constraints.js';

const RESERVED = new Set(['user', 'order', 'group', 'table', 'select', 'from', 'where', 'comment', 'date', 'level', 'size', 'number', 'desc', 'key', 'index', 'role', 'file', 'session', 'resource', 'access', 'mode', 'uid']);

function q(name, dialect) {
  const simple = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
  if (dialect === 'mysql') return '`' + name.replace(/`/g, '``') + '`';
  if (dialect === 'mssql') return '[' + name.replace(/]/g, ']]') + ']';
  if (!simple || RESERVED.has(name.toLowerCase())) return '"' + name.replace(/"/g, '""') + '"';
  return name;
}

const str = (s) => "'" + String(s).replace(/'/g, "''") + "'";

export function mapType(rawType, dialect) {
  const t = String(rawType || 'VARCHAR(255)').trim();
  const m = t.match(/^([A-Za-z][A-Za-z0-9_ ]*?)\s*(\(([^)]*)\))?\s*(unsigned)?$/i);
  if (!m) return t;
  const base = m[1].trim().toUpperCase();
  const args = m[3];
  const withArgs = (b) => (args ? `${b}(${args})` : b);
  // Oracle NUMBER(p) with no decimals is an integer elsewhere; identity / AUTO_INCREMENT keys
  // need an integer type, and the foreign keys copying them must match it
  const ip = base === 'NUMBER' && args && /^\s*(\d+)\s*(,\s*0\s*)?$/.exec(args);
  if (ip && +ip[1] <= 19 && dialect !== 'oracle' && dialect !== 'sqlite') {
    const n = +ip[1];
    return n <= 4 ? 'SMALLINT' : n <= 9 ? (dialect === 'postgresql' ? 'INTEGER' : 'INT') : 'BIGINT';
  }
  if (dialect === 'mysql') {
    if (base === 'VARCHAR2' || base === 'NVARCHAR2') return `VARCHAR(${args || 255})`;
    if (base === 'NUMBER') return args ? `DECIMAL(${args})` : 'DECIMAL(38)';
    if (base === 'CLOB') return 'LONGTEXT';
    if (base === 'SERIAL') return 'BIGINT';
    if (base === 'TIMESTAMP' || base === 'TIMESTAMPTZ') return 'DATETIME';
    if (base === 'BOOL') return 'BOOLEAN';
    return t.toUpperCase().replace(/\s+UNSIGNED$/, ' UNSIGNED');
  }
  if (dialect === 'mssql') {
    switch (base) {
      case 'BOOLEAN': case 'BOOL': return 'BIT';
      case 'MEDIUMINT': case 'INTEGER': return 'INT';
      case 'VARCHAR': case 'VARCHAR2': case 'NVARCHAR2': case 'NVARCHAR': return `NVARCHAR(${args || 255})`;
      case 'CHAR': return withArgs('NCHAR');
      case 'TEXT': case 'LONGTEXT': case 'MEDIUMTEXT': case 'TINYTEXT': case 'CLOB': case 'JSON': case 'JSONB': return 'NVARCHAR(MAX)';
      case 'DATETIME': case 'TIMESTAMP': case 'TIMESTAMPTZ': return 'DATETIME2';
      case 'DOUBLE': case 'DOUBLE PRECISION': return 'FLOAT';
      case 'FLOAT': case 'REAL': return 'REAL';
      case 'BLOB': case 'LONGBLOB': case 'BYTEA': return 'VARBINARY(MAX)';
      case 'NUMBER': return args ? `DECIMAL(${args})` : 'DECIMAL(38)';
      case 'SERIAL': return 'INT';
      case 'BIGSERIAL': return 'BIGINT';
      case 'ENUM': return 'NVARCHAR(50)';
      default: return withArgs(base);
    }
  }
  if (dialect === 'sqlite') {
    if (/INT|SERIAL|BOOL|BIT/.test(base)) return 'INTEGER';
    if (/CHAR|TEXT|CLOB|JSON|ENUM|DATE|TIME|UUID/.test(base)) return 'TEXT';
    if (/DOUBLE|FLOAT|REAL/.test(base)) return 'REAL';
    if (/BLOB|BYTEA|BINARY/.test(base)) return 'BLOB';
    return 'NUMERIC';
  }
  if (dialect === 'postgresql') {
    switch (base) {
      case 'TINYINT': return 'SMALLINT';
      case 'MEDIUMINT': case 'INT': case 'INTEGER': return 'INTEGER';
      case 'BIGINT': return 'BIGINT';
      case 'DATETIME': return 'TIMESTAMP';
      case 'DOUBLE': return 'DOUBLE PRECISION';
      case 'FLOAT': return 'REAL';
      case 'LONGTEXT': case 'MEDIUMTEXT': case 'TINYTEXT': case 'CLOB': return 'TEXT';
      case 'BLOB': case 'LONGBLOB': return 'BYTEA';
      case 'BIT': return args === '1' || !args ? 'BOOLEAN' : `BIT(${args})`;
      case 'VARCHAR2': case 'NVARCHAR2': return `VARCHAR(${args || 255})`;
      case 'NUMBER': return args ? `NUMERIC(${args})` : 'NUMERIC';
      case 'ENUM': return 'VARCHAR(50)';
      default: return withArgs(base);
    }
  }
  // oracle
  switch (base) {
    case 'VARCHAR': case 'NVARCHAR': return `VARCHAR2(${args || 255})`;
    case 'CHAR': return withArgs('CHAR');
    case 'TINYINT': return 'NUMBER(3)';
    case 'SMALLINT': return 'NUMBER(5)';
    case 'MEDIUMINT': case 'INT': case 'INTEGER': return 'NUMBER(10)';
    case 'BIGINT': case 'SERIAL': case 'BIGSERIAL': return 'NUMBER(19)';
    case 'DECIMAL': case 'NUMERIC': return args ? `NUMBER(${args})` : 'NUMBER';
    case 'DOUBLE': case 'DOUBLE PRECISION': return 'BINARY_DOUBLE';
    case 'FLOAT': case 'REAL': return 'BINARY_FLOAT';
    case 'BOOLEAN': case 'BOOL': return 'NUMBER(1)';
    case 'BIT': return 'NUMBER(1)';
    case 'DATETIME': case 'TIMESTAMP': return 'TIMESTAMP';
    case 'TEXT': case 'LONGTEXT': case 'MEDIUMTEXT': case 'TINYTEXT': return 'CLOB';
    case 'BLOB': case 'LONGBLOB': case 'BYTEA': return 'BLOB';
    case 'JSON': case 'JSONB': return 'CLOB';
    default: return withArgs(base);
  }
}

function mapDefault(def, dialect) {
  if (def == null || def === '') return '';
  let v = String(def).trim();
  const up = v.toUpperCase();
  if (dialect === 'mssql' || dialect === 'sqlite') {
    if (up === 'TRUE') return '1';
    if (up === 'FALSE') return '0';
    if (up === 'NOW()' || up === 'SYSDATE' || up === 'SYSTIMESTAMP') return dialect === 'mssql' ? 'GETDATE()' : 'CURRENT_TIMESTAMP';
  }
  // Oracle's SYSDATE is not a column default elsewhere
  if ((dialect === 'mysql' || dialect === 'postgresql') && (up === 'SYSDATE' || up === 'SYSTIMESTAMP')) return 'CURRENT_TIMESTAMP';
  if (dialect === 'oracle') {
    if (up === 'TRUE') return '1';
    if (up === 'FALSE') return '0';
    if (up === 'NOW()' || up === 'CURRENT_TIMESTAMP') return 'CURRENT_TIMESTAMP';
  }
  if (/^(CURRENT_TIMESTAMP|CURRENT_DATE|NULL|TRUE|FALSE|NOW\(\)|SYSDATE|SYSTIMESTAMP)$/i.test(v)) return up;
  if (/^-?\d+(\.\d+)?$/.test(v)) return v;
  if (/^'.*'$/.test(v)) return v;
  if (/\(.*\)$/.test(v)) return v;
  return str(v);
}

// one column as CREATE TABLE writes it (also ALTER TABLE ... ADD / MODIFY)
export function columnSql(d, c, dialect, { comments = true, logicalAsComment = true, inlinePk = false } = {}) {
  const cComment = c.comment || (logicalAsComment && c.logical && c.logical !== c.physical ? c.logical : '');
  let line = `${q(c.physical, dialect)} ${mapType(colType(d, c), dialect)}`;
  if (c.ai) {
    if (dialect === 'mysql') line += ' NOT NULL AUTO_INCREMENT';
    else if (dialect === 'mssql') line += ' IDENTITY(1,1)';
    else if (dialect === 'sqlite') { if (inlinePk) line = `${q(c.physical, dialect)} INTEGER PRIMARY KEY AUTOINCREMENT`; }
    else line += ' GENERATED BY DEFAULT AS IDENTITY';
  }
  const def = columnDefault(d, c, dialect);
  if (def && !c.ai) line += ` DEFAULT ${def}`;
  if (c.nn && !(c.ai && dialect === 'mysql') && !(inlinePk && c.ai)) line += ' NOT NULL';
  if (dialect !== 'mysql' && dialect !== 'sqlite' && c.ai && !c.nn) line += ' NOT NULL';
  if (comments && dialect === 'mysql' && cComment) line += ` COMMENT ${str(cComment)}`;
  return line;
}

// the default a column gets in this DBMS (its own, or its domain's)
export function columnDefault(d, c, dialect) {
  let def = mapDefault(c.def || (c.domainId ? ((d.domains || []).find((x) => x.id === c.domainId)?.def || '') : ''), dialect);
  // a DATE column (Oracle-style DATE DEFAULT SYSDATE) takes today's date in MySQL 8 / PostgreSQL
  if (/^DATE$/i.test(mapType(colType(d, c), dialect)) && /^(CURRENT_TIMESTAMP|NOW\(\))$/.test(def)) {
    if (dialect === 'mysql') def = '(CURRENT_DATE)';
    else if (dialect === 'postgresql') def = 'CURRENT_DATE';
  }
  return def;
}
export const quoteName = q;
export const sqlString = str;

export function exportSql(d, dialect = 'mysql', opts = {}) {
  const { drop = false, comments = true, logicalAsComment = true, pkConstraint = true, fk = true, fkNon = true, only = null } = opts;
  // names come from the whole diagram, so a partial export names things as the full one does
  const N = constraintNames(d, dialect);
  if (only && only.size) {
    d = { ...d, tables: d.tables.filter((t) => only.has(t.id)) };
    d.relations = d.relations.filter((r) => only.has(r.from) && only.has(r.to));
  }
  const relOk = (r) => fk && (fkNon || r.identifying);
  const out = [];
  const tbl = (t) => q(t.physical, dialect);
  const col = (c) => q(c.physical, dialect);
  const tComment = (t) => t.comment || (logicalAsComment && t.logical && t.logical !== t.physical ? t.logical : '');
  const cComment = (c) => c.comment || (logicalAsComment && c.logical && c.logical !== c.physical ? c.logical : '');
  const head = { mysql: 'MySQL / MariaDB', postgresql: 'PostgreSQL', oracle: 'Oracle', mssql: 'SQL Server', sqlite: 'SQLite' }[dialect];
  const fkOf = (r) => {
    const parent = d.tables.find((t) => t.id === r.from);
    const child = d.tables.find((t) => t.id === r.to);
    if (!parent || !child || !r.cols.length) return null;
    const pc = r.cols.map((p) => parent.columns.find((c) => c.id === p.parent)).filter(Boolean);
    const cc = r.cols.map((p) => child.columns.find((c) => c.id === p.child)).filter(Boolean);
    if (!pc.length || pc.length !== cc.length) return null;
    return { parent, child, pc, cc, name: N.fk.get(r.id) };
  };
  const notes = []; // what could not be written for this DBMS, listed at the end
  const commentsOut = [];
  out.push(`-- ${d.name} (${head})`, `-- generated ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`, '');

  if (drop) {
    for (const t of [...d.tables].reverse()) {
      if (dialect === 'oracle') out.push(`DROP TABLE ${tbl(t)} CASCADE CONSTRAINTS;`);
      else if (dialect === 'mssql' || dialect === 'sqlite') out.push(`DROP TABLE IF EXISTS ${tbl(t)};`);
      else out.push(`DROP TABLE IF EXISTS ${tbl(t)}${dialect === 'postgresql' ? ' CASCADE' : ''};`);
    }
    out.push('');
  }

  if (dialect === 'sqlite') out.push('PRAGMA foreign_keys = ON;', '');
  for (const t of d.tables) {
    const lines = [];
    const pk = t.columns.filter((c) => c.pk);
    // SQLite: a single auto-increment key must be written inline as INTEGER PRIMARY KEY
    const inlinePk = dialect === 'sqlite' && pk.length === 1 && pk[0].ai;
    for (const c of t.columns) {
      if (dialect === 'sqlite' && comments && cComment(c)) lines.push(`  -- ${cComment(c).replace(/\n/g, ' ')}`);
      lines.push(`  ${columnSql(d, c, dialect, { comments, logicalAsComment, inlinePk })}`);
    }
    if (pk.length && !inlinePk) lines.push(`  ${pkConstraint ? `CONSTRAINT ${q(N.pk.get(t.id), dialect)} ` : ''}PRIMARY KEY (${pk.map(col).join(', ')})`);
    for (const c of t.columns.filter((x) => x.uq && !x.pk)) {
      lines.push(`  CONSTRAINT ${q(N.uq.get(c.id), dialect)} UNIQUE (${col(c)})`);
    }
    for (const u of t.uniques || []) {
      const cs = u.cols.map((id) => t.columns.find((c) => c.id === id)).filter(Boolean);
      if (cs.length) lines.push(`  CONSTRAINT ${q(N.unique.get(u.id), dialect)} UNIQUE (${cs.map(col).join(', ')})`);
    }
    for (const k of t.checks || []) {
      if (!String(k.expr || '').trim()) continue;
      const w = checkFor(k.expr, dialect);
      if (w.sql) lines.push(`  CONSTRAINT ${q(N.check.get(k.id), dialect)} CHECK (${w.sql})`);
      else notes.push(`${t.physical}의 CHECK (${k.expr}) — ${w.why}`);
    }
    if (dialect === 'sqlite') {
      for (const r of d.relations) {
        if (r.to !== t.id || !relOk(r)) continue;
        const f = fkOf(r);
        if (f) lines.push(`  CONSTRAINT ${q(f.name, dialect)} FOREIGN KEY (${f.cc.map(col).join(', ')}) REFERENCES ${tbl(f.parent)} (${f.pc.map(col).join(', ')})`);
      }
    }
    // comment lines must not take a comma
    const body = lines.map((l, i) => (l.startsWith('  --') || i === lines.length - 1 ? l : (lines.slice(i + 1).every((x) => x.startsWith('  --')) ? l : l + ','))).join('\n');
    let stmt = `CREATE TABLE ${tbl(t)} (\n${body}\n)`;
    if (dialect === 'mysql' && comments && tComment(t)) stmt += ` COMMENT ${str(tComment(t))}`;
    out.push(stmt + ';', '');
    if (comments && dialect === 'sqlite' && tComment(t)) out.splice(out.length - 2, 0, `-- ${tComment(t)}`);
    if (comments && dialect === 'mssql') {
      const ext = (v, extra) => `EXEC sp_addextendedproperty 'MS_Description', ${str(v)}, 'SCHEMA', 'dbo', 'TABLE', ${str(t.physical)}${extra};`;
      if (tComment(t)) commentsOut.push(ext(tComment(t), ''));
      for (const c of t.columns) if (cComment(c)) commentsOut.push(ext(cComment(c), `, 'COLUMN', ${str(c.physical)}`));
      if (tComment(t) || t.columns.some(cComment)) commentsOut.push('');
    } else if (comments && dialect !== 'mysql' && dialect !== 'sqlite') {
      if (tComment(t)) commentsOut.push(`COMMENT ON TABLE ${tbl(t)} IS ${str(tComment(t))};`);
      for (const c of t.columns) if (cComment(c)) commentsOut.push(`COMMENT ON COLUMN ${tbl(t)}.${col(c)} IS ${str(cComment(c))};`);
      if (tComment(t) || t.columns.some(cComment)) commentsOut.push('');
    }
  }

  for (const r of d.relations) {
    if (dialect === 'sqlite') break;
    if (!relOk(r)) continue;
    const f = fkOf(r);
    if (!f) continue;
    const { parent, child, pc, cc, name } = f;
    out.push(`ALTER TABLE ${tbl(child)}\n  ADD CONSTRAINT ${q(name, dialect)} FOREIGN KEY (${cc.map(col).join(', ')})\n  REFERENCES ${tbl(parent)} (${pc.map(col).join(', ')});`, '');
  }

  // indexes, after the keys they may repeat; Oracle refuses an index on a column list that is
  // already indexed (ORA-01408), so those are left out there and listed below
  for (const t of d.tables) {
    const keyed = keyLists(t);
    for (const x of t.indexes || []) {
      const name = q(N.index.get(x.id), dialect);
      const head = `CREATE ${x.unique ? 'UNIQUE ' : ''}INDEX ${name} ON ${tbl(t)}`;
      if (x.expr) {
        if (dialect === 'mssql') { notes.push(`${t.physical}의 함수 기반 인덱스 ${N.index.get(x.id)} — SQL Server는 계산 열을 만든 뒤 그 열에 인덱스를 걸어야 해요.`); continue; }
        out.push(`${head} (${dialect === 'mysql' || dialect === 'postgresql' ? `(${x.expr})` : x.expr});`);
        continue;
      }
      const cs = x.cols.map((p) => ({ c: t.columns.find((c) => c.id === p.id), desc: p.desc })).filter((p) => p.c);
      if (!cs.length) continue;
      const k = cs.map((p) => p.c.id + (p.desc ? ' desc' : '')).join(',');
      if (dialect === 'oracle' && keyed.has(k)) { notes.push(`${t.physical}의 인덱스 ${N.index.get(x.id)} — 같은 컬럼 목록에 이미 인덱스(${keyed.get(k)})가 있어요 (ORA-01408).`); continue; }
      keyed.set(k, N.index.get(x.id));
      out.push(`${head} (${cs.map((p) => col(p.c) + (p.desc ? ' DESC' : '')).join(', ')});`);
    }
  }
  if (out[out.length - 1] !== '') out.push('');
  out.push(...commentsOut);
  if (notes.length) out.push('-- 이 DBMS로는 만들지 않은 것:', ...notes.map((n) => `--   ${n}`), '');
  return out.join('\n');

  // column lists that already have an index: the key and the UNIQUE constraints
  function keyLists(t) {
    const m = new Map();
    const pk = t.columns.filter((c) => c.pk);
    if (pk.length) m.set(pk.map((c) => c.id).join(','), N.pk.get(t.id));
    for (const c of t.columns) if (c.uq && !c.pk) m.set(c.id, N.uq.get(c.id));
    for (const u of t.uniques || []) m.set(u.cols.join(','), N.unique.get(u.id));
    return m;
  }
}

// a CHECK condition written for one DBMS: JSON checks differ between them
export function checkFor(expr, dialect) {
  const e = String(expr || '').trim();
  const json = /([\w$#."`\[\]]+)\s+IS\s+JSON\b/gi;
  if (!json.test(e) || dialect === 'oracle') return { sql: e };
  json.lastIndex = 0;
  if (dialect === 'mysql') return { sql: e.replace(json, 'JSON_VALID($1)') };
  if (dialect === 'mssql') return { sql: e.replace(json, 'ISJSON($1) = 1') };
  if (dialect === 'sqlite') return { sql: e.replace(json, 'json_valid($1)') };
  return { sql: '', why: 'PostgreSQL 15 이하에는 IS JSON이 없어요. 컬럼 타입을 JSONB로 하면 저장할 때 검사돼요.' };
}

// ------------------------------------------------------------ import
function stripComments(sql) {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const qch = ch;
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === qch && sql[j + 1] === qch) { j += 2; continue; }
        if (sql[j] === '\\' && qch === "'") { j += 2; continue; }
        if (sql[j] === qch) break;
        j++;
      }
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
    } else if (ch === '#') {
      while (i < sql.length && sql[i] !== '\n') i++;
    } else if (ch === '/' && sql[i + 1] === '*') {
      const e = sql.indexOf('*/', i + 2);
      i = e < 0 ? sql.length : e + 2;
    } else { out += ch; i++; }
  }
  return out;
}

function splitTop(s, sep) {
  const parts = [];
  let depth = 0, cur = '', qch = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (qch) {
      cur += ch;
      if (ch === qch && s[i + 1] === qch) { cur += s[++i]; continue; }
      if (ch === qch) qch = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { qch = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === sep && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

const unq = (n) => {
  n = String(n ?? '').trim();
  if (!n) return '';
  const last = splitTop(n, '.').pop().trim();
  return last.replace(/^[`"[]|[`"\]]$/g, '');
};
const unstr = (s) => s.replace(/^'|'$/g, '').replace(/''/g, "'").replace(/\\'/g, "'");
const nameList = (s) => s.split(',').map((x) => unq(x.replace(/\(\d+\)/, '').replace(/\s+(ASC|DESC)$/i, '')));

// what is inside the parenthesis that opens at or after `from` (null if none closes)
function inParens(s, from = 0) {
  const open = s.indexOf('(', from);
  if (open < 0) return null;
  let depth = 0, quote = '';
  for (let i = open; i < s.length; i++) {
    const ch = s[i];
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return { inner: s.slice(open + 1, i), end: i + 1 };
  }
  return null;
}
// every CHECK (...) in a piece of SQL, with the CONSTRAINT name in front of it if there is one
function checksIn(s) {
  const out = [];
  const re = /(?:CONSTRAINT\s+(\S+)\s+)?CHECK\s*\(/gi;
  let m;
  while ((m = re.exec(s))) {
    const p = inParens(s, m.index + m[0].length - 1);
    if (!p) break;
    out.push({ name: m[1] ? unq(m[1]) : '', expr: p.inner.trim() });
    re.lastIndex = p.end;
  }
  return out;
}
// index columns: a plain list of columns, or else one expression (a function-based index)
function indexParts(body) {
  const parts = splitTop(body, ',').map((x) => x.trim()).filter(Boolean);
  const cols = [];
  for (const part of parts) {
    const m = part.match(/^(`[^`]+`|"[^"]+"|\[[^\]]+\]|[\w$#]+)(?:\s*\(\d+\))?(?:\s+(ASC|DESC))?$/i);
    if (!m) {
      let e = body.trim();
      while (e.startsWith('(') && inParens(e)?.end === e.length) e = inParens(e).inner.trim();
      return { cols: [], expr: e };
    }
    cols.push({ name: unq(m[1]), desc: /^DESC$/i.test(m[2] || '') });
  }
  return { cols, expr: '' };
}

const IDPART = '(?:`[^`]+`|"[^"]+"|\\[[^\\]]+\\]|[\\w$]+)';
const IDENT = `(${IDPART}(?:\\s*\\.\\s*${IDPART}){0,2})`;

export function importSql(sql) {
  // SQL Server scripts separate batches with GO lines
  const text = stripComments(sql).replace(/^\s*GO\s*;?\s*$/gim, ';');
  const stmts = splitTop(text, ';').map((s) => s.trim()).filter(Boolean);
  const tables = [];
  const fks = [];
  const byName = {};
  const warnings = [];
  const findT = (name) => byName[unq(name).toLowerCase()];
  // one column: the column flag; more: a UNIQUE constraint of its own
  const addUnique = (t, ns, cname) => {
    if (ns.length === 1) { const c = t.columns.find((x) => x.physical.toLowerCase() === ns[0].toLowerCase()); if (c) { c.uq = true; return; } }
    if (ns.length) t.uniques.push({ name: cname, cols: ns });
  };

  for (const st of stmts) {
    let m;
    if ((m = st.match(new RegExp(`^CREATE\\s+(?:GLOBAL\\s+TEMPORARY\\s+|TEMPORARY\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${IDENT}\\s*\\(`, 'i')))) {
      const name = unq(m[1]);
      const open = st.indexOf('(', m.index + m[0].length - 1);
      let depth = 0, close = -1;
      for (let i = open; i < st.length; i++) {
        if (st[i] === '(') depth++;
        else if (st[i] === ')') { depth--; if (depth === 0) { close = i; break; } }
      }
      const body = st.slice(open + 1, close);
      const tail = st.slice(close + 1);
      const t = { physical: name, logical: name, comment: '', columns: [], checks: [], uniques: [], indexes: [] };
      const tc = tail.match(/COMMENT\s*=?\s*('(?:[^']|'')*')/i);
      if (tc) { t.comment = unstr(tc[1]); t.logical = t.comment; }
      for (let part of splitTop(body, ',')) {
        part = part.trim();
        let k;
        if ((k = part.match(/^(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*(?:\w+\s*)?\(([^)]*)\)/i))) {
          for (const n of nameList(k[1])) { const c = t.columns.find((x) => x.physical.toLowerCase() === n.toLowerCase()); if (c) { c.pk = true; c.nn = true; } }
        } else if ((k = part.match(new RegExp(`^(?:CONSTRAINT\\s+(\\S+)\\s+)?FOREIGN\\s+KEY\\s*(?:\\S+\\s*)?\\(([^)]*)\\)\\s*REFERENCES\\s+${IDENT}\\s*\\(([^)]*)\\)`, 'i')))) {
          fks.push({ child: name, cols: nameList(k[2]), parent: unq(k[3]), pcols: nameList(k[4]), name: k[1] ? unq(k[1]) : '' });
        } else if ((k = part.match(/^(?:CONSTRAINT\s+(\S+)\s+)?UNIQUE\s*(?:KEY|INDEX)?\s*([^\s(]+\s*)?\(([^)]*)\)/i))) {
          addUnique(t, nameList(k[3]), unq(k[1] || k[2] || ''));
        } else if (/^(?:CONSTRAINT\s+\S+\s+)?CHECK\b/i.test(part)) {
          for (const ck of checksIn(part)) t.checks.push(ck);
        } else if ((k = part.match(/^(?:KEY|INDEX)\s+([^\s(]+\s*)?\(/i))) {
          const p = inParens(part);
          if (p) t.indexes.push({ name: k[1] ? unq(k[1]) : '', unique: false, ...indexParts(p.inner) });
        } else if (/^(KEY|INDEX|FULLTEXT|SPATIAL|CONSTRAINT|EXCLUDE|PERIOD)\b/i.test(part)) {
          warnings.push(`${name}: ${part.slice(0, 50)} — 지원하지 않는 제약조건이라 뺐어요.`);
        } else {
          const cm = part.match(/^(`[^`]+`|"[^"]+"|\[[^\]]+\]|[\w$]+)\s+(.*)$/s);
          if (!cm) continue;
          const cname = unq(cm[1]);
          let rest = cm[2];
          const tm = rest.match(/^([A-Za-z_][\w ]*?(?:\s*\([^)]*\))?(?:\s+(?:UNSIGNED|ZEROFILL|VARYING|PRECISION|WITH(?:OUT)? TIME ZONE))*)(?=\s|$)/i);
          let type = tm ? tm[1].trim() : rest.split(/\s+/)[0];
          rest = rest.slice(tm ? tm[0].length : type.length);
          const c = { physical: cname, logical: cname, type: type.replace(/\s+/g, ' ').toUpperCase(), pk: false, nn: false, uq: false, ai: false, def: '', comment: '' };
          if (/^(BIG)?SERIAL$/i.test(c.type)) { c.ai = true; c.type = /^BIG/i.test(c.type) ? 'BIGINT' : 'INT'; c.nn = true; }
          if (/^CHARACTER VARYING/i.test(c.type)) c.type = c.type.replace(/^CHARACTER VARYING/i, 'VARCHAR');
          if (/NOT\s+NULL/i.test(rest)) c.nn = true;
          if (/PRIMARY\s+KEY/i.test(rest)) { c.pk = true; c.nn = true; }
          if (/\bUNIQUE\b/i.test(rest)) c.uq = true;
          if (/AUTO_INCREMENT|AUTOINCREMENT|IDENTITY/i.test(rest)) { c.ai = true; c.nn = true; }
          // GENERATED BY DEFAULT [ON NULL] AS IDENTITY is not a DEFAULT value
          const dm = rest.replace(/GENERATED\s+(?:ALWAYS|BY\s+DEFAULT(?:\s+ON\s+NULL)?)\s+AS\s+IDENTITY(?:\s*\([^)]*\))?/gi, ' IDENTITY ')
            .match(/DEFAULT\s+('(?:[^']|'')*'|\([^)]*\)|[\w.]+(?:\(\))?)/i);
          if (dm) c.def = dm[1];
          const cc = rest.match(/COMMENT\s+('(?:[^']|'')*')/i);
          if (cc) { c.comment = unstr(cc[1]); c.logical = c.comment; }
          const rm = rest.match(new RegExp(`(?:CONSTRAINT\\s+(\\S+)\\s+)?REFERENCES\\s+${IDENT}\\s*(?:\\(([^)]*)\\))?`, 'i'));
          if (rm) fks.push({ child: name, cols: [cname], parent: unq(rm[2]), pcols: rm[3] ? nameList(rm[3]) : null, name: rm[1] ? unq(rm[1]) : '' });
          for (const ck of checksIn(rest)) t.checks.push(ck);
          t.columns.push(c);
        }
      }
      tables.push(t);
      byName[name.toLowerCase()] = t;
    } else if ((m = st.match(new RegExp(`^ALTER\\s+TABLE\\s+(?:ONLY\\s+)?(?:IF\\s+EXISTS\\s+)?${IDENT}\\s+([\\s\\S]*)$`, 'i')))) {
      const tname = unq(m[1]);
      const rest = m[2];
      let known = false;
      for (const fk of rest.matchAll(new RegExp(`(?:CONSTRAINT\\s+(\\S+)\\s+)?FOREIGN\\s+KEY\\s*\\(([^)]*)\\)\\s*REFERENCES\\s+${IDENT}\\s*\\(([^)]*)\\)`, 'gi'))) {
        fks.push({ child: tname, cols: nameList(fk[2]), parent: unq(fk[3]), pcols: nameList(fk[4]), name: fk[1] ? unq(fk[1]) : '' });
        known = true;
      }
      const pk = rest.match(/PRIMARY\s+KEY\s*\(([^)]*)\)/i);
      const t = findT(tname);
      if (pk && t) for (const n of nameList(pk[1])) { const c = t.columns.find((x) => x.physical.toLowerCase() === n.toLowerCase()); if (c) { c.pk = true; c.nn = true; } }
      if (pk) known = true;
      for (const uq of rest.matchAll(/(?:CONSTRAINT\s+(\S+)\s+)?UNIQUE\s*\(([^)]*)\)/gi)) { if (t) addUnique(t, nameList(uq[2]), uq[1] ? unq(uq[1]) : ''); known = true; }
      for (const ck of checksIn(rest)) { if (t) t.checks.push(ck); known = true; }
      if (!t) warnings.push(`ALTER TABLE ${tname} — 이 스크립트에 없는 테이블이라 건너뛰었어요.`);
      else if (!known && !/^\s*(ENABLE|DISABLE|ADD\s+SUPPLEMENTAL|OWNER\s+TO)/i.test(rest)) warnings.push(`ALTER TABLE ${tname} ${rest.slice(0, 50)} — 지원하지 않는 변경이라 건너뛰었어요.`);
    } else if ((m = st.match(new RegExp(`^CREATE\\s+(UNIQUE\\s+)?(BITMAP\\s+)?INDEX\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:CONCURRENTLY\\s+)?${IDENT}\\s+ON\\s+(?:ONLY\\s+)?${IDENT}`, 'i')))) {
      const t = findT(m[4]);
      let after = st.slice(m.index + m[0].length);
      const using = after.match(/^\s*USING\s+(\w+)/i);
      if (using) after = after.slice(using[0].length);
      const p = inParens(after);
      if (!t || !p) warnings.push(`CREATE INDEX ${unq(m[3])} — ${t ? '컬럼 목록을 읽지 못해' : '테이블을 찾지 못해'} 건너뛰었어요.`);
      else {
        t.indexes.push({ name: unq(m[3]), unique: !!m[1], ...indexParts(p.inner) });
        if (m[2] || (using && !/^btree$/i.test(using[1]))) warnings.push(`CREATE INDEX ${unq(m[3])} — ${m[2] ? 'BITMAP' : using[1]} 종류는 일반 인덱스로 가져왔어요.`);
      }
    } else if ((m = st.match(/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:\w+\s+)*?(SEQUENCE|VIEW|TRIGGER|PROCEDURE|FUNCTION|PACKAGE|TYPE|SYNONYM|SCHEMA|DATABASE|USER|ROLE|MATERIALIZED\s+VIEW)\s+(\S+)/i))) {
      if (!/^(SCHEMA|DATABASE|USER|ROLE)$/i.test(m[1])) warnings.push(`CREATE ${m[1].toUpperCase()} ${unq(m[2])} — ERD에 담지 않는 객체라 건너뛰었어요.`);
    } else if ((m = st.match(new RegExp(`^COMMENT\\s+ON\\s+TABLE\\s+${IDENT}\\s+IS\\s+('(?:[^']|'')*')`, 'i')))) {
      const t = findT(m[1]);
      if (t) { t.comment = unstr(m[2]); t.logical = t.comment; }
    } else if ((m = st.match(/^COMMENT\s+ON\s+COLUMN\s+(\S+)\s+IS\s+('(?:[^']|'')*')/i))) {
      const parts = splitTop(m[1], '.').map((x) => x.replace(/^[`"]|[`"]$/g, ''));
      const cn = parts.pop();
      const t = findT(parts.pop() || '');
      const c = t?.columns.find((x) => x.physical.toLowerCase() === cn.toLowerCase());
      if (c) { c.comment = unstr(m[2]); c.logical = c.comment; }
    } else if ((m = st.match(/^EXEC(?:UTE)?\s+(?:sys\.)?sp_addextendedproperty\s+(?:@name\s*=\s*)?N?'MS_Description'\s*,\s*(?:@value\s*=\s*)?N?('(?:[^']|'')*')([\s\S]*)$/i))) {
      // SQL Server descriptions: ... 'TABLE', 'name' [, 'COLUMN', 'name']
      const args = [...m[2].matchAll(/N?'((?:[^']|'')*)'/g)].map((x) => x[1].replace(/''/g, "'"));
      const ti = args.findIndex((x) => /^TABLE$/i.test(x));
      const t = ti >= 0 ? findT(args[ti + 1] || '') : null;
      const ci = args.findIndex((x) => /^COLUMN$/i.test(x));
      const val = unstr(m[1].replace(/^N/, ''));
      if (t && ci >= 0) { const c = t.columns.find((x) => x.physical.toLowerCase() === String(args[ci + 1]).toLowerCase()); if (c) { c.comment = val; c.logical = val; } }
      else if (t) { t.comment = val; t.logical = val; }
    } else if (/^(CREATE|DROP|SET|USE|INSERT|BEGIN|COMMIT|LOCK|UNLOCK|START|PRAGMA|EXEC|GO)/i.test(st)) {
      // not a table definition: skipped
    } else {
      warnings.push(`${st.slice(0, 50).replace(/\s+/g, ' ')} — 읽지 못한 문장이라 건너뛰었어요.`);
    }
  }
  return { tables, fks, warnings, dialect: guessDialect(sql) };
}

// which database the script was written for, from tell-tale words; '' when unsure
export function guessDialect(sql) {
  const s = stripComments(sql);
  if (/\bVARCHAR2\b|\bNUMBER\s*\(|\bCLOB\b|\bNVARCHAR2\b|\bSYSDATE\b|CASCADE\s+CONSTRAINTS/i.test(s)) return 'oracle';
  if (/\bAUTO_INCREMENT\b|\bENGINE\s*=|`/i.test(s)) return 'mysql';
  if (/\b(BIG)?SERIAL\b|::\w|\bBYTEA\b|\bTIMESTAMPTZ\b/i.test(s)) return 'postgresql';
  if (/\bIDENTITY\s*\(|\bNVARCHAR\b|^\s*GO\s*$|\[\w+\]/im.test(s)) return 'mssql';
  if (/\bAUTOINCREMENT\b/i.test(s)) return 'sqlite';
  return '';
}
