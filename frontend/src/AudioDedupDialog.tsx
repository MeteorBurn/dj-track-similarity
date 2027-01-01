import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  AudioLines,
  ArrowLeftRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Fingerprint,
  FolderCheck,
  ListChecks,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
  X
} from "lucide-react";
import { api } from "./api";
import type {
  AudioDedupDeletionMode,
  AudioDedupFile,
  AudioDedupJobStatus,
  AudioDedupSearchMode
} from "./api";
import { AudioDedupGroupCard } from "./AudioDedupReview";
import { ConfirmationDialog } from "./dialogs";
import {
  audioDedupFakeBitrateDescription,
  audioDedupModeDescription,
  audioDedupModeLabel,
  helpText
} from "./helpText";
import {
  confidenceLabel,
  copiesWord,
  dedupConfidenceOptions,
  fingerprintBandText,
  formatBytes,
  groupSurvivesSelection,
  plural,
  scanStagePosition,
  selectionSummary
} from "./audioDedupView";
import { useAudioDedup } from "./useAudioDedup";
import type { AudioDedupFilters } from "./useAudioDedup";
import { useConfirmation } from "./useConfirmation";
import { formatEta } from "./trackDisplay";

function scanRunning(job: AudioDedupJobStatus) {
  return job.state === "running" || job.state === "queued";
}

/**
 * Where the run is: which stage of how many, and how far into that stage.
 *
 * The bar underneath measures the current step alone, so the percent belongs
 * beside the stage it describes rather than beside the totals.
 */
function scanStageText(job: AudioDedupJobStatus, progressPercent: number) {
  if (!scanRunning(job)) return job.state;
  const parts: string[] = [];
  const stage = scanStagePosition(job);
  if (stage) parts.push(`stage ${stage.index}/${stage.total}`);
  parts.push(job.current_step || "preparing");
  // A step that counts nothing — reading the database, writing the report —
  // has no share to report, and 0% would read as a stalled one.
  if (job.total > 0) parts.push(`${Math.round(progressPercent)}%`);
  return parts.join(" · ");
}

/** What the run has counted so far, or what it left behind once it is over. */
function scanMetaText(
  job: AudioDedupJobStatus,
  elapsedSeconds: number | null,
  etaSeconds: number | null
) {
  const parts: string[] = [];
  if (scanRunning(job)) {
    if (job.total > 0) parts.push(`${job.processed}/${job.total}`);
    if (elapsedSeconds != null) parts.push(`${formatEta(elapsedSeconds)} elapsed`);
    if (etaSeconds != null) parts.push(`~${formatEta(etaSeconds)} left`);
  } else {
    parts.push(
      `${job.groups} ${plural(job.groups, "group", "groups")}`,
      // Every group member other than the suggested keeper: the tool deletes
      // none of them by itself, so this is the whole pile waiting for a decision.
      `${job.duplicate_copies} ${copiesWord(job.duplicate_copies)} to review`
    );
    if (elapsedSeconds != null) parts.push(`took ${formatEta(elapsedSeconds)}`);
  }
  return parts.join(" · ");
}

