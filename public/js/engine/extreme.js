// Extreme computer opponent.
//
// Each time it has to plan, it:
//   1. Makes a copy of the game where everything it can't see is reshuffled: its own deck
//      order, and which of the opponent's remaining cards are in their hand. It knows the
//      opponent's deck list and every card that has been played, like a player who has seen
//      the deck before, but never the real hand or the order of either deck.
//   2. Looks for lethal: any order of plays and attacks that wins this turn.
//   3. Searches whole-turn plans (orders of plays and attacks), merging orders that lead to
//      the same position and keeping the most promising lines at each step (a beam search).
//   4. For the best few end-of-turn positions, imagines the opponent's reply: it deals them
//      several possible hands, lets the Normal AI play their turn, and scores what's left.
//   5. Plays the plan with the best average outcome, one action at a time. If something it
//      couldn't predict happens (a card is drawn, a random target is picked), it plans again.
//
// All of its randomness comes from its own seeded generator, and in the simulator its effort
// is capped by counts (not seconds), so the same seed always gives the same game.

import { legalActions, applyAction, cloneState, endTurn, mulligan, canAttack, unitFromRef } from './engine.js';
import { evaluate, chooseAction as greedyAction, aiMulligan } from './ai.js';
import { EXTREME_WEIGHTS } from './extreme-weights.js';
import { nextRandom, shuffle, randomSeed } from './rng.js';

/**
 * How hard Extreme thinks.
 *  beam:        lines kept at each step of the turn search
 *  maxNodes:    positions examined in the turn search
 *  lethalNodes: positions examined when looking for lethal
 *  candidates:  end-of-turn positions whose opponent reply gets simulated
 *  samples:     possible opponent hands tried per candidate
 *  horizon:     turns simulated after ours (1 = the opponent's reply; 3 = reply, our next turn, their next)
 *  timeMs:      stop sampling after this long (0 = no time limit; used for live play only)
 *  model:       who plays the imagined turns: 'normal' = the Normal AI, 'tuned' = the same greedy
 *               player using Extreme's own weights
 *  mull:        'cost' = Normal's rule (send back cards costing 4+); 'sim' = try every choice
 *               and play the opening turns out mullSamples times, mullTurns turns deep
 */
export const BUDGETS = {
  sim: { beam: 24, maxNodes: 1500, lethalNodes: 3000, candidates: 6, samples: 6, horizon: 1, timeMs: 0, model: 'normal', mull: 'sim', mullSamples: 12, mullTurns: 6 },
  live: { beam: 64, maxNodes: 8000, lethalNodes: 30000, candidates: 12, samples: 32, horizon: 1, timeMs: 1500, model: 'normal', mull: 'sim', mullSamples: 24, mullTurns: 6 },
};

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const seedFrom = (rng) => (nextRandom(rng) * 4294967296) >>> 0;

/**
 * A copy of the game as `me` might imagine it: my deck order and the opponent's hidden hand
 * are resampled from what I can't see. Cards everyone knows about (`revealed`) stay put.
 */
export function determinize(state, me, rng) {
  const s = cloneState(state);
  // Sort before shuffling so the result can't depend on the real order or the real hand.
  const byUid = (x, y) => x.uid - y.uid;
  shuffle(rng, s.players[me].deck.sort(byUid));
  const o = s.players[1 - me];
  const known = [];
  const pool = o.deck.slice();
  for (const c of o.hand) (c.revealed ? known : pool).push(c);
  shuffle(rng, pool.sort(byUid));
  const n = o.hand.length - known.length;
  o.hand = known.concat(pool.slice(0, n));
  o.deck = pool.slice(n);
  s.rng = seedFrom(rng);
  return s;
}

/**
 * A short string that is equal for two positions that play the same from here, as far as the
 * player to move can tell. Unit order and hidden cards are ignored.
 */
export function stateKey(s) {
  let k = s.active + '|' + s.turn + '|';
  for (let i = 0; i < 2; i++) {
    const p = s.players[i];
    k += `${p.hp},${p.block},${p.poison},${p.energy},${p.maxEnergy},${p.deck.length},${p.hand.length},${p.fatigue}:`;
    if (i === s.active) k += p.hand.map((c) => c.id).sort().join(',');
    const units = [];
    for (const u of p.board) {
      let uk = `${u.id}.${u.attack}.${u.health}.${u.maxHealth}.${u.poison}.${u.doom}.${u.block}.${u.stunned ? 1 : 0}.${u.ready ? 1 : 0}.${u.attacks}.${u.destroyed ? 1 : 0}`;
      for (const kw in u.kw) if (u.kw[kw]) uk += kw[0] + u.kw[kw];
      units.push(uk);
    }
    k += '[' + units.sort().join(';') + ']';
  }
  return k;
}

