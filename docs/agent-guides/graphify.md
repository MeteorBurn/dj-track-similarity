# Graphify navigation

Before exploring or changing repository code, read and apply the
project-installed Graphify skill (`.claude/skills/graphify/SKILL.md`; Codex:
`.codex/skills/graphify/SKILL.md`), the `graphify` section of `AGENTS.md`, and
this guide. Graphify is mandatory here; where this guide and upstream Graphify
differ, upstream wins and this guide is adapted. Start source discovery with a
focused query against the existing graph, then inspect the cited source.

Project instructions: [AGENTS.md](../../AGENTS.md). Commands and inline code paths
are relative to the repository root unless explicitly absolute; Markdown links
are relative to this file. These guides are read by task, not imported as a batch.

## GRAPHIFY

### Scope and source evidence

`graphify-out/graph.json` assists navigation over product source, tools, and
scripts. Tests, project documentation, and media are excluded; notes under
`graphify-out/memory/` feed the work-memory loop (`reflect`, the `explain`
overlay). Locate tests by naming convention (`tests/test_<module>.py`,
`*.test.mjs`) with direct search. Read cited `source_file`/`source_location`; graph
edges (`EXTRACTED`/`INFERRED`) are leads, not current runtime proof.
`AGENTS.md` and this guide own the query-first rule for source discovery.
Tasks confined to instructions, configuration, locks, Git state, or the excluded
agent layer use direct inspection; those files are outside the code graph.
The native search/read guards do not distinguish the excluded-file
exceptions: the read guard also fires on project `.md` files and the search
guard on `rg`/`grep`. Their reminder never overrides this guide: excluded
files are inspected directly. Hook configuration and activation belong to
the [agent-layer guide](agent-layer.md#graphify-integration-and-hooks);
do not add a wrapper or duplicate rules.

### Shared CLI and query references

Run graph commands through the shared CLI
`C:\Utils\tools\graphify\bin\graphify.exe`. It is on the user PATH, so bare
`graphify` works. `GRAPHIFY_OUT` in the agent configuration points at this
repository's graph, so read commands work from any project folder. This project
uses no Graphify MCP server. Install skills only project-scoped
(`graphify install --project`, see the
[agent-layer guide](agent-layer.md#graphify-integration-and-hooks)); a global
`graphify install` is forbidden.

Follow `.claude/skills/graphify/references/query.md` for token selection,
budgets and truncation, `path` endpoints and direction, exact-symbol
inspection, and saving results. Pass the relevant graph rules to code-exploration workers
explicitly; do not assume their prompts or tool access match the parent session.

### Freshness and working memory

The agent maintains the graph while using it; the owner runs nothing by hand.
Maintenance writes only the local, ignored `graphify-out/`, so it is allowed in
read-only tasks:

- Freshness: after modifying code, run `graphify update` without a path
  (AST-only); it takes the repository root from `graphify-out/.graphify_root`
  and works from any project folder. Run `graphify update .` (the form in the
  `AGENTS.md` section) only from the repository root: from a subfolder it
  replaces the whole graph with that folder's code. Before querying, also run
  `graphify update` when the read guard flags a stale file, `built_at_commit` in
  `graph.json` differs from `git rev-parse HEAD`, or the working tree holds
  uncommitted code changes.
  Run a full `extract` only for a requested initial build, corpus-rule
  changes, substantial code deletions, or an authorized extractor upgrade.
  Follow `.claude/skills/graphify/references/update.md` for the commands and
  output handling.
- Other repositories: `GRAPHIFY_OUT` is inherited there too, so `update .` and
  the Graphify Git hooks on commit or checkout would write that repository's
  code into this project's graph. Before any Graphify command, commit or
  checkout in another repository, such as `S:\sonara`, set `GRAPHIFY_OUT` to
  that repository's own `graphify-out` in the same shell call:
  `$env:GRAPHIFY_OUT = 'S:/sonara/graphify-out'`.
- Vocabulary: refresh `.vocab.txt` (snippet below) whenever it is older than
  `graph.json`; if it is missing, derive tokens from graph labels in memory.
- Memory: after a graph-guided investigation, always save `dead_end` and
  `corrected` outcomes, and save `useful` findings only when `LESSONS.md` does
  not already list the cited source; then reflect. Notes live in the upstream
  default `graphify-out/memory/` and lessons in
  `graphify-out/reflections/LESSONS.md`; the query reference gives the commands.

Missing lessons or vocabulary never block inspection. Verify findings directly
in source; mention graph limitations only when they affect the result.

### Navigation after freshness checks

| Navigation task | Tool |
|---|---|
| Locate an unfamiliar area | `graphify query "<expanded tokens>" --budget 8000` |
| Narrow a query to call relationships | `graphify query "<expanded tokens>" --context call --depth 1 --budget 8000` |
| Inspect a graph node and its neighbors | `graphify explain "<path::Symbol>"`; inspect exact IDs in `graph.json` when ambiguous |
| Inspect affected callers | `graphify affected "<node_id>" --relation calls --depth 1` (use depth `2` for the next caller level) |
| Trace a connection | `graphify path "<source path::Symbol>" "<target path::Symbol>"` (or exact node IDs); directed by default, `--undirected` for general connectivity |
| Orient in unfamiliar architecture | `graphify god-nodes`, then `explain` |

### Vocabulary refresh

PowerShell vocabulary refresh (run from the repository root when `.vocab.txt` is
older than `graph.json`):

```powershell
$graphPython = (Resolve-Path -LiteralPath 'C:/Utils/tools/graphify/cli/graphifyy/Scripts/python.exe' -ErrorAction Stop).Path
if (Test-Path -LiteralPath 'graphify-out/.graphify_python' -PathType Leaf) {
    $savedGraphPython = (Get-Content -LiteralPath 'graphify-out/.graphify_python' -Raw).Trim()
    if ((Resolve-Path -LiteralPath $savedGraphPython -ErrorAction Stop).Path -ne $graphPython) {
        throw 'Graphify interpreter marker does not match the shared runtime'
    }
}
@'
import json, re
from pathlib import Path
data = json.loads(Path('graphify-out/graph.json').read_text(encoding='utf-8'))
vocab = set()
for node in data['nodes']:
    for word in re.findall(r'[^\W\d_]+', node.get('label', '') or '', re.UNICODE):
        for part in re.findall(r'[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+', word) or [word]:
            if 3 <= len(part) <= 30:
                vocab.add(part.lower())
Path('graphify-out/.vocab.txt').write_text('\n'.join(sorted(vocab)), encoding='utf-8')
'@ | & $graphPython -
if ($LASTEXITCODE -ne 0) { throw 'Graph vocabulary refresh failed' }
```

### Corpus and maintenance ownership

`.graphifyignore` owns corpus exclusions, including tests (`tests/`,
`*.test.mjs`), documentation/media, `.workspace/`, `.djts/`, `.agents/`,
`.claude/`, and `.codex/`. The entire
`docs/dj-track-similarity/` tree is excluded: it is not maintained as current
documentation. Fix corpus scope there, not by hiding unwanted hits.

Recheck remembered findings against source; the unmaintained documentation
site is not current evidence. Git hook maintenance follows
`.claude/skills/graphify/references/hooks.md`; installation and package
upgrades follow the [agent-layer guide](agent-layer.md). Read `GRAPH_REPORT.md`
only when needed; preserve unrelated generated changes.
