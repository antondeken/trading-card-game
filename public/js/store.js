// App-wide data: cards, decks and rules, loaded from and saved to the local server.

import { buildDb, mergeRules } from './engine/engine.js';

export const store = {
  cards: [],
  decks: [],
  rules: mergeRules({}),
  db: new Map(),
  pendingTest: null, // card id to playtest when the Play view opens
};

async function api(name, method = 'GET', body) {
  const res = await fetch(`/api/${name}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${name} failed: ${await res.text()}`);
  return res.json();
}

export async function loadAll() {
  const [cards, decks, rules] = await Promise.all([api('cards'), api('decks'), api('rules')]);
  store.cards = cards;
  store.decks = decks;
  store.rules = mergeRules(rules);
  store.db = buildDb(cards);
}

export async function saveCards(cards) {
  await api('cards', 'PUT', cards);
  store.cards = cards;
  store.db = buildDb(cards);
}

export async function saveDecks(decks) {
  await api('decks', 'PUT', decks);
  store.decks = decks;
}

export async function saveRules(rules) {
  await api('rules', 'PUT', rules);
  store.rules = mergeRules(rules);
}

export const collectible = () => store.cards.filter((c) => c.collectible !== false);

export function sortCards(list) {
  const order = { A: 0, B: 1, C: 2, D: 3, N: 4 };
  return list.slice().sort((a, b) => (order[a.faction] ?? 9) - (order[b.faction] ?? 9) || a.cost - b.cost || a.name.localeCompare(b.name));
}
