#!/usr/bin/env python3
"""Breeding: the genetics of PetSprite::Mate and the pregnancy fields (docs/reverse-engineering/notes/goallove.md).

  Genome::GetGamete 0x005393E0        a gamete: per chromosome one parent set and a crossover point
  Genome::Genome(gamete, gamete) 0x00538A10   the zygote: set A = the mother's gamete, B = the father's
  PetSprite::Mate 0x0051C1D0          (static) the checks, the zygote into the mother's PetzInfo
  PetSprite::IsOffspringDue 0x0051BB60   two whole days after the conception

Genomes are tools/personality.py Genome objects (a / b = [sprite 41, behaviour 22, looks 25]
Allele lists).  Draws are the MSVCRT rand() stream (rng.rand()).

  python tools/breeding.py               the Python unit check (fixed genomes, seeds 1..3)
  python tools/breeding.py --json        the same as JSON (faithful/breeding.js must print the same)
  python tools/breeding.py --check [N]   GetGamete + Genome(gamete, gamete) under Unicorn (the
                                          original's code) against this module, N seeds (8)
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import personality as PE  # noqa: E402

DAYS_TO_TERM = 2                    # IsOffspringDue: ftol(difftime(now, +0x5BB94) * c_SecondsToDays) >= 2
SECONDS_PER_DAY = 86400.0


def _clone(ch):
    """Sprite- / Behavior- / LooksChromosome::Clone (0x0053A680 ...): fresh Allele()s, then each
    Allele::operator= from the source (a bool-kind allele keeps the fresh spread 0)."""
    out = []
    for a in ch:
        n = PE.Allele()
        n.assign(a)
        out.append(n)
    return out


def get_gamete(rng, g):
    """Genome::GetGamete 0x005393E0: for each chromosome k (sprite, behaviour, looks): pick =
    (rand() >> 2) % 100 < 50 [draw]; c = (pick ? A[k] : B[k]).Clone(); x = rand2(0, n) [draw,
    n = the allele count]; alleles x..n-1 = the other set's (Allele::operator=, inlined for the
    looks chromosome).  Six draws per gamete (n > 0 always).  -> [3 chromosomes]."""
    out = []
    for k in range(3):
        pick = PE.draw100(rng) < 0x32
        src, oth = (g.a[k], g.b[k]) if pick else (g.b[k], g.a[k])
        c = _clone(src)
        x = PE.rand2(rng, 0, len(c))
        for i in range(x, len(c)):
            c[i].assign(oth[i])
        out.append(c)
    return out


def zygote(mother_gamete, father_gamete):
    """Genome::Genome(pfvector const &, pfvector const &) 0x00538A10: set A = clones of the first
    gamete's chromosomes, set B = the second's.  PetSprite::Mate passes (mother's, father's)."""
    z = PE.Genome()
    z.a = [_clone(c) for c in mother_gamete]
    z.b = [_clone(c) for c in father_gamete]
    return z


def make_zygote(rng, father_genome, mother_genome):
    """PetSprite::Mate's genetics, in the original's order: the father's gamete first (six draws),
    then the mother's (six), then the zygote."""
    fg = get_gamete(rng, father_genome)
    mg = get_gamete(rng, mother_genome)
    return zygote(mg, fg)


# ------------------------------------------------------------------------------------------------
# PetSprite::Mate on two brains

def can_mate(p1, p2):
    """PetSprite::Mate 0x0051C1D0's checks, in order: same species (vslot 0x18C GetAdjValue(1)
    equal), each a dog or a cat (vslot 0x18 GetIsDogz / 0x14 GetIsCatz), sexes differ (PetzInfo
    +0x5BBA0), neither neutered (+0x5BBA1), both at breedable age (vslot 0x46C: biorhythm 8 >=
    30); the mother (the female) not pregnant (+0x5BB8C == 0) and her +0x4904 == -1.  -> (mother,
    father) or None.  No draws."""
    if p1.get_adj_value(1) != p2.get_adj_value(1):
        return None
    if not all(p.get_is_dogz() or p.get_is_catz() for p in (p1, p2)):      # (Bunny and Pig are neither)
        return None
    i1, i2 = p1.petzinfo, p2.petzinfo
    if getattr(i1, 'f5BBA0', 0) == getattr(i2, 'f5BBA0', 0):
        return None
    if getattr(i1, 'f5BBA1', 0) or getattr(i2, 'f5BBA1', 0):
        return None
    if p1.get_pet_biorhythm2(8) < 0x1E or p2.get_pet_biorhythm2(8) < 0x1E:
        return None
    mother, father = (p1, p2) if getattr(i1, 'f5BBA0', 0) else (p2, p1)
    if getattr(mother.petzinfo, 'f5BB8C', 0):
        return None
    if getattr(mother, 'f4904', -1) != -1:
        return None
    return mother, father


