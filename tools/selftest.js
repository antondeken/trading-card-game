// Rules self-test: sets up small situations and checks the engine does the right thing.
//   npm test
// Add a case here whenever you add a new keyword, effect or trigger.

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as E from '../public/js/engine/engine.js';
import { cardText } from '../public/js/engine/text.js';
import { chooseAction } from '../public/js/engine/ai.js';
import { createAi, AI_LEVELS } from '../public/js/engine/players.js';
import { determinize } from '../public/js/engine/extreme.js';
import { PUZZLES, puzzleDb, runPuzzle } from './puzzles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cards = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cards.json'), 'utf8'));
const db = E.buildDb(cards);

// Test-only cards so the tests don't depend on the current balance numbers.
const extra = [
  { id: 't_vanilla33', name: 'V33', faction: 'N', type: 'unit', cost: 1, attack: 3, health: 3 },
  { id: 't_vanilla22', name: 'V22', faction: 'N', type: 'unit', cost: 1, attack: 2, health: 2 },
  { id: 't_wall', name: 'Wall', faction: 'N', type: 'unit', cost: 1, attack: 0, health: 9, keywords: { guard: true } },
  { id: 't_shield', name: 'Shielded', faction: 'N', type: 'unit', cost: 1, attack: 1, health: 3, keywords: { shield: true } },
  { id: 't_toxic', name: 'Toxic', faction: 'N', type: 'unit', cost: 1, attack: 1, health: 5, keywords: { toxic: 2 } },
  { id: 't_drain', name: 'Drainer', faction: 'N', type: 'unit', cost: 1, attack: 3, health: 3, keywords: { drain: true } },
  { id: 't_lethal', name: 'Lethal', faction: 'N', type: 'unit', cost: 1, attack: 1, health: 1, keywords: { lethal: true } },
  { id: 't_ranged', name: 'Ranged', faction: 'N', type: 'unit', cost: 1, attack: 2, health: 1, keywords: { ranged: true } },
  { id: 't_swift', name: 'Swift', faction: 'N', type: 'unit', cost: 1, attack: 1, health: 1, keywords: { swift: true } },
  { id: 't_deathburst', name: 'Burst', faction: 'N', type: 'unit', cost: 1, attack: 1, health: 1, abilities: [{ trigger: 'onDeath', effect: 'damage', amount: 1, target: 'allEnemies' }] },
  { id: 't_grow', name: 'Grower', faction: 'N', type: 'unit', cost: 1, attack: 1, health: 5, abilities: [{ trigger: 'onDamaged', effect: 'buff', attack: 1, health: 0, target: 'self' }] },
  { id: 't_rally', name: 'Rally', faction: 'N', type: 'unit', cost: 1, attack: 1, health: 5, abilities: [{ trigger: 'allyPlayed', effect: 'block', amount: 2, target: 'ownLeader' }] },
  { id: 't_bounce', name: 'Bounce', faction: 'N', type: 'spell', cost: 1, abilities: [{ trigger: 'onPlay', effect: 'bounce', target: 'enemyUnit' }] },
  { id: 't_destroy', name: 'Destroy', faction: 'N', type: 'spell', cost: 1, abilities: [{ trigger: 'onPlay', effect: 'destroy', target: 'enemyUnit' }] },
  { id: 't_twoslot', name: 'TwoSlot', faction: 'N', type: 'spell', cost: 1, abilities: [
    { trigger: 'onPlay', effect: 'damage', amount: 1, target: 'enemyUnit' },
    { trigger: 'onPlay', effect: 'heal', amount: 3, target: 'friendly' },
  ] },
];
for (const c of extra) db.set(c.id, c);

const filler = Array(30).fill('starter');
function game(opts = {}) {
  const s = E.createGame(db, { mulligan: false, secondPlayerGetsSpark: false, ...opts.rules }, {
    decks: [opts.deck0 || filler, opts.deck1 || filler],
    firstPlayer: 0,
    seed: 1,
    controllers: ['ai', 'ai'],
  });
  return s;
}

