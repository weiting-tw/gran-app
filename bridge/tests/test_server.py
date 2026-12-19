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
        async with websockets.connect(uri) as ws:
            await _first_json(ws)  # board state
            await ws.send(json.dumps({"type": "inject", "shortName": "T20"}))
            await ws.send(json.dumps({"type": "history"}))  # always answered
            return await _first_json(ws)

    async def real(uri):
        assert (await try_inject(uri))["type"] == "history"  # no hit came before it

    async def simulated(uri):
        ev = await try_inject(uri)
        assert ev["type"] == "hit" and ev["shortName"] == "T20"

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
