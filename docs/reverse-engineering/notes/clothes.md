# Dressing pets (tools/clothes.py, faithful/clothes.js)

Format: ../clz.md. Port: tools/clothes.py (reference) and its
mirror faithful/clothes.js (+ faithful/clotheshooks.js, the hooks faithful/petinit.js and faithful/oberon.js call
without importing clothes.js: that import closes a cycle through faithful/petbrain.js).

## Pieces

| original | port |
|---|---|
| ClothingInfo::InitFromFile 0x00401720, Flat/Add Parse 0x00402650 / 0x004035E0 | `init_from_file`, `parse_flat`, `parse_add` (`--check-all`: 168 items, 0 failures) |
| Clothing (Linez+0x3218): AddTo, RemoveSlot, TakeOffAll, PutOnAll | `Clothing`, `clothing_of(L)` (also records the LNZ's own line / add-ball counts, Linez+0x37CC / +0x10) |
| FlatClothingInfo::DoPutOn / DoTakeOff 0x00402C50 / 0x004032F0 | `flat_do_put_on` / `flat_do_take_off` |
| AddClothingInfo::DoPutOn / DoTakeOff 0x00403DC0 / 0x00404230, Linez::AddXtraBallz / FixupAddBalls / InitAddedBallz / RemoveXtraBallz / FixupBodyAreas / FixupLines | `add_do_put_on`, `add_xtra_ballz`, `fixup_add_balls`, ... |
| XBallz::ClothesAddBallzChanged 0x00429CB0 | `clothes_add_ballz_changed`: InitAddedBallz (MorphAddedBallz(0,100,1)), SetFatness(50, 1), the cartesian cache invalidated, PORT: the drawer's scene rebuilt |
| XBallz::HitTestForClothes 0x0042D500, HitTestDistance 0x0042D6A0, GetBallOffset 0x0042A880 | same names |
| Clothing::PutOnNearestEmptySlot 0x00405940, RemoveItemFromPet 0x00405B50 | same names |
| Clot::InitClot 0x005737B0, DropOnPet 0x00573840, AlpoSprite::GetIsBefore(q, true) 0x00521AD0 | `init_clot`, `drop_on_pet`, `get_is_before` |
| Sprite_Clot_Flat / Sprite_Clot_More (InitToy 0x00573CB0 / 0x00574040, RunClicksDropped 0x00573D60 / 0x00574140, the DLLs' InitToyExtraCode 0x10001120) | `ClotFlat` (GrabToy) / `ClotMore` (ToySprite3D + GrabToy's click methods); `toy_class(name)` picked by SceneRun.dll_new for a `Clothes/` item |
| PetSprite::RunClicks' Clothes Closet branch (0x0054E5E0..0x0054E7B4) | tools/pethand.py / faithful/pethand.js -> `take_off`: RemoveItemFromPet, CreateHeadShot(0xF3), DLLNew(2, the spec's dll), PushEvent(0x10, item, cursor), InitToy(1, 0), SetGrabbing(cursor), PlayFoleySound(0, -1), MoveAlpoToHere |
| .pet ClothingSpec array (Clothing::SaveClothingSpec 0x00405780, LnzInfo::LoadClothes 0x00543C80) | `decode_specs` / `encode_specs`; tools/petinit.py NewPet.after_script_sprite (`dress_saved`, after the LNZ's Randomize) and `saved_from_live` (the worn items' specs, when the pet has a Clothing) |

## rand()

- the item DLL's InitToyExtraCode: 13 SetAdjValue, some `(rand() >> 2) % mod + base` (`first` only;
  `--table`). Bug kept: the index pushed for one call is ecx = the divisor 0xB, so it writes adj[11].
- each InitFromFile: SetupCache reseeds the global stream (srand(seed+1), 26 rand, srand(seed) and
  the variation draws), then Randomize 0x0046BA90 (srand(timeGetTime() / 17), 0x0040F931): what
  follows depends on the clock only. InitClot: dog (seed 5) then cat (seed 2). More: then
  InitToyLnzAndScp("Clothes") (1 seed draw, Randomize, 151 draws, GetResting*;
  toybeh/_toy_sprite3d.py build_body).
