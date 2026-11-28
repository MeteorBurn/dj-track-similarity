import { AudioWaveform, Check, Copy, FolderOpen, Maximize2, Minimize2, Pause, Play, Trash2, X } from "lucide-react";
import { Fragment, useState } from "react";
import type { SonaraCore, TrackDetail } from "./api";
import { api } from "./apiClient";
import { copyTextToClipboard } from "./clipboard";
import { matchingSonaraBpmPreset, type SonaraBpmRange } from "./sonaraAnalysisSettings";
import { formatMaestGenreLabel, hasMaestSyncopatedRhythm, SYNCOPATED_RHYTHM_LABEL } from "./syncopatedRhythm";
import { displayTrack } from "./trackDisplay";
import { SheetSage2Features } from "./SheetSage2Features";
import { SheetSage2Timeline } from "./SheetSage2Timeline";

type MetadataEntry = readonly [label: string, value: string];
type CoreFeatureKey = keyof SonaraCore;
type CoreFeature = {
  key: string;
  label: string;
  description: string;
};
type CoreFeatureDescriptor = {
  key: CoreFeatureKey;
  label: string;
  description: string;
};
type CoreFeatureGroup = {
  title: string;
  features: CoreFeatureDescriptor[];
};

const twoDecimalSonaraScoreKeys = new Set<keyof SonaraCore>([
  "bpm_confidence",
  "key_confidence",
  "energy_score",
  "danceability_score",
  "valence_score",
  "acousticness_score",
]);

const sonaraCandidateListKeys = new Set<CoreFeatureKey>([
  "bpm_candidates",
  "key_candidates",
]);

const sonaraFeatureDescriptionExcludedKeys = new Set<string>([
  ...sonaraCandidateListKeys,
]);

const hertz = (value: number) => `${formatInteger(value)} Hz`;
const lufs = (value: number) => `${value.toFixed(1)} LUFS`;
const decibels = (value: number) => `${value.toFixed(1)} dB`;
const fourDecimals = (value: number) => value.toFixed(4);

// Units of the SONARA descriptors; one without an entry shows three decimals.
const sonaraDescriptorFormats: Partial<Record<CoreFeatureKey, (value: number) => string>> = {
  rms_std: fourDecimals,
  rms_delta_mean: fourDecimals,
  rms_iqr: fourDecimals,
  rms_p10: fourDecimals,
  rms_p90: fourDecimals,
  zero_crossing_rate_std: fourDecimals,
  spectral_centroid_std: hertz,
  spectral_centroid_delta_mean: hertz,
  spectral_centroid_iqr: hertz,
  spectral_bandwidth_std: hertz,
  spectral_bandwidth_delta_mean: hertz,
  spectral_rolloff_std: hertz,
  spectral_rolloff_p10: hertz,
  spectral_rolloff_p90: hertz,
  spectral_flatness_std: fourDecimals,
  spectral_flatness_iqr: fourDecimals,
  spectral_flatness_p10: fourDecimals,
  spectral_flatness_p90: fourDecimals,
  spectral_slope_db_per_octave_mean: (value) => `${value.toFixed(2)} dB/oct`,
  spectral_flux_mean: fourDecimals,
  spectral_flux_std: fourDecimals,
  mel_bands_floor_db: decibels,
  tuning_offset_cents: (value) => `${formatSignedNumber(value, 1)} cents`,
  native_sample_rate: hertz,
  ebur128_integrated_lufs: lufs,
  ebur128_momentary_max_lufs: lufs,
  ebur128_short_term_max_lufs: lufs,
  ebur128_range_lu: (value) => `${value.toFixed(1)} LU`,
  ebur128_true_peak_dbtp: (value) => `${formatSignedNumber(value, 2)} dBTP`,
  sample_peak_dbfs: (value) => `${formatSignedNumber(value, 2)} dBFS`,
  crest_factor_db: decibels,
  crest_factor_frame_mean_db: decibels,
};

