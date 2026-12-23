import { useEffect, useState } from "react";
import { FolderOpen, Lock, X } from "lucide-react";

import { NumberStepper } from "./NumberStepper";
import {
  applySonaraBpmChange,
  maxSonaraBpm,
  maxSonaraBpmMin,
  minSonaraBpm,
  minSonaraBpmMax,
  sonaraBpmPresets,
  sonaraBpmRangeChoiceOf,
  type SonaraAnalysisSettings,
  type SonaraBpmRange,
  type SonaraBpmRangeChoice,
} from "./sonaraAnalysisSettings";

const bpmRangeChoices: readonly { key: SonaraBpmRangeChoice; label: string; title: string }[] = [
  ...sonaraBpmPresets.map((preset) => ({
    key: preset.key,
    label: preset.label,
    title: `${preset.label}: ${preset.bpmMin}–${preset.bpmMax} BPM`,
  })),
  { key: "custom", label: "Custom range", title: "Set the limits in the BPM Min and BPM Max fields" },
  { key: "none", label: "Don’t use", title: "SONARA tempo as is, without folding" },
];

export function SonaraAnalysisSettingsDialog({
  busy,
  stageRunning,
  sonaraSettings,
  onSonaraSettingsChange,
  sonaraBpmRange,
  sonaraBpmRangeLocked,
  onChooseSonaraStagingFolder,
  onClose,
}: {
  busy: boolean;
  stageRunning: boolean;
  sonaraSettings: SonaraAnalysisSettings;
  onSonaraSettingsChange: (value: SonaraAnalysisSettings) => void;
  // The range the next run uses: the library's once locked, else the selected one.
  sonaraBpmRange: SonaraBpmRange;
  // The library fixes its range with the first SONARA analysis; until then the
  // dialog is where it is chosen.
  sonaraBpmRangeLocked: boolean;
  onChooseSonaraStagingFolder: () => void;
  onClose: () => void;
}) {
  const disabled = busy || stageRunning;
  const activeBpmChoice = sonaraBpmRangeLocked
    ? sonaraBpmRangeChoiceOf(sonaraBpmRange)
    : sonaraSettings.bpmRange;
  const customBpmEditable = !disabled && !sonaraBpmRangeLocked && activeBpmChoice === "custom";
  const changeCustomBpm = (change: { bpmMin?: number; bpmMax?: number }) => {
    onSonaraSettingsChange({
      ...sonaraSettings,
      ...applySonaraBpmChange(sonaraSettings, change),
    });
  };

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !disabled) onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [disabled, onClose]);

  const updateStaged = (changes: Partial<SonaraAnalysisSettings["staged"]>) => {
    onSonaraSettingsChange({
      ...sonaraSettings,
      staged: { ...sonaraSettings.staged, ...changes },
    });
  };

  return (
    <div className="sonara-settings-backdrop" role="presentation">
      <section className="sonara-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="sonara-settings-title">
        <header className="dialog-title sonara-settings-title">
          <div className="sonara-settings-title-copy">
            <h2 id="sonara-settings-title">SONARA analysis settings</h2>
            <span>BPM range and file reading for SONARA analysis. It always runs on the CPU.</span>
          </div>
          <button className="icon-button sonara-settings-close-button" title="Close" aria-label="Close" disabled={disabled} onClick={onClose} type="button"><X size={16} /></button>
        </header>
        <div className="sonara-settings-body">
          <section className="settings-row" aria-labelledby="sonara-bpm-range-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="sonara-bpm-range-title">
                BPM range
                {sonaraBpmRangeLocked && <Lock size={13} aria-hidden="true" />}
                <span className={`settings-row-aside ${activeBpmChoice === "custom" ? "selected" : ""}`}>
                  {sonaraBpmRange ? `${sonaraBpmRange.bpmMin}–${sonaraBpmRange.bpmMax}` : "No range"}
                </span>
              </h3>
              <p className="settings-row-description">Choose the range SONARA brings track tempos into. Tempo detection often confuses half and double tempo (64 BPM instead of 128), so a tempo below the range is doubled, one above it is halved, and the beats and grid follow the corrected value. The presets repeat the Rekordbox and Mixed In Key windows, so BPM matches those programs. “Don’t use” leaves the SONARA tempo as is.</p>
            </div>
            <div className="settings-row-controls">
              <div className="segmented sonara-bpm-segmented" role="group" aria-label="BPM range">
                {bpmRangeChoices.map((choice) => {
                  const selected = activeBpmChoice === choice.key;
                  return <button
                    key={choice.key}
                    className={selected ? "active" : ""}
                    aria-pressed={selected}
                    disabled={disabled || sonaraBpmRangeLocked}
                    title={choice.title}
                    onClick={() => onSonaraSettingsChange({ ...sonaraSettings, bpmRange: choice.key })}
                    type="button"
                  >{choice.label}</button>;
                })}
              </div>
              <div className="sonara-settings-bpm-controls">
                <BpmBoundInput
                  label="BPM Min"
                  name="sonara-bpm-min"
                  minimum={minSonaraBpm}
                  maximum={maxSonaraBpmMin}
                  value={sonaraBpmRange?.bpmMin ?? null}
                  disabled={!customBpmEditable}
                  onCommit={(bpmMin) => changeCustomBpm({ bpmMin })}
                />
                <BpmBoundInput
                  label="BPM Max"
                  name="sonara-bpm-max"
                  minimum={minSonaraBpmMax}
                  maximum={maxSonaraBpm}
                  value={sonaraBpmRange?.bpmMax ?? null}
                  disabled={!customBpmEditable}
                  onCommit={(bpmMax) => changeCustomBpm({ bpmMax })}
                />
              </div>
              <p className="sonara-settings-bpm-hint">{sonaraBpmRangeLocked
                ? "The database has already been analyzed with this choice. To change it, reset the SONARA analysis."
                : activeBpmChoice === "custom"
                  ? "The first SONARA analysis locks this choice for the database. The range must cover an octave: BPM Max + 1 is at least 2 × BPM Min, for example 68–135."
                  : "The first SONARA analysis locks this choice for the database."}</p>
            </div>
          </section>
          <section className="settings-row" aria-labelledby="sonara-reading-title">
            <div className="settings-row-text">
              <h3 className="settings-row-title" id="sonara-reading-title">File reading</h3>
              <p className="settings-row-description">Choose where SONARA reads tracks from. Direct reads them straight from the source disk and suits a library on an SSD. Staged copies batches of tracks to a temporary folder ahead of time and analyzes them there in several processes, so a slow HDD, USB drive or network does not hold the analysis back. Staged needs a folder with free space on a fast disk, ideally an SSD; the copies are deleted after processing.</p>
            </div>
            <div className="settings-row-controls">
              <div className="segmented sonara-mode-segmented" role="group" aria-label="File reading">
                <button className={`sonara-mode-button ${sonaraSettings.mode === "direct" ? "active" : ""}`} aria-pressed={sonaraSettings.mode === "direct"} title="Analyze tracks straight from the source disk" disabled={disabled} onClick={() => onSonaraSettingsChange({ ...sonaraSettings, mode: "direct" })} type="button">Direct</button>
                <button className={`sonara-mode-button ${sonaraSettings.mode === "staged" ? "active" : ""}`} aria-pressed={sonaraSettings.mode === "staged"} title="Copy tracks to a temporary folder and analyze them there" disabled={disabled} onClick={() => onSonaraSettingsChange({ ...sonaraSettings, mode: "staged" })} type="button">Staged</button>
              </div>
              {sonaraSettings.mode === "staged" && (
                <div className="path-row sonara-staging-path-row">
                  <input name="sonara-staging-folder" value={sonaraSettings.staged.folder} readOnly placeholder="No folder for temporary copies selected" title="Folder for temporary track copies" />
                  <button className="icon-button folder-picker staging-folder-picker-button" title="Choose the folder for temporary copies" aria-label="Choose the folder for temporary copies" disabled={disabled} onClick={onChooseSonaraStagingFolder} type="button"><FolderOpen size={17} /></button>
                </div>
              )}
              {sonaraSettings.mode === "direct" ? (
                <NumberStepper label="BatchSize" hint="How many files SONARA analyzes in parallel in one call" value={sonaraSettings.directBatchSize} minimum={1} maximum={16} disabled={disabled} classPrefix="sonara-direct-batch" onChange={(directBatchSize) => onSonaraSettingsChange({ ...sonaraSettings, directBatchSize })} />
              ) : (
                <div className="sonara-stepper-grid">
                  <NumberStepper label="Processes" hint="How many SONARA processes run in parallel" value={sonaraSettings.staged.processes} minimum={1} maximum={16} disabled={disabled} classPrefix="sonara-processes" onChange={(processes) => updateStaged({ processes })} />
                  <NumberStepper label="Threads" hint="How many threads each process has" value={sonaraSettings.staged.threads} minimum={1} maximum={64} disabled={disabled} classPrefix="sonara-threads" onChange={(threads) => updateStaged({ threads })} />
                  <NumberStepper label="BatchSize" hint="How many files each process analyzes in one call" value={sonaraSettings.staged.batchSize} minimum={1} maximum={16} disabled={disabled} classPrefix="sonara-staged-batch" onChange={(batchSize) => updateStaged({ batchSize })} />
                  <NumberStepper label="StageSize" hint="How many copied tracks the temporary folder can hold at once" value={sonaraSettings.staged.stageSize} minimum={1} maximum={512} disabled={disabled} classPrefix="sonara-stage-size" onChange={(stageSize) => updateStaged({ stageSize })} />
                </div>
              )}
            </div>
          </section>
        </div>
        <footer className="sonara-settings-footer">
          <button className="sonara-settings-ok-button" title="Close" disabled={disabled} onClick={onClose} type="button">OK</button>
        </footer>
      </section>
    </div>
  );
}

// A range bound typed freely and applied on blur or Enter: clamping on every
// keystroke would turn the first digit of 48 into the lower limit.
function BpmBoundInput({
  label,
  name,
  minimum,
  maximum,
  value,
  disabled,
  onCommit,
}: {
  label: string;
  name: string;
  minimum: number;
  maximum: number;
  value: number | null;
  disabled: boolean;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const parsed = Number(draft);
    setDraft(null);
    // An emptied or unreadable field keeps the bound it had.
    if (draft.trim() !== "" && Number.isFinite(parsed)) onCommit(parsed);
  };
  return (
    <label>{label}<input
      name={name}
      type="number"
      min={minimum}
      max={maximum}
      value={draft ?? value ?? ""}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    /></label>
  );
}
