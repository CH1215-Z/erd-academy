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
  const channel = sb.channel(`erd-${roomKey}`, { config: { broadcast: { self: false, ack: false }, presence: { key: myKey } } });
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
  const announce = (path, data) => {
    const body = data != null && JSON.stringify(data).length < SMALL ? { path, data } : { path, fetch: data != null, gone: data == null };
    channel.send({ type: 'broadcast', event: 'doc', payload: body }).catch(() => {});
  };
  channel.on('broadcast', { event: 'doc' }, async ({ payload }) => {
    if (!payload || typeof payload.path !== 'string') return;
    if ('data' in payload) { deliver(payload.path, payload.data); return; }
    if (payload.gone) { deliver(payload.path, null); return; }
    if (!docSubs.has(payload.path) && !colSubs.has(parentOf(payload.path))) return;
    try { deliver(payload.path, await call('doc_get', { p_path: payload.path })); } catch { /* the next poll catches up */ }
  });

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
  const peers = () => {
    const st = channel.presenceState();
    const out = [];
    for (const [key, metas] of Object.entries(st)) {
      const m = metas[metas.length - 1] || {};
      out.push({ peer: key, isMe: key === myKey, sameTab: key === myKey, kind: 'viewer', presence: key === myKey ? mine : (m.p || {}) });
    }
    if (!out.some((p) => p.isMe)) out.push({ peer: myKey, isMe: true, sameTab: true, kind: 'viewer', presence: mine });
    return out;
  };
  const firePeers = () => { const list = peers(); for (const f of peerFns) f({ peers: list }); };
  channel.on('presence', { event: 'sync' }, firePeers);
  channel.on('broadcast', { event: 'ev' }, ({ payload }) => {
    if (!payload || typeof payload.topic !== 'string') return;
    for (const f of topicFns[payload.topic] || []) f({ data: payload.data, from: payload.from });
  });
  let trackTimer = null;
  const room = {
    presence: async (p) => {
      mine = { ...(p || {}) };
      firePeers();
      if (!joined) return;
      clearTimeout(trackTimer);
      trackTimer = setTimeout(() => channel.track({ p: mine }).catch(() => {}), 60);
    },
    onPeers: (f) => { peerFns.push(f); setTimeout(() => f({ peers: peers() }), 0); return () => {}; },
    emit: async (topic, data) => { channel.send({ type: 'broadcast', event: 'ev', payload: { topic, data, from: myKey } }).catch(() => {}); },
    on: (topic, f) => { (topicFns[topic] ||= []).push(f); return () => {}; },
  };
  channel.subscribe((status) => {
    joined = status === 'SUBSCRIBED';
    if (joined) channel.track({ p: mine }).catch(() => {});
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
    return sb.removeChannel(channel);
  } };
}
