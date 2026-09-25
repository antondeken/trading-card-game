// Card editor: create and change cards from building blocks (keywords, triggers, effects,
// targets). Rules text is generated from the data. Saves to data/cards.json.

import { store, saveCards, saveDecks, sortCards } from '../store.js';
import { KEYWORDS, TRIGGERS, EFFECTS, TARGETS } from '../engine/defs.js';
import { getTargetSlots } from '../engine/engine.js';
import { cardHtml, glossaryFor, glossaryHtml } from './cardview.js';
import { esc, toast, factionOf, factionKeys, slugify } from './common.js';

let root = null;
let draft = null;
let isNew = false;
let dirty = false;
let listFilter = { q: '', faction: 'all' };

const blankCard = () => ({ id: '', name: 'New card', faction: 'N', type: 'unit', cost: 2, attack: 2, health: 2, keywords: {}, abilities: [], notes: '' });

export function mount(el) {
  root = el;
  if (store.editCard) {
    if (store.db.has(store.editCard) && (!dirty || confirm('Discard unsaved changes to the card you were editing?'))) load(store.editCard);
    store.editCard = null;
  }
  if (!draft) {
    const first = sortCards(store.cards)[0];
    if (first) load(first.id);
    else newCard();
  }
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  render();
}

export function unmount() {
  root = null;
}

export function isDirty() {
  return dirty;
}

function load(id) {
  const c = store.db.get(id);
  draft = JSON.parse(JSON.stringify({ keywords: {}, abilities: [], notes: '', ...c }));
  isNew = false;
  dirty = false;
}

function newCard() {
  draft = blankCard();
  isNew = true;
  dirty = true;
}

// ------------------------------------------------------------------ rendering

function render() {
  if (!root) return;
  root.innerHTML = `
  <div class="editor">
    <aside class="panel card-list">${listHtml()}</aside>
    <section class="panel card-form">${formHtml()}</section>
    <aside class="panel card-preview" id="preview">${previewHtml()}</aside>
  </div>`;
}

function listHtml() {
  let cards = sortCards(store.cards);
  if (listFilter.faction !== 'all') cards = cards.filter((c) => c.faction === listFilter.faction);
  if (listFilter.q) cards = cards.filter((c) => c.name.toLowerCase().includes(listFilter.q.toLowerCase()));
  const nCollect = store.cards.filter((c) => c.collectible !== false).length;
  return `
    <div class="panel-head"><h2>Cards</h2><button class="btn small primary" data-act="new">+ New card</button></div>
    <div class="muted small">${nCollect} collectible · ${store.cards.length - nCollect} tokens</div>
    <input type="search" id="list-q" placeholder="Search…" value="${esc(listFilter.q)}">
    <div class="chips">${['all', ...factionKeys()]
      .map((k) => `<button class="chip ${listFilter.faction === k ? 'on' : ''}" data-lf="${k}" ${k !== 'all' ? `style="--fc:${factionOf(k).color}"` : ''}>${k === 'all' ? 'All' : esc(k)}</button>`)
      .join('')}</div>
    <ul class="cl">${cards
      .map(
        (c) => `<li class="${!isNew && c.id === draft.id ? 'on' : ''}" data-card="${esc(c.id)}" style="--fc:${factionOf(c.faction).color}" data-tip="card:${esc(c.id)}">
          <span class="cl-cost">${c.cost}</span>
          <span class="cl-name">${esc(c.name)}${c.collectible === false ? ' <em>token</em>' : ''}</span>
          <span class="cl-stats">${c.type === 'unit' ? `${c.attack}/${c.health}` : 'spell'}</span>
        </li>`
      )
      .join('')}</ul>`;
}

function num(field, value, label, min = 0, max = 99) {
  return `<label class="numf"><span>${label}</span><input type="number" data-f="${field}" value="${esc(value)}" min="${min}" max="${max}"></label>`;
}

