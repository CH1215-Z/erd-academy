// Starting points for the "new diagram" dialog. Each returns a fresh diagram body.
import { getSample, defaultDomains } from './samples.js';

const S = (id, kind, x, y, w, h, text, extra = {}) => ({ id, kind, x, y, w, h, text, fill: 'white', stroke: 'default', ...extra });
const L = (id, from, to, extra = {}) => ({ id, from, to, route: 'elbow', dash: false, start: 'none', end: 'arrow', label: '', color: 'default', fromPort: '', toPort: '', ...extra });
const M = (id, from, to, y, label, kind = 'sync') => ({ id, from, to, y, label, kind, color: 'default' });
const base = (name, kind) => ({ name, description: '', view: 'both', kind, tables: [], relations: [], memos: [], domains: [], shapes: [], links: [], msgs: [] });

function flow() {
  const d = base('주문 처리 흐름', 'flow');
  d.shapes = [
    S('f1', 'terminator', 260, 20, 160, 50, '시작', { fill: 'green' }),
    S('f2', 'io', 250, 110, 180, 60, '주문 정보 입력', { fill: 'blue' }),
    S('f3', 'decision', 255, 210, 170, 90, '재고가 있는가?', { fill: 'yellow' }),
    S('f4', 'process', 260, 340, 160, 60, '결제 요청'),
    S('f5', 'database', 520, 330, 110, 84, '주문 DB', { fill: 'purple' }),
    S('f6', 'process', 520, 220, 160, 60, '입고 요청'),
    S('f7', 'terminator', 260, 450, 160, 50, '끝', { fill: 'green' }),
  ];
  d.links = [
    L('fl1', 'f1', 'f2'), L('fl2', 'f2', 'f3'),
    L('fl3', 'f3', 'f4', { label: '예' }), L('fl4', 'f3', 'f6', { label: '아니오' }),
    L('fl5', 'f4', 'f5', { route: 'straight', dash: true, label: '저장' }), L('fl6', 'f4', 'f7'),
    L('fl7', 'f6', 'f2', { fromPort: 'n', toPort: 'e' }),
  ];
  return d;
}

function seq() {
  const d = base('로그인 시퀀스', 'seq');
  d.shapes = [
    S('p1', 'actorline', 40, 20, 90, 520, '사용자', { fill: 'none' }),
    S('p2', 'lifeline', 200, 20, 130, 520, '웹 화면'),
    S('p3', 'lifeline', 400, 20, 130, 520, '인증 서버', { fill: 'blue' }),
    S('p4', 'lifeline', 600, 20, 130, 520, 'DB', { fill: 'purple' }),
    S('a1', 'activation', 458, 168, 14, 215, ''),
    S('fr', 'frame', 180, 310, 570, 180, 'alt', { fill: 'none', guard: '[비밀번호 맞음]', ops: [{ y: 90, text: '[else]' }] }),
  ];
  d.msgs = [
    M('m1', 'p1', 'p2', 110, '아이디/비밀번호 입력'),
    M('m2', 'p2', 'p3', 150, 'POST /login'),
    M('m3', 'p3', 'p4', 190, '사용자 조회'),
    M('m4', 'p4', 'p3', 230, '사용자 정보', 'reply'),
    M('m5', 'p3', 'p3', 255, '비밀번호 확인', 'self'),
    M('m6', 'p3', 'p2', 350, '토큰 발급', 'reply'),
    M('m7', 'p2', 'p1', 430, '오류 표시', 'reply'),
  ];
  return d;
}

