// The Play view: game setup, the table, human input, AI turns, hot-seat hand-off, sandbox tools.

import { store, sortCards } from '../store.js';
import * as E from '../engine/engine.js';
import { createAi, AI_LEVELS } from '../engine/players.js';
import { randomDeck, validateDeck } from '../engine/decks.js';
import { KEYWORDS, STATUSES, TRIGGERS, TARGETS } from '../engine/defs.js';
import { randomSeed } from '../engine/rng.js';
import { cardHtml, glossaryFor, glossaryHtml } from './cardview.js';
import { esc, toast, factionOf, storage } from './common.js';
import { registerTip, hideTooltip } from './tooltip.js';

const SPEEDS = { slow: 1200, normal: 700, fast: 280, instant: 40 };
const MODES = {
  ai: { label: 'You vs Computer', names: ['Player', 'Computer'], controllers: ['human', 'ai'] },
  hotseat: { label: 'Two players, one screen', names: ['Player 1', 'Player 2'], controllers: ['human', 'human'] },
  watch: { label: 'Watch Computer vs Computer', names: ['Computer 1', 'Computer 2'], controllers: ['ai', 'ai'] },
};

let root = null;
let G = null; // the running game session (survives switching tabs)
let gameCount = 0;
let showSetup = true;
const setup = Object.assign(
  { mode: 'ai', deck0: '', deck1: 'random', ai: 'normal', first: 'random', dev: false, speed: 'normal' },
  storage.get('setup', {})
);

// ------------------------------------------------------------------ mount

export function mount(el) {
  root = el;
  root.addEventListener('click', onClick);
  root.addEventListener('contextmenu', onContext);
  root.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey);
  if (store.pendingTest) {
    const id = store.pendingTest;
    store.pendingTest = null;
    startTest(id);
    return;
  }
  if (G && !showSetup) {
    renderGame();
    maybeRunAi();
  } else renderSetup();
}

export function unmount() {
  if (G && G.aiTimer) {
    clearTimeout(G.aiTimer);
    G.aiTimer = null;
    G.ui.aiFocus = [];
  }
  document.removeEventListener('keydown', onKey);
  root = null;
}

registerTip('unit', (uid) => {
  if (!G) return null;
  const u = E.findUnit(G.state, +uid);
  if (!u) return null;
  const def = G.db.get(u.id);
  const extra = Object.keys(u.kw).filter((k) => u.kw[k]);
  const status = [];
  if (u.poison) status.push('poison');
  if (u.doom) status.push('doom');
  if (u.stunned) status.push('stun');
  if (u.block) status.push('block');
  const now = [];
  if (u.attack !== def.attack || u.health !== def.health || u.maxHealth !== def.health) {
    now.push(`Now ${u.attack}/${u.health} (max Health ${u.maxHealth}).`);
  }
  const gained = extra.filter((k) => !(def.keywords || {})[k]);
  if (gained.length) now.push('Gained: ' + gained.map((k) => KEYWORDS[k]?.name).join(', ') + '.');
  if (def.keywords?.shield && !u.kw.shield) now.push('Shield already broken.');
  if (!u.ready && !u.kw.swift && u.owner === G.state.active) now.push("Just played: can't attack until next turn.");
  if (u.attacks > 0) now.push('Already attacked this turn.');
  return (
    cardHtml(def, { size: 'lg', tip: false }) +
    (now.length ? `<div class="tip-note">${now.map(esc).join('<br>')}</div>` : '') +
    glossaryHtml(glossaryFor(def, [...extra, ...status]))
  );
});

// ------------------------------------------------------------------ setup screen

function deckOptions(selected) {
  const opts = store.decks.map((d) => {
    const bad = validateDeck(d, store.db, store.rules).length > 0;
    return `<option value="${esc(d.id)}" ${d.id === selected ? 'selected' : ''}>${esc(d.name)}${bad ? ' (not legal)' : ''}</option>`;
  });
  opts.push(`<option value="random" ${selected === 'random' ? 'selected' : ''}>Random deck</option>`);
  return opts.join('');
}

function seg(name, options, value) {
  return `<div class="seg" role="group">${Object.entries(options)
    .map(([k, label]) => `<button type="button" class="${k === value ? 'on' : ''}" data-seg="${name}" data-val="${k}">${esc(label)}</button>`)
    .join('')}</div>`;
}

