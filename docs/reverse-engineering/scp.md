# SCP behaviour scripts and the ScriptSprite VM

`*.scp` resources (`SCP` resource type in `Catz 4 Rez.dll` / `Dogz 4 Rez.dll` / `Petz 4 Rez.dll`, and
in the breed `.cat` / `.dog` and toy `.toy` files) hold the **actions** of a sprite. Each action is one
or more alternative **scripts**, and each script is a list of BDT frame numbers and **verbs**.
`ScriptSprite` (source `C:\Petz\Alpo\Source\Engine\XScrSprt.cpp`, vftable 0x0059EFC8 via PetSprite)
loads them, keeps a stack of pending script elements, and pops one frame per game frame.

Tool: `python tools/scp.py FILE.scp [--action N..] [--summary] [--transitions] [--stats]
[--child CHILD.scp]` and `python tools/scp.py --check-all` (all 44 SCP files under `res/` parse
strictly: 5385 actions, 12950 scripts, every script ends in `endPos`, every verb's argument count
matches, every pool word is covered).

Status words: **VERIFIED** (read in the disassembly at the VAs given), **TBD** (not decoded yet).
Field names `[0xNNNN]` are byte offsets into the `ScriptSprite` object.

## 1. File format (VERIFIED, ScriptSprite::LoadScripts 0x004584C0)

| Offset | Type | Content |
|---|---|---|
| 0 | char[0x3E] | `"PFM_[V2.001] (c) 1997 PF. Magic, Inc. Lets not talk about me."` + NUL (string at 0x00620314; strcmp'd, mismatch = XApex error 10) |
| 0x3E | s32 hdr[4] | `numPoses N`, `startPose`, `anyPose`, `numExtPoses`, copied to [0x3016..0x3025] |
| 0x4E | s32 | numActions |
| 0x52 | Action[numActions] | 32 bytes each (below) |
| … | s32 | poolLen (in longs) |
| … | s32[poolLen] | script pool |
| … | char[0x3E] | the signature again (strcmp'd) |

Header values seen: CAT (227, 79, 0, 0), cat breeds (228/229, 79, 0, 0), DOG and dog breeds
(193, 28, 1, 0), MOUSE (11, 5, 0, 0), toys/dirt (3, 1, 0, 0), dog Music Box (193, 28, 1, 1).
`startPose` (hdr[1]) is the "free/neutral" pose: [0x3028] (current pose) and [0x302c] (pose at action
start) are both set to it at load. `anyPose` (hdr[2]) is a wildcard: an action whose `toPose` is
`anyPose` leaves the current pose unchanged, and transitions to/from it are never searched.
Poses `0..N-1` are base poses, poses `20000..20000+numExtPoses-1` are extension poses (toys).

### Action record (32 bytes)

| Off | Type | Field | Use |
|---|---|---|---|
| +0x00 | s32 | id | index into the action table (child/downloaded files: target slot) |
| +0x04 | s32 | nScripts | number of alternative scripts (picked at random) |
| +0x08 | s32 | fromPose | pose the action must start in |
| +0x0C | s32 | toPose | pose it ends in |
| +0x10 | s16 | glue | glue ball for ResetStack (-1 = default); `[0x3014] = (glue == -2)` at actionStart (0x0045D944) |
| +0x12 | s16 | unused | never read: the record readers (LoadScripts / LoadDownloadedScripts, PushStoredAction, PushLayeredAction, actionStart / actionDone, GetNumDialogElements) touch +0x10 and +0x14..+0x1C only; the exe's other word reads of `[reg+0x12]` are all in other structures (Filmstrip, XDrawPort, scene sprites' rects), and the game's DLLs (Area, Toyz, Clothes, breed files, Rez) have none (only the ViaVoice smapi / vtcommon DLLs, unrelated). Set to 1 in CAT 4, DOG 242, PG 3, SD 2 and BD / BN / CH / DH / SC 1 action(s); 0 elsewhere |
| +0x14 | s16 | isTransition | nonzero and from≠to → entered into the transition matrix |
| +0x16 | s16 | dialogRole | 0..3 (3 = none), see actionStart |
| +0x18 | s16 | numDialogElements | returned by GetNumDialogElements 0x0045B3C0 (-1 = none) |
| +0x1A | s16 | downloaded | 0 in files; set to 1 for records loaded from a downloaded file |
| +0x1C | s32 | poolOffset | in longs, into the pool |

### Script pool

Starting at `pool[poolOffset]`, the action's `nScripts` scripts follow each other:
`[len, 0x40000000, element…, 0x40000063]` where `len` counts itself; the next script starts at `+len`.
LoadScripts checks `script[1] == 0x40000000` for every script of every action
("###WARNING corruption (action = %d script = %d)", error 9). The smallest script is
`3, 0x40000000, 0x40000063` (CAT action 0); BONE.scp's only script is
`6, 0x40000000, 0x40000033, 0, 0, 0x40000063` (`sequence 0..0`).

### Parent + child (breed) files (VERIFIED, 0x004587D6..0x00458ADE)

`LoadScripts(parent, child)`: the breed file (e.g. `CA.scp` for Calico) is loaded after `CAT.scp`:
- the child's **header replaces** the parent's (so `numPoses` becomes 228 for most cat breeds);
- each child record with `id < parentActionCount` **replaces** parent action `id`; the others are
  **appended** in file order (they carry ids `parentCount, parentCount+1, …`);
- child `poolOffset`s are rebased by the parent pool size and the pools are concatenated;
- error string if the child fails: `#####WARNING:  Child script file "%s" didn't load`.

Action ids ≥ 100000 (0x186A0) live in a second table [0x33ac] (downloaded actions), ids below in
[0x33a0] (count [0x339c] / [0x33a4]).

### Downloaded scripts (toy add-ons; VERIFIED, LoadDownloadedScripts 0x00457EA0)

Toys ship `_CAT_*.scp` / `_DOG_*.scp` in the same format, with ids 100000+k. On load:
- hdr[3] (numExtPoses) is taken from the file ([0x3022], [0x33f0]) and the two extension matrices are
  resized;
- each record with `id < [0x339c]` replaces that base action (and `downloaded = 1`); others are
  copied to `[0x33ac][id-100000]`, `downloaded = 1`, and the counter [0x338c] is incremented;
- the matrix cell of every transition record gets `100000 + [0x338c]` (the counter *before* the
  increment) — correct for appended records listed in id order, **wrong for replacement records**
  (quirk: the cell points to the next downloaded action instead);
- the pool goes to a separate array [0x3390] (PushStoredAction picks it when `downloaded != 0`); the
  pool is resized to the new file's size, so only one downloaded file is active at a time (TBD whether
  the game ever loads two).
