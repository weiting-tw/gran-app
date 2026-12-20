// WebSocket link to the Pi bridge (bridge/bridge.py): reconnects with backoff,
// pings, and closes a link that has gone silent (a half-open socket never fires
// onclose by itself). No DOM: the page decides what each message means.

export const PING_MS = 10_000;
export const SILENT_LIMIT_MS = 25_000; // no word from the bridge for this long: the link is dead
export const MAX_RETRY_MS = 15_000;
const OPEN = 1; // WebSocket.OPEN

/**
 * @typedef {object} BridgeClientOptions
 * @property {string} url
 * @property {() => void} [onOpen]               each time the link comes up
 * @property {(ev: any) => void} [onMessage]     every JSON message from the bridge
 * @property {() => void} [onClose]              each time the link drops (a retry follows)
 * @property {new (url: string) => WebSocket} [WebSocketImpl]
 * @property {() => number} [now]
 * @property {Pick<typeof globalThis, 'setTimeout' | 'setInterval' | 'clearInterval'>} [timers]
 */

/**
 * Connect now and keep reconnecting until close().
 * @param {BridgeClientOptions} opts
 */
export function createBridgeClient({
  url, onOpen, onMessage, onClose,
  WebSocketImpl = globalThis.WebSocket, now = Date.now, timers = globalThis,
}) {
  let stopped = false;
  let retry = 0;
  /** @type {WebSocket | null} */
  let ws = null;

  function connect() {
    if (stopped) return;
    const sock = new WebSocketImpl(url);
    ws = sock;
    let lastHeard = now();
    /** @type {any} */
    let heartbeat = null;
    sock.onopen = () => {
      retry = 0;
      lastHeard = now();
      heartbeat = timers.setInterval(() => {
        if (now() - lastHeard > SILENT_LIMIT_MS) return sock.close();
        if (sock.readyState === OPEN) sock.send(JSON.stringify({ type: 'ping' }));
      }, PING_MS);
      onOpen?.();
    };
    sock.onmessage = (msg) => {
      lastHeard = now();
      let ev;
      try { ev = JSON.parse(msg.data); } catch { return; }
      onMessage?.(ev);
    };
    sock.onclose = () => {
      timers.clearInterval(heartbeat);
      if (stopped) return;
      onClose?.();
      const wait = Math.min(1000 * 2 ** retry, MAX_RETRY_MS);
      retry++;
      timers.setTimeout(connect, wait);
    };
    sock.onerror = () => sock.close();
  }

  connect();
  return {
    /** Send if the link is up; otherwise drop it (callers resend on the next open). @param {object} msg */
    send(msg) {
      if (ws && ws.readyState === OPEN) ws.send(JSON.stringify(msg));
    },
    /** Stop for good: no more callbacks, no reconnect. */
    close() {
      stopped = true;
      const sock = ws;
      ws = null;
      sock?.close();
    },
  };
}