function renderSetup() {
  showSetup = true;
  if (!store.decks.some((d) => d.id === setup.deck0)) setup.deck0 = store.decks[0]?.id || 'random';
  if (setup.deck1 !== 'random' && !store.decks.some((d) => d.id === setup.deck1)) setup.deck1 = 'random';
  const m = setup.mode;
  const labels = m === 'ai' ? ['Your deck', "Computer's deck"] : m === 'hotseat' ? ['Player 1 deck', 'Player 2 deck'] : ['Computer 1 deck', 'Computer 2 deck'];
  const firstOpts = { random: 'Random', 0: m === 'ai' ? 'You' : 'Player 1', 1: m === 'ai' ? 'Computer' : 'Player 2' };
  root.innerHTML = `
  <div class="setup-wrap">
    <section class="panel setup">
      <h1>New game</h1>
      <div class="field"><label>Mode</label>${seg('mode', { ai: MODES.ai.label, hotseat: MODES.hotseat.label, watch: MODES.watch.label }, m)}</div>
      <div class="grid2">
        <div class="field"><label for="deck0">${labels[0]}</label><select id="deck0">${deckOptions(setup.deck0)}</select></div>
        <div class="field"><label for="deck1">${labels[1]}</label><select id="deck1">${deckOptions(setup.deck1)}</select></div>
      </div>
      <div class="grid2">
        ${m !== 'hotseat' ? `<div class="field"><label>Computer skill</label>${seg('ai', Object.fromEntries(Object.entries(AI_LEVELS).map(([k, v]) => [k, v.label])), setup.ai)}<p class="muted small">${esc(AI_LEVELS[setup.ai]?.desc || '')}</p></div>` : ''}
        <div class="field"><label>Goes first</label>${seg('first', firstOpts, String(setup.first))}</div>
      </div>
      ${m !== 'hotseat' ? `<div class="field"><label>Computer speed</label>${seg('speed', { slow: 'Slow', normal: 'Normal', fast: 'Fast', instant: 'Instant' }, setup.speed)}</div>` : ''}
      <label class="check"><input type="checkbox" id="dev" ${setup.dev ? 'checked' : ''}> Sandbox tools (put any card in a hand, set Energy, heal)</label>
      <div class="setup-actions">
        <button class="btn primary big" data-act="start">Start game</button>
        ${G ? '<button class="btn" data-act="resume">Back to current game</button>' : ''}
      </div>
    </section>
    <section class="panel howto">
      <h2>Quick rules</h2>
      <ol>
        <li>Bring the enemy leader from <b>${store.rules.startingHp}</b> Health to 0.</li>
        <li>Each turn you get <b>+1 max Energy</b> (up to ${store.rules.maxEnergy}), refill it, and draw a card.</li>
        <li>Click a card in your hand to play it. If it needs a target, click the target.</li>
        <li>Click one of your units, then an enemy unit or the enemy leader, to attack. Both units deal their Attack to each other.</li>
        <li>New units can't attack the turn they're played unless they have <b>Swift</b>. Enemies with <b>Guard</b> must be attacked first.</li>
        <li>Damage stays on units. Hover anything to see what it does. Right-click or Esc cancels.</li>
      </ol>
      <p class="muted">Full rules and the keyword glossary are in the <a href="#/rules">Rules</a> tab.</p>
    </section>
  </div>`;
}

function onChange(e) {
  const t = e.target;
  if (t.id === 'deck0' || t.id === 'deck1') setup[t.id] = t.value;
  if (t.id === 'dev') setup.dev = t.checked;
  if (t.id === 'speed-sel') setup.speed = t.value;
  storage.set('setup', setup);
}

// ------------------------------------------------------------------ starting games

function resolveDeck(id, seedHolder, forceFaction) {
  if (id === 'random') return randomDeck(store.cards, store.rules, seedHolder, forceFaction);
  return store.decks.find((d) => d.id === id);
}

function startGame(cfg) {
  const db = store.db;
  const seed = randomSeed();
  const holder = { rng: seed ^ 0x9e3779b9 };
  const decks = cfg.decks || [resolveDeck(cfg.deck0, holder), resolveDeck(cfg.deck1, holder)];
  if (!decks[0] || !decks[1]) {
    toast('Pick two decks first.', 'warn');
    return;
  }
  const mode = MODES[cfg.mode];
  const level = AI_LEVELS[cfg.ai] ? cfg.ai : 'normal';
  const rules = cfg.rulesOverride ? { ...store.rules, ...cfg.rulesOverride } : store.rules;
  const state = E.createGame(db, rules, {
    decks: decks.map((d) => E.expandDeck(d.cards, db)),
    names: mode.names,
    controllers: mode.controllers,
    firstPlayer: cfg.first === 'random' ? 'random' : Number(cfg.first),
    seed,
  });
  G = {
    id: ++gameCount,
    state,
    db,
    cfg,
    decks,
    mode: cfg.mode,
    controllers: mode.controllers.slice(),
    level,
    // Fast levels run right here; slow ones (Extreme) think in a Web Worker (see askAi).
    ai: mode.controllers.map((c) => (c === 'ai' && !AI_LEVELS[level].slow ? createAi(level) : null)),
    viewer: 0,
    dev: !!cfg.dev,
    paused: false,
    aiTimer: null,
    aiPending: false,
    aiSteps: 0,
    aiTurn: -1,
    ui: { sel: null, pending: null, valid: new Set(), hint: '', aiFocus: [], mull: new Set(), passTo: null, hideOver: false },
  };
  for (let i = 0; i < 2; i++) {
    if (G.controllers[i] !== 'ai' || state.phase !== 'mulligan') continue;
    if (G.ai[i]) E.mulligan(state, db, i, G.ai[i].mulligan(state, db, i));
    else aiMulliganRemote(i);
  }
  if (G.mode === 'hotseat') G.ui.passTo = neededViewer();
  showSetup = false;
  hideTooltip();
  renderGame();
  maybeRunAi();
}

