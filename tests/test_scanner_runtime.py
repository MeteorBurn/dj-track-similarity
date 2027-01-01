from __future__ import annotations

import ctypes
import json
import os
import re
import wave
from pathlib import Path

import dj_track_similarity.scan_jobs as scan_jobs_module
import dj_track_similarity.scanner as scanner_module
import pytest
from mutagen.id3 import TALB, TBPM, TCON, TIT2, TKEY, TPE1
from mutagen.wave import WAVE

from dj_track_similarity.database import LibraryDatabase
from dj_track_similarity.db.tracks import ordinal_path_key
from dj_track_similarity.scan_jobs import ScanJobManager
from dj_track_similarity.scanner import scan_library


_TIMESTAMP_PATTERN = re.compile(
    r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z"
)


def _make_wav(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(44_100)
        handle.writeframes(b"\x00\x00" * 441)


def test_iter_audio_files_skips_an_unreadable_subdirectory(
    monkeypatch,
    tmp_path: Path,
) -> None:
    music_root = tmp_path / "music"
    visible = music_root / "visible.wav"
    hidden = music_root / "blocked" / "hidden.wav"
    _make_wav(visible)
    _make_wav(hidden)
    database = LibraryDatabase(tmp_path / "library.sqlite")
    manager = ScanJobManager(database)
    assert manager.run_sync(music_root).added == 2
    original_scandir = os.scandir

    def guarded_scandir(path):
        if Path(path).name == "blocked":
            raise OSError("access denied")
        return original_scandir(path)

    monkeypatch.setattr(scanner_module.os, "scandir", guarded_scandir)

    assert list(scanner_module.iter_audio_files(music_root)) == [
        visible.resolve(),
    ]
    # What the walk could not see is unknown, not deleted.
    status = manager.run_sync(music_root)
    assert status.state == "completed"
    assert [event.level for event in status.events].count("warn") == 1
    assert len(database.list_track_paths()) == 2
    scan_library(database, music_root)
    assert len(database.list_track_paths()) == 2


def _make_tagged_wav(
    path: Path,
    *,
    artist: str,
    title: str,
    album: str,
    bpm: float,
    key: str,
    genre: str,
) -> None:
    _make_wav(path)
    audio = WAVE(path)
    audio.add_tags()
    assert audio.tags is not None
    audio.tags.add(TPE1(encoding=3, text=[artist]))
    audio.tags.add(TIT2(encoding=3, text=[title]))
    audio.tags.add(TALB(encoding=3, text=[album]))
    audio.tags.add(TBPM(encoding=3, text=[str(bpm)]))
    audio.tags.add(TKEY(encoding=3, text=[key]))
    audio.tags.add(TCON(encoding=3, text=[genre]))
    audio.save()


def test_scan_library_uses_canonical_absolute_path_and_marks_missing(
    tmp_path: Path,
    monkeypatch,
) -> None:
    music_root = tmp_path / "Music"
    audio_path = music_root / "Straße Track.wav"
    _make_wav(audio_path)
    database = LibraryDatabase(tmp_path / "library.sqlite")

    monkeypatch.chdir(tmp_path)
    first = scan_library(database, Path("Music"))
    second = scan_library(database, music_root / ".")

    assert first.added == 1
    assert second.unchanged == 1
    with database.connect() as connection:
        row = connection.execute(
            """
            SELECT
                file_path,
                file_size_bytes,
                file_modified_ns,
                last_scanned_at,
                missing_since
            FROM tracks
            """
        ).fetchone()
        assert connection.execute(
            "SELECT COUNT(*) FROM tags"
        ).fetchone()[0] == 1
        assert connection.execute(
            "SELECT COUNT(*) FROM track_search_fts"
        ).fetchone()[0] == 1
    assert row["file_path"] == audio_path.resolve().as_posix()
    assert Path(row["file_path"]).is_absolute()
    assert int(row["file_size_bytes"]) == audio_path.stat().st_size
    assert int(row["file_modified_ns"]) == audio_path.stat().st_mtime_ns
    assert _TIMESTAMP_PATTERN.fullmatch(str(row["last_scanned_at"]))
    assert row["missing_since"] is None

    audio_path.unlink()
    missing_scan = scan_library(database, music_root)
    assert missing_scan == type(missing_scan)()
    with database.connect() as connection:
        missing_since = connection.execute(
            "SELECT missing_since FROM tracks"
        ).fetchone()[0]
    assert _TIMESTAMP_PATTERN.fullmatch(str(missing_since))


def test_scan_library_reads_typed_file_tags_through_runtime_repository(
    tmp_path: Path,
) -> None:
    music_root = tmp_path / "tagged"
    audio_path = music_root / "typed-track.wav"
    _make_tagged_wav(
        audio_path,
        artist="Runtime Artist",
        title="Runtime Title",
        album="Runtime Album",
        bpm=132.0,
        key="5A",
        genre="Melodic Techno",
    )
    database = LibraryDatabase(tmp_path / "library.sqlite")

    result = scan_library(database, music_root)

    assert result.added == 1
    assert result.updated == 0
    assert result.unchanged == 0
    with database.connect() as connection:
        row = connection.execute(
            """
            SELECT
                ft.title,
                ft.artist,
                ft.album,
                ft.tag_bpm,
                ft.tag_key,
                ft.genres_json
            FROM tracks AS t
            JOIN tags AS ft ON ft.track_id = t.track_id
            """
        ).fetchone()
    assert row["title"] == "Runtime Title"
    assert row["artist"] == "Runtime Artist"
    assert row["album"] == "Runtime Album"
    assert float(row["tag_bpm"]) == 132.0
    assert row["tag_key"] == "5A"
    assert json.loads(row["genres_json"]) == ["Melodic Techno"]


def test_scan_library_content_change_updates_file_facts_without_replacing_identity(
    tmp_path: Path,
) -> None:
    music_root = tmp_path / "changed"
    audio_path = music_root / "evolving.wav"
    _make_wav(audio_path)
    database = LibraryDatabase(tmp_path / "library.sqlite")

    assert scan_library(database, music_root).added == 1
    with database.connect() as connection:
        before = connection.execute(
            """
            SELECT track_id, track_uuid, file_size_bytes, file_modified_ns
            FROM tracks
            """
        ).fetchone()

    with audio_path.open("ab") as stream:
        stream.write(b"\x00" * 16)

    changed = scan_library(database, music_root)
    with database.connect() as connection:
        after = connection.execute(
            """
            SELECT track_id, track_uuid, file_size_bytes, file_modified_ns
            FROM tracks
            """
        ).fetchone()

    assert changed.updated == 1
    assert changed.added == 0
    assert changed.unchanged == 0
    assert int(after["track_id"]) == int(before["track_id"])
    assert after["track_uuid"] == before["track_uuid"]
    assert int(after["file_size_bytes"]) == audio_path.stat().st_size
    assert int(after["file_modified_ns"]) == audio_path.stat().st_mtime_ns


def test_scan_audio_file_retries_until_metadata_and_file_facts_are_stable(
    tmp_path: Path,
    monkeypatch,
) -> None:
    audio_path = tmp_path / "stable-retry.wav"
    audio_path.write_bytes(b"version-a")
    database = LibraryDatabase(tmp_path / "library.sqlite")
    calls = 0

    def racing_reader(path: Path) -> dict[str, object]:
        nonlocal calls
        calls += 1
        if calls == 1:
            path.write_bytes(b"version-b-with-different-size")
            return {"title": "Stale Version A"}
        return {"title": "Stable Version B"}

    monkeypatch.setattr(scanner_module, "read_audio_metadata", racing_reader)

    mutation = scanner_module.scan_audio_file(database, audio_path)

    assert mutation.action == "added"
    assert calls == 2
    final_stat = audio_path.stat()
    with database.connect() as connection:
        row = connection.execute(
            """
            SELECT t.file_size_bytes, t.file_modified_ns, ft.title
            FROM tracks AS t
            JOIN tags AS ft ON ft.track_id = t.track_id
            """
        ).fetchone()
    assert int(row["file_size_bytes"]) == final_stat.st_size
    assert int(row["file_modified_ns"]) == final_stat.st_mtime_ns
    assert row["title"] == "Stable Version B"


def test_scan_audio_file_never_persists_mixed_metadata_after_bounded_churn(
    tmp_path: Path,
    monkeypatch,
) -> None:
    audio_path = tmp_path / "unstable.wav"
    audio_path.write_bytes(b"version")
    database = LibraryDatabase(tmp_path / "library.sqlite")
    calls = 0

    def always_changing_reader(path: Path) -> dict[str, object]:
        nonlocal calls
        calls += 1
        with path.open("ab") as stream:
            stream.write(b"x")
        return {"title": f"Unstable {calls}"}

    monkeypatch.setattr(
        scanner_module,
        "read_audio_metadata",
        always_changing_reader,
    )

    with pytest.raises(OSError, match="changed while metadata was being read"):
        scanner_module.scan_audio_file(database, audio_path)

    assert calls == scanner_module.METADATA_STABILITY_ATTEMPTS
    with database.connect() as connection:
        assert connection.execute("SELECT COUNT(*) FROM tracks").fetchone()[0] == 0


def test_windows_path_identity_uses_lower_not_unicode_casefold() -> None:
    assert ordinal_path_key(
        r"C:\Music\Folder\TRACK.WAV",
        windows=True,
    ) == ordinal_path_key(
        "c:/music/folder/track.wav",
        windows=True,
    )
    assert ordinal_path_key(
        r"C:\Music\Straße.wav",
        windows=True,
    ) != ordinal_path_key(
        r"C:\Music\Strasse.wav",
        windows=True,
    )


def test_scan_job_manager_parallel_workers_share_thread_safe_repository(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    music_root = tmp_path / "parallel"
    for index in range(12):
        _make_wav(music_root / f"track-{index:02d}.wav")
    database = LibraryDatabase(tmp_path / "library.sqlite")
    manager = ScanJobManager(database)

    first = manager.run_sync(music_root, workers=4)

    submitted_paths: list[str] = []
    original_submit = scan_jobs_module.ProcessPoolExecutor.submit

    def record_submit(executor, function, paths, **kwargs):
        submitted_paths.extend(paths)
        return original_submit(executor, function, paths, **kwargs)

    monkeypatch.setattr(scan_jobs_module.ProcessPoolExecutor, "submit", record_submit)
    second = manager.run_sync(music_root, workers=4)
    assert submitted_paths == []
    new_path = music_root / "new.wav"
    _make_wav(new_path)
    third = manager.run_sync(music_root, workers=4)
    assert submitted_paths == [str(new_path)]
    assert third.added == third.processed == 1

    assert first.state == "completed"
    assert first.processed == 12
    assert first.added == 12
    assert first.failed == 0
    assert second.state == "completed"
    assert second.processed == 0
    assert second.unchanged == 0
    assert second.failed == 0
    with database.connect() as connection:
        assert connection.execute(
            "SELECT COUNT(*) FROM tracks"
        ).fetchone()[0] == 13
        assert connection.execute(
            "SELECT COUNT(*) FROM tags"
        ).fetchone()[0] == 13
        assert connection.execute(
            "SELECT COUNT(*) FROM track_search_fts"
        ).fetchone()[0] == 13
        assert connection.execute(
            "SELECT COUNT(*) FROM tracks WHERE missing_since IS NOT NULL"
        ).fetchone()[0] == 0
        facts = connection.execute(
            """
            SELECT file_path, file_size_bytes, file_modified_ns
            FROM tracks
            ORDER BY file_path
            """
        ).fetchall()
    assert [row["file_path"] for row in facts] == sorted(
        path.resolve().as_posix()
        for path in music_root.glob("*.wav")
    )
    for row in facts:
        stat = Path(row["file_path"]).stat()
        assert int(row["file_size_bytes"]) == stat.st_size
        assert int(row["file_modified_ns"]) == stat.st_mtime_ns


def test_tag_refresh_accepts_a_file_edited_after_the_scan_and_keeps_the_track(
    tmp_path: Path,
) -> None:
    audio_path = tmp_path / "music" / "edited.wav"
    _make_wav(audio_path)
    database = LibraryDatabase(tmp_path / "library.sqlite")
    manager = ScanJobManager(database)
    assert manager.run_sync(audio_path.parent).added == 1
    before = database.get_track_file_state(audio_path)
    with database.connect() as connection:
        connection.execute(
            "INSERT INTO likes(track_id, liked_at) VALUES (?, '2027-01-01T00:00:00Z')",
            (before.track_id,),
        )
        connection.commit()

    tagged = WAVE(audio_path)
    tagged.add_tags()
    tagged.tags.add(TIT2(encoding=3, text="Edited elsewhere"))
    tagged.save()
    final = manager.run_tag_refresh_job(manager.create_tag_refresh_job())

    assert (final.updated, final.failed) == (1, 0)
    after = database.get_track_file_state(audio_path)
    assert (after.track_id, after.track_uuid) == (before.track_id, before.track_uuid)
    assert after.file_size_bytes == audio_path.stat().st_size != before.file_size_bytes
    assert after.file_modified_ns == audio_path.stat().st_mtime_ns
    with database.connect() as connection:
        assert connection.execute("SELECT title FROM tags").fetchone()[0] == "Edited elsewhere"
        assert connection.execute("SELECT COUNT(*) FROM likes").fetchone()[0] == 1
    assert not [event for event in final.events if event.level == "warn"]


@pytest.mark.skipif(os.name != "nt", reason="Windows share modes lock the file")
def test_tag_refresh_keeps_stored_tags_when_the_file_is_locked(
    tmp_path: Path,
) -> None:
    audio_path = tmp_path / "music" / "locked.wav"
    _make_tagged_wav(
        audio_path, artist="Kept Artist", title="Kept Title", album="Kept Album",
        bpm=128.0, key="5A", genre="House",
    )
    database = LibraryDatabase(tmp_path / "library.sqlite")
    manager = ScanJobManager(database)
    assert manager.run_sync(audio_path.parent).added == 1

    create_file = ctypes.WinDLL("kernel32", use_last_error=True).CreateFileW
    create_file.restype = ctypes.c_void_p
    # GENERIC_READ, no sharing, OPEN_EXISTING: every other open is refused.
    handle = create_file(str(audio_path), 0x80000000, 0, None, 3, 0, None)
    assert handle != ctypes.c_void_p(-1).value
    try:
        final = manager.run_tag_refresh_job(manager.create_tag_refresh_job())
    finally:
        ctypes.windll.kernel32.CloseHandle(ctypes.c_void_p(handle))

    assert (final.state, final.updated, final.failed) == ("completed", 0, 1)
    with database.connect() as connection:
        row = connection.execute("SELECT artist, title, genres_json FROM tags").fetchone()
    assert tuple(row) == ("Kept Artist", "Kept Title", '["House"]')


def test_tag_refresh_warns_when_the_edited_file_has_another_length(
    tmp_path: Path,
) -> None:
    audio_path = tmp_path / "music" / "replaced.wav"
    _make_wav(audio_path)
    manager = ScanJobManager(LibraryDatabase(tmp_path / "library.sqlite"))
    assert manager.run_sync(audio_path.parent).added == 1

    with wave.open(str(audio_path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(44_100)
        handle.writeframes(b"\x00\x00" * 44_100 * 3)
    final = manager.run_tag_refresh_job(manager.create_tag_refresh_job())

    assert final.updated == 1
    assert [event.path for event in final.events if event.level == "warn"] == [
        str(audio_path.resolve())
    ]


def test_parallel_tag_refresh_updates_tags_and_fts_without_generation_change(
    tmp_path: Path,
    monkeypatch,
) -> None:
    music_root = tmp_path / "refresh"
    for index in range(4):
        _make_wav(music_root / f"track-{index}.wav")
    database = LibraryDatabase(tmp_path / "library.sqlite")
    manager = ScanJobManager(database)
    assert manager.run_sync(music_root, workers=2).added == 4
    with database.connect() as connection:
        before = {
            int(row["track_id"]): (
                int(row["file_size_bytes"]),
                int(row["file_modified_ns"]),
            )
            for row in connection.execute(
                """
                SELECT
                    track_id,
                    file_size_bytes,
                    file_modified_ns
                FROM tracks
                """
            )
        }

    with database.connect() as connection:
        connection.execute("UPDATE tracks SET bit_depth = NULL")

    monkeypatch.setattr(
        scan_jobs_module,
        "read_audio_metadata",
        lambda path: {
            "title": f"Refreshed {Path(path).stem}",
            "artist": "Refresh Artist",
            "audio_format": "Wave",
            "sample_rate_hz": 44_100,
            "channel_count": 1,
            "bit_rate_bps": 705_600,
            "bit_depth": 16,
            "duration": 1.0,
        },
    )
    job_id = manager.create_tag_refresh_job(workers=3)
    final = manager.run_tag_refresh_job(job_id)

    assert final.state == "completed"
    assert final.updated == 4
    assert final.failed == 0
    with database.connect() as connection:
        after = {
            int(row["track_id"]): (
                int(row["file_size_bytes"]),
                int(row["file_modified_ns"]),
            )
            for row in connection.execute(
                """
                SELECT
                    track_id,
                    file_size_bytes,
                    file_modified_ns
                FROM tracks
                """
            )
        }
        refreshed_titles = [
            str(row[0])
            for row in connection.execute(
                "SELECT title FROM tags ORDER BY track_id"
            )
        ]
        fts_matches = connection.execute(
            """
            SELECT COUNT(*)
            FROM track_search_fts
            WHERE track_search_fts MATCH '"Refresh"'
            """
        ).fetchone()[0]
        bit_depths = [
            row[0]
            for row in connection.execute(
                "SELECT bit_depth FROM tracks ORDER BY track_id"
            )
        ]
    assert after == before
    assert all(title.startswith("Refreshed track-") for title in refreshed_titles)
    assert int(fts_matches) == 4
    assert bit_depths == [16, 16, 16, 16]


def test_windows_runtime_path_variants_do_not_duplicate_track(
    tmp_path: Path,
) -> None:
    if os.name != "nt":
        return
    music_root = tmp_path / "CaseMusic"
    audio_path = music_root / "Case Track.wav"
    _make_wav(audio_path)
    database = LibraryDatabase(tmp_path / "library.sqlite")

    assert scan_library(database, music_root).added == 1
    variant = str(music_root).upper().replace("/", "\\")
    assert scan_library(database, variant).unchanged == 1
    with database.connect() as connection:
        assert connection.execute(
            "SELECT COUNT(*) FROM tracks"
        ).fetchone()[0] == 1
