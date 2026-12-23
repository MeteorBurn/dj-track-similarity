import { AnalysisJobStatus, AnalysisModel, api, AudioDedupJobStatus, DatabaseOptimizationJobStatus, DatabaseValidationJobStatus, GenreTagJobStatus, ScanStats } from "./api";
import { analysisModelDisplayLabel, audioAnalysisModelOrder } from "./analysisSelection";
import { copiesWord, plural } from "./audioDedupView";
import { basename, formatEta } from "./trackDisplay";

const ACTIVE_JOB_STATES = ["queued", "running"] as const;
const MAX_LOG_EVENTS = 200;
const MAX_VALIDATION_FAILURES_SHOWN = 10;
const SECONDS_TO_MS = 1000;

function calculateProgressPercent(processed: number, total: number): number {
  return total ? Math.round((processed / total) * 100) : 100;
}

function calculateEta(isRunning: boolean, avgSecondsPerTrack: number | null | undefined, total: number, processed: number): number | null {
  return isRunning && avgSecondsPerTrack ? Math.max(0, (total - processed) * avgSecondsPerTrack) : null;
}

function isJobActive(state: string | undefined): boolean {
  return state ? ACTIVE_JOB_STATES.includes(state as (typeof ACTIVE_JOB_STATES)[number]) : false;
}

export type ActivityEvent = { id: number; time: number; level: "info" | "ok" | "warn" | "error"; message: string; detail?: string };

type UnifiedLogEvent = {
  id: string;
  timeMs: number;
  level: ActivityEvent["level"];
  source: string;
  message: string;
  detail?: string;
};

export type ProcessLogKind = "scan" | "analysis" | "genre_tags" | "database_validation" | "database_optimization" | "audio_dedup";

export function UnifiedLog({
  processKind,
  scanJob,
  analysisJob,
  genreTagJob,
  databaseValidationJob,
  databaseOptimizationJob = null,
  audioDedupJob = null,
  events,
  className = ""
}: {
  processKind: ProcessLogKind;
  scanJob: ScanStats | null;
  analysisJob: AnalysisJobStatus | null;
  genreTagJob: GenreTagJobStatus | null;
  databaseValidationJob: DatabaseValidationJobStatus | null;
  databaseOptimizationJob?: DatabaseOptimizationJobStatus | null;
  audioDedupJob?: AudioDedupJobStatus | null;
  events: ActivityEvent[];
  className?: string;
}) {
  const mergedEvents = unifiedLogEvents(scanJob, analysisJob, genreTagJob, databaseValidationJob, databaseOptimizationJob, audioDedupJob, events);
  return (
    <section className={`log-panel ${className}`.trim()}>
      <div className="log-title">
        <span>Log</span>
        <span>{mergedEvents.length}</span>
      </div>
      <div className="log-body">
        <ProcessStatus kind={processKind} scanJob={scanJob} analysisJob={analysisJob} genreTagJob={genreTagJob} databaseValidationJob={databaseValidationJob} databaseOptimizationJob={databaseOptimizationJob} audioDedupJob={audioDedupJob} />
        <UnifiedEventList events={mergedEvents} />
      </div>
    </section>
  );
}

function ProcessStatus({
  kind,
  scanJob,
  analysisJob,
  genreTagJob,
  databaseValidationJob,
  databaseOptimizationJob,
  audioDedupJob
}: {
  kind: ProcessLogKind;
  scanJob: ScanStats | null;
  analysisJob: AnalysisJobStatus | null;
  genreTagJob: GenreTagJobStatus | null;
  databaseValidationJob: DatabaseValidationJobStatus | null;
  databaseOptimizationJob: DatabaseOptimizationJobStatus | null;
  audioDedupJob: AudioDedupJobStatus | null;
}) {
  if (kind === "audio_dedup") return <AudioDedupProcessStatus job={audioDedupJob} />;
  if (kind === "database_optimization") return <DatabaseOptimizationProcessStatus job={databaseOptimizationJob} />;
  if (kind === "database_validation") return <DatabaseValidationProcessStatus job={databaseValidationJob} />;
  if (kind === "genre_tags") {
    return <GenreTagProcessStatus job={genreTagJob} />;
  }
  if (kind === "analysis") {
    return <AnalysisProcessStatus job={analysisJob} />;
  }
  return <ScanProcessStatus job={scanJob} />;
}

