import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createQueue, recordResult, addContender, removeContender, stageNames, crowned, standings, contender,
} from '../web/queue.js';

const MATCH = { game: 'countup', options: { rounds: 4 } };
const names = (/** @type {import('../web/queue.js').QueueState} */ q) => q.queue.map((id) => contender(q, id).name);

test('needs at least 3 players; first two take the stage', () => {
  assert.throws(() => createQueue(['A', 'B'], MATCH), /至少/);
  const q = createQueue(['A', ' B ', '', 'C', 'D'], MATCH);
  assert.deepEqual(stageNames(q), ['A', 'B']);
  assert.deepEqual(names(q), ['C', 'D']);
});

test('winner stays, loser goes to the back, next in line steps up', () => {
  let q = createQueue(['A', 'B', 'C', 'D'], MATCH);
  q = recordResult(q, [0]); // A beats B
  assert.deepEqual(stageNames(q), ['A', 'C']);
  assert.deepEqual(names(q), ['D', 'B']);
  assert.equal(contender(q, 'q1').streak, 1);
  q = recordResult(q, [1]); // C beats A
  assert.deepEqual(stageNames(q), ['C', 'D']);
  assert.deepEqual(names(q), ['B', 'A']);
  assert.equal(contender(q, 'q1').streak, 0);
  assert.equal(q.matchNo, 3);
});

test('a tie goes to the challenger', () => {
  let q = createQueue(['A', 'B', 'C'], MATCH);
  q = recordResult(q, [0, 1]);
  assert.equal(q.lastWinner, 'q2');
  assert.deepEqual(stageNames(q), ['B', 'C']);
  q = recordResult(q, []);
  assert.equal(q.lastWinner, 'q3');
});

test('3 straight wins crowns the holder; 5 sends them to rest in the hall of fame', () => {
  let q = createQueue(['A', 'B', 'C'], MATCH);
  for (let i = 0; i < 3; i++) q = recordResult(q, [0]);
  assert.equal(crowned(q)?.name, 'A');
  q = recordResult(q, [0]);
  q = recordResult(q, [0]); // 5th straight
  assert.deepEqual(q.hallOfFame, [{ name: 'A', streak: 5 }]);
  assert.equal(q.restedChampion, 'q1');
  assert.ok(!q.stage.includes('q1'));
  assert.equal(names(q).at(-1), 'A');
  assert.equal(contender(q, 'q1').bestStreak, 5);
  assert.equal(crowned(q), null);
});

test('only two left: a 5-streak champion is honoured but has nobody to make way for', () => {
  let q = removeContender(createQueue(['A', 'B', 'C'], MATCH), 'q3');
  for (let i = 0; i < 5; i++) q = recordResult(q, [0]);
  assert.deepEqual(q.hallOfFame, [{ name: 'A', streak: 5 }]);
  assert.equal(q.restedChampion, null, 'nobody was sent to rest');
  assert.equal(q.streakReset, true);
  assert.deepEqual(stageNames(q), ['A', 'B']);
  assert.equal(contender(q, 'q1').streak, 0);
  assert.equal(crowned(q), null);
  q = recordResult(q, [0]);
  assert.equal(q.streakReset, false, 'said once');
  assert.equal(contender(q, 'q1').streak, 1);
});

test('late arrivals join the back; leaving players are replaced', () => {
  let q = createQueue(['A', 'B', 'C'], MATCH);
  q = addContender(q, 'D');
  assert.deepEqual(names(q), ['C', 'D']);
  q = removeContender(q, 'q2'); // B on stage -> C steps up
  assert.deepEqual(stageNames(q), ['A', 'C']);
  assert.deepEqual(names(q), ['D']);
  q = removeContender(q, 'q4'); // D leaves the line
  assert.deepEqual(names(q), []);
  assert.equal(removeContender(q, 'q1'), q); // only 2 left: refused
});

test('standings sort by wins then best streak', () => {
  let q = createQueue(['A', 'B', 'C'], MATCH);
  q = recordResult(q, [0]); // A
  q = recordResult(q, [0]); // A
  q = recordResult(q, [1]); // B beats A
  assert.deepEqual(standings(q).map((c) => c.name), ['A', 'B', 'C']);
});
