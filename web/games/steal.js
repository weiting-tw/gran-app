// GDD-8 Steal 竊分大盜
import { registerGame, benchAllBut } from '../engine/core.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').Player} Player */

const START = 200;
const DBULL_TAX = 10;     // DBULL takes this from every opponent
const BIG_HEIST = 60;     // 大劫案

/**
 * The richest opponent; ties go to whoever is next after the thrower in turn order.
 * @param {GameState} s
 */
function richestOpponent(s) {
  const n = s.players.length;
  /** @type {Player | null} */
  let best = null;
  for (let step = 1; step < n; step++) {
    const p = s.players[(s.current + step) % n];
    if (p.benched) continue; // sitting out the tiebreak: not in play, not robbed
    if (!best || p.score > best.score) best = p;
  }
  return /** @type {Player} */ (best);
}

/** @param {GameState} s */
const leader = (s) => s.players.reduce((a, b) => (b.score > a.score ? b : a));

export default registerGame({
  id: 'steal',
  name: { zh: '竊分大盜', en: 'Steal' },
  category: 'battle',
  players: { min: 2, max: 4 },
  defaults: { rounds: 6 },

  init(s) {
    for (const p of s.players) {
      p.score = START;
      p.stolen = 0; // total taken from others
    }
    s.g.turnStolen = 0;
    s.g.tiebreak = false;
  },

  onTurnStart(s) {
    s.g.turnStolen = 0;
  },

  onDart(s, dart, ctx) {
    if (dart.segType === 'miss') return;
    const me = s.players[s.current];
    const leaderBefore = leader(s);
    me.score += dart.value;
    /** @type {{ from: Player, amount: number }[]} */
    let thefts = [];
    if (dart.section === 25) {
      if (dart.segType === 'double') {
        thefts = s.players.filter((p) => p !== me && !p.benched).map((p) => ({ from: p, amount: DBULL_TAX }));
      }
    } else if (dart.segType === 'double' || dart.segType === 'triple') {
      thefts = [{ from: richestOpponent(s), amount: dart.value }];
    }
    // settle all changes of this dart together (no order disputes)
    for (const t of thefts) {
      t.from.score -= t.amount;
      me.score += t.amount;
      me.stolen += t.amount;
      s.g.turnStolen += t.amount;
    }
    if (thefts.length === 1) ctx.emit({ kind: 'announce', text: `${me.name} 偷走 ${thefts[0].from.name} ${thefts[0].amount}` });
    if (thefts.length > 1) ctx.emit({ kind: 'announce', text: `${me.name} 向全場各收 ${DBULL_TAX}` });
    if (thefts.length && leaderBefore !== me && leader(s) === me) {
      ctx.emit({ kind: 'announce', text: `👑 ${leaderBefore.name} 跌落榜首` });
    }
  },

  onTurnEnd(s, ctx) {
    if (s.g.turnStolen >= BIG_HEIST) ctx.emit({ kind: 'announce', text: `💰 大劫案 ${s.g.turnStolen}` });
  },

  // GDD: after 6 rounds top score wins; a tie plays one extra round (tied players only), then joint winners
  onRoundEnd(s, ctx) {
    if (s.round < s.config.options.rounds) return;
    const contenders = s.players.filter((p) => !p.benched);
    const best = Math.max(...contenders.map((p) => p.score));
    const leaders = contenders.filter((p) => p.score === best);
    if (leaders.length > 1 && !s.g.tiebreak) {
      s.g.tiebreak = true;
      benchAllBut(s, leaders.map((p) => p.id));
      ctx.emit({ kind: 'announce', text: 'TIE — EXTRA ROUND' });
      return;
    }
    ctx.finish(leaders.map((p) => p.id), leaders.length > 1 ? 'joint' : 'score');
    ctx.emit({ kind: 'announce', text: 'WINNER' });
  },

  ranking: (s) => s.players.slice().sort((a, b) => b.score - a.score || b.stolen - a.stolen),

  board: { score: (p) => p.score },

  view: {
    title: () => 'Steal',
    roundLabel: (s) =>
      s.g.tiebreak ? '⚔ 決勝回合 TIEBREAK' : `ROUND ${Math.min(s.round, s.config.options.rounds)} / ${s.config.options.rounds}`,
    score: (p) => p.score,
    badge: (p, s) => (leader(s) === p && s.players.some((o) => o.score !== p.score) ? '👑' : p.score < 0 ? '💸' : ''),
    sub: (p) => `偷了 ${p.stolen}`,
    hint: () => 'Double / Triple 從首富對手偷同樣分數；DBULL +50 並向每人收 10',
    resultScore: (p) => `${p.score}（偷了 ${p.stolen}）`,
    resultNote: (s) => (s.decidedBy === 'joint' ? '加賽後仍平手，並列冠軍' : ''),
  },
});
