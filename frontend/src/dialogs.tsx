import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BookOpen, ScrollText, X } from "lucide-react";
import type { AnalysisJobStatus, AudioDedupJobStatus, DatabaseOptimizationJobStatus, DatabaseValidationJobStatus, GenreTagJobStatus, ScanStats } from "./api";
import type { ConfirmationRequest } from "./confirmation";
import type { ActivityEvent, ProcessLogKind } from "./jobUi";
import { UnifiedLog } from "./jobUi";

/** Focuses the dialog while it is open and gives the focus back when it closes. */
function useDialogFocus() {
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  return dialogRef;
}

/** The guide pages, in a frame. The next page loads in a hidden frame of its own and takes the place
 * of the open one when it is ready, so no half-drawn page is ever seen. A key pressed inside
 * a frame never reaches this document, so the page itself reports Escape. */
export function GuideDialog({ page, onPage, onOpenSet, onClose, onPlaying }: {
  page: string;
  onPage: (page: string) => void;
  onOpenSet: () => void;
  onClose: () => void;
  onPlaying: () => void;
}) {
  const dialogRef = useDialogFocus();
  const closeRef = useRef<HTMLButtonElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [open, setOpen] = useState({ id: 0, page });
  const [next, setNext] = useState<typeof open | null>(open);

  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow || event.data?.source !== "djts-set") return;
      if (event.data.type === "close") onClose();
      else if (event.data.type === "page") setNext({ id: (next ?? open).id + 1, page: event.data.page });
      else if (event.data.type === "set") {
        onClose();
        onOpenSet();
      } else if (event.data.type === "playing") onPlaying();
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  });

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Tab" && event.shiftKey) {
      event.preventDefault();
      frameRef.current?.focus();
    }
  }

  return (
    <div className="log-frame-backdrop" onClick={onClose}>
      <section ref={dialogRef} className="log-frame-dialog guide-dialog" role="dialog" aria-modal="true" aria-labelledby="guide-title"
        tabIndex={-1} onKeyDown={handleKeyDown} onClick={(event) => event.stopPropagation()}>
        <header className="log-frame-title">
          <BookOpen size={19} aria-hidden="true" />
          <h2 id="guide-title">Guide</h2>
          <button ref={closeRef} className="icon-button" title="Close guide (Esc)" aria-label="Close guide" onClick={onClose} type="button">
            <X size={16} />
          </button>
        </header>
        <div className="guide-frames">
          {(next && next.id !== open.id ? [open, next] : [open]).map((frame) => (
            <iframe key={frame.id} ref={frame.id === open.id ? frameRef : null} src={`/set/${frame.page}`} aria-label="Guide pages"
              className={frame.id === next?.id ? "loading" : undefined}
              onLoad={(event) => {
                setOpen(frame);
                setNext(null);
                onPage(frame.page.split("#")[0]);
                event.currentTarget.contentWindow?.focus();
              }} />
          ))}
        </div>
        <span tabIndex={0} aria-hidden="true" onFocus={() => closeRef.current?.focus()} />
      </section>
    </div>
  );
}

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
  const dialogRef = useDialogFocus();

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
