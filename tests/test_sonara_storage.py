from __future__ import annotations

import json
import base64
import uuid
from contextlib import closing
from pathlib import Path

import numpy as np
import pytest

import dj_track_similarity.db.analysis as db_analysis
from dj_track_similarity.analysis_models import (
    AnalysisCandidate,
    AnalysisOutput,
    AnalysisTarget,
)
from dj_track_similarity.database import LibraryDatabase
from dj_track_similarity.analysis.sonara_results import prepare_sonara_write


def _candidate() -> AnalysisCandidate:
    return AnalysisCandidate(
        target=AnalysisTarget(
            catalog_uuid=str(uuid.UUID(int=1)),
            track_id=7,
            track_uuid=str(uuid.UUID(int=2)),
        ),
        file_path="/music/track.wav",
        file_size_bytes=123_456,
        file_modified_ns=456_789,
        missing_outputs=(AnalysisOutput("sonara", "core"),),
    )


def _analysis() -> dict[str, object]:
    return {
        "bpm": 128.0,
        "bpm_raw": 127.8,
        "bpm_confidence": 0.95,
        "bpm_candidates": [(128.0, 0.95)],
        "n_beats": 3,
        "beats": np.asarray([0, 22, 43], dtype=np.int64),
        "key": "A minor",
        "key_camelot": "8A",
        "key_confidence": 0.87,
        "key_candidates": [("A minor", "8A", 0.87)],
        "energy": 0.75,
        "danceability": 0.82,
        "vocalness": 0.3,
        "aggression_score": np.float32(0.5050471),
        "aggression_confidence": np.float32(0.9123457),
        "aggression_forcefulness": np.float32(0.6432198),
        "aggression_harshness": np.float32(0.4789124),
        "aggression_tension": np.float32(0.7312468),
        "aggression_rhythm": np.float32(0.8567891),
        "duration_sec": 180.0,
        "intro_end_sec": 16.0,
        "outro_start_sec": 160.0,
        "energy_curve": np.asarray([0.2, 0.5, 0.8], dtype=np.float32),
        "energy_curve_hop_sec": 0.5,
        "mfcc_mean": np.arange(13, dtype=np.float32),
        "chroma_mean": np.arange(12, dtype=np.float32) / 12.0,
        "spectral_contrast_mean": np.arange(7, dtype=np.float32) / 7.0,
        "onset_frames": np.asarray([0, 10, 20], dtype=np.int64),
        "chord_sequence": ["Am", "F", "C"],
        "chord_events": [{"label": "Am", "start_sec": 0.0, "end_sec": 8.0}],
        "tempo_curve": np.asarray([128.0, 128.1], dtype=np.float32),
        "downbeats": np.asarray([0, 43], dtype=np.int64),
        "segments": [{"start_sec": 0.0, "end_sec": 16.0, "energy": 0.4}],
        "loudness_curve": np.asarray([-10.0, -9.5], dtype=np.float32),
        "embedding": np.linspace(0.05, 0.95, 48, dtype=np.float32),
        "embedding_version": 99,
        "fingerprint": base64.b64encode(b"\x01\x00\x00\x00\x02\x00\x00\x00").decode("ascii"),
        "fingerprint_version": 7,
        "provenance": {
            "schema_version": 6,
            "bpm_min": 70.0,
            "bpm_max": 180.0,
            "sample_rate": 22_050,
            "hop_length": 512,
            "future_analyzer_parameter": "accepted",
        },
    }


def _prepare(
    analysis: dict[str, object],
):
    return prepare_sonara_write(
        _candidate(),
        analysis,
        analyzed_at="2026-07-23T12:00:00.000000Z",
    )


