import { AlertTriangle, Check, Copy, Crown, Fingerprint, FolderOpen, Square, SquareCheck } from "lucide-react";
import { TrackPreviewButton } from "./TrackRows";
import { useState } from "react";
import type { AudioDedupFile, AudioDedupGroup } from "./api";
import { api } from "./apiClient";
import { copyTextToClipboard } from "./clipboard";
import { helpText } from "./helpText";
import {
  confidenceLabel,
  copiesWord,
  copyDetailReasons,
  copyDirectory,
  differingSpecKeys,
  fileQualityLine,
  fileSpecCells,
  fileSpectralBadge,
  formatSimilarity,
  groupBestCutoff,
  groupFingerprintLine,
  groupReviewReasons,
  groupSelectionOutcome,
  groupSurvivesSelection,
  orderedGroupFiles,
  staleReasonLabel,
  suggestedGroupSelection
} from "./audioDedupView";

/** What the spectral chip's wording means, for the readings that need saying. */
const spectralHints = {
  clean: helpText.audioDedupSpectralClean,
  recompressed: helpText.audioDedupSpectralRecompressed,
  transcoded: helpText.audioDedupSpectralTranscoded,
  wall: helpText.audioDedupSpectralWall,
  upsampled: helpText.audioDedupSpectralUpsampled
};

