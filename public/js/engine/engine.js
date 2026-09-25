// Card Lab rules engine. Pure functions over a plain-object game state, shared by the
// browser UI, the simulator worker and the command-line tools.
//
// Hand cards are { uid, id }, plus `revealed: true` when both players know the card is
// there (the second player's Spark, a unit bounced back to hand). The AI uses that flag.
//
// References to things on the table are short strings:
//   'L0' / 'L1'  = leader of player 0 / 1
//   'U<uid>'     = the unit with that uid
//
// Actions return true on success, or a string explaining why they were refused.

import { KEYWORDS, TARGETS, DEFAULT_RULES } from './defs.js';
import { randInt, shuffle, randomSeed } from './rng.js';

export { DEFAULT_RULES };

export function buildDb(cards) {
  const db = new Map();
  for (const c of cards) db.set(c.id, c);
  return db;
}

export function mergeRules(rules) {
  return { ...DEFAULT_RULES, ...(rules || {}), factions: { ...DEFAULT_RULES.factions, ...((rules && rules.factions) || {}) } };
}

/** Turn a deck's { cardId: count } map into a flat list of ids. */
export function expandDeck(cardMap, db) {
  const out = [];
  for (const [id, n] of Object.entries(cardMap || {})) {
    if (db && !db.has(id)) continue;
    for (let k = 0; k < n; k++) out.push(id);
  }
  return out;
}

// ---------------------------------------------------------------- helpers

export const isAlive = (u) => u.health > 0 && !u.destroyed;

export function canAttack(u) {
  return isAlive(u) && (u.ready || !!u.kw.swift) && u.attacks < 1 && !u.stunned && u.attack > 0;
}

export function findUnit(state, uid) {
  for (let i = 0; i < 2; i++) {
    const b = state.players[i].board;
    for (let j = 0; j < b.length; j++) if (b[j].uid === uid) return b[j];
  }
  return null;
}

export function unitFromRef(state, ref) {
  return ref && ref[0] === 'U' ? findUnit(state, +ref.slice(1)) : null;
}

export function leaderIndex(ref) {
  return ref === 'L0' ? 0 : ref === 'L1' ? 1 : -1;
}

export function refName(state, db, ref) {
  const li = leaderIndex(ref);
  if (li >= 0) return state.players[li].name;
  const u = unitFromRef(state, ref);
  return u ? db.get(u.id)?.name || u.id : 'something';
}

function log(state, text) {
  if (!state.quiet) state.log.push({ turn: state.turn, text });
}

function fx(state, e) {
  if (!state.quiet) state.fx.push(e);
}

const slotCache = new WeakMap();
/** The distinct "chosen" target types a card asks for when played, in order. */
export function getTargetSlots(def) {
  let slots = slotCache.get(def);
  if (slots) return slots;
  slots = [];
  for (const ab of def.abilities || []) {
    if (ab.trigger === 'onPlay' && TARGETS[ab.target]?.chosen && !slots.includes(ab.target)) slots.push(ab.target);
  }
  slotCache.set(def, slots);
  return slots;
}

/** Every ref that could be chosen for a "chosen" target type by player i. */
export function validTargets(state, i, type, sourceUid = null) {
  const me = state.players[i];
  const opp = state.players[1 - i];
  const out = [];
  const addUnits = (p, excludeSource) => {
    for (const u of p.board) if (isAlive(u) && !(excludeSource && u.uid === sourceUid)) out.push('U' + u.uid);
  };
  switch (type) {
    case 'enemy': addUnits(opp); out.push('L' + (1 - i)); break;
    case 'enemyUnit': addUnits(opp); break;
    case 'ally': addUnits(me, true); break;
    case 'friendly': addUnits(me, true); out.push('L' + i); break;
    case 'unit': addUnits(me, true); addUnits(opp); break;
    case 'any': addUnits(me, true); addUnits(opp); out.push('L' + i, 'L' + (1 - i)); break;
  }
  return out;
}

