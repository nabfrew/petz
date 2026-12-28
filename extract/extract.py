"""Turn your own copy of Petz 4 (the CD of Catz 4, of Dogz 4, or both) into the data the two versions load.

    python extract/extract.py catz4.iso dogz4.iso

Each argument is an image of a CD (.iso, or a raw .img / .bin), a .zip with images, or a CD's folder.
Everything is written to data/ in the repository root, which git ignores: the game's
pictures, sounds and texts are copyrighted, so do not publish that folder.
"""
import argparse
import hashlib
import json
import re
import shutil
import struct
import sys
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

import cdimage
import tables
from iscab import Cab
from pe import PE

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "data"
SCENES = HERE / "scenes"
CABINET = ("DATA1.HDR", "DATA1.CAB")            # the installer's archive: all that is needed of a CD
IMAGES = (".iso", ".img", ".bin")
EXE = "Petz 4.exe"
EXE_SHA256 = "6f11d4ffd630694096fe95b31d988a1c7a0c1a0c1a921e78577278a4408d3b79"
GAMES = {"Catz 4": "Catz 4 Rez.dll", "Dogz 4": "Dogz 4 Rez.dll"}    # and a file only that CD has

PROGRAMS = [EXE, "Petz 4 Rez.dll", "Petz 4 Snd.dll", "Intro Retail.dll",
            "Catz 4 Rez.dll", "Catz 4 Snd.dll", "Dogz 4 Rez.dll", "Dogz 4 Snd.dll"]
ADD_ONS = {"Catz": ".cat", "Dogz": ".dog", "Area": ".env", "Toyz": ".toy", "Clothes": ".clo"}
EXTENSION = {"WAV": "wav", "BMP": "bmp", "BITMAP": "bmp", "LNZ": "lnz", "TXT": "txt", "SCP": "scp",
             "BHD": "bhd", "BDT": "bdt", "FLH": "flh", "FLM": "flm", "STRING": "txt"}
NOT_USED = {"CURSOR", "ICON", "GROUP_CURSOR", "GROUP_ICON", "VERSION", "ACCELERATOR"}
SCREEN_SAVER = {("DIALOG", 2003), ("DIALOG", 10067), ("BITMAP", 503)}
EDITOR = {("", ".bmp"): "Backgrounds", ("", ".wav"): "Sounds", ("other art", ".bmp"): "Icons", ("other art/clouds", ".bmp"): "Clouds"}


# ---------------------------------------------------------------- the CDs

def cabinets(path):
    """The installer's archives in one of the player's files or folders: [(header, archive)]."""
    if path.is_dir():
        have = {p.name.upper(): p for p in path.iterdir() if p.name.upper() in CABINET}
        if len(have) < 2:
            sys.exit(f"{path} is not one of the game's CDs: it has no data1.hdr and data1.cab.")
        return [tuple(have[n].read_bytes() for n in CABINET)]
    if not path.is_file():
        sys.exit(f"{path}: no such file or folder")
    if zipfile.is_zipfile(path):
        out = []
        with zipfile.ZipFile(path) as z:
            inside = [i for i in z.infolist() if i.filename.lower().endswith(IMAGES)]
            if not inside:
                sys.exit(f"{path.name} has no CD image in it (.iso, .img or .bin).")
            for i in inside:
                print(f"Unpacking {PurePosixPath(i.filename).name}")
                with tempfile.TemporaryFile() as tmp:
                    with z.open(i) as f:
                        shutil.copyfileobj(f, tmp, 1 << 20)
                    out.append(from_image(tmp, i.filename))
        return out
    with open(path, "rb") as f:
        return [from_image(f, path.name)]


def from_image(f, name):
    if not cdimage.sector_size(f):
        sys.exit(f"{name} is not a CD image that this can read.")
    try:
        found = cdimage.root_files(f, CABINET)
    except (ValueError, struct.error):
        sys.exit(f"{name} cannot be read. Is the image complete?")
    if len(found) < 2:
        sys.exit(f"{name} is not a CD of Catz 4 or Dogz 4.")
    return tuple(found[n] for n in CABINET)


class Disc:
    """The files a CD installs."""

    def __init__(self, header, archive):
        self.cab = Cab(header, archive)
        self.files = {self.cab.path(f).replace("\\", "/"): f for f in self.cab.files if f["name"] and not f["flags"] & 8}

    def read(self, name):
        return self.cab.read(self.files[name])

    def inside(self, folder):
        """The names of the files in a folder and those below it, from that folder on."""
        return sorted(n[len(folder) + 1:] for n in self.files if n.startswith(folder + "/"))


