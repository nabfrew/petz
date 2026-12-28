# The toy layer: the cursor as a sprite of the area, SetUsed on it, the last DLL SetDirty calls

## `sessionbody`: the case that was cut short
Seed 7 (South Seas Island), second session, tick 61: `Sprite_CClo::RunClicks` 0x00560089 takes the Uncle Sam Hat out of the
Clothes Closet, `AddClothingInfo::Parse` reads its texture `\art\textures\STARS.bmp`, and no module has it.
`XReallyLoadFromResource` throws an `ErrorType` (4) at 0x00416DFD.

**It is no crash of the original.**  The throw is caught in the same function (0x00416FB9).  The name is then tried as a loose
file (`Petzfopen` 0x0046B5B0: `<game folder>\art\textures\STARS.bmp`, in no install), `XTiled::InitAndTile` passes the error
on (0x0046D444), and `XTexture::VerifyActualLoad` catches it for good (0x0046DB1B): error cleared, answer false.
`Linez::ParseTexture` 0x00448D31 deletes the texture and keeps a NULL entry.  The hat is made, and the game goes on.

The harness was at fault: it stopped at every throw.  `tools/emu_throw.py` now does what Msvcrt's dispatcher does (the fs:[0]
frames, their unwind funclets, the catch, `throw;`), and `fopen` answers NULL as in `tools/emu_pet.py`.  The case runs to its
end, 240 ticks, equal in the original, Python and JS: the port needed no change.  A throw nothing catches still cuts a case
and names the calls that led to it.  `tools/emu_ballz.py` leaves out such garments for the same reason and could use it.

## The cursor in the area's sprite list
`g_CursorSprite` 0x00643548 is a child of the area, so `GetHostList(area, Match(0), flags)` returns it.  Its rect is a
point; adj 0 = 4, every other adj -1; class id 0x64; GetIsPetz / GetIsToyz false; no filmstrip.  The overlap tests are
strict, and a point inside a rect passes them.  `spritesearch.get_host_list` leaves the cursor out, and a caller that can
see it calls `cursorsprite.into_list`.

| walk | what the cursor does there |
|---|---|
| Snowballz find_hit 0x100019D0 (Match 0, flag 8) | in the list; the hit needs class id 0xC9, GetIsToyz or GetIsPetz: nothing |
| Sprite_Stol 0x00581600, 0x005814D0 (flag 8) | in the list; needs +0x367C = one of the stool's ledges (or +0x3B8C = the stool): the cursor's is NULL from the ctor (0x005203C4) and only physics / pets write it: nothing |
| Carrot Seeds, Coal Bag, the wall hangers, DoDefaultPhysics 0x005242AC | the original skips it by name; so does the port |
| **Flowers' butterfly, 0x10001D76** | picks it by name (0x10001DFF) when its speed is 0.0: the butterfly follows the hand and sits on it.  **Ported** |
| **Sprite_Crpt::DoFloatCarpet 0x00575D60** | only the carpet itself is skipped (0x00575E59): the hand over an unrolled carpet keeps it on the ground.  **Ported** |
| Sprite_Crpt::GetNearItems 0x00575710 | no call and no address reference in the exe: dead |

The other Match(0) walks of the toy and area DLLs that are in the port test GetIsToyz, GetIsPetz, the class or an adj that
the cursor does not have (Auto-Rolling Ball, Desert Tortoise, Fish Food, Medicine Bottle, Flute, Genie Lamp, Watering Can,
Mist, the plushes, Hermit Crab, UseCovered 0x00575965, Beach, Snow Scene, the sled, the Xmas boxes).  These were read, not
run with the cursor over them.

Run (original, Python and JS equal): Flowers seed 5, 900 ticks: the butterfly picks the cursor; with the cursor left out as
before the same case differs at tick 333.  Seed 10: one of two picks is the cursor; seed 15: both.  Blue Carpet seeds 1, 2, Green Carpet 3,
400 ticks: DoFloatCarpet 58 times, 6 floats, 7 refused with the hand over the carpet.

## AlpoSprite::SetUsed 0x00522A70 on the cursor
Nothing to be seen or heard.
- No filmstrip (+0x3C2C), so SetGrabbing(NULL, who) (vslot 0x224, 0x00522860).  +0x3C40 is NULL already, and z +0x3B70 =
  +0x3B74, both 0 on the cursor.  +0x3C60 = who, which only the ctor, the dtor and SetGrabbing use.
- Then PlayFoleySound(1, -1) if the speed +0x3BD8 >= 30.0 (0x00522AEA, `c_Alpo_MinThrowSpeed` 0x0059C4D0).  The one
  writer that can reach the cursor is StateMetascript's cue 6 (SetSpeed 0x004A0775), with rand2(5, 20): never 30.

Who can call it so: StateMetascript on +0x4B20, cue 8 (0x004A0823) and cue 6 (0x004A07E0).

What does last is cue 6's SetSpeed / SetAngle.  The cursor has no physics to slow it, so GetSpeed keeps the value, and a
butterfly no longer picks it.  The port keeps both (`cursorsprite.set_speed`, `set_angle`) and `spritesearch.get_speed`
answers with them.  The events `sprite.setSpeed`, `sprite.setAngle` and `setUsed` are still logged.

Run: `python tools/emu_states.py 1` (statewhole): +0x4B20 is the cursor in one case of five; SetSpeed / SetAngle / SetUsed and the speed and
angle the cursor keeps (`cursor.speed`, `cursor.angle`) equal the original's in Python and JS (5556 checks, 0 differences).

## SetDirty calls of the DLLs
Every `call [reg + 0x44 / 0x48 / 0x4C]` in the toy, area and clothes DLLs of both CDs was listed and compared with the port.
None is missing:
- Marble Vase 0x100019C9 / 0x100019E0 (each child's draw rect and region, b = 0): already in `fix_rects`.
- Red Toy Car 0x100022DB (SetDirty(1) after +0x140 is written): already in `move`.
- **Carrot Seeds 0x10001B73 / 0x10001B88 and Xmas Light Box 0x10001D4A are not SetDirty**: the object is the Area, whose
  vslot 0x48 is Area::GetAdjRegion 0x00526EB0 (regions 11, 12 and 3).  Same for Coal Bag 0x1000194F and Beach 0x10001EF5 /
  0x10002465 (the immediate pushed is the region's number).
- Gypsy Circus 0x10003F29, SetDirty(bool) after a move of +0x140: covered by the port's rule that a changed rect is
  dirtied (`tools/xstage.py`), with no call of its own.
- Family Room, Kitchen, Cuckoo Clock, Music Box, Goldfish Bowl, Yarn Ball, Flowers 0x10002902: in the port with their VAs.

## Fixtures that moved
Of the sceneanim cases of Back Yard, the Adoption Center and the carpets, three: `Adoption_Center seed 4 butterflies`,
`Back_Yard toy Flowers: ... call butterflies`, and `Back_Yard seed 92 butterfly lands on the watering can`, where the butterfly
now picks the cursor all three times; renamed `seed 92 butterfly picks the cursor`.  The landing on the watering can
is back in `seed 58 butterfly lands on the watering can` (tick0 246: there from tick 2618 on; the only one of the seeds 1 to 60 tried
with tick0 100 + 37 * seed % 200).
