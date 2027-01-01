import type {
  AudioDedupDeleteRequest,
  AudioDedupDeletionMode,
  AudioDedupFile,
  AudioDedupGroup,
  AudioDedupJobStatus,
  AudioDedupReportSummary,
  AudioDedupSearchMode
} from "./api";

/**
 * The phrase the delete endpoint requires in its body.
 *
 * The reviewer confirms in a dialog, so this is the client speaking the
 * word the API demands rather than something anyone types: the phrase keeps
 * a stray POST from deleting audio.
 */
export const applyDeleteConfirmation = "APPLY DELETE";

/** Selected files to delete, keyed by group so an off-page choice survives paging. */
export type DedupSelection = Record<number, number[]>;

/**
 * The report to review after a listing refresh.
 *
 * A report is a file on disk that the reviewer can delete between two visits to
 * the dialog, so the report already chosen may no longer exist. It is kept only
 * while the listing still holds it; otherwise the review moves to the newest
 * report, or to none at all when nothing is left to review.
 */
export function reconcileReportId(
  reports: AudioDedupReportSummary[],
  current: string | null
): string | null {
  if (current && reports.some((report) => report.report_id === current)) return current;
  return reports[0]?.report_id ?? null;
}

/**
 * Lines that state nothing about the copy they sit under.
 *
 * The keeper ranking line only repeats that the keeper is the keeper. Reports
 * written before it was dropped still carry it, so it is filtered here too.
 */
const emptyReasonPatterns = [
  /^highest keeper ranking inside this duplicate group$/i,
  // The fingerprint score is stated once for the group, above both copies.
  /^SONARA fingerprint-only candidate/i
];

function isEmptyReason(reason: string) {
  return emptyReasonPatterns.some((pattern) => pattern.test(reason));
}

/**
 * Screen wording for the report sentences that read badly as written.
 *
 * The report states its reasons in English, so every other sentence is shown as
 * it stands, only capitalised.
 */
const reasonWording: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
  [
    // The key behind this line is the transcode flag, not the band: it wins when
    // this copy is unflagged and every other one is flagged. The kept copy can
    // still end at a 320-class wall, so the wording claims no full band.
    /^Full-band spectrum in group$/i,
    () => "Not flagged as fake bitrate, unlike the other copies"
  ],
  [/^Lossless in group$/i, () => "The only lossless copy"],
  [
    /^Best or tied-best size-per-second quality proxy: ([\d.]+)$/i,
    (m) => `Best size-to-duration ratio in group: ≈${Math.round((Number(m[1]) * 8) / 1000)} kbps`
  ],
  [
    /^candidate spectrum looks transcoded \((.+)\)$/i,
    (m) => `The copy’s spectrum looks transcoded (${spectralNoteText(m[1])})`
  ],
  [
    /^candidate spectrum looks transcoded \((.+)\); the keeper holds the wider band$/i,
    (m) =>
      `The copy’s spectrum looks transcoded (${spectralNoteText(m[1])}); the keeper has the wider band`
  ]
];

export function reasonText(reason: string) {
  for (const [pattern, render] of reasonWording) {
    const match = reason.match(pattern);
    if (match) return render(match);
  }
  return reason.charAt(0).toUpperCase() + reason.slice(1);
}

/**
 * What the fingerprints say about the group as a whole.
 *
 * The score compares the two copies, so it belongs between them rather than
 * inside one card, where it read as a fact about that copy alone.
 */
export function groupFingerprintLine(group: AudioDedupGroup): string | null {
  const fingerprint = group.fingerprint_similarity;
  if (fingerprint === null) return null;
  // A clamped score reaches 1 only on an identical fingerprint, which is the
  // one verdict the tool can state outright instead of hedging.
  if (fingerprint >= 1) return `Fingerprints match completely (${formatSimilarity(fingerprint)}).`;
  return fingerprint >= 0.9
    ? `Fingerprints match almost completely (${formatSimilarity(fingerprint)}).`
    : `Fingerprints match only partly (${formatSimilarity(fingerprint)})`
      + ", as with a vinyl rip against a digital copy, or a remaster.";
}