def test_complete_analyzer_result_becomes_one_typed_sonara_write() -> None:
    analysis = _analysis()

    write = _prepare(analysis)

    assert write.target.track_id == 7
    assert write.core.detected_bpm == 128.0
    assert write.core.beat_count == 3
    assert write.core.analysis_schema_version == 6
    assert write.embedding is not None
    assert write.embedding.family == "sonara"
    assert write.embedding.vector.dtype == np.dtype("<f4")
    assert write.embedding.vector.shape == (48,)
    assert np.array_equal(write.embedding.vector, analysis["embedding"])
    assert write.outputs == (
        AnalysisOutput("sonara", "core"),
        AnalysisOutput("sonara", "timeline"),
        AnalysisOutput("sonara", "embedding"),
        AnalysisOutput("sonara", "fingerprint"),
    )
    assert write.fingerprint is not None
    assert write.fingerprint.value == "AQAAAAIAAAA="
    assert write.fingerprint.version == 7
    assert write.timeline is not None
    assert (write.timeline.sample_rate_hz, write.timeline.hop_length) == (22_050, 512)
    assert json.loads(write.timeline.payload_json) == {
        "beats": [0, 22, 43],
        "onsets": [0, 10, 20],
        "chord_events": [{"end_sec": 8.0, "label": "Am", "start_sec": 0.0}],
        "downbeats": [0, 43],
        "energy_curve": [float(np.float32(0.2)), 0.5, float(np.float32(0.8))],
        "energy_curve_hop_seconds": 0.5,
        "loudness_curve": [-10.0, -9.5],
        "segments": [{"end_sec": 16.0, "energy": 0.4, "start_sec": 0.0}],
        "tempo_curve": [128.0, float(np.float32(128.1))],
    }
    assert not hasattr(write, "similarity_embedding")

    analysis["onset_frames"] = np.asarray([], dtype=np.int64)
    assert _prepare(analysis).timeline.payload["onsets"] == []
    for invalid_onsets in (None, [0, 1.5]):
        analysis["onset_frames"] = invalid_onsets
        with pytest.raises(ValueError, match="onset_frames|timeline.onsets"):
            _prepare(analysis)


