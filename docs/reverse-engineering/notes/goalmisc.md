# The next goals a lone pet reaches (tools/goalmisc.py, faithful/goalmisc.js)

A survey of the free brains (every playscene, six breeds, three seeds, 3000 ticks; the injected
event specs besides) counted the goals GenerateNewGoal picks whose Execute was not ported (they
ended at once, `goal.unported`). Ranked: 0x6C WrestlePet (two pets only), 0x5C SnubSprite,
0x49 PropUsed, 9 BurySprite (dogs), 0x3E Naughty, and 8 BringToyInShame (the follow-up goal
PlanEmotional 1.0 writes for UAction 0x1F4). tools/goalmisc.py transcribes SnubSprite, PropUsed,
Naughty, BringToyInShame, BurySprite and DigUpSprite (0x17) with their plans; faithful/goalmisc.js
mirrors it function for function and draw for draw. The hole and the dirt a dog digs are
tools/digsprites.py / faithful/digsprites.js. Both are installed after goalevent (petbrain.py `_GMI.merge_into`, petbrain.js
`installGoalMisc`). StateMetascript's cues 8 and 9 became real with them.

## Goals

| goal | Execute | plans |
|---|---|---|
| 0x5C SnubSprite | 0x004EA660 | +0x139 = 1; status 0: +0x138 = 1, 0x57 SnubSprite (goalsolo); goal sp2 not Empty -> plan sp1 = goal sp1 = sp2 (the Filter always gives Empty). 3 / 4 -> 5 |
| 0x49 PropUsed | 0x004E4910 | +0x139 = 1 (no +0x138); status 0: 0x23 GoToSprite (locomote), plan sp1 / sp2 = the goal's, a28 = 1, a2c = +0x3E08 / 2. Status 3 / 4: the **active** goal's status (GoalManager vslot 0xC) = 5 |
| 0x3E Naughty | 0x004E1CC0 | +0x139 = 1; status 0: +0x138 = 1; crand(100) < 80: 0x3A NaughtyMetascript with a28 = PickFrom4(0x23F, 0x240, 0x241, 0x242); else 0x3B NaughtyMakeAMess. 3 / 4 -> 5 |
| 9 BurySprite | 0x004D5ED0 | +0x139 = 1 (no +0x138); status 0: inC = IsSpriteInContainer1(sp1) (vslot 0x35C), dig = sp1's host (+0x3B68) has adj 2 == 0x10 (in a hole already); mode 0 (inC, not dig): 0x61 SwatSprite; mode 1 (not in the mouth +0x330C, not dig): 0x54 SnagHangFromSprite when CanISnagHang (vslot 0x3A0), held by the cursor (0x334) and g_ShlGlobals+0x30, else 0x41 PickUpSprite (a28 = a2c = 0); mode 2: 0x16 Dig, plan sp2 = NULL, a28 = 1. Status 3: mode >= 2 -> 5, else restart (fetched: dig now). 4 -> 5 |
| 0x17 DigUpSprite | 0x004D9C90 | +0x139 = 1; status 0: 0x16 Dig, a28 = 0 (plan sp2 = the goal's sp2, from the filter's GetHoleToDigUp). 3 / 4 -> 5 |
| 8 BringToyInShame | 0x004D5740 | **+0x139 = 0**; status 0: +0x138 = 1; sp1 in a container (vslot 0x35C) or held by the cursor (0x334) -> 5; mode = (+0x330C == sp1); mode 0: 0x41 PickUpSprite (a28 = a2c = 0); mode 1: 7 BringToyInShame. Status 3: mode 0 restarts the goal (active goal status 0 + UpdateGoals: now carrying it), else 5. Status 4 -> 5 |

Draws: Naughty's crand(100), then PickFrom4's crand(4) when the metascript is chosen. The others
draw nothing of their own.

## Plans

