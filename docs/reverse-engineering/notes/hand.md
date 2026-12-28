# The user's hand on the pet (tools/pethand.py = faithful/pethand.js)

Scope, depth first: **a right press on the pet picks it up, it follows the mouse while the
button is held, the release drops or throws it; holding the left button on the pet and rubbing
pets it.** Transcribed from the disassembly (`tools/x86dis.py`); the decompiler was only a reading
aid. Python first (`python tools/pethand.py`, the self-test), the JS a line-for-line mirror; the
petsprite fixtures check both tick for tick.

## 1. The chain

```
SceneRun.step -> RunClicks (area, reverse order)
  PetSprite::RunClicks 0x0054E510 (this = pet+0x3430)
    bail: GetGrabbing (+0x3C40), s_UserGrab (0x00643204), s_UserStop
    the cursor in the draw rect, XBallz::HitTest 0x0042D3D0 over a ball -> s_UserStop = pet
    RIGHT press (g_ShlGlobals+0x2D0 && !+0x2D1), !+0x3E10, !+0x3EE8:
      size = pet_scale * 150 / PetzInfo+0x12D10; the size x size square centred (C division)
      on GetBallPoint(MapFromUBall(2)) holds the cursor; GetOkToBeGrabbed 0x0051E250
      -> AlpoSprite::SetGrabbing(cursor, 0) 0x00522860: s_UserGrab = pet, +0x3B74 = +0x3B70,
         +0x3B70 = 10000 (z bias), +0x3B7C = 1 (re-sort), +0x3BC4 = 0
      -> NewState(9)
    tail: +0x3EE8 (carried by a pet) && state != 9 -> NewState(9)
SceneRun.step -> RunUpdate
  PetSprite::RunUpdate 0x0054E9A0 -> AlpoSprite::RunUpdate 0x005217F0 FIRST:
    +0x3C40 == cursor -> RunUpdateGrabbed 0x00521910 (vslot 0x1A4): +0x3BC8/+0x3BCC = the draw
    point on the first call, then += the cursor's motion (+0x2F8 - +0x300, +0x2FC - +0x304);
    SetDrawPoint 0x00522220 (OffsetPointALittle 0x00434360 adds the all-zero table 0x005983C8)
  then the sensors: HandleUserTugging 0x004BBD70, HandlePetting 0x004BBFC0, ...; the goals;
  the state machine:
    9  StateHeld 0x004A4040      goal processing off; UA 0x73; enableSwing(cursor); every tick
                                 ball MapFromUBall(2) at the cursor + size/2 down (SetDrawRect);
                                 at each script end the held reaction; right button up ->
                                 ResetStack(2, 5), NewState(0xA); exit: SetGrabbing(NULL)
    0xA StateDropped 0x004A5170  pet door -> 0xD, basket -> 0x11 (not ported), ledge -> 0x31
                                 (the pet joins the ledge's +0x1C list; StateDroppedOntoLedge
                                 0x004C1580 is tools/goalledge.py's: lands on the ledge, then
                                 BeOnLedge (a28 1) -> 0x30);
                                 else throwMe + the fall / landing UActions (a cat's mid-air
                                 twist, the wall bounce); at the end 0xB or ResumeAfterHeld
    0xB StateGimmeSpace 0x004A6A00  a pet too close -> watch it; else the shake-off UActions;
                                 then ResumeAfterHeld 0x004A7E90 -> SetGoalProcessing(1)
  petting (the LEFT button held on a ball): HandlePetting -> WhichBallBeingPet 0x005515F0,
    HandleRewarded 0x00517670 (handleRewarded4), GotPlayedWith 0x004BD910, ResetStack(1, 5),
    PetRegionSwitch 0x005519D0 -> 0x34 StatePetting 0x0054FFC0 / 0x37 StateUpsetPetting
    0x00551410; 0x35 StateMayEndPetting 0x00550F90, 0x36 StateAfterPetting 0x005512A0;
    while petting UpdatePettingCursor 0x00551D30 and UpdatePettingFuzz 0x00551E60;
    CleanUpAfterPetting 0x00551C70, CanGoToSleepAfterPetting 0x00551F70 (adds Sleep 0x57)
  pet door: 0xD StateEnterPetDoor 0x004A3720 (dropped within 75 px of the case's door): DetachSprites,
    walk into the door; in it PostMessage 0x85D, PushEventToAllPetz, then EnterBackyard
    (SetShouldIBeDeleted)
  tugging (HandleUserTugging 0x004BBD70: a LEFT press with the cursor in the rect of the sprite the
    pet holds, +0x4970 clear): 0x3B StateTuggee 0x00518AC0 (AttachedToGrabbing 0x00522A30,
    SetCursorPosition 0x00434C70 each tick; the pull wins / the pet lets go) -> 0x3C StateTugEnd
    0x005193F0 / 0x38 StateTuggingToSnagging 0x00519570 (-> 0x22 snag hanging);
    CleanUpAfterTugging 0x00519F70, TuggeeDraw 0x0051A030, TuggeeBecomesTugger 0x00519FC0
```

