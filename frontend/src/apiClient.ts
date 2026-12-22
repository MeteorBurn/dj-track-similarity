import type {
  AnalysisJobStatus,
  AnalysisPipelineRequest,
  AnalysisPipelineStatus,
  AnalysisModel,
  AnalysisResetResult,
  AudioDedupDeleteRequest,
  AudioDedupDeleteResult,
  AudioDedupGroupFilters,
  AudioDedupGroupPage,
  AudioDedupJobStatus,
  AudioDedupReportSummary,
  AudioDedupScanRequest,
  ClassifierResetResult,
  ClusterMapBands,
  ClusterMapResponse,
  DatabaseClearResult,
  DatabaseDialogResult,
  DatabaseOptimizationJobStatus,
  DatabaseSelection,
  DatabaseValidationJobStatus,
  DjSetBuildPayload,
  DjSetBuildResponse,
  DjSetPreset,
  EmbeddingLayersResponse,
  EmbeddingRandomTrackPayload,
  EmbeddingSearchPayload,
  GenreTagJobStatus,
  LayeredEmbeddingFamily,
  LibrarySummary,
  MaestMelExportRequest,
  PreviewInfo,
  PromotedClassifier,
  RhythmLabCollectionSaveResult,
  RhythmLabLaunchResult,
  RhythmLabStatus,
  ScanRequest,
  ScanStats,
  SearchResult,
  TextSearchExecution,
  ServerShutdownResult,
  SonaraMixerWeights,
  SonaraModifiers,
  SonaraStructureResponse,
  Track,
  TrackDeleteResult,
  TrackDetail,
  TrackIdentity,
  TrackPage,
  SheetSage2TimelineResponse
} from "./api";
import { isAbortError } from "./errors";

type TrackQueryParams = {
  query?: string;
  searchMode?: "like" | "fts";
  preset?: string;
  liked?: boolean;
  classifierMinScores?: Record<string, number>;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
};

type FilteredTracksPayload = {
  query?: string;
  searchMode?: "like" | "fts";
  preset?: string;
  liked?: boolean;
  classifierMinScores?: Record<string, number>;
};

type SonaraSearchPayload = {
  seed_track_ids: number[];
  limit: number;
  mixer_weights: SonaraMixerWeights;
  modifiers: SonaraModifiers;
  min_similarity?: number | null;
};

type SonaraRandomTrackPayload = {
  exclude_track_ids: number[];
};

export type TextSearchPayload = {
  input_mode?: "preset" | "custom";
  comparison_mode?: "single" | "product_ab";
  comparison_id?: string;
  positive_queries: string[];
  analysis_family?: "clap" | "mulan";
  negative_queries?: string[];
  negative_weight?: number;
  limit: number;
  min_similarity?: number | null;
  device?: "auto" | "cpu" | "cuda";
  /** The selected labels the bank was composed from; part of the query
   * identity that stored feedback is keyed by. */
  preset_keys?: string[];
  /** Apply stored feedback for this exact query and model. The PROMPT UI
   * requests this automatically in single-model searches, never in A/B. */
  use_feedback?: boolean;
};

/** Which text models are resident; a search on any other pays the load first. */
type TextSearchWarmupStatus = {
  loaded: Array<{ analysis_family: "clap" | "mulan"; device: string }>;
};

type TextSearchFeedbackPayload = {
  run_id: string; track_uuid: string; verdict: -1 | 0 | 1; expected_revision: number;
};
type TextSearchFeedbackResult = {
  query_key: string; track_uuid: string; verdict: -1 | 0 | 1; revision: number;
};
type TextSearchFeedbackLookupPayload = { run_id: string; track_uuids: string[] };
type TextSearchFeedbackLookupResult = {
  query_key: string; verdicts: Record<string, { verdict: -1 | 0 | 1; revision: number }>;
};
/** Which text model hears a label better, as the owner decided in A/B. */
export type PromptModelDecision = "clap" | "mulan" | "both" | "neither";
type PromptDecisionEntry = { model: PromptModelDecision; updated_at: string };
/** Keyed by preset key; a label without a decision has no entry. */
export type PromptDecisions = Record<string, PromptDecisionEntry>;
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function responseErrorMessage(text: string, fallback: string): string {
  if (!text) return fallback;
  try {
    const payload: unknown = JSON.parse(text);
    if (
      typeof payload === "object"
      && payload !== null
      && "detail" in payload
      && typeof payload.detail === "string"
    ) {
      return payload.detail;
    }
  } catch {
    // Plain-text errors remain valid API error messages.
  }
  return text;
}

