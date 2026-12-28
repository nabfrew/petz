# The hand, the cursor, the mice, the heart and holes under emulation

The original's own code, run by Unicorn, beside `tools/` and `faithful/` for the exe's small sprites and for what the
user's hand does. Tests: `tools/emu_hand.py` / `.mjs`;

| Test | The original's side | Compared |
|---|---|---|
| `xcursor` | XCursor alone: random calls of its stack and Update | every field, the stack, rand() |
| `hartlive` | Sprite_Hart by its ctor and InitHart, started, clicked, let run out | fields, strip stack, events, rand() |
| `diglive` | Sprite_Hole and Sprite_Dirt with toys buried, dug up, taken out by hand, holes freed | the toys' and hosts' fields, children, area list, events, rand() |
| `micelive` | the five mice by their ctor and InitMouseSprite 0x00547780, two or three lairs, up to three toys, the cursor sprite, the mouse of the user; Family_Room, one session in four the Kitchen at tick 0x41A0 (cockroaches) | each mouse: rect, z, adjectives, states, biorhythms, its fields from +0x3D68, target, holder, script VM with stacks and fudgers; lairs, toys, cursor, area list, events, rand() |
| `cursorlive` | CursorSprite::RunUpdate 0x00533570 with wiggles, stillness, double clicks, held toys and mice | samples, counters, XCursor, events, rand() |
| `dresshand` | a dressed pet drawn by the original; HitTest 0x0042D3D0, HitTestForClothes 0x0042D500, HitTestDistance 0x0042D6A0, GetBallSize 0x0042A050, RemoveItemFromPet 0x00405B50, PutOnNearestEmptySlot 0x00405940, WhichRegionBeingPet 0x00551750 | the picture, 16 points a frame, what comes off or goes on, both clothes lists, the draw rect, the region of every ball for cat, dog and neither |

A mouse is ticked by Oberon::Run 0x0054A260, as in the game. The input of the sessions sets biorhythms and the hole counter
+0x3D70 now and then: left alone the mice mostly sit in their hole.

Ten sessions (seeds 40..49, 4685 frames) brought the mice into states 1..7 (out of the hole, running, sniffing, looking round,
hanging from the hand, falling), exploring and fleeing, with two toys carried; the cockroaches into 1, 3, 4 and 6. Never
reached: PlayDead (8, a pet's doing) and MightComeOut (2) of a cockroach.

## Port bugs found (both twins, fixed)

| Where | Was | What the player would have seen |
|---|---|---|
| Host::RunClicks 0x0053D0E0, through 0x00521210 | a hole never passed a click on | a toy lying in a hole could not be taken out |
| Host::RunUpdate 0x0053D1B0 | a buried toy's RunUpdate ran | buried toys moved, drew rand() |
| Host::RunClicks 0x0053D0EA | a closed host (EOpen 0) passed clicks on | toys taken out of closed ones |
| ~Host 0x0053CB20 (0x0053CC39) | a hole that goes left its toys behind | |
| Host inside a toy, 0x00521FE7 / 0x00522057 | adding or taking a child did not run the outer host's FixRects(1) | the thing sat beside its place for a while |
| GetAlignment 0x00427DE0 | another number than the table's 9998 for a mouse's or toy's frame | |
| MouseSprite ctor 0x00547300, 0x0054730A | swing length and its automatic change left at the pet's | a mouse hanging by its tail swung wrongly |
| the mouse's first BallStates | the LNZ's scales; the original leaves 0 until UpdateFudgers | first frame |
| Oberon::MoveAlpoToHere 0x0054A5D0 / MoveAlpoToHost 0x0054A610 | mice not numbered again | order of GetIsBefore in that frame |
| throwMe 0x0045F086 | tilt and roll fudgers kept running | |
| InitializeThrowRequest 0x0045C030 | switched off for mice and 3D toys | a mouse that is let go now flies on with the hand's speed and straightens |
| MapFromUBall 0x0045D500 | the ball itself; ScriptSprite's answers 0 for every one, only PetSprite has a table | a mouse at the horizon was pushed down by its paws, up to 6 pixels off |
| BumpAnyToys 0x004CB560 (0x004CB5DD) | the margins swapped: 10 unless in MightComeOut, then 15 | a mouse running along a toy pushed it too seldom |
| ~XSmartObject 0x004291E0 | a mouse's target, holder and tracked sprite outlived the sprite. HandleSpriteDestroyed 0x005487D0 can choose the same toy again, for it is still in the area | a mouse on its way to a treat that was put back into its box went on to nothing |

No difference in XCursor, Sprite_Hart, CursorSprite, the hit tests and the clothes.

## Lessons

- The mouse finds its holder by session id in g_Oberon's lists, so the cursor needs InitCursorSprite 0x005334D0 and a place in
  the area. Without it a caught mouse hangs from nobody.
- g_BannerSprite 0x00643420 is read (+0x3650) when a cockroach comes out: an empty one will do.
- g_ShlGlobals+0x274 must not be 0, or a mouse that reaches its goal turns bold.
- The cursor is a sprite of the area's list. FixZOrder 0x0053E260 does not compare a pair whose rects overlap (0x0053E31E),
  so a cursor over a mouse can hold it behind another one.  `micelive` leaves a session at the first frame where only an order parts, and prints its seed.
- A mouse's head tracking only aims fudgers which UpdateFudgers mode 1 never reads (mice.md): left out.

## Not covered

- (The cursor's picture, XCursor::ChangeCursorImage 0x00434D10: ported since, cursors.md.)
- The Bug Barn (it needs a whole session; its only effect on roaches, SetVal, is among the inputs) and the Yarn Ball with mice.
- A mouse and a pet together (AttachSprite of a mouse, PlanStalkAttack); the hand on a living pet is the test `petlive`'s.
- Clot::DropOnPet 0x00573840 was read against the port, not run: only PutOnNearestEmptySlot below it.
- "Host Hole 2000's OnceOnly", which a hole writes to the registry, is not ported.
- The mouse's and dirt's pixels.
