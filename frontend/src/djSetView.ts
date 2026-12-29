import type { DjSetBuildResponse, DjSetFunnelKey, DjSetSlot, DjSetStage } from "./api";

/** The numbers of a stage the tab edits; its rules are the preset's own. */
export type DjSetStageField = "share" | "intensity_start" | "intensity_end" | "bpm_start" | "bpm_end";

/** The target of one slot, and the stage (by index) it belongs to. */
export type DjSetSlotPlan = { stage: number; intensity: number; bpm: number };

/** The words for what the server defines by key: `short` is the one word a
 * preset card has room for. The numbers and rules of a preset are the
 * server's alone; nothing here repeats them. */
const presetCopy: Record<string, { name: string; short: string; summary: string; stages: Record<string, string> }> = {
  hypnotic_loop: {
    name: "Hypnotic Loop",
    short: "Loop",
    summary: "The tempo barely moves while the detail gets denser; the set lets go at the end.",
    stages: { start: "start", texture: "texture", peak: "peak", outro: "outro" },
  },
  textural_blend: {
    name: "Textural Blend",
    short: "Blend",
    summary: "One tempo and one atmosphere, only the groove changes: a straight kick turns into a broken rhythm. Classifiers drive the groove.",
    stages: { straight: "straight", broken: "broken" },
  },
  melancholic_plateau: {
    name: "Melancholic Plateau",
    short: "Plateau",
    summary: "A level plateau without peaks: intensity breathes within one band and the tempo holds. The guide sets the mood.",
    stages: { start: "start", deepening: "deepening", dip: "dip", drive: "drive", resolution: "resolution" },
  },
  progressive_acceleration: {
    name: "Progressive Acceleration",
    short: "Accel",
    summary: "A straight climb in tempo and density from the first track to the last, with no dips.",
    stages: { groove: "groove", build: "build", tension: "tension", peak: "peak" },
  },
  arch: {
    name: "The Arch",
    short: "Arch",
    summary: "A warm-up, a climb to a peak in the middle and a long decline to a quiet ending.",
    stages: { calm: "opening", development: "development", climax: "peak", decline: "decline", closing: "finale" },
  },
  twin_summits: {
    name: "Twin Summits",
    short: "Summits",
    summary: "Two peaks with a deliberate valley between them that makes the second peak sound higher.",
    stages: { opening: "opening", summit_1: "peak I", valley: "valley", summit_2: "peak II", release: "release" },
  },
  staircase: {
    name: "The Staircase",
    short: "Stairs",
    summary: "Terraces: the level holds for a few tracks, then one transition lifts the whole set.",
    stages: { terrace_1: "terrace I", terrace_2: "terrace II", terrace_3: "terrace III", terrace_4: "terrace IV" },
  },
  harmonic_spiral: {
    name: "Harmonic Spiral",
    short: "Spiral",
    summary: "The tempo holds and the key moves: steps around the Camelot wheel with changes of mode. The track in slot 1 sets the starting key, otherwise the random seed does.",
    stages: { anchor: "anchor", step: "step", flip: "mode", wide: "wide", back: "return" },
  },
  long_descent: {
    name: "The Long Descent",
    short: "Descent",
    summary: "Starts at the peak and gradually strips layers away to a quiet ending.",
    stages: { inherit: "peak", strip_1: "strip I", strip_2: "strip II", strip_3: "strip III", finish: "finale" },
  },
  genre_drift: {
    name: "Genre Drift",
    short: "Drift",
    summary: "Density grows little by little and the genre changes, from minimal/deep-tech to broken rhythm, with no abrupt switch. Classifiers drive the genre.",
    stages: { home: "home", neighbour: "nearby", crossover: "crossover", territory: "break", arrival: "finale" },
  },
};

const funnelLabels: Record<DjSetFunnelKey, string> = {
  library: "library",
  sonara: "with SONARA",
  bpm_band: "BPM band",
  tempo: "reliable tempo",
  pool: "character",
  direction: "shift",
};

function readable(key: string) {
  return key.replaceAll("_", " ");
}

export function djSetPresetName(preset: string) {
  return presetCopy[preset]?.name ?? readable(preset);
}

export function djSetPresetShortName(preset: string) {
  return presetCopy[preset]?.short ?? readable(preset);
}

export function djSetPresetSummary(preset: string) {
  return presetCopy[preset]?.summary ?? "";
}

type DjSetStageRules = Pick<DjSetStage, "key_step" | "key_flip" | "classifiers">;

