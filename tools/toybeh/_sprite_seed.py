"""Sprite_Seed and the seed packets (Sprite_SBox): the exe's flower-seed classes (mirror:
faithful/toybeh/_sprite_seed.js).  The seed DLLs (Tulip, Daisy, Rose Seeds here) have two classes
(RCDATA 1003): LoadInfo 0 `Sprite_SBox_<X>` (the packet, tools/toybeh/_sprite_box.py with item code
0x1F, inside heights 15 / 20) and 1 `Sprite_Seed_<X>` (a seed); their own code is
InitToyResources (the seed's strips), the two InitToyExtraCode (adj values) and the packet's
PlayFoleySound (the treat boxes' bytes: _sprite_box.box_foley).

Sprite_Seed (main vtable 0x005AACD8, Host 0x005AACA4; the DLL's seed vtable 0x10003558):
  ctor 0x0057ED30: +0x365E holeable, +0x3661 sboxable, +0x3662 tboxable = 1, +0x366A saveable =
    0, +0x366C = 4; seed +0x3C70 = 1; rand#1: variant +0x3C74 = (rand()>>2) % 3; live +0x3C78 = 0,
    stages +0x3C7C = 5, level +0x3C80 = 5, left +0x3C84 = 1 (percent), quick +0x3C88 = 0; rand#2:
    timer +0x3C8C = (rand()>>2) % 0x380 + 0x70; bite +0x3C90 = 10.   -> 2 rand() per seed.
  InitToyExtraCode 0x0057EF60 (after the DLL's adj values): `first` false (a plant restored by
    LoadToyz) -> SetLive (vslot 0x2F4), level = 1, quick = 0, left = (stages * 100 - 100) /
    stages, timer = (rand()>>2) % 0x70 + 0x380, PushGroup(Bloom[level + variant * 6]).
  RunAlways 0x0057EFF0 (Host +4): see run_always.
  SetLive 0x0057F520: sboxable, tboxable = 0; +0x365C/D/E/+0x3660 = 1, saveable = 1, clipable
    +0x3665 = 0, grabbable +0x3667 = 0, +0x366C = 5, seed = 0, live = 1.
  SetDead 0x0057F580: clipable = 1, saveable = 0, live = 0.
  GetLive 0x0057EE70 / GetRooted 0x0057F6F0 (vslot 0x264): live.
  RunClicksGrabbed 0x0057F320: a seed -> ToySprite's("GrabbedA"); else SetDead (vslot 0x2F8),
    ToySprite's("GrabbedB") (a plant pulled up dies).
  RunClicksDropped 0x0057F360: a seed -> timer = (rand()>>2) % 0x70 + 0x380, ToySprite's
    ("DroppedA", "RestingA"); else ToySprite's("DroppedB", "RestingB").
  RemInHostExtraCode 0x0057F700: ToySprite's with (a seed: "GrabbedA" / "RestingA"; live:
    "GrabbedB" / Planted[level + variant * 6]; else "GrabbedB" / "RestingB").
  SetUsed 0x0057F3C0: live and the frame stack empty -> PushGroup(Used[..]), PushGroup(Planted
    [..]); else PlayFoleySound(1, -1).
  GetEatenSize 0x0057EE80 (left), GetFullyEatenSize 0x0057EE90 (bite), GetEatOffset 0x0057F690 (a
    clamped to [-50, 50]: (-(a / 4), -5)), Eat 0x0057F5A0 (see eat).
Group tables, index level + variant * 6: Used 0x006329A4 (UsedAA..UsedCF), Bloom 0x006329EC (the
  Used table with BloomAA / BloomBA / BloomCA at level 0), Planted 0x00632A34 (PlantedAA..CF; the
  original's entries 4 and 5 read "PlantedDE" / "PlantedDF": groups the strips do not have, so
  PushGroup does nothing there).
"""
from scenebeh._engine import cdiv, get_draw_point, alpo_run_always
from toybeh._grab import GrabToy, toy_run_clicks_grabbed, toy_run_clicks_dropped
from toybeh._sprite_box import SpriteBox, box_foley, item_vars
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

