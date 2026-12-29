import type { AnalysisModel, AnalysisPipelineStage } from "./api";
import { plural } from "./audioDedupView";

export type AnalysisSelection = AnalysisModel;

// The library-panel checkbox set: DATABASE (load tracks) plus every analysis
// model. DATABASE is not an AnalysisModel — it has no backend analysis job —
// so it only exists at this frontend selection layer.
export type StageSelection = "database" | AnalysisSelection;

export const audioAnalysisModelOrder: AnalysisModel[] = ["sonara", "maest", "mert_v2", "sheetsage2", "muq", "mulan", "clap"];
export const mlAnalysisModelOrder: AnalysisModel[] = ["maest", "mert_v2", "sheetsage2", "muq", "mulan", "clap"];
export const analysisSelectionOrder: AnalysisSelection[] = [...audioAnalysisModelOrder];
export const defaultStageSelections: StageSelection[] = ["sonara"];

export function analysisStartBlockedByMissingSonara(
  selections: readonly AnalysisSelection[],
  currentSonaraTrackCount: number
) {
  if (currentSonaraTrackCount > 0 || selections.includes("sonara")) {
    return false;
  }
  return selections.some((selection) => selection !== "sonara");
}

export const analysisModelLabels: Record<AnalysisModel, string> = {
  sonara: "SONARA",
  maest: "MAEST",
  mert_v2: "MERT-v2",
  sheetsage2: "SHEETSAGE-v2",
  muq: "MuQ",
  mulan: "MuQ-MuLan",
  clap: "CLAP"
};

export function analysisModelDisplayLabel(model: string) {
  if (model === "mert_v2" || model === "sheetsage2") return analysisModelLabels[model];
  return model.toUpperCase();
}

export function describeAnalysisStart(
  stage: AnalysisPipelineStage,
  mlModels: readonly AnalysisModel[],
  limit?: number
) {
  const label = stage === "sonara"
    ? "SONARA"
    : mlModels.length
      ? `models ${mlModels.map((model) => analysisModelLabels[model]).join(", ")}`
      : "ML models";
  const scope = limit && limit > 0 ? `${limit} ${plural(limit, "track", "tracks")}` : "whole library";
  return `Analysis started: ${label} · ${scope}`;
}
