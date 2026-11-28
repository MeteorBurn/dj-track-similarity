"""Analysis persistence in the single library database."""

from __future__ import annotations

import json
import secrets
import sqlite3
from collections.abc import Mapping, Sequence
from contextlib import closing
from pathlib import Path
from types import MappingProxyType
from typing import TYPE_CHECKING

import numpy as np

if TYPE_CHECKING:
    from ..track_models import TrackFileState

from ..analysis_models import (
    AnalysisCandidate,
    AnalysisOutput,
    AnalysisResetResult,
    AnalysisTarget,
    AnalysisVectorRow,
    AnalysisWriteResult,
    ClassifierCandidate,
    ClassifierFeatureRow,
    ClassifierScoreWrite,
    ClassifierSpecification,
    EMBEDDING_LAYERS,
    EmbeddingOutput,
    EmbeddingWrite,
    MaestWrite,
    SheetSage2Write,
    OUTPUT_KINDS_BY_FAMILY,
    SonaraFeatureRow,
    SonaraWrite,
    StaleAnalysisTargetError,
    current_embedding_spec,
)
from .analysis_candidates import (
    collect_analysis_candidates,
    current_sonara_target_keys,
    normalize_analysis_outputs,
    read_current_track_identities,
    require_sonara_timeline,
    table_for_output,
    target_from_track_row,
)
from .embeddings import (
    EmbeddingTrackIdentity,
    read_valid_embeddings,
    write_valid_embedding_in_transaction,
)
from .embedding_layers import (
    embedding_layers_capability,
    require_embedding_layers,
    validate_embedding_layer,
)
from .classifier_storage import (
    _count_classifier_work,
    _read_classifier_work_rows,
    _SONARA_IDENTITY_COLUMNS,
    _classifier_input_query_parts,
    _classifier_work_item_from_row,
    _readonly_copy,
    _upsert_classifier_score,
    _validate_classifier_score,
)
from .library_queries import _stored_sonara_range
from .search_fts import upsert_track_search_fts
from .tracks import TrackRepository, utc_now_text
from .sheetsage2 import upsert_sheetsage2_analysis
from ..maest_analysis_validation import validate_maest_analysis_row
from .ddl import FLOAT32_LE
from .sonara_core_validation import (
    SONARA_CORE_COLUMNS,
    SONARA_CORE_VECTOR_DIMS,
    SONARA_DESCRIPTOR_COLUMNS,
    validate_sonara_core_row,
)


_CURRENT_SONARA_TARGETS_SQL = """
    FROM sonara_features AS sonara
    JOIN tracks
      ON tracks.track_id = sonara.track_id
    WHERE tracks.missing_since IS NULL
"""


def _catalog_uuid(connection: sqlite3.Connection) -> str:
    rows = connection.execute(
        "SELECT singleton_id, catalog_uuid FROM library"
    ).fetchall()
    if len(rows) != 1 or int(rows[0][0]) != 1:
        raise RuntimeError("library must contain exactly singleton_id=1")
    catalog_uuid = str(rows[0][1]).strip()
    if not catalog_uuid:
        raise RuntimeError("library catalog UUID is empty")
    return catalog_uuid


def _embedding_track(target: AnalysisTarget) -> EmbeddingTrackIdentity:
    return EmbeddingTrackIdentity(
        catalog_uuid=target.catalog_uuid,
        track_id=target.track_id,
        track_uuid=target.track_uuid,
    )


def _write_embedding_output(
    connection: sqlite3.Connection,
    *,
    target: AnalysisTarget,
    output: EmbeddingOutput,
) -> None:
    """Store one embedding output inside the caller's savepoint.

    A layered family first loses every stored layer of the track, so no layer
    of an earlier analysis survives; it then stores all of its layers, which
    ``EmbeddingOutput`` requires for such a family.
    """

    vectors: tuple[tuple[int | None, np.ndarray], ...] = ((None, output.vector),)
    if output.layer_vectors is not None:
        require_embedding_layers(connection, output.family)
        table = table_for_output(AnalysisOutput(output.family, "embedding"))
        connection.execute(
            f"DELETE FROM {table} WHERE track_id = ?",
            (target.track_id,),
        )
        vectors = tuple(enumerate(output.layer_vectors, start=1))
    for layer, vector in vectors:
        write_valid_embedding_in_transaction(
            connection=connection,
            track=_embedding_track(target),
            family=output.family,
            embedding=vector,
            analyzed_at=output.analyzed_at,
            layer=layer,
        )


def _require_current_target(
    core_connection: sqlite3.Connection,
    target: AnalysisTarget,
    *,
    catalog_uuid: str,
) -> None:
    if target.catalog_uuid != catalog_uuid:
        raise StaleAnalysisTargetError(
            "stale analysis target rejected: catalog_uuid mismatch"
        )
    row = core_connection.execute(
        """
        SELECT track_uuid, missing_since
        FROM tracks
        WHERE track_id = ?
        """,
        (target.track_id,),
    ).fetchone()
    if row is None:
        raise StaleAnalysisTargetError(
            "stale analysis target rejected: unknown track_id"
        )
    if str(row[0]) != target.track_uuid:
        raise StaleAnalysisTargetError(
            "stale analysis target rejected: track_uuid mismatch"
        )
    if row[1] is not None:
        raise StaleAnalysisTargetError(
            "stale analysis target rejected: track is missing"
        )


def _savepoint(connection: sqlite3.Connection, index: int) -> str:
    name = f"analysis_item_{index}"
    connection.execute(f"SAVEPOINT {name}")
    return name


def _rollback_savepoint(
    connection: sqlite3.Connection, name: str, error: Exception,
) -> None:
    # SQLite can roll back the whole transaction (for example on SQLITE_NOMEM).
    # Abort the batch with its original error; earlier items were rolled back too.
    if not connection.in_transaction:
        raise error
    connection.execute(f"ROLLBACK TO {name}")
    connection.execute(f"RELEASE {name}")


def _release_savepoint(connection: sqlite3.Connection, name: str) -> None:
    connection.execute(f"RELEASE {name}")


def _error_result(
    target: AnalysisTarget,
    error: Exception,
) -> AnalysisWriteResult:
    return AnalysisWriteResult(
        target=target,
        error=f"{type(error).__name__}: {error}",
    )


