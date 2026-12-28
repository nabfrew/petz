#!/usr/bin/env python3
"""The pet brain, first slice (docs/reverse-engineering/brain.md): the pet's StateMachine (+0x3D08), PetSprite::NewState,
the UAction -> action mapping, and the states, plans and goals ported so far:

  states  1 StateMetascript::Execute 0x004A0490, 0x33 StateCatMoment::Execute 0x004A7110
  plans  12 PlanCatMoment::Execute 0x004F37C0, 54 PlanMetascript::Execute 0x004FDAD0
  goals  44 GoalIdle (Filter 0x004DE730, Execute 0x004DE980), 69 GoalPause::Execute 0x004E3000
  plan primitives  PlayUAction4 0x0048F6A0, PlayCatAction4 0x0048F400, PlayDogAction4 0x0048F4E0,
                   CatMoment0 0x0048E670
  helpers  PushUAction 0x0051A410, MapFromUAction 0x0051A470, PushCatAction 0x0051A4D0,
           IfOffscreenThenAnimateOnscreen 0x004A7A10, StopAnySocialDiversion 0x00514550,
           LookAtUser 0x00530630, LookForward 0x00530690

The GoalManager (+0x3D54) is tools/goalmanager.py; it calls back into the goals and plans here through
the registries GOALS / PLANS (index = PetGoalName / PetPlanName) and the plan primitives on Brain.
Everything the rest of the game would do (fudgers, head tracking, sounds) is an event, as in
scriptvm.py. Field names carry the PetSprite offset they stand for.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import spritesearch as SS  # noqa: E402
import xregion as _XR  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

UACTION_N = 0x2D8                 # UActions 0..0x2D7 (0x26C.. go to the breed, vslot 0x8D0)
CAT_UACTIONS_VA = 0x0062A954      # g_UActionToCatAction
DOG_UACTIONS_VA = 0x0062B4B4      # g_UActionToDogAction
UA_BREED_LO, UA_BREED_HI = 0x26C, 0x2D8
LIBRARY_BASE = 100000             # action ids >= 100000: the shared library (+0x33B0 entries)

# PetState (registry index, SBehaviorRegistry::RegisterDefaultStates 0x004B43D0)
ST_METASCRIPT = 1
ST_PRE_EXIT_PET_DOOR = 0x0E
ST_EXIT_PET_DOOR = 0x10
ST_LOOK_AROUND_AT_TOYS = 0x23
ST_CAT_MOMENT = 0x33
# PetPlanName
PLAN_CAT_MOMENT = 12
PLAN_LOOK_AROUND_AT_TOYS = 48
PLAN_METASCRIPT = 54
# PetGoalName
GOAL_IDLE = 44
GOAL_LOOK_AROUND_AT_TOYS = 52
GOAL_PAUSE = 69
GOAL_CARRY_PET = 10

STATE_NAMES = (
    'State', 'StateMetascript', 'StateMaltoscript', 'StateLocomote', 'StatePerformLocomote',
    'StateNewbornCrawl', 'StateSpinOnAFoot', 'StateTripAndSkid', 'StateWaitBelowHorizon', 'StateHeld',
    'StateDropped', 'StateGimmeSpace', 'StateSleepWalk', 'StateEnterPetDoor', 'StatePreExitPetDoor',
    'StateWaitBehindPetDoor', 'StateExitPetDoor', 'StateDroppedInBasket', 'StateBlendDock',
    'StateBounceDock', 'StateSkidorJumpDock', 'StateBounceContactDock', 'StateCarryPetDock',
    'StateBounceToRotation', 'StatePickUpSprite', 'StateDropSprite', 'StateThrowSprite',
    'StateRegrabSprite', 'StateJumpOnAndRideSprite', 'StateLeanOnLedge', 'StatePreStalking',
    'StateCatStalking', 'StatePouncing', 'StateSnagPouncing', 'StateSnagHanging',
    'StateLookAroundAtToys', 'StateEatCapturedSprite', 'StateEatDrinkFromBowl', 'StateEatFromHand',
    'StateJumpIntoBasket', 'StatePeekFromBasket', 'StateEndPeekFromBasket', 'StateJumpOutOfBasket',
    'StatePrepareForJump', 'StateJumpToEdge', 'StateCrawlUpEdge', 'StateCrawlAlongCeiling',
    'StateJumpToLedge', 'StateBeOnLedge', 'StateDroppedOntoLedge', 'StateCatJumpToCeiling',
    'StateCatMoment', 'StatePetting', 'StateMayEndPetting', 'StateAfterPetting', 'StateUpsetPetting',
    'StateTuggingToSnagging', 'StateStealToyAttempt', 'StateTugger', 'StateTuggee', 'StateTugEnd',
    'StateUserTugToyTugging', 'StateSwatting', 'StateMayEndSwatting', 'StateSprayed',
    'StatePotatoBug', 'StatePainted', 'StateSucklingStand', 'StateSucklingOnBack', 'StateMounter',
    'StateSniffer', 'StateContactee', 'StateConceive', 'StateWrestler', 'StateWrestlee',
    'StateWrestleSwitch', 'StateNipper', 'StateNippee', 'StateNipToWrestle', 'StateTosser',
    'StateTossee', 'StateTosseeCatch', 'StateCatFighter', 'StateCatFightee', 'StateCatFightEnd',
    'StateFailSafeState')

# Run as a script, the modules below that `import petbrain` (goalfilters' _mci) must get this one,
# not a second copy (a circular import of a half-built module).
if __name__ == '__main__':
    sys.modules.setdefault('petbrain', sys.modules[__name__])

GOAL_NAMES = (
    'ActNeglected', 'AdoptionKitFaceoff', 'AdultAndChildTogether', 'AffectionToCursor', 'BattEyes',
    'BeOnLedge', 'BondWithBuddy', 'BringSpriteToSprite', 'BringToyInShame', 'BurySprite', 'CarryPet',
    'CatFight', 'CatNap', 'ChaseFlirt', 'ChaseSprite', 'ChewOnSprite', 'CircleTogether', 'ClimbWall',
    'Clothed', 'ComfortPet', 'DealWithEnemy', 'DefendMe', 'DefendToy', 'DigUpSprite', 'Eat',
    'Emotional', 'EnterPetDoor', 'ExploreOceanWaves', 'FierceInfant', 'FollowSprite', 'GiveGiftSolo',
    'GivingGiftsTogether', 'GoToOpenFullscreenArea', 'GravityGame', 'GreetPet', 'GoToSprite',
    'GreetNewSpecies', 'GreetUser', 'Groom', 'GroomCapturedSprite', 'GroomOther', 'Hairball',
    'HoardSprites', 'HostPassThrough', 'Idle', 'IdleWithPet', 'InBasket', 'Insanity',
    'InvestigateSprite', 'JumpThroughHoop', 'LickNoses', 'Lonely', 'LookAroundAtToys', 'LookAtLover',
    'LoveEyes', 'LureMouse', 'MarkTerritory', 'Mate', 'Metascript', 'Mothering', 'MotheringGroom',
    'MountSprite', 'Naughty', 'Nesting', 'NewbornWriggle', 'NipAtPet', 'Nudged', 'Nurse', 'Painted',
    'Pause', 'PlayFetch', 'PlayWithSprite', 'PostMating', 'PropUsed', 'PushWithNose', 'PutToBed',
    'ReactToSound', 'ReactToYesNo', 'RideOnSprite', 'RollOnGround', 'RunAround', 'RunAwayFlirt',
    'RunAwayFromSprite', 'ScarePet', 'SharpenClawsOnSprite', 'ShowOff', 'SinkDrink', 'Sleep',
    'SleepTogether', 'SleepWalk', 'SniffPet', 'SniffSprite', 'SnubSprite', 'Sprayed', 'SpraySprite',
    'SSBringProp', 'SSIdle', 'StalkAttackSprite', 'StealToy', 'SuckleSprite', 'SunYourself',
    'SwitchSprite', 'TossSpriteWithPet', 'TrainTricks', 'TugOnSprite', 'VoiceBringSprite',
    'WatchClouds', 'WatchObject', 'WrestlePet')

PLAN_NAMES = (
    'ActNeglected', 'AdoptionKitFaceoff', 'AffectionToCursor', 'AmbushPet', 'BattEyes', 'BeOnLedge',
    'BringSpriteToSprite', 'BringToyInShame', 'BounceOffShelf', 'CaptureSprite', 'CarryPet',
    'CatFight', 'CatMoment', 'CatNap', 'ChaseFlirt', 'ChaseSprite', 'ChewOnSprite', 'CircleTogether',
    'ClimbWall', 'ComfortPet', 'DefendMe', 'DefendToy', 'Dig', 'DropZone', 'EatCapturedSprite',
    'EatDrinkFromBowl', 'Emotional', 'EnterPetDoor', 'ExploreOceanWaves', 'FierceInfant',
    'FollowSprite', 'GetFaceToFace', 'GivingGifts', 'GoToOpenArea', 'GoToOpenFullscreenArea',
    'GoToSprite', 'GroomCapturedSprite', 'GuardSprites', 'Hairball', 'HideBehindSprite',
    'HoardSprites', 'InBasket', 'Insanity', 'InvestigateSprite', 'JumpThroughHoop', 'JumpToCeiling',
    'LeanOnLedge', 'Lonely', 'LookAroundAtToys', 'LookAtLover', 'LureMouse', 'Maltoscript',
    'MarkTerritory', 'Mate', 'Metascript', 'Mothering', 'MountSprite', 'NaughtyHideAllToys',
    'NaughtyMetascript', 'NaughtyMakeAMess', 'NewbornCrawl', 'NipAtPet', 'Nudged', 'Nurse', 'Painted',
    'PickUpSprite', 'PlayFetch', 'PlayWithCapturedSprite', 'PostMating', 'PotatoBug', 'PushWithNose',
    'PutToBed', 'ReactToSound', 'RideOnSprite', 'RollOnGround', 'RunAround', 'RunAwayFlirt',
    'RunAwayFromSprite', 'ScarePet', 'SharpenClawsOnSprite', 'SinkDrink', 'SleepOnSprite',
    'SleepTogether', 'SleepWalk', 'SnagHangFromSprite', 'SniffPet', 'SniffSprite', 'SnubSprite',
    'SnubSpriteFinicky', 'Sprayed', 'SpraySprite', 'SSBringProp', 'SSIdle', 'StalkAttackSprite',
    'StealToy', 'SuckleSprite', 'SunYourself', 'SwatSprite', 'SwitchSprite', 'TossSpriteWithPet',
    'TrickBounceOnSprite', 'TrickFetchSprite', 'TrickPerformLeftOrRight', 'TrickPerformMetascript',
    'TrickPreWait', 'TrickSlideOnWall', 'TrickToyBalance', 'TugOnSprite', 'WantAttention',
    'WatchClouds', 'WrestlePet')

assert len(STATE_NAMES) == 86 and len(GOAL_NAMES) == 109 and len(PLAN_NAMES) == 111

EMPTY = None          # g_EmptySprite
CURSOR = 'cursor'     # g_CursorSprite
CASE = 'case'         # g_Case_ptr 0x00643E2C


def uaction_tables(exe=os.path.join('game', 'catz4', 'Petz 4.exe')):
    """(cat, dog): the two 0x2D8-entry int tables MapFromUAction 0x0051A470 indexes."""
    import struct
    from pe import PE
    pe = PE(exe)
    out = []
    for va in (CAT_UACTIONS_VA, DOG_UACTIONS_VA):
        out.append(list(struct.unpack('<%di' % UACTION_N, pe.read_va(va, 4 * UACTION_N))))
    return tuple(out)


CAT_SPRITE_VT = 0x0059FA30       # CatSprite::vftable (611 slots)
DOG_SPRITE_VT = 0x005A0448       # DogSprite::vftable


def breed_uaction_table(dll_path):
    """The breed DLL's override of pet vslot 0x8D0 (pure virtual in the exe): every breed checked
    is `mov eax,[esp+4]; mov eax,[eax*4+T]; ret 4` (Sheepdog sets a flag +0x4BE0 first), a
    table indexed by the UAction. Returns
    {ua: action} for UActions 0x26C..0x2D7."""
    import struct
    import dlldis
    import dllvtbl
    from image import Image
    img, imp = dlldis.load(dll_path)
    exe = Image()
    vts = []
    tm = dllvtbl.thunk_map(img, imp)
    for base in (CAT_SPRITE_VT, DOG_SPRITE_VT):
        b = [exe.pe.u32(base + 4 * k) for k in range(611)]
        for sec in img.pe.sections:
            if sec.is_code:
                continue
            raw = img.pe.data[sec.raw_off:sec.raw_off + min(sec.vsize, sec.raw_size)]
            w = struct.unpack_from('<%dI' % (len(raw) // 4), raw)
            for k0 in range(len(w) - 611):
                if tm.get(w[k0 + 1]) != b[1] or tm.get(w[k0 + 2]) != b[2]:
                    continue
                if sum(1 for k in range(611) if tm.get(w[k0 + k]) == b[k]) * 2 >= 611:
                    vts.append(img.pe.image_base + sec.vaddr + 4 * k0)
    vts = sorted(set(vts))
    if len(vts) != 1:
        raise ValueError('%s: %d pet vtables' % (dll_path, len(vts)))
    fn = img.pe.u32(vts[0] + 0x8D0)
    code = img.pe.read_va(fn, 48)
    # Sheepdog adds a first-call flag (+0x4BE0) before the same lookup: take every
    # `mov eax, [reg*4 + T]` up to the first ret and require one T
    ts = set()
    for i in range(len(code) - 7):
        if code[i] == 0xC2 and code[i + 1:i + 3] == b'\x04\x00' and ts:
            break
        if code[i:i + 2] == b'\x8b\x04' and code[i + 2] in (0x85, 0x8D):
            ts.add(struct.unpack_from('<I', code, i + 3)[0])
    if len(ts) != 1:
        raise ValueError('%s: vslot 0x8D0 at %08X is not a table lookup' % (dll_path, fn))
    t = ts.pop()
    vals = struct.unpack('<%di' % (UA_BREED_HI - UA_BREED_LO), img.pe.read_va(t + 4 * UA_BREED_LO,
                                                                         4 * (UA_BREED_HI - UA_BREED_LO)))
    return {UA_BREED_LO + i: v for i, v in enumerate(vals)}


BREED_DIRS = (('Catz', os.path.join('game', 'catz4', 'Catz'), '.cat'),
              ('Dogz', os.path.join('game', 'dogz4', 'Dogz'), '.dog'))
BREED_TABLES_JSON = os.path.join('data', 'breed_uactions.json')


def breed_key(module_dir, dll_name):
    """'Catz', 'Calico.cat' -> 'Catz/Calico' (the res/ / data/ breed directory)."""
    return module_dir + '/' + os.path.splitext(dll_name)[0].replace(' ', '_')


def all_breed_tables():
    """{breed key: [action for UAction 0x26C..0x2D7]} for every breed DLL on the two CDs."""
    out = {}
    for mod, d, ext in BREED_DIRS:
        for fn in sorted(os.listdir(d)):
            if fn.lower().endswith(ext):
                t = breed_uaction_table(os.path.join(d, fn))
                out[breed_key(mod, fn)] = [t[u] for u in range(UA_BREED_LO, UA_BREED_HI)]
    return out


def breed_table(key):
    """One breed's table, from data/breed_uactions.json if exported, else from its DLL."""
    import json
    if os.path.exists(BREED_TABLES_JSON):
        with open(BREED_TABLES_JSON) as f:
            return json.load(f)[key]
    mod, name = key.split('/')
    for m, d, ext in BREED_DIRS:
        if m == mod:
            t = breed_uaction_table(os.path.join(d, name.replace('_', ' ') + ext))
            return [t[u] for u in range(UA_BREED_LO, UA_BREED_HI)]
    raise KeyError(key)


