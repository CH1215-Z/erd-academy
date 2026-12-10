import './site.css';
import './editor.css';
import './home.css';
import { mountSite, BRAND, LOGO_SVG, BOOKS_SVG, newDiagramUrl } from './site.js';
import { getSample } from './samples.js';
import { renderStatic, cardIcon, CARD_ORDER } from './render.js';
import { sampleCardsHtml, drawCardPreviews } from './cards.js';

const FAQ = [
  ['Is ' + BRAND + ' free?', 'Yes. Every feature is free and there is nothing to sign up for. The editor runs completely in your browser.'],
  ['Can I use ' + BRAND + ' for free at work?', 'Yes. You can use all features for free in your company or team projects. Export the SQL or a backup file to share your model.'],
  ['Which databases are supported for SQL import and export?', 'MySQL/MariaDB, PostgreSQL and Oracle are supported for DDL export, and CREATE TABLE scripts from all three can be imported.'],
  ['Can I use it for NoSQL such as MongoDB?', 'Yes. Column types are free-form, so you can sketch documents and collections as tables too. SQL export is meant for relational databases, but the JSON backup works for any model.'],
  ['Can I create an ERD from existing SQL?', 'Yes. Open Import in the editor, paste your CREATE TABLE statements or open a .sql file, and the tables and foreign keys are drawn for you.'],
  ['Can my team edit together?', 'This version keeps each diagram in your own browser. To share, export a backup file (.json) or the SQL and send it to your team.'],
  ['Who can see my ERDs?', 'Only you. Diagrams are stored in this browser\'s local storage and are never uploaded.'],
  ['Where is my work saved?', 'Every change is saved automatically in this browser. Clearing the browser\'s site data removes it, so export a backup file for anything important.'],
  ['What is the difference between identifying and non-identifying relations?', 'In an identifying relation the parent\'s key becomes part of the child\'s primary key and the line is solid. In a non-identifying relation it is a normal foreign key column and the line is dashed.'],
  ['Which keyboard shortcuts are there?', 'V select, R range select, H move the view, T new table, M new memo, Ctrl+Z undo, Ctrl+Y redo, Delete to remove the selection, + and - to zoom.'],
];

const FEATURES = [
  ['table_chart', 'Tables and columns', 'Logical and physical names, data types, PK, FK, NOT NULL, UNIQUE, auto increment, default values and comments for every column.'],
  ['category', 'Reusable data types', 'Register frequently used data types as domains and reuse them across columns to keep types consistent.'],
  ['import_export', 'SQL import and export', 'Import existing DDL or export it for MySQL/MariaDB, PostgreSQL and Oracle, with comments and foreign keys.'],
  ['account_tree', 'Relations with crow\'s feet', 'Identifying and non-identifying relations in seven cardinalities. Foreign key columns are added for you.'],
  ['history', 'Undo and snapshots', 'Step back through every change, or save snapshots of important milestones and restore them later.'],
  ['save', 'Saved in your browser', 'Every change is stored locally right away. No account, no server, and a backup file whenever you want one.'],
];

const STEPS = [
  ['Create an ERD', 'Start a new diagram and draw tables and relations, or import your existing SQL.'],
  ['Refine the model', 'Switch between logical and physical views, add memos and keep types in domains.'],
  ['Export and use', 'Export DDL for MySQL, PostgreSQL or Oracle, or save a backup file to keep iterating.'],
];

const CARDS = [
  ['Tables', 'Draw tables with a logical and a physical name. Mark keys, required and unique columns, defaults and comments right in the side panel.', ['Logical · physical', 'PK · FK · NN · UQ · AI', 'Defaults · comments'], 'tables'],
  ['Relations', 'Connect a parent to a child with one of seven cardinalities. Identifying relations draw a solid line, non-identifying ones a dashed line.', ['7 cardinalities', 'Crow\'s foot', 'Auto foreign keys'], 'rels'],
  ['Memos', 'Leave notes next to your model: status flows, decisions or questions for the team. Memos can be resized and coloured.', ['Sticky notes', '5 colours', 'Resizable'], 'memo'],
  ['Domains', 'Give common types a name such as MONEY or CREATED_AT. Change the domain once and every column using it follows.', ['Reusable types', 'Defaults', 'One place to change'], 'domain'],
];

