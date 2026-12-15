// Academy site entry: join a class with its code and a nickname, then open the editor
// on the class's shared storage. Teachers open #admin to lock or unlock the class.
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
function joinScreen(msg) {
  const last = ls.get('erda:last') || {};
  const el = screen(`
    <header><div class="wordmark"><img src="./favicon.svg" alt="">ERD 아카데미</div>
      <nav><button id="guide">${icon('book')}이용 가이드</button><a href="#admin">${icon('cap')}선생님 관리</a></nav>
    </header>
    <main>
      <div class="entry">
        <h1>수업에 참여하세요<span>.</span></h1>
        <p>${location.hash.startsWith('#diagram=') ? '수업에 참여하면 공유받은 프로젝트가 열립니다.' : '친구들과 실시간으로 다이어그램을 그려보세요.'}</p>
        ${msg ? `<p class="gate-msg" role="alert">${esc(msg)}</p>` : ''}
        <form id="joinForm" autocomplete="off">
          <label>수업 코드<span>${icon('hash')}<input id="jCode" required pattern=".*\\S.*" maxlength="24" placeholder="수업 코드를 입력하세요" value="${esc(last.code || '')}" autocapitalize="characters" spellcheck="false"></span></label>
          <label>닉네임<span>${icon('user')}<input id="jNick" required pattern=".*\\S.*" maxlength="24" placeholder="수업에서 사용할 이름" value="${esc(last.nick || '')}"></span></label>
          <button class="g-btn primary" type="submit">수업 들어가기 ${icon('arrow')}</button>
        </form>
        <small>${icon('info')}회원가입 없이 참여할 수 있어요.</small>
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
  el.querySelector('#joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('jCode').value.trim(), nick = $('jNick').value.trim();
    const btn = el.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = '확인하는 중…';
    try {
      const r = await rpc('join_class', { p_code: code, p_nick: nick });
      ls.set('erda:last', { code: code.toUpperCase(), nick });
      const s = { token: r.token, room: r.room, cls: r.class, nick: r.nick, locked: r.locked };
      ls.set(SKEY, s);
      start(s);
    } catch (err) {
      btn.disabled = false; btn.innerHTML = `수업 들어가기 ${icon('arrow')}`;
      const m = err.code === 'bad_code' ? '수업 코드가 맞지 않습니다. 선생님께 다시 확인해 주세요.' : err.code === 'nick_required' ? '닉네임을 입력하세요.' : '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.';
      el.querySelector('.gate-msg')?.remove();
      el.querySelector('form').insertAdjacentHTML('beforebegin', `<p class="gate-msg" role="alert">${esc(m)}</p>`);
    }
  });
}

// ---------------------------------------------------------------- teacher panel
function adminScreen() {
  const saved = ls.get('erda:admin') || {};
  const el = screen(`
    <div class="gate-head">${LOGO}<div><h1>선생님 관리</h1><p>수업 잠금, 코드 변경, 접속 현황</p></div></div>
    <form id="admForm" autocomplete="off">
      <label>수업 코드<input id="aCode" required value="${esc(saved.code || '')}" autocapitalize="characters" spellcheck="false"></label>
      <label>관리자 비밀번호<input id="aPw" type="password" required autocomplete="current-password"></label>
      <button class="g-btn primary" type="submit">확인</button>
    </form>
    <div id="admOut"></div>
    <a class="gate-link" href="#">← 수업으로 돌아가기</a>`);
  let code = '', pw = '';
  const out = el.querySelector('#admOut');
  const show = (st, note) => {
    out.innerHTML = `
      <div class="adm-box">
        <h2>${esc(st.class)}</h2>
        <div class="adm-stats"><span><b>${st.active}</b>지금 접속(10분)</span><span><b>${st.members}</b>참여 기록</span><span><b>${st.docs}</b>저장 항목</span></div>
        <p class="adm-state ${st.locked ? 'on' : ''}">${st.locked ? '🔒 잠김: 모두 읽기 전용입니다. 내보내기만 할 수 있습니다.' : '✏️ 열림: 수업 코드로 들어와 함께 편집할 수 있습니다.'}</p>
        ${note ? `<p class="gate-msg ok">${esc(note)}</p>` : ''}
        <div class="adm-btns">
          ${st.locked ? '<button class="g-btn primary" data-a="unlock">잠금 풀기</button>' : '<button class="g-btn danger" data-a="lock">수업 종료 (지금 잠그기)</button>'}
          <button class="g-btn" data-a="code">수업 코드 바꾸기</button>
          <button class="g-btn" data-a="kick">모든 참여자 내보내기</button>
          <button class="g-btn" data-a="refresh">새로고침</button>
        </div>
        <p class="gate-foot">잠그면 서버가 모든 저장을 거부하므로 화면을 우회해도 고칠 수 없습니다. 코드를 바꾸면 새로 들어오는 사람만 막고, "모든 참여자 내보내기"는 이미 들어온 사람도 다시 코드를 입력하게 합니다.</p>
      </div>`;
  };
  const err = (e) => { out.innerHTML = `<p class="gate-msg">${e.code === 'bad_admin' ? '수업 코드나 비밀번호가 맞지 않습니다.' : e.code === 'bad_code_format' ? '코드는 영문 대문자·숫자·하이픈 4~24자로 정하세요.' : '서버에 연결하지 못했습니다.'}</p>`; };
  el.querySelector('#admForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    code = $('aCode').value.trim(); pw = $('aPw').value;
    try { show(await rpc('admin_status', { p_code: code, p_password: pw })); ls.set('erda:admin', { code: code.toUpperCase() }); } catch (x) { err(x); }
  });
  out.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    try {
      if (a === 'lock') show(await rpc('admin_set_lock', { p_code: code, p_password: pw, p_locked: true }), '수업을 잠갔습니다. 열려 있는 화면도 30초 안에 읽기 전용으로 바뀝니다.');
      else if (a === 'unlock') show(await rpc('admin_set_lock', { p_code: code, p_password: pw, p_locked: false }), '잠금을 풀었습니다.');
      else if (a === 'refresh') show(await rpc('admin_status', { p_code: code, p_password: pw }));
      else if (a === 'code') {
        const nc = await ask('새 수업 코드 (영문 대문자·숫자 4~24자)');
        if (!nc) return;
        const r = await rpc('admin_set_code', { p_code: code, p_password: pw, p_new_code: nc });
        code = r.code; ls.set('erda:admin', { code });
        $('aCode').value = code;
        show(await rpc('admin_status', { p_code: code, p_password: pw }), `수업 코드를 ${code}(으)로 바꿨습니다.`);
      } else if (a === 'kick') {
        if ((await ask('모든 참여자를 내보내려면 "내보내기"라고 입력하세요')) !== '내보내기') return;
        show(await rpc('admin_kick_all', { p_code: code, p_password: pw }), '모든 참여자를 내보냈습니다. 다시 들어오려면 수업 코드가 필요합니다.');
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
    <p>${esc(cls || '')} 수업은 선생님이 잠가서 더 이상 고칠 수 없습니다. 지금 다이어그램은 이미지·SQL·엑셀로 내보내 보관할 수 있습니다.</p>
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
async function start(s) {
  if (started) { location.reload(); return; }
  started = true;
  closeScreen();
  // the editor's own team feature works inside the class: nickname from joining, the class as the default team
  try {
    localStorage.setItem('erd:nick', s.nick);
    if (!localStorage.getItem('erd:team')) localStorage.setItem('erd:team', s.cls);
  } catch { /* private mode */ }
  const kicked = () => { ls.del(SKEY); alertOnce('선생님이 참여자를 정리했습니다. 수업 코드로 다시 들어오세요.'); setTimeout(() => location.reload(), 2500); };
  const be = createBackend({ token: s.token, roomKey: s.room, onKicked: kicked, onLockedWrite: () => setLocked(true, s.cls) });
  window.claude = { use: async (n) => (n === 'db' ? be.db : n === 'room' ? be.room : n === 'downloads' ? be.downloads : null) };
  window.ACADEMY = { cls: s.cls, nick: s.nick, leave: () => { ls.del(SKEY); location.reload(); } };
  await import('../editor.js');
  setLocked(s.locked, s.cls);
  setInterval(async () => {
    try { const r = await rpc('class_info', { p_token: s.token }); setLocked(r.locked, r.class); } catch (e) { if (e.code === 'not_member') kicked(); }
  }, 30000);
}
let alerted = false;
function alertOnce(m) { if (alerted) return; alerted = true; const t = document.createElement('div'); t.className = 'gate-toast'; t.textContent = m; document.body.appendChild(t); }

async function boot() {
  if (location.hash === '#admin') { adminScreen(); return; }
  const s = ls.get(SKEY);
  if (!s || !s.token) { joinScreen(); return; }
  try {
    const r = await rpc('class_info', { p_token: s.token });
    start({ ...s, locked: r.locked, cls: r.class, nick: r.nick, room: r.room });
  } catch (e) {
    if (e.code === 'not_member') { ls.del(SKEY); joinScreen('수업 참여 정보가 만료되었습니다. 수업 코드로 다시 들어오세요.'); }
    else joinScreen('서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.');
  }
}
window.addEventListener('hashchange', () => { if (!started) boot(); else if (location.hash === '#admin' || location.hash.startsWith('#diagram=')) { location.reload(); } });
boot();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
