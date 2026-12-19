// GDD-6 Target Rush 目標快閃
import { registerGame } from '../engine/core.js';
import { rng, randInt } from '../engine/random.js';
import { multiplier } from '../engine/segments.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').Segment} Segment */
/** @typedef {{ kind: 'number' | 'double' | 'triple' | 'bull', n: number }} Target */

const COMBO_STEP = 5;      // each extra target hit in a row: +5 x (streak - 1)
const PERFECT_TURN = 30;   // 完美快閃

/**
 * One target per dart; later rounds bring more Double / Triple / Bull targets.
 * @param {GameState} s @param {number} dartIdx
 * @returns {Target}
 */
function drawTarget(s, dartIdx) {
  const next = rng(s.config.options.seed, 0x7a6, s.round, s.current, dartIdx);
  const progress = (s.round - 1) / Math.max(1, s.config.options.rounds - 1); // 0 .. 1
  const r = next();
  const n = randInt(next, 1, 20);
  if (r < 0.06 + 0.1 * progress) return { kind: 'bull', n: 25 };
  if (r < 0.12 + 0.25 * progress) return { kind: 'double', n };
  if (r < 0.15 + 0.3 * progress) return { kind: 'triple', n };
  return { kind: 'number', n };
}

/** @param {Target} t @param {Segment} d */
function hitsTarget(t, d) {
  if (t.kind === 'bull') return d.section === 25;
  if (d.section !== t.n) return false;
  if (t.kind === 'double') return d.segType === 'double';
  if (t.kind === 'triple') return d.segType === 'triple';
  return true;
}

/** @param {Target} t */
export const targetLabel = (t) =>
  t.kind === 'bull' ? 'BULL' : t.kind === 'double' ? 'D' + t.n : t.kind === 'triple' ? 'T' + t.n : String(t.n);

export default registerGame({
  id: 'targetrush',
  name: { zh: '目標快閃', en: 'Target Rush' },
  category: 'arcade',
  players: { min: 1, max: 4 },
  defaults: { rounds: 4 },

  init(s) {
    for (const p of s.players) {
      p.combo = 0;
      p.bestCombo = 0;
    }
    s.g.targets = [];
    s.g.results = [];
  },

  onTurnStart(s) {
    s.g.targets = [0, 1, 2].map((i) => drawTarget(s, i));
    s.g.results = [];
  },

  onDart(s, dart, ctx) {
    const me = s.players[s.current];
    const target = s.g.targets[s.darts.length - 1];
    if (hitsTarget(target, dart)) {
      // number target: 10/20/30 by multiplier; double/triple target 20/30; bull 25/50
      me.score += target.kind === 'bull' ? dart.value : 10 * multiplier(dart);
      me.combo++;
      me.bestCombo = Math.max(me.bestCombo, me.combo);
      if (me.combo >= 2) me.score += COMBO_STEP * (me.combo - 1);
      if (me.combo >= 3) ctx.emit({ kind: 'announce', text: `🔥 ${me.combo} 連擊` });
      s.g.results.push('hit');
    } else {
      if (dart.segType !== 'miss' && dart.section !== 25) me.score += dart.section % 10; // consolation
      me.combo = 0;
      s.g.results.push('miss');
    }
  },

  onTurnEnd(s, ctx) {
    if (s.g.results.length === 3 && s.g.results.every((/** @type {string} */ r) => r === 'hit')) {
      s.players[s.current].score += PERFECT_TURN;
      ctx.emit({ kind: 'announce', text: '完美快閃 +' + PERFECT_TURN });
    }
  },

  onRoundEnd(s, ctx) {
    if (s.round < s.config.options.rounds) return;
    const best = Math.max(...s.players.map((p) => p.score));
    ctx.finish(s.players.filter((p) => p.score === best).map((p) => p.id), 'score');
    ctx.emit({ kind: 'announce', text: 'WINNER' });
  },

  ranking: (s) => s.players.slice().sort((a, b) => b.score - a.score || b.bestCombo - a.bestCombo),

  board: { score: (p) => p.score },

  view: {
    title: () => 'Target Rush',
    roundLabel: (s) => `ROUND ${Math.min(s.round, s.config.options.rounds)} / ${s.config.options.rounds}`,
    banner: (s) =>
      '目標：' + s.g.targets.map((/** @type {Target} */ t, /** @type {number} */ i) => {
        const r = s.g.results[i];
        const mark = r === 'hit' ? '✓' : r ? '✗' : i === s.darts.length && s.phase === 'aiming' ? '▶' : '';
        return mark + targetLabel(t);
      }).join('  →  '),
    score: (p) => p.score,
    sub: (p) => (p.combo >= 2 ? `🔥 連擊 ${p.combo}` : `最長連擊 ${p.bestCombo}`),
    hint: () => '每鏢一個目標：命中 10/20/30（BULL 25/50），連擊加分，三鏢全中 +30；沒中目標得個位數',
    resultScore: (p) => `${p.score}（最長連擊 ${p.bestCombo}）`,
  },
});
