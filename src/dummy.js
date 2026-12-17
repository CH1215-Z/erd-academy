// Test rows for an ERD, written as INSERT statements: parents before children, foreign keys that
// point at rows that exist, UNIQUE values that do not repeat, and values inside the CHECK
// conditions it can read (IN lists, ranges, comparisons, one column after another, IS JSON).
import { colType } from './render.js';
import { mapType, quoteName as q } from './sql.js';

const SUR = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍'];
const GIVEN = ['민준', '서연', '도윤', '하은', '시우', '지우', '주원', '서윤', '예준', '하린', '지호', '수아', '준서', '지민', '건우', '채원', '현우', '다은', '우진', '예린'];
const CITY = ['서울특별시 강남구 테헤란로', '서울특별시 마포구 월드컵북로', '부산광역시 해운대구 센텀중앙로', '대구광역시 수성구 동대구로', '인천광역시 연수구 송도과학로',
  '광주광역시 서구 상무중앙로', '대전광역시 유성구 대학로', '경기도 성남시 분당구 판교역로', '경기도 수원시 영통구 광교중앙로', '제주특별자치도 제주시 첨단로'];
const ADJ = ['행복한', '빠른', '조용한', '푸른', '용감한', '따뜻한', '반짝이는', '느긋한'];
const NOUN = ['고양이', '여우', '고래', '토끼', '판다', '부엉이', '다람쥐', '펭귄'];
const PERSON_T = /^(member|members|user|users|customer|customers|client|employee|employees|emp|staff|student|students|person|people|account|accounts|teacher|professor|patient|driver|manager|admin|seller|buyer|guest|writer|author)$|회원|사용자|고객|직원|학생|사원|교수|강사|환자|기사|관리자|판매자|구매자|작성자/i;

function rng(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const words = (s) => String(s || '').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9가-힣]+/).filter(Boolean);
const has = (c, re) => re.test(String(c.physical || '')) || re.test(String(c.logical || ''));

// what a column's type allows
export function typeInfo(d, c, dialect) {
  const raw = String(colType(d, c) || 'VARCHAR(50)');
  // the kind from the type as written (SQLite writes dates as TEXT), the size from the DBMS's own
  const t = `${raw.toUpperCase()} ${mapType(raw, dialect).toUpperCase()}`;
  const m = /\((\d+)(?:\s*,\s*(\d+))?/.exec(raw);
  const p = m ? +m[1] : null, s = m && m[2] ? +m[2] : 0;
  let kind = 'text';
  if (/BOOL|^BIT\b/.test(t)) kind = 'bool';
  else if (/TIMESTAMP|DATETIME|SMALLDATETIME/.test(t)) kind = 'datetime';
  else if (/^DATE/.test(t)) kind = dialect === 'oracle' ? 'datetime' : 'date';
  else if (/^TIME\b/.test(t)) kind = 'time';
  else if (/INT|SERIAL|NUMBER|NUMERIC|DECIMAL|FLOAT|DOUBLE|REAL|MONEY/.test(t)) kind = s || /FLOAT|DOUBLE|REAL/.test(t) ? 'decimal' : 'int';
  else if (/JSON/.test(t)) kind = 'json';
  else if (/BLOB|BYTEA|BINARY|RAW|IMAGE/.test(t)) kind = 'blob';
  else if (/CLOB|TEXT/.test(t)) kind = 'longtext';
  const len = kind === 'text' ? (p || (/^N?CHAR\b/.test(t) ? 1 : 255)) : null;
  // Oracle counts VARCHAR2 in bytes unless CHAR is said; Korean takes three bytes there
  const bytes = dialect === 'oracle' && kind === 'text' && !/\bCHAR\)|NVARCHAR|NCHAR/i.test(raw);
  return { kind, len, p, s, bytes, raw };
}
const byteLen = (s) => new TextEncoder().encode(s).length;
function fit(v, ti) {
  if (typeof v !== 'string' || !ti.len) return v;
  let out = [...v].slice(0, ti.len).join('');
  if (ti.bytes) while (byteLen(out) > ti.len) out = out.slice(0, -1);
  return out;
}

