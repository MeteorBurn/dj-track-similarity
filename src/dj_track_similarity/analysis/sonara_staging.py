"""Ephemeral SSD staging ownership for SONARA source files."""

from __future__ import annotations

import shutil
import uuid
import os
import time
import logging
from collections import deque
from collections.abc import Callable, Iterable, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, ThreadPoolExecutor, wait
from concurrent.futures.process import BrokenProcessPool
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

from ..analysis_models import AnalysisCandidate
from ..embedding.contracts import EmbeddingCancelledError
from .sonara_runtime import (
    DEFAULT_SONARA_BPM_MAX,
    DEFAULT_SONARA_BPM_MIN,
    SONARA_ANALYSIS_MODE,
    SONARA_SAMPLE_RATE,
    sonara_requested_features,
)
from .staging import (
    DEFERRED_STAGING_CLEANUP_WINERRORS,
    cleanup_orphaned_staging,
)


LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True)
class SonaraStagingConfig:
    """Location and bounded-window settings for one SONARA staging run."""

    root: Path
    stage_size: int = 64
    copy_workers: int = 16
    processes: int = 4
    rayon_threads: int = 5
    max_native_batch_size: int = 8

    def __post_init__(self) -> None:
        root = Path(self.root)
        if not str(root):
            raise ValueError("SONARA staging root must not be empty")
        for name, value in (
            ("stage_size", self.stage_size),
            ("copy_workers", self.copy_workers),
            ("processes", self.processes),
            ("rayon_threads", self.rayon_threads),
            ("max_native_batch_size", self.max_native_batch_size),
        ):
            if isinstance(value, bool) or not isinstance(value, int) or value < 1:
                raise ValueError(f"{name} must be a positive integer")
        object.__setattr__(self, "root", root)


@dataclass(frozen=True)
class StagedSonaraCandidate:
    candidate: AnalysisCandidate
    source_path: Path
    path: Path
    copy_seconds: float = 0.0


@dataclass(frozen=True)
class StagedSonaraResult:
    """One completed staged analysis, keyed by the original candidate."""

    item: StagedSonaraCandidate
    analysis: dict[str, object] | None = None
    error: Exception | None = None
    # A worker process has no log handlers, so it returns the FFmpeg fallback
    # detail and the parent logs it.
    ffmpeg_fallback_detail: str | None = None
    copy_seconds: float = 0.0
    analyze_seconds: float = 0.0
    store_seconds: float = 0.0

    @property
    def used_ffmpeg_fallback(self) -> bool:
        return self.ffmpeg_fallback_detail is not None

    @property
    def candidate(self) -> AnalysisCandidate:
        return self.item.candidate

    @property
    def target(self):
        return self.candidate.target


class SonaraStagingSession:
    """Own staged copies for one job and remove them deterministically."""

    def __init__(self, config: SonaraStagingConfig) -> None:
        self.config = config
        self.path = config.root / f"sonara-stage-{uuid.uuid4().hex}"
        self._created = False

    def __enter__(self) -> SonaraStagingSession:
        cleanup_orphaned_staging(self.config.root, prefix="sonara-stage-")
        self.path.mkdir(parents=True, exist_ok=False)
        (self.path / ".owner").write_text(str(os.getpid()), encoding="ascii")
        self._created = True
        return self

    def __exit__(self, *_: object) -> None:
        self.cleanup()

    def stage(self, candidate: AnalysisCandidate) -> StagedSonaraCandidate:
        if not self._created:
            raise RuntimeError("SONARA staging session is not active")
        source_path = Path(candidate.file_path)
        destination = self.path / f"{candidate.target.track_id}-{source_path.name}"
        started = time.perf_counter()
        try:
            self._copy(source_path, destination)
        except Exception:
            destination.unlink(missing_ok=True)
            raise
        return StagedSonaraCandidate(
            candidate=candidate,
            source_path=source_path,
            path=destination,
            copy_seconds=time.perf_counter() - started,
        )

    @staticmethod
    def _copy(source_path: Path, destination: Path) -> None:
        shutil.copyfile(source_path, destination)

    def release(self, staged: StagedSonaraCandidate) -> None:
        if not staged.path.is_relative_to(self.path):
            raise ValueError("staged path is not owned by this SONARA session")
        try:
            staged.path.unlink(missing_ok=True)
        except OSError as error:
            if getattr(error, "winerror", None) not in DEFERRED_STAGING_CLEANUP_WINERRORS:
                raise
            LOGGER.warning(
                "SONARA staged copy cleanup deferred path=%s error=%s",
                staged.path,
                error,
            )

    def cleanup(self) -> None:
        if self._created:
            shutil.rmtree(self.path, ignore_errors=True)
            self._created = False


