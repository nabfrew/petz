#!/usr/bin/env python3
"""Session fixtures for the birth, the carried baby and growing up (tools/born.py), for
tools/oberon.py FIXTURES / tools/gen_sceneanim_fixtures.py.

A fixture here carries a 'store' builder: `store(case)` -> the "\\Adopted Petz\\" folder
{file name: .pet bytes} the session starts from (Oberon(..., store=...)); the generator writes it
into the JSON as base64 ('store_b64') for tests/sceneanim_cases.mjs.

  pregnant_store(now, module, name, seed, days, father): one adopted female `name` of `module`,
    pregnant `days` days before `now` by a `father` breed (tools/breeding.py make_zygote /
    offspring_ancestry and tools/genetics.py lnz_mate, as PetSprite::Mate 0x0051C1D0 leaves her:
    the LnzInfo's mixed Linez texts), id 3000, left out (the fixtures' registry: Pets in Playpen =
    3000).  The stubs' looks chromosomes are built from their breeds' adult Linez.
  family_store(..., age): the same mother after the birth: no pregnancy, +0x5BC00 = the baby's
    PetzInfo (biorhythm 8 = `age`, +0x5BBA2 = 1) in her 'r' block (SaveAdoptedPets saves no
    dependent: LoadAdoptedPets makes its entry from hers).
PORT: the stubs' PetzInfo (tools/petinit.py new_stub: empty LNZ texts, no saved colours)."""
import base64
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adoption as AD  # noqa: E402
import breeding as BR  # noqa: E402
import genetics as G  # noqa: E402
import personality as PE  # noqa: E402
import petfile as PF  # noqa: E402
import petinit  # noqa: E402
import shell as SH  # noqa: E402

DAY = 86400


def _dl(module):
    return next(d for d in SH.Downloads(2).petz if d['module'] == module)


def _ancestry(name, breed, adopter, t, female):
    return {'guid': petinit.ident_hash('fixture:' + name), 'name': name.encode('latin1'),
            'breed': breed.encode('latin1'), 'adopter': adopter.encode('latin1'), 'i18': t, 'i14': t,
            'i2c': 1, 'flags': 1 | (2 if female else 0), 'parent0': None, 'parent1': None}


def _pet_bytes(dl, sid, name, p, guid=None):
    li = AD.make_loadinfo(dl, sid)
    li['name'] = AD.pad(name, 256)
    li['version'] = PF.VERSION3
    li['guid'] = p['ancestry']['guid'] if guid is None else guid
    pet = PF.seal({'loadinfo': li, 'petzinfo': p, 'magic': PF.MAGIC15F, 'thumbs': [], 'trailing': b''})
    return PF.write_pet(pet)


def _looks(stub, module, seed):
    """The stub's looks chromosome as ConstructGenome builds it from the breed's adult Linez with
    LNZ seed `seed` (tools/genetics.py build_looks; the stubs' draws on their own stream)."""
    rel = G.breed_looks_lnz(module)
    G.build_looks(stub.personality.genome, _dl(module)['id'], seed, G.lib().load(rel, seed),
                  PE.MsvcRand(seed))


def _mother(now, module, name, seed, days, father_module=None):
    dl = _dl(module)
    dog = bool(dl['dog'])
    fm = father_module or module
    mother = petinit.new_stub(seed, module, 100, dog)
    father = petinit.new_stub(seed + 1, fm, 0, dog)
    _looks(mother, module, seed)
    _looks(father, fm, seed + 1)
    pi = mother.petzinfo
    t0 = now - (days + 5) * DAY
    pi.f30 = pi.f34 = pi.f38 = pi.f3C = pi.f40 = pi.f44 = pi.f48 = t0
    sv = petinit.default_saved(mother)
    sv['ancestry'] = _ancestry(name, dl['breed'], 'Me', t0, True)
    sv['text'] = b'Me'
    pi.saved = sv
    mother.bio[8].val = 30                                   # an adult
    return dl, dog, mother, father, sv