async function requestOnce<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new ApiError(
      response.status,
      responseErrorMessage(text, response.statusText),
    );
  }
  // 204 carries no body, so there is nothing to parse.
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

// A pooled connection can be closed between two polls, so the next request
// fails before it reaches the server. Reading again immediately opens a fresh
// connection instead of surfacing that as a transfer error.
async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const method = (options?.method ?? "GET").toUpperCase();
  const retryable = method === "GET" || method === "HEAD";
  try {
    return await requestOnce<T>(path, options);
  } catch (error) {
    if (!retryable || error instanceof ApiError || isAbortError(error)) throw error;
    if (options?.signal?.aborted) throw error;
    return requestOnce<T>(path, options);
  }
}

const databaseApi = {
  currentDatabase: () => request<DatabaseSelection>("/api/database/current"),
  databaseDialog: () =>
    request<DatabaseDialogResult>("/api/database/dialog", {
      method: "POST",
      body: JSON.stringify({})
    }),
  switchDatabase: (path: string, { create }: { create: boolean }) =>
    request<DatabaseSelection>("/api/database/switch", {
      method: "POST",
      body: JSON.stringify({ path, create })
    }),
  clearDatabase: (catalogUuid: string) =>
    request<DatabaseClearResult>("/api/database/clear", {
      method: "POST",
      body: JSON.stringify({ catalog_uuid: catalogUuid })
    })
};