export const sonaraCoreFeatureGroups: CoreFeatureGroup[] = [
  {
    title: "Tempo",
    features: [
      feature("detected_bpm", "BPM", "Estimated tempo in beats per minute after any active BPM-range alignment."),
      feature("bpm_confidence", "BPM confidence", "Confidence of the detected tempo."),
      feature("bpm_candidates", "BPM candidates", "Ranked tempo candidates for the detected tempo."),
      feature("onset_density_per_second", "Onset density", "Detected onsets per second."),
      feature("beat_count", "Beat count", "Number of detected beats."),
      feature("tempo_variability", "Tempo variability", "Variation of tempo within the analysed track."),
      feature("beat_grid_offset_seconds", "Beat-grid offset", "Time in seconds of the first tracked beat, which anchors the beat grid to the audio-file start."),
      feature("beat_grid_stability", "Beat-grid stability", "Stability of the detected beat grid."),
      feature("analyzed_duration_seconds", "Duration", "Duration represented by the current Core analysis."),
      feature("time_signature", "Time signature", "Whether the beats group in twos (4/4) or in threes (3/4); N/A when the grouping is no clearer than noise."),
      feature("time_signature_confidence", "Time-signature confidence", "Gap between the duple and the triple reading; near 0 means undecided."),
    ],
  },
  {
    title: "Rhythm",
    features: [
      feature("rhythmic_regularity", "Regularity", "How straight the percussive pattern sits in the metric grid: 1 is a regular pulse, 0 a syncopated or broken one."),
      feature("rhythmic_regularity_label", "Regularity label", "Regular when the regularity is at least 0.5, otherwise irregular."),
      feature("rhythmic_regularity_confidence", "Regularity evidence", "Quality of the rhythmic evidence behind the regularity, not a class probability."),
      feature("rhythm_level_double_ratio", "Eighth-note level", "Strength of the eighth-note level against the beat; 0 means nothing regular lies between the beats."),
      feature("rhythm_level_one_and_half_ratio", "Triplet level", "Strength of the one-and-a-half level (triplets, shuffle, three against two) against the beat."),
      feature("rhythm_level_confidence", "Level evidence", "How well the onset curve repeats at the beat period."),
    ],
  },
  {
    title: "Tonal",
    features: [
      feature("detected_key_name", "Key", "Detected musical key in standard notation."),
      feature("key_confidence", "Key confidence", "Confidence of the detected key."),
      feature("key_candidates", "Key candidates", "Ranked musical-key candidates."),
      feature("detected_key_camelot", "Key camelot", "Detected musical key in Camelot notation."),
      feature("predominant_chord", "Predominant chord", "The most frequent harmonic structure detected across the track, representing its dominant chord."),
      feature("chord_changes_per_second", "Chord changes", "Detected chord changes per second."),
      feature("dissonance_score", "Dissonance", "Estimated sensory dissonance from the track's spectral content."),
      feature("tuning_offset_cents", "Tuning offset", "Deviation of the recording's tuning from A4 = 440 Hz; absent when the measure could not tell."),
      feature("tuning_confidence", "Tuning confidence", "Agreement of the spectral peaks on one tuning grid."),
    ],
  },
  {
    title: "Loudness",
    features: [
      feature("integrated_loudness_lufs", "Integrated loudness", "Overall programme loudness across the track in LUFS. Use it to compare perceived level between tracks; less-negative values are louder."),
      feature("loudness_range_lu", "Loudness range", "Variation of loudness across the track in LU. Higher values usually mean a less even, more dynamic loudness profile."),
      feature("dynamic_range_db", "Dynamic range", "Difference between the 95th and 5th loudness percentiles in dB, showing how widely the typical loudness varies."),
      feature("max_momentary_loudness_lufs", "Momentary max", "Highest short-term loudness in LUFS. It represents the loudest sustained moment, not an instantaneous sample peak."),
      feature("true_peak_dbtp", "True peak", "Highest reconstructed sample peak in dBTP. Values near 0 dBTP leave less headroom and can matter for limiting or lossy encoding."),
      feature("rms_mean", "RMS", "Average RMS energy across the track. It is a simple signal-strength measure and should be read alongside integrated loudness."),
      feature("rms_max", "RMS max", "Highest RMS energy observed during analysis. It indicates the densest sustained section of the track."),
      feature("replay_gain_db", "ReplayGain", "Suggested gain adjustment in dB for consistent playback level. Negative values reduce a louder track; positive values raise a quieter one."),
    ],
  },
  {
    title: "File loudness",
    features: [
      feature("native_sample_rate", "Measured at", "Sample rate of the file, at which its own channels were measured; absent when the track was analysed from decoded audio."),
      feature("ebur128_integrated_lufs", "Integrated (EBU R128)", "Gated programme loudness of the file's channels, ITU-R BS.1770."),
      feature("ebur128_momentary_max_lufs", "Momentary max (EBU R128)", "Highest 400 ms loudness."),
      feature("ebur128_short_term_max_lufs", "Short-term max (EBU R128)", "Highest 3 s loudness."),
      feature("ebur128_range_lu", "Loudness range (EBU R128)", "Loudness range (LRA), EBU Tech 3342."),
      feature("ebur128_true_peak_dbtp", "True peak (EBU R128)", "4x oversampled true peak over the file's channels."),
      feature("sample_peak_dbfs", "Sample peak", "Highest sample value over the file's channels."),
      feature("crest_factor_db", "Crest factor", "Track peak over the RMS of all samples."),
      feature("crest_factor_frame_mean_db", "Frame crest factor", "Mean per-frame crest factor over the sounding frames."),
    ],
  },
  {
    title: "Stereo",
    features: [
      feature("stereo_side_ratio", "Side share", "Share of the Side signal in the file's energy: 0 identical channels, 0.5 uncorrelated, 1 antiphase."),
      feature("stereo_side_ratio_low", "Side share below 150 Hz", "The same share after a 150 Hz low-pass."),
      feature("stereo_correlation_mean", "L/R correlation", "Mean per-frame correlation of the left and right channels."),
      feature("stereo_correlation_p05", "L/R correlation p05", "5th percentile of the per-frame correlation."),
    ],
  },
  {
    title: "Structure",
    features: [
      feature("intro_end_seconds", "Intro end", "Estimated end of the intro."),
      feature("outro_start_seconds", "Outro start", "Estimated beginning of the outro."),
      feature("leading_silence_seconds", "Leading silence", "Silence before the first detected sound."),
      feature("trailing_silence_seconds", "Trailing silence", "Silence after the last detected sound."),
      feature("energy_curve_hop_seconds", "Energy-curve hop", "Spacing between stored energy-curve samples."),
      feature("energy_curve_sample_count", "Energy-curve samples", "Number of sequential time-series samples in the stored perceptual-energy curve."),
      feature("energy_curve_min", "Energy-curve min", "Minimum stored energy-curve value."),
      feature("energy_curve_max", "Energy-curve max", "Maximum stored energy-curve value."),
      feature("energy_curve_mean", "Energy-curve mean", "Mean stored energy-curve value."),
      feature("energy_curve_stddev", "Energy-curve stddev", "Standard deviation of the stored energy curve."),
    ],
  },
  {
    title: "Spectral",
    features: [
      feature("spectral_centroid_hz", "Spectral centroid", "Center of mass of the spectrum in hertz."),
      feature("spectral_bandwidth_hz", "Spectral bandwidth", "Frequency spread in hertz."),
      feature("spectral_rolloff_hz", "Spectral rolloff", "Rolloff frequency in hertz."),
      feature("spectral_flatness", "Spectral flatness", "Frequency-domain measure of tone versus noise: near 0 indicates distinct tonal peaks, while near 1 indicates flatter, noise-like energy."),
      feature("zero_crossing_rate", "Zero-crossing rate", "Rate of waveform sign changes."),
      feature("hpss_percussive_ratio", "Percussive share", "Share of the energy in transient, percussive structure: about 0 on sustained tones, 1 on isolated clicks."),
    ],
  },
  {
    title: "Spectral shape",
    features: [
      feature("spectral_skewness_mean", "Skewness", "Asymmetry of the spectrum about its centroid."),
      feature("spectral_kurtosis_excess_mean", "Kurtosis", "Excess kurtosis of the spectrum about its centroid."),
      feature("spectral_slope_db_per_octave_mean", "Slope", "Slope of the octave-band level: about -3 dB/oct on pink noise, 0 on white."),
      feature("spectral_decrease_mean", "Decrease", "Low-frequency emphasis of the magnitude spectrum."),
    ],
  },
  {
    title: "Spectral texture",
    features: [
      feature("spectral_flux_mean", "Flux", "Mean frame-to-frame change of the normalized spectrum."),
      feature("spectral_flux_std", "Flux std", "Spread of the spectral flux."),
      feature("spectral_crest_mean", "Crest", "Peak over mean magnitude of the spectrum."),
      feature("spectral_entropy_mean", "Entropy", "Normalized entropy of the spectrum: 0 a single peak, 1 flat."),
      feature("spectral_irregularity_mean", "Irregularity", "Jensen irregularity over the spectral peaks."),
    ],
  },
  {
    title: "Frame statistics",
    features: [
      feature("rms_std", "RMS std", "Spread of the per-frame RMS."),
      feature("rms_delta_mean", "RMS delta", "Mean frame-to-frame change of the RMS."),
      feature("rms_iqr", "RMS IQR", "Interquartile range of the per-frame RMS."),
      feature("rms_p10", "RMS p10", "10th percentile of the per-frame RMS."),
      feature("rms_p90", "RMS p90", "90th percentile of the per-frame RMS."),
      feature("zero_crossing_rate_std", "Zero-crossing std", "Spread of the per-frame zero-crossing rate."),
      feature("spectral_centroid_std", "Centroid std", "Spread of the per-frame spectral centroid."),
      feature("spectral_centroid_delta_mean", "Centroid delta", "Mean frame-to-frame change of the centroid."),
      feature("spectral_centroid_iqr", "Centroid IQR", "Interquartile range of the per-frame centroid."),
      feature("spectral_bandwidth_std", "Bandwidth std", "Spread of the per-frame spectral bandwidth."),
      feature("spectral_bandwidth_delta_mean", "Bandwidth delta", "Mean frame-to-frame change of the bandwidth."),
      feature("spectral_rolloff_std", "Rolloff std", "Spread of the per-frame rolloff frequency."),
      feature("spectral_rolloff_p10", "Rolloff p10", "10th percentile of the per-frame rolloff."),
      feature("spectral_rolloff_p90", "Rolloff p90", "90th percentile of the per-frame rolloff."),
      feature("spectral_flatness_std", "Flatness std", "Spread of the flatness over the sounding frames."),
      feature("spectral_flatness_iqr", "Flatness IQR", "Interquartile range of the flatness."),
      feature("spectral_flatness_p10", "Flatness p10", "10th percentile of the flatness."),
      feature("spectral_flatness_p90", "Flatness p90", "90th percentile of the flatness."),
    ],
  },
  {
    title: "Timbral",
    features: [
      feature("vector_summaries", "Timbral vectors", "Stored short timbral feature vectors."),
      feature("mel_bands_floor_db", "Mel-band floor", "Lowest level a mel band can take for this track: its loudest cell minus 80 dB."),
    ],
  },
  {
    title: "Perceptual",
    features: [
      feature("energy_level", "Level", "Coarse energy tier derived from the track's analysed intensity."),
      feature("energy_score", "Energy", "Relative perceived-intensity ranking signal."),
      feature("danceability_score", "Danceability", "Relative beat-and-rhythm suitability ranking signal."),
      feature("valence_score", "Valence", "Relative mood-brightness ranking signal."),
      feature("acousticness_score", "Acousticness", "Relative acoustic-versus-electronic character ranking signal."),
    ],
  },
  {
    title: "Mood",
    features: [
      feature("mood_happy_score", "Happy", "Heuristic happy-mood affinity, intended as a relative ranking signal."),
      feature("mood_aggressive_score", "Aggressive", "Heuristic aggressive-mood affinity, distinct from the dedicated Aggression model."),
      feature("mood_relaxed_score", "Relaxed", "Heuristic relaxed-mood affinity, intended as a relative ranking signal."),
      feature("mood_sad_score", "Sad", "Heuristic sad-mood affinity, intended as a relative ranking signal."),
    ],
  },
  {
    title: "Aggression",
    features: [
      feature("aggression_score", "Score", "Dedicated perceptual aggression rank, not the aggressive-mood heuristic."),
      feature("aggression_confidence", "Evidence support", "Supported musical evidence for the aggression analysis, not rank certainty."),
      feature("aggression_forcefulness", "Forcefulness", "Forcefulness component of the dedicated aggression analysis."),
      feature("aggression_harshness", "Harshness", "Harshness component of the dedicated aggression analysis."),
      feature("aggression_tension", "Tension", "Tension component of the dedicated aggression analysis."),
      feature("aggression_rhythm", "Rhythm", "Rhythmic component of the dedicated aggression analysis."),
    ],
  },
  {
    title: "Vocalness",
    features: [
      feature("vocal_probability", "Vocal probability", "Probability returned by the bundled vocal model."),
    ],
  },
];

