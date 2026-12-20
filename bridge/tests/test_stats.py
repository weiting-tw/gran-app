import json
import math

import pytest

import bridge
import stats

NOW = 1_790_000_000_000  # 2026-09 (a synced clock)


def record(i=1, **over):
    rec = {
        "id": f"countup-{i}", "game": "countup", "board": "countup-8", "title": "Count Up 8 回合",
        "playedAt": 1000 + i,
        "players": [
            {"name": "A", "rank": 1, "won": True, "score": 300, "label": "300"},
            {"name": "B", "rank": 2, "won": False, "score": 250, "label": "250"},
        ],
    }
    rec.update(over)
    return rec


def test_save_and_read_back_in_order():
    conn = stats.open_db(":memory:")
    assert stats.save_match(conn, record(2)) == "countup-2"
    assert stats.save_match(conn, record(1)) == "countup-1"
    assert [r["id"] for r in stats.history(conn)] == ["countup-1", "countup-2"]
    first = stats.history(conn)[0]["players"][0]
    assert first == {"name": "A", "rank": 1, "won": True, "score": 300, "label": "300"}


def test_same_id_keeps_the_first_copy():
    conn = stats.open_db(":memory:")
    stats.save_match(conn, record(1))
    assert stats.save_match(conn, record(1, title="改過")) == "countup-1"  # resend is acknowledged
    rows = stats.history(conn)
    assert len(rows) == 1 and rows[0]["title"] == "Count Up 8 回合"


def test_storage_is_capped(monkeypatch):
    monkeypatch.setattr(stats, "MAX_STORED", 5)
    conn = stats.open_db(":memory:")
    for i in range(8):
        stats.save_match(conn, record(i))
    assert [r["id"] for r in stats.history(conn)] == [f"countup-{i}" for i in range(3, 8)]


def test_history_limit_keeps_newest():
    conn = stats.open_db(":memory:")
    for i in range(10):
        stats.save_match(conn, record(i))
    assert [r["id"] for r in stats.history(conn, limit=3)] == ["countup-7", "countup-8", "countup-9"]


def test_rejects_malformed():
    conn = stats.open_db(":memory:")
    bad = [
        None, [], "x", {}, record(id=""), record(id=5), record(playedAt="now"), record(playedAt=True),
        record(players=[]), record(players=[{"name": ""}]), record(players=[{"name": "A", "score": "9"}]),
        record(players=[{"name": "A"}] * 9),
    ]
    for rec in bad:
        assert stats.save_match(conn, rec) is None, rec
    assert stats.history(conn) == []


def test_file_db_persists(tmp_path):
    path = tmp_path / "sub" / "stats.db"
    stats.save_match(stats.open_db(path), record(1))
    assert len(stats.history(stats.open_db(path))) == 1


def test_bridge_requests():
    conn = stats.open_db(":memory:")
    assert bridge.handle_request({"type": "saveMatch", "match": record(1)}, conn) == {
        "type": "matchSaved", "id": "countup-1"}
    assert bridge.handle_request({"type": "saveMatch", "match": {}}, conn) == {
        "type": "matchRejected", "reason": "invalid"}
    assert bridge.handle_request({"type": "saveMatch", "match": record(2, playedAt=-1)}, conn) == {
        "type": "matchRejected", "reason": "invalid", "id": "countup-2"}
    assert bridge.handle_request({"type": "history"}, conn)["records"][0]["id"] == "countup-1"
    assert bridge.handle_request({"type": "inject"}, conn) is None
    assert bridge.handle_request({"type": "history"}, None) is None
    assert bridge.handle_request([1], conn) is None


def strict_loads(text):
    def no_constants(name):
        raise ValueError(name)
    return json.loads(text, parse_constant=no_constants)


@pytest.mark.parametrize("played_at", [10**30, -1, -(10**30), stats.MAX_PLAYED_AT, 1.5, float("nan")])
def test_rejects_absurd_played_at(played_at):
    conn = stats.open_db(":memory:")
    assert stats.save_match(conn, record(1, playedAt=played_at), now=NOW) is None
    assert stats.history(conn) == []


