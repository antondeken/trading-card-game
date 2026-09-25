// Computer opponent building blocks. The greedy player tries every legal action on a copy of
// the game, scores the result with a board evaluation, and takes the best one (one step at a
// time) until ending the turn scores best. Simple, fast enough for thousands of simulated
// games, and it plays every card "honestly", which is what we want for balance testing.
//
// The evaluation is driven by a table of weights. Normal plays with NORMAL_WEIGHTS; Extreme
// (extreme.js) uses its own tuned table. See players.js for the difficulty levels.

import { legalActions, applyAction, cloneState, isAlive } from './engine.js';

/** The numbers behind Normal's board evaluation. Changing these changes the balance simulator. */
export const NORMAL_WEIGHTS = Object.freeze({
  // units
  unitBase: 1,
  atk: 1.4,
  hp: 1,
  guardBase: 1,
  guardHpCap: 8,
  guardHp: 0.15,
  shieldBase: 1,
  shieldAtk: 0.6,
  toxicBase: 1,
  toxic: 0.8,
  drainAtk: 0.6,
  lethal: 2.5,
  rangedAtk: 0.5,
  engineTrigger: 2.5, // per Turn Start/End, Ally Played, Spell Cast, On Attack, When Damaged ability
  deathTrigger: 1.5, // per On Death ability
  unitBlock: 0.3,
  stunAtk: 0.5,
  poisonDeadMult: 0.25, // unit will die to its Poison
  poisonUnit: 1,
  doom1: 0.1,
  doom2: 0.45,
  doom3: 0.7,
  // leaders and resources
  leaderDead: -500,
  leaderSqrt: 7,
  leaderLin: 0.4,
  leaderPoison: 0.7,
  leaderBlock: 0.35,
  handCard: 2,
  maxEnergy: 1.2,
  emptyDeck: 4,
  // "can the other side kill this leader with what is already on the board?"
  guardThreat: 0.8,
  threatMargin: 3,
  lethalThreatActive: 30,
  lethalThreatIdle: 10,
  nearThreatActive: 8,
  nearThreatIdle: 3,
  win: 1e6,
});

const ENGINE_TRIGGERS = new Set(['turnStart', 'turnEnd', 'allyPlayed', 'spellCast', 'onAttack', 'onDamaged']);
const triggerCache = new WeakMap();

/** [engine triggers, On Death triggers] printed on a card. */
function triggerCounts(def) {
  let c = triggerCache.get(def);
  if (c) return c;
  c = [0, 0];
  for (const ab of def.abilities || []) {
    if (ENGINE_TRIGGERS.has(ab.trigger)) c[0]++;
    else if (ab.trigger === 'onDeath') c[1]++;
  }
  triggerCache.set(def, c);
  return c;
}

export function unitValue(u, def, W = NORMAL_WEIGHTS) {
  if (!isAlive(u)) return 0;
  const atk = u.attack;
  const hp = u.health;
  const kw = u.kw;
  let v = W.unitBase + atk * W.atk + hp * W.hp;
  if (kw.guard) v += W.guardBase + Math.min(hp, W.guardHpCap) * W.guardHp;
  if (kw.shield) v += W.shieldBase + atk * W.shieldAtk;
  if (kw.toxic) v += W.toxicBase + kw.toxic * W.toxic;
  if (kw.drain) v += atk * W.drainAtk;
  if (kw.lethal) v += W.lethal;
  if (kw.ranged) v += atk * W.rangedAtk;
  if (def) {
    const [eng, death] = triggerCounts(def);
    if (eng || death) v += eng * W.engineTrigger + death * W.deathTrigger;
    if (W.cards) v += W.cards[def.id]?.board || 0;
  }
  v += u.block * W.unitBlock;
  if (u.stunned) v -= atk * W.stunAtk;
  if (u.poison > 0) {
    const expected = (u.poison * (u.poison + 1)) / 2;
    v = expected >= hp ? v * W.poisonDeadMult : v - expected * W.poisonUnit;
  }
  if (u.doom > 0) v *= u.doom === 1 ? W.doom1 : u.doom === 2 ? W.doom2 : W.doom3;
  return v;
}

function leaderValue(hp, W) {
  return hp <= 0 ? W.leaderDead : W.leaderSqrt * Math.sqrt(hp) + W.leaderLin * hp;
}

