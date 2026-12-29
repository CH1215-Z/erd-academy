// Academy site entry: log in with a name, a 4-digit password and a group, pick an ERD on the
// home page, then open the editor on the class's shared storage. The admin (관리자) opens #admin.
import { aiExamples } from '../ai-examples.js';
import './academy.css';
import './join.css';
import { icon, wirePreview } from './preview.js';
import { rpc, createBackend } from './backend.js';

const SKEY = 'erda:session';
const ls = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (id) => document.getElementById(id);

const LOGO = '<svg viewBox="0 0 70 41" width="58" height="34" fill="none" stroke="#8b7cf6" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><rect x="2" y="2" width="26" height="16" rx="2"/><rect x="42" y="23" width="26" height="16" rx="2"/><path d="M28 10h7v21h7"/></svg>';

function screen(html) {
  let el = $('gate');
  if (!el) { el = document.createElement('div'); el.id = 'gate'; document.body.appendChild(el); }
  el.classList.remove('welcome');
  el.scrollTop = 0;
  el.innerHTML = `<div class="gate-card">${html}</div>`;
  return el;
}
const closeScreen = () => $('gate')?.remove();

// ---------------------------------------------------------------- join
// Name + 4-digit password + group. The first login with a name makes the account.
const groupName = (n) => `${n}조`;
// the editor's team storage key for a team name (same rule as the editor's team feature)
const teamKey = (name) => 't' + Array.from(new TextEncoder().encode(name.trim().toLowerCase()))
  .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 120);
const personalTeam = (s) => (s.account ? '@' + s.account : '');

// roles: 조장 (leader), 조원 (member), 검토자 (reviewer), 방문자 (visitor), and 게스트 (guest), who has
// no account and entered with the look-around button. The server checks the
// same rules on every write; these only decide what the pages offer.
const ROLE_KO = { leader: '조장', member: '조원', reviewer: '검토자', visitor: '방문자', guest: '게스트' };
const ROLE_HELP = {
  leader: '우리 조 ERD를 만들고 고치고 지우며, 조원의 역할을 정할 수 있어요. 다른 조 ERD는 보고 댓글만 달 수 있어요.',
  member: '우리 조 ERD를 만들고 고치고 지울 수 있어요. 다른 조 ERD는 보고 댓글만 달 수 있어요.',
  reviewer: '모든 조의 ERD를 보고 댓글을 달 수 있어요. ERD를 만들거나 고치지는 못해요.',
  visitor: '모든 조의 ERD를 볼 수만 있어요.',
  guest: '로그인 없이 모든 조의 ERD를 볼 수만 있어요. 만들거나 고치려면 이름과 비밀번호로 들어오세요.',
};
const roleOf = (s) => (s && ROLE_KO[s.role] ? s.role : 'member');
// a new student waits until the group's leader (or the admin) accepts; until then only My ERD can be changed
const joinedIn = (s) => !s.joined || s.joined === 'ok';
const isGuest = (s) => roleOf(s) === 'guest';
const writer = (s) => ['leader', 'member'].includes(roleOf(s));
// everyone sees every group (another student's My ERD stays private)
const seesTeam = (s, team) => !!team && (!team.startsWith('@') || team === personalTeam(s));
// may this student change ERDs of the team (a group name or the personal '@…' space)?
const canEditTeam = (s, team) => !!team && writer(s) && (team === personalTeam(s) || (!!s.group && joinedIn(s) && team === groupName(s.group)));
const WAITING = '조장이 수락하기 전에는 조 ERD를 보기만 할 수 있어요.';
const readOnlyWhy = (s, team) => (canEditTeam(s, team) ? ''
  : !joinedIn(s) ? WAITING
  : roleOf(s) === 'reviewer' ? '검토자는 보기와 댓글만 할 수 있어요.'
    : roleOf(s) === 'visitor' ? '방문자는 보기만 할 수 있어요.'
      : isGuest(s) ? '게스트는 보기만 할 수 있어요.'
      : '다른 조 ERD는 보기와 댓글만 할 수 있어요.');
// who may delete an ERD: whoever may change the team's ERDs (My ERD, or one's own group as leader or member)
const canDeleteErd = (s, team) => canEditTeam(s, team);
// copying (a copy in My ERD or this browser, Ctrl+C, export) only from what one may change
const noCopyWhy = (s, team) => (canEditTeam(s, team) ? '' : isGuest(s) ? '게스트는 보기만 할 수 있어요. 복사하거나 내보낼 수 없어요.' : !joinedIn(s) ? '조장이 수락하기 전에는 조 ERD를 복사하거나 내보낼 수 없어요.' : '다른 조 ERD는 복사하거나 내보낼 수 없어요. 보기와 댓글만 할 수 있어요.');

