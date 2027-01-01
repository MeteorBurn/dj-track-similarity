"""Playlist export for typed library rows."""

from __future__ import annotations

import csv
import re
from collections.abc import Sequence
from pathlib import Path

from .library_models import ExportTrackRow


def export_tracks(
    name: str,
    tracks: Sequence[ExportTrackRow],
    output_dir: str | Path,
    format: str,
) -> Path:
    output_path = Path(output_dir)
    output_path.mkdir(parents=True, exist_ok=True)
    safe_name = _safe_filename(name)

    if format == "m3u":
        write = _write_m3u
    elif format == "csv":
        write = _write_csv
    else:
        raise ValueError("format must be 'm3u' or 'csv'")
    path = output_path / f"{safe_name}.{format}"
    number = 1
    while True:
        try:
            write(path, tracks)
            return path
        except FileExistsError:
            number += 1
            path = output_path / f"{safe_name} ({number}).{format}"


def _write_m3u(path: Path, tracks: Sequence[ExportTrackRow]) -> None:
    lines = ["#EXTM3U"]
    for track in tracks:
        lines.append(f"#EXTINF:-1,{track.display_name}")
        lines.append(track.file_path)
    with path.open("x", encoding="utf-8") as handle:
        handle.write("\n".join(lines))


def _write_csv(path: Path, tracks: Sequence[ExportTrackRow]) -> None:
    with path.open("x", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(
            [
                "artist",
                "title",
                "album",
                "tag_bpm",
                "tag_key",
                "sonara_bpm",
                "sonara_key",
                "file_path",
            ]
        )
        for track in tracks:
            writer.writerow(
                [
                    track.artist or "",
                    track.title or "",
                    track.album or "",
                    track.tag_bpm if track.tag_bpm is not None else "",
                    track.tag_key or "",
                    track.sonara_bpm
                    if track.sonara_bpm is not None
                    else "",
                    track.sonara_key or "",
                    track.file_path,
                ]
            )


def _safe_filename(value: str) -> str:
    safe = re.sub(r"[^\w.-]+", "_", value.strip())
    return safe.strip("_") or "playlist"
