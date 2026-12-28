# Goal Filters (Goal vslot 0xC)

`tools/goalfilters.py` transcribes every non-stub goal Filter. There are 75, plus Idle's, which is
`petbrain.goal_idle_filter`. All were verified against the disassembly of `Petz 4.exe`.

- **Order.** `GoalManager::SearchGoals` 0x004B9B30 calls the 109 registered Filters in registry
  order. Every draw below (MSVCRT `rand()`, `percentChance` = pet vslot 0x2BC, `rand2` 0x0046C0E0,
  `PickFrom2` 0x0046BF20) comes from the one global stream the SCP VM also uses.
- **Stubs.** The 33 2-byte Filters (`xor eax, eax; ret 0x24`) are not transcribed. They return 0
  and draw nothing.
- **Form.** `goal_<snake>_filter(b, context, event, sp1, sp2)` returns one of:
  - `None`, for weight 0;
  - `(w, prio)`;
  - `(w, prio, sp1, sp2, a, b, c)`.

  `GOAL_FILTERS = {id: fn}` is in registry order. Contexts: 0 HandleEvents, 1 HandleBiorhythms,
  2 and 3 GenerateNewGoal.
- **Self-test.** `python tools/goalfilters.py` runs every Filter, in registry order, on a fake
  lone adult pet. It covers contexts 1, 2 and 3 with event -1 and empty sprites, with MSVCRT rand
  seeded with 1 and one stream per context. It runs for a cat and a dog, each with
  g_ShlGlobals+0x30 = 1 (the ctor value) and = 0 (scriptvm's Env.shl_30).

## 1. Conventions shared by every Filter

**Prologue (`_gate`).** Every non-stub Filter inlines it:
1. `__RTDynamicCast` (0x00584FA2) of the pet.
2. `word [pet+0x4904] != -1` (carrying a dependent) and Goal byte +0x19 == 0 → 0.
3. GetIsNewborn (vslot 0x45C) and byte +0x1A == 0 → 0.
4. GetIsInfant (vslot 0x460) and byte +0x1B == 0 → 0.

These are `GOAL_BYTES[gid][5..7]`. The exception is WatchObject (107), which has the
dynamic_cast only.

**SearchGoals resets the outputs** before each Filter: prio 0, a/b/c -1, and the sprites to its
own arguments. It ignores them when the weight is 0.

**Sprites.**
- `None` is both g_EmptySprite and NULL; `is_empty` is the inlined `NULL || g_EmptySprite` test.
- In the original, g_EmptySprite is non-NULL, so the Filters' "pointer tests" (`sp1 != NULL &&
  adj0 in (4, 5)`) look at g_EmptySprite's adj values. The port writes these as
  `if sp1 is not None or EMPTY is None:` and reads g_EmptySprite's adj: -1, except adj 21 = 50 and
  adj 22 = 0.

**MA(v, s; t)** = `Personality::MatchAttitude(DataValue(v, s), trait t)` 0x004CE060
= `DataValue::Overlap` 0x0053A330 of the genome attitude and DataValue(v, s):
- 50 if either value is -1;
- for the bool kind, 100 if the values share a bit, else 0;
- otherwise `max(0, 100 - |c1 - c2| * 100 / (s1 + s2 + 1))`.

`MatchAttitude(dv, sprite)` 0x004CE0E0 uses 50 for an empty sprite or a pet, else
clamp(Similarity + Association).

**AmIOK** = `PetSprite::AmIOKToDoStuff` 0x004BD600 (vslot 0x7D8), with b0, b1, b3 = biorhythms 0,
1, 3: `(b0 > 20 or pc(b0)) and (b1 > 20 or pc(b1)) and (b3 < 50 or pc(100 - b3))`. All three are
evaluated (not short-circuited). At the PORT biorhythm of 50 it makes **1 draw**, the b3 test,
and passes half the time.

**IFeelOKAbout** 0x004BD6B0 (vslot 0x7E0) and **IFeelFinickyAbout** 0x004BD7B0 (vslot 0x7E4):
- Both return true for an empty sprite, without a draw.
- IFeelOKAbout: relationship r.f0 < 50 and pc(100 - f0) → false; else a pet with any of emotions
  2/4/6/8/10 toward it > 50 → false.
- IFeelFinickyAbout: `MeetFoodFinickinessRequirement` 0x0049A890, then genome-attitude draws.

**MCIFilter** 0x004EF5A0 (vslot 0x80C) is the multi-character interaction Filter (`mci_filter`).
- Only context 0; g_ShlGlobals+0x30; AmIOK; sp1 not of adj-0 type 4/5.
- sp2 must be a pet the pet is not already involved with (`AlreadyInvolvedWith` 0x004BD440).
- `AmIAnAdultToYou` 0x0051C930 is tested both ways. Mode rr[8] 0 refuses an adult pair; mode 2
  refuses a non-adult pair (`MatchRelationshipRangeCheck` 0x004EFB90).
- Events: with ev2 == -1 and 0x18 <= event <= 0x25, sp2's active goal must be this goal (then
  ev2 = event). Otherwise the event must be ev2 or 0x13.
- sp1 must be empty and becomes g_EmptySprite.
- A non-adult pair needs `MatchRelationships` 0x004EFAA0 (sp2, rr, event != ev2).
- att = MatchAttitude(DV(rr.lo1 >= 1 ? 100 : 0, 100), sp2).
- Event 0x13: a percentChance(`ChanceOfInteractingWithNearbyPet` 0x004BD8E0: +0x3E20 < 0x1A4 → 90,
  < 0x348 → 70, else 40), else 0; a = 1, ×10. Event == ev2: a = 0, ×10.
- prio 0x62, w = ftol((att/3 + MA(100,100; 2)) * k).

**GenericFindToyMatch** 0x0050E8A0 (vslot 0x838)(match, flag) runs in four steps:
1. With `flag`: the favourite toy (GetFavoriteToy 0x00512410), if not in a container, is returned
   when percentChance(25) **fails**.
2. toys = GetAllToys(NULL). If there are none, or on percentChance(50), the shelf toys are added
   (when IsShelfHere0 and not IsShelfMinimized0).
3. RemoveSpritesWeDontKnowAbout, then RemoveRootedSprites (empty → NULL), then Match::ScreenList
   (empty → NULL).
4. Return `list[(rand() >> 2) % n]`.

**Match::ScreenList** 0x00545B50(list, false) keeps, in order, the sprites whose ScreenAlpo is not
NULL. `ManyMatch::ScreenAlpo` 0x005467A0 returns NULL for NULL or GetShouldIBeDeleted (vslot
0x68); otherwise EMatch 0 needs all Tests to pass, 1 any, 2 none.
- `AdjMatch::Test` 0x00546AF0: ETest 0 ==, 1 >=, 2 <=, 3 !=, 4 |d| < 10, 5 |d| < 20.
- The port uses `spritesearch.AdjMatch` / `Match.screen_list`. `_adj_match(*(adj, test, value))`
  builds the inlined `AdjMatch::Append` 0x004C11A0 sequences.

**Toy finders.** All are PetSprite vslots. The triples are (adj, ETest, value), read from the
inlined Append code. "pc" is percentChance; "GFTM" is GenericFindToyMatch.

| finder | VA | logic |
|---|---|---|
| FindPlayToy | 0x0050F380 | pc(50) (always) ? (0,0,6) : (0xF,2,0)(0x10,2,0)(0x12,2,0)(0x1E,2,0); GFTM(m, 1) |
| FindChewToy | 0x0050F1B0 | pc(50) ? (0,0,6)(8,2,0x63) : (0x13,1,1)(8,2,0x63); GFTM(m, 1) |
| FindBuryToy | 0x0050EC60 | pc(50): (8,2,0x63). Else (2,0,0x1D) / (2,0,4), pc(75), pc(50), else (8,2,0x63) + (0xF/0x10/0x12/0x1E,2,0) |
| FindFetchToy | 0x005104D0 | pc(25): (8,2,0x63). Else (2,0,0x1D) / (2,0,1) / (2,0,0x22), pc(75), pc(30) per found toy, else as FindBuryToy's last |
| FindChildToy | 0x0050FBF0 | (0xC,1,1), then pc(50); else (8,2,0x63)(0xF/0x10/0x12/0x1E,2,0) with flag 1 |
| FindGroomVanityToy | 0x0050F900 | (0x1F,1,1) and (0x1D,1,1); both → pc(50) |
| FindRomanticToy | 0x00510200 | (0x1C,1,50)(8,2,0x63), then pc(50); else (0x11,1,1)(8,2,0x63) |
| FindSweetKindToy | 0x0050F580 | (2,0,0x12) and (2,0,7), flag 1; neither → FindChildToy; both → pc(50) |
| FindRideableToy | 0x00510C40 | (0x23,1,PickFrom2(50,90)) |
| FindSharpenableToy | 0x00510E10 | (0x23,1,PickFrom2(50,90)); none → g_Case_ptr if IsShelfHere0 |
| FindSniffableToy | 0x00510F80 | (8,0,100); with the shelf too, pc(75) |
| FindAttackableToy | 0x005111B0 | (0x24,1,1)(8,2,0x63) / (2,0,0xB) / (0x18,1,0x32)(8,2,0x63); pc(50) ×2, pc(75), else FindPlayToy |
| FindSmallDesktopToy | 0x0050FF10 | GenericFindDesktopToyMatch 0x0050EA80 (vslot 0x83C; pc(40) on the favourite, a re-pick when the pick is in a container) of (8,2,0x28), then of (8,2,0x50) |
| FindFetchPartner | 0x00511C10 | GetOtherSuitablePet; then IFeelOKAbout(cursor), pc(75) when both |

With no toys, every finder makes only its own percentChance / PickFrom2 draws; GFTM draws nothing.

**Inlined region pick** (`_toy_or_region_point`; the original inlines it in SharpenClawsOnSprite
and SniffSprite). Area::GetAdjRegion(n) 0x00526EB0 has rects:
- With a toy: rand() % 100 < pct picks a point. Otherwise the toy is kept.
- The point: `i = (rand() >> 2) % count`, then `(+0x4AF0)->vslot 0x38(rect[i].left, top)`, and
  sp1 = the pet's point sprite +0x4AF0.

**Other module helpers:**
- `_mci` (the plain MCIFilter wrappers);
- `_mothering_filter` (Mothering and MotheringGroom are byte-identical);
- `_adj04_or_05` / `_sp1_not_type_4_5` (the adj-0 4/5 pointer test);
- `_ma`, `_att_dv100`, `_att_unless_point`, `_sp2_empty_or_cursor`, `_shl_b2b`, `_w32` (a 32-bit
  wrap, Mate ×20);
- `DataValue`, `RelationshipRange`, `Relationship`.

## 2. Filters, registry order

Columns: `ctx` = the contexts that can return nonzero. Draws are the Filter's own (d) plus the
callees'. "lone" = this Filter's result in the self-test.

| id | goal | VA | ctx | weight / prio, outputs | draws | queries |
|---|---|---|---|---|---|---|
| 2 | AdultAndChildTogether | 0x004D4160 | 0 | MCIFilter rr (1,0,1,0, mode 2) | MCI | MCI |
| 3 | AffectionToCursor | 0x004D43F0 | 0,2,3 | (MA(0,150;2)+MA(100,75;7))/2 + att/3 + (MA(100,50;3)+MA(100,50;9))/6. att is always 0 (dead code). 0x4B; sp1 E, sp2 cursor | AmIOK; IFeelOK/Finicky(cursor) | shl 2B/30, adj04/05 |
| 4 | BattEyes | 0x004D4B10 | 0 | MCI rr (2,1,2,3, 0) | MCI | MCI |
| 5 | BeOnLedge | 0x004D4D00 | 0 (ev 0x3E),2,3 | cat: (MA(100,70;0)+MA(100,100;5))/2 + MA(100,50;2)/3. Dog: traits 3,5 > 75, (MA(100,70;0)+MA(100,25;3)+MA(100,25;5))/3. ×0.5 cursor, ×1.5 ev 0x3E. 0x4B or (0x3E) 0x62+rand; a = 0 | AmIOK; d1 on ev 0x3E | adj1, traits |
| 6 | BondWithBuddy | 0x004D5400 | 0 | MCI rr (2,0,2,0, 1) | MCI | MCI |
| 9 | BurySprite | 0x004D5870 | 0,2,3 | dog; area region 0. ((MA(100,50;1)+MA(100,50;0))/2 + att/3 + bonus + MA(0,50;4)/3)×k. 0x63 (+3000) ev 0x3C, else 0x4B/0x19 | AmIOK; FindBuryToy | region 0, adj 8 |
| 11 | CatFight | 0x004D6150 | 0 | cat vs cat, not events 0x18..0x25; a = 1; MCI rr (0,0,0,0, 0) | MCI | GetIsCatz ×2 |
| 12 | CatNap | 0x004D6440 | 2,3 | not a dog, bio0 <= 80: (MA(0,50;0)+MA(100,50;7))/2 + MA(0,50;2)/3, 0x4B | none | bio 0 |
| 13 | ChaseFlirt | 0x004D77B0 | 0 | MCI rr (2,1,2,2, 0) | MCI | MCI |
| 14 | ChaseSprite | 0x004D79A0 | 0 | inlined MCI variant, events 0x23/0x13. (att/3 + MA(100,100;2))×10, 0x62; dog + 0x23: a = 0; 0x13: a = 1 | AmIOK; d1 on 0x13 | MCI queries |
| 15 | ChewOnSprite | 0x004D8060 | 0,2,3 | no shl30 test. (att/3 + MA(30,50;0))×k: k 2 (adj 0x13 >= 50), ×0.5 cursor, ×3 for a dog with bio8 == 100 and trait0 < 20. 0x19/0x4B | AmIOK; FindChewToy | adj, bio8, trait0 |
| 16 | CircleTogether | 0x004D8790 | 0 | MCI rr (2,1,2,2, 0) | MCI | MCI |
| 17 | ClimbWall | 0x004D8980 | 2,3 | cat; Area vslot 0xA0 GetHasClimbableWalls (Playpen only). (MA(100,75;5)+MA(100,75;0))/2, 0x4B, a = 0 | AmIOK | area |
| 19 | ComfortPet | 0x004D90B0 | 0 | MCI rr (1,0,1,0, 2) | MCI | MCI |
| 20 | DealWithEnemy | 0x004D92C0 | 0 | MCI rr (0,0,0,0, 0) | MCI | MCI |
| 22 | DefendToy | 0x004D9580 | 0 (ev 0x2A) | dog; sp2 a pet; rr (0,0,1,0, 0). w 10000, 0x63, outputs untouched | MatchRelationships | adult ×2 |
| 23 | DigUpSprite | 0x004D97E0 | 0,2,3 | dog; a hole (adj2 0x10) as sp1/sp2 or GetHoleToDigUp 0x00531040. (MA(100,50;1)+MA(75,50;0))/2 + (MA(100,50;4)+MA(100,50;10))/6 | AmIOK (before shl30) | adj 2 |
| 24 | Eat | 0x004D9D20 | 0,1,3 | food (adj 0xC > 50) or FindSomethingToEat. (att/3 + 50)×k: 0x63 ×10 (hungry), 0x62 ×10 (the cursor holds it), the treat branch (events 3/5/6/0x13/0x15, jump table 0x004DA254), 0x4B ×1 | IFeelOK/Finicky; MyGet1AlpoByAdj | bio 0/1, adj 7/0xC |
| 28 | FierceInfant | 0x004DA9F0 | 3 | carrying a dependent; sp1 = GetCloseToy 0x0051D920. w 100, 0x62 | AmIOK | f4904 |
| 29 | FollowSprite | 0x004DAD10 | 0,3 | sp1 = given, sp2 or the cursor. (avg(m3,m1,m2) + att/3 + m10/3)×k (k 3 / 0.5 / 0.1). 0x4B/0x19; a = +0x3E08 (×2); b = rand >= (cat 50, dog 80) ? 27 : 1; c 0 | AmIOK; d1 (b) always; d1 rooted-recently | speed, adj 0x22/0x1C, GetSpriteAttitude 0x1C |
| 30 | GiveGiftSolo | 0x004DB720 | 0,3 | sp2 given or FindFetchPartner; gift by kind: child ×10 0x62, romantic ×5, play/vanity ×3, sweet ×1.5 (d1 < 75), play ×1. (m3/3 + att/3 + (m2+m7)/2)×k, 0x4B | AmIOK; finders; d1 | traits 1/2/7/9, rel |
| 31 | GivingGiftsTogether | 0x004DC0D0 | 0 | MCI rr (2,1,2,2, 1) | MCI | MCI |
| 33 | GravityGame | 0x004DC510 | 0,2,3 | cat; sp1 given (not a pet) or FindPlayToy. (att/3 + (m1+m5)/2)×k (cursor 0.5), 0x4B, a = 0 | AmIOK; FindPlayToy | adj 8 |
| 34 | GreetPet | 0x004DCCA0 | 0 | events 0x18..0x25 only (tested before the gate); MCI rr (-1,0,-1,0, 1) | MCI | MCI |
| 38 | Groom | 0x004DD1C0 | 1,3 | bio5 (0 when shl+0x2B). bio5 > 70: base 100; else ctx 1 d1 < 90 → 0, base 50 cat / 25 dog. MA(100,75;9) + base; 0x62 if bio5 > 90, else 0x4B | d1 (ctx 1, bio5 <= 70) | bio 5, adj 1 |
| 39 | GroomCapturedSprite | 0x004DD540 | 3 | the dependent (FindPetByDependentID 0x0049F6F0) must be a newborn; w 100, 0x62, sp2 = dep | none | f4904 |
| 40 | GroomOther | 0x004DDA00 | 0 | MCI rr (2,2,2,3, 1) | MCI | MCI |
| 41 | Hairball | 0x004DDBA0 | 1,3 | cat; byte +0x3ED9; d1 < 5, else +0x3E20 < 0x1A4 and d1 < 25. MA(100,75;11) (trait11 > 0) else 200; ×3 if bio3 > 10; 0x63 | 0–2 direct | f3ED9, f3E20, bio 3 |
| 42 | HoardSprites | 0x004DDF90 | 2 | MA(100,50;12), 0x62 | AmIOK | shl 2B/30 |
| 44 | Idle | 0x004DE730 | 3 | `petbrain.goal_idle_filter` (50, 0x4B). Re-checked: the original also requires an empty sp2 (unreachable from GenerateNewGoal) | none | newborn |
| 45 | IdleWithPet | 0x004DEAF0 | 0 | MCI rr (1,0,1,0, 1) | MCI | MCI |
| 46 | InBasket | 0x004DED00 | 0 | AmIOK or a dependent; basket-like sp1 (vslot 0x244). att/3 + MA(100,75;7) + MA(0,50;3)/3, 0x62 | AmIOK; IFeelOK/Finicky | adj 0 |
| 49 | JumpThroughHoop | 0x004DF860 | 0 | a hoop (adj2 0x28) held by the cursor. (att/3 + MA(100,50;5) + MA(100,50;10)/3)×(region 10 ? 3 : 1), 0x63, sp2 cursor | AmIOK; IFeelOK/Finicky | region 10 |
| 50 | LickNoses | 0x004DFDA0 | 0 | MCI rr (2,2,2,3, 0) | MCI | MCI |
| 53 | LookAtLover | 0x004E00F0 | 0 | MCI rr (2,1,2,3, 0) | MCI | MCI |
| 54 | LoveEyes | 0x004E02E0 | 0 | MCI rr (2,2,2,3, 0) | MCI | MCI |
| 55 | LureMouse | 0x004E0480 | 0 (ev 0x13),2 | cat; trait 10 > 0x62; a mouse (adj7 == 7) given or picked by Area_CollectHosts + d1. MA(100,100;10), 0x62 | AmIOK; d1 | trait 10 |
| 56 | MarkTerritory | 0x004E0B50 | 3 | (MA(50,50;2)+MA(50,50;7))/2, 0x19 | AmIOK | shl 30 |
| 57 | Mate | 0x004E0EA0 | 0 | cursor+0x3CC4 <= 0x20D0, PetzInfo+0x5BB8C == 0, no dependent, not the host char; MCI rr (2,4,2,4, 0); w ×20 (32-bit) | MCI | MCI |
| 59 | Mothering | 0x004E11C0 | 3 | a dependent; sp2 = dep; w 100, 0x62 | none | f4904 |
| 60 | MotheringGroom | 0x004E1540 | 3 | same code as Mothering | none | f4904 |
| 62 | Naughty | 0x004E1A30 | 2,3 | MA(100,50;4), 0x62 | AmIOK | shl 30 |
| 63 | Nesting | 0x004E1D90 | 3 | a dependent; a given sp1 with adj 8, 0x17 >= 0x4B; an empty sp1 → FindSleepToy(empty list) = NULL (bug). 0x50 if bio0 <= 0x50, 0x62 | none | bio 0 |
| 64 | NewbornWriggle | 0x004E2470 | 2,3 | newborn: w 100, 0x63 | none | newborn |
| 65 | NipAtPet | 0x004E28B0 | 0 | dog; MCI rr (1,0,2,0, 0) | MCI | MCI |
| 67 | Nurse | 0x004E2BA0 | 3 | as Mothering + the dependent is a newborn; a = 1 | none | f4904 |
| 70 | PlayFetch | 0x004E3190 | 0,3 | trait 0x10 >= 50; FindFetchToy and FindFetchPartner. (att1/3 + att2/3 + MA(0,50;2)/3 + (MA(100,75;1)+MA(100,75;0))/2)×k (trait 0x10 > 75: ev 5 ×3 else ×1.5); 0x19/0x62/0x4B | AmIOK; FindFetchToy; partner | trait 0x10 |
| 71 | PlayWithSprite | 0x004E3910 | 0,3 | sp1 or FindPlayToy (adj2 0xB → GetPPom 0x005763E0). (att/3 + MA(0,50;2)/3 + (MA(100,75;1)+MA(100,75;0))/2)×factor; 0x63 if adj 0x24 > 50, else 0x4B/0x19 | AmIOK; FindPlayToy | adj 0x1B/0x24/0xB/0xC |
| 73 | PropUsed | 0x004E4530 | 0 (ev 0x11/0x12) | MA(100,75;10) + MA(0,100;2)/3 + att/3; 0x62 + (d1 >= 60) | AmIOK; d1 | shl 2B/30 |
| 74 | PushWithNose | 0x004E4A70 | 2,3 | not an adult; sp1 or FindSmallDesktopToy. att/3 + MA(·,50;10)/3 + bonus + MA(100,75;1), 0x62 | AmIOK | infant |
| 75 | PutToBed | 0x004E51B0 | 3 | as Nesting (unused AdjMatch, empty FindSleepToy list); the baby must be a newborn; w 100, 0x62 | none | f4904 |
| 78 | RideOnSprite | 0x004E5CF0 | 0 | sp1 or FindRideableToy; adj 0x23 == 100 ×2, moving ×2. (att/3 + (MA(100,100;5)+MA(100,100;0))/2)×f; 0x4B/0x19 | AmIOK; PickFrom2 | speed |
| 79 | RollOnGround | 0x004E63C0 | 0 (ev 0x3D),2,3 | region 8. (bonus + MA(100,100;0))×(ctx 3 ? 2 : 1); 0x63 (+3000) on 0x3D, else 0x4B | AmIOK | region 8 |
| 80 | RunAround | 0x004E67B0 | 0,2,3 | z (sp1 adj2 0x24): trait3 >= 50, a = 0x24, 0x63; else region 4, 0x4B. avg(MA..)×(ctx 3 ? 2 : 1) | AmIOK; d1 if run recently | region 4 |
| 81 | RunAwayFlirt | 0x004E6CE0 | 0 | MCI rr (2,1,2,2, 0) | MCI | MCI |
| 82 | RunAwayFromSprite | 0x004E6ED0 | 0 (ev 0x22/0xD/0xE) | scared / big; side effects: LookAtSprite1, PushCatLayeredAction(PickFrom2(0x5B1,0x412)), MapAndPlayPetSound(0x18). 0x62/0x63, bonus 10000 | IFeelOK ×2; up to 3 d | draw rect, shl+0x2B0, f3EA4 |
| 83 | ScarePet | 0x004E7870 | 0 | MCI rr (0,0,0,0, 0) | MCI | MCI |
| 84 | SharpenClawsOnSprite | 0x004E7A10 | 0,3 | cat; sp1 (adj 8 >= 100) or FindSharpenableToy + region 9 (pct 40). (m9/3 + att/3 + 50)×k (cursor 0.5); 0x19/0x4B | AmIOK; PickFrom2; region d | region 9 |
| 85 | ShowOff | 0x004E80B0 | 0 | MCI rr (2,2,2,2, 0) | MCI | MCI |
| 86 | SinkDrink | 0x004E8250 | 0,3 | cat; ev 0x11; sp1 named "Sink" (0x006280D0). MA(100,75;15) + MA(100,50;5)/3 + att/3; 0x62 + (d1 >= 20); a = 0 | AmIOK; d1 | name, GetActive |
| 87 | Sleep | 0x004E8840 | 0,1 | bio0 < 10: (att/3+25)×10, 0x63, a 1; < 30: att/3+25, 0x4B; else a bed (adj 8, 0x17 >= 75), bio0 < 75, d1 < MapTraitToRange(0,100,25) | d1 (bio0 30..74, with a bed) | bio 0 |
| 88 | SleepTogether | 0x004E9500 | 0 | MCI rr (2,2,2,3, 1) | MCI | MCI |
| 90 | SniffPet | 0x004E9AF0 | 0 | MCI rr (2,1,2,2, 0) | MCI | MCI |
| 91 | SniffSprite | 0x004E9C90 | 3 | dog; FindSniffableToy + region 5 (pct 65). (att/3 + 75)×k, 0x4B | AmIOK; region d | region 5 |
| 92 | SnubSprite | 0x004EA220 | 0,2 | sp1, sp2 or (ctx 2) the cursor; IFeelOK **and** IFeelFinicky. MA(100,50;9) + (MA(100,50;2)+MA(0,50;7)+MA(0,50;6))/9; 0x19/0x62 | AmIOK; IFeelOK/Finicky | — |
| 94 | SpraySprite | 0x004EA840 | 0 | sp2 a pet; adj2 0x1B sprite (picked by Area_CollectHosts + d1); rr all 0. MA(100,100;10)×10, 0x62, a 1/0 | AmIOK; d1; d1 (0x13) | MCI-like |
| 97 | StalkAttackSprite | 0x004EB1D0 | 0,2,3 | cat (tested after AmIOK); no shl30 test; sp1 or FindAttackableToy. (att/3 + (MA(0,150;1)+MA(100,150;0))/2)×k; 0x63/0x19/0x4B | AmIOK; FindAttackableToy | speed, adj 0x24 |
| 98 | StealToy | 0x004EB8D0 | 0 (ev 0x13/0x15/0x21) | dog; sp2 a dog holding sp1, active goal 0xF/0x68. 10000 (0x21) or MA(100,50;4)×(trait4 > 50 ? 10 : 1); 0x62 | MatchRelationships | holding, active goal |
| 99 | SuckleSprite | 0x004EC740 | 0 (ev 0x14) | sp1 adj2 0x12, sp2 the cursor; 500 + ... (young/shy/HasState(GetSpriteAttitude(7), 4)), else the MA sum; 0x62 | IFeelOK/Finicky | bio 8, traits 0/1/2 |
| 100 | SunYourself | 0x004EBEC0 | 2,3 | region 7. MA(0,100;0)×(ctx 3 ? 3 : 1), 0x62 | AmIOK | region 7 |
| 101 | SwitchSprite | 0x004EC240 | 2 | dog; shl+0x274 != 0; trait 10 >= 95; first known toy with rel+0 < 40; d1 if toys; MA(100,100;10), 0x62 | AmIOK; d1 | GetAllToys, shelf |
| 102 | TossSpriteWithPet | 0x004ECE50 | 0 | dog; sp2 a pet; sp1 or FindTossToy 0x00511640; rr (1,0,2,0, 0). (m/3 + MA(100,50;5))×k, 0x62 | AmIOK; d1 (0x13) | MCI-like |
| 104 | TugOnSprite | 0x004ED940 | 0 (ev 0x13/0x14) | dog; 0x13: a dog + FindTugToy 0x00511930 (d1); 0x14: a rope (adj2 0x23) from the cursor, bonus 500; 0x62 | AmIOK; d1 | MCI-like |
| 106 | WatchClouds | 0x004EE530 | 2,3 | region 6. (MA(100,75;10)/3 + MA(0,150;0))×(ctx 3 ? 3 : 1), 0x62 | AmIOK | region 6 |
| 107 | WatchObject | 0x004EE910 | 0,3 (ev 0x13/0x15) | **no gate**; no current goal; sp1 or an adj2 0x15 sprite (Area_CollectHosts + d1) above the horizon. MA(100,75;7)/3 + adj 0x1C + Center(GetSpriteAttitude(0x1C)) + m1/3; **0x4B**; sp2 := E always | AmIOK; d1; d1 (rooted recently) | current goal |
| 108 | WrestlePet | 0x004EF160 | 0 | not events 0x18..0x25; a = 1; MCI rr (0,0,1,0, 0) | MCI | MCI |

## 3. Lone pet (self-test, g_ShlGlobals+0x30 = 1)

The cell format is `result dN` (N draws). Filters with neither a result nor a draw are omitted.
Which AmIOK-gated Filters pass depends on the stream, since AmIOK passes half the time at bio 50.

| id | goal | cat ctx 1 / 2 / 3 | dog ctx 1 / 2 / 3 |
|---|---|---|---|
| 3 | AffectionToCursor | - / (51, 0x4B) d1 / (51, 0x4B) d1 | - / (51, 0x4B) d1 / (51, 0x4B) d1 |
| 5 | BeOnLedge | - / (40, 0x4B) d1 / (40, 0x4B) d1 | - / - d1 / - d1 |
| 9 | BurySprite | - / - / - | - / - d1 / - d1 |
| 12 | CatNap | - / (2, 0x4B) / (2, 0x4B) | - / - / - |
| 15 | ChewOnSprite | - / - d1 / - d1 | - / - d2 / - d2 |
| 23 | DigUpSprite | - / - / - | - / - d1 / - d1 |
| 28 | FierceInfant | - / - / - d1 | - / - / - d1 |
| 29 | FollowSprite | - / - / - d1 | - / - / (6, 0x4B) d2 |
| 30 | GiveGiftSolo | - / - / - d2 | - / - / - d2 |
| 33 | GravityGame | - / - d2 / - d2 | - / - / - |
| 38 | Groom | - d1 / - / (85, 0x4B) | - d1 / - / (60, 0x4B) |
| 42 | HoardSprites | - / (2, 0x62) d1 / - | - / - d1 / - |
| 44 | Idle | - / - / (50, 0x4B) | - / - / (50, 0x4B) |
| 55 | LureMouse | - / - d1 / - | - / - / - |
| 56 | MarkTerritory | - / - / (100, 0x19) d1 | - / - / (100, 0x19) d1 |
| 62 | Naughty | - / (2, 0x62) d1 / (2, 0x62) d1 | - / (2, 0x62) d1 / (2, 0x62) d1 |
| 70 | PlayFetch | - / - / - d2 | - / - / - d2 |
| 71 | PlayWithSprite | - / - / - d2 | - / - / - d2 |
| 74 | PushWithNose | - / - d1 / - d1 | - / - d1 / - d1 |
| 79 | RollOnGround | - / - d1 / - d1 | - / - d1 / - d1 |
| 80 | RunAround | - / - d1 / - d1 | - / - d1 / - d1 |
| 84 | SharpenClawsOnSprite | - / - / - d2 | - / - / - |
| 86 | SinkDrink | - / - / - d1 | - / - / - d1 |
| 91 | SniffSprite | - / - / - | - / - / - d1 |
| 92 | SnubSprite | - / - d1 / - | - / - d1 / - |
| 97 | StalkAttackSprite | - / - d2 / - d1 | - / - d1 / - d1 |
| 100 | SunYourself | - / - d1 / - d1 | - / - d1 / - d1 |
| 101 | SwitchSprite | - / - / - | - / - d1 / - |
| 106 | WatchClouds | - / - d1 / - d1 | - / - d1 / - d1 |
| 107 | WatchObject | - / - / - d1 | - / - / - d1 |

Per-search totals: context 1 makes 1 draw (Groom's). Context 2 makes 16 (cat) / 16 (dog), and
context 3 makes 25 / 26. With g_ShlGlobals+0x30 = 0, contexts 1/2/3 make 0 / 7 / 16 (cat) and
0 / 9 / 17 (dog), and only Idle (plus a dog's FollowSprite) is nonzero. Context 0 is all MCI and
event Filters; with no other pet and no toys they return 0, but most still make the AmIOK draw.

## 4. PORT stand-ins (FilterMixin; a lone adult pet in a playscene, no toys, no input)

Only this module's mixin defines these; `petbrain.Brain`'s own methods win once it mixes them in.

**Biorhythms and the shell**
- `PORT_BIORHYTHM` 0x32 (GetPetBiorhythm2 0x00490390): neutral biorhythms; AmIOK draws 1.
- `PORT_SHL_30` 1 (g_ShlGlobals+0x30; ctor 0x004536A0): the VM env's `shl_30` when b.vm exists.
- `get_adj_region(n)` / `area_adj_region_count(n)` (Area::GetAdjRegion 0x00526EB0). This decides
  BurySprite (0), RunAround (4), SniffSprite (5), WatchClouds (6), SunYourself (7), RollOnGround
  (8), SharpenClawsOnSprite (9) and JumpThroughHoop (10). petbrain.Brain reads the running scene's
  (tools/xregion.py, ../areas.md *Area adj regions*); `PORT_AREA_ADJ_REGIONS` {} is only the
  self-test pet's. Also routed to the scene model by petbrain: GetIsCatz / Dogz / Mice / Toyz of a
  sprite, Area_CollectHosts, GetDrawPoint, the pet's GetDrawRect, GetGrabbing, GetRooted,
  IsBasketLike, GetSpriteHoldingSprite1, g_ShlGlobals+0x2B0 (the playpen top).
- `area_get_has_climbable_walls` (Area vslot 0xA0, 0x00526FE0) → false; only the Playpen is true.

**Genome and relationships**
- Genome attitudes are DataValue(50, 0): `genome_behavior_attitude` (PetzInfo+0x5BB84),
  `get_behavioral_attitude` 0x004CD900, `get_sprite_attitude` 0x004CD990 (PetzInfo+0x5BB80).
- `sprite_attitude_value` 0x004CE0E0 → 50 (Similarity + Association).
- `emotion_of` (EmotionManager vslot 0x1C) → 0.
- `get_sprite_relationship(_of)` 0x00512030 → Relationship(50, 0, 0, 0).

**Other pets** (there are none): `get_other_suitable_pet` 0x00531EA0 → None;
`find_pet_by_dependent_id` 0x0049F6F0 → None; `get_is_newborn_of` / `get_is_catz_of` /
`get_is_dogz_of` / `am_i_an_adult_to_you_of` / `active_goal_id_of` → false / -1;
`already_involved_with` 0x004BD440 → false.

**Toys** (there are none): `get_all_toys` 0x0052F780 → []; `get_favorite_toy` 0x00512410,
`get_close_toy` 0x0051D920, `get_hole_to_dig_up` 0x00531040, `get_ppom_of` 0x005763E0,
`find_toss_toy` 0x00511640 (filters.md), `find_tug_toy` 0x00511930, `find_something_to_eat`,
`my_get1_alpo_by_adj` 0x0052F450 → None; `area_collect_hosts` 0x0048B340 → [];
`is_basket_like_of` 0x00520BB0 → false.

**Sprite state** (nothing held, nothing moving):
- → false: `is_shelf_here` 0x0052ED60, `is_shelf_minimized` 0x0052ED30,
  `is_sprite_in_container1` 0x0052EEA0, `is_sprite_in_strong_container1` 0x0052EF40,
  `is_sprite_being_held_by_cursor1` 0x0052EBF0, `get_rooted_of` 0x00520C50,
  `is_sprite_above_horizon1` 0x0052F0F0, `get_active_of` 0x00520860.
- → None: `get_grabbing_of` 0x00520A50, `get_sprite_holding_sprite1` 0x0052F180,
  `get_what_this_sprite_is_holding1` 0x0052F1A0, `g_case_ptr` 0x00643E2C.
- → 0: `get_sprite_speed1` 0x0052E830.
- → '': `get_name_of` (+0x369A).
- `remove_sprites_we_dont_know_about` 0x0051DEE0 → the list unchanged.

**Pet fields**
- `f3E08`, `f3EA4` and `f3ED9` → 0. `f3ED9` is set by PetzInternals::Init to percentChance(5);
  Hairball needs it set.
- `cursor_f3cc4`, `petzinfo_f5bb8c` and `shl_2b0` → 0.
- `get_draw_rect` / `get_draw_point_of` → zeros.
- `meet_food_finickiness_requirement` 0x0049A890 → true.

**Side-effect calls (no-ops):** `look_at_sprite1` 0x0048F150, `push_cat_layered_action`
0x0051A630, `map_and_play_pet_sound` 0x0050B640, `target_sprite_vslot38` 0x00522220.

## 5. Original-code quirks kept (bugs included)

- **Dead branches.** Several `sp2 == cursor ? 0x62 : 0x4B` tests run after sp2 is already
  g_EmptySprite, so they always give 0x4B: ChewOnSprite, PlayWithSprite, RideOnSprite,
  SharpenClawsOnSprite, SniffSprite and StalkAttackSprite. AffectionToCursor's sprite attitude is
  dead too (sp1 was just set to g_EmptySprite).
- **Searches that never work.** Nesting and PutToBed build an AdjMatch they never use and call
  FindSleepToy on an empty list, so they only fire with a passed-in sp1.
- **NULL dereferences in the original.** The port returns 0 for these:
  - GroomCapturedSprite, Nurse and PutToBed call GetIsNewborn on a NULL dependent;
  - Sleep dereferences a NULL dependent;
  - SinkDrink reads the name before its NULL test;
  - several Filters test g_ShlGlobals for NULL before +0x2B, then read +0x30 through it anyway.
- **WatchObject** has no gate, uses priority 0x4B and always overwrites sp2.
- **GenericFindToyMatch** keeps the favourite toy when percentChance(25) *fails* (OB-18).
- **HasState(DV(50, 0), 4)** is true (50 & 4), so SuckleSprite takes its 500 branch whenever its
  event and sprites match.
- **Order of tests.** AmIOK comes before the species test in StalkAttackSprite and SinkDrink, so
  the lone pet draws even when the Filter can't fire. DigUpSprite tests AmIOK before
  g_ShlGlobals+0x30.

## 6. TBDs

- `b.f4AF0` (the pet's point sprite) must be a real sprite object. In the original, SharpenClaws
  and SniffSprite compare sp1 with it, and `petbrain.Brain` has `f4AF0 = None` (= g_EmptySprite),
  which makes `sp1 is b.f4AF0` true for an empty sp1. The self-test's fake uses a sentinel. It is
  not reached for the lone pet (no toy and no region → return first), but it will be wrong once
  regions are wired.
- The region rect count goes through an owner object at XRegion+0x2C; its meaning is TBD.
- The g_ShlGlobals+0x2AC rect (RunAwayFromSprite's +0x2B0) is TBD.
- AlpoSprite vslot 0x244 (IsBasketLike) is overridden only in toy DLLs.
- **Integration with `petbrain.Brain`** (Brain's own members win when the mixin is merged in):
  - `Brain.get_sprite_relationship` (from tools/locomote.py) returns the int 0x32. The Filters
    read a Relationship's `.f0/.f4/.f8/.fC` (FindFetchPartner, MatchRelationships, IFeelOKAbout,
    SwitchSprite), so one Relationship type is needed.
  - `get_other_suitable_pet()` now has Brain's / spritesearch's signature.
  - `map_trait_to_range` and `my_get1_alpo_by_adj` are compatible.

## 7. ../brain.md §3 corrections

- **§3.6, "Filter bytes" column.** It is the gap to the next function, not the Filter's size. Eat's
  Filter is 0x550 = 1360 bytes, not 2066; the rest is up to GoalEat::Execute 0x004DA270.
- **§3.2, "Filters that draw directly".**
  - Eat has no `rand()` in its Filter. The draw at 0x004DA321 belongs to GoalEat::Execute.
  - The list omits SharpenClawsOnSprite and SniffSprite, which inline the region-point rand().
  - Many more Filters draw through callees: AmIOKToDoStuff (36 Filters directly, and the 23 that call MCIFilter), IFeelOKAbout /
    IFeelFinickyAbout, and the toy finders. The finder-only cases are PlayFetch (FindFetchToy),
    GiveGiftSolo / GravityGame / PlayWithSprite / StalkAttackSprite (FindPlayToy / FindAttackableToy),
    ChewOnSprite (FindChewToy), BurySprite (FindBuryToy) and RideOnSprite / SharpenClawsOnSprite
    (PickFrom2).
- **§3.6, WatchObject.** The goal bytes (0,0,1,0,0,0,0,1) are not applied by its Filter, which has
  no gate.
