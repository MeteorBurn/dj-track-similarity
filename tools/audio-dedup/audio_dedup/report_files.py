from __future__ import annotations

import json
from pathlib import Path

from . import models as models_module
from . import xlsx_report as xlsx_report_module


def write_text_log(path: Path, payload: dict[str, object]) -> None:
    lines = [
        "audio_dedup report-only run",
        f"generated_at={payload['generated_at']}",
        f"database={payload.get('database_path') or ''}",
        f"search_mode={payload.get('search_mode', '')}",
        f"database_track_count={payload.get('database_track_count', payload['track_count'])}",
        f"scoped_track_count={payload.get('scoped_track_count', payload['track_count'])}",
        f"group_count={payload['group_count']}",
        "suspected_transcodes="
        + str(
            payload.get("spectral_analysis", {}).get("suspected_transcode_count", 0)
            if isinstance(payload.get("spectral_analysis"), dict)
            else 0
        ),
        "no files deleted; no databases mutated",
    ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _write_report_files(result: models_module.ReportResult) -> None:
    result.json_path.write_text(
        json.dumps(result.payload, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    xlsx_report_module.write_xlsx_report(result.xlsx_path, result.payload)
    write_text_log(result.log_path, result.payload)


def _unique_report_dir(path: Path) -> Path:
    if not path.exists():
        return path
    for index in range(1, 10_000):
        candidate = path.with_name(f"{path.name}_{index}")
        if not candidate.exists():
            return candidate
    raise RuntimeError(f"Unable to find unique report directory for {path}")