function unifiedLogEvents(
  scanJob: ScanStats | null,
  analysisJob: AnalysisJobStatus | null,
  genreTagJob: GenreTagJobStatus | null,
  databaseValidationJob: DatabaseValidationJobStatus | null,
  databaseOptimizationJob: DatabaseOptimizationJobStatus | null,
  audioDedupJob: AudioDedupJobStatus | null,
  activityEvents: ActivityEvent[]
) {
  const uiEvents = transformUiEvents(activityEvents);
  const scanEvents = transformJobEvents("scan", scanJob?.events || [], { idPrefix: "scan" });
  const analysisEvents = transformJobEvents("analysis", analysisJob?.events || [], {
    idPrefix: "analysis",
    filterFn: (event) => !isPerClassifierAnalysisEvent(event.message)
  });
  const genreTagEvents = transformJobEvents("genre tags", genreTagJob?.events || [], { idPrefix: "genre-tags" });
  const validationEvents = transformJobEvents("validation", databaseValidationJob?.events || [], { idPrefix: "validation" });
  const optimizationEvents = transformJobEvents("optimization", databaseOptimizationJob?.events || [], { idPrefix: "optimization" });
  const audioDedupEvents = transformJobEvents("audio_dedup", audioDedupJob?.events || [], { idPrefix: "audio-dedup" });
  return [...uiEvents, ...scanEvents, ...analysisEvents, ...genreTagEvents, ...validationEvents, ...optimizationEvents, ...audioDedupEvents].sort((left, right) => right.timeMs - left.timeMs).slice(0, MAX_LOG_EVENTS);
}

type JobEvent = { timestamp: number; level: string; message: string; path?: string | null };

function transformJobEvents(
  source: string,
  events: JobEvent[],
  options: { idPrefix: string; filterFn?: (event: JobEvent) => boolean }
): UnifiedLogEvent[] {
  const filtered = options.filterFn ? events.filter(options.filterFn) : events;
  return filtered.map((event, index) => ({
    id: `${options.idPrefix}-${event.timestamp}-${index}`,
    timeMs: event.timestamp * SECONDS_TO_MS,
    level: event.level as ActivityEvent["level"],
    source,
    message: event.message,
    detail: event.path ? basename(event.path) : undefined
  }));
}

function transformUiEvents(events: ActivityEvent[]): UnifiedLogEvent[] {
  return events.map((event) => ({
    id: `ui-${event.id}`,
    timeMs: event.time,
    level: event.level,
    source: "ui",
    message: event.message,
    detail: event.detail
  }));
}

function isPerClassifierAnalysisEvent(message: string) {
  return message === "Classifier analyzed" || /\bclassification (started|completed)$/.test(message);
}

export function analysisJobRequest(job: AnalysisJobStatus) {
  if (job.adapter_name === "multi" || job.models?.length) return api.analysisJob(job.job_id);
  return api.classifierJob(job.adapter_name, job.job_id);
}

export function cancelAnalysisJob(job: AnalysisJobStatus) {
  if (job.adapter_name === "multi" || job.models?.length) return api.cancelAnalysisJob(job.job_id);
  return api.cancelClassifierJob(job.adapter_name, job.job_id);
}

