# Toys in a session, and pets with toys, under emulation

Three harnesses run the original's code and the DLLs' own code beside both ports. How to run them: ../emulation.md
(`sessionbody`, `pettoy`, `dllplan`, `dllfilter`).

| Harness | What runs |
|---|---|
| `tools/emu_session.py` / `.mjs` | `Oberon::InitOberon` 0x00549150 whole, `RunTransitions` 0x0054A090 and `Run` 0x0054A260 tick by tick, `KillOberon` 0x00549AF0, then a second session on the registry the first one wrote: the carrying case, both closets, toys carried from area to area, Cleanup Area, Clear Supply Case, saving and loading. `--mess`: registries with odd or damaged entries |
| `tools/emu_pettoy.py` / `.mjs` | a stand-in pet (a real `PetSprite`, no body, no brain) with every toy: attach, detach, carry, SetUsed, Eat, the questions about food, medicine, a toy taken out of its mouth by the user |
| `tools/emu_dllplans.py` / `.mjs` | the goals, plans, states and Goal Filters of the Music Box, the three plush toys, the Sled and the Snowballz, in the worlds of `emu_plans` and `emu_filters` |

Compared: the toys' fields, rects, z and frames, the host lists, sounds, events and goals in order, the registry, the
`rand()` state after every tick.

## Found and fixed (Python and JS alike)

The case, the closets, changing area:
- The case's handle could not be taken hold of in the first frame in an area.
- The Kitchen's five cabinets were empty; the installed product (Catz or Dogz) did not reach the areas' first toys.
- What lies on a shelf was one pixel off (`FixRects(1)` 0x0052219F).
- The Clothes Closet took any toy (0x00560850 asks for clothes) and its Clear removed toys too (0x00560F60).
- Grabbing a toy out of a box that stands on the shelf crashed.
- The minimized case takes a toy dropped where the edge of its unseen shelf reaches under it: `Sprite_Case::GetDropTest`
  0x0055D3B0 does not ask whether it is open (only `Sprite_Cabn`'s, 0x0055B2AF, does).
- A box on the shelf did not make the shelf lay itself out again when something went in or out
  (`AddAlpoExtraCode` 0x00521F90, `RemAlpoExtraCode` 0x00522000).
- The case kept the travel look of the first area (0x0055E312).
- 3D toys stopped swinging in the hand after a change of area or closet.
- Clear Supply Case left a spray bottle's mist hanging (0x00580BC0), as did putting the bottle back in the tick it sprayed
  (0x0054A690).
- The Paint Can: drawn wrong on the shelf after its brush was taken, a crash when the brush was dropped back in there.
- A click on scenery (cabinets, windows, the circus' props) did not hold back the click on nothing: +0x49C = 10 (Kitchen
  0x0055B130, 0x0055B1CF, 0x1000165B, 0x10001DB3, 0x10001EBC; Family Room 0x1000179C, 0x10002A0C; Circus 0x1000292A,
  0x10002BE9).
- The cursor is a sprite in the area's list: the depth sort stops at it. The port sorted past it.

Saving, loading, ids:
- `GetNewSessionID` 0x00526690 looks at every sprite not about to be deleted (0x00545980); the port looked at the pets only.
  So the keys of the windows were wrong and two toys could share an id. OB-252 is reworded.
- Loaded toys must not be clipped to the screen (0x0053DB60); a 3D toy's first rect not before it has a host (0x00522540,
  0x00460F34); toys made at the first start must be (Arabia's Genie Lamp and Snake Basket stood at y 900, out of sight).
- Toys whose class is a second one of their DLL were saved under the first one's name.
- The Circus Cannon had no OnceOnly key and forgot the toy in its barrel; the Paint Can's brush forgot its colour.
- A saved case spot off the screen is clipped before the case's toys load (0x0055CC8C).
- Toys that find no place in the case are saved as "Host Crib's AlpoInfo" (0x0053DE60); nothing reads that back.
- The wanted poster lost its picture (WildWest!0x10002AF0).

Pets with toys:
- The Desert Tortoise did not hide when a pet touched it (DesertTortoise!0x10001B20 asks the area for pets whose rects
  overlap its own).
- A toy the user pulls out of a pet's mouth goes into the area (`AlpoSprite::RunClicks`, 0x0052142B). In the port it stayed
  in the pet's list, so it was drawn and clicked with the pet. (The pet goes on believing it holds it, in both.)
- A Music Box deleted while it plays played on (MusicBox!0x1000137F).
- A cat that drops the Catz Plush while it carries a kitten that no longer exists takes UAction 0x4F: the pet not found and
  the pet not carried are both NULL and compare equal (CatzPlush!0x10002ED0).
- JS only: a toy the user pulled out of a pet's mouth stayed in the pet's list (`_grab.js` read `host_pet`, the field
  is `hostPet`). Python only: a toy taken off a cabinet's or wagon's shelf crashed (`ShelfProp.host_remove`).
- Only in runs without a session (the fixtures' scenes): a freed box, tree or cannon now frees what is in it.
- Python only: a balloon freed in a session crashed.

No kept original bug needed a new id (OB-380..389 stay unused).

## What `dllplan` and `dllfilter` cover

Every goal, plan and state body but for a few branches (the notes the tests print; `PLAN=<case>` lists the addresses).
The helpers are run as the bodies call them (the dance's 0x10003AE0 / 0x10003BE0 / 0x10003CE0, the plushes' 0x100021F0 /
0x100022C0, RideOnSled2). Not in it: PatchDownloadedScripts itself (its answer is the case's), whole rides or dances tick
after tick, and the cases where the original reads through a NULL toy.

## Not covered

- In a session: pets, mice, the visiting pets of `CreateHostCharacter` 0x005280D0, the tips bar's text, toy ids >= 1000 (they
  meet the lairs' ids; no game reaches them). JS sessions don't compare events pushed in the tick of a change of area.
  A garment whose texture is missing on the disc is covered since toylayer.md (the original catches its throw).
- A pet with a body: how a toy gets to its mouth (`toy3d`, `statewhole`), painting a pet, `ToySprite::FindClosestPet`.
- The Auto-Rolling Ball bumping a pet (AutoRollingBall!0x10002560).
- Drawing: no pixels.
- PORT, left: a saved id 0 becomes 500 (`OLD_SID`), in the original 100.
- The functions never entered, by toy: `pettoy` prints them.
