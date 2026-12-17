// The design documents of an ERD, as tables of rows: table list, table definitions, column
// definitions, data dictionary, relations, constraints and indexes. Written out as Markdown,
// CSV (one file per document) and HTML (to print as PDF, or open in Word).
import { colType, CARDS } from './render.js';
import { constraintNames } from './constraints.js';
import { checkFor } from './sql.js';

const yn = (b) => (b ? 'Y' : '');
export const DOC_PARTS = [
  ['tables', '테이블 목록'], ['definition', '테이블 정의서'], ['columns', '컬럼 정의서'], ['dictionary', '데이터 사전'],
  ['relations', '테이블 관계 정의서'], ['constraints', '제약조건 정의서'], ['indexes', '인덱스 정의서'],
];

// every document as { title, head, rows } (definition: one block per table)
export function designDocs(d, dialect = d.settings?.dialect || 'mysql') {
  const N = constraintNames(d, dialect);
  const T = (id) => d.tables.find((t) => t.id === id);
  const fkOf = new Map();
  for (const r of d.relations) for (const p of r.cols) {
    const pt = T(r.from), pc = pt?.columns.find((c) => c.id === p.parent);
    if (pt && pc) fkOf.set(p.child, `${pt.physical}.${pc.physical}`);
  }
  const dom = (c) => (c.domainId ? (d.domains || []).find((x) => x.id === c.domainId)?.name || '' : '');
  const def = (c) => c.def || (c.domainId ? (d.domains || []).find((x) => x.id === c.domainId)?.def || '' : '');
  const checksOf = (t, c) => (t.checks || []).filter((k) => new RegExp(`(^|[^\\w])${c.physical}([^\\w]|$)`, 'i').test(k.expr)).map((k) => k.expr).join('; ');
  const out = {};
  out.tables = { title: '테이블 목록', head: ['No', '논리명', '물리명', '컬럼 수', '기본키', '부모 테이블', '자식 테이블', '설명'],
    rows: d.tables.map((t, i) => [i + 1, t.logical || '', t.physical, t.columns.length, t.columns.filter((c) => c.pk).map((c) => c.physical).join(', '),
      [...new Set(d.relations.filter((r) => r.to === t.id && r.from !== t.id).map((r) => T(r.from)?.physical))].join(', '),
      [...new Set(d.relations.filter((r) => r.from === t.id && r.to !== t.id).map((r) => T(r.to)?.physical))].join(', '), t.comment || '']) };
  const colHead = ['No', '논리명', '물리명', '데이터 타입', 'PK', 'FK (참조)', 'NOT NULL', 'UNIQUE', '자동 증가', '기본값', 'CHECK', '도메인', '설명'];
  const colRow = (t, c, i) => [i + 1, c.logical || '', c.physical, colType(d, c), yn(c.pk), fkOf.get(c.id) || '', yn(c.nn || c.pk), yn(c.uq), yn(c.ai), def(c), checksOf(t, c), dom(c), c.comment || ''];
  out.definition = { title: '테이블 정의서', head: colHead, blocks: d.tables.map((t) => ({ title: `${t.logical ? `${t.logical} (${t.physical})` : t.physical}`, note: t.comment || '', rows: t.columns.map((c, i) => colRow(t, c, i)) })) };
  out.columns = { title: '컬럼 정의서', head: ['테이블', ...colHead], rows: d.tables.flatMap((t) => t.columns.map((c, i) => [t.physical, ...colRow(t, c, i)])) };
  // one line per term: the same logical name across tables, with how it is written and typed
  const terms = new Map();
  for (const t of d.tables) for (const c of t.columns) {
    const k = (c.logical || c.physical).trim();
    const e = terms.get(k) || { physical: new Set(), types: new Set(), tables: [], comment: '' };
    e.physical.add(c.physical); e.types.add(colType(d, c)); e.tables.push(t.physical); e.comment ||= c.comment || '';
    terms.set(k, e);
  }
  out.dictionary = { title: '데이터 사전', head: ['용어 (논리명)', '물리명', '데이터 타입', '쓰는 테이블', '설명', '확인'],
    rows: [...terms].sort((a, b) => a[0].localeCompare(b[0], 'ko')).map(([k, e]) => [k, [...e.physical].join(', '), [...e.types].join(', '), [...new Set(e.tables)].join(', '), e.comment,
      [...(e.physical.size > 1 ? ['물리명이 여러 가지'] : []), ...(e.types.size > 1 ? ['타입이 여러 가지'] : [])].join(', ')]) };
  out.relations = { title: '테이블 관계 정의서', head: ['제약조건 이름', '부모 테이블', '부모 컬럼', '자식 테이블', '외래키 컬럼', '카디널리티', '식별 관계', 'NULL 허용'],
    rows: d.relations.map((r) => {
      const p = T(r.from), c = T(r.to);
      if (!p || !c) return null;
      const fk = r.cols.map((x) => c.columns.find((k) => k.id === x.child)).filter(Boolean);
      return [N.fk.get(r.id) || '', p.physical, r.cols.map((x) => p.columns.find((k) => k.id === x.parent)?.physical).join(', '), c.physical, fk.map((k) => k.physical).join(', '),
        `1 : ${(CARDS[r.card] || CARDS['z-n']).label}`, yn(r.identifying), fk.every((k) => k.nn || k.pk) ? '' : 'Y'];
    }).filter(Boolean) };
  const cons = [];
  for (const t of d.tables) {
    const pk = t.columns.filter((c) => c.pk);
    if (pk.length) cons.push([t.physical, N.pk.get(t.id), 'PRIMARY KEY', pk.map((c) => c.physical).join(', '), '']);
    for (const c of t.columns) if (c.uq && !c.pk) cons.push([t.physical, N.uq.get(c.id), 'UNIQUE', c.physical, '']);
    for (const u of t.uniques || []) cons.push([t.physical, N.unique.get(u.id), 'UNIQUE', u.cols.map((id) => t.columns.find((c) => c.id === id)?.physical).join(', '), '']);
    for (const k of t.checks || []) cons.push([t.physical, N.check.get(k.id), 'CHECK', '', checkFor(k.expr, dialect).sql || `${k.expr} (이 DBMS에서는 만들지 않음)`]);
    for (const r of d.relations.filter((x) => x.to === t.id)) {
      const p = T(r.from);
      cons.push([t.physical, N.fk.get(r.id), 'FOREIGN KEY', r.cols.map((x) => t.columns.find((c) => c.id === x.child)?.physical).join(', '), `REFERENCES ${p?.physical} (${r.cols.map((x) => p?.columns.find((c) => c.id === x.parent)?.physical).join(', ')})`]);
    }
  }
  out.constraints = { title: '제약조건 정의서', head: ['테이블', '제약조건 이름', '종류', '컬럼', '조건 / 참조'], rows: cons };
  out.indexes = { title: '인덱스 정의서', head: ['테이블', '인덱스 이름', 'UNIQUE', '컬럼 / 식', '비고'],
    rows: d.tables.flatMap((t) => [
      ...(t.columns.some((c) => c.pk) ? [[t.physical, N.pk.get(t.id), 'Y', t.columns.filter((c) => c.pk).map((c) => c.physical).join(', '), '기본키가 만드는 인덱스']] : []),
      ...(t.indexes || []).map((x) => [t.physical, N.index.get(x.id), yn(x.unique), x.expr || x.cols.map((p) => (t.columns.find((c) => c.id === p.id)?.physical || '?') + (p.desc ? ' DESC' : '')).join(', '), x.expr ? '함수 기반 인덱스' : '']),
    ]) };
  return out;
}

