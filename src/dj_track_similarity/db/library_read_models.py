"""Stored library rows and read-model assembly."""

from __future__ import annotations

import json
import math
import sqlite3
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from ..analysis_models import (
    EMBEDDING_LAYERS,
    AnalysisOutput,
    OUTPUT_KINDS_BY_FAMILY,
    current_embedding_spec,
)
from .embeddings import EmbeddingTrackIdentity, validate_embedding_row_metadata
from ..library_models import (
    AnalysisCoverage,
    ClassifierScoreDetail,
    ClassifierScoreSummary,
    FileTags,
    MaestAnalysis,
    MaestGenre,
    SonaraCore,
    TrackSummary,
    VectorSummary,
)
from ..maest_analysis_validation import (
    MAEST_ANALYSIS_COLUMNS,
    parse_maest_genres_json,
    validate_maest_analysis_row,
)
from .sonara_core_validation import (
    SONARA_CORE_COLUMNS,
    SONARA_DESCRIPTOR_COLUMNS,
    SONARA_DESCRIPTOR_VECTOR_DIMS,
    validate_sonara_core_row,
)
from .sheetsage2 import ready_sheetsage2_target_keys


_EMBEDDING_TABLES: tuple[tuple[str, str, str], ...] = (
    ("maest", "embedding", "maest_embeddings"),
    ("mert_v2", "embedding", "mert_v2_embeddings"),
    ("muq", "embedding", "muq_embeddings"),
    ("mulan", "embedding", "mulan_embeddings"),
    ("clap", "embedding", "clap_embeddings"),
)


_SONARA_VECTOR_SUMMARIES = (
    VectorSummary("mfcc_mean", 13),
    VectorSummary("chroma_mean", 12),
    VectorSummary("spectral_contrast_mean", 7),
)


@dataclass(frozen=True)
class _ReadContext:
    catalog_uuid: str
    outputs: Mapping[tuple[str, str], AnalysisOutput]


def _json_ids(track_ids: Iterable[int]) -> str:
    return json.dumps(
        sorted({int(track_id) for track_id in track_ids}),
        separators=(",", ":"),
    )


def _optional_text(value: object) -> str | None:
    return None if value is None else str(value)


def _optional_int(value: object) -> int | None:
    return None if value is None else int(value)


def _optional_float(value: object) -> float | None:
    return None if value is None else float(value)


def _json_array(raw: object, field_name: str) -> list[object]:
    try:
        value = json.loads(str(raw))
    except (TypeError, json.JSONDecodeError) as error:
        raise RuntimeError(f"{field_name} is not valid JSON") from error
    if not isinstance(value, list):
        raise RuntimeError(f"{field_name} must be a JSON array")
    return value


def _json_object(raw: object, field_name: str) -> dict[str, object]:
    try:
        value = json.loads(str(raw))
    except (TypeError, json.JSONDecodeError) as error:
        raise RuntimeError(f"{field_name} is not valid JSON") from error
    if not isinstance(value, dict):
        raise RuntimeError(f"{field_name} must be a JSON object")
    return {str(key): child for key, child in value.items()}


def _json_object_sequence(
    raw: object, field_name: str
) -> tuple[dict[str, object], ...]:
    values = _json_array(raw, field_name)
    if any(not isinstance(value, dict) for value in values):
        raise RuntimeError(f"{field_name} entries must be JSON objects")
    return tuple(
        {str(key): child for key, child in value.items()}
        for value in values
        if isinstance(value, dict)
    )


def _parse_genres(raw: object) -> tuple[str, ...]:
    values = _json_array(raw, "tags.genres_json")
    if any(not isinstance(value, str) for value in values):
        raise RuntimeError("tags.genres_json entries must be strings")
    return tuple(str(value) for value in values)


def _parse_maest_genres(raw: object) -> tuple[MaestGenre, ...]:
    return tuple(
        MaestGenre(
            rank=rank,
            genre_name=label,
            score=score,
        )
        for rank, (label, score) in enumerate(
            parse_maest_genres_json(raw),
            start=1,
        )
    )


def _parse_probabilities(raw: object) -> Mapping[str, float] | None:
    values = _json_object(raw, "classifier_scores.probabilities_json")
    probabilities: dict[str, float] = {}
    for label, value in values.items():
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return None
        score = float(value)
        if not math.isfinite(score) or not 0.0 <= score <= 1.0:
            return None
        probabilities[label] = score
    return probabilities


