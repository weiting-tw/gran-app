"""End-to-end checks against a real WebSocket server on a free local port."""
import asyncio
import json

import pytest
import websockets

import bridge
import stats


async def _with_server(check, *, inject=False):
    bridge.db = stats.open_db(":memory:")
    bridge.allow_inject = inject
    try:
        async with bridge.serve("127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            await check(f"ws://127.0.0.1:{port}")
    finally:
        bridge.allow_inject = False
        bridge.db = None


async def _first_json(ws):
    return json.loads(await asyncio.wait_for(ws.recv(), 2))


def test_kiosk_origin_connects_and_gets_board_state():
    async def check(uri):
        async with websockets.connect(uri, origin="http://localhost:8000") as ws:
            assert (await _first_json(ws))["type"] == "board"
    asyncio.run(_with_server(check))


def test_other_websites_are_refused():
    async def check(uri):
        with pytest.raises(websockets.exceptions.InvalidStatus):
            async with websockets.connect(uri, origin="http://evil.example"):
                pass
    asyncio.run(_with_server(check))


def test_inject_ignored_with_a_real_board_and_works_in_simulation():
    async def try_inject(uri):
        """Everything the bridge sends back after an inject (hits go out through the
        broadcast queue, so they may arrive before or after the history reply)."""
        async with websockets.connect(uri) as ws:
            await _first_json(ws)  # board state
            await ws.send(json.dumps({"type": "inject", "shortName": "T20"}))
            await ws.send(json.dumps({"type": "history"}))  # always answered
            got = [await _first_json(ws)]
            while True:
                try:
                    got.append(json.loads(await asyncio.wait_for(ws.recv(), 0.3)))
                except TimeoutError:
                    return got

    async def real(uri):
        got = await try_inject(uri)
        assert [ev["type"] for ev in got] == ["history"]  # no hit at all

    async def simulated(uri):
        got = await try_inject(uri)
        hits = [ev for ev in got if ev["type"] == "hit"]
        assert len(hits) == 1 and hits[0]["shortName"] == "T20"
        assert any(ev["type"] == "history" for ev in got)

    asyncio.run(_with_server(real))
    asyncio.run(_with_server(simulated, inject=True))


def test_oversized_messages_close_the_connection():
    async def check(uri):
        async with websockets.connect(uri) as ws:
            await _first_json(ws)
            await ws.send("x" * (bridge.MAX_MESSAGE_BYTES + 1))
            with pytest.raises(websockets.ConnectionClosed):
                await asyncio.wait_for(ws.recv(), 2)
    asyncio.run(_with_server(check))


def _match(i, **over):
    rec = {"id": f"m-{i}", "game": "countup", "board": "countup-8", "title": "Count Up",
           "playedAt": 1_790_000_000_000 + i,
           "players": [{"name": "A", "rank": 1, "won": True, "score": 300, "label": "300"}]}
    rec.update(over)
    return rec


def _strict(text):
    def no_constants(name):
        raise ValueError(name)
    return json.loads(text, parse_constant=no_constants)


async def _save_then_history(ws, i):
    """A valid record still syncs: it's acked and history comes back as strict JSON."""
    await ws.send(json.dumps({"type": "saveMatch", "match": _match(i)}))
    assert await _first_json(ws) == {"type": "matchSaved", "id": f"m-{i}"}
    await ws.send(json.dumps({"type": "history"}))
    history = _strict(await asyncio.wait_for(ws.recv(), 2))
    assert f"m-{i}" in [r["id"] for r in history["records"]]


def _save_raw(**over):
    return json.dumps({"type": "saveMatch", "match": _match(0, **over)})  # json.dumps writes NaN as-is


POISON = {
    "huge playedAt": _save_raw(playedAt=10**30),
    "negative playedAt": _save_raw(playedAt=-5),
    "far-future playedAt": _save_raw(playedAt=4_000_000_000_000),
    "NaN score": _save_raw(players=[{"name": "A", "score": float("nan")}]),
    "Infinity score": _save_raw(players=[{"name": "A", "score": float("inf")}]),
    "nested JSON": "[" * 30000 + "]" * 30000,
    "binary": b'{"type":"history"}',
    "not JSON": "{oops",
}


@pytest.mark.parametrize("name", list(POISON))
def test_malicious_input_is_rejected_without_disconnecting(name):
    async def check(uri):
        async with websockets.connect(uri) as ws:
            await _first_json(ws)
            await ws.send(POISON[name])
            reply = await _first_json(ws)
            assert reply["type"] == "matchRejected" and reply["reason"]
            await _save_then_history(ws, 1)  # same connection still works
            await _save_then_history(ws, 2)
    asyncio.run(_with_server(check))


def test_poison_in_a_backlog_does_not_block_the_rest():
    """The page resends every unsynced match on reconnect; one bad one must not stop the others."""
    async def check(uri):
        async with websockets.connect(uri) as ws:
            await _first_json(ws)
            for raw in [json.dumps({"type": "saveMatch", "match": _match(1)}), POISON["huge playedAt"],
                        POISON["NaN score"], json.dumps({"type": "saveMatch", "match": _match(2)})]:
                await ws.send(raw)
            replies = [await _first_json(ws) for _ in range(4)]
            assert [r["type"] for r in replies] == ["matchSaved", "matchRejected", "matchRejected",
                                                    "matchSaved"]
            assert replies[1]["id"] == "m-0"
            await _save_then_history(ws, 3)
    asyncio.run(_with_server(check))


def test_unexpected_error_answers_and_keeps_the_connection(monkeypatch):
    calls = []

    def boom(msg, conn):
        calls.append(msg)
        if len(calls) == 1:
            raise RuntimeError("disk on fire")
        return real(msg, conn)

    real = bridge.handle_request
    monkeypatch.setattr(bridge, "handle_request", boom)

    async def check(uri):
        async with websockets.connect(uri) as ws:
            await _first_json(ws)
            await ws.send(json.dumps({"type": "history"}))
            assert await _first_json(ws) == {"type": "matchRejected", "reason": "error"}
            await _save_then_history(ws, 1)
    asyncio.run(_with_server(check))


def test_rate_limit_rejects_floods_but_keeps_the_connection(monkeypatch):
    monkeypatch.setattr(bridge, "RATE_BURST", 3)
    monkeypatch.setattr(bridge, "RATE_PER_SEC", 0.0001)

    async def check(uri):
        async with websockets.connect(uri) as ws:
            await _first_json(ws)
            for i in range(5):
                await ws.send(json.dumps({"type": "saveMatch", "match": _match(i)}))
            replies = [await _first_json(ws) for _ in range(5)]
            assert [r["type"] for r in replies[:3]] == ["matchSaved"] * 3
            assert replies[3] == replies[4] == {"type": "matchRejected", "reason": "rateLimited"}
            await ws.ping()  # still connected
    asyncio.run(_with_server(check))


def test_rate_limiter_refills():
    t = [0.0]
    limiter = bridge.RateLimiter(2, 1.0, clock=lambda: t[0])
    assert limiter.allow() and limiter.allow() and not limiter.allow()
    t[0] += 1.0
    assert limiter.allow() and not limiter.allow()
    t[0] += 100
    assert limiter.allow() and limiter.allow() and not limiter.allow()  # capped at burst


def test_ping_gets_a_pong_so_the_page_can_tell_the_link_is_alive():
    async def check(uri):
        async with websockets.connect(uri, origin="http://localhost:8000") as ws:
            await _first_json(ws)  # board state
            await ws.send(json.dumps({"type": "ping"}))
            assert (await _first_json(ws)) == {"type": "pong"}
    asyncio.run(_with_server(check))