/** Legal attack targets for player i's units (respects Guard). */
export function attackTargets(state, i) {
  const opp = state.players[1 - i];
  const guards = [];
  const all = [];
  for (const u of opp.board) {
    if (!isAlive(u)) continue;
    all.push('U' + u.uid);
    if (u.kw.guard) guards.push('U' + u.uid);
  }
  if (guards.length) return guards;
  all.push('L' + (1 - i));
  return all;
}

// ---------------------------------------------------------------- setup

/**
 * opts: {
 *   decks: [[cardIds], [cardIds]], names, controllers: ['human'|'ai', ...],
 *   seed, firstPlayer: 0|1|'random', record: bool (collect stats), quiet: bool (no log)
 * }
 */
export function createGame(db, rules, opts) {
  const r = mergeRules(rules);
  const seed = opts.seed != null ? opts.seed >>> 0 : randomSeed();
  const state = {
    rules: r,
    seed,
    rng: seed,
    turn: 0,
    active: 0,
    firstPlayer: 0,
    phase: 'mulligan',
    winner: null,
    nextUid: 1,
    players: [],
    log: [],
    fx: [],
    queue: [],
    quiet: !!opts.quiet,
  };
  const names = opts.names || ['Player 1', 'Player 2'];
  const controllers = opts.controllers || ['human', 'ai'];
  for (let i = 0; i < 2; i++) {
    const deck = (opts.decks[i] || []).filter((id) => db.has(id)).map((id) => ({ uid: state.nextUid++, id }));
    shuffle(state, deck);
    state.players.push({
      index: i,
      name: names[i],
      controller: controllers[i],
      hp: r.startingHp,
      maxHp: r.startingHp,
      block: 0,
      poison: 0,
      energy: 0,
      maxEnergy: r.startingMaxEnergy,
      deck,
      hand: [],
      board: [],
      graveyard: [],
      fatigue: 0,
      mulliganDone: false,
      stats: opts.record ? { drawn: {}, played: {}, playRound: {} } : null,
    });
  }
  const first = opts.firstPlayer === 0 || opts.firstPlayer === 1 ? opts.firstPlayer : randInt(state, 2);
  state.firstPlayer = first;
  state.active = first;
  drawCards(state, db, first, r.startingHandFirst, true);
  drawCards(state, db, 1 - first, r.startingHandSecond, true);
  log(state, `${state.players[first].name} goes first.`);
  if (!r.mulligan) {
    state.players[0].mulliganDone = state.players[1].mulliganDone = true;
    beginPlay(state, db);
  }
  return state;
}

/** Put the chosen cards back, shuffle, and draw that many new ones. Once per player. */
export function mulligan(state, db, i, uids = []) {
  if (state.phase !== 'mulligan') return 'Not in the mulligan phase';
  const p = state.players[i];
  if (p.mulliganDone) return 'Already done';
  const back = p.hand.filter((c) => uids.includes(c.uid));
  if (back.length) {
    p.hand = p.hand.filter((c) => !uids.includes(c.uid));
    p.deck.push(...back);
    shuffle(state, p.deck);
    drawCards(state, db, i, back.length, true);
    log(state, `${p.name} replaces ${back.length} card${back.length === 1 ? '' : 's'}.`);
  } else {
    log(state, `${p.name} keeps their hand.`);
  }
  p.mulliganDone = true;
  if (state.players[0].mulliganDone && state.players[1].mulliganDone) beginPlay(state, db);
  return true;
}

function beginPlay(state, db) {
  state.phase = 'main';
  const second = state.players[1 - state.firstPlayer];
  if (state.rules.secondPlayerGetsSpark && db.has('spark')) {
    second.hand.push({ uid: state.nextUid++, id: 'spark', revealed: true });
  }
  for (const p of state.players) if (p.stats) for (const c of p.hand) p.stats.drawn[c.id] = true;
  startTurn(state, db);
}