- a loaded pet: one reseed per spec that loads (after the LNZ's own SetupCache / Randomize).
- PlayFoleySound as everywhere (toybeh/_foley.py). Nothing else draws.

## Fixtures

- tools/gen_petsprite_fixtures.py: `calico in a sweater and a hat walks` (Family Room, 40 ticks),
  `bulldog in a sweater and a hat` (Back Yard, 30): Argyle Sweater (Flat) + Admiral Hat SouthHost
  (Add) put on with `dress_for_test`; screens, rects, frames, the ball count.
- tools/oberon.py sessions: `Clothes Closet: a sweater put on and pulled off, a hat put on` (165
  frames: Giraffe Sweater dropped on a Calico above the case rect, pulled off and dropped back on
  the shelf, Witch Hat put on); `adoption: a Siamese dressed, quit and reload wearing its clothes`
  (Kitty.pet saves the specs, the reloaded pet comes out dressed).

## PORT / TBD

- The More item's own ballz (CLOTHES.lnz Linez / XBallz the floor item wears its dog version on)
  are not built: the item draws as ToySprite3D does in the port.
- XBallz::LoadTextures(1)'s second pass (balls flagged at XBallz+0x78E9) is not modelled.
- The drawer's scene is rebuilt after each ClothesAddBallzChanged (the original reads the Linez
  arrays at every draw).
- Fields the parsers leave uninitialised on a failed read are 0; the LinezInfo the Add counts pad
  with is ParseALineSpec of an empty line (TBD: the default ctor's values).
- The spec's dll is `\Resource\Clothes\<name>.clo` (the form of the path the original stores, TBD
  from a real saved pet).
- XTSmartPtr to the freed item: the dropped item is SetShouldIBeDeleted (crib) and freed by
  FixShouldIBeDeleted, which (since goalrival's work, goalsocial.md "Freed sprites") pushes
  event 0xB to the pets (HandleSpriteDestroyed) and empties their pointers to it, as the original
  does (in the Clothes Closet session the sweater is freed at frame 107).
- A loaded pet's specs are applied only when one names a known clothing DLL (no Clothing made
  otherwise), so a never-dressed pet's 0xD04 bytes round-trip as read.

## (2) More items' own ballz, LoadTextures(1), the parser defaults, PutOnAll's place

- **Sprite_Clot_More's body** (InitToy 0x00574040): InitToyLnzAndScp("Clothes", 0x3CDC, NULL)
  builds the CLOTHES ballz (Petz 4 Rez LNZ / BHD / SCP CLOTHES: one ball, colour 244, species 0;
  CLOTHES.scp one action), then, when the dog list (Clot+0xC) is not empty, `AddTo(own Linez
  +0x3CA4's Clothing, dog[0], NULL)` and `PutOnAll(own XBallz +0x3080, false)`. On a species 0
  Linez the Add DoPutOn zeroes the first ball's base and offsets, folds the colours and scales by
  the item's baseBallSize (FixupAddBalls); a Flat DoPutOn does nothing (the 16 More items with a
  Flat CLZ are all hosts' clothes, LoadInfo flags 1: never on the shelf). Port: tools/clothes.py
  `ClotMore` (= faithful/clothes.js) on tools/toyballz.py (`'CLOTHES'` added to faithful/toyballz.js
  TOY_BALLZ). ToySprite3D's methods run on the body: RunUpdate 0x005688F0 (SetXYZRotation(
  GetResting*(0), now 0), the PreTilt 41 / PreRotation 39 / PreRoll 40 aims, the roll drift, the
  aim_off bytes, **PopScriptOnHoldPoint** 0x00459D60 = hold point (rect centre: adj 5 == 100,
  +0x3310 -1) kept across a PopScript by SetHoldPoint), RunClicksDropped 0x00568B20 (now 0) and
  RemInHostExtraCode 0x00569F40 (out of the case / a closet: SetXYZRotation(GetGrabbed*, 1),
  PopScriptOnHoldPoint). Drawn by ScriptSprite::Draw (`pet_draw`), no filmstrip.
- **Fix**: Sprite_Clot_More::RunClicksDropped's not-on-a-pet branch is ToySprite3D's 0x00568B20
  (0x005741B4), not ToySprite's: the port called ToySprite's (no resting draw, no drift).
- **Fix** (tools/toyballz.py): ToyScriptSprite.reset_stack compared the VM's event (a list) with a
  tuple, so Python kept the `('fudger.reset', 0x1828)` log JS drops (the log only).
- **Fix** (tools/draw_pet.py): `_static_scene` named the paint module `paint` while a local list of
  that name is assigned later in the function: a painted ball's rebuild raised UnboundLocalError
  (never reached by a fixture); imported as PAINT.
