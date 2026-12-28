"""Back Yard.env: the blinds (BACKYARD_BLINDS) and three leaf clusters (BACKYARD_LEAF_A/B/C), all
exe class Sprite_Prop (DLL subclass vtable 0x10005C3C overrides only the dtor; the Host
sub-object keeps Sprite_Prop's exe vtable 0x005A2874, so their RunUpdate is
Sprite_Prop::RunUpdate 0x00563F30).  They wait in the Crib host until the area's RunUpdate
0x100015F0 Starts them (Sprite_Prop::Start 0x00564030 moves them in), play their groups and go
back to the Crib (Sprite_Prop::Reset 0x005645D0).

The other Host-vtable "overrides" tools/dllvtbl.py --host lists here are false matches:
vtable 0x10005624 (Sprite_Util, the DistantDog target) +0/+8 = 0x10003410 / 0x100034C0 is an
XDLink unlink and a scalar deleting dtor (the 12 dwords before 0x10005624 are not its Host
vtable: the Sprite_Util ctor keeps the exe's 0x005A2FB4, RunUpdate = AlpoSprite::RunUpdate);
0x10005C08 (+4/+8 XDLink thunks) is not 0x10005C3C's Host vtable either.  The lairs
(Sprite_Lair::RunUpdate 0x0057A220) only FixRects.  0x10002C90 (all three leaves
Start(4 + rand%3), no rand otherwise) is never referenced: dead code.

Area fields (run.vars) are named aNNN by their offset in the area object.

The exe's Sprite_Prop code is in scenebeh/_engine.py (shared with Beach).
"""
from scenebeh._engine import PLAYPEN, area_sound, prop_init, prop_run_update, prop_start


def pc(run, n):
    """The inlined percent test (rand()>>2) % 100 < n (same draw as percentChance 0x00520D10)."""
    return run.percent_chance(n)


class Prop:
    """A Sprite_Prop of this area: InitProp(id, libs, path, groups, timed, holdMin, holdRange)."""
    ARGS = (2, False, 0, 0)

    def __init__(self, run, p):
        prop_init(p, *self.ARGS)

    def update(self, run, p):
        prop_run_update(run, p)


class Blinds(Prop):
    """InitTempAlpo 0x10002A97: InitProp(.., 2, true, 140, 420); area +0x90C."""
    ARGS = (2, True, 140, 420)


class Leaf(Prop):
    """InitTempAlpo 0x10002B16 / 0x10002B95 / 0x10002C14: InitProp(.., 2, false, 0, 0);
    area +0x910 / +0x914 / +0x918."""
    ARGS = (2, False, 0, 0)


PROPS = {'blinds': Blinds, 'leafA': Leaf, 'leafB': Leaf, 'leafC': Leaf}
SLOTS = {'a90C': 'blinds', 'a910': 'leafA', 'a914': 'leafB', 'a918': 'leafC'}


def start(run, field, n):
    sid = SLOTS[field]
    if sid in run.props:
        prop_start(run, run.props[sid], n)


def pan(run):
    """RealInitArea 0x10002689: percentChance(50) ? rand2(-90, -50) : rand2(50, 90)."""
    return run.rand2(-90, -50) if pc(run, 50) else run.rand2(50, 90)


def init(run):
    """A first visit on its own (no session): RealInitArea at tick0."""
    init_area(run)


def init_temp_alpo(run):
    """InitTempAlpo 0x100029F0: the four props (the scene JSON's), new at each visit, no rand();
    KillTempAlpo 0x10002C60 deletes them.  The ambient-sound state stays as the last visit left it."""