def test_repository_saves_sonara_core_and_embedding_together(tmp_path: Path) -> None:
    database = LibraryDatabase(tmp_path / "library.sqlite")
    track_uuid = str(uuid.UUID(int=3))
    file_path = tmp_path / "track.wav"
    with closing(database.connect()) as connection, connection:
        track_id = int(
            connection.execute(
                """
                INSERT INTO tracks(
                    track_uuid, file_path, file_size_bytes, file_modified_ns,
                    last_scanned_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    track_uuid,
                    file_path.as_posix(),
                    123_456,
                    456_789,
                    "2026-07-23T12:00:00.000000Z",
                    "2026-07-23T12:00:00.000000Z",
                    "2026-07-23T12:00:00.000000Z",
                ),
            ).lastrowid
        )
    candidate = AnalysisCandidate(
        target=AnalysisTarget(
            catalog_uuid=database.catalog_uuid,
            track_id=track_id,
            track_uuid=track_uuid,
        ),
        file_path=file_path.as_posix(),
        file_size_bytes=123_456,
        file_modified_ns=456_789,
        missing_outputs=(
            AnalysisOutput("sonara", "core"),
            AnalysisOutput("sonara", "embedding"),
            AnalysisOutput("sonara", "fingerprint"),
        ),
    )
    write = prepare_sonara_write(
        candidate,
        _analysis(),
        analyzed_at="2026-07-23T12:00:00.000000Z",
    )

    result = database.save_sonara_results(
        (write,), bpm_range=database.claim_sonara_analysis_range((70.0, 180.0))
    )

    assert result[0].ok
    with closing(database.connect()) as connection:
        core = connection.execute(
            """
            SELECT analysis_schema_version
            FROM sonara_features
            WHERE track_id = ?
            """,
            (track_id,),
        ).fetchone()
        embedding = connection.execute(
            """
            SELECT track_uuid, dim, normalization, embedding_blob
            FROM sonara_embeddings
            WHERE track_id = ?
            """,
            (track_id,),
        ).fetchone()
        fingerprint = connection.execute(
            """
            SELECT track_uuid, fingerprint_version, fingerprint_base64, analyzed_at
            FROM sonara_fingerprints
            WHERE track_id = ?
            """,
            (track_id,),
        ).fetchone()
        timeline = connection.execute(
            """
            SELECT track_uuid, sample_rate_hz, hop_length, timeline_json, analyzed_at
            FROM sonara_timeline
            WHERE track_id = ?
            """,
            (track_id,),
        ).fetchone()
    assert timeline is not None
    assert timeline["track_uuid"] == track_uuid
    assert (timeline["sample_rate_hz"], timeline["hop_length"]) == (22_050, 512)
    assert timeline["timeline_json"] == write.timeline.payload_json
    assert json.loads(timeline["timeline_json"])["onsets"] == [0, 10, 20]
    assert timeline["analyzed_at"] == "2026-07-23T12:00:00.000000Z"
    assert database.list_analysis_candidates(
        (AnalysisOutput("sonara", "timeline"),)
    ) == []
    assert core is not None
    assert core["analysis_schema_version"] == 6
    assert embedding is not None
    assert embedding["track_uuid"] == track_uuid
    assert embedding["dim"] == 48
    assert embedding["normalization"] == "none"
    assert np.array_equal(
        np.frombuffer(embedding["embedding_blob"], dtype="<f4"),
        _analysis()["embedding"],
    )
    assert fingerprint is not None
    assert fingerprint["track_uuid"] == track_uuid
    assert fingerprint["fingerprint_version"] == 7
    assert fingerprint["fingerprint_base64"] == "AQAAAAIAAAA="
    assert fingerprint["analyzed_at"] == "2026-07-23T12:00:00.000000Z"
    detail = database.get_track_detail(track_id)
    assert detail.sonara_core is not None
    assert detail.sonara_core.analysis_schema_version == 6
    assert detail.sonara_bpm == detail.sonara_core.detected_bpm == 128.0
    assert detail.sonara_key_camelot == detail.sonara_core.detected_key_camelot == "8A"
    assert database.list_analysis_candidates(
        (AnalysisOutput("sonara", "fingerprint"),)
    ) == []


def test_repository_rolls_back_core_when_embedding_write_fails(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    database = LibraryDatabase(tmp_path / "library.sqlite")
    track_uuid = str(uuid.UUID(int=4))
    file_path = tmp_path / "track.wav"
    with closing(database.connect()) as connection, connection:
        track_id = int(
            connection.execute(
                """
                INSERT INTO tracks(
                    track_uuid, file_path, file_size_bytes, file_modified_ns,
                    last_scanned_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    track_uuid,
                    file_path.as_posix(),
                    123_456,
                    456_789,
                    "2026-07-23T12:00:00.000000Z",
                    "2026-07-23T12:00:00.000000Z",
                    "2026-07-23T12:00:00.000000Z",
                ),
            ).lastrowid
        )
    candidate = AnalysisCandidate(
        target=AnalysisTarget(
            catalog_uuid=database.catalog_uuid,
            track_id=track_id,
            track_uuid=track_uuid,
        ),
        file_path=file_path.as_posix(),
        file_size_bytes=123_456,
        file_modified_ns=456_789,
        missing_outputs=(
            AnalysisOutput("sonara", "core"),
            AnalysisOutput("sonara", "embedding"),
        ),
    )
    write = prepare_sonara_write(
        candidate,
        _analysis(),
        analyzed_at="2026-07-23T12:00:00.000000Z",
    )

    def fail_embedding_write(**_kwargs: object) -> None:
        raise RuntimeError("forced embedding failure")

    monkeypatch.setattr(
        db_analysis,
        "write_valid_embedding_in_transaction",
        fail_embedding_write,
    )

    result = database.save_sonara_results(
        (write,), bpm_range=database.claim_sonara_analysis_range((70.0, 180.0))
    )

    assert not result[0].ok
    assert "forced embedding failure" in str(result[0].error)
    with closing(database.connect()) as connection:
        core_count = connection.execute(
            "SELECT COUNT(*) FROM sonara_features WHERE track_id = ?",
            (track_id,),
        ).fetchone()[0]
        embedding_count = connection.execute(
            "SELECT COUNT(*) FROM sonara_embeddings WHERE track_id = ?",
            (track_id,),
        ).fetchone()[0]
    assert core_count == 0
    assert embedding_count == 0


