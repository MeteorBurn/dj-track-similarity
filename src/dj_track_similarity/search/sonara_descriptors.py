"""Physical SONARA descriptors of a whole track, grouped into musical facets.

Every value is a SONARA measurement (Core scalars and vectors, Timeline curves)
or fixed arithmetic over one. The Aggression outputs are never read.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass

import numpy as np


# A breakdown is this far below the body of the track for at least this long.
BREAKDOWN_MIN_LU = 6.0
BREAKDOWN_MIN_SECONDS = 12.0


@dataclass(frozen=True, slots=True)
class Facet:
    key: str
    label: str
    weight: float
    description: str


@dataclass(frozen=True, slots=True)
class Descriptor:
    key: str
    facet: str
    label: str
    unit: str
    note: str = ""


# Facet weights are fixed before any search. Tempo and pitch class are the two
# properties a DJ changes on the deck, so they count at a quarter.
FACETS: tuple[Facet, ...] = (
    Facet("groove", "Groove & rhythm", 1.0, "density and regularity of onsets, and where they fall within the beat"),
    Facet("dynamics", "Dynamics & development", 1.0, "loudness, range, breaks and section changes"),
    Facet("spectrum", "Spectrum & texture", 1.0, "brightness, noisiness, contrast in 7 bands"),
    Facet("timbre", "Timbre", 1.0, "spectral envelope, MFCC 1–12; c0 (loudness) is excluded"),
    Facet("harmony", "Harmony & mode", 1.0, "mode from chroma and chords, dissonance, harmonic rhythm, profile from the tonic"),
    Facet("pitch", "Pitch (tonic)", 0.25, "pitch classes without transposition; reduced weight"),
    Facet("tempo", "Tempo", 0.25, "SONARA BPM; reduced weight, SONARA folds octaves"),
)

INTERVALS = ("I", "♭II", "II", "♭III", "III", "IV", "♯IV", "V", "♭VI", "VI", "♭VII", "VII")
PITCH_CLASSES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
_KK_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
_KK_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])

DESCRIPTORS: tuple[Descriptor, ...] = (
    Descriptor("bpm", "tempo", "BPM", "BPM", "SONARA, folded into the library range"),
    Descriptor("onset_density", "groove", "Onset density", "onsets/s"),
    Descriptor("onsets_per_beat", "groove", "Onsets per beat", "count"),
    Descriptor("phase_on", "groove", "Onsets on the beat", "share", "right at the beat"),
    Descriptor("phase_e", "groove", "Onsets on the 2nd 1/16", "share", "a quarter of a beat after the beat"),
    Descriptor("phase_and", "groove", "Onsets on the “and”", "share", "middle of the beat, offbeat"),
    Descriptor("phase_a", "groove", "Onsets on the 4th 1/16", "share", "just before the next beat"),
    Descriptor("ioi_cv", "groove", "Onset irregularity", "CV", "spread of the intervals between onsets"),
    Descriptor("beat_grid_stability", "groove", "Grid stability", "0–1"),
    Descriptor("tempo_variability", "groove", "Tempo drift", "BPM"),
    Descriptor("lufs", "dynamics", "Loudness", "LUFS", "integrated; also depends on mastering"),
    Descriptor("loudness_range", "dynamics", "Loudness range", "LU"),
    Descriptor("dynamic_range", "dynamics", "Dynamic range", "dB"),
    Descriptor("break_share", "dynamics", "Break share", "share", "time in stretches of 12 s or more at least 6 LU below the body"),
    Descriptor("segment_rate", "dynamics", "Section changes", "per minute", "SONARA structure segments"),
    Descriptor("centroid", "spectrum", "Brightness (centroid)", "Hz"),
    Descriptor("bandwidth", "spectrum", "Spectral bandwidth", "Hz"),
    Descriptor("rolloff", "spectrum", "High-end rolloff", "Hz"),
    Descriptor("flatness", "spectrum", "Noisiness (flatness)", "0–1"),
    Descriptor("zcr", "spectrum", "Zero crossings", "0–1"),
    *(Descriptor(f"contrast_{i}", "spectrum", f"Contrast, band {i}", "dB",
                 "low end" if i == 1 else "high end" if i == 7 else "") for i in range(1, 8)),
    *(Descriptor(f"mfcc_{i}", "timbre", f"MFCC {i}", "") for i in range(1, 13)),
    Descriptor("mode_chroma", "harmony", "Majorness from chroma", "r", "correlation with major minus with minor"),
    Descriptor("minor_share", "harmony", "Minor chords", "share", "by time, SONARA chords"),
    Descriptor("chord_entropy", "harmony", "Chord variety", "bits"),
    Descriptor("chord_rate", "harmony", "Chord changes", "per second"),
    Descriptor("dissonance", "harmony", "Dissonance", "0–1"),
    Descriptor("key_clarity", "harmony", "Key clarity", "r", "correlation of chroma with the best template"),
    *(Descriptor(f"interval_{i}", "harmony", f"Degree {INTERVALS[i]}", "share", "chroma from the tonic")
      for i in range(12)),
    *(Descriptor(f"pitch_{i}", "pitch", f"Class {PITCH_CLASSES[i]}", "share") for i in range(12)),
)
DESCRIPTOR_KEYS = tuple(item.key for item in DESCRIPTORS)
FACET_KEYS = tuple(facet.key for facet in FACETS)
FACET_OF = np.array([FACET_KEYS.index(item.facet) for item in DESCRIPTORS])

_CORE_SCALARS = {
    "bpm": "detected_bpm",
    "onset_density": "onset_density_per_second",
    "beat_grid_stability": "beat_grid_stability",
    "tempo_variability": "tempo_variability",
    "lufs": "integrated_loudness_lufs",
    "loudness_range": "loudness_range_lu",
    "dynamic_range": "dynamic_range_db",
    "centroid": "spectral_centroid_hz",
    "bandwidth": "spectral_bandwidth_hz",
    "rolloff": "spectral_rolloff_hz",
    "flatness": "spectral_flatness",
    "zcr": "zero_crossing_rate",
    "dissonance": "dissonance_score",
    "chord_rate": "chord_changes_per_second",
}


@dataclass(frozen=True, slots=True)
class TonalCentre:
    tonic: str
    mode: str


def describe(core: Mapping[str, object], timeline: Mapping[str, object] | None) -> tuple[np.ndarray, TonalCentre]:
    """One track's descriptor vector in ``DESCRIPTOR_KEYS`` order; unknown values are NaN."""

    values: dict[str, float] = {key: _number(core.get(column)) for key, column in _CORE_SCALARS.items()}
    contrast = _vector(core.get("spectral_contrast_mean_blob"), 7)
    mfcc = _vector(core.get("mfcc_mean_blob"), 13)
    values |= {f"contrast_{i + 1}": contrast[i] for i in range(7)}
    values |= {f"mfcc_{i}": mfcc[i] for i in range(1, 13)}
    tonal, centre = _tonal(_vector(core.get("chroma_mean_blob"), 12))
    values |= tonal
    if timeline is not None:
        duration = _number(core.get("analyzed_duration_seconds"))
        values |= _timeline(timeline, duration)
        breaks = track_breaks(core, timeline)
        if breaks is not None:
            values["break_share"] = sum(end - start for start, end in breaks) / duration
    return np.array([values.get(key, math.nan) for key in DESCRIPTOR_KEYS], dtype=np.float64), centre