def _bpm_range_text(bpm_range: tuple[float, float] | None) -> str:
    if bpm_range is None:
        return "no BPM range"
    return f"BPM range {bpm_range[0]:g}-{bpm_range[1]:g}"


def _upsert_sonara_core(
    core_connection: sqlite3.Connection,
    *,
    write: SonaraWrite,
) -> None:
    row = write.core
    valid, reason = validate_sonara_core_row(
        row,
        expected_track_id=write.target.track_id,
    )
    if not valid:
        raise ValueError(f"invalid SONARA Core row: {reason}")
    placeholders = ", ".join("?" for _ in SONARA_CORE_COLUMNS)
    updates = ", ".join(
        f"{column} = excluded.{column}"
        for column in SONARA_CORE_COLUMNS
        if column != "track_id"
    )
    core_connection.execute(
        f"""
        INSERT INTO sonara_features ({", ".join(SONARA_CORE_COLUMNS)})
        VALUES ({placeholders})
        ON CONFLICT(track_id) DO UPDATE SET {updates}
        """,
        tuple(getattr(row, column) for column in SONARA_CORE_COLUMNS),
    )


def _upsert_sonara_fingerprint(
    connection: sqlite3.Connection,
    *,
    write: SonaraWrite,
) -> None:
    fingerprint = write.fingerprint
    connection.execute(
        """
        INSERT INTO sonara_fingerprints(
            track_id, track_uuid, fingerprint_version, fingerprint_base64, analyzed_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(track_id) DO UPDATE SET
            track_uuid = excluded.track_uuid,
            fingerprint_version = excluded.fingerprint_version,
            fingerprint_base64 = excluded.fingerprint_base64,
            analyzed_at = excluded.analyzed_at
        """,
        (
            write.target.track_id,
            write.target.track_uuid,
            fingerprint.version,
            fingerprint.value,
            fingerprint.analyzed_at,
        ),
    )


def _upsert_sonara_timeline(
    connection: sqlite3.Connection,
    *,
    write: SonaraWrite,
) -> None:
    timeline = write.timeline
    require_sonara_timeline(connection)
    connection.execute(
        """
        INSERT INTO sonara_timeline(
            track_id, track_uuid, sample_rate_hz, hop_length, timeline_json, analyzed_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(track_id) DO UPDATE SET
            track_uuid = excluded.track_uuid,
            sample_rate_hz = excluded.sample_rate_hz,
            hop_length = excluded.hop_length,
            timeline_json = excluded.timeline_json,
            analyzed_at = excluded.analyzed_at
        """,
        (
            write.target.track_id,
            write.target.track_uuid,
            timeline.sample_rate_hz,
            timeline.hop_length,
            timeline.payload_json,
            timeline.analyzed_at,
        ),
    )


def _upsert_maest_analysis(
    core_connection: sqlite3.Connection,
    *,
    write: MaestWrite,
) -> None:
    row = {
        "track_id": write.target.track_id,
        "syncopated_rhythm": (
            None if write.syncopated_rhythm is None else int(write.syncopated_rhythm)
        ),
        "genres_json": write.genres_json,
        "analyzed_at": write.analyzed_at,
    }
    valid, reason = validate_maest_analysis_row(
        row,
        expected_track_id=write.target.track_id,
    )
    if not valid:
        raise ValueError(f"invalid MAEST analysis row: {reason}")
    core_connection.execute(
        """
        INSERT INTO maest_genres (
            track_id, syncopated_rhythm, genres_json, analyzed_at
        ) VALUES (?, ?, ?, ?)
        ON CONFLICT(track_id) DO UPDATE SET
            syncopated_rhythm = excluded.syncopated_rhythm,
            genres_json = excluded.genres_json,
            analyzed_at = excluded.analyzed_at
        """,
        tuple(
            row[column]
            for column in (
                "track_id",
                "syncopated_rhythm",
                "genres_json",
                "analyzed_at",
            )
        ),
    )


def _selected_targets(
    core_connection: sqlite3.Connection,
    *,
    catalog_uuid: str,
    targets: Sequence[AnalysisTarget] | None,
) -> tuple[AnalysisTarget, ...]:
    if targets is None:
        return tuple(
            target_from_track_row(row, catalog_uuid=catalog_uuid)
            for row in read_current_track_identities(core_connection)
        )
    selected = tuple(targets)
    for target in selected:
        if not isinstance(target, AnalysisTarget):
            raise TypeError("targets must contain only AnalysisTarget values")
        _require_current_target(
            core_connection,
            target,
            catalog_uuid=catalog_uuid,
        )
    return selected


def _readonly(vector: np.ndarray) -> np.ndarray:
    """Return *vector* unchanged when it is already a read-only ``<f4`` row.

    Bulk reads hand back read-only rows of one stacked array, so copying them
    again allocated a second full library for no gain. Anything else — a
    writable array, another dtype, a non-contiguous slice — still goes through
    the copy.
    """

    if (
        isinstance(vector, np.ndarray)
        and not vector.flags.writeable
        and vector.dtype == np.dtype(FLOAT32_LE)
        and vector.flags.c_contiguous
    ):
        return vector
    return _readonly_copy(vector)


# One cached family layer at 45k tracks costs 92 MB (CLAP) to 185 MB (MuQ), and
# at 100k tracks 410 MB. The budget holds the working set of a single-model
# session and the two or three families a reference comparison touches in one
# request, and evicts before a sweep over five families, or over the layers of
# one, pins the whole library in memory five times over.
_LIBRARY_VECTOR_CACHE_BYTES = 512 * 1024 * 1024


def _bump_write_generation(connection: sqlite3.Connection) -> None:
    """Advance the database-wide counter that dates a cached vector load.

    Read inside the write transaction, after the writes that precede it, so
    two writers cannot both read the same value: the second blocks on the write
    lock until the first has committed. ``user_version`` is a header field, not
    schema — nothing in this project ever used it — and unlike
    ``PRAGMA data_version`` a reader on a fresh connection sees the committed
    value, which is what makes analysis run from the CLI visible to a server
    that has the database open.

    Every transaction that writes an embedding table has to call this before it
    commits. A path that forgets is not silently wrong — the row counts in the
    fingerprint still catch rows appearing or disappearing — but a vector
    rewritten in place under an unchanged identity would go unnoticed.
    """

    current = int(
        connection.execute("PRAGMA user_version").fetchone()[0]
    )
    connection.execute(f"PRAGMA user_version = {current + 1}")


