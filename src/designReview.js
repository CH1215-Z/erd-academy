// A design review for students: what may break the normal forms, columns that repeat a parent's
// data, relations that seem missing, cardinalities that do not match the keys, many-to-many that
// is not resolved, loops, lone tables, constraints and indexes worth adding, personal data.
// Names are all it can read, so each item says why it was raised and what to confirm: whether
// it is a real problem depends on the business rules.
import { colType } from './render.js';
import { CARDS } from './render.js';

const low = (s) => String(s || '').toLowerCase();
const words = (s) => String(s || '').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9가-힣]+/).filter(Boolean);
const KEYWORD = /^(id|no|seq|cd|code|key|num|sn)$/;
// what a key column names: member_id -> member, MEMBER_NO -> member
const stem = (name) => { const w = words(name); while (w.length > 1 && KEYWORD.test(w[w.length - 1])) w.pop(); return w.join('_'); };
const label = (t) => (t.logical && t.logical !== t.physical ? `${t.logical}(${t.physical})` : t.physical);
const cl = (t, c) => `${t.physical}.${c.physical}`;
const AUDIT = /^(created?_?(at|dt|date|by|id)?|updated?_?(at|dt|date|by|id)?|modified?_?(at|dt|date|by)?|reg_?(dt|date|id|user)?|mod_?(dt|date|id|user)?|upd_?(dt|date|id)?|ins_?(dt|date)?|del_?yn|use_?yn|deleted?_?(at|yn)?|is_?deleted|status|state|remark|remarks|note|notes|memo|description|desc|sort_?(order|no|seq)?|version|ver|name|title|type|use_at|del_at)$/;

export const CATEGORY = {
  '1nf': '제1정규형', '2nf': '제2정규형', '3nf': '제3정규형', duplicate: '중복 컬럼', missing_relation: '누락된 관계', cardinality: '카디널리티',
  many_to_many: '다대다 관계', cycle: '순환 참조', lonely: '연결 없는 테이블', constraint: '누락된 제약조건', index: '인덱스', privacy: '개인정보',
};