**The pick-up is the right button.** A left press over the pet only claims s_UserStop (so the
toys / case under it see nothing) and, held, pets it.

## 2. API

- `HandMixin` (Brain members), installed by `merge_into(petbrain)` / `installHand(Brain, STATES)`
  after goalsolo's. `OVERRIDES` replace the sensors' stand-ins: `handle_user_tugging`,
  `handle_petting`, `which_ball_being_pet`, `got_played_with`, `get_grabbing`, `user_grab`,
  `user_grab_sprite` (now a property: `run.vars['sUserGrab']`), `am_i_petting`. The rest fill
  what Brain lacks: `run_clicks`, `hit_test`, `get_ball_size`, `set_grabbing`,
  `get_ok_to_be_grabbed`, `alpo_run_update`, `run_update_grabbed`, `alpo_set_draw_point`, `set_z`,
  `case_sprite`, the held / dropped helpers (`are_we_near_pet_door`, `get_basket_nearby`,
  `get_initial_basket_peek_type`, `area_ledges`, `get_ledge_nearby`, `map_biorhythm_to_range`,
  `get_pillow_we_were_dropped_on`, `bump_nearby_toys`, `resume_after_held`, `get_speed`,
  `am_i_too_close_to_sprite`, `am_i_never_afraid`, `eyes`), the petting members
  (`which_region_being_pet`, `pet_region_switch`, `get_bad_pet_reaction`, the petting-mode
  history, `is_pet_getting_more_intimate`, `get_cursor_movement`, `has_user_stopped_petting`,
  `update_petting_cursor`, `play_cursor_animation`, `update_petting_fuzz`, `defuzz_pet`,
  `clean_up_after_petting`, `can_go_to_sleep_after_petting`, `handle_rewarded4`,
  `learn_by_reinforcement`, `set_purring`, `is_user_holding_brush`, `get_stack_remaining`,
  `pick_from`).
- `Brain.run_update` is wrapped: `alpo_run_update()` first (AlpoSprite::RunUpdate).
- `STATES` {9, 0xA, 0xB, 0xD, 0x34, 0x35, 0x36, 0x37, 0x38, 0x3B, 0x3C}; `OVERRIDES` also
  `clean_up_after_tugging`; new members `attached_to_grabbing`, `set_cursor_position`,
  `tuggee_becomes_tugger`, `tuggee_draw`.
- Fields (class / prototype defaults): `f3C40` grabber, `f3C60`, `f3B74` saved z bias, `f3BC4` /
  `f3BC8` / `f3BCC` RunUpdateGrabbed's point, `f3BA2`, `f3C18`, `f3BB0`, `f4915`, `f4906`, `f3F18`
  pillow, `f3F28` the pet too close, `f496C` ledge, `f49B0` petting modes, `f4A68` / `f4A6C`
  cursor point, `f4A70`, `s3BD8` speed. The z bias +0x3B70 is the scene dict's `z` (`set_z`
  writes it and `f3B70`).
