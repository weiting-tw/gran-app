import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CONNECTION_KEY, loadConnection, saveConnection, validBridgeUrl, mixedContentBlocked, defaultBridgeUrl, isBoardSegment,
} from '../web/board/connection.js';
import { SEGMENT_MAP, decodeGranboard, describeSignal, ALL_SEGMENT_KEYS } from '../web/board/granboard.js';

/** @param {Record<string, string>} [init] */
function memStore(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    /** @param {string} k */ getItem: (k) => (m.has(k) ? /** @type {string} */ (m.get(k)) : null),
    /** @param {string} k @param {string} v */ setItem: (k, v) => { m.set(k, v); },
  };
}
/** @param {string} href */
const at = (href) => { const u = new URL(href); return { protocol: u.protocol, hostname: u.hostname, search: u.search }; };

test('Pi kiosk on localhost defaults to its own bridge', () => {
  assert.deepEqual(loadConnection(memStore(), at('http://localhost:8000/'), false),
    { mode: 'bridge', bridgeUrl: 'ws://localhost:8765' });
});

test('a hosted page defaults to Bluetooth when the browser has it, else sim', () => {
  const pages = at('https://weiting-tw.github.io/gran-app/');
  assert.equal(loadConnection(memStore(), pages, true).mode, 'bluetooth');
  assert.equal(loadConnection(memStore(), pages, false).mode, 'sim');
});

test('saved choice is kept; ?bridge= and ?mode= win over it', () => {
  const store = memStore();
  saveConnection(store, { mode: 'bridge', bridgeUrl: 'ws://192.168.1.20:8765' });
  const lan = at('http://192.168.1.20:8000/');
  assert.deepEqual(loadConnection(store, lan, true), { mode: 'bridge', bridgeUrl: 'ws://192.168.1.20:8765' });
  assert.deepEqual(loadConnection(store, at('http://x/?bridge=wss://pi.local:9000'), true),
    { mode: 'bridge', bridgeUrl: 'wss://pi.local:9000' });
  assert.equal(loadConnection(store, at('http://x/?mode=sim'), true).mode, 'sim');
});

test('bad saved data or query values fall back safely', () => {
  const store = memStore({ [CONNECTION_KEY]: '{"mode":"evil","bridgeUrl":"javascript:alert(1)"}' });
  assert.equal(loadConnection(store, at('http://localhost/?bridge=http://x&mode=nope'), true).mode, 'bridge');
  const broken = memStore({ [CONNECTION_KEY]: '{not json' });
  assert.equal(loadConnection(broken, at('https://a.b/'), false).mode, 'sim');
  const badUrl = memStore({ [CONNECTION_KEY]: '{"mode":"bridge","bridgeUrl":"http://x"}' });
  assert.equal(loadConnection(badUrl, at('http://pi:8000/'), false).bridgeUrl, defaultBridgeUrl(at('http://pi:8000/')));
});

test('bridge URLs must be ws/wss without credentials', () => {
  assert.ok(validBridgeUrl('ws://192.168.1.20:8765'));
  assert.ok(validBridgeUrl('wss://pi.example:443/ws'));
  for (const bad of ['http://x', 'javascript:alert(1)', 'ws://user:pw@x', '', 'ws://', 42, null]) {
    assert.equal(validBridgeUrl(bad), false, String(bad));
  }
});

test('https pages cannot reach a plain ws:// bridge on another host, localhost is fine', () => {
  assert.equal(mixedContentBlocked('https:', 'ws://192.168.1.20:8765'), true);
  assert.equal(mixedContentBlocked('https:', 'ws://localhost:8765'), false);
  assert.equal(mixedContentBlocked('https:', 'wss://pi.example/ws'), false);
  assert.equal(mixedContentBlocked('http:', 'ws://192.168.1.20:8765'), false);
});

test('Bluetooth signal table matches the Python bridge table exactly', () => {
  const py = readFileSync(new URL('../bridge/segments.py', import.meta.url), 'utf8');
  /** @type {Record<string, unknown>} */
  const fromPy = {};
  for (const m of py.matchAll(/"([\d-]+)": \('(\w+)', (\d+), '(\w+)'/g)) {
    const ring = m[2].startsWith('INNER_') ? 'inner' : m[2].startsWith('OUTER_') ? 'outer' : null;
    fromPy[m[1]] = m[4] === 'reset' ? 'reset' : ring ? [Number(m[3]), m[4], ring] : [Number(m[3]), m[4]];
  }
  assert.equal(Object.keys(fromPy).length, 83);
  assert.deepEqual(SEGMENT_MAP, fromPy);
});

test('decodeGranboard turns notify bytes into hits and the RESET key', () => {
  const bytes = (/** @type {string} */ s) => [...s].map((c) => c.charCodeAt(0));
  assert.deepEqual(decodeGranboard(bytes('3.4@')), { kind: 'hit', section: 20, segType: 'triple' });
  assert.deepEqual(decodeGranboard(bytes('4.0@')), { kind: 'hit', section: 25, segType: 'double' });
  assert.deepEqual(decodeGranboard(bytes('BTN@')), { kind: 'reset' });
  assert.equal(decodeGranboard(bytes('9.9@')), null);
  assert.equal(decodeGranboard([]), null);
});

test('board test screen: every signal is named, inner and outer singles apart, unknown ones keep their raw value', () => {
  assert.equal(ALL_SEGMENT_KEYS.length, 82, '20 numbers x 4 areas + BULL + DBULL');
  assert.equal(new Set(ALL_SEGMENT_KEYS).size, 82, 'every area has its own key');
  assert.deepEqual(describeSignal('51-46-52-64'), { raw: '51-46-52-64', kind: 'hit', label: '三倍 20（T20）', key: '20-triple' });
  assert.equal(describeSignal('50-46-51-64').label, '內圈單倍 1');
  assert.equal(describeSignal('50-46-53-64').label, '外圈單倍 1');
  assert.notEqual(describeSignal('50-46-51-64').key, describeSignal('50-46-53-64').key);
  assert.equal(describeSignal('52-46-48-64').label, 'DBULL（50）');
  assert.equal(describeSignal('66-84-78-64').kind, 'reset');
  assert.deepEqual(describeSignal('9-9-9-9'), { raw: '9-9-9-9', kind: 'unknown', label: '不認識的訊號', key: null });
  assert.equal(describeSignal('__proto__').kind, 'unknown');
  // a hit the Pi bridge decoded but this page has no raw for: shown, but only if it is a real area
  assert.equal(describeSignal('', { section: 5, segType: 'double' }).label, '雙倍 5（D5）');
  assert.equal(describeSignal('', { section: 5, segType: '"]x' }).kind, 'unknown');
  assert.equal(describeSignal('', { section: 30, segType: 'single' }).kind, 'unknown');
});

test('isBoardSegment: only real segments from the wire', () => {
  assert.equal(isBoardSegment(20, 'triple'), true);
  assert.equal(isBoardSegment(1, 'single'), true);
  assert.equal(isBoardSegment(25, 'double'), true);
  assert.equal(isBoardSegment(25, 'triple'), false);
  assert.equal(isBoardSegment(0, 'single'), false);
  assert.equal(isBoardSegment(21, 'single'), false);
  assert.equal(isBoardSegment(2.5, 'single'), false);
  assert.equal(isBoardSegment('20', 'single'), false);
  assert.equal(isBoardSegment(20, 'miss'), false);
});
