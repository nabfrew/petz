# Who a pet is, its body and its removal

## 1. Fatness: HandleBiorhythms 0x004BBA98 -> XBallz::SetFatness 0x0042C670

When biorhythm 2 differs from +0x3E4C: hi = MapTraitToRange(15, 70, 80), lo = MapTraitToRange(15, 10, 30);
fat = 50, up to 100 above hi, down to 0 below lo; `SetFatness(fat, false)` on +0x3080. It writes the
per-ball size deltas +0x9218 from the working Linez (thin / fat lists) and nothing else: the GetCartesian
cache is kept, so it shows with the next BallState. ReloadLinezFile and ClothesAddBallzChanged put it back
to 50 until biorhythm 2 changes (OB-184).

The port called an event only; now `set_fatness` / `setFatness` reaches the pet's XBallz. Case: `pets3: a fat
Calico comes out`. An `adopted` entry's `'bio'` {index: value} is test setup.
Moved: `born: a pregnant Calico ...` (its mother's biorhythm 2 is 0: she is drawn thin).

## 2. Identity: GUID, class, parents

- AlpoSprite::SetLoadInfo 0x00521010 copies LoadInfo+0x320 (the GUID) to +0x39B8 and the breed's class id to +0x3696.
  XGUID_Create (0x00447870, UuidCreate) makes the GUID when the pet is made (Sprite_Adpt::LoadPetz 0x00559A8E,
  CreateHostCharacter 0x00529D50, Mate 0x0051C4B5, CreatePet 0x00542640) or when two files hold the same (FixUpGuids).
- SpriteIdentifier's == (0x004D08B0) compares GUID and class; DoIKnowOfSprite 0x004CD690 a pet's GUID only.
- InitPetSprite 0x0054D789: a pet without an AncestryInfo gets one: the LoadInfo's GUID, name (+2), breed (+0x102).
- AmIYourFather 0x004C7880 / AmIYourMother 0x004C78E0: the parent record's GUID (+0x1C) against +0x39B8.
  AmIYourSibling 0x004C7940 compares record pointers: never true for two pets (OB-280).
- The lovers list +0x5BBCC is touched only by PetzInfo's ctor, dtor and streams: always empty, so
  AmILoyalToSomeoneElse is always false.

The port: `newpet.li` / `newpet.cls` hold the LoadInfo and the class id; a pet's key in the AssociationMatrix is
`X:<guid>|<class>`, its affinity GUID the LoadInfo's. Stand-ins: XGUID_Create is a hash (no rand() draw, as in the
original); test pets without a LoadInfo keep `<sid>|pet`.
Files saved by earlier ports hold the old keys (a hash of 'pet:N'): they load, but those entries match no pet, so
the pets learn each other again.

## 3. Deletion

- FixShouldIBeDeleted 0x0054A690: for a flagged pet with a dependent (+0x4904) the first pet of g_PetSpriteList with
  that id at +0x3698 goes on the list before it, unless flagged itself; no such pet: NULL call (OB-61). Only a mother
  has +0x4904 (her baby has +0x4906), so a mother takes her baby along.
- ~PetSprite 0x0054C88C: a pet with +0x4906 != -1 first deletes the pet of that id, its **mother**, there and then.
- ~AlpoSprite 0x00520D90: with g_ShlGlobals+0x2D clear, PushEventToAllPetz(0xB, this, this, this), for a scene's props
  too (KillTempAlpo). The port sent it only for the sprites FixShouldIBeDeleted frees; now also for the props.
  PORT: the props KillTempAlpo only flags (Wild West's poster) are freed with the rest there, not after ExitArea.
- LoadAdoptedPets 0x00554DD0, a pet whose session id an earlier one has (0x00554F2F..0x00554FAE): the one with the
  later **file time** (equal: the new one) gets the id -1 and +0x9BC = QueryPerformanceCounter. FixUpGuids 0x00554BA0
  picks by the same times. The time is LoadAnAdoptedPet's long: the later of the .pet file's st_mtime and st_ctime
  (0x00554B2D), signed compare. A baby's entry has its mother's time; its id is not checked.
  The port compared +0x9BC and always renumbered the later-loaded pet. PORT: the store has no file times; it uses
  the pet's last save (PetzInfo+0x48).

Cases: `pets3: ... the props deleted`, `pets3: ... put away together`; `petdialogs: two pets with one GUID` now has one
id for both as well.

## 4. Breed DLL overrides

- GetPostureLayerToDo (vslot 0x554; 0 in the exe): StatePerformLocomote 0x004C44F8 is its only caller: with no wanted
  layer (+0x3DBC) its value goes to StartLocomotionLayering 0x004C6D60 (0x67: 0x66 once, then 0x67 again and again
  until StopLocomotionLayering 0x004C6E30 plays 0x68; 0x6A: 0x69 / 0x6B). Read again: the port's layering is the
  original's. Now used: B+W Shorthair, Bunny, Bulldog 0x67; Siamese, Poodle 0x6A.
- The Bulldog's SniffSprite that "never ends" is not the layering: the dog circles the brush with the layer stopped
  (+0x3DC0 = 0), and does so with the constant at 0 as well: 5 of the seeds 1..16 do not end in 1000 ticks without
  it, 3 with it. The original circles too (OB-320, loops.md). The self-test uses seed 3.
- Likewise `born.py nurse-dogs`: seed 1 stopped at PlanNurse step 2.3, goal status 4; without the layer seed 5 did. A port
  bug in the goal's tail, fixed (loops.md).
- Pig.dog 0x10002570, its EventDisciplineToy: DetachSprites(0x32, 0x29A) and the Sprayed goal as in the exe, but no
  HandleDisciplined and no HandleOnLedge, and tip 14 (+0x1F80) instead of 15. Other ids go to the exe's function.
- All 22 breed files' PetSprite vtables were scanned at both slots: no other breed has a layer, no other overrides 0x7A0.

## 5. A host's start

- CreateHostCharacter 0x00529AC0 -> InitBreedSprite -> InitPetSprite, whose tail is the same as any pet's:
  MoveAlpoToHere, goal processing off, NewState(0xE). In a travel scene there is no pet door, so state 0xE does nothing
  until SpawnHost's goal replaces it. The port started a host in state 0x10; now in 0xE.
- g_ShlGlobals+0x384 is the setting "No Hosts in Scene": CreateHostCharacter returns NULL before any draw. The port
  ignored it.
- SetHostCharacterInfo (area vslot 0xBC; Arabia 0x10001F30, Circus 0x10004330, Snow Scene 0x10004300, South Seas
  0x10002780, Wild West 0x10004460): SetInstData(key, &p, 4, 3) with p = pet+0x4B74, the PetzInfo pointer (OB-281).
  The key strings are used only there and as CreateHostCharacter's argument, which it does not read.

## 6. The coat: which LNZ seed

- PetSprite::LoadLinezFileStuff 0x0051A940: an adopted pet in a playscene -> its PetzInfo+0x4C; anyone else (a new
  pet, a host) -> +0x3E14, which is 0. LnzInfo::Load 0x00543B30 loads the adult's Linez and, with the seed read back
  (GetRandSeed 0x00543C4D), the kitten's; the seed stays at LnzInfo+0x5A75C and LoadPetzInfo copies it to
  PetzInfo+0x4C, which the .pet file keeps. So a pet has one coat for life, and its kitten LNZ the same draws.
- Linez::ReallyLoadLinezFile 0x0044B0F0: seed 0 -> max(rand(), 1) (0x0044B198), then srand(seed) for the `#n` blocks.
- The port drew and kept that seed but drew the pet from seed 0. Now NewPet.coat_seed gives the drawer the real one;
  the original loads the LNZ where the port makes its drawer earlier, so for a new pet it is found on a copy of the
  stream and compared when the draw itself is made. In JS the kit is loaded for every seed (the chain, textures and
  child file are the same for all seeds in every shipped LNZ; the clothing items of all blocks are preloaded) and
  PetDrawer.withSeed builds the pet's own.
- What varies in 59 seeds: most breeds' colours (Calico, Dalmatian, Pig: nearly every seed differs), the clothes of
  Bulldog, Chihuahua, Persian (Chinchilla), Poodle and Scottie, the Poodle's added balls. Bunny, Tabby, Russian Blue,
  Orange Shorthair and all hosts have one look.
- A pet saved by an older port changes to the coat of its stored seed when loaded: that is the one the original shows.
