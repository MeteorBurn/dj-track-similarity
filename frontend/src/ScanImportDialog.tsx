import { useEffect } from "react";
import { FolderOpen, X } from "lucide-react";

import { NumberStepper } from "./NumberStepper";
import { scanBitDepths, scanFormats, scanSampleRates, type ScanImportSettings } from "./scanImportSettings";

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

  const filterChip = (key: string | number, label: string, name: string, selected: boolean, onToggle: () => void) => (
    <button
      key={key}
      className={`scan-import-format-chip ${selected ? "selected" : ""}`}
      aria-pressed={selected}
      disabled={disabled}
      title={`${selected ? "Exclude" : "Include"} ${name}`}
      onClick={onToggle}
      type="button"
    >{label}</button>
  );

  // The last selected value stays on: an empty filter would load nothing.
  const toggleOption = (field: "selectedBitDepths" | "selectedSampleRates", options: readonly number[], option: number) => {
    const next = options.filter((value) => settings[field].includes(value) !== (value === option));
    if (next.length) onSettingsChange({ ...settings, [field]: next });
  };

  const selectedFormatCount = settings.selectedFormats.length;

  return (
    <div className="scan-import-backdrop" role="presentation">
      <section className="scan-import-dialog" role="dialog" aria-modal="true" aria-labelledby="scan-import-title">
        <header className="dialog-title scan-import-title">
          <div className="scan-import-title-copy">
            <h2 id="scan-import-title">Track import settings</h2>
            <span>The folder, formats, quality and duration of the tracks that enter the database.</span>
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
                {scanFormats.map((format) => filterChip(
                  format.key,
                  format.label,
                  format.label,
                  settings.selectedFormats.includes(format.key),
                  () => toggleFormat(format.key),
                ))}
              </div>
            </div>
          </section>
          <section className="settings-row" aria-labelledby="scan-quality-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="scan-quality-title">Audio quality</h3>
              <p className="settings-row-description">Choose the bit depths and sample rates to load into the database. Lossy files such as MP3 have no bit depth, so only the sample rate applies to them.</p>
            </div>
            <div className="settings-row-controls scan-import-quality">
              <div className="scan-import-quality-group" role="group" aria-labelledby="scan-bit-depth-label">
                <span id="scan-bit-depth-label">Bit depth</span>
                <div className="scan-import-bit-depths">
                  {scanBitDepths.map((depth) => filterChip(
                    depth,
                    String(depth),
                    `${depth}-bit`,
                    settings.selectedBitDepths.includes(depth),
                    () => toggleOption("selectedBitDepths", scanBitDepths, depth),
                  ))}
                </div>
              </div>
              <div className="scan-import-quality-group" role="group" aria-labelledby="scan-sample-rate-label">
                <span id="scan-sample-rate-label">Sample rate, kHz</span>
                <div className="scan-import-sample-rates">
                  {scanSampleRates.map((rate) => filterChip(
                    rate,
                    String(rate / 1000),
                    `${rate / 1000} kHz`,
                    settings.selectedSampleRates.includes(rate),
                    () => toggleOption("selectedSampleRates", scanSampleRates, rate),
                  ))}
                </div>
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
