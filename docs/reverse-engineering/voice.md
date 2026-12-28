# Voice commands (IBM ViaVoice): the game's side and the port's interface

Petz 4 lets the user talk to the pets through IBM ViaVoice (SMAPI, `smapi.dll`, imported by ordinal,
plus `UVocab!VtGeneratePronunciations`). The port keeps everything the game does around the engine
and replaces only the engine.

Port: `tools/voice.py` / `faithful/voice.js` (VoiceRec, the dictionary, the menu, the warnings, the practice
dialog, the frame events), `tools/goalvoice.py` / `faithful/goalvoice.js` (what the pet does).

## 1. The interface (what a modern engine must provide)

The game never sees audio. It sees **firm words**: each recognised utterance is one or more words,
each word with a *spelling* from a vocabulary the game defined, or no spelling.

    VoiceRec.cb_reco_word(spellings)       # web: cbRecoWord; the SMAPI recognised-word callback 0x004700E0
    VoiceRec.cb_audio_level(level 0..10)   # MicLevelCB 0x0046F9E0 (optional: event 0x34 and the menu meter)

An engine is an object with the Sm* calls the game makes (section 2). It calls the two methods above,
plus the callbacks below, back on the VoiceRec. These calls run between frames, as SmDispatch does from
the message pump.

| Engine method (Python / JS) | When it must call back |
|---|---|
| `open(vr, app, hwnd, id)`, `connect(vr, user)`, `close()`, `set(item, value)`, `halt()` | - |
| `disconnect()` | `cb_disconnect` / `cbDisconnect` |
| `mic_on()` / `micOn()`, `mic_off()` / `micOff()` | `cb_mic_on(rc)` / `cbMicOn`, `cb_mic_off(rc)` / `cbMicOff` |
| `disable_vocab(name)`, `undefine_vocab(name)` and JS `disableVocab`, `undefineVocab` | - |
| `define_vocab(name, words, wait)` / `defineVocab` | `wait` false: `cb_define_vocab(name, rc)` / `cbDefineVocab`, which enables the vocabulary and starts the recogniser again. `wait` true: no callback |
| `enable_vocab(name)`, `recognize_next_word()` and JS `enableVocab`, `recognizeNextWord` | optional: `cb_enable_vocab(rc)` / `cbEnableVocab`, `cb_reco_next_word(rc)` / `cbRecoNextWord`, only for a late error |

Every engine method returns an rc, 0 = good. Every callback's `rc` (the reply's SmGetRc) is optional and
0 by default. `cb_reco_word` and `cb_audio_level` take a third argument, `data_rc`, for a failed
SmGetFirmWords / SmGetAudioLevel. An rc other than 0 opens the error box (section 2, "Errors").

Two engines are ported:

- **NoEngine**: the original without ViaVoice. SmOpen succeeds and SmConnect
  fails, so the start-up shows warning 0x4E and nothing else happens.
- **StandInEngine**: the port's own.
  - `hear(utterance)` yields the spelling of an enabled vocabulary entry equal to the utterance. The
    match ignores case and spacing. Any other utterance yields one word without spelling.
  - `audio_level(n)` sets the microphone level.
  - It only listens while connected, with the mic on, and between `SmRecognizeNextWord` calls.

`faithful/index.html` plugs the stand-in in with a button. You can then pick Voice Rec > Mic On and type or
pick words. The browser's SpeechRecognition is available as a labelled opt-in: it sends the audio to
the browser vendor. Its final results are heard as typed words.

The fixtures' `phrases` key is `{frame: [utterance | level, ...]}`, applied before that frame
(`voice.apply_input`). A session with `phrases` gets the stand-in and Mic On at start
(`start_session_voice`).

### The phrase index space (`g_VoiceRec+0xC`, `VoicePhraseToken+4`)

