// The ERD as a picture for the AI connection: an SVG drawn like the editor's canvas (dark theme,
// both names, the editor's own relation lines and crow's feet from render.js), and a layout check
// in words (overlaps, crossing lines, lines through tables) for AIs that cannot see images.
// No DOM here: text widths are estimated from the font's shapes, close to the editor's sizes.
import { ownInk, tableInks } from '../colors.js';
import { themeOf, memoFill, memoInk, REL_COLORS, fkColumnIds, connectionPorts, relationPath, relationSvg } from '../render.js';

export const FONT = 'ERD Sans';
const BG = '#282828';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// advance width of one character in em, close to Noto Sans KR
function em(ch) {
  const c = ch.codePointAt(0);
  if (c >= 0x1100 && (c <= 0x11ff || (c >= 0x2e80 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60))) return 0.92;
  if (' '.includes(ch)) return 0.22;
  if ('ilI.,:;|!\'`'.includes(ch)) return 0.26;
  if ('fjrt()[]{}/\\-'.includes(ch)) return 0.36;
  if ('mwMW@%'.includes(ch)) return 0.84;
  if (/[A-Z]/.test(ch)) return 0.64;
  if (/[0-9]/.test(ch)) return 0.55;
  if (/[a-z]/.test(ch)) return 0.53;
  return 0.6;
}
export const textW = (s, size) => Math.ceil([...String(s ?? '')].reduce((n, ch) => n + em(ch), 0) * size * 1.04);

const HEAD = 26, ROW = 20, PAD = 3;
const typeOf = (d, c) => (c.domainId && d.domains.find((x) => x.id === c.domainId)?.type) || c.type || '';

// the boxes the editor would draw: { id: { x, y, w, h, rows: { colId: centre y } , cols: [widths] } }
export function layout(d) {
  const showDomain = (d.domains || []).length > 0 && d.tables.some((t) => t.columns.some((c) => c.domainId));
  const rects = {};
  for (const t of d.tables) {
    const cells = t.columns.map((c) => {
      const dm = c.domainId && d.domains.find((x) => x.id === c.domainId);
      return [c.logical || c.physical, c.physical, ...(showDomain ? [dm ? dm.name : ''] : []), typeOf(d, c)];
    });
    const n = 3 + (showDomain ? 1 : 0);
    const widths = [32, ...Array.from({ length: n }, (_, i) => Math.max(30, ...cells.map((r) => textW(r[i], 13) + 10)))];
    const inner = widths.reduce((a, b) => a + b, 0) + 2 * (widths.length - 1);
    const head = textW(t.logical || t.physical, 14) + 30 + textW(t.physical, 14) + 4;
    const w = Math.max(162, inner + 2 * PAD - 4 + 4, head + 2 * PAD);
    const rows = {};
    t.columns.forEach((c, i) => { rows[c.id] = HEAD + i * ROW + 9; });
    const h = HEAD + Math.max(1, t.columns.length) * ROW + PAD - 2;
    rects[t.id] = { x: t.x || 0, y: t.y || 0, w, h, rows, widths, cells, showDomain };
  }
  return rects;
}

