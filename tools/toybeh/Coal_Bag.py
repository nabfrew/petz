"""Coal Bag (Toyz/Coal Bag.toy; Snow_Scene's toys): mirror faithful/toybeh/Coal_Bag.js.

Two DLL classes (RCDATA 1003): LoadInfo 0 `Sprite_BagC_X1` (the bag, base BagC_X1) and 1
`Sprite_Coal_X1` "Coal" (a lump of coal).  GetSprite 0x10002230 switches on LoadInfo+0x308;
Host::InitFillToyz's DLLNew(2, path, 0) makes the bag.

The bag (ToySprite subclass; ctor 0x10001B10, main vtable 0x10004900, Host vtable 0x100048CC) is
the DLL's copy of the exe's treat box (tools/toybeh/_sprite_box.py, code for code) with item code
0x2E and the inside heights 20 (on the case shelf) / 25:
  InitToyHostStuff 0x10001CF0, GetNewCoal 0x10002090 (vslot 0x2F0; vslot 0x2F4 0x100021D0 =
  DLLNew(2, "\\Resource\\Toyz\\Coal Bag.toy", 1)), GetDropTest 0x10001D20, GetMoreRoom
  0x10001C10 (true), MoveAlpoInside 0x10001E00, RemAlpoExtraCode 0x10001E90 (the coal taken: a
  new one), FixRects 0x10001ED0.  Its own:
  InitToyExtraCode 0x100020D0: adj values, 5 rand() when `first`.
  PlayFoleySound 0x100021B0: only calls AlpoSprite::PlayFoleySound (not overridden here).

The coal (ToySprite; ctor inlined in GetSprite 0x10002282, main vtable 0x10004570): dropped slowly
on the Snow Scene's snowman (adj region 11) it sticks there: not physical, saveable, recorded at
shutdown and put back at start-up.
  ctor: +0x365E holeable, +0x3661 sboxable, +0x3662 tboxable = 1, +0x366A saveable = 0,
    +0x3669 physical = 1; the size +0x3C70 is not set.
  InitToyResources 0x100014C0: size = (rand()>>2) % 3 (1 rand()), then
    "\\Art\\Sprites\\Toyz\\BagC_X1\\Coal_X1.flm" (+0x1A = 0), BEvent; no _Away, no sounds.
  InitToyExtraCode 0x100015A0: a draw point other than (0, 0) (a restored coal): GetInstData
    "Coal IDCurrent Key" -> i, "Coal IDTotal Key" -> n; i == n - 1 (the last) -> n = -1;
    "%s %d's Physical" (i; 1 byte) -> +0x3669, "%s %d's Size" -> +0x3C70; SetInstData current =
    i + 1, total = n; SetSaveable(1), z = -50000, +0x3B7C = 1.  Then, when `first`, adj values
    with 4 rand().
  RunClicksGrabbed(group) 0x10001810: ToySprite's (Grabbed[size], the table 0x10006144).
  RemInHostExtraCode(host, grabbed, resting) 0x100017E0: ToySprite's (host, grabbed, Resting[size]
    0x1000615C): the grabbed group is passed through, NULL = "GrabbedA", so a lump of size B or C
    a pet picks up shows the smallest one's picture while it is held (the cursor's RunClicksGrabbed
    pushes the right one).  [ORIG-BUG OB-170]
  RunClicksDropped(a, b) 0x10001830: see run_clicks_dropped.
  dtor 0x10001230: g_ShlGlobals, shl+0x2C, shl+0x30, not the screen saver (g_SSvGlobals+0x10),
    GetSaveable, !(+0x39AC & 0x200): n = GetInstData("Coal IDTotal Key") (< 0: 0); shl+0x2D
    (shutting down) and not physical -> SetInstData Physical and Size of n, current = 0, total =
    n + 1; else DelInstData of both (n's: nothing there).
"""
import spritesearch as SS
from scenebeh._engine import get_draw_point
from toybeh._grab import GrabToy, toy_run_clicks_dropped, toy_run_clicks_grabbed
from toybeh._sprite_box import SpriteBox, item_vars
from toybeh._sprite_seed import adj_region
from toybeh._toy import Toy
from toybeh._toy_host import registry
from toybeh.White_Pillow import init_adj

BAG_ADJ = [(2, 0x2D), (6, 9), (7, 10), (8, 55, 11), (9, 55, 11), (10, 28, 5), (19, 15, 11), (26, 5, 11)]
GRABBED = ('GrabbedA', 'GrabbedB', 'GrabbedC')      # 0x10006144
DROPPED = ('DroppedA', 'DroppedB', 'DroppedC')      # 0x10006150
RESTING = ('RestingA', 'RestingB', 'RestingC')      # 0x1000615C
SPEED_MAX = 1.5                 # 0x100048A0
Z_STUCK = -50000                # +0x3B70 = 0xFFFF3CB0
TOTAL_KEY = 'Coal IDTotal Key'              # 0x100044E0
CURRENT_KEY = 'Coal IDCurrent Key'          # 0x100044CC
PHYSICAL_KEY = "%s %d's Physical"           # 0x100044A8
SIZE_KEY = "%s %d's Size"                   # 0x100044BC

