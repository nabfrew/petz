# The Toy Closet and the Clothes Closet (tools/closet.py, faithful/closet.js)

Both closets are areas whose DLL only makes one sprite: `Area_ToyCloset::RealInitArea`
ToyCloset!0x100012C0 / `Area_ClothesCloset::RealInitArea` ClothesCloset!0x100012B0 call
DownloadArea::RealInitArea, (Toy Closet: a Ledge,) `new Sprite_TClo` / `Sprite_CClo` (g_TClo
0x00643FD0 / g_CClo 0x00643E80), `InitTClo(GetNewSessionID(1000), libs)` and the area's
MoveAlpoInside(closet, NULL). Everything else is exe code. `Sprite_CClo` is `Sprite_TClo`
instruction for instruction (tools compared: RunClicks, RunAlways, FixRects, GetDropTest,
MoveAlpoInside, NukeToyz / NukeClot; Draw differs only in register allocation and the inset table);
the differences are the list filter (`LoadInfo::IsClothingSpec` 0x00545760: id >= 15000), the
registry names and the row insets. The Toy Closet DLL's GetShlMode 0x100011E0 returns 1 (base Area
0x00527090: 2); the Clothes Closet keeps 2. Neither overrides GetMoveCase / GetMovePetz: the case
and the pets come along. Port: tools/closet.py `Closet` (one class, `KINDS` for the two),
tools/scenebeh/Toy_Closet.py / Clothes_Closet.py (`init_area`; `init` for the workbench), and the
mirrors faithful/closet.js, faithful/scenebeh/Toy_Closet.js / Clothes_Closet.js.

## The list (LoadToyzData 0x005662E0, VERIFIED 0x00566425..0x00566781)

Runs at the first RunAlways after the ctor's reload flag (+0x3CD0 = 1), i.e. at the first visit:

1. `XCursor::JumpCutToCursor(-99)` (the wait cursor).
2. `"Toy Closet's ListSize"` / `"Toy Closet's NameInfo"` (the Clothes Closet: `"Clothes Closet's ..."`):
   the DLL paths (LoadInfo+0x202, 0x104 bytes each) seen before.
3. The s_DownloadedToyz entries (id descending) with `flags & 2` and IsClothingSpec false (Toy
   Closet) / true (Clothes Closet), split into known (path saved) and new.
4. The list: the first (known + 1) / 2 known entries (badge 0: byte 0x005A2BC0 / 0x005A1A20),
   each new one (its path appended; badge = !(flags & 1)), the remaining known ones (badge 0). So
   new items land in the middle of the shelf, which opens on the middle (step 6).
5. ListSize / NameInfo written back (none: both deleted).
6. `DLLNew(3, path, index)` per entry: its `_Away` filmstrip (+0x3CC4); scroll column +0x3CD4 =
   (n / rows) / 2 - cols / 2; g_ShlGlobals+0x2C4 = 1.

Both CDs: 343 toyz, 101 for the Toy Closet, 133 for the Clothes Closet (empty registry: scroll 6 /
9). No ExtraToyDllItem entry qualifies.

## The grid (ctor 0x005650C0, FixRects 0x00565E30)

8 columns x 5 rows = 40 cells over the ToysA frame's bounds (the shelf +0x3CD8); cell width =
w / 7 + 1, height = h / 5 + 1; cell i is column i / 5, row i % 5, its left edge shifted by
-cw / 2 - 2 (the first and last columns hang half outside the shelf: they are cut by the clip
+0x3CE8 = the shelf with bottom + 20). Entry of cell i = scroll * 5 + i; the scroll runs from
2 - cols = -6 to n / 5 - 1.

## RunClicks 0x00565840 (VERIFIED)