UnloadDownloadedScripts 0x004583B0 restores the backup copy of the base table ([0x33b8], made at the
end of LoadScripts).

## 2. Transition matrix (VERIFIED)

Built at the end of LoadScripts: for every action with `fromPose != toPose` and `isTransition != 0`,
`M[from][to] = actionIndex`. If the cell is already set the later action is ignored ("action %d is the
duplicate"): **the first one in table order wins**. Cell value 0 means empty, so **action 0 can never
be a transition**. Storage: [0x33c8] N×N (base→base), [0x33d4] N×E (base→ext), [0x33e0]
E×(N+E) (ext→any), E = numExtPoses; cell accessor 0x0045CD20 (`to ≥ N` selects the ext column
`N + to - 20000`). `tools/scp.py FILE --transitions` prints it.

### BuildTransition 0x0045A3C0 (out[5], from, to)

Breadth-first by chain length, each level with fixed nested loops over intermediate poses `p`
(order `0..N-1`, then `20000..20000+E-1`); the first hit is returned:
1. `M[from][to]`
2. `M[from][p]`, `M[p][to]`  (loop p)
3. `p1` outer, `p2` inner: `M[from][p1]`, `M[p1][p2]`, `M[p2][to]`
4. `p1`, then `p3` (with `M[p3][to]`), then `p2` — logs "3-deep search"
5. `p1`, `p4`, `p2`, `p3` — logs "4-deep search"
6. else "Failed to find transition", return false.

Each candidate also checks that consecutive records chain (`rec(a).toPose == rec(b).fromPose`). The
middle cells are not zero-checked: an empty cell reads action 0's record (quirk; harmless in practice
because the shorter search already found a path or action 0's poses do not chain). The port must
reproduce the loop order exactly, since it decides which of several equal-length paths is used.

PushTransitionToNeutralPos 0x0045AEE0(target): nothing if `target == [0x3028]`, if
SupressNextAutoTransition flag [0x3015] is set, or if target or current is `anyPose`. If target or
current is `startPose`, it only sets `[0x3028] = startPose` (**no frames are pushed**: the free pose is
reachable from anywhere). Otherwise BuildTransition; on failure it logs "no transition for %d to %d"
and continues with whatever is in out[] (all -1 → nothing). Then `PushStoredAction(out[i], -1)` for
each `out[i] ≥ 0`. PushTransitionToAction 0x0045AFE0(a) = PushTransitionToNeutralPos(rec(a).fromPose).

## 3. Script elements

Every element is a signed 32-bit long:
- `< 0x40000000` (including negatives): a **frame** number (BDT frame index into the sprite's
  animation); executing it shows that frame for one game frame.
- `0x40000000 + v`, `v < 100`: **verb** `v`, followed by `nargs` argument longs.
- An argument (or a frame) may be `0x4000002F lo hi` (**rand2**): a random value in `lo..hi`.

The verb table is exported: `theVerbInfo` 0x0061E630, 100 × `{u32 nargs; char argTypes[10];
char name[34]}`; the code indexes it with `(element*3)<<4` on the **full** element, letting the
0x40000000 bit overflow out of 32 bits (quirk, harmless). Arg type letters: `a` action, `s` frame,
`b` ball, `f` fudger, `o` sprite token, `c` cue bit, `d` sound id, `l` callback code, `#` number.
The complete table is embedded in `tools/scp.py` (`VERBS`).

| v | verb(args) | v | verb(args) |
|---|---|---|---|
| 00 | startPos (marker, script[1]) | 30 | resetFudger(f) |
| 01 | actionDone | 31 | resumeFudging(f) |
| 02 | actionStart(a) | 32 | resumeLayerRotation(#) |
| 03 | alignScripts | 33 | sequence(s,s) |
| 04 | alignBallToPtSetup(b,#,#) | 34 | sequenceToEnd(s) |
| 05/06 | alignBallToPtGo / Stop | 35 | sequenceToStart(s) |
| 07 | alignFudgeBallToPtSetup(f,#) | 36 | setBlendOffset(s,s,b) |
| 08 | blendToFrame(s,s,#) | 37 | setFudgeAimDefaults(f,#####) |
| 09 | cueCode(c) | 38..3B | setFudgerDrift/Rate/Target/Now(f,#) |
| 0A | debugCode(#) | 3C/3D | setHeadTrackAcuteness / Mode(#) |
| 0B/0F | disable/enableFudgeAim(f) | 3E | setLayeredBaseFrame(s,#) |
| 0C/10 | disableSwing / enableSwing(o) | 3F/40 | setMotionScale(#) / (s,#) |
| 0D/0E | doneTalking / doneTalking(#) | 41 | setReverseHeadTrack(#) |
| 11/12 | endBlock / endBlockAlign | 42 | setRotationPivotBall(b) |
| 13/14 | glueScripts / glueScriptsBall(b) | 43..53 | sound verbs (§6) |
| 15/16 | interruptionsDisable / Enable | 54 | startListening |
| 17/18 | lookAtLocation(Eyes)(#,#) | 55 | startBlockLoop(#) |
| 19/1A | lookAtRandomPt(Eyes) | 56 | startBlockCallback(l,#) |
| 1B/1C | lookAtSprite(Eyes)(o) | 57 | startBlockChance(#) |
| 1D | lookAtUser | 58 | startBlockDialogSynch |
| 1E/1F | lookFoward(Eyes) | 59 | startBlockElse |
| 20..26 | null0..null6 (skip 0..6 args) | 5A | startBlockListen |
| 27 | playAction(a,#) | 5B/5C | stopFudging / suspendFudging(f) |
| 28/29 | playActionRecall / Store(a,#) | 5D | suspendLayerRotation(#) |
| 2A/2B | playLayeredAction(a,#,#[,s]) | 5E..60 | tailSetNeutral/RestoreNeutral/Wag (args skipped) |
| 2C/2D | playLayeredActionCallback(l,a,a,#,#[,#]) | 61 | targetSprite(o,#,#,#) |
| 2E | playTransitionToAction(a) | 62 | throwMe |
| 2F | rand2(#,#) (value token) | 63 | endPos (terminator) |

## 4. Random numbers (VERIFIED) — two generators

**MSVCRT `rand()`** (IAT 0x0059741C): `holdrand = holdrand*214013 + 2531011; return
(holdrand >> 16) & 0x7FFF`. Global, shared with the whole game. Seeds (`srand`): Randomize
0x0046BAA3 / InitMath 0x0046BAC5 use `timeGetTime()/17` (`* 0xF0F0F0F1 >> 36`); LinezCache uses
saved seeds (0x0040F104/0x0040F7EE/0x0040F8C2, its own +0x104 field); XSex::DoMixSpot 0x004640BB.
Because the seed is the clock, the port cannot reproduce the exact sequence of a given session; it
must reproduce the **formula and the call order** (TBD: which seed call is the last before the pets
load).

**Per-sprite ScriptRand table**:
- InitScriptSprite 0x00457710 (at 0x004577AB) allocates [0x33f8] (0x258-byte XMemory) and fills
  [0x33f4][0..149] with `rand() >> 2` (150 calls).
- LoadScripts (called later, PetSprite::InitPetSprite 0x0054D662 after InitScriptSprite at
  0x0054D0FE) sets the index [0x2dc0] = `(rand() >> 2) % 150`.
- ScriptRand 0x00457E70 (always inlined, the exported copy has no callers): `if (idx >= 150) idx = 0;
  return table[idx++];`
- The table is never refilled; it cycles every 150 draws. CloneCopy 0x00457180 copies [0x1cc..0x3070)
  so the simulation in PetSprite::GetBallPointAfterSimulation (SaveEnvironment 0x00457510 /
  RestoreEnvironment 0x00457540) **restores** the ScriptRand index, but **not** the global `rand()`
  state.

Who uses which:

| Consumer | RNG | Formula |
|---|---|---|
| PushStoredAction / PushLayeredAction with scriptIdx -1 | ScriptRand | `idx = ScriptRand() % nScripts` (an explicit index is also `% nScripts`) |
| `rand2` as argument of sequence/sequenceToEnd/sequenceToStart (resolved in PushScript 0x0045BBC0) | ScriptRand | `lo + ScriptRand() % max(1, hi-lo+1)` (ReadNextScriptNumber 0x0045BB50) |
| any other `rand2` (frames, verb args such as `playAction(a, rand(1,7))`): pushed raw, resolved when popped by Stack::ResolveRand 0x00468B50 | `rand()` | `r = hi-lo+1; if r >= 0: lo + (rand()>>2) % max(1,r); else: hi + (rand()>>2) % r` (C `%`: result ≥ 0, so `hi..lo-2`) |
| startBlockChance(p) | `rand()` | true if `(rand()>>2) % 100 < p` |
| actionStart, dialogRole 2 with the other pet in state 5 | `rand()` | coin flip 3/4 |
| lookAtRandomPt(Eyes) | `rand()` ×2 | x then y over the screen rect (g_ShlGlobals+0x2ac..0x2b8) |
| soundPlayN / soundQueueN | `rand()` | `(rand()>>2) % count` over the args ≥ 0 (not drawn when [0x32ec] ≠ 0) |
| HandleCallbacks code 0 (PetSprite 0x0051B250 → AlpoSprite::percentChance 0x00520D10) / ScriptSprite 0x0045C750 codes 0 (chance) and 1 (coin) | `rand()` | |

`rand2` tokens are 3 longs on the stack; Stack::Skip counts them as one argument (3 longs).

## 5. The VM

### Stacks (VERIFIED, class Stack 0x00468960..0x00468D50, vftable 0x0059A26C)

Fields: +0x90 count, +0x94 capacity, +0x98 cursor, +0x9c data; +0x84 saved-cursor depth with
cursors at +0x5c+4·depth (used to peek ahead and rewind); +0x88/+0x8c saved pose/action (stack list).
Methods: InitStack(cap), Skip(n), ResolveRand, Compress 0x00468BC0 (move unread elements to the
front), InsertElement(val, pos), SaveState/RestoreState.

Sizes by InitScriptSprite mode: 0 → 6 main + 5 layer stacks, capacity 5000; 1 → 2 + 2, 5000;
2 → 1 + 0, 1000 ([0x2d4c] cap, [0x2d50] main count, [0x2d54] layer count). Main stacks at
[0x3400+4i], the current one at [0x3418], stack-list depth [0x2d64]; layer stacks at [0x341c+4L].

**Stack list** (nested plays): PushStackList 0x0045A360 saves [0x3028]/[0x3030] into the current
stack's +0x88/+0x8c, depth++, empties the new current stack and sets `[0x3028] = [0x302c]`.
PopStackList 0x0045A320 reverses it. A finished inner stack returns to the outer one.

### Pushing

- **PushScript 0x0045BBC0** (vslot 0xA4; script*, count, Stack*): Compress, then copy elements
  until `endPos` (or `count` elements). Expansions: `sequence a b` → frames a..b (ascending or
  descending, inclusive); `sequenceToEnd a` → a, a+1, … up to and including the first frame whose raw
  BDT frame header u16 at +0xC has bit 0x2; `sequenceToStart a` → a, a-1, … up to the first frame with
  bit 0x1 (GetRawFramePtr; jump tables 0x0045BE98/0x0045BEAC). Their rand2 args are resolved now with
  ScriptRand. Everything else (verbs, args, rand2 tokens, `startPos`) is pushed raw.
- **PushScriptElements 0x0045BEE0** (vslot 0x90): varargs (≤ 30) up to 0x40000063 → PushScript on
  the current stack.
- **PushStoredAction 0x0045B400** (vslot 0xAC; action, scriptIdx): pick the script (§4), pool =
  `downloaded ? [0x3390] : [0x33c4]`, then push: PushTransitionToNeutralPos(rec.from);
  `actionStart(action)`; the script body (from `script[1]`, i.e. starting with `startPos`);
  `alignScripts, actionDone`. If `rec.to != anyPose`: clear [0x3015] and set `[0x3028] = rec.to`
  (the pose is updated at **push** time, so a following PushStoredAction transitions from there).
  Returns the script index used.
- **PushLayeredAction 0x0045B230** (vslot 0xB8; action, scriptIdx, repeat, layer, baseFrame):
  [0x2d90+4L] = repeat (≠ 0 required), [0x2d7c+4L] = action, push `setLayeredBaseFrame(baseFrame,
  layer)` + the script on layer stack L; [0x2d68+4L] = max(0, …).

### PopScript 0x0045D830 — one game frame (VERIFIED)

Called by PetSprite::PopScript 0x0054F090 (vslot 0x484) at most once per global frame counter
(g_ShlGlobals+0x360 compared with [0x3e1c]), from the State*::Execute functions; also by MouseSprite
states, Sprite_Dirt::RunUpdate, ToySprite3D.

1. AdvanceToNextBallState 0x00459210 unless [0x2d49]; clear [0x2d49] and the cue words
   [0x3068]/[0x306c].
2. Loop: if the current stack is empty, PopStackList while depth > 0, else stop (no new frame).
   Read the next element (rand2 → ResolveRand). A **frame** (handler 0x0045FA10) sets the next
   BallState frame `[0x31b8] = frame` and **ends the loop** — unless an `alignScripts` is pending
   ([0x2d60]): then the frame is applied immediately (MoveFrameRect, CheckAlignment: if the rotation
   delta exceeds 6 it is added to [0x31f8] and normalised; MoveFrameRectBall(glue);
   AdvanceToNextBallState(0)) and the loop continues to the next frame. **Verbs** execute and the loop
   continues (dispatch: byte table 0x0046054C → dword table 0x0046045C, 60 handlers). Unknown verbs go
   to HandleSoundVerb, which logs "verb %d not recognized" for non-sound ones — this is where
   `interruptionsDisable/Enable` (0x15/0x16) end up: they are only markers for ResetStack.
3. Frame end (0x0045FB67): [0x2f94]++ (frames played in this action), [0x3258] = pivot ball [0x304c];
   if the stack is now empty, `[0x3028] = [0x302c]` and result bit0; head tracking (bit1 if the target
   is in the focus rect); motion scale; reset-blend list (below); eye tracking; UpdateSwing;
   **layers**; UpdateFudgers; alignment / MoveFrameRect(Ball) / ProcessAlignRequest;
   DoLocationClipping (vf+0xE4); CheckForFootstepCues([0x3068]) (vf+0xF0); SetDrawRect; if bit0, push
   `alignScripts`; InitializeAlignRequest / InitializeThrowRequest if requested. Returns the flags.

**Layers** (per layer L with a non-empty stack, once per frame): run elements until a frame. Only
cueCode, resume/suspendLayerRotation (-1 = this layer), setLayeredBaseFrame (frame -1 = peek the
layer's next frame), startBlockCallback, startBlockElse and the sound verbs do anything; all other
verbs are skipped by their nargs. A frame sets `[0x3280+4L] = frame`, `[0x326c+4L] = base`. When the
layer stack empties: `repeat--`; if still > 0 the action is pushed again (998 is turned into 999, i.e.
999 = forever); else the layer is cleared (-1). [0x3294+4L] = rotation flags.

**Reset-blend list** ([0x2df0] count n, [0x2df4] i, frames at [0x2df8..], max 100): after a hard
reset, the frames that were still pending are blended out: each frame
`blendFrame = list[i++]`, weight `[0x3248] = i*100/(n+1)`; at i == 1 the offset comes from
GetRawOffset and n is clipped to GetNumFramesRemainingInCurAction.

### Verb semantics (handlers in PopScript)

- **actionStart (0x0045D944)**: [0x3030] = action, [0x2f94] = 0, [0x3014] = (glue == -2); if
  `from != anyPose`, [0x302c] = from. If the dialog state [0x1d8] is 0, by dialogRole: 0 → 3,
  1 → 4, 2 → opposite of the other pet's state (5 → coin flip 3/4), 3 → 0.
- **actionDone (0x0045DAC5)**: [0x302c] = to (if ≠ anyPose); at stack-list depth 0: [0x1d8] = 0 and
  wake the other pet if its state is 2; [0x3014] = 1, [0x214] = 1, pivot [0x304c] = -2;
  remove-download-action request handling; [0x3030] = -1.
- **doneTalking / doneTalking(#)** (0x0045DF95 / 0x0045DF6C — the arg is ignored when executed):
  this pet's own [0x1d8] = 0, then the other pet's (GetSpritePtrFromGenericType(3))
  StopWaitingForOtherPet 0x00459A40 (vslot 0xA0)(this).
  **startListening**: [0x1d8] = 2.
- **Blocks** (openers 0x0045DCB5, table 0x004605C0; common code 0x0045DEE2): loop(n) → cond n;
  callback(l,#) → HandleCallbacks(l, #); chance(p) → §4; dialogSynch → if the other pet is in
  state 3/4: StopWaiting, mine 3→1 / 4→2, cond 0, else wait loop 999; else → cond = !cond (of the
  last block at this depth); listen → wait loop 999 + [0x1d8] = 2. cond 0 → SkipToEndOfLoop 0x0045C8B0;
  else depth++ (max 10, "loop nesting overflow"), count [0x2f98+4d], start cursor [0x2fc4+4d],
  cond [0x2fec+4d]. SkipToEndOfLoop counts nesting for 0x55..0x59 but **not 0x5A startBlockListen**
  (quirk) and stops after the matching endBlock(Align).
- **endBlock / endBlockAlign (0x0045EA10)**: if depth > 0: count-- unless 999; if > 0 jump back to
  the block start (Align also sets glue = GetGlueBall(-1)); else depth--.
- **playAction / Recall / Store(a, n) (0x0045E4C5)**: peeks a following doneTalking/doneTalking(k).
  If n > 0: PushStackList, then n × PushStoredAction(a, idx) with idx = -1 (a fresh ScriptRand pick
  per repetition) or, for Recall, the stored index [0x33fc][a] for all n (none stored → logs
  "Recalling script without storing" and uses -1); Store then records the last index via
  SetLastScriptIndex 0x004591F0 on itself and on the other pet, so the partner can Recall the same
  alternative. Each PushStoredAction pushes its own transition from the pose left by the previous one.
  doneTalking → pushed after the actions (if n == 0 a PushStackList is done first anyway);
  doneTalking(k) → InsertElement(0x4000000D) k frames before the end (WalkFramesBackwards 0x0045C7A0).
  Finally, if n ≠ 0, PushTransitionToNeutralPos([0x3028]) (0x0045E892) — always a no-op, because its
  target is the current pose (dead code, keep the call order only).
- **playLayeredAction(a, rep, L[, base]) (0x0045DFBB / 0x0045E059)**: PushLayeredAction(a, -1, rep,
  L, base or -1). **…Callback(l, a1, a2, …) (0x0045E125)**: HandleCallbacks(l, 0) ? a1 : a2.
- **playTransitionToAction(a) (0x0045E47F)**: PushStackList + PushTransitionToAction(a).
- **blendToFrame(a, b, pct) (0x0045FAC5)**: [0x31b8] = a, blend frame [0x3244] = b, [0x3248] = pct;
  ends the frame like a frame element.
- **setBlendOffset (0x0045E324)**: GetRawOffset → [0x324c..0x3254]. **setMotionScale(#) /
  (s, #) (0x0045E299)**: [0x2f8c] = frame (the next frame for the 1-arg form), [0x2f90] = scale.
- **setLayeredBaseFrame (main stack, 0x0045E3E6)**: [0x2d68+4L] if layer L is active, else a warning.
- **setRotationPivotBall**: [0x304c]. **alignScripts**: [0x2d60] = 1. **glueScripts(Ball)**: glue.
- **alignBallToPtSetup (0x0045F741)**: [0x2dc8/cc/d0], [0x2dc5] = 1; **Go (0x0045F7E2)**: align
  request; **Stop: no-op**. **alignFudgeBallToPtSetup (0x0045F801)**: [0x2dc8] = -12 +
  Fudger::SetupAlign. **throwMe (0x0045F086)**: throw request.
- **Fudger verbs** (after UpdateRequestedFudgerList 0x0045BF40 fills the 59-pointer request list at [0x2c48]; the fudgers themselves are at +0x1E0, stride 0xB8):
  setFudgerTarget → SetAimTarget, Now, Drift, Rate, setFudgeAimDefaults; stop (+8 = 0), reset,
  suspend, resume; disable/enableFudgeAim (+0x34 = 1/0).
- **Swing**: enableSwing (0x0045EFC1) links sprite [0x3358], [0x2d3c] = half rect height;
  disableSwing (0x0045F05D).
- **Looking** (0x0045F09E..0x0045F4C4): head/eye targets via vf+0xC4/0xC8, tracked sprite [0x3378];
  lookAtUser → [0x3240] = 2; setHeadTrackAcuteness → [0x303c] (≤ 0 → default [0x3040]);
  setHeadTrackMode → [0x3044]; setReverseHeadTrack → [0x3048] = (arg ≠ 0).
- **targetSprite(o, #, #, #) (0x0045F598)**: sprite [0x3368], [0x305c/60/64]; a null sprite skips
  the three numbers.
- **cueCode(c) (0x0045F8D8)**: [0x3068] |= 1 << c (footstep/event cues). debugCode: log only.
  null0..6 and tail*: arguments consumed, nothing else.
- **suspend/resumeLayerRotation (main, 0x0045F91E / 0x0045F982)**: -1 = all layers.

Sprite tokens (`o`): CharacterSprite::GetSpritePtrFromGenericType 0x0052FBA0 (vslot 0x118):
token ≥ 100 → the AlpoSprite whose session id (+0x3698) equals it, in g_Oberon+0x4C (0x00643B0C /
0x00643B10, labelled g_PetSpriteList but filled by Oberon::AddAlpo 0x0054A3D0 with every AlpoSprite:
toys, the cursor, the pets' Sprite_Util point targets, pets); 0..3 via jump
table 0x0052FD08: 0 → null, 1 → g_CursorSprite, 2 → `g_Case_ptr` 0x00643E2C (the carrying case, Sprite_Case), 3 → the
other pet (null when alone; GetOtherPetPtr_NoNull 0x00457580 is just token 3 and can be null); 4..99 and
negative → null. Token 2 is never asked for: no shipped SCP (all 44 scanned) uses a token other than 1 and 3
(lookAtSprite 1 ×60, 3 ×565), the exe's constant callers of vslot 0x118 pass 3 (0x00457582, 0x00457592,
0x0045DF97) or 1 (lookAtUser 0x0045F46B), and the brain pushes session ids (≥ 100). The port's `Env.sprite(2)`
returns None (no case object in the VM env); unobservable with the shipped data.
lookAtSprite(Eyes) falls back to token 1 (the cursor) when its sprite is null.

Callbacks (`l`, vslot 0x11C): PetSprite::HandleCallbacks 0x0051B250: 0 = percentChance(arg),
1 = CanISoundAdult 0x0051B2A0, 2 = `g_ShlGlobals+0x30 == 0`; base ScriptSprite 0x0045C750:
0 = chance, 1 = coin, else 0.

## 6. Sound verbs (VERIFIED, HandleSoundVerb 0x00460650, table 0x00460944)

Parameters at [this+8] (volume +8, pan +0xC, pitch +0x10, loop +0x14 relative to the param block).
0x43 soundEmptyQueue → XSoundEmptyQueue; 0x44 soundLoop → loop flag; 0x45 soundSetPan → pan and
global 0x00640B10 = 1; 0x50 soundSetDefltVocPitch and 0x51 soundSetPitch → pitch (**identical**);
0x52 soundSetVolume; **0x53 soundStop is a no-op**. soundPlayN / soundQueueN: collect the args that
are ≥ 0, pick `(rand()>>2) % count`, XSoundPlay(id, params) (then 0x00640B10 = 0) or XSoundQueue.
While [0x32ec] (environment save / simulation) is set nothing plays and no `rand()` is drawn. Sound
ids index the sprite's sound list (XSound::GetSoundName 0x00467DA0 logs "Attempting to play sound
Index: %d, Name: %s"): for a pet the list its LNZ `[Sounds]` names, e.g. Calico `casnd.txt` in its
breed DLL (sound.md "A pet's bank"). soundQueue / soundEmptyQueue reach empty XSound stubs:
nothing is queued or played, but the pick still draws `rand()`.

## 7. ResetStack 0x00459310 (vslot 0x84; PetSprite override 0x0051C900 first resets the Fudger at +0x1828)

- type 0 (graceful): keep the stack up to the next `actionDone` or `interruptionsEnable` and drop
  the rest, collapse the stack list, [0x3028] = action.to, push `disableFudgeAim(0),
  resumeLayerRotation(-1), alignScripts`.
- type 1: if (transition action or ![0x3014]) and framesPlayed > 1 → type 0, else hard reset keeping
  min(n, arg) blend frames.
- type 2 (hard): pending frames go into the reset-blend list (type 2 then clears it), pose =
  `played < n ? from : to`, [0x2f88] = glue, empty the stacks, push `actionDone` (if an action is
  running), `disableFudgeAim(0)`, `glueScriptsBall(glue)`, clear layer rotation flags.

## 8. BCYCLE / BEVENT

Unrelated to SCP: they are tab-separated banner/tip text tables (text, `X`, numeric columns) read by
BannerSprite. `CATSND.txt` / `DOGSND.txt` are the sound name lists ("Sounds root path=sounds", …).

## 9. Quirks the faithful port must reproduce

1. Two RNGs: the 150-entry ScriptRand cycle (script choice, sequence rand2) and the global MSVCRT
   `rand()` (all other rand2, chance blocks, sounds, look-at-random, callbacks); same call order.
2. ResolveRand with `hi < lo-1` returns `hi..lo-2`; `hi == lo-1` returns `lo`.
3. The pose is updated when an action is **pushed**, not when it plays.
4. Transitions: first matching action wins; action 0 is never a transition; BuildTransition loop
   order; the free pose (startPose) needs no transition; anyPose actions keep the pose.
5. Loop count 999 = forever; layer repeat 998 → 999.
6. SkipToEndOfLoop ignores startBlockListen nesting.
7. soundStop is a no-op; alignBallToPtStop does nothing at run time but ends the frame count InitializeAlignRequest makes (tools/alignreq.py); soundSetDefltVocPitch == soundSetPitch; doneTalking(#)
   ignores its argument when executed; interruptionsDisable/Enable only matter to ResetStack (and log
   "verb not recognized").
8. Child header overwrites the parent header; downloaded replacement records get a wrong matrix id.
9. The ScriptRand index is restored after the ball-point simulation, the global `rand()` is not.
10. PetSprite::PopScript runs at most once per global frame tick (g_ShlGlobals+0x360 vs [0x3e1c]); a
    run that empties the stack (result bit 0) does not record the tick, so the brain can push the
    next action and pop again in the same tick.
11. Reading an argument draws `rand()` for a rand2 token even when the read is only a peek that is
    rewound afterwards (playAction's look-ahead for doneTalking, SkipToEndOfLoop, WalkFramesBackwards,
    GetNumFramesRemainingInCurAction, ResetStack's scan); Stack::Skip never draws.
12. The layer pass at frame end reads the argument of a layer's suspend/resumeLayerRotation from the
    **main** stack (0x00460130), not from the layer stack.
13. An alignScripts-pending frame is consumed by the align step (AdvanceToNextBallState(false)) and the
    loop goes on to the next element, so that frame is never the drawn one; and the next PopScript then
    skips its own AdvanceToNextBallState(true) (flag [0x2d49] already set), so the whisker tick
    (BallState+4, incremented only by AdvanceToNextBallState(true)) stalls one tick per alignment.
14. LoadScripts calls ResetStack(2, 5) and then ResetParams 0x00459900, which empties the main stack
    again: a freshly loaded pet starts with an empty stack.
15. Init order of `rand()` for one pet: InitScriptSprite's 150 table draws, then LoadScripts' index draw.

Reference implementation: `tools/scriptvm.py` (Python) and `faithful/scriptvm.js` (mirror, tested against
the Python traces by `tests/scriptvm.test.mjs`).

## 10. TBD

- ~~Action field +0x12~~: unused (§ action record).
- ~~Sprite token 2~~: g_Case_ptr, the carrying case; never requested (§ sprite tokens).
- Which `srand` runs last before the ScriptRand tables are filled (needed only to match a recorded
  session; observe with Frida on `rand`).
- Whether two downloaded SCP files can be active together.