/** What a stage asks of its tracks beyond intensity and tempo, one phrase per rule. */
export function djSetStageRules({ key_step, key_flip, classifiers }: DjSetStageRules) {
  const rules: string[] = [];
  if (key_step !== null) {
    const key = key_step === 0 ? "starting key" : `key ${key_step > 0 ? "+" : "−"}${Math.abs(key_step)} on Camelot`;
    rules.push(key_flip ? `${key}, other mode` : key);
  }
  for (const { classifier_key, low, high } of classifiers) {
    rules.push(`${classifier_key.replaceAll("_", "-")} ${low}–${high}`);
  }
  return rules;
}

/** The rules of a preset as traces for its thumbnail, one value (0..1) per
 * stage: the key walk, then the middle of every classifier range. */
export function djSetRuleTraces(stages: DjSetStageRules[]): number[][] {
  const traces: number[][] = [];
  if (stages.every((stage) => stage.key_step !== null)) {
    const positions = stages.map((stage) => (stage.key_step ?? 0) + (stage.key_flip ? 0.5 : 0));
    const low = Math.min(...positions);
    const span = Math.max(...positions) - low || 1;
    traces.push(positions.map((position) => 0.15 + ((position - low) / span) * 0.7));
  }
  const classifierKeys = [...new Set(stages.flatMap((stage) => stage.classifiers.map((range) => range.classifier_key)))];
  for (const key of classifierKeys) {
    const ranges = stages.map((stage) => stage.classifiers.find((range) => range.classifier_key === key));
    if (ranges.every((range) => range !== undefined)) {
      traces.push(ranges.map((range) => (range.low + range.high) / 2));
    }
  }
  return traces;
}

export function djSetStageLabel(preset: string, stage: string) {
  return presetCopy[preset]?.stages[stage] ?? readable(stage);
}

export function djSetFunnelLabel(key: DjSetFunnelKey) {
  return funnelLabels[key] ?? key;
}

/** Slots per stage: at least one each, the rest by share — the server's rule. */
function stageCounts(tracks: number, stages: DjSetStage[]) {
  const total = stages.reduce((sum, stage) => sum + stage.share, 0);
  const raw = stages.map((stage) => (stage.share / total) * tracks);
  const counts = raw.map((value) => Math.max(1, Math.floor(value)));
  const sum = () => counts.reduce((value, count) => value + count, 0);
  while (sum() < tracks) {
    let pick = 0;
    raw.forEach((value, index) => {
      if (value - counts[index] > raw[pick] - counts[pick]) pick = index;
    });
    counts[pick] += 1;
  }
  while (sum() > tracks) {
    let pick = -1;
    raw.forEach((value, index) => {
      if (counts[index] > 1 && (pick < 0 || value - counts[index] < raw[pick] - counts[pick])) pick = index;
    });
    if (pick < 0) break;
    counts[pick] -= 1;
  }
  return counts;
}

/** The target of every slot, as the server plans it: a stage's slots run
 * evenly from its start to its end, and a one-slot stage takes the middle. */
export function djSetSlotPlan(tracks: number, stages: DjSetStage[]): DjSetSlotPlan[] {
  const plan: DjSetSlotPlan[] = [];
  stageCounts(tracks, stages).forEach((count, stage) => {
    const { intensity_start, intensity_end, bpm_start, bpm_end } = stages[stage];
    for (let position = 0; position < count; position += 1) {
      const fraction = count === 1 ? 0.5 : position / (count - 1);
      plan.push({
        stage,
        intensity: intensity_start + (intensity_end - intensity_start) * fraction,
        bpm: bpm_start + (bpm_end - bpm_start) * fraction,
      });
    }
  });
  return plan;
}

/** The chip of a set row: where the slot sits in the set, the tempo it got
 * and, on a stage that walks the key, the key it got. */
export function djSetSlotReason(slot: DjSetSlot, preset: string, stages: DjSetStage[]) {
  const walksKey = stages.find((stage) => stage.key === slot.stage)?.key_step != null;
  return [
    `${djSetStageLabel(preset, slot.stage)}${slot.drop_entry ? " (drop)" : ""}`,
    `${slot.score_breakdown.bpm.toFixed(1)} BPM`,
    ...(walksKey && slot.track.sonara_key_camelot ? [slot.track.sonara_key_camelot] : []),
    ...(slot.pinned ? ["pinned"] : []),
    ...(slot.out_of_tolerance ? ["tempo out of tolerance"] : []),
  ].join(" · ");
}

/** What the audit of the built order counted, and what the build ran with. */
export function djSetAuditText(response: DjSetBuildResponse) {
  return [
    djSetPresetName(response.preset),
    `transitions ${response.audit.transitions}`,
    `out of tolerance ${response.audit.out_of_tolerance}`,
    ...(response.audit.worst_slot === null ? [] : [`hardest entry: slot ${response.audit.worst_slot}`]),
    `random seed ${response.seed}`,
    `${response.elapsed_seconds.toFixed(1)} s`,
  ].join(" · ");
}