const sameAction = (a, b) =>
  a.type === b.type &&
  a.uid === b.uid &&
  a.target === b.target &&
  (a.targets || []).join() === (b.targets || []).join();

// ------------------------------------------------------------------ lethal

const BURN_TARGETS = new Set(['enemy', 'any', 'enemyLeader', 'allEnemies', 'randomEnemy']);

/** A generous guess at the most damage `me` could deal this turn; false means "surely not lethal". */
function lethalPossible(s, db, me) {
  const p = s.players[me];
  const o = s.players[1 - me];
  let pot = 0;
  for (const u of p.board) if (canAttack(u)) pot += u.attack;
  for (const c of p.hand) {
    const def = db.get(c.id);
    if (!def) continue;
    if (def.type === 'unit' && def.keywords?.swift) pot += def.attack | 0;
    for (const ab of def.abilities || []) {
      if (ab.effect === 'damage' && BURN_TARGETS.has(ab.target)) pot += Number(ab.amount) || 1;
      // Anything that adds Attack, Swift, Energy or bodies could chain into more damage.
      if (ab.effect === 'buff' || ab.effect === 'grant' || ab.effect === 'gainEnergy' || ab.effect === 'summon') return true;
    }
  }
  return pot >= o.hp + o.block;
}

/** Depth-first search for a sequence that wins this turn. Returns the actions, or null. */
function findLethal(root, db, me, cap, rng) {
  if (!lethalPossible(root, db, me)) return null;
  const face = 'L' + (1 - me);
  const seen = new Set();
  let nodes = 0;
  const useful = (s, a) => {
    if (a.type === 'play') return true;
    if (a.type !== 'attack') return false;
    if (a.target === face) return true;
    const t = unitFromRef(s, a.target);
    return !!(t && t.kw.guard); // only Guards stand between us and the leader
  };
  const dfs = (s, line) => {
    const acts = legalActions(s, db);
    // Hit the leader first; it finds most lethals in a handful of steps.
    acts.sort((x, y) => (y.target === face) - (x.target === face));
    for (const a of acts) {
      if (!useful(s, a)) continue;
      if (++nodes > cap) return null;
      const c = cloneState(s);
      c.rng = seedFrom(rng);
      if (applyAction(c, db, a) !== true) continue;
      if (c.winner === me) return line.concat([a]);
      if (c.winner !== null) continue;
      const k = stateKey(c);
      if (seen.has(k)) continue;
      seen.add(k);
      const r = dfs(c, line.concat([a]));
      if (r || nodes > cap) return r;
    }
    return null;
  };
  return dfs(root, []);
}

// ------------------------------------------------------------------ whole-turn search

/**
 * Beam search over this turn's actions. Returns { win } if some line wins outright, otherwise
 * { cands }: every distinct position reachable this turn with the line that gets there.
 */
function searchTurn(root, db, me, W, B, rng) {
  const rootKey = stateKey(root);
  const seen = new Set([rootKey]);
  const start = { s: root, line: [], keys: [], score: evaluate(root, db, me, W) };
  const cands = [start];
  let frontier = [start];
  let nodes = 0;
  while (frontier.length && nodes < B.maxNodes) {
    const next = [];
    for (const node of frontier) {
      const acts = legalActions(node.s, db);
      for (const a of acts) {
        if (a.type === 'end') continue;
        const c = cloneState(node.s);
        c.rng = seedFrom(rng); // random outcomes are sampled, never the real ones
        if (applyAction(c, db, a) !== true) continue;
        nodes++;
        const line = node.line.concat([a]);
        if (c.winner === me) return { win: line };
        if (c.winner !== null) continue;
        const key = stateKey(c);
        if (seen.has(key)) continue;
        seen.add(key);
        const child = { s: c, line, keys: node.keys.concat([key]), score: evaluate(c, db, me, W) };
        cands.push(child);
        // After drawing a card we don't know what we'd get, so stop and plan again once we do.
        if (c.players[me].deck.length === node.s.players[me].deck.length) next.push(child);
      }
      if (nodes >= B.maxNodes) break;
    }
    next.sort((x, y) => y.score - x.score);
    frontier = next.slice(0, B.beam);
  }
  return { cands };
}

/** Let a greedy player (see `model` in BUDGETS) play on from the end of our turn for `horizon` turns. */
function playOut(s, db, horizon, weights) {
  let ends = 0;
  let steps = 0;
  while (s.winner === null && steps++ < 400) {
    const a = greedyAction(s, db, weights ? { weights } : undefined);
    const r = applyAction(s, db, a);
    if (a.type === 'end' || r !== true) {
      if (a.type !== 'end') endTurn(s, db);
      if (++ends >= horizon) return;
    }
  }
}

