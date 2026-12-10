import './site.css';
import './editor.css';
import './home.css';
import './pages.css';
import { mountSite, BRAND, toast } from './site.js';
import { SAMPLE_LIST, getSample } from './samples.js';
import { cardHtml, drawCardPreviews } from './cards.js';
import { esc } from './render.js';

const LEFT_LINKS = [
  ['Online shop example', '/d/A2soSyPB2aE2CwXWR'],
  ['Community example', '/d/PK2Ae7d4asTRqHpHx'],
  ['Blog example', '/d/blogSample0000001'],
  ['Hotel booking example', '/d/hotelSample000001'],
  ['School example', '/d/schoolSample00001'],
  ['Book library example', '/d/librarySample0001'],
  ['Food delivery example', '/d/deliverySample001'],
  ['Start a new diagram', '#new'],
];
const RIGHT_LINKS = [
  ['Database design basics', '/#faq-8'],
  ['Import SQL', '/d/A2soSyPB2aE2CwXWR?panel=import'],
  ['Export SQL', '/d/A2soSyPB2aE2CwXWR?panel=export'],
  ['Logical vs physical', '/#faq-8'],
  ['Keyboard shortcuts', '/#faq-9'],
  ['Where is my work saved?', '/#faq-7'],
  ['Frequently asked questions', '/#faq-0'],
  ['Home', '/'],
];

function sideLinks(side, links) {
  return `<nav class="side-links ${side}" aria-label="Discover more"><h2>Discover more</h2>${links.map(([t, h]) => `<a href="${h}"${h === '#new' ? ' data-act="new"' : ''}><span>${t}</span><span class="material-icons">chevron_right</span></a>`).join('')}</nav>`;
}

const page = document.body.dataset.page;
const main = document.getElementById('main');

