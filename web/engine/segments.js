// Dartboard segments shared by every game.

/** @typedef {import('./types.js').Segment} Segment */
/** @typedef {import('./types.js').SegType} SegType */

/** Clockwise number order starting at the top. */
export const BOARD_ORDER = Object.freeze([20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]);

/**
 * @param {number} section 1-20, or 25 for bull
 * @param {SegType} [segType]
 * @returns {Segment}
 */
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

/** @type {Readonly<Segment>} */
export const MISS = Object.freeze({ section: 0, segType: 'miss', value: 0, shortName: 'MISS' });

/** Hit multiplier: single 1, double 2, triple 3, miss 0. @param {Segment} seg */
export function multiplier(seg) {
  return seg.segType === 'triple' ? 3 : seg.segType === 'double' ? 2 : seg.segType === 'miss' ? 0 : 1;
}

/** The two numbers next to `section` on the board (empty for bull / miss). @param {number} section */
export function neighbours(section) {
  const i = BOARD_ORDER.indexOf(section);
  if (i < 0) return [];
  return [BOARD_ORDER[(i + 19) % 20], BOARD_ORDER[(i + 1) % 20]];
}
