#!/usr/bin/env python3
"""The per-tick "sensors" of PetSprite::RunUpdate 0x0054E9A0 (docs/reverse-engineering/brain.md §1), transcribed from
`Petz 4.exe` (docs/reverse-engineering/notes/petsensors.md has the evidence, the field tables, the PORT and TBD lists).

Everything here runs before the GoalManager in RunUpdate:

    AlpoSprite::RunUpdate                      (not here)
    run_sensors_pre()        -> bool           +0x3E20++, ..., HandleCatnipped, HandleEvents,
                                               the +0x492C CarryBaby countdown (False = RunUpdate
                                               returns here), HandleVoiceRecognition,
                                               HandleMiscEnvironment / HandleMiscLayering (the
                                               lead's, called if the Brain has them),
                                               HandleSocialAwareness, HandleUserTugging,
                                               HandlePetting, HandleBiorhythms, HandleEvents
    run_emotions()                             EmotionManager::UpdateEmotions
    gm.update_goals(); sm.update_state()       (not here)
    handle_case_z_sort()                       vslot 0x4DC
    (SliderWindow, UpdateShiftSprite 0x108)    (not here)
    run_sensors_tail()                         the +0x330C sprite check, +0x4910 = 0

CatSprite (0x0059FA30) and DogSprite (0x005A0448) override only vslots 0x00, 0x14 and 0x18 of
PetSprite's 611-slot vtable 0x0059EFC8, so every handler here is PetSprite's.

`SensorsMixin` is meant to come *before* petbrain.Brain in the class bases
(`class Pet(SensorsMixin, Brain)`): petbrain.Brain defines no-op stand-ins with the same names
(handle_events, handle_biorhythms, update_emotions, handle_social_awareness, handle_user_tugging,
handle_petting, handle_voice_recognition, handle_case_z_sort, carry_baby, biorhythm) and
goalfilters.FilterMixin defines PORT versions of get_pet_biorhythm2 / emotion_of that the real
ones here must override.  Call `init_sensors()` once after the GoalManager exists.

Every rand() draw is at the original's place: percentChance (vslot 0x2BC) and rand2 0x0046C0E0
draw through `self.rng`.  Every world query (other pets, cursor / user grab, voice input, toys,
mice, the case, the pet's host, genome traits) is a method whose PORT stand-in is a lone adult pet
in a playscene with no user input.  Calls into functions that are not transcribed are logged with
`self.ev(...)` (PORT).  Clocks: XBrain reads timeGetTime()/17 (`time_get_time17`), the emotion
and association code time(NULL) (`time_now`), the social code g_ShlGlobals+0x360 (`frame`).

    python tools/petsensors.py        self-test: 3000 ticks, MSVCRT rand seed 1
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import banner as BN  # noqa: E402
import goalmanager as GM  # noqa: E402
import fdlibm  # noqa: E402  PORT: fdlibm (= V8 Math) instead of the x87 fsin/fcos/fpatan (and CRT pow)

EMPTY = GM.EMPTY_SPRITE          # g_EmptySprite 0x00644018 (None unless goalmanager sets a sentinel)
CURSOR = 'cursor'                # g_CursorSprite 0x00643548 (petbrain.CURSOR)

TWO_PI = 6.283185307179586       # double 0x0063B0D8, copied from 0x00598338 by a static initialiser (store at 0x004313AC)
U32 = 0xFFFFFFFF

# PetBiorhythm indices (XBrain i at PetzInfo+0x9B0 + i*0x2C).  Meanings inferred from the code that
# reads them (TBD names): 0 energy-like (centre 0), 1 (centre 0), 2 weight/fatness, 3 and 4 (centre
# 0, 5 s), 5 (set with 3 by InfectOthers), 6 (centre 10), 7 neglect (GotPlayedWith), 8 age.
N_BIO = 9
JUVENILE_AGE = 12                # PetzInfo::GetJuvenileAge 0x00556BD0
ADULT_AGE = 30                   # PetzInfo::GetAdultAge 0x00556C70
INFANT_AGE = 6                   # PetzInfo::GetInfantAge 0x00556B90
AGE_WRAP = 0x127500              # HandleBiorhythms: +0x3E40 ticks between age steps
JUVENILE_SCALE = 5.555555555555555   # double 0x005A0F58 (GetIsAdult 0x00556CD9 / GetIsJuvenile)

# goal ids used here (petbrain.GOAL_NAMES)
G_CARRY_PET, G_DEFEND_ME, G_EMOTIONAL, G_GREET_PET = 0x0A, 0x15, 0x19, 0x22
G_IN_BASKET, G_INSANITY, G_NAUGHTY, G_SLEEP, G_SUCKLE = 0x2E, 0x2F, 0x3E, 0x57, 0x63
G_PAUSE, G_LOOK_AROUND_AT_TOYS, G_TRAIN_TRICKS = 0x45, 0x34, 0x67
G_ENTER_PET_DOOR, G_GO_TO_SPRITE, G_RUN_AWAY_FROM_SPRITE, G_SPRAYED = 0x1A, 0x23, 0x52, 0x5D


def ftol(x):
    """_ftol 0x00585200: truncation toward zero."""
    return int(x)


def s32(v):
    v &= U32
    return v - (1 << 32) if v & 0x80000000 else v


def round_half_away(x):
    """The x87 sequence in XBrain::SetVal / Update: c = ftol(x); x > 0: c + (x - c >= 0.5);
    x < 0: c - (c - x >= 0.5); x == 0 (or NaN): 0."""
    if x > 0:
        c = ftol(x)
        return c + 1 if (x - c) >= 0.5 else c
    if x < 0:
        c = ftol(x)
        return c - 1 if (c - x) >= 0.5 else c
    return 0


def c_div(a, b):
    return GM.c_div(a, b)


def c_rem(a, b):
    return GM.c_rem(a, b)


def _in_rect(x, y, r):
    return r[0] <= x < r[2] and r[1] <= y < r[3]


def _overlap(a, r):
    """a.x0 < r.x1 and a.y0 < r.y1 and a.x1 > r.x0 and a.y1 > r.y0 (the inlined rect test)."""
    return a[0] < r[2] and a[1] < r[3] and a[2] > r[0] and a[3] > r[1]


# ------------------------------------------------------------------------------------------------
# XBrain (biorhythm), 0x2C bytes, vtable 0x00598344 (16 slots)

class XBrain:
    """XBrain::XBrain 0x00430EE0: val (+4) = prev (+8) = weight (+0x10) = 50, type (+0x1C) =
    rate (+0x18) = next (+0x24) = phase (+0x28) = 0; +0xC / +0x14 / +0x20 are not set (0 here).
    `clock17` stands for timeGetTime() / 17 (u32)."""

    def __init__(self, clock17):
        self.clock17 = clock17
        self.val = 50          # +0x04  GetVal (slot 0xC); the only field StreamOut/In save
        self.prev = 50         # +0x08  the value before the last change (GetDerivative = val - prev)
        self.period = 0        # +0x0C  SetPeriodicity (seconds; x60 in clock17 units)
        self.weight = 50       # +0x10  SetPeriodicityWeight
        self.center = 0        # +0x14  SetCenterVal (clamped 0..100)
        self.rate = 0          # +0x18  SetCenteringRate (seconds; x60)
        self.type = 0          # +0x1C  BrainType: 2 centring, 3 sine, 4 square, else static
        self.index = 0         # +0x20  InitBrain's second argument
        self.next = 0          # +0x24  type 2: next step time (clock17 units, u32)
        self.phase = 0         # +0x28  type 3/4: phase offset (clock17 units)

    def init_brain(self, type_, index):        # slot 0x04, 0x00430F60
        self.type = type_
        self.index = index

    def get_val(self):                         # slot 0x0C, 0x00430F80
        return self.val

    def set_val(self, v):
        """slot 0x10, XBrain::SetVal 0x00430F90: clamp 0..100; a sine brain (type 3) gets the phase
        that puts the wave at v now: s = asin(2 * pow(v * 0.01, w * 0.02) - 1) (+2pi if < 0),
        phase = round(s * P60 / 2pi) - now.  +8 is not touched."""
        v = 0 if v < 0 else (100 if v > 100 else v)
        if self.type == 3:
            p = fdlibm.pow(v * 0.01, self.weight * 0.02) if v or self.weight else 1.0
            s = fdlibm.asin(max(-1.0, min(1.0, p + p - 1.0)))
            if s < 0.0:
                s += TWO_PI
            p60 = (self.period * 60) & U32                  # fild qword {P*60, 0}
            n = round_half_away(s * p60 / TWO_PI)
            self.phase = s32(n - self.clock17())
        self.val = v

    def increment(self, n):                    # slot 0x14, 0x004310A0: SetVal(val + n)
        self.set_val(self.val + n)

    def decrement(self, n):                    # slot 0x18, 0x004310C0: SetVal(val - n)
        self.set_val(self.val - n)

    def set_periodicity(self, p):              # slot 0x1C
        self.period = p

    def set_periodicity_weight(self, w):       # slot 0x20
        self.weight = w

    def get_derivative(self):                  # slot 0x24
        return self.val - self.prev

    def set_center_val(self, c):               # slot 0x28, clamped 0..100
        self.center = 0 if c < 0 else (100 if c > 100 else c)

    def set_centering_rate(self, r):           # slot 0x2C
        self.rate = r

    def get_center_val(self):                  # slot 0x30
        return self.center

    def get_type(self):                        # slot 0x34
        return self.type

    def update(self):
        """slot 0x08, XBrain::Update 0x00431140 (every tick from HandleBiorhythms).
        type 2: if next < now (u32): one step toward the centre (val < c: +1; then val > c: -1),
                next = now + rate * 60.
        type 3: t = now + phase (u32); val = round(pow((sin(2pi t / P60) + 1) / 2, 50 / w) * 100).
        type 4: val = 100 if (now + phase) % P60 < ftol(w * P60 * 0.01) else 0.
        A changed value moves the old one to +8."""
        old = self.val
        if self.type == 2:
            now = self.clock17() & U32
            if (self.next & U32) < now:
                if self.val < self.center:
                    self.val += 1
                if self.val > self.center:
                    self.val -= 1
                self.next = (self.clock17() + self.rate * 60) & U32
        elif self.type == 3:
            t = (self.clock17() + self.phase) & U32
            p60 = (self.period * 60) & U32
            x = fdlibm.sin(TWO_PI * t / p60) if p60 else float('nan')
            y = (x + 1.0) * 0.5
            try:
                e = 50.0 / self.weight
                # NaN where math.pow raised ValueError (0 ** negative), as faithful/petsensors.js
                v = float('nan') if y == 0.0 and e < 0 else fdlibm.pow(y, e) * 100.0
            except ZeroDivisionError:
                v = float('nan')
            self.val = round_half_away(v) if v == v else 0
        elif self.type == 4:
            p60 = (self.period * 60) & U32
            m = ((self.clock17() + self.phase) & U32) % p60 if p60 else 0
            thr = ftol(float(self.weight * s32(p60)) * 0.01)
            self.val = 100 if m < thr else 0
        if self.val != old:
            self.prev = old


# ------------------------------------------------------------------------------------------------
# Tokens

class EventToken(GM.SpritePair):
    """EventToken (0x28 bytes): +4 id (-1 = invalid), +8 XTSmartPtr sp1 (pointer +0x14), +0x18
    XTSmartPtr sp2 (pointer +0x24).  operator== (InteractionToken 0x004B6CB0): id and both
    pointers.  vslot 4 (Initialize) invalidates."""

    def __init__(self, id_=-1, sp1=None, sp2=None):
        self.id, self.sp1, self.sp2 = id_, sp1, sp2

    def initialize(self):
        self.id, self.sp1, self.sp2 = -1, GM.NULL, GM.NULL

    def same(self, o):
        return self.id == o.id and self.p1 is o.p1 and self.p2 is o.p2

    def __repr__(self):
        return 'Event(0x%X, %r, %r)' % (self.id, self.sp1, self.sp2)


class EmotionToken:
    """EmotionToken (0x30 bytes, vtable 0x0059AC34): +4 id (-1 empty; 1..10, pairs 1/2 3/4 5/6
    7/8 9/10), +0x14 sp1, +0x24 sp2, +0x28 dispatched-once flag (AddEmotion stores 0), +0x2C
    value (strength; -1 per dispatch, deleted at < 1)."""

    def __init__(self, id_=-1, sp1=None, sp2=None, f28=0, value=0):
        self.id, self.sp1, self.sp2, self.f28, self.value = id_, sp1, sp2, f28, value

    def clear(self):
        self.id, self.sp1, self.sp2, self.f28, self.value = -1, None, None, 0, 0

    def assign(self, o):
        self.id, self.sp1, self.sp2, self.f28, self.value = o.id, o.sp1, o.sp2, o.f28, o.value

    def __repr__(self):
        return 'Emotion(%d, %r, %r, f28=%d, v=%d)' % (self.id, self.sp1, self.sp2, self.f28, self.value)


class VoicePhraseToken:
    """VoicePhraseToken (0x10 bytes, ctor 0x0056C130): +4 phrase, +8 frame, +0xC handled byte."""

    def __init__(self, phrase, frame):
        self.phrase, self.frame, self.handled = phrase, frame, 0


N_EMOTIONS = 30


class EmotionManager:
    """EmotionManager (vtable 0x0059AC40; the pet's at +0x3D58): +4 pfvector of 30 EmotionTokens,
    +0x10 countdown, +0x14 the pet."""

    def __init__(self):
        self.tokens = [EmotionToken() for _ in range(N_EMOTIONS)]
        self.countdown = 0
        self.pet = None

    def init_emotions(self, pet):
        """InitEmotions 0x0049B380 (slot 4): +0x14 = pet, countdown 0x1C, the tokens rebuilt
        (destroyed, then 0x0049B7F0 over the same storage: empty), PrintOutEmotions."""
        self.pet = pet
        self.countdown = 0x1C
        for t in self.tokens:
            t.clear()

    def update_emotions(self):
        """UpdateEmotions 0x0049B3D0 (slot 8): --countdown; at <= 0: countdown = 14, then for
        i = 0..29 until an id of -1: value < 1 -> DeleteEmotion(i) (the next token shifts into i
        and is skipped this round), else pet vslot 0x300 DispatchEmotions(token); PrintOutEmotions."""
        self.countdown -= 1
        if self.countdown > 0:
            return
        self.countdown = 0xE
        for i in range(N_EMOTIONS):
            t = self.tokens[i]
            if t.id == -1:
                break
            if t.value <= 0:
                self.delete_emotion(i)
            else:
                self.pet.dispatch_emotions(t)

    def clear_emotion(self, i):                # slot 0xC
        self.tokens[i].clear()

    def copy_emotion(self, src, dst):          # slot 0x10 (src, dst)
        self.tokens[dst].assign(self.tokens[src])

    def add_emotion(self, tok):
        """AddEmotion 0x0049B490 (slot 0x14): needs both sprites non-NULL; a token with the same id
        and sprites (searched up to the first empty) only has its value raised to tok's; else the
        first empty slot gets it (+0x28 = 0) unless the pet's current state is 0x30; a full list
        logs '## WARNING: Cannot add emotion %s, list is full!!'."""
        if self.pet._is_null(tok.sp1) or self.pet._is_null(tok.sp2):
            return
        i = 0
        while i < N_EMOTIONS:
            t = self.tokens[i]
            if t.id == -1:
                break
            if t.id == tok.id and t.sp1 is tok.sp1 and t.sp2 is tok.sp2:
                if t.value < tok.value:
                    t.value = tok.value
                return
            i += 1
        if i == N_EMOTIONS:
            self.pet.ev('emotion.full', tok.id)
            return
        if self.pet.state() == 0x30:                 # GetPetCurrentState1 (vslot 0x714)
            return
        self.tokens[i].assign(tok)
        self.tokens[i].f28 = 0

    def delete_all_emotions_with_sprite(self, sp):
        """DeleteAllEmotionsWithSprite 0x0049B700 (slot 0x24): from token 0 up to the first id of -1,
        a token with sp as sprite 1 or 2 -> DeleteEmotion(i) and the scan restarts at 0."""
        i = 0
        while i < N_EMOTIONS:
            t = self.tokens[i]
            if t.id == -1:
                break
            if t.sp1 is sp or t.sp2 is sp:
                self.delete_emotion(i)
                i = -1
            i += 1

    def delete_emotion(self, i):
        """DeleteEmotion 0x0049B590 (slot 0x18): CopyEmotion(j + 1, j) for j = i..28, ClearEmotion(29)."""
        for j in range(i, N_EMOTIONS - 1):
            self.copy_emotion(j + 1, j)
        self.clear_emotion(N_EMOTIONS - 1)

    def get_emotion_value_towards_sprite(self, id_, sp):
        """slot 0x1C, 0x0049B5D0: the first token (up to an empty one) with this id and sp1 -> its
        value, else 0."""
        for t in self.tokens:
            if t.id == -1:
                break
            if t.id == id_ and t.sp1 is sp:
                return t.value
        return 0


# ------------------------------------------------------------------------------------------------
# Event routing between sprites

def pet_brains(run):
    """g_PetSpriteList 0x00643B0C as PushEventToAllPetz screens it (PetzMatch, flags 0, 0x0054B48B): every pet
    of the game, wherever it is, in the order of the list.  PORT: those with a brain (a pet without one has no
    event queue); without a session the run's."""
    ob = getattr(run, 'session', None)
    if ob is not None:
        return [b for b in ob.all_pets() if hasattr(b, 'push_event')]
    return [p.brain for p in list(getattr(run, 'beh', {}).values())
            if getattr(p, 'brain', None) is not None and hasattr(p.brain, 'push_event')]


def brain_of(sp):
    """The PetSprite behind a pet sprite argument (a run sprite dict with 'pet'), else None."""
    if isinstance(sp, dict):
        p = sp.get('pet')
        return getattr(p, 'brain', None) if p is not None else None
    return None


def _to_be_deleted(sp):
    return isinstance(sp, dict) and bool((sp.get('vars') or {}).get('delete'))


def push_event_to_all_petz(run, e, sp1, sp2, exclude):
    """PushEventToAllPetz 0x0054B3B0 (cdecl)(EventName e, AlpoSprite *sp1, *sp2, *exclude):
    e == 0xB first: every mouse of g_PetSpriteList (Match::ScreenList with MiceMatch, flags 0)
    other than `exclude` gets vslot 0x464(sp1) (HandleSpriteDestroyed, tools/mice.py); then every
    pet (PetzMatch, flags 0) other than `exclude` gets PushEvent(e, sp1, sp2) (vslot 0x77C).
    Neither hears it when it is to be deleted itself (Match::ScreenAlpo 0x00545980 asks vslot 0x68).
    No draws (but a mouse's GetNextCuriosity)."""
    if e == 0xB:
        for m in getattr(getattr(run, 'session', None), 'mice', None) or []:
            if (exclude is None or m.s is not exclude) and not _to_be_deleted(m.s):
                m.handle_sprite_destroyed(sp1)
    for b in pet_brains(run):
        if exclude is not None and b.sprite is exclude or _to_be_deleted(b.sprite):
            continue
        b.push_event(e, sp1, sp2)


# The Sprite_Util objects the areas create for their pet events (not scene sprites in the port's
# model): the run event's carrier argument -> the util's name (+0x369A).  Each is a Sprite_Util
# (ctor 0x00566EE0, InitUtil 0x00566FE0) with that name and adj 0 = 5 (vslot 0x190 SetAdjValue(0,
# 5)): Back Yard 0x10002830 (+0x950 "DistantDog"), Snow Scene 0x10003310 (+0x95C "ActCold") and
# 0x10003412 (+0x960 "RunAndSlide").
UTIL_SPRITES = {'distantDog': 'DistantDog', 'actCold': 'ActCold', 'runAndSlide': 'RunAndSlide'}


def util_sprite(run, key):
    """PORT: a stand-in for the area's Sprite_Util `key` (UTIL_SPRITES), made once per run (kept in
    run.vars['utilSprites']): name, adj 0 = 5, the other adjs -1, an empty rect (TBD what
    InitUtil leaves there); not in any host."""
    from spritesearch import ADJ_N
    utils = run.vars.setdefault('utilSprites', {})
    sp = utils.get(key)
    if sp is None:
        name = UTIL_SPRITES[key]
        sp = utils[key] = {'id': name, 'rect': [0, 0, 0, 0], 'frame': -1, 'strip': None,
                           'vars': {'name': name, 'adj': [5] + [-1] * (ADJ_N - 1)}}
    return sp


def scene_event_args(run, ev):
    """A logged PushEventToAllPetz of the playscene / toy code (tools/scenebeh, tools/toybeh:
    run.event(p, 'petEvent' or 'pet event', e[, carrier])) -> (e, sp1, sp2, exclude), or None for
    any other run event.  Every logging site pushes (e, this, g_EmptySprite, 0) (Family Room
    0x100016B9 / 0x1000177F / 0x100029F1, Kitchen 0x10001640 / 0x10001FED, exe Sprite_Cabn::
    RunClicks 0x0055B140 / 0x0055B1DF, Wild West 0x10002398 / 0x10002844 / 0x100029B9, Genie Lamp
    0x10001741 / 0x100017E7, Parrot Plush 0x100017ED / 0x10001948, Snake Basket 0x10001451)
    except the areas' util sprites (Back Yard 0x10001A0E: +0x950; Snow Scene 0x100028EF ...:
    +0x95C / +0x960), whose carrier the event names.  A PushEvent the scene code makes on one pet
    directly (the Beach wave 0x10001243: (0xE, wave, g_EmptySprite) on the pets it overlaps) is
    logged run.event(p, 'pushEvent', e, pet id): its `exclude` slot is then ('only', pet id).
    AlpoSprite::RunClicksGrabbed 0x00521880 / RunClicksDropped 0x005218B0 (tools/toybeh/_grab.py)
    push (2 / 3 / 5, this, the grabber, 0): logged run.event(t, 'petEventFrom', e, grabber)."""
    _, src, what, args = ev
    if what == 'petEventFrom' and len(args) == 2:
        sp1 = run.props.get(src) or next((q for q in run.area if q.get('id') == src), None)
        return args[0], sp1, EMPTY if args[1] is None else args[1], None
    if what == 'pushEvent' and len(args) == 2:
        sp1 = run.props.get(src) or next((q for q in run.area if q.get('id') == src), None)
        return args[0], sp1, EMPTY, ('only', args[1])
    if what not in ('petEvent', 'pet event') or not args:
        return None
    e = args[0]
    if len(args) > 1:
        c = args[1]
        sp1 = util_sprite(run, c) if c in UTIL_SPRITES else run.props.get(c, c)
    else:
        sp1 = run.props.get(src)
        if sp1 is None:
            sp1 = next((q for q in run.area if q.get('id') == src), None)
    return e, sp1, EMPTY, None


SCENE_EVENTS = ('petEvent', 'pet event', 'petEventFrom', 'pushEvent')


def deliver_scene_event(run, ev):
    """The PushEvent(s) behind a run event of SCENE_EVENTS (scene_event_args), made as it is logged
    (SceneRun.event).  No draws."""
    a = scene_event_args(run, ev)
    if a is None:
        return
    e, sp1, sp2, exclude = a
    if not isinstance(exclude, tuple):
        push_event_to_all_petz(run, e, sp1, sp2, exclude)
        return
    for b in pet_brains(run):                                # a PushEvent on one pet
        if isinstance(b.sprite, dict) and b.sprite.get('id') == exclude[1]:
            b.push_event(e, sp1, sp2)


# ------------------------------------------------------------------------------------------------
# The mixin

def growth_of(age):
    """UpdateLinezFileStuff 0x0051AA30's two numbers for an age (biorhythm 8) -> (fudge, blend): younger
    than GetJuvenileAge (12): the scales ftol((12 - age) * 2) smaller, blend 0 (all child); else
    blend = ftol((age - 12) * 100 / 88) percent adult (a grown pet of 30: 20; 100: 100)."""
    if age < JUVENILE_AGE:
        return ftol(float(JUVENILE_AGE - age) * 2.0), 0
    return 0, ftol(float(age - JUVENILE_AGE) * 100.0 / float(100 - JUVENILE_AGE))


class SensorsMixin:
    """The RunUpdate sensors on the pet.  Fields are named by PetSprite offset (PetzInternals at
    +0x3E08 is initialised by PetzInternals::Init 0x0054CD80, SocialAwareness at +0x3F3C by
    SocialAwareness::Init 0x00513A70, the rest by InitPetSprite 0x0054CF90)."""

    # PORT: the saved pet LoadPetBiorhythms reads
    PORT_SAVED_BIO = {2: 50, 7: 0, 8: ADULT_AGE}   # b2/b7/b8 as loaded from the .pet file
    PORT_SAVED_BRAINS = None
    PORT_MINUTES_SINCE_SAVE = 24 * 60              # > 30: LoadPetBiorhythms re-rolls b0,b1,b3..b6

    # -- init ---------------------------------------------------------------------------------
    def init_sensors(self):
        self.f3E20 = getattr(self, 'f3E20', 0)    # +0x3E20 the pet's tick counter
        self.f3E08 = getattr(self, 'f3E08', 0x82)  # +0x3E08 a distance (PetzInternals: 0x82)
        self.f3E10 = getattr(self, 'f3E10', 0)    # byte: set during the pet-door exit
        self.f3E30 = -1           # +0x3E30 (TrainTricks check in HandleEvents)
        self.f3E39 = 0            # byte: set by HandleBiorhythms / Petting / Catnipped draws (TBD reader)
        self.f3E40 = 0            # HandleBiorhythms tick counter (age step at 0x127500)
        self.f3E44 = 0x46         # biorhythm goal-search countdown (first search at tick 71)
        self.f3E48 = -1           # last age seen (UpdateLinezFileStuff on change)
        self.f3E4C = -1           # last b2 seen (SetFatness on change)
        self.f3EA4 = getattr(self, 'f3EA4', 0)    # byte: social (StateMetascript copies +0x4B98)
        self.f3EA5 = 0            # byte: events ignored (InitPetSprite sets it in some branches)
        self.f3ED0 = 0            # time_t: DispatchEmotions waits 5 s after it (ctor: time(NULL))
        self.f3ED4 = 0            # event-6 counter (decremented every tick, +5 per event 6)
        self.f3ED8 = 0            # byte: run HandleCatnipped next tick
        self.f3EE8 = 0            # nonzero: events ignored
        self.f3F38 = None         # a sprite whose vslot 0x2AC(5, -1) HandleCatnipped calls
        self.f3F3C, self.f3F40, self.f3F44, self.f3F48, self.f3F4C = 300, 0x96, 0x46, 0x46, 0
        self.f3F50 = {}           # SocialAwareness +0x14: frame last noticed, by sprite id (600 dwords)
        self.f48B0 = 0            # frame the user-grabbed sprite was last pushed as an event
        self.f48C0 = None         # that sprite (XTSmartPtr +0x48B4)
        self.f48D0 = None         # social diversion target (XTSmartPtr +0x48C4)
        self.f48E0 = None         # head-tracking target to restore (XTSmartPtr +0x48D4)
        self.f4910 = 0
        self.f4916 = self.f4917 = 0
        self.f4919 = 0            # byte: HandleSocialAwareness looks at toys every tick
        self.f491A = getattr(self, 'f491A', 0)
        self.f4924 = 1            # byte: HandleCaseZSort enabled
        self.f4928 = 0
        self.f492C = getattr(self, 'f492C', 0)    # CarryBaby countdown (set to 0xE by SwitchToNewEnvironment 0x0051B700)
        self.f4930 = 0
        self.f4940 = None         # another pet whose +0x3B8C/+0x3B90 RunUpdate clears
        self.f4970 = 0            # byte: being tugged by the user
        self.f4A50 = [0, 0, 0]    # HandlePetting: MapFromUBall(0) x3
        self.f4A5C = [0, 0, 0]
        self.f4A78 = self.f4A79 = self.f4A7A = 0
        self.f4A7C = 0
        self.f4A80 = 0
        self.f3DEC = self.f3DF0 = self.f3DF4 = self.f3DF8 = 0   # HandleCaseZSort positions
        self.f3DFC = self.f3E00 = self.f3E04 = 0
        self.f3B70 = getattr(self, 'f3B70', 0)
        self.f3310 = getattr(self, 'f3310', -1)   # the held sprite's ball (MapFromUBall(3) = mouth)
        self.f4B20 = None         # tugging: the cursor
        self.f4BA0 = 0
        self.f3B7C = 0
        self.f3B8C = getattr(self, 'f3B8C', None)
        self.f3B90 = getattr(self, 'f3B90', -1)
        self.events_q = []        # +0x4B4C EventList (data +0x4B4C, count +0x4B50, cap +0x4B54)
        self.f4B58 = 0            # byte: EventList +0xC (set by event 0xB) -> PrintOutGoals
        self.voice = []           # +0x4B5C pfvector<VoicePhraseToken> (count +0x4B60), the newest first
        # Personality (+0x4BDC, ctor 0x004CCEE0): +0 = time(NULL), the last relax time; +4 = goal
        # attitude 10 + 10, the relax interval in seconds (tools/personality.py).  PORT: 0x46 for a
        # brain without a personality (the self-tests' fakes)
        self.personality_t0 = self.time_now()
        pers = getattr(self, 'personality', None)
        self.personality_dt = pers.relax_interval() if pers is not None else 0x46
        if pers is not None and getattr(self, 'sprite', None) is not None:
            self.learn_new_pet_sprites()          # InitPetSprite's LearnAboutSprite calls
        self.fatness = None       # XBallz::SetFatness's last argument (event too)
        self.emotions = EmotionManager()          # +0x3D58
        self.emotions.init_emotions(self)
        self.bio = [XBrain(self.time_get_time17) for _ in range(N_BIO)]   # PetzInfo+0x9B0
        self.load_pet_biorhythms()

    def is_this_a_trainable_treat(self, sp):
        """PetSprite::IsThisATrainableTreat 0x0049CB00 (vslot 0x784): adj 0xB > 0x59 and adj 2 != 5
        and adj 0xC == 100."""
        if sp is None:
            return False
        return (self.get_adj_value_of(sp, 0xB) > 0x59 and self.get_adj_value_of(sp, 2) != 5
                and self.get_adj_value_of(sp, 0xC) == 100)

    def increment_trait_value3(self, sp, trait, n):
        """CharacterSprite::IncrementTraitValue3 0x00531C30 (vslot 0x41C): `ret 0xC`, a no-op."""

    def decrement_trait_value3(self, sp, trait, n):
        """CharacterSprite::DecrementTraitValue3 0x00531C40 (vslot 0x420): `ret 0xC`, a no-op."""

    def am_i_petting(self):
        """PetSprite::AmIPetting 0x00552180 (vslot 0x5DC): state 0x34..0x37."""
        return self.state() in (0x34, 0x35, 0x36, 0x37)

    def get_frame_last_noticed(self, sp_id):
        """PetSprite::GetFrameLastNoticed 0x005145D0 (vslot 0x5EC): SocialAwareness table; a sprite not in it
        (never noticed) -1000: noticed at once."""
        return self.f3F50.get(sp_id, -1000) if sp_id else -1000

    def set_frame_last_noticed(self, sp_id, f):
        """PetSprite::SetFrameLastNoticed 0x00514610 (vslot 0x5F0): 300 places; when they are taken a new one is lost."""
        if sp_id in self.f3F50 or len(self.f3F50) < 300:
            self.f3F50[sp_id] = f

    # -- biorhythms ---------------------------------------------------------------------------
    def biorhythm(self, i):
        """XBrain i's value (slot 0xC)."""
        return self.bio[i].get_val()

    def get_pet_biorhythm2(self, n):
        """PetSprite::GetPetBiorhythm2(this, n) 0x00490390 (vslot 0x718); for a non-pet sprite
        the original returns 50."""
        return self.bio[n].get_val()

    def set_pet_biorhythm3(self, n, v):
        """PetSprite::SetPetBiorhythm3(this, n, v) 0x004903D0 (vslot 0x71C): XBrain n SetVal."""
        self.bio[n].set_val(v)

    def get_is_newborn(self):
        """PetzInfo::GetIsNewborn 0x00556B60: 0 <= age < 6."""
        a = self.bio[8].get_val()
        return 0 <= a < INFANT_AGE

    def get_is_infant(self):
        """PetzInfo::GetIsInfant 0x00556BA0: 6 <= age < 12."""
        a = self.bio[8].get_val()
        return INFANT_AGE <= a < JUVENILE_AGE

    def get_is_adult(self):
        """PetzInfo::GetIsAdult 0x00556C80: age < 12 false; >= 30 true; between, one rand() draw:
        (rand() >> 2) % 100 < ftol((age - 12) * 5.5556) -> false (sic: older is less adult).  [ORIG-BUG OB-59]"""
        a = self.bio[8].get_val()
        if a < JUVENILE_AGE:
            return False
        if a >= ADULT_AGE:
            return True
        r = (self.rng.rand() >> 2) % 100
        return not (r < ftol((a - JUVENILE_AGE) * JUVENILE_SCALE))

    def load_pet_biorhythms(self):
        """PetSprite::LoadPetBiorhythms 0x0051AB40 (vslot 0x8E4, from InitPetSprite).
        Types: b0, b1 centring (centre 0, every 30 s), b2 static, b3, b4 centring (0, 5 s), b5
        static, b6 centring (10, 10 s), b7, b8 static.
        g_ShlGlobals+0x274 == 0 (adoption centre) or host character: b2 = 50, b7 = 0, b8 = host ?
        30 : 12.  Then unless (+0x274 set, not host, no screen saver, PetzInfo+4 == 0 and
        ftol(difftime(now, PetzInfo+0x48) / 60) <= 30 minutes): b0 = 100, b1 = 50,
        b3 = percentChance(b2 >= 25 ? 5 : 25) ? rand2(50, 100) : 0, b4 = 0,
        b5 = percentChance(5) && b8 > 0 ? rand2(50, 100) : 0, b6 = 0.  +0x3E48 = -1.
        PORT: in a playscene (+0x274 set) b2/b7/b8 come from the saved pet (PORT_SAVED_BIO) and it
        was saved PORT_MINUTES_SINCE_SAVE minutes ago; PetzInfo+4 is 0."""
        b = self.bio
        for i, (t, c, r) in ((0, (2, 0, 30)), (1, (2, 0, 30)), (2, (1, None, None)),
                             (3, (2, 0, 5)), (4, (2, 0, 5)), (6, (2, 10, 10)),
                             (5, (1, None, None)), (7, (1, None, None)), (8, (1, None, None))):
            b[i].init_brain(t, i)
            if c is not None:
                b[i].set_center_val(c)
                b[i].set_centering_rate(r)
        f274 = self.shl_byte('f274')
        host = self.am_i_host_char()
        if f274 == 0 or host:
            b[2].set_val(50)
            b[7].set_val(0)
            b[8].set_val(ADULT_AGE if host else JUVENILE_AGE)
        else:
            for i, v in self.PORT_SAVED_BIO.items():     # PORT: StreamIn of the .pet file
                b[i].val = v
            for x, q in zip(b, self.PORT_SAVED_BRAINS or ()):    # its last time out in this session (tools/petinit.py)
                x.prev, x.next, x.phase = q
        fresh = True
        if f274 != 0 and not host and not self.shl_byte('b2B') \
                and not getattr(self.petzinfo, 'f4', 0):
            if ftol(self.PORT_MINUTES_SINCE_SAVE) <= 0x1E:
                fresh = False
        if fresh:
            b[0].set_val(100)
            b[1].set_val(50)
            v3 = self.rand2(0x32, 0x64) if self.percent_chance(5 if b[2].get_val() >= 0x19 else 0x19) else 0
            b[3].set_val(v3)
            b[4].set_val(0)
            v5 = 0
            if self.percent_chance(5) and b[8].get_val() > 0:
                v5 = self.rand2(0x32, 0x64)
            b[5].set_val(v5)
            b[6].set_val(0)
        self.f3E48 = -1

    def relax_associations(self):
        """Personality::RelaxAssociations 0x004CDAC0 (+0x4BDC): when ftol(difftime(now, +0)) >
        +4, every negative AssociationMatrix value (PetzInfo+0x5BB7C, +0x24/+0x28) += 1 and
        +0 = now."""
        if ftol(float(self.time_now() - self.personality_t0)) > self.personality_dt:
            pers = getattr(self, 'personality', None)
            if pers is not None:
                pers.matrix.relax()
            self.personality_t0 = self.time_now()

    def update_linez_file_stuff(self):
        """PetSprite::UpdateLinezFileStuff 0x0051AA30 (vslot 0x8EC), when the pet is initialised (petsprite
        PetSprite, InitPetSprite 0x0054DB17) and when its age changes (HandleBiorhythms):
          1. Linez::Average(adult, child, 100 - blend) (growth_of; tools/lnz.py average): the working
             Linez made again from the two loaded ones, so what was changed on it since is gone: clothes
             put on [ORIG-BUG OB-184], hidden balls, extra fuzz;
          2. the pet scale (0xED0) and ball scale (0xE18) fudgers SetFudgerNow(-fudge);
          3. XBallz::ReloadLinezFile (frames, sizes, added balls; the Clothing's PutOnAll);
          4. XBallz::LoadChangedColors(PetzInfo+0x9C0): the paint as last loaded or saved [ORIG-BUG
             OB-185], the clothes off and on again;
          5. the next BallState's scales = the working Linez's [Default Scales].
        No rand().  A brain without a drawer (the self-tests' fakes): the event only."""
        age = self.bio[8].get_val()
        fudge, blend = growth_of(age)
        self.ev('linez.update', age, 100 - blend, -fudge)
        pet = getattr(self, 'pet', None)
        pd = getattr(pet, 'drawer', None)
        if pd is None:
            return
        import paint
        pd.average(100 - blend)
        self.set_fudger_now(0xED0, -fudge)
        self.set_fudger_now(0xE18, -fudge)
        pd.reload_linez_file()
        paint.load_changed_colors(pd, pd.saved_colors)
        nbs = pet.vm.nbs
        nbs['pet_scale'], nbs['ball_scale'] = pd.L.defaultScales[0], pd.L.defaultScales[1]

    def init_linez_file_stuff(self):
        """InitPetSprite 0x0054DAF2..0x0054DB17: +0x3E48 = the age, then UpdateLinezFileStuff."""
        self.f3E48 = self.bio[8].get_val()
        self.update_linez_file_stuff()

    def handle_biorhythms(self):
        """PetSprite::HandleBiorhythms 0x004BB870 (vslot 0x4E0)."""
        for x in self.bio:
            x.update()
        self.relax_associations()
        self.f3E40 += 1
        if self.f3E40 >= AGE_WRAP:
            self.f3E40 = 0
            self.bio[8].increment(6)
        if self.bio[8].get_val() != self.f3E48:
            self.f3E48 = self.bio[8].get_val()
            self.update_linez_file_stuff()
        if self.f3E40 % 0x9D8 == 0:
            # 0x004BB98A, 0x004BBA35: GetOtherPetSprites' bool answer is taken for the count: the first alone [ORIG-BUG OB-370]
            for o in self.get_other_pet_sprites(-1)[:1]:
                self.modify_courtship_stage(o, 0)
        elif self.f3E40 % 0x690 == 0:
            for o in self.get_other_pet_sprites(-1)[:1]:
                self.modify_courtship_stage(o, 1)
        v = self.bio[2].get_val()
        if v != self.f3E4C:
            self.f3E4C = v
            hi = self.map_trait_to_range(0xF, 0x46, 0x50)
            lo = self.map_trait_to_range(0xF, 0xA, 0x1E)
            if v > hi:
                fat = 0x32 - ftol(float(v - hi) / float(100 - hi) * -50.0)
            elif v < lo:
                fat = 0x32 - ftol(float(lo - v) / float(lo) * 50.0)
            else:
                fat = 0x32
            self.set_fatness(fat, False)
        if self.f3E44 > 0:
            self.f3E44 -= 1
            return
        g = GM.get_active_goal(self)
        if g is not None and g.f17:
            return                                   # (the countdown stays 0: re-checked next tick)
        self.f3E44 = 0x8C
        self.gm.search_and_add_goal(1, -1, EMPTY, EMPTY, False)
        if self.percent_chance(0x19 if self.shl_byte('b2B') else 0xF):
            GM.generate_new_goal(self)               # vslot 0x2DC
        self.f4A78 = 0
        if self.percent_chance(1) and self.percent_chance(0x1E):
            self.f3E39 = 1
        if self.shl_byte('f274') == 0 and self.percent_chance(5):
            self.push_event(0x33, EMPTY, self.cursor_sprite)
        if self.get_pet_biorhythm2(2) > 0x5A or self.get_pet_biorhythm2(1) > 0x5F:
            self.decrement_trait_value3(self, 0, 0x19)
            self.decrement_trait_value3(self, 2, 0x19)
            self.increment_trait_value3(self, 1, 0x19)
        if self.get_pet_biorhythm2(2) < 0xA or self.get_pet_biorhythm2(1) < 0xA:
            self.increment_trait_value3(self, 0, 3)
            self.increment_trait_value3(self, 2, 3)
            self.decrement_trait_value3(self, 1, 3)
        if self.get_trait_value2(self, 0xB) == 100:
            self.bio[5].set_val(100)
            self.bio[3].set_val(100)
            self.infect_others(1)

    # -- events -------------------------------------------------------------------------------
    def _is_null(self, sp):
        """A NULL sprite.  With EMPTY merged into None a value cannot show it: the tokens' sp1_null /
        sp2_null do (goalmanager.SpritePair)."""
        return sp is None and EMPTY is not None

    def push_event(self, e, sp1, sp2):
        """PetSprite::PushEvent 0x0049BD30 (vslot 0x77C): NULL sprites become g_EmptySprite, then
        EventList::PushEvent 0x0049BC20: id 0xB is not queued: +0x4B58 = 1 and
        HandleSpriteDestroyed(sp1, sp1's id) (vslot 0x4EC); else only when the pet's host is an
        Area; an equal token already queued -> nothing; else the first invalid slot, or append."""
        sp1 = EMPTY if sp1 is None else sp1
        sp2 = EMPTY if sp2 is None else sp2
        tok = EventToken(e, sp1, sp2)
        self.ev('pushEvent', e, sp1, sp2)
        if e == 0xB:
            self.f4B58 = 1
            self.handle_sprite_destroyed(sp1)                  # vslot 0x4EC
            return
        if not self.host_is_area():
            return
        free = -1
        for i, t in enumerate(self.events_q):
            if t.same(tok):
                return
            if free < 0 and t.id <= -1:
                free = i
        if free >= 0:
            self.events_q[free] = tok
        else:
            self.events_q.append(tok)

    def push_event_to(self, sp, e, sp1, sp2):
        """sp->PushEvent(e, sp1, sp2) (vslot 0x77C) on another pet: its queue (PetSprite::PushEvent
        0x0049BD30).  The callers test IsThisAPet first; a pet without a brain (PORT): logged."""
        self.ev('pushEventTo', sp, e, sp1, sp2)
        o = brain_of(sp)
        if o is not None:
            o.push_event(e, sp1, sp2)

    def push_event_to_all_petz(self, e, sp1, sp2, exclude):
        """PushEventToAllPetz 0x0054B3B0(e, sp1, sp2, exclude) from this pet's code (every pet's
        PushEvent but `exclude`'s; module push_event_to_all_petz)."""
        self.ev('pushEventToAllPetz', e, sp1, sp2, exclude)
        run = getattr(getattr(self, 'pet', None), 'run', None)
        if run is not None:
            push_event_to_all_petz(run, e, sp1, sp2, exclude)

    def handle_events(self):
        """PetSprite::HandleEvents 0x0049BE40 (vslot 0x780; twice per RunUpdate).  Pass 1 (last to
        first): event 0xC -> HandleSpriteDestroyed and every event naming its sprite invalidated;
        events with a NULL sprite invalidated.  Pass 2 (first to last, the count re-read, so events
        pushed meanwhile are handled too): the dispatcher below, ending with
        SearchAndAddGoal(0, id, sp1, sp2, sp1 is adj-0 type 4/5).  Then PrintOutGoals if
        anything was invalidated or an event 0xB came, the list cleared, +0x4B58 = 0."""
        q = self.events_q
        flag = self.f4B58
        for i in range(len(q) - 1, -1, -1):
            t = q[i]
            if t.id == 0xC:
                sp, p = t.sp1, t.p1
                self.handle_sprite_destroyed(sp)                # vslot 0x4EC
                for j in range(len(q) - 1, -1, -1):
                    u = q[j]
                    if u.id > -1 and (u.p1 is p or u.p2 is p):
                        u.initialize()
                flag = 1
            if t.id > -1 and (t.sp1_null or t.sp2_null):       # 0x0049BF07: its sprite was freed since
                t.initialize()
                flag = 1
        i = 0
        while i < len(q):
            t = q[i]
            if t.id > -1:
                self._handle_one_event(t)
            i += 1
        if flag:
            self.gm.print_out_goals()
        self.events_q = []
        self.f4B58 = 0

    def _handle_one_event(self, t):
        e, sp1, sp2 = t.id, t.sp1, t.sp2
        adj = self.get_adj_value_of
        gm = self.gm
        a0 = adj(sp1, 0)
        sp_flag = a0 == 4 or adj(sp1, 0) == 5
        if e == 0x14:
            g = gm.active_goal_token().goal
            if g == G_PAUSE or gm.active_goal_token().goal == G_LOOK_AROUND_AT_TOYS:
                self.reset_stack(0, 5)
        if self.f3EE8 != 0 or self.f3E10:
            return
        if e in (3, 5) and gm.active_goal_token().goal == G_TRAIN_TRICKS \
                and gm.active_goal_token().sp1 is sp1 and self.f3E30 != -1:
            self.detach_sprites(-1, 0x29A)
            if self.get_distance_to_sprite1(sp1) < self.f3E08 * 2:
                self.learn_trick(1)                  # vslot 0x898
        if self.get_is_newborn():
            if e == 0x14:
                if adj(sp1, 2) == 0x12 and self.is_sprite_being_held_by_cursor1(sp1):
                    gm.add_goal(GM.GoalToken(G_SUCKLE, 0x63, sp1, sp2, -1, -1, -1))
                    return
            elif e == 0x13:
                if sp2 is not None and sp2 is not EMPTY and sp2 is not self.cursor_sprite \
                        and self.get_is_petz_of(sp2) and not self.am_i_your_child(sp2):
                    o2 = brain_of(sp2)                           # sp2 vslot 0x904: the registry Goal
                    g2 = GM.get_active_goal(o2) if o2 is not None and getattr(o2, 'gm', None) is not None else None
                    if self.percent_chance(0x14) and (g2 is None or not g2.f17):
                        gm.add_goal(GM.GoalToken(G_DEFEND_ME, 0x63, sp1, sp2, -1, -1, -1))
                        return
        if self.f3EA5:
            return
        love = adj(sp1, 0x11)
        skip_voice = False
        if love != 0:
            if love == -1:
                love = 0
            if e == 0x11:
                if self.get_love_of(sp1):
                    love = 0x32
                skip_voice = True
        if not skip_voice:
            if e == 0x35:
                self.push_phrase(self.voice_phrase_0x35())
                return
            if e == 0x34:
                self.f4917 = 1
            elif 0x36 <= e <= 0x38:
                self.push_phrase(e + 0x3B2)
        if adj(sp1, 0x12) == 100:
            self.event_handler('EventDisciplineToy', t)          # 0x7A0
        if adj(sp1, 0x10) == 100:
            self.event_handler('EventMedicine', t)               # 0x7B0
        if love:
            self.event_handler('EventAphrodisiac', t)            # 0x78C
        if e == 9:
            self.event_loud_noise(t, 100)                        # 0x7AC
        elif e == 0xA:
            self.event_handler('EventIngested', t)               # 0x7A4
        elif e == 0x17:
            self.event_handler('EventOverDisciplined', t)        # 0x7B4
        if adj(sp1, 0x1E) >= 0x5A:
            self.event_handler('EventPaint', t)                  # 0x7B8
        if e in (0xF, 0x10):
            self.event_handler('EventClothed', t)                # 0x798
        if adj(sp1, 2) == 0x25 or (self.get_adj_value(1) == 0 and adj(sp1, 2) == 0x24):
            self.event_handler('EventWateringCan', t)            # 0x7CC
        if e == 0x3F:
            self.event_handler('EventLedgesRemoved', t)          # 0x7A8
        elif e in (2, 3):
            if t.sp2 is self.sprite:
                return
        g = GM.get_active_goal(self)
        if g is not None and g.f17:
            return
        if self.get_is_newborn():
            return
        if e == 0x30:
            self.event_handler('EventCamera', t)                 # 0x794
        elif e == 1:
            if not self.is_this_a_pet(sp1):
                if self.percent_chance(self.map_trait_to_range(2, 0x4B, 0x32)) \
                        or self.shl_byte('b2B'):
                    gm.delete_all_goals_with_sprite(sp1, False)
                    GM.maybe_add_pause_goal(self, -1)            # vslot 0x2E0(-1)
                    gm.print_out_goals()
                    return
        elif e == 6:
            self.f3ED4 += 5
            if self.f3ED4 < 6 and self.get_distance_to_sprite1(sp1) > self.f3E08:
                return
            self.f3ED4 = 0
        elif e == 0xD:
            if self.f3EA4 and sp1 is not None:
                self.look_at_sprite1(sp1)                        # vslot 0x6AC
        to_901 = bool(self.shl_byte('b2B')) or not self.shl_30()
        if not to_901:
            go_886 = True
            if self.is_this_a_pet(sp2) and not (0x18 <= e <= 0x25) and not (0x26 <= e <= 0x2A):
                if not self.get_is_newborn_of(sp2) or self.percent_chance(0x19):
                    r = self.sensor_relationship(sp2)        # vslot 0x74C(sp2, &r, 1)
                    if (not r.f4 and sp2 is not self.sprite) or e == 0x16:
                        gm.add_goal(GM.GoalToken(G_GREET_PET, 0x62, EMPTY, sp2, 0x168, -1, -1))
                        return
            if go_886:
                if adj(sp1, 0) == 6 or self.is_this_a_mouse(sp1):
                    if self.is_this_a_trainable_treat(sp1):
                        sp_flag = True
                    else:
                        r = self.sensor_relationship(sp1)
                        if (not r.f4 and sp1 is not self.sprite) or e == 0x16:
                            self.event_handler('EventUnfamiliarSprite', t)   # 0x7C4
                            return
        if sp2 is self.cursor_sprite:
            self.event_cursor(t, 100)                            # 0x79C
        if self.is_this_a_pet(sp2):
            self.event_handler('EventPet', t)                    # 0x7BC
        if self.is_this_a_trainable_treat(sp1):
            self.event_handler('EventTreat', t)                  # 0x7C0
        if e == 0x3B:
            self.event_handler('EventBackgroundChange', t)       # 0x790
        if sp2 is self.cursor_sprite and e not in (0x13, 8):
            self.got_played_with()                               # 0x7DC
        gm.search_and_add_goal(0, e, sp1, sp2, sp_flag)

    def event_cursor(self, t, n):
        """PetSprite::EventCursor 0x0049D5F0 (vslot 0x79C), a switch on id - 0x2F over 5 cases
        (table 0x0049DF10).  Transcribed: 0x33 (MyGet1AlpoByAdj(0, 0, 2, 0, 2, -1) prop -> unless
        the active goal is InBasket: DeleteAllGoalsBeyondIndex(-1, 0), AddGoal(InBasket 0x2E,
        0x62, prop, Empty, 0, -1, -1)).  0x30 does nothing.  PORT: 0x2F, 0x31, 0x32 logged."""
        e = t.id
        if e == 0x33:
            prop = self.my_get1_alpo_by_adj(0, 0, 2, 0, 2, -1)
            if prop is None:
                return
            if self.gm.active_goal_token().goal == G_IN_BASKET:
                return
            self.gm.delete_all_goals_beyond_index(-1, False)
            self.gm.add_goal(GM.GoalToken(G_IN_BASKET, 0x62, prop, EMPTY, 0, -1, -1))
        elif e in (0x2F, 0x31, 0x32):
            self.ev('unported', 'EventCursor', e)

    def event_loud_noise(self, t, n):
        """PetSprite::EventLoudNoise 0x0049E170 (vslot 0x7AC; HandleEvents passes n = 100, unread).
        percentChance(GetTraitValue2(this, 13)) (one draw) and +0x4904 == -1 (no dependent
        carried) -> AddGoal(Insanity 0x2F, 0x63, Empty, Empty, -1, -1, -1).  Else
        GetDistanceToSprite1(sp1) < 2 * +0x3E08 -> AddGoal(Sprayed 0x5D, 0x64, sp1, sp2, 0x1FE, 0,
        -1).  Else a dog (GetAdjValue(1) == 1) and percentChance(20) (a second draw, dogs only) and
        +0x4904 == -1 -> AddGoal(Emotional 0x19, 0x62, Empty, Empty, 0x1F6, 0, 0); else a cat
        (GetAdjValue(1) == 0) and +0x4904 == -1 -> AddGoal(RunAwayFromSprite 0x52, 0x62, sp1,
        Empty, 0, -1, -1)."""
        gm = self.gm
        if self.percent_chance(self.get_trait_value2(self.sprite, 0xD)) and getattr(self, 'f4904', -1) == -1:
            gm.add_goal(GM.GoalToken(G_INSANITY, 0x63, EMPTY, EMPTY, -1, -1, -1))
            return
        if self.get_distance_to_sprite1(t.sp1) < self.f3E08 * 2:
            gm.add_goal(GM.GoalToken(G_SPRAYED, 0x64, t.sp1, t.sp2, 0x1FE, 0, -1))
            return
        if self.get_adj_value(1) == 1 and self.percent_chance(0x14) and getattr(self, 'f4904', -1) == -1:
            gm.add_goal(GM.GoalToken(G_EMOTIONAL, 0x62, EMPTY, EMPTY, 0x1F6, 0, 0))
            return
        if self.get_adj_value(1) == 0 and getattr(self, 'f4904', -1) == -1:
            gm.add_goal(GM.GoalToken(G_RUN_AWAY_FROM_SPRITE, 0x62, t.sp1, EMPTY, 0, -1, -1))

    def got_played_with(self):
        """PetSprite::GotPlayedWith 0x004BD910 (vslot 0x7DC): if ftol(difftime(now, PetzInfo+0x30) *
        c_SecondsToDays (1/86400, 0x0059BED8)) > 0: b7.Decrement(PetzInfo+0x18) ('Feel less
        neglected'); VeterinaryHistory::Record('PLAY', 100 - GetPetBiorhythm2(7), 0x3C);
        PetzInfo+0x30 = PetzInfo+0x44 = time(NULL)."""
        pi = self.petzinfo
        now = self.time_now()
        if ftol(float(now - getattr(pi, 'f30', 0)) * (1.0 / 86400.0)) > 0:
            self.bio[7].decrement(getattr(pi, 'f18', 0))
        self.ev('vetRecord', 'PLAY', 100 - self.get_pet_biorhythm2(7), 0x3C)
        import petinit
        petinit.vet_record(self, 'PLAY', 100 - self.get_pet_biorhythm2(7), 0x3C)
        pi.f30 = now
        pi.f44 = now

    # -- catnip -------------------------------------------------------------------------------
    def handle_catnipped(self, flag):
        """PetSprite::HandleCatnipped(bool) 0x004BC4D0 (vslot 0x4F4; RunUpdate passes false):
        VeterinaryHistory::Record('CATN', bio4, 0x3C), +0x3F38's vslot 0x2AC(5, -1), then by
        PickState of sprite attitude 0x26: 1 f3E39 = 1; 2 DeleteAllGoalsBeyondIndex(-1, 0),
        bio0 = 0, Sleep (0x57, 0x63, a 1/1/0); 3 delete, bio3 = 100, bio0 = 25, DetachSprites,
        Emotional (0x19, 0x63, 0x198, 0, 0) and return; 4 Naughty (0x3E) and return; 5 bio5 = 100;
        6 Insanity (0x2F) and return.  Cases 1, 2, 5 and others then: unless flag, Emotional
        (0x19, 0x63, 0x12E, 0, -1)."""
        gm = self.gm
        self.ev('vetRecord', 'CATN', self.get_pet_biorhythm2(4), 0x3C)
        import petinit
        petinit.vet_record(self, 'CATN', self.get_pet_biorhythm2(4), 0x3C)
        if self.f3F38 is not None:
            self.sprite_play_foley_sound(self.f3F38, 5, -1)
        s = self.pick_sprite_attitude_state(0x26)
        if s == 1:
            self.f3E39 = 1
        elif s == 2:
            gm.delete_all_goals_beyond_index(-1, False)
            self.set_pet_biorhythm3(0, 0)
            gm.add_goal(GM.GoalToken(G_SLEEP, 0x63, EMPTY, EMPTY, 1, 1, 0))
        elif s == 3:
            gm.delete_all_goals_beyond_index(-1, False)
            self.set_pet_biorhythm3(3, 100)
            self.set_pet_biorhythm3(0, 0x19)
            self.detach_sprites(-1, 0x29A)
            gm.add_goal(GM.GoalToken(G_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x198, 0, 0))
            return
        elif s == 4:
            self.increment_trait_value3(self, 4, 100)
            gm.add_goal(GM.GoalToken(G_NAUGHTY, 0x63, EMPTY, EMPTY, -1, -1, -1))
            return
        elif s == 5:
            self.set_pet_biorhythm3(5, 100)
        elif s == 6:
            gm.add_goal(GM.GoalToken(G_INSANITY, 0x63, EMPTY, EMPTY, -1, -1, -1))
            return
        if not flag:
            gm.add_goal(GM.GoalToken(G_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x12E, 0, -1))

    # -- voice --------------------------------------------------------------------------------
    def push_phrase(self, phrase):
        """VoicePhraseHistory::PushPhrase 0x0056C1E0 (+0x4B5C, VoicePhraseToken(phrase, frame)): the
        others move up one (memmove 0x0056C2D1) and the new one becomes the FIRST."""
        self.voice.insert(0, VoicePhraseToken(phrase, self.frame()))

    def handle_voice_recognition(self):
        """PetSprite::HandleVoiceRecognition 0x0056C3D0 (vslot 0x610): phrases last to first (the oldest first):
        GetSecondsSinceFrame(frame) >= 20 and index >= 3 -> removed; else unhandled ones go to
        ReactToVoiceInterpretation(g_Voice(0x00643568).0x00535780(phrase, pet)) (vslot 0x614)
        and are marked.  Nothing reacted and +0x4917 (event 0x34 this tick) -> React(-2)."""
        reacted = False
        i = len(self.voice) - 1
        while i >= 0:
            v = self.voice[i]
            if c_div(self.frame() - v.frame, 14) >= 0x14 and i >= 3:
                del self.voice[i]
            elif not v.handled:
                self._unported('ReactToVoiceInterpretation', v.phrase)
                v.handled = 1
                reacted = True
            i -= 1
        if not reacted and self.f4917:
            self._unported('ReactToVoiceInterpretation', -2)

    # -- social -------------------------------------------------------------------------------
    def _start_diversion(self, sp):
        self.f48D0 = sp
        self.f3F4C = self.rand2(0xA, 0x1E)
        self.f48E0 = self.f3384
        self.set_head_tracking(1, sp, 0, 0x9C4, 0)
        self.f3F48 = self.rand2(-1, 4) + self.f3F44

    def handle_social_awareness(self):
        """PetSprite::HandleSocialAwareness 0x00513B30 (vslot 0x5E0).  Rects around the pet's
        draw rect: A (+0x3F3C), B (+0x3F40), C (A widened by 500 if adj 1 is 0 (a cat,
        0x00513B7F) else 200).
        1. A diversion (+0x48D0) ends when the head tracks something else (+0x3384), or after
           +0x3F4C frames since it was noticed (head tracking back to +0x48E0).
        2. Every other pet overlapping A (neither in state 0xE / 0x10) not noticed for +0x3F48
           frames: PushEvent(0x13, Empty, pet), noticed now; social (+0x3EA4), overlapping B and
           no diversion: start one (rand2(10, 30), rand2(-1, 4) draws).
        3. Every 5th tick (+0x3E20 % 5, not % 42): the user-grabbed non-pet and the mice (not
           state 1) inside g_ShlGlobals+0x2AC as event 0x14; every 42nd tick or with +0x4919:
           GetAllToys as 0x15 (state 0xA) or 0x13.  Each not in the shelf / a strong container,
           located inside B (toys with adj 0x24 <= 50) or C (the rest), noticed > +0x3F48 frames
           ago or event 0x14/0x15: PushEvent(evt, it, cursor) (the dragged sprite at most every
           70 frames), noticed now, and a diversion as in 2."""
        rect = self.get_sprite_draw_rect1(self.sprite)
        s, tt = self.f3F3C, self.f3F40
        A = (rect[0] - s, rect[1] - s, rect[2] + s, rect[3] + s)
        B = (rect[0] - tt, rect[1] - tt, rect[2] + tt, rect[3] + tt)
        w = 0x1F4 if self.get_adj_value(1) == 0 else 0xC8
        C = (A[0] - w, A[1] - w, A[2] + w, A[3] + w)
        if self.f48D0 is not None:
            if self.f3384 is not None and self.f3384 is not self.f48D0:
                self.f48D0 = None
            elif self.frame() - self.get_frame_last_noticed(self.sprite_id(self.f48D0)) > self.f3F4C:
                self.f48D0 = None
                self.set_head_tracking(self.f48E0 is not None, self.f48E0, 0, 0x9C4, 0)   # (1 with NULL: the same as off)
        for o in self.other_pets():
            if o is self.sprite:
                continue
            r = self.get_sprite_draw_rect1(o)
            if not _overlap(A, r):
                continue
            if self.state() == 0xE or self.sprite_state(o) in (0xE, 0x10):
                continue
            oid = self.sprite_id(o)
            if self.frame() - self.get_frame_last_noticed(oid) <= self.f3F48:
                continue
            self.push_event(0x13, EMPTY, o)
            self.set_frame_last_noticed(oid, self.frame())
            if self.f3EA4 and _overlap(B, r) and self.f48D0 is None:
                self._start_diversion(o)
        lst = []
        evt = -1
        if self.f4919 or self.f3E20 % 0x2A == 0:
            self.get_all_toys_into(lst)
            evt = 0x15 if self.state() == 0xA else 0x13
        elif self.f3E20 % 5 == 0:
            evt = 0x14
            ug = self.user_grab()
            if ug is not None and not self.get_is_petz_of(ug):
                lst.append(ug)
            area = getattr(self.shl, 'r2AC', (0, 0, 0, 0))
            for m in self.mice_in_area():
                if self.sprite_state(m) != 1 and _overlap(self.get_sprite_draw_rect1(m), area):
                    lst.append(m)
        for sp in lst:
            if sp is None or self.is_sprite_in_shelf1(sp):
                continue
            if self.is_sprite_in_strong_container1(sp) and not self._vslot_264(sp):
                continue
            x, y = self.get_sprite_location1(sp)
            if not self.is_this_a_mouse(sp) and self.get_adj_value_of(sp, 0x24) <= 0x32:
                if not _in_rect(x, y, B):
                    continue
            elif not _in_rect(x, y, C):
                continue
            fr = self.frame()
            sid = self.sprite_id(sp)
            if not (fr - self.get_frame_last_noticed(sid) > self.f3F48 or evt in (0x14, 0x15)):
                continue
            ug = self.user_grab()
            if not (sp is ug and self.f48C0 is ug and fr - self.f48B0 < 0x46):
                self.push_event(evt, sp, self.cursor_sprite)
                if sp is ug:
                    self.f48B0 = self.frame()
                    self.f48C0 = ug
            self.set_frame_last_noticed(sid, self.frame())
            if self.f3EA4 and self.f48D0 is None:
                self._start_diversion(sp)

    # -- tugging / petting --------------------------------------------------------------------
    def handle_user_tugging(self):
        """PetSprite::HandleUserTugging 0x004BBD70 (vslot 0x4E4).  Being tugged (+0x4970): a goal of
        priority >= 100 on the stack (0x004BBF9C: test eax, eax / je skips the call when there is
        none) -> CleanUpAfterTugging(0).  Else with a held non-pet sprite (+0x32FC) and a left press
        this frame (+0x2DA, not +0x2DB) with the cursor in that sprite's draw rect (the draws
        happen only then): let_go = percentChance(MapTraitToRange(2, 0x50, 0)) &&
        percentChance(MapTraitToRange(4, 0x64, 0)); a dog holding by its mouth ball (+0x3310 ==
        MapFromUBall(3), +0x30 set, the host not basket-like (vslot 0x244), not let_go) starts
        tugging: +0x4970 = 1, +0x4B20 = cursor, ResetStack(1, 5), NewState(0x3B); otherwise
        DetachSprites(-1, 0x29A), the sprite's AttachedToGrabbing, pet sound 9.  (The brain runs
        tools/pethand.py's transcription, which overrides this one.)"""
        if self.f4970:
            if self.gm.get_current_goal_of(-1, None, None, 100) is not None:
                self._unported('CleanUpAfterTugging', 0)
            return
        ctl = self.get_control_sprite()
        if ctl is None or self.is_this_a_pet(ctl):
            return
        if not self.shl_byte('b2DA') or self.shl_byte('b2DB'):
            return
        cx, cy = self.get_sprite_location1(self.cursor_sprite)
        if not _in_rect(cx, cy, self.get_sprite_draw_rect1(ctl)):
            return
        h = self.host_alpo()
        host_flag = False
        if h is not None:
            self._unported('host.vslot244')      # PORT: the host's IsBasketLike (vslot 0x244)
        let_go = self.percent_chance(self.map_trait_to_range(2, 0x50, 0)) and \
            self.percent_chance(self.map_trait_to_range(4, 0x64, 0))
        if self.f3310 == self.map_from_uball(3) and self.shl_30() and self.get_adj_value(1) != 0 \
                and not host_flag and not let_go:
            self.f4970 = 1
            self.f4B20 = self.cursor_sprite
            self.reset_stack(1, 5)
            self.new_state(0x3B)
            return
        self.detach_sprites(-1, 0x29A)
        self._unported('AttachedToGrabbing', ctl)
        self.map_and_play_pet_sound(9)

    def handle_petting(self):
        """PetSprite::HandlePetting 0x004BBFC0 (vslot 0x4E8).  Skipped while tugged, with goal
        processing off or in state 0x41.  Not petting yet: the cursor must be over a ball
        (WhichBallBeingPet != MapFromUBall(0)), +0x491A clear, not (+0x3B70 == -30000 inside the
        room rect); then with no goal of priority >= 100, not state 0x30, no dragged non-toy and
        not in state 0x43/0x3D: HandleRewarded(grab, cursor, 0, 1), GotPlayedWith, a PickState of
        attitude 0x25 == 1 and percentChance(75) -> +0x3E39, petting modes reset, ResetStack(1, 5),
        PetRegionSwitch(WhichRegionBeingPet).  Petting (states 0x34..0x37) or +0x4A80 or state
        0x30: a priority-100 goal ends it (CleanUpAfterPetting); else UpdatePettingCursor/Fuzz."""
        f12 = False
        if self.f4970 or not self.gm.processing or self.state() == 0x41:
            return
        go_34b = bool(self.am_i_petting() or self.f4A78 or self.f4A80)
        if not go_34b:
            x, y = self.get_sprite_location1(self.sprite)
            in_rect = _in_rect(x, y, self.petting_rect())
            if self.f491A:
                go_34b = True
            elif self.which_ball_being_pet() == self.map_from_uball(0):
                go_34b = True
            elif self.f3B70 == -30000 and in_rect:
                go_34b = True
        if not go_34b:
            busy = self.gm.get_current_goal_of(-1, None, None, 100) is not None
            ug = self.user_grab()
            f12 = self.state() == 0x30
            if ug is None:
                f11 = self.state() in (0x43, 0x3D)
            else:
                f11 = self.get_adj_value_of(ug, 2) != 6
            for k in range(3):
                self.f4A50[k] = self.map_from_uball(0)
                self.f4A5C[k] = 0
            h = self.host_alpo()
            if not f11 and h is not None:
                self._unported('host.vslot8/244')        # PORT: unreachable without a host
            if not (busy or f12 or f11):
                if hasattr(self, 'handle_rewarded4'):        # tools/pethand.py: 0x00517670
                    self.handle_rewarded4(ug if ug is not None else EMPTY, self.cursor_sprite, False, True)
                else:
                    self._unported('HandleRewarded', ug if ug is not None else EMPTY,
                                   self.cursor_sprite, 0, 1)
                self.got_played_with()
                if self.pick_sprite_attitude_state(0x25) == 1 and self.percent_chance(0x4B):
                    self.f3E39 = 1
                if self.f3310 != self.map_from_uball(3):
                    self.detach_sprites(-1, 0x29A)
                self.f4A79 = 0
                self._unported('InitPettingModes')
                self.f4A7A = 0
                self.f4A7C = 6
                self.f4BA0 = 0
                self.ev('bannerEvent')                   # s_BEvent = g_BannerSprite+0x3650
                BN.global_event(self.pet.run, 0)
                if self.get_is_newborn():
                    self._unported('ILoveYouMom', 0x23)
                self._unported('WhichRegionBeingPet')
                self.reset_stack(1, 5)
                self._unported('PetRegionSwitch')
                return
        if self.am_i_petting() or self.f4A80 or f12:
            if self.gm.get_current_goal_of(-1, None, None, 100) is not None \
                    and not self.f4A80 and not f12:
                self._unported('CleanUpAfterPetting')
                return
            ug = self.user_grab()
            if ug is not None and self.get_adj_value_of(ug, 2) != 6:
                return
            self._unported('UpdatePettingCursor')
            self._unported('UpdatePettingFuzz')

    # -- case ---------------------------------------------------------------------------------
    def handle_case_z_sort(self):
        """PetSprite::HandleCaseZSort 0x004BB0D0 (vslot 0x4DC, docs/reverse-engineering/notes/casezsort.md): the pet's
        hand against the carrying case's bottom edge.  +0x4928 = 0; hp = GetHandBorderPoint
        (vslot 0x4F8); the case held by the cursor (vslot 0x334 on g_Case_ptr) clears +0x4930;
        then, with the case here (vslot 0x354 IsShelfHere0), +0x4924, the case not held, no
        screen saver (g_ShlGlobals+0x2B), +0x3E10 clear, not in states 0x10/0xD/9/0xA/0x2C/0x2F/
        0x30, not (state 0x41 and GetGrabbing, vslot 0x220) and the pet's host (+0x3B68) not an
        AlpoSprite (__RTDynamicCast Host -> AlpoSprite): `_case_z_sort` (the push, one rand() % 7
        every 5th frame while the case is pushed right or down, and the pet's fixed z against
        the case).  Always last: +0x3DEC/+0x3DF0 = GetHandBorderPoint, +0x3DF4/+0x3DF8 =
        GetDrawPoint (vslot 0x34)."""
        self.f4928 = 0
        hx, hy = self.get_hand_border_point()                    # 0x004BB0EA
        case = self._case_obj()                                  # g_Case_ptr
        held = self.is_sprite_being_held_by_cursor1(case.s if case is not None else 'case')
        if held:
            self.f4930 = 0
        if self.is_shelf_here() and self.f4924 and not held and not self.shl_byte('b2B') \
                and not self.f3E10 and self.state() not in (0x10, 0xD, 9, 0xA, 0x2C, 0x2F, 0x30) \
                and not (self.state() == 0x41 and self.get_grabbing() is not None) \
                and self.host_alpo() is None:
            self._case_z_sort(hx, hy)
        hx, hy = self.get_hand_border_point()                    # 0x004BB66B
        self.f3DEC, self.f3DF0 = hx, hy
        dx, dy = self.get_draw_point()
        self.f3DF4, self.f3DF8 = dx, dy
        self._sync_zfix()

    def _case_z_sort(self, hx, hy):
        """HandleCaseZSort 0x004BB1E6..0x004BB65B.  c = the case's draw rect (vslot 0x28).
        near = c.l - 25 < hp.x < c.r + 25 and (up or down), with up = hp.y <= c.b + 2 and
        +0x3DF0 >= c.b - 2 and down = hp.y >= c.b - 2 and +0x3DF0 <= c.b + 2 (+0x3DF0: last
        tick's hp.y).
        +0x4930 == 0 and not near: the push ends: (+0x3DFC, +0x3E00) != 0 -> the case's
        SetVelocity (vslot 0x29C) with them; +0x3DFC = +0x3E00 = +0x3E04 = 0.
        Else: near -> +0x4928 = up ? 1 : 2, and +0x4930 too when it was 0.  rot =
        GetSpriteRotation1(this) (vslot 0x378); strength s = 0 when newborn or infant (vslots
        0x45C / 0x460), else percentChance(25) (vslot 0x2BC) ? 1 : GetPetBiorhythm2(this, 8) /
        50 (vslot 0x718, the age); s = 0 when c.b - GetHorizonAt(c's centre) < 75 (g_CurrentArea
        vslot 0x6C).  dx = hp.x - +0x3DEC clamped to +-min(s, |+0x3DFC| + 1), dy = hp.y - +0x3DF0
        to +-min(s, |+0x3E00| + 1); dy = 0 when > 0 with +0x4930 == 1 or < 0 with +0x4930 == 2;
        dx = 0 when > 0 with rot > 0 or < 0 with rot <= 0.  The case: SetDrawPoint(GetDrawPoint
        + (dx, dy)) (vslots 0x34 / 0x38), FixRects(0) (vslot 0x1B0).  (dx > 0 or dy > 0) and
        g_ShlGlobals+0x360 % 5 == 0: PlaySoundIndex(r + (GetAdjValue(1) == 0 ? 0x132 : 0x165),
        0, 90, 0, 0) (vslot 0x2A8; r = (rand() >> 2) % 7, drawn after GetAdjValue).
        SetHandBorderPoint(hp, dx, dy) (vslot 0x4FC); +0x3DFC = dx, +0x3E00 = dy.
        Then both: c again; not overlapping the pet's draw rect -> +0x4930 = 0; near or
        overlapping: the pet's fixed z (+0x3B80 smart pointer, target +0x3B8C) = g_Case_ptr with
        +0x3B90 = 0 (before the case) when +0x4930 == 2, 3 (after it) when 1, and when 0 by a
        new GetHandBorderPoint: y < c.b -> 0, else 3; +0x3B7C (re-sort) = 1."""
        case = self._case_obj()
        cl, ct, cr, cb = case.s['rect']
        dl = cl - 0x19 < hx < cr + 0x19
        down = hy >= cb - 2 and self.f3DF0 <= cb + 2
        up = hy <= cb + 2 and self.f3DF0 >= cb - 2
        near = dl and (down or up)
        if self.f4930 == 0 and not near:
            if self.f3DFC != 0 or self.f3E00 != 0:
                case.set_velocity(self.f3DFC, self.f3E00)       # case vslot 0x29C
            self.f3DFC = self.f3E00 = self.f3E04 = 0
        else:
            if near:
                v = 1 if up else 2
                self.f4928 = v
                if self.f4930 == 0:
                    self.f4930 = v
            rot = self.get_sprite_rotation1(self.sprite)
            if self.get_is_newborn() or self.get_is_infant():
                s = 0
            elif self.percent_chance(0x19):
                s = 1
            else:
                s = c_div(self.get_pet_biorhythm2(8), 50)
            cx, cy = c_div(cl + cr, 2), c_div(ct + cb, 2)
            if cb - self.area_horizon_at(cx, cy) < 0x4B:
                s = 0
            lx = min(s, abs(self.f3DFC) + 1)
            ly = min(s, abs(self.f3E00) + 1)
            dx = max(-lx, min(lx, hx - self.f3DEC))
            dy = max(-ly, min(ly, hy - self.f3DF0))
            if (dy > 0 and self.f4930 == 1) or (dy < 0 and self.f4930 == 2):
                dy = 0
            if (dx > 0 and rot > 0) or (dx < 0 and rot <= 0):
                dx = 0
            px, py = case.get_draw_point()                      # case vslot 0x34
            case.set_draw_point(px + dx, py + dy)               # case vslot 0x38
            case.fix_rects(False)                               # case vslot 0x1B0
            if (dx > 0 or dy > 0) and c_rem(self.frame(), 5) == 0:
                cat = self.get_adj_value(1) == 0
                r = (self.rng.rand() >> 2) % 7
                self.play_sound_index(r + (0x132 if cat else 0x165), 0, 0x5A, 0, 0)
            self.set_hand_border_point(hx, hy, dx, dy)
            self.f3DFC, self.f3E00 = dx, dy
        # 0x004BB504: the pet's z against the case
        c = case.s['rect']
        overlap = _overlap(c, self.sprite['rect'])
        if not overlap:
            self.f4930 = 0
        if not (near or overlap):
            return
        if self.f4930 == 2:
            mode = 0
        elif self.f4930 == 1:
            mode = 3
        else:
            _, y = self.get_hand_border_point()                 # 0x004BB587
            mode = 0 if y < c[3] else 3
        self.f3B80 = self.f3B8C = case.s                        # XTSmartPtr = g_Case_ptr
        self.f3B90 = mode
        self.f3B7C = 1
        self.sprite['flag'] = True

    def _case_obj(self):
        """g_Case_ptr 0x00643E2C: the run's tools/petcase.py Case (only read when IsShelfHere0)."""
        return getattr(getattr(getattr(self, 'pet', None), 'run', None), 'case', None)

    def _sync_zfix(self):
        """The pet's +0x3B8C / +0x3B90 as the scene's z sort reads them (sprite 'zfix' = the
        target's id, 'zmode'; tools/scene.py fix_zorder, tools/petcase.py fix_zfixes; Brain._to_zsort
        writes them at every change too), and +0x3B7C."""
        t, sp = self.f3B8C, self.sprite
        if self.f3B7C:
            self.f3B7C = 0
            sp['flag'] = True
        if t is None and sp.get('zfix') is None:
            return
        sp['zfix'] = t['id'] if isinstance(t, dict) else None
        sp['zmode'] = self.f3B90 if t is not None else None

    def get_hand_border_point(self):
        """PetSprite::GetHandBorderPoint 0x004BB6B0 (vslot 0x4F8): j = IsSpriteJuxtaposedWith
        Shelf1(this, false) (vslot 0x358); p1 = GetBallPoint(MapFromUBall(j and paw 8 in air
        (GetIfPawIsInAir, vslot 0xEC) ? 8 : 6)), p2 = GetBallPoint(MapFromUBall(j and paw 0x10
        in air ? 9 : 7)) (vslots 0xE8 / 0xF8); r = GetSpriteRotation1(this) (vslot 0x378):
        -0x40 <= r <= 0x40 -> p1 if p1.y > p2.y else p2; otherwise p1 if p1.y < p2.y else p2.
        No rand()."""
        j = self.is_sprite_juxtaposed_with_shelf1(self.sprite, False)
        u = 8 if j and self.get_if_paw_is_in_air(8) else 6
        x1, y1 = self.get_ball_point(self.sprite, self.map_from_uball(u))
        u = 9 if j and self.get_if_paw_is_in_air(0x10) else 7
        x2, y2 = self.get_ball_point(self.sprite, self.map_from_uball(u))
        r = self.get_sprite_rotation1(self.sprite)
        if -0x40 <= r <= 0x40:
            return (x1, y1) if y1 > y2 else (x2, y2)
        return (x1, y1) if y1 < y2 else (x2, y2)

    def set_hand_border_point(self, hx, hy, dx, dy):
        """PetSprite::SetHandBorderPoint 0x004BB7B0 (vslot 0x4FC) (hp, dx, dy; dx and dy are not
        read): d = case draw rect bottom - hp.y; unless (+0x4930 == 2 and d > 0 and
        |GetSpriteRotation1| > 0x60) or (+0x4930 == 1 and d < 0 and |rot| < 0x20) the pet's
        SetDrawPoint (vslot 0x38) moves it down by d (its GetDrawPoint, vslot 0x34, + (0, d))."""
        cb = self._case_obj().s['rect'][3]
        px, py = self.get_draw_point()
        d = cb - hy
        a = self.f4930 == 2 and d > 0 and abs(self.get_sprite_rotation1(self.sprite)) > 0x60
        b = self.f4930 == 1 and d < 0 and abs(self.get_sprite_rotation1(self.sprite)) < 0x20
        if not a and not b:
            self.set_draw_point(px, py + d)

    def is_sprite_juxtaposed_with_shelf1(self, sp, flag):
        """CharacterSprite::IsSpriteJuxtaposedWithShelf1 0x0052EDA0 (vslot 0x358) (sp, flag):
        false for NULL or without the case (vslot 0x354).  r = sp's draw rect, c = the case's:
        x = r.l or r.r within [c.l, c.r]; y = c.t - (r.b - r.t) / 2 < r.b < c.b; j = x and y
        (sp's GetDrawPoint is called, unused).  flag -> j; else j or GetDrawPoint(sp).y >
        (c.t + c.b) / 2 (C divisions)."""
        if sp is None or not self.is_shelf_here():
            return False
        # a scene sprite's rect, a PointSprite's (StateBounceDock's +0x4B20 target) or the cursor's
        # (a BounceDock toward the cursor: tools/locomote.py sprite_rect)
        r = self.sprite_rect(sp)
        c = self._case_obj().s['rect']
        h = r[3] - r[1]
        jx = c[0] <= r[0] <= c[2] or c[0] <= r[2] <= c[2]
        jy = c[1] - c_div(h, 2) < r[3] < c[3]
        j = jx and jy
        if flag or j:
            return j
        return c_div(r[1] + r[3], 2) > c_div(c[1] + c[3], 2)

    # -- emotions -----------------------------------------------------------------------------
    def update_emotions(self):
        """EmotionManager::UpdateEmotions 0x0049B3D0 on +0x3D58."""
        self.emotions.update_emotions()

    def emotion_of(self, n, sp):
        """EmotionManager vslot 0x1C GetEmotionValueTowardsSprite(n, sp)."""
        return self.emotions.get_emotion_value_towards_sprite(n, sp)

    def get_overall_emotion_value(self, e):
        """PetSprite::GetOverallEmotionValue 0x004D2FD0 (vslot 0x2EC): for the pair (a, b) =
        (1,2) (3,4) (5,6) (7,8) (9,10) holding e: v = clamp(50 + sum(values of a) - sum(values of
        b), 0, 100) over the tokens up to an id of 0 (sic: empty ones are -1, so all 30); e == a
        -> v, else 100 - v.  e outside 1..10 -> 0."""
        if not 1 <= e <= 10:
            return 0
        a = e if e & 1 else e - 1
        b = a + 1
        d = 0
        for t in self.emotions.tokens:
            if t.id == 0:
                break
            if t.id == a:
                d += t.value
            elif t.id == b:
                d -= t.value
        v = max(0, min(100, d + 0x32))
        return v if e == a else 100 - v

    def dispatch_emotions(self, t):
        """PetSprite::DispatchEmotions 0x004D2EF0 (vslot 0x300): nothing in state 0x30 or within
        5 s of +0x3ED0 (ftol(difftime(now, +0x3ED0)) < 5); else by id: 1 Happy, 2 Sad, 4 Anger,
        5 Crave, 6 Fear, 8 Jealous, 10 Shame (3, 7, 9: nothing, and their value never decays)."""
        if self.state() == 0x30:
            return
        if ftol(float(self.time_now() - self.f3ED0)) < 5:
            return
        h = {1: self.emotion_happy, 2: self.emotion_sad, 4: self.emotion_anger,
             5: self.emotion_crave, 6: self.emotion_fear, 8: self.emotion_jealous,
             10: self.emotion_shame}.get(t.id)
        if h is not None:
            h(t)

    def _emotion_first(self, t, thr):
        """The common head: first dispatch sets +0x28; value > thr then DeleteAllGoalsWithSprite
        (sp1, 0) and (sp2, 0)."""
        if t.f28 == 0:
            t.f28 = 1
            if t.value > thr:
                self.gm.delete_all_goals_with_sprite(t.sp1, False)
                self.gm.delete_all_goals_with_sprite(t.sp2, False)

    def emotion_happy(self, t):
        """0x004D30C0 (vslot 0x760): head (> 75), value -= 1."""
        self._emotion_first(t, 0x4B)
        t.value -= 1

    def emotion_sad(self, t):
        """0x004D3110 (vslot 0x764): as Happy."""
        self._emotion_first(t, 0x4B)
        t.value -= 1

    def emotion_anger(self, t):
        """0x004D3160 (vslot 0x768): head (> 75); value >= 90 and no Emotional goal with sp1 ->
        AddGoal(Emotional 0x19, 0x62, sp1, sp2, 0x1F1, 1, 1); value -= 1."""
        self._emotion_first(t, 0x4B)
        if t.value >= 0x5A and self.gm.get_current_goal_of(G_EMOTIONAL, t.sp1, None, 0) is None:
            self.gm.add_goal(GM.GoalToken(G_EMOTIONAL, 0x62, t.sp1, t.sp2, 0x1F1, 1, 1))
        t.value -= 1

    def emotion_crave(self, t):
        """0x004D3380 (vslot 0x770): head (> 90); value > 85 and no goal with sp1 nor with sp2 ->
        SearchAndAddGoal(0, 0x14, sp1, sp2, 0); value -= 1."""
        self._emotion_first(t, 0x5A)
        if t.value > 0x55 and self.gm.get_current_goal_of(-1, t.sp1, None, 0) is None \
                and self.gm.get_current_goal_of(-1, None, t.sp2, 0) is None:
            self.gm.search_and_add_goal(0, 0x14, t.sp1, t.sp2, False)
        t.value -= 1

    def emotion_fear(self, t):
        """PetSprite::EmotionFear 0x004D3420 (vslot 0x76C).  Head (> 75, 0x004D344C); value <= 75
        -> only the decrement.  Then (0x004D348D) g_ShlGlobals+0x274 != 0, not +0x2B,
        GetPetBiorhythm2(this, 7) >= PetzInfo+0x1C, ftol(difftime(time(NULL), PetzInfo+0x44) *
        c_SecondsToDays) > 0 and not +0x2B (the neglected pet leaves; GenerateNewGoal's own
        test): AmIHostChar (vslot 0x92C) -> GetAnyOffEdgePoint(pet, &+0x4B80) (vslot 0x980), the
        target sprite +0x4AF0 vslot 0x38 to it, DeleteAllGoalsBeyondIndex(-1, 0),
        DetachSprites(5, 0x29A), +0x4B9A = 1, AddGoal(GoToSprite 0x23, 0x63, +0x4AF0, Empty,
        +0x3E08, -1, -1); else AddGoal(EnterPetDoor 0x1A, 0x63, Empty, Empty, -1, -1, -1).  Both
        return at 0x004D3A28, past the decrement (the value stays).  Else (0x004D372F)
        percentChance(MapTraitToRange(13, 0, 100)) (one draw): no Insanity goal
        (GetCurrentGoalOf(0x2F, NULL, NULL, 0)) -> AddGoal(Insanity 0x2F, 0x63, Empty, Empty, -1,
        -1, -1).  Else (0x004D3866): value <= 85 and GetDistanceToSprite1(sp1) >=
        MapTraitToRange(3, 5, 1) * +0x3E08 -> nothing; else no RunAwayFromSprite goal with sp1
        (GetCurrentGoalOf(0x52, sp1, NULL, 0)) -> AddGoal(RunAwayFromSprite 0x52, 0x62 + (value
        == 100), sp1, Empty, value == 100, -1, -1).  value -= 1 (0x004D3A25)."""
        gm = self.gm
        self._emotion_first(t, 0x4B)
        if t.value <= 0x4B:
            t.value -= 1
            return
        if self.shl_byte('f274') != 0 and not self.shl_byte('b2B') \
                and self.get_pet_biorhythm2(7) >= getattr(self.petzinfo, 'f1C', 0):
            days = ftol(float(self.time_now() - getattr(self.petzinfo, 'f44', 0)) * (1.0 / 86400.0))
            if days > 0 and not self.shl_byte('b2B'):
                if self.am_i_host_char():
                    self.f4B80 = self.get_any_off_edge_point(self.sprite)
                    self.target_sprite_vslot38(self.f4B80[0], self.f4B80[1])
                    gm.delete_all_goals_beyond_index(-1, False)
                    self.detach_sprites(5, 0x29A)
                    self.f4B9A = 1
                    gm.add_goal(GM.GoalToken(G_GO_TO_SPRITE, 0x63, self.f4AF0, EMPTY,
                                             self.f3E08, -1, -1))
                else:
                    gm.add_goal(GM.GoalToken(G_ENTER_PET_DOOR, 0x63, EMPTY, EMPTY, -1, -1, -1))
                return
        if self.percent_chance(self.map_trait_to_range(0xD, 0, 0x64)):
            if gm.get_current_goal_of(G_INSANITY, None, None, 0) is None:
                gm.add_goal(GM.GoalToken(G_INSANITY, 0x63, EMPTY, EMPTY, -1, -1, -1))
            t.value -= 1
            return
        if t.value <= 0x55:
            d = self.map_trait_to_range(3, 5, 1) * self.f3E08
            if self.get_distance_to_sprite1(t.sp1) >= d:
                t.value -= 1
                return
        if gm.get_current_goal_of(G_RUN_AWAY_FROM_SPRITE, t.sp1, None, 0) is None:
            full = int(t.value == 100)
            gm.add_goal(GM.GoalToken(G_RUN_AWAY_FROM_SPRITE, 0x62 + full, t.sp1, EMPTY, full, -1, -1))
        t.value -= 1

    def emotion_jealous(self, t):
        """0x004D3A50 (vslot 0x774): head (> 75); value == 100 and no Emotional goal with sp1 ->
        r = GetSpriteRelationship(sp1, 0); AddGoal(Emotional, 0x62, sp1, sp2, 0x1F1 + (r.f8 != 0),
        1, r.f0 == 0); value -= 1."""
        self._emotion_first(t, 0x4B)
        if t.value == 100 and self.gm.get_current_goal_of(G_EMOTIONAL, t.sp1, None, 0) is None:
            r = self.sensor_relationship(t.sp1)
            self.gm.add_goal(GM.GoalToken(G_EMOTIONAL, 0x62, t.sp1, t.sp2,
                                          0x1F1 + int(r.f8 != 0), 1, int(r.f0 == 0)))
        t.value -= 1

    def emotion_shame(self, t):
        """0x004D3C60 (vslot 0x778): head (> 75); value == 100, no Emotional goal with sp1 and a
        dog (adj 1 == 1) -> AddGoal(Emotional, 0x62, sp1, sp2, 0x1F4, 1, 0); value -= 1."""
        self._emotion_first(t, 0x4B)
        if t.value == 100 and self.gm.get_current_goal_of(G_EMOTIONAL, t.sp1, None, 0) is None \
                and self.get_adj_value(1) == 1:
            self.gm.add_goal(GM.GoalToken(G_EMOTIONAL, 0x62, t.sp1, t.sp2, 0x1F4, 1, 0))
        t.value -= 1

    # -- RunUpdate ----------------------------------------------------------------------------
    def run_sensors_pre(self):
        """PetSprite::RunUpdate 0x0054E9A0 after AlpoSprite::RunUpdate, up to and including the
        second HandleEvents.  Returns False when RunUpdate returns early (the +0x492C countdown
        was > 0 at the start of the tick, including the tick it reaches 0)."""
        self.f3E20 += 1
        self.f4916 = 0
        self.f4917 = 0
        self.f3ED4 -= 1
        if self.f3ED4 < 0:
            self.f3ED4 = 0
        if self.f3ED8:
            self.f3ED8 = 0
            self.handle_catnipped(False)
        if self.f491A and not self.shl_byte('b2DA'):
            self.f491A = 0
        if self.f4940 is not None:
            o = self.f4940
            if isinstance(o, dict):         # a scene sprite: its AlpoSprite fields live in vars
                import hold
                hold.set_zfix(o, None, -1)
            else:
                o.f3B8C = None
                o.f3B90 = -1
            self.f4940 = None
        self.handle_events()
        if self.f492C > 0:
            self.f492C -= 1
            if self.f492C == 0 and self.carry_baby():
                dep = GM.null_if_none(self.find_pet_by_dependent_id(self.get_dependent_id()))
                self.gm.add_goal(GM.GoalToken(G_CARRY_PET, 0x63, EMPTY, dep, 1, -1, -1))
            return False
        self.handle_voice_recognition()
        for name in ('handle_misc_environment', 'handle_misc_layering'):
            f = getattr(self, name, None)
            if f is not None:
                f()
        self.handle_social_awareness()
        self.handle_user_tugging()
        self.handle_petting()
        self.handle_biorhythms()
        self.handle_events()
        return True

    def run_emotions(self):
        """EmotionManager::UpdateEmotions (RunUpdate calls [+0x3D58] slot 8 right after)."""
        self.update_emotions()

    def run_sensors_tail(self):
        """RunUpdate after UpdateShiftSprite: the sprite at +0x330C with adj 0 == 6 and adj 5 ==
        100 gets its vslot 0x2F4(pet, state not 0x18/0x1B, +0x3310 == MapFromUBall(3), +0x4970)
        (ToySprite3D::AlignToPet: tools/toybeh/_toy_sprite3d.py align_to_pet; every toy with
        these adj values is one, so the event is never logged: docs/reverse-engineering/notes/leftovers.md 2); then +0x4910 = 0."""
        sp = self.sprite_330c()
        if sp is not None and self.get_adj_value_of(sp, 0) == 6 and self.get_adj_value_of(sp, 5) == 100:
            args = (self.state() not in (0x18, 0x1B), self.f3310 == self.map_from_uball(3), bool(self.f4970))
            run = getattr(getattr(self, 'pet', None), 'run', None)
            b = run.beh.get(sp.get('id')) if run is not None and isinstance(sp, dict) else None
            if b is not None and hasattr(b, 'align_to_pet') and sp.get('ballz') is not None:
                b.align_to_pet(run, sp, self.sprite, *args)     # ToySprite3D::AlignToPet 0x00568FB0
            else:
                self._unported('sprite330C.vslot2F4', *args)
        self.f4910 = 0


class SensorsWorld:
    """PORT stand-ins for every world query and untranscribed callee the sensors use: a lone
    adult pet in a playscene with no user input.  Put it LAST in the bases
    (`class Pet(SensorsMixin, Brain, ..., SensorsWorld)`) so real implementations elsewhere
    (locomote's sprite geometry, petbrain's IsShelfHere / ResetStack, ...) win.  Untranscribed
    callees log `ev('unported', name, ...)`."""

    PORT_TRAIT = 50                 # Center() of every genome behaviour trait (DataValue(50, 0))

    # pet methods petbrain.Brain also provides (its versions win)
    def map_from_uball(self, n):
        return 0                  # PORT: XBallz::MapFromUBall
    def detach_sprites(self, a, b):
        self.ev('detachSprites', a, b)                          # PORT: vslot 0x3A4
    def reset_stack(self, kind, keep):
        self.ev('resetStack', kind, keep)                       # PORT: vslot 0x8C4 ResetStack
    def new_state(self, s):
        self.ev('newState', s)                                  # PORT: NewState 0x0054ED90
    def set_head_tracking(self, on, sp, mode, rate, b):
        self.ev('setHeadTracking', on, sp, mode, rate, b)       # PORT: vslot 0x6A0
    def map_and_play_pet_sound(self, n):
        self.ev('petSound', n)                                  # PORT: MapAndPlayPetSound
    def my_get1_alpo_by_adj(self, *a):
        return None               # PORT: vslot 0x384 (no basket in the room)
    def get_distance_to_sprite1(self, sp):
        return 1 << 30            # PORT: vslot 0x318
    def am_i_host_char(self):
        return False              # PORT: AmIHostChar

    def time_get_time17(self):
        """timeGetTime() / 17 (u32).  PORT: the StateMachine clock (petbrain: tick * 30 // 17)."""
        sm = getattr(self, 'sm', None)
        if sm is not None and getattr(sm, 'clock', None) is not None:
            return sm.clock() & U32
        return (self.f3E20 * 30 // 17) & U32

    def time_now(self):
        """MSVCRT time(NULL).  PORT: the GoalManager's clock; before it is made (InitPetSprite) the same clock
        (tools/petinit.py time_now)."""
        gm = getattr(self, 'gm', None)
        if gm is not None:
            return gm.clock()
        run = getattr(getattr(self, 'pet', None), 'run', None)
        if run is None:
            return 0
        import petinit
        return petinit.time_now(run)

    def frame(self):
        """g_ShlGlobals+0x360, the global frame counter.  PORT: shl.f360 or the pet's tick."""
        return getattr(self.shl, 'f360', self.f3E20)

    def shl_byte(self, name):
        return getattr(self.shl, name, 0)

    def percent_chance(self, n):
        """AlpoSprite::percentChance 0x00520D10 (vslot 0x2BC)."""
        return ((self.rng.rand() >> 2) % 100) < n

    def rand2(self, lo, hi):
        """rand2 0x0046C0E0."""
        return GM.rand2(self, lo, hi)

    def state(self):
        """+0x3D0C, the StateMachine's current state (GetPetCurrentState1 vslot 0x714)."""
        sm = getattr(self, 'sm', None)
        return getattr(sm, 'cur', 0) if sm is not None else 0

    def host_is_area(self):
        """dynamic_cast<Area*>(+0x3B68 host).  PORT: the pet stands in the room."""
        return True

    def host_alpo(self):
        """dynamic_cast<AlpoSprite*>(+0x3B68 host): the sprite carrying the pet.  PORT: None."""
        return None

    def user_grab(self):
        """AlpoSprite::s_UserGrab_ptr 0x00643204.  PORT: None."""
        return getattr(self, 'user_grab_sprite', None)

    def other_pets(self):
        """The pets a Match finds in the area hosts (0x0048B060, TBD name), self included.
        PORT: only this pet."""
        return [self.sprite]

    def mice_in_area(self):
        """The mice among the area hosts (MiceMatch over Host_GetHostListSmart 0x00514860).
        PORT: none."""
        return []

    def get_all_toys_into(self, lst):
        """CharacterSprite::GetAllToys(0, NULL, lst, 0, 0) 0x0052F780 (vslot 0x388), no draws.
        PORT: no toys."""
        return lst

    def get_other_pet_sprites(self, kind):
        """CharacterSprite::GetOtherPetSprites(vec, kind) 0x00531C50 (vslot 0x424): the area's
        pets but this one.  PORT: none."""
        return [p for p in self.other_pets() if p is not self.sprite]

    def get_sprite_draw_rect1(self, sp):
        """vslot 0x32C CharacterSprite::GetSpriteDrawRect1.  PORT: the pet's rect or empty."""
        return (0, 0, 0, 0)

    def get_sprite_location1(self, sp):
        """vslot 0x31C CharacterSprite::GetSpriteLocation1.  PORT: (0, 0)."""
        return (0, 0)

    def sprite_id(self, sp):
        """word +0x3698 of a sprite (its session id), the key of the frame-last-noticed table (0x005142DE): a
        new sprite with a freed one's id was noticed when that one was.  PORT: a sprite without a
        number (no session) its scene id, else itself."""
        if not isinstance(sp, dict):
            return sp
        return sp['sid'] if isinstance(sp.get('sid'), int) else sp['id']

    def sprite_state(self, sp):
        """+0x3D0C of another pet / mouse.  PORT: 0."""
        return 0

    def get_adj_value(self, n):
        """AlpoSprite::GetAdjValue (vslot 0x18C) on the pet: adj 1 = species (0 cat, 1 dog);
        PORT: the others -1 (adj 21 = 50, adj 22 = 0)."""
        if n == 1:
            return getattr(self, 'adj_species', 0)   # PORT: petbrain's species field
        return {21: 50, 22: 0}.get(n, -1)

    def get_adj_value_of(self, sp, n):
        """GetAdjValue on another sprite.  g_EmptySprite (Sprite_Util::InitUtil 0x00566FE0 ->
        InitAlpoSprite with type -1) keeps the AlpoSprite ctor's -1 values.  The cursor's type (adj 0) is 4:
        CursorSprite::InitCursorSprite 0x005334D0 -> InitAlpoSprite(info, 4)."""
        if sp is self.sprite:
            return self.get_adj_value(n)
        if n == 0 and sp == CURSOR:
            return 4
        return {21: 50, 22: 0}.get(n, -1)

    def get_is_petz_of(self, sp):
        """vslot 0x10 GetIsPetz.  PORT: only the pet itself."""
        return sp is not None and sp is self.sprite

    def is_this_a_pet(self, sp):
        """AlpoSprite::IsThisAPet 0x00520C80 (vslot 0x270)."""
        return sp is not None and self.get_is_petz_of(sp)

    def is_this_a_mouse(self, sp):
        """AlpoSprite::IsThisAMouse 0x00520CA0 (vslot 0x274): sp && sp->vslot 0x1C.  PORT: no mice."""
        return False

    def sensor_relationship(self, sp):
        """PetSprite::GetSpriteRelationship 0x00512030 (vslot 0x74C): a 0x10-byte struct (+0 f0,
        +4 f4 byte 'known', +8 f8).  PORT: f0 50, f4 0, f8 0."""
        class _R:
            f0, f4, f8, fC = 50, 0, 0, 0
        return _R()

    def trait_center(self, sp, trait):
        """Personality::GetBehavioralAttitude(trait) -> DataValue::Update -> +4 + +0x14.  PORT."""
        return self.PORT_TRAIT

    def map_trait_to_range(self, trait, a, b):
        """CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414): v = trait centre * 0.01;
        b > a: a + ftol((b - a) * v); else b + ftol((a - b) * (1 - v))."""
        v = self.trait_center(self.sprite, trait)
        if b > a:
            lo, rng, f = a, b - a, v * 0.01
        else:
            lo, rng, f = b, a - b, 1.0 - v * 0.01
        return ftol(float(rng) * f) + lo

    def get_trait_value2(self, sp, trait):
        """CharacterSprite::GetTraitValue2 0x00531BB0 (vslot 0x418)."""
        return self.trait_center(sp, trait)

    def is_shelf_here(self):
        return False              # PORT: vslot 0x354 IsShelfHere0 (no case in a playscene)

    def get_control_sprite(self):
        """ScriptSprite::GetControlSprite 0x0045D510 (vslot 0x100): +0x32FC, the sprite the pet
        holds.  PORT: None."""
        return getattr(self, 'f32FC', None)

    def sprite_330c(self):
        """+0x330C (RunUpdate tail).  PORT: petbrain's vm_sprite_330C or None."""
        f = getattr(self, 'vm_sprite_330C', None)
        return f() if f is not None else None

    def which_ball_being_pet(self):
        """PetSprite::WhichBallBeingPet 0x005515F0 (vslot 0x5A4): the ball under the cursor, or
        MapFromUBall(0) when the mouse is up (g_ShlGlobals+0x2DA) or a non-toy is dragged.
        PORT: no cursor over the pet."""
        return self.map_from_uball(0)

    def petting_rect(self):
        """HandlePetting's rect (0x004BC03E): g_ShlGlobals+0x274 == 0 -> g_Adpt_ptr (0x00643D94)->vslot 0x28 GetDrawRect,
        else g_Case's, here or not: a pet at z -30000 (in the case's door) is not petted there.  Empty without one."""
        import spritesearch as SS
        run = getattr(getattr(self, 'pet', None), 'run', None)
        shl = getattr(self, 'shl', None)
        c = getattr(run, 'adpt', None) if getattr(shl, 'f274', 2) == 0 else SS.the_case(run)
        s = getattr(c, 's', None)
        return s['rect'] if s is not None else (0, 0, 0, 0)

    def carry_baby(self):
        """PetSprite::CarryBaby 0x0051DDF0.  PORT: False (not transcribed; no babies)."""
        self.ev('unported', 'CarryBaby')
        return False

    def get_dependent_id(self):
        """PetSprite::GetDependentID 0x0049F730: word +0x4904."""
        return getattr(self, 'f4904', -1)

    def find_pet_by_dependent_id(self, i):
        return None               # PORT: FindPetByDependentID 0x0049F6F0

    def _unported(self, name, *a):
        self.ev('unported', name, *a)

    def set_fatness(self, n, flag):
        """XBallz::SetFatness 0x0042C670 on +0x3080.  The balls' sizes change with the next BallState:
        the GetCartesian cache is kept.  A brain without a drawer (the self-tests' fakes): the event only."""
        self.fatness = n
        self.ev('setFatness', n, int(flag))
        pd = getattr(getattr(self, 'pet', None), 'drawer', None)
        if pd is not None:
            pd.xb.set_fatness(n, flag)

    def modify_courtship_stage(self, other, n):
        self._unported('ModifyCourtshipStage', n)        # PORT: vslot 0x580 0x004C7B70

    def infect_others(self, n):
        self._unported('InfectOthers', n)                # PORT: vslot 0x5F4 0x00514670

    def event_handler(self, name, t):
        """The Event* vslots 0x78C..0x7CC other than EventCursor: not transcribed.  PORT: event."""
        self.ev('unported', name, t.id)

    def voice_phrase_0x35(self):
        """(0x006419B0)+0xC, the recognised phrase.  PORT: -1."""
        return -1

    # stand-ins for pet functions the dispatcher calls (PORT unless noted)
    def is_sprite_being_held_by_cursor1(self, sp):
        return False              # vslot 0x334 0x0052EBF0
    def am_i_your_child(self, sp):
        return False              # 0x0051C9A0
    def get_active_goal_of(self, sp):
        return None               # sp's vslot 0x904
    def get_love_of(self, sp):
        return False              # sp's vslot 0x26C (AlpoSprite::GetLove: false)
    def get_is_newborn_of(self, sp):
        return False              # sp's vslot 0x45C
    def shl_30(self):
        return getattr(self.shl, 'f30', 1)   # g_ShlGlobals+0x30 (CShlGlobals ctor sets 1)
    def look_at_sprite1(self, sp):
        """PetSprite::LookAtSprite1 0x0048F150 (vslot 0x6AC): SetHeadTracking(1, sp, 0, 0x9C4, 0) (vslot 0xDC).  No draws."""
        self.set_head_tracking(1, sp, 0, 0x9C4, 0)

    def pick_sprite_attitude_state(self, n):
        """Personality::GetSpriteAttitude(n, &dv) 0x004CD990 + Allele::PickState 0x00539D20.
        PORT: 0 (TBD: PickState may draw rand())."""
        return 0

    def is_sprite_in_shelf1(self, sp):
        return False              # PORT: vslot 0x34C
    def is_sprite_in_strong_container1(self, sp):
        return False              # PORT: vslot 0x360
    def _vslot_264(self, sp):
        """sp vslot 0x264 AlpoSprite::GetRooted 0x00520C50 (Sprite_Seed's: planted)."""
        return isinstance(sp, dict) and bool(sp.get('vars', {}).get('rooted', False))

    def get_draw_point(self):
        """XSprite::GetDrawPoint 0x0045D180 (vslot 0x34) on this pet: its rect's centre (C
        division); (0, 0) without a sprite rect (self-test)."""
        sp = getattr(self, 'sprite', None)
        if not isinstance(sp, dict) or 'rect' not in sp:
            return (0, 0)
        r = sp['rect']
        return (c_div(r[0] + r[2], 2), c_div(r[1] + r[3], 2))

    # HandleCaseZSort / GetHandBorderPoint callees (tools/locomote.py's win in the Brain)
    def get_ball_point(self, sp, ball):
        return (0, 0)             # PORT: vslot 0xF8 ScriptSprite::GetBallPoint 0x00459C80
    def get_sprite_rotation1(self, sp=None):
        return 0                  # PORT: vslot 0x378 CharacterSprite::GetSpriteRotation1 0x0052F2C0
    def area_horizon_at(self, x, y):
        return 0                  # PORT: g_CurrentArea vslot 0x6C GetHorizonAt

    def get_if_paw_is_in_air(self, mask):
        """ScriptSprite::GetIfPawIsInAir 0x00461240 (vslot 0xEC): tools/petsprite.py paw_in_air
        on the pet; False without one."""
        f = getattr(getattr(self, 'pet', None), 'paw_in_air', None)
        return bool(f(mask)) if f is not None else False

    def get_grabbing(self):
        """AlpoSprite::GetGrabbing 0x00520A50 (vslot 0x220): +0x3C40.  tools/pethand.py sets it."""
        return getattr(self, 'f3C40', None)

    def play_sound_index(self, idx, loop, vol, pan, pitch):
        """AlpoSprite::PlaySoundIndex 0x00522E60 (vslot 0x2A8) on this pet: no rand(); the run's
        sound log (as tools/petcase.py's door), else an event.  What its script has played this tick goes first
        (the scripts run before, e.g. the state's before HandleCaseZSort's push 0x004BB4DC)."""
        run = getattr(getattr(self, 'pet', None), 'run', None)
        if run is not None and hasattr(run, 'sound'):
            if hasattr(self.pet, 'forward_events'):
                self.pet.forward_events(run, self.sprite)
            run.sound(self.sprite, idx, loop, vol, pan, pitch)
        else:
            self.ev('playSoundIndex', idx, loop, vol, pan, pitch)


# ------------------------------------------------------------------------------------------------
# self-test

class _CountingRand(GM.MsvcRand):
    """MsvcRand that counts draws per caller site (function name + line)."""

    def __init__(self, seed=1):
        super().__init__(seed)
        self.sites = {}

    def rand(self):
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('rand', 'percent_chance', 'rand2'):
            f = f.f_back
        key = '%s:%d' % (f.f_code.co_name, f.f_lineno) if f else '?'
        self.sites[key] = self.sites.get(key, 0) + 1
        return super().rand()


class _FakeBrain(SensorsMixin, SensorsWorld, GM.PetStub):
    """A minimal pet: goalmanager.PetStub + the brain bits the sensors call."""

    def __init__(self, gm, rng):
        GM.PetStub.__init__(self, gm, rng)
        self.adj_species = 0
        self.f3310 = 0
        self.f3384 = None

        class _SM:
            cur = 0x10

            def __init__(s, tick):
                s.clock = lambda: tick[0] * 30 // 17
        self.tick = [0]
        self.sm = _SM(self.tick)


def _run(f274, ticks=3000, inject=None, verbose=True):
    """One lone pet: g_ShlGlobals+0x274 = f274, MSVCRT rand seed 1, `ticks` x (run_sensors_pre,
    run_emotions).  inject: {tick: callable(pet)}."""
    tick = [0]
    goals_added = []

    def idle_exec(pet, g):
        pass

    reg = GM.Registry([GM.GoalEntry(i, 'G%d' % i, GM.GOAL_BYTES.get(i, (0, 0, 1, 0, 0, 0, 0, 0)),
                                    None, idle_exec) for i in range(109)],
                      [GM.PlanEntry(i, 'P%d' % i) for i in range(111)])
    gm = GM.GoalManager(reg, clock=lambda: 1000000 + tick[0] * 30 // 1000)
    rng = _CountingRand(1)
    pet = _FakeBrain(gm, rng)
    pet.sm.clock = lambda: tick[0] * 30 // 17
    pet.shl.f274 = f274
    pet.shl.f30 = 1
    pet.petzinfo.f1C = 101                  # PORT: GenerateNewGoal's neglect threshold out of reach
    pet.petzinfo.f44 = 1000000
    pet.petzinfo.f18 = 5                    # PORT: GotPlayedWith's b7 decrement
    pet.petzinfo.f30 = 0
    gm.init_goal_manager(pet)
    orig_add = gm.add_goal

    def add_goal(tok):
        goals_added.append((tick[0], hex(tok.goal), hex(tok.priority), tok.a28))
        orig_add(tok)
    gm.add_goal = add_goal
    gm.set_goal_processing(True)
    pet.init_sensors()
    print('initial biorhythms (LoadPetBiorhythms, +0x274 = %d):' % f274,
          [b.get_val() for b in pet.bio], ' draws:', dict(rng.sites))
    rng.sites.clear()
    for t in range(1, ticks + 1):
        tick[0] = t
        if inject and t in inject:
            inject[t](pet)
        if pet.run_sensors_pre():
            pet.run_emotions()
        if verbose and t % 140 == 0:
            print('tick %4d  bio %s' % (t, [b.get_val() for b in pet.bio]))
    print('rand() draws per site (%d ticks): total %d' % (ticks, sum(rng.sites.values())))
    for k in sorted(rng.sites):
        print('  %-40s %d' % (k, rng.sites[k]))
    evs = {}
    for e in pet.events:
        k = e[0] if e[0] != 'unported' else 'unported.' + str(e[1])
        evs[k] = evs.get(k, 0) + 1
    print('events:', evs)
    pe = [(e[1], e[2], e[3]) for e in pet.events if e[0] == 'pushEvent']
    print('pushEvent: %d %s' % (len(pe), pe[:4]))
    print('goals added (tick, id, prio, a28):', goals_added[:12], '...' if len(goals_added) > 12 else '')
    print('fatness:', pet.fatness, ' f3E39:', pet.f3E39, ' bio at end:', [b.get_val() for b in pet.bio])
    return pet


def _selftest():
    print('== A: playscene pet (+0x274 != 0), loaded a day after its save ==')
    _run(1)
    print()
    print('== B: adoption centre (+0x274 == 0, petbrain\'s default), 6000 ticks, + Anger at 600, event 0x33 at 900 ==')

    def anger(pet):
        pet.emotions.add_emotion(EmotionToken(4, 'toy', pet.cursor_sprite, 0, 95))
    def cursor33(pet):                      # what HandleBiorhythms' percentChance(5) would push
        pet.push_event(0x33, EMPTY, pet.cursor_sprite)
    _run(0, ticks=6000, inject={600: anger, 900: cursor33}, verbose=False)
    print()
    _selftest_fear()
    _selftest_loud_noise()
    _selftest_routing()
    print('petsensors self-test OK')


def _fake_pet(seed=1):
    """A _FakeBrain with a GoalManager (goal processing on), the playscene g_ShlGlobals+0x274 and
    PetzInfo values _run uses; returns (pet, the goals added as (id, prio, sp1, sp2, a28, a2C, a30))."""
    reg = GM.Registry([GM.GoalEntry(i, 'G%d' % i, GM.GOAL_BYTES.get(i, (0, 0, 1, 0, 0, 0, 0, 0)),
                                    None, lambda pet, g: None) for i in range(109)],
                      [GM.PlanEntry(i, 'P%d' % i) for i in range(111)])
    gm = GM.GoalManager(reg, clock=lambda: 1000000)
    pet = _FakeBrain(gm, _CountingRand(seed))
    pet.shl.f274 = 1
    pet.petzinfo.f1C = 101
    pet.petzinfo.f44 = 1000000
    gm.init_goal_manager(pet)
    gm.set_goal_processing(True)
    pet.init_sensors()                      # (LoadPetBiorhythms draws: not counted)
    pet.rng.sites.clear()
    added = []
    orig = gm.add_goal

    def add_goal(tok):
        added.append((tok.goal, tok.priority, tok.sp1, tok.sp2, tok.a28, tok.a2c, tok.a30))
        orig(tok)
    gm.add_goal = add_goal
    return pet, added


def _selftest_fear():
    """EmotionFear 0x004D3420 on a lone fake pet (traits 50: MapTraitToRange(13, 0, 100) = 50,
    MapTraitToRange(3, 5, 1) = 3; GetDistanceToSprite1 2**30, i.e. far)."""
    print('== C: EmotionFear ==')
    # value 75: the head deletes nothing, no draw, value -> 74
    pet, added = _fake_pet()
    t = EmotionToken(6, 'toy', CURSOR, 0, 0x4B)
    pet.emotion_fear(t)
    assert (t.f28, t.value, added, sum(pet.rng.sites.values())) == (1, 0x4A, [], 0), (t, added)
    # the neglected pet (bio7 >= PetzInfo+0x1C, a day since PetzInfo+0x44): EnterPetDoor, no
    # decrement, no draw
    pet, added = _fake_pet()
    pet.petzinfo.f1C = 0
    pet.petzinfo.f44 = 1000000 - 2 * 86400
    t = EmotionToken(6, 'toy', CURSOR, 0, 90)
    pet.emotion_fear(t)
    assert (t.value, added, sum(pet.rng.sites.values())) == \
        (90, [(G_ENTER_PET_DOOR, 0x63, EMPTY, EMPTY, -1, -1, -1)], 0), (t, added)
    # values 80 / 90 / 100 over seeds: Insanity on the percentChance(50), else 80 (<= 85, far)
    # nothing, 90 RunAwayFromSprite 0x62 a 0, 100 RunAwayFromSprite 0x63 a 1; one draw each
    seen = set()
    for seed in range(1, 9):
        for v in (80, 90, 100):
            pet, added = _fake_pet(seed)
            r = GM.MsvcRand(pet.rng.seed)           # the stream from here
            insane = (r.rand() >> 2) % 100 < 50
            t = EmotionToken(6, 'toy', CURSOR, 0, v)
            pet.emotion_fear(t)
            want = [(G_INSANITY, 0x63, EMPTY, EMPTY, -1, -1, -1)] if insane else \
                [] if v == 80 else [(G_RUN_AWAY_FROM_SPRITE, 0x62 + (v == 100), 'toy', EMPTY, int(v == 100), -1, -1)]
            assert (t.value, added, sum(pet.rng.sites.values())) == (v - 1, want, 1), (seed, v, added)
            seen.add((v, insane))
    assert len(seen) == 6, seen
    # dispatched through UpdateEmotions: the first pass at tick 28, then every 14 ticks
    pet, added = _fake_pet(3)
    pet.emotions.add_emotion(EmotionToken(6, 'toy', CURSOR, 0, 100))
    for _ in range(28 + 14):
        pet.emotions.update_emotions()
    assert pet.emotions.tokens[0].value == 98 and pet.emotions.tokens[0].f28 == 1, pet.emotions.tokens[0]
    print('  ok: head, neglect -> EnterPetDoor, Insanity / RunAwayFromSprite over 8 seeds, dispatch')


def _selftest_loud_noise():
    """EventLoudNoise 0x0049E170: trait 13 = 50, far sprite; cat -> RunAwayFromSprite, dog ->
    percentChance(20) Emotional 0x1F6."""
    print('== D: EventLoudNoise ==')
    for species in (0, 1):
        for seed in range(1, 9):
            pet, added = _fake_pet(seed)
            pet.adj_species = species
            pet.get_adj_value = (lambda n, s=species: s if n == 1 else -1)
            r = GM.MsvcRand(pet.rng.seed)           # the stream from here
            insane = (r.rand() >> 2) % 100 < 50
            emo = species == 1 and not insane and (r.rand() >> 2) % 100 < 20
            pet.event_loud_noise(EventToken(9, 'lamp', EMPTY), 100)
            if insane:
                want = [(G_INSANITY, 0x63, EMPTY, EMPTY, -1, -1, -1)]
            elif species == 0:
                want = [(G_RUN_AWAY_FROM_SPRITE, 0x62, 'lamp', EMPTY, 0, -1, -1)]
            else:
                want = [(G_EMOTIONAL, 0x62, EMPTY, EMPTY, 0x1F6, 0, 0)] if emo else []
            draws = 1 + (species == 1 and not insane)
            assert (added, sum(pet.rng.sites.values())) == (want, draws), (species, seed, added)
    # near (distance < 2 * +0x3E08): Sprayed 0x64 with both sprites
    pet, added = _fake_pet(2)
    pet.get_distance_to_sprite1 = lambda sp: 10
    r = GM.MsvcRand(pet.rng.seed)
    if (r.rand() >> 2) % 100 >= 50:
        pet.event_loud_noise(EventToken(9, 'lamp', CURSOR), 100)
        assert added == [(G_SPRAYED, 0x64, 'lamp', CURSOR, 0x1FE, 0, -1)], added
    print('  ok: cat / dog over 8 seeds, near -> Sprayed')


def _selftest_routing():
    """The Kitchen sink's PushEventToAllPetz(0x11, sink, g_EmptySprite, 0) (logged by
    tools/scenebeh/Kitchen.py) reaches a Calico's queue and GoalSinkDrink's Filter; a second pet
    gets the event too; PushEventToAllPetz skips `exclude`; pet-to-pet PushEvent."""
    print('== E: event routing (Kitchen, the warm tap opened by a click at tick 5) ==')
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    run = SA.SceneRun('Kitchen', None, 1)
    a = run.add_pet(os.path.join(S.ROOT, 'res', 'Catz/Calico/LNZ/CA.lnz'), [], (512, 600), brain=True)
    b = run.add_pet(os.path.join(S.ROOT, 'res', 'Dogz/Bulldog/LNZ/BD.lnz'), [], (300, 600), brain=True)
    run.rng.srand(1)                                 # (the pets' births seed it from the clock)
    for p, q in ((a, b), (b, a)):                    # test only: they saw each other just now, no GreetPet yet
        p.brain.set_frame_last_noticed(p.brain.sprite_id(q.s), p.brain.frame())
    got = {a: [], b: []}
    for p in (a, b):
        orig = p.brain.push_event

        def rec(e, sp1, sp2, p=p, orig=orig):
            got[p].append((run.tick, e, sp1['id'] if isinstance(sp1, dict) else sp1, sp2))
            orig(e, sp1, sp2)
        p.brain.push_event = rec
    sink_t = None
    for _ in range(12):
        if run.tick + 1 == 5:
            run.click(476, 130)                      # KnobA (the fixture's click)
        run.step()
        for ev in run.events:
            if ev[2] == 'petEvent' and sink_t is None:
                sink_t = ev[0]
        if any(g.goal == 0x56 for g in a.brain.gm.goals):
            break
    sink = [x for x in got[a] if x[1] == 0x11]
    assert sink_t == 5 and sink and sink[0][2] == 'sink' and sink[0][3] is EMPTY, (sink_t, got[a][:6])
    assert any(x[1] == 0x11 and x[2] == 'sink' for x in got[b]), got[b][:6]
    names = [PB.GOAL_NAMES[g.goal] for g in a.brain.gm.goals if g.goal >= 0]
    assert 'SinkDrink' in names, names
    print('  sink event at tick %d, taken at tick %d; Calico goals %s' % (sink_t, sink[0][0], names))
    n = len(got[b])
    a.brain.push_event_to_all_petz(0x23, EMPTY, a.s, a.s)
    assert not any(x[1] == 0x23 for x in got[a]) and got[b][n:] == [(run.tick, 0x23, EMPTY, a.s)], got[b][n:]
    a.brain.push_event_to(b.s, 0x18, EMPTY, a.s)
    assert got[b][-1] == (run.tick, 0x18, EMPTY, a.s), got[b][-1]
    print('  ok: both pets get the sink event, SinkDrink added, PushEventToAllPetz exclude, pet-to-pet')


if __name__ == '__main__':
    _selftest()
