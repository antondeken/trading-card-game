// Simulator view: run many computer-vs-computer games in a Web Worker and show which
// decks, factions and cards over- or under-perform.

import { store } from '../store.js';
import { summarize, totalGames, newAggregate, mergeAggregate, MIN_SAMPLE } from '../engine/sim.js';
import { validateDeck } from '../engine/decks.js';
import { AI_LEVELS } from '../engine/players.js';
import { randomSeed } from '../engine/rng.js';
import { esc, toast, factionOf, pct, signedPct, download, storage } from './common.js';

let root = null;
let workers = [];
let running = false;
let progress = null;
let last = null; // { summary, cfg, stopped, baseline } (baseline: Normal's summary of the same games, when comparing)
let sort = { key: 'relIwd', dir: -1 };
const cfg = Object.assign({ mode: 'random', games: 1000, rrGames: 100, h2hGames: 500, ai: 'normal', compare: true, decks: [], h2h: ['', ''] }, storage.get('sim', {}));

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
    <div class="field"><label>Computer skill</label><div class="seg">${Object.entries(AI_LEVELS).map(([k, v]) => `<button class="${cfg.ai === k ? 'on' : ''}" data-ai="${k}">${v.label}</button>`).join('')}</div>
      ${AI_LEVELS[cfg.ai]?.slow ? `<p class="muted small">Extreme plays much better than Normal, but each game takes about 150 times longer, so it runs on ${workerCount(cfg.ai)} CPU cores at once. Use it to double-check what Normal finds.</p>` : ''}</div>
    ${AI_LEVELS[cfg.ai]?.slow ? `<label class="check"><input type="checkbox" id="compare" ${cfg.compare ? 'checked' : ''}> Also run Normal on the same games and compare (adds a <b>Skill</b> column)</label>` : ''}
    <div class="sim-actions">
      ${running ? '<button class="btn danger" data-act="stop">Stop</button>' : '<button class="btn primary big" data-act="run">Run simulation</button>'}
      ${last && !running ? '<button class="btn" data-act="csv">Download card stats (CSV)</button>' : ''}
    </div>
    ${p ? `<div class="progress"><i style="width:${(p.done / p.total) * 100}%"></i></div><div class="muted small">${p.label ? esc(p.label) + ': ' : ''}${p.done} / ${p.total} games · ${(p.elapsed / 1000).toFixed(1)}s</div>` : ''}
    <details class="howread"><summary>How to read the results</summary>
      <p><b>Win rate when drawn</b>: how often a deck won in games where this card showed up in its hand. <b>Not drawn</b>: games where it was in the deck but never drawn.</p>
      <p><b>Impact</b>: the difference between those two, compared with the average card. A big positive number means drawing this card swings games more than a typical card does, so it may be <b>too strong</b>. A big negative number means it may be <b>too weak</b>. Cheap filler cards naturally sit a bit below zero.</p>
      <p><b>Played when drawn</b>: if the computer rarely plays a card it holds, the card may be too expensive, too situational, or the AI may not understand it.</p>
      <p><b>Skill</b> (when Extreme is compared with Normal): the card's impact with Extreme minus its impact with Normal. A big positive number means the card gets better with smarter play, so Normal-only results undervalue it. A big negative number means it mostly wins against sloppy play. Skill is noisy: with 1,000 games only differences above about 10 points mean much; with 4,000 games, about 5.</p>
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
    return `<div class="panel empty-results"><h2>No results yet</h2><p class="muted">Pick a mode and press <b>Run simulation</b>. A thousand games usually takes a few seconds with Normal, or around half a minute with Extreme.</p></div>`;
  }
  const s = last.summary;
  const b = last.baseline;
  const tiles = `<div class="tiles">
    <div class="tile"><span class="t-num">${s.games}</span><span class="t-lbl">games${last.stopped ? ' (stopped early)' : ''} · ${esc(AI_LEVELS[last.cfg.ai]?.label || 'Normal')} AI${b ? ', compared with Normal' : ''}</span></div>
    <div class="tile"><span class="t-num">${s.avgRounds.toFixed(1)}</span><span class="t-lbl">rounds per game${b ? ` (Normal: ${b.avgRounds.toFixed(1)})` : ''}</span></div>
    <div class="tile"><span class="t-num">${pct(s.firstWR)}</span><span class="t-lbl">first player win rate${b ? ` (Normal: ${pct(b.firstWR)})` : ''}</span></div>
    <div class="tile"><span class="t-num">${s.draws}</span><span class="t-lbl">draws (turn limit)</span></div>
  </div>`;
  // With a Normal baseline, each row also shows Normal's win rate on the same games.
  const table = (title, rows, sub) =>
    `<div class="panel"><h3>${title}</h3>${sub ? `<p class="muted small">${sub}</p>` : ''}<table class="data"><thead><tr><th>Name</th><th>Games</th><th>Win rate</th>${b ? '<th>Normal</th><th>Change</th>' : ''}<th></th></tr></thead><tbody>${rows
      .map((r) => `<tr><td>${r.label}</td><td>${r.games}</td><td>${pct(r.wr)}</td>${b ? `<td>${pct(r.base)}</td><td>${r.base == null ? '–' : signedPct(r.wr - r.base)}</td>` : ''}<td>${wrBar(r.wr)}</td></tr>`)
      .join('')}</tbody></table></div>`;
  const baseWr = (list, name) => (b ? b[list].find((x) => x.name === name)?.wr : null);
  const facRows = s.factions.map((f) => ({ ...f, base: baseWr('factions', f.name), label: `<span class="dot" style="--fc:${factionOf(f.name).color}"></span>${esc(factionOf(f.name).name)}` }));
  const deckRows = s.decks.map((d) => ({ ...d, base: baseWr('decks', d.name), label: esc(d.name) }));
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

