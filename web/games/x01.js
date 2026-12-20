// GDD-2 301 / 501 / 701 倒扣賽
import { registerGame } from '../engine/core.js';
import { checkoutHint } from '../engine/checkout.js';
import { DARTS_PER_TURN } from '../engine/core.js';

/** @typedef {import('../engine/types.js').GameState} GameState */

export default registerGame({
  id: '501',
  name: { zh: '倒扣賽', en: '01' },
  category: 'classic',
  players: { min: 1, max: 4 },
  defaults: { startScore: 501, doubleOut: false, maxRounds: 15 },
  validate: (o) => (Number.isInteger(o.startScore) && o.startScore >= 2 && o.startScore <= 1001 ? null : '起始分必須是 2–1001 的整數'),

  init(s) {
    for (const p of s.players) p.remaining = s.config.options.startScore;
    s.g.turnStartRemaining = s.config.options.startScore;
  },

  onTurnStart(s) {
    s.g.turnStartRemaining = s.players[s.current].remaining;
  },

  onDart(s, dart, ctx) {
    const player = s.players[s.current];
    const doubleOut = s.config.options.doubleOut;
    player.remaining -= dart.value;
    // Leaving 1 only busts under Double Out (no double can finish it);
    // Straight Out can still finish 1 with a single 1.
    const bust =
      player.remaining < 0 ||
      (player.remaining === 1 && doubleOut) ||
      (player.remaining === 0 && doubleOut && dart.segType !== 'double');
    if (bust) {
      player.remaining = s.g.turnStartRemaining;
      ctx.emit({ kind: 'announce', text: 'BUST' });
      ctx.endTurn({ bust: true });
      return;
    }
    if (player.remaining === 0) {
      ctx.finish([player.id], 'checkout');
      ctx.emit({ kind: 'announce', text: 'CHECKOUT!' });
    }
  },

  // GDD: round limit (default 15) -> lowest remaining wins, prevents endless games
  onRoundEnd(s, ctx) {
    if (s.round < s.config.options.maxRounds) return;
    const best = Math.min(...s.players.map((p) => p.remaining));
    ctx.finish(s.players.filter((p) => p.remaining === best).map((p) => p.id), 'roundLimit');
    ctx.emit({ kind: 'announce', text: 'ROUND LIMIT' });
  },

  ranking: (s) => s.players.slice().sort((a, b) => a.remaining - b.remaining),

  view: {
    title: (s) => String(s.config.options.startScore),
    roundLabel: (s) => `${s.config.options.startScore} · ROUND ${s.round} / ${s.config.options.maxRounds}`,
    score: (p) => p.remaining,
    sub: (_p, s, isCurrent) => (isCurrent && s.phase === 'aiming' ? '投鏢中' : ''),
    hint: (s) => {
      const p = s.players[s.current];
      const route = checkoutHint(p.remaining, DARTS_PER_TURN - s.darts.length, s.config.options.doubleOut);
      return route ? 'Checkout 路線：' + route.join(' → ') : '';
    },
    resultScore: (p) => '剩 ' + p.remaining,
    resultNote: (s) => (s.decidedBy === 'roundLimit' ? '回合上限到，剩餘分最低者勝' : ''),
  },
});
