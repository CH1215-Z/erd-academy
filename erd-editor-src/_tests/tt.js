// ------------------------------------------------------------------ table tools (buttons around a selected table and row)
let selCol = null; // { t: table id, c: column id } — the row picked inside the one selected table
let hoverKey = '';
const TT_ICON = (n) => `<span class="material-icons">${n}</span>`;
function soleTable() { return sel.type === 'table' && sel.ids.length === 1 ? tableById(sel.ids[0]) : null; }
function renderTableTools() {
  const box = $('ttools');
  if (!box) return;
  const t = soleTable();
  const r = t && rects[t.id];
  $('nodes').querySelectorAll('tr.rowsel').forEach((x) => x.classList.remove('rowsel'));
  if (!t || !r || readOnlyNow()) { box.innerHTML = ''; return; }
  if (selCol && (selCol.t !== t.id || !t.columns.some((c) => c.id === selCol.c))) selCol = null;
  let html = `<div class="tt-bar tt-l" style="left:${r.x}px;top:${r.y - 26}px">
<button class="tt-b tt-pk" data-tt="addpk" title="기본키 컬럼 추가">${TT_ICON('add')}</button><button class="tt-b tt-col" data-tt="addcol" title="컬럼 추가">${TT_ICON('add')}</button></div>
<div class="tt-bar tt-r" style="left:${r.x + r.w}px;top:${r.y - 26}px">
<button class="tt-b" data-tt="dup" title="테이블 복제">${TT_ICON('content_copy')}</button><button class="tt-b" data-tt="color" title="색상">${TT_ICON('palette')}</button><button class="tt-b" data-tt="info" title="속성">${TT_ICON('info')}</button><button class="tt-b" data-tt="del" title="테이블 삭제">${TT_ICON('delete')}</button></div>`;
  if (selCol && r.rows[selCol.c] != null) {
    const y = r.y + r.rows[selCol.c];
    const i = t.columns.findIndex((c) => c.id === selCol.c);
    $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(t.id)}"] tr[data-col="${CSS.escape(selCol.c)}"]`)?.classList.add('rowsel');
    html += `<div class="row-grip" data-grip="${esc(selCol.c)}" style="left:${r.x - 22}px;top:${y - 10}px" title="끌어서 순서 바꾸기 · 다른 테이블로 끌면 관계 만들기">${TT_ICON('drag_indicator')}</div>
<div class="tt-bar tt-row" style="left:${r.x + r.w + 6}px;top:${y - 10}px">
<button class="tt-b" data-rt="info" title="컬럼 속성">${TT_ICON('info')}</button><button class="tt-b" data-rt="del" title="컬럼 삭제">${TT_ICON('delete')}</button>${i > 0 ? `<button class="tt-b" data-rt="up" title="위로">${TT_ICON('arrow_upward')}</button>` : ''}${i < t.columns.length - 1 ? `<button class="tt-b" data-rt="down" title="아래로">${TT_ICON('arrow_downward')}</button>` : ''}</div>`;
  }
  box.innerHTML = html;
}
function readOnlyNow() { return typeof team !== 'undefined' && team.readOnly?.(); }

