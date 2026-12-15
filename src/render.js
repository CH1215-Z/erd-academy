// Draws a diagram: tables and memos as HTML, relations as SVG with crow's-foot ends.

export const THEMES = {
  default: { head: '#191919', body: '#2c2c2c', pk: '#432b17', mini: '#141414' },
  green: { head: '#146d46', body: '#26392f', pk: '#40aa7c', mini: '#1fb36f' },
  blue: { head: '#1c4f86', body: '#25313d', pk: '#3a7fc4', mini: '#1d7fd1' },
  purple: { head: '#55309a', body: '#30293b', pk: '#8059d0', mini: '#8a2be2' },
  yellow: { head: '#867614', body: '#38352a', pk: '#b8a321', mini: '#c9c217' },
  red: { head: '#8f1f1f', body: '#3a2a2a', pk: '#c0392b', mini: '#c21d0b' },
};

export const MEMO_COLORS = {
  yellow: '#fff6a8', pink: '#ffd1dc', blue: '#cfe8ff', green: '#d4f5d0', gray: '#e6e6e6',
};

// cardinality: child end marker, parent end marker
export const CARDS = {
  'z-n': { label: '없거나 한 개 또는 여러 개', child: 'zeroMany', parent: 'one' },
  'oz-n': { label: '없거나 여러 개', child: 'zeroMany', parent: 'zeroOne' },
  'z-1': { label: '없거나 한 개', child: 'zeroOne', parent: 'one' },
  'o-n': { label: '한 개 또는 여러 개', child: 'oneMany', parent: 'one' },
  'o-1': { label: '오직 한 개만', child: 'exactlyOne', parent: 'one' },
  'n': { label: '여러 개', child: 'many', parent: 'one' },
  '1': { label: '한 개', child: 'one', parent: 'one' },
};
export const CARD_ORDER = ['z-n', 'oz-n', 'z-1', 'o-n', 'o-1', 'n', '1'];

export const REL_COLORS = { identifying: '#60b9c4', non: '#dda8b1' };

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export { esc };

export function keySvg(color) {
  return `<svg class="key" viewBox="0 0 22 12" width="18" height="10" aria-hidden="true"><circle cx="5" cy="6" r="3.6" fill="none" stroke="${color}" stroke-width="2"/><path d="M8.6 6 H20 M14 6 v3.5 M17.5 6 v3" stroke="${color}" stroke-width="2" fill="none"/></svg>`;
}

export function fkColumnIds(d) {
  const s = new Set();
  for (const r of d.relations) for (const p of r.cols) s.add(p.child);
  return s;
}

export function domainOf(d, col) {
  return col.domainId ? d.domains.find((x) => x.id === col.domainId) : null;
}

export function colType(d, col) {
  const dom = domainOf(d, col);
  return dom ? dom.type : col.type;
}

export const SHOW_DEFAULT = { domain: true, type: true, nn: false, def: false, cmt: false };
export function showOf(d) { return { ...SHOW_DEFAULT, ...(d.settings?.show || {}) }; }

