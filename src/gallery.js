// Gallery: thumbnail cards of the team's (class's) diagrams and of the diagrams kept in this
// browser, with a search box, tag filter chips, a source switch and sorting.
import { renderStatic } from './render.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFC').trim();
const tagKey = (t) => norm(t).replace(/^#/, '');

function readLocal(currentId) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('erd:list') || '[]'); } catch { list = []; }
  const seen = new Set();
  const out = [];
  for (const x of list) {
    if (!x || !x.id || seen.has(x.id)) continue;
    seen.add(x.id);
    let d = null;
    try { d = JSON.parse(localStorage.getItem(`erd:d:${x.id}`) || 'null'); } catch { d = null; }
    if (!d) continue;
    out.push({
      src: 'local', id: x.id, name: d.name || x.name || '이름 없는 다이어그램',
      desc: String(d.description || ''), tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
      thumb: typeof d.thumb === 'string' ? d.thumb : '',
      tables: (d.tables || []).length, shapes: (d.shapes || []).length,
      by: '', at: Number(x.updated) || 0, cur: x.id === currentId, data: d,
    });
  }
  return out;
}

// one team's list; src is the source chip it belongs to, name the team it lives in
function readTeam(team, list, src, name) {
  return (list || []).map((x) => ({
    src, team: name, id: x.id, name: x.name || '이름 없는 다이어그램', desc: String(x.desc || ''),
    tags: Array.isArray(x.tags) ? x.tags.map(String) : [], thumb: typeof x.thumb === 'string' ? x.thumb : '',
    tables: Number(x.tables) || 0, shapes: Number(x.shapes) || 0, by: x.createdBy || x.updatedBy || '', at: Number(x.updatedAt) || 0,
    createdBy: x.createdBy || '', createdById: x.createdById || null,
    cur: !!(team.shared && team.isTeam?.(name) && team.shared.id === x.id), data: null,
  }));
}

// The sources: on the academy site My ERD, the student's group and (when visiting) the team
// that is open now; elsewhere the one shared team. Each is [src, label, team name].
function sourcesOf(team) {
  const A = window.ACADEMY;
  if (!team || !team.db) return [];
  if (!A?.personal) return team.teamName ? [['team', '팀', team.teamName]] : [];
  const out = [['mine', 'My ERD', A.personal]];
  if (A.group) out.push(['group', A.group, A.group]);
  if (team.teamName && !out.some(([, , n]) => team.isTeam?.(n))) out.push(['other', team.label(), team.teamName]);
  return out;
}

