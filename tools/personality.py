#!/usr/bin/env python3
"""The pet's genome and personality: Allele / DataValue, the Genome a new pet is given, the
SpriteDescriptor / GoalDescriptor attitudes built from it, and the Personality readers the brain
calls (docs/reverse-engineering/notes/emotions.md; docs/reverse-engineering/brain.md 3.3).

Model (all transcribed from the disassembly of Petz 4.exe and the breed DLLs):

  Allele (0x14 bytes, vtable 0x0059DA24): +4 value (-1 = don't care; a bit set for the bool kind),
    +8 spread, +0xC weight, +0x10 byte (2 = inverted weight), +0x11 byte (Combine: no value),
    +0x12 bool kind.
  DataValue (0x20 bytes, vtable 0x0059DA3C) = Allele + +0x14 offset, +0x18 centering rate 60,
    +0x1C last update.  Update 0x0053A290 drifts the offset toward 0; nothing ever sets an offset
    on a pet (Increment/DecrementTraitValue3 are CharacterSprite no-ops), so Center = value here.
  Genome (Genome::Genome 0x00538570): two sets (+0 and +0xC) of three chromosomes: 0 sprite
    (41 alleles), 1 behaviour (22), 2 looks (25).
  PetSprite::ConstructGenome 0x0053AEA0 (vslot 0x480) fills the sprite and behaviour chromosomes
    with rand() draws, then its looks part (0x0053BD4F) draws for missing fur base balls; a breed
    DLL overrides the slot, calls the base and changes a few genes (all 22 as data:
    faithful/breedgenome.js, generated and checked under Unicorn by tools/breedgenome.py).
  Genome::CreateSpriteAttitudes 0x00538E80 / CreateBehaviorAttitudes 0x00538F20: entry i =
    Allele::Combine(A[i], B[i]) 0x00539DF0 (more draws), sprite entries first.  The pet keeps both
    descriptors (PetzInfo+0x5BB80 / +0x5BB84) and its .pet file stores them.
  AssociationMatrix (PetzInfo+0x5BB7C, ctor 0x004CE250): what the pet learned, values -100..100
    per (sprite key, goal class word); ReinforceAssociation 0x004CE710, GetAssociation 0x004CED90
    (sprite) / 0x004CEED0 (goal).  Fed by Personality::ReinforceAssociation 0x004CDB30 (from
    LearnByReinforcement 0x00518220: rewards, petting, discipline) and LearnAboutSprite 0x004CD730;
    relaxed by RelaxAssociations 0x004CDAC0.  No draws.

rand(): every draw goes through `rng.rand()` in the order the original makes it.  PORT: the
original builds the genome when the pet is adopted (after LNZ loading's Randomize reseed) and
reads it back from the .pet file afterwards; the port builds it when the Brain is made, on its
own MSVCRT stream seeded with the scene stream's state at that moment (the scene stream itself
is not drawn).

Run it for the self-test (python tools/personality.py [--emu] [--show BREED SEED]).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

MID_DATA_VALUE = 50          # Allele::cMidDataValueValue 0x0059D9E4
N_SPRITE, N_BEHAVIOR, N_LOOKS = 41, 22, 25
SPRITE_DESC_ADJ = 37         # SpriteDescriptor(sprite) 0x004CFF00 fills entries 0..36 only


def c_div(a, b):
    """C integer division (truncation toward zero)."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def draw100(rng):
    """(rand() >> 2) % 100: percentChance's and Combine's draw."""
    return (rng.rand() >> 2) % 100


def percent_chance(rng, n):
    """AlpoSprite::percentChance 0x00520D10 (vslot 0x2BC): (rand() >> 2) % 100 < n."""
    return draw100(rng) < n


def rand2(rng, lo, hi):
    """rand2 0x0046C0E0: hi <= lo -> lo without a draw; else lo + (rand() >> 2) % (hi - lo + 1)."""
    if hi - lo <= 0:
        return lo
    return lo + (rng.rand() >> 2) % (hi - lo + 1)


def pick_from4(rng, *a):
    """PickFrom4 0x0046BF80: a[(rand() >> 2) & 3]."""
    return a[(rng.rand() >> 2) & 3]


def pick_from6(rng, *a):
    """PickFrom6 0x0046C020: a[(rand() >> 2) % 6]."""
    return a[(rng.rand() >> 2) % 6]


class MsvcRand:
    """MSVCRT rand() (IAT 0x0059741C), a stream of its own for the genome (PORT, see above)."""

    def __init__(self, seed=1):
        self.s = seed & 0xFFFFFFFF
        self.draws = 0

    def rand(self):
        self.s = (self.s * 214013 + 2531011) & 0xFFFFFFFF
        self.draws += 1
        return (self.s >> 16) & 0x7FFF


def rng_state(rng):
    """The holdrand of a scene stream (render_ballz / goalmanager MsvcRand), without drawing."""
    s = getattr(rng, 's', None)
    if s is None:
        s = getattr(rng, 'seed', 1)
    return s & 0xFFFFFFFF


# ------------------------------------------------------------------------------------------------
# Allele / DataValue

class Allele:
    """Allele (vtable 0x0059DA24).  Allele() 0x00539B90 = (-1, 0, 100, 1, 0, numeric)."""

    def __init__(self, value=-1, spread=0, weight=100, b10=1, b11=0, kind=False):
        self.value, self.spread, self.weight = value, spread, weight
        self.b10, self.b11, self.kind = b10, b11, kind

    @classmethod
    def numeric(cls, value, spread, weight, b10, b11=0):
        """Allele(int value, int spread, int weight, u8 +0x10, u8 +0x11) 0x00539BE0 (numeric)."""
        return cls(value, spread, weight, b10, b11, False)

    @classmethod
    def boolean(cls, kind, weight, b10):
        """Allele(bool, int weight, u8 +0x10) 0x00539C20: value -1, spread 0, +0x11 0, kind."""
        return cls(-1, 0, weight, b10, 0, bool(kind))

    def copy(self):
        """Allele(Allele const &) 0x00539C60 (the bool kind leaves +8 unset: 0 here)."""
        a = self.__class__.__new__(self.__class__)
        a.__dict__.update(self.__dict__)
        if self.kind:
            a.spread = 0
        return a

    def assign(self, o):
        """Allele::operator= 0x00539D40: everything but +8 for the bool kind."""
        self.kind, self.value = o.kind, o.value
        if not o.kind:
            self.spread = o.spread
        self.weight, self.b10, self.b11 = o.weight, o.b10, o.b11

    def center(self):
        """Allele::Center 0x005388D0 (vslot 4): the value."""
        return self.value

    def dont_care(self):
        """Allele::DontCare 0x00539CB0: value == -1."""
        return self.value == -1

    def add_state(self, n):
        """Allele::AddState 0x00539CD0: -1 becomes 0, then |= 1 << n."""
        if self.value == -1:
            self.value = 0
        self.value |= 1 << n

    def has_state(self, n):
        """Allele::HasState 0x00539CF0: -1 -> true, else the bit."""
        return self.value == -1 or bool(self.value & (1 << n))

    def pick_state(self):
        """Allele::PickState 0x00539D20: -1 -> -1; else the index of the lowest set bit (no draw).
        A value of 0 loops forever in the original (never reached from a built genome)."""
        v = self.value
        if v == -1:
            return -1
        if v == 0:
            raise RuntimeError('Allele::PickState on 0: the original loops forever')
        n = 0
        while not (v >> n) & 1:
            n += 1
        return n

    def adjusted_weight(self, x):
        """Allele::GetAdjustedWeight 0x0053A040: w = +0xC; 0 -> 0; t = w * x / 100 (C division);
        +0x10 == 2 -> w - t, else t."""
        w = self.weight
        if w == 0:
            return 0
        t = c_div(w * x, 100)
        return w - t if self.b10 == 2 else t

    def __repr__(self):
        k = 'b' if self.kind else ''
        return '%s(%s%d,%d,w%d,%d,%d)' % (type(self).__name__[0], k, self.value, self.spread,
                                         self.weight, self.b10, self.b11)


def _gf_datavalue():
    import goalfilters as GF
    return GF.DataValue


