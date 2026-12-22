// Issue #33: which moments ask the screen for an effect. How they look is web/ui/fx.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyEvent, getGame, makeSegment } from '../web/engine.js';
import { hit, play, turn, MISS_EV, UNDO } from './helpers.mjs';

/** @typedef {import('../web/engine/types.js').GameState} GameState */
/** @typedef {import('../web/engine/types.js').GameEvent} GameEvent */

const pass = turn([MISS_EV, MISS_EV, MISS_EV]);
/** @param {GameState} s @param {GameEvent} ev */
const shown = (s, ev) => applyEvent(s, ev).effects.flatMap((fx) => (fx.kind === 'animation' ? [fx] : []));
const mood = (/** @type {GameState} */ s, seat = 0) => getGame(s.config.game).view.mood?.(s.players[seat], s);

test('01: a bust and a checkout have their own effect; a finishable score lights the card up', () => {
  const s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 40 } });
  assert.equal(mood(s), 'glow');
  assert.deepEqual(shown(s, hit(20, 'triple')).map((fx) => [fx.id, fx.playerId]), [['bust', 'p1']]);
  assert.deepEqual(shown(s, hit(20, 'double')).map((fx) => fx.id), ['celebrate']);
  assert.equal(mood(createGame({ game: '501', players: ['A'] })), '');
});

test('Count Up: 100 or more cheers, 180 celebrates', () => {
  const s = createGame({ game: 'countup', players: ['A'] });
  assert.deepEqual(shown(play(s, [hit(20, 'triple'), hit(20, 'triple')]), hit(20, 'triple')).map((fx) => fx.id), ['celebrate']);
  assert.deepEqual(shown(play(s, [hit(20, 'triple'), hit(20)]), hit(20)).map((fx) => fx.id), ['cheer']);
  assert.deepEqual(shown(play(s, [hit(20), hit(20)]), hit(20)), []);
});

test('Steal: what was taken flies from each victim to the thief; below zero greys the card', () => {
  let s = createGame({ game: 'steal', players: ['A', 'B', 'C'] });
  assert.deepEqual(shown(s, hit(5, 'double')), [{ kind: 'animation', id: 'fly', fromId: 'p2', playerId: 'p1', text: '10' }]);
  assert.deepEqual(shown(s, hit(25, 'double')).map((fx) => fx.fromId), ['p2', 'p3']);
  s = play(s, [hit(20, 'triple'), hit(20, 'triple')]);
  s.players[1].score = -5;
  assert.equal(mood(s, 1), 'down');
  assert.equal(mood(s, 0), '');
});

test('Hot Potato: the bomb flies to whoever gets it, and goes off on the one holding it', () => {
  for (let seed = 1; seed < 30; seed++) {
    let s = createGame({ game: 'hotpotato', players: ['A', 'B', 'C'], options: { seed } });
    while (s.players[s.current].id !== s.g.holder) s = play(s, pass);
    const from = s.g.holder;
    const r = applyEvent(s, { kind: 'hit', segment: makeSegment(s.g.target) });
    const flight = r.effects.find((fx) => fx.kind === 'animation' && fx.id === 'fly');
    assert.ok(flight && flight.kind === 'animation');
    assert.equal(flight.fromId, from);
    assert.notEqual(flight.playerId, from);
    const boom = r.effects.find((fx) => fx.kind === 'animation' && fx.id === 'burst');
    if (boom && boom.kind === 'animation') assert.equal(boom.playerId, flight.playerId, 'the receiver blows up');
  }
});

test('Balloon Pop: a hit shakes the balloon, an empty one bursts, a nearly full one trembles', () => {
  let s = createGame({ game: 'balloon', players: ['A', 'B'], options: { seed: 1 } });
  assert.ok(shown(s, hit(25)).some((fx) => fx.id === 'burst' && fx.playerId === 'p2')); // 10 - 25
  s.players[1].score = 60;
  assert.deepEqual(shown(s, hit(25)).map((fx) => fx.id), ['hurt']);
  s.players[0].score = 85;
  assert.equal(mood(s), 'tense');
});

test('undo never plays an effect again', () => {
  let s = createGame({ game: 'countup', players: ['A'] });
  s = play(s, [hit(20, 'triple'), hit(20, 'triple'), hit(20, 'triple')]);
  assert.deepEqual(shown(s, UNDO), []);
});
