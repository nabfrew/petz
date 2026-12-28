# Docking accuracy, the carried pet, the newborn's drop, SwitchSprite

Covers (tools/locomote.py, goalexec.py, goalinfant.py, pethand.py,
petbrain.py, goalcarry.py and their faithful/ mirrors).

## 1. The three docking failures: all faithful

### PutToBed's plan 0x47 never docks (StateBounceDock 0x004975E0)

The dock itself is exact. Probe (Calico, Family_Room, seed 1): at the hop's cue 0 the rect jump
puts ball 6 exactly on +0x4B80 (475, 364) and ball 73 (MapFromUBall(0x1C), the cat's "drop
object at point" align ball: base ball 19 + (50, 150, -80), CA.lnz [Add Ball]) exactly on the dock
point (428, 430), the Blue Pillow.

What moves the pet afterwards is the horizon. +0x4B80 (the ball-6 aim the simulation gives,
GetBallPointAfterSimulation) lies above Family_Room's horizon (368 there): the drop point is
about 63 px in front of the paws, and the scene's pillows sit within about 62 px of the horizon.
DoLocationClipping 0x00460F20 runs while the hop aligns and lands. When the rect top is above the
horizon at its centre, it pushes the rect down by max(horizon - paw y) over the grounded paws
(UBall 6..9). GetShouldIDoHorizon 0x0051AF60 exempts only states 0x0A, 0x0D, 0x10, 0x11,
0x2B..0x32 and 0x41, so 0x13 is clipped. Ball 6 ends 20 px off. On the Bulldog / White Pillow
runs it ends 20-50 px off, with +0x4B80.y 317-348. The end test (the dock point within +0x3C78
and ball 6 within 15 of +0x4B80) fails, so the status is 4 and the plan loops.

Check: with both pillows moved 100 px down (probe only), PutToBed docks and completes: steps 1.1,
2.1, 3.1, and the baby gets plan 71 6.1 -> 3.1. The original has the same geometry, so the
failure is faithful.

### SleepTogether's partner gives up at 11.1 (plan 0x2D)

The +0x3DB0 offset walk was checked against the disassembly:
- ProjectPointGivenRotation 0x00530A10 matches the port, including flag -> +0x3D64 / +0x3D68 =
  PtToPtAngle(q, p) +- 0x20.
- IsLocomotionTargetReached 0x004C5B70: edge distance <= +0x3D60; the rotation inside [lo, hi];
  |rot - angle to +0x3DD8| <= +0x3D6C.
- StatePerformLocomote 0x004C26A0: the gait distance is to +0x3DD8's location ([esp+0x84]), not
  to the offset point.

11.1 is `cmp [edi+0x40], 5; jle`, which fails after 84 updates.

The cause is the geometry. q lies 260 px behind the initiator, who faces the front (|rot| <
0x20), so q is toward the wall. Arrival needs the partner facing the initiator +- 0x20 inside
the window around q. A partner coming from the front arrives facing away, orbits at run speed
(about 17 px a tick, turning 8 units a tick) and times out. Over seeds 1-6, cats always fail at
0x2D and dogs (a2c 1) never give the partner the goal. Faithful.

### Mate fails at 7.x (StateBounceToRotation 0x00498650)

The end test is an exact `+0x31F8 == +0x3CD4`. The rotation fudger (rate 2000; the alignreq /
fudger model is emulator-validated) turns at most about 20 units a tick, ramping 12, 18, 20, ...,
and only while the hop's enableFudgeAim window is open (about 7 frames). A turn of about 125
units ends 4 short (61 -> -60 for a target of -64), so the step fails with status 4. Faithful.

## 2. goalinfant's stand-ins removed

- SetPetIAmCarrying 0x00490440 / GetPetIAmCarrying 0x0054C400 now live in goalexec (moved from
  born). DetachSprites, StatePickUpSprite, StateDropSprite and StateBlendDock call them directly,
  and goalinfant's `ev` bridge is gone. SetPetIAmCarrying has no old == new test: picking up the
  pet already carried sets its +0x4910 again.
- goalexec.update_shift_sprite (ScriptSprite::UpdateShiftSprite 0x0045A050) shifts a held pet:
  its rect moves so that its hold point (ball +0x3310, or the rect centre) lands on the holder's
  ball +0x3310, then +0x3BD0, +0x3BB4 cleared and SetDirty to the host pet.
- locomote.get_ball_point (vslot 0xF8) on another pet now reads that pet's own drawer (xb,
  BallState, rect), with the caller's ball index (the original never maps it for the other pet).
  This affects every read of another pet's ball: +0x3DB4 offsets, GetBounceDockPoint, goalmore,
  goalsocial, born. Toys, points and the cursor still answer their draw point (PORT).

## 3. StateDropped: the newborn and dependent branches (0x004A5170)

Enter, in the original's order (each AreWeNearPetDoor is a draw when the area has doors):
- 0x004A5347, a pet with a dependent (+0x4904 != -1), `_dropped_mother`:
  - Near the door and the baby not the one it carries: byte [esp+0x13] = 1 (keeps it out of the
    door below); BEvent 19 (+0x2AC0) copied to the banner. An infant baby gets its goals cleared,
    DetachSprites(-1, 0x29A) and Pause(5). The pet itself: goals cleared, LookAtUser,
    EnterPetDoor(baby) and CarryPet(baby, 0, 1) at 0x64.
  - Not near the door: when farther than 2 * +0x3E08 from the baby, GoToSprite(baby).
    GetSpriteLocation1(NULL) is its own location, so a missing baby gives distance 0.
