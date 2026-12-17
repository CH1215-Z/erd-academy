// Checks run before SQL is written: would this diagram's DDL run on the chosen DBMS?
// level error: the DDL fails or loses something; warn: it runs, but probably not as meant;
// info: worth a look (a cycle, an FK without an index, a logical name that differs).
import { colType } from './render.js';
import { mapType, checkFor } from './sql.js';
import { constraintNames, checkColumns, NAME_MAX, ORACLE_OLD_MAX } from './constraints.js';

const ORACLE_RESERVED = new Set(('access add all alter and any as asc audit between by char check cluster column comment compress connect create current date decimal default delete desc distinct drop else exclusive exists file float for from grant group having identified immediate in increment index initial insert integer intersect into is level like lock long maxextents minus mlslabel mode modify noaudit nocompress not nowait null number of offline on online option or order pctfree prior public raw rename resource revoke row rowid rownum rows select session set share size smallint start successful synonym sysdate table then to trigger uid union unique update user validate values varchar varchar2 view whenever where with').split(' '));
const COMMON_RESERVED = new Set(('add all alter and any as asc between by case check column constraint create cross current_date current_time current_timestamp current_user default delete desc distinct drop else end exists false for foreign from full grant group having in index inner insert intersect into is join key left like limit not null on or order outer primary references right select set table then to true union unique update user using values when where with').split(' '));
const MYSQL_EXTRA = new Set(('condition database databases div dual fulltext interval key keys kill lines load match mod natural range read reads release rename repeat replace require return revoke rlike schema separator show signal spatial sql ssl starting status trigger undo unlock unsigned usage utc_date while write xor zerofill rank groups row_number system').split(' '));
const PG_EXTRA = new Set(('analyse analyze array asymmetric both cast collate concurrently do fetch freeze ilike initially lateral leading localtime localtimestamp natural offset only placing returning session_user similar some symmetric tablesample trailing variadic verbose window').split(' '));
const reservedFor = (dialect) => (w) => {
  const k = w.toLowerCase();
  if (dialect === 'oracle') return ORACLE_RESERVED.has(k);
  if (COMMON_RESERVED.has(k)) return true;
  if (dialect === 'mysql') return MYSQL_EXTRA.has(k);
  if (dialect === 'postgresql') return PG_EXTRA.has(k);
  return false;
};

const ORACLE_TYPES = /^(VARCHAR2|NVARCHAR2|CHAR|NCHAR|NUMBER|FLOAT|BINARY_FLOAT|BINARY_DOUBLE|DATE|TIMESTAMP|INTERVAL|CLOB|NCLOB|BLOB|BFILE|RAW|LONG|ROWID|UROWID|JSON|XMLTYPE|INTEGER|INT|SMALLINT|DECIMAL|NUMERIC|REAL|DOUBLE PRECISION|SDO_GEOMETRY)\b/i;
const NUMERIC = /^(TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|NUMBER|NUMERIC|DECIMAL|DEC|FLOAT|DOUBLE|REAL|BINARY_FLOAT|BINARY_DOUBLE|SERIAL|BIGSERIAL|MONEY|BIT)\b/i;
const CHARLIKE = /^(VARCHAR|VARCHAR2|NVARCHAR|NVARCHAR2|CHAR|NCHAR|TEXT|TINYTEXT|MEDIUMTEXT|LONGTEXT|CLOB|NCLOB|CHARACTER|STRING|ENUM|SET|UUID|CITEXT)\b/i;
const LONGTEXT = /^(TEXT|TINYTEXT|MEDIUMTEXT|LONGTEXT|BLOB|LONGBLOB|MEDIUMBLOB|CLOB|NCLOB|JSON)\b/i;
// words a CHECK condition may use that are not columns
const SQL_WORDS = new Set(('and or not in is null between like escape case when then else end true false json exists any all some distinct regexp_like regexp rlike length char_length lengthb upper lower trim ltrim rtrim substr substring instr to_date to_char to_number to_timestamp cast date timestamp interval number varchar varchar2 char integer int decimal numeric extract year month day hour minute second abs round trunc floor ceil mod nvl coalesce nullif sysdate systimestamp current_date current_timestamp now json_valid isjson json_exists strict lax format glob').split(' '));