function ScanProcessStatus({ job }: { job: ScanStats | null }) {
  if (!job) {
    return <div className="process-box">No scan running</div>;
  }
  // A limited scan stops at its limit of added tracks, so that is the target.
  const total = job.limit && job.limit > 0 ? job.limit : job.total || 0;
  const processed = job.processed || 0;
  const percent = calculateProgressPercent(processed, total);
  const running = isJobActive(job.state || "");
  const etaSeconds = calculateEta(running, job.avg_seconds_per_track, total, processed);
  return (
    <div className="process-box">
      <div className="process-head">
        <strong>{job.state || "idle"}</strong>
        <span>{job.root || "scan"} · {processed}/{total}</span>
      </div>
      <progress max={total || 1} value={processed} />
      <div className="process-grid">
        <span>+{job.added || 0}</span>
        <span>upd {job.updated || 0}</span>
        <span>same {job.unchanged || 0}</span>
        {job.skipped ? <span>skip {job.skipped}</span> : null}
        <span>fail {job.failed || 0}</span>
        <span>{job.workers || 1} {plural(job.workers || 1, "thread", "threads")}</span>
        <span>{percent}%</span>
      </div>
      {job.avg_seconds_per_track != null && <span className="analysis-muted">{job.avg_seconds_per_track.toFixed(2)} s/file{etaSeconds ? ` · ETA ${formatEta(etaSeconds)}` : ""}</span>}
      {job.current_path && <span className="analysis-current">Now: {basename(job.current_path)}</span>}
    </div>
  );
}

