#!/usr/bin/env python3
"""GranBoard BLE -> WebSocket bridge (Raspberry Pi 3B friendly).

Scans for the GranBoard BLE service, subscribes to notifications, parses
segment hits with the mapping ported from sobassy/gran-app (MIT), and pushes
JSON events to WebSocket clients:

  {"type":"hit","segment":"TRP_20","section":20,"segType":"triple",
   "value":60,"shortName":"T20","raw":"51-46-52-64","ts":...}
  {"type":"changePlayer","segment":"RESET_BUTTON",...}   board RESET key
  {"type":"board","connected":true/false}                 connection state
  {"type":"unknown","raw":"..."}                          unmapped signal

In --simulate mode clients may inject fake hits: send {"type":"inject",
"section":20,"segType":"triple"} or {"type":"inject","shortName":"T20"}.
With a real board, inject is refused so nobody on the network can fake hits.

Security: listens on 127.0.0.1 by default (the kiosk runs on the same Pi)
and only accepts browser connections from the kiosk page's origin. Use
--host 0.0.0.0 plus --allow-origin http://<pi-ip>:8000 to let other devices in.

Match history (SQLite, see stats.py):
  {"type":"saveMatch","match":{...}}  -> {"type":"matchSaved","id":"..."}
  {"type":"history"}                  -> {"type":"history","records":[...]}
  {"type":"ping"}                     -> {"type":"pong"}   page heartbeat
A message that can't be handled (bad record, binary frame, unparsable or too
deeply nested JSON, rate limit hit) gets {"type":"matchRejected","reason":...}
and the connection stays open, so later valid records still sync.

Usage:
  python3 bridge.py                 # real board, auto-reconnect
  python3 bridge.py --address AA:BB:CC:DD:EE:FF   # only this board (address is logged on connect)
  python3 bridge.py --simulate      # no board; stdin lines like T20 / BULL /
                                    # DBULL / D16 / 5 / RESET inject hits
"""
import argparse
import asyncio
import contextlib
import json
import re
import sys
import threading
import time

import websockets

import stats
from segments import SEGMENT_MAPPING

SERVICE_UUID = "442f1570-8a00-9a28-cbe1-e1d4212d53eb"

clients: set = set()
board_connected = False
db = None  # sqlite3 connection, opened in main()
allow_inject = False  # only in --simulate

MAX_CLIENTS = 16
MAX_MESSAGE_BYTES = 64 * 1024
# Per-connection token bucket. The burst covers a kiosk resending its whole
# unsynced local backlog (web/stats.js keeps up to 500 matches) on reconnect.
RATE_BURST = 600
RATE_PER_SEC = 20.0
DEFAULT_ORIGINS = ("http://localhost:8000", "http://127.0.0.1:8000")

# BLE: BlueZ can hang in connect/subscribe without ever failing, so the whole
# step has a deadline; then the loop retries (and logs) instead of sitting there.
CONNECT_TIMEOUT = 15.0
DISCONNECT_TIMEOUT = 5.0
SCAN_TIMEOUT = 20.0
RETRY_DELAY = 5.0
# Broadcasts: one queue, one sender, so hits reach every client in order and a
# client that stops reading is dropped instead of piling up tasks.
SEND_TIMEOUT = 2.0
OUTBOX_SIZE = 1000
# Unmapped BLE signals: at most a few per second are logged/broadcast.
UNKNOWN_BURST = 5
UNKNOWN_PER_SEC = 1.0


def allowed_origins(extra) -> list:
    """Kiosk page origins, plus any the user adds; None = non-browser clients (no Origin header)."""
    return [*DEFAULT_ORIGINS, *(o.rstrip("/") for o in extra or []), None]


def now_ms() -> int:
    return int(time.time() * 1000)


_outbox: asyncio.Queue | None = None  # created by serve(), drained by broadcaster()


def broadcast(event: dict) -> None:
    """Queue an event for every connected client; returns at once (safe from BLE callbacks)."""
    if _outbox is None or not clients:
        return
    try:
        _outbox.put_nowait(json.dumps(event))
    except asyncio.QueueFull:
        print("[bridge] broadcast queue full, event dropped", flush=True)


