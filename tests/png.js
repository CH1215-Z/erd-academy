// Turns view_erd's SVG into PNG in tests, the way the edge function does it (resvg + ERD Sans).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';

const require = createRequire(import.meta.url);
let ready = null;
const fonts = ['Regular', 'Bold'].map((w) => new Uint8Array(readFileSync(new URL(`../public-academy/fonts/ErdSans-${w}.ttf`, import.meta.url))));
export async function renderPng(svg) {
  ready ||= initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
  await ready;
  return new Resvg(svg, { font: { fontBuffers: fonts, defaultFontFamily: 'ERD Sans', loadSystemFonts: false } }).render().asPng();
}