function UnifiedEventList({ events }: { events: UnifiedLogEvent[] }) {
  return (
    <div className="process-log">
      <div className="process-log-title">
        <span>Events</span>
        <span>{events.length}</span>
      </div>
      <div className="process-log-list">
        {events.length === 0 ? (
          <span className="process-log-empty">No events yet</span>
        ) : (
          events.map((event) => (
            <div className={`process-log-row ${event.level}`} key={event.id}>
              <time>{new Date(event.timeMs).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time>
              <strong>{event.level}</strong>
              <span>[{sourceLabel(event.source)}]: {event.message}{event.detail ? ` · ${event.detail}` : ""}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function sourceLabel(source: string) {
  if (source === "validation") return "validation";
  if (source === "optimization") return "optimization";
  if (source === "scan") return "scan";
  if (source === "analysis") return "analysis";
  if (source === "genre tags") return "genre tags";
  if (source === "audio_dedup") return "audio dedup";
  return "UI";
}

function DatabaseValidationProcessStatus({ job }: { job: DatabaseValidationJobStatus | null }) {
  if (!job) return <div className="process-box">No database check running</div>;
  const percent = calculateProgressPercent(job.processed, job.total);
  const running = isJobActive(job.state);
  const etaSeconds = calculateEta(running, job.avg_seconds_per_track, job.total, job.processed);
  const shown = job.failures.slice(0, MAX_VALIDATION_FAILURES_SHOWN);
  const hidden = job.failures.length - shown.length + job.failures_omitted;
  return (
    <div className="process-box">
      <div className="process-head">
        <strong>{job.state}</strong>
        <span>{job.processed}/{job.total} · {percent}%</span>
      </div>
      <progress max={job.total || 1} value={job.processed} />
      <div className="process-grid">
        <span>ok {job.valid}</span>
        <span>warn {job.warned}</span>
        <span>fail {job.failed}</span>
        <span>{job.checked} {plural(job.checked, "check", "checks")}</span>
      </div>
      {job.avg_seconds_per_track != null && <span className="analysis-muted">{job.avg_seconds_per_track.toFixed(3)} s/track{etaSeconds ? ` · ETA ${formatEta(etaSeconds)}` : ""}</span>}
      {job.current_path ? <span className="analysis-current">Now: {basename(job.current_path)}</span> : job.current_entity ? <span className="analysis-current">Now: {job.current_entity}</span> : null}
      {shown.map((failure, index) => (
        <span className="analysis-error" key={`${failure.code}-${failure.track_id ?? index}`}>
          {failure.message}
          {failure.track_id != null ? ` · track ${failure.track_id}` : ""}
          {failure.path ? ` · ${basename(failure.path)}` : ""}
        </span>
      ))}
      {hidden > 0 && <span className="analysis-muted">…{hidden} more</span>}
    </div>
  );
}

const OPTIMIZATION_PHASE_LABELS: Record<string, string> = {
  inspect: "Integrity check",
  backup: "Backup",
  optimize: "VACUUM and ANALYZE",
  verify: "Check after optimization"
};

export function formatMegabytes(bytes: number | null | undefined) {
  return bytes == null ? "—" : `${(bytes / 1048576).toFixed(1)} MB`;
}

export function optimizationPhaseLabel(job: DatabaseOptimizationJobStatus) {
  if (job.state === "completed") return "Done";
  if (job.state === "failed") return "Error";
  if (job.state === "queued") return "Queued";
  return job.phase ? OPTIMIZATION_PHASE_LABELS[job.phase] ?? job.phase : "Starting";
}

function DatabaseOptimizationProcessStatus({ job }: { job: DatabaseOptimizationJobStatus | null }) {
  if (!job) return <div className="process-box">No database optimization running</div>;
  const running = isJobActive(job.state);
  return (
    <div className="process-box">
      <div className="process-head">
        <strong>{job.state}</strong>
        <span>{job.phase_index}/{job.phase_count} · {optimizationPhaseLabel(job)}</span>
      </div>
      <progress max={job.phase_count || 1} value={job.phase_index} />
      <div className="process-grid">
        <span>before {formatMegabytes(job.size_before)}</span>
        <span>after {formatMegabytes(job.size_after)}</span>
        <span>{job.files.length ? `${job.files.length} ${plural(job.files.length, "backup", "backups")}` : running ? "backup not created yet" : "no backups"}</span>
      </div>
      {running && <span className="analysis-current">Now: {optimizationPhaseLabel(job)}</span>}
      {job.files.map((file) => (
        <span className="analysis-muted" key={file.role}>
          {file.role}: {file.backup_path ? basename(file.backup_path) : "checked, backup deleted"}{file.checkpoint === "incomplete" ? " · checkpoint incomplete" : ""}
        </span>
      ))}
      {job.error && <span className="analysis-error">{job.error}</span>}
    </div>
  );
}

export function scanSummary(job: ScanStats) {
  return `+${job.added || 0} · updated ${job.updated || 0} · unchanged ${job.unchanged || 0} · errors ${job.failed || 0}`;
}

export function stageIndicatorLabel(
  scanJob: ScanStats | null,
  analysisJob: AnalysisJobStatus | null,
  genreTagJob?: GenreTagJobStatus | null,
  databaseOptimizationJob?: DatabaseOptimizationJobStatus | null,
  audioDedupJob?: AudioDedupJobStatus | null,
) {
  if (databaseOptimizationJob && ["queued", "running"].includes(databaseOptimizationJob.state)) return "Optimizing database";
  if (scanJob?.state && ["queued", "running"].includes(scanJob.state)) return "Scanning";
  if (analysisJob?.state === "running" && analysisJob.phase === "warmup") return "Warming up models";
  if (analysisJob && ["queued", "running"].includes(analysisJob.state)) return "Analyzing";
  if (genreTagJob && ["queued", "running"].includes(genreTagJob.state)) return "Writing genres";
  if (audioDedupJob && ["queued", "running"].includes(audioDedupJob.state)) return "Finding duplicates";
  if (scanJob?.state === "cancelled" || analysisJob?.state === "cancelled" || genreTagJob?.state === "cancelled" || audioDedupJob?.state === "cancelled") return "Stage stopped";
  return "No process running";
}

function analysisRuntimeLabel(job: AnalysisJobStatus) {
  if (job.classifier_keys?.[0]) {
    return job.classifier_keys[0].toUpperCase();
  }
  if (job.adapter_name === "sonara" || (job.models?.length === 1 && job.models[0] === "sonara")) {
    return "SONARA";
  }
  if (job.adapter_name === "multi" || job.models?.length) {
    const audioModels = job.models?.map(analysisModelDisplayLabel).join(", ");
    const models = audioModels || "selected models";
    const current = job.current_model ? `now ${analysisModelDisplayLabel(job.current_model)}` : models;
    return `${current} · ${job.device || `${job.device_requested} pending`}`;
  }
  const model = job.model_name || job.adapter_name;
  return `${model} · ${job.device || `${job.device_requested} pending`}`;
}

function AnalysisWarmupStatus({ job }: { job: AnalysisJobStatus }) {
  const models = job.models || [];
  const warmed = models.findIndex((model) => model === job.current_model) + 1;
  return (
    <div className="process-box">
      <div className="process-head">
        <strong>{job.state}</strong>
        <span>Warming up models</span>
      </div>
      <progress max={models.length || 1} value={warmed} />
      <div className="process-grid">
        <span>{warmed}/{models.length}</span>
        {job.current_model ? <span>{analysisModelDisplayLabel(job.current_model)}</span> : null}
        <span>{job.device || `${job.device_requested} pending`}</span>
      </div>
      <span className="analysis-muted">Loading models into memory. Track decoding has not started yet.</span>
    </div>
  );
}

function AnalysisProcessStatus({ job }: { job: AnalysisJobStatus | null }) {
  if (!job) {
    return <div className="process-box">No analysis running</div>;
  }
  const percent = calculateProgressPercent(job.processed, job.total);
  const running = isJobActive(job.state);
  if (running && job.phase === "warmup") {
    return <AnalysisWarmupStatus job={job} />;
  }
  const etaSeconds = calculateEta(running, job.avg_seconds_per_track, job.total, job.processed);
  const classifierJob = Boolean(job.classifier_keys?.length);
  const sonaraJob = job.adapter_name === "sonara" || (job.models?.length === 1 && job.models[0] === "sonara");
  return (
    <div className="process-box">
      <div className="process-head">
        <strong>{job.state}</strong>
        <span>{analysisRuntimeLabel(job)}</span>
      </div>
      <progress max={job.total || 1} value={job.processed} />
      <div className="process-grid">
        <span>{job.processed}/{job.total}</span>
        <span>ok {job.analyzed}</span>
        <span>fail {job.failed}</span>
        {job.skipped ? <span>skip {job.skipped}</span> : null}
        {sonaraJob ? <span>SONARA {job.sonara_mode === "staged" ? "Staged" : "Direct"}</span> : null}
        {sonaraJob ? <span>BatchSize {job.sonara_batch_size || job.workers || 1}</span> : null}
        {!sonaraJob && !classifierJob ? <span>Track batch {job.track_batch_size || job.workers || 1}</span> : null}
        {!sonaraJob && !classifierJob && job.inference_batch_size ? <span>Inference batch {job.inference_batch_size}</span> : null}
        {classifierJob ? <span>classifier {job.classifier_keys?.[0] || job.adapter_name}</span> : null}
        <span>{percent}%</span>
      </div>
      {job.avg_seconds_per_track != null && <span className="analysis-muted">{job.avg_seconds_per_track.toFixed(2)} s/track{etaSeconds ? ` · ETA ${formatEta(etaSeconds)}` : ""}</span>}
      {job.model_progress && <ModelProgress job={job} />}
      {job.current_path && <span className="analysis-current">Now: {basename(job.current_path)}</span>}
      {job.errors.length > 0 && <span className="analysis-error">{job.errors[0].model ? `${job.errors[0].model}: ` : ""}{job.errors[0].path}: {job.errors[0].error}</span>}
    </div>
  );
}

function AudioDedupProcessStatus({ job }: { job: AudioDedupJobStatus | null }) {
  if (!job) {
    return <div className="process-box">No duplicate search running</div>;
  }
  const percent = calculateProgressPercent(job.processed, job.total);
  const running = isJobActive(job.state);
  // Only the step in flight has a measured rate, and only it can be
  // extrapolated: the steps that follow count other things at other speeds.
  const etaSeconds = calculateEta(running, job.step_seconds_per_unit, job.total, job.processed);
  const elapsedSeconds = job.started_at == null
    ? null
    : Math.max(0, (job.finished_at ?? Date.now() / SECONDS_TO_MS) - job.started_at);
  return (
    <div className="process-box">
      <div className="process-head">
        <strong>{job.state}</strong>
        <span>{job.processed}/{job.total} · {percent}%</span>
      </div>
      <progress max={job.total || 1} value={job.processed} />
      {/* The tallies are written when the run ends, so they only state
          something once it has: during the run they would read as zero. */}
      {!running && (
        <div className="process-grid">
          <span>{job.groups} {plural(job.groups, "group", "groups")}</span>
          {/* Every group member other than the suggested keeper. */}
          <span>{job.duplicate_copies} {copiesWord(job.duplicate_copies)} to review</span>
          <span>fingerprints {job.valid_fingerprints}</span>
        </div>
      )}
      {elapsedSeconds != null && (
        <span className="analysis-muted">
          {running ? "elapsed" : "took"} {formatEta(elapsedSeconds)}
          {etaSeconds != null ? ` · ~${formatEta(etaSeconds)} left in this step` : ""}
        </span>
      )}
      {job.current_step && <span className="analysis-current">Now: {job.current_step}</span>}
      {job.error && <span className="analysis-error">{job.error}</span>}
    </div>
  );
}

type ProgressItem = NonNullable<NonNullable<AnalysisJobStatus["model_progress"]>[string]>;
type ProgressRow = { key: string; label: string; item: ProgressItem };

function ModelProgress({ job }: { job: AnalysisJobStatus }) {
  const progress = job.model_progress;
  const audioRows: ProgressRow[] = audioAnalysisModelOrder.flatMap((model) => {
    const item = progress?.[model];
    return item ? [{ key: model, label: analysisModelDisplayLabel(model), item }] : [];
  });
  const classifierRows: ProgressRow[] = Object.keys(progress || {})
    .filter((model) => !audioAnalysisModelOrder.includes(model as AnalysisModel))
    .flatMap((model) => {
      const item = progress?.[model];
      return item ? [{ key: model, label: model.toUpperCase(), item }] : [];
    });
  const rows = [...audioRows, ...classifierRows];
  if (!rows.length) return null;
  return (
    <div className="analysis-model-progress">
      {rows.map(({ key, label, item }) => (
        <span key={key}>
          {label} {item.processed}/{item.total} · ok {item.analyzed} · fail {item.failed}
        </span>
      ))}
    </div>
  );
}

function GenreTagProcessStatus({ job }: { job: GenreTagJobStatus | null }) {
  if (!job) {
    return <div className="process-box">No genre writing running</div>;
  }
  const percent = calculateProgressPercent(job.processed, job.total);
  const running = isJobActive(job.state);
  const etaSeconds = calculateEta(running, job.avg_seconds_per_track, job.total, job.processed);
  return (
    <div className="process-box">
      <div className="process-head">
        <strong>{job.state}</strong>
        <span>{job.processed}/{job.total} · {percent}%</span>
      </div>
      <progress value={job.processed} max={job.total || 1} />
      <div className="process-grid">
        <span>applied {job.applied}</span>
        <span>skipped {job.skipped}</span>
        <span>failed {job.failed}</span>
      </div>
      {job.avg_seconds_per_track != null && <span className="analysis-muted">{job.avg_seconds_per_track.toFixed(2)} s/track{etaSeconds ? ` · ETA ${formatEta(etaSeconds)}` : ""}</span>}
      {job.current_path && <span className="analysis-current">Now: {basename(job.current_path)}</span>}
      {job.errors.length > 0 && <span className="analysis-error">{job.errors[0].path}: {job.errors[0].error}</span>}
    </div>
  );
}
