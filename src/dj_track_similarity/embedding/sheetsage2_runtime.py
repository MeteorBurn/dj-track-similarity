"""Offline SheetSage2-Refined: its encoder and frame heads from verified local files, run on whole tracks.

Upstream: anime-song/SheetSage2-Refined; the pinned revisions live in analysis_models.py.
The weights' LICENSE (CC BY-NC 4.0) and the code's LICENSE-CODE (MIT) are required local assets.
One encoder pass feeds every head: beats and bars, melody, sections, and keys with their modes. The token decoder,
the only source of written chords, is not used; the chord head only informs the key head.
"""

from __future__ import annotations

import importlib
import json
import sys
import uuid
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from types import ModuleType
from typing import Any

import numpy as np
import torch


@contextmanager
def _local_modules(path: Path):
    """Load already-verified source directly, without a persistent module cache."""
    name = f"_djts_sheetsage2_{uuid.uuid4().hex}"
    package = ModuleType(name)
    package.__path__ = [str(path)]
    sys.modules[name] = package
    try:
        yield lambda module: importlib.import_module(f"{name}.sheetsage2_refined.{module}")
    finally:
        for key in tuple(sys.modules):
            if key == name or key.startswith(name + "."):
                del sys.modules[key]


def load_local_runtime(path: Path, device: str) -> SheetSage2Runtime:
    import numba

    with _local_modules(path) as module:
        tracker: Any = module("bar_tracker")
        # Upstream caches the compiled tracker beside its source, and this verified copy is deleted after loading.
        # It also runs without the GIL, so several tracks can be tracked at once.
        tracker.viterbi = numba.njit(nogil=True)(tracker.viterbi.py_func)
        return SheetSage2Runtime(module, path, torch.device(device))


class SheetSage2Runtime:
    def __init__(self, module, path: Path, device: torch.device) -> None:
        heads, sections = module("heads"), module("sections")
        config = json.loads((path / "config.json").read_text(encoding="utf-8"))
        self.device = device
        self.keys = module("keys").HeadKeys.load(path, str(device))
        self.sections = self.keys.heads
        self.sections.model, self.sections.priors = sections.load_sections(path / config["section_tracker"]["head"], device)
        self.sections.decoding = config["section_tracker"]["decoding"]
        beats = module("beats")
        self._encode_windows, self._autocast, self._window = beats.encode_windows, beats.autocast, beats.WINDOW_SECONDS
        self._line_notes = module("melody").line_notes
        self._melody_options = config["melody_tracker"]["decoding"]
        self._chunk, self._line, self._offsets = heads.CHUNK, heads.LINE, heads.OFFSETS
        self._units, self._blocks = heads.UNITS, sections.BLOCKS
        # The sections and the keys would each track the same beats again: ``finish`` tracks them once per track.
        self._track_beats = self.sections.beats.track_probabilities
        self.sections.beats.track_probabilities = lambda probs: probs["tracked"]

    def encode(self, waves: Sequence[torch.Tensor], batch_size: int, check_cancelled) -> Iterator[tuple[int, Any]]:
        """The GPU part: each 24 kHz track's index with its head outputs per window, or with its error.

        Full windows of all the tracks go through the encoder and the heads ``batch_size`` at a time. A track's last,
        shorter window goes alone: the encoder has no padding mask, so padding it would change its output.
        """
        encoder = self.sections.beats.encoder
        size = round(self._window * encoder.config.sample_rate)
        windows: list[list[Any]] = [[] for _ in waves]
        errors: dict[int, Exception] = {}
        full = [(index, start) for index, wave in enumerate(waves) for start in range(0, len(wave) - size + 1, size)]
        for first in range(0, len(full), batch_size):
            check_cancelled()
            batch = full[first : first + batch_size]
            try:
                with self._autocast(self.device):
                    states = encoder(torch.stack([waves[index][start : start + size] for index, start in batch]).to(self.device))
                for (index, _), outputs in zip(batch, self._head_outputs(states, None)):
                    windows[index].append(outputs)
                del states
            except Exception as error:
                errors |= {index: error for index, _ in batch}
        for index, wave in enumerate(waves):
            check_cancelled()
            try:
                if index in errors:
                    raise errors[index]
                for states, keep in self._encode_windows(encoder, wave[len(wave) // size * size :], self.device):
                    windows[index] += self._head_outputs(states, keep)
            except Exception as error:
                yield index, error
            else:
                yield index, windows[index]
            windows[index] = []

    @torch.inference_mode()
    def finish(self, windows: list[dict[str, Any]], duration: float) -> dict[str, Any]:
        """Beats, bars, sections, keys, notes and the 24 layer sums of one track; safe to run in several threads."""
        beat, melody = ({key: torch.cat([window[name][key] for window in windows]) for key in windows[0][name]}
                        for name in ("beat", "melody"))
        probs = {key: beat[key].sigmoid().numpy() for key in ("beat", "downbeat")}
        probs |= {key: beat[key].softmax(-1).numpy() for key in ("bar_beats", "beats_left", "bar_unit")}
        probs |= {key: beat[key].numpy() for key in self._offsets}
        # Stored beat positions are whole eighths, so a bar is never written in sixteenths.
        probs["bar_unit"][:, self._units.index(16)] = 0.0
        line = {key: melody[key].softmax(-1).numpy() for key in self._line}
        line |= {key: melody[key].sigmoid().numpy() for key in ("melody_on", "melody_vocal")}
        line["melody_offset"] = melody["melody_offset"].numpy()
        pitch = line["melody_pitch"]
        frames = {
            "probs": probs, "states": torch.cat([window["groups"] for window in windows]), "pitch": pitch,
            "sung": (1 - pitch[:, 0]) * line["melody_vocal"], "duration": duration,
            "chord": torch.cat([window["chord"] for window in windows]),
        }
        probs["tracked"] = self._track_beats(probs)
        return self.sections.sections(frames) | {
            "keys": self.keys.keys(frames)["keys"], "notes": self._line_notes(line, **self._melody_options),
            "layer_sums": np.sum([window["layer_sums"] for window in windows], axis=0),
        }

    def _head_outputs(self, states: list[torch.Tensor], keep: int | None) -> list[dict[str, Any]]:
        def outputs(head):
            return {key: value[:, :keep].float().cpu() for key, value in head(states, self._chunk).items()}

        beat, melody, chord = (outputs(head) for head in (self.sections.beats.head, self.sections.melody, self.keys.chord))
        result = []
        for item in range(len(states[0])):
            stack = torch.stack([state[item, :keep] for state in states]).float()
            root, bass, tones = (chord[key][item] for key in ("root", "bass", "tones"))
            result.append({
                "layer_sums": stack[1:].sum(1).double().cpu().numpy(),
                "groups": torch.stack([stack[low:high].mean(0) for low, high in self._blocks], 1).half().cpu(),
                "beat": {key: value[item] for key, value in beat.items()},
                "melody": {key: value[item] for key, value in melody.items()},
                "chord": torch.cat([root.softmax(-1), bass.softmax(-1), tones.sigmoid()], -1),
            })
        return result
