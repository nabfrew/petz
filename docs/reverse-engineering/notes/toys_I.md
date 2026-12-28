# Toys, ninth batch

Modules `tools/toybeh/*.py` =
`faithful/toybeh/*.js`; session fixtures `tools/fixtures_toys9.py`, the rest in
each module's `FIXTURES`. Addresses, tables and draws are in the module docstrings; this file has what
is not there.

## Ported

- **Watering Can**: the pour while held (pets under the spout get event 0xE every tick, mice get off,
  bowls and seeds are watered), its sound stopped by a drop or a new host.
  The can sets the mouse's biorhythm to 100, then detaches it; the spray bottles' mist does it the other
  way round (see the second round).
- **Coal Bag**: coal taken out (a new one follows), stuck on the snowman, kept over a quit under "Coal
  %d's ..." keys. OB-170.
- **Sled**: the pets' ride (goal 0x4E9F, plan, state 0x6202, PickNextState). `PatchDownloadedScripts` of the Sled
  and the Snowballz is transcribed but never runs: vslot 0x1F0 is called only by the Music Box's and the
  Plush toys' goals, for their own toys. The Snowballz never initialises its dl_time fields (PORT: 0).
- **Jack O'Lantern**, **Marble Vase**, **Propeller Plane**.
- **Red Toy Car**: drives by itself or with the arrow keys and Enter. New input in the scene:
  `SceneRun.keydown(vk)` / `keyup(vk)` (JS the same), fed by key listeners in the page and
  `faithful/index.html` (both tried in a browser: the four arrows drive the car). OB-171. Its vslot 0x2F0 (a hold
  point) has no caller.
- **Surprise**: present, lid, Bubble Maker, bubbles. What goes in is decided by +0x3660 (GetPresable),
  which the port lacked: `_flags.py` has the list now (NOT_PRESABLE, from the last write of every exe
  and DLL constructor), and a rooted plant sets it (SetLive 0x0057F542). A bubble in front of the present
  answers the drop test first, so a toy let go through a bubble does not go in: that is the original's rule.
  OB-172.

`Marble_Vase.js` lacked `HOSTED_FIX_RECTS`, which its Python twin has; no fixture showed it. Added.

- `petmodule.py` / `.js` load_adopted_pets: the PetzInfo cap +0x20 is not in a .pet file; a pet loaded again after a
  quit in the same session raised KeyError in Python. Both twins now read the constructor's 0 (0x00553306).

## Fixtures

| Case | Shows |
|---|---|
| toys9: the Watering Can poured over the Calico | the pour, event 0xE |
| toys9: coal on the snowman kept by quit and reload | restored lumps, a third stuck on |
| toys9: the Calico rides the Sled out of the playpen and back | goal, plan, state, ride |
| toys9: Jack O'Lantern talks to the Calico | lines, reactions |
| toys9: the Marble Vase and its tulip kept by quit and reload | hosted flower |
| toys9: the Red Toy Car runs into a pet, quit and reload | bump sounds, the hostile car's horn, OB-171 |
| Family Room: Red Toy Car drives about ... / driven with the arrow keys | plans, edges, a coconut, keys |
| Family Room: the Surprise opened, a coconut put in, carried, closed | lid, drop test, FixRects, bubbles up to the limit |
| toys9: the Surprise opened before the Calico | bubbles new to a pet |
| Back Yard: the Flowers grow, bloom and call butterflies | Flowers.toy class 0 |
| Family Room: Yellow Cat Dancer, the pom-pom swung, pulled and thrown | the swing, the string, the stick pulled along |
| toys9: the Yellow Cat Dancer on the shelf, quit and reload | case events for both, the pom-pom at rest and back, a new one after the reload |
| Gypsy Circus: a ball off the wagon shelves and back, another moved along | the shelves' drop test, slot search, jitter |
| toys9: the wagon shelves left, come back to, quit and reload | deleted and loaded again; the Paint Can takes its brush off the shelf |
| toys9: a pet hit by a Red Toy Car blames the other | event 0x26, twice (the pet held over the cars) |
| toys9: the Calico shut in the Surprise | the lid on over the pet, which stands still inside; the present shakes; out again |
| toys9: a bubble pops while the Calico holds it | EndControlSprite when the pop is over |
| Arabia: lamp rubbed, the balls near it roll away | the wish over the toys: near ones roll, the far one stays |
| Arabia: lamp rubbed, the unrolled carpet floats | the wish over the carpets |
| toys9: the Calico plays with the Yellow Cat Dancer | the events' effect on a pet |
| toys9: the open / closed Surprise kept by quit and reload | the lid and the Bubble Maker kept, bubbles not |

