// Sample diagram cards (home page and library) with small live previews.
import { SAMPLE_LIST, getSample } from './samples.js';
import { renderStatic, esc } from './render.js';

// Cover colours behind each preview, in library order.
const COVERS = ['#2b52ac', '#221b16', '#1d1d1d', '#505050', '#3a2546', '#ffffff', '#f9f5ef', '#505050', '#505050', '#ffffff', '#505050', '#ffffff'];

export function cardHtml(s, d, i = 0) {
  const rels = d ? d.relations.length : 0;
  const tables = d ? d.tables.length : s.tables || 0;
  const doms = d ? d.domains.length : 0;
  const memos = d ? d.memos.length : 0;
  const href = s.href || `/d/${s.id}`;
  return `<li class="scard">
  <a class="sc-img" href="${href}" aria-label="${esc(s.title)}"><div class="sc-prev" data-card="${esc(s.id)}" style="background:${s.mine ? '#282828' : COVERS[i % COVERS.length]}"></div>
    <span class="sc-badges"><span class="pub">${s.mine ? 'Mine' : 'Public'}</span><span class="st"><span class="material-icons">remove_red_eye</span>${esc(s.views || '0')}</span><span class="st"><span class="material-icons">assignment</span>${tables}</span><span class="st"><span class="material-icons">domain</span>${doms}</span><span class="st"><span class="material-icons">comment</span>${memos || rels}</span></span></a>
  <div class="sc-info"><a class="sc-title" href="${href}">${esc(s.title)}</a><a class="sc-lock material-icons" href="${href}" aria-label="open">${s.locked ? 'lock' : 'lock_open'}</a></div>
  <div class="sc-tags">${(s.tags || []).map((t) => `<a href="/library?q=${encodeURIComponent(t)}">${esc(t)}</a>`).join('')}</div>
</li>`;
}

export function sampleCardsHtml(n = SAMPLE_LIST.length, list = SAMPLE_LIST) {
  return `<ul class="scards">${list.slice(0, n).map((s, i) => cardHtml(s, s.data || getSample(s.id), i)).join('')}</ul>`;
}

export function drawCardPreviews(root, extra = {}) {
  root.querySelectorAll('[data-card]').forEach((el) => {
    const d = extra[el.dataset.card] || getSample(el.dataset.card);
    if (!d) return;
    el.innerHTML = '<div class="sc-scale"></div>';
    const holder = el.firstChild;
    renderStatic(holder, { ...d, memos: [] });
    // fit the drawing into the card
    let maxX = 0, maxY = 0;
    holder.querySelectorAll('.erd-table').forEach((t) => {
      maxX = Math.max(maxX, t.offsetLeft + t.offsetWidth);
      maxY = Math.max(maxY, t.offsetTop + t.offsetHeight);
    });
    const s = Math.min(el.clientWidth / (maxX + 30), el.clientHeight / (maxY + 30), 0.6);
    holder.style.transform = `scale(${s || 0.3})`;
  });
}
