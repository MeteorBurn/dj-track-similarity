from __future__ import annotations

from contextlib import closing
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api_test_support import create_api_client
from sheetsage2_test_support import complete_sheetsage2_write
import dj_track_similarity.api.application as api
from dj_track_similarity.analysis.jobs import AnalysisJobManager
from dj_track_similarity.analysis.pipeline import AnalysisPipelineManager
from dj_track_similarity.analysis_models import AnalysisTarget, EMBEDDING_LAYERS
from dj_track_similarity.database import LibraryDatabase


def _client(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> TestClient:
    return create_api_client(monkeypatch, tmp_path / "library.sqlite")


def _analysis_start(calls: list[dict[str, object]]):
    def start(_manager: AnalysisJobManager, **kwargs: object) -> dict[str, object]:
        calls.append(dict(kwargs))
        return {
            "job_id": "analysis-job",
            "state": "queued",
            **kwargs,
        }

    return start


def test_api_lists_classifier_manifests_with_direct_score_counts(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    classifiers = [
        {
            "classifier_key": "voice_presence",
            "name": "Voice Presence",
            "is_scoring_compatible": True,
        }
    ]
    monkeypatch.setattr(api, "promoted_classifiers", lambda: classifiers)

    def score_counts(
        _database: LibraryDatabase,
        classifier_keys: tuple[str, ...],
    ) -> dict[str, int]:
        assert classifier_keys == ("voice_presence",)
        return {"voice_presence": 1}

    monkeypatch.setattr(LibraryDatabase, "classifier_score_counts", score_counts)

    response = _client(monkeypatch, tmp_path).get("/api/classifiers")

    assert response.status_code == 200
    assert response.json() == [{**classifiers[0], "scored_tracks": 1}]


def test_api_starts_selected_ml_job_without_classifier_fields(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[dict[str, object]] = []
    monkeypatch.setattr(AnalysisJobManager, "start", _analysis_start(calls))
    response = _client(monkeypatch, tmp_path).post(
        "/api/analysis/jobs",
        json={
            "models": ["maest", "muq", "sheetsage2", "mert_v2"],
            "limit": 0,
            "device": "cpu",
            "top_k": 4,
            "track_batch_size": 5,
            "inference_batch_size": 18,
        },
    )

    assert response.status_code == 200
    assert set(response.json()["models"]) == {"maest", "mert_v2", "sheetsage2", "muq"}
    assert "classifier_keys" not in response.json()
    assert calls == [
        {
            "models": response.json()["models"],
            "limit": 0,
            "track_batch_size": 5,
            "inference_batch_size": 18,
            "sonara_batch_size": 32,
            "sonara_bpm_range": None,
            "device": "cpu",
            "top_k": 4,
        }
    ]


def test_api_rejects_classifier_scoring_inside_audio_job(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    response = _client(monkeypatch, tmp_path).post(
        "/api/analysis/jobs",
        json={"models": ["muq"], "classifier_keys": ["voice_presence"]},
    )

    assert response.status_code == 422


def test_api_sonara_job_uses_default_outputs_and_keeps_native_batch_size(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[dict[str, object]] = []
    monkeypatch.setattr(AnalysisJobManager, "start", _analysis_start(calls))
    client = _client(monkeypatch, tmp_path)

    defaulted = client.post(
        "/api/analysis/jobs",
        json={"models": ["sonara"], "limit": 0},
    )
    obsolete = client.post(
        "/api/analysis/jobs",
        json={
            "models": ["sonara"],
            "limit": 0,
            "sonara_outputs": ["fingerprint"],
            "sonara_batch_size": 12,
        },
    )

    assert defaulted.status_code == 200
    assert "sonara_outputs" not in defaulted.json()
    assert defaulted.json()["sonara_batch_size"] == 32
    assert obsolete.status_code == 422
    assert len(calls) == 1
    assert "sonara_outputs" not in calls[0]


def test_api_pipeline_starts_ml_with_direct_settings(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    captured: list[dict[str, object]] = []

    def start(
        _manager: AnalysisPipelineManager,
        **kwargs: object,
    ) -> dict[str, object]:
        captured.append(dict(kwargs))
        return {"job_id": "pipeline-job", "state": "queued"}

    monkeypatch.setattr(AnalysisPipelineManager, "start", start)
    response = _client(monkeypatch, tmp_path).post(
        "/api/analysis/pipelines",
        json={
            "stage": "ml",
            "limit": 0,
            "ml": {
                "models": ["muq"],
                "device": "cpu",
                "top_k": 3,
                "track_batch_size": 2,
                "inference_batch_size": 4,
            },
        },
    )

    assert response.status_code == 200
    assert captured == [
        {
            "stage": "ml",
            "limit": 0,
            "sonara": {},
            "ml": {
                "models": ["muq"],
                "device": "cpu",
                "top_k": 3,
                "track_batch_size": 2,
                "inference_batch_size": 4,
                "mode": "direct",
                "ml_staging_config": None,
            },
        }
    ]


def test_api_pipeline_builds_staged_ml_settings(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    captured: list[dict[str, object]] = []
    staging_root = tmp_path / "ml-staging"
    staging_root.mkdir()

    def start(_manager: AnalysisPipelineManager, **kwargs: object) -> dict[str, object]:
        captured.append(dict(kwargs))
        return {"job_id": "pipeline-job", "state": "queued"}

    monkeypatch.setattr(AnalysisPipelineManager, "start", start)
    response = _client(monkeypatch, tmp_path).post(
        "/api/analysis/pipelines",
        json={
            "stage": "ml",
            "ml": {
                "models": ["sheetsage2"],
                "device": "cpu",
                "top_k": 3,
                "track_batch_size": 2,
                "inference_batch_size": 4,
                "mode": "staged",
                "staged": {
                    "folder": str(staging_root),
                    "copy_workers": 3,
                    "decode_workers": 5,
                    "stage_size": 40,
                    "inference_batch_size": 4,
                },
            },
        },
    )

    assert response.status_code == 200
    settings = captured[0]["ml"]
    assert isinstance(settings, dict)
    assert settings["models"] == ["sheetsage2"]
    assert settings["mode"] == "staged"
    staging = settings["ml_staging_config"]
    assert staging.root == staging_root
    assert staging.copy_workers == 3
    assert staging.decode_workers == 5
    assert staging.stage_size == 40
    assert staging.inference_batch_size == 4


def test_api_pipeline_rejects_unknown_ml_staged_setting(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    staging_root = tmp_path / "ml-staging"
    staging_root.mkdir()

    response = _client(monkeypatch, tmp_path).post(
        "/api/analysis/pipelines",
        json={
            "stage": "ml",
            "ml": {
                "models": ["muq"],
                "mode": "staged",
                "staged": {
                    "folder": str(staging_root),
                    "copy_workers": 4,
                    "decode_workers": 4,
                    "stage_size": 64,
                    "inference_batch_size": 16,
                    "unexpected": True,
                },
            },
        },
    )

    assert response.status_code == 422
    # The second "ml" is the stage tag Pydantic adds for the discriminated union.
    assert response.json()["detail"][0]["loc"] == ["body", "ml", "ml", "staged", "unexpected"]
    assert response.json()["detail"][0]["type"] == "extra_forbidden"


def test_api_pipeline_accepts_only_its_own_stage_settings(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    captured: list[dict[str, object]] = []

    def start(_manager: AnalysisPipelineManager, **kwargs: object) -> dict[str, object]:
        captured.append(dict(kwargs))
        return {"job_id": "pipeline-job", "state": "queued"}

    monkeypatch.setattr(AnalysisPipelineManager, "start", start)
    client = _client(monkeypatch, tmp_path)
    classifiers = client.post(
        "/api/analysis/pipelines",
        json={
            "stage": "classifiers",
            "limit": 0,
            "ml": {
                "models": ["muq"],
                "device": "cpu",
                "top_k": 3,
                "track_batch_size": 2,
                "inference_batch_size": 4,
            },
            "classifiers": {"classifier_keys": ["voice_presence"]},
        },
    )
    # SONARA and ML never share a run: the other layer's block is refused,
    # not silently dropped.
    ml_with_sonara = client.post(
        "/api/analysis/pipelines",
        json={
            "stage": "ml",
            "ml": {"models": ["muq"], "device": "cpu"},
            "sonara": {"bpm_range": "70-140"},
        },
    )
    sonara_with_ml = client.post(
        "/api/analysis/pipelines",
        json={"stage": "sonara", "sonara": {"mode": "direct"}, "ml": {"mode": "staged"}},
    )

    assert classifiers.status_code == 422
    for response, other_layer in ((ml_with_sonara, "sonara"), (sonara_with_ml, "ml")):
        assert response.status_code == 422
        error = response.json()["detail"][0]
        assert error["loc"][-1] == other_layer
        assert error["type"] == "extra_forbidden"
    assert captured == []


def test_api_pipeline_builds_staged_sonara_settings(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    captured: list[dict[str, object]] = []
    staging_root = tmp_path / "staging"
    staging_root.mkdir()

    def start(_manager: AnalysisPipelineManager, **kwargs: object) -> dict[str, object]:
        captured.append(dict(kwargs))
        return {"job_id": "pipeline-job", "state": "queued"}

    monkeypatch.setattr(AnalysisPipelineManager, "start", start)
    response = _client(monkeypatch, tmp_path).post(
        "/api/analysis/pipelines",
        json={
            "stage": "sonara",
            "sonara": {
                "mode": "staged",
                "direct_batch_size": 8,
                "staged": {
                    "folder": str(staging_root),
                    "processes": 4,
                    "threads": 4,
                    "batch_size": 4,
                    "stage_size": 32,
                },
            },
        },
    )

    assert response.status_code == 200
    settings = captured[0]["sonara"]
    assert isinstance(settings, dict)
    assert settings["mode"] == "staged"
    assert settings["batch_size"] == 4
    staging = settings["staging_config"]
    assert staging.root == staging_root
    assert staging.processes == 4
    assert staging.rayon_threads == 4
    assert staging.max_native_batch_size == 4
    assert staging.stage_size == 32


def test_api_pipeline_builds_direct_sonara_settings_without_staging_folder(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    captured: list[dict[str, object]] = []

    def start(_manager: AnalysisPipelineManager, **kwargs: object) -> dict[str, object]:
        captured.append(dict(kwargs))
        return {"job_id": "pipeline-job", "state": "queued"}

    monkeypatch.setattr(AnalysisPipelineManager, "start", start)
    response = _client(monkeypatch, tmp_path).post(
        "/api/analysis/pipelines",
        json={
            "stage": "sonara",
            "sonara": {
                "mode": "direct",
                "direct_batch_size": 12,
                "staged": {
                    "folder": "",
                    "processes": 4,
                    "threads": 4,
                    "batch_size": 4,
                    "stage_size": 32,
                },
            },
        },
    )

    assert response.status_code == 200
    settings = captured[0]["sonara"]
    assert isinstance(settings, dict)
    assert settings == {
        "mode": "direct",
        "batch_size": 12,
        "bpm_range": None,
        "staging_config": None,
    }


def test_api_pipeline_requires_selected_folder_for_staged_sonara(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    response = _client(monkeypatch, tmp_path).post(
        "/api/analysis/pipelines",
        json={
            "stage": "sonara",
            "sonara": {
                "mode": "staged",
                "direct_batch_size": 8,
                "staged": {
                    "folder": "",
                    "processes": 4,
                    "threads": 4,
                    "batch_size": 4,
                    "stage_size": 32,
                },
            },
        },
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "Choose a staging folder before starting Staged Mode"


def test_api_reset_uses_current_analysis_family_and_rejects_legacy_payload(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    client = _client(monkeypatch, tmp_path)

    reset = client.post("/api/analysis/reset", json={"analysis_family": "mert_v2"})
    legacy = client.post("/api/analysis/reset", json={"adapter": "muq"})

    assert reset.status_code == 200
    assert reset.json() == {
        "feature_rows_deleted": 0,
        "embedding_rows_deleted": 0,
        "classifier_rows_deleted": 0,
    }
    assert legacy.status_code == 422

    # One SONARA run writes four outputs under one BPM range, so a SONARA
    # reset must not leave Timeline, embedding or fingerprint looking current.
    database = LibraryDatabase(tmp_path / "library.sqlite")
    sonara_tables = ("sonara_features", "sonara_timeline", "sonara_embeddings", "sonara_fingerprints")
    track_uuid = "00000000-0000-0000-0000-000000000009"
    stamp = "2026-09-15T00:00:00Z"
    path = tmp_path / "track.wav"
    path.write_bytes(b"x")
    stat = path.stat()
    with closing(database.connect()) as connection, connection:
        track_id = connection.execute(
            "INSERT INTO tracks(track_uuid, file_path, file_size_bytes, file_modified_ns, "
            "last_scanned_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (track_uuid, path.as_posix(), stat.st_size, stat.st_mtime_ns, stamp, stamp, stamp),
        ).lastrowid
        connection.execute(
            "INSERT INTO sonara_features(track_id, mfcc_mean_blob, chroma_mean_blob, "
            "spectral_contrast_mean_blob, analysis_schema_version, analyzed_at) VALUES (?, ?, ?, ?, 6, ?)",
            (track_id, bytes(52), bytes(48), bytes(28), stamp),
        )
        connection.execute(
            "INSERT INTO sonara_timeline VALUES (?, ?, 22050, 512, '{}', ?)",
            (track_id, track_uuid, stamp),
        )
        connection.execute(
            "INSERT INTO sonara_embeddings VALUES (?, ?, 48, 'none', ?, ?)",
            (track_id, track_uuid, bytes(192), stamp),
        )
        connection.execute(
            "INSERT INTO sonara_fingerprints VALUES (?, ?, 1, 'AQAAAA==', ?)",
            (track_id, track_uuid, stamp),
        )

    sonara = client.post("/api/analysis/reset", json={"analysis_family": "sonara"})

    assert sonara.status_code == 200
    assert sonara.json() == {
        "feature_rows_deleted": 3,
        "embedding_rows_deleted": 1,
        "classifier_rows_deleted": 0,
    }
    with closing(database.connect()) as connection:
        assert [
            connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            for table in sonara_tables
        ] == [0, 0, 0, 0]

    # A layered family stores one row per layer; its reset counts tracks.
    with closing(database.connect()) as connection, connection:
        connection.executemany(
            "INSERT INTO muq_embeddings(track_id, layer, track_uuid, dim, normalization, "
            "embedding_blob, analyzed_at) VALUES (?, ?, ?, 1024, 'l2', ?, ?)",
            [
                (track_id, layer, track_uuid, bytes(4096), stamp)
                for layer in range(1, EMBEDDING_LAYERS["muq"].count + 1)
            ],
        )

    muq = client.post("/api/analysis/reset", json={"analysis_family": "muq"})

    assert muq.status_code == 200
    assert muq.json() == {
        "feature_rows_deleted": 0,
        "embedding_rows_deleted": 1,
        "classifier_rows_deleted": 0,
    }

    write = complete_sheetsage2_write(
        database, AnalysisTarget(database.catalog_uuid, track_id, track_uuid),
    )
    assert database.save_sheetsage2_results((write,))[0].error is None
    assert client.get("/api/library/summary").json()["sheetsage2"] == 1
    detail = client.get(f"/api/tracks/{track_id}").json()
    assert detail["analysis_coverage"]["sheetsage2"] is True

    sheetsage = client.post("/api/analysis/reset", json={"analysis_family": "sheetsage2"})
    assert sheetsage.status_code == 200
    assert sheetsage.json() == {
        "feature_rows_deleted": 2, "embedding_rows_deleted": 1, "classifier_rows_deleted": 0,
    }
    assert client.get("/api/library/summary").json()["sheetsage2"] == 0
    assert client.get(f"/api/tracks/{track_id}").json()["analysis_coverage"]["sheetsage2"] is False
    with closing(database.connect()) as connection:
        assert [
            connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            for table in ("sheetsage2_timeline", "sheetsage2_features", "sheetsage2_embeddings")
        ] == [0, 0, 0]