def _parse_feature_names(raw: object) -> tuple[str, ...] | None:
    values = _json_array(raw, "classifier_scores.feature_names_json")
    if (
        not values
        or any(not isinstance(value, str) or not value.strip() for value in values)
        or len(set(values)) != len(values)
    ):
        return None
    return tuple(str(value) for value in values)


def _read_context(
    connection: sqlite3.Connection,
    *,
    expected_catalog_uuid: str,
) -> _ReadContext:
    library = connection.execute(
        """
        SELECT catalog_uuid
        FROM library
        WHERE singleton_id = 1
        """
    ).fetchone()
    actual_catalog_uuid = None if library is None else str(library[0])
    if actual_catalog_uuid != expected_catalog_uuid:
        raise RuntimeError("library does not belong to the selected catalog")

    outputs = {
        (family, kind): AnalysisOutput(family, kind)
        for family, kinds in OUTPUT_KINDS_BY_FAMILY.items()
        for kind in kinds
    }
    return _ReadContext(
        catalog_uuid=expected_catalog_uuid,
        outputs=outputs,
    )


def _identity_map(
    rows: Sequence[sqlite3.Row],
) -> dict[int, str]:
    return {
        int(row["track_id"]): str(row["track_uuid"])
        for row in rows
    }


def _valid_sonara_core_rows(
    connection: sqlite3.Connection,
    *,
    output: AnalysisOutput | None,
    identities: Mapping[int, str],
    drive_from_requested: bool,
) -> dict[int, sqlite3.Row]:
    if output is None or not identities:
        return {}
    if drive_from_requested:
        rows = connection.execute(
            f"""
            SELECT {", ".join(f"stored.{column}" for column in SONARA_CORE_COLUMNS)}
            FROM json_each(?) requested
            CROSS JOIN sonara_features stored
            WHERE stored.track_id = CAST(requested.value AS INTEGER)
            """,
            (_json_ids(identities),),
        ).fetchall()
    else:
        rows = connection.execute(
            f"""
            SELECT {", ".join(SONARA_CORE_COLUMNS)}
            FROM sonara_features
            WHERE track_id IN (
                  SELECT CAST(value AS INTEGER)
                  FROM json_each(?)
              )
            """,
            (_json_ids(identities),),
        ).fetchall()
    valid_rows: dict[int, sqlite3.Row] = {}
    for row in rows:
        track_id = int(row["track_id"])
        if track_id not in identities:
            continue
        valid, _reason = validate_sonara_core_row(
            row,
            expected_track_id=track_id,
        )
        if valid:
            valid_rows[track_id] = row
    return valid_rows


def _valid_maest_analysis_rows(
    connection: sqlite3.Connection,
    *,
    output: AnalysisOutput | None,
    identities: Mapping[int, str],
    drive_from_requested: bool,
) -> dict[int, sqlite3.Row]:
    if output is None or not identities:
        return {}
    if drive_from_requested:
        rows = connection.execute(
            f"""
            SELECT {", ".join(f"stored.{column}" for column in MAEST_ANALYSIS_COLUMNS)}
            FROM json_each(?) requested
            CROSS JOIN maest_genres stored
            WHERE stored.track_id = CAST(requested.value AS INTEGER)
            """,
            (_json_ids(identities),),
        ).fetchall()
    else:
        rows = connection.execute(
            f"""
            SELECT {", ".join(MAEST_ANALYSIS_COLUMNS)}
            FROM maest_genres
            WHERE track_id IN (
                  SELECT CAST(value AS INTEGER)
                  FROM json_each(?)
              )
            """,
            (_json_ids(identities),),
        ).fetchall()
    valid_rows: dict[int, sqlite3.Row] = {}
    for row in rows:
        track_id = int(row["track_id"])
        if track_id not in identities:
            continue
        valid, _reason = validate_maest_analysis_row(
            row,
            expected_track_id=track_id,
        )
        if valid:
            valid_rows[track_id] = row
    return valid_rows


