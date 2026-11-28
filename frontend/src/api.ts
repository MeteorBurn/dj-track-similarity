export type EmbeddingSource = "mert_v2" | "sheetsage2" | "maest" | "muq" | "mulan" | "clap";
export type AnalysisModel = "sonara" | EmbeddingSource;
export type AnalysisPipelineStage = "sonara" | "ml";
export type AnalysisCoverage = {
  sonara_core: boolean;
  maest_analysis: boolean;
  maest_embedding: boolean;
  mert_v2: boolean;
  sheetsage2: boolean;
  muq: boolean;
  mulan: boolean;
  clap: boolean;
};

export type ClassifierScoreSummary = {
  classifier_key: string;
  score: number;
  predicted_class: string;
  score_bucket: "low" | "medium" | "high";
  confidence: number;
};

export type Track = {
  track_id: number;
  catalog_uuid: string;
  track_uuid: string;
  file_path: string;
  file_size_bytes: number;
  audio_format: string | null;
  sample_rate_hz: number | null;
  bit_rate_bps: number | null;
  bit_depth: number | null;
  title: string | null;
  artist: string | null;
  album: string | null;
  tag_bpm: number | null;
  tag_key: string | null;
  sonara_bpm: number | null;
  sonara_key_camelot: string | null;
  maest_genres: Maest["genres"];
  audio_duration_seconds: number | null;
  liked: boolean;
  analysis_coverage: AnalysisCoverage;
  classifier_scores: ClassifierScoreSummary[];
};

export type TrackMutationIdentity = {
  catalog_uuid: string;
  track_uuid: string;
};

export type LayeredEmbeddingFamily = Extract<EmbeddingSource, "mert_v2" | "sheetsage2" | "muq" | "maest">;

export type EmbeddingLayersResponse = {
  catalog_uuid: string;
  family: LayeredEmbeddingFamily;
  default_layer: number;
  note: string | null;
  layers: { layer: number; track_count: number; label: string | null; source: string | null }[];
  /** Pairs of stored layers offered as one search space; a score is the mean of the two layer cosines. */
  blends: { layer: number; blend_layer: number; track_count: number }[];
};

export type MaestMelExportRequest = TrackMutationIdentity & {
  device?: "auto" | "cpu" | "cuda";
  top_k?: number;
};

export type TrackIdentity = Pick<
  Track,
  "track_id" | "catalog_uuid" | "track_uuid"
>;

export type SheetSage2TimelineEvent = {
  time_s: number;
  rhythm: { eighth_position: number; numerator: number | null; denominator: number | null } | null;
  structure: { label: string; end_s: number } | null;
  chord: { label: string; end_s: number } | null;
  key: { label: string; end_s: number } | null;
  melody: Array<{ start_s: number; end_s: number; pitch_midi: number; source_track: "vocal" | "instrumental" }>;
};

export type SheetSage2TimelineResponse = TrackIdentity & {
  analyzed_at: string;
  duration_s: number;
  events: SheetSage2TimelineEvent[];
  warnings: string[];
};

export type PreviewInfo = {
  duration_seconds: number | null;
};

export interface FileTechnical {
    file_size_bytes: number;
    file_modified_ns: number;
    audio_format: string | null;
    sample_rate_hz: number | null;
    channel_count: number | null;
    bit_rate_bps: number | null;
    bit_depth: number | null;
    audio_duration_seconds: number | null;
    last_scanned_at: string;
    missing_since: string | null;
}

export interface FileTags {
    title: string | null;
    artist: string | null;
    album: string | null;
    tag_bpm: number | null;
    tag_key: string | null;
    comment: string | null;
    year: number | null;
    label: string | null;
    country: string | null;
    track_number: string | null;
    genres: string[];
    tags_read_at: string;
}

