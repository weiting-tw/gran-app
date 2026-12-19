import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerGame, createGame, applyEvent, replay, listGames } from '../web/engine.js';
import { hit, play, turn, MISS_EV, CHANGE, UNDO } from './helpers.mjs';

// Minimal game exercising the core hooks: a hit on 20 eliminates the next
// player; a bull asks the thrower to pick a target (selectTarget phase).
registerGame({
  id: 'test-core',
  name: { zh: '測試', en: 'test' },
  category: 'custom',
  players: { min: 1, max: 6 },
  defaults: { rounds: 2 },
  init(s) {
    s.g.picked = [];
  },
  onDart(s, dart, ctx) {
    s.players[s.current].score += dart.value;
    if (dart.section === 20) {
      const next = s.players[(s.current + 1) % s.players.length];
      ctx.eliminate(next.id);
    }
    if (dart.section === 25) s.phase = 'selectTarget';
  },
  onEvent(s, ev) {
    if (ev.kind === 'selectTarget') {
      s.g.picked.push(ev.playerId);
      s.phase = 'aiming';
    }
  },
  onRoundEnd(s, ctx) {
    if (s.round >= s.config.options.rounds) ctx.finish([s.players[0].id]);
  },
  ranking: (s) => s.players.slice(),
  view: {
    title: () => 'test',
    roundLabel: () => '',
    score: (p) => p.score,
    sub: () => '',
    resultScore: (p) => String(p.score),
  },
});

test('registry lists the built-in games', () => {
  const ids = listGames().map((g) => g.id);
  assert.ok(ids.includes('countup'));
  assert.ok(ids.includes('501'));
});

test('options merge over game defaults', () => {
  assert.equal(createGame({ game: 'test-core', players: ['A'] }).config.options.rounds, 2);
  assert.equal(createGame({ game: 'test-core', players: ['A'], options: { rounds: 5 } }).config.options.rounds, 5);
});

test('unknown game throws', () => {
  assert.throws(() => createGame({ game: 'nope', players: ['A'] }), /unknown game/);
});

test('eliminated players are skipped when the turn advances', () => {
  let s = createGame({ game: 'test-core', players: ['A', 'B', 'C'], options: { rounds: 9 } });
  s = play(s, turn([hit(20), MISS_EV, MISS_EV])); // A eliminates B
  assert.equal(s.players[1].eliminated, true);
  assert.equal(s.current, 2); // C, not B
  s = play(s, turn([MISS_EV, MISS_EV, MISS_EV])); // C -> wraps to A, round 2
  assert.equal(s.current, 0);
  assert.equal(s.round, 2);
});

test('selectTarget phase blocks darts until a target is picked, then finishes the turn', () => {
  let s = createGame({ game: 'test-core', players: ['A', 'B'] });
  s = play(s, [hit(1), hit(1), hit(25)]);
  assert.equal(s.phase, 'selectTarget');
  assert.equal(applyEvent(s, hit(5)).state, s); // ignored
  assert.equal(applyEvent(s, CHANGE).state, s); // ignored
  s = play(s, [{ kind: 'selectTarget', playerId: 'p2' }]);
  assert.deepEqual(s.g.picked, ['p2']);
  assert.equal(s.phase, 'turnEnd'); // 3rd dart was the bull
});

test('selectTarget is ignored outside its phase', () => {
  const s = createGame({ game: 'test-core', players: ['A', 'B'] });
  assert.equal(applyEvent(s, { kind: 'selectTarget', playerId: 'p2' }).state, s);
});

test('undo across a selectTarget step replays correctly', () => {
  let s = createGame({ game: 'test-core', players: ['A', 'B'] });
  s = play(s, [hit(25), { kind: 'selectTarget', playerId: 'p2' }, UNDO]);
  assert.equal(s.phase, 'selectTarget');
  assert.deepEqual(s.g.picked, []);
});

test('replay rebuilds the same state from config + history', () => {
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 301 } });
  s = play(s, [...turn([hit(20, 'triple'), hit(19, 'triple'), hit(25)]), hit(1), MISS_EV]);
  assert.deepEqual(replay(s.config, s.history), s);
});

test('round end can finish the game', () => {
  let s = createGame({ game: 'test-core', players: ['A', 'B'] });
  for (let r = 0; r < 2; r++) s = play(s, [...turn([MISS_EV, MISS_EV, MISS_EV]), ...turn([MISS_EV, MISS_EV, MISS_EV])]);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
});
