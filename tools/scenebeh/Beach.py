"""Beach.env: three clouds (Sprite_Clds, vtable 0x1000569C, Host RunUpdate 0x10001DF0), the
plane (Sprite_Plns, vtable 0x10005A28, Host RunUpdate 0x100023B0) and the ocean wave
(Sprite_Wave, a Sprite_Prop, vtable 0x10005EE4, Host RunUpdate 0x10001120).  All three wait in
the Crib until the area's RunUpdate 0x10002800 Starts them (vslot 0x2E0).

Clouds and plane drift with AlpoSprite::SmoothPolarOffset (vslot 0x2CC) by (speed +0x3BD8,
angle +0x3BE0) every tick and go back to the Crib once their rect leaves the playpen; clouds
advance a frame every 5th tick, the plane never (no UpdateFilmstripAndRect: it shows the
group's first frame).  The wave plays one Prop group (Sprite_Prop::RunUpdate) and is then Reset
to the Crib; at its middle frame it may wash a toy ashore.

Area fields (run.vars) aNNN = area offset: a90C ambient birds, a910 surf-sound timer, a914 wave
timer, a918 drift direction (clouds right when set, the plane the other way), a91C cloud
countdown, a920 plane countdown.
"""
import math

from scenebeh._engine import (PLAYPEN, area_sound, cdiv, choice, cmod, get_draw_point, prop_init,
                              prop_run_update, prop_start, set_draw_point, smooth_polar_offset)

from scenebeh.Back_Yard import pc

CLOUD_GROUPS = ('PropA', 'PropB', 'PropC')            # table 0x10008144
CLOUD_Z = (1000, 2000, 3000)                          # 0x100055D8: z = -50000 - this
CLOUD_SPEED = (1.2, 0.8, 0.4)                         # 0x100055E8
PLANE_GROUPS = ('PropA', 'PropB', 'PropC', 'PropD')   # 0x10008150
PLANE_SPEED = (2.0, 1.6)                              # 0x10005600
PI = math.pi                                          # 0x100088B8 = 0x100055C0, set by 0x10001010
SKY = (0, 0, 1024, 75)                                # GetAdjRegion(6): SetAdjRegion 0x10002C18


def out_of_playpen(p):
    """The test after GetDrawRect (0x10001E68): not (l < pp.r, t < pp.b, r > pp.l, b > pp.t)."""
    r, pp = p['rect'], PLAYPEN
    return not (r[0] < pp[2] and r[1] < pp[3] and r[2] > pp[0] and r[3] > pp[1])


def sky_rect(run):
    """Start's first draw: (rand()>>2) % GetAdjRegion(6).count picks one of its rects; the
    Beach's region 6 has one (0x10002C18)."""
    run.rand()
    return SKY


class Drifter:
    """Fields both drifting classes share: the ctor leaves speed/angle 0 and the SmoothPolarOffset
    remainders 0 (AlpoSprite ctor 0x005204B0..0x005204DB)."""

    def __init__(self, run, p):
        p['vars'].update(s3BD8=0.0, s3BE0=0.0, s3BE8=0.0, s3BF0=0.0)


class Cloud(Drifter):
    """Sprite_Clds: ctor 0x10001BB0 (group index +0x3C68 = 0), Init 0x10001CF0 (no group, no
    rect: Crib only)."""

    def __init__(self, run, p):
        super().__init__(run, p)
        p['vars']['h838'] = 0

    def start(self, run, p, right):
        """Start(bool right) 0x10001EE0 (area +0x918)."""
        R = sky_rect(run)
        if run.in_area(p):
            return
        v, fp, st = p['vars'], p['player'], p['strip']
        k = (run.rand() >> 2) % 2 if run.percent_chance(50) else (run.rand() >> 2) % 3
        v['h838'] = k
        p['z'] = -50000 - CLOUD_Z[k]
        p['flag'] = True
        fp.reset(False)
        name = CLOUD_GROUPS[k]
        i = st.comment_index(name)
        if i >= 0:
            fp.jump_cut(i)
        fp.push_group(name)
        b = st.bounds(i)
        h = cdiv(b[3], 2)
        m = cmod(run.rand() >> 2, R[3] - h)
        dx = R[0] - b[2] if right else R[2] - b[0]      # just off the left / right edge
        dy = m - h
        p['rect'] = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]
        v['s3BD8'] = cmod(run.rand() >> 2, 40) * 0.01 + CLOUD_SPEED[k]
        v['s3BE0'] = 0.0 if right else PI
        p['frame'] = fp.cur
        run.move_to_area(p)

    def update(self, run, p):
        """RunUpdate 0x10001DF0."""
        v, fp = p['vars'], p['player']
        if fp.empty():
            fp.push_group(CLOUD_GROUPS[v['h838']])
        smooth_polar_offset(p, v['s3BD8'], v['s3BE0'])
        if out_of_playpen(p):
            run.move_to_crib(p)                                   # MoveAlpoToHost(Crib)
        if run.tick % 5 == 0:
            run.update_filmstrip_and_rect(p)