AlpoSprite::RunClicks first (the closet is not grabbable: nothing). s_UserGrab set, or s_UserStop
set to another sprite: every held button pops up, return. A fresh left press in the shelf rect:
the first cell under the cursor with countdown 0 and an entry in range is **taken** (below).
Buttons (ButtA left / ButtB right; state +0x3C88, pressed-frame offset +0x3C90, "off the button"
+0x3C98): a press on one -> g_ShlGlobals+0x49C = 10, state 1, offset +1, the repeat tick 0; a release
-> state 2 when on it, else 0; while held, sliding off / back on pops it up / down. Held: every 4th
tick from the press the scroll moves by one (a change plays Sounds_Case 0 and dirties the shelf;
the cells' countdowns are cleared either way). No rand() of its own.

**Take** (0x0056593F..0x00565A75): `DLLNew(2, path, index)` + dynamic_cast<ToySprite> (NULL: try the
next cell), `InitToy(1, NULL)` (vslot 0x2DC), the item's banner event to BannerAble::s_BEvent,
`SetGrabbing(cursor, 0)`, `PlayFoleySound(0, -1)`, the grab cursor, `Oberon::MoveAlpoToHost(item,
closet, -1)` then `Oberon::MoveAlpoToHere(item, -1)` (into the area, grabbed), +0x49C = 10, the cell's
countdown 14 (the cell stays empty until RunAlways counts it down: sound 1 at 1), the badge 0,
SetDirty(true).

## Drops

`GetDropTest` 0x00566080: the dropped sprite's draw point or the cursor in the shelf -> 2 when
(GetCaseable or not GetSaveable) and not GetContainsPet, else 1 (parent an Area). On 2 the cursor's
drop calls the closet's Host `MoveAlpoInside(item, cursor)` 0x00566180: a toy -> its session id
noted (+0x3D20), `SetShouldIBeDeleted(1)`, `PlayFoleySound(1, -1)`. The shelf itself does not change:
the closet lists every installed item, a copy comes out each time.

`NukeToyz` 0x00566890 / `NukeClot` 0x00560F60 (Options > Cleanup Toy Closet 20045 / Cleanup Clothes
Closet 20046, enabled only in that closet): every toy of the current area (GetHostList ToyzMatch,
recursive through EOpen-3 hosts) with adj 4 == -1 and no pet inside -> MoveAlpoInside(toy, NULL)
(no sound).

## Draw 0x005669E0 (VERIFIED)

The closet's frame (SizeA) is **not** drawn: the shelf is part of the area's background bitmap (the
two compared: only dither differences). Per cell with an entry, its _Away strip and countdown 0:
frame AwayA + row, centred on the cell (XTRect_Centre 0x004A7ED0), bottom moved to
cell.bottom - inset[row] (Toy Closet {7, 8, 10, 10, 10}, Clothes Closet {10, 10, 10, 11, 12}),
drawn when it overlaps Draw's clip, clipped to +0x3CE8. The "new" badges: NewsA + row of the closet
strip, interior columns only (rows <= i < 40 - rows), centred, its **top** moved to
cell.bottom - inset[row]. Then ButtA / ButtB + offset at their rects, clipped to themselves. The port
draws it as `case_draw` 'clipframe' ops (tools/scene.py, tools/xstage.py; faithful/scene.js drawClip,
faithful/xstage.js).

## Dressing (TBD, not ported)

The clothing items are `Sprite_Clot_Flat` / `Sprite_Clot_More` (ToySprite subclasses with a `Clot`
base at -0x20; res/Clothes/*: CLZ/*.bin `[Flat Clothing]` / `[Add Clothing]` descriptions with
per-species ball overrides and textures). The port makes them as generic toys (PORT).

- `Sprite_Clot_Flat::RunClicksDropped` 0x00573D60 (More 0x00574140): `Clot::DropOnPet(GetDrawPoint)`
  (Clot vslot 8); true -> the pet's vslot 0x77C (0xF, item, cursor), `PlayFoleySound(1, -1)`,
  `SetShouldIBeDeleted(1)`; else ToySprite::RunClicksDropped.
- `Clot::DropOnPet` 0x00573840: only when g_CurrentArea is the Clothes Closet; the area's pets
  (PetzMatch) whose draw rect holds the point (and not under the case, or the pet's vslot 0x1B8
  (case, 1)): the ClothingInfo list by species (pet +0x4B74 -> +0x142C == 2: Clot+8, else Clot+0x14) ->
  `Clothing::PutOnNearestEmptySlot` 0x00405940 on the pet's Clothing (+0x4B74 -> +0x462C); true ->
  the pet's vslot 0x450(0xF3), Clot+4 = the pet.
- `Clothing::PutOnNearestEmptySlot`: among the ClothingInfos whose slot (type) is free, the one with
  the least `XBallz::HitTestDistance` (its base ball, vslot 0x18) to the point; `Clothing::AddTo`
  0x00404AB0, `XBallz::ClothesAddBallzChanged`, the sprite's rect moved by its glue ball's offset
  change.
- Putting on: `ClothingInfo::PutOn` 0x00402360 -> `FlatClothingInfo::DoPutOn` 0x00402C50 (recolour /
  retexture the pet's own balls) / `AddClothingInfo::DoPutOn` 0x00403DC0 (extra balls attached to the
  skeleton); `Clothing::PutOnAll` 0x004042D0 / `TakeOffAll` 0x004045C0 / `RemoveSlot` 0x004047E0.
- Saving: the .pet already carries `pfarray<ClothingSpec,17>` and the clothing list
  (tools/petfile.py round-trips them raw; `Clothing::SaveClothingSpec` 0x00405780 refreshes them).

What is left for dressing: the CLZ parser (`ClothingInfo::InitFromFile` 0x00401720 / `Parse`
0x00402270 / `FlatClothingInfo::Parse` 0x00402650 / `AddClothingInfo::Parse` 0x004035E0), the
Sprite_Clot_* classes (InitToy 0x00573CB0 / 0x00574040, PlayFoleySound, GetHoldMagic), the ballz
side (HitTestDistance, the Flat recolour and the Add balls in tools/petsprite.py / faithful/pet.js), the
pet's reaction (vslots 0x450 / 0x77C), taking clothes off, and the ClothingSpec decoding in the
.pet.
