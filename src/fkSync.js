// Foreign key columns that no longer match the parent key they copy. The type always follows the
// parent (a foreign key must hold the same values). The logical name follows it only when the
// column plays the same role, i.e. has the parent's column name: START_NODE_ID and END_NODE_ID
// both point at NODE_ID but keep their own names ("시작 지점", "도착 지점"), so they are listed
// as roles and left alone unless asked. A relation with keepNames never takes the parent's names.
import { colType } from './render.js';

export function fkSyncPlan(d, { roles = false } = {}) {
  const out = [];
  const byId = new Map((d.tables || []).map((t) => [t.id, t]));
  for (const r of d.relations || []) {
    const p = byId.get(r.from), c = byId.get(r.to);
    if (!p || !c) continue;
    for (const pair of r.cols || []) {
      const pc = p.columns.find((x) => x.id === pair.parent), cc = c.columns.find((x) => x.id === pair.child);
      if (!pc || !cc) continue;
      const base = { rel: r.id, table: c.physical, column: cc.physical, parent: `${p.physical}.${pc.physical}` };
      const pt = colType(d, pc), ct = colType(d, cc);
      if (String(pt) !== String(ct) || (pc.domainId || '') !== (cc.domainId || '')) out.push({ ...base, field: 'type', from: ct, to: pt, role: false, on: true });
      const want = pc.logical || pc.physical;
      if ((cc.logical || cc.physical) === want) continue;
      const role = r.from === r.to || cc.physical.toLowerCase() !== pc.physical.toLowerCase();
      if (r.keepNames) { if (roles) out.push({ ...base, field: 'logical', from: cc.logical, to: want, role, kept: true, on: false }); continue; }
      if (role && !roles) continue;
      out.push({ ...base, field: 'logical', from: cc.logical, to: want, role, on: !role });
    }
  }
  return out;
}

// apply the chosen lines of a plan; returns how many columns changed
export function applyFkSync(d, items) {
  let n = 0;
  const byId = new Map((d.tables || []).map((t) => [t.id, t]));
  for (const it of items) {
    const r = (d.relations || []).find((x) => x.id === it.rel);
    if (!r) continue;
    const p = byId.get(r.from), c = byId.get(r.to);
    for (const pair of r.cols) {
      const pc = p?.columns.find((x) => x.id === pair.parent), cc = c?.columns.find((x) => x.id === pair.child);
      if (!pc || !cc || cc.physical !== it.column) continue;
      if (it.field === 'type') { cc.type = pc.type; cc.domainId = pc.domainId || ''; n++; }
      else if (it.field === 'logical') { cc.logical = pc.logical || pc.physical; n++; }
    }
  }
  return n;
}

// A key's logical name changed from `old`: the foreign keys that were still copying it follow.
export function followKeyName(d, t, c, old) {
  for (const r of d.relations || []) {
    if (r.from !== t.id || r.keepNames) continue;
    const child = (d.tables || []).find((x) => x.id === r.to);
    for (const pair of r.cols) {
      if (pair.parent !== c.id) continue;
      const cc = child?.columns.find((x) => x.id === pair.child);
      if (cc && cc !== c && cc.logical === old && cc.physical.toLowerCase() === c.physical.toLowerCase()) cc.logical = c.logical;
    }
  }
}
