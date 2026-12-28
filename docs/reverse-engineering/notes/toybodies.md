# The toys under emulation

`tools/emu_toys.py` (the emulator's and the Python side) and `tools/emu_toys.mjs` (the JS
side) run the original's toys and both ports side by side under the same random input. Test
`toybody` of `tools/emu_tests.py` (`EMU_TOYS="Music Box,Cheese"` for some); alone:
`python tools/emu_toys.py [TOY...] [--n SEEDS] [--seed0 N] [--ticks N] [--jobs N] [--nojs]`, `-v`
prints one case tick by tick.

## How

Not single bodies with stubs, as `emu_plans.py` has it for the pets: the whole toy lives. The DLL
(`*.toy`) is mapped above the exe's image, relocated and its imports bound to the exe's exports by
ordinal; its DllMain, ctor, `InitToy`, filmstrips, sound list, `Host` and physics are the original
code. `Oberon::Run` 0x0054A260 runs it tick by tick. The scene is a Family Room without its props and
toys, with walls (its own `SetAdjRegion` rects) and, added, earth to plant in. The port runs the same
in `SceneRun`.

- **Input** (`script`): presses, right presses, double clicks, drags at several speeds, releases over
  another toy, clicks on a toy's own parts (any field that is a rect: lids, buttons), arrow keys for
  the Red Toy Car; one case in three also calls `SetUsed` (by another sprite, as a pet does),
  `PlayFoleySound` and `SetVelocity` from outside. Half the cases have a second toy, `PARTNERS` those
  that belong together. One case in five of a DLL with several classes starts with another class.
- **Compared after every tick**: each toy's rect, z, filmstrip (frame and the rest of its stack), the
  list of what it hosts, every port field named after an offset (`s3BD8`, `f3667`, ...; doubles bit
  for bit) or whose comment in the class's constructor gives one (`v['level'] = 5  # +0x3C80`), the area's and the Crib's lists in order, the `rand()` state, and in order every sound,
  sound stop and event to the pets with its arguments. Freed toys must be freed on both sides.
- **Replaced**: `XSoundPlay` (index 0x00467510, file 0x00467AF0), the stops, `PushEventToAllPetz`
  0x0054B3B0 are recorders; `FixStage`, `XStage::DrawSprites`, `XCursor::ChangeCursorImage` do
  nothing; `CDataFile` is a dictionary. `fsin` / `fcos` / `fpatan` go through `tools/fdlibm.py`, the
  ports' own (their last bits differ from the x87's). The clock starts at 10:59:57.
- The DLL's basic blocks run are counted: the test prints the share of its instructions and the
  virtual functions never entered.

## Port bugs found (fixed in Python and JS)

