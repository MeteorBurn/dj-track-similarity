# Project instructions

The single instruction entry point for `dj-track-similarity`, a local-first
DJ-library workbench: Python/FastAPI, SQLite, React/Vite. Add rules here or in a
guide below, replacing what they supersede; keep one root `AGENTS.md` and no
`CLAUDE.md`, whose presence stops Claude Code from loading this file.

## TASK-BASED READING

Read the matching guide before acting, and only the matching ones. If a guide is
missing, report its path as the blocker for the work it constrains.

| Task | Read before acting |
|---|---|
| Run application commands; change environment, dependencies, audio tools or server launch | [Environment](docs/agent-guides/environment.md) |
| Locate unfamiliar code; change source structure, shared contracts or workspace artifacts | [Architecture](docs/agent-guides/architecture.md) |
| Run, edit or review models, inference, jobs, caches, readiness, search/ranking or classifiers | [Model layer](docs/agent-guides/model-layer.md) |
| Open a real SQLite database; change persistence, stored identities, database switching or migrations | [SQLite](docs/agent-guides/sqlite-toolkit.md) |
| Select checks; add, change or delete tests | [Verification](docs/agent-guides/verification.md) |
| Edit instructions, agents, skills, plugins or hooks; delegate roles; write requested documentation | [Agent layer](docs/agent-guides/agent-layer.md) |
| Research external facts, APIs or model literature | [Web research](docs/agent-guides/web-research.md) |
| Explore or change repository code | [Graphify](docs/agent-guides/graphify.md) |
| Change UI layout, components, interaction or styling | [DESIGN.md](DESIGN.md) |

## EXECUTION AND SCOPE

- Requested behavior is the source of truth; executable source and tests show
  only what is current. When the user reports the same problem again, recheck it
  instead of repeating the explanation.
- Discover code with Graphify first, then resolve symbols with the LSP. Check a
  symbol's references before renaming it. After code changes run LSP diagnostics
  on the affected files, and for Python also `C:\Utils\tools\ruff\ruff.exe`.
- Use the root `.venv` managed by `uv`. Audio goes through the shared FFmpeg
  libraries, never `ffmpeg.exe` or `ffprobe.exe`.
- The SONARA wheel named in `pyproject.toml` is what runs. Read descriptor
  definitions in the fork checkout `S:\sonara` on its current branch; it may
  differ from the wheel and hold others' uncommitted edits.
- `database/`, `logs/` and `reports/` are the user's local state.
  `frontend/dist/`, `graphify-out/` and `.codex/agents/` are generated: change
  their sources. `.djts/` is the tracked agent source, `.workspace/` ignored
  working output.
- The development database is `database/database.sqlite` unless the user names
  another; a bare name means a file in `database/`. Pass the full path
  explicitly, because tool defaults differ. Never infer the library from
  launcher defaults, filenames, timestamps or an earlier session.
- Name the model layer before changing shared model or search files, and stay in
  it: a request for one layer does not authorize another. SONARA and ML never
  share a run.
- SET BUILDER lives in the self-contained pages of `frontend/public/set/`, which
  the app shows in a frame. It reads the selected library through `/api/set/*`,
  on SONARA data alone, and writes nothing there.
- Start servers only through `run_server.cmd` or `run_rhythm-lab.cmd` in a
  visible window, after checking running processes and the selected database.
- `DESIGN.md` owns UI decisions and this file owns diff scope. Use an external
  design or output-style skill only when the user invokes it, under these rules.

## SIMPLICITY

- Add an abstraction, design pattern or generic wrapper only on explicit request
  or when three or more call sites reuse it. Ask before adding a dependency.
- Keep one source of truth, without aliases, duplicate registries or version
  labels: model, adapter and preprocessing identities carry no version suffix.
- Add compatibility code or migrations only for persisted data, external
  consumers or an explicit request.
- Remove code the change made unreachable, after checking its callers and
  persisted or external contracts.

## SAFETY INVARIANTS

- Source audio is user data: no workflow or check modifies it. The one exception
  is tag writing, which is explicit and genre-only. Previews never rewrite or
  cache the source.
- The main application reads and writes the library through `LibraryDatabase`.
  Keep WAL, the busy timeout, and the identity and freshness checks inside each
  `BEGIN IMMEDIATE` transaction.
- Deferred operations recheck catalog and track UUID, missing state and the
  selected-database generation before writing; a numeric track ID is not enough.
- Destructive work on a real database needs a backup or disposable copy plus
  integrity and orphan checks.
- A migration is an explicit, recoverable run against a named database, never a
  startup side effect, and reanalysis stays the user's choice. Delete its
  module, command and tests once every requested database is migrated and verified.
- Refactors preserve schema, saved rows, model and output identities, vector
  formats and analysis readiness, so nothing needs reanalysis or retraining.
- Preserve Rhythm Lab's fingerprint-based identities and the fingerprint version
  SONARA supplies.
- Launch subprocesses with argument lists and `shell=False`. Bind `127.0.0.1`
  unless the user asks for LAN access.
- Audio Doctor is dry-run by default. Audio Dedup reports first, deletes only
  with explicit authorization and keeps at least one copy on disk per group.
  Never run their apply modes for QA.
- Classifier scoring uses the database only, scoped by classifier key, and
  validates the promoted manifest's feature order and artifact hashes.
- Automated tests use temporary SQLite/WAV fixtures and stubs. Manual probes read
  audio only from `S:\datasets` or generated signals; the user's own tracks,
  located through the database and read-only, serve final checks only. Open no
  other music folders.
- While the user's analysis job runs (check `nvidia-smi`), load models with
  `device=cpu`.

## TEST POLICY

[Test policy](docs/agent-guides/verification.md#test-policy) overrides automatic
TDD. Add a test only for a distinct durable behavior or failure mode, and show
that it fails without the code it protects.

## DOCUMENTATION WORKFLOW

- The docs site `docs/dj-track-similarity/` is paused until the user says to
  resume: leave it alone and report the pause if asked to change it.
- Change other documentation only when asked in the current session; a code
  change needs no docs pass and no offer of one.

## DELIVERY

- `dev` is the working branch. Before committing, fetch and compare with
  `origin/dev`. Update `main` only on a separate explicit request, by
  fast-forward after an ancestry check.
- Keep databases, audio, logs, reports, model weights and generated output out of
  Git. SONARA wheels never enter it: no `git add -f` on `libs/wheels/`, and check
  unpushed commits for them before a push.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