def analyze_and_store_staged_sonara(
    repository: Any,
    candidates: Sequence[AnalysisCandidate],
    *,
    config: SonaraStagingConfig,
    analyze_group: Callable[[Sequence[StagedSonaraCandidate]], Iterable[StagedSonaraResult]],
    prepare_write: Callable[[AnalysisCandidate, dict[str, object]], Any],
    store_write: Callable[[Any, Any], Any],
    cancelled: Callable[[], bool] | None = None,
    executor_factory: Callable[[], Any] | None = None,
    result_callback: Callable[[StagedSonaraResult], None] | None = None,
) -> list[StagedSonaraResult]:
    """Run a bounded, barrier-free staged queue and persist completed tracks.

    The caller owns the model worker implementation. This boundary keeps source
    identity in the parent process and releases every staged path after its
    result is handled.
    """

    pending = iter(candidates)
    ready: deque[StagedSonaraCandidate] = deque()
    outcomes: list[StagedSonaraResult] = []
    copy_futures: dict[Future[StagedSonaraCandidate], AnalysisCandidate] = {}
    analysis_futures: dict[Future[tuple[StagedSonaraResult, ...]], tuple[StagedSonaraCandidate, ...]] = {}
    active_limit = config.stage_size

    def complete(result: StagedSonaraResult) -> None:
        # Outcomes live until the job ends, so they must not hold decoded analyses.
        outcomes.append(replace(result, analysis=None))
        if result_callback is not None:
            result_callback(result)

    def new_analyzer() -> Any:
        if executor_factory is not None:
            return executor_factory()
        return ThreadPoolExecutor(max_workers=config.processes)

    # The analyzer is shut down before the copier and the session exit, so no
    # worker still reads a staged copy when the session removes it.
    with SonaraStagingSession(config) as session, ThreadPoolExecutor(
        max_workers=config.copy_workers,
        thread_name_prefix="sonara-stage-copy",
    ) as copier:
        analyzer = new_analyzer()
        exhausted = False

        def fill_window() -> None:
            nonlocal exhausted
            while not exhausted and (
                len(copy_futures)
                + len(ready)
                + sum(len(group) for group in analysis_futures.values())
                < active_limit
            ):
                try:
                    candidate = next(pending)
                except StopIteration:
                    exhausted = True
                    return
                copy_futures[copier.submit(session.stage, candidate)] = candidate

        try:
            fill_window()
            while copy_futures or ready or analysis_futures:
                if cancelled is not None and cancelled():
                    # The job treats only this type as a cancellation.
                    raise EmbeddingCancelledError("SONARA analysis cancelled")
                while ready and len(analysis_futures) < config.processes:
                    group = tuple(
                        ready.popleft()
                        for _ in range(min(config.max_native_batch_size, len(ready)))
                    )
                    try:
                        future = analyzer.submit(_run_group, analyze_group, group)
                    except BrokenProcessPool:
                        # A worker process died. Tracks that were inside the broken
                        # pool fail through their own futures; the remaining tracks
                        # continue on fresh workers instead of ending the job.
                        LOGGER.warning("SONARA staged worker pool broke; starting fresh workers")
                        analyzer.shutdown(wait=True)
                        analyzer = new_analyzer()
                        future = analyzer.submit(_run_group, analyze_group, group)
                    analysis_futures[future] = group

                futures = tuple(copy_futures) + tuple(analysis_futures)
                if not futures:
                    continue
                done, _ = wait(futures, return_when=FIRST_COMPLETED)
                for future in done:
                    if future in copy_futures:
                        candidate = copy_futures.pop(future)
                        try:
                            ready.append(future.result())
                        except Exception as error:
                            complete(
                                StagedSonaraResult(
                                    item=StagedSonaraCandidate(
                                        candidate=candidate,
                                        source_path=Path(candidate.file_path),
                                        path=session.path / "copy-failed",
                                    ),
                                    error=error,
                                )
                            )
                        continue
                    group = analysis_futures.pop(future)
                    try:
                        results = future.result()
                        if len(results) != len(group):
                            raise RuntimeError("SONARA staged worker result count mismatch")
                    except Exception as error:
                        results = tuple(StagedSonaraResult(item=item, error=error) for item in group)
                    for result in results:
                        if result.ffmpeg_fallback_detail is not None:
                            LOGGER.warning(
                                "SONARA analysis recovered through FFmpeg PCM fallback path=%s %s",
                                result.candidate.file_path,
                                result.ffmpeg_fallback_detail,
                            )
                        store_started = time.perf_counter()
                        try:
                            if result.error is None:
                                if result.analysis is None:
                                    raise RuntimeError("SONARA staged worker returned no analysis")
                                write = prepare_write(result.candidate, result.analysis)
                                store_write(repository, write)
                        except Exception as error:
                            result = StagedSonaraResult(
                                item=result.item,
                                # Its traceback frames would keep the analysis alive.
                                error=error.with_traceback(None),
                                ffmpeg_fallback_detail=result.ffmpeg_fallback_detail,
                                copy_seconds=result.copy_seconds,
                                analyze_seconds=result.analyze_seconds,
                            )
                        finally:
                            result = replace(
                                result,
                                store_seconds=time.perf_counter() - store_started,
                            )
                            session.release(result.item)
                        complete(result)
                fill_window()
        finally:
            analyzer.shutdown(wait=True, cancel_futures=True)
    return outcomes