export function tableHtml(d, t, { selected = false, fks } = {}) {
  const light = d.settings?.theme === 'light';
  const th = THEMES[t.color] || THEMES.default;
  const mode = d.view || 'both';
  const show = showOf(d);
  const fkSet = fks || fkColumnIds(d);
  const head = mode === 'both'
    ? `<span class="t-log" data-f="t.logical">${esc(t.logical || t.physical)}</span><span class="t-phy" data-f="t.physical">${esc(t.physical)}</span>`
    : `<span class="t-log" data-f="${mode === 'logical' ? 't.logical' : 't.physical'}">${esc(mode === 'logical' ? (t.logical || t.physical) : t.physical)}</span>`;
  let ncell = 0;
  const rows = t.columns.map((c) => {
    const fk = fkSet.has(c.id);
    const keyColor = c.pk && fk ? '#5fe0e6' : c.pk ? '#f5d10c' : fk ? '#e8a3ae' : '';
    const dom = domainOf(d, c);
    const type = dom ? dom.type : c.type;
    const cells = [];
    if (mode !== 'physical') cells.push(`<td data-f="logical">${esc(c.logical || c.physical)}</td>`);
    if (mode !== 'logical') cells.push(`<td data-f="physical">${esc(c.physical)}</td>`);
    if (show.domain) cells.push(`<td class="dim"${fk ? ' title="부모 키에서 상속"' : ' data-f="domainId"'}>${dom ? esc(dom.name) : '<i class="field-hint">Domain</i>'}</td>`);
    if (show.type) cells.push(`<td${fk ? ' title="부모 키에서 상속"' : dom ? ' title="도메인에서 상속"' : ' data-f="type"'}>${esc(mode === 'logical' && dom && !show.domain ? dom.name : type) || '<i class="field-hint">Type</i>'}</td>`);
    if (show.nn) cells.push(`<td data-f="nn">${c.nn ? 'NOT NULL' : 'NULL'}</td>`);
    if (show.def) cells.push(`<td data-f="def" class="dim">${esc(c.def || '')}</td>`);
    if (show.cmt) cells.push(`<td data-f="comment" class="dim">${esc(c.comment || '')}</td>`);
    ncell = cells.length;
    return `<tr class="${c.pk ? 'pk' : ''}" data-col="${esc(c.id)}"><td class="k">${keyColor ? keySvg(keyColor) : ''}</td>${cells.join('')}</tr>`;
  }).join('');
  if (!ncell) ncell = 1 + (mode === 'both' ? 1 : 0) + Object.values(show).filter(Boolean).length;
  const vars = light
    ? `--th:${t.color && t.color !== 'default' ? th.head : '#c9cfdb'};--tb:#ffffff;--tp:${t.color && t.color !== 'default' ? th.pk + '44' : '#fbe7c6'}`
    : `--th:${th.head};--tb:${th.body};--tp:${th.pk}`;
  const style = `left:${t.x}px;top:${t.y}px;${vars}`;
  const cls = `erd-table${selected ? ' sel' : ''}${light ? ' tlight' + (!t.color || t.color === 'default' ? ' tlight-def' : '') : ''}`;
  return `<div class="${cls}" data-id="${esc(t.id)}" style="${style}" title="${esc(t.comment || '')}">
<div class="t-head">${head}</div>
<table class="t-cols"><tbody>${rows || `<tr class="empty"><td class="k"></td><td colspan="${ncell}">&nbsp;</td></tr>`}</tbody></table></div>`;
}

export function memoHtml(m, selected) {
  return `<div class="erd-memo${selected ? ' sel' : ''}" data-memo="${esc(m.id)}" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px;background:${MEMO_COLORS[m.color] || MEMO_COLORS.yellow}"><div class="memo-text">${esc(m.text)}</div><span class="memo-resize" data-resize="${esc(m.id)}"></span></div>`;
}

// ---- relation geometry ----
function rowCenterY(rects, tableId, colId) {
  const r = rects[tableId];
  if (!r) return null;
  const y = r.rows?.[colId];
  return y != null ? r.y + y : r.y + r.h / 2;
}

