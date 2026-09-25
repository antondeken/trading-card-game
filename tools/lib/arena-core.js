// Head-to-head matches between two AI levels. Each deal (a pair of decks and a game seed) is
// played twice with the AIs swapping seats, so both get exactly the same cards, draws and turn
// order. That cancels most of the luck and makes small differences in skill measurable.

import { buildDb, mergeRules } from '../../public/js/engine/engine.js';
import { playAiGame } from '../../public/js/engine/sim.js';
import { randomDeck } from '../../public/js/engine/decks.js';
import { nextRandom } from '../../public/js/engine/rng.js';

/** Every deal of an arena run, in order: { index, pair, seed }. */
export function* arenaDeals(cards, rules, { deals, seed, saved }) {
  const holder = { rng: seed >>> 0 };
  for (let index = 0; index < deals; index++) {
    const pair = saved && saved.length
      ? [saved[Math.floor(nextRandom(holder) * saved.length)], saved[Math.floor(nextRandom(holder) * saved.length)]]
      : [randomDeck(cards, rules, holder), randomDeck(cards, rules, holder)];
    yield { index, pair, seed: (nextRandom(holder) * 4294967296) >>> 0 };
  }
}

export function newScore() {
  return { games: 0, aScore: 0, draws: 0, turns: 0, ms: 0, deals: 0, sq: 0 };
}

/**
 * Play one shard of an arena run. job: { cards, rules, a, b, deals, seed, saved, shard, shards }.
 * onGame(score) is called after each deal and may return true to stop.
 */
export function runArenaShard(job, onGame) {
  const db = buildDb(job.cards);
  const rules = mergeRules(job.rules);
  const score = newScore();
  for (const g of arenaDeals(job.cards, rules, job)) {
    if (g.index % job.shards !== job.shard) continue;
    const t0 = performance.now();
    let dealScore = 0;
    for (const swap of [0, 1]) {
      const ai = swap ? [job.b, job.a] : [job.a, job.b];
      const res = playAiGame(db, rules, g.pair, { seed: g.seed, ai });
      const aSeat = swap ? 1 : 0;
      const pts = res.winner === 'draw' ? 0.5 : res.winner === aSeat ? 1 : 0;
      score.games++;
      score.aScore += pts;
      dealScore += pts;
      if (res.winner === 'draw') score.draws++;
      score.turns += res.turns;
    }
    score.deals++;
    score.sq += (dealScore / 2) ** 2;
    score.ms += performance.now() - t0;
    if (onGame && onGame(score)) break;
  }
  return score;
}

export function mergeScores(list) {
  const out = newScore();
  for (const s of list) for (const k in out) out[k] += s[k];
  return out;
}

/** Win rate of A with a 95% margin, computed per deal (the two games of a deal are linked). */
export function summarizeScore(s) {
  const p = s.games ? s.aScore / s.games : 0.5;
  const variance = s.deals > 1 ? Math.max(s.sq / s.deals - p * p, 0) : 0.25;
  const margin = 1.96 * Math.sqrt(variance / Math.max(s.deals, 1));
  const elo = p <= 0 || p >= 1 ? null : -400 * Math.log10(1 / p - 1);
  return { winRate: p, margin, elo, games: s.games, draws: s.draws, avgRounds: s.games ? s.turns / s.games / 2 : 0, msPerGame: s.games ? s.ms / s.games : 0 };
}