PET_SOUND_JT = 0x0050B9E8          # MapPetSound 0x0050B6C0: jump table for PetSoundType 1..0x39
PET_SOUND_N = 0x3A
PET_SOUND_RESET = (2, 0x11, 0x18, 0x1E, 0x20)   # MapAndPlayPetSound: types that cut a busy layer 0


def pet_sound_table(exe=os.path.join('game', 'catz4', 'Petz 4.exe')):
    """MapPetSound 0x0050B6C0 decoded: [(ua if not CanISoundAdult, ua if CanISoundAdult)] by
    PetSoundType (index 0 and out-of-range types map to UAction 0). Each case is either
    `mov eax, imm` or `neg al; sbb eax, eax; and al, d; add eax, y` (y, or y + d when adult)."""
    import struct
    from pe import PE
    pe = PE(exe)
    out = [(0, 0)]
    for t in struct.unpack('<%dI' % (PET_SOUND_N - 1), pe.read_va(PET_SOUND_JT, 4 * (PET_SOUND_N - 1))):
        b = pe.read_va(t, 12)
        if b[0] == 0xB8:
            v = struct.unpack_from('<I', b, 1)[0]
            out.append((v, v))
        elif b[:2] == b'\xf6\xd8' and b[2:4] == b'\x1b\xc0' and b[4] == 0x24 and b[6] == 0x05:
            d = b[5] - 256 if b[5] > 127 else b[5]
            y = struct.unpack_from('<I', b, 7)[0]
            out.append((y, y + d))
        else:
            raise ValueError('MapPetSound case at %08X' % t)
    return out


def load_tables(breed):
    """The tables a Brain needs, as data/exe_tables.json + breed_uactions.json hold them:
    {'uaCat', 'uaDog', 'petSound', 'breed', 'key'} (`breed` / 'key': 'Catz/Calico' ...; the key
    picks the breed DLL's ConstructGenome, tools/personality.py)."""
    cat, dog = uaction_tables()
    return {'uaCat': cat, 'uaDog': dog, 'petSound': pet_sound_table(), 'breed': breed_table(breed),
            'key': breed}


def crand(rng, n):
    """(rand() >> 2) % n with C semantics (rand() >= 0: the sign of n does not matter)."""
    return (rng.rand() >> 2) % abs(n)


# --------------------------------------------------------------------------------------------
class StateMachine:
    """StateMachine 0x0046B070 (the pet's at +0x3D08): +4 cur, +8 next, +0xC..+0x30 history,
    +0x34 entry time, +0x40 entering, +0x41 exiting. `dispatch(enter, exit)` is vslot 4
    (PetSprite::Dispatch 0x0054EE60 -> the registered state's Execute)."""

    def __init__(self, dispatch, clock=lambda: 0):
        self.dispatch = dispatch
        self.clock = clock               # timeGetTime() / 17 (PORT: the caller's clock)
        self.cur = 0
        self.next = 0
        self.history = [0] * 10          # +0xC..+0x30, [0] = newest
        self.time = 0
        self.entering = False            # +0x40
        self.exiting = False             # +0x41

    def base_new_state(self, s):
        """BaseNewState 0x0046B110 (vslot 0x14)."""
        if not self.entering:
            self.exiting = True
            self.next = s
            self.dispatch(False, True)
            self.exiting = False
            self.history = [s] + self.history[:9]
            self.time = self.clock()
            self.cur = s
            self.entering = True
            self.dispatch(True, self.exiting)
            self.entering = False
            return
        # NewState from inside a state's enter: exit that state, enter s (no timestamp)
        self.entering = False
        self.exiting = True
        self.next = s
        self.dispatch(False, True)
        self.exiting = False
        self.entering = True
        self.history = [s] + self.history[:9]
        self.cur = s
        self.dispatch(self.entering, self.exiting)
        self.entering = False

    def update_state(self):
        """UpdateState 0x0046B1F0 = Dispatch(+0x40, +0x41)."""
        self.dispatch(self.entering, self.exiting)