| phrase | meaning | concept (GetConceptForPhrase 0x00535780) |
|---|---|---|
| -1 | nothing this frame | (none) |
| -2 | a word without spelling / not in any list | 0 generalSound |
| 0..N-1 | position in the BaseVocab flat list (the first equal spelling) | the concept holding a word token with that index |
| 1000+i | `s_AdoptedPetLoadInfo[i]`'s name (PetNameVocab) | 1 myName if it is the pet's own name (+0x369A), else 2 otherName |
| 10000+k | the second list (+0x1C, "ExtraVocab"; never defined) | -1 |

With the shipped files, BaseVocab has 130 words in 23 concepts. Phrase indices 0..122 come from
`VOICEREC_GLOBAL.txt` (Petz 4 Rez.dll) and 123..129 from Milk Bottle's `VOICEREC_MILK_X1.txt`.

### Concepts (`WordConceptIndex2String` 0x005351D0, tags `eWordConceptIndex_<name>`)

| Index | Concept |
|---|---|
| 0 | generalSound |
| 1 | myName |
| 2 | otherName |
| 3 | positiveFeedback |
| 4 | negativeFeedback |
| 5 | getAttention |
| 6 | beQuiet |
| 7 | comeHere |
| 8 | fetchPrefix |
| 9 | sit |
| 0xA | rollover |
| 0xB | playDead |
| 0xC | hold |
| 0xD | speak |
| 0xE | up |
| 0xF | down |
| 0x10 | hide |
| 0x11 | beg |
| 0x12 | userName |
| 0x13 | ball |
| 0x14 | stick |
| 0x15 | milkBottle |
| 0x16 | tossToy |
| 0x17 | foodBowl |
| 0x18 | brush |
| 0x19 | chewMan |
| 0x1A | clothes |
| 0x1B | shell |
| 0x1C..0x4C | future01..future49 |

## 2. The SMAPI boundary (the calls VoiceRec makes)

SMAPI ordinals, found from smapi.dll's export table (the exe's thunks are at 0x00585C0A..0x00585C7C):

| Ordinal | Name |
|---|---|
| 1010 | SmClose |
| 1011 | SmConnect |
| 1015 | SmDefineVocab |
| 1016 | SmDisableVocab |
| 1019 | SmDisconnect |
| 1020 | SmDispatch |
| 1022 | SmEnableVocab |
| 1025 | SmHaltRecognizer |
| 1026 | SmMicOff |
| 1027 | SmMicOn |
| 1029 | SmOpen |
| 1052 | SmRecognizeNextWord |
| 1063 | SmSet |
| 1069 | SmUndefineVocab |
| 1142 | SmGetAudioLevel |
| 1154 | SmGetFirmWords |
| 1173 | SmGetRc |
| 1196 | SmGetVocabName |
| 1197 | SmGetVocWords |
| 1207 | SmAddCallback |

**VoiceRec** (0x28 bytes, `g_VoiceRec` 0x006419B0, ctor 0x0046E4C0(hwnd)):

| Offset | Field |
|---|---|
| +0 | audio level |
| +4 | window |
| +8 | connected and BaseVocab defined |
| +9 | mic on |
| +0xA | 1 |
| +0xC | the phrase |
| +0x10/+0x14/+0x18 | BaseVocab list |
| +0x1C/+0x20/+0x24 | second list |

Call sequences:

- **InitVocabAndMenu 0x0046E6F0**:
  - AppendMenu(the menu bar, MF_DISABLED, 0x4E85, `--------------------`). This is the audio meter, a
    7th top-level item.
  - SmOpen(applicationName "Petz 4", windowHandle, connectionId 999).
  - SmAddCallback ×8.
- **Enable 0x0046EB90(family)**: SmConnect(userId / enrollId "family22" or "", task "recognize").
  - rc 0x5A with family: warning 0x4A, then Enable(0).
  - Any other rc ≠ 0: warning 0x4E.
- **DefineVocab 0x0046EC80** (only from LoadVocabulary, with which = 0; `this` from the getter
  0x00534CF0 = `return g_VoiceRec`):
  0. For the second list (which 1) with +8 clear: return -0x63.
  1. If the mic is on: SmHaltRecognizer.
  2. SmDisableVocab. rc 0x53/1 skips the next step; 0: SmUndefineVocab.
  3. SmDefineVocab, SmGetVocWords, VtGeneratePronunciations, SmEnableVocab.
  4. +8 = 1.
  5. If the mic is on: SmRecognizeNextWord.
