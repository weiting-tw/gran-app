"""Segment table sanity checks: every entry must match the web engine's
section/segType/value model (table ported from sobassy/gran-app, MIT)."""
import re

import pytest

from segments import SEGMENT_MAPPING

MULT = {"single": 1, "double": 2, "triple": 3}


def test_covers_every_segment_once():
    # 20 numbers x (inner single, outer single, double, triple) + BULL + DBULL + RESET
    assert len(SEGMENT_MAPPING) == 83
    names = [seg[0] for seg in SEGMENT_MAPPING.values()]
    assert len(names) == len(set(names))


@pytest.mark.parametrize("raw,seg", sorted(SEGMENT_MAPPING.items()))
def test_value_and_short_name_consistent(raw, seg):
    name, section, seg_type, value, short = seg
    assert re.fullmatch(r"\d+(-\d+)+", raw)
    if name == "RESET_BUTTON":
        assert (section, seg_type, value, short) == (0, "reset", 0, "RESET")
        return
    if section == 25:
        expected = ("BULL", 25) if seg_type == "single" else ("DBULL", 50)
        assert (short, value) == expected
        return
    assert 1 <= section <= 20
    assert value == section * MULT[seg_type]
    prefix = {"single": "", "double": "D", "triple": "T"}[seg_type]
    assert short == f"{prefix}{section}"
    assert name.endswith(f"_{section}")