/** Card rows, with Normal's impact and the Skill difference added when there is a baseline. */
function cardRows(s, b) {
  const base = b ? Object.fromEntries(b.cards.map((r) => [r.id, r])) : null;
  return s.cards.map((r) => {
    if (!base) return r;
    const normalImpact = base[r.id]?.relIwd ?? null;
    return { ...r, normalImpact, skill: normalImpact != null && r.relIwd != null ? r.relIwd - normalImpact : null };
  });
}

function cardsTableHtml(s) {
  const b = last.baseline;
  const cols = b ? [...COLS.slice(0, 7), ['normalImpact', 'Impact at Normal'], ['skill', 'Skill'], ...COLS.slice(7)] : COLS;
  const rows = cardRows(s, b).filter((r) => store.db.get(r.id)?.collectible !== false);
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
    <div class="table-wrap"><table class="data cards-table"><thead><tr>${cols.map(([key, label]) => `<th data-sort="${key}" class="${sort.key === key ? 'sorted' : ''}">${label}${sort.key === key ? (sort.dir < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('')}<th>Flags</th></tr></thead>
    <tbody>${rows
      .map(
        (r) => `<tr>
        <td><a href="#/cards" data-edit="${esc(r.id)}" data-tip="card:${esc(r.id)}">${esc(r.name)}</a></td>
        <td><span class="dot" style="--fc:${factionOf(r.faction).color}"></span>${esc(r.faction)}</td>
        <td>${r.cost}</td><td>${r.games}</td>
        <td>${pct(r.gihWR)}</td><td>${pct(r.gnsWR)}</td>
        <td class="${r.relIwd >= 0.06 ? 'hot' : r.relIwd <= -0.06 ? 'cold' : ''}">${signedPct(r.relIwd)}</td>
        ${b ? `<td>${signedPct(r.normalImpact)}</td><td class="${r.skill >= 0.1 ? 'hot' : r.skill <= -0.1 ? 'cold' : ''}">${signedPct(r.skill)}</td>` : ''}
        <td>${pct(r.playRate, 0)}</td><td>${r.avgRound == null ? '–' : r.avgRound.toFixed(1)}</td>
        <td>${r.flags.map(flag).join(' ')}</td>
      </tr>`
      )
      .join('')}</tbody></table></div></div>`;
}

function workerCount(level) {
  if (!AI_LEVELS[level]?.slow) return 1;
  return Math.max(1, Math.min((navigator.hardwareConcurrency || 4) - 1, 8));
}

function buildConfig() {
  const byId = (id) => store.decks.find((d) => d.id === id);
  // One seed shared by all workers, so together they play exactly the games one worker would.
  const base = { cards: store.cards, rules: store.rules, ai: AI_LEVELS[cfg.ai] ? cfg.ai : 'normal', seed: randomSeed() };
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
  stopWorkers();
  running = true;
  // Comparing: play the same games (same seed) with Normal first, then with Extreme.
  const phases = AI_LEVELS[config.ai]?.slow && cfg.compare ? [{ ...config, ai: 'normal' }, config] : [config];
  runPhase(phases, 0, null);
}

function runPhase(phases, idx, baseline) {
  const config = phases[idx];
  const n = workerCount(config.ai);
  const total = totalGames(config);
  const started = Date.now();
  const label = phases.length > 1 ? `Step ${idx + 1} of ${phases.length}, ${AI_LEVELS[config.ai].label}` : '';
  const shards = Array.from({ length: n }, () => ({ done: 0, agg: null, finished: false, stopped: false }));
  progress = { done: 0, total, elapsed: 0, label };
  workers = shards.map((sh, k) => {
    const w = new Worker(new URL('../engine/simworker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'error') {
        stopWorkers();
        running = false;
        toast('Simulation error: ' + m.message, 'error');
        console.error(m.message);
        render();
        return;
      }
      sh.done = m.done;
      sh.agg = m.agg;
      if (m.type === 'done') {
        sh.finished = true;
        sh.stopped = m.stopped;
      }
      const agg = shards.reduce((acc, x) => (x.agg ? mergeAggregate(acc, x.agg) : acc), newAggregate());
      const stopped = shards.some((x) => x.stopped);
      progress = { done: shards.reduce((a, x) => a + x.done, 0), total, elapsed: Date.now() - started, label };
      last = { summary: summarize(agg, store.db), cfg: { mode: config.mode, ai: config.ai }, stopped, baseline };
      if (shards.every((x) => x.finished)) {
        stopWorkers();
        if (!stopped && idx + 1 < phases.length) return runPhase(phases, idx + 1, last.summary);
        running = false;
        if (stopped) toast('Simulation stopped.');
      }
      render();
    };
    w.postMessage({ type: 'run', config, shard: k, shards: n });
    return w;
  });
  render();
}

function stopWorkers() {
  for (const w of workers) w.terminate();
  workers = [];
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
  if (act.dataset.act === 'stop') for (const w of workers) w.postMessage({ type: 'stop' });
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
  if (t.id === 'compare') cfg.compare = t.checked;
  storage.set('sim', cfg);
}

function exportCsv() {
  const s = last.summary;
  const b = last.baseline;
  const head = ['id', 'name', 'faction', 'cost', 'type', 'games_in_deck', 'win_rate_drawn', 'win_rate_not_drawn', 'impact_vs_avg', ...(b ? ['impact_at_normal', 'skill'] : []), 'played_when_drawn', 'avg_round_played', 'flags'];
  const f = (x) => (x == null ? '' : typeof x === 'number' ? +x.toFixed(4) : `"${String(x).replace(/"/g, '""')}"`);
  const lines = [head.join(',')].concat(
    cardRows(s, b).map((r) => [r.id, r.name, r.faction, r.cost, r.type, r.games, r.gihWR, r.gnsWR, r.relIwd, ...(b ? [r.normalImpact, r.skill] : []), r.playRate, r.avgRound, r.flags.join('; ')].map(f).join(','))
  );
  download(`card-stats-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'), 'text/csv');
}