export interface SonaraCore {
    analysis_schema_version: number;
    detected_bpm: number | null;
    raw_bpm: number | null;
    bpm_confidence: number | null;
    onset_density_per_second: number | null;
    beat_count: number | null;
    tempo_variability: number | null;
    beat_grid_offset_seconds: number | null;
    beat_grid_stability: number | null;
    bpm_candidates: Record<string, unknown>[];
    detected_key_name: string | null;
    detected_key_camelot: string | null;
    key_confidence: number | null;
    predominant_chord: string | null;
    chord_changes_per_second: number | null;
    key_candidates: Record<string, unknown>[];
    energy_score: number | null;
    energy_level: number | null;
    danceability_score: number | null;
    valence_score: number | null;
    acousticness_score: number | null;
    dissonance_score: number | null;
    spectral_centroid_hz: number | null;
    spectral_bandwidth_hz: number | null;
    spectral_rolloff_hz: number | null;
    spectral_flatness: number | null;
    zero_crossing_rate: number | null;
    rms_mean: number | null;
    rms_max: number | null;
    integrated_loudness_lufs: number | null;
    dynamic_range_db: number | null;
    true_peak_dbtp: number | null;
    replay_gain_db: number | null;
    max_momentary_loudness_lufs: number | null;
    loudness_range_lu: number | null;
    analyzed_duration_seconds: number | null;
    intro_end_seconds: number | null;
    outro_start_seconds: number | null;
    leading_silence_seconds: number | null;
    trailing_silence_seconds: number | null;
    energy_curve_hop_seconds: number | null;
    energy_curve_sample_count: number | null;
    energy_curve_min: number | null;
    energy_curve_max: number | null;
    energy_curve_mean: number | null;
    energy_curve_stddev: number | null;
    vocal_probability: number | null;
    mood_happy_score: number | null;
    mood_aggressive_score: number | null;
    mood_relaxed_score: number | null;
    mood_sad_score: number | null;
    aggression_score: number | null;
    aggression_confidence: number | null;
    aggression_forcefulness: number | null;
    aggression_harshness: number | null;
    aggression_tension: number | null;
    aggression_rhythm: number | null;
    rms_std: number | null;
    rms_delta_mean: number | null;
    rms_iqr: number | null;
    rms_p10: number | null;
    rms_p90: number | null;
    zero_crossing_rate_std: number | null;
    spectral_centroid_std: number | null;
    spectral_centroid_delta_mean: number | null;
    spectral_centroid_iqr: number | null;
    spectral_bandwidth_std: number | null;
    spectral_bandwidth_delta_mean: number | null;
    spectral_rolloff_std: number | null;
    spectral_rolloff_p10: number | null;
    spectral_rolloff_p90: number | null;
    spectral_flatness_std: number | null;
    spectral_flatness_iqr: number | null;
    spectral_flatness_p10: number | null;
    spectral_flatness_p90: number | null;
    spectral_skewness_mean: number | null;
    spectral_kurtosis_excess_mean: number | null;
    spectral_slope_db_per_octave_mean: number | null;
    spectral_decrease_mean: number | null;
    spectral_flux_mean: number | null;
    spectral_flux_std: number | null;
    spectral_crest_mean: number | null;
    spectral_entropy_mean: number | null;
    spectral_irregularity_mean: number | null;
    mel_bands_floor_db: number | null;
    tuning_offset_cents: number | null;
    tuning_confidence: number | null;
    hpss_percussive_ratio: number | null;
    rhythm_level_double_ratio: number | null;
    rhythm_level_one_and_half_ratio: number | null;
    rhythm_level_confidence: number | null;
    rhythmic_regularity: number | null;
    rhythmic_regularity_label: string | null;
    rhythmic_regularity_confidence: number | null;
    time_signature: string | null;
    time_signature_confidence: number | null;
    native_sample_rate: number | null;
    ebur128_integrated_lufs: number | null;
    ebur128_momentary_max_lufs: number | null;
    ebur128_short_term_max_lufs: number | null;
    ebur128_range_lu: number | null;
    ebur128_true_peak_dbtp: number | null;
    sample_peak_dbfs: number | null;
    crest_factor_db: number | null;
    crest_factor_frame_mean_db: number | null;
    stereo_side_ratio: number | null;
    stereo_side_ratio_low: number | null;
    stereo_correlation_mean: number | null;
    stereo_correlation_p05: number | null;
    vector_summaries: Array<{ vector_type: string; dim: number }>;
    analyzed_at: string;
}