class _DVBase:
    pass


try:                                     # goalfilters' DataValue (overlap / center) as the base
    _DVBase = _gf_datavalue()            # noqa: F811
except Exception:                        # pragma: no cover (stand-alone use)
    pass


class DataValue(_DVBase, Allele):
    """DataValue (vtable 0x0059DA3C).  DataValue() 0x0053A130 = (-1, 0, w100, 1, 0, numeric);
    DataValue(int, int) 0x0053A190; DataValue(bool) 0x0053A1D0.  +0x14 offset (always 0 on a
    pet: Update 0x0053A290 is then a no-op), +0x18 rate 60.  Overlap 0x0053A330 and Center
    0x0053A020 are goalfilters.DataValue's."""

    def __init__(self, value=-1, spread=0, kind=False, weight=100, b10=1, b11=0):
        Allele.__init__(self, value, spread, weight, b10, b11, kind)
        self.offset = 0
        self.rate = 0x3C

    def center(self):
        """DataValue::Center 0x0053A020: Update (no-op) + offset + value."""
        return self.offset + self.value

    def overlap(self, other):
        """DataValue::Overlap 0x0053A330 (Update on this first: a no-op): 50 when either value
        is -1; bool kind: 100 if the values share a bit else 0; else max(0, 100 - |center(this)
        - center(other)| * 100 / (other.spread + this.spread + 1))."""
        if self.value == -1 or other.value == -1:
            return 50
        if self.kind:
            return 100 if (other.value & self.value) else 0
        d = abs(self.center() - other.center()) * 100
        r = 100 - c_div(d, other.spread + self.spread + 1)
        return r if r >= 0 else 0

    @classmethod
    def from_bool(cls, b):
        return cls(-1, 0, bool(b))


def combine(rng, a, b):
    """Allele::Combine(a, b) 0x00539DF0 -> DataValue (kind a.kind, +0x11 0, offset 0, rate 60).
    Draws d() = (rand() >> 2) % 100.
      bool kind: a.value -1 -> b.value; b.value -1 -> a.value; else a.value | b.value (no draw;
        the spread is left unset: 0 here).
      numeric: a.value -1 -> b.Center(), b.spread; b.value -1 -> a.Center(), a.spread;
        a.+0x11 -> -1, 0; else ca, cb = a.Center(), b.Center(); d() < 50 -> (d() < 50 ? ca : cb);
        else d() < 25 -> rand2(min(ca, cb), max(ca, cb)), else (ca + cb) / 2; spread =
        (a.spread + b.spread) / 2.
      Then always: weight = (a.w + b.w) / 2; +0x10 = d() < 50 ? a.+0x10 : b.+0x10."""
    r = DataValue(kind=a.kind)
    if a.kind:
        if a.value == -1:
            r.value = b.value
        elif b.value == -1:
            r.value = a.value
        else:
            r.value = a.value | b.value
    elif a.value == -1:
        r.value, r.spread = b.center(), b.spread
    elif b.value == -1:
        r.value, r.spread = a.center(), a.spread
    elif a.b11:
        r.value, r.spread = -1, 0
    else:
        ca, cb = a.center(), b.center()
        if draw100(rng) < 50:
            r.value = ca if draw100(rng) < 50 else cb
        elif draw100(rng) < 25:
            r.value = rand2(rng, ca, cb) if cb >= ca else rand2(rng, cb, ca)
        else:
            r.value = c_div(ca + cb, 2)
        r.spread = c_div(a.spread + b.spread, 2)
    r.weight = c_div(a.weight + b.weight, 2)
    r.b10 = a.b10 if draw100(rng) < 50 else b.b10
    r.b11 = 0
    return r


# ------------------------------------------------------------------------------------------------
# Genome

class Genome:
    """Genome::Genome 0x00538570: a = set +0, b = set +0xC; each [sprite, behaviour, looks].
    SpriteChromosome 0x0053A5A0: alleles 0..7 and 37..39 Allele(bool true, 100, 1) (value -1),
    the rest Allele(); Behavior / LooksChromosome: Allele()."""

    def __init__(self):
        self.a = [self._sprite(), [Allele() for _ in range(N_BEHAVIOR)], [Allele() for _ in range(N_LOOKS)]]
        self.b = [self._sprite(), [Allele() for _ in range(N_BEHAVIOR)], [Allele() for _ in range(N_LOOKS)]]

    @staticmethod
    def _sprite():
        s = [Allele() for _ in range(N_SPRITE)]
        for i in list(range(8)) + [37, 38, 39]:
            s[i] = Allele.boolean(True, 100, 1)
        return s

    def set_both(self, chrom, i, allele):
        """A[i] = B[i] = allele (Allele::operator= into each set)."""
        self.a[chrom][i].assign(allele)
        self.b[chrom][i].assign(allele)

    def create_sprite_attitudes(self, rng):
        """Genome::CreateSpriteAttitudes 0x00538E80 -> SpriteDescriptor(A0, B0) 0x004CFD00:
        41 entries, Combine(A0[i], B0[i]) (MapToPhenotype 0x00539960) for i = 0..40."""
        return [combine(rng, self.a[0][i], self.b[0][i]) for i in range(N_SPRITE)]

    def create_behavior_attitudes(self, rng):
        """Genome::CreateBehaviorAttitudes 0x00538F20 -> GoalDescriptor(A1, B1) 0x004D0300."""
        return [combine(rng, self.a[1][i], self.b[1][i]) for i in range(N_BEHAVIOR)]


def ez_level(rng, level):
    """The value switch of EZSetGeneGoalTrait / EZSetGeneSpriteTrait (jump tables 0x0051E38C /
    0x0051E4BC): 0 -> 0; 1 -> rand2(0,20); 2 -> rand2(30,70); 3 -> rand2(80,100); 4 -> 50;
    5 -> 100; 6 -> rand2(0,100); else 0."""
    if level == 1:
        return rand2(rng, 0, 20)
    if level == 2:
        return rand2(rng, 30, 70)
    if level == 3:
        return rand2(rng, 80, 100)
    if level == 4:
        return 50
    if level == 5:
        return 100
    if level == 6:
        return rand2(rng, 0, 100)
    return 0


def ez_set(rng, g, chrom, i, level):
    """PetSprite::EZSetGeneGoalTrait 0x0051E280 (vslot 0x96C, chrom 1, +0x10 = 0) /
    EZSetGeneSpriteTrait 0x0051E3B0 (vslot 0x970, chrom 0, +0x10 = 1): v = ez_level(level);
    A[i] = Allele(v, rand2(0,50), 100, b10, 0); B[i] = Allele(v, rand2(0,50), 100, b10, 0)."""
    v = ez_level(rng, level)
    b10 = 0 if chrom == 1 else 1
    g.a[chrom][i].assign(Allele.numeric(v, rand2(rng, 0, 50), 100, b10, 0))
    g.b[chrom][i].assign(Allele.numeric(v, rand2(rng, 0, 50), 100, b10, 0))


def ezg(rng, g, i, level):
    ez_set(rng, g, 1, i, level)


def ezs(rng, g, i, level):
    ez_set(rng, g, 0, i, level)


