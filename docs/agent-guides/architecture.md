# Architecture and change routing

Read before locating unfamiliar code, changing source ownership or shared contracts, accessing local working artifacts, or cleaning up repository structure.

Project instructions: [AGENTS.md](../../AGENTS.md). Commands and inline code paths
are relative to the repository root unless explicitly absolute; Markdown links
are relative to this file. These guides are read by task, not imported as a batch.

## STRUCTURE

| Area | Purpose |
|---|---|
| `database/`, `logs/`, `reports/` | Local user state; never use as automated-test fixtures |
| `frontend/dist/`, `graphify-out/` | Generated output; do not hand-edit |
| `tools/` | Audio Dedup, Audio Doctor, Audio Online and Rhythm Lab; each has its own `tests/` suite |
| `libs/` | Tracked FFmpeg shared libraries and the PyAV wheel built against them |
| `models/` | Tracked per-family `contract.json`; downloaded weights are local and untracked |
| `.workspace/` | Local working output only: `audits/`, `handoffs/`, `ideas/`, `reports/`, `specs/`, `graphify/` (Graphify memory) and `tools/` (Firecrawl output, temporary test directories); never a source of agents or skills |
| `.djts/` | The one tracked plugin root: `agents/`, `skills/`, plugin manifests, icon, and projection scripts |

Inspect the live `.workspace/` tree before reusing a path; it is local, ignored
by Git and changes between sessions. Do not recreate deleted artifacts or
create cleanup archives unless requested. Consolidate related pending work and
remove obsolete notes and empty nested directories during requested cleanup.

`database/` can hold multiple libraries. Select the target under
[AGENTS.md](../../AGENTS.md#execution-and-scope); launcher and tool defaults are
documented in [Environment](environment.md#server-launch-and-database-selection).

Python packages under `src/dj_track_similarity/` follow responsibility boundaries:

| Package | Owns |
|---|---|
| `api/` | FastAPI composition, routes, payload schemas, database selection and preview serving |
| `cli/` | Typer composition, command groups, shared input/output and progress |
| `audio/` | Decoding, audio loading and shared FFmpeg discovery |
| `embedding/` | Family adapters, construction registry, capability types, shared loading/audio/numerics and text cache |
| `analysis/` | Jobs, queue, pipeline, model runners, staging and SONARA extraction/runtime/results |
| `db/` | Repositories, connections, schema, stored formats, queries, migration and maintenance |
| `classifier/` | Promoted manifests/artifacts, feature requirements, scoring and jobs |
| `search/` | Ranking engines, vector index, SONARA similarity and reference comparison |
| `set_builder/` | SET BUILDER view: read-only SONARA fields and curves behind `/api/set/*`; the set itself is built in the browser |
| `evaluation/` | Evaluation datasets, experiments, metrics and reports |

Keep shared domain contracts such as `analysis_models.py`, `track_models.py` and
`library_models.py` at the package root. Import implementations from their
owning modules; keep `__init__.py` lightweight and preserve the installed
`dj_track_similarity.cli:app` entry point.
Keep SONARA processing, ranking, classifier features and persistence with their
respective package owners.

## CODE MAP

Python symbols below are relative to `dj_track_similarity`; the frontend
entries refer to `frontend/src/`. Verify definitions and callers before edits.

| Symbol | Role / blast radius |
|---|---|
| `cli.app` / `cli.application.serve` | Typer entry; server path reaches `create_app()` and Uvicorn |
| `api.application.create_app` | Registers route modules, database state, and built frontend assets |
| `database.LibraryDatabase` | Main application library gateway; follow [Persistence contracts](sqlite-toolkit.md#persistence-contracts) |
| `search.engine.SimilaritySearch` | Shared seed, vector, and contrast-vector ranking boundary |
| `analysis.jobs.AnalysisJobManager` | Coordinates model runners, staging, writes, progress, cancellation and runtime release |
| `analysis.queue.AnalysisStageQueue` | Serial execution and draining of accepted analysis/classifier work |
| `api.state.AppDatabaseState` | Owns the selected database's managers and queue; replaces and closes their resources |
| `embedding.registry.create_embedding_adapter` | Typed lazy construction shared by analysis and text API |
| `embedding.text_cache.TextEmbeddingAdapterCache` | Application-owned text adapters, leases and idle expiry |
| `audio_dedup_bridge.load_audio_dedup_module` | Single import boundary from the server into `tools/audio-dedup`; scan jobs and report review build on it |
| `rhythm_lab_launcher` | Starts/stops managed Rhythm Lab; pins its initial catalog and verifies later library switches |
| `analysis_models` contracts | Shared family/output/reset types; changes affect backend, tests, and UI |
| `frontend App` | Main UI controller for database, jobs, search, preview, and export |
| `frontend api` | High-centrality client used by the UI; keep backend types aligned |
| `frontend/public/set/engine.js` | SET BUILDER arcs, track choice, ordering and transition checks; `set.js` is the builder page, the other pages are its guide |

## CHANGE ROUTING

- Add or change HTTP endpoints in the matching `api/routes_*.py` module; keep
  `api/application.py:create_app` focused on application composition and shared state.
- Database changes belong in `database.py` plus the focused `db/*.py` storage,
  schema, or identity module under `src/dj_track_similarity/`; follow
  [Persistence contracts](sqlite-toolkit.md#persistence-contracts).
- Route command changes to the owning `cli/` group and register root commands
  explicitly. Keep `cli/application.py` focused on composition and its retained
  commands; command modules must not import the application composer.
- When moving modules, update all consumers and actual-owner monkeypatch targets,
  including scripts, tools and Windows process-pool references. Preserve resource
  roots derived from module paths; moving code does not move assets or databases.
- When an API payload changes, update the backend contract and affected typed
  client, UI callers and owning contract tests together (`frontend/src/api.ts`
  and `frontend/src/apiClient.ts` are shared surfaces). Select checks and admit
  new tests under [Verification](verification.md); wiring alone does not earn a test.
- Keep frontend state coordination in the existing hooks/helpers rather than
  growing `App.tsx`; use `App.tsx` to compose workflows and panels.
- Dependency changes use the owning package manager and lockfile: `uv.lock` for
  Python and `frontend/package-lock.json` for the frontend. Do not hand-edit locks.
- The pages in `frontend/public/set/` are plain scripts outside the typecheck and
  the test suites: check a change with `node --check` and in the browser. They
  exchange `postMessage` events with `SetWorkspace.tsx` and `GuideDialog`;
  change both sides together.
- UI work follows [DESIGN.md](../../DESIGN.md).