- **RebuildPetNames 0x0046F2C0**: with +8 set, steps 1 and 2 on "PetNameVocab", then a SmDefineVocab that
  is not waited for, with up to [0x0059A3A8] = 2000 adopted names. The callback 0x0046FBF0 does the rest.
- **The menu commands**:

  | Command | Calls |
  |---|---|
  | MicOn 0x0046F530 | SmMicOn, SmSet(0xC, 1) |
  | MicOff 0x0046F5D0 | SmMicOff, SmSet(0xC, 0) |
  | Disable 0x0046F670 | SmDisconnect |
  | Cleanup 0x0046F700 | SmClose |
  | WM_COMMAND 999 0x0046F780 | while +8: SmDispatch |

- **The callbacks**:

  | Callback | Effect |
  |---|---|
  | disconnect 0x0046E890 | +8 = 0 |
  | micOn 0x0046F7B0 | SmRecognizeNextWord, +9 = 1 |
  | micOff 0x0046E8C0 | +9 = 0 |
  | MicLevelCB 0x0046F9E0 | see below |
  | defineVocab 0x0046FBF0 | SmEnableVocab; if the mic is on, SmRecognizeNextWord |
  | recognised word 0x004700E0 | see below |

  - **MicLevelCB**: SmGetAudioLevel gives L (a short). The meter text is L × `=` then (10−L) × `--`.
    The meter is 20−L characters long, so it shrinks as it fills. ModifyMenu then sets it by position
    6 with MF_STRING, which also enables the item. Then +0 = L.
  - **The recognised word**:
    1. SmGetFirmWords.
    2. For each firm word (the last one wins), with +4 set: strcmp with the BaseVocab list gives k;
       else with the adopted names gives 1000+i; else, with +0xA, with the second list gives
       10000+k; else -2.
    3. SmRecognizeNextWord.
    4. The practice dialog update 0x0047F910.

### Errors

Every error goes through `WarnErr_MessageStr2(0x4F, STRING 0x16C4+rc,
sprintf(STRING 0x15BA "%s from Petz routine %s from position %d", api, routine, pos))`. The routine then
returns the position; nothing after the failed call is done.

