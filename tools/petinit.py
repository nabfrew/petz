#!/usr/bin/env python3
"""A pet's initialisation: PetSprite::InitPetSprite 0x0054CF90 for a pet with no saved PetzInfo
(a new pet: LoadPetzInfo 0x0051BA00 -> InitNewPetSprite 0x0051B7B0, then the genome) or with one
(a loaded pet), every rand() draw in the original's order, and the live pet <-> PetzInfo mapping
(tools/petfile.py's dict) both ways.  faithful/petinit.js is the same, line for line.

    from petinit import NewPet
    np = NewPet('Dogz/Mutt', female_pct, host=True, fur=..., raw=False)
    pet = PetSprite(run, lnz, [], (0, 0), ..., brain=True, newpet=np)   # tools/petsprite.py
    np.finish(pet.brain)

    python tools/petinit.py --selftest     new pets -> PetzInfo -> .pet bytes -> PetzInfo -> pet

The draws (Unicorn, scratchpad emu_initpet.py: InitPetSprite on a CatSprite / DogSprite with
srand / rand / timeGetTime traced; docs/reverse-engineering/shell.md section 5.5):
  the PetSprite ctor (DLLNew)       PetzInternals::Init 0x0054CD80: +0xD1 = percentChance(5)  (1)
  InitPetSprite                     PetzInternals::Init again (0x0054CFC3)                     (1)
                                    InitScriptSprite 0x004575A0: the 150-entry ScriptRand table (150)
                                    GetHaulToPoint 0x0051D380 (vslot 0x944) -> +0x4908          (2)
                                    LoadLinezFileStuff 0x0051A940 (vslot 0x8E8): LnzInfo::Load
                                      with the seed +0x3E14 (a new pet / host) or the adopted
                                      PetzInfo+0x4C; Linez::ReallyLoadLinezFile 0x0044B0F0:
                                      seed 0 -> max(rand(), 1)                                  (1 / 0)
                                      LinezCache::SetupCache srand(seed + 1), _parseFile
                                      srand(seed) per file, then Randomize 0x0046BA90:
                                      srand(timeGetTime() / 17) (again for the kitten LNZ)
  -- the stream is now the clock's --
                                    ScriptSprite::LoadScripts 0x004584C0: the ScriptRand index (1)
                                    LoadPetzInfo (vslot 0x908): no adopted index ->
                                      InitNewPetSprite: rand2(1,3), rand2(30,50), rand2(80,100),
                                      the breed's vslot 0x448 (faithful/breedinit.js), InitTrickMemory
                                      (120 x rand2(0, n - 1): 96 draws for a cat, 120 for a dog),
                                      percentChance(female %), rand2(100000, 999999)
                                    CreateGenome 0x0053AE50 + Create{Sprite,Behavior}Attitudes
                                      (tools/personality.py make_personality; a breed whose adult
                                      LNZ has a raw_ file reloads it there: Randomize again)
                                    LoadPetBiorhythms (vslot 0x8E4, tools/petsensors.py)      (2..4)
  nothing else draws up to MoveAlpoToHere (GoalManager / EmotionManager / Stochastics ctors,
  StateMachine vslot 0x20, UpdateLinezFileStuff, LearnAboutSprite x2, InitDramaManager,
  ComputeMatchmakerID).

PORT: timeGetTime() is the run's clock, tick * 30 ms (the StateMachine's, tools/petbrain.py);
time(NULL) is tick * 30 // 1000 (the GoalManager's).  PORT: the drawer's LNZ is loaded before the seed
is known (faithful/hostchar.js loads it ahead): the coat variants come from the caller's seed, the
drawn seed is only kept in PetzInfo+0x4C.
"""
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import breedinit as BI  # noqa: E402
import personality as PE  # noqa: E402

PORT_EPOCH_MINUTES = 15000000   # PORT: difftime(time(NULL), 0) / 60 for a real clock (~1999)
N_TRICKS = 120                  # InitTrickMemory: 8 passes x 5 gestures x 3 (0x960 / 0x14)

_TABLE = None
_TRICKS = None


def breed_table():
    global _TABLE, _TRICKS
    if _TABLE is None:
        _TABLE = BI.load_table()
        _TRICKS = BI.load_tricks()
    return _TABLE


def trick_tables():
    breed_table()
    return _TRICKS


def time_get_time(run):
    """PORT: timeGetTime() = the run's clock in ms (tick * 30, as tools/petbrain.py's
    StateMachine clock)."""
    return getattr(getattr(run, 'session', None), 'uptime', 0) + run.tick * 30


def time_now(run):
    """PORT: time(NULL) = the run's clock in seconds plus, in a session, its start-up time (tools/oberon.py `now`), or a
    lone scene's (run.now, else 0);
    the GoalManager's clock too (tools/petbrain.py Brain.start)."""
    ses = getattr(run, 'session', None)
    return (getattr(run if ses is None else ses, 'now', 0) or 0) + run.tick * 30 // 1000


