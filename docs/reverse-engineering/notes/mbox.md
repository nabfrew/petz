# The Music Box's pet side (downloaded scripts, the DLL's goal / plan / state)

Port: `tools/toybeh/Music_Box.py` = `faithful/toybeh/Music_Box.js`; the engine side in
`tools/scriptvm.py` = `faithful/scriptvm.js` (downloaded scripts), `tools/ballz.py` / `tools/ballz_pose.py`
= `faithful/ballz_data.js` / `faithful/pose.js` (the BHD checks, +0x17C), `tools/goalmanager.py` =
`faithful/goalmanager.js` (DLL plan / state registration), `tools/petbrain.py` = `faithful/petbrain.js` (DLL
states dispatched, +0x338C / +0x3388 / +0x3389 forwarded to the VM, +0x33B0). Labels:
labels.csv. Fixtures: `tools/fixtures_mbox.py` (sceneanim sessions).

## SBehaviorRegistry for DLLs

- InitToyExtraCode 0x10001420 registers, on every init: `Plan(0x71, "MusicBox_plan", 'DEF ')`
  (vtable 0x100068E0) with RegisterPlan 0x004A88C0 -> +0x3C70; `State(0x61FD, 'DEF ')` (vtable
  0x100068D0, RTTI StateMusicMetascript) with RegisterState 0x004A8990 -> +0x3C74;
  `Goal(0x4E95, "MusicBox_behavior", 1, 'DEF ')` with byte +0x18 = 1 (bytes 0,0,1,0,1,0,0,0;
  vtable 0x100068B4) with RegisterGoal 0x004A87F0. The goal's index is not kept.
- The dedupe keys: RegisterGoal uses +0x24 fourcc and +0x28 class. RegisterPlan uses +0x10 fourcc
  and the +8 name pointer. RegisterState uses +0x10 class short and +0xC fourcc. The exe has 109
  goals, 111 plans and 86 states, so the box's goal is 109, its plan 111 and its state 86 (when
  nothing else registered first).
- Port: `GM.register_plan` / `register_state` / `register_goal(.., filter_)`. The lists live in
  `GM.reg_list(run, key)`: the session's `run.statics`, shared by its areas like the global
  registry, else the run's own. Before this change they were per run, and a toy made in one area
  of a session was invisible to the pets of another. A pet's registry takes the DLL entries in
  `search_goals` and in `dispatch_goals` / `dispatch_plans` when an id is past its end.
  `Brain._dispatch` runs a state id >= 86 from the list.
- PORT: as before, only the registrations the port makes count, in run order. Other DLLs' own
  registrations, such as the Plush toys' and the Bunny's 'BUN' plan, are modelled too; before, ids could
  differ from the original's when several DLLs register.

## ScriptSprite downloaded scripts

- **LoadDownloadedScripts 0x00457EA0** (name, loadFrames, libs) runs UnloadDownloadedScripts
  first, then a try block:
  1. If loadFrames: XBallzDataBase::LoadDownloadedFrames 0x00428B40, which is LoadBreedFrames for
     +0x17C.
  2. The .scp resource, its signature strcmp'd.
  3. From the header, only numExt is kept, at [0x33f0] and [0x3022].
  4. [0x33ac] is resized to the record count and the ext matrices are emptied.
  5. Each record gets downloaded = 1:
     - A transition (from != to) sets its cell (TransitionCell 0x0045CD20: base x base in
       [0x33c8], else the ext matrices) to 100000 + [0x338c], the value before any increment.
     - id < the base count replaces that base action.
     - Otherwise it goes to [0x33ac][[0x338c]++].
  6. The pool goes to [0x3390].

  The catch (0x00458352) unloads. The function returns [0x338c] > 0.
