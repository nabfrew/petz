"""Goldfish Bowl (Toyz/Goldfish Bowl.toy, a closet toy): mirror faithful/toybeh/Goldfish_Bowl.js.

Two DLL classes (RCDATA 1003; RTTI read from the vtables' object locators): LoadInfo 0
`Sprite_Fish_G1` (the bowl, base Fish_G1, vtable 0x100049B0, Host 0x1000497C) and 1
`Sprite_FshX_G1` (the goldfish, vtable 0x10004620, Host 0x100045EC).  (docs/reverse-engineering/notes/toys_G.md had the
two names swapped: the fish casts its host to Sprite_Fish_G1 and uses its strip and countdown.)

The bowl (PetzNew 0x3C94, ctor 0x100022B0: ToySprite ctor, Sprite_FishInterface sub-object
+0x3C70 (vtable 0x10004964), first-tick byte +0x3C7C = 1, sound countdown +0x3C80 = -1, the fish
+0x3C84 = NULL, +0x365D = 1, +0x366C (grab cursor) = 5, +0x366A = 1, the last draw point
+0x3C74 / +0x3C78 = 0):
  InitToyExtraCode 0x10002490 (`first`): adj 2 = 0x34, 6 = 0xB, 8 = 75+r%11, 9 = 90+r%11,
    10 = 26+r%5, 0xD = 0, 0x1A = 15+r%11 (4 rand()).
  InitToyHostStuff 0x10002790: Host::InitHost(EOpen 3, false, 0): its children run (Host::RunUpdate
    0x0053D1B0, last first, from AlpoSprite::RunUpdate) and are drawn by its Draw.
  PlayFoleySound 0x10002550: kind 0 -> PlaySoundIndex((r>>2)%2 + 2, 0, 100, 0, 0); kinds 1 and 4
    -> (r>>2)%2; else AlpoSprite::PlayFoleySound.
  Host RunUpdate 0x10002980: ToySprite::RunUpdate (the fish first, then the bowl's own physics
    and frame); the countdown >= 0 -> -1 each tick, below 0 -> PlaySoundIndex((r>>2)%5 + 4)
    (the splash); then GetDrawPoint: the first tick (+0x3C7C) -> cleared, MakeFish 0x100025F0;
    a later tick whose draw point moved -> every hosted child's draw point moved by the delta
    (SetDrawPoint), then the bowl's SetDirty(child's GetDrawRect, 0) (vslot 0x48) and
    SetDirty(child's region +0x160, 0) (vslot 0x44); +0x3C74 / 78 = the draw point.
  MakeFish 0x100025F0: the Host list's first child (a restored bowl's fish) -> +0x3C84, else
    DLLNew(2, "\\Resource\\Toyz\\Goldfish Bowl.toy", 1) + InitToy(1, 0) + MoveAlpoInside
    (0x10002C20 = Host::MoveAlpoInside) and SetDrawPoint at the swim rect's centre (C division;
    also written to +0x3C74 / 78, which the caller overwrites).
  SwimRect 0x10002850: the bowl strip's current comment (+0x1C); empty -> l = r = 0 (t and b are
    the caller's uninitialised stack: PORT, 0); else its last letter -> 'M', the frame at the same
    offset in that group, its bounds moved as the current frame's bounds are to the draw rect.
  FixRects 0x10002BB0: SwimRect; with a fish: SetDirty(fish's draw rect, 0), SetDirty(fish's
    region, 0), the fish's vslot 0x2F0 (its swim bounds = the rect); SetMoved(0) (vslot 0x240).
    AlpoSprite::UpdateFilmstripAndRect 0x005220F0 calls it with 1 after a hosted child's frame
    change (0x0052219F: the host's FixRects(1)), so it runs at each new fish frame.
  Sprite_FishInterface slot 0 0x10002B90: the fish's +0x3DA4 (feeding) = the argument (Fish Food).
  Draw 0x10002C40: AlpoSprite::Draw, then each child's DrawStacked (vslot 0x70) in host order.

The goldfish (PetzNew 0x3DBC, ctor 0x10001120: +0x3C70 direction = 1, swim period +0x3C84 = 1,
count +0x3C88 = 0, script +0x3C9C = NULL, table +0x3DA0 = 0, feeding +0x3DA4 = 0, the step
+0x3C74 / 78 = 0, done +0x3C7C / 80 = 0, +0x3667 = 0 (not grabbable), +0x3669 physical = 0,
+0x366A = 1, the swim bounds +0x3C8C.. = 0):
  InitToyResources 0x10002260: FshL_G1 (+0x3DA8) and FshR_G1 (+0x3DAC) strips (Filmstrip ctor +
    LoadFilmstrip, +0x1A = 0), the current one +0x3C2C = L, direction 1, table 0.  No _Away.
  InitToyExtraCode 0x100013B0 (`first`): adj 2 = 0x35, 6 = 4, 8 = 20+r%11, 9 = 20+r%11,
    10 = 26+r%5, 0xD = 40+r%11, 0x1A = 15+r%11 (5 rand()).
  vslot 0x2F0 0x10001250: the swim bounds = the rect.
  Host RunUpdate 0x10001F70: AlpoSprite::RunUpdate, Swim 0x10001E10, the stack empty -> the
    script (below), UpdateFilmstripAndRect.
  Swim 0x10001E10: ++count >= period: bounds l != r -> count 0, period (r>>2)%30 + 20, target
    x = (r>>2) % (r - l) + l, y = (r>>2) % (b - t) + t (3 rand()), step = target - GetHoldPoint
    (vslot 0x3C, AlpoSprite::GetHoldPoint: the fish's hold magic (128, 90) is not overridden);
    l == r -> period 1; done = 0 either way.  Then n = step * (count + 1) / period (C division)
    and the draw point moves by n - done (SetDrawPoint when non-zero); done = n.
  The script (0x10001670 / 0x100019D0 / 0x10001BB0, inlined in RunUpdate): tokens of the
    current script (comma-separated, strchr / strcpy into +0x3CA0); a token `*N` (atol) runs
    command N: 0 flips the direction and the current strip (L <-> R, each Filmstrip keeps its own
    stack and frame), 1 the bowl's splash 0x100027B0 (the bowl's current group "RestingA" ->
    PushGroup FlipSplashA, RestingA, the bowl's countdown = 0x11); other numbers nothing; any
    other token is PushGroup'ed and ends the step.  The script exhausted -> a new one from the
    table +0x3DA0 names (0x10001900): rand() % 1000 (>> 2 first) minus each entry's weight
    (column 1 while feeding, else column 2 while the bowl is grabbed (vslot 0x220), else column 0)
    until below 0 (or the last entry), its next table -> +0x3DA0, its script copied.
The fish's SetDirty calls go to the bowl (AlpoSprite::SetDirty 0x00521E90: its host is an
AlpoSprite): +0x13C of the fish is never set (it is never on the stage), so only the empty fish
region is passed: the bowl's +0x137 = the flag.
"""
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path:
    sys.path.append(HERE)
