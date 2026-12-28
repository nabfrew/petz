# Dead goals: pet behaviours the original has but never starts

Five goals in `Petz 4.exe` are registered in the goal table (SBehaviorRegistry 0x004B43D0) with
Execute code, and sometimes a plan, a state and animations, but **nothing ever starts them**.

- **The faithful port** leaves them off, as the original does. Their ids stay in petbrain's
  GOAL_NAMES with no execute.
- **The modern version** gets this file as a ready transcription: what each one does, step by step,
  and what it would take to switch it on.

Everything below is read from the disassembly (`tools/x86dis.py ADDR --func`), with
`tools/decomp.py` as a reading aid only. Nothing here has run: these paths were probably never
tested by PF.Magic either, so expect bugs when switching them on.

## How "dead" was established
- **No GoalToken with the goal's id is built anywhere.** All 113 exe call sites of the
  GoalToken constructor 0x004B7AF0 were checked, and so were the GoalToken imports of every game
  DLL (notes/goalsolo2.md).
- **Each Filter (vslot 4) is a stub returning 0,** so GenerateNewGoal never picks them on its
  own. Only an explicit `AddGoal` could start them, and none exists.
- **The plans, states and animations below are reached only from these goals.**
  - The decompile dump (`work/decomp/`) has no other `token+0x44 = 0x22` or `= 0x38`.
  - No other code plays UAction 0x18F (399).
  - A linear capstone sweep of the exe finds exactly one `call [reg+0x6B4]` (MountSprite1), at
    0x004FE419 in PlanMountSprite, the only way into StateMounter 0x45.
  - The same sweep over all 347 PE modules under `game/` (breed .cat / .dog, toys, areas, the
    Rez / Snd DLLs) finds none.

Token fields used below follow brain.md:
- GoalToken / PlanToken: +0x14 sp1, +0x24 sp2, +0x28 a28, +0x2C a2c, +0x34 status, +0x38 step,
  +0x3C counter / mode.
- The plan a goal asks for: +0x44 (plan id), with its arguments at +0x68 / +0x6C / +0x70.
- `+0x138` is "plan requested", `+0x139` the goal's "interruptible" byte.
- `crand(n)` = `(rand() >> 2) % n`, `rand2(a, b)` 0x0046C0E0, as in the rest of the port.

| id | goal | Execute | Filter | plan | state | verdict |
|---|---|---|---|---|---|---|
| 0x1B | ExploreOceanWaves | 0x004DA990 (3 bytes, `ret 8`) | 0x004DA980 → 0 | 0x1C PlanExploreOceanWaves 0x004F7620 (3 bytes, `ret 8`) | none | a name only |
| 0x20 | GoToOpenFullscreenArea | 0x004DC300 | 0x004DC2F0 → 0 | 0x22 PlanGoToOpenFullscreenArea 0x004F9390 | none of its own | complete, small; a leftover of the desktop / full-screen pet |
| 0x24 | GreetNewSpecies | 0x004DCF60 | 0x004DCF50 → 0 | 0x36 Metascript (ported) with UAction 0x18F | none of its own | complete; **the animation ships for cats and dogs and is never seen** |
| 0x3D | MountSprite | 0x004E18A0 | 0x004E1890 → 0 | 0x38 PlanMountSprite 0x004FE120 (2151 bytes) | 0x45 StateMounter 0x00496220 | complete, dog-only mounting; probably cut deliberately |
| 0x69 | VoiceBringSprite | 0x004EE300 | 0x004EE2F0 → 0 | 0x48 / 0x61 / 0x41 / 0x54 / 6 (all ported) | none of its own | complete fetch-on-command |

---

## 1. GreetNewSpecies (goal 0x24)

**What it is:** drop whatever is carried, then play one dedicated greeting animation. The name
and the timing point to a cat meeting a dog, or a dog a cat, for the first time. Petz 4 is the
first release where both share a playscene, and both CDs install into one game.

**GoalGreetNewSpecies::Execute 0x004DCF60**
- `+0x139 = 1`.
- status 0:
  - `DetachSprites(-1, 0x29A)` (vslot 0x3A4: drop everything);
  - `+0x138 = 1`;
  - plan 0x36 Metascript with a28 = **0x18F**, a2c = 1, a30 = 0.
- status 3 or 4 → 5. Other statuses: nothing.
- No draws.

