// Web Worker that runs simulations off the main thread so the page stays responsive.
// The simulator view can start several of these; each plays one shard of the games.

import { buildDb, mergeRules } from './engine.js';
import { playAiGame, simGames, newAggregate, addResult } from './sim.js';

let stopRequested = false;

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'stop') stopRequested = true;
  if (m.type === 'run') {
    stopRequested = false;
    run(m.config, m.shard || 0, m.shards || 1).catch((err) => self.postMessage({ type: 'error', message: String((err && err.stack) || err) }));
  }
};

async function run(cfg, shard, shards) {
  const db = buildDb(cfg.cards);
  const rules = mergeRules(cfg.rules);
  const ai = cfg.ai || 'normal';
  const agg = newAggregate();
  const started = Date.now();
  let lastPost = 0;
  let done = 0;
  for (const g of simGames(cfg.cards, rules, cfg, cfg.seed)) {
    if (stopRequested) break;
    if (g.index % shards !== shard) continue;
    const res = playAiGame(db, rules, g.pair, { seed: g.seed, ai: [ai, ai] });
    addResult(agg, res, g.pair, db);
    done++;
    if (Date.now() - lastPost > 300) {
      lastPost = Date.now();
      self.postMessage({ type: 'progress', done, elapsed: Date.now() - started, agg });
      await new Promise((r) => setTimeout(r, 0)); // let a "stop" message through
    }
  }
  self.postMessage({ type: 'done', done, elapsed: Date.now() - started, agg, stopped: stopRequested });
}
