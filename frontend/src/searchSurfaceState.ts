export type PrimarySearchTab = "similarity" | "text" | "class" | "export";
export type SeedEmbeddingFamily = "maest" | "mert_v2" | "sheetsage2" | "muq" | "mulan" | "clap";
export type SeedSearchModel = "sonara" | SeedEmbeddingFamily;
export type GenericSearchTab = "text" | SeedSearchModel;
export type TabNavigationKey = "ArrowLeft" | "ArrowRight" | "Home" | "End";

export const primarySearchTabs: readonly PrimarySearchTab[] = [
  "similarity",
  "text",
  "class",
  "export"
];

export const seedEmbeddingFamilies: readonly SeedEmbeddingFamily[] = ["maest", "mert_v2", "sheetsage2", "muq", "mulan", "clap"];
export const seedSearchModels: readonly SeedSearchModel[] = ["sonara", ...seedEmbeddingFamilies];

export const seedSearchModelPresentation: Record<SeedSearchModel, { label: string; title: string; description: string }> = {
  sonara: {
    label: "SONARA",
    title: "SONARA similarity search",
    description: "Compares timbre, rhythm, dynamics, harmony and tempo by measured features. You can adjust how much each counts."
  },
  maest: {
    label: "MAEST",
    title: "MAEST seed embedding search",
    description: "Compares sound through the features of a model trained to recognize music genres and styles."
  },
  mert_v2: {
    label: "MERT-v2",
    title: "MERT-v2 seed embedding search",
    description: "Compares tracks by their stored MERT-v2 features. Several seeds set the overall direction of the search."
  },
  sheetsage2: {
    label: "SHEETSAGE-v2",
    title: "SHEETSAGE-v2 seed embedding search",
    description: "Compares tracks by the stored features of SheetSage2, a MERT-v2 encoder fine-tuned to parse rhythm, chords and melody. Several seeds set the overall direction of the search."
  },
  muq: {
    label: "MuQ",
    title: "MuQ seed embedding search",
    description: "Compares sound by learned acoustic features and their context within music segments."
  },
  mulan: {
    label: "MuQ-MuLan",
    title: "MuQ-MuLan seed embedding search",
    description: "Compares sound through a model that links music to verbal descriptions."
  },
  clap: {
    label: "CLAP",
    title: "CLAP seed embedding search",
    description: "Compares sound through a model that links audio to verbal descriptions."
  }
};

export type RequestTokenGuard = {
  begin: () => number;
  invalidate: () => void;
  isCurrent: (token: number) => boolean;
};

export function tabAfterKey<T extends string>(
  tabs: readonly T[],
  active: T,
  key: string
): T | null {
  if (!isTabNavigationKey(key) || tabs.length === 0) return null;
  if (key === "Home") return tabs[0];
  if (key === "End") return tabs[tabs.length - 1];
  const currentIndex = Math.max(0, tabs.indexOf(active));
  const delta = key === "ArrowRight" ? 1 : -1;
  return tabs[(currentIndex + delta + tabs.length) % tabs.length];
}

export function createRequestTokenGuard(): RequestTokenGuard {
  let currentToken = 0;
  return {
    begin() {
      currentToken += 1;
      return currentToken;
    },
    invalidate() {
      currentToken += 1;
    },
    isCurrent(token) {
      return currentToken === token;
    }
  };
}

export function isSeedEmbeddingFamily(value: string): value is SeedEmbeddingFamily {
  return seedEmbeddingFamilies.includes(value as SeedEmbeddingFamily);
}

export function searchTabForResultOrigin(origin: GenericSearchTab): PrimarySearchTab {
  return origin === "text" ? "text" : "similarity";
}

export function genericSearchResultIsCurrent(
  activeTab: PrimarySearchTab,
  resultOrigin: GenericSearchTab | null,
  responseKey: string,
  currentKey: string
): boolean {
  return (
    resultOrigin !== null
    && activeTab === searchTabForResultOrigin(resultOrigin)
    && Boolean(responseKey)
    && responseKey === currentKey
  );
}

function isTabNavigationKey(key: string): key is TabNavigationKey {
  return key === "ArrowLeft" || key === "ArrowRight" || key === "Home" || key === "End";
}
