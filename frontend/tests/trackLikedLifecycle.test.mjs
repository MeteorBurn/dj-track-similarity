import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

const flush = () => new Promise((done) => setImmediate(done));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function textContent(node) {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  return node?.props ? textContent(node.props.children) : "";
}

function harness() {
  const slots = [];
  let cursor = 0;
  let renderingDock = false;
  const keyboard = {
    modal: false,
    querySelector() { return this.modal ? {} : null; },
    addEventListener(event, handler) { this[event] = handler; },
  };
  const react = {
    memo: (component) => component,
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (value) => {
        slots[index] = typeof value === "function" ? value(slots[index]) : value;
      }];
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useSyncExternalStore: (_, snapshot) => snapshot(),
    useEffect(effect) { if (renderingDock) effect(); },
  };
  let catalog = "A";
  let mutation;
  const likeCalls = [];
  const switchCalls = [];
  const api = {
    databaseDialog: async () => ({ path: `${catalog}.sqlite`, exists: true }),
    switchDatabase: async (path, options) => {
      switchCalls.push([path, options.create]);
      return { selected: true, path, catalog_uuid: catalog };
    },
    classifiers: async () => [],
    tracks: async () => ({ items: [], total: 0, offset: 0, limit: 200 }),
    track: async (id) => (await api.tracks()).items.find((item) => item.track_id === id),
    librarySummary: async () => ({}),
    latestScanJob: async () => null,
    latestAnalysisJob: async () => null,
    latestAnalysisPipeline: async () => null,
    genreTagJobLatest: async () => null,
    latestDatabaseValidationJob: async () => null,
    latestDatabaseOptimizationJob: async () => null,
    setTrackLiked: (...args) => { likeCalls.push(args); return mutation.promise; },
  };
  const modules = new Map();
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  function load(name, from = src) {
    if (name === "react") return react;
    if (name === "react/jsx-runtime") {
      const jsx = (type, props) => ({ type, props });
      return { jsx, jsxs: jsx, Fragment: "fragment" };
    }
    if (name === "lucide-react") return {};
    if (name === "./api" || name === "./apiClient") return { api };
    const base = resolve(from, name);
    const path = [base, `${base}.ts`, `${base}.tsx`].find((candidate) => existsSync(candidate));
    if (!path) throw new Error(`Missing module ${name}`);
    if (modules.has(path)) return modules.get(path);
    const module = { exports: {} };
    modules.set(path, module.exports);
    const compiled = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    vm.runInNewContext(compiled, {
      module, exports: module.exports, require: (name) => load(name, dirname(path)),
      console, crypto, AbortController, Error, setTimeout, clearTimeout, document: keyboard,
      window: { localStorage: { getItem: () => null } },
    });
    return module.exports;
  }
  const { App } = load("./App");
  function find(node, name) {
    if (node?.type?.name === name || node?.props?.name === name
      || (name === "notice" && node?.props?.className?.startsWith("notice "))) return node.props;
    const children = node?.props?.children;
    for (const child of Array.isArray(children) ? children.flat(Infinity) : [children]) {
      if (child && typeof child === "object") {
        const found = find(child, name);
        if (found) return found;
      }
    }
  }
  function render() {
    cursor = 0;
    const tree = App();
    return {
      library: find(tree, "LibraryPanel"), search: find(tree, "SearchPlaylistPanel"), dock: find(tree, "PlayerDock"),
      tracks: find(tree, "TrackPanel"), exportPanel: find(tree, "PlaylistExportPanel"),
      metadata: find(tree, "TrackMetadataDialog"), dedup: find(tree, "AudioDedupDialog"),
      confirmation: find(tree, "ConfirmationDialog"), notice: textContent(find(tree, "notice").children),
    };
  }
  async function choose(nextCatalog, rerender = true) {
    catalog = nextCatalog;
    render().library.onChooseDatabase();
    await flush();
    return rerender ? render() : undefined;
  }
  function timeline(seeks) {
    const { dock } = render();
    function onSeek(track, seconds) {
      seeks.push([track.track_id, seconds]);
      dock.onSeek(track, seconds);
    }
    renderingDock = true;
    const player = load("./PlayerDock").PlayerDock({ ...dock, onSeek });
    renderingDock = false;
    return find(player, "player-position");
  }
  return { render, timeline, keyboard, choose, likeCalls, switchCalls, api, startMutation: () => (mutation = deferred()) };
}