| Routine | Name in the box | API and position |
|---|---|---|
| InitVocabAndMenu 0x0046E6F0 | OpenEngine | SmOpen -1 |
| DefineVocab 0x0046EC80 | DefineVocabulary | SmHaltRecognizer -1, SmDisableVocab -2 (not for rc 0x53 / 1), SmDefineVocab -4, SmGetVocWords -5, SmEnableVocab -6, SmRecognizeNextWord -7 (+8 is already set) |
| RebuildPetNames 0x0046F2C0 | DefinePetNameVocabulary | SmHaltRecognizer -1, SmDisableVocab -2, SmDefineVocab -4 |
| MicOn 0x0046F530 | TurnMicOn | SmMicOn -1 |
| MicOff 0x0046F5D0 | TurnMicOff | SmMicOff -1 |
| Disable 0x0046F670 | DisconnectFromEngine | SmDisconnect -1 |
| Cleanup 0x0046F700 | CloseEngine | SmClose -1 |
| micOn callback 0x0046F7B0 | MicOnCB | SmMicOn -1 (the reply's rc), SmRecognizeNextWord -2; +9 stays clear |
| micOff callback 0x0046E8C0 | MicOffCB | SmMicOff -1; +9 stays set |
| MicLevelCB 0x0046F9E0 | MicLevelCB | SmGetRc -1, SmGetAudioLevel -2 |
| defineVocab callback 0x0046FBF0 | DefineVocabCB | SmGetRc -1, SmGetVocabName -2, SmGetVocWords -3, SmEnableVocab -4, SmRecognizeNextWord -5 |
| enableVocab callback 0x0046E9A0 | EnableVocabCB | SmGetRc -1, SmGetVocabName -2 |
| recognizeNextWord callback 0x0046EAE0 | RecoNextWordCB | SmGetRc -1 |
| recognised word 0x004700E0 | RecoWordCB | SmGetRc -1 or SmGetFirmWords -2: then SmRecognizeNextWord anyway (its error: -4 or -5, a second box). After the words: SmRecognizeNextWord -3, and the practice dialog is not updated |

The results of SmUndefineVocab and SmSet are ignored. PORT: SmGetVocabName, SmGetVocWords and
VtGeneratePronunciations are inside the engine, so their positions (DefineVocab -5, DefineVocabCB -2 and
-3, EnableVocabCB -2) are never reported.

## 3. The dictionary (`CustomDictionary`, `g_Voice` 0x00643568)

**LoadVocabulary 0x00534930**:

1. Loads `\Art\AutoBuild\voicerec_global.txt` with "rt": XLoadFromFile drops every CR.
2. Then, for each downloaded toy whose LoadInfo flags byte (+0x314) has 0x80 (only Milk Bottle), loads
   `\Art\Sprites\Toyz\%s\voicerec_%s.txt`, with the name from the toy DLL's STRING 0x3EA.
3. Flattens the words concept by concept, then group by group, into +0x14.
4. Calls DefineVocab(0, list).

**The tokenizer 0x00534D00**:

- Separators are TAB, LF, space and `,`.
- `;` starts a comment, which LF ends.
- A `"` token runs to the next `"`, or to NUL / TAB / LF if it is not closed.
- Any other token ends at a separator.

**The parser 0x00534E40**:

- A concept tag comes first. It must strcmp-equal one of the 0x4D tags; an unknown tag ends the file.
- Quoted words follow, up to `""`.
- Each word is a VoiceRecWordToken (0x3C bytes): +4 index = the dictionary's +0x10 counter (then
  incremented), +8 text.
- A group is appended to its concept's DictionaryConceptToken, or starts a new one.

**Latent bug.** The engine reports the *flat* position, but GetConceptForPhrase looks for the *parse
counter*. The two differ when one concept's groups are not consecutive across the files. That does not
happen with the shipped files.

## 4. The start-up and the menu (the shell)

**PetzApp::Init step 21** (0x004722A7..0x0047233D):

1. new VoiceRec, then InitVocabAndMenu.
2. Enable(1). If it returns 0:
   - LoadVocabulary. If that fails: Disable.
   - Otherwise, the menu items are set as follows. InitMenus deleted 20040 and 20041, so those two
     EnableMenuItem calls do nothing.

     | Item | State |
     |---|---|
     | 20040 Enable | grayed |
     | 20041 Disable | enabled |
     | 20042 Mic On | enabled |
     | 20043 Mic Off | grayed |

   - With adopted pets: RebuildPetNames.

**The start-up warnings.** WarnErr::WarningMessageWithShutoff, caption 0x15B9 "Voice Recognition Error",
prologue 0x15A4:

| Id | Message | "Don't show again" flag | Registry value |
|---|---|---|---|
| 0x4E | could not find the ViaVoice software | `dlg+0x175` | 'Warn About No Voice Rec' |
| 0x4A | could not find the Family Model | `dlg+0x176` | 'Warn About No Family Model' |