- **UnloadDownloadedScripts 0x004583B0** does the following:
  - [0x3389] = [0x338c] = [0x3394] = 0, the ext matrices are emptied, and [0x33f0] = [0x3022] = 0.
  - With base actions, the records are restored from [0x33b8] (LoadScripts' copy) and [0x33b0]
    = 0 (0x0045CF30). The earlier note that the count is not reset was wrong.
  - Only the counts [0x33b0] and [0x3394] become 0: the records and the pool stay in memory. A pet whose state still
    holds a downloaded action when the file goes (a cat, 100008) finds its record as it was and finishes it.
  - +0x17C is deleted.
  - cbs's frame becomes 0 when no library holds it; nbs's frame becomes cbs's when no library
    holds it.
- PushStoredAction / PushLayeredAction index a record as a < [0x33a4] ? base : [0x33ac][a -
  100000] (no bounds check). The pool is [0x3390] when the record's +0x1A (downloaded) is set.
- **actionDone 0x0045DB7D** applies with [0x3389] set and [0x32ec] == 0.
  - A "safe" action is a base action (0 <= a < [0x339c]), not downloaded, with neither ball
    state's frame in +0x17C (`_GetRealData` == +0x17C).
  - If the action is not safe, [0x3388] = 0.
  - On the first safe action, [0x3388] = 1.
  - On the next safe action, with depth 0 and the current stack empty: "#NOTE: calling
    UnloadDownloadedScripts because of m_HasRemoveDownloadActionReqest", then the unload.
  - Otherwise: "#NOTE: safe actions, but stack was not empty".
- GoalManager::UpdateGoals already set the request: [0x3388] = 0 and [0x3389] = 1 once the
  active goal is not +0x3CE8.
- The cat's file has 16 records: ids 100000..100012 and 100013 appended (14), 776 and 825
  replaced. PushCatAction's known-action test uses +0x33B0 = 16.
- The dog's file has 19 records, with transitions 74 -> 20000 -> 74 into the ext pose 20000.

## The dog's BHD: OB-69

`res/Toyz/Music_Box/BHD/_DOG_MBOX_H1.bhd` and `BDT/_DOG_MBOX_H10.bdt` are version 14. Every
other BHD/BDT is 15, except the Auto-Rolling Ball's BALL_A11.bdt, which is 13.

`_LoadBallzHeader` 0x00427070 checks, in this order:
1. version != 15: "###ERROR!  File %s is corrupt.  Verison number is %ld and should be %ld".
2. groups > 499.
3. headerSize != 0xC66.
4. frameHdrSize != 0xE.

Each failure is logged and thrown as XApex error 9. Port: `ballz.XApexError`, the
`faithful/ballz_data.js` XApexError. The old asserts are gone.

LoadAdditionalFrames 0x00428710 catches the error (0x004288A7): it deletes the new XBallzData,
logs "#### WARNING: LoadAdditionalFrames failed:", and rethrows. LoadDownloadedScripts catches
that, unloads and returns false.

So the dog's Execute ends the goal at status 5 after the dl_time stamp, and a dog never dances.
Kept: `[ORIG-BUG OB-69]` in both Music Box twins and ../orig_bugs.md. The id may need
renumbering at merge.

## The goal, plan and state

The full decoding is in the Python docstrings: goal_filter, goal_execute, goal_slot10,
goal_slot14, plan_execute, plan_slotC / 10 / 14, state_execute. The points that matter:

- **Filter.** Context 0 only. Prio is 0x62 for events 0x14/5/6/0x15/4/0xD, otherwise 0x19. The
  history test (< 30 s -> 95 % 0) applies when sp2 is not the cursor or the event is 0x13. The
  weight is att/3 + 1000, which outweighs most goals.
- **Execute** (status 0):
  - It draws first: r < 30, then vslot 0x10, then prio 0x62 -> vslot 0x14, a reaction goal
    (RunAway / Emotional 0x1F1 / Snub / StalkAttack / Bury / Chase / PlayWithSprite).
  - Then the toy's vslot 0x1F0 PatchDownloadedScripts(pet, cat / dog path, isDog). On success:
    +0x3CE8 = the active goal id and the plan = toy+0x3C70.
- **PatchDownloadedScripts:**
  - The pet's index is the last PetzMatch match in the area's list (flags 0).
  - Its time gate is dl_time[i] + 0xB4 < timeGetTime()/17. PORT: timeGetTime = tick * 30
    (petinit.time_get_time), so the first patch needs tick > 102.
- **Plan steps.** 2.0 walk, 3.0 the dance pick (cat 100003/6/8/9/12, dog 100006/9/11/12/15),
  3.1 hold while the box plays (stopped -> 4.0 UAction 1; too little of the pet inside the pen ->
  walk again), 5.0 reward.
- **State.** StateMetascript without cues 8..0x12; cue 6's angle is NormalizeAngle(rot - 0x80).

## Stand-ins (PORT)

- `dl_pet` keeps the pet's sprite id, not a pointer.
- A toy whose behaviour has no `patch_downloaded_scripts` answers false.
- The .scp / .bhd lookups use the DLL's own resource folder only (`Toyz/Music_Box`), which is
  where XFindNamedResource finds them first.

## Fixtures

- `tools/fixtures_mbox.py`, wired into gen_sceneanim_fixtures.py:
  - A Calico (830 frames): the goal at ~312, the dance (state 86) from 334, another goal at ~775,
    the unload ~810.
  - A Bulldog (600 frames): the three log lines at ~585, no dance.
- oberon's "shelf toys: the Music Box opened, next song, closed" changed from frame 207: the
  Calico's MusicBox Filter now draws. It still opens, plays the next song and closes. Only its
  comment was updated.

## Port fixes on the way

Two JS twin mismatches were fixed:

- `faithful/toybeh/Music_Box.js` addInHostExtra read `vars.host_pet`, a Python name. The JS hold
  code sets `vars.hostPet`, so a pet carrying the box never stopped its song in JS. The Calico
  fixture, where goal 0x46 picks the box up at frame 803, showed it.
- The same mismatch was in `faithful/goalexec.js`, where the held sprite's hostedSetDirty never ran.

## TBD

- The Plush toys' registrations and PatchDownloadedScripts (Catz Plush 0x10001A80, Dogz Plush
  0x10001950) are not done. Their Goal Filter / Execute and Plan / State bodies are not decoded
  (only the registration calls are), so registering them would add goals that never fire and
  shift the registry ids. Left as is.
- petsensors `get_love_of` still returns False.