def construct_genome(rng, g, dog, fur=None, reseed=None, looks=None):
    """PetSprite::ConstructGenome 0x0053AEA0 (vslot 0x480); dog = GetAdjValue(1) (vslot 0x18C,
    no draw).  pc = percentChance.  fur: the looks part's base balls (looks_draws).  looks:
    (class id, the Linez's seed, the adult Linez) -> the looks chromosome built
    (tools/genetics.py build_looks), else only looks_draws' draws."""
    cat = not dog
    pc = lambda n: percent_chance(rng, n)                     # noqa: E731
    # sprite alleles 8, 9, 10, 12, 14, 21, 22: (50, 0, w0, 1, 0) in both sets
    for i in (8, 9, 10, 12, 14, 21, 22):
        g.set_both(0, i, Allele.numeric(50, 0, 0, 1, 0))
    ezs(rng, g, 0xB, 5)
    ezs(rng, g, 0xD, 5)
    ezs(rng, g, 0xF, 0 if pc(50) else 5)
    ezs(rng, g, 0x10, 0)
    ezs(rng, g, 0x11, 6)
    # sprite allele 18: per set, spread rand2(0,25) then value percentChance(90) ? 0 : 100
    for s in (g.a, g.b):
        sp = rand2(rng, 0, 25)
        v = 0 if pc(90) else 100
        s[0][18].assign(Allele.numeric(v, sp, 100, 0, 0))
    # sprite allele 19
    if pc(90):
        for s in (g.a, g.b):
            v = rand2(rng, 50, 100) if dog else rand2(rng, 0, 25)
            s[0][19].assign(Allele.numeric(v, rand2(rng, 0, 25), 100, 1, 0))
    else:
        for s in (g.a, g.b):
            v = rand2(rng, 0, 25) if dog else rand2(rng, 75, 100)
            s[0][19].assign(Allele.numeric(v, rand2(rng, 0, 25), 100, 1, 0))
    # sprite allele 20
    if pc(90):
        for s in (g.a, g.b):
            v = rand2(rng, 50, 100) if dog else 0
            s[0][20].assign(Allele.numeric(v, rand2(rng, 0, 25), 100, 1, 0))
    else:
        for s in (g.a, g.b):
            v = rand2(rng, 0, 25) if dog else 0
            s[0][20].assign(Allele.numeric(v, rand2(rng, 0, 25), 100, 1, 0))
    ezs(rng, g, 0x17, 5)
    ezs(rng, g, 0x18, 3 if cat else 1)
    ezs(rng, g, 0x19, 5)
    ezs(rng, g, 0x1A, 5)
    ezs(rng, g, 0x1B, 3 if cat else 1)
    ezs(rng, g, 0x1D, 0)
    ezs(rng, g, 0x1C, 2)
    ezs(rng, g, 0x1E, 0)
    ezs(rng, g, 0x1F, 3 if cat else 1)
    ezs(rng, g, 0x20, 0 if pc(90 if cat else 20) else 5)
    ezs(rng, g, 0x21, 5)
    ezs(rng, g, 0x22, 5)
    ezs(rng, g, 0x23, 3 if pc(50) else 1)
    ezs(rng, g, 0x24, 5 if pc(95 if cat else 75) else 0)
    # the bool sprite alleles
    s = pick_from4(rng, 4, 5, 2, 3) if pc(95) else pick_from6(rng, 7, 9, 0, 1, 8, 11)
    a = Allele.boolean(True, 100, 1)
    a.value = 1 << s
    g.set_both(0, 6, a)
    cond = (pc(95) or pc(5)) if dog else pc(5)
    s = pick_from6(rng, 1, 1, 1, 1, 11, 7) if cond else pick_from6(rng, 0, 2, 2, 3, 7, 4)
    a = Allele.boolean(True, 100, 1)
    a.value = 1 << s
    g.set_both(0, 7, a)
    if pc(15):
        r = rand2(rng, 1, 7) if pc(50) else rand2(rng, 8, 24)
        v = 1 << r
    else:
        v = 1
    a = Allele.boolean(True, 100, 1)
    a.value = v
    g.set_both(0, 37, a)
    if pc(50):
        r = rand2(rng, 1, 6)
        if dog and r == 6:
            r = 0
        v = 1 << r
    else:
        v = 1
    a = Allele.boolean(True, 100, 1)
    a.value = v
    g.set_both(0, 38, a)
    a = Allele.boolean(True, 100, 1)
    a.value = 1
    g.set_both(0, 39, a)
    # sprite allele 40: (100, rand2(25,75), 100, 1, 0), a spread per set
    for st in (g.a, g.b):
        st[0][40].assign(Allele.numeric(100, rand2(rng, 25, 75), 100, 1, 0))
    # behaviour alleles 0..6: (50, 0, 100, 0, 0)
    for i in range(7):
        g.set_both(1, i, Allele.numeric(50, 0, 100, 0, 0))
    ezg(rng, g, 7, 3)
    ezg(rng, g, 8, 3)
    ezg(rng, g, 9, 1 if cat else 0)
    ezg(rng, g, 0xA, 2)
    ezg(rng, g, 0xB, 1)
    ezg(rng, g, 0xC, 1 if pc(15) else 0)
    ezg(rng, g, 0xD, 0)
    ezg(rng, g, 0xE, 2)
    ezg(rng, g, 0xF, 2)
    if dog:
        ezg(rng, g, 0x10, 5)
    else:
        ezg(rng, g, 0x10, 5 if pc(10) else 0)
    g.set_both(1, 17, Allele.numeric(1, 0, 100, 0, 0))
    ezg(rng, g, 0x12, 5)
    ezg(rng, g, 0x13, 0)
    ezg(rng, g, 0x14, 2)
    ezg(rng, g, 0x15, 4)
    if looks is None:
        looks_draws(rng, fur, reseed)
        return
    import genetics as G
    if reseed is not None:
        reseed()
    G.build_looks(g, looks[0], looks[1], looks[2], rng)


def looks_draws(rng, fur, reseed=None):
    """The looks part of ConstructGenome (0x0053BD4F; GetIsDogz / GetIsCatz, vslots 0x18 / 0x14,
    are true for a pet but a Bunny or a Pig: has_looks): Linez::Linez 0x00448530, LnzInfo::LoadAdultSexLinez 0x00543A80 (the
    breed's adult LNZ, or raw_<name> when it exists: tools/breedgenome.py breed_adult_lnz), then
    looks alleles 1, 2 (GetRandSeed 0x00448A10, the class id vslot 0x188), 3..10 (one Allele) and
    12..24 = Allele(XPhenotype::GetTraitValueFromLnz(T) 0x004512B0, 0, 100, 1, 0) in both sets for
    T = 0xC, 0xD, 0xE..0x12, 0x13, 0x14, 0x17, 0x18 (tools/genetics.py build_looks, when the
    Linez is at hand: construct_genome's `looks`).  Only the fur colour traits draw (case 2 of
    the switch, T = 0xE..0x12 -> XFurInfo (Linez +0x3214) trait k = T - 0xE): when trait k has no
    base ball (+4 + 8k < 0) the traits that have one are listed (0..4); a non-empty list and
    T < 0x12 -> list[(rand() >> 2) % n], one draw.  fur: the 5 base balls (-1 = none), None = no
    XFurInfo.  PORT: without the Linez (a pet outside a session) the looks alleles are not
    built; only the draws are made.  Loading a raw_ LNZ (Alley Cat, Poodle) ends in Randomize 0x0046BA90
    (srand(timeGetTime() / 17); ReallyLoadLinezFile 0x0044B0F0 -> LinezCache::SetupCache, with the
    pet's LNZ seed: no draw), before the fur traits: reseed() (tools/petinit.py; None: the
    genome's own stream is not reseeded)."""
    if reseed is not None:
        reseed()
    if fur is None:
        return
    have = [i for i in range(5) if fur[i] >= 0]
    for k in range(4):                                        # T = 0xE..0x11 (0x12 never draws)
        if fur[k] < 0 and have:
            have[(rng.rand() >> 2) % len(have)]


# -- the breed DLLs' overrides of vslot 0x480 ------------------------------------------------------

BREED_GENOME_JS = os.path.join(os.path.dirname(HERE), 'faithful', 'breedgenome.js')
_BREED_GENOME = None


def load_breed_genome(path=BREED_GENOME_JS):
    """faithful/breedgenome.js (generated by tools/breedgenome.py from the breed DLLs) -> {breed: {'va',
    'looks', 'ops'}}: the object literal is JSON once its hex numbers and trailing commas go."""
    import json
    import re
    with open(path, encoding='utf-8') as f:
        t = f.read()
    body = t[t.index('{', t.index('BREED_GENOME')):t.rindex('}') + 1]
    body = re.sub(r'\b0x([0-9A-Fa-f]+)', lambda m: str(int(m.group(1), 16)), body)
    body = re.sub(r',(\s*[\]}])', r'\1', body)
    return json.loads(body)


def breed_genome():
    global _BREED_GENOME
    if _BREED_GENOME is None:
        _BREED_GENOME = load_breed_genome()
    return _BREED_GENOME


