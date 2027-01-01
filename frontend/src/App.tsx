import { useSearchRequests } from "./useSearchRequests";
import { useEmbeddingLayers } from "./useEmbeddingLayers";
import { useTextSearch } from "./useTextSearch";
import { useJobState } from "./useJobState";
import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, BookOpen, ChartSpline, FlaskConical, ListMusic, Moon, Power, RefreshCcw, ScrollText, Square, Sun } from "lucide-react";
import { PlayerDock } from "./PlayerDock";
import { PlaylistExportPanel, saveTargetLabels, type SaveTarget } from "./PlaylistExportPanel";
import {
  AnalysisModel,
  api,
  DatabaseValidationJobStatus,
  PromotedClassifier,
  RhythmLabLaunchResult,
  RhythmLabStatus,
  ScanRequest,
  Track,
  TrackDetail,
} from "./api";
import {
  analysisModelDisplayLabel,
  analysisSelectionOrder,
  analysisStartBlockedByMissingSonara,
  defaultStageSelections,
  describeAnalysisStart,
  type AnalysisSelection,
  type StageSelection
} from "./analysisSelection";
import {
  textPromptAxes,
  textPromptPresets
} from "./textPromptPresets";
import { classifierIsAvailable, classifierScoringBlockedReason } from "./classifierCompatibility";
import { ConfirmationDialog, LogFrameDialog } from "./dialogs";
import { AudioDedupDialog } from "./AudioDedupDialog";
import { plural } from "./audioDedupView";
import { exportDirectoryError } from "./exportView";
import { helpText } from "./helpText";
import { cancelAnalysisJob, scanSummary, stageIndicatorLabel } from "./jobUi";
import type { ProcessLogKind } from "./jobUi";
import { LibraryPanel } from "./LibraryPanel";
import { MLAnalysisSettingsDialog } from "./MLAnalysisSettingsDialog";
import { errorText, isAbortError } from "./errors";
import { ScanImportDialog } from "./ScanImportDialog";
import { SonaraAnalysisSettingsDialog } from "./SonaraAnalysisSettingsDialog";
import {
  appendVisibleTracksToPlaylist,
  nextLibraryPlaybackTrack,
  previousLibraryPlaybackTrack
} from "./libraryView";
import { SearchPlaylistPanel, type SearchFiltersState } from "./SearchPlaylistPanel";
import { SetWorkspace, type SetPlayer } from "./SetWorkspace";
import { shutdownApplication } from "./shutdownApplication";
import {
  loadSonaraAnalysisSettings,
  saveSonaraAnalysisSettings,
  selectedSonaraBpmRange,
  sonaraBpmRangeArgument,
  type SonaraAnalysisSettings,
  type SonaraBpmRange,
} from "./sonaraAnalysisSettings";
import {
  loadMLAnalysisSettings,
  saveMLAnalysisSettings,
  type MLAnalysisSettings,
  withMLStagingFolder,
} from "./mlAnalysisSettings";
import {
  boundScanDuration,
  loadScanImportSettings,
  saveScanImportSettings,
  scanBitDepths,
  scanExtensionsFor,
  scanFilterFor,
  scanSampleRates,
  type ScanImportSettings,
} from "./scanImportSettings";
import {
  createRequestTokenGuard,
  genericSearchResultIsCurrent,
  type PrimarySearchTab,
  type SeedSearchModel,
} from "./searchSurfaceState";
import { TrackMetadataDialog } from "./TrackMetadataDialog";
import { TrackPanel } from "./TrackPanel";
import { displayTrack, sameTrackIdentity } from "./trackDisplay";
import { applyTheme, resolveInitialTheme, themeStorageKey, type ThemeMode } from "./theme";
import { TooltipLayer, useGlobalTooltip } from "./tooltipLayer";
import { useActivityLog } from "./useActivityLog";
import { useAudioPreview } from "./useAudioPreview";
import { useConfirmation } from "./useConfirmation";
import { useLibraryState } from "./useLibraryState";
import { MAX_SEED_TRACKS, useSearchPlaylist } from "./useSearchPlaylist";
import type { PreviewTarget } from "./useSearchPlaylist";

type Notice = { kind: "ok" | "error" | "warn" | "idle"; text: string };
type DeviceMode = "auto" | "cpu" | "cuda";
type ResetAdapter = AnalysisModel;
type PlaybackSource = "playlist" | Track[];

const defaultNotice: Notice = { kind: "ok", text: "Ready" };
const analysisModelOrder = analysisSelectionOrder;
const defaultScanWorkers = 8;
const maxScanWorkers = 16;

function openRhythmLabWindow(result: RhythmLabLaunchResult, pendingWindow: Window | null) {
  if (pendingWindow) {
    pendingWindow.location.href = result.url;
    return pendingWindow;
  }
  return window.open(result.url, "_blank", "noopener,noreferrer");
}

