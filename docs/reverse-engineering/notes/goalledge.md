# Ledges: BeOnLedge, GravityGame, SinkDrink and the drop onto a ledge (tools/goalledge.py)

Scope: the Ledge subsystem, the goals that need it and the pet the user drops onto one.
**Complete (Execute + plan + every state they reach): 5 BeOnLedge (plan 5 BeOnLedge, states 43
PrepareForJump, 47 JumpToLedge, 48 BeOnLedge; the walk is locomote's), 33 GravityGame (plan 5;
modes 0 / 1 reuse goalexec's plans 0x61 SwatSprite, 0x54 SnagHangFromSprite, 0x41
PickUpSprite), 86 SinkDrink (plan 5, StateBeOnLedge's Sink search and sink sequence; the dead
plan 0x50 PlanSinkDrink transcribed too) and state 49 = 0x31 StateDroppedOntoLedge (entered by
tools/pethand.py's StateDropped).** Transcribed from the disassembly (tools/x86dis.py); the Ghidra decompile was a
reading aid only. Wired into petbrain after goalsolo, before pethand (Python and JS; faithful/goalledge.js mirrors it).

`python tools/goalledge.py [variant ...] [seed ...]` runs the self-test: `ledge` (Calico,
Family_Room), `ledge-kitchen`, `ledge-yard`, `ledge-dog` (Bulldog), `ledge-none` (Beach: no
ledges, the goal must be gone at once), `gravity` / `gravity-kitchen` (the Calico holds the Blue
Dog Brush: GravityGame mode 2), `sink` (Calico, Kitchen: the warm tap on, SinkDrink with the
sink as sp1; seeds 1, 2, 4 must reach the sequence's last step, others may jump down at the
first idle choice) and the drops `drop` (Calico, Family_Room, seed 2), `drop-dog` (Bulldog, seed
1), `drop-kitchen` (Calico, seed 2): the scripted hand (tools/pethand.py hand_script 'ledge')
picks the pet up at tick 30, carries it to (527, 0) / (760, 40) and lets go at 60 over the ledge
-> 0xA -> 0x31 -> BeOnLedge (a28 1) -> 0x30, run until that goal leaves slot 0. Each goal variant
forces the goal, runs until slot 0 changes, prints
the plan steps, states and own draws per tick, and checks that every Ledge's pet count (+0x2C) is
back to 0. All pass with seed 1 (and `ledge`, `ledge-kitchen`, `ledge-dog` with seeds 2, 3): the
cat walks to the side of a ledge, turns (state 43), jumps up (47), sits / walks / looks (48),
jumps down, and the plan succeeds; in `gravity` the cat carries the brush up, drops or throws it
(cue 3: DetachSprites + SetVelocity), jumps down, picks it up again (mode 1, plan 0x41) and
repeats until crand(100) >= 80.

## 1. The Ledge model and where the data comes from

Ledge (vtable 0x0059E19C, 0x30 bytes, ctor 0x00542FC0 `(XTRect const &, bool, bool)`):

| offset | port | what |
|---|---|---|
| +0x4 / +0x8 | | XDLink |
| +0xC..+0x18 | `rect` | L, T, R, B |
| +0x1C / +0x20 / +0x24 | `interested` | pfvector<XTSmartPtr<AlpoSprite>> (16-byte entries, pointer at +0xC): JumpToSpriteLedge2 and StateDropped (0x004A5BC8, a pet dropped on it) add the pet; nothing in the port removes it (the original neither, in these paths) |
| +0x28 | `f28` | the ctor's first bool. Read by PlanPickUpSprite / PlanCaptureSprite (dogs: step 9, lean on the ledge). Not "high": the Back Yard's high roof ledge has 0, the Kitchen's counter 1 |
| +0x29 | `f29` | the ctor's second bool = SetPetsAllowed 0x00543120. GetLedgeList(.., .., false) keeps only these |
| +0x2C | `f2C` | pets standing on it: StateBeOnLedge enter ++, exit -- |

- `Ledge::SetBounds` 0x00543130: a different rect is copied, then every interested sprite's
  FixLedgeMove (vslot 0x1EC)(ledge). `NotifyInterestedSprites` 0x005431B0 does the same
  unconditionally. The constructor has no logic, so no Unicorn validation was needed.
- `Area::AddLedge` 0x00527530 appends to +0x650 (count +0x654, capacity +0x658, growth max(1,
  2 * cap, n)). `Area::GetLedgeList` 0x00527670 (area vslot 0x50)(vector, bool, bool all):
  every ledge when `all` (0x005276C5), else those with +0x29; the second argument is not read. No Area DLL
  overrides it.
- **Who makes Ledges:** (1) the Area DLLs' RealInitArea: already in extract/scenes/*.json `ledges`
  (`{rect, args: [+0x28, +0x29], va}`), kept in order by sceneanim as `run.ledges` (filtered by
  `when`). (2) Sprite_Case::InitCase (0x0055C947 / 0x0055CBBE): `Ledge(rect, false, true)` +
  `AlpoSprite::SetLedge` 0x00521E60 = the case's own ledge +0x3678 (not added to the area);
  tools/petcase.py keeps its rect as `case.ledge`. Only Sprite_Case calls SetLedge. (3)
  Sprite_Stol (Short / Tall Stool, exe class): AddInHostExtraCode 0x00581310 makes two ledges at
  (screen R - 1, screen B - 1, screen R, screen B), `(false, false)` -> +0x3C70 and `(false,
  true)` -> +0x3C74, both AddLedge'd to the area; RunUpdate 0x00581790 (this = host +0x3430): in
  filmstrip group "RestingA" ledge1.SetBounds(GetDrawRect (vslot 0x2F0)) and ledge2 the same
  with L + 15 / R - 15 (+0x3C78 = 1), else both off screen (+0x3C78: call 0x005814D0, clear);
  RemInHostExtraCode 0x00581430 removes both. No toy DLL constructs a Ledge.
- Port: `Ledge(rect, f28, f29, idx)` (tools/ledges.py / faithful/ledges.js); `run_ledges(run)` builds
  the area's list once per run into `run.vars['ledgeObjs']` (tools/pethand.py reads the same list;
  `idx` = scene JSON index = toyphys's ledge id; each Ledge's rect is the very list in
  `run.ledges`, so SetBounds moves both); the stools' ledges (tools/toybeh/_sprite_stol.py) are
  `new_ledge` / `add_ledge` / `remove_ledge` / `delete_ledge` there (ids from 1000; a deleted
  ledge's last rect stays readable for a dangling +0x367C, and the pets' XTSmartPtr fields to it
  are nulled); `get_ledge_list(run,
  all)`; `ledge_by_id(run, id)`; `CaseLedge(case)` reads petcase's `case.ledge` live. Brain
  members: `get_ledge_list`, `own_ledge_of(sp)` (+0x3678: the case, else a toy's
  vars['own_ledge']), `ledge_of(sp)` (+0x367C: a pet's f367C, a toy's vars['s367C']).

