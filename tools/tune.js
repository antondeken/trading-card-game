// Tune the Extreme AI's evaluation weights by self-play (SPSA).
//
// Each iteration nudges every weight up or down at random, plays the "+" version against the
// "−" version on the same deals (seats swapped), and moves the weights towards whichever side
// won. Thousands of small noisy steps add up to weights that win more.
//
//   npm run tune                          -> 600 iterations x 24 deals, then a check against the
//                                            current weights; prints the result
//   npm run tune -- --write               -> also rewrite public/js/engine/extreme-weights.js
//                                            if the tuned weights won the check clearly
//   npm run tune -- --iterations 200 --deals 12 --check 400
//
// Progress is saved to tools/tune-state.json after every 25 iterations; --resume continues it
// (and --resume --write on a finished run just does the check and writes the file).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeRules } from '../public/js/engine/engine.js';
import { EXTREME_WEIGHTS } from '../public/js/engine/extreme-weights.js';
import { nextRandom } from '../public/js/engine/rng.js';
import { createPool, defaultThreads } from './lib/pool.js';
import { mergeScores, summarizeScore } from './lib/arena-core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};

// Which weights get tuned, and the size of one "unit" of change for each. `hp` stays at 1 as
// the anchor (only the ratios between weights matter), and the win value stays huge.
const FIXED = new Set(['hp', 'win', 'leaderDead', 'guardHpCap']);
const AT_MOST_ONE = new Set(['poisonDeadMult', 'doom1', 'doom2', 'doom3']);
const NAMES = Object.keys(EXTREME_WEIGHTS).filter((k) => typeof EXTREME_WEIGHTS[k] === 'number' && !FIXED.has(k));
const scaleOf = (k) => Math.max(Math.abs(EXTREME_WEIGHTS[k]), 0.25);
const clamp = (k, v) => Math.min(AT_MOST_ONE.has(k) ? 1 : Infinity, Math.max(0, v));

const iterations = Number(opt('iterations', 600));
const deals = Number(opt('deals', 24));
const checkDeals = Number(opt('check', 600));
const spec = opt('spec', 'extreme');
const threads = Number(opt('threads', defaultThreads()));
const seed = Number(opt('seed', 20260925));
const statePath = path.join(ROOT, 'tools', 'tune-state.json');

const cards = readJson('cards.json');
const rules = mergeRules(readJson('rules.json'));
const pool = createPool(threads);

// SPSA gain schedule (standard exponents). x is in "units": weight = x * scale.
const A = Math.max(50, iterations * 0.1);
const a0 = 1.5;
const c0 = 0.25;

let x = Object.fromEntries(NAMES.map((k) => [k, EXTREME_WEIGHTS[k] / scaleOf(k)]));
let start = 0;
if (args.includes('--resume') && fs.existsSync(statePath)) {
  const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  x = { ...x, ...saved.x };
  start = saved.iteration;
  console.log(`Resuming at iteration ${start}`);
}
const toWeights = (xs) => {
  const w = { ...EXTREME_WEIGHTS };
  for (const k of NAMES) w[k] = +clamp(k, xs[k] * scaleOf(k)).toFixed(4);
  return w;
};

/** Play `n` deals of a vs b spread over the pool; returns the merged score. */
async function match(a, b, n, matchSeed) {
  const chunks = Math.min(n, threads * 2);
  const base = { kind: 'arena', cards, rules, a, b, deals: n, seed: matchSeed, saved: null, shards: chunks };
  const res = await Promise.all(Array.from({ length: chunks }, (_, shard) => pool.run({ ...base, shard })));
  return mergeScores(res.map((r) => r.score));
}

console.log(`Tuning ${NAMES.length} weights: ${iterations} iterations x ${deals} deals (${threads} threads)`);
const rng = { rng: seed };
const t0 = Date.now();
for (let k = start; k < iterations; k++) {
  const ak = a0 / Math.pow(k + 1 + A, 0.602);
  const ck = c0 / Math.pow(k + 1, 0.101);
  const delta = Object.fromEntries(NAMES.map((n) => [n, nextRandom(rng) < 0.5 ? -1 : 1]));
  const plus = {};
  const minus = {};
  for (const n of NAMES) {
    plus[n] = x[n] + ck * delta[n];
    minus[n] = x[n] - ck * delta[n];
  }
  const score = await match({ spec, weights: toWeights(plus) }, { spec, weights: toWeights(minus) }, deals, (seed + k * 7919) >>> 0);
  const p = score.aScore / score.games;
  const g = (2 * p - 1) / (2 * ck);
  for (const n of NAMES) x[n] = clamp(n, (x[n] + ak * g * delta[n]) * scaleOf(n)) / scaleOf(n);
  if ((k + 1) % 25 === 0 || k + 1 === iterations) {
    fs.writeFileSync(statePath, JSON.stringify({ iteration: k + 1, x, weights: toWeights(x) }, null, 2));
    const eta = ((Date.now() - t0) / (k + 1 - start)) * (iterations - k - 1);
    console.log(`  iteration ${k + 1}/${iterations}  (${Math.round((Date.now() - t0) / 1000)}s, about ${Math.round(eta / 1000)}s left)`);
  }
}

const completed = Math.max(start, iterations);
const tuned = toWeights(x);
console.log('\nChanged weights (old -> new):');
for (const n of NAMES) {
  if (Math.abs(tuned[n] - EXTREME_WEIGHTS[n]) > 0.05 * scaleOf(n)) console.log(`  ${n.padEnd(20)} ${String(EXTREME_WEIGHTS[n]).padStart(8)} -> ${tuned[n]}`);
}

console.log(`\nChecking tuned vs current weights over ${checkDeals} deals...`);
const check = summarizeScore(await match({ spec, weights: tuned }, spec, checkDeals, 777));
console.log(`  tuned wins ${(check.winRate * 100).toFixed(1)}% ±${(check.margin * 100).toFixed(1)}`);
await pool.close();

if (args.includes('--write')) {
  if (check.winRate - check.margin > 0.5) {
    const body = Object.entries(tuned).map(([k, v]) => `  ${k}: ${v},`).join('\n');
    const file = `// Evaluation weights for the Extreme AI. Written by tools/tune.js on ${new Date().toISOString().slice(0, 10)}:
// ${completed} iterations x ${deals} deals of self-play; the tuned weights then beat the previous
// ones ${(check.winRate * 100).toFixed(1)}% ±${(check.margin * 100).toFixed(1)} over ${check.games} games.
// Field names match NORMAL_WEIGHTS in ai.js. Normal and Easy don't use this file.

export const EXTREME_WEIGHTS = Object.freeze({
${body}
});
`;
    fs.writeFileSync(path.join(ROOT, 'public', 'js', 'engine', 'extreme-weights.js'), file);
    console.log('  Wrote public/js/engine/extreme-weights.js');
  } else {
    console.log('  Not clearly better, so extreme-weights.js was left alone.');
  }
}
