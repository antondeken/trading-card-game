// HTML for cards, plus the glossary used by tooltips.

import { store } from '../store.js';
import { cardTextLines } from '../engine/text.js';
import { KEYWORDS, STATUSES, TRIGGERS } from '../engine/defs.js';
import { esc, factionOf } from './common.js';

const TERMS = [
  ...Object.values(KEYWORDS).map((k) => k.name),
  ...Object.values(STATUSES).map((s) => s.name),
  ...Object.values(TRIGGERS).map((t) => t.label),
  'Stunned',
];
const TERM_RE = new RegExp(`\\b(${TERMS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'g');

/** Escape a line of rules text and bold the game terms in it. */
export function fmtRules(line) {
  return esc(line).replace(TERM_RE, '<b>$1</b>');
}

/**
 * opts: size ('sm' | 'md' | 'lg'), cls, attrs (raw attribute string), badge (text in the corner),
 *       tip (false to disable the hover tooltip)
 */
export function cardHtml(def, opts = {}) {
  const f = factionOf(def.faction);
  const size = opts.size || 'md';
  const lines = cardTextLines(def, store.db);
  const cls = ['card', 'card-' + size, 'type-' + def.type, opts.cls || ''].join(' ');
  const tip = opts.tip === false ? '' : `data-tip="card:${esc(def.id)}"`;
  const isUnit = def.type === 'unit';
  return `<div class="${cls}" style="--fc:${f.color}" ${tip} ${opts.attrs || ''}>
    <div class="c-head"><div class="c-cost" title="Energy cost">${def.cost}</div><div class="c-name">${esc(def.name)}</div></div>
    <div class="c-art"><span class="c-glyph">${isUnit ? '' : '✦'}</span><span class="c-fac">${esc(def.faction)}</span></div>
    <div class="c-type">${isUnit ? 'Unit' : 'Spell'} · ${esc(f.name)}${def.collectible === false ? ' · Token' : ''}</div>
    <div class="c-text">${lines.map((l) => `<p>${fmtRules(l)}</p>`).join('') || '<p class="c-vanilla">&nbsp;</p>'}</div>
    ${isUnit ? `<div class="c-atk" title="Attack">${def.attack}</div><div class="c-hp" title="Health">${def.health}</div>` : ''}
    ${opts.badge != null ? `<div class="c-badge">${opts.badge}</div>` : ''}
  </div>`;
}

/** Glossary entries for every term that appears in a card (and optional extra keyword keys). */
export function glossaryFor(def, extraKeys = []) {
  const text = cardTextLines(def, store.db).join(' ') + ' ' + extraKeys.join(' ');
  const out = [];
  for (const [k, v] of Object.entries(KEYWORDS)) if (text.includes(v.name) || extraKeys.includes(k)) out.push([v.name, v.desc]);
  for (const [k, v] of Object.entries(STATUSES)) if (text.includes(v.name) || extraKeys.includes(k)) out.push([v.name, v.desc]);
  for (const v of Object.values(TRIGGERS)) if (text.includes(v.lead || v.label + ':')) out.push([v.label, v.desc]);
  return out;
}

export function glossaryHtml(entries) {
  if (!entries.length) return '';
  return `<dl class="gloss">${entries.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('')}</dl>`;
}