# --------------------------------------------------------------------------------------------
class Brain:
    """The PetSprite brain fields and methods for one pet (`pet`: petsprite.PetSprite, with .vm,
    .run, .s, .species). `gm` is the GoalManager (+0x3D54), attached later."""

    def __init__(self, pet, tables, gm=None):
        self.pet = pet
        self.vm = pet.vm
        self.rng = pet.run.rng
        self.cat_ua, self.dog_ua = tables['uaCat'], tables['uaDog']
        self.pet_sound = tables['petSound']
        self.breed_ua = tables['breed']                         # breed DLL vslot 0x8D0
        self.gm = gm
        self.sm = StateMachine(self._dispatch)
        self.adj_species = 0 if pet.species == 1 else 1     # GetAdjValue(1): 0 cat, 1 dog
        # the genome and attitudes (tools/personality.py).  PORT: a new pet's, on a stream of its
        # own seeded with the scene stream's state (which is not drawn)
        self.init_personality(tables.get('key'), _PE.rng_state(self.rng))
        # PlayUAction4 / StateMetascript
        self.f4B34 = 0            # the UAction to push on entering StateMetascript (0 = none)
        self.f4B20 = EMPTY        # sprite 1 (XTSmartPtr +0x4B14)
        # the VM's sprite token 3 (GetSpritePtrFromGenericType 0x0052FBA0): GetOtherSuitablePet
        # (vslot 0x428), asked at every use
        pet.vm.env.other_fn = lambda: self.get_other_suitable_pet()
        pet.vm.env.adult_fn = lambda: self.can_i_sound_adult()
        self.f4B30 = EMPTY        # sprite 2 (XTSmartPtr +0x4B24)
        self.f4B98 = 0            # "social" flag copied to +0x3EA4 on entry
        self.f4B99 = 0            # cue 0xD: the purr/meow cues 0xE..0x10 are live
        self.f4B9A = 0
        self.f3EA4 = 0
        self.f4B7C = 0            # "taken care of": IfOffscreenThenAnimateOnscreen / StateCatMoment
        self.f4AD0 = None         # the dig sprite (cues 10 / 11)
        self.f48D0 = None         # social diversion target
        # StateCatMoment
        self.f3E90 = 0            # look countdown
        self.f3E94 = 0            # the UAction pushed when the script runs out
        self.f3E98 = 0            # looks before it may end
        self.f4B78 = 0            # looks so far
        self.f4B88 = [0, 0, 0, 0] # head-target box x0, y0, x1, y1
        L, T, R, B = pet.run.playpen if getattr(pet, 'run', None) is not None else (0, 0, 0, 0)
        self.f3CCC = [(R - L) // 2 + L, (B - T) // 2 + T]      # head target point (InitPetSprite 0x0054D355)
        self.newborn = False      # vslot 0x45C GetIsNewborn (PORT: the scene pets are not)
        self.infant = False       # vslot 0x460 GetIsInfant
        self.adult = True         # read by stand-ins only: vslot 0x468 is get_is_adult (petsensors)
        self.f4904 = -1           # the pet carried (id), -1 none
        # StateLookAroundAtToys
        self.toys = []            # +0x48E4 / +0x48E8: GetAllToys' list
        self.f4BA0 = 0            # index of the toy looked at
        # the GoalManager's pet interface (tools/goalmanager.py docstring); PORT values
        self.sprite = pet.s       # this pet as a sprite argument
        self.cursor_sprite = CURSOR
        # (user_grab_sprite is the run's, tools/pethand.py: a new pet leaves what the user holds alone)
        # g_ShlGlobals: the run's (tools/petcase.py ShlGlobals) when it has a case.  PORT: else the
        # GoalManager's few bytes (to be unified with the case's once the JS has it)
        self.shl = pet.run.shl if (getattr(pet.run, 'session', None) is not None
                                   or getattr(pet.run, 'case', None) is not None) else _Shl()
        self.petzinfo = _PetzInfo()
        self.f3EF8 = 0
        # PetzInternals at +0x3E08 (PetzInternals::Init 0x0054CD80, from the PetSprite ctor)
        self.f3E20 = 0            # +0x18: RunUpdate's tick counter
        self.f3E08 = 0x82         # +0x00: a distance (x2 in MaybeAddPauseGoal; GoToSprite's a28)
        self.f3E34 = 0            # +0x2C: HandleBlinking countdown
        self.f3E38 = 0            # +0x30 byte: eyes shut for a blink
        self.f3E39 = 0            # +0x31 byte: blink sound (MapAndPlayPetSound 10) on
        self.f3E3C = 0            # +0x34: the left eyelid saved during a blink
        self.f3E84 = 0            # +0x7C
        self.f3E9C = 0x2A         # +0x94: HandleMiscLayering countdown
        self.f3EA0 = 0            # +0x98: a layered sound request (0x267 / 0x268)
        self.f3ED4 = 0            # +0xCC: a countdown (RunUpdate decrements it, clamped at 0)
        self.f3ED8 = 0            # +0xD0 byte: catnipped request
        # PORT: Init's +0xD1 byte = percentChance(5) draws rand() in the PetSprite ctor, before
        # the pet's LNZ is loaded; the port's pet creation does not draw it.
        self.f3DC0 = 0            # a layered UAction request on layer 1 (TBD: its writer)
        self.f3B70 = 0            # AlpoSprite ctor 0; -30000 is the "unset" HandleMiscEnvironment tests
        self.f4914 = 0            # byte: layered 0x263 / 0x264 request
        self.f4916 = self.f4917 = 0
        self.f4918 = 0            # byte: PushEvent(0x17) request
        self.f491A = 0
        self.f492C = 0            # countdown before GoalCarryPet (nothing ported sets it)
        self.f4910 = 0
        self.f3310 = -1           # ScriptSprite::ScriptSprite 0x00456972 (EndControlSprite 0x00459F50 too)
        self.f4AF0 = None
        self.f4B80 = (0, 0)
        self.f338C = 0
        self.f3389 = 0
        self.f3CE8 = -1
        self.f3B8C = None
        self.f3B90 = -1
        self.f3F08 = None
        self.f3E10 = 0            # byte: GetShouldIDoHorizon off (set during the pet-door exit)
        self.case_init_fields()   # tools/petcase.py CaseMixin: the door states' fields
        self.init_locomote()      # tools/locomote.py LocomoteMixin
        self.init_sensors()       # tools/petsensors.py SensorsMixin (LoadPetBiorhythms draws)
        self.init_goalexec()      # tools/goalexec.py GoalExecMixin (no draws)

    # the sprite searches (tools/spritesearch.py, docs/reverse-engineering/notes/spritesearch.md)
    def is_sprite_in_container1(self, sp):
        return SS.is_sprite_in_container(self, sp)              # vslot 0x35C

    def map_from_uball(self, n):
        return self.pet.map_from_uball(n)

    def detach_sprites(self, a, b):
        self.ev('detachSprites', a, b)                          # PORT: vslot 0x3A4

    def get_distance_to_sprite1(self, sp):
        return SS.get_distance_to_sprite(self, sp)              # vslot 0x318

    def get_what_this_sprite_is_holding1(self, sp):
        return SS.get_what_this_sprite_is_holding(self, sp)     # vslot 0x344

    def my_get1_alpo_by_adj(self, recurse, host, *terms):
        return SS.my_get1_alpo_by_adj(self, recurse, host or None, *terms)   # vslot 0x384

    def can_i_sound_adult(self):
        """PetSprite::CanISoundAdult 0x0051B2A0 (vslot 0x8E0): the age (biorhythm 8) from lo = 12 (GetJuvenileAge),
        + 18 for a dog (or without g_ShlGlobals+0x30), to hi = 12 + 18, a dog 12 + 30: under lo false, over hi
        true; between, percentChance((age - lo) * 100 / (hi - lo)), then a cat (with +0x30) percentChance(50)."""
        age = self.get_pet_biorhythm2(8)
        cat = self.get_adj_value(1) == 0
        soft = cat and self.vm.env.shl_30 != 0
        lo = 12 if soft else 30
        hi = 30 if cat else 42
        if age < lo:
            return False
        if age > hi:
            return True
        return bool(GM.percent_chance(self, int((age - lo) * 100.0 / max(hi - lo, 1)))
                    or soft and GM.percent_chance(self, 50))

    def get_pet_biorhythm2(self, n):
        return 0x32               # PORT: vslot 0x718 (biorhythms not ported)

    def am_i_host_char(self):
        return False

    def get_any_off_edge_point(self, sp):
        return (0, 0)

    def target_sprite_vslot38(self, x, y):
        pass

    def find_pet_by_dependent_id(self, i):
        return None

    def get_sprite_rotation1(self):
        return 0                  # PORT: CharacterSprite::GetSpriteRotation1 0x0052F2C0 (vslot 0x378)

    # -- the per-tick entry --------------------------------------------------------------------
    def start(self, clock=None, was_out=False):
        """A GoalManager with the registry, then: with a case in the run (run.case,
        tools/petcase.py) or for a travel scene's host or any pet of a session (a Trn's run has no case), InitPetSprite 0x0054CF90's tail: NewState(0xE),
        the pet comes out of the pet door (states 0xE / 0xF / 0x10; a host has no door); without one (PORT), the pet as if it had just come out: state
        0x10 ExitPetDoor not entered and SetGoalProcessing(true) as at the end of StateExitPetDoor."""
        import goalmanager as GM
        run = self.pet.run
        import petinit
        tick_clock = clock or (lambda: petinit.time_now(run))   # PORT: time(NULL), 30 ms ticks
        self.sm.clock = lambda: petinit.time_get_time(run) // 17
        self.gm = GM.GoalManager(make_registry(), tick_clock)
        self.f3ED0 = tick_clock()                               # PetzInternals::Init 0x0054CD80
        self.gm.init_goal_manager(self)
        if getattr(run, 'case', None) is not None or getattr(run, 'session', None) is not None or getattr(self.pet, 'host_char', 0) or getattr(self.shl, 'f2B', 0):
            _PC.init_pet_sprite_tail(self, was_out)
            return
        self.sm.cur = ST_EXIT_PET_DOOR
        self.gm.set_goal_processing(True)

    def run_update(self):
        """PetSprite::RunUpdate 0x0054E9A0 after its AlpoSprite::RunUpdate 0x005217F0 (tools/pethand.py
        alpo_run_update, called before this one); the sensors up to the second
        HandleEvents (tools/petsensors.py run_sensors_pre, which returns False on the +0x492C
        early return), UpdateEmotions, the GoalManager, the StateMachine, HandleCaseZSort,
        UpdateShiftSprite (vslot 0x108, 0x0054ECE5: the held sprite to the holding ball; tools/
        goalexec.py), then the +0x330C check and +0x4910 = 0."""
        if not self.run_sensors_pre():
            return
        self.run_emotions()
        self.gm.update_goals()
        self.sm.update_state()
        self.handle_case_z_sort()
        f = getattr(self, 'update_shift_sprite', None)
        if f is not None:
            f()
        self.run_sensors_tail()

    # PORT stand-ins for the RunUpdate handlers not ported yet
    def handle_events(self): pass                 # vslot 0x780 0x0049BE40
    def handle_voice_recognition(self): pass      # vslot 0x610 0x0056C3D0
    def handle_social_awareness(self): pass       # vslot 0x5E0 0x00513B30
    def handle_user_tugging(self): pass           # vslot 0x4E4 0x004BBD70
    def handle_petting(self): pass                # vslot 0x4E8 0x004BBFC0
    def handle_biorhythms(self): pass             # vslot 0x4E0 0x004BB870
    def update_emotions(self): pass               # EmotionManager::UpdateEmotions 0x0049B3D0
    def handle_case_z_sort(self): pass            # vslot 0x4DC 0x004BB0D0

    def carry_baby(self):
        return False              # PORT: PetSprite::CarryBaby 0x0051DDF0 (no babies)

    def biorhythm(self, i):
        """XBrain i's value (PetzInfo+0x9B0 + i*0x2C, slot 0xC). PORT: biorhythms not ported."""
        return 0x32

    def handle_misc_environment(self):
        """PetSprite::HandleMiscEnvironment 0x004BB060 (vslot 0x4D8)."""
        if self.f3B70 == -30000 and self.f3F08 is None and self.is_shelf_here() \
                and not self.am_i_overlapping_with_sprite1(self.case_sprite()):
            self.set_z(0x32)                       # the sort's too
        if self.f4918:
            self.push_event(0x17, EMPTY, EMPTY)
            self.f4918 = 0

    def am_i_overlapping_with_sprite1(self, sp):
        return False              # PORT: vslot 0x374 CharacterSprite::AmIOverlappingWithSprite1

    def handle_misc_layering(self):
        """PetSprite::HandleMiscLayering 0x004BAD70 (vslot 0x4F0): blinking, the requested layered
        actions, and every 60..259 ticks a chance of an idle layered action (0x20B ear / 0x20C on
        layer 2 when the head is level)."""
        vm = self.vm
        self.handle_blinking()
        if self.f3DC0 and not vm.layered_frames_remaining(1):
            self.push_layered_uaction(self.f3DC0, 1, 1)
        if self.f3EA0 and not vm.layered_frames_remaining(0):
            self.push_layered_uaction(0x267 + (self.f3EA0 != 1), 1, 0)
        if self.f3E9C > 0:
            self.f3E9C -= 1
        else:
            if not vm.layered_frames_remaining(0) and GM.percent_chance(self, 25) \
                    and self.f3E84 != 100 and not GM.are_we_asleep(self):
                if GM.percent_chance(self, 50) and (self.adj_species != 0 or vm.env.shl_30):
                    self.push_layered_uaction(0x20B, 1, 0)
                elif vm.nbs['head'][1] == 0:                    # BallState+0x58 (+0x3210)
                    self.push_layered_uaction(0x20C, 1, 2)
            self.f3E9C = 0x3C + crand(self.rng, 200)
        if self.f4914:
            self.push_layered_uaction(0x263, GM.rand2(self, 1, 2), 0)
            self.push_layered_uaction(0x264, 1, 0)
            self.f4914 = 0

    def handle_blinking(self):
        """PetSprite::HandleBlinking 0x004BAF00 (vslot 0x4D4): every 30..129 ticks both eyelids
        (BallState +0x70 / +0x74) shut to 100 for 2 or 3 ticks, then the left one's value comes back
        on both; a 50% chance doubles the wait. With +0x3E39 (and g_ShlGlobals+0x30, awake) a blink
        sound; else, when biorhythm 1 >= 98 or 2 >= 90, a 10% chance of pet sound 4."""
        lids = self.vm.nbs['lids']
        if self.f3E34 > 0:
            self.f3E34 -= 1
            return
        if not self.f3E38:
            self.f3E3C = lids[1]
            lids[0] = lids[1] = 100
            self.f3E34 = 2 + crand(self.rng, 2)
            self.f3E38 = 1
            return
        lids[0] = lids[1] = self.f3E3C
        self.f3E38 = 0
        self.f3E34 = 0x1E + crand(self.rng, 100)
        if self.f3E39 and self.vm.env.shl_30 and not GM.are_we_asleep(self):
            self.map_and_play_pet_sound(10)
            if GM.percent_chance(self, 50):
                self.f3E34 *= 2
            if GM.percent_chance(self, 5):
                self.f3E39 = 0
            return
        if self.biorhythm(1) >= 0x62 or self.biorhythm(2) >= 0x5A:
            if GM.percent_chance(self, 10):
                self.map_and_play_pet_sound(4)

    # -- plumbing ---------------------------------------------------------------------------
    def ev(self, *a):
        self.vm.events.append(['brain'] + list(a))
        f = getattr(self.vm, 'fudge', None)
        if f is not None:
            f.brain_event(a)                    # tools/petfudge.py: the pet's own fudger calls

    def _dispatch(self, enter, exit_):
        """PetSprite::Dispatch 0x0054EE60 -> s_registeredStates[cur]->Execute (null skipped)."""
        fn = STATES.get(self.sm.cur)
        if fn is None and self.sm.cur >= len(STATE_NAMES):
            import goalmanager as GM
            e = GM.dll_state(self.pet.run, self.sm.cur)      # a state a DLL registered
            fn = e[2] if e is not None else None
        if fn is None:
            if enter:
                self.ev('state.unported', self.sm.cur)        # PORT: states not transcribed yet
            return
        fn(self, enter, exit_)

    def new_state(self, s):
        """PetSprite::NewState 0x0054ED90: BaseNewState, then, but for the states 9, 0xA, 0x11 and 0x22, a pet
        left tilted (BallState +0x44) or rolled (+0x48) is righted over 5 frames, its swing (+0x3358) dropped."""
        self.ev('newState', s)
        self.sm.base_new_state(s)
        if s in (9, 0xA, 0x11, 0x22):
            return
        tilt, roll = self.vm.nbs.get('tilt', 0), self.vm.nbs.get('roll', 0)
        if not tilt and not roll:
            return
        self.vm.swing = None                             # [0x3364]
        if tilt:
            self.ev('fudger.alignOverSteps', 0x350, 0, 5)
        if roll:
            self.ev('fudger.alignOverSteps', 0x298, 0, 5)

    def pop_script(self):
        """PetSprite::PopScript 0x0054F090 (vslot 0x484) -> (already_popped, result)."""
        r = self.vm.pet_pop_script(self.pet.run.tick)
        if r is None:
            return True, 0
        return False, r

    def set_plan_step_status(self, s):
        """GoalManager vslot 0x5C."""
        if self.gm is not None:
            self.gm.set_plan_step_status(s)
        else:
            self.ev('planStepStatus', s)

    # -- actions ----------------------------------------------------------------------------
    def map_from_uaction(self, ua):
        """MapFromUAction 0x0051A470 (vslot 0x8B8).  No bounds check: -1 (a plan without a movement)
        reads the int before the table, for a dog the cat table's last, 0; for a cat the address
        of a string (0x0062A950), no action at all (OB-610)."""
        if ua == -1:
            if self.adj_species != 0:
                return 0
            raise IndexError('UAction -1 of a cat')
        if UA_BREED_LO <= ua < UA_BREED_HI:
            return self.breed_ua[ua - UA_BREED_LO]              # breed DLL vslot 0x8D0
        t = self.cat_ua if self.adj_species == 0 else self.dog_ua
        return t[ua]

    def push_layered_uaction(self, ua, repeat, layer):
        """PushLayeredUAction 0x0051A5B0 (vslot 0x8C4) -> PushLayeredAction(a, -1, repeat, layer, -1)."""
        a = self.map_from_uaction(ua)
        if a == -1:
            self.ev('log', "Un-mapped action couldn't be layered: %d" % ua)
            return
        self.vm.push_layered_action(a, -1, repeat, layer, -1)

    def _to_zsort(self):
        """+0x3B8C / +0x3B90 as the scene's z sort reads them (the sprite's 'zfix', an id, and 'zmode'): at once,
        since another pet that is updated later in the frame may set or clear them."""
        sp, t = getattr(self, 'sprite', None), self._f3B8C
        if isinstance(sp, dict):
            sp['zfix'] = t['id'] if isinstance(t, dict) else None
            sp['zmode'] = self._f3B90 if t is not None else None

    _f3B8C, _f3B90 = None, -1

    @property
    def f3B8C(self):
        """The object of the z fix's XTSmartPtr +0x3B80."""
        return self._f3B8C

    @f3B8C.setter
    def f3B8C(self, sp):
        self._f3B8C = sp
        self._to_zsort()

    @property
    def f3B90(self):
        return self._f3B90

    @f3B90.setter
    def f3B90(self, mode):
        self._f3B90 = mode
        self._to_zsort()

    @property
    def f3B80(self):
        """XTSmartPtr +0x3B80: its sprite is +0x3B8C."""
        return self.f3B8C

    @f3B80.setter
    def f3B80(self, sp):
        self.f3B8C = sp

    def map_pet_sound(self, t):
        """MapPetSound 0x0050B6C0 (vslot 0x820): the PetSoundType's UAction, the adult one when
        HandleCallbacks(1) (CanISoundAdult) says so."""
        adult = self.vm.handle_callbacks(1, 0) != 0
        if not 1 <= t < len(self.pet_sound):
            return 0
        return self.pet_sound[t][1 if adult else 0]

    def map_and_play_pet_sound(self, t):
        """MapAndPlayPetSound 0x0050B640 (vslot 0x81C): a pet sound is a layered action on layer 0;
        while layer 0 still has frames only types 2, 0x11, 0x18, 0x1E, 0x20 cut it short."""
        if self.vm.layered_frames_remaining(0) > 0:
            if t not in PET_SOUND_RESET:
                return
            self.vm.reset_layered_action(0)
        self.push_layered_uaction(self.map_pet_sound(t), 1, 0)

    def push_uaction(self, ua):
        """PushUAction 0x0051A410 (vslot 0x8B4)."""
        a = self.map_from_uaction(ua)
        if a == -1:
            self.ev('log', "Un-mapped action couldn't be layered: %d" % ua)
            a = 0x111 if self.adj_species else 0x14A
        self.vm.push_stored_action(a, -1)

    def _known_action(self, a):
        n = len(self.vm.actions)
        return 0 <= a < n or LIBRARY_BASE <= a < LIBRARY_BASE + self.library_count()

    def library_count(self):
        """+0x33B0: the downloaded records' count (LoadDownloadedScripts' resize to the file's
        record count, replacements included; UnloadDownloadedScripts empties it)."""
        return self.vm.dl_size

    # the ScriptSprite's downloaded-scripts bytes (tools/scriptvm.py), as the GoalManager reads them
    @property
    def f31F8(self):
        """+0x31F8: the next BallState's rotation (+0x31B8 + 0x40)."""
        return self.vm.nbs['rot']

    @f31F8.setter
    def f31F8(self, v):
        self.vm.nbs['rot'] = v

    @property
    def f3384(self):
        """+0x3384: the sprite the head or the eyes follow."""
        return self.vm.tracked

    @f3384.setter
    def f3384(self, v):
        self.vm.tracked = v

    @property
    def f338C(self):
        """+0x338C: the downloaded actions loaded."""
        return self.vm.dl_count

    @f338C.setter
    def f338C(self, v):
        self.vm.dl_count = v

    @property
    def f3388(self):
        """+0x3388: a safe action seen since the removal request."""
        return self.vm.dl_safe

    @f3388.setter
    def f3388(self, v):
        self.vm.dl_safe = v

    @property
    def f3389(self):
        """+0x3389: m_HasRemoveDownloadActionReqest."""
        return self.vm.dl_remove

    @f3389.setter
    def f3389(self, v):
        self.vm.dl_remove = v

    def push_cat_action(self, a):
        """PushCatAction 0x0051A4D0 (vslot 0x8BC): cats only; an unknown action plays
        g_UActionToCatAction[1]."""
        if self.adj_species != 0:
            return
        self.vm.push_stored_action(a if self._known_action(a) else self.cat_ua[1], -1)

    def push_dog_action(self, a):
        """PushDogAction 0x0051A540 (vslot 0x8C0): PushCatAction for dogs."""
        if self.adj_species != 1:
            return
        self.vm.push_stored_action(a if self._known_action(a) else self.dog_ua[1], -1)

    def reset_stack(self, kind, keep):
        """vslot 0x84 PetSprite::ResetStack 0x0051C900."""
        self.vm.reset_stack(kind, keep)

    # -- plan primitives --------------------------------------------------------------------
    def play_uaction4(self, ua, flag, sp1, sp2, reset):
        """PlayUAction4 0x0048F6A0 (vslot 0x6CC)."""
        self.f4B34 = ua
        self.f4B20 = sp1
        self.f4B30 = sp2
        self.f4B98 = int(bool(flag))
        if reset:
            self.reset_stack(0, 5)
        self.new_state(ST_METASCRIPT)

    def play_cat_action4(self, a, flag, sp1, sp2):
        """PlayCatAction4 0x0048F400 (vslot 0x6C0)."""
        self.f4B98 = int(bool(flag))
        self.reset_stack(0, 5)
        self.f4B34 = 0
        self.f4B20 = sp1
        self.f4B30 = sp2
        self.push_cat_action(a)
        self.new_state(ST_METASCRIPT)

    def play_dog_action4(self, a, flag):
        """PlayDogAction4 0x0048F4E0 (vslot 0x6C4): the sprites are left as they are."""
        self.f4B98 = int(bool(flag))
        self.reset_stack(0, 5)
        self.f4B34 = 0
        self.push_dog_action(a)
        self.new_state(ST_METASCRIPT)

    def cat_moment0(self):
        """CatMoment0 0x0048E670 (vslot 0x654)."""
        self.reset_stack(0, 5)
        self.new_state(ST_CAT_MOMENT)

    def look_around_at_toys1(self, ua):
        """LookAroundAtToys1 0x0048F120 (vslot 0x6A8)."""
        self.f4B34 = ua
        self.reset_stack(0, 5)
        self.new_state(ST_LOOK_AROUND_AT_TOYS)

    def get_all_toys(self, around, recurse=False, extra=False, out=None):
        """CharacterSprite::GetAllToys 0x0052F780 (vslot 0x388)(recurse, around, out, extra, false)."""
        return SS.get_all_toys(self, recurse, around, out, extra)

    def is_shelf_here(self):
        return SS.is_shelf_here(self)                           # vslot 0x354 IsShelfHere0

    def is_shelf_minimized(self):
        return SS.is_shelf_minimized(self)                      # vslot 0x350

    def push_event(self, e, sp1, sp2):
        self.ev('pushEvent', e, sp1, sp2)                       # PORT: vslot 0x77C, events not ported

    def look_at_random_point(self):
        """CharacterSprite::LookAtRandomPoint 0x00530540: a random point in its own draw rect."""
        self.set_head_tracking(0, EMPTY, 0, 0x9C4, 0)
        x0, y0, x1, y1 = self.get_sprite_draw_rect1(self.sprite)    # not its own rect in a minimized shelf
        w = (x1 - x0) or 1
        x = x0 + crand(self.rng, w)
        h = (y1 - y0) or 1
        y = y0 + crand(self.rng, h)
        self.ev('setHeadTarget', x, y, 0)                       # vslot 0xC4

    def gimme_space0(self):
        self.ev('unported', 'GimmeSpace0')                     # PORT: vslot 0x67C

    def handle_rewarded(self, sp):
        """`HandleRewarded(sp, g_EmptySprite, 1, 0)` (vslot 0x8A4), as the plans' success steps call
        it (PlanMetascript 0x004FDBFD and the others): PetSprite::HandleRewarded 0x00517670
        (tools/pethand.py handle_rewarded4): sp not Empty -> percentChance(0x5F) (one draw) and,
        when it fails, LearnByReinforcement twice.  sp is always the active goal's: a NULL stored there
        by the goal's Execute (sp1_null) is not g_EmptySprite, so it draws too (0x0051769D)."""
        self.handle_rewarded4(sp, EMPTY, True, False, sp is None and self.gm.active_goal_token().sp1_null)

    # -- looks ------------------------------------------------------------------------------
    def set_head_tracking(self, on, sprite, mode, rate, b):
        self.ev('setHeadTracking', int(on), sprite, mode, rate, int(b))

    def look_at_user(self):
        """CharacterSprite::LookAtUser 0x00530630."""
        self.set_head_tracking(0, EMPTY, 0, 0x9C4, 0)
        self.ev('fudger.setAimTarget', 0x408, -self.f31F8)
        self.ev('fudger.setAimTarget', 0x4C0, 0)
        self.ev('fudger.setAimTarget', 0x578, 0)
        self.vm.look_mode = 2                                  # [0x3240]
        self.vm.f3230 = 0                                      # [0x3230]

    def look_forward(self):
        """CharacterSprite::LookForward 0x00530690."""
        self.set_head_tracking(0, EMPTY, 0, 0x9C4, 0)
        self.ev('fudger.setAimTarget', 0x408, 0)
        self.ev('fudger.setAimTarget', 0x4C0, 0)
        self.ev('fudger.setAimTarget', 0x578, 0)

    def look_at(self, sprite):
        """The cue 4 / 5 look: LookAtUser for the cursor, else SetHeadTracking(1, sprite, 0, 0x9C4, 0)."""
        if sprite == CURSOR:
            self.look_at_user()
        else:
            self.set_head_tracking(1, sprite, 0, 0x9C4, 0)

    def stop_any_social_diversion(self):
        """StopAnySocialDiversion 0x00514550 (vslot 0x5E4)."""
        self.f3EA4 = 0
        if self.f48D0 is not None:
            self.ev('unported', 'StopAnySocialDiversion target')   # PORT: no social targets yet

    def handle_sprite_destroyed(self, sp, id_=-1):
        """PetSprite::HandleSpriteDestroyed 0x004BC400 (vslot 0x4EC)(sp, short id; the id is not
        read): event 0xB (~AlpoSprite's PushEventToAllPetz) or a queued event 0xC.  GoalManager
        vslot 0x30 DeleteAllGoalsWithSprite(sp, 1); EmotionManager vslot 0x24
        DeleteAllEmotionsWithSprite(sp); +0x48E0 (XTSmartPtr +0x48D4, the head target to restore)
        is sp -> emptied, StopAnySocialDiversion (vslot 0x5E4); the diversion target +0x48D0 is sp
        -> StopAnySocialDiversion; the head-tracked sprite (+0x3384) is sp -> LookForward (vslot
        0x3B0); +0x3F38 (+0x3F2C) is sp -> emptied.  No draws."""
        self.gm.delete_all_goals_with_sprite(sp, True)
        self.emotions.delete_all_emotions_with_sprite(sp)
        if getattr(self, 'f48E0', None) is sp:
            self.f48E0 = None
            self.stop_any_social_diversion()
        if self.f48D0 is sp:
            self.stop_any_social_diversion()
        if getattr(self.vm, 'tracked', None) is sp:
            self.look_forward()
        if getattr(self, 'f3F38', None) is sp:
            self.f3F38 = None

    def sprite_freed(self, sp):
        """The freed sprite's XSmartObject::~XSmartObject 0x004291E0: every XDLink on its list
        (+0x130) gets its vslot 0, XTSmartPtr<AlpoSprite>::vf00 0x004910D0 (Detach, vslot 0xC (a
        no-op), pointer +0xC = NULL): this pet's smart pointers to it read NULL from then on.
        PORT: the port does not tell smart pointers from raw ones: every reference to sp held by
        the brain, its ScriptSprite (the head-tracked sprite, XTSmartPtr +0x3378 -> +0x3384), its
        goal / plan / goal-request, event and emotion tokens is emptied (a raw pointer would
        dangle in the original).  In the goal / plan / request and event tokens it becomes NULL, not
        g_EmptySprite: HandleEvents 0x0049BE40 drops such an event."""
        gm = self.gm
        if getattr(self, 'f3DD8', None) is sp:
            self.f3DD8_null = True                         # the walk's target, before StateLocomote's enter tick
        objs = [self, self.vm, gm, gm.saved] + list(gm.goals) + [g.pt for g in gm.goals] + [gm.saved.pt]
        objs += list(getattr(gm, 'todo', ())) + list(getattr(self, 'events_q', ())) + list(self.emotions.tokens)
        for o in objs:
            if o is None:
                continue
            if isinstance(o, GM.SpritePair):
                o.forget_sprite(sp)
            d = vars(o)
            for k, v in list(d.items()):
                if v is sp:
                    d[k] = None
                elif type(v) is list:
                    for i, e in enumerate(v):
                        if e is sp:
                            v[i] = None

    def if_offscreen_then_animate_onscreen(self):
        """IfOffscreenThenAnimateOnscreen 0x004A7A10 (vslot 0x4CC).  r = GetSpriteDrawRect1(this)
        shrunk by 10 a side when wider / taller than 20; r inside the playpen (g_ShlGlobals
        +0x2AC..+0x2B8, strict) or +0x4B7C set -> false.  +0x4B7C = 1; pt = loc =
        GetSpriteLocation1(this); flags b11 = 0, b12 = b13 = 1.
          newborn (vslot 0x45C): no carrier (+0x3EE8) -> ILoveYouMom(0xA CarryPet), false.
          a dependent (+0x4904 != -1) that is not GetPetIAmCarrying (vslot 0x728; no dependent
          and carrying nothing counts as equal): its GetSpriteDrawRect1 (not shrunk) in the
          playpen -> false; else b11 = 1.
        pt.x = playpen l + +0x3E08 when r.r < l, r - +0x3E08 when r.l > r, else b11 -> b12 = 0;
        pt.y = t + +0x3E08 when r.b < t, b - +0x3E08 when r.t > b (sic: +0x3E08), else b11 -> b13
        = 0.  +0x31F8 = PtToPtAngle(loc, pt) (vslot 0x380; 0x7FFF -> 0) (the debug log).  b11 and
        (b12 or b13) and CarryBaby -> PushUAction(0x36), the dependent's GM
        DeleteAllGoalsBeyondIndex(-1, 0), true.  Else ResetStack(2, 5), SupressNextAutoTransition
        (vslot 0xBC); a dog (GetAdjValue(1) == 1) asleep (AreWeAsleep, vslot 0x314): p =
        GetDrawPoint, EyesClosed, p.x -= +0x3E08/2 when r.r - 10 < l, else p += +0x3E08/2 (both
        coordinates, sic) when r.l + 10 > r; p -= +0x3E0C/2 (both, sic) when r.b - 10 < t, else p
        += +0x3E0C/2 when r.t + 10 > b; SetDrawPoint(p) (vslot 0x38), PushStoredAction(0xBC, -1,
        0) (vslot 0xAC), true; otherwise PushUAction(GetIsAdult ? 0x13 : 0x14), true.  No draws of
        its own (GetIsAdult's: one rand() for ages 12..29, petsensors get_is_adult).
        PORT: a dependent with no pet behind its id: GetSpriteDrawRect1(NULL) is the cursor's."""
        x0, y0, x1, y1 = self.get_sprite_draw_rect1(self.sprite)    # not its own rect in a minimized shelf
        if x1 - x0 > 20:
            x0 += 10
            x1 -= 10
        if y1 - y0 > 20:
            y0 += 10
            y1 -= 10
        px0, py0, px1, py1 = self.pet.run.playpen
        if (x0 < px1 and y0 < py1 and px0 < x1 and py0 < y1) or self.f4B7C:
            return False
        self.f4B7C = 1
        b11, b12, b13 = False, True, True
        loc = self.get_sprite_location1(self.sprite)
        dep = None
        if self.get_is_newborn():
            if not getattr(self, 'f3EE8', 0):
                self.i_love_you_mom(GOAL_CARRY_PET)
                return False
        elif self.f4904 != -1:
            d = self.find_pet_by_id(self.f4904)
            dsp = d.sprite if d is not None else None
            if dsp is not (self.get_pet_i_am_carrying() or None):
                dep = d
                q0, q1, q2, q3 = self.get_sprite_draw_rect1(dsp)
                if q0 < px1 and q1 < py1 and q2 > px0 and q3 > py0:
                    return False
                b11 = True
        tx, ty = loc
        if x1 < px0:
            tx = px0 + self.f3E08
        elif x0 > px1:
            tx = px1 - self.f3E08
        elif b11:
            b12 = False
        if y1 < py0:
            ty = py0 + self.f3E08
        elif y0 > py1:
            ty = py1 - self.f3E08
        elif b11:
            b13 = False
        a = _LM.pt_to_pt_angle(loc, (tx, ty))
        self.f31F8 = 0 if a == _LM.NO_ANGLE else a
        self.ev('log', 'Pet IS OFFSCREEN; ARTIFICIALLY ROTATING IT to angle %d' % self.vm.nbs['rot'])
        if b11 and (b12 or b13) and self.carry_baby():
            self.push_uaction(0x36)
            if dep is not None:
                dep.gm.delete_all_goals_beyond_index(-1, False)
            return True
        self.reset_stack(2, 5)
        self.vm.suppress = 1                                    # vslot 0xBC SupressNextAutoTransition
        if self.get_adj_value(1) == 1 and self.are_we_asleep():
            x, y = self.get_draw_point()
            self.eyes_closed()
            h, v = _LM.cdiv(self.f3E08, 2), _LM.cdiv(self.f3E0C, 2)
            if x1 - 10 < px0:
                x -= h
            elif x0 + 10 > px1:
                x += h
                y += h
            if y1 - 10 < py0:
                x -= v
                y -= v
            elif y0 + 10 > py1:
                x += v
                y += v
            self.set_draw_point(x, y)
            self.vm.push_stored_action(0xBC, -1)
            return True
        self.push_uaction(0x14 - int(self.get_is_adult()))         # vslot 0x468 (0x004A7E5C): its draw
        return True

    def cued(self, n):
        """ScriptSprite::IsCued 0x004591B0: bit n of [0x3068]."""
        return (self.vm.cue_main >> n) & 1 != 0


# --------------------------------------------------------------------------------------------
# States: Execute(brain, enter, exit)

def state_metascript(b, enter, exit_):
    """StateMetascript::Execute 0x004A0490."""
    if enter:
        b.f4B7C = 0
        b.f3EA4 = b.f4B98
        b.f4B99 = 0
        if b.f4B34 != 0:
            b.push_uaction(b.f4B34)
    if exit_:
        if b.f4AD0 is not None:                                         # the dirt: SetShouldIBeDeleted(1)
            _delete_dig_sprite(b)                                       # (vslot 0x6C), smart pointer cleared
            b.f4AD0 = None
        b.stop_any_social_diversion()
        b.ev('fudger.setDriftTarget', 0x1E0, 0)
        return
    b.if_offscreen_then_animate_onscreen()
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(5):
        b.look_at(b.f4B30)
    if b.cued(4) and b.vm_sprite_330C() != b.f4B20:
        b.look_at(b.f4B20)
    if b.cued(6) and b.f4B9A and _metascript_push_cue(b):              # 0x004A05FD
        return
    if b.cued(8):                                                       # 0x004A07E6
        b.sprite_play_foley_sound(b.f4B20, 2, -1)                       # +0x4B20 vslot 0x2AC
        if b.get_adj_value_of(b.f4B20, 7) != 0xC:
            b.set_used(b.f4B20)                                         # +0x4B20 vslot 0x278
    if b.cued(9):                                                       # 0x004A0829
        b.sprite_play_foley_sound(b.f4B20, 8, -1)
    if b.cued(0x12):                                                    # 0x004A0848
        o = _PS.brain_of(b.f4B30) if b.is_this_a_pet(b.f4B30) else None
        if o is not None and o.sm.cur == 1:                             # +0x3D0C: StateMetascript
            o.reset_stack(2, 5)
            o.supress_next_auto_transition()
            o.push_uaction(0x1FE)                                       # (PlanScarePet's scare)
    if b.cued(10) or b.cued(11):                                        # 0x004A08A6
        _dig_cues(b)
    if b.cued(0xD) and not b.newborn:
        b.f4B99 = 1
    if b.f4B34 == 0x19B and b.cued(3):
        _hairball_cue(b)                                                # 0x004A0ACD
    if b.f4B99:
        if b.cued(0xE) and crand(b.rng, 100) < 50:
            b.bio[0].increment(b.map_trait_to_range(0, 1, 3))           # 0x004A0E7D: sleep gives energy back
            if crand(b.rng, 100) < 20:
                b.map_and_play_pet_sound(0x13)
        if b.cued(0xF) and crand(b.rng, 100) < 10:
            b.map_and_play_pet_sound(0x14)
        if b.cued(0x10):
            b.map_and_play_pet_sound(8)
    if r & 1:
        b.set_plan_step_status(3)


def _metascript_push_cue(b):
    """StateMetascript cue 6 with +0x4B9A set (PlanPushWithNose 2.0's push; 0x004A05FD..0x004A07E0).
    +0x4B30 a pet (its vslot 0x10): newborn (its vslot 0x45C) -> its ResetStack(2, 5),
    SupressNextAutoTransition, PushUAction(0x20), and on; else AmIAChildToYou(+0x4B30) (vslot
    0x920) false -> its GoalManager AddGoal(GoalToken(0x42 Nudged, 100, Empty, this, -1, -1, -1));
    then SetPlanStepStatus(3) and the Execute returns (-> True; the later cues are skipped).  Not
    a pet: +0x4B20 SetSpeed(rand2(5, 0x14) [draw]) (vslot 0x284), r = GetSpriteRotation1(this),
    SetAngle(NormalizeAngle(r < 0 ? r + 0x80 : 0x80 - r)) (vslot 0x28C), SetUsed(this) (vslot
    0x278).  A sprite that is not a scene toy gets the speed / angle as events, the cursor in its fields too."""
    import hold
    sp = b.f4B30
    if b.get_is_petz_of(sp):
        o = _PS.brain_of(sp)
        if o is not None and o.get_is_newborn():
            o.reset_stack(2, 5)
            o.supress_next_auto_transition()
            o.push_uaction(0x20)
            return False
        if not b.am_i_a_child_to_you(sp) and o is not None:
            o.gm.add_goal(GM.GoalToken(0x42, 100, EMPTY, b.sprite, -1, -1, -1))
        b.set_plan_step_status(3)
        return True
    t = b.f4B20
    v = GM.rand2(b, 5, 0x14)
    r = b.get_sprite_rotation1(b.sprite)
    a = _LM.norm_angle(r + 0x80 if r < 0 else 0x80 - r)
    if isinstance(t, dict) and 'vars' in t:            # a toy, and a pet or a mouse, which only GetSpeed tells it
        hold.set_speed(t, float(v))
        hold.set_angle(t, a)
    else:
        if t == SS.CURSOR:                              # +0x4B9A left set by a push that failed; nothing slows it
            import cursorsprite as CU                   # down again (it has no physics), GetSpeed goes on telling it
            CU.set_speed(b.pet.run, v)
            CU.set_angle(b.pet.run, a)
        b.ev('sprite.setSpeed', t, v)
        b.ev('sprite.setAngle', t, a)
    b.set_used(t)
    return False


def _hairball_cue(b):
    """StateMetascript cue 3 of UAction 0x19B (PlanHairball 2.0; 0x004A0ACD..0x004A0E52): n = the
    area's own sprites with adj 7 == 0x11 (Area_CollectHosts, AdjMatch); bone = trait 11
    (GetTraitValue2) == 100 and crand(100) < 50 [draw only then].  n < 3: DLLNew(2, "\\Resource\\
    Toyz\\Fish Bone.toy" for bone, else Hair Ball.toy) and dynamic_cast<ToySprite>; InitToy(1, NULL)
    (vslot 0x2DC); Oberon::MoveAlpoToHere(toy, -1); SetDrawPoint(GetBallPoint(MapFromUBall(3)))
    (vslot 0x38); SetVelocity(ProjectPoint((0, 0), GetSpriteRotation1(this), 10)) (vslot 0x29C); the
    active goal's plan sp1 (+0x54) = the toy, which plan step 3.0 watches.  3 or more: sp1 = the
    cursor.  Then +0x3ED9 = trait 11 > 0 and crand(100) < 50 [draw only for > 0]."""
    import hold
    am = SS.AdjMatch(SS.M_ALL, ((7, SS.T_EQ, 0x11),))
    n = len([h for h in b.area_collect_hosts(am, 0, 0) if h is not None])
    bone = b.get_trait_value2(b.sprite, 11) == 100 and crand(b.rng, 100) < 50
    sp = b.cursor_sprite
    if n < 3:
        run = b.pet.run
        t = run.dll_new('Fish Bone' if bone else 'Hair Ball')
        run.init_toy(t, True)
        hold.move_alpo_to_here(run, t, -1)
        x, y = b.get_ball_point(b.sprite, b.map_from_uball(3))
        b.set_sprite_draw_point(t, x, y)
        v = _LM.project_point((0, 0), b.get_sprite_rotation1(b.sprite), 10)
        b.set_sprite_velocity(t, v[0], v[1])
        sp = t
    b.gm.active_goal_token().pt.sp1 = sp
    b.f3ED9 = int(b.get_trait_value2(b.sprite, 11) > 0 and crand(b.rng, 100) < 50)


def _delete_dig_sprite(b):
    """StateMetascript's exit: +0x4AD0 (the dirt, tools/digsprites.py) SetShouldIBeDeleted(1)."""
    d = b.f4AD0
    run = b.pet.run
    beh = run.beh.get(d.get('id')) if isinstance(d, dict) else None
    if beh is None:
        b.ev('unported', 'StateMetascript exit dig sprite')
        return
    beh.set_should_i_be_deleted(run, d)


def _dig_cues(b):
    """StateMetascript cues 10 / 11 (0x004A08A6..0x004A0A94), only when +0x4B30 (the hole) has adj 2
    == 0x10: no dirt yet (+0x4AD0) -> +0x4AD0 = the area's MakeDirtHere(GetDrawPoint()) (vslot
    0x88 / 0x34); the dirt and IsShelfHere0 (vslot 0x354) -> the dirt's +0x3B80 = g_Case, +0x3B90 =
    g_Case ? 0 : -1.  Cue 10: hole Dig(1) 0x005794D0; a = NormalizeAngle(GetSpriteRotation1(self)
    (vslot 0x378) + rand2(-15, 15)); the dirt DoDirtDigsAnimation(GetBallPoint(MapFromUBall(0x14)),
    a).  Cue 11: Dig(0); NormalizeAngle(rotation + rand2(-5, 5)); DoDirtFillAnimation(the ball
    0x1B's point, a).  Draws: one rand2 per cue (and MakeDirtHere's LNZ seed, clock reseed + 151)."""
    import digsprites as DS
    import goalexec as GE
    import goalmanager as GMg
    import hold
    hole = b.f4B30
    if b.get_adj_value_of(hole, 2) != 0x10:
        return
    run = b.pet.run
    if b.f4AD0 is None:
        x, y = b.get_draw_point()
        b.f4AD0 = DS.make_dirt_here(run, x, y)
    dirt = b.f4AD0
    if dirt is not None and b.is_shelf_here():
        case = b.g_case_ptr()
        hold.set_zfix(dirt, case, 0 if case is not None else -1)
    hb = run.beh.get(hole.get('id')) if isinstance(hole, dict) else None
    db = run.beh.get(dirt.get('id')) if isinstance(dirt, dict) else None
    for cue, deeper, spread, ball in ((10, True, 15, 0x14), (11, False, 5, 0x1B)):
        if not b.cued(cue):
            continue
        if hb is not None:
            hb.dig(run, hole, deeper)
        else:
            b.ev('unported', 'Sprite_Hole::Dig', hole, int(deeper))
        a = GE.norm_angle(b.get_sprite_rotation1(b.sprite) + GMg.rand2(b, -spread, spread))
        x, y = b.get_ball_point(b.sprite, b.map_from_uball(ball))
        if deeper:
            db.do_digs_animation(run, dirt, x, y, a)
        else:
            db.do_fill_animation(run, dirt, x, y, a)


def state_cat_moment(b, enter, exit_):
    """StateCatMoment::Execute 0x004A7110."""
    rng = b.rng
    if enter:
        b.f4B78 = 0
        b.f4B7C = 0
        b.f3EA4 = 1
        b.f3E90 = 0
        b.f3E94 = 1
        b.f3E98 = crand(rng, 3) + 1
        px0, py0, px1, py1 = b.pet.run.playpen
        w = (px1 - px0) or 1
        x0 = crand(rng, w) + px0
        h = (py1 - py0) or 1
        y0 = crand(rng, h) + py0
        x1 = crand(rng, 90) + x0
        y1 = crand(rng, 90) + y0
        if x0 == x1:
            x1 += 1
        if y0 == y1:
            y1 += 1
        b.f4B88 = [x0, y0, x1, y1]
    if exit_:
        b.stop_any_social_diversion()
        b.ev('fudger.setAimTarget', 0x578, 0)
        b.ev('fudger.reset', 0x578)
        b.look_forward()
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.if_offscreen_then_animate_onscreen():
        b.set_plan_step_status(3)
        return
    if b.f3E90 == 0:
        b.f4B78 += 1
        b.f3E90 = crand(rng, 40) + 9
        if crand(rng, 100) < 75:
            x0, y0, x1, y1 = b.f4B88
            b.f3CCC = [crand(rng, (x1 - x0) or 1) + x0, 0]
            b.f3CCC[1] = crand(rng, (y1 - y0) or 1) + y0
            b.look_forward()
            b.ev('fudger.setAimRate', 0x408, 0x9C4)
            b.ev('fudger.setAimRate', 0x4C0, 0x9C4)
            b.ev('setHeadTarget', b.f3CCC[0], b.f3CCC[1], 0)             # vslot 0xC4
        else:
            b.look_at_user()
        if crand(rng, 100) < 70:
            b.ev('fudger.setAimRate', 0x578, 2000)
            b.ev('fudger.setAimTarget', 0x578, crand(rng, 20) - 10)
        if b.f4B78 > 5 and crand(rng, 100) < 40:
            b.f3E94 = 0x1B if b.f3E94 == 2 else 2
    else:
        b.f3E90 -= 1
    if r & 1:
        if b.f4B7C:
            b.set_plan_step_status(3)
            return
        if b.f3E98 < b.f4B78:
            chance = 90 if b.f4B78 > 4 else 25
            if crand(rng, 100) < chance:
                b.f4B7C = 1
        b.push_uaction(1 if b.f4B7C == 1 else b.f3E94)
        b.pop_script()


def _vm_sprite_330c(b):
    return EMPTY                    # PORT: ScriptSprite +0x330C (the head-tracking sprite)


Brain.vm_sprite_330C = _vm_sprite_330c

def state_look_around_at_toys(b, enter, exit_):
    """StateLookAroundAtToys::Execute 0x004A7580 (toy list +0x48E4, index +0x4BA0)."""
    rng = b.rng
    if enter:
        if not b.is_shelf_here() or crand(rng, 100) > 49 or b.is_shelf_minimized():
            b.toys = b.get_all_toys(None)
        else:
            b.toys = b.get_all_toys('case')                     # g_Case_ptr 0x00643E2C
        b.f4BA0 = 0
        b.f4B78 = 0
        b.f3EA4 = 0
        if b.f4B34 != 0:
            b.push_uaction(b.f4B34)
        if len(b.toys) < 1 or b.toys[b.f4BA0] is None:
            b.look_at_random_point()                            # vslot 0x3AC
        else:
            b.set_head_tracking(1, b.toys[b.f4BA0], 0, 0x9C4, 0)
    if exit_:
        b.stop_any_social_diversion()
        return
    b.if_offscreen_then_animate_onscreen()
    popped, r = b.pop_script()
    if popped:
        return
    b.f4B78 += 1
    if b.f4B78 > 8 and crand(rng, 100) < 10:
        while True:
            b.f4BA0 += 1
            if b.f4BA0 >= len(b.toys):
                break
            if b.toys[b.f4BA0] is not None:
                b.set_head_tracking(1, b.toys[b.f4BA0], 0, 0x9C4, 0)
                break
        b.f4B78 = 0
    if r & 1:
        chance = min(b.f4BA0 * 3 + 5, 100)
        if b.f4BA0 < len(b.toys) and crand(rng, 100) >= chance:
            b.push_uaction(b.f4B34)
            b.pop_script()
            return
        pick = None
        if len(b.toys) > 0:
            pick = b.toys[crand(rng, len(b.toys))]
        if pick is not None and b.gm.active_goal_token().priority < 0x4C:
            b.push_event(0x15, pick, EMPTY)
        b.set_plan_step_status(3)


STATES = {ST_METASCRIPT: state_metascript, ST_CAT_MOMENT: state_cat_moment,
          ST_LOOK_AROUND_AT_TOYS: state_look_around_at_toys}


# --------------------------------------------------------------------------------------------
# Plans: Execute(brain, plan_token). The token fields: plan (+4), sp1 (+0x14), sp2 (+0x24),
# a28 / a2c / a30, status (+0x34), step (+0x38).

def _plan_tail(b, pt, plan_before):
    """The common end of the Plan::Execute bodies: on a success / failure phase."""
    if plan_before != pt.plan:
        return
    ph = pt.step & 3
    if ph == 2:
        pt.status = 5
        b.gm.update_plan(pt)                     # GoalManager vslot 0x50
    elif ph == 3:
        b.gm.plan_failure()                      # vslot 0x58


def plan_cat_moment(b, pt):
    """PlanCatMoment::Execute 0x004F37C0."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    if pt.step == 0:
        b.cat_moment0()
    elif pt.step == 4:
        g = b.gm.active_goal_token()             # vslot 0xC
        b.handle_rewarded(g.sp1)
        b.gm.plan_success()                      # vslot 0x54
        return
    _plan_tail(b, pt, before)


def plan_metascript(b, pt):
    """PlanMetascript::Execute 0x004FDAD0."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a30 == 1:
            b.gm.setup_go_to_step(pt, 8)         # vslot 0x68
            return
    if pt.step == 0:
        if pt.a28 < LIBRARY_BASE:
            b.play_uaction4(pt.a28, pt.a2c != 0, pt.sp1, pt.sp2, True)
        elif b.adj_species == 1:
            b.play_dog_action4(pt.a28, pt.a2c != 0)
        else:
            b.play_cat_action4(pt.a28, pt.a2c != 0, pt.sp1, pt.sp2)
    elif pt.step == 4:
        g = b.gm.active_goal_token()
        b.handle_rewarded(g.sp1)
        b.gm.plan_success()
        return
    elif pt.step == 8:
        b.gimme_space0()
    elif pt.step == 10:
        b.gm.setup_go_to_step(pt, 0)
        return
    _plan_tail(b, pt, before)


def plan_look_around_at_toys(b, pt):
    """PlanLookAroundAtToys::Execute 0x004FC1A0."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    if pt.step == 0:
        b.look_around_at_toys1(1)
    elif pt.step == 4:
        g = b.gm.active_goal_token()
        b.handle_rewarded(g.sp1)
        b.gm.plan_success()
        return
    _plan_tail(b, pt, before)


PLANS = {PLAN_CAT_MOMENT: plan_cat_moment, PLAN_METASCRIPT: plan_metascript,
         PLAN_LOOK_AROUND_AT_TOYS: plan_look_around_at_toys}


# --------------------------------------------------------------------------------------------
# Goals: filter(brain, context, event, sp1, sp2) -> (weight, priority) or None;
# execute(brain, goal_token).

def goal_idle_filter(b, context, event, sp1, sp2):
    """GoalIdle::Filter 0x004DE730: only in context 3 (nothing else to do), with no sprites;
    weight 0x32, priority 0x4B; both sprite arguments come back as g_EmptySprite. The goal bytes
    +0x19 = 1 / +0x1A = 0 / +0x1B = 1 (GoalIdle::GoalIdle 0x004DE6E0) let a pet carrying another
    or an infant idle, but not a newborn."""
    if b.newborn:
        return None
    if context != 3:
        return None
    if sp1 is not EMPTY or sp2 is not EMPTY:
        return None
    return 0x32, 0x4B


def goal_idle_execute(b, g):
    """GoalIdle::Execute 0x004DE980."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        pt = g.pt                                               # the PlanToken at +0x40
        pt.plan = -1
        if b.adj_species == 0 and crand(b.rng, 100) < 50:
            pt.plan = PLAN_CAT_MOMENT
        if pt.plan == -1:
            pt.plan = PLAN_METASCRIPT
            if b.vm.env.shl_30 == 0:                            # g_ShlGlobals+0x30
                pt.a28 = 0x259
            elif g.a28 == 0:
                pt.a28 = 0x185
            else:
                pt.a28 = 0x186
            pt.a2c = int(g.a28 == 0)
            pt.a30 = 0
        return
    _goal_repeat_tail(b, g)


def _goal_repeat_tail(b, g):
    if g.status == 3:
        if g.a28 != 0 and g.f134 < g.a28:
            g.status = 0
            g.f134 += 1
            b.gm.update_goals()                                 # vslot 0x14
            g.status = 5
            return
        g.status = 5
    elif g.status == 4:
        g.status = 5


def goal_pause_execute(b, g):
    """GoalPause::Execute 0x004E3000: the UAction by the emotion values (vslot 0x2EC
    GetOverallEmotionValue, tools/personality.py emotion)."""
    g.f139 = 1
    if g.status != 0:
        if g.status == 3:
            if g.a28 != 0 and g.f134 < g.a28:
                g.status = 0
                g.f134 += 1
                b.gm.update_goals()
                return
        elif g.status != 4:
            return
        g.status = 5
        return
    g.f138 = 1
    b.reset_stack(1, 5)
    pt = g.pt
    pt.plan = PLAN_METASCRIPT
    e = b.emotion
    if e(6) > 50 or e(2) > 50 or e(10) > 50:
        pt.a28 = 0x1EA
    elif e(4) < 51 and e(8) < 51:
        pt.a28 = 0x1E9
    else:
        pt.a28 = 0x1EB
    pt.a2c = 1
    pt.a30 = 0



def goal_look_around_at_toys_execute(b, g):
    """GoalLookAroundAtToys::Execute 0x004E0060 (its Filter 0x004E0050 returns 0: only
    MaybeAddPauseGoal adds it)."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_LOOK_AROUND_AT_TOYS
    elif 2 < g.status < 5:
        g.status = 5


def goal_unported_execute(b, g):
    """PORT: a goal whose Execute is not transcribed yet ends at once (the original would run it)."""
    b.ev('goal.unported', g.goal)
    g.status = 5


def make_registry():
    """SBehaviorRegistry for tools/goalmanager.py, unported goals ending at once."""
    import goalmanager as GM
    reg = GM.registry_from_petbrain(sys.modules[__name__])
    for e in reg.goals:
        if e._execute is None:
            e._execute = goal_unported_execute
    return reg


class _Shl:
    """g_ShlGlobals bytes the GoalManager reads (PORT: no screen saver, +0x4D8 = 0). +0x274 is the
    shell mode (Area::GetShlMode 0x00527090: 2 in a playscene, 0 in the Adoption Center)."""
    b2B = 0
    b2DA = 0
    f274 = 2
    f4D8 = 0


class _PetzInfo:
    """The PetzInfo of a pet made without one (tools/oberon.py make_lnz_pet, the tests' pets): a new
    tools/petinit.py PetzInfo's fields, +4 = 0; `saved` None: the Profile and the saves then take default_saved."""

    def __init__(self):
        import petinit
        vars(self).update(vars(petinit.PetzInfo()), f4=0)


GOAL_FILTERS = {GOAL_IDLE: goal_idle_filter}
GOAL_EXECUTES = {GOAL_IDLE: goal_idle_execute, GOAL_PAUSE: goal_pause_execute,
                 GOAL_LOOK_AROUND_AT_TOYS: goal_look_around_at_toys_execute}


# The walking states, plans and goal (tools/locomote.py) and the PetSprite members they need: the
# mixin's methods take precedence over Brain's stand-ins, as if Brain derived from it.
import locomote as _LM  # noqa: E402
for _k, _v in vars(_LM.LocomoteMixin).items():
    if not _k.startswith('__'):
        setattr(Brain, _k, _v)
STATES.update(_LM.STATES)
PLANS.update(_LM.PLANS)
GOAL_FILTERS.update(_LM.GOAL_FILTERS)
GOAL_EXECUTES.update(_LM.GOAL_EXECUTES)

# The RunUpdate sensors (tools/petsensors.py): SensorsMixin overrides Brain's stand-ins;
# SensorsWorld (its PORT world queries) only fills what Brain lacks; the world queries the sprite
# searches answer are then routed to tools/spritesearch.py.
import petsensors as _PS  # noqa: E402
for _k, _v in vars(_PS.SensorsMixin).items():
    if not _k.startswith('__'):
        setattr(Brain, _k, _v)
for _k, _v in vars(_PS.SensorsWorld).items():
    if not _k.startswith('__') and not hasattr(Brain, _k):
        setattr(Brain, _k, _v)


def _area_pets(self):
    """0x0048B060's list: the pets directly in the area (PetzMatch, flags 0), this one included."""
    run = self.pet.run
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.PetzMatch(SS.M_ALL), 0, run)
    return lst


def _adj_of(self, sp, n):
    if sp is self.sprite:
        return self.get_adj_value(n)
    if isinstance(sp, dict):
        return SS.get_adj(sp, n)
    return _PS.SensorsWorld.get_adj_value_of(self, sp, n)


Brain.other_pets = _area_pets


def _mice_in_area(self):
    """HandleSocialAwareness's MiceMatch over Host_GetHostListSmart(g_CurrentArea, .., 0): the
    MouseSprites directly in the area (tools/mice.py; not those in a lair)."""
    run = self.pet.run
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.MiceMatch(SS.M_ALL), 0, run)
    return lst


