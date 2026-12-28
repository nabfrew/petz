"""Kitchen.env: the five cabinets (DLL subclass vtable 0x100051BC of the exe's Sprite_Cabn, whose
Host vtable 0x005A1358 it keeps: RunClicks 0x0055B030, RunUpdate 0x0055B1F0), the two windows
(Sprite_WinK 0x100046B0), the sink (Sprite_Sink 0x10004A24) and the area's RunUpdate 0x10002540
(fridge hum).  The "Host vtable" dllvtbl prints for 0x100051BC (0x10005188: 0x10005A10 ...) is a
false match (XDLink thunks / .rdata words); the lairs (0x10004EA4) have no filmstrip and no
override.

Click test shared by every RunClicks here: AlpoSprite::RunClicks first (no effect: +0x3667 is
cleared by the ctors), GetGrabbing (+0x220) false, s_UserGrab / s_UserStop empty (+0xC),
g_ShlGlobals+0x2DA set and +0x2DB clear, cursor in a half-open rect.  Only the sink sets
s_UserStop (0x10001D0E..0x10001D3C), which lasts to the end of the frame (_engine.armed).
"""
from scenebeh._engine import armed, clicked, hit, inst_load, inst_save, r4
from scenebeh._shelf import ShelfProp
from toybeh._grab import set_49c, set_user_stop
from xstage import set_dirty, set_dirty_rect

CAB_CELLS = {'cabinetA': (3, 3), 'cabinetB': (2, 1), 'cabinetC': (2, 1), 'cabinetD': (2, 2), 'cabinetE': (2, 2)}   # cols, rows


def group_rect(p, group):
    """FixRects pattern (0x0055B8B0, 0x10002160): a group's bounds moved with the sprite,
    by rect.tl - bounds(current frame).tl."""
    st = p['strip']
    b, g = st.bounds(p['player'].cur), st.bounds(st.comment_index(group))
    dx, dy = p['rect'][0] - b[0], p['rect'][1] - b[1]
    return [g[0] + dx, g[1] + dy, g[2] + dx, g[3] + dy]


class Cabinet(ShelfProp):
    """Sprite_Cabn: a cupboard of cols x rows slots with real toys in it (scenebeh/_shelf.py: the case's code).

      InitCabn 0x0055AC90       JumpCut DoorA, SetDrawRect(GetBounds(DoorA)); the cells of the ToyzA rect, their
                                jitter ((rand()>>2) % 6 - 3, -5); EOpen (Host +0x10C) = the "%s %d's Openness" inst
                                data, 0 shut / 2 open; InitHost(EOpen, true, slots) -> RealFillOnce; LoadToyz
      RunUpdate 0x0055B1F0      AlpoSprite::RunUpdate + FixRects(0): the click rects OpenA (+0x3C68), ShutA (+0x3C78)
                                and the inside ToyzA (+0x3C88) moved with the sprite; never advances
      GetDropTest 0x0055B210    the case's, the inside (2) only when open
      MoveAlpoInside 0x0055B370 the case's; the fridge's drop sound 7 + (rand()>>2) % 2 (SetDoDropSound 0x10002E74)
      RealFillOnce 0x0055BB90   FILL
      Draw 0x0055BD60           open only: the door, then DrawAwayFrameTo per slot
    `h10C` is the EOpen again (the name the scene's state had before the toys)."""

    FILL = {'A': [('Plate of Leftovers', 4, (0, 1, 2), True), ('Milk Bottle', 0, (0, 2), False),
                  ('Cheese', 2, (0, 2), False)],
            'B': [('Flea Spray Bottle', 0, (0, 1, 2), True)], 'C': [],
            'D': [('Bone', 1, (1, 2), False)],
            'E': [('Fish Treat Box', 2, (0, 2), False), ('Chicken Treat Box', 1, (1, 2), False)]}
    #             toy, slot, the products (g_ShlGlobals+0x278), the first fill only

    def __init__(self, run, p):
        # 0x0055ACBE: InitAlpoSprite(LoadInfo(id, name), 5), name from the DLL's table
        # 0x10007144 ("Kitchen_Cabinet A".."E"): the scene JSON's "alpo" (sceneanim.init_alpo).
        # EType 5 keeps the cabinets out of a toy's "over" union (toyphys U: adj 0 4 / 5 skipped)
        self.letter = p['id'][-1]
        flag = p['id'] + 'Open'
        if run.session is not None:
            assert p['sid'] == 5000 + 'ABCDE'.index(self.letter)       # 0x10002E59 (sceneanim.give_sid)
        eopen = inst_load(run, p, "%s %d's Openness", 2 if run.st['flags'].get(flag) else 0)
        super().__init__(run, p, *CAB_CELLS[p['id']], group_rect(p, 'ToyzA'), eopen)
        p['vars']['h10C'] = eopen
        run.st['flags'][flag] = eopen == 2
        self.drop_sound = False
        self.init_host('Kitchen_Cabinet %s %d' % (self.letter, p.get('sid', 0)))
        self.drop_sound = self.letter == 'A'                           # 0x10002E74

    def fill(self, mode, refill):
        for name, slot, products, once in self.FILL[self.letter]:
            if mode in products and not (once and refill):
                self.fill_toy(name, slot)
        self.fix_rects(self.run, self.s, True)

    def draw_ops(self):
        p = self.s
        if p['vars']['h10C'] != 2:
            return []
        return [('frame', p['strip'], p['frame'], p['rect'][:2])] + super().draw_ops()

    def save_prop(self, ob, p):
        """~Sprite_Cabn's SetInstData 0x0055AC0A."""
        inst_save(ob, p, "%s %d's Openness", p['vars']['h10C'])

    def foley(self, run, p, kind, flavor):
        """PlayFoleySound 0x0055BCE0 (vslot 0x2AC)."""
        if kind == 0:
            run.sound(p, r4(run) % 4, 0, 100, 0, 0)
        elif kind == 1:
            run.sound(p, 4 + r4(run) % 3, 0, 100, 0, 0)

    def click(self, run, p):
        """RunClicks 0x0055B030: open: a click in ShutA closes (h10C = 0, PlayFoleySound(1)
        0x0055BCE0 = sound 4 + (rand()>>2)%3, event 0x12); closed: a click in OpenA opens
        (h10C = 2, PlayFoleySound(0) = sound (rand()>>2)%4, event 0x11).  Both SetDirty, set
        g_ShlGlobals+0x49C = 10 and PostMessage 0x85D to the dialog window if any.  First
        AlpoSprite::RunClicks: the toys' own, when open."""
        super().click(run, p)
        if not armed(run):
            return
        v = p['vars']
        if v['h10C'] == 2:
            if not hit(run, group_rect(p, 'ShutA')):
                return
            v['h10C'] = v['eopen'] = 0
            self.foley(run, p, 1, -1)
            run.event(p, 'petEvent', 0x12)
        else:
            if not hit(run, group_rect(p, 'OpenA')):
                return
            v['h10C'] = v['eopen'] = 2
            self.foley(run, p, 0, -1)
            run.event(p, 'petEvent', 0x11)
        set_dirty(p)                                                   # vslot 0x4C (0x0055B0E3 / 0x0055B183)
        set_49c(run)
        run.st['flags'][p['id'] + 'Open'] = v['h10C'] == 2


