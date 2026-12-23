import { useEffect } from "react";
import { FolderOpen, X } from "lucide-react";

import { NumberStepper } from "./NumberStepper";
import { scanFormats, type ScanImportSettings } from "./scanImportSettings";

export function ScanImportDialog({
  settings,
  onSettingsChange,
  busy,
  stageRunning,
  maxWorkers,
  onChooseFolder,
  onClose,
}: {
  settings: ScanImportSettings;
  onSettingsChange: (settings: ScanImportSettings) => void;
  busy: boolean;
  stageRunning: boolean;
  maxWorkers: number;
  onChooseFolder: () => Promise<string | null>;
  onClose: () => void;
}) {
  const disabled = busy || stageRunning;

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !disabled) onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [disabled, onClose]);

  const chooseFolder = async () => {
    const root = await onChooseFolder();
    if (root) onSettingsChange({ ...settings, root });
  };

  const toggleFormat = (key: string) => {
    onSettingsChange({
      ...settings,
      selectedFormats: settings.selectedFormats.includes(key)
        ? settings.selectedFormats.filter((format) => format !== key)
        : [...settings.selectedFormats, key],
    });
  };

  const formatChip = (format: (typeof scanFormats)[number]) => {
    const selected = settings.selectedFormats.includes(format.key);
    return <button
      key={format.key}
      className={`scan-import-format-chip ${selected ? "selected" : ""}`}
      aria-pressed={selected}
      disabled={disabled}
      title={`${selected ? "Exclude" : "Include"} ${format.label}`}
      onClick={() => toggleFormat(format.key)}
      type="button"
    >{format.label}</button>;
  };

  const selectedFormatCount = settings.selectedFormats.length;

  return (
    <div className="scan-import-backdrop" role="presentation">
      <section className="scan-import-dialog" role="dialog" aria-modal="true" aria-labelledby="scan-import-title">
        <header className="dialog-title scan-import-title">
          <div className="scan-import-title-copy">
            <h2 id="scan-import-title">Track import settings</h2>
            <span>The folder, formats and duration of the tracks that enter the database.</span>
          </div>
          <button className="icon-button scan-import-close-button" title="Close" aria-label="Close" disabled={disabled} onClick={onClose} type="button"><X size={16} /></button>
        </header>
        <div className="scan-import-body">
          <section className="settings-row" aria-labelledby="scan-root-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="scan-root-title">Music folder</h3>
              <p className="settings-row-description">Choose the music folder to load tracks from. The scan is recursive: all subfolders are included.</p>
            </div>
            <div className="settings-row-controls">
              <div className="path-row">
                <input name="scan-root" value={settings.root} readOnly placeholder="No folder selected" aria-label="Music folder" title={settings.root || undefined} />
                <button className="icon-button folder-picker scan-import-folder-button" title="Choose folder" aria-label="Choose folder" disabled={disabled} onClick={() => void chooseFolder()} type="button"><FolderOpen size={17} /></button>
              </div>
            </div>
          </section>
          <section className="settings-row" aria-labelledby="scan-formats-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="scan-formats-title">
                File formats
                <span className="settings-row-aside">{selectedFormatCount} of {scanFormats.length}</span>
              </h3>
              <p className="settings-row-description">Choose the file formats to load into the database. The scan skips files in any other format.</p>
            </div>
            <div className="settings-row-controls">
              <div className="scan-import-formats" role="group" aria-label="File formats">
                {scanFormats.map(formatChip)}
              </div>
            </div>
          </section>
          <section className="settings-row" aria-labelledby="scan-duration-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="scan-duration-title">Duration</h3>
              <p className="settings-row-description">Set the minimum and maximum track duration in seconds. Shorter or longer files, such as jingles or recordings of whole mixes, are left out of the database.</p>
            </div>
            <div className="settings-row-controls">
              <div className="scan-import-settings">
                <label>Min, sec<input name="scan-min-duration" type="number" min={1} value={settings.minDurationSeconds} disabled={disabled} onChange={(event) => onSettingsChange({ ...settings, minDurationSeconds: event.target.value })} /></label>
                <label>Max, sec<input name="scan-max-duration" type="number" min={1} value={settings.maxDurationSeconds} disabled={disabled} onChange={(event) => onSettingsChange({ ...settings, maxDurationSeconds: event.target.value })} /></label>
              </div>
            </div>
          </section>
          <section className="settings-row" aria-labelledby="scan-speed-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="scan-speed-title">Scan speed</h3>
              <p className="settings-row-description">Choose how many files are read in parallel. More parallel reads speed up loading, especially from an SSD; on an HDD the gain is usually smaller.</p>
            </div>
            <div className="settings-row-controls">
              <NumberStepper label="Workers" hint="How many files are read in parallel" value={settings.workers} minimum={1} maximum={maxWorkers} disabled={disabled} classPrefix="scan-import-workers" onChange={(workers) => onSettingsChange({ ...settings, workers })} />
            </div>
          </section>
        </div>
        <footer className="scan-import-footer">
          <button className="scan-import-ok-button" title="Close" disabled={disabled} onClick={onClose} type="button">OK</button>
        </footer>
      </section>
    </div>
  );
}
