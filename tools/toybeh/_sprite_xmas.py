"""The Xmas Light Box and the Xmas Ornament Box, their lights and ornaments, and what the Xmas Tree
shares with them (mirror: faithful/toybeh/_sprite_xmas.js).  Lights' DLL "L", ornaments' DLL "O".

The box (class 0; Host EOpen 1)          L (Sprite_Xmas_O2)   O (Sprite_Xmas_O1)
  InitToyHostStuff: InitHost(1, 0, 0)    0x10002400           0x10001EE0      (empty until a click)
  InitToyExtraCode                       0x10002950           0x100023A0
  GetDropTest (0x1A8)                    0x10002420           0x10001F00      code 0x2B / 0x2A -> 2
  MoveAlpoInside (H+0x14)                0x10002500           0x10001FE0      as Sprite_TBox's
  FixRects (0x1B0)                       0x10002590           0x10002070
  Host RunClicks (H+0)                   0x10002A50           0x100024A0
  GetNew(kind) (0x2F0)                   0x10002900           0x10002350
The compartments (four lights, three ornaments: FixRects' tail, whatever the flag) are picked by a left
press: a new item of that kind is made in the box, event 0xD to every pet, +0x49C = 10; then
AlpoSprite::RunClicks lets the item, the box's top child, take the press: only its grab rect, the box's
inside rect (the top 25 pixels), counts.  A press in the lower part of a compartment picks the box up
and leaves the new item in it.  GetSprite's class 1 is the item (new_child).

The item (class 1)                       L (Sprite_Xmas_L1)   O (Sprite_Xmas_B1)
  ctor                                   0x10001120           0x10001120
  dtor                                   0x10001290           0x10001250
  SetKind / GetKind (0x2F0 / 0x2F4)      0x10001220 / 30      0x10001200 / 10
  SetSpeed / GetSpeed (0x2F8 / 0x2FC)    0x10001240 / 50      -
  InitToyResources                       0x100014B0           0x10001470
  InitToyExtraCode                       0x100016C0           0x10001650
  RemInHostExtraCode                     0x10001800           0x10001770
  GetDropTest                            0x10001840           0x100017B0      a tree dropped on it: 0
  RunClicksDropped                       0x10001870           0x100017E0
  RunUpdate                              0x10002060           -               (the blinking)
  PlayFoleySound                         0x100021B0           0x10001C70
Fields: +0x3C70 the kind, +0x3C74 hung on a tree, a light's +0x3C78 blink count, +0x3C7C blink speed.
"<Light / Ornament> <id>'s HungKey" / ColorKey / PhysicalKey hold +0x3C74, +0x3C70 and +0x3669 (the dtor
at shutdown; DelInstData for one freed in play).  Both only while the item is saveable: one that hangs on
a tree is not (the tree saves it), so the keys of one saved free, loaded and then hung stay behind, and a
later item with that id takes their colour  [ORIG-BUG OB-175].

A light's blinking (RunUpdate): with the strip's script over, a count >= 0 pushes BlinkOnA (count 0) and
counts up, a negative one pushes "BlickOffA" (the strip has BlinkOffA: nothing is pushed) and counts down.
The two limits (+-14 x the speed) are compared the wrong way round, so the count turns at once: the
light never waits its speed out, and HangingB (steadily lit, count 1) is never reached
[ORIG-BUG OB-174].
"""
from scenebeh._engine import get_draw_point
from toybeh import _grab as G
from toybeh._grab import GrabToy, cursor_in, press_frame, user_grab, user_stopped, get_grabbing
from toybeh._sprite_box import SpriteBox
from toybeh._toy_host import ToyHost, fix_session_id, init_host, registry
from toybeh.White_Pillow import init_adj
import spritesearch as SS

LIGHT, ORNAMENT, TREE = 0x2B, 0x2A, 0x2C       # adj 2


def rand2(run, lo, hi):
    """rand2 0x0046C0E0."""
    return lo + (run.rand() >> 2) % (hi - lo + 1)


def chance(run, n):
    """percentChance (vslot 0x2BC) 0x00520D10."""
    return (run.rand() >> 2) % 100 < n


def pick_from2(run, a, b):
    """PickFrom2 0x0046BF20."""
    return b if (run.rand() >> 2) % 2 else a


