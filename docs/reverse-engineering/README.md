# Reverse engineering notes

What is known about *Catz 4* and *Dogz 4* (PF.Magic, 1999), from reading the game's code and running parts of it
in an emulator. The rest of this folder goes into the details; this page is the overview.

In all of these notes **the port** is the faithful version (`faithful/`), and its Python twin in `tools/`: each part
was first written in Python from the disassembly, then in JavaScript, and both must give the same result.
Addresses are those of `Petz 4.exe` 4.00.01 unless a DLL is named. `VERIFIED` / `[V]` = read instruction by
instruction, `[D]` = read from a decompiler's output, `PORT:` = where the port differs from the original on purpose,
`OB-n` = a bug of the original ([orig_bugs.md](orig_bugs.md)). A note says how things stood when that part was
written: where it and the code disagree, trust the code and its tests.

## Where to look

| Page | About |
|---|---|
| [architecture_exe.md](architecture_exe.md), [architecture_web.md](architecture_web.md) | how the game is put together; how the faithful version is |
| [areas.md](areas.md) | Playscenes (`Area/*.env`), toys (`Toyz/*.toy`) and clothes (`Clothes/*.clo`) |
| [ballz_geometry.md](ballz_geometry.md) | Ballz geometry: raw BDT frame to per-ball screen data |
| [brain.md](brain.md) | Pet behaviour layer ("brain") above the SCP script VM |
| [clz.md](clz.md) | CLZ (clothing) format, as read by Petz 4.exe |
| [dead_goals.md](dead_goals.md) | Dead goals: pet behaviours the original has but never starts |
| [emulation.md](emulation.md) | Differential tests under emulation |
| [filmstrip.md](filmstrip.md) | Filmstrips (FLH/FLM), palette and 2D blitting |
| [lnz.md](lnz.md) | LNZ ("Linez") format, as read by Petz 4.exe |
| [oldpets.md](oldpets.md) | Pets of the older games |
| [orig_bugs.md](orig_bugs.md) | Original bugs kept by the faithful port |
| [pet_sprite.md](pet_sprite.md) | A pet in a playscene: the sprite rect |
| [publisher.md](publisher.md) | The Petz Publisher: behaviour and formats |
| [render.md](render.md) | Ballz rendering: pixel level (Petz 4.exe) |
| [scp.md](scp.md) | SCP behaviour scripts and the ScriptSprite VM |
| [shell.md](shell.md) | Petz 4: the game shell |
| [sound.md](sound.md) | Sound: XSound banks and DirectSound effects |
| [toy_physics.md](toy_physics.md) | Toy physics: `AlpoSprite::DoDefaultPhysics` / `Do2DPhysics` |
| [voice.md](voice.md) | Voice commands (IBM ViaVoice): the game's side and the port's interface |
| [notes/](notes) | one page per smaller subject: single goals, toys, clothes, the mouse, the case... |

[labels.csv](labels.csv) holds the names given by hand to functions and data. Some tools also use lists made from the
game's own files, which are therefore not in the repository; make them from your copy (see
[CONTRIBUTING.md](../../CONTRIBUTING.md)):

| File | Made by | Contents |
|---|---|---|
| `game/catz4`, `game/dogz4`, `res/` | `tools/unpack.py` | the installed game, and the resources of its programs and libraries |
| `labels_exports.csv`, `labels_coff.csv` | `tools/gen_export_labels.py` | 5719 exported names, and the names in the exe's symbol table |
| `labels_rtti.csv` | `tools/dump_rtti.py --csv` | classes and virtual methods from the run-time type information |
| `funcs.csv` | `tools/gen_funcs.py` | where each function begins and ends (14447) |

## Binary Identification