def _run_group(
    analyze_group: Callable[[Sequence[StagedSonaraCandidate]], Iterable[StagedSonaraResult]],
    group: tuple[StagedSonaraCandidate, ...],
) -> tuple[StagedSonaraResult, ...]:
    return tuple(analyze_group(group))


def sonara_process_executor(config: SonaraStagingConfig) -> ProcessPoolExecutor:
    """Create persistent SONARA workers with the benchmarked Rayon setting."""

    return ProcessPoolExecutor(
        max_workers=config.processes,
        initializer=_initialize_sonara_process,
        initargs=(config.rayon_threads,),
    )


def analyze_staged_sonara_group(
    staged: Sequence[StagedSonaraCandidate],
    *,
    bpm_range: tuple[float, float] | None = (DEFAULT_SONARA_BPM_MIN, DEFAULT_SONARA_BPM_MAX),
) -> tuple[StagedSonaraResult, ...]:
    """Analyze one mini-batch inside a persistent child process."""

    from .sonara_features import _analysis_mapping_with_ffmpeg_fallback, _import_sonara

    bpm_min, bpm_max = bpm_range or (None, None)
    started = time.perf_counter()
    sonara = _import_sonara()
    raw_results = sonara.analyze_batch(
        [str(item.path) for item in staged],
        sr=SONARA_SAMPLE_RATE,
        mode=SONARA_ANALYSIS_MODE,
        bpm_min=bpm_min,
        bpm_max=bpm_max,
        features=list(sonara_requested_features()),
    )
    if len(raw_results) != len(staged):
        raise RuntimeError("SONARA staged worker result count mismatch")
    batch_seconds = time.perf_counter() - started
    results: list[StagedSonaraResult] = []
    for item, raw_result in zip(staged, raw_results):
        # A fallback decode and analysis count toward this track's analysis time.
        item_started = time.perf_counter()
        try:
            analysis, fallback_detail = _analysis_mapping_with_ffmpeg_fallback(
                sonara,
                item.candidate,
                raw_result,
                decode_path=str(item.path),
                bpm_min=bpm_min,
                bpm_max=bpm_max,
            )
        except Exception as error:
            results.append(
                StagedSonaraResult(
                    item=item,
                    error=error,
                    copy_seconds=item.copy_seconds,
                    analyze_seconds=batch_seconds / len(staged) + time.perf_counter() - item_started,
                )
            )
            continue
        results.append(
            StagedSonaraResult(
                item=item,
                analysis=analysis,
                ffmpeg_fallback_detail=fallback_detail,
                copy_seconds=item.copy_seconds,
                analyze_seconds=batch_seconds / len(staged) + time.perf_counter() - item_started,
            )
        )
    return tuple(results)


def _initialize_sonara_process(rayon_threads: int) -> None:
    os.environ["RAYON_NUM_THREADS"] = str(rayon_threads)