def test_detected_bpm_preserves_sonara_precision() -> None:
    analysis = _analysis()
    analysis["bpm"] = np.float32(128.125)

    write = _prepare(analysis)

    assert write.core.detected_bpm == float(np.float32(128.125))


def test_aggression_values_preserve_sonara_precision() -> None:
    analysis = _analysis()

    write = _prepare(analysis)

    for field_name in (
        "aggression_score",
        "aggression_confidence",
        "aggression_forcefulness",
        "aggression_harshness",
        "aggression_tension",
        "aggression_rhythm",
    ):
        assert getattr(write.core, field_name) == float(analysis[field_name])


def test_aggression_score_preserves_sonara_abstention() -> None:
    analysis = _analysis()
    analysis["aggression_score"] = None
    analysis["aggression_confidence"] = np.float32(0.0)

    write = _prepare(analysis)

    assert write.core.aggression_score is None
    assert write.core.aggression_confidence == 0.0


def test_unknown_future_analyzer_fields_do_not_gate_conversion() -> None:
    analysis = _analysis()
    analysis["new_sonara_field"] = {"future": True}
    provenance = analysis["provenance"]
    assert isinstance(provenance, dict)
    provenance["future_analyzer_parameter"] = {"enabled": True}

    write = _prepare(analysis)

    assert write.core.vocal_probability == pytest.approx(0.3)
    assert write.outputs == (
        AnalysisOutput("sonara", "core"),
        AnalysisOutput("sonara", "timeline"),
        AnalysisOutput("sonara", "embedding"),
        AnalysisOutput("sonara", "fingerprint"),
    )


@pytest.mark.parametrize(
    "value",
    [np.float32(1.001), np.float32(-0.001)],
)
def test_unit_interval_values_inside_epsilon_are_clamped(value: np.float32) -> None:
    analysis = _analysis()
    analysis["energy"] = value

    write = _prepare(analysis)

    assert write.core.energy_score == (1.0 if value > 0 else 0.0)


@pytest.mark.parametrize(
    "value",
    [
        np.nextafter(np.float32(1.001), np.float32(np.inf)),
        np.nextafter(np.float32(-0.001), np.float32(-np.inf)),
    ],
)
def test_unit_interval_values_outside_epsilon_are_rejected(
    value: np.float32,
) -> None:
    analysis = _analysis()
    analysis["energy"] = value

    with pytest.raises(ValueError, match="allowed epsilon"):
        _prepare(analysis)


@pytest.mark.parametrize(
    ("field_name", "value", "message"),
    [
        ("mfcc_mean", np.zeros(12, dtype=np.float32), "mfcc_mean"),
        ("chroma_mean", np.zeros((1, 12), dtype=np.float32), "chroma_mean"),
        ("mel_bands_mean", np.zeros(127, dtype=np.float32), "mel_bands_mean"),
    ],
)
def test_fixed_shape_outputs_reject_wrong_shapes(
    field_name: str,
    value: np.ndarray,
    message: str,
) -> None:
    analysis = _analysis()
    analysis[field_name] = value

    with pytest.raises(ValueError, match=message):
        _prepare(analysis)


def test_embedding_rejects_non_finite_values_during_analysis_write() -> None:
    analysis = _analysis()
    analysis["embedding"] = np.full(48, np.nan, dtype=np.float32)

    with pytest.raises(ValueError, match="embedding contains non-finite values"):
        _prepare(analysis)


def test_track_and_generation_are_copied_from_candidate_not_analyzer_payload() -> None:
    analysis = _analysis()
    analysis["track_id"] = 999

    write = _prepare(analysis)

    assert write.target.track_id == 7
    assert write.core.track_id == 7