| Field | Value |
|-------|-------|
| Source | `dogz4catz.zip` → `catz4.iso` (239,486,976 B) and `dogs4.iso` (238,219,264 B), ISO 9660, mastered 1999-09-09 |
| Product | *Catz 4* / *Dogz 4* "Your virtual Petz palz", v.R4.00.01 (Readme.txt). PF.Magic / The Learning Company (Mindscape), © 1999 |
| Installer | InstallShield 5 (`data1.hdr` + `data1.cab`, version 0x01005201). 1586 files in 17 file groups; unpacked by `extract/iscab.py` |
| File | `Petz 4.exe` (5,582,096 B, md5 217a2c09d54e5d8b7ba5a9c60f85fffe), **identical on both CDs** |
| Format | PE32 GUI (subsystem 2), machine 0x14C, built 1999-09-09 22:47:40 UTC, linker 6.00 (MSVC 6), OS 4.0 |
| Platform | Windows 95/98, 256-colour (8-bit palettized) display, GDI drawing (no DirectDraw import), DirectSound via `CDxSound` (dynamically loaded) |
| CPU | x86-32 (Pentium 133+) |
| Image base / entry | 0x00400000 / **0x005852C6** (MSVCRT `WinMainCRTStartup`) |
| Packing | None (sections have normal names, imports and exports intact). Only the installer is packed |
| Compiler / runtime | MSVC 6.0 C++, **RTTI on** (528 `.?AV` type descriptors), C++ EH (`fs:[0]` frames), MFC 4.2 (`Mfc42.dll`), MSVCRT + MSVCIRT (iostreams) |
| Source paths | `C:\Petz\Alpo\Source\Engine\XBallz.cpp` etc. in assert/error strings. "Alpo" is the engine codename (`AlpoSprite` class) |
| Exports | **5719 C++ decorated symbols** (breed .cat/.dog and toy DLLs import them: `Calico.cat` imports 649) → `labels_exports.csv` via `tools/gen_export_labels.py` |
| Imports | MSVCRT(76) MSVCIRT(55) KERNEL32(73) USER32(119) GDI32(44) comdlg32(2) ADVAPI32(7) SHELL32(1) ole32(3) WINMM(2) MSACM32(8) RPCRT4(2) verbassert(1) UVocab(1) SMAPI(20) |

### Sections (`Petz 4.exe`)

| Section | VA | VSize | File off | Notes |
|---------|----|-------|----------|-------|
| .text | 0x00401000 | 0x1952DA | 0x001000 | code (1.6 MB) |
| .rdata | 0x00597000 | 0x07F13E | 0x197000 | IAT at 0x597000, vtables, RTTI, strings |
| .data | 0x00617000 | 0x02E104 | 0x217000 | raw 0x1D000, rest bss |
| PFM_univ | 0x00646000 | 0x4 | 0x234000 | shared section (ch 0xD0000040 = shared R/W): one dword, probably an inter-process flag for Catz+Dogz running together |
| .rsrc | 0x00647000 | 0x1BA898 | 0x235000 | 397 resources (cursors ×98, dialogs ×75, string tables ×63, menus ×10, `STBL` ×4, `BMP PALETTE`, `OUT PAL`) |
| .reloc | 0x00802000 | 0x026ACA | 0x3F0000 | base relocations, used by `xref.py` for absolute refs |

### Installed file layout (`game/catz4`, `game/dogz4`)

| File | Kind | Notes |
|------|------|-------|
| `Petz 4.exe` | main program | shared by Catz 4 and Dogz 4 |
| `Petz 4 Rez.dll` | resource DLL (157 res) | shared engine assets: `BHD/BDT/LNZ/SCP` for toys/critters (MOUSE, COCKROACH, BONE, DIRT, GRASS, SAND, MILK, STIC, TUGS, CLOTHES), `FLH/FLM` filmstrips (adoption centre, supply case, holes, footprints, hearts), `TXT` tables (BCYCLE_GLOBAL, BEVENT_GLOBAL, SOUNDS_*, VOICEREC_GLOBAL), `BMP` textures |
| `Catz 4 Rez.dll` / `Dogz 4 Rez.dll` | species resource DLL | `BHD CAT` + **493 `BDT CAT0..492`** (the cat animation library, 67 balls, 16040 frames), `LNZ CATMASTER`, `SCP CAT` (236 KB behaviour script), `TXT CATSND`, `BEVENT_CAT_MIXED` |
| `* Snd.dll` | WAV resources | `Petz 4 Snd` 125, `Catz 4 Snd` 437, `Dogz 4 Snd` 619 |
| `Intro Retail.dll` | splash/intro dialogs | 4 bitmaps, 10 dialogs |
| `Catz/*.cat`, `Dogz/*.dog` | **breed files = PE DLLs** | 11 cat breeds + Bunny; resources `LNZ <BR>` (breed body), `LNZ <BR>KIT` (kitten), `SCP <BR>`, `TXT BEVENT_CAT_<BR>`, `<BR>SND`, WAVs, `RCDATA 1003`. Code imports 649 functions from `Petz 4.exe` |
| `Toyz/*.toy` (130), `Clothes/*.clo` | toy/clothing DLLs | same scheme (to be surveyed) |
| `Area/*.env` | playscene DLLs | 17 scenes (Family Room, Kitchen, Back Yard, Beach, Arabia, Wild West, …; `*Trn` = transition) |
| `Songz/*.wav`, `Wallpaper/`, `Templates/`, `Web Fun Pack/`, `Publisher.exe`, `Playscene Editor/`, `Petz 4.scr` | extras | `Petz 4.scr` ported (`tools/exeareas.py`, notes/playpen.md); the Web Fun Pack ported (notes/funpack.md); the publisher ported (publisher.md); the pictures and sounds of `Playscene Editor/` exported by `extract/extract.py`, for the modern version |
| `PetzPlayer/` | the browser plug-in | `npPetz.dll`, a Petz 3 engine (publisher.md 6). What lies loose on the disc (`PetzPlayer/`, `Readme.txt`, `AOLSetup/`) is not in the cabinet: copy it from the CD, as `extract/iscab.py` gives files of the right size but wrong bytes for it |
| `Mfc42.dll`, `MSVCRT.DLL`, `MSVCIRT.DLL`, `smapi.dll`, `UVocab.dll`, `vtcommon.dll`, `verbassert.dll` | runtime | `UVocab`/`smapi`/`vtcommon`/`verbassert` are the IBM ViaVoice speech recognition glue |

