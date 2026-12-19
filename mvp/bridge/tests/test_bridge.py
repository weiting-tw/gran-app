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