def test_played_at_tolerates_an_unsynced_clock():
    conn = stats.open_db(":memory:")
    # Pi booted without network time (clock near 1970): a phone's real timestamp is still fine
    assert stats.save_match(conn, record(1, playedAt=NOW), now=5_000) == "countup-1"
    # ...and so is the Pi's own 1970-ish timestamp
    assert stats.save_match(conn, record(2, playedAt=5_000), now=NOW) == "countup-2"
    # with a set clock, a day ahead is ok, a year ahead is not
    assert stats.save_match(conn, record(3, playedAt=NOW + 3600_000), now=NOW) == "countup-3"
    assert stats.save_match(conn, record(4, playedAt=NOW + 365 * 86400_000), now=NOW) is None


@pytest.mark.parametrize("score", [float("nan"), float("inf"), float("-inf"), 10**400, 1e300])
def test_rejects_non_finite_or_absurd_scores(score):
    conn = stats.open_db(":memory:")
    rec = record(1, players=[{"name": "A", "score": score}])
    assert stats.save_match(conn, rec) is None
    assert stats.history(conn) == []


def test_unstorable_strings_are_rejected_or_cleaned():
    conn = stats.open_db(":memory:")
    assert stats.save_match(conn, record(1, id="x\ud800")) is None
    assert stats.save_match(conn, record(2, players=[{"name": "A\udfff"}])) is None
    assert stats.save_match(conn, record(3, title="t\ud800", players=[
        {"name": "A", "label": [[["deep"]]], "rank": 10**50}])) == "countup-3"
    rec = stats.history(conn)[0]
    assert rec["title"] == "t?" and rec["players"][0]["label"] == "" and rec["players"][0]["rank"] == 0


def test_eviction_is_by_insertion_not_played_at(monkeypatch):
    monkeypatch.setattr(stats, "MAX_STORED", 3)
    conn = stats.open_db(":memory:")
    for i in range(3):  # far-future fakes stored first (no clock check: now near 1970)
        assert stats.save_match(conn, record(100 + i, playedAt=stats.MAX_PLAYED_AT - 1 - i), now=0)
    for i in range(3):  # real matches arrive later, each acked and really kept
        assert stats.save_match(conn, record(i, playedAt=NOW + i), now=NOW) == f"countup-{i}"
        assert any(r["id"] == f"countup-{i}" for r in stats.history(conn))
    assert [r["id"] for r in stats.history(conn)] == ["countup-0", "countup-1", "countup-2"]


def test_history_window_is_most_recently_stored():
    conn = stats.open_db(":memory:")
    stats.save_match(conn, record(1, playedAt=stats.MAX_PLAYED_AT - 1), now=0)
    for i in range(2, 5):
        stats.save_match(conn, record(i))
    assert [r["id"] for r in stats.history(conn, limit=3)] == ["countup-2", "countup-3", "countup-4"]


def test_ack_only_when_stored(monkeypatch):
    monkeypatch.setattr(stats, "MAX_STORED", 0)  # nothing can be kept
    conn = stats.open_db(":memory:")
    assert stats.save_match(conn, record(1)) is None


def test_saved_history_is_strict_json():
    conn = stats.open_db(":memory:")
    stats.save_match(conn, record(1, players=[{"name": "A", "score": 12.5}]))
    text = bridge.encode(bridge.handle_request({"type": "history"}, conn))
    assert strict_loads(text)["records"][0]["players"][0]["score"] == 12.5


def _poison(conn, row_id, played_at, record_text):
    with conn:
        conn.execute("INSERT INTO matches (id, game, board, played_at, record) VALUES (?, 'g', 'g', ?, ?)",
                     (row_id, played_at, record_text))


def test_purge_removes_rows_an_older_bridge_let_in():
    conn = stats.open_db(":memory:")
    stats.save_match(conn, record(1))
    nan_rec = json.dumps(record(2, players=[{"name": "A", "score": math.nan}]))  # writes NaN
    _poison(conn, "countup-2", 1002, nan_rec)
    huge = record(3, playedAt=10**30)
    _poison(conn, "countup-3", 2**62, json.dumps(huge))
    _poison(conn, "countup-4", 1004, "{not json")
    _poison(conn, "countup-5", 1005, json.dumps(record(6)))  # id doesn't match its row
    assert stats.purge_invalid(conn) == 4
    assert [r["id"] for r in stats.history(conn)] == ["countup-1"]
    assert stats.purge_invalid(conn) == 0