| where | what the port did | seen by the player |
|---|---|---|
| `Oberon_NumberSprites` 0x0054A160, after every AddAlpo 0x0054A46B, MoveAlpoToHere 0x0054A5F8, MoveAlpoToHost 0x0054A639, MoveCase 0x0054A677 | numbered the sprites at the start of a tick only | a toy taken out of a box, or let go into a basket, collided for that tick by its old place in the order |
| `Host::FixZOrder` 0x0053E260 | took `GetAddH` 0x00523B60 as 0; it is the distance of a toy in the air to the ground under it | a thrown toy drawn behind (or before) what it flies past |
| the same, 0x0053E46F | did not sort the children of a host | the order of what lies in a basket |
| XBallz ctor 0x00429159 | +0x9A1C 1, not 6 | ballz toys and **pets** held by the cursor tilted six times too far when it moved up or down |
| Candy Hearts.toy 0x1000125B | adj 6 always 7; it is 7, 0 or 4 by the heart | the hearts' three flavours tasted alike to a pet |
| Milk Bottle.toy, vtable slot 0x3C | `Sprite_Milk`'s hold point; the DLL has AlpoSprite's | the bottle hung from its teat, not from its middle |
| Pirate Flag.toy 0x100013E0 | `InitToyExtraCode` missing (two draws) | pets took no interest in the flag; other random numbers after it |
| `AlpoSprite::SetUsed` 0x00522A70, `SetGrabbing` 0x00522860 | did not take the toy out of the user's hand (`s_UserGrab` stayed) | a cat that bats a toy held in front of it did not knock it out of the hand, and nothing else could be picked up meanwhile |
| `Sprite_Pres` ctor 0x0057DB90 | the Surprise baskable and holeable | it could be put in the Wicker Basket and down the rabbit hole |
| `GetSpeed` (slot 0x280): Red Toy Car 0x100012B0 10.0, a bubble 0x10001240 and a flower 0x100012C0 1.0 | the physics (0x005242D1) read +0x3BD8 instead | toys came to lie on the car, on bubbles and on flowers, or were lifted by the car going past |
| `Area::Area` 0x00526D8E, 0x00526DB1 | the area's 31 regions merge rects as a sprite's do (threshold 2000); theirs is 0 | clocks and pictures hung in the air across the window of the Family Room (Kitchen, Back Yard, Arabia, the closets: other gaps); the Back Yard's earth (2) and scratching places (9), Snow Scene's 12 a little too large |
| `UpdateFilmstripAndRect` 0x0052219F | a hosted toy's new frame made only some hosts call `FixRects(1)` | toys played on in the basket, treats in their boxes: sticking out of it |
| `Sprite_Bask::FixRects` 0x0057058B | its argument is set to 1 when the basket moved | toys in a basket carried about not pushed back inside |
| Diamond.toy 0x100012B6 | sounds 1..3 as the other gems; 0..2 | the wrong clink |
| `Sprite_Stol::RunUpdate` 0x005818FC | a lifted stool's two ledges lie along the whole bottom row; they are one pixel in the corner | a toy or pet at the bottom of the screen could land on the ledge of a stool that is being carried |
| `SmoothPolarOffset` 0x005264C3 | left the grab rect where `ClipToPlaypen` put it; it is moved by the step once more | a tumbleweed or bubble rolling along the edge of the screen: the place to take hold of it a few pixels off |
| Xmas Tree.toy 0x100011FF | +0x3663 not cleared | the tree could be stood on a ledge (a window sill) |

The DLLs with a `FixRects` of their own (Goldfish Bowl, Treasure Chest, Marble Vase, the Xmas boxes) showed no difference.

`tools/cursorsprite.py` also read the mouse buttons as up in a scene run without a session (fixtures
only; the page always has one): the cursor's animation went back to the hand under a held button.

No new bug of the original's was found; OB-380..OB-389 are unused.

## The playscenes

`tools/emu_scenes.py` (test `scenebody`; alone `python tools/emu_scenes.py [SCENE...]` with the same
options) runs the ten playscene DLLs (`Area/*.env`) the same way: the area is made by the DLL's own
`GetSprite`, `RealInitArea`, `RealGoToArea` (vslot 0x100) and `InitTempAlpo` (0x110), then ticks with
the mouse on its props. The scene's random choices are its own draws on both sides. Compared: as for
the toys, plus the area's own fields (`h930`), and the JS port after the Python one (`sceneLive`).
12 seeds of 600 ticks in each scene (72000 ticks): no difference left. Three bugs, fixed in both twins:

| where | the port did | what the player saw |
|---|---|---|
| Wild West.env 0x10002911, the saloon door's `RunClicks` | "pressed" cleared on the tick after the click; it is cleared when the button is up | the door swung shut under a held button; it stays open until the button is let go |
| Wild West.env 0x10002BE0, the wanted poster | the strip [-1, 0]; coming out of the Crib (`ToySprite::RemInHostExtraCode` 0x00568217) resets it: [0, 0] | the poster missing for the first frame |
| `Sprite_Balloon::~Sprite_Balloon` 0x00570C77 | a balloon burst on the machine did not call the machine again when it was freed | in the Gypsy Circus the next balloon came some ticks too early after a burst |