FIXTURES = [{'scene': 'Snow_Scene', 'name': 'bag', 'ticks': 200, 'seed': 3},
            # a lump taken out (a new one made in the bag), stuck on the snowman (tick 36: event 0xD,
            # z -50000); the next thrown in the snow, picked up and let go there slowly (falls); the
            # first pulled off again and dropped beside the snowman
            {'scene': 'Snow_Scene', 'name': 'coal stuck on the snowman, coal in the snow', 'ticks': 170, 'seed': 3,
             'mouse': {'20': [['press', 280, 282]], '24': [['move', 220, 220]], '28': [['move', 160, 180]],
                       '36': [['release', 160, 180]],
                       '50': [['press', 280, 282]], '53': [['move', 330, 330]], '54': [['move', 380, 370]],
                       '55': [['release', 430, 410]],
                       '100': [['press', 160, 177]], '104': [['move', 240, 240]], '110': [['release', 240, 240]]}}]


class T(SpriteBox):
    ITEM_CODE = 0x2E

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100020D0."""
        if first:
            init_adj(self, run, t, BAG_ADJ)


def _within(r, q):
    """r inside q, every side inclusive (0x100018F9.., 0x100019E7..)."""
    return (q[0] <= r[0] <= q[2] and q[1] <= r[1] <= q[3] and q[0] <= r[2] <= q[2] and q[1] <= r[3] <= q[3])


class Coal(GrabToy):
    @staticmethod
    def name_of(index):
        return 'Coal'

    def __init__(self, run, t):
        """The ctor inlined at 0x10002282."""
        super().__init__(run, t)
        item_vars(t)
        t['vars'].update(name='Coal', physical=True, size=0)

    def init_resources(self, run, t):
        """InitToyResources 0x100014C0: the size first."""
        t['vars']['size'] = (run.rand() >> 2) % 3        # +0x3C70
        t['strip'] = run.toy_strip(t['toy'], 'COAL_X1')
        t['away'] = None
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100015A0."""
        v = t['vars']
        if get_draw_point(t) != (0, 0):
            self.restore(run, t)
        if first:
            init_adj(self, run, t, [(2, 0x2E), (6, 1), (7, 0x18), (8, v['size'] * 10, 6), (9, 5, 11),
                                    (10, 28, 5), (12, 10), (26, 10, 6)])

    def restore(self, run, t):
        """0x100015C9..0x100016FB.  PORT: without the records (or a registry) i and n, which the
        original leaves uninitialised, are 0."""
        v = t['vars']
        reg = registry(run)
        if reg is not None:
            i, n = reg.get(CURRENT_KEY, 0), reg.get(TOTAL_KEY, 0)
            if i == n - 1:
                n = -1
            v['physical'] = bool(reg.get(PHYSICAL_KEY % (v['name'], i), v['physical']))
            v['size'] = reg.get(SIZE_KEY % (v['name'], i), v['size'])
            reg.set(CURRENT_KEY, i + 1)
            reg.set(TOTAL_KEY, n)
        v['saveable'] = True
        t['z'] = Z_STUCK
        t['flag'] = True

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x100017E0.  [ORIG-BUG OB-170]"""
        Toy.rem_in_host_extra(self, run, t, grabbed, RESTING[t['vars']['size']])

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x10001810."""
        toy_run_clicks_grabbed(run, self, t, GRABBED[t['vars']['size']])

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10001830: r = GetDrawRect; `covered` = r inside another sprite's draw
        rect (Area_CollectHosts(the area, Match(0), 0, 0); not this, not the cursor); the area's
        GetAdjRegion(11) (vslot 0x48).  Not covered, speed +0x3BD8 <= 1.5 and r inside one of the
        region's rects -> stuck: SetPhysical(0), SetSaveable(1), z = -50000, +0x3B7C = 1,
        PushEventToAllPetz(0xD, this, g_EmptySprite, 0), PlayFoleySound(5, -1), ToySprite::
        RunClicksDropped(Resting[size], Resting[size]).  Else SetPhysical(1), SetSaveable(0), z = 0,
        ToySprite::RunClicksDropped(Dropped[size], Resting[size])."""
        v, r = t['vars'], t['rect']
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), 0, run)
        covered = any(q is not t and q is not SS.CURSOR and _within(r, q['rect']) for q in lst)
        rest = RESTING[v['size']]
        if covered or v['s3BD8'] > SPEED_MAX or not any(_within(r, q) for q in adj_region(run, 11)):
            v.update(physical=True, saveable=False)
            t['z'] = 0
            toy_run_clicks_dropped(run, self, t, DROPPED[v['size']], rest)
            return
        v.update(physical=False, saveable=True)
        t['z'] = Z_STUCK
        t['flag'] = True
        run.event(t, 'petEvent', 0xD)            # PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
        self.foley(run, t, 5, -1)
        toy_run_clicks_dropped(run, self, t, rest, rest)

    def destroy(self, ob, run, t):
        """The dtor 0x10001230 at shutdown (tools/caseshelf.py destroy_toys).  PORT: no screen saver;
        +0x39AC is not modelled (0)."""
        v = t['vars']
        if not (ob.shl.f2C and ob.shl.f30) or not v['saveable']:
            return
        n = max(ob.reg.get(TOTAL_KEY, -1), 0)
        if ob.shl.f2D and not v['physical']:
            ob.reg.set(PHYSICAL_KEY % (v['name'], n), False)
            ob.reg.set(SIZE_KEY % (v['name'], n), v['size'])
            ob.reg.set(CURRENT_KEY, 0)
            ob.reg.set(TOTAL_KEY, n + 1)
        else:
            ob.reg.delete(PHYSICAL_KEY % (v['name'], n))
            ob.reg.delete(SIZE_KEY % (v['name'], n))

    freed = destroy                              # freed in play (SceneRun.fix_should_i_be_deleted)


CLASSES = {1: Coal}
