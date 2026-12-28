# Pet-side leftovers (tools/goalpet2.py, tools/restorecolors.py; faithful/ mirrors)

Investigation notes for the pet's side: the user's tug of war, growing up,
the wall climb, InfectOthers, FixShouldIBeDeleted's partner, the never-ending wriggle, and
Restore Original Colors.  The VAs are in `Petz 4.exe`, the labels in labels.csv.

## 1. The tug of war (TugOnSprite, StateUserTugToyTugging)

Ported in tools/goalpet2.py.  The module docstring has the full decode.  The pieces:
GoalTugOnSprite 0x004EE140 (goal 0x68), PlanTugOnSprite 0x0050A2E0 (plan 0x6B, dword table
0x0050A6C8, byte table 0x0050A6FC), StateUserTugToyTugging 0x00519960 (state 0x3D), UserTugSprite1
0x0048FF90, EndUserTugToyTugging 0x0051A250, PushDogLayeredAction 0x0051A670 and FindTugToy
0x00511930.

- The draws: plan 0.0 has one (LocomoteToSprite's).  In the state each tick, with layer 2 idle, a
  5 % draw plays layered UAction 0x2D3 (a dog), and then a 10 % draw plays pet sound 0x26.  When
  the user lets go and the action is 0xCD, a 50 % draw picks the win UAction 0xD5.  When the toy is
  pulled out of the mouth and the action is 0xCB, a 50 % draw decides.
- What a session does (tools/fixtures_pet2.py): the Bulldog takes TugOnSprite at frame 63 (the
  cursor's event 0x14).  It walks (0.0), then waits and watches (1.0, UAction 0xDE).  At frame 187
  the toy is within 0x14 of its mouth: state 0x3D starts, with +0x4B34 = 0xCD.  The user lets go at
  frame 196: AttachSprite runs, the pet keeps the toy, and the step ends with status 3.  The plan's
  reward follows, then a Pause goal.
- If the user never lets go: at frame 203 an event 0x14 switches the dog to PlayFetch.
  DetachSprites then takes the toy out of the user's hand (SetGrabbing).  This is faithful.
- PORT: the toy has no ballz.  Its hand ball +0x3C74 is its draw point, and its stretch +0x31C8 is
  `vars['s31C8']`, 0 unless the toy's side writes it.  So in the port the user cannot win by
  pulling: the toy follows the cursor, d stays about 0 and s stays 0.
- PORT: EndUserTugToyTugging's force-feedback check (level > 0.3) is assumed true.
  XBallz::ShowOrHideBall and the Fudgers are events.
- Doc error: dock.md says "EventPet 0x2A not reached".  EventPet 0x2A is a no-op, and the
  DefendToy path is already ported (tools/goalcarry.py).

## 2. Growing up

- GetIsAdult (vslot 0x468) is PetSprite::GetIsAdult 0x0054C370 -> PetzInfo::GetIsAdult 0x00556C80.
  Below age 12 it is false, from 30 on true.  For ages 12..29 it takes one draw:
  `(rand() >> 2) % 100 < ftol((age - 12) * 5.5556)` -> false.  So the older the pet, the less
  adult it is: a bug, kept.  petsensors already had it.  The three `b.adult` stand-ins now call it:
  - goalexec 0x00497660 (its draw comes before the 50 % draw);
  - goalexec 0x004986B5;
  - petbrain 0x004A7E5C (UAction 0x14 - adult).
- UpdateLinezFileStuff 0x0051AA30's growth blend: ported, growth.md.
- DoLnzMate 0x00465030 is the XPhenotype genetics: CreateKittenFromAdult 0x00451DB0,
  XSex::MixTraits, and the breed DLL's DoDownloadBreeding.  Not ported (TBD).
- faithful/index.html: a kit holds a pet's adult and child Linez, so a newborn uses its breed's kit (the
  separate `*KIT` / `*PUP` pool is gone); stored mixed pets get kits of their own (born.js storedMixedKits).

## 3. The wall climb, FixShouldIBeDeleted, InfectOthers, the wriggle

- SlideOnWall (plan 0x69) jumps when a30 is 1.  The jump is StateJumpToEdge 0x004BEB60 (0x2C).  It
  is followed by StateCrawlUpEdge 0x004BEE30 (0x2D) and StateCrawlAlongCeiling 0x004BF420 (0x2E).
  CanWeClimbInThisDirection 0x004C1C50 (vslot 0x51C) is the check.  All ported, with every draw
  documented in the docstrings.  The biorhythm-0 reads are PetzInfo+0x9B0 (a pointer to the XBrain
  array) [0] vslot 0xC, inlined.
  - A dog's crawl pushes its own UAction and ends with a 50 % draw.
  - A cat on the ceiling picks directions with CanWeClimbInThisDirection and PickFrom3.
  - The edge self-test forces plan 0x69 with a30 = 1.  The Bulldog's seeds 2..5 and 7 turn to the
    wall first (StateBounceToRotation 0x17), which ends the plan before the jump.
  - (Checked: tools/goalfilters.py GoalHairball reads [PetzInfo+0x9B0]+0x84 = biorhythm 3, stride 0x2C; its "XBrain 3" comment is right.)
- InfectOthers 0x00514670 (vslot 0x5F4) is ported (goalpet2 Pet2Mixin.infect_others).
  - o = GetOtherSuitablePet.  When the draw rects of the two pets overlap: (flag and 20 %) or 1 %
    -> o's biorhythm 3 Increment(flag ? 5 : 1).  Then the same again, with fresh draws, for
    biorhythm 5.
  - The callers are HandleBiorhythms (the Alley Cat, trait 0xB == 100, flag 1) and the gait's
    sneeze and cough (locomote, flag 0: these used to be an `infectOthers` event).
- FixShouldIBeDeleted 0x0054A690: the partner lookup at 0x0054A700, decoded (ported in
  tools/sceneanim.py fix_should_i_be_deleted, pets3.md §3).
  - The trigger: a flagged sprite that is a pet (vslot 0x10) whose word +0x4904 is not -1.
  - g_PetSpriteList is scanned for the pet with that id at +0x3698.  If the partner is not itself
    flagged (vslot 0x68), it is added to the delete list.  Then the sprite itself is added.
  - Every listed sprite gets its scalar deleting destructor, then XLibraryList::s_FreeDLLs if
    [0x63D674] > 0.
  - Bug: if no pet has that id, esi = NULL and the next `call [edx + 0x68]` dereferences it.
- The never-ending newborn wriggle.  With the current tree, born.py's wriggle-crawl seeds 17 and 19
  end (at 111 and 190).  Seeds 1, 12, 20 and 21 of 1..40 never end within 3000 ticks.  The cause,
  traced with seed 1:
  - The mother's CarryPet picks up the baby (PickUpSprite4, status 3).  The plan then succeeds by
    step 9.0 (a2c 1, a30 0).
  - A new CarryPet goal comes up with a2c = 0 and plan 0xA starts again at step 0.  The mother
    walks to the baby she already holds (0.0), waits (1.x) and docks to it (2.0).  The dock fails
    (2.3), so it is +0x58 += 1 and back to step 0.
  - Step 0.0 resets +0x58 (`mov [edi + 0x58], ebp` at 0x004F2B9F), so the four-tries limit at 2.3
    (0x004F2E4C) never trips.  This loop is the original's.
  - The baby stays held (state 9).  The original does the same (behave.md, OB-62).

## 4. Petz > Restore Original Colors

Ported in tools/restorecolors.py / faithful/restorecolors.js.  This is its own module because faithful/pet.js
imports paint.js early, and importing petmodule.js from paint.js cycles.  The wiring into
tools/shellmenu.py and faithful/shellmenu.js is left to whoever owns them.

- PreparePopupMenuOnStage 0x0048A490 runs on WM_INITMENUPOPUP 0x00473FE6, for the submenu app+0x40
  (base 26500).
  - The pets come from GetHostList(g_CurrentArea, PetzMatch, F_ALL).  Host characters (vslot 0x92C
    AmIHostChar, +0x3E18) are skipped.
  - For each pet: 0x641E30[stage index] = its id.  The item text is GetPetzString(7001)
    "%s the %s".  The items are ModifyMenu'd while there are old ones, otherwise AppendMenu'd.  The
    leftover items are removed.
  - The mice come last (MiceMatch, those without +0x3D64): one item, "Mouse" or "Both Mice".
  - 0x641E44 = the stage pets (host characters included) + those mice.
  - Bugs kept: the ids are stored by stage index but the items are numbered by the count added, so
    a host character shifts the later items onto the wrong or a stale id.  0x641E30 is short[10]:
    more pets overwrite the count.
- DoRestorePetColor 0x0047C3B0: DoWMCommand 0x004740A7 sends it the ids 26500 .. 27499.
  - idx >= count: nothing.
  - Otherwise the first pet among the area's direct children (GetHostList flags 0) with that id
    gets RestoreBallzColor, then CreateHeadShot(0xF3).  Then s_AdoptedPetPetzInfo[its
    GetMyAdoptedPetIndex] = its PetzInfo (XTSmartPtr operator= 0x0048ABC0).
  - No such pet: if a mouse has that id, every mouse is restored.
- PORT: no mice, no item icons, the head shot is an event, and the PetzInfo re-attach is not
  modelled.  In the port the adopted entry is the copy that SavePetzInfo writes, so the next
  SavePetzInfo saves the restored colours.
- Checked: `python tools/restorecolors.py` runs the Paint Can session, then the menu and the
  command.  The colours, menu and screen match between Python and JS after five more frames.