function mockHtml() {
  return `<div class="mock" aria-label="Editor preview showing the online shop example">
  <div class="mock-top">
    <span class="mock-logo">${LOGO_SVG}</span><span class="mock-lib">${BOOKS_SVG}</span><b>Online Shop</b>
    <span class="material-icons">edit</span><span class="mock-sep"></span><span class="material-icons">undo</span><span class="material-icons dim">redo</span><span class="mock-sep"></span><span class="material-icons">grid_view</span>
  </div>
  <div class="mock-left">${['near_me', 'highlight_alt', 'pan_tool', 'table_chart', 'description'].map((i, n) => `<span class="material-icons${n === 0 ? ' on' : ''}">${i}</span>`).join('')}${CARD_ORDER.map((c) => `<span class="ci">${cardIcon(c)}</span>`).join('')}<span class="txt on">½</span><span class="txt">L</span><span class="txt">P</span></div>
  <a class="mock-canvas" href="/d/A2soSyPB2aE2CwXWR" aria-label="Open the online shop example"><div class="mock-scale" id="mockScale"></div></a>
</div>`;
}

function section(cls, inner) { return `<section class="${cls}"><div class="container">${inner}</div></section>`; }

const main = document.getElementById('main');
main.innerHTML = `
<section class="hero">
  <div class="container">
    <h1 class="hero-title">${BRAND} — Online ERD tool <span>for you</span></h1>
    <p class="hero-sub">Model any relational database right in your browser. Draw tables and crow's-foot relations, keep types in domains, switch logical and physical names, and import or export SQL for MySQL, PostgreSQL and Oracle. No account needed.</p>
    <div class="cta-row">
      <a class="btn-start" href="${newDiagramUrl()}" data-act="new">Start for free</a>
      <a class="btn-browse" href="/library">Browse sample ERDs</a>
    </div>
    <p class="hero-note">You can open the shop example without signing up.</p>
    ${mockHtml()}
  </div>
</section>
${section('s-cards', `
  <p class="eyebrow"><span class="badge">NEW</span> One canvas, every part of the model</p>
  <h2 class="h2">Not just boxes and lines</h2>
  <p class="lead">Tables, relations, memos and domains live together on one canvas. Edit names and keys in the side panel and watch the diagram update instantly.</p>
  <ul class="card-grid">${CARDS.map(([h, p, chips, kind]) => `<li class="fcard"><div class="fimg" data-preview="${kind}"></div><h3>${h}</h3><p>${p}</p><ul class="chips">${chips.map((c) => `<li>${c}</li>`).join('')}</ul></li>`).join('')}</ul>
  <p class="tip"><span class="material-icons">tips_and_updates</span> Double-click the empty canvas to add a table, then double-click a column to edit it in the side panel.</p>`)}
${section('s-features', `
  <h2 class="h2">Everything you need to design a database</h2>
  <ul class="feat-grid">${FEATURES.map(([i, h, p]) => `<li><span class="ficon material-icons">${i}</span><h3>${h}</h3><p>${p}</p></li>`).join('')}</ul>`)}
${section('s-steps', `
  <h2 class="h2">Get started in three steps</h2>
  <ol class="steps">${STEPS.map(([h, p], i) => `<li><span class="num">${i + 1}</span><h3>${h}</h3><p>${p}</p></li>`).join('')}</ol>`)}
${section('s-video', `
  <h2 class="h2">Usage example</h2>
  <a class="video" href="/d/A2soSyPB2aE2CwXWR"><div class="video-scale" id="videoScale"></div><span class="play material-icons">play_circle_filled</span></a><p class="vcap">Click to open the online shop example in the editor and try it yourself.</p>`)}
<section class="s-news"><div class="wrap">
  <h1 class="h1w">NEWS</h1>
  <ul class="news"><li><span class="badge">NEW</span><div><h2><span class="material-icons">move_to_inbox</span> Import SQL from MySQL, PostgreSQL and Oracle</h2><p>Paste CREATE TABLE scripts and the tables, keys and relations are drawn for you. Open Import at the bottom of the editor.</p></div><a class="try" href="/d/A2soSyPB2aE2CwXWR">Try it</a></li></ul>
</div></section>
<section class="s-popular"><div class="wrap">
  <h1 class="h1w">SAMPLE ERD</h1>
  ${sampleCardsHtml(6)}
  <div class="discover"><span class="dlabel">Discover more</span>${['shop', 'community', 'booking', 'school', 'library', 'delivery'].map((t) => `<a href="/library?q=${t}"><span class="material-icons">article</span>${t}</a>`).join('')}</div>
</div></section>
${section('s-faq', `
  <h2 class="h2">Frequently asked questions</h2>
  <div class="faq">${FAQ.map(([q, a], i) => `<details class="qa" id="faq-${i}"><summary class="q"><span>${q}</span><span class="pm" aria-hidden="true"></span></summary><p class="a">${a}</p></details>`).join('')}</div>`)}
${section('s-cta', `
  <div class="cta-box"><h2>Ready to draw your first ERD?</h2>
  <div class="cta-row"><a class="btn-start" href="${newDiagramUrl()}" data-act="new">Start for free</a><a class="btn-browse" href="/library">Browse sample ERDs</a></div></div>`)}
`;

