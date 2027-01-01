import { Heart, LoaderCircle, Minus, Pause, Play, Plus, Search, SearchCheck, Tags, ThumbsDown, ThumbsUp } from "lucide-react";
import type { CSSProperties } from "react";
import type { AudioDedupFile, Track } from "./api";
import { libraryTrackIdentityKey } from "./libraryLoading";
import { displayTrack, formatTrackFileInfo } from "./trackDisplay";
import type { PreviewTarget } from "./useSearchPlaylist";

type TrackActions = {
  playingTrackId: number | null;
  pendingTrackId: number | null;
  onSeed: (track: Track) => void;
  onToggleLiked?: (track: Track) => void;
  onTogglePlaylist: (track: Track) => void;
  onPreview: (track: Track) => void;
  onDetails: (track: Track) => void;
};

/** For the list around numbered rows: its last number sets one width for the whole number column. */
export const rowIndexStyle = (lastNumber: number) => ({ "--row-index-digits": String(lastNumber).length }) as CSSProperties;

export function TrackPreviewButton<T extends Track | AudioDedupFile | PreviewTarget>({
  track, playingTrackId, pendingTrackId, onPreview, className, size = 15, disabledReason
}: Pick<TrackActions, "playingTrackId" | "pendingTrackId"> & {
  track: T | null;
  onPreview: (track: T) => void;
  className: string;
  size?: number;
  disabledReason?: string;
}) {
  const playing = playingTrackId === track?.track_id;
  const pending = pendingTrackId === track?.track_id;
  const Icon = pending ? LoaderCircle : playing ? Pause : Play;
  const action = playing || pending ? "Pause" : "Play";
  const name = track && "file_path" in track ? displayTrack(track)
    : track && "file_name" in track ? track.file_name : null;
  const label = disabledReason || (name ? `${action} · ${name}` : action);
  return (
    <button className={`icon-button ${className}`} type="button" title={label} aria-label={label}
      disabled={!track || Boolean(disabledReason)} data-playing={playing || undefined}
      aria-busy={pending || undefined} onClick={(event) => { event.stopPropagation(); if (track) onPreview(track); }}>
      <Icon size={size} />
    </button>
  );
}

