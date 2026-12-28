"""Sprite_TBox (treat boxes) and Sprite_SBox (seed packets): the exe's box classes, one code line
for line except the constants below (mirror: faithful/toybeh/_sprite_box.js).

                          Sprite_TBox                     Sprite_SBox
  ctor                    0x00581BF0                      0x0057F760
  InitToyHostStuff        0x00581DB0                      0x0057F920
  GetNew (vslot 0x2F0)    GetNewTrea 0x00582130           GetNewSeed 0x0057FCA0
  GetDropTest (0x1A8)     0x00581DD0 (GetTBoxable 0x15C)  0x0057F940 (GetSBoxable 0x158)
  GetMoreRoom (0x1AC)     0x00581CE0 true                 0x0057F850 true
  MoveAlpoInside (H+0x14) 0x00581EB0 (adj[2] 0x21)        0x0057FA20 (adj[2] 0x1F)
  RemAlpoExtraCode(H+2C)  0x00581F40                      0x0057FAB0
  FixRects (0x1B0)        0x00581F70 (case 20, else 25)   0x0057FAE0 (case 15, else 20)

ctor: +0x365C/D/E/+0x3660 = 1, +0x366C = 5, the inside rect +0x3C70..+0x3C7C = 0.
InitToyHostStuff: Host::InitHost(1, false, 0) (tools/toybeh/_toy_host.py), then vslot 0x2F0.
GetNew: vslot 0x2F4 (the DLL: DLLNew(2, its own path, 1) as ToySprite), InitToy(1, NULL), the Host
  vslot 0x14 MoveAlpoInside(item, NULL).
MoveAlpoInside(item, by): item adj[2] == the box's item code and `by` set (dropped back in by the
  cursor or a pet) -> item SetShouldIBeDeleted(1), true; else item SetDrawPoint(the inside rect's
  centre, C /2), SetGrabRect(inside) (vslot 0x230: +0x3BB4), Host::MoveAlpoInside (appended).
RemAlpoExtraCode(item): GetHostSize(0) == 0 (the box was emptied) -> vslot 0x2F0 GetNew; then
  AlpoSprite::RemAlpoExtraCode.
GetDropTest(d): neither d's draw point nor the cursor (g_ShlGlobals+0x2F8) in the inside rect -> 0;
  d's GetTBoxable (vslot 0x15C) / GetSBoxable (0x158) and GetMoreRoom -> 2; else the box's host
  +0x3B68 an Area (the RTTI cast 0x00584FA2) -> 1; else 0.
FixRects(flag): GetHostList(Match(), 0) of the box; GetMoved (+0x3BD0) or flag -> SetMoved(0),
  inside = the draw rect with bottom = top + (the host is g_Case ? CASE : FLOOR); every hosted
  item SetDrawPoint(the inside centre) (vslot 0x38).  Then (moved or not) the list's last item
  SetGrabRect(inside).

rand() draws: none of the box's own (the items' ctor / InitToyExtraCode draw: the DLLs).
"""
from scenebeh._engine import cdiv, get_draw_point, set_draw_point
from toybeh._toy_host import ToyHost, init_host
from toybeh._grab import cursor_in


def set_grab_rect(q, r):
    """SetGrabRect (vslot 0x230) AlpoSprite 0x00520A90: +0x3BB4 (toyphys.grab_rect reads it)."""
    q['vars']['s3BB4'] = list(r)


