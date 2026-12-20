// Changing player before all three darts are thrown counts the unthrown darts as misses,
// in every game, and one UNDO takes the whole change back (auto misses included).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../web/engine.js';
import { hit, play, MISS_EV, CHANGE, UNDO } from './helpers.mjs';

const GAMES = [
  { game: 'countup', players: ['A', 'B'] },
  { game: '501', players: ['A', 'B'], options: { startScore: 301 } },
  { game: 'cricket', players: ['A', 'B'] },
  { game: 'steal', players: ['A', 'B'] },
  { game: 'balloon', players: ['A', 'B'] },
  { game: 'targetrush', players: ['A', 'B'] },
  { game: 'hotpotato', players: ['A', 'B', 'C'] },
  { game: 'chaos', players: ['A', 'B'], options: { seed: 7 } },
  { game: 'random3', players: ['A', 'B'] },
];

/**
 * What a player sees after the turn: scores and flags, not the event log.
 * @param {import('../web/engine/types.js').GameState} s
 */
const scoreboard = (s) => JSON.stringify({ players: s.players, phase: s.phase, current: s.current, darts: s.darts });

for (const config of GAMES) {
  test(`${config.game}: early change = the remaining darts thrown as MISS`, () => {
    const start = createGame(config);
    const oneDart = play(start, [hit(1)]);
    assert.equal(oneDart.darts.length, 1, 'one dart thrown');

    const early = play(oneDart, [CHANGE]);
    const byHand = play(oneDart, [MISS_EV, MISS_EV]);
    assert.equal(scoreboard(early), scoreboard(byHand), 'same result as pressing MISS twice');
    assert.equal(early.darts.length, 3);
    assert.ok(early.darts.slice(1).every((d) => d.value === 0 && d.segType === 'miss'), 'filled darts are misses');
    assert.notEqual(early.phase, 'aiming', 'the turn is over');

    const undone = play(early, [UNDO]);
    assert.equal(scoreboard(undone), scoreboard(oneDart), 'one UNDO takes back the change and its misses');
  });
}