def run_ops(rng, g, ops, env, dog, fur):
    """Interpret a breed override's ops (tools/breedgenome.py lists them; every draw is the
    original's, in its order)."""
    def ev(x):
        if isinstance(x, str):
            return env[x]
        if isinstance(x, list):                     # ['?', var, a, b]: neg al; sbb eax, eax; and
            return ev(x[2]) if env[x[1]] else ev(x[3])
        return x
    for op in ops:
        k = op[0]
        if k == 'base':
            construct_genome(rng, g, dog, fur, env.get('@reseed'), env.get('@looks'))
        elif k == 'ezg':
            ezg(rng, g, ev(op[1]), ev(op[2]))
        elif k == 'ezs':
            ezs(rng, g, ev(op[1]), ev(op[2]))
        elif k == 'pc':
            env[op[1]] = percent_chance(rng, ev(op[2]))
        elif k == 'rand2':
            env[op[1]] = rand2(rng, ev(op[2]), ev(op[3]))
        elif k == 'if':
            run_ops(rng, g, op[2] if env[op[1]] else op[3], env, dog, fur)
        elif k == 'let':
            env[op[1]] = ev(op[2])
        elif k == 'bool':
            env[op[1]] = Allele.boolean(bool(ev(op[2])), ev(op[3]), ev(op[4]))
        elif k == 'num':
            env[op[1]] = Allele.numeric(*[ev(x) for x in op[2:7]])
        elif k == 'copy':
            env[op[1]] = (g.a, g.b)[op[3]][op[2]][op[4]].copy()
        elif k == 'addstate':
            env[op[1]].add_state(ev(op[2]))
        elif k == 'assign':
            (g.a, g.b)[op[2]][op[1]][op[3]].assign(env[op[4]])
        else:
            raise ValueError('breed op %r' % (op,))


def breed_fur(breed):
    """The looks part's base balls for a breed key (None: unknown breed, no XFurInfo)."""
    e = breed_genome().get(breed)
    return e['looks']['fur'] if e else None


class _Counted:
    """A stream that counts its draws (the scene stream has no counter)."""

    def __init__(self, rng):
        self.rng = rng
        self.draws = 0

    def rand(self):
        self.draws += 1
        return self.rng.rand()


def has_looks(breed):
    """GetIsDogz / GetIsCatz (0x0053BD4F, 0x0053BD5A): both false for a Bunny and a Pig, whose looks alleles stay as
    Allele() made them (-1)."""
    import petinit
    e = petinit.breed_table().get(breed)
    return e is None or e['isCatz'] is None or e['isDogz'] is None or e['isCatz'] or e['isDogz']


def make_personality(breed, dog, seed, fur=False, rng=None, reseed=None, looks=None):
    """InitPetSprite's new-pet path: Genome, CreateGenome 0x0053AE50 (= vslot 0x480: the breed
    DLL's override, faithful/breedgenome.js), then PetzInfo+0x5BB80 = CreateSpriteAttitudes and
    +0x5BB84 = CreateBehaviorAttitudes, all on MsvcRand(seed), or on `rng` (the scene stream:
    tools/petinit.py) with reseed() the raw_ LNZ's Randomize (looks_draws).  fur: the looks part's
    base balls (default: the breed's adult LNZ's).  looks: construct_genome's.  An unknown breed
    (None) gets the base ConstructGenome."""
    rng = MsvcRand(seed) if rng is None else _Counted(rng)
    g = Genome()
    e = breed_genome().get(breed)
    if fur is False:
        fur = e['looks']['fur'] if e else None
    if not has_looks(breed):
        fur = reseed = looks = None
    if e is not None:
        run_ops(rng, g, e['ops'], {'@reseed': reseed, '@looks': looks}, dog, fur)
    else:
        construct_genome(rng, g, dog, fur, reseed, looks)
    sd = g.create_sprite_attitudes(rng)
    gd = g.create_behavior_attitudes(rng)
    return Personality(g, sd, gd, rng.draws, e is not None)


# ------------------------------------------------------------------------------------------------
# Personality

GOAL_WORD_NONE = 0x4E20        # GetAssociation / ReinforceAssociation's word for goal -1
N_EXE_GOALS = 109


def goal_class_word(goal, dll_goals=()):
    """The registered Goal's +0x28 word (Goal::Goal 0x004B8520's first argument, a short): each
    GoalXxx constructor passes 0x4E21 + its registry index for ids 0..77 and 0x4E22 + index for
    78..108 (0x4E6F is unused; read from the 109 constructors' pushes); a goal a DLL registers
    keeps its class word (RegisterGoal's (fourcc, class) key: goalmanager.reg_list).  -1 -> 0x4E20.
    PORT: an id outside the registry reads a NULL Goal's +0x28 in the original (a crash); 0."""
    if goal == -1:
        return GOAL_WORD_NONE
    if 0 <= goal < N_EXE_GOALS:
        return 0x4E21 + goal + (1 if goal >= 78 else 0)
    k = goal - N_EXE_GOALS
    if 0 <= k < len(dll_goals):
        return dll_goals[k][0][1]
    return 0


def clamp100(v):
    return -100 if v < -100 else (100 if v > 100 else v)


class AssociationMatrix:
    """AssociationMatrix (PetzInfo+0x5BB7C; ctor 0x004CE250).  Sprite keys +0xC / +0x10 (0x24 bytes:
    an IntVector of value indices +4 / +8, a SpriteIdentifier +0x10: GUID, class word +0x20), goal
    keys +0x18 / +0x1C (0x14 bytes: IntVector, word +0x10), values +0x24 / +0x28, timestamps +0x30.
    Keys here: the sprite identifier string (PersonalityMixin.sprite_ident) and the goal word; a
    key's list holds value indices, a value belongs to one sprite key and one goal key."""

    def __init__(self):
        self.sprite_keys = []       # [[ident, [value index, ...]], ...]
        self.goal_keys = []         # [[word, [value index, ...]], ...]
        self.values = []
        self.stamps = []

    @staticmethod
    def _find(keys, k):
        for e in keys:
            if e[0] == k:
                return e
        return None

    @staticmethod
    def _shared(se, ge):
        for i in se[1]:
            if i in ge[1]:
                return i
        return -1

    def reinforce(self, ident, word, amount, now):
        """AssociationMatrix::ReinforceAssociation(sp, word, amount) 0x004CE710: the sprite key
        (SpriteIdentifier::operator== 0x004D08B0) and the goal key, each appended when missing;
        their shared value += amount, clamped -100..100, stamped time(NULL); none shared -> a new
        value clamp(amount) (index = the value count, pushed on both keys' lists), stamped."""
        se = self._find(self.sprite_keys, ident)
        if se is None:
            se = [ident, []]
            self.sprite_keys.append(se)
        ge = self._find(self.goal_keys, word)
        if ge is None:
            ge = [word, []]
            self.goal_keys.append(ge)
        i = self._shared(se, ge)
        if i >= 0:
            self.values[i] = clamp100(self.values[i] + amount)
            self.stamps[i] = now
            return
        i = len(self.values)
        se[1].append(i)
        ge[1].append(i)
        self.values.append(clamp100(amount))
        self.stamps.append(now)

    def knows(self, ident):
        """Personality::DoIKnowOfSprite 0x004CD690's lookup: a sprite key with that identifier."""
        return self._find(self.sprite_keys, ident) is not None

    def delete_sprite_key(self, ident):
        """AssociationMatrix::DeleteSpriteKey(ident) 0x004CF360: the first sprite key equal to it;
        its values go to the NULL sprite's key (0, 0xFFFF), made when missing: for each value index
        v, gi = the first goal key that lists v; the first entry c of the NULL key whose goal is gi
        too -> its entry [gi] = entry [c] + v (index arithmetic: the two values were to be added)
        [ORIG-BUG OB-223]; none -> v appended.  Then the key is erased.  PORT: an entry [gi] past
        the NULL key's list is not written (heap memory in the original)."""
        k = self._find(self.sprite_keys, ident)
        if k is None:
            return
        null = self._find(self.sprite_keys, '0|-1')
        if null is None:
            null = ['0|-1', []]
            self.sprite_keys.append(null)

        def goal_of(v):
            return next((gi for gi, g in enumerate(self.goal_keys) if v in g[1]), -1)
        for v in list(k[1]):
            gi = goal_of(v)
            c = next((j for j, w in enumerate(null[1]) if goal_of(w) == gi), -1)
            if c < 0:
                null[1].append(v)
            elif 0 <= gi < len(null[1]):
                null[1][gi] = null[1][c] + v
        self.sprite_keys = [e for e in self.sprite_keys if e is not k]

    def sprite_association(self, ident):
        """AssociationMatrix::GetAssociation(sprite, &ts) 0x004CED90: the key's values' sum / count
        (C division); no key -> 0."""
        se = self._find(self.sprite_keys, ident)
        if se is None or not se[1]:
            return 0
        return c_div(sum(self.values[i] for i in se[1]), len(se[1]))

    def goal_association(self, ident, word):
        """AssociationMatrix::GetAssociation(GoalToken, &ts) 0x004CEED0: ident None (sp1 NULL or
        Empty) -> the goal key's values' sum / count (C division); else the value the sprite key and
        the goal key share; a missing key or none shared -> 0."""
        ge = self._find(self.goal_keys, word)
        if ident is None:
            if ge is None or not ge[1]:
                return 0
            return c_div(sum(self.values[i] for i in ge[1]), len(ge[1]))
        se = self._find(self.sprite_keys, ident)
        if se is None or ge is None:
            return 0
        i = self._shared(se, ge)
        return self.values[i] if i >= 0 else 0

    def relax(self):
        """Personality::RelaxAssociations 0x004CDAC0's loop: every negative value += 1."""
        self.values = [v + 1 if v < 0 else v for v in self.values]


