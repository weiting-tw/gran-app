// GranBoard over Web Bluetooth, straight from the browser (no Pi bridge needed).
// Signal table ported from sobassy/gran-app (MIT) services/granboard.ts, the same
// table the Python bridge uses (bridge/segments.py); tests keep the two in sync.

export const GRANBOARD_SERVICE = '442f1570-8a00-9a28-cbe1-e1d4212d53eb';

/** @typedef {'inner' | 'outer'} Ring which of the two single areas of a number (the board tells them apart) */
/**
 * raw notify bytes joined by "-" -> [section, segType, ring for singles], or 'reset' for the board's RESET key
 * @type {Record<string, [number, 'single' | 'double' | 'triple', Ring?] | 'reset'>}
 */
export const SEGMENT_MAP = {
  '50-46-51-64': [1, 'single', 'inner'], // INNER_1
  '50-46-52-64': [1, 'triple'], // TRP_1
  '50-46-53-64': [1, 'single', 'outer'], // OUTER_1
  '50-46-54-64': [1, 'double'], // DBL_1
  '57-46-49-64': [2, 'single', 'inner'], // INNER_2
  '57-46-48-64': [2, 'triple'], // TRP_2
  '57-46-50-64': [2, 'single', 'outer'], // OUTER_2
  '56-46-50-64': [2, 'double'], // DBL_2
  '55-46-49-64': [3, 'single', 'inner'], // INNER_3
  '55-46-48-64': [3, 'triple'], // TRP_3
  '55-46-50-64': [3, 'single', 'outer'], // OUTER_3
  '56-46-52-64': [3, 'double'], // DBL_3
  '48-46-49-64': [4, 'single', 'inner'], // INNER_4
  '48-46-51-64': [4, 'triple'], // TRP_4
  '48-46-53-64': [4, 'single', 'outer'], // OUTER_4
  '48-46-54-64': [4, 'double'], // DBL_4
  '53-46-49-64': [5, 'single', 'inner'], // INNER_5
  '53-46-50-64': [5, 'triple'], // TRP_5
  '53-46-52-64': [5, 'single', 'outer'], // OUTER_5
  '52-46-54-64': [5, 'double'], // DBL_5
  '49-46-48-64': [6, 'single', 'inner'], // INNER_6
  '49-46-49-64': [6, 'triple'], // TRP_6
  '49-46-51-64': [6, 'single', 'outer'], // OUTER_6
  '52-46-52-64': [6, 'double'], // DBL_6
  '49-49-46-49-64': [7, 'single', 'inner'], // INNER_7
  '49-49-46-50-64': [7, 'triple'], // TRP_7
  '49-49-46-52-64': [7, 'single', 'outer'], // OUTER_7
  '56-46-54-64': [7, 'double'], // DBL_7
  '54-46-50-64': [8, 'single', 'inner'], // INNER_8
  '54-46-52-64': [8, 'triple'], // TRP_8
  '54-46-53-64': [8, 'single', 'outer'], // OUTER_8
  '54-46-54-64': [8, 'double'], // DBL_8
  '57-46-51-64': [9, 'single', 'inner'], // INNER_9
  '57-46-52-64': [9, 'triple'], // TRP_9
  '57-46-53-64': [9, 'single', 'outer'], // OUTER_9
  '57-46-54-64': [9, 'double'], // DBL_9
  '50-46-48-64': [10, 'single', 'inner'], // INNER_10
  '50-46-49-64': [10, 'triple'], // TRP_10
  '50-46-50-64': [10, 'single', 'outer'], // OUTER_10
  '52-46-51-64': [10, 'double'], // DBL_10
  '55-46-51-64': [11, 'single', 'inner'], // INNER_11
  '55-46-52-64': [11, 'triple'], // TRP_11
  '55-46-53-64': [11, 'single', 'outer'], // OUTER_11
  '55-46-54-64': [11, 'double'], // DBL_11
  '53-46-48-64': [12, 'single', 'inner'], // INNER_12
  '53-46-51-64': [12, 'triple'], // TRP_12
  '53-46-53-64': [12, 'single', 'outer'], // OUTER_12
  '53-46-54-64': [12, 'double'], // DBL_12
  '48-46-48-64': [13, 'single', 'inner'], // INNER_13
  '48-46-50-64': [13, 'triple'], // TRP_13
  '48-46-52-64': [13, 'single', 'outer'], // OUTER_13
  '52-46-53-64': [13, 'double'], // DBL_13
  '49-48-46-51-64': [14, 'single', 'inner'], // INNER_14
  '49-48-46-52-64': [14, 'triple'], // TRP_14
  '49-48-46-53-64': [14, 'single', 'outer'], // OUTER_14
  '49-48-46-54-64': [14, 'double'], // DBL_14
  '51-46-48-64': [15, 'single', 'inner'], // INNER_15
  '51-46-49-64': [15, 'triple'], // TRP_15
  '51-46-50-64': [15, 'single', 'outer'], // OUTER_15
  '52-46-50-64': [15, 'double'], // DBL_15
  '49-49-46-48-64': [16, 'single', 'inner'], // INNER_16
  '49-49-46-51-64': [16, 'triple'], // TRP_16
  '49-49-46-53-64': [16, 'single', 'outer'], // OUTER_16
  '49-49-46-54-64': [16, 'double'], // DBL_16
  '49-48-46-49-64': [17, 'single', 'inner'], // INNER_17
  '49-48-46-48-64': [17, 'triple'], // TRP_17
  '49-48-46-50-64': [17, 'single', 'outer'], // OUTER_17
  '56-46-51-64': [17, 'double'], // DBL_17
  '49-46-50-64': [18, 'single', 'inner'], // INNER_18
  '49-46-52-64': [18, 'triple'], // TRP_18
  '49-46-53-64': [18, 'single', 'outer'], // OUTER_18
  '49-46-54-64': [18, 'double'], // DBL_18
  '54-46-49-64': [19, 'single', 'inner'], // INNER_19
  '54-46-48-64': [19, 'triple'], // TRP_19
  '54-46-51-64': [19, 'single', 'outer'], // OUTER_19
  '56-46-53-64': [19, 'double'], // DBL_19
  '51-46-51-64': [20, 'single', 'inner'], // INNER_20
  '51-46-52-64': [20, 'triple'], // TRP_20
  '51-46-53-64': [20, 'single', 'outer'], // OUTER_20
  '51-46-54-64': [20, 'double'], // DBL_20
  '56-46-48-64': [25, 'single'], // BULL
  '52-46-48-64': [25, 'double'], // DBL_BULL
  '66-84-78-64': 'reset', // RESET_BUTTON
};

