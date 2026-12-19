// x01 checkout route hint: depth-first search over sensible darts.
import { makeSegment } from './segments.js';

/** @typedef {import('./types.js').Segment} Segment */

/** @type {Segment[]} */
const DART_CANDIDATES = (() => {
  const list = [];
  for (let s = 20; s >= 1; s--) list.push(makeSegment(s, 'triple'));
  list.push(makeSegment(25, 'double'), makeSegment(25, 'single'));
  for (let s = 20; s >= 1; s--) list.push(makeSegment(s, 'double'));
  for (let s = 20; s >= 1; s--) list.push(makeSegment(s, 'single'));
  return list;
})();

/**
 * @param {number} remaining
 * @param {number} [dartsLeft]
 * @param {boolean} [doubleOut]
 * @returns {string[] | null} e.g. ['T20', 'T20', 'DBULL']
 */
export function checkoutHint(remaining, dartsLeft = 3, doubleOut = false) {
  // Double Out can't finish on 1 (smallest double is D1 = 2); Straight Out can.
  const minLeft = doubleOut ? 2 : 1;
  if (remaining < minLeft || remaining > 170 || dartsLeft < 1) return null;
  /** @param {Segment} d */
  const isFinish = (d) => !doubleOut || d.segType === 'double';
  /** @param {number} rem @param {number} left @param {string[]} path @returns {string[] | null} */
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
