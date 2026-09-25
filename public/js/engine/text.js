// Generates rules text from card data, so the text on a card always matches what it does.

import { KEYWORDS, TRIGGERS, TARGETS } from './defs.js';

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n) => WORDS[n] || String(n);
const signed = (n) => (n >= 0 ? '+' + n : String(n));

export function keywordLine(def) {
  const kw = def.keywords || {};
  return Object.keys(KEYWORDS)
    .filter((k) => kw[k])
    .map((k) => (KEYWORDS[k].valued ? `${KEYWORDS[k].name} ${kw[k]}` : KEYWORDS[k].name))
    .join('. ');
}

function targetPhrase(target, def, trigger, mentioned) {
  const t = TARGETS[target];
  if (!t) return '(no target)';
  if (t.chosen) {
    if (mentioned.has(target)) return 'it';
    mentioned.add(target);
    if (trigger !== 'onPlay') return t.randomText;
    return def.type === 'unit' && t.unitText ? t.unitText : t.text;
  }
  return t.text;
}

function effectPhrase(ab, def, db, trigger, mentioned) {
  const n = ab.amount == null || ab.amount === '' ? 1 : Number(ab.amount);
  const T = () => targetPhrase(ab.target, def, trigger, mentioned);
  switch (ab.effect) {
    case 'damage': return `deal ${n} damage to ${T()}`;
    case 'heal': return `restore ${n} Health to ${T()}`;
    case 'block': {
      const t = T();
      return t === 'your leader' ? `gain ${n} Block` : `give ${t} ${n} Block`;
    }
    case 'poison': return `apply ${n} Poison to ${T()}`;
    case 'doom': return `apply Doom ${n} to ${T()}`;
    case 'stun': return `stun ${T()}`;
    case 'buff': {
      const a = Number(ab.attack) || 0;
      const h = Number(ab.health) || 0;
      const what = a && h ? `${signed(a)}/${signed(h)}` : a ? `${signed(a)} Attack` : `${signed(h)} Health`;
      return `give ${T()} ${what}`;
    }
    case 'grant': {
      const k = KEYWORDS[ab.keyword];
      return `give ${T()} ${k ? k.name + (k.valued ? ' ' + n : '') : '(keyword)'}`;
    }
    case 'destroy': return `destroy ${T()}`;
    case 'bounce': return `return ${T()} to its owner's hand`;
    case 'cleanse': return `remove Poison, Doom and Stun from ${T()}`;
    case 'draw': return n === 1 ? 'draw a card' : `draw ${word(n)} cards`;
    case 'summon': {
      const d = db && db.get(ab.cardId);
      const what = d ? `${d.attack}/${d.health} ${d.name}` : '(unit)';
      return n === 1 ? `summon a ${what}` : `summon ${word(n)} ${what}s`;
    }
    case 'gainEnergy': return `gain ${n} Energy this turn`;
    case 'gainMaxEnergy': return `gain ${n} max Energy`;
  }
  return `(${ab.effect})`;
}

/** Rules text as an array of lines (keywords first, then one line per trigger). */
export function cardTextLines(def, db) {
  const lines = [];
  const kl = keywordLine(def);
  if (kl) lines.push(kl + '.');
  const groups = [];
  for (const ab of def.abilities || []) {
    let g = groups.find((x) => x.trigger === ab.trigger);
    if (!g) groups.push((g = { trigger: ab.trigger, abs: [] }));
    g.abs.push(ab);
  }
  for (const g of groups) {
    const mentioned = new Set();
    const parts = g.abs.map((ab) => effectPhrase(ab, def, db, g.trigger, mentioned));
    const t = TRIGGERS[g.trigger] || { label: g.trigger };
    if (def.type === 'spell' && g.trigger === 'onPlay') {
      lines.push(parts.map(cap).join('. ') + '.');
    } else if (t.lead) {
      lines.push(`${t.lead}, ${parts.join('. ')}.`.replace(/\. ([a-z])/g, (m, c) => '. ' + c.toUpperCase()));
    } else {
      lines.push(`${t.label}: ${parts.map(cap).join('. ')}.`);
    }
  }
  return lines;
}

export function cardText(def, db) {
  return cardTextLines(def, db).join(' ');
}