function feature(key: keyof SonaraCore, label: string, description: string): CoreFeatureDescriptor {
  return { key, label, description };
}

export function metadataDialogModel(
  track: TrackDetail,
  sonaraBpmRange?: SonaraBpmRange,
) {
  const genres = track.maest?.genres ?? [];
  return {
    trackDetailsEntries: readablePrimaryTrackInfo(track),
    tagEntries: readableTagInfo(track),
    audioEntries: readableAudioData(track),
    scanEntries: readableScanDetails(track),
    sonaraAnalysisEntries: readableSonaraAnalysisDetails(track, sonaraBpmRange),
    coreGroups: readableSonaraCoreGroups(track.sonara_core),
    classifierScores: readableClassifierScores(track),
    classifierAnalysisEntries: readableClassifierAnalysisDetails(track),
    embeddings: readableEmbeddings(track),
    genres,
    maestAnalyzed: track.maest !== null,
    syncopatedRhythm: hasMaestSyncopatedRhythm(track),
  };
}

export function TrackMetadataDialog({
  track,
  sonaraBpmRange,
  onClose,
  onDelete,
  onPreview,
  playingTrackId,
  onSeek,
}: {
  track: TrackDetail;
  // The library's range once claimed (null: analysis without one); undefined
  // while no range is claimed.
  sonaraBpmRange: SonaraBpmRange | undefined;
  onClose: () => void;
  onDelete: (track: TrackDetail) => void;
  onPreview: (track: TrackDetail) => void;
  playingTrackId: number | null;
  onSeek: (seconds: number) => void;
}) {
  const [filePathCopied, setFilePathCopied] = useState(false);
  const [fileNameCopied, setFileNameCopied] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [featureModel, setFeatureModel] = useState<"sonara" | "sheetsage2">("sonara");
  const [featuresExpanded, setFeaturesExpanded] = useState(false);
  const view = metadataDialogModel(track, sonaraBpmRange);
  const sonaraFeatureCount = view.coreGroups.reduce((total, group) => total + group.features.length, 0);
  const previewActive = playingTrackId === track.track_id;

  async function copyFilePath() {
    const copied = await copyTextToClipboard(track.file_path);
    if (!copied) return;
    setFilePathCopied(true);
    window.setTimeout(() => setFilePathCopied(false), 1400);
  }

  async function copyFileName() {
    const copied = await copyTextToClipboard(displayTrack(track));
    if (!copied) return;
    setFileNameCopied(true);
    window.setTimeout(() => setFileNameCopied(false), 1400);
  }

  async function revealFileLocation() {
    try {
      await api.revealTrackFile(track.track_id);
      setRevealError(null);
    } catch {
      setRevealError("Could not open containing folder");
    }
  }

  return (
    <div className="metadata-dialog-backdrop" role="presentation">
      <section
        className={`metadata-dialog${featuresExpanded ? " metadata-dialog-features-expanded" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Теги и анализ трека"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="metadata-dialog-title">
          <h2 className="metadata-track-title">
            <span>{displayTrack(track)}</span>
            <button
              className="icon-button metadata-preview-button"
              title={previewActive ? "Pause preview" : "Preview"}
              aria-label={`${previewActive ? "Pause" : "Preview"} ${displayTrack(track)}`}
              onClick={() => onPreview(track)}
              type="button"
            >
              {previewActive ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button
              className="icon-button intent-remove metadata-delete-button"
              title="Удалить из базы"
              aria-label={`Удалить ${displayTrack(track)} из базы`}
              onClick={() => onDelete(track)}
              type="button"
            >
              <Trash2 size={16} />
            </button>
          </h2>
          <div className="metadata-dialog-close-actions">
            <button
              className="icon-button close-metadata-dialog-button"
              title="Закрыть"
              aria-label="Закрыть"
              onClick={onClose}
              type="button"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="maest-genres-block">
          {view.maestAnalyzed ? (
            <div className="maest-genre-list" title="MAEST-detected genres">
              {view.genres.map((genre) => (
                <span className="maest-genre-pill" key={`${genre.rank}:${genre.genre_name}`}>
                  {formatMaestGenreLabel(genre.genre_name)} <b>{formatConfidence(genre.score)}</b>
                </span>
              ))}
              {view.syncopatedRhythm ? (
                <span
                  aria-label={SYNCOPATED_RHYTHM_LABEL}
                  className="maest-syncopated-rhythm-indicator"
                  role="img"
                  title="MAEST detected syncopated rhythm"
                >
                  <AudioWaveform size={13} />
                </span>
              ) : null}
            </div>
          ) : (
            <span className="maest-genres-empty">MAEST analysis has not been run for this track.</span>
          )}
        </div>

        <div className="metadata-details-block">
          <strong>Track Details</strong>
          <dl className="metadata-grid metadata-details-grid">
            {view.trackDetailsEntries.map(([label, value]) => (
              <Fragment key={label}>
                <dt>{label}</dt>
                {label === "File Path" || label === "File Name" ? (
                  <dd className="metadata-file-value-row">
                    <span className="metadata-file-value">{value}</span>
                    <button
                      className="icon-button metadata-copy-value-button"
                      title={
                        label === "File Path"
                          ? filePathCopied ? "Copied" : "Copy file path"
                          : fileNameCopied ? "Copied" : "Copy file name"
                      }
                      aria-label={
                        label === "File Path"
                          ? `Copy file path: ${track.file_path}`
                          : `Copy file name: ${displayTrack(track)}`
                      }
                      onClick={() => void (label === "File Path" ? copyFilePath() : copyFileName())}
                      type="button"
                    >
                      {(label === "File Path" ? filePathCopied : fileNameCopied) ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                    {label === "File Path" ? (
                      <button
                        className="icon-button metadata-copy-value-button"
                        title={revealError ?? "Open containing folder"}
                        aria-label={`Open containing folder: ${track.file_path}`}
                        onClick={() => void revealFileLocation()}
                        type="button"
                      >
                        <FolderOpen size={14} />
                      </button>
                    ) : null}
                  </dd>
                ) : (
                  <dd>{value}</dd>
                )}
              </Fragment>
            ))}
          </dl>
          <span className="metadata-section-title">Tags</span>
          <dl className="metadata-grid metadata-details-grid">
            {view.tagEntries.map(([label, value]) => (
              <Fragment key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </Fragment>
            ))}
          </dl>
        </div>

        <details className="metadata-data-details">
          <summary>Data</summary>
          <dl className="metadata-grid metadata-details-grid">
            {view.audioEntries.map(([label, value]) => (
              <Fragment key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </Fragment>
            ))}
          </dl>
        </details>

        <div className="sonara-block metadata-features-block">
          <div className="feature-heading">
            <div className="feature-identity"><strong>Features</strong>
              <div className="feature-badges" role="group" aria-label="Модель анализа">
                {(["sonara", "sheetsage2"] as const).map(model => <button
                  type="button" className="feature-badge" key={model}
                  aria-pressed={featureModel === model} aria-controls="metadata-features-content"
                  onClick={() => setFeatureModel(model)}
                >{model === "sonara" ? "SONARA" : "SheetSage2"}</button>)}
              </div>
              <button type="button" className="icon-button feature-expand-button" aria-expanded={featuresExpanded}
                title={featuresExpanded ? "Свернуть" : "Развернуть"}
                aria-label={featuresExpanded ? "Свернуть" : "Развернуть"}
                onClick={() => setFeaturesExpanded(!featuresExpanded)}>
                {featuresExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            </div>
          </div>
          <div id="metadata-features-content" className="metadata-features-content" aria-label={`${featureModel === "sonara" ? "SONARA" : "SheetSage2"} features`}>
          {featureModel === "sheetsage2" ? <><SheetSage2Features features={track.sheetsage2_features} />
            <SheetSage2Timeline track={track} expanded={featuresExpanded} onSeek={onSeek} />
          </> : sonaraFeatureCount ? (
            <div className="sonara-feature-groups">
              {view.coreGroups.map((group) => (
                <div className="sonara-feature-group" key={group.title}>
                  <span className="sonara-feature-group-title">{group.title}</span>
                  <dl className="metadata-grid sonara-feature-grid">
                    {group.features.map((coreFeature) => (
                      <Fragment key={coreFeature.key}>
                        <dt>{coreFeature.label}</dt>
                        <dd>
                          <span className={`sonara-feature-value${sonaraCandidateListKeys.has(coreFeature.key as CoreFeatureKey) ? " sonara-feature-value-candidates" : ""}`}>{coreFeature.value}</span>
                          {!sonaraFeatureDescriptionExcludedKeys.has(coreFeature.key) ? (
                            <span className="sonara-feature-description sonara-feature-description-separated sonara-feature-description-aligned"> # {coreFeature.description}</span>
                          ) : null}
                        </dd>
                      </Fragment>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          ) : (
            <span className="metadata-empty-state">SONARA данные ещё не рассчитаны</span>
          )}
          </div>
        </div>

        <div className="metadata-classifier-block">
          <strong>Classifier scores</strong>
          {view.classifierScores.length ? (
            <dl className="metadata-grid metadata-analysis-grid">
              {view.classifierScores.map((score) => (
                <Fragment key={score.key}><dt>{score.label}</dt><dd>{score.value}</dd></Fragment>
              ))}
            </dl>
          ) : (
            <span className="metadata-empty-state">Classifier scores ещё не рассчитаны</span>
          )}
        </div>

        <details className="metadata-scan-analyses-details">
          <summary>Scan analyses details</summary>
          <section className="metadata-scan-analyses-section">
            <span className="metadata-scan-analyses-section-title">File scan (Mutagen)</span>
            <dl className="metadata-grid metadata-details-grid">
              {view.scanEntries.map(([label, value]) => (
                <Fragment key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </Fragment>
              ))}
            </dl>
          </section>
          <section className="metadata-scan-analyses-section">
            <span className="metadata-scan-analyses-section-title">SONARA</span>
            {view.sonaraAnalysisEntries.length ? (
              <dl className="metadata-grid metadata-details-grid">
                {view.sonaraAnalysisEntries.map(([label, value]) => (
                  <Fragment key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </Fragment>
                ))}
              </dl>
            ) : (
            <span className="metadata-empty-state">SONARA features ещё не рассчитаны</span>
            )}
          </section>
          <section className="metadata-scan-analyses-section">
            <span className="metadata-scan-analyses-section-title">Embedding analyses</span>
          {view.embeddings.length ? (
            <dl className="metadata-grid metadata-analysis-grid">
              {view.embeddings.map((embedding) => (
                <Fragment key={embedding.key}>
                  <dt>{embedding.label}</dt>
                  <dd>{embedding.value}</dd>
                </Fragment>
              ))}
            </dl>
          ) : (
            <span className="metadata-empty-state">Embedding-анализы ещё не рассчитаны</span>
          )}
          </section>
          <section className="metadata-scan-analyses-section">
            <span className="metadata-scan-analyses-section-title">Classifier analyses</span>
            {view.classifierAnalysisEntries.length ? (
              <dl className="metadata-grid metadata-details-grid">
                {view.classifierAnalysisEntries.map(([label, value]) => (
                  <Fragment key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </Fragment>
                ))}
              </dl>
            ) : (
              <span className="metadata-empty-state">Classifier analyses ещё не рассчитаны</span>
            )}
          </section>
        </details>

      </section>
    </div>
  );
}

function readablePrimaryTrackInfo(track: TrackDetail): MetadataEntry[] {
  return [
    ["File Name", displayTrack(track)],
    ["File Path", track.file_path],
    ["File Size", formatFileSizeMb(track.file.file_size_bytes)],
  ];
}

function readableTagInfo(track: TrackDetail): MetadataEntry[] {
  const tags = track.file_tags;
  const duration = track.file.audio_duration_seconds ?? track.audio_duration_seconds;
  return [
    ["Title", formatOptionalText(tags?.title ?? track.title)],
    ["Artist", formatOptionalText(tags?.artist ?? track.artist)],
    ["Album", formatOptionalText(tags?.album ?? track.album)],
    ["Year", formatOptionalNumber(tags?.year ?? null)],
    ["Country", formatOptionalText(tags?.country ?? null)],
    ["Label", formatOptionalText(tags?.label ?? null)],
    ["Genre", tags?.genres.length ? tags.genres.join(", ") : "-"],
    ["Duration", formatDuration(duration)],
    ["BPM", formatOptionalNumber(tags?.tag_bpm ?? track.tag_bpm)],
    ["Key", formatOptionalText(tags?.tag_key ?? track.tag_key)],
    ["Comment", formatOptionalText(tags?.comment ?? null)],
  ];
}

function readableAudioData(track: TrackDetail): MetadataEntry[] {
  const duration = track.file.audio_duration_seconds ?? track.audio_duration_seconds;
  return [
    ["Audio Format", formatOptionalText(track.file.audio_format)],
    ["Audio Length", formatAudioLength(duration)],
    ["Sample Rate", formatFrequency(track.file.sample_rate_hz)],
    ["Bit Rate", formatBitRate(track.file.bit_rate_bps)],
    ["Bit Depth", formatBitDepth(track.file.bit_depth)],
    ["Channels", formatChannelCount(track.file.channel_count)],
  ];
}

function readableScanDetails(track: TrackDetail): MetadataEntry[] {
  return [
    ["Last Scanned", formatTimestamp(track.file.last_scanned_at)],
    ["Missing Since", formatTimestamp(track.file.missing_since)],
  ];
}

function readableSonaraAnalysisDetails(
  track: TrackDetail,
  sonaraBpmRange: SonaraBpmRange | undefined,
): MetadataEntry[] {
  if (!track.sonara_core) return [];
  return [
    ["Analysis schema", `v${track.sonara_core.analysis_schema_version}`],
    // The library owns the range, so an absent one means the caller did not
    // pass it: show nothing rather than a dash that would read as "unknown".
    ...(sonaraBpmRange !== undefined
      ? [["Analysis BPM range", formatSonaraBpmRange(sonaraBpmRange)] as MetadataEntry]
      : []),
    ["Analyzed at", formatTimestamp(track.sonara_core.analyzed_at)],
  ];
}

function formatSonaraBpmRange(range: SonaraBpmRange): string {
  if (range === null) return "None (tempo not folded)";
  const preset = matchingSonaraBpmPreset(range);
  const bounds = `${range.bpmMin}–${range.bpmMax}`;
  return preset ? `${bounds} (${preset.label})` : bounds;
}

function readableSonaraCoreGroups(core: SonaraCore | null) {
  if (!core) return [];
  return sonaraCoreFeatureGroups
    .map((group) => ({
      title: group.title,
      features: group.features
        .flatMap((descriptor) => {
          const value = core[descriptor.key];
          if (value == null || (Array.isArray(value) && value.length === 0)) return [];
          if (descriptor.key === "bpm_candidates" && Array.isArray(value)) {
            return [{
              ...descriptor,
              value: formatBpmCandidates(value),
            }];
          }
          if (descriptor.key === "vector_summaries" && Array.isArray(value)) {
            return readableTimbralVectors(value);
          }
          return [{
            ...descriptor,
            value: formatSonaraCoreValue(descriptor.key, value),
          }];
        })
        .filter((entry): entry is CoreFeature & { value: string } => entry.value != null),
    }))
    .filter((group) => group.features.length > 0);
}

function readableClassifierScores(track: TrackDetail) {
  return track.classifier_scores_detail.map((score) => ({
    key: score.classifier_key,
    label: readableClassifierName(score.classifier_key),
    value: [
      `${score.predicted_class} (${score.score_bucket})`,
      `score ${formatScore(score.score)}`,
    ].join(" · "),
  }));
}

function readableClassifierAnalysisDetails(track: TrackDetail): MetadataEntry[] {
  return track.classifier_scores_detail.map((score) => [
    readableClassifierName(score.classifier_key),
    formatTimestamp(score.analyzed_at),
  ]);
}

function readableEmbeddings(track: TrackDetail) {
  return track.embeddings.map((embedding) => ({
    key: embedding.analysis_family,
    label: embedding.analysis_family.toUpperCase(),
    value: [
      `${embedding.dim}D`,
      embedding.normalization,
      formatTimestamp(embedding.analyzed_at),
    ].filter((part): part is string => Boolean(part)).join(" · "),
  }));
}

function readableClassifierName(key: string) {
  return key
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatSonaraCoreValue(key: keyof SonaraCore, value: SonaraCore[keyof SonaraCore]) {
  if (key === "analyzed_at") return formatTimestamp(String(value));
  if (key === "key_candidates" && Array.isArray(value)) return formatKeyCandidates(value);
  if (Array.isArray(value)) return formatRecordList(value);
  if (typeof value === "number") {
    const formatDescriptor = sonaraDescriptorFormats[key];
    if (formatDescriptor) return formatDescriptor(value);
    if (key === "detected_bpm") return value.toFixed(2);
    if (key === "beat_count" || key === "energy_curve_sample_count") {
      return formatInteger(value);
    }
    if (twoDecimalSonaraScoreKeys.has(key)) return value.toFixed(2);
    if (key === "onset_density_per_second" || key === "chord_changes_per_second") {
      return `${value.toFixed(2)}/s`;
    }
    if (key === "tempo_variability") return formatSmallPercentage(value);
    if (key === "beat_grid_offset_seconds") return formatShortDuration(value);
    if (key === "beat_grid_stability") return `${(value * 100).toFixed(1)}%`;
    if (key === "analyzed_duration_seconds") return formatClockPosition(value, 0);
    if (key === "energy_level") return `${formatInteger(value)}/10`;
    if (key === "vocal_probability") return formatProbability(value);
    if (key === "dissonance_score") return value.toFixed(3);
    if (
      key === "energy_curve_stddev"
      || key === "spectral_flatness"
      || key === "zero_crossing_rate"
    ) {
      return value.toFixed(4);
    }
    if (key === "spectral_centroid_hz" || key === "spectral_bandwidth_hz" || key === "spectral_rolloff_hz") {
      return `${formatInteger(value)} Hz`;
    }
    if (key === "integrated_loudness_lufs" || key === "max_momentary_loudness_lufs") {
      return `${value.toFixed(1)} LUFS`;
    }
    if (key === "dynamic_range_db") return `${value.toFixed(1)} dB`;
    if (key === "true_peak_dbtp") return `${formatSignedNumber(value, 2)} dBTP`;
    if (key === "replay_gain_db") return `${formatSignedNumber(value, 2)} dB`;
    if (key === "loudness_range_lu") return `${value.toFixed(1)} LU`;
    if (key === "intro_end_seconds" || key === "outro_start_seconds") {
      return formatClockPosition(value, 0);
    }
    if (key === "leading_silence_seconds" || key === "trailing_silence_seconds") {
      return `${value.toFixed(2)} s`;
    }
    if (key === "energy_curve_hop_seconds") return `${Math.round(value * 1000)} ms`;
    return formatNumber(value);
  }
  return String(value);
}

function formatBpmCandidates(
  value: Record<string, unknown>[],
) {
  return value.map((candidate, index) => {
    const rank = candidateRank(candidate, index);
    const bpm = typeof candidate.bpm === "number"
      ? candidate.bpm.toFixed(2)
      : "-";
    const score = typeof candidate.score === "number"
      ? ` (score ${candidate.score.toFixed(2)})`
      : "";
    return `#${rank} ${bpm}${score}`;
  }).join(" · ");
}