Left out in the scenes: the toys lying there from the start (`RealFillOnce`), the case, pets and mice,
the travel scenes' host pets (`CreateHostCharacter` answers NULL), everything a session does (exit,
quit, saving), the Adoption Center's counter (no presses there), the closets, the transition scenes
(`*Trn.env`) and the Playscene Editor. Differences ignored: `+0x3B78` (a sprite's index in its host,
which the port reads nowhere), the first 8 entries of the draw rect log `+0x3BA4`, and that the port
drops the handle of a stopped sound (the original stops it again, unheard).

## Not covered

- **Pets.** (Since covered: `pettoy`, `dllplan`, `dllfilter`, toysession.md.) No pet is there: what a pet does with a toy (holds it in its mouth, eats, scratches, wears,
  plays the Music Box's songs to) is entered only through `SetUsed`. The plushes' plans and states, the
  Sled's ride and the Music Box's dances (their classes for pets) are the larger part of the functions
  never entered.
- **Places.** (Since covered: `sessionbody`.) Everything happens in one area: the case, the closets, the scenes' own props (the
  snowman, the snake basket's snake, the cannon's net) and moving to another area are not there.
- **Saved toys.** (Since covered: `sessionbody`.) `SaveToyData` / the instance data are written to a dictionary; loading a toy that
  was saved is not run.
- **Drawing.** Frames and rects are compared, no pixels (`toy3d`, `ballz*`, `yarn` are for those).
- Fields of the port that no name or comment ties to an offset are not compared directly (they show
  only by what they do).
- The cursor's `RunUpdate` runs after the toys here, by the area's order in the game.

The virtual functions never entered in the longest run (145 toys, 6 sessions of 250 ticks each, 116 toys with none), by DLL:

- Auto-Rolling Ball: 10001AA0 10002560 10002A40 10002A50 10002B20 10002B30
- Blue Balloon: 10001220
- Carrot Seeds: 10001640
- Catnip Plant: 100012F0 10001380
- Catz Plush: 10001A80 10001CA0 100020D0 100021F0 100022C0 10002B10 10002DF0 10002ED0 10003210 10003220 100033B0 100033C0
- Cheese: 10001660
- Circus Cannon: 10001C30 10001C80 10001DC0 10001E10
- Confetti Ball: 10001250 10001260 100018A0
- Cuckoo Clock: 10001610
- Desert Tortoise: 10001280
- Dogz Plush: 10001950 10001B70 10001FA0 100020C0 10002190 100029E0 10002EC0 10002ED0 10003060 10003070
- Flowers: 100012C0 100012E0 10001340 100023C0 10002C30 10002CC0 100031B0 100031C0 100032A0 100032B0
- Genie Lamp: 10001D00 10001D10
- Goldfish Bowl: 10002B90 10002C40
- Jack O'Lantern: 10002390 100023A0 100024C0 100024D0
- Love Potion Bottle: 10002010 10002020
- Marble Vase: 10001210 10001220 10001560 10001640 10001770 100017A0 10001A20 10001B00
- Music Box: 100012A0 100012C0 100012D0 10002460 100024E0 10002700 10002B20 10002C60 10002D30 100035E0 10003AE0 10003BE0 10003CE0 10003E20 100041B0 100041C0 10004350 10004360
- Parrot Plush: 10001970 10001B90 10001FC0 100020E0 100021B0 10002A00 10002EE0 10002EF0 10003080 10003090
- Red Toy Car: 100028A0 10003420 10003430
- Sled: 10001B40 10001D60 10002620 10002740 100029A0 10002A60 10003520 10003530
- Snake Basket: 10001230 10001390
- Snowballz: 100021C0 100023C0 100025F0 10002600 10002890 100028A0 10002970 10002980
- Surprise: 10001240 10001250 10001B20 10002B70 10002B80
- Treasure Chest: 10001AC0 10001AE0
- Xmas Light Box: 10001220 10001230 10001240 10001250 10001840 10002320 10002420 10002500 10002900 10002A50 10002E10
- Xmas Ornament Box: 10001200 10001210 100017B0 10001E00 10001F00 10001FE0 10002350 100024A0 10002830
- Xmas Tree: 10001970 10001C10 10001E20 10001F50 10002040 10002310 10002CB0
- Yarn Ball: 100017A0

