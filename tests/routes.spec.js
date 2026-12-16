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
