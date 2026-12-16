// SQL DDL export (MySQL, PostgreSQL, Oracle) and import (CREATE TABLE / ALTER TABLE ... FOREIGN KEY / COMMENT ON).
import { colType } from './render.js';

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
  const m = t.match(/^([A-Za-z ]+?)\s*(\(([^)]*)\))?\s*(unsigned)?$/i);
  if (!m) return t;
  const base = m[1].trim().toUpperCase();
  const args = m[3];
  const withArgs = (b) => (args ? `${b}(${args})` : b);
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

export function exportSql(d, dialect = 'mysql', opts = {}) {
  const { drop = false, comments = true, logicalAsComment = true, pkConstraint = true, fk = true, fkNon = true, only = null } = opts;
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
    return { parent, child, pc, cc, name: `FK_${parent.physical}_TO_${child.physical}`.slice(0, dialect === 'oracle' ? 128 : 64) };
  };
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
      let line = `  ${col(c)} ${mapType(colType(d, c), dialect)}`;
      if (c.ai) {
        if (dialect === 'mysql') line += ' NOT NULL AUTO_INCREMENT';
        else if (dialect === 'mssql') line += ' IDENTITY(1,1)';
        else if (dialect === 'sqlite') { if (inlinePk) line = `  ${col(c)} INTEGER PRIMARY KEY AUTOINCREMENT`; }
        else line += ' GENERATED BY DEFAULT AS IDENTITY';
      }
      let def = mapDefault(c.def || (c.domainId ? (d.domains.find((x) => x.id === c.domainId)?.def || '') : ''), dialect);
      // a DATE column (Oracle-style DATE DEFAULT SYSDATE) takes today's date in MySQL 8 / PostgreSQL
      if (/^DATE$/i.test(mapType(colType(d, c), dialect)) && /^(CURRENT_TIMESTAMP|NOW\(\))$/.test(def)) {
        if (dialect === 'mysql') def = '(CURRENT_DATE)';
        else if (dialect === 'postgresql') def = 'CURRENT_DATE';
      }
      if (def && !c.ai) line += ` DEFAULT ${def}`;
      if (c.nn && !(c.ai && dialect === 'mysql') && !(inlinePk && c.ai)) line += ' NOT NULL';
      if (dialect !== 'mysql' && dialect !== 'sqlite' && c.ai && !c.nn) line += ' NOT NULL';
      if (comments && dialect === 'mysql' && cComment(c)) line += ` COMMENT ${str(cComment(c))}`;
      lines.push(line);
    }
    if (pk.length && !inlinePk) lines.push(`  ${pkConstraint ? `CONSTRAINT ${q('PK_' + t.physical, dialect)} ` : ''}PRIMARY KEY (${pk.map(col).join(', ')})`);
    for (const c of t.columns.filter((x) => x.uq && !x.pk)) {
      lines.push(`  CONSTRAINT ${q(`UQ_${t.physical}_${c.physical}`, dialect)} UNIQUE (${col(c)})`);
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
      if (tComment(t)) out.push(ext(tComment(t), ''));
      for (const c of t.columns) if (cComment(c)) out.push(ext(cComment(c), `, 'COLUMN', ${str(c.physical)}`));
      if (tComment(t) || t.columns.some(cComment)) out.push('');
    } else if (comments && dialect !== 'mysql' && dialect !== 'sqlite') {
      if (tComment(t)) out.push(`COMMENT ON TABLE ${tbl(t)} IS ${str(tComment(t))};`);
      for (const c of t.columns) if (cComment(c)) out.push(`COMMENT ON COLUMN ${tbl(t)}.${col(c)} IS ${str(cComment(c))};`);
      if (tComment(t) || t.columns.some(cComment)) out.push('');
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
  return out.join('\n');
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
  n = String(n).trim();
  const last = splitTop(n, '.').pop().trim();
  return last.replace(/^[`"[]|[`"\]]$/g, '');
};
const unstr = (s) => s.replace(/^'|'$/g, '').replace(/''/g, "'").replace(/\\'/g, "'");
const nameList = (s) => s.split(',').map((x) => unq(x.replace(/\(\d+\)/, '').replace(/\s+(ASC|DESC)$/i, '')));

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
      const t = { physical: name, logical: name, comment: '', columns: [] };
      const tc = tail.match(/COMMENT\s*=?\s*('(?:[^']|'')*')/i);
      if (tc) { t.comment = unstr(tc[1]); t.logical = t.comment; }
      for (let part of splitTop(body, ',')) {
        part = part.trim();
        let k;
        if ((k = part.match(/^(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*(?:\w+\s*)?\(([^)]*)\)/i))) {
          for (const n of nameList(k[1])) { const c = t.columns.find((x) => x.physical.toLowerCase() === n.toLowerCase()); if (c) { c.pk = true; c.nn = true; } }
        } else if ((k = part.match(new RegExp(`^(?:CONSTRAINT\\s+\\S+\\s+)?FOREIGN\\s+KEY\\s*(?:\\S+\\s*)?\\(([^)]*)\\)\\s*REFERENCES\\s+${IDENT}\\s*\\(([^)]*)\\)`, 'i')))) {
          fks.push({ child: name, cols: nameList(k[1]), parent: unq(k[2]), pcols: nameList(k[3]) });
        } else if ((k = part.match(/^(?:CONSTRAINT\s+\S+\s+)?UNIQUE\s*(?:KEY|INDEX)?\s*(?:[^\s(]+\s*)?\(([^)]*)\)/i))) {
          const ns = nameList(k[1]);
          if (ns.length === 1) { const c = t.columns.find((x) => x.physical.toLowerCase() === ns[0].toLowerCase()); if (c) c.uq = true; }
        } else if (/^(KEY|INDEX|FULLTEXT|SPATIAL|CHECK|CONSTRAINT|EXCLUDE|PERIOD)\b/i.test(part)) {
          // ignored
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
          const dm = rest.match(/DEFAULT\s+('(?:[^']|'')*'|\([^)]*\)|[\w.]+(?:\(\))?)/i);
          if (dm) c.def = dm[1];
          const cc = rest.match(/COMMENT\s+('(?:[^']|'')*')/i);
          if (cc) { c.comment = unstr(cc[1]); c.logical = c.comment; }
          const rm = rest.match(new RegExp(`REFERENCES\\s+${IDENT}\\s*(?:\\(([^)]*)\\))?`, 'i'));
          if (rm) fks.push({ child: name, cols: [cname], parent: unq(rm[1]), pcols: rm[2] ? nameList(rm[2]) : null });
          t.columns.push(c);
        }
      }
      tables.push(t);
      byName[name.toLowerCase()] = t;
    } else if ((m = st.match(new RegExp(`^ALTER\\s+TABLE\\s+(?:ONLY\\s+)?(?:IF\\s+EXISTS\\s+)?${IDENT}\\s+([\\s\\S]*)$`, 'i')))) {
      const tname = unq(m[1]);
      const rest = m[2];
      for (const fk of rest.matchAll(new RegExp(`FOREIGN\\s+KEY\\s*\\(([^)]*)\\)\\s*REFERENCES\\s+${IDENT}\\s*\\(([^)]*)\\)`, 'gi'))) {
        fks.push({ child: tname, cols: nameList(fk[1]), parent: unq(fk[2]), pcols: nameList(fk[3]) });
      }
      const pk = rest.match(/PRIMARY\s+KEY\s*\(([^)]*)\)/i);
      const t = findT(tname);
      if (pk && t) for (const n of nameList(pk[1])) { const c = t.columns.find((x) => x.physical.toLowerCase() === n.toLowerCase()); if (c) { c.pk = true; c.nn = true; } }
      const uq = rest.match(/UNIQUE\s*\(([^)]*)\)/i);
      if (uq && t) { const ns = nameList(uq[1]); if (ns.length === 1) { const c = t.columns.find((x) => x.physical.toLowerCase() === ns[0].toLowerCase()); if (c) c.uq = true; } }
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
      warnings.push(st.slice(0, 60));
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
