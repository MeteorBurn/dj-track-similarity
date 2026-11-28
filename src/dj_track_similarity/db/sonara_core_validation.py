"""Canonical semantic validation for persisted SONARA Core rows."""

from __future__ import annotations

import json
import math
import sqlite3
from collections.abc import Mapping
from dataclasses import fields
from typing import TypeAlias

import numpy as np

from .ddl import FLOAT32_LE, FLOAT32_LE_BYTES, SonaraRow


SonaraCoreRow: TypeAlias = SonaraRow | Mapping[str, object] | sqlite3.Row

SONARA_CORE_COLUMNS = tuple(field.name for field in fields(SonaraRow))
SONARA_CORE_VECTOR_DIMS: Mapping[str, int] = {
    "mfcc_mean_blob": 13,
    "chroma_mean_blob": 12,
    "spectral_contrast_mean_blob": 7,
}

_UNIT_INTERVAL_FIELDS = (
    "bpm_confidence",
    "beat_grid_stability",
    "key_confidence",
    "energy_score",
    "danceability_score",
    "valence_score",
    "acousticness_score",
    "dissonance_score",
    "spectral_flatness",
    "zero_crossing_rate",
    "vocal_probability",
    "mood_happy_score",
    "mood_aggressive_score",
    "mood_relaxed_score",
    "mood_sad_score",
    "aggression_score",
    "aggression_confidence",
    "aggression_forcefulness",
    "aggression_harshness",
    "aggression_tension",
    "aggression_rhythm",
)
_NON_NEGATIVE_FIELDS = (
    "onset_density_per_second",
    "tempo_variability",
    "beat_grid_offset_seconds",
    "chord_changes_per_second",
    "spectral_centroid_hz",
    "spectral_bandwidth_hz",
    "spectral_rolloff_hz",
    "rms_mean",
    "rms_max",
    "dynamic_range_db",
    "loudness_range_lu",
    "analyzed_duration_seconds",
    "intro_end_seconds",
    "outro_start_seconds",
    "leading_silence_seconds",
    "trailing_silence_seconds",
)
_UNBOUNDED_FINITE_FIELDS = (
    "integrated_loudness_lufs",
    "true_peak_dbtp",
    "replay_gain_db",
    "max_momentary_loudness_lufs",
)
_OPTIONAL_TEXT_FIELDS = (
    "detected_key_name",
    "detected_key_camelot",
    "predominant_chord",
)
# Descriptors stored under their SONARA result key. Every one is nullable: the
# file-level groups are absent when SONARA analysed decoded PCM, and an
# abstaining measure reports a confidence without a value.
SONARA_DESCRIPTOR_UNIT_FIELDS = (
    "spectral_flatness_p10",
    "spectral_flatness_p90",
    "spectral_flux_mean",
    "spectral_entropy_mean",
    "tuning_confidence",
    "hpss_percussive_ratio",
    "rhythm_level_confidence",
    "rhythmic_regularity",
    "rhythmic_regularity_confidence",
    "time_signature_confidence",
    "stereo_side_ratio",
    "stereo_side_ratio_low",
)
SONARA_DESCRIPTOR_NON_NEGATIVE_FIELDS = (
    "rms_std",
    "rms_delta_mean",
    "rms_iqr",
    "rms_p10",
    "rms_p90",
    "zero_crossing_rate_std",
    "spectral_centroid_std",
    "spectral_centroid_delta_mean",
    "spectral_centroid_iqr",
    "spectral_bandwidth_std",
    "spectral_bandwidth_delta_mean",
    "spectral_rolloff_std",
    "spectral_rolloff_p10",
    "spectral_rolloff_p90",
    "spectral_flatness_std",
    "spectral_flatness_iqr",
    "spectral_flux_std",
    "spectral_crest_mean",
    "spectral_irregularity_mean",
    "rhythm_level_double_ratio",
    "rhythm_level_one_and_half_ratio",
    "ebur128_range_lu",
)
SONARA_DESCRIPTOR_FINITE_FIELDS = (
    "spectral_skewness_mean",
    "spectral_kurtosis_excess_mean",
    "spectral_slope_db_per_octave_mean",
    "spectral_decrease_mean",
    "mel_bands_floor_db",
    "ebur128_integrated_lufs",
    "ebur128_momentary_max_lufs",
    "ebur128_short_term_max_lufs",
    "ebur128_true_peak_dbtp",
    "sample_peak_dbfs",
    "crest_factor_db",
    "crest_factor_frame_mean_db",
)
SONARA_DESCRIPTOR_BOUNDED_FIELDS: Mapping[str, tuple[float, float]] = {
    "tuning_offset_cents": (-50.0, 50.0),
    "stereo_correlation_mean": (-1.0, 1.0),
    "stereo_correlation_p05": (-1.0, 1.0),
}
SONARA_DESCRIPTOR_TEXT_FIELDS = ("rhythmic_regularity_label", "time_signature")
SONARA_DESCRIPTOR_VECTOR_DIMS: Mapping[str, int] = {
    "mfcc_std_blob": 13,
    "mfcc_delta_mean_blob": 13,
    "chroma_std_blob": 12,
    "chroma_delta_mean_blob": 12,
    "spectral_contrast_std_blob": 7,
    "mel_bands_mean_blob": 128,
    "mel_bands_std_blob": 128,
}
SONARA_DESCRIPTOR_COLUMNS = frozenset(
    (
        *SONARA_DESCRIPTOR_UNIT_FIELDS,
        *SONARA_DESCRIPTOR_NON_NEGATIVE_FIELDS,
        *SONARA_DESCRIPTOR_FINITE_FIELDS,
        *SONARA_DESCRIPTOR_BOUNDED_FIELDS,
        *SONARA_DESCRIPTOR_TEXT_FIELDS,
        *SONARA_DESCRIPTOR_VECTOR_DIMS,
        "native_sample_rate",
    )
)
_ENERGY_CURVE_FIELDS = (
    "energy_curve_hop_seconds",
    "energy_curve_sample_count",
    "energy_curve_min",
    "energy_curve_max",
    "energy_curve_mean",
    "energy_curve_stddev",
)