function FileCard({
  file,
  groupReasons,
  differingSpecs,
  bestCutoffHz,
  selected,
  playingTrackId,
  pendingTrackId,
  onToggle,
  onPreview
}: {
  file: AudioDedupFile;
  groupReasons: string[];
  differingSpecs: Set<string>;
  bestCutoffHz: number | null;
  selected: boolean;
  playingTrackId: number | null;
  pendingTrackId: number | null;
  onToggle: () => void;
  onPreview: (file: AudioDedupFile) => void;
}) {
  const [fileNameCopied, setFileNameCopied] = useState(false);
  const [filePathCopied, setFilePathCopied] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const details = copyDetailReasons(file, groupReasons);
  const spectral = fileSpectralBadge(file, bestCutoffHz);
  const quality = fileQualityLine(file);
  const artistTitle = [file.artist, file.title].filter(Boolean).join(" — ");
  const isKeeper = file.role === "keeper";
  const className = [
    "dedup-copy",
    isKeeper ? "dedup-copy-keeper" : "",
    selected ? "dedup-copy-doomed" : "",
    file.stale ? "dedup-copy-stale" : ""
  ]
    .filter(Boolean)
    .join(" ");

  async function copyFileName() {
    const copied = await copyTextToClipboard(file.file_name);
    if (!copied) return;
    setFileNameCopied(true);
    window.setTimeout(() => setFileNameCopied(false), 1400);
  }

  async function copyFilePath() {
    const copied = await copyTextToClipboard(file.path);
    if (!copied) return;
    setFilePathCopied(true);
    window.setTimeout(() => setFilePathCopied(false), 1400);
  }

  async function revealFileLocation() {
    try {
      await api.revealTrackFile(file.track_id);
      setRevealError(null);
    } catch {
      setRevealError("Could not open the containing folder");
    }
  }

  return (
    <article className={className} aria-label={file.file_name}>
      <header className="dedup-copy-head">
        <TrackPreviewButton className="dedup-play-button" track={file}
          disabledReason={file.playable ? undefined : "The file cannot be played"}
          playingTrackId={playingTrackId} pendingTrackId={pendingTrackId} onPreview={onPreview} />
        <div className="dedup-copy-identity">
          <div className="dedup-copy-file-row">
            <span className="dedup-copy-name" title={file.file_name}>
              {file.file_name}
            </span>
            <button
              className="icon-button metadata-copy-value-button"
              title={fileNameCopied ? "Copied" : "Copy file name"}
              aria-label={`Copy file name: ${file.file_name}`}
              onClick={() => void copyFileName()}
              type="button"
            >
              {fileNameCopied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          {artistTitle && <span className="dedup-copy-artist" title={artistTitle}>{artistTitle}</span>}
        </div>
        <button
          className="dedup-copy-action"
          type="button"
          aria-pressed={selected}
          aria-label={`Mark for deletion: ${file.path}`}
          disabled={file.stale && !selected}
          title={selected ? "Unmark this copy" : "Mark this copy for deletion"}
          onClick={onToggle}
        >
          {selected ? <SquareCheck size={16} /> : <Square size={16} />}
          {selected ? "Marked" : "Mark"}
        </button>
      </header>

      <div className="dedup-copy-file-row">
        <p className="dedup-copy-path" title={file.path}>
          {copyDirectory(file.path)}
        </p>
        <button
          className="icon-button metadata-copy-value-button"
          title={filePathCopied ? "Copied" : "Copy file path"}
          aria-label={`Copy file path: ${file.path}`}
          onClick={() => void copyFilePath()}
          type="button"
        >
          {filePathCopied ? <Check size={14} /> : <Copy size={14} />}
        </button>
        <button
          className="icon-button metadata-copy-value-button"
          title={revealError ?? "Open containing folder"}
          aria-label={`Open containing folder: ${file.path}`}
          disabled={!file.playable || file.stale_reason === "report identity is stale"}
          onClick={() => void revealFileLocation()}
          type="button"
        >
          <FolderOpen size={14} />
        </button>
      </div>

      <dl className="dedup-copy-specs">
        {fileSpecCells(file).map((cell) => (
          <div className={differingSpecs.has(cell.key) ? "differs" : undefined} key={cell.key}>
            <dt>{cell.label}</dt>
            <dd>{cell.text}</dd>
          </div>
        ))}
      </dl>
      {quality ? <span className="dedup-spec-muted">{quality}</span> : null}

      <div className="dedup-evidence">
        {isKeeper && !file.stale && (
          <span className="dedup-role" title="The report recommends keeping this copy">
            <Crown size={13} /> Suggested to keep
          </span>
        )}
        <span
          className={`dedup-spectral dedup-spectral-${spectral.tone}`}
          title={spectral.kind ? spectralHints[spectral.kind] : undefined}
        >
          {spectral.tone === "warn" ? <AlertTriangle size={12} /> : null}
          {spectral.text}
        </span>
      </div>

      {file.stale ? (
        <p className="dedup-copy-stale-note">
          <AlertTriangle size={12} />
          Report out of date{file.stale_reason ? ` · ${staleReasonLabel(file.stale_reason)}` : ""}
        </p>
      ) : null}

      {details.length > 0 ? (
        <ul className="dedup-copy-details">
          {details.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

export function AudioDedupGroupCard({
  group,
  selectedTrackIds,
  playingTrackId,
  pendingTrackId,
  onToggleFile,
  onSetGroup,
  onPreview
}: {
  group: AudioDedupGroup;
  selectedTrackIds: number[];
  playingTrackId: number | null;
  pendingTrackId: number | null;
  onToggleFile: (groupId: number, trackId: number) => void;
  onSetGroup: (groupId: number, trackIds: number[]) => void;
  onPreview: (file: AudioDedupFile) => void;
}) {
  const survives = groupSurvivesSelection(group, selectedTrackIds);
  const fingerprintLine = groupFingerprintLine(group);
  const reviewReasons = groupReviewReasons(group);
  const files = orderedGroupFiles(group.files);
  const differingSpecs = differingSpecKeys(group.files);
  const bestCutoffHz = groupBestCutoff(group.files);
  const outcome = groupSelectionOutcome(group, selectedTrackIds);

  return (
    <section className={`dedup-group ${selectedTrackIds.length > 0 ? "has-selection" : ""}`}>
      <header className="dedup-group-head">
        <h3 className="dedup-group-id">Group {group.group_id}</h3>
        <span className="dedup-group-count">
          {group.files.length} {copiesWord(group.files.length)}
        </span>
        <span
          className={`dedup-chip dedup-chip-${group.confidence || "review"}`}
          title={helpText.audioDedupConfidence}
        >
          {group.confidence === "review" ? "Manual review" : `${confidenceLabel(group.confidence)} confidence`}
        </span>
        <span className="dedup-chip dedup-chip-score" title={fingerprintLine ?? "SONARA fingerprint match score unavailable"}>
          <Fingerprint size={13} /> Fingerprint {formatSimilarity(group.fingerprint_similarity)}
        </span>
        {group.suspected_transcode_count > 0 ? (
          <span className="dedup-chip dedup-chip-warn">
            <AlertTriangle size={12} />
            Possible transcodes · {group.suspected_transcode_count}
          </span>
        ) : null}
        {/* The outcome of the marks, where the marks are made: how many copies
            leave and how many stay. */}
        {outcome.marked > 0 ? (
          <span className="dedup-chip dedup-chip-outcome">
            {outcome.marked} marked · {outcome.surviving} left
          </span>
        ) : null}
        <div className="dedup-group-actions">
          <button
            className="dedup-ghost-button"
            type="button"
            title="Mark the copies that match the one suggested to keep"
            onClick={() => onSetGroup(group.group_id, suggestedGroupSelection(group))}
          >
            Use suggestion
          </button>
          <button
            className="dedup-ghost-button"
            type="button"
            title="Clear the marks in this group"
            disabled={selectedTrackIds.length === 0}
            onClick={() => onSetGroup(group.group_id, [])}
          >
            Clear
          </button>
        </div>
      </header>

      {/* What holds for the whole group, stated once above the cards rather
          than repeated on each copy it applies to. */}
      {reviewReasons.map((reason) => (
        <p className="dedup-group-warning" key={reason}>
          <AlertTriangle size={13} />
          {reason}
        </p>
      ))}

      {!survives ? (
        <p className="dedup-alert" role="alert">
          <AlertTriangle size={13} />
          Unmark at least one copy in this group before deleting.
        </p>
      ) : null}

      <div className="dedup-copies">
        {files.map((file) => (
          <FileCard
            key={file.track_id}
            file={file}
            groupReasons={group.review_reasons}
            differingSpecs={differingSpecs}
            bestCutoffHz={bestCutoffHz}
            selected={selectedTrackIds.includes(file.track_id)}
            playingTrackId={playingTrackId}
            pendingTrackId={pendingTrackId}
            onToggle={() => onToggleFile(group.group_id, file.track_id)}
            onPreview={onPreview}
          />
        ))}
      </div>
    </section>
  );
}
