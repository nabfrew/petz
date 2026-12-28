#!/usr/bin/env python3
"""The looks genetics: what decides a newborn's (and a mixed breed's) Linez (faithful/genetics.js twin).

  * The looks chromosome (Genome chromosome 2, 25 alleles), built by ConstructGenome's looks part
    0x0053BD4F from the breed's adult Linez (LnzInfo::LoadAdultSexLinez 0x00543A80: raw_<name>
    when it exists): build_looks.  Alleles 1, 3..11, 21, 22 = (class id (vslot 0x188), the Linez's
    rand seed (GetRandSeed 0x00448A10), 100, 1, 0); allele 2 = (pet scale +0x118FC, 0, 100, 1, 0);
    12..20, 23, 24 = (XPhenotype::GetTraitValueFromLnz 0x004512B0, 0, 100, 1, 0), the same in
    both sets; allele 0 keeps Allele().
  * LnzInfo::Mate 0x00543E40's phenotype (0x005447C0 -> 0x00544200 / 0x00544490 / 0x00544650):
    the ancestors (one Linez per (breed LNZ, seed): XPhenotype::AppendAncestor 0x00451900), the
    traits (XPhenotype +0 .. +0x60), CalculatePrimaryBreed 0x00452020, the breed list (the
    LnzInfo's library list +0xD08: {class id, the breed DLL path}) and the breed string
    (basename(list[0]) without the extension: the offspring's AncestryInfo::SetBreed);
    XPhenotype::CreateKittenFromAdult 0x00451DB0; DoLnzMate 0x00465030 -> XSex::MixTraits
    0x00464AB0 twice (adult, kitten), LnzInfo_BuildLibraryList 0x005432E0: lnz_mate.
  * The mixed Linez (tools/xsex.py: XSex::MixTraits and its helpers, Linez::StreamOut 0x0044A100)
    as the LNZ text the original writes, and the newborn drawn from the kitten's (newborn_lnz:
    a name in lnz.MEM_LNZ, read by lnz.read_lnz_text).

The trait ids (XPhenotype::ETrait): 1 base Linez, 2 pet scale, 3 ears, 4 head, 5 whiskers,
6 feet, 7 legs, 8 (geometry), 9 body, 10 fur / texture, 11 tongue, 12 eye colour, 13 eyelid
colour, 14..18 the five fur colours, 19 marking factor, 20 spot factor, 21 / 22 spots, 23 leg
extension, 24 body extension.  Traits 1, 3..11, 21, 22 are "ancestor" traits (GetInfo 0x00451800
EVal 1: the value is an index into the ancestor list), the others numeric.

XSex::MixTraits and Linez::StreamOut are checked against the original under Unicorn by
tools/xsex.py --check (docs/reverse-engineering/notes/genetics.md)."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lnz as LZ  # noqa: E402

# XPhenotype's tables (0x00599318: eye colours, 93; 0x0059948C: eyelid colours, 18)
EYE_TABLE = ([75] + list(range(20, 30)) + [244] + list(range(171, 179)) + [6] + list(range(110, 120))
             + list(range(130, 136)) + [2] + list(range(136, 140)) + [203] + list(range(120, 130))
             + list(range(100, 110)) + list(range(60, 70)) + list(range(50, 60)) + list(range(90, 100)))
EYELID_TABLE = [18, 19, 25, 28, 29, 30, 35, 36, 39, 59, 65, 91, 95, 99, 105, 109, 125, 244]
# FurColor ctor 0x004511B0: s_Self 0x0063D7B8 (index -> fur colour), its inverse +0x28
# (0x0063D7E0), the five defaults +0x60 (GetStaticInfo's for traits 14..18)
FUR_SELF = [0, 1, 2, 3, 4, 5, 8, 9, 10, 11]
FUR_INV = [0] * 14
for _i, _v in enumerate(FUR_SELF):
    FUR_INV[_v] = _i
FUR_DEF = [0, 5, 2, 7, 1]
ANC_TRAITS = frozenset((1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21, 22))
N_TRAITS = 25
EYE_120 = EYE_TABLE.index(120)          # MixNumericAllele's static (43)


def c_div(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def draw100(rng):
    return (rng.rand() >> 2) % 100


def rand2(rng, lo, hi):
    """rand2 0x0046C0E0."""
    if hi - lo <= 0:
        return lo
    return lo + (rng.rand() >> 2) % (hi - lo + 1)


def static_info(t):
    """XPhenotype::GetStaticInfo 0x004516E0 -> (min, max, default)."""
    if t == 2:
        return 75, 160, 100
    if t == 12:
        return 0, 92, 46
    if t == 13:
        return 0, 17, 8
    if 14 <= t <= 18:
        return 0, 9, FUR_DEF[t - 14]
    if t in (19, 20):
        return 0, 100, 100
    if t == 23:
        return -20, 20, 0
    if t == 24:
        return -50, 30, 0
    return 0, -0x8000, 0


def get_info(t, n_anc):
    """XPhenotype::GetInfo 0x00451800 -> (EVal, min, max, default)."""
    if t in ANC_TRAITS:
        return 1, 0, max(n_anc - 1, 0), 0
    return (0,) + static_info(t)


def get_int_val(t, v):
    """XPhenotype::GetIntVal 0x00451260: the trait's value as the Linez takes it."""
    if t == 12:
        return EYE_TABLE[v]
    if t == 13:
        return EYELID_TABLE[v]
    if 14 <= t <= 18:
        return FUR_SELF[v]
    return v


