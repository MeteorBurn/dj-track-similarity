"""What the SET BUILDER pages read and save. The library itself is never written: sets and marks go to a file beside it."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Query, Response
import numpy as np
from pydantic import BaseModel, Field

from .media_preview import PREVIEW_SAMPLE_RATE, AudioPreviewError
from .schemas import TrackSummaryResponse
from .set_audio import WAVE_HOP, bass_comparison, loudness_comparison, mono_comparison, seam_mix, track_wave, wav_bytes, wave_text
from .state import AppDatabaseState
from ..analysis_models import AnalysisTarget
from ..database import LibraryDatabase
from ..set_builder.fields import BAND_FIELDS, EXTENT_FIELDS, SCALAR_FIELDS, TrackCurves, read_set_fields, read_track_curves
from ..set_builder.saved import SavedSetError, read_saved, save_last_set, save_mark

MAX_TRACKS_PER_REQUEST = 400
# The pages look at the two ends of a track; the middle of its events stays out of the answer.
HEAD_SECONDS = 100.0
TAIL_SECONDS = 150.0


class SetTracksRequest(BaseModel):
    """Tracks by ID with the UUID the page knows them under."""

    catalog_uuid: str
    tracks: dict[int, str] = Field(max_length=MAX_TRACKS_PER_REQUEST)


class LastSetRequest(BaseModel):
    """The builder page's own state; only that page reads it back."""

    catalog_uuid: str
    set: dict[str, Any]


class MarkRequest(BaseModel):
    """A by-ear answer about two tracks in this order. No answer removes the mark."""

    catalog_uuid: str
    first_uuid: str
    second_uuid: str
    answer: Literal["yes", "no"] | None
    measures: dict[str, Any]


@contextmanager
def _saved_file_errors() -> Iterator[None]:
    try:
        yield
    except SavedSetError as error:
        raise HTTPException(status_code=500, detail=str(error)) from error
    except OSError as error:
        raise HTTPException(status_code=500, detail=f"Could not use the file with sets and marks: {error}") from error


