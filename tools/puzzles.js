// AI puzzles: hand-built positions where the right play is known. Each AI level plays one
// turn and we check the result. Some puzzles are basic sanity checks every level should pass;
// the others catch mistakes that one-action-at-a-time (greedy) play makes.
//
//   npm run puzzles                 -> every level on every puzzle
//   npm run puzzles -- extreme      -> one level
//
// The puzzles use test-only cards, so balance changes to real cards don't break them.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as E from '../public/js/engine/engine.js';
import { createAi, AI_LEVELS } from '../public/js/engine/players.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TEST_CARDS = [
  { id: 'p_11', name: '1/1', faction: 'N', type: 'unit', cost: 1, attack: 1, health: 1 },
  { id: 'p_22', name: '2/2', faction: 'N', type: 'unit', cost: 2, attack: 2, health: 2 },
  { id: 'p_33', name: '3/3', faction: 'N', type: 'unit', cost: 3, attack: 3, health: 3 },
  { id: 'p_44', name: '4/4', faction: 'N', type: 'unit', cost: 4, attack: 4, health: 4 },
  { id: 'p_66', name: '6/6', faction: 'N', type: 'unit', cost: 6, attack: 6, health: 6 },
  { id: 'p_wall2', name: 'Wall 0/2', faction: 'N', type: 'unit', cost: 1, attack: 0, health: 2, keywords: { guard: true } },
  { id: 'p_wall3', name: 'Wall 0/3', faction: 'N', type: 'unit', cost: 1, attack: 0, health: 3, keywords: { guard: true } },
  { id: 'p_bubble', name: 'Shield Guard 3/3', faction: 'N', type: 'unit', cost: 4, attack: 3, health: 3, keywords: { guard: true, shield: true } },
  { id: 'p_lethal', name: 'Lethal 1/1', faction: 'N', type: 'unit', cost: 2, attack: 1, health: 1, keywords: { lethal: true } },
  { id: 'p_charger', name: 'Swift 4/2', faction: 'N', type: 'unit', cost: 3, attack: 4, health: 2, keywords: { swift: true } },
  { id: 'p_bolt', name: 'Bolt 3', faction: 'N', type: 'spell', cost: 2, abilities: [{ trigger: 'onPlay', effect: 'damage', amount: 3, target: 'enemy' }] },
  { id: 'p_fortify', name: 'Block 5 + draw', faction: 'N', type: 'spell', cost: 2, abilities: [
    { trigger: 'onPlay', effect: 'block', amount: 5, target: 'ownLeader' },
    { trigger: 'onPlay', effect: 'draw', amount: 1 },
  ] },
  { id: 'p_frenzy', name: '+2/+1 Swift', faction: 'N', type: 'spell', cost: 1, abilities: [
    { trigger: 'onPlay', effect: 'buff', attack: 2, health: 1, target: 'ally' },
    { trigger: 'onPlay', effect: 'grant', keyword: 'swift', target: 'ally' },
  ] },
  { id: 'p_warlord', name: 'Warlord 4/4', faction: 'N', type: 'unit', cost: 5, attack: 4, health: 4, abilities: [
    { trigger: 'onPlay', effect: 'buff', attack: 1, health: 1, target: 'otherAllyUnits' },
  ] },
];

export function puzzleDb() {
  const cards = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cards.json'), 'utf8'));
  const db = E.buildDb(cards);
  for (const c of TEST_CARDS) db.set(c.id, c);
  return db;
}

/**
 * Build a position with player 0 to move.
 * side: { hp, energy, hand: [ids], board: [id or { id, ready }], deck: [ids] }
 */
function position(db, me, opp) {
  const filler = Array(20).fill('p_22');
  const s = E.createGame(db, { mulligan: false, secondPlayerGetsSpark: false }, {
    decks: [me.deck || filler, opp.deck || filler],
    firstPlayer: 0,
    seed: 1,
    quiet: true,
  });
  s.turn = 9;
  [me, opp].forEach((side, i) => {
    const p = s.players[i];
    p.hp = side.hp ?? 20;
    p.maxEnergy = side.energy ?? 5;
    p.energy = side.energy ?? 5;
    p.hand = (side.hand || []).map((id) => ({ uid: s.nextUid++, id }));
    p.board = (side.board || []).map((b) => {
      const { id, ready = true } = typeof b === 'string' ? { id: b } : b;
      const def = db.get(id);
      return {
        uid: s.nextUid++, id, owner: i, attack: def.attack, health: def.health, maxHealth: def.health,
        kw: { ...(def.keywords || {}) }, poison: 0, doom: 0, block: 0, stunned: false, ready, attacks: 0, destroyed: false,
      };
    });
  });
  return s;
}

