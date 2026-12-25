import { AudioWaveform, Check, Copy, FolderOpen, Maximize2, Minimize2, Trash2, X } from "lucide-react";
import { Fragment, useState } from "react";
import type { SonaraCore, TrackDetail } from "./api";
import { api } from "./apiClient";
import { copyTextToClipboard } from "./clipboard";
import { matchingSonaraBpmPreset, type SonaraBpmRange } from "./sonaraAnalysisSettings";
import { formatMaestGenreLabel, hasMaestSyncopatedRhythm, SYNCOPATED_RHYTHM_LABEL } from "./syncopatedRhythm";
import { displayTrack } from "./trackDisplay";
import { TrackPreviewButton } from "./TrackRows";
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
  "time_signature_confidence",
  "tuning_confidence",
  "rhythm_level_confidence",
  "energy_score",
  "danceability_score",
  "valence_score",
  "acousticness_score",
  "mood_happy_score",
  "mood_aggressive_score",
  "mood_relaxed_score",
  "mood_sad_score",
  "aggression_forcefulness",
  "aggression_harshness",
  "aggression_tension",
  "aggression_rhythm",
  "vocal_probability",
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
  spectral_flatness_p10: (value) => value.toFixed(6),
  spectral_flatness_p90: fourDecimals,
  spectral_slope_db_per_octave_mean: (value) => `${value.toFixed(2)} dB/oct`,
  spectral_flux_mean: fourDecimals,
  spectral_flux_std: fourDecimals,
  mel_bands_floor_db: decibels,
  tuning_offset_cents: (value) => `${formatSignedNumber(value, 1)} cents`,
  loudness_short_term_max_db: lufs,
  sample_peak_dbfs: (value) => `${formatSignedNumber(value, 2)} dBFS`,
  crest_factor_db: decibels,
  crest_factor_frame_mean_db: decibels,
};

