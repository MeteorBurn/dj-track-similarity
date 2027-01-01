# Design System

## 1. Product surface

`dj-track-similarity` uses a dense local-workbench interface: bounded panels, compact controls, track rows, meters, and chips. The UI prioritizes fast comparison and safe local-library operations over decorative presentation. This document describes the main application in `frontend/src/`. Rhythm Lab has a separate stylesheet, `tools/rhythm-lab/rhythm_lab/static/styles.css`, with its own tokens.

## 2. Tokens and themes

Use the CSS custom properties in `frontend/src/styles.css` as the source of truth. The app has a light theme on `:root` and a dark theme on `:root[data-theme="dark"]`. `theme.ts` resolves the initial theme from `localStorage` (`dj-track-similarity-theme`), falls back to `prefers-color-scheme`, and sets `data-theme` on `<html>`; `App.tsx` saves each change, and the top-bar theme button toggles it. Tokens are set in several `:root` and `:root[data-theme="dark"]` blocks, and later blocks override earlier ones, so confirm a resolved value with computed styles rather than the first definition. `--workbench-*` and `--player-*` are defined on `:root` only and shared by both themes.

Token families:

- surfaces and borders: `--app-bg`, `--surface`, `--surface-muted`, `--surface-subtle`, `--surface-raised`, `--surface-disabled`, `--surface-disabled-border`, `--border`, `--border-soft`, `--border-strong`, `--border-muted`, `--border-dashed`;
- text: `--app-text`, `--text`, `--text-strong`, `--text-muted`, `--text-soft`, `--text-faint`, `--text-disabled`, `--text-chip`, `--text-track`, `--body-copy`, `--meta-label`, `--inverse-text`;
- emphasis and status: `--accent*`, `--warning-*`, `--danger-*`, `--notice-*`, `--blue-*`, `--pink-*`, `--modifier-accent`, `--process-idle`, `--focus-ring`, `--brand-*`;
- controls and dialogs: `--button-*`, `--workbench-radius`, `--workbench-control-height`, `--workbench-dialog-radius`, `--workbench-dialog-shadow`, `--font-size-compact-selector`;
- depth: `--shadow-*`, `--overlay*`, `--inset-highlight`, `--tooltip-bg`;
- text-preset axes: `--preset-*`;
- cluster map: `--cluster-f0`…`--cluster-f6` (one colour per SONARA facet, in facet order), `--cluster-kept` and `--cluster-differs` (cells where fewer or more of the library than a random track sits closer to the references), `--cluster-candidate`, `--cluster-selected` and `--cluster-reference` (map points and chart lines), `--cluster-library` and `--cluster-library-iqr` (library p5–p95 and p25–p75 bands), `--font-mono` (system monospace, for the map's small numeric labels only);
- single-purpose: `--scan-import-format-off-*`, `--player-edge`, `--player-glow-*`.

Do not introduce raw colors in components; add or reuse a token first, and check the result in both themes.

## 3. Typography

`:root` declares `"Google Sans Text", Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`. `Google Sans Text` (weights 400, 500, 700; Latin and Cyrillic `.woff2` subsets) is bundled locally in `frontend/public/fonts/` (served to the main app and SET pages) and `tools/rhythm-lab/rhythm_lab/static/fonts/` (for Rhythm Lab). UI text is compact: panel titles (`.panel-title h2`) are 16px/600 and dialog titles 17px/600; track titles are 13px (600 in library rows, bold in result rows); row metadata is 11px; control labels are 12px in panels and 13px/600 in the scan-import, SONARA, and ML settings dialogs, where row titles are 14px/600 in sentence case and control values 14px/600. Row indexes, scores, BPM, KEY and duration cells, counters, and the player time readout use `font-variant-numeric: tabular-nums`. Dense mobile selectors may use `--font-size-compact-selector` when four-column controls must preserve complete labels without overlap.

## 4. Layout

- **Top bar:** brand, workspace navigation (`.workbench-nav`) with the GUIDE button beside it, and application-wide actions such as the theme toggle. An action of one view goes into that view's panel instead. The navigation buttons LIBRARY and SET expose their state with `aria-pressed`; LIBRARY shows the three panels.
- **SET view:** covers the panels with the builder page `frontend/public/set/index.html`, shown in a frame, and leaves the panels as they were. The guide (`GuideDialog`) shows the other pages of that folder in a frame, with the grouped page list and the open page's sections in one left column, or in two selects at 1130px and below. GUIDE in the top bar opens it over any view; the Guide button in the Recipe panel opens it at the page about building a set. The current item there follows `.workbench-nav`: accent text and a 2px line, no fill. LIBRARY and SET share the gap below the top bar and the side edges.
- **Workspace:** a flexible three-column grid, `minmax(280px, 28fr) minmax(400px, 41fr) minmax(330px, 30fr)`, narrowed to `minmax(270px, 28fr) minmax(360px, 41fr) minmax(310px, 31fr)` at 1450px and below. It holds the numbered panels (1 database and analysis, 2 library, 3 search). The panels do not collapse. Above 1050px the workspace height is bounded and panels keep internal scrolling rather than expanding the page; at 1050px and below the workspace becomes one column and each panel is capped at 700px.
- **Player dock:** an always-present transport in normal flow below the workspace. At 1050px and below it becomes `position: sticky` at the bottom and hides BPM, KEY, and volume; at 600px and below it also hides the artwork.
- **Dense views:** use CSS grid with `minmax()` tracks and container queries (`library-tracks`, `results`, `search-workflow`, `library-tools`) as well as viewport breakpoints.

## 5. Components

- `panel`: bordered workbench surface with a `.panel-title` header.
- `stage-card`: DATABASE, SONARA, and ML cards in the first panel; the checked stages start from the single `stage-start-button` at the foot of the panel.
- `model-search-tab`: compact tab button for switching search surfaces.
- EXPORT tab (`PlaylistExportPanel`): the current set, with its track count in the tab label; under the list, the checked formats are saved by one `stage-start-button`.
- `result-row` (`ResultRow` in `TrackRows.tsx`): candidate row with preview, title with an optional reason chip, score `<meter>` and value, and like, metadata, seed, and playlist actions, plus relevance verdicts when the consumer passes `onFeedback`. With `onSelect`, the row is a `role="button"` that answers Enter and Space. Library rows (`TrackList`, `.track-row`) show duration, BPM, and KEY and carry preview, like, metadata, seed, and playlist actions.
- `icon-button`: icon-only control using `lucide-react` icons; its `title` names the action. It is square by default and wider with a caption in the library tools row.
- chips: small rounded labels on muted, accent, or status tokens (`text-preset-chip`, `result-reason-chip`, `dedup-chip` and its `dedup-chip-*` variants, `scan-import-format-chip`, `seed-chip`).
- verdict buttons: result-row relevance buttons (`result-feedback-button`) stay neutral until chosen; "relevant" then uses `--preset-selected-*` and "irrelevant" `--danger-muted-*`. The PROMPT tab's buttons for choosing the better model (`reference-compare-verdict-button`) use `--accent-active-*` when active. Errors appear as text (`.reference-compare-error`), not as a button state.
- dialogs: `role="dialog"` and `aria-modal="true"` over a backdrop, named by `aria-labelledby` (the track metadata dialog uses `aria-label`), with the shared workbench dialog radius and shadow. The scan-import, SONARA, and ML settings dialogs close on Escape unless disabled; the log and Audio Dedup dialogs also close on Escape, Audio Dedup cancelling its own confirmation first. The track metadata dialog and the app-level confirmation have no Escape handler. Confirmations use `ConfirmationDialog` through `useConfirmation`.
- settings sheets: the scan-import, SONARA, and ML settings dialogs share one frame, at most 690px wide and as tall as its content (capped by the viewport), centred over the workbench; when the window is too short, the body scrolls between a fixed header and a footer whose OK button sits on the right. Each setting is a `settings-row` read top to bottom: title (`settings-row-title`, with an optional current value in `settings-row-aside`), an explanation of at most 80 characters per line, then the controls at full width; hairlines, not boxes, separate the rows. An explanation starts with what to choose, then how the options differ, what the better one gives, and what it needs. A single choice among options is a `.segmented` group with `aria-pressed`; toggles that can be combined, such as file formats, are chips. Every control in these dialogs is 36px tall.
- cluster map dialog (`ClusterMapDialog.tsx`, `ClusterMapPlot.tsx`): the REFERENCE map of the current search, held in memory only until the model, layer, references or limit change; `role="dialog"` with `aria-modal`, closed by Escape. An SVG polar map: radius is the SONARA distance to the references (or one facet of it), angle the facets that make it, library-percentile rings, stars for references; below it a candidates × facets percentile table. Rail tabs: candidate evidence, output summary, method.
- tooltips: a `title` inside `.app-shell` is drawn by the global tooltip layer (`useGlobalTooltip`, `.ui-tooltip`, `role="tooltip"`) on pointer hover and keyboard focus; the layer suppresses the native tooltip while its own is shown. Name an `iframe` with `aria-label`: its `title` would show as a tooltip over the whole frame.
- `NumberStepper`: bounded integer field with minus and plus buttons and an optional `hint` tooltip, used in the scan-import, SONARA, and ML settings dialogs; the analysis limit repeats its `.stepper` markup.
- player dock (`PlayerDock.tsx`): artwork, track title and file information, play and pause, timeline, repeat, like, BPM and KEY readouts, and volume.

## 6. States

Disabled controls must use existing disabled button/input styles. Error text uses danger tokens. Missing model analysis should render as a non-blocking empty state (`.empty-state` in the search and export panels and the Audio Dedup dialog, `.library-empty-state` in the library panel, `.metadata-empty-state` in the track metadata dialog), not as a modal or destructive warning.

## 7. Motion and accessibility

State changes use short transitions (120–240ms) on background, border, color, or transform, and busy indicators spin. There is no other decorative animation, with one existing exception: the player dock's spectrum edge travels on a 14-second loop (`player-edge-travel`) and holds still under `prefers-reduced-motion: reduce`. Spinners and transitions are not gated by `prefers-reduced-motion`. The cluster map dialog is the exception: it opens with opacity and a 0.97→1 scale over 220ms and closes over 160ms (`cubic-bezier(0.23, 1, 0.32, 1)`), its backdrop fading with it, and under `prefers-reduced-motion: reduce` it only fades. The guide moves too: a new page rises 12px into place over 240ms while the rows of the page list slide to their new spots, a section link scrolls smoothly, and the 2px line follows the section being read; under `prefers-reduced-motion: reduce` pages change and scroll at once. Every button that does not submit has `type="button"`, a title or label, and a clear disabled state. Preserve keyboard access through native controls and existing `ResultRow` behavior.