def _sprite_state(self, sp):
    """+0x3D0C of another sprite: a mouse's (tools/mice.py) or a pet's StateMachine state."""
    if SS.is_mouse(sp):
        return sp.get('state', 0)
    b = getattr(sp['pet'], 'brain', None) if SS.is_pet(sp) else None
    return b.sm.cur if b is not None else 0


Brain.mice_in_area = _mice_in_area
Brain.sprite_state = _sprite_state
Brain.is_this_a_mouse = lambda self, sp: sp is not None and SS.is_mouse(sp)   # vslot 0x274 (0x1C)
Brain.get_other_suitable_pet = lambda self: SS.get_other_suitable_pet(self)

# The carrying case's pet door (tools/petcase.py): states 0xE / 0xF / 0x10 and the CaseMixin
# members Brain lacks (its other-pet / location stand-ins are the self-test's).
import petcase as _PC  # noqa: E402
for _k, _v in vars(_PC.CaseMixin).items():
    if not _k.startswith('__') and not hasattr(Brain, _k):
        setattr(Brain, _k, _v)
STATES.update(_PC.STATES)
Brain.vm_sprite_330C = lambda self: None          # +0x330C: PORT, nothing sets it
Brain.pet_id = property(lambda self: SS.sprite_id(self.sprite))
Brain.get_other_pet_sprites = lambda self, kind: SS.get_other_pet_sprites(self, [], kind)[1]
Brain.get_all_toys_into = lambda self, lst: SS.get_all_toys(self, False, None, lst, False, False)
Brain.get_is_petz_of = lambda self, sp: SS.is_pet(sp)
Brain.get_adj_value_of = _adj_of


