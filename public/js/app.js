import { loadAll } from './store.js';
import { initTooltips, hideTooltip } from './ui/tooltip.js';
import * as play from './ui/game.js';
import * as decks from './ui/decks.js';
import * as cards from './ui/editor.js';
import * as sim from './ui/simview.js';
import * as rules from './ui/rulesview.js';
import * as history from './ui/history.js';

const routes = { play, decks, cards, sim, rules, history };
let current = null;
let currentName = null;
let ignoreHash = false;

function routeName() {
  const n = location.hash.replace(/^#\/?/, '').split('?')[0];
  return routes[n] ? n : 'play';
}

function route() {
  if (ignoreHash) {
    ignoreHash = false;
    return;
  }
  const name = routeName();
  if (name === currentName) return;
  if (current && current.isDirty && current.isDirty() && !confirm('You have unsaved changes. Leave this page anyway?')) {
    ignoreHash = true;
    location.hash = '#/' + currentName;
    return;
  }
  hideTooltip();
  if (current && current.unmount) current.unmount();
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === name));
  const old = document.getElementById('view');
  const el = old.cloneNode(false); // fresh element = no leftover event listeners
  old.replaceWith(el);
  el.className = 'view view-' + name;
  current = routes[name];
  currentName = name;
  current.mount(el);
}

async function start() {
  initTooltips();
  try {
    await loadAll();
  } catch (err) {
    document.getElementById('view').innerHTML = `<div class="panel fatal"><h2>Can't reach the Card Lab server</h2>
      <p>Start it from the project folder with <code>npm start</code> (or double-click <code>start.bat</code>), then reload this page.</p>
      <pre>${String(err.message).replace(/</g, '&lt;')}</pre></div>`;
    return;
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', (e) => {
    if (current && current.isDirty && current.isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  route();
}

start();
