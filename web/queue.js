// GDD-5 Queue King 排隊擂台: a session layer on top of any short game.
// It never sees darts — only who played and who won each match.
// Pure functions over a plain object so it can be saved, tested and replayed.

/**
 * @typedef {{ id: string, name: string, wins: number, matches: number, streak: number, bestStreak: number }} Contender
 * @typedef {{ name: string, streak: number }} FameEntry
 * @typedef {object} QueueState
 * @property {Contender[]} roster
 * @property {string[]} queue       waiting line, head first
 * @property {[string, string]} stage  [holder, challenger]
 * @property {{ game: string, options: Record<string, any> }} match  inner game for every bout
 * @property {number} matchNo
 * @property {FameEntry[]} hallOfFame
 * @property {string | null} lastWinner
 * @property {string | null} restedChampion  set when a 5-streak champion was sent to rest
 * @property {boolean} [streakReset]  the 5-streak champion had nobody to make way for: hall of fame, streak back to 0, stays on
 */

export const CROWN_STREAK = 3; // 擂主王冠
export const REST_STREAK = 5;  // 強制下場休息，進名人堂
export const MIN_PLAYERS = 3;

/**
 * @param {string[]} names
 * @param {{ game: string, options: Record<string, any> }} match
 * @returns {QueueState}
 */
export function createQueue(names, match) {
  const clean = names.map((n) => n.trim()).filter(Boolean);
  if (clean.length < MIN_PLAYERS) throw new Error(`排隊擂台至少要 ${MIN_PLAYERS} 人`);
  const roster = clean.map((name, i) => ({ id: 'q' + (i + 1), name, wins: 0, matches: 0, streak: 0, bestStreak: 0 }));
  return {
    roster,
    queue: roster.slice(2).map((c) => c.id),
    stage: [roster[0].id, roster[1].id],
    match,
    matchNo: 1,
    hallOfFame: [],
    lastWinner: null,
    restedChampion: null,
  };
}

/**
 * Shape check for a saved queue (localStorage can hold anything): every id it
 * points at must exist, so the queue screen can always be drawn.
 * @param {any} q @returns {q is QueueState}
 */
export function isQueue(q) {
  if (!q || typeof q !== 'object' || !Array.isArray(q.roster) || !Array.isArray(q.queue)
    || !Array.isArray(q.stage) || q.stage.length !== 2 || !Array.isArray(q.hallOfFame)
    || !q.match || typeof q.match.game !== 'string' || !Number.isInteger(q.matchNo)) return false;
  const ids = new Set();
  for (const c of q.roster) {
    if (!c || typeof c.id !== 'string' || typeof c.name !== 'string'
      || !['wins', 'matches', 'streak', 'bestStreak'].every((k) => Number.isInteger(c[k]))) return false;
    ids.add(c.id);
  }
  const known = (/** @type {any} */ id) => id === null || id === undefined || ids.has(id);
  return [...q.stage, ...q.queue].every((id) => ids.has(id)) && known(q.lastWinner) && known(q.restedChampion)
    && q.hallOfFame.every((/** @type {any} */ f) => f && typeof f.name === 'string' && Number.isInteger(f.streak));
}

/** @param {QueueState} q @param {string} id */
export const contender = (q, id) => {
  const c = q.roster.find((x) => x.id === id);
  if (!c) throw new Error('unknown contender ' + id);
  return c;
};

/** Names in stage order, for the inner game's player list. @param {QueueState} q */
export const stageNames = (q) => q.stage.map((id) => contender(q, id).name);

/** @param {QueueState} q @returns {QueueState} */
const clone = (q) => JSON.parse(JSON.stringify(q));

/**
 * Record a finished bout. `winnerIdx` are indexes into the stage (0 holder, 1 challenger),
 * taken from the inner game's winners. Ties (several or no winners) go to the
 * challenger, to reward attacking the holder.
 * @param {QueueState} prev
 * @param {number[]} winnerIdx
 */
export function recordResult(prev, winnerIdx) {
  if (!Array.isArray(winnerIdx) || winnerIdx.some((i) => i !== 0 && i !== 1)) return prev; // not a stage seat
  const q = clone(prev);
  const [holderId, challengerId] = q.stage;
  const winnerId = winnerIdx.length === 1 ? q.stage[winnerIdx[0]] : challengerId;
  const loserId = winnerId === holderId ? challengerId : holderId;
  const winner = contender(q, winnerId);
  const loser = contender(q, loserId);
  winner.matches++;
  loser.matches++;
  winner.wins++;
  winner.streak++;
  winner.bestStreak = Math.max(winner.bestStreak, winner.streak);
  loser.streak = 0;
  q.lastWinner = winnerId;
  q.restedChampion = null;
  q.streakReset = false;
  q.queue.push(loserId);

  const famed = winner.streak >= REST_STREAK;
  if (famed) {
    q.hallOfFame.push({ name: winner.name, streak: winner.streak });
    q.hallOfFame.sort((a, b) => b.streak - a.streak);
    winner.streak = 0;
  }
  if (famed && q.queue.length < 2) {
    // only these two are left: resting would bring the champion straight back, so
    // they play on and only the streak starts over
    q.streakReset = true;
    q.stage = [winnerId, /** @type {string} */ (q.queue.shift())];
  } else if (famed) {
    // forced rest: back of the line, two fresh contenders step up
    q.restedChampion = winnerId;
    q.queue.push(winnerId);
    const a = /** @type {string} */ (q.queue.shift());
    const b = /** @type {string} */ (q.queue.shift());
    q.stage = [a, b];
  } else {
    q.stage = [winnerId, /** @type {string} */ (q.queue.shift())];
  }
  q.matchNo++;
  return q;
}

/** Register a late arrival at the back of the line. @param {QueueState} prev @param {string} name */
export function addContender(prev, name) {
  const q = clone(prev);
  const clean = name.trim();
  if (!clean) return prev;
  const id = 'q' + (Math.max(0, ...q.roster.map((c) => Number(c.id.slice(1)))) + 1);
  q.roster.push({ id, name: clean, wins: 0, matches: 0, streak: 0, bestStreak: 0 });
  q.queue.push(id);
  return q;
}

/**
 * Someone leaves. Waiting players just leave the line; a player on stage is
 * replaced by the head of the line. Refused if it would leave fewer than 2 to play.
 * @param {QueueState} prev @param {string} id
 */
export function removeContender(prev, id) {
  const q = clone(prev);
  if (q.queue.length + 2 - 1 < 2) return prev;
  if (q.queue.includes(id)) {
    q.queue = q.queue.filter((x) => x !== id);
  } else {
    const i = q.stage.indexOf(id);
    if (i < 0) return prev;
    q.stage[i] = /** @type {string} */ (q.queue.shift());
    if (i === 0) contender(q, q.stage[0]).streak = 0;
  }
  q.roster = q.roster.filter((c) => c.id !== id);
  return q;
}

/** Holder with a crown (3+ straight wins). @param {QueueState} q */
export const crowned = (q) => {
  const holder = contender(q, q.stage[0]);
  return holder.streak >= CROWN_STREAK ? holder : null;
};

/** Final standings: wins, then best streak. @param {QueueState} q */
export const standings = (q) =>
  q.roster.slice().sort((a, b) => b.wins - a.wins || b.bestStreak - a.bestStreak || a.matches - b.matches);