def _own_adj(self, n):
    """GetAdjValue (vslot 0x18C) on the pet itself: InitPetSprite's values (spritesearch.pet_adj:
    adj 0 = 0, 1 = EChrz, 7 = 0x10 / 0x12, 21 = 50, 22 = 0)."""
    return SS.get_adj(self.sprite, n)


Brain.get_adj_value = _own_adj


# The Filters' world queries the scene model answers (goalfilters.FilterMixin keeps its stand-ins
# for its own self-test pet, which has no scene).
def _adj_region(self, n):
    """Area::GetAdjRegion(n) 0x00526EB0 (vslot 0x48) of the current area: the rects of region n
    as the area's SetAdjRegion built them (tools/xregion.py, from run.sc `adjRegion`; computed once
    per scene)."""
    cache = _area_adj(self.pet.run)
    return list(cache.get(n, ()))


def _area_adj(run):
    """The regions of the run's area (one set for all its pets)."""
    cache = run.__dict__.get('_area_adj')
    if cache is None or cache[0] is not run.sc:
        cache = run.__dict__['_area_adj'] = (run.sc, _XR.area_adj_regions(run.sc))
    return cache[1]


def _copy_adj_region(self, src, dst):
    """The area's region dst = its region src (Pig.dog 0x10002F0D, tools/pigbeh.py)."""
    r = _area_adj(self.pet.run)
    r[dst] = list(r.get(src, ()))


