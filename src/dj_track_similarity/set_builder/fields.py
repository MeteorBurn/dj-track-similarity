"""The SONARA fields the SET BUILDER tab works from, read without writing to the library.

Scalars come with their place in the library, 0 (lowest) to 100 (highest), so
that fields in different units compare. A missing value stays NaN and has no
place: it is never replaced by an average. Curves are read on demand for the
named tracks only, because the Timeline of a whole library takes gigabytes.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from contextlib import closing
from dataclasses import dataclass
import json
from pathlib import Path
import sqlite3
from typing import Any, cast

import numpy as np
import numpy.typing as npt

from ..analysis_models import AnalysisTarget
from ..db.analysis_candidates import require_sonara_timeline
from ..db.connection import connect_database_read_only
from ..db.schema import validate_library_schema
from ..db.sonara_core_validation import SONARA_CORE_COLUMNS, validate_sonara_core_row

SCALAR_FIELDS = (
    "integrated_loudness_lufs",
    "loudness_short_term_max_db",
    "max_momentary_loudness_lufs",
    "true_peak_dbtp",
    "crest_factor_db",
    "crest_factor_frame_mean_db",
    "loudness_range_lu",
    "stereo_side_ratio",
    "stereo_side_ratio_low",
    "stereo_correlation_mean",
    "stereo_correlation_p05",
    "spectral_centroid_hz",
    "spectral_flatness",
    "onset_density_per_second",
    "hpss_percussive_ratio",
    "repet_foreground_ratio",
    "detected_bpm",
)
# Where the music starts and ends inside the file: used as seconds, never ranked.
EXTENT_FIELDS = ("analyzed_duration_seconds", "leading_silence_seconds", "trailing_silence_seconds")
BAND_FIELDS = ("low_band_db", "mid_band_db", "high_band_db")
# SONARA's 128 Slaney mel bands over 0-11025 Hz: centres below 250 Hz, and from 4 kHz up.
LOW_BANDS = slice(0, 9)
MID_BANDS = slice(9, 90)
HIGH_BANDS = slice(90, 128)
LOUDNESS_WINDOW_SECONDS = 3.0
LOUDNESS_HOP_SECONDS = 1.0

Floats = npt.NDArray[np.float64]


@dataclass(frozen=True, slots=True)
class SetFields:
    """One value per track in ``targets`` order; NaN, or None for a key, where SONARA has none."""

    targets: tuple[AnalysisTarget, ...]
    values: Mapping[str, Floats]
    places: Mapping[str, Floats]
    camelot: tuple[str | None, ...]
    audio_formats: tuple[str | None, ...]
    analyzed_at: tuple[str, ...]
    library_size: int


@dataclass(frozen=True, slots=True)
class TrackCurves:
    """What SONARA stores along one track, in seconds from the start of the file.

    ``loudness_seconds`` are the middles of the 3 s windows, not their starts.
    """

    loudness_seconds: Floats
    loudness_lufs: Floats
    onsets: Floats
    beats: Floats
    downbeats: Floats
    four_bar_starts: Floats
    # One per downbeat: dB against the usual bass of the track's drops.
    bass_levels: Floats
    sections: tuple[tuple[float, float, str | None], ...]


def read_set_fields(path: str | Path, *, validated: set[tuple[int, str, str]] | None = None) -> SetFields:
    """Read every current track whose SONARA Core row is valid.

    *validated* remembers the rows that passed, by identity and analysis date, so
    that a repeated read of a growing library checks only the new ones.
    """

    with closing(connect_database_read_only(path)) as connection:
        connection.execute("BEGIN")
        catalog_uuid = validate_library_schema(connection)
        columns = ", ".join(f"s.{column}" for column in SONARA_CORE_COLUMNS)
        rows = connection.execute(
            f"""
            SELECT t.track_uuid, t.audio_format, {columns}
            FROM sonara_features s JOIN tracks t USING(track_id)
            WHERE t.missing_since IS NULL
            ORDER BY t.track_id
            """
        ).fetchall()
        library_size = int(connection.execute("SELECT count(*) FROM tracks WHERE missing_since IS NULL").fetchone()[0])
    seen = set() if validated is None else validated
    rows = [row for row in rows if _is_valid(row, seen)]
    values = {
        name: np.array([row[name] for row in rows], dtype=np.float64)
        for name in (*SCALAR_FIELDS, *EXTENT_FIELDS)
    }
    bands = np.array([_band_balance(row["mel_bands_mean_blob"]) for row in rows], dtype=np.float64).reshape(-1, 3)
    values |= {name: bands[:, index] for index, name in enumerate(BAND_FIELDS)}
    return SetFields(
        targets=tuple(AnalysisTarget(catalog_uuid, int(row["track_id"]), str(row["track_uuid"])) for row in rows),
        values=values,
        places={name: library_places(values[name]) for name in (*SCALAR_FIELDS, *BAND_FIELDS)},
        camelot=tuple(row["detected_key_camelot"] for row in rows),
        audio_formats=tuple(row["audio_format"] for row in rows),
        analyzed_at=tuple(row["analyzed_at"] for row in rows),
        library_size=library_size,
    )


def read_track_curves(path: str | Path, targets: Sequence[AnalysisTarget]) -> dict[AnalysisTarget, TrackCurves]:
    """Read the curves of *targets*; a track that is gone, replaced or not analyzed is left out."""

    with closing(connect_database_read_only(path)) as connection:
        connection.execute("BEGIN")
        catalog_uuid = validate_library_schema(connection)
        require_sonara_timeline(connection)
        rows = connection.execute(
            """
            SELECT t.track_id, t.track_uuid, l.sample_rate_hz, l.hop_length, l.timeline_json
            FROM sonara_timeline l JOIN tracks t USING(track_id)
            WHERE t.missing_since IS NULL AND l.track_uuid = t.track_uuid
              AND t.track_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))
            """,
            (json.dumps([target.track_id for target in targets]),),
        ).fetchall()
    wanted = set(targets)
    curves: dict[AnalysisTarget, TrackCurves] = {}
    for row in rows:
        target = AnalysisTarget(catalog_uuid, int(row["track_id"]), str(row["track_uuid"]))
        if target in wanted:
            curves[target] = _track_curves(
                json.loads(row["timeline_json"]), int(row["hop_length"]) / int(row["sample_rate_hz"])
            )
    return curves


def library_places(values: Floats) -> Floats:
    """The share of the other known values that lie below each one, 0 to 100."""

    known = np.sort(values[np.isfinite(values)])
    places = np.searchsorted(known, values, side="left") / max(1, len(known) - 1) * 100.0
    return np.where(np.isfinite(values), places, np.nan)


def _is_valid(row: sqlite3.Row, seen: set[tuple[int, str, str]]) -> bool:
    key = (row["track_id"], row["track_uuid"], row["analyzed_at"])
    if key not in seen and validate_sonara_core_row(row, expected_track_id=row["track_id"])[0]:
        seen.add(key)
    return key in seen


def _band_balance(blob: bytes | None) -> tuple[float, float, float]:
    """Low, mid and high level against their own mean, so the track's loudness drops out."""

    if blob is None:
        return (np.nan, np.nan, np.nan)
    bands = np.frombuffer(blob, dtype="<f4").astype(np.float64)
    levels = [float(bands[part].mean()) for part in (LOW_BANDS, MID_BANDS, HIGH_BANDS)]
    mean = sum(levels) / 3
    return (levels[0] - mean, levels[1] - mean, levels[2] - mean)


