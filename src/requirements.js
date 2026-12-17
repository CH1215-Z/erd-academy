// A project's requirements against the ERD. Each requirement line is cut into its nouns; a noun is
// found when a table or column has it in its logical name, physical name or comment (with a few
// common Korean-English pairs). All of a line's nouns found: 반영, some: 부분 반영, none: 미반영.
// It reads names only, so every result lists the words it found and the ones it did not.

const SYN = [
  ['회원', 'member user users account customer'], ['사용자', 'user users member account'], ['고객', 'customer client member'], ['주문', 'order orders'], ['상품', 'product item goods'],
  ['제품', 'product item'], ['결제', 'payment pay'], ['게시글', 'post board article'], ['게시판', 'board'], ['댓글', 'comment reply'], ['카테고리', 'category'], ['분류', 'category type'],
  ['장바구니', 'cart basket'], ['배송', 'delivery shipping ship'], ['리뷰', 'review'], ['후기', 'review'], ['쿠폰', 'coupon'], ['포인트', 'point'], ['예약', 'reservation booking reserve'],
  ['좌석', 'seat'], ['주차', 'parking park'], ['주차장', 'parking lot'], ['차량', 'vehicle car'], ['이름', 'name nm'], ['성명', 'name'], ['전화번호', 'phone tel mobile'], ['연락처', 'phone tel contact'],
  ['이메일', 'email mail'], ['주소', 'address addr'], ['가격', 'price'], ['금액', 'amount price amt'], ['수량', 'qty quantity count'], ['재고', 'stock inventory'], ['날짜', 'date dt'], ['일시', 'datetime at dt time'],
  ['상태', 'status state'], ['비밀번호', 'password pwd passwd'], ['아이디', 'login id username'], ['직원', 'employee emp staff'], ['사원', 'employee emp'], ['부서', 'department dept'],
  ['학생', 'student'], ['강의', 'lecture course class'], ['수강', 'enroll enrollment'], ['교수', 'professor'], ['이미지', 'image img photo'], ['사진', 'photo image'], ['파일', 'file attachment'],
  ['첨부', 'attachment file'], ['공지', 'notice'], ['공지사항', 'notice'], ['문의', 'inquiry question qna'], ['답변', 'answer reply'], ['좋아요', 'like'], ['알림', 'notification alarm notice'],
  ['메시지', 'message msg'], ['매장', 'store shop'], ['가게', 'store shop'], ['구역', 'zone area section'], ['지점', 'branch node point'], ['경로', 'route path'], ['위치', 'location position'],
  ['센서', 'sensor'], ['카메라', 'camera'], ['지도', 'map'], ['노드', 'node'], ['권한', 'role permission auth'], ['역할', 'role'], ['로그', 'log'], ['이력', 'history log'], ['기록', 'log record history'],
  ['코드', 'code cd'], ['설명', 'description desc comment'], ['내용', 'content body'], ['제목', 'title subject'], ['번호', 'no number id'], ['수량', 'qty quantity'], ['할인', 'discount'],
  ['환불', 'refund'], ['취소', 'cancel'], ['등급', 'grade level'], ['평점', 'rating score'], ['점수', 'score'], ['태그', 'tag'], ['팔로우', 'follow'], ['채팅', 'chat'], ['방', 'room'],
  ['일정', 'schedule'], ['출석', 'attendance'], ['성적', 'grade score'], ['과목', 'subject course'], ['도서', 'book'], ['대출', 'loan rental'], ['영화', 'movie film'], ['상영', 'screening show'],
  ['티켓', 'ticket'], ['병원', 'hospital'], ['진료', 'treatment visit'], ['의사', 'doctor'], ['환자', 'patient'], ['여부', 'yn flag is'], ['생년월일', 'birth birthday'], ['성별', 'gender sex'],
];
const SYN_MAP = new Map(SYN.map(([k, v]) => [k, v.split(' ')]));
const STOP = new Set(('시스템 기능 관리 가능 경우 정보 데이터 저장 조회 등록 수정 삭제 입력 확인 선택 처리 표시 제공 사용 이용 필요 해당 각각 모든 여러 하나 이상 이하 이후 이전 화면 페이지 버튼 '
  + '목록 상세 검색 기본 자동 직접 대한 위한 통해 따라 같은 다른 경우에 또한 그리고 또는 및 등 각 수 것 때 중 후 전 내 외 시 자신 본인 사람 누구 여부를 기준 방식 단위 최대 최소 항목 '
  + '작성 발급 지급 생성 변경 신청 승인 부여 연결 포함 가지 갖 남기 보관 관리자가 '
  + 'system feature function data info information manage list detail search page screen button can must should will the and for with from user\'s').split(/\s+/));