export interface Maest {
    syncopated_rhythm: boolean | null;
    genres: Array<{ rank: number; genre_name: string; score: number }>;
    analyzed_at: string;
}

export interface EmbeddingSummary {
    analysis_family: EmbeddingSource;
    dim: number;
    normalization: string;
    analyzed_at: string;
}

export interface ClassifierScoreDetail {
    classifier_key: string;
    score: number;
    predicted_class: string;
    score_bucket: "low" | "medium" | "high";
    confidence: number;
    probabilities: Record<string, number>;
    feature_set: string;
    feature_names: string[];
    positive_label: string;
    analyzed_at: string;
}

export type TrackSummary = Track;

export type SheetSage2MelodySource = "all" | "vocal" | "instrumental";
type SheetSage2MelodyMetric = "event_count" | "pitch_min" | "pitch_median" | "pitch_max"
  | "pitch_range" | "duration_min" | "duration_median" | "duration_mean" | "duration_max"
  | "duration_std" | "density_per_second" | "coverage_fraction" | "interval_pair_count" | "interval_abs_mean";
export type SheetSage2Features = {
  [K in `melody_${SheetSage2MelodySource}_${SheetSage2MelodyMetric}`]: number | null;
} & {
  [K in `melody_${SheetSage2MelodySource}_interval_histogram`]: Record<string, number>;
} & {
  analyzed_at: string;
  beat_count: number | null;
  downbeat_count: number | null;
  bpm_median: number | null;
  bpm_min: number | null;
  bpm_max: number | null;
  bpm_std: number | null;
  dominant_meter: string | null;
  meter_change_count: number | null;
  meter_durations_s: Record<string, number>;
  chord_segment_count: number | null;
  chord_unique_count: number | null;
  chord_change_count: number | null;
  chord_change_rate_per_minute: number | null;
  dominant_chord: string | null;
  chord_durations_s: Record<string, number>;
  dominant_key: string | null;
  key_change_count: number | null;
  major_fraction: number | null;
  minor_fraction: number | null;
  key_durations_s: Record<string, number>;
  section_count: number | null;
  section_counts: Record<string, number>;
  section_durations_s: Record<string, number>;
  intro_end_s: number | null;
  outro_start_s: number | null;
  first_chorus_start_s: number | null;
};

export interface TrackDetail extends TrackSummary {
    file: FileTechnical;
    file_tags: FileTags | null;
    sonara_core: SonaraCore | null;
    sheetsage2_features: SheetSage2Features | null;
    maest: Maest | null;
    embeddings: EmbeddingSummary[];
    classifier_scores_detail: ClassifierScoreDetail[];
}

export type SearchResult = {
  position?: number;
  track: Track;
  score: number;
  score_breakdown?: Record<string, number> | null;
  reason?: string;
  sonara_groups?: Record<string, number>;
  classifier_scores?: Record<string, number>;
  transition?: {
    from_track_id?: number | null;
    bpm_delta?: number | null;
    key_relation?: string;
    confidence: number;
  };
};

export type EmbeddingSearchPayload = {
  analysis_family: EmbeddingSource;
  layer?: number | null;
  blend_layer?: number | null;
  seed_track_ids: number[];
  limit: number;
  min_similarity?: number | null;
  epsilon?: number | null;
  noise?: number;
};

export type ClusterMapFacet = {
  key: string;
  label: string;
  weight: number;
  description: string;
  explained_variance: number[];
};

/** One SONARA descriptor; `facet` indexes `ClusterMapResponse.facets`. */
export type ClusterMapDescriptor = {
  key: string;
  facet: number;
  label: string;
  unit: string;
  note: string;
  weight: number;
  /** Library p5, p25, p50, p75, p95 of the raw value. */
  library_quantiles: (number | null)[];
};

export type ClusterMapRing = { percentile: number; distance: number };

/** The same D that places a point, split exactly into descriptor contributions. */
export type ClusterMapEvidence = {
  distance: number | null;
  percentile: number | null;
  /** Against a fixed sample of the tracks the model could have returned. */
  pool_percentile: number | null;
  facet_distance: (number | null)[];
  facet_percentile: (number | null)[];
  pool_facet_percentile: (number | null)[];
  facet_share: number[];
  contribution: number[];
  delta: (number | null)[];
  rarity: (number | null)[];
  angle: number;
  focus: number;
  nearest_reference_id: number | null;
  nearest_distance: number | null;
};

