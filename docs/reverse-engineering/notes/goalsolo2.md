# The goals that still ended at once (tools/goalsolo2.py, faithful/goalsolo2.js)

After every merge (petbrain + goalexec .. goalmore) these GOAL_NAMES had no Execute
(`goal_unported_execute`: 'goal.unported', status 5).  CarryPet, SwitchSprite, DefendToy,
TugOnSprite, FierceInfant, PutToBed, SuckleSprite and GroomCapturedSprite are another slice's and
not listed.  VAs: Execute / Filter (../brain.md §3.6); "explicit" = the Filter returns 0, only
an AddGoal reaches the goal.  Who adds the explicit ones: the GoalToken(int, ...) 0x004B7AF0 call
sites of the exe (113, the last push = the goal id) and the GoalToken imports of every game DLL
(only Flowers.toy uses one, the default ctor 0x004B7980).

| id | goal | Execute | Filter | who adds it | status |
|---|---|---|---|---|---|
| 0x00 | ActNeglected | 0x004D3FB0 | 0x004D3FA0 (0) | GenerateNewGoal +0x428 (the neglect block), Personality::LearnAboutSprite +0x7F | **ported** + plan 0 0x004F0300 |
| 0x0C | CatNap | 0x004D6780 | 0x004D6440 | Filter (context MCI) | **ported** + plan 0x0D 0x004F38D0 (mode 1's basket: InBasket3) |
| 0x11 | ClimbWall | 0x004D8CA0 | 0x004D8980 | Filter: Area_Playpen::GetHasClimbableWalls 0x0052B3D0 | PORT-dropped: the desktop playpen only |
| 0x12 | Clothed | 0x004D8DA0 | 0x004D8D90 (0) | EventClothed 0x0049D3A0 (id 0xF) | **ported** + EventClothed |
| 0x13 | ComfortPet | 0x004D91C0 | 0x004D90B0 (MCI) | Filter (event 0x1F from PlanComfortPet) | **ported** + plan 0x13 0x004F5210 |
| 0x15 | DefendMe | 0x004D94B0 | 0x004D94A0 (0) | HandleEvents +0x407 (newborn, event 0x13 from a pet, pc(20)) | **ported** + plan 0x14 0x004F55D0 |
| 0x1B | ExploreOceanWaves | 0x004DA990 | 0x004DA980 (0) | nobody | dead code (plan 0x1C 0x004F7620 is empty) |
| 0x20 | GoToOpenFullscreenArea | 0x004DC300 | 0x004DC2F0 (0) | nobody | dead code |
| 0x24 | GreetNewSpecies | 0x004DCF60 | 0x004DCF50 (0) | nobody | dead code |
| 0x2A | HoardSprites | 0x004DE210 | 0x004DDF90 | Filter | **ported** + GetHoardingSprite 0x0051CE70, plans 0x28 0x004FA400 / 0x25 GuardSprites 0x004F9C70 |
| 0x2B | HostPassThrough | 0x004DE4D0 | 0x004DE4C0 (0) | the travel scenes | ported in tools/hostchar.py (merged when a host character is made) |
| 0x2E | InBasket | 0x004DF110 | 0x004DED00 | StateDroppedInBasket +0x3FD, ForcePetInBasket +0xD6, EventCursor 0x33 | **ported** + plan 0x29 0x004FA5B0, InBasket3 0x0048E9D0; TBD: states 0x27..0x2A (no basket toy) |
| 0x31 | JumpThroughHoop | 0x004DFC90 | 0x004DF860 | Filter (a hoop held by the cursor) | **ported** + plan 0x2C 0x004FB5D0; the Gold / Silver Hoop (tools/toybeh/_sprite_hoop.py, adj 2 == 0x28) |
| 0x33 | Lonely | 0x004DFF50 | 0x004DFF40 (0) | EventCursor 0x31 (the wiggled cursor, goalevent) | **ported** + plan 0x2F 0x004FBC50 |
| 0x37 | LureMouse | 0x004E09A0 | 0x004E0480 | Filter (mice) | ported, OB-391 |
| 0x3A | Metascript | 0x004E1100 | 0x004E10F0 (0) | EventBackgroundChange, EventClothed, StatePerformLocomote +0x1B1D, PlanDefendMe | **ported** (plan 0x36 was) |
| 0x3D | MountSprite | 0x004E18A0 | 0x004E1890 (0) | nobody | dead code |
| 0x4A | PushWithNose | 0x004E4F30 | 0x004E4A70 | Filter, StateGimmeSpace +0x2D2 | **ported** (plan 0x46 was) |
| 0x4E | RideOnSprite | 0x004E62B0 | 0x004E5CF0 | Filter (adj 0x23 == 100 toys) | **ported** + plan 0x49 0x00502E10, state 0x1C JumpOnAndRideSprite 0x00499300 |
| 0x59 | SleepWalk | 0x004E96C0 | 0x004E96B0 (0) | GoalSleep +0x16C (dog, trait 1 >= 70, crand(100) < 30) | **ported** (+ GetCloseToy, PlanDropZone) |
| 0x5E | SpraySprite | 0x004EADE0 | 0x004EA840 | Filter (the spray bottle, adj 2 0x1B) | **ported** + plan 0x5A 0x00507540 |
| 0x5F | SSBringProp | 0x004EAF80 | 0x004EAF70 (0) | GenerateNewGoal +0xD0 (g_ShlGlobals+0x2B) | PORT-dropped: screen saver |
| 0x60 | SSIdle | 0x004EB150 | 0x004EB140 (0) | InitPetSprite 0x0054E348 (g_ShlGlobals+0x2B) | PORT-dropped: screen saver |
| 0x66 | TossSpriteWithPet | 0x004ED3F0 | 0x004ECE50 | Filter | **ported** + plan 0x63 0x00509CC0, states 0x4F Tosser / 0x50 Tossee / 0x51 TosseeCatch |
| 0x69 | VoiceBringSprite | 0x004EE300 | 0x004EE2F0 (0) | nobody (../voice.md) | dead code: confirmed, no GoalToken(0x69) in the exe or any DLL |
| 0x6B | WatchObject | 0x004EEFF0 | 0x004EE910 | Filter (adj 2 0x15 sprites: picture frames) | **ported** (plans 0x23 / 0x36 were) |

A goal is only ported here with its whole plan / state chain: an unported plan stalls the goal
('plan.unported' each tick) where an unported goal ends at once.

## Reach
Free surveys (tools in the scratchpad: 3000 ticks, seeds 1..3; one pet: Calico / Tabby / Bulldog /
Poodle in Family Room / Back Yard / Kitchen / Beach = 48 runs; two pets 27; lovers 18) reach none
of these goals before or after: they need an event (clothes, the wiggled cursor, a newborn), a
toy the scenes do not have (picture frames, the spray bottle held), the neglect clock or the
sleeping dog's trait.  They are exercised by the self-test variants and the harness specs.

## Notes on the code
- GoalClothed's crand(100) is only drawn when trait 6 < 10 (the `||` short cut).
- GoalSleepWalk mode 1's loop counts +0x134 to 10 over the whole goal (not reset): after nine
  empty GetCloseToy calls the goal never looks for a toy again.  Every GetCloseToy draws one
  percentChance(90) per toy in reach.
- GoalWatchObject's status 0 in a mode >= 2 falls into the status-3 code (-> 5).  Status 3 resets
  the GoalManager's slot 0 (+0x14 read directly), not the active goal.
- PlanDefendMe reads the mother's GetActiveGoal without testing that she was found
  (g_PetSpriteList scan on +0x3698 == +0x4906): the original reads through NULL for an orphan
  newborn.  PORT: a `defendMe.noMother` event and PlanFailure.
- PlanComfortPet: the adult's plan fails as soon as the young pet is not in PlanComfortPet itself
  (sp2's active GoalToken +0x44), except at steps 10.0..10.3; the young pet pushes event 0x1F to
  the adult (whose MCI may pick ComfortPet) and fails at step 12 unless it did.
- AmIAnAdultToYou 0x0051C930 needs biorhythm 8 >= 50: the port's adult cats start at 30, so a
  ComfortPet needs an older pet (the self-test sets 80, test only).
- PlanActNeglected's banner is BannerAble::s_BEvent copied from g_BannerSprite+0x3650 + k * 0x240
  (k = PickFrom2(0x10, 0x11)).  PORT: a `banner BEvent k` event (banners not modelled).
- EventBackgroundChange: HandleOnLedge 0x0049CB60 is true for 5 s after the pet's creation (+0x3ED0
  = time(NULL) in the ctor), so an early 0x3B does nothing but drop the goals.  No pusher of event
  0x3B was found in the exe or the DLLs (PushEventToAllPetz call sites, `push 0x3B` before a vslot
  0x77C call): TBD.
- PlanDropZone 0x004F6370 is registered here too (setdefault): tools/hostchar.py merges itself only
  when a host character is made, and SleepWalk mode 2 uses the plan in any scene.
- GetCloseToy 0x0051D920 is a module function (get_close_toy / getCloseToy) used by SleepWalk;
  tools/goalfilters.py's FilterMixin.get_close_toy stand-in (None; FierceInfant's Filter) is left
  alone (another slice's goal): switching it to this one is a one-line change there.
- Harness seeds: Back Yard runs give the same draws for seeds 1, 2, 3 (the area's set-up reseeds);
  the self-tests use Family Room / Kitchen where the seed matters.

## The second batch (CatNap, InBasket, RideOnSprite, JumpThroughHoop, HoardSprites, TossSpriteWithPet)
rand() draws (every one, `crand` = (rand() >> 2) % n):
- GoalCatNap status 3 (only once a sprite was found): crand(100) >= 0x5A, < 0x2D, < 10, < 10 by
  mode (the table 0x004D7714).  PlanCatNap step 0.0: +0x3D74 = crand(100) < 10.
- GoalInBasket, PlanInBasket, GoalJumpThroughHoop, GoalHoardSprites status 0, PlanHoardSprites,
  GoalTossSpriteWithPet, PlanTossSpriteWithPet, StateTosser, StateTossee: none of their own
  (the GetBallPointAfterSimulation they call runs scripts: their draws are the VM's).
- GoalRideOnSprite status 4: crand(100) < 50.  PlanRideOnSprite 1.3: crand(100) < 50 when
  +0x58 >= 2.  StateJumpOnAndRideSprite: as its docstring.
- PlanJumpThroughHoop 1.0: rand2(-10, 10) (+-0x40 by the side); 1.1: crand(100) >= 0x46 when
  +0x58 <= 2.
- GetHoardingSprite: percentChance(0x32) only with the shelf here; one pick crand(n) from the
  case list, else one from the area list (none when empty).
- GoalHoardSprites status 3: crand(100) >= 0x5A only in mode >= 4; mode 3 -> crand(100) < 0x19
  only for a cat (adj 1 == 0: GuardSprites next, else back to a pick).
- PlanGuardSprites 1.2: crand(100) < 50.
- StateTosseeCatch at the script end: crand(100) < 15 -> SetPlanStepStatus(3) (the game ends),
  else NewState(0x4F): the catcher throws it back (the pets swap until then).
Notes:
- InBasket's states 0x27 JumpIntoBasket .. 0x2A JumpOutOfBasket (StateJumpIntoBasket 0x00492FC0
  etc.) are not transcribed: the port has no basket (the Wicker Basket is a closet stand-in
  without adj 2 == 2), so CatNap mode 1 never finds one and the pet only reaches InBasket
  through the self-test (it then stays in 0x27: 'state.unported').
- JumpThroughHoop needs IsSpriteBeingHeldByCursor1 on a hoop (Filter: adj 2 == 0x28): the Silver
  Hoop (Toy Closet) and Gold Hoop (Gypsy Circus) are ported (Sprite_Hoop, toys slice E2; the stools,
  Sprite_Stol, also have adj 2 == 0x28 and are still stand-ins).  Self-tests: jump-through-hoop (the
  cursor sprite itself as sp1, test only) and jump-through-hoop-held (the Silver Hoop picked up by
  the cursor: PlanJumpThroughHoop runs to its end, one own draw).
- GetHoardingSprite's haul-to point is +0x4908 / +0x490C (GetHaulToPoint at SwitchToNewEnvironment
  / InitPetSprite).  PORT: (0, 0) when the port never set it (the ctor's zero fill).
- PlanTossSpriteWithPet 4.1 / the tail read the partner's active GoalToken directly (+0x78 its
  plan step, +0x44 its plan id): the thrower waits until the catcher is at 13.0.
- GoalTossSpriteWithPet: a28 = 0 (the Filter's answer to the partner's event 0x1D) is the
  catcher: plan 0x63 from step 10.0.

## Validation
- `python tools/goalsolo2.py`: 17 variants x 2 seeds (sleep-walk-toy: seeds 1, 4) OK.
- Python / JS tick for tick (scratchpad harness lg_py8 / lg_js8, fudgers on, on a HEAD snapshot +
  these files): spec_solo2 (38 goal cases) and spec_solo2ev (10 free runs with events 0xF / 0x10 /
  0x3B injected) ALL MATCH.
- Second batch: `python tools/goalsolo2.py` 26 variants x 2 seeds OK (new: cat-nap,
  cat-nap-doll, in-basket, ride-on-sprite, ride-on-sprite-moving, jump-through-hoop,
  hoard-sprites, hoard-sprites-cat, toss-sprite-with-pet: the two Bulldogs throw the Bone back
  and forth, states 0x4F / 0x50 / 0x51, until a TosseeCatch draw ends it).  spec_solo3 (22 goal
  cases) ALL MATCH; the 30 older specs ALL MATCH again on HEAD + these files + the Tug Toy.  The
  free survey (27 two-pet runs) is unchanged: none of these goals is reached there.
