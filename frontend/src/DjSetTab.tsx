import { useEffect, useState } from "react";
import { Dices, ListMusic, Pin } from "lucide-react";
import type { DjSetBuildResponse, DjSetDirectionAxis, DjSetDirectionRelation, DjSetSlot, DjSetStage } from "./api";
import { DjSetArc } from "./DjSetArc";
import {
  djSetFunnelLabel,
  djSetPresetName,
  djSetPresetShortName,
  djSetPresetSummary,
  djSetRuleTraces,
  djSetStageLabel,
  djSetStageRules,
  type DjSetStageField,
} from "./djSetView";
import { seedSearchModelPresentation, type SeedEmbeddingFamily } from "./searchSurfaceState";
import { displayTrack } from "./trackDisplay";
import type { DjSetSeedRole, DjSetState } from "./useDjSet";

const roleChoices: { key: DjSetSeedRole; label: string; title: string }[] = [
  {
    key: "reference",
    label: "guide",
    title: "Choose this to let the track set the character of the set. It does not enter the set itself; “Character” and “Shift” rely on it.",
  },
  {
    key: "pinned",
    label: "in set",
    title: "Choose this to include the track in the set. The algorithm picks its slot.",
  },
  {
    key: "slot",
    label: "slot",
    title: "Choose this to pin the track to a slot. Enter the slot number in the field on the right.",
  },
];

const axisChoices: { key: DjSetDirectionAxis; label: string }[] = [
  { key: "energy", label: "energy" },
  { key: "valence", label: "mood" },
  { key: "acousticness", label: "acousticness" },
  { key: "brightness", label: "brightness" },
  { key: "rhythm_density", label: "rhythm density" },
  { key: "dynamic_range", label: "dynamic range" },
  { key: "loudness", label: "loudness" },
];

const relationChoices: { key: DjSetDirectionRelation; label: string }[] = [
  { key: "lower", label: "lower" },
  { key: "similar", label: "same as the guide" },
  { key: "higher", label: "higher" },
];

const stageColumns: { field: DjSetStageField; label: string; name: string; step: number; title: string }[] = [
  {
    field: "share",
    label: "share",
    name: "Share",
    step: 1,
    title: "Set the stage’s share of the set: above 0 and up to 100. The larger the share, the more tracks the stage gets; shares are normalized by their sum.",
  },
  {
    field: "intensity_start",
    label: "int. from",
    name: "Intensity at entry",
    step: 0.01,
    title: "Set the intensity of the stage’s first track: from 0 (calm) to 1 (dense). A higher value makes the stage start denser.",
  },
  {
    field: "intensity_end",
    label: "to",
    name: "Intensity at exit",
    step: 0.01,
    title: "Set the intensity of the stage’s last track: from 0 to 1. Above the entry value the stage builds up, below it the stage calms down.",
  },
  {
    field: "bpm_start",
    label: "BPM from",
    name: "BPM at entry",
    step: 0.5,
    title: "Set the tempo of the stage’s first track: from 60 to 200. The algorithm mixes a sharp step down from the previous stage through a breakdown.",
  },
  {
    field: "bpm_end",
    label: "to",
    name: "BPM at exit",
    step: 0.5,
    title: "Set the tempo of the stage’s last track: from 60 to 200. The tempo changes in equal steps between entry and exit.",
  },
];

/** An empty or half-typed number field is null, never a guessed number. */
function numberOrNull(input: HTMLInputElement) {
  return Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : null;
}

function NumberField({ label, name, value, minimum, maximum, step = 1, placeholder, title, disabled = false, onChange }: {
  label: string;
  name: string;
  value: number | null;
  minimum: number;
  maximum: number;
  step?: number;
  placeholder?: string;
  title: string;
  disabled?: boolean;
  onChange: (value: number | null) => void;
}) {
  return (
    <label className={disabled ? "disabled-filter" : undefined} title={title}>
      {label}
      <input
        name={name}
        type="number"
        min={minimum}
        max={maximum}
        step={step}
        value={value ?? ""}
        placeholder={placeholder}
        title={title}
        disabled={disabled}
        onChange={(event) => onChange(numberOrNull(event.currentTarget))}
      />
    </label>
  );
}

