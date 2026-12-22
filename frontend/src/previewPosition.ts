import { useState, useSyncExternalStore, type InputHTMLAttributes } from "react";
import type { PreviewTarget } from "./useSearchPlaylist";

export type PreviewPosition = {
  trackId: number | null;
  currentTime: number;
  duration: number;
};

export const emptyPreviewPosition: PreviewPosition = {
  trackId: null,
  currentTime: 0,
  duration: 0
};

/**
 * Playback position lives outside React state on purpose.
 *
 * The `timeupdate` event fires several times per second while a preview plays.
 * Holding the position in `App` state made every tick re-render the whole tree,
 * including every visible library, search and playlist row, even though the
 * only consumer is the seek control of the track being previewed. Keeping it in
 * a subscribable store lets that one control re-render on its own.
 */
let current: PreviewPosition = emptyPreviewPosition;
const listeners = new Set<() => void>();

export function readPreviewPosition(): PreviewPosition {
  return current;
}

export function writePreviewPosition(next: PreviewPosition) {
  if (
    next.trackId === current.trackId
    && next.currentTime === current.currentTime
    && next.duration === current.duration
  ) {
    return;
  }
  current = next;
  for (const listener of listeners) listener();
}

export function subscribePreviewPosition(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePreviewPosition(): PreviewPosition {
  return useSyncExternalStore(
    subscribePreviewPosition,
    readPreviewPosition,
    readPreviewPosition
  );
}

/** Resolve the position a single track's seek control should display. */
export function usePreviewTimeline(
  preview: PreviewTarget | null,
  sourceKey: number | undefined,
  onSeek: (track: PreviewTarget, seconds: number) => void,
) {
  const position = usePreviewPosition();
  const { currentTime, duration } = position.trackId === preview?.track_id ? position : emptyPreviewPosition;
  const [drag, setDrag] = useState<{
    pointerId: number;
    sourceKey: number | undefined;
    seconds: number | null;
  } | null>(null);
  const displayTime = drag && drag.sourceKey === sourceKey ? drag.seconds ?? currentTime : currentTime;
  const slider: InputHTMLAttributes<HTMLInputElement> = {
    type: "range", min: 0, max: duration || 1, step: 0.1,
    value: duration > 0 ? displayTime : 0,
    disabled: !preview || !duration,
    onPointerDown(event) {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ pointerId: event.pointerId, sourceKey, seconds: null });
    },
    onChange(event) {
      const seconds = event.currentTarget.valueAsNumber;
      // Keyboard changes seek immediately. A drag only moves the local playhead.
      if (drag) setDrag({ ...drag, seconds });
      else if (preview) onSeek(preview, seconds);
    },
    onPointerUp(event) {
      if (drag?.pointerId !== event.pointerId) return;
      setDrag(null);
      if (preview && drag.sourceKey === sourceKey && drag.seconds !== null) onSeek(preview, drag.seconds);
    },
    onPointerCancel: () => setDrag(null),
    onLostPointerCapture: () => setDrag(null),
  };
  return { slider, dragging: drag !== null, timeLabel: `${time(displayTime)} / ${duration > 0 ? time(duration) : "—"}` };
}

export const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