def init_area(run):
    """RealInitArea 0x100023C0 after the lairs (0x1000264F..0x100027A9), once, when the area is
    made at start-up: the ambient-sound state."""
    v = run.vars
    v['a91C'] = pc(run, 25)                  # birds chirping
    v['a91D'] = pc(run, 5)                   # sound 0x10D loop, timer a920, pan a924
    v['a920'] = 0
    v['a924'] = pan(run)
    v['a92C'] = 0
    v['a928'] = pc(run, 5)                   # sound 0x111 loop, timer a92C, pan a930
    v['a930'] = pan(run)
    v['a938'] = 0
    v['a934'] = pc(run, 5)                   # sound 0x113 loop, timer a938, pan a93C
    v['a93C'] = pan(run)
    v['a940'] = pc(run, 5)                   # sounds 0x10E..0x110 at pan -90
    v['a948'] = run.tick + 0x690             # butterfly timer
    v['a941'] = pc(run, 5)                   # distant dog barking 0x102..0x107, pan a944
    v['a944'] = pan(run)
    import areagoals
    areagoals.register_back_yard(run)        # 0x100028C9


def loop_sound(run, on, timer, panf, idx, period):
    """The three looping ambiences (0x10001711, 0x100017B3, 0x1000184F): while on, every
    `period` ticks a sound and a 90 % chance to go on; while off, 2 % x 2 % to start."""
    v = run.vars
    if v[on]:
        if v[timer] < run.tick:
            v[timer] = run.tick + period
            v[on] = pc(run, 90)
            area_sound(run, idx, 0, 100, v[panf], 0)
    else:
        v[on] = pc(run, 2) and pc(run, 2)


def update(run):
    """Area RunUpdate 0x100015F0 (after Area::RunUpdate 0x005272C0), every 14th tick."""
    if run.tick % 14:
        return
    v = run.vars
    if v['a91C']:                                                    # birds
        if pc(run, 30):
            r = run.rand() >> 2
            area_sound(run, 0xF0 + r % 13, 0, 100, run.rand2(-100, 100), 0)
        elif pc(run, 10):
            r = run.rand() >> 2
            area_sound(run, 0xFD + r % 5, 0, 100, run.rand2(-100, 100), 0)
        v['a91C'] = pc(run, 90)
    else:
        v['a91C'] = pc(run, 3)
    loop_sound(run, 'a934', 'a938', 'a93C', 0x113, 0x70)
    loop_sound(run, 'a928', 'a92C', 'a930', 0x111, 0x9A)
    loop_sound(run, 'a91D', 'a920', 'a924', 0x10D, 0x70)
    if v['a940']:                                                    # 0x100018E9
        if pc(run, 20):
            v['a940'] = pc(run, 95)
            area_sound(run, 0x10E + (run.rand() >> 2) % 3, 0, 100, -90, 0)
    else:
        v['a940'] = pc(run, 2) and pc(run, 2)
    if v['a941']:                                                    # distant dog 0x1000197D
        if pc(run, 20):
            v['a941'] = pc(run, 95)
            area_sound(run, 0x102 + (run.rand() >> 2) % 6, 0, 100, v['a944'], 0)
            if pc(run, 50):
                run.event(None, 'petEvent', 0xD, 'distantDog')       # PushEventToAllPetz(0xD, +0x950)
    else:
        v['a941'] = pc(run, 2) and pc(run, 2)
    if pc(run, 25):                                                  # 0x10001A4E: the props
        if pc(run, 1):                                               # a gust: sound + leaves
            area_sound(run, 0x10B + (run.rand() >> 2) % 2, 0, 100, 0, 0)
            start(run, 'a910', 4 + (run.rand() >> 2) % 3)
            start(run, 'a914', 4 + (run.rand() >> 2) % 3)
            start(run, 'a918', 4 + (run.rand() >> 2) % 3)
        elif pc(run, 1):
            r = run.rand() >> 2
            area_sound(run, 0x109 + r % 2, 0, 100, run.rand2(-100, 100), 0)
        elif pc(run, 1):
            area_sound(run, 0x108, 0, 100, run.rand2(-100, 100), 0)
        elif pc(run, 2) and pc(run, 2):
            area_sound(run, 0x112, 0, 100, run.rand2(-100, 100), 0)
        if pc(run, 1):                                               # 0x10001BEC
            start(run, 'a90C', 1)
        elif pc(run, 1):
            start(run, 'a910', 2 + (run.rand() >> 2) % 3)
        elif pc(run, 1):
            start(run, 'a914', 2 + (run.rand() >> 2) % 3)
        elif pc(run, 1):
            start(run, 'a918', 2 + (run.rand() >> 2) % 3)
    if v['a948'] < run.tick:                                         # butterfly 0x10001CB0
        v['a948'] = run.tick + run.rand2(30, 200) * 14
        if pc(run, 5):
            if butterflies(run) < run.rand2(2, 3):                   # GetHostSize first
                spawn_butterfly(run)


