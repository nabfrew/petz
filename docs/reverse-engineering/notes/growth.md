# Growing up: UpdateLinezFileStuff 0x0051AA30

Every pet is drawn from three Linez in its LnzInfo (PetzInfo+0x1414): the **working** one (+0, the one
XBallz uses), the **adult** (+0x1E274) and the **child** (+0x3C4E8). The working one is a mix of the
other two for the pet's age (biorhythm 8, 0..100).

## Where the two come from

`LoadLinezFileStuff` 0x0051A940 (vslot 0x8E8) -> `LnzInfo::Load` 0x00543B30: the adult's file; the child's =
`GetKittenLnzFileName` 0x00448A20 (the adult's directory + its `[Little one]`), loaded with the adult's
resolved seed; `LoadClothes` lists the .pet's clothes on the adult. It ends in a first call of vslot 0x8EC.

- Shipped breeds: all 22 name a `*KIT` / `*PUP` / `PGBABY` file. Add balls, projections and paint lists
  have equal lengths everywhere; moves differ in the Bulldog and the Labrador, two projections in the Bunny.
- Mixed pets and .pet files with Linez texts: their own two texts (tools/genetics.py `pet_lnz`).
- Hosts: MT-ARABHOST, SI-ARABHOST, DH-CIRCHOST, BD-SOUTHHOST, TA-SOUTHHOST and AC-WESTHOST name
  themselves (they do not change); RB-CIRCHOST, RD-SNOWHOST, SD-SNOWHOST and CH-WESTHOST name their
  breed's kitten / puppy.
- A kitten's LNZ names itself.

## When

- `LoadLinezFileStuff` (its end), `InitPetSprite` 0x0054DB17 (always, after LoadPetBiorhythms; +0x3E48 = the
  age first, so the first HandleBiorhythms tick does not call), `HandleBiorhythms` 0x004BB93D when the
  age differs from +0x3E48, and the pet import 0x005428B9.
- The Adoption Center's pets are 12: all child. A grown pet that was never saved is 30: 20 % adult. A
  host is initialised at 30, then set to 100: all adult from its first tick.

## What

age < 12 (GetJuvenileAge): fudge = ftol((12 - age) * 2.0), blend 0. Else fudge 0, blend = ftol((age - 12) *
100.0 / 88). No rand().

1. `Linez::Average(adult, child, 100 - blend)` on the working one (below).
2. `SetFudgerNow(-fudge)` on the pet scale (+0xED0) and ball scale (+0xE18) fudgers.
3. `XBallz::ReloadLinezFile` 0x00429BF0: all loaded frames purged (made again with the new moves,
   projections and extensions), base sizes, FirstTimeBallMods, InitAddedBallz (fatness 50, the morphs out),
   LoadTextures(0), the GetCartesian cache; the Clothing's `PutOnAll(xb, true)`.
4. `XBallz::LoadChangedColors(PetzInfo+0x9C0)`: clothes off, colours, clothes on.
5. The next BallState's scales = the working `[Default Scales]` (the current one's is not written).

`Linez::Average(A = adult, B = child, w)` 0x0044E080 (w = percent child). An int is
`A + trunc((B - A) * w / 100)` in 32 bits.

- First `Linez::Copy(A)`: everything not named below is the adult's (balls' colours, textures, outlines,
  lines, whiskers, eyes, key balls, clothes, fur, sounds).
- Mixed ints: body / face / ear extension, leg extension (2), head and feet enlargement (2 each),
  default scales (2), and per ball thin, fat, fuzz, size difference, extra fuzz.
- Paint balls: diameter, fuzz, and the direction `(B - A) * w * 0.01 + A`, normalised; per ball, only when both
  lists are as long (OB-181).
- Moves: matched by ball and second key; a match is mixed, the rest of both sides kept whole (OB-182).
- Add balls: x, y, z, fuzz, size; only when both have as many (OB-181).
- Projections: by index; the same two balls: the amount mixed; else the adult's with 100 (OB-183); a pair
  that names a ball the pet does not have is dropped.
- Clothing adjustments: offset and scale of the records the adult has.

## Found on the way

- `InitAddedBallz` 0x00429680 does not touch the group mask +0x10C4 nor +0x78E8 (a full z sort); only the XBallz
  constructor sets them. The port reset both: fixed in tools/ballz_pose.py / faithful/pose.js.
- `HandleBiorhythms`' SetFatness reaches the drawn pet (pets3.md).

## Checks

`python tools/emu_tests.py average growth` runs the original's two functions against both ports.

## Clothes, in order

- Each Linez load makes a Clothing from the LNZ's own lines (0x00404FA0, ../clz.md 3a): the adult's
  (+0x1E274) is the one that counts, the lists only, nothing worn.
- `LoadLinezFileStuff` 0x0051A9CA: a .pet newer than 0x4D3 -> `LoadClothes` 0x00543C80, which destroys the
  adult's and the child's Clothing and reads the saved specs instead. A new pet or a host keeps its LNZ's.
- Then vslot 0x8EC: the working Linez gets a copy of the adult's Clothing (0x0044E090), ReloadLinezFile
  puts it on, LoadChangedColors takes it off and puts it on again. So a birthday also puts back what
  the pet was born or loaded in, even if it was taken off since (OB-184).
- In the port: `clothes.dress_lnz` (new pets and hosts) or `dress_saved` in `petinit.NewPet`, then the same
  `update_linez_file_stuff` for all.

## In a session

`tools/emu_petsession.py --mode grow` runs whole sessions of the original beside both ports with the clock
leaping hours to days, pets getting older in the middle of a goal, and quits with days between: `UpdateLinezFileStuff` is counted
(`looks`), its fudgers and balls are compared, the drawing is not.

## Test cases

An `adopted` entry's `'age'` and `family_store`'s `mother_age` (100: drawn from the adult Linez alone) keep the
session cases whose mouse was aimed at an adult-sized pet; the others run at the default 30 (80 % child).
