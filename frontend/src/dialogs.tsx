import { useEffect, useRef, type KeyboardEvent } from "react";
import { ScrollText, X } from "lucide-react";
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
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const dialog = event.currentTarget;
    const controls = dialog.querySelectorAll<HTMLElement>("button:enabled, input, select, summary, [tabindex='0']");
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.target === dialog || event.target === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }

  return (
    <div className="log-frame-backdrop" onClick={onClose}>
      <section ref={dialogRef} className="log-frame-dialog" role="dialog" aria-modal="true" aria-labelledby="log-frame-title"
        tabIndex={-1} onKeyDown={handleKeyDown} onClick={(event) => event.stopPropagation()}>
        <header className="log-frame-title">
          <ScrollText size={19} aria-hidden="true" />
          <h2 id="log-frame-title">Log</h2>
          <button className="icon-button" title="Close log (Esc)" aria-label="Close log" onClick={onClose} type="button">
            <X size={16} />
          </button>
        </header>
        <UnifiedLog
          processKind={processLogKind}
          scanJob={scanJob}
          analysisJob={analysisJob}
          genreTagJob={genreTagJob}
          databaseValidationJob={databaseValidationJob}
          databaseOptimizationJob={databaseOptimizationJob}
          audioDedupJob={audioDedupJob}
          events={activityLog}
        />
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
