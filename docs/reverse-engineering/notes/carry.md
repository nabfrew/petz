# The robbed dog's answer, SwitchSprite, and what is left of carrying

Port: `tools/goalcarry.py` / `faithful/goalcarry.js` (line for line), the tug's pet side in
`tools/pethand.py` / `faithful/pethand.js`. Everything below was read
in the disassembly (`tools/x86dis.py`); the decompiler was only a reading aid. The cursor's gestures
(the other half of this batch) are in tricks.md "The cursor".

## DefendToy and the tug between two dogs

* `StateStealToyAttempt` (tools/goalrival.py) takes the toy out of the other dog's mouth and pushes
  event 0x2A (sp1 the toy, sp2 the thief) to it; `EventPet` has no case for 0x2A, but
  `GoalDefendToy::Filter` 0x004D9580 adds DefendToy (priority 0x63).
* `GoalDefendToy::Execute` 0x004D9750: +0x139 = 1; status 0 -> +0x138 = 1, plan 0x15; 3 / 4 -> 5.
* `PlanDefendToy::Execute` 0x004F5920: 0.0 the thief holds nothing (+0x330C) -> 1.0 (HandleRewarded
  + PlanSuccess); else `TugOfWarWithSprite1(thief)` 0x0048FED0 (vslot 0x704): ResetStack(0, 5),
  +0x4B20 = the thief, (a multi-ball toy: GetFreeBallToAttachTo, PORT), NewState(0x3B Tuggee).
* `StateTuggee` 0x00518AC0 with a pet tugger: enter -- the nip z-fix when |rotation| > 0x40, the toy
  (+0x4AB0) = the tugger's +0x330C, no force feedback (+0x4988 = 0); "done" = the tugger's state is
  not 0x3A; at a script end: crand(100) < 25 -> `TuggeeBecomesTugger` 0x00519FC0 (the roles swap:
  the tuggee takes the toy, UAction 0xD0, state 0x3A), else the tugger's +0x4B34 != 0xCE and
  crand(100) < 50 -> +0x4B34 = 0xDB / 0xDC (crand(100) < 50).
* `TuggeeDraw` 0x0051A030 with a pet tugger: the draw rect follows the toy (its ball +0x3CBC for a
  multi-ball toy, else its location) relative to the own mouth ball; in the pose
  MapFromUNeutral(0xF), within 5 px and the tugger not in 0xCE, no shift.
* The thief's `StateTugger` checks the robbed dog's state after its first script: not 0x3B yet ->
  TugEnd. In the self-test (seed 1) the robbed dog is still on its way to the plan then: the thief
  ends at once and the robbed dog's tug ends next (faithful timing).

## SwitchSprite

`GoalSwitchSprite::Execute` 0x004EC5B0 (goal 0x65): the mode by sp1: in a container -> 0x61
SwatSprite; held by this pet (+0x330C) -> 0x62 PlanSwitchSprite; else 0x54 SnagHangFromSprite when
the cursor holds it and g_ShlGlobals+0x30, or 0x41 PickUpSprite (a28 = a2c = 0). Status 3 with mode
< 3 re-runs status 0 (the active goal's status 0 + UpdateGoals), else 5. The goal writes the
**active** goal's status (GoalManager +0x14), not its own token's.

## Findings

* tools/pethand.py's StateTuggee read the pet tugger's +0x4B34 from the sprite dict (always None)
  and its state through a missing `state_of` (so "done" was always true): fixed in py and js.
* tricks.md said the gesture came "from the wiggle samples"; it is `GetCurrentGesture` (the
  cursor's angle from the pet); the samples only detect the wiggle.  `+0x3CC4` (the old "wiggle
  count") is the frames the cursor stayed still.

## Not ported (TBD)

* `PlanSwitchSprite::Execute` 0x005094F0 (plan 0x62: uses the plan's own vslots 0xC / 0x10, vslots
  0x6C4 / 0x97C; draws at 0x2C and 0x36).
* TugOnSprite (goal 0x68 0x004EE140, plan 0x6B 0x0050A2E0) and its event 0x13 / 0x14 sides.
* CarryPet (goal 0xA 0x004D60C0: status 0 -> plan 0xA, plan a28 / a2c = the goal's, a30 = 0; 3 / 4
  -> 5; plan 0xA 0x004F2B20, StateCarryPetDock 0x00498010), GroomCapturedSprite 0x004DD7B0,
  PutToBed 0x004E56B0, StateHeld's carried-baby branches (0x004A4FC9), FierceInfant (0x1C, plan
  0x1D 0x004F7670), SuckleSprite (0x63, plan 0x5F 0x005089F0), StateNewbornCrawl 5 0x004C4720,
  states 0x43 / 0x44 (newborn.md).
* GetFreeBallToAttachTo (toy vslot 0x2B4): as in goalexec.attach_sprite, an event.
