# The Petz Publisher: behaviour and formats

`Publisher.exe`, a program of its own (Web > Petz Publisher, WM_COMMAND 20044; Go To, 11022): a wizard that makes a web page about your Petz from
a template. Addresses here are Publisher.exe's.

| | |
|---|---|
| `tools/publisher.py` = `faithful/publisher.js` | templates, controls, sessions, the page's text, `.ply` |
| `faithful/publisher.html`, `faithful/publisherui.js` | the dialogs |
| `faithful/publishweb.js`, `faithful/plyworker.js`, `faithful/zip.js` | the files, the player's archive, the ZIP |
| `faithful/plyplayer.js`, `faithful/plyloader.js` | the player in the published page |
| `faithful/petdisk.js` | the game's folders in the browser's database |
| `tools/emu_plyplayer.py` | the toys' places against the plug-in's own code |
| `tests/publisher.test.mjs`, `tests/publishweb.test.mjs` | 400 random wizard runs against the reference; ZIP, page, clothes, player from its archive alone |

Data: `extract/extract.py` (dialogs, `Templates/`, and the Fun Pack, which the picture dialog also offers).
Fixtures: `python tools/gen_shellbits_fixtures.py publisher`.

## 1. What is left out, and what is the port's own

Left out: registration and upload to PF.Magic's server and by FTP, "Let's Go!" (GeoCities), Help (WinHelp). In the shipped wizard the upload's pages
cannot be reached either: the publish step is always "a folder on your disk" (DIALOG 256).

PORT:
- The folder is a **ZIP to download**. So the publish step has no Browse button and the question about a file already there is not asked.
- A template with a live pet can be published **in two formats** (section 6), chosen in the last step.
- Pictures become JPEG by the browser's encoder (quality 0.95), not by `cjpeg.exe -quality 95`: other bytes.
- Browse... takes a file from the visitor's computer; it is kept in the browser (`My Pictures`). The Fun Pack's folders are shown in the list.
- Preview and Launch Browser open a tab whose files have `blob:` addresses.
- A template with a mistake where the original loops for ever is refused as corrupt. No shipped template has one.

## 2. The program

Welcome (254) -> a new page: Templates (231) -> the wizard; or an earlier page: the wizard with its session; Organize (271: Delete, Rename 272).
After Finish: Congratulations (238), then Welcome again.

- The list of templates: the first `*.html` in each folder of `Templates`; picture `_preview_\preview.bmp`, icon `_preview_\icon.bmp`.
- The page's name: `<template><n>`, the first n without a file in `Publisher Sessions`. Not allowed: 257 characters or more, `/ \ : * ? " < > |`.
- The sheet: one step per `<PAGE>`, then the publish step. Next asks each control of the page for what it lacks, and stops at the first message. Back asks nothing.
- Preview works from any step; only a live pet must have been picked.
- Finish: the session is written first, then the name is checked (another extension than html/htm: a question; a name that is not allowed: refused), then the files are made.
- A pet is picked from a menu of `Adopted Petz\*.pet`. One of a downloaded breed is refused (STRING 62): LoadInfo `flags` bit 0 is clear, or `load_type` is neither 0 (cat) nor 1 (dog) (GetInfoFromPetFile 0x00419FB0); so the plug-in never meets a breed it lacks. A pet with a newborn (a second portrait in the file) gets a warning (63).
- The picture dialog starts in `PetzPix`, for a live pet's wallpaper in `Resource\Wallpaper`. A wallpaper is a BMP of 17 to 256 colours (60, 61).

## 3. Templates

