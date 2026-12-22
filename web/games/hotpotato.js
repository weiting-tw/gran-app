// GDD-7 Hot Potato 熱馬鈴薯
import { registerGame, activePlayers } from '../engine/core.js';
import { rng, randInt } from '../engine/random.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').TurnContext} TurnContext */
/** @typedef {import('../engine/types.js').Player} Player */

// The bomb counts throwing turns, not seconds (pulling darts and walking up eat no fuse).
// One turn = one player's three darts. Nobody sees how many turns are left; only the
// last turn has a heartbeat. Each new bomb's range is one turn shorter (GDD-7).
const FIRST_FUSE = { min: 4, max: 7 };
const MIN_FUSE = 2;

/** Hidden fuse range of bomb number `bomb` (1, 2, ...). @param {number} bomb */
export function fuseRange(bomb) {
  const shrink = Math.max(0, bomb - 1);
  const min = Math.max(MIN_FUSE, FIRST_FUSE.min - shrink);
  const max = Math.max(min + 1, FIRST_FUSE.max - shrink);
  return { min, max };
}

/** Draw bomb `bomb`'s fuse from the seed: same game, same fuses (undo / resume). @param {GameState} s @param {number} bomb */
function drawFuse(s, bomb) {
  const { min, max } = fuseRange(bomb);
  return randInt(rng(s.config.options.seed, 0x407, bomb, 0xf05e), min, max);
}

/** @param {GameState} s */
const holder = (s) => /** @type {Player} */ (s.players.find((p) => p.id === s.g.holder));

/** @param {GameState} s @param {number} key */
function newTarget(s, key, avoid = 0) {
  const next = rng(s.config.options.seed, 0x407, s.g.bombRound, key);
  let n = next() < 0.1 ? 25 : randInt(next, 1, 20);
  while (n === avoid) n = randInt(next, 1, 20);
  return n;
}

/** Next active player after `id` in seating order. @param {GameState} s @param {string} id */
function nextAfter(s, id) {
  const n = s.players.length;
  const i = s.players.findIndex((p) => p.id === id);
  for (let step = 1; step <= n; step++) {
    const p = s.players[(i + step) % n];
    if (!p.eliminated) return p;
  }
  return s.players[i];
}

/** @param {GameState} s @param {string} toId @param {TurnContext} ctx */
function pass(s, toId, ctx) {
  const from = holder(s);
  const to = /** @type {Player} */ (s.players.find((p) => p.id === toId));
  s.g.holder = to.id;
  s.g.passes++;
  s.g.target = newTarget(s, s.g.passes, s.g.target);
  ctx.emit({ kind: 'announce', text: s.darts.length === 1 ? `秒傳！💣 → ${to.name}` : `💣 ${from.name} → ${to.name}` });
  ctx.emit({ kind: 'sound', id: 'turnEnd' });
  ctx.emit({ kind: 'animation', id: 'fly', fromId: from.id, playerId: to.id, text: '💣' });
  ctx.endTurn();
}

/** The fuse ran out at the end of a turn: the holder is out; next bomb or game over. @param {GameState} s @param {TurnContext} ctx */
function explode(s, ctx) {
  const out = holder(s);
  s.g.outCount++;
  out.outOrder = s.g.outCount;
  ctx.eliminate(out.id);
  ctx.emit({ kind: 'announce', text: `💥 ${out.name} 出局` });
  ctx.emit({ kind: 'sound', id: 'bust' });
  ctx.emit({ kind: 'animation', id: 'burst', playerId: out.id });
  const alive = activePlayers(s);
  if (alive.length <= 1) {
    ctx.finish(alive.map((p) => p.id), 'lastStanding');
    ctx.emit({ kind: 'announce', text: `${alive[0]?.name ?? ''} 存活！` });
    return;
  }
  // new bomb, shorter hidden fuse, random holder among survivors
  s.g.bombRound++;
  s.g.turnsLeft = drawFuse(s, s.g.bombRound);
  const next = rng(s.config.options.seed, 0x407, s.g.bombRound, 0x5eed);
  s.g.holder = alive[randInt(next, 0, alive.length - 1)].id;
  s.g.target = newTarget(s, 0, s.g.target);
}

