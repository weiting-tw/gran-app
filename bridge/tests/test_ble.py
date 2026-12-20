"""BLE loop tests with a fake `bleak` module (no Bluetooth needed)."""
import asyncio
import json
import sys
import types

import pytest
import websockets

import bridge
from bridge import SERVICE_UUID
from segments import SEGMENT_MAPPING

T20_RAW = next(raw for raw, seg in SEGMENT_MAPPING.items() if seg[4] == "T20")
NOTIFY_UUID = "442f1571-8a00-9a28-cbe1-e1d4212d53eb"


class Device:
    def __init__(self, address, name="GRANBOARD", uuids=(SERVICE_UUID,)):
        self.address, self.name = address, name
        self.adv = types.SimpleNamespace(service_uuids=[u.upper() for u in uuids])


class Char:
    def __init__(self, uuid=NOTIFY_UUID, properties=("notify",)):
        self.uuid, self.properties = uuid, list(properties)


class FakeBleak:
    """Stands in for the bleak package. `boards` lists what each successive
    connection behaves like: chars on the service, or hang in connect."""

    def __init__(self, devices, boards):
        self.devices, self.boards = devices, list(boards)
        self.clients = []
        self.connected = asyncio.Queue()  # each client once it is subscribed
        fake = self

        class BleakScanner:
            @staticmethod
            async def find_device_by_filter(match, timeout=10.0):
                await asyncio.sleep(0)
                return next((d for d in fake.devices if match(d, d.adv)), None)

        class BleakClient:
            def __init__(self, device, disconnected_callback=None):
                self.device, self.on_disconnect = device, disconnected_callback
                self.board = fake.boards.pop(0) if fake.boards else {"chars": [Char()]}
                self.is_connected, self.disconnects, self.notify = False, 0, None
                fake.clients.append(self)

            async def connect(self):
                if self.board.get("hang"):
                    await asyncio.Event().wait()  # BlueZ stuck: never returns
                self.is_connected = True
                chars = self.board.get("chars", [])
                service = types.SimpleNamespace(characteristics=chars)
                self.services = types.SimpleNamespace(
                    get_service=lambda uuid: service if uuid == SERVICE_UUID else None)

            async def start_notify(self, char, callback):
                self.notify = callback
                fake.connected.put_nowait(self)

            async def disconnect(self):
                self.disconnects += 1
                self.is_connected = False

            def drop(self):
                """The board went away (bleak calls disconnected_callback)."""
                self.is_connected = False
                self.on_disconnect(self)

        self.module = types.ModuleType("bleak")
        self.module.BleakScanner, self.module.BleakClient = BleakScanner, BleakClient


@pytest.fixture
def fast(monkeypatch):
    monkeypatch.setattr(bridge, "RETRY_DELAY", 0.01)
    monkeypatch.setattr(bridge, "CONNECT_TIMEOUT", 0.2)
    monkeypatch.setattr(bridge, "board_connected", False)


def install(monkeypatch, devices, boards=()):
    fake = FakeBleak(devices, boards)
    monkeypatch.setitem(sys.modules, "bleak", fake.module)
    return fake


async def next_event(ws, kind, timeout=2.0):
    """Read until an event of this type arrives."""
    async def read():
        while True:
            ev = json.loads(await ws.recv())
            if ev["type"] == kind:
                return ev
    return await asyncio.wait_for(read(), timeout)


