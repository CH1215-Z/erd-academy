// Non-ERD diagram parts: flowchart, UML, sequence and general shapes, plus the
// connectors (links) and sequence messages between them. Everything is drawn from
// plain data: shapes as positioned HTML boxes with an SVG outline, links as SVG.

import { paint, inkOn, ownInk } from './colors.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const FILLS = {
  white: '#f7f7f5', yellow: '#fff3b0', green: '#cdeccd', blue: '#cfe3ff', pink: '#ffd6e0', purple: '#e3d7ff',
  orange: '#ffe0b8', gray: '#d9d9d9', dark: '#3b4252', none: 'transparent',
};
export const STROKES = { default: '#5b6270', blue: '#2f6fd1', green: '#2e9a5b', red: '#d0453b', purple: '#7a55d6', orange: '#e08a1e', white: '#e9e9e9' };
export const LINK_COLORS = { default: '#c9ced6', blue: '#6aa7ff', green: '#5fd08c', red: '#ff7a70', purple: '#b39cff', orange: '#ffb35c', yellow: '#f5d10c' };

const fillOf = (v) => paint(FILLS, v, 'white');
const strokeOf = (v) => paint(STROKES, v, 'default');
const lineOf = (v) => paint(LINK_COLORS, v, 'default');

const LIGHT = new Set(['white', 'yellow', 'green', 'blue', 'pink', 'purple', 'orange', 'gray']);
export const textColorFor = (s) => ownInk(s) || (s.kind === 'text' || s.kind === 'icon' || s.kind === 'frame' || s.kind === 'swimlane' || s.kind === 'package' || s.fill === 'none' || !(LIGHT.has(s.fill || 'white') || String(s.fill)[0] === '#') ? '#f1f1f1' : inkOn(s.fill, '#1d1d1f', '#f1f1f1'));

// kind -> label (Korean UI), default size, palette group, default fill
export const KINDS = {
  bracket: { label: '대괄호', w: 30, h: 130, group: 'shapes', fill: 'none' },
  brace: { label: '중괄호', w: 36, h: 130, group: 'shapes', fill: 'none' },
  manual: { label: '수동 입력', w: 150, h: 70, group: 'flow' },
  initial: { label: '시작 상태', w: 28, h: 28, group: 'uml' },
  final: { label: '종료 상태', w: 32, h: 32, group: 'uml' },
  elseLine: { label: 'else 구분선', w: 320, h: 30, group: 'seq', fill: 'none' },
  divider: { label: '구분선', w: 320, h: 32, group: 'seq', fill: 'none' },
  angular: { label: '각진 상자', w: 150, h: 60, group: 'seq' },
  // flowchart
  process: { label: '처리', w: 140, h: 60, group: 'flow' },
  terminator: { label: '시작/끝', w: 140, h: 50, group: 'flow', fill: 'green' },
  decision: { label: '판단', w: 150, h: 84, group: 'flow', fill: 'yellow' },
  io: { label: '입력/출력', w: 150, h: 60, group: 'flow', fill: 'blue' },
  document: { label: '문서', w: 140, h: 70, group: 'flow' },
  database: { label: '데이터베이스', w: 100, h: 84, group: 'flow', fill: 'purple' },
  subprocess: { label: '하위 처리', w: 150, h: 60, group: 'flow' },
  preparation: { label: '준비', w: 150, h: 60, group: 'flow', fill: 'orange' },
  connector: { label: '연결점', w: 44, h: 44, group: 'flow' },
  swimlane: { label: '스윔레인', w: 640, h: 330, group: 'flow', fill: 'none' },
  // UML class / use case
  class: { label: '클래스', w: 190, h: 96, group: 'uml' },
  interface: { label: '인터페이스', w: 190, h: 80, group: 'uml', fill: 'blue' },
  enum: { label: '열거형', w: 160, h: 80, group: 'uml', fill: 'yellow' },
  note: { label: '노트', w: 160, h: 80, group: 'uml', fill: 'yellow' },
  actor: { label: '액터', w: 60, h: 96, group: 'uml', fill: 'none' },
  usecase: { label: '유스케이스', w: 160, h: 64, group: 'uml' },
  package: { label: '패키지', w: 320, h: 210, group: 'uml', fill: 'none' },
  component: { label: '컴포넌트', w: 170, h: 70, group: 'uml', fill: 'blue' },
  // sequence
  lifeline: { label: '참여자', w: 130, h: 420, group: 'seq' },
  actorline: { label: '액터(참여자)', w: 90, h: 420, group: 'seq', fill: 'none' },
  activation: { label: '활성 구간', w: 14, h: 90, group: 'seq' },
  frame: { label: '프레임(loop/alt)', w: 320, h: 180, group: 'seq', fill: 'none' },
  // general shapes / architecture
  rect: { label: '사각형', w: 160, h: 100, fill: 'blue', group: 'shapes' },
  rounded: { label: '둥근 사각형', w: 160, h: 100, fill: 'blue', group: 'shapes' },
  ellipse: { label: '타원', w: 140, h: 100, fill: 'green', group: 'shapes' },
  triangle: { label: '삼각형', w: 110, h: 90, group: 'shapes' },
  hexagon: { label: '육각형', w: 130, h: 70, group: 'shapes' },
  cylinder: { label: '원통', w: 100, h: 90, group: 'shapes' },
  cloud: { label: '구름', w: 160, h: 96, group: 'shapes' },
  text: { label: '글상자', w: 140, h: 34, group: 'shapes', fill: 'none' },
  group: { label: '그룹', w: 340, h: 220, group: 'shapes', fill: 'none' },
  icon: { label: '아이콘', w: 84, h: 84, group: 'shapes', fill: 'none' },
  // more shapes (the "도형 더 보기" popover)
  circle: { label: '원', w: 90, h: 90, group: 'more' },
  diamond: { label: '마름모', w: 110, h: 90, group: 'more' },
  parallelogram: { label: '평행사변형', w: 140, h: 64, group: 'more' },
  trapezoid: { label: '사다리꼴', w: 140, h: 70, group: 'more' },
  pentagon: { label: '오각형', w: 100, h: 96, group: 'more' },
  octagon: { label: '팔각형', w: 100, h: 100, group: 'more' },
  star: { label: '별', w: 110, h: 104, group: 'more', fill: 'yellow' },
  plus: { label: '십자', w: 90, h: 90, group: 'more' },
  arrowR: { label: '오른쪽 화살표', w: 140, h: 70, group: 'more', fill: 'blue' },
  arrowL: { label: '왼쪽 화살표', w: 140, h: 70, group: 'more', fill: 'blue' },
  arrowU: { label: '위쪽 화살표', w: 80, h: 120, group: 'more', fill: 'blue' },
  arrowD: { label: '아래쪽 화살표', w: 80, h: 120, group: 'more', fill: 'blue' },
  arrowLR: { label: '양쪽 화살표', w: 160, h: 70, group: 'more', fill: 'blue' },
  chevron: { label: '쉐브론(단계)', w: 140, h: 64, group: 'more', fill: 'green' },
  callout: { label: '말풍선', w: 150, h: 90, group: 'more', fill: 'yellow' },
  cube: { label: '정육면체', w: 120, h: 100, group: 'more' },
  folder: { label: '폴더', w: 130, h: 90, group: 'more', fill: 'orange' },
  docs: { label: '여러 문서', w: 140, h: 84, group: 'more' },
  card: { label: '카드', w: 130, h: 80, group: 'more' },
  server: { label: '서버 랙', w: 90, h: 130, group: 'more', fill: 'dark' },
  queue: { label: '메시지 큐', w: 150, h: 60, group: 'more' },
  browser: { label: '브라우저 창', w: 180, h: 120, group: 'more' },
  mobile: { label: '모바일 화면', w: 80, h: 140, group: 'more', fill: 'dark' },
};
export const MORE_KINDS = Object.keys(KINDS).filter((k) => KINDS[k].group === 'more');
// shapes that hold other shapes: drawn behind, and moving them carries what lies inside
export const isContainer = (s) => s && (s.kind === 'frame' || s.kind === 'group' || s.kind === 'swimlane' || s.kind === 'package');
// rotation applies to simple outline shapes only
export const canRotate = (s) => s && !isContainer(s) && !isClassLike(s) && !isLifeline(s) && s.kind !== 'activation';

