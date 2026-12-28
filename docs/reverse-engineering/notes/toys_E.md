# Toys E: the shelf toys, treat boxes, seeds, more bowls

The toys a session meets that were still generic stand-ins (`t['generic']`, toybeh/_grab.py GrabToy
on the case shelf).  Code: tools/toybeh (mirrors in faithful/toybeh).  Tool: `python tools/toyadj.py
DLL|--all` reads a toy DLL's InitToyExtraCode into an `init_adj` table (symbolic execution of the
SetAdjValue / rand() pattern; it stops and says where at anything else).

## Inventory (what a session can create)

Case shelf (Sprite_Case::RealFillOnce 0x0055CCC0; every product gets slots 0..2):

| slot | Catz (0) | Dogz (1) | both (2) | status |
|---|---|---|---|---|
| 0 | Paint Can | Paint Can | Paint Can | **ported** (_sprite_pcan, goalpaint, paint) |
| 1 | Music Box | Music Box | Music Box | **ported** (toy side; the pets' MusicBox goal TBD) |
| 2 | Water Spray Bottle | same | same | **ported** (_sprite_spra) |
| 3 | Tulip Seeds | Daisy Seeds | Daisy Seeds | **ported** (_sprite_seed) |
| 4 | Wood Cat Brush | Tug Toy | Wood Cat Brush | brush **ported**; Tug Toy **ported** (toybeh/Tug_Toy.py) |
| 5 | Catnip Plant | Wool Chew Doll | Jingle Ball | **ported** all three |
| 6 | Auto-Rolling Ball | Red Boomerang | Tug Toy | Tug Toy **ported**; the ball and boomerang stand-ins (read in part) |
| 7 | Jingle Ball | Bone Treat Box | Wool Chew Doll | **ported** |
| 8 | - | - | Bone Treat Box | **ported** |

Ported in this slice (17 DLLs): Bone / Beef / Chicken / Fish / Healthy Treat Box, Tulip / Daisy /
Rose Seeds, Wood Cat Brush, Jingle Ball, Wool Chew Doll, Catnip Plant, Red Cat Food Bowl, Blue Dog
Food Bowl, Plate of Leftovers (the Beach waves' plate).

Ported in the next slice (toyz3): Water Spray Bottle (Sprite_Spra / Sprite_Mist, the Sprayed goal
wired through EventDisciplineToy), Music Box (its DLL class, the Songz songs).

Still stand-ins, by how often they are met: Auto-Rolling Ball, Red Boomerang (shelf; read below); area toys:
Arabia treasures (Diamond, Emerald, Ruby, Sapphire, ScarabA/B: thin DLLs, toyadj has their tables),
Beach (Red Boomerang, Catz/Dogz Plush), Gypsy Circus balls, Gold Hoop, Short Stool, Confetti Ball,
South Seas (Beetle, Blue Butterfly, Mosquito, Doubloons, Feathers); closet-only: the clocks, Candy
Hearts, Cotton Candy / Popcorn Treat Box (vtables 0x10 further on: an extra override, not read),
Cheese (Sprite_Food + Sprite_Crum), Fish Food, carpets, picture frames, Bug Barn, Burlap Scratching
Post, Carnation / Violet Seeds (seed adj 17 = 5 extra; foley address not checked), Carrot Seeds (own
seed code 0x100016A0), Chewy Sneaker, Flea Circus, the other spray bottles, Flute, Goldfish Bowl,
mugs, Jack O'Lantern, Leprechaun, Marble Vase, Medicine Bottle, Propeller Plane, pillows (Red, Red
Round, Satin: White Pillow's code with toyadj tables), Red Toy Car, Rubber Duo Ball, Silver Hoop,
Soccer Ball, Surprise, Tall Stool, Tennis Ball, Wicker Basket, Xmas boxes, Yellow Cat Dancer, Yellow
Flying Disk.

## The model

### A toy that hosts toys (toybeh/_toy_host.py)
InitHost(EOpen, slotted, n) 0x0053CC90 names the host "%s %d" (LoadInfo name, session id) and runs
InitFillOnce ("Host <name> <sid>'s OnceOnly", tools/caseshelf.py init_fill_once).  The session id:
DoInitDownload 0x00520FD0 sets -1, then ToySprite::InitToy's InitAlpoSprite -> SetLoadInfo
0x00521010 -> FixSessionID 0x00521190: below 100 (0x0059C4C8) -> GetNewSessionID(100), so a box is
"Bone Treat Box 100".  Children: `vars['hosted']`, `vars['eopen']`; Host::RunClicks 0x0053D0E0
(EOpen 1: the top child only) before the toy's own AlpoSprite::RunClicks; Host::RunAlways 0x0053D150
from AlpoSprite::RunAlways (every child); Host::RemAlpo 0x0053E760 = the host's RemAlpoExtraCode
then the child's RemInHostExtraCode.  A child the cursor grabs (AlpoSprite::RunClicks 0x0052142B:
host not the area, adj[4] -1) is Oberon::MoveAlpoToHere'd: `take_out` (toybeh/_grab.py).

### Treat boxes and seed packets (toybeh/_sprite_box.py)
Sprite_TBox / Sprite_SBox are the same code but for the item code (0x21 / 0x1F), the inside height
(case 20/15, floor 25/20) and the Boxable flag; see the module's table.  The DLLs only add
InitToyExtraCode and one shared PlayFoleySound (box_foley).  GetDropTest 0x00581DD0: 0 unless the
dropped sprite's draw point or the cursor is inside; then the dropped's Boxable and GetMoreRoom -> 2
(MoveAlpoInside: a treat dropped back is deleted), else 1 when in an Area.

### Seeds (toybeh/_sprite_seed.py)
A dropped seed counts its timer down ((rand()>>2) % 0x70 + 0x380 at the drop) and, at 0 with its
draw point in the area's adjective region 2 (Area::GetAdjRegion; Back Yard, Adoption Center), roots:
SetLive, Bloom[level + variant*6], z -10000, not grabbable until full bloom (level counts 5 -> 0, one
step per timer).  Grabbing a live plant kills it (SetDead, GrabbedB).  Original bug kept: the
Planted table's entries 4 and 5 are "PlantedDE" / "PlantedDF" (no such groups).

### Bowls (toybeh/_sprite_bowl.py additions)
AddInHostExtraCode 0x00571D40 (back in the case or a closet: refilled unless `filled`; catnip
adj[17] = 0) and the cursor's RunClicksGrabbed / Dropped (Grabbed/Dropped/Resting[level]).  The
port passes the host to Add/RemInHostExtraCode as `vars['add_host']` / `vars['rem_host']` = 'case'
or 'closet' around the call (the signatures carry only the EOpen).  Catnip Plant: always filled, bite
10, adj[7] 6 (the eating pet's catnip path in tools/goalsolo.py), its away frame shows the level
(MoveAwayFrameTo override: caseshelf.move_away_frame_to now asks the class for `away_index` and
runs FixRects(0) after, as MoreAwayFrameTo 0x00567F50 does).

### Feeding
A treat (adj[12] 100) passes the Eat filter (adj 0xC > 50); it has AlpoSprite's eat vslots
(GetEatenSize 0, Eat false: goalsolo's fallbacks), so a pet eats it whole (IngestSprite).  The
treat fixture shows the Calico tracking it and picking it up (attachSprite).  Catnip and the new
bowls use the Sprite_Bowl eat vslots already wired in goalsolo; seeds have their own (Eat 0x0057F5A0
etc.) but adj[12] 1: not food.

## The still-unported shelf toys (read so far)

### The Paint Can (toybeh/_sprite_pcan.py, Paint_Can.py; paint.py; goalpaint.py)

The can (Sprite_PCan, the DLL's Sprite_PCan_X1) is a Host (InitHost(2) 0x0057B520) whose
RealFillOnce 0x0057B540 makes its brush (GetNew 0x100019F0: DLLNew(2, "Paint Can.toy", 1) =
Sprite_PBru_X1) on the first fill only (OnceOnly), so the brush lives on through the can's own
Host::SaveToyz / LoadToyz ("Host Paint Can 100"; tools/caseshelf.py destroy_toys / load_one call the
class's destroy / load_toyz).  Both keep a colour 0..13 under InstData "%s %d's Paint Color"
(GetInstData in InitToyExtraCode 0x0057B4C0 / 0x0057ABA0; set at shutdown by ~Sprite_PCan
0x0057B340 / ~Sprite_PBru 0x0057AA20 when g_ShlGlobals+0x2D, else deleted).  SetColor 0x0057B940 /
0x0057ACA0: Filmstrip::RemapColor(0x50, 10c + 10, 10) 0x00442D50 on the main and _Away strips
(colour 7 = the drawn colour, identity); the can passes it on to the brush in it (adj 2 == 0x13), the
brush takes the can's when put in (AddInHostExtraCode 0x0057B010, host adj 2 == 0x14).
- A right click (RunClicksClicked 0x0057B5E0): a 14-item owner-drawn popup (ids 100..113) at
  (rect right - 3, mid height); g_ShlGlobals+0x48C/+0x490 the point, +0x494 = 0, +0x498 = the can;
  ShellRequest 9.  The swatches (WinMenu::DoWMMeasureItem 0x00476B10: 0x4B x 0x12;
  DoWMDrawItem 0x00476DE0: ten bars of g_PetzPalette 10i+10 .. 10i+19, the can's colour
  highlighted) are faithful/dialogs.js `swatch` items; PetzApp_DoWMCommand 0x004741B3 sends 100 <= id <
  114 to +0x498's SetColor (vslot 0x2F4) and clears +0x498 (tools/gotomenu.py, `_sprite_pcan.menu_pick`).
- Painting (Sprite_PBru::Paint 0x0057ACF0 from RunUpdate 0x0057AC00 when grabbed and its countdown
  +0x3C70 is 0, or SetUsed 0x0057AC70; Sprite_PCan::Paint 0x0057BAB0 from SetUsed 0x0057B910 when
  +0x3C80 is 0): nothing while g_CursorSprite+0x3CC4 > 0x16F8 (the cursor's wiggle count; port:
  run.vars cursorWiggles) unless the screen saver; the topmost ChrzMatch sprite whose draw rect
  holds the draw point (brush: + (-0x12, -10)) is the only one tried: behind the case with the point
  in the case rect -> stop; a pet: XBallz::HitColorGroupTest 0x0042D790 (the hit ball's colour
  group, -1 none) -> SetGroupColor 0x0042CB10 (every ball of the group to the paint's palette
  index, a recoloured texture), PushEvent(0xE, the brush, its grabber +0x3C40 or the cursor),
  CreateHeadShot(0xF3); a mouse: SetGroupBallColor(9, c) (PORT: no mice).  Painted -> countdown
  (brush: UsedA's frame count, can: 0xE), grabbed and the stack empty -> UsedA, foley 8.
- **Painting is colour groups, not paint balls**: XSex::AddPaintBall / PaintBallInfo /
  XBallz::DrawPaintBallz belong to the genetics (offspring paint ballz), not to the Paint Can.
- The paint does not wear off: XBallz::SaveChangedColors 0x0042CE70 (PetSprite::SavePetzInfo
  0x0051C7D0) writes it to the .pet (PetzInfo +0x9C0, PetSavedColorInfo: b0 = 1, the eyelid colour,
  per-ball recoloured flags, the 15 group colours, per-ball colours), LoadChangedColors 0x0042CF40
  (LoadPetzInfo 0x0051BA00, UpdateLinezFileStuff 0x0051AA30) reapplies it.  Only Petz > Restore
  Original Colors removes it: DoRestorePetColor 0x0047C3B0 (ids 26500.. from DoWMCommand): the
  pet id from 0x641E30[idx] (idx < count 0x641E44, both filled by PreparePopupMenuOnStage
  0x0048A490: the pets on stage, then mice), its RestoreBallzColor 0x0042CCE0, CreateHeadShot(0xF3),
  the adopted PetzInfo re-attached; not a pet -> every mouse restored.  PORT: the Restore submenu
  stays empty (tools/shellmenu.py), so this is not reachable in the port yet.
- The pet (tools/goalpaint.py): EventPaint 0x0049E9E0 (HandleEvents, adj 0x1E >= 0x5A: can and
  brush have 100) for events 0xE (painted) and 0x14 (the user's grabbed toy near the pet,
  petsensors) not from itself: 0xE sets +0x4916; GoalToken(0x44 Painted, 0x63).  GoalPainted
  0x004E2F30 (newborn: done) -> PlanPainted 0x004FFD00: turn to rand2(+-0x32..0x46) and look at the
  brush, BePaintedBySprite1 0x0048E1F0 (NewState 0x42), reward + success; StatePainted 0x00512DC0
  plays UAction 0x17A (0x179 when painted again this tick, restarting it), three script ends -> step
  status 3.
- rand(): creation 14 (7 per class InitToyExtraCode, White_Pillow.init_adj's tables); foley per
  the jump tables (can 0x100017F8: 0 -> 4 + r%4, 1/4 surface + 2 + r%2, 8 -> 8 + r%2; brush 8 ->
  8 + r%2); PlanPainted 0.0 one rand2; painting itself none.
- Fixtures: "Paint Can: a colour picked, the brush paints the pet", "Paint Can: the colour and the
  brush left out kept by quit and reload" (session), petsprite "painted calico walks", "painted
  bulldog in a sweater"; self-test `python tools/goalpaint.py`.

### The Water Spray Bottle (toybeh/_sprite_spra.py, Water_Spray_Bottle.py)
Sprite_Spra (ctor 0x005808B0) hosts its Sprite_Mist (InitToyHostStuff 0x00580A60: InitHost(0),
NewChild(1)).  Every let-go in an area (RunClicksDropped 0x00580AB0) sprays: speed >= 30.0 ->
foley 1 (the DLL's 0x100013C0: surface contact + sound 0), then Oberon::MoveAlpoToHere(mist),
Reset, PushGroup("UsedA"), SetDrawRect(its bounds), SetDrawPoint(bottle's + (-0x35, -0x17)), the
grabber kept.  Sprite_Mist::RunUpdate 0x00580280: an empty stack -> back to the Crib; at +0x1A == 2
the hit: the rect less 30 px on the right against every sprite (GetHostList(area, Match, 0)): a pet
gets PushEvent(0xE, bottle, grabber) when overlapped and not mostly behind the case (GetIsBehind
0x00521C00 and the intersection within 50 px of its size), else 0xD; a toy overlapped: adj 0xE
0 -> 1, a bowl (adj 2 == 5, adj 7 != 4) SetRush(3) (Sprite_Bowl 0x00571B30, one rand()), a seed
(adj 2 == 0x1F) SetRush(3) (Sprite_Seed 0x0057F450, one rand()); a catnip mist (adj 7 0x17: not
this DLL) adds 20 to adj 0x11 of adj 7 == 6 toys instead.  The bottle's adj 0x12 = 100 makes the
pets' HandleEvents call EventDisciplineToy 0x0049DF40 (goalevent.py) for its events: 0xE ->
DetachSprites, HandleDisciplined, HandleOnLedge (the 5 s after the pet's creation included:
+0x3ED0 = time(NULL) in the ctor) or the Sprayed goal (0x5D, 100, 0x1D9, 1, -1).  Creation: 7
rand() (bottle 2, mist 5).  Fixture: "shelf toys: the Water Spray Bottle sprays the pet".

### The Music Box (toybeh/Music_Box.py)
Its own DLL class (0x3CEC bytes); the module docstring has every method.  A click on the lid strip
(the top 30 / 40 px) toggles the lid (OpenA / ShutA, LID1 / LID2); open, a song from
Resource\Songz\*.wav plays looped (XSoundPlay by name 0x00467AF0: the `sound_file` event,
faithful/xsound.js plays data/Songz/) for (rand()>>2) % 0xE1 + 0x2A3 ticks with SpinA, pets get
event 0x11 when it starts and 0xD every 42 ticks; the PushA button (drawn over the box, Draw
0x10002460) plays the next song.  SetUsed (a pet) toggles and picks a random song; GetLove = playing
a "Love*" song.  Creation: 8 rand().  Not ported: PatchDownloadedScripts 0x100024E0 and the DLL's
MusicBox goal / plan / state (Goal vtable 0x100068B4: Execute 0x10002B20, Filter 0x10002700; Plan
0x100068E0: Execute 0x100035E0; State 0x100068D0: Execute 0x10003E20; registered from
InitToyExtraCode) with the SCP _CAT_MBOX_H1 / _DOG_MBOX_H1 scripts and the dog's BDT/BHD
_DOG_MBOX_H10: the pets' dance.  Fixture: "shelf toys: the Music Box opened, next song, closed".
- Tug Toy: tools/toybeh/Tug_Toy.py = faithful/toybeh/Tug_Toy.js, ACTIVE.  The exe's Sprite_Tugs
  (ToySprite3D; RunUpdate 0x00582D60 = ToySprite3D::RunUpdate + RunUpdateTugging 0x00568CB0, which
  returns unless grabbed; its grabbed part is fudgers / ballz only, no rand(): PORT) with three DLL
  slots: InitToyExtraCode 0x10001120 (InitToyLnzAndScp("Tugs"), then 8 rand() of adj), the foley
  0x10001250 (kind 1: surface contact + PlaySoundIndex(0)), the dtor.  Being on both products'
  shelf (slot 6), its srand(0) + 151 rand() reseed every product-2 session when the shelf is
  filled (as the original: tools/toybeh/_toy_sprite3d.py).  Switching it on moved the pets of the
  product-2 session fixtures; re-timed: tools/oberon.py "adoption, put away at the case door, ..."
  (the pet was off-screen at the old press: press 110 at (235, 725) -> 123 at (166, 409), the drag
  to (92, 573) over 124..131, release 122 -> 135; the pet is put away near frame 167) and
  tools/fixtures_carry.py "tricks" (reported, not edited here: the PetzInfo +8 = 2 refusals come
  first; wiggles at 100, 230, 325 over 450 frames: the trick at ~357).  Fixture: tools/fixtures_solo2.py
  "shelf toys: the Tug Toy dragged to the floor by a Bulldog" (the Bulldog picks it up near
  frame 161; its use then needs +0x330C vslot 0x2F4, unported).
- Auto-Rolling Ball: tools/toybeh/Auto-Rolling_Ball.py = faithful/toybeh/Auto-Rolling_Ball.js, ACTIVE.
  Correction: the DLL class derives from ToySprite3D (its ctor 0x10001120 calls
  ToySprite3D::ToySprite3D 0x00568270), not Sprite_Tugs; slot 0x338 (0x10002040) is a DLL
  virtual (what runs into the ball), not GetHoldPoint; slot 0x33C 0x10002560 gives a bumped pet a
  goal.  InitToyExtraCode draws 10 rand() (adj 0x24 = 100 and 2 / 6 / 7 are fixed), not 12.
  ctor: heading +0x3BE0 = (rand() % 6) - 3 [1 draw].  Host RunUpdate 0x10001500 (the
  ToySprite3D tail is not called): AlpoSprite::RunUpdate; not grabbed: the Orthogonalize counter
  +0x3D08, the rolling sound timer +0x3D10 (speed > 5 / > 2 / != 0 -> 10 / 12 / 14 ticks, sounds
  1 / 0 / 2, unless +0x3320); always the bump timer +0x3D0C ((rand() % 10) + 10 [draw], then the
  0x338 bump, then speed > 2 and percentChance(10) [draw] -> PushEventToAllPetz(0x14)).
  DoPhysics 0x10001AC0 read to the end: dropped / off the playpen or above the area's smooth
  horizon (DownloadArea vslot 0x74 GetSmoothHorizonAt 0x00528B50 = SurfaceMap::ComputeSmoothHorizon
  0x00567740: the unsigned mean of the column horizons; _foley.smooth_horizon_at) -> the default
  physics until it rests below it; else rolling: minimum speed +0x3CB0 += 0.1 (max 8.0), drift
  +0x3CB8 += +-0.025 [draw] (max +-0.2), speed = (100 - adj 10) % of itself, below the minimum ->
  the minimum and the heading drifts; SmoothPolarOffset; bounced off the playpen sides and the
  horizon (the grab rect shrunk by 5), SetDrawRect; on a bounce: speed x adj 0x1A %, heading +
  (rand() % 100) / 100 - 0.5 [draw], SetBounced, speed > 10 -> PushEventToAllPetz(6), foley 4.
  The 0x338 bump 0x10002040: sprites overlapping the rect shrunk by 20: a sleeping pet -> goal
  0x5D Sprayed (+ DetachSprites); an awake one percentChance(20) [draw] and facing away from the
  ball by > 75 -> 0x42 (speed > 8) or 0x5D; a toy (adj 8 < 100, not held): rooted -> SetUsed,
  else percentChance(50) [draw] -> SetUsed + event 0x14, AddVelocity(speed x (rand() & 1 ? 1 :
  0.5) [draw], heading); then the ball turns away (atan2), speed and minimum x 0.7, foley 1.
  ClipToPlaypen 0x10001970 (the rect shrunk by 5 shifted into the playpen); RunClicksDropped
  0x10001900 (still -> a new heading [draw]); GetFreeBallToAttachTo 0x10001AA0 (0, 0).
  PORT: the rolling rotation (AxisRotate / XRotation, the fudgers) is not built, and as for every
  ToySprite3D here its rect is zero-size, so the cursor cannot pick it up.  Only on the Catz case
  shelf (product 0): no session fixture meets it (they are all product 2).
- Red Boomerang: tools/toybeh/Red_Boomerang.py = faithful/toybeh/Red_Boomerang.js, ACTIVE.  A plain
  ToySprite (ctor 0x10001120 -> ToySprite::ToySprite 0x005679D0).  A cursor throw (speed >= 30)
  takes it off the physics: passes = min(min((cursor move - 30) / 25, 7) + 1, 4), turn = (12 - m)
  x +-1 [draw] x 0.01 per tick, speed m + 20; RunUpdate 0x10001400 turns and flies it, uses a pass
  each time the heading is about to cross the throw heading (sound 5, event 5), UsedB again when
  the frames run out (foley 7), and comes down (DroppedA / RestingA, back on the physics at speed
  30, foley 1) when they are used; more than 100 off the screen rect it comes back in at the other
  side.  SetUsed 0x10001940 brings it down too.  PlayFoleySound 0x10001A10: kinds 0 / 1 / 5 / 6 / 7
  own sounds (1 draw each; kind 1 only on surface 3).  Only on the Dogz case shelf (product 1).

## Slice toys E2

Ported (Python + JS, checked tick for tick by a throw-away toy harness): the
Auto-Rolling Ball, the Red Boomerang (above); Olive Treat Dish rebuilt on _sprite_box.SpriteBox
(the treat is a real Sprite_Trea_O2 toy: taken out by the cursor, the dish makes a new one, one
dropped back in is SetShouldIBeDeleted; FixRects + 5 both arms); Cotton Candy Treat Box, Popcorn
Treat Box (Bone Treat Box's code, FixRects 5 / 10), Candy Hearts (three strips, the banner index
draw over BEvent_Trea_H1's 86 lines); Violet / Carnation Seeds (Rose's code, seed adj 0x11 = 5);
Sprite_Hoop (tools/toybeh/_sprite_hoop.py: RunUpdate 0x00579890, RunClicksDropped 0x00579920,
GetHoldMagic) with the Gold / Silver Hoop; the Wild West's thin DLLs Arrowhead, Fossil, Longhorn
Skull.  GetRooted: the seed keeps vars['rooted'] = live, which goalfilters / spritesearch /
petbrain read.

Still stand-ins: the Wicker Basket (Sprite_Bask, and the basket states 0x27..0x2A of
goalsolo2's InBasket3), the Sprite_Shel area toys (Diamond / Emerald / Ruby / Sapphire:
their Host RunUpdate overrides; Doubloons: RunClicksDropped; Scarabs: own foley), Pirate Skull,
Rattlesnake Tail (own foley), the Plush
toys (Sprite_Chew + their own goals), Coal Bag's dropped-back coal (still vars['delete'], as the
Olive Treat Dish had).

Session fixtures re-timed for this slice (the shelf's Tug Toy now draws GetRestingZ after its
srand(0) + 151, so every session's stream moves; HEAD 5d159c7 + this slice, npm test 331/331):
"no adopted pet" frames 40 -> 14 (a pet now comes out at 14 whatever the seed), "put away at the
case door" grab (1000, 596) -> (335, 580), "Wood Cat Brush" rub moved to the Calico at (650, 520),
"Water Spray Bottle" let go at (700, 575) (event 0xE at frame 210, state 0x40), fixtures_solo2's
Tug Toy drag frame 120 -> 10 (AttachSprite at 69).
