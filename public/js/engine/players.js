// Difficulty levels. Every computer-controlled seat gets its own player object from createAi(),
// which keeps whatever that level needs between moves (its random numbers, Extreme's plan for
// the rest of the turn). All levels have the same two methods:
//   mulligan(state, db, i)   -> uids of the cards to send back
//   chooseAction(state, db)  -> the next action for the active player
//
// A level can be written as a "spec" string with settings, e.g. 'extreme:samples=12,horizon=3'
// or 'easy:noise=10'. The arena and simulator tools pass these through.

import { legalActions } from './engine.js';
import { chooseAction, aiMulligan, NORMAL_WEIGHTS } from './ai.js';
import { createExtreme, BUDGETS } from './extreme.js';
import { EXTREME_WEIGHTS } from './extreme-weights.js';
import { nextRandom, randomSeed } from './rng.js';

export const AI_LEVELS = {
  easy: { label: 'Easy', desc: 'Makes beginner mistakes.' },
  normal: { label: 'Normal', desc: 'Looks one action ahead. The balance simulator default.' },
  extreme: { label: 'Extreme', desc: 'Plans its whole turn and thinks about your reply. Slower.', slow: true },
};

/**
 * 'extreme:samples=12,horizon=3,w.handCard=3'
 *   -> { level: 'extreme', options: { samples: 12, horizon: 3 }, weights: { handCard: 3 } }
 * A spec can also be an object { spec, weights } (the tuner passes whole weight tables that way).
 */
export function parseAiSpec(spec) {
  if (spec && typeof spec === 'object') {
    const inner = parseAiSpec(spec.spec);
    return { ...inner, weights: { ...inner.weights, ...spec.weights } };
  }
  const [level, rest] = String(spec || 'normal').split(':');
  const options = {};
  const weights = {};
  if (rest) {
    for (const part of rest.split(',')) {
      const [k, v] = part.split('=');
      const val = v === 'true' ? true : v === 'false' ? false : Number.isNaN(Number(v)) ? v : Number(v);
      if (k.startsWith('w.')) weights[k.slice(2)] = val;
      else options[k] = val;
    }
  }
  return { level, options, weights };
}

/**
 * spec: a level key or spec string (see parseAiSpec).
 * opts.seed:   seed for the player's own random choices
 * opts.budget: Extreme's effort, 'sim' (default) or 'live'
 */
export function createAi(spec, opts = {}) {
  const { level, options, weights } = parseAiSpec(spec);
  const seed = (opts.seed ?? randomSeed()) >>> 0;
  if (level === 'extreme') {
    return createExtreme({
      seed,
      budget: { ...BUDGETS[opts.budget || 'sim'], ...options },
      weights: Object.keys(weights).length ? { ...EXTREME_WEIGHTS, ...weights } : undefined,
    });
  }
  if (level === 'easy') return createEasy(seed, options);
  if (level === 'random') return createRandom(seed);
  if (level !== 'normal') throw new Error('Unknown AI level: ' + level);
  return {
    level: 'normal',
    mulligan: (state, db, i) => aiMulligan(state, db, i),
    chooseAction: (state, db) => chooseAction(state, db),
  };
}

/** Plays a random legal action. Not a difficulty level; a yardstick for the arena tool. */
function createRandom(seed) {
  const holder = { rng: seed };
  return {
    level: 'random',
    mulligan: () => [],
    chooseAction: (state, db) => {
      const acts = legalActions(state, db);
      return acts[Math.floor(nextRandom(holder) * acts.length)];
    },
  };
}

/**
 * Easy: Normal's greedy player, but sloppy (random noise on every score) and blind to the
 * opponent's threats on board. Calibrated with the arena tool (2026-09-25): wins about 26% of
 * games against Normal and about 96% against random moves. The old Easy (noise 6) won 45%.
 * Options: noise, blind, face (extra score per point of damage to the enemy leader), keep
 * (never mulligan).
 */
function createEasy(seed, options) {
  const holder = { rng: seed };
  const rand = () => nextRandom(holder);
  const noise = options.noise ?? 16;
  const face = options.face ?? 0;
  // A "blind" player never notices that the opponent's board could kill it.
  const weights = options.blind ?? true
    ? { ...NORMAL_WEIGHTS, lethalThreatActive: 0, lethalThreatIdle: 0, nearThreatActive: 0, nearThreatIdle: 0 }
    : NORMAL_WEIGHTS;
  // A "face" player likes hitting the enemy leader more than it should.
  const bonus = face
    ? (before, after) => {
        const o = 1 - before.active;
        return face * Math.max(0, before.players[o].hp - after.players[o].hp);
      }
    : null;
  return {
    level: 'easy',
    mulligan: (state, db, i) => (options.keep ? [] : aiMulligan(state, db, i)),
    chooseAction: (state, db) => chooseAction(state, db, { noise, rand, weights, bonus }),
  };
}
