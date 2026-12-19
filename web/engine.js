// Engine entry point: core + every registered game.
// Import this (not the individual modules) so all games are registered.
export * from './engine/core.js';
export { makeSegment, MISS, BOARD_ORDER, multiplier, neighbours } from './engine/segments.js';
export { checkoutHint } from './engine/checkout.js';
import './games/countup.js';
import './games/x01.js';
