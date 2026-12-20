// GDD-9 Chaos 混沌規則: Count Up where every round draws a rule card, face down.
// Each dart thrown in the round unlocks a clearer hint; the card and the round's
// scores are revealed once everyone has thrown. The first thrower rotates each round.
import { registerGame } from '../engine/core.js';
import { rng, randInt } from '../engine/random.js';

/** @typedef {import('../engine/types.js').GameState} GameState */
/** @typedef {import('../engine/types.js').Segment} Segment */

/**
 * A rule card is a pure function from one dart to its score this round.
 * `k` is the dart's index in the turn (0-2); `lucky` is the round's lucky number.
 * `hints` go from vague to almost giving it away (the third may use the lucky number).
 * @typedef {{ id: string, name: string, text: string, rare?: boolean,
 *   hints: [string, string, string | ((lucky: number) => string)],
 *   score: (d: Segment, k: number, lucky: number) => number }} RuleCard
 */

const odd = (/** @type {number} */ n) => n % 2 === 1;

/** @type {RuleCard[]} */
export const CARDS = [
  { id: 'doubles', name: '只算 Double', text: '只有 Double 區得分',
    hints: ['跟倍率有關', '單倍不太妙', '只有 Double 才得分'], score: (d) => (d.segType === 'double' ? d.value : 0) },
  { id: 'singles', name: '只算 Single', text: 'Double / Triple 都不算',
    hints: ['跟倍率有關', '倍率越高不一定越好', 'Double、Triple 都不算分'], score: (d) => (d.segType === 'single' ? d.value : 0) },
  { id: 'bull-zero', name: 'Bull 變 0', text: 'BULL 和 DBULL 都 0 分',
    hints: ['跟紅心有關', '紅心這回合不太值錢', 'BULL 和 DBULL 都 0 分'], score: (d) => (d.section === 25 ? 0 : d.value) },
  { id: 'reverse', name: '分數反轉', text: '小數字大分：21 − 數字（BULL 照算）',
    hints: ['跟數字大小有關', '大數字不一定划算', '分數是 21 減數字'],
    score: (d) => (d.section === 25 || d.segType === 'miss' ? d.value : (21 - d.section) * (d.value / d.section)) },
  { id: 'triple-minus', name: 'Triple 扣分', text: 'Triple 變成扣分',
    hints: ['跟倍率有關', '有一種倍率很危險', 'Triple 會扣分'], score: (d) => (d.segType === 'triple' ? -d.value : d.value) },
  { id: 'double-all', name: '全員雙倍', text: '所有分數 ×2',
    hints: ['這回合大家運氣都不錯', '分數比平常多', '所有分數 ×2'], score: (d) => d.value * 2 },
  { id: 'even-odd', name: '偶數加倍', text: '偶數 ×2、奇數減半（BULL 算奇數）',
    hints: ['跟數字的奇偶有關', '偶數比較划算', '偶數 ×2、奇數減半'],
    score: (d) => (d.segType === 'miss' ? 0 : odd(d.section) ? Math.floor(d.value / 2) : d.value * 2) },
  { id: 'lucky', name: '幸運數字', text: '打中幸運數字 +50',
    hints: ['有一個數字特別幸運', '幸運數字在 1–20 之間', (lucky) => `幸運數字是 ${lucky}`], score: (d, _k, lucky) => d.value + (d.section === lucky ? 50 : 0) },
  { id: 'miss-penalty', name: 'Miss 扣 20', text: '脫靶扣 20 分',
    hints: ['這回合最好別失手', '脫靶會有代價', '脫靶扣 20 分'], score: (d) => (d.segType === 'miss' ? -20 : d.value) },
  { id: 'big-ban', name: '大數字禁區', text: '15–20 都 0 分',
    hints: ['跟數字大小有關', '大數字這回合不太妙', '15–20 都 0 分'], score: (d) => (d.section >= 15 && d.section <= 20 ? 0 : d.value) },
  { id: 'bull-x3', name: 'Bull 三倍', text: 'BULL 和 DBULL ×3',
    hints: ['跟紅心有關', '紅心這回合很值錢', 'BULL 和 DBULL ×3'], score: (d) => (d.section === 25 ? d.value * 3 : d.value) },
  { id: 'small-x2', name: '小數字加倍', text: '1–10 ×2',
    hints: ['跟數字大小有關', '小數字比較划算', '1–10 ×2'], score: (d) => (d.section >= 1 && d.section <= 10 ? d.value * 2 : d.value) },
  { id: 'last-x2', name: '壓軸一鏢', text: '每回合第三鏢 ×2',
    hints: ['跟投鏢順序有關', '最後一鏢特別重要', '每回合第三鏢 ×2'], score: (d, k) => (k === 2 ? d.value * 2 : d.value) },
  { id: 'golden', name: '黃金回合', text: '全員分數 ×3', rare: true,
    hints: ['這回合非常特別', '分數多很多', '全員分數 ×3'], score: (d) => d.value * 3 },
];

const GOLDEN_CHANCE = 0.15;

