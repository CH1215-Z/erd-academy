// Detours for relation lines whose usual path would run across another table.
// The usual path stays as it is when nothing is in the way. Otherwise the line keeps its short
// stubs at both tables and finds a way between them on a sparse grid built from the edges of the
// nearby tables (horizontal and vertical moves, few turns), and its corners are then cut at 45
// degrees where there is room. When no way exists the usual path is kept and runs behind.

const MARGIN = 14;   // clearance kept around tables
const STUB = 22;     // straight part at each end
const TURN = 60;     // a turn costs as much as this many pixels of line
const REACH = 240;   // how far around the two ends a detour may wander

// does segment a-b cross the inside of box r (touching its border is fine)?
function crosses([x1, y1], [x2, y2], r, pad = 0) {
  const L = r.x - pad, R = r.x + r.w + pad, T = r.y - pad, B = r.y + r.h + pad;
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-9) return q > 1e-9;
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  if (!clip(-dx, x1 - L) || !clip(dx, R - x1) || !clip(-dy, y1 - T) || !clip(dy, B - y1)) return false;
  if (t1 - t0 < 1e-6) return false;
  const mx = x1 + dx * (t0 + t1) / 2, my = y1 + dy * (t0 + t1) / 2;
  return mx > L + 0.5 && mx < R - 0.5 && my > T + 0.5 && my < B - 0.5;
}

const hits = (pts, boxes, pad = 0) => pts.some((q, i) => i && boxes.some((r) => crosses(pts[i - 1], q, r, pad)));

// drop points that sit on a straight run
function simplify(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const q = pts[i], o = out[out.length - 1];
    if (Math.abs(q[0] - o[0]) < 0.01 && Math.abs(q[1] - o[1]) < 0.01) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2];
      const cross = (o[0] - a[0]) * (q[1] - o[1]) - (o[1] - a[1]) * (q[0] - o[0]);
      if (Math.abs(cross) < 0.01) { out[out.length - 1] = q; continue; }
    }
    out.push(q);
  }
  return out;
}

// shortest way with few turns from a to b over the grid; null when walled in
function search(a, aDir, b, bDir, boxes) {
  const xs = new Set([a[0], b[0]]), ys = new Set([a[1], b[1]]);
  const lo = [Math.min(a[0], b[0]) - REACH, Math.min(a[1], b[1]) - REACH];
  const hi = [Math.max(a[0], b[0]) + REACH, Math.max(a[1], b[1]) + REACH];
  xs.add(lo[0]); xs.add(hi[0]); ys.add(lo[1]); ys.add(hi[1]);
  for (const r of boxes) {
    for (const x of [r.x - MARGIN, r.x + r.w + MARGIN]) if (x > lo[0] && x < hi[0]) xs.add(x);
    for (const y of [r.y - MARGIN, r.y + r.h + MARGIN]) if (y > lo[1] && y < hi[1]) ys.add(y);
  }
  const X = [...xs].sort((p, q) => p - q), Y = [...ys].sort((p, q) => p - q);
  const nx = X.length, ny = Y.length;
  const inside = (x, y) => boxes.some((r) => x > r.x - MARGIN + 0.5 && x < r.x + r.w + MARGIN - 0.5 && y > r.y - MARGIN + 0.5 && y < r.y + r.h + MARGIN - 0.5);
  const free = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) free[j * nx + i] = inside(X[i], Y[j]) ? 0 : 1;
  const si = X.indexOf(a[0]), sj = Y.indexOf(a[1]), gi = X.indexOf(b[0]), gj = Y.indexOf(b[1]);
  if (!free[sj * nx + si] || !free[gj * nx + gi]) return null;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const dirOf = ([dx, dy]) => DIRS.findIndex(([u, v]) => u === Math.sign(dx) && v === Math.sign(dy));
  const d0 = dirOf(aDir), dEnd = dirOf([-bDir[0], -bDir[1]]);
  // an edge between neighbouring grid points is open when its middle is outside every table
  const open = (i, j, k) => {
    const [u, v] = DIRS[k];
    const i2 = i + u, j2 = j + v;
    if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= ny || !free[j2 * nx + i2]) return false;
    return !inside((X[i] + X[i2]) / 2, (Y[j] + Y[j2]) / 2);
  };
  const N = nx * ny * 4;
  const cost = new Float64Array(N).fill(Infinity), from = new Int32Array(N).fill(-1);
  const h = (i, j) => Math.abs(X[i] - b[0]) + Math.abs(Y[j] - b[1]);
  const heap = [];
  const push = (s, f) => {
    heap.push([f, s]);
    for (let n = heap.length - 1; n > 0;) { const m = (n - 1) >> 1; if (heap[m][0] <= heap[n][0]) break; [heap[m], heap[n]] = [heap[n], heap[m]]; n = m; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let n = 0; ;) {
        const l = 2 * n + 1, r = l + 1;
        let m = n;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === n) break;
        [heap[m], heap[n]] = [heap[n], heap[m]]; n = m;
      }
    }
    return top;
  };
  const start = (sj * nx + si) * 4 + d0;
  cost[start] = 0;
  push(start, h(si, sj));
  let best = -1, bestCost = Infinity;
  while (heap.length) {
    const [f, s] = pop();
    if (f >= bestCost) break;
    const k = s & 3, cell = s >> 2, i = cell % nx, j = (cell / nx) | 0;
    if (i === gi && j === gj) {
      const total = cost[s] + (k === dEnd ? 0 : TURN);
      if (total < bestCost) { bestCost = total; best = s; }
      continue;
    }
    for (let k2 = 0; k2 < 4; k2++) {
      if ((k2 ^ 1) === k && (k2 >> 1) === (k >> 1)) continue; // no U-turns
      if (!open(i, j, k2)) continue;
      const [u, v] = DIRS[k2];
      const i2 = i + u, j2 = j + v;
      const s2 = ((j2 * nx + i2) << 2) + k2;
      const c2 = cost[s] + Math.abs(X[i2] - X[i]) + Math.abs(Y[j2] - Y[j]) + (k2 === k ? 0 : TURN);
      if (c2 < cost[s2]) { cost[s2] = c2; from[s2] = s; push(s2, c2 + h(i2, j2)); }
    }
  }
  if (best < 0) return null;
  const pts = [];
  for (let s = best; s >= 0; s = from[s]) { const cell = s >> 2; pts.push([X[cell % nx], Y[(cell / nx) | 0]]); }
  return simplify(pts.reverse());
}