def pregnant_store(now, module='Catz/Calico', name='Kitty', seed=7, days=3, father=None):
    """father: the father's breed (default the mother's)."""
    dl, dog, mother, father_stub, sv = _mother(now, module, name, seed, days, father)
    pi = mother.petzinfo
    rng = PE.MsvcRand(seed + 2)
    z = BR.make_zygote(rng, father_stub.personality.genome, mother.personality.genome)
    pi.f5BB8C = z
    pi.f5BB98 = 1
    pi.f5BB94 = now - days * DAY
    pi.f48 = now - 3600                                      # saved an hour ago: LoadAPet leaves all but one day since out
    # LnzInfo::Mate (tools/genetics.py lnz_mate) on the stubs' stream: +0x5A75C, the phenotype,
    # the adult / kitten Linez texts, the library list, the offspring's breed
    u = (rng.rand() >> 2) + 1
    li = G.lnz_mate(rng, z.a[2], z.b[2], u, SH.Downloads(2).petz)
    breed = li.pop('breed').encode('latin1')
    li.pop('module')
    li.pop('phenotype')
    pi.f5BB9C = li
    fdl = _dl(father or module)
    fa = _ancestry('Tom', fdl['breed'], 'Me', 0, False)
    pi.f5BB90 = BR.offspring_ancestry(sv['ancestry'], fa, 1, fdl['module'] == dl['module'], breed)
    return {'%s.pet' % name: _pet_bytes(dl, 3000, name, petinit.to_petzinfo(mother))}


def family_store(now, module='Catz/Calico', name='Kitty', seed=7, age=11, baby='Junior', mother_age=30):
    """The mother (biorhythm 8 = mother_age) with her baby `baby` (dependent, biorhythm 8 = age)."""
    dl, dog, mother, father, sv = _mother(now, module, name, seed, 10)
    mother.bio[8].val = mother_age
    kid = petinit.new_stub(seed + 3, module, 100, dog)
    kpi = kid.petzinfo
    kpi.f5BBA2 = 1
    kpi.f30 = kpi.f34 = kpi.f38 = kpi.f3C = kpi.f40 = kpi.f44 = kpi.f48 = now - 5 * DAY
    ksv = petinit.default_saved(kid)
    ksv['ancestry'] = BR.offspring_ancestry(sv['ancestry'], _ancestry('Tom', dl['breed'], 'Me', 0, False), 1, True)
    ksv['ancestry'].update(guid=petinit.ident_hash('fixture:baby:' + baby), name=baby.encode('latin1'),
                           adopter=b'Me', i14=now - 5 * DAY)
    ksv['text'] = b'Me'
    kpi.saved = ksv
    kid.bio[8].val = age
    kp = petinit.to_petzinfo(kid)
    mother.petzinfo.f5BC00 = kp
    mp = petinit.to_petzinfo(mother)
    return {'%s.pet' % name: _pet_bytes(dl, 3000, name, mp)}    # (a dependent has no file of its own)


STORES = {'pregnant': pregnant_store, 'family': family_store}


def store(case):
    """The fixture's 'store': [builder name, {kwargs}] -> {file name: bytes}."""
    kind, kw = case['store']
    return STORES[kind](**kw)


def store_b64(st):
    return {k: base64.b64encode(v).decode('ascii') for k, v in sorted(st.items())}


NOW = 946684800
FIXTURES = [
    # a Calico pregnant three days by a Siamese, left out: she comes out of the case at frame 1
    # and InitPetSprite_LearnAboutSelf delivers (DeliverOffspring: "Jester2", the Calico's default
    # name + 2, dependent: LnzInfo::Mate's primary breed is the Calico here, the kitten drawn from
    # the mixed kitten Linez: XSex::MixTraits of the Calico / Siamese kitten LNZ, tools/xsex.py; the
    # reseeds, and so the session's stream, are unchanged by the full mix); the Birth dialog (188) is answered at frame 20 ("Junior", "Me"); quit at 60 and
    # reload an hour later: LoadAdoptedPets appends the baby's entry, she comes out carrying it (CarryBaby)
    {'name': 'born: a pregnant Calico gives birth, the Birth dialog, quit and reload with the baby',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 100,
     'store': ['pregnant', {'now': NOW, 'module': 'Catz/Calico', 'name': 'Kitty', 'seed': 7, 'days': 3,
                            'father': 'Catz/Siamese'}],
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'answers': {'20': ['Junior', 'Me']},
     'quit_reload': {'frame': 60, 'seed': 3, 'now': NOW + 3600}},
    # a Bulldog mother with her baby of age 12 (grown up): LearnAboutSelf's grown-up branch: the
    # baby is independent, the Growing Up dialog (186), the mother goes back in the case
    {'name': 'born: a Bulldog puppy grown up, the Growing Up dialog',
     'seed': 2, 'now': NOW, 'timer': True, 'frames': 60,
     'store': ['family', {'now': NOW, 'module': 'Dogz/Bulldog', 'name': 'Bella', 'seed': 11, 'age': 12,
                          'baby': 'Rex'}],
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'answers': {'20': True}},
]
