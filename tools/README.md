# Tools for looking into the original

You do not need these to play, or to work on the modern version. They are for checking how the original does something, and
for testing the faithful version against it. [Reverse engineering notes](../docs/reverse-engineering/README.md) has what is
known so far.

Run them from the root of the repository. They want both CDs:

```sh
pip install -r tools/requirements.txt
python extract/extract.py path/to/catz4.iso path/to/dogz4.iso
python tools/unpack.py path/to/catz4.iso path/to/dogz4.iso
python tools/gen_export_labels.py
python tools/dump_rtti.py --csv
python tools/gen_funcs.py
```

`unpack.py` writes the installed game to `game/` and its resources to `res/`; the last three write lists of names and
functions (`labels_*.csv`, `funcs.csv`). Git ignores all of it, as it comes from the game. The names given by hand are in
`docs/reverse-engineering/labels.csv`; add yours there.

## Reading the code

| Tool | Use |
|---|---|
| `x86dis.py 0x0056F3C0`, `dislin.py` | disassemble a function or a range of `Petz 4.exe`, with names |
| `dlldis.py`, `dllvtbl.py` | the same for the file of a breed, toy, garment or place |
| `xref.py`, `vcallscan.py` | who uses an address, or calls a virtual method |
| `vtslots.py`, `labelcheck.py` | the methods of a class; the name of an address |
| `peek.py`, `dd.py`, `cstr.py`, `findstr.py`, `search_bytes.py`, `decode_tables.py` | data, texts and tables |
| `exe_info.py` | what a program file consists of |
| `ghidra_run.py`, `decomp.py`, `dlldecomp.py` | Ghidra's decompiler, if you have it installed (Windows) |

## Looking at the data

| Tool | Use |
|---|---|
| `lnz.py`, `scp.py`, `ballz.py`, `filmstrip.py`, `area.py` | the game's formats: looks, behaviour scripts, movements, pictures, places |
| `petfile.py` | a pet file |
| `draw_pet.py`, `scene.py`, `contact_sheet.py` | draw a pet, a place, a filmstrip |

## The Python twin

Most other files are the faithful version once more, in Python: `petbrain.py` is `faithful/petbrain.js`, `toybeh/` is
`faithful/toybeh/`, and so on. The Python was written first, from the disassembly. Its results are the test cases of the
JavaScript:

| Tool | Use |
|---|---|
| `gen_*_fixtures.py` | write test cases to `fixtures/`, which many tests in `tests/` read |
| `runall.py LOGDIR gen` | all of them (`JOBS=4` at a time); `runall.py LOGDIR self` runs the self-tests |
| `emu_tests.py [NAME...]` | runs the original's own code in an emulator and compares it with the Python and the JavaScript. See [emulation](../docs/reverse-engineering/emulation.md) |
| `original_loads.py`, `original_reads_diary.py` | whether the original can read the pets and diaries that the modern version writes |

A change to the faithful version belongs in both, else the test cases disagree.

Do not commit what these tools print in bulk: it is the original's program and data.