function normalizeReason(reason: string) {
  // The keeper's `why_keep` lines end in a period and the review lines do not,
  // and they are the same sentences to whoever reads them.
  return reason.replace(/\.$/, "").trim();
}

/**
 * The report's own wording about this copy, deduplicated.
 *
 * The keeper carries its `why_keep` lines and a duplicate carries the reasons
 * the group still needs a look, so the two lists are read together. What the
 * group already states is dropped: the report repeats a quality-comparison note
 * on every copy it applies to, and printing it once per card buried the lines
 * that are about that copy alone.
 */
export function copyDetailReasons(file: AudioDedupFile, groupReasons: string[] = []): string[] {
  const seen = new Set(groupReasons.map((reason) => normalizeReason(reason).toLowerCase()));
  const reasons: string[] = [];
  for (const raw of [...file.reasons, ...file.review_reasons]) {
    const reason = normalizeReason(raw);
    if (!reason || isEmptyReason(reason)) continue;
    const key = reason.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    reasons.push(reasonText(reason));
  }
  return reasons;
}

/** The group-wide notes: what to look at before marking anything inside it. */
export function groupReviewReasons(group: AudioDedupGroup): string[] {
  return group.review_reasons
    .map(normalizeReason)
    .filter((reason) => reason && !isEmptyReason(reason))
    .map(reasonText);
}

export function selectedTrackIds(selection: DedupSelection, groupId: number): number[] {
  return selection[groupId] ?? [];
}

export function setGroupSelection(
  selection: DedupSelection,
  groupId: number,
  trackIds: number[]
): DedupSelection {
  const next = { ...selection };
  if (trackIds.length === 0) delete next[groupId];
  else next[groupId] = [...new Set(trackIds)].sort((left, right) => left - right);
  return next;
}

export function toggleFileSelection(
  selection: DedupSelection,
  groupId: number,
  trackId: number
): DedupSelection {
  const current = selectedTrackIds(selection, groupId);
  const next = current.includes(trackId)
    ? current.filter((item) => item !== trackId)
    : [...current, trackId];
  return setGroupSelection(selection, groupId, next);
}

/**
 * Whether the page-wide and group-wide buttons may mark this copy.
 *
 * A stale row no longer describes its file, and a copy that does not match the
 * keeper may be another recording. Both are left to the reviewer's own tick.
 */
function bulkMarkable(file: AudioDedupFile) {
  return !file.stale && file.matches_keeper;
}

export function invertPageSelection(
  groups: AudioDedupGroup[],
  selection: DedupSelection
): DedupSelection {
  let next = selection;
  for (const group of groups) {
    const selected = new Set(selectedTrackIds(next, group.group_id));
    for (const file of group.files) {
      if (selected.has(file.track_id)) selected.delete(file.track_id);
      else if (bulkMarkable(file)) selected.add(file.track_id);
    }
    next = setGroupSelection(next, group.group_id, [...selected]);
  }
  return next;
}

export function selectFolderOnPage(
  groups: AudioDedupGroup[],
  selection: DedupSelection,
  path: string
): DedupSelection {
  const pathFilter = path.trim().replace(/\\/g, "/").toLowerCase();
  if (!pathFilter) return selection;
  let next = selection;
  for (const group of groups) {
    const matches = group.files
      .filter((file) => bulkMarkable(file) && file.path.replace(/\\/g, "/").toLowerCase().includes(pathFilter))
      .map((file) => file.track_id);
    if (matches.length > 0) {
      next = setGroupSelection(next, group.group_id, [
        ...selectedTrackIds(next, group.group_id),
        ...matches
      ]);
    }
  }
  return next;
}