test("player shortcuts respect editing and dialogs and can only add the current track once", async () => {
  const h = harness();
  h.api.previewInfo = async () => ({ duration_seconds: 180 });
  const track = { track_id: 5, catalog_uuid: "A", track_uuid: "five", file_path: "5.wav", liked: false };
  (await h.choose("A")).tracks.onPreview(track);
  await flush();
  const seeks = [];
  function press(key, overrides = {}) {
    h.timeline(seeks);
    let handled = false;
    h.keyboard.keydown({ key, target: { closest: () => null }, preventDefault() { handled = true; }, ...overrides });
    return handled;
  }
  assert.equal(press("+", { target: { closest: () => ({}) } }), false);
  h.keyboard.modal = true;
  assert.equal(press("+"), false);
  h.keyboard.modal = false;
  assert.equal(press("+", { ctrlKey: true }), false);
  assert.equal(h.render().search.playlist.length, 0);
  press("+", { shiftKey: true });
  press("+");
  assert.deepEqual([...h.render().search.playlist], [track]);
  press(" ");
  assert.equal(h.render().dock.playbackState, "paused");
  press("ArrowRight");
  press("ArrowLeft");
  assert.deepEqual(seeks, [[5, 5], [5, 0]]);
  assert.equal(h.render().dock.playbackState, "paused");
  const pending = h.startMutation();
  press("д", { code: "KeyL" });
  press("д", { code: "KeyL", repeat: true });
  assert.deepEqual(h.likeCalls, [[track, true]]);
  pending.resolve({ ...track, liked: true });
  await flush();
  assert.equal(h.render().dock.preview.liked, true);
});

test("dragging the timeline previews the position and commits only the final seek", async () => {
  const h = harness();
  h.api.previewInfo = async () => ({ duration_seconds: 180 });
  h.render().tracks.onPreview({ track_id: 1 });
  await flush();
  const seeks = [];
  const slider = () => h.timeline(seeks);
  const input = { setPointerCapture() {}, valueAsNumber: 0 };
  const pointer = { button: 0, isPrimary: true, pointerId: 1, currentTarget: input };
  const move = (value) => {
    input.valueAsNumber = value;
    input.value = String(value);
    slider().onChange({ target: input, currentTarget: input });
  };
  slider().onPointerDown?.(pointer);
  move(12);
  move(42);
  assert.deepEqual(seeks, [], "dragging must keep the current stream");
  assert.equal(slider().value, 42);
  slider().onPointerUp(pointer);
  assert.deepEqual(seeks, [[1, 42]]);

  slider().onPointerDown(pointer);
  move(80);
  slider().onPointerCancel(pointer);
  assert.equal(slider().value, 42);
  move(43); // Keyboard or assistive input has no pointer gesture.
  assert.deepEqual(seeks, [[1, 42], [1, 43]]);

  slider().onPointerDown(pointer);
  move(90);
  h.render().tracks.onPreview({ track_id: 2 });
  await flush();
  slider().onPointerUp(pointer);
  assert.equal(slider().value, 0);
  assert.equal(seeks.length, 2, "a pending seek must not reach the next track");
});

