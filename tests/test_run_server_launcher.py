from __future__ import annotations

import json
import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import textwrap
import time

import pytest


# The owner runs the launchers by hand every day. These tests check only that
# the files exist and do their job: answer, start the server launcher, and stop
# with an error when the project is not installed. Prompts and database
# selection are not tested.
_ROOT = Path(__file__).resolve().parents[1]
_windows_only = pytest.mark.skipif(os.name != "nt", reason="the launchers require Windows")


def _run_cmd(
    script: Path, *arguments: str, path_prefix: str = ""
) -> subprocess.CompletedProcess[str]:
    environment = os.environ.copy()
    environment["PATH"] = path_prefix + environment["PATH"]
    return subprocess.run(
        ("cmd.exe", "/d", "/c", str(script), *arguments),
        cwd=script.parent,
        env=environment,
        stdin=subprocess.DEVNULL,
        text=True,
        capture_output=True,
        timeout=30,
        check=False,
    )


@_windows_only
@pytest.mark.parametrize("launcher", ["run_server.cmd", "run_rhythm-lab.cmd"])
def test_launcher_answers_help(launcher: str) -> None:
    completed = _run_cmd(_ROOT / launcher, "--help")

    assert completed.returncode == 0, completed.stdout + completed.stderr
    assert "Usage" in completed.stdout


@_windows_only
def test_server_launcher_starts_the_server_and_returns_its_exit_code(
    tmp_path: Path,
) -> None:
    # A copy in an empty folder with stand-ins for the environment, so nothing
    # real starts: the stand-in server launcher records its arguments and exits 7.
    script = tmp_path / "run_server.cmd"
    script.write_bytes((_ROOT / "run_server.cmd").read_bytes())
    stub = "@echo off\r\nexit /b 0\r\n"
    (tmp_path / ".venv" / "Scripts").mkdir(parents=True)
    (tmp_path / ".venv" / "Scripts" / "activate.bat").write_text(stub, encoding="utf-8")
    (tmp_path / "bin").mkdir()
    (tmp_path / "bin" / "dj-sim.cmd").write_text(stub, encoding="utf-8")
    (tmp_path / "bin" / "npm.cmd").write_text(stub, encoding="utf-8")
    (tmp_path / "scripts").mkdir()
    (tmp_path / "scripts" / "run_server_launcher.py").write_text(
        "import sys\n"
        "from pathlib import Path\n"
        "Path('started.txt').write_text(' '.join(sys.argv[1:]), encoding='utf-8')\n"
        "sys.exit(7)\n",
        encoding="utf-8",
    )
    path_prefix = f"{tmp_path / 'bin'}{os.pathsep}{Path(sys.executable).parent}{os.pathsep}"

    completed = _run_cmd(script, "local", path_prefix=path_prefix)

    assert (tmp_path / "started.txt").read_text(encoding="utf-8") == "local", (
        completed.stdout + completed.stderr
    )
    assert completed.returncode == 7


@_windows_only
def test_server_launcher_stops_with_an_error_when_the_project_is_not_installed(
    tmp_path: Path,
) -> None:
    script = tmp_path / "run_server.cmd"
    script.write_bytes((_ROOT / "run_server.cmd").read_bytes())

    completed = _run_cmd(script, "local")

    assert completed.returncode == 1
    assert "[ERROR]" in completed.stdout