export function selectionGroupCount(selection: DedupSelection) {
  return Object.keys(selection).length;
}

/**
 * Whether a group keeps at least one copy under this selection.
 *
 * The server decides for real, including whether the surviving file is still on
 * disk. This mirrors the rule so an impossible choice is refused while the
 * reviewer is still making it. The filter keeps whole groups, so the screen
 * always holds every copy that is at stake.
 */
export function groupSurvivesSelection(group: AudioDedupGroup, trackIds: number[]) {
  return group.files.some((file) => !trackIds.includes(file.track_id));
}

/** The tool's own recommendation: keep the suggested keeper, drop the copies that match it. */
export function suggestedGroupSelection(group: AudioDedupGroup): number[] {
  return group.files
    .filter((file) => bulkMarkable(file) && file.role === "duplicate")
    .map((file) => file.track_id);
}

export function selectionSummary(groups: AudioDedupGroup[], selection: DedupSelection) {
  const byId = new Map<number, AudioDedupFile>();
  for (const group of groups) for (const file of group.files) byId.set(file.track_id, file);
  let files = 0;
  let filesOnPage = 0;
  let bytes = 0;
  for (const ids of Object.values(selection)) {
    for (const trackId of ids) {
      files += 1;
      const file = byId.get(trackId);
      if (file) {
        filesOnPage += 1;
        bytes += file.size;
      }
    }
  }
  return { files, filesOnPage, bytes, groups: selectionGroupCount(selection) };
}

export function buildDeleteRequest(
  groups: AudioDedupGroup[],
  selection: DedupSelection,
  deletionMode: AudioDedupDeletionMode,
  // The filter the review was reading under, carried so the server can refuse a
  // copy that was never on screen.
  pathFilter: string
): { ok: true; payload: AudioDedupDeleteRequest } | { ok: false; error: string } {
  const selections = Object.entries(selection)
    .map(([groupId, trackIds]) => ({ group_id: Number(groupId), track_ids: trackIds }))
    .filter((entry) => entry.track_ids.length > 0)
    .sort((left, right) => left.group_id - right.group_id);
  if (selections.length === 0) return { ok: false, error: "No files are selected" };
  const loaded = new Map(groups.map((group) => [group.group_id, group]));
  for (const entry of selections) {
    const group = loaded.get(entry.group_id);
    if (group && !groupSurvivesSelection(group, entry.track_ids)) {
      return {
        ok: false,
        error: `Group ${entry.group_id}: you cannot delete every copy, keep at least one`
      };
    }
  }
  return {
    ok: true,
    payload: {
      selections,
      path_filter: pathFilter,
      deletion_mode: deletionMode,
      confirmation: applyDeleteConfirmation
    }
  };
}

/** The English count form for a number: 1 copy, 2 copies. */
export function plural(count: number, one: string, many: string) {
  return count === 1 ? one : many;
}