def _is_catz_of(self, sp):
    """vslot 0x14: CatSprite::GetIsCatz 0x0054F7E0 true, everything else false (a breed DLL may
    override it: the Bunny's 0x10001210 is false, tools/petsprite.py is_catz)."""
    if sp is self.sprite:
        return self.get_is_catz()
    return SS.is_pet(sp) and sp['pet'].is_catz


def _is_dogz_of(self, sp):
    """vslot 0x18: DogSprite::GetIsDogz 0x0054F900 true, everything else false (Bunny, Pig:
    false)."""
    if sp is self.sprite:
        return self.get_is_dogz()
    return SS.is_pet(sp) and sp['pet'].is_dogz


def _get_is_catz(self):
    """vslot 0x14 on the pet itself: the species' unless the breed DLL overrides it.  The adj 1
    value (GetAdjValue(1), adj_species) stays the species' (InitPetSprite's EChrz: the Bunny's 0)."""
    return bool(getattr(self.pet, 'is_catz', self.adj_species == 0))


def _get_is_dogz(self):
    """vslot 0x18 on the pet itself (see _get_is_catz)."""
    return bool(getattr(self.pet, 'is_dogz', self.adj_species == 1))


def _area_collect_hosts(self, match, flags, arg):
    """Area_CollectHosts 0x0048B340(g_Area, &list, Match &, flags) into a fresh list (the Filters
    push a 5th argument the function never reads): Host::GetHostList on the area."""
    run = self.pet.run
    lst = []
    SS.get_host_list(SS.area_host(run), lst, match, flags, run)
    return lst


