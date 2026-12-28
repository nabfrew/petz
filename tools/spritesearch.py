#!/usr/bin/env python3
"""The sprite-search layer the pet brain uses to find toys, pets and other sprites
(docs/reverse-engineering/notes/spritesearch.md): the Match family, Host::GetHostList, and the CharacterSprite search /
geometry vslots, over the port's scene model (tools/sceneanim.py SceneRun).

  python tools/spritesearch.py [--scene Family_Room] [--lnz Catz/Calico/LNZ/CA.lnz] [--seed 1]
      -> self-test: GetAllToys' list, MyGet1AlpoByAdj queries, GetOtherPetSprites

The tree (VERIFIED by disassembly):
  root = [0x00643AD0] = g_Oberon (0x00643AC0) + 0x10, the current Area (its Host base is at offset
  0).  Its Host list (+0x110 data, +0x114 count) is the area's children in Host order = the port's
  run.area.  Any AlpoSprite whose Host sub-object (+0x3430) was InitHost'ed (+0x3438 = Host+8 = 1)
  is itself a host: pets (InitPetSprite 0x0054CF90: InitHost(EOpen 3, slotted, 1 slot) = what the
  pet holds), toy hosts (Coal Bag / treat dish EOpen 1, Circus Cannon EOpen 3: t['vars']['hosted']).

Sprites in the port: prop dicts, toy dicts ('toy' in s, s['vars']['adj']), pet dicts ('pet' in s,
s['pet'] = petsprite.PetSprite).  Sprite arguments are those dicts; None = NULL; the strings
'cursor' / 'case' are petbrain's CURSOR / CASE tokens.
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.append(HERE)

CURSOR = 'cursor'      # g_CursorSprite 0x00643548 (petbrain.CURSOR)
CASE = 'case'          # g_Case_ptr 0x00643E2C (petbrain.CASE)

# EMatch (Match +0xC)
M_ALL, M_ANY, M_NONE = 0, 1, 2
# ETest (AdjMatch::Test 0x00546AF0)
T_EQ, T_GE, T_LE, T_NE, T_NEAR10, T_NEAR20 = 0, 1, 2, 3, 4, 5
# EType (adj 0): InitAlpoSprite(info, EType) 0x00520FA0 = SetAdjValue(0, EType)
TYPE_PET, TYPE_DOOR, TYPE_TOY = 0, 2, 6
# EChrz (adj 1): InitPetSprite SetAdjValue(1, EChrz); InitMouseSprite 0x00547780 SetAdjValue(1, 2)
CHRZ_CAT, CHRZ_DOG, CHRZ_MOUSE = 0, 1, 2
ADJ_N = 0x40           # PORT: the adj array length (+0x3AC8..) is not needed beyond the indices used

# GetHostList flags
F_SLOTS = 1            # this host only; a slotted host (+0x109) keeps a NULL per unmatched slot
F_ALL = 2              # recursive, every child, into every child that is a host
F_OPEN = 4             # recursive by EOpen (+0x10C): 0 nothing, 1 the last child only, >= 2 all
F_AREAS = 8            # recursive, only through hosts whose EOpen == 3
F_CLEAR = 0x10         # clear `out` first (then removed from the flags passed down)

# PORT: the EOpen each toy-host DLL passes to Host::InitHost (the toy dicts do not record it)
TOY_HOST_EOPEN = {'Coal Bag': 1, 'Olive Treat Dish': 1, 'Circus Cannon': 3}


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def s32(v):
    v &= 0xFFFFFFFF
    return v - (1 << 32) if v & 0x80000000 else v


# ----------------------------------------------------------------------------- sprite predicates
def is_pet(sp):
    """GetIsPetz (vslot 0x10): PetSprite::GetIsPetz 0x0054C2E0 true."""
    return isinstance(sp, dict) and 'pet' in sp


def is_chrz(sp):
    """GetIsChrz (vslot 0xC): CharacterSprite 0x00547390 true (pets and mice)."""
    return is_pet(sp) or (isinstance(sp, dict) and sp.get('mouse', False))


def is_toy(sp):
    """GetIsToyz (vslot 0x20): XSprite 0x0045D110 false, ToySprite true."""
    return isinstance(sp, dict) and 'toy' in sp


def is_mouse(sp):
    """GetIsMice (vslot 0x1C): MouseSprite 0x005474E0 true (tools/mice.py)."""
    return isinstance(sp, dict) and sp.get('mouse', False)


def is_clot(sp):
    """GetIsClot (vslot 0x24): Sprite_Clot_* 0x00573F20 true (tools/clothes.py init_clot)."""
    return isinstance(sp, dict) and 'clot' in sp.get('vars', {})


def is_basket_like(sp):
    """IsBasketLike (vslot 0x244): AlpoSprite 0x00520BB0. PORT: the toys' overrides are not
    recorded; a toy may set vars['basket']."""
    return isinstance(sp, dict) and bool(sp.get('vars', {}).get('basket', False))


def should_be_deleted(sp):
    """GetShouldIBeDeleted (vslot 0x68) XSprite 0x0045D460; set by SetShouldIBeDeleted (0x6C)."""
    return bool(sp.get('vars', {}).get('delete', False))


def get_adj(sp, i):
    """AlpoSprite::GetAdjValue (vslot 0x18C) 0x00520730: +0x3AC8[i].  The AlpoSprite ctor sets the
    array to -1; toys: InitAlpoSprite adj0 = 6 + their InitToyExtraCode; pets: InitPetSprite
    0x0054CF90: adj0 = 0 (InitAlpoSprite(info, 0)), adj1 = EChrz, adj7 = 0x10 (cat) / 0x12 (dog).
    Props: InitAlpoSprite's EType and the DLL's SetAdjValue calls (the scene JSON's `alpo`,
    sceneanim.init_alpo); a sprite without an array reads -1."""
    if is_pet(sp):
        adj = sp['vars'].get('adj')
        if adj is None:
            adj = pet_adj(sp)
        return adj[i]
    adj = sp.get('vars', {}).get('adj')
    if adj is None:
        return -1
    return adj[i] if i < len(adj) else -1


def pet_adj(s):
    """The adj values InitPetSprite 0x0054CF90 gives a pet (cached in s['vars']['adj'])."""
    adj = [-1] * ADJ_N
    sp = s['pet'].species                    # 1 cat, 2 dog (XBallz species)
    chrz = CHRZ_CAT if sp == 1 else CHRZ_DOG
    adj[0] = TYPE_PET
    adj[1] = chrz
    adj[7] = 0x10 if chrz == CHRZ_CAT else 0x12      # 0x0054D016..0x0054D02E: EChrz 1 -> 0x12, 0 -> 0x10
    adj[21], adj[22] = 50, 0                 # the AlpoSprite ctor's end 0x0052055D (gravity percent, floor offset)
    s['vars']['adj'] = adj
    return adj


def sprite_id(sp):
    """AlpoSprite +0x3698 (a short).  PORT: the port's ids are strings; a numeric id may be kept in
    s['sid']."""
    return sp.get('sid')


# ----------------------------------------------------------------------------- the Match family
class Match:
    """Match (vtable 0x0059A790; bases XSmartObject, XDLink): +0 vtable, +4/+8 the XDLink
    (self-linked), +0xC EMatch.  Match::Match 0x0047C690.  vtable: +0xC ScreenAlpo, +0x10 Clone,
    +0x14 Test(AlpoSprite *, int), +0x18 GetTestSize (ManyMatch and subclasses)."""

    def __init__(self, kind=M_ALL):
        self.kind = kind                         # +0xC

    def test(self, sp, i):
        """Match::Test 0x0047C6E0: true."""
        return True

    def screen_alpo(self, sp):
        """Match::ScreenAlpo 0x00545980: NULL for NULL or a sprite to be deleted; EMatch 2
        inverts Test(sp, 0); every other EMatch takes it as is."""
        if sp is None or should_be_deleted(sp):
            return None
        t = self.test(sp, 0)
        if self.kind == M_NONE:
            return None if t else sp
        return sp if t else None

    def screen_list(self, lst, keep_nulls=False):
        """Match::ScreenList(pfvector &, bool) 0x005459D0 (and its XTSmartPtr overload 0x00545B50):
        keep_nulls: every entry replaced by ScreenAlpo(entry) in place, -> the count; else the
        entries that pass, in order, -> the new count.  (Empty list: 0.)"""
        if not lst:
            return 0
        if keep_nulls:
            lst[:] = [self.screen_alpo(sp) for sp in lst]
            return len(lst)
        lst[:] = [sp for sp in lst if self.screen_alpo(sp) is not None]
        return len(lst)

    def screen_list_into(self, src, dst, keep_nulls=False):
        """The two-list ScreenList overloads 0x00545D50..0x00546460 (src const -> dst).  TBD: read
        as the in-place form writing into dst; not called by the ported code."""
        lst = list(src)
        self.screen_list(lst, keep_nulls)
        dst[:] = lst
        return len(dst)

    def count_match(self, lst):
        """Match::CountMatch 0x00546700 / 0x00546750: entries whose ScreenAlpo is not NULL."""
        return sum(1 for sp in lst if self.screen_alpo(sp) is not None)


class PetzMatch(Match):
    """vtable 0x00599538; Test 0x00454F40 = sp->GetIsPetz (vslot 0x10)."""

    def test(self, sp, i):
        return is_pet(sp)


class ChrzMatch(Match):
    """vtable 0x0059D534; Test 0x0052EBE0 = sp->GetIsChrz (vslot 0xC)."""

    def test(self, sp, i):
        return is_chrz(sp)


class MiceMatch(Match):
    """vtable 0x0059A774; Test 0x0047C840 = sp->GetIsMice (vslot 0x1C)."""

    def test(self, sp, i):
        return is_mouse(sp)


class ToyzMatch(Match):
    """vtable 0x0059DB0C; Test 0x0053E1D0 = sp->GetIsToyz (vslot 0x20)."""

    def test(self, sp, i):
        return is_toy(sp)


class ClotMatch(Match):
    """vtable 0x005A1DDC; Test 0x00561130 = sp->GetIsClot (vslot 0x24)."""

    def test(self, sp, i):
        return is_clot(sp)


class BaskMatch(Match):
    """vtable 0x0059D550; Test 0x00531480 = sp->IsBasketLike (vslot 0x244)."""

    def test(self, sp, i):
        return is_basket_like(sp)


class DoorMatch(Match):
    """vtable 0x0059AD08 (ctor 0x004A2100); Test 0x004A21E0 = GetAdjValue(0) == 2."""

    def test(self, sp, i):
        return get_adj(sp, 0) == TYPE_DOOR


class LiveMatch(Match):
    """vtable 0x005A3AEC; +0x10 an adopted-pet index; Test 0x00546C70 = GetIsPetz and
    GetMyAdoptedPetIndex(1) (vslot 0x8F8) == +0x10.  PORT: the index is s['vars']['adopted']."""

    def __init__(self, index, kind=M_ALL):
        super().__init__(kind)
        self.index = index

    def test(self, sp, i):
        return is_pet(sp) and sp['vars'].get('adopted') == self.index


class GUIDMatch(Match):
    """GUIDMatch::Test 0x00546C40: +0x10 a short array; sprite id (+0x3698) == ids[i]."""

    def __init__(self, ids, kind=M_ALL):
        super().__init__(kind)
        self.ids = list(ids)

    def test(self, sp, i):
        return sprite_id(sp) == self.ids[i]


class ManyMatch(Match):
    """vtable 0x0059A87C (ctor 0x004CB120); Test 0x00490B80 true, GetTestSize 0x00490B90 = 1."""

    def get_test_size(self):
        return 1

    def screen_alpo(self, sp):
        """ManyMatch::ScreenAlpo 0x005467A0: n = GetTestSize(); NULL / to-be-deleted -> NULL;
        EMatch 0: every Test(sp, i) true (n = 0: sp); 1: some Test true (n = 0: NULL);
        2: no Test true (n = 0: sp); any other EMatch: NULL.  Tests stop at the first decider."""
        n = self.get_test_size()
        if sp is None or should_be_deleted(sp):
            return None
        if self.kind == M_ALL:
            for i in range(n):
                if not self.test(sp, i):
                    return None
            return sp
        if self.kind == M_ANY:
            for i in range(n):
                if self.test(sp, i):
                    return sp
            return None
        if self.kind == M_NONE:
            for i in range(n):
                if self.test(sp, i):
                    return None
            return sp
        return None


class AdjMatch(ManyMatch):
    """vtable 0x0059A85C (ctor 0x004CB140, size 0x34): +0x10 pfvector<EAdj> (count +0x14),
    +0x1C pfvector<ETest>, +0x28 pfvector<int> values.  GetTestSize 0x00490D80 = +0x14."""

    def __init__(self, kind=M_ALL, terms=()):
        super().__init__(kind)
        self.adjs, self.tests, self.values = [], [], []
        for t in terms:
            self.append(*t)

    def append(self, adj, test, value):
        """AdjMatch::Append(EAdj, ETest, int) 0x004C11A0 (GetAllToys / MyGet1AlpoByAdj append the
        three vectors inline the same way)."""
        self.adjs.append(adj)
        self.tests.append(test)
        self.values.append(value)

    def get_test_size(self):
        return len(self.adjs)

    def test(self, sp, i):
        """AdjMatch::Test 0x00546AF0: d = GetAdjValue(adj[i]) vs value[i]: 0 ==, 1 >=, 2 <=,
        3 !=, 4 |d - v| < 10, 5 |d - v| < 20; any other ETest false."""
        a = get_adj(sp, self.adjs[i])
        v = self.values[i]
        t = self.tests[i]
        if t == T_EQ:
            return a == v
        if t == T_GE:
            return a >= v
        if t == T_LE:
            return a <= v
        if t == T_NE:
            return a != v
        if t == T_NEAR10:
            return abs(s32(a - v)) < 10
        if t == T_NEAR20:
            return abs(s32(a - v)) < 20
        return False


class MaxiMatch(ManyMatch):
    """vtable 0x0059E20C: +0x10 Match *[] (count +0x14 = GetTestSize 0x005469F0);
    Test 0x005469D0 = subs[i]->ScreenAlpo(sp) != NULL."""

    def __init__(self, subs, kind=M_ALL):
        super().__init__(kind)
        self.subs = list(subs)

    def get_test_size(self):
        return len(self.subs)

    def test(self, sp, i):
        return self.subs[i].screen_alpo(sp) is not None


# ----------------------------------------------------------------------------- the Host tree
class Host:
    """A Host as GetHostList sees it: +8 byte 'initialised' (InitHost sets it; GetHostList
    recurses into a child only when the child's Host+8 is set), +0x109 slotted (InitHost's bool),
    +0x10C EOpen, +0x110/+0x114 the child array (a live list: the port's own lists)."""

    def __init__(self, children, eopen, slotted=False, owner=None):
        self.children = children
        self.eopen = eopen
        self.slotted = slotted
        self.owner = owner


def area_host(run):
    """The root [0x00643AD0] = g_Oberon+0x10, the current Area: run.area (InitHost(EOpen 3);
    DownloadArea::RealInitArea -> Host::InitHost 0x0053CC90)."""
    return Host(run.area, 3, False, 'area')


def the_case(run):
    """g_Case_ptr 0x00643E2C: the case (tools/petcase.py Case) wherever it is.  In the Adoption Center `run.case` is
    None, but the case is only in the area before it (GetMoveCase 0x10001220 false).  None: a run without one."""
    c = getattr(run, 'case', None)
    return c if c is not None else getattr(getattr(run, 'session', None), 'case', None)


def host_of(sp, run=None):
    """sp's Host sub-object (+0x3430) when it was InitHost'ed (+0x3438), else None.
    Pets and mice: InitHost(3, true, 1) - one slot, what it holds (s['vars']['held_slot'], kept by
    tools/hold.py: AttachSprite's MoveAlpoToHost, DetachSprites' MoveAlpoToHere);
    toy hosts: t['vars']['hosted'] with the EOpen of TOY_HOST_EOPEN (PORT);
    'case': the case sprite's host (PORT: run.case['hosted'] when the run models one)."""
    if sp is None:
        return None
    if sp == CASE:
        case = the_case(run)
        if case is None:
            return None
        sp = case.s                                # tools/petcase.py Case
    if not isinstance(sp, dict):
        return None
    if is_pet(sp) or is_mouse(sp):
        import hold
        return Host(hold.held_slot(sp), 3, True, sp)
    v = sp.get('vars', {})
    if 'hosted' in v:
        return Host(v['hosted'], v.get('eopen', TOY_HOST_EOPEN.get(sp.get('toy'), 3)),
                    v.get('slotted', False), sp)
    return None


def get_host_list(host, out, match, flags, run=None):
    """Host::GetHostList(pfvector<AlpoSprite *> &, Match const &, int) 0x0053D220; the
    XTSmartPtr overload 0x0053D760 and the cdecl wrappers 0x0048B340 / 0x00514860 / 0x005325E0
    run it into a temporary and append the result (same entries, same order).
    -> the number of entries appended.  `host`: a Host, or a sprite (its host_of)."""
    if not isinstance(host, Host):
        host = host_of(host, run)
        if host is None:
            return 0
    if flags & F_CLEAR:
        flags ^= F_CLEAR
        out.clear()
    start = len(out)
    kids = host.children
    if not kids:
        return 0

    def sub(child):
        h = host_of(child, run)
        if h is not None:                          # child+0x3438 (its Host+8)
            get_host_list(h, out, match, flags, run)

    if flags & F_ALL:
        i = 0
        while i < len(kids):                        # count re-read each pass
            c = kids[i]
            if c is not None:
                if match.screen_alpo(c) is not None:
                    out.append(c)
                sub(kids[i])
            i += 1
        return len(out) - start
    if flags & F_OPEN:
        if host.eopen == 1:
            # 0x0053D38D: i = count-1, then `i++` while arr[i] == NULL (the loop counts the wrong
            # way: an empty last slot walks past the array).  PORT: stops at the end instead.
            i = len(kids) - 1
            while i < len(kids) and kids[i] is None:
                i += 1
            if i >= len(kids):
                return len(out) - start
            c = kids[i]
            if match.screen_alpo(c) is not None:
                out.append(c)
            sub(c)
            return len(out) - start
        if host.eopen < 2:
            return 0
        i = 0
        while i < len(kids):
            c = kids[i]
            if c is not None:
                if match.screen_alpo(c) is not None:
                    out.append(c)
                sub(kids[i])
            i += 1
        return len(out) - start
    if flags & F_AREAS:
        if host.eopen != 3:
            return 0
        i = 0
        while i < len(kids):
            c = kids[i]
            if c is not None:
                if match.screen_alpo(c) is not None:
                    out.append(c)
                sub(kids[i])
            i += 1
        return len(out) - start
    if host.slotted and flags & F_SLOTS:
        for c in list(kids):
            out.append(match.screen_alpo(c))       # NULL kept per slot
        return len(out) - start
    for c in list(kids):
        if match.screen_alpo(c) is not None:
            out.append(c)
    return len(out) - start


# ----------------------------------------------------------------------------- the pet's vslots
def _pet(b):
    """b: a petbrain.Brain (or anything with .pet = petsprite.PetSprite)."""
    return b.pet


def _run(b):
    return b.pet.run


def _resolve_host(b, host):
    if host is None:
        return None
    if host == CASE:
        return host_of(CASE, _run(b))
    return host if isinstance(host, Host) else host_of(host, _run(b))


def _pets_held(b, out, match):
    """GetAllToys / MyGet1AlpoByAdj, host == NULL tail: every pet directly in the area
    (PetzMatch, flags 0; wrapper 0x005325E0), then each pet's own Host list (flags 0)."""
    run = _run(b)
    pets = []
    get_host_list(area_host(run), pets, PetzMatch(M_ALL), 0, run)
    for p in pets:
        get_host_list(host_of(p, run), out, match, 0, run)


def all_toys_match(extra):
    """GetAllToys' AdjMatch (EMatch 0, AND): adj0 == 6, adj2 != 0x10, adj2 != 0x1C, and with
    `extra` (its 4th arg) adj2 != 0x21, adj8 <= 0x63."""
    m = AdjMatch(M_ALL, [(0, T_EQ, TYPE_TOY), (2, T_NE, 0x10), (2, T_NE, 0x1C)])
    if extra:
        m.append(2, T_NE, 0x21)
        m.append(8, T_LE, 0x63)
    return m


def get_all_toys(b, recurse=False, host=None, out=None, extra=False, append=False):
    """CharacterSprite::GetAllToys(bool, AlpoSprite *, pfvector<XTSmartPtr> &, bool, bool)
    0x0052F780 (vslot 0x388).  host NULL: GetHostList(area, flags recurse ? 2 : 0), then every
    pet's held list (flags 0, whatever `recurse`: with recurse a held toy comes twice, once from
    the recursion into the pet and once from the pet loop); else GetHostList(host's Host, flags).
    Unless `append`, out is cleared; then the non-NULL entries are appended.  -> out (the
    original returns out.count).  No rand()."""
    if out is None:
        out = []
    run = _run(b)
    m = all_toys_match(extra)
    tmp = []
    flags = F_ALL if recurse else 0
    if host is None:
        get_host_list(area_host(run), tmp, m, flags, run)
        _pets_held(b, tmp, m)
    else:
        h = _resolve_host(b, host)
        if h is not None:
            get_host_list(h, tmp, m, flags, run)
    if not append:
        out.clear()
    out.extend(sp for sp in tmp if sp is not None)
    return out


def my_get1_alpo_by_adj(b, recurse, host, *terms):
    """CharacterSprite::MyGet1AlpoByAdj(bool, AlpoSprite *, ...) 0x0052F450 (vslot 0x384,
    __cdecl varargs): (EAdj, ETest, int) triples up to EAdj -1 (here: the triples, flat or as
    tuples) build an AdjMatch (EMatch 0, AND).  host NULL: area (flags recurse ? 2 : 0) + every
    pet's held list (flags 0); else the host's list.  -> list[(rand() >> 2) % n] (one rand()),
    NULL without a draw when nothing matches."""
    flat = []
    for t in terms:
        flat.extend(t if isinstance(t, (tuple, list)) else (t,))
    m = AdjMatch(M_ALL)
    i = 0
    while i < len(flat) and flat[i] != -1:
        m.append(flat[i], flat[i + 1], flat[i + 2])
        i += 3
    run = _run(b)
    lst = []
    flags = F_ALL if recurse else 0
    if host is None:
        get_host_list(area_host(run), lst, m, flags, run)
        _pets_held(b, lst, m)
    else:
        h = _resolve_host(b, host)
        if h is not None:
            get_host_list(h, lst, m, flags, run)
    if not lst:
        return None
    return lst[(b.rng.rand() >> 2) % len(lst)]      # rand() >= 0: C % == Python %


def get_other_pet_sprites(b, out=None, kind=-1):
    """CharacterSprite::GetOtherPetSprites(pfvector<XTSmartPtr<CharacterSprite>> &, EChrz)
    0x00531C50 (vslot 0x424): kind -1: PetzMatch, else AdjMatch(adj1 == kind) (any sprite with
    that EChrz: 0 cat, 1 dog, 2 mouse), over the area recursively (flags 2); every hit but this
    pet appended to out (NOT cleared).  -> (out.count != 0, out).  No rand()."""
    if out is None:
        out = []
    run = _run(b)
    m = PetzMatch(M_ALL) if kind == -1 else AdjMatch(M_ALL, [(1, T_EQ, kind)])
    lst = []
    get_host_list(area_host(run), lst, m, F_ALL, run)
    me = _pet(b).s
    out.extend(sp for sp in lst if sp is not me)
    return len(out) != 0, out


def get_other_suitable_pet(b):
    """CharacterSprite::GetOtherSuitablePet(XTSmartPtr<CharacterSprite> &, EChrz) 0x00531EA0
    (vslot 0x428): GetOtherPetSprites(-1) (the EChrz argument is not used); if any: +0x3CE4 when
    it is set and GetIsPetz, else the first whose GetIsDependent (vslot 0x138 -> PetzInfo::
    GetIsDependent 0x00556D40) is false; else NULL."""
    ok, lst = get_other_pet_sprites(b, [], -1)
    if not ok:
        return None
    f = getattr(b, 'f3CE4', None)
    if f is not None and is_pet(f):
        return f
    for sp in lst:
        br = getattr(sp['pet'], 'brain', None)
        if br is None or not br.get_is_dependent():
            return sp
    return None


def get_sprite_ptr_from_generic_type(b, tok):
    """CharacterSprite::GetSpritePtrFromGenericType(EScriptSpriteToken) 0x0052FBA0:
    tok >= 100: the pet in g_PetSpriteList (0x00643B0C, count 0x00643B10) whose id (+0x3698) == tok;
    0..6 through the table 0x0052FD08: 1 g_CursorSprite, 2 g_Case_ptr, 3 GetOtherSuitablePet;
    0, 4..6 and negatives NULL.  PORT: the pet list = the pets in run.area, ids from s['sid']."""
    if tok >= 100:
        for sp in _run(b).area:
            if is_pet(sp) and sprite_id(sp) == tok:
                return sp
        return None
    if tok == 1:
        return CURSOR
    if tok == 2:
        return CASE
    if tok == 3:
        return get_other_suitable_pet(b)
    return None


# -- the case / shelf: run.case is a tools/petcase.py Case when the run has one ----------------
def is_shelf_here(b):
    """CharacterSprite::IsShelfHere0 0x0052ED60 (vslot 0x354): g_Case_ptr set and
    dynamic_cast<Area>(case->+0x3B68 host) == [0x00643AD0], the case is in the current area."""
    case = getattr(_run(b), 'case', None)
    return bool(case is not None and case.in_area())


def is_shelf_minimized(b):
    """IsShelfMinimized0 0x0052ED30 (vslot 0x350): IsShelfHere0 and g_Case+0x3C68 (Case Size) == 0."""
    if not is_shelf_here(b):
        return False
    return _run(b).case.size == 0


def is_sprite_in_shelf(b, sp):
    """IsSpriteInShelf1 0x0052ECA0 (vslot 0x34C): a mouse: its StateMachine (+0x3D08) state ==
    1 (tools/mice.py); else IsShelfHere0 and dynamic_cast<AlpoSprite>(sp->+0x3B68) == g_Case_ptr."""
    if sp is not None and is_mouse(sp):
        return sp.get('vars', {}).get('mouse_state') == 1
    if not is_shelf_here(b):
        return False
    if sp is None or not isinstance(sp, dict):
        return False
    return any(q is sp for q in _run(b).case.s['vars']['hosted'])


def cursor_rect(b):
    """g_CursorSprite's draw rect (+0x140): sceneanim.SceneRun.cursor_rect, put on the cursor
    (g_ShlGlobals+0x2F8 / +0x2FC) every frame by PetModule::DoDrawFrame 0x0056F3C0 (a 0-size rect)."""
    r = getattr(_run(b), 'cursor_rect', None)
    return list(r) if r is not None else [0, 0, 0, 0]


def _cursor_point(b):
    """g_CursorSprite's draw point (XSprite::GetDrawPoint 0x0045D180: its rect's centre): the
    cursor of this frame (sceneanim.SceneRun.cursor_point)."""
    r = cursor_rect(b)
    return cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)


