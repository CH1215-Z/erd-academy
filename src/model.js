// A diagram seen as separate items (one table, one relation, one shape …), each with a
// stable key. Team sync stores one document per item, so two people editing different
// items never overwrite each other; undo and redo patch only the items a step changed.

export const ARRAYS = { dm: 'domains', tb: 'tables', rl: 'relations', mm: 'memos', sh: 'shapes', ln: 'links', ms: 'msgs' };

const SAFE = /^[A-Za-z0-9_.@+-]{1,140}$/;
const hex = (s) => Array.from(new TextEncoder().encode(s)).map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (h) => new TextDecoder().decode(new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16))));

export function keyOf(prefix, id) {
  const s = String(id);
  return SAFE.test(s) ? `${prefix}~${s}` : `${prefix}~~${hex(s).slice(0, 280)}`;
}
export function parseKey(key) {
  if (key === 'meta') return { prefix: 'meta' };
  const i = key.indexOf('~');
  const prefix = key.slice(0, i);
  const rest = key.slice(i + 1);
  return { prefix, id: rest.startsWith('~') ? unhex(rest.slice(1)) : rest };
}

// the shared part of the diagram's own settings; view, palette and grid stay personal
const metaOf = (d) => ({ name: d.name || '', description: d.description || '', seqNumbers: d.seqNumbers !== false, dialect: d.settings?.dialect || 'mysql', tags: d.tags || [], thumb: d.thumb || '',
  // the project's requirements, only when there are some (older diagrams keep the same meta)
  ...(d.settings?.requirements ? { requirements: d.settings.requirements } : {}) });

export function itemsOf(d) {
  const m = new Map();
  m.set('meta', JSON.stringify(metaOf(d)));
  for (const [p, arr] of Object.entries(ARRAYS)) for (const x of d[arr] || []) m.set(keyOf(p, x.id), JSON.stringify(x));
  return m;
}

export function setItem(d, key, obj) {
  const { prefix, id } = parseKey(key);
  if (prefix === 'meta') {
    if (!obj) return;
    d.name = obj.name; d.description = obj.description; d.seqNumbers = obj.seqNumbers;
    d.settings ||= {}; d.settings.dialect = obj.dialect || 'mysql'; d.tags = obj.tags || []; d.thumb = obj.thumb || '';
    if (obj.requirements) d.settings.requirements = obj.requirements; else delete d.settings.requirements;
    return;
  }
  const arrName = ARRAYS[prefix];
  if (!arrName) return;
  const arr = (d[arrName] ||= []);
  const i = arr.findIndex((x) => String(x.id) === id);
  if (!obj) { if (i >= 0) arr.splice(i, 1); return; }
  if (i >= 0) arr[i] = obj; else arr.push(obj);
}

// move items into the order another version of the diagram has them in
export function orderLike(d, ref) {
  for (const arr of Object.values(ARRAYS)) {
    const pos = new Map((ref[arr] || []).map((x, i) => [x.id, i]));
    if (!d[arr]) continue;
    d[arr] = d[arr].map((x, i) => [x, pos.has(x.id) ? pos.get(x.id) : 1e6 + i]).sort((a, b) => a[1] - b[1]).map((a) => a[0]);
  }
}

// Bring d from version `from` to version `to`, touching only the items that differ between them.
export function patch(d, from, to) {
  const F = itemsOf(from), T = itemsOf(to);
  const keys = new Set([...F.keys(), ...T.keys()]);
  for (const k of keys) {
    if (F.get(k) === T.get(k)) continue;
    setItem(d, k, T.has(k) ? JSON.parse(T.get(k)) : null);
  }
  orderLike(d, to);
}

// three-way merge: keep what we changed since `base`, take the rest from `remote`
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function merge3(base, local, remote) {
  if (same(local, base)) return remote;
  if (same(remote, base)) return local;
  if (isObj(local) && isObj(remote)) {
    const b = isObj(base) ? base : {};
    const out = {};
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const v = merge3(b[k], local[k], remote[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  // lists of things with ids (a table's columns, a relation's column pairs): merge per id
  const idList = (a) => Array.isArray(a) && a.every((x) => isObj(x) && x.id != null);
  if (idList(local) && idList(remote)) {
    const bm = new Map((idList(base) ? base : []).map((x) => [x.id, x]));
    const lm = new Map(local.map((x) => [x.id, x]));
    const rm = new Map(remote.map((x) => [x.id, x]));
    const out = [];
    const seen = new Set();
    // local order wins for what the local side moved; new remote items keep their place
    for (const x of local) {
      const r = rm.get(x.id), bx = bm.get(x.id);
      if (!r) { if (!bx) out.push(x); continue; } // deleted remotely unless we just added it
      out.push(merge3(bx, x, r)); seen.add(x.id);
    }
    remote.forEach((r, i) => {
      if (seen.has(r.id) || lm.has(r.id)) return;
      if (bm.has(r.id)) return; // we deleted it
      out.splice(Math.min(i, out.length), 0, r);
    });
    return out;
  }
  return local; // both changed the same value: ours is the newer edit on this screen
}