export const ICONS = ['dns', 'storage', 'cloud', 'computer', 'smartphone', 'person', 'groups', 'lock', 'public', 'router', 'memory', 'folder', 'email', 'settings', 'security', 'sync', 'bolt', 'hub', 'api', 'inventory_2', 'payments', 'shopping_cart', 'analytics', 'notifications'];

export const PALETTES = {
  erd: { label: 'ERD', icon: 'table_chart' },
  flow: { label: '플로차트', icon: 'account_tree', kinds: ['process', 'terminator', 'decision', 'io', 'document', 'database', 'subprocess', 'preparation', 'manual', 'connector', 'swimlane'], links: ['flow', 'flowStraight', 'line'] },
  uml: { label: 'UML 클래스', icon: 'schema', kinds: ['class', 'interface', 'enum', 'note', 'actor', 'usecase', 'package', 'component', 'initial', 'final'], links: ['association', 'inheritance', 'realization', 'dependency', 'aggregation', 'composition'] },
  seq: { label: '시퀀스', icon: 'view_week', kinds: ['lifeline', 'actorline', 'activation', 'frame', 'note', 'angular', 'divider'], msgs: ['sync', 'async', 'reply', 'self'] },
  shapes: { label: '도형/아키텍처', icon: 'category', kinds: ['rect', 'rounded', 'ellipse', 'triangle', 'hexagon', 'cylinder', 'cloud', 'bracket', 'brace', 'text', 'group', 'icon'], links: ['arrow', 'line', 'dashed', 'both'] },
};

// link presets: route, dash, start marker, end marker
export const LINK_PRESETS = {
  flow: { label: '흐름선(꺾은선)', route: 'elbow', dash: false, start: 'none', end: 'arrow' },
  flowStraight: { label: '흐름선(직선)', route: 'straight', dash: false, start: 'none', end: 'arrow' },
  line: { label: '선', route: 'straight', dash: false, start: 'none', end: 'none' },
  arrow: { label: '화살표', route: 'straight', dash: false, start: 'none', end: 'arrow' },
  dashed: { label: '점선 화살표', route: 'straight', dash: true, start: 'none', end: 'arrow' },
  both: { label: '양방향', route: 'straight', dash: false, start: 'arrow', end: 'arrow' },
  association: { label: '연관', route: 'straight', dash: false, start: 'none', end: 'open' },
  inheritance: { label: '상속(일반화)', route: 'straight', dash: false, start: 'none', end: 'triangle' },
  realization: { label: '실체화(구현)', route: 'straight', dash: true, start: 'none', end: 'triangle' },
  dependency: { label: '의존', route: 'straight', dash: true, start: 'none', end: 'open' },
  aggregation: { label: '집합', route: 'straight', dash: false, start: 'diamond', end: 'none' },
  composition: { label: '합성', route: 'straight', dash: false, start: 'diamondFilled', end: 'none' },
};
export const MARKERS = { none: '없음', arrow: '화살표', open: '열린 화살표', triangle: '빈 삼각형', diamond: '빈 마름모', diamondFilled: '채운 마름모', circle: '원' };
export const MSG_KINDS = { sync: '동기 메시지', async: '비동기 메시지', reply: '응답 메시지', self: '자기 호출' };

export const isLifeline = (s) => s && (s.kind === 'lifeline' || s.kind === 'actorline');
export const isClassLike = (s) => s && (s.kind === 'class' || s.kind === 'interface' || s.kind === 'enum');

export function newShape(kind, x, y, id) {
  const k = KINDS[kind] || KINDS.rect;
  const s = { id, kind, x: Math.round(x - k.w / 2), y: Math.round(y - k.h / 2), w: k.w, h: k.h, text: k.label, fill: k.fill || 'white', stroke: 'default' };
  if (kind === 'lifeline' || kind === 'actorline' || kind === 'frame' || kind === 'group') { s.x = Math.round(x - k.w / 2); s.y = Math.round(y - 20); }
  if (kind === 'class') { s.text = 'ClassName'; s.attrs = '- id: Long\n- name: String'; s.methods = '+ getName(): String'; }
  if (kind === 'interface') { s.text = 'InterfaceName'; s.attrs = ''; s.methods = '+ run(): void'; }
  if (kind === 'enum') { s.text = 'Status'; s.attrs = 'READY\nDONE'; s.methods = ''; }
  if (kind === 'elseLine') s.text = '[else]';
  if (kind === 'frame') s.text = 'loop';
  if (['activation','bracket','brace','initial','final','divider'].includes(kind)) s.text = '';
  if (kind === 'text') s.text = '텍스트';
  if (kind === 'icon') { s.icon = 'dns'; s.text = '서버'; }
  if (kind === 'group') s.text = '그룹';
  if (kind === 'swimlane') { s.text = '업무 흐름'; s.lanes = ['고객', '직원', '시스템']; s.x = Math.round(x - k.w / 2); s.y = Math.round(y - 20); }
  if (kind === 'package') { s.text = 'com.example'; s.x = Math.round(x - k.w / 2); s.y = Math.round(y - 20); }
  if (kind === 'component') s.text = 'OrderService';
  if (kind === 'server') s.text = '서버';
  if (kind === 'browser') s.text = '웹 화면';
  if (kind === 'mobile') s.text = '앱';
  if (kind === 'queue') s.text = 'Queue';
  return s;
}