def draw_point(sp):
    """XSprite::GetDrawPoint 0x0045D180 (vslot 0x34): the rect's centre, C division (a scene
    sprite dict, or one of the pet's point sprites, locomote.PointSprite)."""
    r = sp['rect'] if isinstance(sp, dict) else sp.rect
    return cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)


def _shelf_icon_point(b):
    """The minimized shelf's point: g_ShlGlobals+0x274 and +0x30 set -> g_Case_ptr's draw point, else that of
    g_Adpt_ptr 0x00643D94, which nothing reaches: a minimized shelf is one in the current area, and the case is
    never in the Adoption Center (+0x274 == 0)."""
    return draw_point(_run(b).case.s)


def get_sprite_location(b, sp):
    """CharacterSprite::GetSpriteLocation1 0x0052E630 (vslot 0x31C): g_EmptySprite (None)
    -> (0, 0), its draw rect being empty (NULL would be this pet's point: nothing asks about NULL); a sprite in the shelf while it is minimized -> the shelf icon's point; else the
    sprite's draw point."""
    if sp is None:
        return (0, 0)
    if is_sprite_in_shelf(b, sp) and is_shelf_minimized(b):
        return _shelf_icon_point(b)
    if sp == CURSOR:
        return _cursor_point(b)
    return draw_point(sp)