def validate_sonara_core_row(
    row: SonaraCoreRow,
    *,
    expected_track_id: int,
) -> tuple[bool, str | None]:
    """Validate one complete SONARA Core row against writer semantics."""

    try:
        values = _row_values(row)
        _validate_identity(
            values,
            expected_track_id=expected_track_id,
        )
        _validate_provenance(values)
        _validate_scalars(values)
        _validate_candidate_json(values)
        _validate_vectors(values)
    except (TypeError, ValueError, OverflowError) as error:
        return False, str(error)
    return True, None


def _row_values(row: SonaraCoreRow) -> dict[str, object]:
    if isinstance(row, SonaraRow):
        return {column: getattr(row, column) for column in SONARA_CORE_COLUMNS}
    if isinstance(row, sqlite3.Row):
        available = set(row.keys())
        missing = sorted(set(SONARA_CORE_COLUMNS) - available)
        if missing:
            raise ValueError("SONARA Core row is missing fields: " + ", ".join(missing))
        return {column: row[column] for column in SONARA_CORE_COLUMNS}
    if isinstance(row, Mapping):
        missing = sorted(set(SONARA_CORE_COLUMNS) - set(row))
        if missing:
            raise ValueError("SONARA Core row is missing fields: " + ", ".join(missing))
        return {column: row[column] for column in SONARA_CORE_COLUMNS}
    raise TypeError("SONARA Core row must be a SonaraRow or row mapping")


def _validate_identity(
    values: Mapping[str, object],
    *,
    expected_track_id: int,
) -> None:
    track_id = _required_int(values["track_id"], "track_id", minimum=1)
    if track_id != expected_track_id:
        raise ValueError("track_id does not match the expected track")
    _canonical_text(values["analyzed_at"], "analyzed_at")