def code_of(q):
    """GetAdjValue(2) of a sprite of the area (only toys carry the three codes)."""
    return q['vars']['adj'][2] if isinstance(q, dict) and 'toy' in q else None


def with_codes(run, codes):
    """GetHostList(the current area, AdjMatch(any of adj 2 == codes), 0)."""
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), 0, run)
    return [q for q in lst if code_of(q) in codes]


def overlap(a, b):
    return a[0] < b[2] and a[1] < b[3] and a[2] > b[0] and a[3] > b[1]


class XmasBox(SpriteBox):
    GRAB_CURS = 4                 # +0x366C: a ToySprite of the DLL's own, no Sprite_TBox: AlpoSprite's 0x00520308
    CASE, FLOOR = 20, 25
    ADJ = ()

    def init_extra(self, run, t, first):
        if first:
            init_adj(self, run, t, self.ADJ)

    def init_host_stuff(self, run, t):
        """InitToyHostStuff: InitHost(1, false, 0); the box is empty."""
        init_host(run, t, 1, lambda m, r: self.real_fill_once(run, t, m, r))

    def rem_alpo_extra(self, run, t, q):
        """RemAlpoExtraCode: AlpoSprite's."""
        ToyHost.rem_alpo_extra(self, run, t, q)

    def get_drop_test(self, run, t, d):
        r = t['vars']['inside']
        x, y = get_draw_point(d)
        if not (r[0] <= x < r[2] and r[1] <= y < r[3]) and not cursor_in(run, r):
            return 0
        if code_of(d) == self.ITEM_CODE and self.get_more_room(run, t):
            return 2
        return 1 if run.in_area(t) else 0

    def compartments(self, r):
        raise NotImplementedError

    def fix_rects(self, run, t, flag):
        super().fix_rects(run, t, flag)
        t['vars']['cells'] = self.compartments(t['rect'])

    def click_allowed(self, run, t):
        """L: the box's host not g_Case (an Area never is)."""
        return True

    def click(self, run, t):
        """Host RunClicks: not grabbed, s_UserGrab and s_UserStop empty, in an Area, a left press."""
        if (get_grabbing(t) is None and user_grab(run) is None and not user_stopped(run) and run.in_area(t)
                and press_frame(run) and self.click_allowed(run, t)):
            for kind, r in enumerate(t['vars']['cells']):
                if cursor_in(run, r):
                    self.get_new_kind(run, t, kind)
                    break
            G.set_49c(run)
            run.event(t, 'petEvent', 0xD)            # PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
        super().click(run, t)

    def get_new_kind(self, run, t, kind):
        """vslot 0x2F0: DLLNew (vslot 0x2F4), +0x3C70, InitToy(1, NULL), MoveAlpoInside(it, NULL)."""
        q = run.dll_new(t['toy'], 1)
        q['vars']['s3C70'] = kind
        run.init_toy(q, True)
        self.move_alpo_inside(run, t, q, None)
        return q