def get_distance_to_sprite(b, sp):
    """CharacterSprite::GetDistanceToSprite1 0x0052E550 (vslot 0x318): a = location(sp),
    c = location(this pet) (GetSpriteLocation1(this)); d = fsqrt(fild(dx*dx + dy*dy), int32);
    rounded half up (ftol truncation, +1 when the fraction >= 0.5); 0 when d == 0."""
    a = get_sprite_location(b, sp)
    c = get_sprite_location(b, _pet(b).s)
    dx, dy = a[0] - c[0], a[1] - c[1]
    q = s32(dx * dx + dy * dy)
    if q < 0:
        return 0      # PORT: sqrt of a negative int32 is NaN in the original (|d| > 46340 only)
    d = math.sqrt(q)
    if d > 0:
        i = int(d)
        return i if d - i < 0.5 else i + 1
    return 0


def get_sprite_draw_rect(b, sp):
    """CharacterSprite::GetSpriteDrawRect1 0x0052E920 (vslot 0x32C): g_EmptySprite (None) -> its
    empty rect (NULL would be g_CursorSprite's: nothing asks about NULL); the cursor -> cursor_rect (0-size); in the minimized shelf -> the icon point +-10; else
    the sprite's draw rect (+0x140)."""
    if sp is None:
        return [0, 0, 0, 0]
    if sp == CURSOR:
        return cursor_rect(b)
    if is_sprite_in_shelf(b, sp) and is_shelf_minimized(b):
        x, y = _shelf_icon_point(b)
        return [x - 10, y - 10, x + 10, y + 10]
    return list(sp['rect'])


