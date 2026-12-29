from __future__ import annotations

import base64
from contextlib import closing
from dataclasses import fields, replace
import struct

import numpy as np

from dj_track_similarity.analysis.sonara_runtime import (
    DEFAULT_SONARA_BPM_MAX,
    DEFAULT_SONARA_BPM_MIN,
)
from dj_track_similarity.analysis_models import (
    SONARA_EMBEDDING_DIM,
    AnalysisTarget,
    AnalysisWriteResult,
    EmbeddingOutput,
    FingerprintOutput,
    SonaraWrite,
    SONARA_BAR_LEVEL_KEYS,
    TimelineOutput,
)
from dj_track_similarity.database import LibraryDatabase
from dj_track_similarity.db.ddl import SonaraRow

ANALYZED_AT = "2026-07-23T12:00:00.000000Z"


def save_sonara_writes(
    database: LibraryDatabase,
    writes: tuple[SonaraWrite, ...],
) -> tuple[AnalysisWriteResult, ...]:
    """Store SONARA fixtures as a job does: under the library's claimed BPM range."""

    bpm_range = database.claim_sonara_analysis_range(
        (DEFAULT_SONARA_BPM_MIN, DEFAULT_SONARA_BPM_MAX)
    )
    return database.save_sonara_results(writes, bpm_range=bpm_range)


def complete_sonara_write(target: AnalysisTarget, core: SonaraRow) -> SonaraWrite:
    """Wrap a hand-built Core row in the other outputs every SONARA write carries.

    The fingerprint encodes the track id, so two tracks never share one.
    """

    analyzed_at = core.analyzed_at
    return SonaraWrite(
        target=target,
        core=core,
        timeline=TimelineOutput(
            payload={
                "beats": [],
                "beat_times_sec": [],
                "four_bar_starts": None,
                **dict.fromkeys(SONARA_BAR_LEVEL_KEYS, ()),
                "onsets": [],
                "chord_events": [],
                "downbeats": [],
                "loudness_curve": [-10.0],
                "segments": [{"start_sec": 0.0, "end_sec": 1.0, "name": None}],
                "tempo_curve": [],
            },
            sample_rate_hz=22_050,
            hop_length=512,
            analyzed_at=analyzed_at,
        ),
        embedding=EmbeddingOutput(
            family="sonara",
            vector=np.full(SONARA_EMBEDDING_DIM, 0.5, dtype="<f4"),
            analyzed_at=analyzed_at,
        ),
        fingerprint=FingerprintOutput(
            value=base64.b64encode(struct.pack("<I", target.track_id)).decode("ascii"),
            version=1,
            analyzed_at=analyzed_at,
        ),
    )


def add_analyzed_track(
    database: LibraryDatabase, number: int, timeline: dict[str, object] | None = None, **core: object
) -> AnalysisTarget:
    """Store one track with the given SONARA Core columns; a given timeline is on a 10 ms frame scale."""

    track_uuid = f"00000000-0000-4000-8000-{number:012d}"
    with closing(database.connect()) as connection, connection:
        track_id = connection.execute(
            """
            INSERT INTO tracks(track_uuid, file_path, file_size_bytes, file_modified_ns,
                               last_scanned_at, created_at, updated_at)
            VALUES (?, ?, 1, 1, ?, ?, ?)
            """,
            (track_uuid, f"/music/{number}.wav", ANALYZED_AT, ANALYZED_AT, ANALYZED_AT),
        ).lastrowid
    target = AnalysisTarget(database.catalog_uuid, int(track_id), track_uuid)
    row: dict[str, object] = dict.fromkeys(field.name for field in fields(SonaraRow)) | {
        "track_id": target.track_id,
        "mfcc_mean_blob": bytes(13 * 4),
        "chroma_mean_blob": bytes(12 * 4),
        "spectral_contrast_mean_blob": bytes(7 * 4),
        "analysis_schema_version": 1,
        "analyzed_at": ANALYZED_AT,
    }
    write = complete_sonara_write(target, SonaraRow(**(row | core)))
    if timeline is not None:
        payload = {
            **write.timeline.payload,
            "beat_times_sec": [frame / 100 for frame in timeline.get("beats", ())],
            **{key: [-20.0] * len(timeline.get("downbeats", ())) for key in SONARA_BAR_LEVEL_KEYS},
            **timeline,
        }
        write = replace(write, timeline=TimelineOutput(
            payload=payload, sample_rate_hz=48_000, hop_length=480, analyzed_at=write.timeline.analyzed_at,
        ))
    (result,) = save_sonara_writes(database, (write,))
    assert result.ok, result.error
    return target