## Memory Map

Flat Win32 address space. `Petz 4.exe` at 0x00400000 (see Sections). Resource/breed DLLs load at 0x10000000 (preferred) and are pure resources except the breed/toy DLLs, which carry a little code that calls back into the exe's exports.

## Data-Range Map

| Start (VA) | End | Classification | Notes |
|------------|-----|----------------|-------|
| 0x00401000 | 0x005962DA | code | `.text`; functions named where exported (`labels_exports.csv`) |
| 0x00597000 | 0x0061613E | rdata | IAT 0x597000; vtables `XMemory` 0x59822C, `XDLink` 0x597764; strings |
| 0x00617000 | 0x00645104 | data/bss | statics, e.g. `XApex::theirError` 0x6416C8, `XBallGroupMaster::s_Global` 0x63B040 |
| 0x00647000 | 0x00801898 | rsrc | |

## Key Findings

### Architecture

- MFC app shell (`PetzApp`, `WinMenu`) around PF.Magic's own engine: the "X" layer (`XDrawPort`, `XSprite`, `XStage`, `XMemory`, `XSound`, `XCursor`, `XTexture`, `XBallz`, `XBrain`, `XPhenotype`, …) and the game layer (`Area`, `Host`, `PetSprite` 381 exported methods, `AlpoSprite` 134, `CharacterSprite` 96, `ScriptSprite` 83, `ToySprite`/`ToySprite3D`, `Sprite_*` scene props, `GoalManager`, `Personality`, `AssociationMatrix`, `SBehaviorRegistry`, `Oberon`, `Fudger`).
- Pets are **"ballz"**: 3D point animations of spheres (67 for a cat), rendered as shaded/fuzzed/outlined circles with connecting lines, per the breed's LNZ description. Behaviour is a script (`SCP`) plus the goal/personality system in C++.
- `STBL` resources in the exe are name tables for state enums (`eCatState_*`, `eMouseState_*`, `eCatGS_*`, `eMouseGS_*`), debug names used by the state machines.
- Error handling: `XApex::theirError` (0x6416C8) + `theirErrorParamString1` (0x621060), log via `0x4063E0` (printf-style debug log), then `0x584F90` (`_CxxThrowException`, throws an int error code).

### Ball animation data: BHD/BDT (`tools/ballz.py`)

Loaded by `XBallzData::_LoadBallzHeader` (0x00427070, file name `"%s%s%s"` = path + prefix + ".bhd") and `XBallzData::GetRawFramePtr` (0x00427630, BDT name `"%ld.bdt"` → `<prefix><group>.bdt`). In the shipped game the "files" are resources of the Rez DLLs (`XLibraryList` resolves names to resources).

**BHD header** (fixed 0xC66 bytes, then the frame table):