Not shown by any case: a pet that takes the Yellow Cat Dancer (hunted: none did), a pet that takes a coal or the Red Toy
Car out of a toy's Host, a toy the Crib drops, a toy a basket brings to a full shelf (SpurtFromShelf).

## More

- `_grab.host_eopen3`: a toy a box deletes (SetShouldIBeDeleted: the Crib, EOpen 3, read at 0x00521635) gets
  RunClicksDropped(NULL, NULL); so does one a pet holds or a toy host with EOpen 3 has.
- `hold.py rem_alpo_sprite`: a pet that takes a toy out of a toy's Host runs that host's own RemAlpoExtraCode
  (its `host_remove`), then the toy's RemInHostExtraCode. The case, the closets and the hole have AlpoSprite's.
- **Flowers.toy class 0** (Sprite_Bowl_F1): the plant that grows, blooms and calls butterflies. It does not go in the
  Marble Vase: the VaseBehavior interface the vase asks for is in no other file of the game (searched all of
  them), so the vase's drop test answers 1 for the plant.
- The mouse and the water, settled in the disassembly: the mist (0x005805D1..0x005805F0) detaches the mouse, then sets
  its biorhythm to 100; the Watering Can (0x00583598..0x005835B4) sets it first. Both ports have it so.
- **Yellow Cat Dancer** (exe Sprite_Danc + Sprite_PPom). OB-173. The string is XDrawPort::XDrawCurveHack 0x0043E2F0, a
  dotted quarter ellipse with no clip: `scene.curve_points` / `draw_curve`, a draw item ('curve', a, b, colour), compared
  with the original under Unicorn (`tools/emu_tests.py curve`). The pom-pom is a child of the stick (EOpen 3 in an
  Area or a pet's hand, 0 in the case, a closet or a box), never saved. Its own RunClicksGrabbed / Dropped (vslots
  0x2F0 / 0x2F4, no arguments) override nothing and have no caller. `rem_eopen` tells a toy taken out of a toy's
  Host that host's EOpen.
- **Xmas Light Box, Ornament Box** (`toybeh/_sprite_xmas`) and **Xmas Tree**. A press on a compartment makes an item in
  the box; the item itself, the box's top child, takes the press only in the top 25 pixels (its grab rect), so a press
  lower down picks the box up with the new item in it. A light hangs on a wall (the picture frames' test, but any
  sprite is in the way), both hang on a tree. The tree does the hanging in its GetDropTest: what is not a light or
  ornament is thrown off, so is one let go over another; the rest gets a record (id, kind, speed, place).
  The items stay sprites of the area. On the shelf the tree deletes them and makes them again two ticks after it is
  picked up. OB-174 (blink speed), OB-175 (stale keys), OB-176 (two trees), OB-177 (ids taken).
- Session ids: g_PetSpriteList holds every AlpoSprite, so FixSessionID gives every toy its own id from 100 on. A toy whose InitToy is still running counts too (the port: run.crib as well as run.toys): the Paint Brush, made inside the can's InitToy, must not get the can's id, or two "Paint .. 100" records mix and the reloaded can shows its brush. A fixture's hand-made registry must use ids from 150 on: the fresh case's shelf toys take 100.., and a saved host whose id is taken gets a new one and no longer finds its "Host <name> <id>" contents (as the original would).
  `fix_session_id` now looks at the toys that carry one in the port (toy hosts, the tree and its items); it gave 100 to
  every host made in play before. PORT: the other toys have none, so the numbers can be lower than the original's.
- `SceneRun.fix_should_i_be_deleted` runs a class's `freed` (its dtor's own part with shl+0x2D clear): the items' and the
  Red Toy Car's keys deleted, what hangs on a tree deleted, a toy host's list and its children (Host::~Host 0x0053CB20).
- **Genie Lamp's wishes**, one roll of five when the lamp has been rubbed: the area's toys less than 200 away roll from it
  (speed 5; the lamp itself is one of them), every unrolled carpet with nothing on it floats (DoFloatCarpet has its
  caller now), event 9 for the pets, or nothing (two of five).
- **Gypsy Circus shelf** (`WagonShelves` in scenebeh/Gypsy_Circus): the DLL's code is Sprite_Case's shelf again
  (GetDropTest 0x10001790, MoveAlpoInside 0x10001900, FixRects 0x10001E40), so it runs on `caseshelf`'s functions.
  MoveAlpoInside's first two passes are in now, for the case too: the brush goes into a Paint Can on the shelf, a can
  put down takes the brush off it and gets its slot. The shelves are made at every visit and deleted at every exit
  (KillTempAlpo 0x10003E70): their toys are saved and loaded again, one rand() each. OB-178 (the shelves' id),
  OB-179 (what a host on them loses).

## Not ported: what is known
