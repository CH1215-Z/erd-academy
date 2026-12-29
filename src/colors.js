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

// More colours for the picker, light to dark. These, and any code typed in, are stored as the code itself.
export const MORE_COLORS = [
  '#F9B4B4', '#F9CDB4', '#F9E4B4', '#E8F9B4', '#B4F9CB', '#B4F9F3', '#B4DCF9', '#B9B4F9', '#F9B4ED',
  '#F36868', '#F39B68', '#F3C968', '#D0F368', '#68F396', '#68F3E7', '#68B9F3', '#7468F3', '#F368DC',
  '#BB1B1B', '#BB561B', '#BB8B1B', '#93BB1B', '#1BBB50', '#1BBBAE', '#1B78BB', '#281BBB', '#BB1BA1',
  '#571919', '#573019', '#574419', '#485719', '#19572E', '#195752', '#193D57', '#1E1957', '#57194D',
];

// '#FF6B35' from a colour code (ff6b35, #f63 …), or null. Colours end up in style attributes, so
// nothing but a real code may pass.
export const hexOf = (v) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(v ?? '').trim());
  return m ? '#' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toUpperCase() : null;
};
const storedHex = (v) => (typeof v === 'string' && v[0] === '#' ? hexOf(v) : null);
// what a stored colour (a name of the set, or a code) looks like
export const paint = (set, v, fallback) => (Object.hasOwn(set, v ?? '') ? set[v] : storedHex(v) || set[fallback]);
export const rgbOf = (hex) => hex.slice(1).match(/../g).map((x) => parseInt(x, 16));
export const brightness = (hex) => { const [r, g, b] = rgbOf(hex); return r * 0.299 + g * 0.587 + b * 0.114; };
// text on a memo or shape of this colour: named ones are light enough for dark text
export const inkOn = (v, dark, light) => { const h = storedHex(v); return h && brightness(h) < 128 ? light : dark; };