def butterflies(run):
    """Host::GetHostSize(area, AdjMatch, 0) 0x0053D960 (0x10001DC9): Match::CountMatch over the
    area's children (to-be-deleted ones skipped) with the AdjMatch built at 0x10001D62..0x10001DAD
    = (adj 2 == 3): the butterflies in the area."""
    import spritesearch as SS
    m = SS.AdjMatch(SS.M_ALL, [(2, SS.T_EQ, 3)])
    return m.count_match(run.area)


def spawn_butterfly(run):
    """0x10001E6B: XDownload::DLLNew(2, "\\Resource\\Toyz\\Flowers.toy", 1) (Sprite_BFly
    'Butterfly', tools/toybeh/Flowers.py: its ctor draws 3) and dynamic_cast<ToySprite *>, then
    a point just outside the playpen g_ShlGlobals+0x2AC (right +0x2B4, bottom +0x2B8); InitToy(1,
    NULL) (vslot 0x2DC), SetDrawPoint (vslot 0x38), Oberon::MoveAlpoToHere(toy, -1) 0x0054A5D0.
    Shared shape: Adoption Center 0x10001B2B."""
    t = run.dll_new('Flowers', 1)
    pp = PLAYPEN
    if (run.rand() >> 2) % 2:
        x = pp[2] + 10 if (run.rand() >> 2) % 2 else -10
        y = (run.rand() >> 2) % pp[3]
    else:
        x = (run.rand() >> 2) % pp[2]
        y = pp[3] + 10 if (run.rand() >> 2) % 2 else -10
    run.init_toy(t, True)
    run.place_toy(t, x, y)
    return t


MAKES_TOYS = ['Flowers']


# tools/gen_sceneanim_fixtures.py cases
# (The Stick, a ToySprite3D, reseeds rand() from the clock when it is made, before the area's init:
# tick0, not the seed, chooses what happens.)
FIXTURES = [
    # the blinds start at tick 233, a gust (sound 0x10B / 0x10C, the three leaves) at 499
    {'name': 'seed 3 (blinds, gust)', 'ticks': 1500, 'seed': 3, 'tick0': 144},
    # the distant dog barks at 529, 655, 725, 795, 837, 1243
    {'name': 'seed 2 (distant dog)', 'ticks': 2000, 'seed': 2, 'tick0': 114},
    # a butterfly flies in at 1686
    {'name': 'seed 10 (butterfly)', 'ticks': 2000, 'seed': 10, 'tick0': 175},
    {'name': 'seed 19 catz only', 'ticks': 2000, 'seed': 19, 'tick0': 5000, 'product': 1},
    # tools/toybeh/Flowers.py: a butterfly flies in at 1681 and picks the cursor each time (0x10001DFF)
    {'name': 'seed 92 butterfly picks the cursor', 'ticks': 2800, 'seed': 92, 'tick0': 208},
    # one flies in, picks the Watering Can (one of the area's toys, 0x10001D76) and sits on it from 2618 on (0x10001A8B)
    {'name': 'seed 58 butterfly lands on the watering can', 'ticks': 2800, 'seed': 58, 'tick0': 246},
]
