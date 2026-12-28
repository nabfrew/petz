# Toys, group D: Arabia, Snow Scene, Wild West and the circus cannon

Modules: `tools/toybeh/<Name>.py` + `faithful/toybeh/<Name>.js` for Genie Lamp, Olive Treat Dish,
Snake Basket, Coal Bag, Sled, Desert Tortoise, Tumbleweedz, Circus Cannon.  Labels:
`labels.csv` (prefixes GenieLamp!, OliveTreatDish!, SnakeBasket!, CoalBag!, Sled!,
DesertTortoise!, Tumbleweedz!, CircusCannon!).  All eight `.toy` files are byte-identical on both
CDs.  Vtable slots quoted on the main toy layout 0x005A3388.  "r%n" = `(rand() >> 2) % n`.

## Rand draws at creation (in order)
| Toy | ctor | InitToyResources | InitToyExtraCode (first) | always | host stuff |
|---|---|---|---|---|---|
| Genie Lamp | 0 | 0 | 2 | 0 | 0 |
| Snake Basket | 0 | 0 | 2 | 0 | 0 |
| Olive Treat Dish | 0 | 0 | 6 | 0 | treat: 7 (InitToyExtraCode 0x100011F0) |
| Coal Bag | 0 | 0 | 5 | 0 | coal: 1 (size) + 4 |
| Sled | 0 | 0 | 2 | 0 | 0 |
| Desert Tortoise | 1 (hide counter) | 1 (percentChance(50), heading) | 3 | 0 | 0 |
| Tumbleweedz | 0 | 0 | 3 | 1 (roll direction) | 0 |
| Circus Cannon | 0 | 0 | 2 | 0 | 0 |

## Per toy
- **Genie Lamp**: ctor vars, InitToyExtraCode 0x100012F0 and RunUpdate 0x10001770 (wish countdown)
  are ported.  The countdown is set only by RunClicks 0x10001830 (a click on HandleLoc), which isn't
  ported (cursor), so in the port the lamp just animates.  The wishes (0x100014A0 over the toys,
  0x10001370 over the sprites, pet event 9) are logged as events (PORT).
- **Snake Basket**: InitToyExtraCode 0x10001310 and RunUpdate 0x100013F0 are ported.  The PopOut
  countdown +0x3C74 is never set by the DLL, so "PopOut" never plays (a bug in the original, kept).
  SetUsed 0x100014A0 (Rustle) is ported as `set_used`/`setUsed` but nothing calls it yet (pets).
- **Olive Treat Dish**: a Sprite_TBox host.  Dish and treat InitToyExtraCode, InitToyHostStuff ->
  GetNewTrea -> MoveAlpoInside, FixRects 0x100014A0 (inside = top 5 rows), PlayFoleySound
  0x10001410.  The treat is a hosted item (not in the area, not drawn), like the exe's TBox.
  PORT: PlaySurfaceContactSound / GetSurfaceAdjAt (area +0x8CC table) are stand-ins; the moved flag
  is approximated by "the rect changed"; FixRects(0) is called from the toy's own update.
- **Coal Bag**: the same pattern with the coal (size roll in the coal's InitToyResources),
  FixRects 0x10001ED0 (inside = top 0x19 rows).  PORT: the coal's instance-data branch (draw point
  != (0,0)) is only logged.
- **Sled**: InitToyExtraCode 0x100012E0 (PORT: registry goal/plan not modelled), RunUpdate
  0x10001A10, PlayFoleySound 0x10001B20.  The ride (0x10001840: deceleration, edge turn) starts only
  when a pet rides the sled; the stack-empty call is logged (PORT).  Physical by default, so in the
  port it just sits.
- **Desert Tortoise** (Wild_West random toy): ctor (1 rand), both direction strips (JS preload
  of TORT_X1_RIGHT), heading constants, InitToyExtraCode, RunUpdate 0x10001B20, Step 0x100017F0's
  whole state machine and Hide.  Quirk kept: the right-facing strip names WalkToStand "ToStand", so
  in state 2 facing right PushGroup is a no-op and the next tick goes straight to "Stand".  PORT: no
  pet overlap test (no pets); a click hides it via `hit` without WasClicked's s_UserStop claim;
  SetShouldIBeDeleted removes it from `run.area` at the end of its update.
- **Tumbleweedz** (Wild_West random toy): ctor, z -50000, InitToyExtraCode (the roll-direction rand
  is drawn even when restored), RunUpdate 0x10001650, StartRoll 0x10001540, PlayFoleySound
  0x10001840.  PORT: GetGrabbing is never true; deletion as for the tortoise.
- **Circus Cannon**: ctor, InitToyResources (PushGroup on a -1 filmstrip), InitToyExtraCode,
  InitToyHostStuff (InitHost(3)), RunUpdate 0x10001560's state machine and Draw 0x10001C80 (the
  spark overlay in state 2).  Loading and firing need a pet/toy inside and the fuse click
  (RunClicks 0x100019A0, MoveAlpoInside 0x10001C30, Launch 0x10001630): not ported, so it stays in
  state 4 "RestingA".  Launch is logged as an event if state 2 is ever reached (PORT).

## Verification
- Python vs JS: per-toy fixtures (`--only "toy <Name>"`) for Genie Lamp, Snake Basket (Arabia),
  Olive Treat Dish (Arabia), Coal Bag, Sled (Snow_Scene), Circus Cannon (Gypsy_Circus): all pass.
- Tortoise + Tumbleweedz: a scratch script making both on a Wild_West SceneRun (Python and JS,
  seeds 3, 11, 29, 3000 ticks): identical frames, rects, states, events and rand state (floats
  within 1e-15).  All tortoise states 0..5 and both strips appear; the tumbleweed rolls, stops and
  leaves; in seed 3 the tortoise walks off the bottom and is deleted.

## Open questions
- When Oberon actually deletes a SetShouldIBeDeleted sprite (this frame / next / after draw).
- The area's surface-adj table (+0x8CC) per scene, for the dish's foley.
- The coal's instance-data path (when it's restored with a draw point).
