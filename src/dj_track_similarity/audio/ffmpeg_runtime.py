from __future__ import annotations

import ctypes
import os
import sys
from dataclasses import dataclass
from importlib import import_module
from pathlib import Path
from types import ModuleType


FFMPEG_SHARED_DIR_ENV_VAR = "DJTS_FFMPEG"
# Libraries keep one ABI within a major release, so any 9.x build fits.
REQUIRED_FFMPEG_MAJOR = "9"
# Dependency order for pinning the shared Windows DLLs before any consumer imports.
REQUIRED_FFMPEG_LIBRARIES = {
    "avutil": 61,
    "swresample": 7,
    "swscale": 10,
    "avcodec": 63,
    "avformat": 63,
    "avfilter": 12,
}
# Pin the bundled device library too when present, without requiring it for
# runtimes that provide only the six libraries used by file decoding.
_WINDOWS_FFMPEG_PRELOAD_LIBRARIES = {
    **REQUIRED_FFMPEG_LIBRARIES,
    "avdevice": 63,
}
REQUIRED_PYAV_VERSION = "19.1.0"
_PROJECT_FFMPEG_DIRECTORY = Path(__file__).resolve().parents[3] / "libs" / "ffmpeg" / "bin"
_DLL_DIRECTORY_HANDLES: dict[Path, object] = {}
_DLL_LIBRARY_HANDLES: dict[Path, tuple[ctypes.CDLL, ...]] = {}
_RESOLVED_DIRECTORIES: dict[tuple[str, str], Path] = {}


@dataclass(frozen=True)
class AudioRuntimeInfo:
    ffmpeg_directory: Path
    ffmpeg_version: str
    ffmpeg_libraries: tuple[tuple[str, str], ...]
    pyav_version: str
    pyav_module_path: Path
    pyav_avcodec_version: tuple[int, ...]


def configure_shared_ffmpeg_runtime() -> Path:
    """Load the shared runtime before importing PyAV or TorchCodec.

    Windows reuses these loaded DLLs when consumers resolve their dependencies,
    even if a consumer later registers another FFmpeg directory.
    """

    directory = _configured_or_path_shared_directory()
    if os.name == "nt":
        if directory not in _DLL_DIRECTORY_HANDLES:
            _DLL_DIRECTORY_HANDLES[directory] = os.add_dll_directory(str(directory))
        if directory not in _DLL_LIBRARY_HANDLES:
            libraries = []
            for component, major in _WINDOWS_FFMPEG_PRELOAD_LIBRARIES.items():
                library_path = (directory / _shared_library_name(component, major)).resolve()
                if component not in REQUIRED_FFMPEG_LIBRARIES and not library_path.is_file():
                    continue
                try:
                    libraries.append(ctypes.CDLL(str(library_path)))
                except OSError as error:
                    raise RuntimeError(
                        f"Cannot load FFmpeg shared library {library_path}: {error}"
                    ) from error
            _DLL_LIBRARY_HANDLES[directory] = tuple(libraries)
    return directory


def inspect_audio_runtime() -> AudioRuntimeInfo:
    """Validate the FFmpeg and PyAV runtime used by audio recovery."""

    directory = configure_shared_ffmpeg_runtime()
    av = load_project_pyav()
    module_path = Path(str(getattr(av, "__file__", ""))).resolve()
    environment_root = Path(sys.prefix).resolve()
    if not module_path.is_relative_to(environment_root):
        raise RuntimeError(
            "PyAV must be imported from the active Python environment, but loaded from "
            f"{module_path}"
        )

    actual_version = str(getattr(av, "__version__", "unknown"))
    if actual_version != REQUIRED_PYAV_VERSION:
        raise RuntimeError(
            f"PyAV {REQUIRED_PYAV_VERSION} is required, but found {actual_version} at {module_path}"
        )

    library_versions = getattr(av, "library_versions", {})
    avcodec_version = tuple(int(part) for part in library_versions.get("libavcodec", ()))
    expected_avcodec = REQUIRED_FFMPEG_LIBRARIES["avcodec"]
    if not avcodec_version or avcodec_version[0] != expected_avcodec:
        raise RuntimeError(
            f"PyAV must use FFmpeg {REQUIRED_FFMPEG_MAJOR} (libavcodec "
            f"{expected_avcodec}), but reported {avcodec_version or 'unknown'}"
        )

    return AudioRuntimeInfo(
        ffmpeg_directory=directory,
        ffmpeg_version=_ffmpeg_release_version(directory),
        ffmpeg_libraries=tuple(_required_library_paths(directory).items()),
        pyav_version=actual_version,
        pyav_module_path=module_path,
        pyav_avcodec_version=avcodec_version,
    )