from scenebeh._engine import cdiv, cmod, get_draw_point, set_draw_point  # noqa: E402
from toybeh._toy import Toy  # noqa: E402
from toybeh._toy_host import ToyHost, beh_of, init_host  # noqa: E402
from toybeh._foley import play_foley_sound  # noqa: E402
from toybeh.White_Pillow import init_adj  # noqa: E402

BOWL_ADJ = [(2, 0x34), (6, 0xB), (8, 75, 11), (9, 90, 11), (10, 26, 5), (0xD, 0), (0x1A, 15, 11)]
FISH_ADJ = [(2, 0x35), (6, 4), (8, 20, 11), (9, 20, 11), (10, 26, 5), (0xD, 40, 11), (0x1A, 15, 11)]

# the script tables (20-byte entries: weights (idle, feeding, bowl grabbed), next table, script)
TABLES = {
    0: [(300, 100, 125, 0, 'IdleAA'), (300, 100, 125, 0, 'IdleAB'), (100, 100, 500, 0, 'Circle'),
        (100, 100, 125, 0, '*0,SwitchDir'), (10, 5, 0, 0, '*1,Flip'), (180, 50, 125, 1, 'TurnAtoB'),
        (10, 545, 0, 2, 'EatStart,Eat')],                                      # 0x10004498
    1: [(333, 100, 100, 1, 'IdleBA'), (333, 100, 100, 1, 'IdleBB'), (334, 800, 800, 0, 'TurnBtoA')],  # 0x10004528
    2: [(900, 100, 900, 0, 'EatEnd'), (50, 900, 20, 2, 'Eat'), (50, 100, 20, 2, 'EatAndTurn,*0')],    # 0x10004568
}

