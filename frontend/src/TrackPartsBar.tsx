import { useEffect, useState } from "react";
import type { SonaraStructureResponse, TrackIdentity } from "./api";
import { api } from "./apiClient";
import { time } from "./previewPosition";

// SONARA's own guide: on electronic music a change from 0.3 up is usually heard.
const STRONG_BOUNDARY = 0.3;

/** Parts of the loaded track under the seek slider; a click plays from the start of a part. */
export function TrackPartsBar({ track, active, onSeek }: {
  track: TrackIdentity | null;
  /** Playing or about to: a track still without parts asks again when this changes, in case SONARA finished meanwhile. */
  active: boolean;
  onSeek: (seconds: number) => void;
}) {
  const [structure, setStructure] = useState<SonaraStructureResponse | null>(null);
  const { catalog_uuid, track_uuid, track_id } = track ?? {};
  const loaded = structure !== null && structure.track_uuid === track_uuid;
  useEffect(() => setStructure(null), [catalog_uuid, track_uuid, track_id]);
  useEffect(() => {
    if (loaded || catalog_uuid === undefined || track_uuid === undefined || track_id === undefined) return;
    const controller = new AbortController();
    // The bar is a hint: without it (no SONARA analysis, a failed request) the player works as before.
    api.sonaraStructure({ catalog_uuid, track_uuid, track_id }, controller.signal).then(
      (response) => { if (!controller.signal.aborted) setStructure(response); },
      () => undefined,
    );
    return () => controller.abort();
  }, [catalog_uuid, track_uuid, track_id, active, loaded]);

  // Hidden from assistive technology and the keyboard: the slider above seeks to any position.
  if (!loaded) return <div className="player-parts" aria-hidden="true" />;
  const { segments, intro_end_s, outro_start_s } = structure;
  const duration = segments[segments.length - 1].end_s;
  return (
    <div className="player-parts" aria-hidden="true">
      {segments.map(({ start_s, end_s, strength }, index) => {
        const edge = intro_end_s !== null && start_s < intro_end_s ? "вступление (примерно)"
          : outro_start_s !== null && start_s >= outro_start_s ? "концовка (примерно)" : null;
        const boundary = index === 0 ? null : (strength ?? 0) >= STRONG_BOUNDARY ? "strong" : "weak";
        return (
          <div
            key={start_s}
            data-edge={edge ? "" : undefined}
            data-boundary={boundary ?? undefined}
            style={{ width: `${(end_s - start_s) / duration * 100}%` }}
            title={[
              `${time(start_s)}–${time(end_s)}`, edge,
              boundary && (boundary === "strong" ? "сильная граница" : "слабая граница"),
            ].filter(Boolean).join(" · ")}
            onClick={() => onSeek(start_s)}
          />
        );
      })}
    </div>
  );
}