/** The outline of a preset, from its own stage numbers: every stage takes
 * its share of the width and runs from its entry intensity to its exit. The
 * rules of its stages (key walk, classifier ranges) are dashed steps. */
function PresetOutline({ stages }: { stages: DjSetStage[] }) {
  const total = stages.reduce((sum, stage) => sum + stage.share, 0);
  let passed = 0;
  const spans = stages.map((stage) => {
    const from = (passed / total) * 100;
    passed += stage.share;
    return { from, to: (passed / total) * 100 };
  });
  const y = (value: number) => ((1 - value) * 100).toFixed(1);
  const outline = stages.flatMap((stage, index) => {
    const { from, to } = spans[index];
    const inset = (to - from) * 0.18;
    return [`${(from + inset).toFixed(1)},${y(stage.intensity_start)}`, `${(to - inset).toFixed(1)},${y(stage.intensity_end)}`];
  });
  return (
    <svg viewBox="0 -6 100 112" preserveAspectRatio="none" aria-hidden="true">
      {djSetRuleTraces(stages).map((trace, index) => (
        <path
          key={index}
          className="djset-preset-rule"
          d={`M${trace.flatMap((value, stage) => [`${spans[stage].from.toFixed(1)},${y(value)}`, `${spans[stage].to.toFixed(1)},${y(value)}`]).join(" L")}`}
        />
      ))}
      <path d={`M${outline.join(" L")}`} />
    </svg>
  );
}

/** How many candidates each gate left, as bars against the first count. */
export function DjSetFunnel({ funnel }: { funnel: DjSetBuildResponse["funnel"] }) {
  const first = funnel[0]?.remaining || 1;
  return (
    <div className="djset-funnel" role="list" aria-label="How many candidates are left after each filter">
      {funnel.map(({ key, remaining }) => (
        <div className="djset-funnel-row" role="listitem" key={key}>
          <span>{djSetFunnelLabel(key)}</span>
          <span className="djset-funnel-bar"><i style={{ width: `${(remaining / first) * 100}%` }} /></span>
          <b>{remaining.toLocaleString("en-US")}</b>
        </div>
      ))}
    </div>
  );
}

/** The DJ SET tab: how the set develops, who steers it, and the build. The
 * built set is not listed here: the panel shows it below, in the shared
 * result list. */