// ---- outline drawing (SVG in the box's own pixel space)
function outline(s, w, h) {
  const fill = fillOf(s.fill);
  const stroke = s.fill === 'dark' && (s.stroke || 'default') === 'default' ? '#8d96a8' : strokeOf(s.stroke);
  const a = `fill="${fill}" stroke="${stroke}" stroke-width="1.6" vector-effect="non-scaling-stroke"`;
  const sk = Math.min(22, w * 0.16);
  const ink = !s.stroke || s.stroke === 'default' ? '#ccd0d9' : stroke;
  switch (s.kind) {
    case 'bracket': return `<path d="M${w-1},1 H2 V${h-1} H${w-1}" stroke="${ink}" stroke-width="2" fill="none"/>`;
    case 'brace': return `<path transform="scale(${w/40} ${h/100})" d="M39 1 Q21 1 21 14 V38 Q21 50 1 50 Q21 50 21 62 V86 Q21 99 39 99" stroke="${ink}" stroke-width="2" vector-effect="non-scaling-stroke" fill="none"/>`;
    case 'divider': return `<path d="M0,${h/2-3} H${w} M0,${h/2+3} H${w}" stroke="${ink}" stroke-width="1.6"/>`;
    case 'elseLine': return `<path d="M0,${h/2} H${w}" stroke="${ink}" stroke-width="1.6" stroke-dasharray="6 4"/>`;
    case 'manual': return `<path d="M1,${h*.25} L${w-1},1 V${h-1} H1 Z" ${a}/>`;
    case 'angular': return `<path d="M${sk},1 H${w-sk} L${w-1},${h/2} L${w-sk},${h-1} H${sk} L1,${h/2} Z" ${a}/>`;
    case 'initial': case 'final': {
      const r = Math.max(2, Math.min(w,h)/2-1);
      const center = `cx="${w/2}" cy="${h/2}"`;
      return `<circle ${center} r="${s.kind === 'final' ? r*.62 : r}" fill="${fill}"/>` +
        (s.kind === 'final' ? `<circle ${center} r="${r}" fill="none" stroke="${fill}" stroke-width="1.8"/>` : '');
    }

    case 'terminator': return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${(h - 2) / 2}" ${a}/>`;
    case 'rounded': case 'usecase-x': return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="12" ${a}/>`;
    case 'decision': return `<polygon points="${w / 2},1 ${w - 1},${h / 2} ${w / 2},${h - 1} 1,${h / 2}" ${a}/>`;
    case 'io': return `<polygon points="${sk},1 ${w - 1},1 ${w - sk},${h - 1} 1,${h - 1}" ${a}/>`;
    case 'document': return `<path d="M1,1 H${w - 1} V${h - 12} C${w * 0.75},${h - 26} ${w * 0.5},${h + 4} ${w * 0.25},${h - 8} S${w * 0.08},${h - 16} 1,${h - 10} Z" ${a}/>`;
    case 'database': case 'cylinder': {
      const ry = Math.min(12, h * 0.16);
      return `<path d="M1,${ry} A${(w - 2) / 2},${ry} 0 0 1 ${w - 1},${ry} V${h - ry} A${(w - 2) / 2},${ry} 0 0 1 1,${h - ry} Z" ${a}/><path d="M1,${ry} A${(w - 2) / 2},${ry} 0 0 0 ${w - 1},${ry}" fill="none" stroke="${stroke}" stroke-width="1.6"/>`;
    }
    case 'subprocess': return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" ${a}/><path d="M12,1 V${h - 1} M${w - 12},1 V${h - 1}" stroke="${stroke}" stroke-width="1.6"/>`;
    case 'preparation': case 'hexagon': return `<polygon points="${sk},1 ${w - sk},1 ${w - 1},${h / 2} ${w - sk},${h - 1} ${sk},${h - 1} 1,${h / 2}" ${a}/>`;
    case 'connector': case 'ellipse': case 'usecase': return `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2 - 1}" ry="${h / 2 - 1}" ${a}/>`;
    case 'triangle': return `<polygon points="${w / 2},1 ${w - 1},${h - 1} 1,${h - 1}" ${a}/>`;
    case 'cloud': return `<path transform="scale(${w / 100},${h / 60})" d="M25,52 C10,52 4,42 8,34 C2,26 10,14 22,18 C26,6 44,4 52,14 C60,4 80,8 80,22 C94,22 98,38 88,44 C92,54 78,58 70,52 Z" ${a}/>`;
    case 'note': return `<path d="M1,1 H${w - 16} L${w - 1},16 V${h - 1} H1 Z" ${a}/><path d="M${w - 16},1 V16 H${w - 1}" fill="none" stroke="${stroke}" stroke-width="1.4"/>`;
    case 'activation': return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" ${a}/>`;
    case 'group': return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="8" fill="${s.fill === 'none' ? 'rgba(255,255,255,0.03)' : fill}" stroke="${s.stroke === 'default' || !s.stroke ? '#8a93a3' : stroke}" stroke-width="1.6" stroke-dasharray="6 4"/>`;
    case 'frame': {
      const tw = Math.min(w - 2, Math.max(60, String(s.text || '').length * 8 + 26));
      const fs = s.stroke === 'default' || !s.stroke ? '#a6adbb' : stroke;
      const seps = frameOps({ ...s, h }).map((o) => `<path class="fr-sep" d="M1,${o.y} H${w - 1}" fill="none" stroke="${fs}" stroke-width="1.4" stroke-dasharray="7 5"/>`).join('');
      return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="${s.fill === 'none' ? 'rgba(255,255,255,0.02)' : fill}" stroke="${fs}" stroke-width="1.6" ${s.text === 'ref' ? '' : 'stroke-dasharray="7 5"'}/><path d="M1,1 H${tw} V16 L${tw - 9},25 H1 Z" fill="#3a3f4a" stroke="${fs}" stroke-width="1.4"/>${seps}`;
    }
    case 'circle': { const r = Math.min(w, h) / 2 - 1; return `<circle cx="${w / 2}" cy="${h / 2}" r="${r}" ${a}/>`; }
    case 'diamond': return `<polygon points="${w / 2},1 ${w - 1},${h / 2} ${w / 2},${h - 1} 1,${h / 2}" ${a}/>`;
    case 'parallelogram': { const k = Math.min(w * 0.25, h * 0.6); return `<polygon points="${k},1 ${w - 1},1 ${w - k},${h - 1} 1,${h - 1}" ${a}/>`; }
    case 'trapezoid': { const k = Math.min(w * 0.22, h * 0.6); return `<polygon points="${k},1 ${w - k},1 ${w - 1},${h - 1} 1,${h - 1}" ${a}/>`; }
    case 'pentagon': return `<polygon points="${poly(5, w, h, -90)}" ${a}/>`;
    case 'octagon': return `<polygon points="${poly(8, w, h, -67.5)}" ${a}/>`;
    case 'star': return `<polygon points="${star(w, h)}" ${a}/>`;
    case 'plus': { const tx = w / 3, ty = h / 3; return `<polygon points="${tx},1 ${w - tx},1 ${w - tx},${ty} ${w - 1},${ty} ${w - 1},${h - ty} ${w - tx},${h - ty} ${w - tx},${h - 1} ${tx},${h - 1} ${tx},${h - ty} 1,${h - ty} 1,${ty} ${tx},${ty}" ${a}/>`; }
    case 'arrowR': case 'arrowL': case 'arrowU': case 'arrowD': {
      const vert = s.kind === 'arrowU' || s.kind === 'arrowD';
      const L = vert ? h : w, T = vert ? w : h, hd = Math.min(L * 0.45, T * 0.9), q = T * 0.25;
      let pts = [[1, q], [L - hd, q], [L - hd, 1], [L - 1, T / 2], [L - hd, T - 1], [L - hd, T - q], [1, T - q]];
      if (s.kind === 'arrowL') pts = pts.map(([px, py]) => [L - px, py]);
      if (vert) pts = pts.map(([px, py]) => [py, px]);
      if (s.kind === 'arrowU') pts = pts.map(([px, py]) => [px, h - py]);
      return `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" ${a}/>`;
    }
    case 'arrowLR': { const hd = Math.min(w * 0.28, h * 0.9), q = h * 0.25; return `<polygon points="1,${h / 2} ${hd},1 ${hd},${q} ${w - hd},${q} ${w - hd},1 ${w - 1},${h / 2} ${w - hd},${h - 1} ${w - hd},${h - q} ${hd},${h - q} ${hd},${h - 1}" ${a}/>`; }
    case 'chevron': { const k = Math.min(w * 0.3, h * 0.5); return `<polygon points="1,1 ${w - k},1 ${w - 1},${h / 2} ${w - k},${h - 1} 1,${h - 1} ${k},${h / 2}" ${a}/>`; }
    case 'callout': { const b = h * 0.74; return `<path d="M8,1 H${w - 8} Q${w - 1},1 ${w - 1},8 V${b - 7} Q${w - 1},${b} ${w - 8},${b} H${w * 0.42} L${w * 0.22},${h - 1} L${w * 0.26},${b} H8 Q1,${b} 1,${b - 7} V8 Q1,1 8,1 Z" ${a}/>`; }
    case 'cube': { const d = Math.min(w, h) * 0.22; return `<path d="M1,${d} L${d},1 H${w - 1} V${h - d} L${w - d},${h - 1} H1 Z" ${a}/><path d="M1,${d} H${w - d} V${h - 1} M${w - d},${d} L${w - 1},1" fill="none" stroke="${stroke}" stroke-width="1.4"/>`; }
    case 'folder': { const tw = Math.min(w * 0.42, 60), th = Math.min(14, h * 0.2); return `<path d="M1,${th} V${h - 1} H${w - 1} V${th} H${tw + 8} L${tw},1 H5 Q1,1 1,5 Z" ${a}/>`; }
    case 'docs': return `<rect x="9" y="1" width="${w - 10}" height="${h - 18}" ${a}/><rect x="5" y="5" width="${w - 10}" height="${h - 18}" ${a}/><path d="M1,9 H${w - 9} V${h - 14} C${w * 0.7},${h - 26} ${w * 0.45},${h + 2} ${w * 0.22},${h - 9} S${w * 0.06},${h - 14} 1,${h - 12} Z" ${a}/>`;
    case 'card': { const c = Math.min(16, w * 0.15, h * 0.25); return `<polygon points="${c},1 ${w - 1},1 ${w - 1},${h - 1} 1,${h - 1} 1,${c}" ${a}/>`; }
    case 'server': {
      const n = Math.max(2, Math.min(6, Math.floor((h - 8) / 22)));
      const uh = (h - 8) / n;
      let u = '';
      for (let i = 0; i < n; i++) { const yy = 4 + i * uh; u += `<rect x="6" y="${yy + 2}" width="${w - 12}" height="${uh - 4}" rx="2" fill="none" stroke="${stroke}" stroke-width="1"/><circle cx="${w - 14}" cy="${yy + uh / 2}" r="2.4" fill="#5fd08c"/><path d="M12,${yy + uh / 2} H${w * 0.5}" stroke="${stroke}" stroke-width="1"/>`; }
      return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="4" ${a}/>${u}`;
    }
    case 'queue': { const n = 4, cw = (w - 30) / n; let u = ''; for (let i = 1; i < n; i++) u += `<path d="M${10 + i * cw},${h * 0.22} V${h * 0.78}" stroke="${stroke}" stroke-width="1.2"/>`; return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${h / 2 - 1}" ${a}/>${u}`; }
    case 'browser': return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="5" ${a}/><path d="M1,20 H${w - 1}" stroke="${stroke}" stroke-width="1.2"/><circle cx="11" cy="10.5" r="3" fill="#ff7a70"/><circle cx="21" cy="10.5" r="3" fill="#f5d10c"/><circle cx="31" cy="10.5" r="3" fill="#5fd08c"/>`;
    case 'mobile': return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="12" ${a}/><rect x="6" y="16" width="${w - 12}" height="${h - 34}" rx="2" fill="none" stroke="${stroke}" stroke-width="1"/><circle cx="${w / 2}" cy="${h - 9}" r="3.4" fill="none" stroke="${stroke}" stroke-width="1.2"/>`;
    case 'component': return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" ${a}/><g transform="translate(${w - 26},7)"><rect x="3" y="0" width="16" height="18" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/><rect x="0" y="3.5" width="7" height="4" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/><rect x="0" y="10.5" width="7" height="4" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/></g>`;
    case 'package': {
      const tw = Math.min(w - 2, Math.max(90, String(s.text || '').length * 8 + 30)), th = 24;
      const st = s.stroke === 'default' || !s.stroke ? '#a6adbb' : stroke;
      const fl = s.fill === 'none' ? 'rgba(255,255,255,0.03)' : fill;
      return `<rect x="1" y="1" width="${tw}" height="${th}" fill="${s.fill === 'none' ? '#3a3f4a' : fill}" stroke="${st}" stroke-width="1.5"/><rect x="1" y="${th}" width="${w - 2}" height="${h - th - 1}" fill="${fl}" stroke="${st}" stroke-width="1.6"/>`;
    }
    case 'swimlane': {
      const st = s.stroke === 'default' || !s.stroke ? '#a6adbb' : stroke;
      const fl = s.fill === 'none' ? 'rgba(255,255,255,0.025)' : fill;
      const lanes = laneList(s), lh = (h - SL_TOP) / lanes.length;
      let u = `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="${fl}" stroke="${st}" stroke-width="1.6"/><rect x="1" y="1" width="${w - 2}" height="${SL_TOP - 1}" fill="#3a3f4a" stroke="${st}" stroke-width="1.4"/><path d="M${SL_HEAD},${SL_TOP} V${h - 1}" stroke="${st}" stroke-width="1.4"/>`;
      for (let i = 1; i < lanes.length; i++) u += `<path d="M1,${SL_TOP + i * lh} H${w - 1}" stroke="${st}" stroke-width="1.4"/>`;
      return u;
    }
    case 'text': case 'icon': case 'actor': case 'actorline': return '';
    default: return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" ${a}/>`;
  }
}