def _valid_embedding_rows(
    connection: sqlite3.Connection,
    *,
    table: str,
    output: AnalysisOutput | None,
    identities: Mapping[int, str],
    catalog_uuid: str,
    embedding: bool,
    drive_from_requested: bool,
) -> dict[int, Mapping[str, object]]:
    if output is None or not identities:
        return {}
    if embedding:
        try:
            current_embedding_spec(output.analysis_family)
        except ValueError:
            return {}
    layers = EMBEDDING_LAYERS.get(output.analysis_family)
    layer_filter = f"AND layer = {layers.default}" if layers is not None else ""
    embedding_fields = (
        ", dim, normalization, length(embedding_blob) AS embedding_bytes"
        if embedding
        else ""
    )
    if drive_from_requested:
        rows = connection.execute(
            f"""
            SELECT stored.track_id, stored.track_uuid,
                   stored.analyzed_at
                   {embedding_fields}
            FROM json_each(?) requested
            CROSS JOIN {table} stored
            WHERE stored.track_id = CAST(requested.value AS INTEGER)
            {layer_filter}
            """,
            (_json_ids(identities),),
        )
    else:
        rows = connection.execute(
            f"""
            SELECT track_id, track_uuid,
                   analyzed_at
                   {embedding_fields}
            FROM {table}
            WHERE track_id IN (
                  SELECT CAST(value AS INTEGER)
                  FROM json_each(?)
              )
            {layer_filter}
            """,
            (_json_ids(identities),),
        )
    valid: dict[int, Mapping[str, object]] = {}
    for row in rows:
        track_id = int(row["track_id"])
        expected = identities.get(track_id)
        if expected is None:
            continue
        if (
            row["track_id"] != track_id
            or str(row["track_uuid"]) != expected
        ):
            continue
        if embedding:
            valid_embedding, _reason = validate_embedding_row_metadata(
                family=output.analysis_family,
                row=row,
                expected_track=EmbeddingTrackIdentity(
                    catalog_uuid=catalog_uuid,
                    track_id=track_id,
                    track_uuid=expected,
                ),
            )
            if not valid_embedding:
                continue
        valid[track_id] = {
            "track_id": row["track_id"],
            "track_uuid": row["track_uuid"],
            "analyzed_at": row["analyzed_at"],
        }
        if embedding:
            valid[track_id]["dim"] = row["dim"]
            valid[track_id]["normalization"] = row["normalization"]
    return valid


def _current_classifier_details(
    connection: sqlite3.Connection,
    *,
    identities: Mapping[int, str],
    drive_from_requested: bool,
) -> dict[int, tuple[ClassifierScoreDetail, ...]]:
    if not identities:
        return {}
    select_fields = """
        SELECT
            cs.track_id,
            cs.track_uuid,
            cs.classifier_key,
            cs.score,
            cs.predicted_class,
            cs.score_bucket,
            cs.confidence,
            cs.probabilities_json,
            cs.feature_spec_id,
            spec.feature_set,
            spec.feature_names_json,
            cs.positive_label,
            cs.analyzed_at
    """
    current_sql = " ORDER BY cs.track_id, cs.classifier_key"
    params = (_json_ids(identities),)
    if drive_from_requested:
        rows = connection.execute(
            select_fields
            + """
            FROM json_each(?) requested
            CROSS JOIN classifier_scores cs
            JOIN classifier_feature_specs spec ON spec.feature_spec_id = cs.feature_spec_id
            WHERE cs.track_id = CAST(requested.value AS INTEGER)
            """
            + current_sql,
            params,
        )
    else:
        rows = connection.execute(
            select_fields
            + """
            FROM classifier_scores cs
            JOIN classifier_feature_specs spec ON spec.feature_spec_id = cs.feature_spec_id
            WHERE cs.track_id IN (
                  SELECT CAST(value AS INTEGER)
                  FROM json_each(?)
              )
            """
            + current_sql,
            params,
        )
    grouped: defaultdict[int, list[ClassifierScoreDetail]] = defaultdict(list)
    # A feature spec is shared by many tracks in this read snapshot. Validate
    # it once here; the next call reads and validates its current contents again.
    feature_specs: dict[int, tuple[str, ...] | None] = {}
    for row in rows:
        spec_id = int(row["feature_spec_id"])
        if spec_id not in feature_specs:
            feature_specs[spec_id] = _parse_feature_names(row["feature_names_json"])
        feature_names = feature_specs[spec_id]
        if feature_names is None:
            continue
        classifier_key = str(row["classifier_key"])
        probabilities = _parse_probabilities(row["probabilities_json"])
        if probabilities is None:
            continue
        bucket = str(row["score_bucket"])
        if bucket not in {"low", "medium", "high"}:
            continue
        grouped[int(row["track_id"])].append(
            ClassifierScoreDetail(
                classifier_key=classifier_key,
                score=float(row["score"]),
                predicted_class=str(row["predicted_class"]),
                score_bucket=bucket,  # type: ignore[arg-type]
                confidence=float(row["confidence"]),
                probabilities=probabilities,
                feature_set=str(row["feature_set"]),
                feature_names=feature_names,
                positive_label=str(row["positive_label"]),
                analyzed_at=str(row["analyzed_at"]),
            )
        )
    return {track_id: tuple(values) for track_id, values in grouped.items()}