def _library_vector_fingerprint(
    connection: sqlite3.Connection,
    *,
    table: str,
    catalog_uuid: str,
    output: AnalysisOutput,
    layer: int | None,
) -> tuple[object, ...]:
    """Summarise everything a cached full-library load depends on.

    A cached load goes wrong in exactly three ways: a vector is rewritten in
    place, a vector row appears or disappears, or a track enters or leaves the
    current set — and the last one also reorders every row, because identities
    are ordered by file path. The write generation catches the first from any
    writer, embedding metadata catches the second, and the ordered current
    identities catch the third even when one missing track replaces another.

    Read only embedding metadata and track identities, never vector blobs.
    The identity order matches the full load's file-path order so a relocation
    also invalidates a cached ordering.
    """

    spec = current_embedding_spec(output.analysis_family)
    generation = int(
        connection.execute("PRAGMA user_version").fetchone()[0]
    )
    # The default layer spelled as a literal is answered by its partial index.
    # No other layer has one, so a load of those counts every stored layer:
    # filtering on the layer there would walk the table instead of an index.
    layers = EMBEDDING_LAYERS.get(output.analysis_family)
    if layers is not None:
        # Refuse a pre-layer table before any query reads its missing layer column.
        require_embedding_layers(connection, output.analysis_family)
    layer_filter = (
        f"WHERE layer = {int(layers.default)}"
        if layers is not None and layer == layers.default
        else ""
    )
    embeddings = connection.execute(
        f"""
        SELECT
            COUNT(*),
            COALESCE(MAX(track_uuid), '')
        FROM {table}
        {layer_filter}
        """
    ).fetchone()
    # Keep the exact ordered identities, but avoid rebuilding tens of thousands
    # of Python rows and tuples on every cache hit. JSON preserves boundaries
    # and types without a lossy hash, including the empty-library case.
    tracks = connection.execute(
        """
        SELECT json_group_array(json_array(track_id, track_uuid))
        FROM (
            SELECT track_id, track_uuid
            FROM tracks
            WHERE missing_since IS NULL
            ORDER BY file_path COLLATE NOCASE, track_id
        )
        """
    ).fetchone()[0]
    return (
        catalog_uuid,
        output.key,
        spec.dimension,
        spec.normalization,
        generation,
        tuple(embeddings),
        tracks,
    )


def _vector_rows_nbytes(rows: Sequence[AnalysisVectorRow]) -> int:
    if not rows:
        return 0
    vector = np.asarray(rows[0].vector)
    return int(vector.nbytes) * len(rows)