// cut each corner at 45 degrees, as deep as the neighbouring runs and the tables allow
function bevel(pts, boxes) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1], o = pts[i], c = pts[i + 1];
    const la = Math.hypot(o[0] - a[0], o[1] - a[1]), lc = Math.hypot(c[0] - o[0], c[1] - o[1]);
    let cut = Math.min(40, la / 2, lc / 2);
    for (; cut >= 4; cut /= 2) {
      const p = [o[0] + (a[0] - o[0]) / la * cut, o[1] + (a[1] - o[1]) / la * cut];
      const q = [o[0] + (c[0] - o[0]) / lc * cut, o[1] + (c[1] - o[1]) / lc * cut];
      if (!boxes.some((r) => crosses(p, q, r, 2))) { out.push(p, q); break; }
    }
    if (cut < 4) out.push(o);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

const cache = new Map();

// path: the usual points from start to end; pDir/cDir: which way each end leaves its table
export function avoidTables(path, pDir, cDir, rects, fromId, toId) {
  const pts = path.pts;
  const others = [];
  for (const [id, r] of Object.entries(rects)) if (!r.shape && id !== fromId && id !== toId) others.push(r);
  if (!others.length || !hits(pts, others)) return path;
  const start = pts[0], end = pts[pts.length - 1];
  const a = [start[0] + pDir[0] * STUB, start[1] + pDir[1] * STUB];
  const b = [end[0] + cDir[0] * STUB, end[1] + cDir[1] * STUB];
  const lo = [Math.min(a[0], b[0]) - REACH, Math.min(a[1], b[1]) - REACH];
  const hi = [Math.max(a[0], b[0]) + REACH, Math.max(a[1], b[1]) + REACH];
  const near = Object.entries(rects).filter(([, r]) => !r.shape && r.x < hi[0] && r.x + r.w > lo[0] && r.y < hi[1] && r.y + r.h > lo[1]).map(([, r]) => r);
  const key = JSON.stringify([a, b, pDir, cDir, near.map((r) => [r.x, r.y, r.w, r.h])]);
  let way = cache.get(key);
  if (way === undefined) {
    way = search(a, pDir, b, cDir, near);
    if (way) way = bevel(way, near);
    if (cache.size > 400) cache.clear();
    cache.set(key, way);
  }
  if (!way) return path;
  return { ...path, pts: [start, ...way, end] };
}