/** Average score of a candidate over the sampled opponent hands. */
function replyScores(cands, db, me, W, B, rng, deadline) {
  const seeds = [];
  for (let k = 0; k < B.samples; k++) seeds.push(seedFrom(rng));
  const sums = new Array(cands.length).fill(0);
  let done = 0;
  for (let k = 0; k < seeds.length; k++) {
    for (let c = 0; c < cands.length; c++) {
      // Same seed for every candidate: they all face the same imagined hands, which makes
      // the comparison between them much less noisy.
      const s = determinize(cands[c].s, me, { rng: seeds[k] });
      endTurn(s, db);
      playOut(s, db, B.horizon, B.model === 'tuned' ? W : null);
      sums[c] += evaluate(s, db, me, W);
    }
    done++;
    if (deadline && now() > deadline) break;
  }
  return sums.map((x) => x / done);
}

/**
 * Try every set of cards to send back (duplicates merged), play the opening turns out with the
 * Normal AI in several imagined games, and keep the set whose games went best on average.
 */
function simulatedMulligan(state, db, i, W, B, rng) {
  const hand = state.players[i].hand;
  const choices = new Map();
  for (let mask = 0; mask < 1 << hand.length; mask++) {
    const back = hand.filter((_, k) => mask & (1 << k));
    const key = back.map((c) => c.id).sort().join();
    if (!choices.has(key)) choices.set(key, back.map((c) => c.uid));
  }
  const seeds = Array.from({ length: B.mullSamples }, () => seedFrom(rng));
  let best = [];
  let bestScore = -Infinity;
  for (const uids of choices.values()) {
    let sum = 0;
    for (const seed of seeds) {
      const s = determinize(state, i, { rng: seed });
      mulligan(s, db, i, uids);
      if (!s.players[1 - i].mulliganDone) mulligan(s, db, 1 - i, aiMulligan(s, db, 1 - i));
      playOut(s, db, B.mullTurns, B.model === 'tuned' ? W : null);
      sum += evaluate(s, db, i, W);
    }
    if (sum > bestScore) {
      bestScore = sum;
      best = uids;
    }
  }
  return best;
}

// ------------------------------------------------------------------ the player

/**
 * opts.seed:    seed for all of its random choices (defaults to a random one)
 * opts.budget:  'sim', 'live', or an object overriding fields of BUDGETS.sim
 * opts.weights: evaluation weights (defaults to EXTREME_WEIGHTS)
 */
export function createExtreme(opts = {}) {
  const B = typeof opts.budget === 'string' || !opts.budget ? { ...BUDGETS[opts.budget || 'sim'] } : { ...BUDGETS.sim, ...opts.budget };
  const W = opts.weights || EXTREME_WEIGHTS;
  const rng = { rng: (opts.seed ?? randomSeed()) >>> 0 };
  let plan = null; // { line, keys, idx }
  const stats = { plans: 0, lethals: 0, ms: 0 };

  function makePlan(state, db) {
    const me = state.active;
    const t0 = now();
    const deadline = B.timeMs ? t0 + B.timeMs : 0;
    stats.plans++;
    const root = determinize(state, me, rng);
    const lethal = findLethal(root, db, me, B.lethalNodes, rng);
    if (lethal) {
      stats.lethals++;
      return { line: lethal, keys: null, idx: 0 };
    }
    const r = searchTurn(root, db, me, W, B, rng);
    if (r.win) return { line: r.win, keys: null, idx: 0 };
    const top = r.cands.sort((x, y) => y.score - x.score).slice(0, B.candidates);
    let best = top[0];
    if (top.length > 1 && B.samples > 0) {
      const scores = replyScores(top, db, me, W, B, rng, deadline);
      let bi = 0;
      for (let k = 1; k < top.length; k++) if (scores[k] > scores[bi]) bi = k;
      best = top[bi];
    }
    stats.ms += now() - t0;
    return { line: best.line, keys: best.keys, idx: 0 };
  }

  function nextFromPlan(state, db) {
    if (!plan) return null;
    if (plan.idx > 0) {
      // Only keep going if the game looks exactly like we predicted.
      if (!plan.keys || plan.keys[plan.idx - 1] !== stateKey(state)) return null;
    }
    if (plan.idx >= plan.line.length) return { type: 'end' };
    const a = plan.line[plan.idx];
    if (!legalActions(state, db).some((b) => sameAction(a, b))) return null;
    plan.idx++;
    return a;
  }

  return {
    level: 'extreme',
    stats,
    mulligan(state, db, i) {
      return B.mull === 'sim' ? simulatedMulligan(state, db, i, W, B, rng) : aiMulligan(state, db, i);
    },
    chooseAction(state, db) {
      const acts = legalActions(state, db);
      if (acts.length <= 1) {
        plan = null;
        return { type: 'end' };
      }
      let a = nextFromPlan(state, db);
      if (!a) {
        plan = makePlan(state, db);
        a = nextFromPlan(state, db) || { type: 'end' };
      }
      if (a.type === 'end') plan = null;
      return a;
    },
  };
}
