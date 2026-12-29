"""The break rule behind the REFERENCE map's Break share and marked breaks."""

from __future__ import annotations

import pytest

from dj_track_similarity.search.sonara_descriptors import DESCRIPTOR_KEYS, describe, track_breaks

# One sample per second of a 200 s track.
_CORE = {"analyzed_duration_seconds": 200.0, "intro_end_seconds": 10.0, "outro_start_seconds": 190.0}


def _break_share(timeline: dict[str, object]) -> float:
    return float(describe(_CORE, timeline)[0][DESCRIPTOR_KEYS.index("break_share")])


def test_a_break_is_a_long_run_well_below_the_body() -> None:
    curve = [-8.0] * 200
    curve[60:80] = [-16.0] * 20  # 20 s, 8 LU below: a break
    curve[100:108] = [-16.0] * 8  # deep enough but too short
    curve[130:160] = [-13.0] * 30  # long enough but only 5 LU below
    timeline = {"loudness_curve": curve}

    assert track_breaks(_CORE, timeline) == [(60.0, 80.0)]
    assert _break_share(timeline) == pytest.approx(0.1)


def test_a_track_without_a_curve_has_unknown_breaks() -> None:
    timeline: dict[str, object] = {"loudness_curve": []}

    assert track_breaks(_CORE, timeline) is None
    assert _break_share(timeline) != _break_share(timeline)  # NaN: unknown, not zero
    assert _break_share({"loudness_curve": [-8.0] * 200}) == 0.0