export function relationPath(d, rel, rects, idx = 0) {
  const a = rects[rel.from];
  const b = rects[rel.to];
  if (!a || !b) return null;
  const pcol = rel.cols[0]?.parent;
  const ccol = rel.cols[0]?.child;
  if (rel.from === rel.to) {
    const x = a.x + a.w;
    const y1 = rowCenterY(rects, rel.from, pcol);
    let y2 = rowCenterY(rects, rel.to, ccol);
    if (Math.abs(y2 - y1) < 14) y2 = y1 + 20;
    const out = x + 40 + idx * 8;
    return { pts: [[x, y1], [out, y1], [out, y2], [x, y2]], pDir: [1, 0], cDir: [1, 0] };
  }
  const gap = 36;
  if (a.x + a.w + gap <= b.x || b.x + b.w + gap <= a.x) {
    const aLeft = a.x > b.x;
    const sx = aLeft ? a.x : a.x + a.w;
    const ex = aLeft ? b.x + b.w : b.x;
    let sy = rowCenterY(rects, rel.from, pcol);
    let ey = rowCenterY(rects, rel.to, ccol);
    sy = Math.min(Math.max(sy, a.y + 12), a.y + a.h - 6);
    ey = Math.min(Math.max(ey, b.y + 12), b.y + b.h - 6);
    const mx = (sx + ex) / 2;
    const pts = Math.abs(sy - ey) < 2 ? [[sx, sy], [ex, sy]] : [[sx, sy], [mx, sy], [mx, ey], [ex, ey]];
    if (Math.abs(sy - ey) < 2) ey = sy;
    return { pts, pDir: [aLeft ? -1 : 1, 0], cDir: [aLeft ? 1 : -1, 0] };
  }
  const aTop = a.y + a.h <= b.y;
  const bTop = b.y + b.h <= a.y;
  if (aTop || bTop) {
    const overlapL = Math.max(a.x, b.x);
    const overlapR = Math.min(a.x + a.w, b.x + b.w);
    let sx, ex;
    if (overlapR - overlapL > 20) {
      sx = ex = (overlapL + overlapR) / 2 + ((idx % 3) - 1) * 14;
    } else {
      sx = a.x + a.w / 2;
      ex = b.x + b.w / 2;
    }
    const sy = aTop ? a.y + a.h : a.y;
    const ey = aTop ? b.y : b.y + b.h;
    const my = (sy + ey) / 2;
    const pts = Math.abs(sx - ex) < 1 ? [[sx, sy], [ex, ey]] : [[sx, sy], [sx, my], [ex, my], [ex, ey]];
    return { pts, pDir: [0, aTop ? 1 : -1], cDir: [0, aTop ? -1 : 1] };
  }
  // overlapping boxes: go around the right side
  const x = Math.max(a.x + a.w, b.x + b.w) + 30;
  const sy = a.y + 15, ey = b.y + 15;
  return { pts: [[a.x + a.w, sy], [x, sy], [x, ey], [b.x + b.w, ey]], pDir: [1, 0], cDir: [1, 0] };
}

function markerSvg(kind, p, u, color, canvasBg) {
  const [px, py] = p;
  const [ux, uy] = u;
  const nx = -uy, ny = ux;
  const at = (dist) => [px + ux * dist, py + uy * dist];
  const bar = (dist) => {
    const [cx, cy] = at(dist);
    return `<line x1="${cx + nx * 6}" y1="${cy + ny * 6}" x2="${cx - nx * 6}" y2="${cy - ny * 6}"/>`;
  };
  const circle = (dist) => {
    const [cx, cy] = at(dist);
    return `<circle cx="${cx}" cy="${cy}" r="4.2" fill="${canvasBg}"/>`;
  };
  const crow = () => {
    const [tx, ty] = at(12);
    return `<line x1="${px + nx * 7}" y1="${py + ny * 7}" x2="${tx}" y2="${ty}"/><line x1="${px - nx * 7}" y1="${py - ny * 7}" x2="${tx}" y2="${ty}"/>`;
  };
  let s = '';
  switch (kind) {
    case 'zeroMany': s = crow() + circle(17); break;
    case 'oneMany': s = crow() + bar(16); break;
    case 'zeroOne': s = bar(7) + circle(16); break;
    case 'exactlyOne': s = bar(7) + bar(12); break;
    case 'many': s = crow(); break;
    default: s = bar(9); break;
  }
  return `<g stroke="${color}" stroke-width="1.6" stroke-dasharray="none">${s}</g>`;
}

export function relationSvg(d, rel, rects, { selected = false, idx = 0, canvasBg = '#282828' } = {}) {
  const g = relationPath(d, rel, rects, idx);
  if (!g) return '';
  const color = rel.identifying ? REL_COLORS.identifying : REL_COLORS.non;
  const card = CARDS[rel.card] || CARDS['z-n'];
  const pts = g.pts.map((p) => p.join(',')).join(' ');
  const dash = rel.identifying ? '' : 'stroke-dasharray="5 3"';
  const start = g.pts[0];
  const end = g.pts[g.pts.length - 1];
  return `<g class="rel${selected ? ' sel' : ''}" data-rel="${esc(rel.id)}">
<polyline class="hit" points="${pts}" fill="none" stroke="transparent" stroke-width="12"/>
<polyline points="${pts}" fill="none" stroke="${selected ? '#ffffff' : color}" stroke-width="${selected ? 2.4 : 1.6}" ${dash}/>
${markerSvg(card.parent, start, g.pDir, selected ? '#fff' : color, canvasBg)}
${markerSvg(card.child, end, g.cDir, selected ? '#fff' : color, canvasBg)}
${rel.mongo === 'embed' ? embedBadge(g.pts, selected ? '#fff' : color, canvasBg) : ''}
</g>`;
}

