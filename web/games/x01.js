// GDD-2 301 / 501 / 701 倒扣賽
import { registerGame } from '../engine/core.js';
import { checkoutHint } from '../engine/checkout.js';
import { DARTS_PER_TURN } from '../engine/core.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').Player} Player */
/** @typedef {import('../engine/types.js').TurnContext} TurnContext */

const MAX_LEGS = 5;

/** Whether this game is played over several legs (first to `legs`). @param {GameState} s */
const multiLeg = (s) => s.config.options.legs > 1;

/**
 * A leg is decided: credit it, then end the game or line up the next leg.
 * @param {GameState} s @param {Player[]} winners several only when the round limit leaves a tie
 * @param {string} decidedBy @param {TurnContext} ctx
 */
function winLeg(s, winners, decidedBy, ctx) {
  for (const p of winners) p.legs++;
  const done = winners.filter((p) => p.legs >= s.config.options.legs);
  if (done.length) {
    ctx.finish(done.map((p) => p.id), decidedBy);
    return;
  }
  s.g.legDone = true;
  ctx.emit({ kind: 'announce', text: `${winners.map((p) => p.name).join('、')} 拿下第 ${s.g.leg} 局` });
}

export default registerGame({
  id: '501',
  name: { zh: '倒扣賽', en: '01' },
  category: 'classic',
  players: { min: 1, max: 4 },
  defaults: { startScore: 501, doubleOut: false, maxRounds: 15, legs: 1 },
  validate: (o) => {
    if (!(Number.isInteger(o.startScore) && o.startScore >= 2 && o.startScore <= 1001)) return '起始分必須是 2–1001 的整數';
    if (!(Number.isInteger(o.legs) && o.legs >= 1 && o.legs <= MAX_LEGS)) return `局數必須是 1–${MAX_LEGS} 的整數`;
    return null;
  },

  init(s) {
    for (const p of s.players) {
      p.remaining = s.config.options.startScore;
      p.legs = 0; // legs won
    }
    s.g.turnStartRemaining = s.config.options.startScore;
    s.g.leg = 1;
    s.g.legDone = false; // this leg is decided; the next one starts when the next player steps up
  },

  // whoever threw second starts the next leg, and so on
  roundStart: (s) => s.g.leg - 1,

  nextLeg(s) {
    if (!s.g.legDone) return false;
    s.g.legDone = false;
    s.g.leg++;
    for (const p of s.players) p.remaining = s.config.options.startScore;
    return true;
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
      ctx.emit({ kind: 'animation', id: 'bust', playerId: player.id });
      ctx.endTurn({ bust: true });
      return;
    }
    if (player.remaining === 0) {
      ctx.emit({ kind: 'announce', text: 'CHECKOUT!' });
      ctx.emit({ kind: 'animation', id: 'celebrate', playerId: player.id });
      winLeg(s, [player], 'checkout', ctx);
      if (s.g.legDone) ctx.endTurn();
    }
  },

  // GDD: round limit (default 15) -> lowest remaining wins, prevents endless games
  onRoundEnd(s, ctx) {
    if (s.round < s.config.options.maxRounds) return;
    const best = Math.min(...s.players.map((p) => p.remaining));
    ctx.emit({ kind: 'announce', text: 'ROUND LIMIT' });
    winLeg(s, s.players.filter((p) => p.remaining === best), 'roundLimit', ctx);
  },

  ranking: (s) => s.players.slice().sort((a, b) => b.legs - a.legs || a.remaining - b.remaining),

  view: {
    title: (s) => String(s.config.options.startScore),
    roundLabel: (s) => `${s.config.options.startScore}${multiLeg(s) ? ` · 第 ${s.g.leg} 局` : ''} · ROUND ${s.round} / ${s.config.options.maxRounds}`,
    score: (p) => p.remaining,
    countsDown: true,
    sub: (p, s, isCurrent) => [
      multiLeg(s) ? `贏 ${p.legs} / ${s.config.options.legs} 局` : '',
      isCurrent && s.phase === 'aiming' ? '投鏢中' : '',
    ].filter(Boolean).join(' · '),
    // GDD: a card lights up while a checkout is within reach of one turn
    mood: (p, s) => (p.remaining > 0 && checkoutHint(p.remaining, DARTS_PER_TURN, s.config.options.doubleOut) ? 'glow' : ''),
    turnEndText: (s) => (s.g.legDone
      ? `${s.players[s.current].name} 拿下第 ${s.g.leg} 局，第 ${s.g.leg + 1} 局由 ${s.players[s.g.leg % s.players.length].name} 先投`
      : ''),
    hint: (s) => {
      const p = s.players[s.current];
      const route = checkoutHint(p.remaining, DARTS_PER_TURN - s.darts.length, s.config.options.doubleOut);
      return route ? 'Checkout 路線：' + route.join(' → ') : '';
    },
    resultScore: (p, s) => (multiLeg(s) ? `${p.legs} 局 · 剩 ${p.remaining}` : '剩 ' + p.remaining),
    resultNote: (s) => [
      multiLeg(s) ? `先贏 ${s.config.options.legs} 局` : '',
      s.decidedBy === 'roundLimit' ? '回合上限到，剩餘分最低者勝' : '',
    ].filter(Boolean).join(' · '),
  },
});