FIXTURES = [
    # the fish made at the first tick, swimming and running its scripts: all three tables, both
    # directions (`*0`), the splash (`*1`: FlipSplashA from tick 197, its sound 18 ticks on)
    {'scene': 'Kitchen', 'name': 'the goldfish swims', 'ticks': 400, 'seed': 7,
     'place': [['Goldfish Bowl', [420, 330]]]},
    # carried by the user (the fish moves with the bowl, the grabbed weights), dropped
    {'scene': 'Kitchen', 'name': 'the bowl carried and put down', 'ticks': 160, 'seed': 5,
     'place': [['Goldfish Bowl', [420, 330]]],
     'mouse': {'40': [['press', 420, 330]], '44': [['move', 460, 320]], '48': [['move', 520, 320]],
               '52': [['move', 560, 330]], '90': [['release', 560, 330]]}},
]


class T(ToyHost):
    """Sprite_Fish_G1, the bowl."""

    GRAB_CURS = 5           # +0x366C (0x10002389)
    EOPEN = 3

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'b3C7C': True, 's3C80': -1, 'p3C84': None, 'f365D': True, 'f366A': True,
                          's3C74': 0, 's3C78': 0})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10002490."""
        if first:
            init_adj(self, run, t, BOWL_ADJ)

    def init_host_stuff(self, run, t):
        """InitToyHostStuff 0x10002790: Host::InitHost(3, false, 0)."""
        init_host(run, t, 3, lambda mode, refill: self.real_fill_once(run, t, mode, refill))

    def load_toyz(self, run, t):
        """Host::LoadToyz (not overridden): its fish as it was at the last exit (MakeFish then takes it)."""
        self.load_hosted(run, t)

    def destroy(self, ob, run, t):
        """At shutdown: ~ToySprite -> Host::~Host's SaveToyz(true)."""
        self.save_hosted(ob, run, t)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10002550."""
        if kind == 0:
            run.sound(t, (run.rand() >> 2) % 2 + 2, 0, 100, 0, 0)
        elif kind in (1, 4):
            run.sound(t, (run.rand() >> 2) % 2, 0, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)

    def fish_feed(self, run, t, on):
        """Sprite_FishInterface slot 0 0x10002B90."""
        q = t['vars']['p3C84']
        if q is not None:
            q['vars']['b3DA4'] = bool(on)

    def swim_rect(self, run, t):
        """0x10002850."""
        st, p = t['strip'], t['player']
        name = p.comment if p is not None else ''
        if not name:
            return [0, 0, 0, 0]            # PORT: t and b are left uninitialised by the original
        off = p.cur - st.comment_index(name)
        mi = st.comment_index(name[:-1] + 'M')
        b = st.bounds(p.cur)
        d = t['rect']
        dx, dy = d[0] - b[0], d[1] - b[1]
        m = st.bounds(mi + off)
        return [m[0] + dx, m[1] + dy, m[2] + dx, m[3] + dy]

    def fix_rects(self, run, t, flag):
        """FixRects 0x10002BB0."""
        import hold
        r = self.swim_rect(run, t)
        q = t['vars']['p3C84']
        if q is not None:
            hold.set_dirty_rect(run, t, q['rect'], False)       # vslot 0x48
            hold.set_dirty_region(run, t, q, False)             # vslot 0x44
            beh_of(run, q).set_bounds(q, r)                   # vslot 0x2F0
        t['vars']['moved'] = False                              # SetMoved(0) (vslot 0x240)

    def make_fish(self, run, t):
        """0x100025F0."""
        v = t['vars']
        kids = [q for q in self.hosted(t) if q is not None]
        if kids:
            v['p3C84'] = kids[0]
            return
        q = run.dll_new(t['toy'], 1)
        run.init_toy(q, True)
        v['p3C84'] = q
        self.host_add(run, t, q)
        r = self.swim_rect(run, t)
        x, y = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
        v['s3C74'], v['s3C78'] = x, y
        set_draw_point(q, x, y)
        self.child_set_dirty(run, t, q)

    def alpo_run_update(self, run, t):
        """AlpoSprite::RunUpdate 0x005217F0 starts with Host::RunUpdate 0x0053D1B0: EOpen 3 ->
        every child's RunUpdate (Host vslot 8), last first."""
        for q in reversed(list(self.hosted(t))):
            if q is not None:
                beh_of(run, q).update(run, q)
        Toy.alpo_run_update(self, run, t)

    def update(self, run, t):
        """Host RunUpdate 0x10002980."""
        import hold
        v = t['vars']
        Toy.update(self, run, t)                                # ToySprite::RunUpdate
        if v['s3C80'] >= 0:
            v['s3C80'] -= 1
            if v['s3C80'] < 0:
                run.sound(t, (run.rand() >> 2) % 5 + 4, 0, 100, 0, 0)
        x, y = get_draw_point(t)
        dx, dy = x - v['s3C74'], y - v['s3C78']
        if v['b3C7C']:
            v['b3C7C'] = False
            self.make_fish(run, t)
        elif dx or dy:
            for q in [q for q in self.hosted(t) if q is not None]:
                qx, qy = get_draw_point(q)
                set_draw_point(q, qx + dx, qy + dy)
                self.child_set_dirty(run, t, q)
                hold.set_dirty_rect(run, t, q['rect'], False)   # vslot 0x48
                hold.set_dirty_region(run, t, q, False)         # vslot 0x44
        v['s3C74'], v['s3C78'] = x, y

    def draw_items(self, run, t):
        """Draw 0x10002C40: AlpoSprite::Draw, then each child's DrawStacked (vslot 0x70)."""
        out = [(t['strip'], t['frame'], t['rect'][0], t['rect'][1])]
        for q in self.hosted(t):
            if q is not None:
                out += self.draw_stacked(run, q)
        return out

    def splash(self, run, t):
        """0x100027B0 (inlined in the fish's script too): the bowl at rest -> its splash and the
        countdown to the splash sound."""
        p = t['player']
        if p.comment == 'RestingA':
            p.push_group('FlipSplashA')
            p.push_group('RestingA')
            t['vars']['s3C80'] = 0x11


