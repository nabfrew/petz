# The mice (MouseSprite) — tools/mice.py = faithful/mice.js

MouseSprite (CharacterSprite; vtable 0x0059E2C4, its GlobalMouseStateMachine 0x0059EC3C):
`g_MouseSprite` 0x00643A68 holds 5 (PetModule::PetModule 0x0056DCE0 / 0x0056DD7E): 0 `mouse1.lnz`,
1 `mouse2.lnz`, 2..4 `cockroach.lnz` (+0x3D64 = roach).  All on the MOUSE ballz library
(MOUSE.bhd / MOUSE0..13.bdt, MOUSE.scp in Petz 4 Rez); MOUSE1 / MOUSE2 chain to MOUSE.lnz with
`[Default Linez File] \ptzfiles\mouse\mouse.lnz`.

## Creation and the session stream

PetModule::InitPetModule 0x0056E390, right after InitOberon (the start-up's first GoToArea already
done): for each mouse InitMouseSprite 0x00547780, then each one's global state machine NewState(1).
InitMouseSprite's draws, in order: adj 8 / 9 / 10 (3 draws: 40+r%11, 40+r%11, 45+r%11), the Linez
seed `max(rand(), 1)` (ReallyLoadLinezFile 0x0044B19E), then **Randomize** 0x0046BA90
(`srand(timeGetTime() / 17)`), InitScriptSprite's 150 draws, LoadScripts (1), InitBrain 0x00548000
(1: fear = 30 + r % 70), percentChance(roach ? 90 : 50) for +0x3DAB.  Each mouse is then
MoveAlpoToHere(-1): appended to the current area (the cockroaches never leave it outside the
Kitchen; their rect stays empty).