export const sonaraCoreFeatureGroups: CoreFeatureGroup[] = [
  {
    title: "Tempo",
    features: [
      feature("detected_bpm", "BPM", "Tempo in beats per minute, doubled or halved where needed to fit the library's tempo range."),
      feature("bpm_confidence", "BPM confidence", "How firmly the tempo is anchored in the audio: high on steady, percussive music, low on ambient or free-tempo material."),
      feature("bpm_candidates", "BPM candidates", "Ranked tempo candidates for the detected tempo."),
      feature("time_signature", "Time signature", "Meter: beats grouped in twos or fours (4/4) or in threes (3/4)."),
      feature("time_signature_confidence", "Time-signature confidence", "How clearly one of the two groupings wins; near 0 the track fits both equally."),
      feature("tempo_variability", "Tempo variability", "How much the tempo drifts from beat to beat, relative to its average; near 0% on a steady tempo."),
      feature("beat_grid_stability", "Beat-grid stability", "How evenly the beats are spaced; drum-machine music reads about 99%."),
      feature("beat_grid_offset_seconds", "Beat-grid offset", "Time of the first beat, where the beat grid starts."),
      feature("beat_count", "Beat count", "Number of beats tracked across the whole track."),
      feature("onset_density_per_second", "Onset density", "Note and drum attacks per second: how busy the track is."),
    ],
  },
  {
    title: "Rhythm",
    features: [
      feature("rhythm_level_double_ratio", "Eighth-note level", "How strongly the rhythm repeats every half beat, compared with every beat; 1 means equally strong."),
      feature("rhythm_level_one_and_half_ratio", "Triplet level", "How strongly the rhythm repeats every two thirds of a beat, as in triplets and shuffle, compared with every beat."),
      feature("rhythm_level_confidence", "Level evidence", "How regularly the rhythm repeats from one beat to the next, from 0 to 1."),
    ],
  },
  {
    title: "Tonal",
    features: [
      feature("detected_key_name", "Key", "Musical key that best matches the notes sounding across the track."),
      feature("detected_key_camelot", "Key camelot", "The same key as a Camelot wheel code, used by DJs for harmonic mixing."),
      feature("key_confidence", "Key confidence", "How far the best-matching key stands ahead of the runner-up, from 0 to 1."),
      feature("key_candidates", "Key candidates", "Ranked musical-key candidates."),
      feature("predominant_chord", "Predominant chord", "Chord heard most often in the track."),
      feature("chord_changes_per_second", "Chord changes", "Chord changes per second: the pace of the harmony."),
      feature("dissonance_score", "Dissonance", "Sensory roughness of tones sounding together: 0 smooth and consonant, 1 rough and dissonant."),
      feature("tuning_offset_cents", "Tuning offset", "Tuning of the recording relative to concert pitch (A4 = 440 Hz), in hundredths of a semitone; positive is sharp."),
      feature("tuning_confidence", "Tuning confidence", "How well the pitches of the track agree on a single tuning, from 0 to 1."),
    ],
  },
  {
    title: "Loudness",
    features: [
      feature("integrated_loudness_lufs", "Integrated loudness", "Perceived loudness of the whole track, in loudness units relative to full scale (ITU-R BS.1770-5, EBU R128)."),
      feature("loudness_short_term_max_db", "Short-term max", "Loudest 3-second stretch of the track (EBU Tech 3341)."),
      feature("max_momentary_loudness_lufs", "Momentary max", "Loudest 0.4-second moment of the track (EBU Tech 3341)."),
      feature("loudness_range_lu", "Loudness range", "Difference between the quiet and the loud parts of the track, in loudness units (EBU Tech 3342)."),
      feature("replay_gain_db", "ReplayGain", "Volume change that brings the track to the common reference loudness of -18 LUFS."),
      feature("true_peak_dbtp", "True peak", "Highest peak of the continuous waveform rebuilt from the samples; above 0 it can clip on playback (ITU-R BS.1770-5, Annex 2)."),
      feature("sample_peak_dbfs", "Sample peak", "Largest sample value across the channels, in decibels relative to full scale."),
      feature("dynamic_range_db", "Dynamic range", "Difference between the loudest and the quietest signal levels, with the extreme 5% at each end set aside."),
      feature("crest_factor_db", "Crest factor", "How far the highest peak stands above the average level; low values mean a dense, compressed sound."),
      feature("crest_factor_frame_mean_db", "Frame crest factor", "The same peak-to-average gap measured in short frames and averaged over the track."),
      feature("rms_mean", "RMS", "Average signal level (root mean square of the waveform); 1 is full scale."),
      feature("rms_max", "RMS max", "Level of the loudest short frame, on the same scale."),
    ],
  },
  {
    title: "Stereo",
    features: [
      feature("stereo_side_ratio", "Side share", "Share of the sound that differs between left and right: 0 mono, 0.5 independent channels, 1 opposite phase."),
      feature("stereo_side_ratio_low", "Side share below 150 Hz", "The same share for the bass below 150 Hz."),
      feature("stereo_correlation_mean", "L/R correlation", "Average similarity of the left and right channels: +1 identical, 0 independent, -1 opposite phase."),
      feature("stereo_correlation_p05", "L/R correlation p05", "Similarity of left and right in the widest moments of the track (5th percentile over time)."),
    ],
  },
  {
    title: "Structure",
    features: [
      feature("intro_end_seconds", "Intro end", "Where the main part begins, with kick and bass in full."),
      feature("outro_start_seconds", "Outro start", "Where the main part ends for good."),
      feature("leading_silence_seconds", "Leading silence", "Silence at the start of the file, before the audio begins."),
      feature("trailing_silence_seconds", "Trailing silence", "Silence at the end of the file, after the audio stops."),
      feature("energy_curve_min", "Energy-curve min", "Lowest intensity reached during the track, on the 0 to 1 energy scale."),
      feature("energy_curve_max", "Energy-curve max", "Highest intensity reached during the track, on the 0 to 1 energy scale."),
      feature("energy_curve_mean", "Energy-curve mean", "Average intensity across the track, on the 0 to 1 energy scale."),
      feature("energy_curve_stddev", "Energy-curve stddev", "How much the intensity varies across the track (standard deviation)."),
    ],
  },
  {
    title: "Spectral",
    features: [
      feature("spectral_centroid_hz", "Spectral centroid", "Center of mass of the spectrum: higher means a brighter sound."),
      feature("spectral_bandwidth_hz", "Spectral bandwidth", "How widely the frequencies spread around the centroid."),
      feature("spectral_rolloff_hz", "Spectral rolloff", "Frequency below which 85% of the spectral content lies."),
      feature("spectral_flatness", "Spectral flatness", "How noise-like the sound is: 0 for a pure tone, 1 for white noise."),
      feature("zero_crossing_rate", "Zero-crossing rate", "How often the waveform crosses zero, as a share of all samples; higher for noisy and bright sounds."),
      feature("hpss_percussive_ratio", "Percussive share", "Share of the energy in short, drum-like sounds as opposed to sustained tones."),
    ],
  },
  {
    title: "Shape",
    features: [
      feature("spectral_skewness_mean", "Skewness", "Asymmetry of the spectrum around its centroid: positive when the energy sits low with a tail toward the highs."),
      feature("spectral_kurtosis_excess_mean", "Kurtosis", "How peaked the spectrum is around its centroid: 0 matches a bell curve, higher is more peaked."),
      feature("spectral_slope_db_per_octave_mean", "Slope", "Tilt of the spectrum from bass to treble, per octave: about -3 for pink noise, 0 for white noise."),
      feature("spectral_decrease_mean", "Decrease", "Weight of the low frequencies in the spectrum: higher means a bass-heavier balance."),
    ],
  },
  {
    title: "Texture",
    features: [
      feature("spectral_flux_mean", "Flux", "Average change of the spectrum from one moment to the next, independent of loudness."),
      feature("spectral_flux_std", "Flux std", "How much that moment-to-moment change varies across the track (standard deviation)."),
      feature("spectral_crest_mean", "Crest", "How far the strongest frequency stands above the average of the spectrum; high for tonal sounds."),
      feature("spectral_entropy_mean", "Entropy", "How evenly the energy spreads across frequencies: 0 a single tone, 1 an even spread."),
      feature("spectral_irregularity_mean", "Irregularity", "How much adjacent spectral peaks differ in strength: low for smooth spectra, high for jagged ones."),
    ],
  },
  {
    title: "Statistics",
    features: [
      feature("rms_std", "RMS std", "How much the signal level varies across the track (standard deviation)."),
      feature("rms_delta_mean", "RMS delta", "Average change of the signal level from one moment to the next."),
      feature("rms_iqr", "RMS IQR", "Spread of the middle half of the signal-level values (interquartile range)."),
      feature("rms_p10", "RMS p10", "Level of the quiet passages: 10% of the track lies below it (10th percentile)."),
      feature("rms_p90", "RMS p90", "Level of the loud passages: 90% of the track lies below it (90th percentile)."),
      feature("zero_crossing_rate_std", "Zero-crossing std", "How much the zero-crossing rate varies across the track (standard deviation)."),
      feature("spectral_centroid_std", "Centroid std", "How much the brightness varies across the track (standard deviation of the spectral centroid)."),
      feature("spectral_centroid_delta_mean", "Centroid delta", "Average change of the brightness from one moment to the next."),
      feature("spectral_centroid_iqr", "Centroid IQR", "Spread of the middle half of the brightness values (interquartile range)."),
      feature("spectral_bandwidth_std", "Bandwidth std", "How much the frequency spread varies across the track (standard deviation)."),
      feature("spectral_bandwidth_delta_mean", "Bandwidth delta", "Average change of the frequency spread from one moment to the next."),
      feature("spectral_rolloff_std", "Rolloff std", "How much the rolloff frequency varies across the track (standard deviation)."),
      feature("spectral_rolloff_p10", "Rolloff p10", "Rolloff of the darkest moments: 10% of the track lies below it (10th percentile)."),
      feature("spectral_rolloff_p90", "Rolloff p90", "Rolloff of the brightest moments: 90% of the track lies below it (90th percentile)."),
      feature("spectral_flatness_std", "Flatness std", "How much the noisiness varies across the track (standard deviation of the spectral flatness)."),
      feature("spectral_flatness_iqr", "Flatness IQR", "Spread of the middle half of the noisiness values (interquartile range)."),
      feature("spectral_flatness_p10", "Flatness p10", "Noisiness of the most tonal moments: 10% of the track lies below it (10th percentile)."),
      feature("spectral_flatness_p90", "Flatness p90", "Noisiness of the noisiest moments: 90% of the track lies below it (90th percentile)."),
    ],
  },
  {
    title: "Timbral",
    features: [
      feature("vector_summaries", "Timbral vectors", "Stored short timbral feature vectors."),
      feature("mel_bands_floor_db", "Mel-band floor", "Lowest level a mel band can show for this track: 80 dB below its loudest point."),
    ],
  },
  {
    title: "Perceptual",
    features: [
      feature("energy_score", "Energy", "How intense the track feels: loud, bright, rhythmically busy music scores high."),
      feature("energy_level", "Energy level", "Overall intensity on a scale from 1 to 10, from the average of the energy curve."),
      feature("danceability_score", "Danceability", "How easy the track is to dance to: steady beats, a tempo near 120 beats per minute and a moderate pace of notes score high."),
      feature("valence_score", "Valence", "Musical positivity: a major key, a faster tempo and a brighter sound score high."),
      feature("acousticness_score", "Acousticness", "How acoustic rather than electronic the track sounds: tonal, mellow, sparse music scores high."),
    ],
  },
  {
    title: "Mood",
    features: [
      feature("mood_happy_score", "Happy", "Bright, upbeat feel: a major key, a lively tempo, a bright sound and danceability raise it."),
      feature("mood_aggressive_score", "Aggressive", "Intense, harsh feel: high energy, a dense rhythm, dissonance and a minor key raise it."),
      feature("mood_relaxed_score", "Relaxed", "Calm feel: low energy, a slow tempo, a sparse rhythm and even loudness raise it."),
      feature("mood_sad_score", "Sad", "Melancholic feel: a minor key, a slow tempo, a dark sound and low energy raise it."),
    ],
  },
  {
    title: "Aggression",
    features: [
      feature("aggression_forcefulness", "Forcefulness", "Sense of punch and pressure: a dense, compressed sound with frequent, strong attacks scores high."),
      feature("aggression_harshness", "Harshness", "Abrasive brightness: strong, noise-like energy above 4 kHz scores high."),
      feature("aggression_tension", "Tension", "Harmonic tension: the roughness of the most dissonant moments of the track."),
      feature("aggression_rhythm", "Rhythm", "Rhythmic drive: a busy, danceable, evenly spaced beat scores high."),
    ],
  },
  {
    title: "Vocalness",
    features: [
      feature("vocal_probability", "Vocalness (heuristic)", "How much voice-like sound fills the midrange where vocals sit: harsh vocals score highest, instrumentals lowest."),
    ],
  },
];

