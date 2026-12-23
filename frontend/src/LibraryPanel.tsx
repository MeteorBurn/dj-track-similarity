import { ChevronsLeft, ChevronsRight, CopyX, Database, FlaskConical, FolderOpen, Minus, Plus, RefreshCcw, Save, Settings2, ShieldCheck, Trash2, Zap } from "lucide-react";
import { AnalysisModel } from "./api";
import { analysisModelDisplayLabel, mlAnalysisModelOrder, type AnalysisSelection, type StageSelection } from "./analysisSelection";

type LibraryHelpText = {
  databasePath: string;
  refreshTags: string;
  clearDatabase: string;
  sonaraAnalyze: string;
  maestAnalyze: string;
  muqAnalyze: string;
  clapAnalyze: string;
  writeMaestGenres: string;
  analyzeLimit: string;
};

const modelDescriptions: Record<AnalysisModel, string> = {
  sonara: "MIR and DSP analyzer",
  maest: "analysis and genre classification",
  mert_v2: "analysis of key, timbre, rhythm, groove",
  sheetsage2: "tempo, rhythm, phrases, melody, form",
  muq: "analysis of transients, instruments, vocals",
  mulan: "text search by mood, vibe, style, instruments",
  clap: "text search for sound traits and acoustic events"
};

type StageAction = {
  title: string;
  onClick: () => void;
  className: string;
};

