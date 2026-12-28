# Walking (locomotion): states 3 / 4 / 6 / 7 / 8, LocomoteTo*, GoToSprite

Port: `tools/locomote.py` (self-test `python tools/locomote.py [seed]`). Every piece below was read
in the disassembly (`python tools/x86dis.py VA --func`); the Ghidra output of StatePerformLocomote is
unusable (wrong `this` type, and it claims the SetPlanStepStatus(3) block 0x004C33E8 is unreachable:
it is reachable).

## 1. How a walk starts

| piece | VA | what it does |
|---|---|---|
| `ResetLocomoteVariables0` (vslot 0x72C) | 0x00490190 | defaults of the parameter block +0x3D60..+0x3DE8 (table in §2). Plans call it, then set fields, then LocomoteTo* |
| `LocomoteToPoint2(x, y)` (0x6A0) | 0x0048F040 | +0x3CCC/+0x3CD0 = x, y; target smart ptr +0x3DCC cleared (pointer +0x3DD8 = 0); ResetStack(0, 5); NewState(3) |
| `LocomoteToSprite1(sp)` (0x6A4) | 0x0048F0B0 | +0x3DD8 = sp (relinked only if different); ResetStack(0, 5); NewState(3). The point +0x3CCC is **not** touched |
| GoalGoToSprite (goal 35) Filter | 0x004DC390 | `xor eax,eax; ret 0x24`: added explicitly only |
| GoalGoToSprite Execute | 0x004DC3A0 | +0x139 = 1; status 0: plan 0x23, plan sprites = goal sprites, plan a28 = 1, a2c = goal a28 (0 or -1 -> +0x3E08 / 2 = 65), a30 = 1; status 3 / 4: active goal status 5. +0x138 is not set |
| PlanGoToSprite (plan 35) | 0x004F9560 | status 0: sp1 NULL/empty -> sp2 (both -> PlanFailure); status 1; screen rect saved in plan +0x90..+0x9C. Step 0: ResetLocomoteVariables0; a28 == 1 -> head-track acuteness +0x303C = 4, +0x3D6C = 0x20; +0x3D60 = a2c; a30 != -1 -> +0x3D81 = a30 != 0, then **+0x3D81 = 1 unconditionally** (the a30 write is dead); LocomoteToSprite1(sp1). Phase 1/2 of step 0, host character with +0x4B9A off screen -> removed from the area, SetShouldIBeDeleted(1), PostMessage(0x85D). Phase 2 with a28 == -3 / -4 -> SetupGoToStep(8 / 0xC). Steps 1, 2.2, 3.2 (4, 10, 14): HandleRewarded(sp1, empty, 1, 0) + PlanSuccess. Step 2 (8): BounceToRotation1(PickFrom2(0x40, -0x40)). Step 3 (12): plan +0x4C = 0, ResetDockingVariables0, Fudger +0x20C8 now 100, point = loc(sp1) + (rand2(10,20), rand2(10,20)); above the horizon -> BounceToRotation1(rot(sp1) + 0x80) else +0x4AF0 there, +0x3CB8 = MapFromUBall(0x18), BounceDockToSprite2(+0x4AF0, -1). Tail: phase 1 of a host character whose saved screen rect changed -> PlanFailure; phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure |

## 2. Pet fields

Locomotion block (ResetLocomoteVariables0 defaults; who writes them: `fieldref` sweep):