export function TrackList({
  tracks,
  startIndex = 0,
  seedSet,
  playlistSet,
  playingTrackId,
  pendingTrackId,
  previewTrackId,
  onSeed,
  onToggleLiked,
  onTogglePlaylist,
  onPreview,
  onDetails
}: TrackActions & {
  tracks: Track[];
  startIndex?: number;
  seedSet: Set<number>;
  playlistSet: Set<number>;
  previewTrackId: number | null;
}) {
  return (
    <div className="track-list" style={rowIndexStyle(startIndex + tracks.length)}>
      {tracks.map((track, index) => {
        const trackPreviewActive = playingTrackId === track.track_id;
        const trackPreviewSelected = previewTrackId === track.track_id;
        const isSeed = seedSet.has(track.track_id);
        const seedLabel = isSeed ? "Already a search seed" : "Use as a search seed";
        const fileInfo = formatTrackFileInfo(track);
        return (
          <div
            aria-current={trackPreviewActive ? "true" : undefined}
            className={`track-row ${trackPreviewActive ? "is-playing" : ""} ${trackPreviewSelected ? "has-playback" : ""}`}
            key={libraryTrackIdentityKey(track)}
          >
            <span className="row-index">{startIndex + index + 1}</span>
            <TrackPreviewButton className="track-preview-button" track={track} playingTrackId={playingTrackId}
              pendingTrackId={pendingTrackId} onPreview={onPreview} />
            <div className="track-title-cell">
              <strong title={displayTrack(track)}>{displayTrack(track)}</strong>
              <span className="library-track-meta" title={fileInfo.title}>{fileInfo.text}</span>
            </div>
            <span className="library-track-duration">{track.audio_duration_seconds != null ? formatPlaybackTime(track.audio_duration_seconds) : "—"}</span>
            <span className="library-track-bpm">{track.sonara_bpm?.toFixed(2) ?? "—"}</span>
            <span className="library-track-key" data-key={track.sonara_key_camelot || undefined}>{track.sonara_key_camelot || "—"}</span>
            {onToggleLiked && (
              <button
                className={`icon-button track-liked-button ${track.liked ? "active intent-liked" : ""}`}
              title={track.liked ? "Remove like" : "Like"}
                aria-label={track.liked ? `Remove the like from ${displayTrack(track)}` : `Like ${displayTrack(track)}`}
                aria-pressed={track.liked}
                onClick={() => onToggleLiked(track)}
                type="button"
              >
                <Heart size={15} fill={track.liked ? "currentColor" : "none"} />
              </button>
            )}
            <button className="icon-button track-metadata-button" title="Tags and genres" aria-label={`Tags of ${displayTrack(track)}`} onClick={() => onDetails(track)} type="button"><Tags size={15} /></button>
            <button
              className={`icon-button track-seed-button ${isSeed ? "active" : ""}`}
              title={seedLabel}
              aria-label={`${seedLabel} · ${displayTrack(track)}`}
              onClick={() => onSeed(track)}
              type="button"
            >
              {isSeed ? <SearchCheck size={15} /> : <Search size={15} />}
            </button>
            <button
              className={`icon-button track-playlist-toggle-button ${playlistSet.has(track.track_id) ? "intent-remove active" : "intent-add"}`}
              title={playlistSet.has(track.track_id) ? "Remove from the set" : "Add to the set"}
              aria-label={playlistSet.has(track.track_id) ? `Remove ${displayTrack(track)} from the set` : `Add ${displayTrack(track)} to the set`}
              onClick={() => onTogglePlaylist(track)}
              type="button"
            >
              {playlistSet.has(track.track_id) ? <Minus size={15} /> : <Plus size={15} />}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function formatPlaybackTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const rounded = Math.floor(seconds);
  const minutes = Math.floor(rounded / 60);
  return `${minutes}:${String(rounded % 60).padStart(2, "0")}`;
}

export function ResultRow({
  track,
  score,
  scoreBreakdown,
  reason,
  sonaraGroups,
  classifierScores,
  transition,
  playingTrackId,
  pendingTrackId,
  isSeed,
  inPlaylist,
  onSeed,
  onToggleLiked,
  onTogglePlaylist,
  onPreview,
  onDetails,
  rowIndex,
  selected = false,
  onSelect,
  selectTitle,
  feedbackVerdict = null,
  onFeedback
}: TrackActions & {
  track: Track;
  score: number;
  scoreBreakdown?: Record<string, number> | null;
  reason?: string;
  sonaraGroups?: Record<string, number>;
  classifierScores?: Record<string, number>;
  transition?: {
    from_track_id?: number | null;
    bpm_delta?: number | null;
    key_relation?: string;
    confidence: number;
  };
  isSeed: boolean;
  inPlaylist: boolean;
  selected?: boolean;
  onSelect?: (track: Track) => void;
  selectTitle?: string;
  rowIndex?: number;
  /** +1 relevant / -1 irrelevant verdict stored for the active preset bank. */
  feedbackVerdict?: 1 | -1 | null;
  onFeedback?: (track: Track, verdict: 1 | -1) => void;
}) {
  const breakdownTitle = scoreBreakdownTitle(scoreBreakdown, sonaraGroups, classifierScores, transition);
  const contrast = contrastParts(scoreBreakdown);
  const seedLabel = isSeed ? "Already a search seed" : "Use as a search seed";
  const selectableClass = onSelect ? "selectable" : "";
  const selectedClass = selected ? "selected" : "";
  return (
    <div
      className={`result-row ${rowIndex != null ? "has-row-index" : ""} ${onFeedback ? "has-feedback" : ""} ${selectableClass} ${selectedClass}`}
      title={selectTitle}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={onSelect ? () => onSelect(track) : undefined}
      onKeyDown={onSelect ? (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(track);
        }
      } : undefined}
    >
      {rowIndex != null ? <span className="row-index">{rowIndex}</span> : null}
      <TrackPreviewButton className="result-preview-button" track={track} playingTrackId={playingTrackId}
        pendingTrackId={pendingTrackId} onPreview={onPreview} />
      <div className="track-title-cell">
        <strong title={displayTrack(track)}>{displayTrack(track)}</strong>
        {reason ? (
          <span className="result-reason-chip" title={breakdownTitle}>{reason.replaceAll("_", " ")}</span>
        ) : null}
      </div>
      <meter min={0} max={1} value={Math.max(0, Math.min(1, score))} title={breakdownTitle} />
      <span className="similarity-score" title={breakdownTitle}>
        {score.toFixed(3)}
        {contrast ? (
          <span className="similarity-contrast">
            <span
              className="contrast-positive"
              title="Match with the positive prompt bank"
            >
              {contrast.positive.toFixed(2)}
            </span>
            <span
              className="contrast-negative"
              title="Match with the nearest negative. Subtracted from the positive with the weight shown in the Negative field."
            >
              {contrast.negative.toFixed(2)}
            </span>
          </span>
        ) : null}
      </span>
      {onFeedback && (
        <>
          <button
            className={`icon-button result-feedback-button intent-relevant ${feedbackVerdict === 1 ? "active" : ""}`}
            title="On point: the track matches the chosen presets. The verdict is saved to the database and feeds the preset tuner; click again to clear it."
            aria-label={`Mark ${displayTrack(track)} as matching the presets`}
            aria-pressed={feedbackVerdict === 1}
            onClick={(event) => { event.stopPropagation(); onFeedback(track, 1); }}
            type="button"
          >
            <ThumbsUp size={14} />
          </button>
          <button
            className={`icon-button result-feedback-button intent-irrelevant ${feedbackVerdict === -1 ? "active" : ""}`}
            title="Off target: the track does not match the chosen presets. The verdict is saved to the database and feeds the preset tuner; click again to clear it."
            aria-label={`Mark ${displayTrack(track)} as not matching the presets`}
            aria-pressed={feedbackVerdict === -1}
            onClick={(event) => { event.stopPropagation(); onFeedback(track, -1); }}
            type="button"
          >
            <ThumbsDown size={14} />
          </button>
        </>
      )}
      {onToggleLiked && (
        <button
          className={`icon-button track-liked-button ${track.liked ? "active intent-liked" : ""}`}
          title={track.liked ? "Remove like" : "Like"}
          aria-label={track.liked ? `Remove the like from ${displayTrack(track)}` : `Like ${displayTrack(track)}`}
          aria-pressed={track.liked}
          onClick={(event) => { event.stopPropagation(); onToggleLiked(track); }}
          type="button"
        >
          <Heart size={15} fill={track.liked ? "currentColor" : "none"} />
        </button>
      )}
      <button className="icon-button result-metadata-button" title="Tags and genres" aria-label={`Tags of ${displayTrack(track)}`} onClick={(event) => { event.stopPropagation(); onDetails(track); }} type="button"><Tags size={15} /></button>
      <button
        className={`icon-button result-seed-button ${isSeed ? "active" : ""}`}
        title={seedLabel}
        aria-label={`${seedLabel} · ${displayTrack(track)}`}
        onClick={(event) => { event.stopPropagation(); onSeed(track); }}
        type="button"
      >
        {isSeed ? <SearchCheck size={15} /> : <Search size={15} />}
      </button>
      <button
        className={`icon-button result-playlist-toggle-button ${inPlaylist ? "intent-remove active" : "intent-add"}`}
        title={inPlaylist ? "Remove from the set" : "Add to the set"}
        aria-label={inPlaylist ? `Remove ${displayTrack(track)} from the set` : `Add ${displayTrack(track)} to the set`}
        onClick={(event) => { event.stopPropagation(); onTogglePlaylist(track); }}
        type="button"
      >
        {inPlaylist ? <Minus size={15} /> : <Plus size={15} />}
      </button>
    </div>
  );
}

/** The positive and negative halves of a contrast search, when the row has them.
 *
 * Only text search with a negative bank produces these keys, so every other
 * result surface keeps its single score and its unchanged row layout.
 */
function contrastParts(scoreBreakdown?: Record<string, number> | null) {
  if (!scoreBreakdown) return null;
  const positive = scoreBreakdown.positive;
  const negative = scoreBreakdown.negative;
  if (!Number.isFinite(positive) || !Number.isFinite(negative)) return null;
  return { positive, negative };
}

function scoreBreakdownTitle(
  scoreBreakdown?: Record<string, number> | null,
  sonaraGroups?: Record<string, number>,
  classifierScores?: Record<string, number>,
  transition?: { from_track_id?: number | null; bpm_delta?: number | null; key_relation?: string; confidence: number }
) {
  const lines: string[] = [];
  if (scoreBreakdown && Object.keys(scoreBreakdown).length) {
    lines.push(...Object.entries(scoreBreakdown)
    .map(([key, value]) => `${key.replaceAll("_", " ")}: ${value.toFixed(3)}`)
    );
  }
  if (sonaraGroups && Object.keys(sonaraGroups).length) {
    lines.push(...Object.entries(sonaraGroups)
      .map(([key, value]) => `sonara ${key.replaceAll("_", " ")}: ${value.toFixed(3)}`)
    );
  }
  if (classifierScores && Object.keys(classifierScores).length) {
    lines.push(...Object.entries(classifierScores)
      .map(([key, value]) => `classifier ${key.replaceAll("_", " ")}: ${value.toFixed(3)}`)
    );
  }
  if (transition) {
    lines.push(`transition: ${transition.confidence.toFixed(3)}`);
    if (transition.key_relation) lines.push(`key: ${transition.key_relation}`);
    if (transition.bpm_delta != null) lines.push(`bpm delta: ${transition.bpm_delta.toFixed(2)}`);
  }
  return lines.length ? lines.join("\n") : "Similarity score";
}