function deleteColumn(t, cid) {
  mutate('Delete column', () => {
    t.columns = t.columns.filter((c) => c.id !== cid);
    D.relations = D.relations.filter((rel) => !(rel.to === t.id && rel.cols.some((p) => p.child === cid)));
  });
}
function moveColumn(t, cid, to) {
  const from = t.columns.findIndex((c) => c.id === cid);
  to = Math.max(0, Math.min(t.columns.length - 1, to));
  if (from < 0 || from === to) return;
  mutate('Move column', () => { const [c] = t.columns.splice(from, 1); t.columns.splice(to, 0, c); });
}
function addColumnInline(t, pk) {
  const id = uid('c');
  let n = t.columns.length + 1;
  while (t.columns.some((c) => c.physical === `column_${n}`)) n++;
  mutate(pk ? 'Add key column' : 'Add column', () => {
    const c = { id, logical: pk ? '번호' : `컬럼${n}`, physical: pk ? (t.columns.some((x) => x.physical === 'id') ? `${t.physical}_no` : 'id') : `column_${n}`, type: pk ? 'BIGINT' : 'VARCHAR(255)', domainId: '', pk, nn: pk, uq: false, ai: false, def: '', comment: '' };
    if (pk) { let at = -1; t.columns.forEach((x, i) => { if (x.pk) at = i; }); t.columns.splice(at + 1, 0, c); } else t.columns.push(c);
  });
  selCol = { t: t.id, c: id };
  renderTableTools();
  const cell = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(t.id)}"] tr[data-col="${CSS.escape(id)}"] [data-f]`);
  if (cell) inlineEdit(t.id, cell);
}
function colorPop(btn, t) {
  document.querySelector('.tt-pop')?.remove();
  const pop = document.createElement('div');
  pop.className = 'tt-pop';
  pop.innerHTML = Object.entries(THEMES).map(([k, v]) => `<button data-color="${k}" style="background:${v.head}" class="${t.color === k ? 'on' : ''}" title="${k}"></button>`).join('');
  const r = btn.getBoundingClientRect();
  Object.assign(pop.style, { left: r.left + 'px', top: r.bottom + 4 + 'px' });
  document.body.appendChild(pop);
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]');
    if (b) mutate('Change colour', () => { t.color = b.dataset.color; });
    pop.remove();
  });
  setTimeout(() => document.addEventListener('pointerdown', () => pop.remove(), { once: true }));
}
function tableTool(act, btn) {
  const t = soleTable();
  if (!t) return;
  switch (act) {
    case 'addpk': addColumnInline(t, true); break;
    case 'addcol': addColumnInline(t, false); break;
    case 'dup': duplicateTable(t); break;
    case 'color': colorPop(btn, t); break;
    case 'info': openPanelMobile(); document.body.classList.add('panel-open'); focusPanelField('[data-k="t.logical"]'); break;
    case 'del': deleteSelection(); break;
  }
}
function rowTool(act) {
  const t = soleTable();
  if (!t || !selCol) return;
  const i = t.columns.findIndex((c) => c.id === selCol.c);
  if (act === 'info') { openPanelMobile(); document.body.classList.add('panel-open'); focusPanelField(`[data-k="c.logical"][data-col="${CSS.escape(selCol.c)}"]`); }
  else if (act === 'del') { const c = selCol.c; selCol = null; deleteColumn(t, c); }
  else if (act === 'up') moveColumn(t, selCol.c, i - 1);
  else if (act === 'down') moveColumn(t, selCol.c, i + 1);
}

// hovering a key column lights up the matching column on the other side of its relations
function fkLinks(tid, cid) {
  const out = [];
  for (const r of D.relations) for (const p of r.cols) {
    if ((r.to === tid && p.child === cid) || (r.from === tid && p.parent === cid)) out.push({ r, p });
  }
  return out;
}
function applyHover() {
  const nodes = $('nodes');
  nodes.querySelectorAll('.fk-hl').forEach((x) => x.classList.remove('fk-hl', 'fk-hl-p', 'fk-hl-c'));
  $('rels').querySelectorAll('.rel.hl').forEach((x) => x.classList.remove('hl'));
  if (!hoverKey) return;
  const [tid, cid] = hoverKey.split('\n');
  const row = (t, c) => nodes.querySelector(`.erd-table[data-id="${CSS.escape(t)}"] tr[data-col="${CSS.escape(c)}"]`);
  for (const { r, p } of fkLinks(tid, cid)) {
    row(r.from, p.parent)?.classList.add('fk-hl', 'fk-hl-p');
    row(r.to, p.child)?.classList.add('fk-hl', 'fk-hl-c');
    $('rels').querySelector(`.rel[data-rel="${CSS.escape(r.id)}"]`)?.classList.add('hl');
  }
}
function hoverAt(e) {
  const tr = e.target.closest?.('.erd-table tr[data-col]');
  const tid = tr?.closest('.erd-table')?.dataset.id;
  const k = tr && fkLinks(tid, tr.dataset.col).length ? `${tid}\n${tr.dataset.col}` : '';
  if (k !== hoverKey) { hoverKey = k; applyHover(); }
}