function keyIcon(x, y, color) {
  return `<g transform="translate(${x},${y})" stroke="${color}" stroke-width="2" fill="none"><circle cx="5" cy="6" r="3.6"/><path d="M8.6 6 H20 M14 6 v3.5 M17.5 6 v3"/></g>`;
}
function tableSvg(d, t, r, fks) {
  const th = themeOf(t.color), ink = tableInks(ownInk(t), th);
  const out = [`<g><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${th.head}"/>`,
    `<text x="${r.x + PAD + 2}" y="${r.y + 18}" font-size="14" font-weight="700" fill="${ink.head}">${esc(t.logical || t.physical)}</text>`,
    `<text x="${r.x + r.w - PAD - 2}" y="${r.y + 18}" font-size="14" text-anchor="end" fill="${ink.headDim}">${esc(t.physical)}</text>`];
  const extra = r.w - 2 * PAD - (r.widths.reduce((a, b) => a + b, 0) + 2 * (r.widths.length - 1));
  const widths = r.widths.map((w, i) => (i === r.widths.length - 1 ? w + Math.max(0, extra) : w));
  t.columns.forEach((c, i) => {
    const y = r.y + HEAD + i * ROW;
    const fk = fks.has(c.id);
    const fill = c.pk ? th.pk : th.body;
    let x = r.x + PAD;
    widths.forEach((w, k) => {
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="18" fill="${fill}"/>`);
      if (k === 0) {
        const kc = c.pk && fk ? ink.keyBoth : c.pk ? ink.key : fk ? '#e8a3ae' : '';
        if (kc) out.push(keyIcon(x + 5, y + 3, kc));
      } else {
        const v = r.cells[i][k - 1];
        if (v) out.push(`<text x="${x + 5}" y="${y + 14}" font-size="13" fill="${c.pk ? ink.pk : ink.body}">${esc(v)}</text>`);
      }
      x += w + 2;
    });
  });
  out.push('</g>');
  return out.join('');
}
function wrap(text, width, size) {
  const lines = [];
  for (const para of String(text || '').split('\n')) {
    let cur = '';
    for (const ch of [...para]) {
      if (textW(cur + ch, size) > width && cur) { lines.push(cur); cur = ''; }
      cur += ch;
    }
    lines.push(cur);
  }
  return lines;
}
function memoSvg(m) {
  const w = m.w || 260, h = m.h || 140;
  const lines = wrap(m.text, w - 20, 14).slice(0, Math.max(1, Math.floor((h - 16) / 20)));
  return `<g><rect x="${m.x}" y="${m.y}" width="${w}" height="${h}" rx="2" fill="${memoFill(m.color)}"/>${lines.map((l, i) => `<text x="${m.x + 10}" y="${m.y + 23 + i * 20}" font-size="14" fill="${memoInk(m)}">${esc(l)}</text>`).join('')}</g>`;
}

// focus: table names to show (with what touches them); otherwise the whole ERD
export function toSvg(d, { focus = null, maxSide = 2400 } = {}) {
  const rects = layout(d);
  let tables = d.tables, memos = d.memos || [];
  if (focus && focus.length) {
    const want = new Set(focus.map((n) => String(n).toLowerCase()));
    const ids = new Set(d.tables.filter((t) => want.has(t.physical.toLowerCase()) || want.has(String(t.logical || '').toLowerCase())).map((t) => t.id));
    if (!ids.size) return null;
    for (const r of d.relations) if (ids.has(r.from) || ids.has(r.to)) { ids.add(r.from); ids.add(r.to); }
    tables = d.tables.filter((t) => ids.has(t.id));
    memos = [];
  }
  const boxes = [...tables.map((t) => rects[t.id]), ...memos.map((m) => ({ x: m.x, y: m.y, w: m.w || 260, h: m.h || 140 }))];
  if (!boxes.length) boxes.push({ x: 0, y: 0, w: 400, h: 200 });
  const margin = 60;
  const x0 = Math.min(...boxes.map((b) => b.x)) - margin, y0 = Math.min(...boxes.map((b) => b.y)) - margin - 30;
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + margin, y1 = Math.max(...boxes.map((b) => b.y + b.h)) + margin;
  const W = x1 - x0, H = y1 - y0;
  const scale = Math.min(2, maxSide / Math.max(W, H));
  const keep = new Set(tables.map((t) => t.id));
  const rels = d.relations.filter((r) => keep.has(r.from) && keep.has(r.to));
  const sub = { ...d, relations: rels };
  const ports = connectionPorts(rels, rects);
  const pairs = {};
  const lines = rels.map((r) => {
    const k = [r.from, r.to].sort().join('|');
    pairs[k] = (pairs[k] || 0) + 1;
    return relationSvg(sub, r, rects, { idx: pairs[k] - 1, ports, canvasBg: BG });
  }).join('').replace(/<polyline class="hit"[^>]*\/>/g, '');
  const fks = fkColumnIds(d);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W * scale)}" height="${Math.round(H * scale)}" viewBox="${x0} ${y0} ${W} ${H}" font-family="${FONT}">
<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="${BG}"/>
<text x="${x0 + 16}" y="${y0 + 30}" font-size="18" font-weight="700" fill="#ffffffcc">${esc(d.name || 'ERD')}${focus?.length ? ` · ${esc(focus.join(', '))} 주변` : ''}</text>
${memos.map(memoSvg).join('')}
${lines}
${tables.map((t) => tableSvg(d, t, rects[t.id], fks)).join('')}
</svg>`;
  return { svg, width: Math.round(W * scale), height: Math.round(H * scale), rects };
}

// ---------------------------------------------------------------- layout check in words
export const overlap = (a, b, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
export function segCross(p1, p2, p3, p4) {
  const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
export function segThroughBox(a, b, r) {
  const inset = { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 };
  const inside = (p) => p[0] > inset.x && p[0] < inset.x + inset.w && p[1] > inset.y && p[1] < inset.y + inset.h;
  if (inside(a) || inside(b)) return true;
  const c = [[inset.x, inset.y], [inset.x + inset.w, inset.y], [inset.x + inset.w, inset.y + inset.h], [inset.x, inset.y + inset.h]];
  return c.some((p, i) => segCross(a, b, p, c[(i + 1) % 4]));
}

export function layoutCheck(d) {
  const rects = layout(d);
  const name = (id) => d.tables.find((t) => t.id === id)?.physical;
  const issues = [];
  const T = d.tables;
  for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {
    const a = rects[T[i].id], b = rects[T[j].id];
    if (overlap(a, b)) issues.push({ kind: 'tables_overlap', tables: [T[i].physical, T[j].physical], message: `${T[i].physical}와 ${T[j].physical}가 겹쳐요.` });
    else if (overlap(a, b, 16)) issues.push({ kind: 'tables_too_close', tables: [T[i].physical, T[j].physical], message: `${T[i].physical}와 ${T[j].physical} 사이가 16px도 안 돼요.` });
  }
  (d.memos || []).forEach((m, k) => {
    const mb = { x: m.x, y: m.y, w: m.w || 260, h: m.h || 140 };
    for (const t of T) if (overlap(mb, rects[t.id])) issues.push({ kind: 'memo_covers_table', memo: k + 1, tables: [t.physical], message: `${k + 1}번 메모가 ${t.physical}와 겹쳐요.` });
  });
  const ports = connectionPorts(d.relations, rects);
  const pairs = {};
  const paths = d.relations.map((r) => {
    const k = [r.from, r.to].sort().join('|');
    pairs[k] = (pairs[k] || 0) + 1;
    const g = relationPath(d, r, rects, pairs[k] - 1, ports);
    return g && { r, pts: g.pts, label: `${name(r.from)} → ${name(r.to)}` };
  }).filter(Boolean);
  for (const p of paths) {
    for (const t of T) {
      if (t.id === p.r.from || t.id === p.r.to) continue;
      if (p.pts.some((pt, i) => i && segThroughBox(p.pts[i - 1], pt, rects[t.id]))) issues.push({ kind: 'line_through_table', relation: p.label, tables: [t.physical], message: `${p.label} 관계선이 ${t.physical} 위를 지나가요.` });
    }
  }
  let crossings = 0;
  const crossList = [];
  for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
    const a = paths[i], b = paths[j];
    let n = 0;
    for (let s = 1; s < a.pts.length; s++) for (let u = 1; u < b.pts.length; u++) if (segCross(a.pts[s - 1], a.pts[s], b.pts[u - 1], b.pts[u])) n++;
    if (n) { crossings += n; crossList.push(`${a.label} × ${b.label}`); }
  }
  if (crossings) issues.push({ kind: 'lines_cross', count: crossings, pairs: crossList.slice(0, 10), message: `관계선이 ${crossings}번 서로 교차해요.` });
  const all = Object.values(rects);
  const bounds = all.length ? { x: Math.min(...all.map((r) => r.x)), y: Math.min(...all.map((r) => r.y)), right: Math.max(...all.map((r) => r.x + r.w)), bottom: Math.max(...all.map((r) => r.y + r.h)) } : null;
  return {
    ok: !issues.length,
    summary: issues.length ? `화면에서 고칠 점 ${issues.length}가지` : '겹치거나 얽힌 곳이 없어요.',
    issues,
    ...(issues.length ? { tip: 'edit_erd의 move_table(near·side 또는 x·y)로 옮기거나 arrange로 다시 배치한 뒤 view_erd로 다시 확인하세요.' } : {}),
    bounds,
    tables: T.map((t) => ({ name: t.physical, x: Math.round(rects[t.id].x), y: Math.round(rects[t.id].y), w: Math.round(rects[t.id].w), h: Math.round(rects[t.id].h) })),
  };
}