def _coverage_and_classifiers(
    connection: sqlite3.Connection,
    *,
    context: _ReadContext,
    rows: Sequence[sqlite3.Row],
) -> tuple[
    dict[int, AnalysisCoverage],
    dict[int, tuple[ClassifierScoreDetail, ...]],
    dict[tuple[str, str], dict[int, Mapping[str, object]]],
    dict[int, sqlite3.Row],
    dict[int, sqlite3.Row],
]:
    identities = _identity_map(rows)
    drive_from_requested = len(identities) <= 500
    sonara_core = _valid_sonara_core_rows(
        connection,
        output=context.outputs.get(("sonara", "core")),
        identities=identities,
        drive_from_requested=drive_from_requested,
    )
    maest_analysis = _valid_maest_analysis_rows(
        connection,
        output=context.outputs.get(("maest", "analysis")),
        identities=identities,
        drive_from_requested=drive_from_requested,
    )
    embedding_rows: dict[
        tuple[str, str],
        dict[int, Mapping[str, object]],
    ] = {}
    for family, output_kind, table in _EMBEDDING_TABLES:
        embedding_rows[(family, output_kind)] = _valid_embedding_rows(
            connection,
            table=table,
            output=context.outputs.get((family, output_kind)),
            identities=identities,
            catalog_uuid=context.catalog_uuid,
            embedding=True,
            drive_from_requested=drive_from_requested,
        )
    sheetsage2_ready = ready_sheetsage2_target_keys(connection, tuple(identities))
    coverage = {
        track_id: AnalysisCoverage(
            sonara_core=track_id in sonara_core,
            maest_analysis=track_id in maest_analysis,
            maest_embedding=track_id in embedding_rows[("maest", "embedding")],
            mert_v2=track_id in embedding_rows[("mert_v2", "embedding")],
            sheetsage2=(track_id, identities[track_id]) in sheetsage2_ready,
            muq=track_id in embedding_rows[("muq", "embedding")],
            mulan=track_id in embedding_rows[("mulan", "embedding")],
            clap=track_id in embedding_rows[("clap", "embedding")],
        )
        for track_id in identities
    }
    classifiers = _current_classifier_details(
        connection,
        identities=identities,
        drive_from_requested=drive_from_requested,
    )
    return coverage, classifiers, embedding_rows, sonara_core, maest_analysis


def _classifier_summaries(
    details: Sequence[ClassifierScoreDetail],
) -> tuple[ClassifierScoreSummary, ...]:
    return tuple(
        ClassifierScoreSummary(
            classifier_key=detail.classifier_key,
            score=detail.score,
            predicted_class=detail.predicted_class,
            score_bucket=detail.score_bucket,
            confidence=detail.confidence,
        )
        for detail in details
    )


def _track_summary(
    row: sqlite3.Row,
    *,
    catalog_uuid: str,
    coverage: AnalysisCoverage,
    classifiers: Sequence[ClassifierScoreDetail],
    sonara_row: sqlite3.Row | None,
    maest_row: sqlite3.Row | None,
) -> TrackSummary:
    return TrackSummary(
        track_id=int(row["track_id"]),
        catalog_uuid=catalog_uuid,
        track_uuid=str(row["track_uuid"]),
        file_path=str(row["file_path"]),
        file_size_bytes=int(row["file_size_bytes"]),
        audio_format=_optional_text(row["audio_format"]),
        sample_rate_hz=_optional_int(row["sample_rate_hz"]),
        bit_rate_bps=_optional_int(row["bit_rate_bps"]),
        bit_depth=_optional_int(row["bit_depth"]),
        title=_optional_text(row["title"]),
        artist=_optional_text(row["artist"]),
        album=_optional_text(row["album"]),
        tag_bpm=_optional_float(row["tag_bpm"]),
        tag_key=_optional_text(row["tag_key"]),
        sonara_bpm=(
            None if sonara_row is None else _optional_float(sonara_row["detected_bpm"])
        ),
        sonara_key_camelot=(
            None
            if sonara_row is None
            else _optional_text(sonara_row["detected_key_camelot"])
        ),
        maest_genres=(
            () if maest_row is None else _parse_maest_genres(maest_row["genres_json"])
        ),
        audio_duration_seconds=_optional_float(row["audio_duration_seconds"]),
        liked=bool(row["liked"]),
        analysis_coverage=coverage,
        classifier_scores=_classifier_summaries(classifiers),
    )