async def _send_or_drop(ws, msg: str) -> None:
    try:
        await asyncio.wait_for(ws.send(msg), SEND_TIMEOUT)
    except websockets.ConnectionClosed:
        clients.discard(ws)
    except Exception as exc:  # TimeoutError: the client stopped reading
        clients.discard(ws)
        print(f"[bridge] dropping client {getattr(ws, 'remote_address', '?')}: {exc!r}", flush=True)
        spawn(ws.close(1008, "too slow"))


async def broadcaster() -> None:
    """The single sender: one event at a time, to all clients at once, each with a deadline."""
    while True:
        msg = await _outbox.get()
        targets = list(clients)
        if targets:
            await asyncio.gather(*(_send_or_drop(ws, msg) for ws in targets))


def segment_event(seg: tuple, raw: str = "") -> dict:
    name, section, seg_type, value, short = seg
    if name == "RESET_BUTTON":
        return {"type": "changePlayer", "segment": name, "section": 0,
                "segType": "reset", "value": 0, "shortName": "RESET",
                "raw": raw, "ts": now_ms()}
    return {"type": "hit", "segment": name, "section": section,
            "segType": seg_type, "value": value, "shortName": short,
            "raw": raw, "ts": now_ms()}


def parse_short_name(text: str):
    """'T20' / 'D16' / '5' / 'BULL' / 'DBULL' / 'RESET' -> segment tuple."""
    text = text.strip().upper()
    if text in ("RESET", "RST"):
        return ("RESET_BUTTON", 0, "reset", 0, "RESET")
    if text == "BULL":
        return ("BULL", 25, "single", 25, "BULL")
    if text in ("DBULL", "D-BULL"):
        return ("DBL_BULL", 25, "double", 50, "DBULL")
    m = re.fullmatch(r"([TD]?)(\d{1,2})", text)
    if not m:
        return None
    prefix, num = m.group(1), int(m.group(2))
    if not 1 <= num <= 20:
        return None
    seg_type = {"T": "triple", "D": "double", "": "single"}[prefix]
    mult = {"triple": 3, "double": 2, "single": 1}[seg_type]
    name = {"triple": "TRP", "double": "DBL", "single": "OUTER"}[seg_type] + f"_{num}"
    return (name, num, seg_type, num * mult, prefix + str(num))


def inject_segment(msg):
    """Client inject message -> segment tuple, or None if it isn't a valid inject.

    Never raises: a malformed message from one client must not drop its connection.
    """
    if not isinstance(msg, dict) or msg.get("type") != "inject":
        return None
    if msg.get("shortName"):
        return parse_short_name(str(msg["shortName"]))
    section = msg.get("section")
    if isinstance(section, bool) or not isinstance(section, (int, str)):
        return None
    try:
        section = int(section)
    except ValueError:
        return None
    seg_type = msg.get("segType", "single")
    prefix = "T" if seg_type == "triple" else "D" if seg_type == "double" else ""
    return parse_short_name(prefix + ("BULL" if section == 25 else str(section)))


def handle_request(msg, conn):
    """Answer a client request that needs a reply (match history); None otherwise."""
    if not isinstance(msg, dict) or conn is None:
        return None
    if msg.get("type") == "saveMatch":
        saved = stats.save_match(conn, msg.get("match"))
        return {"type": "matchSaved", "id": saved} if saved else rejected("invalid", msg)
    if msg.get("type") == "history":
        return {"type": "history", "records": stats.history(conn)}
    return None


def rejected(reason: str, msg=None) -> dict:
    """matchRejected reply; carries the match id when there is one so the page can tell which."""
    reply = {"type": "matchRejected", "reason": reason}
    match = msg.get("match") if isinstance(msg, dict) else None
    if isinstance(match, dict) and stats._short_str(match.get("id"), 128):
        reply["id"] = match["id"]
    return reply


def encode(event: dict) -> str:
    """JSON for the wire; never emits NaN/Infinity (browsers can't parse them)."""
    return json.dumps(event, ensure_ascii=False, allow_nan=False)


_db_lock = threading.Lock()


def _db_request(msg):
    """Runs in a worker thread so SQLite and big history replies don't stall BLE forwarding."""
    with _db_lock:
        reply = handle_request(msg, db)
        return None if reply is None else encode(reply)


