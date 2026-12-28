# The looks genetics: a newborn's Linez

Port: `tools/genetics.py` = `faithful/genetics.js` (fixture `tools/gen_genetics_fixtures.py` ->
`tests/genetics.test.mjs`; the original under Unicorn: `python tools/genetics.py --check`).

## The looks chromosome (Genome chromosome 2, 25 alleles)

`PetSprite::ConstructGenome` 0x0053AEA0's looks part (0x0053BD4F, weight 100, +0x11 0) reads
the breed's adult Linez (`LnzInfo::LoadAdultSexLinez` 0x00543A80: `raw_<name>` when it exists,
else the LnzInfo's +0x1E274), then, in both sets A and B:

| allele | value |
|---|---|
| 0 | `Allele()` (untouched) |
| 1, 3..11, 21, 22 | `(class id (vslot 0x188 = AlpoSprite +0x3696 = the breed's RCDATA id), Linez::GetRandSeed (cache +0x104), 100, 1, 0)` |
| 2 | `(pet scale +0x118FC, 0, 100, 1, 0)` |
| 12, 13, 14..18, 19, 20, 23, 24 | `(XPhenotype::GetTraitValueFromLnz(t), 0, 100, 1, 0)`, called once per trait |

`GetTraitValueFromLnz` 0x004512B0 (static, cdecl (t, Linez)):
- 12: the right iris's outline colour (+0xE7D4 + [+0x8A8]*4) -> the index of the nearest entry
  of the eye table 0x00599318 (93) by `XDrawPort::ColorDistance` 0x004522D0 (sum of squared RGB
  differences of g_PetzPalette 0x0063ABB8); the first of least distance, stopping at an exact one.
- 13: the eyelid colour +0x35C4, the same search over the eyelid table 0x0059948C (18).
- 14..18: the XFurInfo (+0x3214; none -> 0), trait k = t-14; k without a base ball (+4+8k < 0):
  the traits with one listed, non-empty -> t < 18 ? list[(rand()>>2) % n] (a draw) : list[0];
  then the ball's base colour (+0xDFD4): a ramp colour (10..149) -> its ramp base; 244 ->
  inv[2]; ramp -> inv[(c-10)/10]; else inv[0] (inv = FurColor's inverse table 0x0063D7E0).
- 19 / 20: the XFurInfo's marking / spot factor (+0x8C / +0x90; none: GetStaticInfo's 100).
- 23: (leg extension +0x118E4 + +0x118E8) / 2 (C division); 24: body extension +0x118D8.

`GetStaticInfo` 0x004516E0 (min, max, default): 2 (75, 160, 100); 12 (0, 92, 46); 13 (0, 17,
8); 14..18 (0, 9, [0,5,2,7,1]); 19, 20 (0, 100, 100); 23 (-20, 20, 0); 24 (-50, 30, 0); else
(0, -0x8000, 0).  `GetInfo` 0x00451800: the ancestor traits 1, 3..11, 21, 22 -> EVal 1, (0,
max(ancestors-1, 0), 0); the rest -> EVal 0 and the static info.  `GetIntVal` 0x00451260: 12 ->
eye table[v], 13 -> eyelid table[v], 14..18 -> FurColor::s_Self[v], else v.

## LnzInfo::Mate 0x00543E40

