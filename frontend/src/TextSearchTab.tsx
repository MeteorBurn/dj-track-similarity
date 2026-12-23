import { Check, ChevronDown, ListFilter, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type EmbeddingSource } from "./api";
import type { PromptDecisions, PromptModelDecision } from "./apiClient";
import { errorText, isAbortError } from "./errors";
import type { TextPromptAxis, TextPromptModel, TextPromptPreset } from "./textPromptPresets";
import {
  axisByKey,
  defaultNegativeWeight,
  presetByKey,
  resolveNegativeWeight,
  resolvePromptVariants,
  selectedPromptOverlaps,
  textPromptCategories
} from "./textPromptPresets";

/**
 * Both banks grow with their content between a floor and a ceiling, so the
 * shorter one gets the shorter field instead of a fixed box that fits neither.
 *
 */
function bankRows(text: string, min: number, max: number) {
  return Math.min(max, Math.max(min, text.split(/\r?\n/).length));
}

// Which model hears a label better, recorded by ear in A/B with one click and
// repeated as a badge on the label in the picker.
const modelDecisionOptions: { model: PromptModelDecision; label: string; badge: string; meaning: string }[] = [
  { model: "clap", label: "CLAP", badge: "C", meaning: "CLAP hears this label better" },
  { model: "mulan", label: "MuQ-MuLan", badge: "M", meaning: "MuQ-MuLan hears this label better" },
  { model: "both", label: "Both", badge: "C+M", meaning: "Both models hear this label well" },
  { model: "neither", label: "Both poor", badge: "✕", meaning: "Both models hear this label poorly" },
];

