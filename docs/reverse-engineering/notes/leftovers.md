# Leftover stand-ins settled

Read in the disassembly; `tools/*.py` = `faithful/*.js`. Cases: `tools/fixtures_leftovers.py`.

## 1. Digging

- PlanDig 0x004F5A50 has the case since `g_case_ptr` is `run.case`: steps 0.0 / 0.1 (0x004F5C13..0x004F5D11) walk to the
  corner away from it. Beside the case the dock 2.0 may fail: StateBounceDock 0x00497716 refuses while only one of the
  dog and the hole is over the shelf (IsSpriteJuxtaposedWithShelf1); 2.3 asks again until step ticks / 14 > 10, then
  PlanFailure: about 150 frames, not for ever (OB-351; the rule of OB-270, `tools/emu_tests.py shelfdock`).
  Four probe runs (Bulldog, Back Yard, bury given at frame 60): one buried the Stick, the other
  three gave up (one after digging a little), after 138..147 frames.
- Holes stay when an area is left: Area::RealExitArea 0x005282D0 and DownloadArea::RealExitArea 0x005299B0 touch only the
  pets, the hosts and the heart, and an area lives for the whole session. Nothing removes a filled hole (Dig only lowers
  adj 8). At a quit it is a "Hole" record; LoadToyz makes it again with MakeHoleHere at the rect's centre, not dug, what
  it held lost (OB-301).
- StateDropSprite's Host vslot 0x14: only PlanDig passes a host, a hole.
- By itself burying is rare (one run in four of 700 frames took goal 9, none dug), so the session case gives the goal.

## 2. The held toy's vslot 0x2F4

It is asked of a toy with adj 0 == 6 and adj 5 == 100 (tail of PetSprite::RunUpdate). Every toy made with these values is
a ToySprite3D, whose 0x2F4 is AlignToPet 0x00568FB0, ported: the event `sprite330C.vslot2F4` cannot be logged.

## 3. WM_ACTIVATEAPP 0x00473D30

1. +0x2CC (CMouseTrap, the force feedback mouse) on / off (no counterpart). 2. +0x28 = active.
3. +0x382: XSound::XSoundMuteAll(!active) 0x00467C70 -> CDxSound::MuteAll 0x0040CF20: SetVolume(-10000) on every used
   buffer, on return SetVolume(0): full, not its own (OB-350). XSoundPlay 0x00467510 / 0x00467AF0 plays nothing new
   meanwhile (+0x382 and not +0x28, or +0x274 == 5; or +0x380 clear).
4. Active: JumpCutToCursor(0, 0); then +0x168, +0x169, +0x16A, each cleared and its box shown (0x2F "Change in Adopted
   Petz Folder", 0x45, 0x44).

The flags are UpdateAdoptedPets' (0x0048C180). Its tail 0x0048CFAB posts 0x862 when GetForegroundWindow() is the game's
(DoWndProc 0x004737AD: the same boxes, 0x2F not after a WarnErr 0x34); else they wait for step 4.

Port: `SceneRun.activate` logs `XSoundMuteAll` and starts `petimport.held_warnings`; `dir_change` leaves the flags while
+0x28 is clear; `xsound.audible` is the gate of every play (the page used `document.hidden`), `SoundPlayer.muteAll` the
volumes. PORT: "in front" is the page's focus.

## 4. The case shelf, what is kept

- +0x39AC & 0x200: every write of the exe and of the DLLs (scan for the offset) sets it on a pet (on approval, a host
  character, a mother or CheckForPetToComeOut's copy, PetzInfo's) or on the screen saver's props (GetNewSSProp
  0x00531490). A toy's is 0 (LoadInfo ctor 0x005455A0): SaveToyz's test always passes.
- +0x3670 / +0x3674 (-1 from the AlpoSprite ctor) are set by four exe classes: the Paint Can (0x13) and its brush
  (0x14), the present (+0x3674 = 0x19, 0x0057DC33) and its lid (+0x3670 = 0x18, 0x0057DA09). The last two were missing in
  the port: the lid put on the shelf goes onto an open present there, and an open present takes a lid there into it and
  gets its slot (Sprite_Case::MoveAlpoInside 0x0055D5B0, 0x0055D6CE).
- Every toy gets a session id: InitToy 0x00567BA0 calls vslot 0x1F8 first -> SetLoadInfo -> FixSessionID 0x00521190, the
  first id from 100 on nobody has; LoadToyz puts the saved one in before. The port gave one only to toys that host
  toys, so two carpets or two cars shared one "... 0's rolled" / "Beep" value. PORT: a record of an older port version
  (id 0) starts from 500, so it cannot take a box's id.
- What a box on the shelf holds could belong to another area's run (the port's tables are per area): its clicks and
  RunAlways were skipped, and a closed present there stopped the game with an exception at the next frame. `beh_of` now
  asks the owner's table.

## 5. The host list's order

In a session the areas' InitTempAlpo sprites are made at each entry, after the toys, as in the original. The sprites a
DLL makes in its own RealInitArea (lairs, closets, the adoption kit, the distant dog) came before the toys: now after
them, unsorted. RealGoToArea sorts the list at the first entry, so only equal sort keys can show it. A SceneRun without
a session keeps its order.

## 6. The `unported` events

No case of the fixtures logs one. Ported now:
- Options > Clear Supply Case (20013): Sprite_Case::DestroyAllToys 0x0055E380, only in the Toy Closet.
- Cleanup Area (20014) marked the unsaveable toys (treats, bubbles) deleted without moving them to the Crib, so they
  stayed on the floor: AlpoSprite::SetShouldIBeDeleted 0x00522760 moves first.
- A .pet of a breed that is not installed (fan-made breeds) was left out without a word. LoadAPet 0x00553D90 looks for the
  breed only in Petz II files: the pet is adopted, in the menus and has its Profile. Picked, Sprite_Case::LoadPetz
  0x0055E9E0 finds no DLL and warns (0x0055EE9A): 0x2D for a breed of the product (LoadInfo+0x314 bit 0), else 0x2E, "A
  Breed file is missing or damaged. This file (...) is needed to bring ... out to play". From the pet door
  (CheckForPetToComeOut, 0x0056F212) nothing is said. PORT: the path is without the game's folder.

A player can still meet:
| Event | When | Why not ported |
|---|---|---|
| WM_COMMAND | web links' programs, Help | no counterpart |
| DoHelpThing, StartupShortcut | Help, General Options 1023 | WinHelp, no counterpart |
| RunViaVoiceTool | ViaVoice setup | voice |
| LearnTrick out of the table | OB-23 | the original's stray write |

Not reachable (guards): in the pets' final class SetHoldPoint (+0x3BB0 is 0 for pets), GetFreeBallToAttachTo,
ILoveYouMom and StateDropped without a mother, unknown event names; GetNewCrum
(the Cheese has it), SpriteDrinkable (the mugs have it), Host vslot 0x14; spray on a mug: vslot 0x2F4 only for a mist
whose adj 7 is not 0x17, and the Love Potion's, the one without the adj 7 != 4 test, has 0x17. The other names are
base-class stand-ins that a later mixin overrides (checked on a made pet's brain).

The case's SetUsed 0x0055DF20 (a sound; opened up, one time in ten a toy thrown out; a push) stays an event `setUsed`:
no caller has been seen to pass the case (swatting a toy on the shelf goes another way, ported).
