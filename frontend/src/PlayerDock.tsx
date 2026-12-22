import { AudioLines, Heart, LoaderCircle, Pause, Play, Repeat1, Search, SkipBack, SkipForward, Tags, Volume2 } from "lucide-react";
import type { RefObject } from "react";
import { useEffect, useState } from "react";
import type { Track } from "./api";
import { readPreviewPosition, usePreviewTimeline } from "./previewPosition";
import { displayTrack, formatTrackFileInfo } from "./trackDisplay";
import { TrackPartsBar } from "./TrackPartsBar";
import type { PlaybackState } from "./useAudioPreview";
import type { PreviewTarget } from "./useSearchPlaylist";

const stateLabel: Record<PlaybackState, string> = {
  idle: "", loading: "Загрузка…", buffering: "Буферизация…", playing: "Играет",
  paused: "Пауза", ended: "Завершено", error: "Ошибка воспроизведения",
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
  const name = track ? displayTrack(track) : preview ? `Трек ${preview.track_id}` : "Выберите трек";
  const pending = playbackState === "loading" || playbackState === "buffering";
  const playing = playbackState === "playing";
  const playLabel = playing || pending ? "Приостановить" : "Воспроизвести";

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
    <footer className="player-dock" aria-label="Плеер">
      <div className="player-artwork" aria-hidden="true"><AudioLines size={30} /></div>
      <div className="player-track-info">
        <strong title={track ? name : undefined} tabIndex={track ? 0 : undefined}>{name}</strong>
        <div className="player-detail">
          <span className="player-state" data-state={playbackState} role="status">{stateLabel[playbackState]}</span>
          {track && <span className="player-file" title={fileInfo.title}>{fileInfo.text}</span>}
        </div>
      </div>
      <button type="button" className="icon-button player-skip-button" disabled={!onPrevious} onClick={() => onPrevious?.()} title="Предыдущий трек" aria-label="Предыдущий трек">
        <SkipBack size={20} fill="currentColor" />
      </button>
      <button type="button" className="player-play" disabled={!preview} onClick={() => preview && onToggle(preview)}
        aria-label={playLabel} aria-busy={pending || undefined} aria-keyshortcuts="Space"
        title="Пробел — воспроизведение или пауза · ← и → — 5 с · L — лайк · + — в сет">
        {pending ? <LoaderCircle size={25} /> : playing ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" />}
      </button>
      <button type="button" className="icon-button player-skip-button" disabled={!onNext} onClick={() => onNext?.()} title="Следующий трек" aria-label="Следующий трек">
        <SkipForward size={20} fill="currentColor" />
      </button>
      <div className="player-timeline">
        <div className="player-seek">
          <input {...slider} name="player-position" aria-label="Позиция воспроизведения" />
          <TrackPartsBar track={track} active={playing || pending} onSeek={(seconds) => preview && onSeek(preview, seconds)} />
        </div>
        <span>{timeLabel}</span>
      </div>
      <button
        type="button"
        className={`icon-button player-repeat-button ${repeat ? "active" : ""}`}
        title={repeat ? "Выключить повтор трека" : "Повторять трек"}
        aria-label={repeat ? "Выключить повтор трека" : "Повторять текущий трек"}
        aria-pressed={repeat}
        onClick={onToggleRepeat}
      >
        <Repeat1 size={21} />
      </button>
      <button
        type="button"
        className={`icon-button track-liked-button ${track?.liked ? "active" : ""}`}
        disabled={!track}
        title={track?.liked ? "Убрать лайк (L)" : "Лайкнуть (L)"}
        aria-keyshortcuts="L"
        aria-label={track?.liked ? "Убрать лайк с текущего трека" : "Лайкнуть текущий трек"}
        aria-pressed={Boolean(track?.liked)}
        onClick={() => track && onToggleLiked(track)}
      >
        <Heart size={22} fill={track?.liked ? "currentColor" : "none"} />
      </button>
      <button
        type="button"
        className="icon-button track-metadata-button"
        disabled={!track}
        title="Теги и жанры"
        aria-label="Теги и жанры текущего трека"
        onClick={() => track && onDetails(track)}
      >
        <Tags size={21} />
      </button>
      <button
        type="button"
        className={`icon-button track-seed-button ${isSeed ? "active" : ""}`}
        disabled={!track}
        title="Добавить в Seed"
        aria-label="Добавить текущий трек в Seed"
        onClick={() => track && onSeed(track)}
      >
        <Search size={21} />
      </button>
      <div className="player-bpm"><strong>{track?.sonara_bpm?.toFixed(2) ?? "—"}</strong><span>BPM</span></div>
      <div className="player-key"><strong>{track?.sonara_key_camelot || "—"}</strong><span>KEY</span></div>
      <label className="player-volume"><Volume2 size={19} /><input name="player-volume" type="range" aria-label="Громкость" min={0} max={1} step={0.01} value={volume} onChange={(event) => setVolume(Number(event.target.value))} /></label>
    </footer>
  );
}
