// Fewer crossing relation lines: tables trade places (only where they still fit without touching
// anything) while that lowers the crossings and the lines drawn over other tables. The lines are
// the editor's own routes, so the count is what the student sees.
import { relationPath, connectionPorts } from './render.js';
import { overlap, segCross, segThroughBox } from './api/erd-view.js';

// crossings between relation lines, lines over another table, and the total line length
export function lineStats(d, rects) {
  const ports = connectionPorts(d.relations, rects);
  const pairs = {};
  const paths = [];
  for (const r of d.relations) {
    const k = [r.from, r.to].sort().join('|');
    pairs[k] = (pairs[k] || 0) + 1;
    const g = relationPath(d, r, rects, pairs[k] - 1, ports);
    if (g) paths.push({ r, pts: g.pts });
  }
  let crossings = 0, through = 0, length = 0;
  for (const p of paths) {
    for (let i = 1; i < p.pts.length; i++) length += Math.abs(p.pts[i][0] - p.pts[i - 1][0]) + Math.abs(p.pts[i][1] - p.pts[i - 1][1]);
    for (const t of d.tables) {
      if (t.id === p.r.from || t.id === p.r.to || !rects[t.id]) continue;
      if (p.pts.some((pt, i) => i && segThroughBox(p.pts[i - 1], pt, rects[t.id]))) through++;
    }
  }
  for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
    const a = paths[i].pts, b = paths[j].pts;
    for (let s = 1; s < a.length; s++) for (let u = 1; u < b.length; u++) if (segCross(a[s - 1], a[s], b[u - 1], b[u])) crossings++;
  }
  return { crossings, through, length: Math.round(length) };
}

const cost = (s) => s.crossings + 3 * s.through + s.length / 20000;

// Returns the new top-left corner of each table that moved, and the counts before and after.
// ids: the tables that may move (default all); budget: milliseconds to spend.
export function untangle(d, rects, { ids = null, budget = 1500, gap = 24 } = {}) {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const start = now();
  const R = {};
  for (const [k, v] of Object.entries(rects)) R[k] = { ...v };
  const movable = d.tables.filter((t) => R[t.id] && (!ids || ids.has(t.id))).map((t) => t.id);
  const all = d.tables.map((t) => t.id).filter((id) => R[id]);
  const before = lineStats(d, R);
  let best = cost(before);
  const fits = (id) => all.every((o) => o === id || !overlap(R[id], R[o], gap));
  let improved = true, pass = 0;
  while (improved && pass < 8 && now() - start < budget) {
    improved = false; pass++;
    for (let i = 0; i < movable.length && now() - start < budget; i++) {
      for (let j = i + 1; j < movable.length; j++) {
        const a = R[movable[i]], b = R[movable[j]];
        const ax = a.x, ay = a.y, bx = b.x, by = b.y;
        // trade places by centre, so tables of different sizes keep their spot in the picture
        a.x = Math.round(bx + b.w / 2 - a.w / 2); a.y = Math.round(by + b.h / 2 - a.h / 2);
        b.x = Math.round(ax + a.w / 2 - b.w / 2); b.y = Math.round(ay + a.h / 2 - b.h / 2);
        if (a.x >= 0 && a.y >= 0 && b.x >= 0 && b.y >= 0 && fits(movable[i]) && fits(movable[j])) {
          const c = cost(lineStats(d, R));
          if (c < best - 1e-9) { best = c; improved = true; continue; }
        }
        a.x = ax; a.y = ay; b.x = bx; b.y = by;
      }
    }
  }
  const after = lineStats(d, R);
  const moves = {};
  for (const id of movable) if (R[id].x !== rects[id].x || R[id].y !== rects[id].y) moves[id] = { x: R[id].x, y: R[id].y };
  return { before, after, moves };
}