test("preview from the export panel follows the live set instead of the library or search order", async () => {
  const h = harness();
  const items = [1, 2, 5].map((track_id) => ({
    track_id, catalog_uuid: "A", track_uuid: String(track_id), file_path: `${track_id}.wav`,
  }));
  const [first, second, fifth] = items;
  h.api.tracks = async () => ({ items, total: items.length, offset: 0 });
  h.api.previewInfo = async () => ({ duration_seconds: 180 });
  const ui = await h.choose("A");
  ui.library.onToggleCollapsed();
  ui.tracks.onToggleCollapsed();
  for (const track of [first, fifth, second]) ui.search.togglePlaylist(track);
  h.render().exportPanel.setPreview(first);
  h.render().dock.onNext();
  assert.equal(h.render().dock.preview.track_id, fifth.track_id);
  h.render().dock.onPrevious();
  assert.equal(h.render().dock.preview.track_id, first.track_id);
  h.render().exportPanel.removeFromPlaylist(fifth.track_id);
  h.render().dock.onNext();
  assert.equal(h.render().dock.preview.track_id, second.track_id);
  assert.equal(h.render().dock.onNext, null);
  h.render().tracks.onPreview(first);
  h.render().dock.onNext();
  assert.equal(h.render().dock.preview.track_id, second.track_id);
  assert.ok(h.render().dock.onNext, "library playback can continue past the last set track");

  h.render().search.togglePlaylist(fifth);
  h.render().exportPanel.setPreview(second);
  h.render().exportPanel.removeFromPlaylist(second.track_id);
  assert.equal(h.render().dock.preview.track_id, second.track_id, "the current track can finish");
  assert.ok(h.render().dock.onPrevious);
  assert.ok(h.render().dock.onNext);
  h.render().search.togglePlaylist(first);
  assert.equal(h.render().dock.onPrevious, null);
  h.render().dock.onNext();
  assert.equal(h.render().dock.preview.track_id, fifth.track_id);
  assert.equal(h.render().dock.onPrevious, null, "removed tracks do not return to the queue");
});

test("catalog deletion invalidates only the matching preview, including deferred replies", async () => {
  const h = harness();
  const track = { track_id: 5, catalog_uuid: "A", track_uuid: "five", file_path: "5.wav" };
  const other = { ...track, track_id: 8, track_uuid: "eight" };
  h.api.previewInfo = async () => ({ duration_seconds: 120 });
  h.api.tracks = async () => ({ items: [track, other], total: 2, offset: 0 });
  h.api.clearDatabase = async () => ({ tracks_deleted: 1 });
  await h.choose("A");
  for (const switchTrack of [true, false]) {
    const deleted = deferred();
    h.api.deleteTrack = () => deleted.promise;
    h.render().tracks.onPreview(track);
    h.render().tracks.onDetails(track);
    await flush();
    h.render().metadata.onDelete(track);
    h.render().confirmation.onConfirm();
    if (switchTrack) h.render().tracks.onPreview(other);
    deleted.resolve({});
    await flush();
    assert.equal(h.render().dock.preview, switchTrack ? other : null);
  }
  h.render().tracks.onPreview(other);
  h.render().dedup.onDeleted("skipped", [track.track_id]);
  assert.equal(h.render().dock.preview, other);
  h.render().dedup.onDeleted("deleted", [other.track_id]);
  assert.equal(h.render().dock.preview, null);
  h.render().tracks.onPreview(track);
  h.render().library.onClearDatabase();
  h.render().confirmation.onConfirm();
  await flush();
  assert.equal(h.render().dock.preview, null);

  const oldReport = h.render().dedup;
  const otherCatalog = { ...track, catalog_uuid: "B", track_uuid: "b5" };
  const next = await h.choose("B");
  next.tracks.onPreview(otherCatalog);
  next.search.togglePlaylist(otherCatalog);
  oldReport.onDeleted("late reply", [track.track_id]);
  assert.equal(h.render().dock.preview, otherCatalog);
  assert.deepEqual([...h.render().search.playlist], [otherCatalog]);
});

test("catalog removals before the playing position keep the next surviving set track", async () => {
  const h = harness();
  const items = [1, 2, 5, 8, 9].map((track_id) => ({
    track_id, catalog_uuid: "A", track_uuid: String(track_id), file_path: `${track_id}.wav`,
  }));
  h.api.tracks = async () => ({ items, total: items.length, offset: 0 });
  h.api.previewInfo = async () => ({ duration_seconds: 90 });
  const ui = await h.choose("A");
  ui.library.onToggleCollapsed();
  ui.tracks.onToggleCollapsed();
  for (const track of items) ui.search.togglePlaylist(track);
  h.render().exportPanel.setPreview(items[2]);
  h.render().exportPanel.removeFromPlaylist(5);
  h.render().dedup.onDeleted("two deletions", [1, 2]);
  assert.equal(h.render().dock.onPrevious, null);
  h.render().dock.onNext();
  assert.equal(h.render().dock.preview.track_id, 8);
  assert.deepEqual(Array.from(h.render().search.playlist, t => t.track_id), [8, 9]);
});