export const SL_TOP = 30, SL_HEAD = 36;
// combined-fragment operands (alt / par …): dashed separators at y (px from the frame's top), each
// with its guard; the first operand's guard is s.guard. Kept in the order stored (sorted by y on edit).
export const FR_OP_MIN = 30;
export const frameOps = (s) => (Array.isArray(s.ops) ? s.ops : []).map((o) => ({
  y: Math.max(FR_OP_MIN, Math.min((s.h || 0) - 12, Math.round(Number(o && o.y) || 0))),
  text: String((o && o.text) ?? ''),
}));
export const laneList = (s) => (Array.isArray(s.lanes) && s.lanes.length ? s.lanes : ['']);
function poly(n, w, h, start) {
  const pts = [];
  for (let i = 0; i < n; i++) { const t = ((start + (360 / n) * i) * Math.PI) / 180; pts.push([Math.cos(t), Math.sin(t)]); }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return pts.map(([px, py]) => `${(1 + ((px - x0) / (x1 - x0)) * (w - 2)).toFixed(1)},${(1 + ((py - y0) / (y1 - y0)) * (h - 2)).toFixed(1)}`).join(' ');
}
function star(w, h) {
  const pts = [];
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.42 : 1; const t = ((-90 + 36 * i) * Math.PI) / 180; pts.push([Math.cos(t) * r, Math.sin(t) * r]); }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return pts.map(([px, py]) => `${(1 + ((px - x0) / (x1 - x0)) * (w - 2)).toFixed(1)},${(1 + ((py - y0) / (y1 - y0)) * (h - 2)).toFixed(1)}`).join(' ');
}

