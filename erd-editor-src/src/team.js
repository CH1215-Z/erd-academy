// Team sharing by nickname, edited by everyone at once.
// Each diagram is teams/<team>/diagrams/<id> (name and who changed it last) plus one
// document per item under .../items/<key>, so people editing different tables or shapes
// never overwrite each other; two edits to the same item are merged field by field.
// Cursors, selections and drags travel through the room, live. Nothing here is a login.

import { merge3 } from './model.js';

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* storage blocked */ } },
};

// Path segments may only use letters, digits and _ - . ~ : @ + ; any team name becomes hex.
const teamKey = (name) => 't' + Array.from(new TextEncoder().encode(name.trim().toLowerCase()))
  .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 120);
const CLIENT = Math.random().toString(36).slice(2, 10);
const MAX_ITEM = 240 * 1024;
const PARALLEL = 6;
const COLORS = ['#ff6b6b', '#4dabf7', '#51cf66', '#fcc419', '#cc5de8', '#ff922b', '#22b8cf', '#f06595'];
export const colorOf = (s) => COLORS[[...String(s || '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

function ago(t) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return '방금 전';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return new Date(t).toLocaleDateString();
}

export function createTeam(ed) {
  const T = {
    db: null, room: null, ready: false,
    nick: (ls.get('erd:nick') || '').slice(0, 24),
    teamName: (ls.get('erd:team') || '').slice(0, 40),
    shared: null,            // { id } while a team diagram is open
    applying: false,
    list: [], listLoaded: false,
    meta: null,
    peers: [],
    readOnly: false,
  };
  let unsubList = null, unsubItems = null, unsubParent = null, loadTimer = null, deleteArmed = null;
  // per item: what the store holds (as far as we know), what we sent and are waiting to see back
  let base = new Map(), sent = new Map(), inflight = new Set(), order = new Map();
  let loaded = false, flushTimer = null, metaTimer = null, lastMetaAt = 0, deferred = [], liveSeen = new Map();
  let errorShown = false;

  const tk = () => (T.teamName ? teamKey(T.teamName) : null);
  const parentRef = (id) => T.db.doc(`teams/${tk()}/diagrams/${id}`);
  const itemsCol = (id) => T.db.collection(`teams/${tk()}/diagrams/${id}/items`);
  // side lists of the open team diagram (snaps, log, comments); null when nothing is shared
  // collections for the whole team (notifications), not tied to one diagram
  T.teamCol = (name) => (T.db && tk() ? T.db.collection(`teams/${tk()}/${name}`) : null);
  T.col = (name) => (T.shared && T.db && tk() ? T.db.collection(`teams/${tk()}/diagrams/${T.shared.id}/${name}`) : null);

  const others = () => here().filter((p) => !p.sameTab).length;
  T.status = () => {
    if (!T.shared) return 'Saved in this browser';
    if (!loaded) return '팀 다이어그램을 불러오는 중…';
    if (T.readOnly) return window.ACADEMY ? '읽기 전용 (수업 잠김)' : '읽기 전용 (수정 권한 없음)';
    if (inflight.size || flushTimer) return '실시간 저장 중…';
    const n = others();
    return n ? `실시간 동시 편집 중 · ${n + 1}명` : '팀에 실시간 저장됨';
  };
  const status = () => ed.setSaved(T.status());

  function chip() {
    const el = document.getElementById('teamChipText');
    if (!el) return;
    el.textContent = T.teamName ? `${T.teamName} · ${T.nick || '닉네임 없음'}${T.shared ? '' : ' (내 브라우저)'}` : '팀 공유';
  }

  // ---------------------------------------------------------------- who is here
  function here() {
    return T.shared ? T.peers.filter((p) => p.kind === 'viewer' && p.presence && p.presence.team === tk() && p.presence.dia === T.shared.id) : [];
  }
  const nickOf = (p) => (typeof p.presence.nick === 'string' && p.presence.nick ? p.presence.nick.slice(0, 24) : '이름 없음');
  function renderPeers() {
    const el = document.getElementById('peers');
    if (el) {
      el.textContent = '';
      const list = here();
      if (list.length) {
        const label = document.createElement('span');
        label.className = 'peers-label';
        label.textContent = '함께 편집 중';
        el.appendChild(label);
        for (const p of list) {
          const c = document.createElement('span');
          c.className = 'peer' + (p.sameTab ? ' me' : '');
          const n = nickOf(p);
          c.textContent = p.sameTab ? `${n} (나)` : n;
          c.style.setProperty('--pc', colorOf(n + (p.peer || '')));
          el.appendChild(c);
        }
      }
    }
    ed.renderRemote(here().filter((p) => !p.sameTab).map((p) => {
      const n = nickOf(p);
      const cur = Array.isArray(p.presence.cur) && p.presence.cur.length === 2 && p.presence.cur.every(Number.isFinite) ? p.presence.cur : null;
      const s = p.presence.sel;
      const sel = s && typeof s.type === 'string' && Array.isArray(s.ids) ? { type: s.type, ids: s.ids.filter((x) => typeof x === 'string').slice(0, 50) } : null;
      return { nick: n, color: colorOf(n + (p.peer || '')), cur, sel };
    }));
    if (T.shared) status();
  }

  const pres = {};
  let presTimer = null, presAt = 0;
  function presence(patch) {
    Object.assign(pres, { nick: T.nick || null, team: tk(), dia: T.shared ? T.shared.id : null }, patch || {});
    if (!T.room) return;
    const send = () => { presTimer = null; presAt = Date.now(); T.room.presence({ ...pres }).catch(() => {}); };
    if (presTimer) return;
    const wait = Math.max(0, 90 - (Date.now() - presAt));
    if (wait) presTimer = setTimeout(send, wait); else send();
  }
  T.cursor = (x, y) => { if (T.shared) presence({ cur: x == null ? null : [Math.round(x), Math.round(y)] }); };
  T.selection = (sel) => { if (T.shared) presence({ sel: sel && sel.type ? { type: sel.type, ids: sel.ids.slice(0, 50) } : null }); };

  // ---------------------------------------------------------------- live drags
  let liveTimer = null, livePending = null;
  T.live = (items) => {
    if (!T.shared || !T.room || T.readOnly) return;
    livePending = items;
    if (liveTimer) return;
    liveTimer = setTimeout(() => {
      liveTimer = null;
      if (!livePending || !T.shared) return;
      Promise.resolve(T.room.emit('mv', { t: tk(), d: T.shared.id, it: livePending.slice(0, 200) })).catch(() => {});
      livePending = null;
    }, 50);
  };
  function onLive(msg) {
    const m = msg && msg.data && typeof msg.data === 'object' ? msg.data : msg;
    if (!m || !T.shared || m.t !== tk() || m.d !== T.shared.id || !Array.isArray(m.it)) return;
    const it = m.it.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1]) && Number.isFinite(x[2]));
    const now = Date.now();
    for (const x of it) liveSeen.set(x[0], now);
    ed.applyLive(it);
  }

  // ---------------------------------------------------------------- writing
  T.queuePush = () => {
    if (!T.shared) return;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 120);
  };

  function flush() {
    if (!T.shared || !loaded || T.readOnly || !T.db) return;
    const cur = ed.items();
    const keys = new Set([...cur.keys(), ...base.keys()]);
    const now = Date.now();
    let held = false;
    const todo = [];
    for (const key of keys) {
      const L = cur.get(key);
      if (L === base.get(key)) continue;
      if (inflight.has(key)) { held = true; continue; }   // written again once the current write lands
      if (sent.has(key) && sent.get(key) === (L ?? null)) continue; // already on its way
      // an item a teammate is dragging right now: wait for their final position
      const id = key.slice(key.indexOf('~') + 1);
      if (now - (liveSeen.get(id) || 0) < 2500) { held = true; continue; }
      todo.push(key);
    }
    for (const key of todo) {
      if (inflight.size >= PARALLEL) { held = true; break; }
      write(key, cur.get(key));
    }
    if (held) { clearTimeout(flushTimer); flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 400); }
    status();
    scheduleMeta();
  }

  function write(key, L) {
    const diaId = T.shared.id;
    const ref = itemsCol(diaId).doc(key);
    if (L !== undefined && L.length > MAX_ITEM) {
      if (!errorShown) { ed.toast('항목 하나가 너무 커서 팀에 저장할 수 없습니다 (240KB 초과).', 5000); errorShown = true; }
      return;
    }
    if (!order.has(key)) order.set(key, Date.now() + Math.random());
    inflight.add(key);
    sent.set(key, L ?? null);
    const p = L === undefined ? ref.delete()
      : ref.set({ s: L, k: key.split('~')[0], by: T.nick || '이름 없음', at: Date.now(), c: CLIENT, o: order.get(key) });
    p.then(() => {
      inflight.delete(key);
      if (T.shared && T.shared.id === diaId) { if (sent.get(key) === (L ?? null) && L !== undefined) base.set(key, L); T.queuePush(); }
    }).catch((e) => {
      inflight.delete(key);
      sent.delete(key);
      if (!T.shared || T.shared.id !== diaId) return;
      const code = e && e.code;
      if (code === 'invalid_argument') {
        T.readOnly = true;
        ed.toast(window.ACADEMY ? '수업이 잠겨 있어 저장할 수 없습니다. 지금은 보기와 내보내기만 됩니다.' : '이 팀 다이어그램을 수정할 권한이 없습니다. 아티팩트 소유자에게 Contributor(기여자) 이상으로 공유해 달라고 하세요. 지금은 보기만 됩니다.', 6000);
        status();
        return;
      }
      if (code === 'quota_exceeded') { ed.toast('저장 공간이 가득 찼습니다. 쓰지 않는 팀 다이어그램을 지워 주세요.', 5000); return; }
      base.set(key, '\u0000retry'); // make the next pass write it again
      setTimeout(() => T.queuePush(), code === 'resource_exhausted' ? 2000 : 3000);
    });
  }

  // what the gallery card shows besides the name
  const galleryBits = (D) => ({ thumb: typeof D.thumb === 'string' && D.thumb.length < 120000 ? D.thumb : '', tags: (D.tags || []).slice(0, 12), desc: String(D.description || '').slice(0, 200) });
  T.metaChanged = () => scheduleMeta();
  function scheduleMeta() {
    if (!T.shared || T.readOnly || metaTimer) return;
    const wait = Math.max(300, 4000 - (Date.now() - lastMetaAt));
    metaTimer = setTimeout(() => {
      metaTimer = null;
      if (!T.shared || !loaded) return;
      const D = ed.getD();
      const m = { name: String(D.name || '이름 없는 다이어그램').slice(0, 120), tables: D.tables.length, shapes: (D.shapes || []).length,
        updatedBy: T.nick || '이름 없음', updatedAt: Date.now(), client: CLIENT, v: 2, ...galleryBits(D) };
      const prev = T.meta || {};
      if (prev.name === m.name && prev.tables === m.tables && prev.shapes === m.shapes && prev.thumb === m.thumb && String(prev.tags) === String(m.tags) && prev.desc === m.desc && prev.v === 2 && Date.now() - (prev.updatedAt || 0) < 60000) return;
      lastMetaAt = Date.now();
      T.meta = m;
      parentRef(T.shared.id).set(m).catch(() => {});
    }, wait);
  }

  // ---------------------------------------------------------------- reading
  function onItems(snap, diaId) {
    if (!T.shared || T.shared.id !== diaId) return;
    const cur = ed.items();
    const out = [];
    for (const ch of snap.docChanges()) {
      const key = ch.doc.id;
      const data = ch.doc.data() || {};
      if (ch.type === 'removed') {
        const B = base.get(key);
        base.delete(key);
        if (sent.get(key) === null) { sent.delete(key); continue; }
        const L = cur.get(key);
        if (L !== undefined && (L === B || B === undefined)) out.push([key, null]);
        continue;
      }
      const s = typeof data.s === 'string' ? data.s : null;
      if (s == null) continue;
      if (Number.isFinite(data.o)) order.set(key, data.o);
      if (data.c === CLIENT) { base.set(key, s); if (sent.get(key) === s) sent.delete(key); continue; }
      const L = cur.get(key);
      const B = base.get(key);
      base.set(key, s);
      if (L === s) continue;
      // the final position of something we watched being dragged: take it as it is
      if (Date.now() - (liveSeen.get(key.slice(key.indexOf('~') + 1)) || 0) < 6000) { out.push([key, s]); continue; }
      if (L === undefined) {
        if (sent.get(key) === null && B !== undefined) continue; // we deleted it; our delete goes out again
        out.push([key, s]);
      } else if (L === B || (B === undefined && !loaded)) {
        out.push([key, s]);
      } else {
        // both sides changed the same item: keep both edits where they touch different fields
        try { out.push([key, JSON.stringify(merge3(B && B[0] !== '\u0000' ? JSON.parse(B) : undefined, JSON.parse(L), JSON.parse(s)))]); }
        catch { out.push([key, s]); }
      }
    }
    const first = !loaded && !snap.metadata.fromCache;
    if (out.length) apply(out);
    if (first) {
      loaded = true;
      clearTimeout(loadTimer);
      ed.loadedTeam(order);
      T.queuePush();
    }
    status();
  }

  function apply(list) {
    if (ed.busy()) { deferred.push(...list); return; }
    T.applying = true;
    try { ed.applyItems(list); } finally { T.applying = false; }
    T.queuePush(); // merged items, if any, go back out
  }
  T.settled = () => {
    if (!deferred.length) { if (T.shared) T.queuePush(); return; }
    const m = new Map(deferred); // the latest value per key wins
    deferred = [];
    apply([...m.entries()]);
  };

  // ---------------------------------------------------------------- open / leave
  function closeSubs() {
    if (unsubItems) { unsubItems(); unsubItems = null; }
    if (unsubParent) { unsubParent(); unsubParent = null; }
    clearTimeout(flushTimer); flushTimer = null;
    clearTimeout(metaTimer); metaTimer = null;
    base = new Map(); sent = new Map(); inflight = new Set(); order = new Map(); deferred = []; liveSeen = new Map();
    loaded = false; T.readOnly = false; errorShown = false;
  }

  async function open(id, quiet, seed) {
    if (!T.db || !tk()) return;
    closeSubs();
    T.shared = { id }; T.meta = null;
    ls.set(`erd:open:${tk()}`, id);
    ed.setKey(`erd:t:${tk()}:${id}`);
    ed.resetHistory();
    // start from nothing (or from the diagram being shared) and let the store fill it in
    ed.setD(seed || { name: '', tables: [], relations: [], memos: [], domains: [], shapes: [], links: [], msgs: [] });
    ed.renderAll();
    ed.setSaved('팀 다이어그램을 불러오는 중…');
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => ed.setSaved('팀 저장소가 아직 응답하지 않습니다…'), 10000);
    // a diagram shared by the earlier version of this page keeps everything in one field: move it into items
    if (!seed) {
      try {
        const p = await parentRef(id).get();
        if (!T.shared || T.shared.id !== id) return;
        const x = p.exists ? p.data() : null;
        if (x) T.meta = { ...x };
        if (x && typeof x.data === 'string' && x.v !== 2) {
          try { const d = JSON.parse(x.data); if (d && Array.isArray(d.tables)) { delete d.viewport; ed.setD(d); ed.renderAll(); } } catch { /* unreadable */ }
        }
      } catch { /* the listener reports trouble */ }
    }
    const diaId = id;
    unsubItems = itemsCol(id).limit(1000).onSnapshot((snap) => onItems(snap, diaId), (e) => {
      clearTimeout(loadTimer);
      ed.setSaved(e && e.code === 'revoked' ? '팀 저장소 연결이 끊겼습니다' : '팀 저장소에 연결할 수 없습니다');
    });
    unsubParent = parentRef(id).onSnapshot((snap) => {
      if (!T.shared || T.shared.id !== diaId) return;
      if (!snap.exists && !snap.metadata.fromCache && loaded) {
        ed.toast('이 팀 다이어그램은 삭제되었습니다. 내 브라우저 다이어그램으로 돌아갑니다.', 4000);
        leave();
        return;
      }
      if (snap.exists) T.meta = { ...snap.data() };
    }, () => {});
    chip(); presence({ cur: null, sel: null }); renderPeers();
    ed.shareChanged?.();
    if (!quiet) ed.toast('팀 다이어그램을 열었습니다. 함께 보는 사람의 수정이 바로 반영됩니다.', 3000);
  }

  function leave() {
    closeSubs();
    T.shared = null; T.meta = null;
    if (tk()) ls.del(`erd:open:${tk()}`);
    ed.resetHistory();
    ed.reloadLocal();
    ed.renderAll(); ed.fit();
    ed.setSaved('Saved in this browser');
    chip(); presence({ cur: null, sel: null }); renderPeers();
    ed.shareChanged?.();
  }
  T.leave = leave;
  T.openDiagram = (id) => open(id);
  T.shareNow = () => shareCurrent();
  T.leaveShared = () => { if (T.shared) leave(); };
  // a personal copy of a team diagram, to keep or to start from
  T.copyToMine = async (id) => {
    try {
      const snap = await itemsCol(id).limit(1000).get();
      const items = snap.docs.map((d) => [d.id, (d.data() || {}).s]).filter(([, v]) => typeof v === 'string');
      if (!items.length) { ed.toast('복사할 내용이 없습니다.'); return; }
      if (T.shared) leave();
      ed.copyFromTeam(items);
      ed.closeModal();
      ed.toast('내 다이어그램으로 복사했습니다. 이 브라우저에 저장되고, 원본은 그대로입니다. (Ctrl+Z로 되돌리기)', 4000);
    } catch { ed.toast('복사하지 못했습니다. 잠시 뒤 다시 시도하세요.', 4000); }
  };

  async function shareCurrent() {
    if (!T.db || !tk()) return;
    const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const D = ed.getD();
    const copy = JSON.parse(JSON.stringify(D));
    delete copy.viewport;
    const m = { name: String(D.name || '이름 없는 다이어그램').slice(0, 120), tables: D.tables.length, shapes: (D.shapes || []).length, updatedBy: T.nick || '이름 없음', updatedAt: Date.now(), client: CLIENT, v: 2, ...galleryBits(D) };
    try {
      await parentRef(id).set(m);
    } catch (e) {
      ed.toast(e && e.code === 'invalid_argument'
        ? (window.ACADEMY ? '수업이 잠겨 있어 올릴 수 없습니다.' : '팀에 올릴 권한이 없습니다. 아티팩트 소유자에게 Contributor(기여자) 이상으로 공유해 달라고 하세요.')
        : e && e.code === 'quota_exceeded' ? '저장 공간이 가득 찼습니다. 쓰지 않는 팀 다이어그램을 지워 주세요.'
          : '팀에 올리지 못했습니다. 잠시 뒤 다시 시도하세요.', 5000);
      return;
    }
    // the local copy stays as it was; we continue on the shared one, whose items go out once it has loaded
    await open(id, true, copy);
    ed.toast(`"${m.name}"을(를) 팀 ${T.teamName}에 공유했습니다. 같은 팀원이 열면 함께 편집할 수 있습니다.`, 3500);
  }

  async function remove(id) {
    try {
      await parentRef(id).delete();
      const snap = await itemsCol(id).limit(1000).get();
      const docs = [...snap.docs];
      const worker = async () => { while (docs.length) { const d = docs.pop(); await itemsCol(id).doc(d.id).delete().catch(() => {}); } };
      await Promise.all([worker(), worker(), worker(), worker()]);
      for (const sub of ['snaps', 'log', 'comments']) {
        const c = T.db.collection(`teams/${tk()}/diagrams/${id}/${sub}`);
        const s2 = await c.limit(500).get().catch(() => null);
        const ds = s2 ? [...s2.docs] : [];
        const w2 = async () => { while (ds.length) { const d = ds.pop(); await c.doc(d.id).delete().catch(() => {}); } };
        await Promise.all([w2(), w2(), w2()]);
      }
      ed.toast('팀에서 삭제했습니다.');
    } catch { ed.toast('삭제하지 못했습니다 (권한이 없거나 연결이 끊겼습니다).', 4000); }
  }

  function subscribeList() {
    if (unsubList) { unsubList(); unsubList = null; }
    T.list = []; T.listLoaded = false;
    if (!T.db || !tk()) return;
    unsubList = T.db.collection(`teams/${tk()}/diagrams`).orderBy('updatedAt', 'desc').limit(200).onSnapshot((snap) => {
      T.list = snap.docs.map((d) => { const x = d.data() || {}; return { id: d.id, name: x.name, tables: x.tables, shapes: x.shapes, updatedBy: x.updatedBy, updatedAt: x.updatedAt, thumb: x.thumb || '', tags: Array.isArray(x.tags) ? x.tags : [], desc: x.desc || '' }; });
      ed.galleryChanged?.();
      if (!snap.metadata.fromCache) T.listLoaded = true;
      refreshDialog();
    }, () => { T.listLoaded = true; refreshDialog(); });
  }

  // ---------------------------------------------------------------- dialog
  let dlgBody = null;
  function refreshDialog() { if (dlgBody && dlgBody.isConnected) fillDialog(); else dlgBody = null; }

  function fillDialog() {
    const esc = ed.esc;
    const box = dlgBody.querySelector('#tmList');
    if (!box) return;
    if (!T.db) {
      box.innerHTML = `<p class="muted">${window.ACADEMY ? '수업 저장소에 연결하는 중이거나 연결할 수 없습니다. 인터넷 연결을 확인하세요.' : '팀 저장소에 연결할 수 없습니다. claude.ai에 로그인한 상태에서 이 페이지를 열어야 팀 공유를 쓸 수 있습니다.'}</p>`;
      return;
    }
    if (!T.teamName) { box.innerHTML = '<p class="muted">닉네임과 팀 이름을 정하면 팀원과 다이어그램을 함께 편집할 수 있습니다.</p>'; return; }
    const rows = T.list.map((d) => {
      const cur = T.shared && T.shared.id === d.id;
      const nt = Number(d.tables) || 0, ns = Number(d.shapes) || 0;
      const what = ns && !nt ? `도형 ${ns}개` : ns ? `요소 ${nt + ns}개` : `테이블 ${nt}개`;
      return `<li class="tm-row${cur ? ' cur' : ''}">
        <div class="tm-main"><b>${esc(d.name || '이름 없음')}</b><small>${what} · ${esc(d.updatedBy || '이름 없음')} · ${d.updatedAt ? esc(ago(d.updatedAt)) : ''}</small></div>
        ${cur ? '<span class="tm-cur">열려 있음</span>' : `<button class="btn" data-tm="open" data-id="${esc(d.id)}">열기</button>`}
        <button class="btn" data-tm="copy" data-id="${esc(d.id)}" title="내 브라우저에 사본 만들기">복사</button>
        <button class="btn danger" data-tm="del" data-id="${esc(d.id)}">${deleteArmed === d.id ? '정말 삭제' : '삭제'}</button></li>`;
    }).join('');
    box.innerHTML = `<h4 class="tm-h">팀 "${esc(T.teamName)}"의 다이어그램</h4>
      ${rows ? `<ul class="plain tm-list">${rows}</ul>` : `<p class="muted">${T.listLoaded ? '아직 공유된 다이어그램이 없습니다.' : '불러오는 중…'}</p>`}
      <div class="row-btns">
        <button class="btn primary" data-tm="share"><span class="material-icons">cloud_upload</span>지금 다이어그램을 팀에 공유</button>
        ${T.shared ? '<button class="btn" data-tm="leave"><span class="material-icons">computer</span>내 브라우저 다이어그램으로</button>' : ''}
      </div>`;
  }

  T.dialog = () => {
    const esc = ed.esc;
    dlgBody = ed.modal('팀 공유 · 실시간 동시 편집', `
      <div class="tm-form">
        <label class="field">닉네임 <input id="tmNick" maxlength="24" placeholder="예: 민수" value="${esc(T.nick)}" autocomplete="nickname"></label>
        <label class="field">팀 이름 <input id="tmTeam" maxlength="40" placeholder="예: 백엔드팀" value="${esc(T.teamName)}" autocomplete="off"></label>
        <div class="row-btns"><button class="btn primary" data-tm="join"><span class="material-icons">group_add</span>${T.teamName ? '변경' : '팀 참여'}</button></div>
      </div>
      <div id="tmList"></div>
      <p class="muted tm-note">${window.ACADEMY ? `수업 <b>${esc(window.ACADEMY.cls)}</b> 안에서 같은 팀 이름을 쓴 사람끼리 다이어그램을 공유합니다. 처음 팀 이름은 수업 이름이라 수업 전체가 함께 보는 갤러리가 되고, 조별로 쓰려면 팀 이름을 바꾸세요.
      목록의 <b>복사</b>를 누르면 다른 사람 프로젝트를 내 다이어그램으로 가져와 고칠 수 있습니다(원본은 그대로).
      함께 고치면 서로의 마우스와 선택이 보이고 고친 내용이 바로 합쳐집니다.` : `로그인은 없습니다. 같은 팀 이름을 입력한 사람끼리 다이어그램이 공유됩니다.
      여럿이 동시에 열어 고치면 서로의 마우스 위치와 선택한 것이 보이고, 각자 고친 내용이 바로 합쳐집니다. 같은 테이블의 서로 다른 컬럼을 동시에 고쳐도 둘 다 남습니다.
      팀 이름은 비밀번호가 아니라서 이 페이지를 열 수 있는 사람은 팀 이름만 알면 볼 수 있습니다.
      팀원이 수정하려면 아티팩트를 Contributor(기여자) 이상으로 공유받아야 합니다.`}</p>
      ${window.ACADEMY ? '<div class="row-btns"><button class="btn" data-tm="quit"><span class="material-icons">logout</span>수업 나가기</button></div>' : ''}`, { wide: true });
    dlgBody.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tm]');
      if (!b) return;
      const act = b.dataset.tm;
      if (act === 'join') {
        const n = dlgBody.querySelector('#tmNick').value.trim().slice(0, 24);
        const t = dlgBody.querySelector('#tmTeam').value.trim().slice(0, 40);
        if (!n || !t) { ed.toast('닉네임과 팀 이름을 모두 입력하세요.'); return; }
        const changedTeam = t.toLowerCase() !== T.teamName.toLowerCase();
        T.nick = n; ls.set('erd:nick', n);
        if (changedTeam) {
          if (T.shared) leave();
          T.teamName = t; ls.set('erd:team', t);
          subscribeList();
        }
        chip(); presence(); renderPeers(); fillDialog();
        ed.toast(changedTeam ? `팀 ${t}에 참여했습니다.` : '닉네임을 바꿨습니다.');
      } else if (act === 'share') { shareCurrent().then(fillDialog); }
      else if (act === 'open') { open(b.dataset.id); fillDialog(); }
      else if (act === 'leave') { leave(); fillDialog(); }
      else if (act === 'copy') { T.copyToMine(b.dataset.id); }
      else if (act === 'quit') { window.ACADEMY?.leave(); }
      else if (act === 'del') {
        if (deleteArmed !== b.dataset.id) { deleteArmed = b.dataset.id; fillDialog(); return; }
        deleteArmed = null;
        if (T.shared && T.shared.id === b.dataset.id) leave();
        remove(b.dataset.id);
      }
    });
    fillDialog();
  };

  // ---------------------------------------------------------------- start
  T.start = async () => {
    chip();
    const use = window.claude && window.claude.use;
    if (!use) return;
    const [db, room] = await Promise.all([
      window.claude.use('db').catch(() => null),
      window.claude.use('room').catch(() => null),
    ]);
    T.db = db; T.room = room; T.ready = true;
    if (room) {
      room.onPeers((ch) => { T.peers = (ch && ch.peers) || []; renderPeers(); }, () => {});
      try { const r = room.on('mv', onLive); if (r && r.catch) r.catch(() => {}); } catch { /* topic not open to this viewer */ }
      presence();
    }
    if (db && tk()) {
      subscribeList();
      const last = ls.get(`erd:open:${tk()}`);
      if (last) open(last, true);
    }
    refreshDialog();
    setInterval(() => { if (T.shared && loaded && !inflight.size) status(); }, 30000);
  };

  return T;
}
