# CLZ (clothing) format, as read by Petz 4.exe

Reference parser: `tools/clothes.py` (`--check-all` parses all 168 `res/Clothes/*/CLZ/*.bin` for
cat and dog: 166 `[Add Clothing]` and 246 `[Flat Clothing]` item parses, no failures); mirror
`faithful/clothes.js`. Addresses are VAs in `Petz 4.exe`. "TBD" marks anything not proven from code.

A clothing item is a DLL `\Resource\Clothes\<name>.clo` (unpacked to `res/Clothes/<name>/`). Its
string 1002 is the base name (`Clot_SweaterArgile`), and its `CLZ` resource `<BASE>` is the text
below, loaded as `\Art\Sprites\Toyz\<base>\<base>.clz` (`Clot::InitClot` 0x005737B0,
`"%s%s\%s%s"`). The sprite is the exe's `Sprite_Clot_Flat` (a 2D ToySprite, `<base>.flm`) or
`Sprite_Clot_More` (a ToySprite3D drawn from `CLOTHES.lnz`). Which one is set by the DLL's imports;
it is independent of the CLZ section (16 `More` items have a `[Flat Clothing]` CLZ, e.g. Admiral
Shirt SouthHost; all 16 are host characters' clothes, LoadInfo flags 1, never on the Clothes Closet
shelf). A `More` item's body is the CLOTHES ballz (Petz 4 Rez `LNZ` / `BHD` / `SCP` CLOTHES: one
ball, colour 244, species 0) on which `Sprite_Clot_More::InitToy` 0x00574040 puts the first item
of its dog list (`AddTo(own Linez, item, NULL)`, `PutOnAll(own XBallz, false)`): an Add item's
balls hang off ball 0 (species 0: base and offsets 0, colours folded, scaled by its
`baseBallSize`); a Flat item does nothing on a species 0 Linez, so those 16 would lie as the bare
ball.

The DLL path the game stores (`AlpoSprite+0x389A` = `LoadInfo+0x202`, copied by
`AlpoSprite::DoInitDownload` 0x00520FD0; the ClothingSpec's dll) is the relative
`\Resource\Clothes\<file name>.clo`: `DownloadInfo::FindDownloadedFile` 0x00537110 formats `"%s\%s"`
of `\Resource\Clothes` and FindFirstFileA's `cFileName`. The DLL code is only `InitToyExtraCode` 0x10001120: 13 `SetAdjValue` calls
(`tools/clothes.py --table`, `data/clothes.json`).

## 1. Text layer

The file goes through `LinezCache` exactly like an LNZ (lnz.md section 2: `;` comments, blank
lines end a section, `#n.X` / `#n` / `##` variant blocks). The cache seed is
`g_ClothingSeedBySpecies[species]` 0x00597730 = `{3, 2, 5, 0}`: a cat (species 1) parses with seed
2, a dog (species 2) with seed 5. The variant blocks are used as species switches (`#2.A ; Dog`,
`#1 ; Cat`, `##`).

**`LinezCache::SetupCache` reseeds the global MSVCRT stream** (`srand(seed + 1)`, 26 `rand()`,
`srand(seed)` and the variation draws) and ends in `Randomize` 0x0046BA90 (0x0040F931:
`srand(timeGetTime() / 17)`). Every `ClothingInfo::InitFromFile` therefore leaves the stream at a
state that depends on the clock only: the Clot toys' InitToy, a loaded pet's `LnzInfo::LoadClothes` 0x00543C80
and `Clothing::LoadClothingSpec` all do it.

## 2. Sections

`ClothingInfo::InitFromFile(clz, dll, type, species, lib)` 0x00401720: `[Add Clothing]` if the
cache has it, else `[Flat Clothing]`, else nothing. Then `while (info.Parse(cursor))` one clone per
item (a file may hold several items, e.g. the four socks), kept when `type` is 0 or the item's
type; `clz` (127 chars) and `dll` (63 chars) are copied in.

Line tests:

- terminator: `_stricmp(line, "end")` 0x00618EC0 on the **whole** stripped line (`end ; textures`
  works because the text layer already removed the comment).
- type line: `ClothingInfo::GetType` 0x00401000, case-sensitive `strcmp` of the whole line against
  0x00618C54: `Shirt Pant Sock_FrontL Sock_FrontR Sock_BackL Sock_BackR Tail Hat Hat2 NoseThing
  NoseThing2 Glasses EarringL EarringR EarringL2 EarringR2` → 1..16; anything else 17.

### 2.1 Textures (both kinds)

`Linez::ParseTexture` 0x00448B30, as in LNZ `[Texture List]`: `file flag [w[,] h]` per line until a
line whose first word starts with `end` (`_strnicmp(.., 3)`). A file that cannot be found is a NULL
entry (34 such lines over the set, e.g. `longjohn.bmp`, `skull2.bmp`: they exist nowhere). The
textures are appended to the pet's texture list when the item goes on (`+cc` = the list length
then); an index `t` in the item means `cc + t`, or -1 for a NULL entry.

