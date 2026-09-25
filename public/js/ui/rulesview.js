// Rules view: how to play, the glossary, and the editable rule numbers / faction names.

import { store, saveRules } from '../store.js';
import { KEYWORDS, STATUSES, TRIGGERS, EFFECTS, DEFAULT_RULES } from '../engine/defs.js';
import { esc, toast, factionOf, factionKeys } from './common.js';

let root = null;
let draft = null;

const NUMBERS = [
  ['startingHp', 'Leader starting Health', 1, 100],
  ['deckSize', 'Deck size', 5, 100],
  ['maxCopies', 'Max copies of a card', 1, 20],
  ['maxFactionsPerDeck', 'Factions per deck (plus Neutral)', 1, 4],
  ['startingHandFirst', 'Opening hand, going first', 0, 10],
  ['startingHandSecond', 'Opening hand, going second', 0, 10],
  ['energyPerTurn', 'Max Energy gained per turn', 0, 5],
  ['startingMaxEnergy', 'Max Energy before turn 1', 0, 10],
  ['maxEnergy', 'Energy cap', 1, 30],
  ['maxBoardSize', 'Units per side', 1, 12],
  ['maxHandSize', 'Hand size limit', 1, 20],
  ['turnLimit', 'Turn limit (then draw)', 10, 200],
];
const TOGGLES = [
  ['secondPlayerGetsSpark', 'Second player gets a Spark (0 cost: +1 Energy this turn)'],
  ['mulligan', 'Opening mulligan (replace any cards once)'],
  ['fatigue', 'Fatigue: drawing from an empty deck deals 1, then 2, then 3… damage'],
  ['deckOutLoses', 'Deck-out loses: drawing from an empty deck loses the game (overrides Fatigue)'],
  ['counterDamage', 'Counter damage: a unit that is attacked deals damage back to the attacker'],
];

export function mount(el) {
  root = el;
  draft = JSON.parse(JSON.stringify(store.rules));
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  render();
}

export function unmount() {
  root = null;
}

function render() {
  const r = store.rules;
  const gl = (obj, nameKey = 'name') => Object.values(obj).map((v) => `<dt>${esc(v[nameKey])}</dt><dd>${esc(v.desc)}</dd>`).join('');
  root.innerHTML = `<div class="rulesview">
    <section class="panel rules-text">
      <h1>How to play</h1>
      <h3>Goal</h3>
      <p>Each player has a leader with <b>${r.startingHp} Health</b>. Bring the enemy leader to 0 to win.</p>
      <h3>Decks</h3>
      <p>Exactly <b>${r.deckSize} cards</b>, at most <b>${r.maxCopies} copies</b> of any card, from up to <b>${r.maxFactionsPerDeck} factions</b> plus Neutral cards.</p>
      <h3>Starting</h3>
      <p>The first player draws ${r.startingHandFirst} cards, the second draws ${r.startingHandSecond}${r.secondPlayerGetsSpark ? ' and also gets a <b>Spark</b> (0 cost: gain 1 Energy this turn)' : ''}.
      ${r.mulligan ? 'Each player may replace any of their opening cards once.' : ''}</p>
      <h3>Your turn</h3>
      <ol>
        <li>Your max Energy goes up by ${r.energyPerTurn} (up to ${r.maxEnergy}) and your Energy refills.</li>
        <li>Your Block wears off. Poison and Doom on your side tick.</li>
        <li>Your units become ready, then you draw a card.${r.deckOutLoses ? ' If your deck is empty you lose the game.' : r.fatigue ? ' If your deck is empty you take fatigue damage instead (1, then 2, then 3…).' : ''}</li>
        <li>Now do things in any order: play cards by paying their Energy cost, and attack with your ready units.</li>
        <li>End your turn. Stuns on your units wear off.</li>
      </ol>
      <h3>Units and combat</h3>
      <p>Units stay on the board (max ${r.maxBoardSize} per side). A unit can't attack the turn it's played unless it has <b>Swift</b>. Each unit attacks once per turn, and it picks the target: an enemy unit or the enemy leader.
      If the enemy has a unit with <b>Guard</b>, you must attack a Guard unit first. ${r.counterDamage ? 'When two units fight, each deals damage equal to its Attack to the other at the same time.' : 'When a unit attacks another unit, it deals damage equal to its Attack and takes no damage back.'}
      <b>Damage stays</b> on units. A unit dies when its Health reaches 0.</p>
      <h3>Spells</h3>
      <p>Spells do their effect once and go to the discard pile. A spell that needs a target can only be played if there is a valid target.</p>
      <h3>Hand</h3>
      <p>You can hold up to ${r.maxHandSize} cards. Cards drawn beyond that are destroyed.</p>
    </section>
    <section class="panel glossary">
      <h2>Keywords</h2><dl class="gloss big">${gl(KEYWORDS)}</dl>
      <h2>Statuses</h2><dl class="gloss big">${gl(STATUSES)}</dl>
      <h2>Triggers</h2><dl class="gloss big">${gl(TRIGGERS, 'label')}</dl>
      <h2>Effects available in the card editor</h2>
      <p class="muted small">${Object.values(EFFECTS).map((e) => esc(e.label)).join(' · ')}</p>
    </section>
    <section class="panel rules-edit">
      <div class="panel-head"><h2>Game settings</h2><div class="head-actions"><button class="btn primary" data-act="save">Save settings</button><button class="btn" data-act="defaults">Reset to defaults</button></div></div>
      <p class="muted small">Changes apply to new games and simulations. Saved to <code>data/rules.json</code>.</p>
      <div class="numgrid">${NUMBERS.map(([k, label, min, max]) => `<label class="numf"><span>${label}</span><input type="number" data-rule="${k}" value="${draft[k]}" min="${min}" max="${max}"></label>`).join('')}</div>
      ${TOGGLES.map(([k, label]) => `<label class="check"><input type="checkbox" data-rule="${k}" ${draft[k] ? 'checked' : ''}> ${label}</label>`).join('')}
      <h3>Factions</h3>
      <p class="muted small">Placeholder names for now. Rename them when the theme arrives; card data only stores the letter.</p>
      ${factionKeys()
        .map((k) => {
          const f = draft.factions[k];
          return `<div class="facrow"><span class="fac-key" style="--fc:${f.color}">${k}</span>
          <input data-fac="${k}" data-ff="name" value="${esc(f.name)}" aria-label="Name">
          <input type="color" data-fac="${k}" data-ff="color" value="${esc(f.color)}" aria-label="Color">
          <input class="grow" data-fac="${k}" data-ff="identity" value="${esc(f.identity)}" aria-label="Identity">
        </div>`;
        })
        .join('')}
    </section>
  </div>`;
}

function onInput(e) {
  const t = e.target;
  if (t.dataset.rule) draft[t.dataset.rule] = t.type === 'checkbox' ? t.checked : parseInt(t.value, 10) || 0;
  if (t.dataset.fac) draft.factions[t.dataset.fac][t.dataset.ff] = t.value;
}

async function onClick(e) {
  const act = e.target.closest('[data-act]');
  if (!act) return;
  if (act.dataset.act === 'defaults') {
    if (!confirm('Reset all game settings (not faction names) to defaults?')) return;
    draft = { ...JSON.parse(JSON.stringify(DEFAULT_RULES)), factions: draft.factions };
    render();
  }
  if (act.dataset.act === 'save') {
    try {
      await saveRules(draft);
      draft = JSON.parse(JSON.stringify(store.rules));
      toast('Settings saved.', 'ok');
      render();
    } catch (err) {
      toast('Save failed: ' + err.message, 'error');
    }
  }
}