async function joinScreen(msg) {
  const last = ls.get('erda:last') || {};
  let groups = 6;
  try { groups = (await rpc('class_public', {})).groups || 6; } catch { /* the server says more on login */ }
  const opts = Array.from({ length: groups }, (_, i) => i + 1)
    .map((n) => `<option value="${n}"${+last.group === n ? ' selected' : ''}>${groupName(n)}</option>`).join('');
  const el = screen(`
    <header><div class="wordmark"><img src="./favicon.svg" alt="">ERD 아카데미</div>
      <nav><button id="guide">${icon('book')}이용 가이드</button><a href="#admin">${icon('cap')}관리자 관리</a></nav>
    </header>
    <main>
      <div class="entry">
        <h1>수업에 참여하세요<span>.</span></h1>
        <p>${location.hash.startsWith('#diagram=') ? '로그인하면 공유받은 프로젝트가 열립니다.' : '이름과 비밀번호로 들어오면 어느 컴퓨터에서든 내 ERD를 이어서 할 수 있어요.'}</p>
        ${msg ? `<p class="gate-msg" role="alert">${esc(msg)}</p>` : ''}
        <form id="joinForm" autocomplete="off">
          <label>이름<span>${icon('user')}<input id="jName" required pattern=".*\\S.*" maxlength="24" placeholder="수업에서 사용할 이름" value="${esc(last.name || '')}"></span></label>
          <label>비밀번호 (숫자 4자리)<span>${icon('lock')}<input id="jPin" type="password" required inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="••••" autocomplete="off"></span></label>
          <label>조 <small class="j-hint">조장이 수락하면 정해져요</small><span>${icon('group')}<select id="jGroup" required>${opts}</select></span></label>
          <button class="g-btn primary" type="submit">들어가기 ${icon('arrow')}</button>
        </form>
        <small>${icon('info')}처음이면 입력한 비밀번호로 바로 만들어져요.</small>
        <div class="guest-in"><button class="g-btn" id="guestIn" type="button">게스트로 둘러보기</button><small>이름과 비밀번호 없이 보기만 할 수 있어요.</small></div>
      </div>
    </main>
    <aside aria-label="ERD 예제">
      <div class="stage"></div>
      <div class="carousel">
        <button data-step="-1" aria-label="이전 예제">${icon('left')}</button>
        <b class="lesson" aria-live="polite"></b>
        <button data-step="1" aria-label="다음 예제">${icon('right')}</button>
      </div>
      <p>테이블을 선택해 관계를 살펴보세요</p>
    </aside>
    <dialog aria-labelledby="detailTitle"></dialog>`);
  el.classList.add('welcome');
  wirePreview(el);
  const pin = $('jPin');
  pin.addEventListener('input', () => { pin.value = pin.value.replace(/\D/g, '').slice(0, 4); });
  $('guestIn').addEventListener('click', async () => {
    const btn = $('guestIn');
    btn.disabled = true;
    el.querySelector('.gate-msg')?.remove();
    try {
      const r = await rpc('guest_login', {});
      const s = { token: r.token, room: r.room, cls: r.class, nick: r.nick, locked: r.locked, group: null, groups: r.groups, account: null, role: 'guest' };
      ls.set(SKEY, s);
      if (location.hash.startsWith('#diagram=')) start(s); else homeScreen(s);
    } catch (err) {
      btn.disabled = false;
      el.querySelector('form').insertAdjacentHTML('beforebegin', `<p class="gate-msg" role="alert">${err.code === 'no_class' ? '아직 열린 수업이 없어요. 관리자에게 확인해 주세요.' : '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.'}</p>`);
    }
  });
  el.querySelector('#joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('jName').value.trim(), group = +$('jGroup').value;
    const btn = el.querySelector('button[type=submit]');
    const fail = (m) => {
      btn.disabled = false; btn.innerHTML = `들어가기 ${icon('arrow')}`;
      el.querySelector('.gate-msg')?.remove();
      el.querySelector('form').insertAdjacentHTML('beforebegin', `<p class="gate-msg" role="alert">${esc(m)}</p>`);
      pin.value = ''; pin.focus();
    };
    if (!/^\d{4}$/.test(pin.value)) { fail('비밀번호는 숫자 4자리로 입력하세요.'); return; }
    btn.disabled = true; btn.textContent = '확인하는 중…';
    try {
      const r = await rpc('login', { p_name: name, p_pin: pin.value, p_group: group });
      if (r && r.error === 'bad_pin') { fail('비밀번호가 맞지 않아요. 처음 왔는데 이 메시지가 나오면 같은 이름이 이미 있으니 다른 이름(예: 홍길동2)을 쓰세요. 비밀번호를 잊었다면 관리자에게 초기화를 부탁하세요.'); return; }
      ls.set('erda:last', { name, group });
      const s = { token: r.token, room: r.room, cls: r.class, nick: r.nick, locked: r.locked, group: r.group, groups: r.groups, account: r.account, role: r.role || 'member', joined: r.joined || 'ok' };
      ls.set(SKEY, s);
      ls.set('erda:last', { name, group: r.group });
      const note = r.moved ? `${groupName(r.group)}로 들어왔어요. 조는 처음 고른 조로 정해져 있어서, 바꾸려면 관리자에게 말해 주세요.` : '';
      if (location.hash.startsWith('#diagram=') || new URLSearchParams(location.search).has('id') || !s.account) start(s); else homeScreen(s, note);
    } catch (err) {
      fail(err.code === 'too_many_tries' ? '비밀번호를 5번 틀려서 5분 동안 들어올 수 없어요. 잠시 뒤 다시 하거나 관리자에게 초기화를 부탁하세요.'
        : err.code === 'name_required' ? '이름을 입력하세요.'
          : err.code === 'bad_group' ? '조를 다시 골라 주세요.'
            : err.code === 'no_class' ? '아직 열린 수업이 없어요. 관리자에게 확인해 주세요.'
              : '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.');
    }
  });
}

// ---------------------------------------------------------------- home: my ERDs and my group's ERDs
const when = (t) => {
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? '방금 전' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : new Date(t).toLocaleDateString('ko-KR');
};
// did this student make the ERD? (ERDs from before the server stamped it have only the creator's name)
const madeBy = (s, d) => !!s.account && (d.createdById ? d.createdById === String(s.account) : !!d.createdBy && d.createdBy.toLowerCase() === String(s.nick || '').toLowerCase());
const deleteErd = (s, team, id) => rpc('erd_delete', { p_token: s.token, p_path: `teams/${teamKey(team)}/diagrams/${id}` });
const newId = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function listErds(s, team) {
  const rows = await rpc('doc_list', { p_token: s.token, p_parent: `teams/${teamKey(team)}/diagrams`, p_order: 'updatedAt', p_desc: true, p_limit: 200 });
  return (rows || []).map((r) => ({ id: r.path.slice(r.path.lastIndexOf('/') + 1), ...(r.data || {}) }));
}

function openErd(s, team, id) {
  // replaceState: no hashchange, which would reload the page once the editor has started
  history.replaceState(null, '', `${location.pathname}${location.search}#diagram=${encodeURIComponent(id)}&team=${encodeURIComponent(team)}`);
  start(s, team);
}