function uml() {
  const d = base('결제 도메인 클래스', 'uml');
  d.shapes = [
    S('c1', 'interface', 280, 20, 210, 80, 'PaymentMethod', { fill: 'blue', attrs: '', methods: '+ pay(amount: Money): Receipt' }),
    S('c2', 'class', 120, 200, 200, 110, 'CardPayment', { attrs: '- cardNo: String\n- expiry: YearMonth', methods: '+ pay(amount: Money): Receipt' }),
    S('c3', 'class', 450, 200, 200, 110, 'BankTransfer', { attrs: '- bank: String\n- account: String', methods: '+ pay(amount: Money): Receipt' }),
    S('c4', 'class', 280, 400, 210, 120, 'Order', { attrs: '- id: Long\n- items: List<OrderItem>\n- status: OrderStatus', methods: '+ total(): Money\n+ cancel(): void' }),
    S('c5', 'class', 600, 420, 170, 80, 'OrderItem', { attrs: '- qty: int\n- price: Money', methods: '' }),
    S('c6', 'enum', 40, 420, 160, 90, 'OrderStatus', { fill: 'yellow', attrs: 'READY\nPAID\nSHIPPED\nCANCELED', methods: '' }),
  ];
  d.links = [
    L('u1', 'c2', 'c1', { dash: true, end: 'triangle' }),
    L('u2', 'c3', 'c1', { dash: true, end: 'triangle' }),
    L('u3', 'c4', 'c1', { route: 'straight', end: 'open', label: '결제수단', dash: false, toPort: 's' }),
    L('u4', 'c4', 'c5', { route: 'straight', start: 'diamondFilled', end: 'none', label: '1..*' }),
    L('u5', 'c4', 'c6', { route: 'straight', dash: true, end: 'open' }),
  ];
  return d;
}

function arch() {
  const d = base('서비스 구성도', 'shapes');
  d.shapes = [
    S('g1', 'group', 230, 30, 470, 340, 'AWS VPC', { fill: 'none' }),
    S('i1', 'icon', 60, 160, 84, 84, '사용자', { fill: 'none', icon: 'groups' }),
    S('i2', 'icon', 270, 160, 84, 84, '로드 밸런서', { fill: 'none', icon: 'hub', stroke: 'orange' }),
    S('i3', 'icon', 440, 80, 84, 84, 'API 서버 1', { fill: 'none', icon: 'dns' }),
    S('i4', 'icon', 440, 240, 84, 84, 'API 서버 2', { fill: 'none', icon: 'dns' }),
    S('i5', 'cylinder', 590, 160, 90, 90, 'MySQL', { fill: 'purple' }),
    S('i6', 'cloud', 760, 150, 160, 96, '결제 대행사', { fill: 'gray' }),
  ];
  const A = (id, a, b, x = {}) => L(id, a, b, { route: 'straight', ...x });
  d.links = [A('a1', 'i1', 'i2', { label: 'HTTPS' }), A('a2', 'i2', 'i3'), A('a3', 'i2', 'i4'), A('a4', 'i3', 'i5'), A('a5', 'i4', 'i5'), A('a6', 'i5', 'i6', { dash: true, label: '외부 API', start: 'arrow' })];
  return d;
}

export const TEMPLATES = [
  { key: 'erd', icon: 'table_chart', label: '빈 ERD', desc: '테이블과 관계로 데이터베이스 설계', make: () => ({ ...base('Untitled', 'erd'), domains: defaultDomains() }) },
  { key: 'erdSample', icon: 'storage', label: 'ERD 예시', desc: '쇼핑몰 예시 테이블 9개', make: () => ({ ...getSample('A2soSyPB2aE2CwXWR'), kind: 'erd' }) },
  { key: 'flow', icon: 'account_tree', label: '플로차트', desc: '처리·판단·입출력 흐름', make: flow },
  { key: 'seq', icon: 'view_week', label: '시퀀스 다이어그램', desc: '참여자 사이에 오가는 메시지 순서', make: seq },
  { key: 'uml', icon: 'schema', label: 'UML 클래스 다이어그램', desc: '클래스·인터페이스와 상속·연관', make: uml },
  { key: 'shapes', icon: 'category', label: '도형/아키텍처', desc: '서버·DB·클라우드 아이콘으로 구성도', make: arch },
  { key: 'blankFlow', icon: 'crop_square', label: '빈 캔버스', desc: '아무것도 없이 도형부터 시작', make: () => base('Untitled', 'shapes') },
];
