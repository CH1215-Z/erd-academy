// Team sharing by nickname, edited by everyone at once.
// Each diagram is teams/<team>/diagrams/<id> (name and who changed it last) plus one
// document per item under .../items/<key>, so people editing different tables or shapes
// never overwrite each other; two edits to the same item are merged field by field.
// Cursors, selections and drags travel through the room, live. Nothing here is a login.

import { directoryMarkup } from './teamDirectory.js';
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
  let loaded = false, seeded = false, flushTimer = null, metaTimer = null, lastMetaAt = 0;
  const waiting = new Map(); // item -> its newest change, received during a drag
  // The title item of the empty diagram shown while someone else's diagram loads. The sharer
  // may write the real title after the tables, so this placeholder must never be sent as an edit.
  let blankMeta = null;
  const placeholder = (key, L) => key === 'meta' && blankMeta !== null && L === blankMeta && !base.has('meta');
  let errorShown = false;
  // The store refuses a write that did not start from the version it holds, so every version
  // builds on the one before it. revisions: that version. writing: the clock of our own write
  // on its way, to order two edits of the same field.
  const revisions = new Map(), writing = new Map(), sentRev = new Map();
  let sequence = 0;
  // A drag can be seen before its database write. Carry a logical clock over
  // both paths so a later handoff beats a delayed save, even with skewed clocks.
  let clock = 0;
  function observeClock(value) {
    if (Number.isSafeInteger(value) && value > clock && value < Number.MAX_SAFE_INTEGER - 1) clock = value;
  }

  const tk = () => (T.teamName ? teamKey(T.teamName) : null);
  // '@<account>' is a student's own space on the academy site: shown as 내 ERD
  T.label = () => (T.teamName.startsWith('@') ? '내 ERD' : T.teamName);
  const parentRef = (id) => T.db.doc(`teams/${tk()}/diagrams/${id}`);
  const itemsCol = (id) => T.db.collection(`teams/${tk()}/diagrams/${id}/items`);
  // side lists of the open team diagram (snaps, log, comments); null when nothing is shared
  // collections for the whole team (notifications), not tied to one diagram
  T.teamCol = (name) => (T.db && tk() ? T.db.collection(`teams/${tk()}/${name}`) : null);
  T.col = (name) => (T.shared && T.db && tk() ? T.db.collection(`teams/${tk()}/diagrams/${T.shared.id}/${name}`) : null);

  const others = () => here().filter((p) => !p.sameTab).length;
  T.status = () => {
    if (!T.shared) return '이 브라우저에 저장됨';
    if (!loaded) return '팀 다이어그램을 불러오는 중…';
    if (T.readOnly) return T.readOnlyWhy ? `읽기 전용 · ${T.readOnlyWhy}` : window.ACADEMY ? '읽기 전용 (수업 잠김)' : '읽기 전용 (수정 권한 없음)';
    if (inflight.size || flushTimer) return '실시간 저장 중…';
    const n = others();
    return n ? `실시간 동시 편집 중 · ${n + 1}명` : '팀에 실시간 저장됨';
  };
  const status = () => ed.setSaved(T.status());

  function chip() {
    const el = document.getElementById('teamChipText');
    if (!el) return;
    el.textContent = T.teamName ? `${T.label()} · ${T.nick || '닉네임 없음'}${T.shared ? '' : ' (내 브라우저)'}` : '팀 공유';
  }

  // ---------------------------------------------------------------- who is here
  function here() {
    return T.shared ? T.peers.filter((p) => p.kind === 'viewer' && p.presence && p.presence.team === tk() && p.presence.dia === T.shared.id) : [];
  }
  const nickOf = (p) => (typeof p.presence.nick === 'string' && p.presence.nick ? p.presence.nick.slice(0, 24) : '이름 없음');
  function teamPeople() {
    return T.peers.filter(p => p.presence?.team === tk() && p.presence.nick).map(p => ({
      nick: nickOf(p), dia: p.presence.dia, table: p.presence.edit?.table,
    }));
  }
  let lastPeople = '';
  const cursors = new Map();
  function renderPeers() {
    const people = JSON.stringify(T.peers.map(({ presence: p }) =>
      [p?.team, p?.teamName, p?.nick, p?.dia, p?.edit?.table]));
    if (people !== lastPeople) { lastPeople = people; refreshDialog(); }
    const count = document.getElementById('teamCount');
    if (count) count.textContent = T.shared ? String(here().length || 1) : '';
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
          const editing = p.presence.edit?.table;
          c.textContent = (p.sameTab ? `${n} (나)` : n) + (editing ? ` · ${editing}` : '');
          c.title = editing ? `${n} · ${editing} 편집 중` : n;
          c.style.setProperty('--pc', colorOf(n + (p.peer || '')));
          el.appendChild(c);
        }
      }
    }
    cursors.clear();
    ed.renderRemote(here().filter((p) => !p.sameTab).map((p) => {
      cursors.set(p.peer,p);
      const n = nickOf(p);
      const cur = Array.isArray(p.presence.cur) && p.presence.cur.length === 2 && p.presence.cur.every(Number.isFinite) ? p.presence.cur : null;
      const s = p.presence.sel;
      const sel = s && typeof s.type === 'string' && Array.isArray(s.ids) ? { type: s.type, ids: s.ids.filter((x) => typeof x === 'string').slice(0, 50) } : null;
      return { peer:p.peer, nick: n, color: colorOf(n + (p.peer || '')), cur, sel, edit: p.presence.edit };
    }));
    if (T.shared) status();
  }

  const pres = {};
  function presence(patch) {
    Object.assign(pres, { nick: T.nick || null, team: tk(), teamName: T.teamName, dia: T.shared ? T.shared.id : null }, patch || {});
    T.room?.presence({ ...pres }).catch(() => {});
  }
  T.editing = edit => { if (T.shared) presence({ edit }); };
  // the more people edit at once, the longer between two messages (nobody else here: none)
  const pace = (share, least) => { const ms = T.room?.pace?.(share) ?? 0; return ms === Infinity ? ms : Math.max(least, Math.min(ms, 3000)); };
  let cursorTimer, hideTimer, lastCursor = -Infinity;
  function sendCursor() {
    cursorTimer = null;
    if (!T.shared || !T.room) return;
    lastCursor = performance.now();
    T.room.emit('cur', { t:tk(), d:T.shared.id, cur:pres.cur }).catch(() => {});
  }
  T.cursor = (x, y, moving) => {
    if (!T.shared) return;
    clearTimeout(hideTimer);
    if (x == null) {
      hideTimer = setTimeout(() => { pres.cur = null; sendCursor(); }, 1800);
      return;
    }
    pres.cur = [Math.round(x),Math.round(y)];
    if (moving) { clearTimeout(cursorTimer); cursorTimer = null; return; }
    if (cursorTimer) return;
    const every = pace(.4, 45);
    if (every === Infinity) return;
    const wait = every - (performance.now()-lastCursor);
    if (wait > 0) cursorTimer = setTimeout(sendCursor,wait); else sendCursor();
  };
  function onCursor({from,data}) {
    if (!T.shared || data?.t !== tk() || data.d !== T.shared.id) return;
    const p = cursors.get(from);
    if (!p || data.cur === undefined) return;
    const cur = data.cur;
    if (cur !== null && !(Array.isArray(cur) && cur.length === 2 && cur.every(Number.isFinite))) return;
    p.presence.cur = cur;
    ed.updateCursor(from,cur,Math.min(pace(.4, 45), 1000));
  }
  T.selection = (sel) => { if (T.shared) presence({ sel: sel && sel.type ? { type: sel.type, ids: sel.ids.slice(0, 50) } : null }); };

  // ---------------------------------------------------------------- live drags
  // Previews are temporary screen coordinates. Only the dragging client persists the move.
  let liveTimer = null, livePending = null, lastMove = -Infinity;
  let verifyMove;
  function checkMove() {
    if (ed.hasPreviews()) unsubItems?.refresh?.();
  }
  function sendMove() {
    clearTimeout(liveTimer);
    liveTimer = null;
    if (!livePending || !T.shared || !T.room) return;
    const it = livePending;
    livePending = null;
    lastMove = performance.now();
    T.room.emit('mv', { t: tk(), d: T.shared.id, it, cur:pres.cur, clock: clock + 1 }).catch(() => {});
  }
  T.live = (items) => {
    if (!T.shared || !T.room || T.readOnly) return;
    livePending = items.slice(0, 200);
    const every = pace(.15, 20);
    if (every === Infinity) { livePending = null; return; }
    const delay = every - (performance.now() - lastMove);
    if (delay <= 0) sendMove();
    else if (!liveTimer) liveTimer = setTimeout(sendMove, delay);
  };
  T.finishMove = () => {
    sendMove();
    lastMove = -Infinity;
    if (!T.shared) return;
    clearTimeout(flushTimer);
    flushTimer = null;
    flush();
  };
  function onLive(msg) {
    const m = msg?.data ?? msg;
    if (!T.shared || m?.t !== tk() || m.d !== T.shared.id || !Array.isArray(m.it)) return;
    const it = m.it.slice(0, 200).filter(x => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1]) && Number.isFinite(x[2]));
    observeClock(m.clock);
    onCursor(msg);
    ed.applyLive(it);
    // One fallback read after motion stops if the final broadcast never arrived.
    clearTimeout(verifyMove);
    verifyMove = setTimeout(checkMove, Math.max(350, Math.min(2 * pace(.15, 20), 2500)));
  }

  // ---------------------------------------------------------------- writing
  T.queuePush = () => {
    if (!T.shared) return;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 120);
  };

  function flush() {
    if (!T.shared || !loaded || T.readOnly || !T.db || ed.busy()) return;
    const cur = ed.items();
    const keys = new Set([...cur.keys(), ...base.keys()]);
    let held = false;
    const todo = [];
    for (const key of keys) {
      const L = cur.get(key);
      if (L === base.get(key) || placeholder(key, L)) continue;
      if (inflight.has(key)) { held = true; continue; }   // written again once the current write lands
      if (sent.has(key) && sent.get(key) === (L ?? null)) continue; // already on its way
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
  // Leaving a team diagram: send what has not gone out yet instead of dropping it.
  // A diagram just shared is still waiting for its first load, but everything in it is new.
  function flushOut() {
    if (!T.shared || T.readOnly || !T.db || (!loaded && !seeded)) return;
    const cur = ed.items();
    for (const key of new Set([...cur.keys(), ...base.keys()])) {
      const L = cur.get(key);
      if (L === base.get(key) || placeholder(key, L)) continue;
      if (sent.has(key) && sent.get(key) === (L ?? null)) continue;
      write(key, L);
    }
  }

  const revOf = (data) => data.rev || `${data.c}:${data.at}`;
  function write(key, L) {
    const session = T.shared;
    const ref = itemsCol(session.id).doc(key);
    if (L !== undefined && L.length > MAX_ITEM) {
      if (!errorShown) { ed.toast('항목 하나가 너무 커서 팀에 저장할 수 없습니다 (240KB 초과).', 5000); errorShown = true; }
      return;
    }
    if (!order.has(key)) order.set(key, Date.now() + Math.random());
    inflight.add(key);
    sent.set(key, L ?? null);
    const rev = CLIENT + ':' + ++sequence;
    sentRev.set(key, sequence);
    const prev = revisions.get(key) || '';
    const before = base.get(key);
    writing.set(key, ++clock);
    const body = { s: L, rev, prev, clock, k: key.split('~')[0], by: T.nick || '이름 없음', at: Date.now(), c: CLIENT, o: order.get(key) };
    const p = L === undefined ? ref.delete() : ref.set(body, { prev });
    p.then((now) => {
      // a teammate saved this item first. Still here: onItems has merged it, and it goes out again.
      if (T.shared !== session) { if (now) return saveLeft(ref, body, before, now); return; }
      inflight.delete(key);
      writing.delete(key);
      if (sent.get(key) === (L ?? null)) sent.delete(key);
      T.queuePush();
    }).catch((e) => {
      if (T.shared !== session) return;
      inflight.delete(key);
      writing.delete(key);
      sent.delete(key);
      const code = e && e.code;
      if (code === 'invalid_argument') {
        T.readOnly = true;
        if (e.message === 'role_denied') { T.readOnlyWhy = window.ACADEMY?.readOnlyWhy?.(T.teamName) || '이 ERD를 고칠 권한이 없어요.'; ed.toast(`${T.readOnlyWhy} 지금은 보기만 됩니다.`, 6000); status(); return; }
        ed.toast(window.ACADEMY ? '수업이 잠겨 있어 저장할 수 없습니다. 지금은 보기와 내보내기만 됩니다.' : '이 팀 다이어그램을 수정할 권한이 없습니다. 아티팩트 소유자에게 Contributor(기여자) 이상으로 공유해 달라고 하세요. 지금은 보기만 됩니다.', 6000);
        status();
        return;
      }
      if (code === 'quota_exceeded') { ed.toast('저장 공간이 가득 찼습니다. 쓰지 않는 팀 다이어그램을 지워 주세요.', 5000); return; }
      setTimeout(() => T.queuePush(), code === 'resource_exhausted' ? 2000 : 3000);
    });
  }

  // the diagram was left while this item was being saved: merge and save without the screen
  async function saveLeft(ref, body, before, now) {
    for (let i = 0; now && i < 6; i++) {
      const s = JSON.stringify(merge3(before === undefined ? undefined : JSON.parse(before), JSON.parse(body.s), JSON.parse(now.s)));
      if (s === now.s) return;
      const prev = revOf(now);
      before = now.s;
      body = { ...body, s, prev, rev: CLIENT + ':' + ++sequence, clock: Math.max(clock, now.clock || 0) + 1 };
      now = await ref.set(body, { prev });
    }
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
      const m = { createdBy: T.meta?.createdBy || null, name: String(D.name || '이름 없는 다이어그램').slice(0, 120), tables: D.tables.length, shapes: (D.shapes || []).length,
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
    // In the middle of a drag: keep the newest version of each item and merge it with the
    // result of the drag afterwards. Merging now would undo one of the two.
    if (loaded && ed.busy()) { for (const ch of snap.docChanges()) waiting.set(ch.doc.id, ch); return; }
    const first = !loaded && !snap.metadata.fromCache;
    const changes = snap.docChanges();
    for (const ch of changes) waiting.delete(ch.doc.id);
    merge([...waiting.values(), ...changes]);
    waiting.clear();
    if (first) {
      loaded = true;
      clearTimeout(loadTimer);
      ed.loadedTeam(order);
      T.queuePush();
    }
    status();
  }
  function merge(changes) {
    const cur = ed.items();
    const out = [];
    for (const ch of changes) {
      const key = ch.doc.id;
      const data = ch.doc.data() || {};
      if (ch.type === 'removed') {
        const B = base.get(key);
        revisions.delete(key);
        base.delete(key);
        if (sent.get(key) === null) { sent.delete(key); continue; }
        const L = cur.get(key);
        if (L !== undefined && (L === B || B === undefined)) out.push([key, null]);
        continue;
      }
      const s = typeof data.s === 'string' ? data.s : null;
      if (s == null) continue;
      if (Number.isFinite(data.o)) order.set(key, data.o);
      observeClock(data.clock);
      // our own save came back inside a newer version: that save is what they started from
      if (sent.get(key) != null && data.prev && data.prev === `${CLIENT}:${sentRev.get(key)}`) { base.set(key, sent.get(key)); sent.delete(key); writing.delete(key); }
      revisions.set(key, revOf(data));
      if (data.c === CLIENT && sent.get(key) === s) {
        base.set(key, s);
        sent.delete(key);
        continue;
      }
      const L = cur.get(key);
      const wasBlank = placeholder(key, L);
      const B = base.get(key);
      base.set(key, s);
      if (L === s) continue;
      if (L === undefined) {
        if (sent.get(key) === null && B !== undefined) continue; // we deleted it; our delete goes out again
        out.push([key, s]);
      } else if (L === B || wasBlank || (B === undefined && !loaded)) {
        out.push([key, s]);
      } else {
        // both sides changed the same item: keep both edits where they touch different fields
        // the same field changed twice: the later one stays, by the clock of our save on its way
        const mineFirst = !(writing.get(key) < data.clock);
        try {
          const [first, second] = mineFirst ? [L, s] : [s, L];
          out.push([key, JSON.stringify(merge3(B === undefined ? undefined : JSON.parse(B), JSON.parse(first), JSON.parse(second)))]);
        }
        catch { out.push([key, s]); }
      }
    }
    if (out.length) apply(out);
  }

  function apply(list) {
    T.applying = true;
    try { ed.applyItems(list); } finally { T.applying = false; }
    T.queuePush(); // merged items, if any, go back out
  }
  T.settled = () => {
    if (!T.shared || ed.busy()) return;
    const changes = [...waiting.values()];
    waiting.clear();
    if (changes.length) { merge(changes); status(); }
    T.queuePush();
  };

  // ---------------------------------------------------------------- open / leave
  function closeSubs() {
    clearTimeout(loadTimer);
    clearTimeout(cursorTimer); clearTimeout(hideTimer); cursorTimer = null;
    clearTimeout(liveTimer);
    liveTimer = livePending = null;
    clearTimeout(verifyMove);
    ed.clearPreviews();
    clock = 0;
    revisions.clear();
    writing.clear(); sentRev.clear();
    if (unsubItems) { unsubItems(); unsubItems = null; }
    if (unsubParent) { unsubParent(); unsubParent = null; }
    clearTimeout(flushTimer); flushTimer = null;
    clearTimeout(metaTimer); metaTimer = null;
    base = new Map(); sent = new Map(); inflight = new Set(); order = new Map(); waiting.clear();
    loaded = false; seeded = false; blankMeta = null; T.readOnly = false; T.readOnlyWhy = ''; T.noCopyWhy = ''; errorShown = false;
  }

  async function open(id, quiet, seed, existing) {
    if (!T.db || !tk()) return;
    if (!T.shared) ed.saveLocal(); else flushOut();
    closeSubs();
    T.shared = { id }; T.meta = null;
    // in the academy a role may only look (reviewer, visitor) or the ERD is another group's
    const why = window.ACADEMY?.readOnlyWhy?.(T.teamName);
    if (why) { T.readOnly = true; T.readOnlyWhy = why; }
    T.noCopyWhy = window.ACADEMY?.noCopyWhy?.(T.teamName) || '';
    ls.set(`erd:open:${tk()}`, id);
    ed.setKey(`erd:t:${tk()}:${id}`);
    ed.resetHistory();
    // start from nothing (or from the diagram being shared) and let the store fill it in
    ed.setD(seed || { name: '', tables: [], relations: [], memos: [], domains: [], shapes: [], links: [], msgs: [] });
    seeded = !!seed;
    blankMeta = seed ? null : (ed.items().get('meta') ?? null);
    ed.renderAll();
    ed.setSaved('팀 다이어그램을 불러오는 중…');
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => ed.setSaved('팀 저장소가 아직 응답하지 않습니다…'), 10000);
    // a diagram shared by the earlier version of this page keeps everything in one field: move it into items
    if (!seed) {
      try {
        const p = existing || await parentRef(id).get();
        if (!T.shared || T.shared.id !== id) return;
        const x = p.exists ? p.data() : null;
        if (x) T.meta = { ...x };
        // made on the academy home page: only the title exists so far
        if (x && x.client === 'home' && x.name && !ed.getD().name) { ed.getD().name = String(x.name).slice(0, 120); ed.renderAll(); }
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
    chip(); presence({ cur: null, sel: null, edit: null }); renderPeers();
    ed.shareChanged?.();
    if (T.readOnlyWhy) ed.toast(`읽기 전용으로 열었어요. ${T.readOnlyWhy}`, 4000);
    else if (!quiet) ed.toast('팀 다이어그램을 열었습니다. 함께 보는 사람의 수정이 바로 반영됩니다.', 3000);
  }

  function leave() {
    flushOut();
    closeSubs();
    T.shared = null; T.meta = null;
    if (tk()) ls.del(`erd:open:${tk()}`);
    ed.resetHistory();
    ed.reloadLocal();
    ed.renderAll(); ed.fit();
    ed.setSaved('이 브라우저에 저장됨');
    chip(); presence({ cur: null, sel: null, edit: null }); renderPeers();
    ed.shareChanged?.();
  }
  T.leave = leave;
  T.openDiagram = (id) => open(id);
  T.shareNow = () => shareCurrent();
  T.leaveShared = () => { if (T.shared) leave(); };
  T.isTeam = (name) => !!name && !!tk() && teamKey(name) === tk();
  // another team's diagrams, read once (the gallery shows My ERD and the group side by side)
  T.listOf = async (name) => {
    if (!T.db || !name) return [];
    if (T.isTeam(name)) return T.list;
    const snap = await T.db.collection(`teams/${teamKey(name)}/diagrams`).orderBy('updatedAt', 'desc').limit(200).get();
    return snap.docs.map(listItem);
  };
  // open a diagram of that team, moving over to it first
  T.openIn = async (name, id) => {
    if (!T.db || !name) return;
    if (T.isTeam(name)) { await open(id); return; }
    // leave() sends what is pending first; those writes already hold their own path
    if (T.shared) leave();
    T.teamName = name;
    ls.set('erd:team', name);
    subscribeList();
    await open(id);
  };
  // a personal copy of a team diagram, to keep or to start from
  T.copyToMine = async (id, name) => {
    const no = window.ACADEMY?.noCopyWhy?.(name || T.teamName);
    if (no) { ed.toast(no, 4000); return; }
    try {
      const session = T.shared, team = tk();
      const col = name && !T.isTeam(name) ? T.db.collection(`teams/${teamKey(name)}/diagrams/${id}/items`) : itemsCol(id);
      const snap = await col.limit(1000).get();
      if (session !== T.shared || team !== tk()) return;
      const items = snap.docs.map((d) => [d.id, (d.data() || {}).s]).filter(([, v]) => typeof v === 'string');
      if (!items.length) { ed.toast('복사할 내용이 없습니다.'); return; }
      if (T.shared) leave();
      ed.copyFromTeam(items);
      ed.closeModal();
    } catch { ed.toast('복사하지 못했습니다. 잠시 뒤 다시 시도하세요.', 4000); }
  };

  async function shareCurrent() {
    if (!T.db || !tk()) return;
    const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const D = ed.getD();
    const copy = JSON.parse(JSON.stringify(D));
    delete copy.viewport;
    const m = { createdBy: T.nick || '이름 없음', name: String(D.name || '이름 없는 다이어그램').slice(0, 120), tables: D.tables.length, shapes: (D.shapes || []).length, updatedBy: T.nick || '이름 없음', updatedAt: Date.now(), client: CLIENT, v: 2, ...galleryBits(D) };
    try {
      await parentRef(id).set(m);
    } catch (e) {
      ed.toast(e && e.code === 'invalid_argument'
        ? (e.message === 'role_denied' ? `${window.ACADEMY?.readOnlyWhy?.(T.teamName) || '이 팀에 올릴 권한이 없어요.'}` : window.ACADEMY ? '수업이 잠겨 있어 올릴 수 없습니다.' : '팀에 올릴 권한이 없습니다. 아티팩트 소유자에게 Contributor(기여자) 이상으로 공유해 달라고 하세요.')
        : e && e.code === 'quota_exceeded' ? '저장 공간이 가득 찼습니다. 쓰지 않는 팀 다이어그램을 지워 주세요.'
          : '팀에 올리지 못했습니다. 잠시 뒤 다시 시도하세요.', 5000);
      return;
    }
    // the local copy stays as it was; we continue on the shared one, whose items go out once it has loaded
    await open(id, true, copy);
    T.meta = m;
    ed.toast(`"${m.name}"을(를) ${T.label()}에 올렸습니다. 같은 팀원이 열면 함께 편집할 수 있습니다.`, 3500);
  }

  // on the academy site a shared ERD is deleted only by the student who made it (server-checked)
  T.canDelete = (d) => (window.ACADEMY?.canDelete ? window.ACADEMY.canDelete(T.teamName, d)
    : !window.ACADEMY?.madeBy || (T.teamName || '').startsWith('@') || window.ACADEMY.madeBy(d));
  async function remove(id) {
    if (window.ACADEMY?.deleteErd) {
      try { await window.ACADEMY.deleteErd(T.teamName, id); ed.toast('팀에서 삭제했습니다.'); }
      catch (e) { ed.toast(String(e?.message || '').includes('not_creator') ? (window.ACADEMY ? '이 ERD를 지울 권한이 없어요.' : '만든 사람만 지울 수 있어요.') : '삭제하지 못했습니다 (연결이 끊겼습니다).', 4000); }
      return;
    }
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

  const listItem = (d) => { const x = d.data() || {}; return { id: d.id, createdBy: x.createdBy, createdById: x.createdById || null, name: x.name, tables: x.tables, shapes: x.shapes, updatedBy: x.updatedBy, updatedAt: x.updatedAt, thumb: x.thumb || '', tags: Array.isArray(x.tags) ? x.tags : [], desc: x.desc || '' }; };
  function subscribeList() {
    if (unsubList) { unsubList(); unsubList = null; }
    T.list = []; T.listLoaded = false;
    if (!T.db || !tk()) return;
    unsubList = T.db.collection(`teams/${tk()}/diagrams`).orderBy('updatedAt', 'desc').limit(200).onSnapshot((snap) => {
      T.list = snap.docs.map(listItem);
      ed.galleryChanged?.();
      if (!snap.metadata.fromCache) T.listLoaded = true;
      refreshDialog();
    }, () => { T.listLoaded = true; refreshDialog(); });
  }

  // ---------------------------------------------------------------- dialog
  let dlgBody = null;
  function refreshDialog() { if (dlgBody && dlgBody.isConnected) fillDialog(); else dlgBody = null; }

  // Only watch metadata for projects currently open elsewhere in this class.
  // Older clients announce the encoded team key without the display name.
  const rooms = new Map();
  function activeRooms() {
    const active = new Map();
    if (window.ACADEMY) for (const peer of T.peers) {
      const p = peer.presence;
      if (!p || p.team === tk() || !/^t(?:[a-f0-9]{2}){1,60}$/.test(p.team) ||
          typeof p.team !== 'string' || typeof p.dia !== 'string' || !/^d[a-z0-9]{4,64}$/.test(p.dia) ||
          p.team.startsWith('t40')) continue; // someone's own ERD: not open to others
      let name = typeof p.teamName === 'string' ? p.teamName.trim().slice(0, 40) : '';
      if (teamKey(name) !== p.team) {
        name = new TextDecoder().decode(Uint8Array.from(p.team.slice(1).match(/../g), x => parseInt(x, 16)));
        if (teamKey(name) !== p.team || name.length > 40) continue;
      }
      if (window.ACADEMY.seesTeam && !window.ACADEMY.seesTeam(name)) continue; // leaders and members see their own group only
      const path = 'teams/' + p.team + '/diagrams/' + p.dia;
      if (!active.has(path)) active.set(path, { path, name, id: p.dia, people: [] });
      active.get(path).people.push(nickOf(peer));
    }
    for (const [path, room] of rooms) {
      if (!active.has(path)) { room.stop(); rooms.delete(path); }
    }
    for (const [path, info] of active) {
      if (rooms.has(path)) { rooms.get(path).people = info.people; continue; }
      rooms.set(path, info);
      info.stop = T.db.doc(path).onSnapshot(snap => {
        info.failed = false;
        info.project = snap.exists ? String(snap.data().name || '제목 없음') : null;
        refreshDialog();
      }, () => { info.failed = true; refreshDialog(); });
    }
    return [...rooms.values()];
  }

  async function enterRoom(room) {
    const body = dlgBody;
    try {
      const snap = await T.db.doc(room.path).get();
      if (!body.isConnected || rooms.get(room.path) !== room) return;
      if (!snap.exists) { ed.toast('삭제된 프로젝트입니다.'); return; }
      if (T.shared && (inflight.size || flushTimer || waiting.size)) {
        ed.toast('현재 프로젝트 저장이 끝나면 다시 눌러 주세요.'); return;
      }
      ed.closeModal();
      if (T.shared) leave();
      T.teamName = room.name;
      ls.set('erd:team', room.name);
      subscribeList();
      await open(room.id, false, null, snap);
    } catch { ed.toast('프로젝트에 연결하지 못했습니다. 다시 시도하세요.'); }
  }

  function fillDialog() {
    const esc = ed.esc;
    const box = dlgBody.querySelector('#tmList');
    if (!box) return;
    if (!T.db) {
      box.innerHTML = `<p class="muted">${window.ACADEMY ? '수업 저장소에 연결하는 중이거나 연결할 수 없습니다. 인터넷 연결을 확인하세요.' : '팀 저장소에 연결할 수 없습니다. claude.ai에 로그인한 상태에서 이 페이지를 열어야 팀 공유를 쓸 수 있습니다.'}</p>`;
      return;
    }
    if (!T.teamName) { box.innerHTML = '<p class="muted">닉네임과 팀 이름을 정하면 팀원과 다이어그램을 함께 편집할 수 있습니다.</p>'; return; }
    const roomScroll = box.querySelector('.tm-rooms')?.scrollTop || 0;
    const scroll = box.querySelector('.tm-list')?.scrollTop || 0;
    const offset = box.querySelector('.tm-filters')?.scrollLeft || 0;
    box.innerHTML = directoryMarkup(esc, T, teamPeople(), student, dlgBody.querySelector('#tmSearch').value, deleteArmed, activeRooms());
    const live = box.querySelector('.tm-rooms');
    if (live) live.scrollTop = roomScroll;
    const list = box.querySelector('.tm-list');
    if (list) list.scrollTop = scroll;
    box.querySelector('.tm-filters').scrollLeft = offset;
    dlgBody.querySelector('#tmName').textContent = T.label();
    dlgBody.querySelector('[data-tm=share]').hidden = !!T.shared;
    dlgBody.querySelector('[data-tm=leave]').hidden = !T.shared;
  }

  // Keep the invite in the fragment so the hosting server never receives it.
  async function copyLink(id) {
    const body = dlgBody;
    const url = new URL(location.pathname, location.origin);
    const invite = new URLSearchParams({ diagram: id });
    if (T.teamName !== window.ACADEMY?.cls) invite.set('team', T.teamName);
    url.hash = invite.toString();
    try {
      await navigator.clipboard.writeText(url.href);
      ed.toast('링크를 복사했어요. 같은 수업에 입장하면 프로젝트가 열립니다.');
    } catch {
      if (!body?.isConnected) return;
      const input = body.querySelector('#tmLink');
      input.hidden = false;
      input.value = url.href;
      input.focus(); input.select();
      ed.toast('선택된 링크를 복사해 주세요.');
    }
  }

  let student = '';
  T.dialog = () => {
    const esc = ed.esc;
    student = '';
    deleteArmed = null;
    dlgBody = ed.modal('함께 편집하기', `
      <div class="tm-head">
        <div><small>현재 팀</small><strong id="tmName">${esc(T.label())}</strong></div>
        <button class="btn primary" data-tm="share"><span class="material-icons">cloud_upload</span>지금 프로젝트 공유</button>
        <button class="btn" data-tm="leave" hidden>내 작업으로 돌아가기</button>
      </div>
      <input id="tmSearch" type="search" placeholder="팀, 학생 이름 또는 프로젝트 검색" aria-label="팀, 학생 이름 또는 프로젝트 검색">
      <div id="tmList"></div>
      <input id="tmLink" aria-label="공유 링크" readonly hidden>
      <p class="muted tm-note">같이 편집하면 원본이 바뀝니다. 내 작업으로 복사하면 이 브라우저에 새 사본이 생깁니다.</p>
      <details><summary>닉네임 및 팀 변경</summary>
        <p class="muted">같은 수업에서 팀 이름이 같은 사람끼리 프로젝트를 공유합니다.</p>
        <div class="tm-form">
          <label class="field">닉네임<input id="tmNick" maxlength="24" value="${esc(T.nick)}"></label>
          <label class="field">팀 이름<input id="tmTeam" maxlength="40" value="${esc(T.teamName)}"></label>
          <button class="btn primary" data-tm="join">변경</button>
        </div>
      </details>
      ${window.ACADEMY ? '<button class="btn" data-tm="quit"><span class="material-icons">logout</span>수업 나가기</button>' : ''}`, { wide: true });
    dlgBody.classList.add('tm-directory');
    const body = dlgBody;
    const observer = new MutationObserver(() => {
      if (body.isConnected) return;
      observer.disconnect();
      if (dlgBody && dlgBody !== body && dlgBody.isConnected) return;
      for (const room of rooms.values()) room.stop();
      rooms.clear();
    });
    observer.observe(document.getElementById('modalRoot'), { childList: true });
    dlgBody.querySelector('#tmSearch').oninput = () => { deleteArmed = null; fillDialog(); };
    dlgBody.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tm]');
      if (!b) return;
      const act = b.dataset.tm;
      if (act !== 'del') deleteArmed = null;
      if (act === 'enter') {
        const room = rooms.get(b.dataset.path);
        if (room) enterRoom(room);
        return;
      }
      if (act === 'resume') { ed.closeModal(); return; }
      if (act === 'student') { student = b.dataset.name; fillDialog(); return; }
      if (act === 'link') { copyLink(b.dataset.id); return; }
      if (act === 'join') {
        const n = dlgBody.querySelector('#tmNick').value.trim().slice(0, 24);
        const t = dlgBody.querySelector('#tmTeam').value.trim().slice(0, 40);
        if (!n || !t) { ed.toast('닉네임과 팀 이름을 모두 입력하세요.'); return; }
        const changedTeam = t.toLowerCase() !== T.teamName.toLowerCase();
        T.nick = n; ls.set('erd:nick', n);
        if (changedTeam) {
          if (T.shared) leave();
          student = '';
          dlgBody.querySelector('#tmSearch').value = '';
          dlgBody.querySelector('#tmLink').hidden = true;
          T.teamName = t; ls.set('erd:team', t);
          subscribeList();
        }
        dlgBody.querySelector('details').open = false;
        chip(); presence(); renderPeers(); fillDialog();
        ed.toast(changedTeam ? `팀 ${t}에 참여했습니다.` : '닉네임을 바꿨습니다.');
      } else if (act === 'share') { b.disabled = true; shareCurrent().finally(() => { b.disabled = false; refreshDialog(); }); }
      else if (act === 'open') { ed.closeModal(); open(b.dataset.id); }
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
      room.on('cur', onCursor);
      try { const r = room.on('mv', onLive); if (r && r.catch) r.catch(() => {}); } catch { /* topic not open to this viewer */ }
      presence();
    }
    if (db && tk()) {
      const invite = new URLSearchParams(location.hash.slice(1));
      if (invite.has('diagram')) {
        const id = invite.get('diagram');
        const name = (invite.get('team') || window.ACADEMY?.cls || T.teamName).trim();
        let exists = false;
        try {
          if (/^d[a-z0-9]{4,64}$/.test(id) && name && name.length <= 40) {
            exists = (await db.doc(`teams/${teamKey(name)}/diagrams/${id}`).get()).exists;
          }
        } catch {
          subscribeList();
          ed.toast('공유 프로젝트에 연결하지 못했어요. 새로고침해서 다시 시도하세요.', 5000);
          return;
        }
        if (exists) {
          T.teamName = name;
          ls.set('erd:team', name);
          subscribeList();
          history.replaceState(null, '', location.pathname + location.search);
          await open(id);
        } else {
          subscribeList();
          ed.toast('이 수업에서 공유 프로젝트를 찾지 못했어요. 수업 코드와 링크를 확인하세요.', 6000);
        }
        return;
      }
      subscribeList();
      const last = ls.get(`erd:open:${tk()}`);
      if (last) open(last, true);
    }
    refreshDialog();
    setInterval(() => { if (T.shared && loaded && !inflight.size) status(); }, 30000);
  };

  return T;
}