export type ClusterMapCurves = {
  duration: number | null;
  energy: number[];
  energy_hop: number;
  loudness: number[];
  loudness_hop: number;
  tempo_times: number[];
  tempo_values: number[];
  segments: [number, number, number][];
  mode_runs: [number, number, boolean][];
};

export type ClusterMapPoint = {
  track: Track;
  seed: boolean;
  rank: number | null;
  similarity: number | null;
  values: (number | null)[];
  scores: (number | null)[];
  evidence: ClusterMapEvidence;
  tonic: string;
  tonic_mode: string;
  key_camelot: string | null;
  key_confidence: number | null;
  bpm_confidence: number | null;
  curves: ClusterMapCurves | null;
};

export type ClusterMapPreservation = { median: number | null; mean: number | null; p: number | null; q: number | null };

/** The exact model ranking explained by SONARA alone around its references.
 * Scales come from a fixed library sample; percentiles describe the library
 * or the model's pool, never a probability of a musical match. */
export type ClusterMapResponse = {
  catalog_uuid: string;
  analysis_family: EmbeddingSource;
  layer: number | null;
  blend_layer: number | null;
  library_similarity: number;
  background_count: number;
  library_count: number;
  facets: ClusterMapFacet[];
  descriptors: ClusterMapDescriptor[];
  reference: {
    centre: (number | null)[];
    core_distance: number;
    rings: ClusterMapRing[];
    facet_rings: ClusterMapRing[][];
    facet_correlation: number[][];
  };
  points: ClusterMapPoint[];
  summary: {
    candidate_count: number;
    depth: number;
    preservation: ClusterMapPreservation[];
    /** Tracks the model could have returned, references aside, and the sample compared. */
    pool_size: number;
    pool_count: number;
    pool_preservation: ClusterMapPreservation[];
    gradient: { first: number; last: number; facet_percentile: (number | null)[]; percentile: number | null }[];
    shifts: { descriptor: number; median: number; same_side: number; p: number; toward_library: boolean }[];
    rank_correlation: number | null;
    facet_rank_correlation: (number | null)[];
  };
};

/** Band energy over time decoded from the audio; evidence only, never part of D. */
export type ClusterMapBands = { track_id: number; track_uuid: string; hop_seconds: number; bands: number[][] };

export type EmbeddingRandomTrackPayload = {
  analysis_family: EmbeddingSource;
  layer?: number | null;
  exclude_track_ids: number[];
};

/** DJ SET builder, `POST /api/djset/build`. The server rejects unknown fields. */
export type DjSetDirectionAxis =
  | "energy" | "valence" | "acousticness" | "brightness"
  | "rhythm_density" | "dynamic_range" | "loudness" | "aggression";
