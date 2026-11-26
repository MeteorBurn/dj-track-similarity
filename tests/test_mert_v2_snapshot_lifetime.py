import hashlib
import socket

import torch
from transformers import Wav2Vec2Config, Wav2Vec2FeatureExtractor, Wav2Vec2Model

from dj_track_similarity.embedding import loading
from dj_track_similarity.embedding.mert_v2 import MertV2EmbeddingAdapter


def test_cpu_model_survives_verified_snapshot_cleanup(monkeypatch, tmp_path):
    """CPU parameters must own their storage before the private copy is removed."""

    def forbidden(*args, **kwargs):
        raise AssertionError("Model loading must stay offline")

    monkeypatch.setattr(socket.socket, "connect", forbidden)
    monkeypatch.setattr(socket, "create_connection", forbidden)
    monkeypatch.setattr(socket, "getaddrinfo", forbidden)
    monkeypatch.setenv("HF_HOME", str(tmp_path / "hub"))
    models_root = tmp_path / "models"
    snapshot = models_root / "mert-v2"
    config = Wav2Vec2Config(
        hidden_size=8,
        num_hidden_layers=1,
        num_attention_heads=2,
        intermediate_size=16,
        conv_dim=(4, 4, 4),
        conv_stride=(2, 2, 2),
        conv_kernel=(3, 3, 3),
        num_conv_pos_embeddings=4,
        num_conv_pos_embedding_groups=2,
    )
    source = Wav2Vec2Model(config).eval()
    source.save_pretrained(snapshot)
    Wav2Vec2FeatureExtractor(sampling_rate=24_000, do_normalize=False).save_pretrained(
        snapshot
    )
    monkeypatch.setattr(loading, "_MODELS_ROOT", models_root)
    adapter = MertV2EmbeddingAdapter(device="cpu")
    adapter.snapshot_files = tuple(path.name for path in sorted(snapshot.iterdir()))
    adapter.snapshot_sha256 = tuple(
        (name, hashlib.sha256((snapshot / name).read_bytes()).hexdigest())
        for name in adapter.snapshot_files
    )
    adapter.checkpoint_sha256 = dict(adapter.snapshot_sha256)["model.safetensors"]
    private_roots = []
    bind = loading.bind_verified_snapshot

    def capture_binding(*args, **kwargs):
        binding = bind(*args, **kwargs)
        private_roots.append(binding.root)
        return binding

    monkeypatch.setattr(loading, "bind_verified_snapshot", capture_binding)
    adapter.preflight()
    assert private_roots and not private_roots[0].exists()
    assert adapter._model is not None
    waveform = torch.linspace(-1, 1, 128).unsqueeze(0)
    with torch.inference_mode():
        expected = source(waveform).last_hidden_state
        actual = adapter._model(waveform).last_hidden_state
    torch.testing.assert_close(actual, expected)