let homeTimer = 0;
function homeScreen(s, note) {
  const mine = personalTeam(s), guest = isGuest(s), own = guest ? '' : groupName(s.group), role = roleOf(s);
  const groups = Math.max(Number(s.groups) || 0, Number(s.group) || 0, 1);
  let view = own || groupName(1); // the group whose ERDs are listed
  let armed = null;
  let asking = []; // students who want to join (the leader sees them)
  let crew = null; // my group's students with their roles
  const el = screen(`
    <div class="home">
      <header class="home-top"><div class="wordmark"><img src="./favicon.svg" alt="">ERD 아카데미</div>
        <button class="g-btn" id="hOut">${icon('logout')}${guest ? '나가기' : '로그아웃'}</button></header>
      <section class="home-hero"><h1>${esc(s.nick)}</h1><p>${esc(s.cls || '')} ${own ? `· ${esc(own)} ` : ''}${guest || joinedIn(s) ? `<span class="role-badge r-${role}" title="${esc(ROLE_HELP[role])}">${esc(ROLE_KO[role])}</span>` : `<span class="role-badge r-wait">${s.joined === 'no' ? '거절됨' : '수락 대기'}</span>`}</p><span class="home-avatar">${esc([...s.nick][0] || '?')}</span></section>
      ${note ? `<p class="gate-msg" role="alert">${esc(note)}</p>` : ''}
      ${s.locked && !guest ? '<p class="gate-msg">수업이 잠겨 있어 지금은 보기와 내보내기만 할 수 있어요.</p>' : ''}
      <div id="hJoin"></div>
      <section class="home-sec"><h2>TEAM</h2>
        <div class="home-teams" id="hTeams"></div>
        ${guest || joinedIn(s) ? `<p class="home-role">${esc(ROLE_KO[role])}: ${esc(ROLE_HELP[role])}</p>` : ''}
      </section>
      <section class="home-sec"><h2><span id="hGroupName"></span> ERD <span id="hGroupAdd"></span></h2>
        <div class="home-grid" id="hGroup"><p class="home-empty">불러오는 중…</p></div></section>
      ${guest ? '' : `<section class="home-sec"><h2>MY ERD ${canEditTeam(s, mine) ? `<button class="home-add" data-h="new" data-team="${esc(mine)}" title="새 ERD"${s.locked ? ' disabled' : ''}>${icon('plus')}</button>` : `<small class="home-ro">${esc(ROLE_KO[role])}는 내 ERD를 만들거나 고칠 수 없어요.</small>`}</h2>
        <div class="home-grid" id="hMine"><p class="home-empty">불러오는 중…</p></div></section>
      <section class="home-sec"><h2>${esc(own)} 구성원</h2><div class="home-crew" id="hCrew"><p class="home-empty">불러오는 중…</p></div></section>
      <section class="home-sec"><h2>AI 연결</h2><div class="home-ai" id="hAi"><p class="home-empty">불러오는 중…</p></div></section>`}
    </div>`);
  if (!guest) wireAi(el.querySelector('#hAi'), s);
  el.classList.add('home-screen');
  const card = (d, team, del) => `<div class="home-card" data-h="open" data-team="${esc(team)}" data-id="${esc(d.id)}" tabindex="0" role="button" aria-label="${esc(d.name || '이름 없는 ERD')} 열기">
      <div class="home-thumb">${d.thumb ? `<img src="${esc(d.thumb)}" alt="">` : `${icon('table')}<span>${Number(d.tables) || 0}개 테이블</span>`}</div>
      <div class="home-meta"><b>${esc(d.name || '이름 없는 ERD')}</b><small>${team !== mine && d.createdBy ? `만든 사람 ${esc(d.createdBy)} · ` : ''}${esc(d.updatedBy || d.createdBy || '')} · ${esc(when(d.updatedAt))}</small></div>
      ${del && !s.locked ? `<button class="home-del${armed === d.id ? ' armed' : ''}" data-h="del" data-team="${esc(team)}" data-id="${esc(d.id)}" title="삭제">${armed === d.id ? '정말 삭제' : icon('trash')}</button>` : ''}
    </div>`;
  let lists = { mine: [], grp: [] };
  const fillTeams = () => {
    // every group can be looked at; only one's own group (as leader or member) can be changed
    el.querySelector('#hTeams').innerHTML = Array.from({ length: groups }, (_, i) => groupName(i + 1)).filter((g) => seesTeam(s, g)).map((g) => `<button class="home-team${g === view ? ' on' : ''}${g === own ? ' mine' : ''}" data-h="team" data-team="${esc(g)}" title="${esc(g === own ? '우리 조' : `${g} 보기`)}"><b>${esc([...g][0])}</b><span>${esc(g)}${g === own ? (joinedIn(s) ? ' (우리 조)' : ' (신청한 조)') : ''}</span></button>`).join('');
    el.querySelector('#hGroupName').textContent = view;
    el.querySelector('#hGroupAdd').innerHTML = canEditTeam(s, view)
      ? `<button class="home-add" data-h="new" data-team="${esc(view)}" title="${esc(view)}에 새 ERD"${s.locked ? ' disabled' : ''}>${icon('plus')}</button>`
      : `<small class="home-ro">${esc(readOnlyWhy(s, view))}</small>`;
  };
  const fill = () => {
    fillTeams();
    if (!guest) el.querySelector('#hMine').innerHTML = lists.mine.map((d) => card(d, mine, canDeleteErd(s, mine))).join('') || `<p class="home-empty">${canEditTeam(s, mine) ? '아직 내 ERD가 없어요. + 를 눌러 만들어 보세요.' : '내 ERD가 없어요.'}</p>`;
    el.querySelector('#hGroup').innerHTML = lists.grp.map((d) => card(d, view, canDeleteErd(s, view))).join('') || `<p class="home-empty">${esc(view)}에 공유된 ERD가 없어요.</p>`;
  };
  // the student who waits sees how it stands; the leader sees who asks
  const fillJoin = () => {
    const box = el.querySelector('#hJoin');
    const lead = (crew || []).find((m) => m.role === 'leader');
    if (!guest && !joinedIn(s)) {
      box.innerHTML = s.joined === 'no'
        ? `<p class="join-note" role="status">${esc(own)} 조장이 참여 요청을 거절했어요. 로그아웃한 뒤 다른 조를 골라 다시 들어오거나 관리자에게 말해 주세요.</p>`
        : `<p class="join-note" role="status">${esc(own)} 조장${lead ? `(${esc(lead.name)})` : ''}의 수락을 기다리고 있어요. 수락하기 전에는 조 ERD를 보기만 할 수 있어요. 내 ERD는 지금도 만들 수 있어요.</p>`;
      return;
    }
    const wait = asking.filter((x) => !x.no), no = asking.filter((x) => x.no);
    const row = (x) => `<li><b>${esc(x.name)}</b>${x.no ? '<small>거절함</small>' : ''}
      <button class="g-btn sm yes" data-h="accept" data-name="${esc(x.name)}"${s.locked ? ' disabled' : ''}>수락</button>
      ${x.no ? '' : `<button class="g-btn sm" data-h="refuse" data-name="${esc(x.name)}"${s.locked ? ' disabled' : ''}>거절</button>`}</li>`;
    box.innerHTML = role === 'leader' && asking.length ? `<section class="home-sec join-ask"><h2>참여 요청 ${wait.length ? `<span class="join-n">${wait.length}</span>` : ''}</h2>
      ${wait.length ? `<ul class="crew">${wait.map(row).join('')}</ul><p class="home-note">수락하면 우리 조 ERD를 함께 고칠 수 있어요. 우리 조 학생이 맞는지 확인하고 눌러 주세요.</p>` : ''}
      ${no.length ? `<details class="join-no"><summary>거절한 요청 ${no.length}명</summary><ul class="crew">${no.map(row).join('')}</ul></details>` : ''}</section>` : '';
  };
  const fillCrew = () => {
    if (guest) return;
    fillJoin();
    const box = el.querySelector('#hCrew');
    if (!crew) { box.innerHTML = '<p class="home-empty">구성원을 불러오지 못했어요.</p>'; return; }
    const lead = role === 'leader' && !s.locked;
    box.innerHTML = `<ul class="crew">${crew.map((m) => `<li><b>${esc(m.name)}</b>${m.me ? ' <small>(나)</small>' : ''}
        ${lead && !m.me ? `<select data-crew="${esc(m.name)}" aria-label="${esc(m.name)}의 역할">${['member', 'reviewer', 'visitor'].map((r) => `<option value="${r}"${m.role === r ? ' selected' : ''}>${ROLE_KO[r]}</option>`).join('')}</select>
          <button class="g-btn sm${armed === '@' + m.name ? ' armed' : ''}" data-h="lead" data-name="${esc(m.name)}">${armed === '@' + m.name ? '정말 넘기기' : '조장 넘기기'}</button>`
        : `<span class="role-badge r-${esc(m.role)}">${esc(ROLE_KO[m.role] || m.role)}</span>`}</li>`).join('')}</ul>
      ${lead ? '<p class="home-note">조원의 역할을 바꾸거나 조장을 넘길 수 있어요. 조를 옮기는 건 관리자만 할 수 있어요.</p>' : '<p class="home-note">조장은 조에 가장 먼저 들어온 학생이 맡아요. 역할은 조장이나 관리자가 바꿀 수 있어요.</p>'}`;
  };
  const loadGroup = async () => {
    const at = view;
    try { const g = await listErds(s, at); if (at === view) { lists.grp = g; fill(); } } catch { el.querySelector('#hGroup').innerHTML = '<p class="home-empty">목록을 불러오지 못했어요. 새로고침해 보세요.</p>'; }
  };
  const loadCrew = async () => {
    try {
      const g = await rpc('group_info', { p_token: s.token });
      if (!el.isConnected) return;
      const was = joinedIn(s), roleWas = s.role;
      crew = g.members || []; asking = g.asking || [];
      if (g.role) s.role = g.role;
      if (g.joined) s.joined = g.joined;
      if (g.group) s.group = g.group;
      ls.set(SKEY, s);
      if (was !== joinedIn(s) || roleOf({ role: roleWas }) !== role || roleOf(s) !== role) {
        homeScreen(s, !was && joinedIn(s) ? (roleOf(s) === 'leader' ? `${groupName(s.group)}의 조장이 되었어요.` : `조장이 수락했어요. 이제 ${groupName(s.group)} ERD를 함께 고칠 수 있어요.`) : '');
        return;
      }
    } catch { crew = null; }
    fillCrew();
  };
  const load = async () => {
    try {
      const [m, g] = await Promise.all([guest ? [] : listErds(s, mine), listErds(s, view)]);
      lists = { mine: m, grp: g }; fill();
    } catch (e) {
      if (e.code === 'not_member') { ls.del(SKEY); joinScreen('다시 로그인해 주세요.'); return; }
      el.querySelectorAll('.home-empty').forEach((x) => { x.textContent = '목록을 불러오지 못했어요. 새로고침해 보세요.'; });
    }
  };
  fillTeams();
  load();
  if (!guest) {
    loadCrew();
    // while the page is open: has the leader answered, does anyone ask?
    clearInterval(homeTimer);
    homeTimer = setInterval(() => {
      if (!el.isConnected || !el.querySelector('#hJoin') || started) { clearInterval(homeTimer); return; }
      if (!document.hidden && !armed && !el.querySelector('#hCrew select:focus') && (!joinedIn(s) || roleOf(s) === 'leader')) loadCrew();
    }, 15000);
  }
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.home-card')) e.target.click(); });
  el.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-crew]');
    if (!sel) return;
    try { crew = (await rpc('group_set_role', { p_token: s.token, p_name: sel.dataset.crew, p_role: sel.value })).members || crew; fillCrew(); }
    catch { alertOnce('역할을 바꾸지 못했어요. 새로고침해 보세요.'); }
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-h]');
    if (e.target.closest('#hOut')) { ls.del(SKEY); location.hash = ''; location.reload(); return; }
    if (!b) return;
    const h = b.dataset.h;
    if (h !== 'del' && h !== 'lead' && armed) { armed = null; fill(); fillCrew(); }
    if (h === 'open') openErd(s, b.dataset.team, b.dataset.id);
    else if (h === 'team') {
      if (b.dataset.team === view) return;
      view = b.dataset.team; lists.grp = []; fillTeams();
      el.querySelector('#hGroup').innerHTML = '<p class="home-empty">불러오는 중…</p>';
      loadGroup();
    } else if (h === 'accept' || h === 'refuse') {
      b.disabled = true;
      try {
        const g = await rpc('group_accept', { p_token: s.token, p_name: b.dataset.name, p_ok: h === 'accept' });
        crew = g.members || crew; asking = g.asking || []; fillCrew();
      } catch (err) {
        if (err.message === 'not_asking') loadCrew(); // already answered, or moved to another group
        else { b.disabled = false; toast('처리하지 못했어요. 새로고침해 보세요.'); }
      }
    } else if (h === 'lead') {
      const name = b.dataset.name;
      if (armed !== '@' + name) { armed = '@' + name; fillCrew(); return; }
      armed = null;
      try {
        crew = (await rpc('group_set_role', { p_token: s.token, p_name: name, p_role: 'leader' })).members || crew;
        s.role = 'member'; ls.set(SKEY, s);
        homeScreen(s, `${name}에게 조장을 넘겼어요.`);
      } catch { alertOnce('조장을 넘기지 못했어요. 새로고침해 보세요.'); }
    } else if (h === 'new') {
      const name = await ask('새 ERD 이름');
      if (!name) return;
      const id = newId(), team = b.dataset.team, now = Date.now();
      try {
        await rpc('doc_set', { p_token: s.token, p_path: `teams/${teamKey(team)}/diagrams/${id}`,
          p_data: { createdBy: s.nick, name: name.slice(0, 120), tables: 0, shapes: 0, updatedBy: s.nick, updatedAt: now, client: 'home', v: 2 } });
        openErd(s, team, id);
      } catch (err) { alertOnce(err.message === 'role_denied' ? readOnlyWhy(s, team) || '만들 권한이 없어요.' : '만들지 못했어요. 잠시 뒤 다시 시도하세요.'); }
    } else if (h === 'del') {
      e.stopPropagation();
      if (armed !== b.dataset.id) { armed = b.dataset.id; fill(); return; }
      armed = null;
      const team = b.dataset.team, id = b.dataset.id;
      try {
        await deleteErd(s, team, id);
        lists = { mine: lists.mine.filter((d) => d.id !== id), grp: lists.grp.filter((d) => d.id !== id) };
        fill();
      } catch (err) { alertOnce(err.message === 'role_denied' ? readOnlyWhy(s, team) : '삭제하지 못했어요. 잠시 뒤 다시 시도하세요.'); }
    }
  });
}

