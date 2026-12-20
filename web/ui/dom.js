// Tiny DOM helpers shared by the screens.

/** @param {string} s @returns {any} the element (UI code trusts its own markup) */
export const $ = (s) => document.querySelector(s);

/** @param {string} s @returns {any[]} */
export const $$ = (s) => [...document.querySelectorAll(s)];

/** @param {string} s */
export function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
