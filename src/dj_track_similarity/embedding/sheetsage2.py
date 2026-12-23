"""Local SheetSage2-Refined analysis, with its encoder layers from the same pass."""

from __future__ import annotations

import threading
from collections import deque
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any

import numpy as np

from ..analysis.sheetsage2_features import derive_sheetsage2_features, validate_sheetsage2_timeline
from ..analysis_models import (
    SHEETSAGE2_BASE_MODEL_REVISION, SHEETSAGE2_CHECKPOINT_ID, SHEETSAGE2_CODE_REVISION, SHEETSAGE2_CODE_SHA256,
    SHEETSAGE2_EMBEDDING_DIM, SHEETSAGE2_MODEL_NAME, SHEETSAGE2_MODEL_REVISION, SHEETSAGE2_PREPROCESSING,
    SHEETSAGE2_SNAPSHOT_SHA256,
)
from ..audio.loader import DecodedAudio
from ..runtime import select_torch_device
from .audio import _resample_to
from .contracts import EmbeddingCancelledError
from .loading import _bind_verified_local_snapshot

# A window is 300 s, ten times the other models', and takes about 1 GB of GPU memory, so the shared batch size is capped.
MAX_WINDOW_BATCH = 8
# Threads that turn the heads' outputs into beats, sections, keys and notes while the GPU encodes the next tracks.
FINISH_WORKERS = 4


@dataclass(frozen=True, slots=True)
class SheetSage2AnalysisResult:
    timeline: dict[str, object]
    features: dict[str, object]
    layer_embeddings: tuple[np.ndarray, ...]


class SheetSage2Adapter:
    embedding_key = "sheetsage2"
    model_name = SHEETSAGE2_MODEL_NAME
    model_revision = SHEETSAGE2_MODEL_REVISION
    model_version = model_revision
    checkpoint_filename = "sheetsage2/model.safetensors"
    checkpoint_id = SHEETSAGE2_CHECKPOINT_ID
    checkpoint_sha256 = checkpoint_id.removeprefix("sha256:")
    preprocessing = SHEETSAGE2_PREPROCESSING
    dim = SHEETSAGE2_EMBEDDING_DIM
    target_rate = input_sample_rate = 24_000
    snapshot_sha256 = SHEETSAGE2_SNAPSHOT_SHA256
    code_repository = "https://github.com/anime-song/SheetSage2-Refined"
    code_revision = SHEETSAGE2_CODE_REVISION
    code_sha256 = SHEETSAGE2_CODE_SHA256
    snapshot_files = tuple(name for name, _ in snapshot_sha256 + code_sha256)
    normalization = "l2"
    encoding = "float32-le"

    def __init__(self, device: str | None = None, inference_batch_size: int = 1) -> None:
        self.requested_device = device or "auto"
        self.inference_batch_size = max(1, int(inference_batch_size))
        self.device: str | None = None
        self._load_lock = threading.RLock()
        self._inference_lock = threading.Lock()
        self._model: Any = None
        self._torch: Any = None
        self._torchaudio: Any = None

    def runtime_parameters(self) -> dict[str, object]:
        return {
            "sample_rate_hz": self.target_rate, "window_seconds": 300.0, "channel_downmix": "arithmetic-mean",
            "decoder": "shared-torchcodec-0.17",
            "processor_normalization": "none-preserve-waveform-amplitude",
            "frame_heads": ["beats", "bars", "sections", "melody", "keys-with-modes"],
            "embedding_layers": list(range(1, 25)), "default_layer": 24,
            "layer_pooling": "frame-mean+per-layer-l2", "track_accumulation": "cpu-float64", "dtype": "float32",
            "device_precision": "cuda-bfloat16-forward-autocast-otherwise-float32",
            "model_revision": self.model_revision, "code_revision": self.code_revision,
            "base_model_revision": SHEETSAGE2_BASE_MODEL_REVISION, "checkpoint_filename": self.checkpoint_filename,
            "snapshot_files": self.snapshot_files, "snapshot_sha256": self.snapshot_sha256 + self.code_sha256,
        }

    def preflight(self) -> None:
        self._load_model()

    def _load_model(self) -> None:
        if self._model is not None:
            return
        with self._load_lock:
            if self._model is not None:
                return
            import torch
            import torchaudio
            from .sheetsage2_runtime import load_local_runtime

            device = select_torch_device(torch, self.requested_device)
            with _bind_verified_local_snapshot(
                model_directory="sheetsage2-refined", repo_id=self.model_name, revision=self.model_revision,
                required_files=self.snapshot_files, expected_sha256=self.snapshot_sha256 + self.code_sha256,
                checkpoint_filename=self.checkpoint_filename, expected_checkpoint_sha256=self.checkpoint_sha256,
            ) as snapshot:
                runtime = load_local_runtime(snapshot.path, device)
            self._torch, self._torchaudio = torch, torchaudio
            self.device, self._model = device, runtime

    def analyze_decoded_batch(
        self, decoded_items: Sequence[DecodedAudio], *, cancelled: Callable[[], bool] | None = None,
        result_callback: Callable[[int, SheetSage2AnalysisResult | Exception], None] | None = None,
    ) -> list[SheetSage2AnalysisResult | Exception]:
        _check_cancelled(cancelled)
        self._load_model()
        torch, runtime = self._torch, self._model
        assert torch is not None and runtime is not None
        results: list[Any] = [None] * len(decoded_items)

        def check_cancelled():
            _check_cancelled(cancelled)

        def finish(windows, duration):
            return self._finish_track(duration, runtime.finish(windows, duration))

        def deliver(index, result):
            results[index] = result
            if result_callback is not None:
                result_callback(index, result)

        def deliver_finished(index, future):
            error = future.exception()
            deliver(index, future.result() if error is None else error)

        with self._inference_lock, torch.inference_mode():
            waves, indices = [], []
            for index, decoded in enumerate(decoded_items):
                check_cancelled()
                try:
                    waves.append(self._prepare_audio(decoded))
                    indices.append(index)
                except Exception as error:
                    deliver(index, error)
            pool = ThreadPoolExecutor(FINISH_WORKERS, thread_name_prefix="sheetsage2-finish")
            pending: deque[tuple[int, Any]] = deque()
            try:
                batch_size = min(self.inference_batch_size, MAX_WINDOW_BATCH)
                for position, windows in runtime.encode(waves, batch_size, check_cancelled):
                    if isinstance(windows, Exception):
                        deliver(indices[position], windows)
                    else:
                        duration = waves[position].numel() / self.target_rate
                        pending.append((indices[position], pool.submit(finish, windows, duration)))
                    while pending and pending[0][1].done():
                        deliver_finished(*pending.popleft())
                while pending:
                    check_cancelled()
                    deliver_finished(*pending.popleft())
            finally:
                pool.shutdown(cancel_futures=True)
        return results

    def _prepare_audio(self, decoded: DecodedAudio):
        torch = self._torch
        audio = decoded.audio.to(dtype=torch.float32)
        if audio.ndim != 1 or audio.numel() == 0 or not torch.isfinite(audio).all().item():
            raise ValueError(f"SheetSage2 requires finite nonempty mono audio: {decoded.path}")
        if decoded.sample_rate != self.target_rate:
            audio = _resample_to(audio.unsqueeze(0), source_rate=decoded.sample_rate,
                                 target_rate=self.target_rate, torchaudio=self._torchaudio).squeeze(0)
        if audio.numel() < 1025:
            raise ValueError("SheetSage2 requires at least 1025 samples at 24000 Hz")
        return audio.cpu()

    def _finish_track(self, duration, heads):
        sums = heads["layer_sums"]
        norms = np.linalg.norm(sums, axis=1, keepdims=True)
        if sums.shape != (24, self.dim) or not np.isfinite(norms).all() or np.any(norms == 0):
            raise ValueError("SheetSage2 produced zero or nonfinite layer embeddings")
        timeline = validate_sheetsage2_timeline({
            "duration_s": duration, "model_revision": self.model_revision,
            "base_model_revision": SHEETSAGE2_BASE_MODEL_REVISION,
            "parameters": self.runtime_parameters(),
            "events": _canonical_events(heads, duration),
            "windows": [{"start": start, "end": min(start + 300.0, duration)}
                        for start in np.arange(0.0, duration, 300.0).tolist()],
            "warnings": [],
        })
        return SheetSage2AnalysisResult(timeline, derive_sheetsage2_features(timeline),
                                        tuple((sums / norms).astype(np.float32)))