// ---------------------------------------------------------------- AI connection (MCP)
const MCP_BASE = 'https://ryopsvadirmbvxclbgve.supabase.co/functions/v1/erd-mcp/';
const AI_GUIDE = (url) => `
  <details class="ai-guide"><summary>Claude에 연결하기</summary><ol>
    <li>claude.ai → <b>설정</b> → <b>커넥터</b> → <b>사용자 지정 커넥터 추가</b> (무료 계정도 1개까지 추가할 수 있어요)</li>
    <li>이름은 <b>ERD 아카데미</b>, URL에는 연결 주소를 붙여 넣고 추가</li>
    <li>대화창의 도구(＋) 메뉴에서 ERD 아카데미를 켜고 "내 ERD 목록 보여 줘"라고 말해 보세요</li></ol></details>
  <details class="ai-guide"><summary>ChatGPT에 연결하기</summary><ol>
    <li>ChatGPT 왼쪽 메뉴의 <b>플러그인</b> → 오른쪽 위 <b>추가</b> → <b>사용자 지정 MCP 서버 추가</b></li>
    <li>이름은 <b>ERD 아카데미</b>, 서버 URL에 연결 주소를 붙여 넣고, 인증을 묻으면 <b>인증 없음</b>을 고르세요</li>
    <li>새 채팅에서 ERD 아카데미를 켜고 "내 ERD 목록 보여 줘"라고 말해 보세요</li>
    <li>메뉴가 다르게 보이면: <b>설정</b> → <b>앱(커넥터)</b> → <b>고급 설정</b>의 <b>개발자 모드</b>를 켠 뒤 <b>앱 만들기</b>로 추가해도 돼요 (유료 플랜이 필요할 수 있어요)</li></ol></details>
  <details class="ai-guide"><summary>Gemini에 연결하기</summary><ol>
    <li>gemini.google.com → <b>설정</b> → <b>앱(연결된 앱)</b> → <b>맞춤 앱 추가</b>에 연결 주소를 MCP 서버 URL로 넣기 (계정·지역에 따라 아직 안 보일 수 있어요)</li>
    <li>무료 구글 계정이나 Google AI Pro·Ultra를 쓴다면 아래 <b>Antigravity</b>로 연결하세요. Gemini CLI의 개인 구글 로그인은 2026년 6월에 끝났어요</li>
    <li>유료 API 키나 회사용 Code Assist로 Gemini CLI를 쓴다면 <code>~/.gemini/settings.json</code>에 아래처럼 넣으세요<pre>{ "mcpServers": { "erd-academy": { "httpUrl": "${esc(url || '연결 주소')}" } } }</pre></li></ol></details>
  <details class="ai-guide"><summary>Antigravity에 연결하기</summary><ol>
    <li>에이전트 패널 위쪽의 <b>…</b> 메뉴 → <b>MCP Servers</b> → <b>Manage MCP Servers</b> → <b>View raw config</b>로 <code>mcp_config.json</code>을 여세요</li>
    <li>아래처럼 넣고 저장하세요. 주소 칸 이름은 <code>httpUrl</code>이 아니라 <code>serverUrl</code>이에요<pre>{ "mcpServers": { "erd-academy": { "serverUrl": "${esc(url || '연결 주소')}" } } }</pre></li>
    <li>이미 다른 서버가 있으면 <code>mcpServers</code> 안에 <code>"erd-academy": {…}</code>만 더하세요</li>
    <li>프로젝트 폴더 안 설정 파일에는 넣지 마세요. 저장소에 올라가면 다른 사람이 내 ERD를 고칠 수 있어요</li>
    <li>에이전트에게 "내 ERD 목록 보여 줘"라고 말해 보세요</li></ol></details>`;

