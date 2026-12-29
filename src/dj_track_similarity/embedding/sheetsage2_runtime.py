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

import numba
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
    with _local_modules(path) as module:
        tracker: Any = module("bar_tracker")
        # Upstream caches the compiled tracker beside its source, and this verified copy is deleted after loading.
        # It also runs without the GIL, so several tracks can be tracked at once.
        tracker.viterbi = numba.njit(nogil=True)(tracker.viterbi.py_func)
        return SheetSage2Runtime(module, path, torch.device(device))


@numba.njit(nogil=True)
def _melody_path(pitch, begin, keep, rest, first):
    """Each frame's state on the likeliest path (0 rest, else 1 + key) and whether a note starts there."""
    count, keys = pitch.shape[0], pitch.shape[1] - 1
    # The state before: 0 rest, 1..keys a note's first frame on a key, keys + 1.. the note held.
    came = np.zeros((count, 1 + 2 * keys), dtype=np.int16)
    held = np.full(keys, -np.inf)
    for t in range(1, count):
        top_first, top_held = first.argmax(), held.argmax()
        best, state = rest, 0
        if first[top_first] > best:
            best, state = first[top_first], 1 + top_first
        if held[top_held] > best:
            best, state = held[top_held], 1 + keys + top_held
        came[t, 0] = state
        # No move between keys costs anything, so every new note comes from the same held key, or from a rest.
        source, struck = (held[top_held], 1 + keys + top_held) if held[top_held] > rest else (rest, 0)
        for key in range(keys):
            came[t, 1 + key] = struck
            came[t, 1 + keys + key] = 1 + key if first[key] >= held[key] else 1 + keys + key
            held[key] = max(first[key], held[key]) + keep[t] + pitch[t, 1 + key]
            first[key] = source + begin[t] + pitch[t, 1 + key]
        rest = best + keep[t] + pitch[t, 0]
    path, starts = np.zeros(count, dtype=np.int64), np.zeros(count, dtype=np.bool_)
    best, state = rest, 0
    if first.max() > best:
        best, state = first.max(), 1 + first.argmax()
    if held.max() > best:
        state = 1 + keys + held.argmax()
    for t in range(count - 1, -1, -1):
        path[t] = 0 if state == 0 else 1 + (state - 1) % keys
        starts[t] = 1 <= state <= keys
        state = came[t, state]
    return path, starts


def _line_notes(probs: dict[str, np.ndarray], lowest: int, frame_rate: int, onset_weight: float,
                start_penalty: float) -> list[dict[str, Any]]:
    """Upstream's ``melody.line_notes`` for the pinned decoding, compiled and without the GIL.

    Upstream scores every key-to-key move on every frame; the pinned config leaves those weights at zero.
    """
    pitch = np.log(np.clip(probs["melody_pitch"], 1e-9, 1.0))
    on = np.clip(probs["melody_on"], 1e-6, 1 - 1e-6)
    begin, keep = onset_weight * np.log(on) - start_penalty, onset_weight * np.log1p(-on)
    path, starts = _melody_path(pitch, begin, keep, float(pitch[0, 0] + keep[0]), (pitch[0, 1:] + begin[0]).astype(np.float64))
    onsets = [t for t in range(len(path)) if path[t] > 0 and (starts[t] or path[t] != path[t - 1])]
    times = [(t + 0.5 + float(probs["melody_offset"][t])) / frame_rate for t in onsets]
    notes = []
    for i, t in enumerate(onsets):
        end = t + 1
        while end < len(path) and path[end] == path[t] and not starts[end]:
            end += 1
        finish = times[i + 1] if i + 1 < len(onsets) and onsets[i + 1] == end else end / frame_rate
        notes.append({
            "start": round(times[i], 4), "end": round(max(finish, times[i] + 0.01), 4),
            "pitch": lowest + int(path[t]) - 1, "track": 0 if probs["melody_vocal"][t:end].mean() >= 0.5 else 1,
            "steps": int(probs["note_steps"][t:end].mean(0).argmax()) + 1,
            "pos": int(probs["onset_pos"][t:end].mean(0).argmax()),
        })
    return notes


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
        self._melody_options = config["melody_tracker"]["decoding"] | {
            "lowest": heads.MELODY_LOWEST, "frame_rate": heads.FRAME_RATE,
        }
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
            "keys": self.keys.keys(frames)["keys"], "notes": _line_notes(line, **self._melody_options),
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