class Window:
    """Sprite_WinK (ctor 0x10001120: open h838 = 0; Init 0x10001320: JumpCut OpenA, rect =
    GetBounds(OpenA), h839 = percentChance(25) (0x10001490, in init()), h838 = "%s %d's Open"
    = the windowXOpen flag).  As Family Room's window but every sound pans 0.  Init's
    LoadInfo(id, "Window", 5) (0x10001345).  The id is GetNewSessionID(1000), the first from 1000 on
    that no sprite has (0x00526690: every sprite, not only the pets), n after the case, the lairs, the closets...:
    n for A, n + 1 for B.  The Family Room's fire gets n and its "Window" n + 1: B's value and that window's are
    one, and either is open or shut at the next visit as the other was left.  [ORIG-BUG OB-252]"""

    def __init__(self, run, p):
        flag = p['id'] + 'Open'
        p['vars']['h838'] = inst_load(run, p, "%s %d's Open", bool(run.st['flags'].get(flag)))    # 0x100014D2
        run.st['flags'][flag] = p['vars']['h838']

    def save_prop(self, ob, p):
        """The dtor's SetInstData 0x100012E3."""
        inst_save(ob, p, "%s %d's Open", p['vars']['h838'])

    def get_active(self, run, p):
        """GetActive 0x10001210 (vslot 0x1E8): the open byte +0x3C68 (h838)."""
        return p['vars']['h838']

    def update(self, run, p):
        """RunUpdate 0x10001670: open, every 14th tick: wind on -> 30% a sound (rand()>>2)%13,
        stays on 90%; off -> on 3%."""
        v = p['vars']
        if v['h838'] and run.tick % 14 == 0:
            if v['h839']:
                if run.percent_chance(30):
                    run.sound(p, r4(run) % 13, 0, 100, 0, 0)
                v['h839'] = run.percent_chance(90)
            else:
                v['h839'] = run.percent_chance(3)
        run.update_filmstrip_and_rect(p)

    def click(self, run, p):
        """RunClicks 0x10001520: toggle on a click in the draw rect (sound 14 / 13, events
        0x12 / 0x11; opening redraws h839 = percentChance(25) after the sound)."""
        if not clicked(run, p['rect']):
            return
        v = p['vars']
        if v['h838']:
            v['h838'] = False
            run.sound(p, 14, 0, 100, 0, 0)
            run.event(p, 'petEvent', 0x12)
        else:
            v['h838'] = True
            run.sound(p, 13, 0, 100, 0, 0)
            v['h839'] = run.percent_chance(25)
            run.event(p, 'petEvent', 0x11)
        set_dirty(p)                                                   # vslot 0x4C (0x10001651)
        set_49c(run)
        run.st['flags'][p['id'] + 'Open'] = v['h838']