// ---------------------------------------------------------------- turn flow

function startTurn(state, db) {
  state.turn++;
  const r = state.rules;
  const i = state.active;
  const p = state.players[i];
  if (state.turn > r.turnLimit) {
    log(state, `Turn limit (${r.turnLimit}) reached. The game is a draw.`);
    state.winner = 'draw';
    state.phase = 'over';
    return;
  }
  log(state, `— Turn ${state.turn}: ${p.name} —`);
  p.maxEnergy = Math.min(r.maxEnergy, p.maxEnergy + r.energyPerTurn);
  p.energy = p.maxEnergy;
  p.block = 0;
  for (const u of p.board) u.block = 0;

  if (p.poison > 0) {
    loseLife(state, i, p.poison, 'Poison');
    p.poison--;
  }
  for (const u of p.board) {
    if (u.poison > 0 && isAlive(u)) {
      u.health -= u.poison;
      fx(state, { type: 'dmg', ref: 'U' + u.uid, n: u.poison, poison: true });
      log(state, `${db.get(u.id).name} takes ${u.poison} Poison damage.`);
      u.poison--;
      if (isAlive(u)) queueTrigger(state, db, u, 'onDamaged');
    }
  }
  for (const u of p.board) {
    if (u.doom > 0 && isAlive(u)) {
      u.doom--;
      if (u.doom === 0) {
        u.destroyed = true;
        log(state, `Doom claims ${db.get(u.id).name}.`);
      }
    }
  }
  resolve(state, db);
  if (state.winner !== null) return;

  for (const u of p.board) {
    u.ready = true;
    u.attacks = 0;
  }
  drawCards(state, db, i, 1);
  for (const u of p.board.slice()) queueTrigger(state, db, u, 'turnStart');
  resolve(state, db);
}

export function endTurn(state, db) {
  if (state.phase !== 'main' || state.winner !== null) return 'The game is not in progress';
  const i = state.active;
  const p = state.players[i];
  for (const u of p.board.slice()) queueTrigger(state, db, u, 'turnEnd');
  resolve(state, db);
  if (state.winner !== null) return true;
  // Stun lasts through its owner's next turn, so it is cleared when that turn ends.
  for (const u of p.board) u.stunned = false;
  state.active = 1 - i;
  startTurn(state, db);
  return true;
}

function drawCards(state, db, i, n, opening = false) {
  const p = state.players[i];
  const r = state.rules;
  for (let k = 0; k < n; k++) {
    if (!p.deck.length) {
      if (opening) continue;
      if (r.deckOutLoses) {
        log(state, `${p.name} has no cards left to draw.`);
        if (state.winner === null) {
          state.winner = 1 - i;
          state.phase = 'over';
          log(state, `${state.players[1 - i].name} wins!`);
        }
        return;
      }
      if (!r.fatigue) continue;
      p.fatigue++;
      log(state, `${p.name}'s deck is empty: fatigue deals ${p.fatigue} damage.`);
      loseLife(state, i, p.fatigue, 'Fatigue');
      continue;
    }
    const card = p.deck.pop();
    if (p.hand.length >= r.maxHandSize) {
      p.graveyard.push(card.id);
      log(state, `${p.name}'s hand is full: ${db.get(card.id)?.name} is burned.`);
      continue;
    }
    p.hand.push(card);
    if (!opening && p.stats) p.stats.drawn[card.id] = true;
  }
}

// ---------------------------------------------------------------- playing cards

export function playProblem(state, db, i, card) {
  const def = db.get(card.id);
  if (!def) return 'Unknown card';
  if (state.phase !== 'main' || state.winner !== null) return 'The game is not in progress';
  if (state.active !== i) return 'Not your turn';
  const p = state.players[i];
  if ((def.cost | 0) > p.energy) return 'Not enough Energy';
  if (def.type === 'unit' && p.board.length >= state.rules.maxBoardSize) return 'Your board is full';
  if (def.type === 'spell') {
    for (const s of getTargetSlots(def)) if (!validTargets(state, i, s).length) return 'No valid targets';
  }
  if (state.rules.deckOutLoses && onPlayDraws(def) > p.deck.length) return 'That would draw from an empty deck and lose the game';
  return null;
}