def _canonical_events(heads, duration: float) -> list[dict[str, object]]:
    """The heads' beats, sections, keys and notes as one ordered event list."""
    found: dict[float, dict[str, Any]] = {}

    def at(time_s) -> dict[str, Any]:
        return found.setdefault(min(max(float(time_s), 0.0), duration), {})

    beats, bars = heads["beats"], [dict(bar) for bar in heads["bars"]]
    if not bars:
        raise ValueError("SheetSage2 found no bars")
    if len(bars) > 1 and bars[-1]["unit"] == bars[-2]["unit"] and bars[-1]["beats"] < bars[-2]["beats"]:
        bars[-1]["beats"] = bars[-2]["beats"]  # the track ends inside its last bar
    beat_bars = np.searchsorted(heads["downbeats"], np.asarray(beats) + 1e-3, side="right") - 1
    position, subbeat, previous = -int((beat_bars < 0).sum()) % bars[0]["beats"], 0, -1
    for time_s, index in zip(beats, beat_bars.tolist()):
        if index != previous:
            position, previous = 0, index
        bar = bars[max(index, 0)]
        at(time_s).update(subbeat=subbeat, rhythm={
            "numerator": bar["beats"], "denominator": bar["unit"],
            "eighth_position": position % bar["beats"] * 8 // bar["unit"], "timestamp_anchor": True,
        })
        position, subbeat = position + 1, subbeat + 16 // bar["unit"]
    for field, intervals, name in (("structure", heads["sections"], "label"), ("key", heads["keys"], "key")):
        for interval in intervals:
            end = min(interval["end"], duration)
            if interval["start"] < end:
                at(interval["start"])[field] = {"label": interval[name], "end_s": end}
    for note in heads["notes"]:
        start, end = max(note["start"], 0.0), min(note["end"], duration)
        if start < end:
            at(start).setdefault("melody", []).append({
                "pitch_midi": int(note["pitch"]), "source_track": "instrumental" if note["track"] else "vocal",
                "start_s": start, "end_s": end, "duration_steps": int(note["steps"]),
            })
    result, subbeat = [], 0
    for time_s, event in sorted(found.items()):
        subbeat = event.pop("subbeat", subbeat)
        result.append({"time_s": time_s, "global_subbeat": subbeat, "source_subbeat": subbeat,
                       "window_index": min(int(time_s // 300), int(np.ceil(duration / 300)) - 1),
                       "timestamp_anchor": "rhythm" in event, **event})
    return result


def _check_cancelled(cancelled) -> None:
    if cancelled is not None and cancelled():
        raise EmbeddingCancelledError("SheetSage2 analysis cancelled")