class SpriteBox(ToyHost):
    """The box; ITEM_CODE / CASE / FLOOR / ABLE are the class's constants (table above)."""
    GRAB_CURS = 5           # +0x366C: Sprite_TBox 0x00581CA6 / Sprite_SBox 0x0057F816 ctors

    ITEM_CODE = 0x21          # adj[2] of the item (a treat)
    CASE, FLOOR = 20, 25      # the inside rect's height on the case shelf / elsewhere
    ABLE = 'tboxable'         # the dropped sprite's GetTBoxable / GetSBoxable flag
    ITEM_INDEX = 1            # the DLL's LoadInfo index of the item

    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['inside'] = [0, 0, 0, 0]       # +0x3C70..+0x3C7C
        v['hosted'] = []
        v['eopen'] = 1
        t['drop_test'] = lambda r, d: self.get_drop_test(r, t, d)
        t['move_inside'] = lambda r, d, by: self.move_alpo_inside(r, t, d, by)

    def init_host_stuff(self, run, t):
        """InitToyHostStuff: InitHost(1, false, 0), then GetNew (vslot 0x2F0)."""
        init_host(run, t, 1, lambda m, r: self.real_fill_once(run, t, m, r))
        self.get_new(run, t)

    def get_new(self, run, t):
        """GetNewTrea 0x00582130 / GetNewSeed 0x0057FCA0."""
        q = self.new_child(run, t, self.ITEM_INDEX)
        self.move_alpo_inside(run, t, q, None)

    def move_alpo_inside(self, run, t, q, by):
        """Host vslot 0x14 MoveAlpoInside (the table above)."""
        if q['vars']['adj'][2] == self.ITEM_CODE and by is not None:
            b = run.beh.get(q['id'])
            if b is not None:
                b.set_should_i_be_deleted(run, q)
            return True
        r = t['vars']['inside']
        set_draw_point(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
        set_grab_rect(q, r)
        self.host_add(run, t, q)
        return True

    def rem_alpo_extra(self, run, t, q):
        """RemAlpoExtraCode: the box emptied -> GetNew; then AlpoSprite::RemAlpoExtraCode."""
        if not [x for x in self.hosted(t) if x is not None]:
            self.get_new(run, t)
        super().rem_alpo_extra(run, t, q)

    def get_drop_test(self, run, t, d):
        """GetDropTest(d) (vslot 0x1A8)."""
        r = t['vars']['inside']
        x, y = get_draw_point(d)
        inside = r[0] <= x < r[2] and r[1] <= y < r[3]
        if not (inside or cursor_in(run, r)):
            return 0
        if d['vars'].get(self.ABLE, False) and self.get_more_room(run, t):
            return 2
        return 1 if run.in_area(t) else 0

    def get_more_room(self, run, t):
        """GetMoreRoom (vslot 0x1AC): true."""
        return True

    def in_case(self, run, t):
        """+0x3B68 dynamic_cast to AlpoSprite == g_Case (the case shelf)."""
        return bool(t['vars'].get('in_case'))

    def fix_rects(self, run, t, flag):
        """FixRects (vslot 0x1B0)."""
        v = t['vars']
        kids = [q for q in self.hosted(t) if q is not None]
        if v.get('moved') or flag:
            v['moved'] = False
            r = list(t['rect'])
            r[3] = r[1] + (self.CASE if self.in_case(run, t) else self.FLOOR)
            v['inside'] = r
            for q in kids:
                set_draw_point(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
                self.child_set_dirty(run, t, q)      # SetDrawPoint's SetDirty(true)
        if kids:
            set_grab_rect(kids[-1], v['inside'])


def box_foley(run, t, kind, flavor):
    """The box DLLs' PlayFoleySound (Bone Treat Box 0x10001410, the seed packets 0x10001460: the
    same bytes; vslot 0x2AC): kind 0 -> PlaySoundIndex((rand()>>2) % 2 + 4, 0, 100, 0, 0); kinds
    1, 4 -> PlaySurfaceContactSound (vslot 0x2B0), then PlaySoundIndex((rand()>>2) % 4); other
    kinds -> AlpoSprite::PlayFoleySound."""
    from toybeh._foley import play_foley_sound, play_sound_index, play_surface_contact_sound
    if kind == 0:
        play_sound_index(run, t, (run.rand() >> 2) % 2 + 4, False, 100, 0, 0)
    elif kind in (1, 4):
        play_surface_contact_sound(run, t)
        play_sound_index(run, t, (run.rand() >> 2) % 4, False, 100, 0, 0)
    else:
        play_foley_sound(run, t, kind, flavor)


def item_vars(t, tboxable=True, sboxable=True, holeable=True, saveable=False):
    """The item ctors' flags (Sprite_Trea 0x00581A60, Sprite_Seed 0x0057ED30): +0x365E holeable,
    +0x3661 sboxable, +0x3662 tboxable = 1, +0x366A saveable = 0."""
    v = t['vars']
    v['holeable'] = holeable
    v['sboxable'] = sboxable
    v['tboxable'] = tboxable
    v['saveable'] = saveable