def mate(p1, p2, now=None):
    """PetSprite::Mate 0x0051C1D0 (static; StateConceive calls it with (this, +0x4B30)).
    can_mate's checks; then the zygote (make_zygote: father's gamete, mother's gamete, 12 draws)
    into the mother's PetzInfo+0x5BB8C; +0x5BB98 (the offspring is female) = the mother's
    percentChance(50) (vslot 0x2BC) [draw]; +0x5BB94 = time(NULL); +0x5BB9C = new LnzInfo,
    LnzInfo::Mate 0x00543E40(mother, father): +0x5A75C = (rand() >> 2) + 1 [draw] (the newborn's
    PetzInfo+0x4C), then the phenotype, DoLnzMate and the library list (lnz_mate,
    tools/genetics.py: its draws and Randomize calls); +0x5BB90 = offspring_ancestry; VeterinaryHistory::Record('MATE', 1, 0x3C) on
    both; the mother's SavePetToDisk (vslot 0x910, tools/petmodule.py save_pet_to_disk);
    g_ShlGlobals+0x20 += 1, CDataFile::SetInstData("Number Conceptions").  -> True on conception."""
    mf = can_mate(p1, p2)
    if mf is None:
        return False
    mother, father = mf
    import petinit
    rng = mother.rng
    z = make_zygote(rng, father.personality.genome, mother.personality.genome)
    pi = mother.petzinfo
    pi.f5BB8C = z
    pi.f5BB98 = 1 if mother.percent_chance(0x32) else 0
    ob = getattr(mother.pet.run, 'session', None)
    if now is None:                                      # time(NULL) 0x0051C3F4: the session's clock, as IsOffspringDue's
        now = ob.time_now() if ob is not None else time.time()
    pi.f5BB94 = int(now)
    u = (rng.rand() >> 2) + 1                            # LnzInfo::Mate's first draw (+0x5A75C)
    ma, fa = _ancestry_of(mother), _ancestry_of(father)
    purebred = bool(ma['flags'] & 1) and bool(fa['flags'] & 1) and ma['breed'] == fa['breed']
    li = lnz_mate(mother, z, u)
    breed = None
    if li is not None:
        breed = li.pop('breed').encode('latin1')
        li.pop('module')
    pi.f5BB9C = li if li is not None else {'u5a75c': u}
    pi.f5BB90 = offspring_ancestry(ma, fa, pi.f5BB98, purebred, breed)
    if ob is not None:
        pi.f5BB90['guid'] = petinit.ident_hash('born:%d:%d:%s' % (ob.time_now(), ob.tick, mother.pet_id))   # PORT: XGUID_Create 0x0051C4B5
    for p in (father, mother):
        petinit.vet_record(p, 'MATE', 1, 0x3C)
    if ob is not None:
        import petmodule
        petmodule.save_pet_to_disk(ob, mother)
        #                                                  g_ShlGlobals+0x20 (GetFreeLoveMode reads it)
        ob.shl.f20 += 1
        ob.reg.set('Number Conceptions', ob.shl.f20)
    mother.ev('conception')
    return True


def lnz_mate(mother, z, u):
    """The rest of LnzInfo::Mate (tools/genetics.py lnz_mate) in a session (its Linez files and
    breeds; each Linez load's Randomize on the scene stream) -> the LnzInfo dict, or None (PORT:
    outside a session, or a parent whose looks chromosome names no breed: the original's
    FindBreedClassLoadInfo error, here an 'error' event, and only +0x5A75C kept)."""
    run = mother.pet.run
    ob = getattr(run, 'session', None)
    if ob is None:
        return None
    import genetics as G
    import petinit
    try:
        r = G.lnz_mate(mother.rng, z.a[2], z.b[2], u, ob.downloads.petz,
                       reseed=lambda: petinit.randomize(run))
    except G.GeneticsError as ex:
        mother.ev('error', 4, 'LnzInfo::Mate', str(ex))
        return None
    r.pop('phenotype')
    return r


def _ancestry_of(p):
    """The pet's AncestryInfo (PetzInfo+0x5BBA4) as tools/petfile.py's dict: the saved one, or a new
    pet's (new_ancestry), with what the adoption or a renaming set on the live pet."""
    sv = getattr(p.petzinfo, 'saved', None)
    anc = sv['ancestry'] if sv is not None and sv.get('ancestry') is not None else new_ancestry(p)
    if getattr(p, 'ancestry_name', None) is not None:
        # SetName alone (DoGrowingUpDialog 0x00480CEB): the adopter and the time stay
        anc = dict(anc, name=p.ancestry_name.encode('latin1'), i18=getattr(p, 'ancestry_time', anc['i18']))
        if hasattr(p, 'ancestry_adopter'):
            anc['adopter'] = (p.ancestry_adopter or '').encode('latin1')
    return anc