def load_project_pyav() -> ModuleType:
    """Load the pinned PyAV package from the active Python environment."""

    configure_shared_ffmpeg_runtime()
    try:
        return import_module("av")
    except ModuleNotFoundError as error:
        raise RuntimeError(
            f"PyAV {REQUIRED_PYAV_VERSION} is required in the active Python environment. "
            "Install the project dependencies."
        ) from error


def _configured_or_path_shared_directory() -> Path:
    """Resolve the runtime directory, reusing the answer the environment implies.

    Every decode, probe and preview asks for it, and each resolution walks PATH and
    loads libavutil to read its release. Cache the selected directory by the
    configured fallback and PATH.
    """

    key = (os.environ.get(FFMPEG_SHARED_DIR_ENV_VAR, ""), os.environ.get("PATH", ""))
    resolved = _RESOLVED_DIRECTORIES.get(key)
    if resolved is None:
        resolved = _resolved_shared_directory()
        _RESOLVED_DIRECTORIES[key] = resolved
    return resolved


def _resolved_shared_directory() -> Path:
    rejected: list[str] = []
    # Prefer the build verified with the project before either external source.
    project_runtime = _validated_candidate(_PROJECT_FFMPEG_DIRECTORY, "project", rejected)
    if project_runtime is not None:
        return project_runtime
    configured = os.environ.get(FFMPEG_SHARED_DIR_ENV_VAR)
    if configured:
        configured_runtime = _validated_candidate(
            Path(configured), FFMPEG_SHARED_DIR_ENV_VAR, rejected
        )
        if configured_runtime is not None:
            return configured_runtime
    for entry in os.environ.get("PATH", "").split(os.pathsep):
        if not entry:
            continue
        path_runtime = _validated_candidate(Path(entry), "PATH", rejected)
        if path_runtime is not None:
            return path_runtime
    raise RuntimeError(_missing_runtime_message(rejected))


def _validated_candidate(directory: Path, source: str, rejected: list[str]) -> Path | None:
    if not directory.is_dir():
        return None
    library_paths = _required_library_paths(directory)
    if len(library_paths) != len(REQUIRED_FFMPEG_LIBRARIES):
        if _contains_any_ffmpeg_library(directory):
            missing = sorted(set(REQUIRED_FFMPEG_LIBRARIES) - set(library_paths))
            rejected.append(f"{source}={directory} missing {', '.join(missing)}")
        return None
    try:
        version = _ffmpeg_release_version(directory)
    except RuntimeError as error:
        rejected.append(f"{source}={directory} {error}")
        return None
    if version.split(".")[0] != REQUIRED_FFMPEG_MAJOR:
        rejected.append(f"{source}={directory} version {version}")
        return None
    return directory


def _missing_runtime_message(rejected: list[str]) -> str:
    required = ", ".join(
        f"{component} {major}" for component, major in REQUIRED_FFMPEG_LIBRARIES.items()
    )
    detail = f" Rejected candidates: {'; '.join(rejected)}." if rejected else ""
    return (
        f"FFmpeg {REQUIRED_FFMPEG_MAJOR} shared libraries are required "
        f"({required}). They ship in libs/ffmpeg/bin; restore them from the "
        f"repository, set {FFMPEG_SHARED_DIR_ENV_VAR} to another build's library "
        f"directory, or put that directory on PATH. "
        f"ffmpeg.exe alone is not sufficient.{detail}"
    )


def _ffmpeg_release_version(directory: Path) -> str:
    library_path = directory / _shared_library_name(
        "avutil", REQUIRED_FFMPEG_LIBRARIES["avutil"]
    )
    try:
        library = ctypes.CDLL(str(library_path.resolve()))
        version_info = library.av_version_info
        version_info.argtypes = []
        version_info.restype = ctypes.c_char_p
        raw_version = version_info()
        if not raw_version:
            raise RuntimeError("libavutil did not report an FFmpeg release version")
        version = raw_version.decode("ascii")
    except (OSError, AttributeError, UnicodeError) as error:
        raise RuntimeError(f"cannot verify FFmpeg release through {library_path}: {error}") from error
    return version.split("-", maxsplit=1)[0]


def _required_library_paths(directory: Path) -> dict[str, str]:
    paths: dict[str, str] = {}
    for component, major in REQUIRED_FFMPEG_LIBRARIES.items():
        library_path = directory / _shared_library_name(component, major)
        if library_path.is_file():
            paths[component] = str(library_path)
    return paths


def _shared_library_name(component: str, major: int) -> str:
    if os.name == "nt":
        return f"{component}-{major}.dll"
    if sys.platform == "darwin":
        return f"lib{component}.{major}.dylib"
    return f"lib{component}.so.{major}"


def _contains_any_ffmpeg_library(directory: Path) -> bool:
    if os.name == "nt":
        return any(directory.glob("avcodec-*.dll"))
    if sys.platform == "darwin":
        return any(directory.glob("libavcodec.*.dylib"))
    return any(directory.glob("libavcodec.so*"))