// examples: false in the editor, which shows its own with the open ERD's name
// what the AI did, as the log shows it
const AI_TOOL_KO = { list_erds: 'ERD 목록 보기', get_erd: 'ERD 읽기', export_sql: 'SQL 내보내기', create_erd: 'ERD 만들기', import_sql: 'SQL 가져오기',
  edit_erd: 'ERD 고치기', view_erd: '그림으로 보기', review_erd: '설계 점검', validate_sql: 'SQL 검사', sync_foreign_keys: '참조키 맞추기',
  check_requirements: '요구사항 대조', generate_dummy_data: '테스트 데이터', learn_sql: 'SQL 학습', generate_dictionary: '정의서 만들기',
  export_code: '코드 내보내기', compare_versions: '버전 비교', list_snapshots: '스냅샷 목록', save_snapshot: '스냅샷 저장',
  restore_snapshot: '스냅샷으로 되돌리기', get_history: '변경 이력 보기', list_comments: '댓글 보기', add_comment: '댓글 달기',
  resolve_comment: '댓글 해결', copy_erd: 'ERD 복사', delete_erd: 'ERD 삭제' };
function wireAi(box, s, { examples = true } = {}) {
  let shown = null; // the address is shown once, right after it is made
  let opts = { ro: false };
  const draw = (info) => {
    const when2 = (t) => (t ? new Date(t).toLocaleString('ko-KR') : '아직 없음');
    const day = (t) => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const kind = (ro) => (ro ? '<span class="ai-tag ro">읽기 전용</span>' : '<span class="ai-tag rw">고치기 가능</span>');
    const log = (info.log || []).length ? `<details class="ai-log"><summary>최근 AI 사용 기록 ${info.log.length}건</summary><ul>${info.log.map((x) => `<li><span>${esc(AI_TOOL_KO[x.tool] || x.tool)}</span><time>${esc(day(x.at))}</time></li>`).join('')}</ul></details>` : '';
    box.innerHTML = `
      <p class="ai-lead">Claude · ChatGPT · Gemini에게 "내 쇼핑몰 ERD에 주문 테이블 추가해 줘"처럼 말하면 내 ERD와 우리 조 ERD를 직접 읽고 고치게 할 수 있어요.</p>
      ${examples ? `<details class="ai-examples"><summary>이렇게 말해 보세요</summary>${aiExamples().map(([g, list]) => `<h4>${esc(g)}</h4><ul>${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`).join('')}
        <p class="ai-note">AI가 바꾸기 직전 상태는 스냅샷으로 저장돼서 언제든 되돌릴 수 있어요. 조 ERD는 그 조의 조장·조원이 지울 수 있어요.</p></details>` : ''}
      ${shown ? `<div class="ai-url"><input id="aiUrl" readonly value="${esc(shown.url)}"><button class="g-btn primary" data-ai="copy">복사</button></div>
        <p class="ai-state">${kind(shown.ro)}${shown.expires ? ` · ${esc(day(shown.expires))}까지` : ''}</p>
        <p class="ai-warn">이 주소는 비밀번호와 같아요. 다른 사람에게 보여 주지 마세요. 이 화면을 벗어나면 다시 볼 수 없고, 잊어버리면 새 주소를 만들면 돼요(예전 주소는 끊겨요).</p>`
        : info.exists ? `<p class="ai-state${info.expired ? ' off' : ''}">${info.expired ? '○ 기간이 끝난 연결 주소' : '● 연결 주소 있음'} <code>erd_…${esc(info.hint || '????')}</code> ${kind(info.read_only)}<br>
          <small>${info.expires ? `${info.expired ? '끝난 때' : '쓸 수 있는 기간'} ${esc(day(info.expires))}${info.expired ? '' : '까지'} · ` : ''}만든 때 ${esc(when2(info.created))} · 마지막 사용 ${esc(when2(info.used))}</small></p>`
          : '<p class="ai-state off">아직 연결 주소가 없어요.</p>'}
      <div class="ai-opts" role="group" aria-label="새 연결 주소 설정">
        <label><input type="radio" name="aiMode" value="rw"${opts.ro ? '' : ' checked'}> 고치기 가능</label>
        <label><input type="radio" name="aiMode" value="ro"${opts.ro ? ' checked' : ''}> 읽기 전용 <small>(보기·점검·내보내기만)</small></label>
      </div>
      <div class="ai-btns">
        <button class="g-btn${info.exists && !info.expired ? '' : ' primary'}" data-ai="new">${info.exists ? '새 연결 주소 만들기' : '연결 주소 만들기'}</button>
        ${info.exists ? '<button class="g-btn" data-ai="off">연결 끊기</button>' : ''}
      </div>
      ${log}
      ${AI_GUIDE(shown && shown.url)}`;
  };
  const load = async () => { try { draw(await rpc('ai_key_info', { p_token: s.token })); } catch { box.innerHTML = '<p class="home-empty">AI 연결 정보를 불러오지 못했어요.</p>'; } };
  load();
  box.addEventListener('change', (e) => {
    if (e.target.name === 'aiMode') opts.ro = e.target.value === 'ro';
  });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ai]');
    if (!b) return;
    if (b.dataset.ai === 'copy') {
      const inp = box.querySelector('#aiUrl'); inp.select();
      try { await navigator.clipboard.writeText(inp.value); b.textContent = '복사됨'; } catch { document.execCommand('copy'); b.textContent = '복사됨'; }
      return;
    }
    b.disabled = true;
    try {
      if (b.dataset.ai === 'new') {
        const r = await rpc('ai_key_new', { p_token: s.token, p_read_only: opts.ro });
        shown = { url: MCP_BASE + r.key, ro: !!r.read_only, expires: r.expires };
      } else { await rpc('ai_key_revoke', { p_token: s.token }); shown = null; }
      await load();
    } catch { b.disabled = false; alertOnce('잠시 뒤 다시 시도하세요.'); }
  });
}

