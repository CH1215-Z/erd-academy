// Presence is scoped to the classroom. It carries field identifiers, never draft text.
export function directoryMarkup(esc, team, people, student, query, armed, rooms = []) {
  const nameOf = d => d.createdBy || d.updatedBy || '이름 없음';
  const names = [...new Set([...people.map(p => p.nick), ...team.list.map(nameOf)])];
  const online = new Set(people.map(p => p.nick));
  const filter = (name, label) => `<button class="tm-filter" data-tm="student" data-name="${esc(name)}"
    aria-pressed="${student === name}">${online.has(name) ? '<i aria-label="접속 중"></i>' : ''}${esc(label)}</button>`;
  const term = query.trim().toLowerCase();
  const matches = values => values.some(v => String(v).toLowerCase().includes(term));
  const locked = document.body.classList.contains('class-locked');
  const live = rooms.filter(r => r.project !== null && matches([r.name, r.project || '', ...r.people]));
  const servers = !window.ACADEMY || student ? '' : `
    <div class="tm-caption"><b>다른 팀이 열어 둔 프로젝트</b><span>● 실시간 ${live.length}개</span></div>
    ${live.length ? `<ul class="plain tm-rooms">${live.map(r => `
      <li class="tm-row">
        <div class="tm-main">
          <b><span class="tm-badge">${esc(r.name)}</span>${esc(r.project || (r.failed ? '이름을 불러오지 못했어요' : '불러오는 중…'))}</b>
          <small class="tm-active">접속 ${r.people.length}명　${r.people.map(esc).join(', ')}</small>
        </div>
        <button class="btn primary" data-tm="enter" data-path="${esc(r.path)}">${locked ? '들어가서 보기' : '들어가서 편집'}</button>
      </li>`).join('')}</ul><small class="muted">입장하면 해당 팀으로 이동합니다. 수정한 내용은 원본에 저장됩니다.</small>`
      : `<p class="muted tm-idle">${term ? '검색 결과가 없습니다.' : '다른 팀이 공유 프로젝트를 열면 여기에 표시됩니다.'}</p>`}`;
  const rows = team.list.filter(d => {
    const active = people.filter(p => p.dia === d.id).map(p => p.nick);
    return (!student || student === nameOf(d) || active.includes(student)) &&
      matches([team.teamName, d.name, nameOf(d), ...active]);
  }).sort((a,b) => Number(people.some(p => p.dia === b.id)) - Number(people.some(p => p.dia === a.id))).map(d => {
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
        ${current ? `<button class="btn primary tm-cur" data-tm="resume">${locked ? '계속 보기' : '계속 편집'}</button>` : `<button class="btn primary" data-tm="open" data-id="${id}">${locked ? '열어 보기' : '같이 편집'}</button>`}
        <button class="btn" data-tm="copy" data-id="${id}">내 작업으로 복사</button>
        <button class="btn" data-tm="link" data-id="${id}" title="공유 링크 복사" aria-label="공유 링크 복사"><span class="material-icons">link</span></button>
        ${!team.canDelete || team.canDelete(d) ? `<button class="btn danger" data-tm="del" data-id="${id}" title="공유 프로젝트 삭제" aria-label="공유 프로젝트 삭제">${armed === d.id ? '정말 삭제' : '<span class="material-icons">delete_outline</span>'}</button>` : ''}
      </div></li>`;
  }).join('');
  const empty = !team.listLoaded ? '불러오는 중…' : student || query ? '조건에 맞는 공유 프로젝트가 없습니다.' : '아직 공유된 프로젝트가 없습니다.';
  return `${servers}<div class="tm-filters">${filter('', '전체')}${names.map(n => filter(n,n)).join('')}</div>
    <div class="tm-caption"><b>${esc(team.label ? team.label() : team.teamName)} · 공유 프로젝트</b><span>● 접속 중 ${people.length}명</span></div>
    ${rows ? `<ul class="plain tm-list">${rows}</ul>` : `<p class="muted tm-empty">${empty}</p>`}`;
}