@pytest.mark.parametrize(
    ("field_name", "bad_value", "message"),
    [
        # Anchored to the range the fixture's own run analysed with, so changing
        # the default analysis range does not turn this into a failing test.
        (
            "bpm",
            float(_analysis()["provenance"]["bpm_max"]) + 20.0,
            f"at most {float(_analysis()['provenance']['bpm_max'])}",
        ),
        ("energy_level", 11, "at most 10"),
        ("duration_sec", float("nan"), "finite number"),
        ("intro_end_sec", 181.0, "must not exceed duration"),
        ("downbeats", [22, 30], "subset of timeline.beats"),
        ("stereo_correlation_mean", 1.5, "at most 1.0"),
        # The analysed tempo range must be positive and span at least an octave.
        (
            "provenance",
            {"schema_version": 6, "bpm_min": 0.0, "bpm_max": 180.0, "sample_rate": 22_050, "hop_length": 512},
            "bpm_min must be greater than 0",
        ),
        (
            "provenance",
            {"schema_version": 6, "bpm_min": 70.0, "bpm_max": 138.0, "sample_rate": 22_050, "hop_length": 512},
            "bpm_max must be at least 139",
        ),
    ],
)
def test_representative_scalar_invariants_are_strict(
    field_name: str,
    bad_value: object,
    message: str,
) -> None:
    analysis = _analysis()
    analysis[field_name] = bad_value

    with pytest.raises(ValueError, match=message):
        _prepare(analysis)


@pytest.mark.parametrize(
    ("field_name", "bad_value", "message"),
    [
        (
            "bpm_candidates",
            [{"rank": 1, "bpm": 128.0, "score": 0.95}],
            r"raw \(bpm, score\) pairs",
        ),
        (
            "bpm_candidates",
            [(128.0, 0.5), (127.0, 0.8)],
            "descending score",
        ),
        (
            "key_candidates",
            [("C major", "8B", 0.87)],
            "match the detected key",
        ),
        (
            "key_candidates",
            [("A minor", "8A", 1.01)],
            "allowed epsilon",
        ),
    ],
)
def test_candidate_lists_preserve_shape_order_and_detected_key_invariants(
    field_name: str,
    bad_value: object,
    message: str,
) -> None:
    analysis = _analysis()
    analysis[field_name] = bad_value

    with pytest.raises(ValueError, match=message):
        _prepare(analysis)


def test_nested_bounded_values_are_clamped_without_clamping_bpm_scores() -> None:
    analysis = _analysis()
    analysis["energy_curve"] = [-0.0005, 0.5, 1.0005]
    analysis["key_candidates"] = [("A minor", "8A", 1.0005)]
    analysis["segments"] = [
        {"start_sec": 0.0, "end_sec": 16.0, "energy": 1.0005}
    ]
    analysis["bpm_candidates"] = [(128.0, 1.5)]

    write = _prepare(analysis)

    assert write.core.energy_curve_min == 0.0
    assert write.core.energy_curve_max == 1.0
    assert write.timeline is not None
    assert write.timeline.payload["segments"][0]["energy"] == 1.0
    assert json.loads(write.core.key_candidates_json or "null")[0]["score"] == 1.0
    assert json.loads(write.core.bpm_candidates_json or "null")[0]["score"] == 1.5


