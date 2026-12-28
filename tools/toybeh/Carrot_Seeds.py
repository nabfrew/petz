"""Carrot Seeds (Toyz/Carrot Seeds.toy, the Toy Closet): mirror faithful/toybeh/Carrot_Seeds.js.

A seed DLL (tools/toybeh/_sprite_seed.py): LoadInfo 0 the packet `Sprite_SBox_C1` (vtable
0x10003974; its InitToyExtraCode 0x10001ED0, PlayFoleySound 0x10001FD0 and GetNewSeed helper
0x100021F0 are Rose Seeds' code byte for byte), 1 the carrot `Sprite_Seed_C1` ("Carrot", vtable
0x100035C8, Host vtable 0x10003594: Sprite_Seed's RunAlways).  The carrot overrides
RunClicksDropped, RemInHostExtraCode, InitToyResources, InitToyExtraCode and the dtor, and adds
vslot 0x300.  The seed grows in an area's adj region 2 as the flowers do (variant always 0: Bloom
/ Used / Planted A; the strip has no BloomAA, so level 0 pushes nothing), the grown carrot (level
0, grabbable) pulled up is dead (Sprite_Seed::RunClicksGrabbed: GrabbedB), and dropped slowly on
the Snow Scene's snowman (adj regions 11 / 12, the only area that has them) it sticks there as its
nose: not physical, saveable, UsedB<orientation> (the DLL's table 0x1000518C: UsedBA..UsedBF),
recorded at shutdown and put back at start-up.

  ctor 0x10001120: Sprite_Seed ctor 0x0057ED30 (2 rand()), then +0x365E holeable, +0x3661
    sboxable, +0x3662 tboxable = 1, +0x366A saveable = 0, +0x3669 physical = 1, orientation
    +0x3C98 = -1, +0x3C9C = 1 (read nowhere in the DLL).
  InitToyResources 0x10001510: \\Art\\Sprites\\Toyz\\SBox_C1\\Seed_C1.flm, Seed_C1_Away.flm (+0x1A
    = 0), and BannerAble vslot 8 BEvent_Seed_C1.txt (tools/banner.py CLASS_BASE).
  InitToyExtraCode 0x100016A0 (first, arg2):
    p = GetDrawPoint (vslot 0x34); p != (0, 0): n = GetInstData("Carrot IDTotal Key") (4 bytes;
      absent: 0); the first i < n with GetInstData("%s %d's Location", i) (8 bytes; absent: (0,
      0)) == p -> vslot 0x300 (0x10001640), GetInstData("%s %d's Physical", i) into +0x3669 (1
      byte), "%s %d's Orientation" into +0x3C98 (4), PushGroup(orientation ? table[o] :
      table[4]: an orientation 0 comes back as UsedBE), SetAdjValue (0x1C, 1), (0xC, 1), (0xB, 1),
      (8, 100), SetDrawPoint (vslot 0x38) at the location, z +0x3B70 = -50000, +0x3B7C = 1.
    first -> SetAdjValue (2, 31), (6, 3), (7, 27), (8, 20), (9, 10 + r % 11), (10, 28 + r % 11),
      (11, 25 + r % 11), (12, 1), (26, 15 + r % 11), (28, 100) (4 rand(), r = rand() >> 2).
    variant +0x3C74 = 0; orientation -1 -> (rand() >> 2) % 6; physical -> Sprite_Seed::
    InitToyExtraCode(first, arg2).
    rand() at creation: packet 6, then GetNewSeed's carrot 2 + 4 + 1 = 7.
  vslot 0x300 0x10001640: sboxable, tboxable, +0x365C, caseable +0x365D, holeable +0x365E,
    +0x3660, physical, seed, live = 0; saveable, grabbable +0x3667, clipable +0x3665 = 1; grab
    cursor +0x366C = 5.
  RunClicksDropped(a, b) 0x10001A60: a seed -> ToySprite::RunClicksDropped(a, b) (no timer
    re-draw: Sprite_Seed's is not called).  Else p = GetDrawPoint; the current area's hosts
    (0x10002390: Area_CollectHosts, Match(0), flags 0); `over` = one of them (not this, not the
    cursor) has p in its GetDrawRect (l <= x < r, t <= y < b).  Not `over`, speed +0x3BD8 <= 1.5
    (0x10003908) and p in a rect of adj region 11 (the first such rect ends the search; n = 1 +
    the index of the first rect of region 12 holding p, else 0) -> the nose: SetPhysical(0),
    SetSaveable(1), SetCaseable(0), SetAdjValue (2, 47), (0x1C, 1), (0xC, 1), (0xB, 1), (8, 100),
    z = -50000, +0x3B7C = 1, PushEventToAllPetz(0xD, this, g_EmptySprite, 0),
    PlayFoleySound(5, -1); 0 < n < 4 and the orientation not in 3..5 -> 3 + (rand() >> 2) % 3;
    3 < n < 7 and not in 0..2 -> (rand() >> 2) % 3; ToySprite::RunClicksDropped(table[o],
    table[o]).  Otherwise SetPhysical(1), SetSaveable(0), SetCaseable(1), z = 0, SetAdjValue (2,
    31), (0x1C, 100), (0xC, 50), (0xB, 50), (8, 20), ToySprite::RunClicksDropped("GrabbedB",
    "RestingB") (sic: GrabbedB as the dropped group).  (The nose's z is 0 again at the next
    RunAlways: Sprite_Seed's sets z = live ? -10000 : 0 whenever it is not grabbed.)
  RemInHostExtraCode(host, -, -) 0x100019D0: resting = a seed: "RestingA"; live: Planted[level +
    variant * 6] (the DLL's copy 0x10005144 of the exe's table, "PlantedDE"/"DF" included);
    GetPhysical: "RestingB"; else table[orientation]; grabbed = a seed ? "GrabbedA" : "GrabbedB";
    ToySprite::RemInHostExtraCode(host, grabbed, resting).
  dtor 0x10001240: g_ShlGlobals, shl+0x2C, shl+0x30, not the screen saver (g_SSvGlobals+0x10),
    GetSaveable, !(+0x39AC & 0x200), shl+0x2D (shutting down), not physical, not a seed ->
    n = GetInstData("Carrot IDTotal Key") (< 0: 0); SetInstData("%s %d's Physical", n) (+0x3669,
    1 byte), "%s %d's Orientation" (4), "%s %d's Location" (the rect's centre, 8),
    "Carrot IDCurrent Key" = 0 (read by nothing), "Carrot IDTotal Key" = n + 1.  The records are
    never deleted: every shutdown appends one per nose, and the start-up search takes the first
    (oldest) record at a location.
"""
from scenebeh._engine import get_draw_point, set_draw_point
import spritesearch as SS
from toybeh._grab import toy_run_clicks_dropped
from toybeh._sprite_box import item_vars
from toybeh._sprite_seed import PLANTED, SpriteSBox, SpriteSeed, adj_region
from toybeh._toy import Toy
from toybeh._toy_host import registry
from toybeh.White_Pillow import init_adj

