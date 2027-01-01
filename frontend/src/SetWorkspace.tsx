import { useEffect, useRef, useState } from "react";
import type { Track } from "./api";
import { GuideDialog } from "./dialogs";

type SetMessage =
  | { type: "ready" }
  | { type: "playing" }
  | { type: "guide" }
  | { type: "add"; tracks: Track[]; order: number[] }
  | { type: "remove"; ids: number[] };

/** The SET view: the builder page in `public/set`, in a frame. It reads the library
 * from the server itself; the current set and the preview player stay here,
 * so the two sides only exchange these messages. The guide opens over any view and is rendered
 * here because sound started in it pauses the builder page. */
export function SetWorkspace({ open, catalogUuid, playlist, guidePage, onGuide, onGuidePage, onOpen, onAdd, onRemove, onPlaying }: {
  open: boolean;
  catalogUuid: string | null;
  playlist: Track[];
  guidePage: string | null;
  onGuide: (page: string | null) => void;
  onGuidePage: (page: string) => void;
  onOpen: () => void;
  onAdd: (tracks: Track[]) => void;
  onRemove: (trackId: number) => void;
  onPlaying: () => void;
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  // Loaded on the first visit and kept, so that a built set survives a look at another view.
  const [visited, setVisited] = useState(open);
  if (open && !visited) setVisited(true);
  const guideAskedBySet = useRef(false);

  const send = (message: object) => frameRef.current?.contentWindow?.postMessage({ source: "djts", ...message }, window.location.origin);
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
      else if (message.type === "guide") {
        guideAskedBySet.current = true;
        onGuide("build.html");
      }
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
      {visited && <iframe className="set-workspace" ref={frameRef} src="/set/index.html" aria-label="SET" hidden={!open} />}
      {guidePage && (
        <GuideDialog
          page={guidePage}
          onPage={onGuidePage}
          onOpenSet={onOpen}
          onClose={() => {
            onGuide(null);
            if (guideAskedBySet.current) send({ type: "guide-closed" });
            guideAskedBySet.current = false;
          }}
          onPlaying={() => {
            onPlaying();
            send({ type: "hidden" }); // pauses the player of the builder page
          }}
        />
      )}
    </>
  );
}
