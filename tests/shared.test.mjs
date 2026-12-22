import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../web/engine.js';
import {
  roundsLabel, roundsOrTiebreakLabel, roundLimitLabel, TIEBREAK_LABEL, rankByScore,
  finishTopScoreAfterLastRound, leadersOrTiebreak, allThreeHit, targetChips,
} from '../web/games/shared.js';

/** @typedef {import('../web/engine/types.js').TurnContext} TurnContext */
/** @typedef {import('../web/engine/types.js').Effect} Effect */

/** A context that records what a hook did. */
function recorder() {
  /** @type {Effect[]} */
  const effects = [];
  /** @type {{ ids: string[], by: string | null } | null} */
  let finished = null;
  /** @type {TurnContext} */
  const ctx = {
    emit: (fx) => effects.push(fx),
    endTurn: () => {},
    finish: (ids, by = null) => { finished = { ids, by }; },
    eliminate: () => {},
  };
  return { ctx, effects, finished: () => finished };
}

test('round labels', () => {
  const s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 4 } });
  assert.equal(roundsLabel(s), 'ROUND 1 / 4');
  s.round = 9; // past the end (game over screen) still shows the last round
  assert.equal(roundsLabel(s), 'ROUND 4 / 4');
  s.g.tiebreak = true;
  assert.equal(roundsOrTiebreakLabel(s), TIEBREAK_LABEL);
  const c = createGame({ game: 'cricket', players: ['A', 'B'] });
  assert.equal(roundLimitLabel(c), `ROUND 1 / ${c.config.options.maxRounds}`);
});

test('rankByScore: score first, then the given number, then seat order', () => {
  const s = createGame({ game: 'countup', players: ['A', 'B', 'C'] });
  s.players[0].score = 50; s.players[0].bestDart = 20;
  s.players[1].score = 50; s.players[1].bestDart = 60;
  s.players[2].score = 90;
  assert.deepEqual(rankByScore('bestDart')(s).map((p) => p.name), ['C', 'B', 'A']);
  assert.deepEqual(rankByScore()(s).map((p) => p.name), ['C', 'A', 'B']);
});

test('finishTopScoreAfterLastRound: nothing before the last round, joint winners on a tie', () => {
  const s = createGame({ game: 'random3', players: ['A', 'B', 'C'], options: { rounds: 2 } });
  s.players[0].score = 40; s.players[1].score = 40; s.players[2].score = 10;
  const early = recorder();
  finishTopScoreAfterLastRound(s, early.ctx);
  assert.equal(early.finished(), null);
  s.round = 2;
  const last = recorder();
  finishTopScoreAfterLastRound(s, last.ctx);
  assert.deepEqual(last.finished(), { ids: ['p1', 'p2'], by: 'score' });
  assert.deepEqual(last.effects, [{ kind: 'announce', text: 'WINNER' }]);
});

test('leadersOrTiebreak: a first tie benches everyone else, a second tie returns the leaders', () => {
  const s = createGame({ game: 'countup', players: ['A', 'B', 'C'] });
  s.players[0].score = 30; s.players[1].score = 30; s.players[2].score = 5;
  const first = recorder();
  assert.equal(leadersOrTiebreak(s, first.ctx), null);
  assert.equal(s.g.tiebreak, true);
  assert.deepEqual(s.players.map((p) => !!p.benched), [false, false, true]);
  assert.deepEqual(first.effects, [{ kind: 'announce', text: 'TIE — EXTRA ROUND' }]);
  s.players[2].score = 999; // sitting out the tiebreak: can't win it
  const again = recorder();
  assert.deepEqual(leadersOrTiebreak(s, again.ctx)?.map((p) => p.id), ['p1', 'p2']);
  assert.deepEqual(again.effects, []);
});

test('allThreeHit and targetChips', () => {
  assert.equal(allThreeHit(['hit', 'hit', 'hit']), true);
  assert.equal(allThreeHit(['hit', 'hit']), false);
  assert.equal(allThreeHit(['hit', 'near', 'hit']), false);
  const s = createGame({ game: 'random3', players: ['A'] });
  s.g.targets = [5, 25, 7];
  s.g.results = ['hit'];
  s.darts = [/** @type {any} */ ({})];
  assert.deepEqual(targetChips(s, (/** @type {number} */ n) => (n === 25 ? 'BULL' : String(n))), [
    { label: '5', mark: 'hit' }, { label: 'BULL', mark: 'next' }, { label: '7', mark: '' },
  ]);
  s.g.results = ['near']; // close is still not the target
  assert.equal(targetChips(s, String)[0].mark, 'miss');
});
