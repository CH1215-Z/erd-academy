// Lists that live beside a diagram: snapshots, the change log and comments.
// On a team diagram they are documents under teams/<team>/diagrams/<id>/<name>, so every
// teammate sees the same list as it changes; otherwise they stay in this browser.

const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function createStore(team, name, { localKey, limit = 200, onChange = () => {}, onError = () => {} }) {
  let items = [];
  let unsub = null;
  let col = null;
  const S = {
    get shared() { return !!col; },
    list: () => items,
    get: (id) => items.find((x) => x.id === id),
  };
  const readLocal = () => {
    try {
      const a = JSON.parse(localStorage.getItem(localKey()) || '[]');
      return Array.isArray(a) ? a.map((x, i) => ({ ...x, id: x.id || `l${i}_${x.time || 0}`, at: x.at || x.time || 0 })) : [];
    } catch { return []; }
  };
  const writeLocal = () => {
    try { localStorage.setItem(localKey(), JSON.stringify(items.slice(0, limit))); } catch { onError({ code: 'quota_exceeded' }); }
  };
  const sortDesc = () => items.sort((a, b) => (b.at || 0) - (a.at || 0));

  S.reset = () => {
    if (unsub) { try { unsub(); } catch { /* gone */ } }
    unsub = null;
    col = team.col ? team.col(name) : null;
    if (col) {
      items = [];
      unsub = col.orderBy('at', 'desc').limit(limit).onSnapshot((snap) => {
        items = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        sortDesc();
        onChange();
      }, () => {});
    } else {
      items = readLocal();
      sortDesc();
    }
    onChange();
  };

  const clean = (o) => { const c = { ...o }; delete c.id; return c; };
  S.add = async (obj) => {
    const id = rid(name[0]);
    const doc = { ...obj, at: obj.at || Date.now() };
    if (col) {
      // shown at once; the listener confirms it
      items.unshift({ ...doc, id }); onChange();
      try { await col.doc(id).set(doc); } catch (e) { items = items.filter((x) => x.id !== id); onChange(); onError(e); return null; }
      if (items.length >= limit) for (const old of items.slice(limit - 10)) col.doc(old.id).delete().catch(() => {});
    } else {
      items.unshift({ ...doc, id }); writeLocal(); onChange();
    }
    return id;
  };
  S.update = async (id, patch) => {
    const cur = S.get(id);
    if (!cur) return;
    const next = { ...cur, ...patch };
    Object.assign(cur, patch); onChange();
    if (col) { try { await col.doc(id).set(clean(next)); } catch (e) { onError(e); } } else writeLocal();
  };
  S.remove = async (id) => {
    items = items.filter((x) => x.id !== id); onChange();
    if (col) { try { await col.doc(id).delete(); } catch (e) { onError(e); } } else writeLocal();
  };
  return S;
}

// what one edit changed, item by item: { key: [before, after] } (JSON strings, null = absent)
export function changesOf(itemsBefore, itemsAfter) {
  const ch = {};
  for (const [k, v] of itemsAfter) if (itemsBefore.get(k) !== v) ch[k] = [itemsBefore.get(k) ?? null, v];
  for (const [k, v] of itemsBefore) if (!itemsAfter.has(k)) ch[k] = [v, null];
  return ch;
}

export function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return '방금';
  if (s < 3600) return `${Math.round(s / 60)}분 전`;
  if (s < 86400) return `${Math.round(s / 3600)}시간 전`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)}일 전`;
  return new Date(t).toLocaleDateString();
}
