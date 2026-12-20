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

Usage:
  python3 bridge.py                 # real board, auto-reconnect
  python3 bridge.py --simulate      # no board; stdin lines like T20 / BULL /
                                    # DBULL / D16 / 5 / RESET inject hits
"""
import argparse
import asyncio
import json
import re
import sys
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
DEFAULT_ORIGINS = ("http://localhost:8000", "http://127.0.0.1:8000")


def allowed_origins(extra) -> list:
    """Kiosk page origins, plus any the user adds; None = non-browser clients (no Origin header)."""
    return [*DEFAULT_ORIGINS, *(o.rstrip("/") for o in extra or []), None]


def now_ms() -> int:
    return int(time.time() * 1000)


async def broadcast(event: dict) -> None:
    if not clients:
        return
    msg = json.dumps(event)
    await asyncio.gather(*(c.send(msg) for c in list(clients)), return_exceptions=True)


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
        return {"type": "matchSaved", "id": saved} if saved else {"type": "matchRejected"}
    if msg.get("type") == "history":
        return {"type": "history", "records": stats.history(conn)}
    return None


async def ws_handler(ws) -> None:
    if len(clients) >= MAX_CLIENTS:
        await ws.close(1013, "too many clients")
        return
    clients.add(ws)
    try:
        await ws.send(json.dumps({"type": "board", "connected": board_connected}))
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            seg = inject_segment(msg) if allow_inject else None
            if seg:
                await broadcast(segment_event(seg, raw="inject"))
                continue
            reply = handle_request(msg, db)
            if reply is not None:
                await ws.send(json.dumps(reply, ensure_ascii=False))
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


async def ble_loop() -> None:
    """Scan/connect/subscribe forever, reconnecting on drop."""
    global board_connected
    from bleak import BleakClient, BleakScanner  # imported lazily for --simulate

    def on_notify(_char, data: bytearray) -> None:
        raw = "-".join(str(b) for b in data)
        seg = SEGMENT_MAPPING.get(raw)
        if seg is None:
            print(f"[bridge] unknown signal: {raw}", flush=True)
            spawn(broadcast({"type": "unknown", "raw": raw, "ts": now_ms()}))
            return
        event = segment_event(seg, raw=raw)
        print(f"[bridge] {event['shortName']} ({raw})", flush=True)
        spawn(broadcast(event))

    while True:
        try:
            print("[bridge] scanning for GranBoard...", flush=True)
            device = await BleakScanner.find_device_by_filter(
                lambda d, ad: SERVICE_UUID in [u.lower() for u in (ad.service_uuids or [])],
                timeout=20.0,
            )
            if device is None:
                print("[bridge] board not found, retry in 5s", flush=True)
                await asyncio.sleep(5)
                continue
            print(f"[bridge] connecting to {device.address} ({device.name})", flush=True)
            async with BleakClient(device) as client:
                service = client.services.get_service(SERVICE_UUID)
                if service is None:
                    raise RuntimeError("GranBoard service not found on device")
                notify_char = next(
                    (c for c in service.characteristics if "notify" in c.properties), None)
                if notify_char is None:
                    raise RuntimeError("no notify characteristic")
                await client.start_notify(notify_char, on_notify)
                board_connected = True
                await broadcast({"type": "board", "connected": True})
                print("[bridge] connected, listening", flush=True)
                while client.is_connected:
                    await asyncio.sleep(1)
            print("[bridge] disconnected", flush=True)
        except Exception as exc:  # keep the kiosk alive no matter what BLE does
            print(f"[bridge] BLE error: {exc!r}, retry in 5s", flush=True)
        board_connected = False
        await broadcast({"type": "board", "connected": False})
        await asyncio.sleep(5)


async def stdin_loop() -> None:
    loop = asyncio.get_running_loop()
    print("[bridge] simulate mode: type T20 / D16 / 5 / BULL / DBULL / RESET", flush=True)
    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line:
            return
        seg = parse_short_name(line)
        if seg:
            await broadcast(segment_event(seg, raw="stdin"))
        elif line.strip():
            print(f"[bridge] cannot parse: {line.strip()!r}", flush=True)


def serve(host: str, port: int, extra_origins=()):
    """WebSocket server with the origin allowlist and message size cap applied."""
    return websockets.serve(ws_handler, host, port,
                            origins=allowed_origins(extra_origins), max_size=MAX_MESSAGE_BYTES)


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--simulate", action="store_true", help="no board; stdin injection")
    parser.add_argument("--host", default="127.0.0.1",
                        help="127.0.0.1 = kiosk on this Pi only; 0.0.0.0 = whole network")
    parser.add_argument("--allow-origin", action="append", default=[], metavar="URL",
                        help="extra page origin allowed to connect, e.g. http://192.168.1.20:8000")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", default="~/.local/share/granboard/stats.db", help="match history (SQLite)")
    args = parser.parse_args()

    global board_connected, db, allow_inject
    db = stats.open_db(args.db)
    if args.simulate:
        board_connected = True  # pretend board present so UI shows connected
        allow_inject = True

    async with serve(args.host, args.port, args.allow_origin):
        print(f"[bridge] WebSocket on ws://{args.host}:{args.port}", flush=True)
        await (stdin_loop() if args.simulate else ble_loop())


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
