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

/**
 * 2v2: seats 1 and 3 play seats 2 and 4. Teammates share marks and points, so every
 * change is copied to both and the rest of the rules read each player as usual.
 * @param {GameState} s @param {Player} p
 */
const side = (s, p) => {
  if (!s.config.options.teams) return [p];
  const seat = s.players.indexOf(p);
  return s.players.filter((_, i) => i % 2 === seat % 2);
};

/** One entry per column of the marks table: a player, or a team. @param {GameState} s @returns {Player[][]} */
const sides = (s) => (s.config.options.teams ? [side(s, s.players[0]), side(s, s.players[1])] : s.players.map((p) => [p]));

/** @param {GameState} s */
const byOpenThenScore = (s) => s.players.slice().sort((a, b) => openCount(b) - openCount(a) || b.score - a.score);

export default registerGame({
  id: 'cricket',
  name: { zh: '板球', en: 'Cricket' },
  category: 'classic',
  players: { min: 2, max: 4 },
  defaults: { maxRounds: 20, teams: false },
  validate: (o, n) => (o.teams && n !== 4 ? '2v2 組隊需要剛好 4 人' : null),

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
    // a teammate's marks count as theirs too, before asking whether everyone has opened it
    for (const mate of side(s, me)) mate.marks[t] = me.marks[t];
    if (before < OPEN && me.marks[t] >= OPEN) {
      ctx.emit({ kind: 'announce', text: hits === 3 && before === 0 ? `一鏢開 ${t === 25 ? 'BULL' : t}！` : `開 ${t === 25 ? 'BULL' : t}` });
      if (hits === 3 && before === 0) ctx.emit({ kind: 'animation', id: 'cheer', playerId: me.id });
      if (isClosed(s, t)) ctx.emit({ kind: 'announce', text: `封鎖 ${t === 25 ? 'BULL' : t}` });
    }
    if (extra > 0 && !isClosed(s, t)) {
      me.score += extra * (t === 25 ? 25 : t);
      for (const mate of side(s, me)) mate.score = me.score;
    }

    // all seven open and not behind anyone -> win
    if (openCount(me) === CRICKET_TARGETS.length && s.players.every((p) => me.score >= p.score)) {
      ctx.finish(side(s, me).map((p) => p.id), 'allOpen');
      ctx.emit({ kind: 'announce', text: 'CRICKET!' });
      ctx.emit({ kind: 'animation', id: 'celebrate', playerId: me.id });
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
    badge: (p, s) => (s.config.options.teams ? (s.players.indexOf(p) % 2 ? 'B 隊' : 'A 隊') : ''),
    sub: (p) => `已開 ${openCount(p)} / 7`,
    hint: () => '打 15–20 與 BULL：3 次開格，開格後再中得分；全部人都開的格子封鎖',
    table: (s) => ({
      columns: ['', ...sides(s).map((team) => team.map((p) => p.name).join('＋'))],
      current: s.config.options.teams ? s.current % 2 : s.current,
      rows: CRICKET_TARGETS.map((t) => ({
        label: t === 25 ? 'BULL' : String(t),
        cells: sides(s).map(([p]) => MARK_SYMBOL[p.marks[t]]),
        closed: isClosed(s, t),
      })),
    }),
    resultScore: (p) => `${p.score} 分 · 開 ${openCount(p)} 格`,
    resultNote: (s) => [
      s.config.options.teams ? '2v2 組隊，分數與開格為全隊合計' : '',
      s.decidedBy === 'roundLimit' ? '回合上限到，以開格數、再以分數判定' : '',
    ].filter(Boolean).join(' · '),
  },
});
