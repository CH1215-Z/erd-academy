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
