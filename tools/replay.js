// Play one AI-vs-AI game and print the full log. Handy for checking what the AI does.
//   node tools/replay.js aggro-a control-cd [seed]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDb, mergeRules, createGame, applyAction, mulligan, expandDeck } from '../public/js/engine/engine.js';
import { chooseAction, aiMulligan } from '../public/js/engine/ai.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const cards = readJson('cards.json');
const decks = readJson('decks.json');
const rules = mergeRules(readJson('rules.json'));
const db = buildDb(cards);

const [a = decks[0].id, b = decks[1].id, seedArg] = process.argv.slice(2);
const da = decks.find((d) => d.id === a);
const dbk = decks.find((d) => d.id === b);
const s = createGame(db, rules, {
  decks: [expandDeck(da.cards, db), expandDeck(dbk.cards, db)],
  names: [da.name, dbk.name],
  controllers: ['ai', 'ai'],
  seed: seedArg ? Number(seedArg) : undefined,
});
mulligan(s, db, 0, aiMulligan(s, db, 0));
mulligan(s, db, 1, aiMulligan(s, db, 1));
let steps = 0;
while (s.winner === null && steps++ < 2000) {
  const act = chooseAction(s, db);
  const r = applyAction(s, db, act);
  if (r !== true) {
    console.log('REFUSED', act, r);
    applyAction(s, db, { type: 'end' });
  }
}
for (const l of s.log) console.log(l.text);
console.log('\nFinal HP:', s.players.map((p) => `${p.name} ${p.hp}`).join(' | '), '| winner:', s.winner === 'draw' ? 'draw' : s.players[s.winner].name);