def _number(value: object) -> float:
    if value is None:
        return math.nan
    number = float(value)  # type: ignore[arg-type]
    return number if math.isfinite(number) else math.nan


def _vector(value: object, size: int) -> np.ndarray:
    if value is None:
        return np.full(size, math.nan)
    vector = np.asarray(value, dtype=np.float64).reshape(-1)
    return vector if vector.size == size else np.full(size, math.nan)


def _tonal(chroma: np.ndarray) -> tuple[dict[str, float], TonalCentre]:
    total = float(np.sum(chroma))
    if not math.isfinite(total) or total <= 0:
        return {}, TonalCentre("—", "—")
    pcp = chroma / total
    best, major_best, minor_best = (-2.0, 0, "major"), -2.0, -2.0
    for shift in range(12):
        rolled = np.roll(pcp, -shift)
        major = float(np.corrcoef(rolled, _KK_MAJOR)[0, 1])
        minor = float(np.corrcoef(rolled, _KK_MINOR)[0, 1])
        major_best, minor_best = max(major_best, major), max(minor_best, minor)
        best = max(best, (major, shift, "major"), (minor, shift, "minor"))
    rotated = np.roll(pcp, -best[1])
    values = {f"pitch_{i}": float(pcp[i]) for i in range(12)}
    values |= {f"interval_{i}": float(rotated[i]) for i in range(12)}
    values["mode_chroma"] = major_best - minor_best
    values["key_clarity"] = best[0]
    return values, TonalCentre(PITCH_CLASSES[best[1]], best[2])


