import builtins
from fractions import Fraction
from pathlib import Path
import sys
import types
import wave

import numpy as np
import pytest

import dj_track_similarity.audio.loader as audio_loader
from dj_track_similarity.audio.loader import (
    load_audio_channels_with_ffmpeg,
    load_audio_mono_with_ffmpeg,
    load_decoded_audio,
    load_decoded_audio_with_ffmpeg,
)
from dj_track_similarity.audio.ffmpeg_runtime import (
    configure_shared_ffmpeg_runtime,
    load_project_pyav,
)


def _write_pcm_wav(path: Path, *, sample_rate: int = 44_100) -> bytes:
    samples = np.array(
        [
            [0, 0],
            [1024, -1024],
            [2048, -2048],
            [4096, -4096],
        ],
        dtype="<i2",
    )
    with wave.open(str(path), "wb") as audio:
        audio.setnchannels(2)
        audio.setsampwidth(2)
        audio.setframerate(sample_rate)
        audio.writeframes(samples.tobytes())
    return samples.tobytes()


def _write_identical_stereo_pcm_wav(path: Path, *, sample_rate: int = 44_100) -> np.ndarray:
    mono = np.array([0, 8192, 16384, 24576, 29490, -29490, -16384, -8192], dtype="<i2")
    samples = np.column_stack((mono, mono))
    with wave.open(str(path), "wb") as audio:
        audio.setnchannels(2)
        audio.setsampwidth(2)
        audio.setframerate(sample_rate)
        audio.writeframes(samples.tobytes())
    return mono.astype(np.float32) / 32768.0


def _write_flac_with_corrupt_packet(path: Path, *, sample_rate: int = 44_100) -> int:
    """Write a FLAC file whose middle packet fails its checksum.

    FLAC checksums every frame, so flipping payload bytes damages exactly one packet
    and leaves the frames around it decodable.
    """

    av = load_project_pyav()
    total = sample_rate
    tone = np.arange(total, dtype=np.float32) / sample_rate
    samples = (np.sin(2 * np.pi * 440 * tone) * 0.5 * 32767).astype("<i2")

    intact = path.with_name(f"{path.stem}-intact.flac")
    with av.open(str(intact), mode="w") as container:
        stream = container.add_stream("flac", rate=sample_rate)
        stream.format = "s16"
        stream.layout = "mono"
        for start in range(0, total, 4096):
            frame = av.AudioFrame.from_ndarray(
                samples[start : start + 4096].reshape(1, -1),
                format="s16",
                layout="mono",
            )
            frame.sample_rate = sample_rate
            frame.pts = start
            frame.time_base = Fraction(1, sample_rate)
            for packet in stream.encode(frame):
                container.mux(packet)
        for packet in stream.encode(None):
            container.mux(packet)

    encoded = bytearray(intact.read_bytes())
    middle = len(encoded) // 2
    for offset in range(middle, middle + 64):
        encoded[offset] ^= 0xFF
    path.write_bytes(bytes(encoded))
    return total


def _append_non_utf8_riff_info_tag(path: Path) -> None:
    """Append a RIFF INFO tag whose value is not valid UTF-8.

    Taggers do write Latin-1 payloads into RIFF INFO, and FFmpeg hands those bytes
    back untouched, so the container metadata cannot be decoded as UTF-8.
    """

    value = b"Caf\xb5 Del Mar\x00"  # 0xb5 never starts a valid UTF-8 sequence
    info = b"INFO" + b"INAM" + len(value).to_bytes(4, "little") + value
    raw = bytearray(path.read_bytes())
    raw += b"LIST" + len(info).to_bytes(4, "little") + info
    raw[4:8] = (len(raw) - 8).to_bytes(4, "little")
    path.write_bytes(bytes(raw))


def test_load_decoded_audio_preserves_native_sample_rate(monkeypatch, tmp_path: Path) -> None:
    torch = pytest.importorskip("torch")
    audio_path = tmp_path / "track.wav"
    _write_pcm_wav(audio_path, sample_rate=44_100)

    configured = False
    original_import = builtins.__import__

    def configure_runtime():
        nonlocal configured
        configure_shared_ffmpeg_runtime()
        configured = True

    def checked_import(name, *args, **kwargs):
        if name == "torchcodec.decoders":
            assert configured, "Pin the shared DLLs before importing TorchCodec"
        return original_import(name, *args, **kwargs)

    monkeypatch.setattr(audio_loader, "configure_shared_ffmpeg_runtime", configure_runtime, raising=False)
    monkeypatch.setattr(builtins, "__import__", checked_import)
    result = load_decoded_audio(audio_path)

    assert result.path == str(audio_path)
    assert result.sample_rate == 44_100
    assert torch.equal(result.audio, torch.zeros(4, dtype=torch.float32))
    assert result.detail == "torchcodec 0.17 decode (arithmetic channel mean)"


def test_load_decoded_audio_does_not_bypass_torchcodec_failure(
    monkeypatch,
    tmp_path: Path,
) -> None:
    pytest.importorskip("torch")
    audio_path = tmp_path / "track.flac"
    audio_path.write_bytes(b"encoded audio")

    class FailingAudioDecoder:
        def __init__(self, source: str) -> None:
            raise RuntimeError("unsupported test codec")

    torchcodec_module = types.ModuleType("torchcodec")
    decoders_module = types.ModuleType("torchcodec.decoders")
    decoders_module.AudioDecoder = FailingAudioDecoder
    torchcodec_module.decoders = decoders_module
    monkeypatch.setitem(sys.modules, "torchcodec", torchcodec_module)
    monkeypatch.setitem(sys.modules, "torchcodec.decoders", decoders_module)
    with pytest.raises(RuntimeError, match="unsupported test codec"):
        load_decoded_audio(audio_path)