def _validate_provenance(values: Mapping[str, object]) -> None:
    _required_int(
        values["analysis_schema_version"],
        "analysis_schema_version",
        minimum=1,
    )


def _validate_scalars(
    values: Mapping[str, object],
) -> None:
    _optional_number(
        values["detected_bpm"],
        "detected_bpm",
        minimum=0.0,
        strict_minimum=True,
    )
    _optional_number(
        values["raw_bpm"],
        "raw_bpm",
        minimum=0.0,
        strict_minimum=True,
    )
    for field_name in (*_UNIT_INTERVAL_FIELDS, *SONARA_DESCRIPTOR_UNIT_FIELDS):
        _optional_number(
            values[field_name],
            field_name,
            minimum=0.0,
            maximum=1.0,
        )
    for field_name in (*_NON_NEGATIVE_FIELDS, *SONARA_DESCRIPTOR_NON_NEGATIVE_FIELDS):
        _optional_number(
            values[field_name],
            field_name,
            minimum=0.0,
        )
    for field_name in (*_UNBOUNDED_FINITE_FIELDS, *SONARA_DESCRIPTOR_FINITE_FIELDS):
        _optional_number(values[field_name], field_name)
    for field_name, (minimum, maximum) in SONARA_DESCRIPTOR_BOUNDED_FIELDS.items():
        _optional_number(values[field_name], field_name, minimum=minimum, maximum=maximum)
    _optional_int(values["beat_count"], "beat_count", minimum=0)
    _optional_int(values["energy_level"], "energy_level", minimum=1, maximum=10)
    _optional_int(values["native_sample_rate"], "native_sample_rate", minimum=1)
    for field_name in (*_OPTIONAL_TEXT_FIELDS, *SONARA_DESCRIPTOR_TEXT_FIELDS):
        _optional_text(values[field_name], field_name)
    _validate_structure(values)
    _validate_energy_curve(values)


def _validate_structure(values: Mapping[str, object]) -> None:
    duration = _optional_number(
        values["analyzed_duration_seconds"],
        "analyzed_duration_seconds",
        minimum=0.0,
    )
    intro_end = _optional_number(
        values["intro_end_seconds"],
        "intro_end_seconds",
        minimum=0.0,
    )
    outro_start = _optional_number(
        values["outro_start_seconds"],
        "outro_start_seconds",
        minimum=0.0,
    )
    if duration is not None:
        if intro_end is not None and intro_end > duration:
            raise ValueError(
                "intro_end_seconds must not exceed analyzed_duration_seconds"
            )
        if outro_start is not None and outro_start > duration:
            raise ValueError(
                "outro_start_seconds must not exceed analyzed_duration_seconds"
            )
    if intro_end is not None and outro_start is not None and intro_end > outro_start:
        raise ValueError("intro_end_seconds must not exceed outro_start_seconds")


def _validate_energy_curve(values: Mapping[str, object]) -> None:
    present = [values[field_name] is not None for field_name in _ENERGY_CURVE_FIELDS]
    if not any(present):
        return
    if not all(present):
        raise ValueError("energy curve summary fields must be all NULL or all present")
    _optional_number(
        values["energy_curve_hop_seconds"],
        "energy_curve_hop_seconds",
        minimum=0.0,
        strict_minimum=True,
    )
    _optional_int(
        values["energy_curve_sample_count"],
        "energy_curve_sample_count",
        minimum=1,
    )
    minimum = _optional_number(
        values["energy_curve_min"],
        "energy_curve_min",
        minimum=0.0,
        maximum=1.0,
    )
    maximum = _optional_number(
        values["energy_curve_max"],
        "energy_curve_max",
        minimum=0.0,
        maximum=1.0,
    )
    mean = _optional_number(
        values["energy_curve_mean"],
        "energy_curve_mean",
        minimum=0.0,
        maximum=1.0,
    )
    _optional_number(
        values["energy_curve_stddev"],
        "energy_curve_stddev",
        minimum=0.0,
    )
    assert minimum is not None and maximum is not None and mean is not None
    if not minimum <= mean <= maximum:
        raise ValueError("energy curve summary must satisfy minimum <= mean <= maximum")


