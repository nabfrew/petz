# The tips bar: BannerSprite

Port: `tools/banner.py` = `faithful/banner.js`;; bugs OB-230, OB-231.
"Banner" is the original's word; General Options calls it "Show On-screen Tips" (box 1021).

## Life

- Oberon::InitOberon 0x00549150 makes it at 0x00549357, after g_Hart and before the areas: ctor 0x0052D220,
  g_BannerSprite 0x00643420, InitBannerSprite 0x0052D430 (id GetNewSessionID(0x3E8), EType 4), two lists loaded:
  `BCycle_Global.txt` (24 tips; static s_BCycle 0x006433D0) and `BEvent_Global.txt` (its own +0x3650). It goes
  into the Crib. No draws.
- Area::RunUpdate 0x005272C0, after the children's RunUpdate: option on and the bar elsewhere -> MoveAlpoToHere;
  option off and the bar here -> the Crib. TransitionArea::RunUpdate 0x0052A210 has no such part, so a
  transition has no bar (the bar stays in the area left) until the next playscene's first RunUpdate.
- The option is g_ShlGlobals+0x385, registry "Want Banner Help", default 1. GeneralDlgProc 0x0047AF88 writes it.
- With the option on, DoDefaultPhysics 0x00524458 takes the bar's 35 rows (0x23) off the playpen's bottom:
  toys land above the bar. (`Services.taskbar`; it was always False in the port before.)
- z is 30000 (+0x3B70): in front of everything. Not grabable, a click does nothing. No sounds.

## Which tip

RunAlways 0x0052D7F0, each frame:

1. `BannerAble::s_BEvent` 0x0062CFC0, the one waiting event (a later write replaces it: no queue, no
   priorities), is taken when the timer is under max(1, duration - 28) and GetCanIShowThis. It is then marked used
   (its type -1).
2. Else the timer counts down. A new tip blinks for 4 frames: hidden, shown, shown, hidden.
3. At 0: the next tip of the cycle for which GetCanIShowThis holds and `(rand() >> 2) % one_in == 0`. When the
   index is 0 the list is shuffled first (24 swaps, 48 draws). After more than 4 x 24 tries: the first one.

GetCanIShowThis 0x0052DC80: the line's retail (1 / 2: shl+0x30 set / clear), product (shl+0x278) and place
(1: a playscene, 2: the Adoption Center, 3: the Toy Closet; shl+0x274) numbers; -1 in any: never. It calls
time() three times and drops the results (an expiry date that was taken out, it seems).

The first pick comes before the first RunUpdate has set the rect, so its size shrinks to 12 against an empty
rect; RunUpdate's GetNewPointSize lets it grow back.

## The files

`BEvent_<base>.txt` / `BCycle_Global.txt`: text, a library name (always `X`), then up to 14 numbers: type (0 text,
1 bitmap: none in the data), retail, product, place, 7 unused, one-in, duration, unused; tab-separated. One stack
Banner is reused for all the lines of a file, so numbers missing from a line are the previous line's.
AddBannerDataToBArray 0x0052D5F0. The text is shown as it is: no substitutions; `&` as in OB-200.

- OB-230: a last line with no newline after it is lost. In the game's data: one message of each of the three
  Message Bottles (5 of 6 left; the bottle's `rand() % count` is over 5).
- OB-231: the Glasses' line lacks the tab after its text; it can never be shown but takes the place of the event
  waiting.

## Who writes s_BEvent

| Who | Line |
|---|---|
| ToySprite::RunClicksGrabbed 0x00567E00, ToySprite3D's 0x00568A30 | the toy's 0 |
| Sprite_CClo / TClo RunClicks (an item out of a closet) | the item's 0 |
| Sprite_Bttl 0x00572670 | the bottle's +0x3C70 |
| Candy Hearts RunUpdate 0x100013A0 | the heart's +0x3C74, a frame after its grab |
| Circus Cannon RunClicks 0x100019A0 | its 1 (state 1, not on the fuse), 0 (other states) |
| StateExitPetDoor 0x004A2DC0 | the breed's: a purebred's 0 (no draw), a mixed one's `rand` |
| DownloadArea::CreateHostCharacter 0x00529AC0 | the host's, `rand % count` |
| HandlePetting 0x004BC2CC | global 0 |
| PlanTrickPreWait | global 1..5 |
| HandleCursorWiggling | global 6..10 |
| GoalTrainTricks | global 11, 13 |
| LearnTrick, LearnByReinforcement | global 14 |
| EventDisciplineToy 0x0049DF40 | global 15 |
| StateWaitBehindPetDoor 0x004A2614, PlanActNeglected | global 16 / 17 |
| StateDropped 0x004A58FC, 0x004A540E | global 18, 19 |
| DoMouseMightComeOut 0x004C8CCB | global 20 |

None of them tests the option. Pig.dog 0x10002570 overrides EventDisciplineToy (global 14 there); the port has
no per-breed override of it (TBD in `tools/goalevent.py`).

## Draw 0x0052E0B0

The whole bar whatever the clip: the rect in COLOR_ACTIVEBORDER, all but its top 3 rows in COLOR_ACTIVECAPTION, the
text centred on that in COLOR_CAPTIONTEXT, opaque on the caption colour, 12..24 pixels high ("MS Sans Serif" up to
16, "Times New Roman" above, not bold)
(GetNewPointSize 0x0052DD60: from the last tip's size, down or up). The colours go through
GetSysColorIndex 0x00415470 (4 bits a channel, sITable).

PORT: the three colours are the user's Windows settings; the port has Windows 98's defaults (C0C0C0, 000080,
FFFFFF -> 0x07, 0xF3, 0xF6). The widths of the text are Windows 11's (`tools/textdraw.py --measure`).

## Dead code

SetBannerTimer 0x0052D3E0 (vslot 0x2DC), SetBanner 0x0052DC00, LoadGlobalBCycles 0x0052D4A0: no callers.
GetNewFilmstrip 0x0052DF40: only for a bitmap tip, which no file has.

## Checks

- `python tools/emu_tests.py banner`: the original's AddBannerDataToBArray on all the game's lists and made-up
  ones, then 10000 frames of RunAlways, RunUpdate and Draw against `tools/banner.py`: tip, timers, size, rand state, dirty
  flag, rect, GDI calls. The text widths are the port's own table there, and AlpoSprite's parts are stubs.
- Session fixtures with the bar on: `tools/fixtures_banner.py`. All other session cases turn the option off in
  their registry (`tools/gen_sceneanim_fixtures.py`), so their streams did not move.
