// Shared test helpers: build events and play sequences through the reducer.
import { applyEvent, makeSegment } from '../web/engine.js';

/** @typedef {import('../web/engine/types.js').GameEvent} GameEvent */
/** @typedef {import('../web/engine/types.js').GameState} GameState */
/** @typedef {import('../web/engine/types.js').SegType} SegType */

/** @param {number} section @param {SegType} [segType] @returns {GameEvent} */
export const hit = (section, segType = 'single') => ({ kind: 'hit', segment: makeSegment(section, segType) });

/** @type {GameEvent} */
export const MISS_EV = { kind: 'miss' };
/** @type {GameEvent} */
export const CHANGE = { kind: 'changePlayer' };
/** @type {GameEvent} */
export const UNDO = { kind: 'undo' };

/** @param {GameState} state @param {GameEvent[]} events */
export const play = (state, events) => events.reduce((s, e) => applyEvent(s, e).state, state);

/** @param {GameEvent[]} darts */
export const turn = (darts) => [...darts, CHANGE];