class Sink:
    """Sprite_Sink (ctor 0x10001780: click rects h838/h848 = 0, warm h858 / cold h859 = 0,
    running h85A = 0, stopped h85B = 1, drip countdown h85C = 140 + (rand()>>2)%70 (0x100018A6,
    in init()), windows h860/h864, loop-sound tick h868 = 0, loop handle h86C, drip-sound tick
    h880 = 0).  Init 0x10001A40: JumpCut(SinkA), PushGroup(SinkA), SetDrawRect(GetBounds(SinkA)),
    h858 / h859 = the sinkWarmPour / sinkColdPour inst data.  Draw 0x100022E0: the knobs, then
    the main frame only past SinkA (flag sinkPastSinkA, see Kitchen.json).  Init's
    LoadInfo(id, "Sink", 5) (0x10001A65): GoalSinkDrink's sprite (tools/goalledge.py)."""

    def __init__(self, run, p):
        v = p['vars']
        f = run.st['flags']
        f['sinkWarmPour'] = inst_load(run, p, "%s %d's WarmPour", bool(f.get('sinkWarmPour')))    # 0x10001C02
        f['sinkColdPour'] = inst_load(run, p, "%s %d's ColdPour", bool(f.get('sinkColdPour')))    # 0x10001C34
        v.update({'h858': f['sinkWarmPour'], 'h859': f['sinkColdPour'],
                  'h85A': False, 'h85B': True, 'h868': 0, 'h86C': False, 'h880': 0})

    def save_prop(self, ob, p):
        """The dtor's SetInstData calls 0x100019E1 / 0x10001A11."""
        inst_save(ob, p, "%s %d's WarmPour", p['vars']['h858'])
        inst_save(ob, p, "%s %d's ColdPour", p['vars']['h859'])

    def get_active(self, run, p):
        """GetActive 0x10001900 (vslot 0x1E8): the running byte +0x3C8A (h85A)."""
        return p['vars']['h85A']

    def update(self, run, p):
        """RunUpdate 0x10001ED0."""
        v, fp, t = p['vars'], p['player'], run.tick
        if v['h85A']:
            if not v['h858'] and not v['h859']:                     # both taps shut
                v['h85A'] = v['h85B'] = False
                if v['h86C']:                                       # DxSHandle::IsValid
                    run.event(p, 'sound_stop', 1)                   # XSoundStop
                    v['h86C'] = False
                run.event(p, 'petEvent', 0x12)
            elif v['h868'] < t and v['h868'] != -1:                 # the running-water loop
                v['h868'] = -1
                run.sound(p, 1, 1, 100, 0, 0)
                v['h86C'] = True
        elif v['h858'] or v['h859']:                                # a tap opened
            v['h85A'] = True
            fp.push_group('PourA')
            v['h868'] = t + 2
            run.event(p, 'petEvent', 0x11)
        if v['h880'] == t:                                          # drip sound
            run.sound(p, 4 + r4(run) % 2, 0, 100, 0, 0)
        if fp.empty():
            if v['h85A']:
                fp.push_group('PourB')
            elif v['h85B']:
                if v['h85C']:
                    v['h85C'] = max(v['h85C'] - 1, 0)
                else:
                    v['h85C'] = 140 + r4(run) % 70
                    fp.push_group('DripA')
                    v['h880'] = t + 10
            else:                                                   # just shut: stop + drip
                v['h85B'] = True
                fp.push_group('PourC')
                fp.push_group('DripA')
                v['h880'] = t + 12
        run.update_filmstrip_and_rect(p)
        run.st['flags']['sinkPastSinkA'] = p['frame'] > p['strip'].comment_index('SinkA')

    def click(self, run, p):
        """RunClicks 0x10001C60: a click in KnobA (FixRects 0x10002160 rect h838) toggles warm,
        then the same click is tested against KnobB (h848) for cold; a hit attaches
        s_UserStop; on: sound 0, off: sound 2 + (rand()>>2)%2; SetDirty(rect), +0x49C = 10."""
        if not armed(run):
            return
        v = p['vars']
        for rect_group, key, flag in (('KnobA', 'h858', 'sinkWarmPour'), ('KnobB', 'h859', 'sinkColdPour')):
            if not hit(run, group_rect(p, rect_group)):
                continue
            set_user_stop(run, p)
            if v[key]:
                v[key] = False
                run.sound(p, 2 + r4(run) % 2, 0, 100, 0, 0)
            else:
                v[key] = True
                run.sound(p, 0, 0, 100, 0, 0)
            set_dirty_rect(p, group_rect(p, rect_group))               # vslot 0x48 (0x10001DA9 / 0x10001EB2)
            set_49c(run)
            run.st['flags'][flag] = v[key]


