// Arena: how much stronger is one AI level than another?
//
//   npm run arena -- extreme normal                 -> 300 deals (600 games) on random decks
//   npm run arena -- normal easy --deals 1000
//   npm run arena -- easy random                     -> 'random' plays random legal moves (a yardstick)
//   npm run arena -- extreme normal --saved          -> use the saved decks instead of random ones
//   npm run arena -- "extreme:samples=12,horizon=3" extreme
//                                                    -> try Extreme settings against the default
//
// Every deal is played twice with the AIs swapping seats, so both get the same cards and draws.
// Options: --deals N  --seed N  --threads N  --saved  --json file

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeRules } from '../public/js/engine/engine.js';
import { parseAiSpec, AI_LEVELS } from '../public/js/engine/players.js';
import { runThreads, shardJobs, defaultThreads } from './lib/pool.js';
import { mergeScores, summarizeScore } from './lib/arena-core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const VALUE_FLAGS = new Set(['--deals', '--seed', '--threads', '--json']);
const positional = args.filter((x, i) => !x.startsWith('--') && !VALUE_FLAGS.has(args[i - 1]));
const [a = 'extreme', b = 'normal'] = positional;
for (const spec of [a, b]) {
  if (!AI_LEVELS[parseAiSpec(spec).level] && parseAiSpec(spec).level !== 'random') {
    console.error(`Unknown AI level "${spec}". Levels: ${Object.keys(AI_LEVELS).join(', ')}`);
    process.exit(1);
  }
}

const cards = readJson('cards.json');
const rules = mergeRules(readJson('rules.json'));
const deals = Number(opt('deals', 300));
const seed = Number(opt('seed', 1));
const threads = Math.min(Number(opt('threads', defaultThreads())), deals);
const saved = args.includes('--saved') ? readJson('decks.json') : null;

console.log(`${a}  vs  ${b}: ${deals} deals x 2 seats on ${saved ? 'saved' : 'random'} decks, ${threads} threads`);
const t0 = Date.now();
const live = new Array(threads).fill(null);
const results = await runThreads(shardJobs({ kind: 'arena', cards, rules, a, b, deals, seed, saved }, threads), (k, m) => {
  live[k] = m.score;
  if (!process.stdout.isTTY) return;
  const s = summarizeScore(mergeScores(live.filter(Boolean)));
  process.stdout.write(`\r  ${s.games}/${deals * 2} games  ${a} ${(s.winRate * 100).toFixed(1)}% ±${(s.margin * 100).toFixed(1)}   `);
});
const s = summarizeScore(mergeScores(results.map((r) => r.score)));
if (process.stdout.isTTY) process.stdout.write('\r' + ' '.repeat(70) + '\r\n');
console.log(`  ${a} wins ${(s.winRate * 100).toFixed(1)}% ±${(s.margin * 100).toFixed(1)} against ${b}` + (s.elo == null ? '' : `  (about ${s.elo >= 0 ? '+' : ''}${Math.round(s.elo)} Elo)`));
console.log(`  ${s.games} games, ${s.draws} draws, ${s.avgRounds.toFixed(1)} rounds per game, ${((Date.now() - t0) / 1000).toFixed(1)}s (${s.msPerGame.toFixed(1)} ms per game per thread)`);
const out = opt('json', null);
if (out) {
  fs.writeFileSync(out, JSON.stringify({ a, b, deals, seed, ...s }, null, 2));
  console.log('  Wrote ' + out);
}