async def run_with_client(fake, check, address=None):
    async with bridge.serve("127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        async with websockets.connect(f"ws://127.0.0.1:{port}") as ws:
            assert (await next_event(ws, "board"))["connected"] is False
            loop_task = asyncio.ensure_future(bridge.ble_loop(address))
            try:
                await check(ws, fake)
            finally:
                loop_task.cancel()
                await asyncio.gather(loop_task, return_exceptions=True)


def test_reconnects_and_broadcasts_disconnect(monkeypatch, fast, capsys):
    fake = install(monkeypatch, [Device("AA:BB:CC:00:00:01")])

    async def check(ws, fake):
        first = await asyncio.wait_for(fake.connected.get(), 2)
        assert (await next_event(ws, "board"))["connected"] is True
        first.notify(None, bytearray(int(b) for b in T20_RAW.split("-")))
        assert (await next_event(ws, "hit"))["shortName"] == "T20"

        first.drop()  # disconnected_callback, no polling
        assert (await next_event(ws, "board"))["connected"] is False
        second = await asyncio.wait_for(fake.connected.get(), 2)
        assert second is not first and first.disconnects >= 1
        assert (await next_event(ws, "board"))["connected"] is True
        second.notify(None, bytearray(int(b) for b in T20_RAW.split("-")))
        assert (await next_event(ws, "hit"))["shortName"] == "T20"

    asyncio.run(run_with_client(fake, check))
    out = capsys.readouterr().out
    assert "connected to AA:BB:CC:00:00:01" in out and "--address AA:BB:CC:00:00:01" in out


def test_missing_notify_characteristic_retries(monkeypatch, fast, capsys):
    no_notify = {"chars": [Char(properties=("read",))]}
    fake = install(monkeypatch, [Device("AA:BB:CC:00:00:01")], boards=[no_notify])

    async def check(ws, fake):
        client = await asyncio.wait_for(fake.connected.get(), 2)  # second attempt works
        assert fake.clients[0].disconnects == 1 and fake.clients[0].notify is None
        assert client is fake.clients[1]
        assert (await next_event(ws, "board"))["connected"] is False  # the failed attempt
        assert (await next_event(ws, "board"))["connected"] is True

    asyncio.run(run_with_client(fake, check))
    assert "no notify characteristic" in capsys.readouterr().out


def test_hung_connect_times_out_and_retries(monkeypatch, fast, capsys):
    fake = install(monkeypatch, [Device("AA:BB:CC:00:00:01")], boards=[{"hang": True}])

    async def check(ws, fake):
        await asyncio.wait_for(fake.connected.get(), 2)
        assert fake.clients[0].disconnects == 1
        assert (await next_event(ws, "board"))["connected"] is False  # the hung attempt
        assert (await next_event(ws, "board"))["connected"] is True

    asyncio.run(run_with_client(fake, check))
    assert "connect/subscribe took over" in capsys.readouterr().out


def test_address_picks_one_board(monkeypatch, fast):
    devices = [Device("AA:BB:CC:00:00:01"), Device("AA:BB:CC:00:00:02"),
               Device("AA:BB:CC:00:00:03", uuids=("0000180f-0000-1000-8000-00805f9b34fb",))]
    fake = install(monkeypatch, devices)

    async def check(ws, fake):
        client = await asyncio.wait_for(fake.connected.get(), 2)
        assert client.device.address == "AA:BB:CC:00:00:02"

    asyncio.run(run_with_client(fake, check, address="aa:bb:cc:00:00:02"))
    assert bridge.board_filter(None)(devices[0], devices[0].adv)
    assert not bridge.board_filter(None)(devices[2], devices[2].adv)  # not a GranBoard


def test_board_not_found_keeps_scanning(monkeypatch, fast):
    fake = install(monkeypatch, [Device("AA:BB:CC:00:00:01")])

    async def check(ws, fake):
        await asyncio.sleep(0.05)
        assert fake.clients == []  # wrong address: never connects to the other board
        fake.devices.append(Device("AA:BB:CC:00:00:09"))
        client = await asyncio.wait_for(fake.connected.get(), 2)
        assert client.device.address == "AA:BB:CC:00:00:09"

    asyncio.run(run_with_client(fake, check, address="AA:BB:CC:00:00:09"))


def test_unknown_signals_are_rate_limited(monkeypatch, capsys):
    sent = []
    monkeypatch.setattr(bridge, "broadcast", sent.append)
    t = [0.0]
    on_notify = bridge.notify_handler(bridge.RateLimiter(3, 1.0, clock=lambda: t[0]))
    for i in range(50):
        on_notify(None, bytearray([9, 9, 9, i]))
    assert [e["type"] for e in sent] == ["unknown"] * 3
    assert capsys.readouterr().out.count("unknown signal") == 3
    t[0] += 1.0
    on_notify(None, bytearray([9, 9, 9, 99]))
    assert "(+47 more suppressed)" in capsys.readouterr().out
    on_notify(None, bytearray(int(b) for b in T20_RAW.split("-")))  # real hits are never limited
    assert sent[-1]["shortName"] == "T20"


class FakeWS:
    def __init__(self, stall=False):
        self.got, self.stall, self.closed = [], stall, None
        self.remote_address = ("127.0.0.1", 1)

    async def send(self, msg):
        if self.stall:
            await asyncio.Event().wait()  # never reads: its buffer is full
        self.got.append(json.loads(msg)["n"])

    async def close(self, code=1000, reason=""):
        self.closed = code


def test_slow_client_does_not_block_others(monkeypatch):
    monkeypatch.setattr(bridge, "SEND_TIMEOUT", 0.05)
    fast_a, fast_b, slow = FakeWS(), FakeWS(), FakeWS(stall=True)

    async def run():
        async with bridge.serve("127.0.0.1", 0):
            bridge.clients.update({fast_a, slow, fast_b})
            try:
                for n in range(20):
                    bridge.broadcast({"type": "hit", "n": n})
                for _ in range(100):
                    if len(fast_a.got) == 20 and len(fast_b.got) == 20:
                        break
                    await asyncio.sleep(0.01)
            finally:
                bridge.clients.difference_update({fast_a, slow, fast_b})

    asyncio.run(asyncio.wait_for(run(), 3))
    assert fast_a.got == fast_b.got == list(range(20))  # every hit, in order
    assert slow.closed == 1008  # dropped after one timeout, not waited on for every hit