### 2.2 `[Flat Clothing]`: `FlatClothingInfo::Parse` 0x00402650

| part | lines | fields |
|---|---|---|
| type | 1 | see above |
| textures | until `end` | 2.1 |
| balls | until `end` | `ball color outCol fuzz outType sizeDiff pgroup texture` (8 ints; `fixColor` on color and outCol) |
| paint | until `end` | `ball` then a `PaintBallInfo::Parse` 0x0044EDB0 record, appended to that ball's record (no record for the ball: a warning, dropped) |
| lines | until `end` | `Linez::ParseALineSpec(st, false, 100)` 0x0044D600 (LNZ `[Linez]` syntax), index -1 |

`FlatClothingInfo::DoPutOn` 0x00402C50 (species 0: nothing): records for the pet's added balls
whose base has a record (from add ball 10, sic, and not the first record) are cloned onto them; the
pet's values for every record ball are saved, then color / base color / outline colour / fuzz /
outline type are set, `sizeDiff +=`, the group goes through `unusedColorAreas` (Linez), the texture
through `cc`, the ball's Clothing flag is set and its paint balls are replaced (texture and group
remapped). A line whose two ends are both in {start, end} of a pet line (among the LNZ's own) is
saved and replaced; `Linez::FixupLines` 0x0044D9C0. `DoTakeOff` 0x004032F0 restores them.

### 2.3 `[Add Clothing]`: `AddClothingInfo::Parse` 0x004035E0

| part | lines | fields |
|---|---|---|
| type | 1 | also the attach slot |
| textures | until `end` | 2.1 |
| scale | 1 | `petscale ballscale baseBallSize [nballs nlines]` (default 0x100, 0x100, 0; counts default to the lists' sizes; DoPutOn on a species != 0 Linez cuts the lists to them or pads with zero-filled records: 0x00408510 for BallAdd, ZeroLineSpecs 0x00408470 for LinezInfo; the game's items only cut: Antennae, Arrow Hat, Giraffe Hat) |
| balls | until `end` | `base x y z color outCol fuzz group outline size texture` (into a 14-dword record, defaults `-1 0 0 0 0xF8 -1 0 -1 -1 0 0x13 0 -1 -1`: area 0x13, add group 0); `fixColor` on color and outCol |
| lines | until `end` | `ParseALineSpec(st, false, 100)`; ball numbers relative to the item's first ball |
| copy colour | until `end` | `ball[,] petBall`: that item ball takes the pet ball's colour and group (species != 0); a failed read keeps the previous value (the ball number starts at the line count, the pet ball at -1 = none); a ball number out of range: a warning |

The first ball's base is `abs(base)` (a negative base marks it); the others' base is an index into
the item's own balls (positions accumulate). `AddClothingInfo::DoPutOn` 0x00403DC0 →
`Linez::AddXtraBallz` 0x0044D0A0 (first free run of add balls / line specs after the LNZ's own),
`FixupAddBalls` 0x0044CDB0 (scale: `real = (base size + sizeDiff) / 2` of the pet's base ball,
`d4 = ballscale / defaultScales[1]`, `d3 = real / ((baseBallSize + size0) * d4 - size0 * d4)`
times a `[Clothing Adjust]` scale, `d5 = d3 * petscale / defaultScales[0]`; offsets × d5, sizes ×
d3·d4, rounded), `InitAddedBallz(start, n)` 0x0044D400, `FixupBodyAreas` 0x004493A0. Head balls'
area becomes 0x14. `RemoveXtraBallz` 0x0044D2D0 frees them again.

## 3. The ClothingSpec array in a .pet

`LnzInfo` streams `pfarray<ClothingSpec, 17>` (0xD04 bytes, tools/petfile.py `clothing_specs`):
17 × 0xC4 = `u32 type`, `char dll[64]`, `char clz[128]`, indexed by type (0 unused).
`Clothing::SaveClothingSpec` 0x00405780 writes the worn items; `LnzInfo::LoadClothes` 0x00543C80
(file version > 0x4D3) → `Clothing::LoadClothingSpec` 0x00405580 → per spec `OpenToyDLL` and
`InitFromFile(clz, dll, type, species)` (first item), `AddTo(info, NULL)` (not worn). They go on in
InitPetSprite's `PetSprite::UpdateLinezFileStuff` 0x0051AA30, after `Linez::Average` (the growth
blend): `XBallz::ReloadLinezFile` 0x00429BF0 ends in `PutOnAll(xb, true)` (worn, no
ClothesAddBallzChanged), then `XBallz::LoadChangedColors` 0x0042CF40 takes them off
(`TakeOffAll` -> ClothesAddBallzChanged), reloads the paint and puts them back (`PutOnAll(xb,
false)` -> ClothesAddBallzChanged).

## 3a. Clothes an LNZ names

`Clothing::Clothing(LinezCache&, species)` 0x00404FA0 (made by every `Linez::ReallyLoadLinezFile`,
0x0044CC92, into Linez+0x3218) reads the LNZ's `[Flat Clothing]` lines, then its `[Add Clothing]`
lines, each `kind "dll" "clz"` by `ClothingInfo::InitFromLnz` 0x004010E0:

- dll `none`: false with the slot, so the caller runs `RemoveSlot(slot, NULL)` (0x00405110);
- else `LoadAndCheckLibrary(dll)`, `SetupCache(clz, g_ClothingSeedBySpecies[species], lib)` and
  `SetFilePosition` of the info's **own** section (vtable +8). Unlike InitFromFile, a line under
  `[Flat Clothing]` that names an Add item finds nothing (and the reverse);
- records are parsed until one has the line's slot: `AddTo(info, NULL)`. One item a slot, the last
  line wins; no such record: nothing.

They are worn as a loaded pet's: `Linez::Average` copies the adult Linez with its Clothing
(0x0044E090), `XBallz::ReloadLinezFile` ends in `PutOnAll`. The stream: each SetupCache ends in
Randomize on the clock, as the LNZ's own did just before, so the clothes leave no draw behind.

Users: the ten travel-scene hosts, and five breeds' own LNZ, in variation blocks: Chinchilla Persian
(Pink Bow), Bulldog (sweaters), Chihuahua, Poodle (Pink Sweater), Scottie (Plaid Sweater). In the port
every new pet goes through it (`dress_lnz` in `tools/petinit.py` NewPet = `faithful/petinit.js`): the lists
of the adult Linez only; UpdateLinezFileStuff puts a copy on when the pet is initialised, and again
on every birthday (notes/growth.md). A pet loaded from a .pet newer than version 0x4D3 (0x0051A9CA) has
its saved specs instead: `LnzInfo::LoadClothes` 0x00543C80 destroys both Linez's Clothing first, so
clothes taken off stay off. **PORT:** the drawer's variation is that of seed 0 (`tools/oberon.py`
new_pet), not of the pet's drawn seed, so only what that one names is seen.

## 4. Notes

- The `; kind:` comment lines in the CLZ files list the types in another order than the exe
  (`...Hat,EarringL,EarringR,NoseThing,Glasses` vs the table's `...Hat,Hat2,NoseThing,NoseThing2,
  Glasses,EarringL,...`); only the names matter.
