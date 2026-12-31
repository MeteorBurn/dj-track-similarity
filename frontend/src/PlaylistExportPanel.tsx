import { useEffect, useState } from "react";
import { FolderOpen, Save, Tags, Trash2 } from "lucide-react";
import type { Track } from "./api";
import { helpText } from "./helpText";
import { playlistPage } from "./playlistView";
import { displayTrack } from "./trackDisplay";
import { rowIndexStyle, TrackPreviewButton } from "./TrackRows";

const playlistPageSize = 20;

export type SaveTarget = "collection" | "m3u" | "csv";

export const saveTargetLabels: Record<SaveTarget, string> = { collection: "Collection", m3u: "M3U", csv: "CSV" };

const saveTargetTitles: Record<SaveTarget, string> = {
  collection: "Save the set as a Rhythm Lab collection. A collection with this name gets the tracks added.",
  m3u: "Save an M3U playlist to the folder. A file with this name is replaced.",
  csv: "Save a CSV table to the folder. A file with this name is replaced."
};

export function PlaylistExportPanel({
  playlist,
  playlistName,
  onPlaylistNameChange,
  outputDir,
  onOutputDirChange,
  onChooseOutputFolder,
  busy,
  playingTrackId,
  pendingTrackId,
  setPreview,
  setMetadataTrack,
  removeFromPlaylist,
  saveTargets,
  onToggleSaveTarget,
  onSave
}: {
  playlist: Track[];
  playlistName: string;
  onPlaylistNameChange: (value: string) => void;
  outputDir: string;
  onOutputDirChange: (value: string) => void;
  onChooseOutputFolder: () => void;
  busy: boolean;
  playingTrackId: number | null;
  pendingTrackId: number | null;
  setPreview: (track: Track) => void;
  setMetadataTrack: (track: Track) => void;
  removeFromPlaylist: (trackId: number) => void;
  saveTargets: readonly SaveTarget[];
  onToggleSaveTarget: (target: SaveTarget) => void;
  onSave: () => void;
}) {
  const [playlistOffset, setPlaylistOffset] = useState(0);
  const savesFiles = saveTargets.some((target) => target !== "collection");
  const playlistPageState = playlistPage(playlist, playlistOffset, playlistPageSize);

  useEffect(() => {
    if (playlistPageState.offset !== playlistOffset) {
      setPlaylistOffset(playlistPageState.offset);
    }
  }, [playlistOffset, playlistPageState.offset]);

  return (
    <section className="playlist-export-section" aria-label="Set and export">
      {playlist.length > playlistPageSize ? (
        <div className="playlist-page-controls" aria-label="Set pagination">
          <span className="library-page-status">
            {playlistPageState.pageStart}–{playlistPageState.pageEnd} of {playlistPageState.total}
          </span>
          <button className="playlist-page-previous-button" title="Previous set page" disabled={!playlistPageState.canGoBack} onClick={() => setPlaylistOffset((current) => Math.max(0, current - playlistPageSize))} type="button">Prev</button>
          <button className="playlist-page-next-button" title="Next set page" disabled={!playlistPageState.canGoForward} onClick={() => setPlaylistOffset((current) => current + playlistPageSize)} type="button">Next</button>
        </div>
      ) : null}
      <div className="playlist-list" style={rowIndexStyle(playlistPageState.offset + playlistPageState.items.length)}>
        {playlist.length === 0 ? (
          <div className="empty-state">
            The set is empty
          </div>
        ) : (
          playlistPageState.items.map((track, index) => (
            <div className="playlist-row" key={track.track_id}>
              <span className="row-index">{playlistPageState.offset + index + 1}</span>
              <TrackPreviewButton className="playlist-preview-button" track={track} playingTrackId={playingTrackId}
                pendingTrackId={pendingTrackId} onPreview={setPreview} />
              <div className="track-title-cell">
                <strong title={displayTrack(track)}>{displayTrack(track)}</strong>
              </div>
              <button className="icon-button playlist-metadata-button" title="Tags and genres" aria-label={`Tags of ${displayTrack(track)}`} onClick={() => setMetadataTrack(track)} type="button"><Tags size={15} /></button>
              <button className="icon-button intent-remove playlist-remove-button" title="Remove from the set" aria-label={`Remove ${displayTrack(track)} from the set`} onClick={() => removeFromPlaylist(track.track_id)} type="button"><Trash2 size={15} /></button>
            </div>
          ))
        )}
      </div>
      <div className="playlist-save-block" role="group" aria-label="Save the set">
        <label className="playlist-save-field">
          <span>Name</span>
          <input name="playlist-name" value={playlistName} onChange={(event) => onPlaylistNameChange(event.target.value)} title={helpText.playlistName} />
        </label>
        <div className="playlist-save-field" role="group" aria-label="Save as">
          <span>Save as</span>
          <div className="playlist-save-targets">
            {(Object.keys(saveTargetLabels) as SaveTarget[]).map((target) => (
              <label className="stage-name" key={target} title={saveTargetTitles[target]}>
                <input
                  className="stage-checkbox"
                  name={`save-${target}`}
                  type="checkbox"
                  checked={saveTargets.includes(target)}
                  disabled={busy}
                  onChange={() => onToggleSaveTarget(target)}
                />
                <span className="stage-title">{saveTargetLabels[target]}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="playlist-save-field">
          <span>Folder for M3U and CSV</span>
          <div className="path-row output-row">
            <input name="export-output-dir" aria-label="Folder for M3U and CSV" value={outputDir} disabled={!savesFiles} onChange={(event) => onOutputDirChange(event.target.value)} placeholder="D:/Exports" title={helpText.outputDir} />
            <button className="icon-button folder-picker export-folder-picker-button" title="Choose the export folder" aria-label="Choose the export folder" disabled={busy || !savesFiles} onClick={onChooseOutputFolder} type="button">
              <FolderOpen size={17} />
            </button>
          </div>
        </div>
        <p className="playlist-save-note">Files with the same name are replaced; a collection with the same name gets the tracks added.</p>
        <button className="stage-start-button" title="Save the current set in the checked formats" disabled={busy || !playlist.length || !saveTargets.length} onClick={onSave} type="button">
          <Save size={18} />
          Save
        </button>
      </div>
    </section>
  );
}