| off | default | meaning |
|---|---|---|
| +0x3D60 | +0x3E08 (130) | arrival distance (edge to edge unless +0x3D80) |
| +0x3D64 / +0x3D68 | -0x80 / 0x80 | arrival heading window (hi + 0x100 when lo > hi) |
| +0x3D6C | 0x80 | max \|heading - angle to target\| on arrival |
| +0x3D70 | 1 | wanted screen area (GetSpriteScreenArea) |
| +0x3D74 b | 0 | StateLocomote pushes a gait-start UAction |
| +0x3D75 b | 1 | social while walking (+0x3EA4) |
| +0x3D76 / +0x3D77 b | 0 | always run / run when target fast (and long walk from 250) |
| +0x3D78 / +0x3D79 b | 0 | no arrival before one gait / arrival needs rect overlap |
| +0x3D7C | 10000 | max target speed on arrival |
| +0x3D80 / +0x3D81 b | 0 | centre distance / don't wait for a below-horizon target |
| +0x3D84 | 0 | PetSoundType while walking (0: MakeVocalSound 3 %) |
| +0x3D88 | 0 | walk mode: 1 SniffPet, 2 PlayFetch, 3 RideOnSprite, 4 MarkTerritory/SniffSprite, 5 SniffSprite, 6 ScarePet/LureMouse, 7 ScarePet/SwitchSprite, 8 HideBehindSprite, 9 CarryPet |
| +0x3D8C b | 0 | blend align found |
| +0x3D90 | -1 | catch / intercept UAction (0x53), read by PlayFetch / RideOnSprite |
| +0x3D94..+0x3DA0 | 0 | own location now / last tick |
| +0x3DA4 b | | no blend align this walk (set on PerformLocomote enter = mode != 1) |
| +0x3DA8 | 0 | head-track mode for the target |
| +0x3DAC / +0x3DB0 | 0 | dock offset from a pet target (ProjectPointGivenRotation) |
| +0x3DB4 | MapFromUBall(0) | ball of a pet target to walk to |
| +0x3CB8 | MapFromUBall(3) | own ball for the blend align |
| +0x3DB8 b / +0x3DBC / +0x3DC0 | 1 / 0 / 0 | layering allowed / layered UAction wanted / running |
| +0x3DC4 | 0 | gait chosen this cycle |
| +0x3DC8 b | 0 | walking around the case (target +0x4B00) |
| +0x3DD8 / +0x3DE8 | NULL | target sprite / head-track override |

Others: +0x3CCC/+0x3CD0 target point (shares the offset petbrain calls the CatMoment head target);
+0x3E08 = 0x82, +0x3E0C = 0x46 (PetzInternals::Init 0x0054CD80; petbrain has 0); +0x3E24 tick counter;
+0x3C68/+0x3C6C/+0x3C70 blend-align bests; +0x4B78 gaits pushed; +0x4B7C; +0x4B98; +0x4B9C;
+0x4BA0/+0x4BA4 spin target / delta; point sprites +0x4AE0, +0x4AF0, +0x4B00.

## 3. The states

- **StateLocomote (3)** 0x004C2210. Enter: ResetEyelids if awake and eyelids +0x3228/+0x322C both 100;
  with a control sprite and +0x3310 not MapFromUBall(3)/(2): DetachSprites(-1, 0x29A);
  +0x3EA4 = +0x3D75 && !+0x3EF8. No target sprite: unless screensaver or PlanSwitchSprite steps
  (0x24/0x25, 0x2C/0x2D/0x30/0x31, 0x34/0x35) clamp the point into the screen rect (inclusive),
  target = +0x4AE0 placed there. +0x4B98 = 1. If +0x3D74 and screen area 1 and the active goal is
  interruptible: g = shl+0x30 ? PickState(GetSpriteAttitude(0x25)) : 0, ua = g + 0x23C for g in 8..0x18;
  push 1 (shl+0x30 == 0), ua (rand < 10, drawn only when ua != 0) or 0x1E0. Emotion 6 > 50 -> sad eyes.
  Head: +0x3EF8 -> EyeTrackSprite1(target); mode != 4: **rand < 75** -> SetHeadTracking(1, target,
  inShelf ? 1 : +0x3DA8, 0x9C4) else LookAtUser. +0x3D74 = 0. Tick (also on enter): PopScript;
  bit 0 -> NewState(4).
- **StatePerformLocomote (4)** 0x004C26A0, see the docstrings of `state_perform_locomote`,
  `_choose_gait`, `_post_gait`. Order each tick: effective target (off-screen clamp / horizon /
  dock offset / pet ball / ride intercept / around the case) -> PopScript -> blend align -> sound ->
  (script running: count, return) -> script ended: arrived? -> SetPlanStepStatus(3); else choose gait.
