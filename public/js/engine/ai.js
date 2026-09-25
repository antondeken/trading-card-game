// Computer opponent. It tries every legal action on a copy of the game, scores the result
// with a board evaluation, and takes the best one (one step at a time) until ending the turn
// scores best. Simple, fast enough for thousands of simulated games, and it plays every card
// "honestly", which is what we want for balance testing.

import { legalActions, applyAction, cloneState, isAlive } from './engine.js';

const ENGINE_TRIGGERS = new Set(['turnStart', 'turnEnd', 'allyPlayed', 'spellCast', 'onAttack', 'onDamaged']);
const bonusCache = new WeakMap();

function abilityBonus(def) {
  let v = bonusCache.get(def);
  if (v !== undefined) return v;
  v = 0;
  for (const ab of def.abilities || []) {
    if (ENGINE_TRIGGERS.has(ab.trigger)) v += 2.5;
    else if (ab.trigger === 'onDeath') v += 1.5;
  }
  bonusCache.set(def, v);
  return v;
}

export function unitValue(u, def) {
  if (!isAlive(u)) return 0;
  const atk = u.attack;
  const hp = u.health;
  const kw = u.kw;
  let v = 1 + atk * 1.4 + hp;
  if (kw.guard) v += 1 + Math.min(hp, 8) * 0.15;
  if (kw.shield) v += 1 + atk * 0.6;
  if (kw.toxic) v += 1 + kw.toxic * 0.8;
  if (kw.drain) v += atk * 0.6;
  if (kw.lethal) v += 2.5;
  if (kw.ranged) v += atk * 0.5;
  if (def) v += abilityBonus(def);
  v += u.block * 0.3;
  if (u.stunned) v -= atk * 0.5;
  if (u.poison > 0) {
    const expected = (u.poison * (u.poison + 1)) / 2;
    v = expected >= hp ? v * 0.25 : v - expected;
  }
  if (u.doom > 0) v *= u.doom === 1 ? 0.1 : u.doom === 2 ? 0.45 : 0.7;
  return v;
}

function leaderValue(hp) {
  return hp <= 0 ? -500 : 7 * Math.sqrt(hp) + 0.4 * hp;
}

function sideValue(s, db, i) {
  const p = s.players[i];
  const o = s.players[1 - i];
  const poisonExpected = (p.poison * (p.poison + 1)) / 2;
  let v = leaderValue(p.hp - poisonExpected * 0.7) + p.block * 0.35;
  let guardHp = 0;
  for (const u of p.board) {
    v += unitValue(u, db.get(u.id));
    if (u.kw.guard && isAlive(u)) guardHp += u.health;
  }
  v += Math.min(p.hand.length, s.rules.maxHandSize) * 2;
  v += p.maxEnergy * 1.2;
  if (!p.deck.length) v -= 4;

  // How close is the other side to killing this leader with what is already on the board?
  let threat = 0;
  for (const u of o.board) if (isAlive(u) && !u.stunned) threat += u.attack;
  threat -= guardHp * 0.8;
  const effectiveHp = p.hp + p.block - p.poison;
  if (threat >= effectiveHp) v -= i === s.active ? 30 : 10;
  else if (threat >= effectiveHp - 3) v -= i === s.active ? 8 : 3;
  return v;
}

export function evaluate(s, db, me) {
  if (s.winner === me) return 1e6;
  if (s.winner === 1 - me) return -1e6;
  if (s.winner === 'draw') return 0;
  return sideValue(s, db, me) - sideValue(s, db, 1 - me);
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

function bestFollowUp(state, db, me) {
  let best = evaluate(state, db, me);
  const acts = legalActions(state, db);
  for (let k = 0; k < acts.length; k++) {
    if (acts[k].type === 'end') continue;
    const s = tryAction(state, db, acts[k], k + 7919);
    if (s) best = Math.max(best, evaluate(s, db, me));
  }
  return best;
}

/**
 * Pick the next action for the active player.
 * opts.noise: random jitter added to scores (0 = best play, ~4 = sloppy "easy" AI)
 * opts.rand:  random source for the jitter (defaults to Math.random)
 */
export function chooseAction(state, db, opts = {}) {
  const me = state.active;
  const acts = legalActions(state, db);
  if (acts.length <= 1) return { type: 'end' };
  const noise = opts.noise || 0;
  const rand = opts.rand || Math.random;
  let best = { type: 'end' };
  let bestScore = evaluate(state, db, me) + 0.05;
  for (let k = 0; k < acts.length; k++) {
    const a = acts[k];
    if (a.type === 'end') continue;
    const s = tryAction(state, db, a, k);
    if (!s) continue;
    if (s.winner === me) return a;
    let score = evaluate(s, db, me);
    if (gainsEnergy(db, state, a)) score = Math.max(score, bestFollowUp(s, db, me));
    if (noise) score += noise * (rand() - 0.5);
    if (score > bestScore) {
      bestScore = score;
      best = a;
    }
  }
  return best;
}

/** Cards the AI sends back during the mulligan: anything costing 4 or more. */
export function aiMulligan(state, db, i) {
  return state.players[i].hand.filter((c) => (db.get(c.id)?.cost ?? 0) >= 4).map((c) => c.uid);
}

export const AI_LEVELS = {
  normal: { label: 'Normal', noise: 0 },
  easy: { label: 'Easy', noise: 6 },
};