function formatKeyCandidates(value: Record<string, unknown>[]) {
  return value.map((candidate, index) => {
    const rank = candidateRank(candidate, index);
    const camelot = typeof candidate.camelot === "string" ? candidate.camelot : "";
    const keyName = typeof candidate.key_name === "string" ? candidate.key_name : "";
    const name = [camelot, keyName].filter(Boolean).join(" · ") || "-";
    const score = typeof candidate.score === "number"
      ? ` (${candidate.score.toFixed(2)})`
      : "";
    return `#${rank} ${name}${score}`;
  }).join(" | ");
}

function candidateRank(candidate: Record<string, unknown>, index: number) {
  return typeof candidate.rank === "number" && Number.isInteger(candidate.rank)
    ? candidate.rank
    : index + 1;
}

function readableTimbralVectors(value: Record<string, unknown>[]): Array<CoreFeature & { value: string }> {
  const labels: Record<string, string> = {
    mfcc_mean: "MFCC",
    chroma_mean: "Chroma",
    spectral_contrast_mean: "Spectral Contrast",
    mfcc_std: "MFCC std",
    mfcc_delta_mean: "MFCC delta",
    chroma_std: "Chroma std",
    chroma_delta_mean: "Chroma delta",
    spectral_contrast_std: "Spectral Contrast std",
    mel_bands_mean: "Mel bands",
    mel_bands_std: "Mel bands std",
  };
  return value.flatMap((summary) => {
    const vectorType = typeof summary.vector_type === "string"
      ? summary.vector_type
      : "";
    const label = labels[vectorType];
    if (!label || typeof summary.dim !== "number") return [];
    return [{
      key: `timbral-${vectorType}`,
      label,
      description: `Stored ${label} feature vector.`,
      value: `[${summary.dim}] vectors`,
    }];
  });
}