test("a search that started before deletion cannot return the deleted candidate", async () => {
  const h = harness();
  const seed = { track_id: 2, catalog_uuid: "A", track_uuid: "seed", file_path: "2.wav" };
  const candidate = { ...seed, track_id: 1, track_uuid: "one", file_path: "1.wav" };
  const old = deferred();
  let signal;
  h.api.sonaraSearch = (_, options) => { signal = options.signal; return old.promise; };
  h.api.tracks = async () => ({ items: [seed, candidate], total: 2, offset: 0 });
  h.api.deleteTrack = async () => ({});
  (await h.choose("A")).search.addSeed(seed);
  h.render().search.handleSonaraSearch();
  h.render().tracks.onDetails(candidate);
  await flush();
  h.render().metadata.onDelete(candidate);
  h.render().confirmation.onConfirm();
  await flush();
  old.resolve([{ track: candidate, score: 0.9 }]);
  await flush();
  assert.equal(h.render().search.results.length, 0);
  assert.equal(signal.aborted, true);
  assert.equal(h.render().search.busy, false);
  assert.equal(h.render().search.seedTracks[0], seed);
});

test("a missing library file is opened only after confirmation, and then created", async () => {
  const h = harness();
  await h.choose("A");
  assert.deepEqual(h.switchCalls, [["A.sqlite", false]]);
  h.api.databaseDialog = async () => ({ path: "B.sqlite", exists: false });

  let ui = await h.choose("B");
  const notice = ui.notice;
  assert.ok(ui.confirmation, "a missing file asks before anything is created");
  assert.equal(h.switchCalls.length, 1, "no switch before the answer");
  ui.confirmation.onCancel();
  ui = h.render();
  assert.equal(ui.confirmation, undefined);
  assert.equal(h.switchCalls.length, 1);
  assert.equal(ui.library.databasePath, "A.sqlite");
  assert.equal(ui.notice, notice);

  ui = await h.choose("B");
  ui.confirmation.onConfirm();
  await flush();
  ui = h.render();
  assert.deepEqual(h.switchCalls.at(-1), ["B.sqlite", true]);
  assert.equal(ui.library.databasePath, "B.sqlite");
  assert.equal(ui.library.busy, false);
});

test("library clear and genre writes keep the catalog captured by their confirmation", async () => {
  for (const [action, request] of [
    ["onClearDatabase", "clearDatabase"],
    ["onWriteMaestGenres", "genreTagJobStart"],
  ]) {
    const h = harness();
    const confirmedCatalogs = [];
    h.api.librarySummary = async () => ({ maest_analysis: 3 });
    h.api[request] = async (catalogUuid) => {
      confirmedCatalogs.push(catalogUuid);
      return { job_id: "genre-job", total: 3, status: "running", events: [], errors: [] };
    };
    let ui = await h.choose("A");

    ui.library[action]();
    ui = h.render();
    assert.ok(ui.confirmation, "destructive operations ask first");
    assert.equal(confirmedCatalogs.length, 0, "nothing is written before the answer");
    ui.confirmation.onCancel();
    ui = h.render();
    assert.equal(ui.confirmation, undefined);
    assert.equal(confirmedCatalogs.length, 0, "a declined operation never starts");

    ui.library[action]();
    ui = await h.choose("B");
    ui.confirmation.onConfirm();
    await flush();
    assert.deepEqual(confirmedCatalogs, ["A"], "a changed current catalog cannot replace the confirmed target");
  }
});