export type DjSetDirectionRelation = "lower" | "similar" | "higher";
/** One stretch of the set: the targets at its first and last slot. */
export type DjSetStage = {
  key: string;
  /** Above 0, at most 100: a relative weight, the server normalises the shares by their sum. */
  share: number;
  /** 0..1, calm to dense, on the scale of the row score. */
  intensity_start: number;
  intensity_end: number;
  /** 60..200. */
  bpm_start: number;
  bpm_end: number;
  /** Camelot steps (-11..11) from the key the set opens in; null leaves the key free. */
  key_step: number | null;
  /** The mode flips against that opening key (A to B or back). */
  key_flip: boolean;
  /** Score ranges (0..1) every track of the stage has to sit in; at most 4. */
  classifiers: { classifier_key: string; low: number; high: number }[];
};
/** `GET /api/djset/presets`: one way a set develops; the only source of its numbers and rules. */
export type DjSetPreset = { key: string; stages: DjSetStage[] };
export type DjSetBuildPayload = {
  /** 5..60, at least one per stage. */
  tracks: number;
  preset: string;
  /** 2..8 stages; null = the preset's own. */
  stages: DjSetStage[] | null;
  /** At most 5, unique ids; `slot` (1..tracks) only with role "pinned". */
  references: { track_id: number; role: "reference" | "pinned"; slot: number | null }[];
  /** Read only when some reference has role "reference". */
  pool_model: EmbeddingSource;
  /** 100..20000. */
  pool_size: number;
  /** Needs a role "reference" track; `margin` is 0..50 library percentile points. */
  direction: { axis: DjSetDirectionAxis; relation: DjSetDirectionRelation; margin: number } | null;
  /** 0..1. */
  variety: number;
  /** 0..4294967295; null = the server draws one and reports it. */
  seed: number | null;
};
export type DjSetFunnelKey = "library" | "sonara" | "bpm_band" | "tempo" | "pool" | "direction";
export type DjSetSlot = {
  slot: number;
  /** The key of the stage the slot belongs to. */
  stage: string;
  /** The plan steps the tempo down hard into this slot. */
  drop_entry: boolean;
  pinned: boolean;
  track: Track;
  /** The track's intensity inside the candidate pool, 0..1 (calm to dense). */
  score: number;
  /** `transition_*` describe the step into this track, so slot 1 has none. */
  score_breakdown: {
    bpm: number;
    bpm_target: number;
    intensity_target: number;
    slot_fit: number;
    transition_bpm?: number;
    transition_handoff?: number;
    transition_direction?: number;
    transition_timbre?: number;
  };
  /** The tempo step into this track exceeds the tolerance. */
  out_of_tolerance: boolean;
};
export type DjSetBuildResponse = {
  seed: number;
  preset: string;
  /** The stages the build ran on. */
  stages: DjSetStage[];
  /** Candidates left after each gate, in order; a gate that did not apply is absent. */
  funnel: { key: DjSetFunnelKey; remaining: number }[];
  /** Why the set could not be built; `slots` is then empty. */
  failure: string | null;
  slots: DjSetSlot[];
  audit: { transitions: number; out_of_tolerance: number; worst_slot: number | null };
  elapsed_seconds: number;
};
export type TrackPage = {
  items: Track[];
  total: number;
  limit: number;
  offset: number;
};

export type LibrarySummary = {
  tracks: number;
  sonara: number;
  maest_analysis: number;
  maest_embedding: number;
  mert_v2: number;
  sheetsage2: number;
  muq: number;
  mulan: number;
  clap: number;
  liked: number;
  classifiers: number;
  sonara_bpm_min: number | null;
  sonara_bpm_max: number | null;
  sonara_bpm_range_none: boolean;
};

export type SonaraMixerWeights = {
  timbre: number;
  rhythm: number;
  dynamics: number;
  harmonic: number;
  tempo: number;
};

export type SonaraModifiers = {
  energy: number;
  valence: number;
  acousticness: number;
  brightness: number;
  rhythm_density: number;
  dynamic_range: number;
  loudness: number;
  vocalness: number;
  aggression: number;
};

export type ScanStats = {
  job_id?: string;
  state?: string;
  root?: string;
  limit?: number | null;
  total?: number;
  processed?: number;
  added: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed?: number;
  current_path?: string | null;
  avg_seconds_per_track?: number | null;
  events?: Array<{ timestamp: number; level: string; message: string; path?: string | null }>;
  cancel_requested?: boolean;
  workers?: number;
};

export type ScanRequest = {
  root: string;
  workers: number;
  limit?: number;
  extensions: string[];
  min_duration_seconds?: number;
  max_duration_seconds?: number;
};

