# RunUpdate sensors (tools/petsensors.py)

The per-tick "sensor" handlers `PetSprite::RunUpdate` 0x0054E9A0 runs before the GoalManager,
transcribed from the disassembly of `Petz 4.exe`. CatSprite (0x0059FA30) and DogSprite
(0x005A0448) differ from PetSprite's 611-slot vtable 0x0059EFC8 only in slots +0x00 (dtor), +0x14
(GetIsCatz) and +0x18 (GetIsDogz), so every handler is PetSprite's.

Offsets are PetSprite offsets: `this` in RunUpdate is Host+0x3430, so the code's `[esi+X]` is
written here as +(X+0x3430) where needed. Python fields are `fXXXX`.

## Module layout

- `XBrain`: one biorhythm (0x2C bytes, vtable 0x00598344).
- `EventToken`, `EmotionToken`, `VoicePhraseToken`, `EmotionManager`.
- `SensorsMixin`: the transcribed functions (put it first in the bases so it overrides
  petbrain.Brain's no-op stand-ins and goalfilters' PORT biorhythm/emotion readers).
- `SensorsWorld`: PORT stand-ins for world queries and untranscribed callees (put it last, so
  real implementations elsewhere, e.g. locomote's sprite geometry, win).
- `init_sensors()` after the GoalManager exists; per tick `run_sensors_pre()` (False = RunUpdate
  returned early), `run_emotions()`, then (after gm.update_goals / sm.update_state)
  `handle_case_z_sort()` and `run_sensors_tail()`.
- `GetSpriteRelationship`'s record is `sensor_relationship(sp)` (f0, f4, f8): locomote's
  `get_sprite_relationship` returns an int.

## RunUpdate 0x0054E9A0 order

1. AlpoSprite::RunUpdate.
2. +0x3E20++; +0x4916 = +0x4917 = 0; +0x3ED4 = max(+0x3ED4 - 1, 0).
3. +0x3ED8 set: clear, HandleCatnipped(false) (vslot 0x4F4).
4. +0x491A set and g_ShlGlobals+0x2DA clear: +0x491A = 0.
5. +0x4940 (another pet) set: that pet's +0x3B8C smart pointer cleared, its +0x3B90 = -1,
   +0x4940 = NULL.
6. HandleEvents (vslot 0x780).
7. +0x492C > 0: decrement; if it reached 0 and CarryBaby 0x0051DDF0: AddGoal(GoalToken(CarryPet
   0x0A, 0x63, sp1 = Empty, sp2 = FindPetByDependentID(GetDependentID()), 1, -1, -1)). Return in
   every case (nothing else runs on those ticks). +0x492C is set to 0xE by SwitchToNewEnvironment 0x0051B700.
8. HandleVoiceRecognition 0x610, HandleMiscEnvironment 0x4D8, HandleMiscLayering 0x4F0,
   HandleSocialAwareness 0x5E0, HandleUserTugging 0x4E4, HandlePetting 0x4E8, HandleBiorhythms
   0x4E0, HandleEvents 0x780.
9. EmotionManager (+0x3D58) slot 8 UpdateEmotions; GoalManager (+0x3D54) slot 0x14; +0x3D4C slot
   0x10; StateMachine (+0x3D08) UpdateState; HandleCaseZSort 0x4DC; SliderWindow if +0x3D50;
   UpdateShiftSprite 0x108.
10. Tail: sp = +0x330C; sp with adj 0 == 6 and adj 5 == 100 -> sp vslot 0x2F4(pet, state not
    0x18/0x1B, +0x3310 == MapFromUBall(3), byte +0x4970). Then +0x4910 = 0.

## XBrain (vtable 0x00598344)

Slots: +0 dtor 0x00430F30, +4 InitBrain(type, index) 0x00430F60, +8 Update 0x00431140, +0xC
GetVal 0x00430F80, +0x10 SetVal 0x00430F90, +0x14 Increment 0x004310A0 (SetVal(val+n) through
the vtable), +0x18 Decrement 0x004310C0, +0x1C SetPeriodicity, +0x20 SetPeriodicityWeight, +0x24
GetDerivative (val - prev), +0x28 SetCenterVal (clamp 0..100), +0x2C SetCenteringRate, +0x30
GetCenterVal, +0x34 GetType, +0x38 StreamOut 0x00431310 / +0x3C StreamIn 0x00431330 (only +4, the
value, is saved).

Layout: +4 val, +8 prev, +0xC period (s), +0x10 weight, +0x14 centre, +0x18 rate (s), +0x1C type,
+0x20 index, +0x24 next step time, +0x28 phase. Ctor 0x00430EE0: val = prev = weight = 50, type =
rate = next = phase = 0.

Clock: timeGetTime() / 17 (`mul 0xF0F0F0F1; shr 4`); seconds are x60 in those units.

Update:
- type 2 (centring): if next < now (unsigned): val < centre -> +1; then val > centre -> -1;
  next = now + rate*60.
- type 3 (sine): t = now + phase; y = (sin(2pi t / (P*60)) + 1) / 2; val = round(pow(y, 50/w) *
  100) (round half away from zero by the ftol sequence).
- type 4 (square): val = 100 if (now + phase) % (P*60) < ftol(w * P*60 * 0.01) else 0.
- types 0/1: static.
- A changed value: prev = old value.

SetVal: clamp 0..100; type 3 also sets phase = round(asin(2 pow(v/100, w/50) - 1) (+2pi if
negative) * P60 / 2pi) - now. 2pi is the double 0x0063B0D8 (copied from 0x00598338).

Pets use only types 1 and 2 (LoadPetBiorhythms).

## LoadPetBiorhythms 0x0051AB40 (vslot 0x8E4, from InitPetSprite)

| i | type | centre | rate (s) |
|---|------|--------|----------|
| 0 | 2 | 0 | 30 |
| 1 | 2 | 0 | 30 |
| 2 | 1 | | |
| 3 | 2 | 0 | 5 |
| 4 | 2 | 0 | 5 |
| 5 | 1 | | |
| 6 | 2 | 10 | 10 |
| 7 | 1 | | |
| 8 | 1 (age) | | |

- g_ShlGlobals+0x274 == 0 (adoption centre) or AmIHostChar: b2 = 50, b7 = 0, b8 = host ? 30 : 12.
- Fresh block unless (+0x274 != 0, not host, no screen saver, PetzInfo+4 == 0 and
  ftol(difftime(now, PetzInfo+0x48) * (1/60)) <= 30), i.e. a pet reloaded within 30 minutes of
  its save keeps its saved values: b0 = 100; b1 = 50; b3 = percentChance(b2 >= 25 ? 5 : 25) ?
  rand2(50, 100) : 0; b4 = 0; b5 = percentChance(5) && b8 > 0 ? rand2(50, 100) : 0; b6 = 0.
- +0x3E48 = -1 (InitPetSprite later sets it to b8 and calls UpdateLinezFileStuff).

Draws: 2 (percentChance x2) + one rand2 per success.

PORT: the playscene pet's b2/b7/b8 are the saved ones (port: 50, 0, 30) and it was saved more
than 30 minutes ago, so a lone adult starts at `[100, 50, 50, 0, 0, 0, 0, 0, 30]` (seed 1: both
percentChances fail). With petbrain's default g_ShlGlobals+0x274 = 0 the original gives b8 = 12
(a juvenile: GetIsAdult then draws rand() at every call).

Evolution (centring brains, 30 ms ticks): b0 and b1 step at the first tick (next = 0 < now) and
then every 1800 units (~1020 ticks), b3/b4 every ~170 ticks, b6 every ~340 ticks. Seen in the
self-test: b0 100 -> 97, b1 50 -> 47, b6 0 -> 9 by tick 3000. Static b2/b5/b7/b8 only change via
SetVal (GotPlayedWith b7, InfectOthers / catnip b3/b5, age step b8).

## Age (biorhythm 8)

PetzInfo: GetInfantAge 6, GetJuvenileAge 12 (0x00556BD0), GetAdultAge 30 (0x00556C70).
GetIsNewborn 0x00556B60: 0 <= age < 6. GetIsInfant 0x00556BA0: 6 <= age < 12. GetIsAdult
0x00556C80: < 12 false; >= 30 true (no draw); between: one rand(): (rand()>>2) % 100 <
ftol((age - 12) * 5.5556) (double 0x005A0F58) -> false, else true. GetIsJuvenile 0x00556BE0 the
same draw, returning the test.

## HandleBiorhythms 0x004BB870 (vslot 0x4E0)

1. b[0..8].Update().
2. Personality (+0x4BDC)::RelaxAssociations 0x004CDAC0: if ftol(difftime(now, P+0)) > P+4: every
   negative AssociationMatrix value (PetzInfo+0x5BB7C: +0x24 data, +0x28 count) += 1; P+0 = now.
3. +0x3E40++; >= 0x127500: = 0, b8.Increment(6) (age step every 1,209,600 ticks).
4. b8 != +0x3E48: store, UpdateLinezFileStuff 0x0051AA30 (vslot 0x8EC).
5. +0x3E40 % 2520 == 0: ModifyCourtshipStage(o, 0) for every other pet (GetOtherPetSprites vslot
   0x424); else % 1680 == 0: (o, 1).
6. b2 != +0x3E4C: store; hi = MapTraitToRange(15, 70, 80), lo = MapTraitToRange(15, 10, 30);
   fat = v > hi: 50 - ftol((v-hi)/(100-hi) * -50.0); v < lo: 50 - ftol((lo-v)/lo * 50.0); else
   50; XBallz::SetFatness(+0x3080, fat, false).
7. +0x3E44 > 0: decrement, return. (PetzInternals::Init sets 0x46: first search at tick 71.)
8. Active goal (GetActiveGoal 0x0051B400) with f17: return (countdown stays 0, re-checked every
   tick).
9. +0x3E44 = 0x8C; SearchAndAddGoal(1, -1, Empty, Empty, 0); percentChance(screen saver ? 25 :
   15) -> GenerateNewGoal (vslot 0x2DC); +0x4A78 = 0; percentChance(1) && percentChance(30) ->
   +0x3E39 = 1; g_ShlGlobals+0x274 == 0 && percentChance(5) -> PushEvent(0x33, Empty, cursor).
10. bio2 > 90 || bio1 > 95: Decrement/IncrementTraitValue3 calls; bio2 < 10 || bio1 < 10: the
    same. Both are no-ops (0x00531C30 / 0x00531C40 are `ret 0xC`).
11. GetTraitValue2(self, 0xB) == 100: b5 = b3 = 100, InfectOthers(1) 0x00514670.

Draws per search for a lone pet: percentChance(15) + percentChance(1) (+ percentChance(30) when
it passes) + percentChance(5) only at +0x274 == 0, + GenerateNewGoal's own. Every 141 ticks after
tick 71 (21 searches in 3000 ticks).

UpdateLinezFileStuff 0x0051AA30: age < 12: fudge = ftol((12 - age) * 2), blend 0; else fudge 0,
blend = ftol((age - 12) * 100 / 88); Linez::Average(weight 100 - blend); Fudger::SetFudgerNow(
-fudge) on +0xED0 and +0xE18; XBallz::ReloadLinezFile; LoadChangedColors; +0x31CC =
PetzInfo+0x12D10, +0x31F4 = PetzInfo+0x12D14. (Ported: growth.md.)

MapTraitToRange 0x00531A50: c = GetBehavioralAttitude(trait) DataValue +4 + +0x14; b > a: a +
ftol((b - a) * c * 0.01); else b + ftol((a - b) * (1 - c * 0.01)). GetTraitValue2 0x00531BB0 = c.

## Events

EventToken (0x28 bytes): +4 id (-1 invalid), +8 smart pointer sp1 (raw at +0x14), +0x18 sp2 (raw
+0x24). Equality (InteractionToken::operator== 0x004B6CB0): id, sp1, sp2.

PushEvent 0x0049BD30 (vslot 0x77C): NULL -> g_EmptySprite; EventList (+0x4B4C: data, +0x4B50
count, +0x4B54 cap, +0x4B58 flag)::PushEvent 0x0049BC20: id 0xB: +0x4B58 = 1 and
HandleSpriteDestroyed(sp1, sp1 word +0x3698) (vslot 0x4EC), not queued; else queued only when the
host (+0x3B68) is an Area; an equal token -> nothing; first invalid slot reused, else appended.

HandleEvents 0x0049BE40 (vslot 0x780):
- Pass 1 (last to first): id 0xC -> HandleSpriteDestroyed and every event naming sp1 invalidated;
  a valid event with a NULL sprite invalidated; either sets the print flag.
- Pass 2 (first to last, count re-read): skip invalid; sp_flag = sp1 adj 0 in (4, 5); id 0x14 with
  active goal Pause 0x45 / LookAroundAtToys 0x34 -> ResetStack(0, 5); skip if +0x3EE8 or +0x3E10;
  id 3/5 with active TrainTricks 0x67 on this sp1 and +0x3E30 != -1 -> DetachSprites(-1, 0x29A),
  distance < 2 * +0x3E08 -> LearnTrick(1).
- Newborn: 0x14 with sp1 adj 2 == 0x12 held by the cursor -> AddGoal(SuckleSprite 0x63, 0x63, sp1,
  sp2); 0x13 with sp2 a pet (not Empty/cursor, not its child), percentChance(20) and sp2's active
  goal not f17 -> AddGoal(DefendMe 0x15, 0x63, sp1, sp2).
- +0x3EA5 -> skip. love = sp1 adj 0x11 (-1 -> 0); id 0x11 with love: sp1.GetLove -> love 0x32;
  else 0x35: VoicePhraseToken((0x006419B0)+0xC, frame) queued at +0x4B5C, done; 0x34: +0x4917 = 1;
  0x36..0x38: VoicePhraseToken(id + 0x3B2).
- Event* calls by sprite adjectives / id: adj 0x12 == 100 DisciplineToy (0x7A0), adj 0x10 == 100
  Medicine (0x7B0), love Aphrodisiac (0x78C), 9 LoudNoise (0x7AC) / 0xA Ingested (0x7A4) / 0x17
  OverDisciplined (0x7B4), adj 0x1E >= 90 Paint (0x7B8), 0xF/0x10 Clothed (0x798), adj 2 == 0x25
  or (cat and adj 2 == 0x24) WateringCan (0x7CC), 0x3F LedgesRemoved (0x7A8) else id 2/3 with sp2
  == self -> done.
- Active goal f17 -> done; newborn -> done. 0x30 Camera (0x794); 1 with a non-pet sp1:
  percentChance(MapTraitToRange(2, 75, 50)) or screen saver -> DeleteAllGoalsWithSprite(sp1, 0),
  MaybeAddPauseGoal(-1) (vslot 0x2E0), PrintOutGoals, done; 6: +0x3ED4 += 5, < 6 and farther than
  +0x3E08 -> done, else +0x3ED4 = 0; 0xD with +0x3EA4 -> LookAtSprite1(sp1).
- No screen saver and g_ShlGlobals+0x30: sp2 a pet, id not 0x18..0x2A, (not newborn or
  percentChance(25)): relationship not known (r.f4 == 0) and sp2 not self, or id 0x16 ->
  AddGoal(GreetPet 0x22, 0x62, Empty, sp2, 0x168), done. sp1 adj 0 == 6 or a mouse: trainable
  treat -> sp_flag; else unknown or 0x16 -> EventUnfamiliarSprite (0x7C4), done.
- sp2 cursor -> EventCursor (0x79C); sp2 a pet -> EventPet (0x7BC); trainable treat (0x784:
  adj 0xB > 0x59, adj 2 != 5, adj 0xC == 100) -> EventTreat (0x7C0); 0x3B BackgroundChange
  (0x790); sp2 cursor and id not 0x13/8 -> GotPlayedWith (0x7DC);
  SearchAndAddGoal(0, id, sp1, sp2, sp_flag).
- After: print flag -> PrintOutGoals; list cleared; +0x4B58 = 0.

EventCursor 0x0049D5F0: switch id - 0x2F (table 0x0049DF10). Transcribed: 0x33 -> prop =
MyGet1AlpoByAdj(0, 0, 2, 0, 2, -1); prop and active goal not InBasket 0x2E ->
DeleteAllGoalsBeyondIndex(-1, 0), AddGoal(InBasket, 0x62, prop, Empty, 0). 0x30 nothing.

GotPlayedWith 0x004BD910: ftol(difftime(now, PetzInfo+0x30) * c_SecondsToDays (1/86400,
0x0059BED8)) > 0 -> b7.Decrement(PetzInfo+0x18); VeterinaryHistory::Record('PLAY',
100 - GetPetBiorhythm2(7), 0x3C); PetzInfo+0x30 = +0x44 = now.

EventLoudNoise 0x0049E170 (vslot 0x7AC; HandleEvents passes n = 100 at 0x0049C46B, unread):
- percentChance(GetTraitValue2(this, 13)) and +0x4904 == -1 -> AddGoal(Insanity 0x2F, 0x63,
  Empty, Empty, -1, -1, -1);
- else GetDistanceToSprite1(sp1) < 2 * +0x3E08 -> AddGoal(Sprayed 0x5D, 0x64, sp1, sp2, 0x1FE, 0,
  -1);
- else a dog (adj 1 == 1), percentChance(20) and +0x4904 == -1 -> AddGoal(Emotional 0x19, 0x62,
  Empty, Empty, 0x1F6, 0, 0);
- else a cat (adj 1 == 0) and +0x4904 == -1 -> AddGoal(RunAwayFromSprite 0x52, 0x62, sp1, Empty,
  0, -1, -1).
Draws: the first percentChance always; the dog's percentChance(20) only when not near.

### Routing

PushEventToAllPetz 0x0054B3B0 (cdecl e, sp1, sp2, exclude; stack +0x48..+0x54): e == 0xB first
walks the mice of g_PetSpriteList 0x00643B0C (MiceMatch) but `exclude`, calling vslot 0x464(sp1)
(PORT: no mice); then every pet (PetzMatch, list flags 0) but `exclude` gets PushEvent(e, sp1,
sp2) (vslot 0x77C), in list order. No draws. Port: `petsensors.push_event_to_all_petz(run, ...)`
(pets = the run's brains in creation order) and the brain methods `push_event_to_all_petz` /
`push_event_to(sp, ...)` (pet-to-pet PushEvent: goalexec's / goalledge's / locomote's / pethand's
callers now deliver, they used to only log).

The area and toy DLLs call it from their RunUpdate / RunClicks, which in Host::RunUpdate run
before (RunClicks) or after (area update) the pets' RunUpdate; the port's scene / toy modules
(tools/scenebeh, tools/toybeh) log each call as run.event(sprite, 'petEvent' | 'pet event', e[,
carrier]). Every such call site pushes (e, this or a Sprite_Util, g_EmptySprite, 0):

| module | VA | e | sp1 |
|----|----|----|----|
| Kitchen sink | 0x10001FED / 0x10001F3E | 0x11 tap opened / 0x12 both shut | sink |
| Kitchen window | 0x10001640 | 0x11 / 0x12 | window |
| Family Room | 0x100016B9, 0x1000177F, 0x100029F1 | | the prop |
| exe Sprite_Cabn::RunClicks | 0x0055B140, 0x0055B1DF | | the cabinet |
| Wild West | 0x10002398, 0x10002844, 0x100029B9 | | the prop |
| Back Yard | 0x10001A0E | 0xD | +0x950 Sprite_Util "DistantDog" (0x10002830) |
| Snow Scene | | 0xD | +0x95C "ActCold" (0x10003310), +0x960 "RunAndSlide" (0x10003412) |
| Genie Lamp | 0x10001741 / 0x100017E7 | 9 | the lamp |
| Parrot Plush | 0x100017ED / 0x10001948 | 0xD | the parrot |
| Snake Basket | 0x10001451 | 9 | the basket |
| Beach wave (PushEvent on each overlapping pet, tick % 14 == 0) | 0x10001243 | 0xE | the wave |

The Sprite_Util carriers have adj 0 = 5 (so HandleEvents' sp_flag is set); the port stands in
`util_sprite(run, key)` (PORT: rect 0,0,0,0, kept in run.vars['utilSprites']).

`deliver_scene_event` (called by SceneRun.event as such an event is logged) makes the PushEvent at once, as the
original does (until 2026-12-23 each pet read the log at its next RunUpdate).

### Event ids seen

| id | pushed by / meaning |
|----|----|
| 0x01 | (non-pet sprite) -> may drop goals about it |
| 0x02/0x03 | ignored when sp2 is self (3/5: TrainTricks) |
| 0x06 | rate-limited by +0x3ED4 |
| 0x08 | not GotPlayedWith |
| 0x09 | loud noise |
| 0x0A | ingested |
| 0x0B | sprite destroyed (not queued) |
| 0x0C | sprite destroyed (pass 1) |
| 0x0D | look at sp1 |
| 0x0F/0x10 | clothed |
| 0x11 | love |
| 0x13 | social: noticed a pet (Empty, pet) / a toy (toy, cursor) |
| 0x14 | social: the user's dragged sprite or a mouse |
| 0x15 | social: toys while in state 0xA |
| 0x16 | always greet / unfamiliar |
| 0x17 | over-disciplined |
| 0x18..0x2A | no GreetPet |
| 0x30 | camera |
| 0x33 | HandleBiorhythms, adoption centre, 5% per search: (Empty, cursor) |
| 0x34 | voice: +0x4917 |
| 0x35..0x38 | voice phrases |
| 0x3B | background change |
| 0x3F | ledges removed |

## HandleVoiceRecognition 0x0056C3D0 (vslot 0x610)

Phrases (+0x4B5C, count +0x4B60; VoicePhraseToken 0x10 bytes, ctor 0x0056C130: +4 phrase, +8
frame, +0xC handled) last to first: GetSecondsSinceFrame (0x0052F200: (frame now - frame) / 14)
>= 20 and index >= 3 -> removed; else an unhandled one -> ReactToVoiceInterpretation(g_Voice
(0x00643568) 0x00535780(phrase, pet)) (vslot 0x614), handled. Nothing reacted and +0x4917 ->
React(-2). No draws.

## HandleSocialAwareness 0x00513B30 (vslot 0x5E0)

SocialAwareness (+0x3F3C) Init 0x00513A70: +0x3F3C 300, +0x3F40 150, +0x3F44 70, +0x3F48 70,
+0x3F4C 0, 600 dwords frame-last-noticed (by sprite id) at +0x3F50, +0x48B0 0, smart pointers
+0x48B4 (raw +0x48C0, the dragged sprite), +0x48C4 (+0x48D0 diversion), +0x48D4 (+0x48E0 head
target to restore).

Rects from the pet's draw rect: A +-+0x3F3C, B +-+0x3F40, C = A +- (adj 0 == 0 ? 500 : 200).
Diversion end, other pets (PushEvent(0x13, Empty, pet)), toys every 42 ticks (0x13 or 0x15),
dragged sprite and mice every 5 ticks (0x14): see the docstring. Draws: rand2(10, 30) and
rand2(-1, 4) at every diversion start (only with +0x3EA4). Lone pet with no toys: none.

## HandleUserTugging 0x004BBD70 / HandlePetting 0x004BBFC0

See the docstrings. Tugging draws percentChance(MapTraitToRange(2, 80, 0)) and (when it passes)
percentChance(MapTraitToRange(4, 100, 0)) only on a left-press frame with the cursor in the rect of
the sprite the pet holds (+0x4970 clear): let go -> DetachSprites, AttachedToGrabbing, sound 9; a
dog holding it in the mouth and not letting go -> +0x4970 = 1, NewState(0x3B) (tools/pethand.py).
While tugged (+0x4970 set) a goal of priority >= 100 present (the test at 0x004BBF9C is `!= NULL`)
-> CleanUpAfterTugging(0). Petting draws
percentChance(75) only when GetSpriteAttitude(0x25).PickState() == 1 at the start of petting. A
lone pet with no input: no draws (WhichBallBeingPet returns MapFromUBall(0)).

## HandleCaseZSort 0x004BB0D0 (vslot 0x4DC)

+0x4928 = 0; case held by the cursor -> +0x4930 = 0; with the case here: the pet's hand against
the case's bottom edge pushes the case (percentChance(25), a rand() % 7 sound every 5th frame when
it moved right / down) and z-fixes the pet to the case (casezsort.md); always: +0x3DEC/+0x3DF0
= GetHandBorderPoint (0x4F8), +0x3DF4/+0x3DF8 = GetDrawPoint (0x34).

## HandleCatnipped 0x004BC4D0 (vslot 0x4F4)

VeterinaryHistory::Record('CATN', GetPetBiorhythm2(4), 0x3C); +0x3F38 vslot 0x2AC(5, -1);
switch GetSpriteAttitude(0x26).PickState() (table 0x004BCB60):
1: +0x3E39 = 1. 2: DeleteAllGoalsBeyondIndex(-1, 0), b0 = 0, AddGoal(Sleep 0x57, 0x63, 1, 1, 0).
3: delete, b3 = 100, b0 = 25, DetachSprites(-1, 0x29A), AddGoal(Emotional 0x19, 0x63, 0x198, 0,
0), return. 4: IncrementTraitValue3(4, 100) (no-op), AddGoal(Naughty 0x3E, 0x63), return.
5: b5 = 100. 6: AddGoal(Insanity 0x2F, 0x63), return. Cases 1, 2, 5, other: unless the bool,
AddGoal(Emotional, 0x63, Empty, Empty, 0x12E, 0, -1).

## EmotionManager (vtable 0x0059AC40, +0x3D58)

+4 30 EmotionTokens (0x30 bytes: +4 id, -1 empty; +0x14 sp1; +0x24 sp2; +0x28 dispatched flag;
+0x2C value), +0x10 countdown, +0x14 pet.

EmotionFear 0x004D3420 (vslot 0x76C), transcribed (`emotion_fear`):
- The common head with 75 (> 75: DeleteAllGoalsWithSprite sp1 and sp2). value <= 75 -> value -= 1,
  return.
- Neglect: g_ShlGlobals+0x274 != 0, not +0x2B, GetPetBiorhythm2(7) >= PetzInfo+0x1C and
  days = ftol((now - PetzInfo+0x44) / 86400) > 0 (and not +0x2B again): host char (vslot 0x92C)
  -> +0x4B80 = GetAnyOffEdgePoint(this), the target sprite (vslot 0x38),
  DeleteAllGoalsBeyondIndex(-1, 0), DetachSprites(5, 0x29A), +0x4B9A = 1, AddGoal(GoToSprite 0x23,
  0x63, +0x4AF0, Empty, +0x3E08, -1, -1); else AddGoal(EnterPetDoor 0x1A, 0x63, Empty, Empty, -1,
  -1, -1). Both return past the decrement (jump to 0x004D3A28): the value stays.
- Else percentChance(MapTraitToRange(13, 0, 100)): no Insanity goal (GetCurrentGoalOf(0x2F)) ->
  AddGoal(Insanity 0x2F, 0x63, Empty, Empty, -1, -1, -1).
- Else value <= 85 and GetDistanceToSprite1(sp1) >= MapTraitToRange(3, 5, 1) * +0x3E08 -> nothing;
  else no RunAwayFromSprite goal with sp1 -> AddGoal(0x52, 0x62 + (value == 100), sp1, Empty,
  value == 100, -1, -1).
- value -= 1 (0x004D3A25).
Draws: one percentChance, only past the head and the neglect test.

Who makes emotion tokens (xref of EmotionToken::EmotionToken 0x0049B050): EventPet 0x0049F4AB
(another pet; TBD), StateHeld::Execute 0x004A4E44 (fear 6 / anger 4 at the cursor, 90; pethand),
HandleRewarded, HandleDisciplined (5 sites), and the Jack O'Lantern toy (TBD). A free lone pet
makes none.

- InitEmotions 0x0049B380: countdown 0x1C, tokens empty.
- UpdateEmotions 0x0049B3D0: --countdown, at <= 0: = 14 and every token up to the first empty:
  value <= 0 -> DeleteEmotion(i) (the shifted-in token is skipped this round), else
  DispatchEmotions. First pass at tick 28, then every 14 ticks.
- AddEmotion 0x0049B490: both sprites non-NULL; same id+sprites -> raise value; full -> warning;
  pet in state 0x30 -> not added; else first empty, +0x28 = 0.
- DeleteEmotion 0x0049B590: shift down, clear 29. GetEmotionValueTowardsSprite 0x0049B5D0: first
  id + sp1 match.
- DispatchEmotions 0x004D2EF0 (vslot 0x300): skip in state 0x30 or ftol(difftime(now, +0x3ED0))
  < 5; 1 Happy 0x004D30C0, 2 Sad 0x004D3110, 4 Anger 0x004D3160, 5 Crave 0x004D3380, 6 Fear
  0x004D3420, 8 Jealous 0x004D3A50, 10 Shame 0x004D3C60; 3, 7, 9 nothing (their value never
  decays).
- Common head: first dispatch sets +0x28; value > 75 (Crave: 90) -> DeleteAllGoalsWithSprite(sp1)
  and (sp2). Every handler ends with value -= 1.
- Anger: value >= 90, no Emotional goal with sp1 -> AddGoal(Emotional, 0x62, sp1, sp2, 0x1F1, 1,
  1). Crave: value > 85, no goal with sp1 nor sp2 -> SearchAndAddGoal(0, 0x14, sp1, sp2, 0).
  Jealous: value == 100 -> AddGoal(Emotional, 0x62, sp1, sp2, 0x1F1 + (r.f8 != 0), 1, r.f0 ==
  0) with r = GetSpriteRelationship(sp1, 0). Shame: value == 100 and a dog -> (0x1F4, 1, 0).
- GetOverallEmotionValue 0x004D2FD0 (vslot 0x2EC): pairs (1,2) .. (9,10); v = clamp(50 +
  sum(a) - sum(b), 0, 100) over tokens up to an id of 0 (sic); a -> v, b -> 100 - v.

A lone pet gets no emotions (AddEmotion's callers are interactions).

## Lone pet, per tick (port defaults)

No draws except HandleBiorhythms' search every 141 ticks (from tick 71) and GenerateNewGoal's
when it runs. Events: the scene's PushEventToAllPetz (Kitchen 0x11 / 0x12 when the user turns a
tap, Back Yard 0xD from DistantDog when +0x941 is set, Snow Scene 0xD from ActCold /
RunAndSlide) and the pet's own 0x13 / 0x15 (HandleSocialAwareness); in the adoption centre the
5% PushEvent(0x33, Empty, cursor) -> EventCursor 0x33 (no basket: nothing), GotPlayedWith,
SearchAndAddGoal(0, 0x33).

## PORT

- XBrain clock = petbrain's sm.clock (tick * 30 // 17); time(NULL) = gm.clock.
- Saved b2/b7/b8 = 50/0/30, saved more than 30 min ago (PORT_SAVED_BIO / PORT_MINUTES_SINCE_SAVE).
- Genome traits all 50 (PORT_TRAIT); GetSpriteRelationship f0 50 f4 0 f8 0.
- Host is an Area; no host sprite; no other pets, toys, mice, user grab, voice, case/shelf.
- Untranscribed callees logged `('unported', name, ...)`: HandleSpriteDestroyed, LearnTrick, the
  Event* handlers except EventCursor 0x33, LookAtSprite1, ReactToVoiceInterpretation,
  CleanUpAfterTugging/Petting, HandleRewarded (here only; with pethand merged, the real ones),
  petting cursor/fuzz/modes, ModifyCourtshipStage,
  InfectOthers, CarryBaby (False), the +0x330C vslot 0x2F4.
- the Sprite_Util carriers' rect; PushEventToAllPetz's mice
  (e 0xB) part.
- SetFatness and UpdateLinezFileStuff are ported (pets3.md, growth.md).

## TBD

- The Event* handlers not in tools/goalevent.py (EventCursor 0x2F / 0x31 / 0x32, EventIngested,
  EventLedgesRemoved, EventOverDisciplined, EventUnfamiliarSprite and EventWateringCan are there;
  EventLoudNoise here), notably EventPet 0x0049EB80 (the emotion tokens between pets).
- PushEventToAllPetz callers with no port log yet (each needs a run.event(..., 'petEvent', e)
  in its module, then delivery is automatic): Gypsy Circus.env, Editor.env; toys Auto-Rolling
  Ball, Carrot Seeds, Catz Plush, Coal Bag, Dogz Plush, Flute, Music Box, Propeller Plane, Red
  Boomerang, Red Toy Car, Surprise, Xmas Light Box, Xmas Ornament Box; exe Sprite_Toss::RunUpdate
  0x00582692 (5, toy, cursor; Green Flying Disk), AlpoSprite::RunClicksGrabbed 0x00521880 (2,
  this, grabber) / RunClicksDropped 0x005218B0 (3), AddInHostExtraCode 0x00522070 (1, into the
  case) / RemInHostExtraCode 0x005220B0 (0), CursorSprite::RunUpdate 0x0053362B (0x2F, Empty,
  cursor), PetModule::DoDrawFrame (voice 0x34 / 0x35), Sprite_Balloon::DoInflate, Sprite_Danc,
  Sprite_Case, StateEnterPetDoor, HandleDisciplined, StateBeOnLedge_ScriptEnd,
  Area_Fullscreen::RealGoToArea, DoPhotoDialog.
- (Allele::PickState 0x00539D20 draws nothing: the lowest set bit; emotions.md.)
- (HandleCaseZSort's case branch: done, casezsort.md.)
- Personality+4 (RelaxAssociations interval) initial value; the biorhythm meanings (0..7).
- Who sets +0x3E39 readers, +0x3EA4/+0x3EA5 for a normal pet.
- Init draw in PetzInternals::Init 0x0054CD80: +0x3ED9 = (rand()>>2) % 100 < 5 (before
  LoadPetBiorhythms; not in petsensors' init).

## Errors in ../brain.md

- §1 "CatSprite vtable differs in a few slots (TBD)": only slots +0x00, +0x14, +0x18.
- §1 step "+0x4940 refresh TBD": clears the other pet's +0x3B8C / +0x3B90 and +0x4940.
- §1 CarryPet: GoalToken(10, 0x63, sp1 = Empty, sp2 = FindPetByDependentID(GetDependentID()), 1,
  -1, -1); petbrain.run_update puts the pet in sp1 and passes 1 as the id. petbrain.run_update
  also skips the +0x4940 clearing and the +0x330C tail.
- §3.3: pets use only XBrain types 1 (static) and 2 (centring), not sine/square; the
  "0x1274FF-tick wrap" is a reset at >= 0x127500 with age += 6; the goal-search countdown starts
  at 70 (0x46) then 140 (0x8C); LoadPetBiorhythms' threshold is 30 minutes, not days;
  Increment/DecrementTraitValue3 are no-ops.
