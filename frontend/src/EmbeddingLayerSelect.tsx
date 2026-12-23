import type { EmbeddingLayerState } from "./useEmbeddingLayers";

export function EmbeddingLayerSelect({ state, modelLabel }: { state: EmbeddingLayerState; modelLabel: string }) {
  const onlyDefaultStored = state.layers?.some(row => row.track_count > 0)
    && state.layers.every(row => row.layer === state.defaultLayer || row.track_count === 0);
  // A blend's option value is both of its layers, "13+12".
  const value = state.layer === null ? "" : state.blendLayer === null ? `${state.layer}` : `${state.layer}+${state.blendLayer}`;
  return <div className="embedding-layer-select">
    <label>{modelLabel} layer
      <select name="embedding-layer" title={state.note ?? undefined} value={value} disabled={state.loading || !state.layers} onChange={event => {
        const [layer, blendLayer] = event.target.value.split("+").map(Number);
        state.selectLayer(layer, blendLayer ?? null);
      }}>
        {state.layers?.map(row => (
          <option key={row.layer} value={row.layer} disabled={row.track_count === 0} title={[row.source, state.note].filter(Boolean).join("\n") || undefined}>
            L{row.layer}{row.label ? ` – ${row.label}` : ""}
          </option>
        ))}
        {state.blends.map(row => (
          <option key={`${row.layer}+${row.blend_layer}`} value={`${row.layer}+${row.blend_layer}`} disabled={row.track_count === 0}
            title={`Choose to search two layers at once. A track’s score is the average of its similarity in L${row.layer} and L${row.blend_layer}, so tracks close in both layers rank higher. Both layers must be in the database; no new data is written.`}>
            L{row.layer}+L{row.blend_layer} – average of two layers
          </option>
        ))}
      </select>
    </label>
    {onlyDefaultStored ? <small>Only L{state.defaultLayer} is stored. Analyzing again fills in the other layers.</small> : null}
    {state.error ? <small className="error" role="alert">{state.error}</small> : !state.loading && state.layers && state.trackCount === 0 ? <small>There are no stored embeddings for {state.label}.</small> : null}
  </div>;
}
