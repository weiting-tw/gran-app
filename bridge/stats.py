"""Match history in SQLite on the Pi (check list M4: 戰績保存).

The kiosk page sends each finished match; the page computes leaderboards
from the history it reads back, so this module only validates and stores.
"""
import json
import sqlite3
from pathlib import Path

MAX_PLAYERS = 8
MAX_HISTORY = 1000
MAX_STORED = 20_000  # oldest matches beyond this are dropped so the SD card can't fill up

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
    path = Path(path).expanduser()
    if str(path) != ":memory:":
        path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    conn.executescript(SCHEMA)
    return conn


def _short_str(value, limit: int) -> bool:
    return isinstance(value, str) and 0 < len(value) <= limit


def clean_record(rec):
    """Return a normalized record, or None if it doesn't look like a match."""
    if not isinstance(rec, dict):
        return None
    if not (_short_str(rec.get("id"), 128) and _short_str(rec.get("game"), 40)):
        return None
    played_at = rec.get("playedAt")
    if isinstance(played_at, bool) or not isinstance(played_at, int) or played_at < 0:
        return None
    players = rec.get("players")
    if not isinstance(players, list) or not 1 <= len(players) <= MAX_PLAYERS:
        return None
    clean_players = []
    for p in players:
        if not isinstance(p, dict) or not _short_str(p.get("name"), 40):
            return None
        score = p.get("score")
        if score is not None and (isinstance(score, bool) or not isinstance(score, (int, float))):
            return None
        clean_players.append({
            "name": p["name"],
            "rank": int(p.get("rank", 0)) if isinstance(p.get("rank"), int) else 0,
            "won": bool(p.get("won")),
            "score": score,
            "label": str(p.get("label", ""))[:80],
        })
    board = rec.get("board") if _short_str(rec.get("board"), 60) else rec["game"]
    title = str(rec.get("title", rec["game"]))[:60]
    return {"id": rec["id"], "game": rec["game"], "board": board, "title": title,
            "playedAt": played_at, "players": clean_players}


def save_match(conn: sqlite3.Connection, rec) -> str | None:
    """Store a match once; a resend with the same id keeps the first copy (so a
    client can't rewrite past results). Returns its id, or None if rejected."""
    clean = clean_record(rec)
    if clean is None:
        return None
    with conn:
        conn.execute(
            "INSERT OR IGNORE INTO matches (id, game, board, played_at, record) VALUES (?, ?, ?, ?, ?)",
            (clean["id"], clean["game"], clean["board"], clean["playedAt"],
             json.dumps(clean, ensure_ascii=False)),
        )
        conn.execute(
            "DELETE FROM matches WHERE id IN "
            "(SELECT id FROM matches ORDER BY played_at DESC LIMIT -1 OFFSET ?)",
            (MAX_STORED,),
        )
    return clean["id"]


def history(conn: sqlite3.Connection, limit: int = MAX_HISTORY) -> list:
    """Most recent matches, oldest first."""
    rows = conn.execute(
        "SELECT record FROM matches ORDER BY played_at DESC LIMIT ?", (limit,)
    ).fetchall()
    return [json.loads(r[0]) for r in reversed(rows)]