- **StateSpinOnAFoot (6)** 0x004C4E00: enter: UAction 0x25/0x26 (\|d\| <= / > 0x40, d > 0) or
  0x27/0x28 (d <= 0), after `setFudgerRate(0, 1000) setFudgerTarget(0, +0x4BA0)`. Exit: Fudger
  +0x1E0 Reset. End -> +0x4B98 = 0, NewState(4) (so the next gait choice cannot spin again).
- **StateTripAndSkid (7)** 0x004C4F70: UAction 0x16; cue 0xC: rand < 15 -> DetachSprites(0xA, rot),
  drift (rand % 8) - 4 (second draw always); end -> NewState(4).
- **StateWaitBelowHorizon (8)** 0x004C5100: UAction 1, head tracking; target back above?
  (horizon < y) -> ResetStack(0,5), NewState(4); each stand after the third: rand < 25 ->
  SetPlanStepStatus(4); else UAction 1, rand < 50 head tracking / LookAtUser, PopScript.

## 4. How walking moves the pet on screen

The brain never moves the sprite. Each gait cycle it pushes `targetSprite(token(G), 0x82, 0x46, 3)`
(verb 0x61) **before** the gait action (PushScript appends, so the verb runs first), and a gait
UAction (0x13 run, 0x14 trot, 0xC walk, 4 slow, 6 sneak, ...). Position comes from the gait script's
frames through MoveFrameRect (glue-ball motion, ../pet_sprite.md); the direction from the
rotation. **Steering**: the verb's token is the target's session id (word +0x3698, >= 100);
GetSpritePtrFromGenericType 0x0052FBA0 finds it in g_Oberon+0x4C (0x00643B0C, labelled
g_PetSpriteList, but Oberon::AddAlpo 0x0054A3D0 appends every AlpoSprite to it: ToySprite::InitToy,
CursorSprite, the Sprite_Util point targets +0x4AE0 / +0x4AF0 / +0x4B00 (InitPetSprite gives them
GetNewSessionID(4000) ids), pets), so every walk target resolves ([0x3374]). At each frame end
(0x0045FBAA) SetTargetLocation 0x0045B610 (vslot 0xC0) aims the rotation Fudger +0x1E0 at
N(round(atan2(belly - pt) * 256 / 2pi) + 0x40), pt = the target's GetDrawPoint; every gait script
starts with enableFudgeAim(0) (+0x214 = 0) and actionDone (0x0045DB6C) sets +0x214 = 1 again, so
the pet turns only while a gait plays, at the gait's aim rate (SetAimRate 100 / 600 / 800 -> at
most 1 / 6 / 8 units a tick). Unicorn check of the token lookup: a toy-like sprite with id 4321
in the list comes back for token 4321 (as a pet's id does). Direct rotation writes: off screen
+0x31F8 = PtToPtAngle(me, target) (log string 0x00628220); SpinOnAFoot aims the fudger at +0x4BA0
at rate 1000. Arrival tests the heading +0x32DC (GetSpriteRotation1). Angles: PtToPtAngle =
round(atan2(p1.y - p2.y, p1.x - p2.x) * 256 / 2pi) + 0x40, normalised; facing the target means
heading == PtToPtAngle(me, target).

Port: until then the port did not steer at all, which made most walks circle or cross
the room (toys / points / the cursor pushed token 0 or an id scriptvm.Env did not resolve, and
petfudge dropped the "targetSprite.track" event). Now: `sprite_token` returns ids that
`scriptvm.Env.session_id` / `Env.sprite` resolve (PORT: made-up ids from 0x7000, a PointSprite's
token, a pet's sid), petfudge applies the event (SetTargetLocation on the target's draw point;
the cursor's point is run.mouse, else the brain's cursor_rect centre), and the VM's `f214` is the
rotation fudger's aim_off (actionDone, StateTripAndSkid, SnagHanging write it).

## 5. rand() draw sites (in order)

StateLocomote enter: [gait start 10 %, only if ua != 0] -> head 75 %.
PerformLocomote tick: around-case sound 50 % (once per walk) -> [+0x3D84: 10 %] or 3 % vocal
(-> MakeVocalSound: percentChance 50 / 10, PickFrom2/3) -> on script end, gait choice: catnip
bio4/4 % (+ 50 % when PickState != 0) -> bio5 infection (gated by bio5 >= 50, shl30) -> bio3
infection -> 3 % sneeze-like 0x200 (bio1 > 98 or bio2 > 95) -> 10 % 0x1DC (shl30) -> young 10 %
(0xB) -> young 10 % (0x11) -> POST: trip (25 or 10) - age/12 % (when interruptible) [-> PickFrom3]
-> dog hop MapTraitToRange(5,0,10) % -> clumsy dog 60 % / 60 % -> 20 % PetGetsTiredAndHungry
(itself 3 percentChance) -> BumpAnyToys (per toy rand2, rand2, 80 %). Several draws are made before
the gate that uses them (e.g. catnip draws even off screen).
Spin: none. Trip: 15 %, rand % 8. Wait: 25 % (after 3), 50 %.
PlanGoToSprite: step 2 PickFrom2, step 3 rand2 x2. DoLocomoteHeadTracking: percentChance(50) when
dist > 300 (on the gait-choice path, with the distance).

## 6. PORT list (tools/locomote.py)

Personality (trait values 50, GetSpriteAttitude/PickState 0, affinity, relationship 0x32);
biorhythms (petbrain 0x32); per-sprite emotions 0; sprite geometry of non-pet sprites from scene
dicts (rect, token, rect_log for GetSpriteDrawPointLog); GetSpeed (vslot 0x280, AlpoSprite::GetSpeed
0x00520CC0 = +0x3BD8 for every sprite class): a toy's toyphys vars `s3BD8`, else the dict's `speed`
(the case's SetVelocity), else 0 (until 2026-12-18 only `speed`, so a rolling toy read 0: the
arrival's +0x3D7C test, +0x3D77's run-when-fast and the ride intercept saw it standing); the case/shelf (IsShelfHere0 false:
case knock-offs, case-overlap walk-around, GetIsBehind); point sprites' vslot 0x38 rect;
ProjectPointGivenRotation (not read); ComputeCatchToyStuff (dog fetch catch, never catches) and the
GetNumFramesInJumpOrSkid table; CheckForBlendAlign's dry run (Save/RestoreEnvironment: uses the
current ball point, its rand draws missing); ResetDockingVariables0, BounceToRotation1,
BounceDockToSprite2 (states 0x17/0x13 unported); GetOtherSuitablePet (none); fudgers, eyes, head
tracking, InfectOthers, HandleCatnipped, SnootyNose, EyeTrackSprite1 are events; +0x4928,
+0x3F38, PetzInfo+0x5BB8C (TBD fields) are 0/None; eyelids +0x3228/+0x322C fixed at 100.