class Plane(Drifter):
    """Sprite_Plns: ctor inlined at 0x10002EF0, Init 0x100022D0 (Crib only)."""

    def start(self, run, p, fast, right):
        """Start(bool fast, bool right) 0x10002450; the area passes (percentChance-style 50 %,
        +0x918 == 0).  Group (right ? 0 : 2) + !fast (0x10002530), speed 2.0 / 1.6."""
        R = sky_rect(run)
        if run.in_area(p):
            return
        v, fp, st = p['vars'], p['player'], p['strip']
        p['z'] = -50000
        p['flag'] = True
        fp.reset(False)
        name = PLANE_GROUPS[(0 if right else 2) + (not fast)]
        i = st.comment_index(name)
        if i >= 0:
            fp.jump_cut(i)
        fp.push_group(name)
        b = st.bounds(i)
        m = cmod(run.rand() >> 2, R[3] - b[3])
        dx = R[0] - b[2] if right else R[2] - b[0]
        p['rect'] = [b[0] + dx, b[1] + m, b[2] + dx, b[3] + m]
        v['s3BD8'] = cmod(run.rand() >> 2, 40) * 0.01 + PLANE_SPEED[0 if fast else 1]
        v['s3BE0'] = 0.0 if right else PI
        p['frame'] = fp.cur
        run.move_to_area(p)

    def update(self, run, p):
        """RunUpdate 0x100023B0: no filmstrip update."""
        v = p['vars']
        smooth_polar_offset(p, v['s3BD8'], v['s3BE0'])
        if out_of_playpen(p):
            run.move_to_crib(p)


TOYS = {  # 0x10001454..0x10001537: the washed-up toy
    'driftwood': 'Driftwood', 'fishbone': 'Fish Bone', 'boomerang': 'Red Boomerang',
    'leftovers': 'Plate of Leftovers', 'catz': 'Catz Plush', 'dogz': 'Dogz Plush',
    'red': 'Red Shell', 'white': 'White Shell', 'crab': 'Hermit Crab', 'purple': 'Purple Shell'}


def inside(r, q):
    """Every corner of rect r in rect q, edges included (the jl / jg pairs at 0x100016C5..
    0x10001718 and 0x100017C7..0x10001812)."""
    return (q[0] <= r[0] <= q[2] and q[1] <= r[1] <= q[3] and q[0] <= r[2] <= q[2]
            and q[1] <= r[3] <= q[3])