// ---------------------------------------------------------------- admin panel
function adminScreen() {
  const saved = ls.get('erda:admin') || {};
  const el = screen(`
    <div class="gate-head">${LOGO}<div><h1>관리자 관리</h1><p>수업 잠금, 학생 조·역할, 접속 현황</p></div></div>
    <form id="admForm" autocomplete="off">
      <label>아이디<input id="aCode" required value="${esc(saved.id || '')}" autocapitalize="none" autocomplete="username" spellcheck="false"></label>
      <label>관리자 비밀번호<input id="aPw" type="password" required autocomplete="current-password"></label>
      <button class="g-btn primary" type="submit">확인</button>
    </form>
    <div id="admOut"></div>
    <a class="gate-link" href="#">← 수업으로 돌아가기</a>`);
  let code = '', pw = '';
  const out = el.querySelector('#admOut');
  let accOpen = false; // keep the account list open after saving a change
  let accounts = [];
  // per-group sections stay open or closed across redraws
  const openGrp = new Set();
  const keepOpen = () => out.querySelectorAll('details[data-grp]').forEach((d) => { if (d.open) openGrp.add(d.dataset.grp); else openGrp.delete(d.dataset.grp); });
  const grpBox = (key, head, body) => `<details class="adm-grp" data-grp="${esc(key)}"${openGrp.has(key) ? ' open' : ''}><summary>${head}</summary>${body}</details>`;
  const shortDate = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const accRows = (st) => {
    const list = (st.accounts || []).map((a, i) => ({ a, i }));
    if (!list.length) return '<p class="gate-foot">아직 없음</p>';
    const order = { leader: 0, member: 1, reviewer: 2, visitor: 3 };
    const byGrp = new Map();
    for (const x of list.sort((p, q) => (p.a.group || 0) - (q.a.group || 0) || (order[p.a.role] ?? 1) - (order[q.a.role] ?? 1) || String(p.a.name).localeCompare(String(q.a.name), 'ko'))) {
      const g = x.a.group || 0;
      if (!byGrp.has(g)) byGrp.set(g, []);
      byGrp.get(g).push(x);
    }
    return [...byGrp].map(([g, rows]) => {
      const lead = rows.find((x) => x.a.role === 'leader');
      const head = `<b>${g ? `${g}조` : '조 없음'}</b> <small>${rows.length}명${lead ? ` · 조장 ${esc(lead.a.name)}` : ''}</small>${rows.some((x) => x.a.joined === 'wait') ? ` <span class="join-n">수락 대기 ${rows.filter((x) => x.a.joined === 'wait').length}</span>` : ''}`;
      return grpBox(`a${g}`, head, `<table><thead><tr><th>조</th><th>이름</th><th>역할</th><th>최근 로그인</th><th></th></tr></thead><tbody>
          ${rows.map(({ a, i }) => `<tr><td><select data-acc-group="${i}" aria-label="${esc(a.name)}의 조">${Array.from({ length: Math.max(st.groups || 1, a.group || 1) }, (_, k) => `<option value="${k + 1}"${a.group === k + 1 ? ' selected' : ''}>${k + 1}조</option>`).join('')}</select></td>
            <td>${esc(a.name)}${a.joined === 'wait' ? ' <small>수락 대기</small>' : a.joined === 'no' ? ' <small>거절됨</small>' : ''}</td>
            <td><select data-acc-role="${i}" aria-label="${esc(a.name)}의 역할">${Object.keys(ROLE_KO).filter((r) => r !== 'guest').map((r) => `<option value="${r}"${(a.role || 'member') === r ? ' selected' : ''}>${ROLE_KO[r]}</option>`).join('')}</select></td>
            <td>${a.last ? esc(shortDate(a.last)) : '-'}</td>
            <td><button class="g-btn" data-a="acc" data-i="${i}" data-name="${esc(a.name)}">${a.joined && a.joined !== 'ok' ? '수락·저장' : '저장'}</button> ${a.reset ? '<small>초기화됨</small>' : `<button class="g-btn" data-a="reset" data-name="${esc(a.name)}" title="비밀번호 초기화">비번 초기화</button>`} <button class="g-btn danger" data-a="accdel" data-i="${i}" aria-label="${esc(a.name)} 계정 삭제">삭제</button></td></tr>`).join('')}
          </tbody></table>`);
    }).join('');
  };
  const show = (st, note) => {
    accOpen = !!out.querySelector('#aAcc')?.open;
    keepOpen();
    accounts = st.accounts || [];
    out.innerHTML = `
      <div class="adm-box">
        <h2>${esc(st.class)}</h2>
        ${st.code ? `<p class="gate-foot">수업 코드 <b>${esc(st.code)}</b></p>` : ''}
        <div class="adm-stats"><span><b>${st.active}</b>지금 접속(10분)</span><span><b>${st.members}</b>참여 기록</span><span><b>${st.docs}</b>저장 항목</span></div>
        <div class="adm-groups"><label>조 개수 <input id="aGroups" type="number" min="1" max="30" value="${st.groups || 6}"></label><button class="g-btn" data-a="groups">저장</button></div>
        <p class="adm-state ${st.locked ? 'on' : ''}">${st.locked ? '🔒 잠김: 모두 읽기 전용입니다. 내보내기만 할 수 있습니다.' : '✏️ 열림: 학생이 이름과 비밀번호로 들어와 함께 편집할 수 있습니다.'}</p>
        ${note ? `<p class="gate-msg ok">${esc(note)}</p>` : ''}
        <div class="adm-btns">
          ${st.locked ? '<button class="g-btn primary" data-a="unlock">잠금 풀기</button>' : ''}
          <button class="g-btn" data-a="kick">모든 참여자 내보내기</button>
          <button class="g-btn" data-a="refresh">새로고침</button>
        </div>
        <details class="adm-acc" id="aAcc"${accOpen ? ' open' : ''}><summary>학생 계정 ${(st.accounts || []).length}명</summary>
          ${accRows(st)}
          <p class="gate-foot">조와 역할을 고르고 "저장"을 누르세요. 조장은 조마다 한 명이라, 다른 학생을 조장으로 정하면 원래 조장은 조원이 됩니다. 조장이 다른 조로 옮기거나 조장이 아니게 되면 그 조에 먼저 들어온 조원이 조장을 이어받습니다. 새 학생은 조장이 수락해야 조 ERD를 고칠 수 있고, 조장이 없을 때는 여기서 "수락·저장"을 눌러 대신 수락할 수 있습니다.</p>
          <p class="gate-foot"><b>조장</b> 우리 조 ERD 작성·수정·삭제, 조원 역할 지정 · <b>조원</b> 우리 조 ERD 작성·수정·삭제 (조장·조원은 내 ERD도 쓰고, 다른 조 ERD는 보기와 댓글만 · 복사·삭제 불가) · <b>검토자</b> 모든 조 보기와 댓글 · <b>방문자</b> 모든 조 보기만.</p>
          <p class="gate-foot">초기화하면 그 학생이 다음에 로그인할 때 입력한 4자리가 새 비밀번호가 됩니다.</p>
          <p class="gate-foot">"삭제"를 누르면 그 학생의 계정, 내 ERD, AI 연결이 지워지고 되돌릴 수 없습니다. 조 ERD와 댓글은 남습니다. 조장을 지우면 먼저 들어온 조원이 조장을 이어받습니다. 지운 학생도 같은 이름으로 다시 로그인하면 새 계정으로 들어옵니다.</p>
        </details>
        <details class="adm-acc adm-erds" id="aErds"><summary>조 ERD 관리</summary><p class="gate-foot">불러오는 중…</p></details>
        <p class="gate-foot">"모든 참여자 내보내기"를 누르면 이미 들어온 사람도 다시 로그인해야 합니다.</p>
      </div>`;
    loadErds();
  };
  // shared ERDs (groups and other teams; never a student's My ERD), for deleting one whose maker
  // is unknown or gone. The team key is 't' + hex of the team's name.
  const teamName = (key) => { try { return new TextDecoder().decode(new Uint8Array((key.slice(1).match(/../g) || []).map((h) => parseInt(h, 16)))); } catch { return key; } };
  let erds = [];
  const drawErds = () => {
    const box = out.querySelector('#aErds');
    if (!box) return;
    const open = box.open;
    keepOpen();
    const byTeam = new Map();
    erds.forEach((d, i) => { const n = teamName(d.team); if (!byTeam.has(n)) byTeam.set(n, []); byTeam.get(n).push({ d, i }); });
    const num = (n) => { const m = /^(\d+)조$/.exec(n); return m ? +m[1] : 1e9; };
    box.innerHTML = `<summary>조 ERD 관리 ${erds.length}개</summary>
      ${[...byTeam].sort((a, b) => num(a[0]) - num(b[0]) || a[0].localeCompare(b[0], 'ko')).map(([n, rows]) => grpBox(`e${n}`, `<b>${esc(n)}</b> <small>ERD ${rows.length}개</small>`,
        `<table><thead><tr><th>ERD</th><th>만든 사람</th><th>마지막 수정</th><th></th></tr></thead><tbody>
      ${rows.map(({ d, i }) => `<tr><td>${esc(d.name || '이름 없는 ERD')}<small> · 표 ${Number(d.tables) || 0}개</small></td>
        <td>${d.known ? esc(d.createdBy || '') : `<small class="adm-unknown">알 수 없음</small>${d.createdBy ? `<br><small>(${esc(d.createdBy)})</small>` : ''}`}</td>
        <td>${esc(d.updatedBy || '')}${d.updatedAt ? `<br><small>${esc(when(+d.updatedAt))}</small>` : ''}</td>
        <td><button class="g-btn danger" data-a="erddel" data-i="${i}">삭제</button></td></tr>`).join('')}
      </tbody></table>`)).join('') || '<p class="gate-foot">조 ERD가 없습니다.</p>'}
      <p class="gate-foot">학생은 조장·조원이면 자기 조의 ERD를 지울 수 있습니다. 만든 사람을 알 수 없거나 수업을 떠난 학생의 ERD는 여기서 지우세요. 지우면 되돌릴 수 없습니다.</p>`;
    box.open = open;
  };
  async function loadErds() {
    try { erds = (await adm('admin_erds')).erds || []; drawErds(); }
    catch { const box = out.querySelector('#aErds'); if (box) box.querySelector('p').textContent = '조 ERD 목록을 불러오지 못했습니다.'; }
  }
  const err = (e) => { out.innerHTML = `<p class="gate-msg">${e.code === 'bad_admin' ? '아이디나 비밀번호가 맞지 않습니다.' : e.code === 'admin_locked' ? '비밀번호를 5번 틀려서 10분 동안 들어올 수 없습니다.' : e.code === 'bad_code_format' ? '코드는 영문 대문자·숫자·하이픈 4~24자로 정하세요.' : e.code === 'bad_group' ? '조 번호를 확인하세요. 조 개수는 1~30, 학생의 조는 조 개수 안에서 고릅니다.' : e.code === 'bad_role' ? '역할을 다시 고르세요.' : e.code === 'no_account' ? '그 학생 계정을 찾지 못했습니다. 새로고침하세요.' : '서버에 연결하지 못했습니다.'}</p>`; };
  // the server answers a refused admin call with { error } (so that wrong passwords are counted)
  const adm = async (fn, args) => {
    const r = await rpc(fn, { p_code: code, p_password: pw, ...args });
    if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error });
    return r;
  };
  el.querySelector('#admForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    code = $('aCode').value.trim(); pw = $('aPw').value;
    try { show(await adm('admin_status')); ls.set('erda:admin', { id: code }); } catch (x) { err(x); }
  });
  out.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    try {
      if (a === 'unlock') show(await adm('admin_set_lock', { p_locked: false }), '잠금을 풀었습니다.');
      else if (a === 'refresh') show(await adm('admin_status'));
      else if (a === 'groups') show(await adm('admin_set_groups', { p_groups: +out.querySelector('#aGroups').value }), '조 개수를 바꿨습니다.');
      else if (a === 'acc') {
        const i = b.dataset.i, who = accounts[+i];
        const grp = +out.querySelector(`[data-acc-group="${i}"]`).value, role = out.querySelector(`[data-acc-role="${i}"]`).value;
        show(await adm('admin_set_account', { p_name: b.dataset.name, p_group: grp, p_role: role }),
          `${b.dataset.name}을(를) ${grp}조 ${ROLE_KO[role]}(으)로 저장했습니다.${who && who.group !== grp ? ' 학생 화면은 새로고침하면 새 조로 바뀝니다.' : ''}`);
      } else if (a === 'reset') show(await adm('admin_reset_pin', { p_name: b.dataset.name }), `${b.dataset.name}의 비밀번호를 초기화했습니다.`);
      else if (a === 'accdel') {
        const who = accounts[+b.dataset.i];
        if (!who) return;
        const mine = Number(who.mine) || 0;
        if ((await ask(`"${who.name}"(${who.group}조) 계정${mine ? `과 내 ERD ${mine}개` : ''}을(를) 지우려면 "삭제"라고 입력하세요. 되돌릴 수 없습니다. 조 ERD는 남습니다.`)) !== '삭제') return;
        show(await adm('admin_account_delete', { p_name: who.name }), `${who.name}의 계정${mine ? `과 내 ERD ${mine}개` : ''}을(를) 지웠습니다.`);
      } else if (a === 'erddel') {
        const d = erds[+b.dataset.i];
        if (!d) return;
        const name = d.name || '이름 없는 ERD';
        if ((await ask(`"${name}"(${teamName(d.team)})을 지우려면 "삭제"라고 입력하세요`)) !== '삭제') return;
        await adm('admin_erd_delete', { p_path: d.path });
        erds = erds.filter((x) => x !== d);
        drawErds();
        out.querySelector('#aErds').insertAdjacentHTML('beforeend', `<p class="gate-msg ok">"${esc(name)}"을(를) 지웠습니다.</p>`);
      } else if (a === 'kick') {
        if ((await ask('모든 참여자를 내보내려면 "내보내기"라고 입력하세요')) !== '내보내기') return;
        show(await adm('admin_kick_all'), '모든 참여자를 내보냈습니다. 학생은 이름과 비밀번호로 다시 로그인해야 합니다.');
      }
    } catch (x) { err(x); }
  });
}
// a small in-page prompt (window.prompt is unreliable inside installed apps)
function ask(label) {
  return new Promise((res) => {
    const d = document.createElement('div');
    d.className = 'ask-back';
    d.innerHTML = `<form class="ask"><label>${esc(label)}<input required></label><div class="adm-btns"><button type="button" class="g-btn" data-x>취소</button><button class="g-btn primary">확인</button></div></form>`;
    document.body.appendChild(d);
    const inp = d.querySelector('input'); inp.focus();
    d.querySelector('[data-x]').onclick = () => { d.remove(); res(null); };
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); const v = inp.value.trim(); d.remove(); res(v); };
  });
}

