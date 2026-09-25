// Command-line balance simulator.
//
//   npm run sim                         -> 400 games with random decks
//   npm run sim -- --mode rr --games 60 -> every saved deck vs every other, 60 games per pairing
//   npm run sim -- --mode h2h --decks aggro-a,control-cd --games 200
//   npm run sim -- --json out.json      -> also write the raw summary to a file
//   npm run sim -- --rule counterDamage=false --rule maxBoardSize=7
//                                       -> override saved settings for this run only
//   npm run sim -- --ai extreme         -> both sides played by the Extreme AI (slower; uses all cores)
//   npm run sim -- --compare            -> the same games at Normal and at Extreme, side by side:
//                                          which cards get better or worse with smarter play
//
// Options: --games N  --mode random|rr|h2h  --decks id,id,...  --seed N  --ai easy|normal|extreme
//          --easy (same as --ai easy)  --compare [levelA,levelB]  --threads N  --rule key=value

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDb, mergeRules } from '../public/js/engine/engine.js';
import { runSimulation, summarize, totalGames, newAggregate, mergeAggregate } from '../public/js/engine/sim.js';
import { parseAiSpec, AI_LEVELS } from '../public/js/engine/players.js';
import { randomSeed } from '../public/js/engine/rng.js';
import { runThreads, shardJobs, defaultThreads } from './lib/pool.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};

const cards = readJson('cards.json');
const allDecks = readJson('decks.json');
const overrides = {};
args.forEach((a, i) => {
  if (a !== '--rule') return;
  const [k, v] = String(args[i + 1]).split('=');
  overrides[k] = v === 'true' ? true : v === 'false' ? false : Number(v);
});
const rules = mergeRules({ ...readJson('rules.json'), ...overrides });
if (Object.keys(overrides).length) console.log('Rule overrides: ' + JSON.stringify(overrides));
const db = buildDb(cards);

const mode = opt('mode', 'random');
const deckIds = opt('decks', null);
let decks = deckIds ? deckIds.split(',').map((id) => allDecks.find((d) => d.id === id)) : allDecks;
if (decks.some((d) => !d)) {
  console.error('Unknown deck id. Available: ' + allDecks.map((d) => d.id).join(', '));
  process.exit(1);
}
if (mode === 'h2h') decks = decks.slice(0, 2);
const games = Number(opt('games', mode === 'rr' ? 40 : 400));
const seed = opt('seed', null) != null ? Number(opt('seed')) : randomSeed();
const cmpAt = args.indexOf('--compare');
const compare = cmpAt >= 0 ? (args[cmpAt + 1] && !args[cmpAt + 1].startsWith('--') ? args[cmpAt + 1] : 'normal,extreme').split(',') : null;
const ai = args.includes('--easy') ? 'easy' : opt('ai', 'normal');
for (const level of compare || [ai]) {
  if (!AI_LEVELS[parseAiSpec(level).level]) {
    console.error(`Unknown AI level "${level}". Levels: ${Object.keys(AI_LEVELS).join(', ')}`);
    process.exit(1);
  }
}

/** Run the whole simulation with `level` playing both sides; returns the summary. */
async function simulate(level) {
  const cfg = { mode, decks, games, seed, ai: level };
  const total = totalGames(cfg);
  // Normal and Easy are fast enough on one core; Extreme spreads over all of them by default.
  const threads = Math.max(1, Math.min(Number(opt('threads', AI_LEVELS[parseAiSpec(level).level].slow ? defaultThreads() : 1)), total));
  const t0 = Date.now();
  let lastPrint = 0;
  let agg;
  if (threads === 1) {
    agg = runSimulation(db, cards, rules, cfg, (done) => {
      if (Date.now() - lastPrint > 1000 || done === total) {
        lastPrint = Date.now();
        process.stdout.write(`\r  ${done}/${total} games`);
      }
    });
  } else {
    const doneBy = new Array(threads).fill(0);
    const results = await runThreads(shardJobs({ kind: 'sim', cards, rules, cfg }, threads), (k, m) => {
      doneBy[k] = m.done;
      if (process.stdout.isTTY) process.stdout.write(`\r  ${doneBy.reduce((x, y) => x + y, 0)}/${total} games (${threads} threads)`);
    });
    agg = results.reduce((acc, r) => mergeAggregate(acc, r.agg), newAggregate());
    process.stdout.write(`\r  ${total}/${total} games (${threads} threads)`);
  }
  process.stdout.write('\n');
  return { ...summarize(agg, db), seconds: (Date.now() - t0) / 1000 };
}

const pct = (x) => (x == null ? '   -  ' : (x * 100).toFixed(1).padStart(5) + '%');
const signed = (x) => (x == null ? '   -  ' : ((x >= 0 ? '+' : '') + (x * 100).toFixed(1)).padStart(5) + '%');
const pad = (x, n) => String(x).padEnd(n).slice(0, n);