class XmasItem(GrabToy):
    GRAB_CURS = 5                 # +0x366C: L 0x100011DC, O 0x100011DB
    KEY = NAME = None             # "Light" / "Ornament", the LoadInfo name
    BASES = ()
    KIND_ADJ = ()                 # adj 6 by the kind
    ADJ = ()
    LIGHTS = False

    @classmethod
    def name_of(cls, index):
        return cls.NAME

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'name': self.NAME, 'f365E': True, 'saveable': False, 's3C70': 0, 's3C74': False})
        t['drop_test'] = lambda r, d: self.item_drop_test(r, t, d)

    def keys(self, t):
        return ["%s %d's %s" % (self.KEY, t['sid'], k) for k in ('HungKey', 'ColorKey', 'PhysicalKey')]

    def init_resources(self, run, t):
        """InitToyResources: the three keys, then the strip of the kind.  Hung or not physical: adj 4 = 100,
        saveable, (a light: percentChance(50) -> its count 0, else -1), adj 0x1C = 0."""
        v = t['vars']
        fix_session_id(run, t)                       # InitAlpoSprite's (vslot 0x1F8), just before
        reg = registry(run)
        if reg is not None:                          # [ORIG-BUG OB-175]
            hung, kind, phys = self.keys(t)
            v['s3C74'] = bool(reg.get(hung, v['s3C74']))
            v['s3C70'] = reg.get(kind, v['s3C70'])
            v['physical'] = bool(reg.get(phys, v.get('physical', True)))
        if v['s3C74'] or not self.get_physical(run, t):
            self.set_adj(t, 4, 100)
            v['saveable'] = True
            if self.LIGHTS:
                v['s3C78'] = 0 if chance(run, 50) else -1
            self.set_adj(t, 0x1C, 0)
        t['strip'] = run.toy_strip(t['toy'], self.BASES[v['s3C70']])
        t['away'] = None
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """InitToyExtraCode."""
        if first:
            self.set_adj(t, 2, self.ADJ[0][1])
            self.set_adj(t, 6, self.KIND_ADJ[t['vars']['s3C70']])
            init_adj(self, run, t, self.ADJ[1:])

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode: hung -> HangingA for both."""
        hung = t['vars']['s3C74']
        super().rem_in_host_extra(run, t, 'HangingA' if hung else 'GrabbedA', 'HangingA' if hung else 'RestingA')

    def destroy(self, ob, run, t):
        """The dtor's own part: shl+0x2C, shl+0x30, not the screen saver, GetSaveable, not +0x39AC & 0x200:
        shl+0x2D (shutting down) -> SetInstData x 3, else DelInstData x 3.  [ORIG-BUG OB-175]"""
        v = t['vars']
        if not (ob.shl.f2C and ob.shl.f30) or not v.get('saveable', True):
            return
        for k, x in zip(self.keys(t), (bool(v['s3C74']), v['s3C70'], bool(v.get('physical', True)))):
            if ob.shl.f2D:
                ob.reg.set(k, x)
            else:
                ob.reg.delete(k)

    freed = destroy                                  # SceneRun.fix_should_i_be_deleted

    def item_drop_test(self, run, t, d):
        """GetDropTest: a tree -> 0, else AlpoSprite's 0x00521A20."""
        if code_of(d) == TREE:
            return 0
        x, y = get_draw_point(d)
        r = t['rect']
        hit = (r[0] <= x < r[2] and r[1] <= y < r[3]) or cursor_in(run, r)
        return 1 if hit and run.in_area(t) else 0

    # -- let go ----------------------------------------------------------------------------
    def hang_on_tree(self, run, t):
        """RunClicksDropped's first part: every tree of the area is asked its GetDropTest(this) (which hangs
        this on it, or throws it off: Xmas_Tree.py); then not physical and over the tree, and no other
        light or ornament over this one -> hung.  One found in the way counts for the trees after it
        too."""
        done = blocked = False
        for tree in with_codes(run, (TREE,)):
            tree['drop_test'](run, t)
            if self.get_physical(run, t) or not overlap(tree['rect'], t['rect']):
                continue
            for q in with_codes(run, (LIGHT, ORNAMENT)):
                if blocked:
                    break
                if q is not t and overlap(t['rect'], q['rect']):
                    blocked = True
            if blocked:
                continue
            t['vars']['s3C74'] = done = True
            if self.LIGHTS:
                t['vars']['s3C78'] = 0
            self.foley(run, t, 5 if self.LIGHTS else 1, -1)
            G.toy_run_clicks_dropped(run, self, t, 'HungA', 'HangingA')
        return done


def hang_on_wall(run, beh, t, dropped, resting):
    """L 0x10001C1E..: not on a tree.  +0x3C74 = 0; nothing else of the area (whatever it is: the picture
    frames ask only the grabable ones) over the draw rect (bottom + 7), the speed at most 1.0 and the rect on
    the wall region -> SetPhysical(0), SetSaveable(1), z -50000, foley 5, HungA / HangingA; else physical,
    not saveable, z 0, ToySprite's."""
    v = t['vars']
    r = list(t['rect'])
    r[3] += 7
    on = G.wall_mount_test(run, t, r, False)
    v['physical'], v['saveable'] = not on, on
    v['s3C74'], v['s3C78'] = False, 0
    t['z'] = -50000 if on else 0
    if on:
        t['flag'] = True
        beh.foley(run, t, 5, -1)
        dropped, resting = 'HungA', 'HangingA'
    G.toy_run_clicks_dropped(run, beh, t, dropped, resting)