const typeOf = (d, c) => String(colType(d, c) || '').trim();
const baseOf = (t) => String(t).toUpperCase().replace(/\s*\(.*$/, '').replace(/\s+UNSIGNED$/, '').trim();
const argsOf = (t) => { const m = /\(([^)]*)\)/.exec(String(t)); return m ? m[1].replace(/\s+/g, '').toUpperCase() : ''; };

function balanced(s) {
  let depth = 0, quote = '';
  for (const ch of String(s)) {
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth < 0) return false;
  }
  return depth === 0 && !quote;
}

export function checkSchema(d, dialect = d.settings?.dialect || 'mysql') {
  const out = [];
  const add = (level, code, message, table, column) => out.push({ level, code, message, ...(table ? { table } : {}), ...(column ? { column } : {}) });
  const tables = d.tables || [];
  const relations = d.relations || [];
  const byId = new Map(tables.map((t) => [t.id, t]));
  const N = constraintNames(d, dialect);
  for (const p of N.problems) add(p.level, p.code, p.message, p.table);
  const isReserved = reservedFor(dialect);
  const quoteNote = dialect === 'mysql' || dialect === 'mssql' ? '내보낼 때 따옴표로 감싸서 실행은 되지만' : '내보낼 때 큰따옴표로 감싸서 실행은 되지만, 쓸 때마다 따옴표가 필요해요.';

  // names
  const tnames = new Map();
  for (const t of tables) {
    const k = t.physical.toLowerCase();
    if (tnames.has(k)) add('error', 'table_duplicate', `테이블 이름 ${t.physical}이(가) 두 번 쓰였어요.`, t.physical);
    tnames.set(k, t);
    if (isReserved(t.physical)) add('warn', 'reserved_word', `테이블 이름 ${t.physical}은(는) ${dialect} 예약어예요. ${quoteNote} 다른 이름을 권해요.`, t.physical);
    const max = NAME_MAX[dialect] || 64;
    if (t.physical.length > max) add('error', 'name_too_long', `테이블 이름이 ${max}자를 넘어요.`, t.physical);
    const cnames = new Map();
    for (const c of t.columns) {
      const ck = c.physical.toLowerCase();
      if (cnames.has(ck)) add('error', 'column_duplicate', `컬럼 이름 ${c.physical}이(가) 두 번 쓰였어요.`, t.physical, c.physical);
      cnames.set(ck, c);
      if (isReserved(c.physical)) add('warn', 'reserved_word', `컬럼 이름 ${c.physical}은(는) ${dialect} 예약어예요. ${quoteNote} 다른 이름을 권해요.`, t.physical, c.physical);
      if (c.physical.length > max) add('error', 'name_too_long', `컬럼 이름이 ${max}자를 넘어요.`, t.physical, c.physical);
    }
    if (!t.columns.length) add('error', 'no_columns', '컬럼이 하나도 없어요.', t.physical);
    else if (!t.columns.some((c) => c.pk)) add('warn', 'no_pk', '기본키(PK)가 없어요. 다른 테이블이 이 테이블을 참조할 수 없어요.', t.physical);
  }
  if (dialect === 'oracle') {
    const long = [...N.pk.values(), ...N.uq.values(), ...N.unique.values(), ...N.check.values(), ...N.fk.values(), ...N.index.values()].filter((n) => n.length > ORACLE_OLD_MAX);
    if (long.length) add('info', 'oracle_30', `이름 ${long.length}개가 30자를 넘어요 (예: ${long[0]}). Oracle 12.2 이상(19c 포함)은 괜찮지만 11g·12.1에서는 실패해요.`);
  }

  // columns: type, default, identity
  for (const t of tables) {
    const ai = t.columns.filter((c) => c.ai);
    if (ai.length > 1) add('error', 'identity_many', `자동 증가(AI) 컬럼은 한 테이블에 하나만 둘 수 있어요: ${ai.map((c) => c.physical).join(', ')}`, t.physical);
    for (const c of t.columns) {
      const ty = typeOf(d, c);
      if (!ty) { add('error', 'type_missing', '데이터 타입이 비어 있어요.', t.physical, c.physical); continue; }
      const mapped = mapType(ty, dialect);
      if (dialect === 'oracle' && !ORACLE_TYPES.test(mapped)) add('error', 'type_unknown', `${mapped}은(는) Oracle 타입이 아니에요.`, t.physical, c.physical);
      if (/^(N?VARCHAR2?|VARBINARY)$/i.test(mapped.trim())) add('error', 'type_length', `${mapped}에 길이가 없어요. 예: ${mapped}(50)`, t.physical, c.physical);
      if (c.ai) {
        if (!NUMERIC.test(baseOf(mapped))) add('error', 'identity_type', `자동 증가는 숫자 타입에만 쓸 수 있어요 (지금 ${mapped}).`, t.physical, c.physical);
        if (dialect === 'mysql' && !c.pk && !c.uq && !(t.uniques || []).some((u) => u.cols[0] === c.id) && !(t.indexes || []).some((x) => x.cols[0]?.id === c.id)) {
          add('error', 'identity_key', 'MySQL의 AUTO_INCREMENT 컬럼은 PK나 UNIQUE, 인덱스의 첫 컬럼이어야 해요.', t.physical, c.physical);
        }
        if (c.def) add('warn', 'identity_default', '자동 증가 컬럼의 기본값은 내보낼 때 빠져요.', t.physical, c.physical);
      }
      const def = String(c.def || (c.domainId ? (d.domains || []).find((x) => x.id === c.domainId)?.def || '' : '')).trim();
      if (def && !c.ai) {
        if (!balanced(def)) add('error', 'default_syntax', `기본값 ${def}의 따옴표나 괄호가 닫히지 않았어요.`, t.physical, c.physical);
        else if (CHARLIKE.test(baseOf(mapped)) && /^[A-Za-z가-힣][\w가-힣]*$/.test(def) && !/^(NULL|USER|SYSDATE|SYSTIMESTAMP|CURRENT_TIMESTAMP|CURRENT_DATE|CURRENT_USER|SYS_GUID|UUID)$/i.test(def)) {
          add('error', 'default_quote', `문자 컬럼의 기본값은 따옴표로 감싸야 해요: '${def}'`, t.physical, c.physical);
        } else if (NUMERIC.test(baseOf(mapped)) && /^'.*'$/.test(def) && !/^'-?\d+(\.\d+)?'$/.test(def)) {
          add('error', 'default_type', `숫자 컬럼에 문자 기본값 ${def}이(가) 들어 있어요.`, t.physical, c.physical);
        }
        if (dialect === 'mysql' && LONGTEXT.test(baseOf(mapped)) && !/^\(.*\)$/.test(def)) add('warn', 'default_text', `MySQL은 ${baseOf(mapped)} 컬럼에 기본값을 괄호 없이 줄 수 없어요. 예: DEFAULT (${def})`, t.physical, c.physical);
      }
    }
  }

  // CHECK conditions
  for (const t of tables) {
    for (const k of t.checks || []) {
      const e = String(k.expr || '').trim();
      if (!e) { add('error', 'check_empty', 'CHECK 조건이 비어 있어요.', t.physical); continue; }
      if (!balanced(e)) { add('error', 'check_syntax', `CHECK (${e})의 따옴표나 괄호가 닫히지 않았어요.`, t.physical); continue; }
      const w = checkFor(e, dialect);
      if (!w.sql) add('warn', 'check_unsupported', `CHECK (${e}) — ${w.why} 이 DBMS로 내보낼 때는 빠져요.`, t.physical);
      if (dialect === 'oracle' && /\b(SYSDATE|SYSTIMESTAMP|CURRENT_DATE|CURRENT_TIMESTAMP|USER|UID|USERENV|ROWNUM)\b/i.test(e.replace(/'(?:[^']|'')*'/g, ''))) {
        add('error', 'check_nondeterministic', `Oracle의 CHECK에는 SYSDATE 같은 바뀌는 값을 쓸 수 없어요 (ORA-02436): ${e}`, t.physical);
      }
      if (!checkColumns(t, e).length) { add('error', 'check_no_column', `CHECK (${e})에 이 테이블의 컬럼이 하나도 없어요. 컬럼 이름을 확인하세요.`, t.physical); continue; }
      const words = e.replace(/'(?:[^']|'')*'/g, ' ').replace(/"[^"]*"/g, ' ').match(/[A-Za-z_][\w$#]*/g) || [];
      const unknown = [...new Set(words.filter((x) => !SQL_WORDS.has(x.toLowerCase()) && !t.columns.some((c) => c.physical.toLowerCase() === x.toLowerCase())))];
      if (unknown.length) add('warn', 'check_unknown', `CHECK (${e})의 ${unknown.join(', ')}은(는) 이 테이블의 컬럼이 아니에요. 오타인지 확인하세요.`, t.physical);
    }
  }

  // keys the DBMS builds an index for, and the indexes themselves
  for (const t of tables) {
    const lists = new Map(); // ordered column ids -> what already indexes them
    const cname = (id) => t.columns.find((c) => c.id === id)?.physical;
    const pk = t.columns.filter((c) => c.pk).map((c) => c.id);
    if (pk.length) lists.set(pk.join(','), '기본키');
    for (const c of t.columns) if (c.uq && !c.pk) {
      if (pk.length === 1 && pk[0] === c.id) continue;
      lists.set(c.id, `${c.physical}의 UNIQUE`);
    }
    for (const u of t.uniques || []) {
      const k = u.cols.join(',');
      const same = lists.get(k) || [...lists.entries()].find(([x]) => x.split(',').sort().join(',') === [...u.cols].sort().join(','))?.[1];
      if (same) add('error', 'unique_duplicate', `UNIQUE (${u.cols.map(cname).join(', ')})는 ${same}와(과) 같은 컬럼이에요${dialect === 'oracle' ? ' (ORA-02261)' : ''}.`, t.physical);
      else lists.set(k, `UNIQUE ${N.unique.get(u.id)}`);
      if (u.cols.length === 1) add('info', 'unique_single', `UNIQUE (${cname(u.cols[0])})는 컬럼 하나짜리예요. 컬럼의 UQ 표시와 같아요.`, t.physical);
    }
    for (const x of t.indexes || []) {
      const nm = N.index.get(x.id);
      if (x.expr) {
        if (!balanced(x.expr)) add('error', 'index_syntax', `함수 기반 인덱스 ${nm}의 식에서 따옴표나 괄호가 닫히지 않았어요.`, t.physical);
        if (dialect === 'mssql') add('warn', 'index_unsupported', `SQL Server는 함수 기반 인덱스를 바로 만들 수 없어 ${nm}은(는) 빠져요.`, t.physical);
        continue;
      }
      const k = x.cols.map((c) => c.id + (c.desc ? ' desc' : '')).join(',');
      const same = lists.get(k);
      if (same) add(dialect === 'oracle' ? 'error' : 'warn', 'index_duplicate', `인덱스 ${nm} (${x.cols.map((c) => cname(c.id)).join(', ')})는 ${same}와(과) 컬럼이 같아요.${dialect === 'oracle' ? ' Oracle은 만들지 않아요 (ORA-01408).' : ' 필요 없는 인덱스예요.'}`, t.physical);
      else {
        const wider = [...lists.entries()].find(([o]) => o !== k && o.startsWith(k + ','));
        if (wider) add('info', 'index_prefix', `인덱스 ${nm}의 컬럼이 ${wider[1]}의 앞부분과 같아요. 없어도 될 수 있어요.`, t.physical);
        lists.set(k, `인덱스 ${nm}`);
      }
      if (dialect === 'mysql') for (const c of x.cols) {
        const col = t.columns.find((y) => y.id === c.id);
        if (col && LONGTEXT.test(baseOf(mapType(typeOf(d, col), dialect)))) add('error', 'index_text', `MySQL은 ${col.physical} 같은 TEXT/BLOB 컬럼에 길이 없는 인덱스를 만들 수 없어요.`, t.physical, col.physical);
      }
    }
  }

  // foreign keys
  const indexedFirst = (t) => {
    const s = [];
    const pk = t.columns.filter((c) => c.pk).map((c) => c.id);
    if (pk.length) s.push(pk);
    for (const c of t.columns) if (c.uq) s.push([c.id]);
    for (const u of t.uniques || []) s.push(u.cols);
    for (const x of t.indexes || []) if (!x.expr) s.push(x.cols.map((c) => c.id));
    return s;
  };
  for (const r of relations) {
    const p = byId.get(r.from), c = byId.get(r.to);
    const label = `${p?.physical} → ${c?.physical}`;
    if (!p || !c) { add('error', 'fk_target', `${label} 관계의 테이블이 없어요.`); continue; }
    if (!r.cols?.length) { add('error', 'fk_empty', `${label} 관계에 외래키 컬럼이 없어요. 부모 테이블에 PK가 있는지 확인하세요.`, c.physical); continue; }
    const pcs = r.cols.map((x) => p.columns.find((k) => k.id === x.parent));
    const ccs = r.cols.map((x) => c.columns.find((k) => k.id === x.child));
    if (pcs.some((x) => !x) || ccs.some((x) => !x)) { add('error', 'fk_column', `${label} 관계의 키 컬럼이 비어 있어요.`, c.physical); continue; }
    const pids = pcs.map((x) => x.id).sort().join(',');
    const pkIds = p.columns.filter((x) => x.pk).map((x) => x.id).sort().join(',');
    const uqOk = (pcs.length === 1 && pcs[0].uq) || (p.uniques || []).some((u) => [...u.cols].sort().join(',') === pids);
    if (pids !== pkIds && !uqOk) add('error', 'fk_not_key', `${label}: 참조하는 ${pcs.map((x) => x.physical).join(', ')}이(가) ${p.physical}의 PK나 UNIQUE가 아니에요.`, c.physical);
    pcs.forEach((pc, i) => {
      const cc = ccs[i];
      const a = mapType(typeOf(d, pc), dialect), b = mapType(typeOf(d, cc), dialect);
      if (baseOf(a) !== baseOf(b)) add('error', 'fk_type', `외래키 ${cc.physical}(${b})와 ${p.physical}.${pc.physical}(${a})의 타입이 달라요.`, c.physical, cc.physical);
      else if (argsOf(a) !== argsOf(b)) add('warn', 'fk_length', `외래키 ${cc.physical}(${b})와 ${p.physical}.${pc.physical}(${a})의 길이·정밀도가 달라요.`, c.physical, cc.physical);
      if (/^(o-|1)/.test(r.card || '') && !cc.nn && !cc.pk) add('warn', 'fk_nullable', `필수 관계(${r.card})인데 ${cc.physical}이(가) NULL을 허용해요. NOT NULL로 하세요.`, c.physical, cc.physical);
      // the same column name means the same role, so the logical name should match too
      if (cc.physical.toLowerCase() === pc.physical.toLowerCase() && pc.logical && cc.logical && pc.logical !== pc.physical && cc.logical !== pc.logical) {
        add('info', 'fk_logical', `${cc.physical}의 논리명 "${cc.logical}"이(가) 참조하는 ${p.physical}.${pc.physical}의 "${pc.logical}"와(과) 달라요.`, c.physical, cc.physical);
      }
    });
    if (dialect !== 'mysql') {
      const ids = ccs.map((x) => x.id);
      const has = indexedFirst(c).some((l) => ids.every((id, i) => l[i] === id) || (l.length >= ids.length && [...l.slice(0, ids.length)].sort().join(',') === [...ids].sort().join(',')));
      if (!has) add('info', 'fk_index', `외래키 ${ccs.map((x) => x.physical).join(', ')}에 인덱스가 없어요. 조인이나 부모 삭제가 느려질 수 있어요.`, c.physical);
    }
  }

  // cycles (not counting a table that points at itself): fine, because the keys are added after
  // every table exists, but rows must then be inserted in two steps
  const next = new Map(tables.map((t) => [t.id, []]));
  for (const r of relations) if (r.from !== r.to && next.has(r.from)) next.get(r.from).push(r.to);
  const state = new Map(), stack = [], seen = new Set();
  const visit = (id) => {
    state.set(id, 1); stack.push(id);
    for (const n of next.get(id) || []) {
      if (state.get(n) === 1) {
        const loop = stack.slice(stack.indexOf(n)).map((x) => byId.get(x)?.physical);
        const key = [...loop].sort().join(',');
        if (!seen.has(key)) { seen.add(key); add('info', 'fk_cycle', `순환 참조: ${[...loop, loop[0]].join(' → ')}. 외래키는 테이블을 다 만든 뒤 추가하므로 생성은 되지만, 데이터는 NULL로 넣고 나중에 채워야 해요.`); }
      } else if (!state.get(n)) visit(n);
    }
    stack.pop(); state.set(id, 2);
  };
  for (const t of tables) if (!state.get(t.id)) visit(t.id);

  const order = { error: 0, warn: 1, info: 2 };
  out.sort((a, b) => order[a.level] - order[b.level]);
  return out;
}

export function checkSummary(list) {
  const n = (l) => list.filter((x) => x.level === l).length;
  return { errors: n('error'), warnings: n('warn'), notes: n('info') };
}