**The animation:** UAction 0x18F (399) is `CAT.scp` action 1564 and `DOG.scp` action 1521.
- Each has 2 scripts and starts and ends in the species' neutral pose.
- No other UAction maps to these actions, and no code but this goal plays 0x18F.
- PlanMetascript (tools/petbrain.py `plan_metascript`, 0x004FDAD0) plays it with a2c = 1, the
  "with sp1 / sp2" flag.
- The goal never sets sp1, so the greeting is not aimed at the other pet.

**For the modern version:**
- Start it with `AddGoal(0x24, ...)` the first time a pet sees a pet of the other species,
  for example from the code that notices a new sprite, or from GreetPet's filter when
  `adj 1` (species) differs.
- Optionally set sp1 = the other pet and give a28 / a2c to Metascript so the pet faces it.
- Nothing else is missing.

## 2. VoiceBringSprite (goal 0x69)

**What it is:** "fetch it", spoken. The pet may ignore the command, depending on its trait 10
and a roll. Otherwise it gets the toy out of a container if needed, picks it up (or snags it off
the cursor) and brings it. voice.md ("Not reached by voice") covers the voice side: no voice
phrase or menu creates it. The live "come here" and toy commands use other goals.

**GoalVoiceBringSprite::Execute 0x004EE300** (RTTI vslot +4; sp1 = the toy, mode = +0x3C)
- `+0x139 = 0`: the goal cannot be interrupted, unlike most.
- **status 4** (the plan failed) → 5.
- **status 3** (the plan succeeded):
  - mode ≥ 3 → 5;
  - otherwise the active goal's token status = 0 (GoalManager vslot 0xC, then `+0x34 = 0`) and
    GoalManager vslot 0x14, so the goal runs again from status 0.
- **status 0:**
  1. sp1 in a *strong* container (vslot 0x360 IsSpriteInStrongContainer1) and mode > 0 → 5:
     give up.
  2. Pick the mode:
     - **mode == 0**, the first time:
       - `obey = MapTraitToRange(10, 10, 0x3C)` (trait 10 mapped onto 10..60);
       - **draw** `crand(100)`;
       - if it is < obey: **draw** `rand2(5, 10)` and `DetachSprites(that, 0x29A)`, mode = 1;
       - else mode stays 0.
     - **mode != 0:**
       - sp1 in a container (vslot 0x35C) → mode = 1;
       - else mode = 3 if the pet carries sp1 (`+0x330C == sp1`), otherwise 2.
  3. Switch on the mode:
     - **0, it ignores you:**
       - **draw** `rand2(5, 10)`, `DetachSprites(that, 0x29A)`;
       - plan 0x48 ReactToSound with a28 = UAction **0x192**, a2c = the goal's a2c.
       - The plan succeeds (status 3), mode 0 < 3, so the goal restarts and rolls again: a pet
         that ignores you keeps reacting and re-rolling until it obeys or a plan fails.
     - **1:** `LookAtSprite1(sp1)` (vslot 0x6AC), then plan 0x61 SwatSprite, to knock the toy
       out of its container.
     - **2:** plan 0x54 SnagHangFromSprite if `CanISnagHang` (vslot 0x3A0) and sp1 is held by
       the cursor (vslot 0x334) and `g_ShlGlobals+0x30`; else plan 0x41 PickUpSprite. a28 =
       a2c = 0.
     - **3:** plan 6 BringSpriteToSprite.

**Draws, in order:**
- `crand(100)` on every status-0 pass with mode 0;
- `rand2(5, 10)` when it obeys;
- `rand2(5, 10)` again in case 0 (ignored).

**Probable bug, never exercised:** obeying sets mode 1, so the first plan after "yes" is
SwatSprite (case 1), even when the toy is not in a container. The mode is only recomputed from
the toy's place on the restart after that plan. A faithful run swats the toy once before picking
it up. The modern version may want `mode = 2` there.

**The animation:** UAction 0x192 (402) is `CAT.scp` action 1666 and `DOG.scp` action 1613
(4 scripts each). It is also used by 0x004EE3F0, the shared "heard a sound" path, so it is
not exclusive to this goal.

**What the goal never sets:** sp2, BringSpriteToSprite's destination. A caller would pass the
cursor, the user's spot, or the case as the goal's sp2. The modern version's voice engine
(voice.md §1, the engine interface) would call `AddGoal(0x69, sp1 = the toy named or nearest,
sp2 = the cursor)` on a "fetch" phrase.

## 3. MountSprite (goal 0x3D, plan 0x38, state 0x45)

**What it is:** **a dog climbing onto something.**
- **The target** is a toy whose adj 8 is ≥ 100 (a "mountable" toy), the pet case, or another
  pet.