/** Put a unit on player i's board, ready to attack. */
function put(s, i, id, ready = true) {
  const def = db.get(id);
  const uid = s.nextUid++;
  const kw = { ...(def.keywords || {}) };
  const u = { uid, id, owner: i, attack: def.attack, health: def.health, maxHealth: def.health, kw, poison: 0, doom: 0, block: 0, stunned: false, ready, attacks: 0, destroyed: false };
  s.players[i].board.push(u);
  return u;
}

/** Give player i a card and play it (as the active player) with the given targets. */
function play(s, i, id, targets = []) {
  s.active = i;
  s.players[i].energy = 99;
  E.devGiveCard(s, db, i, id);
  const c = s.players[i].hand[s.players[i].hand.length - 1];
  const r = E.playCard(s, db, c.uid, targets);
  assert.equal(r, true, `play ${id}: ${r}`);
  return s.players[i].board.find((u) => u.uid === c.uid);
}

const ref = (u) => 'U' + u.uid;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ---------------------------------------------------------------- tests

test('combat: both units deal damage, damage stays', () => {
  const s = game();
  const a = put(s, 0, 't_vanilla33');
  const b = put(s, 1, 't_vanilla22');
  assert.equal(E.attack(s, db, a.uid, ref(b)), true);
  assert.equal(a.health, 1);
  assert.ok(!s.players[1].board.includes(b), 'defender died');
});

test('guard must be attacked first', () => {
  const s = game();
  const a = put(s, 0, 't_vanilla33');
  const g = put(s, 1, 't_wall');
  put(s, 1, 't_vanilla22');
  assert.notEqual(E.attack(s, db, a.uid, 'L1'), true);
  assert.deepEqual(E.attackTargets(s, 0), [ref(g)]);
});

test('units cannot attack the turn they are played unless Swift', () => {
  const s = game();
  const u = play(s, 0, 't_vanilla33');
  assert.equal(E.canAttack(u), false);
  const w = play(s, 0, 't_swift');
  assert.equal(E.canAttack(w), true);
});

test('shield absorbs one hit', () => {
  const s = game();
  const a = put(s, 0, 't_vanilla33');
  const sh = put(s, 1, 't_shield');
  E.attack(s, db, a.uid, ref(sh));
  assert.equal(sh.health, 3);
  assert.equal(sh.kw.shield, false);
  assert.equal(a.health, 2);
});

test('toxic applies poison; poison ticks and decays', () => {
  const s = game();
  const t = put(s, 0, 't_toxic');
  const v = put(s, 1, 't_vanilla33');
  v.health = 9;
  v.maxHealth = 9;
  E.attack(s, db, t.uid, ref(v));
  assert.equal(v.poison, 2);
  assert.equal(v.health, 8);
  E.endTurn(s, db); // player 1's turn starts: poison 2 ticks
  assert.equal(v.health, 6);
  assert.equal(v.poison, 1);
});

test('drain heals the leader', () => {
  const s = game();
  s.players[0].hp = 10;
  const d = put(s, 0, 't_drain');
  E.attack(s, db, d.uid, 'L1');
  assert.equal(s.players[0].hp, 13);
});

test('lethal destroys any unit it damages', () => {
  const s = game();
  const l = put(s, 0, 't_lethal');
  const w = put(s, 1, 't_wall');
  E.attack(s, db, l.uid, ref(w));
  assert.ok(!s.players[1].board.includes(w));
});

test('ranged takes no return damage', () => {
  const s = game();
  const r = put(s, 0, 't_ranged');
  const v = put(s, 1, 't_vanilla33');
  E.attack(s, db, r.uid, ref(v));
  assert.equal(r.health, 1);
  assert.equal(v.health, 1);
});

test('Curse: Doom 2 + Stun, unit dies at the start of its second owner-turn', () => {
  const s = game();
  const v = put(s, 1, 't_vanilla33');
  play(s, 0, 'curse', [ref(v)]);
  assert.equal(v.doom, 2);
  assert.equal(v.stunned, true);
  E.endTurn(s, db); // P1's turn: doom 2 -> 1, still stunned
  assert.equal(v.doom, 1);
  assert.equal(E.canAttack(v), false);
  E.endTurn(s, db); // P0's turn, P1's stun cleared at end of P1 turn
  assert.equal(v.stunned, false);
  E.endTurn(s, db); // P1's turn: doom 1 -> 0, destroyed
  assert.ok(!s.players[1].board.includes(v));
});