`(mother, father, bool &purebred, mystring &breed)` from `PetSprite::Mate` 0x0051C1D0:
1. +0x5A75C = (rand()>>2)+1 [draw] (also the phenotype's +0x74 seed).
2. 0x005447C0 (labels: `LnzInfo_BuildPhenotype`) with the zygote's two looks chromosomes:
   - 0x00544200: the distinct class ids of the ancestor traits 2..24 (A's, then B's); each
     breed's LoadInfo (FindBreedClassLoadInfo) and a `DLLNew(0, LoadInfo+0x202, 0)` PetSprite
     (its ctor's percentChance(5): one draw per breed).
   - 0x00544490: per ancestor trait 2..24 draw100 < 50 ? A : B (the allele copied, its breed
     index kept); per numeric trait 2..24 0x00544650: traits 12..17, 19, 20 mutate first
     (draw100 < 10: zygote A[t] := Allele(rand2(min, max), 0, 100, 1, 0), in place, so the
     saved zygote changes too), then `MixNumericAllele` 0x00451590(t, A, B): v = draw100 < 50 ?
     a : b; t in {2, 0x13, 0x14, 0x17, 0x18}: v = rand2 between them; t 12: if exactly one is
     below the index of 120 (43) the other one; then draw100 < 20 -> r = rand2(0, 10) - 5, r != 0
     and v + r != 0 -> clamp(v + r, 0, 92) (v + r == 0 keeps v).
   - ancestors: `XPhenotype::AppendAncestor` 0x00451900(`\PtzFiles\<Cat|Dog>\<tag>\<tag>.lnz`
     (tag = STRING 1002), seed = the allele's spread = the parent's Linez seed): an ancestor of
     the same seed and file (_stricmp) is reused, else `LoadSexLinezFile` (raw_ first;
     LinezCache::SetupCache ends in Randomize); `SetTrait` 0x00451F50 clamps to GetInfo's range.
   - `CalculatePrimaryBreed` 0x00452020: best = 4; for i = 3..10 an ancestor other than best's
     whose pet scale is strictly nearer t[2] -> best = i; t[1] = t[best].
   - the library list (+0xD08 of the 0xD14 block, {s16 class id, mystring LoadInfo+0x202}):
     the primary ancestor's breed first, then each ancestor's not yet listed; breed =
     basename(list[0]) up to the last '.' (`XSystem::basename` 0x00416610): the offspring's
     `AncestryInfo::SetBreed`, so a mixed litter takes the primary ancestor's breed (and its
     LoadInfo at DeliverOffspring: name, module).
   - per ancestor trait the breed sprite's vslot 0x47C `FixupTrait` 0x0054C3D0 (`ret 8`; the only
     override, Chinchilla Persian 0x100014B0, is `ret 8` too); the sprites deleted.
3. mother / father vslot 0x474 `DoDownloadPreBreeding` 0x0054C3B0 (`ret 0xC`), then unless one
   of them returns true from vslot 0x478 `DoDownloadBreeding` 0x0054C3C0 (`xor al, al`; no breed
   DLL overrides 0x474 / 0x478) `DoLnzMate` 0x00465030(+0x1E274, +0x3C4E8, phenotype, the
   mother's XBallz +0x3080).
4. purebred = both AncestryInfo +0x30 and the same vslot 0x188; `LnzInfo_BuildLibraryList`
   0x005432E0(NULL): a PetSprite per listed breed again (one draw each).

`DoLnzMate`: kitten = `XPhenotype::CreateKittenFromAdult` 0x00451DB0 (the 25 ints and +0x74
copied; per ancestor the Linez of GetKittenLnzFileName (its directory + [Little one], raw_
first, the same seed); kitten t[2] = kitAnc[t9].scale * t[2] * 100 / (adultAnc[t9].scale * 100),
C division); an XSex (Linez + XBallzQuick + XPhenotype +0x1EBFC + a pfvector +0x1EC74) per Linez:
`XSex::MixTraits` 0x00464AB0(adult phenotype) -> `Linez::Copy`(+0x1E274), the same with the
kitten phenotype -> +0x3C4E8.

`XSex::MixTraits`: Linez::Copy(anc[t[1]]); ResetBeforeMixTraits (vslot 0xC); SetBaseTexture
(anc[t[10]]); per trait 1..24: 2 -> +0x118FC = +0x11900 = t[2]; 12 MixEyeColor (both irises'
outline colour); 13 MixEyeLidColor (+0x35C0 = +0x35C4 = v, +0x35C8 = -1); 1 InitFromBaseLNZ (the
10 add-ball records); 3, 4, 6, 7, 8, 9, 10 MixGeometry (+ head / feet enlargement, leg / body
extension FP formulas); 5 MixWhiskers; 10 CleanAfterGeometryTraits + MixFur; 11 MixTongueColor;
21 / 22 MixSpot 0x00463E60 (DoMixSpot 0x00464040 when the ancestor has an XFurInfo, for 22 unless
it is 21's ancestor: srand(+0x74) .. rand() .. `Randomize`).  Then CheckForExtraOffset /
CheckForBaseOffset (ears), Linez::SetValid.

The random stream: after the phenotype's draws every Linez load (and DoMixSpot) ends in
Randomize (srand(timeGetTime() / 17)), so after LnzInfo::Mate the scene stream is that seed
followed by the library list's draws.

The LnzInfo (+0x5BB9C) is saved in the pregnancy: `Linez::StreamOutCache` 0x0044A050 writes the
adult / kitten Linez through `Linez::StreamOut` 0x0044A100 (the mix cleared their caches).
`[Ballz Info]` lines are `base outline 0 fuzz outlineType sizeDiff group texture` (separator
0x00618F84 " ", "0 " 0x0061D940); `[256 Eyelid Color]` "+0x35C0 +0x35C8".

## What the port does

- `build_looks` (both twins) for a session's pet of a breed (tools/petinit.py `looks_linez`: the
  breed's looks LNZ loaded with the pet's LNZ seed), the draws as before (looks_draws).
- `lnz_mate` in `breeding.mate` (a session; else as before): the phenotype with every draw, each
  Linez load's Randomize, DoLnzMate (ported traits, below), the library list's draws; the
  LnzInfo dict with both texts and the library list in PetzInfo+0x5BB9C (saved by
  pregnancy_out); the offspring's AncestryInfo breed = the primary breed.
- `newborn_lnz`: DeliverOffspring and LearnAboutSelf's dependent branch draw the baby from its
  LnzInfo's kitten text, registered as `<module>/LNZ/MIX<fnv1a>.lnz` in `lnz.MEM_LNZ` (served
  before the files by tools/lnz.py read_lnz_text, faithful/pet.js PetDrawer.create, the genetics
  library); faithful/index.html loads the stored pregnancies' / babies' kits ahead
  (faithful/born.js storedNewbornLnz).
