from __future__ import annotations

from contextlib import closing
from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest

from dj_track_similarity.database import LibraryDatabase
from dj_track_similarity.set_builder.fields import read_set_fields, read_track_curves
from sonara_test_support import ANALYZED_AT, add_analyzed_track


def test_places_rank_known_values_and_leave_a_missing_one_out(tmp_path: Path) -> None:
    database = LibraryDatabase(tmp_path / "library.sqlite")
    shape = np.linspace(-20.0, -60.0, 128, dtype="<f4")
    quiet = add_analyzed_track(database, 1, integrated_loudness_lufs=-14.0, stereo_side_ratio=0.1, detected_key_camelot="8A", mel_bands_mean_blob=shape.tobytes())
    unknown = add_analyzed_track(database, 2, integrated_loudness_lufs=-10.0)
    loud = add_analyzed_track(database, 3, integrated_loudness_lufs=-8.0, stereo_side_ratio=0.3, mel_bands_mean_blob=(shape + 6).tobytes())
    gone = add_analyzed_track(database, 4, integrated_loudness_lufs=-2.0)
    with closing(database.connect()) as connection, connection:
        connection.execute("UPDATE tracks SET missing_since = ? WHERE track_id = ?", (ANALYZED_AT, gone.track_id))

    library = read_set_fields(database.path)

    assert library.targets == (quiet, unknown, loud)
    assert library.camelot == ("8A", None, None)
    assert library.places["integrated_loudness_lufs"].tolist() == [0.0, 50.0, 100.0]
    np.testing.assert_array_equal(library.values["stereo_side_ratio"], [0.1, np.nan, 0.3])
    np.testing.assert_array_equal(library.places["stereo_side_ratio"], [0.0, np.nan, 100.0])
    # The same spectrum 6 dB louder has the same balance of low, mid and high.
    for name in ("low_band_db", "mid_band_db", "high_band_db"):
        balance = library.values[name]
        assert balance[0] == pytest.approx(balance[2], abs=1e-4)
        assert np.isnan(balance[1]) and np.isnan(library.places[name][1])


def test_curves_are_seconds_on_the_rows_own_frame_scale(tmp_path: Path) -> None:
    database = LibraryDatabase(tmp_path / "library.sqlite")
    target = add_analyzed_track(database, 1, timeline={
        "beats": [0, 50, 100], "beat_times_sec": [0.004, 0.501, 1.003], "onsets": [25], "downbeats": [0, 100],
        "four_bar_starts": [100], "loudness_curve": [-12.0, -11.0], "tempo_curve": [120.0, 120.0],
        "bar_low_db": [-32.0, -20.0],
        "segments": [{"start_sec": 0.0, "end_sec": 1.003, "name": "intro"}, {"start_sec": 1.003, "end_sec": 9.0, "name": "drop"}],
    })
    replaced = add_analyzed_track(database, 2)
    new_identity = replace(replaced, track_uuid="00000000-0000-4000-8000-00000000abcd")
    with closing(database.connect()) as connection, connection:
        connection.execute(
            "UPDATE tracks SET track_uuid = ? WHERE track_id = ?", (new_identity.track_uuid, replaced.track_id)
        )

    curves = read_track_curves(database.path, (target, replaced, new_identity))

    assert set(curves) == {target}
    track = curves[target]
    assert track.onsets.tolist() == [0.25]
    # Beats, bars and four-bar blocks keep SONARA's unrounded times.
    assert track.beats.tolist() == [0.004, 0.501, 1.003]
    assert track.downbeats.tolist() == [0.004, 1.003]
    assert track.four_bar_starts.tolist() == [1.003]
    # The bass of a bar is read against the drop, not against the whole track.
    assert track.bass_levels.tolist() == [-12.0, 0.0]
    assert track.sections == ((0.0, 1.003, "intro"), (1.003, 9.0, "drop"))
    # A loudness value covers three seconds, so it belongs to the middle of them.
    assert track.loudness_seconds.tolist() == [1.5, 2.5]
    assert track.loudness_lufs.tolist() == [-12.0, -11.0]