def _validate_candidate_json(values: Mapping[str, object]) -> None:
    _validate_bpm_candidates(values["bpm_candidates_json"])
    _validate_key_candidates(
        values["key_candidates_json"],
        detected_key_name=values["detected_key_name"],
        detected_key_camelot=values["detected_key_camelot"],
    )


def _validate_bpm_candidates(raw: object) -> None:
    if raw is None:
        return
    candidates = _json_array(raw, "bpm_candidates_json")
    if len(candidates) > 5:
        raise ValueError("bpm_candidates_json must contain at most 5 entries")
    normalized: list[dict[str, float | int]] = []
    previous_score = math.inf
    for index, candidate in enumerate(candidates):
        field_name = f"bpm_candidates_json[{index}]"
        entry = _exact_object(candidate, field_name, {"rank", "bpm", "score"})
        rank = _required_int(entry["rank"], f"{field_name}.rank", minimum=1)
        if rank != index + 1:
            raise ValueError(f"{field_name}.rank must equal {index + 1}")
        bpm = _required_number(
            entry["bpm"],
            f"{field_name}.bpm",
            minimum=0.0,
            strict_minimum=True,
        )
        score = _required_number(entry["score"], f"{field_name}.score")
        if score > previous_score:
            raise ValueError("bpm_candidates_json must be sorted by descending score")
        previous_score = score
        normalized.append({"rank": rank, "bpm": bpm, "score": score})
    _require_canonical_json(raw, normalized, "bpm_candidates_json")


def _validate_key_candidates(
    raw: object,
    *,
    detected_key_name: object,
    detected_key_camelot: object,
) -> None:
    if raw is None:
        return
    candidates = _json_array(raw, "key_candidates_json")
    if len(candidates) > 3:
        raise ValueError("key_candidates_json must contain at most 3 entries")
    normalized: list[dict[str, float | int | str]] = []
    previous_score = math.inf
    for index, candidate in enumerate(candidates):
        field_name = f"key_candidates_json[{index}]"
        entry = _exact_object(
            candidate,
            field_name,
            {"rank", "key_name", "camelot", "score"},
        )
        rank = _required_int(entry["rank"], f"{field_name}.rank", minimum=1)
        if rank != index + 1:
            raise ValueError(f"{field_name}.rank must equal {index + 1}")
        key_name = _canonical_text(entry["key_name"], f"{field_name}.key_name")
        camelot = _canonical_text(entry["camelot"], f"{field_name}.camelot")
        score = _required_number(
            entry["score"],
            f"{field_name}.score",
            minimum=0.0,
            maximum=1.0,
        )
        if score > previous_score:
            raise ValueError("key_candidates_json must be sorted by descending score")
        previous_score = score
        normalized.append(
            {
                "rank": rank,
                "key_name": key_name,
                "camelot": camelot,
                "score": score,
            }
        )
    if normalized:
        first = normalized[0]
        if detected_key_name is not None and first["key_name"] != detected_key_name:
            raise ValueError(
                "first key_candidates_json entry must match detected_key_name"
            )
        if (
            detected_key_camelot is not None
            and first["camelot"] != detected_key_camelot
        ):
            raise ValueError(
                "first key_candidates_json entry must match detected_key_camelot"
            )
    _require_canonical_json(raw, normalized, "key_candidates_json")


