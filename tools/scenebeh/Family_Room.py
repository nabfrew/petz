"""Family Room.env: the fireplace (Sprite_Fire, vtable 0x10005690) and the window (Sprite_WinF,
vtable 0x10005A2C).  No area RunUpdate override."""
from scenebeh._engine import clicked, inst_load, inst_save
from toybeh._grab import set_49c
from xstage import set_dirty, set_dirty_rect


class Fire:
    """ctor 0x10001190: burning (h848 = s3C78) 0, h849 = 1 ('done' already), h84C/h850 = 0.
    Init 0x10001370: JumpCut(FireA), rect = GetBounds(FireA), h848 = CDataFile::GetInstData
    "%s %d's Burn" (the fireBurning flag)."""

    def __init__(self, run, p):
        v = p['vars']
        v['h848'] = inst_load(run, p, "%s %d's Burn", bool(run.st['flags'].get('fireBurning')))   # 0x100014F1
        run.st['flags']['fireBurning'] = v['h848']
        v['h849'] = True
        v['h84C'] = 0
        v['h850'] = 0

    def save_prop(self, ob, p):
        """The dtor's SetInstData 0x10001333."""
        inst_save(ob, p, "%s %d's Burn", p['vars']['h848'])

    def get_active(self, run, p):
        """GetActive 0x10001260 (vslot 0x1E8): burning."""
        return p['vars']['h848']

    def knob(self, p):
        """FixRects 0x10001920: the click rect s3C68 = KnobA's bounds moved with the sprite
        (rect.tl - current frame's bounds.tl)."""
        st = p['strip']
        b, k = st.bounds(p['player'].cur), st.bounds(st.comment_index('KnobA'))
        dx, dy = p['rect'][0] - b[0], p['rect'][1] - b[1]
        return [k[0] + dx, k[1] + dy, k[2] + dx, k[3] + dy]

    def update(self, run, p):
        """RunUpdate 0x100017B0."""
        v, fp = p['vars'], p['player']
        if v['h848']:
            if v['h84C'] < run.tick:                                  # crackle
                r = run.rand2(15, 30)
                v['h84C'] = run.tick + r * 14
                run.sound(p, (run.rand() >> 2) % 3 + 2, 0, 100, 0, 0)
            if v['h850'] < run.tick and v['h850'] != -1:              # the burning loop, once
                v['h850'] = -1
                run.sound(p, 1, 1, 100, 0, 0)
        if fp.empty():
            if v['h848']:
                fp.push_group('BurnB' if (run.rand() >> 2) % 2 else 'BurnC')
            elif not v['h849']:
                v['h849'] = True
                fp.push_group('DoneA')
        run.update_filmstrip_and_rect(p)

    def click(self, run, p):
        """RunClicks 0x10001540: toggle on a click in the knob."""
        if not clicked(run, self.knob(p)):
            return
        set_49c(run)                                                   # 0x1000179C
        v = p['vars']
        if v['h848']:                                                  # put it out
            v['h848'] = False
            v['h849'] = False
            run.sound(p, (run.rand() >> 2) % 3 + 6, 0, 100, 0, 0)
            run.sound(p, 5, 0, 100, 0, 0)
            run.event(p, 'sound_stop', 1)                             # XSoundStop(the fire's loop) if valid
            if run.percent_chance(50):
                run.sound(p, (run.rand() >> 2) % 3 + 2, 0, 100, 0, 0)
            run.event(p, 'petEvent', 0x12)
        else:                                                          # light it
            v['h848'] = True
            p['player'].push_group('BurnA')
            run.sound(p, (run.rand() >> 2) % 3 + 6, 0, 100, 0, 0)
            run.sound(p, 0, 0, 100, 0, 0)
            v['h84C'] = run.tick + run.rand2(15, 30) * 14
            v['h850'] = run.tick + 8
            run.event(p, 'petEvent', 0x11)
        set_dirty_rect(p, self.knob(p))                                # vslot 0x48 (0x10001791)
        run.st['flags']['fireBurning'] = v['h848']                    # drawn KnobA follows it


class Window:
    """ctor 0x10002560: open (h838 = s3C68) 0.  Init 0x10002710: JumpCut(OpenA),
    rect = GetBounds(OpenA), h839 = percentChance(25) (0x1000285D), h838 = GetInstData
    "%s %d's Open" (the windowOpen flag).  Its stack stays empty: no frame ever advances, the
    window only plays wind sounds."""

    def __init__(self, run, p):
        v = p['vars']
        v['h838'] = inst_load(run, p, "%s %d's Open", bool(run.st['flags'].get('windowOpen')))    # 0x100028A3
        run.st['flags']['windowOpen'] = v['h838']

    def save_prop(self, ob, p):
        """The dtor's SetInstData 0x100026D3: the name "Window" and the id are those of the Kitchen's
        window B: one value (tools/scenebeh/Kitchen.py Window).  [ORIG-BUG OB-252]"""
        inst_save(ob, p, "%s %d's Open", p['vars']['h838'])

    def get_active(self, run, p):
        """GetActive 0x10002600 (vslot 0x1E8): open."""
        return p['vars']['h838']

    def update(self, run, p):
        """RunUpdate 0x10002A20."""
        v = p['vars']
        if v['h838'] and run.tick % 14 == 0:
            if v['h839']:
                if run.percent_chance(30):
                    run.sound(p, (run.rand() >> 2) % 13, 0, 100, 50, 0)
                v['h839'] = run.percent_chance(90)
            else:
                v['h839'] = run.percent_chance(3)
        run.update_filmstrip_and_rect(p)

    def click(self, run, p):
        """RunClicks 0x100028D0: toggle on a click in the draw rect."""
        if not clicked(run, p['rect']):
            return
        v = p['vars']
        if v['h838']:
            v['h838'] = False
            run.sound(p, 14, 0, 100, 50, 0)
            run.event(p, 'petEvent', 0x12)
        else:
            v['h838'] = True
            v['h839'] = run.percent_chance(25)
            run.sound(p, 13, 0, 100, 50, 0)
            run.event(p, 'petEvent', 0x11)
        run.st['flags']['windowOpen'] = v['h838']
        set_dirty(p)                                                   # vslot 0x4C (0x10002A02)
        set_49c(run)


PROPS = {'fire': Fire, 'window': Window}


def init_area(run):
    """RealInitArea, once at start-up: its last act is the goal's registration (0x10002DCC)."""
    import areagoals
    areagoals.register_family_room(run)


def init_temp_alpo(run):
    """InitTempAlpo 0x10003150 (every visit; KillTempAlpo 0x10003250 deletes both on exit): the
    fire (0x100031AF), then the window (0x1000321D) and its Init's percentChance(25)."""
    if 'window' in run.props:
        run.props['window']['vars']['h839'] = run.percent_chance(25)


def init(run):
    """A first visit on its own (tools/sceneanim.py without a session)."""
    init_area(run)
    init_temp_alpo(run)


# tools/gen_sceneanim_fixtures.py cases: clicks are (x, y) before tick T (KnobA = 388..411 x 206..246)
FIXTURES = [
    {'name': 'default', 'ticks': 200},
    {'name': 'burning, window open', 'flags': {'fireBurning': True, 'windowOpen': True}, 'ticks': 400, 'seed': 7},
    {'name': 'light, open, put out', 'ticks': 300, 'seed': 3, 'tick0': 1000,
     'clicks': {'1005': [399, 226], '1010': [950, 100], '1200': [399, 226], '1250': [950, 100]}},
]