const mdCell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const mdTable = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => ' --- ').join('|')}|`, ...rows.map((r) => `| ${r.map(mdCell).join(' | ')} |`)].join('\n');

export function docsMarkdown(d, parts = DOC_PARTS.map(([k]) => k), dialect) {
  const docs = designDocs(d, dialect);
  const out = [`# ${d.name || 'ERD'} 데이터베이스 설계서`, '', `테이블 ${d.tables.length}개 · 컬럼 ${d.tables.reduce((n, t) => n + t.columns.length, 0)}개 · 관계 ${d.relations.length}개`, ''];
  for (const k of parts) {
    const x = docs[k];
    if (!x) continue;
    out.push(`## ${x.title}`, '');
    if (x.blocks) for (const b of x.blocks) out.push(`### ${b.title}`, '', ...(b.note ? [b.note, ''] : []), mdTable(x.head, b.rows), '');
    else out.push(x.rows.length ? mdTable(x.head, x.rows) : '(없음)', '');
  }
  return out.join('\n');
}

const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// one CSV per document, with a BOM so Excel reads Korean
export function docsCsv(d, parts = DOC_PARTS.map(([k]) => k), dialect) {
  const docs = designDocs(d, dialect);
  return parts.filter((k) => docs[k]).map((k) => {
    const x = docs[k];
    const rows = x.blocks ? x.blocks.flatMap((b) => b.rows.map((r) => [b.title, ...r])) : x.rows;
    const head = x.blocks ? ['테이블', ...x.head] : x.head;
    return { name: `${x.title}.csv`, data: '\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') };
  });
}

const h = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// a document to print (PDF) or open in Word; image: a PNG data URL of the diagram
export function docsHtml(d, parts = DOC_PARTS.map(([k]) => k), { dialect, image = '' } = {}) {
  const docs = designDocs(d, dialect);
  const table = (head, rows) => `<table><thead><tr>${head.map((x) => `<th>${h(x)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${h(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const body = parts.filter((k) => docs[k]).map((k) => {
    const x = docs[k];
    return `<h2>${h(x.title)}</h2>${x.blocks ? x.blocks.map((b) => `<h3>${h(b.title)}</h3>${b.note ? `<p>${h(b.note)}</p>` : ''}${table(x.head, b.rows)}`).join('') : x.rows.length ? table(x.head, x.rows) : '<p>(없음)</p>'}`;
  }).join('\n');
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${h(d.name || 'ERD')} 데이터베이스 설계서</title>
<style>body{font-family:'Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',sans-serif;font-size:10pt;color:#111;margin:24px}h1{font-size:18pt}h2{font-size:14pt;margin-top:28px;border-bottom:2px solid #333;padding-bottom:4px;page-break-after:avoid}h3{font-size:11pt;margin:16px 0 6px}
table{border-collapse:collapse;width:100%;margin-bottom:10px;page-break-inside:auto}th,td{border:1px solid #888;padding:3px 5px;text-align:left;vertical-align:top}th{background:#e8e8f0}tr{page-break-inside:avoid}img{max-width:100%;border:1px solid #ccc}
@media print{body{margin:0}h2{page-break-before:always}h2:first-of-type{page-break-before:auto}}</style></head>
<body><h1>${h(d.name || 'ERD')} 데이터베이스 설계서</h1><p>테이블 ${d.tables.length}개 · 컬럼 ${d.tables.reduce((n, t) => n + t.columns.length, 0)}개 · 관계 ${d.relations.length}개 · ${new Date().toLocaleDateString('ko-KR')}</p>
${image ? `<h2>ERD</h2><img src="${image}" alt="ERD">` : ''}
${body}</body></html>`;
}