class Wave:
    """Sprite_Wave: ctor inlined at 0x10002FE0, InitProp(id, libs, Beach_Waves.flm, 2, false,
    0, 0) (0x100030DD); h878 (+0x3CA8) the middle frame; h87C XDLink (+0x3CAC, its sprite h888
    = +0x3CB8) the toy being dragged out to sea, h88C / h890 its draw point, h894 its sink speed,
    h898 its draw point y - rect top (sprite offset = h + 0x3430)."""

    def __init__(self, run, p):
        prop_init(p, 2, False, 0, 0)
        v = p['vars']
        v['h878'] = 0
        v['h888'] = None
        v['h88C'] = v['h890'] = v['h894'] = v['h898'] = 0

    def start(self, run, p):
        """Start(1) 0x10001AA0: Sprite_Prop::Start, then the middle frame, then a new draw
        point (also when Sprite_Prop::Start returned because the wave was still in the area)."""
        prop_start(run, p, 1)
        v, fp, st = p['vars'], p['player'], p['strip']
        v['h878'] = fp.cur + cdiv(st.comment_count(fp.cur), 2)
        pp = PLAYPEN
        x = (run.rand() >> 2) % (pp[2] - pp[0])                     # no left offset
        m = 50 if run.percent_chance(25) else 25
        y = max(500, pp[3]) + (run.rand() >> 2) % m
        set_draw_point(p, x, y)
        p['xs_erase'] = True                    # 0x10001B91: XSprite +0x13D = 1 (tools/xstage.py)
        run.update_filmstrip_and_rect(p)

    def update(self, run, p):
        """Host RunUpdate 0x10001120: Sprite_Prop::RunUpdate; every 14th tick the pets
        (GetIsPetz, vslot 0x10) whose rect overlaps the wave's get event 0xE (vslot 0x77C, (0xE,
        wave, g_EmptySprite)); at the middle frame the wash (0x1000128D); then every tick the
        drag (0x1000199C).  g_ShlGlobals+0x360 % 14 == 0 (0x10001179): GetHostList(g_Oberon+0x10,
        Match, 0) (0x10003BB0), per sprite in list order: GetIsPetz and wave.left < pet.right,
        wave.top < pet.bottom, wave.right > pet.left, wave.bottom > pet.top (vslot 0x28 rects,
        0x10001208..0x1000122D) -> pet PushEvent(0xE, wave, g_EmptySprite) (0x10001243).  Logged
        as run.event(wave, 'pushEvent', 0xE, pet id); which queues it
        (tools/petsensors.py deliver_scene_event).  No draws."""
        import spritesearch as SS
        prop_run_update(run, p)
        if run.tick % 14 == 0:
            lst = []
            SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), 0, run)
            w = p['rect']
            for sp in lst:
                if SS.is_pet(sp):
                    r = sp['rect']
                    if w[0] < r[2] and w[1] < r[3] and w[2] > r[0] and w[3] > r[1]:
                        run.event(p, 'pushEvent', 0xE, sp['id'])
        pt = get_draw_point(p)                                        # vslot 0x34, 0x10001267
        if p['player'].cur == p['vars']['h878']:
            self.wash(run, p, pt)
        self.drag(run, p)

    def wash(self, run, p, pt):
        """0x1000128D.  The toys: GetHostList(area, AdjMatch (adj 0 == 6 and adj 2 != 0x10 and
        adj 2 != 0x1C), 0) (the DLL's XTSmartPtr GetHostList 0x10003D40).  n <= 5 and
        percentChance(4), or n <= 10 and percentChance(2): a toy washes up (TOYS by percentChance
        draws), DLLNew(2, "\\Resource\\Toyz\\<name>.toy", 0) + InitToy(1, NULL) (vslot 0x2DC),
        SetDrawPoint(pt), Oberon::MoveAlpoToHere(-1), SetVelocity(rand2(-5, 5), -30) (vslot 0x29C),
        SetUsed(wave) (vslot 0x278).  Else (0x100015F9) the toys in the wave move: dx, dy =
        rand2(-5, 5) x 2; per toy, in list order: none dragged yet (h888) and its rect inside
        (pt.x - 60, min(top + 30, bottom - 1), pt.x + 60, bottom) of the wave rect, adj 8 <= 50 and
        adj 4 != 100 -> it is dragged out (h888); else its rect inside the wave rect -> dx +=
        rand2(-2, 2), dy += rand2(-2, 2) (kept for the next toy), SetVelocity(dx, dy),
        percentChance(20) -> SetUsed(wave)."""
        import spritesearch as SS
        m = SS.AdjMatch(SS.M_ALL, [(0, SS.T_EQ, 6), (2, SS.T_NE, 0x10), (2, SS.T_NE, 0x1C)])
        lst = []
        SS.get_host_list(SS.area_host(run), lst, m, 0, run)
        n = len(lst)
        v = p['vars']
        if (n <= 5 and pc(run, 4)) or (n <= 10 and pc(run, 2)):
            if pc(run, 50):
                if pc(run, 95):
                    name = TOYS['driftwood'] if pc(run, 50) else TOYS['fishbone']
                elif pc(run, 50):
                    name = TOYS['boomerang'] if pc(run, 50) else TOYS['leftovers']
                else:
                    name = TOYS['catz'] if pc(run, 50) else TOYS['dogz']
            elif pc(run, 50):
                name = TOYS['red'] if pc(run, 50) else TOYS['white']
            else:
                name = TOYS['crab'] if pc(run, 50) else TOYS['purple']
            t = run.dll_new(name)
            run.init_toy(t, True)
            run.place_toy(t, pt[0], pt[1])
            b = run.beh[t['id']]
            b.set_velocity(t, run.rand2(-5, 5), -30)
            b.set_used(run, t, p)
            return
        r1 = list(p['rect'])                                          # vslot 0x28
        r2 = [pt[0] - 60, min(r1[1] + 30, r1[3] - 1), pt[0] + 60, r1[3]]
        dx = run.rand2(-5, 5)                                         # 0x10001673
        dy = run.rand2(-5, 5)
        for sp in lst:
            if v['h888'] is None and inside(sp['rect'], r2) and SS.get_adj(sp, 8) <= 50 \
                    and SS.get_adj(sp, 4) != 100:
                v['h888'] = sp                                        # 0x1000175B
                v['h88C'], v['h890'] = get_draw_point(sp)
                v['h894'] = 0
                v['h898'] = v['h890'] - sp['rect'][1]
                continue
            if inside(sp['rect'], r1):
                dx += run.rand2(-2, 2)
                dy += run.rand2(-2, 2)
                b = run.beh[sp['id']]
                b.set_velocity(sp, dx, dy)
                if pc(run, 20):
                    b.set_used(run, sp, p)

    def drag(self, run, p):
        """0x1000199C, every tick: a dragged toy (h888) whose top (h890 - h898) reached the
        playpen bottom (g_ShlGlobals+0x2B8) -> SetShouldIBeDeleted(1) (vslot 0x6C) and the link
        dropped; else h894 = min(h894 + 1, 4), h88C += rand2(-1, 1), h890 += h894,
        SetDrawPoint(h88C, h890) (vslot 0x38: ClipToPlaypen keeps it in the playpen while h890 runs
        on)."""
        v = p['vars']
        t = v['h888']
        if t is None:
            return
        if v['h890'] - v['h898'] >= run.playpen[3]:
            run.beh[t['id']].set_should_i_be_deleted(run, t)
            v['h888'] = None
            return
        if v['h894'] < 4:
            v['h894'] += 1
        v['h88C'] += run.rand2(-1, 1)
        v['h890'] += v['h894']
        set_draw_point(t, v['h88C'], v['h890'])


