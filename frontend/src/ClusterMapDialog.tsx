import { CircleAlert, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api, type ClusterMapBands, type ClusterMapPoint, type ClusterMapResponse, type Track } from "./api";
import { plural } from "./audioDedupView";
import { ClusterMapPlot, DIFFUSE_FOCUS, percent } from "./ClusterMapPlot";
import { isAbortError } from "./errors";
import { usePreviewTimeline } from "./previewPosition";
import { TrackPreviewButton } from "./TrackRows";
import { seedSearchModelPresentation, tabAfterKey } from "./searchSurfaceState";
import { displayTrack } from "./trackDisplay";
import type { ClusterMapEntry } from "./useClusterMap";
import type { EmbeddingLayerState } from "./useEmbeddingLayers";
import type { PreviewTarget } from "./useSearchPlaylist";

type RailTab = "candidate" | "output" | "method";
/** What a percentile counts against: the library, or the model's own pool. */
type Background = "library" | "pool";
const railTabs: readonly RailTab[] = ["candidate", "output", "method"];
const railLabels: Record<RailTab, string> = { candidate: "Candidate", output: "Results", method: "Method" };
const bandLabels = ["Bass and kick, 20–150 Hz", "Low mids, 150–600 Hz", "Mids, 0.6–3 kHz", "Highs, 3–11 kHz"];
// Fixed reading rules, identical for every output: a facet is kept when at most
// 10% of the library is closer to the references, and differs past 50%.
const KEPT = 10;
const DIFFERS = 50;
const FOCUSABLE = "button:not([disabled]):not([tabindex='-1']), summary, [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

