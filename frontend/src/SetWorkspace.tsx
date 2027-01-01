import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Track } from "./api";
import { GuideDialog } from "./dialogs";

type SetMessage =
  | { type: "ready" }
  | { type: "playing" }
  | { type: "playback"; id: number | null }
  | { type: "details"; track: Track }
  | { type: "like"; track: Track }
  | { type: "add"; tracks: Track[]; order: number[] }
  | { type: "remove"; ids: number[] };

/** Plays a track in the builder's own player; without `seconds` it toggles play and pause. */
export type SetPlayer = { play: (trackId: number, seconds?: number) => void };

/** The SET BUILDER view: the builder page in `public/set`, in a frame. It reads the library
 * from the server itself; the current set and the preview player stay here,
 * so the two sides only exchange these messages. The guide opens over any view and is rendered
 * here because sound started in it pauses the builder page. */
export function SetWorkspace({ ref, open, catalogUuid, playlist, guidePage, onGuideClose, onGuidePage, onOpen, onAdd, onRemove, onPlaying, onPlayback, onDetails, onToggleLiked }: {
  ref: Ref<SetPlayer>;
  open: boolean;
  catalogUuid: string | null;
  playlist: Track[];
  guidePage: string | null;
  onGuideClose: () => void;
  onGuidePage: (page: string) => void;
  onOpen: () => void;
  onAdd: (tracks: Track[]) => void;
  onRemove: (trackId: number) => void;
  onPlaying: () => void;
  onPlayback: (trackId: number | null) => void;
  onDetails: (track: Track) => void;
  onToggleLiked: (track: Track) => Promise<Track | null>;
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  // Loaded on the first visit and kept, so that a built set survives a look at another view.
  const [visited, setVisited] = useState(open);
  if (open && !visited) setVisited(true);

  const send = (message: object) => frameRef.current?.contentWindow?.postMessage({ source: "djts", ...message }, window.location.origin);
  useImperativeHandle(ref, () => ({ play: (id, seconds) => send({ type: "play", id, seconds }) }));
  const sendState = () => {
    send({ type: "playlist", ids: playlist.map((track) => track.track_id) });
    send({ type: open ? "shown" : "hidden" });
  };

  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow || event.data?.source !== "djts-set") return;
      const message = event.data as SetMessage;
      if (message.type === "ready") sendState();
      else if (message.type === "playing") onPlaying();
      else if (message.type === "playback") onPlayback(message.id);
      else if (message.type === "details") onDetails(message.track);
      else if (message.type === "like") void onToggleLiked(message.track).then((track) => track && send({ type: "liked", track }));
      else if (message.type === "remove") message.ids.forEach(onRemove);
      else if (message.type === "add") {
        const byId = new Map(message.tracks.map((track) => [track.track_id, track]));
        onAdd(message.order.flatMap((id) => byId.get(id) ?? []).filter((track) => track.catalog_uuid === catalogUuid));
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  });

  useEffect(sendState, [open, playlist, catalogUuid]);

  return (
    <>
      {visited && <iframe className="set-workspace" ref={frameRef} src="/set/index.html" aria-label="SET BUILDER" hidden={!open} />}
      {guidePage && (
        <GuideDialog
          page={guidePage}
          onPage={onGuidePage}
          onOpenSet={onOpen}
          onClose={onGuideClose}
          onPlaying={() => {
            onPlaying();
            send({ type: "hidden" }); // pauses the player of the builder page
          }}
        />
      )}
    </>
  );
}
