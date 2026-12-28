"""Art Deco Clock (Toyz/Art Deco Clock.toy, byte-identical on both CDs; a closet toy): mirror
faithful/toybeh/Art_Deco_Clock.js.  The School Clock's code section is the same but for adj[6] (one
byte, 0x10001241: 8 instead of 9).

GetSprite 0x10001410: PetzNew(0x3C94) + Sprite_Cloc::Sprite_Cloc 0x00572AD0 (physical +0x3669 =
0, +0x365E holeable, +0x366C = 5, the face rect +0x3C70 = 0), then the DLL's minute +0x3C80 = -1.
DLL vtable 0x100024A0 (Host sub-object 0x1000246C); the exe's Sprite_Cloc code for Draw 0x00573530
(AlpoSprite::Draw + DrawFace 0x005731F0, the hands: tools/toybeh/Cuckoo_Clock.py hands), FixRects
0x005730A0 (the face rect), RunClicksDropped 0x00572E20 (the wall mount) / RemInHostExtraCode
0x005731A0 (the group names by GetPhysical).  No pendulum, no cuckoo.  DLL code:
  InitToyExtraCode 0x10001220: `first` -> adj 2 = 8, 6 = 9, 7 = 12, 8 = 100, 9 = 90+r%11, 10 =
    28+r%5, 26 = 15+r%11 (3 rand()); then Sprite_Cloc::InitToyExtraCode 0x00572D70 ("<name>
    <id>'s Physical" from the registry, else the ctor's 0; not physical -> PushGroup("HangingA"),
    z +0x3B70 = -50000, re-sort).
  Host RunUpdate 0x100012E0: Sprite_Cloc::RunUpdate 0x00572DF0 (AlpoSprite::RunUpdate,
    SetDirty(face), UpdateFilmstripAndRect); then unless GetGrabbing (vslot 0x220, +0x3C40):
    localtime(time(0)); tm_sec == 0 and tm_min != +0x3C80 -> +0x3C80 = tm_min,
    PlaySoundIndex(3, 0, 100, 0, 0) (a chime at every new minute).
  PlayFoleySound 0x10001370: kind 5 -> PlaySoundIndex((rand()>>2) % 3, 0, 100, 0, 0); else
    AlpoSprite's.
PORT: the wall clock is Cuckoo_Clock.local_time's (run.clock; the seconds its third value, else
0: a fixture at 12:00:00 chimes on its first tick).
"""
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj
from toybeh import Cuckoo_Clock as CC
from xstage import set_dirty_rect

FIXTURES = [{'scene': 'Family_Room', 'name': 'Art Deco Clock on the wall', 'ticks': 60, 'seed': 3,
             'place': [['Art Deco Clock', [700, 80]]]}]


def local_tm(run):
    """time(0) + localtime -> (tm_hour, tm_min, tm_sec).  PORT: run.clock as local_time; seconds 0
    unless it gives them."""
    c = getattr(run, 'clock', None)
    v = tuple(c()) if c else (12, 0)
    return v[0], v[1], (v[2] if len(v) > 2 else 0)


class SpriteCloc(Toy):
    """The exe's Sprite_Cloc (no DLL fields)."""
    GRAB_CURS = 5           # +0x366C: Sprite_Cloc ctor 0x00572B88

    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['physical'] = False           # Sprite_Cloc ctor: +0x3669 = 0
        v['moved'] = True               # AlpoSprite ctor: +0x3BD0 = 1
        v['f365E'] = True               # +0x365E holeable (0x00572B7A)
        v['face'] = [0, 0, 0, 0]        # +0x3C70

    def cloc_init_extra(self, run, t):
        """Sprite_Cloc::InitToyExtraCode 0x00572D70."""
        CC.fix_session_id(run, t)
        CC.SP.load_physical(getattr(run, 'session', None), t)
        if not t['vars']['physical']:
            t['player'].push_group('HangingA')
            t['z'] = CC.Z_WALL
            t['flag'] = True

    def fix_rects(self, run, t, flag):
        """Sprite_Cloc::FixRects 0x005730A0 (Cuckoo_Clock.py fix_rects; HangingA's index read
        there, GetCommentIndex)."""
        v = t['vars']
        if not (v['moved'] or flag):
            return
        v['moved'] = False
        st = t['strip']
        f = min(t['player'].cur, st.comment_index('HangingA'))
        b = st.bounds(f)
        v['face'] = CC.offset(st.bounds(f + 14), t['rect'][0] - b[0], t['rect'][1] - b[1])

    def cloc_run_update(self, run, t):
        """Sprite_Cloc::RunUpdate 0x00572DF0."""
        self.alpo_run_update(run, t)
        set_dirty_rect(t, t['vars']['face'])                        # 0x00572E10
        run.update_filmstrip_and_rect(t)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """Sprite_Cloc::RunClicksDropped 0x00572E20 (vslot 0x1A0): the wall test on the draw rect."""
        from toybeh._grab import wall_mount_dropped
        wall_mount_dropped(run, self, t, list(t['rect']), dropped, resting)

    destroy, freed = CC.T.destroy, CC.T.freed        # ~Sprite_Cloc 0x00572BF0
    # RemInHostExtraCode 0x005731A0 (vslot 0x204)
    rem_in_host_extra = CC.T.rem_in_host_extra

    def draw_items(self, run, t):
        """Sprite_Cloc::Draw 0x00573530: AlpoSprite::Draw (the frame at the rect's top-left) +
        DrawFace (vslot 0x2F0; XDrawLine, not clipped by the stage: own items)."""
        return [(t['strip'], t['frame'], t['rect'][0], t['rect'][1])] + [
            tuple(it) + (True,) for it in CC.T.hands(self, run, t)]


class T(SpriteCloc):
    ADJ = [(2, 8), (6, 9), (7, 12), (8, 100), (9, 90, 11), (10, 28, 5), (26, 15, 11)]

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars']['minute'] = -1        # +0x3C80 (GetSprite 0x100014A7)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001220."""
        if first:
            init_adj(self, run, t, self.ADJ)
        self.cloc_init_extra(run, t)

    def update(self, run, t):
        """Host RunUpdate 0x100012E0."""
        self.cloc_run_update(run, t)
        v = t['vars']
        if v.get('s3C40') is not None:                              # GetGrabbing (vslot 0x220)
            return
        _, minute, sec = local_tm(run)
        if sec == 0 and minute != v['minute']:
            v['minute'] = minute
            run.sound(t, 3, 0, 100, 0, 0)                           # vslot 0x2A8

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001370."""
        if kind == 5:
            run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0)
        else:
            Toy.foley(self, run, t, kind, flavor)