class Personality:
    """Personality (pet +0x4BDC; +0x14 the pet; ctor 0x004CCEE0: +0 = time(NULL), +4 = the goal
    attitude 10's value + offset + 10, the relax interval in seconds (tools/petsensors.py)): the
    readers over PetzInfo+0x5BB80 (sprite attitudes), +0x5BB84 (goal attitudes) and +0x5BB7C (the
    AssociationMatrix, `matrix`)."""

    def __init__(self, genome, sprite_desc, goal_desc, draws=0, breed_ported=True):
        self.genome = genome
        self.sprite_desc = sprite_desc
        self.goal_desc = goal_desc
        self.draws = draws
        self.breed_ported = breed_ported
        self.matrix = AssociationMatrix()

    def get_behavioral_attitude(self, trait):
        """Personality::GetBehavioralAttitude 0x004CD900: a copy of GoalDescriptor[trait]
        (DataValue::operator= 0x0053A3E0)."""
        d = self.goal_desc[trait]
        r = DataValue()
        r.assign(d)
        r.offset = d.offset
        return r

    def get_sprite_attitude(self, n):
        """Personality::GetSpriteAttitude 0x004CD990: a copy of SpriteDescriptor[n]."""
        d = self.sprite_desc[n]
        r = DataValue()
        r.assign(d)
        r.offset = d.offset
        return r

    def similarity(self, other):
        """BehaviorDescriptor::Similarity(other) 0x004CFA80 on the pet's SpriteDescriptor: over
        the entries with weight != 0 and neither side DontCare: o = this[i].Overlap(other[i]),
        aw = this[i].GetAdjustedWeight(o); sum += aw * o, wsum += aw.  sum / wsum when an entry
        counted and wsum > 0, else 50."""
        return similarity(self.sprite_desc, other)

    def reinforcement_strength(self, small):
        """The amount Personality::ReinforceAssociation 0x004CDB30 gives each sprite (and the
        uncalled CalcReinforcementStrength 0x004CDA10): small (b2) -> 1; else a copy of goal
        attitude 10, Update, (value + offset) / 25 + 1 (C division)."""
        if small:
            return 1
        return c_div(self.goal_desc[10].center(), 25) + 1

    def relax_interval(self):
        """Personality +4 (ctor 0x004CCEE0): goal attitude 10's value + offset + 10."""
        return self.goal_desc[10].center() + 10


def similarity(this, other):
    """BehaviorDescriptor::Similarity 0x004CFA80 (see Personality.similarity)."""
    s = ws = n = 0
    for i in range(len(this)):
        t = this[i]
        if t.weight == 0 or t.value == -1 or other[i].value == -1:
            continue
        o = t.overlap(other[i])
        aw = t.adjusted_weight(o)
        s += aw * o
        ws += aw
        n += 1
    if n > 0 and ws > 0:
        return c_div(s, ws)
    return MID_DATA_VALUE


def sprite_descriptor(adj):
    """SpriteDescriptor(XTSmartPtr) 0x004CFF00: 41 default DataValues; for i = 0..36 with a =
    sp->GetAdjValue(i) (vslot 0x18C): i < 8: DataValue(bool true) with AddState(a) unless a == -1;
    else DataValue(a, 0) unless a == -1 (then DataValue()).  `adj(i)` gives the adj values."""
    out = [DataValue() for _ in range(N_SPRITE)]
    for i in range(SPRITE_DESC_ADJ):
        a = adj(i)
        if i < 8:
            d = DataValue(-1, 0, True)
            if a != -1:
                d.add_state(a)
        elif a != -1:
            d = DataValue(a, 0)
        else:
            d = DataValue()
        out[i] = d
    return out


# ------------------------------------------------------------------------------------------------
# The Brain's readers (petbrain merges these over the stand-ins)