/** @param {GameState} s */
const opponentsOfHolder = (s) => activePlayers(s).filter((p) => p.id !== s.g.holder);

export default registerGame({
  id: 'hotpotato',
  name: { zh: '熱馬鈴薯', en: 'Hot Potato' },
  category: 'party',
  players: { min: 3, max: 6 },
  defaults: {},

  init(s) {
    for (const p of s.players) p.outOrder = 0;
    s.g.bombRound = 1;
    s.g.passes = 0;
    s.g.outCount = 0;
    s.g.turnsLeft = drawFuse(s, 1);
    const next = rng(s.config.options.seed, 0x407, 0);
    s.g.holder = s.players[randInt(next, 0, s.players.length - 1)].id;
    s.g.target = newTarget(s, 0);
  },

  onDart(s, dart, ctx) {
    const me = s.players[s.current];
    if (me.id !== s.g.holder || dart.section !== s.g.target) return; // only the holder can pass
    const chooser = dart.segType === 'double' || dart.segType === 'triple';
    if (chooser && opponentsOfHolder(s).length > 1) {
      s.phase = 'selectTarget'; // Double / Triple: pick anyone
      return;
    }
    pass(s, nextAfter(s, me.id).id, ctx);
  },

  onEvent(s, ev, ctx) {
    if (ev.kind !== 'selectTarget') return;
    if (!opponentsOfHolder(s).some((p) => p.id === ev.playerId)) return;
    s.phase = 'aiming';
    pass(s, ev.playerId, ctx);
  },

  // the bomb's last turn: only the heartbeat gives it away
  onTurnStart(s, ctx) {
    if (s.g.turnsLeft === 1) ctx.emit({ kind: 'sound', id: 'heartbeat' });
  },

  // every finished turn (passing or not) burns one turn of the fuse; at zero,
  // whoever holds the bomb right now is out
  onTurnEnd(s, ctx) {
    s.g.turnsLeft--;
    if (s.g.turnsLeft <= 0) explode(s, ctx);
  },

  ranking: (s) =>
    s.players.slice().sort((a, b) => (a.outOrder === 0 ? -1 : b.outOrder === 0 ? 1 : b.outOrder - a.outOrder)),

  view: {
    title: () => 'Hot Potato',
    roundLabel: (s) => `第 ${s.g.bombRound} 顆炸彈`,
    banner: (s) => `💣 ${holder(s).name} · 指定區 ${s.g.target === 25 ? 'BULL' : s.g.target}`
      + (s.g.turnsLeft === 1 && s.phase !== 'gameEnd' ? ' · 💓 隨時會爆！' : ''),
    score: (p, s) => (p.eliminated ? '出局' : p.id === s.g.holder ? '💣' : '安全'),
    badge: (p, s) => (p.id === s.g.holder && !p.eliminated ? '💣' : ''),
    mood: (p, s) => (p.id === s.g.holder && s.g.turnsLeft === 1 && s.phase !== 'gameEnd' ? 'danger' : ''),
    sub: (p, s, isCurrent) =>
      isCurrent && p.id === s.g.holder ? '打中指定區把炸彈丟出去！' : isCurrent ? '你不是持有者，這輪投好玩的' : '',
    hint: () => '持有者打中指定區就傳給下一位；Double / Triple 可指定傳給任何人；炸彈會在某一回合結束時爆炸，爆時拿著的人出局',
    resultScore: (p) => (p.outOrder ? `第 ${p.outOrder} 個出局` : '存活'),
    selectTarget: {
      prompt: () => '把炸彈丟給誰？',
      options: (s) => opponentsOfHolder(s).map((p) => ({ id: p.id, label: p.name })),
      auto: (s) => nextAfter(s, s.g.holder).id,
      timeoutMs: 10_000,
    },
  },
});