- **Pet on pet:** one pet takes the mounter role, the other the mountee, which is the reason
  the goal checks the partner's goal.
- **Dog-only:** the mounter's animation, UAction 0x174, exists only for dogs. CatSprite's
  UAction table maps it to -1, so a cat cannot be the mounter, but a cat can be mounted.
  The mountee animations 0x175 / 0x176 exist for both species; 0x177 and 0x178 are dog-only.
- **A render** (`python tools/petsprite.py Back_Yard res/Dogz/Bulldog/LNZ/BD.lnz --action 335
  --ticks 50 --png 8 20 35`) shows the Bulldog rearing onto its hind legs with its front paws
  forward and head down: a mounting pose.
- **Most likely cut** deliberately for an all-ages pet game. The code is complete.

| UAction | role | CAT.scp | DOG.scp |
|---|---|---|---|
| 0x174 | mounter, while attached (StateMounter enter) | -1 (none) | 335 |
| 0x175 | mountee, being approached (BeContactedBySprite4) | 1320 | 1256 |
| 0x176 | mountee's reaction (default) | 1321 | 1254 |
| 0x177 | mountee's reaction, dog only, trait 3 roll | -1 | 1327 |
| 0x178 | mounting a toy / the case | -1 | 1337 |

### GoalMountSprite::Execute 0x004E18A0
- `+0x139 = 1`.
- status 3 or 4 → 5.
- **status 0:**
  - `+0x138 = 1`; plan 0x38.
  - If the goal's sp2 (+0x24) is not g_EmptySprite: the plan's sp1 (+0x14) and the plan
    token's sp at +0x54 are both set to it (XDLink reattach). So **sp2 is the target**.
  - **Role swap:** if the target is a pet (vslot 0x270 IsThisAPet) whose active goal is also
    0x3D with the same a28, then `a28 = (a28 == 0)`. The two pets end up in opposite roles.
  - Plan a28 (+0x68) = the goal's a28. **a28 != 0 = mounter, 0 = mountee.**

### PlanMountSprite::Execute 0x004FE120
**Start (status 0 → 1):**
- If sp1 is not a pet:
  - sp1's adj 8 < 100 → fail;
  - else go to step 0x14 (a toy or the case).
- If sp1 is a pet and a28 == 0 → step 0x28 (the mountee).
- Otherwise, step 0 (the mounter).

**Mounter (pet target), steps 0..0xC:**
- **0:**
  - counter +0x58 = 0, +0x50 = the step clock;
  - `sp1.PushEvent(0x19, g_EmptySprite, self)` (vslot 0x77C: the target is told);
  - ResetLocomoteVariables0;
  - `+0x3D74` = **draw** `crand(100) < 50` only when the step clock +0x3C is 0, else 0;
  - `+0x3D6C = 0x20`, `+0x3DB0 = -(+0x3E08)`;
  - LocomoteToSprite1(sp1).
- **1:** < 11 ticks since step 0 → keep going; else fail.
- **4:** WaitAndWatchSprite3(sp1, 1, 0).
- **5:**
  - sp1's state 0x47 (Contactee) → step 8;
  - sp1's state 0x45 (it is mounting someone) or counter > 3 → fail.
- **6:** counter++ → step 4.
- **8:**
  - `+0x4C = 0`, ResetDockingVariables0, `+0x3C88 = 0`;
  - BounceContactDockToSprite2(sp1, 0x47) (vslot 0x63C).
- **10:** `+0x49A4 = 1` → step 0xC.
- **0xB:** counter++; < 3 → step 0, else fail.
- **0xC:**
  - `+0x4C = 0`;
  - if `+0x49A4`: **MountSprite1(sp1)** (vslot 0x6B4 0x0048F240: target +0x4B20 = sp1,
    ResetStack(0, 5), NewState(0x45));
  - else step 0x10.
- **0xF:** → step 0x10.
- **0x10, 0x20, 0x30:** HandleRewarded(the active goal's sp1, g_EmptySprite, 1, 0)
  (vslot 0x8A4), plan success.

**Mountee (a28 = 0), steps 0x28..0x2C:**
- **0x28:** `BeContactedBySprite4(sp1, 0x38, 0x175, 1)` (vslot 0x628 0x0048E020: +0x4B20 = sp1,
  +0x3C94 = 0x38, +0x4B34 = UAction 0x175, ResetStack(0, 5), NewState(0x47) StateContactee,
  ported in tools/goalface.py).
- **0x29:** wait until sp1 is in state 0x45 and sp1's `+0x4B7C` (the mounter's "cued" flag) is
  1, then ResetStack(1, 5) and go to step 0x2C.
