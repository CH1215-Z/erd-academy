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
// each end leaves its table straight for a short stub; the part in between may slant
const stubs = pts => {
  const [a, b] = pts, [y, z] = pts.slice(-2);
  const straight = (u, v) => u[0] === v[0] || u[1] === v[1];
  const len = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]);
  return straight(a, b) && straight(y, z) && len(a, b) <= 22 && len(y, z) <= 22;
};
test('branches leave in geometric order regardless of creation order',()=>{
  const [upper,lower] = paths(['upper','lower']);
  expect(paths(['lower','upper'])).toEqual([lower,upper]);
  expect(lower[0][1]-upper[0][1]).toBeGreaterThanOrEqual(16);
  for (const pts of [upper,lower]) expect(stubs(pts)).toBe(true);
});
test('lines leave with a short stub and slant in between, or go straight when aligned',()=>{
  const boxes = {
    p:{x:0,y:0,w:200,h:100}, beside:{x:400,y:20,w:200,h:100}, below:{x:180,y:300,w:200,h:100},
    far:{x:600,y:600,w:200,h:100}
  };
  const route = to => { const rel = {from:'p',to,cols:[]}; return relationPath({relations:[rel]},rel,boxes).pts; };
  for (const to of ['below','far']) {
    const pts = route(to);
    expect(stubs(pts), to).toBe(true);
    const [, m1, m2] = pts;
    expect(m1[0] !== m2[0] && m1[1] !== m2[1], to + ' slants').toBe(true);
  }
  const side = route('beside');
  expect(side.length === 2 || side.every(q => q[1] === side[0][1])).toBe(true);
});
test('parallel lanes keep their order through a turn',()=>{
  const [a,b] = paths(['upper','upper']);
  expect(a[0][1]).toBeLessThan(b[0][1]);
  expect(a.at(-1)[0]).toBeGreaterThan(b.at(-1)[0]);
});