def _assemble_summaries(
    connection: sqlite3.Connection,
    *,
    context: _ReadContext,
    rows: Sequence[sqlite3.Row],
) -> tuple[TrackSummary, ...]:
    (
        coverage, classifiers, _embedding_rows, sonara_rows, maest_rows
    ) = _coverage_and_classifiers(
        connection,
        context=context,
        rows=rows,
    )
    return tuple(
        _track_summary(
            row,
            catalog_uuid=context.catalog_uuid,
            coverage=coverage[int(row["track_id"])],
            classifiers=classifiers.get(int(row["track_id"]), ()),
            sonara_row=sonara_rows.get(int(row["track_id"])),
            maest_row=maest_rows.get(int(row["track_id"])),
        )
        for row in rows
    )


def _file_tags(row: sqlite3.Row) -> FileTags | None:
    if row["tags_read_at"] is None:
        return None
    return FileTags(
        title=_optional_text(row["title"]),
        artist=_optional_text(row["artist"]),
        album=_optional_text(row["album"]),
        track_number=_optional_text(row["track_number"]),
        label=_optional_text(row["label"]),
        country=_optional_text(row["country"]),
        year=_optional_int(row["year"]),
        tag_key=_optional_text(row["tag_key"]),
        tag_bpm=_optional_float(row["tag_bpm"]),
        comment=_optional_text(row["comment"]),
        genres=_parse_genres(row["genres_json"]),
        tags_read_at=str(row["tags_read_at"]),
    )