## 7. TBD

GetNumFramesInJumpOrSkid table values per UAction; ComputeCatchToyStuff 0x004C66B0;
ProjectPointGivenRotation 0x00530A10; +0x4928, +0x3F38 (vslot 0x2AC), PetzInfo+0x5BB8C meanings;
the point sprites' vslot 0x38; GetOnscreenIfNeeded 0x004C5E20 / TargetACornerToAvoidSprite
0x004C5F60 (not on the walk path; used by other plans); which of the four Start/Stop layering
tables is jump vs bytes.

## 8. Corrections to ../brain.md

- §3.5 StateLocomote: the gait choice is not "Personality sprite attitude -> PickState" in general:
  a start UAction is pushed only when +0x3D74 is set (plans), the pet is fully on screen and the goal
  interruptible; 0x1E0 unless shl+0x30 == 0 (1) or the 10 % attitude gait. It also does head tracking
  (75 % draw), detach and the point target.
- §3.5 StatePerformLocomote: "jumps 43–47" are not in it (jumps / catches only via
  CheckForCustomLocomoteConditions -> ComputeCatchToyStuff for a fetching dog); trips 7 / spins 6 /
  wait-below-horizon 8 are right. About 20 rand sites, not 14.
- §3.4 table: LocomoteToSprite1 leaves +0x3CCC as it is (only Point2 sets it).
- The Ghidra claim that 0x004C33E8 (SetPlanStepStatus(3)) is unreachable is wrong.
- GetActiveGoal()->+0x17 (non-interruptible) gates the gait start, trips, shelf knocks and hops.