class RateLimiter:
    """Token bucket: `burst` messages at once, refilled at `per_sec`."""

    def __init__(self, burst: float, per_sec: float, clock=time.monotonic):
        self.burst, self.per_sec, self.clock = burst, per_sec, clock
        self.tokens, self.last = float(burst), clock()

    def allow(self) -> bool:
        now = self.clock()
        self.tokens = min(self.burst, self.tokens + (now - self.last) * self.per_sec)
        self.last = now
        if self.tokens < 1:
            return False
        self.tokens -= 1
        return True


async def handle_message(ws, raw, limiter: RateLimiter) -> None:
    """One client message. Problems are answered with matchRejected, never by dropping the link."""
    if not limiter.allow():
        await ws.send(encode(rejected("rateLimited")))
        return
    if not isinstance(raw, str):
        await ws.send(encode(rejected("binary")))
        return
    try:
        msg = json.loads(raw)
    except (ValueError, RecursionError):  # RecursionError: deeply nested [[[[...]]]]
        await ws.send(encode(rejected("badJson")))
        return
    if isinstance(msg, dict) and msg.get("type") == "ping":  # page heartbeat: proves the link is alive
        await ws.send(encode({"type": "pong"}))
        return
    seg = inject_segment(msg) if allow_inject else None
    if seg:
        broadcast(segment_event(seg, raw="inject"))
        return
    reply = await asyncio.to_thread(_db_request, msg)
    if reply is not None:
        await ws.send(reply)


async def ws_handler(ws) -> None:
    if len(clients) >= MAX_CLIENTS:
        await ws.close(1013, "too many clients")
        return
    clients.add(ws)
    limiter = RateLimiter(RATE_BURST, RATE_PER_SEC)
    try:
        await ws.send(json.dumps({"type": "board", "connected": board_connected}))
        async for raw in ws:
            try:
                await handle_message(ws, raw, limiter)
            except websockets.ConnectionClosed:
                raise
            except Exception as exc:  # one bad message must not cost the client its connection
                print(f"[bridge] message error: {exc!r}", flush=True)
                await ws.send(encode(rejected("error")))
    except websockets.ConnectionClosed:
        pass
    finally:
        clients.discard(ws)


_background: set = set()


def spawn(coro) -> None:
    """Schedule a coroutine and keep a reference so it isn't garbage-collected mid-flight."""
    task = asyncio.ensure_future(coro)
    _background.add(task)
    task.add_done_callback(_background.discard)


def notify_handler(unknown_limiter: RateLimiter):
    """BLE notification callback: map the raw bytes to a hit and queue it."""
    suppressed = 0

    def on_notify(_char, data: bytearray) -> None:
        nonlocal suppressed
        raw = "-".join(str(b) for b in data)
        seg = SEGMENT_MAPPING.get(raw)
        if seg is None:
            if not unknown_limiter.allow():
                suppressed += 1
                return
            more = f" (+{suppressed} more suppressed)" if suppressed else ""
            suppressed = 0
            print(f"[bridge] unknown signal: {raw}{more}", flush=True)
            broadcast({"type": "unknown", "raw": raw, "ts": now_ms()})
            return
        event = segment_event(seg, raw=raw)
        print(f"[bridge] {event['shortName']} ({raw})", flush=True)
        broadcast(event)

    return on_notify


def board_filter(address: str | None):
    """Scanner filter: advertises the GranBoard service (and is the one board asked for)."""
    want = address.lower() if address else None

    def match(device, adv) -> bool:
        if SERVICE_UUID not in [u.lower() for u in (adv.service_uuids or [])]:
            return False
        return want is None or (device.address or "").lower() == want

    return match


async def _subscribe(client, on_notify):
    await client.connect()
    service = client.services.get_service(SERVICE_UUID)
    if service is None:
        raise RuntimeError("GranBoard service not found on device")
    notify_char = next((c for c in service.characteristics if "notify" in c.properties), None)
    if notify_char is None:
        raise RuntimeError("no notify characteristic")
    await client.start_notify(notify_char, on_notify)
    return notify_char


