// GDD-7 Hot Potato 熱馬鈴薯
import { registerGame, activePlayers } from '../engine/core.js';
import { rng, randInt } from '../engine/random.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').TurnContext} TurnContext */
/** @typedef {import('../engine/types.js').Player} Player */

const SHRINK_MS = 15_000;   // each new bomb round is 15s shorter
const MIN_FUSE_MS = 45_000;
const HEARTBEAT_MS = 10_000;

/** GDD: 90-150s depending on players. @param {number} players */
export const fuseFor = (players) => Math.min(150, Math.max(90, players * 25)) * 1000;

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
  ctx.endTurn();
}

/** The fuse ran out: the holder is out; next bomb or game over. @param {GameState} s @param {TurnContext} ctx */
function explode(s, ctx) {
  const out = holder(s);
  s.g.outCount++;
  out.outOrder = s.g.outCount;
  ctx.eliminate(out.id);
  ctx.emit({ kind: 'announce', text: `💥 ${out.name} 出局` });
  ctx.emit({ kind: 'sound', id: 'bust' });
  const alive = activePlayers(s);
  if (alive.length <= 1) {
    ctx.finish(alive.map((p) => p.id), 'lastStanding');
    ctx.emit({ kind: 'announce', text: `${alive[0]?.name ?? ''} 存活！` });
    return;
  }
  // new bomb round, shorter fuse, random holder among survivors
  s.g.bombRound++;
  s.g.fuse = Math.max(MIN_FUSE_MS, s.g.fuse - SHRINK_MS);
  s.g.timeLeft = s.g.fuse;
  const next = rng(s.config.options.seed, 0x407, s.g.bombRound, 0x5eed);
  s.g.holder = alive[randInt(next, 0, alive.length - 1)].id;
  s.g.target = newTarget(s, 0, s.g.target);
  // the thrower blew up mid-turn: their turn is over
  if (s.players[s.current].eliminated) {
    if (s.phase === 'selectTarget') s.phase = 'aiming';
    ctx.endTurn();
  }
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
    s.g.fuse = fuseFor(s.players.length);
    s.g.timeLeft = s.g.fuse;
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

  // `ms` can span several seconds (folded ticks on replay): run them in order,
  // so an explosion part-way through starts the next bomb with the rest
  onTick(s, ms, ctx) {
    let left = ms;
    while (left > 0 && s.phase !== 'gameEnd') {
      const step = Math.min(left, s.g.timeLeft);
      const before = s.g.timeLeft;
      s.g.timeLeft -= step;
      left -= step;
      if (s.g.timeLeft > 0) {
        if (s.g.timeLeft <= HEARTBEAT_MS && before > 0) ctx.emit({ kind: 'sound', id: 'heartbeat' });
        continue;
      }
      explode(s, ctx);
    }
  },

  ranking: (s) =>
    s.players.slice().sort((a, b) => (a.outOrder === 0 ? -1 : b.outOrder === 0 ? 1 : b.outOrder - a.outOrder)),

  view: {
    title: () => 'Hot Potato',
    roundLabel: (s) => `第 ${s.g.bombRound} 顆炸彈`,
    banner: (s) => {
      const sec = Math.ceil(s.g.timeLeft / 1000);
      return `💣 ${holder(s).name} · ${sec} 秒 · 指定區 ${s.g.target === 25 ? 'BULL' : s.g.target}`;
    },
    score: (p, s) => (p.eliminated ? '出局' : p.id === s.g.holder ? '💣' : '安全'),
    badge: (p, s) => (p.id === s.g.holder && !p.eliminated ? '💣' : ''),
    sub: (p, s, isCurrent) =>
      isCurrent && p.id === s.g.holder ? '打中指定區把炸彈丟出去！' : isCurrent ? '你不是持有者，這輪投好玩的' : '',
    hint: () => '持有者打中指定區就傳給下一位；Double / Triple 可指定傳給任何人；倒數歸零持有者出局',
    resultScore: (p) => (p.outOrder ? `第 ${p.outOrder} 個出局` : '存活'),
    selectTarget: {
      prompt: () => '把炸彈丟給誰？',
      options: (s) => opponentsOfHolder(s).map((p) => ({ id: p.id, label: p.name })),
      auto: (s) => nextAfter(s, s.g.holder).id,
      timeoutMs: 10_000,
    },
  },
});
