"""Current single-library database DDL and typed Python domain models.

This module is standalone — it does NOT import from any other dj_track_similarity
module so it can be used as a migration target without circular dependencies.

Tables (emission order matches FK dependency order):
  1.  library               — singleton library metadata and scan roots
  2.  tracks                — identity + file facts (file_modified_ns INTEGER)
  3.  tags                  — Mutagen tags per track
  4.  sonara_features       — SONARA scalars + three short BLOB vectors
      sonara_timeline       — SONARA time-resolved structure (canonical JSON)
  5.  sonara_embeddings     — SONARA float32-le embedding BLOBs
      sonara_fingerprints   — SONARA native base64 acoustic fingerprints
  6.  maest_genres          — MAEST genre predictions + syncopated_rhythm flag
  7.  maest_embeddings      — MAEST float32-le embedding BLOBs, 13 layers/track
  8.  mert_v2_embeddings    — MERT-v2 float32-le embedding BLOBs, 24 layers/track
  9.  muq_embeddings        — MuQ float32-le embedding BLOBs, 13 layers/track
  10. mulan_embeddings      — MuQ-MuLan float32-le embedding BLOBs
  11. clap_embeddings       — CLAP float32-le embedding BLOBs
  12. classifier_scores     — Rhythm Lab classifier scores
  13. likes                 — user like per track
  14. pair_feedback         — candidate pair ratings with reason_tags_json
  15. transition_feedback   — transition ratings with risk_tags_json
  16. text_search_feedback  — exact-query relevance verdicts from text search
  17. track_search_fts      — FTS5 virtual table (human text only)

"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from types import MappingProxyType
from typing import Optional

# ---------------------------------------------------------------------------
# Stored vector encoding
# ---------------------------------------------------------------------------

#: How a vector lies inside a BLOB column: the "float32-le" named throughout
#: the table list above. It describes bytes that are already written, so this
#: is not a setting -- changing it does not reformat anything, it makes every
#: reader misread every row in every existing library.
FLOAT32_LE = "<f4"

#: Bytes per value under FLOAT32_LE, for the length checks that guard a BLOB
#: before it is decoded. The CHECK constraints below spell the same 4 inline:
#: DDL text cannot interpolate, and those constraints are part of the stored
#: schema that validate_library_schema compares against.
FLOAT32_LE_BYTES = 4

# ---------------------------------------------------------------------------
# DDL strings — one per table, in FK-safe emission order
# ---------------------------------------------------------------------------

_DDL_LIBRARY = """
CREATE TABLE library (
    singleton_id INTEGER PRIMARY KEY CHECK(singleton_id = 1),
    catalog_uuid TEXT    NOT NULL UNIQUE,
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL,
    schema_version INTEGER NOT NULL DEFAULT 1 CHECK(schema_version = 1),
    roots_json   TEXT    NOT NULL DEFAULT '[]'
        CHECK(json_valid(roots_json) AND json_type(roots_json) = 'array'),
    -- The BPM range every SONARA run in this library analyses with. NULL until
    -- the first analysis job claims one; cleared only by a SONARA reset or a
    -- full library clear, never by deleting individual tracks.
    sonara_bpm_min REAL CHECK(sonara_bpm_min IS NULL OR sonara_bpm_min > 0),
    sonara_bpm_max REAL,
    -- 1 when the claim is analysis without a range: SONARA's own tempo,
    -- unfolded.
    sonara_bpm_range_none INTEGER NOT NULL DEFAULT 0 CHECK(
        sonara_bpm_range_none IN (0, 1)
        AND (sonara_bpm_range_none = 0 OR sonara_bpm_min IS NULL)
    ),
    CHECK(
        (sonara_bpm_min IS NULL AND sonara_bpm_max IS NULL)
        OR (
            sonara_bpm_min IS NOT NULL
            AND sonara_bpm_max IS NOT NULL
            AND sonara_bpm_max + 1 >= 2 * sonara_bpm_min
        )
    )
);
"""

_DDL_TRACKS = """
CREATE TABLE tracks (
    track_id                INTEGER PRIMARY KEY AUTOINCREMENT,
    track_uuid              TEXT    NOT NULL UNIQUE,
    file_path               TEXT    NOT NULL UNIQUE,
    file_size_bytes         INTEGER NOT NULL CHECK(file_size_bytes >= 0),
    file_modified_ns        INTEGER NOT NULL CHECK(file_modified_ns >= 0),
    audio_format            TEXT,
    sample_rate_hz          INTEGER CHECK(sample_rate_hz IS NULL OR sample_rate_hz > 0),
    channel_count           INTEGER CHECK(channel_count   IS NULL OR channel_count   > 0),
    bit_rate_bps            INTEGER CHECK(bit_rate_bps    IS NULL OR bit_rate_bps    > 0),
    bit_depth               INTEGER CHECK(bit_depth       IS NULL OR bit_depth       > 0),
    audio_duration_seconds  REAL    CHECK(
        audio_duration_seconds IS NULL
        OR (
            audio_duration_seconds > 0
            AND audio_duration_seconds = round(audio_duration_seconds, 2)
        )
    ),
    last_scanned_at         TEXT    NOT NULL,
    missing_since           TEXT,
    created_at              TEXT    NOT NULL,
    updated_at              TEXT    NOT NULL
);
CREATE INDEX idx_tracks_missing ON tracks(missing_since, track_id) WHERE missing_since IS NOT NULL;
"""

_DDL_TAGS = """
CREATE TABLE tags (
    track_id       INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    title          TEXT,
    artist         TEXT,
    album          TEXT,
    track_number   TEXT,
    label          TEXT,
    country        TEXT,
    year           INTEGER CHECK(year IS NULL OR (year BETWEEN 1 AND 9999)),
    tag_key        TEXT,
    tag_bpm        REAL    CHECK(tag_bpm IS NULL OR tag_bpm > 0),
    comment        TEXT,
    genres_json    TEXT    NOT NULL DEFAULT '[]' CHECK(json_valid(genres_json) AND json_type(genres_json)='array'),
    tags_read_at   TEXT    NOT NULL
);
CREATE INDEX idx_tags_sort ON tags(COALESCE(artist,''), COALESCE(title,''), track_id);
"""

_DDL_SONARA_FEATURES = """
CREATE TABLE sonara_features (
    track_id                       INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    -- Tempo
    detected_bpm                   REAL    CHECK(detected_bpm IS NULL OR detected_bpm > 0),
    raw_bpm                        REAL    CHECK(raw_bpm      IS NULL OR raw_bpm      > 0),
    bpm_confidence                 REAL    CHECK(bpm_confidence IS NULL OR (bpm_confidence BETWEEN 0 AND 1)),
    bpm_candidates_json            TEXT    CHECK(bpm_candidates_json IS NULL OR (json_valid(bpm_candidates_json) AND json_type(bpm_candidates_json)='array')),
    onset_density_per_second       REAL    CHECK(onset_density_per_second IS NULL OR onset_density_per_second >= 0),
    beat_count                     INTEGER CHECK(beat_count IS NULL OR beat_count >= 0),
    tempo_variability              REAL    CHECK(tempo_variability IS NULL OR tempo_variability >= 0),
    beat_grid_offset_seconds       REAL    CHECK(beat_grid_offset_seconds IS NULL OR beat_grid_offset_seconds >= 0),
    beat_grid_stability            REAL    CHECK(beat_grid_stability IS NULL OR (beat_grid_stability BETWEEN 0 AND 1)),
    analyzed_duration_seconds      REAL    CHECK(analyzed_duration_seconds IS NULL OR analyzed_duration_seconds >= 0),
    -- Tonal
    detected_key_name              TEXT,
    detected_key_camelot           TEXT,
    key_confidence                 REAL    CHECK(key_confidence IS NULL OR (key_confidence BETWEEN 0 AND 1)),
    key_candidates_json            TEXT    CHECK(key_candidates_json IS NULL OR (json_valid(key_candidates_json) AND json_type(key_candidates_json)='array')),
    predominant_chord              TEXT,
    chord_changes_per_second       REAL    CHECK(chord_changes_per_second IS NULL OR chord_changes_per_second >= 0),
    dissonance_score               REAL    CHECK(dissonance_score IS NULL OR (dissonance_score BETWEEN 0 AND 1)),
    -- Loudness
    integrated_loudness_lufs       REAL,
    loudness_range_lu              REAL    CHECK(loudness_range_lu IS NULL OR loudness_range_lu >= 0),
    dynamic_range_db               REAL    CHECK(dynamic_range_db IS NULL OR dynamic_range_db >= 0),
    max_momentary_loudness_lufs    REAL,
    true_peak_dbtp                 REAL,
    rms_mean                       REAL    CHECK(rms_mean IS NULL OR rms_mean >= 0),
    rms_max                        REAL    CHECK(rms_max IS NULL OR rms_max >= 0),
    replay_gain_db                 REAL,
    -- Structure
    intro_end_seconds              REAL    CHECK(intro_end_seconds IS NULL OR intro_end_seconds >= 0),
    outro_start_seconds            REAL    CHECK(outro_start_seconds IS NULL OR outro_start_seconds >= 0),
    leading_silence_seconds        REAL    CHECK(leading_silence_seconds IS NULL OR leading_silence_seconds >= 0),
    trailing_silence_seconds       REAL    CHECK(trailing_silence_seconds IS NULL OR trailing_silence_seconds >= 0),
    energy_curve_hop_seconds       REAL    CHECK(energy_curve_hop_seconds IS NULL OR energy_curve_hop_seconds >= 0),
    energy_curve_sample_count      INTEGER CHECK(energy_curve_sample_count IS NULL OR energy_curve_sample_count >= 0),
    energy_curve_min               REAL    CHECK(energy_curve_min IS NULL OR (energy_curve_min BETWEEN 0 AND 1)),
    energy_curve_max               REAL    CHECK(energy_curve_max IS NULL OR (energy_curve_max BETWEEN 0 AND 1)),
    energy_curve_mean              REAL    CHECK(energy_curve_mean IS NULL OR (energy_curve_mean BETWEEN 0 AND 1)),
    energy_curve_stddev            REAL    CHECK(energy_curve_stddev IS NULL OR energy_curve_stddev >= 0),
    -- Spectral
    spectral_centroid_hz           REAL    CHECK(spectral_centroid_hz IS NULL OR spectral_centroid_hz >= 0),
    spectral_bandwidth_hz          REAL    CHECK(spectral_bandwidth_hz IS NULL OR spectral_bandwidth_hz >= 0),
    spectral_rolloff_hz            REAL    CHECK(spectral_rolloff_hz IS NULL OR spectral_rolloff_hz >= 0),
    spectral_flatness              REAL    CHECK(spectral_flatness IS NULL OR (spectral_flatness BETWEEN 0 AND 1)),
    zero_crossing_rate             REAL    CHECK(zero_crossing_rate IS NULL OR (zero_crossing_rate BETWEEN 0 AND 1)),
    -- Perceptual
    energy_level                   INTEGER CHECK(energy_level IS NULL OR (energy_level BETWEEN 1 AND 10)),
    energy_score                   REAL    CHECK(energy_score IS NULL OR (energy_score BETWEEN 0 AND 1)),
    danceability_score             REAL    CHECK(danceability_score IS NULL OR (danceability_score BETWEEN 0 AND 1)),
    valence_score                  REAL    CHECK(valence_score IS NULL OR (valence_score BETWEEN 0 AND 1)),
    acousticness_score             REAL    CHECK(acousticness_score IS NULL OR (acousticness_score BETWEEN 0 AND 1)),
    -- Mood
    mood_happy_score               REAL    CHECK(mood_happy_score IS NULL OR (mood_happy_score BETWEEN 0 AND 1)),
    mood_aggressive_score          REAL    CHECK(mood_aggressive_score IS NULL OR (mood_aggressive_score BETWEEN 0 AND 1)),
    mood_relaxed_score             REAL    CHECK(mood_relaxed_score IS NULL OR (mood_relaxed_score BETWEEN 0 AND 1)),
    mood_sad_score                 REAL    CHECK(mood_sad_score IS NULL OR (mood_sad_score BETWEEN 0 AND 1)),
    -- Aggression
    aggression_score               REAL    CHECK(aggression_score        IS NULL OR (aggression_score BETWEEN 0 AND 1)),
    aggression_confidence          REAL    CHECK(aggression_confidence   IS NULL OR (aggression_confidence BETWEEN 0 AND 1)),
    aggression_forcefulness        REAL    CHECK(aggression_forcefulness IS NULL OR (aggression_forcefulness BETWEEN 0 AND 1)),
    aggression_harshness           REAL    CHECK(aggression_harshness    IS NULL OR (aggression_harshness BETWEEN 0 AND 1)),
    aggression_tension             REAL    CHECK(aggression_tension      IS NULL OR (aggression_tension BETWEEN 0 AND 1)),
    aggression_rhythm              REAL    CHECK(aggression_rhythm       IS NULL OR (aggression_rhythm BETWEEN 0 AND 1)),
    -- Vocalness
    vocal_probability              REAL    CHECK(vocal_probability IS NULL OR (vocal_probability BETWEEN 0 AND 1)),
    -- Timbre (short vectors, float32 little-endian)
    mfcc_mean_blob                 BLOB    NOT NULL CHECK(length(mfcc_mean_blob) = 13*4),
    chroma_mean_blob               BLOB    NOT NULL CHECK(length(chroma_mean_blob) = 12*4),
    spectral_contrast_mean_blob    BLOB    NOT NULL CHECK(length(spectral_contrast_mean_blob) = 7*4),
    -- Descriptors below keep their SONARA result key (vectors add _blob).
    -- Frame statistics: spread, frame-to-frame change and quantiles of the per-frame values
    rms_std                        REAL    CHECK(rms_std IS NULL OR rms_std >= 0),
    rms_delta_mean                 REAL    CHECK(rms_delta_mean IS NULL OR rms_delta_mean >= 0),
    rms_iqr                        REAL    CHECK(rms_iqr IS NULL OR rms_iqr >= 0),
    rms_p10                        REAL    CHECK(rms_p10 IS NULL OR rms_p10 >= 0),
    rms_p90                        REAL    CHECK(rms_p90 IS NULL OR rms_p90 >= 0),
    zero_crossing_rate_std         REAL    CHECK(zero_crossing_rate_std IS NULL OR zero_crossing_rate_std >= 0),
    spectral_centroid_std          REAL    CHECK(spectral_centroid_std IS NULL OR spectral_centroid_std >= 0),
    spectral_centroid_delta_mean   REAL    CHECK(spectral_centroid_delta_mean IS NULL OR spectral_centroid_delta_mean >= 0),
    spectral_centroid_iqr          REAL    CHECK(spectral_centroid_iqr IS NULL OR spectral_centroid_iqr >= 0),
    spectral_bandwidth_std         REAL    CHECK(spectral_bandwidth_std IS NULL OR spectral_bandwidth_std >= 0),
    spectral_bandwidth_delta_mean  REAL    CHECK(spectral_bandwidth_delta_mean IS NULL OR spectral_bandwidth_delta_mean >= 0),
    spectral_rolloff_std           REAL    CHECK(spectral_rolloff_std IS NULL OR spectral_rolloff_std >= 0),
    spectral_rolloff_p10           REAL    CHECK(spectral_rolloff_p10 IS NULL OR spectral_rolloff_p10 >= 0),
    spectral_rolloff_p90           REAL    CHECK(spectral_rolloff_p90 IS NULL OR spectral_rolloff_p90 >= 0),
    spectral_flatness_std          REAL    CHECK(spectral_flatness_std IS NULL OR spectral_flatness_std >= 0),
    spectral_flatness_iqr          REAL    CHECK(spectral_flatness_iqr IS NULL OR spectral_flatness_iqr >= 0),
    spectral_flatness_p10          REAL    CHECK(spectral_flatness_p10 IS NULL OR (spectral_flatness_p10 BETWEEN 0 AND 1)),
    spectral_flatness_p90          REAL    CHECK(spectral_flatness_p90 IS NULL OR (spectral_flatness_p90 BETWEEN 0 AND 1)),
    mfcc_std_blob                  BLOB    CHECK(mfcc_std_blob IS NULL OR length(mfcc_std_blob) = 13*4),
    mfcc_delta_mean_blob           BLOB    CHECK(mfcc_delta_mean_blob IS NULL OR length(mfcc_delta_mean_blob) = 13*4),
    chroma_std_blob                BLOB    CHECK(chroma_std_blob IS NULL OR length(chroma_std_blob) = 12*4),
    chroma_delta_mean_blob         BLOB    CHECK(chroma_delta_mean_blob IS NULL OR length(chroma_delta_mean_blob) = 12*4),
    spectral_contrast_std_blob     BLOB    CHECK(spectral_contrast_std_blob IS NULL OR length(spectral_contrast_std_blob) = 7*4),
    -- Spectral shape
    spectral_skewness_mean             REAL,
    spectral_kurtosis_excess_mean      REAL,
    spectral_slope_db_per_octave_mean  REAL,
    spectral_decrease_mean             REAL,
    -- Spectral texture
    spectral_flux_mean             REAL    CHECK(spectral_flux_mean IS NULL OR (spectral_flux_mean BETWEEN 0 AND 1)),
    spectral_flux_std              REAL    CHECK(spectral_flux_std IS NULL OR spectral_flux_std >= 0),
    spectral_crest_mean            REAL    CHECK(spectral_crest_mean IS NULL OR spectral_crest_mean >= 0),
    spectral_entropy_mean          REAL    CHECK(spectral_entropy_mean IS NULL OR (spectral_entropy_mean BETWEEN 0 AND 1)),
    spectral_irregularity_mean     REAL    CHECK(spectral_irregularity_mean IS NULL OR spectral_irregularity_mean >= 0),
    -- Mel bands (dB, 128 bands, low band first)
    mel_bands_mean_blob            BLOB    CHECK(mel_bands_mean_blob IS NULL OR length(mel_bands_mean_blob) = 128*4),
    mel_bands_std_blob             BLOB    CHECK(mel_bands_std_blob IS NULL OR length(mel_bands_std_blob) = 128*4),
    mel_bands_floor_db             REAL,
    -- Tuning and harmonic/percussive balance
    tuning_offset_cents            REAL    CHECK(tuning_offset_cents IS NULL OR (tuning_offset_cents BETWEEN -50 AND 50)),
    tuning_confidence              REAL    CHECK(tuning_confidence IS NULL OR (tuning_confidence BETWEEN 0 AND 1)),
    hpss_percussive_ratio          REAL    CHECK(hpss_percussive_ratio IS NULL OR (hpss_percussive_ratio BETWEEN 0 AND 1)),
    -- Rhythm. A NULL score beside a stored confidence is SONARA abstaining.
    rhythm_level_double_ratio          REAL    CHECK(rhythm_level_double_ratio IS NULL OR rhythm_level_double_ratio >= 0),
    rhythm_level_one_and_half_ratio    REAL    CHECK(rhythm_level_one_and_half_ratio IS NULL OR rhythm_level_one_and_half_ratio >= 0),
    rhythm_level_confidence            REAL    CHECK(rhythm_level_confidence IS NULL OR (rhythm_level_confidence BETWEEN 0 AND 1)),
    rhythmic_regularity                REAL    CHECK(rhythmic_regularity IS NULL OR (rhythmic_regularity BETWEEN 0 AND 1)),
    rhythmic_regularity_label          TEXT,
    rhythmic_regularity_confidence     REAL    CHECK(rhythmic_regularity_confidence IS NULL OR (rhythmic_regularity_confidence BETWEEN 0 AND 1)),
    time_signature                     TEXT,
    time_signature_confidence          REAL    CHECK(time_signature_confidence IS NULL OR (time_signature_confidence BETWEEN 0 AND 1)),
    -- File-level measurements on the source channels at the file's own rate.
    -- native_sample_rate marks a measured file: with it set, a NULL value is
    -- undefined for that file; without it SONARA analysed decoded PCM.
    native_sample_rate             INTEGER CHECK(native_sample_rate IS NULL OR native_sample_rate > 0),
    ebur128_integrated_lufs        REAL,
    ebur128_momentary_max_lufs     REAL,
    ebur128_short_term_max_lufs    REAL,
    ebur128_range_lu               REAL    CHECK(ebur128_range_lu IS NULL OR ebur128_range_lu >= 0),
    ebur128_true_peak_dbtp         REAL,
    sample_peak_dbfs               REAL,
    crest_factor_db                REAL,
    crest_factor_frame_mean_db     REAL,
    stereo_side_ratio              REAL    CHECK(stereo_side_ratio IS NULL OR (stereo_side_ratio BETWEEN 0 AND 1)),
    stereo_side_ratio_low          REAL    CHECK(stereo_side_ratio_low IS NULL OR (stereo_side_ratio_low BETWEEN 0 AND 1)),
    stereo_correlation_mean        REAL    CHECK(stereo_correlation_mean IS NULL OR (stereo_correlation_mean BETWEEN -1 AND 1)),
    stereo_correlation_p05         REAL    CHECK(stereo_correlation_p05 IS NULL OR (stereo_correlation_p05 BETWEEN -1 AND 1)),
    -- Provenance
    analysis_schema_version        INTEGER NOT NULL CHECK(analysis_schema_version > 0),
    analyzed_at                    TEXT    NOT NULL,
    -- Ordering constraint
    CHECK(energy_curve_min IS NULL OR energy_curve_mean IS NULL OR energy_curve_max IS NULL OR (energy_curve_min <= energy_curve_mean AND energy_curve_mean <= energy_curve_max))
);
"""

# SONARA outputs follow their derivation: Core anchors the track, Timeline is
# the frame-level evidence Core summarizes, the embedding is derived from Core
# scalars, and the fingerprint is independent audio evidence.
# Frame arrays in timeline_json are SONARA frame indices: seconds are
# frame * hop_length / sample_rate_hz. Libraries created before this table
# received it through a one-time explicit schema update; startup never adds it.
SONARA_TIMELINE_DDL = """
CREATE TABLE sonara_timeline (
    track_id        INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    track_uuid      TEXT    NOT NULL,
    sample_rate_hz  INTEGER NOT NULL CHECK(sample_rate_hz > 0),
    hop_length      INTEGER NOT NULL CHECK(hop_length > 0),
    timeline_json   TEXT    NOT NULL CHECK(json_valid(timeline_json) AND json_type(timeline_json) = 'object'),
    analyzed_at     TEXT    NOT NULL
);
CREATE INDEX idx_sonara_timeline_track_uuid ON sonara_timeline(track_uuid);
"""

_DDL_SONARA_EMBEDDINGS = """
CREATE TABLE sonara_embeddings (
    track_id           INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    track_uuid         TEXT    NOT NULL,
    dim                INTEGER NOT NULL CHECK(dim = 48),
    normalization      TEXT    NOT NULL CHECK(normalization = 'none'),
    embedding_blob     BLOB    NOT NULL CHECK(length(embedding_blob) = 48 * 4),
    analyzed_at        TEXT    NOT NULL
);
CREATE INDEX idx_sonara_embeddings_track_uuid ON sonara_embeddings(track_uuid);
"""

_DDL_SONARA_FINGERPRINTS = """
CREATE TABLE sonara_fingerprints (
    track_id              INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    track_uuid            TEXT    NOT NULL,
    fingerprint_version   INTEGER NOT NULL CHECK(fingerprint_version > 0),
    fingerprint_base64    TEXT    NOT NULL,
    analyzed_at           TEXT    NOT NULL
);
CREATE INDEX idx_sonara_fingerprints_track_uuid ON sonara_fingerprints(track_uuid);
"""

_DDL_MAEST_GENRES = """
CREATE TABLE maest_genres (
    track_id           INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    syncopated_rhythm  INTEGER CHECK(syncopated_rhythm IS NULL OR syncopated_rhythm IN (0,1)),
    genres_json        TEXT    NOT NULL CHECK(json_valid(genres_json) AND json_type(genres_json)='array'),
    analyzed_at        TEXT    NOT NULL
);
"""

# Per-layer tables: one row per model layer, layers numbered from 1. Their
# layer counts and dimensions mirror EMBEDDING_LAYERS and CURRENT_EMBEDDING_SPECS
# in analysis_models, spelled inline for the reason FLOAT32_LE_BYTES gives.
_MAEST_EMBEDDINGS_TABLE = """
CREATE TABLE maest_embeddings (
    track_id INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    layer INTEGER NOT NULL CHECK(layer BETWEEN 1 AND 13),
    track_uuid TEXT NOT NULL,
    dim INTEGER NOT NULL CHECK(dim = 768),
    normalization TEXT NOT NULL CHECK(normalization = 'l2'),
    embedding_blob BLOB NOT NULL CHECK(length(embedding_blob) = dim * 4),
    analyzed_at TEXT NOT NULL,
    PRIMARY KEY(track_id, layer)
);
"""

_MERT_V2_EMBEDDINGS_TABLE = """
CREATE TABLE mert_v2_embeddings (
    track_id INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    layer INTEGER NOT NULL CHECK(layer BETWEEN 1 AND 24),
    track_uuid TEXT NOT NULL,
    dim INTEGER NOT NULL CHECK(dim = 1024),
    normalization TEXT NOT NULL CHECK(normalization = 'l2'),
    embedding_blob BLOB NOT NULL CHECK(length(embedding_blob) = dim * 4),
    analyzed_at TEXT NOT NULL,
    PRIMARY KEY(track_id, layer)
);
"""

SHEETSAGE2_TABLES = (
    "sheetsage2_timeline", "sheetsage2_features", "sheetsage2_embeddings",
)

SHEETSAGE2_FEATURE_COLUMNS = (
    ("beat_count", "INTEGER"),
    ("downbeat_count", "INTEGER"),
    ("bpm_median", "REAL"),
    ("bpm_min", "REAL"),
    ("bpm_max", "REAL"),
    ("bpm_std", "REAL"),
    ("dominant_meter", "TEXT"),
    ("meter_change_count", "INTEGER"),
    ("meter_durations_s", "TEXT"),
    ("chord_segment_count", "INTEGER"),
    ("chord_unique_count", "INTEGER"),
    ("chord_change_count", "INTEGER"),
    ("chord_change_rate_per_minute", "REAL"),
    ("dominant_chord", "TEXT"),
    ("chord_durations_s", "TEXT"),
    ("dominant_key", "TEXT"),
    ("key_change_count", "INTEGER"),
    ("major_fraction", "REAL"),
    ("minor_fraction", "REAL"),
    ("key_durations_s", "TEXT"),
    ("section_count", "INTEGER"),
    ("section_counts", "TEXT"),
    ("section_durations_s", "TEXT"),
    ("intro_end_s", "REAL"),
    ("outro_start_s", "REAL"),
    ("first_chorus_start_s", "REAL"),
    *(
        (f"melody_{source}_{name}", sql_type)
        for source in ("all", "vocal", "instrumental")
        for name, sql_type in (
            ("event_count", "INTEGER"),
            ("pitch_min", "REAL"),
            ("pitch_median", "REAL"),
            ("pitch_max", "REAL"),
            ("pitch_range", "REAL"),
            ("duration_min", "REAL"),
            ("duration_median", "REAL"),
            ("duration_mean", "REAL"),
            ("duration_max", "REAL"),
            ("duration_std", "REAL"),
            ("density_per_second", "REAL"),
            ("coverage_fraction", "REAL"),
            ("interval_pair_count", "INTEGER"),
            ("interval_abs_mean", "REAL"),
            ("interval_histogram", "TEXT"),
        )
    ),
)
SHEETSAGE2_JSON_FEATURES = frozenset({
    "meter_durations_s", "chord_durations_s", "key_durations_s",
    "section_counts", "section_durations_s",
    *(f"melody_{source}_interval_histogram" for source in ("all", "vocal", "instrumental")),
})

_DDL_SHEETSAGE2_TIMELINE = """
CREATE TABLE sheetsage2_timeline (
    track_id INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    track_uuid TEXT NOT NULL,
    timeline_json TEXT NOT NULL CHECK(json_valid(timeline_json) AND json_type(timeline_json) = 'object'),
    analyzed_at TEXT NOT NULL
);
"""

_DDL_SHEETSAGE2_FEATURES = """
CREATE TABLE sheetsage2_features (
    track_id INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    track_uuid TEXT NOT NULL,
""" + "\n".join(
    f"    {name} {sql_type}"
    + (
        f" NOT NULL CHECK(json_valid({name}) AND json_type({name}) = 'object')"
        if name in SHEETSAGE2_JSON_FEATURES else ""
    ) + ","
    for name, sql_type in SHEETSAGE2_FEATURE_COLUMNS
) + """
    analyzed_at TEXT NOT NULL
);
"""

_SHEETSAGE2_EMBEDDINGS_TABLE = """
CREATE TABLE sheetsage2_embeddings (
    track_id INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    layer INTEGER NOT NULL CHECK(layer BETWEEN 1 AND 24),
    track_uuid TEXT NOT NULL,
    dim INTEGER NOT NULL CHECK(dim = 1024),
    normalization TEXT NOT NULL CHECK(normalization = 'l2'),
    embedding_blob BLOB NOT NULL CHECK(length(embedding_blob) = dim * 4),
    analyzed_at TEXT NOT NULL,
    PRIMARY KEY(track_id, layer)
);
"""

_MUQ_EMBEDDINGS_TABLE = """
CREATE TABLE muq_embeddings (
    track_id INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    layer INTEGER NOT NULL CHECK(layer BETWEEN 1 AND 13),
    track_uuid TEXT NOT NULL,
    dim INTEGER NOT NULL CHECK(dim = 1024),
    normalization TEXT NOT NULL CHECK(normalization = 'l2'),
    embedding_blob BLOB NOT NULL CHECK(length(embedding_blob) = dim * 4),
    analyzed_at TEXT NOT NULL,
    PRIMARY KEY(track_id, layer)
);
"""

#: The exact CREATE TABLE text of each per-layer table, by family. The layer
#: shape guard compares a library's stored table SQL with it.
LAYERED_EMBEDDINGS_DDL = MappingProxyType(
    {
        "maest": _MAEST_EMBEDDINGS_TABLE,
        "mert_v2": _MERT_V2_EMBEDDINGS_TABLE,
        "sheetsage2": _SHEETSAGE2_EMBEDDINGS_TABLE,
        "muq": _MUQ_EMBEDDINGS_TABLE,
    }
)

#: Partial covering index of each per-layer table's default layer, by family:
#: readiness reads one row per track through it instead of scanning every
#: layer. A query uses it only when its WHERE spells the same literal layer.
LAYERED_EMBEDDINGS_DEFAULT_INDEX_DDL = MappingProxyType(
    {
        "maest": """
