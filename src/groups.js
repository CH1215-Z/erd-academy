// Table groups: a group box (shape kind 'group') holds the tables whose top-left corner lies
// inside it. Shared by the editor and the AI tools, so both count members the same way.

export const GROUP_PAD = 30, GROUP_TOP = 44;
// outline colours of a group box (same names as the shape panel's border swatches)
export const GROUP_COLORS = ['default', 'blue', 'green', 'red', 'purple', 'orange', 'white'];

export const isGroupBox = (s) => !!s && s.kind === 'group';
export const inBox = (o, g) => o.x >= g.x && o.y >= g.y && o.x < g.x + g.w && o.y < g.y + g.h;
export const groupBoxesOf = (d) => (d.shapes || []).filter(isGroupBox);
export const membersOf = (d, g) => d.tables.filter((t) => inBox(t, g));

// the box around some tables (sizes from rects: { id: { w, h } })
export function boxAround(tables, rects) {
  const b = tables.reduce((a, t) => {
    const r = rects[t.id] || { w: 240, h: 140 };
    return { x1: Math.min(a.x1, t.x), y1: Math.min(a.y1, t.y), x2: Math.max(a.x2, t.x + r.w), y2: Math.max(a.y2, t.y + r.h) };
  }, { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
  return { x: Math.round(b.x1 - GROUP_PAD), y: Math.round(b.y1 - GROUP_TOP), w: Math.round(b.x2 - b.x1 + GROUP_PAD * 2), h: Math.round(b.y2 - b.y1 + GROUP_TOP + GROUP_PAD) };
}

// pack each group's tables into a small grid, fit the box, and put the boxes side by side.
// Locked boxes and locked tables stay. Returns the groups that were arranged.
export function packGroups(d, rects, { boxes = groupBoxesOf(d), gap = 80 } = {}) {
  const G = 40;
  const todo = boxes.filter((g) => !g.locked);
  if (!todo.length) return [];
  const taken = new Set();
  const plan = todo.map((g) => {
    const members = membersOf(d, g).filter((t) => !taken.has(t.id) && !t.locked);
    members.forEach((t) => taken.add(t.id));
    return { g, members };
  });
  // tables outside every box, before anything moves
  const loose = d.tables.filter((t) => !t.locked && !groupBoxesOf(d).some((g) => inBox(t, g)));
  let x = Math.min(...todo.map((g) => g.x));
  const y0 = Math.min(...todo.map((g) => g.y));
  for (const { g, members } of plan) {
    const per = Math.max(1, Math.ceil(Math.sqrt(members.length)));
    let cy = y0 + GROUP_TOP, maxW = 0;
    const sorted = [...members].sort((a, b) => a.y - b.y || a.x - b.x);
    for (let i = 0; i < sorted.length; i += per) {
      let cx = x + GROUP_PAD, h = 0;
      for (const t of sorted.slice(i, i + per)) {
        const r = rects[t.id] || { w: 260, h: 160 };
        t.x = Math.round(cx); t.y = Math.round(cy);
        cx += r.w + G; h = Math.max(h, r.h);
      }
      maxW = Math.max(maxW, cx - G - x - GROUP_PAD);
      cy += h + G;
    }
    g.x = Math.round(x); g.y = Math.round(y0);
    g.w = Math.round(Math.max(200, maxW + GROUP_PAD * 2));
    g.h = Math.round(Math.max(120, cy - G - y0 + GROUP_PAD));
    x += g.w + gap;
  }
  // tables outside every box that the new boxes now cover move to a row below them
  const all = groupBoxesOf(d);
  const hit = (t, g) => { const r = rects[t.id] || { w: 260, h: 160 }; return t.x < g.x + g.w && g.x < t.x + r.w && t.y < g.y + g.h && g.y < t.y + r.h; };
  let lx = Math.min(...todo.map((g) => g.x));
  const ly = Math.max(...all.map((g) => g.y + g.h)) + gap;
  for (const t of loose.filter((t) => todo.some((g) => hit(t, g))).sort((a, b) => a.x - b.x)) {
    t.x = Math.round(lx); t.y = Math.round(ly);
    lx += (rects[t.id] || { w: 260 }).w + 40;
  }
  return plan.map((p) => p.g);
}