def am_i_overlapping_with_sprite(b, sp):
    """CharacterSprite::AmIOverlappingWithSprite1 0x0052F240 (vslot 0x374): me = GetDrawRect
    (vslot 0x28), r = GetSpriteDrawRect1(sp); overlap iff r.l < me.r and r.t < me.b and
    r.r > me.l and r.b > me.t (strict)."""
    me = _pet(b).s['rect']
    r = get_sprite_draw_rect(b, sp)
    return r[0] < me[2] and r[1] < me[3] and r[2] > me[0] and r[3] > me[1]


def control_sprite(sp):
    """ScriptSprite::GetControlSprite 0x0045D510 (vslot 0x100): +0x32FC, the sprite this pet (or
    mouse) holds: s['vars']['held'] (goalexec's SetControlSprite / EndControlSprite keep it)."""
    return sp.get('vars', {}).get('held')


def get_sprite_holding_this(b, sp):
    """GetSpriteHoldingThis 0x005267C0 (cdecl): the cursor itself, or a sprite whose GetGrabbing
    (vslot 0x220, +0x3C40) is the cursor -> g_CursorSprite; else the first pet directly in the
    area (PetzMatch, flags 0) whose GetControlSprite is sp; else NULL.
    PORT: the user's grab is b.user_grab_sprite."""
    if sp == CURSOR:
        return CURSOR
    if sp is not None and sp is getattr(b, 'user_grab_sprite', None):
        return CURSOR
    pets = []
    run = _run(b)
    get_host_list(area_host(run), pets, PetzMatch(M_ALL), 0, run)
    for p in pets:
        if control_sprite(p) is sp:
            return p
    return None