test('Poison Dart on a leader ticks 2 then 1', () => {
  const s = game();
  play(s, 0, 'poison_dart', ['L1']);
  s.active = 0;
  const hp = s.players[1].hp;
  E.endTurn(s, db);
  assert.equal(s.players[1].hp, hp - 2);
  E.endTurn(s, db);
  E.endTurn(s, db);
  assert.equal(s.players[1].hp, hp - 3);
  assert.equal(s.players[1].poison, 0);
});

test('Fortify: Block absorbs damage and wears off at your next turn', () => {
  const s = game();
  play(s, 0, 'fortify');
  assert.equal(s.players[0].block, 5);
  s.active = 0;
  E.endTurn(s, db);
  const a = put(s, 1, 't_vanilla33');
  E.attack(s, db, a.uid, 'L0');
  assert.equal(s.players[0].hp, 25);
  assert.equal(s.players[0].block, 2);
  E.endTurn(s, db);
  assert.equal(s.players[0].block, 0);
});

test('Caller summons two tokens; Warlord buffs other units', () => {
  const s = game();
  play(s, 0, 'caller');
  assert.equal(s.players[0].board.length, 3);
  const w = play(s, 0, 'warlord');
  for (const u of s.players[0].board) if (u !== w) assert.equal(u.attack, db.get(u.id).attack + 1);
  assert.equal(w.attack, db.get('warlord').attack);
});

test('Channeler gives an empty max Energy', () => {
  const s = game();
  const before = s.players[0].maxEnergy;
  play(s, 0, 'channeler');
  assert.equal(s.players[0].maxEnergy, before + 1);
});

test('Scout draws when it dies; Sage draws at turn end', () => {
  const s = game();
  const sc = put(s, 0, 'scout');
  const hand = s.players[0].hand.length;
  play(s, 1, 't_destroy', [ref(sc)]);
  assert.equal(s.players[0].hand.length, hand + 1);
  const s2 = game();
  put(s2, 0, 'sage');
  const h2 = s2.players[0].hand.length;
  E.endTurn(s2, db);
  assert.equal(s2.players[0].hand.length, h2 + 1);
});

test('Jolt stuns: unit cannot attack on its next turn, then recovers', () => {
  const s = game();
  const v = put(s, 1, 't_vanilla33');
  play(s, 0, 'jolt', [ref(v)]);
  assert.equal(v.health, 2);
  s.active = 0;
  E.endTurn(s, db);
  assert.equal(E.canAttack(v), false);
  E.endTurn(s, db);
  E.endTurn(s, db);
  assert.equal(E.canAttack(v), true);
});

test('Frenzy lets a fresh unit attack', () => {
  const s = game();
  const u = play(s, 0, 't_vanilla22');
  play(s, 0, 'frenzy', [ref(u)]);
  assert.equal(u.attack, 4);
  assert.equal(E.canAttack(u), true);
});

test('Shockwave and Plaguebearer hit all enemies', () => {
  const s = game();
  const a = put(s, 1, 't_vanilla22');
  const b = put(s, 1, 't_vanilla33');
  play(s, 0, 'shockwave');
  assert.ok(!s.players[1].board.includes(a));
  assert.equal(b.health, 1);
  play(s, 0, 'plaguebearer');
  assert.equal(b.poison, 1);
  assert.equal(s.players[1].poison, 1);
});

test('On Death triggers chain (death burst kills other units)', () => {
  const s = game();
  const x = put(s, 1, 't_deathburst');
  const y = put(s, 0, 't_vanilla22');
  y.health = 1;
  play(s, 0, 't_destroy', [ref(x)]);
  assert.ok(!s.players[0].board.includes(y));
  assert.equal(s.players[0].hp, 24);
});

