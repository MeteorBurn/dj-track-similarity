"""The last built set and the by-ear answers, in one JSON file beside the library.

Entries are grouped by catalog UUID, so a new library under an old file name
never mixes with the answers given for the previous one.
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import threading
from typing import Any
import uuid

_WRITE_LOCK = threading.Lock()


class SavedSetError(RuntimeError):
    """The file cannot be read and was left untouched."""


def saved_set_path(library_path: str | Path) -> Path:
    path = Path(library_path)
    return path.with_name(f"{path.stem}.set-builder.json")


def read_saved(library_path: str | Path, catalog_uuid: str) -> dict[str, Any]:
    """Return ``{"set": ..., "marks": {"<first uuid>><second uuid>": {...}}}`` of one library."""

    return _entry(_read(saved_set_path(library_path)), catalog_uuid)


def save_last_set(library_path: str | Path, catalog_uuid: str, last_set: dict[str, Any]) -> None:
    with _WRITE_LOCK:
        path = saved_set_path(library_path)
        content = _read(path)
        _entry(content, catalog_uuid)["set"] = last_set
        _write(path, content)


def save_mark(
    library_path: str | Path, catalog_uuid: str, pair: str, answer: str | None, measures: dict[str, Any]
) -> None:
    """Store the answer with what the program measured at that moment; no answer removes the mark."""

    with _WRITE_LOCK:
        path = saved_set_path(library_path)
        content = _read(path)
        marks = _entry(content, catalog_uuid)["marks"]
        if answer is None:
            marks.pop(pair, None)
        else:
            marks[pair] = {
                "answer": answer,
                "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "measures": measures,
            }
        _write(path, content)


def _entry(content: dict[str, Any], catalog_uuid: str) -> dict[str, Any]:
    return content.setdefault(catalog_uuid, {"set": None, "marks": {}})


def _read(path: Path) -> dict[str, Any]:
    try:
        content = json.loads(path.read_text(encoding="utf-8"))
        if not all(isinstance(entry["marks"], dict) and "set" in entry for entry in content.values()):
            raise ValueError("unexpected layout")
    except FileNotFoundError:
        return {}
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise SavedSetError(f"The file with your sets and marks is damaged and was left untouched: {path}") from error
    return content


def _write(path: Path, content: dict[str, Any]) -> None:
    staged = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with staged.open("w", encoding="utf-8", newline="\n") as handle:
            json.dump(content, handle, ensure_ascii=False, indent=1)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(staged, path)
    except BaseException:
        staged.unlink(missing_ok=True)
        raise