def _validate_vectors(values: Mapping[str, object]) -> None:
    for field_name, dim in (*SONARA_CORE_VECTOR_DIMS.items(), *SONARA_DESCRIPTOR_VECTOR_DIMS.items()):
        value = values[field_name]
        if value is None and field_name in SONARA_DESCRIPTOR_VECTOR_DIMS:
            continue
        if not isinstance(value, (bytes, bytearray, memoryview)):
            raise ValueError(f"{field_name} must be a float32-le BLOB")
        payload = bytes(value)
        if len(payload) != dim * FLOAT32_LE_BYTES:
            raise ValueError(
                f"{field_name} must contain exactly {dim} float32-le values"
            )
        vector = np.frombuffer(payload, dtype=FLOAT32_LE)
        if vector.shape != (dim,):
            raise ValueError(
                f"{field_name} must contain exactly {dim} float32-le values"
            )
        if not bool(np.all(np.isfinite(vector))):
            raise ValueError(f"{field_name} contains non-finite values")


def _optional_number(
    value: object,
    field_name: str,
    *,
    minimum: float | None = None,
    maximum: float | None = None,
    strict_minimum: bool = False,
) -> float | None:
    if value is None:
        return None
    return _required_number(
        value,
        field_name,
        minimum=minimum,
        maximum=maximum,
        strict_minimum=strict_minimum,
    )


def _required_number(
    value: object,
    field_name: str,
    *,
    minimum: float | None = None,
    maximum: float | None = None,
    strict_minimum: bool = False,
) -> float:
    if isinstance(value, bool) or not isinstance(
        value,
        (int, float, np.integer, np.floating),
    ):
        raise ValueError(f"{field_name} must be a finite number")
    number = float(value)
    if not math.isfinite(number):
        raise ValueError(f"{field_name} must be a finite number")
    if minimum is not None and (
        number <= minimum if strict_minimum else number < minimum
    ):
        comparator = "greater than" if strict_minimum else "at least"
        raise ValueError(f"{field_name} must be {comparator} {minimum}")
    if maximum is not None and number > maximum:
        raise ValueError(f"{field_name} must be at most {maximum}")
    return number


def _optional_int(
    value: object,
    field_name: str,
    *,
    minimum: int | None = None,
    maximum: int | None = None,
) -> int | None:
    if value is None:
        return None
    return _required_int(
        value,
        field_name,
        minimum=minimum,
        maximum=maximum,
    )


def _required_int(
    value: object,
    field_name: str,
    *,
    minimum: int | None = None,
    maximum: int | None = None,
) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, np.integer)):
        raise ValueError(f"{field_name} must be an integer")
    number = int(value)
    if minimum is not None and number < minimum:
        raise ValueError(f"{field_name} must be at least {minimum}")
    if maximum is not None and number > maximum:
        raise ValueError(f"{field_name} must be at most {maximum}")
    return number


def _optional_text(value: object, field_name: str) -> str | None:
    if value is None:
        return None
    return _canonical_text(value, field_name)


def _canonical_text(value: object, field_name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{field_name} must be a non-empty string")
    if value != value.strip():
        raise ValueError(f"{field_name} must not contain surrounding whitespace")
    return value


def _json_array(raw: object, field_name: str) -> list[object]:
    if not isinstance(raw, str):
        raise ValueError(f"{field_name} must be a JSON string")
    try:
        value = json.loads(raw)
    except (TypeError, json.JSONDecodeError) as error:
        raise ValueError(f"{field_name} is not valid JSON") from error
    if not isinstance(value, list):
        raise ValueError(f"{field_name} must be a JSON array")
    return value


def _exact_object(
    value: object,
    field_name: str,
    expected_keys: set[str],
) -> Mapping[str, object]:
    if not isinstance(value, Mapping):
        raise ValueError(f"{field_name} must be a JSON object")
    if set(value) != expected_keys:
        raise ValueError(f"{field_name} fields must be exactly {sorted(expected_keys)}")
    return value


def _require_canonical_json(
    raw: object,
    normalized: list[dict[str, object]],
    field_name: str,
) -> None:
    canonical = json.dumps(
        normalized,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    )
    if raw != canonical:
        raise ValueError(f"{field_name} is not canonical SONARA JSON")