- **0x2A:** → step 0x30.
- **0x2C, the reaction:**
  - `t = MapTraitToRange(3, 100, 0)`; **draw** `crand(100)`;
  - if it is < t and self's adj 1 == 1 (a dog): UAction **0x177**, else **0x176**;
  - `PlayUAction4(that, 0, sp1, sp2, 1)` (vslot 0x6CC), then LookAtSprite1(sp1).

**Toy or case target, steps 0x14..0x1C:**
- **0x14:**
  - The plan's rect +0xA0..+0xAC = sp1's draw rect grown by 15 on each side.
  - Take sp1's location (x, y) and draw rect (l, t, r, b).
  - Pick the x of the point to walk to:
    - on a shelf (vslot 0x354 IsShelfHere0) with sp1 = g_Case and `r - l > 200`: **draw**
      `rand2(-100, 100)`, x = location x + that - 10 (somewhere along the wide case);
    - otherwise x = location x - 10.
  - The pet's own target-point sprite `+0x4AF0` is moved to (x, b) with its vslot 0x38
    (SetLocation): the foot of the target.
  - ResetLocomoteVariables0, `+0x3D64 = 0x40`, `+0x3D68 = -0x40`.
  - `+0x3D74` = **draw** `crand(100) < 50`.
  - +0x3DDC link = sp1, `+0x3D6C = 0x40`, LocomoteToSprite1(`+0x4AF0`).
- **0x18:**
  - If GetOtherSuitablePet (vslot 0x428) finds a pet whose active goal's plan is this plan,
    go to step 0x20 (someone else is on it).
  - Else:
    - +0x3B80 link = sp1, +0x3B90 = 3 (or -1 if sp1 is NULL);
    - ResetDockingVariables0, `+0x3CB8 = MapFromUBall(6)`, `+0x3C88 = 0x80`, `+0x3C78 = 10`;
    - BounceDockToSprite2(`+0x4AF0`, -1) (vslot 0x640).
- **0x1B:** plan step clock +0x40 < 11 → step 0x18, else fail.
- **0x1C:** PlayUAction4(**0x178**, 1, sp1, sp2, 1).

**Every tick, after the step** (step mod 4, as in the other plans):
- **Step mod 4 == 1:**
  - **sp1 is a pet:** if it is in a container (0x35C), held by the cursor (0x334), or its
    `+0x3E10` is set → fail.
  - **sp1 is not a pet:** if it is the case or not in a container, and its draw rect has left
    the +0xA0 rect → ResetStack(0, 5) and fail.
- **Step mod 4 == 2:** status 5 and GoalManager vslot 0x50: the step is done.
- **Step mod 4 == 3:** fail.

### StateMounter::Execute 0x00496220 (state 0x45)
- **Enter:** `+0x4B78 = 0`, `+0x4B7C = 0`, PushUAction(**0x174**) (vslot 0x8B4).
- **Exit:**
  - `+0x49A4 = 0`;
  - DetachSprites(-1, 0x29A);
  - StopAnySocialDiversion (vslot 0x5E4).
- **Tick:** while PopScript (vslot 0x484) has nothing new:
  - tick 1 (`+0x4B78 == 1`): AttachSprite(the target, MapFromUBall(0x14, 0, b, 0, 1, 0))
    (vslot 0x398), with b = 3 if the target's adj 1 == 0 (a cat), else 0x31 (a dog). The mounter
    attaches itself to the target's body ball.
  - tick 2: store the target's location in +0x49A8 / +0x49AC.
  - From tick 2 on: if the target has moved more than 15 from there (ArePointsTooFarApart, vslot
    0x3DC) → ResetStack(1, 5), state done with 4 (the target walked off).
  - `+0x4B78++`.
  - `IsCued(0)` → `+0x4B7C = 1`; the mountee reacts on this, step 0x29.
  - When the script ends (bStack_8 & 1): DetachSprites(-1, 0x29A), state done with 3.
