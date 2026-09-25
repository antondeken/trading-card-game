// Simulator view: run many computer-vs-computer games in a Web Worker and show which
// decks, factions and cards over- or under-perform.

import { store } from '../store.js';
import { summarize, totalGames, MIN_SAMPLE } from '../engine/sim.js';
import { validateDeck } from '../engine/decks.js';
import { AI_LEVELS } from '../engine/ai.js';
import { esc, toast, factionOf, pct, signedPct, download, storage } from './common.js';

let root = null;
let worker = null;
let running = false;
let progress = null;
let last = null; // { summary, cfg, elapsed, done, total, stopped }
let sort = { key: 'relIwd', dir: -1 };
const cfg = Object.assign({ mode: 'random', games: 1000, rrGames: 100, h2hGames: 500, ai: 'normal', decks: [], h2h: ['', ''] }, storage.get('sim', {}));

export function mount(el) {
  root = el;
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  render();
}

export function unmount() {
  root = null;
}

function legalDecks() {
  return store.decks.filter((d) => !validateDeck(d, store.db, store.rules).length);
}

function render() {
  if (!root) return;
  root.innerHTML = `<div class="simview">
    <section class="panel sim-controls">${controlsHtml()}</section>
    <section class="sim-results">${resultsHtml()}</section>
  </div>`;
}

