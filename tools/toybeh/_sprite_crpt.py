"""Sprite_Crpt (the exe's carpet class; Toyz/Blue Carpet.toy and Toyz/Green Carpet.toy, whose code
is identical but its data addresses): mirror faithful/toybeh/_sprite_crpt.js.

Fields: +0x3C70 the CFloatCarpet sub-object (vtable 0x005A6604, its one slot DoFloatCarpet
0x00575D60), +0x3C74 the state (`crpt`: 5 rolled up, 0 dropped (unroll next), 1 unrolled, 2 roll up
next, 4 float next), +0x3C78 the saved "rolled" value (`rolled`).
  ctor Sprite_Crpt::Sprite_Crpt 0x005751E0: ToySprite's; state 5, rolled 0, +0x3669 (physical) =
    +0x365D = 1, +0x365C / +0x365E / +0x3660 = 0, +0x366A = +0x3667 = 1, +0x366C = 4.
  InitToyExtraCode 0x005754E0 (the DLL's 0x10001120 calls it first): rolled = GetInstData(
    "%s %d's rolled" (LoadInfo name, session id), 4 bytes) (unchanged when not stored); 2 -> z
    +0x3B70 = -50000, the re-sort byte +0x3B7C = 1, state 1; else state 5.
  AddInHostExtraCode 0x00575570: the host is the case (g_Case_ptr's Host) -> +0x3667 = 1, state
    5; ToySprite's.
  RemInHostExtraCode 0x005755B0: ToySprite's with the resting group "RestingB" when state 1.
  Host RunClicks 0x005755E0: state 1 -> WasClicked 0x00526580 -> PushGroup("Roll"), state 2 (no
    AlpoSprite::RunClicks: an unrolled carpet is not picked up); else AlpoSprite::RunClicks.
  RunClicksDropped 0x00575620 (vslot 0x1A0; no ToySprite part): PushGroup("DroppedA"), state 0,
    +0x3667 = 0.
  Host RunUpdate 0x00575C90: AlpoSprite::RunUpdate 0x005217F0; the stack empty: state 0 -> unroll
    (0x00575A20); 2 -> +0x3667 = 1, z = 0, re-sort = 1, SetDirty(true) (vslot 0x4C), state 5; 4 ->
    PushGroup("Float"), state 1.  Then UpdateFilmstripAndRect (vslot 0x1FC).
  0x00575A20 (unroll): i = GetCommentIndex("Unroll"), n = its GetCommentCount; r = bounds(i + n -
    1) moved by the draw rect's top-left minus bounds(+0x1A)'s (MoveFrameRect); the host
    dynamic_cast to Area: GetSurfaceAt (vslot 0x64) at (r.left, r.top) and at (r.right, r.top):
    either 0xD or 0xE -> PushGroup("RestingA"), state 5, +0x3667 = 1; else PushGroup("Unroll"),
    state 1, 0x005758C0(r) (every other toy of g_CurrentArea (Area_CollectHosts(Match, 0)) whose
    draw rect overlaps r strictly (XTRect_Intersects 0x0046AE70), collected first, then each
    one's SetUsed(NULL) (vslot 0x278)), adj 2 = 0x44, z = -50000, re-sort = 1.
  DoFloatCarpet 0x00575D60 (CFloatCarpet slot 0; the Genie Lamp's wish casts to it): state 1 ->
    every other sprite of g_CurrentArea (no type test), the first whose draw rect overlaps this
    one's strictly stops it (false); none -> state 4, true.  State not 1 -> false.
  ~Sprite_Crpt 0x00575340 (at shutdown, tools/caseshelf.py destroy_toys): g_ShlGlobals+0x2C and
    +0x30, no screen saver (g_SSvGlobals+0x10), GetSaveable (vslot 0x178, +0x366A) and +0x39AC's
    0x200 clear: g_ShlGlobals+0x2D -> rolled = (state != 5) + 1, SetInstData(key, 4 bytes, 3);
    else DelInstData(key).
The DLL part (tools/toybeh/Blue_Carpet.py): InitToyExtraCode 0x10001120 (`first`: adj 2 = 0x44, 6
= 5, 0x18 = 0x32, 8 = 100, 9 = 50+r%11, 10 = 90+r%5 -> 2 rand()), GetHoldMagic 0x10001320 = (0x97,
0x5D).
PORT: no screen saver (+0x39AC's 0x200 is only ever set for pets: docs/reverse-engineering/notes/leftovers.md).
"""
import cursorsprite as CU
import spritesearch as SS
from toybeh._toy import Toy
from toybeh._grab import was_clicked, run_clicks, move_frame_rect
from toybeh._foley import surface_at
from toybeh._toy_host import registry
from xstage import set_dirty

ROLLED, DROPPED, UNROLLED, ROLL_UP, FLOAT = 5, 0, 1, 2, 4


def rolled_key(t):
    """sprintf("%s %d's rolled", +0x369A, +0x3698)."""
    return "%s %d's rolled" % (t['vars'].get('name') or t['toy'], t.get('sid', 0))


