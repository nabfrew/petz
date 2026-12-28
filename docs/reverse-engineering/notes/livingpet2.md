# NULL and the empty sprite, and other findings of whole pets under emulation

Everything here is read from the disassembly; a line says so where a run has shown it too.

## NULL against g_EmptySprite in the goal, plan and event tokens

`g_EmptySprite` (0x00644018) is a real Sprite_Util with an empty rect at (0, 0). An XTSmartPtr can also be NULL. The port's `sp1` / `sp2`
read None for both, since nearly every callee treats them alike. The tokens (`goalmanager.SpritePair`, both twins) now also keep which of the
two it is: `sp1_null` / `sp2_null`; storing `NULL` makes a NULL, storing None the empty sprite; `p1` / `p2` are the pointers as they are, for
the places that compare them.

### Who writes NULL

| Writer | What |
|---|---|
| GoalToken() 0x004B7980, PlanToken::Initialize 0x004B76F0, ClearGoal | both sprites NULL. A plan's stay NULL until UpdateGoals 0x004B8C50 copies the goal's (goal status 0) |
| GoalCatNap mode 0, 0x004D7648; the Pig's GoalRooting, 0x10003CE7 | the goal's sp1. The plan has its copy already; it gets the NULL when the goal starts again |
| GoalBurySprite mode 2, 0x004D5ED0 | the plan's sp2 |
| FindPetByDependentID 0x0049F6F0, when that pet is not out | the sp2 of CarryPet (GenerateNewGoal, RunUpdate), GoalSleep's plan sp2 |
| GoalMothering / GoalMotheringGroom::Filter (sp2), GoalNesting::Filter 0x004E1D90 (sp2), GoalSleep::Filter 0x004E8840 (sp1): the same search, inlined | the goal's sprite when the dependent is not out. Was the empty sprite in the port, **fixed**; `filters` now compares it. EventPet 0x0049EB80's CarryPet sp2: **fixed** too (read, not run) |
| XTSmartPtr<AlpoSprite>::vf00 0x004910D0 | every token naming a sprite that is freed |

All 113 other `GoalToken(id, ...)` calls pass g_EmptySprite, a token's sprite or a real one; none passes a literal 0. PushEvent 0x0049BD30 turns
NULL into g_EmptySprite, so a queued event has a NULL only through a freed sprite.

### Who can tell them apart

| Reader | How | Port |
|---|---|---|
| HandleEvents 0x0049BE40, pass 1 (0x0049BF07..0x0049BF1A) | drops an event with a NULL sprite | **fixed**: an event about a toy freed since was handled as an event about nothing |
| FilterGoal 0x004BD4C0, `held` (0x004BD56E, 0x004BD58C) | s_UserGrab is NULL with an empty hand, the goal's sprite is g_EmptySprite: not equal | **fixed**: a new Eat or InvestigateSprite goal about nothing in particular (priority 0x4B) pushed the waiting goals down; in the original it goes behind them itself (0x32) |
| HandleDisciplined 0x00517990, AddEmotion 0x0049B49D | refuses a token with a NULL | **fixed**: asked whether there is a plan; now the plan's pointers themselves, each of the two |
| HandleDisciplined, active goal's sp1 == sp1 | pointers | **fixed** (a nap's NULL is not the event's empty sprite) |
| AddGoal 0x004B8EF0, FilterGoal step 1, NewAlreadyDoingSomethingOnToDoList 0x004B9F50 | pointers; the last two also sp2 | **fixed** for sp2 (sp1 was) |
| InteractionToken::operator== 0x004B6CB0 (a queued event again) | pointers | **fixed** |
| HandleRewarded 0x0051769D | pointer | was done |
| PlanInvestigateSprite 0x004FADB3 | fails for NULL only | **fixed** (`sp1_null`). Never met: only EventUnfamiliarSprite adds this goal, and HandleEvents calls it for a toy (adj 0 == 6) or a mouse only |
| LocomoteToSprite1 0x0048F0B0, StateLocomote 0x004C22F7 | +0x3DD8 NULL = walk to the point +0x3CCC; the empty sprite = walk to it | **fixed**: the plans hand over the pointer as it is (`pt.p1` / `pt.p2`), `f3DD8_null` says which of the two a None is. Callers: ### Who walks to a sprite |
| GetCurrentGoalOf 0x004B9310, PlanGoToSprite 0x004F95B0, PlanPushWithNose, ReinforceAssociation | test both, or turn one into the other | nothing to do |
| PlanDig 0x004F5A91 | NULL only | only GoalBurySprite writes one; the others give a hole. Nothing to do |
| The z fix (+0x3B8C, +0x3B90 = sprite ? mode : -1), Host::FixZFixes 0x0053E870 | NULL | the empty sprite is in no list, so the fix finds nothing: the same |
| PlanCatNap 0x004F38D0, steps 9 / 0xD and the tail | NULL | nobody holds the empty sprite and it is in no container: the same |
| StateMetascript, cue 4 / 5 (0x004A05B2, 0x004A05F7) | NULL = no head tracking | the scripts a NULL reaches (UActions 0x1B9, 0x1C6, 0x1C7, 0x1FE, 0x1BB of cats, dogs, Pig, Sheepdog) have no such cue: the same |

