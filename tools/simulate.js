// Command-line balance simulator.
//
//   npm run sim                         -> 400 games with random decks
//   npm run sim -- --mode rr --games 60 -> every saved deck vs every other, 60 games per pairing
//   npm run sim -- --mode h2h --decks aggro-a,control-cd --games 200
//   npm run sim -- --json out.json      -> also write the raw summary to a file
//   npm run sim -- --rule counterDamage=false --rule maxBoardSize=7
//                                       -> override saved settings for this run only
//
// Options: --games N  --mode random|rr|h2h  --decks id,id,...  --seed N  --easy  --rule key=value

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDb, mergeRules } from '../public/js/engine/engine.js';
import { runSimulation, summarize } from '../public/js/engine/sim.js';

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
const seed = opt('seed', null) != null ? Number(opt('seed')) : undefined;
const noiseLevel = args.includes('--easy') ? 6 : 0;

const t0 = Date.now();
let lastPrint = 0;
const agg = runSimulation(db, cards, rules, { mode, decks, games, seed, noise: [noiseLevel, noiseLevel] }, (done, total) => {
  if (Date.now() - lastPrint > 1000 || done === total) {
    lastPrint = Date.now();
    process.stdout.write(`\r  ${done}/${total} games`);
  }
});
process.stdout.write('\n');
const s = summarize(agg, db);

const pct = (x) => (x == null ? '   -  ' : (x * 100).toFixed(1).padStart(5) + '%');
const signed = (x) => (x == null ? '   -  ' : ((x >= 0 ? '+' : '') + (x * 100).toFixed(1)).padStart(5) + '%');
const pad = (x, n) => String(x).padEnd(n).slice(0, n);

console.log(`\n${s.games} games in ${((Date.now() - t0) / 1000).toFixed(1)}s | avg length ${s.avgRounds.toFixed(1)} rounds | first player wins ${pct(s.firstWR)} | draws ${s.draws}`);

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

const out = opt('json', null);
if (out) {
  fs.writeFileSync(out, JSON.stringify(s, null, 2));
  console.log('\nWrote ' + out);
}