- g_ShlGlobals input: `sceneanim.SceneRun` keeps the 10-frame histories (`lhist`, `rhist`,
  `chist`) and writes `b2DA..b2DD`, `b2D0`, `b2D1`, `f2F8`, `f2FC`, `f300`, `f304` onto the case's
  shl and every brain's shl at PrepareDrawFrame; `press(x, y, button='left'|'right')`,
  `release(...)`; `mouse_hist` = `chist[:3]` (the throw, petfudge). The cursor sprite:
  `run.cursor_rect` is g_CursorSprite's rect +0x140, moved at PrepareDrawFrame by
  SetDrawPointForSpriteOnly 0x00533740 -> AlpoSprite::SetDrawPoint 0x00522220 to chist[0]; it is
  0-size (the XSprite ctor 0x00468080 zeroes it, InitCursorSprite 0x005334D0 loads no filmstrip),
  so its draw point is the cursor point. Every reader (spritesearch, petfudge, the brain's
  `cursor_rect` property, toy services' mouse / mouse2) goes through it.
- `PetSprite.click(run, s)` -> `brain.run_clicks()` (the RunClicks pass of SceneRun.step).
- `petcase.user_grab(run)` reads `run.vars['sUserGrab']` (the case's and the door's RunClicks now
  bail while a pet is held, as in the original).
- The page: the right button picks up (the context menu is suppressed), the left pets.
- Fixture helpers: `hand_script(kind, x, y, t0, to=None)` (kinds also 'door': carry to `to` and
  drop, 'tug': a held left press), `hand_point(pet, kind)` (ball MapFromUBall(2); 'tug': the centre
  of the held sprite's rect), `run_hand(...)`.

## 3. rand() draws, in order

- RunClicks: only GetOkToBeGrabbed: state 0xC percentChance(10), state 0x41 percentChance(20).
- StateHeld enter: none of its own (ResetStack / PushUAction draw as the VM does).
- StateHeld tick: AreWeNearPetDoor first draws `(rand()>>2) % n` over the doors when there are
  any (GetPetDoor = petcase pick_door). Not near a door and +0x4B7C clear (once per hold):
  `%100 < 50` then `rand2(-3, -1)` else `rand2(1, 3)` (the swing drift). PopScript. At a script
  end: emotion 6 <= 50 -> one draw (`< MapTraitToRange(3, 25, 0)`, the afraid test); trait 2 >= 50
  -> one draw (`< 90`); trait 7 == 100 -> one draw (`< 65`); then the adult reaction tree:
  A (afraid / f15 && +0x4B78 > 10 / near the door) one draw `< 90` (and, not afraid, `< 50` for the
  growl); ANGRY one draw `< 75`; X (f15 or +0x4B78 > 10) one draw `< 75`, Z one draw `< 30`;
  every 5th call `< (100 - age) / 3`; +0x3E84 == 100: up to three draws `< 20`, `< 20`, `< 10`;
  Y one draw `< MapTraitToRange(3, 100, 0)` and PickFrom3; the sounds' PickFrom draws.
- StateDropped enter: AreWeNearPetDoor's draw (when there are doors) once for a pet that is no
  host character and not dependent (those tests come first and short-circuit the other two
  calls), GetInitialBasketPeekType's percentChance(50) (baskets only), a cat's
  mid-air twist PickFrom2, the wall bounce PickFrom4; landing: trait 5 == 0 -> none; bio 1 > 98
  `< 10`; bio 2 > 75 `< MapBiorhythmToRange(2, 0, 10)`; cats `< 25`.
- StateGimmeSpace enter (off and no pillow): rotated (|rot| > 0x60) one draw `< 75`; failing or
  not rotated one draw `< 75` (UA 0x1DF).
- HandlePetting at the start: HandleRewarded(b3 = 0) none; PickState(GetSpriteAttitude(0x25))
  == 1 -> percentChance(75) (PORT attitude DataValue(50, 0) -> state 1: always drawn); ResetStack;
  PetRegionSwitch: region 5 GetBadPetReaction percentChance(50).
- UpdatePettingCursor: every second eligible tick over a region, PlayCursorAnimation one
  `rand() % 4` (the cursor's petting sound).
- StatePetting: enter `< 50` and a PickFrom5 sound; LookAtUser; EyesNormal (petfudge's breed
  rand2s). Tick with the button down: cats `< 1` purr test (`< 25` stop); the mode's sounds / looks
  / eyes (`< 2|10`, PickFrom4, `< 5` + `% 2` twice for mode 2; mode 3 `< 5|20`, `< 5` + `% 3`
  twice; modes 4 / 5 `< 30` ... and the sleep chances after 0x118 / 0x276 ticks); every tick
  `< 1` (or tick 1) tells another pet; at a script end `< 30` region switch, `< 20` may-end,
  IsPetGettingMoreIntimate (one percentChance once the last n modes agree), dogs `< 50`, the
  mode-2 action tree (MapTraitToRange(0, 3, 8) test, `< 75`, `< 50`, GetBadPetReaction, PickFroms).
- StateMayEndPetting: enter `% 4` (eyes); tick `< 5` (+ PickFrom4); at a script end
  `< MapTraitToRange(2, 20, 50)` (modes != 2) / `< half of it`.
- StateAfterPetting: enter `< 50` (sleep after petting).
- HandleUserTugging: no draw of its own; the draws are on the left-press frames only (the test is
  the press and the cursor in the held sprite's rect).
- StateEnterPetDoor: GetPetDoor's pick each call (petcase pick_door), the bump sound
  `crand(7) + 5`, the door's SetOpen (DoorOpen's draws).
- StateTuggee: the sound test `< 25`, PopScript, the pull-wins test, the script-end let-go test,
  DetachSprites' angle draw on letting go.

## 4. PORT / TBD

- TBD CursorSprite::RunUpdate 0x00533570 (HandleCursorWiggling) not ported; CursorSprite::Draw
  0x00533D60 is empty (the visible cursor is the Windows cursor, XCursor).
- PORT the locomote `cursor_rect` setter (self-tests only) moves the cursor to the given rect's
  centre (the rect itself stays 0-size).
- PORT `xb.order` (+0x9A20) is the draw order the last display left; in fixtures (no draw) it is
  the identity, so HitTest walks the balls in reverse index order.
- PORT PetzInfo+0x12D10 = the LNZ's `[Default Scales]` first value (`xb.L.defaultScales[0]`), so
  the grab square is 150 px for unscaled pets.
- PORT the z bias: the scene dict's `z` (50) is the real +0x3B70; `b.f3B70` (0) is kept in step by
  `set_z` only from here on.
- PORT AlpoSprite::SetDrawPoint's ClipToPlaypen runs when the pet's scene dict is in `run.area`
  (petcase's `set_draw_point` reads its own `host`, which only case runs set; not changed).
- PORT unported states, entered but not run (`state.unported`): 0x11 StateDroppedInBasket (no
  playscene has a basket-like sprite: only Sprite_Bask 0x0056FFA0 / Sprite_Pres 0x0057DC90 override
  IsBasketLike, and Wicker Basket.toy is in no scene). 0x31 StateDroppedOntoLedge is ported in
  tools/goalledge.py (goalledge.md §3.2).
- Tugging: AttachedToGrabbing 0x00522A30 and the held toy's SetDrawPoint are real since
  PORT: SetCursorPosition sets `run.at` (+ an event); the pet-as-tugger branches
  (TuggeeBecomesTugger, StateTugger 0x3A) are events / not ported.
- PORT `shl.f2C8` (the sprite in the pet door): pethand stores the sprite, petcase its brain;
  EnterBackyard accepts both.
- PORT events, not modelled: the cursor sprite (JumpCutToCursor, PushTransitionToNeutral,
  PushStoredAction, PlaySoundIndex), force feedback, `linez.setExtraFuzz` / `clearExtraFuzz`
  (the petting fuzz is not drawn), Personality::ReinforceAssociation, the banner, VeterinaryHistory,
  BumpNearbyToys' toy angle / speed, the pillow's +0x3B8C / +0x3B90.
- PORT `XCursor::IsCursorStackEmpty` = true; force-feedback level `shl.ff_level` = 0.0;
  AlpoSprite::GetSpeed (+0x3BD8) = 0.0 (the flight speed is not tracked: the fall test uses the
  horizon and the shelf only); AmITooCloseToSprite 0x004A78C0 not transcribed (false; only with
  another pet); GetIsInHere on the case 0x00521DF0 false (only with +0x3B70 == -30000);
  HitTestForClothes (Clothes Closet) an event.
- TBD (unreachable here, events): carried by another pet (+0x3EE8: the carrier's rotation and
  ball), babies (+0x4904, +0x3EF8, newborn branches of StateHeld / StateDropped), host characters
  (+0x3E18), SetHoldPoint (+0x3BB0), the newborn's ILoveYouMom.
- Not checked against the running original: the feel of the swing (the VM's
  enableSwing / fudger), the throw distance (petfudge's throwMe with `mouse_hist`).

## 5. Fixtures and tests

`tools/gen_petsprite_fixtures.py` cases with a `hand` (kind, t0): from tick t0 the scripted hand
starts at the pet's ball MapFromUBall(2); the resolved events go to the fixture (`input`, replayed
by `tests/petsprite.test.mjs`, which also checks the JS `handPoint` at t0) and every tick records
`hand` = [state, z, s_UserGrab set]:

| case | what happens (seed 1, Family_Room, at (512, 600)) |
|---|---|
| calico picked up, carried and dropped | held 30..59 (z 10000), dropped 60 (0xA), 0xB at 71, goals again |
| bulldog picked up, carried and dropped | held 30..59, dropped 60, 0xB at 75 then the walk |
| calico petted | 0x34 from 30 (button held to 150) |
| bulldog petted | 0x34 from 33, 0x35 at 131, back to the goals at 163 |

The 14 existing cases are unchanged except three event lines in "calico brain behind the case door
(the user opens it)": `['brain', 'unported', 'GetIsBehind', 'case']` at the press frames (the real
WhichBallBeingPet asks GetIsBehindCase when the shelf is here; the stand-in returned -1 without
asking); rects, rng and the md5 are the same. `npm test`: 231 pass.

Added later: "calico dropped at the case door" (Family_Room, seed 6, case: grab at 150, dropped at
the door at 180 -> 0xA -> 0xD, in the door at 198, EnterBackyard at 214) and "bulldog tugged at the
flying disk it holds" (Beach, seed 1; PORT test setup: the Green Flying Disk attached at tick 39;
press at 40 -> 0x3B, the let-go at 85 -> 3 / 4, petting 0x34 at 107, release 120). The HandleRewarded
fix (one percentChance(95) the 1-argument stand-in skipped) changed the draws of the brain cases.

Then "calico dropped onto a family room shelf" (seed 2; hand ('ledge', 30, (527, 0)): hand_script
'ledge' is the 'door' carry to an explicit point; released at 60 over the long shelf -> 0xA ->
0x31 -> 0x30 at 71, down at 144) and "calico jumps onto the sink and drinks" (tools/goalledge.py;
a fixture `goal` (tick, goal, sprite id, a28, a2c, a30) adds a goal as test setup).

## 6. What remains

- StateDroppedInBasket 0x11 (no scene has a basket), StateTugger 0x3A and the pet-tugger branches,
  AttachedToGrabbing's toy side, AmITooCloseToSprite (two pets).
- The cursor sprite itself (XCursor: its stored actions, the petting hand animation and sounds,
  the held-pet cursor) and the fuzz drawing (Linez extra fuzz).
- Dragging toys and the case with the hand (s_UserGrab for non-pets, Sprite_Case's handle).
- The flight speed +0x3BD8 (AlpoSprite physics) for StateDropped's fall test.
