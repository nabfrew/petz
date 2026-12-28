# Sprite search: Match, Host::GetHostList, the CharacterSprite search vslots

Port: `tools/spritesearch.py` (self-test `python tools/spritesearch.py [--scene S --lnz L --lnz2 L2]`).
Labels for things the label files don't name: `labels.csv`.
Everything below was read in the disassembly (`tools/x86dis.py`); the decompiler was only a guide.

## The root and the tree

- `[0x00643AD0]` = `g_Oberon` (0x00643AC0) + 0x10 = **the current Area**. Its Host base is at offset 0
  (GetAllToys passes it straight in as `Host*`; `Area::RemAlpoExtraCode` 0x005286B0 compares `this`
  with it). Its Host list is the area's children in Host order: **the port's `run.area`**.
- `Host` fields: +8 byte "initialised" (InitHost 0x0053CC90 sets it to 1), +9 name ("%s" area name
  / "%s %d" sprite name), +0x109 byte *slotted* (InitHost's bool: the child array is pre-sized
  with nSlots NULLs), +0x10C `EOpen`, +0x110 child array, +0x114 count, +0x118 capacity.
- An AlpoSprite's Host sub-object is at +0x3430, so +0x3438 (= Host+8) says "this sprite is a host";
  +0x3B68 is the Host the sprite is in.