function stick(cx, top, color) {
  return `<g fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"><circle cx="${cx}" cy="${top + 10}" r="9"/><path d="M${cx},${top + 19} V${top + 46} M${cx - 16},${top + 28} H${cx + 16} M${cx},${top + 46} L${cx - 13},${top + 66} M${cx},${top + 46} L${cx + 13},${top + 66}"/></g>`;
}

const lines = (t) => String(t || '').split('\n').filter((x, i, a) => x.length || a.length > 1);

export function shapeHtml(s, { selected = false } = {}) {
  const w = s.w, h = s.h;
  const tc = textColorFor(s);
  const cls = `erd-shape k-${s.kind}${selected ? ' sel' : ''}${ownInk(s) ? ' own-ink' : ''}`;
  const box = `${ownInk(s) ? `--ink:${ownInk(s)};` : ''}left:${s.x}px;top:${s.y}px;width:${w}px;`;
  const ports = '<i class="sh-port" data-port="n"></i><i class="sh-port" data-port="e"></i><i class="sh-port" data-port="s"></i><i class="sh-port" data-port="w"></i>';
  const resize = `<span class="sh-resize" data-sresize="${esc(s.id)}"></span>`;
  if (isClassLike(s)) {
    const fill = fillOf(s.fill);
    const stroke = strokeOf(s.stroke);
    const stereo = s.kind === 'interface' ? '<div class="cls-st">«interface»</div>' : s.kind === 'enum' ? '<div class="cls-st">«enumeration»</div>' : '';
    const comp = (f, t) => `<div class="cls-sec" data-sf="${f}">${lines(t).map((l) => `<div>${esc(l) || '&nbsp;'}</div>`).join('') || '<div class="cls-empty">&nbsp;</div>'}</div>`;
    return `<div class="${cls}" data-shape="${esc(s.id)}" style="${ownInk(s) ? `--ink:${ownInk(s)};` : ''}left:${s.x}px;top:${s.y}px;width:max-content;min-width:${w}px;max-width:${Math.max(w, 460)}px;min-height:${h}px;--sf:${fill};--ss:${stroke};color:${tc}">
<div class="cls-box"><div class="cls-name" data-sf="text">${stereo}<b>${esc(s.text)}</b></div>${comp('attrs', s.attrs)}${s.kind === 'enum' && !s.methods ? '' : comp('methods', s.methods)}</div>${ports}${resize}</div>`;
  }
  if (s.kind === 'lifeline' || s.kind === 'actorline') {
    const head = s.kind === 'actorline'
      ? `<div class="ll-head actor" data-sf="text"><svg width="${w}" height="70" viewBox="0 0 ${w} 70">${stick(w / 2, 2, '#e9e9e9')}</svg><span>${esc(s.text)}</span></div>`
      : `<div class="ll-head" data-sf="text" style="background:${fillOf(s.fill)};border-color:${strokeOf(s.stroke)};color:${tc}">${esc(s.text)}</div>`;
    return `<div class="${cls}" data-shape="${esc(s.id)}" style="${box}height:${h}px">${head}<div class="ll-line"></div><span class="sh-resize" data-sresize="${esc(s.id)}"></span></div>`;
  }
  let inner = '';
  if (s.kind === 'actor') inner = `<svg class="sh-svg" width="${w}" height="${h}">${stick(w / 2, 2, '#e9e9e9')}</svg><div class="sh-text bottom" data-sf="text">${esc(s.text)}</div>`;
  else if (s.kind === 'icon') inner = `<div class="sh-icon"><span class="material-icons" style="font-size:${Math.max(24, Math.min(w, h) * 0.55)}px;color:${s.stroke && s.stroke !== 'default' ? strokeOf(s.stroke) : '#9fc3ff'}">${esc(s.icon || 'dns')}</span></div><div class="sh-text bottom" data-sf="text">${esc(s.text)}</div>`;
  else if (s.kind === 'frame') inner = `<svg class="sh-svg" width="${w}" height="${h}">${outline(s, w, h)}</svg><div class="fr-tab" data-sf="text">${esc(s.text)}</div>${s.guard ? `<div class="fr-guard first" data-sf="guard">${esc(s.guard)}</div>` : ''}${frameOps({ ...s, h }).map((o, i) => `<div class="fr-op" data-frop="${esc(s.id)}:${i}" style="top:${o.y - 5}px" title="끌어서 구분선 옮기기"></div><div class="fr-guard" data-sf="op:${i}" style="top:${o.y + 3}px">${esc(o.text) || '&nbsp;'}</div>`).join('')}<div class="fr-edge t"></div><div class="fr-edge r"></div><div class="fr-edge b"></div><div class="fr-edge l"></div>`;
  else if (s.kind === 'swimlane') {
    const lanes = laneList(s), lh = (h - SL_TOP) / lanes.length;
    inner = `<svg class="sh-svg" width="${w}" height="${h}">${outline(s, w, h)}</svg><div class="sl-title" data-sf="text" style="height:${SL_TOP}px">${esc(s.text)}</div>${lanes.map((l, i) => `<div class="sl-lane" data-sf="lane:${i}" style="top:${SL_TOP + i * lh}px;height:${lh}px;width:${SL_HEAD}px"><span>${esc(l)}</span></div>`).join('')}<div class="fr-edge t"></div><div class="fr-edge r"></div><div class="fr-edge b"></div><div class="fr-edge l"></div>`;
  }
  else if (s.kind === 'package') inner = `<svg class="sh-svg" width="${w}" height="${h}">${outline(s, w, h)}</svg><div class="pk-tab" data-sf="text">${esc(s.text)}</div><div class="fr-edge t"></div><div class="fr-edge r"></div><div class="fr-edge b"></div><div class="fr-edge l"></div>`;
  else if (s.kind === 'component') inner = `<svg class="sh-svg" width="${w}" height="${h}">${outline(s, w, h)}</svg><div class="sh-text" data-sf="text"><small class="cls-st">«component»</small><span>${esc(s.text)}</span></div>`;
  else if (s.kind === 'group') inner = `<svg class="sh-svg" width="${w}" height="${h}">${outline(s, w, h)}</svg><div class="fr-tab grp"><button class="grp-fold" data-fold="${esc(s.id)}" title="${s._fold != null ? '펼치기' : '접기'}" aria-label="${esc(s.text)} ${s._fold != null ? '펼치기' : '접기'}"><span class="material-icons">${s._fold != null ? 'chevron_right' : 'expand_more'}</span></button><span data-sf="text">${esc(s.text)}</span>${s.locked ? '<span class="material-icons grp-lock" title="위치 잠김">lock</span>' : ''}${s._fold != null ? `<small class="grp-n">테이블 ${s._fold}개</small>` : ''}</div><div class="fr-edge t"></div><div class="fr-edge r"></div><div class="fr-edge b"></div><div class="fr-edge l"></div>`;
  else {
    const pos = { database: ' low', cylinder: ' low', cube: ' cube', folder: ' low', callout: ' high', docs: ' high', server: ' under', mobile: ' under', browser: ' low' }[s.kind] || '';
    inner = `<svg class="sh-svg" width="${w}" height="${h}">${outline(s, w, h)}</svg><div class="sh-text${pos}" data-sf="text">${esc(s.text)}</div>`;
  }
  const pts = isContainer(s) || s.kind === 'activation' ? '' : ports;
  const rot = canRotate(s) && s.rot ? `transform:rotate(${s.rot}deg);` : '';
  const rh = canRotate(s) ? `<span class="sh-rot" data-srot="${esc(s.id)}" title="회전 (Shift: 자유 회전)"></span>` : '';
  return `<div class="${cls}" data-shape="${esc(s.id)}" style="${box}height:${h}px;${rot}color:${tc}">${inner}${pts}${rh}${resize}</div>`;
}