def new_ancestry(b=None):
    """PetSprite::InitPetSprite 0x0054CF90 for a PetzInfo without one: AncestryInfo(PetzInfo+0x5BBA0
    (female), true (purebred)) 0x0056B1A0 (+0x2C = 1 generation, no parents), +0x1C = the GUID
    LoadInfo+0x320, SetName(LoadInfo+2) 0x0054D7FC, SetBreed(LoadInfo+0x102), SetAdopter(the TextInfo's text:
    a new pet's is empty).  The adoption sets the name and the adopter again (ancestry_name)."""
    li = getattr(b, 'loadinfo', None) or {}
    pi = getattr(b, 'petzinfo', None)
    female = bool(getattr(pi, "f5BBA0", 0))         # (an LNZ test pet's stand-in has none)
    return {'guid': li.get('guid', b'\0' * 16), 'name': li.get('name', b'').split(b'\0', 1)[0],
            'breed': li.get('breed', b'').split(b'\0', 1)[0],
            'adopter': b'', 'i18': 0, 'i14': 0, 'i2c': 1, 'flags': 1 | (2 if female else 0),
            'parent0': None, 'parent1': None}


def offspring_ancestry(ma, fa, female, purebred, breed=None):
    """PetSprite::Mate's AncestryInfo for the offspring (+0x5BB90): AncestryInfo(bool female,
    bool purebred) 0x0056B1A0 (+0x31 = female, +0x30 = purebred, +0x2C = 1; the flag byte of
    StreamOut: bit 0 = +0x30, bit 1 = +0x31); XGUID_Create (mate); SetBreed(LnzInfo::
    Mate's breed string: the primary ancestor's breed, tools/genetics.py; PORT: None -> the
    mother's); CloneAncestry(the mother's) -> AdoptMother (+0, parent0);
    CloneAncestry(the father's) -> AdoptFather (+4, parent1), each +0x2C = max(+0x2C, the parent's
    + 1): the generations the Family Tree can show; SynchTime (PORT: times 0).
    purebred = LnzInfo::Mate's bool: both parents' +0x30 and the same breed (vslot 0x188; PORT:
    the ancestry breed strings compared)."""
    import copy
    return {'guid': b'\0' * 16, 'name': b'', 'breed': ma['breed'] if breed is None else breed, 'adopter': b'', 'i18': 0, 'i14': 0,
            'i2c': max(ma['i2c'], fa['i2c']) + 1, 'flags': (1 if purebred else 0) | (2 if female else 0),
            'parent0': copy.deepcopy(ma), 'parent1': copy.deepcopy(fa)}


def is_offspring_due(pi, now=None):
    """PetSprite::IsOffspringDue 0x0051BB60: ftol(difftime(time(NULL), PetzInfo+0x5BB94) *
    c_SecondsToDays) >= 2 (called by InitPetSprite_LearnAboutSelf 0x0054DBB0 when +0x5BB8C is
    set).  No draws."""
    t = time.time() if now is None else now
    return int((t - getattr(pi, 'f5BB94', 0)) / SECONDS_PER_DAY) >= DAYS_TO_TERM


# ------------------------------------------------------------------------------------------------
# unit check

def test_genome(tag):
    """A fixed genome with distinct values (not a breed: the unit check needs no game files)."""
    g = PE.Genome()
    for s, gs in ((0, g.a), (1, g.b)):
        for k, ch in enumerate(gs):
            for i, a in enumerate(ch):
                if a.kind:
                    a.value = (1 << ((i + s + tag) % 5)) | 1
                else:
                    a.value = tag * 1000 + s * 100 + k * 10 + i
                    a.spread = (i + tag) % 7
                a.weight = 50 + (i * 3 + s + tag) % 50
                a.b10 = 1 + (i + k + s) % 2
    return g


def genome_summary(g):
    return [[[a.value, a.spread, a.weight, a.b10, a.b11, int(a.kind)] for a in ch] for ch in g.a + g.b]


def unit(seeds=(1, 2, 3)):
    out = []
    for seed in seeds:
        rng = PE.MsvcRand(seed)
        z = make_zygote(rng, test_genome(1), test_genome(2))
        out.append({'seed': seed, 'zygote': genome_summary(z), 'next': rng.rand()})
    return out


# ------------------------------------------------------------------------------------------------
# Unicorn check

