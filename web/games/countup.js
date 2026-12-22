// GDD-1 Count Up 累分挑戰
import { registerGame } from '../engine/core.js';
import { leadersOrTiebreak, rankByScore, roundsOrTiebreakLabel } from './shared.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').Player} Player */

export default registerGame({
  id: 'countup',
  name: { zh: '累分挑戰', en: 'Count Up' },
  category: 'classic',
  players: { min: 1, max: 6 },
  defaults: { rounds: 8 },

  init(s) {
    s.g.tiebreak = false; // playing the one extra tiebreak round
    s.g.bullStreak = 0;
    for (const p of s.players) p.tonCount = 0;
  },

  onTurnStart(s) {
    s.g.bullStreak = 0;
  },

  onDart(s, dart, ctx) {
    s.players[s.current].score += dart.value;
    // GDD: bulls in a row (within one turn) get a call of their own
    s.g.bullStreak = dart.section === 25 ? s.g.bullStreak + 1 : 0;
    if (s.g.bullStreak >= 2) {
      ctx.emit({ kind: 'announce', text: `🎯 連續 BULL ×${s.g.bullStreak}` });
      ctx.emit({ kind: 'sound', id: 'bullStreak' });
      ctx.emit({ kind: 'voice', text: s.g.bullStreak === 3 ? '三連紅心！' : '連續紅心！' });
    }
  },

  onTurnEnd(s, ctx) {
    const total = s.lastTurn?.total ?? 0;
    if (total >= 100) {
      s.players[s.current].tonCount++;
      ctx.emit({ kind: 'announce', text: total === 180 ? '180!' : 'TON ' + total });
      ctx.emit({ kind: 'animation', id: total === 180 ? 'celebrate' : 'cheer', playerId: s.players[s.current].id });
    }
  },

  // GDD tiebreak: one extra round; still tied -> highest single dart;
  // still tied -> joint winners (no endless extra rounds).
  onRoundEnd(s, ctx) {
    if (s.round < s.config.options.rounds) return;
    const leaders = leadersOrTiebreak(s, ctx);
    if (!leaders) return;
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

  ranking: rankByScore('bestDart'),

  board: {
    score: (p) => p.score,
    key: (s) => `countup-${s.config.options.rounds}`,
    title: (s) => `Count Up ${s.config.options.rounds} 回合`,
  },

  view: {
    title: () => 'Count Up',
    roundLabel: roundsOrTiebreakLabel,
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