// "{ }" at the middle of the line: the child is embedded in the parent document (MongoDB export)
function embedBadge(pts, color, bg) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  let left = total / 2, x = pts[0][0], y = pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (l >= left) { const k = l ? left / l : 0; x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k; y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k; break; }
    left -= l;
  }
  return `<g class="embed-badge" pointer-events="none"><title>MongoDB: 부모 문서에 내장</title><rect x="${x - 13}" y="${y - 8}" width="26" height="16" rx="8" fill="${bg}" stroke="${color}" stroke-width="1.2"/><text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${color}" font-family="monospace">{ }</text></g>`;
}

// Measure table boxes inside a rendered world (world coordinates, unscaled).
export function measure(world) {
  const rects = {};
  world.querySelectorAll('.erd-table').forEach((el) => {
    const x = parseFloat(el.style.left), y = parseFloat(el.style.top);
    const rows = {};
    el.querySelectorAll('tr[data-col]').forEach((tr) => { rows[tr.dataset.col] = tr.offsetTop + el.querySelector('.t-cols').offsetTop + tr.offsetHeight / 2; });
    rects[el.dataset.id] = { x, y, w: el.offsetWidth, h: el.offsetHeight, rows };
  });
  world.querySelectorAll('.erd-shape').forEach((el) => {
    rects[el.dataset.shape] = { x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: el.offsetWidth, h: el.offsetHeight, shape: true };
  });
  return rects;
}

export function drawRelations(d, svg, rects, selectedRel, canvasBg) {
  let maxX = 0, maxY = 0;
  for (const r of Object.values(rects)) { maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h); }
  const pairCount = {};
  svg.innerHTML = d.relations.map((r) => {
    const key = [r.from, r.to].sort().join('|');
    pairCount[key] = (pairCount[key] || 0) + 1;
    return relationSvg(d, r, rects, { selected: r.id === selectedRel, idx: pairCount[key] - 1, canvasBg });
  }).join('');
  svg.setAttribute('width', maxX + 400);
  svg.setAttribute('height', maxY + 400);
}

// Static, non-interactive rendering (home page preview, library cards).
export function renderStatic(container, d) {
  container.innerHTML = `<div class="world"><svg class="rels"></svg><div class="nodes">${d.tables.map((t) => tableHtml(d, t)).join('')}${(d.memos || []).map((m) => memoHtml(m)).join('')}</div></div>`;
  const world = container.querySelector('.world');
  const rects = measure(world);
  drawRelations(d, world.querySelector('.rels'), rects, null, '#282828');
  return rects;
}

export function cardIcon(card) {
  const c = CARDS[card];
  const w = 26, y = 9, px = 23;
  const color = '#fff';
  const parts = [];
  const bar = (d) => parts.push(`<line x1="${px - d}" y1="${y - 5}" x2="${px - d}" y2="${y + 5}"/>`);
  const circle = (d) => parts.push(`<circle cx="${px - d}" cy="${y}" r="3.2" fill="#434343"/>`);
  const crow = () => parts.push(`<line x1="${px}" y1="${y - 5}" x2="${px - 8}" y2="${y}"/><line x1="${px}" y1="${y + 5}" x2="${px - 8}" y2="${y}"/>`);
  switch (c.child) {
    case 'zeroMany': crow(); circle(12); break;
    case 'oneMany': crow(); bar(11); break;
    case 'zeroOne': bar(4); circle(11); break;
    case 'exactlyOne': bar(4); bar(8); break;
    case 'many': crow(); break;
    default: bar(6); break;
  }
  const pre = c.parent === 'zeroOne' ? `<circle cx="5" cy="${y}" r="2.4" fill="${color}"/>` : '';
  return `<svg viewBox="0 0 ${w} 18" width="${w}" height="18" stroke="${color}" stroke-width="1.6"><line x1="${pre ? 8 : 2}" y1="${y}" x2="${px}" y2="${y}"/>${pre}${parts.join('')}</svg>`;
}