class AnalysisRepository:
    """Mixin implemented by :class:`LibraryDatabase`."""

    def require_maest_export_source(self, target: AnalysisTarget | int) -> TrackFileState:
        """Bind a CLI selection or validate a captured identity, using a read-only snapshot."""
        from .connection import connect_database_read_only
        from .sonara_core_validation import SONARA_CORE_COLUMNS, validate_sonara_core_row
        from ..track_models import TrackFileState

        with closing(connect_database_read_only(self.path)) as connection:
            connection.execute("BEGIN")
            catalog_uuid = _catalog_uuid(connection)
            if isinstance(target, int):
                if isinstance(target, bool) or target < 1:
                    raise ValueError("track_id must be a positive integer")
                identity = connection.execute(
                    "SELECT track_uuid FROM tracks WHERE track_id = ?", (target,),
                ).fetchone()
                if identity is None:
                    raise StaleAnalysisTargetError("Unknown track_id")
                target = AnalysisTarget(catalog_uuid, target, str(identity[0]))
            _require_current_target(connection, target, catalog_uuid=catalog_uuid)
            source = connection.execute(
                "SELECT file_path, file_size_bytes, file_modified_ns FROM tracks WHERE track_id = ?",
                (target.track_id,),
            ).fetchone()
            sonara = connection.execute(
                f"SELECT {', '.join(SONARA_CORE_COLUMNS)} FROM sonara_features WHERE track_id = ?",
                (target.track_id,),
            ).fetchone()
            valid = sonara is not None and validate_sonara_core_row(
                sonara, expected_track_id=target.track_id,
            )[0]
            if not valid:
                raise ValueError("MAEST export requires valid SONARA analysis for this track")
            return TrackFileState(
                catalog_uuid=target.catalog_uuid, track_id=target.track_id,
                track_uuid=target.track_uuid, file_path=str(source[0]),
                file_size_bytes=int(source[1]), file_modified_ns=int(source[2]),
                missing_since=None,
            )

    # Keyed by family, output kind and stored layer (None without layers).
    _library_vector_cache: dict[
        tuple[str, str, int | None],
        tuple[tuple[object, ...], tuple[AnalysisVectorRow, ...], int],
    ] | None = None

    def _cached_library_vectors(
        self,
        key: tuple[str, str, int | None],
        fingerprint: tuple[object, ...],
    ) -> tuple[AnalysisVectorRow, ...] | None:
        cache = self._library_vector_cache
        if not cache:
            return None
        entry = cache.get(key)
        if entry is None or entry[0] != fingerprint:
            return None
        cache[key] = cache.pop(key)
        return entry[1]

    def _store_library_vectors(
        self,
        key: tuple[str, str, int | None],
        fingerprint: tuple[object, ...],
        rows: tuple[AnalysisVectorRow, ...],
    ) -> None:
        cache = self._library_vector_cache
        if cache is None:
            cache = {}
            self._library_vector_cache = cache
        cache.pop(key, None)
        nbytes = _vector_rows_nbytes(rows)
        if nbytes > _LIBRARY_VECTOR_CACHE_BYTES:
            return
        cache[key] = (fingerprint, rows, nbytes)
        total = sum(entry[2] for entry in cache.values())
        while total > _LIBRARY_VECTOR_CACHE_BYTES and len(cache) > 1:
            total -= cache.pop(next(iter(cache)))[2]

    def _discard_library_vectors(self) -> None:
        """Drop cached vectors this object is about to invalidate itself.

        The fingerprint would catch these writes on the next read anyway. This
        keeps the one case it cannot distinguish — a rewrite that lands inside
        the timestamp resolution of the newest row already stored — out of
        reach for writes made through this object.
        """

        self._library_vector_cache = None

    def active_analysis_output(
        self,
        analysis_family: str,
        output_kind: str,
    ) -> AnalysisOutput | None:
        family = str(analysis_family).strip().lower()
        kind = str(output_kind).strip().lower()
        if family not in OUTPUT_KINDS_BY_FAMILY:
            raise ValueError(f"unsupported analysis_family: {analysis_family!r}")
        if kind not in OUTPUT_KINDS_BY_FAMILY[family]:
            raise ValueError(
                f"unsupported output_kind {output_kind!r} "
                f"for analysis_family {family!r}"
            )
        return AnalysisOutput(family, kind)

    def register_analysis_outputs(
        self,
        outputs: Sequence[AnalysisOutput],
    ) -> tuple[str, ...]:
        normalized = normalize_analysis_outputs(outputs)
        return tuple(
            f"{output.analysis_family}/{output.output_kind}"
            for output in normalized
        )

    def list_analysis_candidates(
        self,
        outputs: Sequence[AnalysisOutput],
        *,
        limit: int | None = None,
        require_current_sonara: bool = False,
    ) -> list[AnalysisCandidate]:
        normalized = normalize_analysis_outputs(outputs)
        # Readiness validates every stored row, which takes seconds on a large
        # library. It reads one snapshot instead of holding the write lock, so
        # writers do not wait for it.
        with closing(self.connect()) as connection:
            connection.execute("BEGIN")
            catalog_uuid = _catalog_uuid(connection)
            return collect_analysis_candidates(
                connection=connection,
                catalog_uuid=catalog_uuid,
                outputs=normalized,
                limit=limit,
                require_current_sonara=require_current_sonara,
            )

    def current_sonara_track_count(self) -> int:
        # One snapshot, not the write lock: see list_analysis_candidates.
        with closing(self.connect()) as connection:
            connection.execute("BEGIN")
            catalog_uuid = _catalog_uuid(connection)
            return len(
                current_sonara_target_keys(
                    connection,
                    catalog_uuid=catalog_uuid,
                )
            )

    def save_sonara_results(
        self,
        writes: Sequence[SonaraWrite],
        *,
        bpm_range: tuple[float, float] | None,
    ) -> tuple[AnalysisWriteResult, ...]:
        """Store SONARA runs analysed with ``bpm_range``, the range their job claimed.

        None means the runs were analysed without a range. The claim is checked
        inside the write transaction: a SONARA reset in another process may have
        released it, and a later job claimed another.
        """
        selected = tuple(writes)
        if any(not isinstance(write, SonaraWrite) for write in selected):
            raise TypeError("writes must contain only SonaraWrite values")
        if not selected:
            return ()
        job_range = None if bpm_range is None else (float(bpm_range[0]), float(bpm_range[1]))
        results: list[AnalysisWriteResult] = []
        self._discard_library_vectors()
        with self._write_lock:
            with closing(self.connect()) as connection:
                try:
                    connection.execute("BEGIN IMMEDIATE")
                    catalog_uuid = _catalog_uuid(connection)
                    library_claimed, library_range = _stored_sonara_range(connection)
                    for index, write in enumerate(selected):
                        name = _savepoint(connection, index)
                        try:
                            normalize_analysis_outputs(write.outputs)
                            _require_current_target(
                                connection,
                                write.target,
                                catalog_uuid=catalog_uuid,
                            )
                            if not library_claimed or library_range != job_range:
                                held = (
                                    _bpm_range_text(library_range)
                                    if library_claimed
                                    else "no BPM range claim"
                                )
                                raise StaleAnalysisTargetError(
                                    "stale SONARA result rejected: track_id="
                                    f"{write.target.track_id} was analysed with "
                                    f"{_bpm_range_text(job_range)}, but the library now "
                                    f"holds {held}"
                                )
                            _upsert_sonara_core(
                                connection,
                                write=write,
                            )
                            _upsert_sonara_timeline(
                                connection,
                                write=write,
                            )
                            write_valid_embedding_in_transaction(
                                connection=connection,
                                track=_embedding_track(write.target),
                                family=write.embedding.family,
                                embedding=write.embedding.vector,
                                analyzed_at=write.embedding.analyzed_at,
                            )
                            _upsert_sonara_fingerprint(
                                connection,
                                write=write,
                            )
                        except Exception as error:
                            _rollback_savepoint(connection, name, error)
                            results.append(_error_result(write.target, error))
                        else:
                            _release_savepoint(connection, name)
                            results.append(
                                AnalysisWriteResult(
                                    target=write.target,
                                    written_outputs=write.outputs,
                                )
                            )
                    _bump_write_generation(connection)
                    connection.commit()
                except BaseException:
                    if connection.in_transaction:
                        connection.rollback()
                    raise
        return tuple(results)

    def save_maest_results(
        self,
        writes: Sequence[MaestWrite],
    ) -> tuple[AnalysisWriteResult, ...]:
        selected = tuple(writes)
        if any(not isinstance(write, MaestWrite) for write in selected):
            raise TypeError("writes must contain only MaestWrite values")
        if not selected:
            return ()
        results: list[AnalysisWriteResult] = []
        self._discard_library_vectors()
        with self._write_lock:
            with closing(self.connect()) as connection:
                try:
                    connection.execute("BEGIN IMMEDIATE")
                    catalog_uuid = _catalog_uuid(connection)
                    for index, write in enumerate(selected):
                        name = _savepoint(connection, index)
                        try:
                            normalize_analysis_outputs(write.outputs)
                            _require_current_target(
                                connection,
                                write.target,
                                catalog_uuid=catalog_uuid,
                            )
                            _upsert_maest_analysis(
                                connection,
                                write=write,
                            )
                            # Genres are searchable text, so the index has to
                            # follow the write that produced them.
                            upsert_track_search_fts(
                                connection,
                                write.target.track_id,
                            )
                            if write.embedding is not None:
                                _write_embedding_output(
                                    connection,
                                    target=write.target,
                                    output=write.embedding,
                                )
                        except Exception as error:
                            _rollback_savepoint(connection, name, error)
                            results.append(_error_result(write.target, error))
                        else:
                            _release_savepoint(connection, name)
                            results.append(
                                AnalysisWriteResult(
                                    target=write.target,
                                    written_outputs=write.outputs,
                                )
                            )
                    _bump_write_generation(connection)
                    connection.commit()
                except BaseException:
                    if connection.in_transaction:
                        connection.rollback()
                    raise
        return tuple(results)

    def save_sheetsage2_results(
        self,
        writes: Sequence[SheetSage2Write],
    ) -> tuple[AnalysisWriteResult, ...]:
        """Replace one track's timeline, summaries and all layers atomically."""
        from ..track_models import TrackFileState

        selected = tuple(writes)
        if any(not isinstance(write, SheetSage2Write) for write in selected):
            raise TypeError("writes must contain only SheetSage2Write values")
        if not selected:
            return ()
        results: list[AnalysisWriteResult] = []
        self._discard_library_vectors()
        with self._write_lock:
            with closing(self.connect()) as connection:
                try:
                    connection.execute("BEGIN IMMEDIATE")
                    catalog_uuid = _catalog_uuid(connection)
                    for index, write in enumerate(selected):
                        name = _savepoint(connection, index)
                        try:
                            _require_current_target(connection, write.target, catalog_uuid=catalog_uuid)
                            TrackRepository._require_expected_file_state(
                                self,
                                connection,
                                TrackFileState(
                                    catalog_uuid=write.target.catalog_uuid,
                                    track_id=write.target.track_id,
                                    track_uuid=write.target.track_uuid,
                                    file_path=write.file_path,
                                    file_size_bytes=write.file_size_bytes,
                                    file_modified_ns=write.file_modified_ns,
                                    missing_since=None,
                                ),
                            )
                            try:
                                file_stat = Path(write.file_path).stat()
                            except OSError as error:
                                raise StaleAnalysisTargetError("SheetSage2 source file is unavailable") from error
                            if (
                                file_stat.st_size != write.file_size_bytes
                                or file_stat.st_mtime_ns != write.file_modified_ns
                            ):
                                raise StaleAnalysisTargetError("SheetSage2 source file changed after candidate selection")
                            upsert_sheetsage2_analysis(connection, write)
                            _write_embedding_output(connection, target=write.target, output=write.embedding)
                        except Exception as error:
                            _rollback_savepoint(connection, name, error)
                            results.append(_error_result(write.target, error))
                        else:
                            _release_savepoint(connection, name)
                            results.append(AnalysisWriteResult(target=write.target, written_outputs=write.outputs))
                    _bump_write_generation(connection)
                    connection.commit()
                except BaseException:
                    if connection.in_transaction:
                        connection.rollback()
                    raise
        return tuple(results)

    def save_embedding_results(
        self,
        writes: Sequence[EmbeddingWrite],
    ) -> tuple[AnalysisWriteResult, ...]:
        selected = tuple(writes)
        if any(not isinstance(write, EmbeddingWrite) for write in selected):
            raise TypeError("writes must contain only EmbeddingWrite values")
        if not selected:
            return ()
        results: list[AnalysisWriteResult] = []
        self._discard_library_vectors()
        with self._write_lock:
            with closing(self.connect()) as connection:
                try:
                    connection.execute("BEGIN IMMEDIATE")
                    catalog_uuid = _catalog_uuid(connection)
                    for index, write in enumerate(selected):
                        name = _savepoint(connection, index)
                        output = AnalysisOutput(
                            write.output.family,
                            "embedding",
                        )
                        try:
                            normalize_analysis_outputs((output,))
                            _require_current_target(
                                connection,
                                write.target,
                                catalog_uuid=catalog_uuid,
                            )
                            if table_for_output(output) is None:
                                raise ValueError(
                                    "embedding output has no library table"
                                )
                            _write_embedding_output(
                                connection,
                                target=write.target,
                                output=write.output,
                            )
                        except Exception as error:
                            _rollback_savepoint(connection, name, error)
                            results.append(_error_result(write.target, error))
                        else:
                            _release_savepoint(connection, name)
                            results.append(
                                AnalysisWriteResult(
                                    target=write.target,
                                    written_outputs=(output,),
                                )
                            )
                    _bump_write_generation(connection)
                    connection.commit()
                except BaseException:
                    if connection.in_transaction:
                        connection.rollback()
                    raise
        return tuple(results)

    def load_analysis_vectors(
        self,
        output: AnalysisOutput,
        *,
        targets: Sequence[AnalysisTarget] | None = None,
        layer: int | None = None,
    ) -> tuple[AnalysisVectorRow, ...]:
        if output.output_kind != "embedding":
            raise ValueError("vector loading requires an embedding output")
        layer = validate_embedding_layer(output.analysis_family, layer)
        cache_key = (*output.key, layer)
        with self._write_lock:
            with closing(self.connect()) as connection:
                connection.execute("BEGIN")
                catalog_uuid = _catalog_uuid(connection)
                normalize_analysis_outputs((output,))
                table = table_for_output(output)
                fingerprint: tuple[object, ...] | None = None
                # Every full-library load is cached, one entry per layer read.
                if targets is None and table is not None:
                    fingerprint = _library_vector_fingerprint(
                        connection,
                        table=table,
                        catalog_uuid=catalog_uuid,
                        output=output,
                        layer=layer,
                    )
                    cached = self._cached_library_vectors(cache_key, fingerprint)
                    if cached is not None:
                        return cached
                selected = _selected_targets(
                    connection,
                    catalog_uuid=catalog_uuid,
                    targets=targets,
                )
                vectors = read_valid_embeddings(
                    family=output.analysis_family,
                    identities={
                        target.track_id: target.track_uuid
                        for target in selected
                    },
                    catalog_uuid=catalog_uuid,
                    connection=connection,
                    layer=layer,
                )
                rows = tuple(
                    AnalysisVectorRow(
                        target=target,
                        output=output,
                        vector=_readonly(vectors[target.track_id]),
                    )
                    for target in selected
                    if target.track_id in vectors
                )
                if fingerprint is not None:
                    self._store_library_vectors(cache_key, fingerprint, rows)
                return rows

    def embedding_layers_capability(self, family: str) -> str:
        with closing(self.connect()) as connection:
            return embedding_layers_capability(connection, family)

    def require_embedding_layer_storage(self, family: str) -> None:
        with closing(self.connect()) as connection:
            require_embedding_layers(connection, family)

    def embedding_layer_counts(self, family: str) -> dict[int, int]:
        """Current tracks with a stored row at each layer of *family*.

        Readiness is row presence: no vector is read, vectors are validated
        when written. One analysis writes every layer of a track under one
        track UUID, so the identity is checked once per track, on its
        default-layer row. Both joins stay on indexes: the default-layer
        partial index and the (track_id, layer) primary key.
        """

        layers = EMBEDDING_LAYERS.get(family)
        if layers is None:
            raise ValueError(f"{family} embeddings have no layers")
        table = table_for_output(AnalysisOutput(family, "embedding"))
        with closing(self.connect()) as connection:
            require_embedding_layers(connection, family)
            # The default layer is a literal so the partial index applies.
            rows = connection.execute(
                f"""
                SELECT stored.layer, COUNT(*)
                FROM {table} AS head
                JOIN tracks
                  ON tracks.track_id = head.track_id
                 AND tracks.track_uuid = head.track_uuid
                JOIN {table} AS stored
                  ON stored.track_id = head.track_id
                WHERE head.layer = {int(layers.default)}
                  AND tracks.missing_since IS NULL
                GROUP BY stored.layer
                """
            ).fetchall()
        counts = dict.fromkeys(range(1, layers.count + 1), 0)
        counts.update((int(layer), int(count)) for layer, count in rows)
        return counts

    def random_embedding_target(
        self,
        output: AnalysisOutput,
        *,
        exclude_track_ids: Sequence[int] = (),
        layer: int | None = None,
    ) -> AnalysisTarget | None:
        """Pick one current embedded target without reading any vector.

        Row presence under the current identity, dimension, and normalization
        is what makes a track selectable, and all three are stored columns.
        The blob itself adds nothing to that decision: its byte length is a
        table constraint, and its values were validated on write.
        """

        if output.output_kind != "embedding":
            raise ValueError("embedding target selection requires an embedding output")
        layer = validate_embedding_layer(output.analysis_family, layer)
        table = table_for_output(output)
        if table is None:
            raise ValueError("embedding output has no library table")
        spec = current_embedding_spec(output.analysis_family)
        excluded_ids = tuple(sorted({int(track_id) for track_id in exclude_track_ids}))
        excluded_json = json.dumps(excluded_ids, separators=(",", ":"))
        selectable_sql = f"""
            FROM {table} AS embeddings
            JOIN tracks
              ON tracks.track_id = embeddings.track_id
             AND tracks.track_uuid = embeddings.track_uuid
            WHERE tracks.missing_since IS NULL
              AND embeddings.dim = ?
              AND embeddings.normalization = ?
        """
        spec_parameters = (spec.dimension, spec.normalization)
        if layer is not None:
            selectable_sql += " AND embeddings.layer = ?"
            spec_parameters += (layer,)
        with self._write_lock:
            with closing(self.connect()) as connection:
                if layer is not None:
                    require_embedding_layers(connection, output.analysis_family)
                catalog_uuid = _catalog_uuid(connection)
                normalize_analysis_outputs((output,))
                available_track_count = int(
                    connection.execute(
                        f"""
                        SELECT COUNT(*)
                        {selectable_sql}
                          AND embeddings.track_id NOT IN (
                              SELECT CAST(value AS INTEGER)
                              FROM json_each(?)
                          )
                        """,
                        (*spec_parameters, excluded_json),
                    ).fetchone()[0]
                )
                if available_track_count == 0:
                    return None
                offset = secrets.randbelow(available_track_count)
                row = connection.execute(
                    f"""
                    SELECT
                        tracks.track_id,
                        tracks.track_uuid
                    {selectable_sql}
                      AND embeddings.track_id NOT IN (
                          SELECT CAST(value AS INTEGER)
                          FROM json_each(?)
                      )
                    ORDER BY embeddings.track_id
                    LIMIT 1 OFFSET ?
                    """,
                    (*spec_parameters, excluded_json, offset),
                ).fetchone()
                if row is None:
                    raise RuntimeError(
                        "current embedding target selection changed during read"
                    )
                return AnalysisTarget(
                    catalog_uuid=catalog_uuid,
                    track_id=int(row["track_id"]),
                    track_uuid=str(row["track_uuid"]),
                )

    def load_sonara_feature_rows(
        self,
        output: AnalysisOutput,
        *,
        targets: Sequence[AnalysisTarget] | None = None,
    ) -> tuple[SonaraFeatureRow, ...]:
        if output.key != ("sonara", "core"):
            raise ValueError("SONARA feature loading requires a SONARA core output")
        with self._write_lock:
            with closing(self.connect()) as core_connection:
                catalog_uuid = _catalog_uuid(core_connection)
                normalize_analysis_outputs((output,))
                selected = _selected_targets(
                    core_connection,
                    catalog_uuid=catalog_uuid,
                    targets=targets,
                )
                selected_by_id = {target.track_id: target for target in selected}
                if not selected_by_id:
                    return ()
                if targets is None:
                    rows = core_connection.execute(
                        f"""
                        SELECT {", ".join(SONARA_CORE_COLUMNS)}
                        FROM sonara_features
                        ORDER BY track_id
                        """
                    ).fetchall()
                else:
                    rows = core_connection.execute(
                        f"""
                        SELECT {", ".join(SONARA_CORE_COLUMNS)}
                        FROM sonara_features
                        WHERE track_id IN (
                              SELECT CAST(value AS INTEGER)
                              FROM json_each(?)
                          )
                        ORDER BY track_id
                        """,
                        (json.dumps(list(selected_by_id), separators=(",", ":")),),
                    ).fetchall()
        # The fetched rows need no connection: checking a whole library takes
        # seconds, and under the lock it would stall every other read.
        result: list[SonaraFeatureRow] = []
        for row in rows:
            target = selected_by_id.get(int(row["track_id"]))
            if target is None:
                continue
            valid, _reason = validate_sonara_core_row(
                row,
                expected_track_id=target.track_id,
            )
            if not valid:
                continue
            values: dict[str, object] = {}
            for column in SONARA_CORE_COLUMNS:
                # No ranking reads the stored descriptors, so search rows skip them.
                if column in _SONARA_IDENTITY_COLUMNS or column in SONARA_DESCRIPTOR_COLUMNS:
                    continue
                value = row[column]
                dim = SONARA_CORE_VECTOR_DIMS.get(column)
                if dim is not None:
                    vector = np.frombuffer(
                        value,
                        dtype=FLOAT32_LE,
                    )
                    values[column] = tuple(float(item) for item in vector)
                else:
                    values[column] = value
            result.append(
                SonaraFeatureRow(
                    target=target,
                    output=output,
                    values=MappingProxyType(values),
                )
            )
        return tuple(result)

    def sonara_analysis_stamp(self) -> tuple[str, int, str | None]:
        """Catalog, SONARA track count and newest SONARA write: changes on any reanalysis.

        One write stores Core and Timeline together, so the Core date stands
        for both. The Timeline's own date sits behind its JSON, and reading it
        walks the whole table: 4 GB at 43,000 tracks.
        """

        with self._write_lock:
            with closing(self.connect()) as connection:
                count, core_at = connection.execute(
                    """
                    SELECT count(*), max(s.analyzed_at)
                    FROM sonara_features s JOIN tracks t USING(track_id)
                    WHERE t.missing_since IS NULL
                    """
                ).fetchone()
                require_sonara_timeline(connection)
                return _catalog_uuid(connection), int(count), core_at

    def load_sonara_timelines(
        self,
        targets: Sequence[AnalysisTarget],
    ) -> dict[AnalysisTarget, Mapping[str, object]]:
        """Stored Timeline objects of current *targets*; a stale or absent row is left out."""

        return {
            target: payload
            for target, (payload, _frame_seconds) in self.load_sonara_timeline_frames(targets).items()
        }

    def load_sonara_timeline_frames(
        self,
        targets: Sequence[AnalysisTarget],
    ) -> dict[AnalysisTarget, tuple[Mapping[str, object], float]]:
        """Stored Timeline objects with the seconds one frame index spans.

        ``beats``, ``onsets`` and ``downbeats`` are frame indices, and only the
        row knows their scale: ``hop_length / sample_rate_hz``.
        """

        with self._write_lock:
            with closing(self.connect()) as connection:
                catalog_uuid = _catalog_uuid(connection)
                require_sonara_timeline(connection)
                selected = {
                    target.track_id: target
                    for target in _selected_targets(
                        connection, catalog_uuid=catalog_uuid, targets=targets
                    )
                }
                rows = connection.execute(
                    """
                    SELECT track_id, track_uuid, sample_rate_hz, hop_length, timeline_json
                    FROM sonara_timeline
                    WHERE track_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))
                    """,
                    (json.dumps(list(selected), separators=(",", ":")),),
                ).fetchall()
        result: dict[AnalysisTarget, tuple[Mapping[str, object], float]] = {}
        for row in rows:
            target = selected.get(int(row["track_id"]))
            if target is not None and row["track_uuid"] == target.track_uuid:
                result[target] = (
                    json.loads(row["timeline_json"]),
                    int(row["hop_length"]) / int(row["sample_rate_hz"]),
                )
        return result

    def random_sonara_target(
        self,
        output: AnalysisOutput,
        *,
        exclude_track_ids: Sequence[int] = (),
    ) -> AnalysisTarget | None:
        """Pick one current SONARA target without reading its feature vectors."""

        if output.key != ("sonara", "core"):
            raise ValueError("SONARA target selection requires a SONARA core output")
        excluded_ids = tuple(sorted({int(track_id) for track_id in exclude_track_ids}))
        excluded_json = json.dumps(excluded_ids, separators=(",", ":"))
        with self._write_lock:
            with closing(self.connect()) as core_connection:
                catalog_uuid = _catalog_uuid(core_connection)
                normalize_analysis_outputs((output,))
                total_track_count = int(
                    core_connection.execute(
                        """
                        SELECT COUNT(*)
                        FROM tracks
                        WHERE missing_since IS NULL
                        """
                    ).fetchone()[0]
                )
                if total_track_count == 0:
                    return None
                sonara_track_count = int(
                    core_connection.execute(
                        f"SELECT COUNT(*) {_CURRENT_SONARA_TARGETS_SQL}"
                    ).fetchone()[0]
                )
                if sonara_track_count == 0:
                    return None
                available_track_count = int(
                    core_connection.execute(
                        f"""
                        SELECT COUNT(*)
                        {_CURRENT_SONARA_TARGETS_SQL}
                          AND sonara.track_id NOT IN (
                              SELECT CAST(value AS INTEGER)
                              FROM json_each(?)
                          )
                        """,
                        (excluded_json,),
                    ).fetchone()[0]
                )
                if available_track_count == 0:
                    return None
                offset = secrets.randbelow(available_track_count)
                row = core_connection.execute(
                    f"""
                    SELECT
                        tracks.track_id,
                        tracks.track_uuid
                    {_CURRENT_SONARA_TARGETS_SQL}
                      AND sonara.track_id NOT IN (
                          SELECT CAST(value AS INTEGER)
                          FROM json_each(?)
                      )
                    ORDER BY sonara.track_id
                    LIMIT 1 OFFSET ?
                    """,
                    (excluded_json, offset),
                ).fetchone()
                if row is None:
                    raise RuntimeError(
                        "current SONARA target selection changed during read"
                    )
                return AnalysisTarget(
                    catalog_uuid=catalog_uuid,
                    track_id=int(row["track_id"]),
                    track_uuid=str(row["track_uuid"]),
                )

    def classifier_work_count(
        self,
        specification: ClassifierSpecification,
        *,
        limit: int | None = None,
    ) -> int:
        """Count rows that already contain every input required by a classifier."""

        if not isinstance(specification, ClassifierSpecification):
            raise TypeError("specification must be a ClassifierSpecification")
        if limit is not None:
            if isinstance(limit, bool) or not isinstance(limit, int) or limit < 0:
                raise ValueError("limit must be a non-negative integer or None")
            if limit == 0:
                return 0
        _columns, joins, _embedding_columns = _classifier_input_query_parts(
            specification
        )
        with self._write_lock:
            with closing(self.connect()) as connection:
                count = _count_classifier_work(connection, specification, joins)
        return count if limit is None else min(count, limit)

    def load_classifier_work_batch(
        self,
        specification: ClassifierSpecification,
        *,
        after_track_id: int,
        limit: int,
    ) -> tuple[tuple[ClassifierCandidate, ClassifierFeatureRow], ...]:
        """Load one classifier batch from stored analysis rows.

        Classifier input data is trusted once written.  This path therefore
        selects current tracks by the presence of their required rows and does
        not perform a library-wide payload or generation validation pass.
        """

        if not isinstance(specification, ClassifierSpecification):
            raise TypeError("specification must be a ClassifierSpecification")
        if (
            isinstance(after_track_id, bool)
            or not isinstance(after_track_id, int)
            or after_track_id < 0
        ):
            raise ValueError("after_track_id must be a non-negative integer")
        if isinstance(limit, bool) or not isinstance(limit, int) or limit < 0:
            raise ValueError("limit must be a non-negative integer")
        if limit == 0:
            return ()
        columns, joins, embedding_columns = _classifier_input_query_parts(
            specification
        )
        with self._write_lock:
            with closing(self.connect()) as connection:
                catalog_uuid = _catalog_uuid(connection)
                rows = _read_classifier_work_rows(
                    connection,
                    specification,
                    columns,
                    joins,
                    after_track_id=after_track_id,
                    limit=limit,
                )
        return tuple(
            _classifier_work_item_from_row(
                row,
                specification,
                catalog_uuid=catalog_uuid,
                embedding_columns=embedding_columns,
            )
            for row in rows
        )

    def save_classifier_scores(
        self,
        writes: Sequence[ClassifierScoreWrite],
    ) -> tuple[AnalysisWriteResult, ...]:
        selected = tuple(writes)
        if any(not isinstance(write, ClassifierScoreWrite) for write in selected):
            raise TypeError("writes must contain only ClassifierScoreWrite values")
        if not selected:
            return ()
        results: list[AnalysisWriteResult] = []
        with self._write_lock:
            with closing(self.connect()) as core_connection:
                try:
                    core_connection.execute("BEGIN IMMEDIATE")
                    for index, write in enumerate(selected):
                        name = _savepoint(core_connection, index)
                        try:
                            _validate_classifier_score(
                                write.score,
                                write.specification,
                            )
                            _upsert_classifier_score(
                                core_connection,
                                write.score,
                            )
                        except Exception as error:
                            _rollback_savepoint(core_connection, name, error)
                            results.append(_error_result(write.target, error))
                        else:
                            _release_savepoint(core_connection, name)
                            results.append(AnalysisWriteResult(target=write.target))
                    core_connection.commit()
                except BaseException:
                    if core_connection.in_transaction:
                        core_connection.rollback()
                    raise
        return tuple(results)

    def reset_analysis_outputs(
        self,
        outputs: Sequence[AnalysisOutput],
    ) -> AnalysisResetResult:
        normalized = normalize_analysis_outputs(outputs)
        if any(output.analysis_family == "sheetsage2" for output in normalized):
            normalized = tuple(dict.fromkeys(
                child
                for output in normalized
                for child in (
                    tuple(AnalysisOutput("sheetsage2", kind) for kind in ("timeline", "features", "embedding"))
                    if output.analysis_family == "sheetsage2" else (output,)
                )
            ))
        self._discard_library_vectors()
        with self._write_lock:
            with closing(self.connect()) as connection:
                try:
                    connection.execute("BEGIN IMMEDIATE")
                    normalize_analysis_outputs(normalized)
                    if any(output.key == ("sonara", "timeline") for output in normalized):
                        require_sonara_timeline(connection)
                    core_deleted = 0
                    embedding_deleted = 0
                    for output in normalized:
                        if output.key == ("sonara", "core"):
                            cursor = connection.execute(
                                "DELETE FROM sonara_features"
                            )
                            core_deleted += max(
                                0,
                                int(cursor.rowcount),
                            )
                            connection.execute(
                                """
                                UPDATE library
                                SET sonara_bpm_min = NULL,
                                    sonara_bpm_max = NULL,
                                    sonara_bpm_range_none = 0,
                                    updated_at = ?
                                WHERE singleton_id = 1
                                """,
                                (utc_now_text(),),
                            )
                        elif output.key == ("maest", "analysis"):
                            # Read the affected tracks first: once the rows are
                            # gone there is nothing left to reindex from.
                            indexed_track_ids = [
                                int(row[0])
                                for row in connection.execute(
                                    "SELECT track_id FROM maest_genres"
                                )
                            ]
                            cursor = connection.execute(
                                "DELETE FROM maest_genres"
                            )
                            core_deleted += max(
                                0,
                                int(cursor.rowcount),
                            )
                            for track_id in indexed_track_ids:
                                upsert_track_search_fts(connection, track_id)
                        else:
                            table = table_for_output(output)
                            if table is None:
                                raise ValueError("unsupported analysis output reset")
                            deleted_tracks = None
                            if (
                                output.output_kind == "embedding"
                                and output.analysis_family in EMBEDDING_LAYERS
                            ):
                                require_embedding_layers(connection, output.analysis_family)
                                deleted_tracks = int(connection.execute(
                                    f"SELECT COUNT(DISTINCT track_id) FROM {table}"
                                ).fetchone()[0])
                            cursor = connection.execute(f"DELETE FROM {table}")
                            deleted = (
                                deleted_tracks if deleted_tracks is not None
                                else max(0, int(cursor.rowcount))
                            )
                            if output.output_kind == "embedding":
                                embedding_deleted += deleted
                            else:
                                core_deleted += deleted
                    classifier_deleted = 0
                    _bump_write_generation(connection)
                    connection.commit()
                except BaseException:
                    if connection.in_transaction:
                        connection.rollback()
                    raise
        return AnalysisResetResult(
            feature_rows_deleted=core_deleted,
            embedding_rows_deleted=embedding_deleted,
            classifier_rows_deleted=classifier_deleted,
        )

    def reset_classifier_scores(
        self,
        classifier_keys: Sequence[str],
    ) -> AnalysisResetResult:
        keys = tuple(
            dict.fromkeys(
                str(value).strip() for value in classifier_keys if str(value).strip()
            )
        )
        if not keys:
            raise ValueError("at least one classifier key is required")
        with self._write_lock:
            with closing(self.connect()) as core_connection:
                try:
                    core_connection.execute("BEGIN IMMEDIATE")
                    placeholders = ", ".join("?" for _ in keys)
                    cursor = core_connection.execute(
                        f"""
                        DELETE FROM classifier_scores
                        WHERE classifier_key IN ({placeholders})
                        """,
                        keys,
                    )
                    deleted = max(0, int(cursor.rowcount))
                    core_connection.commit()
                except BaseException:
                    if core_connection.in_transaction:
                        core_connection.rollback()
                    raise
        return AnalysisResetResult(classifier_rows_deleted=deleted)