function formHtml() {
  const d = draft;
  const isUnit = d.type === 'unit';
  const kwHtml = Object.entries(KEYWORDS)
    .map(([k, v]) => {
      const on = !!d.keywords[k];
      return `<label class="kwcheck ${on ? 'on' : ''}" title="${esc(v.desc)}"><input type="checkbox" data-kw="${k}" ${on ? 'checked' : ''}> ${v.name}${
        v.valued ? ` <input type="number" class="tiny" data-kwv="${k}" value="${on ? d.keywords[k] : 1}" min="1" max="9">` : ''
      }</label>`;
    })
    .join('');
  return `
    <div class="panel-head"><h2>${isNew ? 'New card' : 'Edit card'}</h2>
      <div class="head-actions">
        <button class="btn primary" data-act="save">${dirty ? 'Save •' : 'Save'}</button>
        <button class="btn" data-act="test" title="Start a game vs the computer with 2 copies of this card in your hand">Playtest</button>
        <button class="btn" data-act="duplicate">Duplicate</button>
        ${isNew ? '' : '<button class="btn" data-act="revert">Revert</button><button class="btn danger" data-act="delete">Delete</button>'}
      </div>
    </div>
    <div class="form-grid">
      <label class="wide"><span>Name</span><input data-f="name" value="${esc(d.name)}"></label>
      <label><span>ID ${isNew ? '' : '(fixed)'}</span><input data-f="id" value="${esc(d.id)}" placeholder="${esc(slugify(d.name))}" ${isNew ? '' : 'disabled'}></label>
      <label><span>Faction</span><select data-f="faction">${factionKeys().map((k) => `<option value="${k}" ${d.faction === k ? 'selected' : ''}>${esc(factionOf(k).name)}</option>`).join('')}</select></label>
      <label><span>Type</span><select data-f="type"><option value="unit" ${isUnit ? 'selected' : ''}>Unit</option><option value="spell" ${!isUnit ? 'selected' : ''}>Spell</option></select></label>
      <div class="nums">${num('cost', d.cost, 'Cost')}${isUnit ? num('attack', d.attack, 'Attack') + num('health', d.health, 'Health', 1) : ''}</div>
      <label class="check wide"><input type="checkbox" data-f="collectible" ${d.collectible !== false ? 'checked' : ''}> Collectible (untick for tokens that only get created by other cards)</label>
    </div>
    ${isUnit ? `<h3>Keywords</h3><div class="kwgrid">${kwHtml}</div>` : ''}
    <h3>Abilities</h3>
    <div class="abilities">${d.abilities.map((ab, i) => abilityRow(ab, i)).join('') || '<p class="muted small">No abilities. ' + (isUnit ? 'A plain unit is fine.' : 'A spell needs at least one.') + '</p>'}</div>
    <button class="btn small" data-act="add-ab">+ Add ability</button>
    <p class="muted small">Only <b>On Play</b> abilities let the player choose targets. Chosen targets on other triggers are picked at random.
    Two effects on the same trigger that choose the same kind of target hit the same one ("…Stun it").</p>
    <h3>Designer notes</h3>
    <textarea data-f="notes" rows="3" placeholder="Why this card exists, balance history…">${esc(d.notes || '')}</textarea>`;
}

function targetOptions(ab) {
  const eff = EFFECTS[ab.effect];
  const out = [];
  for (const [k, t] of Object.entries(TARGETS)) {
    if (draft.type === 'spell' && t.needsUnit) continue;
    if (!eff.leaders && t.leaders) continue; // e.g. Stun can't target "an enemy" because leaders can't be stunned
    const random = t.chosen && ab.trigger !== 'onPlay' ? ' (random)' : '';
    out.push(`<option value="${k}" ${ab.target === k ? 'selected' : ''}>${esc(t.label + random)}</option>`);
  }
  return out.join('');
}