function report(s) {
  console.log(`\n${s.games} games in ${s.seconds.toFixed(1)}s | avg length ${s.avgRounds.toFixed(1)} rounds | first player wins ${pct(s.firstWR)} | draws ${s.draws}`);

  console.log('\nDECKS');
  for (const d of s.decks) console.log(`  ${pad(d.name, 26)} ${pct(d.wr)}  (${d.games} games)`);

  console.log('\nFACTIONS (win rate of decks containing the faction)');
  for (const f of s.factions) console.log(`  ${pad(f.name, 26)} ${pct(f.wr)}  (${f.games} games)`);

  if (mode !== 'random') {
    console.log('\nMATCHUPS (row deck win rate vs column deck)');
    const names = decks.map((d) => d.name);
    console.log('  ' + pad('', 22) + names.map((n) => pad(n, 12)).join(''));
    for (const a of names) {
      console.log('  ' + pad(a, 22) + names.map((b) => pad(a === b ? '  -' : pct(s.match[a]?.[b] && s.match[a][b].wins / s.match[a][b].games), 12)).join(''));
    }
  }

  console.log('\nCARDS (sorted by impact; impact = win rate when drawn minus win rate when not drawn, relative to the average card)');
  console.log('  ' + [pad('card', 16), pad('fac', 4), pad('cost', 5), pad('games', 7), pad('drawnWR', 9), pad('notDrWR', 9), pad('impact', 8), pad('played%', 9), pad('avgRnd', 7), 'flags'].join(''));
  for (const r of s.cards) {
    console.log(
      '  ' +
        [
          pad(r.name, 16),
          pad(r.faction, 4),
          pad(r.cost, 5),
          pad(r.games, 7),
          pad(pct(r.gihWR), 9),
          pad(pct(r.gnsWR), 9),
          pad(signed(r.relIwd), 8),
          pad(pct(r.playRate), 9),
          pad(r.avgRound == null ? '-' : r.avgRound.toFixed(1), 7),
          r.flags.join(', '),
        ].join('')
    );
  }
}

/** The same games played at two skill levels, side by side. */
function compareReport([la, lb], [a, b]) {
  console.log(`\nSame ${a.games} deals at two skill levels: ${la} (${a.seconds.toFixed(1)}s) and ${lb} (${b.seconds.toFixed(1)}s)`);
  console.log(`  first player wins: ${pct(a.firstWR)} -> ${pct(b.firstWR)}   avg length: ${a.avgRounds.toFixed(1)} -> ${b.avgRounds.toFixed(1)} rounds`);
  const table = (title, rowsA, rowsB) => {
    console.log(`\n${title}`);
    console.log('  ' + pad('', 26) + pad(la, 10) + pad(lb, 10) + 'change');
    const byName = Object.fromEntries(rowsB.map((r) => [r.name, r]));
    const rows = rowsA.map((r) => ({ name: r.name, x: r.wr, y: byName[r.name]?.wr })).sort((p, q) => (q.y ?? 0) - (p.y ?? 0));
    for (const r of rows) console.log('  ' + pad(r.name, 26) + pad(pct(r.x), 10) + pad(pct(r.y), 10) + signed(r.y == null || r.x == null ? null : r.y - r.x));
  };
  table('FACTIONS (win rate of decks containing the faction)', a.factions, b.factions);
  table(mode === 'random' ? 'FACTION PAIRS' : 'DECKS', a.decks, b.decks);

  console.log(`\nCARDS (impact at each level; "skill" = ${lb} impact minus ${la} impact)`);
  console.log(`  Big positive skill: the card gets better with smarter play, so ${la} sims undervalue it.`);
  console.log(`  Big negative skill: the card is strongest against sloppy play.`);
  console.log('  ' + [pad('card', 16), pad('fac', 4), pad('cost', 5), pad(la, 9), pad(lb, 9), pad('skill', 8), pad('played%', 16), 'flags'].join(''));
  const byId = Object.fromEntries(b.cards.map((r) => [r.id, r]));
  const rows = a.cards
    .map((r) => ({ r, q: byId[r.id] }))
    .filter(({ q }) => q)
    .map(({ r, q }) => ({ r, q, skill: r.relIwd != null && q.relIwd != null ? q.relIwd - r.relIwd : null }))
    .sort((p, q) => (q.skill ?? -9) - (p.skill ?? -9));
  for (const { r, q, skill } of rows) {
    const flags = [r.flags.join(', ') || '-', q.flags.join(', ') || '-'];
    console.log(
      '  ' +
        [
          pad(r.name, 16),
          pad(r.faction, 4),
          pad(r.cost, 5),
          pad(signed(r.relIwd), 9),
          pad(signed(q.relIwd), 9),
          pad(signed(skill), 8),
          pad(`${pct(r.playRate)} ${pct(q.playRate)}`, 16),
          flags[0] === flags[1] ? flags[0] : `${flags[0]} -> ${flags[1]}`,
        ].join('')
    );
  }
}

let output;
if (compare) {
  const results = [];
  for (const level of compare.slice(0, 2)) results.push(await simulate(level));
  compareReport(compare, results);
  output = Object.fromEntries(compare.map((l, k) => [l, results[k]]));
} else {
  if (ai !== 'normal') console.log(`AI: ${ai}`);
  const { seconds, ...summary } = await simulate(ai);
  report({ ...summary, seconds });
  output = summary;
}

const out = opt('json', null);
if (out) {
  fs.writeFileSync(out, JSON.stringify(output, null, 2));
  console.log('\nWrote ' + out);
}
