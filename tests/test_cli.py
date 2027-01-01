from __future__ import annotations

import logging
import math
import _thread
import sys
import threading
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.responses import PlainTextResponse
from fastapi.testclient import TestClient
from typer.testing import CliRunner

import dj_track_similarity.api.application as api
import dj_track_similarity.cli.application as cli
import dj_track_similarity.cli.analysis as cli_analysis
import dj_track_similarity.cli.progress as cli_progress
from dj_track_similarity.database import LibraryDatabase
from dj_track_similarity.track_models import FileTags, ScannedFile


class _FakeAnalysisManager:
    last_kwargs: dict[str, object] = {}
    last_instance = None

    def __init__(self, _database: LibraryDatabase) -> None:
        type(self).last_instance = self
        self.closed = False
        self.status = SimpleNamespace(
            state="completed",
            total=3,
            processed=3,
            analyzed=2,
            failed=1,
            models=["maest", "mert_v2", "muq", "clap"],
            current_model=None,
            model_progress={},
            device="cpu",
            track_batch_size=8,
            inference_batch_size=16,
            sonara_batch_size=32,
            sonara_bpm_min=70.0,
            sonara_bpm_max=180.0,
            top_k=3,
            avg_seconds_per_track=0.5,
        )

    def create_job(self, **kwargs: object) -> str:
        type(self).last_kwargs = dict(kwargs)
        self.status.models = list(kwargs["models"])
        self.status.track_batch_size = int(kwargs["track_batch_size"])
        self.status.inference_batch_size = int(kwargs["inference_batch_size"])
        self.status.sonara_batch_size = int(kwargs["sonara_batch_size"])
        return "job-1"

    def run_job(self, _job_id: str):
        return self.status

    def get(self, _job_id: str):
        return self.status

    def close(self):
        self.closed = True


def _typed_track(database: LibraryDatabase, path: Path):
    path.write_bytes(b"audio")
    stat = path.stat()
    return database.upsert_scanned_track(
        file=ScannedFile(
            file_path=str(path),
            file_size_bytes=stat.st_size,
            file_modified_ns=stat.st_mtime_ns,
            audio_format="WAV",
        ),
        tags=FileTags(title="Typed CLI Track"),
    ).identity


def test_serve_reports_missing_shared_ffmpeg_without_traceback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        cli,
        "configure_shared_ffmpeg_runtime",
        lambda: (_ for _ in ()).throw(RuntimeError("shared FFmpeg is required")),
    )

    result = CliRunner().invoke(cli.app, ["serve"])

    assert result.exit_code == 1
    assert "shared FFmpeg is required" in result.output
    assert "Traceback" not in result.output


