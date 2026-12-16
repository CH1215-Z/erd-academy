import { test, expect } from '@playwright/test';
import { relationPath } from '../src/render.js';

const rects = {
  parent:{x:133,y:121,w:327,h:114},
  upper:{x:708,y:296,w:326,h:114},
  lower:{x:635,y:420,w:326,h:160}
};
const edge = to => ({from:'parent',to,cols:[]});
const paths = list => {
  const relations = list.map(edge);
  return relations.map(r => relationPath({relations},r,rects).pts);
};
test('diagonal branches leave in geometric order regardless of creation order',()=>{
  const [upper,lower] = paths(['upper','lower']);
  expect(paths(['lower','upper'])).toEqual([lower,upper]);
  expect(lower[0][1]-upper[0][1]).toBeGreaterThanOrEqual(16);
  for (const [,a,b] of [upper,lower]) expect(b[0]-a[0]).toBe(b[1]-a[1]);
});
test('parallel lanes keep their order through a turn',()=>{
  const [a,b] = paths(['upper','upper']);
  expect(a[0][1]).toBeLessThan(b[0][1]);
  expect(a.at(-1)[0]).toBeGreaterThan(b.at(-1)[0]);
});
test('a far child gets one long straight leg and a 45-degree slant',()=>{
  // the layout of a parent at the top left and its child far down to the right
  const boxes = { p:{x:30,y:12,w:248,h:58}, c:{x:885,y:490,w:214,h:78} };
  const rel = {from:'p',to:'c',cols:[]};
  const [start, a, b, end] = relationPath({relations:[rel]},rel,boxes).pts;
  expect(a[1]).toBe(start[1]);
  expect(a[0]-start[0]).toBeGreaterThan(100);
  expect(Math.abs(b[0]-a[0])).toBeCloseTo(Math.abs(b[1]-a[1]));
  expect(b[0]).toBe(end[0]);
});

const crossesBox = (pts, r) => pts.some((q, i) => {
  if (!i) return false;
  const [x1, y1] = pts[i - 1], [x2, y2] = q;
  for (let t = 0.02; t < 1; t += 0.02) {
    const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
    if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return true;
  }
  return false;
});
const octilinear = pts => pts.slice(1).every((q, i) => {
  const dx = Math.abs(q[0] - pts[i][0]), dy = Math.abs(q[1] - pts[i][1]);
  return dx < 0.01 || dy < 0.01 || Math.abs(dx - dy) < 0.01;
});
test('a line goes around a table in its way, in straight and 45-degree runs',()=>{
  const boxes = { p:{x:0,y:100,w:200,h:120}, c:{x:700,y:100,w:200,h:120}, block:{x:330,y:60,w:220,h:220} };
  const rel = {from:'p',to:'c',cols:[]};
  const pts = relationPath({relations:[rel]},rel,boxes).pts;
  expect(crossesBox(pts, boxes.block)).toBe(false);
  expect(octilinear(pts)).toBe(true);
  // still leaves and enters its own tables straight
  expect(pts[1][1]).toBe(pts[0][1]);
  expect(pts.at(-2)[1]).toBe(pts.at(-1)[1]);
  expect(crossesBox(pts, boxes.p)).toBe(false);
  expect(crossesBox(pts, boxes.c)).toBe(false);
});
test('a free path is left as it was',()=>{
  const boxes = { p:{x:0,y:100,w:200,h:120}, c:{x:700,y:400,w:200,h:120}, aside:{x:0,y:700,w:200,h:120} };
  const rel = {from:'p',to:'c',cols:[]};
  const pts = relationPath({relations:[rel]},rel,boxes).pts;
  expect(pts).toHaveLength(4);
});
test('when there is no way around the line keeps its usual path',()=>{
  // the child is boxed in by tables on every side, packed tight
  const boxes = { p:{x:0,y:300,w:200,h:120}, c:{x:700,y:300,w:200,h:120},
    l:{x:560,y:150,w:110,h:420}, r:{x:930,y:150,w:110,h:420}, t:{x:560,y:120,w:480,h:150}, b:{x:560,y:450,w:480,h:150} };
  const rel = {from:'p',to:'c',cols:[]};
  const pts = relationPath({relations:[rel]},rel,boxes).pts;
  expect(pts.length).toBeLessThanOrEqual(4);
});
test('routing a busy diagram stays quick',()=>{
  const boxes = {}, relations = [];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) boxes[`t${i}_${j}`] = {x:i*320, y:j*260, w:220, h:80 + ((i*7+j*3)%5)*30};
  const ids = Object.keys(boxes);
  for (let k = 0; k < 50; k++) relations.push({id:'r'+k, from:ids[(k*7)%36], to:ids[(k*11+5)%36], cols:[]});
  const t0 = performance.now();
  for (const r of relations) if (r.from !== r.to) relationPath({relations},r,boxes);
  expect(performance.now() - t0).toBeLessThan(1500);
});
