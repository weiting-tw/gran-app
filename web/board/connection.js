// Which board source the page uses, and where the bridge lives. Pure, so it can be tested.
//   bridge    : Python bridge on the Pi (kiosk at http://localhost:8000)
//   bluetooth : the browser talks to the GranBoard itself (Chrome / Edge, https or localhost)
//   sim       : on-screen board only

export const CONNECTION_KEY = 'granboard.connection.v1';
/** @typedef {'bridge' | 'bluetooth' | 'sim'} ConnectionMode */
/** @type {ConnectionMode[]} */
export const MODES = ['bridge', 'bluetooth', 'sim'];

/** @typedef {{ mode: ConnectionMode, bridgeUrl: string }} ConnectionSettings */
/** @typedef {{ protocol: string, hostname: string, search: string }} PageLocation */

const LOCAL_HOSTS = new Set(['', 'localhost', '127.0.0.1', '[::1]', '::1']);

/** @param {PageLocation} loc */
export function defaultBridgeUrl(loc) {
  return `ws://${loc.hostname || 'localhost'}:8765`;
}

/** @param {unknown} url @returns {url is string} */
export function validBridgeUrl(url) {
  if (typeof url !== 'string' || url.length > 200) return false;
  try {
    const u = new URL(url);
    return (u.protocol === 'ws:' || u.protocol === 'wss:') && !!u.hostname && !u.username && !u.password;
  } catch {
    return false;
  }
}

/**
 * An https page may not open a plain ws:// socket to another machine (mixed content).
 * localhost is exempt in Chrome.
 * @param {string} pageProtocol @param {string} url
 */
export function mixedContentBlocked(pageProtocol, url) {
  if (pageProtocol !== 'https:') return false;
  try {
    const u = new URL(url);
    return u.protocol === 'ws:' && !LOCAL_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Settings for this page load: ?bridge= / ?mode= win, then what was saved, then a default
 * (the Pi kiosk on localhost uses its bridge; elsewhere Bluetooth if the browser has it).
 * @param {Pick<Storage, 'getItem'>} store @param {PageLocation} loc @param {boolean} bluetoothOk
 * @returns {ConnectionSettings}
 */
export function loadConnection(store, loc, bluetoothOk) {
  const fallback = {
    mode: /** @type {ConnectionMode} */ (LOCAL_HOSTS.has(loc.hostname) ? 'bridge' : bluetoothOk ? 'bluetooth' : 'sim'),
    bridgeUrl: defaultBridgeUrl(loc),
  };
  /** @type {ConnectionSettings} */
  let settings = fallback;
  try {
    const saved = JSON.parse(store.getItem(CONNECTION_KEY) || 'null');
    if (saved && MODES.includes(saved.mode)) {
      settings = { mode: saved.mode, bridgeUrl: validBridgeUrl(saved.bridgeUrl) ? saved.bridgeUrl : fallback.bridgeUrl };
    }
  } catch { /* corrupt entry: use the default */ }

  const q = new URLSearchParams(loc.search);
  const bridge = q.get('bridge');
  if (validBridgeUrl(bridge)) settings = { mode: 'bridge', bridgeUrl: bridge };
  const mode = /** @type {ConnectionMode} */ (q.get('mode'));
  if (MODES.includes(mode)) settings = { ...settings, mode };
  return settings;
}

/** @param {Pick<Storage, 'setItem'>} store @param {ConnectionSettings} settings */
export function saveConnection(store, settings) {
  try { store.setItem(CONNECTION_KEY, JSON.stringify(settings)); } catch { /* storage full or blocked */ }
}

/**
 * Whether a hit from the wire (bridge or Bluetooth) names a real board segment:
 * 1–20 single / double / triple, or bull single / double. Never trust the wire blindly.
 * @param {unknown} section @param {unknown} segType
 * @returns {segType is 'single' | 'double' | 'triple'}
 */
export function isBoardSegment(section, segType) {
  if (section === 25) return segType === 'single' || segType === 'double';
  return Number.isInteger(section) && /** @type {number} */ (section) >= 1 && /** @type {number} */ (section) <= 20
    && (segType === 'single' || segType === 'double' || segType === 'triple');
}