export function designReview(d) {
  const out = [];
  const add = (category, level, table, column, message, why, confirm, fix) => out.push({ category, level, table: table?.physical, ...(column ? { column: column.physical } : {}), message, why, confirm, ...(fix ? { fix } : {}) });
  const T = (id) => d.tables.find((t) => t.id === id);
  const fkCols = new Map(); // child column id -> relation
  for (const r of d.relations) for (const p of r.cols) fkCols.set(p.child, r);
  // the physical name and the logical name on their own lines: $ ends either (patterns use the m flag)
  const text = (c) => `${low(c.physical)}\n${c.logical || ''}`;
  const type = (c) => String(colType(d, c) || '').toUpperCase();
  const isText = (c) => /CHAR|TEXT|CLOB|STRING/.test(type(c));
  const isNum = (c) => /INT|NUMBER|NUMERIC|DECIMAL|FLOAT|DOUBLE|REAL|MONEY/.test(type(c));
  const isDate = (c) => /DATE|TIME/.test(type(c));
  const len = (c) => +(/\((\d+)/.exec(type(c)) || [])[1] || 0;
  const checked = (t, c) => (t.checks || []).some((k) => new RegExp(`(^|[^\\w])${c.physical.replace(/[$]/g, '\\$')}([^\\w]|$)`, 'i').test(k.expr));
  const uniqueOn = (t, ids) => {
    const key = [...ids].sort().join(',');
    const pk = t.columns.filter((c) => c.pk).map((c) => c.id).sort().join(',');
    return pk === key || (ids.length === 1 && t.columns.find((c) => c.id === ids[0])?.uq) || (t.uniques || []).some((u) => [...u.cols].sort().join(',') === key)
      || (t.indexes || []).some((x) => x.unique && x.cols.map((p) => p.id).sort().join(',') === key);
  };
  const indexed = (t, c) => t.columns.find((k) => k.pk)?.id === c.id || c.uq || (t.indexes || []).some((x) => x.cols[0]?.id === c.id) || (t.uniques || []).some((u) => u.cols[0] === c.id);
  const singlePk = new Map(); // a table's one key column name -> table
  for (const t of d.tables) { const pk = t.columns.filter((c) => c.pk); if (pk.length === 1) singlePk.set(low(pk[0].physical), t); }

  for (const t of d.tables) {
    const pk = t.columns.filter((c) => c.pk);
    const nonKey = t.columns.filter((c) => !c.pk && !fkCols.has(c.id));
    // ---- 1NF: repeating groups and lists in one column
    const groups = {};
    for (const c of t.columns) { const m = /^(.*?)[_ ]?(\d+)$/.exec(c.physical); if (m && m[1]) (groups[low(m[1])] ||= []).push(c); }
    for (const [base, cs] of Object.entries(groups)) {
      if (cs.length < 2) continue;
      add('1nf', 'warn', t, cs[0], `${t.physical}의 ${cs.map((c) => c.physical).join(', ')}는 같은 값을 번호만 바꿔 여러 칸에 담고 있어요 (반복 그룹).`,
        `이름이 ${base} + 번호로 이어지는 컬럼이 ${cs.length}개 있어요.`, `세 번째 ${base}가 필요해지면 컬럼을 또 늘려야 하나요? 그렇다면 반복 그룹이에요.`,
        `${base}를 따로 테이블(${t.physical}_${base.toUpperCase()}: ${pk.map((c) => c.physical).join(', ') || t.physical + '_ID'}, 순번, ${base})로 나누고 ${t.physical}와 1:N으로 잇기.`);
    }
    for (const c of t.columns) {
      if (!isText(c) && !/JSON/.test(type(c))) continue;
      if (/(_|^)(list|ids|arr|array|csv|tags)$|목록|리스트|들$/m.test(text(c)) || /(_ids|_list)$/i.test(c.physical)) {
        add('1nf', 'warn', t, c, `${cl(t, c)}에 여러 값을 한 칸에 모아 넣는 것 같아요.`, `이름(${c.logical || c.physical})이 목록을 뜻하고 타입이 ${type(c)}예요.`,
          '한 칸에 "1,2,3"처럼 여러 값을 쉼표로 넣나요? 그 값으로 검색하거나 조인해야 하나요?',
          `값 하나당 행 하나인 테이블로 나누세요. 다른 테이블의 키를 모은 것이라면 다대다 관계이므로 연결 테이블(${t.physical}_${(stem(c.physical) || 'ITEM').toUpperCase()})을 만드세요.`);
      }
    }
    // ---- 2NF: with a composite key, a column that depends on only part of it
    if (pk.length >= 2) {
      for (const k of pk) {
        const s = stem(k.physical);
        if (!s) continue;
        const parentRel = fkCols.get(k.id), parent = parentRel && T(parentRel.from);
        for (const c of nonKey) {
          const sameAsParent = parent && parent.columns.some((x) => !x.pk && low(x.physical) === low(c.physical));
          if (!(low(c.physical).startsWith(`${s}_`) || sameAsParent)) continue;
          add('2nf', 'warn', t, c, `${cl(t, c)}는 기본키 (${pk.map((x) => x.physical).join(', ')}) 전체가 아니라 ${k.physical}에만 정해지는 값일 수 있어요 (부분 함수 종속).`,
            sameAsParent ? `부모 ${parent.physical}에 같은 이름의 컬럼 ${c.physical}이(가) 있어요.` : `컬럼 이름이 키 컬럼 ${k.physical}의 ${s}로 시작해요.`,
            `${k.physical}가 같으면 ${c.physical}도 늘 같나요? 그렇다면 부분 종속이에요.`,
            `${c.physical}을(를) ${parent ? parent.physical : `${s.toUpperCase()} 테이블`}로 옮기고, 필요할 때 조인해서 가져오세요.`);
        }
      }
    }
    // ---- 3NF and repeats of a parent's data
    for (const r of d.relations.filter((x) => x.to === t.id && x.from !== t.id)) {
      const p = T(r.from);
      if (!p) continue;
      const ps = stem(p.physical) || low(p.physical);
      for (const c of nonKey) {
        const twin = p.columns.find((x) => !x.pk && (low(x.physical) === low(c.physical) || low(`${ps}_${x.physical}`) === low(c.physical)));
        if (!twin || AUDIT.test(low(twin.physical)) && low(twin.physical) === low(c.physical)) continue;
        add('duplicate', 'warn', t, c, `${cl(t, c)}는 부모 ${p.physical}의 ${twin.physical}과(와) 같은 값을 다시 저장하는 것 같아요 (이행 종속).`,
          `${t.physical}는 외래키로 ${p.physical}를 가리키고, ${p.physical}에 ${twin.physical}이(가) 있어요.`,
          `${p.physical}의 ${twin.physical}이(가) 바뀌면 ${t.physical}의 값도 같이 바꿔야 하나요? 아니면 그 시점의 값을 기록으로 남기는 것인가요 (예: 주문 당시 가격)?`,
          `기록용이 아니라면 ${c.physical}을(를) 지우고 ${p.physical}와 조인해서 쓰세요. 기록용이라면 이름에 그 뜻을 드러내세요 (예: ordered_${twin.physical}).`);
      }
    }
    for (const c of t.columns) {
      if (c.pk) continue;
      const s = stem(c.physical);
      if (!s || s === low(c.physical) || !/(_|^)(id|no|cd|code)$/i.test(c.physical)) continue;
      const deps = nonKey.filter((x) => x !== c && low(x.physical).startsWith(`${s}_`) && !/(_|^)(id|no|cd|code)$/i.test(x.physical));
      if (!deps.length) continue;
      const isFk = fkCols.has(c.id);
      add('3nf', isFk ? 'warn' : 'info', t, deps[0], `${deps.map((x) => x.physical).join(', ')}는 기본키가 아니라 ${c.physical}로 정해지는 값일 수 있어요 (이행 함수 종속).`,
        `같은 테이블에 ${c.physical}와 ${s}_로 시작하는 컬럼이 함께 있어요.${isFk ? ` ${c.physical}는 외래키예요.` : ''}`,
        `${c.physical}가 같으면 ${deps.map((x) => x.physical).join(', ')}도 늘 같나요?`,
        isFk ? `부모 테이블에 있는 값이면 ${deps.map((x) => x.physical).join(', ')}을(를) 지우고 조인하세요.` : `${s.toUpperCase()} 테이블(${c.physical}, ${deps.map((x) => x.physical).join(', ')})을 따로 만들고 외래키로 잇기.`);
    }
    // ---- relations that seem missing
    for (const c of t.columns) {
      if (fkCols.has(c.id)) continue;
      const target = singlePk.get(low(c.physical));
      const own = pk.length === 1 && pk[0].id === c.id;
      if (target && target !== t && !own && !/^(id|no|seq)$/i.test(c.physical)) {
        add('missing_relation', 'warn', t, c, `${cl(t, c)}는 ${target.physical}의 기본키와 이름이 같지만 관계(외래키)가 없어요.`,
          `${target.physical}의 기본키가 ${target.columns.find((x) => x.pk).physical}예요.`, `${c.physical}에 ${target.physical}에 있는 값만 들어가야 하나요?`,
          `${target.physical} → ${t.physical} 관계를 그어 외래키로 만드세요.`);
        continue;
      }
      if (own || target) continue;
      const s = stem(c.physical);
      if (!/(_|^)(id|no)$/i.test(c.physical) || !s) continue;
      const guess = d.tables.find((x) => x !== t && (low(x.physical) === s || low(x.physical) === `${s}s` || stem(x.physical) === s));
      if (guess) add('missing_relation', 'info', t, c, `${cl(t, c)}는 ${guess.physical}를 가리키는 키처럼 보이는데 관계가 없어요.`, `이름이 ${s}_로 시작하고 ${guess.physical} 테이블이 있어요.`,
        `${c.physical}이(가) ${guess.physical}의 행을 가리키나요?`, `맞다면 ${guess.physical} → ${t.physical} 관계를 그으세요.`);
    }
    // ---- constraints worth adding
    for (const c of t.columns) {
      if (fkCols.has(c.id) || c.pk) continue;
      const nm = text(c);
      if (isText(c) && len(c) && len(c) <= 2 && /(_|^)yn$|^is_|^has_|^use_|여부/m.test(nm) && !checked(t, c)) {
        add('constraint', 'warn', t, c, `${cl(t, c)}에 Y/N만 들어가도록 CHECK가 없어요.`, `이름(${c.logical || c.physical})이 여부를 뜻하고 타입이 ${type(c)}예요.`, '"Y", "N" 말고 다른 값이 들어가도 되나요?', `CHECK (${c.physical} IN ('Y', 'N'))`);
      } else if (isNum(c) && /(price|amount|amt|fee|cost|qty|quantity|stock|count|cnt|point|balance|salary|금액|가격|수량|재고|요금|잔액|포인트)/.test(nm) && !checked(t, c)) {
        add('constraint', 'info', t, c, `${cl(t, c)}에 음수가 들어가지 않게 하는 CHECK가 없어요.`, `이름이 금액·수량을 뜻해요.`, '0보다 작은 값이 들어갈 수 있나요 (환불, 차감 등)?', `CHECK (${c.physical} >= 0)`);
      } else if (isText(c) && /(^|_)(status|state)$|상태/m.test(nm) && !checked(t, c)) {
        add('constraint', 'info', t, c, `${cl(t, c)}에 들어갈 수 있는 상태 값이 정해져 있지 않아요.`, '상태 컬럼인데 CHECK도 코드 테이블 관계도 없어요.', '상태 값이 몇 가지로 정해져 있나요?', `CHECK (${c.physical} IN ('READY', 'DONE', ...)) 또는 상태 코드 테이블과 관계 잇기`);
      } else if (/(e_?mail|login_?id|user_?name|username|nickname|business_?no|이메일|아이디|닉네임|사업자)/.test(nm) && !uniqueOn(t, [c.id])) {
        add('constraint', 'info', t, c, `${cl(t, c)}에 UNIQUE가 없어요.`, '로그인이나 식별에 쓰이는 이름이에요.', '같은 값을 가진 행이 둘 있어도 되나요?', `UNIQUE (${c.physical})`);
      }
    }
    const dates = t.columns.filter(isDate);
    for (const a of dates) {
      const m = /^(.*?)(start|begin|from|시작)(.*)$/i.exec(a.physical);
      if (!m) continue;
      const b = dates.find((x) => x !== a && new RegExp(`^${m[1]}(end|finish|to|종료)${m[3]}$`, 'i').test(x.physical));
      if (b && !(t.checks || []).some((k) => new RegExp(a.physical, 'i').test(k.expr) && new RegExp(b.physical, 'i').test(k.expr))) {
        add('constraint', 'info', t, b, `${t.physical}의 ${b.physical}가 ${a.physical}보다 앞설 수 있어요.`, '시작·끝 날짜 컬럼이 짝으로 있는데 순서를 검사하는 CHECK가 없어요.', '끝 시각이 시작 시각보다 빠르면 안 되나요?', `CHECK (${b.physical} >= ${a.physical})`);
      }
    }
    // ---- indexes for looking up by date in tables that collect records
    if (d.relations.some((r) => r.to === t.id)) {
      for (const c of dates) {
        if (/(created|reg|ordered|paid|started|occurred|logged|written|requested)_?(at|dt|date)|일시|일자/.test(text(c)) && !indexed(t, c)) {
          add('index', 'info', t, c, `${cl(t, c)}로 기간 조회를 자주 한다면 인덱스가 도움이 돼요.`, '기록이 쌓이는 테이블(부모가 있는 테이블)의 날짜 컬럼이에요.', '이 날짜로 범위 검색(이번 달 주문 등)을 하나요?', `CREATE INDEX IDX_${t.physical}_${c.physical} ON ${t.physical} (${c.physical})`);
          break;
        }
      }
    }
    // ---- personal data
    for (const c of t.columns) {
      const nm = text(c);
      if (/(^|_)(password|passwd|pwd|pw|pass)($|_)|비밀번호|암호/m.test(nm)) {
        if (len(c) && len(c) < 60) add('privacy', 'warn', t, c, `${cl(t, c)} 길이(${len(c)})로는 해시 값이 들어가지 않아요. 비밀번호를 그대로 저장하는 설계로 보여요.`, `타입이 ${type(c)}예요. bcrypt 해시는 60자예요.`, '비밀번호를 해시해서 저장하나요?', `${c.physical}을(를) VARCHAR(100) 이상으로 늘리고 해시(bcrypt 등)만 저장하세요.`);
        else add('privacy', 'info', t, c, `${cl(t, c)}에는 해시한 값만 저장하세요.`, '비밀번호 컬럼이에요.', '평문이나 되돌릴 수 있는 암호화로 저장하지 않나요?', 'bcrypt·Argon2 같은 단방향 해시');
      } else if (/(jumin|rrn|ssn|resident|주민)/.test(nm)) {
        add('privacy', 'warn', t, c, `${cl(t, c)}는 주민등록번호예요. 법령에 근거가 없으면 수집할 수 없어요.`, '이름이 주민등록번호를 뜻해요.', '꼭 필요한가요? 생년월일·본인인증 결과로 대신할 수 없나요?', '빼는 것이 가장 좋고, 꼭 필요하면 암호화해서 저장하고 화면에는 가리세요.');
      } else if (/(card_?(no|num|number)|카드\s*번호|account_?(no|num)|계좌)/.test(nm)) {
        add('privacy', 'warn', t, c, `${cl(t, c)}는 금융 정보예요. 그대로 저장하면 안 돼요.`, '이름이 카드·계좌 번호를 뜻해요.', '결제 대행사 토큰으로 대신할 수 있나요?', '저장하지 않거나 암호화, 화면에는 일부만 표시');
      } else if (/(phone|mobile|tel|e_?mail|addr|address|birth|연락처|전화|휴대|이메일|주소|생년)/.test(nm)) {
        add('privacy', 'info', t, c, `${cl(t, c)}는 개인정보예요.`, '이름이 연락처·주소·생년월일을 뜻해요.', '누가 볼 수 있나요? 탈퇴하면 지우나요?', '조회 권한을 나누고, 화면과 로그에는 일부를 가리세요 (예: 010-****-1234).');
      }
    }
  }
  // ---- cardinality against the keys
  for (const r of d.relations) {
    const p = T(r.from), c = T(r.to);
    if (!p || !c || !r.cols.length) continue;
    const cc = r.cols.map((x) => c.columns.find((k) => k.id === x.child)).filter(Boolean);
    if (!cc.length) continue;
    const card = CARDS[r.card] || CARDS['z-n'];
    const name = `${p.physical} → ${c.physical}`;
    const required = cc.every((k) => k.nn || k.pk);
    if (card.parent === 'one' && !required) add('cardinality', 'warn', c, cc[0], `관계 ${name}는 부모가 반드시 있다고 그렸는데 외래키 ${cc.map((k) => k.physical).join(', ')}는 NULL을 허용해요.`,
      '카디널리티의 부모 쪽이 "반드시 하나", 외래키는 NOT NULL이 아니에요.', `${c.physical} 행이 ${p.physical} 없이 있을 수 있나요?`, '있을 수 없으면 외래키를 NOT NULL로, 있을 수 있으면 부모 쪽을 "없거나 하나"로 바꾸세요.');
    if (card.parent === 'zeroOne' && required) add('cardinality', 'info', c, cc[0], `관계 ${name}는 부모가 없어도 된다고 그렸는데 외래키는 NOT NULL이에요.`,
      '카디널리티의 부모 쪽이 "없거나 하나", 외래키는 NOT NULL이에요.', '부모가 없는 행이 정말 생기나요?', '둘 중 하나로 맞추세요.');
    const one = /one|exactlyOne|zeroOne/i.test(card.child) && !/many/i.test(card.child);
    const uq = uniqueOn(c, cc.map((k) => k.id));
    if (one && !uq) add('cardinality', 'warn', c, cc[0], `관계 ${name}는 1:1로 그렸지만 외래키에 UNIQUE가 없어 ${p.physical} 하나에 ${c.physical} 여러 행이 들어갈 수 있어요.`,
      '자식 쪽이 "하나"인데 외래키 컬럼이 기본키도 UNIQUE도 아니에요.', `${p.physical} 하나에 ${c.physical}가 정말 하나뿐인가요?`, `UNIQUE (${cc.map((k) => k.physical).join(', ')})를 넣거나 카디널리티를 1:N으로 바꾸세요.`);
    if (!one && uq && r.from !== r.to) add('cardinality', 'info', c, cc[0], `관계 ${name}는 1:N으로 그렸지만 외래키가 유일해서 실제로는 1:1이에요.`,
      '외래키 컬럼이 기본키이거나 UNIQUE예요.', `${p.physical} 하나에 ${c.physical}가 여러 개일 수 있어야 하나요?`, '여러 개여야 하면 UNIQUE를 빼고, 아니면 카디널리티를 1:1로 바꾸세요.');
  }
  // ---- many-to-many left unresolved: two tables pointing at each other
  const seenPair = new Set();
  for (const r of d.relations) {
    if (r.from === r.to) continue;
    const back = d.relations.find((x) => x.from === r.to && x.to === r.from);
    const key = [r.from, r.to].sort().join('|');
    if (!back || seenPair.has(key)) continue;
    seenPair.add(key);
    const a = T(r.from), b = T(r.to);
    add('many_to_many', 'warn', a, null, `${a.physical}와 ${b.physical}가 서로를 외래키로 가리켜요. 다대다를 양쪽 외래키로 표현한 것일 수 있어요.`,
      `${a.physical} → ${b.physical}, ${b.physical} → ${a.physical} 관계가 모두 있어요.`, `${a.physical} 하나에 ${b.physical} 여럿, ${b.physical} 하나에 ${a.physical} 여럿이 될 수 있나요?`,
      `연결 테이블 ${a.physical}_${b.physical}(${a.physical} 키, ${b.physical} 키)을 만들어 1:N 두 개로 나누세요.`);
  }
  // ---- loops of three or more tables (two are covered above, one is a tree)
  const graph = new Map(d.tables.map((t) => [t.id, d.relations.filter((r) => r.from === t.id && r.to !== t.id).map((r) => r.to)]));
  const loops = new Set();
  const walk = (start, at, path) => {
    for (const nx of graph.get(at) || []) {
      if (nx === start && path.length >= 3) { loops.add([...path].sort().join('|') + '#' + path.join('>')); continue; }
      if (path.includes(nx) || path.length > 6) continue;
      walk(start, nx, [...path, nx]);
    }
  };
  for (const t of d.tables) walk(t.id, t.id, [t.id]);
  const done = new Set();
  for (const l of loops) {
    const [k, p] = l.split('#');
    if (done.has(k)) continue;
    done.add(k);
    const names = p.split('>').map((id) => T(id).physical);
    add('cycle', 'info', T(p.split('>')[0]), null, `${[...names, names[0]].join(' → ')}로 관계가 한 바퀴 돌아요.`, '부모에서 자식으로 따라가면 처음 테이블로 돌아와요.',
      '이 순환이 업무에 꼭 필요한가요? 데이터를 넣고 지우는 순서가 꼬이지 않나요?', '관계 하나를 NULL 허용으로 바꾸거나, 다른 테이블을 거쳐 알 수 있는 관계라면 지우세요.');
  }
  // ---- tables with no relations at all
  if (d.tables.length >= 3) {
    for (const t of d.tables) {
      if (d.relations.some((r) => r.from === t.id || r.to === t.id)) continue;
      add('lonely', 'info', t, null, `${label(t)}는 다른 테이블과 이어져 있지 않아요.`, '관계가 하나도 없어요.', '독립된 설정·코드 테이블인가요, 아니면 관계를 빠뜨렸나요?', '다른 테이블이 이 테이블의 값을 쓰면 관계를 그으세요. 쓰지 않는 테이블이면 지워도 돼요.');
    }
  }
  const order = { warn: 0, info: 1 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

// counts by category for the summary line
export function reviewCounts(list) {
  const out = {};
  for (const x of list) out[x.category] = (out[x.category] || 0) + 1;
  return out;
}
