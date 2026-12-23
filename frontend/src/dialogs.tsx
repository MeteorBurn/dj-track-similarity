import { useEffect } from "react";
import { X } from "lucide-react";
import type { AnalysisJobStatus, AudioDedupJobStatus, DatabaseOptimizationJobStatus, DatabaseValidationJobStatus, GenreTagJobStatus, ScanStats } from "./api";
import type { ConfirmationRequest } from "./confirmation";
import type { ActivityEvent, ProcessLogKind } from "./jobUi";
import { UnifiedLog } from "./jobUi";

export function LogFrameDialog({
  processLogKind,
  scanJob,
  analysisJob,
  genreTagJob,
  databaseValidationJob,
  databaseOptimizationJob,
  audioDedupJob,
  activityLog,
  onClose
}: {
  processLogKind: ProcessLogKind;
  scanJob: ScanStats | null;
  analysisJob: AnalysisJobStatus | null;
  genreTagJob: GenreTagJobStatus | null;
  databaseValidationJob: DatabaseValidationJobStatus | null;
  databaseOptimizationJob: DatabaseOptimizationJobStatus | null;
  audioDedupJob: AudioDedupJobStatus | null;
  activityLog: ActivityEvent[];
  onClose: () => void;
}) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div className="log-frame-backdrop" onClick={onClose}>
      <section className="log-frame-dialog" role="dialog" aria-modal="true" aria-labelledby="log-frame-title" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-title log-frame-title">
          <div>
            <h2 id="log-frame-title">Log</h2>
            <span>Interface, scan, analysis and genre writing events</span>
          </div>
          <button className="icon-button close-log-frame-button" title="Close log" aria-label="Close log" onClick={onClose} type="button">
            <X size={16} />
          </button>
        </div>
        <div className="log-frame-content">
          <UnifiedLog
            processKind={processLogKind}
            scanJob={scanJob}
            analysisJob={analysisJob}
            genreTagJob={genreTagJob}
            databaseValidationJob={databaseValidationJob}
            databaseOptimizationJob={databaseOptimizationJob}
            audioDedupJob={audioDedupJob}
            events={activityLog}
            className="log-frame-panel"
          />
        </div>
      </section>
    </div>
  );
}

export function ConfirmationDialog({
  request,
  onConfirm,
  onCancel
}: {
  request: ConfirmationRequest;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="confirmation-backdrop" role="presentation">
      <div className="confirmation-dialog" role="dialog" aria-modal="true" aria-labelledby="confirmation-title">
        <h2 id="confirmation-title">{request.title}</h2>
        <p>{request.message}</p>
        <div className="confirmation-actions">
          <button className="confirmation-cancel-button" title="Cancel the action" type="button" onClick={onCancel}>No</button>
          <button className="confirmation-confirm-button" title="Confirm the action" type="button" onClick={onConfirm}>Yes</button>
        </div>
      </div>
    </div>
  );
}
