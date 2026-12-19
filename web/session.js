// Save / restore the game in progress so a reload, kiosk crash or power blip
// doesn't lose the score (docs/alignment-checklist.md：斷線凍結不丟分).
// Only config + event history are stored; the state is rebuilt by replay.

import { replay, getGame } from './engine.js';

/** @typedef {import('./engine/types.js').GameState} GameState */
/** @typedef {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} KeyValueStore */

export const SAVE_KEY = 'granboard.game.v1';

/** @param {KeyValueStore} store @param {GameState} state */
export function saveGame(store, state) {
  if (state.phase === 'gameEnd') return clearGame(store);
  try {
    store.setItem(SAVE_KEY, JSON.stringify({ v: 1, config: state.config, history: state.history, savedAt: Date.now() }));
  } catch (_) { /* storage full / unavailable: keep playing */ }
}

/** @param {KeyValueStore} store */
export function clearGame(store) {
  try { store.removeItem(SAVE_KEY); } catch (_) { /* ignore */ }
}

/**
 * @param {KeyValueStore} store
 * @returns {{ state: GameState, savedAt: number } | null} null when nothing (valid) is saved
 */
export function loadGame(store) {
  let raw;
  try { raw = store.getItem(SAVE_KEY); } catch (_) { return null; }
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw);
    if (saved?.v !== 1 || !saved.config || !Array.isArray(saved.history)) throw new Error('bad save');
    getGame(saved.config.game); // throws for a game that no longer exists
    const state = replay(saved.config, saved.history);
    if (state.phase === 'gameEnd') throw new Error('finished');
    return { state, savedAt: Number(saved.savedAt) || 0 };
  } catch (_) {
    clearGame(store);
    return null;
  }
}