function sideValue(s, db, i, W) {
  const p = s.players[i];
  const o = s.players[1 - i];
  const poisonExpected = (p.poison * (p.poison + 1)) / 2;
  let v = leaderValue(p.hp - poisonExpected * W.leaderPoison, W) + p.block * W.leaderBlock;
  let guardHp = 0;
  for (const u of p.board) {
    v += unitValue(u, db.get(u.id), W);
    if (u.kw.guard && isAlive(u)) guardHp += u.health;
  }
  v += Math.min(p.hand.length, s.rules.maxHandSize) * W.handCard;
  if (W.cards) for (const c of p.hand) v += W.cards[c.id]?.hand || 0;
  v += p.maxEnergy * W.maxEnergy;
  if (!p.deck.length) v -= W.emptyDeck;

  // How close is the other side to killing this leader with what is already on the board?
  let threat = 0;
  for (const u of o.board) if (isAlive(u) && !u.stunned) threat += u.attack;
  threat -= guardHp * W.guardThreat;
  const effectiveHp = p.hp + p.block - p.poison;
  if (threat >= effectiveHp) v -= i === s.active ? W.lethalThreatActive : W.lethalThreatIdle;
  else if (threat >= effectiveHp - W.threatMargin) v -= i === s.active ? W.nearThreatActive : W.nearThreatIdle;
  return v;
}

export function evaluate(s, db, me, W = NORMAL_WEIGHTS) {
  if (s.winner === me) return W.win;
  if (s.winner === 1 - me) return -W.win;
  if (s.winner === 'draw') return 0;
  return sideValue(s, db, me, W) - sideValue(s, db, 1 - me, W);
}

function gainsEnergy(db, s, a) {
  if (a.type !== 'play') return false;
  const c = s.players[s.active].hand.find((h) => h.uid === a.uid);
  const def = c && db.get(c.id);
  return !!def && (def.abilities || []).some((ab) => ab.effect === 'gainEnergy');
}

function tryAction(state, db, a, salt) {
  const s = cloneState(state);
  s.rng = (state.rng ^ 0x5bd1e995 ^ salt) >>> 0; // don't peek at the real random outcomes
  const ok = applyAction(s, db, a);
  return ok === true ? s : null;
}

function bestFollowUp(state, db, me, W) {
  let best = evaluate(state, db, me, W);
  const acts = legalActions(state, db);
  for (let k = 0; k < acts.length; k++) {
    if (acts[k].type === 'end') continue;
    const s = tryAction(state, db, acts[k], k + 7919);
    if (s) best = Math.max(best, evaluate(s, db, me, W));
  }
  return best;
}

/**
 * Greedy one-step player: pick the next action for the active player.
 * opts.noise:   random jitter added to scores (0 = best play)
 * opts.rand:    random source for the jitter (defaults to Math.random)
 * opts.weights: evaluation weights (defaults to NORMAL_WEIGHTS)
 * opts.bonus:   optional (before, after, action) => extra score, used to give Easy its habits
 */
export function chooseAction(state, db, opts = {}) {
  const me = state.active;
  const acts = legalActions(state, db);
  if (acts.length <= 1) return { type: 'end' };
  const noise = opts.noise || 0;
  const rand = opts.rand || Math.random;
  const W = opts.weights || NORMAL_WEIGHTS;
  let best = { type: 'end' };
  let bestScore = evaluate(state, db, me, W) + 0.05;
  for (let k = 0; k < acts.length; k++) {
    const a = acts[k];
    if (a.type === 'end') continue;
    const s = tryAction(state, db, a, k);
    if (!s) continue;
    if (s.winner === me) return a;
    let score = evaluate(s, db, me, W);
    if (gainsEnergy(db, state, a)) score = Math.max(score, bestFollowUp(s, db, me, W));
    if (opts.bonus) score += opts.bonus(state, s, a);
    if (noise) score += noise * (rand() - 0.5);
    if (score > bestScore) {
      bestScore = score;
      best = a;
    }
  }
  return best;
}

/** Normal's mulligan: send back anything costing 4 or more. */
export function aiMulligan(state, db, i) {
  return state.players[i].hand.filter((c) => (db.get(c.id)?.cost ?? 0) >= 4).map((c) => c.uid);
}