export function AudioDedupDialog({
  open,
  databaseIdentity,
  job,
  jobRunning,
  onJobChange,
  playingTrackId,
  pendingTrackId,
  onPreview,
  onClose,
  onDeleted
}: {
  open: boolean;
  databaseIdentity: string | null;
  job: AudioDedupJobStatus | null;
  jobRunning: boolean;
  onJobChange: (job: AudioDedupJobStatus) => void;
  playingTrackId: number | null;
  pendingTrackId: number | null;
  onPreview: (file: AudioDedupFile) => void;
  onClose: () => void;
  onDeleted: (message: string, deletedTrackIds: number[]) => void;
}) {
  const dedup = useAudioDedup({ open, databaseIdentity, job, setJob: onJobChange });
  const [scanExpanded, setScanExpanded] = useState(false);
  const [searchMode, setSearchMode] = useState<AudioDedupSearchMode>(job?.search_mode ?? "fingerprint_scan");
  const [detectFakeBitrate, setDetectFakeBitrate] = useState(job?.detect_fake_bitrate ?? false);
  const displayedSearchMode = jobRunning && job ? job.search_mode : searchMode;
  const displayedDetectFakeBitrate = jobRunning && job ? job.detect_fake_bitrate : detectFakeBitrate;
  const [deletionMode, setDeletionMode] = useState<AudioDedupDeletionMode>("trash");
  const [draftFilters, setDraftFilters] = useState<AudioDedupFilters>(dedup.filters);
  const [nowSeconds, setNowSeconds] = useState(() => Date.now() / 1000);
  const { confirmation, requestConfirmation, confirmPendingAction, cancelConfirmation } =
    useConfirmation();
  const dialogRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open || !confirmation) return;
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLButtonElement>(".confirmation-cancel-button")?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [open, confirmation]);

  useEffect(() => {
    // A closed dialog owns no key: without this the listener would answer
    // Escape anywhere in the app by closing a dialog that is not on screen.
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Tab") {
        const scope = confirmation ? dialogRef.current?.querySelector(".confirmation-dialog") : dialogRef.current;
        if (!scope) return;
        const controls = scope.querySelectorAll<HTMLElement>("button:enabled, input:enabled, select:enabled, a[href]");
        const first = controls[0];
        const last = controls[controls.length - 1];
        const active = document.activeElement;
        if (!scope.contains(active) || active === scope || active === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
        return;
      }
      if (event.key !== "Escape") return;
      // Escape answers whatever is on top: the delete prompt first, the dialog after.
      if (confirmation) cancelConfirmation();
      else onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [cancelConfirmation, confirmation, onClose, open]);

  // The job poll lands every 1.2s and a step can sit silent for much longer, so
  // the elapsed time keeps its own second instead of stepping in poll-sized jumps.
  useEffect(() => {
    if (!open || !jobRunning) return;
    setScanExpanded(false);
    setNowSeconds(Date.now() / 1000);
    const timer = window.setInterval(() => setNowSeconds(Date.now() / 1000), 1000);
    return () => window.clearInterval(timer);
  }, [jobRunning, open]);

  // Another page, report or filter is another list. The body is one scroller
  // with the list bar pinned in it, so a reader deep in the old list is brought
  // back to the first group, and one still at the controls is left there.
  useEffect(() => {
    const body = bodyRef.current;
    const list = listRef.current;
    if (!body || !list) return;
    body.scrollTop = Math.min(body.scrollTop, list.offsetTop);
  }, [dedup.reportId, dedup.offset, dedup.filters]);

  const activeReport = useMemo(
    () => dedup.reports.find((report) => report.report_id === dedup.reportId) ?? null,
    [dedup.reports, dedup.reportId]
  );
  const showScan = !activeReport || scanExpanded || jobRunning;
  const summary = useMemo(
    () => selectionSummary(dedup.page?.groups ?? [], dedup.selection),
    [dedup.page, dedup.selection]
  );
  // Manual review is the one filter that goes through what the tool would not
  // decide by itself, so it is the one that hands the boundary back.
  const manualConfidence = draftFilters.confidence.includes("review");
  const pageSelectionDisabled = !dedup.page?.groups.length || dedup.loadingGroups || dedup.busy || jobRunning;
  const fingerprintBand = fingerprintBandText(draftFilters.confidence[0] ?? "", activeReport);
  const blockedGroup = dedup.page?.groups.find((group) => {
    const marked = dedup.selection[group.group_id];
    return marked && !groupSurvivesSelection(group, marked);
  });
  const canDelete = summary.files > 0 && !dedup.busy && !dedup.loadingGroups && !blockedGroup;
  // The filter the page on screen was read under, which is what the counts
  // below it describe. The field may already hold a different draft.
  const appliedPathFilter = dedup.filters.pathContains.trim();
  const selectionText =
    `${summary.files} ${copiesWord(summary.files)}`
    + ` in ${summary.groups} ${plural(summary.groups, "group", "groups")}`
    + (summary.files === summary.filesOnPage
      ? ` · ${formatBytes(summary.bytes)}`
      : ` · ${summary.files - summary.filesOnPage} outside this page`);
  // Which groups of the filtered report are on screen: the page the marks in
  // the list bar act on.
  const listedGroups = dedup.page?.filtered_groups ?? 0;
  const pageRangeText =
    listedGroups > 0
      ? `Groups ${dedup.offset + 1}–${Math.min(dedup.offset + dedup.pageSize, listedGroups)}`
        + ` of ${listedGroups}`
      : "";

  if (!open) return null;

  const progressPercent = job && job.total > 0 ? Math.min(100, (job.processed / job.total) * 100) : 0;
  const elapsedSeconds =
    job?.started_at == null ? null : Math.max(0, (job.finished_at ?? nowSeconds) - job.started_at);
  // Only the step in flight has a measured rate, and only it can be extrapolated:
  // the steps that follow count other things at other speeds.
  const etaSeconds =
    job && jobRunning && job.step_seconds_per_unit && job.total > job.processed
      ? (job.total - job.processed) * job.step_seconds_per_unit
      : null;

  function updateFilters(next: AudioDedupFilters) {
    setDraftFilters(next);
    // Confidence and the fingerprint floor read the report the reviewer already
    // has, so they apply at once. The folder filter does not travel with them:
    // it waits for its own button, and half-typed text is not a request.
    dedup.applyFilters({ ...next, pathContains: dedup.filters.pathContains });
  }

  function requestReportDelete() {
    if (!activeReport) return;
    requestConfirmation({
      title: "Delete the report?",
      message:
        `${activeReport.generated_at.replace("T", " ")} · `
        + `${activeReport.group_count} `
        + `${plural(activeReport.group_count, "group", "groups")}. `
        + "This removes the JSON, XLSX and log files. Your audio files stay on disk.",
      onConfirm: () => void dedup.deleteReport()
    });
  }

  function requestDelete() {
    requestConfirmation({
      title:
        deletionMode === "trash"
          ? "Move the marked copies to the recycle bin?"
          : "Delete the marked copies permanently?",
      message:
        `${selectionText}. `
        + (deletionMode === "trash"
          ? "The files go to the recycle bin and their rows are deleted from the database."
          : "The files are erased from disk, bypassing the recycle bin, and their rows are deleted from the database."),
      onConfirm: () => void runDelete()
    });
  }

  async function runDelete() {
    const result = await dedup.deleteSelected(deletionMode);
    if (!result) return;
    const target = deletionMode === "trash" ? "Moved to the recycle bin" : "Deleted permanently";
    const parts = [`${target}: ${result.deleted_track_ids.length}`];
    if (result.skipped.length > 0) parts.push(`${result.skipped.length} skipped`);
    if (result.failed.length > 0) parts.push(`${result.failed.length} failed`);
    onDeleted(parts.join(", "), result.deleted_track_ids);
  }

  return (
    <div className="dedup-backdrop" onClick={onClose} role="presentation">
      <section
        ref={dialogRef}
        className={`dedup-dialog${activeReport ? "" : " dedup-start"}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dedup-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="dedup-title">
          <h2 id="dedup-title"><Fingerprint size={19} /> Audio Dedup</h2>
          {activeReport && (
            <>
              <div className="dedup-totals">
                <span><strong>{activeReport.group_count}</strong> {plural(activeReport.group_count, "group", "groups")}</span>
                <span><strong>{activeReport.candidate_count}</strong> {copiesWord(activeReport.candidate_count)} to review</span>
                {activeReport.fake_bitrate_candidate_count > 0 && (
                  <span className="dedup-suspect">
                    <AlertTriangle size={13} />
                    {activeReport.fake_bitrate_candidate_count} possible {plural(activeReport.fake_bitrate_candidate_count, "transcode", "transcodes")}
                  </span>
                )}
              </div>
              <button
                className="dedup-scan-button"
                type="button"
                aria-expanded={showScan}
                aria-controls="dedup-scan"
                disabled={jobRunning}
                onClick={() => {
                  setScanExpanded(!scanExpanded);
                  bodyRef.current?.scrollTo({ top: 0 });
                }}
              >
                <Search size={15} /> {jobRunning ? "Scanning" : "New scan"} <ChevronDown size={14} />
              </button>
            </>
          )}
          <button className="icon-button" title="Close" aria-label="Close" type="button" onClick={onClose}>
            <X size={16} />
          </button>
        </header>

        <div className="dedup-body" ref={bodyRef}>
          <section className="dedup-scan" id="dedup-scan" hidden={!showScan}>
            <div className="dedup-scan-grid">
              <div className="dedup-scan-mode">
                <h3>Search mode</h3>
                <div className="segmented" role="group" aria-label="Search mode">
                  {(["fingerprint_scan", "fingerprint_lsh"] as const).map((mode) => (
                    <button
                      key={mode}
                      className={displayedSearchMode === mode ? "active" : ""}
                      name="dedup-search-mode"
                      type="button"
                      aria-pressed={displayedSearchMode === mode}
                      disabled={jobRunning}
                      onClick={() => setSearchMode(mode)}
                    >
                      {audioDedupModeLabel[mode]}
                    </button>
                  ))}
                </div>
                <p>{audioDedupModeDescription[displayedSearchMode]}</p>
              </div>
              <div className="dedup-scan-option">
                <button
                  className="dedup-toggle"
                  name="dedup-detect-fake-bitrate"
                  role="switch"
                  aria-checked={displayedDetectFakeBitrate}
                  aria-describedby="dedup-spectral-hint"
                  disabled={jobRunning}
                  onClick={() => setDetectFakeBitrate(!detectFakeBitrate)}
                  type="button"
                >
                  <AudioLines size={16} /> Spectrogram analysis
                  <span aria-hidden="true" />
                </button>
                <p id="dedup-spectral-hint">{audioDedupFakeBitrateDescription}</p>
              </div>
            </div>
            {job && (
              <div className="dedup-progress">
                <div className="dedup-progress-status">
                  <span>{scanStageText(job, progressPercent)}</span>
                  <span>{scanMetaText(job, elapsedSeconds, etaSeconds)}</span>
                </div>
                {jobRunning && (
                  <div
                    className="dedup-progress-track"
                    role="progressbar"
                    aria-label={job.current_step || "Preparing scan"}
                    aria-valuenow={job.total > 0 ? Math.round(progressPercent) : undefined}
                  >
                    <div className="dedup-progress-fill" style={{ transform: `scaleX(${progressPercent / 100})` }} />
                  </div>
                )}
              </div>
            )}
            <div className="dedup-run">
              <span><ShieldCheck size={16} /> Scanning creates a report and leaves your files untouched.</span>
              {jobRunning ? (
                <button
                  className="dedup-secondary-button"
                  type="button"
                  disabled={job?.cancel_requested}
                  onClick={() => void dedup.cancelScan()}
                >
                  <Loader2 size={15} /> {job?.cancel_requested ? "Stopping…" : "Stop scan"}
                </button>
              ) : (
                <button
                  className="dedup-primary-button"
                  type="button"
                  disabled={dedup.busy}
                  title="Find duplicates across the whole database"
                  onClick={() =>
                    void dedup.startScan({
                      search_mode: searchMode,
                      detect_fake_bitrate: detectFakeBitrate
                    })
                  }
                >
                  <Search size={15} />
                  Find duplicates
                </button>
              )}
            </div>
          </section>
          {job?.error && <p className="dedup-alert" role="alert">{job.error}</p>}

          {activeReport && (
            <section className="dedup-section" aria-label="Report and filters">
              <div className="dedup-report-row">
                <label className="dedup-control">
                  <span>Report</span>
                  <select
                    name="dedup-report"
                    value={activeReport.report_id}
                    onChange={(event) => dedup.selectReport(event.target.value)}
                  >
                    {dedup.reports.map((report) => (
                      <option key={report.report_id} value={report.report_id}>
                        {report.generated_at.replace("T", " ")} ·{" "}
                        {report.search_mode ? audioDedupModeLabel[report.search_mode] : "unknown mode"}
                      </option>
                    ))}
                  </select>
                </label>
                {activeReport.has_xlsx && (
                  <a
                    className="dedup-secondary-button dedup-xlsx-link"
                    href={api.audioDedupXlsxUrl(activeReport.report_id)}
                    title="Download the report as XLSX"
                    aria-label="Download the report as XLSX"
                  >
                    <Download size={15} /> <span>XLSX</span>
                  </a>
                )}
                <button
                  className="icon-button dedup-remove-report"
                  type="button"
                  disabled={dedup.busy}
                  title="Delete the report only"
                  aria-label="Delete the report"
                  onClick={requestReportDelete}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="dedup-filter-row">
                <label className="dedup-control">
                  <span>Confidence</span>
                  <select
                    name="dedup-confidence"
                    title={helpText.audioDedupConfidence}
                    disabled={jobRunning}
                    value={draftFilters.confidence[0] ?? ""}
                    onChange={(event) =>
                      updateFilters({
                        ...draftFilters,
                        confidence: event.target.value ? [event.target.value] : []
                      })
                    }
                  >
                    <option value="">Any</option>
                    {dedupConfidenceOptions.map((value) => (
                      <option key={value} value={value}>
                        {confidenceLabel(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="dedup-control">
                  <span>{manualConfidence ? "Min. fingerprint" : "Fingerprint"}</span>
                  <input
                    name="dedup-min-fingerprint"
                    title={helpText.audioDedupFingerprintFloor}
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    placeholder={fingerprintBand}
                    disabled={jobRunning || !manualConfidence}
                    value={manualConfidence ? draftFilters.minFingerprint ?? "" : ""}
                    onChange={(event) =>
                      updateFilters({
                        ...draftFilters,
                        minFingerprint: event.target.value === "" ? null : Number(event.target.value)
                      })
                    }
                  />
                </label>
                <label className="dedup-control dedup-path">
                  <span>Path contains</span>
                  <input
                    name="dedup-path-contains"
                    value={draftFilters.pathContains}
                    title={helpText.audioDedupPathFilter}
                    disabled={jobRunning}
                    placeholder="Folder or file name"
                    onChange={(event) =>
                      setDraftFilters({ ...draftFilters, pathContains: event.target.value })
                    }
                    // Typing asks for nothing: the report is filtered when the
                    // reviewer says so, by the button or by Enter in the field.
                    onKeyDown={(event) => {
                      if (event.key === "Enter") dedup.applyFilters(draftFilters);
                    }}
                  />
                </label>
                <button
                  className="dedup-secondary-button"
                  type="button"
                  title={helpText.audioDedupPathFilter}
                  disabled={jobRunning}
                  onClick={() => dedup.applyFilters(draftFilters)}
                >
                  Apply filter
                </button>
              </div>
              {appliedPathFilter && dedup.page && (
                <p className="dedup-filter-summary" role="status">
                  Matching “{appliedPathFilter}” · {dedup.page.filtered_copies}{" "}
                  {copiesWord(dedup.page.filtered_copies)} in {dedup.page.filtered_groups}{" "}
                  {plural(dedup.page.filtered_groups, "group", "groups")}
                </p>
              )}
            </section>
          )}

          {activeReport && (
            <div className="dedup-list" ref={listRef}>
              <div className="dedup-list-bar">
                <div className="dedup-list-marks" role="group" aria-label="Mark copies on this page">
                  <button
                    className="dedup-secondary-button"
                    type="button"
                    title={helpText.audioDedupMarkCandidates}
                    disabled={pageSelectionDisabled}
                    onClick={dedup.selectSuggestedOnPage}
                  >
                    <ListChecks size={16} /> Mark candidates
                  </button>
                  <button
                    className="dedup-secondary-button"
                    type="button"
                    title="Mark copies matching the path entered above on this page, without applying the filter"
                    disabled={pageSelectionDisabled || !draftFilters.pathContains.trim()}
                    onClick={() => dedup.markFolderOnPage(draftFilters.pathContains)}
                  >
                    <FolderCheck size={15} /> Mark folder
                  </button>
                  <button
                    className="dedup-secondary-button"
                    type="button"
                    title="Swap marked and unmarked files on the current page"
                    disabled={pageSelectionDisabled}
                    onClick={dedup.invertSelectionOnPage}
                  >
                    <ArrowLeftRight size={14} /> Invert selection
                  </button>
                </div>
                <div className="dedup-paging">
                  <span role="status">
                    {dedup.loadingGroups ? (
                      <span className="dedup-loading"><Loader2 size={14} /> Loading groups…</span>
                    ) : pageRangeText}
                  </span>
                  {listedGroups > dedup.pageSize && (
                    <>
                      <button
                        className="icon-button"
                        type="button"
                        aria-label="Previous page"
                        title="Previous page"
                        disabled={dedup.offset === 0 || dedup.loadingGroups}
                        onClick={() => dedup.setOffset(Math.max(0, dedup.offset - dedup.pageSize))}
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <button
                        className="icon-button"
                        type="button"
                        aria-label="Next page"
                        title="Next page"
                        disabled={dedup.offset + dedup.pageSize >= listedGroups || dedup.loadingGroups}
                        onClick={() => dedup.setOffset(dedup.offset + dedup.pageSize)}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="dedup-groups" aria-busy={dedup.loadingGroups}>
                {!dedup.loadingGroups && dedup.page && dedup.page.groups.length === 0 && (
                  <p className="empty-state" role="status">
                    {dedup.page.total_groups === 0
                      ? "No duplicates found in this report."
                      : "No groups match. Try a different confidence level or clear the path and apply the filter."}
                  </p>
                )}
                {dedup.page?.groups.map((group) => (
                  <AudioDedupGroupCard
                    key={group.group_id}
                    group={group}
                    selectedTrackIds={dedup.selection[group.group_id] ?? []}
                    playingTrackId={playingTrackId}
                    pendingTrackId={pendingTrackId}
                    onToggleFile={dedup.toggleFile}
                    onSetGroup={dedup.setGroup}
                    onPreview={onPreview}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {dedup.error && <p className="dedup-alert" role="alert"><AlertTriangle size={15} /> {dedup.error}</p>}
        {activeReport && (
          <footer className="dedup-footer">
            <div className="dedup-footer-summary">
              <span role="status">
                {summary.files ? (
                  <>
                    <strong>Marked for deletion</strong> · {selectionText}
                    {blockedGroup && <strong> · Keep at least one copy in group {blockedGroup.group_id}</strong>}
                  </>
                ) : (
                  "Mark copies for deletion. You’ll confirm before files are removed."
                )}
              </span>
              {summary.files > 0 && (
                <button
                  className="dedup-ghost-button"
                  type="button"
                  title="Clear marks on all pages"
                  onClick={dedup.clearSelection}
                >
                  Clear all
                </button>
              )}
            </div>
            <label className="dedup-control">
              <span>Destination</span>
              <select
                name="dedup-deletion-mode"
                value={deletionMode}
                onChange={(event) => setDeletionMode(event.target.value as AudioDedupDeletionMode)}
              >
                <option value="trash">Recycle bin</option>
                <option value="permanent">Permanent</option>
              </select>
            </label>
            <button
              className="dedup-delete-button"
              type="button"
              disabled={!canDelete}
              onClick={requestDelete}
            >
              <Trash2 size={15} />
              {deletionMode === "trash" ? "Move to bin…" : "Delete permanently…"}
            </button>
          </footer>
        )}

        {confirmation && (
          <ConfirmationDialog
            request={confirmation}
            onConfirm={confirmPendingAction}
            onCancel={cancelConfirmation}
          />
        )}
      </section>
    </div>
  );
}