`Templates\<folder>\<name>.html`, code page 1252. The first line is exactly `<!-- #PublisherTemplate V1.0 ->`. Then the wizard's pages, then
`<DEFINE_FILE name="MAIN">` ... `</DEFINE_FILE>`: the page to be made (only the first one is written). Beside it: `images\` (copied), `_default_\` (the pictures shown before one is
chosen), `_preview_\` (a finished example). The last two are not copied, nor are `.html` files beside the template.

| Tag | Attributes | Control |
|---|---|---|
| `PAGE` | | a step |
| `INSTRUCTION` | text, style, indent | text to read |
| `SEPARATOR` | | 20 pixels more above the next control |
| `ENABLE_GROUP` | text, enabled | a check box; off: what is in it gives nothing and is not asked for |
| `TEXT` | name, numLines, text | an edit box |
| `IMAGE` | name, source, petzPickerLink | a picture |
| `PETZ_PICKER` | name, publish, imageLink | a pet; `publish="TRUE"`: makes a `.ply`, `imageLink` names the IMAGE that is its wallpaper |
| `LINK` | name, text, address | a link |
| `CHOICE` | name, label, choices | a list: `"Small\|400,Medium\|500,Large\|600:1"`, `:n` the default from 1 |

Between a tag and its end stands what it gives. In it and in the page `{name}` is a control's output and `{name.field}` one of its fields:
TEXT text; IMAGE source; LINK text, address; CHOICE choice; PETZ_PICKER petName, filename (the name with `_` for blanks), numPets. An unknown name gives nothing in the page, and stays as it is
within a tag. A control without such text gives its plain value; a LINK `<a href=..>`.

Until a step has been shown, its controls have no window and give their defaults (a TEXT of a step never shown gives nothing and is saved as empty).

## 4. Sessions: `Publisher Sessions\<name>.wiz`

A string is s32 length + bytes (code page 1252, no NUL). No header.

| Field | |
|---|---|
| string | the template: `templates\<folder>\<name>.html` |
| each control, in the template's order | TEXT: string. LINK: two strings, text and address. CHOICE: s32 index from 0. IMAGE: string, the picture's path (one that is gone: the default stays). PETZ_PICKER: string, the pet's name, `__NONE__` for none. ENABLE_GROUP: s32 0/1. INSTRUCTION: nothing |
| string | where the page is written |

## 5. The page's files and the `.ply`

In the folder: the template's `images\`..., the chosen pictures (a BMP as `.jpg`), `<pet>.ply`, the page. Two pictures of the same name: the later one wins.

`.ply` (PlyTOCwrite 0x0041E9A0), all integers little-endian:

| | |
|---|---|
| `\0plyHed\0` | |
| s32 | size of the whole file |
| s32 | number of files n |
| n times | name, NUL, s32 size |
| n times | the file's bytes, `\0plySep\0` |
| `\0plyEOF\0` | |

The files: `<pet>.pet` as it is in `Adopted Petz` (**an ordinary Petz 4 pet file**), then for each worn garment that is not in STRING 55 (the clothes the player came with)
`<STRING 1002 of its .clo>.clz` and its BMP textures, then `wallpaper` (a BMP) if there is one. The page shows it with

    <EMBED src="<pet>.ply" TYPE="application/x-PFM Plugin" width=400 height=400 units=pixels>

The 13 shipped `.ply` files are written back byte for byte; they hold garments that STRING 55 has since listed.

## 6. The live pet in today's browsers (PORT)

`npPetz.dll` is a Netscape plug-in that no current browser loads. With "For today's browsers" the page is changed in three places (`modernPage`):

1. `<EMBED ..>` becomes `<canvas data-ply="X.ply" width=W height=H>`, `<script src="X.ply.js">` and `<script src="petzplayer.js">`.
2. The sentence that sends the visitor to the plug-in's download is taken out.
3. Names of pictures are written in the case of the file (web servers tell the cases apart).

`X.ply` itself stays in the ZIP, byte for byte the original format, so the pet can be taken out of a page again.

- **`X.ply.js`**: `(window.PetzPly ??= {})["X.ply"] = "<base64 of X.ply>"`. A script, because a page opened from a folder (`file://`) may not read files.
- **`petzplayer.js`**: `plyloader.js` with an archive in it: base64 of raw deflate of: s32 length of the index; the index, JSON `{modules, files}`, each name -> `[offset, length]`, offsets from the index's end;
  the data. `modules` are the port's own files, importing each other as `petz/<file>`: the loader makes `blob:` addresses and an import map of them. `files` are what `fetchBuf` is asked for.
  Needs `DecompressionStream('deflate-raw')` and import maps. A server whose Content-Security-Policy forbids `blob:` or inline scripts stops it.