def get_sprite_holding_sprite(b, sp):
    """GetSpriteHoldingSprite1 0x0052F180 (vslot 0x340): NULL -> NULL, else GetSpriteHoldingThis."""
    return None if sp is None else get_sprite_holding_this(b, sp)


def get_what_this_sprite_is_holding(b, sp):
    """CharacterSprite::GetWhatThisSpriteIsHolding1 0x0052F1A0 (vslot 0x344): the cursor ->
    AlpoSprite::s_UserGrab_ptr (0x00643204); a pet (IsThisAPet 0x00520C80) or a mouse
    (IsThisAMouse 0x00520CA0) -> its GetControlSprite; else NULL."""
    if sp == CURSOR:
        return getattr(b, 'user_grab_sprite', None)
    if isinstance(sp, dict) and (is_pet(sp) or is_mouse(sp)):
        return control_sprite(sp)
    return None


def host_sprite_of(b, sp):
    """dynamic_cast<AlpoSprite *>(sp->+0x3B68): the sprite whose Host list holds sp (None when
    it is in an Area).  The port has no back pointer: searched, hosts inside hosts too (a treat in the bag a
    pet carries, or in one on the shelf)."""
    run = _run(b)
    todo = list(run.area) + list(getattr(run, 'crib', []))
    case = the_case(run)
    if case is not None and not any(q is case.s for q in todo):         # the case away: its shelf holds what it holds
        todo.append(case.s)
    while todo:
        q = todo.pop(0)
        h = host_of(q, run)
        if h is not None:
            if any(c is sp for c in h.children):
                return q
            todo += [c for c in h.children if c is not None]
    return None


