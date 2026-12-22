// Rules and screen helpers that several games share. Each one used to be copied
// into every game that needed it; keeping one copy means a fix (e.g. how a tie
// is announced) reaches every game at once. Pure functions, no DOM.
import { benchAllBut } from '../engine/core.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').Player} Player */
/** @typedef {import('../engine/types.js').TurnContext} TurnContext */

export const TIEBREAK_LABEL = '⚔ 決勝回合 TIEBREAK';

/** "ROUND n / rounds" for games with a fixed number of rounds (`options.rounds`). @param {GameState} s */
export const roundsLabel = (s) => `ROUND ${Math.min(s.round, s.config.options.rounds)} / ${s.config.options.rounds}`;

/** Same, but shows the tiebreak round once one is being played. @param {GameState} s */
export const roundsOrTiebreakLabel = (s) => (s.g.tiebreak ? TIEBREAK_LABEL : roundsLabel(s));

/** "ROUND n / maxRounds" for games that end on their own and only cap the rounds. @param {GameState} s */
export const roundLimitLabel = (s) => `ROUND ${s.round} / ${s.config.options.maxRounds}`;

/** Whether this round is (or is past) the last of `options.rounds`. @param {GameState} s */
export const lastRound = (s) => s.round >= s.config.options.rounds;

/**
 * Ranking by score, high first; equal scores fall back to a per-player number
 * (also high first), then keep seat order.
 * @param {string} [thenBy] e.g. 'bestDart', 'targetHits'
 * @returns {(s: GameState) => Player[]}
 */
export const rankByScore = (thenBy) => (s) =>
  s.players.slice().sort((a, b) => b.score - a.score || (thenBy ? b[thenBy] - a[thenBy] : 0));

/**
 * After the last round the top score wins; a tie gives joint winners.
 * @param {GameState} s @param {TurnContext} ctx
 */
export function finishTopScoreAfterLastRound(s, ctx) {
  if (!lastRound(s)) return;
  const best = Math.max(...s.players.map((p) => p.score));
  ctx.finish(s.players.filter((p) => p.score === best).map((p) => p.id), 'score');
  ctx.emit({ kind: 'announce', text: 'WINNER' });
}

/**
 * docs/game-design.md 共通平手原則: the first time the top score is shared, start
 * one extra round that only the tied players throw.
 * @param {GameState} s @param {TurnContext} ctx
 * @returns {Player[] | null} the players on the top score, or null when the tiebreak round just started
 */
export function leadersOrTiebreak(s, ctx) {
  // in the tiebreak only the tied players threw, so only they can win it
  const contenders = s.players.filter((p) => !p.benched);
  const best = Math.max(...contenders.map((p) => p.score));
  const leaders = contenders.filter((p) => p.score === best);
  if (!s.g.tiebreak && leaders.length > 1) {
    s.g.tiebreak = true;
    benchAllBut(s, leaders.map((p) => p.id));
    ctx.emit({ kind: 'announce', text: 'TIE — EXTRA ROUND' });
    return null;
  }
  return leaders;
}

/** Every dart of the turn hit its target. @param {string[]} results per dart: 'hit' | other */
export const allThreeHit = (results) => results.length === 3 && results.every((r) => r === 'hit');

/**
 * This turn's targets for one-target-per-dart games: which were hit or missed, which is next.
 * Reads `s.g.targets` and `s.g.results`.
 * @template T
 * @param {GameState} s @param {(t: T) => string} label
 * @returns {import('../engine/types.js').TargetChip[]}
 */
export const targetChips = (s, label) =>
  s.g.targets.map((/** @type {T} */ t, /** @type {number} */ i) => {
    const r = s.g.results[i];
    const next = i === s.darts.length && s.phase === 'aiming';
    return { label: label(t), mark: r === 'hit' ? 'hit' : r ? 'miss' : next ? 'next' : '' };
  });