SPRITE_VT, BEHAV_VT, LOOKS_VT, ALLELE_VT = 0x0059DA54, 0x0059DA0C, 0x0059DA00, 0x0059DA24
VTS = (SPRITE_VT, BEHAV_VT, LOOKS_VT)


def _emu_genome(e, g):
    """A Genome in emulated memory: two pfvector<Chromosome *> (ptr, count, cap) of 3."""
    gen = e.alloc(0x18)
    for s, gs in enumerate((g.a, g.b)):
        vec = e.alloc(12)
        for k, ch in enumerate(gs):
            arr = e.alloc(0x14 * len(ch))
            for i, a in enumerate(ch):
                p = arr + 0x14 * i
                e.w32(p, ALLELE_VT)
                e.w32(p + 4, a.value)
                e.w32(p + 8, a.spread)
                e.w32(p + 0xC, a.weight)
                e.w8(p + 0x10, a.b10)
                e.w8(p + 0x11, a.b11)
                e.w8(p + 0x12, int(a.kind))
            c = e.alloc(0x10)
            e.w32(c, VTS[k])
            e.w32(c + 4, arr)
            e.w32(c + 8, len(ch))
            e.w32(c + 0xC, len(ch))
            e.w32(vec + 4 * k, c)
        e.w32(gen + 0xC * s, vec)
        e.w32(gen + 0xC * s + 4, 3)
        e.w32(gen + 0xC * s + 8, 3)
    return gen


def _emu_read_genome(e, gen):
    g = PE.Genome()
    for s in range(2):
        vec = e.u32(gen + 0xC * s)
        sets = []
        for k in range(3):
            c = e.u32(vec + 4 * k)
            arr, n = e.u32(c + 4), e.s32(c + 8)
            ch = []
            for i in range(n):
                p = arr + 0x14 * i
                a = PE.Allele(e.s32(p + 4), e.s32(p + 8), e.s32(p + 0xC), e.u8(p + 0x10),
                              e.u8(p + 0x11), bool(e.u8(p + 0x12)))
                ch.append(a)
            sets.append(ch)
        if s == 0:
            g.a = sets
        else:
            g.b = sets
    return g


def check(n=8):
    """PetSprite::Mate's genetics (GetGamete father, GetGamete mother, Genome(mother, father)) run
    as the original's code under Unicorn, against make_zygote, for n seeds and two genome pairs
    (the fixed test genomes; two breed genomes when the game files are there)."""
    from emu import Emu
    pairs = [(test_genome(1), test_genome(2))]
    try:
        pairs.append((PE.make_personality('Dogz/Bulldog', True, 5).genome,
                      PE.make_personality('Dogz/Poodle', True, 6).genome))
    except Exception as ex:                 # noqa: BLE001 (no game files)
        print('  (breed genomes skipped: %s)' % ex)
    ok = True
    for pi_, (fg, mg) in enumerate(pairs):
        for seed in range(1, n + 1):
            e = Emu(seed=seed)
            slot = e.slot_of.get('__RTDynamicCast')
            if slot is not None:
                e.handlers[slot] = lambda e=e: e.u32(e.reg('esp') + 4)
            for name in ('??2@YAPAXI@Z',):
                s2 = e.slot_of.get(name)
                if s2 is not None:
                    e.handlers[s2] = lambda e=e: e.alloc(max(e.u32(e.reg('esp') + 4), 4))
            fgen, mgen = _emu_genome(e, fg), _emu_genome(e, mg)
            fvec, mvec = e.alloc(12), e.alloc(12)
            for v in (fvec, mvec):
                e.w32(v, e.alloc(4))
            e.call(0x005393E0, fvec, this=fgen)
            e.call(0x005393E0, mvec, this=mgen)
            zg = e.alloc(0x18)
            e.call(0x00538A10, mvec, fvec, this=zg)
            got = genome_summary(_emu_read_genome(e, zg))
            rng = PE.MsvcRand(seed)
            want = genome_summary(make_zygote(rng, fg, mg))
            same = got == want and rng.draws == e.rand_calls
            print('  pair %d seed %d: %s (draws: original %d, port %d)' % (
                pi_, seed, 'ok' if same else 'DIFFERENT', e.rand_calls, rng.draws))
            ok = ok and same
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


def main(argv):
    if '--check' in argv:
        rest = [a for a in argv if a.isdigit()]
        return check(int(rest[0]) if rest else 8)
    u = unit()
    if '--json' in argv:
        print(json.dumps(u, separators=(',', ':')))
        return 0
    for r in u:
        print('seed %d: next rand %d, zygote A sprite[0..3] %s, B looks[0..3] %s' % (
            r['seed'], r['next'], r['zygote'][0][:3], r['zygote'][5][:3]))
    print('OK')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
