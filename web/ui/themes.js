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
 * @property {number} [bits]         how many flying bits (1 = as designed)
 * @property {number} [steps]        move in this many jumps instead of smoothly (old game machines)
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
  {
    id: 'neon', name: '霓虹街機', note: '紫黑底、發光邊框、電子合成音', chrome: '#0A0314',
    sound: { lead: 'sawtooth', spark: 'square', low: 'sine', key: 2, ring: 1.35, noise: 1.1, level: 0.75 },
    motion: { pace: 0.9, confetti: ['#FF2BD6', '#00F0FF', '#F6FF00', '#9D4DFF'] },
  },
  {
    id: 'pixel', name: '復古像素', note: '方塊邊角、8-bit 音效、一格一格的動畫', chrome: '#101820',
    sound: { lead: 'square', spark: 'square', low: 'square', key: 5, ring: 0.7, noise: 0.6, level: 0.7 },
    motion: { pace: 1, steps: 9, confetti: ['#F8D800', '#E84030', '#38B8F8', '#58D854', '#F878F8'] },
  },
  {
    id: 'pub', name: '英式酒吧', note: '深綠與木色、厚實的鏢靶聲、動畫收斂', chrome: '#0E1F17',
    sound: { lead: 'sine', spark: 'triangle', low: 'triangle', key: -5, ring: 0.85, noise: 1.5, level: 1.15 },
    motion: { pace: 0.85, bits: 0.5, confetti: ['#D9B25F', '#8C2F2B', '#EDE3CB', '#3F7A57'] },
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