def toy_beh(run, sp):
    """The toy's behaviour object, for the virtuals its DLL overrides (None: nobody runs it here)."""
    if not is_toy(sp):
        return None
    if getattr(run, 'props', {}).get(sp['id'], sp) is not sp:            # a shelf toy of another run: ids are per run
        for r in [run.session.crib_run, *run.session.runs()] if getattr(run, 'session', None) is not None else ():
            if any(t is sp for t in r.toys):
                return r.beh.get(sp['id'])
        return None
    return getattr(run, 'beh', {}).get(sp['id'])


def flying(run, sp):
    """GetNonGrabbableFlyingSprite (vslot 0x268): false but for the three toys whose DLL answers true, the
    butterfly, the hermit crab and the desert tortoise (tools/dllvtbl.py over Toyz/*.toy): their class's
    `non_grabbable_flying`."""
    return bool(getattr(toy_beh(run, sp), 'non_grabbable_flying', False))


def get_speed(run, sp):
    """AlpoSprite::GetSpeed 0x00520CC0 (vslot 0x280): the double +0x3BD8.  Three toys' DLLs answer a constant: the
    butterfly and Surprise's bubble 1.0, the red toy car 10.0 (their class's get_speed)."""
    if sp == CURSOR:
        c = getattr(getattr(run, 'session', None) or run, 'cursor_sprite_state', None)
        return c.vars.get('s3BD8', 0.0) if c else 0.0       # tools/cursorsprite.py get_speed; not made yet: 0
    if not isinstance(sp, dict):
        return 0.0
    b = toy_beh(run, sp)
    if hasattr(b, 'get_speed'):
        return b.get_speed(run, sp)
    return float(sp.get('vars', {}).get('s3BD8', 0.0))


