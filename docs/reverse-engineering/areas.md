# Playscenes (`Area/*.env`), toys (`Toyz/*.toy`) and clothes (`Clothes/*.clo`)

All three are **PE DLLs with code + resources** ("downloads", class `XDownload`). The code
(MSVC6, image base 0x10000000) imports ~300 functions from `Petz 4.exe` **by ordinal**
(`tools/dlldis.py DLL ADDR|EXPORT [--func]` disassembles them with the ordinals resolved to the
exe's export names; `--imports` lists them). Catz and Dogz CDs ship identical copies of every
common file; Dogz has a few extra toys. Extract with
`python tools/extract_breeds.py "game/catz4/Area/*.env" "game/catz4/Toyz/*.toy" "game/dogz4/Toyz/*.toy" "game/catz4/Clothes/*.clo"`
(-> `res/Area|Toyz|Clothes/<stem>/<TYPE>/<NAME>`), then `tools/filmstrip.py`, `tools/area.py`,
`tools/rc1003.py`.

## Common DLL interface

Exports (all four kinds): `GetLoadInfo`, `GetSprite`, `GetFilmstrip`, `GetDLLVersion`.

| Export | Family Room.env | Meaning |
|--------|-----------------|---------|
| `GetLoadInfo(vec, type, path, libs)` | 0x10003290 | thunk to `XDownload::GetDefaultLoadInfoFromDLL` 0x004392F0 |
| `GetSprite(LoadInfo&, libs)` | 0x100032C0 | `switch (LoadInfo+0x308)`: index 0 = `new Area_FamilyRoom` (a `DownloadArea` 0x00528800 subclass, 0x920 bytes), others = plain `XDownload`; then `XDownload::InitDownload` 0x00439030 |
| `GetFilmstrip(LoadInfo&, libs)` | 0x10003450 | `XDownload::GetFilmstripFromDLL(nameTable[LoadInfo+0x308], libs)` 0x00439870 |
| `GetDLLVersion()` | 0x100034A0 | returns 0x44000007 |

Resources every DLL has:

| Resource | Contents |
|----------|----------|
| `STRING` 1000 / 1001 / 1002 (/1004) | display name / **file name** / base name (art folder and resource prefix, e.g. `FamilyRoom`, `Cloc_M1`, `Clot_PantsWrap`). `GetDefaultLoadInfoFromDLL` rejects the DLL unless 1001 equals the DLL's file name without extension (`_stricmp`): renaming a DLL disables it. 1004 defaults to 1001. String 5 = "(c) 1997 PF.Magic, Inc." |
| `RCDATA 1003` | LoadInfo table: `u32 count`, then `count` x 72 bytes `{char className[32]; char displayName[32]; s32 id; s32 kind}`; size must be `count*72+4`. E.g. `Area_FamilyRoom / Family Room / 5004 / 5`. `tools/rc1003.py` dumps all |
| `TXT BEVENT_<base>` | tab-separated "tips"/banner events (text, `X`, 14 numbers: notes/banner.md) |
| `TXT SOUNDS_<base>` / `SOUNDS_AREA_<base>[_<prop>]` | `Sounds root path=...` then one WAV path per line (sound index = line); WAV paths resolve to `WAV <NAME>` resources of the same DLL |
| `WAV *` | the sounds |

`id` ranges: areas 5000-5017, toys 10001-10146, clothes 15xxx. `kind` (flags, TBD in detail):
areas 1 (Back Yard, Beach, Kitchen), 5 (Family Room, Adoption Center, closets, Editor), 33 =
`*Trn` transition scenes, 65 = travel destinations (Arabia, Circus, Snow, South Seas, Wild West);
toys/clothes 3 = shown in the toy case/closet, 1 = not offered directly, 0 = sub-item of
another entry (seeds' flowers, Love Mist, Xmas lights), 131 = Milk Bottle.

## Playscenes (`Area/*.env`, 18 DLLs)

| Resource | Contents |
|----------|----------|
| `BMP <BASE>` | 1024x768 8-bit background (all share the `PALETTE.bmp` colour table) |
| `BMP ICON_<BASE>` | 25x25 scene-menu icon (Wild West's is 24-bit) |
| `SRF <BASE>` | surface map, below |
| `FLH/FLM <BASE>_<PROP>` | animated props (`FAMILYROOM_FIRE`, `_WINDOWA`, `_SEAT`, `_LAIR_A/B`; `KITCHEN_CABINETA..E`, `_SINK`, `_WINDOWA/B`...) |
| `TXT ABOUT_<BASE>` | scene description text; `BEVENT_<BASE>`, `SOUNDS_AREA_<BASE>[_<PROP>]` |
| `LNZ <xx>-<BASE>HOST` | travel scenes only: the two host pets (e.g. `MT-ARABHOST` mutt, `SI-ARABHOST`), LNZ text pointing at `\ptzfiles\dog\dogmaster.lnz` + breed overrides |
| `WAV` | ambient and prop sounds |

`*Trn` scenes (`ArabiaTrn`, `CircusTrn`, ...) are `TransitionArea`s: background + surface + sounds,
no props. `Editor.env` is the playscene editor (its own classes `Sprite_Surface`, `Sprite_Ledge`,
`Sprite_Horizon`...; no background BMP, just `DEF_ICON`, `ICONS` filmstrip).

### Load path

1. `DownloadArea::DoInitDownload` 0x00529070: `LoadString(1002)` -> background path
   `\Art\Sprites\Area\<base>\<base>.bmp` (stored at `this+0x7C4`).
2. `DownloadArea::RealInitArea` 0x00528E40 (DLL subclasses override it and call it first):
   `XSound::XSoundInit("\Art\Sprites\Area\<base>\Sounds_Area_<base>.txt")`, banner events
   from `BEvent_<base>.txt`, `new SurfaceMap("\Art\Sprites\Area\<base>\<base>.srf")` -> `+0x8C8`,
   area rectangle `DownloadArea::s_AreaLoc` 0x00643240 (from `GetMaxWindowSize` if unset),
   `Oberon::AddArea`, `Host::InitHost`, then `vtbl+0x4C` (SetAdjRegion) and `vtbl+0x0C` (LoadToyz).
3. `DownloadArea::LoadBackground` 0x00529110: `Filmstrip::LoadBMPFilmstrip(path, 0xFA, true)`
   (always converted to the 8-bit game palette, see filmstrip.md *BMP remap*) ->
   `XStage::LoadTilePort(fs, false)` 0x004693D0: the stage's tile port is an `XDrawPort` of
   `(256/w+1)*w x (256/h+1)*h` pixels filled with opaque copies of the image (1024x768 -> 1x1;
   small wallpapers get tiled). The base `Area::LoadBackground` 0x005273F0 instead loads
   `\Resource\Wallpaper\<name>` (desktop mode; on failure resource 0x1FC and string 0x1B5A).
4. `DownloadArea::LoadAreaIcon` 0x005295C0: `\Art\Sprites\Area\%s\Icon_%s.bmp` via
   `XOpenDIB`/`XRemapDibColor`/`XBitmapFromDib` (an HBITMAP for menus, not a filmstrip).
5. Scene contents are **code in the DLL, not data**. Family Room (`Area_FamilyRoom` vtable
   0x10006070) overrides:
   - `RealInitArea` (slot +0xC4, 0x10002B30): base, then `new Ledge` x2 (coordinates as
     immediates), `new Sprite_Lair` x2 with `\Art\Sprites\Area\FamilyRoom\FamilyRoom_Lair_A.flm`
     / `_B.flm`, registers goal `GoalWatchFire` ("familyRoom_watchFire").
   - `RealFillOnce` (+0x1C, 0x10002E50): default toys by display name ("Cuckoo Clock",
     "Yellow Picture Frame", "White Pillow", "Wool Scratching Post", "Blue Pillow", "Blue Dog Brush").
   - `SetAdjRegion` (+0x4C, 0x10002F50): `XRegion::RealAppend`s 10 hard-coded rectangles to
     region 3, the XRegion at `[this+0x65C] + 3*0x34` (e.g. (0,0,243,140), (0,140,111,224),
     (813,233,1024,289)); they touch but do not overlap, so RealAppend keeps all ten: the window
     between them is not wall.
   - `GetHasMice` (+0x9C), `InitTempAlpo`/`KillTempAlpo` (+0x110/+0x114).
   - Prop classes defined in the DLL: `Sprite_Fire` (`FamilyRoom_Fire.flm` +
     `Sounds_Area_FamilyRoom_Fire.txt`, groups `KnobA FireA BurnA..C`), `Sprite_WinF`
     (`FamilyRoom_WindowA.flm`), `Sprite_Lair`.
   Per-scene classes (from RTTI): Back Yard `Sprite_Prop Sprite_Util GoalDistantDogBarking`;
   Beach `Sprite_Clds Sprite_Plns Sprite_Wave`; Kitchen `Sprite_Cabn Sprite_Sink Sprite_WinK`;
   Circus `Sprite_BalloonPumpHandle Sprite_CircusArtPart Sprite_LocalCircusProp Sprite_WagonShelves`;
   Snow `Sprite_GeeseEW/NS Sprite_Smoke Sprite_Snow Sprite_Tree GoalActCold GoalRunAndSlide
   GoalWatchSnowman`; South Seas `Sprite_Ship`; Wild West `Sprite_DoorWW Sprite_Pump
   Sprite_PumpHandle Sprite_Trough Sprite_WantedPoster Sprite_WaterFlow`; Adoption Center
   `Sprite_Adpt`; closets `Sprite_CClo`/`Sprite_TClo`. **The port has to transcribe each
   DLL's init code (ledges, regions, prop placement) by hand**: TBD per scene.

### Scene layouts (`extract/scenes/*.json`)

Each DLL's init code transcribed by hand into one JSON per scene, every value with the VA it was
read from: `overrides` (vtable slots), `flags` (persistent per-scene state, e.g. Family Room
`fireBurning`, Kitchen `cabinetAOpen`, with defaults and their `%s %d's ...` save keys), `ledges`,
`adjRegion` (every `XRegion::RealAppend` of `SetAdjRegion`, in call order: `list` = the EAreaAdj
index, checked against each DLL run under Unicorn), `sprites` (props: class, `filmstrip`, start
`frame` `{group}` or `{index}`, `rect` = `"bounds"` (`SetDrawRect(GetBounds(frame))`),
`{"topLeft": [x, y]}` (the frame's bounds moved there) or `{"rect": [l,t,r,b]}`, `z` bias,
`sortFlag`, `draw` = what the Draw override draws, `when` = creation condition), `toys` (default
toys of `RealFillOnce`), `hosts` (travel scene host pets), `choices` (random outcomes at entry,
e.g. Snow Scene `smoke`, with the `rand()` calls that decide them). Conditions: `{"product": [..]}`
(g_ShlGlobals+0x278: 0 Catz, 1 Dogz, 2 both), `{"flag": k}`, `{"choice": k, "is": v}`,
`{"not": c}`, `{"refill": false}`. A frame `{"group": G, "plus": cond}` is G's first frame + 1 when
cond holds; `{"byProduct": [c, d, both]}` picks by installed product (Sprite_Adpt);
`{"byFlag": f, "groups": [...]}` takes the first frame of `groups[flag]` (Wild West trough level).
More rect forms: `{"centre": [x, y]}` (SetDrawPoint 0x00522220 on the zero rect, then the first
`Filmstrip::Update`: the frame's bounds centred on the point with C division; `computed` = the
result) and `{"origin": choice, "centreOffset": [dx, dy]}` (centre relative to a random point, the
circus band). `filmstripDir` = a strip from another module (`ADPT` in `Petz_4_Rez`). `zFix:
{"target": id, "mode": 2}` = `+0x3B80`/`+0x3B90`, see FixZFixes below. `null` draw = AlpoSprite::Draw
(current frame at the rect's top-left); `[]` = draws nothing. `alpo` = `{name, etype, adj, va}`:
InitAlpoSprite's LoadInfo name and EType (vslot 0x1F8 0x00520FA0 -> adj 0) and the DLL's later
SetAdjValue calls (`[[i, v], ...]`) (sceneanim `init_alpo` / `initAlpo` fills the prop's adj array
from it: the ctor's -1s with adj 21 = 50, adj 22 = 0). ETypes: 3 Sprite_Lair, 4 as Sprite_Prop (wave,
blinds, Wanted poster...), 5 as Sprite_Cabn (cabinets, sink, windows, fire, pump), -1 a sprite never
InitAlpoSprite'd (Gypsy Circus art parts). Each JSON's `schemaNotes`, `tbd`
and per-entry `notes` hold the rest (closet shelves, transition timing, ambient sounds, spawns).

All 18 DLLs are transcribed. Transition scenes (`*Trn`) override only RunUpdate (one sound per
visit) and RealExitArea; GetSprite sets the visit length (56 updates the first time, 28 after);
the next scene is the name minus `Trn`, and TransitionArea init loads no surface map, banner
events or toys. Editor is a stub (not a playable scene).

### Scene composition (`tools/scene.py`, `faithful/scene.js`)

1. Background: the BMP remapped as above, copied opaque into the 1024x768 port.
2. Sprites join the area's host list in creation order (`Oberon::MoveAlpoToHere(sprite, -1)`).
   Sprites with no rect, or only `AddAlpo`'d (left in the Crib), take no part.
3. `Host::FixZOrder` 0x0053E260 (called each frame from `Oberon::Run`): n passes of a bubble sort
   over adjacent pairs. A pair is compared when `FixZOrder(true)`, or either sprite has its re-sort
   byte `+0x3B7C` set, or their rects (vslot +0x28) **do not overlap** (test 0x0053E31E): two
   overlapping settled sprites keep their order. They swap when
   `next.rect.bottom + GetAddH(next) + next.z < prev...` (z bias `+0x3B70`). Afterwards every
   `+0x3B7C` is cleared and each sprite's own children are sorted recursively (`sprite+0x3430` host).
   Before that, z-fixes: every sprite whose target (`+0x3B8C`) is in the same host gets `+0x3B94`;
   the list is scanned, each marked sprite is unmarked and `Host::FixZFixes` 0x0053E870 moves it,
   then the scan restarts at index 1 (i = 0; i++); it stops after count + 1 fixes. Mode 2 (the only
   one the scenes use) reinserts the sprite directly after its target. Fixes are applied in list
   order, so a chain can end up out of order: in Wild West, waterFlow -> trough -> pumpHandle -> pump
   ends as `pump pumpHandle waterFlow trough` (the drops end below the trough).
   - `AlpoSprite::GetAddH` 0x00523B60: 0 unless state `+0x3C18` is 0 or 3; then
     `max(0, area->GetLowestHorizonAt(rect.left, rect.right) - [+0x3C14])`
     (`DownloadArea::GetLowestHorizonAt` 0x00528AA0 -> `SurfaceMap::GetLowestHorizonAt` 0x00567770).
   - `AlpoSprite::AlpoSprite` 0x00520110: z bias 0, re-sort byte 0, state 1. Scene props set their
     z (-50000 most, Snow trees -45000, the snow field -60000) and the re-sort byte themselves, so
     the first sort puts them in order of `rect.bottom + z`, ties in creation order.
   - `AlpoSprite::SetGrabbing` 0x00522860 (picked up by the cursor): saves z to `+0x3B74`, z = 10000,
     re-sort byte set, state 1.
4. `XStage::DrawSprites` 0x00469830 draws in two layers, each in list order (first = lowest key =
   furthest back), each frame through `DrawFilmstripImage` with colour key 0xFD:
   - **stacked** sprites (XSprite byte `+0x136`) into the save port (stage `+8`, 0x00469B8B): the
     background (tile port `+4`) plus the stacked sprites;
   - then the dirty rects are copied save port -> screen port (`+0xC`) and the other sprites are
     drawn there (0x00469EA5).
   So a stacked sprite is behind every non-stacked one whatever the sort says. Stacked: ctor
   `XSprite::XSprite` 0x00468080 clears it; set (with dirty `+0x137` and `+0x13C`) by
   `Sprite_Lair::InitLair` 0x0057A040, `Sprite_Cabn` 0x0055AC90, `Sprite_CClo` 0x0055FC20,
   `Sprite_TClo` 0x00565550 and Gypsy Circus 0x100013D9; no other Area DLL writes it.
   Redraw is per dirty region (`+0x137` dirty sprites' old `+0x150` and new `+0x140` rects;
   `XStage::Draw` 0x0046ABA0 clips to the region), decoded in architecture_exe.md "Stage
   composition" and ported as `tools/xstage.py` / `faithful/xstage.js` (`SceneRun(stage='dirty')`). It is
   not always the picture of a full redraw: a sprite with `+0x13D` = 0 (`Sprite_Prop::InitProp`:
   the props) is not erased before its new frame is drawn, so transparent pixels keep the old frame
   (the Beach wave before `Sprite_Wave::Start`; the Back Yard props' frames are opaque), and an image
   change without a rect write or `SetDirty` is not redrawn.

Not modelled yet: the window offset into the 1024x768 world.

### Area adj regions (`tools/xregion.py`, `faithful/xregion.js`)

The Area ctor 0x00526C00 points `+0x65C` at an array of 31 XRegions (0x34 bytes; ctor loop
0x0052A710: capacity 50, merge threshold `+0x18` = 2000, owner `+0x2C` NULL; then each one is
assigned an empty XRegion whose `+0x18` is 0, 0x00526D73..0x00526DB1: an area's regions merge
only rects that overlap). `SetAdjRegion`
(vslot 0x4C, once from RealInitArea) appends rects with `XRegion::RealAppend` 0x00455C00, which
normalises the rect, drops it if an existing rect contains it, deletes the rects it contains, and
otherwise merges it with the existing rect of least added area (bounding box, appended again) when
that costs < 2000 px², or the two overlap, or the array is full; else `JustAppend` 0x00456460.
`Area::GetAdjRegion(n)` 0x00526EB0 (vslot 0x48) returns `[+0x65C] + n*0x34`; the brain reads
count `+4` and rect i `+0 + 16*i`. Readers (calls on `[0x00643AD0]` vslot 0x48): 0 BurySprite's
Filter / PlanDig, 2 Sprite_Seed::RunAlways, 4 RunAround, 5 SniffSprite, 6 WatchClouds, 7
SunYourself, 8 RollOnGround, 9 SharpenClawsOnSprite, 10 JumpThroughHoop; 3 (the walls / windows
of Family Room, Kitchen, Back Yard, Arabia and the closets), 11 and 12 (Snow Scene) have no exe
reader found. The port builds the stored rects from the scene JSON (`area_adj_regions`); every
scene's result equals the exe's RealAppend run on each DLL's SetAdjRegion under Unicorn (and random
append sequences, 800 of them). The shell rect `g_ShlGlobals+0x288` only seeds RealAppend's best
cost: 640x480, 800x600 and 1024x768 give the same regions for every scene (PORT: 1024x768).

### Scene animation (`tools/sceneanim.py`, `faithful/sceneanim.js`, `scenebeh/<Scene>`)

The tick. `PetModule::DoDrawFrame` 0x0056F3C0 (30 ms `WM_TIMER`) increments `g_ShlGlobals+0x360`,
then `Oberon::Run` 0x0054A260 runs the current area through its **Host** vtable (the AlpoSprite
sub-object at `+0x3430`; `Area`'s at the area's own Host vtable):

| Host slot | Host:: | AlpoSprite:: | what |
|---|---|---|---|
| +0 RunClicks | 0x0053D0E0 | 0x00521210 | children in reverse list order; stops if the host's state `+0x10C` becomes 1 |
| +4 RunAlways | 0x0053D150 | 0x00521680 | children in reverse order; AlpoSprite sets `+0x3694 = 1` (re-arms one filmstrip advance) |
| +8 RunUpdate | 0x0053D1B0 | 0x005217F0 | children in reverse order, count read once (when `+0x8` and state `+0x10C == 3`) |

then `Host::FixZOrder(false)` and `XStage::DrawSprites`. The area's RunUpdate (the DLL override,
e.g. Snow 0x100027B0) first calls `Area::RunUpdate` 0x005272C0 → `Host::RunUpdate` (the props),
then runs its own timers, so area timers act after the props in the same tick. Sprites in the
Crib host are not run.

**What animates.** `AlpoSprite::RunUpdate` (grab/physics only) never advances a filmstrip. A prop
moves only if its DLL class overrides **Host +8 RunUpdate**: `python tools/dllvtbl.py DLL --find
0x0059C550 183 --host` lists them (the Host vtable is the 12 slots ending 4 bytes before the main
one). The overrides share one pattern: when the frame stack is empty (Stack count `+0x90` <=
cursor `+0x98`, inlined) push a group, then call vslot 0x1FC:

- `AlpoSprite::UpdateFilmstripAndRect` 0x005220F0: only if `+0x3694` (then cleared): if there is a
  filmstrip (`+0x3C2C`), `Filmstrip::Update(rect copy)`; if it took a frame, `SetDrawRect`
  0x005221C0 and the parent host's vslot 0x1B0(1); then own `FixRects` (vslot 0x1B0)(0).
  `UpdateFilmstripAndRect` is also called once at the end of some Inits (the ctor sets `+0x3694`).
- `Filmstrip::Update(XTRect &)` 0x0043FC30. Delay: if reload `+0x11C` > 0, the countdown `+0x120`
  is decremented and, if it was > 0, Update returns true without advancing; else it is reset to the
  reload. If the stack is empty: `+0x18 = 1`, return false. Else pop (a 0x4000002F rand2 token
  resolves through `Stack::ResolveRand`). Rect: if no frame was shown yet (`+0x18 == 0`) the new
  frame's bounds are centred on the rect's centre (C `/2`); else `rect.tl += new.tl - old.tl` and
  the size becomes the new frame's. Then `+0x1A` = frame, `+0x18 = 1`, the frame's comment (if
  any) copied to `+0x1C`.
- `PushGroup(name)` 0x0043FAD0: nothing for an unknown name; else `Stack::Compress`, append frames
  `i .. i + GetCommentCount(i) - 1`, `+0x1A = i` if it was -1. `PushGroup(short)` 0x0043FB50 is the
  same without the check, `PushFrame` 0x0043FBB0 appends one frame, `Reset(bool)` 0x0043FBF0 empties
  the stack and sets `+0x18`, `JumpCut(f)` 0x0043FC10 empties it and sets `+0x1A` (not `+0x18`).
- Filmstrip ctor 0x0043F280: `+0x18 = 0`, `+0x1A = -1`, delay 0; `LoadFilmstrip` 0x0043F580
  creates the 256-entry Stack. `GetBounds`/`GetComment` read frame 0 for any index <= 0.

DLL helpers used by the overrides: `AlpoSprite::percentChance(int)` 0x00520D10 =
`(rand()>>2) % 100 < n`; `PlaySoundIndex(idx, loop, vol, pan, ?)` vslot 0x2A8 (draws no rand);
`PushEventToAllPetz` 0x0054B3B0 (pet events); clicks test `g_ShlGlobals+0x2DA` and
`!+0x2DB` (the left button down this frame and up the last: a press; `PetzApp::PrepareDrawFrame`
0x00472BC0 samples the button level PetzApp+0x2C into +0x2DA once per frame and shifts the old
value to +0x2DB), the cursor `+0x2F8/+0x2FC` inside a rect (`[l, r) x [t, b)`), and set
`g_ShlGlobals+0x49C = 10` afterwards. The port: `SceneRun.prepare_draw_frame`, `press` / `release` /
`move` (the page's pointer events) and `click` (a press for one frame); notes/petcase.md Clicks.

The port: `SceneRun` (Python reference and JS mirror) builds the static scene, then
`scenebeh/<Scene>.{py,js}` give each animated sprite's ctor defaults and Init state (including the
rand() draws Inits make, e.g. the Family Room window's `percentChance(25)`), its RunUpdate and
RunClicks, and the area's RunUpdate tail. Sounds and pet events are logged, not played.
**PORT:** the frame counter starts at a chosen value (`tick0`; the original's counts frames since
start-up), the seed is chosen (the original seeds from the clock), and nothing else draws from
rand() (pets do in the original).

**Host characters** (Arabia, Snow Scene, South Seas Island, Gypsy Circus, Wild West;
`tools/hostchar.py` / `faithful/hostchar.js`). They are pets, not scene sprites: a dog or a cat in costume
with the full brain. The area's RunUpdate calls its SpawnHost (area vslot +0x134) every 14th tick
while it has no host (`h918`, the smart pointer +0x90C) and the tick is past 50. Once a host has come
(`h924` / Snow `h91C`), 80 % of the tries are skipped. SpawnHost calls DownloadArea::CreateHostCharacter
0x00529AC0 (vslot +0x130) with a dog and a cat entry: breed class id, LNZ, banner-event file, info key,
flag. CreateHostCharacter returns NULL when more than 2 pets are in the area or on either of two
85 % draws. Otherwise it picks the dog (Dogz), the cat (Catz), or 50/50 when both products are
installed (g_ShlGlobals+0x278). It then makes the breed's pet from the area DLL's `LNZ` resource
(LNZ seed +0x3E14 = 0; the breed's scripts, sounds and brain tables; `AmIHostChar` +0x3E18 = 1, so
LoadPetBiorhythms makes it an adult) and loads its banner events. It moves the pet into the area;
SwitchToNewEnvironment 0x0051B700 puts it at x = L - 500 (clipped to the area's world boundary)
and y = rand2(horizon, B), with GetHaulToPoint's two draws first. It then picks the banner. Back in
SpawnHost, a chance (Arabia 1 %, Snow 40 %, South Seas 50 %, Circus 30 %, West 50 %) gives the host
GoalHostPassThrough 0x2B (0x004DE4D0), sometimes with a gift toy (a gem / treasure / circus ball /
western toy) attached at MapFromUBall(3). The pass-through: GoToOpenArea (plan 0x21) -> 50 % straight
to the exit, else DropZone (plan 0x17; with no gift it fails and the goal ends, so the host stays),
Metascript action 0x18E at the cursor, then GoToSprite to GetAnyOffEdgePoint 0x0051E640 with +0x4B9A.
Without the goal the host lives as a pet until the brain sends it off. GenerateNewGoal's neglect
test can't do it while biorhythm 7 is 0, because it rolls percentChance(bio7 / 5). EmotionFear can:
a fright above 75 sends a host off the edge.
PlanGoToSprite leaves once the draw rect is off the playpen: SetHostCharacterInfo (area vslot 0xBC),
SetShouldIBeDeleted(1) to the Crib, PostMessage. Oberon::FixShouldIBeDeleted 0x0054A690 frees the
pet at the end of the tick and empties the area's pointer, so a new host may come.
The clothes ([Flat Clothing] / [Add Clothing] of the area LNZ) are put on by `tools/clothes.py`
`dress_lnz` (clz.md section 3a). **PORT:** the pet's creation is the
port's PetSprite + Brain construction (their draws, not InitBreedSprite's); ResetPet, the banner,
PostMessage is an event; SetHostCharacterInfo saves 0 for a pointer (OB-281).

Family Room (`scenebeh/Family_Room`): the fire (Init 0x10001370: JumpCut FireA; ctor: burning 0,
"done" 1) burns while `+0x848` (instance data "%s %d's Burn"): BurnB/BurnC at random each time the
stack runs out, a crackle sound every 14 x rand2(15, 30) ticks and the loop sound once; a click in
the KnobA rect (FixRects 0x10001920) lights it (BurnA, sounds, pet event 0x11) or puts it out
(DoneA next, pet event 0x12). The window never pushes a frame: open/closed is drawn by the flag,
its RunUpdate only plays wind sounds (every 14th tick while open, a gusting/calm Markov chain:
gusting stays at 90 %, starts at 3 %).

Shared exe code the modules call is in `scenebeh/_engine.{py,js}`: GetDrawPoint 0x0045D180 /
SetDrawPoint 0x00522220 (C `/2` centre), SmoothPolarOffset 0x005263C0 (x87 polar step with the
fractions carried in the doubles `+0x3BE8/+0x3BF0`), `PlaySoundIndexMaybe` 0x00529A30 (area vslot
+0x12C, no rand) and the exe's **Sprite_Prop** (InitProp 0x00563E10, Start 0x00564030, RunUpdate
0x00563F30, Reset 0x005645D0): Start returns at once if the prop is already in the area; a
*timed* prop plays `Prop{A,C,..}` (even letter, `(rand>>2) % (groups/2) * 2`), holds
`holdMin + (rand>>2) % holdRange` ticks, plays the next letter once and goes back to the Crib; an
untimed one plays n random groups and goes back.

`dllvtbl.py --host` has false matches when the 12 dwords before a vtable are not its Host vtable
(a DLL subclass that keeps the exe's Host vtable: Kitchen 0x100051BC keeps Sprite_Cabn's 0x005A1358;
Back Yard 0x10005624 / 0x10005C08; Adoption Center 0x100036E4). Check the ctor's store at `+0x3430`.

Per scene (details and addresses in each module's docstring):

- **Snow Scene**: chimney smoke (loops Smoke), two geese flights (NS and EW, SmoothPolarOffset
  across the sky, back to the Crib off-screen) launched after a honk; every 14th tick wind,
  creaks and distant sounds, pet events, host visit (sd-snowhost / rd-snowhost). The snow field (Sprite_Snow) makes a snowball
  (Snowballz.toy, tools/toybeh/Snowballz.py) on a press inside it followed by a drag of more than
  20 pixels in one frame (fewer than 30 snowballs in the area) and hands it to the cursor: it
  grows while held (bigger on a fast drag below the horizon), is thrown on release, splats on a
  pet or a big enough toy, else rolls to rest.
- **South Seas Island**: ambient sounds and host visit (bd-southhost / ta-southhost). The pirate ship never sails in normal play
  (nothing in the DLL calls its Launch vslot +0x2E0; the exe's screen-saver prop picker does); the
  test flag `shipLaunch` runs it. Its magenta waterline pixels are palette index 5 in the art
  (faithful).
- **Arabia**: no props; ambient sounds and host visit (mt-arabhost / si-arabhost).
- **Gypsy Circus**: the balloon machine (pump handle clicks pump, dials turn; a Red / Green / Blue
  balloon (tools/toybeh/_balloon.py) appears on the nozzle 14 ticks after the last one left: a pump
  click inflates it, the next bursts it; grabbed off the nozzle and let go above the horizon it
  drifts down (FloatA) until it reaches the horizon and rests) or the band (eight art parts, each plays on click). `s_UserStop`: a hit
  makes every later RunClicks in that tick bail. Host visit (dh-circhost / rb-circhost).
- **Wild West**: pump + handle + water flow + trough (the trough fills while pumping), the saloon
  door (swings on click), ambient sounds, host visit (ch-westhost / ac-westhost). The wanted poster (Sprite_Pict) is a toy.
- **Kitchen**: five cabinets (exe Sprite_Cabn, open/close on click), two windows, the sink (taps,
  pour/drip frames; the main frame is drawn only past SinkA), fridge hum timer.
- **Beach**: three clouds and a plane drift across the sky strip `GetAdjRegion(6)` = [0,0,1024,75]
  (clouds every 140 + rand%140 ticks, the plane 25 % after 1386 + rand%1386, which never advances
  its filmstrip), the wave (a Sprite_Prop at the playpen bottom, RunUpdate 0x10001120), surf and
  bird sounds. PropB's first frame has empty bounds, so that wave sits off-screen (faithful).
  At the wave's middle frame (0x1000128D) the toys `AdjMatch(adj 0 == 6, adj 2 != 0x10, adj 2 !=
  0x1C)` are listed; n <= 5 and 4 %, or n <= 10 and 2 %: a toy washes up (Driftwood / Fish Bone
  47.5 %, Red / White Shell 25 %, Hermit Crab / Purple Shell 25 %, Red Boomerang / Plate of
  Leftovers and Catz / Dogz Plush 1.25 % each), DLLNew + InitToy(1) at the wave's draw point,
  SetVelocity(rand2(-5, 5), -30), SetUsed(wave). Else rand2(-5, 5) x 2 start a push: per toy, the
  first one wholly inside (x +- 60 around the wave's point, from min(top + 30, bottom - 1) to the
  wave's bottom) with adj 8 <= 50 and adj 4 != 100 is dragged out to sea (every tick: sinks 1..4
  px a tick, x jitters by rand2(-1, 1), deleted once its top passes the playpen bottom); the
  others wholly inside the wave get SetVelocity(dx += rand2(-2, 2), dy += rand2(-2, 2)) and 20 %
  SetUsed(wave). Every 14th tick the pets the wave overlaps get event 0xE.
- **Back Yard**: the blinds (timed Sprite_Prop) and three leaf clusters started by the area's 1 %
  chain or a gust, three looping ambients, the distant dog (pet event 0xD), butterflies
  (Flowers.toy class #1, `toybeh/Flowers`): every 1680 + 14 x rand2(30, 200) ticks a 5 % chance,
  then GetHostSize(area, adj 2 == 3) (the butterflies already there) < rand2(2, 3) -> DLLNew class
  1, a point 10 px outside a random playpen edge, InitToy(1), SetDrawPoint, MoveAlpoToHere.
- **Transition scenes** (`*Trn`, `scenebeh/_transition`): no props. TransitionArea::RunUpdate
  0x0052A210 counts updates and from update 57 (first visit, flag `firstVisit` = +0x90C) or 29
  asks Oberon for the destination (`Oberon_GoToAreaByName` 0x0054AF90, its own name minus "Trn")
  on every update until the switch; the DLL tail plays one ambient sound on the first update
  (`base + (rand()>>2) % n`: Snow 242 + %18, Wild West 240 + %25, South Seas %10, others %12).
  the page follows the `goToArea` event into the destination scene.
- **Adoption Center**: no props of its own (the adoption UI sprites are dialog-driven); birds and
  a 10 % butterfly every 1680 ticks when fewer than 2 are there (0x10001AA5, the Back Yard spawn).
  Its 3D toys (Milk Bottle, Bone) reseed rand() with srand(0) when made, so the session seed has
  no effect on the scene afterwards: the first butterfly comes at tick0 + 10164 whatever the
  seed.

### Surface map (`SRF`, class `SurfaceMap` 0x005671E0)

| Off | Type | Field |
|-----|------|-------|
| 0 | u32 | cellSize (8) -> `+0x14` |
| 4 | u32 | rows (96) -> `+0x0C` |
| 8 | u32 | cols (128) -> `+0x10` |
| 12 | u8[rows*cols] | ESurface per 8x8 cell, row-major -> `+0x08` |
| .. | s32[cols] | horizon: ground top y per column (pixels) -> `+0x18` (`GetHorizonAt`) |
| .. | s32[cols] | wall: top of the climbable wall/fence per column (0 = none) -> `+0x1C` (`GetTheWallAt`) |

Queries (`DownloadArea::GetSurfaceAt` 0x00528980, `GetHorizonAt` 0x00528A30, `GetTheWallAt`
0x00528AC0) clamp the point to the world rect `g_ShlGlobals+0x2AC` (x == right -> right-1) and
index `map[(y/cell)*cols + x/cell]`, `horizon[x/cell]`.

Every reader of a surface value (VERIFIED; the area's vslot 0x64 GetSurfaceAt is called only by the
DownloadArea methods below and `Sprite_Crpt`'s unroll 0x00575A20; vslot 0x68 GetSurfaceAdjAt by the toys'
PlayFoleySound):

| ESurface | maps (cells) | footprint (PlayFootstep 0x005291F0, table 0x00529378) | hole / dirt (GetHoleTypeName 0x00529390, MakeDirtHere 0x005294D0) | sound class `DownloadArea+0x8CC[s]` (ctor 0x00528800) → GetSurfaceAdjAt 0x005291A0 | bounce (GetBounceyAt) |
|---|---|---|---|---|---|
| 1 dirt | Back Yard, Circus | D1 | D1 / dirt | 1 → adj 1 | 0.005 |
| 2 grass | Adoption Center, Back Yard, Editor, Snow Scene | G1 | G1 / grass | 2 → adj 1 | 0.005 |
| 3 floor | Kitchen, Clothes Closet, the five travel rooms (`*Trn`) | none | none / dirt | 0 → adj 3 | 0.01 |
| 5 carpet | Family Room, Toy Closet, Kitchen / closet / travel rugs | C1 | none / dirt | 0 → adj 3 | 0.005 |
| 6 cloth | Beach (the towel) | none | none / dirt | 5 → adj 2 | 0 (bounce 1.0) |
| 8 stone | Adoption Center (stepping stones), Arabia (floor), South Seas, Wild West | none | none / dirt | 0 → adj 3 | 0.01 |
| 11 sand | Beach, South Seas, Wild West | S1 | S1 / sand | 1 → adj 1 | 0 (bounce 1.0) |
| 12 water / wet | South Seas | W1 | none / dirt | 3 → adj 0 | 0 (bounce 1.0) |
| 13 wall / backdrop | most | none | none / dirt | 0 → adj 3 | 0 (bounce 1.0) |
| 14 sky / far | outdoor scenes | none | none / dirt | 0 → adj 3 | 0 (bounce 1.0) |

The sound class also picks PlayFootstep's sound: area vslot 0x128 with index
`(rand()>>2) % 10 + 10*(class + 4*(foot + 3*b))` (foot = the EFoot argument, b = the bool argument's
low byte; 0x0052921A..0x0052925F). The only reader that names 13 / 14 is `Sprite_Crpt` (the rugs): it unrolls
only if neither corner of its unrolled rect is on 13 or 14. No Area DLL writes the +0x8CC table
(tools/toybeh/_foley.py SURFACE_TABLE). Names for 3 / 6 / 8 / 13 / 14 are ours, from where the maps
put them (the exe has no names). `tools/area.py` renders `gfx/area/<scene>/surface.png`.

## Toys (`Toyz/*.toy`, 130 Catz + Dogz extras = 145 DLLs)

Base name `<Kind>_<Variant>` (`Cloc_M1`, `Ball_A1`, `TBox_B1`); the 4-letter kind selects the
exe class (`Sprite_Cloc`, `Sprite_Ball`, `Sprite_TBox`...; RCDATA class `Sprite_Cloc_M1`),
mostly generic `ToySprite`.

| Resource | Count | Contents |
|----------|-------|----------|
| `FLH/FLM <BASE>` | 145 | the toy, canvas 256x256; groups `GrabbedA DroppedA RestingA UsedA HangingA MountedA PickedUpA AnimatingA InShelfA`... `B/C` = alternate states/variants (e.g. Art Deco Clock `*B` frames are solid index-39 blocks: TBD) |
| `FLH/FLM <BASE>_AWAY` | 145 | toy-case/closet shelf image (`AwayA`) |
| extra `FLH/FLM` | | sub-items (`TREA_B1` treat of the treat box, seeds/flowers, lights) |
| `TXT BEVENT_*`, `SOUNDS_*`, `VOICEREC_*` | | tips, sound list (`Sounds root path=Art\NewDownloads\Toyz\<base>\Sounds`), voice-recognition words |
| `WAV` | 108 DLLs | toy sounds |
| `LNZ/BHD/BDT/SCP` | few | 3D "ballz" toys: `BALL_A1` Auto-Rolling Ball, `STIC_D1` Driftwood, `BONE_F1` Fish Bone (LNZ + BHD/BDT animation + SCP script), Music Box (`_DOG_MBOX_H1` BHD + `_CAT_/_DOG_MBOX_H1` SCP); plush toys ship only per-species SCPs (`_CAT_CHEW_C1`...). See lnz.md / ballz_geometry.md |
| `BMP` | 1 | `JOWL2` texture (Auto-Rolling Ball) |

### Toys in a scene

Ported: `tools/toybeh/` = `faithful/toybeh/` (per-toy DLL code; notes/toys_{A,B,C,D}.md), run by `tools/sceneanim.py` `make_toy`; the first-frame path (Crib → RestingA) is in toy_physics.md "A freshly placed toy".

- Placement: the area's Init calls Host vslot +0x20 = `Host::InitFillToyz(name, int, XTPoint &)`
  0x0053CF80 (the scene JSONs' `toys`): returns NULL if the host is full (`+0x109` set and count
  >= `GetHostSize`); else `XDownload::DLLNew(2, "\Resource\Toyz\<name>.toy", int)`, dynamic-cast
  to ToySprite, ToySprite vslot 0x2DC `InitToy(1, NULL)`, vslot 0x38 `SetDrawPoint(point)`, Host
  vslot +0x14 `MoveAlpoInside`. The (name, int, slot) overload 0x0053CEC0 puts a toy into a slot
  of a host (closet shelves, circus wagon) with `MoveAlpoToHost`.
- `ToySprite::InitToy` 0x00567BA0: LoadInfo (vslot 0x1F8, type 6), z = 0, re-sort byte set,
  `InitToyResources` (vslot 0x2E4, 0x00567C10: STRING 0x3EA = base name ->
  `\Art\Sprites\Toyz\<base>\<base>.flm` into `+0x3C2C`, `<base>_Away.flm` into `+0x3C68`,
  `Sounds_<base>.txt`, `BEvent_<base>.txt`), `InitToyExtraCode` (vslot 0x2E8; empty in the exe,
  overridden per toy, e.g. Beach Ball 0x100012C0), `Oberon::AddAlpo`, `InitToyHostStuff`, FixRects.
- `AlpoSprite::SetDrawPoint` 0x00522220 centres the rect on the point (C division), dirty.
- `ToySprite::RunUpdate` 0x00567DE0 = `AlpoSprite::RunUpdate` (physics via vslot 0x2C0 when
  `GetPhysical` `+0x3669` and the parent is an Area) + `UpdateFilmstripAndRect`. Toy DLLs override
  it too (Beach Ball Host +8 = 0x10001400): `tools/dllvtbl.py "game/catz4/Toyz/Beach Ball.toy"
  --find 0x005A3388 188 --host`.
- Which toys exist on entry. `DownloadArea::RealInitArea` ends with `Host::LoadToyz` (vslot
  +0x0C, 0x0053DB60): it restores the toys saved in the instance data (`"Host %s's ListSize"`,
  `"Host %s's AlpoInfo"`: per toy DLLNew, FixSessionID, SetAdjValue (vslot 0x190) of the saved
  values, `InitToy(0, ...)` (so InitToyExtraCode's `first` branch and its rand() draws are skipped),
  MoveAlpoInside). The defaults come from `Host::InitFillOnce` (vslot +0x18, 0x0053CDE0):
  instance data `"Host %s's OnceOnly"` = the run mode `g_ShlGlobals+0x278` the area was last filled
  in; never filled (-1) → `RealFillOnce(runMode, refill = false)` (+0x1C, the scene JSONs' `toys`
  with `{"refill": false}` are only made then); filled in another run mode → `RealFillOnce(mode,
  true)` (only the toys without that condition, e.g. the product-specific bowls). Its caller is
  `Host::InitHost` 0x0053CC90 (its last call, 0x0053CDC7), which `DownloadArea::RealInitArea`
  0x00528E40 calls after `Oberon::AddArea`; then vslot 0x4C and `LoadToyz` (+0x0C). Every Area
  DLL's RealInitArea override calls the base first, so the toys are filled after the DLL's Area
  ctor (at DLLNew; only Beach's draws: percentChance(25)) and before the override's own fields,
  RealGoToArea and InitTempAlpo. A session makes and kills them at each visit (`TEMP` / `init_temp_alpo` / `kill_temp_alpo`, notes/sceneleft.md); a lone SceneRun models a first visit (`init`).
- Scene toys (about 33 DLLs, identical on both CDs): nearly all override InitToyExtraCode
  (SetAdjValue from rand() draws when `first`) and the Host RunUpdate (reading the physics state
  `+0x3BD8` speed / `+0x3BE0` angle); bowls, bone, milk bottle, closet items also have Eat / drop
  / grab code. Across all 261 toy DLLs: 319 of 344 toy classes override InitToyExtraCode, 188
  RunUpdate, 206 PlayFoleySound.
- Shelf hosts (`tools/scene.py draw_shelf` / `faithful/scene.js`): the Circus wagon shelves (Init
  0x10001380: cols 4, rows 2, cells of the rect row-major, cell size C `/`; per slot a point
  `((rand()>>2) % 6 - 3, -5)`, 8 draws) get Gold Hoop (slot 2), Confetti Ball (3, 4), Short Stool
  (5), Red And Yellow Circus Ball (6) from RealFillOnce 0x10001FA0 (`InitFillToyz(name, 0, slot)`,
  vslot +0x24; first fill only). FixRects 0x10001E40 calls each toy's `MoveAwayFrameTo(i / cols -
  rows + 5)` 0x00567F10 → `MoreAwayFrameTo(AwayA + n)` 0x00567F50: the away frame's bounds centred
  on the cell centre, + pt.x, bottom = cell.bottom + pt.y, clamped into the cell's right then left
  edge; Draw 0x10002050 draws each slot in order with `DrawAwayFrameTo` 0x00568080 (frame `+0x1A`
  of the `_Away` strip at the draw rect). Each slot is made with `InitToy(1, 0)`, so every shelf
  toy's InitToyExtraCode `first` branch runs: Gold Hoop 2, Short Stool 2, Red And Yellow Circus
  Ball 9, Confetti Ball 5 + 5 = 23 rand() in RealFillOnce's order (between the 8 slot draws and
  the circus attraction's; `tools/scenebeh/Gypsy_Circus.py` `WagonShelves`: real toys that can be taken off and put back,
  as in the case), once per registry:
  the shelves are a Host, "Host Circus_Shelves A <session id>'s OnceOnly" (InitFillOnce
  0x0053CDE0), so a later session's visit draws none of the 23.
- Closet shelves are not a fixed set: `Sprite_TClo::LoadToyzData` 0x005662E0 lists every toy in
  `s_DownloadedToyz` (the installed toy DLLs) whose LoadInfo flag byte `+0x314` has bit 1 and that
  is not clothing, the names saved in `"Toy Closet's NameInfo"` first; the closet's pages and
  scrolling are UI still to transcribe (Sprite_TClo::RunClicks 0x00565840, Draw 0x005669E0).
- So each placed toy is per-DLL code like the props (about 30 named toys in the scene JSONs plus
  the random pools), plus the 2D physics (`AlpoSprite::Do2DPhysics` 0x00523600, surface map).

## Clothes (`Clothes/*.clo`, 168 DLLs)

| Resource | Count | Contents |
|----------|-------|----------|
| `CLZ <BASE>` | 168 | text: `[Add Clothing]` section: kind (`Shirt, Pant, Sock_FrontL/R, Sock_BackL/R, Tail, Hat, EarringL/R, NoseThing, Glasses`), textures (`\art\textures\x.bmp`, remappable flag), pet/ball scale, then per-species (`#2.A ; Dog`, `#1 ; Cat`) ball lines `base offset(x,y,z) size color outlineColor fuzz colorGroup outlineType size texture`: clothing is extra ballz attached to the pet (rendered by the ballz renderer) |
| `BMP` | 63 | 32x32 8-bit textures referenced by the CLZ (`AMEOBA`, `ARGILE`, ...) |
| `FLH/FLM CLOT_<x>[_AWAY]` | 133 | closet/shelf images (`Sprite_CClo`/`Sprite_TClo` draw them) |
| `TXT BEVENT_*`, `SOUNDS_*` | | |

`*SouthHost`, `*CircHost`... clothes are worn by the travel-scene hosts.

## Outputs (`gfx/`, gitignored)

- `gfx/filmstrip/<NAME>/frame_NNN.png` + `filmstrip.json` (header, frames, groups, source DLL),
  `gfx/filmstrip/index.json` (all 598 strips).
- `gfx/area/<scene>/background.png`, `icon.png`, `surface.png`, `scene.json`.
- `gfx/palette/palette.json`, `palette_{raw,8bpp,hicolor}.png`, `itable_8bpp.bin`.

## TBD

- `kind` flag bits in RCDATA 1003; ESurface 3/6/8/13/14 names and `GetBounceyAt` (0x00567640).
- Per-scene leftovers (each JSON's `tbd`): Sprite_Pict picture loading (Wild West poster, `\Art\AutoBuild\Picture.bmp`), closet shelf items, adoption UI, circus wagon shelf slots, random-toy positions.
- Transition scenes: when the Trn area objects are created/destroyed (how often a visit is a first one, 56 vs 28 updates).
- `XRemapDibColor` (icon remap), true-colour BMP path 0x00441F90, JPEG wallpapers 0x004437F0.
- Toy `B` groups; how `ToySprite` picks groups by state.