test('When Damaged and Ally Played triggers', () => {
  const s = game();
  const g = put(s, 0, 't_grow');
  const a = put(s, 1, 't_vanilla22');
  E.attack(s, db, g.uid, ref(a));
  assert.equal(g.attack, 2);
  const s2 = game();
  put(s2, 0, 't_rally');
  play(s2, 0, 't_vanilla22');
  assert.equal(s2.players[0].block, 2);
});

test('bounce returns a unit to its owner hand', () => {
  const s = game();
  const v = put(s, 1, 't_vanilla33');
  const h = s.players[1].hand.length;
  play(s, 0, 't_bounce', [ref(v)]);
  assert.ok(!s.players[1].board.includes(v));
  assert.equal(s.players[1].hand.length, h + 1);
});

test('two target slots: damage an enemy unit, heal a friendly', () => {
  const s = game();
  s.players[0].hp = 10;
  const v = put(s, 1, 't_vanilla33');
  play(s, 0, 't_twoslot', [ref(v), 'L0']);
  assert.equal(v.health, 2);
  assert.equal(s.players[0].hp, 13);
});

test('spells need a valid target; units fizzle without one', () => {
  const s = game();
  s.players[0].energy = 9;
  E.devGiveCard(s, db, 0, 'curse');
  const c = s.players[0].hand[s.players[0].hand.length - 1];
  assert.equal(E.playProblem(s, db, 0, c), 'No valid targets');
});

test('fatigue damage grows', () => {
  const s = game({ deck0: ['starter', 'starter', 'starter', 'starter'], rules: { deckOutLoses: false } });
  s.players[0].deck = [];
  s.active = 1;
  E.endTurn(s, db);
  assert.equal(s.players[0].hp, 24);
  E.endTurn(s, db);
  E.endTurn(s, db);
  assert.equal(s.players[0].hp, 22);
});

test('deck-out loses when the rule is on', () => {
  const s = game({ rules: { deckOutLoses: true } });
  s.players[0].deck = [];
  s.active = 1;
  E.endTurn(s, db);
  assert.equal(s.winner, 1);
  assert.equal(s.players[0].hp, 25);
});

test('a card that would draw you out cannot be played', () => {
  db.set('t_draw2', { id: 't_draw2', name: 'Draw2', faction: 'N', type: 'spell', cost: 0, abilities: [{ trigger: 'onPlay', effect: 'draw', amount: 2 }] });
  const s = game({ rules: { deckOutLoses: true } });
  E.devGiveCard(s, db, 0, 't_draw2');
  const c = s.players[0].hand[s.players[0].hand.length - 1];
  s.players[0].deck = s.players[0].deck.slice(0, 1);
  assert.match(E.playProblem(s, db, 0, c), /empty deck/);
  s.players[0].deck = filler.slice(0, 2).map((id, k) => ({ id, uid: 900 + k }));
  assert.equal(E.playProblem(s, db, 0, c), null);
});

test('no counter damage when the rule is off', () => {
  const s = game({ rules: { counterDamage: false } });
  const a = put(s, 0, 't_vanilla33');
  const b = put(s, 1, 't_vanilla33');
  assert.equal(E.attack(s, db, a.uid, ref(b)), true);
  assert.equal(a.health, 3);
  assert.ok(!s.players[1].board.includes(b), 'defender died');
});

test('second player gets a Spark', () => {
  const s = E.createGame(db, { mulligan: false }, { decks: [filler, filler], firstPlayer: 0, seed: 3 });
  assert.ok(s.players[1].hand.some((c) => c.id === 'spark'));
  assert.ok(!s.players[0].hand.some((c) => c.id === 'spark'));
});

test('generated card text reads correctly', () => {
  assert.equal(cardText(db.get('jolt'), db), 'Deal 1 damage to an enemy unit. Stun it.');
  assert.equal(cardText(db.get('caller'), db), 'On Play: Summon two 1/1 Tokens.');
  assert.equal(cardText(db.get('t_rally'), db), 'Whenever you play another unit, gain 2 Block.');
});