// a Korean word without its ending: 회원은 -> 회원, 주문할 -> 주문
const PARTICLE = /(으로써|으로서|에서는|에게서|으로는|이라는|라는|까지|부터|에서|에게|으로|이나|하고|처럼|보다|마다|조차|은|는|이|가|을|를|에|의|와|과|로|도|만|나|랑)$/;
const VERB = /(되어야|되어야|해야만|어야|아야|으며|이며|하며|며|합니다|됩니다|해야|하여|하며|하고|하는|하면|할|한다|된다|되며|되는|될|있다|있는|없다|없는|이다|이며|이고|된|한|함|됨|하기|되기|해서|하게|시킨다|시킬)$/;
function nouns(line) {
  const out = [];
  for (let w of line.split(/[\s,.;:()[\]{}"'“”‘’/·~!?<>|=+*&^%$#@`-]+/)) {
    if (!w) continue;
    if (/^[A-Za-z][A-Za-z0-9_]*$/.test(w)) { if (w.length >= 3 && !STOP.has(w.toLowerCase())) out.push(w.toLowerCase()); continue; }
    if (!/[가-힣]/.test(w)) continue;
    w = w.replace(/[^가-힣A-Za-z0-9]/g, '');
    let prev;
    do { prev = w; w = w.replace(VERB, '').replace(PARTICLE, ''); } while (w !== prev && w.length > 1);
    if (w.length < 2 || STOP.has(w) || /^(있|없|하|되|이|그|저|것|수|등)/.test(w) && w.length < 3) continue;
    if (/(하다|되다|있다)$/.test(w)) continue;
    out.push(w);
  }
  return [...new Set(out)];
}

// the requirement lines: numbered or bulleted lines, else sentences
export function splitRequirements(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  for (const l of lines) {
    const body = l.replace(/^(\[[^\]]*\]|[-*•▪◦·]|\(?\d+([.)]|\.\d+)*\)?|[가-하][.)]|REQ[-_ ]?\d+[:.)]?)\s*/i, '').trim();
    if (body.length < 4 || /[:：]$/.test(body) || /^#+\s/.test(l)) continue;
    for (const s of body.split(/(?<=[.!?。])\s+(?=\S)/)) if (s.trim().length >= 4) out.push(s.trim());
  }
  return out;
}

export function matchRequirements(d, text) {
  const names = [];
  for (const t of d.tables) {
    names.push({ t, c: null, words: [t.logical, t.comment].filter(Boolean).join(' '), phys: t.physical.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) });
    for (const c of t.columns) names.push({ t, c, words: [c.logical, c.comment].filter(Boolean).join(' '), phys: c.physical.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) });
  }
  const find = (w) => {
    const eng = /^[a-z]/.test(w) ? [w, w.replace(/s$/, '')] : SYN_MAP.get(w) || [];
    const hits = names.filter((n) => (/[가-힣]/.test(w) && n.words.includes(w)) || n.phys.some((p) => eng.includes(p) || eng.includes(p.replace(/s$/, ''))));
    // a table hit is worth more than a column hit
    return hits.sort((a, b) => (a.c ? 1 : 0) - (b.c ? 1 : 0));
  };
  const items = splitRequirements(text).map((line, i) => {
    const ws = nouns(line);
    const found = [], missing = [];
    const tables = new Set(), columns = new Set();
    for (const w of ws) {
      let h = find(w);
      // a compound such as 주문일시: both halves found
      if (!h.length && /^[가-힣]{3,}$/.test(w)) {
        for (let i = 1; i < w.length - 0 && !h.length; i++) {
          const a = find(w.slice(0, i)), b = w.length - i >= 1 ? find(w.slice(i)) : [];
          if (a.length && b.length && w.slice(i).length >= 1 && i >= 1 && (w.slice(0, i).length >= 2 || w.slice(i).length >= 2)) {
            const both = b.filter((n) => a.some((m) => m.t === n.t));
            h = both.length ? both : [...a.slice(0, 1), ...b.slice(0, 1)];
          }
        }
      }
      if (!h.length) { missing.push(w); continue; }
      found.push(`${w} → ${h.slice(0, 3).map((n) => (n.c ? `${n.t.physical}.${n.c.physical}` : n.t.physical)).join(', ')}`);
      for (const n of h.slice(0, 3)) { tables.add(n.t.physical); if (n.c) columns.add(`${n.t.physical}.${n.c.physical}`); }
    }
    const share = ws.length ? found.length / ws.length : 0;
    const status = !ws.length ? 'unknown' : share >= 0.75 ? 'done' : found.length ? 'partial' : 'missing';
    const why = !ws.length ? '이 문장에서 테이블·컬럼과 견줄 낱말을 찾지 못했어요.'
      : status === 'done' ? `낱말 ${ws.length}개 중 ${found.length}개가 ERD에 있어요.`
      : status === 'partial' ? `낱말 ${ws.length}개 중 ${found.length}개만 ERD에 있어요. 없는 것: ${missing.join(', ')}`
      : `ERD에서 ${missing.join(', ')}에 해당하는 테이블·컬럼을 찾지 못했어요.`;
    return { no: i + 1, text: line, status, tables: [...tables], columns: [...columns], found, missing, why };
  });
  const count = (s) => items.filter((x) => x.status === s).length;
  return { total: items.length, done: count('done'), partial: count('partial'), missing: count('missing'), unknown: count('unknown'), items,
    note: '이름(논리명·물리명·설명)만 비교한 결과예요. 업무 규칙이 맞게 담겼는지는 사람이 확인해야 해요.' };
}

export const REQ_STATUS = { done: '반영', partial: '부분 반영', missing: '미반영', unknown: '판단 못 함' };
