"""Medicine Bottle (Toyz/Medicine Bottle.toy, byte-identical on both CDs; a closet toy): mirror
faithful/toybeh/Medicine_Bottle.js.

GetSprite: PetzNew(0x3C84) + the DLL ctor 0x10001120: ToySprite::ToySprite 0x005679D0, the
tipped flag +0x3C70 and the squirted flag +0x3C71 = 0, +0x366A / +0x365D / +0x365C / +0x3660 /
+0x365E = 1, +0x366C = 5.  DLL vtable 0x100034C0 (Host 0x1000348C); its code:
  InitToyExtraCode 0x100012E0 (`first`): adj 2 = 0x46, 6 = 0 then 6 = 0x19, 8 = 30+r%11, 9 =
    55+r%11, 10 = 28+r%5, 19 = 15+r%11, 26 = 5+r%11 -> 5 rand().
  Host RunUpdate 0x100015F0: ToySprite::RunUpdate 0x00567DE0; then the frame stack empty:
    GetGrabbing (vslot 0x220) is the cursor -> q = the bowl under it (0x100013C0, below):
      q and tipped: not squirted -> PushGroup("SquirtA"); dynamic_cast<Sprite_Bowl *>(q) ->
        SetMedicated(1) (vslot 0x2FC), SetUsed(NULL) (vslot 0x278); PlaySoundIndex((rand()>>2)
        % 2, 0, 100, 0, 0) [draw]; squirted = 1.  Squirted -> PushGroup("OverA").
      q, not tipped -> PushGroup("TurnOverA"), tipped = 1.
      no q, tipped -> PushGroup("TurnBackA"), PushGroup("GrabbedA"), tipped = squirted = 0.
    not the cursor's -> tipped = 0.
    Then UpdateFilmstripAndRect (vslot 0x1FC) again (a second advance every tick, as the DLL does).
  0x100013C0 (the bowl): r = the draw rect; the area's sprites (0x10001930, the DLL's copy of
    Area_CollectHosts(g_CurrentArea, Match(), 0, 0)) but this one, in order: a toy (vslot 0x20)
    with adj 2 == 5 and (adj 7 < 8 or adj 7 == 0xE) whose draw rect overlaps r (half-open) and
    GetHoldPoint().y (vslot 0x3C) < its top + 10 -> the candidate (the last one wins).
  RunClicksDropped 0x100015A0 (vslot 0x1A0; no ToySprite / AlpoSprite part: no foley, no pet
    event): tipped -> PushGroup("TurnBackA"), both flags 0; then PushGroup("DroppedA"),
    PushGroup("RestingA").
GetHoldPoint (vslot 0x3C) is AlpoSprite::GetHoldPoint 0x00522300 (Flowers.hold_point).
"""
import spritesearch as SS
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Kitchen', 'name': 'Medicine Bottle on the floor', 'ticks': 60, 'seed': 3,
             'place': [['Medicine Bottle', [420, 300]]]}]

ADJ = [(2, 0x46), (6, 0), (6, 0x19), (8, 30, 11), (9, 55, 11), (10, 28, 5), (19, 15, 11), (26, 5, 11)]


class T(Toy):
    GRAB_CURS = 5           # +0x366C (0x100011F4)

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'b3C70': False, 'b3C71': False, 'f366A': True, 'f365D': True, 'f365C': True,
                          'f3660': True, 'f365E': True})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012E0."""
        if first:
            init_adj(self, run, t, ADJ)

    def find_bowl(self, run, t):
        """0x100013C0."""
        from toybeh.Flowers import hold_point
        r = t['rect']
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        found = None
        for q in lst:
            if q is t or not SS.is_toy(q):
                continue
            adj = q['vars']['adj']
            if adj[2] != 5 or not (adj[7] < 8 or adj[7] == 0xE):
                continue
            a = q['rect']
            if not (a[0] < r[2] and a[1] < r[3] and a[2] > r[0] and a[3] > r[1]):
                continue
            if hold_point(run, t)[1] < a[1] + 10:
                found = q
        return found

    def update(self, run, t):
        """Host RunUpdate 0x100015F0."""
        from toybeh._sprite_bowl import SpriteBowl
        Toy.update(self, run, t)
        v, p = t['vars'], t['player']
        if p.empty():
            if v.get('s3C40') == 'cursor':
                q = self.find_bowl(run, t)
                if q is not None:
                    if v['b3C70']:
                        if not v['b3C71']:
                            p.push_group('SquirtA')
                            b = run.beh.get(q['id'])
                            if isinstance(b, SpriteBowl):
                                b.set_medicated(run, q, True)
                                b.set_used(run, q, None)
                            run.sound(t, (run.rand() >> 2) % 2, 0, 100, 0, 0)
                            v['b3C71'] = True
                        else:
                            p.push_group('OverA')
                    else:
                        p.push_group('TurnOverA')
                        v['b3C70'] = True
                elif v['b3C70']:
                    p.push_group('TurnBackA')
                    p.push_group('GrabbedA')
                    v['b3C70'] = False
                    v['b3C71'] = False
            else:
                v['b3C70'] = False
        run.update_filmstrip_and_rect(t)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x100015A0."""
        v, p = t['vars'], t['player']
        if v['b3C70']:
            p.push_group('TurnBackA')
            v['b3C70'] = False
            v['b3C71'] = False
        p.push_group('DroppedA')
        p.push_group('RestingA')