The reseed therefore sits in the middle of every mouse's init (5 reseeds), not once after
InitOberon: the session's `reseed` (tools/oberon.py / faithful/oberon.js) is applied there, the same value
each time (PORT).  In the original the five calls happen within a few ms, so they mostly reseed to
the same `timeGetTime() / 17`: mice 0 and 1 then draw the same fear etc. (the port does the same).
With `reseed` None no srand happens and the stream just goes on.  This moves every
session's stream.  The fixtures without their own `reseed` use tools/mice.py SAME_STREAM (srand of it,
153 draws later, is the stream as it stood before the mice), so they stay as they were until a mouse in
its hole draws (WaitInHole's counter, frame 99 in an area with mice).  Re-timed with a new `reseed`
because of the mice: the adoptions (39, 22, Bunny 8), the bone treat (21), the spray (9), the Tug Toy
(3), the tug of war (2; its state 0x3D had been missing from the fixture before), the Music Box (2).

The first GoToArea after that: Area::MoveMice 0x005286D0 (vslot 0xD8, after MovePetz): with lairs,
every mouse of g_PetSpriteList (0x00643B0C, Match::ScreenList with MiceMatch) into
`lairs[(rand() >> 2) % n]` (Sprite_Lair::MoveAlpoInside 0x0057A240: SetDrawPoint at the lair's draw
point, Host::MoveAlpoInside).  RealExitArea: every mouse of the area ResetMouse 0x00548920 (vslot
0x46C: ResetStack, SupressNextAutoTransition, ResetLayeredAction, head tracking off, the head
fudgers' aim 0, MoveAlpoToHere(-1), global NewState(1)).

## The frame (all VERIFIED in the disassembly)

RunClicks 0x00547CE0, RunUpdate 0x00547EA0 (roach z -40000 unless inside: Dangling / PostDangling
or its draw point in the case's rect; else the shelf here -> z-fix to the case), the 4 biorhythms
(+0x3D54: XBrains, SetVal = vslot 0x10), the global state machine then the state machine.
States: 1 WaitInHole 0x004C82D0, 2 MightComeOut 0x004C8C50, 3 Locomote 0x004C9260, 4 Sniffing
0x004C99B0, 5 LookAround 0x004C9E40, 6 Dangling 0x00548370, 7 PostDangling 0x00548630, 8 PlayDead
0x004C9F40; global 1 InMouseHole 0x004C8290, 2 Explore 0x004C9160, 3 Flee 0x004C9010.
Helpers: MapBiorhythmToRange 0x00548880 (b > a: a + ftol(v / 100 * (b - a)), else b + ftol((1 -
v / 100) * (a - b))), ComputeComfort 0x004CA100 (distance < 100 + fear / 2), IsSpriteTooCloseForComfort
0x004C9F90 (a still cursor never is), IsMouseInDanger 0x004CA1F0, ModifyVector 0x004CA410 +
NormalizeVector 0x0046BE30 (atan2 -> 256 units rounded half away, theCos/SinTable * n / 256),
CollisionDetect 0x004CA5C0, TechnicalConstraintsOkay 0x004CB1E0 (a mouse: the area has mice, Cover
Mouse Hole off, not Dogz-only; a roach: the Kitchen, no roach sprayed (+0x3DAC), frame >= 0x41A0
and a week since Time First Launched), GetNextCuriosity 0x004CA760 (cheese, food, adj 2 0x10, a
toy; else the case (roach with the shelf) / the cursor), GetMouseHole 0x004CB480, BumpAnyToys
0x004CB560, HandleSpriteDestroyed 0x005487D0.

The mouse's +0x3D98 XTSmartPtr (pointer +0x3DA4) is who holds it by the tail: the cursor
(RunClicks, WaitInHole's +0x3DA9) or a pet (PlanStalkAttack's step 0x2A writes it; DetachSprites
clears it).  Dangling sends the mouse's rect so its ball 15 hangs at the cursor point.

## The pets' side

- HandleSocialAwareness 0x00513B30: every 5th tick the mice directly in the area (MiceMatch over
  Host_GetHostListSmart(g_CurrentArea)) not in state 1 and in the playpen (g_ShlGlobals+0x2AC,
  now set to the playpen rect) are noticed as event 0x14 -> StalkAttackSprite / PlayWithSprite on
  the mouse (fixture 'mice: a Calico ...').  `sprite_state` of a mouse = its state (+0x3D0C).
- IsThisAMouse (vslot 0x274) on the Brain; IsSafeToAttachSprite: a mouse in state 1 / 2 is not.
- StatePouncing 0x00492020: the landing point is ProjectPoint(the mouse, its +0x31F8 rotation, 50).
- PlanStalkAttack 0x2A: the mouse's captor = the pet.  PushEventToAllPetz(0xB): every mouse's
  HandleSpriteDestroyed first.
- Toys: Bug Barn (BugBarn!0x10001400: every 15th update each roach's biorhythm 1 = 100, 0 = 0),
  the Paint Can brush (a mouse: XBallz SetGroupBallColor(9, c)), the Water Spray mist (a mouse out
  of the hole: DetachSprites, fear 100, the bug spray (adj 7 0x1A) marks +0x3DAC), Petz > Restore
  Original Colors ("Mouse" / "Both Mice" for the area's mice that are not roaches; their ids after
  the pets'; restoring one restores every mouse in the area).

- AttachSprite 0x0052FE90 of a mouse (goalexec attach_sprite): refused in states 1 / 2
  (0x0052FF3B), else its fear 100 and its own DetachSprites, then as any sprite into the pet's Host
  (MoveAlpoToHost, tools/hold.py); UpdateShiftSprite moves it with the pet's ball (SetHoldPoint).
  DetachSprites 0x005300E0: the captor cleared, back into the area.  A pounced mouse keeps running
  (Flee) under the paw; only PlanStalkAttack's 0x2A makes it dangle.

## Carrying, grabbing, falling

- **A mouse carries**: DoMouseSniffing's SetGrabbing(0) of a cheese the user holds +
  PushTransitionToNeutral(0), then AttachSprite(crumb, ball 0xA, 0, -1, 0, 1, 0); UpdateShiftSprite
  0x0045A050 at the end of RunUpdate; GSInMouseHole DetachSprites + SetShouldIBeDeleted of the crumb;
  HandleSpriteDestroyed and the spray's mist DetachSprites.  A held pet / mouse / ballz toy draws with
  its own ScriptSprite::Draw 0x0045C730, which ignores the clip and the mode: tools/hold.py
  draw_stacked did not draw a held pet at all before.
- **DoPhysics 0x00547C80** (vslot 0x2C0): only PostDangling above the horizon runs
  AlpoSprite::DoDefaultPhysics(0): a dropped mouse falls, then Explore.
- **RunUpdateGrabbed 0x00521910**: held by the cursor -> SetHoldPoint(the cursor).  PlayFoleySound
  0x00547540 is empty.
- **BumpAnyToys 0x004CB560**: a toy in the area under the mouse's draw rect, made smaller by 10 on each side (15 in
  MightComeOut, 0x004CB5DD): SetVelocity(ProjectPoint(0, rot + rand2(-40, 40), rand2(2, 10))), then 25 % SetUsed.
- NewState's "extra special tilt / roll reset": leaving Dangling / PostDangling with a tilt or roll:
  the swing sprite cleared, both fudgers aligned to 0 over 5 steps.
- **Dead**: MouseSprite::CheeseJustTakenOut 0x004CB340 (vslot 0x444: the mice made bold when a cheese
  comes out).  Every `call [reg + 0x444]` in the exe is on a PetSprite and no Toyz DLL has one.
  IsSpriteBeingHeldByCursor 0x005488F0 and MouseToPtAngle 0x004CA4A0 are helpers without a use here.
- The cockroaches outside the Kitchen: WaitInHole returns at once, their rect stays empty, so nothing
  of them is drawn.

## Fixtures (tools/fixtures_mice.py)

The Calico catches a mouse and lets it go; the user's tail grab and the fall; the cheese
crumb; the spray; the paint brush; the cockroaches in the Kitchen (`tick0` 0x41A0, a test setup that
starts the frame counter there, and Time First Launched 8 days ago).

## PORT stand-ins

- `reseed` for each Randomize (above).  The clock (timeGetTime / 17) is the session's frames x 30 ms.
- Head tracking is an event: for a mouse it only turns fudgers that UpdateFudgers mode 1 never reads
  (no draws, no picture).  The roach banner (BannerAble::s_BEvent) is an event.
- The holder's +0x3698 id in Dangling's script elements is found again by the VM (Env.session_id).
- `sprite_state` of another pet is its StateMachine's.

## TBD

- GoalLureMouse 0x004E0480 / its plan 0x004FC5B0 (cats with the cheese) is ported and compared under
  emulation; no fixture reaches it (two 1300-frame runs with a Calico and a cheese in the Family Room did not).
- PlanStalkAttack 0x2A (the mouse dangling from a pet's mouth) is transcribed but no fixture reaches it.
- The mice, their states and what they carry are compared under emulation (test `micelive`, handmice.md).