test("like responses only update tracks in the current catalog with matching identity", async () => {
  const h = harness();
  const track = { track_id: 1, catalog_uuid: "A", track_uuid: "a", file_path: "a.wav", liked: false };
  let ui = await h.choose("A");
  assert.equal(ui.library.databasePath, "A.sqlite");
  assert.equal(ui.library.busy, false);
  ui.search.togglePlaylist(track);
  ui.search.addSeed(track);
  const pending = h.startMutation();
  const result = ui.search.toggleLiked(track);
  ui = await h.choose("B");
  const other = { ...track, catalog_uuid: "B", track_uuid: "b" };
  ui.search.togglePlaylist(other);
  ui.search.addSeed(other);
  pending.resolve({ ...track, liked: true });
  assert.equal(await result, null);
  ui = h.render();
  assert.equal(ui.search.playlist[0], other);
  assert.equal(ui.search.seedTracks[0], other);

  const valid = h.startMutation();
  const validResult = ui.search.toggleLiked(other);
  const updated = { ...other, liked: true };
  valid.resolve(updated);
  assert.equal(await validResult, updated);
  ui = h.render();
  assert.equal(ui.search.playlist[0], updated);
  assert.equal(ui.search.seedTracks[0], updated);

  // A row replaced by another UUID in the same catalog must not be overwritten.
  const replacement = { ...other, track_uuid: "replacement" };
  ui.search.togglePlaylist(updated);
  ui = h.render();
  ui.search.togglePlaylist(replacement);
  ui.search.addSeed(replacement);
  const sameId = h.startMutation();
  const sameIdResult = ui.search.toggleLiked(other);
  sameId.resolve(updated);
  await sameIdResult;
  ui = h.render();
  assert.equal(ui.search.playlist[0], replacement);
  assert.equal(ui.search.seedTracks[0], replacement);

  const wrongIdentity = h.startMutation();
  const wrongResult = ui.search.toggleLiked(replacement);
  wrongIdentity.resolve(updated);
  assert.equal(await wrongResult, null);

  // Reset invalidates callbacks immediately, before React renders the new catalog.
  const staleError = h.startMutation();
  const staleErrorResult = ui.search.toggleLiked(replacement);
  await h.choose("C", false);
  staleError.reject(new Error("old catalog failed"));
  assert.equal(await staleErrorResult, null);
  ui = h.render();
  assert.equal(ui.library.databasePath, "C.sqlite");
  assert.equal(ui.library.busy, false);
  assert.notEqual(ui.notice, "old catalog failed");
  const callCount = h.likeCalls.length;
  assert.equal(await ui.search.toggleLiked(replacement), null);
  assert.equal(h.likeCalls.length, callCount);

  // Search-candidate playback walks a snapshot of the results, which a like must reach too.
  const playback = harness();
  playback.api.previewInfo = async () => ({ duration_seconds: 10 });
  const playing = { ...track, track_id: 2, track_uuid: "playing" };
  ui = await playback.choose("A");
  ui.search.setPreview(playing, [playing, track]);
  const candidateLike = playback.startMutation();
  const candidateResult = playback.render().search.toggleLiked(track);
  candidateLike.resolve({ ...track, liked: true });
  await candidateResult;
  playback.render().dock.onNext();
  assert.equal(playback.render().dock.preview.liked, true);

  const comparison = harness();
  const secondArm = deferred();
  let searches = 0;
  const searchResponse = { results: [{ track, score: 0.75 }], execution: { run_id: "run", feedback_capability: "absent" } };
  comparison.api.librarySummary = async () => ({ tracks: 1, sonara: 1, clap: 1, mulan: 1 });
  comparison.api.textSearch = async () => ++searches === 1 ? searchResponse : secondArm.promise;
  ui = await comparison.choose("A");
  ui.search.onTextCompareModelsChange(true);
  ui.search.onTogglePreset(ui.search.promptPresets[0].key);
  ui = comparison.render();
  ui.search.handleTextSearch();
  await flush();
  ui = comparison.render();
  const firstResult = ui.search.textComparison.find((arm) => arm.status === "success").results[0];
  const firstLike = comparison.startMutation();
  const likedResult = ui.search.toggleLiked(firstResult.track);
  firstLike.resolve({ ...track, liked: true });
  await likedResult;
  ui = comparison.render();
  assert.equal(ui.search.textComparison.find((arm) => arm.status === "success").results[0].track.liked, true);

  // The second response was captured before the like, and must not roll it back.
  secondArm.resolve(searchResponse);
  await flush();
  ui = comparison.render();
  assert.equal(ui.search.results[0].track.liked, true);
  for (const arm of ui.search.textComparison) {
    assert.equal(arm.results[0].track.liked, true);
    assert.equal(arm.results[0].score, 0.75);
  }
  const unlike = comparison.startMutation();
  const unlikedResult = ui.search.toggleLiked(ui.search.textComparison[0].results[0].track);
  unlike.resolve(track);
  await unlikedResult;
  ui = comparison.render();
  assert.deepEqual(comparison.likeCalls.map((args) => args[1]), [true, false]);
  for (const arm of ui.search.textComparison) assert.equal(arm.results[0].track.liked, false);

  const otherIdentity = { ...track, track_uuid: "replacement" };
  const replacedLike = comparison.startMutation();
  const replacedResult = ui.search.toggleLiked(otherIdentity);
  replacedLike.resolve({ ...otherIdentity, liked: true });
  await replacedResult;
  for (const arm of comparison.render().search.textComparison) assert.equal(arm.results[0].track.liked, false);

  // Returning to the same catalog must not revive an earlier session's mutation.
  for (const lateError of [false, true]) {
    const obsoleteLike = comparison.startMutation();
    const obsoleteResult = ui.search.toggleLiked(track);
    await comparison.choose("B");
    ui = await comparison.choose("A");
    ui.search.handleTextSearch();
    await flush();
    ui = comparison.render();
    const notice = ui.notice;
    if (lateError) obsoleteLike.reject(new Error("obsolete like error"));
    else obsoleteLike.resolve({ ...track, liked: true });
    assert.equal(await obsoleteResult, null);
    ui = comparison.render();
    assert.equal(ui.notice, notice);
    assert.equal(ui.search.results[0].track.liked, false);
    for (const arm of ui.search.textComparison) assert.equal(arm.results[0].track.liked, false);
  }
});