function ago(t) {
  if (!t) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}일 전`;
  return new Date(t).toLocaleDateString();
}

// filter + sort, kept pure so it can be tested on its own
export function filterGallery(items, { q = '', tags = [], src = 'all', sort = 'recent' } = {}) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  const want = tags.map(tagKey);
  const res = items.filter((it) => {
    if (src !== 'all' && it.src !== src) return false;
    const have = new Set(it.tags.map(tagKey));
    if (!want.every((t) => have.has(t))) return false;
    if (!words.length) return true;
    const hay = norm([it.name, it.desc, it.by, ...it.tags].join(' '));
    return words.every((w) => hay.includes(w.replace(/^#/, '')));
  });
  const byName = (a, b) => a.name.localeCompare(b.name, 'ko');
  if (sort === 'name') res.sort(byName);
  else if (sort === 'size') res.sort((a, b) => (b.tables + b.shapes) - (a.tables + a.shapes) || byName(a, b));
  else res.sort((a, b) => b.at - a.at || byName(a, b));
  return res;
}

export function tagCounts(items) {
  const m = new Map();
  for (const it of items) {
    for (const t of new Set(it.tags.map((x) => x.trim()).filter(Boolean))) {
      const k = tagKey(t);
      const e = m.get(k) || { tag: t.replace(/^#/, ''), n: 0 };
      e.n++;
      m.set(k, e);
    }
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, 'ko'));
}

export function createGallery(ed) {
  const state = { q: '', tags: [], src: 'all', sort: 'recent' };
  let body = null;
  let items = [];
  let armed = null; // 'src:id' of the card whose delete button was pressed once
  let srcs = [];      // [src, label, team name]
  let pending = 0;    // team lists still being read
  const lists = new Map(); // team name -> list read once

  const isOpen = () => body && body.isConnected;
  // on the academy site: by role, My ERD and the own group's ERDs for leaders and members
  // (the server checks this again). The one open now is deleted from its settings instead.
  const canDel = (it) => it.src === 'local' || (!it.cur && !!window.ACADEMY?.deleteErd
    && (window.ACADEMY.canDelete ? window.ACADEMY.canDelete(srcs.find(([k]) => k === it.src)?.[2])
      : it.src === 'mine' || !!window.ACADEMY.madeBy?.(it)));
  const labelOf = (src) => (src === 'local' ? '내 브라우저' : srcs.find(([k]) => k === src)?.[1] || '팀');

  // the open team's list is live; the others are read when the gallery opens
  function load() {
    srcs = sourcesOf(ed.team);
    items = [
      ...srcs.flatMap(([src, , name]) => readTeam(ed.team, ed.team.isTeam?.(name) || !window.ACADEMY ? ed.team.list : lists.get(name), src, name)),
      ...readLocal(ed.currentId()),
    ];
  }
  async function fetchOthers() {
    const others = srcs.filter(([, , name]) => !ed.team.isTeam?.(name));
    pending = others.length;
    await Promise.all(others.map(async ([, , name]) => {
      try { lists.set(name, await ed.team.listOf(name)); } catch { /* shown as empty */ }
      pending--;
      if (isOpen()) { load(); fill(); }
    }));
  }

  const key = (it) => `${it.src}:${it.id}`;
  function card(it) {
    const esc = ed.esc;
    const what = it.shapes && !it.tables ? `도형 ${it.shapes}` : it.shapes ? `요소 ${it.tables + it.shapes}` : `테이블 ${it.tables}`;
    const meta = [what, it.by, ago(it.at)].filter(Boolean).map(esc).join(' · ');
    const img = it.thumb
      ? `<img src="${esc(it.thumb)}" alt="" loading="lazy">`
      : it.data && (it.data.tables || []).length ? `<div class="gl-live" data-live="${esc(it.id)}"></div>`
        : `<span class="material-icons">${it.shapes && !it.tables ? 'category' : 'table_chart'}</span>`;
    return `<li class="gl-card${it.cur ? ' cur' : ''}" data-src="${it.src}" data-id="${esc(it.id)}">
      <button class="gl-thumb" data-gl="open" title="열기">${img}
        <span class="gl-badge ${it.src === 'local' ? 'local' : 'team'}">${esc(labelOf(it.src))}</span>
        ${it.cur ? '<span class="gl-badge now">열려 있음</span>' : ''}</button>
      <div class="gl-info${canDel(it) ? ' has-del' : ''}">
        ${canDel(it) ? `<button class="btn danger gl-del${armed === key(it) ? ' armed' : ''}" data-gl="del" title="${it.src === 'local' ? '이 브라우저에서 삭제' : '삭제'}" aria-label="${it.src === 'local' ? '이 브라우저에서 삭제' : '삭제'}">${armed === key(it) ? '정말 삭제' : '<span class="material-icons">delete_outline</span>'}</button>` : ''}
        <b class="gl-title" title="${esc(it.name)}">${esc(it.name)}</b>
        ${it.desc ? `<p class="gl-desc" title="${esc(it.desc)}">${esc(it.desc)}</p>` : ''}
        <small class="gl-meta">${meta}</small>
        ${it.tags.length ? `<div class="gl-tags">${it.tags.slice(0, 8).map((t) => `<button class="gl-tag${state.tags.some((x) => tagKey(x) === tagKey(t)) ? ' on' : ''}" data-gl="tag" data-tag="${esc(t.replace(/^#/, ''))}">#${esc(t.replace(/^#/, ''))}</button>`).join('')}</div>` : ''}
        <div class="gl-acts">
          ${it.cur ? '<span class="muted">지금 보는 중</span>' : `<button class="btn primary" data-gl="open">${it.src === 'local' || it.src === 'mine' ? '열기' : '같이 편집'}</button>`}
          ${it.src !== 'local' && it.src !== 'mine' && !window.ACADEMY?.noCopyWhy?.(it.team) ? '<button class="btn" data-gl="copy" title="내 브라우저에 사본 만들기">내 작업으로 복사</button>' : ''}
        </div>
      </div></li>`;
  }

  function drawLive() {
    body.querySelectorAll('[data-live]').forEach((el) => {
      const it = items.find((x) => x.src === 'local' && x.id === el.dataset.live);
      if (!it) return;
      el.innerHTML = '<div class="gl-scale"></div>';
      const holder = el.firstChild;
      try { renderStatic(holder, { ...it.data, memos: [] }); } catch { el.innerHTML = '<span class="material-icons">table_chart</span>'; return; }
      let maxX = 0, maxY = 0, minX = Infinity, minY = Infinity;
      holder.querySelectorAll('.erd-table').forEach((t) => {
        minX = Math.min(minX, t.offsetLeft); minY = Math.min(minY, t.offsetTop);
        maxX = Math.max(maxX, t.offsetLeft + t.offsetWidth); maxY = Math.max(maxY, t.offsetTop + t.offsetHeight);
      });
      if (!Number.isFinite(minX)) return;
      const s = Math.min(el.clientWidth / (maxX - minX + 30), el.clientHeight / (maxY - minY + 30), 0.6) || 0.3;
      holder.style.transform = `scale(${s}) translate(${15 - minX}px, ${15 - minY}px)`;
    });
  }

  function fill() {
    if (!isOpen()) return;
    const esc = ed.esc;
    const pool = items.filter((it) => state.src === 'all' || it.src === state.src);
    const list = filterGallery(items, state);
    const tags = tagCounts(pool);
    if (state.src !== 'all' && state.src !== 'local' && !srcs.some(([k]) => k === state.src)) state.src = 'all';
    const n = (k) => items.filter((x) => x.src === k).length;
    body.querySelector('#glSrc').innerHTML = [['all', '전체', items.length], ...srcs.map(([k, l]) => [k, l, n(k)]), ['local', '내 브라우저', n('local')]]
      .map(([k, l, c]) => `<button class="chip${state.src === k ? ' on' : ''}" data-gl="src" data-v="${esc(k)}">${esc(l)} ${c}</button>`).join('');
    body.querySelector('#glTags').innerHTML = tags.length
      ? tags.slice(0, 40).map((t) => `<button class="chip${state.tags.some((x) => tagKey(x) === tagKey(t.tag)) ? ' on' : ''}" data-gl="tag" data-tag="${esc(t.tag)}">#${esc(t.tag)} <small>${t.n}</small></button>`).join('')
        + (state.tags.length ? '<button class="chip gl-clear" data-gl="clear"><span class="material-icons">close</span>태그 해제</button>' : '')
      : '<span class="muted">태그가 있는 다이어그램이 없습니다. 설정(⚙)에서 태그를 붙일 수 있어요.</span>';
    const noTeam = !srcs.length;
    const filtered = state.q || state.tags.length;
    body.querySelector('#glCount').textContent = filtered ? `${pool.length}개 중 ${list.length}개` : `${list.length}개`;
    body.querySelector('#glGrid').innerHTML = list.length
      ? list.map(card).join('')
      : `<li class="gl-empty">${filtered ? '조건에 맞는 다이어그램이 없습니다.'
        : state.src !== 'local' && noTeam ? '팀 공유에 참여하면 팀 다이어그램이 여기에 보입니다.'
          : state.src !== 'local' && (pending || !ed.team.listLoaded) ? '불러오는 중…' : '아직 다이어그램이 없습니다.'}</li>`;
    drawLive();
  }

  function toggleTag(t) {
    const k = tagKey(t);
    state.tags = state.tags.some((x) => tagKey(x) === k) ? state.tags.filter((x) => tagKey(x) !== k) : [...state.tags, t];
    fill();
  }

  function act(kind, li) {
    const id = li?.dataset.id, src = li?.dataset.src;
    const it = items.find((x) => x.id === id && x.src === src);
    if (kind === 'open') {
      if (!it || it.cur) return;
      ed.closeModal();
      if (src === 'local') ed.openLocal(id);
      else if (ed.team.openIn) ed.team.openIn(it.team, id);
      else ed.team.openDiagram(id);
    } else if (kind === 'copy' && it) ed.team.copyToMine(id, it.team);
    else if (kind === 'del' && it && canDel(it) && src !== 'local') {
      if (armed !== key(it)) { armed = key(it); fill(); return; }
      armed = null;
      window.ACADEMY.deleteErd(it.team, id).then(() => {
        const l = lists.get(it.team);
        if (l) lists.set(it.team, l.filter((x) => x.id !== id));
        if (ed.team.isTeam?.(it.team) && Array.isArray(ed.team.list)) ed.team.list = ed.team.list.filter((x) => x.id !== id);
        if (isOpen()) { load(); fill(); }
        ed.toast(`'${it.name}'을(를) 삭제했어요.`);
      }, (e) => ed.toast(String(e?.message || '').includes('not_creator') ? (window.ACADEMY ? '이 ERD를 지울 권한이 없어요.' : '만든 사람만 지울 수 있어요.') : '삭제하지 못했습니다 (연결이 끊겼습니다).', 4000));
    } else if (kind === 'del' && src === 'local') {
      if (armed !== `local:${id}`) { armed = `local:${id}`; fill(); return; }
      armed = null;
      const it = items.find((x) => x.id === id && x.src === 'local');
      if (ed.deleteLocal(id)) return; // the open diagram: the page moves on
      load(); fill();
      ed.toast(`'${it ? it.name : '다이어그램'}'을(를) 이 브라우저에서 삭제했어요.`);
    }
  }

  function open() {
    load();
    fetchOthers();
    body = ed.modal('갤러리', `
      <div class="gl-bar">
        <label class="gl-search"><span class="material-icons">search</span><input id="glQ" type="search" placeholder="제목, 설명, 태그, 작성자로 검색" value="${ed.esc(state.q)}" aria-label="갤러리 검색"></label>
        <select id="glSort" aria-label="정렬"><option value="recent">최근 수정순</option><option value="name">이름순</option><option value="size">큰 것부터</option></select>
      </div>
      <div class="gl-row"><div class="chips" id="glSrc"></div><span class="muted" id="glCount"></span></div>
      <div class="chips gl-tagbar" id="glTags" aria-label="태그 필터"></div>
      <ul class="gl-grid" id="glGrid"></ul>`, { wide: true });
    body.closest('.modal')?.classList.add('gallery');
    body.querySelector('#glSort').value = state.sort;
    const q = body.querySelector('#glQ');
    q.addEventListener('input', () => { state.q = q.value; fill(); });
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); const li = body.querySelector('.gl-card:not(.cur)'); if (li) act('open', li); }
    });
    body.querySelector('#glSort').addEventListener('change', (e) => { state.sort = e.target.value; fill(); });
    body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-gl]');
      if (!b) return;
      const k = b.dataset.gl;
      if (k !== 'del' && armed) { armed = null; if (k !== 'open') fill(); }
      if (k === 'src') { state.src = b.dataset.v; fill(); }
      else if (k === 'tag') toggleTag(b.dataset.tag);
      else if (k === 'clear') { state.tags = []; fill(); }
      else act(k, b.closest('.gl-card'));
    });
    fill();
    setTimeout(() => q.focus(), 0);
  }

  return {
    open,
    // the team list changed (someone shared, renamed or retagged a diagram)
    refresh() { if (isOpen()) { load(); fill(); } },
  };
}
