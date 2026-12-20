// Match history and leaderboards (check list M4：戰績保存與排行榜).
// The browser keeps every finished match locally and pushes it to the bridge,
// which stores it in SQLite on the Pi. Leaderboards are computed here from
// whichever history is available, so the logic lives in one place.

import { getGame, ranking } from './engine.js';

/** @typedef {import('./engine/types.js').GameState} GameState */
/**
 * @typedef {{ name: string, rank: number, won: boolean, score: number | null, label: string }} PlayerRecord
 * @typedef {{ id: string, game: string, board: string, title: string, playedAt: number,
 *   players: PlayerRecord[], synced?: boolean }} MatchRecord
 * @typedef {Pick<Storage, 'getItem' | 'setItem'>} KeyValueStore
 */

export const STATS_KEY = 'granboard.stats.v1';
export const MAX_LOCAL = 500;
const TOP_N = 10;

/**
 * Build the record of a finished game. Games with a `board` contribute a
 * leaderboard score (higher is better); the others only count wins.
 * @param {GameState} s
 * @param {number} playedAt
 * @returns {MatchRecord}
 */
export function matchRecord(s, playedAt) {
  const def = getGame(s.config.game);
  const ranked = ranking(s);
  return {
    id: `${s.config.game}-${s.config.options.seed}-${playedAt}`,
    game: s.config.game,
    board: def.board?.key ? def.board.key(s) : s.config.game,
    title: def.board?.title ? def.board.title(s) : def.view.title(s),
    playedAt,
    players: ranked.map((p, i) => ({
      name: p.name,
      rank: i + 1,
      won: s.winnerIds.includes(p.id),
      score: def.board ? def.board.score(p, s) : null,
      label: def.view.resultScore(p, s),
    })),
  };
}

/** @param {KeyValueStore} store @returns {MatchRecord[]} */
export function loadHistory(store) {
  try {
    const list = JSON.parse(store.getItem(STATS_KEY) || '[]');
    return Array.isArray(list) ? list.filter(isRecord) : [];
  } catch {
    return [];
  }
}

/** @param {KeyValueStore} store @param {MatchRecord[]} list */
export function saveHistory(store, list) {
  try {
    store.setItem(STATS_KEY, JSON.stringify(list.slice(-MAX_LOCAL)));
  } catch { /* storage full: drop silently, the bridge still has it */ }
}

/** Add (or replace by id) a record. @param {MatchRecord[]} list @param {MatchRecord} rec */
export function upsert(list, rec) {
  return [...list.filter((r) => r.id !== rec.id), rec].sort((a, b) => a.playedAt - b.playedAt);
}

/** Merge the bridge's history into the local list; the bridge's copy counts as synced. @param {MatchRecord[]} local @param {MatchRecord[]} remote */
export function mergeHistory(local, remote) {
  let out = local;
  for (const r of remote) if (isRecord(r)) out = upsert(out, { ...r, synced: true });
  return out.slice(-MAX_LOCAL); // newest only: memory stays bounded however much the bridge sends
}

/** Shape check for records that come from outside (bridge / storage). @param {any} r @returns {r is MatchRecord} */
export function isRecord(r) {
  return !!r && typeof r.id === 'string' && typeof r.game === 'string' && typeof r.board === 'string'
    && typeof r.title === 'string' && Number.isFinite(r.playedAt) && Array.isArray(r.players)
    && r.players.every((/** @type {any} */ p) => p && typeof p.name === 'string'
      && Number.isInteger(p.rank) && typeof p.won === 'boolean' && typeof p.label === 'string'
      && (p.score === null || Number.isFinite(p.score)));
}

/**
 * @param {MatchRecord[]} records
 * @returns {{ wins: { name: string, wins: number, games: number }[],
 *   top: { board: string, title: string, rows: { name: string, score: number, playedAt: number }[] }[] }}
 */
export function leaderboards(records) {
  /** @type {Map<string, { name: string, wins: number, games: number }>} */
  const byName = new Map();
  /** @type {Map<string, { board: string, title: string, rows: { name: string, score: number, playedAt: number }[] }>} */
  const tops = new Map();
  for (const r of records) {
    const solo = r.players.length === 1;
    for (const p of r.players) {
      const row = byName.get(p.name) || { name: p.name, wins: 0, games: 0 };
      row.games++;
      if (p.won && !solo) row.wins++; // a solo game isn't a win over anybody
      byName.set(p.name, row);
      if (typeof p.score === 'number') {
        const t = tops.get(r.board) || { board: r.board, title: r.title, rows: [] };
        t.rows.push({ name: p.name, score: p.score, playedAt: r.playedAt });
        tops.set(r.board, t);
      }
    }
  }
  const wins = [...byName.values()]
    .filter((w) => w.wins > 0)
    .sort((a, b) => b.wins - a.wins || a.games - b.games || a.name.localeCompare(b.name))
    .slice(0, TOP_N);
  const top = [...tops.values()].map((t) => ({
    ...t,
    rows: t.rows.sort((a, b) => b.score - a.score || a.playedAt - b.playedAt).slice(0, TOP_N),
  }));
  return { wins, top };
}
