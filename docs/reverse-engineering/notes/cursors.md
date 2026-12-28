# The game's own mouse pointers

`tools/cursors.py` (the pictures), `tools/cursorsprite.py` = `faithful/cursorsprite.js` (XCursor), `faithful/cursorimage.js`
(the page). Tests: `python tools/emu_tests.py xcursor`, `python tools/cursors.py --check`, `tests/cursors.test.mjs`.

## The resources

98 GROUP_CURSORs (1000 + CursorType) in `Petz 4.exe`, one CURSOR each; no other module has any. All alike: 32 x 32, 1 bit, black and
white, a hot spot in the first 4 bytes, XOR bitmap then AND bitmap, bottom up. No pixel has AND 1 and XOR 1 (inverted).
`--check` loads each through Windows (the exe mapped as data; nothing of it runs): hot spots and both bitmaps are the same.

Types 0..7 are the poses: 0 pointing, 1 a hanging hold (a pet or a mouse), 2 / 3 petting (2 fingers down, 3 scratching), 4 pinch
(the default grab), 5 fist (most toys), 6 beckoning thumb, 7 the flat hand over the pet door. 20.. to 385 are the frames between.

Loading: `LoadCursorA(shl+0x4A0, 1000 + type)` at every change (Windows shares the handle). Types -100..-95 are Windows' own (jump
table 0x00434E68): arrow, hourglass, WE, NS, NWSE, NESW arrows.

## XCursor::ChangeCursorImage 0x00434D10

Nothing happens while: +4 is set (Override 0x00434B70 / Restore 0x00434B90: no caller in the exe or a DLL); the game is not
in front (shl+0x28 = 0) or minimized (+0x29), unless in mode 5 (Desktop); the type is the one last set (+0x120); the screen saver runs
(+0x2B); LoadCursorA finds nothing. Then:

1. `SetClassLongA(hwnd, GCL_HCURSOR)`: from the next mouse move Windows shows it over the window.
2. Mouse outside the playpen (+0x2AC): done, **+0x120 stays** (the same type is set again next time).
3. `SetCursor`, +0x4C4 = the handle (no reader), +0x120 = type. In mode 5 SetCursorPos(GetCursorPos).

The stack goes on running when nothing is shown: an animation is not made up for later. WM_ACTIVATEAPP jumps to type 0.

## Who picks

| What | Where | Pointer |
|---|---|---|
| start | InitCursorSprite 0x005334D0 | 0 |
| no button down | CursorSprite::RunUpdate 0x00533658 | back to 0, through the frames |
| a toy, the case taken | AlpoSprite::RunClicks 0x005213CD | 0, then to GetGrabCurs (vslot 0x180, +0x366C): 4, or 5 from most toys' ctors. No class overrides it |
| a toy from a closet | Sprite_TClo / CClo::RunClicks 0x00565A0C / 0x005600DC | the same |
| a closet loads its shelf | 0x00566370 / 0x00560A40, shl+0x2C4 | hourglass; DoDrawFrame 0x0056F4CB puts 0 back at the frame's end |
| a snowball made | Snow Scene.env 0x100016A1 | to 5 (**was missing in the port**) |
| a pet / mouse held | StateHeld 0x004A416F, DoMouseDangling 0x005483F6 | 0, to 1 |
| petting | UpdatePettingCursor 0x00551D30 | sequences 0xA, 0xB, 0xE by region and mode |
| double click | RunUpdate 0x00533608 | sequence 0xF |
| wiggled treat | HandleCursorWiggling 0x00533800 | sequences 0x11..0x14 |
| over the case's pet door | Sprite_Door 0x0056206A | to 7 and back |
| Genie Lamp, Confetti Ball | their DLLs | sequence 0xB; to 0 |
| Petz II / 3 import done | WM_COMMAND 0x004746A8 | 0, forced (**was missing**) |

Spray bottles, brushes, bottles and the Paint Can have no pointer of their own: grab type 5 like other toys. Case buttons, the menus
and dialogs change nothing; Windows shows its arrow over them (the disabled window, the menu loop). Going to another area sets no
hourglass; the splash does (0x00486C52), as does Desktop's entry (0x0052B045, not built). Hidden (ShowCursor 0x0052C6E2) only by
the screen saver, not built. CreatePet's hourglass (0x00542577, Dogz / Catz 1.0 imports) is not ported, like the imports.
The Bubble's vslot 0x2F0 (Surprise.toy 0x10001B20: pop, pointer to 0) and the Editor's uses have no caller in the port's scope.

## PORT

- The page sets the class's cursor as the canvas' CSS `cursor` after every frame. So the closets' hourglass, which lives inside one frame,
  is never painted, and the hand which SetCursor flashes over an open dialog until the mouse moves is not shown.
- A CSS cursor is not scaled with the canvas: on a page narrower than 1024 pixels the hand looks big; its hot spot is right.
- A page cannot move the mouse (SetCursorPos: a tugging pet, a swatting cat; as before).
- `data/cursors.json` is new: `python extract/extract.py --cursors` in a checkout whose assets are older. Without it the
  browser's arrow stays and the console says so.

## Checked

- `xcursor`: XCursor's code with its real ChangeCursorImage (LoadCursorA, SetClassLongA, SetCursor stubbed) against both languages, with
  random window states, mouse positions, playpens and types: every field, every image asked for, +0x120, the class's cursor.
- The page in headless Edge: idle 0; a Toy Closet hoop 0, 40..44, 5 and 60..62, 0 on release; the double click's 14 frames; no change with
  the window inactive; in the Snow Scene a snowball dragged out of the snow 0, 40..44, 5, let go 60..62, 0; Windows' arrow over an open dialog. A screenshot has no mouse pointer in it, so the hand was seen on a contact sheet (`--sheet`), not on the page.