mountSite();

// FAQ open / close
main.querySelectorAll('details.qa').forEach((d) => d.addEventListener('toggle', () => d.classList.toggle('open', d.open)));

const hashQa = /^#faq-\d+$/.test(location.hash) ? document.querySelector(location.hash) : null;
if (hashQa?.classList.contains('qa')) { hashQa.open = true; hashQa.scrollIntoView({ block: 'center' }); }

// Live previews drawn from the sample data
function previews() {
  const shop = getSample('A2soSyPB2aE2CwXWR');
  const mockShop = { ...shop, view: 'physical', memos: [] };
  renderStatic(document.getElementById('mockScale'), mockShop);
  fitMock();
  renderStatic(document.getElementById('videoScale'), { ...shop, view: 'both' });
  const mini = {
    tables: { ...shop, view: 'both', tables: [{ ...shop.tables[0], x: 20, y: 20 }], relations: [], memos: [] },
    rels: { ...shop, view: 'physical', tables: [{ ...shop.tables[0], x: 20, y: 20 }, { ...shop.tables[1], x: 330, y: 150 }], relations: [shop.relations[0]], memos: [] },
    memo: { ...shop, view: 'physical', tables: [{ ...shop.tables[6], x: 20, y: 40 }], relations: [], memos: [{ ...shop.memos[0], x: 290, y: 30 }] },
    domain: { ...shop, view: 'logical', tables: [{ ...shop.tables[4], x: 20, y: 20, color: 'purple' }, { ...shop.tables[2], x: 280, y: 150, color: 'blue' }], relations: [], memos: [] },
  };
  document.querySelectorAll('[data-preview]').forEach((el) => {
    el.innerHTML = '<div class="fscale"></div>';
    renderStatic(el.firstChild, mini[el.dataset.preview]);
  });
  drawCardPreviews(document);
}
function fitMock() {
  const m = document.querySelector('.mock');
  if (m) m.style.setProperty('--ms', String(0.78 * m.clientWidth / 860));
}
window.addEventListener('resize', fitMock);
previews();
document.fonts?.ready.then(previews);
