"""White Pillow.toy (Pill_W1; Family Room, Catz/both products).  Mirror: faithful/toybeh/White_Pillow.js.

The three pillow DLLs (White Pillow, Blue Pillow, Blue Tasselled Pillow) are one source: their
code is byte-identical except adj[6] in InitToyExtraCode (0 white, 5 blue, 2 tasselled), the
BEvent file name in InitToyResources and the Tasselled pillow's RemInHostExtraCode (see below).
Class Pillow here is the shared code; Blue_Pillow.py / Blue_Tasselled_Pillow.py set ADJ6.

DLL vtable 0x10002508 (Host sub-object 0x100024D4):
  +0x2E8 InitToyExtraCode 0x100012D0   adj values, 6 rand() draws when `first`
  +0x2E4 InitToyResources 0x10001120   the exe default (<base>.flm, <base>_Away.flm, +0x1A = 0)
                                       plus the pet behaviour-event file \\Art\\Sprites\\Toyz\\
                                       Pill_W1\\BEvent_Pill_W1.txt via the +0x364C object's vslot 8
                                       (pet AI only: not modelled)
  Host +0x008 RunUpdate -> Sprite_Pill::RunUpdate 0x0057D350
  +0x1A8 GetDropTest -> Sprite_Pill::GetDropTest 0x0057D3D0  (a toy dropped on the pillow: Pillow)
  +0x204 RemInHostExtraCode -> Sprite_Pill::RemInHostExtraCode 0x0057D4A0  (Pillow)
"""
from spritesearch import CURSOR
import toyphys as TP
from toybeh._toy import Toy

# InitToyExtraCode 0x100012D0, in call order: (slot, value) or (slot, base, n) = base + (rand()>>2) % n
ADJ = [(2, 0x16), (6, None), (7, 10), (8, 100), (9, 35, 11), (10, 30, 5), (19, 75, 11),
       (23, 90, 11), (24, 15, 11), (26, 15, 11)]


def init_adj(beh, run, t, spec, adj6=None):
    """The DLLs' InitToyExtraCode pattern: SetAdjValue (vslot 0x190) per entry, the rand() drawn
    between loading the vtable and the call (rand() >> 2 is never negative, so C % == %)."""
    for e in spec:
        if len(e) == 2:
            beh.set_adj(t, e[0], adj6 if e[1] is None else e[1])
        else:
            beh.set_adj(t, e[0], e[1] + (run.rand() >> 2) % e[2])


class Pillow(Toy):
    ADJ6 = 0          # White Pillow: push 0 at 0x100012EF
    PILL_REM = True   # +0x204 is Sprite_Pill's (the Tasselled / Red Round pillows: a plain call)

    def __init__(self, run, t):
        super().__init__(run, t)
        t['drop_test'] = lambda r, d: self.get_drop_test(r, t, d)

    def get_drop_test(self, run, t, d):
        """Sprite_Pill::GetDropTest(dropped) 0x0057D3D0: the pillow's draw rect with its top moved
        down a quarter of its height (C division) against the dropped sprite's with its top moved
        down half of its height (strict overlap); the pillow's host an Area -> SetUsed(NULL) (vslot
        0x278) on the pillow, 1; else 0 (the dropped sprite's point and the cursor are not
        looked at)."""
        r, o = t['rect'], d['rect']
        top = r[1] + TP.cdiv(r[3] - r[1], 4)
        otop = o[1] + TP.cdiv(o[3] - o[1], 2)
        if not (r[0] < o[2] and top < o[3] and r[2] > o[0] and r[3] > otop):
            return 0
        if not run.in_area(t):
            return 0
        self.set_used(run, t, None)
        return 1

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """Sprite_Pill::RemInHostExtraCode 0x0057D4A0: grabbed (+0x3C40) out of the case (g_Case)
        or the closet (g_TClo) (the port: vars['rem_host']) -> Reset(0), PushGroup("TakeOutA"),
        PushGroup("GrabbedA"), +0x3666 = 0; then ToySprite's."""
        v, p = t['vars'], t['player']
        if self.PILL_REM and v.get('s3C40') is not None and v.get('rem_host') in ('case', 'closet') and p is not None:
            p.reset(False)
            p.push_group('TakeOutA')
            p.push_group('GrabbedA')
            v['f3666'] = False
        Toy.rem_in_host_extra(self, run, t, grabbed, resting)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012D0: only when `first`."""
        if first:
            init_adj(self, run, t, ADJ, self.ADJ6)

    def update(self, run, t):
        """Sprite_Pill::RunUpdate 0x0057D350: AlpoSprite::RunUpdate; if the frame stack is empty
        and GetGrabbing (vslot 0x220) is set and is the cursor or +0x3320 is set: PushGroup(
        "GrabbedA"); UpdateFilmstripAndRect (vslot 0x1FC)."""
        self.alpo_run_update(run, t)
        p = t['player']
        g = t['vars'].get('s3C40')
        if p.empty() and g is not None and (g == CURSOR or t['vars'].get('s3320') is not None):
            p.push_group('GrabbedA')
        run.update_filmstrip_and_rect(t)


class T(Pillow):
    pass


FIXTURES = [{'scene': 'Family_Room', 'name': 'catz toys', 'ticks': 200, 'seed': 3, 'product': 0}]
