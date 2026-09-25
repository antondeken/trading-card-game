// Computer-vs-computer simulation and the statistics used to spot unbalanced cards.
// Used by the in-browser simulator (via simworker.js) and by tools/simulate.js.

import { createGame, applyAction, mulligan, expandDeck, mergeRules } from './engine.js';
import { createAi } from './players.js';
import { randomDeck, deckFactions } from './decks.js';
import { nextRandom, randomSeed } from './rng.js';

/**
 * Play one full AI-vs-AI game. `decks` are deck objects ({ name, cards: {id: n} }).
 * `ai` is the level (or spec string, see players.js) for each seat.
 */
export function playAiGame(db, rules, decks, { seed = randomSeed(), ai = ['normal', 'normal'], firstPlayer = 'random' } = {}) {
  const s = createGame(db, rules, {
    decks: decks.map((d) => expandDeck(d.cards, db)),
    names: decks.map((d, i) => `P${i + 1}`),
    controllers: ['ai', 'ai'],
    seed,
    firstPlayer,
    record: true,
    quiet: true,
  });
  const players = ai.map((spec, k) => createAi(spec, { seed: ((seed ^ 0xa5a5a5a5) + k * 0x9e3779b9) >>> 0 }));
  if (s.phase === 'mulligan') {
    mulligan(s, db, 0, players[0].mulligan(s, db, 0));
    mulligan(s, db, 1, players[1].mulligan(s, db, 1));
  }
  let steps = 0;
  while (s.winner === null && steps++ < 4000) {
    const a = players[s.active].chooseAction(s, db);
    if (applyAction(s, db, a) !== true && a.type !== 'end') applyAction(s, db, { type: 'end' });
  }
  return {
    winner: s.winner === null ? 'draw' : s.winner,
    turns: s.turn,
    first: s.firstPlayer,
    hp: s.players.map((p) => p.hp),
    stats: s.players.map((p) => p.stats),
  };
}

/** Yields [deckA, deckB] pairs for a simulation run. */
export function* matchups({ mode, decks, cards, rules, games, seed }) {
  const holder = { rng: seed >>> 0 };
  if (mode === 'random') {
    for (let g = 0; g < games; g++) yield [randomDeck(cards, rules, holder), randomDeck(cards, rules, holder)];
    return;
  }
  if (mode === 'h2h') {
    for (let g = 0; g < games; g++) yield [decks[0], decks[1]];
    return;
  }
  // round robin: `games` per pairing, no mirrors
  for (let g = 0; g < games; g++) {
    for (let a = 0; a < decks.length; a++) {
      for (let b = a + 1; b < decks.length; b++) yield g % 2 ? [decks[b], decks[a]] : [decks[a], decks[b]];
    }
  }
}

export function totalGames({ mode, decks, games }) {
  if (mode === 'rr') return (games * decks.length * (decks.length - 1)) / 2;
  return games;
}

export function newAggregate() {
  return { games: 0, draws: 0, firstWins: 0, turnSum: 0, decks: {}, factions: {}, match: {}, cards: {} };
}

/** Add the counts in `from` into `into` (used to combine results from several threads). */
export function mergeAggregate(into, from) {
  const add = (a, b) => {
    for (const k in b) {
      if (typeof b[k] === 'number') a[k] = (a[k] || 0) + b[k];
      else add((a[k] ||= {}), b[k]);
    }
  };
  add(into, from);
  return into;
}

/**
 * Every game of a simulation in order: { index, pair, seed }. Threads each play the games
 * whose index matches their shard, so the results don't depend on how many threads ran.
 */
export function* simGames(cards, rules, cfg, seed) {
  const holder = { rng: (seed ^ 0x1234567) >>> 0 };
  let index = 0;
  for (const pair of matchups({ ...cfg, cards, rules, seed })) {
    yield { index: index++, pair, seed: (nextRandom(holder) * 4294967296) >>> 0 };
  }
}

