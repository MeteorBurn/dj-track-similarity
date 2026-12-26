import { ChartScatter, ChevronDown, LoaderCircle, Search, Shuffle } from "lucide-react";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { SonaraMixerWeights, SonaraModifiers } from "./api";
import type { SearchFiltersState, SearchHelpText } from "./SearchPlaylistPanel";
import { EmbeddingLayerSelect } from "./EmbeddingLayerSelect";
import type { ClusterMapState } from "./useClusterMap";
import type { EmbeddingLayerState } from "./useEmbeddingLayers";
import {
  seedSearchModels,
  seedSearchModelPresentation,
  type SeedSearchModel
} from "./searchSurfaceState";

export function SimilaritySearchTab({
  layerState,
  model,
  hasSonaraResults,
  onModelChange,
  currentAnalysisCount,
  busy,
  hasSeeds,
  randomTrackBusy,
  pending,
  error,
  filters,
  setFilters,
  helpText,
  onSearch,
  onAddRandomTrack,
  clusterMap
}: {
  layerState: EmbeddingLayerState;
  model: SeedSearchModel;
  hasSonaraResults: boolean;
  onModelChange: (value: SeedSearchModel) => void;
  currentAnalysisCount: number;
  busy: boolean;
  hasSeeds: boolean;
  randomTrackBusy: boolean;
  pending: boolean;
  error: string;
  filters: SearchFiltersState;
  setFilters: Dispatch<SetStateAction<SearchFiltersState>>;
  helpText: SearchHelpText;
  onSearch: () => void;
  onAddRandomTrack: () => void;
  clusterMap: ClusterMapState;
}) {
  const { label, title, description } = seedSearchModelPresentation[model];
  const showSonara = model === "sonara";
  const [mixerOpen, setMixerOpen] = useState(!hasSonaraResults);
  const [modifiersOpen, setModifiersOpen] = useState(false);

  useEffect(() => {
    if (hasSonaraResults) {
      setMixerOpen(false);
      setModifiersOpen(false);
    }
  }, [hasSonaraResults]);

  const missingReason = layerState.layered && layerState.loading
    ? `Loading ${label} layer coverage…`
    : layerState.layered && layerState.error
      ? layerState.error
      : currentAnalysisCount > 0
        ? ""
        : showSonara
          ? "No SONARA analysis is available in the selected catalog. Run SONARA analysis first."
          : `No current ${label}${layerState.label !== null ? ` ${layerState.label}` : ""} embeddings are available in the selected catalog. Run ${label} analysis first.`;
  const showSeedHint = !hasSeeds && !missingReason;
  const searchBlocked = busy || !hasSeeds || pending;
  const requestTitle = missingReason || (showSonara
    ? "Find similar tracks with SONARA from the chosen seed tracks"
    : `Find acoustically similar tracks with current ${label} embeddings.`);
  const randomTrackTitle = missingReason || (showSonara
    ? "Add a random SONARA-ready track from the database as a seed"
    : `Add a random track with a current ${label} embedding as a seed.`);
  // A built or building map opens whatever else is running; a new build waits for the search.
  const clusterMapBlocked = clusterMap.reason
    || missingReason
    || ((clusterMap.status === "idle" || clusterMap.status === "error") && searchBlocked
      ? "Wait for the current search to finish."
      : "");
  const clusterMapTitle = clusterMapBlocked || clusterMapButtonTitle(clusterMap, label, layerState.label);
  const mixerControls: Array<{ key: keyof SonaraMixerWeights; label: string; title: string }> = [
    { key: "timbre", label: "Timbre", title: helpText.sonaraMixerTimbre },
    { key: "rhythm", label: "Rhythm", title: helpText.sonaraMixerRhythm },
    { key: "dynamics", label: "Dynamics", title: helpText.sonaraMixerDynamics },
    { key: "harmonic", label: "Harmonic", title: helpText.sonaraMixerHarmonic },
    { key: "tempo", label: "Tempo", title: helpText.sonaraMixerTempo }
  ];
  const modifierControls: Array<{ key: keyof SonaraModifiers; label: string; title: string }> = [
    { key: "brightness", label: "Brightness", title: helpText.sonaraModifierBrightness },
    { key: "rhythm_density", label: "Rhythm density", title: helpText.sonaraModifierRhythmDensity },
    { key: "dynamic_range", label: "Dynamic range", title: helpText.sonaraModifierDynamicRange },
    { key: "loudness", label: "LUFS", title: helpText.sonaraModifierLoudness }
  ];

  function setSonaraMixerValue(key: keyof SonaraMixerWeights, value: number) {
    setFilters((current) => ({ ...current, sonaraMixer: { ...current.sonaraMixer, [key]: value } }));
  }

  function setSonaraModifierValue(key: keyof SonaraModifiers, value: number) {
    setFilters((current) => ({ ...current, sonaraModifiers: { ...current.sonaraModifiers, [key]: value } }));
  }

  function resetSonaraControls() {
    setFilters((current) => ({
      ...current,
      sonaraMixer: { timbre: 1, rhythm: 1, dynamics: 0.8, harmonic: 0.8, tempo: 0.35 },
      sonaraModifiers: { brightness: 0, rhythm_density: 0, dynamic_range: 0, loudness: 0 }
    }));
  }

  return (
    <>
      {showSeedHint ? (
        <div id="seed-hint" className="seed-hint">
          <Search size={16} aria-hidden="true" />
          <span>Use the magnifier on a library track or choose <strong>Random seed</strong> to find similar tracks.</span>
        </div>
      ) : null}
      <div className="search-filter-grid similarity-search-controls">
        <button
          className="embedding-random-track-button"
          title={randomTrackTitle}
          disabled={randomTrackBusy || Boolean(missingReason)}
          onClick={onAddRandomTrack}
          type="button"
        >
          <Shuffle size={15} />
          <span>Random seed</span>
        </button>
        <label>
          Model
          <select
            className="embedding-model-select"
            name="seed-search-model"
            value={model}
            title={title}
            aria-describedby="seed-search-model-description"
            onChange={(event) => onModelChange(event.target.value as SeedSearchModel)}
          >
            {seedSearchModels.map((source) => (
              <option key={source} value={source} title={seedSearchModelPresentation[source].title}>
                {seedSearchModelPresentation[source].label.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="search-limit-control" title={helpText.limit}>
          Limit
          <input
            name="seed-search-limit"
            type="number"
            value={filters.limit}
            min={1}
            max={1000}
            title={helpText.limit}
            onChange={(event) => {
              if (Number.isFinite(event.currentTarget.valueAsNumber)) {
                const limit = Math.round(Math.max(1, Math.min(1000, event.currentTarget.valueAsNumber)));
                setFilters((current) => ({ ...current, limit }));
              }
            }}
          />
        </label>
      </div>
      {layerState.layered ? <EmbeddingLayerSelect state={layerState} modelLabel={label} /> : null}
      <small id="seed-search-model-description" className="embedding-search-requirement"
        hidden={hasSonaraResults && !mixerOpen && !modifiersOpen}>{description}</small>
      {showSonara ? (
        <div className="sonara-search-settings">
          <div className="sonara-control-bar">
            <button type="button" aria-expanded={mixerOpen} aria-controls="sonara-mixer"
              title="Set the weight of each kind of similarity" onClick={() => setMixerOpen(!mixerOpen)}>
              Mixer <span>{mixerControls.filter(({ key }) => filters.sonaraMixer[key] > 0).length}/{mixerControls.length}</span>
              <ChevronDown size={14} />
            </button>
            <button type="button" aria-expanded={modifiersOpen} aria-controls="sonara-modifiers"
              title="Set how the candidates should differ from the references" onClick={() => setModifiersOpen(!modifiersOpen)}>
              Modifiers <span>{modifierControls.filter(({ key }) => filters.sonaraModifiers[key] !== 0).length}/{modifierControls.length}</span>
              <ChevronDown size={14} />
            </button>
            <button className="sonara-mixer-reset-button" title="Reset the SONARA mixer and modifiers" type="button" onClick={resetSonaraControls}>Reset</button>
          </div>
          <div className="range-grid mixer-grid" id="sonara-mixer" hidden={!mixerOpen}>
            {mixerControls.map((control) => {
              const value = filters.sonaraMixer[control.key];
              const isOff = value === 0;
              return (
                <label className={isOff ? "range-control is-off" : "range-control"} key={control.key} title={control.title}>
                  <span>
                    <strong>{control.label}</strong>
                    {isOff ? <small className="sonara-control-off">Off</small> : <em>{value.toFixed(2)}</em>}
                  </span>
                  <input
                    name={`sonara-mixer-${control.key}`}
                    aria-label={control.label}
                    type="range"
                    min={0}
                    max={5}
                    step={0.05}
                    value={value}
                    title={control.title}
                    onChange={(event) => setSonaraMixerValue(control.key, Number(event.target.value))}
                  />
                </label>
              );
            })}
          </div>
          <div className="range-grid modifier-grid sonara-modifier-grid" id="sonara-modifiers" hidden={!modifiersOpen}>
            {modifierControls.map((control) => {
              const value = filters.sonaraModifiers[control.key];
              const isOff = value === 0;
              const inputId = `sonara-modifier-${control.key}`;
              return (
                <div className={isOff ? "range-control is-off" : "range-control"} key={control.key}>
                  <span>
                    <label htmlFor={inputId} title={control.title}><strong>{control.label}</strong></label>
                    <em className="sonara-modifier-score">{formatSigned(value)}</em>
                  </span>
                  <input
                    className="sonara-modifier-range"
                    id={inputId}
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={value}
                    title={control.title}
                    onChange={(event) => setSonaraModifierValue(control.key, Number(event.target.value))}
                  />
                  <button
                    aria-label={`Reset ${control.label}`}
                    className="sonara-control-off sonara-modifier-reset-button"
                    disabled={isOff}
                    title={`Reset ${control.label}`}
                    type="button"
                    onClick={() => setSonaraModifierValue(control.key, 0)}
                  >
                    Off
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      <div className="embedding-search-row">
        <button
          className="embedding-search-button"
          title={requestTitle}
          aria-describedby={showSeedHint ? "seed-hint" : undefined}
          disabled={searchBlocked || Boolean(missingReason)}
          onClick={onSearch}
          type="button"
        >
          <Search size={17} />
          {pending ? "Searching..." : "Search"}
        </button>
        <button
          id="cluster-map-button"
          className="icon-button cluster-map-button"
          title={clusterMapTitle}
          aria-label={clusterMapTitle}
          aria-busy={clusterMap.status === "loading" || undefined}
          data-ready={clusterMap.status === "ready" || undefined}
          disabled={Boolean(clusterMapBlocked)}
          onClick={clusterMap.show}
          type="button"
        >
          {clusterMap.status === "loading" ? <LoaderCircle size={17} /> : <ChartScatter size={17} />}
        </button>
      </div>
      {missingReason ? <span className="embedding-search-requirement">{missingReason}</span> : null}
      {error ? <span className="embedding-search-requirement error">{error}</span> : null}
    </>
  );
}

function clusterMapButtonTitle({ status, entry }: ClusterMapState, label: string, layerLabel: string | null) {
  if (status === "loading") return "Building the results map from SONARA measurements. Open it to follow the progress.";
  if (status === "ready") return "Open the finished results map; it lasts until the library, model, layer, references or limit change.";
  if (status === "error") return `The map could not be built: ${(entry?.error ?? "").replace(/[.\s]+$/, "")}. Click to try again.`;
  return `Map of the ${label}${layerLabel !== null ? ` ${layerLabel}` : ""} results: which SONARA properties they keep and how the candidates differ from the references.`;
}

function formatSigned(value: number) {
  if (value === 0) return "0.00";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}`;
}