Scenes with ledges (args): Family_Room [320,115,735,125] (1,1), [125,235,205,250] (1,1); Kitchen
[728,88,891,93] (1,0), [275,150,425,165] (1,1), [620,150,930,165] (1,1); Back_Yard
[40,147,480,152] (1,1), [675,90,765,105] (0,1); Arabia 5; Wild_West 6; Adoption_Center 1;
Toy_Closet 1; the others none.

## 2. Goals

- **5 BeOnLedge** Execute 0x004D52B0: **+0x139 = 0**. Status 0: +0x138 = 1, plan 5, plan sp2 =
  goal sp1, plan a2c = 1, plan a28 = goal a28 (the Filter gives 0). 3 -> 5. 4: the active goal's
  plan step (+0x78) == 3 (the walk failed in step 0) -> 5; else ++(+0x134) > 3 -> 5, else restart
  (active status 0 + UpdateGoals). No draws. With no usable ledge the plan fails inside AddGoal,
  the goal restarts three times and finishes there (`ledge-none`).
- **33 GravityGame** Execute 0x004DCA80 (cats; sp1 a toy): +0x139 = 1. Status 0: sp1 in a strong
  container (vslot 0x360) -> 5; mode +0x3C = 0 in a container (0x35C), 2 when +0x330C == sp1,
  else 1. Mode 0: +0x138 = 0, plan 0x61. 1: plan 0x54 when CanISnagHang (0x3A0) and sp1 held by
  the cursor (0x334) and g_ShlGlobals+0x30, else 0x41; plan a28 = a2c = 0. 2: +0x138 = 1, plan 5,
  plan a28 = 0, plan sp1 = g_EmptySprite. Status 3: mode >= 2: crand(100) >= 80 -> 5, else
  restart; mode < 2: restart. 4 -> 5. (goalexec.md §6's decode is right.)

## 3. Plan 5 BeOnLedge (step = step*4 + phase; table 0x004F1BF0)

PlanBeOnLedge::Execute 0x004F1570; sp1 g_EmptySprite (an area ledge) or a sprite with its own
Ledge (+0x3678); a28 == 1: already on +0x496C; a2c == 0: done once up; +0x6E "jumped", +0xBC the
edge, +0xCC ledge1.
- Status 0: status 1, +0x6E = 0; a28 == 1 -> ledge1 = +0x496C, +0x6E = 1, SetupGoToStep(8).
- 0.0: sink = active goal == 0x56 SinkDrink. sp1 empty: all = !(active goal == 0x21 or sink or a
  dog) (meant: cats in BeOnLedge take every ledge, also the +0x29 == 0 ones; but it is the argument
  GetLedgeList does not read, the third is false: **only the pets-allowed ones for all**, OB-480); list = GetLedgeList(all, false); empty -> fail; sink: count - 1 < 1 ->
  fail else list[1]; else list[crand(count)]. sp1 given: its +0x3678's +0x29 == 0 -> fail;
  ledge1 = it. ResetLocomoteVariables0; (e, pt, a, b) = TryToTargetAnEdge6(8, 1, ledge1) (only
  case 8: goalexec's); +0xBC = e, 0 -> fail; +0x3D64 = a, +0x3D68 = b; sink -> +0x3D78 = 1 else
  +0x3D74 = crand(100) < 50; **+0x4AF0 at ((R - L) / 2, T + 0x28)**: half the width, not the
  centre (kept; it is the walk's look-at point +0x3DE8 and is moved again in 1.0);
  LocomoteToPoint2(pt) (edge 6: (L - +0x3E08, T + 0x96 / dog 0x32), edge 7: (R + +0x3E08, ..)).
- 0.1 / 1.1: sp1 given with a Ledge whose rect differs from ledge1's -> SetupGoToStep(0) (the
  same object: never).
- 1.0: sp1 empty -> JumpToLedge2(ledge1, +0xBC); else +0x3B8C = sp1, +0x3B90 = 3 (-1 NULL),
  JumpToSpriteLedge2(sp1, +0xBC); +0x6E = 1.
- 1.2: a2c == 0 -> HandleRewarded(active goal sp1, g_EmptySprite, 1, 0) + PlanSuccess.
- 2.0: +0x6E == 0 -> fail; +0x6E = 0; sp1 empty -> BeOnLedge1(ledge1) else SitOnSpriteLedge1(sp1).
- 3.0: reward + success.
- Tail (plan unchanged): phase 1, sp1 != g_Case_ptr and IsSpriteInContainer1(sp1) -> fail;
  phase 2 status 5 + UpdatePlan; phase 3 fail.

### 3.1 Pet members

- BeOnLedge1 0x0048E0B0: +0x4B20 = NULL, +0x496C = ledge, ResetStack(0, 5), NewState(0x30).
- JumpToLedge2 0x0048EC80: +0x4B20 = NULL, +0x496C = ledge, PutUtilityAtJumpOnEdge, +0x495C =
  edge, +0x4B98 = 0, ResetStack(0, 5), NewState(0x2B).
- JumpToSpriteLedge2 0x0048EDE0: +0x4B20 = sp, +0x496C = sp+0x3678; empty rect -> nothing more;
  joins the ledge's interested list, then as JumpToLedge2.
- SitOnSpriteLedge1 0x0048F9D0: +0x4B20 = sp, +0x496C = sp+0x3678; non-empty -> ResetStack(0, 5),
  NewState(0x30).
- PutUtilityAtJumpOnEdge 0x004C1B30 (table 0x004C1BF4): from own location; 1 x = screen L, 2 x =
  screen R, (1, 2, 5) y += -0x96 - crand(100); 6 (L + 0x32, T); 7 (R - 0x32, T); +0x4AF0 there.
- SetupForJump 0x004C1930 (table 0x004C1A20), by +0x495C -> (lo, hi, +0x3CD4, state): 1 (0xE,
  0x72, 0x40, 0x2C), 2 (-0x72, -0xE, -0x40, 0x2C), 5 (-0x32, 0x32, 0, 0x2C), 6 (-0x72, -0xE,
  -0x40, 0x2F), 7 (0xE, 0x72, 0x40, 0x2F); 3 / 4 write nothing.
- ComputeJumpDownPoint 0x004C12C0: p = own ball MapFromUBall(6); x = p.x + (rotation > 0 ? -0x96
  : 0x96); y = p.y + 0x32; h = GetHorizonAt(x, y); y < h -> (x, h + 0x32) else false.
- HandleLedgeHasMoved 0x0051DD50 -> HandleLedgeMoveDuringJump 0x004BFAF0 / HandleLedgeMoveWhen-
  OnLedge 0x004C1360: transcribed, **dead**: nothing calls vslot 0x95C (the exe and every module
  in the run copy scanned for `call [reg+0x95C]`), and pets keep AlpoSprite::FixLedgeMove
  0x00520870 (`ret 4`). So a pet on a moving ledge (stool, case) does not follow it. Also
  +0x4B99 is only set there: StateBeOnLedge's "+0x4B99 and a cat -> 0x58A" branch is dead too.

### 3.2 States

- **43 PrepareForJump** 0x004BE8E0: enter: SetHeadTracking(1, +0x4AF0, 0, 0x9C4, 0); unless
  +0x4B98: SetupForJump; rotation outside [lo, hi] and a cat: edge 1 / 7 -> PushCatAction(0x142 +
  (|rot| < 0x40)), 2 / 6 -> (0x142 + (|rot| >= 0x40)); crand(100) < 50 -> PushUAction(1). Tick:
  script end: SetupForJump again; in [lo, hi] -> NewState(st) (0x2F for 6 / 7) else step status 4
  (plan fails, the goal restarts: `ledge-dog` seeds 2, 3).
- **47 JumpToLedge** 0x004BF810: enter: b7 = MapFromUBall(7); loc = location of +0x4AF0
  (GetOrientationInfo); narrow = R - L < 0x32; a cat: PushCatAction(0x3A6), elements
  alignFudgeBallToPtSetup(0, +0x3CD4) alignBallToPtSetup(b7, loc), PushCatAction(narrow ? 0x589 :
  0x11E); a dog: the elements, PushDogAction(0x63B); PetGetsTiredAndHungry(2, 1); +0x4BCC =
  +0x496C; +0x4B80/84 = loc; +0x4B7C = 0. Tick: cue 0 -> (IsShelfHere0: +0x3B8C = g_Case_ptr,
  +0x3B90, +0x3B7C = 1) and the draw rect moves so ball 7 is at +0x4B80/84; script end -> step
  status 3.
- **48 BeOnLedge** 0x004BFBF0 (5521 bytes): see the docstrings of `state_be_on_ledge`,
  `_be_on_ledge_script_end`, `_gravity_on_ledge` and `_be_on_ledge_mid` (labels in
  labels.csv). In short: enter raises the goal's priority to 100, +0x4B9A =
  narrow, +0x4B9C = +-0x40 by the rotation, +0x367C = the ledge and its +0x2C++; every tick
  (not sink) Fudger +0x1E0 SetFudgerNow(+0x4B9C), the rect is nudged so B = T + 0x14 (1 px a
  tick within 0x14, else at once); cue 3 drops what it holds (0x50 = a throw with rand2 /
  PickFrom2 velocity). Script end: PushEventToAllPetz(0x23); +0x4B98 (jumped) -> step status 3;
  GravityGame: the +0x4BA0 sequence; else the idle choice (jump down: cat 20 % / narrow 5 %, dog
  50 %; narrow cat: look + 0x585 x 5; cat 25 % and the walk fits: UAction 0x44 / 4; cat 0x1A5;
  dog 0x5AD / 0x5AE). Jump down: ComputeJumpDownPoint + elements, cat 0x149 (narrow 0x58A), dog
  0x631 (no jump flag) / 0x63C. Exit: +0x2C--, +0x367C = NULL, StopAnySocialDiversion.
- **49 = 0x31 DroppedOntoLedge** 0x004C1580 (tools/pethand.py StateDropped 0x004A5B00 enters it:
  GetLedgeNearby gave +0x496C, a non-empty pets-allowed ledge, no newborn, +0x4904 == -1; the pet
  joined the ledge's +0x1C list). Enter: Fudger +0x1E0 SetFudgerNow(rot >= 0 ? 0x40 : -0x40) (>=,
  where StateBeOnLedge has >); +0x3CCC = (GetBallPoint(MapFromUBall(8)).x, ledge T);
  PushScriptElements(alignBallToPtSetup(MapFromUBall(4), +0x3CCC), END); PushUAction(0x7D). Exit:
  nothing. Tick: PopScript, popped -> return; cue 1: the draw rect moves so ball 4 is at +0x3CCC;
  SetHeadTracking(0, NULL, 0, 0x9C4, 0), SetHeadTarget(location + (0, 0x3E8), 0) (looks down);
  script end: GoalManager +0x20 = 1 (a byte write), an active BeOnLedge at priority 100 is
  deleted (DeleteGoal(0, true)), AddGoal(GoalToken(5, 100, empty, empty, 1, -1, -1)): the plan's
  a28 == 1 path -> 2.0 BeOnLedge1(+0x496C) -> 0x30. No draws of its own.
- 44..46 (JumpToEdge / CrawlUpEdge / CrawlAlongCeiling) are for edges 1, 2, 5: not reached.

### 3.3 SinkDrink (goal 86)

- **GoalSinkDrink::Execute** 0x004E8720: +0x139 = 0. Status 0: +0x138 = 1, DetachSprites(-1,
  0x29A), plan 5, plan sp1 = g_EmptySprite (an area ledge: PlanBeOnLedge 0.0 takes
  GetLedgeList(false, false)[1], the Kitchen counter [620,150,930,165]), plan a28 = 0; 3 / 4 -> 5. Its
  Filter 0x004E8250 (goalfilters) wants event 0x11 from a sprite named "Sink".
- **PlanSinkDrink** 0x00504FE0 (plan 0x50; tables 0x00505130 / 0x00505144) is **dead**:
  registered, but no goal sets plan 0x50 (byte scan for `C7 4x 44 50 00 00 00`, and the decompile:
  only BeOnLedge, GravityGame and SinkDrink set plan 5). Transcribed: 0.0 ResetDockingVariables0,
  Fudger +0x20C8 SetFudgerNow(100), +0x3CB8 = MapFromUBall(0x19), +0x3C88 = rot, +0x3D81 = 1,
  BounceDockToSprite2(sp1, -1); 1.0 PlayCatAction4(0x660); 2.0 PlayCatAction4(0x149); 3.0
  reward + success.
- **The Sink search** (StateBeOnLedge script end, 0x004BFFD9..0x004C02FE, active goal 0x56):
  Area_CollectHosts(area, AdjMatch(adj 0 == 5), 0, 0); the first whose name +0x369A is "Sink"
  (0x006280D0) -> +0x4BBC, none -> sink = 0 (the common part then runs the general choice);
  +0x4AF0 at the sink's location (none: the pet's own); the sink to the right: rot > 0 -> turn,
  else fits = fits and dx > +0x3E08 * 1.5 (k_d1_5 0x0059BF40); to the left the same mirrored.
- **The sink sequence** 0x004C0516 (after +0x4B98 / +0x4B99 / GravityGame): the sink not
  GetActive -> ResetStack(0, 5), jump down (0x149), +0x4B98 = 1, PopScript. turn / fits -> the
  general choice (turn: PushCatAction(0x67A); fits: PushUAction(4), the walk to it). Else
  +0x3EA4 = 0 and by +0x4BA4 (switch 0x004C05BD): 0 (0x004C05EF) +0x4924 = 0, +0x4B34 = 0x45 when
  g_ShlGlobals+0x30 and (GetIsAdult or crand(100) >= 50) else 0x46, +0x3CCC = the sink's location,
  PushScriptElements(setFudgerRate(0, 0x7D0), setFudgerTarget(0, rot), alignBallToPtSetup(
  MapFromUBall(6), ledge L, T), END), PushUAction(+0x4B34) (the hop), ++; 1 (0x004C065A) +0x4924
  = 1, PushCatAction(0x665) (the drink), ++; 2 (0x004C0675) jump down (0x149), +0x4B98 = 1. Then
  PopScript (0x004C074C).
- The sink (tools/scenebeh/Kitchen.py Sink / faithful/scenebeh/Kitchen.js): its Init's LoadInfo(id,
  "Sink", 5) (Kitchen!0x10001A65) sets vars['name'] and vars['adj'] = [5, -1, ...]; GetActive
  0x10001900 = the running byte +0x3C8A (h85A: set by RunUpdate one tick after a tap is turned
  on). The Kitchen windows (LoadInfo(id, "Window", 5), Kitchen!0x10001345; GetActive 0x10001210
  = open +0x3C68, h838) are adj-0 == 5 too: StateBeOnLedge's "look at an active sprite" finds an
  open window or a running sink. The Brain's `get_active_of` / `get_name_of` (goalledge
  OVERRIDES, replacing goalfilters' stand-ins) read them.