if (page === 'library') {
  const q = (new URLSearchParams(location.search).get('q') || '').trim();
  const mine = JSON.parse(localStorage.getItem('erd:list') || '[]').filter((x) => !SAMPLE_LIST.some((s) => s.id === x.id));
  const mineData = {};
  const mineCards = mine.map((m) => {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(`erd:d:${m.id}`) || 'null'); } catch { d = null; }
    if (d) mineData[m.id] = d;
    return { id: m.id, title: m.name || 'Untitled', tags: ['in this browser'], views: '1', mine: true, href: `/d/?id=${m.id}`, data: d };
  }).filter((x) => x.data);
  const match = (s) => !q || [s.title, ...(s.tags || [])].some((t) => String(t).toLowerCase().includes(q.toLowerCase()));
  const samples = SAMPLE_LIST.filter(match);
  const minesF = mineCards.filter(match);
  main.innerHTML = `
  <div class="lib-search"><div class="wrap"><form action="/library" role="search"><input name="q" type="search" placeholder="search" value="${esc(q)}" aria-label="Search diagrams"><button aria-label="Search"><span class="material-icons">search</span></button></form></div></div>
  <h1 class="sr-only">LIBRARY</h1>
  ${sideLinks('left', LEFT_LINKS)}
  <div class="lib-main">
    ${minesF.length ? `<p class="lib-sub">Diagrams in this browser</p><ul class="scards">${minesF.map((s) => cardHtml(s, s.data)).join('')}</ul><p class="lib-sub">Examples</p>` : ''}
    ${samples.length ? `<ul class="scards">${samples.map((s) => cardHtml(s, getSample(s.id), SAMPLE_LIST.indexOf(s))).join('')}</ul>` : `<p class="lib-empty">No diagrams match “${esc(q)}”.</p>`}
  </div>
  ${sideLinks('right', RIGHT_LINKS)}`;
  mountSite();
  const draw = () => drawCardPreviews(main, mineData);
  draw();
  document.fonts?.ready.then(draw);
} else if (page === 'login') {
  const icon = {
    g: '<svg viewBox="0 0 24 24"><rect width="24" height="24" rx="4" fill="#fff"/><text x="4" y="17" font-size="12" font-weight="700" fill="#f44336" font-family="Arial">G+</text></svg>',
    f: '<svg viewBox="0 0 24 24"><rect width="24" height="24" rx="4" fill="#fff"/><path d="M13.5 20v-6.5h2.2l.3-2.6h-2.5V9.3c0-.7.2-1.3 1.3-1.3H16V5.7c-.3 0-1.1-.1-2-.1-2 0-3.3 1.2-3.3 3.4v1.9H8.5v2.6h2.2V20z" fill="#4464a2"/></svg>',
    gh: '<svg viewBox="0 0 24 24"><rect width="24" height="24" rx="4" fill="#fff"/><circle cx="12" cy="11" r="6" fill="#666"/><path d="M9 17v3h6v-3z" fill="#666"/></svg>',
  };
  main.innerHTML = `
  ${sideLinks('left', LEFT_LINKS)}
  <section class="login-main" aria-labelledby="loginTitle">
    <h1 id="loginTitle">Log In</h1>
    <div class="login-box">
      <div class="login-cols">
        <form class="login-form" id="loginForm">
          <label for="lgEmail">Email</label><input id="lgEmail" type="email" autocomplete="email">
          <label for="lgPw">Password</label><input id="lgPw" type="password" autocomplete="current-password">
          <div class="login-actions"><button class="btn-green" type="submit">Log In</button><a class="forgot" href="#" data-noacc>Forgot Password?</a></div>
          <h2 class="sr-only">Reset Your Password</h2>
        </form>
        <div class="login-or" aria-hidden="true"><span class="line"></span><b>OR</b><span class="line"></span></div>
        <div class="social">
          <button class="g" type="button" data-noacc>${icon.g}Log in with Google</button>
          <button class="f" type="button" data-noacc>${icon.f}Log in with Facebook</button>
          <button class="gh" type="button" data-noacc>${icon.gh}Log in with GitHub</button>
        </div>
      </div>
      <div class="signup-bar">Need an account?<a href="/signUp/free">Sign up now!</a></div>
      <p class="no-account" id="noAcc">${BRAND} doesn't need an account: every diagram is saved in this browser automatically. <a href="/d/A2soSyPB2aE2CwXWR">Open the shop example</a> or <a href="#" data-act="new">start a new diagram</a>.</p>
    </div>
  </section>
  ${sideLinks('right', RIGHT_LINKS)}`;
  mountSite({ showNew: false });
  const noAcc = (e) => { e?.preventDefault(); document.getElementById('noAcc').classList.add('show'); toast('No account needed: your work is saved in this browser.'); };
  document.getElementById('loginForm').addEventListener('submit', noAcc);
  main.querySelectorAll('[data-noacc]').forEach((b) => b.addEventListener('click', noAcc));
} else if (page === 'signup') {
  main.innerHTML = `
  <div class="signup">
    <div class="topbar"></div>
    <header><h1>${BRAND}</h1><h2>Sign Up</h2></header>
    <form id="signupForm">
      <label for="suName">Name</label><input id="suName" autocomplete="name">
      <label for="suId">ID</label><input id="suId" autocomplete="username">
      <div class="su-help">Not needed here: diagrams are kept in this browser.</div>
      <label for="suEmail">Email</label><input id="suEmail" type="email" autocomplete="email">
      <label for="suPw">Password</label><input id="suPw" type="password" autocomplete="new-password">
      <button class="btn-green" type="submit">sign up</button>
    </form>
    <p class="no-account" id="noAcc">No account is needed. Every diagram is saved in this browser automatically. <a href="/d/A2soSyPB2aE2CwXWR">Open the shop example</a> or <a href="#" data-act="new">start a new diagram</a>.</p>
  </div>`;
  mountSite({ showNew: false });
  document.getElementById('signupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    document.getElementById('noAcc').classList.add('show');
    toast('No account needed: your work is saved in this browser.');
  });
}