- **LoadTextures(second)** 0x00429820: first the per-ball TextureLookup from the Linez index; with
  `second` (ClothesAddBallzChanged's only) each ball flagged at XBallz+0x78E9 (painted) that is not
  a clothing ball (area 0x13 / 0x14, or a Flat item's flag) gets the paint swap. tools/paint.py
  `ball_texture` (= faithful/paint.js) now skips clothing balls, and draw_pet's `_static_scene` (= pet.js)
  uses it: a painted ball a Flat item clothes keeps the item's texture (SetIndivBallIndex never
  touches a clothing ball, LoadChangedColors' own swap runs with the clothes off, so the table is
  always what LoadTextures(1) left).
- **The padding** (AddClothingInfo::DoPutOn 0x004040AC..0x00404166, species != 0): new BallAdd
  records are zero-filled by 0x00408510, new LinezInfo by ZeroLineSpecs 0x00408470 (no ctor);
  the port pads with zeros (was the parse defaults / ParseALineSpec of an empty line). No item of
  the game's sets pads (Antennae, Arrow Hat, Giraffe Hat cut).
- **Failed reads**: FlatClothingInfo::Parse's ball record fields are Parse's stack locals
  (loop-carried, uninitialised before the first record); `--check-all` now warns on a record
  with a failed read: none in the 168 items x 2 species (the texture lines' optional w / h and
  ParseALineSpec's optional fields are the only failing reads, both with defaults). The Add records
  and the copy-colour pairs are initialised.
- **PutOnAll's place**: LnzInfo::LoadClothes only lists the items (AddTo(info, NULL)); InitPetSprite's
  UpdateLinezFileStuff 0x0051AA30 runs Linez::Average (the growth blend), XBallz::ReloadLinezFile
  (ends in PutOnAll(xb, true) 0x00429C9F) and LoadChangedColors (TakeOffAll -> colours ->
  PutOnAll(xb, false) via local_10; StTakeOffClothes' dtor PutOnAll only for a non-NULL TakeOffAll).
  LoadPetzInfo's earlier LoadChangedColors finds nothing worn (TakeOffAll returns flat[0] / add[0]
  +0xC8 = NULL). The port does the same since the growth blend (growth.md).
- **The spec's dll**: AlpoSprite::DoInitDownload 0x00520FD0 copies the LoadInfo to +0x3698, so
  +0x389A (InitClot's dll) is LoadInfo+0x202 = DownloadInfo::FindDownloadedFile 0x00537110's
  `sprintf("%s\%s", "\Resource\Clothes", subdir "" + cFileName)`: `\Resource\Clothes\<file>.clo`,
  the form the port stores (VERIFIED; a take-off DLLNews that string again).
- **Fixtures**: tools/fixtures_clothes.py (registered in gen_sceneanim_fixtures.py), `Clothes
  Closet: a sweater and a hat land on a Calico, the hat pulled off onto the floor` (230 frames):
  the Giraffe Sweater dropped on the Calico at frame 107 (event 0xF -> EventClothed -> GoalClothed
  0x12 running its Metascript), the Witch Hat (ClotMore) on its head at 152, pulled off at 175 by a
  hat ball (event 0x10) and dropped on the floor at 182 where it lies as ballz. The older
  `Clothes Closet: a sweater put on and pulled off, a hat put on` never dressed the pet (the Calico
  sits at x -66..75, both drops miss it, the press at 121 grabs nothing; comment corrected) and was
  re-timed (its hat is ballz now, its drop ToySprite3D's: the resting draw). tools/fixtures_solo2.py's
  note pointed at it for EventClothed: now at the new one.

PORT left: the drawer's scene rebuilt after each ClothesAddBallzChanged; a ClotMore held by a pet
(AlignToPet / PutToyInMouth & co., as every ToySprite3D: toybeh/_toy_sprite3d.py); the Flat ball
record's 0 on a failed read; a loaded pet dressed only when a spec names a
known DLL.

## Hats changed on an Alley Cat

RemoveXtraBallz lowers only the count +0xC, the records stay in the Linez. When it drops a ball of the pet's own (OB-600), the next garment is still put
behind the pet's own count +0x10 and the count +0xC is raised over the old record (0x0044D155), which is whole. The port cut its list and filled the gap with a ball whose
base is -1, and stopped when it drew it; now `L.ownDropped` keeps such records. Test: tests/crashes.test.mjs.
