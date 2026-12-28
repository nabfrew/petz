"""What the launcher needs to know about this game."""
import zipfile
from pathlib import Path

SLUG = "petz"
PORT = 47616
MARKER = "manifest.json"        # the last file the extraction writes
FILES = ["DATA1.HDR", "DATA1.CAB"]
IMAGES = (".iso", ".img", ".bin")

PAGE = {
    "title": "Petz 4",
    "sub": "Catz 4 and Dogz 4. PF.Magic, 1999. A fan-made port.",
    "needs": "Choose your own copy of the game, release 4.00.01 on CD: an image of the CD of Catz 4 or of Dogz 4 (.iso, .img "
             "or .bin), or both images together for both kinds of pets, or a .zip with them. Or choose the CD itself.",
    "pickers": [
        {"label": "Choose CD images or a .zip", "accept": ",".join((*IMAGES, ".zip"))},
        {"label": "Choose the CD or a folder", "folder": FILES},
    ],
}


def has_images(path):
    try:
        with zipfile.ZipFile(path) as z:
            return any(n.lower().endswith(IMAGES) for n in z.namelist())
    except (OSError, zipfile.BadZipFile):
        return False


def find(folder):
    """The player's copy, if it lies next to the program."""
    there = sorted(Path(folder).iterdir())
    images = [p for p in there if p.suffix.lower() in IMAGES]
    zips = [p for p in there if p.suffix.lower() == ".zip" and has_images(p)]
    folders = [p for p in (Path(folder), *there) if p.is_dir() and all((p / n).is_file() for n in FILES)]
    return images[:2] or zips[:1] or folders[:2]


def extract(paths, out):
    import extract as extractor
    extractor.DATA = out
    # the files of a CD that were uploaded by themselves stand for their folder
    extractor.run(sorted({p.parent if p.name.upper() in FILES else p for p in paths}))
