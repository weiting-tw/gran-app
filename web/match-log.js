// The page's match history: kept in local storage and copied to the bridge's
// SQLite (web/stats.js has the record format and the leaderboards). No DOM.

import { matchRecord, loadHistory, saveHistory, upsert, mergeHistory } from './stats.js';

/** @typedef {import('./engine/types.js').GameState} GameState */
/** @typedef {import('./stats.js').MatchRecord} MatchRecord */
/** @typedef {import('./stats.js').KeyValueStore} KeyValueStore */

/** the bridge stores what the match was, not our local sync flag @param {MatchRecord} rec */
function toWire(rec) {
  const copy = { ...rec };
  delete copy.synced;
  return copy;
}

/**
 * @param {KeyValueStore} store
 * @param {(msg: object) => void} send   to the bridge; may drop the message when it is offline
 */
export function createMatchLog(store, send) {
  let history = loadHistory(store);
  /** @type {GameState | null} */
  let recorded = null; // the finished state already recorded (the result screen can draw twice)

  return {
    /** @returns {MatchRecord[]} */
    records: () => history,

    /** Keep a finished game, once. @param {GameState} state @param {number} playedAt */
    record(state, playedAt) {
      if (recorded === state) return;
      recorded = state;
      const rec = { ...matchRecord(state, playedAt), synced: false };
      history = upsert(history, rec);
      saveHistory(store, history);
      send({ type: 'saveMatch', match: toWire(rec) });
    },

    /** The bridge just came up: resend what it hasn't confirmed, then ask for its history. */
    sync() {
      for (const rec of history.filter((r) => !r.synced)) send({ type: 'saveMatch', match: toWire(rec) });
      send({ type: 'history' });
    },

    /**
     * Handle a bridge message (others are ignored).
     * @param {any} ev
     * @returns {boolean} true when the bridge's history changed the records (redraw the leaderboard)
     */
    onBridgeMessage(ev) {
      if (ev.type === 'matchSaved') {
        history = history.map((r) => (r.id === ev.id ? { ...r, synced: true } : r));
        saveHistory(store, history);
      } else if (ev.type === 'history' && Array.isArray(ev.records)) {
        history = mergeHistory(history, ev.records);
        saveHistory(store, history);
        return true;
      }
      return false;
    },
  };
}