function formatRecordList(value: Record<string, unknown>[]) {
  const visible = value.slice(0, 4).map((record) => {
    const entries = Object.entries(record)
      .filter(([, item]) => typeof item === "string" || typeof item === "number" || typeof item === "boolean")
      .slice(0, 4)
      .map(([key, item]) => `${key}=${String(item)}`);
    return entries.length ? entries.join(", ") : "record";
  });
  const remainder = value.length - visible.length;
  return `${visible.join(" | ")}${remainder > 0 ? ` | +${remainder} more` : ""}`;
}

function formatScore(value: number) {
  return Number.isFinite(value) ? value.toFixed(6) : "-";
}

function formatNumber(value: number) {
  return value.toFixed(3);
}

function formatInteger(value: number) {
  return Math.round(value).toLocaleString("en-US");
}

function formatSmallPercentage(value: number) {
  if (value === 0) return "0%";
  if (value > 0 && value < 0.0001) return "<0.01%";
  return `${(value * 100).toFixed(2)}%`;
}

function formatProbability(value: number) {
  if (value === 0) return "0%";
  if (value === 1) return "100%";
  if (value > 0 && value < 0.0001) return "<0.01%";
  if (value < 1 && value > 0.9999) return ">99.99%";
  return `${(value * 100).toFixed(2)}%`;
}