// small icon for the tool bar
export function kindIcon(kind) {
  const w = 22, h = 16;
  if (kind === 'initial' || kind === 'final') return `<svg width="20" height="20">${outline({kind,fill:'white'},20,20)}</svg>`;
  if (kind === 'bracket' || kind === 'brace') return `<svg width="12" height="20">${outline({kind,stroke:'white'},12,20)}</svg>`;
  if (kind === 'actor' || kind === 'actorline') return `<svg viewBox="0 0 22 22" width="20" height="20"><g fill="none" stroke="#fff" stroke-width="1.6"><circle cx="11" cy="5" r="3.4"/><path d="M11 8.5v6M6 11h10M11 14.5l-4 5M11 14.5l4 5"/></g></svg>`;
  if (kind === 'lifeline') return `<svg viewBox="0 0 22 22" width="20" height="20"><rect x="3" y="2" width="16" height="7" fill="none" stroke="#fff" stroke-width="1.5"/><path d="M11 9v12" stroke="#fff" stroke-width="1.5" stroke-dasharray="2 2"/></svg>`;
  if (isClassLike({ kind })) return `<svg viewBox="0 0 22 22" width="20" height="20"><rect x="3" y="3" width="16" height="16" fill="none" stroke="#fff" stroke-width="1.5"/><path d="M3 8h16M3 13h16" stroke="#fff" stroke-width="1.3"/>${kind === 'interface' ? '<text x="11" y="7" font-size="5" fill="#fff" text-anchor="middle">I</text>' : kind === 'enum' ? '<text x="11" y="7" font-size="5" fill="#fff" text-anchor="middle">E</text>' : ''}</svg>`;
  if (kind === 'text') return '<span class="txt-ico">T</span>';
  if (kind === 'swimlane') return '<svg viewBox="0 0 22 18" width="22" height="18"><g fill="none" stroke="#fff" stroke-width="1.3"><rect x="1" y="1" width="20" height="16"/><path d="M1 4.5H21M5.5 4.5V17M1 10.75H21"/></g></svg>';
  if (MORE_KINDS.includes(kind) || kind === 'package' || kind === 'component') {
    // drawn at 3x and scaled down, so shapes with fixed insets keep positive sizes
    const b = outline({ kind, fill: 'none', stroke: 'white', text: '' }, 60, 48).replace(/fill="(?!none)[^"]*"/g, 'fill="none"').replace(/stroke="[^"]*"/g, 'stroke="#fff"').replace(/stroke-width="[^"]*"/g, 'stroke-width="3.4"').replace(/ vector-effect="[^"]*"/g, '');
    return `<svg viewBox="-2 -2 64 52" width="22" height="18">${b}</svg>`;
  }
  if (kind === 'icon') return '<span class="material-icons">dns</span>';
  const s = { kind, fill: 'none', stroke: 'white', text: kind === 'frame' ? '' : '' };
  const body = outline({ ...s, kind: kind === 'frame' ? 'rect' : kind === 'group' ? 'rounded' : kind }, w, h).replace(/fill="[^"]*"/g, 'fill="none"').replace(/stroke="[^"]*"/g, 'stroke="#fff"');
  const extra = kind === 'frame' ? '<path d="M1,1 H9 V5 L7,7 H1" fill="none" stroke="#fff" stroke-width="1.2"/>' : kind === 'group' ? '' : '';
  return `<svg viewBox="-1 -1 ${w + 2} ${h + 2}" width="22" height="18"${kind === 'group' ? ' stroke-dasharray="3 2"' : ''}>${body}${extra}</svg>`;
}

