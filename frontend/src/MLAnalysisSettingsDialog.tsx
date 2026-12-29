import { useEffect } from "react";
import { FolderOpen, X } from "lucide-react";

import { NumberStepper } from "./NumberStepper";
import type { MLAnalysisSettings } from "./mlAnalysisSettings";

type DeviceMode = "auto" | "cpu" | "cuda";

const deviceChoices: readonly { key: DeviceMode; title: string }[] = [
  { key: "auto", title: "CUDA if available, otherwise CPU" },
  { key: "cpu", title: "The main processor, works on any PC" },
  { key: "cuda", title: "NVIDIA graphics card" },
];

export function MLAnalysisSettingsDialog({
  busy,
  stageRunning,
  hasTracks,
  mlSettings,
  onMLSettingsChange,
  onChooseMLStagingFolder,
  analysisDevice,
  onAnalysisDeviceChange,
  analysisTrackBatchSize,
  maxAnalysisTrackBatchSize,
  onAnalysisTrackBatchSizeChange,
  analysisInferenceBatchSize,
  maxAnalysisInferenceBatchSize,
  onAnalysisInferenceBatchSizeChange,
  onClose,
}: {
  busy: boolean;
  stageRunning: boolean;
  hasTracks: boolean;
  mlSettings: MLAnalysisSettings;
  onMLSettingsChange: (value: MLAnalysisSettings) => void;
  onChooseMLStagingFolder: () => void;
  analysisDevice: DeviceMode;
  onAnalysisDeviceChange: (value: DeviceMode) => void;
  analysisTrackBatchSize: number;
  maxAnalysisTrackBatchSize: number;
  onAnalysisTrackBatchSizeChange: (value: number) => void;
  analysisInferenceBatchSize: number;
  maxAnalysisInferenceBatchSize: number;
  onAnalysisInferenceBatchSizeChange: (value: number) => void;
  onClose: () => void;
}) {
  const disabled = busy || stageRunning;
  // Track/Inference batch size only mean anything once there is something to
  // batch; every other field here (device, mode, staging) can be set up front.
  const batchDisabled = disabled || !hasTracks;

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !disabled) onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [disabled, onClose]);

  const updateStaged = (changes: Partial<MLAnalysisSettings["staged"]>) => {
    onMLSettingsChange({
      ...mlSettings,
      staged: { ...mlSettings.staged, ...changes },
    });
  };

  return (
    <div className="ml-settings-backdrop" role="presentation">
      <section className="ml-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="ml-settings-title">
        <header className="dialog-title ml-settings-title">
          <div className="ml-settings-title-copy">
            <h2 id="ml-settings-title">ML model analysis settings</h2>
            <span>Device, file reading and batch sizes for MAEST, MERT-v2, SHEETSAGE-v2, MuQ, MuLan and CLAP.</span>
          </div>
          <button className="icon-button ml-settings-close-button" title="Close" aria-label="Close" disabled={disabled} onClick={onClose} type="button"><X size={16} /></button>
        </header>
        <div className="ml-settings-body">
          <section className="settings-row" aria-labelledby="ml-device-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="ml-device-title">Device</h3>
              <p className="settings-row-description">Choose the device the ML models analyze tracks on. CPU works on any computer, but slowly. GPU (CUDA) runs the calculations on the graphics card and processes a library several times faster. CUDA needs an NVIDIA card and an NVIDIA driver with CUDA 13 support; a separate CUDA Toolkit is not needed. AUTO picks CUDA if available, otherwise CPU.</p>
            </div>
            <div className="settings-row-controls">
              <div className="segmented" role="group" aria-label="Device">{deviceChoices.map((device) => <button key={device.key} className={analysisDevice === device.key ? "active" : ""} aria-pressed={analysisDevice === device.key} title={device.title} disabled={disabled} onClick={() => onAnalysisDeviceChange(device.key)} type="button">{device.key.toUpperCase()}</button>)}</div>
            </div>
          </section>
          <section className="settings-row" aria-labelledby="ml-reading-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="ml-reading-title">File reading</h3>
              <p className="settings-row-description">Choose where the models read tracks from. Direct reads them straight from the source disk and suits a library on an SSD. Staged copies batches of tracks to a temporary folder ahead of time and prepares them while the models process the previous ones, so the graphics card does not sit idle when the library is on an HDD, USB drive or network. Staged needs a folder with free space on a fast disk, ideally an SSD; the copies are deleted after processing.</p>
            </div>
            <div className="settings-row-controls">
              <div className="segmented ml-mode-segmented" role="group" aria-label="File reading">
                <button className={`ml-mode-button ${mlSettings.mode === "direct" ? "active" : ""}`} aria-pressed={mlSettings.mode === "direct"} title="Decode tracks straight from the source disk" disabled={disabled} onClick={() => onMLSettingsChange({ ...mlSettings, mode: "direct" })} type="button">Direct</button>
                <button className={`ml-mode-button ${mlSettings.mode === "staged" ? "active" : ""}`} aria-pressed={mlSettings.mode === "staged"} title="Copy tracks to a temporary folder and decode them there" disabled={disabled} onClick={() => onMLSettingsChange({ ...mlSettings, mode: "staged" })} type="button">Staged</button>
              </div>
              {mlSettings.mode === "staged" && (
                <>
                  <div className="path-row ml-staging-path-row">
                    <input name="ml-staging-folder" value={mlSettings.staged.folder} readOnly placeholder="No folder for temporary copies selected" title="Folder for temporary track copies" />
                    <button className="icon-button folder-picker ml-staging-folder-picker-button" title="Choose the folder for temporary copies" aria-label="Choose the folder for temporary copies" disabled={disabled} onClick={onChooseMLStagingFolder} type="button"><FolderOpen size={17} /></button>
                  </div>
                  <div className="ml-staged-settings-grid">
                    <NumberStepper label="Workers" hint="How many tracks are copied and decoded in parallel" value={mlSettings.staged.workers} minimum={1} maximum={16} disabled={disabled} classPrefix="ml-workers" onChange={(workers) => updateStaged({ workers })} />
                    <NumberStepper label="StageSize" hint="How many copied tracks the temporary folder can hold at once" value={mlSettings.staged.stageSize} minimum={1} maximum={512} disabled={disabled} classPrefix="ml-stage-size" onChange={(stageSize) => updateStaged({ stageSize })} />
                  </div>
                </>
              )}
            </div>
          </section>
          <section className="settings-row" aria-labelledby="ml-batch-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="ml-batch-title">Batch sizes</h3>
              <p className="settings-row-description">Choose how many tracks and audio segments to process in one step. Track batch sets how many tracks are decoded and held in RAM at once; Inference batch sets how many audio segments the model processes in one pass. Larger values usually speed up the analysis but need more RAM and video memory; lower them if memory runs short. Both settings work the same in Direct and Staged.{hasTracks ? "" : " They become available once the database has tracks."}</p>
            </div>
            <div className="settings-row-controls">
              <div className="ml-settings-batch-grid">
                <NumberStepper label="Track batch" hint="How many tracks are decoded and held in memory in one step" value={analysisTrackBatchSize} minimum={1} maximum={maxAnalysisTrackBatchSize} disabled={batchDisabled} classPrefix="analysis-track-batch" onChange={onAnalysisTrackBatchSizeChange} />
                <NumberStepper label="Inference batch" hint="How many audio segments the model processes in one pass. More is usually faster but takes more video memory" value={analysisInferenceBatchSize} minimum={1} maximum={maxAnalysisInferenceBatchSize} disabled={batchDisabled} classPrefix="analysis-inference-batch" onChange={onAnalysisInferenceBatchSizeChange} />
              </div>
            </div>
          </section>
        </div>
        <footer className="ml-settings-footer">
          <button className="ml-settings-ok-button" title="Close" disabled={disabled} onClick={onClose} type="button">OK</button>
        </footer>
      </section>
    </div>
  );
}