const libraryApi = {
  sonaraStructure: (track: TrackIdentity, signal?: AbortSignal) => {
    const params = new URLSearchParams({ catalog_uuid: track.catalog_uuid, track_uuid: track.track_uuid });
    return request<SonaraStructureResponse>(`/api/tracks/${track.track_id}/sonara-structure?${params}`, { signal });
  },
  sheetsage2Timeline: (track: TrackIdentity, signal?: AbortSignal) => {
    const params = new URLSearchParams({ catalog_uuid: track.catalog_uuid, track_uuid: track.track_uuid });
    return request<SheetSage2TimelineResponse>(`/api/tracks/${track.track_id}/sheetsage2-timeline?${params}`, { signal });
  },
  deleteTrack: (track: TrackIdentity) =>
    request<TrackDeleteResult>(`/api/tracks/${track.track_id}`, {
      method: "DELETE",
      body: JSON.stringify({
        catalog_uuid: track.catalog_uuid,
        track_uuid: track.track_uuid,
      }),
    }),
  tracks: (params: TrackQueryParams = {}) => {
    const search = new URLSearchParams();
    if (params.query) search.set("q", params.query);
    if (params.searchMode) search.set("search_mode", params.searchMode);
    if (params.preset) search.set("preset", params.preset);
    if (params.liked) search.set("liked", "true");
    if (params.classifierMinScores && Object.keys(params.classifierMinScores).length) {
      search.set("classifier_min_scores", JSON.stringify(params.classifierMinScores));
    }
    if (params.limit != null) search.set("limit", String(params.limit));
    if (params.offset != null) search.set("offset", String(params.offset));
    return request<TrackPage>(`/api/tracks?${search.toString()}`, {
      signal: params.signal,
    });
  },
  filteredTracks: (payload: FilteredTracksPayload) =>
    request<Track[]>("/api/tracks/filtered", {
      method: "POST",
      body: JSON.stringify({
        query: payload.query || "",
        search_mode: payload.searchMode || "like",
        preset: payload.preset || "all",
        liked: payload.liked || false,
        classifier_min_scores: payload.classifierMinScores || {}
      })
    }),
  track: (trackId: number, options?: { signal?: AbortSignal }) =>
    request<TrackDetail>(`/api/tracks/${trackId}`, {
      signal: options?.signal,
    }),
  previewInfo: (trackId: number, options?: { signal?: AbortSignal }) =>
    request<PreviewInfo>(`/api/tracks/${trackId}/preview-info`, {
      signal: options?.signal,
    }),
  revealTrackFile: (trackId: number) =>
    request<{ path: string }>(`/api/tracks/${trackId}/reveal`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  setTrackLiked: (track: Track, liked: boolean) =>
    request<Track>(`/api/tracks/${track.track_id}/liked`, {
      method: "POST",
      body: JSON.stringify({
        catalog_uuid: track.catalog_uuid,
        track_uuid: track.track_uuid,
        liked,
      })
    }),
  librarySummary: () => request<LibrarySummary>("/api/library/summary"),
  scan: (payload: ScanRequest) =>
    request<ScanStats>("/api/library/scan", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  refreshTags: (workers: number) =>
    request<ScanStats>("/api/library/tags/refresh", {
      method: "POST",
      body: JSON.stringify({ workers })
    }),
  scanJob: (jobId: string) => request<ScanStats>(`/api/library/scan/jobs/${jobId}`),
  latestScanJob: () => request<ScanStats | null>("/api/library/scan/jobs/latest"),
  cancelScanJob: (jobId: string) =>
    request<ScanStats>(`/api/library/scan/jobs/${jobId}/cancel`, {
      method: "POST",
      body: JSON.stringify({})
    }),
  startDatabaseOptimization: () => request<DatabaseOptimizationJobStatus>("/api/database/optimization/jobs", { method: "POST", body: JSON.stringify({}) }),
  databaseOptimizationJob: (jobId: string) => request<DatabaseOptimizationJobStatus>(`/api/database/optimization/jobs/${jobId}`),
  latestDatabaseOptimizationJob: () => request<DatabaseOptimizationJobStatus | null>("/api/database/optimization/jobs/latest"),
  startDatabaseValidation: () => request<DatabaseValidationJobStatus>("/api/database/validation/jobs", { method: "POST", body: JSON.stringify({}) }),
  databaseValidationJob: (jobId: string) => request<DatabaseValidationJobStatus>(`/api/database/validation/jobs/${jobId}`),
  latestDatabaseValidationJob: () => request<DatabaseValidationJobStatus | null>("/api/database/validation/jobs/latest"),
  cancelDatabaseValidation: (jobId: string) =>
    request<DatabaseValidationJobStatus>(`/api/database/validation/jobs/${jobId}/cancel`, {
      method: "POST"
    })
};

const shellApi = {
  chooseFolder: () =>
    request<{ path: string | null }>("/api/dialog/folder", {
      method: "POST",
      body: JSON.stringify({})
    }),
  rhythmLabStatus: () => request<RhythmLabStatus>("/api/rhythm-lab/status"),
  launchRhythmLab: () =>
    request<RhythmLabLaunchResult>("/api/rhythm-lab/launch", {
      method: "POST",
      body: JSON.stringify({})
    }),
  shutdownServer: () =>
    request<ServerShutdownResult>("/api/server/shutdown", {
      method: "POST",
      headers: { "X-DJ-Track-Similarity-Action": "shutdown-server" },
      body: JSON.stringify({})
    })
};

const analysisApi = {
  exportMaestMel: async (trackId: number, payload: MaestMelExportRequest): Promise<Blob> => {
    const response = await fetch(`/api/tracks/${trackId}/maest/mel-spectrogram`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new ApiError(response.status, responseErrorMessage(await response.text(), response.statusText));
    }
    return response.blob();
  },
  resetAnalysis: (analysisFamily: AnalysisModel) =>
    request<AnalysisResetResult>("/api/analysis/reset", {
      method: "POST",
      body: JSON.stringify({ analysis_family: analysisFamily })
    }),
  analysisJob: (jobId: string) => request<AnalysisJobStatus>(`/api/analysis/jobs/${jobId}`),
  latestAnalysisJob: () => request<AnalysisJobStatus | null>("/api/analysis/jobs/latest"),
  cancelAnalysisJob: (jobId: string) =>
    request<AnalysisJobStatus>(`/api/analysis/jobs/${jobId}/cancel`, {
      method: "POST",
      body: JSON.stringify({})
    }),
  analyzeClassifier: (classifier: string, limit?: number) =>
    request<AnalysisJobStatus>(`/api/classifiers/${classifier}/analyze`, {
      method: "POST",
      body: JSON.stringify({ limit: limit || null })
    }),
  analysisPipelineStart: (payload: AnalysisPipelineRequest) => request<AnalysisPipelineStatus>("/api/analysis/pipelines", { method: "POST", body: JSON.stringify(payload) }),
  analysisPipeline: (jobId: string) => request<AnalysisPipelineStatus>(`/api/analysis/pipelines/${jobId}`),
  latestAnalysisPipeline: () => request<AnalysisPipelineStatus | null>("/api/analysis/pipelines/latest"),
  cancelAnalysisPipeline: (jobId: string) => request<AnalysisPipelineStatus>(`/api/analysis/pipelines/${jobId}/cancel`, { method: "POST" }),
  resetClassifier: (classifierKey: string) =>
    request<ClassifierResetResult>("/api/classifiers/reset", {
      method: "POST",
      body: JSON.stringify({ classifier_key: classifierKey })
    }),
  classifierJob: (classifier: string, jobId: string) => request<AnalysisJobStatus>(`/api/classifiers/${classifier}/analyze/jobs/${jobId}`),
  latestClassifierJob: (classifier: string) => request<AnalysisJobStatus | null>(`/api/classifiers/${classifier}/analyze/jobs/latest`),
  cancelClassifierJob: (classifier: string, jobId: string) =>
    request<AnalysisJobStatus>(`/api/classifiers/${classifier}/analyze/jobs/${jobId}/cancel`, {
      method: "POST",
      body: JSON.stringify({})
    }),
  classifiers: () => request<PromotedClassifier[]>("/api/classifiers")
};

const searchApi = {
  embeddingLayers: (family: LayeredEmbeddingFamily, options?: { signal?: AbortSignal }) =>
    request<EmbeddingLayersResponse>(`/api/library/embedding-layers/${family}`, { signal: options?.signal }),
  search: (payload: EmbeddingSearchPayload, options?: { signal?: AbortSignal }) =>
    request<SearchResult[]>("/api/search", {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    }),
  clusterMap: (payload: EmbeddingSearchPayload, options?: { signal?: AbortSignal }) =>
    request<ClusterMapResponse>("/api/search/cluster-map", {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    }),
  clusterMapBands: (trackIds: number[], options?: { signal?: AbortSignal }) =>
    request<ClusterMapBands[]>("/api/search/cluster-map/bands", {
      method: "POST",
      body: JSON.stringify({ track_ids: trackIds }),
      signal: options?.signal,
    }),
  sonaraSearch: (payload: SonaraSearchPayload, options?: { signal?: AbortSignal }) =>
    request<SearchResult[]>("/api/search/sonara", {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    }),
  randomSonaraTrack: (payload: SonaraRandomTrackPayload, options?: { signal?: AbortSignal }) =>
    request<Track>("/api/search/sonara/random-track", {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    }),
  randomEmbeddingTrack: (payload: EmbeddingRandomTrackPayload, options?: { signal?: AbortSignal }) =>
    request<Track>("/api/search/random-track", {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    }),
  textSearch: (payload: TextSearchPayload, options?: { signal?: AbortSignal }) =>
    request<{ results: SearchResult[]; execution: TextSearchExecution }>("/api/search/text", {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    }),
  textSearchWarmupStatus: (options?: { signal?: AbortSignal }) =>
    request<TextSearchWarmupStatus>("/api/search/text/warmup", {
      signal: options?.signal,
    }),
  textSearchFeedback: (payload: TextSearchFeedbackPayload) =>
    request<TextSearchFeedbackResult>("/api/search/text/feedback", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  textSearchFeedbackLookup: (
    payload: TextSearchFeedbackLookupPayload,
    options?: { signal?: AbortSignal },
  ) =>
    request<TextSearchFeedbackLookupResult>("/api/search/text/feedback/lookup", {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    }),
  textPromptDecisions: (options?: { signal?: AbortSignal }) =>
    request<{ decisions: PromptDecisions }>("/api/search/text/decisions", {
      signal: options?.signal,
    }),
  // The preset key goes into the path unencoded: its "/" is part of the key,
  // and the server route takes the rest of the path.
  saveTextPromptDecision: (presetKey: string, model: PromptModelDecision) =>
    request<PromptDecisionEntry>(`/api/search/text/decisions/${presetKey}`, {
      method: "PUT",
      body: JSON.stringify({ model }),
    }),
  clearTextPromptDecision: (presetKey: string) =>
    request<void>(`/api/search/text/decisions/${presetKey}`, { method: "DELETE" }),
};

const djSetApi = {
  djsetPresets: (options?: { signal?: AbortSignal }) =>
    request<DjSetPreset[]>("/api/djset/presets", { signal: options?.signal }),
  djsetBuild: (payload: DjSetBuildPayload, options?: { signal?: AbortSignal }) =>
    request<DjSetBuildResponse>("/api/djset/build", {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    }),
};

const playlistApi = {
  exportPlaylist: (name: string, track_ids: number[], output_dir: string, format: "m3u" | "csv") =>
    request<{ path: string }>("/api/export", {
      method: "POST",
      body: JSON.stringify({ name, track_ids, output_dir, format })
    }),
  saveRhythmLabCollection: (name: string, tracks: Track[], mode: "append" | "replace" = "append") =>
    request<RhythmLabCollectionSaveResult>("/api/rhythm-lab/collections", {
      method: "POST",
      body: JSON.stringify({
        name,
        tracks: tracks.map((track) => ({
          track_id: track.track_id,
          catalog_uuid: track.catalog_uuid,
          track_uuid: track.track_uuid,
        })),
        source: "main_ui_playlist",
        mode,
      })
    })
};

const tagApi = {
  genreTagJobStart: (catalogUuid: string) =>
    request<GenreTagJobStatus>("/api/tags/genres/jobs", {
      method: "POST",
      body: JSON.stringify({ catalog_uuid: catalogUuid })
    }),
  genreTagJobLatest: () => request<GenreTagJobStatus | null>("/api/tags/genres/jobs/latest"),
  genreTagJob: (jobId: string) => request<GenreTagJobStatus>(`/api/tags/genres/jobs/${jobId}`),
  cancelGenreTagJob: (jobId: string) =>
    request<GenreTagJobStatus>(`/api/tags/genres/jobs/${jobId}/cancel`, {
      method: "POST"
    })
};

const audioDedupApi = {
  audioDedupStart: (payload: AudioDedupScanRequest) =>
    request<AudioDedupJobStatus>("/api/audio-dedup/jobs", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  audioDedupJob: (jobId: string) => request<AudioDedupJobStatus>(`/api/audio-dedup/jobs/${jobId}`),
  latestAudioDedupJob: () => request<AudioDedupJobStatus | null>("/api/audio-dedup/jobs/latest"),
  cancelAudioDedupJob: (jobId: string) =>
    request<AudioDedupJobStatus>(`/api/audio-dedup/jobs/${jobId}/cancel`, { method: "POST" }),
  audioDedupReports: () => request<AudioDedupReportSummary[]>("/api/audio-dedup/reports"),
  audioDedupGroups: (reportId: string, filters: AudioDedupGroupFilters = {}) => {
    const params = new URLSearchParams();
    if (filters.offset !== undefined) params.set("offset", String(filters.offset));
    if (filters.limit !== undefined) params.set("limit", String(filters.limit));
    for (const value of filters.confidence ?? []) params.append("confidence", value);
    if (filters.min_fingerprint !== undefined && filters.min_fingerprint !== null) {
      params.set("min_fingerprint", String(filters.min_fingerprint));
    }
    if (filters.path_contains) params.set("path_contains", filters.path_contains);
    const query = params.toString();
    return request<AudioDedupGroupPage>(
      `/api/audio-dedup/reports/${encodeURIComponent(reportId)}/groups${query ? `?${query}` : ""}`
    );
  },
  deleteAudioDedupReport: (reportId: string) =>
    request<{ report_id: string; removed: string[] }>(
      `/api/audio-dedup/reports/${encodeURIComponent(reportId)}`,
      { method: "DELETE" }
    ),
  audioDedupDelete: (reportId: string, payload: AudioDedupDeleteRequest) =>
    request<AudioDedupDeleteResult>(
      `/api/audio-dedup/reports/${encodeURIComponent(reportId)}/delete`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  audioDedupXlsxUrl: (reportId: string) =>
    `/api/audio-dedup/reports/${encodeURIComponent(reportId)}/xlsx`
};

export const api = {
  ...databaseApi,
  ...libraryApi,
  ...shellApi,
  ...analysisApi,
  ...searchApi,
  ...djSetApi,
  ...playlistApi,
  ...tagApi,
  ...audioDedupApi
};