def find_discs(paths):
    """The CDs that are there, Catz 4's first."""
    games = {}
    for path in paths:
        for pair in cabinets(path):
            disc = Disc(*pair)
            game = next((g for g, own in GAMES.items() if own in disc.files), None)
            if game is None or EXE not in disc.files or hashlib.sha256(disc.read(EXE)).hexdigest() != EXE_SHA256:
                sys.exit("This is another version of the game. Only release 4.00.01 of Catz 4 and Dogz 4, on CD, is supported.")
            games[game] = disc
    print(" and ".join(g for g in GAMES if g in games))
    return [games[g] for g in GAMES if g in games]


# ---------------------------------------------------------------- what is in the programs

def bitmap_file(dib):
    """A bitmap resource with the header of a .bmp file before it."""
    size, = struct.unpack_from("<I", dib)
    bits, = struct.unpack_from("<H", dib, 14)
    colours = struct.unpack_from("<I", dib, 32)[0] if size >= 36 else 0
    colours = colours or (1 << bits if bits <= 8 else 0)
    return b"BM" + struct.pack("<IHHI", 14 + len(dib), 0, 0, 14 + size + 4 * colours) + dib


def string_table(block, data, end="\r\n"):
    """A block of 16 strings as lines: number, tab, text."""
    out, at = [], 0
    for i in range(16):
        n, = struct.unpack_from("<H", data, at)
        text = data[at + 2:at + 2 + 2 * n].decode("utf-16-le")
        at += 2 + 2 * n
        if n:
            out.append("%d\t%s%s" % ((block - 1) * 16 + i, text.replace("\n", "\\n").replace("\r", "\\r"), end))
    return ("".join(out) or end).encode("utf-8")


def cursors(exe):
    """The mouse pointers, all 32 x 32 of 1 bit: {number: [hot spot x, y, AND mask, XOR mask]}, from the top down, in hex."""
    images, groups = {}, {}
    for r in exe.resources():
        if r[0] in ("CURSOR", "GROUP_CURSOR"):
            (images if r[0] == "CURSOR" else groups)[r[1]] = exe.resource_data(r)
    out = {}
    for number, group in sorted(groups.items()):
        c = images[struct.unpack_from("<H", group, 18)[0]]
        rows = [c[52 + 4 * i:56 + 4 * i] for i in range(64)]
        out[number - 1000] = [*struct.unpack_from("<2H", c), b"".join(rows[:31:-1]).hex(), b"".join(rows[31::-1]).hex()]
    return out


LINK = re.compile(rb'\b(href|src|background)(\s*=\s*)("[^"]*"|[^\s>]+)', re.I)


ARCHIVE = "https://web.archive.org/web"
SITES = {"www.petz.com": "20000303190559/http://www.petz.com/central/default.asp",
         "petz.com": "20000303190559/http://www.petz.com/central/default.asp",
         "www.babyz.net": "20000303123828/http://www.babyz.net/",
         "www.learningco.com": "20000303003603/http://www.learningco.com/",
         "www.mindscapegames.com": "20000229225314/http://www.mindscapegames.com/"}


def ready_page(page, name, names):
    """A page of the Web Fun Pack for use from a web server: its links name the files with the capitals they have, and those
    to the companies' sites of 1999 lead to the Internet Archive's copies (as SITES in modern/src/shell/web-site.ts). `names`: the files' names in small letters -> as they are."""
    def link(m):
        target = m[3].strip(b'"').decode("latin-1")
        if re.match("(http|ftp|mailto):", target, re.I):
            site = SITES.get(re.sub("^http://|/$", "", target, flags=re.I).lower())
            return b"data-" + m[0] + (f' href="{ARCHIVE}/{site}" target="_blank" rel="noopener noreferrer"'.encode() if site else b"")
        path = target.partition("#")[0]
        folder, steps = list(PurePosixPath(name).parts[:-1]), []
        for part in PurePosixPath(*folder, path.replace("\\", "/")).parts:
            if part == ".." and steps:
                steps.pop()
            elif part != ".":
                steps.append(part)
        real = names.get("/".join(steps).lower()) if path else None
        if real is None:
            return m[0]
        to = real.split("/")
        while folder and len(to) > 1 and folder[0] == to[0]:
            folder.pop(0)
            to.pop(0)
        return m[1] + m[2] + ('"' + "../" * len(folder) + "/".join(to) + target[len(path):] + '"').encode("latin-1")
    # (many servers say that a page is UTF-8, whatever it says itself)
    return re.sub(rb"[\x80-\xff]", lambda m: b"&#%d;" % m[0][0], LINK.sub(link, page))


# ---------------------------------------------------------------- data/