PROPS = {'cloud0': Cloud, 'cloud1': Cloud, 'cloud2': Cloud, 'plane': Plane, 'wave': Wave}


def ctor(run):
    """Area ctor 0x1000273E (at DLLNew, before RealInitArea fills the toys): a90C =
    percentChance(25), the rest 0."""
    run.vars['a90C'] = pc(run, 25)
    run.vars['a910'] = 0


MAKES_TOYS = ['Hermit Crab', 'Green Shell', 'Purple Shell', 'Red Shell', 'White Shell', 'Driftwood',
              'Fish Bone', 'Red Boomerang', 'Plate of Leftovers', 'Catz Plush', 'Dogz Plush']


def toy_rect(run):
    """InitTempAlpo 0x10002DC8..0x10002E4D: R = the playpen; R.top = max(R.bottom - 250,
    GetHorizonAt(centre of R)) (area vslot 0x6C, compare 0x10002E2F); inset by 50 (0x10003A80)."""
    l, t, r, b = run.playpen
    h = run.surface.horizon_at(cdiv(l + r, 2))
    t = b - 250 if b - 250 > h else h
    return [l + 50, t + 50, r - 50, b - 50]


def make_beach_toy(run, name):
    """DLLNew + InitToy(1, NULL), then x then y: R.left + (rand()>>2) % width, R.top +
    (rand()>>2) % height, SetDrawPoint, Oberon::MoveAlpoToHere(-1)."""
    t = run.make_toy(name)
    R = toy_rect(run)
    x = R[0] + cmod(run.rand() >> 2, R[2] - R[0])
    y = R[1] + cmod(run.rand() >> 2, R[3] - R[1])
    run.place_toy(t, x, y)
    return t


SHELLS = ('Green Shell', 'Purple Shell', 'Red Shell', 'White Shell')       # 0x10008160


def init(run):
    """A first visit on its own (no session)."""
    real_go_to_area(run)
    init_temp_alpo(run)


def real_go_to_area(run):
    """RealGoToArea 0x10002CB0, every visit: the wave, direction, cloud and plane timers.  (The birds
    a90C and the surf timer a910 are the ctor's only: they go on from the last visit.)"""
    v = run.vars
    v['a914'] = run.tick + 14 * ((run.rand() >> 2) % 10 + 5)
    v['a918'] = (run.rand() >> 2) % 2 == 1
    v['a91C'] = 140 + (run.rand() >> 2) % 140
    v['a920'] = 420 + (run.rand() >> 2) % 420


def init_temp_alpo(run):
    """InitTempAlpo 0x10002DB0, every visit: after the props the crab and shell rolls (_engine.choice),
    each toy made as make_beach_toy: crab 0x10003116..0x1000319D (kept in +0x938), shell
    0x100031FC..0x10003275 (its name drawn first, 0x100031B9)."""
    if choice(run, 'hermitCrab', pc(run, 30)):                        # 0x100030F6
        keep_toy(run, 'a938', make_beach_toy(run, 'Hermit Crab'))
    if choice(run, 'shell', pc(run, 30)):                             # 0x100031B0
        make_beach_toy(run, choice(run, 'shellName', SHELLS[(run.rand() >> 2) % 4]) or SHELLS[0])


