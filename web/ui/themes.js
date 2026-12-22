// Themes: one entry here changes colours, sounds and motion together.
//
// Colours live in style.css as custom properties: `:root` is the default look, another theme
// overrides them in `[data-theme="<id>"]`. The sound kit and the motion kit sit here.
// To add a theme: an entry in THEMES, its CSS block, and nothing else.

import { ARCADE_KIT } from './cues.js';

/**
 * @typedef {object} MotionKit
 * @property {number} pace           length of the one-shot effects (1 = as designed, smaller = snappier)
 * @property {string[]} confetti     colours
 * @property {string[]} [pieces]     symbols that fall instead of paper strips
 *
 * @typedef {object} Theme
 * @property {string} id
 * @property {string} name           on the theme picker
 * @property {string} note           one line on the theme picker
 * @property {string} chrome         browser / phone bar colour
 * @property {import('./cues.js').Kit} sound
 * @property {MotionKit} motion
 */

export const THEME_KEY = 'granboard.theme';

/** The first one is the default. @type {readonly Theme[]} */
export const THEMES = [
  {
    id: 'arcade', name: '街機夜景', note: '深藍霓虹，原本的樣子', chrome: '#0B1026',
    sound: ARCADE_KIT,
    motion: { pace: 1, confetti: ['#FFD740', '#FF5252', '#40C4FF', '#69F0AE', '#E040FB'] },
  },
];

/** @param {string | null} id @param {readonly Theme[]} [list] @returns {Theme} the default for an id that is not (or no longer) there */
export const themeById = (id, list = THEMES) => list.find((t) => t.id === id) ?? list[0];

/** @param {Pick<Storage, 'getItem'>} store */
export function savedTheme(store) {
  try { return themeById(store.getItem(THEME_KEY)); } catch { return THEMES[0]; }
}

/** @param {Pick<Storage, 'setItem'>} store @param {Theme} theme */
export function saveTheme(store, theme) {
  try { store.setItem(THEME_KEY, theme.id); } catch { /* storage full or blocked: it still applies now */ }
}
