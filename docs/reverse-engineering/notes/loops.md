# Two pets that never stop: the sniffing dog, the nursing Bulldog

Checks: `python tools/emu_tests.py walkend hopturn goaltail` (../emulation.md): the original's code against
both twins.

## 1. The dog that circles its target: the original (OB-320)

- Self-test `goalexec.py sniff`, seeds 1..16: 1, 2 and 7 do not end (nor in 12000 ticks). All three are in PlanSniffSprite
  0x00506720 **step 2.1**; the other 13 never enter step 2. The walk to the toy itself (step 0) always ends.
  Step 1.2 (0x0050686D) draws: < 80 -> step 3 (done), else step 2. "3 seeds of 16" is that one in five.
- Step 2.0 sets +0x3D7C = -1 (0x005068C1). A walk arrives only with +0x3D7C >= the target's speed (fild / fcompp
  0x004C31AB, bl tested at 0x004C33E0 before the only SetPlanStepStatus(3), 0x004C33F4); GetSpeed 0x00520CC0 is
  never negative. So neither distance, heading, turn rate nor the ball used matters: the condition that never
  becomes true is the speed test. Gait 8 at aim rate 100 is only what circling looks like. (goalexec.md §7)
- The plan's timer (ticks/14 >= 15, 0x00506902) is in phase 2, which needs an arrival. PlanMarkTerritory walks with -1
  too, but tests its timer in phase 1.
- Emulated: the original's step 2.0 on a fake pet, then StatePerformLocomote on top of the toy, facing it, 300 gaits
  at speeds 0, 1 and 20: always the next gait. Step 2.1 at any age: nothing.
- What ends it: the toy put into a container or held (tail 0x005067E0), a target below the horizon (state 8,
  step status 4), or another goal taking slot 0. The self-test's goal has priority 100, so nothing displaces it;
  in play the filter gives 0x4B, which the next 0x4B goal demotes (free runs: 41..663 ticks).

## 2. The Bulldog that stops nursing for good: the port (fixed)

- `born.py nurse-dogs 1`, mother: 2.0 BounceToRotation1(-20) from rotation 127, a turn of +109. The rotation fudger
  goes 127 -122 -109 -91 -71 -51 -40 -23 -14 -13 -19, then the hop's aimed frames are over: -19, not -20, step status 4.
  Phase 3: PlanFailure, goal status 4, t100. Up to here the original does the same: InternalUpdate 0x004448E0
  run on the fudger's bytes at each of those ticks gives the same bytes (**OB-321**).
- Then the port left the goal at status 4 for ever. GoalNurse::Execute's tail 0x004E2E71 is `cmp eax, 2 / jle ret /
  cmp eax, 4 / jg ret / status = 5`: 3 **and 4** -> 5. It had been read as "2 or 4: nothing, else 5". The same in
  GoalMothering 0x004E1443 and GoalMotheringGroom 0x004E17C3. Fixed in born.py / born.js; seeds 1..8 end.
  The baby, in 8.1, sees that the mother's plan is another one and fails too.
- `goaltail` runs every ported Goal::Execute at status 1..5 and mode 0..5: no other goal had this.
  It leaves out cases that call a pet method (470 of 3000; the goals are listed in its note).

## 3. Turns a hop cannot finish (OB-321)

StateBounceToRotation 0x00498650 compares +0x31F8 with +0x3CD4 for equality at the script's end (0x00498739).
UAction 0x45 of a dog is DOG.scp action 288; between enableFudgeAim(0) and disableFudgeAim(0) script 0 has frames 2016..2025
(10), script 1 has 8181..8187 (7), script 2 has 12958..12972 (15). At rate 2000 the fudger overshoots, so with 10 frames the turns of 103..109 and
123..128 units (of 256) are not finished; with 7 frames 59..69, 83..92 and most above 93; with 15 only 127 and 128. The cats'
hop was not counted.
