from __future__ import annotations

from contextlib import closing
from pathlib import Path
import wave

from fastapi.testclient import TestClient
import numpy as np

from dj_track_similarity.api.application import create_app
from dj_track_similarity.api.set_audio import PREVIEW_SAMPLE_RATE, SEAM_LEAD_SECONDS, seam_mix
from dj_track_similarity.database import LibraryDatabase
from sonara_test_support import ANALYZED_AT, add_analyzed_track


def test_set_pages_read_the_library_as_it_is_now(tmp_path: Path) -> None:
    database = LibraryDatabase(tmp_path / "library.sqlite")
    kept = add_analyzed_track(database, 1, integrated_loudness_lufs=-9.0, detected_key_camelot="8A", timeline={
        "beats": [0, 50, 100], "onsets": [25, 125], "downbeats": [100], "loudness_curve": [-12.0, -11.04],
        "tempo_curve": [120.0, 120.0],
    })
    replaced = add_analyzed_track(database, 2)
    client = TestClient(create_app(database.path))

    first = client.get("/api/set/library").json()
    assert first["track_id"] == [kept.track_id, replaced.track_id]
    assert first["track_uuid"] == [kept.track_uuid, replaced.track_uuid]
    assert first["total"] == 2
    assert first["camelot"] == ["8A", None]
    assert first["columns"]["integrated_loudness_lufs"] == [-9.0, None]
    assert client.get("/api/set/library", params={"known": first["stamp"]}).json() == {
        "stamp": first["stamp"], "unchanged": True,
    }

    # A deleted track is gone from the next answer, and a new one is in it.
    with closing(database.connect()) as connection, connection:
        connection.execute("UPDATE tracks SET missing_since = ? WHERE track_id = ?", (ANALYZED_AT, replaced.track_id))
    added = add_analyzed_track(database, 3, analyzed_at="2026-07-23T12:00:01.000000Z")
    second = client.get("/api/set/library", params={"known": first["stamp"]}).json()
    assert second["track_id"] == [kept.track_id, added.track_id]

    tracks = {str(kept.track_id): kept.track_uuid, str(added.track_id): replaced.track_uuid}
    curves = client.post("/api/set/curves", json={"catalog_uuid": database.catalog_uuid, "tracks": tracks}).json()
    assert curves == {str(kept.track_id): {
        "loudness": [-120, -110], "onsets": [25, 100], "beats": [0, 50, 50], "downbeats": [100],
        "phrases": [], "bass": [0], "sections": [[0.0, 1.0, None]],
    }}
    other = client.post("/api/set/curves", json={"catalog_uuid": "another", "tracks": tracks})
    assert other.status_code == 409


def test_seam_puts_the_first_beat_of_the_second_track_on_the_mix_point(tmp_path: Path) -> None:
    """A track whose first beat opens the file once came in a tenth of a second late."""

    def pulses(name: str, first: float) -> Path:
        samples = np.zeros(PREVIEW_SAMPLE_RATE * 60, dtype=np.float64)
        for at in np.arange(first, 60, 0.5):
            start = round(at * PREVIEW_SAMPLE_RATE)
            samples[start : start + 2000] = np.sin(np.arange(2000) * 0.05)[: len(samples) - start] * 0.5
        path = tmp_path / name
        with wave.open(str(path), "wb") as file:
            file.setnchannels(2)
            file.setsampwidth(2)
            file.setframerate(PREVIEW_SAMPLE_RATE)
            file.writeframes((np.repeat(samples[:, None], 2, axis=1) * 32767).astype("<i2").tobytes())
        return path

    # The first track is silent after the mix point, so only the second is heard there.
    first, second = pulses("first.wav", 0.0), pulses("second.wav", 0.02)
    mix = seam_mix(
        first, second, leave=20.0, enter=0.02, seconds=16.0, ratio=1.0, first_lufs=-15.0, second_lufs=-15.0
    ).mean(axis=0)

    after = round((SEAM_LEAD_SECONDS + 16.0 + 2.0) * PREVIEW_SAMPLE_RATE)
    window = np.abs(mix[after - 4410 : after + 17640])
    onset = (int(np.argmax(window > 0.05)) - 4410) / PREVIEW_SAMPLE_RATE
    assert abs(onset) < 0.006
