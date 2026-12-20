// GDD-1 Count Up 累分挑戰
import { registerGame, benchAllBut } from '../engine/core.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').Player} Player */

/** @param {GameState} s */
const byScore = (s) =>
  s.players.slice().sort((a, b) => b.score - a.score || b.bestDart - a.bestDart);

export default registerGame({
  id: 'countup',
  name: { zh: '累分挑戰', en: 'Count Up' },
  category: 'classic',
  players: { min: 1, max: 6 },
  defaults: { rounds: 8 },

  init(s) {
    s.g.tiebreak = false; // playing the one extra tiebreak round
    for (const p of s.players) p.tonCount = 0;
  },

  onDart(s, dart) {
    s.players[s.current].score += dart.value;
  },

  onTurnEnd(s, ctx) {
    const total = s.lastTurn?.total ?? 0;
    if (total >= 100) {
      s.players[s.current].tonCount++;
      ctx.emit({ kind: 'announce', text: total === 180 ? '180!' : 'TON ' + total });
    }
  },

  // GDD tiebreak: one extra round; still tied -> highest single dart;
  // still tied -> joint winners (no endless extra rounds).
  onRoundEnd(s, ctx) {
    if (s.round < s.config.options.rounds) return;
    // in the tiebreak only the tied players threw, so only they can win it
    const contenders = s.players.filter((p) => !p.benched);
    const best = Math.max(...contenders.map((p) => p.score));
    const leaders = contenders.filter((p) => p.score === best);
    if (!s.g.tiebreak && leaders.length > 1) {
      s.g.tiebreak = true;
      benchAllBut(s, leaders.map((p) => p.id));
      ctx.emit({ kind: 'announce', text: 'TIE — EXTRA ROUND' });
      return;
    }
    if (leaders.length === 1) {
      ctx.finish([leaders[0].id], 'score');
    } else {
      const bestDart = Math.max(...leaders.map((p) => p.bestDart));
      const dartLeaders = leaders.filter((p) => p.bestDart === bestDart);
      const decidedBy = dartLeaders.length === 1 ? 'bestDart' : 'joint';
      ctx.finish(dartLeaders.map((p) => p.id), decidedBy);
      ctx.emit({ kind: 'announce', text: decidedBy === 'bestDart' ? 'BEST DART WINS' : 'JOINT WINNERS' });
    }
    ctx.emit({ kind: 'announce', text: 'WINNER' });
  },

  ranking: byScore,

  board: {
    score: (p) => p.score,
    key: (s) => `countup-${s.config.options.rounds}`,
    title: (s) => `Count Up ${s.config.options.rounds} 回合`,
  },

  view: {
    title: () => 'Count Up',
    roundLabel: (s) =>
      s.g.tiebreak
        ? '⚔ 決勝回合 TIEBREAK'
        : `ROUND ${Math.min(s.round, s.config.options.rounds)} / ${s.config.options.rounds}`,
    score: (p) => p.score,
    sub: (p) => `最高單鏢 ${p.bestDart}${p.tonCount ? ' · TON×' + p.tonCount : ''}`,
    resultScore: (p) => `${p.score}（最高單鏢 ${p.bestDart}）`,
    resultNote: (s) =>
      s.decidedBy === 'bestDart'
        ? '平手加賽後以最高單鏢決勝'
        : s.decidedBy === 'joint'
          ? '加賽與最高單鏢皆平手，並列冠軍'
          : '',
  },
});