function startTest(cardId) {
  const def = store.db.get(cardId);
  if (!def) return renderSetup();
  const holder = { rng: randomSeed() };
  const own = store.decks.find((d) => !validateDeck(d, store.db, store.rules).length && Object.keys(d.cards).some((id) => store.db.get(id)?.faction === def.faction));
  const decks = [def.faction !== 'N' && own ? own : randomDeck(store.cards, store.rules, holder, def.faction), randomDeck(store.cards, store.rules, holder)];
  startGame({ mode: 'ai', decks, ai: setup.ai, first: 0, dev: true, rulesOverride: { mulligan: false } });
  E.devGiveCard(G.state, G.db, 0, cardId);
  E.devGiveCard(G.state, G.db, 0, cardId);
  renderGame();
  toast(`Testing ${def.name}: two copies are in your hand. Sandbox tools are on (right).`);
}

// ------------------------------------------------------------------ helpers

function neededViewer() {
  const s = G.state;
  if (s.phase === 'mulligan') {
    for (let i = 0; i < 2; i++) if (G.controllers[i] === 'human' && !s.players[i].mulliganDone) return i;
    return null;
  }
  return G.controllers[s.active] === 'human' ? s.active : null;
}

function isHumanTurn() {
  const s = G.state;
  return s.phase === 'main' && s.winner === null && G.controllers[s.active] === 'human' && G.viewer === s.active && G.ui.passTo == null;
}

function handVisible(i) {
  if (G.mode === 'watch') return true;
  if (G.mode === 'ai') return i === 0;
  return i === G.viewer && G.ui.passTo == null;
}

function cancelSel() {
  G.ui.sel = null;
  G.ui.pending = null;
  G.ui.valid = new Set();
  G.ui.hint = '';
}

function whyCantAttack(u) {
  if (u.stunned) return 'It is Stunned this turn.';
  if (u.attacks > 0) return 'It already attacked this turn.';
  if (!u.ready && !u.kw.swift) return "Units can't attack the turn they're played (unless they have Swift).";
  if (u.attack <= 0) return 'It has 0 Attack.';
  return 'It cannot attack right now.';
}

// ------------------------------------------------------------------ rendering

function renderGame() {
  if (!root || !G) return;
  const s = G.state;
  const oldRects = s.fx.length ? snapshotRects() : null;
  const me = G.mode === 'hotseat' ? G.viewer : 0;
  const opp = 1 - me;
  root.innerHTML = `
  <div class="game">
    <div class="table ${G.ui.pending || G.ui.sel != null ? 'targeting' : ''}">
      ${stripHtml(opp, 'top')}
      <div class="board board-top">${boardHtml(opp)}</div>
      <div class="midline">${midlineHtml()}</div>
      <div class="board board-bottom">${boardHtml(me)}</div>
      ${stripHtml(me, 'bottom')}
      ${overlayHtml()}
    </div>
    <aside class="side">${sidebarHtml()}</aside>
  </div>`;
  const logEl = root.querySelector('.log');
  if (logEl) logEl.scrollTop = logEl.scrollHeight;
  playFx(oldRects);
}

function leaderHtml(i) {
  const s = G.state;
  const p = s.players[i];
  const ref = 'L' + i;
  const cls = ['leader'];
  if (G.ui.valid.has(ref)) cls.push('targetable');
  if (G.ui.aiFocus.includes(ref)) cls.push('ai-focus');
  if (s.active === i && s.phase === 'main') cls.push('active');
  const low = p.hp <= 8 ? 'low' : '';
  return `<div class="${cls.join(' ')}" data-ref="${ref}">
    <div class="l-name">${esc(p.name)}</div>
    <div class="l-hp ${low}" title="Health">${p.hp}<small>/${p.maxHp}</small></div>
    <div class="l-status">
      ${p.block ? `<span class="st st-block" title="${esc(STATUSES.block.desc)}">◆ ${p.block}</span>` : ''}
      ${p.poison ? `<span class="st st-poison" title="${esc(STATUSES.poison.desc)}">☠ ${p.poison}</span>` : ''}
    </div>
  </div>`;
}

function energyHtml(p) {
  const gems = [];
  for (let k = 0; k < Math.max(p.maxEnergy, p.energy); k++) gems.push(`<i class="${k < p.energy ? 'full' : ''}"></i>`);
  return `<div class="energy" title="Energy: ${p.energy} available of ${p.maxEnergy}"><span class="e-num">${p.energy}<small>/${p.maxEnergy}</small></span><span class="gems">${gems.join('')}</span></div>`;
}