function controlsHtml() {
  const decks = legalDecks();
  if (!cfg.decks.length) cfg.decks = decks.map((d) => d.id);
  if (!cfg.h2h[0]) cfg.h2h = [decks[0]?.id || '', decks[1]?.id || decks[0]?.id || ''];
  const modeSeg = [
    ['random', 'Random decks'],
    ['rr', 'Saved decks: round robin'],
    ['h2h', 'Head to head'],
  ]
    .map(([k, l]) => `<button class="${cfg.mode === k ? 'on' : ''}" data-mode="${k}">${l}</button>`)
    .join('');
  let modeBody = '';
  if (cfg.mode === 'random') {
    modeBody = `<p class="muted small">Each game uses two freshly generated legal decks (random factions, random cards, sensible curve). This is the best mode for judging <b>individual cards</b>, since every card gets played in many different decks.</p>
      <label class="numf"><span>Games</span><input type="number" id="games" value="${cfg.games}" min="10" max="100000" step="100"></label>`;
  } else if (cfg.mode === 'rr') {
    modeBody = `<p class="muted small">Every checked deck plays every other one. Good for judging <b>decks and matchups</b>.</p>
      <div class="deck-checks">${decks.map((d) => `<label class="check"><input type="checkbox" data-rr="${esc(d.id)}" ${cfg.decks.includes(d.id) ? 'checked' : ''}> ${esc(d.name)}</label>`).join('') || '<p class="muted">No legal decks saved yet.</p>'}</div>
      <label class="numf"><span>Games per pairing</span><input type="number" id="rrGames" value="${cfg.rrGames}" min="2" max="10000" step="10"></label>`;
  } else {
    const sel = (i) => `<select data-h2h="${i}">${decks.map((d) => `<option value="${esc(d.id)}" ${cfg.h2h[i] === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>`;
    modeBody = `<p class="muted small">Two decks, many games. Good for tuning one matchup.</p>
      <div class="h2h">${sel(0)}<span>vs</span>${sel(1)}</div>
      <label class="numf"><span>Games</span><input type="number" id="h2hGames" value="${cfg.h2hGames}" min="10" max="100000" step="100"></label>`;
  }
  const p = progress;
  return `
    <div class="panel-head"><h2>Balance simulator</h2></div>
    <div class="seg">${modeSeg}</div>
    ${modeBody}
    <div class="field"><label>Computer skill</label><div class="seg">${Object.entries(AI_LEVELS).map(([k, v]) => `<button class="${cfg.ai === k ? 'on' : ''}" data-ai="${k}">${v.label}</button>`).join('')}</div></div>
    <div class="sim-actions">
      ${running ? '<button class="btn danger" data-act="stop">Stop</button>' : '<button class="btn primary big" data-act="run">Run simulation</button>'}
      ${last && !running ? '<button class="btn" data-act="csv">Download card stats (CSV)</button>' : ''}
    </div>
    ${p ? `<div class="progress"><i style="width:${(p.done / p.total) * 100}%"></i></div><div class="muted small">${p.done} / ${p.total} games · ${(p.elapsed / 1000).toFixed(1)}s</div>` : ''}
    <details class="howread"><summary>How to read the results</summary>
      <p><b>Win rate when drawn</b>: how often a deck won in games where this card showed up in its hand. <b>Not drawn</b>: games where it was in the deck but never drawn.</p>
      <p><b>Impact</b>: the difference between those two, compared with the average card. A big positive number means drawing this card swings games more than a typical card does, so it may be <b>too strong</b>. A big negative number means it may be <b>too weak</b>. Cheap filler cards naturally sit a bit below zero.</p>
      <p><b>Played when drawn</b>: if the computer rarely plays a card it holds, the card may be too expensive, too situational, or the AI may not understand it.</p>
      <p>Flags appear at ±6 points of impact once a card has been drawn in ${MIN_SAMPLE}+ games. Results come from the computer playing both sides, so treat them as a guide and confirm by playing yourself.</p>
    </details>`;
}

function wrBar(wr) {
  if (wr == null) return '';
  const d = (wr - 0.5) * 100;
  const w = Math.min(50, Math.abs(d) * 2);
  return `<span class="wrbar"><i class="${d >= 0 ? 'pos' : 'neg'}" style="${d >= 0 ? 'left:50%' : `left:${50 - w}%`};width:${w}%"></i></span>`;
}

function resultsHtml() {
  if (!last) {
    return `<div class="panel empty-results"><h2>No results yet</h2><p class="muted">Pick a mode and press <b>Run simulation</b>. A thousand games usually takes a few seconds.</p></div>`;
  }
  const s = last.summary;
  const tiles = `<div class="tiles">
    <div class="tile"><span class="t-num">${s.games}</span><span class="t-lbl">games${last.stopped ? ' (stopped early)' : ''}</span></div>
    <div class="tile"><span class="t-num">${s.avgRounds.toFixed(1)}</span><span class="t-lbl">rounds per game</span></div>
    <div class="tile"><span class="t-num">${pct(s.firstWR)}</span><span class="t-lbl">first player win rate</span></div>
    <div class="tile"><span class="t-num">${s.draws}</span><span class="t-lbl">draws (turn limit)</span></div>
  </div>`;
  const table = (title, rows, sub) =>
    `<div class="panel"><h3>${title}</h3>${sub ? `<p class="muted small">${sub}</p>` : ''}<table class="data"><thead><tr><th>Name</th><th>Games</th><th>Win rate</th><th></th></tr></thead><tbody>${rows
      .map((r) => `<tr><td>${r.label}</td><td>${r.games}</td><td>${pct(r.wr)}</td><td>${wrBar(r.wr)}</td></tr>`)
      .join('')}</tbody></table></div>`;
  const facRows = s.factions.map((f) => ({ ...f, label: `<span class="dot" style="--fc:${factionOf(f.name).color}"></span>${esc(factionOf(f.name).name)}` }));
  const deckRows = s.decks.map((d) => ({ ...d, label: esc(d.name) }));
  let blocks = '';
  if (last.cfg.mode === 'random') {
    blocks = `<div class="two-col">${table('Factions', facRows, 'Win rate of decks that contain the faction.')}${table('Faction pairs', deckRows)}</div>`;
  } else {
    blocks = `<div class="two-col">${table('Decks', deckRows)}${table('Factions', facRows)}</div>`;
    if (last.cfg.mode === 'rr') blocks += matrixHtml(s);
  }
  return tiles + blocks + cardsTableHtml(s);
}

function matrixHtml(s) {
  const names = s.decks.map((d) => d.name);
  const cell = (a, b) => {
    if (a === b) return '<td class="na">–</td>';
    const m = s.match[a]?.[b];
    if (!m) return '<td class="na"></td>';
    const wr = m.wins / m.games;
    const hue = wr >= 0.5 ? `rgba(80,200,140,${Math.min(0.55, (wr - 0.5) * 1.6)})` : `rgba(230,90,90,${Math.min(0.55, (0.5 - wr) * 1.6)})`;
    return `<td style="background:${hue}" title="${esc(a)} vs ${esc(b)}: ${m.games} games">${pct(wr, 0)}</td>`;
  };
  return `<div class="panel"><h3>Matchups</h3><p class="muted small">Row deck's win rate against the column deck.</p>
    <div class="matrix-wrap"><table class="data matrix"><thead><tr><th></th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr></thead>
    <tbody>${names.map((a) => `<tr><th>${esc(a)}</th>${names.map((b) => cell(a, b)).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}

const COLS = [
  ['name', 'Card'],
  ['faction', 'Fac.'],
  ['cost', 'Cost'],
  ['games', 'In decks'],
  ['gihWR', 'Win rate when drawn'],
  ['gnsWR', 'Not drawn'],
  ['relIwd', 'Impact'],
  ['playRate', 'Played when drawn'],
  ['avgRound', 'Avg round played'],
];

function cardsTableHtml(s) {
  const rows = s.cards.filter((r) => store.db.get(r.id)?.collectible !== false).slice();
  const k = sort.key;
  rows.sort((a, b) => {
    const x = a[k];
    const y = b[k];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort.dir;
  });
  const flag = (f) => `<span class="flag flag-${f.replace(/\s/g, '-')}">${f === 'strong' ? 'too strong?' : f === 'weak' ? 'too weak?' : f}</span>`;
  return `<div class="panel"><h3>Cards</h3>
    <p class="muted small">Click a column to sort. Click a card name to open it in the editor.</p>
    <div class="table-wrap"><table class="data cards-table"><thead><tr>${COLS.map(([key, label]) => `<th data-sort="${key}" class="${sort.key === key ? 'sorted' : ''}">${label}${sort.key === key ? (sort.dir < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('')}<th>Flags</th></tr></thead>
    <tbody>${rows
      .map(
        (r) => `<tr>
        <td><a href="#/cards" data-edit="${esc(r.id)}" data-tip="card:${esc(r.id)}">${esc(r.name)}</a></td>
        <td><span class="dot" style="--fc:${factionOf(r.faction).color}"></span>${esc(r.faction)}</td>
        <td>${r.cost}</td><td>${r.games}</td>
        <td>${pct(r.gihWR)}</td><td>${pct(r.gnsWR)}</td>
        <td class="${r.relIwd >= 0.06 ? 'hot' : r.relIwd <= -0.06 ? 'cold' : ''}">${signedPct(r.relIwd)}</td>
        <td>${pct(r.playRate, 0)}</td><td>${r.avgRound == null ? '–' : r.avgRound.toFixed(1)}</td>
        <td>${r.flags.map(flag).join(' ')}</td>
      </tr>`
      )
      .join('')}</tbody></table></div></div>`;
}

function buildConfig() {
  const byId = (id) => store.decks.find((d) => d.id === id);
  const base = { cards: store.cards, rules: store.rules, noise: [AI_LEVELS[cfg.ai].noise, AI_LEVELS[cfg.ai].noise] };
  if (cfg.mode === 'random') return { ...base, mode: 'random', games: cfg.games };
  if (cfg.mode === 'rr') {
    const decks = cfg.decks.map(byId).filter(Boolean);
    if (decks.length < 2) throw new Error('Check at least two decks.');
    return { ...base, mode: 'rr', games: cfg.rrGames, decks };
  }
  const decks = cfg.h2h.map(byId);
  if (!decks[0] || !decks[1]) throw new Error('Pick two decks.');
  if (decks[0].id === decks[1].id) decks[1] = { ...decks[1], name: decks[1].name + ' (2)' };
  return { ...base, mode: 'h2h', games: cfg.h2hGames, decks };
}

function run() {
  let config;
  try {
    config = buildConfig();
  } catch (err) {
    toast(err.message, 'warn');
    return;
  }
  if (worker) worker.terminate();
  worker = new Worker(new URL('../engine/simworker.js', import.meta.url), { type: 'module' });
  running = true;
  progress = { done: 0, total: totalGames(config), elapsed: 0 };
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'error') {
      running = false;
      toast('Simulation error: ' + m.message, 'error');
      console.error(m.message);
      render();
      return;
    }
    progress = { done: m.done, total: m.total, elapsed: m.elapsed };
    last = { summary: summarize(m.agg, store.db), cfg: { mode: config.mode }, stopped: m.stopped };
    if (m.type === 'done') {
      running = false;
      worker.terminate();
      worker = null;
      if (m.stopped) toast('Simulation stopped.');
    }
    render();
  };
  worker.postMessage({ type: 'run', config });
  render();
}

function onClick(e) {
  const t = e.target;
  const edit = t.closest('[data-edit]');
  if (edit) {
    store.editCard = edit.dataset.edit;
    return; // link navigates to #/cards
  }
  const mode = t.closest('[data-mode]');
  if (mode) {
    cfg.mode = mode.dataset.mode;
    storage.set('sim', cfg);
    render();
    return;
  }
  const ai = t.closest('[data-ai]');
  if (ai) {
    cfg.ai = ai.dataset.ai;
    storage.set('sim', cfg);
    render();
    return;
  }
  const th = t.closest('[data-sort]');
  if (th) {
    if (sort.key === th.dataset.sort) sort.dir *= -1;
    else sort = { key: th.dataset.sort, dir: th.dataset.sort === 'name' || th.dataset.sort === 'faction' ? 1 : -1 };
    render();
    return;
  }
  const act = t.closest('[data-act]');
  if (!act) return;
  if (act.dataset.act === 'run') run();
  if (act.dataset.act === 'stop' && worker) worker.postMessage({ type: 'stop' });
  if (act.dataset.act === 'csv') exportCsv();
}

function onChange(e) {
  const t = e.target;
  if (t.id === 'games' || t.id === 'rrGames' || t.id === 'h2hGames') cfg[t.id] = Math.max(1, parseInt(t.value, 10) || 1);
  if (t.dataset.rr) {
    const id = t.dataset.rr;
    cfg.decks = t.checked ? [...new Set([...cfg.decks, id])] : cfg.decks.filter((x) => x !== id);
  }
  if (t.dataset.h2h) cfg.h2h[+t.dataset.h2h] = t.value;
  storage.set('sim', cfg);
}

function exportCsv() {
  const s = last.summary;
  const head = ['id', 'name', 'faction', 'cost', 'type', 'games_in_deck', 'win_rate_drawn', 'win_rate_not_drawn', 'impact_vs_avg', 'played_when_drawn', 'avg_round_played', 'flags'];
  const f = (x) => (x == null ? '' : typeof x === 'number' ? +x.toFixed(4) : `"${String(x).replace(/"/g, '""')}"`);
  const lines = [head.join(',')].concat(
    s.cards.map((r) => [r.id, r.name, r.faction, r.cost, r.type, r.games, r.gihWR, r.gnsWR, r.relIwd, r.playRate, r.avgRound, r.flags.join('; ')].map(f).join(','))
  );
  download(`card-stats-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'), 'text/csv');
}
