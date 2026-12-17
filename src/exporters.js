// File exports that need no library: a stored (uncompressed) zip, an .xlsx table
// definition workbook built on it, and TypeScript types for the tables.
import { colType, fkColumnIds } from './render.js';
import { designDocs } from './docs.js';

const enc = new TextEncoder();
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const csize = central.reduce((a, x) => a + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, csize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

// ---------------------------------------------------------------- xlsx
const x = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colName = (i) => { let s = ''; i += 1; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

// sheet: { name, rows: [[value | {v, s}]], widths: [chars], merges: ['A1:K1'] }
// styles: 0 plain, 1 header, 2 bordered, 3 title, 4 bordered centre
export function xlsx(sheets) {
  const sheetXml = (sh) => {
    const rows = sh.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((cell, ci) => {
      if (cell == null || cell === '') return cell && cell.s ? `<c r="${colName(ci)}${ri + 1}" s="${cell.s}"/>` : '';
      const v = typeof cell === 'object' ? cell.v : cell;
      const s = typeof cell === 'object' && cell.s ? ` s="${cell.s}"` : '';
      if (v == null || v === '') return `<c r="${colName(ci)}${ri + 1}"${s}/>`;
      if (typeof v === 'number') return `<c r="${colName(ci)}${ri + 1}"${s}><v>${v}</v></c>`;
      return `<c r="${colName(ci)}${ri + 1}"${s} t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
    }).join('')}</row>`).join('');
    const cols = sh.widths ? `<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const merges = sh.merges && sh.merges.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"/></sheetViews>${cols}<sheetData>${rows}</sheetData>${merges}</worksheet>`;
  };
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="10"/><name val="맑은 고딕"/></font><font><b/><sz val="10"/><name val="맑은 고딕"/></font><font><b/><sz val="13"/><name val="맑은 고딕"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDE4EE"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF9AA4B2"/></left><right style="thin"><color rgb="FF9AA4B2"/></right><top style="thin"><color rgb="FF9AA4B2"/></top><bottom style="thin"><color rgb="FF9AA4B2"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ];
  const b = zip(files);
  return new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// 테이블 정의서: a list of tables, then every table's columns
export function tableWorkbook(d) {
  const fks = fkColumnIds(d);
  const H = (v) => ({ v, s: 1 }), B = (v) => ({ v, s: 2 }), C = (v) => ({ v, s: 4 });
  const list = [[{ v: `${d.name || '다이어그램'} — 테이블 목록`, s: 3 }], [], [H('No'), H('논리명'), H('물리명'), H('컬럼 수'), H('설명')]];
  d.tables.forEach((t, i) => list.push([C(i + 1), B(t.logical || ''), B(t.physical), C(t.columns.length), B(t.comment || '')]));
  const def = [[{ v: `${d.name || '다이어그램'} — 테이블 정의서`, s: 3 }], []];
  const merges = [];
  for (const t of d.tables) {
    const r = def.length + 1;
    def.push([H('테이블'), { v: `${t.logical || t.physical} (${t.physical})`, s: 2 }, B(''), B(''), B(''), B(''), B(''), B(''), B(''), B(''), B('')]);
    merges.push(`B${r}:K${r}`);
    if (t.comment) { const r2 = def.length + 1; def.push([H('설명'), B(t.comment), B(''), B(''), B(''), B(''), B(''), B(''), B(''), B(''), B('')]); merges.push(`B${r2}:K${r2}`); }
    def.push(['No', '논리명', '물리명', '데이터 타입', 'PK', 'FK', 'NOT NULL', 'UNIQUE', 'AI', '기본값', '설명'].map(H));
    t.columns.forEach((c, i) => {
      const dom = c.domainId ? d.domains.find((y) => y.id === c.domainId) : null;
      def.push([C(i + 1), B(c.logical || ''), B(c.physical), B(colType(d, c) + (dom ? ` (${dom.name})` : '')), C(c.pk ? 'Y' : ''), C(fks.has(c.id) ? 'Y' : ''), C(c.nn || c.pk ? 'Y' : ''), C(c.uq ? 'Y' : ''), C(c.ai ? 'Y' : ''), B(c.def || ''), B(c.comment || '')]);
    });
    def.push([]);
  }
  const rels = [[{ v: '관계', s: 3 }], [], [H('부모 테이블'), H('자식 테이블'), H('외래키 컬럼'), H('카디널리티'), H('식별 관계')]];
  for (const r of d.relations) {
    const p = d.tables.find((t) => t.id === r.from), c = d.tables.find((t) => t.id === r.to);
    if (!p || !c) continue;
    const cols = r.cols.map((x2) => c.columns.find((k) => k.id === x2.child)?.physical).filter(Boolean).join(', ');
    rels.push([B(p.physical), B(c.physical), B(cols), C(r.card), C(r.identifying ? 'Y' : '')]);
  }
  // the other design documents, one sheet each
  const docs = designDocs(d);
  const sheet = (x, widths) => ({ name: x.title.slice(0, 31), rows: [[{ v: `${d.name || '다이어그램'} — ${x.title}`, s: 3 }], [], x.head.map(H), ...x.rows.map((r) => r.map((v) => (typeof v === 'number' ? C(v) : B(v))))], widths });
  return xlsx([
    { name: '테이블 목록', rows: list, widths: [6, 24, 24, 10, 50] },
    { name: '테이블 정의서', rows: def, widths: [8, 20, 20, 18, 6, 6, 10, 8, 6, 18, 36], merges },
    { name: '관계', rows: rels, widths: [22, 22, 26, 12, 10] },
    sheet(docs.columns, [18, 6, 20, 20, 16, 5, 22, 8, 7, 8, 14, 22, 12, 30]),
    sheet(docs.dictionary, [22, 24, 18, 30, 30, 18]),
    sheet(docs.constraints, [20, 30, 13, 26, 40]),
    sheet(docs.indexes, [20, 30, 8, 30, 22]),
  ]);
}

// ---------------------------------------------------------------- TypeScript
const pascal = (s) => String(s).replace(/(^|[^A-Za-z0-9]+)([A-Za-z0-9])/g, (_, a, b) => b.toUpperCase()).replace(/^[0-9]/, '_$&') || 'Table';
const ident = (s) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s) ? s : JSON.stringify(s));
export function tsType(type) {
  const t = String(type || '').toUpperCase();
  if (/BOOL|^BIT(\(1\))?$/.test(t) || t === 'TINYINT(1)') return 'boolean';
  if (/INT|DECIMAL|NUMERIC|NUMBER|DOUBLE|FLOAT|REAL|SERIAL|MONEY/.test(t)) return 'number';
  if (/DATE|TIME/.test(t)) return 'Date';
  if (/JSON/.test(t)) return 'unknown';
  if (/BLOB|BINARY|BYTEA/.test(t)) return 'Uint8Array';
  return 'string';
}
export function typescript(d) {
  const out = [`// ${d.name || 'diagram'} — TypeScript types for ${d.tables.length} tables`, ''];
  for (const t of d.tables) {
    const doc = [t.logical && t.logical !== t.physical ? t.logical : '', t.comment || ''].filter(Boolean).join(' — ');
    if (doc) out.push(`/** ${doc.replace(/\*\//g, '* /')} */`);
    out.push(`export interface ${pascal(t.physical)} {`);
    for (const c of t.columns) {
      const cdoc = [c.logical && c.logical !== c.physical ? c.logical : '', c.comment || ''].filter(Boolean).join(' — ');
      if (cdoc) out.push(`  /** ${cdoc.replace(/\*\//g, '* /')} */`);
      const nullable = !c.nn && !c.pk;
      out.push(`  ${ident(c.physical)}${nullable ? '?' : ''}: ${tsType(colType(d, c))}${nullable ? ' | null' : ''};`);
    }
    out.push('}', '');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- PNG
// Draws the diagram through an SVG <foreignObject>: the page's own CSS is inlined,
// fonts become data: URLs, so the canvas is never tainted.
const fontCache = new Map();
async function dataUrl(url) {
  if (!fontCache.has(url)) {
    fontCache.set(url, fetch(url).then((r) => r.blob()).then((b) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); })).catch(() => null));
  }
  return fontCache.get(url);
}
async function inlineCss() {
  const out = [];
  for (const sh of document.styleSheets) {
    let rules;
    try { rules = sh.cssRules; } catch { continue; }
    for (const r of rules) {
      let txt = r.cssText;
      if (r instanceof CSSFontFaceRule) {
        // the bundler may already have inlined the fonts as data: URLs, whose `;base64` would cut a
        // regex on `src:[^;]+;` short and leave an unclosed string that swallows every later rule;
        // so the rule is rebuilt from its declarations instead of patched as text
        const src = r.style.getPropertyValue('src');
        const m = src.match(/url\(\s*(["']?)([^"')]+)\1\s*\)\s*format\(\s*["']?woff2["']?\s*\)/);
        if (!m) continue;
        const d = m[2].startsWith('data:') ? m[2] : await dataUrl(new URL(m[2], sh.href || location.href).href);
        if (!d) continue;
        const decls = [];
        for (let i = 0; i < r.style.length; i++) {
          const p = r.style[i];
          if (p !== 'src') decls.push(`${p}: ${r.style.getPropertyValue(p)};`);
        }
        decls.push(`src: url("${d}") format("woff2");`);
        txt = `@font-face { ${decls.join(' ')} }`;
      }
      out.push(txt);
    }
  }
  return out.join('\n');
}

export async function diagramPng(world, box, { bg = '#282828', scale = 2 } = {}) {
  const w = Math.ceil(box.w), h = Math.ceil(box.h);
  scale = Math.max(0.5, Math.min(scale, 8000 / w, 8000 / h));
  const css = await inlineCss();
  // rebuild the ancestors' classes so selectors such as `.ed-canvas .tbl` still match
  let html = world.cloneNode(true);
  html.removeAttribute('id');
  html.querySelectorAll('.marquee,.sh-port,.sh-resize,.rcur,.rsel,.rsel-tag,.sh-rot,.cbadges,.ttools,.relzones,.canvas-bounds').forEach((n) => n.remove());
  html.querySelectorAll('.fk-hl,.fk-hl-p,.fk-hl-c,.rowsel,.hl,.rel-src,.rel-tgt').forEach((n) => n.classList.remove('fk-hl', 'fk-hl-p', 'fk-hl-c', 'rowsel', 'hl', 'rel-src', 'rel-tgt'));
  html.style.cssText = `position:absolute;left:0;top:0;transform:translate(${-box.x}px,${-box.y}px);transform-origin:0 0;`;
  for (let p = world.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    const wrap = document.createElement('div');
    if (p.className && typeof p.className === 'string') wrap.className = p.className;
    if (p.id) wrap.id = p.id;
    wrap.style.cssText = 'position:relative;left:0;top:0;width:100%;height:100%;overflow:visible;transform:none;margin:0;padding:0;border:0;background:none;display:block;';
    wrap.appendChild(html);
    html = wrap;
  }
  const root = document.createElement('div');
  root.setAttribute('style', `width:${w}px;height:${h}px;position:relative;overflow:hidden;background:${bg};font-family:Lato,'Malgun Gothic','Apple SD Gothic Neo',sans-serif`);
  const st = document.createElement('style');
  st.textContent = css;
  root.append(st, html);
  // XMLSerializer escapes & and < inside the CSS and the text, which raw string building would not
  const xml = new XMLSerializer().serializeToString(root);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${xml}</foreignObject></svg>`;
  const img = new Image();
  img.decoding = 'sync';
  // Chrome taints a canvas drawn from a blob: SVG with foreignObject, but not from a data: URL
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  try {
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('render failed')); img.src = url; });
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const g = c.getContext('2d');
    g.scale(scale, scale);
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
  } finally { img.src = ''; }
}