- **Draws:** none (the script engine's own aside).

### Switching it on (modern version)
- **Port:**
  - StateMounter (it needs AttachSprite onto a pet ball, which born.py's carried-baby work
    also needs);
  - PlanMountSprite's three branches;
  - this goal.
- **Choose a trigger:**
  - nothing in the original starts the goal;
  - an `AddGoal(0x3D, sp2 = target, a28 = 1)` from a dominance or play moment between two dogs,
    or on a mountable toy (adj 8 ≥ 100: none of the ported toys is known to set it; check
    `tools/toyadj.py`).
- **Content:** whether to keep this behaviour at all is a design decision for the modern version.

## 4. GoToOpenFullscreenArea (goal 0x20, plan 0x22)

**What it is:** walk to a point (a28, a2c) given by the caller, then either watch the cursor or,
if the pet is in a good mood, do a "look at me" animation at the user. The name ties it to the
desktop / full-screen pet modes, where the caller would pick an open spot on the screen. The
CD-ROM playscenes never call it.

**GoalGoToOpenFullscreenArea::Execute 0x004DC300**
- `+0x139 = 1`.
- status 0: plan 0x22 with a28 / a2c = the goal's a28 / a2c. Note `+0x138` is not set,
  unlike the others.
- status 3 or 4 → 5.

**PlanGoToOpenFullscreenArea::Execute 0x004F9390**
- **status 0 → 1.**
- **Step 0:**
  - ResetLocomoteVariables0, `+0x3D64 = -0x40`, `+0x3D68 = 0x40`, `+0x3D76 = 1`;
  - LocomoteToPoint2(a28, a2c) (vslot 0x6A0).
- **Step 4:**
  - If emotion 6 < 51 and emotion 1 > 49 (vslot 0x2EC GetOverallEmotionValue) and **draw**
    `crand(100) < 25`:
    - PlayUAction4(**0x1F9**, 0, sp1, sp2, 1);
    - LookAtUser (vslot 0x3B4), EyesNormal (vslot 0x3BC).
  - Else WaitAndWatchSprite3(g_CursorSprite, 1, 0).
  - The emotions are only read when the earlier test passes, so the draw happens only then.
- **Step 8:** HandleRewarded(the active goal's sp1, g_EmptySprite, 1, 0), plan success.
- **Step mod 4 == 2** → status 5 and GoalManager vslot 0x50; **== 3** → fail.

UAction 0x1F9 is the shared "look at the user" action; Lonely, GivingGifts and others use it
too (tools/goalsolo2.py).

**For the modern version:** a cheap "come to this spot" goal, for example "go to where I click",
or making room when the window resizes. It needs nothing that isn't ported.

## 5. ExploreOceanWaves (goal 0x1B, plan 0x1C)

**What it is:** nothing but a name. GoalExploreOceanWaves::Execute 0x004DA990 and
PlanExploreOceanWaves::Execute 0x004F7620 are both `ret 8`, and the Filter returns 0. Petz 4
has the Beach and South Seas Island playscenes, so this was presumably planned for them and
never written.

**For the modern version:** an idea only. A pet at the Beach chasing the surf line, using
existing pieces (GoToSprite / StalkAttackSprite toward a moving point, the wet / splash sounds).

---

## 6. The Area DLLs' snowscene_watchSnowman and backyard_distantDogBarking

Registered by Snow Scene.env and Back Yard.env (tools/areagoals.py).  The first is never picked: its Filter
0x100048F0 needs adjective 2 of the toy to be 0x2E and 0x2F at once (OB-490); its Execute 0x10004B30 would send
the pet to the snowman (GoToSprite), then look at it and half the time play UAction 0x1CD.  The second is picked
by dogs, but its Execute 0x10001520 loads `_dog_backyard.scp`, which no library on the CDs has: status 5 at once
(OB-491).

## Checks
- **Dead:** no GoalToken with ids 0x1B / 0x20 / 0x24 / 0x3D / 0x69 is built in the exe or any
  game DLL (notes/goalsolo2.md, "Reach").
- **Plans 0x22 and 0x38:** each is requested only by its goal (decompile dump: no other
  `+0x44 = 0x22` / `0x38`).
- **UAction 0x18F:** played only by GreetNewSpecies.
- **UActions 0x174..0x178:** used only by StateMounter (0x174) and PlanMountSprite
  (0x175..0x178).
- **Vslot 0x6B4 MountSprite1:** a linear sweep of the exe (`call/jmp [reg + 0x6B4]`) finds
  only 0x004FE419, in PlanMountSprite. That function is the only `NewState(0x45)`.
- **Game DLLs:** the same sweep over the 347 PE modules under `game/` finds no `[reg + 0x6B4]`
  call. The sweep does see DLL virtual calls: Bulldog.dog has 11, for example vslot 0x96C.
- **Animations:** every UAction listed resolves through the cat / dog tables 0x0051A470
  (`petbrain.uaction_tables`) to an action present in `res/Catz_4_Rez/SCP/CAT.scp` /
  `res/Dogz_4_Rez/SCP/DOG.scp`, except the -1 entries noted.
