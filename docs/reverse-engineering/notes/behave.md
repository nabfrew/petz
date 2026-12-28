# Behaviour that was only logged

Code: `tools/` = `faithful/` (locomote, goalexec, pethand, goalmore, goalsolo, petbrain, personality,
classids, caseshelf, petcase, spritesearch); emulation `tools/emu_behave.py`; labels
`labels.csv`; bugs OB-220..OB-223.

## Walking (locomote)
- The case in the way: PerformLocomote's second test 0x004C4076 reads ball 10 raw (OB-220).
- BumpAnyToys: the bumped toy gets its angle, speed and "used" flag; the case counts through
  GetIsBehind. CheckForBlendAlign's dry run walks a saved copy of the pet's environment.
- The shelf knock: a pet that walks into the case may knock a toy off its shelf.
- SpurtFromShelf 0x00523B30 (a toy with no free slot, 0x0055D9CA; goalexec's fetch from the shelf):
  speed 0x1E, a random angle (OB-221).
- A catnipped pet: 0x004C355A calls HandleCatnipped(1); its foley (vslot 0x2AC) is a pet's empty
  PlayFoleySound 0x0054C2B0.

## What a pet knows (personality, classids)
- DoIKnowOfSprite 0x004CD690 looks the sprite up in the AssociationMatrix: a pet by GUID, any other
  by its class id (+0x3696, RCDATA 1003's LoadInfo id: toys from 10000, clothes from 15000, the
  cursor 0x64, the case 0xC9, a mouse 0x12C, dirt 0xCB, a hole 0xCF). Two toys of one class share it.
- An unknown toy: a goal on it is refused, and it raises event 0x16 -> PlanInvestigateSprite ->
  LearnAboutSprite. So a new pet first goes and looks at each toy.
- ForgetAboutSprite 0x004CD050 -> DeleteSpriteKey 0x004CF360 (OB-223).
- The self-tests' pets are given their toys with `know_run_toys` (test setup).

## Let go, dropped, reset (pethand, petcase)
- ResetPet 0x0051B5F0; BumpNearbyToys 0x0051D750; a pillow under a dropped pet.
- StateDropped 0x004A524D: a host character let go at the pet door leaves: GetAnyOffEdgePoint (one
  draw), all goals deleted, its toy dropped, GoToSprite(target point, prio 0x63).

## Presents (goalmore)
- The gift list keeps its slots; 13.2 is the receiver's and reads the gift just given (OB-222 withdrawn).

## Toys a pet makes
- The hairball cue 0x004A0ACD..0x004A0E52: fewer than 3 toys of adj 7 == 0x11 -> a Hair Ball, or for a
  trait-11 == 100 pet half the time a Fish Bone, thrown from ball 3 at speed 10.
- PlanSwitchSprite::GetNewToy 0x00509960: a Bone.

## Endless walks and wriggles
- Plan 6 (`play` seeds 1, 3, 6) is not endless. 100 runs of 6000 ticks (seeds 1..20, five variants)
  all ended, the longest walk after 792 ticks (play-dog seed 18, circling), the next 213; the
  self-test's 1500-tick limit cut the others. IsLocomotionTargetReached agrees with the original's
  (`arrive`). These runs were made before the "knows" change.
- The newborn's wriggle: the original does it (OB-62). A second CarryPet docks to the baby its mother
  already holds; 0x004F2B9F clears the try counter each round, so 0x004F2E4C's limit of four never
  trips. The mouth's dip in action 0x45 carries the ball more than 15 px off, so the dock fails.
  The dock state itself was compared (`carrydock`); the whole loop was not run in the original.
  With the case in the scene seeds 1..24 all ended (378..2597 ticks).

## Not reachable, left as events
- TryToTargetAnEdge6 1 / 2 / 5: only PlanClimbWall 0x004F4EA0, which needs climbable walls
  (Area_Playpen; ported since: playpen.md).
- Host vslot 0x14 for other hosts: only PlanDig passes DropSprite2 a host, a hole.
- GetFreeBallToAttachTo for a non-toy: adj 5 == 100 is a ToySprite3D's.

## A shelf toy a pet takes or knocks off
The port keeps a toy's behaviour in one run (the shelf's or the area's); hold.move_alpo_to_here /
move_alpo_to_host now move it along (`_rehome`), as caseshelf's own MoveAlpoToHere did for the user.
Without it a swat at a toy on the shelf (0x00516497 SpurtFromShelf) stopped with a KeyError.

## Session fixtures say what they are for
- `expect` {'states', 'goals', 'events', 'calls', 'sprites'}: what a case is there to show. gen_sceneanim_fixtures.py
  prints `NOT SHOWN: ...` and exits 1 when a run misses it. `--seek N --only TEXT` tries the case's
  own `reseed`, then 1..N (a session's stream restarts from the clock whenever a mouse or a ballz
  toy is made, so `seed` mostly has no effect; `reseed` does).
- `knows_toys`: the adopted pets know every toy (test setup: they have no .pet file).
- A goal a toy's DLL registers gets the next free number: with the Music Box, the Sled and the
  Parrot Plush first, the Catz / Dogz Plush goal is 112.
- An adult in a basket only peeks (GetInitialBasketPeekType 1); a pet of 30 or younger may duck.

## Ported, but no fixture case runs it (npm test's V8 coverage)
All of the list has cases since (tools/fixtures_cover.py). SpurtFromShelf from a swat (0x00516497), ResetPet
and the shelf toys' `_rehome` do run in cases.

## Emulation (`python tools/emu_tests.py arrive catch carrydock --n 4000`)
arrive 8000, catch 8000, carrydock 1000 comparisons (Python + JS): 0 mismatches.