| Off | Type | Field | Notes |
|-----|------|-------|-------|
| 0x000 | u16 | headerSize | must be 0x0C66 |
| 0x002 | u16 | frameHeaderSize | must be 0x0E |
| 0x004 | u16 | version | must be 15 |
| 0x006 | s16 | numBallz | → `XBallzData+0x150` (cat 67, mouse 16) |
| 0x008 | u32 | firstFrame | → `+0x158`; frames of this data object are [firstFrame, firstFrame+numFrames) |
| 0x00C | u32 | numFrames | → `+0x154` (cat 16040, mouse 279) |
| 0x010 | u32 | standFrame | → `+0x160`; stand frame = firstFrame + this (`XBallzQuick::GetRawStandFrame` 0x00428F10; cat 0, mouse 31) |
| 0x014 | s16[6] | bbox | union of every frame's header bbox (min x,y,z, max x,y,z); not read |
| 0x020 | s16[3] | (zero) | always 0; not read |
| 0x026 | s16[67] | ballSize[] | → `XBallzDataBase+0x188` (`LoadBallzHeader` 0x428620, `InitBallSize` 0x427CD0) |
| 0x0AC | s16 | numGroups | < 500 ("TOO MANY" error). One group = one BDT file = one animation (cat 493) |
| 0x0AE | s16[500] | groupEnd[] | cumulative frame counts: frame f is in the first group g with f < groupEnd[g] (`+0x138` frame→group table) |
| 0x496 | u32[500] | (runtime) | XMemory* of each loaded BDT; 0 on disk |
| 0xC66 | u32[numFrames] | frameOffset[] | byte offset of each frame in its BDT |