/** How many cards a card's own On Play abilities draw for its owner. */
function onPlayDraws(def) {
  let n = 0;
  for (const ab of def.abilities || []) {
    if (ab.trigger === 'onPlay' && ab.effect === 'draw') n += ab.amount == null || ab.amount === '' ? 1 : Number(ab.amount);
  }
  return n;
}

export function playCard(state, db, uid, targets = []) {
  const i = state.active;
  const p = state.players[i];
  const idx = p.hand.findIndex((c) => c.uid === uid);
  if (idx < 0) return 'That card is not in your hand';
  const card = p.hand[idx];
  const def = db.get(card.id);
  const problem = playProblem(state, db, i, card);
  if (problem) return problem;

  const slots = getTargetSlots(def);
  const chosen = {};
  for (let s = 0; s < slots.length; s++) {
    const valid = validTargets(state, i, slots[s]);
    if (!valid.length) {
      chosen[slots[s]] = null; // unit abilities with nothing to hit simply fizzle
      continue;
    }
    if (!valid.includes(targets[s])) return 'Choose a valid target';
    chosen[slots[s]] = targets[s];
  }

  p.energy -= def.cost | 0;
  p.hand.splice(idx, 1);
  if (p.stats) {
    p.stats.played[def.id] = (p.stats.played[def.id] || 0) + 1;
    if (p.stats.playRound[def.id] == null) p.stats.playRound[def.id] = Math.ceil(state.turn / 2);
  }
  const names = slots.map((s) => chosen[s]).filter(Boolean).map((r) => refName(state, db, r));
  log(state, `${p.name} plays ${def.name}${names.length ? ' → ' + names.join(', ') : ''}.`);
  fx(state, { type: 'play', player: i, id: def.id });

  if (def.type === 'unit') {
    const u = makeUnit(state, def, i, card.uid);
    p.board.push(u);
    runAbilities(state, db, def, 'onPlay', { owner: i, sourceUid: u.uid, src: { owner: i, kw: u.kw }, chosen });
    for (const o of p.board) if (o !== u && isAlive(o)) queueTrigger(state, db, o, 'allyPlayed');
  } else {
    runAbilities(state, db, def, 'onPlay', { owner: i, sourceUid: null, src: { owner: i, kw: {} }, chosen });
    p.graveyard.push(def.id);
    for (const o of p.board) if (isAlive(o)) queueTrigger(state, db, o, 'spellCast');
  }
  resolve(state, db);
  return true;
}

function makeUnit(state, def, owner, uid) {
  const kw = {};
  const src = def.keywords || {};
  for (const k in src) if (src[k]) kw[k] = src[k];
  return {
    uid,
    id: def.id,
    owner,
    attack: def.attack | 0,
    health: def.health | 0,
    maxHealth: def.health | 0,
    kw,
    poison: 0,
    doom: 0,
    block: 0,
    stunned: false,
    ready: false,
    attacks: 0,
    destroyed: false,
  };
}

// ---------------------------------------------------------------- combat