- Validation: Unicorn (`genetics.py --check`): MixNumericAllele 360 cases, GetTraitValueFromLnz
  2420 cases (every breed's looks LNZ, fur variants that make the pick draw): values and draws
  equal.  JS == Python: tests/genetics.test.mjs (7 breed pairs: looks, zygote mutation, traits,
  ancestors, breed, library, texts, stream); the births session fixture (a Calico by a Siamese).

## PORT stand-ins / TBD

- (Done: XSex::MixTraits in full and Linez::StreamOut, see "the full mix, 2" below.)
- PORT: g_PetzPalette's RGB = the BMP colour table (palette.json) for ColorDistance.
- The drawn pet and its looks chromosome come from the same LNZ seed, PetzInfo+0x4C (pets3.md §6).
- PORT: outside a session (no Linez files at hand in the scene runs) the looks chromosome stays
  `Allele()` and LnzInfo::Mate keeps only +0x5A75C (as before); a parent whose looks chromosome
  names no breed (a stub's saved `Allele()`) is the original's FindBreedClassLoadInfo error: an
  'error' event and the same fallback.
- `UpdateLinezFileStuff` 0x0051AA30 (the growth blend between the LnzInfo's kitten and adult Linez,
  +0x1E274 / +0x3C4E8) is ported: growth.md; tools/genetics.py pet_lnz gives a pet's two LNZs.
- TBD: GetKittenLnzFileName 0x00448A20 is taken as directory + basename([Little one]).
- Quirk (not an OB): MixNumericAllele's eye-colour nudge is dropped when v + r == 0 (index 0 =
  colour 75 is never reached by the nudge).

## XSex::MixTraits and Linez::StreamOut (the full mix, 2)

Ported in `tools/xsex.py` = `faithful/xsex.js` (genetics.mix_traits / mixTraits call it; the old
`mix_text` stand-in is gone): the newborn's adult and kitten Linez texts are now what the original
writes.

- Model: class `Lz` = the Linez (0x1E274 bytes) field by offset; `from_lnz` turns tools/lnz.py's
  parsed Linez into one plus what the load adds (Linez::SetValid 0x004493F0: InitAddedBallz,
  CalcUnusedColorAreas, base colour, XFurInfo::Init / FixupBalls / FixupPaintBalls; the area
  counts).  Add-ball records are 14 ints at +0x15110 (stride 0x38), the XSex's add-ball sources
  {Linez, add index, ball} and line sources {Linez, line index} sit in its tail.
- MixTraits 0x00464AB0: Linez::Copy of anc[t1] (the whole tail with fur / adjustments /
  textures), ResetBeforeMixTraits 0x004618A0 (10 add records kept, everything else defaulted,
  Linez version 2), SetBaseTexture 0x00463550 (anc[t10]'s texture 0 when none yet), then the
  jump table: 1 InitFromBaseLNZ (anc's first 10 add records, colour area / texture -1); 3 ear
  extension + ears; 4 BallState, head enlargement e = (h0 - h1 + 100) / 2 -> (e, 100 - e), face
  extension, head limits, head geometry; 5 MixWhiskers (only when the ancestor has whisker
  balls); 6 feet enlargement + feet; 7 leg extension (n = round-half-away(t23 * max(x0, x1) *
  0.4), x = 1 - leg / (hi or lo), clamped to GetInfo(0x17)); 8 tail; 9 body extension (same with
  t24); 10 fur pattern balls, CleanAfterGeometryTraits (FixupEyeSizes, InitAddedBallz,
  CalcUnused, FixupBodyAreas), MixFur (SetBallTextureAndColor per ball, fuzz, line fuzz /
  outline colours, MixFurColors, SetValid, primary (2) and paw (3, anc[t6]) marking paint
  balls); 11 MixTongueColor; 21 / 22 MixSpot (DoMixSpot for the trait's ancestor unless an
  earlier spot trait had it); numeric 2 scales, 12 iris outline, 13 eyelid.  Then
  CheckForExtraOffset(anc[t3], 3), else CheckForBaseOffset; SetValid.
- DoMixSpot 0x00464040: srand(phenotype seed) on its own: spot balls (a fur ball whose colour
  is not its trait's ramp, not in a marking group, not a pattern ball), marking groups (not
  types 2 / 3) and single paint balls (not marking paints); each list shuffled (k from 0: swap
  with (rand() >> 2) % n) and the first n * factor / 100 entries taken from the end (spot factor
  t20 for balls and paints, marking factor t19 for groups); colours moved into their ramp's
  shade, colour area FUR_INV[ramp] + 5; Randomize at the end (the main stream sees only that, as
  before: the births fixture keeps its timing).
- CheckForExtraOffset 0x004624C0: the trait's add balls based on another trait's ball with a
  [Move] give v0 (less the XSex's own move of it), subtracted as a [Move] keyed by that base from
  the trait's balls; ears: when the head enlargement differs, k = (A.h1 - A.h0) - S.h1 + S.h0
  scales the mother's stand-frame offsets (s16 differences, * k / 100) of the ear bases onto
  add balls of area 12 / 11.  The mother: DoLnzMate's XBallz (PetSprite +0x3080):
  XBallzQuick sizes (BHD +0x26) and GetRawStandFrame (frame firstFrame + BHD +0x10).
- Linez::StreamOut 0x0044A100: every section in order ([Texture List], the int sections with
  [Lnz Version] 2, strings when set, extensions / scales / limits, [No Texture Rotate], [Head
  Shot], [256 Eyelid Color], [Add Ball], [Thin/Fat], [Move], [Project Ball], the area sections
  (species 0), [Eyes], [Key Balls], [Omissions], [Linez], [Ballz Info], [Whiskers], [Paint
  Ballz] (doubles "%.6g", three-digit exponent), [Adjust Clothing], [Fur Color Areas], [Fur
  Pattern Balls]); the clothing only when Clothing::TakeOffAll returns the worn XBallz (never
  for a mated Linez).
- Checks: `python tools/xsex.py --check`: the original's StreamOut under Unicorn = stream_out
  on all 51 breed LNZ; the original's MixTraits under Unicorn (ancestors built by Linez::Linez,
  a copy-constructed Clothing, the XSex with its vtable and the mother's sizes,
  GetRawStandFrame / ReleaseRawFramePtr patched, two XPhenotypes) = mix_traits on the fixture
  pairs and random phenotypes (62 in --check; 254 checked once, 0 different); the texts read
  back (newborn_lnz + tools/lnz.py) stream to the same text (paint directions within 1e-5:
  Parse renormalises).  JS == Python: tests/genetics.test.mjs (7 pairs' full texts + 64 random
  mixes, mix.json; 600 more checked once).
- Original bugs kept: OB-90 (a fur trait without a base ball reads baseColor[-1] = color[511]),
  OB-92 (MixTongueColor of an ancestor without a tongue: SetMyTextureInfo(-1); its line loop to
  the ancestor's count), OB-93 (ChangeFurColorArea records the old trait).  (Ids chosen past the
  others' range; renumber on merge if taken.)
- The mother's XBallzQuick is the species' CAT.bhd / DOG.bhd for a Bunny mother too: the ctor 0x00428BD0 copies the path (+0x14) and the
  prefix (+0x118) of her XBallz, and BN.bhd is a second library (+0x178, LoadBreedFrames), 0 in the copy (0x00428C15).
- PORT: SetMyTextureInfo(-1)'s rotate byte (the texture vector pointer's low byte) -> true;
  ostream NaN / infinity as "-1.#IND" / "1.#INF" (no breed LNZ has one).
- Not reached by breed data (the port raises): a marking ball without a fur trait (FixupBalls
  reads before the traits), a NULL texture (Petz exception 4), GetEffectiveBaseTongueSize past
  its table.
- UpdateLinezFileStuff 0x0051AA30: ported since (growth.md).