# -- XPhenotype::GetTraitValueFromLnz ----------------------------------------------------------

_PAL = None


def palette():
    """g_PetzPalette's RGB (PORT: the BMP colour table, data palette.json)."""
    global _PAL
    if _PAL is None:
        import palette as P
        _PAL = [tuple(c[:3]) for c in P.load_bmp_palette()]
    return _PAL


def color_distance(a, b, pal):
    """XDrawPort::ColorDistance 0x004522D0: the sum of the squared RGB differences."""
    pa, pb = pal[a & 0xFF], pal[b & 0xFF]
    return sum((x - y) * (x - y) for x, y in zip(pa, pb))


def nearest_index(c, table, pal):
    """GetTraitValueFromLnz's search: the first entry of least distance, stopping at an exact one."""
    best_i, best = 0, color_distance(c, table[0], pal)
    if best <= 0:
        return 0
    for i in range(1, len(table)):
        d = color_distance(c, table[i], pal)
        if d < best:
            best_i, best = i, d
            if d <= 0:
                break
    return best_i


def _fur_ball(L, k):
    b = L.fur['traits'][k]['baseBall']
    return -1 if b is None else b


def trait_value_from_lnz(t, L, rng, pal):
    """XPhenotype::GetTraitValueFromLnz 0x004512B0(t, Linez).  Draws for t = 0xE..0x11 when the
    fur trait has no base ball and another has (the list's pick)."""
    if t == 12:
        return nearest_index(L.outlineColor[L.eyes['rightIris']], EYE_TABLE, pal)
    if t == 13:
        return nearest_index(L.eyelidColor[1], EYELID_TABLE, pal)
    if 14 <= t <= 18:
        if L.fur is None:
            return 0
        k = t - 14
        if _fur_ball(L, k) < 0:
            have = [i for i in range(5) if _fur_ball(L, i) >= 0]
            if have:
                k = have[(rng.rand() >> 2) % len(have)] if t < 18 else have[0]
        ball = _fur_ball(L, k)
        if ball < 0:
            return 0
        c = L.baseColor[ball]
        if 10 <= c < 150:
            c = ((c - 10) // 10 + 1) * 10            # ColorRampIndex 0x004306D0: the ramp's base
        if c == 244:
            return FUR_INV[2]
        return FUR_INV[(c - 10) // 10] if 10 <= c < 150 else FUR_INV[0]
    if t in (19, 20):
        if L.fur is None:
            return static_info(t)[2]
        v = L.fur['markingFactor' if t == 19 else 'spotFactor']
        return 100 if v is None else v                # XFurInfo ctor: +0x8C = +0x90 = 100
    if t == 23:
        return c_div(L.legExtension[0] + L.legExtension[1], 2)
    if t == 24:
        return L.bodyExtension
    return 0


def build_looks(g, classid, seed, L, rng, pal=None):
    """ConstructGenome's looks part (0x0053BD4F) with the adult Linez L: alleles 1, 3..11, 21, 22,
    2, then 12, 13, 14..18, 19, 20, 23, 24 (GetTraitValueFromLnz once each, its draws in order)."""
    import personality as PE
    pal = pal or palette()
    for i in (1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21, 22):
        g.set_both(2, i, PE.Allele.numeric(classid, seed, 100, 1, 0))
    g.set_both(2, 2, PE.Allele.numeric(L.defaultScales[0], 0, 100, 1, 0))
    for t in (12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24):
        g.set_both(2, t, PE.Allele.numeric(trait_value_from_lnz(t, L, rng, pal), 0, 100, 1, 0))


# -- the Linez library (the files LoadSexLinezFile reads) ----------------------------------------

def mem_hash(text):
    """FNV-1a 32 of the text's latin-1 bytes (the port's name for an in-memory Linez)."""
    h = 0x811C9DC5
    for b in text.encode('latin-1', 'replace'):
        h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return h


class LnzLib:
    """The breed LNZ files under res/ (relative paths 'Catz/Calico/LNZ/CA.lnz'), loaded with a seed
    (lnz.load: the [Default Linez File] chain, numBallz from the BHD)."""

    def __init__(self):
        self.resolver = LZ.Resolver()
        self.cache = {}

    def listing(self, d):
        p = os.path.join(LZ.RES, *d.split('/'))
        return sorted(os.listdir(p)) if os.path.isdir(p) else []

    def find_in(self, d, name):
        """The file of `d` named `name` (case-insensitive), else None."""
        u = name.upper()
        return next(('%s/%s' % (d, f) for f in self.listing(d) if f.upper() == u), None)

    def raw_first(self, rel):
        """Linez::LoadSexLinezFile's raw_<name> when it exists in the same directory."""
        d, f = rel.rsplit('/', 1)
        return self.find_in(d, 'RAW_' + f) or rel

    def load(self, rel, seed):
        key = (rel.upper(), seed & 0xFFFFFFFF)
        if key not in self.cache:
            _, lz, _, _ = LZ.load(os.path.join(LZ.RES, *rel.split('/')), seed, resolver=self.resolver)
            lz.port_path = rel
            lz.port_seed = seed & 0xFFFFFFFF
            self.cache[key] = lz
        return self.cache[key]

    def kitten_of(self, rel, L):
        """XPhenotype::CreateKittenFromAdult's file: GetKittenLnzFileName 0x00448A20 (the
        ancestor's directory + its [Little one]), raw_ first."""
        d = rel.rsplit('/', 1)[0]
        name = L.littleOne.replace('/', '\\').split('\\')[-1].strip()
        hit = self.find_in(d, name) if name else None
        return self.raw_first(hit or rel)


_LIB = None


def lib():
    global _LIB
    if _LIB is None:
        _LIB = LnzLib()
    return _LIB


def breed_looks_lnz(module):
    """The breed's ancestor / adult LNZ ("\\PtzFiles\\<Cat|Dog>\\<tag>\\<tag>.lnz", raw_ first):
    tools/breedgenome.py looks()['lnz']."""
    import personality as PE
    e = PE.breed_genome().get(module)
    return e['looks']['lnz'] if e else None


# -- LnzInfo::Mate ----------------------------------------------------------------------------

class GeneticsError(Exception):
    pass


def mix_numeric(t, a, b, rng):
    """XPhenotype::MixNumericAllele 0x00451590(t, a, b)."""
    v = a if draw100(rng) < 50 else b
    if t in (2, 0x13, 0x14, 0x17, 0x18):
        v = rand2(rng, a, b) if a < b else rand2(rng, b, a)
    elif t == 0xC:
        if (a < EYE_120) != (b < EYE_120):
            v = b if a < EYE_120 else a
        if draw100(rng) < 20:
            r = rand2(rng, 0, 10) - 5
            if r != 0:
                x = r + v
                if x != 0:
                    return max(0, min(92, x))
    return v


def _mix_allele(t, za, zb, rng):
    """0x00544650: traits 12..17, 19, 20 mutate (draw100 < 10: A[t] := Allele(rand2(min, max), 0,
    100, 1, 0), in the zygote); -> Allele(MixNumericAllele(t, A[t], B[t]), 0, 100, 1, 0)."""
    import personality as PE
    if t in (12, 13, 14, 15, 16, 17, 19, 20):
        if draw100(rng) < 10:
            lo, hi, _ = static_info(t)
            za[t].assign(PE.Allele.numeric(rand2(rng, lo, hi), 0, 100, 1, 0))
    return PE.Allele.numeric(mix_numeric(t, za[t].center(), zb[t].center(), rng), 0, 100, 1, 0)


class Phenotype:
    """XPhenotype: t[25] (+0 .. +0x60), the ancestor list (+0x64 smart pointer: the Linez), the
    seed +0x74; anc_breed: the breed-list index of each ancestor (0x005447C0's local)."""

    def __init__(self):
        self.t = [0] * N_TRAITS
        self.anc = []
        self.anc_breed = []
        self.seed = 0

    def set_trait(self, t, v):
        """XPhenotype::SetTrait 0x00451F50: clamped to GetInfo's range."""
        _, lo, hi, _ = get_info(t, len(self.anc))
        self.t[t] = max(lo, min(hi, v))

    def append_ancestor(self, rel, seed, lb, reseed):
        """XPhenotype::AppendAncestor 0x00451900: the ancestor of the same seed and file, else a
        new Linez (LoadSexLinezFile: raw_ first; LinezCache::SetupCache -> Randomize).  The name asked for
        is compared with the name loaded: a breed with a raw_ file (Alley Cat, Poodle) is never found, a
        new ancestor each time [ORIG-BUG OB-412].  (`rel` may be the raw_ file already: breed_looks_lnz)"""
        rel = lb.raw_first(rel)
        for i, a in enumerate(self.anc):
            if a.port_seed == seed & 0xFFFFFFFF and a.port_path.upper() == rel.upper() and '/RAW_' not in rel.upper():
                return i
        self.anc.append(lb.load(rel, seed))
        if reseed is not None:
            reseed()
        return len(self.anc) - 1

    def calculate_primary_breed(self):
        """XPhenotype::CalculatePrimaryBreed 0x00452020: among the geometry traits 3..10 the
        ancestor whose pet scale is nearest t[2] (first wins; 4 to start) -> t[1]."""
        t = self.t
        best = 4
        for i in range(3, 11):
            a, b = self.anc[t[i]], self.anc[t[best]]
            if a is not b and abs(a.defaultScales[0] - t[2]) < abs(b.defaultScales[0] - t[2]):
                best = i
        t[1] = t[best]

    def kitten(self, lb, reseed):
        """XPhenotype::CreateKittenFromAdult 0x00451DB0: the traits and the seed copied; each
        ancestor's kitten Linez (the same seed); t[2] = kit[t9].scale * t[2] * 100 / (adult[t9]
        .scale * 100) (C int division)."""
        k = Phenotype()
        k.t = list(self.t)
        k.seed = self.seed
        k.anc_breed = list(self.anc_breed)
        for a in self.anc:
            k.anc.append(lb.load(lb.kitten_of(a.port_path, a), a.port_seed))
            if reseed is not None:
                reseed()
        i9 = self.t[9]
        k.t[2] = c_div(k.anc[i9].defaultScales[0] * self.t[2] * 100, self.anc[i9].defaultScales[0] * 100)
        return k


def build_phenotype(za, zb, rng, downloads, lb, reseed):
    """0x005447C0(phenotype, zygote A's looks, zygote B's looks, breed&) -> (Phenotype, breed
    list [(class id, DLL path, module)], breed string)."""
    by_id = {d['id']: d for d in downloads}
    # 0x00544200: the class ids of the ancestor traits, A's then B's; a PetSprite of each (DLLNew: the
    # ctor's percentChance(5)).  _find 0x00544F80 gives the index or -1, and an id is left out only when
    # that is 0: every id but the first is in the list as often as it occurs [ORIG-BUG OB-410]
    ids = []
    for s in (za, zb):
        for t in range(2, N_TRAITS):
            if t in ANC_TRAITS:
                cid = s[t].center()
                if not ids or cid != ids[0]:
                    ids.append(cid)
    for cid in ids:
        if cid not in by_id:
            raise GeneticsError('FindBreedClassLoadInfo(%d): no such breed (error 4)' % cid)
        rng.rand()
    # 0x00544490: the ancestor traits from A or B (draw100 < 50 -> A), the numeric ones mixed
    mixed = [None] * N_TRAITS
    breed_idx = [-1] * N_TRAITS
    for t in range(2, N_TRAITS):
        if t in ANC_TRAITS:
            src = za[t] if draw100(rng) < 50 else zb[t]
            mixed[t] = src.copy()
            cid = mixed[t].center()
            breed_idx[t] = ids.index(cid) if cid in ids else -1
    for t in range(2, N_TRAITS):
        if t not in ANC_TRAITS:
            mixed[t] = _mix_allele(t, za, zb, rng)
    ph = Phenotype()
    for t in range(2, N_TRAITS):
        if t in ANC_TRAITS:
            d = by_id[mixed[t].center()]
            rel = breed_looks_lnz(d['module'])
            i = ph.append_ancestor(rel, mixed[t].spread, lb, reseed)
            while len(ph.anc_breed) < len(ph.anc):
                ph.anc_breed.append(-1)
            ph.anc_breed[i] = breed_idx[t]
            ph.set_trait(t, i)
        else:
            ph.set_trait(t, mixed[t].center())
    ph.calculate_primary_breed()
    # the library list: the primary ancestor's breed, then each ancestor's not yet listed
    order = [ph.anc_breed[ph.t[1]]] + [b for b in ph.anc_breed]
    breeds = []
    for b in order:
        cid = ids[b]
        if all(x[0] != cid for x in breeds):
            d = by_id[cid]
            breeds.append((cid, _dll_path(d), d['module']))
    breed = breeds[0][1].replace('/', '\\').split('\\')[-1]
    breed = breed[:breed.rfind('.')] if '.' in breed else breed
    return ph, breeds, breed


def _dll_path(d):
    """LoadInfo +0x202 (tools/adoption.py make_loadinfo)."""
    folder = 'Dogz' if d['dog'] else 'Catz'
    return '\\Resource\\%s\\%s%s' % (folder, d['breed'], '.dog' if d['dog'] else '.cat')


def mix_traits(ph, reseed):
    """XSex::MixTraits 0x00464AB0(phenotype) (tools/xsex.py) -> (the mixed Linez (xsex.Lz), its
    LNZ text: Linez::StreamOut 0x0044A100)."""
    import xsex as XS
    return XS.mix(ph, reseed)


def lnz_mate(rng, za, zb, u, downloads, lb=None, reseed=None):
    """LnzInfo::Mate 0x00543E40 after its first draw (u = +0x5A75C): the phenotype, the breed
    vslots 0x474 / 0x478 (no breed DLL overrides them: no-ops), DoLnzMate (the kitten phenotype,
    MixTraits adult then kitten), LnzInfo_BuildLibraryList(NULL) (a PetSprite per listed breed:
    the ctor's draw each).  za / zb: the zygote's looks chromosomes (A is mutated in place).
    -> {'linez_1e274', 'linez_3c4e8' (texts), 'u5a75c', 'clothing_list' (the library list),
    'breed' (the AncestryInfo breed), 'phenotype'}."""
    lb = lb or lib()
    ph, breeds, breed = build_phenotype(za, zb, rng, downloads, lb, reseed)
    ph.seed = u
    kit = ph.kitten(lb, reseed)
    adult = mix_traits(ph, reseed)[1]
    child = mix_traits(kit, reseed)[1]
    for _ in breeds:
        rng.rand()
    return {'linez_1e274': adult.encode('latin-1'),
            'linez_3c4e8': child.encode('latin-1'),
            'u5a75c': u, 'clothing_specs': b'\0' * 0xD04,
            'clothing_list': [(cid, p.encode('latin-1')) for cid, p, _ in breeds],
            'breed': breed, 'module': breeds[0][2], 'phenotype': ph, 'kitten': kit}


def newborn_lnz(module, text):
    """A mixed pet's LNZ name: one of its LnzInfo's Linez texts registered in lnz.MEM_LNZ as
    '<module>/LNZ/MIX<hash>.lnz' (None: no text)."""
    if isinstance(text, (bytes, bytearray)):
        text = bytes(text).decode('latin-1')
    if not text:
        return None
    name = 'MIX%08X.lnz' % mem_hash(text)
    LZ.MEM_LNZ[name.upper()] = text
    return '%s/LNZ/%s' % (module, name)


def pet_lnz(module, lnz):
    """The two LNZ names of a pet from its LnzInfo (LnzInfo::Load 0x00543B30) -> (adult, child): the
    texts +0x1E274 / +0x3C4E8 of a mixed pet (LnzInfo::Mate; served from memory), else the breed's
    file and None (the child: the adult's [Little one], tools/draw_pet.py load_growth); so too for the texts made
    from it in this session ('own', tools/petinit.py own_texts)."""
    import adoption as AD
    lnz = lnz if isinstance(lnz, dict) and not lnz.get('own') else {}
    return (newborn_lnz(module, lnz.get('linez_1e274')) or AD.breed_lnz(module),
            newborn_lnz(module, lnz.get('linez_3c4e8')))


def kit_name(adult, child):
    """Oberon.made's entry for a pet's drawer: the adult LNZ, '|' and the child's when it has its own."""
    return adult if child is None else adult + '|' + child


# -- Unicorn check ----------------------------------------------------------------------------

def _emu_linez(e, L, pal):
    """A Linez (0x1E274 bytes) in the emulator with the fields GetTraitValueFromLnz reads, its
    XFurInfo (+0x3214: +0 the Linez, +4 + 8k base balls, +0x8C / +0x90 the factors) and
    g_PetzPalette (0x0063ABB8: PALETTEENTRY) = pal."""
    import struct
    for i, c in enumerate(pal):
        e.write(0x0063ABB8 + 4 * i, bytes([c[0], c[1], c[2], 0]))
    a = e.alloc(0x1E274)
    e.w32(a + 0x8A8, L.eyes['rightIris'] & 0xFFFFFFFF)
    e.write(a + 0xE7D4, struct.pack('<512i', *L.outlineColor[:512]))
    e.write(a + 0xDFD4, struct.pack('<512i', *L.baseColor[:512]))
    e.w32(a + 0x35C4, L.eyelidColor[1] & 0xFFFFFFFF)
    e.w32(a + 0x118D8, L.bodyExtension & 0xFFFFFFFF)
    e.w32(a + 0x118E4, L.legExtension[0] & 0xFFFFFFFF)
    e.w32(a + 0x118E8, L.legExtension[1] & 0xFFFFFFFF)
    if L.fur is not None:
        f = e.alloc(0xB0)
        e.w32(f, a)
        for k in range(5):
            e.w32(f + 4 + 8 * k, _fur_ball(L, k) & 0xFFFFFFFF)
        for off, key in ((0x8C, 'markingFactor'), (0x90, 'spotFactor')):
            v = L.fur[key]
            e.w32(f + off, (100 if v is None else v) & 0xFFFFFFFF)
        e.w32(a + 0x3214, f)
    return a


def check(n=6):
    """The original's XPhenotype::MixNumericAllele 0x00451590 and GetTraitValueFromLnz
    0x004512B0 (every breed's looks LNZ, plus fur variants that make the list pick draw) under
    Unicorn against mix_numeric / trait_value_from_lnz: values and draws."""
    import copy
    import random
    from emu import Emu
    import personality as PE
    ok = True
    bad = 0
    rr = random.Random(5)
    # MixNumericAllele (thiscall on the XPhenotype; the 120 index is a lazily set static)
    cases = 0
    for seed in range(1, n + 1):
        e = Emu(seed=seed)
        ph = e.alloc(0x80)
        rng = PE.MsvcRand(seed)
        for _ in range(60):
            t = rr.choice([2, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24])
            lo, hi, _ = static_info(t)
            a, b = rr.randint(lo, hi), rr.randint(lo, hi)
            got = e.call_s(0x00451590, t, a, b, this=ph)
            want = mix_numeric(t, a, b, rng)
            cases += 1
            if got != want or e.holdrand != rng.s:
                bad += 1
                if bad < 5:
                    print('  MixNumericAllele(%d, %d, %d) seed %d: original %d, port %d' % (t, a, b, seed, got, want))
    print('  MixNumericAllele: %d cases, %d different' % (cases, bad))
    ok = ok and bad == 0
    # GetTraitValueFromLnz over the breeds' looks LNZ
    lb = lib()
    pal = palette()
    bad = cases = 0
    for module in sorted(PE.breed_genome()):
        L0 = lb.load(breed_looks_lnz(module), 1)
        variants = [L0]
        if L0.fur is not None:                      # fur traits without a base ball: the picks
            for drop in ([0], [1, 3], [0, 2, 4], [0, 1, 2, 3, 4]):
                v = copy.copy(L0)
                v.fur = copy.deepcopy(L0.fur)
                for k in drop:
                    v.fur['traits'][k]['baseBall'] = None
                variants.append(v)
        for L in variants:
            for seed in (1, 9):
                e = Emu(seed=seed)
                e.call(0x004511B0, this=0x0063D7B8)          # FurColor::FurColor (s_Self)
                a = _emu_linez(e, L, pal)
                rng = PE.MsvcRand(seed)
                for t in (12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24):
                    got = e.call_s(0x004512B0, t, a)
                    want = trait_value_from_lnz(t, L, rng, pal)
                    cases += 1
                    if got != want or e.holdrand != rng.s:
                        bad += 1
                        if bad < 5:
                            print('  GetTraitValueFromLnz(%d) %s: original %d, port %d' % (t, module, got, want))
    print('  GetTraitValueFromLnz: %d cases, %d different' % (cases, bad))
    ok = ok and bad == 0
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


# -- fixtures (tests/genetics.test.mjs: faithful/genetics.js against this) --------------------------

FIXTURE_PAIRS = [('Catz/Calico', 'Catz/Siamese', 7), ('Catz/Calico', 'Catz/Siamese', 9),
                 ('Catz/Alley_Cat', 'Catz/Persian', 3), ('Catz/Bunny', 'Catz/Tabby', 11),
                 ('Dogz/Bulldog', 'Dogz/Poodle', 5), ('Dogz/Chihuahua', 'Dogz/Great_Dane', 2),
                 ('Dogz/Pig', 'Dogz/Dalmatian', 4)]
FIXTURE = os.path.join(LZ.ROOT, 'fixtures', 'genetics', 'cases.json')
MIX_FIXTURE = os.path.join(LZ.ROOT, 'fixtures', 'genetics', 'mix.json')


def fixture_case(mother, father, seed, dls, lb):
    """Both parents' looks chromosomes (build_looks, LNZ seeds seed / seed + 1, each on its own
    stream), the zygote (tools/breeding.py make_zygote) and lnz_mate on MsvcRand(seed + 2), each
    reseed() setting the stream to 4242 + its count."""
    import breeding as BR
    import personality as PE
    gs = []
    looks = []
    for i, m in enumerate((mother, father)):
        d = next(x for x in dls if x['module'] == m)
        g = PE.Genome()
        r = PE.MsvcRand(seed + i)
        build_looks(g, d['id'], seed + i, lb.load(breed_looks_lnz(m), seed + i), r)
        gs.append(g)
        looks.append([[a.value, a.spread] for a in g.a[2]] + [r.s])
    rng = PE.MsvcRand(seed + 2)
    z = BR.make_zygote(rng, gs[1], gs[0])
    n = [0]

    def reseed():
        n[0] += 1
        rng.s = 4242 + n[0]
    r = lnz_mate(rng, z.a[2], z.b[2], 99, dls, lb, reseed)
    ph = r['phenotype']
    return {'mother': mother, 'father': father, 'seed': seed, 'looks': looks,
            'zygote_a': [[a.value, a.spread] for a in z.a[2]], 't': ph.t,
            'anc': [[a.port_path, a.port_seed] for a in ph.anc], 'anc_breed': ph.anc_breed,
            'breed': r['breed'], 'module': r['module'],
            'library': [[c, p.decode('latin-1')] for c, p in r['clothing_list']],
            'adult': r['linez_1e274'].decode('latin-1'), 'child': r['linez_3c4e8'].decode('latin-1'),
            'reseeds': n[0], 'rng': rng.s, 'draws': rng.draws, '_ph': ph, '_kit': r['kitten']}


def write_fixture():
    import json
    import shell as SH
    dls = SH.Downloads(2).petz
    lb = lib()
    cases = [{k: v for k, v in fixture_case(m, f, s, dls, lb).items() if not k.startswith('_')}
             for m, f, s in FIXTURE_PAIRS]
    os.makedirs(os.path.dirname(FIXTURE), exist_ok=True)
    with open(FIXTURE, 'w', encoding='utf-8') as fh:
        json.dump(cases, fh)
    print('wrote %s (%d cases)' % (FIXTURE, len(cases)))
    # XSex::MixTraits of random phenotypes (tools/xsex.py random_phenotypes: adult and kitten)
    import xsex as XS
    mixes = []
    cache = {}
    for name, ph, kit in XS.random_phenotypes(16, seed=3):
        for tag, p in (('adult', ph), ('kitten', kit)):
            mixes.append({'name': '%s %s' % (name, tag), 't': p.t, 'seed': p.seed,
                          'anc': [[a.port_path, a.port_seed] for a in p.anc],
                          'text': XS.mix(p, None, cache)[1]})
    with open(MIX_FIXTURE, 'w', encoding='utf-8') as fh:
        json.dump(mixes, fh)
    print('wrote %s (%d mixes)' % (MIX_FIXTURE, len(mixes)))
    return 0


# -- self-test --------------------------------------------------------------------------------

def main():
    import argparse
    import personality as PE
    import shell as SH
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--mother', default='Catz/Calico')
    ap.add_argument('--father', default='Catz/Siamese')
    ap.add_argument('--seed', type=int, default=7)
    ap.add_argument('--check', action='store_true', help='Unicorn: the original vs the port')
    ap.add_argument('--fixture', action='store_true', help='write ' + os.path.relpath(FIXTURE, LZ.ROOT))
    args = ap.parse_args()
    if args.check:
        return check()
    if args.fixture:
        return write_fixture()
    dls = SH.Downloads(2).petz
    lb = lib()
    gs = []
    for i, m in enumerate((args.mother, args.father)):
        d = next(x for x in dls if x['module'] == m)
        g = PE.Genome()
        s = args.seed + i
        L = lb.load(breed_looks_lnz(m), s)
        build_looks(g, d['id'], s, L, PE.MsvcRand(s))
        gs.append(g)
        print(m, 'looks A', [a.value for a in g.a[2]])
    import breeding as BR
    rng = PE.MsvcRand(args.seed)
    z = BR.make_zygote(rng, gs[1], gs[0])
    r = lnz_mate(rng, z.a[2], z.b[2], 77, dls, lb)
    ph = r['phenotype']
    print('traits', ph.t)
    print('ancestors', [(a.port_path, a.port_seed) for a in ph.anc])
    print('breed', r['breed'], 'library', r['clothing_list'])
    print(r['linez_3c4e8'].decode('latin-1')[:200])
    assert len(EYE_TABLE) == 93 and EYE_120 == 43
    print('ok')


if __name__ == '__main__':
    sys.exit(main())