export function LibraryPanel({
  collapsed,
  onToggleCollapsed,
  databasePath,
  onChooseDatabase,
  busy,
  stageRunning,
  audioDedupRunning,
  hasTracks,
  libraryTrackCount,
  maestGenreTrackCount,
  analysisLimit,
  onAnalysisLimitChange,
  helpText,
  onOpenScanDialog,
  onOpenSonaraSettingsDialog,
  onOpenMLSettingsDialog,
  onRefreshTags,
  onWriteMaestGenres,
  onClearDatabase,
  onValidateDatabase,
  onOpenAudioDedup,
  rhythmLabRunning,
  onLaunchRhythmLab,
  analysisCounts,
  selectedStages,
  onToggleStage,
  scanRootSelected,
  onStart,
  onResetAnalysis,
}: {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  databasePath: string | null;
  onChooseDatabase: () => void;
  busy: boolean;
  stageRunning: boolean;
  audioDedupRunning: boolean;
  hasTracks: boolean;
  libraryTrackCount: number;
  maestGenreTrackCount: number;
  analysisLimit: number;
  onAnalysisLimitChange: (value: number) => void;
  helpText: LibraryHelpText;
  onOpenScanDialog: () => void;
  onOpenSonaraSettingsDialog: () => void;
  onOpenMLSettingsDialog: () => void;
  onRefreshTags: () => void;
  onWriteMaestGenres: () => void;
  onClearDatabase: () => void;
  onValidateDatabase: () => void;
  onOpenAudioDedup: () => void;
  rhythmLabRunning: boolean;
  onLaunchRhythmLab: () => void;
  analysisCounts: Record<AnalysisSelection, number>;
  selectedStages: StageSelection[];
  onToggleStage: (stage: StageSelection) => void;
  scanRootSelected: boolean;
  onStart: () => void;
  onResetAnalysis: (adapter: AnalysisModel) => void;
}) {
  const stagesDisabled = busy || stageRunning;
  // This button opens the review, it does not start anything, so a dedup scan
  // of its own must not lock the reviewer out of watching it. Another stage
  // still does: a scan cannot start while the library is busy elsewhere.
  const audioDedupDisabled = busy || !hasTracks || (stageRunning && !audioDedupRunning);
  const isSelected = (stage: StageSelection) => selectedStages.includes(stage);

  const stageRow = ({
    stage,
    title,
    description,
    count,
    disabled,
    action,
  }: {
    stage: StageSelection;
    title: string;
    description: string;
    count: number;
    disabled?: boolean;
    action: StageAction;
  }) => (
    <div className="stage-row" key={stage}>
      <span className="stage-check">
        <input
          className="stage-checkbox"
          name={`library-stage-${stage}`}
          type="checkbox"
          aria-label={`${title} selected`}
          checked={isSelected(stage)}
          disabled={stagesDisabled || disabled}
          onChange={() => onToggleStage(stage)}
        />
      </span>
      <span className="stage-name">
        <span className="stage-title">{title}</span>
        <span className="stage-description">{description}</span>
      </span>
      <span className="stage-count">{count}</span>
      <button className={`icon-button stop-button stage-action-button ${action.className}`} disabled={stagesDisabled} title={action.title} onClick={action.onClick} type="button">
        <Trash2 size={16} />
      </button>
    </div>
  );

  const modelRow = (model: AnalysisModel) => stageRow({
    stage: model,
    title: analysisModelDisplayLabel(model),
    description: modelDescriptions[model],
    count: analysisCounts[model] || 0,
    disabled: model !== "sonara" && analysisCounts.sonara < 1,
    action: {
      title: `Reset ${analysisModelDisplayLabel(model)}`,
      onClick: () => onResetAnalysis(model),
      className: `${model}-reset-button`,
    },
  });

  const missingScanFolder = isSelected("database") && !scanRootSelected;
  const warnings: string[] = [];
  if (missingScanFolder) warnings.push("Set the music folder in the import settings.");
  const startDisabled = stagesDisabled || !selectedStages.length || missingScanFolder;

  if (collapsed) {
    // Collapsed, the panel is a rail: one control, and the whole strip is that
    // control, so the target is the width of the column rather than an icon.
    return (
      <aside className="panel library-panel collapsed">
        <button
          className="panel-rail"
          title="Expand “Database and analysis”"
          aria-label="Expand “Database and analysis”"
          aria-expanded={false}
          onClick={onToggleCollapsed}
          type="button"
        >
          <ChevronsRight size={17} />
          <span className="panel-rail-label">1. Database and analysis</span>
        </button>
      </aside>
    );
  }

  return (
    <aside className="panel library-panel">
      <div className="panel-title">
        <FolderOpen size={18} />
        <h2>1. Database and analysis</h2>
        <button
          className="icon-button panel-collapse-button"
          title="Collapse “Database and analysis” to give the space to the library and search"
          aria-label="Collapse “Database and analysis”"
          aria-expanded
          onClick={onToggleCollapsed}
          type="button"
        >
          <ChevronsLeft size={17} />
        </button>
      </div>

      <div className="library-panel-body">
        <div className="stage-section-description">
          <span>Database</span>
          <small>Path to the SQLite library, and loading new tracks from disk.</small>
        </div>
        <div className="path-row database-path-row">
          <input name="database-path" value={databasePath || ""} readOnly placeholder="Choose a SQLite database" title={helpText.databasePath} />
          <button className="icon-button folder-picker database-picker-button" title="Choose a SQLite database" aria-label="Choose a SQLite database" disabled={stagesDisabled} onClick={onChooseDatabase} type="button"><Database size={22} /></button>
        </div>

        <div className="stage-card database-stage">
          <div className="stage-actions">
            {stageRow({
              stage: "database",
              title: "DATABASE",
              description: "Loads new tracks from the selected folder.",
              count: libraryTrackCount,
              action: {
                title: "Clear the database",
                onClick: onClearDatabase,
                className: "database-clear-button",
              },
            })}
          </div>
          <button className="stage-settings-button" title="Open the track import settings" disabled={stagesDisabled || !databasePath} onClick={onOpenScanDialog} type="button"><Settings2 size={15} />Track import settings</button>
        </div>

        <div className="stage-section-description">
          <span>Tools</span>
          <small>Quick actions on the whole library: tags, genres, validation, duplicates, Rhythm Lab.</small>
        </div>
        <div className="library-tools-row">
          <button className="icon-button refresh-tags-button" disabled={stagesDisabled || !hasTracks} title="Refresh tags" aria-label="Refresh tags" onClick={onRefreshTags} type="button"><RefreshCcw size={16} />Refresh Tags</button>
          <button className="icon-button genre-save-button" disabled={stagesDisabled || !maestGenreTrackCount} title="Save genres" aria-label="Save genres" onClick={onWriteMaestGenres} type="button"><Save size={16} />Save Genres</button>
          <button className="icon-button database-validation-button" disabled={stagesDisabled || !hasTracks} title="Validate the database" aria-label="Validate the database" onClick={onValidateDatabase} type="button"><ShieldCheck size={16} />Validate DB</button>
          <button className={`icon-button rhythm-lab-button ${rhythmLabRunning ? "active" : ""}`} disabled={busy} title={rhythmLabRunning ? "Open Rhythm Lab" : "Start Rhythm Lab"} aria-label={rhythmLabRunning ? "Open Rhythm Lab" : "Start Rhythm Lab"} aria-pressed={rhythmLabRunning} onClick={onLaunchRhythmLab} type="button"><FlaskConical size={16} />Rhythm-Lab</button>
          <button className={`icon-button audio-dedup-button ${audioDedupRunning ? "active" : ""}`} disabled={audioDedupDisabled} title="Find and review duplicates" aria-label="Find and review duplicates" onClick={onOpenAudioDedup} type="button"><CopyX size={16} />Audio Dedup</button>
        </div>

        <div className="stage-section-description">
          <span>Sonara</span>
          <small>The main track analysis: tempo, key, rhythm and structure. One run processes the checked stages and skips finished results.</small>
        </div>
        <div className="stage-card sonara-stage">
          <div className="stage-actions">
            {stageRow({
              stage: "sonara",
              title: "SONARA",
              description: modelDescriptions.sonara,
              count: analysisCounts.sonara,
              disabled: !hasTracks,
              action: {
                title: "Reset SONARA",
                onClick: () => onResetAnalysis("sonara"),
                className: "sonara-reset-button",
              },
            })}
          </div>
          <button className="stage-settings-button" title="Open the SONARA analysis settings" disabled={stagesDisabled} onClick={onOpenSonaraSettingsDialog} type="button"><Settings2 size={15} />SONARA analysis settings</button>
        </div>

        <div className="stage-section-description">
          <span>ML models</span>
          <small>Choose the ways to analyze the sound.</small>
        </div>
        <div className="stage-card ml-stage">
          <div className="stage-actions">{mlAnalysisModelOrder.map(modelRow)}</div>
          <button className="stage-settings-button" title="Open the ML model analysis settings" disabled={stagesDisabled} onClick={onOpenMLSettingsDialog} type="button"><Settings2 size={15} />ML model analysis settings</button>
        </div>

        <div className="worker-control analysis-limit" title={helpText.analyzeLimit}>
          <span>Track limit</span>
          <div className="stepper">
            <button className="icon-button analysis-limit-decrement-button" title="Decrease the track limit" aria-label="Decrease the track limit" disabled={stagesDisabled || analysisLimit <= 0} onClick={() => onAnalysisLimitChange(Math.max(0, analysisLimit - 1))} type="button"><Minus size={15} /></button>
            <input name="analysis-limit" type="number" min={0} max={100000} value={analysisLimit} aria-label="Track limit: 0 = all tracks; applied separately to each analysis stage" onChange={(event) => onAnalysisLimitChange(Math.min(100000, Math.max(0, Number(event.target.value) || 0)))} />
            <button className="icon-button analysis-limit-increment-button" title="Increase the track limit" aria-label="Increase the track limit" disabled={stagesDisabled || analysisLimit >= 100000} onClick={() => onAnalysisLimitChange(Math.min(100000, analysisLimit + 1))} type="button"><Plus size={15} /></button>
          </div>
          <small>0 = all tracks; applied separately to each analysis stage</small>
        </div>
      </div>

      {warnings.length > 0 && (
        <ul className="stage-start-warnings" role="alert">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      )}
      <button
        className="stage-start-button"
        title="Run the checked stage"
        disabled={startDisabled}
        onClick={onStart}
        type="button"
      >
        <Zap size={18} />
        Start
      </button>
    </aside>
  );
}