class SpriteCrpt(Toy):
    GRAB_CURS = 4           # Sprite_Crpt ctor 0x005752CE

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'crpt': ROLLED, 'rolled': 0, 'physical': True, 'f365D': True, 'f365C': False,
                          'f365E': False, 'f3660': False, 'f366A': True, 'f3667': True})

    def crpt_init_extra(self, run, t, first):
        """Sprite_Crpt::InitToyExtraCode 0x005754E0."""
        v = t['vars']
        reg = registry(run)
        if reg is not None:
            v['rolled'] = reg.get(rolled_key(t), v['rolled'])
        if v['rolled'] == 2:
            t['z'] = -50000
            t['flag'] = True
            v['crpt'] = UNROLLED
        else:
            v['crpt'] = ROLLED

    def add_in_host_extra(self, run, t, host_open):
        """Sprite_Crpt::AddInHostExtraCode 0x00575570."""
        if t['vars'].get('add_host') == 'case':
            t['vars']['f3667'] = True
            t['vars']['crpt'] = ROLLED
        Toy.add_in_host_extra(self, run, t, host_open)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """Sprite_Crpt::RemInHostExtraCode 0x005755B0."""
        Toy.rem_in_host_extra(self, run, t, grabbed, 'RestingB' if t['vars']['crpt'] == UNROLLED else resting)

    def click(self, run, t):
        """Sprite_Crpt::RunClicks 0x005755E0 (the Host RunClicks slot)."""
        v = t['vars']
        if v['crpt'] == UNROLLED:
            if was_clicked(run, t):
                t['player'].push_group('Roll')
                v['crpt'] = ROLL_UP
            return
        run_clicks(run, self, t)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """Sprite_Crpt::RunClicksDropped 0x00575620."""
        t['player'].push_group('DroppedA')
        t['vars']['crpt'] = DROPPED
        t['vars']['f3667'] = False

    def use_covered(self, run, t, r):
        """0x005758C0: SetUsed(NULL) on every other toy under r."""
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        hit = []
        for q in lst:
            if q is t or not SS.is_toy(q):
                continue
            a = q['rect']
            if a[0] < r[2] and a[1] < r[3] and a[2] > r[0] and a[3] > r[1]:
                hit.append(q)
        for q in hit:
            b = run.beh.get(q['id'])
            if b is not None:
                b.set_used(run, q, None)

    def unroll(self, run, t):
        """0x00575A20."""
        v, p, s = t['vars'], t['player'], t['strip']
        i = s.comment_index('Unroll')
        n = s.comment_count(i)
        r = move_frame_rect(t, i + n - 1)
        if surface_at(run, r[0], r[1]) in (0xD, 0xE) or surface_at(run, r[2], r[1]) in (0xD, 0xE):
            p.push_group('RestingA')
            v['crpt'] = ROLLED
            v['f3667'] = True
            return
        p.push_group('Unroll')
        v['crpt'] = UNROLLED
        self.use_covered(run, t, r)
        self.set_adj(t, 2, 0x44)
        t['z'] = -50000
        t['flag'] = True

    def update(self, run, t):
        """Sprite_Crpt::RunUpdate 0x00575C90."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if t['player'].empty():
            if v['crpt'] == DROPPED:
                self.unroll(run, t)
            elif v['crpt'] == ROLL_UP:
                v['f3667'] = True
                t['z'] = 0
                t['flag'] = True
                set_dirty(t, True)                           # vslot 0x4C
                v['crpt'] = ROLLED
            elif v['crpt'] == FLOAT:
                t['player'].push_group('Float')
                v['crpt'] = UNROLLED
        run.update_filmstrip_and_rect(t)

    def do_float_carpet(self, run, t):
        """CFloatCarpet slot 0: Sprite_Crpt::DoFloatCarpet 0x00575D60."""
        v = t['vars']
        if v['crpt'] != UNROLLED:
            return False
        r = t['rect']
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        CU.into_list(run, lst)                       # nothing leaves the cursor out (0x00575E59): the hand over it
        for q in lst:                                # keeps the carpet on the ground
            if q is t:
                continue
            a = run.cursor_rect if q == SS.CURSOR else q['rect']
            if a[0] < r[2] and a[1] < r[3] and a[2] > r[0] and a[3] > r[1]:
                return False
        v['crpt'] = FLOAT
        return True

    def destroy(self, ob, run, t):
        """~Sprite_Crpt 0x00575340 (tools/caseshelf.py destroy_toys).  PORT: no screen saver,
        +0x39AC read as 0."""
        v = t['vars']
        if not (ob.shl.f2C and ob.shl.f30) or not v.get('f366A', True):
            return
        if ob.shl.f2D:
            v['rolled'] = (v['crpt'] != ROLLED) + 1
            ob.reg.set(rolled_key(t), v['rolled'])
        else:
            ob.reg.delete(rolled_key(t))

    freed = destroy                              # freed in play (SceneRun.fix_should_i_be_deleted)


class CarpetDLL(SpriteCrpt):
    """The Blue / Green Carpet DLL class (vtable 0x100024A4)."""

    HOLD_MAGIC = (0x97, 0x5D)        # GetHoldMagic 0x10001320
    ADJ = [(2, 0x44), (6, 5), (0x18, 0x32), (8, 100), (9, 50, 11), (10, 90, 5)]

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: Sprite_Crpt's, then (first) the adj values."""
        from toybeh.White_Pillow import init_adj
        self.crpt_init_extra(run, t, first)
        if first:
            init_adj(self, run, t, self.ADJ)
