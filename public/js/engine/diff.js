// Compares two saved states ({ cards, decks, rules }) and describes what changed.
// Used by the server when it records history and by the History tab for previews.

import { cardText } from './text.js';
import { buildDb } from './engine.js';

// JSON with sorted keys, so key order never counts as a change.
function stable(v) {
  return JSON.stringify(v, (k, x) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x,
  );
}

export const sameValue = (a, b) => stable(a) === stable(b);

export function sameState(a, b) {
  return sameValue(a.cards, b.cards) && sameValue(a.decks, b.decks) && sameValue(a.rules, b.rules);
}

function show(v) {
  if (v === undefined || v === null || v === '') return '—';
  if (v === true) return 'on';
  if (v === false) return 'off';
  if (typeof v === 'object') return stable(v);
  const s = String(v);
  return s.length > 140 ? s.slice(0, 137) + '…' : s;
}

function humanize(key) {
  const s = key.replace(/([A-Z])/g, ' $1').toLowerCase();
  return s[0].toUpperCase() + s.slice(1);
}

function textOf(card, db) {
  try {
    return cardText(card, db);
  } catch {
    return '';
  }
}

function describeCard(c, db) {
  const stats = c.type === 'unit' ? ` ${c.attack}/${c.health}` : '';
  return `${c.cost}-cost ${c.faction} ${c.type}${stats}`;
}

const CARD_FIELDS = [
  ['name', 'Name'],
  ['faction', 'Faction'],
  ['type', 'Type'],
  ['cost', 'Cost'],
  ['attack', 'Attack'],
  ['health', 'Health'],
  ['collectible', 'Collectible'],
];
const CARD_KNOWN = new Set([...CARD_FIELDS.map(([k]) => k), 'id', 'keywords', 'abilities', 'notes']);

function diffCards(before, after) {
  const out = [];
  const dbA = buildDb(before);
  const dbB = buildDb(after);
  for (const b of after) {
    const a = dbA.get(b.id);
    if (!a) {
      const details = [{ label: 'Card', to: describeCard(b) }];
      const t = textOf(b, dbB);
      if (t) details.push({ label: 'Text', to: t });
      out.push({ kind: 'card', op: 'added', id: b.id, name: b.name, details });
      continue;
    }
    if (sameValue(a, b)) continue;
    const details = [];
    for (const [k, label] of CARD_FIELDS) {
      if (!sameValue(a[k], b[k])) details.push({ label, from: show(a[k]), to: show(b[k]) });
    }
    const ta = textOf(a, dbA);
    const tb = textOf(b, dbB);
    if (ta !== tb) details.push({ label: 'Text', from: show(ta), to: show(tb) });
    else if (!sameValue(a.keywords, b.keywords) || !sameValue(a.abilities, b.abilities)) details.push({ label: 'Abilities', from: 'edited', to: 'edited' });
    if (!sameValue(a.notes, b.notes)) details.push({ label: 'Designer notes', from: show(a.notes), to: show(b.notes) });
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!CARD_KNOWN.has(k) && !sameValue(a[k], b[k])) details.push({ label: humanize(k), from: show(a[k]), to: show(b[k]) });
    }
    out.push({ kind: 'card', op: 'changed', id: b.id, name: b.name, details });
  }
  for (const a of before) {
    if (!dbB.has(a.id)) {
      const details = [{ label: 'Card', from: describeCard(a) }];
      const t = textOf(a, dbA);
      if (t) details.push({ label: 'Text', from: t });
      out.push({ kind: 'card', op: 'removed', id: a.id, name: a.name, details });
    }
  }
  return out;
}

const deckTotal = (d) => Object.values(d.cards || {}).reduce((s, n) => s + n, 0);

function diffDecks(before, after, names) {
  const out = [];
  const byId = new Map(before.map((d) => [d.id, d]));
  const afterIds = new Set(after.map((d) => d.id));
  for (const b of after) {
    const a = byId.get(b.id);
    if (!a) {
      out.push({ kind: 'deck', op: 'added', id: b.id, name: b.name, details: [{ label: 'Cards', to: `${deckTotal(b)} cards` }] });
      continue;
    }
    if (sameValue(a, b)) continue;
    const details = [];
    if (a.name !== b.name) details.push({ label: 'Name', from: show(a.name), to: show(b.name) });
    const ca = a.cards || {};
    const cb = b.cards || {};
    const moves = [];
    for (const id of new Set([...Object.keys(ca), ...Object.keys(cb)])) {
      const d = (cb[id] || 0) - (ca[id] || 0);
      if (d) moves.push(`${names.get(id) || id} ${d > 0 ? '+' + d : '−' + -d}`);
    }
    if (moves.length) details.push({ label: 'Cards', to: moves.join(', ') });
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!['id', 'name', 'cards'].includes(k) && !sameValue(a[k], b[k])) details.push({ label: humanize(k), from: show(a[k]), to: show(b[k]) });
    }
    out.push({ kind: 'deck', op: 'changed', id: b.id, name: b.name, details });
  }
  for (const a of before) {
    if (!afterIds.has(a.id)) out.push({ kind: 'deck', op: 'removed', id: a.id, name: a.name, details: [{ label: 'Cards', from: `${deckTotal(a)} cards` }] });
  }
  return out;
}

function diffRules(a, b) {
  a = a || {};
  b = b || {};
  const details = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'factions' || sameValue(a[k], b[k])) continue;
    details.push({ label: humanize(k), from: show(a[k]), to: show(b[k]) });
  }
  const fa = a.factions || {};
  const fb = b.factions || {};
  for (const key of new Set([...Object.keys(fa), ...Object.keys(fb)])) {
    for (const field of new Set([...Object.keys(fa[key] || {}), ...Object.keys(fb[key] || {})])) {
      const x = (fa[key] || {})[field];
      const y = (fb[key] || {})[field];
      if (!sameValue(x, y)) details.push({ label: `Faction ${key} ${field}`, from: show(x), to: show(y) });
    }
  }
  return details.length ? [{ kind: 'rules', op: 'changed', id: 'rules', name: 'game settings', details }] : [];
}

/** List of changes that turn state `before` into state `after`. */
export function diffStates(before, after) {
  const names = new Map([...before.cards, ...after.cards].map((c) => [c.id, c.name]));
  return [...diffCards(before.cards, after.cards), ...diffDecks(before.decks, after.decks, names), ...diffRules(before.rules, after.rules)];
}

const VERB = { added: 'Added', removed: 'Deleted', changed: 'Edited' };

/** One-line description of a list of changes, e.g. "Bolt: Cost 2 → 3" or "Edited Bolt, Striker and 2 more". */
export function summarize(changes) {
  if (!changes || !changes.length) return 'No changes';
  const phrase = (c) => (c.kind === 'rules' ? 'Changed game settings' : `${VERB[c.op]} ${c.kind} ${c.name}`);
  if (changes.length === 1) {
    const c = changes[0];
    const d = c.details[0];
    if (c.op === 'changed' && c.details.length === 1 && d.from != null && d.from.length + d.to.length < 40) {
      return `${c.kind === 'rules' ? 'Settings' : c.name}: ${d.label} ${d.from} → ${d.to}`;
    }
    return phrase(c);
  }
  const shown = changes.slice(0, 2).map((c) => (c.kind === 'rules' ? 'game settings' : c.name));
  const verbs = new Set(changes.map((c) => c.op));
  const verb = verbs.size === 1 ? VERB[changes[0].op] : 'Changed';
  return `${verb} ${shown.join(', ')}${changes.length > 2 ? ` and ${changes.length - 2} more` : ''}`;
}