/** @param {ArrayLike<number>} bytes notify value -> the "-" joined key of the signal table */
export const rawKey = (bytes) => Array.from(bytes).join('-');

/**
 * Decode one signal by its raw key.
 * @param {string} raw
 * @returns {{ kind: 'hit', section: number, segType: 'single' | 'double' | 'triple', ring?: Ring } | { kind: 'reset' } | null}
 */
export function decodeRaw(raw) {
  const entry = Object.prototype.hasOwnProperty.call(SEGMENT_MAP, raw) ? SEGMENT_MAP[raw] : undefined;
  if (!entry) return null;
  if (entry === 'reset') return { kind: 'reset' };
  const [section, segType, ring] = entry;
  return ring ? { kind: 'hit', section, segType, ring } : { kind: 'hit', section, segType };
}

/**
 * Decode one notify value from the board.
 * @param {ArrayLike<number>} bytes
 */
export function decodeGranboard(bytes) {
  return decodeRaw(rawKey(bytes));
}

/**
 * What the board test screen says about one signal.
 * @param {string} raw raw key, e.g. "51-46-52-64"
 * @param {{ section?: number, segType?: string } | null} [fallback] a hit the bridge decoded, for a raw the page doesn't know
 * @returns {{ raw: string, kind: 'hit' | 'reset' | 'unknown', label: string, key: string | null }}
 */