### Who walks to a sprite (LocomoteToSprite1, vslot 0x6A4)

0x0048F0B0 has no direct call, three vtables hold it. `call [reg+0x6A4]` in every PE module of both CDs: 77 places in the exe's plans, one in
Area_ScreenSaver::DoPasswordCheck 0x0052CE2D (another class's slot), and Catz / Dogz / Parrot Plush.toy, Music Box.toy, Sled.toy (the toy itself). No area DLL.

- **A sprite that is always there**: the case (BounceOffShelf, HideBehindSprite), the cursor (BringToyInShame, AffectionToCursor, WantAttention),
  the pet's point sprite +0x4AF0 (CaptureSprite, EnterPetDoor, GetFaceToFace, GivingGifts, LureMouse, Mate, Mothering, MountSprite, SlideOnWall).
- **sp2 plans** (BattEyes, ChaseFlirt, CircleTogether, ComfortPet, CarryPet, FollowPet, Mate, Nurse, ScarePet, SleepTogether, ...): the pet-pair goals' sp1 is
  the empty sprite, sp2 is a real pet. Mothering's can be NULL (above): the walk goes to the old point +0x3CCC, as in the original.
- **sp1 plans**: the goals' Filters give a real toy, or the plan itself refuses the empty sprite before it walks (PickUpSprite, PlayFetch, GoToSprite,
  SniffSprite, which takes +0x4AF0) or picks one of its own (HoardSprites, NaughtyHideAllToys, NaughtyMakeAMess). From `filters`, 248373 checks (goals 28, 34 and 35 never gave a weight there).
- **CatNap 0x004F3987** is the one place where the empty sprite can stand. GoalCatNap's mode 5 plans with sp1 = g_EmptySprite and starts at step 8; step 2.0 sets
  goto 0, so a resume would walk to (0, 0). The goal has +0x138 set and is deleted rather than resumed, except by CleanUpAfterPetting 0x00551CD5 while +0x4A78
  is 1 (petted to sleep, up to 0x8C ticks before RunUpdate clears it). A nap and a second petting in that time: not seen, not ruled out.

Equal now in either case: `planbody`, `statewhole` and `filters` tell NULL from the empty sprite in the walk's argument, the tokens, +0x3DD8 and the Filters' results.

### Stand-in names for sprites
'case' and 'cursor' are names, not sprites with a rectangle. Every call of the geometry methods (sprite_rect, get_sprite_location1, get_sprite_draw_rect1,
am_i_overlapping_with_sprite1, target_a_corner_to_avoid_sprite, get_distance.., get_ball_point, set_head_tracking) that is about the case has the sprite itself
(case_sprite() / g_case_ptr()) in both twins; 'case' is left only as a host for the searches, where it resolves. 'cursor' resolves everywhere. No game script
names the case (token 2 of lookAtSprite / targetSprite; only 1 and 3 occur).
Run: the self-tests of 20 pet modules with `sprite_rect` and petfudge's rectangle reporting any name they do not know: none (Python side; the JS was read).