PROPS = {'windowA': Window, 'windowB': Window, 'sink': Sink}           # the cabinets: init_temp_alpo


def init_area(run):
    """The tail of RealInitArea 0x10002720 (once, when the area is created, after the toys are
    filled): +0x930 = 0, +0x934 = -9000, +0x92C (fridge humming) = (rand()>>2) % 100 < 5
    (0x10002AC3)."""
    run.vars.update({'h92C': r4(run) % 100 < 5, 'h930': 0, 'h934': -9000, 'h938': False})


def init(run):
    """A first visit on its own (tools/sceneanim.py without a session): RealInitArea's tail,
    then InitTempAlpo."""
    init_area(run)
    init_temp_alpo(run)


def init_temp_alpo(run):
    """InitTempAlpo 0x10002DB0 (every visit; KillTempAlpo 0x10003060 deletes the cabinets
    +0x90C.., the sink +0x920 and the windows +0x924 / +0x928): the cabinets (loop 0x10002E60,
    A..E): Cabinet (cols*rows rand() for the shelf jitter 0x0055AF4D, the toys' own); window A then B: Init's percentChance(25) (0x10001490); the sink
    ctor's rand() (0x100018A6); the sink Init pushes SinkA (no UpdateFilmstripAndRect: the first
    tick pops it)."""
    for sid in CAB_CELLS:
        if sid in run.props:
            run.beh[sid] = Cabinet(run, run.props[sid])
    for sid in ('windowA', 'windowB'):
        if sid in run.props:
            run.props[sid]['vars']['h839'] = run.percent_chance(25)
    if 'sink' in run.props:
        p = run.props['sink']
        p['vars']['h85C'] = 140 + r4(run) % 70
        p['player'].push_group('SinkA')
    run.st['flags']['sinkPastSinkA'] = False


def update(run):
    """Area RunUpdate 0x10002540, every 14th tick (sounds via PlaySoundIndexMaybe +0x12C, pan
    -40): humming -> stays on 95% or while under 140 ticks old; the loop 241 starts once 35
    ticks in; when it ends, sound 242 and XSoundStop of the loop.  Quiet -> starts (sound 240,
    loop due in 35) with 2% (25% with the fridge = cabinet A open) once 2520 (350) ticks have
    passed since the last start."""
    t, v = run.tick, run.vars
    if t % 14 != 0:
        return
    if v['h92C']:
        v['h92C'] = r4(run) % 100 < 95 or t < v['h934'] + 140
        if v['h930'] < t and v['h930'] != -1:
            v['h930'] = -1
            run.sound(None, 241, 1, 100, -40, 0)
            v['h938'] = True
        if not v['h92C']:
            run.sound(None, 242, 0, 100, -40, 0)
            if v['h938']:
                run.event(None, 'sound_stop', 241)
                v['h938'] = False
    else:
        fridge = run.props.get('cabinetA')                         # area +0x90C
        is_open = fridge is not None and fridge['vars'].get('h10C') == 2
        r = r4(run) % 100
        v['h92C'] = r < (25 if is_open else 2) and t > v['h934'] + (350 if is_open else 2520)
        if v['h92C']:
            v['h930'] = t + 35
            v['h934'] = t
            run.sound(None, 240, 0, 100, -40, 0)


# Rects: cabinet A OpenA [161,128,188,209] / ShutA [0,0,42,391]; window A [366,0,521,133],
# B [521,0,665,133]; knob A [452,121,500,139] (overlaps window A at y 121..132), knob B
# [542,120,592,141] (overlaps window B).
FIXTURES = [
    {'name': 'default', 'ticks': 2000},
    {'name': 'fridge, window, taps', 'ticks': 900, 'seed': 6, 'tick0': 3000,
     'clicks': {'3005': [170, 170], '3010': [400, 50], '3020': [470, 136], '3100': [470, 136],
                '3103': [560, 136], '3200': [560, 136], '3250': [470, 125], '3300': [20, 200],
                '3320': [600, 50], '3400': [505, 210], '3500': [530, 125]}},
    {'name': 'open at entry, warm tap on', 'ticks': 1500, 'seed': 9,
     'flags': {'cabinetAOpen': True, 'windowAOpen': True, 'windowBOpen': True, 'sinkWarmPour': True}},
]