class PersonalityMixin:
    """The pet functions over its Personality.  `self.personality` is set by init_personality."""

    def init_personality(self, breed, seed):
        """The pet's genome and attitudes.  A pet made through tools/petinit.py (pet.newpet):
        InitPetSprite's, on the scene stream (a new pet) or the saved ones (a loaded pet).
        PORT: otherwise a new pet's (make_personality) on MsvcRand(seed)."""
        np = getattr(getattr(self, 'pet', None), 'newpet', None)
        if np is not None:
            np.init_personality(self, breed)
            return
        self.personality = make_personality(breed, self.adj_species == 1, seed)

    def get_behavioral_attitude(self, sp, trait):
        """vslot 0x2F0 GetPersonality, then Personality::GetBehavioralAttitude 0x004CD900.
        PORT: another pet's (none in a lone-pet scene) is DataValue(50, 0)."""
        if sp is self.sprite:
            return self.personality.get_behavioral_attitude(trait)
        return DataValue(MID_DATA_VALUE, 0)

    def genome_behavior_attitude(self, trait):
        """The GoalDescriptor entry MatchAttitude(dv, int) 0x004CE060 copies."""
        return self.personality.get_behavioral_attitude(trait)

    def trait_center(self, sp, trait):
        """GetBehavioralAttitude(trait), Update, value + offset (GetTraitValue2 0x00531BB0)."""
        return self.get_behavioral_attitude(sp, trait).center()

    def get_trait_value2(self, sp, trait):
        """CharacterSprite::GetTraitValue2 0x00531BB0 (vslot 0x418)."""
        return self.trait_center(sp, trait)

    def get_trait_value(self, trait):
        """The pet's own trait (locomote's GetTraitValue2(this, trait))."""
        return self.trait_center(self.sprite, trait)

    def map_trait_to_range(self, trait, a, b):
        """CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414): v = Center() of the pet's
        attitude `trait`; b > a: a + ftol((b - a) * (v * 0.01)); else b + ftol((a - b) *
        (1 - v * 0.01))."""
        v = self.trait_center(self.sprite, trait)
        if b > a:
            return int(float(b - a) * (v * 0.01)) + a
        return int(float(a - b) * (1.0 - v * 0.01)) + b

    def get_sprite_attitude(self, n):
        """Personality::GetSpriteAttitude 0x004CD990."""
        return self.personality.get_sprite_attitude(n)

    def pick_sprite_attitude_state(self, n):
        """GetSpriteAttitude(n) 0x004CD990 + Allele::PickState 0x00539D20 (no draw)."""
        return self.personality.sprite_desc[n].pick_state()

    def sprite_attitude_state(self, n):
        """locomote's name for it (StateLocomote's gait 0x25, StatePerformLocomote's 0x26)."""
        return self.personality.sprite_desc[n].pick_state()

    def sprite_descriptor_of(self, sp):
        """SpriteDescriptor(sp) 0x004CFF00 over sp's adj values."""
        return sprite_descriptor(lambda i: self.get_adj_value_of(sp, i))

    def sprite_ident(self, sp):
        """The AssociationMatrix key of sp (a SpriteIdentifier): GUID = sp +0x39B8 for a pet (vslot
        0x270), else zero; class = vslot 0x188 GetClassID (tools/classids.py: a toy's LoadInfo id,
        shared by every copy); NULL (GM.NULL) -> (0, 0xFFFF); g_EmptySprite (None) and a PointSprite are
        Sprite_Utils: 0xD3 (0x00566F90).  PORT: a test pet without a LoadInfo its id
        with class 'pet'; a sprite not in classids.py its own id.  All props, fires, windows, waves .. of
        all areas have one class (0xD1), and so one key: scene_class_id."""
        import classids
        import goalmanager as GM
        if sp is GM.NULL:
            return '0|-1'
        if sp is None or sp is GM.EMPTY_SPRITE:
            return '0|%d' % classids.UTIL_ID
        if isinstance(sp, str):
            return '0|100' if sp == 'cursor' else '0|' + sp
        run = getattr(getattr(self, 'pet', None), 'run', None)
        case = getattr(getattr(run, 'case', None), 's', None)
        if case is not None and sp is case:
            return '0|201'
        if isinstance(sp, dict):
            sid = str(sp.get('id', '?'))
            if sp.get('pet') is not None or self.is_this_a_pet(sp):
                np = getattr(sp.get('pet'), 'newpet', None)
                if getattr(np, 'li', None) is not None:
                    import petinit
                    return petinit.pet_ident(np.li['guid'], np.cls)
                return sid + '|pet'
            if sp.get('mouse'):
                return '0|%d' % classids.MOUSE_ID
            name = sid.split(':')[1] if sid.startswith('toy:') else sp.get('toy')
            cls = classids.class_id(name)
            if cls is None:
                cls = classids.class_id(sp.get('toy'))
            if cls is None and (sid in getattr(run, 'props', ()) or sid in classids.OWN) and not sid.startswith('toy:'):
                cls = classids.scene_class_id(sid, getattr(run, 'name', None))        # an area's own sprite
            return '0|' + sid if cls is None else '0|%d' % cls
        if getattr(sp, 'name', None) is not None:
            return '0|%d' % classids.UTIL_ID                    # a PointSprite
        return '0|?'

    def matrix_reinforce(self, sp, word, amount):
        """AssociationMatrix::ReinforceAssociation 0x004CE710 on the pet's matrix (time(NULL) =
        time_now)."""
        now = self.time_now() if hasattr(self, 'time_now') else 0
        self.personality.matrix.reinforce(self.sprite_ident(sp), word, amount, now)

    def goal_word(self, goal):
        """The registered goal's +0x28 word (goal_class_word)."""
        run = getattr(getattr(self, 'pet', None), 'run', None)
        import goalmanager as GM
        return goal_class_word(goal, GM.reg_list(run, 'dll_goals'))

    def reinforce_association(self, tok, b1, b2):
        """Personality::ReinforceAssociation(GoalToken, b1, b2) 0x004CDB30: a copy of the token;
        sp1 and sp2 each NULLed when Empty or of the pet's own session id (+0x3698: the pet
        itself); word = goal -1 ? 0x4E20 : the goal's +0x28; for sp1 then sp2 (NULL included: the
        (0, 0xFFFF) key) the matrix's ReinforceAssociation(sp, word, s), s = b2 ? 1 : goal
        attitude 10 / 25 + 1, negated when !b1.  No draws."""
        import goalmanager as GM
        word = self.goal_word(tok.goal)
        for sp in (tok.sp1, tok.sp2):
            if sp is None or sp is GM.EMPTY_SPRITE or sp is self.sprite:
                sp = GM.NULL
            s = self.personality.reinforcement_strength(b2)
            self.matrix_reinforce(sp, word, s if b1 else -s)

    def learn_new_pet_sprites(self):
        """InitPetSprite 0x0054CF90 (0x0054DB55 / 0x0054DC09 / 0x0054DCE2): for itself, the cursor
        and g_Case_ptr, DoIKnowOfSprite false -> Personality::LearnAboutSprite 0x004CD730 ->
        ReinforceAssociation(sp, 0x4E20, 0).  A new pet's matrix is empty, so all three keys are
        added (the case only when the run has one: LearnAboutSprite skips NULL)."""
        run = getattr(getattr(self, 'pet', None), 'run', None)
        case = getattr(getattr(run, 'case', None), 's', None)
        for sp in (self.sprite, self.cursor_sprite, case):
            if sp is None or self.personality.matrix.knows(self.sprite_ident(sp)):
                continue
            self.matrix_reinforce(sp, GOAL_WORD_NONE, 0)
        if getattr(getattr(run, 'session', None), 'pets_know_toys', False):
            self.know_all_toys()

    def know_all_toys(self):
        """PORT (test setup, no original): a pet that has lived with every toy: the key of each class of
        tools/classids.py that it lacks, as LearnAboutSprite adds it (a session fixture's
        `knows_toys`: its adopted pets have no .pet file whose matrix could say so)."""
        import classids
        now = self.time_now() if hasattr(self, 'time_now') else 0
        m = self.personality.matrix
        for i in [*classids.LOAD_INFO.values(), *classids.ENGINE.values(), classids.MOUSE_ID]:
            if not m.knows('0|%d' % i):
                m.reinforce('0|%d' % i, GOAL_WORD_NONE, 0, now)

    def do_i_know_of_sprite(self, sp):
        """Personality::DoIKnowOfSprite 0x004CD690: NULL -> false; else a sprite key of the pet's
        matrix with sp's identifier (a pet by GUID, anything else by class id): g_EmptySprite is known once
        a point is, the same class."""
        import goalmanager as GM
        return sp is not GM.NULL and self.personality.matrix.knows(self.sprite_ident(sp))

    def know_run_toys(self):
        """PORT (test setup, no original): the pet has met every toy of the run and its other pets
        (LearnAboutSprite), so that a test's goal on one of them is not turned down."""
        run = self.pet.run
        for sp in list(run.toys) + [q for q in run.area if self.is_this_a_pet(q)]:
            if sp is not self.sprite and not self.do_i_know_of_sprite(sp):
                self.matrix_reinforce(sp, GOAL_WORD_NONE, 0)

    def forget_about_sprite(self, sp):
        """Personality::ForgetAboutSprite 0x004CD050: DeleteSpriteKey (NULL -> nothing)."""
        import goalmanager as GM
        if sp is not GM.NULL:
            self.personality.matrix.delete_sprite_key(self.sprite_ident(sp))

    def sprite_association(self, sp):
        """AssociationMatrix::GetAssociation(sprite) 0x004CED90."""
        return self.personality.matrix.sprite_association(self.sprite_ident(sp))

    def goal_association(self, tok):
        """AssociationMatrix::GetAssociation(GoalToken) 0x004CEED0."""
        import goalmanager as GM
        sp = tok.sp1
        ident = None if sp is None or sp is GM.EMPTY_SPRITE or sp is GM.NULL else self.sprite_ident(sp)
        return self.personality.matrix.goal_association(ident, self.goal_word(tok.goal))

    def attitude_towards_sprite(self, sp):
        """Personality::GetAttitudeTowardsSprite 0x004CD140 (time(NULL) read by 0x004CD110):
        g_EmptySprite / NULL -> 50 (no clamp); a pet (vslot 0x270) -> 50 + association; else
        Similarity(pet sprite attitudes, SpriteDescriptor(sp)) + association; clamped 0..100."""
        import goalmanager as GM
        if sp is None or sp is GM.EMPTY_SPRITE or sp is GM.NULL:
            return MID_DATA_VALUE
        if self.is_this_a_pet(sp):
            a = MID_DATA_VALUE
        else:
            a = self.personality.similarity(self.sprite_descriptor_of(sp))
        a += self.sprite_association(sp)
        return max(0, min(100, a))

    def get_favorite_sprite(self, kind):
        """Personality::GetFavoriteSprite(type) 0x004CD3E0: each sprite key of the matrix in turn; its class
        word names the first sprite of g_Oberon+0x4C 0x00643B0C (every sprite added to the game, in the order
        it was added) whose GetClassID (vslot 0x188) it is; not a pet, adj 0 == kind, adj 2 neither 5 nor 3:
        its GetAttitudeTowardsSprite; the first highest one above 0, else None.  No draws.
        """
        first = {}
        for sp in self.alpo_list():
            first.setdefault(self.sprite_ident(sp).split('|')[1], sp)
        best, top = None, 0
        for ident, _ in self.personality.matrix.sprite_keys:
            sp = first.get(ident.split('|')[1])
            if sp is None or self.is_this_a_pet(sp) or self.get_adj_value_of(sp, 0) != kind \
                    or self.get_adj_value_of(sp, 2) in (5, 3):
                continue
            a = self.attitude_towards_sprite(sp)
            if a > top:
                best, top = sp, a
        return best

    def alpo_list(self):
        """g_Oberon+0x4C.  PORT: what the areas and the Cribs hold, by the port's stamps (SceneRun.stamp)."""
        import spritesearch as SS
        run = self.pet.run
        ses = getattr(run, 'session', None)
        lst = []
        for r in ([ses.crib_run] + ses.runs() if ses is not None else [run]):
            SS.get_host_list(SS.area_host(r), lst, SS.Match(), SS.F_ALL, r)
            lst += r.crib
        return sorted((q for q in lst if isinstance(q, dict)), key=lambda q: q.get('alpo_n', 0))

    def sprite_attitude_value(self, sp):
        """MatchAttitude(dv, sprite) 0x004CE0E0's attitude toward a sprite: the same sum as
        GetAttitudeTowardsSprite, a pet's association included (0x004CE13B goes on to 0x004CE1DA)."""
        return self.attitude_towards_sprite(sp)

    def attitude_towards_goal(self, tok):
        """Personality::GetAttitudeTowardsGoal 0x004CD290 / 0x004CD2C0: Similarity(the pet's
        GoalDescriptor, a local GoalDescriptor of 22 default DataValues) -- every entry of the
        local one is DontCare, so this is always 50 and ignores the goal -- plus
        AssociationMatrix::GetAssociation(goal) 0x004CEED0, clamped 0..100."""
        a = similarity(self.personality.goal_desc, [DataValue() for _ in range(N_BEHAVIOR)])
        return max(0, min(100, a + self.goal_association(tok)))

    def _relationship(self, sp, flag=False):
        """PetSprite::GetSpriteRelationship 0x00512030 (vslot 0x74C)(sp, &rel, flag): +4 known =
        DoIKnowOfSprite(sp) 0x004CD690; known and (no g_ShlGlobals or its +0x2B == 0): +0 =
        GetAttitudeTowardsSprite(sp), +8/+0xC = a pet's affinity (AssociationMatrix::GetAffinity
        0x004CEA60: (1, 0) for a GUID not in its table, the case of a new pet) or (1, 0); else +0
        = 50, +8/+0xC = (1, 0), and (flag false, sp not a pet or a trainable treat, +0x2B == 0,
        sp's adj 2 != 12) percentChance(MapTraitToRange(3, 50, 10)) -> PushEvent(0x16, sp,
        empty)."""
        import goalfilters as GF
        known = bool(self.do_i_know_of_sprite(sp))
        r = GF.Relationship(50, int(known), 1, 0)
        if known and not self.shl_2b():
            r.f0 = self.attitude_towards_sprite(sp)
            return r
        if (not flag and not self.is_this_a_pet(sp) and not self.is_this_a_trainable_treat(sp)
                and not self.shl_2b() and self.get_adj_value_of(sp, 2) != 0xC):
            if self.percent_chance(self.map_trait_to_range(3, 0x32, 0xA)):
                import goalmanager as GM
                self.push_event(0x16, sp, GM.EMPTY_SPRITE)
        return r

    def get_sprite_relationship(self, sp):
        """vslot 0x74C (sp, &rel, 0)."""
        return self._relationship(sp, False)

    def sensor_relationship(self, sp, flag=True):
        """vslot 0x74C (sp, &rel, flag): the sensors' calls (HandleEvents flag 1, EmotionJealous 0)."""
        return self._relationship(sp, flag)

    def emotion(self, e):
        """PetSprite::GetOverallEmotionValue 0x004D2FD0 (vslot 0x2EC)."""
        return self.get_overall_emotion_value(e)

    def emotion_toward(self, n, sp):
        """EmotionManager (+0x3D58) vslot 0x1C GetEmotionValueTowardsSprite 0x0049B5D0."""
        return self.emotions.get_emotion_value_towards_sprite(n, sp)