export function DjSetTab({ djSet, busy, playingTrackId, onSlotSelect }: {
  djSet: DjSetState;
  busy: boolean;
  playingTrackId: number | null;
  onSlotSelect: (slot: DjSetSlot) => void;
}) {
  const { settings, setSetting, references, hasReference, poolModels, poolModel, pendingSince, presets, presetKey, stages, plan } = djSet;
  const pending = pendingSince !== null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (pendingSince === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pendingSince]);

  const elapsedSeconds = pendingSince === null ? 0 : Math.max(0, Math.floor((now - pendingSince) / 1000));
  const maxSlot = settings.tracks ?? 60;
  const builtSeed = djSet.result?.seed ?? null;
  const needsReference = hasReference ? "" : "Measured from a guide: add a seed track with the magnifier in its row, and it becomes the guide.";
  const poolModelDisabled = !hasReference || !poolModels.length;
  const poolModelTitle = needsReference || (poolModel
    ? `Choose the model that picks tracks similar to the guides for the pool. ${seedSearchModelPresentation[poolModel].description}`
    : "The library has no embeddings: run ML analysis to pick the pool from the guides.");
  const poolSizeTitle = needsReference
    || "Set the pool size: how many of the tracks closest to the guides stay candidates, from 100 to 20000. A small pool keeps to the character more strictly, a large one gives more choice.";
  const axisTitle = needsReference
    || "Choose the SONARA property along which the set shifts relative to the guides. “none” means no shift.";
  const relationTitle = needsReference
    || "Choose where to shift the set on this property: lower, same as the guide or higher.";
  const marginTitle = needsReference
    || "Set the margin in library percentile points: from 0 to 50. For “lower” and “higher” it is the minimum shift from the guide, for “same as the guide” the allowed deviation.";
  const varietyTitle = "Set how much chance plays in choosing tracks: from 0 to 1. At 0 the build takes the best candidates; higher values make sets vary more from build to build.";
  const buildTitle = busy
    ? "Wait for the current operation to finish"
    : pending
      ? "Building the set: this usually takes up to half a minute."
      : djSet.problem || "Build a set with these settings. It appears in the list below and replaces the one shown.";

  return (
    <>
      <section className="djset-section" aria-label="Set development">
        <div className="custom-control-header">
          <div className="custom-control-copy">
            <span>Development</span>
            <small>
              {presetKey
                ? `— ${djSetPresetName(presetKey)}. ${djSetPresetSummary(presetKey)}`
                : "— how the set moves from the first track to the last."}
            </small>
          </div>
        </div>
        {presets && presetKey && stages ? (
          <>
            <div className="djset-presets" role="group" aria-label="Type of set development">
              {presets.map((preset) => (
                <button
                  key={preset.key}
                  className="djset-preset"
                  aria-pressed={preset.key === presetKey}
                  title={`Choose “${djSetPresetName(preset.key)}”. ${djSetPresetSummary(preset.key)}`}
                  onClick={() => djSet.selectPreset(preset.key)}
                  type="button"
                >
                  <PresetOutline stages={preset.stages} />
                  <span>{djSetPresetShortName(preset.key)}</span>
                </button>
              ))}
            </div>
            {plan ? (
              <DjSetArc
                preset={presetKey}
                stages={plan.stages}
                plan={plan.slots}
                result={djSet.result}
                playingTrackId={playingTrackId}
                onIntensityChange={(index, edit) => {
                  if (edit.intensity_start !== undefined) djSet.setStageValue(index, "intensity_start", edit.intensity_start);
                  if (edit.intensity_end !== undefined) djSet.setStageValue(index, "intensity_end", edit.intensity_end);
                }}
                onSlotSelect={onSlotSelect}
              />
            ) : (
              <span className="embedding-search-requirement">The chart appears once every stage field and the number of tracks are filled in.</span>
            )}
            <div className="custom-control-header">
              <div className="custom-control-copy">
                <span>Stages</span>
              </div>
              <div className="djset-tools">
                <button title="Shift the tempo of all stages down by 1 BPM, keeping the shape." onClick={() => djSet.shiftBpm(-1)} type="button">−1 BPM</button>
                <button title="Shift the tempo of all stages up by 1 BPM, keeping the shape." onClick={() => djSet.shiftBpm(1)} type="button">+1 BPM</button>
                <button
                  title={`Restore the default “${djSetPresetName(presetKey)}” values for the stages.`}
                  disabled={!djSet.stagesChanged}
                  onClick={djSet.resetStages}
                  type="button"
                >
                  Reset
                </button>
              </div>
            </div>
            <div className="djset-stages" role="table" aria-label={`“${djSetPresetName(presetKey)}” stages`}>
              <div className="djset-stages-row djset-stages-head" role="row">
                <span role="columnheader">stage</span>
                {stageColumns.map((column) => (
                  <span role="columnheader" title={column.title} key={column.field}>{column.label}</span>
                ))}
              </div>
              {stages.map((stage, index) => {
                const label = djSetStageLabel(presetKey, stage.key);
                return (
                  <div className="djset-stages-row" role="row" key={stage.key}>
                    <span role="rowheader" title={label}>{label}</span>
                    {stageColumns.map((column) => (
                      <span role="cell" key={column.field}>
                        <input
                          name={`djset-stage-${stage.key}-${column.field}`}
                          type="number"
                          step={column.step}
                          value={stage[column.field] ?? ""}
                          aria-label={`${column.name}: ${label}`}
                          title={column.title}
                          onChange={(event) => djSet.setStageValue(index, column.field, numberOrNull(event.currentTarget))}
                        />
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
            {stages.some((stage) => djSetStageRules(stage).length) ? (
              <dl
                className="djset-rules"
                title="Stage rules filter tracks before matching by intensity and tempo: a track without the required key or score does not enter the stage. The type of development sets the rules."
              >
                {stages.map((stage) => {
                  const rules = djSetStageRules(stage);
                  return (
                    <div key={stage.key}>
                      <dt>{djSetStageLabel(presetKey, stage.key)}</dt>
                      <dd>{rules.length ? rules.map((rule) => <span key={rule}>{rule}</span>) : "no rules"}</dd>
                    </div>
                  );
                })}
              </dl>
            ) : null}
          </>
        ) : (
          <span className="embedding-search-requirement">
            {djSet.presetsStatus === "unavailable"
              ? "Types of set development are unavailable: restart the server. The build will use “The Arch”."
              : "Loading types of development…"}
          </span>
        )}
      </section>

      <section className="djset-section" aria-label="References">
        <div className="custom-control-header">
          <div className="custom-control-copy">
            <span>References</span>
            <small>— what each seed track does in the set.</small>
          </div>
        </div>
        {references.length ? references.map(({ track, role, slot }) => {
          const name = displayTrack(track);
          return (
            <div className="djset-reference" key={track.track_uuid}>
              <span className="djset-reference-name" title={name}>{name}</span>
              <div className="djset-reference-controls">
                <div className="segmented" role="group" aria-label={`Role of the reference ${name}`}>
                  {roleChoices.map((choice) => (
                    <button
                      key={choice.key}
                      className={role === choice.key ? "active" : ""}
                      aria-pressed={role === choice.key}
                      title={choice.title}
                      onClick={() => djSet.setSeedRole(track, choice.key)}
                      type="button"
                    >
                      {choice.label}
                    </button>
                  ))}
                </div>
                <span className="djset-reference-slot">
                  {role === "slot" ? (
                    <input
                      name={`djset-slot-${track.track_id}`}
                      type="number"
                      min={1}
                      max={maxSlot}
                      step={1}
                      value={slot ?? ""}
                      placeholder="#"
                      aria-label={`Slot for ${name}`}
                      title={`Set the slot number for this track: from 1 to ${maxSlot}.`}
                      onChange={(event) => djSet.setSeedSlot(track, numberOrNull(event.currentTarget))}
                    />
                  ) : null}
                </span>
              </div>
            </div>
          );
        }) : (
          <span className="embedding-search-requirement">
            No references: the set is built from the whole library. Add a seed track with the magnifier in its row: it becomes the guide and turns on “Character” and “Shift”.
          </span>
        )}
        <div className="search-filter-grid djset-fields">
          <label className={poolModelDisabled ? "disabled-filter" : undefined} title={poolModelTitle}>
            Character: model
            <select
              className="embedding-model-select"
              name="djset-pool-model"
              value={poolModel ?? ""}
              title={poolModelTitle}
              disabled={poolModelDisabled}
              onChange={(event) => setSetting("poolModel", event.target.value as SeedEmbeddingFamily)}
            >
              {poolModels.length ? poolModels.map((family) => (
                <option key={family} value={family}>{seedSearchModelPresentation[family].label}</option>
              )) : <option value="">no embeddings</option>}
            </select>
          </label>
          <NumberField
            label="Character: pool"
            name="djset-pool-size"
            value={settings.poolSize}
            minimum={100}
            maximum={20000}
            step={100}
            title={poolSizeTitle}
            disabled={!hasReference}
            onChange={(value) => setSetting("poolSize", value)}
          />
          <label className={hasReference ? undefined : "disabled-filter"} title={axisTitle}>
            Shift: axis
            <select
              className="embedding-model-select"
              name="djset-direction-axis"
              value={settings.directionAxis ?? ""}
              title={axisTitle}
              disabled={!hasReference}
              onChange={(event) => setSetting("directionAxis", (event.target.value || null) as DjSetDirectionAxis | null)}
            >
              <option value="">none</option>
              {axisChoices.map((choice) => <option key={choice.key} value={choice.key}>{choice.label}</option>)}
            </select>
          </label>
          {settings.directionAxis !== null ? (
            <>
              <label className={hasReference ? undefined : "disabled-filter"} title={relationTitle}>
                Relation
                <select
                  className="embedding-model-select"
                  name="djset-direction-relation"
                  value={settings.directionRelation}
                  title={relationTitle}
                  disabled={!hasReference}
                  onChange={(event) => setSetting("directionRelation", event.target.value as DjSetDirectionRelation)}
                >
                  {relationChoices.map((choice) => <option key={choice.key} value={choice.key}>{choice.label}</option>)}
                </select>
              </label>
              <NumberField
                label="Margin"
                name="djset-direction-margin"
                value={settings.directionMargin}
                minimum={0}
                maximum={50}
                title={marginTitle}
                disabled={!hasReference}
                onChange={(value) => setSetting("directionMargin", value)}
              />
            </>
          ) : null}
        </div>
      </section>

      <section className="djset-section" aria-label="Build">
        <div className="search-filter-grid djset-fields">
          <NumberField
            label="Tracks"
            name="djset-tracks"
            value={settings.tracks}
            minimum={5}
            maximum={60}
            title="Set how many tracks the set has: an integer from 5 to 60, no fewer than the number of stages."
            onChange={(value) => setSetting("tracks", value)}
          />
          <label title="Enter a random seed to repeat a build: an integer from 0 to 4294967295. An empty field takes a new random seed for each build.">
            Random seed
            <span className="djset-seed">
              <input
                name="djset-seed"
                type="number"
                min={0}
                max={4294967295}
                step={1}
                value={settings.seed ?? ""}
                placeholder="new"
                onChange={(event) => setSetting("seed", numberOrNull(event.currentTarget))}
              />
              <button
                className="icon-button"
                title={builtSeed === null
                  ? "Pin the random seed of the last build: build a set first."
                  : `Pin the random seed of the last build (${builtSeed}): the next build with the same settings gives the same set.`}
                aria-label="Pin the random seed of the last build"
                disabled={builtSeed === null || builtSeed === settings.seed}
                onClick={() => setSetting("seed", builtSeed)}
                type="button"
              >
                <Pin size={15} />
              </button>
              <button
                className="icon-button"
                title="Unpin the random seed: each build takes a new one and gives a different set."
                aria-label="Unpin the random seed"
                disabled={settings.seed === null}
                onClick={() => setSetting("seed", null)}
                type="button"
              >
                <Dices size={15} />
              </button>
            </span>
          </label>
          <label className="range-control djset-field-wide" title={varietyTitle}>
            <span>
              Variety
              <em>{settings.variety.toFixed(2)}</em>
            </span>
            <input
              name="djset-variety"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.variety}
              title={varietyTitle}
              onChange={(event) => setSetting("variety", Number(event.target.value))}
            />
          </label>
        </div>
      </section>

      <div className="djset-build">
        <div className="embedding-search-row djset-build-row">
          <button
            className="embedding-search-button"
            title={buildTitle}
            aria-busy={pending || undefined}
            disabled={busy || pending || Boolean(djSet.problem)}
            onClick={djSet.build}
            type="button"
          >
            <ListMusic size={17} />
            {pending ? `Building… ${elapsedSeconds} s` : "Build set"}
          </button>
          {pending ? (
            <button
              title="Stop the build: the request is cancelled and the set shown stays."
              onClick={djSet.cancel}
              type="button"
            >
              Cancel
            </button>
          ) : null}
        </div>
        {djSet.problem ? <span className="embedding-search-requirement">{djSet.problem}</span> : null}
        {djSet.error ? <span className="embedding-search-requirement error" role="alert">{djSet.error}</span> : null}
      </div>
    </>
  );
}