USED = ['Used%s%s' % (v, l) for v in 'ABC' for l in 'ABCDEF']                   # 0x006329A4
BLOOM = [('Bloom' if l == 'A' else 'Used') + v + l for v in 'ABC' for l in 'ABCDEF']   # 0x006329EC
PLANTED = ['Planted%s%s' % (v, l) for v in 'ABC' for l in 'ABCDEF']             # 0x00632A34
PLANTED[4], PLANTED[5] = 'PlantedDE', 'PlantedDF'                               # sic

SEED_ADJ = [(2, 31), (6, 3), (7, 27), (8, 10, 11), (9, 10, 11), (10, 28, 11), (11, 25, 11), (12, 1),
            (26, 15, 11), (28, 100)]
BOX_ADJ = [(2, 30), (6, 9), (7, 27), (8, 55, 11), (9, 55, 11), (10, 28, 5), (11, 10, 11), (19, 15, 11),
           (26, 5, 11)]
Z_PLANTED = -10000          # RunAlways: +0x3B70 = 0xFFFFD8F0 for a live plant


def timer(run):
    """The inlined (rand()>>2) % 0x70 + 0x380."""
    return (run.rand() >> 2) % 0x70 + 0x380


class SpriteSeed(GrabToy):
    BASE = None          # the DLL's seed strip, e.g. 'SEED_T1' (InitToyResources 0x10001120)
    ADJ = SEED_ADJ

    @staticmethod
    def name_of(index):
        return 'Seed'

    def __init__(self, run, t):
        """Sprite_Seed::Sprite_Seed 0x0057ED30."""
        super().__init__(run, t)
        item_vars(t)
        v = t['vars']
        v['seed'] = True                                   # +0x3C70
        v['variant'] = (run.rand() >> 2) % 3               # +0x3C74
        v['live'] = False                                  # +0x3C78
        v['rooted'] = False      # GetRooted (vslot 0x264) = live, for spritesearch / goalfilters
        v['stages'] = 5                                    # +0x3C7C
        v['level'] = 5                                     # +0x3C80
        v['left'] = 1                                      # +0x3C84
        v['quick'] = 0                                     # +0x3C88
        v['timer'] = (run.rand() >> 2) % 0x380 + 0x70      # +0x3C8C
        v['bite'] = 10                                     # +0x3C90

    def init_resources(self, run, t):
        """The DLL's InitToyResources 0x10001120: \\Art\\Sprites\\Toyz\\<packet>\\<BASE>.flm and
        <BASE>_Away.flm, frame 0."""
        t['strip'] = run.toy_strip(t['toy'], self.BASE)
        t['away'] = run.toy_strip(t['toy'], self.BASE + '_AWAY')
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """The DLL's InitToyExtraCode 0x10001250 (adj values when `first`), then
        Sprite_Seed::InitToyExtraCode 0x0057EF60."""
        if first:
            init_adj(self, run, t, self.ADJ)
        self.seed_init_extra(run, t, first)

    def seed_init_extra(self, run, t, first):
        """Sprite_Seed::InitToyExtraCode 0x0057EF60 (see the docstring; `first`: nothing)."""
        if first:
            return
        v = t['vars']
        self.set_live(run, t)
        v['level'] = 1
        v['quick'] = 0
        v['left'] = cdiv(v['stages'] * 100 - 100, v['stages'])
        v['timer'] = timer(run)
        t['player'].push_group(BLOOM[v['level'] + v['variant'] * 6])

    def set_live(self, run, t):
        """SetLive 0x0057F520 (vslot 0x2F4): rooted where it was dropped; the grab cursor
        +0x366C = 5 (0x0057F55A; the ctor's 4); baskable +0x365C, caseable +0x365D = 1."""
        v = t['vars']
        v.update(sboxable=False, tboxable=False, holeable=True, saveable=True, clipable=False,
                 f365C=True, caseable=True, f3660=True, f3667=False, seed=False, live=True, rooted=True, grab_curs=5)

    def set_dead(self, run, t):
        """SetDead 0x0057F580 (vslot 0x2F8)."""
        t['vars'].update(clipable=True, saveable=False, live=False, rooted=False)

    def run_always(self, run, t):
        """Sprite_Seed::RunAlways 0x0057EFF0 (Host +4): AlpoSprite::RunAlways (re-arm), then
        a seed lying in an Area (+0x3B68 cast to Area) and not grabbed: timer = max(timer - 1, 0);
          at 0: its draw point in a rect of the area's GetAdjRegion(2) (Area vslot 0x48; the
          region's owner +0x2C is NULL for the areas: the bounding rect, then each rect, l <= x < r,
          t <= y < b, 0x0057FCE0) -> SetLive (vslot 0x2F4), level = stages, left = 0, quick = 0,
          timer = (rand()>>2) % 0x70 + 0x380, PushGroup(Bloom[level + variant * 6]).
        live: timer = max(timer - 1, 0); level and timer 0 -> level = max(level - 1, 0), left =
          (stages - level) * 100 / stages, timer = quick ? (rand()>>2) % 0x38 + 0xE0 : % 0x70 +
          0x380, quick = max(quick - 1, 0), PushGroup(Bloom[..]); then SetGrabable(level == 0)
          (vslot 0x21C: the full bloom can be picked).
        Not grabbed: z +0x3B70 = live ? -10000 : 0."""
        alpo_run_always(t)
        v = t['vars']
        if v['seed'] and run.in_area(t) and v.get('s3C40') is None:
            v['timer'] = max(v['timer'] - 1, 0)
            if v['timer'] == 0:
                x, y = get_draw_point(t)
                if any(r[0] <= x < r[2] and r[1] <= y < r[3] for r in adj_region(run, 2)):
                    self.set_live(run, t)
                    v['level'] = v['stages']
                    v['left'] = cdiv((v['stages'] - v['level']) * 100, v['stages'])
                    v['quick'] = 0
                    v['timer'] = timer(run)
                    t['player'].push_group(BLOOM[v['level'] + v['variant'] * 6])
        if v['live']:
            v['timer'] = max(v['timer'] - 1, 0)
            if v['level'] != 0 and v['timer'] == 0:
                v['level'] = max(v['level'] - 1, 0)
                v['left'] = cdiv((v['stages'] - v['level']) * 100, v['stages'])
                v['timer'] = (run.rand() >> 2) % 0x38 + 0xE0 if v['quick'] else timer(run)
                v['quick'] = max(v['quick'] - 1, 0)
                t['player'].push_group(BLOOM[v['level'] + v['variant'] * 6])
            v['f3667'] = v['level'] == 0
        if v.get('s3C40') is None:
            t['z'] = Z_PLANTED if v['live'] else 0

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x0057F320."""
        if t['vars']['seed']:
            toy_run_clicks_grabbed(run, self, t, 'GrabbedA')
            return
        self.set_dead(run, t)
        toy_run_clicks_grabbed(run, self, t, 'GrabbedB')

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x0057F360."""
        if t['vars']['seed']:
            t['vars']['timer'] = timer(run)
            toy_run_clicks_dropped(run, self, t, 'DroppedA', 'RestingA')
        else:
            toy_run_clicks_dropped(run, self, t, 'DroppedB', 'RestingB')

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x0057F700."""
        v = t['vars']
        if v['seed']:
            g, r = 'GrabbedA', 'RestingA'
        elif v['live']:
            g, r = 'GrabbedB', PLANTED[v['level'] + v['variant'] * 6]
        else:
            g, r = 'GrabbedB', 'RestingB'
        Toy.rem_in_host_extra(self, run, t, g, r)

    def set_used(self, run, t, who=None):
        """SetUsed 0x0057F3C0 (vslot 0x278)."""
        v = t['vars']
        p = t['player']
        if v['live'] and p.empty():
            i = v['level'] + v['variant'] * 6
            p.push_group(USED[i])
            p.push_group(PLANTED[i])
            return
        self.foley(run, t, 1, -1)

    def set_rush(self, run, t, n):
        """Sprite_Seed::SetRush(n) 0x0057F450 (vslot 0x2FC; a spray bottle's mist calls it with 3:
        tools/toybeh/_sprite_spra.py): live and the frame stack empty -> PushGroup(Used[level +
        variant * 6]); then (live or not) quick +0x3C88 = min(level, n); timer +0x3C8C = min(timer,
        quick ? (rand()>>2) % 0x38 + 0xE0 : % 0x70 + 0x380) (ONE rand()); -> quick."""
        v = t['vars']
        if v['live'] and t['player'].empty():
            t['player'].push_group(USED[v['level'] + v['variant'] * 6])
        v['quick'] = min(v['level'], n)
        tm = (run.rand() >> 2) % 0x38 + 0xE0 if v['quick'] else timer(run)
        v['timer'] = min(v['timer'], tm)
        return v['quick']

    # -- the eating pet (vslots 0x254..0x264) -------------------------------------------------
    def get_eaten_size(self, run, t):
        """GetEatenSize 0x0057EE80: left +0x3C84."""
        return t['vars']['left']

    def get_fully_eaten_size(self, run, t):
        """GetFullyEatenSize 0x0057EE90: bite +0x3C90."""
        return t['vars']['bite']

    def get_rooted(self, run, t):
        """GetRooted 0x0057F6F0: live."""
        return t['vars']['live']

    def eat(self, run, t):
        """Eat 0x0057F5A0 -> bool: stages -> left = max(left - bite, 0); left -> level = stages -
        left / (100 / stages) - 1, else level = stages; done = left == 0 (no stages: false); timer =
        quick ? (rand()>>2) % 0x38 + 0xE0 : % 0x70 + 0x380 (one rand()); the frame stack empty ->
        PushGroup(Used[level + variant * 6])."""
        v = t['vars']
        st = v['stages']
        done = False
        if st:
            left = max(v['left'] - v['bite'], 0)
            v['left'] = left
            if left:
                st = st - cdiv(left, cdiv(100, st)) - 1
            v['level'] = st
            done = left == 0
        v['timer'] = (run.rand() >> 2) % 0x38 + 0xE0 if v['quick'] else timer(run)
        if t['player'].empty():
            t['player'].push_group(USED[v['level'] + v['variant'] * 6])
        return done

    @staticmethod
    def get_eat_offset(a):
        """GetEatOffset 0x0057F690: a clamped to [-50, 50], (-(a / 4), -5)."""
        a = min(a, 0x32)
        a = max(a, -0x32)
        return (-cdiv(a, 4), -5)


def adj_region(run, n):
    """Area::GetAdjRegion(n) 0x00526EB0 of the current area (tools/xregion.py from the scene's
    adjRegion; computed once per scene)."""
    import xregion as XR
    c = getattr(run, '_adj_regions', None)
    if c is None or c[0] is not run.sc:
        c = run._adj_regions = (run.sc, XR.area_adj_regions(run.sc))
    return c[1].get(n, ())


class SpriteSBox(SpriteBox):
    """The packet: Sprite_SBox (tools/toybeh/_sprite_box.py) with the seed DLLs' code."""
    ITEM_CODE = 0x1F
    CASE, FLOOR = 15, 20
    ABLE = 'sboxable'
    ADJ = BOX_ADJ

    def init_extra(self, run, t, first):
        """The DLL's InitToyExtraCode 0x10001360: adj values when `first` (6 rand())."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        """The DLL's PlayFoleySound 0x10001460 (_sprite_box.box_foley)."""
        box_foley(run, t, kind, flavor)
