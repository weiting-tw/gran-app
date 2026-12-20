// Engine core: turn manager shared by every game (docs/game-design.md 第四階段).
// Games implement a GameDefinition (onDart + optional hooks); the core owns
// darts-per-turn, turn end / change player, rounds, elimination skip, undo
// (event-history replay) and game end. No DOM, no BLE.

import { MISS } from './segments.js';

/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('./types.js').GameEvent} GameEvent */
/** @typedef {import('./types.js').GameConfig} GameConfig */
/** @typedef {import('./types.js').GameDefinition} GameDefinition */
/** @typedef {import('./types.js').Effect} Effect */
/** @typedef {import('./types.js').Segment} Segment */
/** @typedef {import('./types.js').Player} Player */
/** @typedef {import('./types.js').TurnContext} TurnContext */

export const DARTS_PER_TURN = 3;
export const PLAYER_COLORS = ['#ff5252', '#40c4ff', '#ffd740', '#69f0ae', '#e040fb', '#ff9100'];

/** @type {Map<string, GameDefinition>} */
const registry = new Map();

/** @param {GameDefinition} def */
export function registerGame(def) {
  registry.set(def.id, def);
  return def;
}

/** @param {string} id */
export function getGame(id) {
  const def = registry.get(id);
  if (!def) throw new Error('unknown game: ' + id);
  return def;
}

export function listGames() {
  return [...registry.values()];
}

/**
 * @param {{ game: string, players: string[], options?: Record<string, any> }} config
 * @returns {GameState}
 */
export function createGame(config) {
  const def = getGame(config.game);
  /** @type {Player[]} */
  const players = config.players.map((name, i) => ({
    id: 'p' + (i + 1),
    name: name || 'P' + (i + 1),
    color: PLAYER_COLORS[i % PLAYER_COLORS.length],
    score: 0,
    bestDart: 0,
    eliminated: false,
  }));
  /** @type {GameState} */
  const state = {
    config: {
      game: config.game,
      players: config.players.slice(),
      // seed: every random pick derives from it so undo / resume replay identically
      options: { seed: 1, ...def.defaults, ...(config.options || {}) },
    },
    players,
    current: 0,
    round: 1,
    darts: [],
    phase: 'aiming',
    bust: false,
    winnerIds: [],
    decidedBy: null,
    lastTurn: null,
    g: {},
    history: [],
  };
  def.init(state);
  const effects = /** @type {Effect[]} */ ([]);
  def.onTurnStart?.(state, makeContext(state, def, effects));
  return state;
}

/** @param {GameState} s @returns {GameState} */
const clone = (s) => {
  // history is append-only and never mutated, so share it instead of deep-copying it
  // on every event (it is the biggest part of the state, and grows all game)
  const { history, ...rest } = s;
  const copy = JSON.parse(JSON.stringify(rest));
  copy.history = history;
  return copy;
};

/**
 * Append an event; back-to-back ticks fold into one so countdown games don't
 * grow the history (and every undo replay) by one event per second.
 * @param {GameEvent[]} history @param {GameEvent} event
 */
function appendEvent(history, event) {
  const last = history[history.length - 1];
  if (event.kind === 'tick' && !event.barrier && last?.kind === 'tick' && !last.barrier) {
    /** @type {GameEvent} */
    const merged = { kind: 'tick', ms: last.ms + event.ms };
    return [...history.slice(0, -1), merged];
  }
  return [...history, event];
}

/**
 * @param {GameState} state
 * @param {GameDefinition} def
 * @param {Effect[]} effects
 * @returns {TurnContext}
 */
function makeContext(state, def, effects) {
  return {
    emit: (fx) => effects.push(fx),
    endTurn: (opts) => {
      if (opts?.bust) state.bust = true;
      endTurn(state, def, effects);
    },
    finish: (winnerIds, decidedBy = null) => {
      state.phase = 'gameEnd';
      state.winnerIds = winnerIds;
      state.decidedBy = decidedBy;
    },
    eliminate: (playerId) => {
      const p = state.players.find((x) => x.id === playerId);
      if (p) p.eliminated = true;
    },
  };
}

/** @param {GameState} state */
function summarizeTurn(state) {
  const player = state.players[state.current];
  return {
    playerId: player.id,
    darts: state.darts.slice(),
    total: state.darts.reduce((a, d) => a + d.value, 0),
    bust: state.bust,
  };
}

/** @param {GameState} state @param {GameDefinition} def @param {Effect[]} effects */
function endTurn(state, def, effects) {
  if (state.phase !== 'aiming') return;
  state.lastTurn = summarizeTurn(state);
  state.phase = 'turnEnd';
  def.onTurnEnd?.(state, makeContext(state, def, effects));
  const after = /** @type {import('./types.js').Phase} */ (state.phase); // onTurnEnd may finish the game
  if (after === 'gameEnd') finishEffects(effects);
  else effects.push({ kind: 'sound', id: state.bust ? 'bust' : 'turnEnd' });
}

/** @param {GameState} state */
export function activePlayers(state) {
  return state.players.filter((p) => !p.eliminated);
}

/** still in the game and not sitting out a tiebreak @param {Player} p */
const plays = (p) => !p.eliminated && !p.benched;

/**
 * Start a tiebreak that only the tied players throw; everyone else sits it out
 * (docs/game-design.md 共通平手原則). @param {GameState} state @param {string[]} tiedIds
 */
export function benchAllBut(state, tiedIds) {
  for (const p of state.players) p.benched = !tiedIds.includes(p.id);
}