ORIENT = ['UsedB%s' % c for c in 'ABCDEF']           # 0x1000518C
CARROT_ADJ = [(2, 31), (6, 3), (7, 27), (8, 20), (9, 10, 11), (10, 28, 11), (11, 25, 11), (12, 1),
              (26, 15, 11), (28, 100)]
NOSE_ADJ = [(2, 47), (0x1C, 1), (0xC, 1), (0xB, 1), (8, 100)]          # 0x10001D87..
LOOSE_ADJ = [(2, 31), (0x1C, 100), (0xC, 50), (0xB, 50), (8, 20)]       # 0x10001CFA..
RESTORE_ADJ = [(0x1C, 1), (0xC, 1), (0xB, 1), (8, 100)]                 # 0x1000183C..
SPEED_MAX = 1.5                  # 0x10003908
Z_NOSE = -50000                  # +0x3B70 = 0xFFFF3CB0
TOTAL_KEY = 'Carrot IDTotal Key'
CURRENT_KEY = 'Carrot IDCurrent Key'
PHYSICAL_KEY = "%s %d's Physical"
ORIENT_KEY = "%s %d's Orientation"
LOCATION_KEY = "%s %d's Location"


def _in(r, x, y):
    return r[0] <= x < r[2] and r[1] <= y < r[3]


class T(SpriteSBox):
    pass


