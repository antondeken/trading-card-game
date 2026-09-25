// Deck builder: pick cards from the pool, see the curve and legality, save to data/decks.json.

import { store, saveDecks, collectible, sortCards } from '../store.js';
import { validateDeck, deckFactions, deckSize, randomDeck } from '../engine/decks.js';
import { randomSeed } from '../engine/rng.js';
import { cardHtml } from './cardview.js';
import { esc, toast, factionOf, factionKeys, slugify } from './common.js';

let root = null;
let draft = null; // deck being edited (a copy)
let dirty = false;
const filters = { faction: 'all', type: 'all', cost: 'all', q: '' };

export function mount(el) {
  root = el;
  if (!draft) selectDeck(store.decks[0]?.id);
  root.addEventListener('click', onClick);
  root.addEventListener('contextmenu', onContext);
  root.addEventListener('input', onInput);
  render();
}

export function unmount() {
  root = null;
}

export function isDirty() {
  return dirty;
}

function selectDeck(id) {
  const d = store.decks.find((x) => x.id === id);
  draft = d ? JSON.parse(JSON.stringify(d)) : { id: '', name: 'New deck', cards: {} };
  dirty = false;
}

function render() {
  if (!root) return;
  root.innerHTML = `
  <div class="deckbuilder">
    <aside class="panel deck-list">
      <div class="panel-head"><h2>Decks</h2><button class="btn small primary" data-act="new">+ New</button></div>
      <ul>${store.decks
        .map((d) => {
          const bad = validateDeck(d, store.db, store.rules).length;
          return `<li class="${d.id === draft.id ? 'on' : ''}" data-deck="${esc(d.id)}">
            <span class="dl-name">${esc(d.name)}</span>
            <span class="dl-meta">${deckFactions(d, store.db).map((f) => `<i class="dot" style="--fc:${factionOf(f).color}"></i>`).join('')}${bad ? '<span class="warn-mark" title="Not legal">!</span>' : ''}</span>
          </li>`;
        })
        .join('')}</ul>
    </aside>
    <section class="panel pool">${poolHtml()}</section>
    <aside class="panel deck-detail">${detailHtml()}</aside>
  </div>`;
}

function poolHtml() {
  const rules = store.rules;
  const chips = (name, opts) =>
    `<div class="chips">${opts.map(([v, label, color]) => `<button class="chip ${filters[name] === v ? 'on' : ''}" data-filter="${name}" data-val="${v}" ${color ? `style="--fc:${color}"` : ''}>${esc(label)}</button>`).join('')}</div>`;
  let cards = sortCards(collectible());
  if (filters.faction !== 'all') cards = cards.filter((c) => c.faction === filters.faction);
  if (filters.type !== 'all') cards = cards.filter((c) => c.type === filters.type);
  if (filters.cost !== 'all') cards = cards.filter((c) => (filters.cost === '7' ? c.cost >= 7 : c.cost === +filters.cost));
  if (filters.q) {
    const q = filters.q.toLowerCase();
    cards = cards.filter((c) => c.name.toLowerCase().includes(q) || JSON.stringify(c.abilities || []).toLowerCase().includes(q) || JSON.stringify(c.keywords || {}).includes(q));
  }
  const inDeck = draft.cards;
  const factionsNow = deckFactions(draft, store.db);
  return `
    <div class="pool-filters">
      ${chips('faction', [['all', 'All'], ...factionKeys().map((k) => [k, factionOf(k).name, factionOf(k).color])])}
      ${chips('type', [['all', 'Any type'], ['unit', 'Units'], ['spell', 'Spells']])}
      ${chips('cost', [['all', 'Any cost'], ...[0, 1, 2, 3, 4, 5, 6].map((n) => [String(n), String(n)]), ['7', '7+']])}
      <input type="search" id="pool-q" placeholder="Search name or ability…" value="${esc(filters.q)}">
    </div>
    <p class="muted small">Click a card to add it, right-click to remove it. Max ${rules.maxCopies} copies, ${rules.maxFactionsPerDeck} factions + Neutral.</p>
    <div class="pool-grid">${cards
      .map((c) => {
        const n = inDeck[c.id] || 0;
        const blocked = c.faction !== 'N' && !factionsNow.includes(c.faction) && factionsNow.length >= rules.maxFactionsPerDeck;
        return cardHtml(c, { size: 'md', cls: `pool-card ${n ? 'in-deck' : ''} ${blocked ? 'blocked' : ''}`, attrs: `data-add="${esc(c.id)}"`, badge: n ? `${n}/${rules.maxCopies}` : null });
      })
      .join('') || '<p class="muted">No cards match.</p>'}</div>`;
}