/** @param {GameState} state @param {GameDefinition} def @param {Effect[]} effects */
function advance(state, def, effects) {
  const ctx = makeContext(state, def, effects);
  state.darts = [];
  state.bust = false;
  // next active player; wrapping past the end completes a round
  const n = state.players.length;
  let i = state.current;
  let wrapped = false;
  for (let step = 0; step < n; step++) {
    i++;
    if (i >= n) { i = 0; wrapped = true; }
    if (plays(state.players[i])) break;
  }
  if (wrapped) {
    def.onRoundEnd?.(state, ctx);
    if (state.phase === 'gameEnd') return finishEffects(effects);
    state.round++;
  }
  if (!state.players.some(plays)) {
    ctx.finish([]);
    return finishEffects(effects);
  }
  // onRoundEnd may have eliminated or benched the player we picked
  if (!plays(state.players[i])) i = state.players.findIndex(plays);
  state.current = i;
  state.phase = 'aiming';
  def.onTurnStart?.(state, ctx);
}

/** @param {Effect[]} effects */
function finishEffects(effects) {
  effects.push({ kind: 'sound', id: 'win' });
}

/**
 * @param {GameState} state @param {GameDefinition} def @param {Segment} segment @param {Effect[]} effects
 */
function applyDart(state, def, segment, effects) {
  const player = state.players[state.current];
  state.darts.push(segment);
  player.bestDart = Math.max(player.bestDart, segment.value);
  effects.push({ kind: 'sound', id: segment.value === 0 ? 'miss' : 'hit' });
  def.onDart(state, segment, makeContext(state, def, effects));
  if (state.phase === 'gameEnd') {
    state.lastTurn = summarizeTurn(state);
    return finishEffects(effects);
  }
  if (state.phase === 'aiming' && state.darts.length >= DARTS_PER_TURN) endTurn(state, def, effects);
}

/**
 * Pure reducer: returns a new state plus effects for the screen to play.
 * @param {GameState} prev
 * @param {GameEvent} event
 * @returns {{ state: GameState, effects: Effect[] }}
 */
export function applyEvent(prev, event) {
  if (event.kind === 'undo') {
    // undo the last player action; time that has passed since (ticks) stays passed.
    // A tick that knocked someone out is a wall: replaying it after an undo could
    // blow up a different player (Hot Potato), so undo stops there.
    let i = prev.history.length - 1;
    while (i >= 0 && prev.history[i].kind === 'tick') {
      if (/** @type {{ barrier?: boolean }} */ (prev.history[i]).barrier) return { state: prev, effects: [] };
      i--;
    }
    if (i < 0) return { state: prev, effects: [] };
    const history = [...prev.history.slice(0, i), ...prev.history.slice(i + 1)];
    return { state: replay(prev.config, history), effects: [{ kind: 'sound', id: 'undo' }] };
  }
  if (prev.phase === 'gameEnd') return { state: prev, effects: [] };

  const def = getGame(prev.config.game);
  const state = clone(prev);
  /** @type {Effect[]} */
  const effects = [];
  const ctx = makeContext(state, def, effects);

  if (event.kind === 'hit' || event.kind === 'miss') {
    if (state.phase !== 'aiming') return { state: prev, effects: [] };
    applyDart(state, def, event.kind === 'miss' ? { ...MISS } : event.segment, effects);
  } else if (event.kind === 'changePlayer') {
    if (state.phase === 'aiming') {
      // early change: unthrown darts count as misses (docs: 防誤觸換人鍵)
      while (state.phase === 'aiming' && state.darts.length < DARTS_PER_TURN) {
        applyDart(state, def, { ...MISS }, effects);
      }
    } else if (state.phase === 'turnEnd') {
      advance(state, def, effects);
    } else {
      return { state: prev, effects: [] };
    }
  } else if (event.kind === 'tick') {
    if (!def.onTick || !(event.ms > 0)) return { state: prev, effects: [] };
    const outBefore = state.players.filter((p) => p.eliminated).length;
    def.onTick(state, event.ms, ctx);
    if (/** @type {import('./types.js').Phase} */ (state.phase) === 'gameEnd') finishEffects(effects);
    if (state.players.filter((p) => p.eliminated).length !== outBefore || state.phase === 'gameEnd') {
      state.history = [...prev.history, { kind: 'tick', ms: event.ms, barrier: true }];
      return { state, effects };
    }
  } else if (event.kind === 'selectTarget' || event.kind === 'choice') {
    if (!def.onEvent || (state.phase !== 'selectTarget' && state.phase !== 'choice')) {
      return { state: prev, effects: [] };
    }
    def.onEvent(state, event, ctx);
    const after = /** @type {import('./types.js').Phase} */ (state.phase); // onEvent may change it
    if (after === 'gameEnd') finishEffects(effects);
    else if (after === 'aiming' && state.darts.length >= DARTS_PER_TURN) endTurn(state, def, effects);
  } else {
    return { state: prev, effects: [] };
  }

  state.history = appendEvent(prev.history, event);
  return { state, effects };
}

/**
 * Rebuild a game from its config and event history (undo, resume after reload).
 * @param {GameConfig} config
 * @param {GameEvent[]} history
 */
export function replay(config, history) {
  let state = createGame(config);
  for (const e of history) state = applyEvent(state, e).state;
  return state;
}

/** @param {GameState} state */
export function ranking(state) {
  return getGame(state.config.game).ranking(state);
}