const alive = (s, i, id) => s.players[i].board.some((u) => u.id === id && E.isAlive(u));

export const PUZZLES = [
  {
    id: 'guard-small-first',
    title: 'Lethal: kill the 0/2 Guard with the 2/2, then 4 + 3 to the face',
    greedyFails: true,
    setup: (db) => position(db, { board: ['p_44', 'p_33', 'p_22'] }, { hp: 7, board: ['p_wall2'] }),
    solved: (s) => s.winner === 0,
  },
  {
    id: 'pop-shield-small',
    title: 'Break the Shield with the 1/1 first, so the 4/4 can kill the Guard',
    greedyFails: true,
    setup: (db) => position(db, { board: ['p_44', 'p_11'] }, { board: ['p_bubble'] }),
    solved: (s) => !alive(s, 1, 'p_bubble'),
  },
  {
    id: 'respect-burn',
    title: "At 5 Health against a deck of Bolts: take the Block, don't attack",
    greedyFails: true,
    setup: (db) =>
      position(db, { hp: 5, energy: 3, hand: ['p_fortify', 'p_charger'] }, { hp: 20, energy: 3, hand: ['p_bolt', 'p_bolt'], deck: Array(20).fill('p_bolt') }),
    solved: (s) => s.players[0].block >= 5,
  },
  {
    id: 'burn-lethal',
    title: 'Lethal: get through the Guard and finish with Bolt',
    setup: (db) => position(db, { energy: 2, hand: ['p_bolt'], board: ['p_33', 'p_33'] }, { hp: 6, board: ['p_wall3'] }),
    solved: (s) => s.winner === 0,
  },
  {
    id: 'frenzy-lethal',
    title: 'Lethal: Frenzy the fresh 2/2 so it can attack for 4',
    setup: (db) => position(db, { energy: 1, hand: ['p_frenzy'], board: [{ id: 'p_22', ready: false }] }, { hp: 4 }),
    solved: (s) => s.winner === 0,
  },
  {
    id: 'buff-first',
    title: 'Lethal: play Warlord before attacking with the three 1/1s',
    setup: (db) => position(db, { energy: 5, hand: ['p_warlord'], board: ['p_11', 'p_11', 'p_11'] }, { hp: 6 }),
    solved: (s) => s.winner === 0,
  },
  {
    id: 'avoid-lethal-unit',
    title: "Don't attack the Lethal 1/1 with the 6/6",
    setup: (db) => position(db, { board: ['p_66', 'p_11'] }, { hp: 30, board: ['p_lethal'] }),
    solved: (s) => alive(s, 0, 'p_66'),
  },
];

/** Let `spec` play player 0's turn in the puzzle; returns { solved, actions }. */
export function runPuzzle(p, spec, db, seed = 7) {
  const s = p.setup(db);
  const ai = createAi(spec, { seed });
  const actions = [];
  for (let n = 0; n < 50 && s.winner === null && s.active === 0; n++) {
    const a = ai.chooseAction(s, db);
    if (a.type === 'end') break;
    if (E.applyAction(s, db, a) !== true) break;
    actions.push(a);
  }
  return { solved: !!p.solved(s), actions };
}

// ---------------------------------------------------------------- command line

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const db = puzzleDb();
  const levels = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(AI_LEVELS);
  const pad = (x, n) => String(x).padEnd(n);
  console.log(pad('', 22) + levels.map((l) => pad(l, 10)).join(''));
  const totals = levels.map(() => 0);
  for (const p of PUZZLES) {
    const row = levels.map((l, k) => {
      // Easy is random, so give it five tries and report how many it solved.
      const tries = l.startsWith('easy') ? 5 : 1;
      let ok = 0;
      for (let t = 0; t < tries; t++) ok += runPuzzle(p, l, db, 7 + t).solved ? 1 : 0;
      totals[k] += ok / tries;
      return pad(tries > 1 ? `${ok}/${tries}` : ok ? 'yes' : 'NO', 10);
    });
    console.log(pad(p.id, 22) + row.join('') + '  ' + p.title);
  }
  console.log(pad('solved', 22) + totals.map((t) => pad(`${+t.toFixed(1)}/${PUZZLES.length}`, 10)).join(''));
}
