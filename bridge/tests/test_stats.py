import bridge
import stats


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
    assert bridge.handle_request({"type": "saveMatch", "match": {}}, conn) == {"type": "matchRejected"}
    assert bridge.handle_request({"type": "history"}, conn)["records"][0]["id"] == "countup-1"
    assert bridge.handle_request({"type": "inject"}, conn) is None
    assert bridge.handle_request({"type": "history"}, None) is None
    assert bridge.handle_request([1], conn) is None