- Who is a host:
  - every Area: InitHost(EOpen 3) (sceneanim docstring; the Crib too);
  - **pets**: `PetSprite::InitPetSprite` 0x0054CF90 calls `InitHost(EOpen 3, slotted, 1)`: one slot,
    the sprite the pet holds;
  - toy hosts (their DLL's InitToyHostStuff): Coal Bag / Olive Treat Dish `InitHost(1, false, 0)`,
    Circus Cannon `InitHost(3, false, 0)`; the port keeps their items in `t['vars']['hosted']`;
  - the case (`g_Case_ptr` 0x00643E2C): not modelled by the port.

## Match family (all `XSmartObject`, `XDLink`)

| class | vtable | layout / Test |
|---|---|---|
| Match | 0x0059A790 | +0 vtbl, +4/+8 XDLink, +0xC EMatch. ctor 0x0047C690. Test 0x0047C6E0 = true |
| PetzMatch | 0x00599538 | Test 0x00454F40 = GetIsPetz (vslot 0x10) |
| ChrzMatch | 0x0059D534 | Test 0x0052EBE0 = GetIsChrz (0xC) |
| MiceMatch | 0x0059A774 | Test 0x0047C840 = GetIsMice (0x1C) |
| ToyzMatch | 0x0059DB0C | Test 0x0053E1D0 = GetIsToyz (0x20) |
| ClotMatch | 0x005A1DDC | Test 0x00561130 = GetIsClot (0x24) |
| BaskMatch | 0x0059D550 | Test 0x00531480 = IsBasketLike (0x244) |
| DoorMatch | 0x0059AD08 | Test 0x004A21E0 = GetAdjValue(0) == 2 |
| LiveMatch | 0x005A3AEC | +0x10 index; Test 0x00546C70 = GetIsPetz && GetMyAdoptedPetIndex(1) (0x8F8) == +0x10 |
| GUIDMatch | (no RTTI vtable found) | +0x10 short[]; Test 0x00546C40 = sprite id +0x3698 == ids[i] |
| ManyMatch | 0x0059A87C | ctor 0x004CB120; Test true, GetTestSize 0x00490B90 = 1 |
| AdjMatch | 0x0059A85C | ctor 0x004CB140, size 0x34: +0x10 pfvector EAdj, +0x1C ETest, +0x28 int values; GetTestSize = +0x14; Append 0x004C11A0 |
| MaxiMatch | 0x0059E20C | +0x10 Match*[], +0x14 n; Test 0x005469D0 = subs[i]->ScreenAlpo(sp) != NULL |

vtable slots: +0xC ScreenAlpo, +0x10 Clone, +0x14 Test(AlpoSprite *, int), +0x18 GetTestSize.

- `Match::ScreenAlpo` 0x00545980: NULL or `GetShouldIBeDeleted` (vslot 0x68) -> NULL; EMatch 2 returns
  sp when Test(sp, 0) is **false**; any other EMatch when it is true.
- `ManyMatch::ScreenAlpo` 0x005467A0: n = GetTestSize(); EMatch 0 = all n Tests (n = 0 passes),
  1 = any (n = 0 fails), 2 = none (n = 0 passes), other = NULL. Early exit at the first decider.
- `AdjMatch::Test` 0x00546AF0: GetAdjValue(adj[i]) vs value[i]: 0 `==`, 1 `>=`, 2 `<=`, 3 `!=`,
  4 `|d-v| < 10`, 5 `|d-v| < 20`, other false.
- `Match::ScreenList(vec, keepNulls)` 0x005459D0 / 0x00545B50: keepNulls -> each entry replaced by
  ScreenAlpo(entry), returns the count; else compacts to the passing entries. The two-list
  overloads 0x00545D50..0x00546460 are ported by reading (TBD: not called by anything ported).
  `CountMatch` 0x00546700 / 0x00546750: number of entries with ScreenAlpo != NULL.

## Host::GetHostList(out, match, flags) 0x0053D220

Returns the number of entries appended (`out.count - start`). Flags:

| flag | meaning |
|---|---|
| 0x10 | clear `out` first; removed from the flags passed down |
| 2 | **recursive, all**: each non-NULL child: append if matched; then, if the child is a host (+0x3438), recurse with the same flags (pre-order, depth first) |
| 4 | **by EOpen**: this host's +0x10C == 1: only the *last* child (if matched), then recurse into it; >= 2: as flag 2; 0: nothing. Recursion re-applies the EOpen test per host. Bug: the "skip NULL last slots" loop counts `i++` from count-1, reading past the array when the last slot is NULL (PORT: stops at the end) |
| 8 | **areas only**: only if this host's EOpen == 3, then as flag 2 (so it descends only through EOpen-3 hosts: areas, pets, Circus Cannon) |
| 1 | (without 2/4/8) on a slotted host (+0x109): one entry per slot, ScreenAlpo(child) - NULL kept so indexes match slots |
| 0 | this host only: the matched children, in order |

Priority: 2, then 4, then 8, then (slotted and 1), else 0. Wrappers: XTSmartPtr overload 0x0053D760,
and the cdecl templates 0x0048B340 (raw), 0x00514860 / 0x005325E0 (smart pointers): flag 0x10 clears
the caller's vector, GetHostList into a temporary, appended. Their 5th argument is a by-value type
tag (built by 0x004BA460 / 0x005323B0, destroyed after), not used. `GetHostSize(Match, flags)`
0x0053D960 has the same branch structure with `CountMatch` (TBD: not ported).

## The search vslots (CharacterSprite; PetSprite vtable 0x0059EFC8)

| vslot | VA | what |
|---|---|---|
| 0x388 | 0x0052F780 | **GetAllToys(bool recurse, AlpoSprite *host, out, bool extra, bool append)**: AdjMatch(EMatch 0): adj0 == 6, adj2 != 0x10, adj2 != 0x1C, extra: adj2 != 0x21, adj8 <= 0x63. host NULL: area list (flags recurse ? 2 : 0) then, for every pet directly in the area (PetzMatch, flags 0), that pet's Host list (flags 0). Else host+0x3430's list (flags recurse ? 2 : 0). Unless append, out is cleared; non-NULL entries appended; returns out.count. No rand(). StateLookAroundAtToys calls (false, NULL or g_Case, &+0x48E4, false, false). **Bug kept**: recurse with host NULL lists a toy a pet holds twice |
| 0x384 | 0x0052F450 | **MyGet1AlpoByAdj(bool recurse, host, ...)** `__cdecl` varargs (EAdj, ETest, int) triples until EAdj == -1; AdjMatch EMatch 0; same host / pet-held collection as GetAllToys (raw pointers); result `list[(rand() >> 2) % n]`: **one rand() when n > 0**, NULL and no draw otherwise. Does not exclude the caller |
| 0x424 | 0x00531C50 | **GetOtherPetSprites(out, EChrz kind)**: kind -1: PetzMatch, else AdjMatch adj1 == kind (any sprite: 0 cat, 1 dog, 2 mouse); area, flags 2; every hit except `this` appended (out NOT cleared); returns out.count != 0 |
| 0x428 | 0x00531EA0 | GetOtherSuitablePet(out, EChrz): GetOtherPetSprites(-1) (its EChrz unused); +0x3CE4 if set and a pet, else the first with GetIsDependent (0x138 -> PetzInfo 0x00556D40) false |
| - | 0x0052FBA0 | GetSpritePtrFromGenericType(tok): >= 100 the AlpoSprite (any kind: g_PetSpriteList = g_Oberon+0x4C holds every AlpoSprite, Oberon::AddAlpo 0x0054A3D0) with id +0x3698 == tok; 1 cursor, 2 g_Case, 3 GetOtherSuitablePet; 0, 4..6, < 0 NULL |
| 0x31C | 0x0052E630 | GetSpriteLocation1(sp): NULL -> own draw point; in shelf (0x34C) and shelf minimized (0x350) -> (g_ShlGlobals+0x274 && +0x30 ? g_Case : [0x00643D94])'s draw point; else sp's draw point. XSprite::GetDrawPoint 0x0045D180 = rect centre, C division |
| 0x318 | 0x0052E550 | **GetDistanceToSprite1(sp)**: location(sp) - location(this), int32 dx²+dy², fsqrt, rounded half up (0 when 0). No rand() |
| 0x32C | 0x0052E920 | GetSpriteDrawRect1(sp): NULL -> g_CursorSprite's rect; shelf-minimized -> icon point ±10; else sp's +0x140 |
| 0x374 | 0x0052F240 | **AmIOverlappingWithSprite1(sp)**: strict rect intersection of own GetDrawRect and GetSpriteDrawRect1(sp) |
| 0x340 | 0x0052F180 | GetSpriteHoldingSprite1: NULL -> NULL, else GetSpriteHoldingThis 0x005267C0: cursor (itself, or sp->GetGrabbing +0x3C40 == cursor) -> cursor; else the first pet directly in the area whose GetControlSprite (+0x32FC) == sp |
| 0x344 | 0x0052F1A0 | **GetWhatThisSpriteIsHolding1(sp)**: cursor -> s_UserGrab_ptr 0x00643204; a pet / mouse (IsThisAPet 0x00520C80 / IsThisAMouse 0x00520CA0) -> GetControlSprite; else NULL |
| 0x35C | 0x0052EEA0 | **IsSpriteInContainer1(sp)**: NULL false; held by a pet false; in a non-pet AlpoSprite's Host list (dynamic_cast of +0x3B68) true; else GetRooted (0x264; AlpoSprite false) |
| 0x354 | 0x0052ED60 | **IsShelfHere0**: g_Case && dynamic_cast<Area>(g_Case->+0x3B68) == current area |
| 0x350 | 0x0052ED30 | IsShelfMinimized0: IsShelfHere0 && g_Case+0x3C68 == 0 |
| 0x34C | 0x0052ECA0 | IsSpriteInShelf1(sp): mouse -> its state machine (+0x3D08) state == 1; else IsShelfHere0 && sp's host sprite == g_Case |
| - | 0x004CD690 | Personality::DoIKnowOfSprite(sp): NULL false; PetSprite+0x4B74 -> +0x5BB7C records (+0xC data, +0x10 count, 0x24 bytes): a pet by GUID (+0x39B8 vs record+0x10, UuidEqual), else GetClassID (0x188) == record+0x20 (short) |

rand() draws: only **MyGet1AlpoByAdj** (one, when something matched). Nothing else here draws.

Adjective values (GetAdjValue 0x00520730 reads +0x3AC8[i]; the AlpoSprite ctor fills -1):
toys adj0 = 6 (InitAlpoSprite) + their DLL's InitToyExtraCode; props adj0 = their EType (3 lair, 4
Sprite_Prop-like, 5 Sprite_Cabn-like; extract/scenes/*.json `alpo`, ../areas.md); Sprite_Hole adj0 = 4, adj2 = 0x10;
Sprite_Dirt adj0 = 6 (a toy to the searches; tools/digsprites.py); pets adj0 = 0, adj1 = EChrz
(0 cat, 1 dog), adj7 = 0x10 cat / 0x12 dog (InitPetSprite 0x0054D001..0x0054D02E); mice adj1 = 2,
adj0x24 = 100, adj8..10 (InitMouseSprite 0x00547780).

## Mapping to the port

- root -> `spritesearch.area_host(run)` = `Host(run.area, EOpen 3)`.
- a sprite's Host -> `host_of(sp, run)`: pets: one slot `s['vars']['held_slot']` (tools/hold.py's Host::AddAlpo / RemAlpo: None is the NULL slot);
  toy hosts: `t['vars']['hosted']` with EOpen from `TOY_HOST_EOPEN`; `'case'`: `run.case['hosted']`.
- `get_host_list(host, out, match, flags, run)`; the vslots take `b` (a `petbrain.Brain`: `.pet`, `.rng`).
- Self-test, Family_Room, seed 1, a Calico (pet:0) + a Bulldog (pet:1):
  - GetAllToys(false, NULL) = Cuckoo Clock, Yellow Picture Frame, Blue Dog Brush, White Pillow,
    Blue Pillow, Wool Scratching Post (the area's toy order; the props have no adj array);
  - GetAllToys(true, NULL, extra) = Blue Dog Brush only (the others have adj8 = 100);
  - MyGet1AlpoByAdj(adj0 == 6) -> Yellow Picture Frame (one rand()); (adj0 == 6, adj2 == 0x2D) -> NULL, no draw;
  - GetOtherPetSprites(-1) = [pet:1]. Snow_Scene: GetAllToys(true, ..) also returns the Coal Bag's coal.

## PORT / TBD

- Props' adj arrays: every scene prop's InitAlpoSprite EType is in its scene JSON `alpo` (checked
  against each Area DLL's vslot 0x1F8 / SetAdjValue calls, props.md); the Gypsy Circus art
  parts / dials / pump handle never call InitAlpoSprite (adj0 -1, faithful).  Adj0 4 / 5 keeps a
  prop out of a toy's "over" union (toyphys).  Sprite_Hart (Adoption Center, EType 4) is not ported.
- PORT: the toy dicts don't record their InitHost EOpen: `TOY_HOST_EOPEN` (Coal Bag 1, Olive Treat
  Dish 1, Circus Cannon 3; others 3 when they have `hosted`).
- PORT: pets hold nothing yet: `vars['held']` (GetControlSprite +0x32FC and the pet's one Host slot are
  the same sprite only by assumption; TBD whether every held sprite is moved into the pet's Host).
- PORT: no case: IsShelfHere0 / IsShelfMinimized0 / IsSpriteInShelf1 read `run.case` (`in_area`,
  `open` for +0x3C68, `hosted`, `point`) when a run provides one (tools/petcase.py);
  `[0x00643D94]` is TBD.
- PORT: no mice, clothes, adoption index, GUIDs, class ids, acquaintance records (DoIKnowOfSprite
  needs `b.known`), sprite ids (`s['sid']`), +0x3CE4, GetIsDependent, user grab, GetRooted overrides,
  IsBasketLike overrides.
- PORT: the cursor's rect/point = `run.mouse`.
- PORT: the flag-4 EOpen-1 scan past the end of the array stops at the end.
- PORT: GetDistanceToSprite1 returns 0 where the original takes sqrt of a negative (int32 overflow).
- TBD: GetHostSize 0x0053D960 (count form), the two-list ScreenList overloads, Area_CollectHosts's
  old label comment (it has 5 args, the 5th a type tag).