export type AnalysisJobStatus = {
  job_id: string;
  state: "queued" | "running" | "completed" | "cancelled" | "failed";
  phase?: "preparing" | "warmup" | "analyzing";
  adapter_name: string;
  models?: AnalysisModel[];
  classifier_keys?: string[];
  required_families?: string[];
  current_model?: string | null;
  model_progress?: Partial<Record<string, {
    total: number;
    processed: number;
    analyzed: number;
    failed: number;
    skipped: number;
    current_path?: string | null;
  }>>;
  model_name?: string | null;
  device?: string | null;
  device_requested: "auto" | "cpu" | "cuda";
  total: number;
  processed: number;
  analyzed: number;
  failed: number;
  skipped?: number;
  current_path?: string | null;
  started_at?: number | null;
  finished_at?: number | null;
  avg_seconds_per_track?: number | null;
  errors: Array<{ track_id: number; path: string; error: string; model?: string | null }>;
  events: Array<{ timestamp: number; level: string; message: string; path?: string | null; track_id?: number | null; model?: string | null }>;
  cancel_requested: boolean;
  workers: number;
  batch_size?: number;
  track_batch_size?: number;
  inference_batch_size?: number;
  sonara_batch_size?: number;
  sonara_mode?: "direct" | "staged";
  sonara_bpm_min?: number | null;
  sonara_bpm_max?: number | null;
  top_k?: number;
  readiness?: Record<string, { candidates: number; ready: number; not_ready: number; selected: number }>;
  blockers?: Record<string, string[]>;
  not_ready?: number;
};

export type AnalysisPipelineStatus = {
  job_id: string;
  state: "queued" | "running" | "completed" | "cancelled" | "failed";
  order: AnalysisPipelineStage[];
  stages: Record<string, { name: string; state: string; child_job_id?: string | null; error?: string | null }>;
  current_stage?: string | null;
  started_at?: number | null;
  finished_at?: number | null;
  cancel_requested: boolean;
};

export type PromotedClassifier = {
  classifier_key: string;
  name: string;
  artifact_prefix: string;
  positive_label?: string | null;
  negative_label?: string | null;
  label_order?: string[];
  model_path: string;
  metadata_path: string;
  manifest_status?: string;
  manifest_errors?: string[];
  manifest_warnings?: string[];
  is_scoring_compatible?: boolean;
  profile_name?: string | null;
  profile_description?: string | null;
  profile_type?: string | null;
  feature_set?: string | null;
  feature_names?: string[];
  feature_count?: number | null;
  score_semantics?: string;
  calibration_status?: string;
  production_status?: string;
  artifact_hash?: string | null;
  promoted_at?: string | null;
  calibration?: Record<string, unknown>;
  trained_label_counts?: Record<string, number>;
  has_calibrated_probability?: boolean;
  required_inputs?: string[];
  scored_tracks?: number;
};

export type GenreTagJobStatus = {
  job_id: string;
  state: "queued" | "running" | "completed" | "cancelled" | "failed";
  total: number;
  processed: number;
  applied: number;
  skipped: number;
  failed: number;
  current_path?: string | null;
  started_at?: number | null;
  finished_at?: number | null;
  avg_seconds_per_track?: number | null;
  errors: Array<{ track_id: number; path: string; error: string }>;
  events: Array<{ timestamp: number; level: string; message: string; path?: string | null; track_id?: number | null }>;
  cancel_requested: boolean;
};

export type AnalysisResetResult = {
  feature_rows_deleted: number;
  embedding_rows_deleted: number;
  classifier_rows_deleted: number;
};

export type ClassifierResetResult = AnalysisResetResult;

export type DatabaseClearResult = {
  tracks_deleted: number;
  feature_rows_deleted: number;
  embedding_rows_deleted: number;
  classifier_rows_deleted: number;
};

export type TrackDeleteResult = {
  track_id: number;
};

export type DatabaseSelection = {
  path: string | null;
  evaluation_path: string | null;
  catalog_uuid: string | null;
  selected: boolean;
};

/** The file picked in the native dialog; `path` is null when it was cancelled. */
export type DatabaseDialogResult = {
  path: string | null;
  exists: boolean;
};

export type DatabaseValidationJobStatus = {
  job_id: string;
  state: "queued" | "running" | "completed" | "cancelled" | "failed";
  total: number;
  processed: number;
  valid: number;
  warned: number;
  failed: number;
  checked: number;
  warnings: number;
  errors: number;
  current_entity?: string | null;
  current_path?: string | null;
  avg_seconds_per_track?: number | null;
  cancel_requested: boolean;
  failures: Array<{ level: string; code: string; message: string; table?: string | null; track_id?: number | null; path?: string | null }>;
  failures_omitted: number;
  events: Array<{ timestamp: number; level: string; message: string; table?: string | null; track_id?: number | null; path?: string | null }>;
};

