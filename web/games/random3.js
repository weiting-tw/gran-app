// GDD-10 Random 3 隨機三目標（SKILL 指定目標模組代表作）
import { registerGame } from '../engine/core.js';
import { rng, randInt } from '../engine/random.js';
import { multiplier, neighbours } from '../engine/segments.js';

/** @typedef {import('../engine/types.js').GameState} GameState */

const PER_MULT = 10;      // target hit: single 10, double 20, triple 30
const WRONG_ORDER = 5;    // another of this turn's targets
const NEIGHBOUR = 3;      // next to the current target (lenient mode)
const ALL_THREE = 30;     // 三連星
const TWO_IN_A_ROW = 20;  // all three again on the player's next turn
const BULL_CHANCE = 0.15;

/** Three distinct targets for one player's turn, from the seed. @param {GameState} s */
function drawTargets(s) {
  const next = rng(s.config.options.seed, 0x3a3, s.round, s.current);
  /** @type {number[]} */
  const picks = [];
  while (picks.length < 3) {
    const n = randInt(next, 1, 20);
    if (!picks.includes(n)) picks.push(n);
  }
  if (next() < BULL_CHANCE) picks[randInt(next, 0, 2)] = 25;
  return picks;
}

const label = (/** @type {number} */ n) => (n === 25 ? 'BULL' : String(n));

export default registerGame({
  id: 'random3',
  name: { zh: '隨機三目標', en: 'Random 3' },
  category: 'skill',
  players: { min: 1, max: 4 },
  defaults: { rounds: 6, lenient: true },

  init(s) {
    for (const p of s.players) {
      p.targetHits = 0;
      p.dartsThrown = 0;
      p.lastAllThree = false;
    }
    s.g.targets = [];
    s.g.results = []; // per dart this turn: 'hit' | 'near' | 'miss'
  },

  onTurnStart(s) {
    s.g.targets = drawTargets(s);
    s.g.results = [];
  },

  onDart(s, dart) {
    const me = s.players[s.current];
    const k = s.darts.length - 1; // this dart's index in the turn
    const target = s.g.targets[k];
    me.dartsThrown++;
    if (dart.section === target) {
      me.score += PER_MULT * multiplier(dart);
      me.targetHits++;
      s.g.results.push('hit');
    } else if (s.g.targets.includes(dart.section)) {
      me.score += WRONG_ORDER;
      s.g.results.push('near');
    } else if (s.config.options.lenient && neighbours(target).includes(dart.section)) {
      me.score += NEIGHBOUR;
      s.g.results.push('near');
    } else {
      s.g.results.push('miss');
    }
  },

  onTurnEnd(s, ctx) {
    const me = s.players[s.current];
    const all = s.g.results.length === 3 && s.g.results.every((/** @type {string} */ r) => r === 'hit');
    if (all) {
      me.score += ALL_THREE;
      ctx.emit({ kind: 'announce', text: '三連星 +' + ALL_THREE });
      if (me.lastAllThree) {
        me.score += TWO_IN_A_ROW;
        ctx.emit({ kind: 'announce', text: '連續全中 +' + TWO_IN_A_ROW });
      }
    }
    me.lastAllThree = all;
  },

  onRoundEnd(s, ctx) {
    if (s.round < s.config.options.rounds) return;
    const best = Math.max(...s.players.map((p) => p.score));
    ctx.finish(s.players.filter((p) => p.score === best).map((p) => p.id), 'score');
    ctx.emit({ kind: 'announce', text: 'WINNER' });
  },

  ranking: (s) => s.players.slice().sort((a, b) => b.score - a.score || b.targetHits - a.targetHits),

  board: { score: (p) => p.score },

  view: {
    title: () => 'Random 3',
    roundLabel: (s) => `ROUND ${Math.min(s.round, s.config.options.rounds)} / ${s.config.options.rounds}`,
    banner: (s) =>
      '目標：' + s.g.targets.map((/** @type {number} */ t, /** @type {number} */ i) => {
        const r = s.g.results[i];
        const mark = r === 'hit' ? '✓' : r ? '✗' : i === s.darts.length && s.phase === 'aiming' ? '▶' : '';
        return mark + label(t);
      }).join('  →  '),
    score: (p) => p.score,
    sub: (p) => `命中率 ${p.dartsThrown ? Math.round((100 * p.targetHits) / p.dartsThrown) : 0}%`,
    hint: () => '依序打三個目標：命中 10/20/30，打到其他目標 5，相鄰數字 3，三個全中 +30',
    resultScore: (p) => `${p.score}（命中 ${p.targetHits}/${p.dartsThrown}）`,
  },
});