class Carrot(SpriteSeed):
    BASE = 'SEED_C1'
    ADJ = CARROT_ADJ
    NAME = 'Carrot'          # +0x369A: the RCDATA 1003 entry's name

    def __init__(self, run, t):
        """ctor 0x10001120 (after Sprite_Seed's)."""
        super().__init__(run, t)
        item_vars(t)
        v = t['vars']
        v['physical'] = True                     # +0x3669
        v['orient'] = -1                         # +0x3C98
        v['f3C9C'] = True

    def _name(self, t):
        return t['vars'].get('name') or self.NAME

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100016A0 (see the docstring)."""
        v = t['vars']
        x, y = get_draw_point(t)
        found, loc = -1, [0, 0]
        reg = registry(run)
        if (x, y) != (0, 0) and reg is not None:
            n = reg.get(TOTAL_KEY, 0)
            i = 0
            while i < n and found == -1:
                loc = list(reg.get(LOCATION_KEY % (self._name(t), i), [0, 0]))
                if loc == [x, y]:
                    found = i
                i += 1
            if found >= 0:
                self.set_stuck(run, t)
                v['physical'] = bool(reg.get(PHYSICAL_KEY % (self._name(t), found), v['physical']))
                v['orient'] = reg.get(ORIENT_KEY % (self._name(t), found), v['orient'])
                t['player'].push_group(ORIENT[v['orient']] if v['orient'] else ORIENT[4])   # [ORIG-BUG OB-66]
                for i_, val in RESTORE_ADJ:
                    self.set_adj(t, i_, val)
                set_draw_point(t, loc[0], loc[1])
                t['z'] = Z_NOSE
                t['flag'] = True
        if first:
            init_adj(self, run, t, self.ADJ)
        v['variant'] = 0                         # +0x3C74
        if v['orient'] == -1:
            v['orient'] = (run.rand() >> 2) % 6
        if v['physical']:
            self.seed_init_extra(run, t, first)

    def set_stuck(self, run, t):
        """vslot 0x300 0x10001640."""
        t['vars'].update(sboxable=False, tboxable=False, f365C=False, caseable=False, holeable=False,
                         f3660=False, saveable=True, physical=False, f3667=True, grab_curs=5,
                         seed=False, clipable=True, live=False, rooted=False)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10001A60 (see the docstring)."""
        v = t['vars']
        if v['seed']:
            toy_run_clicks_dropped(run, self, t, dropped, resting)
            return
        x, y = get_draw_point(t)
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), 0, run)
        over = any(q is not t and q is not SS.CURSOR and _in(q['rect'], x, y) for q in lst)
        r11, r12 = adj_region(run, 11), adj_region(run, 12)
        nose, n = False, 0
        if not over and not v.get('s3BD8', 0.0) > SPEED_MAX:
            for r in r11:
                if _in(r, x, y):
                    n = next((j + 1 for j, r2 in enumerate(r12) if _in(r2, x, y)), 0)
                    nose = True
                    break
        if not nose:
            v.update(physical=True, saveable=False, caseable=True)
            t['z'] = 0
            for i, val in LOOSE_ADJ:
                self.set_adj(t, i, val)
            toy_run_clicks_dropped(run, self, t, 'GrabbedB', 'RestingB')   # [ORIG-BUG OB-68]
            return
        v.update(physical=False, saveable=True, caseable=False)
        for i, val in NOSE_ADJ:
            self.set_adj(t, i, val)
        t['z'] = Z_NOSE
        t['flag'] = True
        run.event(t, 'petEvent', 0xD)            # PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
        self.foley(run, t, 5, -1)
        o = v['orient']
        if 0 < n < 4:
            if not 3 <= o < 6:
                o = (run.rand() >> 2) % 3 + 3
        elif 3 < n < 7:
            if not 0 <= o < 3:
                o = (run.rand() >> 2) % 3
        v['orient'] = o
        toy_run_clicks_dropped(run, self, t, ORIENT[o], ORIENT[o])

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x100019D0."""
        v = t['vars']
        if v['seed']:
            r = 'RestingA'
        elif v['live']:
            r = PLANTED[v['level'] + v['variant'] * 6]
        elif self.get_physical(run, t):
            r = 'RestingB'
        else:
            r = ORIENT[v['orient']]
        Toy.rem_in_host_extra(self, run, t, 'GrabbedA' if v['seed'] else 'GrabbedB', r)

    def destroy(self, ob, run, t):
        """[ORIG-BUG OB-67] The dtor 0x10001240 at shutdown (tools/caseshelf.py destroy_toys).  PORT: no screen
        saver; +0x39AC is not modelled (0)."""
        v = t['vars']
        if not (ob.shl.f2C and ob.shl.f30) or not v.get('saveable', True) or not ob.shl.f2D:
            return
        if v['physical'] or v['seed']:
            return
        n = max(ob.reg.get(TOTAL_KEY, 0), 0)
        nm = self._name(t)
        ob.reg.set(PHYSICAL_KEY % (nm, n), bool(v['physical']))
        ob.reg.set(ORIENT_KEY % (nm, n), v['orient'])
        ob.reg.set(LOCATION_KEY % (nm, n), list(get_draw_point(t)))
        ob.reg.set(CURRENT_KEY, 0)
        ob.reg.set(TOTAL_KEY, n + 1)


CLASSES = {1: Carrot}


# The fixtures: tools/oberon.py FIXTURES (the Toy Closet's Carrot Seeds packet).
FIXTURES = []
