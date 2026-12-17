// The academy site's stand-in for the Claude page capabilities the editor was written for
// (db, room, downloads). Storage is a Supabase project reached only through server
// functions that check the member's token and the class lock; live updates travel on a
// Supabase Realtime channel whose name is a secret handed out on joining the class.
import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://ryopsvadirmbvxclbgve.supabase.co';
// publishable key: safe in the page, the tables themselves are closed to it
export const SUPABASE_KEY = 'sb_publishable_88peWB88PyHk_HxzmTti7A_ooao9o7T';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

export class BackendError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}
// server reasons -> the error codes the editor already understands
function mapErr(error) {
  const m = String(error?.message || '');
  if (m.includes('locked')) return new BackendError('invalid_argument', 'locked');
  if (m.includes('not_member')) return new BackendError('not_member', m);
  if (m.includes('too_large')) return new BackendError('resource_exhausted', m);
  if (m.includes('bad_path')) return new BackendError('invalid_argument', m);
  if (m.includes('bad_code')) return new BackendError('bad_code', m);
  if (m.includes('bad_admin')) return new BackendError('bad_admin', m);
  if (m.includes('nick_required')) return new BackendError('nick_required', m);
  for (const c of ['name_required', 'bad_pin_format', 'bad_group', 'too_many_tries', 'no_class']) if (m.includes(c)) return new BackendError(c, m);
  // a role that may not change this (reviewer, visitor, or another group's ERD)
  if (m.includes('role_denied')) return new BackendError('invalid_argument', 'role_denied');
  if (m.includes('not_owner')) return new BackendError('invalid_argument', m);
  return new BackendError('unavailable', m || 'network');
}
export async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw mapErr(error);
  return data;
}

const parentOf = (p) => p.slice(0, p.lastIndexOf('/'));
const idOf = (p) => p.slice(p.lastIndexOf('/') + 1);
const snapDoc = (path, data) => ({ id: idOf(path), ref: { path }, exists: data != null, data: () => (data == null ? undefined : data), metadata: { fromCache: false, hasPendingWrites: false } });