## More for the pets to live through (`tools/emu_pet.py`)

New modes beside the old ones, whose cases are unchanged (720 compared with the ones before: the same, random stream included).

| Mode | What | Notes |
|---|---|---|
| `more`, `moretwo` | two of the 123 toys not in `KINDS`, sometimes one of their other classes or partners, and the mouse | none was missing for a reason: `KINDS` was a pick by hand, all 145 load. The world is made anew for each life: the goals a toy's DLL registers stay in the exe's registry |
| `dress`, `dresstwo` | the Clothes Closet (Clot::DropOnPet 0x00573840 works nowhere else) and four items the mouse drops on the pets and takes off again; the worn lists are compared (PetzInfo+0x1414 LnzInfo, Linez+0x3218) | the hosts' own clothes ("... SouthHost") are left out: their DLLs have no strip, and LoadFilmstrip throws (0x00416DE8) when one is laid down. The original never lays one down. Left out too are 13 items naming a texture their DLL has not got (`NO_TEXTURE`): XReallyLoadFromResource 0x00416D40 throws and catches it itself, which the emulator cannot. CreateHeadShot 0x0054F0E0 draws its picture, rand() included |
| `grow`, `growfamily` | now and then a minute to a day goes by between two frames (all three clocks), or +0x3E40 is set one short of 0x127500, so the next HandleBiorhythms 0x004BB870 makes the pet six years older (0x004BB8CB) and UpdateLinezFileStuff 0x0051AA30 makes its body again | the case and the pet door are not in yet |

### What they found

| Found by | The original | The port before |
|---|---|---|
| `more`, a Bulldog with Surprise.toy's Bubble | ~AlpoSprite 0x00520DE5: s_UserGrab is NULL when the sprite in the hand is freed | the burst bubble stayed in the hand, so the pet could not be petted (HandlePetting 0x004BBFC0). **Fixed**: `_destroyed` of sceneanim, both twins |
| `dress` | Black Cap, White Fedora (Y 0x20), Blue Baseball Cap (Y -0x20), Pink Bow (X 0x18) and Wedding Veil (X and Y -0x10) override GetGrabbedX / Y (vslots 0x320 / 0x324) and GetRestingX / Y (0x32C / 0x330, a call of the grabbed one) | they lay and hung straight. **Fixed**: `TILTS` of clothes, both twins. The other 95 ToySprite3D items override neither (vtables of all the DLLs compared); the rects of all 121 items that load are equal (one of them, Princess Pants, loads only with another DLL there that has its texture) |
| `dress` | Plaid Sweater's InitToyExtraCode takes `rand() % 11` (0x10001161: no `sar eax, 2`), the only item of all that does (both CDs' DLLs scanned) | `(rand() >> 2) % 11` as the others: other adj values, the same draws. **Fixed**, both twins |

Two were the harness's own: `localtime` for the toys' clocks (it read EPOCH, not the time of day the port's `run.clock` gives), and the name of an
item taken off, which the pet is told of (event 0x10) before its InitToy.

Lives compared (py and js, 100..300 ticks each), counted before the last changes to the harness's item list: about 70 `more`,
25 `dress`, 20 `grow` / `growfamily`, 15 `moretwo` / `dresstwo`; every difference is in the table above, and those
lives run again are equal, but for the Pink Bow's (dress seed 12): the item list changed since, so its fix rests on the survey of all items' rects. The case, the pet door and HandleCaseZSort's case branch (0x004BB1E6) are not part of any life: the case is an empty
sprite here. They need the session of `tools/emu_session.py` with pets in it.

`emu_tests.py worldbody` had 876 mismatches since the whole-pet test (`petlive`) made the port's None the empty sprite: the test passed NULL, for which GetSpriteLocation1
answers with the pet's own place (0x0052E63B). It passes g_EmptySprite now to the four questions about places: 59968 compared, 0 mismatches.
`goalpick --n 9000`: 110670 compared, 0 mismatches.