test('AI finishes a whole game against itself', () => {
  const decks = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'decks.json'), 'utf8'));
  const s = E.createGame(db, {}, { decks: [E.expandDeck(decks[0].cards, db), E.expandDeck(decks[1].cards, db)], seed: 42 });
  E.mulligan(s, db, 0, []);
  E.mulligan(s, db, 1, []);
  let n = 0;
  while (s.winner === null && n++ < 3000) E.applyAction(s, db, chooseAction(s, db));
  assert.notEqual(s.winner, null);
});

test('every difficulty level finishes a game with only legal actions', () => {
  const decks = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'decks.json'), 'utf8'));
  for (const level of Object.keys(AI_LEVELS)) {
    const s = E.createGame(db, {}, { decks: [E.expandDeck(decks[0].cards, db), E.expandDeck(decks[3].cards, db)], seed: 11 });
    const ais = [createAi(level, { seed: 1 }), createAi(level, { seed: 2 })];
    E.mulligan(s, db, 0, ais[0].mulligan(s, db, 0));
    E.mulligan(s, db, 1, ais[1].mulligan(s, db, 1));
    let n = 0;
    while (s.winner === null && n++ < 3000) {
      const a = ais[s.active].chooseAction(s, db);
      assert.equal(E.applyAction(s, db, a), true, `${level} chose an illegal action: ${JSON.stringify(a)}`);
    }
    assert.notEqual(s.winner, null, `${level} game did not finish`);
  }
});

/** A copy of `s` where only what the active player can't see differs: which of the opponent's
 *  remaining cards are in their hand, the order of both decks, and the random number state. */
function reshuffleHidden(s) {
  const me = s.active;
  const other = E.cloneState(s);
  const o = other.players[1 - me];
  const hidden = o.hand.filter((c) => !c.revealed);
  const swapped = o.deck.slice(0, hidden.length);
  o.deck = [...hidden, ...o.deck.slice(hidden.length)].reverse();
  o.hand = [...o.hand.filter((c) => c.revealed), ...swapped];
  other.players[me].deck.reverse();
  other.rng = (s.rng ^ 0xdeadbeef) >>> 0;
  return { other, hidden: hidden.length };
}

test('Extreme does not peek at hidden cards', () => {
  const decks = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'decks.json'), 'utf8'));
  const s = E.createGame(db, { mulligan: false }, { decks: [E.expandDeck(decks[2].cards, db), E.expandDeck(decks[1].cards, db)], seed: 5 });
  const uids = (cards) => cards.map((c) => c.uid);
  let checked = 0;
  while (s.winner === null && checked < 10) {
    E.applyAction(s, db, chooseAction(s, db));
    if (s.turn < 5 || s.winner !== null || E.legalActions(s, db).length < 3) continue;
    const { other, hidden } = reshuffleHidden(s);
    if (!hidden) continue;
    const me = s.active;
    // What Extreme imagines must be exactly the same whichever version of the truth it is given...
    const d1 = determinize(s, me, { rng: 9 });
    const d2 = determinize(other, me, { rng: 9 });
    for (const i of [0, 1]) {
      assert.deepEqual(uids(d1.players[i].hand), uids(d2.players[i].hand));
      assert.deepEqual(uids(d1.players[i].deck), uids(d2.players[i].deck));
    }
    assert.equal(d1.rng, d2.rng);
    // ...and so must what it decides.
    assert.deepEqual(createAi('extreme', { seed: 3 }).chooseAction(s, db), createAi('extreme', { seed: 3 }).chooseAction(other, db));
    checked++;
  }
  assert.equal(checked, 10);
});

test('Extreme solves every AI puzzle', () => {
  const pdb = puzzleDb();
  const failed = PUZZLES.filter((p) => !runPuzzle(p, 'extreme', pdb).solved).map((p) => p.id);
  assert.deepEqual(failed, []);
});

// ---------------------------------------------------------------- run

let failed = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log('  ok   ' + name);
  } catch (e) {
    failed++;
    console.log('  FAIL ' + name + '\n       ' + (e && e.message));
  }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
