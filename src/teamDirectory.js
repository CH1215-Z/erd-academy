// Presence is scoped to the team. It carries field identifiers, never draft text.
export function directoryMarkup(esc, team, people, student, query, armed) {
  const nameOf = d => d.createdBy || d.updatedBy || '이름 없음';
  const names = [...new Set([...people.map(p => p.nick), ...team.list.map(nameOf)])];
  const online = new Set(people.map(p => p.nick));
  const filter = (name, label) => `<button class="tm-filter" data-tm="student" data-name="${esc(name)}"
    aria-pressed="${student === name}">${online.has(name) ? '<i aria-label="접속 중"></i>' : ''}${esc(label)}</button>`;
  const rows = team.list.filter(d => {
    const active = people.filter(p => p.dia === d.id).map(p => p.nick);
    return (!student || student === nameOf(d) || active.includes(student)) &&
      [d.name, nameOf(d), ...active].some(v => String(v).toLowerCase().includes(query.trim().toLowerCase()));
  }).map(d => {
    const current = team.shared?.id === d.id;
    const active = people.filter(p => p.dia === d.id);
    const id = esc(d.id);
    const editors = active.map(p => esc(p.nick) + (p.table ? ' · ' + esc(p.table) + ' 편집 중' : '')).join(', ');
    return `<li class="tm-row${current ? ' cur' : ''}">
      <div class="tm-main">
        <b>${esc(d.name || '제목 없음')}</b>
        <small>${d.createdBy ? '공유' : '최근 수정'} · ${esc(nameOf(d))}　표 ${Number(d.tables) || 0}개 · 도형 ${Number(d.shapes) || 0}개</small>
        ${editors ? `<small class="tm-active">접속 ${active.length}명　${editors}</small>` : ''}
      </div>
      <div class="tm-actions">
        ${current ? '<span class="tm-cur">열려 있음</span>' : `<button class="btn primary" data-tm="open" data-id="${id}">같이 편집</button>`}
        <button class="btn" data-tm="copy" data-id="${id}">내 작업으로 복사</button>
        <button class="btn" data-tm="link" data-id="${id}" title="공유 링크 복사" aria-label="공유 링크 복사"><span class="material-icons">link</span></button>
        <button class="btn danger" data-tm="del" data-id="${id}" title="공유 프로젝트 삭제" aria-label="공유 프로젝트 삭제">${armed === d.id ? '정말 삭제' : '<span class="material-icons">delete_outline</span>'}</button>
      </div></li>`;
  }).join('');
  const empty = !team.listLoaded ? '불러오는 중…' : student || query ? '조건에 맞는 공유 프로젝트가 없습니다.' : '아직 공유된 프로젝트가 없습니다.';
  return `<div class="tm-filters">${filter('', '전체')}${names.map(n => filter(n,n)).join('')}</div>
    <div class="tm-caption"><b>공유 프로젝트</b><span>● 접속 중 ${people.length}명</span></div>
    ${rows ? `<ul class="plain tm-list">${rows}</ul>` : `<p class="muted tm-empty">${empty}</p>`}`;
}