CREATE INDEX IF NOT EXISTS idx_maest_embeddings_default
    ON maest_embeddings(track_id, track_uuid) WHERE layer = 13;
""",
        "mert_v2": """
CREATE INDEX IF NOT EXISTS idx_mert_v2_embeddings_default
    ON mert_v2_embeddings(track_id, track_uuid) WHERE layer = 24;
""",
        "sheetsage2": """
CREATE INDEX IF NOT EXISTS idx_sheetsage2_embeddings_default
    ON sheetsage2_embeddings(track_id, track_uuid, analyzed_at) WHERE layer = 24;
""",
        "muq": """
CREATE INDEX IF NOT EXISTS idx_muq_embeddings_default
    ON muq_embeddings(track_id, track_uuid) WHERE layer = 13;
""",
    }
)

_DDL_MAEST_EMBEDDINGS = _MAEST_EMBEDDINGS_TABLE + """
CREATE INDEX idx_maest_embeddings_track_uuid ON maest_embeddings(track_uuid);
""" + LAYERED_EMBEDDINGS_DEFAULT_INDEX_DDL["maest"]

_DDL_MERT_V2_EMBEDDINGS = _MERT_V2_EMBEDDINGS_TABLE + """
CREATE INDEX idx_mert_v2_embeddings_track_uuid ON mert_v2_embeddings(track_uuid);
""" + LAYERED_EMBEDDINGS_DEFAULT_INDEX_DDL["mert_v2"]

_DDL_SHEETSAGE2_EMBEDDINGS = _SHEETSAGE2_EMBEDDINGS_TABLE + """
CREATE INDEX idx_sheetsage2_embeddings_track_uuid ON sheetsage2_embeddings(track_uuid);
""" + LAYERED_EMBEDDINGS_DEFAULT_INDEX_DDL["sheetsage2"]

_DDL_MUQ_EMBEDDINGS = _MUQ_EMBEDDINGS_TABLE + """
CREATE INDEX idx_muq_embeddings_track_uuid ON muq_embeddings(track_uuid);
""" + LAYERED_EMBEDDINGS_DEFAULT_INDEX_DDL["muq"]

_DDL_MULAN_EMBEDDINGS = """
CREATE TABLE mulan_embeddings (
    track_id           INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    track_uuid         TEXT    NOT NULL,
    dim                INTEGER NOT NULL CHECK(dim > 0),
    normalization      TEXT    NOT NULL CHECK(normalization IN ('none','l2')),
    embedding_blob     BLOB    NOT NULL CHECK(length(embedding_blob) = dim * 4),
    analyzed_at        TEXT    NOT NULL
);
CREATE INDEX idx_mulan_embeddings_track_uuid ON mulan_embeddings(track_uuid);
"""

_DDL_CLAP_EMBEDDINGS = """
CREATE TABLE clap_embeddings (
    track_id           INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    track_uuid         TEXT    NOT NULL,
    dim                INTEGER NOT NULL CHECK(dim > 0),
    normalization      TEXT    NOT NULL CHECK(normalization IN ('none','l2')),
    embedding_blob     BLOB    NOT NULL CHECK(length(embedding_blob) = dim * 4),
    analyzed_at        TEXT    NOT NULL
);
CREATE INDEX idx_clap_embeddings_track_uuid ON clap_embeddings(track_uuid);
"""

_DDL_CLASSIFIER_SCORES = """
CREATE TABLE classifier_feature_specs (
    feature_spec_id         INTEGER PRIMARY KEY,
    feature_set             TEXT    NOT NULL,
    feature_names_json      TEXT    NOT NULL CHECK(json_valid(feature_names_json) AND json_type(feature_names_json)='array'),
    UNIQUE(feature_set, feature_names_json)
);
CREATE TABLE classifier_scores (
    track_id               INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    track_uuid             TEXT    NOT NULL,
    classifier_key         TEXT    NOT NULL,
    feature_spec_id         INTEGER NOT NULL REFERENCES classifier_feature_specs(feature_spec_id),
    positive_label         TEXT    NOT NULL,
    predicted_class        TEXT    NOT NULL,
    score_bucket           TEXT    NOT NULL CHECK(score_bucket IN ('low','medium','high')),
    score                  REAL    NOT NULL CHECK(score      BETWEEN 0 AND 1),
    confidence             REAL    NOT NULL CHECK(confidence BETWEEN 0 AND 1),
    probabilities_json     TEXT    NOT NULL CHECK(json_valid(probabilities_json) AND json_type(probabilities_json)='object'),
    analyzed_at            TEXT    NOT NULL,
    PRIMARY KEY(track_id, classifier_key)
);
CREATE INDEX idx_classifier_scores_lookup ON classifier_scores(classifier_key, score DESC, track_id);
"""

_DDL_LIKES = """
CREATE TABLE likes (
    track_id  INTEGER PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    liked_at  TEXT    NOT NULL
);
CREATE INDEX idx_likes_liked_at ON likes(liked_at, track_id);
"""

_DDL_PAIR_FEEDBACK = """
CREATE TABLE pair_feedback (
    feedback_id         INTEGER PRIMARY KEY AUTOINCREMENT,
    seed_track_id       INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    candidate_track_id  INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    rating              INTEGER NOT NULL CHECK(rating BETWEEN 0 AND 3),
    reason_tags_json    TEXT    NOT NULL DEFAULT '[]' CHECK(json_valid(reason_tags_json) AND json_type(reason_tags_json)='array'),
    notes               TEXT,
    source              TEXT    NOT NULL,
    created_at          TEXT    NOT NULL,
    updated_at          TEXT    NOT NULL,
    UNIQUE(seed_track_id, candidate_track_id, source)
);
CREATE INDEX idx_pair_feedback_seed_rating ON pair_feedback(seed_track_id, rating DESC, candidate_track_id);
CREATE INDEX idx_pair_feedback_candidate   ON pair_feedback(candidate_track_id, seed_track_id);
"""

_DDL_TRANSITION_FEEDBACK = """
CREATE TABLE transition_feedback (
    transition_feedback_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    outgoing_track_id       INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    incoming_track_id       INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    rating                  INTEGER NOT NULL CHECK(rating BETWEEN 0 AND 3),
    risk_tags_json          TEXT    NOT NULL DEFAULT '[]' CHECK(json_valid(risk_tags_json) AND json_type(risk_tags_json)='array'),
    notes                   TEXT,
    source                  TEXT    NOT NULL DEFAULT 'manual',
    created_at              TEXT    NOT NULL
);
CREATE INDEX idx_transition_feedback_outgoing ON transition_feedback(outgoing_track_id, created_at DESC, incoming_track_id);
CREATE INDEX idx_transition_feedback_incoming ON transition_feedback(incoming_track_id, outgoing_track_id);
"""

# Exact-query relevance feedback. Existing libraries opt in through an explicit
# schema update; ordinary startup validates identity without creating this table.
TEXT_SEARCH_FEEDBACK_DDL = """
CREATE TABLE text_search_feedback (
    query_key TEXT NOT NULL,
    track_id INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
    context_json TEXT NOT NULL,
    verdict INTEGER NOT NULL CHECK(verdict IN (-1, 0, 1)),
    revision INTEGER NOT NULL CHECK(typeof(revision) = 'integer' AND revision > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_run_json TEXT NOT NULL,
    PRIMARY KEY(query_key, track_id),
    CONSTRAINT text_search_feedback_v1 CHECK(length(query_key) = 64)
);
"""

TEXT_FEEDBACK_DDL = (TEXT_SEARCH_FEEDBACK_DDL,)

_DDL_TRACK_SEARCH_FTS = """
CREATE VIRTUAL TABLE track_search_fts USING fts5(
    track_id       UNINDEXED,
    file_path,
    title,
    artist,
    album,
    comment,
    label,
    country,
    year,
    track_number,
    file_genres,
    maest_genres,
    tokenize='unicode61'
);
"""

# Ordered list of all DDL blocks to execute
_ALL_DDL: list[str] = [
    _DDL_LIBRARY,
    _DDL_TRACKS,
    _DDL_TAGS,
    _DDL_SONARA_FEATURES,
    SONARA_TIMELINE_DDL,
    _DDL_SONARA_EMBEDDINGS,
    _DDL_SONARA_FINGERPRINTS,
    _DDL_MAEST_GENRES,
    _DDL_MAEST_EMBEDDINGS,
    _DDL_MERT_V2_EMBEDDINGS,
    _DDL_SHEETSAGE2_TIMELINE,
    _DDL_SHEETSAGE2_FEATURES,
    _DDL_SHEETSAGE2_EMBEDDINGS,
    _DDL_MUQ_EMBEDDINGS,
    _DDL_MULAN_EMBEDDINGS,
    _DDL_CLAP_EMBEDDINGS,
    _DDL_CLASSIFIER_SCORES,
    _DDL_LIKES,
    _DDL_PAIR_FEEDBACK,
    _DDL_TRANSITION_FEEDBACK,
    *TEXT_FEEDBACK_DDL,
    _DDL_TRACK_SEARCH_FTS,
]

# ---------------------------------------------------------------------------
# Schema creation function
# ---------------------------------------------------------------------------


def create_library_schema(db: "sqlite3.Connection | str") -> None:
    """Create the current single-library schema in *db*.

    Args:
        db: An open :class:`sqlite3.Connection` or a path string (including
            ``':memory:'``).  When a path string is given a new connection is
            opened, the schema is created, and the connection is closed.
    """
    if isinstance(db, str):
        conn = sqlite3.connect(db)
        try:
            _apply_schema(conn)
        finally:
            conn.close()
    else:
        _apply_schema(db)


def _apply_schema(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.execute("PRAGMA foreign_keys = ON")
    script = "\n".join(
        (
            "BEGIN IMMEDIATE;",
            *_ALL_DDL,
            "COMMIT;",
        )
    )
    try:
        conn.executescript(script)
    except BaseException:
        if conn.in_transaction:
            conn.rollback()
        raise


# ---------------------------------------------------------------------------
# Python domain models (frozen dataclasses, no Pydantic)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SonaraRow:
    """SONARA Core row from the ``sonara_features`` table.

    The three timbre BLOBs are ``bytes`` objects:
    - ``mfcc_mean_blob``: 13 × float32-le = 52 bytes
    - ``chroma_mean_blob``: 12 × float32-le = 48 bytes
    - ``spectral_contrast_mean_blob``: 7 × float32-le = 28 bytes
    """

    track_id: int
    # Tempo
    detected_bpm: Optional[float]
    raw_bpm: Optional[float]
    bpm_confidence: Optional[float]
    bpm_candidates_json: Optional[str]
    onset_density_per_second: Optional[float]
    beat_count: Optional[int]
    tempo_variability: Optional[float]
    beat_grid_offset_seconds: Optional[float]
    beat_grid_stability: Optional[float]
    analyzed_duration_seconds: Optional[float]
    # Tonal
    detected_key_name: Optional[str]
    detected_key_camelot: Optional[str]
    key_confidence: Optional[float]
    key_candidates_json: Optional[str]
    predominant_chord: Optional[str]
    chord_changes_per_second: Optional[float]
    dissonance_score: Optional[float]
    # Loudness
    integrated_loudness_lufs: Optional[float]
    loudness_range_lu: Optional[float]
    dynamic_range_db: Optional[float]
    max_momentary_loudness_lufs: Optional[float]
    true_peak_dbtp: Optional[float]
    rms_mean: Optional[float]
    rms_max: Optional[float]
    replay_gain_db: Optional[float]
    # Structure
    intro_end_seconds: Optional[float]
    outro_start_seconds: Optional[float]
    leading_silence_seconds: Optional[float]
    trailing_silence_seconds: Optional[float]
    # Energy curve summary
    energy_curve_hop_seconds: Optional[float]
    energy_curve_sample_count: Optional[int]
    energy_curve_min: Optional[float]
    energy_curve_max: Optional[float]
    energy_curve_mean: Optional[float]
    energy_curve_stddev: Optional[float]
    # Spectral
    spectral_centroid_hz: Optional[float]
    spectral_bandwidth_hz: Optional[float]
    spectral_rolloff_hz: Optional[float]
    spectral_flatness: Optional[float]
    zero_crossing_rate: Optional[float]
    # Perceptual
    energy_level: Optional[int]
    energy_score: Optional[float]
    danceability_score: Optional[float]
    valence_score: Optional[float]
    acousticness_score: Optional[float]
    # Mood
    mood_happy_score: Optional[float]
    mood_aggressive_score: Optional[float]
    mood_relaxed_score: Optional[float]
    mood_sad_score: Optional[float]
    # Aggression
    aggression_score: Optional[float]
    aggression_confidence: Optional[float]
    aggression_forcefulness: Optional[float]
    aggression_harshness: Optional[float]
    aggression_tension: Optional[float]
    aggression_rhythm: Optional[float]
    # Vocalness
    vocal_probability: Optional[float]
    # Timbre BLOBs (float32-le, NOT NULL in DB)
    mfcc_mean_blob: bytes  # 13 * 4 = 52 bytes
    chroma_mean_blob: bytes  # 12 * 4 = 48 bytes
    spectral_contrast_mean_blob: bytes  # 7 * 4 = 28 bytes
    # Descriptors named by their SONARA result key (vectors add _blob); all nullable
    rms_std: Optional[float]
    rms_delta_mean: Optional[float]
    rms_iqr: Optional[float]
    rms_p10: Optional[float]
    rms_p90: Optional[float]
    zero_crossing_rate_std: Optional[float]
    spectral_centroid_std: Optional[float]
    spectral_centroid_delta_mean: Optional[float]
    spectral_centroid_iqr: Optional[float]
    spectral_bandwidth_std: Optional[float]
    spectral_bandwidth_delta_mean: Optional[float]
    spectral_rolloff_std: Optional[float]
    spectral_rolloff_p10: Optional[float]
    spectral_rolloff_p90: Optional[float]
    spectral_flatness_std: Optional[float]
    spectral_flatness_iqr: Optional[float]
    spectral_flatness_p10: Optional[float]
    spectral_flatness_p90: Optional[float]
    mfcc_std_blob: Optional[bytes]  # 13 float32-le
    mfcc_delta_mean_blob: Optional[bytes]  # 13
    chroma_std_blob: Optional[bytes]  # 12
    chroma_delta_mean_blob: Optional[bytes]  # 12
    spectral_contrast_std_blob: Optional[bytes]  # 7
    spectral_skewness_mean: Optional[float]
    spectral_kurtosis_excess_mean: Optional[float]
    spectral_slope_db_per_octave_mean: Optional[float]
    spectral_decrease_mean: Optional[float]
    spectral_flux_mean: Optional[float]
    spectral_flux_std: Optional[float]
    spectral_crest_mean: Optional[float]
    spectral_entropy_mean: Optional[float]
    spectral_irregularity_mean: Optional[float]
    mel_bands_mean_blob: Optional[bytes]  # 128
    mel_bands_std_blob: Optional[bytes]  # 128
    mel_bands_floor_db: Optional[float]
    tuning_offset_cents: Optional[float]
    tuning_confidence: Optional[float]
    hpss_percussive_ratio: Optional[float]
    rhythm_level_double_ratio: Optional[float]
    rhythm_level_one_and_half_ratio: Optional[float]
    rhythm_level_confidence: Optional[float]
    rhythmic_regularity: Optional[float]
    rhythmic_regularity_label: Optional[str]
    rhythmic_regularity_confidence: Optional[float]
    time_signature: Optional[str]
    time_signature_confidence: Optional[float]
    native_sample_rate: Optional[int]
    ebur128_integrated_lufs: Optional[float]
    ebur128_momentary_max_lufs: Optional[float]
    ebur128_short_term_max_lufs: Optional[float]
    ebur128_range_lu: Optional[float]
    ebur128_true_peak_dbtp: Optional[float]
    sample_peak_dbfs: Optional[float]
    crest_factor_db: Optional[float]
    crest_factor_frame_mean_db: Optional[float]
    stereo_side_ratio: Optional[float]
    stereo_side_ratio_low: Optional[float]
    stereo_correlation_mean: Optional[float]
    stereo_correlation_p05: Optional[float]
    # Provenance
    analysis_schema_version: int
    analyzed_at: str


@dataclass(frozen=True)
class ClassifierScoreRecord:
    """Classifier score row from the ``classifier_scores`` table."""

    track_id: int
    track_uuid: str
    classifier_key: str
    feature_set: str
    feature_names_json: str
    positive_label: str
    predicted_class: str
    score_bucket: str  # 'low' | 'medium' | 'high'
    score: float
    confidence: float
    probabilities_json: str  # JSON object string
    analyzed_at: str