def test_python_launcher_builds_argument_list_without_shell_reparsing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    root = Path(__file__).resolve().parents[1]
    module_path = root / "scripts" / "run_server_launcher.py"
    spec = importlib.util.spec_from_file_location("run_server_launcher", module_path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    explicit_path = r"D:\Explicit!DJ & Techno\library.sqlite"
    assert module.build_server_command(
        ("lan", "--db", explicit_path),
        host="0.0.0.0",
        port="8765",
        database_path=None,
    ) == [
        "dj-sim",
        "serve",
        "--db",
        explicit_path,
        "--host",
        "0.0.0.0",
        "--port",
        "8765",
    ]
    assert module.build_server_command(
        (),
        host="127.0.0.1",
        port="8765",
        database_path=r"C:\db\volumes.sqlite",
    ) == [
        "dj-sim",
        "serve",
        "--host",
        "127.0.0.1",
        "--port",
        "8765",
        "--db",
        r"C:\db\volumes.sqlite",
    ]
    assert module.build_server_command(
        ("local", "--host", "0.0.0.0", "--port", "9999"),
        host="127.0.0.1",
        port="8765",
        database_path=None,
    ) == [
        "dj-sim",
        "serve",
        "--host",
        "0.0.0.0",
        "--port",
        "9999",
        "--host",
        "127.0.0.1",
        "--port",
        "8765",
    ]
    assert module.build_frontend_command(
        host="127.0.0.1",
        npm_executable="npm.cmd",
    ) == ["npm.cmd", "run", "dev"]
    assert module.build_frontend_command(
        host="0.0.0.0",
        npm_executable="npm.cmd",
    ) == ["npm.cmd", "run", "dev:lan"]

    captured_run: dict[str, object] = {}

    class FakeServer:
        returncode = 23

        def __init__(self, command: list[str], *, shell: bool) -> None:
            captured_run.update(command=command, shell=shell)

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def wait(self) -> int:
            return self.returncode

    monkeypatch.setenv("DJ_TRACK_SIMILARITY_LAUNCHER_HOST", "0.0.0.0")
    monkeypatch.setenv("DJ_TRACK_SIMILARITY_LAUNCHER_PORT", "8765")
    monkeypatch.delenv("DJ_TRACK_SIMILARITY_LAUNCHER_DATABASE", raising=False)
    monkeypatch.delenv("DJ_TRACK_SIMILARITY_LAUNCHER_CREATE", raising=False)
    monkeypatch.setattr(module.subprocess, "Popen", FakeServer)

    assert module.main(("lan", "--db", explicit_path)) == 23
    assert captured_run == {
        "command": [
            "dj-sim",
            "serve",
            "--db",
            explicit_path,
            "--host",
            "0.0.0.0",
            "--port",
            "8765",
        ],
        "shell": False,
    }

    # The interactive launcher confirmed a new library at a typed path.
    new_path = r"D:\New!DJ & Techno\library.sqlite"
    monkeypatch.setenv("DJ_TRACK_SIMILARITY_LAUNCHER_DATABASE", new_path)
    monkeypatch.setenv("DJ_TRACK_SIMILARITY_LAUNCHER_CREATE", "1")

    assert module.main(()) == 23
    assert captured_run["command"] == [
        "dj-sim",
        "serve",
        "--host",
        "0.0.0.0",
        "--port",
        "8765",
        "--db",
        new_path,
        "--create",
    ]


@pytest.mark.skipif(os.name != "nt", reason="Windows process-tree lifetime")
def test_launcher_shutdown_ends_frontend_descendants_when_taskkill_fails(
    tmp_path: Path,
) -> None:
    import _winapi

    root = Path(__file__).resolve().parents[1]
    ready = tmp_path / "frontend.json"
    release = tmp_path / "backend-exit"
    frontend = textwrap.dedent("""
        import json, os, subprocess, sys, time
        from pathlib import Path
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
        ready = Path(sys.argv[1])
        pending = ready.with_suffix(".tmp")
        pending.write_text(json.dumps([os.getpid(), child.pid]))
        pending.replace(ready)
        time.sleep(60)
    """)
    backend = textwrap.dedent("""
        import sys, time
        from pathlib import Path
        while not Path(sys.argv[1]).exists():
            time.sleep(0.02)
        sys.exit(23)
    """)
    driver = textwrap.dedent("""
        import importlib.util, os, subprocess, sys
        from pathlib import Path
        spec = importlib.util.spec_from_file_location("launcher", sys.argv[1])
        launcher = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(launcher)
        os.environ["DJ_TRACK_SIMILARITY_LAUNCHER_HOST"] = "127.0.0.1"
        os.environ["DJ_TRACK_SIMILARITY_LAUNCHER_PORT"] = "8765"
        os.environ["DJ_TRACK_SIMILARITY_LAUNCHER_FRONTEND_DEV"] = "1"
        launcher.build_frontend_command = lambda **_: [sys._base_executable, "-c", sys.argv[2], sys.argv[3]]
        launcher.frontend_directory = lambda: Path(sys.argv[3]).parent
        launcher.build_server_command = lambda *_, **__: [sys._base_executable, "-c", sys.argv[4], sys.argv[5]]
        real_run = subprocess.run
        def run(command, **kwargs):
            if command[0] == "taskkill":
                return subprocess.CompletedProcess(command, 1)
            return real_run(command, **kwargs)
        subprocess.run = run
        sys.exit(launcher.main([]))
    """)
    # A sibling must remain alive: ownership must not become a global kill.
    with subprocess.Popen(
        [sys._base_executable, "-c", "import time; time.sleep(60)"],
    ) as sibling, (tmp_path / "launcher.log").open("w+") as log, subprocess.Popen(
        [sys.executable, "-c", driver, str(root / "scripts/run_server_launcher.py"),
         frontend, str(ready), backend, str(release)],
        stdout=log,
        stderr=log,
    ) as owner:
        handles: list[int] = []
        try:
            deadline = time.monotonic() + 10
            while not ready.exists() and owner.poll() is None and time.monotonic() < deadline:
                time.sleep(0.02)
            log.flush()
            log.seek(0)
            assert ready.exists(), log.read()
            for pid in json.loads(ready.read_text()):
                handles.append(_winapi.OpenProcess(_winapi.PROCESS_ALL_ACCESS, False, pid))
            release.touch()
            assert owner.wait(timeout=15) == 23
            assert [
                _winapi.WaitForSingleObject(handle, 5000) for handle in handles
            ] == [_winapi.WAIT_OBJECT_0] * len(handles)
            assert sibling.poll() is None
        finally:
            release.touch()
            for handle in handles:
                if _winapi.WaitForSingleObject(handle, 0) != _winapi.WAIT_OBJECT_0:
                    _winapi.TerminateProcess(handle, 1)
                _winapi.CloseHandle(handle)
            owner.kill()
            sibling.kill()