/** One in-memory model ranking, explained by SONARA alone around its references. */
export function ClusterMapDialog({
  entry, open, layerState, playingTrackId, pendingTrackId, preview, sourceKey, onSeek, onPreview, onClose, onRetry
}: {
  entry: ClusterMapEntry;
  open: boolean;
  layerState: EmbeddingLayerState;
  playingTrackId: number | null;
  pendingTrackId: number | null;
  preview: PreviewTarget | null;
  sourceKey: number | undefined;
  onSeek: (track: PreviewTarget, seconds: number) => void;
  onPreview: (track: PreviewTarget) => void;
  onClose: () => void;
  onRetry: () => void;
}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pressedOnBackdrop = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [tab, setTab] = useState<RailTab>("candidate");
  const [facet, setFacet] = useState<number | null>(null);
  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(null);
  const [sort, setSort] = useState<"rank" | "distance">("rank");
  const [background, setBackground] = useState<Background>("library");
  const { payload, response } = entry;
  const candidates = useMemo(() => response?.points.filter((point) => !point.seed) ?? [], [response]);
  const seeds = useMemo(() => response?.points.filter((point) => point.seed) ?? [], [response]);
  const selected = response?.points.find((point) => point.track.track_id === selectedTrackId) ?? null;
  const layer = payload.layer ?? null;
  const blendLayer = payload.blend_layer ?? null;
  // A layer hint describes one layer, so a blend shows none.
  const layerRow = blendLayer === null ? layerState.layers?.find((row) => row.layer === layer) : undefined;
  const seedCount = payload.seed_track_ids.length;
  const summaryText = `${seedCount} ${plural(seedCount, "reference", "references")} · ${response ? candidates.length : `up to ${payload.limit}`} ${plural(response ? candidates.length : payload.limit, "candidate", "candidates")}`;

  useEffect(() => {
    if (!open) return;
    sectionRef.current?.focus({ preventScroll: true });
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      requestClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  useEffect(() => { panelRef.current?.scrollTo({ top: 0 }); }, [selectedTrackId, tab]);

  function requestClose() {
    const active = document.activeElement;
    const restoreFocus = !active || active === document.body || Boolean(sectionRef.current?.contains(active));
    onCloseRef.current();
    if (restoreFocus) document.getElementById("cluster-map-button")?.focus();
  }

  function keepFocusInside(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Tab") return;
    const section = event.currentTarget;
    const focusable = [...section.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) { event.preventDefault(); return; }
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === section)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
  }

  function selectTabByKey(event: KeyboardEvent<HTMLButtonElement>) {
    const target = tabAfterKey(railTabs, tab, event.key);
    if (!target) return;
    event.preventDefault();
    setTab(target);
    document.getElementById(`cluster-map-tab-${target}`)?.focus();
  }

  function selectTrack(trackId: number) {
    setSelectedTrackId(trackId);
    setTab("candidate");
    // In the one-column layout the evidence sits below the map.
    requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  return (
    <div className="cluster-map-backdrop" role="presentation" data-open={open ? "true" : "false"} inert={!open}
      onPointerDown={(event) => { pressedOnBackdrop.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        const fromBackdrop = pressedOnBackdrop.current && event.target === event.currentTarget;
        pressedOnBackdrop.current = false;
        if (fromBackdrop) requestClose();
      }}>
      <section ref={sectionRef} className="cluster-map-dialog" role="dialog" aria-modal={open} aria-labelledby="cluster-map-title"
        aria-describedby="cluster-map-summary" aria-busy={entry.status === "loading" || undefined} tabIndex={-1} onKeyDown={keepFocusInside}>
        <header className="cluster-map-header">
          <div className="cluster-map-heading">
            <h2 id="cluster-map-title">Results map</h2>
            <span className="cluster-map-chip">{seedSearchModelPresentation[payload.analysis_family].label}</span>
            {layer !== null ? <span className="cluster-map-chip" title={[layerRow?.source, layerState.note].filter(Boolean).join("\n") || undefined}>L{layer}{blendLayer !== null ? `+L${blendLayer}` : ""}</span> : null}
            {layerRow?.label ? <span className="cluster-map-layer-hint">{layerRow.label}</span> : null}
          </div>
          <p id="cluster-map-summary" className="cluster-map-summary">{summaryText} · SONARA properties around the references</p>
          <div className="cluster-map-header-actions">
            {entry.status === "ready" ? <button type="button" title="Repeat the search and the calculation on the current library data" onClick={onRetry}><RotateCcw size={13} />Recalculate</button> : null}
            <button className="icon-button" type="button" title="Close" aria-label="Close" onClick={requestClose}><X size={16} /></button>
          </div>
        </header>
        {entry.status === "loading" ? (
          <div className="cluster-map-body cluster-map-loading" role="status">
            <strong>Please wait…</strong>
            <p className="cluster-map-status">Measuring the results with SONARA. The first map in a library calibrates its scales on a library sample, which takes up to a minute.</p>
            <div className="cluster-map-loading-progress" role="progressbar" aria-label="Building the SONARA map" />
          </div>
        ) : entry.status === "error" ? (
          <div className="cluster-map-body"><div className="cluster-map-error" role="alert">
            <CircleAlert size={18} aria-hidden="true" /><div><strong>Could not build the map</strong><p>{entry.error}</p></div>
            <button type="button" onClick={onRetry}>Try again</button>
          </div></div>
        ) : response ? (
          <div className="cluster-map-body">
            <div className="cluster-map-main">
              <figure className="cluster-map-figure">
                <div className="cluster-map-figure-head">
                  <label className="cluster-map-facet-select">Radius
                    <select value={facet ?? ""} onChange={(event) => setFacet(event.target.value === "" ? null : Number(event.target.value))}>
                      <option value="">all facets: total distance</option>
                      {response.facets.map((item, index) => <option key={item.key} value={index}>only “{item.label}”</option>)}
                    </select>
                  </label>
                  <span className="cluster-map-status">outside the closest {KEPT}% of the library: {candidates.filter((point) => (point.evidence.percentile ?? 0) > KEPT).length} of {candidates.length}</span>
                </div>
                <ClusterMapPlot response={response} facet={facet} selectedTrackId={selected?.track.track_id ?? null} onSelect={selectTrack} />
                <MapLegend response={response} facet={facet} />
                <FacetTable response={response} seeds={seeds} candidates={candidates} sort={sort} onSort={setSort}
                  background={background} onBackground={setBackground}
                  selectedTrackId={selected?.track.track_id ?? null} onSelect={selectTrack} />
              </figure>
              <aside className="cluster-map-rail" aria-label="Details">
                <div className="search-tabs cluster-map-tabs" role="tablist" aria-label="Map sections">
                  {railTabs.map((name) => <button key={name} id={`cluster-map-tab-${name}`} className={`model-search-tab ${tab === name ? "active" : ""}`}
                    role="tab" aria-selected={tab === name} aria-controls={`cluster-map-panel-${name}`} tabIndex={tab === name ? 0 : -1}
                    type="button" onClick={() => setTab(name)} onKeyDown={selectTabByKey}>{name === "candidate" && selected?.seed ? "Reference" : railLabels[name]}</button>)}
                </div>
                <div ref={panelRef} id={`cluster-map-panel-${tab}`} className="cluster-map-tab-panel" role="tabpanel" aria-labelledby={`cluster-map-tab-${tab}`}>
                  {tab === "candidate"
                    ? selected
                      ? selected.seed
                        ? <header className="cluster-map-card-head">
                            <TrackPreviewButton className="cluster-map-play-button" size={13} track={selected.track}
                              playingTrackId={playingTrackId} pendingTrackId={pendingTrackId} onPreview={onPreview} />
                          <h3>★ Reference · {displayTrack(selected.track)}</h3></header>
                        : <CandidatePanel key={selected.track.track_id} response={response} point={selected} seeds={seeds}
                            playingTrackId={playingTrackId} pendingTrackId={pendingTrackId} onPreview={onPreview} />
                      : <EmptyCandidate candidates={candidates} onSelect={selectTrack} />
                    : tab === "output"
                      ? <OutputPanel response={response} seeds={seeds} candidates={candidates} onSelect={selectTrack} />
                      : <MethodPanel response={response} />}
                </div>
              </aside>
            </div>
          </div>
        ) : null}
        {open && (
          <MapPlayer preview={preview} sourceKey={sourceKey} playingTrackId={playingTrackId}
            pendingTrackId={pendingTrackId} onToggle={onPreview} onSeek={onSeek} />
        )}
        <footer className="cluster-map-footer">The map is calculated from SONARA measurements alone; the model only decides which tracks are returned and in what order. Your ears confirm whether the patterns mean anything musically.</footer>
      </section>
    </div>
  );
}

function MapPlayer({ preview, sourceKey, playingTrackId, pendingTrackId, onToggle, onSeek }: {
  preview: PreviewTarget | null;
  sourceKey: number | undefined;
  playingTrackId: number | null;
  pendingTrackId: number | null;
  onToggle: (track: PreviewTarget) => void;
  onSeek: (track: PreviewTarget, seconds: number) => void;
}) {
  const { slider, timeLabel } = usePreviewTimeline(preview, sourceKey, onSeek);
  const title = preview && "file_path" in preview ? displayTrack(preview as Track) : preview ? `Track ${preview.track_id}` : "Choose a track to play";
  return (
    <div className="cluster-map-player" role="group" aria-label="Map player">
      <TrackPreviewButton className="cluster-map-transport" size={18} track={preview}
        playingTrackId={playingTrackId} pendingTrackId={pendingTrackId} onPreview={onToggle} />
      <strong className="cluster-map-player-title" title={title}>{title}</strong>
      <input {...slider} name="cluster-map-position" aria-label="Playback position on the map" />
      <span className="cluster-map-player-time">{timeLabel}</span>
    </div>
  );
}

// ------------------------------------------------------------------ shared bits

function FacetDot({ index }: { index: number }) {
  return <span className="cluster-map-facet-dot" style={{ background: `var(--cluster-f${index})` }} aria-hidden="true" />;
}

function PercentCell({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return <td className="cluster-map-cell">—</td>;
  const close = value <= 50;
  const strength = Math.round(Math.abs(50 - value) / 50 * (close ? 78 : 70));
  return <td className="cluster-map-cell" data-strong={strength > 45 || undefined}
    style={{ background: `color-mix(in srgb, var(${close ? "--cluster-kept" : "--cluster-differs"}) ${strength}%, var(--surface-muted))` }}>
    {value.toFixed(0)}</td>;
}

function verdict(value: number | null | undefined): [string, "kept" | "differs" | ""] {
  if (value === null || value === undefined) return ["no data", ""];
  if (value <= KEPT) return ["kept", "kept"];
  if (value < DIFFERS) return ["partly", ""];
  return ["differs", "differs"];
}

function qText(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : value < 0.001 ? "<0.001" : value.toFixed(3);
}

function signed(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined) return "—";
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}`;
}

function formatValue(unit: string, value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  if (unit === "Hz") return `${value.toFixed(0)} Hz`;
  if (unit === "share") return `${(value * 100).toFixed(1)}%`;
  if (unit === "LUFS" || unit === "LU" || unit === "dB") return `${value.toFixed(1)} ${unit}`;
  if (unit === "BPM") return value.toFixed(1);
  return value.toFixed(Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 3);
}

function minutes(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** The two channels, then a key of the marks the plot actually draws. */
function MapLegend({ response, facet }: { response: ClusterMapResponse; facet: number | null }) {
  const mark = (kind: "ring" | "reference" | "core" | "candidate" | "diffuse", content?: string) =>
    <span className="cluster-map-key-mark" data-mark={kind} aria-hidden="true">{content}</span>;
  return <figcaption className="cluster-map-legend">
    {facet === null
      ? <><p className="cluster-map-prose">Radius is the SONARA distance to the median of the references, the same value the explanation breaks down.</p>
        <p className="cluster-map-prose">Angle shows which facets make up that distance.</p></>
      : <><p className="cluster-map-prose">Radius is the distance on the “{response.facets[facet].label}” facet alone: 1 = a typical library track on this facet.</p>
        <p className="cluster-map-prose">The angle is unchanged.</p></>}
    <ul className="cluster-map-key">
      <li>{mark("ring")}Rings: the share of the library that is closer to the references; the dashed 50% ring is a typical track.</li>
      <li>{mark("reference", "★")}references</li>
      {facet === null && response.reference.core_distance > 0 ? <li>{mark("core")}typical reference</li> : null}
      <li>{mark("candidate", "1")}number: position in the model’s results</li>
      <li>{mark("diffuse")}dashed outline: the cause is spread across facets</li>
    </ul>
    <p className="cluster-map-note">The map does not show distances between candidates.</p>
  </figcaption>;
}

function FacetTable({ response, seeds, candidates, sort, onSort, background, onBackground, selectedTrackId, onSelect }: {
  response: ClusterMapResponse;
  seeds: ClusterMapPoint[];
  candidates: ClusterMapPoint[];
  sort: "rank" | "distance";
  onSort: (sort: "rank" | "distance") => void;
  background: Background;
  onBackground: (background: Background) => void;
  selectedTrackId: number | null;
  onSelect: (trackId: number) => void;
}) {
  const pool = background === "pool" && response.summary.pool_count > 0;
  const rows = sort === "rank" ? candidates : [...candidates].sort((a, b) => (a.evidence.distance ?? Infinity) - (b.evidence.distance ?? Infinity));
  const row = (point: ClusterMapPoint) => <tr key={point.track.track_id} data-seed={point.seed || undefined}
    data-selected={point.track.track_id === selectedTrackId || undefined} onClick={() => onSelect(point.track.track_id)}>
    <td className="cluster-map-cell-rank">{point.seed ? "★" : point.rank}</td>
    <td className="cluster-map-cell-name" title={displayTrack(point.track)}>{point.seed
      ? <button type="button" className="cluster-map-reference-name" aria-pressed={point.track.track_id === selectedTrackId}
        onClick={(event) => { event.stopPropagation(); onSelect(point.track.track_id); }}>{displayTrack(point.track)}</button>
      : displayTrack(point.track)}</td>
    {(pool ? point.evidence.pool_facet_percentile : point.evidence.facet_percentile).map((value, index) => <PercentCell key={index} value={value} />)}
    <PercentCell value={pool ? point.evidence.pool_percentile : point.evidence.percentile} />
  </tr>;
  return <section className="cluster-map-facet-table">
    <div className="cluster-map-facet-table-head">
      <h3>Facets by candidate</h3>
      <span className="cluster-map-status">share of the {pool ? "model’s pool" : "library"} closer to the references, %</span>
      <span className="cluster-map-table-controls">
        <span className="cluster-map-sort-field"><span className="cluster-map-sort-label" aria-hidden="true">compare with</span>
          <span className="cluster-map-sort" role="group" aria-label="Comparison background">
            <button type="button" aria-pressed={!pool} onClick={() => onBackground("library")} title="Against the whole library: how close the candidate is">library</button>
            <button type="button" aria-pressed={pool} disabled={!response.summary.pool_count} onClick={() => onBackground("pool")}
              title={`Against the tracks the model could have returned (${response.summary.pool_size.toLocaleString("en-US")}): whether the model chose it`}>model pool</button>
          </span>
        </span>
        <span className="cluster-map-sort-field"><span className="cluster-map-sort-label" aria-hidden="true">order</span>
          <span className="cluster-map-sort" role="group" aria-label="Row order">
            <button type="button" aria-pressed={sort === "rank"} onClick={() => onSort("rank")} title="The model’s order">rank</button>
            <button type="button" aria-pressed={sort === "distance"} onClick={() => onSort("distance")} title="By SONARA distance">SONARA</button>
          </span>
        </span>
      </span>
    </div>
    <div className="cluster-map-table-scroll"><table>
      <thead><tr><th>#</th><th>Track</th>{response.facets.map((item, index) => <th key={item.key} title={item.label}><FacetDot index={index} />{item.label.split(" ")[0]}</th>)}<th>Total</th></tr></thead>
      <tbody>{seeds.map(row)}{rows.map(row)}</tbody>
    </table></div>
  </section>;
}

// ------------------------------------------------------------------ charts

type Series = { x: number[]; y: number[]; kind: "candidate" | "reference" };

function LineChart({ series, xMax, yMin, yMax, shades = [], yDigits = 1 }: {
  series: Series[]; xMax: number; yMin: number; yMax: number; shades?: [number, number][]; yDigits?: number;
}) {
  const width = 320, height = 112, left = 32, bottom = 16, top = 6, right = 6;
  const plotW = width - left - right, plotH = height - bottom - top;
  const x = (value: number) => left + value / (xMax || 1) * plotW;
  const y = (value: number) => top + (1 - (Math.min(yMax, Math.max(yMin, value)) - yMin) / (yMax - yMin || 1)) * plotH;
  return <svg viewBox={`0 0 ${width} ${height}`} className="cluster-map-chart" aria-hidden="true">
    {shades.map(([a, b], index) => <rect key={index} x={x(a)} y={top} width={Math.max(1, x(b) - x(a))} height={plotH} className="cluster-map-chart-shade" />)}
    <line x1={left} y1={top + plotH} x2={left + plotW} y2={top + plotH} className="cluster-map-chart-axis" />
    {[yMin, (yMin + yMax) / 2, yMax].map((value) => <text key={value} x={left - 3} y={y(value) + 3} textAnchor="end" className="cluster-map-chart-tick">{value.toFixed(yDigits)}</text>)}
    {/* The last label ends at the edge: centred on the axis end it would be clipped. */}
    {[0, 0.25, 0.5, 0.75, 1].map((share) => <text key={share} x={share === 1 ? width : x(xMax * share)} y={height - 4}
      textAnchor={share === 1 ? "end" : "middle"} className="cluster-map-chart-tick">{minutes(xMax * share)}</text>)}
    {series.map((item, index) => <polyline key={index} className={`cluster-map-chart-${item.kind}`} fill="none"
      points={item.y.map((value, i) => `${x(item.x[i]).toFixed(1)},${y(value).toFixed(1)}`).join(" ")} />)}
  </svg>;
}

function ProfileChart({ labels, candidate, references, band, digits = 1 }: {
  labels: string[]; candidate: (number | null)[]; references: (number | null)[][]; band: [number, number][]; digits?: number;
}) {
  const width = 320, height = 118, left = 34, bottom = 18, top = 6, right = 6;
  const values = [...candidate, ...references.flat(), ...band.flat()].filter((v): v is number => v !== null && Number.isFinite(v));
  let low = Math.min(...values), high = Math.max(...values);
  const pad = (high - low) * 0.08 || 1; low -= pad; high += pad;
  const plotW = width - left - right, plotH = height - bottom - top;
  const x = (i: number) => left + (labels.length === 1 ? plotW / 2 : i / (labels.length - 1) * plotW);
  const y = (v: number) => top + (1 - (v - low) / (high - low)) * plotH;
  const line = (row: (number | null)[]) => row.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(" ");
  return <svg viewBox={`0 0 ${width} ${height}`} className="cluster-map-chart" aria-hidden="true">
    <polygon className="cluster-map-chart-band" points={`${band.map(([, hi], i) => `${x(i)},${y(hi)}`).join(" ")} ${band.map(([lo], i) => `${x(i)},${y(lo)}`).reverse().join(" ")}`} />
    <line x1={left} y1={top + plotH} x2={left + plotW} y2={top + plotH} className="cluster-map-chart-axis" />
    {[low + pad, high - pad].map((v) => <text key={v} x={left - 3} y={y(v) + 3} textAnchor="end" className="cluster-map-chart-tick">{v.toFixed(digits)}</text>)}
    {labels.map((label, i) => {
      const last = i === labels.length - 1;
      return <text key={label + i} x={last ? width : x(i)} y={height - 5} textAnchor={last ? "end" : "middle"} className="cluster-map-chart-tick">{label}</text>;
    })}
    {references.map((row, index) => <polyline key={index} className="cluster-map-chart-reference" fill="none" points={line(row)} />)}
    <polyline className="cluster-map-chart-candidate" fill="none" points={line(candidate)} />
    {candidate.map((v, i) => (v === null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={2.4} className="cluster-map-chart-dot" />))}
  </svg>;
}

/** Library normal scores: band p5–p95, darker IQR; reference ticks; the candidate dot. */
function Strip({ candidate, references }: { candidate: number | null; references: (number | null)[] }) {
  const width = 150, x = (z: number) => 4 + (Math.max(-3, Math.min(3, z)) + 3) / 6 * (width - 8);
  return <svg viewBox={`0 0 ${width} 18`} width={width} height={18} className="cluster-map-strip" aria-hidden="true">
    <rect x={x(-1.645)} y={5} width={x(1.645) - x(-1.645)} height={8} rx={2} className="cluster-map-strip-library" />
    <rect x={x(-0.674)} y={5} width={x(0.674) - x(-0.674)} height={8} className="cluster-map-strip-iqr" />
    <line x1={x(0)} x2={x(0)} y1={3} y2={15} className="cluster-map-strip-median" />
    {references.map((z, i) => (z === null ? null : <line key={i} x1={x(z)} x2={x(z)} y1={2} y2={16} className="cluster-map-strip-reference" />))}
    {candidate === null ? null : <circle cx={x(candidate)} cy={9} r={4} className="cluster-map-strip-candidate" />}
  </svg>;
}

function Chart({ title, note, aside, children }: { title: string; note?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return <div className="cluster-map-chart-card">
    <div className="cluster-map-chart-caption"><span>{title}</span>{aside ? <span>{aside}</span> : null}</div>
    {children}
    {note ? <p className="cluster-map-note">{note}</p> : null}
  </div>;
}

// ------------------------------------------------------------------ candidate tab

function EmptyCandidate({ candidates, onSelect }: { candidates: ClusterMapPoint[]; onSelect: (id: number) => void }) {
  const far = [...candidates].sort((a, b) => (b.evidence.distance ?? -1) - (a.evidence.distance ?? -1))[0];
  return <div className="empty-state cluster-map-empty">
    <p>Choose a candidate on the map or in the facet table to see how it resembles the references and how it differs.</p>
    {far ? <button type="button" onClick={() => onSelect(far.track.track_id)}>Open the farthest one: #{far.rank} {displayTrack(far.track)}</button> : null}
  </div>;
}

function CandidatePanel({ response, point, seeds, playingTrackId, pendingTrackId, onPreview }: {
  response: ClusterMapResponse; point: ClusterMapPoint; seeds: ClusterMapPoint[];
  playingTrackId: number | null; pendingTrackId: number | null; onPreview: (track: Track) => void;
}) {
  const { evidence } = point;
  const nearest = seeds.find((seed) => seed.track.track_id === evidence.nearest_reference_id);
  const groups: Record<"kept" | "differs" | "", number[]> = { kept: [], differs: [], "": [] };
  evidence.facet_percentile.forEach((value, index) => groups[verdict(value)[1]].push(index));
  const top = evidence.contribution.map((value, index) => [value, index] as const).sort((a, b) => b[0] - a[0]).slice(0, 8);
  const byShare = evidence.facet_share.map((value, index) => [value, index] as const).sort((a, b) => b[0] - a[0]);
  const facetChips = (indexes: number[], kind: string) => indexes.length
    ? indexes.map((index) => <span key={index} className="cluster-map-reason" data-kind={kind || undefined}
      title="Share of the library and share of the model pool that are closer to the references on this facet">
      <FacetDot index={index} />{response.facets[index].label} · {percent(evidence.facet_percentile[index])} · pool {percent(evidence.pool_facet_percentile[index])}</span>)
    : <span className="cluster-map-note">—</span>;
  return <div className="cluster-map-candidate-panel">
    <header className="cluster-map-card-head">
      <TrackPreviewButton className="cluster-map-play-button" size={13} track={point.track}
        playingTrackId={playingTrackId} pendingTrackId={pendingTrackId} onPreview={onPreview} />
      <h3>#{point.rank} · {displayTrack(point.track)}</h3></header>
    <dl className="cluster-map-kpis">
      <div className="cluster-map-kpi"><dt>Library closer</dt><dd className="cluster-map-kpi-value">{percent(evidence.percentile, 1)}</dd><dd className="cluster-map-kpi-note">to the references than this track; of the model pool: {percent(evidence.pool_percentile, 1)}</dd></div>
      <div className="cluster-map-kpi"><dt>Distance D</dt><dd className="cluster-map-kpi-value">{evidence.distance?.toFixed(2) ?? "—"}</dd><dd className="cluster-map-kpi-note">typical reference {response.reference.core_distance.toFixed(2)} · typical track {response.reference.rings.find((ring) => ring.percentile === 50)?.distance.toFixed(2)}</dd></div>
      <div className="cluster-map-kpi"><dt>Model</dt><dd className="cluster-map-kpi-value">{point.similarity?.toFixed(3) ?? "—"}</dd><dd className="cluster-map-kpi-note">similarity, library median {response.library_similarity.toFixed(3)}; shows origin only</dd></div>
    </dl>
    {nearest ? <p className="cluster-map-prose">Nearest reference by SONARA: <strong>{displayTrack(nearest.track)}</strong> · D {evidence.nearest_distance?.toFixed(2)}</p> : null}

    <section className="cluster-map-section"><h4>What is kept and what differs <small>— share of the library closer to the references on each facet</small></h4>
      <div className="cluster-map-verdicts">
        <span className="cluster-map-note">kept ≤{KEPT}%</span><div className="cluster-map-reasons">{facetChips(groups.kept, "kept")}</div>
        <span className="cluster-map-note">partly</span><div className="cluster-map-reasons">{facetChips(groups[""], "")}</div>
        <span className="cluster-map-note">differs ≥{DIFFERS}%</span><div className="cluster-map-reasons">{facetChips(groups.differs, "differs")}</div>
      </div>
    </section>

    <section className="cluster-map-section"><h4>What makes up the distance <small>— exact shares of D², adding up to 100%</small></h4>
      <div className="cluster-map-stack">{evidence.facet_share.map((share, index) => <span key={index} title={`${response.facets[index].label} ${Math.round(share * 100)}%`}
        style={{ width: `${share * 100}%`, background: `var(--cluster-f${index})` }} />)}</div>
      <div className="cluster-map-reasons">{byShare.map(([share, index]) => <span key={index} className="cluster-map-reason"><FacetDot index={index} />{response.facets[index].label} {Math.round(share * 100)}%</span>)}</div>
      <DescriptorTable response={response} point={point} seeds={seeds} indexes={top.map(([, index]) => index)} withFacet />
      <p className="cluster-map-note">Δ is the deviation from the median of the references, in library σ. “Rarer” is the share of the library that deviates from the references even more: 5% means only one track in twenty differs this much.</p>
    </section>

    <MoodSection response={response} point={point} />
    <TimeEvidence response={response} point={point} seeds={seeds} />

    <section className="cluster-map-section"><h4>All facets</h4>
      {byShare.map(([share, index]) => {
        const [label, kind] = verdict(evidence.facet_percentile[index]);
        const facet = response.facets[index];
        return <details key={facet.key} className="cluster-map-descriptors">
          <summary><FacetDot index={index} /><strong>{facet.label}</strong> <span className="cluster-map-reason" data-kind={kind || undefined}>{label}</span>
            <span className="cluster-map-note">{percent(evidence.facet_percentile[index])} of the library is closer · contribution {Math.round(share * 100)}% · weight {facet.weight}</span></summary>
          <p className="cluster-map-note">{facet.description}</p>
          <DescriptorTable response={response} point={point} seeds={seeds}
            indexes={response.descriptors.flatMap((item, j) => (item.facet === index ? [j] : []))} />
        </details>;
      })}
    </section>
    <Reliability response={response} point={point} seeds={seeds} />
  </div>;
}

function DescriptorTable({ response, point, seeds, indexes, withFacet = false }: {
  response: ClusterMapResponse; point: ClusterMapPoint; seeds: ClusterMapPoint[]; indexes: number[]; withFacet?: boolean;
}) {
  return <div className="cluster-map-table-scroll"><table className="cluster-map-descriptor-table">
    <thead><tr><th>Feature</th><th>candidate · references · library</th><th>Δ, σ</th><th>rarer</th><th>contribution</th></tr></thead>
    <tbody>{indexes.map((j) => {
      const item = response.descriptors[j];
      const references = seeds.map((seed) => seed.values[j]).filter((v): v is number => v !== null);
      const range = !references.length ? "—" : references.length === 1 ? formatValue(item.unit, references[0])
        : `${formatValue(item.unit, Math.min(...references))} … ${formatValue(item.unit, Math.max(...references))}`;
      const delta = point.evidence.delta[j];
      return <tr key={item.key} data-major={point.evidence.contribution[j] > 0.08 || undefined}>
        <td>{withFacet ? <FacetDot index={item.facet} /> : null}{item.label}{item.note ? <small>{item.note}</small> : null}</td>
        <td><Strip candidate={point.scores[j]} references={seeds.map((seed) => seed.scores[j])} />
          <small>{formatValue(item.unit, point.values[j])} · ref. {range} · lib. {formatValue(item.unit, item.library_quantiles[2])}</small></td>
        <td className="cluster-map-number">{signed(delta)}<small>{delta === null ? "" : delta > 0.25 ? "higher" : delta < -0.25 ? "lower" : "same as ref."}</small></td>
        <td className="cluster-map-number">{percent(point.evidence.rarity[j])}</td>
        <td className="cluster-map-number">{percent(point.evidence.contribution[j] * 100, 1)}</td>
      </tr>;
    })}</tbody>
  </table></div>;
}

function MoodSection({ response, point }: { response: ClusterMapResponse; point: ClusterMapPoint }) {
  const index = (key: string) => response.descriptors.findIndex((item) => item.key === key);
  const cue = (key: string, invert = false) => { const d = point.evidence.delta[index(key)]; return d === null || d === undefined ? null : invert ? -d : d; };
  const lines: { name: string; cues: [string, string, boolean?][]; up: string; down: string; caveat: string }[] = [
    { name: "Arousal", cues: [["energy_p50", "energy"], ["lufs", "loudness"], ["onset_density", "onset density"]],
      up: "more energetic than the references", down: "calmer than the references", caveat: "Loudness also depends on mastering; hi-hats add onsets too." },
    { name: "Light ↔ dark", cues: [["mode_chroma", "chroma majorness"], ["minor_share", "minor chords", true], ["centroid", "brightness"]],
      up: "lighter (more major, brighter)", down: "darker (more minor, duller)", caveat: "Mode ≠ mood: cheerful minor-key house sounds light; SONARA chords are noisy." },
    { name: "Tension", cues: [["dissonance", "dissonance"], ["flatness", "noisiness"], ["contrast_7", "high-end contrast"]],
      up: "tenser", down: "softer", caveat: "Soft hi-hats are noisy too: this is spectrum, not emotion." },
  ];
  return <section className="cluster-map-section cluster-map-mood"><h4>Mood <small>— a reading of the measurements, not a measurement</small></h4>
    {lines.map((line) => {
      const values = line.cues.map(([key, label, invert]) => [label, cue(key, invert)] as const);
      const known = values.map(([, v]) => v).filter((v): v is number => v !== null);
      const mean = known.reduce((a, b) => a + b, 0) / (known.length || 1);
      const agree = known.length >= 2 && known.every((v) => Math.sign(v) === Math.sign(mean));
      const reading = !known.length ? "no data"
        : agree ? (Math.abs(mean) >= 0.5 ? (mean > 0 ? line.up : line.down) : "close to the references")
          : known.every((v) => Math.abs(v) < 0.5) ? "close to the references" : "the features disagree, no conclusion";
      return <div key={line.name} className="cluster-map-mood-row">
        <div><strong>{line.name}</strong><small>{line.caveat}</small></div>
        <div><div className="cluster-map-reasons">{values.map(([label, v]) => <span key={label} className="cluster-map-reason">{label} {signed(v)}σ</span>)}</div>
          <p className="cluster-map-prose">Reading: <strong>{reading}</strong> <small>(a conclusion only when all features point the same way and average ≥ 0.5σ)</small></p></div>
      </div>;
    })}
    <p className="cluster-map-note">The SONARA heuristics Mood, Perceptual, Aggression and Vocalness are not used. The data holds no direct measurement of mood.</p>
  </section>;
}

function breakSpans(energy: number[], hop: number): [number, number][] {
  const width = Math.max(1, Math.round(8 / hop));
  if (energy.length < width) return [];
  const smooth = energy.slice(0, energy.length - width + 1).map((_, i) => energy.slice(i, i + width).reduce((a, b) => a + b, 0) / width);
  const sorted = [...smooth].sort((a, b) => a - b);
  const threshold = 0.75 * sorted[Math.floor(0.95 * (sorted.length - 1))];
  const spans: [number, number][] = [];
  let start: number | null = null;
  [...smooth, Infinity].forEach((value, i) => {
    if (value < threshold && start === null) start = i;
    else if (value >= threshold && start !== null) { if ((i - start) * hop >= 8) spans.push([start * hop, i * hop]); start = null; }
  });
  return spans;
}

function TimeEvidence({ response, point, seeds }: { response: ClusterMapResponse; point: ClusterMapPoint; seeds: ClusterMapPoint[] }) {
  const [bands, setBands] = useState<Record<number, ClusterMapBands> | null>(null);
  const [bandsState, setBandsState] = useState<"idle" | "loading" | "failed">("idle");
  const tracks = [point, ...seeds];
  const index = (key: string) => response.descriptors.findIndex((item) => item.key === key);
  const unit = (key: string) => response.descriptors[index(key)].unit;
  const curves = point.curves;
  const refCurves = seeds.map((seed) => seed.curves).filter((c): c is NonNullable<typeof c> => c !== null);

  function loadBands() {
    const controller = new AbortController();
    setBandsState("loading");
    api.clusterMapBands(tracks.map((item) => item.track.track_id).slice(0, 16), { signal: controller.signal })
      .then((rows) => {
        const current = Object.fromEntries(rows.filter((row) => tracks.some((item) => item.track.track_id === row.track_id && item.track.track_uuid === row.track_uuid)).map((row) => [row.track_id, row]));
        setBands(current);
        setBandsState(rows.length ? "idle" : "failed");
      })
      .catch((cause: unknown) => { if (!isAbortError(cause)) setBandsState("failed"); });
  }

  if (!curves) return <section className="cluster-map-section"><h4>Across the track</h4><p className="cluster-map-note">The candidate has no SONARA Timeline, so evidence over time is unavailable.</p></section>;
  const energyMax = Math.max(...[curves, ...refCurves].map((c) => c.energy.length * c.energy_hop));
  const spans = breakSpans(curves.energy, curves.energy_hop);
  const loudAll = [curves, ...refCurves].flatMap((c) => c.loudness).filter((v) => v > -70);
  const loudMax = Math.max(...[curves, ...refCurves].map((c) => c.loudness.length * c.loudness_hop));
  const tempoAll = [curves, ...refCurves].flatMap((c) => c.tempo_values);
  const tempoMax = Math.max(...[curves, ...refCurves].map((c) => c.tempo_times[c.tempo_times.length - 1] ?? 0));
  const durationMax = Math.max(...tracks.map((item) => item.curves?.duration ?? 1));
  const profile = (keys: string[], scale = 1) => ({
    candidate: keys.map((key) => { const v = point.values[index(key)]; return v === null ? null : v * scale; }),
    references: seeds.map((seed) => keys.map((key) => { const v = seed.values[index(key)]; return v === null ? null : v * scale; })),
    band: keys.map((key) => { const q = response.descriptors[index(key)].library_quantiles; return [(q[1] ?? 0) * scale, (q[3] ?? 0) * scale] as [number, number]; }),
    share: keys.reduce((sum, key) => sum + point.evidence.contribution[index(key)], 0),
  });
  const groove = profile(["phase_on", "phase_e", "phase_and", "phase_a"], 100);
  const contrast = profile(Array.from({ length: 7 }, (_, i) => `contrast_${i + 1}`));
  const mfcc = profile(Array.from({ length: 12 }, (_, i) => `mfcc_${i + 1}`));
  const intervals = profile(Array.from({ length: 12 }, (_, i) => `interval_${i}`), 100);
  const pitch = profile(Array.from({ length: 12 }, (_, i) => `pitch_${i}`), 100);
  const breakShare = index("break_share"), minorShare = index("minor_share");

  return <section className="cluster-map-section"><h4>Across the track <small>— full coverage; each track has its own time axis</small></h4>
    <div className="cluster-map-chart-legend"><span data-kind="candidate">candidate</span><span data-kind="reference">references</span><span data-kind="band">library p25–p75</span><span data-kind="shade">candidate breaks</span></div>
    <div className="cluster-map-charts">
      <Chart title="Energy over time" aside={`breaks ${formatValue("share", point.values[breakShare])}`}
        note={<>Candidate breaks: {spans.length ? spans.map(([a, b]) => `${minutes(a)}–${minutes(b)}`).join(", ") : "no stretches below 75% of the peak longer than 8 s"}. References: {seeds.map((seed) => formatValue("share", seed.values[breakShare])).join(" / ")} of the time.</>}>
        <LineChart xMax={energyMax} yMin={0} yMax={1} shades={spans} series={[
          ...refCurves.map((c): Series => ({ kind: "reference", x: c.energy.map((_, i) => i * c.energy_hop), y: c.energy })),
          { kind: "candidate", x: curves.energy.map((_, i) => i * curves.energy_hop), y: curves.energy },
        ]} />
      </Chart>
      {loudAll.length ? <Chart title="Loudness, LUFS" aside={`LRA ${formatValue(unit("loudness_range"), point.values[index("loudness_range")])}`}>
        <LineChart xMax={loudMax} yMin={Math.floor(Math.min(...loudAll) / 3) * 3} yMax={Math.ceil(Math.max(...loudAll) / 3) * 3} yDigits={0} series={[
          ...refCurves.map((c): Series => ({ kind: "reference", x: c.loudness.map((_, i) => i * c.loudness_hop), y: c.loudness })),
          { kind: "candidate", x: curves.loudness.map((_, i) => i * curves.loudness_hop), y: curves.loudness },
        ]} />
      </Chart> : null}
      {tempoAll.length ? <Chart title="Tempo by beat, BPM" aside={point.bpm_confidence !== null && point.bpm_confidence < 0.45 ? `⚠ BPM unreliable (${point.bpm_confidence.toFixed(2)})` : `confidence ${point.bpm_confidence?.toFixed(2) ?? "—"}`}
        note={`Tempo weight in the total: ${response.facets.find((item) => item.key === "tempo")?.weight}; SONARA folds octaves into the library range.`}>
        <LineChart xMax={tempoMax} yMin={Math.floor(Math.min(...tempoAll) - 2)} yMax={Math.ceil(Math.max(...tempoAll) + 2)} yDigits={0} series={[
          ...refCurves.map((c): Series => ({ kind: "reference", x: c.tempo_times, y: c.tempo_values })),
          { kind: "candidate", x: curves.tempo_times, y: curves.tempo_values },
        ]} />
      </Chart> : null}
      <Chart title="Groove: where onsets fall within the beat, %" aside={`contribution ${percent(groove.share * 100, 1)}`} note="SONARA onsets against the beat grid; with a 23 ms frame, 1/16 notes are resolved and swing is not.">
        <ProfileChart labels={["beat", "2nd 1/16", "“and”", "4th 1/16"]} candidate={groove.candidate} references={groove.references} band={groove.band} digits={0} />
      </Chart>
      <Chart title="Chord mode over time" aside="row 1 is the candidate"
        note={<>Minor chords: candidate {formatValue("share", point.values[minorShare])}, references {seeds.map((seed) => formatValue("share", seed.values[minorShare])).join(" / ")}. Tonic from chroma: {point.tonic} {point.tonic_mode === "minor" ? "minor" : "major"}; SONARA key {point.key_camelot ?? "—"} (confidence {point.key_confidence?.toFixed(2) ?? "—"}).</>}>
        <svg viewBox={`0 0 320 ${tracks.length * 13 + 14}`} className="cluster-map-chart" aria-hidden="true">
          {tracks.map((item, row) => (item.curves?.mode_runs ?? []).map(([a, b, minor], i) => <rect key={`${row}-${i}`} x={a / durationMax * 320} y={row * 13}
            width={Math.max(0.5, (b - a) / durationMax * 320)} height={9} className="cluster-map-mode" data-minor={minor || undefined} data-reference={row > 0 || undefined} />))}
          <text x={0} y={tracks.length * 13 + 10} className="cluster-map-chart-tick">0:00</text>
          <text x={320} y={tracks.length * 13 + 10} textAnchor="end" className="cluster-map-chart-tick">{minutes(durationMax)}</text>
        </svg>
        <div className="cluster-map-chart-legend"><span data-kind="minor">minor</span><span data-kind="major">major</span></div>
      </Chart>
      <Chart title="Spectral contrast in 7 bands, dB" aside={`contribution ${percent(contrast.share * 100, 1)}`} note="Band 1 is the low end, band 7 the high end; averaged over the whole track.">
        <ProfileChart labels={["1", "2", "3", "4", "5", "6", "7"]} candidate={contrast.candidate} references={contrast.references} band={contrast.band} digits={0} />
      </Chart>
      <Chart title="Timbre: MFCC 1–12" aside={`contribution ${percent(mfcc.share * 100, 1)}`}>
        <ProfileChart labels={Array.from({ length: 12 }, (_, i) => String(i + 1))} candidate={mfcc.candidate} references={mfcc.references} band={mfcc.band} digits={0} />
      </Chart>
      <Chart title="Tonal profile from the tonic, %" aside={`contribution ${percent(intervals.share * 100, 1)}`} note="Chroma rotated to its own tonic: mode and degrees, independent of pitch.">
        <ProfileChart labels={["I", "♭II", "II", "♭III", "III", "IV", "♯IV", "V", "♭VI", "VI", "♭VII", "VII"]} candidate={intervals.candidate} references={intervals.references} band={intervals.band} digits={0} />
      </Chart>
      <Chart title="Pitch classes, %" aside={`contribution ${percent(pitch.share * 100, 1)}`}>
        <ProfileChart labels={["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]} candidate={pitch.candidate} references={pitch.references} band={pitch.band} digits={0} />
      </Chart>
      {bands ? bandLabels.map((label, band) => {
        const own = bands[point.track.track_id];
        const refs = seeds.map((seed) => bands[seed.track.track_id]).filter((row): row is ClusterMapBands => Boolean(row));
        if (!own) return null;
        const xMax = Math.max(...[own, ...refs].map((row) => row.bands[band].length * row.hop_seconds));
        return <Chart key={label} title={`Band: ${label}, dB`} aside="from audio, not in the distance">
          <LineChart xMax={xMax} yMin={-45} yMax={0} yDigits={0} series={[
            ...refs.map((row): Series => ({ kind: "reference", x: row.bands[band].map((_, i) => i * row.hop_seconds), y: row.bands[band] })),
            { kind: "candidate", x: own.bands[band].map((_, i) => i * own.hop_seconds), y: own.bands[band] },
          ]} />
        </Chart>;
      }) : null}
    </div>
    {bands ? <p className="cluster-map-note">The bands are calculated from audio (SONARA mel, 2 s windows, 0 dB is the loudest window of the track). They are not calibrated on the library and are not part of the distance.</p>
      : <p className="cluster-map-note">
        <button type="button" disabled={bandsState === "loading"} onClick={loadBands}>{bandsState === "loading" ? "Reading audio…" : "Show bands over time"}</button>{" "}
        {bandsState === "failed" ? "Audio is unavailable, so there are no bands." : "Reads the audio of the candidate and the references (read-only), takes a few seconds."}
      </p>}
  </section>;
}

function Reliability({ response, point, seeds }: { response: ClusterMapResponse; point: ClusterMapPoint; seeds: ClusterMapPoint[] }) {
  const notes: string[] = [];
  if (point.bpm_confidence !== null && point.bpm_confidence < 0.45) notes.push(`The candidate’s BPM is unreliable (confidence ${point.bpm_confidence.toFixed(2)}).`);
  const shaky = seeds.filter((seed) => seed.bpm_confidence !== null && seed.bpm_confidence < 0.45);
  if (shaky.length) notes.push(`BPM is unreliable for ${plural(shaky.length, "reference", "references")}: ${shaky.map((seed) => displayTrack(seed.track)).join(", ")}.`);
  const missing = response.descriptors.filter((_, j) => point.scores[j] === null).map((item) => item.label);
  if (missing.length) notes.push(`Not measured: ${missing.join(", ")}. The facet uses the remaining features.`);
  if (point.evidence.focus < DIFFUSE_FOCUS) notes.push(`The point’s angle is only indicative: the contribution is spread across facets (concentration ${point.evidence.focus.toFixed(2)}).`);
  if (point.key_confidence !== null && point.key_confidence < 0.5) notes.push(`SONARA is not confident about the key (${point.key_confidence.toFixed(2)}); mode relies on chroma and chords.`);
  return <section className="cluster-map-section"><h4>Reliability</h4>
    {notes.length ? notes.map((note) => <p key={note} className="cluster-map-coverage">{note}</p>) : <p className="cluster-map-note">No particular caveats.</p>}
  </section>;
}

// ------------------------------------------------------------------ output tab

function OutputPanel({ response, seeds, candidates, onSelect }: {
  response: ClusterMapResponse; seeds: ClusterMapPoint[]; candidates: ClusterMapPoint[]; onSelect: (id: number) => void;
}) {
  const { summary, facets, descriptors, reference } = response;
  const order = summary.preservation.map((item, index) => ({ ...item, index })).sort((a, b) => (a.median ?? 999) - (b.median ?? 999));
  const reading = (item: (typeof order)[number]): [string, string] => {
    if (item.median === null) return ["no data", ""];
    const pool = summary.pool_count > 0 ? summary.pool_preservation[item.index] : null;
    const kept = item.median <= 25 && (item.q ?? 1) < 0.01;
    // Close to the references, yet no closer than random picks from the
    // model's own pool: the pool pulls the output there, not the model's choice.
    if (kept && pool && pool.median !== null && (pool.q ?? 1) >= 0.05) return ["due to the model pool", "random"];
    if (kept) return item.median <= KEPT ? ["strongly kept", "kept"] : ["kept", "kept"];
    if ((item.p ?? 0) > 0.99) return ["farther than random", "differs"];
    return (item.q ?? 1) < 0.05 ? ["weakly kept", ""] : ["like a random track", "random"];
  };
  const outside = [...candidates].filter((point) => (point.evidence.percentile ?? 0) > KEPT)
    .sort((a, b) => (b.evidence.distance ?? 0) - (a.evidence.distance ?? 0));
  return <div className="cluster-map-output">
    <section className="cluster-map-section"><h4>Which properties the results keep <small>— median over {summary.candidate_count} {plural(summary.candidate_count, "candidate", "candidates")}; 50% is what a random track gives</small></h4>
      <div className="cluster-map-table-scroll"><table className="cluster-map-descriptor-table">
        <thead><tr><th>Facet</th><th>library closer (median)</th><th>q</th><th>pool closer</th><th>q</th><th>conclusion</th></tr></thead>
        <tbody>{order.map((item) => {
          const [label, kind] = reading(item);
          const pool = summary.pool_preservation[item.index];
          return <tr key={item.index}><td><FacetDot index={item.index} />{facets[item.index].label}</td>
            <td><div className="cluster-map-meter"><i style={{ width: `${item.median ?? 0}%`, background: `var(--cluster-f${item.index})` }} /><b /></div><small>{percent(item.median, 1)}</small></td>
            <td className="cluster-map-number">{qText(item.q)}</td>
            <td className="cluster-map-number">{summary.pool_count ? percent(pool?.median, 1) : "—"}</td>
            <td className="cluster-map-number">{summary.pool_count ? qText(pool?.q) : "—"}</td>
            <td><span className="cluster-map-reason" data-kind={kind || undefined}>{label}</span></td></tr>;
        })}</tbody>
      </table></div>
      <p className="cluster-map-note">A random sample would spread evenly over 0–100%. A small share means the results really are drawn to the references on this facet. q is the Benjamini–Hochberg correction across facets. Facets correlate (see “Method”): keeping timbre partly keeps spectrum too.</p>
      <p className="cluster-map-note">The model pool is {summary.pool_size.toLocaleString("en-US")} {plural(summary.pool_size, "track", "tracks")} with an embedding of this model and layer (references not counted){summary.pool_count && summary.pool_count < summary.pool_size ? `; the comparison uses a fixed sample of ${summary.pool_count.toLocaleString("en-US")}` : ""}. The library shows how close the candidates are; the pool shows whether the model chose them. “Due to the model pool” means the model’s set of tracks is itself drawn to the references, and a random track from it would land just as close.</p>
    </section>

    <section className="cluster-map-section"><h4>Does the model’s order hold a property further down <small>— top {summary.depth} of the same results</small></h4>
      <div className="cluster-map-table-scroll"><table>
        <thead><tr><th>ranks</th>{facets.map((item, index) => <th key={item.key} title={item.label}><FacetDot index={index} />{item.label.split(" ")[0]}</th>)}<th>Total</th></tr></thead>
        <tbody>{summary.gradient.map((bin) => <tr key={bin.first}><td className="cluster-map-cell-rank">{bin.first}–{bin.last}</td>
          {bin.facet_percentile.map((value, index) => <PercentCell key={index} value={value} />)}<PercentCell value={bin.percentile} /></tr>)}</tbody>
      </table></div>
      <p className="cluster-map-note">Link between model similarity and SONARA closeness in the top {summary.depth} (Spearman): total {signed(summary.rank_correlation)}; {summary.facet_rank_correlation.map((value, index) => `${facets[index].label.split(" ")[0]} ${signed(value)}`).join(", ")}. Near zero, the model’s order does not follow SONARA on this facet.</p>
    </section>

    <section className="cluster-map-section"><h4>Overall shift of the results <small>— where the candidates move away from the references together</small></h4>
      {summary.shifts.length ? <div className="cluster-map-table-scroll"><table className="cluster-map-descriptor-table">
        <thead><tr><th>Feature</th><th>references · candidate median</th><th>Δ</th><th>on one side</th><th>direction</th></tr></thead>
        <tbody>{summary.shifts.map((shift) => {
          const item = descriptors[shift.descriptor];
          const centre = reference.centre[shift.descriptor];
          return <tr key={item.key}><td><FacetDot index={item.facet} />{item.label}</td>
            <td><Strip candidate={centre === null ? null : centre + shift.median} references={seeds.map((seed) => seed.scores[shift.descriptor])} /></td>
            <td className="cluster-map-number">{signed(shift.median)}σ</td><td className="cluster-map-number">{percent(shift.same_side * 100)}</td>
            <td>{shift.median > 0 ? "higher" : "lower"}<small>{shift.toward_library ? "toward a typical library track" : "away from the library"}</small></td></tr>;
        })}</tbody>
      </table></div> : <p className="cluster-map-note">There is no consistent shift.</p>}
      <p className="cluster-map-note">Rule: |median Δ| ≥ 0.5σ and a sign test with p &lt; 0.01. “Toward a typical library track” means the candidates are simply less distinctive than the references (a random sample would shift the same way); “away from the library” means the model pulls the results in its own direction.</p>
    </section>

    <section className="cluster-map-section"><h4>Outliers <small>— candidates with more than {KEPT}% of the library closer to the references</small></h4>
      {outside.length ? <ul className="cluster-map-outliers">{outside.map((point) => {
        const [share, index] = point.evidence.facet_share.map((value, i) => [value, i] as const).sort((a, b) => b[0] - a[0])[0];
        return <li key={point.track.track_id}><button type="button" onClick={() => onSelect(point.track.track_id)}>
          <strong>#{point.rank} {displayTrack(point.track)}</strong>
          <span>{percent(point.evidence.percentile, 1)} of the library is closer · main cause: <FacetDot index={index} />{facets[index].label} {Math.round(share * 100)}%</span>
        </button></li>;
      })}</ul> : <p className="cluster-map-note">All candidates are within the {KEPT}% of library tracks closest to the references.</p>}
    </section>
  </div>;
}

// ------------------------------------------------------------------ method tab

function MethodPanel({ response }: { response: ClusterMapResponse }) {
  const { facets, descriptors, reference } = response;
  return <div className="cluster-map-output">
    <section className="cluster-map-section"><h4>How the map is calculated</h4>
      <ol className="cluster-map-method">
        <li><strong>Candidates</strong> are exactly the search results: the model and layer only decide which tracks are included and in what order. Their name and scores do not enter the SONARA calculation.</li>
        <li><strong>Features</strong> are only SONARA measurements of the whole track: Core and Timeline (beats, onsets, energy, loudness, chords, segments). Mood, Perceptual, Aggression and Vocalness are not read.</li>
        <li><strong>Scales</strong> come from a QuantileTransformer on a fixed sample of {response.background_count.toLocaleString("en-US")} of {response.library_count.toLocaleString("en-US")} library tracks: 1 = one library σ. The results take no part in fitting the scales and cannot confirm themselves.</li>
        <li><strong>Centre</strong> is the median of the references on each feature: with several references, one detection error in one of them does not drag it away.</li>
        <li><strong>Facet</strong> is the weighted mean of the squared Δ of its features; the weight is ∝ 1 / Σρ² of the correlations within the facet, so near-identical features share one vote. The facet is then divided by the value of a typical library track.</li>
        <li><strong>Total</strong> D = √(Σ W·facet² / ΣW); facet weights are set in advance and are the same for every model and layer: {facets.map((item) => `${item.label} ${item.weight}`).join(", ")}.</li>
        <li><strong>Explanation</strong> is the exact split of the same D² into feature contributions; the radius of a point is the same D. “Library closer” is the percentile of D within the library sample for the same references.</li>
        <li><strong>Angle</strong> comes from the facets’ contribution shares (RadViz) with fixed sectors. It is the only part of the map that is a convention.</li>
        <li><strong>Facet preservation</strong> is the median of the candidates’ percentiles against a uniform distribution, with a z-test of the mean and the Benjamini–Hochberg correction.</li>
        <li><strong>Model pool</strong> is a second background for the same percentiles: a fixed sample of tracks with an embedding of this model and layer, without the references. Scales, centre and distance still come from the library; the pool separates the model’s choice from the make-up of its pool.</li>
      </ol>
    </section>
    <section className="cluster-map-section"><h4>Facet structure in the library <small>— PCA, share of variance</small></h4>
      <div className="cluster-map-table-scroll"><table className="cluster-map-descriptor-table">
        <thead><tr><th>Facet</th><th>PC1</th><th>PC2</th><th>PC3</th></tr></thead>
        <tbody>{facets.map((item, index) => <tr key={item.key}><td><FacetDot index={index} />{item.label}</td>
          {[0, 1, 2].map((k) => <td key={k} className="cluster-map-number">{item.explained_variance[k] === undefined ? "—" : percent(item.explained_variance[k] * 100)}</td>)}</tr>)}</tbody>
      </table></div>
      <p className="cluster-map-note">Feature weights within facets: {descriptors.map((item) => `${item.label} ${Math.round(item.weight * 100)}%`).join(" · ")}.</p>
    </section>
    <section className="cluster-map-section"><h4>How independent the facets are <small>— correlation of facet distances across the library</small></h4>
      <div className="cluster-map-table-scroll"><table>
        <thead><tr><th />{facets.map((item, index) => <th key={item.key} title={item.label}><FacetDot index={index} />{item.label.split(" ")[0]}</th>)}</tr></thead>
        <tbody>{reference.facet_correlation.map((row, i) => <tr key={i}><td className="cluster-map-cell-name"><FacetDot index={i} />{facets[i].label}</td>
          {row.map((value, k) => <td key={k} className="cluster-map-cell" style={i === k ? undefined : { background: `color-mix(in srgb, var(--accent) ${Math.round(Math.max(0, value) * 80)}%, var(--surface-muted))` }}>{i === k ? "" : value.toFixed(2)}</td>)}</tr>)}</tbody>
      </table></div>
      <p className="cluster-map-note">At 0.5 and above, two facets largely measure the same thing. Harmony and pitch both rely on chroma.</p>
    </section>
    <section className="cluster-map-section"><h4>What the data cannot tell</h4>
      <ul className="cluster-map-method">
        <li><strong>Mood</strong> is not measured directly: there is only a reading of physical features, with caveats.</li>
        <li><strong>Tempo</strong>: SONARA folds BPM into the library range and makes octave errors; the weight is reduced and the centre is a median.</li>
        <li><strong>Bands over time</strong> are not stored in the database: their curves are read from audio on request and are not part of the distance; texture in the calculation is the mean contrast of 7 bands.</li>
        <li><strong>Groove</strong>: the frame grid is 23 ms, so 1/16 notes are resolved, microtiming and swing are not.</li>
        <li>SONARA <strong>chords</strong> are noisy, so mode also relies on chroma. <strong>Vocals</strong> are not assessed.</li>
      </ul>
    </section>
  </div>;
}
