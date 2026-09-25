// Web Worker that runs simulations off the main thread so the page stays responsive.

import { buildDb, mergeRules } from './engine.js';
import { playAiGame, matchups, totalGames, newAggregate, addResult } from './sim.js';
import { nextRandom, randomSeed } from './rng.js';

let stopRequested = false;

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'stop') stopRequested = true;
  if (m.type === 'run') {
    stopRequested = false;
    run(m.config).catch((err) => self.postMessage({ type: 'error', message: String(err && err.stack || err) }));
  }
};

async function run(cfg) {
  const db = buildDb(cfg.cards);
  const rules = mergeRules(cfg.rules);
  const seed = cfg.seed ?? randomSeed();
  const holder = { rng: (seed ^ 0x1234567) >>> 0 };
  const total = totalGames(cfg);
  const agg = newAggregate();
  const started = Date.now();
  let lastPost = 0;
  let done = 0;
  for (const pair of matchups({ ...cfg, rules, seed })) {
    if (stopRequested) break;
    const res = playAiGame(db, rules, pair, { seed: (nextRandom(holder) * 4294967296) >>> 0, noise: cfg.noise || [0, 0] });
    addResult(agg, res, pair, db);
    done++;
    if (Date.now() - lastPost > 300) {
      lastPost = Date.now();
      self.postMessage({ type: 'progress', done, total, elapsed: Date.now() - started, agg });
      await new Promise((r) => setTimeout(r, 0)); // let a "stop" message through
    }
  }
  self.postMessage({ type: 'done', done, total, elapsed: Date.now() - started, agg, stopped: stopRequested });
}