class Fish(Toy):
    """Sprite_FshX_G1 (LoadInfo 1), the goldfish."""

    @staticmethod
    def name_of(index):
        return 'Goldfish'

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'b3C70': True, 's3C84': 1, 's3C88': 0, 'script': None, 's3DA0': 0,
                          'b3DA4': False, 's3C74': 0, 's3C78': 0, 's3C7C': 0, 's3C80': 0,
                          'f3667': False, 'physical': False, 'f366A': True, 'bounds': [0, 0, 0, 0]})

    def init_resources(self, run, t):
        """InitToyResources 0x10002260."""
        from sceneanim import FilmPlayer
        v = t['vars']
        players = []
        for base in ('FSHL_G1', 'FSHR_G1'):
            p = FilmPlayer(run.toy_strip(t['toy'], base))
            p.cur = 0
            players.append(p)
        v['pL'], v['pR'] = players
        t['away'] = None
        self.set_strip(t, v['pL'])
        v['b3C70'] = True
        v['s3DA0'] = 0

    @staticmethod
    def set_strip(t, p):
        """+0x3C2C = that Filmstrip."""
        t['player'] = p
        t['strip'] = p.strip
        t['frame'] = p.cur

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100013B0."""
        if first:
            init_adj(self, run, t, FISH_ADJ)

    def set_bounds(self, t, r):
        """vslot 0x2F0 0x10001250."""
        t['vars']['bounds'] = list(r)

    def bowl(self, t):
        """__RTDynamicCast(+0x3B68, Host -> AlpoSprite -> Sprite_Fish_G1)."""
        return t['vars'].get('host_toy')

    def swim(self, run, t):
        """0x10001E10."""
        from toybeh.Flowers import hold_point
        v = t['vars']
        v['s3C88'] += 1
        if v['s3C88'] >= v['s3C84']:
            l, tp, r, b = v['bounds']
            if l != r:
                v['s3C88'] = 0
                v['s3C84'] = (run.rand() >> 2) % 30 + 20
                x = cmod(run.rand() >> 2, r - l) + l
                y = cmod(run.rand() >> 2, b - tp) + tp
                hx, hy = hold_point(run, t)                     # vslot 0x3C
                v['s3C74'], v['s3C78'] = x - hx, y - hy
            else:
                v['s3C84'] = 1
            v['s3C7C'] = v['s3C80'] = 0
        k = v['s3C88'] + 1
        nx = cdiv(v['s3C74'] * k, v['s3C84'])
        ny = cdiv(v['s3C78'] * k, v['s3C84'])
        ddx, ddy = nx - v['s3C7C'], ny - v['s3C80']
        if ddx or ddy:
            x, y = get_draw_point(t)                            # vslot 0x34
            set_draw_point(t, x + ddx, y + ddy)                 # vslot 0x38
            bw = self.bowl(t)
            if bw is not None:
                run.beh[bw['id']].child_set_dirty(run, bw, t)
        v['s3C7C'], v['s3C80'] = nx, ny

    def pick(self, run, t):
        """0x10001900 over the table +0x3DA0 names."""
        v = t['vars']
        tbl = TABLES[v['s3DA0']]
        r = (run.rand() >> 2) % 1000
        i = 0
        while r >= 0 and i < len(tbl):
            e = tbl[i]
            if v['b3DA4']:
                w = e[1]
            else:
                bw = self.bowl(t)                               # vslot 0x220 GetGrabbing: +0x3C40
                w = e[2] if bw is not None and bw['vars'].get('s3C40') is not None else e[0]
            r -= w
            i += 1
        e = tbl[i - 1]
        v['s3DA0'] = e[3]
        v['script'] = e[4]

    def command(self, run, t, n):
        """A `*N` token."""
        v = t['vars']
        if n == 0:
            v['b3C70'] = not v['b3C70']
            self.set_strip(t, v['pL'] if v['b3C70'] else v['pR'])
        elif n == 1:
            bw = self.bowl(t)
            if bw is not None:
                run.beh[bw['id']].splash(run, bw)

    def step(self, run, t):
        """The script step of RunUpdate 0x10001F70 / 0x10001BB0 (and 0x10001670 / 0x100019D0, the
        same loop): until a group is pushed."""
        v = t['vars']
        while True:
            if v['script'] is None:
                self.pick(run, t)
            s = v['script']
            i = s.find(',')
            tok, v['script'] = (s[:i], s[i + 1:]) if i >= 0 else (s, None)
            if tok[:1] == '*':
                self.command(run, t, atol(tok[1:]))
                continue
            t['player'].push_group(tok)
            return

    def update(self, run, t):
        """Host RunUpdate 0x10001F70."""
        self.alpo_run_update(run, t)
        self.swim(run, t)
        if t['player'].empty():
            self.step(run, t)
        run.update_filmstrip_and_rect(t)


def atol(s):
    """MSVCRT atol: leading blanks, a sign, then digits."""
    s = s.lstrip(' \t\n\r\v\f')
    sign = 1
    if s[:1] in '+-' and s[:1]:
        sign = -1 if s[0] == '-' else 1
        s = s[1:]
    n = 0
    for c in s:
        if not c.isdigit():
            break
        n = n * 10 + ord(c) - 48
    return sign * n


CLASSES = {1: Fish}