function curveHtml() {
  const buckets = [0, 0, 0, 0, 0, 0, 0, 0];
  let units = 0;
  let spells = 0;
  for (const [id, n] of Object.entries(draft.cards)) {
    const c = store.db.get(id);
    if (!c) continue;
    buckets[Math.min(7, c.cost)] += n;
    if (c.type === 'unit') units += n;
    else spells += n;
  }
  const max = Math.max(4, ...buckets);
  return `<div class="curve">${buckets
    .map((n, i) => `<div class="bar" title="${n} card${n === 1 ? '' : 's'} costing ${i}${i === 7 ? '+' : ''}"><span class="bar-n">${n || ''}</span><i style="height:${(n / max) * 100}%"></i><span class="bar-c">${i === 7 ? '7+' : i}</span></div>`)
    .join('')}</div>
    <div class="muted small">${units} units · ${spells} spells</div>`;
}

function detailHtml() {
  const rules = store.rules;
  const size = deckSize(draft);
  const problems = validateDeck(draft, store.db, rules);
  const rows = sortCards(Object.keys(draft.cards).map((id) => store.db.get(id) || { id, name: id + ' (missing)', cost: 0, faction: '?' }))
    .map((c) => {
      const n = draft.cards[c.id];
      return `<li style="--fc:${factionOf(c.faction).color}" data-tip="card:${esc(c.id)}">
        <span class="dr-cost">${c.cost}</span><span class="dr-name">${esc(c.name)}</span>
        <span class="dr-n">×${n}</span>
        <button class="icon-btn" data-dec="${esc(c.id)}" title="Remove one">−</button><button class="icon-btn" data-inc="${esc(c.id)}" title="Add one">+</button>
      </li>`;
    })
    .join('');
  return `
    <input class="deck-name" id="deck-name" value="${esc(draft.name)}" aria-label="Deck name">
    <div class="deck-count ${size === rules.deckSize ? 'ok' : ''}">${size} / ${rules.deckSize} cards
      ${deckFactions(draft, store.db).map((f) => `<span class="fac-pill" style="--fc:${factionOf(f).color}">${esc(factionOf(f).name)}</span>`).join('')}
    </div>
    ${curveHtml()}
    ${problems.length ? `<ul class="problems">${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : size ? '<p class="ok-note">Legal deck ✓</p>' : ''}
    <ul class="deck-rows">${rows || '<li class="muted">Empty. Click cards on the left to add them.</li>'}</ul>
    <div class="deck-actions">
      <button class="btn primary" data-act="save">${dirty ? 'Save deck •' : 'Save deck'}</button>
      <button class="btn" data-act="fill" title="Fill the remaining slots with random cards from this deck's factions">Fill randomly</button>
      <button class="btn" data-act="duplicate">Duplicate</button>
      <button class="btn" data-act="clear">Clear</button>
      <button class="btn danger" data-act="delete">Delete</button>
    </div>
    <p class="muted small">Decks are saved to <code>data/decks.json</code>.</p>`;
}

function change(fn) {
  fn();
  dirty = true;
  render();
}

function add(id) {
  const c = store.db.get(id);
  const rules = store.rules;
  if (!c) return;
  const n = draft.cards[id] || 0;
  if (n >= rules.maxCopies) return toast(`Max ${rules.maxCopies} copies of a card.`, 'warn');
  if (deckSize(draft) >= rules.deckSize) return toast(`The deck already has ${rules.deckSize} cards.`, 'warn');
  const f = deckFactions(draft, store.db);
  if (c.faction !== 'N' && !f.includes(c.faction) && f.length >= rules.maxFactionsPerDeck) {
    return toast(`Decks can use at most ${rules.maxFactionsPerDeck} factions plus Neutral.`, 'warn');
  }
  change(() => (draft.cards[id] = n + 1));
}

function remove(id) {
  if (!draft.cards[id]) return;
  change(() => {
    draft.cards[id]--;
    if (!draft.cards[id]) delete draft.cards[id];
  });
}

function onClick(e) {
  const t = e.target;
  const a = t.closest('[data-add]');
  if (a) return add(a.dataset.add);
  const inc = t.closest('[data-inc]');
  if (inc) return add(inc.dataset.inc);
  const dec = t.closest('[data-dec]');
  if (dec) return remove(dec.dataset.dec);
  const f = t.closest('[data-filter]');
  if (f) {
    filters[f.dataset.filter] = f.dataset.val;
    render();
    return;
  }
  const d = t.closest('[data-deck]');
  if (d) {
    if (d.dataset.deck === draft.id) return;
    if (dirty && !confirm('Discard unsaved changes to this deck?')) return;
    selectDeck(d.dataset.deck);
    render();
    return;
  }
  const act = t.closest('[data-act]');
  if (act) handleAct(act.dataset.act);
}

function onContext(e) {
  const a = e.target.closest('[data-add]');
  if (a) {
    e.preventDefault();
    remove(a.dataset.add);
  }
}

function onInput(e) {
  if (e.target.id === 'pool-q') {
    filters.q = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const el = root.querySelector('#pool-q');
    el.focus();
    el.setSelectionRange(pos, pos);
  }
  if (e.target.id === 'deck-name') {
    draft.name = e.target.value;
    if (!dirty) {
      dirty = true;
      const b = root.querySelector('[data-act="save"]');
      if (b) b.textContent = 'Save deck •';
    }
  }
}

async function handleAct(act) {
  const rules = store.rules;
  if (act === 'new') {
    if (dirty && !confirm('Discard unsaved changes to this deck?')) return;
    draft = { id: '', name: 'New deck', cards: {} };
    dirty = true;
    render();
  }
  if (act === 'save') {
    const decks = store.decks.slice();
    if (!draft.name.trim()) draft.name = 'Untitled deck';
    if (!draft.id) {
      let id = slugify(draft.name).replace(/_/g, '-');
      let k = 2;
      while (decks.some((d) => d.id === id)) id = slugify(draft.name).replace(/_/g, '-') + '-' + k++;
      draft.id = id;
    }
    const idx = decks.findIndex((d) => d.id === draft.id);
    const copy = JSON.parse(JSON.stringify(draft));
    if (idx >= 0) decks[idx] = copy;
    else decks.push(copy);
    try {
      await saveDecks(decks);
      dirty = false;
      const problems = validateDeck(draft, store.db, rules);
      toast(problems.length ? 'Saved (the deck is not legal yet).' : 'Deck saved.', problems.length ? 'warn' : 'ok');
      render();
    } catch (err) {
      toast('Save failed: ' + err.message, 'error');
    }
  }
  if (act === 'duplicate') {
    draft = { id: '', name: draft.name + ' (copy)', cards: { ...draft.cards } };
    dirty = true;
    render();
  }
  if (act === 'clear') change(() => (draft.cards = {}));
  if (act === 'fill') {
    const f = deckFactions(draft, store.db);
    const holder = { rng: randomSeed() };
    let guard = 0;
    change(() => {
      while (deckSize(draft) < rules.deckSize && guard++ < 50) {
        const pick = randomDeck(store.cards, rules, holder, f[0]);
        const allowed = Object.keys(pick.cards).filter((id) => {
          const c = store.db.get(id);
          return c.faction === 'N' || f.includes(c.faction) || f.length < rules.maxFactionsPerDeck;
        });
        for (const id of allowed) {
          const c = store.db.get(id);
          const now = deckFactions(draft, store.db);
          if (c.faction !== 'N' && !now.includes(c.faction) && now.length >= rules.maxFactionsPerDeck) continue;
          while ((draft.cards[id] || 0) < Math.min(rules.maxCopies, pick.cards[id]) && deckSize(draft) < rules.deckSize) {
            draft.cards[id] = (draft.cards[id] || 0) + 1;
          }
        }
      }
    });
  }
  if (act === 'delete') {
    if (!draft.id) {
      selectDeck(store.decks[0]?.id);
      render();
      return;
    }
    if (!confirm(`Delete "${draft.name}"? (A backup of decks.json is kept in data/backups.)`)) return;
    try {
      await saveDecks(store.decks.filter((d) => d.id !== draft.id));
      selectDeck(store.decks[0]?.id);
      toast('Deck deleted.');
      render();
    } catch (err) {
      toast('Delete failed: ' + err.message, 'error');
    }
  }
}
