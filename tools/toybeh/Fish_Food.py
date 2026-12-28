"""Fish Food (Toyz/Fish Food.toy, byte-identical on both CDs; a closet toy): mirror
faithful/toybeh/Fish_Food.js.

GetSprite 0x100017F0 case 0: PetzNew(0x3C84) + the DLL ctor 0x10001120: ToySprite::ToySprite
0x005679D0, the feeding flag +0x3C70 = 0, the fish-interface pointer +0x3C74 = NULL, +0x366A /
+0x365D / +0x3660 / +0x365C = 1, +0x366C = 5.  DLL vtable 0x100034C0 (Host 0x1000348C); its code:
  InitToyExtraCode 0x100012F0 (`first`): adj 2 = 0x36, 6 = 3, 8 = 55+r%11, 9 = 55+r%11, 10 =
    28+r%5, 0xB = 90+r%11 (the `push ecx` at 0x1000138B pushes the divisor 0xB as the index),
    0x13 = 15+r%11, 0x1A = 5+r%11 -> 6 rand().
  PlayFoleySound 0x100013E0 (vslot 0x2AC): kind 0 -> PlaySoundIndex(1, 0, 100, 0, 0); kind 1 ->
    PlaySoundIndex(0, ..); else AlpoSprite::PlayFoleySound.
  0x10001440 (the bowl under it): the Medicine Bottle's search (0x100013C0) with adj 2 == 0x34
    (the Goldfish Bowl) and no adj 7 test: the area's sprites (0x10001940, Area_CollectHosts(
    g_Oberon+0x10, Match(), 0, 0)) but this one, in order: a toy (vslot 0x20) with adj 2 == 0x34
    whose draw rect overlaps this one's (strict) and this toy's GetHoldPoint().y (vslot 0x3C,
    AlpoSprite 0x00522300: Flowers.hold_point) < its top + 10 -> the candidate (the last wins).
  Host RunUpdate 0x10001660: old = +0x3C74; ToySprite::RunUpdate 0x00567DE0; then the frame stack
    empty: GetGrabbing (vslot 0x220) is the cursor -> +0x3C74 = __RTDynamicCast(bowl, 0,
    AlpoSprite, Sprite_FishInterface, 0) (the Goldfish Bowl's FishInterface sub-object +0x3C70):
      found and feeding -> PushGroup("Feed"), PlaySoundIndex((rand()>>2) % 3 + 2, 0, 100, 0, 0)
        [draw]; found, not feeding -> PushGroup("FeedStart"), feeding = 1;
      none and feeding -> PushGroup("FeedStop"), PushGroup("GrabbedA"), feeding = 0.
    not the cursor's -> feeding = 0.
    Then old != +0x3C74 -> old's FishInterface vslot 0 (0x10002B90 in the bowl DLL: the bowl's
    fish +0x3DA4 = the argument) with 0 and the new one's with 1; UpdateFilmstripAndRect (vslot
    0x1FC).
  RunClicksDropped 0x100015F0 (vslot 0x1A0; no ToySprite / AlpoSprite part: no foley, no pet
    event): feeding -> the interface's vslot 0 (0), +0x3C74 = NULL, PushGroup("FeedStop"),
    feeding = 0; then PushGroup("DroppedA"), PushGroup("RestingA").
The interface: the bowl behaviour's `fish_feed(run, bowl, on)` (Goldfish_Bowl.py); a toy with adj
2 == 0x34 whose behaviour has none is not a Sprite_FishInterface (the cast fails).
"""
import spritesearch as SS
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Kitchen', 'name': 'Fish Food carried and dropped', 'ticks': 70, 'seed': 4,
             'place': [['Fish Food', [420, 300]]],
             'mouse': {'20': [['press', 424, 332]], '24': [['move', 500, 280]], '45': [['release', 500, 280]]}},
            # held over the Goldfish Bowl: FeedStart, Feed (the fish's feeding weights: it eats),
            # moved away (FeedStop), back, then dropped while feeding
            {'scene': 'Kitchen', 'name': 'Fish Food fed to the goldfish', 'ticks': 260, 'seed': 6,
             'place': [['Goldfish Bowl', [420, 360]], ['Fish Food', [250, 330]]],
             'mouse': {'20': [['press', 254, 334]], '24': [['move', 330, 300]], '28': [['move', 410, 318]],
                       '150': [['move', 560, 250]], '180': [['move', 412, 318]], '240': [['release', 412, 318]]}}]

ADJ = [(2, 0x36), (6, 3), (8, 55, 11), (9, 55, 11), (10, 28, 5), (0xB, 90, 11), (0x13, 15, 11), (0x1A, 5, 11)]


def fish_interface(run, q):
    """__RTDynamicCast(q, 0, AlpoSprite, Sprite_FishInterface, 0): the Goldfish Bowl's (its
    behaviour has fish_feed), else NULL."""
    if q is None:
        return None
    b = run.beh.get(q['id'])
    return q if b is not None and hasattr(b, 'fish_feed') else None


def fish_feed(run, q, on):
    """FishInterface vslot 0 (the bowl DLL's 0x10002B90)."""
    run.beh[q['id']].fish_feed(run, q, on)


class T(Toy):
    GRAB_CURS = 5           # +0x366C (0x100011F8)

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'b3C70': False, 'p3C74': None, 'f366A': True, 'f365D': True, 'f3660': True,
                          'f365C': True})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012F0."""
        if first:
            init_adj(self, run, t, ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100013E0."""
        if kind == 0:
            run.sound(t, 1, 0, 100, 0, 0)
        elif kind == 1:
            run.sound(t, 0, 0, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)

    def find_bowl(self, run, t):
        """0x10001440."""
        from toybeh.Flowers import hold_point
        r = t['rect']
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        found = None
        for q in lst:
            if q is t or not SS.is_toy(q):
                continue
            if q['vars']['adj'][2] != 0x34:
                continue
            a = q['rect']
            if not (a[0] < r[2] and a[1] < r[3] and a[2] > r[0] and a[3] > r[1]):
                continue
            if hold_point(run, t)[1] < a[1] + 10:
                found = q
        return found

    def update(self, run, t):
        """Host RunUpdate 0x10001660."""
        v, p = t['vars'], t['player']
        old = v['p3C74']
        Toy.update(self, run, t)
        if p.empty():
            if v.get('s3C40') == 'cursor':
                v['p3C74'] = fish_interface(run, self.find_bowl(run, t))
                if v['p3C74'] is not None:
                    if v['b3C70']:
                        p.push_group('Feed')
                        run.sound(t, (run.rand() >> 2) % 3 + 2, 0, 100, 0, 0)
                    else:
                        p.push_group('FeedStart')
                        v['b3C70'] = True
                elif v['b3C70']:
                    p.push_group('FeedStop')
                    p.push_group('GrabbedA')
                    v['b3C70'] = False
            else:
                v['b3C70'] = False
        if old is not v['p3C74']:
            if old is not None:
                fish_feed(run, old, False)
            if v['p3C74'] is not None:
                fish_feed(run, v['p3C74'], True)
        run.update_filmstrip_and_rect(t)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x100015F0."""
        v, p = t['vars'], t['player']
        if v['b3C70']:
            if v['p3C74'] is not None:
                fish_feed(run, v['p3C74'], False)
            p.push_group('FeedStop')
            v['p3C74'] = None
            v['b3C70'] = False
        p.push_group('DroppedA')
        p.push_group('RestingA')