export type DatabaseOptimizationJobStatus = {
  job_id: string;
  state: "queued" | "running" | "completed" | "failed";
  phase?: string | null;
  phase_index: number;
  phase_count: number;
  database_kind?: string | null;
  size_before?: number | null;
  size_after?: number | null;
  files: Array<{
    role: string;
    path: string;
    backup_path: string | null;
    journal_mode: string;
    size_before: number;
    size_after: number;
    checkpoint?: string | null;
  }>;
  error?: string | null;
  started_at?: number | null;
  finished_at?: number | null;
  events: Array<{ timestamp: number; level: string; message: string; path?: string | null }>;
};

export type RhythmLabSourceBinding = {
  catalog_uuid: string;
  database_path: string;
};

export type RhythmLabStatus = {
  running: boolean;
  managed: boolean;
  url: string;
  source?: RhythmLabSourceBinding | null;
  source_live?: boolean;
};

export type RhythmLabLaunchResult = RhythmLabStatus & {
  already_running: boolean;
  pid?: number | null;
  source: RhythmLabSourceBinding | null;
  switched?: boolean;
  switch_error?: string | null;
};

export type ServerShutdownResult = {
  status: "shutdown_requested";
};

export type RhythmLabCollectionSaveResult = {
  id: number;
  name: string;
  source: string;
  track_count: number;
  updated_at: string;
};

export type SonaraStagedSettings = {
  folder: string;
  processes: number;
  threads: number;
  batch_size: number;
  stage_size: number;
};

export type SonaraPipelineSettings = {
  mode: "direct" | "staged";
  direct_batch_size: number;
  // A preset name or MIN-MAX, such as "79-192".
  bpm_range: string;
  staged: SonaraStagedSettings;
};

export type MLStagedSettings = {
  folder: string;
  copy_workers: number;
  decode_workers: number;
  stage_size: number;
  inference_batch_size: number;
};

export type MlPipelineSettings = {
  models: AnalysisModel[];
  device: "auto" | "cpu" | "cuda";
  top_k: number;
  track_batch_size: number;
  inference_batch_size: number;
  mode: "direct" | "staged";
  staged: MLStagedSettings;
};

// One stage per run: SONARA and ML are never combined, and the server rejects
// a request carrying the other stage's settings block.
export type AnalysisPipelineRequest =
  | { stage: "sonara"; limit?: number; sonara: SonaraPipelineSettings; ml?: never }
  | { stage: "ml"; limit?: number; ml: MlPipelineSettings; sonara?: never };

export type AudioDedupSearchMode = "fingerprint_scan" | "fingerprint_lsh";

export type AudioDedupDeletionMode = "trash" | "permanent";

export type AudioDedupScanRequest = {
  path_contains?: string[];
  search_mode?: AudioDedupSearchMode;
  limit_groups?: number | null;
  detect_fake_bitrate?: boolean;
};

export type AudioDedupJobEvent = {
  timestamp: number;
  level: string;
  message: string;
  path: string | null;
};

export type AudioDedupJobStatus = {
  job_id: string;
  state: "queued" | "running" | "completed" | "cancelled" | "failed";
  search_mode: AudioDedupSearchMode;
  path_contains: string[];
  limit_groups: number | null;
  detect_fake_bitrate: boolean;
  total: number;
  processed: number;
  groups: number;
  // Group members other than the suggested keeper: the copies to review.
  duplicate_copies: number;
  valid_fingerprints: number;
  current_step: string | null;
  step_started_at: number | null;
  step_seconds_per_unit: number | null;
  report_id: string | null;
  started_at: number | null;
  finished_at: number | null;
  error: string | null;
  events: AudioDedupJobEvent[];
  cancel_requested: boolean;
};

export type AudioDedupReportSummary = {
  report_id: string;
  generated_at: string;
  search_mode: AudioDedupSearchMode | "";
  group_count: number;
  // Copies to review: every group member other than the suggested keeper.
  candidate_count: number;
  fake_bitrate_candidate_count: number;
  fingerprint_min_similarity: number | null;
  fingerprint_confidence_high: number | null;
  fingerprint_confidence_medium: number | null;
  database_path: string | null;
  modified_at: number;
  has_xlsx: boolean;
};

