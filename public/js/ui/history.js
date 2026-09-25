// History view: every save is recorded by the server. See what each one changed, compare it
// with what you have now, and go back to any point (including the last git commit).

import { loadAll } from '../store.js';
import { diffStates, summarize } from '../engine/diff.js';
import { esc, toast } from './common.js';

let root = null;
let data = null; // { session, entries (oldest first), commit }
let selected = null; // entry id, 'commit' or null
let current = null; // { cards, decks, rules } as currently saved
const states = new Map(); // id / 'commit' -> state, fetched on demand
let commitChanges = null; // diff from the last commit to now

export function mount(el) {
  root = el;
  root.addEventListener('click', onClick);
  root.innerHTML = '<div class="historyview"><section class="panel"><p class="muted">Loading history…</p></section></div>';
  loadAll().catch(() => {}).then(refresh); // pick up saves made from other tabs too
}

export function unmount() {
  root = null;
}

async function getJson(url, opts) {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

async function refresh() {
  try {
    data = await getJson('/api/history');
    const [cards, decks, rules] = await Promise.all(['cards', 'decks', 'rules'].map((n) => getJson('/api/' + n)));
    current = { cards, decks, rules }; // raw files, not store.rules (which has defaults merged in)
    states.clear();
    commitChanges = null;
    if (data.commit) {
      states.set('commit', (await getJson('/api/history/commit')).state);
      commitChanges = diffStates(states.get('commit'), current);
    }
    const ids = data.entries.map((e) => e.id);
    if (selected !== 'commit' && !ids.includes(selected)) selected = ids.length ? ids[ids.length - 1] : data.commit ? 'commit' : null;
    await ensureState(selected);
  } catch (err) {
    if (root) root.innerHTML = `<div class="historyview"><section class="panel"><h2>Couldn't load history</h2><p class="muted">${esc(err.message)}</p></section></div>`;
    return;
  }
  render();
}

async function ensureState(id) {
  if (id == null || states.has(id)) return;
  states.set(id, (await getJson('/api/history/' + id)).state);
}

// ---------------------------------------------------------------- formatting

function when(t) {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return today ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

function entryTitle(e) {
  if (e.kind === 'start') return 'First recorded version';
  if (e.kind === 'external') return 'Files changed outside the app';
  if (e.kind === 'restore') {
    const t = e.target || {};
    return t.commit ? `Reverted to last commit (${t.commit})` : `Went back to ${t.time ? when(t.time) : 'an earlier version'}`;
  }
  return summarize(e.changes);
}

const KIND_TAG = { start: 'start', external: 'outside', restore: 'undo', save: '' };

function changesList(changes, empty) {
  if (!changes.length) return `<p class="muted small">${empty}</p>`;
  const op = { added: 'Added', removed: 'Deleted', changed: 'Edited' };
  return `<ul class="changes">${changes
    .map(
      (c) => `<li class="chg chg-${c.op}"><div class="chg-head"><span class="chg-op">${op[c.op]}</span> ${c.kind === 'rules' ? '' : c.kind + ' '}<b>${esc(c.name)}</b></div>
      <ul class="chg-details">${c.details
        .map((d) => {
          const from = d.from != null ? `<del>${esc(d.from)}</del>` : '';
          const to = d.to != null ? `<ins>${esc(d.to)}</ins>` : '';
          return `<li><span class="chg-label">${esc(d.label)}</span> ${from}${from && to ? ' <span class="arrow">→</span> ' : ''}${to}</li>`;
        })
        .join('')}</ul></li>`,
    )
    .join('')}</ul>`;
}

// ---------------------------------------------------------------- render

function row(e) {
  const tag = KIND_TAG[e.kind];
  return `<button class="hrow ${selected === e.id ? 'on' : ''}" data-sel="${e.id}">
    <span class="hrow-time">${when(e.time)}</span>
    <span class="hrow-title">${esc(entryTitle(e))}</span>
    ${tag ? `<span class="htag htag-${e.kind}">${tag}</span>` : ''}
  </button>`;
}

function render() {
  if (!root) return;
  const entries = data.entries.slice().reverse();
  const mine = entries.filter((e) => e.session === data.session);
  const older = entries.filter((e) => e.session !== data.session);
  const latestId = entries.length ? entries[0].id : null;
  const c = data.commit;
  const nChanges = commitChanges ? commitChanges.length : 0;

  const commitBox = c
    ? `<div class="commit-box ${nChanges ? 'dirty' : ''}">
        <div><b>${nChanges ? `${nChanges} change${nChanges === 1 ? '' : 's'}` : 'No changes'}</b> since the last commit
        <div class="muted small">${esc(c.subject)} · ${esc(c.hash)} · ${when(c.date)}</div></div>
        <div class="head-actions">
          <button class="btn small ${selected === 'commit' ? 'primary' : ''}" data-sel="commit">Compare</button>
          ${nChanges ? '<button class="btn small danger" data-act="revert-all">Revert all changes</button>' : ''}
        </div>
      </div>`
    : `<p class="muted small">No git commit found, so there's no original version to compare with. Earlier saves are still listed below.</p>`;

  root.innerHTML = `<div class="historyview">
    <section class="panel timeline">
      <div class="panel-head"><h2>History</h2><button class="btn small ghost" data-act="refresh">Refresh</button></div>
      ${commitBox}
      <h3>This session</h3>
      ${mine.length ? mine.map(row).join('') : '<p class="muted small">Nothing saved yet this session.</p>'}
      ${older.length ? `<h3>Earlier</h3>${older.map(row).join('')}` : ''}
      <p class="muted small foot">Every save of cards, decks or settings is recorded here, up to the last 300. Going back is recorded too, so you can always undo it.</p>
    </section>
    <section class="panel detail">${detail(latestId)}</section>
  </div>`;
}

function detail(latestId) {
  if (selected == null) return '<p class="muted">Nothing recorded yet. Save a card, deck or setting and it will show up here.</p>';
  const target = states.get(selected);
  const toTarget = target ? diffStates(current, target) : [];
  const isCommit = selected === 'commit';
  const e = isCommit ? null : data.entries.find((x) => x.id === selected);
  const title = isCommit ? 'Last commit' : entryTitle(e);
  const sub = isCommit
    ? `${esc(data.commit.subject)} · ${esc(data.commit.hash)} · ${when(data.commit.date)}. This is the version you downloaded or last pulled from GitHub.`
    : `${when(e.time)}${e.id === latestId ? ' · latest' : ''}`;
  const button = toTarget.length
    ? `<button class="btn primary" data-act="restore">${isCommit ? 'Revert all changes' : 'Go back to this point'}</button>`
    : '<span class="ok-note">This is what you have now.</span>';

  return `<div class="panel-head"><div><h2>${esc(title)}</h2><div class="muted small">${sub}</div></div>${button}</div>
    ${
      isCommit
        ? ''
        : `<h3>What changed here</h3>${changesList(e.changes, e.kind === 'start' ? 'This is where history starts.' : 'No differences.')}`
    }
    <h3>${isCommit ? 'Reverting would' : 'Going back to this point would'}</h3>
    ${changesList(toTarget, 'Change nothing: your cards, decks and settings already match this point.')}`;
}

// ---------------------------------------------------------------- actions

async function restore(id) {
  const label = id === 'commit' ? 'the last commit' : `the version from ${when(data.entries.find((e) => e.id === id).time)}`;
  if (!confirm(`Replace your current cards, decks and settings with ${label}?\n\nThis is recorded in History, so you can undo it.`)) return;
  try {
    await getJson('/api/history/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    await loadAll();
    selected = null;
    toast('Restored. Undo it any time from History.', 'ok');
    await refresh();
  } catch (err) {
    toast('Restore failed: ' + err.message, 'error');
  }
}

async function onClick(e) {
  const sel = e.target.closest('[data-sel]');
  if (sel) {
    selected = sel.dataset.sel === 'commit' ? 'commit' : Number(sel.dataset.sel);
    try {
      await ensureState(selected);
    } catch (err) {
      toast(err.message, 'error');
    }
    render();
    return;
  }
  const act = e.target.closest('[data-act]');
  if (!act) return;
  if (act.dataset.act === 'refresh') {
    await loadAll();
    refresh();
  }
  if (act.dataset.act === 'revert-all') restore('commit');
  if (act.dataset.act === 'restore') restore(selected);
}