# ------------------------------------------------------------------------------------------------
# self-test

def _dump(p):
    out = []
    for name, d in (('sprite', p.sprite_desc), ('goal', p.goal_desc)):
        out.append('%s: %s' % (name, ' '.join(repr(x) for x in d)))
    return '\n'.join(out)


def emu_setup(seed, dog, fur):
    """Unicorn (tools/emu.py) with a fake pet for ConstructGenome and a built Genome::Genome
    0x00538570 -> (emu, pet, genome).  The pet's vtable: 0x18C GetAdjValue 0x00520730 (+0x3AC8+4
    = the dog flag), 0x2BC percentChance 0x00520D10, 0x96C / 0x970 EZSet* 0x0051E280 / 0x0051E3B0,
    0x14 / 0x18 GetIsCatz / GetIsDogz -> true (the looks part runs), 0x188 GetClassID -> 0.  The
    looks part's Linez: Linez::Linez 0x00448530 and ~Linez 0x004487A0 patched to return,
    LnzInfo::LoadAdultSexLinez 0x00543A80 patched to return a zeroed Linez whose +0x3214 XFurInfo
    holds `fur` (None: +0x3214 = NULL) and whose +0x8B0 (GetRandSeed) points at zeroes."""
    import struct
    from emu import Emu
    e = Emu(seed=seed)
    # __RTDynamicCast(ptr, ...) -> ptr (the Genome ctor's casts of its own chromosomes)
    e.handlers[e.slot_of['__RTDynamicCast']] = lambda e=e: e.u32(e.reg('esp') + 4)
    true = e.stub(lambda _e, _a: 1, 0, 'thiscall')
    zero = e.stub(lambda _e, _a: 0, 0, 'thiscall')
    vt = e.alloc(0x1000)
    for slot, fn in ((0x18C, 0x00520730), (0x2BC, 0x00520D10), (0x96C, 0x0051E280),
                     (0x970, 0x0051E3B0), (0x14, true), (0x18, true), (0x188, zero)):
        e.w32(vt + slot, fn)
    pet = e.alloc(0x5000)
    e.w32(pet, vt)
    e.w32(pet + 0x3AC8 + 4, 1 if dog else 0)
    lz = e.alloc(0x20000)
    e.w32(lz + 0x8B0, e.alloc(0x200))
    if fur is not None:
        fi = e.alloc(0x40)
        e.w32(fi, lz)
        for i, v in enumerate(fur):
            e.w32(fi + 4 + 8 * i, v & 0xFFFFFFFF)
            e.w32(fi + 8 + 8 * i, 0xFFFFFFFF)
        e.w32(lz + 0x3214, fi)
    e.write(0x00448530, b'\x8b\xc1\xc2\x04\x00')                         # mov eax, ecx; ret 4
    e.write(0x00543A80, b'\xb8' + struct.pack('<I', lz) + b'\xc2\x04\x00')  # mov eax, lz; ret 4
    e.write(0x004487A0, b'\xc3')
    g = e.alloc(0x40)
    e.call(0x00538570, this=g)
    return e, pet, g