The same for the playscenes (12 sessions of 600 ticks; most of the last addresses are import thunks and
CRT code):

- Family_Room: 10001260 10001270 10001520 10001A10 10001B00 10001B50 10002390 10002600 10002610 10002B00 10002E00 10002E50 10003250 100033E0 100037D0 100037E0 10003890 10003D40 10003D50 10003D60 10003D70 10003D80 10003D90 10003DA0 10003DB0 10003DC0
- Kitchen: 10001210 10001220 10001750 10001900 10001910 100022E0 100024E0 100024F0 10002B10 10002B60 10003030 10003060 100031D0 100033D0 100033E0 100033F0 10003400 10003410 10003420 10003430 10003440 10003450 10003460 10003470
- Back_Yard: 100011B0 10001200 10001520 100023A0 10002900 10002950 10002980 10002C30 10002C60 10002D10 10003030 10003040 10003400 10003410 100034C0 10003930 10003940 10003950 10003960 10003970 10003980 10003990 100039A0
- Adoption_Center: 10001200 10001210 10001220 10001230 10001240 10001250 10001560 10001840 10001CA0 10001CC0 100022E0 100022F0 10002300 10002310
- Beach: 10001CA0 10001CB0 10001DD0 10002280 10002290 100027B0 10002D40 10003290 10003440 10003670 10003980 10003990 100041F0 10004200 10004210 10004220 10004230 10004240 10004250 10004260 10004270
- Arabia: 100011F0 10001200 10001210 10001760 10001A20 10001A70 10001A80 10001FC0 100021B0 10002230 10002240 100023D0 100023E0 10002410 10002430 10002600 10002610
- Gypsy_Circus: 10001290 10002260 10002270 100023F0 10002550 10002AA0 10002AB0 10002F00 10002F10 10002F20 10003340 10003E70 10003E90 100043C0 10004540 10004600 10004610 100047A0 100047B0 100047E0 10004800 10004B90 10004BA0 10004BB0 10004BC0 10004BD0 10004BE0 10004BF0 10004C00 10004C10 10004C20 10004C30
- Snow_Scene: 10001210 10001220 10001230 10001830 10001A00 10001B10 10001E30 10002220 100026F0 10002700 10002710 10002790 10003700 10003790 10003820 100038B0 10003960 10003980 100039B0 100039E0 10003DA0 10003E30 10003E90 10004300 10004390 10004470 100047B0 100048F0 10004B30 10004CC0 10004F50 10005020 100052D0 100053C0 100054F0 100058D0 10005970 10005980 10005AA0 10005AB0 10005B10 10005B30 10005EC0 10005ED0 10005EE0 10005EF0 10005F00 10005F10 10005F20 10005F30 10005F40 10005F50 10005F60 10005F70 10005F80 10005F90 10005FA0 10005FB0 10005FC0 10005FD0 10005FE0
- South_Seas_Island: 10001210 10001220 10001340 100014A0 10001640 10001650 10001660 10001BF0 100021F0 100022D0 10002810 10002990 10002CB0 10002CC0 10002E70 10002E80 10002EB0 10002EC0 10002EF0 10002F10 10002F60 10003510 10003520 10003530 10003540 10003550
- Wild_West: 10001210 10001370 10001670 10001840 100018A0 100018B0 10001D70 100022F0 10002320 100026D0 10002AC0 10002FA0 10002FB0 10002FC0 10003040 10003A70 10003FC0 100044F0 10004670 100046F0 10004700 10004890 100048A0 100048D0 100048F0 10004AF0 10004B00 10004B10 10004B20 10004B30 10004B40 10004B50 10004B60 10004B70 10004B80 10004B90 10004BA0 10004BB0 10004BC0 10004BD0 10004BE0 10004BF0