export function createBackend({ token, roomKey, onKicked, onLockedWrite }) {
  const myKey = Math.random().toString(36).slice(2, 10);
  const channel = sb.channel(`erd-${roomKey}`, { config: { broadcast: { self: false, ack: false }, presence: { key: myKey, enabled: true } } });
  const docSubs = new Map(); // path -> Set(fn(data))
  const colSubs = new Map(); // parent -> Set(handler)
  const call = async (fn, args) => {
    try { return await rpc(fn, { p_token: token, ...args }); } catch (e) {
      if (e.code === 'not_member') onKicked?.();
      if (e.code === 'invalid_argument' && e.message === 'locked') onLockedWrite?.();
      throw e;
    }
  };
  // a change seen here (own write, or a teammate's broadcast) goes to every listener at once
  const deliver = (path, data) => {
    for (const f of docSubs.get(path) || []) f(data);
    for (const h of colSubs.get(parentOf(path)) || []) h(path, data);
  };
  const SMALL = 60000;
  const onDoc = async ({ payload }) => {
    if (!payload || typeof payload.path !== 'string') return;
    if ('data' in payload) { deliver(payload.path, payload.data); return; }
    if (payload.gone) { deliver(payload.path, null); return; }
    if (!docSubs.has(payload.path) && !colSubs.has(parentOf(payload.path))) return;
    try { deliver(payload.path, await call('doc_get', { p_path: payload.path })); } catch { /* the next poll catches up */ }
  };
  // Changes and live editing (cursors, drags) travel on one channel per team: a group, or someone's
  // My ERD. The server hands its name only to those allowed to read the team, so another group
  // cannot listen in. The class channel carries who is where (presence) and nothing of the ERDs.
  const teamOf = (path) => (/^teams\/(t[0-9a-f]{2,120})(?:\/|$)/.exec(path || '') || [])[1] || null;
  const teamChans = new Map(); // team key -> Promise<channel | null>
  const teamChannel = (k) => {
    if (!k) return Promise.resolve(null);
    if (!teamChans.has(k)) {
      teamChans.set(k, call('team_room', { p_team: k }).then((name) => {
        if (!name) return null;
        const ch = sb.channel(`erd-${name}`, { config: { broadcast: { self: false, ack: false } } });
        ch.on('broadcast', { event: 'doc' }, onDoc);
        ch.on('broadcast', { event: 'ev' }, ({ payload }) => onEv(payload, false));
        ch.subscribe((status) => { if (status === 'SUBSCRIBED') catchUp(); });
        return ch;
      }).catch(() => { teamChans.delete(k); return null; }));
    }
    return teamChans.get(k);
  };
  const announce = (path, data) => {
    const body = data != null && JSON.stringify(data).length < SMALL ? { path, data } : { path, fetch: data != null, gone: data == null };
    teamChannel(teamOf(path)).then((ch) => ch?.send({ type: 'broadcast', event: 'doc', payload: body })).catch(() => {});
  };
  // pages from before per-team channels still announce on the class channel
  channel.on('broadcast', { event: 'doc' }, onDoc);

  // Reconcile after a dropped socket or a background tab returning to the foreground.
  const readers = new Set();
  const catchUp = () => { for (const refresh of readers) refresh(); };
  const visible = () => { if (!document.hidden) catchUp(); };
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('online', catchUp);

  // ---------------------------------------------------------------- db
  const docRef = (path) => ({
    path, id: idOf(path),
    get: async () => snapDoc(path, await call('doc_get', { p_path: path })),
    set: async (body) => { await call('doc_set', { p_path: path, p_data: body }); deliver(path, body); announce(path, body); },
    delete: async () => { await call('doc_delete', { p_path: path }); deliver(path, null); announce(path, null); },
    onSnapshot: (next, onErr) => {
      let last; let alive = true;
      const emit = (d) => { const s = JSON.stringify(d ?? null); if (s === last) return; last = s; next(snapDoc(path, d ?? null)); };
      let revision = 0;
      const receive = data => { revision++; emit(data); };
      const set = docSubs.get(path) || new Set(); set.add(receive); docSubs.set(path, set);
      teamChannel(teamOf(path));
      const poll = async () => {
        const start = ++revision;
        try {
          const data = await call('doc_get', { p_path: path });
          if (alive && revision === start) emit(data);
        } catch (e) { if (alive && last === undefined) onErr?.(e); }
      };
      readers.add(poll);
      poll();
      const t = setInterval(poll, 20000);
      return () => { alive = false; clearInterval(t); readers.delete(poll); set.delete(receive); if (!set.size) docSubs.delete(path); };
    },
  });

  const collection = (parent) => {
    let order = null; let desc = false; let lim = 1000;
    const list = async () => {
      const rows = await call('doc_list', { p_parent: parent, p_order: order, p_desc: desc, p_limit: lim });
      return (rows || []).map((r) => [r.path, r.data]);
    };
    const sorted = (map) => {
      let arr = [...map.entries()];
      if (order) arr.sort((a, b) => { const x = a[1]?.[order] ?? 0, y = b[1]?.[order] ?? 0; return (x > y ? 1 : x < y ? -1 : 0) * (desc ? -1 : 1); });
      return arr.slice(0, lim).map(([p, d]) => snapDoc(p, d));
    };
    const q = {
      orderBy: (f, dir) => { order = f; desc = dir === 'desc'; return q; },
      limit: (n) => { lim = n; return q; },
      doc: (id) => docRef(`${parent}/${id}`),
      get: async () => { const docs = (await list()).map(([p, d]) => snapDoc(p, d)); return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: { fromCache: false } }; },
      onSnapshot: (next, onErr) => {
        let cache = new Map(); let alive = true; let loaded = false;
        const send = (changes) => { const docs = sorted(cache); next({ docs, size: docs.length, empty: !docs.length, docChanges: () => changes, metadata: { fromCache: false, hasPendingWrites: false } }); };
        // A slow list response must never roll back newer broadcasts, even on first load.
        let pending = null, again = false;
        const onChange = (path, data) => {
          if (pending) pending.set(path, data);
          if (!loaded) return;
          const had = cache.has(path);
          const before = had ? JSON.stringify(cache.get(path)) : null;
          if (data == null) { if (!had) return; const old = cache.get(path); cache.delete(path); send([{ type: 'removed', doc: snapDoc(path, old) }]); return; }
          if (had && before === JSON.stringify(data)) return;
          cache.set(path, data);
          send([{ type: had ? 'modified' : 'added', doc: snapDoc(path, data) }]);
        };
        const set = colSubs.get(parent) || new Set(); set.add(onChange); colSubs.set(parent, set);
        teamChannel(teamOf(parent));
        // the full list now and then: covers a missed broadcast or a dropped connection
        const read = async () => {
          pending = new Map();
          let rows;
          try { rows = await list(); } catch (e) { if (alive && !loaded) onErr?.(e); return; }
          if (!alive) return;
          const fresh = new Map(rows);
          for (const [path, data] of pending) {
            if (data == null) fresh.delete(path);
            else fresh.set(path, data);
          }
          const changes = [];
          for (const [p, d] of fresh) {
            if (!cache.has(p)) changes.push({ type: 'added', doc: snapDoc(p, d) });
            else if (JSON.stringify(cache.get(p)) !== JSON.stringify(d)) changes.push({ type: 'modified', doc: snapDoc(p, d) });
          }
          // a limited list only proves absence inside the window it returned
          if (rows.length < lim || !order) for (const [p, d] of cache) if (!fresh.has(p)) changes.push({ type: 'removed', doc: snapDoc(p, d) });
          if (rows.length < lim || !order) cache = fresh; else for (const [p, d] of fresh) cache.set(p, d);
          if (changes.length || !loaded) { loaded = true; send(changes); }
        };
        let t;
        const refresh = async () => {
          if (!alive) return;
          if (pending) { again = true; return; }
          clearTimeout(t);
          try { await read(); } finally {
            pending = null;
            const delay = !loaded || !joined ? 3000 : parent.endsWith('/items') ? 5000 : 15000;
            if (alive) t = setTimeout(refresh, again ? 0 : delay);
            again = false;
          }
        };
        readers.add(refresh);
        refresh();
        const stop = () => {
          alive = false;
          clearTimeout(t);
          readers.delete(refresh);
          set.delete(onChange);
          if (!set.size) colSubs.delete(parent);
        };
        stop.refresh = refresh;
        return stop;
      },
    };
    return q;
  };
  const db = { doc: docRef, collection };

  // ---------------------------------------------------------------- room
  const peerFns = []; const topicFns = {};
  let mine = {}; let joined = false;
  // Presence tracks membership only. Keep recent broadcast snapshots while
  // Realtime rebuilds presence_state, including after a background tab rejoins.
  const recent = new Map();
  const peers = () => {
    const now = performance.now();
    const state = new Map();
    for (const [key, metas] of Object.entries(channel.presenceState())) {
      const p = metas.at(-1)?.p;
      if (p?.nick) state.set(key, p);
    }
    for (const [key, entry] of recent) {
      if (now-entry.at < 18000) state.set(key, entry.p);
      else recent.delete(key);
    }
    state.set(myKey, mine);
    return [...state].map(([peer, presence]) => ({
      peer, presence, kind: 'viewer', sameTab: peer === myKey, isMe: peer === myKey,
    }));
  };
  const firePeers = () => { const list = peers(); for (const f of peerFns) f({ peers: list }); };
  // who is where goes to the whole class; everything else only to the team being edited
  const broadcast = (topic, data) => {
    if (topic === 'peer') { if (joined) channel.send({ type: 'broadcast', event: 'ev', payload: { topic, data, from: myKey } }).catch(() => {}); return; }
    if (!joined || !mine.team) return;
    teamChannel(mine.team).then((ch) => ch?.send({ type: 'broadcast', event: 'ev', payload: { topic, data, from: myKey } })).catch(() => {});
  };
  let trackTimer;
  function trackMember() {
    clearTimeout(trackTimer);
    if (!joined || !mine.nick) return;
    const { team, teamName, nick, dia } = mine;
    channel.track({ p: { team, teamName, nick, dia } }).then(status => {
      if (joined && status !== 'ok') trackTimer = setTimeout(trackMember, 3000);
    }).catch(() => { if (joined) trackTimer = setTimeout(trackMember, 3000); });
  }
  // Request one snapshot from existing tabs on join, even if presence sync is empty.
  let requestingPeers = true;
  const announcePeer = () => {
    if (!joined || !mine.nick) return;
    broadcast('peer', requestingPeers ? { ...mine, requestPeers:true } : mine);
    requestingPeers = false;
  };
  const resume = () => {
    if (document.hidden) return;
    if (!sb.realtime.isConnected()) sb.realtime.connect();
    if (joined) { trackMember(); announcePeer(); }
  };
  window.addEventListener('online', resume);
  document.addEventListener('visibilitychange', resume);
  const heartbeat = setInterval(() => {
    announcePeer();
    if ([...recent.values()].some(entry => performance.now()-entry.at >= 18000)) firePeers();
  }, 6000);
  channel.on('presence', { event: 'sync' }, firePeers);
  function onEv(payload, fromClass) {
    if (!payload || typeof payload.topic !== 'string') return;
    const {topic, data, from} = payload;
    if (from === myKey || typeof from !== 'string') return;
    if (topic === 'peer') {
      if (!fromClass) return;
      if (typeof data?.nick !== 'string' || !data.nick) return;
      const previous = recent.get(from);
      recent.set(from, {p:data, at:performance.now()});
      if (data.requestPeers && !previous?.p.requestPeers) announcePeer();
      if (!previous || JSON.stringify(previous.p) !== JSON.stringify(data)) firePeers();
      return;
    }
    if (topic === 'cur' || topic === 'mv') {
      const entry = recent.get(from);
      if (entry && data?.t === entry.p.team && data.d === entry.p.dia) {
        entry.at = performance.now();
        entry.p.cur = data.cur;
      }
    }
    if (Object.hasOwn(topicFns,topic)) for (const f of topicFns[topic]) f({ data, from });
  }
  channel.on('broadcast', { event: 'ev' }, ({ payload }) => onEv(payload, true));
  const room = {
    presence: async (p) => {
      const changed = ['team','teamName','nick','dia'].some(key => mine[key] !== p[key]);
      mine = { ...p };
      if (mine.team) teamChannel(mine.team); // listen to the team being edited
      firePeers();
      announcePeer();
      if (changed) trackMember();
    },
    onPeers: (f) => { peerFns.push(f); setTimeout(() => f({ peers: peers() }), 0); return () => {}; },
    emit: async (topic, data) => {
      if (topic === 'cur' || topic === 'mv') mine.cur = data.cur;
      broadcast(topic, data);
    },
    on: (topic, f) => { (topicFns[topic] ||= []).push(f); return () => {}; },
  };
  channel.subscribe((status) => {
    joined = status === 'SUBSCRIBED';
    if (joined) { requestingPeers = true; trackMember(); announcePeer(); }
    catchUp();
  });

  // ---------------------------------------------------------------- downloads (an ordinary site may start them)
  const downloads = {
    save: async ({ filename, data }) => {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return { ok: true };
    },
  };
  return { db, room, downloads, channel, close: () => {
    document.removeEventListener('visibilitychange', visible);
    window.removeEventListener('online', catchUp);
    clearTimeout(trackTimer);
    clearInterval(heartbeat);
    window.removeEventListener('online', resume);
    document.removeEventListener('visibilitychange', resume);
    for (const p of teamChans.values()) p.then((ch) => ch && sb.removeChannel(ch)).catch(() => {});
    return sb.removeChannel(channel);
  } };
}