## 4. rand() draws, in order

- PlanBeOnLedge 0.0: crand(count) (area ledge, not sink); TryToTargetAnEdge6: percentChance(50)
  only when both sides are usable; crand(100) for +0x3D74 (not sink). Then the walk's.
- StatePrepareForJump enter: crand(100) (unless +0x4B98). StateJumpToLedge enter:
  PetGetsTiredAndHungry's percentChances (locomote).
- StateBeOnLedge: cue 3 with a held sprite and +0x4B34 == 0x50: rand2(0x60, 0x80), PickFrom2.
  Script end: GetBallPointAfterSimulation's script pops (rand2 frames, saved environment); not
  carrying: cat crand(100) (jump), dog crand(100) (jump); narrow cat crand(100) (look); cat
  crand(100) (< 25: walk); dog MapTraitToRange(3, 0, 100) then crand(100); jump down, a dog not
  carrying: MapTraitToRange(3, 0x32, 100) then crand(100). GravityGame: 0 rand2(-0x14, 0x14),
  crand(100); 1 PickFrom3; 2 crand(100). SinkDrink: the search draws nothing; sequence step 0
  crand(100) only for a kitten (not GetIsAdult) when g_ShlGlobals+0x30 is set. Mid: crand(100)
  < 1 only while +0x4BBC is set (an open Kitchen window or the running sink, not in SinkDrink).
