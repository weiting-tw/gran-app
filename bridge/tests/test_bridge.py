import pytest

import bridge


@pytest.mark.parametrize(
    "text,expected",
    [
        ("T20", ("TRP_20", 20, "triple", 60, "T20")),
        ("d16", ("DBL_16", 16, "double", 32, "D16")),
        (" 5 \n", ("OUTER_5", 5, "single", 5, "5")),
        ("BULL", ("BULL", 25, "single", 25, "BULL")),
        ("DBULL", ("DBL_BULL", 25, "double", 50, "DBULL")),
        ("RESET", ("RESET_BUTTON", 0, "reset", 0, "RESET")),
    ],
)
def test_parse_short_name(text, expected):
    assert bridge.parse_short_name(text) == expected


@pytest.mark.parametrize("text", ["", "T21", "0", "X5", "TBULL", "T", "123"])
def test_parse_short_name_rejects(text):
    assert bridge.parse_short_name(text) is None


def test_segment_event_hit():
    ev = bridge.segment_event(("TRP_20", 20, "triple", 60, "T20"), raw="51-46-52-64")
    assert ev["type"] == "hit"
    assert (ev["section"], ev["segType"], ev["value"], ev["shortName"]) == (20, "triple", 60, "T20")
    assert ev["raw"] == "51-46-52-64"


def test_segment_event_reset_is_change_player():
    ev = bridge.segment_event(("RESET_BUTTON", 0, "reset", 0, "RESET"))
    assert ev["type"] == "changePlayer"


@pytest.mark.parametrize(
    "msg,short",
    [
        ({"type": "inject", "shortName": "T20"}, "T20"),
        ({"type": "inject", "section": 20, "segType": "triple"}, "T20"),
        ({"type": "inject", "section": "16", "segType": "double"}, "D16"),
        ({"type": "inject", "section": 25}, "BULL"),
        ({"type": "inject", "section": 25, "segType": "double"}, "DBULL"),
    ],
)
def test_inject_segment(msg, short):
    assert bridge.inject_segment(msg)[4] == short


@pytest.mark.parametrize(
    "msg",
    [
        [1, 2, 3],
        "T20",
        None,
        {"type": "hello"},
        {"type": "inject"},
        {"type": "inject", "section": "abc"},
        {"type": "inject", "section": None},
        {"type": "inject", "section": [20]},
        {"type": "inject", "section": True},
        {"type": "inject", "section": 99},
    ],
)
def test_inject_segment_ignores_malformed(msg):
    assert bridge.inject_segment(msg) is None


def test_origins_default_to_the_kiosk_page():
    origins = bridge.allowed_origins([])
    assert "http://localhost:8000" in origins and "http://127.0.0.1:8000" in origins
    assert None in origins  # non-browser tools (no Origin header)
    assert "http://evil.example" not in origins
    assert "http://192.168.1.20:8000" in bridge.allowed_origins(["http://192.168.1.20:8000/"])


def test_inject_is_off_unless_simulating():
    assert bridge.allow_inject is False
