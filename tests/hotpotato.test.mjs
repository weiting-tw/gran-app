import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyEvent } from '../web/engine.js';
import { fuseFor } from '../web/games/hotpotato.js';
import { hit, play, turn, MISS_EV, CHANGE, UNDO } from './helpers.mjs';

/** @param {string[]} players */
const newGame = (players, seed = 5) => createGame({ game: 'hotpotato', players, options: { seed } });
/** @param {number} ms @returns {import('../web/engine/types.js').GameEvent} */
const tick = (ms) => ({ kind: 'tick', ms });
/** Turn the seat order so the holder throws first. @param {import('../web/engine/types.js').GameState} s */
function toHolder(s) {
  while (s.players[s.current].id !== s.g.holder) s = play(s, turn([MISS_EV, MISS_EV, MISS_EV]));
  return s;
}
const targetHit = (/** @type {number} */ t, /** @type {any} */ type = 'single') => hit(t, t === 25 && type === 'triple' ? 'double' : type);

test('fuse: 90-150 seconds depending on players', () => {
  assert.equal(fuseFor(3), 90_000);
  assert.equal(fuseFor(5), 125_000);
  assert.equal(fuseFor(6), 150_000);
  assert.equal(newGame(['A', 'B', 'C']).g.timeLeft, 90_000);
});

test('the holder passes to the next player by hitting the target; turn ends', () => {
  let s = toHolder(newGame(['A', 'B', 'C', 'D']));
  const me = s.players[s.current];
  const nextId = s.players[(s.current + 1) % 4].id;
  const t = s.g.target;
  s = play(s, [MISS_EV, targetHit(t)]);
  assert.equal(s.g.holder, nextId);
  assert.equal(s.phase, 'turnEnd');
  assert.notEqual(s.g.holder, me.id);
  assert.notEqual(s.g.target, t);
});

test('non-holders hitting the target change nothing', () => {
  let s = newGame(['A', 'B', 'C']);
  if (s.players[s.current].id === s.g.holder) s = play(s, turn([MISS_EV, MISS_EV, MISS_EV]));
  const holder = s.g.holder;
  s = play(s, [targetHit(s.g.target)]);
  assert.equal(s.g.holder, holder);
});

test('double / triple on the target lets the holder pick anyone', () => {
  let s = toHolder(newGame(['A', 'B', 'C', 'D']));
  s = play(s, [targetHit(s.g.target, 'triple')]);
  assert.equal(s.phase, 'selectTarget');
  const far = s.players[(s.current + 2) % 4].id;
  s = play(s, [{ kind: 'selectTarget', playerId: far }]);
  assert.equal(s.g.holder, far);
});

test('the clock keeps running between turns; at zero the holder is out and a shorter round starts', () => {
  let s = newGame(['A', 'B', 'C']);
  const first = s.g.holder;
  s = play(s, [tick(60_000), CHANGE]);
  s = play(s, [tick(29_000)]);
  assert.equal(s.g.timeLeft, 1_000);
  const r = applyEvent(s, tick(1_000));
  assert.ok(r.effects.some((e) => e.kind === 'announce' && e.text.includes('出局')));
  s = r.state;
  assert.equal(s.players.find((p) => p.id === first)?.eliminated, true);
  assert.equal(s.g.bombRound, 2);
  assert.equal(s.g.timeLeft, 75_000);
  assert.notEqual(s.g.holder, first);
});

test('heartbeat sound in the last 10 seconds', () => {
  const s = play(newGame(['A', 'B', 'C']), [tick(80_000)]);
  assert.ok(applyEvent(s, tick(1_000)).effects.some((e) => e.kind === 'sound' && e.id === 'heartbeat'));
});

test('a thrower who explodes mid-turn loses the rest of the turn and is skipped', () => {
  let s = toHolder(newGame(['A', 'B', 'C']));
  const me = s.players[s.current].id;
  s = play(s, [MISS_EV, tick(90_000)]);
  assert.equal(s.phase, 'turnEnd');
  s = play(s, [CHANGE]);
  assert.notEqual(s.players[s.current].id, me);
});

test('last player standing wins; ranking by survival', () => {
  let s = newGame(['A', 'B', 'C']);
  s = play(s, [tick(90_000)]);
  s = play(s, [tick(75_000)]);
  assert.equal(s.phase, 'gameEnd');
  assert.equal(s.winnerIds.length, 1);
  assert.equal(s.players.find((p) => p.id === s.winnerIds[0])?.eliminated, false);
});

test('undo takes back the pass but not the time that passed', () => {
  let s = toHolder(newGame(['A', 'B', 'C']));
  const holder = s.g.holder;
  s = play(s, [targetHit(s.g.target), tick(5_000), UNDO]);
  assert.equal(s.g.holder, holder);
  assert.equal(s.g.timeLeft, 85_000);
});

test('back-to-back ticks fold into one history event', () => {
  let s = newGame(['A', 'B', 'C']);
  for (let i = 0; i < 10; i++) s = play(s, [tick(1000)]);
  assert.equal(s.history.length, 1);
  assert.deepEqual(s.history[0], { kind: 'tick', ms: 10_000 });
});

test('replaying folded ticks lands on exactly the live state, explosions included', async () => {
  const { replay } = await import('../web/engine.js');
  for (const seed of [1, 2, 3, 4, 5]) {
    let s = newGame(['A', 'B', 'C', 'D'], seed);
    for (let i = 0; i < 400 && s.phase !== 'gameEnd'; i++) {
      s = play(s, [tick(1000)]);
      if (i % 4 === 0) s = play(s, s.phase === 'turnEnd' ? [CHANGE] : [targetHit(s.g.target)]);
      if (i % 7 === 0 && s.phase === 'selectTarget') s = play(s, [{ kind: 'selectTarget', playerId: s.players.find((p) => !p.eliminated && p.id !== s.g.holder)?.id ?? '' }]);
    }
    assert.ok(s.g.bombRound > 1, 'test should cross at least one explosion');
    assert.deepEqual(replay(s.config, s.history), s);
  }
});

test('undo cannot reach back past an explosion (it would blow up someone else)', () => {
  let s = newGame(['A', 'B', 'C']);
  const first = s.g.holder;
  s = play(s, [MISS_EV, tick(90_000)]);
  assert.equal(s.players.find((p) => p.id === first)?.eliminated, true);
  assert.equal(applyEvent(s, UNDO).state, s, 'the explosion stands');
  // play after the explosion can still be undone, up to the explosion
  if (s.phase === 'turnEnd') s = play(s, [CHANGE]);
  if (s.phase === 'selectTarget') s = play(s, [{ kind: 'selectTarget', playerId: s.players.find((p) => !p.eliminated && p.id !== s.g.holder)?.id ?? '' }]);
  assert.equal(s.phase, 'aiming');
  const before = s;
  s = play(s, [MISS_EV]);
  const afterUndo = applyEvent(s, UNDO).state;
  assert.equal(afterUndo.darts.length, before.darts.length);
  assert.notEqual(afterUndo, s);
  assert.equal(afterUndo.players.find((p) => p.id === first)?.eliminated, true);
});