def _track(database: LibraryDatabase, tmp_path: Path, seed: int):
    with closing(database.connect()) as connection, connection:
        track_id = int(
            connection.execute(
                """
                INSERT INTO tracks(
                    track_uuid, file_path, file_size_bytes, file_modified_ns,
                    last_scanned_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.UUID(int=seed)),
                    (tmp_path / f"track-{seed}.wav").as_posix(),
                    1,
                    1,
                    "2026-07-23T12:00:00.000000Z",
                    "2026-07-23T12:00:00.000000Z",
                    "2026-07-23T12:00:00.000000Z",
                ),
            ).lastrowid
        )
    return track_id


def test_descriptors_are_stored_and_file_level_ones_stay_null_for_decoded_pcm(
    tmp_path: Path,
) -> None:
    database = LibraryDatabase(tmp_path / "library.sqlite")
    bpm_range = database.claim_sonara_analysis_range((70.0, 180.0))
    mel_bands = np.linspace(-40.0, 10.0, 128, dtype=np.float32)
    file_level = {
        "native_sample_rate": 44_100,
        "ebur128_integrated_lufs": -13.25,
        "stereo_correlation_p05": -0.25,
    }
    from_file = {
        **_analysis(),
        **file_level,
        "rms_std": 0.125,
        "spectral_flatness_p90": np.float32(1.0005),
        "mel_bands_mean": mel_bands,
        # An abstaining measure reports its confidence without a value.
        "tuning_offset_cents": None,
        "tuning_confidence": 0.5,
        "time_signature": "N/A",
    }
    # SONARA never reports the file-level groups for FFmpeg-decoded PCM.
    from_pcm = {key: value for key, value in from_file.items() if key not in file_level}

    rows = []
    for seed, analysis in ((21, from_file), (22, from_pcm)):
        track_id = _track(database, tmp_path, seed)
        candidate = AnalysisCandidate(
            target=AnalysisTarget(database.catalog_uuid, track_id, str(uuid.UUID(int=seed))),
            file_path=(tmp_path / f"track-{seed}.wav").as_posix(),
            file_size_bytes=1,
            file_modified_ns=1,
            missing_outputs=(AnalysisOutput("sonara", "core"),),
        )
        write = prepare_sonara_write(candidate, analysis, analyzed_at="2026-07-23T12:00:00.000000Z")
        assert database.save_sonara_results((write,), bpm_range=bpm_range)[0].ok
        with closing(database.connect()) as connection:
            rows.append(
                connection.execute(
                    "SELECT * FROM sonara_features WHERE track_id = ?", (track_id,)
                ).fetchone()
            )

    stored, recovered = rows
    assert stored["rms_std"] == recovered["rms_std"] == 0.125
    assert stored["spectral_flatness_p90"] == 1.0
    assert np.array_equal(np.frombuffer(stored["mel_bands_mean_blob"], dtype="<f4"), mel_bands)
    assert (stored["tuning_offset_cents"], stored["tuning_confidence"]) == (None, 0.5)
    assert stored["time_signature"] == "N/A"
    assert {key: stored[key] for key in file_level} == file_level
    assert {key: recovered[key] for key in file_level} == dict.fromkeys(file_level)


def test_library_claims_one_bpm_range_and_holds_every_later_run_to_it(
    tmp_path: Path,
) -> None:
    """The range belongs to the library: the first job claims it, the rest reuse it."""
    from dj_track_similarity.analysis.jobs import AnalysisJobManager

    database = LibraryDatabase(tmp_path / "library.sqlite")
    manager = AnalysisJobManager(database)

    summary = database.library_summary()
    assert (summary.sonara_bpm_min, summary.sonara_bpm_max) == (None, None)

    # An ML-only job never analyses with the range, so it does not claim one...
    with pytest.raises(ValueError, match="requires at least one track"):
        manager.create_job(models=["maest"])
    # ...a SONARA job refused over another setting claims nothing either...
    with pytest.raises(ValueError, match="Staged SONARA mode requires staging settings"):
        manager.create_job(models=["sonara"], sonara_mode="staged", sonara_bpm_range="79-192")
    # ...and a range narrower than an octave is refused as a setting, both when
    # checked alone and when a job would claim it.
    with pytest.raises(ValueError, match="at least twice"):
        manager.check_sonara_range("100-150")
    with pytest.raises(ValueError, match="at least twice"):
        manager.resolve_sonara_range("100-150")
    summary = database.library_summary()
    assert (summary.sonara_bpm_min, summary.sonara_bpm_max) == (None, None)

    manager.create_job(models=["sonara"], sonara_bpm_range="79-192")

    summary = database.library_summary()
    assert (summary.sonara_bpm_min, summary.sonara_bpm_max) == (79.0, 192.0)

    # A later run without an explicit range inherits the claimed one.
    manager.create_job(models=["sonara"])
    manager.create_job(models=["sonara"], sonara_bpm_range="mixed-in-key")

    for other in ("rekordbox", "none"):
        with pytest.raises(ValueError, match="Reset SONARA analysis"):
            manager.create_job(models=["sonara"], sonara_bpm_range=other)
    # An ML job is not held to the claimed range either: it fails only for
    # lacking SONARA tracks.
    with pytest.raises(ValueError, match="requires at least one track"):
        manager.create_job(models=["maest"])


def test_only_a_sonara_reset_or_a_library_clear_releases_the_claimed_range(
    tmp_path: Path,
) -> None:
    from dj_track_similarity.analysis.jobs import AnalysisJobManager
    from dj_track_similarity.analysis_models import AnalysisOutput

    database = LibraryDatabase(tmp_path / "library.sqlite")
    manager = AnalysisJobManager(database)
    track_id = _track(database, tmp_path, 11)
    manager.create_job(models=["sonara"], sonara_bpm_range="79-192")

    # Deleting tracks leaves the library's own setting alone.
    identity = database.get_track_identity(track_id)
    assert identity is not None
    database.delete_track(expected=identity)
    summary = database.library_summary()
    assert (summary.sonara_bpm_min, summary.sonara_bpm_max) == (79.0, 192.0)

    # Resetting SONARA Core releases it even though no row was stored.
    database.reset_analysis_outputs((AnalysisOutput("sonara", "core"),))
    summary = database.library_summary()
    assert (summary.sonara_bpm_min, summary.sonara_bpm_max) == (None, None)

    # A job still running under the released range, in this or another
    # process, cannot store into the library: not while it holds no range, and
    # not once a later job claimed another one.
    track_id = _track(database, tmp_path, 12)
    candidate = AnalysisCandidate(
        target=AnalysisTarget(database.catalog_uuid, track_id, str(uuid.UUID(int=12))),
        file_path=(tmp_path / "track-12.wav").as_posix(),
        file_size_bytes=1,
        file_modified_ns=1,
        missing_outputs=(AnalysisOutput("sonara", "core"),),
    )
    write = prepare_sonara_write(candidate, _analysis(), analyzed_at="2026-07-23T12:00:00.000000Z")
    stale = database.save_sonara_results((write,), bpm_range=(79.0, 192.0))
    assert stale[0].error is not None and stale[0].error.endswith(
        f"track_id={track_id} was analysed with BPM range 79-192, "
        "but the library now holds no BPM range claim"
    )
    manager.create_job(models=["sonara"], sonara_bpm_range="70-180")
    assert database.library_summary().sonara_bpm_min == 70.0
    stale = database.save_sonara_results((write,), bpm_range=(79.0, 192.0))
    assert stale[0].error is not None and stale[0].error.endswith(
        f"track_id={track_id} was analysed with BPM range 79-192, "
        "but the library now holds BPM range 70-180"
    )
    assert database.list_analysis_candidates((AnalysisOutput("sonara", "core"),))
    assert database.save_sonara_results((write,), bpm_range=(70.0, 180.0))[0].ok

    # Analysis without a range is a claim of its own, held like any range and
    # released the same way: it is not the unclaimed state.
    database.reset_analysis_outputs((AnalysisOutput("sonara", "core"),))
    manager.create_job(models=["sonara"], sonara_bpm_range="none")
    summary = database.library_summary()
    assert (summary.sonara_bpm_min, summary.sonara_bpm_max, summary.sonara_bpm_range_none) == (None, None, True)
    manager.create_job(models=["sonara"])
    with pytest.raises(ValueError, match="analysed without a BPM range"):
        manager.create_job(models=["sonara"], sonara_bpm_range="mixed-in-key")
    stale = database.save_sonara_results((write,), bpm_range=(70.0, 180.0))
    assert stale[0].error is not None and stale[0].error.endswith(
        f"track_id={track_id} was analysed with BPM range 70-180, "
        "but the library now holds no BPM range"
    )
    # A run without a range carries no bounds in provenance and stores as is.
    unfolded = _analysis()
    unfolded["provenance"] = {
        key: value
        for key, value in unfolded["provenance"].items()
        if key not in ("bpm_min", "bpm_max")
    }
    write = prepare_sonara_write(candidate, unfolded, analyzed_at="2026-07-23T12:00:00.000000Z")
    assert database.save_sonara_results((write,), bpm_range=None)[0].ok

    database.clear_library()
    summary = database.library_summary()
    assert (summary.sonara_bpm_min, summary.sonara_bpm_max, summary.sonara_bpm_range_none) == (None, None, False)
    # The schema takes the same octave as SONARA: Rekordbox's 68-135 spans one.
    assert database.claim_sonara_analysis_range((68.0, 135.0)) == (68.0, 135.0)
