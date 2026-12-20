import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyEvent, replay } from '../web/engine.js';
import { fuseRange } from '../web/games/hotpotato.js';
import { hit, play, turn, MISS_EV, CHANGE, UNDO } from './helpers.mjs';

/** @typedef {import('../web/engine/types.js').GameState} GameState */

/** @param {string[]} players */
const newGame = (players, seed = 5) => createGame({ game: 'hotpotato', players, options: { seed } });
const MISSES = turn([MISS_EV, MISS_EV, MISS_EV]);
/** Turn the seat order so the holder throws first (each skipped turn burns fuse). @param {GameState} s */
function toHolder(s) {
  while (s.players[s.current].id !== s.g.holder) s = play(s, MISSES);
  return s;
}
const targetHit = (/** @type {number} */ t, /** @type {any} */ type = 'single') => hit(t, t === 25 && type === 'triple' ? 'double' : type);
/** A seed whose first fuse is at least `turns` turns. @param {number} turns */
const seedWithFuse = (turns) => {
  for (let seed = 1; seed < 500; seed++) if (newGame(['A', 'B', 'C', 'D'], seed).g.turnsLeft >= turns) return seed;
  throw new Error('no seed');
};

test('fuse: a hidden 4-7 turns, one turn shorter for each new bomb, never under 2', () => {
  assert.deepEqual(fuseRange(1), { min: 4, max: 7 });
  assert.deepEqual(fuseRange(2), { min: 3, max: 6 });
  assert.deepEqual(fuseRange(3), { min: 2, max: 5 });
  assert.deepEqual(fuseRange(9), { min: 2, max: 3 });
  const seen = new Set();
  for (let seed = 1; seed <= 200; seed++) {
    const t = newGame(['A', 'B', 'C'], seed).g.turnsLeft;
    assert.ok(t >= 4 && t <= 7, `fuse ${t}`);
    seen.add(t);
  }
  assert.equal(seen.size, 4, 'every length 4-7 comes up');
  assert.equal(newGame(['A', 'B', 'C'], 9).g.turnsLeft, newGame(['A', 'B', 'C'], 9).g.turnsLeft, 'seeded');
});

test('the holder passes to the next player by hitting the target; turn ends', () => {
  let s = toHolder(newGame(['A', 'B', 'C', 'D'], seedWithFuse(5)));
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
  let s = newGame(['A', 'B', 'C'], seedWithFuse(5));
  if (s.players[s.current].id === s.g.holder) s = play(s, MISSES);
  const holder = s.g.holder;
  s = play(s, [targetHit(s.g.target)]);
  assert.equal(s.g.holder, holder);
});

test('double / triple on the target lets the holder pick anyone', () => {
  let s = toHolder(newGame(['A', 'B', 'C', 'D'], seedWithFuse(5)));
  s = play(s, [targetHit(s.g.target, 'triple')]);
  assert.equal(s.phase, 'selectTarget');
  const far = s.players[(s.current + 2) % 4].id;
  s = play(s, [{ kind: 'selectTarget', playerId: far }]);
  assert.equal(s.g.holder, far);
});

test('every finished turn burns one turn of the fuse; at zero whoever holds the bomb is out', () => {
  let s = newGame(['A', 'B', 'C', 'D'], 3);
  const fuse = s.g.turnsLeft;
  for (let i = 1; i < fuse; i++) {
    s = play(s, MISSES);
    assert.equal(s.g.turnsLeft, fuse - i);
  }
  const holder = s.g.holder;
  const r = applyEvent(play(s, [MISS_EV, MISS_EV]), MISS_EV); // the last turn of the fuse ends
  assert.ok(r.effects.some((e) => e.kind === 'announce' && e.text.includes('出局')));
  s = r.state;
  assert.equal(s.players.find((p) => p.id === holder)?.eliminated, true);
  assert.equal(s.g.bombRound, 2);
  const { min, max } = fuseRange(2);
  assert.ok(s.g.turnsLeft >= min && s.g.turnsLeft <= max, 'the next bomb has a fresh, shorter fuse');
  assert.notEqual(s.g.holder, holder);
});

test('a pass on the last turn of the fuse blows up the player who just got the bomb', () => {
  let tested = 0;
  for (let seed = 1; seed < 60; seed++) {
    let s = newGame(['A', 'B', 'C'], seed);
    while (s.g.turnsLeft > 1) s = play(s, MISSES);
    if (s.players[s.current].id !== s.g.holder) continue;
    const receiver = s.players[(s.current + 1) % 3].id;
    s = play(s, [targetHit(s.g.target)]);
    assert.equal(s.players.find((p) => p.id === receiver)?.eliminated, true, `seed ${seed}`);
    tested++;
  }
  assert.ok(tested > 0);
});

test('heartbeat only when the bomb is on its last turn; nothing shows how many turns are left', () => {
  let s = newGame(['A', 'B', 'C', 'D'], seedWithFuse(4));
  let beats = 0;
  while (s.g.bombRound === 1) {
    const r = applyEvent(s, s.phase === 'turnEnd' ? CHANGE : MISS_EV);
    if (r.effects.some((e) => e.kind === 'sound' && e.id === 'heartbeat')) {
      beats++;
      assert.equal(r.state.g.turnsLeft, 1);
    }
    s = r.state;
  }
  assert.equal(beats, 1);
});

test('last player standing wins; ranking by survival', () => {
  let s = newGame(['A', 'B', 'C']);
  for (let i = 0; i < 200 && s.phase !== 'gameEnd'; i++) s = play(s, s.phase === 'turnEnd' ? [CHANGE] : [MISS_EV]);
  assert.equal(s.phase, 'gameEnd');
  assert.equal(s.winnerIds.length, 1);
  assert.equal(s.players.find((p) => p.id === s.winnerIds[0])?.eliminated, false);
  assert.equal(s.players.filter((p) => p.eliminated).length, 2);
});

test('undo takes back the turn that blew the bomb up', () => {
  let s = newGame(['A', 'B', 'C', 'D'], 3);
  while (s.g.turnsLeft > 1) s = play(s, MISSES);
  const before = play(s, [MISS_EV, MISS_EV]);
  const after = play(before, [MISS_EV]);
  assert.equal(after.g.bombRound, 2, 'exploded');
  const back = play(after, [UNDO]);
  assert.equal(back.g.bombRound, 1);
  assert.ok(back.players.every((p) => !p.eliminated));
  assert.deepEqual(back.players, before.players);
});

test('replay of a whole game lands on exactly the live state', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    let s = newGame(['A', 'B', 'C', 'D'], seed);
    for (let i = 0; i < 300 && s.phase !== 'gameEnd'; i++) {
      if (s.phase === 'turnEnd') s = play(s, [CHANGE]);
      else if (s.phase === 'selectTarget') s = play(s, [{ kind: 'selectTarget', playerId: s.players.find((p) => !p.eliminated && p.id !== s.g.holder)?.id ?? '' }]);
      else s = play(s, [i % 3 === 0 ? targetHit(s.g.target, i % 2 ? 'double' : 'single') : MISS_EV]);
    }
    assert.ok(s.g.bombRound > 1, 'test should cross at least one explosion');
    assert.deepEqual(replay(s.config, s.history), s);
  }
});
