# Original bugs kept by the faithful port

The port reproduces the original's bugs. This file is their index: what
each one does, where the port keeps it, and what a fix would be. The modern version fixes many of them behind flags: `../bug-fixes.md`.

**Marker.** A kept bug's code site carries `[ORIG-BUG OB-NN]` at the end of its comment, in the JS
module and in its Python twin. `grep -rn "ORIG-BUG" faithful tools` lists them. A new one gets the next
free id here and the marker in both twins. Ids are stable: never renumber; a wrong entry is struck
through, not reused.

**Kinds.**
- **visible**: changes what a player sees or how a pet behaves.
- **crash**: the original faults (NULL dereference, divide by zero); the port avoids the fault and
  does what is noted, usually nothing or 0.
- **latent**: wrong code that the shipped data never reaches.
- **data**: a name or index that does not exist in the assets, so a push or lookup silently fails.
- **dead**: a test that is never true, so a branch never runs.

Format quirks that are harmless by construction (lnz.md §6,
scp.md §9, filmstrip.md, render.md §12, ballz_geometry.md §10) are kept by the
port too but not listed one by one unless they look like mistakes.

## Animation and pose (fudgers, ballz)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-01 | visible | Fudger align mode 1 uses `MinDiffAngle(value, target) = target - value`, the opposite sign of modes 0/2, so mode-1 aligns move *away* from the target (self-test: 10 → 13 16 20). | `faithful/fudger.js` InternalUpdate; notes/fudger.md | Use the same sign as modes 0/2. |
| OB-02 | crash | `stop = s / (stop_steps + 1)`: `stop_steps` is never initialised (-1), giving 0/0 or ±inf. | `faithful/fudger.js` | Initialise `stop_steps` to 0 (or guard the division). |
| OB-03 | visible | InitFudger gives **roll** (+0x298) the -70..70 limits meant for **rotation** (`ebp` still points at roll). | `faithful/fudger.js` fudger table | Put the limits on rotation. |
| OB-04 | visible | The "XTrans"/"YTrans" init writes land on **lEyelid tilt** (+0x858, `edi` not advanced); the X/Y offset fudgers stay uninitialised and only move after a throw request. | `faithful/fudger.js` table + `ini(9, 'XTrans')`; pet_sprite.md | Initialise 0xA80 / 0xB38 themselves; leave the eyelid alone. |
| OB-05 | crash | `dist / acuteness * 6` with acuteness 0 is a divide fault (#DE) in the exe. | `faithful/fudger.js` | Guard acuteness 0. |
| OB-06 | visible | An AlignReq dry run (simulation) advances the layered animations by n frames as a side effect. | `faithful/alignreq.js` | Save/restore the layer frames around the dry run. |
| OB-07 | latent | Nested Save/RestoreEnvironment: the inner restore deletes the save, so the outer restore puts nothing back. Stack objects are shared between clones (notes/alignreq.md). | `faithful/alignreq.js` | A real save stack. |
| OB-39 | visible | Cat front-leg chains are rooted at the **back** paws (42/41), so the first segment is the back-paw→front-paw vector. | `faithful/pose.js` (`tools/ballz_shape.py`); ballz_geometry.md §5 | Root them at the shoulders, as the dog's are. Check how it looks first: the art may rely on it. |
| OB-40 | latent | Extend Body/Face: when the two balls coincide (L = 0) the raw difference is added unscaled instead of nothing. | `faithful/pose.js` (`tools/ballz_shape.py`) | Skip when L = 0. |
| OB-41 | visible | A frame blend mixes the **raw** frame A, not the layered input, so a blending pet loses its diff layers' position changes. | ballz_geometry.md (the blend); no single marker site yet | Blend the layered frame. |
| OB-42 | visible | Paint balls get neither PreRotation nor the pet scale. | ballz_geometry.md; no marker site yet | Apply both. Check how it looks: painted spots may sit differently. |
| OB-530 | visible | A paint ball without `front` is centred from the rect the last frame left in its record, and PaintBallInfo::CalcBounds 0x0044F450 truncates the centre (L+R)/2 toward 0: the same pose may be drawn a pixel apart, by what was drawn before. | `tools/render_ballz.py` PaintBall.calc_bounds = `faithful/render.js` PaintBall.calcBounds | Set the rect to {0,0,size+1,size+1} on every Update. |

## Shell, settings, files

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-08 | visible | Settings: "Warn About No Breed" is one registry value name for two fields (+0x173, +0x174). On save +0x174 overwrites, on load both get it. | `faithful/shell.js` DlgGlobals; shell.md | Two value names. |
| OB-09 | visible | WM_DISPLAYCHANGE: `shl+0x294 += h` (should be `= +0x28C + h`), so the shell rect grows with each display change. | shell.md (window procedure); the port has no display-change handler | n/a in a browser; a resize handler must recompute, not add. |
| OB-10 | visible | Pet creation sets `PetzInfo+0x5BBA1 = 0` after the breed's vslot 0x448 set it to 1, so Bunny's and Pig's flag (no breeding) is lost. | `faithful/petinit.js`; shell.md (new pet) | Set the default before the breed hook. |
| OB-11 | latent | PetSavedColorInfo::StreamIn trusts the file's counts: overflow on a crafted file. | `faithful/petfile.js` | Bounds-check the counts. |
| OB-12 | visible | Loading a behaviour descriptor: DataValue::operator= copies the spread only when the bool is 0, so a bool entry loads with spread 0; a .pet file does not round-trip byte for byte. | `faithful/petfile.js` asLoaded; shell.md | Copy the spread always. |
| OB-25 | visible | The birth dialog calls SetName **also after Cancel**, with whatever the name buffer holds. | `tools/born.py` (birth dialog; the JS side is in the dialog flow); notes/newborn.md | Keep the default name on Cancel. |
| OB-60 | visible | Petz > Restore Original Colors stores the pet ids by stage index but numbers the menu items by how many were added, so a host character before another pet shifts every later item onto the wrong (or a stale) id; more than 10 pets + mice run past the short[10] id array 0x641E30 into its count 0x641E44. | `faithful/restorecolors.js` preparePopupMenuOnStage | Store the id at the item's index; size the array. |

## Brain: goal manager, filters, plans

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-13 | visible | TrimGoals deletes every other slot from the first match, not every match. | `faithful/goalmanager.js` trimGoals | Delete each match. |
| OB-14 | visible | GoalNesting and GoalPutToBed build an AdjMatch they never use and call FindSleepToy on an empty list, so they never find a bed themselves (only with a passed-in sp1). | `faithful/goalfilters.js` | Pass the match list. Changes behaviour noticeably: pets would seek beds. |
| OB-15 | dead | `sp2 == cursor ? 0x62 : 0x4B` runs after sp2 became g_EmptySprite: always 0x4B (ChewOnSprite, PlayWithSprite, RideOnSprite, SharpenClawsOnSprite, SniffSprite, StalkAttackSprite); AffectionToCursor's sprite attitude likewise. | `faithful/goalfilters.js`; notes/goalfilters.md §5 | Test before clearing sp2. Raises those goals' priority with the cursor. |
| OB-16 | crash | Filters dereference NULL: GroomCapturedSprite / Nurse / PutToBed call GetIsNewborn on a NULL dependent; Sleep likewise; SinkDrink reads the name before its NULL test; several read g_ShlGlobals+0x30 after a NULL test. Port: 0. | `faithful/goalfilters.js` | Keep the port's 0. |
| OB-17 | visible | GoalWatchObject's Filter has no gate, priority 0x4B, and always overwrites sp2. | `faithful/goalfilters.js` goalWatchObjectFilter | Gate it like its siblings. |
| OB-18 | visible | GenericFindToyMatch keeps the favourite toy when percentChance(25) **fails** (75 %, meant 25 %). | `tools/goalfilters.py` generic_find_toy_match = `faithful/goalfilters.js` | Invert the test. |
| OB-19 | visible | `HasState(DV(50, 0), 4)` is `50 & 4` = true, so SuckleSprite always takes its 500 branch when event and sprites match. | `faithful/goalfilters.js` / `faithful/goalsolo.js` | Test the state, not the bits of the value. |
| OB-20 | visible | StalkAttackSprite, SinkDrink, DigUpSprite: AmIOK (which draws a random number) runs before the cheap tests, so a Filter that cannot fire still consumes the RNG. | `faithful/goalfilters.js` | Reorder. Invisible except to RNG parity. |
| OB-21 | visible | PlanTrickSlideOnWall status 0 tests `abs(r - 0x40)` for both walls; the right wall should be `r + 0x40`. | `faithful/goaltricks.js` | `r + 0x40` for the right wall. |
| OB-22 | crash | FindAFetchProp calls vslot 0x360 on a possibly NULL sprite. | `faithful/goaltricks.js` | NULL test. |
| OB-23 | crash | LearnTrick has no bounds check on (tier × 5 + gesture) × 3 + pick; the port logs `unported` outside the 120 rows. | `faithful/goaltricks.js` | Bounds check. |
| OB-24 | visible | The newborn dock plan's step 0 resets its retry counter +0x58, and step 11 retries via step 0, so the dock is retried for ever. | `faithful/goalinfant.js`; notes/infant.md | Reset the counter only on entry. |
| OB-26 | visible | StopAnySocialDiversion clears +0x48D0 and then compares the head-tracking sprite +0x3384 with the just-cleared pointer: in effect a NULL test. | `faithful/goalsocial.js`; notes/goalsocial.md | Compare with the old value. |
| OB-27 | dead | PlanCircleTogether 0.0 draws PickFrom2(0x1B, 8) into +0x3D84 and overwrites it with 5 at once (the draw still consumes the RNG). | `faithful/goallove.js`; notes/goallove.md | Keep the pick. |
| OB-28 | visible | PlanLookAtLover's initiator looks with PlayUAction4(0x1D6, 0, sp2, sp2): sp2 twice, where its siblings pass (sp1, sp2). | `faithful/goallove.js` | (sp1, sp2). |
| OB-29 | visible | Locomotion's angle table index is `a - 256` above 0x80 but `-256 - a` below -0x80 (a sign slip). | `faithful/locomote.js` | `a + 256` below. |
| OB-30 | visible | SetTerritoryMarking's "oldest" scan compares a kept time with the next slot's *token* word, so it replaces the wrong marking when both slots are full. | `faithful/goalexec.js`; notes/goalexec.md | Compare times. |
| OB-31 | visible | A ledge goal puts +0x4AF0 at `((R - L) / 2, T + 0x28)`: half the width, not the centre (missing `L +`). | `faithful/goalledge.js` | `L + (R - L) / 2`. |
| OB-32 | visible | The newborn crawl aims at the raw ball 0x10 where its siblings map the ball (MapFromUBall); the index is species-specific. | `faithful/goalinfant.js` | Map the ball. |
| OB-50 | latent | GoalReactToSound mode 1 makes the toy words' UAction 0x192 a *plan* number: out of range. | `faithful/goalvoice.js`; voice.md | Do not promote it. |
| OB-57 | visible | A toy word ("get the ball", ...) ignores which toy was named: every toy word searches adj 2 == 0x1A (Diamond / Doubloon / Shell). | `faithful/goalvoice.js`; voice.md | Match the named concept's toy. |
| OB-58 | dead | `0x10 > step && step >= 0x18` (0x0050018E) is never true: a dead reward. | `faithful/goalexec.js`; notes/goalexec.md | Probably `||`, or `<= 0x10`; read the intent first. |
| OB-62 | visible | PlanCarryPet's step 0.0 resets the dock tries +0x58 (0x004F2B9F). A second CarryPet that starts with a2c = 0 while the mother already holds the baby redocks: the four-try limit at 2.3 (0x004F2E4C) never trips, so the newborn's wriggle lasts until a dock happens to end with the baby within 15 px of the mouth it hangs from (the dock state is checked against the original under Unicorn: `emu_tests.py carrydock`). With the case in the scene the EnterPetDoor goal under it normally ends it; without one it need not end (seeds 1, 12, 20, 21). | `faithful/goalinfant.js` planCarryPet; notes/pet2.md | Keep the count across restarts, or skip the dock when the pet is already held. |
| OB-220 | visible | StatePerformLocomote tests twice whether a clumsy pet's head hits the case; the second test (0x004C4076) asks GetBallPoint for ball 10 itself where the first maps it with MapFromUBall(10), so it may test another part of the pet. | `faithful/locomote.js` hitsCase; notes/behave.md | Map the ball. |
| OB-221 | visible | A toy that spurts from the shelf (SpurtFromShelf 0x00523B30; the full shelf's call 0x0055D9CA) gets a random -128..127, meant as 256ths of a turn, in +0x3BE0, which is in radians: an arbitrary direction. | `faithful/caseshelf.js` spurtFromShelf; notes/behave.md | Scale by pi / 128. |
| OB-222 | withdrawn | (Not a bug: PlanGivingGifts 13.2 is run by the receiver, whose own +0x58 does not count the gift just given yet, so entry +0x58 is that gift. Do not subtract 1.) | `faithful/goalmore.js` planGivingGifts | None. |
| OB-223 | visible | AssociationMatrix::DeleteSpriteKey (a pet leaves in the Adoption Center) moves the forgotten sprite's values to the NULL sprite's key, but where both have a value for a goal it adds the values' indices, not the values, and stores the sum at the goal's index. | `faithful/personality.js` deleteSpriteKey; notes/behave.md | values[a] += values[b]. |
| OB-270 | visible | PlanNaughtyMakeAMess 2.3 / 5.3 goes back to the walk when the dock fails. A pet beside the case whose draw rect lies across the case's edge from the toy's (IsSpriteJuxtaposedWithShelf1 differs for the two) is refused by StateBounceDock (0x00497716: UAction 1, step status 4) though the walk counts as arrived, so it walks to where it stands and docks again, for ever, until something else interrupts it. | `faithful/goalmisc.js` planNaughtyMakeAMess | Give the toy up after a few refused docks. |

## Pet handling, carrying case, scenes

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-33 | visible | Carrying: this pet's ball at the **carrier's** MapFromUBall(3) index minus its ball 2 (cat and dog indexes differ). | `faithful/pethand.js` | Use the carried pet's own map. |
| OB-34 | visible | Dropping a pet: the landing value `v` (the throw speed) is overwritten with `dx` (`ebx := dx`) for medium speeds. | `faithful/pethand.js` | Keep the speed; read the disassembly first. |
| OB-35 | visible | An idle look case falls through: LookAtUser is followed at once by LookForward, so the look at the user never shows. | `faithful/pethand.js` | `break`. |
| OB-36 | data | Sprite_Door::SetOpen pushes the group "OpenA" for state 1, which CASEDOOR.flm does not have, so nothing plays. | `faithful/petcase.js` | Push the existing group. |
| OB-37 | visible | The case's ledge is ToyzA's raw bounds, without the case's offset. | `faithful/petcase.js` | Add the offset. |
| OB-38 | crash | `FindPetById(+0x4904)` is dereferenced unchecked (two sites of the case; also EnterBackyard 0x0053048B, StatePreExitPetDoor 0x004A17F7, StateExitPetDoor 0x004A31A3 and 0x004A32DB, for a carried pet that is gone). | `faithful/petcase.js` | NULL test. |
| OB-47 | visible | The area accelerators (Ctrl+B Beach … ids 11009..11017) go straight to the area and skip the travel transition the menu plays. | `faithful/gotomenu.js` | Play the transition (or keep it as a fast path: a QoL call). |
| OB-48 | visible | South Seas Island places a sprite with a *height* (`R[3] - R[1] - 50`) as its y. | `faithful/scenebeh/South_Seas_Island.js` | `R[1] + ...`; check the look. |
| OB-59 | visible | GetIsAdult 0x00556C80 between ages 12 and 30 is false when `(rand()>>2)%100 < (age - 12) * 5.5556`, so an older pet is *less* likely to count as adult. | `faithful/petsensors.js` getIsAdult | Compare with `100 - ...` (or `>=`). |
| OB-61 | crash | FixShouldIBeDeleted's partner lookup 0x0054A700: a flagged pet whose +0x4904 partner id matches no pet calls vslot 0x68 on NULL. | `tools/sceneanim.py` fix_should_i_be_deleted = `faithful/sceneanim.js` (a 'bug' event, the pet alone is freed); notes/pets3.md §3 | Skip a missing partner. |
| OB-640 | visible | CheckForPetToComeOut 0x0056EC60 runs in a TransitionArea (XxxTrn) too: DoDrawFrame 0x0056F3C0 does not ask where the player is, and GetShlMode is Area's (2). LoadPetz 0x0055E9E0 puts the pet into g_CurrentArea, the passage, where StatePreExitPetDoor 0x004A15B0 finds no door (no MoveCase in RealGoToArea 0x0052A2A0) and returns every frame; RealExitArea 0x0052A3B0 has no HidePetz. The pet stays in the passage: unseen, out for the game (the case shows its name, its item in Pick A Pet is grey, LoadPetz finds it in g_PetSpriteList and returns false, also when the game chooses it again by itself), until the program is started again. Seen in the running original (2026-12-31, ArabiaTrn). | `tools/petcase.py` check_for_pet_to_come_out = `faithful/petcase.js` checkForPetToComeOut; `faithful/oberon.js` exitArea | Let nobody out in a TransitionArea, and let +0x368 and the frames 1 / 0x38 / 0xE wait meanwhile. |
| OB-641 | crash | A spray bottle keeps a plain pointer to its mist (+0x3C70). Cleanup Area (CleanUpPlaypen 0x0055E0B0) deletes what cannot be saved, the mist in the air too, and nobody clears the pointer: the next RunClicksDropped 0x00580AB0 or SetShouldIBeDeleted 0x00580BC0 of the bottle uses freed memory. Seen in the running original (2026-12-31): letting go of the bottle is an access violation in Host::AddAlpo 0x0053E570, called by MoveAlpoToHere. The port: no fault, the bottle sprays nothing any more. | `tools/toybeh/_sprite_spra.py` run_clicks_dropped = `faithful/toybeh/_sprite_spra.js` runClicksDropped | Put a mist that has a bottle into the Crib instead of deleting it. |
| OB-642 | visible | A button of the case that is held on setting off for a far place and let go of on the way: the case is not in the TransitionArea, so Sprite_Case::RunClicks 0x0055CE30 never sees the release and +0x3CBC stays 1. The next press on it makes that 2 (`++`): it acts at once, on the press, and +0x3CD0 (`++`, never taken back) leaves it drawn one frame too deep for good, once more for each such time. For a pet's icon that frame is past the end of its strip: Draw 0x0055F200 -> DrawFilmstripImage 0x00440020, GetBounds 0x0043F770 has no upper clamp. Read only, not tried in the running original nor in the port: what is drawn then is not known. | `tools/petcase.py` Case.run_clicks = `faithful/petcase.js` click | Let go of a held button, without its action, when the mouse button was up in the frame before (+0x2DB). |

## Script VM, formats, voice

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-43 | visible | LNZ version ≤ 1 with a texture: the lookup indexes `ballTexture` by the *texture number*, not the ball, and replaces the ball's texture with the result. | `faithful/lnz.js`; lnz.md | Index by ball. Changes old breeds' looks. |
| OB-44 | latent | SkipToEndOfLoop does not count startBlockListen (0x5A) in its nesting, so a listen block inside a skipped loop miscounts the nesting. | `faithful/scriptvm.js` | Count it. |
| OB-45 | visible | The layer-rotation opcodes (0x40000032 / 0x4000005D) read their argument from the MAIN stack instead of the stack being scanned. | `faithful/scriptvm.js` | Read the current stack. |
| OB-46 | latent | Filmstrip GetCommentCount returns 1 when no later frame has the end-of-group flag. | `faithful/filmstrip.js` | Return the real count. |
| OB-49 | latent | Voice: the engine reports the flat phrase position, GetConceptForPhrase looks up the parse counter; they differ when one concept's groups are not consecutive (never in the shipped files). | `faithful/voice.js`; voice.md | Moot once the modern version has its own recogniser interface. |
| OB-150 | latent | MSVCIRT `istream::getdouble` 0x780A4D46: an `e` without exponent digits (`1e,`, `1e+`) is put back with `sputbackc(buffer[i])`, which stores the byte one past the last char read (stale stack of operator>>'s 28-byte buffer) into the stream; the next read sees that byte instead of the `e` / sign. No shipped LNZ / CLZ number has it. The port keeps the stream's own char (PORT). | `faithful/lnz.js` / `tools/lnz.py` readDouble; lnz.md §3 | Put back `buffer[i-1]`. |
| OB-151 | latent | `istream::getdouble`: a 28-char number sets fail and then writes the NUL terminator at `buffer[28]`, one byte past operator>>(double&)'s buffer. The port only sets fail. | `faithful/lnz.js` / `tools/lnz.py` readDouble | Stop at 27. |

## Toys and closet items

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-51 | visible | A rolling ball's heading class is clamped with `max(n, 3)` instead of `min`, so it is always 3 (only UsedG/UsedH play); angle ≥ PI gives 4, which indexes past the table. | `faithful/toybeh/_sprite_ball.js`; notes/toys_A.md | `min(n, 3)`: the ball rolls in all directions. |
| OB-52 | data | Pirate Flag: states 2/3 push "Resting" (not in the strip); state 4 pushes "FlappingLarge" on the wrong strip. | `faithful/toybeh/Pirate_Flag.js`; notes/toys_A.md | Push existing groups / switch strip first. |
| OB-53 | data | Snake Basket: the PopOut countdown +0x3C74 is never set, so "PopOut" never plays. | `faithful/toybeh/Snake_Basket.js`; notes/toys_D.md | Set the countdown. |
| OB-54 | data | Tortoise: the right-facing strip names WalkToStand "ToStand", so facing right the push is a no-op. | toybeh tortoise; notes/toys_D.md | Accept either name. |
| OB-55 | data | Planted seeds: entries 4 and 5 of the Planted table are "PlantedDE" / "PlantedDF" (no such groups). | toybeh seeds; notes/toys_E.md | Use the existing names. |
| OB-56 | visible | A clothes item's InitToyExtraCode pushes `ecx` (the divisor 0xB) as the index, writing adj[11]. | notes/clothes.md; closet code | Push the intended index. |
| OB-63 | visible | Sprite_Stol::RunUpdate 0x00581790: a stool not resting (carried or falling) sets both its ledges to (pp.l-1, pp.b-1, pp.r, pp.b), a strip along the whole playpen bottom (AddInHostExtraCode uses a single corner pixel), so the pets' GetLedgeList sees a ledge across the floor. | `faithful/toybeh/_sprite_stol.js` runUpdate | A one-pixel or empty rect, as AddInHostExtraCode. |
| OB-64 | latent | Area::RemoveLedge 0x00527610: a ledge not in the list gives index -1 and the whole list shifts down. | `faithful/ledges.js` removeLedge | Return when not found. |
| OB-65 | crash | Sprite_Stol::RemInHostExtraCode 0x00581430 deletes the stool's ledges while sprites stand on them (shelved, Cleanup); their +0x367C keeps pointing at the freed Ledge (the port reads its last rect). | `faithful/toybeh/_sprite_stol.js` remInHostExtra | Clear the standing sprites' ledge first. |
| OB-66 | visible | Carrot InitToyExtraCode 0x10001820: `orientation ? table[o] : table[4]` restores a saved orientation 0 as UsedBE. | `faithful/toybeh/Carrot_Seeds.js` | `table[o]`. |
| OB-67 | data | Carrot dtor 0x10001240: "Carrot IDTotal Key" is never reset and records are never deleted, so every shutdown appends one record per nose and the start-up search takes the oldest record at a location; "Carrot IDCurrent Key" is written as 0 and read by nothing. | `faithful/toybeh/Carrot_Seeds.js` destroy | Rewrite the records from 0 at each save. |
| OB-68 | data | Carrot RunClicksDropped 0x10001D4A: a drop off the nose pushes "GrabbedB" as the dropped group, not the strip's "DroppedB". | `faithful/toybeh/Carrot_Seeds.js` runClicksDropped | Push DroppedB. |
| OB-69 | data | Music Box: the dog's downloaded frames `_DOG_MBOX_H1.bhd` / `_DOG_MBOX_H10.bdt` are version 14 files (the engine wants 15: `_LoadBallzHeader` 0x00427070 logs "File %s is corrupt" and throws XApex error 9), so the dog's LoadDownloadedScripts (loadFrames true) always fails: a dog never gets the Music Box dance, its MusicBox goal just ends. Cats (no frames) dance. | `faithful/toybeh/Music_Box.js` patchDownloadedScripts, `faithful/ballz_data.js` BallzHeader; notes/mbox.md | Ship version 15 files (re-save the dog's BHD/BDT), or accept 14 when its layout is the same. |
| OB-160 | visible | Treasure Chest quit with its lid open: SaveToyz stores the open frame's draw rect, the chest is loaded closed (EOpen 0) and its first frame is centred on that rect, 9 px left and 18 up of where it stood, while what lies in it keeps its own saved rect (the hold point does not move, so FixRects 0x10001C60 moves nothing): opened again, a small toy inside is behind the chest's front, and cannot be seen. From the code (Host::SaveToyz 0x0053DE60 / LoadToyz 0x0053DB60, Filmstrip::Update), not observed. | `faithful/toybeh/Treasure_Chest.js` loadToyz | Save the closed frame's rect. |
| OB-170 | visible | Coal: RemInHostExtraCode hands the grabbed group through unchanged (NULL = "GrabbedA"), so a middle or big lump taken by a pet shows the smallest lump while held; the cursor's pick-up (RunClicksGrabbed) names the right one. | `faithful/toybeh/Coal_Bag.js`; notes/toys_I.md | Pass the size's Grabbed group. |
| OB-171 | no | The Red Toy Car's beep is saved as "<name> <id>'s Beep" and read as "<id>'s Beep": the choice is never restored after a quit | faithful/toybeh/Red_Toy_Car.js; notes/toys_I.md | Pass |
| OB-172 | no | The Surprise's bubbles: the wind's angle is meant to be kept within [-PI, PI] but the code compares the wind's strength (never beyond PI), so the angle is never wrapped (no visible effect) | faithful/toybeh/Surprise.js; notes/toys_I.md | Pass |
| OB-173 | visible | The Yellow Cat Dancer's pom-pom should be set swinging when its stick is moved: the code compares the stick's draw point with itself (0x005765BF, 0x005765C3), so only holding the pom-pom moves the phase | faithful/toybeh/Yellow_Cat_Dancer.js; notes/toys_I.md | Keep last frame's draw point and compare with it. |
| OB-174 | visible | The Xmas lights should blink at their own speed (+0x3C7C, 1 to 5), lit for a while in between (HangingB): the counter is compared with its limits the wrong way round (0x10002103, 0x1000218C), so it turns at once and every light blinks at the same pace; "BlickOffA" (0x1000214D) is also a misspelling of the strip's BlinkOffA | faithful/toybeh/Xmas_Light_Box.js; notes/toys_I.md | Turn the counter when it reaches the limit; push BlinkOffA. |
| OB-175 | visible | A light or ornament writes and deletes its "HungKey / ColorKey / PhysicalKey" only while it is saveable: one saved on the wall, loaded and then hung on a tree leaves them behind, and a later one that gets the same id comes up with the old colour | faithful/toybeh/_sprite_xmas.js; notes/toys_I.md | Delete the keys once they are read. |
| OB-176 | visible | An Xmas Tree with nothing on it writes no record at a quit and takes no number, but at the next start every tree reads one in turn: with two trees the bare one can get the other's lights and ornaments | faithful/toybeh/Xmas_Tree.js; notes/toys_I.md | Save under the tree's session id. |
| OB-177 | visible | What an Xmas Tree makes while the area's list is loaded takes the free session ids, also those of toys further down the list: these get a new id and lose what was kept under the old one (a wall light falls down, a treat box's own list) | faithful/toybeh/Xmas_Tree.js; notes/toys_I.md | Reserve the ids of the list first. |
| OB-178 | visible | The Gypsy Circus wagon shelves keep their toys under a session id from the same range as the pets' ids (3000 on): when a pet is adopted or leaves, the shelves are another host, what was put on them is gone and they are filled afresh | faithful/scenebeh/Gypsy_Circus.js WagonShelves; notes/toys_I.md | A fixed name for the shelves' list. |
| OB-179 | visible | A toy host put on the wagon shelves loses its own state when the area is left: the shelves are deleted and their toys with them, which deletes the Paint Can's colour and every box's own list, so it comes back in its first colour and with its first contents | faithful/scenebeh/Gypsy_Circus.js WagonShelves.kill, faithful/toybeh/_toy_host.js freed | Save the children's lists and keys as at the shutdown. |

| OB-90 | latent | XSex::SetBallTextureAndColor 0x00463560 / DoMixSpot 0x00464040 / AddPaintBall / MixInPaintBallsFromGroup: a fur trait without a base ball (traits[t].base -1) reads baseColor[-1], the dword before it: color[511]. | `faithful/xsex.js` / `tools/xsex.py` baseColorAt | Skip the trait (or use the ball's own colour). |
| OB-92 | latent | XSex::MixTongueColor 0x00463C80: an ancestor without a tongue ball gives SetMyTextureInfo(-1) (the rotate byte read 0x14 bytes before ball 0's: the texture vector's pointer); the line loop runs to the ancestor's line count over the XSex's specs. | `faithful/xsex.js` / `tools/xsex.py` mixTongueColor, textureInfo | Skip when there is no tongue ball; loop to the XSex's count. |
| OB-93 | data | XFurInfo::ChangeFurColorArea 0x00445DC0 (from XSex::ChangeColorArea): records {the ball's present trait, ball} instead of the new area, so a spotted ball is written as an exception ("-ball") of its old fur trait in [Fur Color Areas]. | `faithful/xsex.js` / `tools/xsex.py` changeColorArea | Record the new area. |

## The shell's pictures (notes/shellbits.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-210 | visible | CreateHeadShot 0x0054F0E0 makes room for a carried baby's portrait by moving the mother's picture sideways; the copy loop (0x0054F5A4) stops one column early, so the leftmost column of the pet is lost. | `faithful/headshot.js` addBaby; `tools/headshot.py` add_baby | Copy every column. |
| OB-211 | visible | The strip the moved mother left behind should be blanked, but the loop (0x0054F66C) writes one pixel per row, one column too far: the old right edge of the mother stays beside the baby. | `faithful/headshot.js` addBaby; `tools/headshot.py` add_baby | Blank the whole strip. |
| OB-212 | latent | ~Sprite_Pict 0x0057C340 means to delete "PictFile" for a frame with the default picture, but compares the name's first byte with 0x2F30 (the character constant '/0' for '\0'): never equal, so an empty value is written for every frame and poster. | `faithful/sprite_pict.js` saveValues; `tools/sprite_pict.py` save_values | Test for '\0'. |

## Mice (tools/mice.py = faithful/mice.js)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-140 | latent | MouseSprite::DoMouseDangling 0x00548370 (enter) reads the holder's (+0x3DA4) id +0x3698 for PushScriptElements before it tests the holder for NULL; every way into Dangling (RunClicks, WaitInHole's +0x3DA9, Flee with a pet captor) sets a holder first. | `faithful/mice.js` doDangling; notes/mice.md | Test the holder first. |

## Growing up (tools/lnz.py = faithful/lnz.js, tools/petsensors.py = faithful/petsensors.js)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-180 | latent | Linez::Copy's XFurInfo copy (0x0044DF88..0x0044DF9A) fills `[Spot Factor]` +0x90 from `[Marking Factor]` +0x8C, so the working Linez of every pet has the marking factor twice (the genetics read the adult's, not this copy). | `faithful/lnz.js` average; notes/growth.md | Copy +0x90. |
| OB-181 | visible | Linez::Average mixes a ball's paint list, or the add balls, only when child and adult have as many; else the adult's stay as they are at every age (hosts CH-WESTHOST, SD-SNOWHOST; mixed pets). The original only logs a warning. | `faithful/lnz.js` average | Match entries, fade the unmatched. |
| OB-182 | visible | A `[Move]` only the child or only the adult has is kept whole at every age instead of fading in or out (Bulldog 4 / 6, Labrador 51 / 40 moves). | `faithful/lnz.js` _averageMoves | Scale by the weight. |
| OB-183 | visible | Project balls are paired by index; when the two lines name other balls the child's is dropped and the adult's amount is mixed with 100 (2 in the Bunny). | `faithful/lnz.js` _averageProjects | Pair by balls. |
| OB-184 | visible | When a pet's age changes (HandleBiorhythms, or `UpdateLinezFileStuff` at its initialisation) the working Linez is made again from the loaded ones: clothes put on since the pet was loaded vanish (their items are gone, not dropped) and its fatness goes back to 50 until the hunger biorhythm changes. | `faithful/petsensors.js` updateLinezFileStuff | Carry the worn clothes and the fatness over. |
| OB-185 | visible | The same call reloads the paint from PetzInfo+0x9C0, which only SavePetzInfo writes: paint since the last save is lost on a birthday. | `faithful/petsensors.js` updateLinezFileStuff | SaveChangedColors first. |

## Text drawn into the picture (tools/textdraw.py = faithful/textdraw.js)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-200 | visible | XDrawPort::XDrawText 0x00414CF0 calls DrawTextA without DT_NOPREFIX: an `&` in a pet's name (the name filter 0x00597910 lets it through) is measured but not drawn, and underlines the next character, on the carrying case and the heart. | `faithful/textdraw.js` prefix; notes/draw_text.md | Add DT_NOPREFIX (or double each `&`). |
| OB-241 | visible | TreeWndProc 0x00482670: after the first WM_SIZE a resize of the Family Tree window changes the scroll ranges but not the positions, so the tree can stay scrolled past its end or off centre. | `tools/petdialogs.py` = `faithful/petdialogs.js` TreeView.size; notes/petdialogs.md | Clamp or re-centre the positions on each resize. |
| OB-242 | visible | DrawNextNode 0x00482470: a mixed-breed ancestor that is no longer adopted shows its primary breed; an adopted one shows "Mixed Breed". | `tree_node` / `treeNode` in the same files | Use the record's purebred flag. |
| OB-243 | visible | WinMenu::DoWMMeasureItem 0x00476B10 measures the selected pet item without the margin of 10 the others get. | `menu_item_size` / `menuItemSize` in the same files | Add the margin to both. |

## The tips bar (tools/banner.py = faithful/banner.js)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-230 | visible | BannerSprite::AddBannerDataToBArray 0x0052D5F0 adds a line only at its newline: a last line without one is lost. One message of each of the Brown, Clear and Green Message Bottles never comes up (5 of 6, and the bottle's `rand() % count` is over 5). | `faithful/banner.js` parseEvents; notes/banner.md | Take the last piece too. |
| OB-231 | visible | The Glasses' BEVENT line lacks the tab between its text and the `X`: every number moves one place, its place number is -1 and GetCanIShowThis 0x0052DC80 never shows it (it also takes the place of an event waiting). | `faithful/banner.js` canShow; res/Clothes/Glasses BEVENT_CLOT_GLASSES.txt | Parse a line whose library is a number as text without it (drop the `X`). |

## Scenes at each visit, the draw rect log (notes/sceneleft.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-250 | visible | The Beach's hermit crab and Wild West's tortoise are kept as raw pointers: KillTempAlpo deletes the toy wherever it is by then, out of the carrying case too, and again (a dangling pointer) if it was deleted before. | `tools/scenebeh/Beach.py` keep_toy, `tools/scenebeh/Wild_West.py` = faithful/ | Delete only what is still in the area; clear the pointer. |
| OB-251 | visible | The fifth name of the South Seas treasure table (0x10007190), "Pirate Skull", lacks ".toy": the hole of that visit stays empty. | `tools/scenebeh/South_Seas_Island.py` = faithful/ bury_treasure | Add the extension. |
| OB-252 | visible | The Kitchen's window B and the Family Room's window get the same session id (GetNewSessionID(1000), the second TEMP sprite of either area) and share the registry value "Window <id>'s Open": each is found open or shut as the other was left. | `tools/scenebeh/Kitchen.py`, `Family_Room.py` = faithful/ | One id each. |
| OB-253 | latent | FixRects of the Wicker Basket, the Surprise and the Marble Vase moves the children by (draw point - log[0]'s centre) when "moved" is set; the log is per frame, "moved" per SetDrawRect: a second move in one frame counts the first way twice (read, not seen in the cases). | `tools/toybeh/_sprite_bask.py` follow_log = faithful/ followLog | Remember the rect of the last FixRects. |
| OB-254 | visible | Sprite_Bask / Sprite_Pres (2) and Sprite_PLid (3) mean to go into the case after the other toys, but their GetCleanUpOrder lacks AlpoSprite's `const` and so overrides nothing: Cleanup Area takes a basket or the Surprise in as any toy. | `tools/shellmenu.py` clean_up_playpen = `faithful/shellmenu.js` cleanUpPlaypen | Give them the orders 2 and 3. |
| OB-260 | visible | The mouse button is sampled once per 30 ms frame from a flag the messages set and clear: a click pressed and released between two frames is never seen. | `tools/sceneanim.py` prepare_draw_frame = `faithful/sceneanim.js` prepareDrawFrame; `faithful/mouseinput.js`; notes/input.md | Latch a press until a frame has seen it (as the double click's flag does). |
| OB-261 | visible | A button let go while a dialog or menu is up stays down: the first frame after it sees a new press (the Paint Can's colour menu opens again if the cursor is still on the can), and the button counts as held until its next click. | `tools/sceneanim.py` modal / release = `faithful/sceneanim.js`; `faithful/mouseinput.js` up | Take the release anyway, or read the button's state when the dialog goes. |
| OB-262 | visible | The second press of a double click arrives as WM_LBUTTONDBLCLK, which clears the button: it picks nothing up and presses nothing. | `tools/sceneanim.py` dblclick = `faithful/sceneanim.js`; `faithful/mouseinput.js` down | Set the button too. |

## Pet files, custom scenes (notes/menus.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-290 | visible | Petz > Copy of pet A over pet B's file in the Adopted Petz folder: UpdateAdoptedPets 0x0048C180 makes a second pet named B of it; both save into B.pet, and the first B is lost with the next save. | `tools/petimport.py` update_adopted_pets = `faithful/petimport.js` updateAdoptedPets | Refuse the name of another pet in DoCopyPetDialog. |
| OB-291 | visible | A mother's file put into the Adopted Petz folder by hand: her child's LoadInfo is a copy of the mother's, breed included, until the game is started again (a renamed copy sets it right). | the same, `own_breed` / `ownBreed` | Set the breed there too. |
| OB-292 | visible | A custom scene's outlines (switches, surfaces) have no line back from the last point to the first: left of an outline the Editor did not close, clicks count as inside. Outline::GetIsInside, Editor.env 0x10001A70. | `tools/userscene.py` inside = `faithful/userscene.js` | Add the closing segment. |
| OB-293 | rare | A custom scene's horizon line that does not span the window: the columns it does not cover get whatever the stack held (Editor.env 0x10003990; the port: 0). | the same, horizon_map / `horizonMap` | Extend the end points to the edges. |
| OB-294 | visible | Leaving a custom scene while a mouse is at home in one of its mouseholes deletes the mouse for the rest of the session: ~Mousehole (Editor.env 0x10004D60) deletes its Sprite_Lair, whose ~Host 0x0053CB20 deletes the children. | the same, kill_holes / `killHoles` | Move the mice to the first lair before. |
| OB-300 | visible | A session that ends without PetzApp::Cleanup (a crash, a Windows shutdown) before the first clean quit leaves every host empty for good: Host::InitFillOnce 0x0053CDE0 writes "OnceOnly" at the start, the list of toys is written only by ~Host 0x0053CB20. Rooms and case shelf stay bare. | `tools/caseshelf.py` init_fill_once = `faithful/caseshelf.js` initFillOnce; the page guards itself (`faithful/toyguard.js`) | Save the lists after the first fill and now and then. |
| OB-301 | visible | Toys buried in a hole are gone after a quit: ~Host writes them under "Host Hole 2000's AlpoInfo", but LoadToyz 0x0053DD7B makes the hole again without loading its list (and all holes share the id). | `tools/caseshelf.py` load_toyz_area = `faithful/caseshelf.js` loadToyzArea | Give each hole its id back and load its list. |

## Who a pet is, its removal (notes/pets3.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-280 | visible | PetSprite::AmIYourSibling 0x004C7940 compares the parents' AncestryInfo *pointers*; every pet has its own clones of them (CloneAncestry), so brothers and sisters never recognise each other. | `tools/goalsocial.py` = `faithful/goalsocial.js` | Compare the parent records' GUIDs, as AmIYourFather / Mother do. |
| OB-281 | latent | SetHostCharacterInfo of the five travel DLLs (Arabia 0x10001F30, Wild West 0x10004460, ...) saves the four bytes of the host's PetzInfo *pointer* under "... DogHostInfo Key" / "... CatHostInfo Key", not the PetzInfo; nothing reads the keys, so a host is a new pet each time. | `tools/hostchar.py` area_set_host_character_info = `faithful/hostchar.js` | Save and reload the PetzInfo, so the same host comes back. |

## The stage's draw port (notes/render.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-310 | visible | The Yarn Ball's Draw 0x100017A0 tests its clip rect, in window coordinates, against the draw port's bounds (0, 0) .. (W + 256, H + 256) without the origin (128, 128): the thread is not drawn while the clip reaches over the left or top edge of the window, but is over the right and bottom ones. | `tools/scene.py` draw_thread = `faithful/scene.js` drawThread | Draw it always, clipped. |
| OB-311 | rare | XDrawLine(LineRenderBlock*) 0x0043D800 clamps a line's corners into the draw port instead of clipping the line: a neck, limb or tail that reaches more than 128 pixels out of the window bends. | `tools/render_ballz.py` draw_line_lrb = `faithful/render.js` drawLineLrb | Clip the spans. |
| OB-330 | latent | XFurInfo::DoParse 0x00444C20 builds the kept XFurInfo with +0x8C in both factors (0x00444E70..0x00444E9A), so `[Spot Factor]` is lost and the `[Marking Factor]` used twice. No shipped LNZ has either line, and only Parse names the two tags: nothing writes them. | `tools/lnz.py` _parse_fur = `faithful/lnz.js` _parseFur | Copy +0x90. |

## Endless sniffing, hops that turn too little (notes/loops.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-320 | visible | PlanSniffSprite 0x00506720 step 2 (one sniff in five) walks round the toy with +0x3D7C = -1, so the walk never arrives (0x004C31AB asks for a speed <= -1), and tests its timer (plan ticks/14 >= 15) only in phase 2, after an arrival: the dog circles until another goal takes slot 0 or the toy is taken. | `tools/goalexec.py` plan_sniff_sprite = `faithful/goalexec.js` planSniffSprite | Test the timer in phase 1 (2.1), as PlanMarkTerritory 1.1 does. |
| OB-321 | visible | StateBounceToRotation 0x00498650 wants the exact rotation when its hop ends, but the dog's hop aims for 10, 7 or 15 frames (DOG.scp action 288, scripts 0..2): turns of 103..109 or 123..128 units of 256 (7 frames: 59..69 and most above 82; 15: 127, 128) overshoot and stop short, the step fails, and with it e.g. a dog mother's nursing (PlanNurse 2.0). | `tools/goalexec.py` state_bounce_to_rotation = `faithful/goalexec.js` stateBounceToRotation | Set the rotation at the end, or accept a few units. |
| OB-340 | visible | PlanCarryPet 0x004F2B20 step 4 asks whether anything holds the sprite to carry the other pet to: GetSpriteHoldingSprite1 answers NULL for "nobody" (0x005268CF), the plan compares with g_EmptySprite (0x004F2F34, 0x004F3180), so every destination counts as held: the pet never carries the other to it, but to the pet door or a random point. | `tools/goalinfant.py` _held_or_contained = `faithful/goalinfant.js` heldOrContained | Compare with NULL too. |

## Leftover stand-ins (notes/leftovers.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-350 | visible | With "Only Sound in Front", CDxSound::MuteAll 0x0040CF20 sets every buffer to 0 mB (full volume) when the game comes to the front again, not to the volume it was played at: quiet looping sounds are loud after a visit to another window. | `tools/xsound.py` mute_volume = `faithful/xsound.js` muteVolume | Give each voice back its own volume. |
| OB-351 | visible | PlanDig 0x004F5A50 beside the case: StateBounceDock 0x00497716 refuses while only one of the dog and the hole is over the shelf, step 2.3 tries again until step ticks / 14 > 10: the dog fidgets about 150 frames and gives up (the rule of OB-270). | `tools/goalmisc.py` plan_dig = `faithful/goalmisc.js` planDig | Fail at the first refusal, or pick the hole away from the case. |

## The goal choice (notes/filters.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-360 | visible | GoalFierceInfant::Filter 0x004DA9F0 wants a pet that carries a dependent, but the goal's byte +0x19 (may be chosen with a dependent) is 0, so SearchGoals passes it over for exactly those pets: the goal is never chosen. | `tools/goalfilters.py` = `faithful/goalfilters.js`, FierceInfant's filter | Set the byte. |
| OB-361 | - | Withdrawn: not a bug. The list Personality::GetFavoriteSprite 0x004CD3E0 searches (g_Oberon+0x4C) holds every AlpoSprite, not only the pets, so there are favourite toys. | - | - |

## The states under emulation

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-370 | rare | GetOtherPetSprites 0x00531C50 fills a list and answers a bool; HandleBiorhythms (0x004BB98A, 0x004BBA35) and StateGimmeSpace (0x004A6B98) take the answer for the list's length: with three pets or more out (a baby, a host) only the first other pet's courtship moves on, and only it can be too close by the second look. | `tools/petsensors.py` handle_biorhythms, `tools/pethand.py` state_gimme_space = `faithful/petsensors.js`, `faithful/pethand.js` | Loop over the whole list. |

## The replaced stand-ins

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-390 | visible | CharacterSprite::IsSpriteInStrongContainer1 0x0052EF40 means to ask whether the sprite's host is a hole (adj 2 == 0x10), but 0x0052F088 asks the asking pet itself: false for every pet, so what lies in a hole counts as within reach unless the hole's EOpen is 0. | `tools/spritesearch.py` is_sprite_in_strong_container = `faithful/spritesearch.js` isSpriteInStrongContainer | Ask the host. |
| OB-391 | visible | PlanLureMouse::Execute 0x004FC5B0 computes the waiting point (GetPointNearMouseHole) before it draws the hole (PutUtilityAtMouseHole), so the cat waits beside the hole of the time before (the first time: beside wherever its utility sprite stood). | `tools/goalsolo2.py` = `faithful/goalsolo2.js`, PlanLureMouse | Draw the hole first. |
| OB-410 | visible | (Only through the draws.) LnzInfo::Mate's list of the breeds in the two zygotes' looks (0x00544200) is meant to hold each breed once, but the test of pfvector::_find 0x00544F80 is for 0 instead of for -1: only the first breed is left out when it comes again, every other one is in the list as often as it occurs. A PetSprite is made for each entry (up to 44) and draws a rand(). | `tools/genetics.py` build_phenotype = `faithful/genetics.js` buildPhenotype | Append only when _find gives -1. |
| OB-411 | visible | PetSprite::DeliverOffspring 0x0051BBA0 fills the newborn's trick memory (InitNewPetSprite, 0x0051BFB7) before InitPetSprite has set its species (+0x3ACC, GetAdjValue(1)): a puppy born in the game gets the cats' tricks. | `tools/born.py` deliver_offspring = `faithful/born.js` deliverOffspring | The breed's species for the trick table. |
| OB-412 | visible | XPhenotype::AppendAncestor 0x00451900 looks for an ancestor it has already by the LNZ name asked for (`Ac.lnz`), but an ancestor has the name of the file that was loaded, `raw_Ac.lnz` when there is one. The Alley Cat and the Poodle are the breeds with a raw_ file: they come into a mixed pet's ancestors once for every trait taken from them, so their markings and spots count several times. | `tools/genetics.py` append_ancestor = `faithful/genetics.js` appendAncestor | Compare with the raw_ name. |
| OB-450 | visible | TranslateBreedName 0x0053EEF0 turns the old names of a Petz II breed into English ones, but leaves "Scottish Terrier", which Petz 4 calls "Scottie": such a dog is always "breed missing" and moved away or refused. | `tools/oldpets.py` translate_breed_name = `faithful/oldpets.js` translateBreedName | Map it to Scottie. |
| OB-451 | visible | LoadAV2Pet 0x005563C0 hands a Petz II pet's 200 attitudes to AssociationMatrix::Load 0x004CE700, an empty function: the pet has forgotten everybody and every toy. | v2_petzinfo = v2Petzinfo | Read them (oldpets.md 1). |
| OB-452 | visible | A Petz II pet fixed up while the Adoption Center is the area gets its coat from a drawn seed instead of its own (+0x4C). | fix_up_v2 = fixUpV2 | Always its own seed. |
| OB-453 | visible | ImportAPetzII 0x00540DA0 reads into 65000 bytes: a file that long or longer is refused with an error text about a command's length. | import_a_petz2 = importAPetz2 | A buffer of the file's size. |
| OB-454 | visible | _findNearestRampColor 0x005404E0 takes the ramp found for a Dogz 1.0 colour for a place in the palette. (Not seen, because of OB-457.) | nearest_ramp_color = nearestRampColor | Use the ramp's first colour. |
| OB-455 | crash | ReadLnzColorInfoRaw 0x00540560: a line without a number where one is due, the other section still to come: the stream has failed and the loop never ends (the game hangs). The port ends the reading. | read_lnz_colors = readLnzColors | Stop at any stream error. |
| OB-456 | visible | GetDogColor / GetCatColor compare the pet's colours with its breed's by memcmp with their number, not their bytes: a pet painted only beyond the first quarter of its balls counts as not painted. | _import_color = importColor | n * 4 bytes. |
| OB-457 | visible | PetSavedColorInfo::ImportPetzIColor 0x0042D360 sets the flag +1 with which LoadChangedColors 0x0042CF40 shows none of the colours: a Dogz or Catz 1.0 pet always comes in with the breed's ordinary coat. | import_petz1_color = importPetz1Color | Leave +1 clear (then OB-454 shows). |
| OB-458 | visible | CreatePet 0x00542310 puts a seed chosen per breed, for the old game's look, into the pet (+0x3E14, 0x00542810); InitPetSprite's PetzInternals::Init 0x0054CD80 clears it: the coat's variation is drawn. | create_pet = createPet | Set it after Init. |
| OB-459 | crash | A Petz II file with a session id below 100 (at the start -1 is replaced; put into the folder or imported during the game -1 too): AlpoSprite::FixSessionID 0x00521190 gives its sprite another id, so the pet is not found among the adopted and LoadPetzInfo 0x0051BA00 takes it for a new one, nor is it saved. In the Adoption Center it only loses what it had (limits, tricks, times, sex, coat seed and number drawn anew); in a playscene InitTrickMemory asks an adult's attitudes, which it does not have, and the game crashes (0x004CD918). The port then goes on with the new pet's values. A pet not adult yet comes through a playscene too, made anew the same way, its coat seed included (LoadLinezFileStuff 0x0051A96D). | `tools/petinit.py` NewPet.unfound, first_seed = `faithful/petinit.js` unfound; fix_up_v2 = fixUpV2 | Look for the LoadInfo's own id. |

## The areas inside the exe (notes/playpen.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-460 | visible | In the Desktop the save port is a copy of the screen (XStage::FillStage 0x004693A0 mode 3) and there is no tile port to restore it from: what a stacked sprite draws into it stays when the sprite moves or goes. | `tools/xstage.py` = `faithful/xstage.js`, the save port in mode 3 | Keep a second copy of the picture and restore from it. |
| OB-461 | visible | In the screen saver without the wallpaper the stage fills the draw port with one colour instead of copying the save port (XStage+0xB4), but stacked sprites are drawn into the save port only: they are not to be seen. | `tools/xstage.py` = `faithful/xstage.js`, +0xB4 | Fill the save port once and copy it. |
| OB-462 | rare | Petz 4.scr's Slide Show (0x00401E59) takes `rand % (window - picture - margin)`: a photo exactly that large divides by zero (PORT: 0), a larger one is put partly outside. | `tools/exeareas.py` crand = `faithful/exeareas.js` crand | Scale large photos; at least 1. |

## The whole pet

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-400 | crash | PetSprite::ILoveYouMom 0x0051E6D0 looks for the mother (+0x4906) and never tests for NULL (0x0051E725 reads NULL+0x3D54): a nursling that is out without its mother and is stroked or picked up. The port does nothing there. | `tools/goalinfant.py` i_love_you_mom = `faithful/goalinfant.js` | NULL test. |

## Births (notes/birth.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-510 | visible | DoBirthDialog 0x00481800 and DoGrowingUpDialog 0x00480BC0 write the new name into the adopted list's LoadInfo only (0x00481938, 0x00480D28), not into the live pet's own copy (+0x369A): the case's label (Sprite_Case::Draw 0x0055F348) shows the breed's name with its number until the pet is loaded again. | `tools/born.py` rename_entry = `faithful/born.js` renameEntry | Rename both copies. |
| OB-520 | visible | DoRenamePetDialog 0x0047EFE0 does the same (0x0047F18C): the case's name tag of a pet that is out keeps the old name until the pet is loaded again (seen in the running original). | `tools/shellmenu.py` do_rename_pet_dialog = `faithful/shellmenu.js` doRenamePetDialog | Rename both copies. |
| OB-540 | visible | CShlGlobals::SavePetsLeftOut 0x00454CC0 asks only for pets (PetzMatch 0x00454F40), not whether they are adopted: a travel host that is there at the quit goes into "Pets in Playpen" with its session id. The next start takes the last id that is not 0 of the first two (0x0056E5D1), finds no such pet, and CheckForPetToComeOut draws one (a neglected pet, or any) instead of the pet that was left out. Seen in the running original. | `tools/petmodule.py` save_pets_left_out = `faithful/petmodule.js` savePetsLeftOut | Leave out pets with +0x3E18 set. |
| OB-550 | latent | An error met inside a frame is shown after it (`WarnErr_Message*` 0x00470B50, 0x00470CB0, 0x00470D60: request 6; `WarningMessageWithShutoff` 0x00471460: request 7), but its number, strings and title are kept in one set of statics (`theirError`, `theirErrorParamString1/2`, `s_ErrorCaptionID`, `s_ErrorIndex`): of two errors in one frame the first is never seen and the second comes twice. No frame of the game is known to meet two. | `tools/oberon.py` warn_err_message, `faithful/oberon.js` warnErrMessage | Keep the text with the request. |

## The sound lock (notes/version_4_2.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-470 | crash | A streamed sound's thread, CDxSound::doStream 0x0040C020, takes CDxSound::s_CS 0x00639F18 at 0x0040C1C6 and returns at 0x0040C361 without releasing it when it gets the stop or the die event. The next sound call can then wait for ever for the lock (seen in the code only, never observed; what Windows 95/98 does with a lock whose thread has ended is not known here). Sounds of 3000 or more by CWave +0x120 (data bytes * 1000 / sample rate) are streamed, 0x0040B53E. Fixed in 4.2 (0x0042F631). GPlay 0x0040D760, GPause 0x0040D870, GStop 0x0040D9F0 and GSetEffects 0x0040DB50 leak it too, but nothing calls them. | n/a: a browser has no such threads, no marker site | Release the lock before the return. |

## Whole pets in a session

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-480 | rare | PlanBeOnLedge::Execute 0x004F1688 means a cat that wants to sit on a ledge to choose among all of the area's, also those marked as not for pets (+0x29 == 0: the Kitchen's [728,88,891,93]), but gives the flag as Area::GetLedgeList 0x00527670's second argument; that reads only the third (0x005276C5), which is false. Such ledges are never chosen. | `faithful/goalledge.js` planBeOnLedge | Give it as the third (then check that the ledges are good to jump on). |

## The Area DLLs' own goals (tools/areagoals.py)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-490 | dead code | Snow Scene's goal "snowscene_watchSnowman": its Filter wants a toy whose adjective 2 is 0x2E (0x10004A04) and, two lines on, 0x2F (0x10004A19): never true, so no pet ever goes to look at the snowman. | `tools/areagoals.py`, `faithful/areagoals.js` snowman filter | `0x2E or 0x2F`, and port the Execute 0x10004B30. |
| OB-491 | dead code | Back Yard's goal "backyard_distantDogBarking": its Execute asks for the actions of `_dog_backyard.scp`, which is in no library on either CD: the load fails, the goal ends at once, and the dogs never answer the distant dog. | same files, dog execute | Play a bark action the dog has. |
| OB-492 | visible | Snow Scene's run-and-slide: the slide's angle +0x4BA4 is in 256ths of a turn but goes to fcos / fsin (0x10005780, 0x1000578E) as radians, so the pet slides in an unrelated direction. | same files, slide state | Multiply by 2 pi / 256. |
| OB-493 | visible | A Siamese travel host (Arabia) has the plain cat's scripts, and so its voice: the breed's InitBreedSprite (Siamese.cat 0x100011A9) names `si\sb.scp`, which does not exist, for `si\si.scp`; LoadScripts goes on without it. | `tools/hostchar.py`, `faithful/hostchar.js` host_own_scp | Load the breed's own file for hosts too. |

## The screen saver (notes/playpen.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-570 | visible | Petz 4.scr's Slide Show: after a mouse move of less than 2 pixels WndProc sets 0x00416855 (0x00401767), and the next WM_CLOSE is dropped (0x0040106C), also the one a key or a click posts: with the mouse just nudged the first key press does nothing. | `tools/exeareas.py`, `faithful/exeareas.js` SlideShow.message | Drop only the WM_CLOSE of a mouse move. |
| OB-571 | fatal | The screen saver's CharacterSprite::GetNewSSProp 0x00531490 picks any of the 343 installed toys and clothes for a pet to bring; 35 of them are clothes only hosts wear, without the "_Away" strip that ToySprite::InitToyResources 0x00567C10 loads all the same. FilmstripHeader_Get 0x0043EC40 throws, and the window procedure's catch 0x00471C75 posts WM_QUIT: about one prop in ten ends the game (the pets are saved). Seen in the running original, r5_showtwo, frame 491. | `tools/goalssv.py`, `faithful/goalssv.js` get_new_ss_prop, Oberon.step | Leave out what has no "_Away" strip. |

## Toys, stand-ins audit

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-580 | subtle | A new butterfly wants every pet in the area to learn about it (Flowers.toy InitToyExtraCode 0x10001540), but the token's sprite is set to the pet itself (0x10001713..0x1000174D): no pet learns of the butterfly, and the reinforcement (2 + 2) goes to the association with no sprite at all. | `tools/toybeh/Flowers.py`, `faithful/toybeh/Flowers.js` init_extra | Put the butterfly in the token. |
| OB-590 | rare | With one product installed (g_ShlGlobals+0x278 0 or 1) LoadAPet 0x00553D90 asks the LoadInfo's type (+0x310, at 0x00553F36) even when the header could not be read, and LoadAdoptedPets (0x00554E0E) and UpdateAdoptedPets (0x0048C1C2) use one LoadInfo for all files: a .pet file that ends inside its header has the type of the file before it, and after one of the product not installed it is passed over without the box "Error Loading Adopted Petz". | `tools/petmodule.py` load_pet_file = `faithful/petmodule.js` loadPetFile | Ask the type only of a header that was read. |

## Clothes (notes/clothes.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-600 | visible | Linez::RemoveXtraBallz 0x0044D2D0, after a garment's balls are taken away, goes on dropping the records at the end that have no body area (0x0044D355..0x0044D37C), without stopping at the pet's own count +0x10: some Alley Cats have such a ball of their own at the end, and it is gone while they wear nothing. Only the count goes down: the next garment with balls (AddXtraBallz 0x0044D0A0 starts at +0x10, the count is the larger one) brings it back. | `tools/clothes.py` remove_xtra_ballz = `faithful/clothes.js` removeXtraBallz | Stop at +0x10. |

## Two pets face to face (notes/goalsocial.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-610 | crash | StartFaceToFaceMaltoscript 0x004EF4C0: the invited pet copies its movement from the other's active goal without asking whether that is still the meeting; a goal just begun has -1. MapFromUAction 0x0051A470 then reads the int before its table: a dog plays the empty action 0 and carries on, a cat gets the address of a string as its action, and PushStoredAction reads far outside memory (0x0045B443). The port fails the cat's plan there; a dog does as in the original. | `tools/goalface.py` state_maltoscript = `faithful/goalface.js` stateMaltoscript | End the invited pet's goal when the other has no movement for it. |

## The Travel Diary (notes/diary.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-620 | crash | A `Travel Diary.dat` that is empty, or says 0 pairs, gives a diary without pages: TravelDiaryDlgProc's WM_INITDIALOG reads NULL+0x1C. The port takes it as no file. | `tools/diary.py` parse_diary = `faithful/diary.js` parseDiary | One empty pair. |
| OB-621 | crash | Delete Pair on the first of two pairs when there are only three pages in all (after Insert or Delete Page) leaves one page: the right side is NULL and its text is read. The port makes the page. | `tools/diary.py` DiaryDlg.delete_pair, init = `faithful/diary.js` deletePair, init | Make the missing right page, as Next does. |
| OB-622 | visible | Add Pair of Pages at End takes the parity the wrong way round (0x00485875): 3 new pages when their number is even, 2 when it is odd. The one too many is neither counted nor saved, but the next Insert Page counts it: a pair more than there should be. | `tools/diary.py` DiaryDlg.add_pair = `faithful/diary.js` addPair | 2 when even, 3 when odd. |
| OB-623 | visible | The dialog's diary is a static set only while it is NULL (0x004849E2) and never cleared. Opened a second time in one run it shows and changes the first opening's diary, but OK writes the one just read from the file: **nothing written after the first opening is ever saved**. | `tools/diary.py` do_travel_diary = `faithful/diary.js` doTravelDiary | Take the new diary at each opening. |
| OB-624 | data | Cancel's question has STRING 5560 as its title, which the exe does not have: the title is empty. | `tools/diary.py` do_travel_diary = `faithful/diary.js` doTravelDiary | "Petz Travel Diary". |

## The Web menu (notes/funpack.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-625 | latent | DoIDM_WEB_FUNPACK 0x00474D10 asks for a registry key that begins with a backslash (0x006225E8). Windows NT, 2000 and all later ones refuse that (error 161), so there the game always says the Web Fun Pack is not installed. The port opens the pages, as the game did on Windows 98. | `tools/shellmenu.py` do_web_fun_pack = `faithful/shellmenu.js` doWebFunPack | Nothing to do in a browser. |

## Voice (voice.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-630 | visible | GoalReactToYesNo 0x004E5B90: after the praise movement 0x193 it runs plan 0x1A Emotional with 1 as the UAction (0x004E5C38), where every other use found of that plan gives a movement of feeling (0x198, 0x1F5, 0x202, 0x12E ...). UAction 1 is standing (cat action 210, dog action 305): the praised pet just stands for a second or two. Probably a feeling's number put where a movement belongs; that is a guess, the stored 1 is not. The eyes are left alone: a30 is -1 (PlanToken::Initialize 0x004B76F0 at the goal's start), and only 0 is EyesSad, 1 EyesMean (0x004F6D82..0x004F6DA5). | `tools/goalvoice.py` goal_react_to_yes_no_execute = `faithful/goalvoice.js` goalReactToYesNoExecute | A movement of delight, e.g. 0x12E as for catnip. |

## The Petz Publisher (Publisher.exe, publisher.md)

| Id | Kind | What | Where | Fix sketch |
|---|---|---|---|---|
| OB-626 | visible | The list of a `.ply`'s files (PlayerFileGenerator 0x0041CC00) is never emptied. Every preview and Finish in one run of the wizard puts the pet and its wallpaper in once more: the file doubles; after picking another pet the first one is still the first in it, and the player shows the first. | `tools/publisher.py` PetPicker.prepublish = `faithful/publisher.js` | Empty the list before filling it. |
| OB-627 | visible | A link address that does not begin with `http://` gets it put in front (0x00415940): `https://x` and `mailto:x` become `http://https://x`, `http://mailto:x`. | `tools/publisher.py` Link.read_control = `faithful/publisher.js` | Only when there is no scheme. |
| OB-628 | latent | Copying the page's files ends at the first one that is missing (0x0042FCA0), without a word: those after it are not in the folder. | `tools/publisher.py` Wizard.write_files = `faithful/publisher.js` | Leave out that one and say so. |

## Without a number

Found in the original too, but with no `[ORIG-BUG]` marker, mostly because they came up while the modern version was made
or because the port has nothing that corresponds. A `CH-` number is the modern version's change in `../changes.md`.

| Kind | What | Modern version |
|---|---|---|
| hang | The game can stop for good when a room is left while a sound plays: CDxSound::doStream 0x0040C020 enters a critical section at 0x0040C1C6 and, when told to stop, returns at 0x0040C361 without leaving it, so the next sound call waits for ever. Seen on Windows 11, going from the Family Room to the Kitchen; not known for Windows 98. | does not apply: no such thread, here or in the faithful version |
| visible | Clothes that cover the same parts come off wrongly in another order than they went on: 0x004032F0 gives back what it found, whatever was put on since. A shirt's colours can stay on the pet until the end of the session. | fixed, CH-01 |
| visible | Pets of other games are refused while only the Adoption Center's own pets are out, which the player cannot put away (0x00541540 counts every pet in the scene). | fixed, CH-06 |
| visible | Eight garments have one line for dogs or cats and one for all, but only the first is ever offered, whoever is out. | fixed, CH-12 |
| visible | A garment whose file is missing is skipped with a line in a log that only the makers had (0x00405580, 0x00405500), and is gone from the pet's file at the next save (0x00405780). | fixed, CH-36 |
| visible | The Travel Diary closes without a question when only the pages shown were changed. | fixed, see OB-624 in `../bug-fixes.md` |
| data | Six templates of the Petz Publisher name pictures in other letters than the files have (`paw.GIF` for `paw.gif`), which Windows forgives and most web servers do not. | fixed, CH-27 |
| latent | MixNumericAllele's nudge of the eye colour is dropped when v + r is 0, so colour 75 is never reached that way (notes/genetics.md). | as in the original |