export function linkIcon(preset) {
  const p = LINK_PRESETS[preset];
  const pts = p.route === 'elbow' ? [[2, 15], [11, 15], [11, 5], [20, 5]] : [[2, 15], [20, 5]];
  const n = pts.length;
  const dirEnd = unit(pts[n - 2], pts[n - 1]);
  const dirStart = unit(pts[1], pts[0]);
  return `<svg viewBox="0 0 22 20" width="22" height="20"><polyline points="${pts.map((q) => q.join(',')).join(' ')}" fill="none" stroke="#fff" stroke-width="1.5"${p.dash ? ' stroke-dasharray="3 2"' : ''}/>${marker(p.end, pts[n - 1], dirEnd, '#fff', 0.6)}${marker(p.start, pts[0], dirStart, '#fff', 0.6)}</svg>`;
}

export function msgIcon(kind) {
  if (kind === 'self') return `<svg viewBox="0 0 22 20" width="22" height="20"><path d="M3 5 H17 V14 H5" fill="none" stroke="#fff" stroke-width="1.5"/>${marker('arrow', [4, 14], [-1, 0], '#fff', 0.6)}</svg>`;
  if (kind === 'reply') return `<svg viewBox="0 0 22 20" width="22" height="20"><path d="M20 10 H2" stroke="#fff" stroke-width="1.5" stroke-dasharray="3 2"/>${marker('arrow', [2, 10], [-1, 0], '#fff', 0.6)}</svg>`;
  return `<svg viewBox="0 0 22 20" width="22" height="20"><path d="M2 10 H20" stroke="#fff" stroke-width="1.5"/>${marker(kind === 'sync' ? 'arrow' : 'open', [20, 10], [1, 0], '#fff', 0.6)}</svg>`;
}

// ---- geometry
function unit(a, b) { const dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; }

function marker(kind, p, u, color, k = 1, bg = '#282828') {
  if (!kind || kind === 'none') return '';
  const [px, py] = p; const [ux, uy] = u; const nx = -uy, ny = ux;
  const at = (d, s = 0) => [px - ux * d * k + nx * s * k, py - uy * d * k + ny * s * k];
  const P = (q) => q.map((v) => v.toFixed(1)).join(',');
  switch (kind) {
    case 'arrow': return `<polygon class="mf" points="${P([px, py])} ${P(at(11, 5))} ${P(at(11, -5))}" fill="${color}" stroke="${color}" stroke-width="1"/>`;
    case 'open': return `<polyline points="${P(at(11, 6))} ${P([px, py])} ${P(at(11, -6))}" fill="none" stroke="${color}" stroke-width="1.6"/>`;
    case 'triangle': return `<polygon points="${P([px, py])} ${P(at(14, 8))} ${P(at(14, -8))}" fill="${bg}" stroke="${color}" stroke-width="1.6"/>`;
    case 'diamond': return `<polygon points="${P([px, py])} ${P(at(9, 6))} ${P(at(18, 0))} ${P(at(9, -6))}" fill="${bg}" stroke="${color}" stroke-width="1.6"/>`;
    case 'diamondFilled': return `<polygon class="mf" points="${P([px, py])} ${P(at(9, 6))} ${P(at(18, 0))} ${P(at(9, -6))}" fill="${color}" stroke="${color}" stroke-width="1.6"/>`;
    case 'circle': { const c = at(5); return `<circle cx="${c[0]}" cy="${c[1]}" r="${4.5 * k}" fill="${bg}" stroke="${color}" stroke-width="1.6"/>`; }
    default: return '';
  }
}

const SIDES = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
function sidePoint(r, side) {
  switch (side) {
    case 'n': return [r.x + r.w / 2, r.y];
    case 's': return [r.x + r.w / 2, r.y + r.h];
    case 'e': return [r.x + r.w, r.y + r.h / 2];
    default: return [r.x, r.y + r.h / 2];
  }
}

// where the line from the box centre towards (tx,ty) leaves the outline
function boundary(r, kind, tx, ty) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  let dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) dy = 1;
  const hw = r.w / 2, hh = r.h / 2;
  let t;
  if (kind === 'ellipse' || kind === 'connector' || kind === 'usecase') t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  else if (kind === 'decision') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else t = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9));
  return [cx + dx * t, cy + dy * t];
}

function autoSides(a, b) {
  const acx = a.x + a.w / 2, acy = a.y + a.h / 2, bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  if (gapY >= gapX) return bcy > acy ? ['s', 'n'] : ['n', 's'];
  return bcx > acx ? ['e', 'w'] : ['w', 'e'];
}