// Each is stored as one vector per statistic over the track's frames: mean, std and, for some, delta.
const timbralDescriptors: CoreFeature[] = [
  { key: "mfcc", label: "MFCC", description: "Mel-frequency cepstral coefficients: a compact description of the spectral envelope, the timbre of the track." },
  { key: "chroma", label: "Chroma", description: "Strength of each of the 12 pitch classes, from C to B, across all octaves." },
  { key: "spectral_contrast", label: "Spectral Contrast", description: "Gap between spectral peaks and valleys in 6 frequency bands, plus the overall level." },
  { key: "mel_bands", label: "Mel bands", description: "Level in frequency bands spaced the way the ear hears pitch (mel scale)." },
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
  pendingTrackId,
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
  pendingTrackId: number | null;
  onSeek: (seconds: number) => void;
}) {
  const [filePathCopied, setFilePathCopied] = useState(false);
  const [fileNameCopied, setFileNameCopied] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [featureModel, setFeatureModel] = useState<"sonara" | "sheetsage2">("sonara");
  const [featuresExpanded, setFeaturesExpanded] = useState(false);
  const view = metadataDialogModel(track, sonaraBpmRange);
  const sonaraFeatureCount = view.coreGroups.reduce((total, group) => total + group.features.length, 0);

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
        aria-label="Track tags and analysis"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="metadata-dialog-title">
          <h2 className="metadata-track-title">
            <span>{displayTrack(track)}</span>
            <TrackPreviewButton className="metadata-preview-button" size={16} track={track}
              playingTrackId={playingTrackId} pendingTrackId={pendingTrackId} onPreview={onPreview} />
            <button
              className="icon-button intent-remove metadata-delete-button"
              title="Delete from the database"
              aria-label={`Delete ${displayTrack(track)} from the database`}
              onClick={() => onDelete(track)}
              type="button"
            >
              <Trash2 size={16} />
            </button>
          </h2>
          <div className="metadata-dialog-close-actions">
            <button
              className="icon-button close-metadata-dialog-button"
              title="Close"
              aria-label="Close"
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
              <div className="feature-badges" role="group" aria-label="Analysis model">
                {(["sonara", "sheetsage2"] as const).map(model => <button
                  type="button" className="feature-badge" key={model}
                  aria-pressed={featureModel === model} aria-controls="metadata-features-content"
                  onClick={() => setFeatureModel(model)}
                >{model === "sonara" ? "SONARA" : "SheetSage2"}</button>)}
              </div>
              <button type="button" className="icon-button feature-expand-button" aria-expanded={featuresExpanded}
                title={featuresExpanded ? "Collapse" : "Expand"}
                aria-label={featuresExpanded ? "Collapse" : "Expand"}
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
            <span className="metadata-empty-state">SONARA data has not been calculated yet</span>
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
            <span className="metadata-empty-state">Classifier scores have not been calculated yet</span>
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
            <span className="metadata-empty-state">SONARA features have not been calculated yet</span>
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
            <span className="metadata-empty-state">Embedding analyses have not been calculated yet</span>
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
              <span className="metadata-empty-state">Classifier analyses have not been calculated yet</span>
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
    // Lossy formats such as MP3 have no bit depth, so there is nothing to show.
    ...(track.file.bit_depth == null
      ? []
      : [["Bit Depth", `${track.file.bit_depth}-bit`] as MetadataEntry]),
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
    if (key === "beat_count") return formatInteger(value);
    if (twoDecimalSonaraScoreKeys.has(key)) return value.toFixed(2);
    if (key === "onset_density_per_second" || key === "chord_changes_per_second") {
      return `${value.toFixed(2)}/s`;
    }
    if (key === "tempo_variability") return formatSmallPercentage(value);
    if (key === "beat_grid_offset_seconds") return formatShortDuration(value);
    if (key === "beat_grid_stability") return `${(value * 100).toFixed(1)}%`;
    if (key === "energy_level") return `${formatInteger(value)}/10`;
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
      ? ` (${candidate.score.toFixed(2)})`
      : "";
    return `#${rank} ${bpm}${score}`;
  }).join(" | ");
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
  const dimensions = new Map(value.map((summary) => [summary.vector_type, summary.dim]));
  return timbralDescriptors.flatMap(({ key, label, description }) => {
    const stored = ([["mean", "mean"], ["std", "std"], ["delta_mean", "delta"]] as const)
      .filter(([suffix]) => dimensions.has(`${key}_${suffix}`));
    if (!stored.length) return [];
    return [{
      key: `timbral-${key}`,
      label,
      description,
      value: `[${dimensions.get(`${key}_${stored[0][0]}`)}] values · (${stored.map(([, name]) => name).join(", ")})`,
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