export function addResult(agg, res, decks, db) {
  agg.games++;
  agg.turnSum += res.turns;
  if (res.winner === 'draw') agg.draws++;
  else if (res.winner === res.first) agg.firstWins++;
  for (let k = 0; k < 2; k++) {
    const deck = decks[k];
    const win = res.winner === 'draw' ? 0.5 : res.winner === k ? 1 : 0;
    const dRow = (agg.decks[deck.name] ||= { games: 0, wins: 0 });
    dRow.games++;
    dRow.wins += win;
    for (const f of deckFactions(deck, db)) {
      const fRow = (agg.factions[f] ||= { games: 0, wins: 0 });
      fRow.games++;
      fRow.wins += win;
    }
    const opp = decks[1 - k].name;
    const m = ((agg.match[deck.name] ||= {})[opp] ||= { games: 0, wins: 0 });
    m.games++;
    m.wins += win;
    const st = res.stats[k];
    for (const id of Object.keys(deck.cards)) {
      const c = (agg.cards[id] ||= {
        included: 0, incWins: 0, drawn: 0, drawnWins: 0, notDrawn: 0, notDrawnWins: 0, played: 0, playedWins: 0, copiesPlayed: 0, roundSum: 0,
      });
      c.included++;
      c.incWins += win;
      if (st.drawn[id]) {
        c.drawn++;
        c.drawnWins += win;
      } else {
        c.notDrawn++;
        c.notDrawnWins += win;
      }
      if (st.played[id]) {
        c.played++;
        c.playedWins += win;
        c.copiesPlayed += st.played[id];
        c.roundSum += st.playRound[id];
      }
    }
  }
}

export const MIN_SAMPLE = 40; // games where the card was drawn
export const MIN_NOT_DRAWN = 15; // games where it was in the deck but never drawn

/** Turn raw counts into rows the UI/CLI can show. */
export function summarize(agg, db) {
  const pct = (w, g) => (g ? w / g : null);
  const cards = Object.entries(agg.cards).map(([id, c]) => {
    const d = db.get(id) || { name: id, faction: '?', cost: 0, type: '?' };
    const gih = pct(c.drawnWins, c.drawn);
    const gns = pct(c.notDrawnWins, c.notDrawn);
    return {
      id,
      name: d.name,
      faction: d.faction,
      cost: d.cost,
      type: d.type,
      games: c.included,
      incWR: pct(c.incWins, c.included),
      drawn: c.drawn,
      gihWR: gih,
      gnsWR: gns,
      iwd: gih != null && gns != null ? gih - gns : null,
      playRate: pct(c.played, c.drawn),
      avgRound: c.played ? c.roundSum / c.played : null,
      flags: [],
    };
  });
  const enough = (r) => r.iwd != null && r.drawn >= MIN_SAMPLE && r.games - r.drawn >= MIN_NOT_DRAWN;
  const sampled = cards.filter(enough);
  const meanIwd = sampled.length ? sampled.reduce((a, r) => a + r.iwd, 0) / sampled.length : 0;
  for (const r of cards) {
    if (!enough(r)) {
      r.flags.push('low data');
      continue;
    }
    r.relIwd = r.iwd - meanIwd;
    if (r.relIwd >= 0.06) r.flags.push('strong');
    else if (r.relIwd <= -0.06) r.flags.push('weak');
    if (r.playRate != null && r.playRate < 0.5) r.flags.push('rarely played');
  }
  cards.sort((a, b) => (b.relIwd ?? -9) - (a.relIwd ?? -9));
  const rows = (obj) =>
    Object.entries(obj)
      .map(([name, r]) => ({ name, games: r.games, wins: r.wins, wr: pct(r.wins, r.games) }))
      .sort((a, b) => b.wr - a.wr);
  return {
    games: agg.games,
    draws: agg.draws,
    firstWR: agg.games - agg.draws ? agg.firstWins / (agg.games - agg.draws) : null,
    avgRounds: agg.games ? agg.turnSum / agg.games / 2 : 0,
    meanIwd,
    decks: rows(agg.decks),
    factions: rows(agg.factions),
    match: agg.match,
    cards,
  };
}

/**
 * Run a simulation (or one shard of it) synchronously. `onProgress(done, agg)` is optional and
 * may return true to stop early. cfg.ai: the level for both seats (default 'normal').
 */
export function runSimulation(db, cards, rules, cfg, onProgress, { shard = 0, shards = 1 } = {}) {
  const r = mergeRules(rules);
  const agg = newAggregate();
  const seed = cfg.seed ?? randomSeed();
  const ai = cfg.ai || 'normal';
  let done = 0;
  for (const g of simGames(cards, r, cfg, seed)) {
    if (g.index % shards !== shard) continue;
    const res = playAiGame(db, r, g.pair, { seed: g.seed, ai: [ai, ai] });
    addResult(agg, res, g.pair, db);
    done++;
    if (onProgress && onProgress(done, agg)) break;
  }
  return agg;
}