function stripHtml(i, pos) {
  const s = G.state;
  const p = s.players[i];
  const visible = handVisible(i);
  let hand;
  if (visible && pos === 'bottom') {
    hand = p.hand.map((c) => handCardHtml(c, i)).join('');
  } else if (visible) {
    hand = p.hand.map((c) => cardHtml(G.db.get(c.id), { size: 'sm', cls: 'peek' })).join('');
  } else {
    hand = p.hand.map(() => '<div class="card-back"></div>').join('');
  }
  const counts = `<div class="counts"><span title="Cards left in deck">Deck ${p.deck.length}</span><span title="Cards in hand">Hand ${p.hand.length}</span>${p.fatigue ? `<span title="Next empty draw deals ${p.fatigue + 1}">Fatigue ${p.fatigue}</span>` : ''}</div>`;
  const endBtn =
    pos === 'bottom' && G.controllers[i] === 'human'
      ? `<button class="btn end-turn ${isHumanTurn() && !hasUsefulMove() ? 'pulse' : ''}" data-act="end-turn" ${isHumanTurn() ? '' : 'disabled'}>End turn</button>`
      : '';
  return `<div class="strip strip-${pos}">
    <div class="strip-left">${leaderHtml(i)}${energyHtml(p)}${counts}</div>
    <div class="hand hand-${pos} ${visible ? '' : 'hidden'} n${Math.min(p.hand.length, 10)}">${hand}</div>
    <div class="strip-right">${endBtn}</div>
  </div>`;
}

function hasUsefulMove() {
  const s = G.state;
  const i = s.active;
  if (s.players[i].board.some(E.canAttack)) return true;
  return s.players[i].hand.some((c) => !E.playProblem(s, G.db, i, c));
}

function handCardHtml(c, i) {
  const s = G.state;
  const def = G.db.get(c.id);
  const mine = isHumanTurn() && i === s.active;
  const playable = mine && !E.playProblem(s, G.db, i, c);
  const cls = ['hand-card'];
  if (playable) cls.push('playable');
  else cls.push('unplayable');
  if (G.ui.pending && G.ui.pending.uid === c.uid) cls.push('selected');
  return cardHtml(def, { size: 'md', cls: cls.join(' '), attrs: `data-hand="${c.uid}"` });
}

function boardHtml(i) {
  const units = G.state.players[i].board;
  if (!units.length) return `<div class="board-empty">No units</div>`;
  return units.map((u) => unitHtml(u)).join('');
}

function unitHtml(u) {
  const s = G.state;
  const def = G.db.get(u.id);
  const f = factionOf(def.faction);
  const ref = 'U' + u.uid;
  const cls = ['unit'];
  if (u.kw.guard) cls.push('guard');
  if (u.kw.shield) cls.push('shielded');
  if (u.stunned) cls.push('stunned');
  if (u.owner === s.active && isHumanTurn() && E.canAttack(u)) cls.push('can-attack');
  if (u.owner === s.active && !u.ready && !u.kw.swift) cls.push('sleeping');
  if (G.ui.sel === u.uid) cls.push('selected');
  if (G.ui.valid.has(ref)) cls.push('targetable');
  if (G.ui.aiFocus.includes(ref)) cls.push('ai-focus');
  const atkCls = u.attack > def.attack ? 'up' : u.attack < def.attack ? 'down' : '';
  const hpCls = u.health < u.maxHealth ? 'down' : u.health > def.health ? 'up' : '';
  const kws = Object.keys(KEYWORDS)
    .filter((k) => u.kw[k] && k !== 'guard' && k !== 'shield')
    .map((k) => `<span class="kw">${KEYWORDS[k].name}${KEYWORDS[k].valued ? ' ' + u.kw[k] : ''}</span>`);
  const trig = [...new Set((def.abilities || []).filter((a) => a.trigger !== 'onPlay').map((a) => TRIGGERS[a.trigger]?.label))]
    .filter(Boolean)
    .map((l) => `<span class="kw trig">${esc(l)}</span>`);
  const st = [];
  if (u.poison) st.push(`<span class="st st-poison">☠ ${u.poison}</span>`);
  if (u.doom) st.push(`<span class="st st-doom">⌛ ${u.doom}</span>`);
  if (u.block) st.push(`<span class="st st-block">◆ ${u.block}</span>`);
  return `<div class="${cls.join(' ')}" style="--fc:${f.color}" data-ref="${ref}" data-tip="unit:${u.uid}">
    ${u.kw.guard ? '<div class="u-guard" title="Guard">GUARD</div>' : ''}
    <div class="u-name">${esc(def.name)}</div>
    <div class="u-kws">${kws.join('')}${trig.join('')}</div>
    <div class="u-status">${st.join('')}</div>
    ${u.stunned ? '<div class="u-stun">STUNNED</div>' : ''}
    <div class="u-atk ${atkCls}">${u.attack}</div>
    <div class="u-hp ${hpCls}">${u.health}</div>
  </div>`;
}

function midlineHtml() {
  const s = G.state;
  let msg;
  if (s.phase === 'mulligan') msg = 'Choosing opening hands…';
  else if (s.winner !== null) msg = s.winner === 'draw' ? 'Draw' : `${esc(s.players[s.winner].name)} won`;
  else if (G.ui.hint) msg = esc(G.ui.hint);
  else if (isHumanTurn()) msg = G.mode === 'hotseat' ? `${esc(s.players[s.active].name)}: your turn` : 'Your turn';
  else msg = `${esc(s.players[s.active].name)} is thinking…`;
  const turnInfo = s.turn ? `Round ${Math.ceil(s.turn / 2)}` : '';
  return `<span class="turn-no">${turnInfo}</span><span class="mid-msg ${G.ui.hint ? 'hint' : ''}">${msg}</span>`;
}