@dataclass(frozen=True, slots=True)
class LoudnessShape:
    """The smoothed loudness curve, its body level and its breaks as [start, end) samples."""

    loudness: np.ndarray
    hop_seconds: float
    body: float
    breaks: tuple[tuple[int, int], ...]


def loudness_shape(curve: object, duration: float, intro_end: float, outro_start: float) -> LoudnessShape:
    """Find the breaks: long runs well below the level the track holds between intro and outro."""

    loudness = _median_filter(np.asarray(curve, dtype=np.float64))
    if not duration > 0 or not len(loudness) or not np.isfinite(loudness).all():
        raise ValueError("timeline has no usable loudness curve")
    hop = duration / len(loudness)
    times = (np.arange(len(loudness)) + 0.5) * hop
    in_body = (times >= intro_end) & (times <= outro_start)
    if in_body.sum() * hop < 30.0:
        in_body = np.ones(len(loudness), dtype=bool)
    body = float(np.percentile(loudness[in_body], 80))
    quiet = np.concatenate(([False], loudness < body - BREAKDOWN_MIN_LU, [False]))
    edges = np.flatnonzero(quiet[1:] != quiet[:-1])
    breaks = tuple(
        (int(start), int(end))
        for start, end in zip(edges[::2], edges[1::2], strict=True)
        if (end - start) * hop >= BREAKDOWN_MIN_SECONDS
    )
    return LoudnessShape(loudness, hop, body, breaks)


def track_breaks(core: Mapping[str, object], timeline: Mapping[str, object]) -> list[tuple[float, float]] | None:
    """The breaks in seconds; None when the track has no usable loudness curve."""

    duration = _number(core.get("analyzed_duration_seconds"))
    intro_end, outro_start = _number(core.get("intro_end_seconds")), _number(core.get("outro_start_seconds"))
    try:
        shape = loudness_shape(timeline.get("loudness_curve") or [], duration, intro_end, outro_start)
    except ValueError:
        return None
    return [(start * shape.hop_seconds, end * shape.hop_seconds) for start, end in shape.breaks]


def _median_filter(values: np.ndarray, width: int = 5) -> np.ndarray:
    if len(values) < width:
        return values
    padded = np.pad(values, width // 2, mode="edge")
    return np.median(np.lib.stride_tricks.sliding_window_view(padded, width), axis=1)


def _timeline(timeline: Mapping[str, object], duration: float) -> dict[str, float]:
    out: dict[str, float] = {}
    beats = np.asarray(timeline.get("beats") or [], dtype=np.float64)
    onsets = np.asarray(timeline.get("onsets") or [], dtype=np.float64)
    if beats.size >= 8 and onsets.size >= 8:
        inside = onsets[(onsets >= beats[0]) & (onsets < beats[-1])]
        index = np.searchsorted(beats, inside, side="right") - 1
        phase = (inside - beats[index]) / (beats[index + 1] - beats[index])
        bins = np.floor(phase * 4 + 0.5).astype(int) % 4
        shares = np.bincount(bins, minlength=4) / max(len(bins), 1)
        out |= {"phase_on": shares[0], "phase_e": shares[1], "phase_and": shares[2], "phase_a": shares[3]}
        out["onsets_per_beat"] = len(inside) / (beats.size - 1)
    if onsets.size >= 8:
        gaps = np.diff(onsets)
        if np.mean(gaps) > 0:
            out["ioi_cv"] = float(np.std(gaps) / np.mean(gaps))
    segments = timeline.get("segments") or []
    if segments and duration > 0:
        out["segment_rate"] = len(segments) / duration * 60.0  # type: ignore[arg-type]
    weights: dict[str, float] = {}
    for event in timeline.get("chord_events") or []:  # type: ignore[union-attr]
        weights[event["label"]] = weights.get(event["label"], 0.0) + event["end_sec"] - event["start_sec"]
    total = sum(weights.values())
    if total > 0:
        probabilities = np.array([value / total for value in weights.values() if value > 0])
        out["minor_share"] = sum(v for k, v in weights.items() if k.endswith("m")) / total
        out["chord_entropy"] = float(-(probabilities * np.log2(probabilities)).sum())
    return out