def register_set_routes(app: FastAPI, state: AppDatabaseState) -> None:
    # Rows that already passed validation, by identity and analysis date.
    validated: set[tuple[int, str, str]] = set()

    def current(catalog_uuid: str) -> LibraryDatabase:
        database = state.require_db()
        if database.catalog_uuid != catalog_uuid:
            raise HTTPException(status_code=409, detail="Another library is selected")
        return database

    def audio_path(database: LibraryDatabase, track_id: int) -> Path:
        try:
            path = database.get_media_path(track_id)
        except KeyError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        if not path.is_file():
            raise HTTPException(status_code=404, detail="Audio file is missing")
        return path

    @app.get("/api/set/library")
    def set_library(known: str = "") -> dict[str, object]:
        """Every analyzed track of the selected library, column by column."""

        database = state.require_db()
        stamp = ":".join(str(part) for part in database.sonara_analysis_stamp())
        if known == stamp:
            return {"stamp": stamp, "unchanged": True}
        fields = read_set_fields(database.path, validated=validated)
        ids = [target.track_id for target in fields.targets]
        names = database.get_track_artist_titles(ids)
        columns = {
            name: [None if np.isnan(value) else round(value, 4) for value in fields.values[name].tolist()]
            for name in (*SCALAR_FIELDS, *EXTENT_FIELDS, *BAND_FIELDS)
        }
        return {
            "stamp": stamp,
            "catalog_uuid": database.catalog_uuid,
            "total": fields.library_size,
            "track_id": ids,
            "track_uuid": [target.track_uuid for target in fields.targets],
            "analyzed_at": list(fields.analyzed_at),
            "format": list(fields.audio_formats),
            "artist": [names.get(track_id, (None, None))[0] for track_id in ids],
            "title": [names.get(track_id, (None, None))[1] for track_id in ids],
            "camelot": list(fields.camelot),
            "columns": columns,
        }

    @app.post("/api/set/curves")
    def set_curves(request: SetTracksRequest) -> dict[int, dict[str, object]]:
        """Loudness of whole tracks and the events near their ends; an unknown track is left out."""

        database = current(request.catalog_uuid)
        targets = [AnalysisTarget(database.catalog_uuid, track_id, uuid) for track_id, uuid in request.tracks.items()]
        curves = read_track_curves(database.path, targets)
        return {target.track_id: _curve_payload(track) for target, track in curves.items()}

    @app.post("/api/set/tracks", response_model=list[TrackSummaryResponse])
    def set_tracks(request: SetTracksRequest):
        """Library rows of the tracks a set hands over to the current playlist."""

        try:
            tracks = current(request.catalog_uuid).get_track_summaries(list(request.tracks))
        except KeyError as error:
            raise HTTPException(status_code=409, detail="A track of the set is no longer in the library") from error
        if any(track.track_uuid != request.tracks[track.track_id] for track in tracks):
            raise HTTPException(status_code=409, detail="A track of the set was replaced in the library")
        return tracks

    @app.get("/api/set/saved")
    def saved(catalog_uuid: str) -> dict[str, object]:
        """The last built set and the answers by pair of track UUIDs."""

        with _saved_file_errors():
            entry = read_saved(current(catalog_uuid).path, catalog_uuid)
        return {"set": entry["set"], "marks": {pair: mark["answer"] for pair, mark in entry["marks"].items()}}

    @app.post("/api/set/last", status_code=204)
    def save_last(request: LastSetRequest) -> None:
        with _saved_file_errors():
            save_last_set(current(request.catalog_uuid).path, request.catalog_uuid, request.set)

    @app.post("/api/set/mark", status_code=204)
    def mark(request: MarkRequest) -> None:
        pair = f"{request.first_uuid}>{request.second_uuid}"
        with _saved_file_errors():
            save_mark(current(request.catalog_uuid).path, request.catalog_uuid, pair, request.answer, request.measures)

    @app.get("/api/set/wave/{track_id}")
    def set_wave(track_id: int) -> dict[str, object]:
        path = audio_path(state.require_db(), track_id)
        return {"rate": PREVIEW_SAMPLE_RATE / WAVE_HOP, "wave": _audio(lambda: track_wave(path))}

    @app.get("/api/set/seam")
    def set_seam(
        first: int,
        second: int,
        leave: float = Query(ge=0, allow_inf_nan=False),
        enter: float = Query(ge=0, allow_inf_nan=False),
        seconds: float = Query(gt=0, le=120, allow_inf_nan=False),
        ratio: float = Query(ge=0.5, le=2, allow_inf_nan=False),
        first_lufs: float = Query(ge=-70, le=10, allow_inf_nan=False),
        second_lufs: float = Query(ge=-70, le=10, allow_inf_nan=False),
    ) -> Response:
        database = state.require_db()
        one, two = audio_path(database, first), audio_path(database, second)
        return _wav(
            lambda: seam_mix(
                one, two, leave=leave, enter=enter, seconds=seconds, ratio=ratio,
                first_lufs=first_lufs, second_lufs=second_lufs,
            )
        )

    @app.get("/api/set/compare/{track_id}")
    def set_compare(track_id: int, kind: str = Query(pattern="^(mono|bass|loudness)$")) -> Response:
        """Twenty seconds that let one field be heard: stereo against mono, or quiet against loud."""

        database = state.require_db()
        path = audio_path(database, track_id)
        (track,) = database.get_track_summaries([track_id])
        target = AnalysisTarget(track.catalog_uuid, track.track_id, track.track_uuid)
        curve = read_track_curves(database.path, [target]).get(target)
        if curve is None or len(curve.loudness_lufs) < 40:
            raise HTTPException(status_code=409, detail="The track has no loudness curve to choose a place from")
        if kind != "loudness":
            compare = bass_comparison if kind == "bass" else mono_comparison
            return _wav(lambda: compare(path, float(curve.loudness_seconds[-1])))
        level = np.convolve(curve.loudness_lufs, np.ones(8) / 8, mode="valid")
        inner = level[10:-20]
        return _wav(lambda: loudness_comparison(path, float(inner.argmin() + 10), float(inner.argmax() + 10)))


def _curve_payload(track: TrackCurves) -> dict[str, object]:
    end = float(track.loudness_seconds[-1]) if len(track.loudness_seconds) else 0.0

    def near_ends(seconds: np.ndarray) -> np.ndarray:
        return (seconds < HEAD_SECONDS) | (seconds > end - TAIL_SECONDS)

    def events(seconds: np.ndarray) -> list[int]:
        """Hundredths of a second, each as its distance from the one before."""

        return np.diff(np.round(seconds[near_ends(seconds)] * 100).astype(int), prepend=0).tolist()

    return {
        "loudness": np.round(track.loudness_lufs * 10).astype(int).tolist(),
        "onsets": events(track.onsets),
        "beats": events(track.beats),
        "downbeats": events(track.downbeats),
        "phrases": events(track.four_bar_starts),
        # Tenths of a decibel, one per downbeat above.
        "bass": np.round(track.bass_levels[near_ends(track.downbeats)] * 10).astype(int).tolist(),
        "sections": track.sections,
    }


def _audio(make):
    try:
        return make()
    except AudioPreviewError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except OSError as error:
        raise HTTPException(status_code=422, detail=f"Audio preview failed: {error}") from error


def _wav(make) -> Response:
    samples = _audio(make)
    return Response(
        wav_bytes(samples), media_type="audio/wav",
        headers={"Cache-Control": "no-store", "X-Set-Wave": wave_text(samples)},
    )