function abilityRow(ab, i) {
  const isUnit = draft.type === 'unit';
  const trig = isUnit
    ? `<select data-abf="trigger">${Object.entries(TRIGGERS).map(([k, t]) => `<option value="${k}" ${ab.trigger === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select>`
    : '<span class="ab-when">When cast</span>';
  const eff = `<select data-abf="effect">${Object.entries(EFFECTS).map(([k, e]) => `<option value="${k}" ${ab.effect === k ? 'selected' : ''}>${esc(e.label)}</option>`).join('')}</select>`;
  const params = [];
  for (const p of EFFECTS[ab.effect].params) {
    if (p === 'amount') params.push(`<label class="pm">×<input type="number" class="tiny" data-abf="amount" value="${esc(ab.amount ?? 1)}" min="1" max="20"></label>`);
    if (p === 'attack') params.push(`<label class="pm">Atk<input type="number" class="tiny" data-abf="attack" value="${esc(ab.attack ?? 0)}" min="-20" max="20"></label>`);
    if (p === 'health') params.push(`<label class="pm">HP<input type="number" class="tiny" data-abf="health" value="${esc(ab.health ?? 0)}" min="-20" max="20"></label>`);
    if (p === 'keyword') {
      params.push(`<select data-abf="keyword">${Object.entries(KEYWORDS).map(([k, v]) => `<option value="${k}" ${ab.keyword === k ? 'selected' : ''}>${v.name}</option>`).join('')}</select>`);
      if (KEYWORDS[ab.keyword]?.valued) params.push(`<label class="pm">×<input type="number" class="tiny" data-abf="amount" value="${esc(ab.amount ?? 1)}" min="1" max="9"></label>`);
    }
    if (p === 'cardId') {
      const units = sortCards(store.cards.filter((c) => c.type === 'unit'));
      params.push(`<select data-abf="cardId">${units.map((c) => `<option value="${esc(c.id)}" ${ab.cardId === c.id ? 'selected' : ''}>${esc(c.name)} ${c.attack}/${c.health}${c.collectible === false ? ' (token)' : ''}</option>`).join('')}</select>`);
    }
    if (p === 'target') params.push(`<select data-abf="target" class="tsel">${targetOptions(ab)}</select>`);
  }
  return `<div class="ab-row" data-ab="${i}">
    <div class="ab-main">${trig}${eff}${params.join('')}</div>
    <div class="ab-tools"><button class="icon-btn" data-abact="up" title="Move up">↑</button><button class="icon-btn" data-abact="down" title="Move down">↓</button><button class="icon-btn" data-abact="del" title="Remove">✕</button></div>
  </div>`;
}

function warnings() {
  const d = draft;
  const w = [];
  if (!d.name.trim()) w.push('The card needs a name.');
  if (isNew) {
    const id = d.id || slugify(d.name);
    if (store.db.has(id)) w.push(`ID "${id}" is already used by another card.`);
  }
  if (d.type === 'unit' && !(+d.health > 0)) w.push('Units need at least 1 Health.');
  if (d.type === 'spell' && !d.abilities.length) w.push('This spell does nothing yet. Add an ability.');
  for (const ab of d.abilities) {
    const t = TARGETS[ab.target];
    if (ab.effect === 'summon' && !store.db.get(ab.cardId)) w.push('Summon: pick a unit to summon.');
    if (t && t.chosen && d.type === 'unit' && ab.trigger !== 'onPlay') w.push(`${TRIGGERS[ab.trigger].label}: "${t.label}" is picked at random, not chosen.`);
  }
  const slots = getTargetSlots(cleanCard(d));
  if (slots.length > 1) w.push(`When played, this card asks for ${slots.length} separate targets.`);
  return w;
}

function previewHtml() {
  const c = cleanCard(draft);
  const w = warnings();
  const used = store.decks.filter((dk) => dk.cards[draft.id]);
  return `
    <div class="preview-card">${cardHtml(c, { size: 'xl', tip: false })}</div>
    ${w.length ? `<ul class="problems">${w.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${glossaryHtml(glossaryFor(c))}
    ${!isNew ? `<p class="muted small">${used.length ? 'In decks: ' + used.map((dk) => `${esc(dk.name)} (×${dk.cards[draft.id]})`).join(', ') : 'Not in any saved deck.'}</p>` : ''}`;
}

function refreshPreview() {
  const p = root && root.querySelector('#preview');
  if (p) p.innerHTML = previewHtml();
  const save = root && root.querySelector('[data-act="save"]');
  if (save) save.textContent = dirty ? 'Save •' : 'Save';
}

// ------------------------------------------------------------------ data

function cleanCard(d) {
  const c = { id: isNew ? d.id || slugify(d.name) : d.id, name: d.name.trim() || 'Unnamed', faction: d.faction, type: d.type, cost: Math.max(0, parseInt(d.cost, 10) || 0) };
  if (d.type === 'unit') {
    c.attack = Math.max(0, parseInt(d.attack, 10) || 0);
    c.health = Math.max(0, parseInt(d.health, 10) || 0);
    const kw = {};
    for (const [k, v] of Object.entries(d.keywords || {})) if (v) kw[k] = KEYWORDS[k]?.valued ? Math.max(1, parseInt(v, 10) || 1) : true;
    if (Object.keys(kw).length) c.keywords = kw;
  }
  if (d.collectible === false) c.collectible = false;
  const abs = (d.abilities || []).map((ab) => {
    const o = { trigger: d.type === 'spell' ? 'onPlay' : ab.trigger, effect: ab.effect };
    for (const p of EFFECTS[ab.effect].params) {
      if (p === 'amount') o.amount = parseInt(ab.amount, 10) || 1;
      if (p === 'attack') o.attack = parseInt(ab.attack, 10) || 0;
      if (p === 'health') o.health = parseInt(ab.health, 10) || 0;
      if (p === 'keyword') {
        o.keyword = ab.keyword;
        if (KEYWORDS[ab.keyword]?.valued) o.amount = parseInt(ab.amount, 10) || 1;
      }
      if (p === 'cardId') o.cardId = ab.cardId;
      if (p === 'target') o.target = ab.target;
    }
    return o;
  });
  if (abs.length) c.abilities = abs;
  if (d.notes && d.notes.trim()) c.notes = d.notes.trim();
  return c;
}

function defaultTarget(effect) {
  const spell = draft.type === 'spell';
  return {
    damage: 'enemy', heal: 'friendly', block: 'ownLeader', poison: 'enemy', doom: 'enemyUnit', stun: 'enemyUnit',
    buff: spell ? 'ally' : 'self', grant: spell ? 'ally' : 'self', destroy: 'enemyUnit', bounce: 'enemyUnit', cleanse: spell ? 'ally' : 'self',
  }[effect];
}

function fixAbility(ab) {
  const eff = EFFECTS[ab.effect];
  if (eff.params.includes('target')) {
    const t = TARGETS[ab.target];
    const bad = !t || (draft.type === 'spell' && t.needsUnit) || (!eff.leaders && t.leaders);
    if (bad) ab.target = defaultTarget(ab.effect);
  } else delete ab.target;
  if (eff.params.includes('amount') && ab.amount == null) ab.amount = ab.effect === 'damage' || ab.effect === 'poison' ? 2 : 1;
  if (eff.params.includes('keyword') && !ab.keyword) ab.keyword = 'guard';
  if (eff.params.includes('cardId') && !store.db.get(ab.cardId)) {
    ab.cardId = (store.cards.find((c) => c.type === 'unit' && c.collectible === false) || store.cards.find((c) => c.type === 'unit'))?.id;
    if (ab.amount == null) ab.amount = 1;
  }
  if (ab.effect === 'buff' && ab.attack == null && ab.health == null) {
    ab.attack = 1;
    ab.health = 1;
  }
  if (draft.type === 'spell') ab.trigger = 'onPlay';
}

async function save() {
  const c = cleanCard(draft);
  if (!draft.name.trim()) return toast('Give the card a name first.', 'warn');
  if (!/^[a-z0-9_-]+$/i.test(c.id)) return toast('ID can only use letters, numbers, - and _.', 'warn');
  if (isNew && store.db.has(c.id)) return toast(`ID "${c.id}" is already taken.`, 'warn');
  const cards = store.cards.slice();
  const idx = cards.findIndex((x) => x.id === c.id);
  if (idx >= 0) cards[idx] = c;
  else cards.push(c);
  try {
    await saveCards(cards);
    load(c.id);
    toast(`Saved ${c.name}.`, 'ok');
    render();
    return true;
  } catch (err) {
    toast('Save failed: ' + err.message, 'error');
    return false;
  }
}

async function remove() {
  const id = draft.id;
  const decksUsing = store.decks.filter((d) => d.cards[id]);
  const summoners = store.cards.filter((c) => (c.abilities || []).some((a) => a.cardId === id));
  let msg = `Delete "${draft.name}"? (A backup of cards.json is kept in data/backups.)`;
  if (decksUsing.length) msg += `\n\nIt will also be removed from ${decksUsing.length} deck(s): ${decksUsing.map((d) => d.name).join(', ')}.`;
  if (summoners.length) msg += `\n\nWarning: ${summoners.map((c) => c.name).join(', ')} summon this card and will stop working.`;
  if (!confirm(msg)) return;
  try {
    await saveCards(store.cards.filter((c) => c.id !== id));
    if (decksUsing.length) {
      await saveDecks(
        store.decks.map((d) => {
          if (!d.cards[id]) return d;
          const cards = { ...d.cards };
          delete cards[id];
          return { ...d, cards };
        })
      );
    }
    toast('Card deleted.');
    const first = sortCards(store.cards)[0];
    if (first) load(first.id);
    else newCard();
    render();
  } catch (err) {
    toast('Delete failed: ' + err.message, 'error');
  }
}

// ------------------------------------------------------------------ events

function confirmLeave() {
  return !dirty || confirm('Discard unsaved changes to this card?');
}

async function onClick(e) {
  const t = e.target;
  const li = t.closest('[data-card]');
  if (li) {
    if (!isNew && li.dataset.card === draft.id) return;
    if (!confirmLeave()) return;
    load(li.dataset.card);
    render();
    return;
  }
  const lf = t.closest('[data-lf]');
  if (lf) {
    listFilter.faction = lf.dataset.lf;
    render();
    return;
  }
  const abBtn = t.closest('[data-abact]');
  if (abBtn) {
    const i = +abBtn.closest('[data-ab]').dataset.ab;
    const a = draft.abilities;
    if (abBtn.dataset.abact === 'del') a.splice(i, 1);
    if (abBtn.dataset.abact === 'up' && i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]];
    if (abBtn.dataset.abact === 'down' && i < a.length - 1) [a[i + 1], a[i]] = [a[i], a[i + 1]];
    dirty = true;
    render();
    return;
  }
  const act = t.closest('[data-act]');
  if (!act) return;
  switch (act.dataset.act) {
    case 'new':
      if (!confirmLeave()) return;
      newCard();
      render();
      break;
    case 'save':
      await save();
      break;
    case 'revert':
      load(draft.id);
      render();
      break;
    case 'duplicate': {
      const copy = JSON.parse(JSON.stringify(draft));
      copy.name = draft.name + ' copy';
      copy.id = '';
      draft = copy;
      isNew = true;
      dirty = true;
      render();
      break;
    }
    case 'delete':
      await remove();
      break;
    case 'add-ab': {
      const ab = { trigger: 'onPlay', effect: 'damage', amount: 2 };
      fixAbility(ab);
      draft.abilities.push(ab);
      dirty = true;
      render();
      break;
    }
    case 'test': {
      if (dirty || isNew) {
        if (!confirm('Save this card before playtesting it?')) return;
        if (!(await save())) return;
      }
      store.pendingTest = draft.id;
      location.hash = '#/play';
      break;
    }
  }
}

function onInput(e) {
  const t = e.target;
  if (t.id === 'list-q') {
    listFilter.q = t.value;
    const list = root.querySelector('.card-list');
    list.innerHTML = listHtml();
    const q = list.querySelector('#list-q');
    q.focus();
    q.setSelectionRange(t.value.length, t.value.length);
    return;
  }
  // Text/number edits: update data + preview without rebuilding the form (keeps focus).
  if (t.dataset.f && t.type !== 'checkbox' && t.tagName !== 'SELECT') {
    draft[t.dataset.f] = t.value;
    dirty = true;
    refreshPreview();
    return;
  }
  if (t.dataset.kwv) {
    if (draft.keywords[t.dataset.kwv]) draft.keywords[t.dataset.kwv] = t.value;
    dirty = true;
    refreshPreview();
    return;
  }
  if (t.dataset.abf && t.tagName !== 'SELECT') {
    const ab = draft.abilities[+t.closest('[data-ab]').dataset.ab];
    ab[t.dataset.abf] = t.value;
    dirty = true;
    refreshPreview();
  }
}

function onChange(e) {
  const t = e.target;
  if (t.dataset.f === 'collectible') {
    draft.collectible = t.checked ? undefined : false;
    dirty = true;
    refreshPreview();
    return;
  }
  if (t.dataset.f && t.tagName === 'SELECT') {
    draft[t.dataset.f] = t.value;
    if (t.dataset.f === 'type') {
      if (t.value === 'unit') {
        draft.attack ??= 1;
        draft.health ??= 1;
      }
      draft.abilities.forEach(fixAbility);
    }
    dirty = true;
    render();
    return;
  }
  if (t.dataset.kw) {
    const k = t.dataset.kw;
    if (t.checked) draft.keywords[k] = KEYWORDS[k].valued ? root.querySelector(`[data-kwv="${k}"]`)?.value || 1 : true;
    else delete draft.keywords[k];
    dirty = true;
    render();
    return;
  }
  if (t.dataset.abf && t.tagName === 'SELECT') {
    const ab = draft.abilities[+t.closest('[data-ab]').dataset.ab];
    ab[t.dataset.abf] = t.value;
    if (t.dataset.abf === 'effect' || t.dataset.abf === 'trigger' || t.dataset.abf === 'keyword') fixAbility(ab);
    dirty = true;
    render();
  }
}