def is_sprite_in_strong_container(b, sp):
    """CharacterSprite::IsSpriteInStrongContainer1 0x0052EF40 (vslot 0x360): where nobody can get at it.  NULL, or
    held by a pet: false.  A mouse: its state is 1.  Else true when it can neither be grabbed (GetGrabable, +0x3667)
    nor is a flying sprite; in the minimized shelf; rooted; an ornament (adj 2 == 10) that does not hang on the tree
    (+0x3C74); in a host that is not an Area and whose EOpen (+0x353C) is 0, or in any such host when this pet's own
    adj 2 is 0x10, a hole (never: 0x0052F088 asks `this`, not the host) [ORIG-BUG OB-390].  No draws."""
    if sp is None:
        return False
    if is_pet(get_sprite_holding_this(b, sp)):
        return False
    if is_mouse(sp):
        return sp.get('vars', {}).get('mouse_state') == 1
    d = isinstance(sp, dict)
    v = sp.get('vars', {}) if d else {}
    # GetGrabable: CursorSprite's ctor (0x00533442) and those of the props (Sprite_Prop 0x00563BB6, ...) clear +0x3667
    if not v.get('f3667', sp != CURSOR and (not d or is_pet(sp) or is_toy(sp))) and not flying(_run(b), sp):
        return True
    host = host_sprite_of(b, sp) if d else None
    case = getattr(_run(b), 'case', None)
    if case is not None and host is case.s and is_shelf_minimized(b):
        return True
    if v.get('rooted', False) or (d and get_adj(sp, 2) == 10 and not v.get('s3C74', False)):
        return True
    return host is not None and (host_of(host, _run(b)).eopen == 0 or get_adj(_pet(b).s, 2) == 0x10)