def _track_curves(payload: Mapping[str, object], frame_seconds: float) -> TrackCurves:
    def series(name: str) -> Floats:
        return np.asarray(cast("Sequence[float]", payload.get(name) or ()), dtype=np.float64)

    loudness = series("loudness_curve")
    # SONARA gives beats unrounded; bars and four-bar blocks are some of the same beats.
    beat_frames, beats = series("beats"), series("beat_times_sec")
    downbeats = beats[np.searchsorted(beat_frames, series("downbeats"))]
    sections = tuple(
        (float(part["start_sec"]), float(part["end_sec"]), part["name"])
        for part in cast("Sequence[Mapping[str, Any]]", payload["segments"])
    )
    bass = series("bar_low_db")
    in_drop = np.zeros(len(bass), dtype=bool)
    for start, end, name in sections:
        if name == "drop":
            in_drop |= (downbeats >= start - 0.05) & (downbeats < end - 0.05)
    if len(bass):
        bass = bass - np.median(bass[in_drop] if in_drop.any() else bass)
    return TrackCurves(
        loudness_seconds=np.arange(len(loudness)) * LOUDNESS_HOP_SECONDS + LOUDNESS_WINDOW_SECONDS / 2,
        loudness_lufs=loudness,
        onsets=series("onsets") * frame_seconds,
        beats=beats,
        downbeats=downbeats,
        four_bar_starts=beats[np.searchsorted(beat_frames, series("four_bar_starts"))],
        bass_levels=bass,
        sections=sections,
    )