def _sonara_core(
    connection: sqlite3.Connection,
    *,
    track_id: int,
    output: AnalysisOutput | None,
) -> SonaraCore | None:
    if output is None:
        return None
    row = connection.execute(
        f"""
        SELECT {", ".join(SONARA_CORE_COLUMNS)}
        FROM sonara_features
        WHERE track_id = ?
        """,
        (track_id,),
    ).fetchone()
    if row is None:
        return None
    valid, _reason = validate_sonara_core_row(
        row,
        expected_track_id=track_id,
    )
    if not valid:
        return None
    return SonaraCore(
        analysis_schema_version=int(row["analysis_schema_version"]),
        detected_bpm=_optional_float(row["detected_bpm"]),
        raw_bpm=_optional_float(row["raw_bpm"]),
        bpm_confidence=_optional_float(row["bpm_confidence"]),
        onset_density_per_second=_optional_float(row["onset_density_per_second"]),
        beat_count=_optional_int(row["beat_count"]),
        tempo_variability=_optional_float(row["tempo_variability"]),
        beat_grid_offset_seconds=_optional_float(row["beat_grid_offset_seconds"]),
        beat_grid_stability=_optional_float(row["beat_grid_stability"]),
        bpm_candidates=()
        if row["bpm_candidates_json"] is None
        else _json_object_sequence(
            row["bpm_candidates_json"],
            "sonara.bpm_candidates_json",
        ),
        detected_key_name=_optional_text(row["detected_key_name"]),
        detected_key_camelot=_optional_text(row["detected_key_camelot"]),
        key_confidence=_optional_float(row["key_confidence"]),
        predominant_chord=_optional_text(row["predominant_chord"]),
        chord_changes_per_second=_optional_float(row["chord_changes_per_second"]),
        key_candidates=()
        if row["key_candidates_json"] is None
        else _json_object_sequence(
            row["key_candidates_json"],
            "sonara.key_candidates_json",
        ),
        energy_score=_optional_float(row["energy_score"]),
        energy_level=_optional_int(row["energy_level"]),
        danceability_score=_optional_float(row["danceability_score"]),
        valence_score=_optional_float(row["valence_score"]),
        acousticness_score=_optional_float(row["acousticness_score"]),
        dissonance_score=_optional_float(row["dissonance_score"]),
        spectral_centroid_hz=_optional_float(row["spectral_centroid_hz"]),
        spectral_bandwidth_hz=_optional_float(row["spectral_bandwidth_hz"]),
        spectral_rolloff_hz=_optional_float(row["spectral_rolloff_hz"]),
        spectral_flatness=_optional_float(row["spectral_flatness"]),
        zero_crossing_rate=_optional_float(row["zero_crossing_rate"]),
        rms_mean=_optional_float(row["rms_mean"]),
        rms_max=_optional_float(row["rms_max"]),
        integrated_loudness_lufs=_optional_float(row["integrated_loudness_lufs"]),
        dynamic_range_db=_optional_float(row["dynamic_range_db"]),
        true_peak_dbtp=_optional_float(row["true_peak_dbtp"]),
        replay_gain_db=_optional_float(row["replay_gain_db"]),
        max_momentary_loudness_lufs=_optional_float(row["max_momentary_loudness_lufs"]),
        loudness_range_lu=_optional_float(row["loudness_range_lu"]),
        analyzed_duration_seconds=_optional_float(row["analyzed_duration_seconds"]),
        intro_end_seconds=_optional_float(row["intro_end_seconds"]),
        outro_start_seconds=_optional_float(row["outro_start_seconds"]),
        leading_silence_seconds=_optional_float(row["leading_silence_seconds"]),
        trailing_silence_seconds=_optional_float(row["trailing_silence_seconds"]),
        energy_curve_hop_seconds=_optional_float(row["energy_curve_hop_seconds"]),
        energy_curve_sample_count=_optional_int(row["energy_curve_sample_count"]),
        energy_curve_min=_optional_float(row["energy_curve_min"]),
        energy_curve_max=_optional_float(row["energy_curve_max"]),
        energy_curve_mean=_optional_float(row["energy_curve_mean"]),
        energy_curve_stddev=_optional_float(row["energy_curve_stddev"]),
        vocal_probability=_optional_float(row["vocal_probability"]),
        mood_happy_score=_optional_float(row["mood_happy_score"]),
        mood_aggressive_score=_optional_float(row["mood_aggressive_score"]),
        mood_relaxed_score=_optional_float(row["mood_relaxed_score"]),
        mood_sad_score=_optional_float(row["mood_sad_score"]),
        aggression_score=_optional_float(row["aggression_score"]),
        aggression_confidence=_optional_float(row["aggression_confidence"]),
        aggression_forcefulness=_optional_float(row["aggression_forcefulness"]),
        aggression_harshness=_optional_float(row["aggression_harshness"]),
        aggression_tension=_optional_float(row["aggression_tension"]),
        aggression_rhythm=_optional_float(row["aggression_rhythm"]),
        vector_summaries=(
            *_SONARA_VECTOR_SUMMARIES,
            *(
                VectorSummary(column.removesuffix("_blob"), dim)
                for column, dim in SONARA_DESCRIPTOR_VECTOR_DIMS.items()
                if row[column] is not None
            ),
        ),
        analyzed_at=str(row["analyzed_at"]),
        # Validated above; stored under the field's own name.
        **{
            column: row[column]
            for column in SONARA_DESCRIPTOR_COLUMNS
            if column not in SONARA_DESCRIPTOR_VECTOR_DIMS
        },
    )


def _maest_analysis(
    connection: sqlite3.Connection,
    *,
    track_id: int,
    output: AnalysisOutput | None,
) -> MaestAnalysis | None:
    if output is None:
        return None
    row = connection.execute(
        f"""
        SELECT {", ".join(MAEST_ANALYSIS_COLUMNS)}
        FROM maest_genres
        WHERE track_id = ?
        """,
        (track_id,),
    ).fetchone()
    if row is None:
        return None
    valid, _reason = validate_maest_analysis_row(
        row,
        expected_track_id=track_id,
    )
    if not valid:
        return None
    syncopated = row["syncopated_rhythm"]
    return MaestAnalysis(
        syncopated_rhythm=(None if syncopated is None else bool(syncopated)),
        genres=_parse_maest_genres(row["genres_json"]),
        analyzed_at=str(row["analyzed_at"]),
    )
