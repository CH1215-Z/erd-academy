import { getSample } from '../samples.js';

const paths = {
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  cap: 'M2 9l10-5 10 5-10 5zM6 11v6q6 5 12 0v-6M22 9v7',
  hash: 'M10 3L6 21M18 3l-4 18M4 9h17M3 15h17',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  table: 'M3 4h18v16H3zM3 10h18M10 10v10M3 15h18',
  key: 'M14 11a5 5 0 1 0-2-2L3 18v3h4v-3h3v-3zM17 7h.1',
  link: 'M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6', close: 'M6 6l12 12M6 18 18 6',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5M12 7.5v.3',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  group: 'M12 8a3 3 0 1 1-6 0 3 3 0 1 1 6 0M3 20v-1a5 5 0 0 1 10 0v1M16 5.5a3 3 0 0 1 0 5.5M17 14a5 5 0 0 1 4 5v1',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  logout: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
};
export const icon = name => `<svg class="gi ${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;

// Each lesson has two parent tables and one linking table.
const lessons = [
  ['schoolSample00001', '수강 신청', '한 학생이 여러 과목을 듣고 한 과목에 여러 학생이 참여할 수 있어요. 수강 테이블은 학번과 과목번호를 묶어 한 건의 수강을 구분합니다.'],
  ['librarySample0001', '도서 대출', '대출 테이블의 도서번호와 회원번호로 누가 어떤 책을 빌렸는지 알 수 있어요. 같은 책을 다시 빌려도 대출 번호로 구분할 수 있습니다.'],
  ['hospitalSample001', '병원 예약', '예약 테이블은 환자번호와 의사번호로 환자와 의사를 연결합니다. 같은 환자와 의사의 여러 예약은 예약 번호로 구분해요.'],
];
const pointer = name => `<span aria-hidden="true" class="pointer"><svg viewBox="0 0 28 30"><path d="M2 3Q1 1 4 2L25 14Q27 16 24 17L14 18L9 27Q7 29 6 26Z" fill="currentColor" stroke="white" stroke-width="2"/></svg><b>${name}</b></span>`;

export function wirePreview(root) {
  const dialog = root.querySelector('dialog');
  const stage = root.querySelector('.stage');
  let index = 0;
  function explain(title, body) {
    dialog.innerHTML = `<button aria-label="닫기">${icon('close')}</button><h2 id="detailTitle">${title}</h2>${body}`;
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.showModal();
  }
  root.querySelector('#guide').onclick = () => explain('이용 가이드', `
    <h3>1. 수업 참여</h3><p>이름, 숫자 4자리 비밀번호, 조를 입력하세요. 처음이면 그 비밀번호로 바로 계정이 만들어지고, 조는 처음 고른 조로 정해져요.</p>
    <h3>2. 함께 편집</h3><p>상단의 함께 편집하기를 누르세요. 학생 이름을 고르고 같이 편집을 누르면 친구와 같은 프로젝트가 열려요.</p>
    <h3>역할</h3><p><b>조장</b>은 조에 가장 먼저 들어온 학생이 맡고, 조원의 역할을 정해요. <b>조장·조원</b>은 내 ERD와 우리 조 ERD를 만들고 고치고 지우며, 다른 조 ERD는 보고 댓글만 달 수 있어요(복사·삭제는 안 돼요). <b>검토자</b>는 모든 조를 보고 댓글만 달고, <b>방문자</b>는 보기만 해요. 조를 옮기는 건 관리자만 할 수 있어요.</p>
    <h3>3. 결과물 저장</h3><p>수업이 끝나면 읽기 전용으로 바뀝니다. 내보내기로 이미지, SQL, 엑셀 파일을 저장할 수 있어요.</p>`);
  function render() {
    const [id, title, description] = lessons[index];
    const { tables, relations } = getSample(id);
    root.querySelector('.lesson').textContent = `${title} ERD`;
    const foreign = new Map(relations.map(r => [r.cols[0].child, r.cols[0].parent]));
    // Connect the primary key row to its matching foreign key, in stage coordinates.
    const lines = relations.map((r, i) => {
      const start = i ? 350 : 90;
      const end = 220 + 36 * tables[2].columns.findIndex(c => c.id === r.cols[0].child);
      return `<path d="M260 ${start} H308 Q320 ${start} 320 ${start + (i ? -12 : 12)} V${end + (i ? 12 : -12)} Q320 ${end} 332 ${end} H380"/>
        <circle cx="260" cy="${start}" r="5"/><circle cx="380" cy="${end}" r="5"/>`;
    }).join('');
    stage.innerHTML = `<svg class="wires" viewBox="0 0 640 480" aria-hidden="true">${lines}</svg>` +
      tables.map(t => `<button class="entity" aria-label="${t.logical} 테이블 자세히 보기">
        <strong>${icon('table')}${t.physical}<small>${t.logical}</small></strong>
        ${t.columns.map(c => `<span><i>${c.pk ? icon('key') : ''}${foreign.has(c.id) ? icon('link') : ''}</i>${c.physical}<small>${c.type}</small></span>`).join('')}
      </button>`).join('') + pointer('지민') + pointer('관리자');
    stage.querySelectorAll('button').forEach((btn, i) => {
      const t = tables[i];
      btn.onclick = () => explain(`${t.logical} · ${t.physical}`, `<p>${description}</p>
        ${t.columns.map(c => `<section><b>${c.logical} · ${c.physical}</b>
          <small>${c.type}${c.pk ? ' · 기본 키' : ''}${foreign.has(c.id) ? ' · 외래 키 → ' + foreign.get(c.id) : ''}</small></section>`).join('')}`);
    });
  }
  root.querySelectorAll('[data-step]').forEach(b => b.onclick = () => {
    index = (index + Number(b.dataset.step) + lessons.length) % lessons.length;
    render();
  });
  render();
}