def keep_toy(run, field, t):
    """The area's plain pointer to a toy it made.  PORT: emptied when the toy is freed; the
    original's dangles and KillTempAlpo then runs a destructor on freed memory  [ORIG-BUG OB-250]"""
    run.vars[field] = t

    def gone():
        if run.vars.get(field) is t:
            run.vars[field] = None
    t.setdefault('dlinks', []).append(gone)


def kill_temp_alpo(run):
    """KillTempAlpo 0x10003440 after the props: the crab's destructor, wherever it is, the carrying case
    included (0x100034C9)  [ORIG-BUG OB-250]; then every child of the area with adj 2 == 0x1A (the
    shells, 0x10003537) SetShouldIBeDeleted(1)."""
    import spritesearch as SS
    t = run.vars.get('a938')
    if t is not None:
        run.delete_alpo(t)
        run.vars['a938'] = None
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), 0, run)
    for sp in lst:
        if SS.get_adj(sp, 2) == 0x1A:
            run.beh[sp['id']].set_should_i_be_deleted(run, sp)


def beh(run, sid):
    return run.beh.get(sid)


def update(run):
    """Area RunUpdate 0x10002800 (after Area::RunUpdate 0x005272C0)."""
    v = run.vars
    if v['a91C'] != 0:
        v['a91C'] = max(v['a91C'] - 1, 0)
    else:
        v['a91C'] = 140 + (run.rand() >> 2) % 140
        k = (run.rand() >> 2) % 3
        sid = 'cloud%d' % k
        if beh(run, sid):
            run.beh[sid].start(run, run.props[sid], v['a918'])
    if v['a920'] != 0:
        v['a920'] = max(v['a920'] - 1, 0)
    else:
        v['a920'] = 1386 + (run.rand() >> 2) % 1386
        if pc(run, 25):
            fast = pc(run, 50)
            if beh(run, 'plane'):
                run.beh['plane'].start(run, run.props['plane'], fast, not v['a918'])
            if not fast:
                run.rand()                                            # (rand()>>2) % 1, unused
                area_sound(run, 0x105, 0, 100, run.rand2(-100, 100), 0)
    if run.tick % 14:
        return
    if run.tick > v['a914']:                                         # 0x10002953: a wave
        if beh(run, 'wave'):
            run.beh['wave'].start(run, run.props['wave'])
        area_sound(run, 0x106 + (run.rand() >> 2) % 5, 0, 100, 0, 0)
        b = pc(run, 25)
        r = (run.rand() >> 2) % 20
        v['a914'] = run.tick + 14 * ((10 if b else 20) + r)
    if run.tick > v['a910']:                                         # surf, table 0x10002B5C
        r = (run.rand() >> 2) % 6
        area_sound(run, 0xF0 + r, 0, 100, 0, 0)
        if r <= 5:
            v['a910'] = run.tick + (0x54 if r == 5 else 0xB6 if r in (2, 4) else 0x7E)
    if v['a90C']:                                                    # birds
        if pc(run, 40):
            r = run.rand() >> 2
            area_sound(run, 0xF6 + r % 14, 0, 100, run.rand2(-100, 100), 0)
        v['a90C'] = pc(run, 90)
    else:
        v['a90C'] = pc(run, 5)
    if pc(run, 10) and pc(run, 5):
        run.rand()                                                    # (rand()>>2) % 1, unused
        area_sound(run, 0x104, 0, 100, run.rand2(-100, 100), 0)


FIXTURES = [
    {'name': 'default seed 3', 'ticks': 2000, 'seed': 3, 'tick0': 100},
    {'name': 'crab + shell, seed 18', 'choices': {'hermitCrab': True, 'shell': True, 'shellName': 'Red Shell'},
     'ticks': 2000, 'seed': 18, 'tick0': 100},
    {'name': 'seed 15 late', 'ticks': 1800, 'seed': 15, 'tick0': 3000},
    # Wave.wash: a Red Shell washes up at 634
    {'name': 'seed 12 red shell washed up', 'ticks': 700, 'seed': 12, 'tick0': 100},
    # a White Shell washes up at 1023, is dragged out to sea at 2004 and deleted at 2019 (re-seeded: seed
    # 26's Fish Bone, washed up at 224, no longer fits the wave's 120 px wide window (0x100016C5) with
    # its real ballz rect; its empty rect did)
    {'name': 'seed 281 toy dragged out to sea', 'ticks': 2050, 'seed': 281, 'tick0': 100},
]