async def board_session(scanner_cls, client_cls, address: str | None, on_notify) -> bool:
    """Find, connect, listen until the board drops. False if no board was found."""
    global board_connected
    print("[bridge] scanning for GranBoard" + (f" {address}" if address else "") + "...", flush=True)
    device = await scanner_cls.find_device_by_filter(board_filter(address), timeout=SCAN_TIMEOUT)
    if device is None:
        return False
    print(f"[bridge] connecting to {device.address} ({device.name})", flush=True)
    loop = asyncio.get_running_loop()
    dropped = asyncio.Event()
    client = client_cls(device, disconnected_callback=lambda _c: loop.call_soon_threadsafe(dropped.set))
    try:
        try:
            notify_char = await asyncio.wait_for(_subscribe(client, on_notify), CONNECT_TIMEOUT)
        except TimeoutError:
            raise TimeoutError(f"connect/subscribe took over {CONNECT_TIMEOUT:g}s") from None
        board_connected = True
        broadcast({"type": "board", "connected": True})
        print(f"[bridge] connected to {device.address} ({device.name}), listening on "
              f"{notify_char.uuid}; use --address {device.address} to always pick this board", flush=True)
        await dropped.wait()
        print(f"[bridge] {device.address} disconnected", flush=True)
        return True
    finally:
        with contextlib.suppress(Exception):
            await asyncio.wait_for(client.disconnect(), DISCONNECT_TIMEOUT)


async def ble_loop(address: str | None = None) -> None:
    """Scan/connect/subscribe forever, reconnecting on drop."""
    global board_connected
    from bleak import BleakClient, BleakScanner  # imported lazily for --simulate

    on_notify = notify_handler(RateLimiter(UNKNOWN_BURST, UNKNOWN_PER_SEC))
    while True:
        try:
            if not await board_session(BleakScanner, BleakClient, address, on_notify):
                print(f"[bridge] board not found, retry in {RETRY_DELAY:g}s", flush=True)
                await asyncio.sleep(RETRY_DELAY)
                continue
        except Exception as exc:  # keep the kiosk alive no matter what BLE does
            print(f"[bridge] BLE error: {exc!r}, retry in {RETRY_DELAY:g}s", flush=True)
        board_connected = False
        broadcast({"type": "board", "connected": False})
        await asyncio.sleep(RETRY_DELAY)


async def stdin_loop() -> None:
    loop = asyncio.get_running_loop()
    print("[bridge] simulate mode: type T20 / D16 / 5 / BULL / DBULL / RESET", flush=True)
    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line:
            return
        seg = parse_short_name(line)
        if seg:
            broadcast(segment_event(seg, raw="stdin"))
        elif line.strip():
            print(f"[bridge] cannot parse: {line.strip()!r}", flush=True)


@contextlib.asynccontextmanager
async def serve(host: str, port: int, extra_origins=()):
    """WebSocket server (origin allowlist, message size cap) plus its broadcast sender."""
    global _outbox
    _outbox = asyncio.Queue(OUTBOX_SIZE)
    sender = asyncio.ensure_future(broadcaster())
    try:
        async with websockets.serve(ws_handler, host, port, origins=allowed_origins(extra_origins),
                                    max_size=MAX_MESSAGE_BYTES) as server:
            yield server
    finally:
        sender.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await sender
        _outbox = None


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--simulate", action="store_true", help="no board; stdin injection")
    parser.add_argument("--host", default="127.0.0.1",
                        help="127.0.0.1 = kiosk on this Pi only; 0.0.0.0 = whole network")
    parser.add_argument("--allow-origin", action="append", default=[], metavar="URL",
                        help="extra page origin allowed to connect, e.g. http://192.168.1.20:8000")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--address", metavar="MAC",
                        help="only connect to the board with this BLE address (logged on connect)")
    parser.add_argument("--db", default="~/.local/share/granboard/stats.db", help="match history (SQLite)")
    args = parser.parse_args()

    global board_connected, db, allow_inject
    db = stats.open_db(args.db)
    purged = stats.purge_invalid(db)
    if purged:
        print(f"[bridge] removed {purged} invalid match record(s) from {args.db}", flush=True)
    if args.simulate:
        board_connected = True  # pretend board present so UI shows connected
        allow_inject = True

    async with serve(args.host, args.port, args.allow_origin):
        print(f"[bridge] WebSocket on ws://{args.host}:{args.port}", flush=True)
        await (stdin_loop() if args.simulate else ble_loop(args.address))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