export function TextSearchTab({
  textQuery,
  textNegativeQuery,
  textUseNegativePrompt,
  onTextUseNegativePromptChange,
  textEmbeddingFamily,
  onTextEmbeddingFamilyChange,
  textCompareModels,
  onTextCompareModelsChange,
  selectedPresetKeys,
  onTogglePreset,
  onClearPresets,
  promptAxes,
  promptPresets,
  negativeWeight,
  limit,
  onLimitChange,
  textPromptHelp,
  limitHelp,
  hasStoredTextEmbeddings,
  textModelLoadingLabel,
  busy,
  textSearchTitle,
  handleTextSearch
}: {
  textQuery: string;
  textNegativeQuery: string;
  textUseNegativePrompt: boolean;
  onTextUseNegativePromptChange: (value: boolean) => void;
  textEmbeddingFamily: Extract<EmbeddingSource, "clap" | "mulan">;
  onTextEmbeddingFamilyChange: (value: Extract<EmbeddingSource, "clap" | "mulan">) => void;
  textCompareModels: boolean;
  onTextCompareModelsChange: (value: boolean) => void;
  selectedPresetKeys: string[];
  onTogglePreset: (key: string) => void;
  onClearPresets: () => void;
  promptAxes: TextPromptAxis[];
  promptPresets: TextPromptPreset[];
  negativeWeight: number | null;
  limit: number;
  onLimitChange: (value: number) => void;
  textPromptHelp: string;
  limitHelp: string;
  hasStoredTextEmbeddings: boolean;
  /** Models the running search is loading into memory first, or null. */
  textModelLoadingLabel: string | null;
  busy: boolean;
  textSearchTitle: string;
  handleTextSearch: () => void;
}) {
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  // The label under the pointer or the keyboard focus, previewed under the
  // list. A tooltip could not hold a whole prompt bank.
  const [previewPresetKey, setPreviewPresetKey] = useState<string | null>(null);
  const presetMenuRef = useRef<HTMLDivElement>(null);
  const presetButtonRef = useRef<HTMLButtonElement>(null);
  // Null until the read succeeds, so a failed read never passes for "no
  // decisions" and never enables a write over decisions it has not seen.
  const [decisions, setDecisions] = useState<PromptDecisions | null>(null);
  const [decisionPending, setDecisionPending] = useState(false);
  const [decisionError, setDecisionError] = useState("");
  const decisionPresetKey = textCompareModels && selectedPresetKeys.length === 1 ? selectedPresetKeys[0] : null;
  const textModelLabel = textEmbeddingFamily === "mulan" ? "MuQ-MuLan" : "CLAP";
  const promptModel: TextPromptModel = textEmbeddingFamily;
  const selectedPresets = useMemo(
    () => selectedPresetKeys.map((key) => presetByKey(key)).filter(Boolean) as TextPromptPreset[],
    [selectedPresetKeys]
  );
  const overlaps = selectedPromptOverlaps(selectedPresetKeys);
  const overlapNotice = overlaps.length ? (
    <div className="text-preset-overlap" role="status">
      <strong>Labels may overlap</strong>
      <ul>
        {overlaps.map((overlap) => (
          <li key={overlap.keys.join("|")}>
            <strong>
              {overlap.keys.map((key) => {
                const preset = presetByKey(key);
                return preset
                  ? `${axisByKey(preset.axis)?.label ?? preset.axis}: ${preset.label}`
                  : key;
              }).join(" + ")}
            </strong>
            {": "}{overlap.description}
          </li>
        ))}
      </ul>
      <span>You can keep this choice.</span>
    </div>
  ) : null;
  const previewPreset = useMemo(
    () => (previewPresetKey ? presetByKey(previewPresetKey) : undefined)
      ?? selectedPresets[selectedPresets.length - 1],
    [previewPresetKey, selectedPresets]
  );
  const previewPositive = useMemo(
    () => (previewPreset ? resolvePromptVariants(previewPreset.positive, promptModel) : []),
    [previewPreset, promptModel]
  );
  // A preset weighted at zero contributes no negatives at all, so the column
  // shows why it is empty instead of listing lines the bank will never carry.
  const previewNegativeWeight = previewPreset
    ? resolveNegativeWeight(previewPreset.negativeWeight, promptModel)
    : 0;
  const previewNegative = useMemo(
    () =>
      previewPreset && previewNegativeWeight > 0
        ? resolvePromptVariants(previewPreset.negative, promptModel)
        : [],
    [previewPreset, previewNegativeWeight, promptModel]
  );
  const promptLineCount = textQuery.split(/\r?\n/).filter((line) => line.trim()).length;
  const negativeLineCount = textNegativeQuery.split(/\r?\n/).filter((line) => line.trim()).length;
  // Display the model-specific composed weight used by the request builder.
  const appliedNegativeWeight = negativeWeight ?? defaultNegativeWeight;
  // The picker is one scrolling panel: a category is a divider, an axis is a
  // block under it, and the labels live inside the block.
  const groups = useMemo(() => {
    return textPromptCategories
      .map((category) => ({
        category,
        axes: promptAxes
          .filter((axis) => axis.category === category.key)
          .map((axis) => ({
            axis,
            presets: promptPresets.filter(
              (preset) => preset.axis === axis.key
            )
          }))
          .filter((entry) => entry.presets.length > 0)
      }))
      .filter((group) => group.axes.length > 0);
  }, [promptAxes, promptPresets]);

  useEffect(() => {
    if (!presetMenuOpen) return;
    function closePresetMenuOnOutsideClick(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !presetMenuRef.current?.contains(target)) {
        closePresetMenu();
      }
    }
    document.addEventListener("pointerdown", closePresetMenuOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closePresetMenuOnOutsideClick);
  }, [presetMenuOpen]);

  useEffect(() => {
    const controller = new AbortController();
    api.textPromptDecisions({ signal: controller.signal })
      .then((stored) => setDecisions(stored.decisions))
      .catch((error) => { if (!isAbortError(error)) setDecisionError(errorText(error)); });
    return () => controller.abort();
  }, []);

  // Clicking the decision already recorded clears it.
  async function decideModel(presetKey: string, model: PromptModelDecision) {
    if (!decisions || decisionPending) return;
    setDecisionPending(true);
    setDecisionError("");
    try {
      if (decisions[presetKey]?.model === model) {
        await api.clearTextPromptDecision(presetKey);
        setDecisions((current) => {
          const next = { ...current };
          delete next[presetKey];
          return next;
        });
      } else {
        const entry = await api.saveTextPromptDecision(presetKey, model);
        setDecisions((current) => ({ ...current, [presetKey]: entry }));
      }
    } catch (error) {
      setDecisionError(errorText(error));
    } finally {
      setDecisionPending(false);
    }
  }

  function closePresetMenu() {
    setPresetMenuOpen(false);
    setPreviewPresetKey(null);
  }

  // Escape closes the picker and hands focus back to the control that owns it,
  // so the keyboard never gets stranded inside an open menu.
  function closePresetMenuOnEscape(event: { key: string; stopPropagation: () => void }) {
    if (event.key !== "Escape" || !presetMenuOpen) return;
    event.stopPropagation();
    closePresetMenu();
    presetButtonRef.current?.focus();
  }

  return (
    <div className="search-tab-panel">
      <div className="text-search-box text-prompt-box">
        {/* Selected labels are the only source of the model's prompt bank. */}
        <div className="text-preset-picker" ref={presetMenuRef} onKeyDown={closePresetMenuOnEscape}>
          <button
            className={`text-preset-button ${presetMenuOpen ? "active" : ""}`}
            ref={presetButtonRef}
            title="Choose labels: at most one per axis. A new label replaces the one chosen on the same axis."
            aria-label="Choose a prompt preset"
            aria-expanded={presetMenuOpen}
            aria-haspopup="true"
            onClick={() => presetMenuOpen ? closePresetMenu() : setPresetMenuOpen(true)}
            type="button"
          >
            <ListFilter size={16} />
            <span className="text-preset-button-label">Presets</span>
            <span className="text-preset-button-state">
              {selectedPresets.length ? `${selectedPresets.length} selected` : "none selected"}
            </span>
            <ChevronDown className="text-preset-button-caret" size={15} />
          </button>
          {selectedPresets.length ? (
            <div className="text-preset-chips">
              {selectedPresets.map((preset) => (
                <button
                  className="text-preset-chip"
                  data-axis={preset.axis}
                  key={preset.key}
                  title={preset.hint}
                  aria-label={`Remove label ${axisByKey(preset.axis)?.label ?? preset.axis}: ${preset.label}`}
                  onClick={() => onTogglePreset(preset.key)}
                  type="button"
                >
                  {/* Labels repeat across axes, so a chip names the axis it came
                      from rather than leaving the bank ambiguous. */}
                  <span className="text-preset-chip-axis">
                    <span className="text-preset-chip-label">
                      [{axisByKey(preset.axis)?.label ?? preset.axis}] {preset.label}
                    </span>
                    <span className="text-preset-preview-hint">- {preset.hint}</span>
                  </span>
                  <X size={12} strokeWidth={2.6} />
                </button>
              ))}
              <button
                className="text-preset-chip-clear"
                title="Remove all labels and clear the bank"
                onClick={onClearPresets}
                type="button"
              >
                Clear
              </button>
            </div>
          ) : null}
          {!presetMenuOpen ? overlapNotice : null}
          {presetMenuOpen ? (
            <div className="text-preset-menu" role="group" aria-label="Prompt presets">
              <div className="text-preset-menu-header">
                <span className="text-preset-menu-title">Prompt presets</span>
                <span
                  className="text-preset-menu-count"
                  title={`Labels selected out of ${promptPresets.length} in the vocabulary. Each adds its lines to the bank.`}
                >
                  {selectedPresets.length} / {promptPresets.length}
                </span>
                <button
                  className="text-preset-menu-close"
                  title="Close the label picker"
                  aria-label="Close the label picker"
                  onClick={() => {
                    closePresetMenu();
                    presetButtonRef.current?.focus();
                  }}
                  type="button"
                >
                  <X size={13} strokeWidth={2.4} />
                </button>
              </div>
              {overlapNotice}
              <div className="text-preset-scroll" onMouseLeave={() => setPreviewPresetKey(null)}>
                {groups.map((group) => (
                  <section className="text-preset-category" key={group.category.key}>
                    <h4 className="text-preset-category-title">{group.category.label}</h4>
                    {group.axes.map(({ axis, presets }) => {
                      const chosen = presets.filter((preset) =>
                        selectedPresetKeys.includes(preset.key)
                      ).length;
                      return (
                        <div className="text-preset-axis-block" data-axis={axis.key} key={axis.key}>
                          <div className="text-preset-axis-head" title={axis.hint}>
                            <span className="text-preset-axis-name">{axis.label}</span>
                            <span className="text-preset-axis-count">
                              {chosen ? `${chosen} / ${presets.length}` : presets.length}
                            </span>
                          </div>
                          <div className="text-preset-axis-labels">
                            {presets.map((preset) => {
                              const active = selectedPresetKeys.includes(preset.key);
                              const decided = modelDecisionOptions.find(
                                (option) => option.model === decisions?.[preset.key]?.model
                              );
                              return (
                                <button
                                  className={`text-preset-label ${active ? "active" : ""}`}
                                  aria-pressed={active}
                                  key={preset.key}
                                  title={preset.hint}
                                  onClick={() => onTogglePreset(preset.key)}
                                  onFocus={() => setPreviewPresetKey(preset.key)}
                                  onBlur={() => setPreviewPresetKey(null)}
                                  onMouseEnter={() => setPreviewPresetKey(preset.key)}
                                  type="button"
                                >
                                  {active ? (
                                    <Check size={12} strokeWidth={3} aria-hidden="true" />
                                  ) : null}
                                  {preset.label}
                                  {decided ? (
                                    <span className="text-preset-tally" title={`A/B decision: ${decided.meaning}`}>
                                      {decided.badge}
                                    </span>
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </section>
                ))}
              </div>
              {/* The bank is what a label actually does, and it is far too long
                  for a tooltip, so it gets read as two columns right here. */}
              <div className="text-preset-preview">
                {previewPreset ? (
                  <>
                    <div className="text-preset-preview-hint" data-axis={previewPreset.axis}>{previewPreset.hint}</div>
                    <div className="text-preset-preview-columns">
                      <div className="text-preset-preview-column">
                        <span className="text-preset-preview-heading">
                          Positive · lines: {previewPositive.length}
                        </span>
                        <ul>
                          {previewPositive.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="text-preset-preview-column">
                        <span className="text-preset-preview-heading">
                          {previewNegative.length
                            ? `Negative · weight ${previewNegativeWeight.toFixed(2)}`
                            : "Negative"}
                        </span>
                        {previewNegative.length ? (
                          <ul>
                            {previewNegative.map((line) => (
                              <li key={line}>{line}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-preset-preview-empty">
                            This label has no negative prompts for {textModelLabel}.
                          </p>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="text-preset-preview-idle">
                    Hover over a label to see the lines it adds to the {textModelLabel} bank.
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
        <div className="text-prompt-hint">Bank of the chosen labels · {textModelLabel}</div>
        <label className="text-prompt-field" title={textPromptHelp}>
          <span className="text-field-head">
            Prompt bank
            <span
              className="text-field-count"
              title="How many non-empty lines go into the bank. The lines are averaged into one vector."
            >
              {promptLineCount}
            </span>
          </span>
          <textarea
            className="text-prompt-input"
            name="text-prompt-bank"
            rows={bankRows(textQuery, 8, 18)}
            value={textQuery}
            readOnly
            placeholder="Choose a label to see its prompt bank."
            title={textPromptHelp}
          />
        </label>
        <div className="text-prompt-hint">
          Each line is a separate prompt. Their embeddings are averaged within the chosen model.
        </div>
        {/* Switching negatives off leaves the selected labels unchanged. */}
        <div className="text-negative-section">
          <button
            className={`text-negative-toggle ${textUseNegativePrompt ? "active" : ""}`}
            role="switch"
            aria-checked={textUseNegativePrompt}
            title="Apply Negative as hard-negative queries. When off, the text is kept but not used in the search."
            onClick={() => onTextUseNegativePromptChange(!textUseNegativePrompt)}
            type="button"
          >
            <span className="text-negative-checkbox" aria-hidden="true">
              {textUseNegativePrompt ? <Check size={13} strokeWidth={2.4} /> : null}
            </span>
            <span className="text-negative-toggle-label">Negatives</span>
            <span className="text-negative-toggle-state">
              {textUseNegativePrompt
                ? negativeLineCount
                  ? `lines: ${negativeLineCount} · weight ${appliedNegativeWeight.toFixed(2)}`
                  : "lines: 0"
                : "off"}
            </span>
          </button>
          {textUseNegativePrompt ? (
            <textarea
              className="text-negative-input"
              name="text-negative-bank"
              aria-label="Hard-negative bank"
              rows={bankRows(textNegativeQuery, 5, 12)}
              value={textNegativeQuery}
              readOnly
              placeholder="The chosen labels have no negative prompts."
              title="Negative prompts of the chosen labels. The weight is set automatically for each model."
            />
          ) : negativeLineCount ? (
            <div className="text-negative-parked">
              Negatives are off. Lines kept: {negativeLineCount}. They return when you switch negatives on.
            </div>
          ) : null}
        </div>
      </div>
      {/* Which model ranks a label best is not written down anywhere: it is
          decided by running both and keeping what the ear kept. Each reads its
          own variant of the bank, because that is the pair that ships and there
          is no neutral wording to compare on. Opt-in: two searches and two sets
          of weights resident are a price for settling a model, not for finding
          a track. */}
      <button
        className={`text-compare-toggle ${textCompareModels ? "active" : ""}`}
        role="switch"
        aria-checked={textCompareModels}
        title="Search with both models and show the two result lists side by side. Each gets its own version of the bank; A/B ignores the ratings of this query, only a single-model search applies them."
        onClick={() => onTextCompareModelsChange(!textCompareModels)}
        type="button"
      >
        <span className="text-compare-checkbox" aria-hidden="true">
          {textCompareModels ? <Check size={13} strokeWidth={2.4} /> : null}
        </span>
        <span className="text-compare-label">A/B</span>
        <span className="text-compare-state">
          {textCompareModels ? "MuQ-MuLan and CLAP" : "one model"}
        </span>
      </button>
      <div className="search-filter-grid text-search-filter-grid text-group-labels">
        <label title={textCompareModels ? "In A/B mode both models search; this choice sets whose version of the bank the field shows" : "Embedding family used for text-to-track retrieval"}>Model
          <select
            name="text-embedding-family"
            value={textEmbeddingFamily}
            onChange={(event) => onTextEmbeddingFamilyChange(event.target.value as Extract<EmbeddingSource, "clap" | "mulan">)}
          >
            <option value="clap">CLAP</option>
            <option value="mulan">MuQ-MuLan</option>
          </select>
        </label>
        <label title={limitHelp}>Limit<input name="text-search-limit" type="number" value={limit} min={1} max={1000} title={limitHelp} onChange={(event) => onLimitChange(Number(event.target.value))} /></label>
      </div>
      {!hasStoredTextEmbeddings ? <span className="text-search-requirement">Requires stored {textModelLabel} embeddings. Run {textModelLabel} analysis first.</span> : null}
      {textModelLoadingLabel ? (
        <span className="text-warmup-state" role="status">
          {textModelLoadingLabel} is searching…
        </span>
      ) : null}
      <button className="text-search-button" title={textSearchTitle} disabled={busy || !textQuery.trim() || !hasStoredTextEmbeddings} onClick={handleTextSearch} type="button">
        <Search size={17} />
        {textCompareModels ? "Search · A/B" : "Search"}
      </button>
      {decisionPresetKey ? (
        <>
          <div
            className="text-model-decision"
            role="group"
            aria-busy={decisionPending}
            aria-label={`Which model hears this label better: ${presetByKey(decisionPresetKey)?.label ?? decisionPresetKey}`}
          >
            {modelDecisionOptions.map((option) => {
              const active = decisions?.[decisionPresetKey]?.model === option.model;
              return (
                <button
                  className={`reference-compare-verdict-button ${active ? "active" : ""}`}
                  key={option.model}
                  aria-pressed={active}
                  disabled={!decisions || decisionPending}
                  title={active ? `${option.meaning}. Click again to clear the decision.` : option.meaning}
                  onClick={() => void decideModel(decisionPresetKey, option.model)}
                  type="button"
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          {decisionError ? <span className="reference-compare-error" role="alert">{decisionError}</span> : null}
        </>
      ) : null}
    </div>
  );
}