export type AudioDedupFile = {
  track_id: number;
  role: "keeper" | "duplicate";
  path: string;
  file_name: string;
  artist: string | null;
  title: string | null;
  album: string | null;
  duration: number | null;
  bpm: number | null;
  musical_key: string | null;
  size: number;
  audio_format: string;
  size_per_second: number | null;
  metadata_completeness: number | null;
  bit_rate_bps: number | null;
  sample_rate_hz: number | null;
  bit_depth: number | null;
  true_peak_dbtp: number | null;
  dynamic_range_db: number | null;
  loudness_range_lu: number | null;
  spectral_cutoff_hz: number | null;
  spectral_sharpness_db: number | null;
  effective_source_rate_hz: number | null;
  suspected_transcode: boolean | null;
  spectral_note: string | null;
  fingerprint_vs_keeper: number | null;
  // Non-empty only on the keeper, which carries its own why_keep lines.
  reasons: string[];
  review_reasons: string[];
  stale: boolean;
  stale_reason: string | null;
  playable: boolean;
};

export type AudioDedupPair = {
  left_track_id: number;
  right_track_id: number;
  fingerprint_similarity: number | null;
  duration_diff_seconds: number | null;
  duration_diff_ratio: number | null;
  candidate_sources: string[];
};

export type AudioDedupGroup = {
  group_id: number;
  confidence: string;
  fingerprint_similarity: number | null;
  suspected_transcode_count: number;
  upsampled_file_count: number;
  stale_file_count: number;
  // Copies the review's path filter kept out of `files`. They are still on disk
  // and still survive a deletion, so a partly shown group is marked differently.
  files: AudioDedupFile[];
  pairs: AudioDedupPair[];
  review_reasons: string[];
};

export type AudioDedupGroupPage = {
  report_id: string;
  search_mode: AudioDedupSearchMode | "";
  generated_at: string;
  total_groups: number;
  filtered_groups: number;
  // Copies the filter selects across the whole report, not just this page.
  filtered_copies: number;
  offset: number;
  limit: number;
  groups: AudioDedupGroup[];
};

export type AudioDedupGroupFilters = {
  offset?: number;
  limit?: number;
  confidence?: string[];
  min_fingerprint?: number | null;
  path_contains?: string;
};

export type AudioDedupGroupSelection = {
  group_id: number;
  track_ids: number[];
};

export type AudioDedupDeleteRequest = {
  selections: AudioDedupGroupSelection[];
  // The filter the review was reading under. The server re-checks it and
  // refuses a copy whose path does not contain it.
  path_filter: string;
  deletion_mode: AudioDedupDeletionMode;
  confirmation: string;
};

export type AudioDedupDeleteResult = {
  report_id: string;
  deletion_mode: AudioDedupDeletionMode;
  requested: number;
  deleted_track_ids: number[];
  deleted_paths: string[];
  skipped: string[];
  failed: string[];
  rhythm_lab_deleted_rows: number;
};

export { api } from "./apiClient";

export type TextSearchExecution = {
  run_id: string;
  query_key: string;
  query_context: {
    context_version: number; catalog_uuid: string; analysis_family: "clap" | "mulan";
    analysis_output_identity: Record<string, unknown>; bank_hash: string;
    positive_queries: string[]; negative_queries: string[]; negative_weight: number;
    composition: string; selected_preset_keys: string[]; input_mode: "preset" | "custom";
    scope: { kind: string; filters: Record<string, unknown> };
  };
  executed_at: string; code_revision: string | null; device: string;
  mode: "single" | "product_ab"; comparison_id: string | null;
  bank_origin: { input_mode: "preset" | "custom"; selected_preset_keys: string[]; bank_hash: string };
  limit: number; eligible_count: number; eligibility_digest: string | null;
  eligibility_digest_reason: string | null;
  feedback: {
    requested: boolean; applied: boolean;
    reason: "not_requested" | "schema_unavailable" | "insufficient_relevant" | "invalid_centroid" | "applied";
    policy_version: string; history_revision: string | null;
    usable_relevant_count: number; usable_irrelevant_count: number;
  };
  feedback_capability: "ready" | "absent" | "incompatible";
};