The port shows them as dialogs in `faithful/index.html` (the session's `warn`). The fixtures get events
(`voiceWarning`) instead.

**WM_COMMAND** (PetzApp_DoWMCommand 0x00474767..0x004748EE):

| Command | Action |
|---|---|
| 20040 | Enable(1); 0 → the menu as above, RebuildPetNames (no LoadVocabulary) |
| 20041 | Disable; 0 → 20040 enabled, 20041..20043 grayed |
| 20042 | MicOn; 0 → 20042 grayed, 20043 enabled |
| 20043 | MicOff; 0 → the reverse |
| 20063 / 20065 / 20066 | PetzApp_RunViaVoiceTool 0x00474A30(0x4E5F / 0x4E61 / 0x4E62): the ViaVoice setup / options programs (PORT: an `unported` event) |
| 20067 | DoVoicePracticeDialog 0x0047FAE0 |

**The practice dialog** (DIALOG 242):

1. DoVoicePracticeDialog checks the engine and the mic:
   - with shl+0x4D8 set: nothing;
   - without +8: WarnErr_Message 0x4C;
   - without +9: WarnErr_Message 0x4D.
2. VoicePracticeDlgProc 0x0047F770, WM_INITDIALOG: the word list (0x00470590: BaseVocab, then the
   second list; no names), tries = 0, then WM_COMMAND 0x4F2.
3. 0x4F2 draws k = `(rand() >> 2) % n` and draws again while k equals the last pick (0x006422B8) and
   n ≥ 2. It shows the word in 0x4F3.
4. The update 0x0047F910 writes into 0x4F4:
   - -2 → "Try %d: Failed to recognize anything."
   - the word shown → "Try %d: Recognized %s!  Now let's try another word." plus a new word
   - any other word → "Try %d: Recognized %s!"
5. tries += 1.

PORT: `faithful/index.html` renders DIALOG 242 with the generic template, without the live texts.

## 5. Phrases to pets

**PetModule::DoDrawFrame 0x0056F44D**, after CheckForPetToComeOut and before Oberon::Run:

- If +0xC ≠ -1: PushEventToAllPetz(0x35, Empty, Empty, 0).
- Else if the level (+0) ≥ 3 and frame > g_LastVoiceIdleFrame (0x006441A0) + 0x1C: PushEventToAllPetz(0x34)
  and g_LastVoiceIdleFrame = frame.
- After Oberon::Run: +0xC = -1. This is not done on a switch frame.

The same push logic also appears at 0x0056F660..0x0056F6C2.

**PetSprite::HandleEvents**:

- 0x35 → VoicePhraseToken(+0xC, frame) goes to the front of the list at +0x4B5C
  (VoicePhraseHistory::PushPhrase 0x0056C1E0: memmove by one token, then element 0): the newest is index 0.
- 0x34 → +0x4917 = 1.
- 0x36..0x38 → token 1000..1002.

**HandleVoiceRecognition 0x0056C3D0**:

- Tokens are read last to first, so the oldest first.
- A token is removed when it is ≥ 20 seconds old and at index ≥ 3: the three newest are kept.
- Each unhandled token → ReactToVoiceInterpretation(GetConceptForPhrase).
- If no token reacted and +0x4917 is set → React(-2).

**ReactToVoiceInterpretation 0x0056C510** (concept). `flag` = the active goal token's +0x139, the
"interruptible by voice" byte that every Goal::Execute writes.

Guards:

- A concept > 0x12 that is not in the dictionary → return.
- The voice focus (XTSmartPtr 0x006434B4) is the pet last called by name:
  - If it is this pet and the concept is not -2/0/2, it is set again, with 0x006434C4 = frame (written,
    never read).
  - While another pet has it, only myName gets through.

By concept:

| Concept | Action |
|---|---|
| 1 myName | focus = this; flag → ReactToSound(0x190) |
| -2 / 2 | DramaManager 0x00538000(1) (no frame list is ever written: 100, no draw); flag and +0x3EA4 → ReactToSound(0x190) |
| 0 | flag → ReactToSound(0x190) |
| 3 / 4 | 4 → DeleteAllGoalsBeyondIndex(-1, 0); flag → GoalToken(0x4D ReactToYesNo, 100, E, E, 0x190, yes, 0) |
| 9 sit | 0x1B |
| 0xA rollover | percentChance(50) ? 0x228 : 0x229 |
| 0xB playDead | 0x227 |
| 0xC hold | 0x185 |
| 0xD speak | 0x1CF |
| 0xE up | GetRandomNewTrickForThisGesture(1): row[0] == 0x69 → 0x213, else row[1] ≠ -1 → row[1], else as down |
| 0xF / 0x10 down / hide | the same call again; else 0x20D |
| 0x11 beg | 0x20D |
| toys 0x13..0x18, 0x1A, 0x1B | flag → see below |
| 7 comeHere | flag → GoalToken(0x4C, 100, cursor, cursor, percentChance(40) ? 0x1E FollowSprite : 2 AffectionToCursor, +0x3E08/2, percentChance(cat 50 / dog 80) ? 1 : 0x1B); the a30 draw comes first |
| -1, 5, 6, 8, 0x12, 0x19 chewMan, future | nothing |

For the tricks (9..0x11), the trick's UAction is chosen first; then flag → ReactToSound(UAction).

The toys (0x13..0x18, 0x1A, 0x1B), when the flag is set:

1. t = GenericFindToyMatch(adj 2 == 0x1A, 0). The concept is not used, so every toy word looks for a
   Diamond / Doubloon / Shell.
2. If t is found, and percentChance(MapTraitToRange(10, 0x1E, 0x55)), adj 8 < 100, not rooted, and not
   held → GoalToken(7 BringSpriteToSprite, 100, t, cursor, 0, -1, -1).
3. If t is found otherwise → ReactToSound(t, 0x192).
4. If there is no t → ReactToSound(0x190).

**Goals and plan:**

- **GoalReactToSound 0x004E59C0** (0x4C):
  - +0x139 = 0.
  - Status 0, mode 0:
    1. DetachSprites(rand2(5, 10)).
    2. crand(100) < MapTraitToRange(10, 10, 0x32) and sp1 set → mode 1.
    3. Still mode 0: DetachSprites(rand2(5, 10)), then plan 0x48 with a28 = a2c ? 0x191 : a28.
  - Mode 1: LookAtSprite1(sp1); plan = a28, plan a28 = a2c, plan a2c = a30. With the toy's 0x192,
    this plan is out of range: a bug.
  - Status 3: a2c and mode < 1 and sp1 → restart in mode 1; else done.
- **GoalReactToYesNo 0x004E5B90** (0x4D):
  - +0x139 = 0.
  - yes: plan 0x36 Metascript 0x193, then (mode 1) plan 0x1A Emotional with UAction 1, standing (OB-630); a30 stays
    -1, so its eyes are left alone.
  - no: DetachSprites(rand2(10, 0x14)), then plan 0x59 Sprayed 0x1FE.
- **GoalBringSpriteToSprite 0x004D55B0** (7):
  - +0x139 = 1.
  - SwatSprite / PickUpSprite (SnagHang) / BringSpriteToSprite, as GiveGiftSolo without its mode 3.
- **PlanReactToSound 0x00502B60** (0x48):
  - Entry: rand2(5, 0xC) → +0x50; EyesWideOpen; facing away (|rotation| > 0x5F) and crand(100) < 70 →
    step 2.
  - Step 0: LookAtUserEarCock (0x0048F170: five draws), then PlayUAction4(a28).
  - Step 1: HandleRewarded(goal sp1) + PlanSuccess.
  - Step 2: LookAtUser, then crand(100) < 50 → BounceToRotation1(rand2 ±0x40), else PlayUAction4(0x23);
    then back to step 0.
  - Phase 1 fails when the newest phrase token (index 0) is > 7 s (of 14 frames) old (or, with no token, ticks/14 + 1 > 7).

**Not reached by voice:**

- GoalTrainTricks 0x004ED5A0: EventTreat 0x0049F740 adds it, with a treat event, and its Filter is
  `xor eax, eax`. Ported in tools/goaltricks.py (notes/tricks.md).
- 0x0046E630(text): MessageBoxA(NULL, text, "Petz 4", 0) unless ssv+0x10 (screen saver). It sits among
  the VoiceRec functions but nothing references it: dead code.
- GoalVoiceBringSprite 0x004EE300: no GoalToken(0x69) is built anywhere.
- The praise path goes through PlanReactToSound's HandleRewarded (LearnByReinforcement, tools/pethand.py),
  only when the goal's sp1 is set: comeHere and the toys.
