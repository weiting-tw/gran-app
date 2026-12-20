// GDD-3 Cricket 板球
import { registerGame } from '../engine/core.js';
import { multiplier } from '../engine/segments.js';
import { roundLimitLabel } from './shared.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').Player} Player */

export const CRICKET_TARGETS = [20, 19, 18, 17, 16, 15, 25];
const OPEN = 3;
const MARK_SYMBOL = ['', '/', 'X', 'Ⓧ'];

/** @param {Player} p */
const openCount = (p) => CRICKET_TARGETS.filter((t) => p.marks[t] >= OPEN).length;

/** A number is closed once every player has opened it: nobody scores on it any more. @param {GameState} s @param {number} t */
const isClosed = (s, t) => s.players.every((p) => p.marks[t] >= OPEN);

/** @param {GameState} s */
const byOpenThenScore = (s) => s.players.slice().sort((a, b) => openCount(b) - openCount(a) || b.score - a.score);

export default registerGame({
  id: 'cricket',
  name: { zh: '板球', en: 'Cricket' },
  category: 'classic',
  players: { min: 2, max: 4 },
  defaults: { maxRounds: 20 },

  init(s) {
    for (const p of s.players) p.marks = Object.fromEntries(CRICKET_TARGETS.map((t) => [t, 0]));
  },

  onDart(s, dart, ctx) {
    if (!CRICKET_TARGETS.includes(dart.section)) return; // 1-14 and misses do nothing
    const me = s.players[s.current];
    const t = dart.section;
    const hits = multiplier(dart); // bull 25 = 1 mark, 50 = 2
    const before = me.marks[t];
    const toOpen = Math.max(0, OPEN - before);
    const extra = Math.max(0, hits - toOpen);
    me.marks[t] = Math.min(OPEN, before + hits);
    if (before < OPEN && me.marks[t] >= OPEN) {
      ctx.emit({ kind: 'announce', text: hits === 3 && before === 0 ? `一鏢開 ${t === 25 ? 'BULL' : t}！` : `開 ${t === 25 ? 'BULL' : t}` });
      if (isClosed(s, t)) ctx.emit({ kind: 'announce', text: `封鎖 ${t === 25 ? 'BULL' : t}` });
    }
    if (extra > 0 && !isClosed(s, t)) me.score += extra * (t === 25 ? 25 : t);

    // all seven open and not behind anyone -> win
    if (openCount(me) === CRICKET_TARGETS.length && s.players.every((p) => p === me || me.score >= p.score)) {
      ctx.finish([me.id], 'allOpen');
      ctx.emit({ kind: 'announce', text: 'CRICKET!' });
    }
  },

  // GDD: 20-round limit, judged by numbers opened, then score
  onRoundEnd(s, ctx) {
    if (s.round < s.config.options.maxRounds) return;
    const ranked = byOpenThenScore(s);
    const top = ranked[0];
    const winners = ranked.filter((p) => openCount(p) === openCount(top) && p.score === top.score);
    ctx.finish(winners.map((p) => p.id), 'roundLimit');
    ctx.emit({ kind: 'announce', text: 'ROUND LIMIT' });
  },

  ranking: byOpenThenScore,

  view: {
    title: () => 'Cricket',
    roundLabel: roundLimitLabel,
    score: (p) => p.score,
    sub: (p) => `已開 ${openCount(p)} / 7`,
    hint: () => '打 15–20 與 BULL：3 次開格，開格後再中得分；全部人都開的格子封鎖',
    table: (s) => ({
      columns: ['', ...s.players.map((p) => p.name)],
      rows: CRICKET_TARGETS.map((t) => ({
        label: t === 25 ? 'BULL' : String(t),
        cells: s.players.map((p) => MARK_SYMBOL[p.marks[t]]),
        closed: isClosed(s, t),
      })),
    }),
    resultScore: (p) => `${p.score} 分 · 開 ${openCount(p)} 格`,
    resultNote: (s) => (s.decidedBy === 'roundLimit' ? '回合上限到，以開格數、再以分數判定' : ''),
  },
});
