"""Match history in SQLite on the Pi (check list M4: 戰績保存).

The kiosk page sends each finished match; the page computes leaderboards
from the history it reads back, so this module only validates and stores.

Everything stored must be safe to send back: history goes to the browser as
one JSON message, so a single bad row (NaN, an unparsable number) would break
history sync for good. clean_record() therefore only lets through finite,
bounded numbers and UTF-8-encodable strings, and purge_invalid() removes rows
an older version may have stored before these checks existed.
"""
import json
import math
import sqlite3
import time
from pathlib import Path

MAX_PLAYERS = 8
MAX_HISTORY = 1000
MAX_STORED = 20_000  # oldest matches (by insertion) beyond this are dropped so the SD card can't fill up

# playedAt is a JS timestamp (ms since 1970). A Pi without network time may
# boot with a clock in the past (even 1970), so anything from 1970 on is
# accepted; the hard ceiling is 2100-01-01. Only when this machine's own
# clock looks set (after CLOCK_SET_AFTER_MS) is a record more than
# FUTURE_SLACK_MS ahead of it refused, so a wrong clock never blocks saving.
MIN_PLAYED_AT = 0
MAX_PLAYED_AT = 4_102_444_800_000  # 2100-01-01T00:00:00Z
CLOCK_SET_AFTER_MS = 1_767_225_600_000  # 2026-01-01T00:00:00Z
FUTURE_SLACK_MS = 24 * 3600 * 1000
MAX_ABS_SCORE = 10**9

SCHEMA = """
CREATE TABLE IF NOT EXISTS matches (
    id        TEXT PRIMARY KEY,
    game      TEXT NOT NULL,
    board     TEXT NOT NULL,
    played_at INTEGER NOT NULL,
    record    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS matches_played_at ON matches (played_at);
"""


def open_db(path) -> sqlite3.Connection:
    """Open (and create) the history DB. The bridge serializes access with a
    lock and runs queries off the event loop, hence check_same_thread=False."""
    path = Path(path).expanduser()
    if str(path) != ":memory:":
        path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.executescript(SCHEMA)
    return conn


def now_ms() -> int:
    return int(time.time() * 1000)


def _encodable(value: str) -> bool:
    try:
        value.encode("utf-8")  # a lone surrogate ("\ud800") parses as JSON but can't be stored
    except UnicodeEncodeError:
        return False
    return True


def _short_str(value, limit: int) -> bool:
    return isinstance(value, str) and 0 < len(value) <= limit and _encodable(value)


def _text(value, default: str, limit: int) -> str:
    """Free text (titles, labels): plain str/number only, cut to limit, never unstorable."""
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return default
    if isinstance(value, float) and not math.isfinite(value):
        return default
    text = value if isinstance(value, str) else str(value)[:limit]  # huge ints: str() is bounded below
    return text[:limit].encode("utf-8", "replace").decode("utf-8")


def _finite_number(value) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    if isinstance(value, int):
        return abs(value) <= MAX_ABS_SCORE  # check before float(): 10**400 overflows
    return math.isfinite(value) and abs(value) <= MAX_ABS_SCORE


def played_at_ok(value, now: int | None = None) -> bool:
    """Is playedAt a sane timestamp? `now` (ms) adds the not-in-the-future check;
    pass None to check only the fixed window."""
    if isinstance(value, bool) or not isinstance(value, int):
        return False
    if not MIN_PLAYED_AT <= value < MAX_PLAYED_AT:
        return False
    if now is not None and now >= CLOCK_SET_AFTER_MS and value > now + FUTURE_SLACK_MS:
        return False
    return True


def clean_record(rec, now: int | None = None):
    """Return a normalized record, or None if it doesn't look like a match."""
    if not isinstance(rec, dict):
        return None
    if not (_short_str(rec.get("id"), 128) and _short_str(rec.get("game"), 40)):
        return None
    played_at = rec.get("playedAt")
    if not played_at_ok(played_at, now):
        return None
    players = rec.get("players")
    if not isinstance(players, list) or not 1 <= len(players) <= MAX_PLAYERS:
        return None
    clean_players = []
    for p in players:
        if not isinstance(p, dict) or not _short_str(p.get("name"), 40):
            return None
        score = p.get("score")
        if score is not None and not _finite_number(score):
            return None
        rank = p.get("rank")
        clean_players.append({
            "name": p["name"],
            "rank": rank if isinstance(rank, int) and not isinstance(rank, bool) and 0 <= rank <= 99 else 0,
            "won": bool(p.get("won")),
            "score": score,
            "label": _text(p.get("label", ""), "", 80),
        })
    board = rec.get("board") if _short_str(rec.get("board"), 60) else rec["game"]
    title = _text(rec.get("title", rec["game"]), rec["game"], 60)
    return {"id": rec["id"], "game": rec["game"], "board": board, "title": title,
            "playedAt": played_at, "players": clean_players}


def save_match(conn: sqlite3.Connection, rec, now: int | None = None) -> str | None:
    """Store a match once; a resend with the same id keeps the first copy (so a
    client can't rewrite past results). Returns its id once the row is in the
    DB, or None if rejected."""
    clean = clean_record(rec, now_ms() if now is None else now)
    if clean is None:
        return None
    encoded = json.dumps(clean, ensure_ascii=False, allow_nan=False)
    with conn:
        conn.execute(
            "INSERT OR IGNORE INTO matches (id, game, board, played_at, record) VALUES (?, ?, ?, ?, ?)",
            (clean["id"], clean["game"], clean["board"], clean["playedAt"], encoded),
        )
        # evict by insertion order (rowid), not played_at: a record with a
        # far-future timestamp must not be able to push real matches out
        conn.execute(
            "DELETE FROM matches WHERE rowid <= "
            "(SELECT rowid FROM matches ORDER BY rowid DESC LIMIT 1 OFFSET ?)",
            (MAX_STORED,),
        )
        stored = conn.execute("SELECT 1 FROM matches WHERE id = ?", (clean["id"],)).fetchone()
    return clean["id"] if stored else None


def history(conn: sqlite3.Connection, limit: int = MAX_HISTORY) -> list:
    """The `limit` most recently stored matches, sorted by playedAt (oldest first)."""
    rows = conn.execute(
        "SELECT record FROM (SELECT rowid, played_at, record FROM matches ORDER BY rowid DESC LIMIT ?) "
        "ORDER BY played_at, rowid",
        (limit,),
    ).fetchall()
    return [json.loads(r[0]) for r in rows]


def _reject_constant(name):
    raise ValueError(f"non-finite number {name}")


def _row_ok(row_id, played_at, record) -> bool:
    try:
        rec = json.loads(record, parse_constant=_reject_constant)
    except (ValueError, RecursionError):
        return False
    clean = clean_record(rec)  # fixed window only: a past clock jump must not delete real matches
    return clean is not None and clean["id"] == row_id and clean["playedAt"] == played_at


def purge_invalid(conn: sqlite3.Connection) -> int:
    """Delete rows that would poison history sync (NaN/Infinity, out-of-range
    playedAt, unparsable JSON), e.g. stored by an older bridge. Returns how many."""
    bad = [rowid for rowid, row_id, played_at, record
           in conn.execute("SELECT rowid, id, played_at, record FROM matches")
           if not _row_ok(row_id, played_at, record)]
    with conn:
        conn.executemany("DELETE FROM matches WHERE rowid = ?", [(r,) for r in bad])
    return len(bad)
