// GranBoard MVP game engine: pure reducer, no DOM / BLE dependencies.
// Used by web/app.js in the browser and by tests/engine.test.mjs in Node.

export const PLAYER_COLORS = ['#ff5252', '#40c4ff', '#ffd740', '#69f0ae', '#e040fb', '#ff9100'];

export function makeSegment(section, segType = 'single') {
  if (section === 25) {
    return segType === 'double'
      ? { section: 25, segType: 'double', value: 50, shortName: 'DBULL' }
      : { section: 25, segType: 'single', value: 25, shortName: 'BULL' };
  }
  const mult = segType === 'triple' ? 3 : segType === 'double' ? 2 : 1;
  const prefix = segType === 'triple' ? 'T' : segType === 'double' ? 'D' : '';
  return { section, segType, value: section * mult, shortName: prefix + section };
}

export const MISS = Object.freeze({ section: 0, segType: 'miss', value: 0, shortName: 'MISS' });

// ---- checkout hint: simple DFS over sensible darts, ends on double if required
const DART_CANDIDATES = (() => {
  const list = [];
  for (let s = 20; s >= 1; s--) list.push(makeSegment(s, 'triple'));
  list.push(makeSegment(25, 'double'), makeSegment(25, 'single'));
  for (let s = 20; s >= 1; s--) list.push(makeSegment(s, 'double'));
  for (let s = 20; s >= 1; s--) list.push(makeSegment(s, 'single'));
  return list;
})();

export function checkoutHint(remaining, dartsLeft = 3, doubleOut = false) {
  // Double Out can't finish on 1 (smallest double is D1 = 2); Straight Out can.
  const minLeft = doubleOut ? 2 : 1;
  if (remaining < minLeft || remaining > 170 || dartsLeft < 1) return null;
  const isFinish = (d) => !doubleOut || d.segType === 'double';
  const search = (rem, left, path) => {
    for (const d of DART_CANDIDATES) {
      if (d.value === rem && isFinish(d)) return [...path, d.shortName];
    }
    if (left === 1) return null;
    for (const d of DART_CANDIDATES) {
      const next = rem - d.value;
      if (next < minLeft) continue;
      const found = search(next, left - 1, [...path, d.shortName]);
      if (found) return found;
    }
    return null;
  };
  return search(remaining, dartsLeft, []);
}

// ---- game state
export function createGame(config) {
  const players = config.players.map((name, i) => ({
    id: 'p' + (i + 1),
    name: name || 'P' + (i + 1),
    color: PLAYER_COLORS[i % PLAYER_COLORS.length],
    score: 0,            // count-up total
    remaining: config.game === '501' ? (config.options?.startScore ?? 501) : 0,
    bestDart: 0,
    tonCount: 0,
  }));
  return {
    config: {
      game: config.game,
      players: config.players.slice(),
      options: {
        rounds: config.options?.rounds ?? 8,          // count-up
        startScore: config.options?.startScore ?? 501,
        doubleOut: config.options?.doubleOut ?? false,
        maxRounds: config.options?.maxRounds ?? 15,   // 501
      },
    },
    players,
    current: 0,
    round: 1,
    darts: [],               // current turn darts (segments, MISS included)
    turnStartRemaining: players[0].remaining,
    phase: 'aiming',         // aiming | turnEnd | gameEnd
    bust: false,
    tiebreak: false,         // count-up: playing the one extra tiebreak round
    decidedBy: null,         // count-up: 'score' | 'bestDart' | 'joint' (still tied)
    winnerIds: [],
    lastTurn: null,          // {playerId, darts, total, bust}
    history: [],             // applied events, for undo replay
  };
}

const clone = (s) => JSON.parse(JSON.stringify(s));

function endTurn(state, effects) {
  const player = state.players[state.current];
  const total = state.darts.reduce((a, d) => a + d.value, 0);
  state.lastTurn = { playerId: player.id, darts: state.darts.slice(), total, bust: state.bust };
  if (state.config.game === 'countup' && total >= 100) {
    player.tonCount++;
    effects.push({ kind: 'announce', text: total === 180 ? '180!' : 'TON ' + total });
  }
  state.phase = 'turnEnd';
  effects.push({ kind: 'sound', id: state.bust ? 'bust' : 'turnEnd' });
}