def _draw_point_of(self, sp):
    """XSprite::GetDrawPoint 0x0045D180 (vslot 0x34): a scene sprite's rect centre; the cursor:
    the run's cursor sprite (spritesearch._cursor_point).  PORT: (0, 0) for anything else."""
    if isinstance(sp, dict):
        return SS.draw_point(sp)
    if sp == SS.CURSOR:
        return SS._cursor_point(self)
    return (0, 0)


def _grabbing_of(self, sp):
    """AlpoSprite::GetGrabbing 0x00520A50 (vslot 0x220) on sp: its +0x3C40, the cursor or the pet /
    mouse holding it (a pet's: its brain's f3C40; the others': vars s3C40, tools/toybeh/_grab.py)."""
    if not isinstance(sp, dict):
        return None
    if sp is self.user_grab_sprite:
        return self.cursor_sprite
    if SS.is_pet(sp):
        return getattr(getattr(sp['pet'], 'brain', None), 'f3C40', None)
    return sp.get('vars', {}).get('s3C40')


def _rooted_of(self, sp):
    """vslot 0x264 GetRooted (AlpoSprite 0x00520C50 false).  PORT: vars['rooted'], as
    spritesearch.is_sprite_in_container / goalexec._rooted."""
    return bool(sp.get('vars', {}).get('rooted', False)) if isinstance(sp, dict) else False


