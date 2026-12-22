// What a moment of the game is worth on screen and in sound: how good a dart or a turn was,
// whether a round is the last one. Pure functions, no DOM (tests/moments.test.mjs).

import { getGame } from '../engine.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {'miss' | 'single' | 'double' | 'triple' | 'bull' | 'dbull'} DartTier */
/** @typedef {0 | 1 | 2 | 3 | 4} TurnTier   0 plain, 1 good (60+), 2 TON (100+), 3 140+, 4 the maximum (180) */

/** @param {{ section?: number, segType?: string, value?: number }} dart @returns {DartTier} */
export function dartTier(dart) {
  if (dart.segType === 'miss' || dart.value === 0) return 'miss';
  if (dart.section === 25) return dart.segType === 'double' ? 'dbull' : 'bull';
  return dart.segType === 'triple' ? 'triple' : dart.segType === 'double' ? 'double' : 'single';
}

/** @param {number} total @returns {TurnTier} */
export const turnTier = (total) => (total >= 180 ? 4 : total >= 140 ? 3 : total >= 100 ? 2 : total >= 60 ? 1 : 0);

/** The current player's score as the card shows it, or null when it is not a number. @param {GameState} s */
export function shownScore(s) {
  const n = Number(getGame(s.config.game).view.score(s.players[s.current], s));
  return Number.isFinite(n) ? n : null;
}

/**
 * What the turn that just ended brought the player, as the card counts it.
 * @param {GameState} s @param {number | null} before the score when the turn began
 * @returns {number | null} null when there is nothing to show: a bust, no gain, or the game has
 *   its own line for this turn (Chaos keeps it secret, 01 announces the leg)
 */
export function turnGain(s, before) {
  const { view } = getGame(s.config.game);
  const now = shownScore(s);
  if (s.phase !== 'turnEnd' || s.bust || view.turnEndText?.(s) || before === null || now === null) return null;
  const gain = view.countsDown ? before - now : now - before;
  return gain > 0 ? gain : null;
}

/** "ROUND 8 / 8": nothing comes after this round. @param {string} label */
export function isLastRound(label) {
  const m = /(\d+) \/ (\d+)/.exec(label);
  return !!m && m[1] === m[2];
}