// the CHECK conditions one column must meet, read from simple forms
export function columnRules(t, c) {
  const name = String(c.physical).toLowerCase();
  const id = (s) => String(s).replace(/["`[\]]/g, '').toLowerCase();
  const out = { list: null, min: null, max: null, minEx: false, maxEx: false, json: false, after: [], differs: [] };
  for (const k of t.checks || []) {
    for (const part of String(k.expr || '').split(/\s+AND\s+(?![^(]*\))/i)) {
      const e = part.trim().replace(/^\((.*)\)$/, '$1');
      let m;
      if ((m = /^([\w$#."`[\]]+)\s+IN\s*\(([^)]*)\)$/i.exec(e)) && id(m[1]) === name) out.list = m[2].split(',').map((x) => x.trim()).map((x) => (/^'.*'$/.test(x) ? x.slice(1, -1).replace(/''/g, "'") : Number(x)));
      else if ((m = /^([\w$#."`[\]]+)\s+BETWEEN\s+(-?[\d.]+)\s+AND\s+(-?[\d.]+)$/i.exec(e)) && id(m[1]) === name) { out.min = +m[2]; out.max = +m[3]; }
      else if ((m = /^([\w$#."`[\]]+)\s*(>=|>|<=|<)\s*(-?[\d.]+)$/.exec(e)) && id(m[1]) === name) {
        if (m[2][0] === '>') { out.min = +m[3]; out.minEx = m[2] === '>'; } else { out.max = +m[3]; out.maxEx = m[2] === '<'; }
      } else if ((m = /^([\w$#."`[\]]+)\s+IS\s+JSON$/i.exec(e)) && id(m[1]) === name) out.json = true;
      else if ((m = /^([\w$#."`[\]]+)\s*(>=|>)\s*([A-Za-z_][\w$#."`[\]]*)$/.exec(e)) && id(m[1]) === name) out.after.push({ col: id(m[3]), strict: m[2] === '>' });
      else if ((m = /^([\w$#."`[\]]+)\s*(<=|<)\s*([A-Za-z_][\w$#."`[\]]*)$/.exec(e)) && id(m[3]) === name) out.after.push({ col: id(m[1]), strict: m[2] === '<' });
      else if ((m = /^([\w$#."`[\]]+)\s*(<>|!=)\s*([A-Za-z_][\w$#."`[\]]*)$/.exec(e)) && (id(m[1]) === name || id(m[3]) === name)) out.differs.push(id(m[1]) === name ? id(m[3]) : id(m[1]));
    }
  }
  return out;
}

// parents first; a key that closes a loop is left empty when it may be
function insertOrder(d, ids) {
  const left = new Set(ids), order = [], broken = [];
  const deps = (id) => d.relations.filter((r) => r.to === id && r.from !== id && left.has(r.from));
  while (left.size) {
    const ready = [...left].filter((id) => !deps(id).length);
    if (ready.length) { for (const id of ready) { order.push(id); left.delete(id); } continue; }
    // a loop: start from the table whose keys into the loop may be NULL
    const t = d.tables.find((x) => left.has(x.id) && deps(x.id).every((r) => r.cols.every((p) => !x.columns.find((c) => c.id === p.child)?.nn && !x.columns.find((c) => c.id === p.child)?.pk)))
      || d.tables.find((x) => left.has(x.id));
    for (const r of deps(t.id)) broken.push(r.id);
    order.push(t.id); left.delete(t.id);
  }
  return { order, broken: new Set(broken) };
}

const pad = (n, w) => String(n).padStart(w, '0');
function lit(v, kind, dialect) {
  if (v === null || v === undefined) return 'NULL';
  if (kind === 'bool') return dialect === 'postgresql' ? (v ? 'TRUE' : 'FALSE') : v ? '1' : '0';
  if (typeof v === 'number') return String(v);
  if (v instanceof Date) {
    const day = `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1, 2)}-${pad(v.getUTCDate(), 2)}`;
    const full = `${day} ${pad(v.getUTCHours(), 2)}:${pad(v.getUTCMinutes(), 2)}:${pad(v.getUTCSeconds(), 2)}`;
    if (kind === 'date') return dialect === 'oracle' ? `DATE '${day}'` : `'${day}'`;
    if (kind === 'time') return `'${full.slice(11)}'`;
    return dialect === 'oracle' ? `TO_DATE('${full}', 'YYYY-MM-DD HH24:MI:SS')` : `'${full}'`;
  }
  return `${dialect === 'mssql' && /[^\x00-\x7f]/.test(v) ? 'N' : ''}'${String(v).replace(/'/g, "''")}'`;
}

// rows: default count; counts: { tableId: n }; from/to: 'YYYY-MM-DD'
export function generateDummy(d, { dialect = 'mysql', rows = 10, counts = {}, from = '2024-01-01', to = '2024-12-31', seed = 1, tables = null } = {}) {
  const R = rng(seed);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const int = (a, b) => a + Math.floor(R() * (b - a + 1));
  const t0 = Date.parse(`${from}T00:00:00Z`) || Date.UTC(2024, 0, 1), t1 = (Date.parse(`${to}T23:59:59Z`) || Date.UTC(2024, 11, 31)) ;
  const when = () => new Date(t0 + Math.floor(R() * Math.max(1, t1 - t0) / 60000) * 60000);
  const ids = (tables ? d.tables.filter((t) => tables.has(t.id)) : d.tables).map((t) => t.id);
  const { order, broken } = insertOrder(d, ids);
  const data = new Map(); // table id -> rows: [{colId: value}]
  const notes = [], out = [];
  const headName = { mysql: 'MySQL / MariaDB', postgresql: 'PostgreSQL', oracle: 'Oracle', mssql: 'SQL Server', sqlite: 'SQLite' }[dialect];
  out.push(`-- ${d.name || 'ERD'} 테스트 데이터 (${headName})`, `-- 부모 테이블부터 넣어요: ${order.map((id) => d.tables.find((t) => t.id === id).physical).join(' → ')}`, '');
  for (const tid of order) {
    const t = d.tables.find((x) => x.id === tid);
    const n = Math.max(0, Math.min(1000, Math.floor(Number(counts[tid] ?? rows) || 0)));
    if (!n || !t.columns.length) continue;
    const info = new Map(t.columns.map((c) => [c.id, typeInfo(d, c, dialect)]));
    const rules = new Map(t.columns.map((c) => [c.id, columnRules(t, c)]));
    const rels = d.relations.filter((r) => r.to === tid && r.cols.length);
    const fkOf = new Map(); // child col id -> relation
    for (const r of rels) for (const p of r.cols) fkOf.set(p.child, r);
    const uniqSets = [...t.columns.filter((c) => c.uq || (c.pk && t.columns.filter((k) => k.pk).length === 1)).map((c) => [c.id]),
      ...(t.uniques || []).map((u) => u.cols)];
    const pkIds = t.columns.filter((c) => c.pk).map((c) => c.id);
    if (pkIds.length > 1) uniqSets.push(pkIds);
    const seen = uniqSets.map(() => new Set());
    const person = PERSON_T.test(t.physical) || PERSON_T.test(t.logical || '');
    const label = (t.logical || t.physical).slice(0, 20);
    const made = [];
    const missing = new Set();
    let tries = 0;
    for (let i = 0; made.length < n && tries < n * 20; i++, tries++) {
      const row = {};
      const k = made.length + 1;
      // foreign keys: one parent row per relation, all its key columns together
      for (const r of rels) {
        const parentRows = data.get(r.from);
        const self = r.from === tid;
        let src = null;
        if (self) src = made.length ? made[int(0, made.length - 1)] : null;
        else if (parentRows?.length) src = parentRows[int(0, parentRows.length - 1)];
        const nullable = r.cols.every((p) => { const c = t.columns.find((x) => x.id === p.child); return c && !c.nn && !c.pk; });
        if (!src) {
          // no parent rows made here: empty when it may be, else 1 (the parent's first row, if it is there)
          if (!nullable && !self && !missing.has(r.id)) { missing.add(r.id); notes.push(`${t.physical}: 여기서 만든 ${d.tables.find((x) => x.id === r.from)?.physical || '?'} 행이 없어 외래키 값을 1로 넣었어요. 그 부모 행이 DB에 있어야 해요.`); }
          for (const p of r.cols) row[p.child] = nullable || self ? null : 1;
          continue;
        }
        for (const p of r.cols) row[p.child] = src[p.parent];
      }
      for (const c of t.columns) {
        if (c.id in row) continue;
        const ti = info.get(c.id), ru = rules.get(c.id);
        row[c.id] = value(c, ti, ru, k);
      }
      // a self key that must not be empty points at its own row
      for (const r of rels.filter((x) => x.from === tid)) for (const p of r.cols) if (row[p.child] == null && t.columns.find((x) => x.id === p.child)?.nn) row[p.child] = row[p.parent];
      // one column after another, and columns that must differ
      for (const c of t.columns) {
        const ru = rules.get(c.id);
        for (const a of ru.after) {
          const o = t.columns.find((x) => x.physical.toLowerCase() === a.col);
          if (!o || row[o.id] == null || row[c.id] == null) continue;
          if (row[o.id] instanceof Date) { if (row[c.id] <= row[o.id]) row[c.id] = new Date(+row[o.id] + int(1, 72) * 3600000); }
          else if (typeof row[o.id] === 'number' && !(row[c.id] > row[o.id] || (!a.strict && row[c.id] === row[o.id]))) row[c.id] = row[o.id] + 1;
        }
        for (const other of ru.differs) {
          const o = t.columns.find((x) => x.physical.toLowerCase() === other);
          if (o && row[o.id] === row[c.id] && row[c.id] != null) {
            const r = fkOf.get(c.id), rows = r && data.get(r.from);
            const alt = rows?.find((x) => x[r.cols.find((p) => p.child === c.id).parent] !== row[o.id]);
            if (alt) for (const p of r.cols) row[p.child] = alt[p.parent];
            else if (typeof row[c.id] === 'number') row[c.id] += 1;
          }
        }
      }
      // UNIQUE and keys: a repeat is made again
      const keys = uniqSets.map((cols) => (cols.some((id) => row[id] == null) ? null : JSON.stringify(cols.map((id) => (row[id] instanceof Date ? +row[id] : row[id])))));
      if (keys.some((x, j) => x && seen[j].has(x))) continue;
      keys.forEach((x, j) => x && seen[j].add(x));
      made.push(row);
    }
    if (made.length < n) notes.push(`${t.physical}: 겹치지 않는 값으로는 ${made.length}행까지만 만들 수 있었어요 (UNIQUE·기본키 조합이 부족).`);
    data.set(tid, made);
    if (!made.length) continue;
    const ai = t.columns.filter((c) => c.ai);
    const tq = q(t.physical, dialect);
    const cols = t.columns.map((c) => q(c.physical, dialect)).join(', ');
    out.push(`-- ${t.logical && t.logical !== t.physical ? `${t.logical} (${t.physical})` : t.physical}: ${made.length}행`);
    if (ai.length && dialect === 'mssql') out.push(`SET IDENTITY_INSERT ${tq} ON;`);
    for (const row of made) out.push(`INSERT INTO ${tq} (${cols}) VALUES (${t.columns.map((c) => lit(row[c.id], info.get(c.id).kind, dialect)).join(', ')});`);
    if (ai.length && dialect === 'mssql') out.push(`SET IDENTITY_INSERT ${tq} OFF;`);
    // pg_get_serial_sequence reads the table as SQL (folded like the script) but the column as
    // its stored name: an unquoted column is stored in lower case
    const stored = (n) => (q(n, dialect) === n ? n.toLowerCase() : n);
    if (ai.length && dialect === 'postgresql') for (const c of ai) out.push(`SELECT setval(pg_get_serial_sequence('${tq.replace(/'/g, "''")}', '${stored(c.physical).replace(/'/g, "''")}'), (SELECT MAX(${q(c.physical, dialect)}) FROM ${tq}));`);
    // the identity carries on after the rows put in by hand (Oracle 12c+)
    if (ai.length && dialect === 'oracle') for (const c of ai) out.push(`ALTER TABLE ${tq} MODIFY ${q(c.physical, dialect)} GENERATED BY DEFAULT AS IDENTITY (START WITH LIMIT VALUE);`);
    out.push('');

    function value(c, ti, ru, k) {
      if (ru.list?.length) return ru.list[(k - 1 + int(0, ru.list.length - 1)) % ru.list.length];
      if (ru.json || ti.kind === 'json') return `{"sample": ${k}}`;
      const nm = `${String(c.physical).toLowerCase()} ${c.logical || ''}`;
      if (ti.kind === 'bool') return R() < 0.7;
      if (ti.kind === 'date' || ti.kind === 'datetime' || ti.kind === 'time') {
        if (/birth|생년|생일/.test(nm)) return new Date(Date.UTC(int(1970, 2005), int(0, 11), int(1, 28)));
        const v = when();
        if (ti.kind === 'date') v.setUTCHours(0, 0, 0, 0);
        return v;
      }
      if (ti.kind === 'blob') return null;
      if (ti.kind === 'int' || ti.kind === 'decimal') {
        const maxP = ti.p ? 10 ** (ti.p - (ti.s || 0)) - 1 : 1e9;
        let lo = ru.min ?? 0, hi = ru.max ?? null;
        if (ru.minEx) lo += ti.kind === 'int' ? 1 : 10 ** -(ti.s || 2);
        if (c.pk) return k;
        if (/price|amount|amt|fee|cost|salary|pay|금액|가격|요금|급여/.test(nm)) { hi ??= 100000; return Math.min(maxP, Math.max(lo, int(Math.ceil(Math.max(lo, 1000) / 100), Math.floor(hi / 100)) * 100)); }
        if (/qty|quantity|count|cnt|stock|수량|재고|개수/.test(nm)) hi ??= 100;
        if (/^lat|latitude|위도/.test(nm)) return +(37.4 + R() * 0.3).toFixed(Math.min(ti.s || 6, 6));
        if (/^(lng|lon)|longitude|경도/.test(nm)) return +(126.8 + R() * 0.4).toFixed(Math.min(ti.s || 6, 6));
        if (/year|연도/.test(nm)) return int(2015, 2025);
        if (/age|나이/.test(nm)) return int(18, 70);
        if (/rate|ratio|score|confidence|percent|비율|점수/.test(nm) && hi == null) hi = /confidence/.test(nm) ? 1 : 100;
        if (/order|sort|seq|순서|순번/.test(nm)) return k;
        hi ??= Math.min(maxP, ti.kind === 'int' ? 1000 : 1000);
        hi = Math.min(hi, maxP);
        if (ru.maxEx) hi -= ti.kind === 'int' ? 1 : 10 ** -(ti.s || 2);
        if (hi < lo) hi = lo;
        if (ti.kind === 'int') return int(Math.ceil(lo), Math.floor(hi));
        const sc = Math.min(ti.s || 2, 4);
        return +(lo + R() * (hi - lo)).toFixed(sc);
      }
      // text
      const L = ti.len || 255;
      const W = words(c.physical);
      let v;
      if (L <= 2 && /(^|_)(yn|flag)$|^is_|^has_|^use|여부|사용|삭제/.test(nm)) v = R() < 0.8 ? 'Y' : 'N';
      else if (/gender|sex|성별/.test(nm)) v = L >= 4 ? pick(['MALE', 'FEMALE']) : pick(['M', 'F']);
      else if (/e_?mail|이메일/.test(nm)) v = `user${k}@example.com`;
      else if (/phone|tel|mobile|hp|cell|연락처|전화|휴대/.test(nm)) v = `010-${pad(int(1000, 9999), 4)}-${pad(int(1000, 9999), 4)}`;
      else if (/zip|post|우편/.test(nm)) v = pad(int(1000, 63000), 5);
      else if (/addr|address|주소/.test(nm)) v = /detail|상세/.test(nm) ? `${int(1, 20)}층 ${int(101, 999)}호` : `${pick(CITY)} ${int(1, 300)}`;
      else if (/pass|pwd|passwd|비밀번호|암호/.test(nm)) v = L >= 60 ? `$2a$10$${'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789./'.slice(0, 53)}` : `pass${k}!`;
      else if (/login|username|user_?id|account|아이디/.test(nm) && !c.pk) v = `user${k}`;
      else if (/nick|별명|닉네임/.test(nm)) v = `${pick(ADJ)}${pick(NOUN)}${k}`;
      else if ((W.includes('name') || /이름|성명|^nm$|_nm$/.test(nm)) && person) v = pick(SUR) + pick(GIVEN);
      else if (/title|subject|제목/.test(nm)) v = `${label} 제목 ${k}`;
      else if (/content|body|desc|remark|memo|note|comment|내용|설명|비고|메모/.test(nm)) v = `${label} 샘플 내용 ${k}`;
      else if (/url|link|image|img|file|path|photo|thumbnail|이미지|파일|사진/.test(nm)) v = `https://example.com/${W[0] || 'file'}/${k}.png`;
      else if (/status|state|상태/.test(nm)) v = L >= 6 ? pick(['ACTIVE', 'ACTIVE', 'READY', 'DONE']) : pick(['A', 'R', 'D']);
      else if (/type|kind|category|유형|종류|구분/.test(nm)) v = L >= 4 ? `TYPE${int(1, 3)}` : String(int(1, 3));
      else if (/code|_cd$|코드/.test(nm) || c.pk || c.uq) v = `${(W[0] || 'C').slice(0, 1).toUpperCase()}${pad(k, Math.max(1, Math.min(4, L - 1)))}`;
      else if (W.includes('name') || /이름|명$/.test(nm)) v = `${label} ${k}`;
      else v = `${(c.logical || c.physical).slice(0, 12)} ${k}`;
      return fit(v, ti);
    }
  }
  if (dialect === 'oracle' || dialect === 'postgresql') out.push('COMMIT;', '');
  if (notes.length) out.push('-- 참고:', ...notes.map((x) => `--   ${x}`), '');
  return { sql: out.join('\n'), notes, order: order.map((id) => d.tables.find((t) => t.id === id).physical), rows: Object.fromEntries([...data].map(([id, r]) => [d.tables.find((t) => t.id === id).physical, r.length])), data };
}