// dragging a row's grip: inside its table it reorders, onto another table it makes a relation
function relZones(show) {
  let z = $('relZones');
  if (!show) { z?.remove(); return; }
  if (!z) {
    z = document.createElement('div');
    z.id = 'relZones'; z.className = 'relzones';
    z.innerHTML = '<div class="rz" data-zone="1">식별 관계<small>외래키가 기본키가 됨 · 실선</small></div><div class="rz" data-zone="0">비식별 관계<small>일반 컬럼으로 추가 · 점선</small></div>';
    $('canvas').appendChild(z);
  }
  return z;
}
function gripMove(e, w) {
  const d = drag;
  const src = rects[d.t.id];
  const inside = w.x >= src.x - 30 && w.x <= src.x + src.w + 30 && w.y >= src.y && w.y <= src.y + src.h;
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const zone = under?.closest?.('[data-zone]');
  $('relZones')?.querySelectorAll('.rz').forEach((x) => x.classList.toggle('on', x === zone));
  if (zone) return;
  const tEl = under?.closest?.('.erd-table');
  const target = tEl && tEl.dataset.id !== d.t.id ? tEl.dataset.id : null;
  if (inside && !d.rel) {
    // reorder: find the row slot under the pointer
    const ids = d.t.columns.map((c) => c.id);
    let to = ids.length - 1;
    for (let i = 0; i < ids.length; i++) if (w.y < src.y + (src.rows[ids[i]] ?? 0)) { to = i; break; }
    d.to = to;
    const ref = ids[to];
    const y = src.y + (src.rows[ref] ?? src.h) + (to > ids.indexOf(d.cid) ? 10 : -10);
    tempLink = { x1: src.x, y1: y, x2: src.x + src.w, y2: y };
    drawRels();
    return;
  }
  d.rel = true; d.to = null;
  $('nodes').querySelectorAll('.erd-table.rel-tgt').forEach((x) => x.classList.remove('rel-tgt'));
  $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(d.t.id)}"]`)?.classList.add('rel-src');
  if (target) { d.target = target; tEl.classList.add('rel-tgt'); relZones(true); }
  else if (d.target) $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(d.target)}"]`)?.classList.add('rel-tgt');
  tempLink = { x1: src.x + src.w, y1: src.y + (src.rows[d.cid] ?? 14), x2: w.x, y2: w.y };
  drawRels();
}
function gripUp(e) {
  const d = drag;
  tempLink = null;
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const zone = under?.closest?.('[data-zone]');
  const tEl = under?.closest?.('.erd-table');
  relZones(false);
  $('nodes').querySelectorAll('.rel-src,.rel-tgt').forEach((x) => x.classList.remove('rel-src', 'rel-tgt'));
  if (!d.rel) { if (d.to != null) moveColumn(d.t, d.cid, d.to); else drawRels(); return; }
  const target = zone ? d.target : tEl && tEl.dataset.id !== d.t.id ? tEl.dataset.id : null;
  if (!target) { drawRels(); return; }
  if (!d.t.columns.some((c) => c.pk)) { toast('부모 테이블에 기본키(PK)가 먼저 있어야 해요.'); drawRels(); return; }
  const ident = zone ? zone.dataset.zone === '1' : false;
  const id = uid('r');
  mutate(ident ? 'Add identifying relation' : 'Add relation', () => {
    D.relations.push({ id, from: d.t.id, to: target, card: 'z-n', identifying: ident, cols: [] });
    sel = { type: 'rel', ids: [id] };
  });
  toast(`${d.t.logical || d.t.physical} → ${tableById(target)?.logical || ''}: ${ident ? '식별' : '비식별'} 관계를 만들었어요.`);
}