export function attack(state, db, uid, target) {
  if (state.phase !== 'main' || state.winner !== null) return 'The game is not in progress';
  const i = state.active;
  const a = state.players[i].board.find((u) => u.uid === uid);
  if (!a) return 'That unit is not yours';
  if (!canAttack(a)) return 'That unit cannot attack right now';
  if (!attackTargets(state, i).includes(target)) {
    const tu = unitFromRef(state, target);
    const isEnemy = target === 'L' + (1 - i) || (tu && tu.owner !== i && isAlive(tu));
    return isEnemy ? 'A unit with Guard must be attacked first' : 'Invalid attack target';
  }
  a.attacks++;
  log(state, `${db.get(a.id).name} attacks ${refName(state, db, target)}.`);
  fx(state, { type: 'attack', from: 'U' + uid, to: target });

  queueTrigger(state, db, a, 'onAttack');
  resolve(state, db);
  if (state.winner !== null || !isAlive(a) || !findUnit(state, uid)) return true;
  const tu = unitFromRef(state, target);
  if (target[0] === 'U' && (!tu || !isAlive(tu))) return true;

  // Both sides deal damage at the same time, based on Attack before the hit.
  // With counterDamage off, every attacker behaves as if it had Ranged.
  const hit = a.attack;
  const back = tu && !a.kw.ranged && state.rules.counterDamage ? tu.attack : 0;
  const backKw = tu ? tu.kw : null;
  dealDamage(state, db, target, hit, { owner: i, kw: a.kw });
  if (back > 0) dealDamage(state, db, 'U' + uid, back, { owner: 1 - i, kw: backKw });
  resolve(state, db);
  return true;
}

// ---------------------------------------------------------------- damage & healing

function loseLife(state, i, n, why) {
  const p = state.players[i];
  p.hp -= n;
  fx(state, { type: 'dmg', ref: 'L' + i, n, poison: why === 'Poison' });
  log(state, `${p.name} loses ${n} Health (${why}).`);
}

function dealDamage(state, db, ref, amount, src) {
  if (!(amount > 0)) return 0;
  const li = leaderIndex(ref);
  if (li >= 0) {
    const L = state.players[li];
    let dmg = amount;
    if (L.block > 0) {
      const b = Math.min(L.block, dmg);
      L.block -= b;
      dmg -= b;
      fx(state, { type: 'block', ref, n: b });
    }
    if (dmg <= 0) {
      log(state, `${L.name}'s Block absorbs the damage.`);
      return 0;
    }
    L.hp -= dmg;
    fx(state, { type: 'dmg', ref, n: dmg });
    log(state, `${L.name} takes ${dmg} damage.`);
    if (src && src.kw) {
      if (src.kw.toxic) L.poison += src.kw.toxic;
      if (src.kw.drain) healLeader(state, src.owner, dmg);
    }
    return dmg;
  }
  const u = unitFromRef(state, ref);
  if (!u || !isAlive(u)) return 0;
  const name = db.get(u.id)?.name;
  if (u.kw.shield) {
    u.kw.shield = false;
    fx(state, { type: 'shield', ref });
    log(state, `${name}'s Shield breaks and absorbs the damage.`);
    return 0;
  }
  let dmg = amount;
  if (u.block > 0) {
    const b = Math.min(u.block, dmg);
    u.block -= b;
    dmg -= b;
    fx(state, { type: 'block', ref, n: b });
  }
  if (dmg <= 0) return 0;
  u.health -= dmg;
  fx(state, { type: 'dmg', ref, n: dmg });
  log(state, `${name} takes ${dmg} damage.`);
  if (src && src.kw) {
    if (src.kw.lethal) u.destroyed = true;
    if (src.kw.toxic) u.poison += src.kw.toxic;
    if (src.kw.drain) healLeader(state, src.owner, dmg);
  }
  if (isAlive(u)) queueTrigger(state, db, u, 'onDamaged');
  return dmg;
}

function healLeader(state, i, n) {
  const p = state.players[i];
  const healed = Math.min(n, p.maxHp - p.hp);
  if (healed > 0) {
    p.hp += healed;
    fx(state, { type: 'heal', ref: 'L' + i, n: healed });
    log(state, `${p.name} heals ${healed}.`);
  }
}

function healUnit(state, db, u, n) {
  const healed = Math.min(n, u.maxHealth - u.health);
  if (healed > 0) {
    u.health += healed;
    fx(state, { type: 'heal', ref: 'U' + u.uid, n: healed });
    log(state, `${db.get(u.id)?.name} heals ${healed}.`);
  }
}