export function linkGeometry(l, rects, shapesById) {
  const a = rects[l.from], b = rects[l.to];
  if (!a || !b) return null;
  const ka = shapesById[l.from]?.kind, kb = shapesById[l.to]?.kind;
  let pts;
  if (l.from === l.to) {
    const x = a.x + a.w, y = a.y + a.h / 2;
    pts = [[x, y - 12], [x + 34, y - 12], [x + 34, y + 12], [x, y + 12]];
  } else if ((l.route || 'straight') === 'elbow') {
    const [sa, sb] = autoSides(a, b);
    const s1 = l.fromPort || sa, s2 = l.toPort || sb;
    const p = sidePoint(a, s1), q = sidePoint(b, s2);
    const h1 = s1 === 'e' || s1 === 'w', h2 = s2 === 'e' || s2 === 'w';
    if (h1 && h2) { const mx = (p[0] + q[0]) / 2; pts = [p, [mx, p[1]], [mx, q[1]], q]; }
    else if (!h1 && !h2) { const my = (p[1] + q[1]) / 2; pts = [p, [p[0], my], [q[0], my], q]; }
    else if (h1) pts = [p, [q[0], p[1]], q];
    else pts = [p, [p[0], q[1]], q];
    pts = pts.filter((pt, i) => i === 0 || Math.hypot(pt[0] - pts[i - 1][0], pt[1] - pts[i - 1][1]) > 0.5);
    if (pts.length < 2) pts = [p, q];
  } else {
    const ca = l.fromPort ? sidePoint(a, l.fromPort) : null;
    const cb = l.toPort ? sidePoint(b, l.toPort) : null;
    const p = ca || boundary(a, ka, cb ? cb[0] : b.x + b.w / 2, cb ? cb[1] : b.y + b.h / 2);
    const q = cb || boundary(b, kb, p[0], p[1]);
    pts = [p, q];
  }
  return { pts };
}

function midpoint(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  let half = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (half <= seg) { const t = seg ? half / seg : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
    half -= seg;
  }
  return pts[0];
}

const textW = (t) => [...String(t)].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2e80 ? 12.6 : 7), 0);
function labelSvg(text, at, color) {
  if (!text) return '';
  const ls = String(text).split('\n');
  const w = Math.max(...ls.map(textW)) + 10, h = ls.length * 14 + 6;
  return `<rect x="${at[0] - w / 2}" y="${at[1] - h / 2}" width="${w}" height="${h}" rx="3" fill="#282828" opacity="0.92"/><text class="lnk-label" x="${at[0]}" y="${at[1] - (ls.length - 1) * 7 + 4}" text-anchor="middle" fill="${color}">${ls.map((t, i) => `<tspan x="${at[0]}" dy="${i ? 14 : 0}">${esc(t)}</tspan>`).join('')}</text>`;
}

export function linkSvg(l, rects, shapesById, { selected = false, bg = '#282828' } = {}) {
  const g = linkGeometry(l, rects, shapesById);
  if (!g) return '';
  const color = selected ? '#ffffff' : lineOf(l.color);
  const pts = g.pts;
  const n = pts.length;
  const P = pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
  const mid = midpoint(pts);
  return `<g class="lnk${selected ? ' sel' : ''}" data-link="${esc(l.id)}" style="--lc:${lineOf(l.color)}">
<polyline class="hit" points="${P}" fill="none" stroke="transparent" stroke-width="12"/>
<polyline class="ln" points="${P}" fill="none" stroke="${color}" stroke-width="${selected ? 2.2 : 1.6}"${l.dash ? ' stroke-dasharray="6 4"' : ''}/>
${marker(l.end, pts[n - 1], unit(pts[n - 2], pts[n - 1]), color, 1, bg)}${marker(l.start, pts[0], unit(pts[1], pts[0]), color, 1, bg)}
${labelSvg(l.label, mid, selected ? '#ffffff' : '#e8e8e8')}</g>`;
}

// sequence messages: y is relative to the sender's top
export const LL_HEAD = 44;
export function msgGeometry(m, rects, shapesById) {
  const a = rects[m.from], b = rects[m.to];
  if (!a || !b) return null;
  const head = (s) => (s?.kind === 'actorline' ? 92 : LL_HEAD);
  const y = a.y + Math.max(head(shapesById[m.from]) + 8, m.y || 80);
  const xa = a.x + a.w / 2, xb = b.x + b.w / 2;
  if (m.from === m.to || m.kind === 'self') {
    return { pts: [[xa + 7, y], [xa + 50, y], [xa + 50, y + 22], [xa + 7, y + 22]], label: [xa + 56, y + 4], anchor: 'start' };
  }
  const dir = xb >= xa ? 1 : -1;
  return { pts: [[xa + 7 * dir, y], [xb - 7 * dir, y]], label: [(xa + xb) / 2, y - 7], anchor: 'middle' };
}

export function msgSvg(m, rects, shapesById, { selected = false, bg = '#282828', num } = {}) {
  const g = msgGeometry(m, rects, shapesById);
  if (!g) return '';
  const color = selected ? '#ffffff' : lineOf(m.color);
  const pts = g.pts, n = pts.length;
  const P = pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
  const dash = m.kind === 'reply' ? ' stroke-dasharray="6 4"' : '';
  const head = m.kind === 'async' ? 'open' : 'arrow';
  const text = num ? (m.label ? `${num}. ${m.label}` : String(num)) : (m.label || '');
  return `<g class="msg${selected ? ' sel' : ''}" data-msg="${esc(m.id)}" style="--lc:${lineOf(m.color)}">
<polyline class="hit" points="${P}" fill="none" stroke="transparent" stroke-width="12"/>
<polyline class="ln" points="${P}" fill="none" stroke="${color}" stroke-width="${selected ? 2.2 : 1.6}"${dash}/>
${marker(head, pts[n - 1], unit(pts[n - 2], pts[n - 1]), color, 1, bg)}
<text class="lnk-label" x="${g.label[0]}" y="${g.label[1]}" text-anchor="${g.anchor}" fill="${selected ? '#fff' : '#e8e8e8'}">${esc(text)}</text></g>`;
}

export function msgLabelPoint(m, rects, shapesById) {
  const g = msgGeometry(m, rects, shapesById);
  return g ? g.label : null;
}
export function linkLabelPoint(l, rects, shapesById) {
  const g = linkGeometry(l, rects, shapesById);
  return g ? midpoint(g.pts) : null;
}
export { SIDES };