function overlayHtml() {
  const s = G.state;
  if (G.ui.passTo != null) {
    const p = s.players[G.ui.passTo];
    const what = s.phase === 'mulligan' ? 'choose your opening hand' : 'take your turn';
    return `<div class="overlay"><div class="modal center">
      <h2>Pass to ${esc(p.name)}</h2>
      <p>${esc(p.name)}, click when you're ready to ${what}.</p>
      <button class="btn primary big" data-act="pass-ready">I'm ${esc(p.name)}, show my hand</button>
    </div></div>`;
  }
  if (s.phase === 'mulligan') {
    const i = neededViewer();
    if (i == null || i !== G.viewer) return '';
    const p = s.players[i];
    const cards = p.hand
      .map((c) => cardHtml(G.db.get(c.id), { size: 'md', cls: 'mull-card ' + (G.ui.mull.has(c.uid) ? 'marked' : ''), attrs: `data-mull="${c.uid}"` }))
      .join('');
    const going = s.firstPlayer === i ? 'You go first.' : `You go second: you get an extra card${s.rules.secondPlayerGetsSpark ? ' and a Spark (+1 Energy once)' : ''}.`;
    return `<div class="overlay"><div class="modal">
      <h2>${G.mode === 'hotseat' ? esc(p.name) + ': opening' : 'Opening'} hand</h2>
      <p>${going} Click cards to replace them (once), then confirm.</p>
      <div class="mull-row">${cards}</div>
      <div class="modal-actions"><button class="btn primary big" data-act="mull-confirm">${G.ui.mull.size ? `Replace ${G.ui.mull.size} card${G.ui.mull.size > 1 ? 's' : ''}` : 'Keep hand'}</button></div>
    </div></div>`;
  }
  if (s.winner !== null && !G.ui.hideOver) {
    const title = s.winner === 'draw' ? 'Draw' : G.mode === 'ai' ? (s.winner === 0 ? 'You win!' : 'You lose') : `${esc(s.players[s.winner].name)} wins!`;
    return `<div class="overlay"><div class="modal center">
      <h2>${title}</h2>
      <p>${Math.ceil(s.turn / 2)} rounds · ${esc(G.decks[0].name)} vs ${esc(G.decks[1].name)}</p>
      <div class="modal-actions">
        <button class="btn primary" data-act="rematch">Rematch</button>
        <button class="btn" data-act="new-game">New game</button>
        <button class="btn ghost" data-act="hide-over">Look at the board</button>
      </div>
    </div></div>`;
  }
  return '';
}

function sidebarHtml() {
  const s = G.state;
  const hasAi = G.controllers.includes('ai');
  const log = s.log
    .slice(-400)
    .map((l) => (l.text.startsWith('—') ? `<div class="log-turn">${esc(l.text.replace(/—/g, '').trim())}</div>` : `<div>${esc(l.text)}</div>`))
    .join('');
  return `
  <div class="side-head">
    <div class="side-title">${esc(MODES[G.mode].label)}</div>
    <div class="side-decks">${esc(G.decks[0].name)} <span class="muted">vs</span> ${esc(G.decks[1].name)}</div>
    <div class="side-buttons">
      <button class="btn small" data-act="new-game">New game</button>
      <button class="btn small" data-act="rematch">Restart</button>
      ${hasAi ? `<button class="btn small" data-act="pause">${G.paused ? 'Resume AI' : 'Pause AI'}</button>` : ''}
    </div>
    ${hasAi ? `<label class="inline">Computer speed <select id="speed-sel">${Object.keys(SPEEDS).map((k) => `<option ${k === setup.speed ? 'selected' : ''}>${k}</option>`).join('')}</select></label>` : ''}
  </div>
  <div class="log">${log}</div>
  ${G.dev ? devHtml() : ''}`;
}