- **0x3A NaughtyMetascript 0x0050E2A0** (a28 the UAction). Status 0: 0x23F / 0x240 go straight
  to 1.0. 0x241 / 0x242: DetachSprites(-1, 0x29A), then a turn window (0x241: 0x1E..0x32,
  0x242: -0x20..0x20) against GetSpriteRotation1(self) (vslot 0x378): inside -> 1.0; outside,
  +0x50 = the nearer bound and 0.0 runs. Any other a28 fails. 0.0 LookAtUser (vslot 0x3B4) and
  BounceToRotation1(+0x50) (vslot 0x648). 1.0 PlayUAction4(a28, 0, sp1, sp2, 1). 2.0
  HandleRewarded(the active goal's sp1) + success. Standard tail. No draws.
- **0x3B NaughtyMakeAMess 0x0050DD10** (byte table 0x0050E214, dword table 0x0050E1D4, 19
  steps). Status 0: screen saver (g_ShlGlobals+0x2B) fails; n_case = GetAllToys(0, g_Case,
  &+0x48E4, 1, 0), n = GetAllToys(0, 0, &+0x48E4, 0, 0) (vslot 0x388; the list is left holding
  every toy); a28 = 1 (every toy) when (n_case < 5 and n - n_case > 10) or g_ShlGlobals+0x274 is
  0, else 0 (the case's toys); a28 1: +0x50 = n, +0x58 = 0.
  - 0.0: no shelf here (IsShelfHere0, vslot 0x354) fails. a28 1: sp1 = list[+0x58]; NULL logs
    "## WARNING: DESTROYED TOY IN PlanNaughtyMakeAMess" and fails; else 4.0. a28 0: +0x50 =
    GetAllToys(0, g_Case, ..., 1, 0) again; none -> 18.0; else +0x58 = 0, sp1 = list[0], 1.0.
  - 1.0 walk to sp1 (+0x3D60 = +0x3E08 / 2). 2.0 dock (goto 4), 2.3 -> 1.0. 3.0 SwatSprite1;
    3.1 too far -> 1.0; 3.2 still in the shelf (IsSpriteInShelf1) -> 1.0 (swat it again).
  - 4.0 walk (+0x3D78 = 1, +0x3D60 = +0x3E08 / 2, +0x3D74 = **crand(100) < 20**); 4.2 the toy
    moving (GetSpriteSpeed1 > 0) -> 17.0. 5.0 dock (goto 0x10), 5.3 -> 4.0. 6.0 swat; 6.1 too
    far -> 4.0; 6.2 -> 17.0; 6.3 -> 4.0.
  - 17.0 ++(+0x58) >= +0x50 -> 18.0, else 0.0. 18.0 HandleRewarded + success.
  - Tail: phase 1 calls GetSpriteHoldingSprite1(sp1) every time; from 1.0 to 16.x a holder that
    is not this pet, or sp1 in a strong container, -> 17.0. Phase 2 / 3 as usual.
  - a28 1 never runs 1.0..3.x: it pushes every toy in the area about (4.0..6.x); a28 0 swats
    the case's toys out of the shelf first (1.0..3.x). Without a case in the area the plan fails
    at 0.0 (IsShelfHere0), as in every playscene the port runs without `--case`.
- **0x16 Dig 0x004F5A50** (byte table 0x004F6308, dword table 0x004F62B8; sp2 the hole; a28 1
  bury sp1, 0 dig up). Status 0: no hole -> GetHoleToBuryInto (CharacterSprite 0x00530E30,
  vslot 0x3F4: the area's holes (AdjMatch adj 2 == 0x10), the first with adj 8 > 0, else with
  two or more one picked by (rand() >> 2) % n); still none -> the area's GetAdjRegion(0) (vslot
  0x48; none: fail), a rect by (rand() >> 2) % n, x = rand2(l, r), y = rand2(t, b) (+0x70 /
  +0x74), MakeHoleHere (area vslot 0x84; NULL off dirt / grass / sand: DetachSprites(5, 0x29A)
  + fail).
  - 0.0 / 5.0: IsShelfHere0 -> walk to TargetACornerToAvoidSprite(g_Case); else go to 1.0 /
    6.0. 0.1 / 5.1: clear of the case and on the screen -> +0x3B80 = g_Case, ResetStack(0, 5), on.
    0.2 / 5.2 fail.
  - 1.0 walk to the hole (a28 0: +0x3D88 = 4, +0x3D75 = 0, LookForward; **crand(100) < 25** ->
    +0x3D74; +0x3D6C = 0x20, +0x3D64 = -0x60, +0x3D68 = 0x60). 1.2 +0x54 = **rand2(-0x40,
    0x40)**.
  - 2.0 dock: SetFudgerNow(+0x20C8, 100), +0x3CB8 = MapFromUBall(0x19), +0x3C88 = +0x54,
    BounceDockToSprite2(hole, -1), LookAtSprite1(hole). 2.3 more than 10 step ticks (+0x40) ->
    fail, else 2.0.
  - 3.0 PlayUAction4(0x112) (the dig; StateMetascript cue 10 = Dig(1) +3). 3.2 adj 8 < 100:
    **crand(100) < 10** -> +0x54 = **rand2(-0x40, 0x40)**, 2.0 (dock again); else 3.0.
  - 4.0 a28 1: DropSprite2(0x114, hole) (StateDropSprite cue 3: Sprite_Hole::MoveAlpoInside);
    a28 0: MyGet1AlpoByAdj(self, 0, hole, -1) -> PickUpSprite4(it, 0x115, hole, 0) (none: 7.0).
    4.2 -> 7.0.
  - 6.0 walk to the hole (goto 0x14). 7.0 dock with MapFromUBall(0x1A), +0x3C88 =
    NormalizeAngle(rotation + **rand2(-0x40, 0x40)**), +0x3C78 = 5. 8.0 PlayUAction4(0x113)
    (the fill; cue 11 = Dig(0) -6). 8.2 adj 8 > 0 -> 8.0. 9.0 HandleRewarded + success.
  - Tail: phase 1, a28 != 0, step < 0x10 and not AmIAttachedToSprite1(sp1) (dropped on the way)
    fails; phase 2 / 3 as usual.
- **7 BringToyInShame 0x004F1F00** (byte table 0x004F2094, dword table 0x004F2080). 0.0 walk to
  the cursor (+0x3D60 = +0x3E08, +0x3D74 = 1, +0x3D84 = 0x16, +0x3DBC = 0x70) and EyesSad
  (vslot 0x3C8). 1.0 goto 8, DropSprite2(0x4E, NULL). 2.0 PlayUAction4(0x1F4, 0, sp1, sp1, 1).
  3.0 HandleRewarded + success. Tail: phase 1 with sp1 in a container fails. No draws.

## StateMetascript cues 8 / 9 (0x004A07E6)

Cue 8: `+0x4B20->PlayFoleySound(2, -1)` (vslot 0x2AC) and, unless `+0x4B20->GetAdjValue(7)` is
0xC, `+0x4B20->SetUsed(this)` (vslot 0x278). Cue 9: `+0x4B20->PlayFoleySound(8, -1)`. The
decompiler reads adj 2 at cue 8; the disassembly pushes 7. `GoalMiscMixin.sprite_play_foley_sound`
runs a scene toy's own PlayFoleySound (toybeh `foley`, which may draw rand()); StateSwatting's
PlayFoleySound(1, -1) (goalexec) uses it too. Pets and mice play nothing
(0x0054C2B0, 0x00547540), any other sprite (cursor, point, prop) AlpoSprite's (sceneleft.md 4). Cues 6 / 0x12 still log `unported`.

## StateMetascript cues 10 / 11 (0x004A08A6..0x004A0A94)

Only when +0x4B30 (the hole) has adj 2 == 0x10. No dirt yet (+0x4AD0) -> +0x4AD0 = the area's
MakeDirtHere(GetDrawPoint()) (vslot 0x88: Grass / Sand / Dirt by the surface; InitDirt's
InitToyLnzAndScp reseeds the global RNG, **srand(0) + 151 draws**); the dirt and IsShelfHere0 ->
its +0x3B80 = g_Case, +0x3B90 = g_Case ? 0 : -1. Cue 10: hole Dig(1); angle =
NormalizeAngle(GetSpriteRotation1 + **rand2(-15, 15)**); the dirt DoDirtDigsAnimation(the ball
0x14's point, angle). Cue 11: Dig(0); **rand2(-5, 5)**; DoDirtFillAnimation(ball 0x1B). The
state's exit: the dirt SetShouldIBeDeleted(1) (vslot 0x6C) and +0x4AD0 cleared.

## Not ported (decoded)

- **0x6C WrestlePet**: only with two pets (every two-pet scene, not only the Back Yard); social,
  not a lone pet's: now in tools/goalsocial.py (goalsocial.md).

## PORT

- The dirt (a ballz sprite) is not drawn; its GetNumFramesRemainingInCurAction is a countdown of
  DIRT.scp's action lengths (22 / 13). Sprite_Hole::GetDropTest and the debug-window PostMessage
  are not modelled; GetNewSessionID is 0x7D0. StateDropSprite's MoveAlpoInside is real for holes
  only (other hosts log `Host vslot 0x14`). See tools/digsprites.py.
- StateMetascript cue 8 reads the toy's adj 7 through spritesearch's adj table (-1 for toys
  whose behaviour sets none).
- PlanNaughtyMakeAMess: an index past the port's toy list, or a toy that left the run, reads as
  NULL (the original's smart pointer empties when its sprite is destroyed).
- Self-test `mess-case-toys*`: the case's shelf is always empty in the port (petcase LoadToyz),
  so the test moves the Blue Dog Brush and the White Pillow into case slots 0 / 1 itself (bottom-
  centred in the slot rects, resting, off any ledge). Four of its six runs do not end in 2000
  ticks (MISC_NO_END: the cat's seeds 6 / 25, the dog's 6 / 7): the dock to a shelf toy is refused and
  tried again for ever, as in the original (OB-270).

## Self-test

`python tools/goalmisc.py [variant ...] [seed ...]` (prints OK; the evt harness's `misc` spec runs
the same 48 cases in both languages): snub, snub-cursor, prop,
prop-dog, naughty, naughty-dog, naughty-241 / -242 (the metascript's UAction forced), mess (no
case: fails at 0.0), mess-case / mess-case-dog (the case with its empty shelf: a28 0, no toy,
18.0 succeeds inside AddGoal), mess-case-toys / -dog (two toys put on the shelf: walk, dock and
swat them out, then push them about), shame (picks the toy up first), shame-held /
shame-held-dog (in the mouth already), bury (Back Yard: fetch the Stick, dig, drop it in, fill),
bury-held, bury-beach (sand), bury-room (Family Room: no adj region 0, Dig fails at once),
digup (a bury run first, then 0x17 on its hole). In a playscene (six toys or so, g_ShlGlobals+0x274 = 2)
a28 is always 0; a28 1 needs more than ten toys outside the case or the shell's other mode.