def _love_of(self, sp):
    """vslot 0x26C GetLove (AlpoSprite false): the Music Box playing a love song (its DLL's
    0x100012D0, tools/toybeh/Music_Box.py get_love)."""
    beh = self.pet.run.beh.get(sp['id']) if SS.is_toy(sp) else None
    return beh.get_love(self.pet.run, sp) if hasattr(beh, 'get_love') else False


Brain.get_adj_region = _adj_region
Brain.copy_adj_region = _copy_adj_region
Brain._vslot_264 = _rooted_of
Brain.get_love_of = _love_of
Brain.is_sprite_in_strong_container1 = lambda self, sp: SS.is_sprite_in_strong_container(self, sp)   # vslot 0x360
Brain.get_is_catz_of = _is_catz_of
Brain.get_is_dogz_of = _is_dogz_of
Brain.get_is_catz = _get_is_catz
Brain.get_is_dogz = _get_is_dogz
Brain.get_is_mice_of = lambda self, sp: SS.is_mouse(sp)                  # vslot 0x1C
Brain.get_is_toyz_of = lambda self, sp: SS.is_toy(sp)                    # vslot 0x20
Brain.area_collect_hosts = _area_collect_hosts
Brain.get_draw_point_of = _draw_point_of
Brain.get_draw_rect = lambda self: tuple(self.pet.s['rect'])             # vslot 0x28, +0x140
Brain.get_grabbing_of = _grabbing_of
Brain.get_rooted_of = _rooted_of
Brain.is_basket_like_of = lambda self, sp: SS.is_basket_like(sp)         # vslot 0x244
Brain.get_sprite_holding_sprite1 = lambda self, sp: SS.get_sprite_holding_sprite(self, sp)   # 0x340
Brain.shl_2b0 = lambda self: self.pet.run.playpen[1]                     # g_ShlGlobals+0x2B0

# The goal Filters (tools/goalfilters.py, all 76 non-stub ones; Idle's stays the one above):
# FilterMixin fills what Brain lacks; its Relationship record is the one GetSpriteRelationship
# fills (locomote's stand-in returned an int).
import goalfilters as _GF  # noqa: E402
for _k, _v in vars(_GF.FilterMixin).items():
    if not _k.startswith('__') and not hasattr(Brain, _k):
        setattr(Brain, _k, _v)
Brain.get_sprite_relationship = _GF.FilterMixin.get_sprite_relationship
for _g, _f in _GF.GOAL_FILTERS.items():
    GOAL_FILTERS.setdefault(_g, _f)

# The goal behaviour (tools/goalexec.py): the transcribed goals' Executes, plans and states; its
# OVERRIDES replace the stand-ins above, the rest fills what Brain lacks.
import goalexec as _GX  # noqa: E402
_GX.merge_into(sys.modules[__name__])
# ... and the solo goals (tools/goalsolo.py: Sleep, Hairball, RollOnGround, RunAround, Eat,
# SunYourself, WatchClouds; its merge_into runs goalexec's again, which changes nothing).
import goalsolo as _GS  # noqa: E402
_GS.merge_into(sys.modules[__name__])
# ... and the ledges (tools/goalledge.py: the area's Ledge objects, BeOnLedge, GravityGame, states
# 0x2B / 0x2F / 0x30; its merge_into runs goalsolo's again, which changes nothing).  Before pethand:
# both fill only what Brain lacks and share run.vars['ledgeObjs'].
import goalledge as _GL  # noqa: E402
_GL.merge_into(sys.modules[__name__])
# ... and the user's hand (tools/pethand.py): RunClicks, picking up / holding / dropping (states
# 9 / 0xA / 0xB) and petting (HandlePetting, states 0x34..0x37).
import pethand as _PH  # noqa: E402
_PH.merge_into(sys.modules[__name__])
# ... and the goals the pet events start (tools/goalevent.py: RunAwayFromSprite, Sprayed, Emotional,
# Insanity, state 0x40) and the transcribed Event* handlers / EventCursor cases (OVERRIDES).
import goalevent as _GV  # noqa: E402
_GV.merge_into(sys.modules[__name__])
# ... and the next goals a lone pet reaches (tools/goalmisc.py: SnubSprite, PropUsed, Naughty,
# BringToyInShame; a sprite's PlayFoleySound for StateMetascript's cues 8 / 9).
import goalmisc as _GMI  # noqa: E402
_GMI.merge_into(sys.modules[__name__])
# The genome, attitudes and emotion readers (tools/personality.py) replace every stand-in above:
# traits, sprite attitudes, GetSpriteRelationship, GetAttitudeTowardsGoal, the emotion values.
import personality as _PE  # noqa: E402
for _k, _v in vars(_PE.PersonalityMixin).items():
    if not _k.startswith('__'):
        setattr(Brain, _k, _v)
# ... and two pets together (tools/goalsocial.py: WrestlePet, EventPet, another pet's traits /
# biorhythms / goal / relationship, the affinity table and ModifyCourtshipStage); after personality:
# its GetSpriteRelationship (+ the affinity) and GetBehavioralAttitude (+ other pets) replace those.
import goalsocial as _GSO  # noqa: E402
_GSO.merge_into(sys.modules[__name__])
# ... and two pets face to face (tools/goalface.py: IdleWithPet, GreetPet, DealWithEnemy,
# BondWithBuddy over StandardFaceToFaceGoalLogic, plans GetFaceToFace / Maltoscript, states
# Maltoscript / Contactee).
import goalface as _GFA  # noqa: E402
_GFA.merge_into(sys.modules[__name__])
# ... and two pets at odds (tools/goalrival.py: ScarePet, CatFight, StealToy).
import goalrival as _GRI  # noqa: E402
_GRI.merge_into(sys.modules[__name__])
# ... and love (tools/goallove.py: the courtship goals, Mate, StateConceive; GimmeSpace0).
import goallove as _GLO  # noqa: E402
_GLO.merge_into(sys.modules[__name__])
# ... and a painted pet (tools/goalpaint.py: EventPaint, Painted).
import goalpaint as _GPA  # noqa: E402
_GPA.merge_into(sys.modules[__name__])
# ... and voice commands (tools/goalvoice.py: ReactToVoiceInterpretation, ReactToSound,
# ReactToYesNo, BringSpriteToSprite).  VOICE
import goalvoice as _GVO  # noqa: E402
_GVO.merge_into(sys.modules[__name__])
# ... and births, newborns and mothering (tools/born.py).
import born as _GBO  # noqa: E402
_GBO.merge_into(sys.modules[__name__])
# ... and trick training (tools/goaltricks.py: EventTreat, TrainTricks, the trick plans,
# StateEatFromHand; GreetUser).
import goaltricks as _GTR  # noqa: E402
_GTR.merge_into(sys.modules[__name__])
# ... and more lovers' goals (tools/goalmore.py: ShowOff, GroomOther, SniffPet, SleepTogether,
# GivingGiftsTogether).
import goalmore as _GMO  # noqa: E402
_GMO.merge_into(sys.modules[__name__])
# ... and the solo goals that still ended at once (tools/goalsolo2.py: Metascript, Clothed,
# PushWithNose, SleepWalk, ActNeglected, DefendMe, Lonely, ComfortPet, WatchObject, SpraySprite)
import goalsolo2 as _GS2  # noqa: E402
_GS2.merge_into(sys.modules[__name__])
# ... and the tug's other side (tools/goalcarry.py: DefendToy, TugOfWarWithSprite1, SwitchSprite).
import goalcarry as _GCA  # noqa: E402
_GCA.merge_into(sys.modules[__name__])
# ... and carrying a pet, the newborn's goals (tools/goalinfant.py: CarryPet, GroomCapturedSprite,
# PutToBed, FierceInfant, SuckleSprite, NewbornCrawl, ILoveYouMom).
import goalinfant as _GIN  # noqa: E402
_GIN.merge_into(sys.modules[__name__])
import goalpet2 as _GP2  # noqa: E402
_GP2.merge_into(sys.modules[__name__])
# ... and the Playpen's walls, the screen saver (tools/goalssv.py: ClimbWall, SSBringProp, SSIdle).
import goalssv as _GSS  # noqa: E402
_GSS.merge_into(sys.modules[__name__])
# ... and a pet in the Wicker Basket (tools/petbasket.py: JumpIntoBasket, PeekFromBasket,
# EndPeekFromBasket, JumpOutOfBasket, DroppedInBasket, the basket clip).
import petbasket as _PBK  # noqa: E402
_PBK.merge_into(sys.modules[__name__])
# ... and the hosts' (tools/hostchar.py: AmIHostChar, GetAnyOffEdgePoint, SetDrawPoint on the pet's target point)
import hostchar  # noqa: E402,F401  (merges itself)


def main(argv):
    cat, dog = uaction_tables()
    for ua in [int(x, 0) for x in argv[1:]] or [1, 2, 0x14, 0x13, 0x1B, 0x185, 0x186, 0x259, 0x1E9]:
        print('UAction 0x%03X: cat %d, dog %d' % (ua, cat[ua], dog[ua]))


if __name__ == '__main__':
    main(sys.argv)