function devHtml() {
  const opts = sortCards(store.cards)
    .map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${c.cost}) · ${esc(c.faction)}${c.collectible === false ? ' · token' : ''}</option>`)
    .join('');
  return `<details class="dev" open><summary>Sandbox tools</summary>
    <select id="dev-card">${opts}</select>
    <div class="dev-row"><button class="btn small" data-act="dev-give" data-who="me">Add to my hand</button><button class="btn small" data-act="dev-give" data-who="opp">Add to opponent's</button></div>
    <div class="dev-row"><button class="btn small" data-act="dev-energy">Set my Energy to ${store.rules.maxEnergy}</button><button class="btn small" data-act="dev-draw">Draw a card</button></div>
    <div class="dev-row"><button class="btn small" data-act="dev-heal">Heal both leaders</button><button class="btn small" data-act="dev-ready">Ready my units</button></div>
  </details>`;
}

// ------------------------------------------------------------------ effects (floating numbers etc.)

function snapshotRects() {
  const map = new Map();
  root.querySelectorAll('[data-ref]').forEach((el) => map.set(el.dataset.ref, el.getBoundingClientRect()));
  return map;
}

function floatAt(rect, text, cls) {
  const layer = document.getElementById('fx-layer');
  if (!layer || !rect) return;
  const el = document.createElement('div');
  el.className = 'floater ' + cls;
  el.textContent = text;
  el.style.left = rect.left + rect.width / 2 + 'px';
  el.style.top = rect.top + rect.height / 2 + 'px';
  layer.appendChild(el);
  setTimeout(() => el.remove(), 1300);
}

function spotlight(def, who) {
  const layer = document.getElementById('fx-layer');
  const table = root && root.querySelector('.table');
  if (!layer || !table) return;
  layer.querySelectorAll('.spotlight').forEach((e) => e.remove());
  const r = table.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'spotlight';
  el.innerHTML = `<div class="spot-who">${esc(who)} played</div>${cardHtml(def, { size: 'lg', tip: false })}`;
  el.style.left = r.left + 24 + 'px';
  el.style.top = r.top + r.height / 2 + 'px';
  layer.appendChild(el);
  setTimeout(() => el.remove(), Math.max(1400, SPEEDS[setup.speed] * 2.2));
}

function playFx(oldRects) {
  const s = G.state;
  if (!s.fx.length) return;
  const rectOf = (ref) => {
    const el = root.querySelector(`[data-ref="${ref}"]`);
    if (el) {
      el.classList.remove('hit');
      void el.offsetWidth;
      return el.getBoundingClientRect();
    }
    return oldRects && oldRects.get(ref);
  };
  let delay = 0;
  for (const e of s.fx) {
    const r = e.ref ? rectOf(e.ref) : null;
    const d = delay;
    delay += 60;
    const later = (fn) => setTimeout(fn, d);
    switch (e.type) {
      case 'dmg':
        later(() => floatAt(r, '−' + e.n, e.poison ? 'poison' : 'dmg'));
        root.querySelector(`[data-ref="${e.ref}"]`)?.classList.add('hit');
        break;
      case 'heal': later(() => floatAt(r, '+' + e.n, 'heal')); break;
      case 'block': later(() => floatAt(r, 'Blocked ' + e.n, 'block')); break;
      case 'gainBlock': later(() => floatAt(r, '+' + e.n + ' Block', 'block')); break;
      case 'shield': later(() => floatAt(r, 'Shield!', 'shield')); break;
      case 'poison': later(() => floatAt(r, '+' + e.n + ' Poison', 'poison')); break;
      case 'status': later(() => floatAt(r, e.text, 'status')); break;
      case 'buff': later(() => floatAt(r, `${e.a >= 0 ? '+' : ''}${e.a}/${e.h >= 0 ? '+' : ''}${e.h}`, 'heal')); break;
      case 'death': later(() => floatAt(r, '✕', 'death')); break;
      case 'play':
        if (G.controllers[e.player] === 'ai' || (G.mode === 'hotseat' && e.player !== G.viewer)) spotlight(G.db.get(e.id), s.players[e.player].name);
        break;
    }
  }
  s.fx = [];
}

// ------------------------------------------------------------------ input

function onKey(e) {
  if (e.key === 'Escape' && G && (G.ui.sel != null || G.ui.pending)) {
    cancelSel();
    renderGame();
  }
}

function onContext(e) {
  if (G && !showSetup && (G.ui.sel != null || G.ui.pending)) {
    e.preventDefault();
    cancelSel();
    renderGame();
  }
}

function onClick(e) {
  const t = e.target;
  const segBtn = t.closest('[data-seg]');
  if (segBtn) {
    setup[segBtn.dataset.seg] = segBtn.dataset.val;
    storage.set('setup', setup);
    renderSetup();
    return;
  }
  const btn = t.closest('[data-act]');
  if (btn) return handleAct(btn.dataset.act, btn);
  if (!G || showSetup) return;
  const mull = t.closest('[data-mull]');
  if (mull) {
    const uid = +mull.dataset.mull;
    if (G.ui.mull.has(uid)) G.ui.mull.delete(uid);
    else G.ui.mull.add(uid);
    renderGame();
    return;
  }
  const hand = t.closest('[data-hand]');
  if (hand) return onHandClick(+hand.dataset.hand);
  const refEl = t.closest('[data-ref]');
  if (refEl) return onRefClick(refEl.dataset.ref);
  if (G.ui.sel != null || G.ui.pending) {
    cancelSel();
    renderGame();
  }
}

function handleAct(act, btn) {
  switch (act) {
    case 'start':
      setup.deck0 = root.querySelector('#deck0').value;
      setup.deck1 = root.querySelector('#deck1').value;
      setup.dev = root.querySelector('#dev').checked;
      storage.set('setup', setup);
      startGame({ ...setup });
      return;
    case 'resume':
      showSetup = false;
      renderGame();
      maybeRunAi();
      return;
    case 'new-game':
      if (G && G.aiTimer) clearTimeout(G.aiTimer);
      if (G) G.aiTimer = null;
      renderSetup();
      return;
    case 'rematch':
      if (G.aiTimer) clearTimeout(G.aiTimer);
      startGame({ ...G.cfg, decks: G.decks });
      return;
    case 'hide-over':
      G.ui.hideOver = true;
      renderGame();
      return;
    case 'pass-ready':
      G.viewer = G.ui.passTo;
      G.ui.passTo = null;
      renderGame();
      return;
    case 'mull-confirm': {
      const i = G.viewer;
      E.mulligan(G.state, G.db, i, [...G.ui.mull]);
      G.ui.mull = new Set();
      afterChange();
      return;
    }
    case 'end-turn':
      if (!isHumanTurn()) return;
      cancelSel();
      doAction({ type: 'end' });
      return;
    case 'pause':
      G.paused = !G.paused;
      if (G.paused && G.aiTimer) {
        clearTimeout(G.aiTimer);
        G.aiTimer = null;
        G.ui.aiFocus = [];
      }
      renderGame();
      maybeRunAi();
      return;
    case 'dev-give': {
      const id = root.querySelector('#dev-card').value;
      const who = btn.dataset.who === 'me' ? devMe() : 1 - devMe();
      const r = E.devGiveCard(G.state, G.db, who, id);
      if (r !== true) toast(r, 'warn');
      renderGame();
      return;
    }
    case 'dev-energy':
      E.devSet(G.state, devMe(), { energy: store.rules.maxEnergy, maxEnergy: Math.max(G.state.players[devMe()].maxEnergy, store.rules.maxEnergy) });
      renderGame();
      return;
    case 'dev-draw':
      E.devDraw(G.state, G.db, devMe());
      renderGame();
      return;
    case 'dev-heal':
      for (let i = 0; i < 2; i++) E.devSet(G.state, i, { hp: G.state.players[i].maxHp, poison: 0 });
      renderGame();
      return;
    case 'dev-ready':
      for (const u of G.state.players[devMe()].board) {
        u.ready = true;
        u.attacks = 0;
        u.stunned = false;
      }
      renderGame();
      return;
  }
}

function devMe() {
  return G.mode === 'hotseat' ? G.viewer : 0;
}

function onHandClick(uid) {
  if (!isHumanTurn()) {
    if (G.state.phase === 'main' && G.state.winner === null) toast("It's not your turn.", 'warn');
    return;
  }
  const s = G.state;
  const i = s.active;
  if (G.ui.pending && G.ui.pending.uid === uid) {
    cancelSel();
    renderGame();
    return;
  }
  const c = s.players[i].hand.find((h) => h.uid === uid);
  if (!c) return;
  const problem = E.playProblem(s, G.db, i, c);
  if (problem) {
    toast(problem, 'warn');
    return;
  }
  const def = G.db.get(c.id);
  const slots = E.getTargetSlots(def);
  cancelSel();
  if (!slots.length) return doAction({ type: 'play', uid, targets: [] });
  G.ui.pending = { uid, def, slots, idx: 0, chosen: [] };
  advanceTargeting();
}

function advanceTargeting() {
  const p = G.ui.pending;
  const s = G.state;
  while (p.idx < p.slots.length) {
    const valid = E.validTargets(s, s.active, p.slots[p.idx]);
    if (!valid.length) {
      p.chosen.push(null);
      p.idx++;
      continue;
    }
    const t = TARGETS[p.slots[p.idx]];
    G.ui.valid = new Set(valid);
    G.ui.hint = `${p.def.name}: choose ${p.def.type === 'unit' && t.unitText ? t.unitText : t.text}. (Right-click or Esc to cancel)`;
    renderGame();
    return;
  }
  const a = { type: 'play', uid: p.uid, targets: p.chosen };
  cancelSel();
  doAction(a);
}

function onRefClick(ref) {
  const s = G.state;
  if (G.ui.pending) {
    if (G.ui.valid.has(ref)) {
      G.ui.pending.chosen.push(ref);
      G.ui.pending.idx++;
      advanceTargeting();
    } else toast("That's not a valid target.", 'warn');
    return;
  }
  if (G.ui.sel != null) {
    if (G.ui.valid.has(ref)) {
      const a = { type: 'attack', uid: G.ui.sel, target: ref };
      cancelSel();
      doAction(a);
      return;
    }
    const tu = E.unitFromRef(s, ref);
    const enemyTarget = (tu && tu.owner !== s.active) || ref === 'L' + (1 - s.active);
    if (enemyTarget) {
      toast('A unit with Guard must be attacked first.', 'warn');
      return;
    }
    if (ref === 'U' + G.ui.sel) {
      cancelSel();
      renderGame();
      return;
    }
  }
  if (!isHumanTurn()) return;
  const u = E.unitFromRef(s, ref);
  if (u && u.owner === s.active) {
    if (!E.canAttack(u)) {
      toast(whyCantAttack(u), 'warn');
      return;
    }
    cancelSel();
    G.ui.sel = u.uid;
    G.ui.valid = new Set(E.attackTargets(s, u.owner));
    G.ui.hint = `${G.db.get(u.id).name}: choose what to attack. (Right-click or Esc to cancel)`;
    renderGame();
  }
}

function doAction(a) {
  const res = E.applyAction(G.state, G.db, a);
  if (res !== true) toast(res, 'warn');
  afterChange();
}

function afterChange() {
  if (G.mode === 'hotseat' && G.state.winner === null) {
    const want = neededViewer();
    if (want != null && want !== G.viewer && G.ui.passTo == null) G.ui.passTo = want;
  }
  renderGame();
  maybeRunAi();
}

// ------------------------------------------------------------------ AI turns

let aiWorker = null;
let aiWorkerCards = null; // the db whose cards the worker currently has
let aiReqSeq = 0;
const aiWaiting = new Map();

/** Ask the AI worker for a 'move' or a 'mulligan' for `seat`. Resolves with its answer. */
function askAi(kind, seat) {
  if (!aiWorker) {
    aiWorker = new Worker(new URL('../engine/aiworker.js', import.meta.url), { type: 'module' });
    aiWorker.onmessage = (e) => {
      const m = e.data;
      const w = aiWaiting.get(m.reqId);
      if (!w) return;
      aiWaiting.delete(m.reqId);
      if (m.type === 'error') w.reject(new Error(m.message));
      else w.resolve(m.result);
    };
    aiWorker.onerror = (e) => {
      for (const w of aiWaiting.values()) w.reject(new Error(e.message || 'The computer player crashed'));
      aiWaiting.clear();
      aiWorker = null;
      aiWorkerCards = null;
    };
  }
  if (aiWorkerCards !== G.db) {
    aiWorker.postMessage({ type: 'cards', cards: [...G.db.values()] });
    aiWorkerCards = G.db;
  }
  const reqId = ++aiReqSeq;
  const state = { ...G.state, log: [], fx: [] }; // the log isn't needed and can be long
  aiWorker.postMessage({ type: kind, reqId, gameId: G.id, seat, spec: G.level, state });
  return new Promise((resolve, reject) => aiWaiting.set(reqId, { resolve, reject }));
}

function aiMulliganRemote(i) {
  const g = G;
  askAi('mulligan', i).then(
    (uids) => {
      if (G !== g) return;
      E.mulligan(G.state, G.db, i, uids);
      afterChange();
    },
    (err) => {
      if (G !== g) return;
      console.error(err);
      E.mulligan(G.state, G.db, i, []);
      afterChange();
    }
  );
}

const sameAction = (a, b) => a.type === b.type && a.uid === b.uid && a.target === b.target && (a.targets || []).join() === (b.targets || []).join();

function maybeRunAi() {
  if (!root || !G || showSetup || G.aiTimer || G.aiPending || G.paused) return;
  const s = G.state;
  if (s.winner !== null || s.phase !== 'main') return;
  if (G.controllers[s.active] !== 'ai') return;
  const delay = SPEEDS[setup.speed];
  if (G.ai[s.active]) {
    G.aiTimer = setTimeout(aiThink, delay);
    return;
  }
  // Slow levels think in the worker. The move is played once both the thinking and the usual
  // pause for the chosen speed are over.
  const g = G;
  const started = performance.now();
  G.aiPending = true;
  askAi('move', s.active).then(
    (a) => {
      if (G !== g) return;
      G.aiPending = false;
      if (!root || G.paused || showSetup) return; // maybeRunAi asks again when play resumes
      if (!E.legalActions(G.state, G.db).some((b) => sameAction(a, b))) return maybeRunAi(); // the game changed meanwhile
      G.aiTimer = setTimeout(() => {
        G.aiTimer = null;
        if (root && !G.paused) aiAct(a);
      }, Math.max(0, delay - (performance.now() - started)));
    },
    (err) => {
      if (G !== g) return;
      G.aiPending = false;
      console.error(err);
      toast('The computer player hit an error, so it ends its turn. Details are in the browser console.', 'error');
      if (root && !G.paused) aiAct({ type: 'end' });
    }
  );
}

function aiThink() {
  G.aiTimer = null;
  if (!root || !G || G.paused) return;
  const s = G.state;
  if (s.winner !== null || G.controllers[s.active] !== 'ai') return;
  aiAct(G.ai[s.active].chooseAction(s, G.db));
}

function aiAct(chosen) {
  const s = G.state;
  if (s.winner !== null || s.phase !== 'main' || G.controllers[s.active] !== 'ai') return;
  if (G.aiTurn !== s.turn) {
    G.aiTurn = s.turn;
    G.aiSteps = 0;
  }
  G.aiSteps++;
  const a = G.aiSteps > 60 ? { type: 'end' } : chosen;
  if (a.type === 'attack' || (a.type === 'play' && a.targets.some(Boolean))) {
    G.ui.aiFocus = a.type === 'attack' ? ['U' + a.uid, a.target] : a.targets.filter(Boolean);
    renderGame();
    G.aiTimer = setTimeout(() => {
      G.aiTimer = null;
      G.ui.aiFocus = [];
      if (root) applyAi(a);
    }, Math.max(150, SPEEDS[setup.speed] * 0.7));
    return;
  }
  applyAi(a);
}

function applyAi(a) {
  const res = E.applyAction(G.state, G.db, a);
  if (res !== true && a.type !== 'end') E.applyAction(G.state, G.db, { type: 'end' });
  afterChange();
}
