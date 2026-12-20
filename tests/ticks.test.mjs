// The engine's clock (tick events) for countdown games. No shipped game counts time any more
// (Hot Potato counts turns), so a tiny test-only countdown game keeps the clock honest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyEvent, registerGame, replay } from '../web/engine.js';
import { play, MISS_EV, UNDO } from './helpers.mjs';

registerGame({
  id: 'test-fuse',
  name: { zh: '測試倒數', en: 'Test fuse' },
  category: 'party',
  players: { min: 2, max: 4 },
  defaults: {},
  init(s) { s.g.left = 10_000; s.g.out = 0; },
  onDart() {},
  onTick(s, ms, ctx) {
    s.g.left -= ms;
    while (s.g.left <= 0 && s.phase !== 'gameEnd') {
      const victim = s.players.find((p) => !p.eliminated);
      if (victim) ctx.eliminate(victim.id);
      s.g.out++;
      s.g.left += 10_000;
      if (s.players.filter((p) => !p.eliminated).length <= 1) ctx.finish(s.players.filter((p) => !p.eliminated).map((p) => p.id));
    }
  },
  ranking: (s) => s.players.slice(),
  view: { title: () => '', roundLabel: () => '', score: () => 0, sub: () => '', resultScore: () => '' },
});

/** @param {number} ms @returns {import('../web/engine/types.js').GameEvent} */
const tick = (ms) => ({ kind: 'tick', ms });
const newGame = () => createGame({ game: 'test-fuse', players: ['A', 'B', 'C'] });

test('back-to-back ticks fold into one history event', () => {
  let s = newGame();
  for (let i = 0; i < 5; i++) s = play(s, [tick(1000)]);
  assert.equal(s.history.length, 1);
  assert.deepEqual(s.history[0], { kind: 'tick', ms: 5000 });
  assert.deepEqual(replay(s.config, s.history), s);
});

test('undo takes back the last throw, not the time that passed', () => {
  let s = play(newGame(), [MISS_EV, tick(3000), UNDO]);
  assert.equal(s.darts.length, 0);
  assert.equal(s.g.left, 7000);
});

test('a tick that knocks someone out is a wall undo cannot cross', () => {
  let s = play(newGame(), [MISS_EV, tick(10_000)]);
  assert.equal(s.g.out, 1);
  assert.equal(applyEvent(s, UNDO).state, s, 'the knock-out stands');
});