class Output:
    def __init__(self, root):
        self.root, self.manifest = root, {}

    def put(self, folder, name, data, listed_in=None):
        """Writes a file and enters it in the manifest. A file that both CDs have is written once."""
        listed_in = folder if listed_in is None else listed_in
        names = self.manifest.setdefault(listed_in, {})
        entry = f"{folder}/{name}"[len(listed_in) + 1:]
        if entry in names:
            return
        names[entry] = True
        path = self.root / folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def json(self, name, value, **how):
        (self.root / name).write_text(json.dumps(value, **how), encoding="utf-8", newline="\n")

    def resources(self, folder, pe, wanted=lambda kind, name: str(kind) not in NOT_USED, **how):
        for r in pe.resources():
            kind, name = r[0], r[1]
            if not wanted(kind, name):
                continue
            data = pe.resource_data(r)
            if kind == "BITMAP":
                data = bitmap_file(data)
            elif kind == "STRING":
                data = string_table(name, data, **how)
            self.put(f"{folder}/{kind}", f"{name}.{EXTENSION.get(kind, 'bin')}", data)


def export(discs, root):
    out = Output(root)
    root.mkdir(parents=True)
    first = discs[0]                            # for what is the same on both
    exe = tables.Exe(first.read(EXE))

    print("Pictures, sounds and texts")
    for program in PROGRAMS:
        disc = next((d for d in discs if program in d.files), None)
        if disc:
            out.resources(program.rsplit(".", 1)[0].replace(" ", "_"), PE(disc.read(program)))
    breeds, garments = {}, {}
    for folder, ending in ADD_ONS.items():
        print({"Catz": "Cats", "Dogz": "Dogs", "Area": "Playscenes", "Toyz": "Toys", "Clothes": "Clothes"}[folder])
        have = {}
        for disc in discs:
            for name in disc.inside(folder):
                if name.lower().endswith(ending) and "/" not in name:
                    have.setdefault(name, disc)
        for name, disc in sorted(have.items()):
            dll, item = PE(disc.read(f"{folder}/{name}")), name[:-4]
            key = f"{folder}/{item.replace(' ', '_')}"
            out.resources(key, dll)
            if folder in ("Catz", "Dogz"):
                breeds[key] = tables.breed_uactions(exe, dll)
            elif folder == "Clothes":
                garments[item] = tables.garment(exe, dll)

    print("Music, wallpapers and web pages")
    wallpapers = {}
    for disc in discs:
        for name in disc.files:
            if re.fullmatch("(catz|dogz|petz)splash.txt", name):
                out.put("shell", name, disc.read(name))
        for name in disc.inside("Wallpaper"):
            if name.lower().endswith(".bmp"):
                data = disc.read(f"Wallpaper/{name}")
                out.put("Wallpaper", name, data)
                wallpapers.setdefault(name, struct.unpack_from("<2H", data, 26)[::-1])
        for name in disc.inside("Songz"):
            if name.lower().endswith(".wav"):
                out.put("Songz", name, disc.read(f"Songz/{name}"))
    out.json("shell/wallpaper.json", wallpapers, sort_keys=True)
    pack = first.inside("Web Fun Pack")
    names = {n.lower(): n for n in pack}
    for name in pack:
        data = first.read(f"Web Fun Pack/{name}")
        out.put("Web Fun Pack", name, ready_page(data, name, names) if name.lower().endswith(".htm") else data)
    out.resources("Petz_4_scr", PE(first.read("Petz 4.scr")), lambda kind, name: (kind, name) in SCREEN_SAVER)
    out.resources("Publisher", PE(first.read("Publisher.exe")), lambda kind, name: kind in ("DIALOG", "STRING", "BITMAP"), end="\n")
    for name in first.inside("Templates"):
        out.put("Templates", name, first.read(f"Templates/{name}"))
    for name in first.inside("Playscene Editor"):
        folder, _, file = name.rpartition("/")
        to = EDITOR.get((folder.lower(), file[-4:].lower()))
        if to:
            out.put(f"Playscene_Editor/{to}", file, first.read(f"Playscene Editor/{name}"))

    print("Tables")
    for path in sorted(SCENES.glob("*.json")):  # ours: how the playscenes are laid out, worked out from their programs
        out.put("scenes", path.name, path.read_bytes())
    d = (root / "Petz_4/BMP/PALETTE.bmp").read_bytes()
    at = 14 + struct.unpack_from("<I", d, 14)[0]
    out.json("palette.json", [[d[i + 2], d[i + 1], d[i]] for i in range(at, at + 1024, 4)])
    out.json("exe_tables.json", tables.exe_tables(exe))
    out.json("breed_uactions.json", breeds)
    out.json("clothes.json", garments)
    out.json("cursors.json", cursors(exe))
    out.json("manifest.json", {k: sorted(v) for k, v in out.manifest.items()}, indent=0, sort_keys=True)     # last: it is complete


def run(paths):
    """Extract everything into DATA. Exits with a message if these are not usable copies of the CDs."""
    discs = find_discs(paths)
    if DATA.exists():
        shutil.rmtree(DATA)
    export(discs, DATA)
    print(f"Done: {DATA}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cds", type=Path, nargs="+", help="images of the CDs, a .zip with them, or their folders")
    run(ap.parse_args().cds)


if __name__ == "__main__":
    main()