- What goes into the archive is found by starting the player once and noting what it asks for, plus every sound of the pet's and the toys' banks. The engine's modules keep files once loaded,
  so this needs fresh modules each time: `plyworker.js`, a worker per page.
- About 14 MB on the web space, 10 to 11 MB in the ZIP: animations of the species 4.4, sounds 4.2, code 0.8, the rest breed, toys and film strips.
  **These are the game's own files, under its copyright.** Who puts such a page on the web puts them on the web.

**The player** (`plyplayer.js`) is this port's Petz 4 engine in a Playpen without carrying case, menu and help line. From the plug-in (Area_Plugin): the `.ply`'s wallpaper; a Milk Bottle,
for a dog the Rubber Star Ball, for a cat the Yarn Ball; one pet, already there.

Where the toys lie (addresses of `npPetz.dll`, the same on both discs): Area_Plugin's InitArea 0x100DEEC0 makes all three, new, by their names (vslot 0x20: no record of a saved toy, so each gets its own adjectives), at (20, 20), (40, 40), (60, 60). When a pet
has come (0x10002AB0: the page's window becomes the game's, SetShlRect 0x100CDEE0 to its client size; 0x100DFBD0: the pet goes into the area) 0x100DFA80 gives each a new place, in the order bottle, star ball,
yarn ball: 0x100DF9A0, the middle at x = w + (rand >> 2) % (W - 2w), then y = h + (rand >> 2) % (H - 2h), for a toy of w x h in a window of W x H, so all of it is seen; (0, 0) without a
draw if the window is no larger than two toys. The ball that is not for this pet goes to the case ("Crib") but draws too. `placeToys`; `tools/emu_plyplayer.py` runs the plug-in's
own code beside it. PORT: the plug-in has done the same once before, at the start, in a window as large as the screen's work area (0x100DF068, 0x100E2CE2); those six draws are left out.

The hand: the plug-in asks Windows for the mouse at every frame, wherever it is on the screen (0x100E1F5E GetCursorPos, less the window's place). PORT: a page is not told where the mouse is until it
moves over the page, and on a touch screen never; until then the hand is at (0, 0), and the pet may go to that corner. From the first event on it is followed over the whole page, not only over the picture.

Different from the plug-in:

| | Plug-in | Port |
|---|---|---|
| Engine and breeds | Petz 3 | Petz 4 |
| Area | 1024 x 768 behind a smaller window | as large as the picture in the page |
| Window | under 200 x 200 it never comes to life (0x10002AFB) | any size |
| Start | a still picture until a click, if there are several | by itself; one live pet a page (no template has more) |
| Sound | at once | after the first click (browsers ask for that) |
| Time | | the clock stands at the pet's last outing + 60 s, so it is met as it was published, not neglected |
| Clothes | from the `.ply` or its own 30 | from the game's files in the archive; the `.clz` in the `.ply` are not used |

A `.ply` made after a preview holds the pets of before too (OB-626). The plug-in shows the first; this player takes the last, the one the page is about.

Nothing is saved: each visit begins with the published pet. A hidden tab stops the frames. A pregnancy or a newborn is dropped.

## 7. Kept bugs

OB-626 to OB-628 in `orig_bugs.md`. Smaller things, kept as they are: same-named pictures overwrite each other; the page names no character set; text is not escaped, so HTML typed into a box works;
a `{` without `}` takes the rest of the line; a wallpaper chosen in the wizard is not converted.

## 8. For the modern version

- `tools/publisher.py` / `faithful/publisher.js` need only a host with `exists`, `pets`, `text`, `files`; the result is a plan (copy, jpeg, ply, text) that any store can carry out.
- Sessions are the original's bytes; keep reading them. A `.ply` from anyone's old page can be read (`readPly`), and its pet put into `Adopted Petz` as it is.
- `createPlayer` / `stepPlayer` take any `io`; a modern version can load the archive's files from a server one by one instead of 10 MB at once.
- Worth improving there: several live pets a page, `<meta charset>`, https links (OB-627), a smaller archive (sounds as Opus).
