"""The ready-made app: asks for your copy of the game once, extracts it, and serves both versions to
your browser from this computer. Nothing is sent anywhere else.

    python app/launcher.py [path/to/your/copy]

The extracted data and nothing else is kept in a folder of its own (printed at the start). The port is
fixed because browsers keep saved games and scores per address, port included.
"""
import argparse
import contextlib
import io
import json
import multiprocessing
import os
import shutil
import sys
import tempfile
import threading
import traceback
import urllib.parse
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import game

FROZEN = getattr(sys, "frozen", False)
ROOT = Path(sys._MEIPASS) if FROZEN else Path(__file__).resolve().parent.parent
BESIDE = Path(sys.executable).resolve().parent if FROZEN else Path.cwd()
if not FROZEN:
    sys.path.insert(0, str(ROOT / "extract"))
MODERN = ROOT / "modern" / "dist-app"
URL = f"http://127.0.0.1:{game.PORT}"
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
         ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif",
         ".bmp": "image/bmp", ".wav": "audio/wav", ".htm": "text/html", ".txt": "text/plain"}


def home():
    """Where this app keeps the extracted data."""
    if override := os.environ.get("GAME_DATA_DIR"):
        return Path(override)
    if os.name == "nt":
        base = Path(os.environ["LOCALAPPDATA"])
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share")
    return base / game.SLUG


HOME = home()
DATA = HOME / "data"            # what extract.py writes; both versions read it
UPLOADS = HOME / "uploads"
state = {"busy": False, "log": "", "error": None}


class Log(io.TextIOBase):
    def write(self, s):
        state["log"] += s
        return len(s)


def install(paths):
    """Extract the player's copy. The old data is only replaced once this has worked."""
    staging = HOME / "new"
    try:
        shutil.rmtree(staging, ignore_errors=True)
        with contextlib.redirect_stdout(Log()):
            game.extract(paths, staging)
        if DATA.exists():
            shutil.rmtree(DATA)
        staging.rename(DATA)
    except SystemExit as e:                     # the extractor's own explanation
        state["error"] = str(e)
    except Exception:
        traceback.print_exc()
        state["error"] = "This file could not be read. Is it a complete copy of the right version of the game?"
    finally:
        shutil.rmtree(staging, ignore_errors=True)
        shutil.rmtree(UPLOADS, ignore_errors=True)
        state["busy"] = False


def start_install(paths):
    state.update(busy=True, log="", error=None)
    threading.Thread(target=install, args=(paths,)).start()


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def guess_type(self, path):
        return TYPES.get(Path(path).suffix.lower(), "application/octet-stream")

    def translate_path(self, path):
        parts = urllib.parse.unquote(urllib.parse.urlsplit(path).path).split("/")[1:]
        if any(p in ("..", ".") or "\\" in p or ":" in p for p in parts):
            return str(ROOT / "none")
        head, rest = parts[0], parts[1:]
        if head == "":
            return str(ROOT / "app" / "page.html")
        if head == "data":
            return str(DATA.joinpath(*rest))
        if head == "modern" and rest[:1] == ["data"]:
            return str(DATA.joinpath(*rest[1:]))
        if head in ("modern", "faithful"):
            return str((MODERN if head == "modern" else ROOT / "faithful").joinpath(*rest)) + ("/" if rest == [""] else "")
        return str(ROOT / "none")

    def list_directory(self, path):
        self.send_error(404)

    def allowed(self):
        """Only pages served from here may talk to this server (other sites could otherwise reach it)."""
        if self.headers.get("Host") in (f"127.0.0.1:{game.PORT}", f"localhost:{game.PORT}"):
            if self.command != "POST" or self.headers.get("X-Game") == game.SLUG:
                return True
        self.close_connection = True
        self.send_error(403)
        return False

    def reply(self, value):
        body = json.dumps(value).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_HEAD(self):
        if self.allowed():
            super().do_HEAD()

    def do_GET(self):
        if not self.allowed():
            return
        if self.path == "/api/state":
            ready = (DATA / game.MARKER).is_file()
            return self.reply({**state, "ready": ready, "folder": str(HOME), "game": game.PAGE, "slug": game.SLUG})
        super().do_GET()

    def do_POST(self):
        if not self.allowed():
            return
        url = urllib.parse.urlsplit(self.path)
        name = urllib.parse.parse_qs(url.query).get("name", [""])[0]
        size = int(self.headers.get("Content-Length") or 0)
        if url.path == "/api/upload" and not state["busy"]:         # one of the player's files
            *folder, file = [p for p in name.replace("\\", "/").split("/") if p.strip(". ") and ":" not in p] or ["file"]
            self.save(UPLOADS / "_".join(folder) / file, size)     # (two CDs have files of the same names)
        else:
            self.rfile.read(size)
            if url.path == "/api/install" and not state["busy"] and UPLOADS.is_dir():
                start_install(sorted(UPLOADS.iterdir()))
            elif url.path == "/api/quit":
                threading.Thread(target=self.server.shutdown).start()
        self.reply({"ok": True})

    def save(self, path, size):
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "wb") as out:
            while size > 0 and (chunk := self.rfile.read(min(size, 1 << 20))):
                out.write(chunk)
                size -= len(chunk)


class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"       # on Windows this would let two programs share the port
    daemon_threads = True


def running():
    """Is this app already open?"""
    try:
        with urllib.request.urlopen(f"{URL}/api/state", timeout=3) as r:
            return json.load(r).get("slug") == game.SLUG
    except (OSError, ValueError):
        return False


def main():
    ap = argparse.ArgumentParser(description=f"Plays {game.PAGE['title']} in your browser.")
    ap.add_argument("copy", nargs="*", type=Path, help=game.PAGE["needs"])
    ap.add_argument("--no-browser", action="store_true", help="only serve; do not open a browser")
    args = ap.parse_args()
    try:
        server = Server(("127.0.0.1", game.PORT), Handler)
    except OSError:
        if running():
            webbrowser.open(URL)
            return
        print(f"Another program is using port {game.PORT}, which this game needs. Close it and try again.")
        if FROZEN and sys.stdin and sys.stdin.isatty():
            input("Press Enter to close.")
        sys.exit(1)
    HOME.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(UPLOADS, ignore_errors=True)
    copy = args.copy or ([] if (DATA / game.MARKER).is_file() else game.find(BESIDE))
    if copy:
        start_install(copy)
    print(f"{game.PAGE['title']}\n\n  Playing at   {URL}\n  Game data    {HOME}\n\nClose this window to quit.", flush=True)
    if not args.no_browser:
        webbrowser.open(URL)
    with contextlib.suppress(KeyboardInterrupt):
        server.serve_forever()


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