// ---------------------------------------------------------------- abilities

function runAbilities(state, db, def, trigger, ctx) {
  for (const ab of def.abilities || []) {
    if (ab.trigger === trigger) applyEffect(state, db, ab, ctx);
  }
}

function queueTrigger(state, db, u, trigger) {
  const def = db.get(u.id);
  if (!def || !def.abilities || !def.abilities.length) return;
  if (!def.abilities.some((a) => a.trigger === trigger)) return;
  state.queue.push({ uid: u.uid, id: u.id, owner: u.owner, trigger, kw: u.kw });
}

function runQueued(state, db, q) {
  const def = db.get(q.id);
  if (!def) return;
  if (q.trigger !== 'onDeath') {
    const u = findUnit(state, q.uid);
    if (!u || !isAlive(u)) return;
  }
  runAbilities(state, db, def, q.trigger, { owner: q.owner, sourceUid: q.uid, src: { owner: q.owner, kw: q.kw || {} }, chosen: null });
}

/** Remove dead units and run triggered abilities until nothing else happens. */
function resolve(state, db) {
  for (let guard = 0; guard < 1000; guard++) {
    checkWinner(state);
    if (state.winner !== null) {
      state.queue.length = 0;
      return;
    }
    const dead = [];
    for (const k of [state.active, 1 - state.active]) for (const u of state.players[k].board) if (!isAlive(u)) dead.push(u);
    if (dead.length) {
      for (const u of dead) removeDead(state, db, u);
      continue;
    }
    if (state.queue.length) {
      runQueued(state, db, state.queue.shift());
      continue;
    }
    return;
  }
  state.queue.length = 0; // runaway loop protection
}

function removeDead(state, db, u) {
  const p = state.players[u.owner];
  const idx = p.board.indexOf(u);
  if (idx >= 0) p.board.splice(idx, 1);
  const def = db.get(u.id);
  if (def && def.collectible !== false) p.graveyard.push(u.id);
  fx(state, { type: 'death', ref: 'U' + u.uid });
  log(state, `${def?.name || u.id} dies.`);
  queueTrigger(state, db, u, 'onDeath');
}

function checkWinner(state) {
  if (state.winner !== null) return;
  const d0 = state.players[0].hp <= 0;
  const d1 = state.players[1].hp <= 0;
  if (!d0 && !d1) return;
  state.winner = d0 && d1 ? 'draw' : d0 ? 1 : 0;
  state.phase = 'over';
  log(state, state.winner === 'draw' ? 'Both leaders fall. Draw!' : `${state.players[state.winner].name} wins!`);
}

function resolveTargets(state, target, ctx) {
  const i = ctx.owner;
  const me = state.players[i];
  const opp = state.players[1 - i];
  const src = ctx.sourceUid;
  const t = TARGETS[target];
  if (!t) return [];
  if (t.chosen) {
    if (ctx.chosen && target in ctx.chosen) {
      const ref = ctx.chosen[target];
      if (!ref) return [];
      if (ref[0] === 'U') {
        const u = unitFromRef(state, ref);
        return u && isAlive(u) ? [ref] : [];
      }
      return [ref];
    }
    // Chosen targets on non-On-Play triggers are picked at random.
    const opts = validTargets(state, i, target, src);
    return opts.length ? [opts[randInt(state, opts.length)]] : [];
  }
  const units = (p, excludeSelf) => {
    const out = [];
    for (const u of p.board) if (isAlive(u) && !(excludeSelf && u.uid === src)) out.push('U' + u.uid);
    return out;
  };
  const pick = (arr) => (arr.length ? [arr[randInt(state, arr.length)]] : []);
  switch (target) {
    case 'self': {
      const u = src != null ? findUnit(state, src) : null;
      return u && isAlive(u) ? ['U' + src] : [];
    }
    case 'ownLeader': return ['L' + i];
    case 'enemyLeader': return ['L' + (1 - i)];
    case 'allEnemyUnits': return units(opp);
    case 'allEnemies': return [...units(opp), 'L' + (1 - i)];
    case 'allAllyUnits': return units(me);
    case 'otherAllyUnits': return units(me, true);
    case 'allUnits': return [...units(me), ...units(opp)];
    case 'allOtherUnits': return [...units(me, true), ...units(opp)];
    case 'randomEnemyUnit': return pick(units(opp));
    case 'randomEnemy': return pick([...units(opp), 'L' + (1 - i)]);
    case 'randomAllyUnit': return pick(units(me));
    case 'randomOtherAllyUnit': return pick(units(me, true));
  }
  return [];
}