def randomize(run):
    """Randomize 0x0046BA90: srand(timeGetTime() / 17)."""
    run.rng.srand((time_get_time(run) // 17) & 0xFFFFFFFF)


def percent_chance(rng, n):
    """AlpoSprite::percentChance 0x00520D10 (vslot 0x2BC)."""
    return (rng.rand() >> 2) % 100 < n


def rand2(rng, lo, hi):
    """rand2 0x0046C0E0."""
    if hi - lo <= 0:
        return lo
    return lo + (rng.rand() >> 2) % (hi - lo + 1)


def c_rem(a, b):
    q = abs(a) // abs(b)
    q = q if (a >= 0) == (b > 0) else -q
    return a - b * q


# ------------------------------------------------------------------------------------------------
# PetzInfo

class PetzInfo:
    """The live PetzInfo (PetzInfo::PetzInfo 0x00553800, pet +0x4B74) as attributes named by
    offset (fNN, as tools/petbrain.py's stand-in); `tricks` = the 120 trick-memory rows at +0x50
    (4 dwords + the 10 at +0x10 each); `saved` = the parts the port does not model, kept as
    tools/petfile.py read them (the LNZ texts, colours, vet history, ancestry, texts ...)."""

    def __init__(self):
        self.f4 = 1                      # PetzInfoPOD ctor 1
        for off in range(0x8, 0x50, 4):
            setattr(self, 'f%X' % off, 0)
        self.tricks = [[0, 0, 0, 0, 0] for _ in range(N_TRICKS)]
        self.f5BBA0 = 0                  # female
        self.f5BBA1 = 0                  # neutered
        self.f5BBA2 = 0                  # dependent
        self.f5BB8C = 0                  # the offspring's zygote Genome (pregnant), tools/breeding.py
        self.f5BB90 = None               # the offspring's AncestryInfo (petfile dict)
        self.f5BB94 = 0                  # conceived, time_t
        self.f5BB98 = 0                  # the offspring is female
        self.f5BB9C = None               # the offspring's LnzInfo (petfile dict)
        self.f5BC00 = None               # the carried baby's PetzInfo (XTSmartPtr +0x5BBF4): its
        #                                  adopted entry (tools/born.py) or, as loaded, its dict
        self.lovers = []                 # +0x5BBCC records: [{'guid', 'time'}] (AmILoyalToSomeoneElse)
        self.f5BBBC = 0
        self.f5BBC0 = 0
        self.f5BBC4 = 0
        self.f5BBC8 = 0
        self.f5BBF0 = 0                  # compute_matchmaker_id (vslot 0x584)
        self.f9BC = 0
        self.vet = {'records': [], 'biorhythms': []}     # +0x5BB78 VeterinaryHistory (petfile dict)
        self.saved = None


def init_new_pet_sprite(rng, pi, breed, dog, female_pct, force, trick_plus=None):
    """PetSprite::InitNewPetSprite 0x0051B7B0 (vslot 0x988, from LoadPetzInfo).  force: the
    working Linez's ([Force To Female], [Force To Male]) (LNZ +0x3234 / +0x3238, read through
    PetzInfo+0x4648 / +0x464C).  trick_plus(): GetRandomNewTrickForThisGesture's percentChance
    branch (None: not taken; see trick_memory)."""
    pi.f8 = rand2(rng, 1, 3)
    pi.fC, pi.f10, pi.f14, pi.f18 = 10, 10, 1, 10
    pi.f1C = rand2(rng, 30, 50)
    pi.f28 = rand2(rng, 80, 100)
    pi.f20 = pi.f24 = 0x65
    run_new_pet_ops(breed_table()[breed]['newPet']['ops'] if breed in breed_table() else [], rng, pi)
    trick_memory(rng, pi, dog, trick_plus)               # vslot 0x888
    pi.f2C = 0
    # +0x30 / +0x34 / +0x3C = time(NULL), +0x38 / +0x40 / +0x44 / +0x48 = 0, +4 = 0, +0x9C0 /
    # +0x9C1 = 0 (the caller passes time: init_new_pet_sprite's callers set them), then
    # VeterinaryHistory (+0x5BB78) and AssociationMatrix (+0x5BB7C) are new, +0x5BB94 = 0
    pi.f4 = 0
    pi.f5BBA0 = 1 if percent_chance(rng, female_pct) else 0
    pi.f5BBA1 = 0                                        # (after the breed's 0x448: Bunny / Pig's 1 is lost) [ORIG-BUG OB-10]
    if not pi.f5BBA2:
        if force[0]:
            pi.f5BBA0 = 1
        if force[1]:
            pi.f5BBA0 = 0
    pi.f5BBBC = rand2(rng, 100000, 999999)
    pi.f5BBC0 = pi.f5BBC4 = 0
    pi.f5BBC8 = 0
    pi.f5BBF0 = 0


def run_new_pet_ops(ops, rng, pi):
    """The breed DLL's vslot 0x448 (tools/breedinit.py's op list) on PetzInfo `pi`."""
    env = {}
    for op in ops:
        k = op[0]
        if k == 'pc':
            env[op[1]] = percent_chance(rng, op[2])
        elif k == 'if':
            run_new_pet_ops(op[2] if env[op[1]] else op[3], rng, pi)
        elif k == 'rand2':
            setattr(pi, 'f%X' % op[1], rand2(rng, op[2], op[3]))
        elif k == 'set':
            setattr(pi, 'f%X' % op[1], op[2])
        else:
            raise ValueError(op)


def trick_memory(rng, pi, dog, plus=None):
    """PetSprite::InitTrickMemory 0x00517020: for 8 passes, gestures 0..4, 3 times:
    GetRandomNewTrickForThisGesture(g) 0x00517200 (vslot 0x894) -> row; +0x50 + 0x14k = row[0..3],
    +0x60 + 0x14k = 10.  The pick: a dog (GetAdjValue(1) == 1) uses the `dog` table, or `dogPlus`
    when plus() is true (g_ShlGlobals+0x274 != 0, not AmIHostChar, GetIsAdult, then
    percentChance(MapTraitToRange(5, 25, 75)), one draw per call); a cat the `cat` table; the row
    is rand2(0, n - 1).  plus None: the branch is not taken (a new pet is never adult here:
    PetzInfo::GetIsAdult reads the age biorhythm, which LoadPetBiorhythms sets later)."""
    t = trick_tables()
    k = 0
    for _ in range(8):
        for g in range(5):
            for _ in range(3):
                more = plus is not None and plus()             # 0x00517200..0x00517254: before the species is asked
                if dog:
                    rows = t[g]['dogPlus' if more else 'dog']
                else:
                    rows = t[g]['cat']
                row = rows[rand2(rng, 0, len(rows) - 1)]
                pi.tricks[k] = row[:4] + [10]
                k += 1


def compute_matchmaker_id(b):
    """PetSprite::ComputeMatchmakerID 0x004C80C0 (vslot 0x584) -> PetzInfo+0x5BBF0, from InitPetSprite only: +0x5BBBC
    % 1000000, + 1000000 for a dog, + 10000000 at breedable age, + 100000000 when AmILoyalToSomeoneElse(itself),
    + 1000000000 when fertile and not pregnant."""
    pi = b.petzinfo
    v = c_rem(pi.f5BBBC, 1000000) if pi.f5BBBC >= 1000000 else pi.f5BBBC
    v += 1000000 * (b.get_adj_value(1) == 1) + 10000000 * bool(b.get_is_at_breedable_age())
    v += 100000000 * bool(b.am_i_loyal_to_someone_else(b.sprite))
    if b.am_i_fertile_of(b.sprite) and not pi.f5BB8C:
        v += 1000000000
    return (v + 0x80000000) % 0x100000000 - 0x80000000


def lnz_fur(L):
    """The looks part's base balls of a Linez (tools/breedgenome.py looks): [Fur Color Areas]
    trait base balls, -1 = none; None without XFurInfo."""
    if L.fur is None:
        return None
    return [-1 if t['baseBall'] is None else t['baseBall'] for t in L.fur['traits']]


# ------------------------------------------------------------------------------------------------
# the hook object tools/petsprite.py's PetSprite calls

def library_draws(run, saved):
    """LnzInfo::Load 0x00543B30 of a pet with this PetzInfo (tools/petfile.py), before its LNZ is read: LnzInfo_BuildLibraryList
    0x005432E0 with more than one breed in its list (+0xD0C), and for a pregnant pet (+0x5BB8C) the offspring's, however long
    (0x00543B78: NULL for the pet's own library): DLLNew makes a PetSprite of each breed only to read its library: the ctor's
    draw (PetzInternals::Init).  PORT: a breed that is not installed is passed over (the original stops with error 0x46)."""
    own = (saved.get('lnz') or {}).get('clothing_list') or []
    q = saved.get('pregnancy')
    lists = [own if len(own) > 1 else [], q['lnz'].get('clothing_list') or [] if q else []]
    ob = getattr(run, 'session', None)
    ids = {d['id'] for d in ob.downloads.petz} if ob is not None else set()
    for cid, _ in lists[0] + lists[1]:
        if cid in ids:
            run.rng.rand()


class NewPet:
    """InitPetSprite's draws around the port's PetSprite construction.  breed: the breed key
    ('Dogz/Mutt'); female_pct: InitPetSprite's last argument (vslot 0x444: faithful/breedinit.js
    initPet.female; vslot 0x440 for a host: flag ? 100 : 0); host: +0x3E18 (AmIHostChar);
    lnz_seed: +0x3E14 (0: drawn); fur / raw: the looks part's base balls (False: the breed's,
    'lnz': the pet's own LNZ's, as for a host, whose area LNZ is its adult Linez) and whether a
    raw_ LNZ is reloaded there (tools/personality.py looks_draws); loaded: a saved PetzInfo (tools/
    petfile.py dict) for the loading path (no InitNewPetSprite, no genome); that of a Petz II file (tools/oldpets.py
    v2_petzinfo: 'v2') has no genome yet and is dressed as its LNZ says (LoadInfo+0x318 <= 0x4D3)."""

    def __init__(self, breed, female_pct, host=False, lnz_seed=0, fur=False, raw=None, loaded=None):
        self.breed = breed
        self.female_pct = female_pct
        self.host = host
        self.lnz_seed = lnz_seed
        self.fur = fur
        if raw is None:
            e = PE.breed_genome().get(breed)
            raw = bool(e and os.path.basename(e['looks']['lnz']).upper().startswith('RAW_'))
        self.raw = raw
        self.loaded = loaded
        self.petz2 = loaded is not None and loaded.get('v2') is not None
        self.pi = PetzInfo()
        self.f3ED9 = 0
        self.haul = None
        self.seed = None
        self.coat = None                    # the drawer's LNZ seed (coat_seed)
        self.li = None                      # the LoadInfo (SetLoadInfo 0x00521010: its GUID -> +0x39B8)
        self.cls = 0xFFFE                   # +0x3696, GetClassID: the breed's RCDATA 1003 id

    def first_seed(self, run):
        """LoadLinezFileStuff's: +0x3E14, or a loaded pet's PetzInfo+0x4C outside the Adoption Center (PORT: only a Petz II
        pet being fixed up can be made there).  [ORIG-BUG OB-459]: 0x0051A96D, the pet not found among the adopted: +0x3E14 too."""
        if self.loaded is None or self.unfound() or self.petz2 and getattr(run, 'session', None) is not None and run.session.shl.f274 == 0:
            return self.lnz_seed
        return self.loaded['pod']['f4c']

    def coat_seed(self, run):
        """The LNZ seed the drawer is built with, before the draws it comes from are made: the saved
        PetzInfo+0x4C, else +0x3E14 (PetSprite::LoadLinezFileStuff 0x0051A940), else (0) the rand()
        of after_script_sprite, found on a copy of the stream (no draw)."""
        seed = self.first_seed(run)
        if seed == 0:
            import scriptvm as VM
            from render_ballz import MsvcRand
            r = MsvcRand(PE.rng_state(run.rng))
            for _ in range(2 + VM.SCRIPT_RAND_N + 2):   # PetzInternals::Init x2, InitScriptSprite, GetHaulToPoint
                r.rand()
            seed = max(r.rand(), 1)
        self.coat = seed
        return seed

    # PetSprite ctor + InitPetSprite up to InitScriptSprite
    def before_script_sprite(self, pet):
        rng = pet.run.rng
        self.f3ED9 = 1 if percent_chance(rng, 5) else 0     # the ctor's PetzInternals::Init
        self.f3ED9 = 1 if percent_chance(rng, 5) else 0     # InitPetSprite's (0x0054CFC3)

    # InitScriptSprite done: GetHaulToPoint, LoadLinezFileStuff
    def after_script_sprite(self, pet):
        run = pet.run
        rng = run.rng
        L, T, R, B = run.playpen
        x = c_rem(rng.rand() >> 2, R - L - 100) + L + 50      # GetHaulToPoint 0x0051D380
        y = c_rem(rng.rand() >> 2, B - T - 100) + T + 50
        self.haul = (x, y)
        if self.loaded is not None:
            library_draws(run, self.loaded)
        seed = self.first_seed(run)
        if seed == 0:
            seed = max(rng.rand(), 1)                          # ReallyLoadLinezFile 0x0044B19E
        assert seed == self.coat, (seed, self.coat)
        self.seed = seed
        randomize(run)                                         # LinezCache::SetupCache -> Randomize
        import clothes
        if self.loaded is None or self.petz2:                  # Clothing::Clothing 0x00404FA0 (its LNZ's)
            clothes.dress_lnz(pet)
        else:                                                  # LnzInfo::LoadClothes 0x00543C80
            clothes.dress_saved(pet, self.loaded['lnz']['clothing_specs'])  # (each CLZ: Randomize on the same clock)

    # LoadScripts done: LoadPetzInfo
    def after_load_scripts(self, pet):
        run = pet.run
        plus = None
        if self.loaded is not None:
            petzinfo_from_saved(self.pi, self.loaded)
            if not self.unfound():
                return
            pi = self.pi                                       # [ORIG-BUG OB-459]: as a new pet, on the PetzInfo it has
            pi.vet, pi.f5BB94 = {'records': [], 'biorhythms': []}, 0
            if run.session.shl.f274 != 0:
                plus = self.no_attitudes(run.rng)
        pi = self.pi
        L = pet.xb.L
        init_new_pet_sprite(run.rng, pi, self.breed, pet.species != 1, self.female_pct,
                            (L.forceToFemale, L.forceToMale), plus)
        now = time_now(run)
        pi.f30 = pi.f34 = pi.f3C = now
        pi.f38 = pi.f40 = pi.f44 = pi.f48 = 0
        pi.f4C = self.seed                                     # LoadPetzInfo: Linez::GetRandSeed

    def unfound(self):
        """A Petz II pet being fixed up whose LoadInfo has an id below 100: AlpoSprite::FixSessionID 0x00521190 has given the
        sprite another, so GetMyAdoptedPetIndex 0x0051B3B0 (its +0x3698 among the adopted pets' ids) is -1."""
        return self.petz2 and self.li is not None and self.li['session_id'] < 100

    def no_attitudes(self, rng):
        """GetRandomNewTrickForThisGesture's test in a playscene for such a pet: PetzInfo::GetIsAdult 0x00556C80 (a draw from 12
        to 29), and for an adult the attitudes, which it has not: the original crashes (0x004CD918).  PORT: no, from then on."""
        from petsensors import JUVENILE_SCALE, ftol
        age = self.loaded['pod']['biorhythms'][8]
        dead = [age >= 30]

        def plus():
            if not dead[0] and age >= 12:
                dead[0] = not (rng.rand() >> 2) % 100 < ftol((age - 12) * JUVENILE_SCALE)
            return False
        return plus

    # Brain.__init__'s init_personality (tools/personality.py hands over)
    def init_personality(self, b, breed):
        """CreateGenome + the attitudes on the scene stream (a new pet), or the saved ones."""
        if self.loaded is not None:
            if self.petz2:
                b.personality = self.new_personality(b, breed)
            else:
                b.personality = personality_from_saved(self.loaded)
            # the nine XBrain values as StreamIn left them (LoadPetBiorhythms re-rolls some)
            b.PORT_SAVED_BIO = dict(enumerate(self.loaded['pod']['biorhythms']))
            # out before in this session: the very same PetzInfo (Sprite_Case::LoadPetz 0x0055EC8B), so the same XBrains;
            # InitBrain 0x00430F60 leaves their +8, +0x24 and +0x28
            b.PORT_SAVED_BRAINS = self.loaded.get('brains')
            b.PORT_MINUTES_SINCE_SAVE = (time_now(b.pet.run) - self.loaded['pod']['time_saved']) / 60.0
            if self.unfound():                               # +0x48 and +4 are 0
                b.PORT_MINUTES_SINCE_SAVE = PORT_EPOCH_MINUTES
            elif self.loaded['pod']['flag_04']:                # PetzInfo+4, LoadAdoptedPets' on a new day: rolled again (0x0051ADFC)
                b.PORT_MINUTES_SINCE_SAVE = PORT_EPOCH_MINUTES
            return
        b.personality = self.new_personality(b, breed)
        b.PORT_SAVED_BIO = {}                                  # nothing streamed in: the ctor's values
        # LoadPetBiorhythms' "saved less than 30 minutes ago" test: difftime(time(NULL), +0x48 = 0)
        # / 60, decades with the real clock (PORT: the port's clock starts at 0)
        b.PORT_MINUTES_SINCE_SAVE = PORT_EPOCH_MINUTES

    def new_personality(self, b, breed):
        """Genome::Genome, PetSprite::CreateGenome 0x0053AE50 and the two lots of attitudes."""
        run = b.pet.run
        fur = self.fur
        if fur is False:
            fur = PE.breed_fur(breed)
        elif fur == 'lnz':
            fur = lnz_fur(b.pet.xb.L)
        # GetIsDogz or GetIsCatz (0x0053BD4F), else no looks part: the Bunny and the Pig have none
        own = b.pet.is_catz or b.pet.is_dogz
        return PE.make_personality(breed, b.adj_species == 1, None, fur if own else None, rng=run.rng,
                                   reseed=(lambda: randomize(run)) if self.raw and own else None,
                                   looks=self.looks_linez(run, breed) if own else None)

    def looks_linez(self, run, breed):
        """The looks part's (class id, seed, adult Linez) for a session's pet of a breed
        (LoadAdultSexLinez with the pet's LNZ seed: tools/genetics.py); None outside a session
        or for a pet of its own LNZ (PORT: its looks chromosome stays Allele())."""
        ob = getattr(run, 'session', None)
        if ob is None or self.fur is not False:
            return None
        import genetics as G
        rel = G.breed_looks_lnz(breed)
        d = next((x for x in ob.downloads.petz if x['module'] == breed), None)
        if rel is None or d is None:
            return None
        return d['id'], self.seed, G.lib().load(rel, self.seed)

    def finish(self, b):
        """After the PetSprite (and its Brain) exist: the fields InitPetSprite set on the pet."""
        b.f3ED9 = self.f3ED9
        b.f4908 = self.haul
        pi = self.pi
        now = time_now(b.pet.run)
        if self.petz2:                                          # (LoadAV2Pet makes no CommentInfo)
            pi.saved = dict(pi.saved, comment={'text': b'', 'i0c': now}, lnz=dict(pi.saved['lnz'], u5a75c=self.seed))
        if self.loaded is None:
            pi.comment_time = now                               # CommentInfo::CommentInfo 0x00532BE0, +0xC
        pi.f5BBC4 = pi.f5BBC0 = now                             # InitPetSprite 0x0054DD7A / 0x0054DD89: loaded or not
        b.petzinfo = pi
        b.newpet = self
        pi.f5BBF0 = compute_matchmaker_id(b)                    # 0x0054DDBE


# ------------------------------------------------------------------------------------------------
# live pet <-> PetzInfo (tools/petfile.py's dict)

POD_ATTR = {'flag_04': 'f4', 'f08': 'f8', 'f0c': 'fC', 'f10': 'f10', 'f14': 'f14', 'f18': 'f18',
            'neglect_limit': 'f1C', 'f24': 'f24', 'runaway_limit': 'f28', 'flag_2c': 'f2C',
            'time_30': 'f30', 'time_34': 'f34', 'time_38': 'f38', 'time_3c': 'f3C',
            'time_40': 'f40', 'time_44': 'f44', 'time_saved': 'f48', 'f4c': 'f4C'}


def _allele_out(a, dv=False):
    d = {'value': a.value, 'spread': a.spread, 'bool': 1 if a.kind else 0, 'weight': a.weight,
         'b10': a.b10, 'b11': a.b11}
    if dv:
        d['offset'] = a.offset
        d['rate'] = a.rate
    return d


def _allele_in(d, dv=False):
    if dv:
        a = PE.DataValue(d['value'], d['spread'], bool(d['bool']), d['weight'], d['b10'], d['b11'])
        a.offset, a.rate = d['offset'], d['rate']
        return a
    return PE.Allele(d['value'], d['spread'], d['weight'], d['b10'], d['b11'], bool(d['bool']))


def ident_hash(ident):
    """PORT: 16 bytes in place of UuidCreate's, and for a sprite ident with no GUID: four FNV-1a 32-bit hashes (salt 0..3)."""
    out = b''
    for salt in range(4):
        h = 0x811C9DC5
        for c in bytes([salt]) + ident.encode('utf-8'):
            h = ((h ^ c) * 0x01000193) & 0xFFFFFFFF
        out += struct.pack('<I', h)
    return out


def ident_key(ident):
    """PORT: the AssociationMatrix sprite key -> (GUID, class word).  The port's idents
    (tools/personality.py sprite_ident) are 'G|C' stand-ins: G '0' = no GUID, C an int ('-1' =
    0xFFFF); 'X:<32 hex>|C' round-trips a loaded GUID; anything else is hashed (class 0xFFFE)."""
    g, _, c = ident.rpartition('|')
    try:
        cls = int(c) & 0xFFFF
    except ValueError:
        return ident_hash(ident), 0xFFFE
    if g == '0':
        return b'\0' * 16, cls
    if g.startswith('X:') and len(g) == 34:
        return bytes.fromhex(g[2:]), cls
    return ident_hash(ident), 0xFFFE


def pet_ident(guid, cls):
    """The AssociationMatrix sprite key of a pet with that GUID (+0x39B8) and class word (+0x3696)."""
    return key_ident(bytes(guid), cls & 0xFFFF)


def key_ident(guid, cls):
    if guid == b'\0' * 16:
        return '0|%d' % (-1 if cls == 0xFFFF else cls)
    return 'X:%s|%d' % (guid.hex(), cls)


def matrix_out(m):
    return {'sprite_keys': [{'indices': list(ix), 'guid': ident_key(k)[0], 'class': ident_key(k)[1]}
                            for k, ix in m.sprite_keys],
            'goal_keys': [{'indices': list(ix), 'goal': w & 0xFFFF} for w, ix in m.goal_keys],
            'values': list(m.values), 'timestamps': list(m.stamps),
            'affinities': list(getattr(m, 'affinities', []))}


def matrix_in(d):
    m = PE.AssociationMatrix()
    m.sprite_keys = [[key_ident(k['guid'], k['class']), list(k['indices'])] for k in d['sprite_keys']]
    m.goal_keys = [[k['goal'], list(k['indices'])] for k in d['goal_keys']]
    m.values = list(d['values'])
    m.stamps = list(d['timestamps'])
    m.affinities = list(d['affinities'])
    return m


def personality_from_saved(p):
    g = PE.Genome()
    g.a = [[_allele_in(x) for x in c] for c in p['genome']['a']]
    g.b = [[_allele_in(x) for x in c] for c in p['genome']['b']]
    sd = [_allele_in(x, True) for x in p['sprite_attitudes']]
    gd = [_allele_in(x, True) for x in p['goal_attitudes']]
    pers = PE.Personality(g, sd, gd, 0, True)
    pers.matrix = matrix_in(p['associations'])
    return pers


def petzinfo_from_saved(pi, p):
    """PetzInfo::StreamIn's fields into the live PetzInfo."""
    pod = p['pod']
    for k, a in POD_ATTR.items():
        setattr(pi, a, pod[k])
    pi.f20 = pod.get('f20', 0)                           # (not in the file: the ctor's 0; a Petz II file has it)
    blk = pod['block_50']
    pi.tricks = [list(struct.unpack_from('<5i', blk, 20 * k)) for k in range(N_TRICKS)]
    pi.f9BC = pod['u9bc']
    pi.f5BBA0, pi.f5BBA1, pi.f5BBA2 = p['female'], p['neutered'], p['dependent']
    pi.f5BBBC, pi.f5BBC0, pi.f5BBC4, pi.f5BBC8 = p['i5bbbc'], p['time_5bbc0'], p['time_5bbc4'], p['b5bbc8']
    pi.f5BBF0 = p['i5bbf0']
    pi.lovers = [{'guid': g, 'time': t} for g, t, _x in p['records_5bbcc']]   # REC24: GUID, +0x10 time_t
    q = p['pregnancy']
    if q is not None:
        z = PE.Genome()
        z.a = [[_allele_in(x) for x in c] for c in q['genome']['a']]
        z.b = [[_allele_in(x) for x in c] for c in q['genome']['b']]
        pi.f5BB8C, pi.f5BB9C, pi.f5BB90 = z, q['lnz'], q['ancestry']
        pi.f5BB94, pi.f5BB98 = q['conceived'], q['offspring_female']
        pi.loaded_zygote = z
    pi.f5BC00 = p.get('dependent_pet')
    pi.vet = vet_copy(p['vet'])
    pi.saved = p


def vet_copy(v):
    return {'records': [dict(r, times=list(r['times']), values=list(r['values'])) for r in v['records']],
            'biorhythms': [dict(x, values=list(x['values'])) for x in v['biorhythms']]}


VET_KEEPS = 0x1E          # VeterinaryInfo+4
MAX_BIORHYTHM_CHECKS = 10


def vet_record(b, code, value, n):
    """VeterinaryHistory::Record 0x0056A970 (code a FourCC, as the C literal reads) on pet `b`'s
    PetzInfo+0x5BB78: the tag's VeterinaryInfo (made when there is none) gets time(NULL) and the value,
    the oldest of 0x1E going first; nothing within `n` seconds of the tag's last one."""
    vet = getattr(b.petzinfo, 'vet', None)
    if vet is None:                                      # a test's stand-in
        return
    now = b.time_now()
    tag = code.encode('latin1')[::-1]
    r = next((x for x in vet['records'] if x['tag'] == tag), None)
    if r is None:
        r = {'tag': tag, 'u4': VET_KEEPS, 'times': [], 'values': []}
        vet['records'].append(r)
    elif r['times'] and now - r['times'][-1] <= n:
        return
    if len(r['values']) == r['u4']:
        del r['values'][:1]
        del r['times'][:1]
    r['values'].append(value)
    r['times'].append(now)


def record_biorhythms(b, now, localtime):
    """VeterinaryHistory::RecordBiorhythms 0x0056AB20: once a day (localtime's tm_yday differs from the
    last one's) the 9 biorhythms, the last 10 kept."""
    v = b.petzinfo.vet['biorhythms']
    if v and localtime(v[-1]['time']).tm_yday == localtime(now).tm_yday:
        return
    if len(v) == MAX_BIORHYTHM_CHECKS:
        del v[0]
    v.append({'values': [x.val for x in b.bio], 'time': now})


def dependent_out(pi, sv):
    """PetzInfo::StreamOut's 'r' block: the carried baby's PetzInfo (+0x5BC00) as it is now: its
    live pet's (tools/born.py links the adopted entry), its entry's, or the dict as loaded."""
    dep = getattr(pi, 'f5BC00', None)
    if dep is None:
        return None
    if isinstance(dep, dict) and 'petzinfo' in dep:
        b = dep.get('brain')
        if b is not None and not getattr(b, 'freed', False):
            import petmodule
            p = petmodule.petzinfo_of(None, b)
            if dep['petzinfo'] is not None:              # (+0x9C0 as its last SavePetzInfo left it)
                p['pod'] = dict(p['pod'], colors=dep['petzinfo']['pod']['colors'])
            return p
        return dep['petzinfo']
    return dep


def pregnancy_out(pi, sv):
    """PetzInfo::StreamOut's pregnancy block from the live fields: None when +0x5BB8C is 0; the
    saved block when the zygote is the one loaded; else (a conception in this session,
    tools/breeding.py mate) the zygote, the LnzInfo (PORT: the mother's own LNZ texts with
    LnzInfo::Mate's +0x5A75C), the offspring's AncestryInfo, the time and the sex."""
    z = getattr(pi, 'f5BB8C', 0)
    if not z:
        return None
    q = sv.get('pregnancy')
    if q is not None and z is getattr(pi, 'loaded_zygote', None):
        return dict(q, conceived=pi.f5BB94, offspring_female=pi.f5BB98)
    lnz = pi.f5BB9C if isinstance(pi.f5BB9C, dict) and 'linez_1e274' in pi.f5BB9C else \
        dict(sv['lnz'], u5a75c=(pi.f5BB9C or {}).get('u5a75c', 0))
    return {'genome': {'a': [[_allele_out(x) for x in c] for c in z.a],
                       'b': [[_allele_out(x) for x in c] for c in z.b]},
            'lnz': lnz, 'ancestry': pi.f5BB90, 'conceived': pi.f5BB94,
            'offspring_female': pi.f5BB98}


def default_saved(b):
    """The parts of a PetzInfo the port does not model, as a new pet has them (the LNZ
    texts: own_texts; PORT: no saved colours, an empty vet history / texts)."""
    import breeding
    pi = getattr(b, 'petzinfo', None)                    # (None: the newborn's, tools/born.py)
    return {'thumb_ptr': 0,
            'lnz': {'linez_1e274': b'', 'linez_3c4e8': b'', 'u5a75c': getattr(pi, 'f4C', 0),
                    'clothing_specs': b'\0' * 0xD04, 'clothing_list': []},
            'colors': {'b0': 0, 'b1': 0, 'u4': 0, 'bytes_008': b'\0' * 0x200,
                       'words_208': [0] * 0xF, 'words_244': [0] * 0x200},
            'vet': {'records': [], 'biorhythms': []},
            'pregnancy': None,
            'ancestry': breeding.new_ancestry(b),
            'text': b'', 'comment': {'text': b'', 'i0c': getattr(pi, 'comment_time', 0)}, 'comments': [], 'dependent_pet': None,
            'records_5bbcc': [], 'records_5bbd8': [], 'records_5bbe4': []}


def own_texts(pd):
    """LnzInfo::StreamOut 0x005439C0 of a pet made from its breed's LNZ: the two Linez as loaded (Linez::StreamOut 0x0044A100: a purebred's
    file has its own LNZ too).  'own': not in the file; the pet of this session still comes from the breed's file (tools/
    genetics.py pet_lnz), whose text it is."""
    if getattr(pd, 'own_lnz', None) is None:
        import xsex
        pd.load_growth()
        pd.own_lnz = {'linez_1e274': xsex.stream_out(xsex.from_lnz(pd.adult)).encode('latin-1'),
                      'linez_3c4e8': xsex.stream_out(xsex.from_lnz(pd.child)).encode('latin-1'), 'own': True}
    return pd.own_lnz


def to_petzinfo(b):
    """The live pet `b` (a Brain whose PetSprite was made with a NewPet) -> tools/petfile.py's
    PetzInfo dict, as PetzInfo::StreamOut 0x00556DA0 writes it (SavePetzInfo 0x0051C7D0 sets
    +0x48 = time(NULL) first: the caller does)."""
    pi = b.petzinfo
    sv = pi.saved if pi.saved is not None else default_saved(b)
    pod = {'magic': sv['pod']['magic'] if 'pod' in sv else b'p.f.magicpetzIII\x00'}
    for k, a in POD_ATTR.items():
        pod[k] = getattr(pi, a)
    pod['block_50'] = b''.join(struct.pack('<5i', *r) for r in pi.tricks)
    pod['biorhythms'] = [x.val for x in b.bio]
    pod['u9bc'] = pi.f9BC
    pod['colors'] = sv['pod']['colors'] if 'pod' in sv else sv['colors']
    pers = b.personality
    g = pers.genome
    lnz = sv['lnz']
    pd = getattr(getattr(b, 'pet', None), 'drawer', None)      # (a _Stub has no pet)
    if pd is not None and not lnz['linez_1e274']:
        lnz = dict(lnz, **own_texts(pd))
    cl = getattr(pd.L, 'clothing', None) if pd is not None else None
    if cl is not None:                                         # Clothing::SaveClothingSpec 0x00405780
        import clothes
        lnz = dict(lnz, clothing_specs=clothes.encode_specs(clothes.save_clothing_spec(cl)))
    return {'pod': pod, 'thumb_ptr': 0, 'lnz': lnz,
            'female': pi.f5BBA0, 'neutered': pi.f5BBA1, 'dependent': pi.f5BBA2,
            'vet': vet_copy(pi.vet),
            'genome': {'a': [[_allele_out(x) for x in c] for c in g.a],
                       'b': [[_allele_out(x) for x in c] for c in g.b]},
            'pregnancy': pregnancy_out(pi, sv),
            'sprite_attitudes': [_allele_out(x, True) for x in pers.sprite_desc],
            'goal_attitudes': [_allele_out(x, True) for x in pers.goal_desc],
            'associations': matrix_out(pers.matrix),
            'i5bbf0': pi.f5BBF0, 'ancestry': sv['ancestry'], 'text': sv['text'],
            'comment': sv['comment'], 'comments': sv['comments'], 'dependent_pet': dependent_out(pi, sv),
            'i5bbbc': pi.f5BBBC, 'time_5bbc0': pi.f5BBC0, 'time_5bbc4': pi.f5BBC4,
            'b5bbc8': pi.f5BBC8,
            'records_5bbcc': sv['records_5bbcc'], 'records_5bbd8': sv['records_5bbd8'],
            'records_5bbe4': sv['records_5bbe4'],
            **({'brains': [(x.prev, x.next, x.phase) for x in b.bio]} if all(hasattr(x, 'phase') for x in b.bio) else {})}     # (not in the file)


# ------------------------------------------------------------------------------------------------
# self-test: no scene; the hook driven by hand on a stub pet

class _Rng:
    def __init__(self, s):
        self.s = s & 0xFFFFFFFF

    def srand(self, s):
        self.s = s & 0xFFFFFFFF

    def rand(self):
        self.s = (self.s * 214013 + 2531011) & 0xFFFFFFFF
        return (self.s >> 16) & 0x7FFF


def emu_reference(breed='Catz/Calico', female=75, dog=False):
    """InitNewPetSprite from srand(72621) (the emulation's clock 1234567 / 17) after the
    LoadScripts draw -> the PetzInfo fields the Unicorn run printed (with vslot 0x448 stubbed:
    the Calico / Mutt overrides are empty).  Calico 75 %: +8 3, +0x1C 40, +0x28 83, female 1,
    +0x5BBBC 101208; Mutt host (100 %): the same but +0x5BBBC 103456."""
    rng = _Rng(72621)
    rng.rand()                                  # LoadScripts
    pi = PetzInfo()
    init_new_pet_sprite(rng, pi, breed, dog, female, (0, 0))
    return pi


class _Bio:
    def __init__(self, v):
        self.val = v


class _Stub:
    """A live pet's PetzInfo-facing parts without a scene: petzinfo, bio (9 XBrains' values),
    personality."""

    def __init__(self, petzinfo, bio, personality):
        self.petzinfo, self.bio, self.personality = petzinfo, [_Bio(v) for v in bio], personality


def new_stub(seed, breed, female, dog):
    """A new pet's PetzInfo and personality from srand(seed) (InitNewPetSprite + the genome),
    a few associations, biorhythms 0..8 -> _Stub."""
    rng = _Rng(seed)
    pi = PetzInfo()
    init_new_pet_sprite(rng, pi, breed, dog, female, (0, 0))
    pi.f30 = pi.f34 = pi.f3C = 1000 + seed
    pi.f4C = seed
    pers = PE.make_personality(breed, dog, None, rng=rng)
    for k, (ident, word, amt) in enumerate((('0|100', 0x4E30, 7), ('0|toy:Ball', 0x4E31, -12),
                                             ('pet:1|pet', 0x4E30, 3), ('0|-1', 0x4E20, 1))):
        pers.matrix.reinforce(ident, word, amt, 2000 + k)
    return _Stub(pi, [10 * i + seed % 7 for i in range(9)], pers)


def stub_from_saved(p):
    """The loading path's PetzInfo-facing parts from a saved PetzInfo dict -> _Stub."""
    pi = PetzInfo()
    petzinfo_from_saved(pi, p)
    return _Stub(pi, p['pod']['biorhythms'], personality_from_saved(p))


def mapping_cases(n=6):
    """(name, PetzInfo dict) of new pets mapped to PetzInfo (tools/petfile.py --fixtures)."""
    out = []
    for k, (breed, fem, dog) in enumerate((('Catz/Calico', 75, False), ('Dogz/Mutt', 50, True),
                                          ('Catz/Alley_Cat', 50, False), ('Dogz/Poodle', 50, True),
                                          ('Catz/Bunny', 50, False), ('Dogz/Pig', 50, True))[:n]):
        out.append(('%s seed %d' % (breed, k + 1), to_petzinfo(new_stub(k + 1, breed, fem, dog))))
    if n >= 6:
        out.append(pregnant_case())
        out.extend(newborn_cases())
    return out


def pregnant_case():
    """A Calico mother pregnant by a Calico father (tools/breeding.py: the zygote, the offspring's
    ancestry), for the pregnancy block's round trip."""
    import breeding as BR
    mother = new_stub(7, 'Catz/Calico', 100, False)
    father = new_stub(8, 'Catz/Calico', 0, False)
    pi = mother.petzinfo
    pi.f5BB8C = BR.make_zygote(PE.MsvcRand(9), father.personality.genome, mother.personality.genome)
    pi.f5BB98 = 1
    pi.f5BB94 = 1000000
    pi.f5BB9C = {'u5a75c': 77}
    sv = default_saved(mother)
    pi.f5BB90 = BR.offspring_ancestry(sv['ancestry'], sv['ancestry'], 1, False)
    return 'pregnant Calico seed 7', to_petzinfo(mother)


def newborn_cases():
    """A newborn (+0x5BBA2 = 1, age 0: tools/born.py DeliverOffspring) and its mother carrying it
    (+0x5BC00, the stream's 'r' block), for the dependent's round trip."""
    kid = new_stub(10, 'Catz/Calico', 100, False)
    kid.petzinfo.f5BBA2 = 1
    kid.bio[8].val = 0
    mother = new_stub(9, 'Catz/Calico', 100, False)
    mother.petzinfo.f5BC00 = to_petzinfo(kid)
    return [('newborn Calico seed 10', to_petzinfo(kid)), ('mother of a newborn seed 9', to_petzinfo(mother))]


def mapping_selftest():
    """live -> PetzInfo -> .pet bytes -> PetzInfo -> live -> PetzInfo == as_loaded(first)."""
    import petfile as PF
    ok = True
    for name, p in mapping_cases():
        li = {'session_id': 3000, 'name': b'Test'.ljust(256, b'\0'), 'breed': b'x'.ljust(256, b'\0'),
              'path': b''.ljust(260, b'\0'), 'pad306': b'\0\0', 'dll_index': 0, 'id_30c': 0,
              'load_type': 0, 'flags': 0, 'version': PF.VERSION3, 'loadinfo_checksum': 0,
              'petzinfo_checksum': 0, 'guid': b'\0' * 16}
        pet = PF.seal({'loadinfo': li, 'petzinfo': p, 'magic': PF.MAGIC15F, 'thumbs': [], 'trailing': b''})
        data = PF.write_pet(pet)
        back = PF.read_pet(data)
        again = to_petzinfo(stub_from_saved(back['petzinfo']))
        want = PF.as_loaded(p)
        good = PF.as_loaded(again) == want and PF.write_pet(dict(back, petzinfo=again)) == data
        print('mapping %-24s %s' % (name, 'OK' if good else 'MISMATCH'))
        ok &= good
    return ok


def selftest():
    for breed, fem, dog, want in (('Catz/Calico', 75, False, (3, 40, 83, 1, 101208)),
                                  ('Dogz/Mutt', 100, True, (3, 40, 83, 1, 103456))):
        pi = emu_reference(breed, fem, dog)
        got = (pi.f8, pi.f1C, pi.f28, pi.f5BBA0, pi.f5BBBC)
        print('%s: %r %s' % (breed, got, 'OK' if got == want else 'MISMATCH (emu %r)' % (want,)))
        if got != want:
            return False
    return True


def main(argv):
    if '--selftest' in argv:
        return 0 if selftest() and mapping_selftest() else 1
    print(__doc__)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
