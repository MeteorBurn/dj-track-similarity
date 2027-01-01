"""Audio the SET BUILDER pages listen to: a track's waveform, one seam, one comparison.

Everything is decoded read-only from the source file through the preview
decoder, answered from memory and never written or cached.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import closing
from pathlib import Path
import struct

import numpy as np
import numpy.typing as npt

from .media_preview import PREVIEW_SAMPLE_RATE, AudioPreviewError, _pcm_chunks

Samples = npt.NDArray[np.float32]

WAVE_WINDOW = 2048
WAVE_HOP = PREVIEW_SAMPLE_RATE // 40
WAVE_BANDS_HZ = ((25, 200), (200, 3000), (3000, 16000))
# Band levels of the loudest moments of club tracks: one scale for all, so a quiet track looks quiet.
WAVE_TOP = np.array([610.0, 290.0, 140.0])
SEAM_LEAD_SECONDS = 12.0
SEAM_LEVEL_LUFS = -15.0
PART_SECONDS = 10.0
BASS_HZ = (25, 150)


def read_samples(path: Path, start: float, seconds: float) -> Samples:
    """Stereo samples from *start*; silence stands in for what lies outside the file."""

    wanted = round(seconds * PREVIEW_SAMPLE_RATE)
    lead = min(wanted, max(0, round(-start * PREVIEW_SAMPLE_RATE)))
    blocks: list[Samples] = [np.zeros((2, lead), dtype=np.float32)]
    have = lead
    with closing(_pcm_chunks(path, start=max(0.0, start))) as chunks:
        for chunk in chunks:
            if have >= wanted:
                break
            blocks.append(np.frombuffer(chunk, dtype="<i2").reshape(-1, 2).T.astype(np.float32) / 32768)
            have += blocks[-1].shape[1]
    samples = np.concatenate(blocks, axis=1)[:, :wanted]
    return np.pad(samples, ((0, 0), (0, wanted - samples.shape[1])))


def wave_text(samples: Samples) -> str:
    """Low, mid and high level per bin, one character from ``0`` (silence) to ``o`` each."""

    return "".join(_wave_blocks(iter([samples.mean(axis=0)])))


def track_wave(path: Path) -> str:
    """The waveform of a whole file, decoded block by block."""

    def mono() -> Iterator[Samples]:
        with closing(_pcm_chunks(path)) as chunks:
            for chunk in chunks:
                yield np.frombuffer(chunk, dtype="<i2").reshape(-1, 2).mean(axis=1, dtype=np.float32) / 32768

    return "".join(_wave_blocks(mono()))


def _wave_blocks(blocks: Iterator[Samples]) -> Iterator[str]:
    window = np.hanning(WAVE_WINDOW).astype(np.float32)
    hertz = np.fft.rfftfreq(WAVE_WINDOW, 1 / PREVIEW_SAMPLE_RATE)
    bands = [(hertz >= low) & (hertz < high) for low, high in WAVE_BANDS_HZ]
    rest = np.zeros(0, dtype=np.float32)
    pending: list[Samples] = []
    size = 0

    def flush(samples: Samples) -> tuple[str, Samples]:
        count = (len(samples) - WAVE_WINDOW) // WAVE_HOP + 1
        if count < 1:
            return "", samples
        frames = np.lib.stride_tricks.sliding_window_view(samples, WAVE_WINDOW)[::WAVE_HOP][:count]
        power = np.abs(np.fft.rfft(frames * window)) ** 2
        levels = np.stack([np.sqrt(power[:, band].sum(axis=1)) for band in bands], axis=1) / WAVE_TOP
        codes = np.clip(np.round(levels**0.7 * 63), 0, 63).astype(np.uint8) + 48
        return codes.tobytes().decode("ascii"), samples[count * WAVE_HOP :]

    for block in blocks:
        pending.append(block)
        size += len(block)
        if size >= PREVIEW_SAMPLE_RATE * 20:
            text, rest = flush(np.concatenate([rest, *pending]))
            pending, size = [], 0
            yield text
    yield flush(np.concatenate([rest, *pending]))[0]


def seam_mix(
    first: Path, second: Path, *, leave: float, enter: float, seconds: float,
    ratio: float, first_lufs: float, second_lufs: float,
) -> Samples:
    """A plain blend: tempo matched, loudness equalized, no equalizer.

    *ratio* is how much faster the second file has to run. Twelve seconds of
    each track alone surround the *seconds* both of them play.
    """

    rate = PREVIEW_SAMPLE_RATE
    total = round((2 * SEAM_LEAD_SECONDS + seconds) * rate)
    lead = round(SEAM_LEAD_SECONDS * rate)
    one = np.zeros((2, total), dtype=np.float32)
    head = read_samples(first, leave - SEAM_LEAD_SECONDS, SEAM_LEAD_SECONDS + seconds)
    one[:, : head.shape[1]] = head[:, :total]

    margin = 0.1
    length = seconds + SEAM_LEAD_SECONDS
    source = read_samples(second, enter - margin, (length + 2 * margin) * ratio + margin)
    grid = np.arange(source.shape[1])

    def stretched(offset: float) -> Samples:
        at = (margin + (np.arange(total - lead) / rate) * ratio + offset) * rate
        return np.stack([np.interp(at, grid, channel) for channel in source]).astype(np.float32)

    # Beats are stored on 23 ms frames; the best match of the attacks removes that rounding.
    # Stretched once with room on both sides: every offset is a slice of it.
    overlap = round(seconds * rate)
    attacks = _attacks(one[:, lead : lead + overlap])
    room = round(0.05 * rate / ratio) + 1
    at = (margin + (np.arange(-room, overlap + room) / rate) * ratio) * rate
    around = np.interp(at, grid, source.mean(axis=0))[None]

    def likeness(offset: float) -> float:
        first = room + round(offset * rate / ratio)
        return float(np.dot(attacks, _attacks(around[:, first : first + overlap])))

    offset = max((step / 1000 for step in range(-50, 51, 5)), key=likeness)
    two = np.zeros_like(one)
    two[:, lead:] = stretched(offset)
    x = (np.arange(total) - lead) / overlap
    fade_out = np.cos(np.clip((x - 0.5) * 2, 0, 1) * np.pi / 2)
    fade_in = np.sin(np.clip(x * 2, 0, 1) * np.pi / 2)
    mix = (
        one * fade_out * 10 ** ((SEAM_LEVEL_LUFS - first_lufs) / 20)
        + two * fade_in * 10 ** ((SEAM_LEVEL_LUFS - second_lufs) / 20)
    )
    return _finish(mix)


def mono_comparison(path: Path, duration: float) -> Samples:
    """Ten seconds with the least alike channels, in stereo and then in mono."""

    samples = read_samples(path, duration * 0.2, duration * 0.6)
    size = WAVE_WINDOW * 2
    frames = samples[:, : samples.shape[1] // size * size].reshape(2, -1, size)
    frames = frames - frames.mean(axis=2, keepdims=True)
    left, right = frames
    likeness = (left * right).sum(axis=1) / np.sqrt((left**2).sum(axis=1) * (right**2).sum(axis=1) + 1e-9)
    width = max(1, min(len(likeness), round(PART_SECONDS * PREVIEW_SAMPLE_RATE / size)))
    start = int(np.convolve(likeness, np.ones(width) / width, mode="valid").argmin()) * size
    return _stereo_then_mono(samples, start)


def bass_comparison(path: Path, duration: float) -> Samples:
    """Ten seconds with the widest bass, in stereo and then in mono.

    Only places where the bass plays count: the widest moments of a track are
    often breaks without any.
    """

    samples = read_samples(path, duration * 0.2, duration * 0.6)
    size = WAVE_WINDOW * 2
    frames = samples[:, : samples.shape[1] // size * size].reshape(2, -1, size)
    hertz = np.fft.rfftfreq(size, 1 / PREVIEW_SAMPLE_RATE)
    band = (hertz > BASS_HZ[0]) & (hertz < BASS_HZ[1])
    left, right = np.fft.rfft(frames * np.hanning(size).astype(np.float32))[:, :, band]
    width = max(1, min(len(left), round(PART_SECONDS * PREVIEW_SAMPLE_RATE / size)))

    def over_part(power: Samples) -> npt.NDArray[np.float64]:
        return np.convolve(power.sum(axis=1), np.ones(width), mode="valid")

    level = over_part((np.abs(left) ** 2 + np.abs(right) ** 2) / 2)
    lost = over_part(np.abs(left - right) ** 2 / 4)  # what the mono mix cancels
    playing = level >= np.percentile(level, 90) / 2
    return _stereo_then_mono(samples, int(np.where(playing, lost, -1.0).argmax()) * size)


def loudness_comparison(path: Path, quiet: float, loud: float) -> Samples:
    """Ten seconds of a quiet place, then ten of a loud one."""

    return _joined(read_samples(path, quiet, PART_SECONDS), read_samples(path, loud, PART_SECONDS))


def wav_bytes(samples: Samples) -> bytes:
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").T.tobytes()
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF", 36 + len(pcm), b"WAVE", b"fmt ", 16, 1, 2,
        PREVIEW_SAMPLE_RATE, PREVIEW_SAMPLE_RATE * 4, 4, 16, b"data", len(pcm),
    )
    return header + pcm


def _attacks(samples: Samples) -> npt.NDArray[np.float64]:
    hop = PREVIEW_SAMPLE_RATE // 200
    level = np.abs(samples.mean(axis=0))
    level = np.sqrt((level[: len(level) // hop * hop].reshape(-1, hop) ** 2).mean(axis=1))
    return np.maximum(0, np.diff(level, prepend=level[:1])).astype(np.float64)


def _stereo_then_mono(samples: Samples, start: int) -> Samples:
    part = samples[:, start : start + round(PART_SECONDS * PREVIEW_SAMPLE_RATE)]
    return _joined(part, np.repeat(part.mean(axis=0, keepdims=True), 2, axis=0))


def _joined(first: Samples, second: Samples) -> Samples:
    gap = np.zeros((2, round(0.4 * PREVIEW_SAMPLE_RATE)), dtype=np.float32)
    return np.concatenate([_finish(first), gap, _finish(second)], axis=1)


def _finish(samples: Samples) -> Samples:
    if not samples.shape[1]:
        raise AudioPreviewError("No decodable audio in this place")
    fade = min(round(0.05 * PREVIEW_SAMPLE_RATE), samples.shape[1] // 2)
    result = samples / max(1.0, float(np.abs(samples).max()) / 0.98)
    result[:, :fade] *= np.linspace(0, 1, fade)
    result[:, samples.shape[1] - fade :] *= np.linspace(1, 0, fade)
    return result.astype(np.float32)
