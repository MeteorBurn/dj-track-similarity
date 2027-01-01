import { AudioLines, Heart, LoaderCircle, Pause, Play, Repeat1, Search, SkipBack, SkipForward, Tags, Volume2 } from "lucide-react";
import type { CSSProperties, RefObject } from "react";
import { useEffect, useState } from "react";
import type { Track } from "./api";
import { readPreviewPosition, usePreviewTimeline } from "./previewPosition";
import { displayTrack, formatTrackFileInfo } from "./trackDisplay";
import type { PlaybackState } from "./useAudioPreview";
import type { PreviewTarget } from "./useSearchPlaylist";

const stateLabel: Record<PlaybackState, string> = {
  idle: "", loading: "Loading…", buffering: "Buffering…", playing: "Playing",
  paused: "Paused", ended: "Finished", error: "Playback error",
};

export function PlayerDock({
  preview, playbackState, audioRef, sourceKey, onToggle, onSeek, repeat, onToggleRepeat,
  onToggleLiked, onAddToPlaylist, onDetails, onSeed, isSeed, onPrevious, onNext
}: {
  preview: PreviewTarget | null;
  playbackState: PlaybackState;
  audioRef: RefObject<HTMLAudioElement | null>;
  sourceKey?: number;
  onToggle: (track: PreviewTarget) => void;
  onSeek: (track: PreviewTarget, seconds: number) => void;
  repeat: boolean;
  onToggleRepeat: () => void;
  onToggleLiked: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onDetails: (track: Track) => void;
  onSeed: (track: Track) => void;
  isSeed: boolean;
  /** Null when the playback queue has no track on that side. */
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
}) {
  const { slider, dragging, timeLabel } = usePreviewTimeline(preview, sourceKey, onSeek);
  const [volume, setVolume] = useState(1);
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [audioRef, sourceKey, volume]);
  const track = preview && "file_path" in preview ? preview as Track : null;
  const fileInfo = formatTrackFileInfo(track);
  const name = track ? displayTrack(track) : preview ? `Track ${preview.track_id}` : "Choose a track";
  const pending = playbackState === "loading" || playbackState === "buffering";
  const playing = playbackState === "playing";
  const playLabel = playing || pending ? "Pause" : "Play";

  useEffect(() => {
    if (!preview || dragging) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
        || (event.shiftKey && event.key !== "+")) return;
      const target = event.target as Element | null;
      if (target?.closest?.('input, textarea, select, [contenteditable], [role="textbox"], [role="slider"], [role="tab"]')
        || document.querySelector('[aria-modal="true"]')) return;

      if (event.key === " ") {
        if (target?.closest?.('button, a, summary, [role="button"]')) return;
        event.preventDefault();
        if (!event.repeat) onToggle(preview);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        if (event.repeat) return;
        const current = readPreviewPosition();
        if (current.trackId === preview.track_id) {
          onSeek(preview, current.currentTime + (event.key === "ArrowRight" ? 5 : -5));
        }
      } else if (track && (event.code === "KeyL" || event.key === "+")) {
        event.preventDefault();
        if (event.repeat) return;
        if (event.key === "+") onAddToPlaylist(track);
        else onToggleLiked(track);
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [preview, track, dragging, onToggle, onSeek, onAddToPlaylist, onToggleLiked]);

  return (
    <footer className="player-dock" aria-label="Player">
      <div className="player-artwork" aria-hidden="true"><AudioLines size={30} /></div>
      <div className="player-track-info">
        <strong title={track ? name : undefined} tabIndex={track ? 0 : undefined}>{name}</strong>
        <div className="player-detail">
          <span className="player-state" data-state={playbackState} role="status">{stateLabel[playbackState]}</span>
          {track && <span className="player-file" title={fileInfo.title}>{fileInfo.text}</span>}
        </div>
      </div>
      <button type="button" className="icon-button player-skip-button" disabled={!onPrevious} onClick={() => onPrevious?.()} title="Previous track" aria-label="Previous track">
        <SkipBack size={20} fill="currentColor" />
      </button>
      <button type="button" className="player-play" disabled={!preview} onClick={() => preview && onToggle(preview)}
        aria-label={playLabel} aria-busy={pending || undefined} aria-keyshortcuts="Space"
        title="Space: play or pause · ← and →: 5 s · L: like · +: add to set">
        {pending ? <LoaderCircle size={25} /> : playing ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" />}
      </button>
      <button type="button" className="icon-button player-skip-button" disabled={!onNext} onClick={() => onNext?.()} title="Next track" aria-label="Next track">
        <SkipForward size={20} fill="currentColor" />
      </button>
      <div className="player-timeline">
        <input {...slider} style={{ "--fill": Number(slider.value) / Number(slider.max) } as CSSProperties} name="player-position" aria-label="Playback position" />
        <span>{timeLabel}</span>
      </div>
      <button
        type="button"
        className={`icon-button player-repeat-button ${repeat ? "active" : ""}`}
        title={repeat ? "Turn off track repeat" : "Repeat track"}
        aria-label={repeat ? "Turn off track repeat" : "Repeat the current track"}
        aria-pressed={repeat}
        onClick={onToggleRepeat}
      >
        <Repeat1 size={21} />
      </button>
      <button
        type="button"
        className={`icon-button track-liked-button ${track?.liked ? "active" : ""}`}
        disabled={!track}
        title={track?.liked ? "Remove like (L)" : "Like (L)"}
        aria-keyshortcuts="L"
        aria-label={track?.liked ? "Remove the like from the current track" : "Like the current track"}
        aria-pressed={Boolean(track?.liked)}
        onClick={() => track && onToggleLiked(track)}
      >
        <Heart size={22} fill={track?.liked ? "currentColor" : "none"} />
      </button>
      <button
        type="button"
        className="icon-button track-metadata-button"
        disabled={!track}
        title="Tags and genres"
        aria-label="Tags and genres of the current track"
        onClick={() => track && onDetails(track)}
      >
        <Tags size={21} />
      </button>
      <button
        type="button"
        className={`icon-button track-seed-button ${isSeed ? "active" : ""}`}
        disabled={!track}
        title="Add to Seed"
        aria-label="Add the current track to Seed"
        onClick={() => track && onSeed(track)}
      >
        <Search size={21} />
      </button>
      <div className="player-bpm"><strong>{track?.sonara_bpm?.toFixed(2) ?? "—"}</strong><span>BPM</span></div>
      <div className="player-key"><strong data-key={track?.sonara_key_camelot || undefined}>{track?.sonara_key_camelot || "—"}</strong><span>KEY</span></div>
      <label className="player-volume"><Volume2 size={19} /><input style={{ "--fill": volume } as CSSProperties} name="player-volume" type="range" aria-label="Volume" min={0} max={1} step={0.01} value={volume} onChange={(event) => setVolume(Number(event.target.value))} /></label>
    </footer>
  );
}