**BDT** (one per group): `u32 fileSize` (checked against the loaded size), `u16 version` (15), then the 0x4E-byte string `PFM_[V4.015] (c) 1999 The Learning Company Properties, Inc. (Hi Mom, indeed!)` (strncmp'd). Frames follow at their offsets.

**Frame** (`struct BallFrame`, on disk): 14-byte header (s16 bbox[6], u16 paw-in-air flags: 0x08/0x10 front paws, 0x20/0x40 back paws, ballz_geometry.md §2.2; e.g. cat frame 0 = (-74,-267,-328,72,1,147,5)) followed by `numBallz` × 10-byte ball records = `(s16 x, s16 y, s16 z, s8 rotX, s8 rotY, s8 rotZ, u8 pad)` (rotations in 256ths of a turn; used by paint balls, lines and textures). Coordinates are pet-local, y down, larger z farther. (Earlier note that cat `a`/`b` are always 0 was wrong: 903,190 cat balls have non-zero rotation bytes.) After the balls, a list of per-frame radius modifiers follows. **Full pose pipeline: `ballz_geometry.md`, `tools/ballz_pose.py`** (VERIFIED by disassembly): sin/cos tables with 256 units/turn, load-time group edits (alignment, breed shape edits, `[Move]`, `[Project Ball]`), per frame diff/blend layers, leg extension, add balls, head rotation, after-tilt (always −7..−19), scale, pre-rotation + rotation, radii (clamped to 64), and **orthographic** projection `screen = rect.left/top − bbox.min + (x, y)`. Quirks: a blend mixes the raw frame, dropping diff positions and size mods; the 4-slot pose cache compares only BallState bytes 0..0xE3, so `SetFatness`/`MorphAddedBallz` leave stale results; inactive add balls are parked at 0x5000. `GetCartesianCoordinates` (0x0042BBF0) copies the 10-byte records into a `BallFrameEx` after optional diff (`GenerateDiffFrame`, up to 5 layered animations at `BallState+0xB4`) and blend (`GenerateBlendFrame`) frames, then `DoSpeciesSpecificMods`.

`XBallzData::ModifyRawBallzData` (0x004261E0) runs once per loaded BDT: by species (`Linez+0x18`: 0 = critter/toy → `MoveBallz`/`ProjectBallz` from LNZ `[Move]`/`[Project Ball]`; 1 = cat → `CatzModifyRawBallzData`; 2 = dog → `DogzModifyRawBallzData`), i.e. breed body-shape edits (leg length, body, face, head, ears, feet) are baked into the frames at load time.

### LNZ (pet description, text)

INI-like text: `[Species]`, `[Num Ballz]`, `[Key Balls]`, `[Eyes]`, `[Whiskers]`, `[Add Ball]`, `[Move]`, `[Project Ball]`, `[Head Balls]`, `[Fur Markings]`, `[Default Scales]`, `[Z Shade Slope]`, `[Head Rotation Limits]`, `[Head Tilt Limits]`, `[Sounds]`… Comments with `;`. Parsed by class `Linez` (54 exported methods). **Fully decoded: `lnz.md`** (VERIFIED by disassembly; `tools/lnz.py --check-all` parses all 78 shipped LNZ). Loader `LinezCache::SetupCache` 0x0040F820 → `_parseFile` 0x0040F0F0 (follows `[Default Linez File]` to the master), sections in `ReallyLoadLinezFile` 0x0044B0F0 order, defaults `SetDefaults` 0x004494B0. Port-critical quirks: blank line ends a section; first file in the chain defining a section wins whole; `#n` variation blocks are chosen with MSVCRT `rand` reseeded `srand(seed)` per file; MSVCIRT `>>int` base auto-detection (`010` = 8); trailing spaces kept in strings; 58 lines to omitted balls dropped.

### SCP (behaviour scripts) — `scp.md`, `tools/scp.py`

VERIFIED by disassembly; all 44 SCP files parse strictly (5385 actions, 12950 scripts). `ScriptSprite::LoadScripts` 0x004584C0: signature string, `hdr[4]` = numPoses/startPose/anyPose/numExtPoses, 32-byte action records, a long pool of scripts `[len, 0x40000000, elements…, 0x40000063]`. Elements < 0x40000000 are BDT frames, others are verbs from `theVerbInfo` 0x0061E630 (100 verbs). Breed SCP overrides/appends the parent's actions. VM: `PopScript` 0x0045D830 runs one step per game frame. **Two RNGs**: MSVCRT `rand()` (LCG 214013/2531011) and a per-sprite 150-entry ScriptRand table; call order matters for faithful behaviour. Transition paths (1–5 actions) found by `BuildTransition` in a fixed loop order.

### Filmstrips, playscenes, toys — `filmstrip.md`, `areas.md`, `tools/filmstrip.py`, `tools/area.py`

FLH = 12-byte header + 40-byte frame records (bounds, placement rect, `char[16]` group name, flags bit0 last / bit1 group start / bit2 group end, FLM offset); FLM = raw 8-bit bottom-up rows padded to 4. Transparency is colour key index 253. All 598 strips (16,478 frames) decode. Playscene `.env` DLLs: 1024×768 background BMP, 25×25 icon, `SRF` surface map (8×8 cells), prop filmstrips; scene layout (ledges, props, default toys) is hard-coded in each DLL's code (TBD per scene). Toys = filmstrip + `_AWAY` shelf strip (+ LNZ/BHD/BDT/SCP for 3D toys); clothes = `CLZ` extra-ball text + 32×32 textures.

### Ballz pixel renderer — `render.md`, `tools/render_ballz.py`

VERIFIED by disassembly. A ball is one flat palette index (no per-pixel shading); colours 10..149 are 14 ramps of 10, Z shade picks a shade offset `clamp(round(zr*6*(slope*0.02+2.2)/zRange), ±6)` with hysteresis (only updated when depth moves >10). Draw order: persistent bubble sort, tolerance 4. Circle types: −4 rotated (eyelids), −3 specular, −2/0 one-sided edge, −1 plain, else outline of thickness type−1; diameter 2r−1 drawn half a pixel up-left; a circle not entirely inside the port is not drawn. Fur = whole-row sideways shifts from fuzz tables filled once with exactly 58695 `rand()` calls at the first XInitPort; line jag tables persist and only grow (0x0043D71D). Whiskers: 1-px Bresenham, one `rand()` twitch per whisker when tick%6==0. The only RNG is MSVCRT `rand`, shared with game logic and seeded from the clock, so fur patterns can't match a given run bit for bit (the port uses one global LCG).

### Palette

`res/Petz_4/BMP/PALETTE.bmp`: a 23×23 8-bit BMP whose 256-entry colour table is the game palette (ball colours in LNZ are palette indices). `OUT PAL` is an older text palette, only a fallback, never used. `CreatePetzPalette` 0x00425A20 patches entries 0 = black / 255 = white (swapped vs the BMP), 8/9/246/247 from the system palette, 231/243 from `GetSysColor`; on >8 bpp displays more entries become Windows theme colours (PORT: Windows 98 standard scheme assumed). Nearest-colour table `CreateITable` reproduced in `tools/palette.py`.

## How it was checked

- Static decoding, tried on every file the game shipped with (the tools' `--check-all`).
- The original's own functions run in an emulator (Unicorn, `tools/emu.py` and `tools/emu_tests.py`) and compared with
  the port, from a single function to whole pets living in a room: [emulation.md](emulation.md).
- Recordings of the running game compared with the port frame by frame: random numbers, state and pictures. Those
  tools and recordings are not in this repository.

Not seen yet in a whole life, only piece by piece: a kitten or puppy that nurses lying on its back (state 0x44), the
room left while the courtship's heart is up, a pet carrying the Yellow Cat Dancer.

The community's documentation of LNZ files is good, but was used only as a hint: everything here is from the game.