function applyEffect(state, db, ab, ctx) {
  const r = state.rules;
  const p = state.players[ctx.owner];
  const n = ab.amount == null || ab.amount === '' ? 1 : Number(ab.amount);
  switch (ab.effect) {
    case 'draw':
      drawCards(state, db, ctx.owner, n);
      return;
    case 'gainEnergy':
      p.energy += n;
      log(state, `${p.name} gains ${n} Energy.`);
      return;
    case 'gainMaxEnergy':
      p.maxEnergy = Math.min(r.maxEnergy, p.maxEnergy + n);
      log(state, `${p.name} gains ${n} max Energy.`);
      return;
    case 'summon': {
      const d = db.get(ab.cardId);
      if (!d || d.type !== 'unit') return;
      for (let k = 0; k < n; k++) {
        if (p.board.filter(isAlive).length >= r.maxBoardSize) break;
        const u = makeUnit(state, d, ctx.owner, state.nextUid++);
        p.board.push(u);
        fx(state, { type: 'summon', ref: 'U' + u.uid });
        log(state, `${d.name} is summoned for ${p.name}.`);
      }
      return;
    }
  }
  for (const ref of resolveTargets(state, ab.target, ctx)) applyToTarget(state, db, ab, ref, ctx, n);
}

function applyToTarget(state, db, ab, ref, ctx, n) {
  const li = leaderIndex(ref);
  const L = li >= 0 ? state.players[li] : null;
  const u = L ? null : unitFromRef(state, ref);
  if (!L && (!u || !isAlive(u))) return;
  const name = L ? L.name : db.get(u.id)?.name;
  switch (ab.effect) {
    case 'damage':
      dealDamage(state, db, ref, n, ctx.src);
      break;
    case 'heal':
      if (L) healLeader(state, li, n);
      else healUnit(state, db, u, n);
      break;
    case 'block':
      if (L) L.block += n;
      else u.block += n;
      fx(state, { type: 'gainBlock', ref, n });
      log(state, `${name} gains ${n} Block.`);
      break;
    case 'poison':
      if (L) L.poison += n;
      else u.poison += n;
      fx(state, { type: 'poison', ref, n });
      log(state, `${name} gets ${n} Poison.`);
      break;
    case 'doom':
      if (!u) break;
      u.doom = u.doom > 0 ? Math.min(u.doom, n) : n;
      fx(state, { type: 'status', ref, text: 'Doom ' + u.doom });
      log(state, `${name} is Doomed (${u.doom}).`);
      break;
    case 'stun':
      if (!u) break;
      u.stunned = true;
      fx(state, { type: 'status', ref, text: 'Stunned' });
      log(state, `${name} is Stunned.`);
      break;
    case 'buff': {
      if (!u) break;
      const a = Number(ab.attack) || 0;
      const h = Number(ab.health) || 0;
      u.attack = Math.max(0, u.attack + a);
      u.health += h;
      u.maxHealth = Math.max(0, u.maxHealth + h);
      fx(state, { type: 'buff', ref, a, h });
      log(state, `${name} gets ${a >= 0 ? '+' : ''}${a}/${h >= 0 ? '+' : ''}${h}.`);
      break;
    }
    case 'grant': {
      if (!u || !ab.keyword || !KEYWORDS[ab.keyword]) break;
      u.kw[ab.keyword] = KEYWORDS[ab.keyword].valued ? (u.kw[ab.keyword] || 0) + n : true;
      fx(state, { type: 'status', ref, text: KEYWORDS[ab.keyword].name });
      log(state, `${name} gains ${KEYWORDS[ab.keyword].name}.`);
      break;
    }
    case 'destroy':
      if (!u) break;
      u.destroyed = true;
      log(state, `${name} is destroyed by an effect.`);
      break;
    case 'bounce': {
      if (!u) break;
      const owner = state.players[u.owner];
      owner.board.splice(owner.board.indexOf(u), 1);
      const def = db.get(u.id);
      if (def && def.collectible !== false && owner.hand.length < state.rules.maxHandSize) {
        owner.hand.push({ uid: state.nextUid++, id: u.id, revealed: true });
        log(state, `${name} returns to ${owner.name}'s hand.`);
      } else {
        log(state, `${name} is removed from the board.`);
      }
      break;
    }
    case 'cleanse':
      if (L) L.poison = 0;
      else {
        u.poison = 0;
        u.doom = 0;
        u.stunned = false;
      }
      log(state, `${name} is cleansed.`);
      break;
  }
}