/**
 * Draw `rounds` cards with no repeats; the rare golden card only sometimes joins the deck.
 * @param {number} seed @param {number} rounds
 */
export function drawDeck(seed, rounds) {
  const next = rng(seed, 0xc4a05);
  const deck = CARDS.filter((c) => !c.rare || next() < GOLDEN_CHANCE).map((c) => c.id);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randInt(next, 0, i);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck.slice(0, rounds);
}

/** @param {GameState} s */
const card = (s) => /** @type {RuleCard} */ (CARDS.find((c) => c.id === s.g.deck[Math.min(s.round, s.g.deck.length) - 1]));
/**
 * The hints unlocked after `darts` darts this round (up to three).
 * @param {RuleCard} c @param {number} lucky @param {number} darts
 */
export function hintsFor(c, lucky, darts) {
  return c.hints.slice(0, Math.min(3, darts)).map((h) => (typeof h === 'function' ? h(lucky) : h));
}

/** @param {GameState} s */
const luckyFor = (s) => randInt(rng(s.config.options.seed, 0x1c4c, s.round), 1, 20);

export default registerGame({
  id: 'chaos',
  name: { zh: '混沌規則', en: 'Chaos' },
  category: 'party',
  players: { min: 2, max: 6 },
  defaults: { rounds: 6 },
  // no repeated cards: the deck can't be longer than the common cards
  validate: (o) => (o.rounds <= CARDS.filter((card) => !card.rare).length ? null : 'Chaos 回合數不能超過規則卡數量'),

  init(s) {
    s.g.deck = drawDeck(s.config.options.seed, s.config.options.rounds);
    s.g.lucky = luckyFor(s);
    s.g.lastRoundAnnounced = 0;
    s.g.revealedRound = 0;     // the card of this round is face up once it equals s.round
    s.g.dartsInRound = 0;      // darts thrown this round by anyone: unlock the hints
    s.g.turnsInRound = 0;
    /** scores shown on screen: last revealed totals (this round's points stay hidden) */
    s.g.shown = Object.fromEntries(s.players.map((p) => [p.id, 0]));
  },

  // rotate who throws first, so nobody always gets the most hints
  roundStart: (s) => s.round - 1,

  onTurnStart(s, ctx) {
    s.g.lucky = luckyFor(s);
    if (s.g.lastRoundAnnounced !== s.round && s.round <= s.config.options.rounds) {
      s.g.lastRoundAnnounced = s.round;
      s.g.dartsInRound = 0;
      s.g.turnsInRound = 0;
      ctx.emit({ kind: 'announce', text: '🃏 本回合規則：？' });
    }
  },

  onDart(s, dart) {
    const k = s.darts.length - 1;
    s.players[s.current].score += card(s).score(dart, k, s.g.lucky);
    s.g.dartsInRound++;
  },

  // everyone has thrown this round: turn the card over and show the round's scores
  onTurnEnd(s, ctx) {
    s.g.turnsInRound++;
    if (s.g.turnsInRound < s.players.length || s.g.revealedRound === s.round) return;
    s.g.revealedRound = s.round;
    s.g.shown = Object.fromEntries(s.players.map((p) => [p.id, p.score]));
    ctx.emit({ kind: 'announce', text: `🃏 翻牌：${card(s).name}` });
  },

  onRoundEnd(s, ctx) {
    s.g.shown = Object.fromEntries(s.players.map((p) => [p.id, p.score]));
    if (s.round < s.config.options.rounds) return;
    const best = Math.max(...s.players.map((p) => p.score));
    ctx.finish(s.players.filter((p) => p.score === best).map((p) => p.id), 'score');
    ctx.emit({ kind: 'announce', text: 'WINNER' });
  },

  ranking: (s) => s.players.slice().sort((a, b) => b.score - a.score),

  board: { score: (p) => p.score },

  view: {
    title: () => 'Chaos',
    roundLabel: (s) => `ROUND ${Math.min(s.round, s.config.options.rounds)} / ${s.config.options.rounds}`,
    banner: (s) => {
      const c = card(s);
      if (s.g.revealedRound === s.round || s.phase === 'gameEnd') {
        return `🃏 ${c.name}：${c.text}${c.id === 'lucky' ? `（幸運數字 ${s.g.lucky}）` : ''}`;
      }
      const shown = hintsFor(c, s.g.lucky, s.g.dartsInRound);
      return shown.length ? `🃏 規則：？ · 提示：${shown.join(' → ')}` : '🃏 本回合規則：？ 投一鏢就有提示';
    },
    score: (p, s) => (s.phase === 'gameEnd' ? p.score : s.g.shown[p.id] ?? 0),
    sub: () => '',
    // a turn's raw dart values would give the hidden card away
    turnEndText: (s) => (s.g.revealedRound === s.round ? '' : '本回合得分等全員投完、翻牌後公布'),
    hint: () => '規則卡蓋著：每投一鏢多一個提示，全員投完才翻牌、公布本回合得分；先投的人每回合輪替',
    resultScore: (p) => String(p.score),
  },
});