def emu_read(e, desc, cnt):
    """A built descriptor's entries as desc_tuples gives them."""
    data = e.u32(desc + 4)
    out = []
    for i in range(cnt):
        p = data + i * 0x20
        out.append((e.s32(p + 4), e.s32(p + 8) if not e.u8(p + 0x12) else 0, e.s32(p + 0xC),
                    e.u8(p + 0x10), e.u8(p + 0x11), bool(e.u8(p + 0x12))))
    return out


def desc_tuples(p):
    return [(d.value, d.spread if not d.kind else 0, d.weight, d.b10, d.b11, d.kind)
            for d in p.sprite_desc + p.goal_desc]


FUR_CASES = (None, [-1] * 5, [24, 2, 3, 22, -1], [48, -1, -1, -1, 51], [2, -1, -1, -1, -1], [-1, -1, -1, -1, 7])


def _emu_check(seeds):
    """Run Genome::Genome + ConstructGenome + CreateSprite/BehaviorAttitudes of the original
    under Unicorn (emu_setup's fake pet, the looks part included over FUR_CASES) and compare
    every descriptor entry and the draw count.  The breeds' overrides: tools/breedgenome.py
    --check."""
    bad = 0
    for dog in (False, True):
        for seed in seeds:
            for fur in FUR_CASES:
                e, pet, g = emu_setup(seed, dog, fur)
                r0 = e.rand_calls
                e.call(0x0053AEA0, g, this=pet)
                sd = e.call(0x00538E80, this=g)
                gd = e.call(0x00538F20, this=g)
                n = e.rand_calls - r0
                want = emu_read(e, sd, N_SPRITE) + emu_read(e, gd, N_BEHAVIOR)
                p = make_personality(None, dog, seed, fur)
                got = desc_tuples(p)
                ok = want == got and n == p.draws
                if not ok:
                    bad += 1
                    for i, (w, gt) in enumerate(zip(want, got)):
                        if w != gt:
                            print('  %s seed %d entry %d: emu %r port %r' % ('dog' if dog else 'cat', seed, i, w, gt))
                    print('  draws emu %d port %d' % (n, p.draws))
            print('emu %s seed %d: %s (%d draws with the last fur case; %d fur cases)' % ('dog' if dog else 'cat', seed,
                                                              'OK' if not bad else 'MISMATCH', n, len(FUR_CASES)))
    return bad == 0


def _combine_emu_check():
    """Allele::Combine 0x00539DF0 under Unicorn against combine() for a grid of alleles."""
    from emu import Emu
    import itertools
    cases = []
    vals = [(-1, 0), (0, 10), (37, 5), (100, 50)]
    for (va, sa), (vb, sb) in itertools.product(vals, vals):
        for b11 in (0, 1):
            cases.append((Allele(va, sa, 80, 0, b11, False), Allele(vb, sb, 30, 2, 0, False)))
    for va, vb in itertools.product((-1, 4, 0x30), (-1, 2, 0x100)):
        cases.append((Allele(va, 0, 100, 1, 0, True), Allele(vb, 0, 60, 0, 0, True)))
    bad = 0
    for seed in (1, 7, 12345):
        e = Emu(seed=seed)
        rng = MsvcRand(seed)
        for a, b in cases:
            pa, pb, ret = e.alloc(0x20), e.alloc(0x20), e.alloc(0x20)
            for p, x in ((pa, a), (pb, b)):
                e.w32(p, 0x0059DA24)
                e.w32(p + 4, x.value & 0xFFFFFFFF)
                e.w32(p + 8, x.spread)
                e.w32(p + 0xC, x.weight)
                e.w8(p + 0x10, x.b10)
                e.w8(p + 0x11, x.b11)
                e.w8(p + 0x12, int(x.kind))
            e.call(0x00539DF0, ret, pa, pb)
            w = (e.s32(ret + 4), e.s32(ret + 8) if not a.kind else 0, e.s32(ret + 0xC), e.u8(ret + 0x10),
                 e.u8(ret + 0x11), bool(e.u8(ret + 0x12)))
            r = combine(rng, a, b)
            g = (r.value, r.spread if not r.kind else 0, r.weight, r.b10, r.b11, r.kind)
            if w != g or e.holdrand != rng.s:
                bad += 1
                print('  combine %r %r: emu %r port %r' % (a, b, w, g))
    print('emu Combine: %s (%d cases x 3 seeds)' % ('OK' if not bad else 'MISMATCH', len(cases)))
    return bad == 0


def _similarity_emu_check():
    """BehaviorDescriptor::Similarity 0x004CFA80 under Unicorn on two built descriptors."""
    from emu import Emu
    e = Emu(seed=3)
    bad = 0
    for s1, s2 in ((1, 2), (5, 9), (11, 4)):
        p1 = make_personality('Catz/Calico', False, s1)
        p2 = make_personality('Dogz/Bulldog', True, s2)
        if s1 == 11:                                # a toy-like SpriteDescriptor(sprite)
            adj = {0: 6, 2: 1, 6: 4, 7: 11, 11: 100, 13: 0, 15: 60, 17: 30, 19: 90, 20: 0, 23: 100,
                   24: 85, 28: 40, 31: 100, 36: 5}
            other = sprite_descriptor(lambda i: adj.get(i, -1))
        else:
            other = p2.sprite_desc[:]
            other[3] = DataValue()                  # a DontCare entry
            other[12] = DataValue(-1, 0)

        def build(desc):
            data = e.alloc(0x20 * len(desc))
            for i, d in enumerate(desc):
                p = data + i * 0x20
                e.w32(p, 0x0059DA3C)
                e.w32(p + 4, d.value & 0xFFFFFFFF)
                e.w32(p + 8, d.spread)
                e.w32(p + 0xC, d.weight)
                e.w8(p + 0x10, d.b10)
                e.w8(p + 0x11, d.b11)
                e.w8(p + 0x12, int(d.kind))
                e.w32(p + 0x14, 0)
                e.w32(p + 0x18, 0x3C)
            obj = e.alloc(0x10)
            e.w32(obj, 0x0059C0C4)
            e.w32(obj + 4, data)
            e.w32(obj + 8, len(desc))
            e.w32(obj + 0xC, len(desc))
            return obj
        w = e.call(0x004CFA80, build(other), this=build(p1.sprite_desc))
        w = w - (1 << 32) if w & 0x80000000 else w
        g = similarity(p1.sprite_desc, other)
        print('emu Similarity %d/%d: emu %d port %d %s' % (s1, s2, w, g, 'OK' if w == g else 'MISMATCH'))
        bad += w != g
    return bad == 0


def main(argv):
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('--emu', action='store_true', help='check against the original under Unicorn')
    ap.add_argument('--show', nargs=2, metavar=('BREED', 'SEED'))
    a = ap.parse_args(argv)
    if a.show:
        dog = a.show[0].startswith('Dogz')
        p = make_personality(a.show[0], dog, int(a.show[1], 0))
        print(_dump(p))
        print('draws', p.draws)
        return 0
    ok = True
    # PickState / AddState / adjusted weight
    x = Allele.boolean(True, 100, 1)
    x.add_state(3)
    x.add_state(5)
    ok &= x.value == 0x28 and x.pick_state() == 3 and x.has_state(5) and not x.has_state(4)
    ok &= Allele(50).pick_state() == 1 and Allele(-1).pick_state() == -1
    ok &= Allele(0, 0, 80, 2).adjusted_weight(25) == 60 and Allele(0, 0, 80, 1).adjusted_weight(25) == 20
    # descriptors: deterministic, every entry set, goal attitude 50
    for breed, dog in (('Catz/Calico', False), ('Dogz/Bulldog', True), ('Catz/Tabby', False)):
        p1 = make_personality(breed, dog, 1)
        p2 = make_personality(breed, dog, 1)
        ok &= _dump(p1) == _dump(p2)
        ok &= all(d.value != -1 for d in p1.goal_desc)
        ok &= similarity(p1.goal_desc, [DataValue() for _ in range(N_BEHAVIOR)]) == 50
        print('%-14s draws %3d  traits %s' % (breed, p1.draws, [d.value for d in p1.goal_desc]))
    if a.emu:
        ok &= _combine_emu_check()
        ok &= _emu_check((1, 2, 3, 99))
        ok &= _similarity_emu_check()
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