function formatShortDuration(seconds: number) {
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`;
  return `${seconds.toFixed(2)} s`;
}

function formatClockPosition(seconds: number, decimalPlaces: number) {
  const scale = 10 ** decimalPlaces;
  const totalUnits = Math.round(Math.max(0, seconds) * scale);
  const wholeSeconds = Math.floor(totalUnits / scale);
  const fraction = totalUnits % scale;
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const rest = (wholeSeconds % 60).toString().padStart(2, "0");
  const fractionText = decimalPlaces > 0
    ? `.${fraction.toString().padStart(decimalPlaces, "0")}`
    : "";
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${rest}${fractionText}`;
  }
  return `${minutes}:${rest}${fractionText}`;
}

function formatSignedNumber(value: number, decimalPlaces: number) {
  const rounded = Number(value.toFixed(decimalPlaces));
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  return `${sign}${Math.abs(rounded).toFixed(decimalPlaces)}`;
}

function formatDuration(seconds: number | null) {
  if (seconds == null || !Number.isFinite(seconds)) return "-";
  return formatClockPosition(seconds, 0);
}

function formatAudioLength(seconds: number | null) {
  if (seconds == null || !Number.isFinite(seconds)) return "-";
  return seconds.toFixed(2);
}

function formatTimestamp(value: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const milliseconds = date.getMilliseconds();
  const hasFractionalSeconds = /\.(\d+)/.test(value) && milliseconds !== 0;
  return [
    `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()}`,
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}${hasFractionalSeconds ? `.${pad3(milliseconds)}` : ""}`,
  ].join(" ");
}

function pad2(value: number) {
  return value.toString().padStart(2, "0");
}

function pad3(value: number) {
  return value.toString().padStart(3, "0");
}

function formatFrequency(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "-";
  return `${value.toLocaleString("en-US")} Hz`;
}

function formatBitRate(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "-";
  return `${Math.round(value / 1000)} kbps`;
}

function formatBitDepth(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "-";
  return `${value}-bit`;
}

function formatChannelCount(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "-";
  if (value === 1) return "Mono (1)";
  if (value === 2) return "Stereo (2)";
  return `${value} channels`;
}

function formatFileSizeMb(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "-";
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function formatOptionalNumber(value: number | null) {
  return value == null || !Number.isFinite(value) ? "-" : String(value);
}

function formatOptionalText(value: string | null) {
  return value || "-";
}

function formatConfidence(value: number) {
  return `${Math.round(value * 100)}%`;
}