def test_serve_without_database_starts_unselected_and_creates_no_bundle(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    import uvicorn

    log_path = tmp_path / "app.log"
    captured: dict[str, object] = {}
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(cli, "configure_shared_ffmpeg_runtime", lambda: tmp_path)
    monkeypatch.setattr(
        cli,
        "configure_logging",
        lambda **_kwargs: log_path,
    )
    monkeypatch.setattr(
        cli,
        "_db",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(
            AssertionError("_db must not run without --db")
        ),
    )

    def fake_create_app(db_path: Path | None, **kwargs: object) -> object:
        captured["db_path"] = db_path
        captured["create_app_kwargs"] = kwargs
        return PlainTextResponse("served")

    monkeypatch.setattr(api, "create_app", fake_create_app)
    monkeypatch.setattr(
        uvicorn,
        "run",
        lambda application, **kwargs: captured.update(
            application=application,
            uvicorn_kwargs=kwargs,
        ),
    )

    result = CliRunner().invoke(cli.app, ["serve", "--port", "8877"])

    assert result.exit_code == 0
    assert captured["db_path"] is None
    assert captured["create_app_kwargs"] == {
        "log_level": "info",
        "log_track_events": False,
    }
    assert not (tmp_path / "dj-track-similarity.sqlite").exists()
    assert captured["uvicorn_kwargs"]["port"] == 8877
    # A DNS-rebinding page always arrives with its own domain name as Host.
    client = TestClient(captured["application"])
    statuses = {
        host: client.post("/api/database/clear", headers={"host": host}).status_code
        for host in (
            "127.0.0.1:8765",
            "192.168.1.5:5173",
            "[::1]:8765",
            "LOCALHOST:5173",
            "app.localhost",
            "evil.example:8765",
            "127.0.0.1.evil.example",
            "localhost.evil.example",
            "",
        )
    }
    assert [host for host, status in statuses.items() if status == 403] == [
        "evil.example:8765",
        "127.0.0.1.evil.example",
        "localhost.evil.example",
        "",
    ]
    assert set(statuses.values()) == {200, 403}


def test_library_commands_refuse_an_omitted_or_missing_database(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.chdir(tmp_path)
    music_root = tmp_path / "music"
    music_root.mkdir()
    missing_path = tmp_path / "typo.sqlite"

    omitted = CliRunner().invoke(cli.app, ["scan", str(music_root)])
    missing = CliRunner().invoke(
        cli.app, ["scan", str(music_root), "--db", str(missing_path)]
    )

    assert omitted.exit_code == 1
    assert "Choose a library database with --db" in omitted.output
    assert missing.exit_code == 1
    assert f"Library database not found: {missing_path}" in missing.output
    assert list(tmp_path.glob("*.sqlite")) == []


def test_serve_creates_a_missing_database_only_with_create_and_passes_log_config(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    import uvicorn

    db_path = tmp_path / "library.sqlite"
    log_path = tmp_path / "app.log"
    captured: dict[str, object] = {}
    monkeypatch.setattr(cli, "configure_shared_ffmpeg_runtime", lambda: tmp_path)
    monkeypatch.setattr(
        cli,
        "configure_logging",
        lambda **_kwargs: log_path,
    )

    def fake_create_app(
        selected_path: Path | None,
        **kwargs: object,
    ) -> object:
        captured["db_path"] = selected_path
        captured["create_app_kwargs"] = kwargs
        return object()

    monkeypatch.setattr(api, "create_app", fake_create_app)

    def fake_run(application: object, **kwargs: object) -> None:
        captured["application"] = application
        captured["kwargs"] = kwargs

    monkeypatch.setattr(uvicorn, "run", fake_run)

    refused = CliRunner().invoke(cli.app, ["serve", "--db", str(db_path)])

    assert refused.exit_code == 1
    assert f"Library database not found: {db_path}" in refused.output
    assert not db_path.exists()
    assert captured == {}

    result = CliRunner().invoke(
        cli.app,
        [
            "serve",
            "--db",
            str(db_path),
            "--create",
            "--port",
            "8877",
            "--log-level",
            "warning",
        ],
    )

    assert result.exit_code == 0
    assert db_path.is_file()
    assert captured["db_path"] == db_path.resolve()
    kwargs = captured["kwargs"]
    assert kwargs["port"] == 8877
    # A paused streaming response must not keep server shutdown open forever.
    drain_timeout = kwargs["timeout_graceful_shutdown"]
    assert math.isfinite(drain_timeout) and drain_timeout > 0
    log_config = kwargs["log_config"]
    assert log_config["formatters"]["default"]["format"] == "[%(asctime)s] [%(levelname)s] %(message)s"
    assert log_config["loggers"]["uvicorn"]["level"] == "WARNING"


def test_serve_opens_existing_selected_current_database(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    import uvicorn

    db_path = tmp_path / "library.sqlite"
    database = LibraryDatabase(db_path)
    catalog_uuid = database.catalog_uuid
    captured: dict[str, object] = {}
    monkeypatch.setattr(cli, "configure_shared_ffmpeg_runtime", lambda: tmp_path)
    monkeypatch.setattr(
        cli,
        "configure_logging",
        lambda **_kwargs: tmp_path / "app.log",
    )

    def fake_create_app(
        selected_path: Path | None,
        **_kwargs: object,
    ) -> object:
        captured["db_path"] = selected_path
        return object()

    monkeypatch.setattr(api, "create_app", fake_create_app)
    monkeypatch.setattr(uvicorn, "run", lambda *_args, **_kwargs: None)

    result = CliRunner().invoke(cli.app, ["serve", "--db", str(db_path)])

    assert result.exit_code == 0
    assert captured["db_path"] == db_path.resolve()
    assert LibraryDatabase(db_path).catalog_uuid == catalog_uuid


def test_relocate_library_cli_applies_typed_current_path_update(
    tmp_path: Path,
) -> None:
    old_root = tmp_path / "ssd"
    new_root = tmp_path / "archive"
    old_root.mkdir()
    new_root.mkdir()
    old_file = old_root / "track.wav"
    new_file = new_root / "track.wav"
    new_file.write_bytes(b"audio")
    database = LibraryDatabase(tmp_path / "library.sqlite")
    identity = _typed_track(database, old_file)

    result = CliRunner().invoke(
        cli.app,
        [
            "relocate-library",
            str(old_root),
            str(new_root),
            "--apply",
            "--db",
            str(database.path),
        ],
    )

    assert result.exit_code == 0
    assert "dry_run=False" in result.output
    assert "tracks_updated=1" in result.output
    state = database.get_track_file_state(new_file)
    assert state is not None
    assert (state.track_id, state.track_uuid) == (
        identity.track_id,
        identity.track_uuid,
    )


def test_analyze_cli_rejects_unknown_device_before_opening_manager(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(cli_analysis, "AnalysisJobManager", _FakeAnalysisManager)
    _FakeAnalysisManager.last_kwargs = {}

    result = CliRunner().invoke(
        cli.app,
        ["analyze", "--device", "gpu", "--db", str(tmp_path / "library.sqlite")],
    )

    assert result.exit_code != 0
    assert "Unknown torch device: gpu" in result.output
    assert _FakeAnalysisManager.last_kwargs == {}


def test_analyze_cli_passes_separate_ml_batch_sizes(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(cli_analysis, "AnalysisJobManager", _FakeAnalysisManager)
    LibraryDatabase(tmp_path / "library.sqlite")

    result = CliRunner().invoke(
        cli.app,
        [
            "analyze",
            "--models",
            "sheetsage2",
            "--track-batch-size",
            "3",
            "--inference-batch-size",
            "12",
            "--db",
            str(tmp_path / "library.sqlite"),
        ],
    )

    assert result.exit_code == 0
    assert _FakeAnalysisManager.last_kwargs["track_batch_size"] == 3
    assert _FakeAnalysisManager.last_kwargs["inference_batch_size"] == 12
    assert _FakeAnalysisManager.last_kwargs["models"] == ["sheetsage2"]
    assert "track_batch_size=3 inference_batch_size=12" in result.output


def test_analyze_cli_passes_staged_sonara_settings(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(cli_analysis, "AnalysisJobManager", _FakeAnalysisManager)
    _FakeAnalysisManager.last_kwargs = {}
    _FakeAnalysisManager.last_instance = None
    db_path = LibraryDatabase(tmp_path / "library.sqlite").path
    staging_root = tmp_path / "sonara-staging"
    staging_root.mkdir()

    result = CliRunner().invoke(
        cli.app,
        [
            "analyze",
            "--models",
            "sonara",
            "--sonara-staged",
            "--sonara-staging-path",
            str(staging_root),
            "--sonara-processes",
            "4",
            "--sonara-threads",
            "5",
            "--sonara-stage-size",
            "64",
            "--db",
            str(db_path),
        ],
    )

    assert result.exit_code == 0, result.output
    assert _FakeAnalysisManager.last_kwargs["sonara_mode"] == "staged"
    assert _FakeAnalysisManager.last_kwargs["sonara_batch_size"] == 8
    staging = _FakeAnalysisManager.last_kwargs["sonara_staging_config"]
    assert staging.root == staging_root
    assert staging.processes == 4
    assert staging.rayon_threads == 5
    assert staging.max_native_batch_size == 8
    assert staging.stage_size == 64


def test_text_search_cli_rejects_unknown_device_before_loading_adapter(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        cli,
        "adapter_factories",
        lambda: {
            "clap": lambda **_kwargs: (_ for _ in ()).throw(
                AssertionError("adapter should not be constructed")
            )
        },
    )

    result = CliRunner().invoke(
        cli.app,
        ["text-search", "dark techno", "--device", "gpu", "--db", str(tmp_path / "library.sqlite")],
    )

    assert result.exit_code != 0
    assert "Unknown torch device: gpu" in result.output


def test_text_search_cli_writes_adapter_stderr_to_app_log(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    log_path = tmp_path / "app.log"
    db_path = LibraryDatabase(tmp_path / "library.sqlite").path
    monkeypatch.setenv("DJ_TRACK_SIMILARITY_LOG", str(log_path))

    class FakeClapAdapter:
        embedding_key = "clap"

        def __init__(self, **_kwargs: object) -> None:
            print("CLAP CLI adapter stderr", file=sys.stderr)

        def embed_text(self, _query: str) -> np.ndarray:
            return np.array([1.0, 0.0], dtype=np.float32)

    class FakeSearch:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        def search_vector(self, *_args: object, **_kwargs: object) -> list[object]:
            return []

    monkeypatch.setattr(cli, "adapter_factories", lambda: {"clap": FakeClapAdapter})
    monkeypatch.setattr(cli, "embedding_analysis_output", lambda *_args: object())
    monkeypatch.setattr(cli, "SimilaritySearch", FakeSearch)

    result = CliRunner().invoke(
        cli.app,
        ["text-search", "dark techno", "--db", str(db_path)],
    )

    assert result.exit_code == 0
    for handler in logging.getLogger("dj_track_similarity").handlers:
        handler.flush()
    assert "CLAP CLI adapter stderr" in log_path.read_text(encoding="utf-8")


@pytest.mark.parametrize("error_type", [RuntimeError, KeyboardInterrupt])
def test_analyze_cli_joins_worker_before_close_after_progress_failure(
    monkeypatch, tmp_path: Path, error_type,
) -> None:
    progress_failed = threading.Event()
    allow_finish = threading.Event()
    worker_finished = threading.Event()
    close_called = threading.Event()
    waiting = threading.Event()
    interrupted_wait = threading.Event()
    cleanup_interrupted = threading.Event()
    closed_too_soon = []

    class RunningManager(_FakeAnalysisManager):
        def run_job(self, job_id):
            assert allow_finish.wait(5)
            worker_finished.set()
            return super().run_job(job_id)

        def close(self):
            close_called.set()
            assert worker_finished.is_set()
            super().close()

    class ObservedThread(threading.Thread):
        def join(self, timeout=None):
            if timeout is not None:
                waiting.set()
            try:
                return super().join(timeout)
            except KeyboardInterrupt:
                interrupted_wait.set()
                raise

    class CompletionEvent(threading.Event):
        def wait(self, timeout=None):
            if error_type is KeyboardInterrupt and not cleanup_interrupted.is_set():
                cleanup_interrupted.set()
                raise KeyboardInterrupt("cleanup wait interrupted again")
            return super().wait(timeout)

    def fail_progress(*_args):
        if error_type is RuntimeError:
            progress_failed.set()
            raise RuntimeError("progress failed")
        return 0

    def finish_worker():
        try:
            if error_type is KeyboardInterrupt:
                assert waiting.wait(5)
                # Deliver during the real bounded join, as on the pinned
                # CPython runtime, rather than raising from progress rendering.
                threading.Event().wait(0.05)
                _thread.interrupt_main()
                assert interrupted_wait.wait(5)
                assert cleanup_interrupted.wait(5)
            else:
                assert progress_failed.wait(5)
            closed_too_soon.append(close_called.wait(0.1))
        finally:
            allow_finish.set()

    monkeypatch.setattr(cli_analysis, "AnalysisJobManager", RunningManager)
    monkeypatch.setattr(cli_progress, "_write_cli_progress", fail_progress)
    monkeypatch.setattr(cli_progress, "threading", SimpleNamespace(
        Thread=ObservedThread, Event=CompletionEvent,
    ))
    LibraryDatabase(tmp_path / "library.sqlite")
    controller = threading.Thread(target=finish_worker, daemon=True)
    controller.start()
    try:
        result = CliRunner().invoke(cli.app, ["analyze", "--db", str(tmp_path / "library.sqlite")])
    finally:
        allow_finish.set()
        controller.join(5)
    assert not controller.is_alive()
    assert result.exit_code == (130 if error_type is KeyboardInterrupt else 1)
    assert closed_too_soon == [False]
    assert close_called.is_set()
    assert RunningManager.last_instance.closed