test("random seeds ignore obsolete catalog responses without clearing a newer request", async () => {
  for (const kind of ["Sonara", "Embedding"]) {
    for (const lateError of [false, true]) {
      const h = harness();
      const calls = [];
      h.api[`random${kind}Track`] = (payload, options) => {
        const pending = deferred();
        calls.push({ payload, signal: options?.signal, ...pending });
        return pending.promise;
      };
      const oldTrack = { track_id: 7, catalog_uuid: "A", track_uuid: "a7", file_path: "a.wav" };
      const currentTrack = { ...oldTrack, catalog_uuid: "B", track_uuid: "b7" };
      let ui = await h.choose("A");
      if (kind === "Embedding") {
        ui.search.onSeedSearchModelChange("clap");
        ui = h.render();
      }
      ui.search[`handleAddRandom${kind}Track`]();
      if (kind === "Embedding") assert.equal(calls[0].payload.analysis_family, "clap");
      await h.choose("B", false);
      assert.equal(calls[0].signal?.aborted, true, "database reset cancels before rerender");
      if (!lateError) {
        calls[0].resolve(oldTrack);
        await flush();
      }
      ui = h.render();
      assert.equal(ui.search.seedTracks.length, 0);
      ui.search[`handleAddRandom${kind}Track`]();
      const notice = h.render().notice;
      if (lateError) {
        calls[0].reject(new Error("obsolete catalog error"));
        await flush();
      }
      ui = h.render();
      assert.equal(ui.search.busy, true, "obsolete finally leaves the new request pending");
      assert.equal(ui.notice, notice);
      calls[1].resolve(currentTrack);
      await flush();
      ui = h.render();
      assert.deepEqual([...ui.search.seedTracks], [currentTrack]);
      assert.equal(ui.search.busy, false);

      ui.search.removeSeed(currentTrack.track_id);
      ui = h.render();
      ui.search[`handleAddRandom${kind}Track`]();
      calls[2].resolve(oldTrack);
      await flush();
      ui = h.render();
      assert.equal(ui.search.seedTracks.length, 0, "a current request must still validate the returned catalog");
      assert.equal(ui.search.busy, false);
    }
  }
});
