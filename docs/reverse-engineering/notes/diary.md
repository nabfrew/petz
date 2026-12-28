# The Travel Diary (Petz > Travel Diary, WM_COMMAND 20034)

`tools/diary.py` = `faithful/diary.js`; the window `faithful/dialogs.js` diaryDialog; The behaviour a
modern version needs is in ../shell.md 8.4; here is where it comes from and how it was checked.

## Code

| VA | What |
|---|---|
| 0x00485910 | `DoTravelDiary`: refuses while `shl+0x4D8`; `new TravelDiary`, the file read (ifstream), DialogBoxParam(191, the diary); OK: the file written |
| 0x00485B1A..0x00485B75 | the writing: int32 pairs, then exactly 2 x pairs pages, eight zero bytes for one that is not in the list; a longer list is cut |
| 0x00484310 | read: int32 pairs, 2 x pairs `DiaryInfo::StreamIn` 0x00533170 (out: 0x00533130) |
| 0x00484770 | `TravelDiaryDlgProc` |
| 0x004844E0 | `ChoosePicture`: GetOpenFileName, flags 0x180E, folder `dlg+0x62` (at first `<exe>\PetzPix\`), then the last one used |
| 0x00484400 | `DrawDiaryBitmap`: BITMAP 514 for an empty path, 513 when `OpenDIB` 0x00411450 fails |
| 0x00489CB0 | `PaintDIBToDlgItemHANDLE`: the item less 2 pixels on each side; EStretchType 0 (natural size, centred) or 2 (to fit) |

**TravelDiary** (0x14 bytes, vftable 0x0059A7C4): +4 pairs, +8 the pair shown, +0xC dirty, +0x10 the first page.
**DiaryInfo** (0x24 bytes, vftable 0x0059D5A8, a TextInfo itself): +4 / +8 the comment, +0xC a second TextInfo: the picture's path,
+0x18 / +0x1C previous / next, +0x20 "the picture was changed", +0x21 "the edit was changed" (EN_CHANGE; WM_SETTEXT sends none to a
multiline edit). Neither flag is ever cleared.

The DlgProc's statics: travelDiary 0x006423E0, leftSide 0x00641CAC, rightSide 0x00641E78, leftPicked 0x00641D40, background
0x00641B9C, dialogFont 0x00641E7C (WM_SETFONT's: the template's MS Sans Serif 8). **travelDiary is set only while it is NULL
(0x004849E2..0x004849F7) and nothing ever clears it** (no reference outside the proc): OB-623.

The MoveWindow tables at 0x0059A680 (WM_INITDIALOG) are used only when the window comes out wider than 0x240 pixels: large fonts.
The port has small fonts, so not these.

## Pictures

- StretchBlt in the DC's default mode, BLACKONWHITE: source pixels that fall together are ANDed. A picture made smaller gets
  darker and its colours odd (dithered ones most). That is the original's look, not a fault of the port.
- Which source pixels fall together was measured on this computer's GDI: destination d of m ends with source
  floor((2d + 1) n / 2m) of n, and takes those since the one before; the last ones go nowhere. The same for both directions.
- PORT: a palette display (8 bits a pixel) is not modelled; a top-down BMP is taken as an ordinary one, a compressed one is not painted.

## Checked

- `python tools/emu_tests.py diary`: the original's DlgProc run whole under Unicorn on 200 random files with up to three openings
  each, every page number, text, picture, button, answer and the file written compared with the Python and the JS (0 differences);
  DrawDiaryBitmap's GDI arguments for 200 random sizes; `draw_picture` against this computer's GDI pixel by pixel (1 to 32 bits).
- `tests/diary.test.mjs`, and a session with the second opening, a quit and Cancel's question (`tools/fixtures_diary.py`).
- **OB-623 in the running original** (the run copy on Windows 11): "first" typed and OK; opened again, "second" typed
  before it and OK: the file still says "first" only, and a third opening shows "secondfirst". Its window looks as the port's.
- Not compared with the running original: the other commands (they rest on the emulation of its code).