// ---------------------------------------------------------------- AI / simulator support

/** All legal actions for the active player. Duplicate cards in hand are only listed once. */
export function legalActions(state, db) {
  const acts = [];
  if (state.phase !== 'main' || state.winner !== null) return acts;
  const i = state.active;
  const p = state.players[i];
  const seen = new Set();
  for (const c of p.hand) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    if (playProblem(state, db, i, c)) continue;
    const slots = getTargetSlots(db.get(c.id));
    let combos = [[]];
    for (const s of slots) {
      const valid = validTargets(state, i, s);
      const opts = valid.length ? valid : [null];
      const next = [];
      for (const combo of combos) for (const t of opts) next.push([...combo, t]);
      combos = next;
    }
    for (const targets of combos) acts.push({ type: 'play', uid: c.uid, targets });
  }
  const tg = attackTargets(state, i);
  for (const u of p.board) {
    if (!canAttack(u)) continue;
    for (const t of tg) acts.push({ type: 'attack', uid: u.uid, target: t });
  }
  acts.push({ type: 'end' });
  return acts;
}

export function applyAction(state, db, a) {
  switch (a.type) {
    case 'play': return playCard(state, db, a.uid, a.targets || []);
    case 'attack': return attack(state, db, a.uid, a.target);
    case 'end': return endTurn(state, db);
    case 'mulligan': return mulligan(state, db, a.player, a.uids || []);
  }
  return 'Unknown action';
}

/** Fast copy used by the AI to try out moves. Logging, effects and stats are switched off. */
export function cloneState(s) {
  return {
    ...s,
    log: [],
    fx: [],
    queue: s.queue.slice(),
    quiet: true,
    players: s.players.map((p) => ({
      ...p,
      deck: p.deck.slice(),
      hand: p.hand.slice(),
      graveyard: p.graveyard.slice(),
      board: p.board.map((u) => ({ ...u, kw: { ...u.kw } })),
      stats: null,
    })),
  };
}

// ---------------------------------------------------------------- sandbox / dev tools

export function devGiveCard(state, db, i, id) {
  const p = state.players[i];
  if (!db.has(id)) return 'Unknown card';
  if (p.hand.length >= state.rules.maxHandSize) return 'Hand is full';
  p.hand.push({ uid: state.nextUid++, id });
  log(state, `[dev] ${db.get(id).name} added to ${p.name}'s hand.`);
  return true;
}

export function devSet(state, i, patch) {
  Object.assign(state.players[i], patch);
  log(state, `[dev] ${state.players[i].name}: ${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  return true;
}

export function devDraw(state, db, i) {
  drawCards(state, db, i, 1);
  return true;
}
