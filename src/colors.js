// Table colours: key, Korean name, and the accent for the ones not in the first six.
// Shared by the editor (render.js) and the AI connection (api/erd-api.js).
export const TABLE_COLORS = [
  ['default','기본'], ['blue','파랑'], ['cyan','청록','#00a5bc'], ['green','초록'], ['yellow','노랑'],
  ['gold','금색','#dc9d02'], ['ochre','황토','#ac5005'], ['red','빨강'], ['magenta','자홍','#cb0085'],
  ['violet','제비꽃','#8800da'], ['coral','산호','#fe6877'], ['orange','주황','#ea3f20'], ['brick','벽돌','#b54733'],
  ['sand','모래','#e49563'], ['copper','구리','#cc7450'], ['brown','갈색','#753d20'], ['mustard','겨자','#cec267'], ['sky','하늘','#81c6f2'],
  ['olive','올리브','#787606'], ['mint','민트','#62dd98'], ['emerald','에메랄드','#009537'], ['forest','숲','#006828'],
  ['aqua','물빛','#5be3dc'], ['turquoise','옥색','#00c8af'], ['petrol','진청록','#008079'], ['steel','회청','#6398d4'], ['denim','청색','#126ab3'],
  ['navy','남색','#174577'], ['lavender','라벤더','#9f67d1'], ['purple','보라'], ['plum','자두','#542885'],
  ['pink','분홍','#cc51ae'], ['berry','산딸기','#a92356'], ['wine','와인','#791740'], ['gray','회색','#888888'], ['charcoal','먹색','#424242'],
];

const tint = (hex, k) => '#' + rgbOf(hex).map((n) => Math.round(n + (255 - n) * k).toString(16).padStart(2, '0')).join('').toUpperCase();
const HUES = ['#E8242B', '#C2226A', '#6A2D91', '#4B4FA6', '#1C75BC', '#3FB8AF', '#1FA04B', '#9ACA3C', '#F4E81C', '#FBB615', '#F58220', '#F15A29', '#8B5E3C', '#4E2E1C'];
// '#FF6B35' from a colour code (ff6b35, #f63 …), or null. Eight digits carry the opacity at the end
// (#FF6B3580). Colours end up in style attributes, so nothing but a real code may pass.
export const hexOf = (v) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(v ?? '').trim());
  return m ? '#' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toUpperCase().replace(/^(.{6})FF$/, '$1') : null;
};
const storedHex = (v) => (typeof v === 'string' && v[0] === '#' ? hexOf(v) : null);
// what a stored colour (a name of the set, or a code) looks like
export const paint = (set, v, fallback) => (Object.hasOwn(set, v ?? '') ? set[v] : storedHex(v) || set[fallback]);
export const rgbOf = (hex) => hex.slice(1, 7).match(/../g).map((x) => parseInt(x, 16));
export const alphaOf = (hex) => (hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1);
export const withAlpha = (hex, a) => hexOf(hex.slice(0, 7) + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0'));
export const brightness = (hex) => { const [r, g, b] = rgbOf(hex); return r * 0.299 + g * 0.587 + b * 0.114; };
// text on a memo or shape of this colour (a see-through one lets the dark canvas, #282828, show):
// named ones are light enough for dark text
export const inkOn = (v, dark, light) => { const h = storedHex(v); return h && brightness(h) * alphaOf(h) + 40 * (1 - alphaOf(h)) < 128 ? light : dark; };
// the picker's own colours: white to black (13, after the "default" cell), then 14 hues, strong to pale
export const GRID_COLORS = [
  ...['FF', 'EC', 'D6', 'C2', 'AC', '96', '80', '6A', '54', '40', '2C', '18', '00'].map((x) => '#' + x + x + x),
  ...[0, 0.2, 0.4, 0.6, 0.78].flatMap((k) => HUES.map((h) => tint(h, k))),
];

// for the custom colour field: hue 0–360, saturation and lightness 0–1
export function hslOf(hex) {
  const [r, g, b] = rgbOf(hex).map((x) => x / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b), l = max - d / 2;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
}
export function hslHex({ h, s, l }) {
  const a = s * Math.min(l, 1 - l);
  const at = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return '#' + [0, 8, 4].map((n) => at(n).toString(16).padStart(2, '0')).join('').toUpperCase();
}