export function App() {
  const tooltip = useGlobalTooltip();
  const [databasePath, setDatabasePath] = useState<string | null>(null);
  const [databaseCatalogUuid, setDatabaseCatalogUuid] = useState<string | null>(null);
  const databaseCatalogUuidRef = useRef(databaseCatalogUuid);
  databaseCatalogUuidRef.current = databaseCatalogUuid;
  const databaseGenerationRef = useRef(0);
  const selectedGeneration = databaseGenerationRef.current;

  function isCurrentCatalog(catalogUuid: string) {
    return selectedGeneration === databaseGenerationRef.current && catalogUuid === databaseCatalogUuidRef.current;
  }
  const suppressNextLibraryRefresh = useRef(false);
  const startupInitializationStarted = useRef(false);
  const { activityLog, appendActivity } = useActivityLog();
  const {
    libraryTotal,
    libraryOffset,
    libraryLoading,
    libraryError,
    librarySummary,
    query,
    setQuery,
    searchMode,
    setSearchMode,
    libraryPreset,
    librarySortDirection,
    likedOnly,
    classifierMinScores,
    setClassifierMinScores,
    orderedTracks,
    hasTracks,
    canGoBack,
    canGoForward,
    adoptDatabaseScope,
    refreshLibrary,
    refreshLibrarySummary,
    resetLibraryState,
    changeLibraryPage,
    jumpToLibraryPage,
    toggleLibraryPreset,
    toggleLikedOnly,
    toggleLibrarySortDirection,
    updateTrackLiked
  } = useLibraryState({
    databaseSelected: Boolean(databasePath),
    databaseKey: databaseCatalogUuid
  });
  // An action outlives the render that started it: after an await, reload by the filters on screen now.
  const latestLibrary = useRef({ refreshLibrary, refreshLibrarySummary, updateTrackLiked });
  useEffect(() => { latestLibrary.current = { refreshLibrary, refreshLibrarySummary, updateTrackLiked }; });
  const {
    catalogRemoval,
    outputDir,
    setOutputDir,
    seeds,
    results,
    setResults,
    playlist,
    setPlaylist,
    playlistName,
    setPlaylistName,
    metadataTrack,
    setMetadataTrack,
    setSeedTracks,
    seedSet,
    playlistSet,
    seedTracks,
    addSeed,
    removeSeed,
    removeFromPlaylist,
    togglePlaylist,
    forgetTrack,
    forgetTrackIds,
    resetSearchPlaylistState
  } = useSearchPlaylist({
    onActivity: appendActivity,
    onPlaylistRemoval: handlePlaylistRemoval,
    onSeedLimit: () => setNotice({ kind: "warn", text: `No more than ${MAX_SEED_TRACKS} seed tracks: remove one to add another` })
  });
  const [seedSearchModel, setSeedSearchModel] = useState<SeedSearchModel>("sonara");
  const embeddingLayers = useEmbeddingLayers(seedSearchModel, databasePath, databaseCatalogUuid, librarySummary);
  const [activeSearchTab, setActiveSearchTab] = useState<PrimarySearchTab>("similarity");
  const [classifiers, setClassifiers] = useState<PromotedClassifier[]>([]);
  const [scanImportOpen, setScanImportOpen] = useState(false);
  const [sonaraSettingsDialogOpen, setSonaraSettingsDialogOpen] = useState(false);
  const [mlSettingsDialogOpen, setMlSettingsDialogOpen] = useState(false);
  const [scanImportStartToast, setScanImportStartToast] = useState(false);
  const [rhythmLabStatus, setRhythmLabStatus] = useState<RhythmLabStatus | null>(null);
  const [processLogKind, setProcessLogKind] = useState<ProcessLogKind>("scan");
  const [analysisLimit, setAnalysisLimit] = useState(0);
  const [analysisTrackBatchSize, setAnalysisTrackBatchSize] = useState(8);
  const [analysisInferenceBatchSize, setAnalysisInferenceBatchSize] = useState(16);
  const [sonaraSettings, setSonaraSettings] = useState<SonaraAnalysisSettings>(
    () => loadSonaraAnalysisSettings(),
  );
  const [mlSettings, setMlSettings] = useState<MLAnalysisSettings>(
    () => loadMLAnalysisSettings(),
  );
  const [analysisDevice, setAnalysisDevice] = useState<DeviceMode>("auto");
  const [selectedStages, setSelectedStages] = useState<StageSelection[]>(defaultStageSelections);
  const [initialLibraryLoaded, setInitialLibraryLoaded] = useState(false);
  const [scanImportSettings, setScanImportSettings] = useState<ScanImportSettings>(
    () => loadScanImportSettings(),
  );
  const [notice, setNotice] = useState<Notice>(defaultNotice);
  const [logFrameOpen, setLogFrameOpen] = useState(false);
  const [audioDedupOpen, setAudioDedupOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => resolveInitialTheme());
  const [setOpen, setSetOpen] = useState(false);
  const setPlayer = useRef<SetPlayer | null>(null);
  const [setPlayingTrackId, setSetPlayingTrackId] = useState<number | null>(null);
  const [guidePage, setGuidePage] = useState<string | null>(null);
  const lastGuidePage = useRef("overview.html");
  const [saveTargets, setSaveTargets] = useState<SaveTarget[]>(["m3u"]);
  const { confirmation, requestConfirmation, confirmPendingAction, cancelConfirmation } = useConfirmation();
  // One optimization prompt per finished validation, however many polls observe it.
  const optimizationPromptedForJob = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [serverShutdownAccepted, setServerShutdownAccepted] = useState(false);
  const [libraryPlaybackShuffle, setLibraryPlaybackShuffle] = useState(false);
  const [repeatTrack, setRepeatTrack] = useState(false);
  const [filters, setFilters] = useState<SearchFiltersState>({
    limit: 20,
    sonaraMixer: {
      timbre: 1,
      rhythm: 1,
      dynamics: 0.8,
      harmonic: 0.8,
      tempo: 0.35
    },
    sonaraModifiers: {
      brightness: 0,
      rhythm_density: 0,
      dynamic_range: 0,
      loudness: 0
    }
  });

  const {
    selectedPresetKeys,
    textFeedbackContext,
    executions, feedbackPending, feedbackReady,
    textFeedbackVerdicts,
    textCompareModels,
    setTextCompareModels,
    textModelLoadingLabel,
    textComparison,
    textQuery,
    promptNegativeWeight,
    textNegativeQuery,
    textUseNegativePrompt,
    setTextUseNegativePrompt,
    textEmbeddingFamily,
    clearPromptPresets,
    togglePromptPreset,
    changeTextEmbeddingFamily,
    handleTextSearch,
    cancelTextSearch,
    handleTextResultFeedback,
    updateTextSearchTrackLiked,
  } = useTextSearch({
    embeddingCounts: { clap: librarySummary.clap, mulan: librarySummary.mulan },
    databasePath,
    databaseCatalogUuid,
    filters,
    analysisDevice,
    setNotice,
    appendActivity,
  });
  const searchRequests = useSearchRequests({
    databasePath,
    databaseCatalogUuid,
    seedTracks,
    seeds,
    filters,
    textUseNegativePrompt,
    selectedPresetKeys,
    textCompareModels,
    analysisDevice,
    textEmbeddingFamily,
    seedSearchModel,
    embeddingLayer: embeddingLayers.layer,
    embeddingBlendLayer: embeddingLayers.blendLayer,
    setResults,
    addSeed,
    setNotice,
    appendActivity,
  });
  const {
    genericSearchPending,
    randomSonaraTrackPending,
    randomEmbeddingTrackPending,
    genericSearchResultState,
    genericSearchInputKey,
    cancelGenericSearchRequest,
    cancelRandomTrackRequest,
    handleSonaraSearch,
    handleAddRandomSonaraTrack,
    handleAddRandomEmbeddingTrack,
    handleEmbeddingSearch,
  } = searchRequests;
  const {
    analysisJob,
    setAnalysisJob,
    analysisPipelineJob,
    setAnalysisPipelineJob,
    scanJob,
    setScanJob,
    genreTagJob,
    setGenreTagJob,
    databaseValidationJob,
    setDatabaseValidationJob,
    databaseOptimizationJob,
    setDatabaseOptimizationJob,
    audioDedupJob,
    setAudioDedupJob,
    scanRunning,
    analysisRunning,
    genreTagRunning,
    databaseValidationRunning,
    databaseOptimizationRunning,
    audioDedupRunning,
    loadLatestJobs,
  } = useJobState({
    classifiers,
    setProcessLogKind,
    refreshLibrary,
    refreshLibrarySummary,
    refreshClassifierProfilesInBackground,
    setNotice,
    appendActivity,
    promptDatabaseOptimization,
  });

  const {
    preview, playingTrackId, pendingTrackId, playbackState, previewAudioRef, sourceKey, sourceUrl,
    togglePreview: toggleAudioPreview, seekPreview, stopPreview, updatePreviewTrack,
  } = useAudioPreview({
    databaseKey: databaseCatalogUuid,
    onEnded: handlePreviewEnded,
    onError: (text) => setNotice({ kind: "error", text }),
  });
  const [playbackQueue, setPlaybackQueue] = useState<{
    databaseKey: string | null;
    source: PlaybackSource;
    removed?: { track: Track; before: number[] };
  } | null>(null);
  const playbackSource = playbackQueue?.databaseKey === databaseCatalogUuid ? playbackQueue.source : null;
  const playbackTracks = useMemo(() => {
    if (playbackSource !== "playlist") return playbackSource ?? orderedTracks;
    const removed = playbackQueue?.removed;
    if (!removed || removed.track.track_id !== preview?.track_id || playlistSet.has(preview.track_id)) return playlist;
    // Only surviving predecessors count, including after a batch of catalog deletions.
    const index = removed.before.filter(id => playlistSet.has(id)).length;
    const tracks = playlist.slice();
    tracks.splice(index, 0, removed.track);
    return tracks;
  }, [playbackSource, playbackQueue, playlist, playlistSet, orderedTracks, preview?.track_id]);
  const playbackShuffle = playbackSource === null && libraryPlaybackShuffle;
  const trackDetailRequestGuard = useRef(createRequestTokenGuard());
  const trackDetailAbortController = useRef<AbortController | null>(null);

  const stageRunning = scanImportStartToast || scanRunning || analysisRunning || genreTagRunning || databaseValidationRunning || databaseOptimizationRunning || audioDedupRunning;
  const rhythmLabRunning = Boolean(rhythmLabStatus?.running);
  const logHasErrors = useMemo(() => {
    const hasErrorEvent = activityLog.some((event) => event.level === "error")
      || (scanJob?.events || []).some((event) => event.level === "error")
      || (analysisJob?.events || []).some((event) => event.level === "error")
      || (genreTagJob?.events || []).some((event) => event.level === "error")
      || (audioDedupJob?.events || []).some((event) => event.level === "error");
    return hasErrorEvent || Boolean(analysisJob?.errors.length) || Boolean(genreTagJob?.errors.length) || Boolean(databaseValidationJob?.errors) || Boolean(databaseOptimizationJob?.error) || Boolean(audioDedupJob?.error);
  }, [activityLog, analysisJob, audioDedupJob, databaseOptimizationJob, databaseValidationJob, genreTagJob, scanJob]);
  // The library reports the one BPM range it analyses SONARA with, or none.
  // Once an analysis job has claimed it, the range is fixed until that
  // analysis is reset or the library is cleared.
  const libraryBpmRange: SonaraBpmRange = librarySummary.sonara_bpm_min != null
    && librarySummary.sonara_bpm_max != null
    ? { bpmMin: librarySummary.sonara_bpm_min, bpmMax: librarySummary.sonara_bpm_max }
    : null;
  const sonaraBpmRangeLocked = librarySummary.sonara_bpm_range_none || libraryBpmRange !== null;
  const sonaraBpmRange = sonaraBpmRangeLocked
    ? libraryBpmRange
    : selectedSonaraBpmRange(sonaraSettings);
  const analysisModelCounts: Record<AnalysisSelection, number> = {
    sonara: librarySummary.sonara,
    maest: librarySummary.maest_analysis,
    mert_v2: librarySummary.mert_v2,
    sheetsage2: librarySummary.sheetsage2,
    muq: librarySummary.muq,
    mulan: librarySummary.mulan,
    clap: librarySummary.clap
  };
  const maxAnalysisTrackBatchSize = 64;
  const maxAnalysisInferenceBatchSize = 128;

  useEffect(() => {
    if (startupInitializationStarted.current) return;
    startupInitializationStarted.current = true;
    void initializeDatabase();
    void refreshRhythmLabStatus();
  }, []);

  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(themeStorageKey, theme);
    } catch {
      // Theme persistence is optional; keep the UI usable if storage is blocked.
    }
  }, [theme]);

  useEffect(() => {
    saveSonaraAnalysisSettings(sonaraSettings);
  }, [sonaraSettings]);

  useEffect(() => {
    saveMLAnalysisSettings(mlSettings);
  }, [mlSettings]);

  useEffect(() => {
    saveScanImportSettings(scanImportSettings);
  }, [scanImportSettings]);

  // Keeps the stage checkbox valid: SONARA/ML are only reachable once tracks
  // exist, and ML only once SONARA has results — mirrors the per-checkbox
  // disabled rules in LibraryPanel. Gated on the first real summary fetch so
  // the tracks: 0 startup default doesn't force DATABASE on every reload of
  // an already-analyzed library.
  useEffect(() => {
    if (!initialLibraryLoaded) return;
    if (!hasTracks) {
      setSelectedStages(["database"]);
    } else if (librarySummary.sonara < 1) {
      setSelectedStages(["sonara"]);
    }
  }, [initialLibraryLoaded, hasTracks, librarySummary.sonara]);

  useEffect(() => {
    cancelTrackDetailRequest();
  }, [databaseCatalogUuid]);

  useEffect(() => () => {
    trackDetailAbortController.current?.abort();
  }, []);

  useEffect(() => {
    if (!databasePath) return;
    if (suppressNextLibraryRefresh.current) {
      suppressNextLibraryRefresh.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void refreshLibrary(0);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    query,
    searchMode,
    libraryPreset,
    likedOnly,
    classifierMinScores,
    databasePath,
    databaseCatalogUuid
  ]);

  async function initializeDatabase() {
    try {
      const current = await api.currentDatabase();
      if (current.path !== databasePath) suppressNextLibraryRefresh.current = true;
      if (current.selected) adoptDatabaseScope(current.catalog_uuid);
      setDatabasePath(current.path);
      setDatabaseCatalogUuid(current.catalog_uuid);
      if (!current.selected) {
        resetDatabaseScopedState();
        setNotice({ kind: "idle", text: "Choose a SQLite database" });
        return;
      }
      const promotedClassifiersRequest = api.classifiers();
      await latestLibrary.current.refreshLibrary(0, {
        selected: true,
        databaseKey: current.catalog_uuid,
        refreshSummary: true
      });
      const promotedClassifiers = await promotedClassifiersRequest;
      adoptClassifierProfiles(promotedClassifiers);
      await loadLatestJobs(promotedClassifiers);
    } catch (error) {
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Could not read the current database", message);
    } finally {
      // librarySummary starts at tracks: 0 before this resolves, so the stage
      // auto-correction effect must not treat that startup default as a real
      // empty library until the first real fetch has settled.
      setInitialLibraryLoaded(true);
    }
  }

  async function refreshRhythmLabStatus() {
    try {
      setRhythmLabStatus(await api.rhythmLabStatus());
    } catch {
      setRhythmLabStatus(null);
    }
  }

  function adoptClassifierProfiles(promotedClassifiers: PromotedClassifier[]) {
    setClassifiers(promotedClassifiers);
    setClassifierMinScores((current) => {
      const availableKeys = new Set(
        promotedClassifiers
          .filter(
            (classifier) =>
              classifierIsAvailable(classifier)
              && Number(classifier.scored_tracks || 0) > 0,
          )
          .map((classifier) => classifier.classifier_key)
      );
      return Object.fromEntries(
        Object.entries(current).filter(([key]) => availableKeys.has(key))
      );
    });
  }

  async function refreshClassifierProfiles() {
    const promotedClassifiers = await api.classifiers();
    adoptClassifierProfiles(promotedClassifiers);
    return promotedClassifiers;
  }

  function refreshClassifierProfilesInBackground() {
    void refreshClassifierProfiles().catch((error) => {
      const message = errorText(error);
      appendActivity("warn", "Could not refresh CLASSIFIER profiles", message);
    });
  }

  function cancelCatalogRequests() {
    cancelGenericSearchRequest();
    cancelRandomTrackRequest();
    cancelTextSearch();
    cancelTrackDetailRequest();
  }

  function resetDatabaseScopedState() {
    databaseGenerationRef.current += 1;
    databaseCatalogUuidRef.current = null;
    stopPreview();
    setPlaybackQueue(null);
    cancelCatalogRequests();
    resetLibraryState();
    setDatabaseCatalogUuid(null);
    resetSearchPlaylistState();
    setScanJob(null);
    setAnalysisJob(null);
    setAnalysisPipelineJob(null);
    setGenreTagJob(null);
    setDatabaseValidationJob(null);
    setDatabaseOptimizationJob(null);
    setAudioDedupJob(null);
    setClassifiers([]);
  }

  async function run<T>(
    action: () => Promise<T>,
    ok: (value: T) => string | void,
    options: { refreshLibrary?: boolean; refreshSummary?: boolean } = {}
  ) {
    setBusy(true);
    try {
      const value = await action();
      if (options.refreshLibrary) {
        await latestLibrary.current.refreshLibrary(0, { refreshSummary: options.refreshSummary });
      } else if (options.refreshSummary) {
        await latestLibrary.current.refreshLibrarySummary();
      }
      const text = ok(value);
      setNotice({ kind: "ok", text: text || "Done" });
      return value;
    } catch (error) {
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Error", message);
    } finally {
      setBusy(false);
    }
  }

  function handlePrimarySearchTabChange(tab: PrimarySearchTab) {
    setActiveSearchTab(tab);
    cancelGenericSearchRequest();
    cancelTextSearch();
    if (tab === "class" && databasePath) {
      refreshClassifierProfilesInBackground();
    }
  }

  function cancelTrackDetailRequest() {
    trackDetailRequestGuard.current.invalidate();
    trackDetailAbortController.current?.abort();
    trackDetailAbortController.current = null;
    setMetadataTrack(null);
  }

  function togglePreview(track: PreviewTarget, source?: PlaybackSource | null) {
    if (source !== undefined || preview?.track_id !== track.track_id) {
      setPlaybackQueue(source ? { databaseKey: databaseCatalogUuid, source } : null);
    }
    toggleAudioPreview(track);
  }

  // Only search results are snapshots. The set follows the current playlist across pages.
  function updateCandidateTracks(update: (tracks: Track[]) => Track[]) {
    setPlaybackQueue((current) => current && current.source !== "playlist"
      ? { ...current, source: update(current.source) }
      : current);
  }

  function handlePlaylistRemoval(track: Track, index: number) {
    if (playbackSource !== "playlist" || !playbackQueue) return;
    const removed = playbackQueue.removed;
    if (track.track_id === preview?.track_id) {
      const before = playlist.slice(0, index).map(item => item.track_id);
      setPlaybackQueue({ ...playbackQueue, removed: { track, before } });
    } else if (removed && removed.before.includes(track.track_id)) {
      // A track added back later goes to the end of the set.
      const before = removed.before.filter(id => id !== track.track_id);
      setPlaybackQueue({ ...playbackQueue, removed: { ...removed, before } });
    }
  }

  function handlePreviewEnded(track: PreviewTarget) {
    if (repeatTrack) {
      toggleAudioPreview(track);
      return;
    }
    const nextTrack = nextLibraryPlaybackTrack(
      playbackTracks,
      track.track_id,
      playbackShuffle
    );
    if (nextTrack) {
      toggleAudioPreview(nextTrack);
    }
  }

  // The dock's skip buttons walk the same playback list as auto-advance;
  // "next" is exactly the track that would follow on its own, shuffle included.
  function playLibraryNeighbour(direction: "previous" | "next") {
    if (!preview) return;
    const neighbour = direction === "previous"
      ? previousLibraryPlaybackTrack(playbackTracks, preview.track_id)
      : nextLibraryPlaybackTrack(playbackTracks, preview.track_id, playbackShuffle);
    if (neighbour) toggleAudioPreview(neighbour);
  }

  async function handleTrackDetails(track: Track) {
    trackDetailAbortController.current?.abort();
    const controller = new AbortController();
    const token = trackDetailRequestGuard.current.begin();
    trackDetailAbortController.current = controller;
    setMetadataTrack(null);
    try {
      const fullTrack = await api.track(track.track_id, {
        signal: controller.signal,
      });
      if (!trackDetailRequestGuard.current.isCurrent(token)) return;
      if (
        databaseCatalogUuidRef.current !== track.catalog_uuid
        || !sameTrackIdentity(track, fullTrack)
      ) {
        throw new Error(
          "Track details changed while loading; refresh the current catalog and try again."
        );
      }
      setMetadataTrack(fullTrack);
    } catch (error) {
      if (
        !trackDetailRequestGuard.current.isCurrent(token)
        || isAbortError(error)
      ) {
        return;
      }
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Could not load the track’s tags", message);
    } finally {
      if (
        trackDetailRequestGuard.current.isCurrent(token)
        && trackDetailAbortController.current === controller
      ) {
        trackDetailAbortController.current = null;
      }
    }
  }

  function toggleStage(stage: StageSelection) {
    setSelectedStages((current) => {
      if (current.length === 1 && current.includes(stage)) return current;
      if (stage === "database" || stage === "sonara") {
        return [stage];
      }
      const mlSelections = current.filter(
        (item): item is AnalysisModel => item !== "database" && item !== "sonara",
      );
      const next = mlSelections.includes(stage)
        ? mlSelections.filter((item) => item !== stage)
        : [...mlSelections, stage];
      return next.length
        ? analysisModelOrder.filter((item) => next.includes(item))
        : current;
    });
  }

  function addVisibleTracksToPlaylist() {
    const nextPlaylist = appendVisibleTracksToPlaylist(playlist, orderedTracks);
    const added = nextPlaylist.length - playlist.length;
    if (!added) {
      setNotice({ kind: "idle", text: "Every track on this page is already in the set" });
      return;
    }
    setPlaylist(nextPlaylist);
    appendActivity("ok", "Current page added to the set", `${added} new · ${orderedTracks.length} on the page`);
    setNotice({ kind: "ok", text: `Added to the set: ${added}` });
  }

  function addSearchCandidatesToPlaylist(tracks: Track[], modelLabel: string) {
    if (
      busy || genericSearchPending
      || !genericSearchResultIsCurrent(
        activeSearchTab,
        genericSearchResultState?.origin ?? null,
        genericSearchResultState?.requestKey ?? "",
        genericSearchInputKey,
      )
    ) return;
    const nextPlaylist = appendVisibleTracksToPlaylist(playlist, tracks);
    const added = nextPlaylist.length - playlist.length;
    if (!added) {
      setNotice({ kind: "idle", text: "Every candidate shown is already in the set" });
      return;
    }
    setPlaylist(nextPlaylist);
    const sourceLabel = genericSearchResultState?.origin === "text" ? "PROMPT" : "REFERENCE";
    appendActivity("ok", `${sourceLabel} candidates added to the set`, `${modelLabel} · ${added} new · ${tracks.length} shown`);
    setNotice({ kind: "ok", text: `Added to the set: ${added}` });
  }

  async function handleAnalyzeClassifier(classifier: PromotedClassifier) {
    if (librarySummary.sonara < 1) {
      const message = "Run SONARA analysis on at least one track first";
      setNotice({ kind: "error", text: message });
      appendActivity("error", "CLASSIFIER is unavailable", message);
      return;
    }
    await run(
      async () => {
        const promotedClassifiers = await api.classifiers();
        adoptClassifierProfiles(promotedClassifiers);
        const currentClassifier = promotedClassifiers.find((candidate) => candidate.classifier_key === classifier.classifier_key);
        if (!currentClassifier) {
          throw new Error(`Cannot rescore ${classifier.name}: Classifier profile is no longer available.`);
        }
        const blockedReason = classifierScoringBlockedReason(currentClassifier);
        if (blockedReason) {
          throw new Error(`Cannot rescore ${classifier.name}: ${blockedReason}`);
        }

        appendActivity("info", "CLASSIFIER recalculation started", `${currentClassifier.name} · reset scores + analyze`);
        setProcessLogKind("analysis");
        setAnalysisJob(null);
        await api.resetClassifier(currentClassifier.classifier_key);
        return api.analyzeClassifier(currentClassifier.classifier_key);
      },
      (job) => {
        setAnalysisJob(job);
        appendActivity("ok", "Classifier job created", `${classifier.name} · ${job.job_id.slice(0, 8)} · ${job.total} ${plural(job.total, "track", "tracks")}`);
        return `${classifier.name}: ${job.total} ${plural(job.total, "track", "tracks")} to recalculate`;
      },
      { refreshLibrary: true, refreshSummary: true }
    );
  }

  async function handleResetClassifier(classifier: PromotedClassifier) {
    appendActivity("warn", "CLASSIFIER cleanup started", classifier.name);
    await run(
      () => api.resetClassifier(classifier.classifier_key),
      (result) => {
        setClassifiers((current) => current.map((candidate) => candidate.classifier_key === classifier.classifier_key ? { ...candidate, scored_tracks: 0 } : candidate));
        setClassifierMinScores((current) => {
          const next = { ...current };
          delete next[classifier.classifier_key];
          return next;
        });
        const detail = `${classifier.name} · ${result.classifier_rows_deleted} ${plural(result.classifier_rows_deleted, "score", "scores")} deleted`;
        appendActivity("ok", "CLASSIFIER data deleted", detail);
        return detail;
      },
      { refreshLibrary: true, refreshSummary: true }
    );
  }

  async function handleStartScan(request: ScanRequest) {
    appendActivity(
      "info",
      "Preparing the scan",
      request.root,
    );
    setProcessLogKind("scan");
    setScanJob(null);
    setScanImportOpen(false);
    setScanImportStartToast(true);
    setNotice({ kind: "idle", text: "Scanning the folder" });
    setBusy(true);
    try {
      const value = await api.scan(request);
      setScanJob(value);
      const detail = value.job_id ? `job ${value.job_id.slice(0, 8)} · ${value.total || 0} ${plural(value.total || 0, "file", "files")}` : scanSummary(value);
      appendActivity("ok", "Scan job created", detail);
      setNotice(
        ["queued", "running"].includes(value.state || "")
          ? { kind: "ok", text: "Loading tracks into the database" }
          : { kind: "ok", text: detail },
      );
    } catch (error) {
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Could not load tracks", message);
    } finally {
      setScanImportStartToast(false);
      setBusy(false);
    }
  }

  // The single "Start" entry point: runs whichever stage is checked in the
  // library panel. DATABASE and SONARA/ML are mutually exclusive selections
  // (toggleStage), so exactly one branch below ever applies.
  async function handleStageStart() {
    if (selectedStages.includes("database")) {
      await handleStartScan({
        root: scanImportSettings.root,
        workers: scanImportSettings.workers,
        limit: analysisLimit > 0 ? analysisLimit : undefined,
        extensions: scanExtensionsFor(scanImportSettings.selectedFormats),
        min_duration_seconds: boundScanDuration(scanImportSettings.minDurationSeconds),
        max_duration_seconds: boundScanDuration(scanImportSettings.maxDurationSeconds),
        bit_depths: scanFilterFor(scanImportSettings.selectedBitDepths, scanBitDepths),
        sample_rates_hz: scanFilterFor(scanImportSettings.selectedSampleRates, scanSampleRates),
      });
      return;
    }
    await handleAnalyzeSelected();
  }

  async function handleChooseScanFolder(): Promise<string | null> {
    setBusy(true);
    try {
      const value = await api.chooseFolder();
      if (!value.path) {
        appendActivity("info", "Folder selection cancelled");
        return null;
      }
      appendActivity("ok", "Folder selected", value.path);
      return value.path;
    } catch (error) {
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Could not choose a folder", message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleChooseStagingFolder() {
    await run(
      () => api.chooseFolder(),
      (value) => {
        if (!value.path) {
          appendActivity("info", "Staging folder selection cancelled");
          return "Staging folder selection cancelled";
        }
        setSonaraSettings((current) => ({
          ...current,
          staged: { ...current.staged, folder: value.path || "" },
        }));
        appendActivity("ok", "Staging folder selected", value.path);
        return value.path;
      }
    );
  }

  async function handleChooseMLStagingFolder() {
    await run(
      () => api.chooseFolder(),
      (value) => {
        const folder = value.path;
        if (!folder) {
          appendActivity("info", "ML staging folder selection cancelled");
          return "ML staging folder selection cancelled";
        }
        setMlSettings((current) => withMLStagingFolder(current, folder));
        appendActivity("ok", "ML staging folder selected", folder);
        return `ML staging folder: ${folder}`;
      }
    );
  }

  async function handleChooseDatabase() {
    setBusy(true);
    try {
      const choice = await api.databaseDialog();
      const path = choice.path;
      if (!path) {
        appendActivity("info", "Database selection cancelled");
        setNotice({ kind: "idle", text: "Database selection cancelled" });
        return;
      }
      if (choice.exists) {
        await handleSwitchDatabase(path, false);
        return;
      }
      // A missing file would become a new empty library, so a typo in the
      // name must not silently replace the owner's library.
      requestConfirmation({
        title: "Create a new database?",
        message: `There is no database at ${path}. Create a new empty one?`,
        onConfirm: () => handleSwitchDatabase(path, true)
      });
    } catch (error) {
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Could not choose a database", message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSwitchDatabase(path: string, create: boolean) {
    setBusy(true);
    try {
      const value = await api.switchDatabase(path, { create });
      if (value.path !== databasePath) suppressNextLibraryRefresh.current = true;
      resetDatabaseScopedState();
      adoptDatabaseScope(value.catalog_uuid);
      setDatabasePath(value.path);
      setDatabaseCatalogUuid(value.catalog_uuid);
      const promotedClassifiersRequest = api.classifiers();
      await latestLibrary.current.refreshLibrary(0, {
        selected: true,
        databaseKey: value.catalog_uuid,
        refreshSummary: true
      });
      const promotedClassifiers = await promotedClassifiersRequest;
      adoptClassifierProfiles(promotedClassifiers);
      await loadLatestJobs(promotedClassifiers);
      appendActivity("ok", "Database selected", path);
      setNotice({ kind: "ok", text: path });
    } catch (error) {
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Could not switch the database", message);
    } finally {
      setBusy(false);
    }
  }

  async function handleChooseOutputFolder() {
    await run(
      () => api.chooseFolder(),
      (value) => {
        if (!value.path) {
          appendActivity("info", "Export folder selection cancelled");
          return "Export folder selection cancelled";
        }
        setOutputDir(value.path);
        appendActivity("ok", "Export folder selected", value.path);
        return value.path;
      }
    );
  }

  async function handleCancelScan() {
    if (!scanJob?.job_id) return;
    await run(
      () => api.cancelScanJob(scanJob.job_id!),
      (job) => {
        setScanJob(job);
        appendActivity("warn", "Scan cancel requested", job.job_id?.slice(0, 8));
        return `Cancel requested: ${job.job_id?.slice(0, 8)}`;
      }
    );
  }

  async function handleAnalyzeSelected() {
    // DATABASE is handled by handleStageStart before this ever runs; the
    // mutual-exclusion in toggleStage guarantees it is absent here.
    const stageModels = selectedStages.filter((stage): stage is AnalysisSelection => stage !== "database");
    if (!stageModels.length) {
      setNotice({ kind: "error", text: "Choose at least one analysis stage" });
      return;
    }
    // toggleStage keeps SONARA and ML apart and the backend refuses to combine
    // them, so one start runs exactly one of the two stages.
    const includeSonara = stageModels.includes("sonara");
    const mlModels = includeSonara ? [] : stageModels;
    const stage = includeSonara ? "sonara" : "ml";
    if (
      includeSonara
      && sonaraSettings.mode === "staged"
      && !sonaraSettings.staged.folder.trim()
    ) {
      const message = "Choose a staging folder before starting Staged Mode";
      setNotice({ kind: "error", text: message });
      appendActivity("error", "SONARA Staged Mode is unavailable", message);
      return;
    }
    if (
      analysisStartBlockedByMissingSonara(
        stageModels,
        librarySummary.sonara
      )
    ) {
      const message = "Run SONARA analysis on at least one track first";
      setNotice({ kind: "error", text: message });
      appendActivity("error", "ML models are unavailable", message);
      return;
    }
    const limit = analysisLimit > 0 ? analysisLimit : undefined;
    const settings: string[] = [];
    if (includeSonara) {
      settings.push(
        sonaraSettings.mode === "staged"
          ? `SONARA · Staged · ${sonaraSettings.staged.folder} · Processes ${sonaraSettings.staged.processes} · Threads ${sonaraSettings.staged.threads} · BatchSize ${sonaraSettings.staged.batchSize} · StageSize ${sonaraSettings.staged.stageSize}`
          : `SONARA · Direct · BatchSize ${sonaraSettings.directBatchSize}`
      );
    }
    if (mlModels.length) {
      settings.push(
        `ML · ${mlModels.map(analysisModelDisplayLabel).join(", ")} · Device ${analysisDevice.toUpperCase()} · `
        + `Track batch ${analysisTrackBatchSize} · Inference batch ${analysisInferenceBatchSize}`
      );
    }
    settings.push(`Analyze limit ${limit ?? "all"}`);
    setProcessLogKind("analysis");
    setAnalysisJob(null);
    setAnalysisPipelineJob(null);
    await run(
      async () => {
        // Only the settings block of the started stage: the server rejects the other one.
        return api.analysisPipelineStart(
          stage === "sonara"
            ? {
                stage,
                limit,
                sonara: {
                  mode: sonaraSettings.mode,
                  direct_batch_size: sonaraSettings.directBatchSize,
                  bpm_range: sonaraBpmRangeArgument(sonaraBpmRange),
                  staged: {
                    folder: sonaraSettings.staged.folder,
                    processes: sonaraSettings.staged.processes,
                    threads: sonaraSettings.staged.threads,
                    batch_size: sonaraSettings.staged.batchSize,
                    stage_size: sonaraSettings.staged.stageSize,
                  },
                },
              }
            : {
                stage,
                limit,
                ml: {
                  mode: mlSettings.mode,
                  staged: {
                    folder: mlSettings.staged.folder,
                    copy_workers: mlSettings.staged.workers,
                    decode_workers: mlSettings.staged.workers,
                    stage_size: mlSettings.staged.stageSize,
                    inference_batch_size: analysisInferenceBatchSize,
                  },
                  models: mlModels,
                  device: analysisDevice,
                  top_k: 3,
                  track_batch_size: analysisTrackBatchSize,
                  inference_batch_size: analysisInferenceBatchSize
                },
              }
        );
      },
      (job) => {
        setAnalysisPipelineJob(job);
        appendActivity("ok", "Analysis queued", settings.join(" | "));
        return describeAnalysisStart(stage, mlModels, limit);
      }
    );
  }

  async function handleRefreshTags() {
    appendActivity("info", "Refresh tags started", "Rereading Mutagen tags for existing tracks");
    setProcessLogKind("scan");
    setScanJob(null);
    await run(
      () => api.refreshTags(defaultScanWorkers),
      (value) => {
        setScanJob(value);
        const detail = value.job_id ? `job ${value.job_id.slice(0, 8)} · ${value.total || 0} ${plural(value.total || 0, "track", "tracks")}` : scanSummary(value);
        appendActivity("ok", "Refresh tags job created", detail);
        return detail;
      }
    );
  }

  async function handleValidateDatabase() {
    await run(
      () => api.startDatabaseValidation(),
      (job) => {
        setDatabaseValidationJob(job);
        setProcessLogKind("database_validation");
        setNotice({ kind: "ok", text: "Database check started" });
      },
    );
  }

  async function handleOptimizeDatabase() {
    await run(
      () => api.startDatabaseOptimization(),
      (job) => {
        setDatabaseOptimizationJob(job);
        setProcessLogKind("database_optimization");
        return "Database optimization started";
      },
    );
  }

  function promptDatabaseOptimization(job: DatabaseValidationJobStatus) {
    // Only a clean validation earns the prompt: VACUUM must not run over a
    // library whose rows just failed their contracts.
    if (job.state !== "completed" || job.errors > 0) return;
    if (optimizationPromptedForJob.current === job.job_id) return;
    optimizationPromptedForJob.current = job.job_id;
    requestConfirmation({
      title: "Optimize the database?",
      message:
        `The check finished without errors: ${job.checked} ${plural(job.checked, "check", "checks")}, ${job.warnings} ${plural(job.warnings, "warning", "warnings")}. ` +
        "A verified backup will be created next to the database, then VACUUM and ANALYZE will run. " +
        "The backup is deleted after a second check; it stays on disk only if that check fails. " +
        "On a large database this takes several minutes, and writes to the database are paused meanwhile.",
      onConfirm: () => handleOptimizeDatabase(),
    });
  }

  async function handleClearDatabase(catalogUuid: string) {
    appendActivity("warn", "Clearing the database", "Only SQLite data is deleted, audio files are not touched");
    await run(
      () => api.clearDatabase(catalogUuid),
      (value) => {
        if (!isCurrentCatalog(catalogUuid)) return;
        cancelCatalogRequests();
        stopPreview();
        setPlaybackQueue(null);
        resetLibraryState();
        resetSearchPlaylistState();
        setScanJob(null);
        setAnalysisJob(null);
        const detail = `${value.tracks_deleted} ${plural(value.tracks_deleted, "track", "tracks")} · ${value.feature_rows_deleted} features · ${value.embedding_rows_deleted} embeddings · ${value.classifier_rows_deleted} classifiers`;
        appendActivity("ok", "Database cleared", detail);
        return detail;
      }
    );
  }

  async function handleDeleteTrack(track: TrackDetail) {
    await run(
      async () => {
        const result = await api.deleteTrack(track);
        if (!isCurrentCatalog(track.catalog_uuid)) return result;
        stopPreview((current) => "track_uuid" in current
          ? sameTrackIdentity(current as Track, track)
          : current.track_id === track.track_id);
        cancelCatalogRequests();
        forgetTrack(track);
        updateCandidateTracks((tracks) => tracks.filter((item) => !sameTrackIdentity(item, track)));
        appendActivity("ok", "Track deleted from the database", displayTrack(track));
        return result;
      },
      () => displayTrack(track),
      { refreshLibrary: true, refreshSummary: true },
    );
  }

  async function handleResetAnalysis(adapter: ResetAdapter) {
    const label = analysisModelDisplayLabel(adapter);
    appendActivity("warn", `${label} reset started`, "Clearing only these analysis results");
    await run(
      () => api.resetAnalysis(adapter),
      (result) => {
        appendActivity("ok", `${label} reset finished`, `features ${result.feature_rows_deleted} · embeddings ${result.embedding_rows_deleted} · classifiers ${result.classifier_rows_deleted}`);
        return `${label}: features ${result.feature_rows_deleted}, embeddings ${result.embedding_rows_deleted}, classifiers ${result.classifier_rows_deleted}`;
      },
      { refreshLibrary: true, refreshSummary: true }
    );
  }

  async function handleCancelAnalyze() {
    if (analysisPipelineJob && ["queued", "running"].includes(analysisPipelineJob.state)) {
      await run(
        () => api.cancelAnalysisPipeline(analysisPipelineJob.job_id),
        (job) => {
          setAnalysisPipelineJob(job);
          appendActivity("warn", "Pipeline cancel requested", job.job_id.slice(0, 8));
          return `Cancel requested: ${job.job_id.slice(0, 8)}`;
        }
      );
      return;
    }
    if (!analysisJob) return;
    await run(
      () => cancelAnalysisJob(analysisJob),
      (job) => {
        setAnalysisJob(job);
        appendActivity("warn", "Analysis cancel requested", job.job_id.slice(0, 8));
        return `Cancel requested: ${job.job_id.slice(0, 8)}`;
      }
    );
  }

  async function handleCancelGenreTags() {
    if (!genreTagJob) return;
    await run(
      () => api.cancelGenreTagJob(genreTagJob.job_id),
      (job) => {
        setGenreTagJob(job);
        appendActivity("warn", "Genre tag cancel requested", job.job_id.slice(0, 8));
        return `Cancel requested: ${job.job_id.slice(0, 8)}`;
      }
    );
  }

  async function handleCancelDatabaseValidation() {
    if (!databaseValidationJob) return;
    await run(
      () => api.cancelDatabaseValidation(databaseValidationJob.job_id),
      (job) => {
        setDatabaseValidationJob(job);
        appendActivity("warn", "Database validation cancel requested", job.job_id.slice(0, 8));
        return `Cancel requested: ${job.job_id.slice(0, 8)}`;
      }
    );
  }

  async function handleCancelAudioDedup() {
    if (!audioDedupJob) return;
    await run(
      () => api.cancelAudioDedupJob(audioDedupJob.job_id),
      (job) => {
        setAudioDedupJob(job);
        appendActivity("warn", "Audio dedup cancel requested", job.job_id.slice(0, 8));
        return `Cancel requested: ${job.job_id.slice(0, 8)}`;
      }
    );
  }

  async function handleStopActiveStage() {
    if (scanRunning) {
      await handleCancelScan();
      return;
    }
    if (analysisRunning) {
      await handleCancelAnalyze();
      return;
    }
    if (genreTagRunning) {
      await handleCancelGenreTags();
      return;
    }
    if (databaseValidationRunning) {
      await handleCancelDatabaseValidation();
      return;
    }
    if (audioDedupRunning) {
      await handleCancelAudioDedup();
      return;
    }
  }

  async function handleShutdownServer() {
    setBusy(true);
    appendActivity("warn", "Server shutdown requested");
    try {
      await shutdownApplication({
        requestShutdown: api.shutdownServer,
        onAcknowledged: () => setServerShutdownAccepted(true),
        closeWindow: () => window.close(),
      });
    } catch (error) {
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Error", message);
    } finally {
      setBusy(false);
    }
  }

  /** Saves the set in every checked format; one that fails does not stop the others. */
  async function handleSaveSet() {
    if (!playlist.length || !saveTargets.length) return;
    const pathError = saveTargets.some((target) => target !== "collection") ? exportDirectoryError(outputDir) : null;
    if (pathError) {
      setNotice({ kind: "error", text: pathError });
      appendActivity("error", "Set not saved", pathError);
      return;
    }
    const name = playlistName.trim() || "djts-playlist-title";
    const saved: string[] = [];
    const failed: string[] = [];
    setBusy(true);
    for (const target of saveTargets) {
      const label = saveTargetLabels[target];
      try {
        if (target === "collection") {
          const collection = await api.saveRhythmLabCollection(name, playlist, "append");
          appendActivity("ok", "Rhythm Lab collection", `${collection.name} · ${collection.track_count} tracks`);
        } else {
          const file = await api.exportPlaylist(name, playlist.map((track) => track.track_id), outputDir.trim(), target);
          appendActivity("ok", `${label} export`, file.path);
        }
        saved.push(label);
      } catch (error) {
        const message = errorText(error);
        appendActivity("error", `${label} not saved`, message);
        failed.push(`${label}: ${message}`);
      }
    }
    setBusy(false);
    setNotice(failed.length
      ? { kind: "error", text: `Not saved: ${failed.join("; ")}${saved.length ? `. Saved: ${saved.join(", ")}` : ""}` }
      : { kind: "ok", text: `Saved: ${saved.join(", ")}` });
  }

  // Writing genres rewrites the source audio files, so it starts only after an
  // explicit confirmation that names the file count and the replaced tag.
  function handleGenreTagsApply() {
    if (!databaseCatalogUuid) return;
    if (!librarySummary.maest_analysis) {
      setNotice({ kind: "error", text: "No MAEST genres to write" });
      return;
    }
    const count = librarySummary.maest_analysis;
    requestConfirmation({
      title: "Write genres to files?",
      message:
        `Write MAEST genres to the Genre tag of ${count} ${plural(count, "audio file", "audio files")}? ` +
        "The current Genre value in these files will be replaced. This writes directly to the files on disk.",
      onConfirm: () => startGenreTagJob(count, databaseCatalogUuid),
    });
  }

  async function startGenreTagJob(count: number, catalogUuid: string) {
    const targetText = `${count} MAEST ${plural(count, "track", "tracks")}`;
    appendActivity("warn", "Writing genres to file tags started", `${targetText} · standard Genre`);
    setProcessLogKind("genre_tags");
    setGenreTagJob(null);
    await run(() => api.genreTagJobStart(catalogUuid), (job) => {
      setGenreTagJob(job);
      appendActivity("ok", "Genre tag job created", `${job.job_id.slice(0, 8)} · ${job.total} ${plural(job.total, "track", "tracks")}`);
      return `Genre tag job ${job.job_id.slice(0, 8)}: ${job.total} ${plural(job.total, "track", "tracks")}`;
    });
  }

  async function handleToggleTrackLiked(track: Track): Promise<Track | null> {
    if (databaseCatalogUuidRef.current !== track.catalog_uuid) return null;
    const databaseGeneration = databaseGenerationRef.current;
    const nextLiked = !track.liked;
    try {
      const updated = await api.setTrackLiked(track, nextLiked);
      if (
        databaseGenerationRef.current !== databaseGeneration
        || databaseCatalogUuidRef.current !== track.catalog_uuid
        || !sameTrackIdentity(track, updated)
      ) return null;
      latestLibrary.current.updateTrackLiked(updated);
      updateTextSearchTrackLiked(updated);
      setPlaylist((current) => current.map((item) => (sameTrackIdentity(item, updated) ? updated : item)));
      setResults((current) => current.map((item) => (
        sameTrackIdentity(item.track, updated) ? { ...item, track: updated } : item
      )));
      setSeedTracks((current) => current.map((item) => (sameTrackIdentity(item, updated) ? updated : item)));
      updateCandidateTracks((tracks) => tracks.map((item) => (sameTrackIdentity(item, updated) ? updated : item)));
      updatePreviewTrack(updated);
      appendActivity(updated.liked ? "ok" : "warn", updated.liked ? "Track liked" : "Like removed", displayTrack(updated));
      return updated;
    } catch (error) {
      if (
        databaseGenerationRef.current !== databaseGeneration
        || databaseCatalogUuidRef.current !== track.catalog_uuid
      ) return null;
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Could not change the like", message);
      return null;
    }
  }

  function toggleTheme() {
    setTheme((current) => current === "dark" ? "light" : "dark");
  }

  async function handleLaunchRhythmLab() {
    const pendingWindow = window.open("about:blank", "_blank");
    if (pendingWindow) pendingWindow.opener = null;
    setBusy(true);
    try {
      const result = await api.launchRhythmLab();
      setRhythmLabStatus({
        running: true,
        managed: result.managed,
        url: result.url,
        source: result.source
      });
      const opened = openRhythmLabWindow(result, pendingWindow);
      const status = result.switched
        ? "Rhythm Lab switched to the current library"
        : result.already_running ? "Rhythm Lab is already running" : "Rhythm Lab started";
      const statusText = opened ? status : `${status}: ${result.url}`;
      if (result.switch_error) {
        setNotice({ kind: "warn", text: `${statusText}. The library was not switched: ${result.switch_error}` });
        appendActivity("warn", "Rhythm Lab did not switch the library", result.switch_error);
      } else {
        setNotice({ kind: "ok", text: statusText });
        appendActivity("ok", status, result.source ? `source ${result.source.database_path}` : result.url);
      }
    } catch (error) {
      pendingWindow?.close();
      const message = errorText(error);
      setNotice({ kind: "error", text: message });
      appendActivity("error", "Could not start Rhythm Lab", message);
    } finally {
      setBusy(false);
    }
  }

  if (serverShutdownAccepted) {
    return (
      <main className="app-shell shutdown-complete-screen">
        <section className="shutdown-complete-card" role="status">
          <Power size={30} />
          <h1>Server shutdown requested</h1>
          <p>Before starting again, wait for the server to finish in the console. If this tab did not close by itself, you can close it.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <h1>
            <AudioLines className="brand-wave" size={36} aria-hidden="true" />
            DJ Track Similarity
          </h1>
        </div>
        <nav className="workbench-nav" aria-label="Workspace">
          <button type="button" aria-pressed={!setOpen} onClick={() => setSetOpen(false)}><ListMusic size={17} aria-hidden="true" />LIBRARY</button>
          <button type="button" aria-pressed={setOpen} onClick={() => setSetOpen(true)}><ChartSpline size={17} aria-hidden="true" />SET BUILDER</button>
          <button type="button" className={rhythmLabRunning ? "running" : undefined} disabled={busy} title={`${rhythmLabRunning ? "Open" : "Start"} Rhythm Lab in a new tab`} onClick={() => void handleLaunchRhythmLab()}><FlaskConical size={17} aria-hidden="true" />RHYTHM LAB</button>
        </nav>
        <div className="topbar-actions">
          <button
            className="icon-button guide-button"
            title="Guide: how to work with DJTS, step by step"
            aria-label="Guide"
            aria-haspopup="dialog"
            onClick={() => setGuidePage(lastGuidePage.current)}
            type="button"
          >
            <BookOpen size={16} />
          </button>
          <button
            className="icon-button theme-toggle-button"
            title="Toggle theme"
            aria-label="Toggle theme"
            aria-pressed={theme === "dark"}
            onClick={toggleTheme}
            type="button"
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            className={`icon-button log-frame-button ${logFrameOpen ? "active" : ""} ${logHasErrors ? "has-errors" : ""}`}
            title="Open log"
            aria-label="Open log"
            aria-pressed={logFrameOpen}
            onClick={() => setLogFrameOpen(true)}
            type="button"
          >
            <ScrollText size={16} />
          </button>
          <button
            className="icon-button server-shutdown-button"
            title="Stop all servers and close the tab"
            aria-label="Stop all servers and close the tab"
            disabled={busy}
            onClick={() => void handleShutdownServer()}
            type="button"
          >
            <Power size={16} />
          </button>
          <button
            className="icon-button stop-button stop-active-stage-button"
            title="Stop the current scan or analysis"
            aria-label="Stop the current scan or analysis"
            disabled={busy || !stageRunning}
            onClick={() => void handleStopActiveStage()}
            type="button"
          >
            <Square size={15} />
          </button>
          <span className={`process-indicator ${stageRunning ? "running" : ""}`} title={stageIndicatorLabel(scanJob, analysisJob, genreTagJob, databaseOptimizationJob, audioDedupJob)} aria-label={stageIndicatorLabel(scanJob, analysisJob, genreTagJob, databaseOptimizationJob, audioDedupJob)}>
            <RefreshCcw size={17} />
          </span>
          <div className={`notice ${notice.kind}`} title={notice.text} role="status">
            <span
              className="notice-indicator"
              data-state={notice.kind}
              aria-hidden="true"
            />
            <span className="notice-text">{notice.text}</span>
          </div>
        </div>
      </header>

      <section className="workspace">
        <LibraryPanel
          databasePath={databasePath}
          onChooseDatabase={() => void handleChooseDatabase()}
          busy={busy}
          stageRunning={stageRunning}
          audioDedupRunning={audioDedupRunning}
          hasTracks={hasTracks}
          libraryTrackCount={librarySummary.tracks}
          maestGenreTrackCount={librarySummary.maest_analysis}
          analysisLimit={analysisLimit}
          onAnalysisLimitChange={setAnalysisLimit}
          helpText={helpText}
          onOpenScanDialog={() => setScanImportOpen(true)}
          onOpenSonaraSettingsDialog={() => setSonaraSettingsDialogOpen(true)}
          onOpenMLSettingsDialog={() => setMlSettingsDialogOpen(true)}
          onRefreshTags={() => void handleRefreshTags()}
          onWriteMaestGenres={handleGenreTagsApply}
          onClearDatabase={() => {
            if (!databaseCatalogUuid) return;
            requestConfirmation({
              title: "Clear the database?",
              message: "Delete all data from the SQLite database: tracks, analyses, embeddings and the current set? Audio files stay on disk.",
              onConfirm: () => handleClearDatabase(databaseCatalogUuid)
            });
          }}
          onValidateDatabase={() => void handleValidateDatabase()}
          onOpenAudioDedup={() => setAudioDedupOpen(true)}
          analysisCounts={analysisModelCounts}
          selectedStages={selectedStages}
          onToggleStage={toggleStage}
          scanRootSelected={Boolean(scanImportSettings.root.trim())}
          onStart={() => void handleStageStart()}
          onResetAnalysis={(adapter) => requestConfirmation({
            title: `Reset ${analysisModelDisplayLabel(adapter)}?`,
            message: `Reset the ${analysisModelDisplayLabel(adapter)} results? Audio files are not touched, and results of the other models stay.`,
            onConfirm: () => handleResetAnalysis(adapter)
          })}
        />

        <TrackPanel
          databaseSelected={Boolean(databasePath && databaseCatalogUuid)}
          query={query}
          onQueryChange={setQuery}
          searchMode={searchMode}
          onSearchModeChange={setSearchMode}
          libraryPreset={libraryPreset}
          onToggleLibraryPreset={toggleLibraryPreset}
          likedOnly={likedOnly}
          likedTrackCount={librarySummary.liked}
          onToggleLikedOnly={toggleLikedOnly}
          libraryPlaybackShuffle={libraryPlaybackShuffle}
          onToggleLibraryPlaybackShuffle={() => setLibraryPlaybackShuffle((current) => !current)}
          librarySortDirection={librarySortDirection}
          onToggleLibrarySortDirection={toggleLibrarySortDirection}
          loadError={libraryError}
          playingTrackId={playingTrackId}
          pendingTrackId={pendingTrackId}
          previewTrackId={preview?.track_id ?? null}
          tracks={orderedTracks}
          total={libraryTotal}
          offset={libraryOffset}
          loading={libraryLoading}
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onPreviousPage={() => changeLibraryPage(-1)}
          onNextPage={() => changeLibraryPage(1)}
          onPageJump={jumpToLibraryPage}
          busy={busy || stageRunning || !databasePath}
          seedSet={seedSet}
          playlistSet={playlistSet}
          librarySearchHelp={helpText.librarySearch}
          onAddVisibleTracks={() => void addVisibleTracksToPlaylist()}
          onSeed={addSeed}
          onToggleLiked={(track) => void handleToggleTrackLiked(track)}
          onTogglePlaylist={togglePlaylist}
          onPreview={(track) => togglePreview(track, null)}
          onDetails={(track) => void handleTrackDetails(track)}
        />

        <SearchPlaylistPanel
          embeddingLayers={embeddingLayers}
          activeSearchTab={activeSearchTab}
          seedTracks={seedTracks}
          textQuery={textQuery}
          textNegativeQuery={textNegativeQuery}
          textUseNegativePrompt={textUseNegativePrompt}
          onTextUseNegativePromptChange={setTextUseNegativePrompt}
          textEmbeddingFamily={textEmbeddingFamily}
          onTextEmbeddingFamilyChange={changeTextEmbeddingFamily}
          seedSearchModel={seedSearchModel}
          onSeedSearchModelChange={setSeedSearchModel}
          textCompareModels={textCompareModels}
          textModelLoadingLabel={textModelLoadingLabel}
          onTextCompareModelsChange={setTextCompareModels}
          selectedPresetKeys={selectedPresetKeys}
          onTogglePreset={togglePromptPreset}
          onClearPresets={clearPromptPresets}
          promptAxes={textPromptAxes}
          promptPresets={textPromptPresets}
          promptNegativeWeight={promptNegativeWeight}
          textExecution={textFeedbackContext}
          databaseIdentity={databasePath && databaseCatalogUuid ? JSON.stringify([databasePath, databaseCatalogUuid]) : null}
          catalogRemoval={catalogRemoval}
          busy={busy || genericSearchPending || randomSonaraTrackPending || randomEmbeddingTrackPending || !databasePath}
          filters={filters}
          setFilters={setFilters}
          seeds={seeds}
          results={results}
          genericSearchInputKey={genericSearchInputKey}
          genericSearchResultKey={genericSearchResultState?.requestKey || ""}
          genericSearchResultOrigin={genericSearchResultState?.origin || null}
          textFeedback={
            genericSearchResultState?.origin === "text" && textFeedbackContext?.feedback_capability === "ready" && feedbackReady[textFeedbackContext.run_id]
              ? {
                  verdicts: textFeedbackVerdicts[textEmbeddingFamily] ?? {},
                  pending: Object.fromEntries(Object.entries(feedbackPending).filter(([key]) => key.startsWith(`${textFeedbackContext.run_id}:`)).map(([key, value]) => [key.slice(textFeedbackContext.run_id.length + 1), value])),
                  onVerdict: (track: Track, verdict: 1 | -1) =>
                    handleTextResultFeedback(track, verdict, textEmbeddingFamily)
                }
              : null
          }
          textComparison={
            genericSearchResultState?.origin === "text" && textComparison
              ? textComparison.map((column) => ({
                  ...column,
                  verdicts: textFeedbackVerdicts[column.family] ?? {},
                  pending: Object.fromEntries(Object.entries(feedbackPending).filter(([key]) => key.startsWith(`${column.execution?.run_id}:`)).map(([key, value]) => [key.slice((column.execution?.run_id.length ?? 0) + 1), value])),
                  onVerdict: executions[column.family]?.feedback_capability === "ready" && !!feedbackReady[column.execution?.run_id ?? ""]
                    ? (track: Track, verdict: 1 | -1) =>
                        handleTextResultFeedback(track, verdict, column.family)
                    : undefined
                }))
              : null
          }
          onPrimarySearchTabChange={handlePrimarySearchTabChange}
          exportPanel={(
            <PlaylistExportPanel
              playlist={playlist}
              playlistName={playlistName}
              onPlaylistNameChange={setPlaylistName}
              outputDir={outputDir}
              onOutputDirChange={setOutputDir}
              onChooseOutputFolder={() => void handleChooseOutputFolder()}
              busy={busy || genericSearchPending || randomSonaraTrackPending || randomEmbeddingTrackPending || !databasePath}
              playingTrackId={playingTrackId}
              pendingTrackId={pendingTrackId}
              setPreview={(track) => togglePreview(track, "playlist")}
              setMetadataTrack={(track) => void handleTrackDetails(track)}
              removeFromPlaylist={removeFromPlaylist}
              saveTargets={saveTargets}
              onToggleSaveTarget={(target) => setSaveTargets((current) => (
                current.includes(target) ? current.filter((item) => item !== target) : [...current, target]
              ))}
              onSave={() => void handleSaveSet()}
            />
          )}
          seedSet={seedSet}
          playlistSet={playlistSet}
          playlist={playlist}
          helpText={helpText}
          sonaraCount={librarySummary.sonara}
          embeddingCounts={{
            mert_v2: librarySummary.mert_v2,
            sheetsage2: librarySummary.sheetsage2,
            maest: librarySummary.maest_embedding,
            muq: librarySummary.muq,
            mulan: librarySummary.mulan,
            clap: librarySummary.clap
          }}
          classifiers={classifiers}
          classifierMinScores={classifierMinScores}
          onClassifierMinScoreChange={(classifier, value) =>
            setClassifierMinScores((current) => ({ ...current, [classifier]: value }))
          }
          onAnalyzeClassifier={handleAnalyzeClassifier}
          onResetClassifier={(classifier) => requestConfirmation({
            title: `Delete the ${classifier.name} results?`,
            message: "Only this classifier’s calculated scores will be deleted. Audio files and the results of other classifiers stay.",
            onConfirm: () => handleResetClassifier(classifier)
          })}
          classifierJob={classifiers.some((classifier) => classifier.classifier_key === analysisJob?.adapter_name) ? analysisJob : null}
          removeSeed={removeSeed}
          clearSeeds={() => setSeedTracks([])}
          handleTextSearch={() => void handleTextSearch(searchRequests)}
          handleSonaraSearch={() => void handleSonaraSearch()}
          handleAddRandomSonaraTrack={() => void handleAddRandomSonaraTrack()}
          handleAddRandomEmbeddingTrack={() => void handleAddRandomEmbeddingTrack()}
          handleEmbeddingSearch={handleEmbeddingSearch}
          addSeed={addSeed}
          toggleLiked={handleToggleTrackLiked}
          togglePlaylist={togglePlaylist}
          onAddSearchCandidates={addSearchCandidatesToPlaylist}
          playingTrackId={playingTrackId}
          pendingTrackId={pendingTrackId}
          preview={preview}
          sourceKey={sourceKey}
          onSeek={seekPreview}
          setPreview={togglePreview}
          setMetadataTrack={(track) => void handleTrackDetails(track)}
        />
      </section>
      <PlayerDock
        preview={preview}
        playbackState={playbackState}
        audioRef={previewAudioRef}
        sourceKey={sourceKey}
        onToggle={togglePreview}
        onSeek={seekPreview}
        repeat={repeatTrack}
        onToggleRepeat={() => setRepeatTrack((value) => !value)}
        onToggleLiked={(track) => void handleToggleTrackLiked(track)}
        onAddToPlaylist={(track) => {
          if (!isCurrentCatalog(track.catalog_uuid)) return;
          if (playlistSet.has(track.track_id)) {
            setNotice({ kind: "idle", text: "The track is already in the set" });
            return;
          }
          togglePlaylist(track);
          setNotice({ kind: "ok", text: "Track added to the set" });
        }}
        onDetails={(track) => void handleTrackDetails(track)}
        onSeed={addSeed}
        isSeed={preview != null && seedSet.has(preview.track_id)}
        onPrevious={preview && previousLibraryPlaybackTrack(playbackTracks, preview.track_id) ? () => playLibraryNeighbour("previous") : null}
        onNext={preview && nextLibraryPlaybackTrack(playbackTracks, preview.track_id, playbackShuffle, () => 0) ? () => playLibraryNeighbour("next") : null}
      />
      {sourceUrl ? (
        <audio
          key={sourceKey}
          ref={previewAudioRef}
          hidden
          src={sourceUrl}
        />
      ) : null}
      {metadataTrack && (
        <TrackMetadataDialog
          track={metadataTrack}
          sonaraBpmRange={sonaraBpmRangeLocked ? sonaraBpmRange : undefined}
          onClose={() => setMetadataTrack(null)}
          onDelete={(track) => requestConfirmation({
            title: "Delete the track from the database?",
            message: `The track and all its SQLite data will be deleted. The audio file ${displayTrack(track)} stays on disk.`,
            onConfirm: () => handleDeleteTrack(track),
          })}
          onPreview={(track) => setOpen ? setPlayer.current?.play(track.track_id) : togglePreview(track)}
          onSeek={(seconds) => {
            if (setOpen) {
              setPlayer.current?.play(metadataTrack.track_id, seconds);
              return;
            }
            if (preview?.track_id !== metadataTrack.track_id) setPlaybackQueue(null);
            toggleAudioPreview(metadataTrack, seconds);
          }}
          playingTrackId={setOpen ? setPlayingTrackId : playingTrackId}
          pendingTrackId={pendingTrackId}
        />
      )}
      {scanImportOpen && (
        <ScanImportDialog
          settings={scanImportSettings}
          onSettingsChange={setScanImportSettings}
          busy={busy}
          stageRunning={stageRunning}
          maxWorkers={maxScanWorkers}
          onChooseFolder={handleChooseScanFolder}
          onClose={() => setScanImportOpen(false)}
        />
      )}
      {sonaraSettingsDialogOpen && (
        <SonaraAnalysisSettingsDialog
          busy={busy}
          stageRunning={stageRunning}
          sonaraSettings={sonaraSettings}
          onSonaraSettingsChange={setSonaraSettings}
          sonaraBpmRange={sonaraBpmRange}
          sonaraBpmRangeLocked={sonaraBpmRangeLocked}
          onChooseSonaraStagingFolder={() => void handleChooseStagingFolder()}
          onClose={() => setSonaraSettingsDialogOpen(false)}
        />
      )}
      {mlSettingsDialogOpen && (
        <MLAnalysisSettingsDialog
          busy={busy}
          stageRunning={stageRunning}
          hasTracks={hasTracks}
          mlSettings={mlSettings}
          onMLSettingsChange={setMlSettings}
          onChooseMLStagingFolder={() => void handleChooseMLStagingFolder()}
          analysisDevice={analysisDevice}
          onAnalysisDeviceChange={setAnalysisDevice}
          analysisTrackBatchSize={analysisTrackBatchSize}
          maxAnalysisTrackBatchSize={maxAnalysisTrackBatchSize}
          onAnalysisTrackBatchSizeChange={setAnalysisTrackBatchSize}
          analysisInferenceBatchSize={analysisInferenceBatchSize}
          maxAnalysisInferenceBatchSize={maxAnalysisInferenceBatchSize}
          onAnalysisInferenceBatchSizeChange={setAnalysisInferenceBatchSize}
          onClose={() => setMlSettingsDialogOpen(false)}
        />
      )}
      {scanImportStartToast && (
        <div className="scan-import-start-toast" role="status" aria-live="polite">Preparing the track list…</div>
      )}
      {confirmation && (
          <ConfirmationDialog
            request={confirmation}
            onConfirm={confirmPendingAction}
            onCancel={cancelConfirmation}
          />
      )}
      <SetWorkspace
        ref={setPlayer}
        open={setOpen}
        catalogUuid={databaseCatalogUuid}
        playlist={playlist}
        guidePage={guidePage}
        onGuideClose={() => setGuidePage(null)}
        onGuidePage={(page) => { lastGuidePage.current = page; }}
        onOpen={() => setSetOpen(true)}
        onAdd={(tracks) => tracks.filter((track) => !playlistSet.has(track.track_id)).forEach(togglePlaylist)}
        onRemove={removeFromPlaylist}
        onPlaying={stopPreview}
        onPlayback={setSetPlayingTrackId}
        onDetails={(track) => void handleTrackDetails(track)}
        onToggleLiked={handleToggleTrackLiked}
      />
      {logFrameOpen && (
        <LogFrameDialog
          processLogKind={processLogKind}
          scanJob={scanJob}
          analysisJob={analysisJob}
          genreTagJob={genreTagJob}
          databaseValidationJob={databaseValidationJob}
          databaseOptimizationJob={databaseOptimizationJob}
          audioDedupJob={audioDedupJob}
          activityLog={activityLog}
          onClose={() => setLogFrameOpen(false)}
        />
      )}
      <AudioDedupDialog
        open={audioDedupOpen}
        databaseIdentity={databasePath && databaseCatalogUuid ? JSON.stringify([databasePath, databaseCatalogUuid]) : null}
        job={audioDedupJob}
        jobRunning={audioDedupRunning}
        onJobChange={(job) => {
          setAudioDedupJob(job);
          setProcessLogKind("audio_dedup");
        }}
        playingTrackId={playingTrackId}
        pendingTrackId={pendingTrackId}
        onPreview={(file) => togglePreview({ track_id: file.track_id })}
        onClose={() => setAudioDedupOpen(false)}
        onDeleted={(message, deletedTrackIds) => {
          if (!databaseCatalogUuid || !isCurrentCatalog(databaseCatalogUuid)) return;
          if (deletedTrackIds.length) {
            cancelCatalogRequests();
            stopPreview((current) => deletedTrackIds.includes(current.track_id));
            forgetTrackIds(databaseCatalogUuid, deletedTrackIds);
            updateCandidateTracks((tracks) => tracks.filter((item) => (
              item.catalog_uuid !== databaseCatalogUuid || !deletedTrackIds.includes(item.track_id)
            )));
          }
          setNotice({ kind: "ok", text: message });
          appendActivity("info", message);
          void latestLibrary.current.refreshLibrary(0, { refreshSummary: true });
        }}
      />
      <TooltipLayer tooltip={tooltip} />
    </main>
  );
}

