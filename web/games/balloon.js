// GDD-4 Balloon Pop 吹氣球（自製美術與名稱）
import { registerGame, activePlayers } from '../engine/core.js';
import { rng, randInt } from '../engine/random.js';
import { multiplier } from '../engine/segments.js';
import { roundLimitLabel } from './shared.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').TurnContext} TurnContext */
/** @typedef {import('../engine/types.js').Player} Player */

const START = 10;
const GOAL = 100;
const FILL_PER_MULT = 10; // single +10, double +20, triple +30
const BIG_FILL_BONUS = 10; // all three darts on the fill number

/** @param {GameState} s @param {number} round */
function pickFill(s, round, avoid = 0) {
  const next = rng(s.config.options.seed, 0xba11, round);
  let n = randInt(next, 1, 20);
  while (n === avoid) n = randInt(next, 1, 20);
  return n;
}

/** @param {GameState} s */
const opponents = (s) => activePlayers(s).filter((p) => p.id !== s.players[s.current].id);

/**
 * Clamp, pop, and check for a winner after any balloon change.
 * @param {GameState} s @param {TurnContext} ctx
 */
function settle(s, ctx) {
  for (const p of s.players) {
    p.score = Math.min(GOAL, p.score);
    if (!p.eliminated && p.score <= 0) {
      p.score = 0;
      ctx.eliminate(p.id);
      ctx.emit({ kind: 'announce', text: `💥 ${p.name} 爆了` });
      ctx.emit({ kind: 'sound', id: 'bust' });
      ctx.emit({ kind: 'animation', id: 'burst', playerId: p.id });
    }
  }
  const filled = s.players.find((p) => !p.eliminated && p.score >= GOAL);
  if (filled) {
    ctx.finish([filled.id], 'filled');
    ctx.emit({ kind: 'announce', text: `🎈 ${filled.name} 吹滿了！` });
    ctx.emit({ kind: 'animation', id: 'celebrate', playerId: filled.id });
    return;
  }
  const alive = activePlayers(s);
  if (alive.length === 1 && s.players.length > 1) {
    ctx.finish([alive[0].id], 'lastStanding');
    ctx.emit({ kind: 'announce', text: `${alive[0].name} 存活到最後` });
  }
}

/** @param {GameState} s @param {string} targetId @param {TurnContext} ctx */
function attack(s, targetId, ctx) {
  const target = s.players.find((p) => p.id === targetId);
  if (!target) return;
  target.score -= s.g.pendingAttack;
  ctx.emit({ kind: 'announce', text: `🎯 ${target.name} −${s.g.pendingAttack}` });
  s.g.pendingAttack = 0;
  settle(s, ctx);
  if (!target.eliminated) ctx.emit({ kind: 'animation', id: 'hurt', playerId: target.id });
}

export default registerGame({
  id: 'balloon',
  name: { zh: '吹氣球', en: 'Balloon Pop' },
  category: 'arcade',
  players: { min: 2, max: 4 },
  defaults: { maxRounds: 12 },

  init(s) {
    for (const p of s.players) p.score = START;
    s.g.fill = pickFill(s, 1);
    s.g.fillHits = 0;
    s.g.pendingAttack = 0;
  },

  onTurnStart(s) {
    s.g.fillHits = 0;
  },

  onDart(s, dart, ctx) {
    const me = s.players[s.current];
    if (dart.section === 25) {
      s.g.pendingAttack = dart.value; // 25 or 50
      const opps = opponents(s);
      if (opps.length === 1) attack(s, opps[0].id, ctx);
      else s.phase = 'selectTarget';
      return;
    }
    if (dart.segType === 'miss') return;
    if (dart.section === s.g.fill) {
      s.g.fillHits++;
      me.score += FILL_PER_MULT * multiplier(dart);
    } else {
      me.score += dart.section % 10; // consolation puff, keeps beginners in the game
    }
    settle(s, ctx);
  },

  onEvent(s, ev, ctx) {
    if (ev.kind !== 'selectTarget' || !s.g.pendingAttack) return;
    if (!opponents(s).some((p) => p.id === ev.playerId)) return; // stay in selectTarget
    s.phase = 'aiming';
    attack(s, ev.playerId, ctx);
  },

  onTurnEnd(s, ctx) {
    if (s.g.fillHits === 3) {
      s.players[s.current].score += BIG_FILL_BONUS;
      ctx.emit({ kind: 'announce', text: '大灌氣 +' + BIG_FILL_BONUS });
      ctx.emit({ kind: 'animation', id: 'cheer', playerId: s.players[s.current].id });
      settle(s, ctx);
    }
  },

  onRoundEnd(s, ctx) {
    if (s.round >= s.config.options.maxRounds) {
      const alive = activePlayers(s);
      const best = Math.max(...alive.map((p) => p.score));
      ctx.finish(alive.filter((p) => p.score === best).map((p) => p.id), 'roundLimit');
      ctx.emit({ kind: 'announce', text: 'ROUND LIMIT' });
      return;
    }
    s.g.fill = pickFill(s, s.round + 1, s.g.fill);
  },

  ranking: (s) =>
    s.players.slice().sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.score - a.score),

  view: {
    title: () => '吹氣球',
    roundLabel: roundLimitLabel,
    banner: (s) => `本回合灌氣區：${s.g.fill}`,
    score: (p) => p.score,
    meter: (p) => p.score / GOAL,
    mood: (p) => (!p.eliminated && p.score >= 80 ? 'tense' : ''),
    sub: (p) => (p.eliminated ? '已爆破' : p.score >= 80 ? '快吹滿了！' : `目標 ${GOAL}`),
    hint: (s) => `打 ${s.g.fill}：Single +10 / Double +20 / Triple +30 · BULL 攻擊對手 −25 / −50`,
    resultScore: (p) => (p.eliminated ? '爆破' : `氣球 ${p.score}`),
    resultNote: (s) => (s.decidedBy === 'roundLimit' ? '回合上限到，氣球最大者勝' : ''),
    selectTarget: {
      prompt: (s) => `選一位對手放氣 −${s.g.pendingAttack}`,
      options: (s) => opponents(s).map((p) => ({ id: p.id, label: `${p.name}（${p.score}）` })),
      // GDD: nobody picks within 10s -> hit the biggest balloon
      auto: (s) => opponents(s).reduce((a, b) => (b.score > a.score ? b : a)).id,
      timeoutMs: 10_000,
    },
  },
});
