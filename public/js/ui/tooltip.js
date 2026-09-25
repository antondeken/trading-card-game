// Hover tooltips. Elements opt in with data-tip="<kind>:<key>". Views register resolvers
// for their own kinds (e.g. "unit:" in the game view); "card:" is built in.

import { store } from '../store.js';
import { cardHtml, glossaryFor, glossaryHtml } from './cardview.js';

const resolvers = {
  card(id) {
    const def = store.db.get(id);
    if (!def) return null;
    return cardHtml(def, { size: 'lg', tip: false }) + glossaryHtml(glossaryFor(def));
  },
};

export function registerTip(kind, fn) {
  resolvers[kind] = fn;
}

let box;
let timer = null;
let currentEl = null;

function place(el) {
  const r = el.getBoundingClientRect();
  const bw = box.offsetWidth;
  const bh = box.offsetHeight;
  let x = r.right + 12;
  if (x + bw > window.innerWidth - 8) x = r.left - bw - 12;
  if (x < 8) x = Math.min(window.innerWidth - bw - 8, Math.max(8, r.left));
  let y = r.top + r.height / 2 - bh / 2;
  y = Math.max(8, Math.min(window.innerHeight - bh - 8, y));
  box.style.left = x + 'px';
  box.style.top = y + 'px';
}

function show(el) {
  const spec = el.dataset.tip || '';
  const i = spec.indexOf(':');
  const fn = resolvers[spec.slice(0, i)];
  const html = fn ? fn(spec.slice(i + 1)) : null;
  if (!html) return hide();
  box.innerHTML = html;
  box.classList.add('on');
  place(el);
}

function hide() {
  clearTimeout(timer);
  currentEl = null;
  if (box) box.classList.remove('on');
}

export function initTooltips() {
  box = document.getElementById('tooltip');
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('[data-tip]');
    if (el === currentEl) return;
    hide();
    if (!el) return;
    currentEl = el;
    timer = setTimeout(() => el.isConnected && show(el), 380);
  });
  document.addEventListener('mousedown', hide);
  window.addEventListener('scroll', hide, true);
}

export { hide as hideTooltip };