- 0x004A57F4, a newborn farther than +0x3E08 / 2 from its mother (+0x4906): ILoveYouMom(0x23).
- 0x004A58C8, a dependent near the door with +0x4910 clear: BEvent 18; ILoveYouMom(0x1A); an
  infant also gets its goals cleared and Pause(5).
- 0x004A59F3, the existing door entry: now also sets +0x4B98 = 1 when it has a dependent.
- 0x004A64AA, the newborn's landing: EyesClosed, then UAction 0x1AD (+0x4B9A, cleared), 0x83
  (+0x4B99, cleared; EyesClosed again) or 0x76.

Tick (0x004A6574), every newborn tick: EyesClosed. When not falling or landing (0x84 / 0x85) and
not above the horizon, +0x4B84 += 1 and the rect is moved so that ball 15 is on +0x4B80: the
newborn sinks a pixel a tick.

No draws of their own.

## 3b. IfOffscreenThenAnimateOnscreen 0x004A7A10 (whole function)

Docstring in tools/petbrain.py.
- Newborn without a carrier (+0x3EE8): ILoveYouMom(0xA), then false.
- Dependent not carried: its own (unshrunk) draw rect on screen -> false. Otherwise the clamp
  flags and CarryBaby -> UAction 0x36 and the dependent's goals cleared.
- Every path sets +0x31F8 = PtToPtAngle(loc, clamped point).
- The sleeping dog: the draw point is nudged; the branches are sic: +0x3E08/2 also added to y,
  +0x3E0C/2 also to x. Then PushStoredAction(0xBC).
- AreWeAsleep is now the real one (goalevent's); the `asleep` stand-in is gone.
- The rotation is visible: a pet that walks off an edge is now turned back towards the screen
  (0x004A7CDA `mov [esi+0x31F8], eax`), where it used to keep its heading. The session fixture
  "adoption, put away at the case door, ..." (tools/oberon.py) followed the old path. At frame
  123 the Bulldog is now at x ~900, not at (166, 409), so its grab moves to (1000, 596); the
  rest of the session is unchanged (EnterPetDoor at 135, freed at 167, out again at 182).

## 4. PlanSwitchSprite 0x005094F0 (plan 0x62; tools/goalcarry.py)

Steps 9..16. The jump tables are byte 0x0050993C and dword 0x0050990C, indexed by step - 0x24.
The steps:
1. Walk to the playpen edge it faces (GetEdgePoint 0x00509A60).
2. PlayDogAction4(0x5C2).
3. Run off screen (GetOffEdgePoint 0x0051E5A0); after 30 ticks off screen, DetachSprites.
4. GetNewToy 0x00509960: a new Bone or Stick, which it attaches to its mouth. The old toy is
   deleted unless its adj 4 is 100.
5. Walk back to the edge point and do PlayDogAction4(0x5C2) + LookAtUser.
6. 50 % reward-and-success at once, else DropSprite2(0x4E) first.

Draws: 11.0 (+0x3D88 = 7, 50 %) and 13.2.

The toy kind (+0x18) is drawn by the plan's ctor 0x00509470 when RegisterDefaultPlans builds the
prototype at start-up: `(rand() >> 2) % 100 >= 50 ? 4 : 0x1D`, where 0x1D means Stick. PORT:
fixed at 4 (Bone).

PORT: the toy is made only when the run already holds one of that name (faithful/sceneanim.js loads
toy kits up front). The self-test's Family_Room has no Bone, so its run ends at step 16. A probe
with a Bone placed in the room runs the whole plan.

## 5. TBD (decoded, not ported)

- GoalTugOnSprite::Execute 0x004EE140 (goal 0x68): +0x139 = 1.
  - Status 0, sp1 in a strong container (vslot 0x360): status 5.
  - Status 0 otherwise, the mode (+0x3C) is picked:
    - mode 0, in a container: plan 0x61.
    - mode 1, held by nobody (GetSpriteHoldingSprite1): a28 = 1, plan 0x41 with pt a28 1 / a2c 0.
    - mode 2, held by itself or another: a28 = 1 / 0, +0x138 = 1, plan 0x6B.
  - Status 3: mode < 2 -> the active goal's status 0 + UpdateGoals; else status 5.
  - Status 4: held by the cursor -> the same reset; else status 5.
- PlanTugOnSprite::Execute 0x0050A2E0 (plan 0x6B). Steps 0, 1, 1.1, 1.2, 2, 3 / 14, 11, 12,
  12.3, 13, 13.1, 13.2 (decompile in work/decomp).
  - Step 0: +0x3D64 / 3D68 / 3D6C = -0x40 / 0x40 / 0x40; byte +0x3D74 = 50 % [draw].
  - Step 2: needs UserTugSprite1 0x0048FF90 (ResetStack, NewState(0x3D)).
  - StateUserTugToyTugging::Execute 0x00519960 (state 0x3D) is not ported.
- EventPet 0x2A: a no-op (DefendToy is ported, tools/goalcarry.py); the tug is ported in tools/goalpet2.py (pet2.md).