function advance(state, effects) {
  state.darts = [];
  state.bust = false;
  state.current++;
  if (state.current >= state.players.length) {
    state.current = 0;
    state.round++;
    // count-up finish check happens at round boundary.
    // GDD tiebreak: one extra round; still tied -> highest single dart wins;
    // still tied after that -> joint winners (game ends, no endless extra rounds).
    if (state.config.game === 'countup' && state.round > state.config.options.rounds) {
      const best = Math.max(...state.players.map((p) => p.score));
      const leaders = state.players.filter((p) => p.score === best);
      if (!state.tiebreak && leaders.length > 1) {
        state.tiebreak = true;
        effects.push({ kind: 'announce', text: 'TIE — EXTRA ROUND' });
      } else {
        state.phase = 'gameEnd';
        if (leaders.length === 1) {
          state.winnerIds = [leaders[0].id];
          state.decidedBy = 'score';
        } else {
          const bestDart = Math.max(...leaders.map((p) => p.bestDart));
          const dartLeaders = leaders.filter((p) => p.bestDart === bestDart);
          state.winnerIds = dartLeaders.map((p) => p.id);
          state.decidedBy = dartLeaders.length === 1 ? 'bestDart' : 'joint';
          effects.push({
            kind: 'announce',
            text: state.decidedBy === 'bestDart' ? 'BEST DART WINS' : 'JOINT WINNERS',
          });
        }
        effects.push({ kind: 'announce', text: 'WINNER' }, { kind: 'sound', id: 'win' });
        return;
      }
    }
    if (state.config.game === '501' && state.round > state.config.options.maxRounds) {
      const best = Math.min(...state.players.map((p) => p.remaining));
      state.phase = 'gameEnd';
      state.winnerIds = state.players.filter((p) => p.remaining === best).map((p) => p.id);
      effects.push({ kind: 'announce', text: 'ROUND LIMIT' }, { kind: 'sound', id: 'win' });
      return;
    }
  }
  state.turnStartRemaining = state.players[state.current].remaining;
  state.phase = 'aiming';
}

function applyDart(state, segment, effects) {
  const player = state.players[state.current];
  state.darts.push(segment);
  player.bestDart = Math.max(player.bestDart, segment.value);
  effects.push({ kind: 'sound', id: segment.value === 0 ? 'miss' : 'hit' });

  if (state.config.game === 'countup') {
    player.score += segment.value;
    if (state.darts.length >= 3) endTurn(state, effects);
    return;
  }

  // 501
  player.remaining -= segment.value;
  const doubleOut = state.config.options.doubleOut;
  // Leaving 1 only busts under Double Out (no double can finish it);
  // Straight Out can still finish 1 with a single 1.
  const bust =
    player.remaining < 0 ||
    (player.remaining === 1 && doubleOut) ||
    (player.remaining === 0 && doubleOut && segment.segType !== 'double');
  if (bust) {
    player.remaining = state.turnStartRemaining;
    state.bust = true;
    effects.push({ kind: 'announce', text: 'BUST' });
    endTurn(state, effects);
    return;
  }
  if (player.remaining === 0) {
    state.lastTurn = {
      playerId: player.id,
      darts: state.darts.slice(),
      total: state.darts.reduce((a, d) => a + d.value, 0),
      bust: false,
    };
    state.phase = 'gameEnd';
    state.winnerIds = [player.id];
    effects.push({ kind: 'announce', text: 'CHECKOUT!' }, { kind: 'sound', id: 'win' });
    return;
  }
  if (state.darts.length >= 3) endTurn(state, effects);
}

// Pure reducer. Events:
//  {kind:'hit', segment} {kind:'miss'} {kind:'undo'} {kind:'changePlayer'}
export function applyEvent(prev, event) {
  if (event.kind === 'undo') {
    if (prev.history.length === 0) return { state: prev, effects: [] };
    let state = createGame(prev.config);
    let effects = [];
    for (const e of prev.history.slice(0, -1)) {
      ({ state, effects } = applyEvent(state, e));
    }
    return { state, effects: [{ kind: 'sound', id: 'undo' }] };
  }

  const state = clone(prev);
  const effects = [];
  if (state.phase === 'gameEnd') return { state: prev, effects: [] };

  if (event.kind === 'hit' || event.kind === 'miss') {
    if (state.phase !== 'aiming') return { state: prev, effects: [] };
    applyDart(state, event.kind === 'miss' ? { ...MISS } : event.segment, effects);
  } else if (event.kind === 'changePlayer') {
    if (state.phase === 'aiming') {
      while (state.darts.length < 3) applyDart(state, { ...MISS }, effects);
      if (state.phase === 'aiming') endTurn(state, effects);
    } else if (state.phase === 'turnEnd') {
      advance(state, effects);
    }
  } else {
    return { state: prev, effects: [] };
  }

  state.history = [...prev.history, event];
  return { state, effects };
}

export function ranking(state) {
  const ps = state.players.slice();
  if (state.config.game === 'countup') ps.sort((a, b) => b.score - a.score || b.bestDart - a.bestDart);
  else ps.sort((a, b) => a.remaining - b.remaining);
  return ps;
}
