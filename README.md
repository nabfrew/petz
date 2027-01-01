# Petz 4

Browser versions of *Petz 4* (PF.Magic, 1999), the virtual pets for Windows that were sold as two CDs,
*Catz 4* and *Dogz 4*. Adopt kittens and puppies, play with them, dress them, teach them tricks, take them
travelling, and raise their young.

There are two versions, both rebuilt by reverse engineering the Windows program:

| | |
|---|---|
| [`faithful/`](faithful) | The original as it was: same pictures, menus and behaviour, same bugs. Plain JavaScript, no build step. |
| [`modern/`](modern) | The same pets, toys and places, scaled to any screen, with touch input, new menus, many old bugs fixed and a Playscene Editor. TypeScript, built with Vite. |

**The game's own pictures, sounds and texts are not included.** They are copyrighted, so you need your own
copy of the game, from which a script extracts them.

A sister project, [petz-decomp](https://github.com/nabfrew/petz-decomp), rebuilds the original's C++ source code, so that the
original compiler turns it back into the same program, byte for byte. It is work in progress, and for reading, not playing.

## Play it

Download the file for your computer from this repository's [Releases](../../releases) page, unpack it and start
`petz`:

| Computer | Download |
|---|---|
| Windows | `petz-…-windows-x64.zip` |
| Linux | `petz-…-linux-x64.tar.gz` |

Your browser opens and asks for your copy of the game. Choose it once, which takes about half a minute; after
that you pick the modern or the faithful version and play. You can also put your copy next to the program, and it
is found by itself.

Everything happens on your own computer: the program reads your copy, keeps the extracted data in a folder of its
own, and shows the game in your browser. Close its window to quit.

The downloads are not signed, so Windows may warn you the first time. The Linux download is built and started
automatically, but nobody has yet played it. There is no Mac download; on a Mac, run the game from its source code
as described below, which is untested there.

## Which copy of the game

Release 4.00.01, on CD, as one of:

- an image of the CD: `.iso`, or a raw `.img` or `.bin`
- a `.zip` with one or both images
- the CD itself, or a folder with its files `DATA1.HDR` and `DATA1.CAB`

**One CD is enough.** With Catz 4 alone you get the cats, with Dogz 4 alone the dogs, and the toys and clothes that
came with it. With both, choose the two images together (or a folder that has both CDs' folders in it), and cats and
dogs live in one household, as when both were installed. If you add the second CD later, choose both again; your
pets stay.

Both CDs together are the well tested setup. One CD alone has been tested less: starting, adopting and visiting every
place in both versions. Please report what goes wrong.

This was built with a zip that contains two images, one of each CD. Their SHA-256 sums:

| File | SHA-256 |
|---|---|
| the zip | `47756de81e8b732372545b27e51c6097d337dcea3a3df07f2488904bf6338de6` |
| the Catz 4 image in it | `bf4106e8fcc572947155fbe2021e78a645dfc48713e2b23cf28337b1da71ec4f` |
| the Dogz 4 image in it | `86987cb1d19cc3f5f256149343f1e2f17df12451e5074639c7d9167437f58f12` |

Both images contain the identical program, `Petz 4.exe`, with different assets: each has its own breeds, and some toys
and clothes that the other lacks. This project accepts the zip, or one or both of the images.

If your files have other sums they may still work, as two images of the same CD can differ. What is checked is the
program inside: `Petz 4.exe` must have SHA-256 `6f11d4ffd630694096fe95b31d988a1c7a0c1a0c1a921e78577278a4408d3b79`. Other
releases, such as Ubi Soft's 4.2, are not supported.

The rest of this page is for running the game from its source code.

## What you need

- Python 3.10 or later
- Node.js 22 or later, for the modern version only

## Extract the game data

From the root of this repository:

```sh
pip install -r requirements.txt
python extract/extract.py path/to/catz4.iso path/to/dogz4.iso
```

Give it one CD or both. This fills `data/`, which both versions use and git ignores.

## Play the faithful version

```sh
python -m http.server 8000
```

Run it from the root of the repository, not from `faithful/`, and open <http://localhost:8000/faithful/>. The first
start loads thousands of small files and takes a while.

`?dev` at the end of the address shows the controls for development: a fixed seed for the random numbers, single
steps, the time per frame, and a stand-in for the original's speech recognition.

## Play the modern version

```sh
cd modern
npm install
npm run dev
```

Then open <http://localhost:5175>. `npm run build` writes a static site to `modern/dist/` that can be served from any
folder. **It contains the extracted game data**, so do not publish it unless you have the right to.

## Your pets

Both versions keep pets, photos and settings in the browser, each its own. The modern version can save a whole game
to a file (Options menu), and takes in pet files of Petz 4, Petz 3, Petz II, Dogz 1.0 and Catz 1.0 (Petz menu). The
faithful one takes in and copies out pet files as well.

## Build the ready-made program

```sh
pip install -r requirements.txt pyinstaller
python app/build.py
```

This needs Python 3.12, which is what the releases are built with, and Node.js. It makes the download for the system
it runs on, in `build/`. Pushing a tag such as `v1.0.0` to GitHub builds all of them and publishes a release.

## Accuracy

See [Quirks and deviations](docs/quirks-and-deviations.md) for the original's oddities, and for where each version is
known to differ from it.

## Layout

```
app/        the ready-made program: launcher and build script
extract/    reads the CDs and writes data/
faithful/   the faithful version
modern/     the modern version
docs/       quirks and known deviations, fixes, and how the original works
tests/      tests of the faithful version (the modern version's are in modern/tests/)
tools/      for looking into your own copy of the original
data/       the extracted game data (created by you, not in git)
```

Comments such as `0x0056F3C0` in the code are addresses in the original `Petz 4.exe`, `0x100017A0` and the like in
the file of a toy, breed or place. `PORT:` marks where the faithful version does something its own way, and `OB-` and
`CH-` numbers are explained in [Quirks and deviations](docs/quirks-and-deviations.md).

## Contributing

See [CONTRIBUTING](CONTRIBUTING.md) for how to test a change, and the
[reverse engineering notes](docs/reverse-engineering/README.md) for how the original works.

## How it was made

This project was developed with AI assistance: AI tools helped with the reverse engineering and wrote much of the
code.

## Rights

This is an unofficial fan project, not connected with the game's authors or publishers. The game, its name, artwork,
sounds and texts belong to their respective owners.

This project's own code is under the [MIT licence](LICENSE). That does not cover anything taken from the original
game. The wallpapers of the modern version's Desktop are CC0 or public domain:
[credits](modern/src/shell/desktop/wallpapers/CREDITS.txt).