// ---------------------------------------------------------------- lock state
function setLocked(on, cls) {
  document.body.classList.toggle('class-locked', !!on);
  let el = $('lockScreen');
  if (!on) { el?.remove(); return; }
  if (el) return;
  el = document.createElement('div');
  el.id = 'lockScreen';
  el.innerHTML = `<div class="lock-card"><span class="material-icons">lock</span><h2>수업이 종료되었습니다</h2>
    <p>${esc(cls || '')} 수업은 관리자가 잠가서 더 이상 고칠 수 없습니다. 지금 다이어그램은 이미지·SQL·엑셀로 내보내 보관할 수 있습니다.</p>
    <div class="adm-btns"><button class="g-btn primary" data-l="export">내보내기</button><button class="g-btn" data-l="look">다이어그램 보기</button><button class="g-btn" data-l="out">나가기</button></div></div>`;
  document.body.appendChild(el);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-l]');
    if (!b) return;
    if (b.dataset.l === 'export') document.querySelector('[data-cmd=export]')?.click();
    else if (b.dataset.l === 'look') el.classList.add('peek');
    else { ls.del(SKEY); location.hash = ''; location.reload(); }
  });
}

// ---------------------------------------------------------------- start the editor
let started = false;
async function start(s, team) {
  if (started) { location.reload(); return; }
  started = true;
  closeScreen();
  // the editor's own team feature works inside the class: the login name, and as the team the
  // ERD being opened (my own '@…' space or a group), otherwise the student's group
  try {
    localStorage.setItem('erd:nick', s.nick);
    const fromLink = new URLSearchParams(location.hash.slice(1)).get('team');
    localStorage.setItem('erd:team', team || fromLink || (s.group ? groupName(s.group) : s.cls));
  } catch { /* private mode */ }
  const kicked = () => { ls.del(SKEY); alertOnce('관리자가 참여자를 정리했습니다. 다시 로그인해 주세요.'); setTimeout(() => location.reload(), 2500); };
  const be = createBackend({ token: s.token, roomKey: s.room, onKicked: kicked, onLockedWrite: () => setLocked(true, s.cls) });
  window.claude = { use: async (n) => (n === 'db' ? be.db : n === 'room' ? be.room : n === 'downloads' ? be.downloads : null) };
  const known = !!s.account || isGuest(s);
  window.ACADEMY = { cls: s.cls, nick: s.nick, account: s.account ? String(s.account) : null,
    role: roleOf(s), roleName: ROLE_KO[roleOf(s)],
    // read-only reasons for a team (null: may edit), and who may delete one of its ERDs
    readOnlyWhy: known ? (team) => readOnlyWhy(s, team) || null : null,
    canDelete: known ? (team) => canDeleteErd(s, team) : null,
    seesTeam: known ? (team) => seesTeam(s, team) : null,
    noCopyWhy: known ? (team) => noCopyWhy(s, team) || null : null,
    madeBy: (d) => madeBy(s, d), deleteErd: s.account ? (team, id) => deleteErd(s, team, id) : null, personal: s.account ? personalTeam(s) : null, group: s.account && s.group ? groupName(s.group) : null,
    leave: () => { ls.del(SKEY); location.hash = ''; location.reload(); },
    // drop ?id= and #diagram= so the reload lands on the home page, not back in the editor
    home: known ? () => { history.replaceState(null, '', location.pathname + '#home'); location.reload(); } : null,
    // the editor's AI button shows the same AI connection (MCP) panel as the home page
    aiConnect: s.account ? (box) => wireAi(box, s, { examples: false })
      : isGuest(s) ? (box) => { box.innerHTML = '<p class="home-empty">게스트는 AI를 연결할 수 없어요. 이름과 비밀번호로 들어오면 쓸 수 있어요.</p>'; } : null };
  await import('../editor.js');
  setLocked(s.locked, s.cls);
  setInterval(async () => {
    try { const r = await rpc('class_info', { p_token: s.token }); setLocked(r.locked, r.class); joinNews(s, r); } catch (e) { if (e.code === 'not_member') kicked(); }
  }, 30000);
}
// told in the editor: the leader answered, or (for the leader) someone asks to join
let told = 0;
function joinNews(s, r) {
  if (!joinedIn(s) && r.joined === 'ok') {
    s.joined = 'ok'; s.role = r.role || s.role; ls.set(SKEY, s);
    toast('조장이 수락했어요. 새로고침한 뒤 조 ERD를 다시 열면 고칠 수 있어요.', 12000);
  }
  const n = Number(r.asking) || 0;
  if (n > told) toast(`우리 조에 들어오려는 학생이 ${n}명 있어요. 홈에서 수락해 주세요.`, 8000);
  told = n;
}
function toast(m, ms = 5000) {
  const t = document.createElement('div');
  t.className = 'gate-toast'; t.setAttribute('role', 'status'); t.textContent = m;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
let alerted = false;
function alertOnce(m) { if (alerted) return; alerted = true; const t = document.createElement('div'); t.className = 'gate-toast'; t.textContent = m; document.body.appendChild(t); }

async function boot() {
  if (location.hash === '#admin') { adminScreen(); return; }
  const s = ls.get(SKEY);
  if (!s || !s.token) { joinScreen(); return; }
  try {
    const r = await rpc('class_info', { p_token: s.token });
    // a session from the old class-code entry has no account: log in again
    if (r.account === null && r.role !== 'guest') { ls.del(SKEY); joinScreen('로그인 방식이 바뀌었어요. 이름, 비밀번호 4자리, 조로 들어와 주세요.'); return; }
    const cur = { ...s, locked: r.locked, cls: r.class, nick: r.nick, room: r.room, group: r.group ?? s.group, groups: r.groups ?? s.groups, account: r.account ?? s.account, role: r.role || 'member', joined: r.joined || 'ok' };
    ls.set(SKEY, cur);
    // an ERD link or a diagram in this browser (?id=) opens the editor; otherwise the home page
    if (isGuest(cur) ? location.hash.startsWith('#diagram=') : !cur.account || (location.hash !== '#home' && (location.hash.startsWith('#diagram=') || new URLSearchParams(location.search).has('id')))) start(cur);
    else { if (location.hash === '#home') history.replaceState(null, '', location.pathname + location.search); homeScreen(cur); }
  } catch (e) {
    if (e.code === 'not_member') { ls.del(SKEY); joinScreen('로그인 정보가 만료되었습니다. 다시 로그인해 주세요.'); }
    else joinScreen('서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.');
  }
}
window.addEventListener('hashchange', () => {
  if (!started) { if (location.hash === '#admin' || location.hash === '' || location.hash === '#home') boot(); }
  else if (location.hash === '#admin' || location.hash === '#home' || location.hash.startsWith('#diagram=')) location.reload();
});
boot();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