/** "copy / copies", the form every count line uses. */
export function copiesWord(count: number) {
  return plural(count, "copy", "copies");
}

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function formatSeconds(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "—";
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * The fingerprint band behind the chosen confidence level.
 *
 * Where confidence is read from the fingerprint, a level is a band of that
 * score, so the field shows the band rather than a number that looks like a
 * filter the reviewer set. Reports whose confidence comes from the weighted
 * score carry no bands, and there the field only states the report's own floor.
 */
export function fingerprintBandText(
  confidence: string,
  report: AudioDedupReportSummary | null
): string {
  // A report written before a field existed, or served by a backend that does
  // not send it yet, arrives with it missing rather than null.
  const floor = report?.fingerprint_min_similarity ?? null;
  const high = report?.fingerprint_confidence_high ?? null;
  const medium = report?.fingerprint_confidence_medium ?? null;
  if (floor === null) return "—";
  if (high === null || medium === null) return `≥ ${formatBand(floor)}`;
  if (confidence === "high") return `${formatBand(high)} – 1.00`;
  if (confidence === "medium") return `${formatBand(medium)} – ${formatBand(high)}`;
  if (confidence === "review") return `${formatBand(floor)} – ${formatBand(medium)}`;
  return `${formatBand(floor)} – 1.00`;
}

function formatBand(score: number) {
  return score.toFixed(2);
}

export function formatSimilarity(score: number | null) {
  if (score === null || !Number.isFinite(score)) return "—";
  const rounded = score.toFixed(3);
  // 1.000 has to mean 1: rounding 0.9999 up to it hides the one difference that
  // separates an identical fingerprint from a very close one.
  if (rounded === "1.000" && score < 1) return (Math.floor(score * 1000) / 1000).toFixed(3);
  return rounded;
}

export function formatCutoff(hz: number | null) {
  if (hz === null || !Number.isFinite(hz)) return "—";
  return `${(hz / 1000).toFixed(1)} kHz`;
}

/**
 * The bitrate the file declares.
 *
 * Reports written before the stored bitrate was recorded fall back to size over
 * duration, marked approximate: that average also counts container overhead and,
 * for a variable-bitrate file, is not what the encoder was asked for.
 */
export function fileBitrateLabel(file: AudioDedupFile) {
  if (file.bit_rate_bps !== null && file.bit_rate_bps > 0) {
    return `${Math.round(file.bit_rate_bps / 1000)} kbps`;
  }
  if (file.size_per_second !== null && file.size_per_second > 0) {
    return `≈${Math.round((file.size_per_second * 8) / 1000)} kbps`;
  }
  return null;
}

/** Sample rate and bit depth: what resolution means for a scanned file. */
function sampleRateLabel(hertz: number | null) {
  if (hertz === null || !Number.isFinite(hertz) || hertz <= 0) return null;
  return `${hertz.toLocaleString("en-US")} Hz`;
}

/**
 * A historical source-rate estimate, not a measured fact about the file.
 *
 * A report written before this measurement existed carries no such key at all,
 * so the value arrives as undefined rather than null and a `!== null` test lets
 * it through. Every reader goes through this one check.
 */
function reportedSourceRateHz(file: AudioDedupFile): number | null {
  const source = file.effective_source_rate_hz;
  return typeof source === "number" && Number.isFinite(source) && source > 0 ? source : null;
}

function bitDepthLabel(bits: number | null) {
  if (bits === null || !Number.isFinite(bits) || bits <= 0) return null;
  return `${bits}-bit`;
}

/**
 * The technical line of one copy: format, stream, resolution, size, length.
 *
 * Every token is a fact the library scanned from the file, printed in the units
 * the track metadata dialog uses, so one file reads the same way in both
 * places. Bitrate and resolution stand side by side on purpose: between two
 * lossless copies the bitrate measures packing rather than quality, and a FLAC
 * at 900 kbps next to the WAV it came from at 1411 kbps carries the same
 * 44,100 Hz / 16-bit samples.
 */
export type DedupSpecCell = { key: string; label: string; text: string };

export function fileSpecCells(file: AudioDedupFile): DedupSpecCell[] {
  // Reserve the depth column even for lossy files so size and duration line up.
  return [
    { key: "format", label: "Format", text: file.audio_format || "—" },
    { key: "bitrate", label: "Bitrate", text: fileBitrateLabel(file) ?? "—" },
    { key: "sample_rate", label: "Sample rate", text: sampleRateLabel(file.sample_rate_hz) ?? "—" },
    { key: "bit_depth", label: "Bit depth", text: bitDepthLabel(file.bit_depth) ?? "—" },
    { key: "size", label: "Size", text: formatBytes(file.size) },
    { key: "duration", label: "Duration", text: formatSeconds(file.duration) }
  ];
}

/**
 * The spec keys that actually separate the copies on screen.
 *
 * Two copies of one recording agree on most of this line, and reading six
 * identical tokens twice to find the one that differs is the work the review
 * should not ask for. The cards keep the tokens in the same order and lift only
 * the ones that disagree.
 */
export function differingSpecKeys(files: AudioDedupFile[]): Set<string> {
  const differing = new Set<string>();
  if (files.length < 2) return differing;
  const byKey = new Map<string, string[]>();
  for (const file of files) {
    for (const cell of fileSpecCells(file)) {
      const seen = byKey.get(cell.key) ?? [];
      seen.push(cell.text);
      byKey.set(cell.key, seen);
    }
  }
  for (const [key, values] of byKey) {
    if (new Set(values).size > 1) differing.add(key);
  }
  return differing;
}

/** The folder holding a copy: the file name is already the card's heading. */
export function copyDirectory(path: string) {
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return separator > 0 ? path.slice(0, separator) : path;
}

/**
 * The stages a run walks, in order, grouped by the steps the engine reports.
 *
 * Each step counts from zero, so the bar only ever shows the step in flight and
 * says nothing about how much of the run is left. The stage position is what
 * answers that, and it is read from the run's own mode and spectral choice
 * rather than guessed: the two modes retrieve pairs differently, and the
 * spectral pass runs only when it was asked for.
 */
const scanModeStages: Record<AudioDedupSearchMode, readonly (readonly string[])[]> = {
  fingerprint_scan: [
    ["Reading database", "Loading scoped tracks"],
    ["Matching SONARA fingerprints"],
    ["Building duplicate groups", "No fingerprint duplicates"]
  ],
  fingerprint_lsh: [
    ["Reading database", "Loading scoped tracks"],
    ["Loading saved SONARA fingerprint sketches"],
    ["Verifying SONARA fingerprint candidates"],
    ["Searching duplicate pairs", "No fingerprint duplicates"]
  ]
};

const spectralStageSteps = ["Analyzing spectra of duplicate-group files"];
const reportStageSteps = ["Writing reports", "Reports written"];

/** Which stage of how many the reported step belongs to, or nothing if unknown. */
export function scanStagePosition(
  job: AudioDedupJobStatus
): { index: number; total: number } | null {
  if (!job.current_step) return null;
  const stages = [
    ...scanModeStages[job.search_mode],
    ...(job.detect_fake_bitrate ? [spectralStageSteps] : []),
    reportStageSteps
  ];
  // The one step that carries its own number belongs to the stage that loaded them.
  const step = /^Loaded \d+ scoped tracks$/.test(job.current_step)
    ? "Loading scoped tracks"
    : job.current_step;
  const index = stages.findIndex((steps) => steps.includes(step));
  return index < 0 ? null : { index: index + 1, total: stages.length };
}

/** Clearer wording for the engine's reasons why a reported copy no longer matches. */
const staleReasonWording: Record<string, string> = {
  "report identity is stale": "the track’s identity changed after the report",
  "report file facts are missing": "the report has no facts about this file",
  "report file facts are stale": "the file changed after the report"
};

export function staleReasonLabel(reason: string) {
  return staleReasonWording[reason] ?? reason;
}

/** The copy that survives leads the group, whatever order the report kept. */
export function orderedGroupFiles(files: AudioDedupFile[]) {
  return [...files].sort((left, right) => {
    if (left.role === right.role) return left.track_id - right.track_id;
    return left.role === "keeper" ? -1 : 1;
  });
}

/** What this group's current marks amount to: what goes, what is left. */
export function groupSelectionOutcome(group: AudioDedupGroup, trackIds: number[]) {
  const marked = group.files.filter((file) => trackIds.includes(file.track_id)).length;
  return { marked, surviving: group.files.length - marked };
}

/**
 * The loudness and tag facts, shown under the technical line.
 *
 * Dynamic range, loudness range and true peak decide the keeper below the
 * declared facts, so the card states them: a reason nobody can check against
 * the copy in front of them is not evidence.
 */
export function fileQualityLine(file: AudioDedupFile) {
  const parts: string[] = [];
  if (file.dynamic_range_db !== null) parts.push(`DR ${file.dynamic_range_db.toFixed(1)} dB`);
  if (file.loudness_range_lu !== null) parts.push(`LRA ${file.loudness_range_lu.toFixed(1)} LU`);
  if (file.true_peak_dbtp !== null) parts.push(`TP ${file.true_peak_dbtp.toFixed(1)} dBTP`);
  if (file.metadata_completeness !== null) parts.push(`tags ${file.metadata_completeness}`);
  if (file.bpm !== null) parts.push(`${Math.round(file.bpm)} BPM`);
  if (file.musical_key) parts.push(file.musical_key);
  return parts.join(" · ");
}

/** Clearer wording for the detector's reasons why a copy has no measurement. */
const spectralSkipWording: Record<string, string> = {
  "reference band missing": "no 1–8 kHz reference band",
  "no band above floor": "signal below the threshold"
};

/** The detector's bitrate class as the screen prints it: "~160 kbps", "≤112 kbps". */
function bitrateClassText(label: string) {
  return label.replace("<=", "≤");
}

/**
 * The detector's English note as the short phrase the screen carries.
 *
 * It words the reason a copy went unmeasured and the note a candidate's review
 * reason quotes; the chip states the copy's cutoff itself, so the frequency
 * inside the note is not repeated. The declared-bitrate clause exists only on a
 * lossy copy and can follow any of the three shapes, so it is split off first.
 * An unrecognised note passes through untouched, as a review reason does.
 *
 * The class is worded as the encoder whose wall it resembles, never as a bare
 * bitrate: the card prints the file's own bitrate beside the chip, and
 * "~320 kbps" next to a WAV's 1411 kbps read as a contradiction.
 */
export function spectralNoteText(note: string) {
  const skipped = spectralSkipWording[note];
  if (skipped) return skipped;
  const declared = note.match(/^(.*), (matches|below) declared (\d+) kbps$/i);
  const shape = declared ? declared[1] : note;
  const matches = declared !== null && declared[2].toLowerCase() === "matches";
  let relation = "";
  if (declared) {
    relation = matches
      ? `matches the declared ${declared[3]} kbps`
      : `below the declared ${declared[3]} kbps`;
  }
  const wall = shape.match(/^brickwall at [\d.]+ kHz(?: \((.+) class\))?$/i);
  // A lossy copy walled where its own bitrate puts the wall is the encoder at
  // work, so the match is the whole statement.
  if (wall && matches) return relation;
  let base: string | null = null;
  if (/^full band$/i.test(shape)) base = "full band";
  else if (/^rolls off near [\d.]+ kHz$/i.test(shape)) base = "gradual roll-off";
  else if (wall) base = wall[1] ? `wall like MP3 ${bitrateClassText(wall[1])}` : "wall";
  if (base === null) return note;
  return relation ? `${base}, ${relation}` : base;
}

/** The widest measured band among a group's copies, which the others are read against. */
export function groupBestCutoff(files: AudioDedupFile[]): number | null {
  let best: number | null = null;
  for (const file of files) {
    const cutoff = file.spectral_cutoff_hz;
    if (cutoff !== null && (best === null || cutoff > best)) best = cutoff;
  }
  return best;
}

/** Two cutoffs closer than this are one band measured twice, not a narrower copy. */
const SPECTRAL_SHORTFALL_MIN_HZ = 100;

/**
 * The cutoff the reviewer allows, the same level as the "allow cutoffs above"
 * setting of the checker they calibrate against. A wall at or above it is an
 * ordinary master or an honest 320 kbps source, which the spectrum cannot tell
 * apart, so the chip says nothing about bitrate there. Naming "~320 kbps" on a
 * 1411 kbps WAV with a 20.2 kHz cutoff read as an accusation the tool cannot make.
 */
const SPECTRAL_ALLOWED_CUTOFF_HZ = 19_600;

export type DedupSpectralBadge = {
  text: string;
  tone: "warn" | "ok" | "muted";
  /** Which explanation the chip's tooltip carries; absent where the text needs none. */
  kind?: "recompressed" | "transcoded" | "wall" | "clean" | "upsampled";
};

/**
 * The spectral verdict, which is the fake-bitrate evidence.
 *
 * Every chip reads the same way: what the spectrum means in plain words, then
 * how high the audio reaches. A bare cutoff, or the shape of its roll-off, told
 * the reviewer nothing, so the meaning leads and the number backs it. A flagged
 * copy names which fake it is and the bitrate its band gives away, a lossy copy
 * that keeps its promise says so, and a copy the detector has nothing against is
 * simply in order unless it carries less band than the group's widest copy,
 * because the copies are one recording and that gap is the comparison itself.
 */
export function fileSpectralBadge(
  file: AudioDedupFile,
  bestCutoffHz: number | null = null
): DedupSpectralBadge {
  const note = file.spectral_note ?? "";
  if (file.spectral_cutoff_hz === null) {
    return { text: note ? spectralNoteText(note) : "spectrum not checked", tone: "muted" };
  }
  const band = `up to ${formatCutoff(file.spectral_cutoff_hz)}`;
  // Older saved reports carry a source-rate inference. Keep it visibly uncertain
  // and never substitute it for the file's sample rate.
  const sourceRateHz = reportedSourceRateHz(file);
  if (sourceRateHz !== null) {
    return {
      text: `possible upsampling · ${band}`,
      tone: "warn",
      kind: "upsampled"
    };
  }
  const sourceClass = note.match(/\((.+) class\)/i);
  const source = sourceClass ? bitrateClassText(sourceClass[1]) : null;
  if (file.suspected_transcode) {
    // Only a lossy copy is judged against its declared bitrate, so that clause
    // tells a re-encode at a higher rate from lossy audio in a lossless container.
    const recompressed = /below declared/i.test(note);
    return {
      text: `${recompressed ? "possibly re-encoded" : "looks transcoded"}${source ? ` (${source})` : ""} · ${band}`,
      tone: "warn",
      kind: recompressed ? "recompressed" : "transcoded"
    };
  }
  // A lossy copy walled where its own bitrate puts the wall is the encoder at
  // work, and its gap to a lossless copy is expected, so the match is all it says.
  const matching = note.match(/matches declared (\d+) kbps/i);
  if (matching) return { text: `band matches ${matching[1]} kbps · ${band}`, tone: "ok" };
  if (/codec quality class unknown/i.test(note)) {
    return { text: `compression type unknown · ${band}`, tone: "muted" };
  }
  if (file.suspected_transcode === null) {
    return { text: `re-encoding could not be assessed · ${band}`, tone: "muted" };
  }
  if (/^brickwall /i.test(note) && file.spectral_cutoff_hz < SPECTRAL_ALLOWED_CUTOFF_HZ) {
    return { text: `looks like MP3${source ? ` ${source}` : ""} · ${band}`, tone: "ok", kind: "wall" };
  }
  const shortfall = bestCutoffHz === null ? 0 : bestCutoffHz - file.spectral_cutoff_hz;
  if (shortfall >= SPECTRAL_SHORTFALL_MIN_HZ) {
    return { text: `−${formatCutoff(shortfall)} vs the best copy · ${band}`, tone: "ok" };
  }
  return { text: `normal · ${band}`, tone: "ok", kind: "clean" };
}

export const dedupConfidenceOptions = ["high", "medium", "review"] as const;

export function confidenceLabel(confidence: string) {
  if (confidence === "high") return "High";
  if (confidence === "medium") return "Medium";
  if (confidence === "review") return "Manual";
  return confidence || "—";
}
