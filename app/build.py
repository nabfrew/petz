"""Builds the ready-made app for the computer it runs on, as build/<name>-<version>-<system>.<zip|tar.gz>.

    pip install -r requirements.txt pyinstaller
    python app/build.py [version]

The download holds no game data; the last step checks that.
"""
import importlib.metadata
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request
import zipfile
from pathlib import Path

import game

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
APP = BUILD / "dist" / game.SLUG
ARCH = {"amd64": "x64", "x86_64": "x64", "arm64": "arm64", "aarch64": "arm64"}[platform.machine().lower()]
SYSTEM = {"win32": "windows", "darwin": "macos", "linux": "linux"}[sys.platform]
PACKAGES = [line.split()[0] for line in (ROOT / "requirements.txt").read_text().splitlines() if line and line[0] != "#"]
EXE = APP / (game.SLUG + (".exe" if os.name == "nt" else ""))


def package():
    npm = shutil.which("npm")
    if not (ROOT / "modern" / "node_modules").exists():
        subprocess.run([npm, "ci"], cwd=ROOT / "modern", check=True)
    subprocess.run([npm, "run", "build:app"], cwd=ROOT / "modern", check=True)
    data = [("faithful", "faithful"), ("modern/dist-app", "modern/dist-app"), ("app/page.html", "app"), ("extract/scenes", "scenes")]
    subprocess.run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--log-level", "WARN", "--console",
                    "--name", game.SLUG, "--distpath", BUILD / "dist", "--workpath", BUILD / "work", "--specpath", BUILD,
                    "--paths", ROOT / "extract", *(["--collect-binaries", "capstone"] if "capstone" in PACKAGES else []),
                    *(a for src, dst in data for a in ("--add-data", f"{ROOT / src}{os.pathsep}{dst}")),
                    ROOT / "app" / "launcher.py"], check=True)


def add_texts():
    """A short read-me, the project's licence, and those of the packages that are built in."""
    (APP / "README.txt").write_text(
        f"{game.PAGE['title']}\n{game.PAGE['sub']}\n\nStart {EXE.name}. Your browser opens and asks for your own copy of the "
        f"game.\nOr put your copy next to {EXE.name} first, and it is found by itself.\n\n{game.PAGE['needs']}\n\n"
        "Close the program's window, or press Quit in the browser, to stop.\n", encoding="utf-8")
    if (ROOT / "LICENSE").exists():
        shutil.copy(ROOT / "LICENSE", APP / "LICENSE.txt")
    out = APP / "third-party-licenses"
    for name in PACKAGES:
        dist = importlib.metadata.distribution(name)
        found = [f for f in dist.files or [] if f.name.upper().startswith(("LICEN", "COPYING", "NOTICE", "AUTHORS"))]
        for i, f in enumerate(found):
            (out / name).mkdir(parents=True, exist_ok=True)
            shutil.copy(dist.locate_file(f), out / name / f"{i or ''}{f.name}")
        if not found:
            (out / name).mkdir(parents=True)
            (out / name / "LICENSE.txt").write_text(f"{name} {dist.version}: {dist.metadata.get('License')}\n")


def check():
    """No game data inside, and the packaged program starts and serves its pages."""
    inside = [p for d in ("faithful", "modern") for p in (APP / "_internal" / d).rglob("*") if p.is_file()]
    odd = [p for p in inside if p.suffix not in (".html", ".js", ".css")
           and (p.parent.name, p.suffix) != ("assets", ".jpg")]          # (the modern version's own wallpapers)
    assert inside and not odd, f"unexpected files in the app: {odd}"
    env = {**os.environ, "GAME_DATA_DIR": str(BUILD / "test-data")}
    shutil.rmtree(BUILD / "test-data", ignore_errors=True)
    url = f"http://127.0.0.1:{game.PORT}/"
    proc = subprocess.Popen([EXE, "--no-browser"], env=env)
    try:
        for _ in range(120):
            try:
                state = json.load(urllib.request.urlopen(url + "api/state"))
                break
            except OSError:
                time.sleep(0.5)
        else:
            sys.exit("The packaged program does not start.")
        assert state["slug"] == game.SLUG and not state["ready"]
        for page in ("", "faithful/", "modern/"):
            assert b"<html" in urllib.request.urlopen(url + page).read()
        urllib.request.urlopen(urllib.request.Request(url + "api/quit", b"", {"X-Game": game.SLUG}))
        assert proc.wait(30) == 0
    finally:
        proc.kill()


def archive(version):
    name = f"{game.SLUG}-{version}-{SYSTEM}-{ARCH}"
    if SYSTEM == "windows":
        out = BUILD / f"{name}.zip"
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for p in sorted(APP.rglob("*")):
                z.write(p, Path(game.SLUG) / p.relative_to(APP))
    else:                                       # keeps the program executable
        out = BUILD / f"{name}.tar.gz"
        with tarfile.open(out, "w:gz") as t:
            t.add(APP, game.SLUG)
    print(f"{out} ({out.stat().st_size / 1e6:.0f} MB)")


if __name__ == "__main__":
    package()
    add_texts()
    check()
    archive(sys.argv[1] if len(sys.argv) > 1 else "dev")
