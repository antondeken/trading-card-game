// Deck helpers shared by the deck builder, the game setup and the simulator.

import { randInt, shuffle } from './rng.js';

export function deckSize(deck) {
  return Object.values(deck.cards || {}).reduce((a, b) => a + b, 0);
}

export function deckFactions(deck, db) {
  const f = new Set();
  for (const id of Object.keys(deck.cards || {})) {
    const d = db.get(id);
    if (d && d.faction !== 'N') f.add(d.faction);
  }
  return [...f].sort();
}

/** Returns a list of human-readable problems; empty means the deck is legal. */
export function validateDeck(deck, db, rules) {
  const problems = [];
  const size = deckSize(deck);
  if (size !== rules.deckSize) problems.push(`Deck has ${size} cards; it needs exactly ${rules.deckSize}.`);
  for (const [id, n] of Object.entries(deck.cards || {})) {
    const d = db.get(id);
    if (!d) problems.push(`Unknown card "${id}" (deleted?).`);
    else if (d.collectible === false) problems.push(`${d.name} is a token and can't be put in decks.`);
    else if (n > rules.maxCopies) problems.push(`${d.name}: ${n} copies (max ${rules.maxCopies}).`);
  }
  const f = deckFactions(deck, db);
  if (f.length > rules.maxFactionsPerDeck) {
    problems.push(`Uses ${f.length} factions (${f.join(', ')}); the limit is ${rules.maxFactionsPerDeck} plus Neutral.`);
  }
  return problems;
}

/**
 * Build a random legal deck: pick up to `maxFactionsPerDeck` factions, then fill with a
 * curve-weighted mix of their cards plus Neutral cards.
 */
export function randomDeck(cards, rules, holder, forceFaction = null) {
  const pool = cards.filter((c) => c.collectible !== false);
  const factions = [...new Set(pool.map((c) => c.faction).filter((f) => f !== 'N'))];
  shuffle(holder, factions);
  let picked = factions.slice(0, Math.max(1, rules.maxFactionsPerDeck));
  if (forceFaction && forceFaction !== 'N' && !picked.includes(forceFaction)) {
    picked = [forceFaction, ...picked.slice(0, Math.max(0, rules.maxFactionsPerDeck - 1))];
  }
  const allowed = pool.filter((c) => c.faction === 'N' || picked.includes(c.faction));
  shuffle(holder, allowed);
  const target = rules.deckSize;
  const uniques = Math.min(allowed.length, Math.max(Math.ceil(target / rules.maxCopies), 8 + randInt(holder, 5)));
  const chosen = allowed.slice(0, uniques);
  const counts = {};
  let total = 0;
  const weight = (c) => (c.cost <= 2 ? 1.4 : c.cost <= 4 ? 1.2 : c.cost <= 6 ? 0.8 : 0.5);
  let guard = 0;
  while (total < target && guard++ < 10000) {
    let open = chosen.filter((c) => (counts[c.id] || 0) < rules.maxCopies);
    if (!open.length) {
      const extra = allowed.find((c) => !chosen.includes(c));
      if (!extra) break;
      chosen.push(extra);
      continue;
    }
    const sum = open.reduce((a, c) => a + weight(c), 0);
    let roll = (randInt(holder, 1e9) / 1e9) * sum;
    let pick = open[open.length - 1];
    for (const c of open) {
      roll -= weight(c);
      if (roll <= 0) { pick = c; break; }
    }
    counts[pick.id] = (counts[pick.id] || 0) + 1;
    total++;
  }
  const label = [...picked].sort().join('+');
  return { id: 'random-' + label, name: `Random ${label}`, cards: counts, random: true };
}
