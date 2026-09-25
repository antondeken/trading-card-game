// Web Worker for the computer opponents that think for a while (Extreme), so the page stays
// responsive. The Play view sends it the game state and gets back the chosen action.
//
// In:  { type: 'cards', cards }
//      { type: 'move' | 'mulligan', reqId, gameId, seat, spec, state }
// Out: { type: 'result', reqId, result } or { type: 'error', reqId, message }

import { buildDb } from './engine.js';
import { createAi } from './players.js';

let db = null;
let game = null; // { id, ais: { seat: player } }, one game at a time

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'cards') {
    db = buildDb(m.cards);
    return;
  }
  try {
    if (!game || game.id !== m.gameId) game = { id: m.gameId, ais: {} };
    const ai = (game.ais[m.seat] ||= createAi(m.spec, { budget: 'live' }));
    const result = m.type === 'mulligan' ? ai.mulligan(m.state, db, m.seat) : ai.chooseAction(m.state, db);
    self.postMessage({ type: 'result', reqId: m.reqId, result });
  } catch (err) {
    self.postMessage({ type: 'error', reqId: m.reqId, message: String((err && err.stack) || err) });
  }
};
