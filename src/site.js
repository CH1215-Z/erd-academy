// Shared header, footer, storage notice and small helpers for every page.
export const BRAND = 'ERD 스튜디오';

export const LOGO_SVG = `<svg class="brand-logo" viewBox="0 0 70 41" role="img" aria-label="${BRAND} home" fill="none" stroke="#8b7cf6" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">
  <rect x="3" y="4" width="22" height="15" rx="3"/>
  <line x1="3" y1="10" x2="25" y2="10"/>
  <rect x="45" y="4" width="22" height="15" rx="3"/>
  <line x1="45" y1="10" x2="67" y2="10"/>
  <rect x="24" y="24" width="22" height="14" rx="3"/>
  <line x1="24" y1="30" x2="46" y2="30"/>
  <path d="M14 19 v12 h10"/>
  <path d="M56 19 v12 h-10"/>
  <circle cx="35" cy="12" r="2.2" fill="#8b7cf6" stroke="none"/>
</svg>`;

export const BOOKS_SVG = `<svg viewBox="0 0 30 26" aria-hidden="true">
  <path d="M3 17 l12 5 12-5 v3 l-12 5 -12-5z" fill="#cfcfcf"/>
  <path d="M3 12 l12 5 12-5 v3 l-12 5 -12-5z" fill="#e6e6e6"/>
  <path d="M3 7 l12 5 12-5 v3 l-12 5 -12-5z" fill="#fff"/>
  <path d="M3 7 l12-5 12 5 -12 5z" fill="#bdbdbd"/>
</svg>`;

export function newDiagramId() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 17; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

export function newDiagramUrl() {
  return `/d/?id=${newDiagramId()}&new=1`;
}

export function headerHtml({ showNew = true } = {}) {
  return `<header class="site-header">
  <div class="wrap">
    <h1><a href="/" title="${BRAND}">${LOGO_SVG}</a></h1>
    <a class="lib-link" href="/library" title="Library" aria-label="Library">${BOOKS_SVG}</a>
    <nav aria-label="Main">
      ${showNew ? `<button class="icon-btn" data-act="new" title="New diagram"><span class="material-icons">note_add</span></button>` : ''}
      <a class="icon-btn" href="/login" title="Log in"><span class="material-icons">login</span></a>
      <a class="icon-btn" href="/signUp/free" title="Sign up"><span class="material-icons">assignment_ind</span></a>
      <button class="icon-btn" data-act="search" title="Search"><span class="material-icons">search</span></button>
    </nav>
    <button class="icon-btn menu-btn" data-act="menu" aria-label="Menu"><span class="material-icons">menu</span></button>
    <div class="mobile-menu" id="mobileMenu">
      <button data-act="new"><span class="material-icons">note_add</span>New diagram</button>
      <a href="/library"><span class="material-icons">collections_bookmark</span>Library</a>
      <a href="/login"><span class="material-icons">login</span>Log in</a>
      <a href="/signUp/free"><span class="material-icons">assignment_ind</span>Sign up</a>
      <button data-act="search"><span class="material-icons">search</span>Search</button>
    </div>
    <form class="search-pop" id="searchPop" action="/library">
      <input name="q" type="search" placeholder="Search sample diagrams" aria-label="Search sample diagrams">
    </form>
  </div>
</header>`;
}

export function footerHtml() {
  return `<footer class="site-footer">
    <section class="cols wrap">
      <h1 class="logo-col" style="margin:0"><a href="/" aria-label="${BRAND} home">${LOGO_SVG}</a></h1>
      <div>
        <h2>${BRAND}</h2>
        <ul>
          <li><a href="/library">Library</a></li>
          <li><a href="/d/A2soSyPB2aE2CwXWR">Shop example</a></li>
          <li><a href="#" data-act="new">New diagram</a></li>
        </ul>
      </div>
      <div class="follow">
        <h2>About this editor</h2>
        <ul><li><a href="#" data-act="storage">Where is my work saved?</a></li></ul>
        <h2 style="padding-top:14px">CONTACT</h2>
        <button class="lang-btn" type="button"><span class="material-icons">public</span>Language : English<span class="material-icons">arrow_drop_down</span></button>
      </div>
    </section>
  <div class="copyright">copyright (c) ${BRAND}. Made for learning, no account needed.</div>
</footer>`;
}

export function noticeHtml() {
  return `<div class="notice" id="notice" role="dialog" aria-label="Browser storage">
  <h4><span class="material-icons">info</span>Browser storage</h4>
  <p>Your diagrams are saved only in this browser's local storage. Nothing is sent to a server and no account is needed. Use Export to keep a backup. <a href="#" data-act="storage">Learn more.</a></p>
  <div class="row"><button type="button" data-act="agree">Agree <span class="material-icons">check</span></button></div>
</div>`;
}

let toastTimer;
export function toast(msg, ms = 2600) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function mountNotice() {
  try { if (localStorage.getItem('notice-ok') === '1') return; } catch {}
  document.body.insertAdjacentHTML('beforeend', noticeHtml());
}

export function wireCommon() {
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    if (act === 'new') { e.preventDefault(); location.href = newDiagramUrl(); }
    else if (act === 'menu') { document.getElementById('mobileMenu')?.classList.toggle('open'); }
    else if (act === 'search') {
      const p = document.getElementById('searchPop');
      if (p) { p.classList.toggle('open'); document.getElementById('mobileMenu')?.classList.remove('open'); p.querySelector('input').focus(); }
    } else if (act === 'agree') {
      try { localStorage.setItem('notice-ok', '1'); } catch {}
      document.getElementById('notice')?.classList.add('hidden');
    } else if (act === 'storage') {
      e.preventDefault();
      toast('Diagrams are kept in this browser (local storage). Use Export → JSON to keep a backup file.', 4200);
    }
  });
}

export function mountSite({ header = true, footer = true, showNew = true } = {}) {
  if (header) document.body.insertAdjacentHTML('afterbegin', headerHtml({ showNew }));
  if (footer) document.body.insertAdjacentHTML('beforeend', footerHtml());
  // Like the original: the top bar stays put and the page scrolls inside a panel below it.
  const scroller = document.createElement('div');
  scroller.id = 'scroller';
  scroller.className = 'scroller';
  [...document.body.children].filter((el) => !el.matches('.site-header, script, .notice, .toast')).forEach((el) => scroller.appendChild(el));
  document.body.appendChild(scroller);
  document.body.classList.add('scroll-page');
  mountNotice();
  wireCommon();
}
