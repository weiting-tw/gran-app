import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBridgeClient, PING_MS, SILENT_LIMIT_MS, MAX_RETRY_MS } from '../web/board/bridge-client.js';

/** A WebSocket stand-in the test drives by hand. */
class FakeSocket {
  /** @type {FakeSocket[]} */
  static all = [];
  /** @param {string} url */
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    /** @type {string[]} */
    this.sent = [];
    this.closed = false;
    /** @type {any} */ this.onopen = null;
    /** @type {any} */ this.onmessage = null;
    /** @type {any} */ this.onclose = null;
    /** @type {any} */ this.onerror = null;
    FakeSocket.all.push(this);
  }
  open() { this.readyState = 1; this.onopen?.(); }
  /** @param {string} data */
  receive(data) { this.onmessage?.({ data }); }
  /** @param {string} data */
  send(data) { this.sent.push(data); }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3;
    this.onclose?.();
  }
}

/** Timers and a clock the test moves forward by hand. */
function fakeTime() {
  let t = 0;
  let nextId = 1;
  /** @type {Map<number, { at: number, fn: () => void, every?: number }>} */
  const jobs = new Map();
  const timers = {
    setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) => { jobs.set(nextId, { at: t + ms, fn }); return nextId++; },
    setInterval: (/** @type {() => void} */ fn, /** @type {number} */ ms) => { jobs.set(nextId, { at: t + ms, fn, every: ms }); return nextId++; },
    clearInterval: (/** @type {number} */ id) => { jobs.delete(id); },
  };
  /** @param {number} ms */
  const advance = (ms) => {
    const end = t + ms;
    for (;;) {
      const due = [...jobs.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, job] = due;
      t = job.at;
      if (job.every) job.at += job.every; else jobs.delete(id);
      job.fn();
    }
    t = end;
  };
  return { timers: /** @type {any} */ (timers), now: () => t, advance, pending: () => jobs.size };
}

function setup() {
  FakeSocket.all = [];
  const time = fakeTime();
  const log = /** @type {string[]} */ ([]);
  const client = createBridgeClient({
    url: 'ws://pi:8765',
    WebSocketImpl: /** @type {any} */ (FakeSocket),
    now: time.now,
    timers: time.timers,
    onOpen: () => log.push('open'),
    onMessage: (ev) => log.push('msg:' + ev.type),
    onClose: () => log.push('close'),
  });
  const sock = () => FakeSocket.all[FakeSocket.all.length - 1];
  return { client, time, log, sock };
}

test('connects at once, passes JSON messages on and skips garbage', () => {
  const { log, sock } = setup();
  assert.equal(FakeSocket.all.length, 1);
  assert.equal(sock().url, 'ws://pi:8765');
  sock().open();
  sock().receive('{"type":"hit"}');
  sock().receive('not json');
  assert.deepEqual(log, ['open', 'msg:hit']);
});

test('send only goes out while the link is open', () => {
  const { client, sock } = setup();
  client.send({ type: 'history' });
  assert.deepEqual(sock().sent, []);
  sock().open();
  client.send({ type: 'history' });
  assert.deepEqual(sock().sent, ['{"type":"history"}']);
});

test('reconnects with doubling backoff up to the cap, and resets it once a link opens', () => {
  const { time, log, sock } = setup();
  const waits = [];
  for (let i = 0; i < 6; i++) {
    const before = FakeSocket.all.length;
    sock().close();
    let waited = 0;
    while (FakeSocket.all.length === before) { time.advance(1000); waited += 1000; }
    waits.push(waited);
  }
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, MAX_RETRY_MS, MAX_RETRY_MS]);
  sock().open();
  sock().close();
  time.advance(1000);
  assert.equal(FakeSocket.all.length, 8); // back to a 1 s wait
  assert.equal(log.filter((l) => l === 'close').length, 7);
});

test('pings while open and drops a link that has gone silent', () => {
  const { time, log, sock } = setup();
  sock().open();
  time.advance(PING_MS);
  assert.deepEqual(sock().sent, ['{"type":"ping"}']);
  sock().receive('{"type":"pong"}'); // heard from: stays up
  time.advance(SILENT_LIMIT_MS);
  assert.equal(sock().closed, false);
  time.advance(PING_MS * 2); // nothing heard for longer than the limit
  assert.equal(FakeSocket.all[0].closed, true);
  assert.deepEqual(log, ['open', 'msg:pong', 'close']);
});

test('close() stops for good: no callback, no reconnect, no heartbeat left running', () => {
  const { client, time, log, sock } = setup();
  sock().open();
  client.close();
  assert.equal(sock().closed, true);
  time.advance(60_000);
  assert.equal(FakeSocket.all.length, 1);
  assert.deepEqual(log, ['open']);
  assert.equal(time.pending(), 0);
});

test('close() during a backoff wait cancels the pending reconnect', () => {
  const { client, time, sock } = setup();
  sock().close();
  client.close();
  time.advance(60_000);
  assert.equal(FakeSocket.all.length, 1);
});