def test_ml_decoders_use_arithmetic_mean_for_correlated_stereo(tmp_path: Path) -> None:
    """Every model reference mixes to mono as (L+R)/2, so both ML decoders must.

    FFmpeg's own stereo-to-mono matrix leaves float output at (L+R)/sqrt(2):
    3 dB louder than the reference and past full scale on correlated material.
    """

    pytest.importorskip("torch")
    audio_path = tmp_path / "correlated-stereo.wav"
    expected = _write_identical_stereo_pcm_wav(audio_path)

    for decode in (load_decoded_audio, load_decoded_audio_with_ffmpeg):
        decoded = decode(audio_path)
        audio = decoded.audio.numpy()

        assert decoded.sample_rate == 44_100
        assert audio.shape == expected.shape
        assert np.allclose(audio, expected, atol=1e-6), decode.__name__
        assert float(np.max(np.abs(audio))) < 1.0, decode.__name__


def test_ml_fallback_recovers_audio_when_torchcodec_rejects_a_corrupt_packet(
    tmp_path: Path,
) -> None:
    """The ML recovery decoder has to survive what the primary decoder rejects.

    TorchCodec aborts the whole file on the first malformed packet, so the fallback
    must reach a different decoder and keep the valid frames around the damage.
    PyAV keeps whatever FFmpeg recovers from the damaged packet itself, so the
    recovered length may equal the intact one.
    """

    torch = pytest.importorskip("torch")
    AudioDecoder = pytest.importorskip("torchcodec.decoders").AudioDecoder
    audio_path = tmp_path / "corrupt.flac"
    intact_samples = _write_flac_with_corrupt_packet(audio_path)

    with pytest.raises(Exception):
        AudioDecoder(str(audio_path)).get_all_samples()

    decoded = load_decoded_audio_with_ffmpeg(audio_path)

    assert isinstance(decoded.audio, torch.Tensor)
    assert decoded.audio.dtype == torch.float32
    assert decoded.sample_rate == 44_100
    assert 0 < decoded.audio.numel() <= intact_samples


def test_shared_ffmpeg_decode_discards_a_packet_the_decoder_rejects(tmp_path: Path) -> None:
    """A packet the decoder rejects without salvaging a frame is skipped and reported.

    The AAC decoder yields nothing for a damaged frame, so the tolerant decode has
    to drop that packet, keep decoding the rest and say how many it dropped.
    """

    av = load_project_pyav()
    rate = 44_100
    tone = (np.sin(2 * np.pi * 440 * np.arange(2 * rate) / rate) * 0.5).astype(np.float32)
    intact = tmp_path / "intact.m4a"
    with av.open(str(intact), mode="w") as container:
        stream = container.add_stream("aac", rate=rate)
        stream.layout = "mono"
        for start in range(0, tone.size, 1024):
            frame = av.AudioFrame.from_ndarray(
                tone[start : start + 1024].reshape(1, -1), format="fltp", layout="mono"
            )
            frame.sample_rate = rate
            frame.pts = start
            frame.time_base = Fraction(1, rate)
            for packet in stream.encode(frame):
                container.mux(packet)
        for packet in stream.encode(None):
            container.mux(packet)
    encoded = bytearray(intact.read_bytes())
    middle = len(encoded) // 2
    for offset in range(middle, middle + 64):
        encoded[offset] ^= 0xFF
    damaged = tmp_path / "damaged.m4a"
    damaged.write_bytes(bytes(encoded))

    intact_audio, _rate, intact_detail = load_audio_mono_with_ffmpeg(intact)
    audio, sample_rate, detail = load_audio_mono_with_ffmpeg(damaged)

    assert "discarded_corrupt_packets=" not in intact_detail
    assert sample_rate == rate
    assert 0 < audio.size < intact_audio.size
    assert "discarded_corrupt_packets=" in detail


def test_shared_ffmpeg_decode_survives_non_utf8_container_tags(tmp_path: Path) -> None:
    """Unreadable container tags must not fail a track whose audio decodes.

    PyAV decodes container metadata on open, and this decoder never reads it, so a
    tag FFmpeg cannot hand back as UTF-8 has to stay invisible to the caller.
    """

    audio_path = tmp_path / "non-utf8-tag.wav"
    expected = _write_identical_stereo_pcm_wav(audio_path)
    _append_non_utf8_riff_info_tag(audio_path)

    audio, sample_rate, _detail = load_audio_mono_with_ffmpeg(audio_path)

    assert sample_rate == 44_100
    assert audio.shape == expected.shape
    assert np.allclose(audio, expected, atol=1e-6)


def test_channel_decode_keeps_the_channels_the_mono_decode_averages(tmp_path: Path) -> None:
    """SONARA gets (channels, samples) at the source rate; the models get their mean."""

    audio_path = tmp_path / "stereo.wav"
    # Long enough for several decoded frames, so their order is checked too.
    ramp = np.arange(20_000) - 15_000
    samples = np.stack([ramp, -ramp // 2], axis=1).astype("<i2")
    with wave.open(str(audio_path), "wb") as audio:
        audio.setnchannels(2)
        audio.setsampwidth(2)
        audio.setframerate(48_000)
        audio.writeframes(samples.tobytes())
    expected = samples.T.astype(np.float32) / 32768.0

    channels, sample_rate, _detail = load_audio_channels_with_ffmpeg(audio_path)
    mono, _sample_rate, _detail = load_audio_mono_with_ffmpeg(audio_path)

    assert sample_rate == 48_000
    assert channels.dtype == np.float32
    assert channels.flags.c_contiguous
    assert np.array_equal(channels, expected)
    assert np.array_equal(mono, expected.mean(axis=0, dtype=np.float32))
