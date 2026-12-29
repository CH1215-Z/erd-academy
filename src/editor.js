import './site.css';
import './editor.css';
import { LOGO_SVG, BOOKS_SVG, BRAND, toast, mountNotice, wireCommon, newDiagramId } from './site.js';
import { getSample, blankDiagram, defaultDomains } from './samples.js';
import { GRID_COLORS, hexOf, paint, alphaOf, withAlpha, hslOf, hslHex } from './colors.js';
import {
  THEMES, themeOf, memoFill, MEMO_COLORS, CARDS, CARD_ORDER, REL_COLORS, esc, cardIcon, tableHtml, memoHtml, measure, drawRelations, fkColumnIds, colType, showOf, SHOW_DEFAULT,
} from './render.js';
import { exportSql, importSql, mapType } from './sql.js';
import { checkSchema, checkSummary } from './schemaCheck.js';
import { untangle, lineStats } from './untangle.js';
import { fkSyncPlan, applyFkSync, followKeyName } from './fkSync.js';
import { diffErd, alterSql, restorePart, summaryLines, changeText } from './diff.js';
import { designReview, CATEGORY as REVIEW_CAT } from './designReview.js';
import { matchRequirements, REQ_STATUS } from './requirements.js';
import { generateDummy } from './dummy.js';
import { joinSql, crudSql, explainRelation, explainError } from './learn.js';
import { DOC_PARTS, docsMarkdown, docsCsv, docsHtml } from './docs.js';
import { cleanConstraints, remapConstraints, attachImported, importedFkName, newCheck, newUnique, newIndex, constraintNames, checkColumns } from './constraints.js';
import { zip, tableWorkbook, typescript, diagramPng } from './exporters.js';
import { mongoShell, mongoose, mongoExamples } from './mongo.js';
import { createTeam } from './team.js';
import { aiExamples } from './ai-examples.js';
import { createGallery } from './gallery.js';
import {
  KINDS, PALETTES, LINK_PRESETS, MARKERS, MSG_KINDS, FILLS, STROKES, LINK_COLORS, ICONS, isLifeline, isClassLike,
  newShape, shapeHtml, linkSvg, msgSvg, kindIcon, linkIcon, msgIcon, linkLabelPoint, msgLabelPoint, LL_HEAD,
  isContainer, canRotate, MORE_KINDS, laneList, frameOps, FR_OP_MIN,
} from './shapes.js';
import { inBox, boxAround, packGroups } from './groups.js';
import { TEMPLATES } from './templates.js';
import { itemsOf, setItem, patch, orderLike, parseKey, ARRAYS, merge3 } from './model.js';
import { createStore, changesOf, timeAgo } from './collab.js';
import * as AI from './ai.js';

// ------------------------------------------------------------------ state
const params = new URLSearchParams(location.search);
const pathId = (location.pathname.match(/\/d\/([^/.]+)/) || [])[1];
const DIAGRAM_ID = params.get('id') || pathId || 'A2soSyPB2aE2CwXWR';
const LOCAL_KEY = `erd:d:${DIAGRAM_ID}`;
let KEY = LOCAL_KEY;
const SNAP_KEY = `erd:snap:${DIAGRAM_ID}`;
const canvasBg = () => (D.settings?.theme === 'light' ? '#f4f5f7' : '#282828');

let D;
let viewport = { zoom: 1, x: 40, y: 40 };
let sel = { type: null, ids: [] };
let tool = 'select';
// how this person looks at the diagram (kept in this browser, not part of the diagram)
const pref = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
let colMode = pref('erd:colMode', 'all');        // all | keys | none
let hideRels = pref('erd:hideRels', '0') === '1';
let focusRel = pref('erd:focusRel', '1') === '1';
// table groups (group boxes): which ones this person folded, and an optional "only this group" view
const FOLD_KEY = `erd:fold:${DIAGRAM_ID}`;
let folded = new Set((() => { try { return JSON.parse(pref(FOLD_KEY, '[]')); } catch { return []; } })());
let onlyGroup = null;
let gview = { hide: new Map(), fold: new Map(), hideShapes: new Set(), hideMemos: new Set() };
const tableSizes = new Map(); // last drawn size of each table, for folded ones
let identMode = false;
let editLock = false; // view-only switch for this tab; not saved, so a reload unlocks
let pendingParent = null;
let pendingFrom = null; // link / message tools: { id, y }
let tempLink = null;
let panelView = 'auto';
let undoStack = [];
let redoStack = [];
let rects = {};
let showMinimap = true;
let editBefore = null;
let editLabel = '';
let palette = 'erd';

const uid = (p) => p + Math.random().toString(36).slice(2, 9);
let gallery = null;
const team = createTeam({
  galleryChanged: () => gallery && gallery.refresh(),
  getD: () => D,
  setD: (d) => { D = ensureShape(d); normalize(); },
  setKey: (k) => { KEY = k || LOCAL_KEY; },
  reloadLocal: () => { KEY = LOCAL_KEY; viewport = { zoom: 1, x: 40, y: 40 }; load(); normalize(); },
  resetHistory: () => { undoStack = []; redoStack = []; sel = { type: null, ids: [] }; updateUndoButtons(); },
  renderAll: () => renderAll(),
  fit: () => fit(),
  saveLocal: () => saveNow(),
  setSaved: (t) => setSaved(t),
  toast: (m, ms) => toast(m, ms),
  modal: (t, h, o) => modal(t, h, o),
  closeModal: () => closeModal(),
  esc: (x) => esc(x),
  items: () => itemsOf(D),
  shareChanged: () => resetStores(),
  copyFromTeam: (items) => copyFromTeam(items),
  busy: () => !!(drag && ['move', 'resize', 'sresize', 'srot', 'msgmove', 'frop', 'tlink', 'grip'].includes(drag.kind)),
  applyItems: (list) => applyRemoteItems(list),
  loadedTeam: (order) => {
    // put items in the order they were created on the team copy, then fit the view
    for (const [p, arr] of Object.entries(ARRAYS)) {
      D[arr].sort((a, b) => (order.get(`${p}~${a.id}`) ?? 0) - (order.get(`${p}~${b.id}`) ?? 0));
    }
    delete D.kind; ensureShape(D);
    renderAll(); fit();
  },
  applyLive: (list) => applyLive(list),
  hasPreviews: () => previews.size > 0,
  clearPreviews: () => { previews.clear(); clearTimeout(previewTimeout); previewTimeout = null; },
  updateCursor: (id,cur,ms) => {
    const p = remotePeers.find(p => p.peer === id);
    if (p) { p.cur = cur; paintCursor(p, ms); }
  },
  renderRemote: (peers) => {
    for (const old of remotePeers) {
      const next = peers.find(p => p.peer === old.peer && p.nick === old.nick);
      if (next) next.node = old.node;
      else old.node?.remove();
    }
    remotePeers = peers;
    renderRemote();
  },
});
let remotePeers = [];
gallery = createGallery({
  team,
  esc: (x) => esc(x),
  modal: (t, h, o) => modal(t, h, o),
  closeModal: () => closeModal(),
  currentId: () => (team.shared ? null : DIAGRAM_ID),
  toast: (m, ms) => toast(m, ms),
  deleteLocal: (id) => deleteLocal(id),
  openLocal: (id) => {
    if (id === DIAGRAM_ID) { if (team.shared) team.leave(); return; }
    if (team.shared) team.leave();
    saveNow();
    location.href = `${window.ACADEMY ? location.pathname : '/d/'}?id=${encodeURIComponent(id)}`;
  },
});
function teamDialog() { team.dialog(); }
const snap = () => JSON.stringify(D);
const tableById = (id) => D.tables.find((t) => t.id === id);
const shapeById = (id) => D.shapes.find((x) => x.id === id);
const shapesMap = () => Object.fromEntries(D.shapes.map((x) => [x.id, x]));
const objById = (type, id) => (type === 'table' ? tableById(id) : type === 'memo' ? D.memos.find((m) => m.id === id)
  : type === 'rel' ? D.relations.find((r) => r.id === id) : type === 'shape' ? shapeById(id)
    : type === 'link' ? D.links.find((l) => l.id === id) : type === 'msg' ? D.msgs.find((m) => m.id === id) : null);

function ensureShape(d) {
  d.tables ||= []; d.relations ||= []; d.memos ||= []; d.domains ||= [];
  d.shapes ||= []; d.links ||= []; d.msgs ||= [];
  d.seqNumbers ??= d.msgs.length > 0;
  if (!d.kind) {
    const groups = {};
    for (const x of d.shapes) { const g = KINDS[x.kind]?.group; if (g) groups[g] = (groups[g] || 0) + 1; }
    const top = Object.entries(groups).sort((a, b) => b[1] - a[1])[0];
    d.kind = !d.tables.length && top ? top[0] : 'erd';
  }
  d.view ||= 'both';
  d.settings ||= { snap: true, grid: false, dialect: 'mysql' };
  return d;
}

// A diagram enters this browser's list only once it is the user's: already kept here, made
// with "new", or edited. The example or blank page the editor opens on is not saved by itself.
let localKept = false;
function load() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { d = null; }
  localKept = !!d || params.get('new') === '1';
  if (!d) {
    d = getSample(DIAGRAM_ID) || blankDiagram(DIAGRAM_ID);
    if (params.get('new') === '1') d = blankDiagram(DIAGRAM_ID);
  }
  if (d.viewport) { viewport = d.viewport; delete d.viewport; }
  D = ensureShape(d);
  D.id = DIAGRAM_ID;
  if (params.get('new') === '1') { history.replaceState(null, '', `/d/?id=${DIAGRAM_ID}`); saveNow(); }
}

let saveTimer;
let deletedSelf = false; // this diagram was just deleted: never write it back
function saveNow() {
  if (deletedSelf) return;
  if (!team.shared && KEY === LOCAL_KEY && !localKept) { setSaved('고치면 이 브라우저에 저장됩니다'); return; }
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...D, viewport }));
    if (team.shared) { setSaved(team.status()); return; }
    const list = JSON.parse(localStorage.getItem('erd:list') || '[]').filter((x) => x.id !== D.id);
    list.unshift({ id: D.id, name: D.name, tables: D.tables.length, updated: Date.now() });
    localStorage.setItem('erd:list', JSON.stringify(list.slice(0, 100)));
    setSaved('이 브라우저에 저장됨');
  } catch (e) {
    setSaved('저장하지 못했어요 (저장 공간 부족)');
  }
}
// where the canvas is looking is kept quietly: no "saving" status, and the diagram's
// last-edited time in the gallery stays as it was
let viewTimer;
function saveView() {
  clearTimeout(viewTimer);
  viewTimer = setTimeout(() => {
    if (deletedSelf || (!team.shared && KEY === LOCAL_KEY && !localKept)) return;
    try { localStorage.setItem(KEY, JSON.stringify({ ...D, viewport })); } catch { /* storage full: the view is not worth a warning */ }
  }, 400);
}
function save() { clearTimeout(saveTimer); setSaved('저장 중…'); saveTimer = setTimeout(saveNow, 300); if (team.shared && !team.applying) team.queuePush(); }
function setSaved(t) { const el = document.getElementById('savedState'); if (el) el.textContent = t; }

// ------------------------------------------------------------------ snapshots, change log, comments
const LOG_KEY = `erd:log:${DIAGRAM_ID}`, CMT_KEY = `erd:cmt:${DIAGRAM_ID}`;
const me = () => team.nick || '나';
let storesReady = false;
const sideChanged = (which) => () => {
  if (!storesReady) return;
  if (panelView === which) renderPanelKeep();
  if (which === 'comments') renderBadges();
};
const storeErr = (e) => toast(e && e.code === 'invalid_argument' ? '팀 저장소에 쓸 권한이 없습니다.' : e && (e.code === 'quota_exceeded' || e.code === 'resource_exhausted') ? '저장 공간이 부족하거나 너무 자주 저장했습니다. 잠시 뒤 다시 시도하세요.' : '저장하지 못했습니다.', 4000);
const snapStore = createStore(team, 'snaps', { localKey: () => SNAP_KEY, limit: 40, onChange: sideChanged('snapshots'), onError: storeErr });
const logStore = createStore(team, 'log', { localKey: () => LOG_KEY, limit: 200, onChange: sideChanged('history'), onError: () => {} });
const cmtStore = createStore(team, 'comments', { localKey: () => CMT_KEY, limit: 300, onChange: sideChanged('comments'), onError: storeErr });
function resetStores() { lastLog = null; snapStore.reset(); logStore.reset(); cmtStore.reset(); chatStore?.reset(); storesReady = true; renderBadges(); if (typeof startNotifs === 'function') startNotifs(); }

// one log entry per edit (quick repeats of the same edit are folded together), kept with
// the diagram so the history survives a reload and is shared on a team diagram
let lastLog = null;
const LABEL_KO = {
  'Add column': '컬럼 추가', 'Add connector': '연결선 추가', 'Add domain': '도메인 추가', 'Add lane': '레인 추가', 'Add memo': '메모 추가', 'Add message': '메시지 추가',
  'Add relation': '관계 추가', 'Add shape': '도형 추가', 'Add table': '테이블 추가', Align: '정렬', 'Arrange tables': '테이블 자동 배치', 'Change cardinality': '카디널리티 변경',
  'Change colour': '색 변경', 'Change connector': '연결선 변경', 'Change icon': '아이콘 변경', 'Change relation type': '관계 종류 변경', 'Change view': '보기 변경',
  'Delete column': '컬럼 삭제', 'Delete domain': '도메인 삭제', 'Duplicate table': '테이블 복제', 'Edit label': '글자 수정', 'Edit memo': '메모 수정', 'Edit text': '글자 수정',
  'Flip connector': '연결선 방향 바꿈', 'Flip message': '메시지 방향 바꿈', 'Import JSON': 'JSON 가져오기', 'Import SQL': 'SQL 가져오기', 'Move column': '컬럼 이동',
  'New diagram': '새 다이어그램', Paste: '붙여넣기', 'Paste SQL': 'SQL 붙여넣기', 'Rename diagram': '이름 변경', Reorder: '순서 변경', 'Reset to example': '예제로 초기화',
  'Rotate shape': '도형 회전', 'Move message': '메시지 이동', Move: '이동', 'Resize memo': '메모 크기 변경', 'Resize shape': '도형 크기 변경', Edit: '속성 수정',
  Requirements: '요구사항 저장', 'Delete table': '테이블 삭제', 'Delete memo': '메모 삭제', 'Delete shape': '도형 삭제', 'Delete rel': '관계 삭제', 'Delete link': '연결선 삭제', 'Delete msg': '메시지 삭제',
};
const koLabel = (l) => { const m = /^(실행 취소|다시 실행|되돌림): (.*)$/.exec(l); if (m) return `${m[1]}: ${koLabel(m[2])}`; return LABEL_KO[l] || (/^Toggle /.test(l) ? '속성 변경' : l); };
const KIND_NAME = { tb: '테이블', rl: '관계', mm: '메모', dm: '도메인', sh: '도형', ln: '연결선', ms: '메시지', meta: '다이어그램 정보' };
function itemName(key, json) {
  const { prefix } = parseKey(key);
  let o = null;
  try { o = json ? JSON.parse(json) : null; } catch { /* skip */ }
  const n = !o ? '' : prefix === 'tb' ? (o.logical || o.physical) : prefix === 'sh' ? (o.text || KINDS[o.kind]?.label) : prefix === 'mm' ? String(o.text || '').split('\n')[0] : prefix === 'dm' ? o.name : prefix === 'ln' || prefix === 'ms' ? o.label : prefix === 'meta' ? o.name : '';
  return `${KIND_NAME[prefix] || prefix}${n ? ` ${String(n).slice(0, 24)}` : ''}`;
}
function logChange(before, after, label) {
  if (!storesReady || team.readOnly) return;
  let ch;
  try { ch = changesOf(itemsOf(JSON.parse(before)), itemsOf(JSON.parse(after))); } catch { return; }
  const keys = Object.keys(ch);
  if (!keys.length) return;
  const now = Date.now();
  if (lastLog && lastLog.label === koLabel(label) && now - lastLog.t < 5000 && lastLog.keys === keys.slice().sort().join('|') && logStore.get(lastLog.id)?.ch) {
    const prev = logStore.get(lastLog.id).ch;
    const merged = {};
    for (const k of keys) merged[k] = [prev[k] ? prev[k][0] : ch[k][0], ch[k][1]];
    lastLog.t = now;
    logStore.update(lastLog.id, { ch: merged, at: now });
    return;
  }
  const sum = keys.slice(0, 3).map((k) => itemName(k, ch[k][1] ?? ch[k][0]));
  const entry = { label: koLabel(label), by: me(), sum, n: keys.length };
  if (JSON.stringify(ch).length < 150000) entry.ch = ch;
  lastLog = { id: null, label: koLabel(label), t: now, keys: keys.slice().sort().join('|') };
  const mark = lastLog;
  logStore.add(entry).then((id) => { mark.id = id; });
}
function revertLog(id) {
  const e = logStore.get(id);
  if (!e || !e.ch) return;
  const P = (x) => { try { return x == null ? null : JSON.parse(x); } catch { return null; } };
  const before = snap();
  const cur = itemsOf(D);
  for (const [k, [b, a]] of Object.entries(e.ch)) {
    const res = merge3(P(a), P(cur.get(k) ?? null), P(b));
    setItem(D, k, res ?? null);
  }
  ensureShape(D); normalize();
  commit(before, `되돌림: ${e.label}`);
  sel.ids = sel.ids.filter((x) => objById(sel.type, x)); if (!sel.ids.length) sel.type = null;
  renderAll();
  toast(`"${e.label}" 변경을 되돌렸습니다.`);
}

// keep what the user is typing in the side panel when a list in it updates
function renderPanelKeep() {
  const a = document.activeElement;
  const keep = a && $('panelBody')?.contains(a) && a.id ? { id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
  const vals = {};
  $('panelBody')?.querySelectorAll('input[id], textarea[id]').forEach((el) => { if (el.type !== 'checkbox') vals[el.id] = el.value; });
  renderPanel();
  for (const [id, v] of Object.entries(vals)) { const el = document.getElementById(id); if (el && $('panelBody').contains(el)) el.value = v; }
  if (keep) { const el = document.getElementById(keep.id); if (el) { el.focus(); try { el.setSelectionRange(keep.s, keep.e); } catch { /* not text */ } } }
}

function commit(before, label = 'Edit') {
  const after = snap();
  if (before === after) return;
  if (!team.shared) localKept = true;
  undoStack.push({ b: before, a: after, label });
  if (undoStack.length > 200) undoStack.shift();
  logChange(before, after, label);
  redoStack = [];
  save();
  updateUndoButtons();
  if (panelView === 'history') renderPanel();
}

function mutate(label, fn, { panel = true, before = snap() } = {}) {
  if (editLock) { lockedToast(); return; }
  fn();
  normalize();
  commit(before, label);
  renderCanvas();
  if (panel) renderPanel();
}

// Undo and redo change only the items the step itself changed, so a teammate's edits
// made in the meantime (to other tables or shapes) stay as they are.
function jump(from, to) {
  const f = JSON.parse(from), t = JSON.parse(to);
  patch(D, f, t);
  if (f.view !== t.view) D.view = t.view;
  if (f.kind !== t.kind) D.kind = t.kind;
  if (JSON.stringify(f.settings) !== JSON.stringify(t.settings)) D.settings = t.settings;
  ensureShape(D);
}
function undo() {
  if (editLock) { lockedToast(); return; }
  const e = undoStack.pop();
  if (!e) return;
  redoStack.push(e);
  jump(e.a, e.b);
  logChange(e.a, e.b, `실행 취소: ${e.label}`);
  afterHistoryJump();
}
function redo() {
  if (editLock) { lockedToast(); return; }
  const e = redoStack.pop();
  if (!e) return;
  undoStack.push(e);
  jump(e.b, e.a);
  logChange(e.b, e.a, `다시 실행: ${e.label}`);
  afterHistoryJump();
}
function afterHistoryJump() {
  pruneSelection();
  save(); renderAll(); updateUndoButtons();
}
function applyRemoteItems(list) {
  for (const [k, v] of list) {
    let obj = null;
    if (v != null) { try { obj = JSON.parse(v); } catch { continue; } }
    const { id } = parseKey(k);
    if (id) previews.delete(id);
    setItem(D, k, obj);
  }
  ensureShape(D);
  pruneSelection();
  try { localStorage.setItem(KEY, JSON.stringify({ ...D, viewport })); } catch { /* storage blocked */ }
  renderCanvas();
  // keep the panel as it is while someone types in it
  if (!$('panelBody').contains(document.activeElement)) renderPanel();
}

const previews = new Map();
let previewTimeout;
function paintPreviews() {
  for (const [id, { x, y }] of previews) {
    const r = rects[id];
    if (!Object.hasOwn(rects, id) && !D.memos.some(m => m.id === id)) continue;
    const key = CSS.escape(id);
    const el = $('nodes').querySelector(`.erd-table[data-id="${key}"],[data-shape="${key}"],[data-memo="${key}"]`);
    if (!el) continue;
    el.style.left = x + 'px'; el.style.top = y + 'px';
    if (Object.hasOwn(rects, id)) { r.x = x; r.y = y; }
  }
}
function applyLive(list) {
  for (const [id, x, y] of list) {
    if (drag?.items?.some(it => it.o.id === id)) continue;
    if (!Object.hasOwn(rects, id) && !D.memos.some(m => m.id === id)) continue;
    previews.set(id, { x, y, at: performance.now() });
  }
  if (!previews.size) return;
  paintPreviews();
  drawRels();
  renderMinimap();
  renderRemote();
  if (drag?.kind !== 'grip' && previews.has(soleTable()?.id)) renderTableTools();
  // A disconnected sender may never commit. Restore the saved location.
  if (!previewTimeout) previewTimeout = setTimeout(expirePreviews, 3000);
}
function expirePreviews() {
  previewTimeout = null;
  let changed = false;
  if (!drag) for (const [id, p] of previews) {
    if (performance.now() - p.at >= 3000) { previews.delete(id); changed = true; }
  }
  if (changed) renderCanvas();
  if (previews.size) previewTimeout = setTimeout(expirePreviews, 1000);
}

// teammates' pointers and selections
// ms: glide there until the next message is due; panning and zooming move it at once
function paintCursor(p, ms = 45) {
  const layer = $('pointers');
  if (!layer) return;
  if (!p.cur) { p.node?.remove(); p.node = null; return; }
  if (!p.node?.isConnected) {
    const el = document.createElement('div');
    el.className = 'rcur';
    el.innerHTML = `<svg width="18" height="20" viewBox="0 0 18 20"><path d="M1 1 L1 16 L5 12 L8 19 L11 18 L8 11 L14 11 Z" fill="${p.color}" stroke="#fff" stroke-width="1.2"/></svg><span style="background:${p.color}">${esc(p.nick)}</span>`;
    layer.appendChild(el);
    p.node = el;
  }
  const sx = viewport.x + p.cur[0]*viewport.zoom, sy = viewport.y + p.cur[1]*viewport.zoom;
  p.node.style.transitionDuration = `${ms}ms`;
  p.node.style.transform = `translate3d(${sx}px,${sy}px,0)`;
}

function renderRemote() {
  const layer = $('cursors');
  if (!layer) return;
  document.querySelectorAll('.rsel').forEach((el) => { el.classList.remove('rsel'); el.style.removeProperty('--rc'); });
  let html = '';
  for (const p of remotePeers) {
    paintCursor(p);
    if (p.edit?.tid && typeof p.edit.tid === 'string') {
      const table = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(p.edit.tid)}"]`);
      const r = rects[p.edit.tid];
      if (r && table) {
        table.classList.add('rsel');
        table.style.setProperty('--rc', p.color);
        html += `<div class="rsel-tag" style="left:${viewport.x + r.x * viewport.zoom}px;top:${viewport.y + (r.y + r.h) * viewport.zoom + 20}px;background:${p.color}">${esc(p.nick)} 편집 중</div>`;
      }
    }
    if (p.sel) {
      for (const id of p.sel.ids) {
        const el = p.sel.type === 'table' ? $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(id)}"]`)
          : p.sel.type === 'memo' ? $('nodes').querySelector(`[data-memo="${CSS.escape(id)}"]`)
            : p.sel.type === 'shape' ? $('nodes').querySelector(`[data-shape="${CSS.escape(id)}"]`) : null;
        if (el) { el.classList.add('rsel'); el.style.setProperty('--rc', p.color); }
        const r = rects[id];
        if (r && el) html += `<div class="rsel-tag" style="left:${viewport.x + r.x * viewport.zoom}px;top:${viewport.y + r.y * viewport.zoom - 4}px;background:${p.color}">${esc(p.nick)}</div>`;
      }
    }
  }
  layer.innerHTML = html;
  checkCellConflict();
}

function updateUndoButtons() {
  document.getElementById('btnUndo')?.classList.toggle('off', !undoStack.length);
  document.getElementById('btnRedo')?.classList.toggle('off', !redoStack.length);
}

// ------------------------------------------------------------------ model rules
function fkName(parent, pc, child, used) {
  if (/^Key[0-9]*$/.test(pc.physical) && child.columns.some(c => c.physical === pc.physical)) {
    return nextName(child.columns, 'Key');
  }
  const base = pc.physical === 'id'
    ? `${parent.physical}_${pc.physical}` : pc.physical;
  let name = base, i = 2;
  while (child.columns.some((c) => c.physical === name && (c.pk || used.has(c.id)))) name = `${base}_${i++}`;
  return name;
}

// Identifying edges propagate keys. A cycle would generate new key columns on every edit.
function canIdentify(parent, child) {
  const visited = new Set();
  const queue = [child];
  while (queue.length) {
    const id = queue.pop();
    if (id === parent) return false;
    if (visited.has(id)) continue;
    visited.add(id);
    for (const r of D.relations) if (r.identifying && r.from === id) queue.push(r.to);
  }
  return true;
}

function changeIdentification(r, on) {
  if (!r || on === r.identifying) return;
  if (on && !canIdentify(r.from, r.to)) {
    toast('식별 관계가 순환합니다. 비식별 관계로 연결하세요.');
    return;
  }
  const child = tableById(r.to);
  const inherited = new Set(r.cols.map(p => p.child));
  if (!on && D.relations.some(x => x.from === child.id) && !child.columns.some(c => c.pk && !inherited.has(c.id))) {
    toast('이 테이블을 참조하는 관계가 있어요. 다른 기본키를 먼저 지정하세요.');
    return;
  }
  mutate('관계 유형 변경', () => {
    for (const c of child.columns.filter(c => inherited.has(c.id))) setColumnKey(child, c, on);
    r.identifying = on;
  });
}

// A promoted field follows the other keys. Demotion appends it to the regular fields.
function setColumnKey(t, c, pk) {
  c.pk = pk;
  if (pk) c.nn = true;
  t.columns.splice(t.columns.indexOf(c), 1);
  const index = pk ? t.columns.findLastIndex(x => x.pk) + 1 : t.columns.length;
  t.columns.splice(index, 0, c);
}

function requiredKey(t, c) {
  return c.pk && !t.columns.some(x => x !== c && x.pk) && D.relations.some(r => r.from === t.id);
}

function inheritedKey(t, c) {
  return D.relations.some(r => r.identifying && r.to === t.id && r.cols.some(p => p.child === c.id));
}

function normalize() {
  const sids = new Set(D.shapes.map((x) => x.id));
  D.links = D.links.filter((l) => sids.has(l.from) && sids.has(l.to));
  D.msgs = D.msgs.filter((m) => sids.has(m.from) && sids.has(m.to));
  const tids = new Set(D.tables.map((t) => t.id));
  D.relations = D.relations.filter((r) => tids.has(r.from) && tids.has(r.to));
  // Imported diagrams may contain cycles too. Break the cycle before propagating keys.
  for (const r of D.relations) if (r.identifying && !canIdentify(r.from, r.to)) r.identifying = false;
  for (let pass = 0; pass <= D.tables.length; pass++) {
    let changed = false;
    for (const r of D.relations) {
      const parent = tableById(r.from);
      const child = tableById(r.to);
      const self = r.from === r.to;
      if (self && r.identifying) r.identifying = false;
      const pks = parent.columns.filter((c) => c.pk);
      const used = new Set(D.relations.filter((x) => x !== r && x.to === r.to).flatMap((x) => x.cols.map((p) => p.child)));
      const pairs = [];
      for (const pc of pks) {
        let pair = r.cols.find((p) => p.parent === pc.id);
        let cc = pair && child.columns.find((c) => c.id === pair.child);
        if (!cc) {
          const name = fkName(parent, pc, child, used);
          cc = child.columns.find((c) => c.physical === name && !used.has(c.id) && !pairs.some((p) => p.child === c.id) && !(c.pk && pc.id === c.id));
          if (!cc) {
            cc = { id: uid('c'), physical: name, logical: pc.logical, type: pc.type, domainId: pc.domainId || '', pk: false, nn: true, uq: false, ai: false, def: '', comment: '' };
            child.columns.push(cc);
          }
          changed = true;
        }
        if (cc.type !== pc.type || (cc.domainId || '') !== (pc.domainId || '')) { cc.type = pc.type; cc.domainId = pc.domainId || ''; changed = true; }
        if (cc.ai) cc.ai = false;
        if (r.identifying && !self && !cc.pk) { setColumnKey(child, cc, true); changed = true; }
        pairs.push({ parent: pc.id, child: cc.id });
      }
      // drop child columns whose parent key disappeared
      for (const old of r.cols) {
        if (!pairs.some((p) => p.child === old.child)) {
          const stillUsed = D.relations.some((x) => x !== r && x.cols.some((p) => p.child === old.child));
          if (!stillUsed && pks.length) { child.columns = child.columns.filter((c) => c.id !== old.child); changed = true; }
        }
      }
      if (JSON.stringify(pairs) !== JSON.stringify(r.cols)) { r.cols = pairs; changed = true; }
    }
    if (!changed) break;
  }
  for (const t of D.tables) if (t.checks || t.uniques || t.indexes) cleanConstraints(t);
}

function removeRelation(r) {
  const child = tableById(r.to);
  for (const p of r.cols) {
    const stillUsed = D.relations.some((x) => x !== r && x.cols.some((q) => q.child === p.child));
    if (!stillUsed && child) child.columns = child.columns.filter((c) => c.id !== p.child);
  }
  D.relations = D.relations.filter((x) => x !== r);
}

function deleteSelection(quiet = false) {
  if (!sel.type || !sel.ids.length) return;
  const ids = new Set(sel.ids);
  const n = ids.size;
  mutate(`Delete ${sel.type}`, () => {
    if (sel.type === 'table') {
      for (const r of [...D.relations]) if (ids.has(r.from) || ids.has(r.to)) { if (!ids.has(r.to)) removeRelation(r); else D.relations = D.relations.filter((x) => x !== r); }
      D.tables = D.tables.filter((t) => !ids.has(t.id));
    } else if (sel.type === 'memo') {
      D.memos = D.memos.filter((m) => !ids.has(m.id));
    } else if (sel.type === 'rel') {
      for (const r of [...D.relations]) if (ids.has(r.id)) removeRelation(r);
    } else if (sel.type === 'shape') {
      D.shapes = D.shapes.filter((x) => !ids.has(x.id));
      D.links = D.links.filter((l) => !ids.has(l.from) && !ids.has(l.to));
      D.msgs = D.msgs.filter((m) => !ids.has(m.from) && !ids.has(m.to));
    } else if (sel.type === 'link') {
      D.links = D.links.filter((l) => !ids.has(l.id));
    } else if (sel.type === 'msg') {
      D.msgs = D.msgs.filter((m) => !ids.has(m.id));
    }
    sel = { type: null, ids: [] };
  });
  if (!quiet) toast(`${n}개를 지웠어요. Ctrl+Z로 되돌릴 수 있어요.`);
}

// ------------------------------------------------------------------ icons
const ICON = {
  pointer: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 3l12 9-5.2 1.2L15.5 19l-2.4 1.1-2.7-5.8L6 18z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  range: '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="4" y="5" width="16" height="14" fill="none" stroke="#fff" stroke-width="1.7" stroke-dasharray="3 2.4"/></svg>',
  ident: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M3 12h18" stroke="#fff" stroke-width="2"/><path d="M6 8v8M17 7l4 5-4 5" stroke="#fff" stroke-width="1.8" fill="none"/></svg>',
  nonident: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M3 12h18" stroke="#fff" stroke-width="2" stroke-dasharray="3 2.4"/><path d="M6 8v8M17 7l4 5-4 5" stroke="#fff" stroke-width="1.8" fill="none"/></svg>',
  both: '<span class="txt-ico">½</span>',
  L: '<span class="txt-ico">L</span>',
  P: '<span class="txt-ico">P</span>',
};

// ------------------------------------------------------------------ layout
function buildShell() {
  const app = document.getElementById('app');
  app.innerHTML = `
<article class="sr-only" id="a11y"></article>
<header class="ed-top">
  <button class="tb pal-btn" data-cmd="palette" title="다이어그램 종류 바꾸기"><span class="material-icons">category</span></button>
  <span class="ed-logo" title="${BRAND}">${LOGO_SVG}</span>
  <h1 class="ed-title"><a id="title" href="#" title="다이어그램 이름"></a></h1>
  <button class="tb" id="btnRename" title="이름 바꾸기"><span class="material-icons">edit</span></button>
  <span class="sep"></span>
  <button class="tb off" id="btnUndo" title="Undo (Ctrl+Z)"><span class="material-icons">undo</span></button>
  <button class="tb off" id="btnRedo" title="Redo (Ctrl+Y)"><span class="material-icons">redo</span></button>
  <span class="sep"></span>
  <button class="tb" data-cmd="arrange" title="자동 정렬"><span class="material-icons">auto_awesome_mosaic</span></button>
  <button class="tb" id="btnGrid" title="격자 보기 / 격자에 맞추기"><span class="material-icons">grid_view</span></button>
  <button class="tb team-entry" data-cmd="team" title="함께 편집하기" aria-label="함께 편집하기"><span class="material-icons">groups</span>함께 편집하기<span id="teamCount"></span></button>
  <div class="ed-top-right">
    ${window.ACADEMY?.home ? '<button class="tb" data-cmd="home" title="내 ERD 목록 (홈)"><span class="material-icons">home</span></button>' : ''}
    <button class="tb" data-cmd="study" title="설계 검토 · 요구사항 대조 · 더미 데이터 · SQL 학습"><span class="material-icons">school</span></button>
    <button class="tb ai-btn" data-cmd="ai" title="AI로 그리기·고치기"><span class="material-icons">auto_awesome</span><span class="tb-txt">AI</span></button>
    <button class="tb bell-btn" data-cmd="notifs" title="알림"><span class="material-icons">notifications_none</span><i class="rb-count" id="notifCount"></i></button>
    <button class="tb" data-cmd="gallery" title="갤러리"><span class="material-icons">photo_library</span></button>
    <button class="tb" data-cmd="new" title="새 다이어그램"><span class="material-icons">note_add</span></button>
    <button class="tb" data-cmd="copy" title="이 다이어그램 복제"><span class="material-icons">content_copy</span></button>
    <button class="tb" data-cmd="editlock" id="btnEditLock" title="편집 잠그기 (보기 전용)" aria-pressed="false"><span class="material-icons">lock_open</span></button>
    <button class="tb" data-cmd="lock" title="공개 범위와 공유"><span class="material-icons">share</span></button>

    <button class="tb" data-cmd="settings" title="설정"><span class="material-icons">settings</span></button>
    <button class="tb" data-cmd="search" title="테이블 찾기"><span class="material-icons">search</span></button>
    <button class="tb" data-cmd="keys" title="단축키 안내 (?)"><span class="material-icons">keyboard</span></button>
  </div>
  <button class="tb ed-menu-btn" data-cmd="menu" aria-label="메뉴"><span class="material-icons">menu</span><i class="rb-count notif-n"></i></button>
  <div class="ed-menu" id="edMenu">
    ${window.ACADEMY?.home ? '<button data-cmd="home"><span class="material-icons">home</span>홈</button>' : ''}
    <button data-cmd="ai"><span class="material-icons">auto_awesome</span>AI</button>
    <button data-cmd="notifs"><span class="material-icons">notifications_none</span>알림<i class="rb-count notif-n"></i></button>
    <button data-cmd="lock"><span class="material-icons">share</span>공개 범위와 공유</button>
    <button data-cmd="arrange"><span class="material-icons">auto_awesome_mosaic</span>자동 정렬</button>
    <button data-cmd="gallery"><span class="material-icons">photo_library</span>갤러리</button>
    <button data-cmd="new"><span class="material-icons">note_add</span>새 다이어그램</button>
    <button data-cmd="copy"><span class="material-icons">content_copy</span>이 다이어그램 복제</button>
    <button data-cmd="editlock"><span class="material-icons">lock</span>편집 잠금 켜기/끄기</button>
    <button data-cmd="settings"><span class="material-icons">settings</span>설정</button>
    <button data-cmd="study"><span class="material-icons">school</span>설계 검토 · 학습</button>
    <button data-cmd="panel"><span class="material-icons">tune</span>속성 패널</button>
    <button data-cmd="search"><span class="material-icons">search</span>테이블 찾기</button>
    <button data-cmd="keys"><span class="material-icons">keyboard</span>단축키 안내</button>
  </div>
</header>

<div class="ed-canvas" id="canvas" tabindex="0" aria-label="다이어그램 캔버스">
  <div class="world" id="world"><svg class="rels" id="rels"></svg><div class="nodes" id="nodes"></div><div class="cbadges" id="cbadges"></div><div class="ttools" id="ttools"></div><div class="marquee" id="marquee"></div></div>
  <div class="cursors" id="cursors" aria-hidden="true"></div><div class="cursors" id="pointers" aria-hidden="true"></div>
  <div class="hint" id="hint"></div>
  <div class="minimap" id="minimap"><canvas id="mini" width="152" height="100"></canvas></div>
  <div class="zoom-label" id="zoomLabel">100%</div>
</div>

<section class="ed-left" aria-label="도구" id="leftbar"></section>
<section class="subbar" aria-label="도형 도구" id="subbar"></section>
<div class="pal-menu" id="palMenu" role="menu"></div>

<section class="ed-rbar" aria-label="보조 도구">
  <button class="lt" data-cmd="panel" title="속성 (Enter)"><span class="material-icons">tune</span></button>
  <button class="lt" data-panel="tables" title="엔티티 목록"><span class="material-icons">assignment</span></button>
  <button class="lt" data-panel="memos" title="메모"><span class="material-icons">chat_bubble_outline</span></button>
  <button class="lt" data-panel="snapshots" title="스냅샷"><span class="material-icons">camera_roll</span></button>
  <button class="lt" data-panel="history" title="변경 이력"><span class="material-icons">history</span></button>
  <button class="lt" data-panel="chat" title="메시지"><span class="material-icons">question_answer</span></button>
  <button class="lt" data-panel="comments" title="댓글"><span class="material-icons">forum</span><i class="rb-count" id="cmtCount"></i></button>
  <div class="rbar-bottom">
    <button class="lt" data-cmd="minimap" title="미니맵 보기/숨기기"><span class="material-icons">picture_in_picture_alt</span></button>
    <button class="lt" data-cmd="zoomin" title="확대"><span class="material-icons">add_circle_outline</span></button>
    <input class="zoom-in" id="zoomPct" value="100%" aria-label="확대 비율 (%)" title="확대 비율: 숫자를 넣고 Enter (15~300)">
    <button class="lt" data-cmd="zoomout" title="축소"><span class="material-icons">remove_circle_outline</span></button>
    <button class="lt" data-cmd="fit" title="화면에 맞추기"><span class="material-icons">crop_free</span></button>
    <button class="lt" data-cmd="zoom100" title="Actual size (100%)"><span class="material-icons">center_focus_strong</span></button>
    <button class="lt" data-cmd="fullscreen" title="전체 화면"><span class="material-icons">fullscreen</span></button>
  </div>
</section>

<section class="ed-bottom" aria-label="다이어그램 작업">
  <button class="bb" data-cmd="domain"><span class="material-icons">content_paste</span>도메인</button>
  <button class="bb" data-cmd="import"><span class="material-icons">move_to_inbox</span>가져오기</button>
  <button class="bb" data-cmd="export"><span class="material-icons">outbox</span>내보내기</button>
  <button class="bb team-chip" data-cmd="team" id="teamChip"><span class="material-icons">groups</span><span id="teamChipText">팀 공유</span></button>
  <span class="peers" id="peers" aria-live="polite"></span>
  <span class="saved" id="savedState">이 브라우저에 저장됨</span>
</section>

<aside class="ed-panel" id="panel" aria-label="속성">
  <div class="panel-bar"><span id="panelTitle">다이어그램</span><button class="panel-close" data-cmd="closepanel" aria-label="패널 닫기"><span class="material-icons">close</span></button></div>
  <div class="panel-body" id="panelBody"></div>
</aside>

<div id="modalRoot"></div>`;
}

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ left tool bar (per diagram kind)
function renderLeft() {
  const P = PALETTES[palette] || PALETTES.erd;
  const common = `
  <button class="lt" data-tool="select" title="선택 (S)">${ICON.pointer}</button>
  <button class="lt" data-tool="range" title="다중 선택 (G 또는 Shift + 드래그)">${ICON.range}</button>
  <button class="lt" data-tool="container" title="컨테이너(영역) 추가 · 드래그로 영역 지정"><span class="material-icons">crop_free</span></button>
  <button class="lt" data-tool="hand" title="화면 이동 (H 또는 Space 누른 채)"><span class="material-icons">pan_tool</span></button>
  <div class="lgroup">${SUBS.map(([k, ic, n]) => `<button class="lt sm${openBars.has(k) ? ' on' : ''}" data-sub="${k}" title="${n}"><span class="material-icons">${ic}</span></button>`).join('')}</div>`;
  let body;
  if (palette === 'erd') {
    body = `
  <button class="lt" data-tool="table" title="새로운 엔티티 추가 (N)"><span class="material-icons">table_chart</span></button>
  <button class="lt" data-tool="memo" title="새로운 메모 추가 (M)"><span class="material-icons">description</span></button>
  <span class="lsep"></span>
  ${CARD_ORDER.map((c, i) => `<button class="lt" data-tool="rel:${c}" title="${CARDS[c].label} (${i + 1}) · 부모 → 자식">${cardIcon(c)}</button>`).join('')}
  <span class="lsep"></span>
  <button class="lt" data-view="both" title="논리명 + 물리명 (Q)">${ICON.both}</button>
  <button class="lt" data-view="logical" title="논리명만 (W)">${ICON.L}</button>
  <button class="lt" data-view="physical" title="물리명만 (E)">${ICON.P}</button>
  <button class="lt" data-cmd="viewmenu" title="보기: 컬럼(전체·PK/FK만·테이블명만), 관계선, 관계 강조"><span class="material-icons">visibility</span></button>
  <div class="lgroup"><button class="lt sm" data-ident="1" title="식별 관계 (자식의 기본키에 부모 키 포함, 실선)">${ICON.ident}</button><button class="lt sm" data-ident="0" title="비식별 관계 (점선)">${ICON.nonident}</button></div>
`;
  } else {
    const kinds = P.kinds.map((k) => `<button class="lt" data-tool="shape:${k}" title="${KINDS[k].label}: 캔버스를 클릭해 놓기">${kindIcon(k)}</button>`).join('');
    const links = (P.links || []).map((k) => `<button class="lt" data-tool="link:${k}" title="${LINK_PRESETS[k].label}: 시작 도형을 클릭한 뒤 끝 도형을 클릭 (도형 가장자리의 점을 끌어도 됩니다)">${linkIcon(k)}</button>`).join('');
    const msgs = (P.msgs || []).map((k) => `<button class="lt" data-tool="msg:${k}" title="${MSG_KINDS[k]}: 보내는 참여자의 세로선을 원하는 높이에서 클릭한 뒤 받는 참여자를 클릭">${msgIcon(k)}</button>`).join('');
    body = `${kinds}<button class="lt more-btn" data-cmd="moreShapes" title="도형 더 보기 (${MORE_KINDS.length}종)"><span class="material-icons">add_box</span></button><button class="lt" data-tool="memo" title="새로운 메모 추가 (M)"><span class="material-icons">description</span></button>
  <span class="lsep"></span>${links}${msgs}`;
  }
  $('leftbar').innerHTML = common + body;
  renderSubTools();
}

// the four dark buttons open a second, one-column tool bar next to the left bar
const SUBS = [['shapes', 'category', '도형 · 연결선'], ['seq', 'sync_alt', '시퀀스 다이어그램'], ['flow', 'account_tree', '플로우차트'], ['uml', 'class', 'UML']];
const openBars = new Set();
try {
  const saved = JSON.parse(localStorage.getItem('erd:subtools') || '[]');
  if (Array.isArray(saved)) for (const k of saved) {
    if (SUBS.some(([key]) => key === k)) openBars.add(k);
  }
} catch { /* storage is optional */ }
function subTools(k) {
  const sh = (kind) => `<button class="lt" data-tool="shape:${kind}" title="${KINDS[kind].label}: 캔버스를 클릭해 놓기">${kindIcon(kind)}</button>`;
  const ln = (p) => `<button class="lt" data-tool="link:${p}" title="${LINK_PRESETS[p].label}: 시작 도형을 클릭한 뒤 끝 도형을 클릭">${linkIcon(p)}</button>`;
  const mg = (m) => `<button class="lt" data-tool="msg:${m}" title="${MSG_KINDS[m]}: 보내는 참여자의 세로선을 클릭한 뒤 받는 참여자를 클릭">${msgIcon(m)}</button>`;
  const sep = '<span class="lsep"></span>';
  if (k === 'shapes') {
    const basics = ['rect', 'rounded', 'ellipse', 'diamond', 'cloud', 'cube', 'arrowR', 'callout', 'star', 'pentagon', 'trapezoid', 'bracket', 'brace', 'folder', 'server', 'text'];
    return basics.map(sh).join('') + sep + ['arrow', 'flow', 'line', 'dashed', 'both'].map(ln).join('')
      + '<button class="lt more-btn" data-cmd="moreShapes" title="도형 더 보기"><span class="material-icons">add_box</span></button>';
  }
  if (k === 'seq') {
    const frames = ['alt', 'opt', 'loop', 'par'].map(f => `<button class="lt frame-tool" data-tool="frame:${f}" title="${f} 프레임 추가">${f}</button>`).join('');
    return sh('lifeline') + sh('activation') + mg('sync') + mg('reply')
      + '<button class="lt" data-cmd="seqNumbers" title="메시지 자동 번호"><span class="material-icons">format_list_numbered</span></button>' + sh('note') + sh('angular') + '<button class="lt frame-tool" data-tool="frame:ref" title="참조 프레임 추가">ref</button>' + sh('divider') + frames
      + '<button class="lt frame-tool" data-tool="separator" title="else 구분선 추가">else</button>' + sep + sh('actorline') + mg('async') + mg('self');
  }
  if (k === 'uml') return ['class','interface','package','component','actor','initial','final'].map(sh).join('')
    + ['inheritance','realization','association','aggregation','composition','dependency'].map(ln).join('')
    + sep + ['enum','note','usecase'].map(sh).join('');
  return ['terminator','io','document','subprocess','database','preparation','manual','swimlane'].map(sh).join('')
    + sep + ['process','decision','connector'].map(sh).join('') + PALETTES.flow.links.map(ln).join('');
}
function toggleSub(k) {
  if (openBars.has(k)) openBars.delete(k);
  else openBars.add(k);
  try { localStorage.setItem('erd:subtools', JSON.stringify([...openBars])); } catch { /* private window */ }
  renderSubTools();
}
function renderSubTools() {
  const bar = $('subbar');
  bar.innerHTML = [...openBars].map(name => `<div class="tool-column" role="group" aria-label="${SUBS.find(x => x[0] === name)[2]}">${subTools(name)}</div>`).join('');
  bar.classList.toggle('open', openBars.size > 0);
  document.querySelectorAll('[data-sub]').forEach(b => {
    b.classList.toggle('on', openBars.has(b.dataset.sub));
    b.setAttribute('aria-expanded', openBars.has(b.dataset.sub));
  });
  updateToolButtons();
}

function paletteMenu() {
  const m = $('palMenu');
  if (m.classList.contains('open') && !m.classList.contains('more')) { m.classList.remove('open'); return; }
  m.classList.remove('more');
  m.style.top = '';
  m.innerHTML = '<div class="pal-h">다이어그램 종류 (도구 모음)</div>' + Object.entries(PALETTES).map(([k, v]) => `<button data-pal="${k}" class="${k === palette ? 'on' : ''}"><span class="material-icons">${v.icon}</span>${v.label}</button>`).join('')
    + '<div class="pal-note">한 캔버스에 여러 종류를 섞어 그릴 수 있습니다.</div>';
  m.classList.add('open'); m.style.width = '';
}
function moreShapesMenu(btn) {
  const m = $('palMenu');
  if (m.classList.contains('open') && m.classList.contains('more')) { m.classList.remove('open', 'more'); return; }
  const P = PALETTES[palette] || PALETTES.shapes;
  const all = [...new Set([...(P.kinds || []), ...Object.keys(KINDS).filter((k) => !MORE_KINDS.includes(k)), ...MORE_KINDS])];
  const cell = (k) => `<button data-tool="shape:${k}" title="${KINDS[k].label}" aria-label="${KINDS[k].label}">${kindIcon(k)}</button>`;
  m.innerHTML = `<div class="pal-h">모든 도형 — 고른 뒤 캔버스를 클릭</div><div class="more-grid">${all.map(cell).join('')}</div>`;
  m.classList.add('open', 'more');
  m.style.top = '';
  // fill the height first, then add columns (a column-flow grid does not size its own width)
  const rows = Math.max(4, Math.floor((innerHeight - 88 - 40) / 40));
  const cols = Math.ceil(all.length / rows);
  const g = m.querySelector('.more-grid');
  g.style.gridTemplateRows = `repeat(${rows}, 38px)`;
  m.style.width = `${cols * 44 + 14}px`;
}
function setPalette(k, { remember = true } = {}) {
  if (!PALETTES[k]) return;
  palette = k;
  if (remember && D.kind !== k) { D.kind = k; save(); }
  $('palMenu').classList.remove('open');
  if (tool !== 'select' && tool !== 'range' && tool !== 'hand') setTool('select');
  renderLeft();
  setHint('');
}


// ------------------------------------------------------------------ canvas rendering
function selectedSet(type) { return sel.type === type ? new Set(sel.ids) : new Set(); }

// ------------------------------------------------------------------ table groups
// A table belongs to a group box when its top-left corner lies inside the box (like the AI tools).
const isGroupBox = (x) => x?.kind === 'group';
const groupBoxes = () => D.shapes.filter(isGroupBox);
function groupMembers(g) { return D.tables.filter((t) => inBox(t, g)); }
function groupsOf(t) { return groupBoxes().filter((g) => inBox(t, g)); }
// locked: the box or any box a table sits in does not move by dragging
function pinned(o) {
  if (o.locked) return true;
  if (o.columns) return groupsOf(o).some((g) => g.locked);
  return false;
}
function saveFolds() { setPref(FOLD_KEY, JSON.stringify([...folded].filter((id) => shapeById(id)))); }
function toggleFold(id, on = !folded.has(id)) {
  if (on) folded.add(id); else folded.delete(id);
  saveFolds();
  renderCanvas();
  if (sel.type === 'shape') renderPanel();
}
function setOnlyGroup(id) {
  onlyGroup = id || null;
  if (onlyGroup) folded.delete(onlyGroup);
  renderCanvas();
  if (onlyGroup) { const g = shapeById(onlyGroup); if (g) fitBox(g); }
}
// what this person's group view hides: tables of folded boxes stand in for their box,
// and "only this group" hides everything outside it
function groupView() {
  const v = { hide: new Map(), fold: new Map(), hideShapes: new Set(), hideMemos: new Set() };
  const boxes = groupBoxes().sort((a, b) => b.w * b.h - a.w * a.h);
  const only = onlyGroup && boxes.find((g) => g.id === onlyGroup);
  if (onlyGroup && !only) onlyGroup = null;
  const within = (o, g, h = o.h || 0) => o.x >= g.x && o.y >= g.y && o.x + (o.w || 0) <= g.x + g.w && o.y + h <= g.y + g.h;
  if (only) {
    for (const t of D.tables) if (!inBox(t, only)) v.hide.set(t.id, null);
    for (const x of D.shapes) if (x !== only && !within(x, only)) v.hideShapes.add(x.id);
    for (const m of D.memos) if (!within(m, only)) v.hideMemos.add(m.id);
  }
  for (const g of boxes) {
    if (!folded.has(g.id) || v.hideShapes.has(g.id)) continue;
    const members = groupMembers(g);
    v.fold.set(g.id, members.length);
    for (const t of members) if (!v.hide.has(t.id)) v.hide.set(t.id, g);
    for (const x of D.shapes) if (x !== g && within(x, g)) v.hideShapes.add(x.id);
    for (const m of D.memos) if (within(m, g)) v.hideMemos.add(m.id);
  }
  return v;
}
const FOLD_H = 40;
// relations as drawn: inside a folded box they disappear, between boxes one line per pair is enough
function shownRelations() {
  if (!gview.hide.size) return D.relations;
  const seen = new Set();
  return D.relations.filter((r) => {
    const a = gview.hide.get(r.from), b = gview.hide.get(r.to);
    if (a === null || b === null) return false;
    if (a === undefined && b === undefined) return true;
    const ka = a ? a.id : r.from, kb = b ? b.id : r.to;
    if (ka === kb) return false;
    const key = [ka, kb].sort().join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
// tables -> a new group box around them
function groupTables(ids, name) {
  const list = D.tables.filter((t) => ids.includes(t.id));
  if (!list.length) return null;
  const g = newShape('group', 0, 0, uid('s'));
  Object.assign(g, boxAround(list, rects), { text: name || `그룹 ${groupBoxes().length + 1}` });
  return g;
}
// people one may name as a table's owner: those already named, me, and who is here now
function ownerNames() {
  const names = new Set(D.tables.map((t) => t.owner).filter(Boolean));
  names.add(me());
  for (const p of team.peers || []) if (p.presence?.nick) names.add(p.presence.nick);
  return [...names].sort((a, b) => a.localeCompare(b, 'ko'));
}
function lockTables(on) {
  if (readOnlyNow()) { lockedToast(); return; }
  const ids = new Set(sel.type === 'table' ? sel.ids : []);
  if (!ids.size) return;
  mutate(on ? 'Lock tables' : 'Unlock tables', () => { for (const t of D.tables) if (ids.has(t.id)) { if (on) t.locked = true; else delete t.locked; } });
  toast(on ? `테이블 ${ids.size}개의 위치를 잠갔어요.` : `테이블 ${ids.size}개의 위치 잠금을 풀었어요.`);
}
function groupSelection() {
  if (readOnlyNow()) { lockedToast(); return; }
  if (sel.type !== 'table' || !sel.ids.length) { toast('묶을 테이블을 먼저 선택하세요.'); return; }
  let g;
  mutate('Group tables', () => { g = groupTables(sel.ids); if (g) D.shapes.unshift(g); });
  if (g) { select('shape', [g.id]); openPanelMobile(); renderPanel(); toast(`테이블 ${groupMembers(g).length}개를 "${g.text}"(으)로 묶었어요. 이름과 색은 오른쪽에서 고칠 수 있어요.`, 4000); }
}
// pack the tables of every group box into a tidy grid, fit the boxes, then place the boxes side by side
function arrangeGroups() {
  if (readOnlyNow()) { lockedToast(); return; }
  if (!groupBoxes().some((g) => !g.locked)) { toast(groupBoxes().length ? '잠기지 않은 그룹이 없어요.' : '먼저 테이블을 그룹으로 묶으세요.'); return; }
  // folded tables have no size of their own on screen: use what they had when last shown
  const sizes = {};
  for (const t of D.tables) sizes[t.id] = (!gview.hide.has(t.id) && rects[t.id]) || tableSizes.get(t.id) || { w: 260, h: 160 };
  let done = [];
  mutate('Arrange groups', () => { done = packGroups(D, sizes); });
  fit();
  toast(`그룹 ${done.length}개를 정리했어요 (Ctrl+Z로 되돌리기).`, 3500);
}
function fitBox(g) {
  const va = visibleArea();
  const zoom = Math.max(0.2, Math.min(1.5, Math.min(va.width / (g.w + 80), va.height / (g.h + 80))));
  viewport = { zoom, x: va.left + (va.width - g.w * zoom) / 2 - g.x * zoom, y: va.top + (va.height - g.h * zoom) / 2 - g.y * zoom };
  applyTransform();
}
function renderGroupBar() {
  document.querySelector('.ed-gview')?.remove();
  const g = onlyGroup && shapeById(onlyGroup);
  if (!g) return;
  $('canvas').insertAdjacentHTML('beforeend', `<div class="ed-gview"><span class="material-icons" style="font-size:16px">filter_center_focus</span><span><b>${esc(g.text)}</b>만 보는 중</span><button data-gall>모두 보기</button></div>`);
  const bar = document.querySelector('.ed-gview');
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  bar.querySelector('[data-gall]').addEventListener('click', () => setOnlyGroup(null));
}

function renderCanvas() {
  document.body.classList.toggle('no-copy', !!noCopyWhyNow());
  pruneSelection();
  const tsel = selectedSet('table');
  const msel = selectedSet('memo');
  const ssel = selectedSet('shape');
  const fks = fkColumnIds(D);
  const back = isContainer;
  gview = groupView();
  const shapeOut = (x) => {
    const n = gview.fold.get(x.id);
    return n == null ? shapeHtml(x, { selected: ssel.has(x.id) })
      : shapeHtml({ ...x, h: FOLD_H, _fold: n }, { selected: ssel.has(x.id) }).replace('class="erd-shape', 'class="erd-shape folded');
  };
  const shapesShown = D.shapes.filter((x) => !gview.hideShapes.has(x.id));
  $('nodes').innerHTML = shapesShown.filter(back).map(shapeOut).join('')
    + shapesShown.filter((x) => !back(x)).map(shapeOut).join('')
    + D.tables.filter((t) => !gview.hide.has(t.id)).map((t) => tableHtml(D, t, { selected: tsel.has(t.id), fks, colMode })).join('')
    + D.memos.filter((m) => !gview.hideMemos.has(m.id)).map((m) => memoHtml(m, msel.has(m.id))).join('');
  if (pendingFrom) $('nodes').querySelector(`[data-shape="${CSS.escape(pendingFrom.id)}"]`)?.classList.add('pending');
  if (pendingParent) $('nodes').querySelector(`[data-id="${CSS.escape(pendingParent)}"]`)?.classList.add('pending');
  if (D.settings.canvas) $('nodes').insertAdjacentHTML('afterbegin', `<div class="canvas-bounds" style="width:${D.settings.canvas.w}px;height:${D.settings.canvas.h}px"></div>`);
  rects = measure($('world'));
  // a folded box stands in for its tables, so relations to them end at the box
  for (const t of D.tables) if (rects[t.id] && !gview.hide.has(t.id)) tableSizes.set(t.id, { w: rects[t.id].w, h: rects[t.id].h });
  for (const [id, g] of gview.hide) if (g && rects[g.id]) { const b = rects[g.id]; rects[id] = { x: b.x, y: b.y, w: b.w, h: b.h, rows: {}, folded: g.id }; }
  paintPreviews();
  drawRels();
  $('title').textContent = D.name || '제목 없음';
  document.title = `${D.name || '제목 없음'} - ${BRAND}`;
  updateToolButtons();
  renderMinimap();
  renderA11y();
  renderRemote();
  renderBadges();
  renderTableTools();
  applyHover();
  applyFocus();
  applyDiffMarks();
  renderGroupBar();
}

// the view menu next to the left bar's eye button
function viewMenu(anchor) {
  const old = document.querySelector('.view-pop');
  if (old) { old.remove(); return; }
  const pop = document.createElement('div');
  pop.className = 'view-pop';
  const draw = () => {
    const opt = (k, l) => `<button class="vp-b${colMode === k ? ' on' : ''}" data-vcol="${k}">${l}</button>`;
    pop.innerHTML = `<div class="vp-l">컬럼</div><div class="vp-row">${opt('all', '전체')}${opt('keys', 'PK/FK만')}${opt('none', '테이블명만')}</div>
      <label class="chk"><input type="checkbox" data-vrel${hideRels ? '' : ' checked'}> 관계선 보이기</label>
      <label class="chk"><input type="checkbox" data-vfocus${focusRel ? ' checked' : ''}> 테이블을 고르면 부모·자식 강조</label>
      ${groupBoxes().length ? `<div class="vp-l">그룹</div><select data-vgroup aria-label="보일 그룹"><option value="">모든 그룹</option>${groupBoxes().map((g) => `<option value="${esc(g.id)}"${onlyGroup === g.id ? ' selected' : ''}>${esc(g.text)}만</option>`).join('')}</select>
      <div class="vp-row"><button class="vp-b" data-vfold="1">모두 접기</button><button class="vp-b" data-vfold="0">모두 펼치기</button></div>` : ''}`;
  };
  draw();
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${r.right + 8}px`;
  document.body.appendChild(pop);
  pop.style.top = `${Math.max(8, Math.min(r.top, innerHeight - pop.offsetHeight - 8))}px`;
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-vcol]');
    if (b) { colMode = b.dataset.vcol; setPref('erd:colMode', colMode); renderCanvas(); draw(); }
    const f = e.target.closest('[data-vfold]');
    if (f) { folded = new Set(f.dataset.vfold === '1' ? groupBoxes().map((g) => g.id) : []); saveFolds(); renderCanvas(); }
  });
  pop.addEventListener('change', (e) => {
    if (e.target.matches('[data-vrel]')) { hideRels = !e.target.checked; setPref('erd:hideRels', hideRels ? '1' : '0'); }
    if (e.target.matches('[data-vfocus]')) { focusRel = e.target.checked; setPref('erd:focusRel', focusRel ? '1' : '0'); }
    if (e.target.matches('[data-vgroup]')) { setOnlyGroup(e.target.value); return; }
    renderCanvas();
  });
  setTimeout(() => document.addEventListener('pointerdown', function off(e) {
    if (pop.contains(e.target) || anchor.contains(e.target)) return;
    pop.remove(); document.removeEventListener('pointerdown', off);
  }), 0);
}

// one selected table: its parents and children stand out, everything else steps back
function applyFocus() {
  const world = $('world');
  world.classList.toggle('rels-hidden', hideRels);
  const tid = focusRel && sel.type === 'table' && sel.ids.length === 1 ? sel.ids[0] : null;
  const rels = tid ? D.relations.filter((r) => r.from === tid || r.to === tid) : [];
  const on = !!tid && rels.length > 0;
  world.classList.toggle('focus-on', on);
  document.querySelector('.focus-legend')?.remove();
  if (!on) {
    $('nodes').querySelectorAll('.f-parent, .f-child, .f-dim').forEach((el) => el.classList.remove('f-parent', 'f-child', 'f-dim'));
    $('rels').querySelectorAll('.rel.f-dim').forEach((el) => el.classList.remove('f-dim'));
    return;
  }
  const parents = new Set(rels.filter((r) => r.to === tid && r.from !== tid).map((r) => r.from));
  const children = new Set(rels.filter((r) => r.from === tid && r.to !== tid).map((r) => r.to));
  $('nodes').querySelectorAll('.erd-table').forEach((el) => {
    const id = el.dataset.id;
    el.classList.toggle('f-parent', parents.has(id));
    el.classList.toggle('f-child', children.has(id));
    el.classList.toggle('f-dim', id !== tid && !parents.has(id) && !children.has(id));
  });
  const mine = new Set(rels.map((r) => r.id));
  $('rels').querySelectorAll('.rel[data-rel]').forEach((el) => el.classList.toggle('f-dim', !mine.has(el.dataset.rel)));
  $('canvas').insertAdjacentHTML('beforeend', `<div class="focus-legend"><span><i style="background:#f0b429"></i>부모 ${parents.size}</span><span><i style="background:#4cc38a"></i>자식 ${children.size}</span><span class="muted">관계없는 테이블은 흐리게</span></div>`);
}

function drawRels() {
  const svg = $('rels');
  drawRelations(gview.hide.size ? { ...D, relations: shownRelations() } : D, svg, rects, sel.type === 'rel' ? sel.ids[0] : null, canvasBg());
  if (!D.links.length && !D.msgs.length && !tempLink) return;
  const sm = shapesMap();
  const lsel = selectedSet('link'), gsel = selectedSet('msg');
  // number messages top to bottom, like a sequence diagram
  const order = D.msgs.map((m) => ({ m, y: (rects[m.from]?.y || 0) + (m.y || 0) })).sort((a, b) => a.y - b.y);
  const num = new Map(order.map((o, i) => [o.m.id, i + 1]));
  let html = D.links.map((l) => linkSvg(l, rects, sm, { selected: lsel.has(l.id), bg: canvasBg() })).join('')
    + D.msgs.map((m) => msgSvg(m, rects, sm, { selected: gsel.has(m.id), bg: canvasBg(), num: D.seqNumbers === false ? 0 : num.get(m.id) })).join('');
  if (tempLink) html += `<line x1="${tempLink.x1}" y1="${tempLink.y1}" x2="${tempLink.x2}" y2="${tempLink.y2}" stroke="#8b7cf6" stroke-width="1.8" stroke-dasharray="5 4"/>`;
  svg.insertAdjacentHTML('beforeend', html);
}

function applyTransform() {
  const { zoom, x, y } = viewport;
  $('world').style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  const c = $('canvas');
  c.style.backgroundSize = `${20 * zoom}px ${20 * zoom}px`;
  c.style.backgroundPosition = `${x}px ${y}px`;
  const zl = $('zoomLabel');
  const txt = `${Math.round(zoom * 100)}%`;
  const zp = $('zoomPct');
  if (zp && document.activeElement !== zp) zp.value = txt;
  if (zl.textContent !== txt) {
    zl.textContent = txt;
    zl.classList.add('show');
    clearTimeout(zl._t);
    zl._t = setTimeout(() => zl.classList.remove('show'), 1000);
  }
  renderMinimap();
  renderRemote();
}

function updateToolButtons() {
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === D.view));
  document.querySelector('[data-cmd=viewmenu]')?.classList.toggle('on', colMode !== 'all' || hideRels);
  document.querySelectorAll('[data-ident]').forEach((b) => b.classList.toggle('on', (b.dataset.ident === '1') === identMode));
  document.querySelector('[data-cmd=seqNumbers]')?.classList.toggle('on', D.seqNumbers !== false);
  $('btnGrid').classList.toggle('on', !!D.settings.grid);
  $('canvas').classList.toggle('grid', !!D.settings.grid);
  $('canvas').classList.toggle('light', D.settings.theme === 'light');
  $('canvas').dataset.mode = tool.startsWith('rel:') ? 'rel' : tool;
  $('minimap').style.display = showMinimap ? '' : 'none';
}

function renderA11y() {
  const fks = fkColumnIds(D);
  const items = D.tables.map((t) => {
    const cols = t.columns.map((c) => {
      const bits = [c.physical, colType(D, c)];
      if (c.pk) bits.push('Primary key');
      if (fks.has(c.id)) {
        const r = D.relations.find((x) => x.cols.some((p) => p.child === c.id));
        const pt = r && tableById(r.from);
        const pc = pt && pt.columns.find((x) => x.id === r.cols.find((p) => p.child === c.id).parent);
        bits.push(`Foreign key → ${pt ? pt.physical : '?'}.${pc ? pc.physical : '?'}`);
      }
      if (c.nn) bits.push('NOT NULL');
      return `<li>${esc(bits.join(' — '))}</li>`;
    }).join('');
    return `<section><h3>${esc(t.physical)}</h3><ul>${cols}</ul></section>`;
  }).join('');
  $('a11y').innerHTML = `<h1>${esc(D.name)}</h1><p>${esc(D.description || '')}</p><h2>Tables (${D.tables.length})</h2>${items}`;
}

// ------------------------------------------------------------------ minimap
function contentBounds() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of Object.values(rects)) { minX = Math.min(minX, r.x); minY = Math.min(minY, r.y); maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h); }
  for (const m of D.memos) { minX = Math.min(minX, m.x); minY = Math.min(minY, m.y); maxX = Math.max(maxX, m.x + m.w); maxY = Math.max(maxY, m.y + m.h); }
  if (minX === Infinity) return { minX: 0, minY: 0, maxX: 800, maxY: 600 };
  return { minX, minY, maxX, maxY };
}

function visibleArea() {
  const c = $('canvas').getBoundingClientRect();
  const panelW = $('panel').getBoundingClientRect();
  const rbar = document.querySelector('.ed-rbar').getBoundingClientRect();
  const right = Math.min(c.right, rbar.left);
  const left = 40 + $('subbar').offsetWidth;
  return { left, top: 40, width: Math.max(100, right - c.left - left), height: Math.max(100, c.height - 80), panelW };
}

let miniMap = null;
function renderMinimap() {
  const cv = $('mini');
  if (!cv || !showMinimap) return;
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  ctx.fillStyle = '#4a4a4a';
  ctx.fillRect(0, 0, W, H);
  const b = contentBounds();
  const va = visibleArea();
  const vx = (va.left - viewport.x) / viewport.zoom, vy = (va.top - viewport.y) / viewport.zoom;
  const vw = va.width / viewport.zoom, vh = va.height / viewport.zoom;
  const minX = Math.min(b.minX, vx) - 20, minY = Math.min(b.minY, vy) - 20;
  const maxX = Math.max(b.maxX, vx + vw) + 20, maxY = Math.max(b.maxY, vy + vh) + 20;
  const s = Math.min(W / (maxX - minX), H / (maxY - minY));
  const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxY - minY) * s) / 2;
  miniMap = { s, minX, minY, ox, oy };
  const tx = (x) => ox + (x - minX) * s, ty = (y) => oy + (y - minY) * s;
  for (const t of D.tables) {
    const r = rects[t.id];
    if (!r) continue;
    ctx.fillStyle = themeOf(t.color).mini;
    ctx.fillRect(tx(r.x), ty(r.y), Math.max(2, r.w * s), Math.max(2, r.h * s));
  }
  for (const x of D.shapes) {
    const r = rects[x.id];
    if (!r) continue;
    ctx.fillStyle = x.fill && x.fill !== 'none' ? paint(FILLS, x.fill, 'white') : '#8a93a3';
    if (isContainer(x) || isLifeline(x)) { ctx.strokeStyle = '#8a93a3'; ctx.lineWidth = 1; ctx.strokeRect(tx(r.x), ty(r.y), r.w * s, r.h * s); }
    else ctx.fillRect(tx(r.x), ty(r.y), Math.max(2, r.w * s), Math.max(2, r.h * s));
  }
  for (const m of D.memos) {
    const pos = previews.get(m.id) || m;
    ctx.fillStyle = memoFill(m.color);
    ctx.fillRect(tx(pos.x), ty(pos.y), m.w * s, m.h * s);
  }
  ctx.strokeStyle = '#e0242f';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(tx(vx), ty(vy), vw * s, vh * s);
}

function minimapJump(e) {
  if (!miniMap) return;
  const r = $('mini').getBoundingClientRect();
  const mx = (e.clientX - r.left) * ($('mini').width / r.width);
  const my = (e.clientY - r.top) * ($('mini').height / r.height);
  const wx = (mx - miniMap.ox) / miniMap.s + miniMap.minX;
  const wy = (my - miniMap.oy) / miniMap.s + miniMap.minY;
  centerOn(wx, wy);
}

function centerOn(wx, wy) {
  const va = visibleArea();
  viewport.x = va.left + va.width / 2 - wx * viewport.zoom;
  viewport.y = va.top + va.height / 2 - wy * viewport.zoom;
  applyTransform();
  saveView();
}

function zoomAt(factor, cx, cy) {
  const z = Math.min(3, Math.max(0.15, viewport.zoom * factor));
  const k = z / viewport.zoom;
  viewport.x = cx - (cx - viewport.x) * k;
  viewport.y = cy - (cy - viewport.y) * k;
  viewport.zoom = z;
  applyTransform();
  saveView();
}

const KEYS = [
  ['도구', [['V / S', '선택'], ['G / R', '범위 선택'], ['H', '손 (화면 이동)'], ['Space + 끌기', '잠깐 화면 이동'], ['N / T', '테이블 놓기'], ['M', '메모 놓기'], ['1 ~ 7', '관계 종류 고르기']]],
  ['보기', [['Q', '논리명 + 물리명'], ['W', '논리명만'], ['E', '물리명만'], ['+ / -', '확대 / 축소'], ['마우스 휠', '마우스 위치에서 확대·축소'], ['트랙패드 두 손가락', '화면 이동'], ['오른쪽 아래 %', '확대 비율 직접 입력']]],
  ['편집', [['Ctrl + Z', '실행 취소'], ['Ctrl + Shift + Z / Ctrl + Y', '다시 실행'], ['Ctrl + C / X / V', '복사 / 잘라내기 / 붙여넣기'], ['Ctrl + D', '복제'], ['Ctrl + A', '모두 선택'], ['Delete', '선택한 것 지우기'], ['Ctrl + G', '고른 테이블을 그룹으로 묶기'], ['화살표', '선택한 것 10px 옮기기 (Shift: 1px)'], ['Shift + 끌기', '한 방향으로만 옮기기'], ['Ctrl + 끌기', '복사해서 놓기'], ['Alt + 끌기', '격자 맞춤 켜기/끄기 반대로']]],
  ['테이블 칸', [['Enter / F2', '칸 고치기'], ['Tab / Shift + Tab', '다음 / 앞 칸'], ['화살표', '칸 옮기기'], ['Insert', '아래에 컬럼 넣기'], ['Alt + ↑ / ↓', '컬럼 순서 바꾸기'], ['Delete', '컬럼 지우기']]],
  ['기타', [['Esc', '선택 풀기 · 창 닫기'], ['?', '이 안내']]],
];
function keysDialog() {
  modal('단축키 안내', `<div class="keys-grid">${KEYS.map(([h, list]) => `<section><h4>${h}</h4><dl>${list.map(([k, v]) => `<dt>${k.split(' / ').map((x) => x.split(' + ').map((y) => `<kbd>${esc(y)}</kbd>`).join('+')).join(' / ')}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>`).join('')}</div>
  <p class="muted">Mac에서는 Ctrl 대신 ⌘(Command)를 씁니다. 글자를 입력하는 칸 안에서는 도구 단축키가 동작하지 않아요.</p>`, { wide: true });
}
function zoomCenter(f) { const va = visibleArea(); zoomAt(f, va.left + va.width / 2, va.top + va.height / 2); }
// typed zoom: "150", "150%" or "1.5x"
function zoomToPercent(text) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(%|x)?\s*$/i.exec(String(text));
  if (!m) { toast('확대 비율은 15~300 사이 숫자로 넣으세요.'); return false; }
  const pct = m[2]?.toLowerCase() === 'x' ? +m[1] * 100 : +m[1];
  zoomCenter(Math.min(300, Math.max(15, pct)) / 100 / viewport.zoom);
  return true;
}

function fit() {
  const b = contentBounds();
  const va = visibleArea();
  // an empty board on a phone opens near full size, so the first table is not a speck
  const least = Object.keys(rects).length || D.memos.length ? 0.15 : 0.8;
  const z = Math.min(1.5, Math.max(least, Math.min((va.width - 40) / (b.maxX - b.minX), (va.height - 40) / (b.maxY - b.minY))));
  viewport.zoom = z;
  viewport.x = va.left + (va.width - (b.maxX - b.minX) * z) / 2 - b.minX * z;
  viewport.y = va.top + (va.height - (b.maxY - b.minY) * z) / 2 - b.minY * z;
  applyTransform();
  saveView();
}

// ------------------------------------------------------------------ pointer interaction
const toWorld = (e) => {
  const r = $('canvas').getBoundingClientRect();
  return { x: (e.clientX - r.left - viewport.x) / viewport.zoom, y: (e.clientY - r.top - viewport.y) / viewport.zoom };
};
const snapV = (v) => (D.settings.snap ? Math.round(v / 10) * 10 : Math.round(v));

let drag = null;
let spaceDown = false;
const pointers = new Map();

function setHint(t) { const h = $('hint'); h.textContent = t || ''; h.style.display = t ? 'block' : 'none'; }

function setView(view) {
  if (readOnlyNow()) { D.view = view; renderCanvas(); return; }
  if (D.view !== view) mutate('Change view', () => { D.view = view; }, { panel: false });
}

function setTool(t) {
  tool = t;
  tempLink = null;
  if (t !== 'select') selCol = null;
  pendingParent = null;
  pendingFrom = null;
  $('palMenu')?.classList.remove('open');
  if (t === 'container') setHint('드래그해서 영역을 지정하세요. 영역을 옮기면 안의 테이블과 도형도 함께 이동합니다.');
  else if (t === 'separator') setHint('캔버스나 프레임 안에 else 구분선을 놓으세요.');
  else if (t.startsWith('frame:')) setHint(`${t.slice(6)} 프레임을 놓을 위치를 클릭하세요.`);
  else if (t.startsWith('shape:')) setHint(`${KINDS[t.slice(6)].label}: 캔버스를 클릭해 놓으세요.`);
  else if (t.startsWith('link:')) setHint(`${LINK_PRESETS[t.slice(5)].label}: 시작 도형을 클릭하세요.`);
  else if (t === 'msg:self') setHint('자기 호출: 참여자의 세로선을 원하는 높이에서 클릭하세요.');
  else if (t.startsWith('msg:')) setHint(`${MSG_KINDS[t.slice(4)]}: 보내는 참여자의 세로선을 원하는 높이에서 클릭하세요.`);
  else if (t.startsWith('rel:')) setHint(`${CARDS[t.slice(4)].label}: 부모 테이블을 클릭하세요. 자식 테이블을 클릭하면 식별/비식별을 고릅니다.`);
  else if (t.startsWith('duplicate:')) setHint('복제할 위치를 클릭하세요. Esc로 취소할 수 있어요.');
  else if (t === 'table') setHint('캔버스를 클릭해 새 테이블을 놓으세요.');
  else if (t === 'memo') setHint('캔버스를 클릭해 메모를 놓으세요.');
  else setHint('');
  renderCanvas();
}

function select(type, ids, additive = false) {
  const prevType = sel.type;
  if (additive && sel.type === type) {
    const s = new Set(sel.ids);
    for (const id of ids) { if (s.has(id)) s.delete(id); else s.add(id); }
    sel = { type: s.size ? type : null, ids: [...s] };
  } else {
    sel = { type: ids.length ? type : null, ids };
  }
  if (!(sel.type === 'table' && sel.ids.length === 1 && selCol?.t === sel.ids[0])) selCol = null;
  if (panelView !== 'comments') panelView = 'auto';
  // only update highlights so the clicked element survives (keeps double-click working)
  const ts = selectedSet('table'), ms = selectedSet('memo'), ss = selectedSet('shape');
  $('nodes').querySelectorAll('.erd-table').forEach((el) => el.classList.toggle('sel', ts.has(el.dataset.id)));
  $('nodes').querySelectorAll('.erd-memo').forEach((el) => el.classList.toggle('sel', ms.has(el.dataset.memo)));
  $('nodes').querySelectorAll('.erd-shape').forEach((el) => el.classList.toggle('sel', ss.has(el.dataset.shape)));
  team.selection?.(sel);
  renderTableTools();
  // connectors only change colour, so the element under the pointer survives for a double-click
  if (prevType === 'rel' || sel.type === 'rel') { drawRels(); applyHover(); }
  else {
    const ls = selectedSet('link'), gs = selectedSet('msg');
    $('rels').querySelectorAll('.lnk').forEach((el) => el.classList.toggle('sel', ls.has(el.dataset.link)));
    $('rels').querySelectorAll('.msg').forEach((el) => el.classList.toggle('sel', gs.has(el.dataset.msg)));
  }
  applyFocus();
  renderPanel();
  // the properties panel only takes room while something is selected (desktop); a cleared selection closes it everywhere
  if (!sel.type && panelView === 'auto') document.body.classList.remove('panel-open');
  requestAnimationFrame(() => { if (typeof renderMinimap === 'function') renderMinimap(); });
}

function addTable(x, y) {
  const name = nextName(D.tables, 'Untitled');
  const id = uid('t');
  mutate('Add table', () => {
    D.tables.push({
      id, logical: name, physical: name, comment: '', color: 'default', x: snapV(x), y: snapV(y),
      columns: [],
    });
    sel = { type: 'table', ids: [id] };
  });
  setTool('select');
  // Name the new entity directly on the canvas.
  requestAnimationFrame(() => {
    const cell = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(id)}"] [data-f^="t."]`);
    if (cell) inlineEdit(id, cell); else { openPanelMobile(); focusPanelField('[data-k="t.logical"]'); }
  });
}

function addMemo(x, y) {
  const id = uid('m');
  mutate('Add memo', () => {
    D.memos.push({ id, x: snapV(x), y: snapV(y), w: 100, h: 100, color: 'yellow', text: '' });
    sel = { type: 'memo', ids: [id] };
  });
  setTool('select');
  inlineMemo(id);
}

function addShape(kind, x, y, { link, bounds, fragment } = {}) {
  const id = uid('s');
  let s0;
  mutate('Add shape', () => {
    s0 = newShape(kind, x, y, id);
    s0.x = snapV(link ? s0.x : x); s0.y = snapV(link ? s0.y : y);
    if (!link && !bounds && !fragment && !isClassLike(s0) && !isContainer(s0) && !['actor','actorline','icon','elseLine'].includes(kind)) s0.text = '';
    if (bounds) Object.assign(s0, bounds);
    if (fragment) {
      s0.text = fragment;
      s0.ops = [];
    }
    if (kind === 'activation') {
      // drop an activation bar onto the lifeline under the pointer
      const ll = D.shapes.find((l) => isLifeline(l) && x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h);
      if (ll) { s0.x = Math.round(ll.x + ll.w / 2 - s0.w / 2); s0.y = snapV(Math.max(ll.y + LL_HEAD + 8, y - 20)); }
    }
    if (kind === 'lifeline' || kind === 'actorline') {
      // line up with the other participants
      const others = D.shapes.filter(isLifeline);
      if (others.length) { s0.y = others[0].y; s0.h = others[0].h; }
    }
    D.shapes.push(s0);
    if (link) D.links.push({ id: uid('l'), from: link.from, to: id, ...linkDefaults(link.preset), fromPort: link.fromPort || '' });
    sel = { type: 'shape', ids: [id] };
  });
  setTool('select');
  if (!link && s0.text === '' && !['initial','final','activation','brace','bracket','divider'].includes(kind)) inlineShape(id, 'text');
  return s0;
}

function linkDefaults(preset) {
  const p = LINK_PRESETS[preset] || LINK_PRESETS.arrow;
  return { route: p.route, dash: p.dash, start: p.start, end: p.end, label: '', color: 'default' };
}
function defaultLinkPreset() {
  if (tool.startsWith('link:')) return tool.slice(5);
  return palette === 'flow' ? 'flow' : palette === 'uml' ? 'association' : 'arrow';
}

function createLink(from, to, preset, ports = {}) {
  if (D.links.some((l) => l.from === from && l.to === to && !ports.force)) { /* allow parallel links */ }
  const id = uid('l');
  mutate('Add connector', () => {
    D.links.push({ id, from, to, ...linkDefaults(preset), fromPort: ports.fromPort || '', toPort: ports.toPort || '' });
    sel = { type: 'link', ids: [id] };
  });
}

function createMsg(from, to, y, kind) {
  const id = uid('g');
  const a = shapeById(from);
  mutate('Add message', () => {
    D.msgs.push({ id, from, to: kind === 'self' ? from : to, kind, y: Math.round(y - a.y), label: '', color: 'default' });
    sel = { type: 'msg', ids: [id] };
  });
}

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
  $('nodes').querySelectorAll('.cellsel').forEach((x) => x.classList.remove('cellsel'));
  if (!t && sel.type === 'table' && sel.ids.length > 1 && !readOnlyNow() && tool === 'select') {
    // several tables: one button above them to put them in a group box
    const rs = sel.ids.map((id) => rects[id]).filter((x) => x && !x.folded);
    if (rs.length) {
      const x = Math.min(...rs.map((q) => q.x)), y = Math.min(...rs.map((q) => q.y));
      box.innerHTML = `<div class="tt-bar tt-grp" style="left:${x}px;top:${y - 30}px"><button class="tt-b tt-wide" data-tt="group" title="그룹으로 묶기 (Ctrl+G)">${TT_ICON('select_all')}<span>그룹으로 묶기</span></button>`
        + ALIGNS.map(([a, ic, l]) => `<button class="tt-b" data-tt="align:${a}" title="${l} 맞추기">${TT_ICON(ic)}</button>`).join('')
        + `<button class="tt-b" data-tt="align:hdist" title="가로 간격 고르게">${TT_ICON('horizontal_distribute')}</button><button class="tt-b" data-tt="align:vdist" title="세로 간격 고르게">${TT_ICON('vertical_distribute')}</button>`
        + `<button class="tt-b" data-tt="color" title="색상">${TT_ICON('palette')}</button><button class="tt-b" data-tt="lock" title="${sel.ids.every((id) => tableById(id)?.locked) ? '위치 잠금 풀기' : '위치 잠금'}">${TT_ICON(sel.ids.every((id) => tableById(id)?.locked) ? 'lock_open' : 'lock')}</button></div>`;
      return;
    }
  }
  if (!t && !readOnlyNow() && tool === 'select') {
    const p = colorParts().length && colorSpot();
    box.innerHTML = p ? `<div class="tt-bar tt-r" style="left:${p.x}px;top:${p.y}px"><button class="tt-b" data-tt="color" title="색상">${TT_ICON('palette')}</button></div>` : '';
    return;
  }
  if (!t || !r || readOnlyNow() || tool !== 'select') { box.innerHTML = ''; return; }
  if (selCol && (selCol.t !== t.id || !t.columns.some((c) => c.id === selCol.c))) selCol = null;
  let html = `<div class="tt-bar tt-l" style="left:${r.x}px;top:${r.y - 22}px">
<button class="tt-b tt-pk" data-tt="addpk" title="기본키 컬럼 추가">${TT_ICON('add')}</button><button class="tt-b tt-col" data-tt="addcol" title="컬럼 추가">${TT_ICON('add')}</button></div>
<div class="tt-bar tt-r" style="left:${r.x + r.w}px;top:${r.y - 22}px">
<button class="tt-b" data-tt="cmt2log" title="주석을 논리명으로">${TT_ICON('subtitles')}</button><button class="tt-b" data-tt="dup" title="테이블 복제">${TT_ICON('content_copy')}</button><button class="tt-b" data-tt="color" title="색상">${TT_ICON('palette')}</button><button class="tt-b" data-tt="info" title="속성">${TT_ICON('info')}</button><button class="tt-b" data-tt="del" title="테이블 삭제">${TT_ICON('delete')}</button></div>
<div class="tlink" data-tlink="${esc(t.id)}" style="left:${r.x + r.w - 9}px;top:${r.y + Math.min(r.h / 2, 60) - 9}px" title="끌어서 다른 테이블에 놓으면 관계 만들기 (이 테이블이 부모)">${TT_ICON('link')}</div>`;
  if (selCol && r.rows[selCol.c] != null) {
    const y = r.y + r.rows[selCol.c];
    const i = t.columns.findIndex((c) => c.id === selCol.c);
    const trEl = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(t.id)}"] tr[data-col="${CSS.escape(selCol.c)}"]`);
    trEl?.classList.add('rowsel');
    if (trEl && selCol.f) trEl.querySelector(`[data-f="${selCol.f}"]`)?.classList.add('cellsel');
    html += `<div class="row-grip" data-grip="${esc(selCol.c)}" style="left:${r.x - 22}px;top:${y - 10}px" title="끌어서 순서 바꾸기 · 다른 테이블로 끌면 관계 만들기">${TT_ICON('drag_indicator')}</div>
<div class="tt-bar tt-row" style="left:${r.x + r.w + 14}px;top:${y - 10}px">
<button class="tt-b" data-rt="info" title="컬럼 속성">${TT_ICON('info')}</button><button class="tt-b" data-rt="del" title="컬럼 삭제">${TT_ICON('delete')}</button><button class="tt-b" data-rt="key" title="${t.columns[i].pk ? '기본키 해제' : '기본키 설정'}" aria-pressed="${!!t.columns[i].pk}">${TT_ICON(t.columns[i].pk ? 'arrow_downward' : 'arrow_upward')}</button>
<button class="tt-b" data-rt="insert" title="아래에 컬럼 삽입">${TT_ICON('add')}</button>${i > 0 ? `<button class="tt-b" data-rt="up" title="행 위로 이동 (Alt+↑)">${TT_ICON('keyboard_arrow_up')}</button>` : ''}${i < t.columns.length - 1 ? `<button class="tt-b" data-rt="down" title="행 아래로 이동 (Alt+↓)">${TT_ICON('keyboard_arrow_down')}</button>` : ''}</div>`;
  }
  box.innerHTML = html;
}
function rowCells(tr) { return [...tr.querySelectorAll('[data-f]')]; }
function selCellEl() {
  if (!selCol) return null;
  const tr = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(selCol.t)}"] tr[data-col="${CSS.escape(selCol.c)}"]`);
  return tr && (tr.querySelector(`[data-f="${selCol.f}"]`) || rowCells(tr)[0]);
}
// move the selected cell by rows (dr) or by cells within the row (dc)
function moveCell(dr, dc) {
  const t = soleTable();
  if (!t || !selCol) return false;
  const tEl = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(t.id)}"]`);
  const rows = [...tEl.querySelectorAll('tr[data-col]')];
  let ri = rows.findIndex((r) => r.dataset.col === selCol.c);
  if (ri < 0) return false;
  let cells = rowCells(rows[ri]);
  let ci = Math.max(0, cells.findIndex((c) => c.dataset.f === selCol.f));
  if (dr) ri = Math.max(0, Math.min(rows.length - 1, ri + dr));
  if (dc) { ci += dc; if (ci < 0) { if (ri > 0) { ri--; ci = 1e9; } else ci = 0; } else if (ci >= cells.length) { if (ri < rows.length - 1) { ri++; ci = 0; } else ci = cells.length - 1; } }
  cells = rowCells(rows[ri]);
  ci = Math.min(ci, cells.length - 1);
  selCol = { t: t.id, c: rows[ri].dataset.col, f: cells[ci]?.dataset.f };
  renderTableTools();
  return true;
}
function cellKeys(e) {
  if (!selCol || !soleTable() || readOnlyNow()) return false;
  const k = e.key;
  if (k === 'Insert' && !e.altKey) { rowTool('insert'); return true; }
  if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) { rowTool(k === 'ArrowUp' ? 'up' : 'down'); return true; }
  if (e.altKey) return false;
  if (k === 'ArrowUp') return moveCell(-1, 0);
  if (k === 'ArrowDown') return moveCell(1, 0);
  if (k === 'ArrowLeft') return moveCell(0, -1);
  if (k === 'ArrowRight' || (k === 'Tab' && !e.shiftKey)) return moveCell(0, 1);
  if (k === 'Tab') return moveCell(0, -1);
  const cell = selCellEl();
  if (!cell) return false;
  if (k === 'Enter' || k === 'F2' || (k === ' ' && cell.dataset.f === 'nn')) { inlineEdit(selCol.t, cell); return true; }
  if (k.length === 1) { if (cell.dataset.f !== 'nn') inlineEdit(selCol.t, cell, k); return true; }
  if (k === 'Delete' || k === 'Backspace') { const t = soleTable(); const c = selCol.c; selCol = null; deleteColumn(t, c); return true; }
  return false;
}
function readOnlyNow() { return editLock || !!team.readOnly || document.body.classList.contains('class-locked'); }
const lockedToast = () => toast('편집이 잠겨 있어요. 위의 자물쇠를 눌러 풀 수 있어요.');

function deleteColumn(t, cid) {
  const col = t.columns.find(c => c.id === cid);
  if (!col) return;
  if (requiredKey(t, col)) { toast('다른 테이블이 참조하는 마지막 기본키입니다.'); return; }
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
function nextName(items, prefix) {
  const used = new Set(items.map(x => x.physical));
  let name = prefix;
  for (let n = 2; used.has(name); n++) name = prefix + n;
  return name;
}
function blankField(t, pk) {
  const name = nextName(t.columns, pk ? 'Key' : 'Field');
  return { id: uid('c'), logical: name, physical: name, type: '', domainId: '', pk, nn: pk, uq: false, ai: false, def: '', comment: '' };
}
function addColumnInline(t, pk) {
  const c = blankField(t, pk);
  const id = c.id;
  mutate(pk ? 'Add key column' : 'Add column', () => {
    if (pk) { let at = -1; t.columns.forEach((x, i) => { if (x.pk) at = i; }); t.columns.splice(at + 1, 0, c); } else t.columns.push(c);
  });
  selCol = { t: t.id, c: id, f: 'logical' };
  renderTableTools();
  const cell = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(t.id)}"] tr[data-col="${CSS.escape(id)}"] [data-f]`);
  if (cell) inlineEdit(t.id, cell);
}
// ------------------------------------------------------------------ colours: one picker for tables, memos, shapes and lines
const COLOR_NAMES = { default: '기본', white: '흰색', yellow: '노랑', green: '초록', blue: '파랑', pink: '분홍', purple: '보라', orange: '주황', red: '빨강', gray: '회색', dark: '어두운색', none: '없음' };
const named = (set) => Object.entries(set).map(([k, v]) => [k, v, COLOR_NAMES[k] || k]);
const TABLE_SET = Object.entries(THEMES).map(([k, v]) => [k, v.mini, v.label]);
// kind → its named colours, the field it changes, and what an item without one has
const COLOR_KINDS = {
  table: { label: '색', set: TABLE_SET, list: () => D.tables, f: 'color', none: 'default' },
  memo: { label: '색', set: named(MEMO_COLORS), list: () => D.memos, f: 'color', none: 'yellow' },
  fill: { label: '채우기', set: named(FILLS), list: () => D.shapes, f: 'fill', none: 'white' },
  stroke: { label: '테두리', set: named(STROKES), list: () => D.shapes, f: 'stroke', none: 'default' },
  lcolor: { label: '색', set: named(LINK_COLORS), list: () => D.links, f: 'color', none: 'default' },
  gcolor: { label: '색', set: named(LINK_COLORS), list: () => D.msgs, f: 'color', none: 'default' },
};
const hasFill = (x) => !['text', 'icon', 'actor', 'actorline'].includes(x.kind);
const hasStroke = (x) => !['text', 'actor', 'actorline'].includes(x.kind);
// the kinds of colour the selected items have
function colorParts() {
  if (sel.type === 'shape') {
    const xs = sel.ids.map(shapeById).filter(Boolean);
    return [xs.some(hasFill) && 'fill', xs.some(hasStroke) && 'stroke'].filter(Boolean);
  }
  return { table: ['table'], memo: ['memo'], link: ['lcolor'], msg: ['gcolor'] }[sel.ids.length ? sel.type : ''] || [];
}
const colorItems = (kind, ids) => COLOR_KINDS[kind].list().filter((x) => ids.includes(x.id)
  && (kind === 'fill' ? hasFill(x) : kind === 'stroke' ? hasStroke(x) : true));
// the one colour they all have, or ''
function colorNow(kind, ids) {
  const { f, none } = COLOR_KINDS[kind];
  const all = new Set(colorItems(kind, ids).map((x) => x[f] || none));
  return all.size === 1 ? [...all][0] : '';
}
function setColor(kind, ids, value) {
  const { f, none } = COLOR_KINDS[kind];
  const list = colorItems(kind, ids).filter((x) => (x[f] || none) !== value);
  if (list.length && !readOnlyNow()) mutate('Change colour', () => { for (const x of list) x[f] = value; });
}
const colorCells = (kind, cells, current) => cells.map(([k, v, name]) =>
  `<button class="sw${v === 'transparent' ? ' none' : ''}" data-color="${k}" data-kind="${kind}" title="${name}" aria-label="${name}" aria-pressed="${k === current}" style="background:${v}"></button>`).join('');
const codeCells = (list) => list.map((c) => [c, c, c]);
// in the side panel: the named colours, a colour of one's own when it has one, and the way to the picker
function swatchRow(kind, value) {
  const { set, none } = COLOR_KINDS[kind];
  const now = value === '' ? '' : value || none;
  const own = now[0] === '#' && hexOf(now);
  return `<div class="swatches">${colorCells(kind, set, now)}${own ? colorCells(kind, codeCells([own]), own) : ''}<button class="sw more" data-act="colormore" data-kind="${kind}" title="더 많은 색, 색깔 코드" aria-label="더 많은 색, 색깔 코드"><span class="material-icons">add</span></button></div>`;
}
// kept in this browser: the colours used last, and palettes saved from them
const listPref = (k) => { try { const v = JSON.parse(pref(k, '[]')); return Array.isArray(v) ? v : []; } catch { return []; } };
const codes = (v) => (Array.isArray(v) ? v : []).map(hexOf).filter(Boolean);
const RECENT = 22;
const recentColors = () => codes(listPref('erd:colors')).slice(0, RECENT);
const keepColor = (hex) => setPref('erd:colors', JSON.stringify([hex, ...recentColors().filter((c) => c !== hex)].slice(0, RECENT)));
const myPalettes = () => listPref('erd:palettes').filter((p) => p && typeof p.name === 'string').map((p) => ({ name: p.name, colors: codes(p.colors) }));

const colorEls = (type, ids) => ids.map((id) => {
  const q = CSS.escape(id);
  return document.querySelector({ table: `#nodes .erd-table[data-id="${q}"]`, memo: `#nodes .erd-memo[data-memo="${q}"]`, shape: `#nodes .erd-shape[data-shape="${q}"]`, link: `#rels .lnk[data-link="${q}"] .ln`, msg: `#rels .msg[data-msg="${q}"] .ln` }[type]);
}).filter(Boolean);
// where the colour button of a selected memo, shape or line goes, on the canvas
function colorSpot() {
  if (sel.type === 'link' || sel.type === 'msg') {
    const ln = colorEls(sel.type, sel.ids)[0];
    if (!ln) return null;
    const p = ln.getPointAtLength(ln.getTotalLength() / 2);
    return { x: p.x + 34, y: p.y + 12 };
  }
  const rs = sel.type === 'shape' ? sel.ids.map((id) => rects[id]) : sel.type === 'memo' ? sel.ids.map((id) => ({ ...objById('memo', id), ...previews.get(id) })) : [];
  const on = rs.filter((r) => r && Number.isFinite(r.x));
  return on.length ? { x: Math.max(...on.map((r) => r.x + r.w)), y: Math.min(...on.map((r) => r.y)) - 24 } : null;
}

let closeColorPop = null;
function colorPop(btn, kind) {
  closeColorPop?.();
  const parts = colorParts();
  if (!parts.length || readOnlyNow()) return;
  if (!parts.includes(kind)) kind = parts[0];
  const { type } = sel, ids = [...sel.ids];
  const pop = document.createElement('div');
  pop.className = 'tt-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', '색상');
  const q = (s) => pop.querySelector(s);
  let hsl = { h: 0, s: 1, l: 0.5 }, alpha = 1, palette = ''; // palette: name of a saved one, '' = the built-in
  const code = () => withAlpha(hslHex(hsl), alpha);
  // hue and saturation stay where they are for colours that do not have them (white, black, gray)
  const take = (hex) => {
    alpha = alphaOf(hex);
    if (hex.slice(0, 7) === hslHex(hsl)) return;
    const n = hslOf(hex);
    hsl = { h: n.s ? n.h : hsl.h, s: n.l > 0 && n.l < 1 ? n.s : hsl.s, l: n.l };
  };
  // everything in the picker follows a drag; the item itself changes on letting go
  const show = (typing) => {
    const hex = code(), solid = hex.slice(0, 7), clear = Math.round((1 - alpha) * 100);
    q('.cp-now i').style.background = hex;
    if (!typing) q('.cp-hex').value = solid;
    q('.cp-alpha').value = clear;
    if (document.activeElement !== q('.cp-pct')) q('.cp-pct').value = clear;
    const dot = q('.cp-field i');
    dot.style.left = hsl.h / 3.6 + '%'; dot.style.top = hsl.l * 100 + '%'; dot.style.background = solid;
    q('.cp-sat').style.background = `linear-gradient(${hslHex({ ...hsl, s: 1 })}, ${hslHex({ ...hsl, s: 0 })})`;
    q('.cp-sat i').style.top = (1 - hsl.s) * 100 + '%';
  };
  const draw = () => {
    const { set, label, none } = COLOR_KINDS[kind];
    const now = colorNow(kind, ids);
    const shown = hexOf(set.find(([k]) => k === now)?.[1] || now);
    if (shown) take(shown); else alpha = 1;
    const at = now[0] === '#' ? now : '';
    const recent = recentColors(), mine = myPalettes();
    const saved = mine.find((p) => p.name === palette);
    if (!saved) palette = '';
    // the first cell: no fill for shapes, the usual colour for the rest
    const first = kind === 'fill' ? 'none' : none;
    const lead = set.filter(([k]) => k === first).map(([k, v]) => [k, v, kind === 'fill' ? '채우기 없음' : '기본색']);
    const top = q('.cp-list')?.scrollTop || 0;
    pop.innerHTML = `<header class="cp-title"><b>${label === '색' ? '색상' : label}</b><button data-cp="close" title="닫기" aria-label="닫기"><span class="material-icons">close</span></button></header>
<div class="cp-list">${parts.length > 1 ? `<div class="cp-tabs">${parts.map((k) => `<button data-part="${k}" aria-pressed="${k === kind}">${COLOR_KINDS[k].label}</button>`).join('')}</div>` : ''}
<h5>최근에 쓴 색</h5>
<div class="cp-top"><div class="cp-recent">${colorCells(kind, codeCells(recent), at)}${'<i class="cp-empty"></i>'.repeat(RECENT - recent.length)}</div>${window.EyeDropper ? '<button class="cp-pick" data-cp="pick" title="화면에서 색 가져오기" aria-label="화면에서 색 가져오기"><span class="material-icons">colorize</span></button>' : ''}<span class="cp-now" title="지금 색"><i></i></span></div>
<h5>${label === '색' ? '색' : label + ' 색'}<select class="cp-sets" aria-label="팔레트 고르기"><option value="">기본 팔레트</option>${mine.map((p) => `<option${p.name === palette ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>${saved ? '<button data-cp="drop" title="이 팔레트 지우기" aria-label="이 팔레트 지우기"><span class="material-icons">delete_outline</span></button>' : ''}</h5>
<div class="cp-grid">${colorCells(kind, [...lead, ...codeCells(saved ? saved.colors : GRID_COLORS)], at.slice(0, 7) || now)}</div>
<form class="cp-new"><span class="material-icons">palette</span><input maxlength="20" placeholder="새 팔레트 이름" aria-label="새 팔레트 이름" autocomplete="off"><button title="최근에 쓴 색을 팔레트로 저장" aria-label="최근에 쓴 색을 팔레트로 저장"><span class="material-icons">add</span></button></form>
<div class="cp-line"><label>투명도<input type="range" class="cp-alpha" min="0" max="100"></label><input type="number" class="cp-pct" min="0" max="100" aria-label="투명도 (%)">%</div>
<h5>사용자 정의 색상</h5>
<div class="cp-custom"><div class="cp-field" data-drag="field" tabindex="0" role="application" aria-label="색조와 밝기. 화살표 키로 옮기기"><i></i></div><div class="cp-sat" data-drag="sat" tabindex="0" role="application" aria-label="선명도. 위아래 화살표 키로 옮기기" title="선명도"><i></i></div></div></div>
<form class="cp-code"><label>HEX<input class="cp-hex" placeholder="#FF6B35" maxlength="9" spellcheck="false" autocomplete="off" aria-label="색깔 코드"></label><button type="submit">적용</button></form><p class="cp-err" role="alert"></p>`;
    q('.cp-list').scrollTop = top;
    show();
  };
  // beside what is being coloured, so the change can be seen: right, or left when there is no room
  const place = () => {
    const w = pop.offsetWidth, h = pop.offsetHeight;
    if (innerWidth <= 760) { pop.style.left = Math.max(4, (innerWidth - w) / 2) + 'px'; pop.style.top = Math.max(4, innerHeight - h - 8) + 'px'; return; }
    const els = colorEls(type, ids);
    const rs = (els.length ? els : [btn]).map((el) => el.getBoundingClientRect());
    const x1 = Math.min(...rs.map((r) => r.left)), x2 = Math.max(...rs.map((r) => r.right)), y = Math.min(...rs.map((r) => r.top));
    const min = ($('leftbar')?.getBoundingClientRect().right || 0) + 6;
    const side = [$('panel'), document.querySelector('.ed-rbar')].map((el) => el?.getBoundingClientRect()).filter((r) => r?.width && r.left < innerWidth);
    const max = Math.min(innerWidth, ...side.map((r) => r.left)) - 6;
    const left = x2 + 14 + w <= max ? x2 + 14 : x1 - 14 - w >= min ? x1 - 14 - w : max - w;
    pop.style.left = Math.max(4, left) + 'px';
    pop.style.top = Math.max(6, Math.min(y - 20, innerHeight - h - 6)) + 'px';
  };
  const outside = (e) => { if (!pop.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const close = () => {
    pop.remove();
    document.body.classList.remove('picking-color');
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key, true);
    closeColorPop = null;
  };
  closeColorPop = close;
  const say = (m) => { q('.cp-err').textContent = m; };
  const apply = (value) => {
    const on = document.activeElement, back = ['cp-field', 'cp-sat', 'cp-alpha', 'cp-pct', 'cp-hex'].find((c) => on?.classList.contains(c));
    if (value[0] === '#') keepColor(value);
    setColor(kind, ids, value); draw();
    if (back) q('.' + back).focus({ preventScroll: true });
  };
  draw();
  document.body.appendChild(pop);
  document.body.classList.add('picking-color'); // a selected line shows its own colour meanwhile
  place();
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', key, true);
  pop.addEventListener('click', (e) => {
    const part = e.target.closest('[data-part]'), b = e.target.closest('[data-color]'), act = e.target.closest('[data-cp]')?.dataset.cp;
    if (part) { kind = part.dataset.part; draw(); place(); }
    // a cell of the grid keeps the transparency that is set; a recent colour brings its own
    else if (b) { const c = b.dataset.color; apply(c[0] === '#' && !b.closest('.cp-recent') ? withAlpha(c, c.length === 9 ? alphaOf(c) : alpha) : c); }
    else if (act === 'close') close();
    else if (act === 'drop') { setPref('erd:palettes', JSON.stringify(myPalettes().filter((p) => p.name !== palette))); palette = ''; draw(); }
    else if (act === 'pick') new window.EyeDropper().open().then((r) => { const hex = hexOf(r.sRGBHex); if (hex && pop.isConnected) apply(withAlpha(hex, alpha)); }, () => { /* cancelled */ });
  });
  pop.addEventListener('input', (e) => {
    say('');
    if (e.target.matches('.cp-alpha, .cp-pct')) { alpha = 1 - Math.max(0, Math.min(100, Number(e.target.value) || 0)) / 100; show(); }
    else if (e.target.matches('.cp-hex')) { const hex = hexOf(e.target.value); if (hex) { const a = alpha; take(hex); if (hex.length < 9) alpha = a; show(true); } }
  });
  pop.addEventListener('change', (e) => {
    if (e.target.matches('.cp-alpha, .cp-pct')) apply(code());
    else if (e.target.matches('.cp-sets')) { palette = e.target.value; draw(); }
  });
  pop.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.matches('.cp-new')) {
      const name = q('.cp-new input').value.trim(), colors = recentColors();
      if (!name) { say('팔레트 이름을 먼저 써 주세요.'); return; }
      if (!colors.length) { say('최근에 쓴 색이 없어요. 색을 몇 개 고른 뒤 저장해 주세요.'); return; }
      setPref('erd:palettes', JSON.stringify([...myPalettes().filter((p) => p.name !== name), { name, colors }].slice(-20)));
      palette = name; draw();
      return;
    }
    if (!hexOf(q('.cp-hex').value)) { say('색깔 코드는 #FF6B35처럼 0~9, A~F 여섯 자리로 써 주세요.'); return; }
    apply(code());
  });
  pop.addEventListener('pointerdown', (e) => {
    const area = e.target.closest('[data-drag]');
    if (!area || e.button) return;
    e.preventDefault();
    area.focus({ preventScroll: true });
    area.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const r = area.getBoundingClientRect(), x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), y = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
      if (area.dataset.drag === 'sat') hsl.s = 1 - y;
      else { hsl.h = x * 359.9; hsl.l = y; if (!hsl.s) hsl.s = 1; } // from gray every point would stay gray
      say(''); show();
    };
    move(e);
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerup', () => apply(code()), { once: true });
    area.addEventListener('pointercancel', draw, { once: true });
  });
  pop.addEventListener('keydown', (e) => {
    const area = e.target.closest('[data-drag]'), d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!area || !d) return;
    e.preventDefault(); e.stopPropagation(); // the arrows would move the table
    const to = (v) => Math.max(0, Math.min(1, v));
    if (area.dataset.drag === 'sat') hsl.s = to(hsl.s - d[1] * 0.02);
    else { hsl.h = Math.max(0, Math.min(359.9, hsl.h + d[0] * 4)); hsl.l = to(hsl.l + d[1] * 0.02); }
    show();
  });
  pop.addEventListener('keyup', (e) => { if (e.target.closest('[data-drag]') && e.key.startsWith('Arrow')) apply(code()); });
}
function editDetails(t, column) {
  const original = { ...(column || t) };
  const fk = column && fkColumnIds(D).has(column.id);
  const field = (name, label, extra = '') => `<label>${label}<input name="${name}" value="${esc(original[name] || '')}" ${extra}></label>`;
  const body = modal(column ? '컬럼 정보' : '테이블 정보', `
    <form class="erd-details">
      ${field('logical', '논리명')}
      ${field('physical', '물리명', 'required')}
      ${column ? `<label>도메인<select name="domainId" ${fk ? 'disabled' : ''}>
        <option value="">직접 입력</option>
        ${D.domains.map(d => `<option value="${esc(d.id)}" ${d.id === column.domainId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
      </select></label>
      ${field('type', '타입', 'list="typeList"')}
      <label>NULL 허용<input type="checkbox" name="nullable" ${column.nn ? '' : 'checked'} ${column.pk ? 'disabled' : ''}></label>
      ${field('def', '기본값', 'list="defList"')}` : ''}
      <label>설명<textarea name="comment" rows="3">${esc(original.comment || '')}</textarea></label>
      ${column ? '' : `<button class="btn link-cons" type="button" data-cons-open><span class="material-icons">rule</span>CHECK · UNIQUE · 인덱스 ${(t.checks || []).length + (t.uniques || []).length + (t.indexes || []).length}개 — 편집하기</button>`}
      <div class="row-btns"><button class="btn" type="button" data-close>취소</button><button class="btn primary" type="submit">저장</button></div>
    </form>`);
  const form = body.querySelector('form');
  const f = form.elements;
  body.querySelector('[data-cons-open]')?.addEventListener('click', () => { closeModal(); openConstraints(t.id); });
  if (column) {
    f.type.disabled = fk || !!column.domainId;
    f.domainId.onchange = () => {
      const d = D.domains.find(x => x.id === f.domainId.value);
      f.type.disabled = !!d;
      if (d) { f.type.value = d.type; if (!f.def.value) f.def.value = d.def || ''; }
    };
  }
  form.onsubmit = e => {
    e.preventDefault();
    const table = tableById(t.id);
    const target = column ? table?.columns.find(c => c.id === column.id) : table;
    if (!target || readOnlyNow()) { toast('지금은 저장할 수 없습니다.'); return; }
    const data = { logical: f.logical.value.trim(), physical: f.physical.value.trim(), comment: f.comment.value };
    if (!data.physical) { f.physical.focus(); return; }
    if (column) {
      data.nn = target.pk || !f.nullable.checked;
      data.def = f.def.value;
      if (!fk && !fkColumnIds(D).has(target.id)) {
        data.domainId = f.domainId.value;
        data.type = D.domains.find(d => d.id === data.domainId)?.type || f.type.value.trim().toUpperCase();
      }
    }
    const patch = {};
    for (const [key, value] of Object.entries(data)) {
      if (value === (original[key] ?? '')) continue;
      if (target[key] !== original[key] && target[key] !== value &&
          !confirm('다른 사람이 같은 속성을 변경했습니다. 내 값으로 덮어쓸까요?')) return;
      patch[key] = value;
    }
    mutate(column ? '컬럼 정보 변경' : '테이블 정보 변경', () => Object.assign(target, patch));
    closeModal();
  };
  f.logical.focus();
  f.logical.select();
}

// a column with a comment takes that comment (its first line) as its logical name;
// columns without one keep the logical name they have
function commentsToLogical(tables) {
  if (readOnlyNow()) return;
  let n = 0;
  const changes = tables.flatMap((t) => t.columns.map((c) => [c, String(c.comment || '').split(/\r?\n/)[0].trim()]))
    .filter(([c, m]) => m && c.logical !== m);
  if (changes.length) mutate('Comments to logical names', () => { for (const [c, m] of changes) { c.logical = m; n++; } });
  toast(n ? `컬럼 ${n}개의 논리명을 주석으로 바꿨어요. Ctrl+Z로 되돌릴 수 있어요.` : '논리명으로 바꿀 주석이 없어요.', 3500);
}

function tableTool(act, btn) {
  if (act === 'group') { groupSelection(); return; }
  if (act.startsWith('align:')) { alignShapes(act.slice(6)); return; }
  if (act === 'lock') { lockTables(!sel.ids.every((id) => tableById(id)?.locked)); renderTableTools(); return; }
  if (act === 'color') { colorPop(btn); return; }
  const t = soleTable();
  if (!t) return;
  switch (act) {
    case 'addpk': addColumnInline(t, true); break;
    case 'addcol': addColumnInline(t, false); break;
    case 'cmt2log': commentsToLogical([t]); break;
    case 'dup': setTool('duplicate:' + t.id); break;
    case 'info': editDetails(t); break;
    case 'del': deleteSelection(); break;
  }
}
function rowTool(act) {
  const t = soleTable();
  if (!t || !selCol || readOnlyNow()) return;
  const i = t.columns.findIndex((c) => c.id === selCol.c);
  if (i < 0) return;
  if (act === 'key') {
    const c = t.columns[i];
    if (requiredKey(t, c)) { toast('다른 테이블이 참조하는 마지막 기본키입니다.'); return; }
    if (inheritedKey(t, c)) {
      toast('식별 관계의 외래키입니다. 먼저 비식별 관계로 변경하세요.');
      return;
    }
    mutate('기본키 변경', () => setColumnKey(t, c, !c.pk));
  }
  else if (act === 'insert') insertColumnAfter(t.id, selCol.c);
  else if (act === 'info') editDetails(t, t.columns[i]);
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
  if (!hoverKey && sel.type !== 'rel') return;
  const [tid, cid] = hoverKey.split('\n');
  const row = (t, c) => nodes.querySelector(`.erd-table[data-id="${CSS.escape(t)}"] tr[data-col="${CSS.escape(c)}"]`);
  const selected = sel.type === 'rel' && D.relations.find(r => r.id === sel.ids[0]);
  const matches = selected ? selected.cols.map(p => ({r:selected,p})) : fkLinks(tid,cid);
  for (const { r, p } of matches) {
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
// Move only the rendered rows. The model and hit testing stay in the original order
// until release, so reversing direction, cancelling and undo all use the same indices.
function previewGrip(d, src, ids, from, to, y) {
  if (!d.preview) {
    const table = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(d.t.id)}"]`);
    const rows = [...table.querySelectorAll('tr[data-col]')];
    const controls = [...$('ttools').querySelectorAll('.row-grip,.tt-row')];
    d.preview = { table, rows, moving: [rows[from], ...controls] };
    table.classList.add('sorting');
    d.preview.moving.forEach(el => el.classList.add('drag-preview'));
  }
  const { rows, moving } = d.preview;
  const centers = ids.map(id => src.rows[id]);
  const dy = Math.max(centers[0], Math.min(y, centers.at(-1))) - centers[from];
  moving.forEach(el => el.style.transform = `translateY(${dy}px)`);
  if (d.to === to) return;
  d.to = to;
  const edge = to > from ? 1 : -1;
  d.preview.table.style.setProperty('--drop-line', (centers[to] + edge * rows[to].offsetHeight / 2) + 'px');
  rows.forEach((row, i) => {
    row.classList.toggle('drop-before', i === to && to < from);
    row.classList.toggle('drop-after', i === to && to > from);
    if (i === from) return;
    const slot = i >= to && i < from ? i+1 : i <= to && i > from ? i-1 : i;
    row.style.transform = slot === i ? '' : `translateY(${centers[slot]-centers[i]}px)`;
  });
}
function clearGrip(d) {
  if (!d.preview) return;
  const { rows, moving } = d.preview;
  d.preview.table.classList.remove('sorting');
  d.preview.table.style.removeProperty('--drop-line');
  for (const el of [...rows, ...moving]) {
    el.classList.remove('drop-before', 'drop-after', 'drag-preview');
    el.style.transform = '';
  }
  d.preview = null;
}
function cancelGrip() {
  const d = drag;
  drag = null;
  gripUp({ type: 'pointercancel' }, d);
  team.settled?.();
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
  if (inside && !target) {
    // Drop onto a row to take its index, in either direction. Allow the pointer
    // to leave and return to the table without getting stuck in relation mode.
    if (d.rel) {
      relZones(false);
      $('nodes').querySelectorAll('.rel-src,.rel-tgt').forEach(el => el.classList.remove('rel-src', 'rel-tgt'));
      tempLink = null;
      drawRels();
      d.rel = false;
      d.target = null;
    }
    const ids = d.t.columns.map(c => c.id);
    const from = ids.indexOf(d.cid);
    const y = w.y - src.y;
    let to = 0;
    for (let i = 1; i < ids.length; i++) {
      if (Math.abs(src.rows[ids[i]] - y) < Math.abs(src.rows[ids[to]] - y)) to = i;
    }
    previewGrip(d, src, ids, from, to, y);
    return;
  }
  clearGrip(d);
  d.rel = true; d.to = null;
  $('nodes').querySelectorAll('.erd-table.rel-tgt').forEach((x) => x.classList.remove('rel-tgt'));
  $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(d.t.id)}"]`)?.classList.add('rel-src');
  if (target) { d.target = target; tEl.classList.add('rel-tgt'); relZones(true); }
  else if (d.target) $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(d.target)}"]`)?.classList.add('rel-tgt');
  tempLink = { x1: src.x + src.w, y1: src.y + (src.rows[d.cid] ?? 14), x2: w.x, y2: w.y };
  drawRels();
}
function gripUp(e, d) {
  clearGrip(d);
  tempLink = null;
  const under = e.type === 'pointercancel' ? null : document.elementFromPoint(e.clientX, e.clientY);
  const zone = under?.closest?.('[data-zone]');
  const tEl = under?.closest?.('.erd-table');
  relZones(false);
  $('nodes').querySelectorAll('.rel-src,.rel-tgt').forEach((x) => x.classList.remove('rel-src', 'rel-tgt'));
  if (e.type === 'pointercancel' || readOnlyNow()) { drawRels(); return; }
  if (!d.rel) { if (d.to != null) moveColumn(d.t, d.cid, d.to); else drawRels(); return; }
  const target = zone ? d.target : tEl && tEl.dataset.id !== d.t.id ? tEl.dataset.id : null;
  if (!target) { drawRels(); return; }
  if (!d.t.columns.some((c) => c.pk)) { toast('부모 테이블에 기본키(PK)가 먼저 있어야 해요.'); drawRels(); return; }
  const ident = zone?.dataset.zone === '1';
  if (ident && !canIdentify(d.t.id, target)) {
    toast('식별 관계가 순환합니다. 비식별 관계로 연결하세요.');
    drawRels();
    return;
  }
  const id = uid('r');
  mutate(ident ? 'Add identifying relation' : 'Add relation', () => {
    D.relations.push({ id, from: d.t.id, to: target, card: 'z-n', identifying: ident, cols: [] });
    sel = { type: 'rel', ids: [id] };
  });
  toast(`${d.t.logical || d.t.physical} → ${tableById(target)?.logical || ''}: ${ident ? '식별' : '비식별'} 관계를 만들었어요.`);
}

// dragging a selected table's link handle onto another table, then picking the relation kind
function tlinkMove(e, w) {
  const d = drag;
  const src = rects[d.t.id];
  const tEl = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.erd-table');
  const target = tEl ? tEl.dataset.id : null;
  if (target !== d.target) {
    $('nodes').querySelectorAll('.erd-table.rel-tgt').forEach((x) => x.classList.remove('rel-tgt'));
    if (target) tEl.classList.add('rel-tgt');
    d.target = target;
  }
  $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(d.t.id)}"]`)?.classList.add('rel-src');
  tempLink = { x1: src.x + src.w, y1: src.y + Math.min(src.h / 2, 60), x2: w.x, y2: w.y };
  drawRels();
}
function tlinkUp(e, d) {
  tempLink = null;
  $('nodes').querySelectorAll('.rel-src,.rel-tgt').forEach((x) => x.classList.remove('rel-src', 'rel-tgt'));
  drawRels();
  const target = d.target;
  if (!target) return;
  if (!d.t.columns.some((c) => c.pk)) { toast('부모 테이블에 기본키(PK)가 먼저 있어야 해요.'); return; }
  relPop({ x: e.clientX, y: e.clientY, parent: d.t.id, child: target });
}
function relPop(o) {
  document.querySelector('.rel-pop')?.remove();
  if (!o) return;
  const blocked = !canIdentify(o.parent, o.child);
  const pop = document.createElement('div');
  pop.className = 'rel-pop';
  pop.setAttribute('role', 'menu');
  const p = tableById(o.parent), c = tableById(o.child);
  pop.innerHTML = `<div class="rp-h">${esc(p.logical || p.physical)} → ${esc(c.logical || c.physical)}</div>
<button role="menuitem" data-ident="1"${blocked ? ' disabled title="순환 참조는 비식별 관계로만 만들 수 있어요"' : ''}><b>식별 관계</b><small>외래키가 자식의 기본키가 됨 · 실선</small></button>
<button role="menuitem" data-ident="0"><b>비식별 관계</b><small>외래키가 일반 컬럼으로 들어감 · 점선</small></button>`;
  document.body.appendChild(pop);
  const position = (center, size, limit) => Math.max(8, Math.min(center - size / 2, limit - size - 8)) + 'px';
  pop.style.left = position(o.x, pop.offsetWidth, innerWidth);
  pop.style.top = position(o.y, pop.offsetHeight, innerHeight);
  const close = () => { pop.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  pop.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  pop.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ident]');
    if (!b || b.disabled) return;
    close();
    if (readOnlyNow() || !tableById(o.parent)?.columns.some(c => c.pk) || !tableById(o.child)) return;
    const ident = b.dataset.ident === '1' && !blocked;
    if (!blocked) { identMode = ident; updateToolButtons(); } // the next relation offers the same choice first
    const id = uid('r');
    mutate(ident ? 'Add identifying relation' : 'Add relation', () => {
      D.relations.push({ id, from: o.parent, to: o.child, card: CARDS[o.card] ? o.card : 'z-n', identifying: ident, cols: [] });
      sel = { type: 'rel', ids: [id] };
    });
    toast(`${p.logical || p.physical} → ${c.logical || c.physical}: ${ident ? '식별' : '비식별'} 관계를 만들었어요.`);
  });
  const pref = pop.querySelector(`[data-ident="${o.prefer ? 1 : 0}"]:not([disabled])`) || pop.querySelector('button:not([disabled])');
  pref?.classList.add('pref');
  pref?.focus();
  setTimeout(() => { if (pop.isConnected) pref?.focus(); }); // the click that opened it moves focus back to the canvas
  setTimeout(() => document.addEventListener('pointerdown', close, { once: true }));
}

let lastDownTarget = null;
// A second finger turns what the first one began into a pinch: a table it nudged goes back to where
// it was, and any other change it made is kept as a normal edit.
function dropForPinch() {
  const d = drag;
  if (!d) return;
  tempLink = null;
  $('marquee').style.display = 'none';
  $('canvas').classList.remove('panning', 'drag-copy');
  if (d.kind === 'move' && d.moved) {
    for (const it of d.items) { it.o.x = it.x0; it.o.y = it.y0; }
    team.live?.(d.items.map((it) => [it.o.id, it.x0, it.y0]));
  } else if (d.before && (d.moved || d.kind === 'resize')) commit(d.before, 'Edit');
  if (d.kind !== 'pan') renderCanvas();
  team.settled?.();
}

function onPointerDown(e) {
  if (e.button === 2) return;
  if (inline) closeInline(true);
  const canvas = $('canvas');
  lastDownTarget = e.target;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    if (drag?.kind === 'grip') cancelGrip();
    dropForPinch();
    const [a, b] = [...pointers.values()];
    drag = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: viewport.zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    return;
  }
  if (e.target.closest('.minimap')) { minimapJump(e); drag = { kind: 'mini' }; canvas.setPointerCapture(e.pointerId); return; }
  const ttb = e.target.closest('[data-tt],[data-rt]');
  if (ttb && !readOnlyNow()) { e.preventDefault(); if (ttb.dataset.tt) tableTool(ttb.dataset.tt, ttb); else rowTool(ttb.dataset.rt); return; }
  const grip = e.target.closest('[data-grip]');
  if (grip && !readOnlyNow() && soleTable()) { drag = { kind: 'grip', t: soleTable(), cid: grip.dataset.grip, to: null }; canvas.setPointerCapture(e.pointerId); return; }
  const tlink = e.target.closest('[data-tlink]');
  if (tlink && !readOnlyNow() && soleTable()) { relPop(null); drag = { kind: 'tlink', t: soleTable(), target: null }; canvas.setPointerCapture(e.pointerId); return; }
  const w = toWorld(e);
  const tEl = e.target.closest('.erd-table');
  const mEl = e.target.closest('.erd-memo');
  const rEl = e.target.closest('.rel');
  const resize = e.target.closest('[data-resize]');
  canvas.focus({ preventScroll: true });

  if (e.button === 1 || spaceDown || tool === 'hand') {
    drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: viewport.x, vy: viewport.y };
    canvas.setPointerCapture(e.pointerId); canvas.classList.add('panning');
    return;
  }
  if (readOnlyNow() && tool !== 'range') {
    if (tEl) select('table', [tEl.dataset.id], e.shiftKey);
    else if (rEl) select('rel', [rEl.dataset.rel]);
    else if (mEl) select('memo', [mEl.dataset.memo]);
    else select(null, []);
    // nothing can be moved here, so dragging moves the view (with a mouse, only from an empty spot)
    if (e.pointerType !== 'touch' && (tEl || mEl || rEl)) return;
    drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: viewport.x, vy: viewport.y };
    canvas.setPointerCapture(e.pointerId); canvas.classList.add('panning');
    return;
  }
  if (tool.startsWith('duplicate:')) {
    const source = tableById(tool.slice(10));
    setTool('select');
    if (source) duplicateTable(source, w);
    return;
  }
  if (tool === 'container' || tool === 'range') {
    drag = { kind: 'marquee', container: tool === 'container', sx: w.x, sy: w.y };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (tool === 'separator') {
    const frame = D.shapes.findLast(s => s.kind === 'frame' && w.x >= s.x && w.x <= s.x+s.w && w.y >= s.y && w.y <= s.y+s.h);
    if (!frame) { addShape('elseLine', w.x, w.y); return; }
    const y = Math.max(FR_OP_MIN, Math.min(frame.h - 12, snapV(w.y - frame.y)));
    const ops = frameOps(frame);
    if (ops.some(o => Math.abs(o.y - y) < 16)) { toast('다른 구분선에서 조금 더 떨어진 곳을 선택하세요.'); return; }
    mutate('Add separator', () => {
      frame.ops = [...ops, { y, text: '[else]' }].sort((a,b) => a.y-b.y);
      sel = { type: 'shape', ids: [frame.id] };
    });
    setTool('select');
    return;
  }
  if (tool.startsWith('frame:')) { addShape('frame', w.x, w.y, { fragment: tool.slice(6) }); return; }
  if (tool.startsWith('rel:')) {
    if (!tEl) { setTool('select'); return; }
    const id = tEl.dataset.id;
    if (!pendingParent) {
      if (!tableById(id).columns.some((c) => c.pk)) { toast('부모 테이블에 기본키(PK)가 먼저 있어야 해요.'); return; }
      pendingParent = id;
      setHint('이제 자식 테이블(외래키를 받을 테이블)을 클릭하세요.');
      renderCanvas();
    } else {
      const p = pendingParent;
      if (!tableById(p)?.columns.some(c => c.pk)) { setTool('select'); return; }
      const card = tool.slice(4);
      pendingParent = null;
      setTool('select');
      // ask identifying or not right where the child was clicked; the toolbar toggle picks the highlighted one
      relPop({ x: e.clientX, y: e.clientY, parent: p, child: id, card, prefer: identMode });
    }
    return;
  }
  const sEl = e.target.closest('.erd-shape');
  const lnEl = e.target.closest('.lnk');
  const gEl = e.target.closest('.msg');
  const port = e.target.closest('.sh-port');
  const sres = e.target.closest('[data-sresize]');
  const srot = e.target.closest('[data-srot]');
  const frop = e.target.closest('[data-frop]');
  const foldBtn = e.target.closest('[data-fold]');
  if (foldBtn) { e.stopPropagation(); toggleFold(foldBtn.dataset.fold); return; }
  if (frop && tool === 'select') {
    const [fid, fi] = frop.dataset.frop.split(':');
    const o = shapeById(fid);
    if (o && Array.isArray(o.ops) && o.ops[+fi]) {
      select('shape', [o.id]);
      o.ops = frameOps(o);
      drag = { kind: 'frop', o, i: +fi, sy: w.y, y0: o.ops[+fi].y, before: snap(), moved: false };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
  }
  if (srot && tool === 'select') {
    const o = shapeById(srot.dataset.srot);
    if (o) {
      select('shape', [o.id]);
      drag = { kind: 'srot', o, cx: o.x + o.w / 2, cy: o.y + o.h / 2, before: snap(), moved: false };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
  }
  if (tool.startsWith('link:')) {
    if (!sEl) { setTool('select'); return; }
    const id = sEl.dataset.shape;
    if (!pendingFrom) { pendingFrom = { id }; setHint('이제 끝 도형을 클릭하세요. (같은 도형을 다시 누르면 자기 자신으로 연결)'); renderCanvas(); }
    else { const f = pendingFrom.id; const preset = tool.slice(5); pendingFrom = null; createLink(f, id, preset); setTool('select'); }
    return;
  }
  if (tool.startsWith('msg:')) {
    const ll = lifelineAt(w);
    if (!ll) { toast('참여자(세로선) 위를 클릭하세요.'); return; }
    const kind = tool.slice(4);
    if (kind === 'self') { createMsg(ll.id, ll.id, w.y, 'self'); setTool('select'); return; }
    if (!pendingFrom) { pendingFrom = { id: ll.id, y: w.y }; setHint('이제 받는 참여자를 클릭하세요.'); renderCanvas(); }
    else { const f = pendingFrom; pendingFrom = null; createMsg(f.id, ll.id, f.y, kind); setTool('select'); }
    return;
  }
  if (tool.startsWith('shape:')) { e.preventDefault(); addShape(tool.slice(6), w.x, w.y); return; }
  if (port && sEl) {
    const from = sEl.dataset.shape;
    const r = rects[from];
    const side = port.dataset.port;
    const p0 = side === 'n' ? [r.x + r.w / 2, r.y] : side === 's' ? [r.x + r.w / 2, r.y + r.h] : side === 'e' ? [r.x + r.w, r.y + r.h / 2] : [r.x, r.y + r.h / 2];
    drag = { kind: 'link', from, port: side, x0: p0[0], y0: p0[1], sx: w.x, sy: w.y };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (sres) {
    const o = shapeById(sres.dataset.sresize);
    if (o) {
      select('shape', [o.id]);
      drag = { kind: 'sresize', o, sx: w.x, sy: w.y, w0: o.w, h0: o.h, before: snap(), moved: false };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
  }
  if (resize) {
    const m = D.memos.find((x) => x.id === resize.dataset.resize);
    drag = { kind: 'resize', memo: m, sx: w.x, sy: w.y, w0: m.w, h0: m.h, before: snap() };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (tEl || mEl || sEl) {
    const type = tEl ? 'table' : mEl ? 'memo' : 'shape';
    const id = tEl ? tEl.dataset.id : mEl ? mEl.dataset.memo : sEl.dataset.shape;
    const wasSole = type === 'table' && sel.type === 'table' && sel.ids.length === 1 && sel.ids[0] === id;
    const rowEl = type === 'table' ? e.target.closest('tr[data-col]') : null;
    let clickCell = null;
    if (type === 'table' && !e.shiftKey) {
      if (rowEl && wasSole && selCol?.c === rowEl.dataset.col) clickCell = e.target.closest('[data-f]');
      selCol = rowEl ? { t: id, c: rowEl.dataset.col, f: e.target.closest('[data-f]')?.dataset.f || rowCells(rowEl)[0]?.dataset.f } : null;
    }
    const already = sel.type === type && sel.ids.includes(id);
    // Shift on something already selected may be the start of a straight drag: unselect it only on a plain click
    if (!already) select(type, [id], e.shiftKey);
    else if (type === 'table') renderTableTools();
    let items = sel.ids.map((i) => objById(sel.type, i)).filter(Boolean);
    if (sel.type === 'shape') {
      // a frame or group carries what lies inside it
      const inside = new Set(items.map((o) => o.id));
      for (const f of items.filter(isContainer)) {
        if (f.kind === 'group') for (const t of groupMembers(f)) {
          if (!inside.has(t.id)) { inside.add(t.id); items.push(t); }
        }
        for (const x of D.shapes) if (!inside.has(x.id) && x.x >= f.x && x.y >= f.y && x.x + x.w <= f.x + f.w && x.y + (rects[x.id]?.h || x.h) <= f.y + f.h) { inside.add(x.id); items.push(x); }
        for (const m of D.memos) if (!inside.has(m.id) && m.x >= f.x && m.y >= f.y && m.x + m.w <= f.x + f.w && m.y + m.h <= f.y + f.h) { inside.add(m.id); items.push(m); }
      }
    }
    // locked group boxes (and the tables in them) stay where they are
    const fixed = items.filter(pinned);
    if (fixed.length) {
      items = items.filter((o) => !pinned(o));
      if (!items.length) toast('위치가 잠겨 있어요. 그룹을 선택해 오른쪽에서 잠금을 풀 수 있어요.', 3000);
    }
    const elOf = (o) => (o.columns ? $('nodes').querySelector(`[data-id="${CSS.escape(o.id)}"]`)
      : o.kind ? $('nodes').querySelector(`[data-shape="${CSS.escape(o.id)}"]`) : $('nodes').querySelector(`[data-memo="${CSS.escape(o.id)}"]`));
    drag = { kind: 'move', items: items.map((o) => ({ o, x0: previews.get(o.id)?.x ?? o.x, y0: previews.get(o.id)?.y ?? o.y, el: elOf(o) })), sx: w.x, sy: w.y, before: snap(), moved: false, clickCell, tid: id, type, unpick: e.shiftKey && already ? id : null };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (gEl) {
    const m = D.msgs.find((x) => x.id === gEl.dataset.msg);
    select('msg', [m.id]);
    drag = { kind: 'msgmove', m, sy: w.y, y0: m.y, before: snap(), moved: false };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (lnEl) { select('link', [lnEl.dataset.link]); return; }
  if (rEl) { select('rel', [rEl.dataset.rel]); return; }
  if (tool === 'table') { addTable(w.x, w.y); return; }
  if (tool === 'memo') { e.preventDefault(); addMemo(w.x, w.y); return; }
  if (e.shiftKey) {
    drag = { kind: 'marquee', sx: w.x, sy: w.y };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (sel.type) select(null, []);
  drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: viewport.x, vy: viewport.y };
  canvas.setPointerCapture(e.pointerId); canvas.classList.add('panning');
}

// Moving tables, memos and shapes, with the modifier keys of office drawing tools:
// Shift keeps the move straight across or straight down, Alt flips snapping to the 10px grid,
// Ctrl (Cmd on a Mac) held when dropping leaves the originals and drops copies instead.
function moveDragged(e) {
  if (!drag.w) return;
  let dx = drag.w.x - drag.sx, dy = drag.w.y - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) < 2) return;
  drag.moved = true;
  if (e.shiftKey) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }
  const grid = !!D.settings.snap !== !!e.altKey;
  const fit = (v) => (grid ? Math.round(v / 10) * 10 : Math.round(v));
  $('canvas').classList.toggle('drag-copy', !!(e.ctrlKey || e.metaKey) && copyableDrag(drag));
  for (const it of drag.items) {
    previews.delete(it.o.id);
    // an axis the drag does not move (Shift) stays exactly where it was
    it.o.x = dx ? fit(it.x0 + dx) : it.x0; it.o.y = dy ? fit(it.y0 + dy) : it.y0;
    const cv = D.settings.canvas;
    if (cv) {
      const r = rects[it.o.id] || { w: it.o.w || 0, h: it.o.h || 0 };
      it.o.x = Math.max(0, Math.min(cv.w - (r.w || 0), it.o.x));
      it.o.y = Math.max(0, Math.min(cv.h - (r.h || 0), it.o.y));
    }
    if (it.el) { it.el.style.left = it.o.x + 'px'; it.el.style.top = it.o.y + 'px'; }
    if (rects[it.o.id]) { rects[it.o.id].x = it.o.x; rects[it.o.id].y = it.o.y; }
  }
  team.live?.(drag.items.map((it) => [it.o.id, it.o.x, it.o.y]));
  drawRels();
  renderTableTools();
  renderMinimap();
}

const copyableDrag = (d) => ['table', 'memo', 'shape'].includes(d.type) && !readOnlyNow() && !(team.shared && team.noCopyWhy);
// the originals go back where they were and copies land where the drag ended, as one undo step
function dropCopies(d) {
  const it = d.items.find((x) => sel.ids.includes(x.o.id)) || d.items[0];
  const dx = it.o.x - it.x0, dy = it.o.y - it.y0;
  for (const x of d.items) { x.o.x = x.x0; x.o.y = x.y0; }
  pasteClip(copySelectionQuiet(), { dx, dy, before: d.before, label: 'Copy by drag', note: (n) => `${n}개를 복사했어요.` });
}

function lifelineAt(w) {
  const hits = D.shapes.filter((l) => isLifeline(l) && w.x >= l.x - 6 && w.x <= l.x + l.w + 6 && w.y >= l.y && w.y <= l.y + (rects[l.id]?.h || l.h));
  hits.sort((a, b) => Math.abs(a.x + a.w / 2 - w.x) - Math.abs(b.x + b.w / 2 - w.x));
  return hits[0] || null;
}

function onPointerMove(e) {
  if (team.shared && e.pointerType !== 'touch') { const w0 = toWorld(e); team.cursor(w0.x, w0.y, drag?.kind === 'move' && drag.moved); }
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!drag) {
    const src = rects[pendingParent || pendingFrom?.id];
    if (src) {
      const w = toWorld(e);
      tempLink = { x1: src.x + (w.x > src.x + src.w / 2 ? src.w : 0), y1: pendingFrom?.y ?? src.y + src.h / 2, x2: w.x, y2: w.y };
      drawRels();
    } else if (e.pointerType !== 'touch') hoverAt(e);
    return;
  }
  if (drag.kind === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const r = $('canvas').getBoundingClientRect();
    // two fingers also carry the canvas along
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    viewport.x += mx - drag.mx; viewport.y += my - drag.my;
    drag.mx = mx; drag.my = my;
    zoomAt((drag.zoom * d) / drag.dist / viewport.zoom, mx - r.left, my - r.top);
    return;
  }
  if (drag.kind === 'mini') { minimapJump(e); return; }
  if (drag.kind === 'pan') {
    viewport.x = drag.vx + (e.clientX - drag.sx);
    viewport.y = drag.vy + (e.clientY - drag.sy);
    applyTransform();
    return;
  }
  const w = toWorld(e);
  if (drag.kind === 'move') {
    drag.w = w;
    moveDragged(e);
  } else if (drag.kind === 'frop') {
    const o = drag.o, op = o.ops[drag.i];
    if (op) {
      const y = Math.max(FR_OP_MIN, Math.min(o.h - 12, snapV(drag.y0 + w.y - drag.sy)));
      if (y !== op.y) { op.y = y; drag.moved = true; renderCanvas(); }
    }
  } else if (drag.kind === 'sresize') {
    const o = drag.o;
    const minW = o.kind === 'activation' ? 8 : 30, minH = isLifeline(o) ? 120 : o.kind === 'activation' ? 20 : 24;
    o.w = Math.max(minW, snapV(drag.w0 + w.x - drag.sx));
    o.h = Math.max(minH, snapV(drag.h0 + w.y - drag.sy));
    if (isLifeline(o)) { for (const l of D.shapes) if (isLifeline(l) && l !== o && Math.abs(l.y - o.y) < 2) l.h = o.h; }
    drag.moved = true;
    renderCanvas();
  } else if (drag.kind === 'srot') {
    const o = drag.o;
    let deg = Math.atan2(w.y - drag.cy, w.x - drag.cx) * 180 / Math.PI + 90;
    deg = e.shiftKey ? Math.round(deg) : Math.round(deg / 15) * 15;
    deg = ((deg % 360) + 360) % 360;
    if (deg !== (o.rot || 0)) {
      if (deg) o.rot = deg; else delete o.rot;
      drag.moved = true;
      const el = $('nodes').querySelector(`[data-shape="${CSS.escape(o.id)}"]`);
      if (el) el.style.transform = deg ? `rotate(${deg}deg)` : '';
      setHint(`회전 ${deg}°`);
    }
  } else if (drag.kind === 'grip') {
    gripMove(e, w);
  } else if (drag.kind === 'tlink') {
    tlinkMove(e, w);
  } else if (drag.kind === 'link') {
    tempLink = { x1: drag.x0, y1: drag.y0, x2: w.x, y2: w.y };
    drawRels();
  } else if (drag.kind === 'msgmove') {
    const dy = w.y - drag.sy;
    if (!drag.moved && Math.abs(dy) < 2) return;
    drag.moved = true;
    drag.m.y = Math.round(drag.y0 + dy);
    drawRels();
  } else if (drag.kind === 'resize') {
    drag.memo.w = Math.max(80, snapV(drag.w0 + w.x - drag.sx));
    drag.memo.h = Math.max(40, snapV(drag.h0 + w.y - drag.sy));
    const el = $('nodes').querySelector(`[data-memo="${CSS.escape(drag.memo.id)}"]`);
    el.style.width = drag.memo.w + 'px'; el.style.height = drag.memo.h + 'px';
  } else if (drag.kind === 'marquee') {
    const m = $('marquee');
    const x = Math.min(drag.sx, w.x), y = Math.min(drag.sy, w.y);
    Object.assign(m.style, { display: 'block', left: x + 'px', top: y + 'px', width: Math.abs(w.x - drag.sx) + 'px', height: Math.abs(w.y - drag.sy) + 'px' });
    drag.box = { x, y, w: Math.abs(w.x - drag.sx), h: Math.abs(w.y - drag.sy) };
  }
}

function onPointerUp(e) {
  pointers.delete(e.pointerId);
  if (!drag) return;
  const d = drag;
  drag = pointers.size ? drag : null;
  if (d.kind === 'pinch') { drag = null; return; }
  $('canvas').classList.remove('panning');
  if (d.kind === 'pan') { saveView(); return; }
  $('canvas').classList.remove('drag-copy');
  if (d.kind === 'move' && d.moved && (e.ctrlKey || e.metaKey) && copyableDrag(d)) { dropCopies(d); renderMinimap(); }
  else if (d.kind === 'move' && d.moved) { commit(d.before, 'Move'); renderMinimap(); }
  if (d.kind === 'move' && !d.moved && d.unpick) select(d.type, [d.unpick], true);
  if (d.kind === 'move' && !d.moved && d.clickCell && d.clickCell.isConnected) inlineEdit(d.tid, d.clickCell);
  if (d.kind === 'grip') gripUp(e, d);
  if (d.kind === 'tlink') tlinkUp(e, d);
  if (d.kind === 'resize') { commit(d.before, 'Resize memo'); renderCanvas(); }
  if (d.kind === 'sresize') { if (d.moved) commit(d.before, 'Resize shape'); renderCanvas(); }
  if (d.kind === 'frop') { if (d.moved) { d.o.ops.sort((a, b) => a.y - b.y); commit(d.before, 'Move separator'); } renderCanvas(); renderPanel(); }
  if (d.kind === 'srot') { setHint(''); if (d.moved) commit(d.before, 'Rotate shape'); renderCanvas(); }
  if (d.kind === 'msgmove' && d.moved) { commit(d.before, 'Move message'); drawRels(); }
  if (d.kind === 'link') {
    tempLink = null;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const target = under && under.closest && under.closest('.erd-shape');
    const w = toWorld(e);
    const src = shapeById(d.from);
    if (target && target.dataset.shape) {
      // dropping on the same shape makes a loop only if the pointer really travelled
      if (target.dataset.shape !== d.from || Math.hypot(w.x - d.sx, w.y - d.sy) > 30) createLink(d.from, target.dataset.shape, defaultLinkPreset(), { fromPort: d.port });
      else drawRels();
    } else if (src && Math.hypot(w.x - d.sx, w.y - d.sy) > 40 && !isLifeline(src) && !isClassLike(src) && !isContainer(src) && !['activation', 'text', 'actor', 'note'].includes(src.kind)) {
      // drag a connector into empty space: a new shape of the same kind appears there, already connected
      addShape(src.kind === 'decision' || src.kind === 'terminator' ? 'process' : src.kind, w.x, w.y, { link: { from: d.from, preset: defaultLinkPreset(), fromPort: d.port } });
    } else drawRels();
  }
  team.settled?.();
  if (d.kind === 'move' && d.moved) team.finishMove();
  if (d.kind === 'marquee') {
    $('marquee').style.display = 'none';
    if (d.container && e.type !== 'pointercancel') {
      const bounds = d.box?.w >= 60 && d.box.h >= 50 ? d.box : null;
      addShape('group', d.sx, d.sy, { bounds });
    } else if (!d.container && d.box) {
      const b = d.box;
      const inside = (r) => r.x >= b.x && r.y >= b.y && r.x + r.w <= b.x + b.w && r.y + r.h <= b.y + b.h;
      const ts = D.tables.filter((t) => rects[t.id] && !rects[t.id].folded && inside(rects[t.id])).map((t) => t.id);
      const ms = D.memos.filter((m) => inside(m)).map((m) => m.id);
      const ss = D.shapes.filter((x) => rects[x.id] && inside(rects[x.id])).map((x) => x.id);
      if (ts.length) select('table', ts); else if (ss.length) select('shape', ss); else if (ms.length) select('memo', ms); else select(null, []);
    }
  }
}

function onDblClick(e) {
  if (readOnlyNow()) return;
  // the table may have been redrawn between the clicks (pointer capture also retargets dblclick), so look at what is under the pointer now
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const target = (lastDownTarget && lastDownTarget.isConnected ? lastDownTarget : (under && $('canvas').contains(under) ? under : e.target));
  const tEl = target.closest('.erd-table');
  const mEl = target.closest('.erd-memo');
  const sEl = target.closest('.erd-shape');
  const lnEl = target.closest('.lnk');
  const gEl = target.closest('.msg');
  if (sEl && !tEl && !mEl) {
    const id = sEl.dataset.shape;
    select('shape', [id]);
    const f = target.closest('[data-sf]')?.dataset.sf || 'text';
    inlineShape(id, f);
    return;
  }
  if (lnEl || gEl) {
    const type = lnEl ? 'link' : 'msg';
    const id = lnEl ? lnEl.dataset.link : gEl.dataset.msg;
    select(type, [id]);
    inlineLabel(type, id);
    return;
  }
  if (tEl) {
    select('table', [tEl.dataset.id]);
    const cell = target.closest('[data-f]');
    if (cell) { inlineEdit(tEl.dataset.id, cell); return; }
    openPanelMobile();
    const row = target.closest('tr[data-col]');
    focusPanelField(row ? `[data-k="c.logical"][data-col="${CSS.escape(row.dataset.col)}"]` : '[data-k="t.logical"]');
  } else if (mEl) {
    select('memo', [mEl.dataset.memo]);
    inlineMemo(mEl.dataset.memo);
  } else if (!target.closest('.rel') && tool === 'select') {
    const w = toWorld(e);
    if (palette === 'erd') addTable(w.x, w.y);
    else addShape(PALETTES[palette].kinds[0], w.x, w.y);
  }
}

// ------------------------------------------------------------------ in-place editing (double-click)
let inline = null;
let activeCell = null;
function watchCell(el, t, column, field) {
  if (!team.shared || !t) return;
  const edit = { tid: t.id, column: column || '', field, table: String(t.logical || t.physical || '테이블').slice(0, 60) };
  activeCell = { el, edit };
  team.editing(edit);
  checkCellConflict();
}
function stopWatching(el) {
  if (activeCell?.el !== el) return;
  activeCell = null;
  el.classList.remove('cell-conflict');
  team.editing(null);
}
function checkCellConflict() {
  if (!activeCell) return;
  const { el, edit } = activeCell;
  const peer = remotePeers.find(({ edit: e }) => e && e.tid === edit.tid && e.column === edit.column && e.field === edit.field);
  if (peer && !el.classList.contains('cell-conflict')) {
    toast(`${peer.nick}님도 같은 셀을 편집 중입니다. 동시에 저장하면 한쪽 값이 사라질 수 있어요.`, 5500);
  }
  el.classList.toggle('cell-conflict', !!peer);
}
function closeInline(keep) {
  if (!inline) return;
  const x = inline; inline = null;
  stopWatching(x.el);
  x.el.remove();
  x.list?.remove();
  const changed = keep ? x.commit() : false;
  // a row made by Enter and left as it was goes away again
  if (x.fresh && !changed) retractFresh(x.fresh);
}
function retractFresh(f) {
  const top = undoStack[undoStack.length - 1];
  if (!top || top.label !== f.label || top.a !== snap()) return;
  const t = tableById(f.t);
  if (!t || !t.columns.some((c) => c.id === f.c)) return;
  undoStack.pop();
  jump(top.a, top.b);
  logChange(top.a, top.b, `취소: ${f.label}`);
  if (selCol && selCol.c === f.c) selCol = null;
  afterHistoryJump();
}
// Enter on a column cell: a new row below it (after the key columns), its first cell ready for typing
function insertColumnAfter(tid, afterId) {
  const t = tableById(tid);
  if (!t) return;
  const field = blankField(t, false);
  const id = field.id;
  mutate('Add column', () => {
    let at = t.columns.findIndex((c) => c.id === afterId);
    t.columns.forEach((c, i) => { if (c.pk) at = Math.max(at, i); });
    t.columns.splice(at + 1, 0, field);
  });
  selCol = { t: tid, c: id, f: 'logical' };
  renderTableTools();
  const cell = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(tid)}"] tr[data-col="${CSS.escape(id)}"] [data-f]:not([data-f="nn"])`);
  if (!cell) return;
  inlineEdit(tid, cell);
  if (inline) inline.fresh = { t: tid, c: id, label: 'Add column' };
}
function cellKey(cell) { return `${cell.closest('tr[data-col]')?.dataset.col || ''}|${cell.dataset.f}`; }
function editableCells(tid) {
  const tEl = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(tid)}"]`);
  return tEl ? [...tEl.querySelectorAll('[data-f]')].filter((x) => x.dataset.f !== 'nn') : [];
}
function placeOver(el, r, minW) {
  Object.assign(el.style, { left: r.left + 'px', top: r.top + 'px', width: Math.max(r.width, minW) + 'px', height: r.height + 'px' });
}
// Locate the next cell again after a commit, since normalization rebuilds the table.
function advanceCell(tid, cell, backwards, enter) {
  const key = cellKey(cell);
  const cid = cell.closest('tr[data-col]')?.dataset.col;
  const keys = editableCells(tid).map(cellKey);
  let fresh = inline.fresh;
  inline.fresh = null;
  const changed = inline.commit();
  closeInline(false);
  if (changed === null) return;
  if (changed) fresh = null;
  const cells = editableCells(tid);
  let index = cells.findIndex(x => cellKey(x) === key);
  if (index < 0) index = keys.indexOf(key);
  if (enter && index === cells.length - 1) {
    if (cid) insertColumnAfter(tid, cid);
    return;
  }
  const next = cells[(index + (backwards ? -1 : 1) + cells.length) % cells.length];
  if (next) {
    inlineEdit(tid, next);
    if (fresh && inline && next.closest('tr')?.dataset.col === fresh.c) inline.fresh = fresh;
  }
}
function inlineEdit(tid, cell, typed) {
  closeInline(true);
  const t = tableById(tid);
  if (!t) return;
  const f = cell.dataset.f;
  const colId = cell.closest('tr[data-col]')?.dataset.col;
  const c = colId ? t.columns.find((x) => x.id === colId) : null;
  if (f === 'domainId' && c) {
    const list = document.createElement('select');
    list.className = 'inline-edit';
    selCol = { t: tid, c: colId, f };
    list.setAttribute('aria-label', '도메인 선택');
    list.add(new Option('직접 입력', ''));
    D.domains.forEach(d => list.add(new Option(d.name + ' · ' + d.type, d.id)));
    list.value = c.domainId || '';
    placeOver(list, cell.getBoundingClientRect(), 155);
    document.body.appendChild(list);
    inline = { el: list, commit: () => {
      const target = tableById(tid)?.columns.find(x => x.id === colId);
      if (!target || list.value === (c.domainId || '')) return false;
      if (target.domainId !== c.domainId || fkColumnIds(D).has(colId)) { toast('컬럼이 변경되었습니다. 다시 선택하세요.'); return null; }
      mutate('도메인 변경', () => {
        target.domainId = list.value;
        const dom = D.domains.find(d => d.id === c.domainId);
        if (dom) { target.type = dom.type; if (!target.def && dom.def) target.def = dom.def; }
      });
      return true;
    } };
    list.onchange = () => closeInline(true);
    list.onblur = () => { if (inline?.el === list) closeInline(true); };
    list.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Escape') closeInline(false);
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey && e.key === 'Enter') closeInline(true);
        else advanceCell(tid, cell, e.shiftKey, e.key === 'Enter');
      }
    };
    list.focus();
    watchCell(list, t, colId, f);
    return;
  }
  if (f === 'nn') { if (c && !c.pk) mutate('Toggle NOT NULL', () => { c.nn = !c.nn; }); return; }
  if (!f.startsWith('t.') && !c) return;
  const cur = String((f.startsWith('t.') ? t[f.slice(2)] : c[f]) ?? '');
  const inp = document.createElement('input');
  inp.className = 'inline-edit';
  inp.value = cur;
  inp.spellcheck = false;
  inp.setAttribute('aria-label', { 't.logical': 'Table logical name', 't.physical': 'Table physical name', logical: 'Column logical name', physical: 'Column physical name', type: 'Data type' }[f] || f);
  placeOver(inp, cell.getBoundingClientRect(), 70);
  inp.style.fontSize = Math.max(11, 15 * viewport.zoom) + 'px';
  document.body.appendChild(inp);
  inp.focus();
  if (typed != null) { inp.value = typed; } else inp.select();
  watchCell(inp, t, colId, f);
  if (colId) selCol = { t: tid, c: colId, f };
  inline = {
    el: inp,
    commit: () => {
      let v = inp.value.trim();
      if (f === 'type') v = v.toUpperCase();
      if (v === cur || ((f === 'physical' || f === 't.physical' || f === 'type') && !v)) return false;
      const current = tableById(tid);
      const latest = f.startsWith('t.') ? current?.[f.slice(2)] : current?.columns.find(x => x.id === colId)?.[f];
      if (team.shared && String(latest ?? '') !== cur && latest !== v &&
          !window.confirm(`다른 사람이 이 셀을 “${latest ?? ''}”(으)로 변경했어요. 내 입력 “${v}”(으)로 덮어쓸까요?
취소하면 상대방의 값을 유지합니다.`)) return null;
      mutate(`Edit ${f.replace('t.', 'table ')}`, () => {
        const tt = tableById(tid);
        if (!tt) return;
        if (f.startsWith('t.')) tt[f.slice(2)] = v;
        else {
          const cc = tt.columns.find((x) => x.id === colId);
          if (!cc) return;
          const old = cc.logical;
          cc[f] = v;
          if (f === 'logical' && cc.pk) followKeyName(D, tt, cc, old);
        }
      });
      return true;
    },
  };
  if (f === 'type' || f === 'def') {
    // the same suggestions as the panel, for the database the diagram is set to
    const dl = document.createElement('datalist');
    dl.id = 'inlineList';
    dl.innerHTML = (f === 'type' ? typeList() : defList()).map((x) => `<option value="${esc(x)}">`).join('');
    document.body.appendChild(dl);
    inp.setAttribute('list', dl.id);
    inline.list = dl;
  }
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      const go = () => {
        if (inline?.el !== inp) return;
        if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || readOnlyNow()) closeInline(true);
        else advanceCell(tid, cell, false, true);
      };
      // with Korean input the Enter that ends a syllable comes before the syllable is in the box
      if (e.isComposing) { inp.addEventListener('compositionend', () => setTimeout(go), { once: true }); setTimeout(go, 400); } else go();
    }
    else if (e.key === 'Escape') { e.preventDefault(); closeInline(false); }
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && colId) {
      e.preventDefault();
      inline.fresh = null;
      closeInline(true);
      if (moveCell(e.key === 'ArrowUp' ? -1 : 1, 0)) { const n = selCellEl(); if (n && n.dataset.f !== 'nn') inlineEdit(tid, n); }
    }
    else if (e.key === 'Tab') {
      e.preventDefault();
      advanceCell(tid, cell, e.shiftKey, false);
    }
  });
  inp.addEventListener('blur', () => { if (inline && inline.el === inp) closeInline(true); });
}
function inlineMemo(id) {
  closeInline(true);
  const m = D.memos.find((x) => x.id === id);
  const el = $('nodes').querySelector(`.erd-memo[data-memo="${CSS.escape(id)}"]`);
  if (!m || !el) return;
  const cur = m.text || '';
  const ta = document.createElement('textarea');
  ta.className = 'inline-edit memo-edit';
  ta.value = cur;
  ta.setAttribute('aria-label', 'Memo text');
  placeOver(ta, el.getBoundingClientRect(), 120);
  ta.style.fontSize = Math.max(11, 14 * viewport.zoom) + 'px';
  document.body.appendChild(ta);
  ta.focus();
  inline = { el: ta, commit: () => { if (ta.value !== cur) mutate('Edit memo', () => { const mm = D.memos.find((x) => x.id === id); if (mm) mm.text = ta.value; }); } };
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeInline(false); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); closeInline(true); }
  });
  ta.addEventListener('blur', () => { if (inline && inline.el === ta) closeInline(true); });
}

function inlineShape(id, f) {
  closeInline(true);
  const sh = shapeById(id);
  const el = $('nodes').querySelector(`.erd-shape[data-shape="${CSS.escape(id)}"]`);
  if (!sh || !el) return;
  const part = (f !== 'text' && el.querySelector(`[data-sf="${f}"]`)) || el.querySelector('[data-sf="text"]') || el;
  const field = part.dataset.sf || 'text';
  const lane = field.startsWith('lane:') ? +field.slice(5) : -1;
  const op = field.startsWith('op:') ? +field.slice(3) : -1;
  const oneLine = field === 'text' || field === 'guard' || lane >= 0 || op >= 0;
  const cur = String(lane >= 0 ? laneList(sh)[lane] ?? '' : op >= 0 ? frameOps(sh)[op]?.text ?? '' : sh[field] ?? '');
  const ta = document.createElement('textarea');
  ta.className = 'inline-edit shape-edit';
  ta.value = cur;
  ta.setAttribute('aria-label', field === 'attrs' ? '속성' : field === 'methods' ? '메서드' : '글자');
  const r = (field === 'text' && !isClassLike(sh) && !isLifeline(sh) && !isContainer(sh) && !['actor', 'icon'].includes(sh.kind)) ? el.getBoundingClientRect() : part.getBoundingClientRect();
  const lines = Math.max(1, cur.split('\n').length);
  placeOver(ta, { left: r.left, top: r.top, width: r.width, height: Math.max(r.height, (lines + (field === 'text' ? 0 : 1)) * 20 * viewport.zoom + 8) }, 120);
  ta.style.fontSize = Math.max(11, 14 * viewport.zoom) + 'px';
  if (field === 'text' && !isClassLike(sh)) ta.style.textAlign = 'center';
  document.body.appendChild(ta);
  ta.focus(); ta.select();
  inline = { el: ta, commit: () => { if (ta.value !== cur) mutate('Edit text', () => {
    const x = shapeById(id); if (!x) return;
    if (lane >= 0) { x.lanes = [...laneList(x)]; x.lanes[lane] = ta.value.replace(/\n+/g, ' ').trim(); return; }
    if (op >= 0) { x.ops = frameOps(x); if (x.ops[op]) x.ops[op].text = ta.value.replace(/\n+/g, ' ').trim(); return; }
    if (field === 'guard') { x.guard = ta.value.replace(/\n+/g, ' ').trim(); return; }
    x[field] = field === 'text' && isClassLike(x) ? ta.value.replace(/\n+/g, ' ').trim() : ta.value;
  }); } };
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeInline(false); }
    // Enter finishes a one-line label; Shift+Enter (or a class's attribute list) adds a line
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (!e.shiftKey && oneLine))) { e.preventDefault(); closeInline(true); }
  });
  ta.addEventListener('blur', () => { if (inline && inline.el === ta) closeInline(true); });
}

function inlineLabel(type, id) {
  closeInline(true);
  const o = objById(type, id);
  if (!o) return;
  const sm = shapesMap();
  const pt = type === 'link' ? linkLabelPoint(o, rects, sm) : msgLabelPoint(o, rects, sm);
  if (!pt) return;
  const c = $('canvas').getBoundingClientRect();
  const sx = c.left + viewport.x + pt[0] * viewport.zoom, sy = c.top + viewport.y + pt[1] * viewport.zoom;
  const inp = document.createElement('input');
  inp.className = 'inline-edit';
  inp.value = o.label || '';
  inp.placeholder = type === 'link' ? '선 이름' : '메시지';
  inp.setAttribute('aria-label', type === 'link' ? '연결선 글자' : '메시지 글자');
  const wpx = 180;
  placeOver(inp, { left: sx - wpx / 2, top: sy - 14, width: wpx, height: 26 }, wpx);
  inp.style.fontSize = '13px';
  inp.style.textAlign = 'center';
  document.body.appendChild(inp);
  inp.focus(); inp.select();
  const cur = o.label || '';
  inline = { el: inp, commit: () => { if (inp.value !== cur) mutate('Edit label', () => { const x = objById(type, id); if (x) x.label = inp.value; }); } };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); closeInline(true); }
    else if (e.key === 'Escape') { e.preventDefault(); closeInline(false); }
  });
  inp.addEventListener('blur', () => { if (inline && inline.el === inp) closeInline(true); });
}

function onWheel(e) {
  if (inline) closeInline(true);
  e.preventDefault();
  const r = $('canvas').getBoundingClientRect();
  const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40);
  if (e.ctrlKey || e.metaKey || (mouseWheel && !e.shiftKey)) {
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    const f = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015));
    zoomAt(f, e.clientX - r.left, e.clientY - r.top);
  } else {
    viewport.x -= e.deltaX; viewport.y -= e.deltaY;
    applyTransform();
    saveView();
  }
}

// ------------------------------------------------------------------ properties panel
function openPanelMobile() { document.body.classList.add('panel-open'); }
function focusPanelField(selector) {
  requestAnimationFrame(() => { const el = $('panelBody').querySelector(selector); if (el) { el.focus(); el.select?.(); } });
}

const TYPE_LIST = ['BIGINT', 'BIGINT(20)', 'INT', 'INT(11)', 'SMALLINT', 'TINYINT', 'TINYINT(1)', 'DECIMAL(10,2)', 'DOUBLE', 'FLOAT', 'BOOLEAN', 'CHAR(1)', 'VARCHAR(20)', 'VARCHAR(50)', 'VARCHAR(100)', 'VARCHAR(255)', 'TEXT', 'DATE', 'TIME', 'DATETIME', 'TIMESTAMP', 'BLOB', 'JSON'];

// Oracle classes write NUMBER / VARCHAR2 / CLOB and SYSDATE, so the suggestions follow the diagram's database
const TYPE_LIST_ORACLE = ['NUMBER', 'NUMBER(1)', 'NUMBER(5)', 'NUMBER(10)', 'NUMBER(19)', 'NUMBER(10,2)', 'CHAR(1)', 'VARCHAR2(20)', 'VARCHAR2(50)', 'VARCHAR2(100)', 'VARCHAR2(200)', 'VARCHAR2(255)', 'VARCHAR2(1000)', 'VARCHAR2(2000)', 'VARCHAR2(4000)', 'NVARCHAR2(100)', 'CLOB', 'NCLOB', 'BLOB', 'DATE', 'TIMESTAMP', 'FLOAT', 'BINARY_DOUBLE'];
function isOracle() { return D.settings?.dialect === 'oracle'; }
function typeList() { return isOracle() ? TYPE_LIST_ORACLE : TYPE_LIST; }
function defList() { return isOracle() ? ['SYSDATE', 'SYSTIMESTAMP', '0', '1', "'Y'", "'N'", 'NULL'] : ['CURRENT_TIMESTAMP', '0', '1', "'Y'", "'N'", 'NULL']; }
function colTypeDefault() { return isOracle() ? 'VARCHAR2(255)' : 'VARCHAR(255)'; }
function keyTypeDefault() { return isOracle() ? 'NUMBER(19)' : 'BIGINT'; }
// a MySQL-style type or default written the Oracle way (templates, built-in domains)
function oracleType(t) { return mapType(t, 'oracle'); }
function oracleDef(v) { return /^(CURRENT_TIMESTAMP|NOW\(\))$/i.test(String(v || '').trim()) ? 'SYSDATE' : v; }
function toOracle(d) {
  for (const x of d.domains || []) { x.type = oracleType(x.type); x.def = oracleDef(x.def); }
  for (const t of d.tables || []) for (const c of t.columns || []) { c.type = oracleType(c.type); c.def = oracleDef(c.def); }
}

function panelTable(t) {
  const fks = fkColumnIds(D);
  const domOpts = (c) => `<option value="">(type)</option>${D.domains.map((d) => `<option value="${esc(d.id)}"${d.id === c.domainId ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}`;
  const cols = t.columns.map((c, i) => {
    const fk = fks.has(c.id);
    const dom = D.domains.find((d) => d.id === c.domainId);
    return `<div class="col-card${c.pk ? ' is-pk' : ''}" data-colcard="${esc(c.id)}">
  <div class="cc-row">
    <span class="cc-no">${i + 1}</span>
    <input data-k="c.logical" data-col="${esc(c.id)}" value="${esc(c.logical)}" placeholder="논리명" aria-label="논리명">
    <input data-k="c.physical" data-col="${esc(c.id)}" value="${esc(c.physical)}" placeholder="physical_name" aria-label="물리명" class="mono">
  </div>
  <div class="cc-row">
    <select data-k="c.domainId" data-col="${esc(c.id)}"${fk ? ' disabled' : ''} aria-label="도메인" title="도메인">${domOpts(c)}</select>
    <input data-k="c.type" data-col="${esc(c.id)}" value="${esc(dom ? dom.type : c.type)}" list="typeList" aria-label="데이터 타입" class="mono"${dom || fk ? ' disabled' : ''} title="${fk ? '부모 키에서 옴' : dom ? '도메인이 정함' : 'Data type'}">
  </div>
  <div class="cc-row flags">
    <label class="flag pk" title="기본키"><input type="checkbox" data-k="c.pk" data-col="${esc(c.id)}"${requiredKey(t, c) || inheritedKey(t, c) ? ' disabled' : ''}${c.pk ? ' checked' : ''}>PK</label>
    <span class="flag fk${fk ? ' on' : ''}" title="외래키 (관계로 정해짐)">FK</span>
    <label class="flag" title="NOT NULL"><input type="checkbox" data-k="c.nn" data-col="${esc(c.id)}"${c.nn ? ' checked' : ''}${c.pk ? ' disabled' : ''}>NN</label>
    <label class="flag" title="중복 불가 (UNIQUE)"><input type="checkbox" data-k="c.uq" data-col="${esc(c.id)}"${c.uq ? ' checked' : ''}>UQ</label>
    <label class="flag" title="자동 증가"><input type="checkbox" data-k="c.ai" data-col="${esc(c.id)}"${c.ai ? ' checked' : ''}${fk ? ' disabled' : ''}>AI</label>
    <span class="grow"></span>
    <button class="mini" data-act="colup" data-col="${esc(c.id)}" title="위로"><span class="material-icons">arrow_upward</span></button>
    <button class="mini" data-act="coldown" data-col="${esc(c.id)}" title="아래로"><span class="material-icons">arrow_downward</span></button>
    <button class="mini danger" data-act="coldel" data-col="${esc(c.id)}" title="컬럼 삭제"><span class="material-icons">delete_outline</span></button>
  </div>
  <div class="cc-row">
    <input data-k="c.def" data-col="${esc(c.id)}" value="${esc(c.def)}" placeholder="기본값" aria-label="기본값" class="mono" list="defList">
    <input data-k="c.comment" data-col="${esc(c.id)}" value="${esc(c.comment)}" placeholder="설명" aria-label="설명">
  </div>
</div>`;
  }).join('');
  const rels = D.relations.filter((r) => r.from === t.id || r.to === t.id).map((r) => {
    const other = tableById(r.from === t.id ? r.to : r.from);
    return `<li><button class="link" data-act="selrel" data-rel="${esc(r.id)}">${r.from === t.id ? '→' : '←'} ${esc(other?.physical)} <small>${esc(CARDS[r.card].label)}${r.identifying ? ', identifying' : ''}</small></button></li>`;
  }).join('');
  return `<div class="pf">
  <label>논리명<input data-k="t.logical" value="${esc(t.logical)}"></label>
  <label>물리명<input data-k="t.physical" value="${esc(t.physical)}" class="mono"></label>
  <label>설명<input data-k="t.comment" value="${esc(t.comment)}"></label>
  <div class="owner-row"><label>담당자<input data-k="t.owner" value="${esc(t.owner || '')}" list="ownerList" placeholder="이 테이블을 맡은 사람"></label><button class="btn sm" data-act="ownerme" title="나를 담당자로">나</button></div>
  <datalist id="ownerList">${ownerNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
  <label class="chk"><input type="checkbox" data-k="t.locked"${t.locked ? ' checked' : ''}> 위치 잠금 (끌거나 자동 정렬해도 안 움직임)</label>
  <div class="lbl">색</div>${swatchRow('table', t.color)}
  <div class="cols-head"><span>Columns (${t.columns.length})</span><button class="btn sm" data-act="coladd"><span class="material-icons">add</span>컬럼</button></div>
  ${cols || '<p class="muted">아직 컬럼이 없습니다.</p>'}
  <datalist id="typeList">${typeList().map((x) => `<option value="${x}">`).join('')}</datalist>
  <datalist id="defList">${defList().map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
  ${panelConstraints(t)}
  ${rels ? `<div class="lbl">관계</div><ul class="plain">${rels}</ul>` : ''}
  <div class="row-btns"><button class="btn" data-act="dupTable"><span class="material-icons">content_copy</span>복제</button><button class="btn danger" data-act="delsel"><span class="material-icons">delete</span>테이블 삭제</button></div>
</div>`;
}

// CHECK, UNIQUE over several columns and indexes of one table
const CK_KINDS = [
  ['yn', 'Y/N 값만'], ['list', '허용 값 목록'], ['range', '숫자 범위 (BETWEEN)'], ['pos', '0보다 큼'], ['nonneg', '0 이상'],
  ['ne', '두 컬럼이 서로 다름'], ['order', '두 컬럼 순서 (뒤 ≥ 앞)'], ['json', 'JSON 형식'], ['custom', '직접 입력'],
];
function checkExpr(kind, a, b) {
  const A = a?.physical || 'col', B = b?.physical || 'other_col';
  switch (kind) {
    case 'yn': return `${A} IN ('Y', 'N')`;
    case 'list': return `${A} IN ('ACTIVE', 'INACTIVE')`;
    case 'range': return `${A} BETWEEN 0 AND 1`;
    case 'pos': return `${A} > 0`;
    case 'nonneg': return `${A} >= 0`;
    case 'ne': return `${A} <> ${B}`;
    case 'order': return `${B} >= ${A}`;
    case 'json': return `${A} IS JSON`;
    default: return '';
  }
}
// FK columns of this table that no key or index starts with
function fkWithoutIndex(t) {
  const lead = [];
  const pk = t.columns.filter((c) => c.pk).map((c) => c.id);
  if (pk.length) lead.push(pk);
  for (const c of t.columns) if (c.uq) lead.push([c.id]);
  for (const u of t.uniques || []) lead.push(u.cols);
  for (const x of t.indexes || []) if (!x.expr) lead.push(x.cols.map((c) => c.id));
  return D.relations.filter((r) => r.to === t.id).map((r) => r.cols.map((p) => p.child))
    .filter((ids) => ids.length && !lead.some((l) => l.length >= ids.length && [...l.slice(0, ids.length)].sort().join() === [...ids].sort().join()));
}
function panelConstraints(t) {
  const N = constraintNames(D, D.settings?.dialect || 'mysql');
  const cname = (id) => t.columns.find((c) => c.id === id)?.physical || '?';
  const opts = (skip = []) => t.columns.filter((c) => !skip.includes(c.id)).map((c) => `<option value="${esc(c.id)}">${esc(c.physical)}</option>`).join('');
  const del = (act, id, title) => `<button class="mini danger" data-act="${act}" data-lid="${esc(id)}" title="${title}" aria-label="${title}"><span class="material-icons">delete_outline</span></button>`;
  const chips = (list, l) => list.cols.map((c, i) => {
    const id = typeof c === 'string' ? c : c.id;
    return `<span class="ccol mono">${i ? `<button class="ccol-mv" data-act="cmove" data-list="${l}" data-lid="${esc(list.id)}" data-col="${esc(id)}" title="앞으로" aria-label="앞으로">‹</button>` : ''}${esc(cname(id))}${l === 'x' ? `<button class="ccol-dir" data-act="cdesc" data-lid="${esc(list.id)}" data-col="${esc(id)}" title="정렬 방향 바꾸기">${c.desc ? 'DESC' : 'ASC'}</button>` : ''}<button class="ccol-x" data-act="cdel" data-list="${l}" data-lid="${esc(list.id)}" data-col="${esc(id)}" title="빼기" aria-label="${esc(cname(id))} 빼기">×</button></span>`;
  }).join('');
  const addSel = (l, list) => `<select class="ccol-add" data-addcol="${l}" data-lid="${esc(list.id)}" aria-label="컬럼 더하기"><option value="">+ 컬럼</option>${opts(list.cols.map((c) => (typeof c === 'string' ? c : c.id)))}</select>`;
  const checks = (t.checks || []).map((k) => `<div class="cons-row">
    <input data-k="k.expr" data-lid="${esc(k.id)}" value="${esc(k.expr)}" class="mono" placeholder="조건 (예: is_active IN ('Y', 'N'))" aria-label="CHECK 조건">
    <div class="cons-sub"><input data-k="k.name" data-lid="${esc(k.id)}" value="${esc(k.name)}" class="mono" placeholder="${esc(N.check.get(k.id))}" aria-label="CHECK 제약조건 이름" title="비우면 자동 이름">${del('ckdel', k.id, 'CHECK 삭제')}</div></div>`).join('');
  const uniques = (t.uniques || []).map((u) => `<div class="cons-row">
    <div class="ccols">${chips(u, 'u')}${addSel('u', u)}</div>
    <div class="cons-sub"><input data-k="u.name" data-lid="${esc(u.id)}" value="${esc(u.name)}" class="mono" placeholder="${esc(N.unique.get(u.id))}" aria-label="UNIQUE 제약조건 이름" title="비우면 자동 이름">${del('uqdel', u.id, 'UNIQUE 삭제')}</div></div>`).join('');
  const indexes = (t.indexes || []).map((x) => `<div class="cons-row">
    ${x.expr != null && x.expr !== '' ? `<input data-k="x.expr" data-lid="${esc(x.id)}" value="${esc(x.expr)}" class="mono" placeholder="식 (예: LOWER(email))" aria-label="인덱스 식">` : `<div class="ccols">${chips(x, 'x')}${addSel('x', x)}</div>`}
    <div class="cons-sub"><label class="flag" title="중복 불가 인덱스"><input type="checkbox" data-k="x.unique" data-lid="${esc(x.id)}"${x.unique ? ' checked' : ''}>UNIQUE</label>
    <input data-k="x.name" data-lid="${esc(x.id)}" value="${esc(x.name)}" class="mono" placeholder="${esc(N.index.get(x.id))}" aria-label="인덱스 이름" title="비우면 자동 이름">${del('ixdel', x.id, '인덱스 삭제')}</div></div>`).join('');
  const missing = fkWithoutIndex(t);
  const two = t.columns.length >= 2;
  return `<details class="cons" data-cons="${esc(t.id)}"${t.checks || t.uniques || t.indexes || consOpen ? ' open' : ''}>
  <summary>제약조건 · 인덱스 <small class="muted">CHECK ${(t.checks || []).length} · UNIQUE ${(t.uniques || []).length} · 인덱스 ${(t.indexes || []).length}</small></summary>
  <div class="lbl">CHECK</div>
  ${checks || '<p class="muted">값의 범위나 허용 값을 정하는 조건입니다.</p>'}
  <div class="cons-add">
    <select id="ckKind" aria-label="CHECK 종류">${CK_KINDS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
    <select id="ckCol" aria-label="대상 컬럼">${opts()}</select>
    <select id="ckCol2" aria-label="비교할 컬럼" hidden>${t.columns.map((c, i) => `<option value="${esc(c.id)}"${i === 1 ? ' selected' : ''}>${esc(c.physical)}</option>`).join('')}</select>
    <button class="btn sm" data-act="ckadd"${t.columns.length ? '' : ' disabled'}><span class="material-icons">add</span>CHECK</button>
  </div>
  <div class="lbl">UNIQUE (여러 컬럼)</div>
  ${uniques || '<p class="muted">컬럼 하나는 위의 UQ로, 여러 컬럼을 묶은 중복 금지는 여기서 만듭니다.</p>'}
  <div class="cons-add">
    <select id="uqCol1" aria-label="첫 컬럼">${opts()}</select><select id="uqCol2" aria-label="둘째 컬럼">${t.columns.map((c, i) => `<option value="${esc(c.id)}"${i === 1 ? ' selected' : ''}>${esc(c.physical)}</option>`).join('')}</select>
    <button class="btn sm" data-act="uqadd"${two ? '' : ' disabled'}><span class="material-icons">add</span>UNIQUE</button>
  </div>
  <div class="lbl">인덱스</div>
  ${indexes || '<p class="muted">자주 찾거나 조인하는 컬럼에 겁니다. PK와 UNIQUE에는 따로 걸 필요가 없어요.</p>'}
  <div class="cons-add">
    <select id="ixCol" aria-label="인덱스 컬럼">${opts()}<option value="__expr">식 (함수 기반)…</option></select>
    <button class="btn sm" data-act="ixadd"${t.columns.length ? '' : ' disabled'}><span class="material-icons">add</span>인덱스</button>
    ${missing.length ? `<button class="btn sm" data-act="ixfk" title="외래키 컬럼에 인덱스를 겁니다">외래키 인덱스 ${missing.length}개 추가</button>` : ''}
  </div>
</details>`;
}
let consOpen = false;
// the properties panel of one table, scrolled to its constraints
function openConstraints(tid) {
  consOpen = true;
  sel = { type: 'table', ids: [tid] };
  document.body.classList.add('panel-open');
  renderAll();
  requestAnimationFrame(() => $('panelBody').querySelector('details.cons')?.scrollIntoView({ block: 'start' }));
}

function panelRel(r) {
  const p = tableById(r.from), c = tableById(r.to);
  const pairs = r.cols.map((x) => {
    const pc = p.columns.find((k) => k.id === x.parent), cc = c.columns.find((k) => k.id === x.child);
    return `<li><span class="mono">${esc(c.physical)}.${esc(cc?.physical)}</span> → <span class="mono">${esc(p.physical)}.${esc(pc?.physical)}</span></li>`;
  }).join('');
  return `<div class="pf">
  <p class="rel-sum"><b>${esc(p.logical || p.physical)}</b> (parent) → <b>${esc(c.logical || c.physical)}</b> (child)</p>
  <div class="lbl">카디널리티</div>
  <div class="card-grid">${CARD_ORDER.map((k) => `<button class="card-opt${k === r.card ? ' on' : ''}" data-act="card" data-card="${k}" title="${CARDS[k].label}">${cardIcon(k)}<span>${CARDS[k].label}</span></button>`).join('')}</div>
  <div class="lbl">종류</div>
  <div class="seg">
    <button class="${r.identifying ? 'on' : ''}" data-act="ident" data-v="1"${r.from === r.to ? ' disabled' : ''}>식별</button>
    <button class="${!r.identifying ? 'on' : ''}" data-act="ident" data-v="0">비식별</button>
  </div>
  <p class="muted">식별: 외래키가 자식 테이블의 기본키에 포함됩니다 (실선). 비식별: 일반 컬럼으로 들어갑니다 (점선).</p>
  <div class="lbl">MongoDB로 내보낼 때</div>
  <div class="seg">
    <button class="${r.mongo !== 'embed' ? 'on' : ''}" data-act="mongo" data-v="ref">참조</button>
    <button class="${r.mongo === 'embed' ? 'on' : ''}" data-act="mongo" data-v="embed"${r.from === r.to ? ' disabled' : ''}>내장</button>
  </div>
  <p class="muted">${r.mongo === 'embed' ? `<b>${esc(c.physical)}</b>가 <b>${esc(p.physical)}</b> 문서 안에 ${['z-1', 'o-1', '1'].includes(r.card) ? '하위 문서' : '배열'}로 들어가고, 따로 컬렉션을 만들지 않습니다.` : `<b>${esc(c.physical)}</b>.${esc(r.cols.map((x) => c.columns.find((k) => k.id === x.child)?.physical).filter(Boolean).join(', ') || '외래키')} 필드가 <b>${esc(p.physical)}</b> 문서를 가리킵니다.`}</p>
  <div class="lbl">외래키 컬럼</div><ul class="plain">${pairs || '<li class="muted">부모 테이블에 기본키가 없습니다.</li>'}</ul>
  <label class="chk"><input type="checkbox" data-k="r.keepNames"${r.keepNames ? ' checked' : ''}> 외래키 논리명을 부모 PK에 맞추지 않음 (역할 이름)</label>
  <label>제약조건 이름<input data-k="r.name" value="${esc(r.name || '')}" class="mono" placeholder="${esc(constraintNames(D, D.settings?.dialect || 'mysql').fk.get(r.id) || '')}" title="비우면 자식 테이블과 외래키 컬럼 이름으로 지어집니다"></label>
  <div class="row-btns"><button class="btn danger" data-act="delsel"><span class="material-icons">delete</span>관계 삭제</button></div>
</div>`;
}

function panelMemo(m) {
  return `<div class="pf">
  <label>내용<textarea data-k="m.text" rows="7">${esc(m.text)}</textarea></label>
  <div class="lbl">색</div>${swatchRow('memo', m.color)}
  <div class="row-btns"><button class="btn danger" data-act="delsel"><span class="material-icons">delete</span>메모 삭제</button></div>
</div>`;
}

function groupPanel(g) {
  const members = groupMembers(g);
  const isFolded = folded.has(g.id);
  const links = new Map();
  const ids = new Set(members.map((t) => t.id));
  for (const r of D.relations) {
    const ina = ids.has(r.from), inb = ids.has(r.to);
    if (ina === inb) continue;
    const other = tableById(ina ? r.to : r.from);
    const og = other && groupsOf(other).filter((x) => x.id !== g.id).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    const k = og ? og.text : '그룹 밖';
    links.set(k, (links.get(k) || 0) + 1);
  }
  return `<div class="grp-box">
  <div class="lbl">테이블 ${members.length}개</div>
  <div class="grp-list">${members.map((t) => `<button class="chip" data-act="gpick" data-tid="${esc(t.id)}">${esc(t.physical || t.logical || '?')}</button>`).join('') || '<span class="muted">아직 없어요. 테이블을 상자 안으로 끌어 넣으세요.</span>'}</div>
  ${links.size ? `<div class="lbl">다른 그룹과의 관계</div><div class="grp-links">${[...links].map(([k, n]) => `<span>${esc(k)} <b>${n}</b></span>`).join('')}</div>` : ''}
  <label class="chk"><input type="checkbox" data-k="s.locked"${g.locked ? ' checked' : ''}> 위치 잠금 (그룹과 안의 테이블을 끌어도 안 움직임)</label>
  <div class="row-btns">
    <button class="btn" data-act="gfold"><span class="material-icons">${isFolded ? 'unfold_more' : 'unfold_less'}</span>${isFolded ? '펼치기' : '접기'}</button>
    <button class="btn" data-act="gonly"><span class="material-icons">filter_center_focus</span>${onlyGroup === g.id ? '모두 보기' : '이 그룹만 보기'}</button>
    <button class="btn" data-act="gfit"><span class="material-icons">fit_screen</span>크기 맞추기</button>
    <button class="btn" data-act="garrange"><span class="material-icons">grid_view</span>그룹 정리</button>
    <button class="btn" data-act="gungroup"><span class="material-icons">layers_clear</span>묶음 풀기</button>
  </div>
  <p class="muted">접기·이 그룹만 보기는 내 화면에만 적용돼요. 위치 잠금과 이름·색은 모두에게 보여요.</p>
</div>`;
}
function fitGroup(g) {
  const members = groupMembers(g).filter((t) => !gview.hide.has(t.id));
  if (!members.length) { toast('상자 안에 테이블이 없어요.'); return; }
  const ng = groupTables(members.map((t) => t.id));
  mutate('Fit group', () => { Object.assign(g, { x: ng.x, y: ng.y, w: ng.w, h: ng.h }); });
}
function panelShape(x) {
  const kinds = Object.entries(KINDS).filter(([k]) => KINDS[k].group === KINDS[x.kind]?.group && !(isClassLike({ kind: k }) !== isClassLike(x)) && (isLifeline({ kind: k }) === isLifeline(x)));
  const cls = isClassLike(x);
  return `<div class="pf">
  <label>${cls ? '이름' : x.kind === 'frame' ? '프레임 이름 (loop, alt, opt …)' : x.kind === 'swimlane' ? '제목' : x.kind === 'package' ? '패키지 이름' : '글자'}${cls || isContainer(x) || isLifeline(x) ? `<input data-k="s.text" value="${esc(x.text)}">` : `<textarea data-k="s.text" rows="3">${esc(x.text)}</textarea>`}</label>
  ${cls ? `<label>속성 (한 줄에 하나)<textarea data-k="s.attrs" rows="5" class="mono">${esc(x.attrs || '')}</textarea></label>
  <label>메서드 (한 줄에 하나)<textarea data-k="s.methods" rows="4" class="mono">${esc(x.methods || '')}</textarea></label>` : ''}
  ${x.kind === 'swimlane' ? `<label>레인 (한 줄에 하나, 위에서부터)<textarea data-k="s.lanes" rows="4">${esc(laneList(x).join('\n'))}</textarea></label>
  <div class="row-btns"><button class="btn" data-act="laneadd"><span class="material-icons">add</span>레인 추가</button></div>` : ''}
  ${x.kind === 'frame' ? `<label>첫 구획 조건<input data-k="s.guard" value="${esc(x.guard || '')}" placeholder="예: [비밀번호 맞음]"></label>
  <div class="lbl">구분선 (alt · par 구획)</div>
  ${frameOps(x).map((o, i) => `<div class="fr-op-row"><span class="muted">${i + 2}</span><input data-k="s.op" data-op="${i}" value="${esc(o.text)}" placeholder="[else]" aria-label="${i + 2}번째 구획 조건"><button class="mini" data-act="fropdel" data-i="${i}" title="구분선 지우기"><span class="material-icons">close</span></button></div>`).join('')}
  <div class="row-btns"><button class="btn" data-act="fropadd"><span class="material-icons">horizontal_rule</span>구분선 추가</button></div>
  <p class="muted">구분선은 캔버스에서 위아래로 끌어 옮기고, 조건 글자는 더블클릭해서 고칠 수 있습니다.</p>` : ''}
  ${x.kind === 'group' ? groupPanel(x) : ''}
  ${canRotate(x) ? `<div class="row2 rot-row"><label>회전 (°)<input type="number" data-k="s.rot" value="${x.rot || 0}" step="15"></label><span class="rot-btns"><button class="btn icon" data-act="srot" data-deg="-90" title="왼쪽으로 90°"><span class="material-icons">rotate_left</span></button><button class="btn icon" data-act="srot" data-deg="90" title="오른쪽으로 90°"><span class="material-icons">rotate_right</span></button><button class="btn icon" data-act="srot" data-deg="0" title="회전 없애기"><span class="material-icons">restart_alt</span></button></span></div>` : ''}
  ${x.kind === 'icon' ? `<div class="lbl">아이콘</div><div class="icon-grid">${ICONS.map((i) => `<button class="${i === x.icon ? 'on' : ''}" data-act="sicon" data-icon="${i}" title="${i}"><span class="material-icons">${i}</span></button>`).join('')}</div>` : ''}
  ${kinds.length > 1 ? `<label>모양<select data-k="s.kind">${kinds.map(([k, v]) => `<option value="${k}"${k === x.kind ? ' selected' : ''}>${v.label}</option>`).join('')}</select></label>` : ''}
  ${['text', 'icon', 'actor', 'actorline'].includes(x.kind) ? '' : `<div class="lbl">채우기</div>${swatchRow('fill', x.fill)}`}
  ${['text', 'actor', 'actorline'].includes(x.kind) ? '' : `<div class="lbl">${x.kind === 'icon' ? '아이콘 색' : '테두리'}</div>${swatchRow('stroke', x.stroke)}`}
  <div class="row2"><label>너비<input type="number" data-k="s.w" value="${x.w}" min="8" step="10"></label><label>높이<input type="number" data-k="s.h" value="${x.h}" min="8" step="10"></label></div>
  <div class="row-btns"><button class="btn" data-act="sfront"><span class="material-icons">flip_to_front</span>맨 앞으로</button><button class="btn" data-act="sback"><span class="material-icons">flip_to_back</span>맨 뒤로</button></div>
  <p class="muted">더블클릭하면 글자를 바로 고칠 수 있습니다. 도형 가장자리의 점을 끌어 다른 도형에 놓으면 연결선이 생기고, 빈 곳에 놓으면 연결된 새 도형이 생깁니다.</p>
  <div class="row-btns"><button class="btn" data-act="dupsel"><span class="material-icons">content_copy</span>복제 (Ctrl+D)</button><button class="btn danger" data-act="delsel"><span class="material-icons">delete</span>삭제</button></div>
</div>`;
}

function panelLink(l) {
  const a = shapeById(l.from), b = shapeById(l.to);
  const sel2 = (k, cur) => `<select data-k="l.${k}">${Object.entries(MARKERS).map(([m, t]) => `<option value="${m}"${m === cur ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  return `<div class="pf">
  <p class="rel-sum"><b>${esc(a?.text || '?')}</b> → <b>${esc(b?.text || '?')}</b></p>
  <label>글자<input data-k="l.label" value="${esc(l.label || '')}" placeholder="예: 예 / 아니오"></label>
  <div class="lbl">종류 (미리 정한 모양)</div>
  <div class="preset-grid">${Object.entries(LINK_PRESETS).map(([k, p]) => `<button class="card-opt" data-act="lpreset" data-preset="${k}" title="${p.label}">${linkIcon(k)}<span>${p.label}</span></button>`).join('')}</div>
  <div class="row2"><label>시작 끝${sel2('start', l.start)}</label><label>도착 끝${sel2('end', l.end)}</label></div>
  <div class="row2"><label>경로<select data-k="l.route"><option value="straight"${l.route !== 'elbow' ? ' selected' : ''}>직선</option><option value="elbow"${l.route === 'elbow' ? ' selected' : ''}>꺾은선</option></select></label>
  <label class="chk inline"><input type="checkbox" data-k="l.dash"${l.dash ? ' checked' : ''}> 점선</label></div>
  <div class="lbl">색</div>${swatchRow('lcolor', l.color)}
  <div class="row-btns"><button class="btn" data-act="lflip"><span class="material-icons">swap_horiz</span>방향 바꾸기</button><button class="btn danger" data-act="delsel"><span class="material-icons">delete</span>삭제</button></div>
</div>`;
}

function panelMsg(m) {
  const a = shapeById(m.from), b = shapeById(m.to);
  return `<div class="pf">
  <p class="rel-sum"><b>${esc(a?.text || '?')}</b> → <b>${esc(b?.text || '?')}</b></p>
  <label>메시지<input data-k="g.label" value="${esc(m.label || '')}"></label>
  <label>종류<select data-k="g.kind">${Object.entries(MSG_KINDS).map(([k, t]) => `<option value="${k}"${k === m.kind ? ' selected' : ''}${k === 'self' && m.from !== m.to ? ' disabled' : ''}>${t}</option>`).join('')}</select></label>
  <label class="chk"><input type="checkbox" data-k="d.seqNumbers"${D.seqNumbers === false ? '' : ' checked'}> 메시지 번호 붙이기</label>
  <div class="lbl">색</div>${swatchRow('gcolor', m.color)}
  <p class="muted">메시지를 위아래로 끌어 순서를 바꿀 수 있습니다. 더블클릭하면 글자를 고칩니다.</p>
  <div class="row-btns">${m.from !== m.to ? '<button class="btn" data-act="gflip"><span class="material-icons">swap_horiz</span>방향 바꾸기</button>' : ''}<button class="btn danger" data-act="delsel"><span class="material-icons">delete</span>삭제</button></div>
</div>`;
}

let entQ = '', entSort = { k: 'logical', dir: 1 };
function entityRows() {
  const q = entQ.trim().toLowerCase();
  const list = D.tables.filter((t) => !q || `${t.logical} ${t.physical}`.toLowerCase().includes(q))
    .sort((a, b) => entSort.dir * String(a[entSort.k] || '').localeCompare(String(b[entSort.k] || ''), 'ko'));
  return list.map((t) => `<tr><td><button class="link" data-act="goto" data-id="${esc(t.id)}"><span class="dot" style="background:${themeOf(t.color).head}"></span>${esc(t.logical || t.physical)}</button></td><td class="mono"><button class="link" data-act="goto" data-id="${esc(t.id)}">${esc(t.physical)}</button></td><td><button class="mini danger" data-act="entdel" data-id="${esc(t.id)}" title="삭제"><span class="material-icons">close</span></button></td></tr>`).join('')
    || `<tr><td colspan="3" class="muted">${D.tables.length ? '찾는 테이블이 없습니다.' : '아직 테이블이 없습니다.'}</td></tr>`;
}
function panelDiagram() {
  const arrow = (k) => (entSort.k === k ? (entSort.dir > 0 ? ' ▼' : ' ▲') : '');
  return `<div class="pf">
  <div class="ent-search"><input id="entQ" placeholder="엔티티 검색" value="${esc(entQ)}" autocomplete="off"><span class="material-icons">search</span></div>
  <table class="ent-tbl"><thead><tr><th><button class="link" data-act="entsort" data-k="logical">논리명${arrow('logical')}</button></th><th><button class="link" data-act="entsort" data-k="physical">물리명${arrow('physical')}</button></th><th><button class="mini danger" data-act="entdelall" title="전체 삭제"><span class="material-icons">delete_sweep</span></button></th></tr></thead>
  <tbody id="entList">${entityRows()}</tbody></table>
  <div class="row-btns"><button class="btn sm" data-act="newtable"><span class="material-icons">add</span>테이블</button></div>
  <p class="muted">테이블 ${D.tables.length} · 관계 ${D.relations.length} · 메모 ${D.memos.length} · 도메인 ${D.domains.length}</p>
</div>`;
}

// ------------------------------------------------------------------ chat about this diagram
const chatStore = createStore(team, 'chat', { localKey: () => `erd:chat:${DIAGRAM_ID}`, limit: 300, onChange: () => { if (panelView === 'chat') renderChat(); }, onError: storeErr });
function chatHtml() {
  const mine = me();
  const list = [...chatStore.list()].reverse();
  return list.map((m) => `<div class="chat-m${m.by === mine ? ' me' : ''}"><small>${esc(m.by || '')} · ${timeAgo(m.at)}</small><div>${esc(m.text)}</div></div>`).join('')
    || `<p class="muted">${chatStore.shared ? '팀원과 이 다이어그램에 대해 이야기를 나눠 보세요.' : '팀 공유 중인 다이어그램에서는 팀원과 실시간으로 대화할 수 있어요. 지금은 이 브라우저에만 남습니다.'}</p>`;
}
function panelChat() {
  return `<div class="chat-wrap"><div class="chat-list" id="chatList">${chatHtml()}</div>
  <form class="chat-form" id="chatForm"><input id="chatIn" placeholder="메시지" autocomplete="off" maxlength="1000"><button class="mini" title="보내기"><span class="material-icons">keyboard_return</span></button></form></div>`;
}
function renderChat() {
  const l = $('chatList');
  if (!l) return;
  const atEnd = l.scrollTop + l.clientHeight >= l.scrollHeight - 30;
  l.innerHTML = chatHtml();
  if (atEnd) l.scrollTop = l.scrollHeight;
}

function panelMemos() {
  return `<div class="pf"><div class="cols-head"><span>Memos (${D.memos.length})</span><button class="btn sm" data-act="newmemo"><span class="material-icons">add</span>메모</button></div>
  <ul class="plain tlist">${D.memos.map((m) => `<li><button class="link" data-act="gotomemo" data-id="${esc(m.id)}"><span class="dot" style="background:${memoFill(m.color)}"></span>${esc((m.text || '').split('\n')[0].slice(0, 40) || '(empty)')}</button></li>`).join('') || '<li class="muted">No memos yet.</li>'}</ul></div>`;
}

function panelSnapshots() {
  const snaps = snapStore.list();
  const where = snapStore.shared ? `팀 <b>${esc(team.label())}</b>에 저장되어 팀원 모두가 보고 복원할 수 있습니다.` : '이 브라우저에 저장됩니다. 팀 공유 중인 다이어그램에서는 팀원과 함께 씁니다.';
  return `<div class="pf"><p class="muted">스냅샷은 다이어그램 전체를 그 순간 그대로 보관합니다. ${where}</p>
  <div class="row-btns"><input id="snapName" placeholder="스냅샷 이름" value="스냅샷 ${snaps.length + 1}"><button class="btn" data-act="snapsave"><span class="material-icons">photo_camera</span>저장</button></div>
  <ul class="plain">${snaps.map((x) => `<li class="snap"><span><b>${esc(x.name)}</b><br><small>${esc(x.by || '')}${x.by ? ' · ' : ''}${new Date(x.at).toLocaleString()}</small></span><span><button class="btn sm" data-act="snapcompare" data-id="${esc(x.id)}" title="이 스냅샷과 지금 상태 비교, ALTER SQL, 부분 복구">비교</button> <button class="btn sm" data-act="snaprestore" data-id="${esc(x.id)}">복원</button> <button class="mini danger" data-act="snapdel" data-id="${esc(x.id)}" title="삭제"><span class="material-icons">delete_outline</span></button></span></li>`).join('') || '<li class="muted">아직 스냅샷이 없습니다.</li>'}</ul></div>`;
}

function panelHistory() {
  const log = logStore.list();
  const where = logStore.shared ? '팀원 모두의 변경이 이 다이어그램과 함께 저장됩니다.' : '이 브라우저에 저장되어 새로고침해도 남습니다.';
  return `<div class="pf"><div class="row-btns"><button class="btn" data-act="undo"${undoStack.length ? '' : ' disabled'}><span class="material-icons">undo</span>실행 취소</button><button class="btn" data-act="redo"${redoStack.length ? '' : ' disabled'}><span class="material-icons">redo</span>다시 실행</button></div>
  <p class="muted">최근 변경 ${log.length}건 (최대 200건). ${where} <b>되돌리기</b>는 그 변경만 거꾸로 적용하고, 이후 다른 사람이 바꾼 내용은 그대로 둡니다.</p>
  <ul class="plain hlog">${log.map((e) => `<li><span class="who" style="--pc:${colorOfNick(e.by)}">${esc((e.by || '?').slice(0, 1))}</span><span class="hl-body"><b>${esc(e.label)}</b><small>${esc((e.sum || []).join(', '))}${e.n > 3 ? ` 외 ${e.n - 3}개` : ''}</small><small class="muted">${esc(e.by || '')} · <time title="${new Date(e.at).toLocaleString()}">${timeAgo(e.at)}</time></small></span>${e.ch ? `<button class="mini" data-act="logrevert" data-id="${esc(e.id)}" title="이 변경 되돌리기"><span class="material-icons">undo</span></button>` : ''}</li>`).join('') || '<li class="muted">아직 변경이 없습니다.</li>'}</ul></div>`;
}

// ---- comments
let cmtShowResolved = false, cmtFilter = null, cmtReply = null;
const tkey = (t) => (t ? `${t.type}:${t.id}` : '');
function targetOfSel() { return sel.type && sel.ids.length === 1 ? { type: sel.type, id: sel.ids[0] } : null; }
function targetName(t) {
  if (!t) return '다이어그램 전체';
  const o = t.type === 'rel' ? D.relations.find((r) => r.id === t.id) : objById(t.type, t.id);
  if (!o) return '(지워진 항목)';
  if (t.type === 'table') return `테이블 ${o.logical || o.physical}`;
  if (t.type === 'memo') return `메모 ${String(o.text || '').split('\n')[0].slice(0, 20)}`;
  if (t.type === 'shape') return `도형 ${String(o.text || KINDS[o.kind]?.label || '').split('\n')[0].slice(0, 20)}`;
  if (t.type === 'link') return `연결선 ${o.label || ''}`.trim();
  if (t.type === 'msg') return `메시지 ${o.label || ''}`.trim();
  if (t.type === 'rel') { const a = tableById(o.from), b = tableById(o.to); return `관계 ${a?.physical || '?'} → ${b?.physical || '?'}`; }
  return t.type;
}
function panelComments() {
  const all = cmtStore.list();
  const roots = all.filter((c) => !c.re).sort((a, b) => b.at - a.at);
  const replies = (id) => all.filter((c) => c.re === id).sort((a, b) => a.at - b.at);
  const shown = roots.filter((c) => (cmtShowResolved || !c.resolved) && (!cmtFilter || tkey(c.target) === cmtFilter));
  const t = targetOfSel();
  const open = roots.filter((c) => !c.resolved).length;
  const one = (c, isReply) => `<div class="cm${isReply ? ' reply' : ''}"><div class="cm-h"><span class="who" style="--pc:${colorOfNick(c.by)}">${esc((c.by || '?').slice(0, 1))}</span><b>${esc(c.by || '')}</b><time title="${new Date(c.at).toLocaleString()}">${timeAgo(c.at)}</time>${c.by === me() ? `<button class="mini" data-act="cmtdel" data-id="${esc(c.id)}" title="삭제"><span class="material-icons">delete_outline</span></button>` : ''}</div><div class="cm-t">${esc(c.text).replace(/@([^\s@,.!?()[\]{}"'`&;]{1,24})/g, '<b class="mention">@$1</b>')}</div></div>`;
  return `<div class="pf">
  <div class="cm-new"><div class="lbl">${t ? `선택한 <b>${esc(targetName(t))}</b>에 댓글` : '다이어그램 전체에 댓글 <small class="muted">(요소를 선택하면 그 요소에 답니다)</small>'}</div>
  <textarea id="cmtText" rows="3" placeholder="댓글 입력 (Ctrl+Enter로 등록) · @닉네임 으로 알림"></textarea>
  <div class="row-btns"><button class="btn primary" data-act="cmtadd"><span class="material-icons">send</span>등록</button></div></div>
  <div class="cm-bar"><span>${cmtFilter ? `<b>${esc(targetName(parseT(cmtFilter)))}</b>의 댓글 <button class="link" data-act="cmtall">모두 보기</button>` : `열린 댓글 ${open}개`}</span><label class="chk"><input type="checkbox" data-act="cmtresolvedtoggle"${cmtShowResolved ? ' checked' : ''}> 해결됨도 보기</label></div>
  <ul class="plain cm-list">${shown.map((c) => `<li class="cm-th${c.resolved ? ' resolved' : ''}">
    ${c.target ? `<button class="link cm-tgt" data-act="cmtgoto" data-id="${esc(c.id)}"><span class="material-icons">place</span>${esc(targetName(c.target))}</button>` : '<span class="cm-tgt muted">다이어그램 전체</span>'}
    ${one(c, false)}${replies(c.id).map((r) => one(r, true)).join('')}
    ${cmtReply === c.id ? `<div class="cm-rep"><input id="cmtRep" placeholder="답글 (Enter로 등록)"><button class="btn sm" data-act="cmtrepsend" data-id="${esc(c.id)}">등록</button></div>` : ''}
    <div class="cm-acts"><button class="link" data-act="cmtreply" data-id="${esc(c.id)}">답글</button><button class="link" data-act="cmtresolve" data-id="${esc(c.id)}">${c.resolved ? '다시 열기' : '해결'}</button></div>
  </li>`).join('') || `<li class="muted">${cmtFilter ? '이 요소에는 댓글이 없습니다.' : '아직 댓글이 없습니다.'}</li>`}</ul>
  <p class="muted">${cmtStore.shared ? `팀 ${esc(team.label())}의 팀원 모두에게 바로 보입니다.` : '이 브라우저에만 저장됩니다. 팀에 공유한 다이어그램에서는 팀원과 함께 봅니다.'}</p></div>`;
}
const parseT = (k) => { const i = k.indexOf(':'); return { type: k.slice(0, i), id: k.slice(i + 1) }; };
function colorOfNick(n) { const C = ['#ff7a70', '#ffb35c', '#f5d10c', '#5fd08c', '#4fc3d9', '#6aa7ff', '#b39cff', '#ff8fd1']; return C[[...String(n || '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % C.length]; }
function addComment(text, target, re) {
  text = String(text || '').trim();
  if (!text) { toast('댓글 내용을 입력하세요.'); return; }
  cmtStore.add({ text: text.slice(0, 2000), by: me(), target: target || null, re: re || null, resolved: false });
  notifyFor(text, target, re);
}

// ------------------------------------------------------------------ notifications (@mentions and replies)
const notifStore = createStore({ col: (n) => team.teamCol?.(n) || null }, 'notifs', { localKey: () => 'erd:notifs:none', limit: 300, onChange: () => renderNotifs(), onError: () => {} });
let notifReady = false;
function startNotifs() {
  if (team.teamCol?.('notifs')) { notifStore.reset(); notifReady = true; } else { notifReady = false; renderNotifs(); }
}
const mineNotifs = () => (notifReady ? notifStore.list().filter((n) => String(n.to || '').toLowerCase() === me().toLowerCase()) : []);
function notifyFor(text, target, re) {
  if (!cmtStore.shared || !team.teamCol?.('notifs')) return;
  const to = new Set();
  for (const m of String(text).matchAll(/@([^\s@,.!?()[\]{}"'`]{1,24})/g)) to.add(m[1]);
  if (re) { const root = cmtStore.get(re); if (root?.by) to.add(root.by); for (const r of cmtStore.list().filter((c) => c.re === re)) if (r.by) to.add(r.by); }
  const self = me().toLowerCase();
  for (const nick of to) {
    if (nick.toLowerCase() === self) continue;
    notifStore.add({ to: nick, from: me(), kind: re ? 'reply' : 'mention', text: String(text).slice(0, 200), dia: team.shared.id, diaName: D.name || '', target: target || null, read: false });
  }
}
function renderNotifs() {
  const n = mineNotifs().filter((x) => !x.read).length;
  for (const c of document.querySelectorAll('#notifCount, .notif-n')) c.textContent = n ? String(n) : '';
  const b = document.querySelector('.bell-btn .material-icons'); if (b) b.textContent = n ? 'notifications_active' : 'notifications_none';
  if ($('notifMenu')?.classList.contains('open')) fillNotifMenu();
}
function notifMenu() {
  let m = $('notifMenu');
  if (!m) { m = document.createElement('div'); m.id = 'notifMenu'; m.className = 'notif-menu'; document.body.appendChild(m); wireNotifMenu(m); }
  if (m.classList.toggle('open')) fillNotifMenu();
}
function fillNotifMenu() {
  const m = $('notifMenu');
  const list = mineNotifs();
  const body = !team.teamCol?.('notifs')
    ? '<p class="muted">팀(수업)에 참여하면 댓글에서 @닉네임으로 언급되거나 내 댓글에 답글이 달릴 때 여기에 알림이 옵니다.</p>'
    : list.length ? `<ul class="plain">${list.slice(0, 60).map((x) => `<li class="${x.read ? '' : 'unread'}"><button class="link" data-nf="${esc(x.id)}"><span class="who" style="--pc:${colorOfNick(x.from)}">${esc((x.from || '?').slice(0, 1))}</span><span><b>${esc(x.from)}</b>님이 ${x.kind === 'reply' ? '답글을 달았습니다' : '나를 언급했습니다'} · <small>${esc(x.diaName || '')}</small><br><span class="nf-t">${esc(x.text)}</span><br><small class="muted">${timeAgo(x.at)}</small></span></button></li>`).join('')}</ul>`
      : '<p class="muted">새 알림이 없습니다. 댓글에 <b>@닉네임</b>을 쓰면 그 사람에게 알림이 갑니다.</p>';
  m.innerHTML = `<div class="nf-h"><b>알림</b>${list.some((x) => !x.read) ? '<button class="link" data-nf-all>모두 읽음</button>' : ''}</div>${body}`;
}
function wireNotifMenu(m) {
  m.addEventListener('click', (e) => {
    if (e.target.closest('[data-nf-all]')) { for (const x of mineNotifs()) if (!x.read) notifStore.update(x.id, { read: true }); return; }
    const b = e.target.closest('[data-nf]');
    if (!b) return;
    const x = notifStore.get(b.dataset.nf);
    if (!x) return;
    if (!x.read) notifStore.update(x.id, { read: true });
    m.classList.remove('open');
    const show = () => {
      panelView = 'comments'; cmtFilter = x.target ? tkey(x.target) : null;
      document.body.classList.add('panel-open'); renderPanel();
      const p = x.target && badgePoint(x.target); if (p) centerOn(p[0], p[1]);
    };
    if (team.shared?.id === x.dia) show();
    else { team.openDiagram(x.dia); setTimeout(show, 1800); }
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#notifMenu, .bell-btn')) m.classList.remove('open'); });
}
setInterval(() => { if (!notifReady && team.teamCol?.('notifs')) startNotifs(); }, 2000);

// ------------------------------------------------------------------ view-only lock and copying this diagram
function setEditLock(on) {
  if (on && inline) closeInline(true);
  editLock = on;
  document.body.classList.toggle('edit-locked', on);
  const b = $('btnEditLock');
  if (b) {
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? '편집 잠금 풀기' : '편집 잠그기 (보기 전용)';
    b.querySelector('.material-icons').textContent = on ? 'lock' : 'lock_open';
  }
  if (on) setTool('select');
  renderCanvas();
  renderPanel();
  toast(on ? '편집을 잠갔어요. 보기, 선택, 내보내기만 할 수 있어요.' : '편집 잠금을 풀었어요.');
}

// remove a diagram kept in this browser, with its snapshots, history, comments and chat.
// Deleting the open one moves on to the most recent other diagram, or a fresh one.
function deleteLocal(id) {
  for (const k of ['d', 'snap', 'log', 'cmt', 'chat']) localStorage.removeItem(`erd:${k}:${id}`);
  let list = [];
  try { list = JSON.parse(localStorage.getItem('erd:list') || '[]'); } catch { list = []; }
  list = list.filter((x) => x && x.id !== id);
  localStorage.setItem('erd:list', JSON.stringify(list));
  if (id !== DIAGRAM_ID) return false;
  deletedSelf = true;
  clearTimeout(saveTimer);
  const next = list.find((x) => localStorage.getItem(`erd:d:${x.id}`));
  location.replace(`${window.ACADEMY ? location.pathname : '/d/'}?id=${encodeURIComponent(next ? next.id : newDiagramId())}`);
  return true;
}

function copyDiagram() {
  if (noCopy()) return;
  saveNow();
  const id = newDiagramId();
  const copy = JSON.parse(snap());
  copy.id = id;
  copy.name = `${D.name || '다이어그램'} (사본)`;
  localStorage.setItem(`erd:d:${id}`, JSON.stringify({ ...copy, viewport }));
  const list = JSON.parse(localStorage.getItem('erd:list') || '[]').filter((x) => x.id !== id);
  list.unshift({ id, name: copy.name, tables: copy.tables.length, updated: Date.now() });
  localStorage.setItem('erd:list', JSON.stringify(list.slice(0, 100)));
  location.assign(`${location.pathname}?id=${id}`);
}

// ------------------------------------------------------------------ copy a team diagram into this browser
function copyFromTeam(items) {
  // Keep the previous private project, including its independent history and comments.
  saveNow();
  const id = newDiagramId();
  const copy = ensureShape({ ...blankDiagram(id), domains: [] });
  for (const [k, v] of items) setItem(copy, k, JSON.parse(v));
  copy.name = `${copy.name || '다이어그램'} (사본)`;
  delete copy.kind;
  localStorage.setItem(`erd:d:${id}`, JSON.stringify(copy));
  const list = JSON.parse(localStorage.getItem('erd:list') || '[]');
  list.unshift({ id, name: copy.name, tables: copy.tables.length, updated: Date.now() });
  localStorage.setItem('erd:list', JSON.stringify(list.slice(0, 100)));
  location.assign(`${location.pathname}?id=${id}`);
}

// ------------------------------------------------------------------ AI
const AI_KEY = 'erd:ai';
const aiPrefs = () => { try { return JSON.parse(localStorage.getItem(AI_KEY) || '{}'); } catch { return {}; } };
const aiSession = {};
// On the academy site the AI button connects Claude / ChatGPT / Gemini / Antigravity to this
// account over MCP: the AI then reads and edits the ERDs itself, so no API key is needed here.
function aiDialog() {
  if (window.ACADEMY?.aiConnect) { aiConnectDialog(); return; }
  aiKeyDialog();
}
function aiConnectDialog() {
  const name = D.name || '제목 없음';
  const groups = aiExamples(name);
  const examples = groups.flatMap(([, list]) => list);
  let k = 0;
  const body = modal('AI 연결 (MCP)', `
  <div class="ai-mcp">
    <p class="muted">연결 주소를 내 AI(Claude · ChatGPT · Gemini · Antigravity)에 한 번 등록하면, AI가 내 ERD와 우리 조 ERD를 직접 읽고 고칩니다.
      API 키는 필요 없고, AI가 바꾼 내용은 이 화면에 바로 나타납니다.${team.shared ? '' : ' 지금 다이어그램은 이 브라우저에만 있어서 AI가 찾을 수 없어요. 홈의 "내 ERD"에서 열거나 조에 공유한 다이어그램만 AI가 다룰 수 있어요.'}</p>
    <div class="ai-ex"><b>이렇게 말해 보세요</b>
      ${groups.map(([g, list]) => `<div class="ai-ex-g">${esc(g)}</div>${list.map((x) => `<div class="ai-ex-row"><span>${esc(x)}</span><button class="btn sm" data-aiex="${k++}" title="복사"><span class="material-icons">content_copy</span></button></div>`).join('')}`).join('')}
      <small class="muted">AI가 바꾸기 직전 상태는 스냅샷으로 저장돼서 "방금 AI가 바꾼 거 되돌려 줘"로 되돌릴 수 있어요.</small>
    </div>
    <div class="home-ai" id="aiMcp"><p class="muted">불러오는 중…</p></div>
  </div>`, { wide: true });
  window.ACADEMY.aiConnect(body.querySelector('#aiMcp'));
  body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-aiex]');
    if (!b) return;
    try { await navigator.clipboard.writeText(examples[+b.dataset.aiex]); toast('복사했어요. AI 채팅에 붙여 넣으세요.'); } catch { toast('복사하지 못했어요. 직접 선택해서 복사하세요.'); }
  });
}
function aiKeyDialog() {
  const pr = aiPrefs();
  const prov = pr.provider || 'gemini';
  const body = modal('AI로 그리기·고치기', `
  <div class="ai">
    <label class="field">무엇을 할까요?<textarea id="aiReq" rows="4" placeholder="예) 회원, 주문, 상품, 주문상품 테이블로 쇼핑몰 ERD를 만들어줘&#10;예) 주문 테이블에 배송 상태 컬럼을 추가하고 배송 테이블을 연결해줘&#10;예) 로그인 과정을 플로차트로 그려줘"></textarea></label>
    <div class="tabs"><button data-aitab="api" class="${pr.mode === 'manual' ? '' : 'on'}">내 API 키로 바로 실행</button><button data-aitab="manual" class="${pr.mode === 'manual' ? 'on' : ''}">요청문 복사 → 내 AI 채팅에 붙여넣기</button></div>
    <div data-aipane="api"${pr.mode === 'manual' ? ' hidden' : ''}>
      <div class="row2"><label>AI 서비스<select id="aiProv">${Object.entries(AI.PROVIDERS).map(([k, v]) => `<option value="${k}"${k === prov ? ' selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <label>모델<span class="ai-model"><select id="aiModel"><option value="${esc(pr[prov]?.model || '')}">${esc(pr[prov]?.model || '키를 넣고 불러오기')}</option></select><button class="btn sm" id="aiLoad" title="이 키로 쓸 수 있는 모델 불러오기"><span class="material-icons">refresh</span></button></span></label></div>
      <label class="field">API 키<input id="aiKey" type="password" autocomplete="off" spellcheck="false" placeholder="API 키 붙여넣기"></label>
      <p class="muted" id="aiHelp"></p>
      <label class="chk"><input type="checkbox" id="aiRemember"${pr.remember ? ' checked' : ''}> 이 브라우저에 키 기억하기 <small class="muted">(학원 공용 PC에서는 끄세요. 끄면 탭을 닫을 때 지워집니다)</small></label>
      <p class="muted">키는 이 브라우저에서 AI 회사로 직접 보내지고, 수업 서버나 다른 사람에게는 가지 않습니다. 요금은 키 주인에게 청구됩니다.</p>
      <div class="row-btns"><button class="btn primary" id="aiRun"><span class="material-icons">auto_awesome</span>실행</button></div>
    </div>
    <div data-aipane="manual"${pr.mode === 'manual' ? '' : ' hidden'}>
      <p class="muted">ChatGPT, Gemini, Claude 등 구독 중인 AI 채팅창에 아래 요청문을 붙여 넣고, AI가 준 JSON 답을 아래 칸에 붙여 넣으세요. 요금이 따로 들지 않습니다.</p>
      <div class="row-btns"><button class="btn primary" id="aiCopy"><span class="material-icons">content_copy</span>요청문 복사</button></div>
      <label class="field">AI의 답 붙여넣기<textarea id="aiPaste" rows="5" class="code" placeholder='{"summary": "...", "upsert": {...}}'></textarea></label>
      <div class="row-btns"><button class="btn primary" id="aiApply"><span class="material-icons">check</span>다이어그램에 적용</button></div>
    </div>
    <div id="aiOut" class="ai-out" hidden></div>
  </div>`, { wide: true });
  const $b = (q) => body.querySelector(q);
  const prefs = aiPrefs();
  const keyOf = (p) => aiSession[p] || prefs[p]?.key || '';
  const help = () => { const p = $b('#aiProv').value; $b('#aiHelp').innerHTML = `${esc(AI.PROVIDERS[p].keyHelp)} · <a href="${AI.PROVIDERS[p].keyUrl}" target="_blank" rel="noopener">키 발급 페이지</a>`; $b('#aiKey').value = keyOf(p); };
  help();
  const savePrefs = () => {
    const p = $b('#aiProv').value, key = $b('#aiKey').value.trim(), remember = $b('#aiRemember').checked;
    aiSession[p] = key;
    const x = aiPrefs();
    x.provider = p; x.remember = remember;
    x[p] = { ...(x[p] || {}), model: $b('#aiModel').value };
    if (remember) x[p].key = key; else for (const k of Object.keys(AI.PROVIDERS)) if (x[k]) delete x[k].key;
    try { localStorage.setItem(AI_KEY, JSON.stringify(x)); } catch { /* private mode */ }
  };
  const out = (html, kind = '') => { const o = $b('#aiOut'); o.hidden = false; o.className = `ai-out ${kind}`; o.innerHTML = html; };
  body.querySelectorAll('[data-aitab]').forEach((t) => t.addEventListener('click', () => {
    body.querySelectorAll('[data-aitab]').forEach((x) => x.classList.toggle('on', x === t));
    body.querySelectorAll('[data-aipane]').forEach((x) => { x.hidden = x.dataset.aipane !== t.dataset.aitab; });
    const x = aiPrefs(); x.mode = t.dataset.aitab; try { localStorage.setItem(AI_KEY, JSON.stringify(x)); } catch { /* private */ }
  }));
  $b('#aiProv').addEventListener('change', () => {
    const p = $b('#aiProv').value; const m = aiPrefs()[p]?.model || '';
    $b('#aiModel').innerHTML = `<option value="${esc(m)}">${esc(m || '키를 넣고 불러오기')}</option>`;
    help();
  });
  const loadModels = async () => {
    const p = $b('#aiProv').value, key = $b('#aiKey').value.trim();
    if (!key) { out('API 키를 먼저 넣으세요.', 'err'); return false; }
    out('쓸 수 있는 모델을 확인하는 중…');
    try {
      const models = await AI.listModels(p, key);
      if (!models.length) throw new Error('이 키로 쓸 수 있는 모델이 없습니다.');
      const cur = $b('#aiModel').value;
      const pick = models.includes(cur) ? cur : AI.pickModel(p, models);
      $b('#aiModel').innerHTML = models.map((m) => `<option value="${esc(m)}"${m === pick ? ' selected' : ''}>${esc(m)}</option>`).join('');
      savePrefs();
      out(`모델 ${models.length}개를 찾았습니다. <b>${esc(pick)}</b>을(를) 골랐습니다.`, 'ok');
      return true;
    } catch (e) { out(esc(e.message || '모델 목록을 불러오지 못했습니다.'), 'err'); return false; }
  };
  $b('#aiLoad').addEventListener('click', loadModels);
  $b('#aiRun').addEventListener('click', async () => {
    const req = $b('#aiReq').value.trim();
    if (!req) { out('무엇을 할지 적어 주세요.', 'err'); return; }
    const p = $b('#aiProv').value, key = $b('#aiKey').value.trim();
    if (!key) { out('API 키를 넣으세요. 키가 없으면 "요청문 복사" 탭을 쓰세요.', 'err'); return; }
    if (!$b('#aiModel').value && !(await loadModels())) return;
    savePrefs();
    const btn = $b('#aiRun'); btn.disabled = true;
    out('<span class="spin"></span> AI가 작업하는 중… (보통 10~40초)');
    try {
      const text = await AI.ask(p, key, $b('#aiModel').value, AI.systemPrompt(), AI.userPrompt(D, req));
      const res = applyAi(AI.parseAnswer(text), req);
      out(`<b>완료</b> · ${esc(res.summary)}<br><small>${esc(res.counts)} · Ctrl+Z로 되돌릴 수 있습니다.</small>`, 'ok');
    } catch (e) { out(esc(e.message || 'AI 요청이 실패했습니다.'), 'err'); } finally { btn.disabled = false; }
  });
  $b('#aiCopy').addEventListener('click', async () => {
    const req = $b('#aiReq').value.trim();
    if (!req) { out('무엇을 할지 먼저 적어 주세요.', 'err'); return; }
    const txt = `${AI.systemPrompt()}\n\n${AI.userPrompt(D, req)}`;
    try { await navigator.clipboard.writeText(txt); out('요청문을 복사했습니다. 쓰시는 AI 채팅창에 붙여 넣으세요.', 'ok'); }
    catch { $b('#aiPaste').value = txt; $b('#aiPaste').select(); out('자동 복사가 막혀 아래 칸에 넣었습니다. Ctrl+C로 복사한 뒤 칸을 비우고 답을 붙여 넣으세요.'); }
  });
  $b('#aiApply').addEventListener('click', () => {
    try {
      const res = applyAi(AI.parseAnswer($b('#aiPaste').value), $b('#aiReq').value.trim());
      out(`<b>적용했습니다</b> · ${esc(res.summary)}<br><small>${esc(res.counts)} · Ctrl+Z로 되돌릴 수 있습니다.</small>`, 'ok');
    } catch (e) { out(esc(e.message || '답을 읽지 못했습니다. AI가 준 JSON 전체를 붙여 넣으세요.'), 'err'); }
  });
}

// apply a change set from the AI as one undoable step
function applyAi(j, req) {
  const before = snap();
  const U = j.upsert || {}, R = j.remove || {};
  const arr = (x) => (Array.isArray(x) ? x.filter((o) => o && typeof o === 'object') : []);
  const ids = (x) => new Set((Array.isArray(x) ? x : []).map(String));
  const n = { add: 0, upd: 0, del: 0 };
  // free space to the right of everything, for new things without a position
  const xs = Object.values(rects).map((r) => r.x + r.w);
  let px = (xs.length ? Math.max(...xs) : 0) + 100, py = 40, col = 0;
  const place = (o, w = 300, h = 220) => {
    if (Number.isFinite(+o.x) && Number.isFinite(+o.y)) { o.x = Math.round(+o.x); o.y = Math.round(+o.y); return; }
    o.x = px + (col % 3) * (w + 80); o.y = py + Math.floor(col / 3) * (h + 80); col++;
  };
  const upsert = (list, incoming, make) => {
    for (const raw of arr(incoming)) {
      const id = String(raw.id || uid('ai'));
      const i = list.findIndex((o) => String(o.id) === id);
      const next = make({ ...(i >= 0 ? list[i] : {}), ...raw, id }, i < 0);
      if (!next) continue;
      if (i >= 0) { list[i] = next; n.upd++; } else { list.push(next); n.add++; }
    }
  };
  const drop = (list, set) => { const k = list.length; const out = list.filter((o) => !set.has(String(o.id))); n.del += k - out.length; return out; };
  D.tables = drop(D.tables, ids(R.tables)); D.relations = drop(D.relations, ids(R.relations)); D.shapes = drop(D.shapes, ids(R.shapes));
  D.links = drop(D.links, ids(R.links)); D.msgs = drop(D.msgs, ids(R.msgs)); D.memos = drop(D.memos, ids(R.memos));
  upsert(D.tables, U.tables, (t, isNew) => {
    t.physical = String(t.physical || t.logical || 'table').slice(0, 64);
    t.logical = String(t.logical || t.physical); t.comment = String(t.comment || ''); t.color ||= 'default';
    t.columns = arr(t.columns).map((c) => ({ domainId: '', logical: '', type: 'VARCHAR(100)', def: '', comment: '', ...c, id: String(c.id || uid('c')), physical: String(c.physical || c.logical || 'col'), logical: String(c.logical || c.physical || ''), pk: !!c.pk, nn: !!(c.nn || c.pk), uq: !!c.uq, ai: !!c.ai }));
    cleanConstraints(t);
    if (isNew) place(t, 300, 60 + t.columns.length * 26);
    return t;
  });
  upsert(D.relations, U.relations, (r) => {
    const p = D.tables.find((t) => t.id === r.from), c = D.tables.find((t) => t.id === r.to);
    if (!p || !c) return null;
    r.card = CARDS[r.card] ? r.card : 'z-n'; r.identifying = !!r.identifying;
    r.cols = arr(r.cols).filter((x) => p.columns.some((k) => k.id === x.parent) && c.columns.some((k) => k.id === x.child)).map((x) => ({ parent: x.parent, child: x.child }));
    if (!r.cols.length) {
      // the model named no columns: link the parent's key to a same-named child column, adding it if needed
      for (const pk of p.columns.filter((k) => k.pk)) {
        const name = pk.physical === 'id' ? `${p.physical}_id` : pk.physical;
        let ch = c.columns.find((k) => k.physical === name);
        if (!ch) { ch = { id: uid('c'), domainId: '', logical: `${p.logical} ${pk.logical || pk.physical}`.trim(), physical: name, type: pk.type, pk: r.identifying, nn: true, uq: false, ai: false, def: '', comment: '' }; c.columns.push(ch); }
        r.cols.push({ parent: pk.id, child: ch.id });
      }
    }
    return r.cols.length ? r : null;
  });
  upsert(D.shapes, U.shapes, (s, isNew) => {
    const kind = KINDS[s.kind] ? s.kind : 'rect';
    const base = isNew ? newShape(kind, 0, 0, s.id) : {};
    const o = { ...base, ...s, kind };
    o.w = Math.max(8, Math.round(+o.w || KINDS[kind].w)); o.h = Math.max(8, Math.round(+o.h || KINDS[kind].h));
    if (isNew) place(o, o.w, o.h);
    return o;
  });
  upsert(D.links, U.links, (l, isNew) => {
    if (!shapeById(l.from) || !shapeById(l.to)) return null;
    const preset = LINK_PRESETS[l.preset] ? l.preset : (isNew ? defaultLinkPreset() : null);
    const o = { ...(isNew ? { fromPort: '', toPort: '', ...linkDefaults(preset) } : {}), ...l };
    if (preset && l.preset) Object.assign(o, { ...linkDefaults(preset), label: l.label ?? o.label ?? '' });
    delete o.preset;
    o.label = String(o.label || '');
    return o;
  });
  upsert(D.msgs, U.msgs, (m) => {
    if (!shapeById(m.from) || !shapeById(m.to)) return null;
    return { color: 'default', ...m, kind: MSG_KINDS[m.kind] ? m.kind : 'sync', y: Math.max(40, Math.round(+m.y || 80)), label: String(m.label || '') };
  });
  upsert(D.memos, U.memos, (m, isNew) => { const o = { w: 220, h: 120, color: 'yellow', ...m, text: String(m.text || '') }; if (isNew) place(o, o.w, o.h); return o; });
  ensureShape(D); normalize();
  const summary = String(j.summary || req || 'AI 변경').slice(0, 300);
  if (!n.add && !n.upd && !n.del) throw new Error(`AI가 바꿀 내용을 주지 않았습니다. ${summary}`);
  commit(before, `AI: ${summary.slice(0, 40)}`);
  sel = { type: null, ids: [] };
  renderAll();
  if (n.add) fit();
  return { summary, counts: `추가 ${n.add} · 변경 ${n.upd} · 삭제 ${n.del}` };
}

function badgePoint(t) {
  if (t.type === 'table' || t.type === 'shape') { const r = rects[t.id]; return r ? [r.x + r.w - 6, r.y - 8] : null; }
  if (t.type === 'memo') { const m = D.memos.find((x) => x.id === t.id); return m ? [m.x + m.w - 6, m.y - 8] : null; }
  if (t.type === 'link') { const l = D.links.find((x) => x.id === t.id); return l ? linkLabelPoint(l, rects, shapesMap()) : null; }
  if (t.type === 'msg') { const m = D.msgs.find((x) => x.id === t.id); return m ? msgLabelPoint(m, rects, shapesMap()) : null; }
  if (t.type === 'rel') { const r = D.relations.find((x) => x.id === t.id); const a = r && rects[r.from], b = r && rects[r.to]; return a && b ? [(a.x + a.w / 2 + b.x + b.w / 2) / 2, (a.y + a.h / 2 + b.y + b.h / 2) / 2] : null; }
  return null;
}
function renderBadges() {
  const box = $('cbadges');
  if (!box) return;
  const by = new Map();
  for (const c of cmtStore.list()) if (!c.re && !c.resolved && c.target) { const k = tkey(c.target); by.set(k, (by.get(k) || 0) + 1); }
  let html = '';
  for (const [k, n] of by) {
    const p = badgePoint(parseT(k));
    if (p) html += `<button class="cbadge" data-ck="${esc(k)}" style="left:${p[0]}px;top:${p[1]}px" title="댓글 ${n}개"><span class="material-icons">chat</span>${n}</button>`;
  }
  box.innerHTML = html;
  const open = cmtStore.list().filter((c) => !c.re && !c.resolved).length;
  const cc = $('cmtCount'); if (cc) cc.textContent = open ? String(open) : '';
}

function pruneSelection() {
  sel.ids = sel.ids.filter((id) => objById(sel.type, id));
  if (!sel.ids.length) sel.type = null;
  if (selCol && !tableById(selCol.t)?.columns.some(c => c.id === selCol.c)) selCol = null;
}

function renderPanel() {
  pruneSelection();
  let title = 'Diagram', html;
  if (panelView !== 'auto') {
    title = { tables: '엔티티', memos: '메모', snapshots: '스냅샷', history: '변경 이력', comments: '댓글', chat: '메시지' }[panelView];
    html = { tables: panelDiagram, memos: panelMemos, snapshots: panelSnapshots, history: panelHistory, comments: panelComments, chat: panelChat }[panelView]();
  } else if (sel.type === 'table' && sel.ids.length === 1) {
    title = 'Table'; html = panelTable(tableById(sel.ids[0]));
  } else if (sel.type === 'rel' && sel.ids.length === 1) {
    title = 'Relation'; html = panelRel(D.relations.find((r) => r.id === sel.ids[0]));
  } else if (sel.type === 'memo' && sel.ids.length === 1) {
    title = 'Memo'; html = panelMemo(D.memos.find((m) => m.id === sel.ids[0]));
  } else if (sel.type === 'shape' && sel.ids.length === 1) {
    const x = shapeById(sel.ids[0]); title = KINDS[x.kind]?.label || '도형'; html = panelShape(x);
  } else if (sel.type === 'link' && sel.ids.length === 1) {
    title = '연결선'; html = panelLink(D.links.find((l) => l.id === sel.ids[0]));
  } else if (sel.type === 'msg' && sel.ids.length === 1) {
    title = '메시지'; html = panelMsg(D.msgs.find((m) => m.id === sel.ids[0]));
  } else if (sel.type && sel.ids.length > 1) {
    title = `${sel.ids.length} selected`;
    html = `<div class="pf"><p>${sel.ids.length} ${sel.type === 'table' ? '테이블' : sel.type === 'shape' ? '도형' : '메모'} 개 선택됨. 하나를 끌면 함께 움직입니다.</p>
    ${sel.type === 'table' ? `<div class="lbl">색</div>${swatchRow('table', '')}<div class="row-btns"><button class="btn" data-act="group" title="Ctrl+G"><span class="material-icons">select_all</span>그룹으로 묶기</button><button class="btn" data-act="tlock" data-on="1"><span class="material-icons">lock</span>위치 잠금</button><button class="btn" data-act="tlock" data-on="0"><span class="material-icons">lock_open</span>잠금 풀기</button></div>` : ''}
    ${sel.type === 'table' || sel.type === 'shape' ? `<div class="lbl">정렬</div><div class="row-btns">${ALIGNS.map(([a, ic, l]) => `<button class="btn sm" data-act="align" data-a="${a}" title="${l}"><span class="material-icons">${ic}</span>${l}</button>`).join('')}</div>
    <div class="lbl">간격 맞추기</div><div class="row-btns gap-row"><label>간격(px)<input type="number" id="gapPx" min="0" step="10" placeholder="고르게"></label><button class="btn sm" data-act="align" data-a="hdist">가로</button><button class="btn sm" data-act="align" data-a="vdist">세로</button></div>
    <p class="muted">간격을 비우면 처음과 끝은 두고 사이를 고르게, 숫자를 넣으면 그만큼씩 띄웁니다.</p>` : ''}
    ${sel.type === 'shape' ? `<div class="lbl">채우기</div>${swatchRow('fill', '')}<div class="lbl">테두리</div>${swatchRow('stroke', '')}` : ''}
    <div class="row-btns"><button class="btn danger" data-act="delsel"><span class="material-icons">delete</span>삭제</button></div></div>`;
  } else {
    // quiet by default, like the original's empty side column
    title = 'Properties';
    html = `<p class="panel-empty">테이블·도형·연결선·메모를 선택하면 여기서 고칠 수 있습니다. 오른쪽 막대의 버튼으로 테이블 목록, 메모, 스냅숏, 변경 기록을 볼 수 있습니다.</p>`;
  }
  $('panelTitle').textContent = title;
  $('panelBody').innerHTML = html;
  if (editLock) $('panelBody').querySelectorAll('input, select, textarea, button[data-act]:not([data-act=goto]):not([data-act=selrel])').forEach((el) => { el.disabled = true; });
  document.querySelectorAll('[data-panel]').forEach((b) => b.classList.toggle('on', b.dataset.panel === panelView));
}

function applyField(el) {
  const k = el.dataset.k;
  const val = el.type === 'checkbox' ? el.checked : el.value;
  const t = sel.type === 'table' ? tableById(sel.ids[0]) : null;
  if (k === 'd.name') D.name = val;
  else if (k === 'd.description') D.description = val;
  else if (k === 't.owner' && t) { const n = String(val).trim().slice(0, 40); if (n) t.owner = n; else delete t.owner; }
  else if (k === 't.locked' && t) { if (val) t.locked = true; else delete t.locked; }
  else if (k.startsWith('t.') && t) t[k.slice(2)] = val;
  else if (k.startsWith('m.')) { const m = D.memos.find((x) => x.id === sel.ids[0]); if (m) m[k.slice(2)] = val; }
  else if (k === 'd.seqNumbers') D.seqNumbers = !!val;
  else if (k.startsWith('s.')) {
    const x = shapeById(sel.ids[0]); if (!x) return;
    const f = k.slice(2);
    if (f === 'w' || f === 'h') { const n = Math.round(+val); if (n >= 8) x[f] = n; }
    else if (f === 'rot') { const n = ((Math.round(+val) % 360) + 360) % 360; if (n) x.rot = n; else delete x.rot; }
    else if (f === 'op') { const i = +el.dataset.op; x.ops = frameOps(x); if (x.ops[i]) x.ops[i].text = String(val); }
    else if (f === 'lanes') { const ls = String(val).split('\n').map((y) => y.trim()).filter(Boolean); x.lanes = ls.length ? ls : ['레인']; }
    else if (f === 'text' && isClassLike(x)) x.text = String(val).replace(/\n+/g, ' ');
    else x[f] = val;
  } else if (k.startsWith('l.')) { const l = D.links.find((y) => y.id === sel.ids[0]); if (l) l[k.slice(2)] = val; }
  else if (k.startsWith('g.')) { const m = D.msgs.find((y) => y.id === sel.ids[0]); if (m) m[k.slice(2)] = val; }
  else if (k === 'r.keepNames') { const r = D.relations.find((y) => y.id === sel.ids[0]); if (r) { if (val) r.keepNames = true; else delete r.keepNames; } }
  else if (k === 'r.name') { const r = D.relations.find((y) => y.id === sel.ids[0]); if (r) { const n = String(val).trim(); if (n) r.name = n; else delete r.name; } }
  else if (/^[kux]\./.test(k) && t) {
    const list = { k: t.checks, u: t.uniques, x: t.indexes }[k[0]] || [];
    const it = list.find((y) => y.id === el.dataset.lid);
    if (!it) return;
    const f = k.slice(2);
    it[f] = f === 'unique' ? !!val : f === 'expr' ? String(val) : String(val).trim();
  }
  else if (k.startsWith('c.') && t) {
    const c = t.columns.find((x) => x.id === el.dataset.col);
    if (!c) return;
    const f = k.slice(2);
    const old = c.logical;
    if (f === 'pk') setColumnKey(t, c, val);
    else c[f] = val;
    if (f === 'logical' && c.pk) followKeyName(D, t, c, old);
    if (f === 'domainId' && val) { const d = D.domains.find((x) => x.id === val); if (d) { c.type = d.type; if (!c.def && d.def) c.def = d.def; } }
  }
}

function wirePanel() {
  const body = $('panelBody');
  body.addEventListener('focusin', e => {
    const { k, col } = e.target.dataset;
    if (!k) return;
    editBefore = snap();
    editLabel = 'Edit ' + k.replace(/^.\./, '');
    if (/^[ct]\./.test(k)) watchCell(e.target, soleTable(), col, k.startsWith('c.') ? k.slice(2) : k);
  });
  body.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset.k || el.type === 'checkbox' || el.tagName === 'SELECT') return;
    if (editBefore == null) editBefore = snap();
    applyField(el);
    renderCanvas();
  });
  body.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'ckKind') { const two = el.value === 'ne' || el.value === 'order'; body.querySelector('#ckCol2').hidden = !two; return; }
    if (el.dataset.addcol && el.value) {
      const t = soleTable(); if (!t) return;
      const id = el.value;
      mutate('Edit constraint', () => {
        const list = (el.dataset.addcol === 'u' ? t.uniques : t.indexes) || [];
        const it = list.find((y) => y.id === el.dataset.lid);
        if (it) it.cols.push(el.dataset.addcol === 'u' ? id : { id });
      });
      return;
    }
    if (!el.dataset.k) return;
    const before = editBefore ?? snap();
    applyField(el);
    normalize();
    commit(before, el.type === 'checkbox' ? `Toggle ${el.dataset.k.slice(2).toUpperCase()}` : editLabel || 'Edit');
    editBefore = snap();
    renderCanvas();
    if (el.type === 'checkbox' || el.tagName === 'SELECT') renderPanel();
  });
  body.addEventListener('focusout', e => { stopWatching(e.target); editBefore = null; });
  body.addEventListener('toggle', (e) => { if (e.target.matches?.('details.cons')) consOpen = e.target.open; }, true);
  body.addEventListener('keydown', (e) => {
    if (e.target.id === 'cmtText' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); body.querySelector('[data-act=cmtadd]')?.click(); return; }
    if (e.target.id === 'cmtRep' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); body.querySelector('[data-act=cmtrepsend]')?.click(); return; }
    if (e.target.id === 'chatIn' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendChat(); return; }
    if (e.target.id === 'snapName' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); body.querySelector('[data-act=snapsave]')?.click(); return; }
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
      e.target.blur();
      if (e.target.dataset.k?.startsWith('c.') && e.target.dataset.k !== 'c.comment') return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.closest('[data-colcard]')) { addColumn(); }
  });
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act], [data-color]');
    if (!b) return;
    if (b.dataset.color) { setColor(b.dataset.kind, sel.ids, b.dataset.color); return; }
    if (b.dataset.act === 'colormore') { colorPop(b, b.dataset.kind); return; }
    const act = b.dataset.act;
    const t = sel.type === 'table' ? tableById(sel.ids[0]) : null;
    const r = sel.type === 'rel' ? D.relations.find((x) => x.id === sel.ids[0]) : null;
    const colIdx = t ? t.columns.findIndex((c) => c.id === b.dataset.col) : -1;
    switch (act) {
      case 'coladd': addColumn(); break;
      case 'colup': if (colIdx > 0) mutate('Move column', () => { const [c] = t.columns.splice(colIdx, 1); t.columns.splice(colIdx - 1, 0, c); }); break;
      case 'coldown': if (colIdx >= 0 && colIdx < t.columns.length - 1) mutate('Move column', () => { const [c] = t.columns.splice(colIdx, 1); t.columns.splice(colIdx + 1, 0, c); }); break;
      case 'coldel': deleteColumn(t, b.dataset.col); break;
      case 'ckadd': {
        const kind = $('ckKind').value, a = t.columns.find((c) => c.id === $('ckCol').value), c2 = t.columns.find((c) => c.id === $('ckCol2').value);
        let expr = checkExpr(kind, a, c2);
        if (kind === 'json' && D.settings?.dialect === 'mysql') expr = `JSON_VALID(${a?.physical})`;
        consOpen = true;
        mutate('Add CHECK', () => { t.checks = [...(t.checks || []), newCheck(expr)]; });
        requestAnimationFrame(() => { const ins = $('panelBody').querySelectorAll('[data-k="k.expr"]'); const el = ins[ins.length - 1]; if (el) { el.focus(); if (kind === 'custom' || kind === 'list' || kind === 'range') el.select(); } });
        break;
      }
      case 'uqadd': {
        const a = $('uqCol1').value, c2 = $('uqCol2').value;
        if (!a || !c2 || a === c2) { toast('서로 다른 두 컬럼을 고르세요. 더 넣을 컬럼은 만든 뒤 + 컬럼으로 더합니다.'); break; }
        consOpen = true;
        mutate('Add UNIQUE', () => { t.uniques = [...(t.uniques || []), newUnique([a, c2])]; });
        break;
      }
      case 'ixadd': {
        const v = $('ixCol').value;
        consOpen = true;
        if (v === '__expr') {
          const first = t.columns.find((c) => !c.pk) || t.columns[0];
          mutate('Add index', () => { t.indexes = [...(t.indexes || []), newIndex([], { expr: `LOWER(${first.physical})` })]; });
          requestAnimationFrame(() => { const ins = $('panelBody').querySelectorAll('[data-k="x.expr"]'); const el = ins[ins.length - 1]; if (el) { el.focus(); el.select(); } });
        } else mutate('Add index', () => { t.indexes = [...(t.indexes || []), newIndex([v])]; });
        break;
      }
      case 'ixfk': consOpen = true; mutate('Add FK indexes', () => { t.indexes = [...(t.indexes || []), ...fkWithoutIndex(t).map((ids) => newIndex(ids))]; }); break;
      case 'ckdel': mutate('Delete CHECK', () => { t.checks = (t.checks || []).filter((y) => y.id !== b.dataset.lid); }); break;
      case 'uqdel': mutate('Delete UNIQUE', () => { t.uniques = (t.uniques || []).filter((y) => y.id !== b.dataset.lid); }); break;
      case 'ixdel': mutate('Delete index', () => { t.indexes = (t.indexes || []).filter((y) => y.id !== b.dataset.lid); }); break;
      case 'cdel': case 'cmove': {
        const list = (b.dataset.list === 'u' ? t.uniques : t.indexes) || [];
        const it = list.find((y) => y.id === b.dataset.lid);
        if (!it) break;
        mutate('Edit constraint', () => {
          const i = it.cols.findIndex((c) => (typeof c === 'string' ? c : c.id) === b.dataset.col);
          if (i < 0) return;
          if (act === 'cdel') it.cols.splice(i, 1);
          else if (i > 0) { const [c] = it.cols.splice(i, 1); it.cols.splice(i - 1, 0, c); }
        });
        break;
      }
      case 'cdesc': mutate('Edit index', () => { const it = (t.indexes || []).find((y) => y.id === b.dataset.lid); const c = it?.cols.find((y) => y.id === b.dataset.col); if (c) { if (c.desc) delete c.desc; else c.desc = true; } }); break;
      case 'delsel': deleteSelection(); break;
      case 'group': groupSelection(); break;
      case 'gfold': toggleFold(sel.ids[0]); break;
      case 'gonly': setOnlyGroup(onlyGroup === sel.ids[0] ? null : sel.ids[0]); renderPanel(); break;
      case 'gfit': { const g = shapeById(sel.ids[0]); if (g) { if (folded.has(g.id)) toggleFold(g.id, false); fitGroup(g); } break; }
      case 'garrange': arrangeGroups(); break;
      case 'gpick': select('table', [b.dataset.tid]); break;
      case 'gungroup': { const g = shapeById(sel.ids[0]); if (g) { folded.delete(g.id); saveFolds(); if (onlyGroup === g.id) onlyGroup = null; mutate('Ungroup', () => { D.shapes = D.shapes.filter((x) => x !== g); }); toast('묶음을 풀었어요. 테이블은 그대로 있어요.'); } break; }
      case 'dupsel': duplicateSelection(); break;
      case 'sicon': mutate('Change icon', () => { const x = shapeById(sel.ids[0]); if (x) x.icon = b.dataset.icon; }); break;
      case 'srot': mutate('Rotate shape', () => { const x = shapeById(sel.ids[0]); if (!x) return; const d = +b.dataset.deg; const n = d ? (((x.rot || 0) + d) % 360 + 360) % 360 : 0; if (n) x.rot = n; else delete x.rot; }); renderPanel(); break;
      case 'fropadd': mutate('Add separator', () => {
        const x = shapeById(sel.ids[0]); if (!x) return;
        const ops = frameOps(x);
        const top = ops.length ? ops[ops.length - 1].y : FR_OP_MIN;
        let y = snapV(top + (x.h - top) / 2);
        if (x.h - top < 70) { x.h = snapV(top + 120); y = snapV(top + 60); }
        x.ops = [...ops, { y, text: '[else]' }];
      }); renderPanel(); break;
      case 'fropdel': mutate('Delete separator', () => { const x = shapeById(sel.ids[0]); if (!x) return; x.ops = frameOps(x).filter((_, i) => i !== +b.dataset.i); if (!x.ops.length) delete x.ops; }); renderPanel(); break;
      case 'laneadd': mutate('Add lane', () => { const x = shapeById(sel.ids[0]); if (!x) return; const ls = laneList(x); x.lanes = [...ls, `레인 ${ls.length + 1}`]; x.h += Math.round((x.h - 30) / ls.length); }); renderPanel(); break;
      case 'sfront': case 'sback': mutate('Reorder', () => {
        const x = shapeById(sel.ids[0]); if (!x) return;
        D.shapes = D.shapes.filter((y) => y !== x);
        if (act === 'sfront') D.shapes.push(x); else D.shapes.unshift(x);
      }); break;
      case 'lpreset': mutate('Change connector', () => { const l = D.links.find((y) => y.id === sel.ids[0]); if (l) Object.assign(l, linkDefaults(b.dataset.preset), { label: l.label, color: l.color }); }); break;
      case 'lflip': mutate('Flip connector', () => { const l = D.links.find((y) => y.id === sel.ids[0]); if (l) { [l.from, l.to] = [l.to, l.from]; [l.fromPort, l.toPort] = [l.toPort || '', l.fromPort || '']; } }); break;
      case 'gflip': mutate('Flip message', () => {
        const m = D.msgs.find((y) => y.id === sel.ids[0]);
        if (m) { const a = shapeById(m.from), c = shapeById(m.to); const abs = a.y + m.y; [m.from, m.to] = [m.to, m.from]; m.y = Math.round(abs - c.y); }
      }); break;
      case 'align': { const g = $('gapPx')?.value; alignShapes(b.dataset.a, /dist$/.test(b.dataset.a) && g !== '' && g != null && +g >= 0 ? +g : undefined); break; }
      case 'tlock': lockTables(b.dataset.on === '1'); renderPanel(); break;
      case 'ownerme': { const t2 = soleTable(); if (t2) mutate('Set owner', () => { t2.owner = me(); }); break; }
      case 'dupTable': duplicateTable(t); break;
      case 'selrel': select('rel', [b.dataset.rel]); break;
      case 'card': mutate('Change cardinality', () => { r.card = b.dataset.card; }); break;
      case 'mongo': mutate('Change MongoDB mapping', () => { if (b.dataset.v === 'embed' && r.from !== r.to) r.mongo = 'embed'; else delete r.mongo; }); renderPanel(); break;
      case 'ident': changeIdentification(r, b.dataset.v === '1'); break;
      case 'goto': gotoTable(b.dataset.id); break;
      case 'gotomemo': { const m = D.memos.find((x) => x.id === b.dataset.id); if (m) { centerOn(m.x + m.w / 2, m.y + m.h / 2); select('memo', [m.id]); } break; }
      case 'newtable': { const va = visibleArea(); addTable((va.left + 40 - viewport.x) / viewport.zoom, (va.top + 40 - viewport.y) / viewport.zoom); break; }
      case 'newmemo': { const va = visibleArea(); addMemo((va.left + 60 - viewport.x) / viewport.zoom, (va.top + 60 - viewport.y) / viewport.zoom); break; }
      case 'snapsave': {
        const data = snap();
        if (snapStore.shared && data.length > 240000) { toast('다이어그램이 커서 팀 스냅샷(최대 약 240KB)에 담을 수 없습니다. 내보내기 → 백업을 이용하세요.', 5000); break; }
        snapStore.add({ name: ($('snapName').value || '').trim() || `스냅샷 ${snapStore.list().length + 1}`, by: me(), data })
          .then((id) => { if (id) toast(snapStore.shared ? '팀 스냅샷을 저장했습니다.' : '스냅샷을 이 브라우저에 저장했습니다.'); });
        break;
      }
      case 'snaprestore': {
        const x = snapStore.get(b.dataset.id);
        if (!x) break;
        if (!confirm(`"${x.name}" 상태로 되돌릴까요? 실행 취소(Ctrl+Z)로 다시 돌아올 수 있습니다.`)) break;
        const before = snap();
        const d = ensureShape(JSON.parse(x.data));
        if (team.shared) { patch(D, JSON.parse(before), d); ensureShape(D); } else D = d;
        normalize();
        commit(before, `스냅샷 복원: ${x.name}`);
        sel = { type: null, ids: [] };
        renderAll();
        break;
      }
      case 'snapcompare': compareDialog(b.dataset.id); break;
      case 'snapdel': { const x = snapStore.get(b.dataset.id); if (x && confirm(`스냅샷 "${x.name}"을(를) 지울까요?`)) snapStore.remove(x.id); break; }
      case 'logrevert': revertLog(b.dataset.id); break;
      case 'entsort': entSort = { k: b.dataset.k, dir: entSort.k === b.dataset.k ? -entSort.dir : 1 }; renderPanel(); break;
      case 'entdel': { const t = tableById(b.dataset.id); if (t && confirm(`테이블 '${t.logical || t.physical}'을(를) 지울까요?`)) { sel = { type: 'table', ids: [t.id] }; deleteSelection(); panelView = 'tables'; renderPanel(); } break; }
      case 'entdelall': if (D.tables.length && confirm(`테이블 ${D.tables.length}개를 모두 지울까요? 실행 취소로 되돌릴 수 있어요.`)) { sel = { type: 'table', ids: D.tables.map((t) => t.id) }; deleteSelection(); panelView = 'tables'; renderPanel(); } break;
      case 'cmtadd': addComment($('cmtText').value, targetOfSel()); $('cmtText').value = ''; break;
      case 'cmtreply': cmtReply = cmtReply === b.dataset.id ? null : b.dataset.id; renderPanel(); $('cmtRep')?.focus(); break;
      case 'cmtrepsend': addComment($('cmtRep').value, cmtStore.get(b.dataset.id)?.target, b.dataset.id); cmtReply = null; renderPanel(); break;
      case 'cmtresolve': { const c = cmtStore.get(b.dataset.id); if (c) cmtStore.update(c.id, { resolved: !c.resolved, resolvedBy: me() }); break; }
      case 'cmtdel': { const c = cmtStore.get(b.dataset.id); if (c && confirm('이 댓글을 지울까요?')) { for (const r of cmtStore.list().filter((y) => y.re === c.id)) cmtStore.remove(r.id); cmtStore.remove(c.id); } break; }
      case 'cmtall': cmtFilter = null; renderPanel(); break;
      case 'cmtresolvedtoggle': cmtShowResolved = !cmtShowResolved; renderPanel(); break;
      case 'cmtgoto': {
        const c = cmtStore.get(b.dataset.id);
        const p = c && c.target && badgePoint(c.target);
        if (!p) { toast('이 요소는 지워졌습니다.'); break; }
        centerOn(p[0], p[1]);
        if (c.target.type !== 'rel' || D.relations.some((r) => r.id === c.target.id)) select(c.target.type, [c.target.id]);
        break;
      }
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'histback': { for (let i = 0; i < +b.dataset.n; i++) undo(); break; }
      default: break;
    }
  });
}

const ALIGNS = [['left', 'align_horizontal_left', '왼쪽'], ['cx', 'align_horizontal_center', '가운데'], ['right', 'align_horizontal_right', '오른쪽'],
  ['top', 'align_vertical_top', '위'], ['cy', 'align_vertical_center', '중간'], ['bottom', 'align_vertical_bottom', '아래']];
function alignShapes(how, gapPx) {
  const isT = sel.type === 'table';
  let xs = sel.ids.map(isT ? tableById : shapeById).filter(Boolean);
  const stay = xs.filter(pinned);
  xs = xs.filter((x) => !pinned(x));
  if (stay.length) toast(`위치가 잠긴 ${stay.length}개는 그대로 두었어요.`);
  if (xs.length < 2) return;
  // tables keep their drawn size; shapes their own
  const W = (x) => (isT ? rects[x.id]?.w || 200 : x.w);
  mutate('Align', () => {
    const H = (x) => rects[x.id]?.h || x.h || 100;
    if (how === 'right') { const v = Math.max(...xs.map((x) => x.x + W(x))); xs.forEach((x) => { x.x = Math.round(v - W(x)); }); }
    if (how === 'bottom') { const v = Math.max(...xs.map((x) => x.y + H(x))); xs.forEach((x) => { x.y = Math.round(v - H(x)); }); }
    if (how === 'left') { const v = Math.min(...xs.map((x) => x.x)); xs.forEach((x) => { x.x = v; }); }
    if (how === 'top') { const v = Math.min(...xs.map((x) => x.y)); xs.forEach((x) => { x.y = v; }); }
    if (how === 'cx') { const v = xs.reduce((a, x) => a + x.x + W(x) / 2, 0) / xs.length; xs.forEach((x) => { x.x = Math.round(v - W(x) / 2); }); }
    if (how === 'cy') { const v = xs.reduce((a, x) => a + x.y + H(x) / 2, 0) / xs.length; xs.forEach((x) => { x.y = Math.round(v - H(x) / 2); }); }
    if (how === 'hdist') {
      const o = [...xs].sort((a, b) => a.x - b.x);
      const total = o[o.length - 1].x + W(o[o.length - 1]) - o[0].x, used = o.reduce((a, x) => a + W(x), 0);
      const gap = gapPx ?? (total - used) / (o.length - 1); let at = o[0].x;
      o.forEach((x) => { x.x = Math.round(at); at += W(x) + gap; });
    }
    if (how === 'vdist') {
      const o = [...xs].sort((a, b) => a.y - b.y);
      const total = o[o.length - 1].y + H(o[o.length - 1]) - o[0].y, used = o.reduce((a, x) => a + H(x), 0);
      const gap = gapPx ?? (total - used) / (o.length - 1); let at = o[0].y;
      o.forEach((x) => { x.y = Math.round(at); at += H(x) + gap; });
    }
  });
}

function addColumn() {
  const t = tableById(sel.ids[0]);
  if (!t) return;
  const id = uid('c');
  let n = t.columns.length + 1;
  while (t.columns.some((c) => c.physical === `column_${n}`)) n++;
  mutate('Add column', () => {
    t.columns.push({ id, logical: `컬럼${n}`, physical: `column_${n}`, type: colTypeDefault(), domainId: '', pk: false, nn: false, uq: false, ai: false, def: '', comment: '' });
  });
  focusPanelField(`[data-k="c.logical"][data-col="${id}"]`);
}

function duplicateTable(t, point) {
  const id = uid('t');
  mutate('Duplicate table', () => {
    const copy = JSON.parse(JSON.stringify(t));
    copy.id = id;
    copy.x = point ? snapV(point.x) : t.x + 40;
    copy.y = point ? snapV(point.y) : t.y + 40;
    copy.physical = nextName(D.tables, `${t.physical}_copy`);
    copy.logical = `Copy Of ${t.logical}`;
    const cmap = {};
    copy.columns.forEach((c) => { cmap[c.id] = c.id = uid('c'); });
    remapConstraints(copy, cmap);
    D.tables.push(copy);
    sel = { type: 'table', ids: [id] };
  });
  if (point) requestAnimationFrame(() => {
    const cell = $('nodes').querySelector(`.erd-table[data-id="${CSS.escape(id)}"] [data-f^="t."]`);
    if (cell) inlineEdit(id, cell);
  });
}

// ------------------------------------------------------------------ clipboard
let CLIP = null, pasteCount = 0;
const CLIP_TAG = 'erd-studio-clip';
// another group's ERD in the class: look and comment, but no copies or exports
const noCopyWhyNow = () => (team.shared && team.noCopyWhy) || '';
const noCopyNote = () => `<p class="muted no-copy-note"><span class="material-icons">lock</span>${esc(noCopyWhyNow())}</p>`;
function noCopy() {
  const why = noCopyWhyNow();
  if (why) toast(why, 4000);
  return !!why;
}
function copySelection(cut = false) {
  if (noCopy()) return false;
  if (!sel.type || !sel.ids.length || ['rel', 'link', 'msg'].includes(sel.type)) { if (sel.type) toast('복사할 테이블·도형·메모를 먼저 선택하세요.'); return false; }
  const ids = new Set(sel.ids);
  const clip = { [CLIP_TAG]: 1, at: Date.now(), tables: [], relations: [], memos: [], domains: [], shapes: [], links: [], msgs: [] };
  if (sel.type === 'table') {
    clip.tables = D.tables.filter((t) => ids.has(t.id)).map((t) => JSON.parse(JSON.stringify(t)));
    clip.relations = D.relations.filter((r) => ids.has(r.from) && ids.has(r.to)).map((r) => JSON.parse(JSON.stringify(r)));
    const dids = new Set(clip.tables.flatMap((t) => t.columns.map((c) => c.domainId)).filter(Boolean));
    clip.domains = D.domains.filter((d) => dids.has(d.id));
  } else if (sel.type === 'shape') {
    Object.assign(clip, JSON.parse(JSON.stringify(shapeClip(ids))));
  } else {
    clip.memos = D.memos.filter((m) => ids.has(m.id)).map((m) => JSON.parse(JSON.stringify(m)));
  }
  CLIP = clip; pasteCount = 0;
  try { navigator.clipboard?.writeText(JSON.stringify(clip)).catch(() => {}); } catch { /* clipboard blocked */ }
  const n = clip.tables.length + clip.memos.length + clip.shapes.length;
  if (cut) { deleteSelection(true); toast(`${n}개를 잘라냈어요.`); }
  else toast(`${n}개를 복사했어요. Ctrl+V로 붙여 넣으세요.`);
  return true;
}
function shapeClip(ids) {
  return {
    shapes: D.shapes.filter((x) => ids.has(x.id)),
    links: D.links.filter((l) => ids.has(l.from) && ids.has(l.to)),
    msgs: D.msgs.filter((m) => ids.has(m.from) && ids.has(m.to)),
  };
}
function uniquePhysical(name) {
  const has = (x) => D.tables.some((t) => t.physical.toLowerCase() === x.toLowerCase());
  if (!has(name)) return name;
  let i = 1, n = `${name}_copy`;
  while (has(n)) n = `${name}_copy${++i}`;
  return n;
}
function pasteClip(clip, { dx, dy, before, label = 'Paste', note = (n) => `${n}개를 붙여 넣었어요.` } = {}) {
  if (!clip) return false;
  let ox, oy;
  if (dx === undefined) { pasteCount++; ox = oy = 30 * pasteCount; } else { ox = dx; oy = dy; }
  const map = {};
  const newT = [], newM = [], newS = [];
  mutate(label, () => {
    for (const d of clip.domains || []) if (!D.domains.some((x) => x.id === d.id)) D.domains.push(JSON.parse(JSON.stringify(d)));
    for (const t0 of clip.tables || []) {
      const t = JSON.parse(JSON.stringify(t0));
      map[t.id] = t.id = uid('t');
      t.x += ox; t.y += oy;
      const ph = uniquePhysical(t.physical);
      if (ph !== t.physical) { t.physical = ph; t.logical = `${t.logical} 복사`; }
      t.columns.forEach((c) => { map[c.id] = c.id = uid('c'); });
      remapConstraints(t, map);
      D.tables.push(t); newT.push(t.id);
    }
    for (const r0 of clip.relations || []) {
      if (!map[r0.from] || !map[r0.to]) continue;
      const r = JSON.parse(JSON.stringify(r0));
      r.id = uid('r'); r.from = map[r.from]; r.to = map[r.to]; delete r.name;
      r.cols = (r.cols || []).map((p) => ({ parent: map[p.parent] || p.parent, child: map[p.child] || p.child }));
      D.relations.push(r);
    }
    for (const m0 of clip.memos || []) {
      const m = JSON.parse(JSON.stringify(m0));
      m.id = uid('m'); m.x += ox; m.y += oy;
      D.memos.push(m); newM.push(m.id);
    }
    for (const s0 of clip.shapes || []) {
      const x = JSON.parse(JSON.stringify(s0));
      map[x.id] = x.id = uid('s'); x.x += ox; x.y += oy;
      D.shapes.push(x); newS.push(x.id);
    }
    for (const l0 of clip.links || []) if (map[l0.from] && map[l0.to]) D.links.push({ ...JSON.parse(JSON.stringify(l0)), id: uid('l'), from: map[l0.from], to: map[l0.to] });
    for (const m0 of clip.msgs || []) if (map[m0.from] && map[m0.to]) D.msgs.push({ ...JSON.parse(JSON.stringify(m0)), id: uid('g'), from: map[m0.from], to: map[m0.to] });
    sel = newT.length ? { type: 'table', ids: newT } : newS.length ? { type: 'shape', ids: newS } : newM.length ? { type: 'memo', ids: newM } : { type: null, ids: [] };
  }, before ? { before } : {});
  const n = newT.length + newM.length + newS.length;
  toast(note(n));
  return true;
}
function pasteText(text) {
  text = (text || '').trim();
  if (!text) return false;
  if (text.startsWith('{')) {
    try {
      const j = JSON.parse(text);
      if (j[CLIP_TAG]) {
        if (!CLIP || (j.at || 0) > (CLIP.at || 0)) { CLIP = j; pasteCount = 0; }
        return pasteClip(CLIP);
      }
    } catch { /* not ours */ }
    return false;
  }
  if (/create\s+table/i.test(text)) {
    const res = importSql(text);
    if (!res.tables.length) return false;
    const before = snap();
    applyImport(res, 'merge');
    commit(before, 'Paste SQL');
    renderAll();
    importReport(res, `붙여 넣은 SQL에서 테이블 ${res.tables.length}개를 추가했어요.`);
    return true;
  }
  return false;
}
function duplicateSelection() {
  if (!sel.type || ['rel', 'link', 'msg'].includes(sel.type) || !sel.ids.length) return;
  const keep = CLIP, kc = pasteCount;
  const ok = copySelectionQuiet();
  if (ok) { pasteCount = 0; pasteClip(ok); }
  CLIP = keep; pasteCount = kc;
}
function copySelectionQuiet() {
  const ids = new Set(sel.ids);
  if (sel.type === 'table') return { tables: D.tables.filter((t) => ids.has(t.id)), relations: D.relations.filter((r) => ids.has(r.from) && ids.has(r.to)), memos: [], domains: [] };
  if (sel.type === 'shape') return { tables: [], relations: [], memos: [], domains: [], ...shapeClip(ids) };
  return { tables: [], relations: [], memos: D.memos.filter((m) => ids.has(m.id)), domains: [] };
}

function gotoTable(id) {
  const r = rects[id];
  if (!r) return;
  centerOn(r.x + r.w / 2, r.y + r.h / 2);
  select('table', [id]);
  openPanelMobile();
}

// ------------------------------------------------------------------ dialogs
function modal(title, bodyHtml, { wide = false, sheet = false } = {}) {
  const root = $('modalRoot');
  root.innerHTML = `<div class="modal-back${sheet ? ' sheet-back' : ''}"><div class="modal${wide ? ' wide' : ''}${sheet ? ' sheet' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
  <header><h2>${esc(title)}</h2><button class="mini" data-close aria-label="닫기"><span class="material-icons">close</span></button></header>
  <div class="modal-body">${bodyHtml}</div></div></div>`;
  const back = root.querySelector('.modal-back');
  // close on the backdrop only when the press started there too: selecting text in a field and
  // letting go outside the dialog must not close it and lose what was typed
  let downOnBack = false;
  back.addEventListener('pointerdown', (e) => { downOnBack = e.target === back; });
  back.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]') || (e.target === back && downOnBack)) closeModal();
    downOnBack = false;
  });
  return root.querySelector('.modal-body');
}
function closeModal() { $('modalRoot').innerHTML = ''; renderAll(); }

// default domains this diagram does not have yet (matched by name)
function missingDefaults() {
  const have = new Set(D.domains.map((d) => String(d.name).toUpperCase()));
  const list = defaultDomains().filter((d) => !have.has(d.name));
  if (isOracle()) for (const x of list) { x.type = oracleType(x.type); x.def = oracleDef(x.def); }
  return list;
}
// Diagrams saved in this browser that have domains, for the domain dialog's import.
function domainSources() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('erd:list') || '[]'); } catch { /* storage off */ }
  const out = [];
  for (const x of list) {
    if (!x || x.id === D.id) continue;
    let d = null;
    try { d = JSON.parse(localStorage.getItem(`erd:d:${x.id}`) || 'null'); } catch { d = null; }
    const domains = Array.isArray(d?.domains) ? d.domains.filter((v) => v && v.name) : [];
    if (domains.length) out.push({ id: x.id, name: d.name || x.name || '이름 없음', domains });
  }
  return out;
}
function domainDialog() {
  let body0 = null;
  const draw = () => {
    const usage = (id) => D.tables.reduce((n, t) => n + t.columns.filter((c) => c.domainId === id).length, 0);
    const q = (body0?.querySelector('#domQ')?.value || '').trim().toLowerCase();
    return `<div class="opts"><input id="domQ" placeholder="도메인 검색" value="${esc(q)}" style="max-width:240px"></div><p class="muted">도메인은 다시 쓰는 데이터 타입입니다. 도메인을 쓰는 컬럼은 항상 그 타입을 따르므로, 여기서 바꾸면 모두 함께 바뀝니다.</p>
    <div class="dom-table"><div class="dom-row head"><span>도메인 이름</span><span>타입</span><span>기본값</span><span>설명</span><span>사용</span><span></span></div>
    ${D.domains.filter((d) => !q || `${d.name} ${d.type} ${d.comment}`.toLowerCase().includes(q)).map((d) => `<div class="dom-row" data-dom="${esc(d.id)}">
      <input data-f="name" value="${esc(d.name)}" aria-label="도메인 이름"><input data-f="type" value="${esc(d.type)}" list="typeList2" class="mono" aria-label="데이터 타입">
      <input data-f="def" value="${esc(d.def)}" class="mono" aria-label="기본값"><input data-f="comment" value="${esc(d.comment)}" aria-label="설명">
      <span class="used">${usage(d.id)}</span><button class="mini danger" data-del="${esc(d.id)}" title="도메인 삭제"><span class="material-icons">delete_outline</span></button></div>`).join('') || '<p class="muted">아직 도메인이 없습니다.</p>'}
    </div>
    <datalist id="typeList2">${typeList().map((x) => `<option value="${x}">`).join('')}</datalist>
    <div class="row-btns"><button class="btn" data-add><span class="material-icons">add</span>도메인 추가</button><button class="btn" data-imp-open><span class="material-icons">move_to_inbox</span>다른 다이어그램에서 가져오기</button>${missingDefaults().length ? `<button class="btn" data-defaults title="${esc(missingDefaults().map((x) => `${x.name} ${x.type}`).join(', '))}"><span class="material-icons">playlist_add</span>기본 도메인 넣기 (${missingDefaults().length}개)</button>` : ''}<button class="btn primary" data-close>닫기</button></div>`;
  };
  const pickerHtml = () => {
    const src = domainSources();
    return src.length
      ? `<div class="opts dom-imp"><label>가져올 다이어그램 <select id="domSrc">${src.map((x) => `<option value="${esc(x.id)}">${esc(x.name)} (도메인 ${x.domains.length}개)</option>`).join('')}</select></label><button class="btn primary" data-imp>가져오기</button></div><p class="muted">이름이 같은 도메인은 건너뜁니다.</p>`
      : '<p class="muted dom-imp">이 브라우저에 도메인이 있는 다른 다이어그램이 없습니다.</p>';
  };
  const body = modal('도메인', draw(), { wide: true, sheet: true });
  body0 = body;
  body.addEventListener('input', (e) => {
    if (e.target.id !== 'domQ') return;
    const pos = e.target.selectionStart;
    body.innerHTML = draw();
    const qi = body.querySelector('#domQ'); qi.focus(); qi.setSelectionRange(pos, pos);
  });
  let before = null;
  body.addEventListener('focusin', () => { before = snap(); });
  body.addEventListener('change', (e) => {
    const row = e.target.closest('[data-dom]');
    if (!row) return;
    const d = D.domains.find((x) => x.id === row.dataset.dom);
    d[e.target.dataset.f] = e.target.value;
    if (e.target.dataset.f === 'type') D.tables.forEach((t) => t.columns.forEach((c) => { if (c.domainId === d.id) c.type = d.type; }));
    normalize();
    commit(before ?? snap(), 'Edit domain');
    before = snap();
    renderCanvas();
  });
  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-imp-open]')) {
      body.querySelector('.dom-imp-box')?.remove();
      body.insertAdjacentHTML('beforeend', `<div class="dom-imp-box">${pickerHtml()}</div>`);
      return;
    }
    if (e.target.closest('[data-imp]')) {
      const src = domainSources().find((x) => x.id === body.querySelector('#domSrc')?.value);
      if (!src) return;
      if (editLock) { lockedToast(); return; }
      const b = snap();
      const have = new Set(D.domains.map((d) => (d.name || '').trim().toLowerCase()));
      const add = [];
      for (const d of src.domains) {
        const key = (d.name || '').trim().toLowerCase();
        if (!key || have.has(key)) continue;
        have.add(key);
        add.push({ id: uid('d'), name: d.name, type: d.type || '', def: d.def || '', comment: d.comment || '' });
      }
      D.domains.push(...add);
      commit(b, 'Import domains');
      body.innerHTML = draw();
      toast(add.length ? `${src.name}에서 도메인 ${add.length}개를 가져왔어요.${src.domains.length > add.length ? ` 이름이 같은 ${src.domains.length - add.length}개는 건너뛰었어요.` : ''}` : '새로 가져올 도메인이 없어요. 이름이 모두 이미 있습니다.');
      return;
    }
    if (e.target.closest('[data-defaults]')) {
      const b = snap();
      const ids = new Set(D.domains.map((d) => d.id));
      const add = missingDefaults().map((d) => (ids.has(d.id) ? { ...d, id: uid('d') } : d));
      D.domains.push(...add);
      commit(b, 'Add default domains');
      body.innerHTML = draw();
      toast(`기본 도메인 ${add.length}개를 넣었어요. 필요 없는 것은 지워도 됩니다.`);
      return;
    }
    if (e.target.closest('[data-add]')) {
      const b = snap();
      D.domains.push({ id: uid('d'), name: `DOMAIN_${D.domains.length + 1}`, type: isOracle() ? 'VARCHAR2(100)' : 'VARCHAR(100)', def: '', comment: '' });
      commit(b, 'Add domain');
      body.innerHTML = draw();
      body.querySelector('.dom-row:last-of-type input')?.focus();
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const b = snap();
      const id = del.dataset.del;
      D.tables.forEach((t) => t.columns.forEach((c) => { if (c.domainId === id) c.domainId = ''; }));
      D.domains = D.domains.filter((x) => x.id !== id);
      commit(b, 'Delete domain');
      body.innerHTML = draw();
      renderCanvas();
    }
  });
}

let DL = null;
function download(name, data) {
  if (!DL) { toast('이 화면에서는 다운로드를 쓸 수 없습니다. 복사를 이용하세요.'); return Promise.resolve(false); }
  return DL.save({ filename: name, data }).then(() => true).catch((e) => { toast(e?.code === 'declined' ? '다운로드가 취소되었습니다.' : '다운로드하지 못했습니다.'); return false; });
}
const fileBase = () => (D.name || 'diagram').replace(/[^\w가-힣-]+/g, '_');

function diagramBox() {
  const xs = [];
  for (const r of Object.values(rects)) xs.push([r.x, r.y, r.x + r.w, r.y + r.h]);
  $('nodes').querySelectorAll('.erd-memo').forEach((el) => { const x = parseFloat(el.style.left), y = parseFloat(el.style.top); xs.push([x, y, x + el.offsetWidth, y + el.offsetHeight]); });
  if (!xs.length) return { x: 0, y: 0, w: 400, h: 300 };
  const pad = 40;
  const x0 = Math.min(...xs.map((v) => v[0])) - pad, y0 = Math.min(...xs.map((v) => v[1])) - pad;
  const x1 = Math.max(...xs.map((v) => v[2])) + pad, y1 = Math.max(...xs.map((v) => v[3])) + pad;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
async function exportPng(scale = 2) {
  const keep = sel;
  sel = { type: null, ids: [] };
  renderCanvas();
  try {
    const blob = await diagramPng($('world'), diagramBox(), { bg: canvasBg(), scale });
    return blob;
  } finally { sel = keep; renderCanvas(); }
}

const DIALECTS = [['mysql', 'MySQL / MariaDB'], ['postgresql', 'PostgreSQL'], ['oracle', 'Oracle'], ['mssql', 'SQL Server (MSSQL)'], ['sqlite', 'SQLite']];
function exportDialog(tab = 'sql') {
  if (noCopy()) return;
  const hasTables = D.tables.length > 0;
  const body = modal('내보내기', `
  <div class="tabs"><button data-tab="sql">SQL DDL</button><button data-tab="ts">TypeScript</button><button data-tab="mongo">MongoDB</button><button data-tab="img">이미지 (PNG)</button><button data-tab="xls">엑셀 (.xlsx)</button><button data-tab="docs">정의서·문서</button><button data-tab="json">백업 (JSON)</button></div>
  <div data-pane="sql">
    <div class="opts">
      <label>데이터베이스 <select id="exDialect">${DIALECTS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
      <label class="chk"><input type="checkbox" id="exPk" checked> PK 제약조건 이름 붙이기</label>
      <label class="chk"><input type="checkbox" id="exFk" checked> FK 제약조건</label>
      <label class="chk"><input type="checkbox" id="exFkNon" checked> 비식별 관계 FK 포함</label>
      <label class="chk"><input type="checkbox" id="exOnly"${sel.type === 'table' && sel.ids.length ? '' : ' disabled'}> 선택한 테이블만${sel.type === 'table' && sel.ids.length ? ` (${sel.ids.length}개)` : ''}</label>
      <label class="chk"><input type="checkbox" id="exDrop"> DROP TABLE 먼저</label>
      <label class="chk"><input type="checkbox" id="exComments" checked> 주석</label>
      <label class="chk"><input type="checkbox" id="exLogical" checked> 주석이 비면 논리명 사용</label>
    </div>
    <details class="ex-check" id="exCheck"></details>
    <textarea id="exOut" class="code" spellcheck="false" readonly></textarea>
    <div class="row-btns"><button class="btn" id="exCopy"><span class="material-icons">content_copy</span>복사</button>${DL ? '<button class="btn primary" id="exSave"><span class="material-icons">download</span>.sql 다운로드 (zip)</button>' : ''}</div>
  </div>
  <div data-pane="ts" hidden>
    <p class="muted">테이블마다 TypeScript interface를 만듭니다. NOT NULL이 아닌 컬럼은 선택 속성(<code>?</code>)과 <code>| null</code>이 됩니다.</p>
    <textarea id="exTs" class="code" spellcheck="false" readonly></textarea>
    <div class="row-btns"><button class="btn primary" id="exTsCopy"><span class="material-icons">content_copy</span>복사</button>${DL ? '<button class="btn" id="exTsDl"><span class="material-icons">download</span>.ts 다운로드 (zip)</button>' : ''}</div>
  </div>
  <div data-pane="mongo" hidden>
    <p class="muted">테이블마다 컬렉션 하나를 만듭니다. 관계는 기본으로 참조(외래키 필드 + 인덱스)가 되고, 관계 속성에서 <b>내장</b>으로 바꾸면 자식 테이블이 부모 문서 안에 배열(…많음) 또는 하위 문서(…하나)로 들어갑니다.</p>
    <div class="opts">
      <label>형식 <select id="exMgFmt"><option value="shell">$jsonSchema (mongosh 스크립트)</option><option value="mongoose">Mongoose 스키마</option><option value="example">문서 모양 예시</option></select></label>
      <label class="chk"><input type="checkbox" id="exMgId" checked> 단일 PK를 _id로</label>
      <label class="chk"><input type="checkbox" id="exMgIdx" checked> 참조 필드 인덱스</label>
      <label class="chk"><input type="checkbox" id="exMgCmt" checked> 설명(논리명·주석)</label>
      <label class="chk"><input type="checkbox" id="exMgOnly"${sel.type === 'table' && sel.ids.length ? '' : ' disabled'}> 선택한 테이블만</label>
    </div>
    <textarea id="exMg" class="code" spellcheck="false" readonly></textarea>
    <div class="row-btns"><button class="btn primary" id="exMgCopy"><span class="material-icons">content_copy</span>복사</button>${DL ? '<button class="btn" id="exMgDl"><span class="material-icons">download</span>다운로드 (zip)</button>' : ''}</div>
  </div>
  <div data-pane="img" hidden>
    <p class="muted">다이어그램 전체를 PNG 이미지로 저장합니다. 선택 표시와 핸들은 빠집니다.</p>
    <div class="opts"><label>배율 <select id="exScale"><option value="1">1x</option><option value="2" selected>2x (선명)</option><option value="3">3x</option></select></label></div>
    <div class="png-prev" id="exPrev"><span class="muted">미리보기를 만드는 중…</span></div>
    <div class="row-btns">${DL ? '<button class="btn primary" id="exPng"><span class="material-icons">image</span>PNG 다운로드</button>' : '<span class="muted">이 화면에서는 다운로드를 쓸 수 없습니다.</span>'}</div>
  </div>
  <div data-pane="xls" hidden>
    <p class="muted">테이블 목록, 테이블 정의서, 관계, 컬럼 정의서, 데이터 사전, 제약조건, 인덱스를 시트로 나눈 엑셀 파일입니다.${hasTables ? '' : ' 지금 다이어그램에는 테이블이 없습니다.'}</p>
    <div class="row-btns">${DL ? '<button class="btn primary" id="exXls"><span class="material-icons">table_view</span>.xlsx 다운로드</button>' : '<span class="muted">이 화면에서는 다운로드를 쓸 수 없습니다.</span>'}</div>
  </div>
  <div data-pane="docs" hidden>
    <p class="muted">설계 문서를 골라서 만들어요. PDF는 인쇄 창에서 "PDF로 저장"을 고르세요. Word 파일은 HTML 형식(.doc)이라 Word에서 바로 열려요.</p>
    <div class="doc-parts">${DOC_PARTS.map(([k, n]) => `<label class="chk"><input type="checkbox" data-doc="${k}" checked> ${n}</label>`).join('')}<label class="chk"><input type="checkbox" id="docImg" checked> ERD 그림 넣기 (PDF·Word)</label></div>
    <div class="row-btns">
      <button class="btn" id="docMd"><span class="material-icons">description</span>Markdown</button>
      <button class="btn" id="docCsv"><span class="material-icons">table_rows</span>CSV</button>
      <button class="btn" id="docDoc"><span class="material-icons">article</span>Word (.doc)</button>
      <button class="btn primary" id="docPdf"><span class="material-icons">print</span>PDF (인쇄)</button>
    </div>
  </div>
  <div data-pane="json" hidden>
    <p class="muted">다이어그램 전체(테이블, 관계, 메모, 도메인, 도형, 위치)를 JSON으로 보관합니다. 가져오기에 붙여 넣으면 그대로 복원됩니다.</p>
    <textarea id="exJsonOut" class="code" spellcheck="false" readonly></textarea>
    <div class="row-btns"><button class="btn primary" id="exJson"><span class="material-icons">content_copy</span>백업 복사</button>${DL ? '<button class="btn" id="exJsonDl"><span class="material-icons">download</span>.json 다운로드</button>' : ''}</div>
  </div>`, { wide: true, sheet: true });
  const sel1 = body.querySelector('#exDialect');
  sel1.value = D.settings.dialect || 'mysql';
  const gen = () => {
    body.querySelector('#exOut').value = exportSql(D, sel1.value, {
      drop: body.querySelector('#exDrop').checked,
      pkConstraint: body.querySelector('#exPk').checked,
      fk: body.querySelector('#exFk').checked,
      fkNon: body.querySelector('#exFkNon').checked,
      only: body.querySelector('#exOnly').checked && sel.type === 'table' ? new Set(sel.ids) : null,
      comments: body.querySelector('#exComments').checked,
      logicalAsComment: body.querySelector('#exLogical').checked,
    });
    // would it run? checked on the whole diagram for the chosen DBMS
    const list = checkSchema(D, sel1.value);
    const n = checkSummary(list);
    const box = body.querySelector('#exCheck');
    const lv = { error: ['오류', 'error'], warn: ['경고', 'warning'], info: ['참고', 'info'] };
    box.className = `ex-check ${n.errors ? 'bad' : n.warnings ? 'warn' : 'ok'}`;
    box.open = n.errors > 0;
    box.innerHTML = `<summary><span class="material-icons">${n.errors ? 'error' : n.warnings ? 'warning' : 'check_circle'}</span>
      <b>${n.errors ? `실행하면 막힐 곳 ${n.errors}개` : '실행을 막는 문제 없음'}</b>
      <small>오류 ${n.errors} · 경고 ${n.warnings} · 참고 ${n.notes}${list.length ? ' — 눌러서 보기' : ''}</small></summary>
      ${list.length ? `<ul>${list.map((x) => `<li class="${x.level}"><span class="material-icons">${lv[x.level][1]}</span><span>${x.table ? `<b class="mono">${esc(x.table)}${x.column ? '.' + esc(x.column) : ''}</b> ` : ''}${esc(x.message)}</span></li>`).join('')}</ul>` : ''}
      <p class="muted">SQL 문법과 이름을 미리 따져 본 정적 검사예요. 실제 데이터베이스에서 실행한 결과는 아니에요.</p>`;
  };
  gen();
  body.querySelector('#exTs').value = typescript(D);
  const mgFmt = body.querySelector('#exMgFmt');
  mgFmt.value = D.settings.mongoFormat || 'shell';
  const genMongo = () => {
    const o = {
      idFromPk: body.querySelector('#exMgId').checked,
      refIndexes: body.querySelector('#exMgIdx').checked,
      comments: body.querySelector('#exMgCmt').checked,
      only: body.querySelector('#exMgOnly').checked && sel.type === 'table' ? new Set(sel.ids) : null,
    };
    body.querySelector('#exMg').value = mgFmt.value === 'mongoose' ? mongoose(D, o) : mgFmt.value === 'example' ? mongoExamples(D, o) : mongoShell(D, o);
    body.querySelector('#exMgIdx').disabled = mgFmt.value === 'example';
  };
  genMongo();
  body.addEventListener('change', (e) => {
    if (e.target === sel1) { D.settings.dialect = sel1.value; save(); }
    if (e.target === mgFmt) { D.settings.mongoFormat = mgFmt.value; save(); }
    if (e.target.id?.startsWith('exMg')) { genMongo(); return; }
    if (e.target.id === 'exScale') return;
    gen();
  });
  let prevDone = false;
  const showTab = (t) => {
    body.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === t));
    body.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== t; });
    if (t === 'img' && !prevDone) {
      prevDone = true;
      exportPng(1).then((b) => { const u = URL.createObjectURL(b); body.querySelector('#exPrev').innerHTML = `<img src="${u}" alt="다이어그램 미리보기">`; })
        .catch((err) => { console.warn('png preview', err); body.querySelector('#exPrev').innerHTML = '<span class="muted">미리보기를 만들지 못했습니다.</span>'; });
    }
  };
  body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  showTab(tab);
  const copy = async (ta, msg) => {
    try { await navigator.clipboard.writeText(ta.value); toast(msg); } catch { ta.select(); document.execCommand('copy'); toast(msg); }
  };
  body.querySelector('#exCopy').addEventListener('click', () => copy(body.querySelector('#exOut'), 'SQL을 복사했습니다.'));
  body.querySelector('#exMgCopy').addEventListener('click', () => copy(body.querySelector('#exMg'), 'MongoDB 코드를 복사했습니다.'));
  body.querySelector('#exMgDl')?.addEventListener('click', () => {
    const f = mgFmt.value, ext = f === 'example' ? 'json' : 'js';
    const nm = `${fileBase()}_${f === 'mongoose' ? 'mongoose_models' : f === 'example' ? 'mongo_examples' : 'mongo_schema'}`;
    download(`${nm}.zip`, zip([{ name: `${nm}.${ext}`, data: body.querySelector('#exMg').value }]));
  });
  body.querySelector('#exTsCopy').addEventListener('click', () => copy(body.querySelector('#exTs'), 'TypeScript를 복사했습니다.'));
  // .sql and .ts are not downloadable file types here, so they travel inside a .zip
  body.querySelector('#exSave')?.addEventListener('click', () => download(`${fileBase()}_${sel1.value}.zip`, zip([{ name: `${fileBase()}_${sel1.value}.sql`, data: body.querySelector('#exOut').value }])));
  body.querySelector('#exTsDl')?.addEventListener('click', () => download(`${fileBase()}_types.zip`, zip([{ name: `${fileBase()}.ts`, data: body.querySelector('#exTs').value }])));
  const docParts = () => [...body.querySelectorAll('[data-doc]:checked')].map((x) => x.dataset.doc);
  const docImage = async () => {
    if (!body.querySelector('#docImg').checked || !D.tables.length) return '';
    try { const b = await exportPng(1.5); return await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(b); }); } catch { return ''; }
  };
  body.querySelector('#docMd').addEventListener('click', () => download(`${fileBase()}_설계서.zip`, zip([{ name: `${fileBase()}_설계서.md`, data: docsMarkdown(D, docParts()) }])));
  body.querySelector('#docCsv').addEventListener('click', () => download(`${fileBase()}_정의서_csv.zip`, zip(docsCsv(D, docParts()))));
  body.querySelector('#docDoc').addEventListener('click', async () => download(`${fileBase()}_설계서.zip`, zip([{ name: `${fileBase()}_설계서.doc`, data: docsHtml(D, docParts(), { image: await docImage() }) }])));
  body.querySelector('#docPdf').addEventListener('click', async () => {
    const html = docsHtml(D, docParts(), { image: await docImage() });
    const w = window.open('', '_blank');
    if (!w) { toast('새 창이 막혀 있어요. 팝업을 허용하거나 Word·Markdown으로 받으세요.', 4000); return; }
    w.document.open(); w.document.write(html); w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch { /* the reader prints */ } }, 400);
  });
  body.querySelector('#exXls')?.addEventListener('click', () => download(`${fileBase()}_테이블정의서.xlsx`, tableWorkbook(D)));
  body.querySelector('#exPng')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const blob = await exportPng(Number(body.querySelector('#exScale').value));
      await download(`${fileBase()}.png`, blob);
    } catch { toast('이미지를 만들지 못했습니다.'); } finally { btn.disabled = false; }
  });
  const jt = body.querySelector('#exJsonOut');
  jt.value = JSON.stringify({ format: 'erd-diagram', version: 1, diagram: D }, null, 2);
  body.querySelector('#exJsonDl')?.addEventListener('click', () => download(`${fileBase()}.json`, jt.value));
  body.querySelector('#exJson').addEventListener('click', () => copy(jt, '백업을 복사했습니다.'));
}

function importDialog() {
  const body = modal('가져오기', `
  <p class="muted">CREATE TABLE 문(MySQL, PostgreSQL, Oracle, SQL Server, SQLite)을 붙여 넣거나 .sql / .json 백업 파일을 여세요. 외래키는 관계가 되고, 주석(COMMENT)은 설명 칸에 들어갑니다. 논리명은 물리명과 같게 시작해요.</p>
  <textarea id="imIn" class="code" spellcheck="false" placeholder="CREATE TABLE member (\n  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n  name VARCHAR(50) NOT NULL COMMENT '이름'\n);"></textarea>
  <div class="opts">
    <label class="btn file"><span class="material-icons">folder_open</span>파일 열기<input type="file" id="imFile" accept=".sql,.txt,.json,.ddl" hidden></label>
    <label class="chk"><input type="radio" name="immode" value="merge" checked> 지금 다이어그램에 추가</label>
    <label class="chk"><input type="radio" name="immode" value="replace"> 지금 다이어그램을 바꾸기</label>
    <label class="chk"><input type="checkbox" id="imLogical"${commentAsLogical() ? ' checked' : ''}> 주석을 논리명으로 쓰기</label>
  </div>
  <div class="row-btns"><button class="btn" data-close>취소</button><button class="btn primary" id="imGo"><span class="material-icons">move_to_inbox</span>가져오기</button></div>`, { wide: true, sheet: true });
  body.querySelector('#imFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) body.querySelector('#imIn').value = await f.text();
  });
  body.querySelector('#imGo').addEventListener('click', () => {
    const text = body.querySelector('#imIn').value.trim();
    if (!text) { toast('먼저 SQL을 붙여 넣으세요.'); return; }
    const mode = body.querySelector('input[name=immode]:checked').value;
    try { localStorage.setItem('erd:importLogical', body.querySelector('#imLogical').checked ? '1' : '0'); } catch { /* storage off */ }
    if (text.startsWith('{')) {
      try {
        const j = JSON.parse(text);
        const d = j.diagram || j;
        if (!Array.isArray(d.tables)) throw new Error('no tables');
        const before = snap();
        if (mode === 'replace') { D = ensureShape({ ...d, id: DIAGRAM_ID }); delete D.viewport; }
        else mergeDiagram(d);
        normalize(); commit(before, 'Import JSON');
        closeModal(); fit(); toast(`테이블 ${d.tables.length}개를 가져왔어요.`);
      } catch { toast('다이어그램 백업 파일이 아니에요.'); }
      return;
    }
    const res = importSql(text);
    if (!res.tables.length) { toast('CREATE TABLE 문을 찾지 못했어요.'); return; }
    const before = snap();
    applyImport(res, mode);
    commit(before, 'Import SQL');
    closeModal();
    fit();
    importReport(res, `테이블 ${res.tables.length}개, 관계 ${res.fks.length}개를 가져왔어요.`);
  });
}

// what an SQL import brought in, and what it had to leave out and why
function importReport(res, head) {
  const n = (k) => res.tables.reduce((a, t) => a + (t[k]?.length || 0), 0);
  const extra = [['CHECK', n('checks')], ['UNIQUE', n('uniques')], ['인덱스', n('indexes')]].filter(([, c]) => c).map(([l, c]) => `${l} ${c}`).join(', ');
  const msg = `${head}${extra ? ` (${extra} 포함)` : ''}`;
  if (!res.warnings.length) { toast(msg, 3500); return; }
  modal('SQL 가져오기 결과', `<p>${esc(msg)}</p>
    <p><b>가져오지 못한 것 ${res.warnings.length}개</b> — ERD에 담을 수 없는 문장이라 뺐어요. 원본 SQL에서 따로 관리하세요.</p>
    <ul class="import-skip">${res.warnings.map((w) => `<li class="mono">${esc(w)}</li>`).join('')}</ul>
    <div class="row-btns"><button class="btn primary" data-close>확인</button></div>`);
}

function mergeDiagram(d) {
  const idMap = {};
  const offY = Object.values(rects).reduce((m, r) => Math.max(m, r.y + r.h), 0) + 80;
  for (const t of d.tables) {
    const nt = JSON.parse(JSON.stringify(t));
    idMap[t.id] = nt.id = uid('t');
    nt.y += offY;
    nt.columns.forEach((c) => { idMap[c.id] = c.id = uid('c'); });
    remapConstraints(nt, idMap);
    D.tables.push(nt);
  }
  for (const dm of d.domains || []) if (!D.domains.some((x) => x.id === dm.id)) D.domains.push(dm);
  for (const r of d.relations || []) {
    D.relations.push({ ...r, name: undefined, id: uid('r'), from: idMap[r.from], to: idMap[r.to], cols: r.cols.map((p) => ({ parent: idMap[p.parent], child: idMap[p.child] })) });
  }
  for (const m of d.memos || []) D.memos.push({ ...m, id: uid('m'), y: m.y + offY });
}

// comments become the logical name only when asked; by default the logical name starts as the physical one
function commentAsLogical() {
  try { return localStorage.getItem('erd:importLogical') === '1'; } catch { return false; }
}
// rough rendered height of a table before it is drawn, for laying imports out without overlap
const importHeight = (n) => 44 + Math.max(1, n) * 22;

function applyImport(res, mode) {
  const wasEmpty = mode === 'replace' || !D.tables.length;
  if (mode === 'replace') { D.tables = []; D.relations = []; D.memos = []; }
  if (wasEmpty && res.dialect) D.settings.dialect = res.dialect;
  const asLogical = commentAsLogical();
  let startY = mode === 'replace' ? 40 : Object.values(rects).reduce((m, r) => Math.max(m, r.y + r.h), 0) + 80;
  const created = {};
  const kept = new Set();
  const perRow = Math.max(3, Math.ceil(Math.sqrt(res.tables.length)));
  res.tables.forEach((it, i) => {
    let name = it.physical;
    const existing = D.tables.find((t) => t.physical.toLowerCase() === name.toLowerCase());
    if (existing && mode === 'merge') {
      D.tables = D.tables.filter((t) => t !== existing);
      D.relations = D.relations.filter((r) => r.from !== existing.id && r.to !== existing.id);
    }
    const t = {
      id: uid('t'), logical: (asLogical && it.logical) || name, physical: name, comment: it.comment || '', color: 'default',
      x: 40 + (i % perRow) * 380, y: startY + Math.floor(i / perRow) * 260,
      columns: it.columns.map((c) => ({ id: uid('c'), domainId: '', ...c, logical: (asLogical && c.logical) || c.physical })),
    };
    attachImported(t, it);
    if (existing && mode === 'merge') { t.x = existing.x; t.y = existing.y; t.color = existing.color; kept.add(t); }
    D.tables.push(t);
    created[name.toLowerCase()] = t;
  });
  const findT = (n) => created[n.toLowerCase()] || D.tables.find((t) => t.physical.toLowerCase() === n.toLowerCase());
  const identFk = new Map();
  for (const fk of res.fks) {
    const parent = findT(fk.parent);
    const child = findT(fk.child);
    if (!parent || !child) continue;
    const pcols = fk.pcols ? fk.pcols.map((n) => parent.columns.find((c) => c.physical.toLowerCase() === n.toLowerCase())) : parent.columns.filter((c) => c.pk);
    const ccols = fk.cols.map((n) => child.columns.find((c) => c.physical.toLowerCase() === n.toLowerCase()));
    if (pcols.some((x) => !x) || ccols.some((x) => !x) || !pcols.length) continue;
    pcols.forEach((pc) => { if (!pc.pk) pc.pk = true; });
    // like drawing it by hand: a key column inherited into the child's key makes it identifying, and every
    // imported relation starts as zero-or-many (1:1 or UNIQUE included), to be changed afterwards if wanted
    const identifying = parent !== child && ccols.every((c) => c.pk);
    if (identifying) identFk.set(child, [...(identFk.get(child) || []), ...ccols]);
    D.relations.push({ id: uid('r'), from: parent.id, to: child.id, card: 'z-n', identifying, ...(importedFkName(fk, res.fks) ? { name: importedFkName(fk, res.fks) } : {}), cols: pcols.map((pc, i) => ({ parent: pc.id, child: ccols[i].id })) });
  }
  // inherited key columns go after the child's own key columns
  for (const [t, fkCols] of identFk) {
    const own = t.columns.filter((c) => c.pk && !fkCols.includes(c));
    const inherited = t.columns.filter((c) => c.pk && fkCols.includes(c));
    t.columns = [...own, ...inherited, ...t.columns.filter((c) => !c.pk)];
  }
  normalize();
  packImported(res.tables.map((it) => created[it.physical.toLowerCase()]).filter((t) => t && !kept.has(t)), perRow, startY);
}

// lay freshly imported tables out on a grid by their drawn size, so long tables never cover the next row
function packImported(list, perRow, startY) {
  if (!list.length || !$('canvas')) return;
  renderCanvas();
  const size = (t) => rects[t.id] || { w: 300, h: importHeight(t.columns.length) };
  const colW = [], rowH = [];
  list.forEach((t, i) => {
    const { w, h } = size(t);
    colW[i % perRow] = Math.max(colW[i % perRow] || 0, w);
    rowH[Math.floor(i / perRow)] = Math.max(rowH[Math.floor(i / perRow)] || 0, h);
  });
  const GAP = 60;
  list.forEach((t, i) => {
    const c = i % perRow, r = Math.floor(i / perRow);
    t.x = 40 + colW.slice(0, c).reduce((a, b) => a + b + GAP, 0);
    t.y = startY + rowH.slice(0, r).reduce((a, b) => a + b + GAP, 0);
  });
}

// a small JPEG (cover-cropped to 320x200) for gallery cards
function thumbFrom(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const W = 320, H = 200, c = document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.fillStyle = canvasBg(); g.fillRect(0, 0, W, H);
      const k = Math.max(W / img.width, H / img.height);
      const w = img.width * k, h = img.height * k;
      g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = rej;
    img.src = url;
  });
}
function settingsDialog() {
  const show = showOf(D);
  const chip = (group, v, label, on) => `<button type="button" class="chip${on ? ' on' : ''}" data-g="${group}" data-v="${v}">${label}</button>`;
  const body = modal('ERD 설정', `
  <div class="st-grid">
    <section class="st-card"><h4>기본 정보</h4>
      <label class="field">제목 <input id="stName" value="${esc(D.name || '')}"></label>
      <label class="field">설명 <textarea id="stDesc" rows="3" placeholder="이 다이어그램에 대한 설명">${esc(D.description || '')}</textarea></label>
      <label class="field">태그 <input id="stTags" value="${esc((D.tags || []).join(', '))}" placeholder="쉼표로 구분 (예: 쇼핑몰, 과제)"></label>
      <label class="field">내보내기 기본 데이터베이스 <select id="stDialect">${DIALECTS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
    </section>
    <section class="st-card"><h4>썸네일 이미지</h4>
      <div class="st-thumb" id="stThumb">${D.thumb ? `<img src="${esc(D.thumb)}" alt="썸네일">` : '<span class="material-icons">image_not_supported</span><span>이미지 없음</span>'}</div>
      <div class="row-btns"><label class="btn file"><span class="material-icons">upload</span>이미지 올리기<input type="file" id="stThumbFile" accept="image/*" hidden></label><button class="btn" id="stShot" type="button"><span class="material-icons">photo_camera</span>지금 화면 찍기</button><button class="btn" id="stThumbDel" type="button" title="썸네일 지우기"><span class="material-icons">delete_outline</span></button></div>
      <p class="muted">팀 목록(갤러리)에 카드 미리보기로 보입니다.</p>
    </section>
    <section class="st-card"><h4>공개 범위</h4>
      <div class="chips">${chip('share', 'private', '비공개', !team.shared)}${chip('share', 'team', '팀 공유', !!team.shared)}</div>
      <p class="muted" id="stShareNote">${team.shared ? `팀 <b>${esc(team.label())}</b>에 공유 중입니다. 같은 팀 이름을 쓰는 사람이 열고 함께 편집합니다.` : '이 브라우저에만 저장되어 다른 사람은 볼 수 없습니다.'}${window.ACADEMY ? ' 팀 공유는 지금 내 조에 올리는 것과 같습니다.' : ''}</p>
    </section>
    <section class="st-card"><h4>보기</h4>
      <p class="st-l">시작 보기 모드</p>
      <div class="chips">${chip('view', 'both', '논리 + 물리', (D.view || 'both') === 'both')}${chip('view', 'logical', '논리', D.view === 'logical')}${chip('view', 'physical', '물리', D.view === 'physical')}</div>
      <p class="st-l">컬럼에 표시할 항목</p>
      <div class="chips">${chip('show', 'domain', '도메인', show.domain)}${chip('show', 'type', '타입', show.type)}${chip('show', 'nn', 'NULL 허용', show.nn)}${chip('show', 'def', '기본값', show.def)}${chip('show', 'cmt', '설명', show.cmt)}</div>
      <h4 style="margin-top:16px">캔버스</h4>
      <p class="st-l">테마</p>
      <div class="chips">${chip('theme', 'dark', '● 다크', D.settings.theme !== 'light')}${chip('theme', 'light', '○ 화이트', D.settings.theme === 'light')}</div>
      <label class="chk"><input type="checkbox" id="stGrid"${D.settings.grid ? ' checked' : ''}> 캔버스에 격자 표시</label>
      <label class="chk"><input type="checkbox" id="stSnap"${D.settings.snap ? ' checked' : ''}> 이동할 때 10px 격자에 맞추기</label>
      <p class="st-l">캔버스 크기 (비우면 제한 없음)</p>
      <div class="st-size"><input id="stCw" type="number" min="800" max="50000" step="100" placeholder="가로" value="${D.settings.canvas?.w || ''}"><span>×</span><input id="stCh" type="number" min="600" max="50000" step="100" placeholder="세로" value="${D.settings.canvas?.h || ''}"></div>
      <p class="muted">크기를 정하면 경계선이 보이고, 옮길 때 그 안에서만 움직입니다. 줄여도 바깥에 있던 것의 위치는 그대로 보관됩니다.</p>
    </section>
  </div>
  <p class="muted">이 다이어그램 id: <span class="mono">${esc(DIAGRAM_ID)}</span></p>
  <div class="row-btns">
    <button class="btn" id="stCmt2Log" title="주석이 있는 컬럼의 논리명을 그 주석으로 바꿉니다"><span class="material-icons">subtitles</span>모든 테이블의 주석을 논리명으로</button>
    <button class="btn" id="stFkSync" title="외래키 컬럼의 논리명과 타입을 참조하는 PK에 맞춥니다"><span class="material-icons">sync_alt</span>참조키 맞추기</button>
    ${getSample(DIAGRAM_ID) ? '<button class="btn" id="stReset"><span class="material-icons">restart_alt</span>예제로 되돌리기</button>' : ''}
    ${team.shared ? '' : '<button class="btn danger" id="stDelete"><span class="material-icons">delete_outline</span>이 브라우저에서 삭제</button>'}
    <button class="btn" data-close><span class="material-icons">close</span>취소</button>
    <button class="btn primary" id="stSave"><span class="material-icons">check</span>저장</button>
  </div>`, { wide: true });
  body.querySelector('#stDialect').value = D.settings.dialect || 'mysql';
  let newThumb;
  const showThumb = (u) => { newThumb = u; body.querySelector('#stThumb').innerHTML = u ? `<img src="${esc(u)}" alt="썸네일">` : '<span class="material-icons">image_not_supported</span><span>이미지 없음</span>'; };
  body.querySelector('#stThumbFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { showThumb(await thumbFrom(URL.createObjectURL(f))); } catch { toast('이미지를 읽지 못했어요.'); }
  });
  body.querySelector('#stShot').addEventListener('click', async () => {
    const b = body.querySelector('#stShot'); b.disabled = true;
    try { const blob = await exportPng(0.6); showThumb(await thumbFrom(URL.createObjectURL(blob))); } catch { toast('화면을 찍지 못했어요.'); }
    b.disabled = false;
  });
  body.querySelector('#stThumbDel').addEventListener('click', () => showThumb(''));
  body.addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    if (c.dataset.g === 'show') c.classList.toggle('on');
    else body.querySelectorAll(`.chip[data-g="${c.dataset.g}"]`).forEach((x) => x.classList.toggle('on', x === c));
  });
  body.querySelector('#stSave').addEventListener('click', () => {
    const on = (g) => [...body.querySelectorAll(`.chip.on[data-g="${g}"]`)].map((x) => x.dataset.v);
    const shown = on('show');
    mutate('Diagram settings', () => {
      D.name = body.querySelector('#stName').value.trim() || D.name;
      D.description = body.querySelector('#stDesc').value;
      D.tags = body.querySelector('#stTags').value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 20);
      D.view = on('view')[0] || 'both';
      D.settings.show = Object.fromEntries(Object.keys(SHOW_DEFAULT).map((k) => [k, shown.includes(k)]));
      D.settings.theme = on('theme')[0] === 'light' ? 'light' : 'dark';
      D.settings.grid = body.querySelector('#stGrid').checked;
      D.settings.snap = body.querySelector('#stSnap').checked;
      D.settings.dialect = body.querySelector('#stDialect').value;
      const cw = Math.round(+body.querySelector('#stCw').value), ch = Math.round(+body.querySelector('#stCh').value);
      if (cw >= 800 && ch >= 600) D.settings.canvas = { w: Math.min(cw, 50000), h: Math.min(ch, 50000) }; else delete D.settings.canvas;
      if (newThumb !== undefined) D.thumb = newThumb;
    });
    team.metaChanged?.();
    const share = on('share')[0];
    closeModal();
    if (share === 'team' && !team.shared) { if (team.teamName && team.shareNow) team.shareNow(); else team.dialog(); }
    else if (share === 'private' && team.shared) { team.leaveShared?.(); toast('내 브라우저 다이어그램으로 돌아왔어요. 팀에 올린 사본은 팀 목록에 남아 있어요.', 4000); }
  });
  body.querySelector('#stCmt2Log').addEventListener('click', () => { closeModal(); commentsToLogical(D.tables); });
  body.querySelector('#stFkSync').addEventListener('click', () => { closeModal(); fkSyncDialog(); });
  body.querySelector('#stReset')?.addEventListener('click', () => {
    const before = snap();
    D = ensureShape(getSample(DIAGRAM_ID));
    commit(before, 'Reset to example');
    closeModal(); fit();
  });
  // two clicks: the first one asks, the second one deletes (it cannot be undone)
  body.querySelector('#stDelete')?.addEventListener('click', (e) => {
    const b = e.currentTarget;
    if (!b.classList.contains('armed')) { b.classList.add('armed'); b.innerHTML = '<span class="material-icons">delete_forever</span>정말 삭제 (되돌릴 수 없음)'; return; }
    deleteLocal(DIAGRAM_ID);
  });
}

function searchDialog() {
  const body = modal('테이블 찾기', `<input id="findIn" placeholder="테이블 또는 컬럼 이름" autocomplete="off"><ul class="plain tlist" id="findOut"></ul>`);
  const input = body.querySelector('#findIn');
  const out = body.querySelector('#findOut');
  const run = () => {
    const q = input.value.trim().toLowerCase();
    const hits = D.tables.filter((t) => !q || [t.logical, t.physical, ...t.columns.flatMap((c) => [c.logical, c.physical])].some((s) => String(s).toLowerCase().includes(q)));
    out.innerHTML = hits.map((t) => `<li><button class="link" data-goto="${esc(t.id)}">${esc(t.logical || t.physical)} <small class="mono">${esc(t.physical)}</small></button></li>`).join('') || '<li class="muted">찾는 결과가 없습니다.</li>';
  };
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') out.querySelector('[data-goto]')?.click(); });
  out.addEventListener('click', (e) => { const b = e.target.closest('[data-goto]'); if (b) { closeModal(); gotoTable(b.dataset.goto); } });
  run();
  setTimeout(() => input.focus(), 0);
}

function renameTitle() {
  const a = $('title');
  const input = document.createElement('input');
  input.className = 'title-input';
  input.value = D.name;
  a.replaceWith(input);
  input.focus(); input.select();
  const done = (ok) => {
    if (ok && input.value.trim() && input.value !== D.name) mutate('Rename diagram', () => { D.name = input.value.trim(); });
    input.replaceWith(a);
    a.textContent = D.name;
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.value = D.name; input.blur(); } });
  input.addEventListener('blur', () => done(true), { once: true });
}

const LAYOUTS = [
  ['grid', 'grid_view', '기본 격자'], ['shuffle', 'shuffle', '섞인 격자'], ['circle', 'radio_button_checked', '원형'],
  ['spiral', 'motion_photos_on', '나선형'], ['hflow', 'view_headline', '가로 흐름'], ['vflow', 'view_week', '세로 흐름'],
  ['group', 'account_tree', '관계별 묶음'], ['diag', 'north_east', '대각선'], ['scatter', 'grain', '무작위 흩뿌리기'],
  ['boxes', 'dashboard', '그룹 단위 정리'],
];
function arrange() {
  if (!D.tables.length) { toast('정렬할 테이블이 없어요.'); return; }
  const now = D.relations.length ? lineStats(D, rects) : null;
  const body = modal('자동 정렬', `${now ? `<div class="untangle-box">
    <button class="btn primary" data-untangle><span class="material-icons">cable</span>관계선 교차 줄이기</button>
    <span class="muted">지금 교차 <b>${now.crossings}</b>곳${now.through ? ` · 테이블 위를 지나는 선 <b>${now.through}</b>개` : ''}. 배치는 그대로 두고, 들어갈 자리가 맞는 테이블끼리만 자리를 바꿉니다.</span></div>` : ''}
  <div class="lay-grid">${LAYOUTS.map(([k, ic, n]) => `<button class="lay-b" data-lay="${k}"><span class="material-icons">${ic}</span>${n}</button>`).join('')}</div>
  <p class="muted">선택한 테이블이 2개 이상이면 그 테이블만, 아니면 전체를 정렬합니다. 실행 취소(Ctrl+Z)로 되돌릴 수 있어요.</p>`);
  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-untangle]')) { closeModal(); untangleTables(); return; }
    const b = e.target.closest('[data-lay]'); if (b) { closeModal(); if (b.dataset.lay === 'boxes') arrangeGroups(); else layoutTables(b.dataset.lay); }
  });
}
// foreign keys whose logical name or type no longer matches the key they copy: see, choose, apply
function fkSyncDialog() {
  let roles = false;
  const body = modal('참조키 맞추기', '<div id="fsBody"></div>', { wide: true });
  const draw = () => {
    const plan = fkSyncPlan(D, { roles });
    const kept = D.relations.filter((r) => r.keepNames).length;
    const row = (it, i) => `<tr class="${it.role ? 'role' : ''}">
      <td><input type="checkbox" data-i="${i}"${it.on ? ' checked' : ''}${it.kept ? ' disabled' : ''} aria-label="${esc(it.table)}.${esc(it.column)} 맞추기"></td>
      <td class="mono">${esc(it.table)}.${esc(it.column)}</td>
      <td>${it.field === 'type' ? '타입' : '논리명'}${it.role ? ' <small class="muted">역할 이름</small>' : ''}${it.kept ? ' <small class="muted">제외된 관계</small>' : ''}</td>
      <td><s>${esc(it.from || '')}</s> → <b>${esc(it.to)}</b></td>
      <td class="mono muted">${esc(it.parent)}</td></tr>`;
    body.querySelector('#fsBody').innerHTML = `
      <p class="muted">외래키 컬럼의 논리명과 타입을 참조하는 부모 PK에 맞춥니다. 이름이 부모 PK와 다른 컬럼(예: START_NODE_ID, END_NODE_ID → NODE_ID)은 역할을 나타내는 이름이라 기본으로 빼 둡니다. 설명(주석)과 NOT NULL·UNIQUE·자동 증가는 바꾸지 않아요.</p>
      <label class="chk"><input type="checkbox" id="fsRoles"${roles ? ' checked' : ''}> 역할 이름인 컬럼도 보기</label>
      ${plan.length ? `<table class="fs-tbl"><thead><tr><th></th><th>외래키</th><th>항목</th><th>바뀌는 값</th><th>참조하는 PK</th></tr></thead><tbody>${plan.map(row).join('')}</tbody></table>`
        : '<p><span class="material-icons" style="vertical-align:-5px;color:#4cc38a">check_circle</span> 맞출 곳이 없어요.</p>'}
      ${kept ? `<p class="muted">논리명을 맞추지 않도록 정한 관계 ${kept}개는 관계 속성에서 바꿀 수 있어요.</p>` : ''}
      <div class="row-btns"><button class="btn" data-close>닫기</button>${plan.length ? '<button class="btn primary" id="fsGo"><span class="material-icons">sync_alt</span>고른 것 맞추기</button>' : ''}</div>`;
    body.querySelector('#fsRoles').onchange = (e) => { roles = e.target.checked; draw(); };
    const go = body.querySelector('#fsGo');
    if (go) go.onclick = () => {
      const pick = plan.filter((_, i) => body.querySelector(`[data-i="${i}"]`)?.checked);
      if (!pick.length) { toast('맞출 항목을 고르세요.'); return; }
      let n = 0;
      mutate('Sync foreign keys', () => { n = applyFkSync(D, pick); });
      closeModal();
      toast(`외래키 ${n}곳을 부모 PK에 맞췄어요. Ctrl+Z로 되돌릴 수 있어요.`, 3500);
    };
  };
  draw();
}

// ------------------------------------------------------------------ design review and study tools
let studyTab = 'review';
function studyDialog(tab = studyTab) {
  studyTab = tab;
  const body = modal('설계 검토 · 학습', `<div class="tabs" id="stTabs">
    <button data-st="review">설계 검토</button><button data-st="req">요구사항 대조</button><button data-st="dummy">더미 데이터</button><button data-st="learn">SQL 학습</button></div><div id="stBody"></div>`, { wide: true });
  const tabs = body.querySelector('#stTabs');
  const show = (t) => {
    studyTab = t;
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.st === t));
    const box = body.querySelector('#stBody');
    ({ review: studyReview, req: studyReq, dummy: studyDummy, learn: studyLearn })[t](box);
  };
  tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-st]'); if (b) show(b.dataset.st); });
  show(tab);
}
const copyBtn = (box, sel, msg) => box.querySelector(sel.btn).addEventListener('click', async () => {
  const ta = box.querySelector(sel.ta);
  try { await navigator.clipboard.writeText(ta.value ?? ta.textContent); } catch { ta.select?.(); document.execCommand('copy'); }
  toast(msg);
});

function studyReview(box) {
  const dialect = D.settings?.dialect || 'mysql';
  const run = checkSchema(D, dialect).filter((x) => x.level === 'error');
  const list = designReview(D);
  const cats = Object.keys(REVIEW_CAT).filter((k) => list.some((x) => x.category === k));
  const item = (x) => `<li class="rv rv-${x.level}"><div class="rv-h"><span class="material-icons">${x.level === 'warn' ? 'report' : 'info'}</span><span>${esc(x.message)}</span>${x.table ? `<button class="link" data-goto="${esc(x.table)}">보기</button>` : ''}</div>
    <div class="rv-b"><div><b>근거</b> ${esc(x.why)}</div><div><b>확인할 것</b> ${esc(x.confirm)}</div>${x.fix ? `<div><b>고치는 방법</b> <code>${esc(x.fix)}</code></div>` : ''}</div></li>`;
  box.innerHTML = !D.tables.length ? '<p class="muted">테이블이 없어요.</p>' : `
    <p class="muted">정규화, 중복 컬럼, 빠진 관계·제약조건, 카디널리티, 개인정보를 이름과 키 구성으로 살펴봐요. 업무 규칙에 따라 맞을 수도 있으니 <b>확인할 것</b>을 보고 판단하세요.</p>
    ${run.length ? `<div class="rv-run"><span class="material-icons">error</span>SQL 실행을 막는 문제 ${run.length}개: ${run.slice(0, 3).map((x) => esc(x.message)).join(' · ')}${run.length > 3 ? ' …' : ''} <button class="link" data-act-export>내보내기 검사 보기</button></div>` : ''}
    <div class="rv-sum">${list.length ? cats.map((k) => `<button class="chip" data-rvcat="${k}">${REVIEW_CAT[k]} <b>${list.filter((x) => x.category === k).length}</b></button>`).join('') : '<span><span class="material-icons" style="color:#4cc38a;vertical-align:-5px">check_circle</span> 살펴볼 곳을 찾지 못했어요.</span>'}</div>
    ${cats.map((k) => `<h4 id="rv-${k}">${REVIEW_CAT[k]}</h4><ul class="plain rv-list">${list.filter((x) => x.category === k).map(item).join('')}</ul>`).join('')}`;
  box.querySelectorAll('[data-rvcat]').forEach((b) => b.addEventListener('click', () => box.querySelector(`#rv-${b.dataset.rvcat}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })));
  box.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => { const t = D.tables.find((x) => x.physical === b.dataset.goto); if (t) { closeModal(); gotoTable(t.id); } }));
  box.querySelector('[data-act-export]')?.addEventListener('click', () => { closeModal(); exportDialog('sql'); });
}

function studyReq(box) {
  const saved = D.settings?.requirements || '';
  box.innerHTML = `<p class="muted">요구사항을 한 줄에 하나씩(번호나 - 로 시작해도 돼요) 붙여 넣으세요. 문장의 낱말을 테이블·컬럼의 논리명·물리명·설명과 견줘요. 요구사항은 이 ERD에 함께 저장돼요.</p>
    <textarea id="reqText" rows="7" placeholder="1. 회원은 이름, 이메일, 전화번호를 등록한다.&#10;2. 회원은 상품을 주문하고 주문일시와 금액이 저장된다.">${esc(saved)}</textarea>
    <div class="row-btns"><button class="btn primary" id="reqGo"><span class="material-icons">fact_check</span>대조하기</button></div><div id="reqOut"></div>`;
  const draw = (text) => {
    const r = matchRequirements(D, text);
    const out = box.querySelector('#reqOut');
    if (!r.total) { out.innerHTML = '<p class="muted">요구사항 문장을 찾지 못했어요.</p>'; return; }
    out.innerHTML = `<div class="req-sum"><div>전체 요구사항 <b>${r.total}개</b></div><div class="rq-done">반영 <b>${r.done}개</b></div><div class="rq-partial">부분 반영 <b>${r.partial}개</b></div><div class="rq-missing">미반영 <b>${r.missing}개</b></div>${r.unknown ? `<div>판단 못 함 <b>${r.unknown}개</b></div>` : ''}</div>
      <ul class="plain req-list">${r.items.map((x) => `<li class="rq-${x.status}"><div class="rq-h"><span class="rq-badge">${REQ_STATUS[x.status]}</span><span>${x.no}. ${esc(x.text)}</span></div>
        <div class="rq-b">${x.tables.length ? `<div><b>관련</b> ${esc(x.tables.join(', '))}${x.columns.length ? ` · ${esc(x.columns.slice(0, 6).join(', '))}` : ''}</div>` : ''}<div><b>근거</b> ${esc(x.why)}</div>${x.found.length ? `<div class="muted">${esc(x.found.join(' / '))}</div>` : ''}</div></li>`).join('')}</ul>
      <p class="muted">${esc(r.note)}</p>`;
  };
  if (saved) draw(saved);
  box.querySelector('#reqGo').addEventListener('click', () => {
    const text = box.querySelector('#reqText').value.slice(0, 20000);
    if (text !== (D.settings?.requirements || '') && !editLock) mutate('Requirements', () => { D.settings = { ...D.settings, requirements: text }; if (!text) delete D.settings.requirements; }, { panel: false });
    draw(text);
  });
}

function studyDummy(box) {
  if (noCopyWhyNow()) { box.innerHTML = noCopyNote(); return; }
  const dialect = D.settings?.dialect || 'mysql';
  box.innerHTML = !D.tables.length ? '<p class="muted">테이블이 없어요.</p>' : `<p class="muted">부모 테이블부터 INSERT 문을 만들어요. 외래키는 실제로 만든 부모 행을 가리키고, 기본키·UNIQUE는 겹치지 않으며, CHECK의 IN 목록·범위·비교·순서 조건을 지켜요.</p>
    <div class="opts"><label>데이터베이스 <select id="dmDialect">${DIALECTS.map(([v, n]) => `<option value="${v}"${v === dialect ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>기본 행 수 <input type="number" id="dmRows" value="10" min="0" max="1000" style="width:80px"></label>
      <label>날짜 <input type="date" id="dmFrom" value="2024-01-01"> ~ <input type="date" id="dmTo" value="2024-12-31"></label></div>
    <details class="dm-each"><summary>테이블마다 행 수 정하기</summary><div class="dm-grid">${D.tables.map((t) => `<label><span>${esc(t.logical || t.physical)}</span><input type="number" min="0" max="1000" data-dm="${esc(t.id)}" placeholder="기본"></label>`).join('')}</div></details>
    <div class="row-btns"><button class="btn primary" id="dmGo"><span class="material-icons">dataset</span>만들기</button></div>
    <div id="dmOut"></div>`;
  box.querySelector('#dmGo')?.addEventListener('click', () => {
    const counts = {};
    box.querySelectorAll('[data-dm]').forEach((i) => { if (i.value !== '') counts[i.dataset.dm] = +i.value; });
    const dl = box.querySelector('#dmDialect').value;
    const r = generateDummy(D, { dialect: dl, rows: +box.querySelector('#dmRows').value || 0, counts, from: box.querySelector('#dmFrom').value, to: box.querySelector('#dmTo').value, seed: Date.now() % 100000 });
    const out = box.querySelector('#dmOut');
    out.innerHTML = `<p class="muted">${Object.entries(r.rows).map(([k, n]) => `${esc(k)} ${n}행`).join(' · ')}${r.notes.length ? ` — 참고 ${r.notes.length}개는 끝에 적었어요.` : ''}</p>
      <textarea id="dmSql" class="code" readonly rows="14">${esc(r.sql)}</textarea>
      <div class="row-btns"><button class="btn" id="dmCopy"><span class="material-icons">content_copy</span>복사</button><button class="btn" id="dmSave"><span class="material-icons">download</span>.sql 저장</button></div>`;
    copyBtn(out, { btn: '#dmCopy', ta: '#dmSql' }, 'INSERT 문을 복사했어요.');
    out.querySelector('#dmSave').addEventListener('click', () => download(`${fileBase()}_data_${dl}.zip`, zip([{ name: `${fileBase()}_data_${dl}.sql`, data: r.sql }])));
  });
}

let learnMode = 'join';
function studyLearn(box) {
  const dialect = D.settings?.dialect || 'mysql';
  const picked = new Set(sel.type === 'table' ? sel.ids : []);
  if (!picked.size && D.relations[0]) { picked.add(D.relations[0].from); picked.add(D.relations[0].to); }
  const relOpts = D.relations.map((r) => { const p = tableById(r.from), c = tableById(r.to); return `<option value="${esc(r.id)}">${esc(p?.physical || '?')} → ${esc(c?.physical || '?')}${r.name ? ` (${esc(r.name)})` : ''}</option>`; }).join('');
  box.innerHTML = !D.tables.length ? '<p class="muted">테이블이 없어요.</p>' : `
    <div class="opts"><label>배울 것 <select id="lnMode"><option value="join">JOIN 만들기</option><option value="crud">CRUD (넣기·읽기·고치기·지우기)</option><option value="rel">관계 설명</option><option value="err">SQL 오류 풀이</option></select></label>
      <label>데이터베이스 <select id="lnDialect">${DIALECTS.map(([v, n]) => `<option value="${v}"${v === dialect ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <div data-ln="join"><p class="muted">조인할 테이블을 고르세요. 관계를 따라 가장 짧은 길로 이어요 (캔버스에서 고른 테이블이 미리 체크돼요).</p>
      <div class="ln-tables">${D.tables.map((t) => `<label class="chk"><input type="checkbox" data-lt="${esc(t.id)}"${picked.has(t.id) ? ' checked' : ''}> ${esc(t.logical || t.physical)}</label>`).join('')}</div>
      <div class="opts"><label class="chk"><input type="radio" name="lnKind" value="inner" checked> INNER JOIN</label><label class="chk"><input type="radio" name="lnKind" value="left"> LEFT JOIN</label></div></div>
    <div data-ln="crud" hidden><label>테이블 <select id="lnTable">${D.tables.map((t) => `<option value="${esc(t.id)}"${picked.has(t.id) ? ' selected' : ''}>${esc(t.logical || t.physical)}</option>`).join('')}</select></label></div>
    <div data-ln="rel" hidden>${relOpts ? `<label>관계 <select id="lnRel">${relOpts}</select></label>` : '<p class="muted">관계가 없어요.</p>'}</div>
    <div data-ln="err" hidden><textarea id="lnErr" rows="3" placeholder="예: ORA-02291: integrity constraint (FK_ORDERS_MEMBER_ID) violated - parent key not found"></textarea></div>
    <div class="row-btns"><button class="btn primary" id="lnGo"><span class="material-icons">play_arrow</span>보기</button></div>
    <div id="lnOut"></div>`;
  if (!D.tables.length) return;
  const mode = box.querySelector('#lnMode');
  mode.value = learnMode;
  const sync = () => { learnMode = mode.value; box.querySelectorAll('[data-ln]').forEach((p) => { p.hidden = p.dataset.ln !== mode.value; }); box.querySelector('#lnOut').innerHTML = ''; };
  mode.addEventListener('change', sync);
  sync();
  box.querySelector('#lnGo').addEventListener('click', () => {
    const dl = box.querySelector('#lnDialect').value;
    const out = box.querySelector('#lnOut');
    const show = (sql, explain) => {
      if (sql && noCopyWhyNow()) { sql = ''; explain = [noCopyWhyNow(), ...explain]; }
      out.innerHTML = `${sql ? `<textarea id="lnSql" class="code" readonly rows="${Math.min(18, sql.split('\n').length + 1)}">${esc(sql)}</textarea><div class="row-btns"><button class="btn" id="lnCopy"><span class="material-icons">content_copy</span>복사</button></div>` : ''}
        <ul class="ln-explain">${explain.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
      if (sql) copyBtn(out, { btn: '#lnCopy', ta: '#lnSql' }, 'SQL을 복사했어요.');
    };
    if (mode.value === 'join') {
      const ids = [...box.querySelectorAll('[data-lt]:checked')].map((i) => i.dataset.lt);
      const kind = box.querySelector('[name=lnKind]:checked').value;
      const r = joinSql(D, ids, { kind, dialect: dl });
      show(r.sql, r.explain);
    } else if (mode.value === 'crud') {
      const r = crudSql(D, box.querySelector('#lnTable').value, { dialect: dl });
      show(r.sql, r.explain);
    } else if (mode.value === 'rel') {
      const r = D.relations.find((x) => x.id === box.querySelector('#lnRel')?.value);
      show('', r ? explainRelation(D, r) : ['관계를 고르세요.']);
    } else {
      const r = explainError(D, box.querySelector('#lnErr').value);
      if (!r) { show('', ['오류 메시지를 붙여 넣으세요.']); return; }
      show('', [`종류: ${r.kind}`, `원인: ${r.cause}`, `해결: ${r.fix}`, ...(r.related.length ? [`이 ERD에서 관련된 것: ${r.related.join(', ')}`] : [])]);
    }
  });
}

// ------------------------------------------------------------------ comparing two versions
// marks on the canvas from the last comparison: which tables and columns differ
let diffMarks = null;
function applyDiffMarks() {
  const old = document.querySelector('.diff-bar');
  if (!diffMarks) {
    old?.remove();
    $('nodes').querySelectorAll('.d-added, .d-changed, .d-col-added, .d-col-changed').forEach((el) => el.classList.remove('d-added', 'd-changed', 'd-col-added', 'd-col-changed'));
    return;
  }
  $('nodes').querySelectorAll('.erd-table').forEach((el) => {
    const st = diffMarks.tables.get(el.dataset.id);
    el.classList.toggle('d-added', st === 'added');
    el.classList.toggle('d-changed', st === 'changed');
    el.querySelectorAll('tr[data-col]').forEach((tr) => {
      const c = diffMarks.cols.get(tr.dataset.col);
      tr.classList.toggle('d-col-added', c === 'added');
      tr.classList.toggle('d-col-changed', c === 'changed');
    });
  });
  const gone = diffMarks.removed.length ? ` · 지워진 테이블: ${diffMarks.removed.map(esc).join(', ')}` : '';
  const html = `<span><b>${esc(diffMarks.label)}</b>과(와) 비교 중 — <i class="dm-a"></i>추가 <i class="dm-c"></i>수정${gone}</span><button class="mini" data-act="diffoff" title="표시 끄기"><span class="material-icons">close</span></button>`;
  if (old && old.innerHTML === html) return;
  old?.remove();
  $('canvas').insertAdjacentHTML('beforeend', `<div class="diff-bar">${html}</div>`);
  const bar = document.querySelector('.diff-bar');
  // the canvas takes presses for itself: this bar keeps its own
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  bar.querySelector('[data-act=diffoff]').addEventListener('click', (e) => { e.stopPropagation(); diffMarks = null; applyDiffMarks(); });
}

function compareDialog(fromId, toId = '__now') {
  const snaps = snapStore.list();
  const label = (id) => (id === '__now' ? '지금 상태' : snapStore.get(id)?.name || '스냅샷');
  const version = (id) => {
    if (id === '__now') return D;
    const x = snapStore.get(id);
    try { return ensureShape(JSON.parse(x.data)); } catch { return null; }
  };
  const opts = (v) => [['__now', '지금 상태'], ...snaps.map((x) => [x.id, `${x.name} (${new Date(x.at).toLocaleString()})`])]
    .map(([id, n]) => `<option value="${esc(id)}"${id === v ? ' selected' : ''}>${esc(n)}</option>`).join('');
  let dialect = D.settings?.dialect || 'mysql';
  let tab = 'diff';
  const body = modal('버전 비교', `<div class="cmp-pick"><label>이전 <select id="cmpFrom">${opts(fromId)}</select></label><span class="material-icons">arrow_forward</span><label>새 버전 <select id="cmpTo">${opts(toId)}</select></label></div><div id="cmpBody"></div>`, { wide: true });
  const draw = () => {
    fromId = body.querySelector('#cmpFrom').value; toId = body.querySelector('#cmpTo').value;
    const A = version(fromId), B = version(toId);
    const box = body.querySelector('#cmpBody');
    if (!A || !B) { box.innerHTML = '<p class="muted">스냅샷을 읽지 못했어요.</p>'; return; }
    const x = diffErd(A, B);
    const live = toId === '__now' && fromId !== '__now';
    const sign = { added: '+', removed: '-', changed: '~' };
    const rb = (what, title) => (live ? `<button class="mini cmp-rs" data-rs='${esc(JSON.stringify(what))}' title="${esc(title)}"><span class="material-icons">settings_backup_restore</span></button>` : '');
    const typeOf = (d, c) => esc(c.type || d.domains?.find((m) => m.id === c.domainId)?.type || '');
    const tableRows = x.tables.map((t) => {
      const id = t.b?.id || t.a.id;
      const cols = t.status === 'changed' ? t.columns.map((c) => `<li class="cs-${c.status}"><code>${sign[c.status]}</code> ${esc(c.name)} ${c.status === 'changed' ? `<small>${c.changes.map((k) => esc(changeText(k))).join(' · ')}</small>` : `<small>${typeOf(c.a ? A : B, c.a || c.b)}</small>`}${rb({ table: id, column: (c.b || c.a).id }, '이 컬럼만 이전 버전으로')}</li>`).join('') : '';
      const cons = t.constraints.map((k) => `<li class="cs-${k.status}"><code>${sign[k.status]}</code> ${esc(k.label)}${k.status === 'changed' ? ` <small>${k.changes.map((c) => esc(changeText(c))).join(' · ')}</small>` : ''}</li>`).join('');
      const own = t.changes.map((k) => `<li class="cs-changed"><code>~</code> 테이블 <small>${esc(changeText(k))}</small></li>`).join('');
      return `<li class="ct ct-${t.status}"><div class="ct-h"><code>${sign[t.status]}</code><b>${esc(t.name)}</b><span class="muted">${{ added: '추가된 테이블', removed: '지워진 테이블', changed: '수정된 테이블' }[t.status]}</span>${rb({ table: id }, '이 테이블을 이전 버전으로')}</div>${own || cols || cons ? `<ul>${own}${cols}${cons}</ul>` : ''}</li>`;
    }).join('');
    const rels = x.relations.map((r) => `<li class="cs-${r.status}"><code>${sign[r.status]}</code> ${esc(r.label)}${r.cols ? ` <small>(${esc(r.cols)})</small>` : ''}${r.changes.length ? ` <small>${r.changes.map((c) => esc(changeText(c))).join(' · ')}</small>` : ''}</li>`).join('');
    const sum = summaryLines(x.summary).filter(([, , n]) => n).map(([s, k, n]) => `<div class="cs-${s === '+' ? 'added' : s === '-' ? 'removed' : 'changed'}"><code>${s}</code> ${k}<b>${n}개</b></div>`).join('');
    box.innerHTML = `${x.total ? `<div class="cmp-sum">${sum}</div>` : '<p class="muted">두 버전의 테이블·컬럼·관계·제약조건이 같아요. (위치·색·메모만 다를 수 있어요)</p>'}
      <div class="tabs"><button data-ctab="diff"${tab === 'diff' ? ' class="on"' : ''}>변경 내용</button><button data-ctab="sql"${tab === 'sql' ? ' class="on"' : ''}>ALTER SQL</button></div>
      <div data-cpane="diff"${tab === 'diff' ? '' : ' hidden'}>
        ${live && x.total ? '<p class="muted"><span class="material-icons" style="font-size:16px;vertical-align:-3px">settings_backup_restore</span> 버튼으로 그 테이블이나 컬럼만 이전 버전으로 되돌릴 수 있어요. 되돌리기 전에 함께 바뀌는 관계를 먼저 보여 드려요.</p>' : ''}
        ${tableRows ? `<ul class="cmp-list">${tableRows}</ul>` : ''}
        ${rels ? `<h4>관계</h4><ul class="cmp-list cmp-rels">${rels}</ul>` : ''}
        <div class="row-btns">${toId === '__now' && x.total ? '<button class="btn" id="cmpMark"><span class="material-icons">highlight</span>캔버스에 표시</button>' : ''}<button class="btn" data-close>닫기</button></div>
      </div>
      <div data-cpane="sql"${tab === 'sql' ? '' : ' hidden'}>
        <div class="opts"><label>데이터베이스 <select id="cmpDialect">${DIALECTS.map(([v, n]) => `<option value="${v}"${v === dialect ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
        <p class="muted">이전 버전으로 만든 데이터베이스를 새 버전에 맞추는 SQL이에요. 지우기 → 이름 바꾸기 → 추가 순서로 써 있어요. 실행 전에 백업하고, 끝의 확인 사항을 읽어 보세요.</p>
        ${noCopyWhyNow() ? noCopyNote() : `<textarea id="cmpSql" class="code" readonly rows="16">${esc(alterSql(A, B, dialect, x))}</textarea>
        <div class="row-btns"><button class="btn" id="cmpCopy"><span class="material-icons">content_copy</span>복사</button><button class="btn" id="cmpSave"><span class="material-icons">download</span>.sql 저장</button></div>`}
      </div>`;
    box.querySelectorAll('[data-ctab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.ctab; draw(); }));
    box.querySelector('#cmpDialect').onchange = (e) => { dialect = e.target.value; draw(); };
    if (box.querySelector('#cmpCopy')) box.querySelector('#cmpCopy').onclick = async () => { const ta = box.querySelector('#cmpSql'); try { await navigator.clipboard.writeText(ta.value); } catch { ta.select(); document.execCommand('copy'); } toast('ALTER SQL을 복사했어요.'); };
    if (box.querySelector('#cmpSave')) box.querySelector('#cmpSave').onclick = () => download(`${fileBase()}_alter_${dialect}.zip`, zip([{ name: `${fileBase()}_alter_${dialect}.sql`, data: box.querySelector('#cmpSql').value }]));
    box.querySelector('#cmpMark')?.addEventListener('click', () => {
      const tables = new Map(), cols = new Map();
      for (const t of x.tables) {
        if (t.status === 'removed') continue;
        tables.set(t.b.id, t.status);
        for (const c of t.columns) if (c.b) cols.set(c.b.id, c.status);
        if (t.status === 'changed' && !t.columns.length && !t.changes.length && !t.constraints.length) tables.delete(t.b.id);
      }
      diffMarks = { label: label(fromId), tables, cols, removed: x.tables.filter((t) => t.status === 'removed').map((t) => t.name) };
      closeModal();
    });
    box.querySelectorAll('[data-rs]').forEach((b) => b.addEventListener('click', () => restoreAsk(JSON.parse(b.dataset.rs), A, label(fromId), () => draw())));
  };
  body.querySelector('#cmpFrom').onchange = draw;
  body.querySelector('#cmpTo').onchange = draw;
  draw();
}

// one table or one column back from an older version, after showing what else it touches
function restoreAsk(what, old, name, redraw) {
  if (editLock) { lockedToast(); return; }
  const trial = JSON.parse(JSON.stringify(D));
  const plan = restorePart(trial, old, what);
  if (!plan.done.length) { toast(plan.impact[0] || '되돌릴 것이 없어요.'); return; }
  const box = document.createElement('div');
  box.className = 'modal-back';
  box.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="부분 복구"><header><h2>부분 복구 — ${esc(name)}</h2></header><div class="modal-body">
    <ul class="plain rs-list">${plan.done.map((l) => `<li><span class="material-icons">settings_backup_restore</span>${esc(l)}</li>`).join('')}</ul>
    ${plan.impact.length ? `<h4>함께 바뀌는 것</h4><ul class="plain rs-list rs-impact">${plan.impact.map((l) => `<li><span class="material-icons">link</span>${esc(l)}</li>`).join('')}</ul>` : '<p class="muted">다른 테이블이나 관계에는 영향이 없어요.</p>'}
    <p class="muted">실행 취소(Ctrl+Z)로 다시 돌아올 수 있어요.</p>
    <div class="row-btns"><button class="btn" data-rs-no>취소</button><button class="btn primary" data-rs-go>되돌리기</button></div></div></div>`;
  $('modalRoot').appendChild(box);
  box.querySelector('[data-rs-no]').onclick = () => box.remove();
  box.querySelector('[data-rs-go]').onclick = () => {
    box.remove();
    mutate(`부분 복구: ${name}`, () => { restorePart(D, old, what); });
    toast(plan.done[0], 3500);
    if (document.querySelector('#cmpBody')) redraw();
  };
}

function untangleTables() {
  if (editLock) { lockedToast(); return; }
  let pick = sel.type === 'table' && sel.ids.length > 1 ? new Set(sel.ids) : null;
  if (D.tables.some(pinned)) pick = new Set(D.tables.filter((t) => (!pick || pick.has(t.id)) && !pinned(t)).map((t) => t.id));
  const res = untangle(D, rects, { ids: pick, budget: 2000 });
  const n = Object.keys(res.moves).length;
  if (!n) { toast(`자리를 바꿔서 더 줄일 수 있는 곳을 찾지 못했어요 (교차 ${res.before.crossings}곳).`, 3500); return; }
  mutate('Untangle relations', () => { for (const [id, p] of Object.entries(res.moves)) { const t = tableById(id); if (t) { t.x = p.x; t.y = p.y; } } });
  const after = lineStats(D, rects);
  toast(`관계선 교차 ${res.before.crossings} → ${after.crossings}곳${res.before.through || after.through ? `, 테이블 위를 지나는 선 ${res.before.through} → ${after.through}개` : ''} (테이블 ${n}개 이동, Ctrl+Z로 되돌리기)`, 5000);
}
function layoutTables(mode) {
  const pick = sel.type === 'table' && sel.ids.length > 1 ? new Set(sel.ids) : null;
  // locked tables (and the tables of locked groups) keep their place
  const list = D.tables.filter((t) => (!pick || pick.has(t.id)) && !pinned(t));
  if (!list.length) { toast('정렬할 수 있는 테이블이 없어요. 모두 위치가 잠겨 있어요.'); return; }
  const size = (t) => rects[t.id] || { w: 300, h: 160 };
  const G = 80;
  const ox = pick ? Math.min(...list.map((t) => t.x)) : 40, oy = pick ? Math.min(...list.map((t) => t.y)) : 40;
  const ids = new Set(list.map((t) => t.id));
  const rels = D.relations.filter((r) => ids.has(r.from) && ids.has(r.to) && r.from !== r.to);
  // dependency level: parents first
  const level = new Map(list.map((t) => [t.id, 0]));
  for (let k = 0; k < list.length; k++) for (const r of rels) if (level.get(r.to) < level.get(r.from) + 1 && level.get(r.from) + 1 < list.length) level.set(r.to, level.get(r.from) + 1);
  const byLevel = [...list].sort((a, b) => level.get(a.id) - level.get(b.id));
  const gridAt = (arr, x0, y0, perRow) => {
    let y = y0, maxX = x0;
    for (let i = 0; i < arr.length; i += perRow) {
      let x = x0, h = 0;
      for (const t of arr.slice(i, i + perRow)) { const r = size(t); t.x = x; t.y = y; x += r.w + G; h = Math.max(h, r.h); }
      maxX = Math.max(maxX, x); y += h + G;
    }
    return { w: maxX - x0, h: y - y0 };
  };
  const shuffled = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
  const perRow = Math.max(2, Math.ceil(Math.sqrt(list.length)));
  mutate('Auto layout', () => {
    if (mode === 'grid') gridAt(byLevel, ox, oy, perRow);
    else if (mode === 'shuffle') gridAt(shuffled(list), ox, oy, perRow);
    else if (mode === 'circle') {
      const span = list.reduce((s, t) => s + Math.max(size(t).w, size(t).h) + G, 0);
      const R = Math.max(250, span / (2 * Math.PI));
      byLevel.forEach((t, i) => { const a = (i / list.length) * 2 * Math.PI - Math.PI / 2; const r = size(t); t.x = Math.round(ox + R + R * Math.cos(a) - r.w / 2 + 200); t.y = Math.round(oy + R + R * Math.sin(a) - r.h / 2 + 100); });
    } else if (mode === 'spiral') {
      let a = 0;
      byLevel.forEach((t, i) => {
        const r = size(t);
        const rad = i ? 460 + 110 * a : 0;
        t.x = Math.round(ox + 900 + rad * Math.cos(a) - r.w / 2); t.y = Math.round(oy + 700 + rad * Math.sin(a) * 0.8 - r.h / 2);
        a += i ? Math.max(0.5, (Math.max(r.w, r.h) + G) / Math.max(260, rad)) : 0.0001;
      });
    } else if (!rels.length && (mode === 'hflow' || mode === 'vflow')) {
      gridAt(byLevel, ox, oy, mode === 'hflow' ? byLevel.length : 1);
    } else if (mode === 'hflow' || mode === 'vflow' || mode === 'diag') {
      const levels = [];
      for (const t of byLevel) (levels[level.get(t.id)] ||= []).push(t);
      let p = mode === 'vflow' ? oy : ox;
      if (mode === 'diag') { let x = ox, y = oy; for (const t of byLevel) { t.x = x; t.y = y; const r = size(t); x += Math.round(r.w * 0.55); y += r.h + 30; } }
      else for (const lv of levels.filter(Boolean)) {
        let q = mode === 'vflow' ? ox : oy, thick = 0;
        for (const t of lv) {
          const r = size(t);
          if (mode === 'hflow') { t.x = p; t.y = q; q += r.h + G / 2; thick = Math.max(thick, r.w); }
          else { t.x = q; t.y = p; q += r.w + G / 2; thick = Math.max(thick, r.h); }
        }
        p += thick + G * 1.5;
      }
    } else if (mode === 'group') {
      // connected groups, each in its own small grid, placed side by side
      const comp = new Map(list.map((t) => [t.id, t.id]));
      const find = (x) => (comp.get(x) === x ? x : find(comp.get(x)));
      for (const r of rels) comp.set(find(r.from), find(r.to));
      const groups = new Map();
      for (const t of byLevel) { const k = find(t.id); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
      let x = ox;
      for (const g of [...groups.values()].sort((a, b) => b.length - a.length)) { const box = gridAt(g, x, oy, Math.max(1, Math.ceil(Math.sqrt(g.length)))); x += box.w + G; }
    } else if (mode === 'scatter') {
      const W = perRow * 520, H = perRow * 320;
      const placed = [];
      for (const t of shuffled(list)) {
        const r = size(t);
        let best = null;
        for (let k = 0; k < 40; k++) {
          const c = { x: ox + Math.random() * W, y: oy + Math.random() * H, w: r.w, h: r.h };
          if (!placed.some((q) => c.x < q.x + q.w + 30 && q.x < c.x + c.w + 30 && c.y < q.y + q.h + 30 && q.y < c.y + c.h + 30)) { best = c; break; }
          best ||= c;
        }
        t.x = Math.round(best.x); t.y = Math.round(best.y); placed.push(best);
      }
    }
    for (const t of list) { t.x = Math.round(t.x); t.y = Math.round(t.y); }
  });
  fit();
}

function cycleColor() {
  if (sel.type !== 'table' || !sel.ids.length) { toast('먼저 테이블을 하나 이상 선택하세요.'); return; }
  const keys = Object.keys(THEMES);
  mutate('Change colour', () => {
    for (const id of sel.ids) { const t = tableById(id); t.color = keys[(keys.indexOf(t.color) + 1) % keys.length]; }
  });
}

function visibilityDialog() {
  const body = modal('공개 범위와 공유', `
  <div class="vis">
    <div class="vis-row"><span class="material-icons">lock</span><div><b>이 페이지(편집기)를 누가 열 수 있는지</b><p class="muted">Claude의 <b>공유</b> 메뉴에서 정합니다: 나만 보기(비공개), 조직 안에서 보기, 링크가 있는 누구나(공개). 함께 수정하려면 상대에게 <b>편집(Contributor)</b> 이상 권한을 주세요. 보기 권한만 있으면 팀 다이어그램을 읽기 전용으로 봅니다.</p></div></div>
    <div class="vis-row"><span class="material-icons">computer</span><div><b>지금 다이어그램: ${team.shared ? `팀 <i>${esc(team.label())}</i>에 공유됨` : '내 브라우저에만 저장됨 (비공개)'}</b><p class="muted">${team.shared ? '같은 팀 이름을 쓰는 사람은 모두 이 다이어그램을 열고 실시간으로 함께 편집합니다. 스냅샷, 변경 이력, 댓글도 팀원과 함께 씁니다.' : '다른 사람은 볼 수 없습니다. 팀에 공유하면 같은 팀 이름을 입력한 사람이 함께 편집할 수 있습니다.'}</p></div></div>
    <div class="vis-row"><span class="material-icons">code</span><div><b>다른 곳에 넣기 (임베드)</b><p class="muted">내보내기의 <b>PNG 이미지</b>를 문서나 위키에 넣거나, 이 페이지 링크를 공유하세요.</p></div></div>
  </div>
  <div class="row-btns"><button class="btn" data-vis="png"><span class="material-icons">image</span>PNG로 내보내기</button><button class="btn primary" data-vis="team"><span class="material-icons">groups</span>${team.shared ? '팀 공유 설정' : '팀에 공유하기'}</button></div>`);
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-vis]');
    if (!b) return;
    closeModal();
    if (b.dataset.vis === 'png') exportDialog('img'); else team.dialog();
  });
}

async function share() {
  const url = location.origin + location.pathname + location.search;
  try { await navigator.clipboard.writeText(url); toast('링크를 복사했어요. 다이어그램은 이 브라우저에 저장되어 있으니, 옮기려면 내보내기 → 백업 파일을 쓰세요.', 4200); }
  catch { toast(url, 5000); }
}

function newDiagramDialog() {
  let lastDb = 'mysql', lastScope = 'private';
  try { lastDb = localStorage.getItem('erd:newDialect') || D.settings?.dialect || 'mysql'; lastScope = localStorage.getItem('erd:newScope') || 'private'; } catch { /* storage off */ }
  // sharing needs the team store and a team (the class, on the academy site)
  const teamWord = window.ACADEMY ? '수업' : '팀';
  const canTeam = !!(team.db && team.teamName && !team.readOnly);
  const teamWhy = !team.db ? '이 페이지에서는 팀 공유를 쓸 수 없어요.' : !team.teamName ? '먼저 아래 "팀 공유"에서 팀에 참여하세요.' : team.readOnly ? '지금은 읽기 전용이라 올릴 수 없어요.' : '';
  const scope = canTeam ? lastScope : 'private';
  const body = modal('새 다이어그램', `<div class="nd-form">
    <label class="field">제목 <input id="ndName" maxlength="100" placeholder="비우면 템플릿 이름" autocomplete="off"></label>
    <label class="field">태그 <input id="ndTags" placeholder="예: 3반, 게시판 (쉼표로 구분)" autocomplete="off"></label>
    <label class="field">데이터베이스 <select id="ndDb">${DIALECTS.map(([v, n]) => `<option value="${v}"${v === lastDb ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
  </div>
  <div class="nd-scope" role="radiogroup" aria-label="공개 범위">
    <span class="nd-lab">공개 범위</span>
    <label class="nd-opt"><input type="radio" name="ndScope" value="private"${scope === 'private' ? ' checked' : ''}><span class="material-icons">lock</span><span><b>비공개</b><small>이 브라우저에만 저장</small></span></label>
    <label class="nd-opt${canTeam ? '' : ' off'}"${canTeam ? '' : ` title="${esc(teamWhy)}"`}><input type="radio" name="ndScope" value="team"${scope === 'team' ? ' checked' : ''}${canTeam ? '' : ' disabled'}><span class="material-icons">groups</span><span><b>${teamWord} 공유</b><small>${canTeam ? `${esc(team.label())} ${window.ACADEMY ? '갤러리에 올리고' : '팀원과'} 함께 편집` : esc(teamWhy)}</small></span></label>
  </div>
  <p class="muted">무엇을 그릴지 고르세요. 어떤 종류든 왼쪽 맨 위 버튼으로 도구 모음을 바꿔 한 캔버스에 섞어 그릴 수 있습니다.</p>
  <div class="tpl-grid">${TEMPLATES.map((t) => `<button class="tpl" data-tpl="${t.key}"><span class="material-icons">${t.icon}</span><b>${t.label}</b><small>${t.desc}</small></button>`).join('')}</div>
  <p class="muted">${team.shared ? '지금 열린 팀 다이어그램은 그대로 두고, 내 브라우저에서 새로 시작합니다.' : '지금 다이어그램은 Ctrl+Z로 되돌릴 수 있습니다.'}</p>`, { wide: true });
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tpl]');
    if (!b) return;
    const t = TEMPLATES.find((x) => x.key === b.dataset.tpl);
    const name = body.querySelector('#ndName').value.trim();
    const tags = body.querySelector('#ndTags').value.split(/[,\n]/).map((x) => x.trim().replace(/^#+/, '').trim()).filter(Boolean);
    const db = body.querySelector('#ndDb').value;
    const share = canTeam && body.querySelector('input[name=ndScope]:checked')?.value === 'team';
    try { localStorage.setItem('erd:newDialect', db); if (canTeam) localStorage.setItem('erd:newScope', share ? 'team' : 'private'); } catch { /* storage off */ }
    closeModal();
    if (team.shared) team.leave();
    const before = snap();
    D = ensureShape(t.make()); D.id = DIAGRAM_ID;
    if (name) D.name = name;
    if (tags.length) D.tags = [...new Set(tags)].slice(0, 20);
    D.settings.dialect = db;
    if (db === 'oracle') toOracle(D); // templates are written MySQL-style
    normalize();
    commit(before, 'New diagram');
    sel = { type: null, ids: [] };
    setPalette(D.kind, { remember: false });
    renderAll(); fit();
    // shared: it goes up as a new team diagram (the team share toast follows); this browser keeps its copy too
    if (share) team.shareNow();
    else toast(`${name || t.label}을(를) 시작했습니다. Ctrl+Z로 이전 다이어그램을 되돌릴 수 있습니다.`, 3500);
  });
}

function runCmd(cmd) {
  $('edMenu').classList.remove('open');
  switch (cmd) {
    case 'new': newDiagramDialog(); break;
    case 'copy': copyDiagram(); break;
    case 'editlock': setEditLock(!editLock); break;
    case 'lock': visibilityDialog(); break;
    case 'ai': aiDialog(); break;
    case 'study': studyDialog(); break;
    case 'notifs': notifMenu(); break;
    case 'home': saveNow(); team.leaveShared?.(); window.ACADEMY?.home?.(); break;
    case 'settings': settingsDialog(); break;
    case 'gallery': gallery.open(); break;
    case 'team': teamDialog(); break;
    case 'seqNumbers': if (!readOnlyNow()) mutate('메시지 자동 번호', () => { D.seqNumbers = D.seqNumbers === false; }); break;
    case 'palette': paletteMenu(); break;
    case 'moreShapes': moreShapesMenu(document.querySelector('.more-btn')); break;
    case 'search': searchDialog(); break;
    case 'viewmenu': viewMenu(document.querySelector('[data-cmd=viewmenu]')); break;
    case 'colmode': colMode = { all: 'keys', keys: 'none', none: 'all' }[colMode] || 'all'; setPref('erd:colMode', colMode); renderCanvas(); toast({ all: '모든 컬럼을 보여요.', keys: 'PK와 FK 컬럼만 보여요.', none: '테이블 이름만 보여요.' }[colMode]); break;
    case 'hiderels': hideRels = !hideRels; setPref('erd:hideRels', hideRels ? '1' : '0'); renderCanvas(); toast(hideRels ? '관계선을 숨겼어요.' : '관계선을 다시 보여요.'); break;
    case 'focusrel': focusRel = !focusRel; setPref('erd:focusRel', focusRel ? '1' : '0'); renderCanvas(); toast(focusRel ? '테이블을 고르면 부모·자식이 강조돼요.' : '관계 강조를 껐어요.'); break;
    case 'menu': $('edMenu').classList.toggle('open'); break;
    case 'panel': document.body.classList.toggle('panel-open'); break;
    case 'closepanel': document.body.classList.remove('panel-open'); break;
    case 'fit': fit(); break;
    case 'arrange': arrange(); break;
    case 'color': cycleColor(); break;
    case 'minimap': showMinimap = !showMinimap; updateToolButtons(); renderMinimap(); break;
    case 'zoomin': zoomCenter(1.2); break;
    case 'keys': keysDialog(); break;
    case 'zoomout': zoomCenter(1 / 1.2); break;
    case 'zoom100': zoomCenter(1 / viewport.zoom); break;
    case 'fullscreen': if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); break;
    case 'domain': domainDialog(); break;
    case 'import': importDialog(); break;
    case 'export': exportDialog(); break;
    case 'share': share(); break;
    default: break;
  }
}

// ------------------------------------------------------------------ wiring
function renderAll() {
  if (D.kind !== palette && PALETTES[D.kind] && $('leftbar')) { palette = D.kind; renderLeft(); }
  renderCanvas(); renderPanel(); applyTransform(); updateUndoButtons();
}

function wire() {
  const zp = $('zoomPct');
  zp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (zoomToPercent(zp.value)) zp.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); zp.blur(); }
  });
  zp.addEventListener('focus', () => zp.select());
  zp.addEventListener('blur', () => { zp.value = `${Math.round(viewport.zoom * 100)}%`; });
  const canvas = $('canvas');
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  // pressing or letting go of Shift, Alt or Ctrl mid-drag takes effect without moving the mouse
  const dragKeys = (e) => {
    if (drag?.kind !== 'move' || !['Shift', 'Alt', 'Control', 'Meta'].includes(e.key)) return;
    if (e.key === 'Alt') e.preventDefault(); // keep the browser menu from taking the keyboard
    moveDragged(e);
  };
  window.addEventListener('keydown', dragKeys, true);
  window.addEventListener('keyup', dragKeys, true);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('dblclick', onDblClick);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerleave', () => team.cursor?.(null));

  document.addEventListener('click', (e) => {
    const pb = e.target.closest('[data-pal]');
    if (pb) { setPalette(pb.dataset.pal); return; }
    if (!e.target.closest('#palMenu, .pal-btn, .more-btn')) $('palMenu').classList.remove('open');
    const sb = e.target.closest('[data-sub]');
    if (sb) { toggleSub(sb.dataset.sub); return; }
    const b = e.target.closest('[data-tool],[data-cmd],[data-view],[data-ident],[data-panel]');
    if (!b || b.closest('#panelBody') || b.closest('.modal') || b.closest('.rel-pop')) return;
    if (b.dataset.tool) setTool(tool === b.dataset.tool && b.dataset.tool !== 'select' ? 'select' : b.dataset.tool);
    else if (b.dataset.cmd) runCmd(b.dataset.cmd);
    else if (b.dataset.view) setView(b.dataset.view);
    else if (b.dataset.ident && !readOnlyNow()) {
      identMode = b.dataset.ident === '1';
      if (sel.type === 'rel') {
        const r = D.relations.find((x) => x.id === sel.ids[0]);
        changeIdentification(r, identMode);
      } else {
        toast(identMode ? '다음 관계는 식별 관계가 기본값입니다.' : '다음 관계는 비식별 관계가 기본값입니다.');
      }
      updateToolButtons();
    } else if (b.dataset.panel) {
      panelView = panelView === b.dataset.panel ? 'auto' : b.dataset.panel;
      if (panelView === 'comments') cmtFilter = null;
      document.body.classList.add('panel-open');
      renderPanel();
    }
  });
  $('cbadges').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.cbadge');
    if (!b) return;
    e.stopPropagation();
    cmtFilter = b.dataset.ck;
    panelView = 'comments';
    document.body.classList.add('panel-open');
    renderPanel();
  });
  $('btnUndo').addEventListener('click', undo);
  $('btnRedo').addEventListener('click', redo);
  $('btnRename').addEventListener('click', renameTitle);
  $('title').addEventListener('click', (e) => { e.preventDefault(); renameTitle(); });
  $('btnGrid').addEventListener('click', () => { D.settings.grid = !D.settings.grid; save(); updateToolButtons(); });
  wirePanel();

  document.addEventListener('keydown', (e) => {
    if (drag?.kind === 'grip') {
      if (e.key === 'Escape') cancelGrip();
      e.preventDefault();
      return;
    }
    const typing = e.target.closest('input, textarea, select, [contenteditable]');
    const mod = e.ctrlKey || e.metaKey;
    if (readOnlyNow() && !typing && !['Escape', 'h', 's', 'g', 'q', 'w', 'e', ' ', '+', '-', '='].includes(e.key)) return;
    if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); return; }
    if (e.key === 'Escape') {
      if ($('modalRoot').innerHTML) { closeModal(); return; }
      if (typing) { e.target.blur(); return; }
      if (drag?.kind === 'marquee') { drag = null; $('marquee').style.display = 'none'; }
      $('palMenu').classList.remove('open');
      setTool('select'); if (sel.type) select(null, []);
      return;
    }
    if (typing || e.isComposing || $('modalRoot').innerHTML || document.querySelector('.rel-pop')) return;
    if (!mod && cellKeys(e)) { e.preventDefault(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); if (D.tables.length && (palette === 'erd' || !D.shapes.length)) select('table', D.tables.map((t) => t.id)); else select('shape', D.shapes.map((x) => x.id)); return; }
    if (mod && e.key.toLowerCase() === 'c') { if (copySelection()) e.preventDefault(); return; }
    if (mod && e.key.toLowerCase() === 'x') { if (copySelection(true)) e.preventDefault(); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelection(); return; }
    if (mod && e.key.toLowerCase() === 'g' && sel.type === 'table') { e.preventDefault(); groupSelection(); return; }
    if (mod) return;
    if (e.key === '?') { e.preventDefault(); keysDialog(); return; }
    // arrow keys nudge what is selected (Shift: 1px); locked ones stay
    if (e.key.startsWith('Arrow') && ['table', 'shape', 'memo'].includes(sel.type) && !readOnlyNow()) {
      e.preventDefault();
      const step = e.shiftKey ? 1 : 10;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      const items = sel.ids.map((id) => objById(sel.type, id)).filter((o) => o && !pinned(o));
      if (!items.length) { toast('위치가 잠겨 있어요.'); return; }
      mutate('Nudge', () => { for (const o of items) { o.x = Math.round(o.x + dx); o.y = Math.round(o.y + dy); } });
      return;
    }
    if (e.key === ' ') { spaceDown = true; $('canvas').classList.add('space'); e.preventDefault(); return; }
    const k = e.key.toLowerCase();
    if (e.altKey) return;
    const shortcut = { s: 'select', v: 'select', g: 'range', r: 'range', h: 'hand', n: 'table', t: 'table', m: 'memo' }[k];
    const view = { q: 'both', w: 'logical', e: 'physical' }[k];
    if (shortcut) setTool(shortcut);
    else if (/^[1-7]$/.test(k)) setTool('rel:' + CARD_ORDER[Number(k) - 1]);
    else if (view) setView(view);
    else if (k === '+' || k === '=') zoomCenter(1.2);
    else if (k === '-') zoomCenter(1 / 1.2);
  });
  // Ctrl+V: the paste event carries the system clipboard (our copy, or CREATE TABLE SQL from elsewhere)
  // another group's ERD: text picked with the mouse is not copied either, nor printed
  // (what you type yourself in a comment or the chat can still be copied)
  const blockCopy = (e) => {
    const why = noCopyWhyNow();
    if (!why) return;
    const el = document.activeElement;
    if (el && el.closest?.('#cmtText, #chatIn') && !el.readOnly && !el.disabled) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toast(why, 4000);
  };
  document.addEventListener('copy', blockCopy, true);
  document.addEventListener('cut', blockCopy, true);
  window.addEventListener('beforeprint', () => document.body.classList.toggle('no-copy', !!noCopyWhyNow()));
  document.addEventListener('paste', (e) => {
    if (readOnlyNow() || e.target.closest?.('input, textarea, select, [contenteditable]') || $('modalRoot').innerHTML) return;
    const text = e.clipboardData?.getData('text/plain') || '';
    if (pasteText(text) || pasteClip(CLIP)) e.preventDefault();
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'entQ') { entQ = e.target.value; const l = $('entList'); if (l) l.innerHTML = entityRows(); }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'chatForm') return;
    e.preventDefault();
    sendChat();
  });
  document.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; $('canvas').classList.remove('space'); } });
  window.addEventListener('resize', () => renderMinimap());
  window.addEventListener('beforeunload', () => { clearTimeout(saveTimer); saveNow(); });
}

function sendChat() {
  const inp = $('chatIn');
  const text = inp.value.trim();
  if (!text) return;
  chatStore.add({ text: text.slice(0, 1000), by: me() });
  notifyFor(text, null, null);
  inp.value = '';
  renderChat();
  const l = $('chatList'); if (l) l.scrollTop = l.scrollHeight;
}

// ------------------------------------------------------------------ boot
buildShell();
load();
team.start().then(() => {});
(window.claude?.use ? window.claude.use('downloads') : Promise.resolve(null)).then((d) => { DL = d; }).catch(() => {});
normalize();
palette = PALETTES[D.kind] ? D.kind : 'erd';
renderLeft();
wire();
renderAll();
resetStores();
document.fonts?.ready.then(() => { renderCanvas(); });
wireCommon();
setHint('');
void REL_COLORS;
if (params.get('panel') === 'import') importDialog();
else if (params.get('panel') === 'export') exportDialog();