export function describeSignal(raw, fallback = null) {
  const ev = decodeRaw(raw) ?? (fallback && validHit(fallback.section, fallback.segType)
    ? { kind: /** @type {'hit'} */ ('hit'), section: /** @type {number} */ (fallback.section), segType: /** @type {'single' | 'double' | 'triple'} */ (fallback.segType) }
    : null);
  if (!ev) return { raw, kind: 'unknown', label: '不認識的訊號', key: null };
  if (ev.kind === 'reset') return { raw, kind: 'reset', label: 'RESET 鍵', key: null };
  const ring = 'ring' in ev ? ev.ring : undefined;
  return { raw, kind: 'hit', label: segmentLabel(ev.section, ev.segType, ring), key: segmentKey(ev.section, ev.segType, ring) };
}

/** A hit decoded elsewhere (the Pi bridge) is only trusted if it is a real area of the board. @param {unknown} section @param {unknown} segType */
function validHit(section, segType) {
  if (typeof section !== 'number' || !Number.isInteger(section)) return false;
  if (section === 25) return segType === 'single' || segType === 'double';
  return section >= 1 && section <= 20 && (segType === 'single' || segType === 'double' || segType === 'triple');
}

/**
 * One area of the board as a stable key (same as the drawn board's data-key).
 * @param {number} section @param {string} segType @param {Ring} [ring]
 */
export function segmentKey(section, segType, ring) {
  return ring ? `${section}-${segType}-${ring}` : `${section}-${segType}`;
}

/** @param {number} section @param {string} segType @param {Ring} [ring] */
export function segmentLabel(section, segType, ring) {
  if (section === 25) return segType === 'double' ? 'DBULL（50）' : 'BULL（25）';
  if (segType === 'triple') return `三倍 ${section}（T${section}）`;
  if (segType === 'double') return `雙倍 ${section}（D${section}）`;
  if (ring === 'inner') return `內圈單倍 ${section}`;
  if (ring === 'outer') return `外圈單倍 ${section}`;
  return `單倍 ${section}`;
}

/** Every area the board can report: 20 numbers x inner / outer single, double, triple, plus BULL and DBULL. */
export const ALL_SEGMENT_KEYS = Object.values(SEGMENT_MAP)
  .flatMap((e) => (e === 'reset' ? [] : [segmentKey(e[0], e[1], e[2])]));

/** Web Bluetooth exists here (Chrome / Edge on desktop or Android, over https or localhost). */
export function bluetoothSupported() {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator && window.isSecureContext;
}

/**
 * @typedef {object} BoardHandlers
 * @property {(ev: NonNullable<ReturnType<typeof decodeGranboard>>) => void} onEvent
 * @property {(connected: boolean) => void} onConnection
 * @property {(raw: string) => void} [onSignal] every notify, known or not (board test screen)
 */

/**
 * Open the browser's device picker and keep the board connected (reconnects on drop).
 * Must be called from a user gesture (a click).
 * @param {BoardHandlers} handlers
 * @returns {Promise<{ name: string, disconnect: () => void }>}
 */
export async function connectGranboard(handlers) {
  /** @type {any} */
  const bt = /** @type {any} */ (navigator).bluetooth;
  const device = await bt.requestDevice({ filters: [{ services: [GRANBOARD_SERVICE] }] });
  let stopped = false;
  let retry = 0;

  async function open() {
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(GRANBOARD_SERVICE);
    const chars = await service.getCharacteristics();
    const notify = chars.find((/** @type {any} */ c) => c.properties.notify);
    if (!notify) throw new Error('鏢板沒有提供命中通知');
    notify.addEventListener('characteristicvaluechanged', () => {
      const value = notify.value;
      if (!value) return;
      const raw = rawKey(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
      if (handlers.onSignal) handlers.onSignal(raw);
      const ev = decodeRaw(raw);
      if (ev) handlers.onEvent(ev);
    });
    await notify.startNotifications();
    retry = 0;
    handlers.onConnection(true);
  }

  async function reconnect() {
    while (!stopped && !device.gatt.connected) {
      await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** retry, 10_000)));
      retry++;
      try { await open(); } catch { /* keep trying */ }
    }
  }

  device.addEventListener('gattserverdisconnected', () => {
    if (stopped) return;
    handlers.onConnection(false);
    reconnect();
  });

  await open();
  return {
    name: device.name || 'GranBoard',
    disconnect() {
      stopped = true;
      if (device.gatt.connected) device.gatt.disconnect();
      handlers.onConnection(false);
    },
  };
}