def is_sprite_in_container(b, sp):
    """CharacterSprite::IsSpriteInContainer1 0x0052EEA0 (vslot 0x35C): NULL false; held by a pet
    (GetSpriteHoldingThis is Petz) false; in the Host list of a non-pet AlpoSprite true; else
    sp->GetRooted() (vslot 0x264; AlpoSprite 0x00520C50 false, PORT: vars['rooted'])."""
    if sp is None or not isinstance(sp, dict):
        return False
    h = get_sprite_holding_this(b, sp)
    if isinstance(h, dict) and is_pet(h):
        return False
    owner = host_sprite_of(b, sp)
    if owner is not None and not is_pet(owner):
        return True
    return bool(sp.get('vars', {}).get('rooted', False))


def do_i_know_of_sprite(b, sp):
    """Personality::DoIKnowOfSprite(XTSmartPtr const &) 0x004CD690: NULL false; else over the
    pet's acquaintance records (PetSprite+0x4B74 -> +0x5BB7C: +0xC data, +0x10 count, 0x24 each):
    a pet matches its GUID (+0x39B8, UuidEqual with record+0x10), anything else its GetClassID
    (vslot 0x188) == record+0x20 (a short).  PORT: b.known = [('guid', g) | ('class', id)], and a
    sprite's guid / class id from s['vars']['guid'] / ['class_id']; no records -> False."""
    if sp is None:
        return False
    v = sp.get('vars', {}) if isinstance(sp, dict) else {}
    for kind, val in getattr(b, 'known', []):
        if is_pet(sp):
            if kind == 'guid' and v.get('guid') == val:
                return True
        elif kind == 'class' and v.get('class_id') == val:
            return True
    return False


# ----------------------------------------------------------------------------- self-test
def _ident(sp):
    if sp is None:
        return None
    return sp if isinstance(sp, str) else sp['id']


def main(argv):
    import argparse
    import sceneanim as SA
    import scene as S
    ap = argparse.ArgumentParser()
    ap.add_argument('--scene', default='Family_Room')
    ap.add_argument('--lnz', default='Catz/Calico/LNZ/CA.lnz')
    ap.add_argument('--lnz2', default='Dogz/Bulldog/LNZ/BD.lnz')
    ap.add_argument('--seed', type=int, default=1)
    a = ap.parse_args(argv)
    run = SA.SceneRun(a.scene, None, a.seed)
    pet = run.add_pet(os.path.join(S.ROOT, 'res', a.lnz), [5], (512, 600))
    other = run.add_pet(os.path.join(S.ROOT, 'res', a.lnz2), [5], (300, 560)) if a.lnz2 else None
    for _ in range(3):
        run.step()

    class B:                                    # a Brain stand-in: .pet, .rng
        pass
    b = B()
    b.pet, b.rng = pet, run.rng

    print('area (Host order):', [s['id'] for s in run.area])
    toys = get_all_toys(b)
    print('GetAllToys(false, NULL):', [_ident(t) for t in toys])
    print('  adj0/adj2/adj8:', [(get_adj(t, 0), get_adj(t, 2), get_adj(t, 8)) for t in toys])
    print('GetAllToys(true, NULL, extra):', [_ident(t) for t in get_all_toys(b, True, None, extra=True)])
    print('GetAllToys(false, case):', [_ident(t) for t in get_all_toys(b, False, CASE)])
    for q in ([(0, T_EQ, TYPE_TOY)], [(0, T_EQ, TYPE_TOY), (2, T_EQ, 0x2D)],
              [(0, T_EQ, TYPE_PET)], [(1, T_EQ, CHRZ_DOG)], [(0, T_EQ, 99)]):
        s0 = run.rng.s
        r = my_get1_alpo_by_adj(b, False, None, *q, -1)
        print('MyGet1AlpoByAdj%s -> %s (rand %s)' % (q, _ident(r), 'drawn' if run.rng.s != s0 else 'none'))
    ok, lst = get_other_pet_sprites(b)
    print('GetOtherPetSprites(-1):', ok, [_ident(s) for s in lst])
    print('GetOtherPetSprites(dog):', [_ident(s) for s in get_other_pet_sprites(b, None, CHRZ_DOG)[1]])
    print('GetOtherPetSprites(cat):', [_ident(s) for s in get_other_pet_sprites(b, None, CHRZ_CAT)[1]])
    print('GetSpritePtrFromGenericType(3):', _ident(get_sprite_ptr_from_generic_type(b, 3)))
    for t in toys[:3] + ([other.s] if other else []):
        print('  %-28s dist %4d overlap %s container %s' % (
            t['id'], get_distance_to_sprite(b, t), am_i_overlapping_with_sprite(b, t),
            is_sprite_in_container(b, t)))
    # GetHostList flags over a toy host (Coal Bag / treat dish keep an item, EOpen 1)
    for t in run.toys:
        h = host_of(t, run)
        if h is not None:
            print('host %s EOpen %d children %s' % (t['id'], h.eopen, [_ident(c) for c in h.children]))
    out = []
    for fl in (0, F_ALL, F_OPEN, F_AREAS):
        n = get_host_list(area_host(run), out, Match(M_ALL), fl | F_CLEAR, run)
        print('GetHostList(area, Match, %#x): %d' % (fl, n))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