- StateDroppedOntoLedge, GoalSinkDrink: none of their own (AddGoal's, DetachSprites', the VM's).
- GoalGravityGame status 3, mode >= 2: crand(100).
- Dead: HandleLedgeMoveWhenOnLedge percentChance(50).

## 5. Findings, PORT, TBD

- PORT: the free brain never adds SinkDrink: its Filter wants event 0x11 from the sink, which the
  Kitchen behaviour emits as a 'petEvent' scene event that nothing routes to the pets' sensors
  (the self-test and the fixture add the goal). The other props' / toys' EType (LoadInfo adj 0)
  and GetActive overrides are not modelled (the cabinets' LoadInfo neither): -1 / false.
- The drop onto a ledge: a cat often stays on the Family Room shelf for a long time (UAction
  0x1A5's long idles, about one script end per 200 ticks, 20 % jump each): `drop` seeds 1 and 4
  were still up after 1400 ticks. Expected from the code.
- PORT: +0x3EA8 (the event PetSprite::HandleOnLedge 0x0049CB60 stores while in state 0x30, at
  most every 5 s) is not stored by the port's events: `f3EAC` stays -1, so the "sprayed" jump-down
  (event 0xE from a sprite with adj 0x12 == 100 or adj 2 == 0x25: ResetStack(2, 5), UAction
  0x1DA) is transcribed but not reached.
- AlpoSprite::GetActive (vslot 0x1E8) is false; the Kitchen sink and windows override it (§3.3).
- PORT: no Sprite_Stol (stools) in tools/toybeh: their two run-time area ledges are not made.
- PORT: StatePrepareForJump's lo / hi are uninitialised locals in the original (the first is the
  argument slot); here 0 (only read after SetupForJump writes them for edges 6 / 7).
- PORT: the held sprite's SetVelocity (vslot 0x29C), PushEventToAllPetz 0x0054B3B0,
  EyesNormal, SetDrawPoint (dead path) are events.
- The jump lands through the VM's alignFudgeBallToPtSetup / alignBallToPtSetup handling (the
  pet's B ends within 5 px of ledge T + 0x14 in the runs).
- ComputeJumpDownPoint sends the cat 0x96 px past its ball in the facing direction; from the
  Family Room's left shelf that is off screen (the existing off-screen rescue in the metascript
  brings it back). Expected from the code; not checked against the running original.
- Doc corrections: goalexec.md calls Ledge +0x28 a "high" ledge (goalexec `_ledge_of`
  docstring too): it is the constructor's first bool; the scene data contradicts "high". Its
  BeOnLedge entry lists states 43..49: only 43, 47, 48 are reached from the goals, 49 (0x31) from
  the hand. goalfilters' get_active_of docstring ("Sprite_Sink presumably overrides it"): it does,
  0x10001900. Earlier versions of this note said 49 is not reached and SinkDrink is not ported.
  tools/pethand.py kept a second list (`pets`) for the ledge's +0x1C: it is the same list as
  `interested` (now one).

## 6. Wiring (done in 632bdd8: tools/petbrain.py merges it after goalsolo, faithful/petbrain.js calls installGoalLedge after installGoalSolo)

- petbrain: `import goalledge; goalledge.merge_into(sys.modules[__name__])` (it runs
  goalsolo.merge_into first). Without it nothing changes (no other file was edited).
- goalexec `_ledge_of(sp)` (vars['ledge'], PORT) should become the Brain's `ledge_of(sp)`
  (+0x367C: a pet's f367C, a toy's toyphys vars['s367C'] through `ledge_by_id`), used by
  PlanPickUpSprite 0.x (0x0050037C region), PlanCaptureSprite and GoalPlayWithSprite's on-ledge
  test; `_own_ledge_of(sp)` (vars['own_ledge']) should become `own_ledge_of(sp)` (+0x3678: the
  case's CaseLedge), used by PlanSharpenClawsOnSprite 0.0. Their Ledge reads (`f28`, `rect`)
  match this module's objects.
- tools/pethand.py's `_Ledge` / `area_ledges` share `run.vars['ledgeObjs']` with `run_ledges`
  (same fields: idx, rect, f28, f29, f2C, interested); its `f496C` is the ledge
  StateDroppedOntoLedge (here) reads.
- petbrain's comment "both fill only what Brain lacks" is no longer true of goalledge: its
  OVERRIDES (`get_active_of`, `get_name_of`) replace goalfilters' stand-ins.
- tools/petcase.py moving the case's ledge (`case.ledge = ...`) is a Ledge::SetBounds in the
  original; with pets' FixLedgeMove a no-op nothing else needs to happen for pets.
- faithful/goalledge.js mirrors all of it (OVERRIDES `getActiveOf`, `getNameOf`), faithful/pethand.js the
  Ledge fields, faithful/scenebeh/Kitchen.js the sink's and windows' LoadInfo / getActive.

## 7. Validation

- Two-sided per-tick harness (scratchpad sink/sk_py.py, sk_js.mjs; per tick the rng, rect, state,
  goals, plan tokens, the ledge / sink fields, the sink prop's vars and every event): `sink` seeds
  1..6, the three drops (9 runs) and `ledge` / `ledge-kitchen` / `gravity` / `gravity-kitchen`:
  all match, with and without the fudgers.
- Fixtures (tests/petsprite.test.mjs): "calico dropped onto a family room shelf" (seed 2, hand
  'ledge' at 30 to (527, 0): 0xA -> 0x31 at 60 -> 0x30 at 71 -> off the shelf at 144) and "calico
  jumps onto the sink and drinks" (Kitchen seed 1: a click in KnobA at 5, PORT test setup:
  SinkDrink added at 10; on the counter at 144, hop 178, drink 194, jump down, goal ends 428).
