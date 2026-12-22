import { AlertTriangle, Check, Copy, Crown, FolderOpen, Trash2 } from "lucide-react";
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
      setRevealError("Не удалось открыть папку с файлом");
    }
  }

  return (
    <article className={className}>
      <header className="dedup-copy-head">
        <TrackPreviewButton className="dedup-play-button" track={file}
          disabledReason={file.playable ? undefined : "Файл недоступен для прослушивания"}
          playingTrackId={playingTrackId} pendingTrackId={pendingTrackId} onPreview={onPreview} />
        <div className="dedup-copy-identity">
          <div className="dedup-copy-file-row">
            <span className="dedup-copy-name" title={file.file_name}>
              {file.file_name}
            </span>
            <button
              className="icon-button metadata-copy-value-button"
              title={fileNameCopied ? "Скопировано" : "Скопировать имя файла"}
              aria-label={`Скопировать имя файла: ${file.file_name}`}
              onClick={() => void copyFileName()}
              type="button"
            >
              {fileNameCopied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          {file.artist || file.title ? (
            <span className="dedup-copy-artist">
              {[file.artist, file.title].filter(Boolean).join(" — ")}
            </span>
          ) : null}
        </div>
        <span className={`dedup-role ${isKeeper ? "dedup-role-keep" : "dedup-role-copy"}`}>
          {isKeeper ? <Crown size={12} /> : null}
          {isKeeper ? "оставить" : "копия"}
        </span>
      </header>

      <div className="dedup-copy-file-row">
        <p className="dedup-copy-path" title={file.path}>
          {copyDirectory(file.path)}
        </p>
        <button
          className="icon-button metadata-copy-value-button"
          title={filePathCopied ? "Скопировано" : "Скопировать путь к файлу"}
          aria-label={`Скопировать путь к файлу: ${file.path}`}
          onClick={() => void copyFilePath()}
          type="button"
        >
          {filePathCopied ? <Check size={14} /> : <Copy size={14} />}
        </button>
        <button
          className="icon-button metadata-copy-value-button"
          title={revealError ?? "Открыть папку с файлом"}
          aria-label={`Открыть папку с файлом: ${file.path}`}
          disabled={!file.playable || file.stale_reason === "report identity is stale"}
          onClick={() => void revealFileLocation()}
          type="button"
        >
          <FolderOpen size={14} />
        </button>
      </div>

      <div className="dedup-copy-specs">
        {/* One line, the facts in the same order on every card; the tokens
            that disagree between the copies are the only ones lifted. */}
        <span className="dedup-spec-main">
          {fileSpecCells(file).map((cell) => (
            <span
              className={`dedup-spec-cell ${differingSpecs.has(cell.key) ? "differs" : ""}`}
              key={cell.key}
            >
              {cell.text}
            </span>
          ))}
        </span>
        {quality ? <span className="dedup-spec-muted">{quality}</span> : null}
      </div>

      {/* A verdict about this copy, not a fact to compare against the other
          one, so it stands with the card's other tinted notices instead of
          splitting the two rows the eye reads across columns. */}
      <span
        className={`dedup-spectral dedup-spectral-${spectral.tone}`}
        title={spectral.kind ? spectralHints[spectral.kind] : undefined}
      >
        {spectral.tone === "warn" ? <AlertTriangle size={12} /> : null}
        {spectral.text}
      </span>

      {file.stale && file.stale_reason ? (
        <p className="dedup-copy-stale-note">
          <AlertTriangle size={12} />
          Отчёт устарел: {staleReasonLabel(file.stale_reason)}
        </p>
      ) : null}

      {details.length > 0 ? (
        <div className="dedup-copy-details">
          <span className="dedup-copy-details-title">Подробности</span>
          <ul>
            {details.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <footer className="dedup-copy-foot">
        <button
          className={`dedup-copy-action ${selected ? "selected" : ""}`}
          type="button"
          aria-pressed={selected}
          title={selected ? "Оставить эту копию" : "Пометить копию на удаление"}
          onClick={onToggle}
        >
          <Trash2 size={14} />
          {selected ? "Помечена на удаление" : "Отметить на удаление"}
        </button>
      </footer>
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
        <span className="dedup-group-id">#{group.group_id}</span>
        <span className="dedup-group-count">
          {group.files.length} {copiesWord(group.files.length)}
        </span>
        <span
          className={`dedup-chip dedup-chip-${group.confidence || "review"}`}
          title={helpText.audioDedupConfidence}
        >
          {confidenceLabel(group.confidence)}
        </span>
        <span className="dedup-chip dedup-chip-score" title="Точный матч отпечатков SONARA">
          отпечаток {formatSimilarity(group.fingerprint_similarity)}
        </span>
        {group.suspected_transcode_count > 0 ? (
          <span className="dedup-chip dedup-chip-warn">
            <AlertTriangle size={12} />
            фейк-битрейт {group.suspected_transcode_count}
          </span>
        ) : null}
        {/* The outcome of the marks, where the marks are made: how many copies
            leave and how many stay. */}
        {outcome.marked > 0 ? (
          <span className="dedup-chip dedup-chip-outcome">
            удалить {outcome.marked} · останется {outcome.surviving}
          </span>
        ) : null}
        <div className="dedup-group-actions">
          <button
            className="dedup-ghost-button"
            type="button"
            title="Пометить всё, кроме предложенной к сохранению копии"
            onClick={() => onSetGroup(group.group_id, suggestedGroupSelection(group))}
          >
            По рекомендации
          </button>
          <button
            className="dedup-ghost-button"
            type="button"
            title="Снять пометки в этой группе"
            disabled={selectedTrackIds.length === 0}
            onClick={() => onSetGroup(group.group_id, [])}
          >
            Снять
          </button>
        </div>
      </header>

      {fingerprintLine ? <p className="dedup-group-fingerprint">{fingerprintLine}</p> : null}

      {/* What holds for the whole group, stated once above the cards rather
          than repeated on each copy it applies to. */}
      {reviewReasons.map((reason) => (
        <p className="dedup-group-warning" key={reason}>
          <AlertTriangle size={13} />
          {reason}
        </p>
      ))}

      {!survives ? (
        <p className="dedup-group-warning">
          <AlertTriangle size={13} />
          Помечены все копии группы. Оставьте хотя бы одну — иначе удаление будет отклонено.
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
