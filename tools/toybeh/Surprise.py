"""Surprise (Toyz/Surprise.toy; the Toy Closet's): mirror faithful/toybeh/Surprise.js.

Four DLL classes (RCDATA 1003; GetSprite 0x100026D0): the present, its lid, the Bubble Maker that
comes in it, and the bubbles.

The present (LoadInfo 0; exe class Sprite_Pres, main vtable 0x005AA954 -> the DLL's 0x10005038,
Host 0x005AA920): the exe's basket (toybeh/_sprite_bask.py) with a lid.  Closed: EOpen 0, group
letters A; open (the lid taken off): EOpen 3, letters B, and C the front over what is in it.
  ctor 0x0057DB90: +0x365D = 1, the inside +0x3C70.. = 0 (+0x3674 = 0x19: put on the case shelf it takes a lid there into
  it, and its slot).
  InitToyHostStuff 0x0057DE00: Host::InitHost(3, false, 0); RealFillOnce 0x10002490 (Host +0x1C), not a
    refill: a Bubble Maker (DLLNew index 2, InitToy(1), 50 above the draw point, this
    MoveAlpoInside(it, NULL)), then the exe's 0x0057DE20: the lid (vslot 0x2F8 0x10002920: index 1)
    the same way, which closes it.
  IsBasketLike 0x0057DC90: open and in an Area.  GetInBasketPoint 0x0057DCE0: + (0, 0x14);
    GetCenterLipPoint 0x0057DD10: the draw point.
  InitToyExtraCode 0x10002420 (first): adj values, no draws.  GetPresable (vslot 0x154, +0x3660).
The lid (1; Sprite_PLid 0x005AA5F8): ctor 0x0057D960: +0x365D = +0x3660 = 1 (+0x3670 = 0x18: put on
  the case shelf it goes onto an open present there);
  RemInHostExtraCode 0x0057DB00; adj values without draws.
The Bubble Maker (2; a ToySprite, vtable 0x10004978): blows a bubble each time its UsedA ends, wherever
  it is (in the open present too), while fewer than 40 float about.
A bubble (3; a ToySprite, ctor 0x10001120, vtable 0x10004598): drifts on its own random walk and a
  wind shared by all, until its life ends, the cursor touches it (75% a tick) or a pet uses it.
  Every pet in the area learns about it.
Module statics: the count of bubbles 0x100079A0; the wind: strength 0x10007990, angle 0x10007998, the
  frame it last changed at 0x10007988.
The constants: 0.1 / -0.1 (0x100048F8 / F0), 0.2 / -0.2 (0x10004918 / 10), 5.0 (0x10004908), 3.0
(0x100048E8), PI 0x10007958.
"""
import spritesearch as SS
from petsensors import brain_of
from scenebeh._engine import cdiv, cmod, get_draw_point, smooth_polar_offset
from toybeh import _foley as F
from shell import post_photo
from toybeh._grab import GrabToy, cursor_in, run_clicks, toy_run_clicks_dropped, toy_run_clicks_grabbed
from toybeh._sprite_bask import SpriteBask, follow_log, host_is_alpo
from toybeh._sprite_spra import move_alpo_to_here
from toybeh._toy import Toy
from toybeh._toy_host import beh_of, host_name, init_host, registry
from toybeh.Red_Boomerang import PI, set_draw_point
from toybeh.White_Pillow import init_adj

PRES_ADJ = [(2, 0x18), (6, 0), (7, 0xC), (8, 0x64), (9, 0x28), (0xA, 0x19), (0x13, 0x14)]
LID_ADJ = [(2, 0x19), (6, 0), (7, 0xC), (8, 0x32), (9, 0x14), (0xA, 0x19), (0x13, 0x14), (0x1A, 0x14)]
MAKER_ADJ = [(2, -1), (6, 5), (7, 8), (8, 35, 11), (9, 35, 11), (0xA, 21, 5), (0x1A, 25, 11), (0x20, 50, 11),
             (0x1B, 75, 11)]
LID = 0x19                      # adj 2 of the lid
IN_BASKET_DY = 0x14             # 0x0057DCF3
SIZES = (0, 0, 1, 1, 2, 2, 2, 3, 3, 3)          # 0x100044F8
USED = ('UsedA', 'UsedB', 'UsedC', 'UsedD')     # 0x10007154
POP = ('PopA', 'PopB', 'PopC', 'PopD')          # 0x10007164
MAX_BUBBLES = 0x28
K_WALK, K_WIND = 0.2, 0.1
WALK_MAX, WIND_MAX = 5.0, 3.0


class T(SpriteBask):
    """The present."""

    DONT_BRING_TO_SCREEN_SAVER = True   # vslot 0x2E0 0x10001250

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365D': True, 'basket': True, 's3674': LID})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10002420."""
        if first:
            init_adj(self, run, t, PRES_ADJ)

    def init_host_stuff(self, run, t):
        init_host(run, t, 3, lambda mode, refill: self.real_fill_once(run, t, mode, refill))

    def real_fill_once(self, run, t, mode, refill):
        """RealFillOnce 0x10002490 and Sprite_Pres::RealFillOnce 0x0057DE20."""
        if refill:
            return
        for index in (2, 1):
            q = self.new_child(run, t, index)
            x, y = get_draw_point(t)
            set_draw_point(run, q, x, y - 0x32)
            self.move_alpo_inside(run, t, q, None)

    def load_toyz(self, run, t):
        """Host::LoadToyz 0x0053DB60 (not overridden): what was in it at the last exit, each one through
        this Host's own MoveAlpoInside (vslot 0x14)."""
        import caseshelf as CS
        reg = registry(run)
        if reg is not None:
            for rec in CS.saved(reg, host_name(t)):
                self.move_alpo_inside(run, t, CS.load_one(run, rec), None)

    def destroy(self, ob, run, t):
        """At shutdown: ~ToySprite -> Host::~Host's SaveToyz(true)."""
        self.save_hosted(ob, run, t)

    @staticmethod
    def is_open(t):
        """Host +0x10C (EOpen) != 0."""
        return t['vars'].get('eopen', 0) != 0

    def let(self, t, name):
        return name + ('B' if self.is_open(t) else 'A')

    # -- the cursor ------------------------------------------------------------------------
    def click(self, run, t):
        """Sprite_Pres::RunClicks 0x0057DE90 (Host vslot 0): closed -> the lid's RunClicks first
        (every child with adj 2 == 0x19, first to last); then AlpoSprite::RunClicks (Host::RunClicks
        over the children, EOpen >= 1, last first)."""
        if not self.is_open(t):
            for q in list(self.hosted(t)):
                if q is not None and SS.get_adj(q, 2) == LID:
                    beh_of(run, q).click(run, q)
        if self.is_open(t):
            for q in reversed(list(self.hosted(t))):
                b = beh_of(run, q) if q is not None else None
                if b is not None and hasattr(b, 'click'):
                    b.click(run, q)
        run_clicks(run, self, t)

    def run_clicks_grabbed(self, run, t, group):
        """Sprite_Pres::RunClicksGrabbed 0x0057E000."""
        toy_run_clicks_grabbed(run, self, t, self.let(t, 'Grabbed'))

    def run_clicks_dropped(self, run, t, dropped, resting):
        """Sprite_Pres::RunClicksDropped 0x0057E020."""
        toy_run_clicks_dropped(run, self, t, self.let(t, 'Dropped'), self.let(t, 'Resting'))

    def set_used(self, run, t, who=None):
        """Sprite_Pres::SetUsed 0x0057E940: no frames left -> Used, Resting; PlayFoleySound(1, -1)."""
        p = t['player']
        if p is None:
            if who is not None:
                Toy.set_used(self, run, t, who)
            return
        if p.empty():
            p.push_group(self.let(t, 'Used'))
            p.push_group(self.let(t, 'Resting'))
        self.foley(run, t, 1, -1)

    # -- per tick --------------------------------------------------------------------------
    def update(self, run, t):
        """Sprite_Pres::RunUpdate 0x0057DF80: AlpoSprite::RunUpdate (Host::RunUpdate over the children,
        EOpen 3 only); closed: percentChance(2) [draw], no frames left and GetContainsPet (vslot 0x214)
        -> UsedA: it shakes; UpdateFilmstripAndRect."""
        if self.is_open(t):
            for q in reversed(list(self.hosted(t))):
                if q is None or not any(x is q for x in self.hosted(t)):
                    continue
                b = beh_of(run, q)
                if b is not None:
                    b.update(run, q)
        self.alpo_run_update(run, t)
        if (not self.is_open(t) and run.percent_chance(2) and t['player'].empty()
                and any(q is not None and 'pet' in q for q in self.hosted(t))):
            t['player'].push_group('UsedA')
        run.update_filmstrip_and_rect(t)

    # -- the host --------------------------------------------------------------------------
    def rem_in_host_extra(self, run, t, grabbed, resting):
        """Sprite_Pres::RemInHostExtraCode 0x0057E430: grabbed, out of the case or the closet -> Reset(0),
        TakeOut, Grabbed, +0x3666 = 0; ToySprite's with its own groups."""
        v, p = t['vars'], t['player']
        if v.get('s3C40') is not None and v.get('rem_host') in ('case', 'closet'):
            p.reset(False)
            p.push_group(self.let(t, 'TakeOut'))
            p.push_group(self.let(t, 'Grabbed'))
            v['f3666'] = False
        Toy.rem_in_host_extra(self, run, t, self.let(t, 'Grabbed'), self.let(t, 'Resting'))

    def get_more_room(self, run, t):
        """Sprite_Pres::GetMoreRoom 0x0057DC70: EOpen == 3."""
        return t['vars'].get('eopen') == 3

    def get_drop_test(self, run, t, d):
        """Sprite_Pres::GetDropTest 0x0057E050: d's draw point or the cursor in the inside, the present
        in an Area; GetPresable (vslot 0x154) and GetMoreRoom -> 2, else 1."""
        r = t['vars']['inside']
        x, y = get_draw_point(d)
        if not (r[0] <= x < r[2] and r[1] <= y < r[3]) and not cursor_in(run, r):
            return 0
        if host_is_alpo(run, t):
            return 0
        return 2 if d.get('vars', {}).get('f3660', False) and self.get_more_room(run, t) else 1

    def move_alpo_inside(self, run, t, q, by):
        """Host vslot 0x14 Sprite_Pres::MoveAlpoInside 0x0057E130: SetRects(q, 1) (vslot 0x2F4); this
        SetDirty(q's draw rect, 0), SetDirty(q's region, 0); dropped in (`by`) -> PlayFoleySound(the
        lid 9, else 0xB, -1); Host::MoveAlpoInside."""
        import hold
        self.set_rects(run, t, q, True)
        hold.set_dirty_rect(run, t, q['rect'], False)
        hold.set_dirty_region(run, t, q, False)
        if by is not None:
            self.foley(run, t, 9 if SS.get_adj(q, 2) == LID else 0xB, -1)
        self.host_add(run, t, q)
        if 'pet' in q and q['pet'].brain is not None:
            q['pet'].brain.host = t
        run.number_sprites()
        return True

    def put_stuff_in_shelf(self, run, t, case):
        """Sprite_Pres::PutStuffInShelf 0x0057E1C0 (vslot 0x1D0): every child but the lid to the case
        shelf, or the area."""
        import caseshelf as CS
        from toybeh._toy_host import take_out
        for q in [x for x in self.hosted(t) if x is not None]:
            if SS.get_adj(q, 2) == LID:
                continue
            if not (q['vars'].get('caseable', True) and CS.move_alpo_inside(case, run, q, t)):
                take_out(run, q)                         # Oberon::MoveAlpoToHere(child, -1)

    def set_open(self, t, n):
        t['vars']['eopen'] = n
        t['vars']['basket'] = n != 0                     # IsBasketLike 0x0057DC90

    def add_alpo_extra(self, run, t, q):
        """Sprite_Pres::AddAlpoExtraCode 0x0057E2F0 (Host +0x28): the lid -> (a dialog window up and it
        was open: PostMessage(0x85D)) EOpen = 0, RestingA, UpdateFilmstripAndRect; +0x138
        += the child's; AlpoSprite's."""
        if SS.get_adj(q, 2) == LID:
            if self.is_open(t):
                post_photo(run)
            self.set_open(t, 0)
            t['player'].push_group('RestingA')
            run.update_filmstrip_and_rect(t)
        super().add_alpo_extra(run, t, q)
        self.alpo_extra_dirty(run, t)

    def rem_alpo_extra(self, run, t, q):
        """Sprite_Pres::RemAlpoExtraCode 0x0057E380 (Host +0x2C): the lid -> EOpen = 3, RestingB,
        UpdateFilmstripAndRect, PlayFoleySound(0xA, -1); +0x138 -= the child's; AlpoSprite's."""
        if SS.get_adj(q, 2) == LID:
            if not self.is_open(t):
                post_photo(run)
            self.set_open(t, 3)
            t['player'].push_group('RestingB')
            run.update_filmstrip_and_rect(t)
            self.foley(run, t, 0xA, -1)
        super().rem_alpo_extra(run, t, q)
        self.alpo_extra_dirty(run, t)

    # -- the rects -------------------------------------------------------------------------
    def fix_rects(self, run, t, flag):
        """Sprite_Pres::FixRects 0x0057E500 (vslot 0x1B0): GetMoved and the draw rect log (+0x3BA4)
        not empty -> the children follow (_sprite_bask.follow_log); GetMoved or flag ->
        flag = 1, SetMoved(0), the inside = the draw rect with bottom = top + 10 (hosted by an
        AlpoSprite) / + 0x1E (open) / + 0x2D (closed), then (not hosted) top -= 10.  Every toy in it:
        SetRects(it, flag); every child: SetDirty(its rect, 0), SetDirty(its region, 0).  The grab
        rect = the draw rect from the inside's bottom down."""
        import hold
        v = t['vars']
        follow_log(t, [q for q in self.hosted(t) if q is not None])
        if v.get('moved') or flag:
            flag = True
            v['moved'] = False
            r = list(t['rect'])
            if host_is_alpo(run, t):
                r[3] = r[1] + 10
            else:
                r[3] = r[1] + (0x1E if self.is_open(t) else 0x2D)
                r[1] -= 10
            v['inside'] = r
        for q in [q for q in self.hosted(t) if q is not None]:
            if 'toy' in q:
                self.set_rects(run, t, q, flag)
            hold.set_dirty_rect(run, t, q['rect'], False)
            hold.set_dirty_region(run, t, q, False)
        g = list(t['rect'])
        g[1] = v['inside'][3]
        v['s3BB4'] = g

    def set_rects(self, run, t, q, flag):
        """Sprite_Pres::SetRects 0x0057E780 (vslot 0x2F4)(q, flag): hosted by an AlpoSprite -> q's
        grab rect = the inside.  Else flag: the lid at the present's top left; another toy's rect
        shifted right to inside.left + 10, left to inside.right - 10, up to top <= inside.bottom - 20,
        down to top >= inside.top - 5, up to bottom <= the present's bottom - 10, in turn; SetDrawRect.
        Its grab rect = its rect down to the inside's bottom."""
        ins = t['vars']['inside']
        if host_is_alpo(run, t):
            q['vars']['s3BB4'] = list(ins)
            return
        r = list(q['rect'])

        def shift(dx, dy):
            r[0] += dx
            r[1] += dy
            r[2] += dx
            r[3] += dy
        if flag:
            L, T_, _, B = t['rect']
            if SS.get_adj(q, 2) == LID:
                shift(L - r[0], T_ - r[1])
            else:
                if r[0] < ins[0] + 10:
                    shift(ins[0] - r[0] + 10, 0)
                if r[2] > ins[2] - 10:
                    shift(ins[2] - r[2] - 10, 0)
                if r[1] > ins[3] - 0x14:
                    shift(0, ins[3] - r[1] - 0x14)
                if r[1] < ins[1] - 5:
                    shift(0, ins[1] - r[1] - 5)
                if r[3] > B - 10:
                    shift(0, B - r[3] - 10)
            F.set_draw_rect(run, q, list(r))
        r[3] = ins[3]
        q['vars']['s3BB4'] = r

    def get_in_basket_point(self, t):
        """Sprite_Pres::GetInBasketPoint 0x0057DCE0 (vslot 0x24C)."""
        x, y = get_draw_point(t)
        return x, y + IN_BASKET_DY

    def get_center_lip_point(self, t):
        """Sprite_Pres::GetCenterLipPoint 0x0057DD10 (vslot 0x250)."""
        return get_draw_point(t)

    # -- drawing, sounds -------------------------------------------------------------------
    def away_index(self, run, t):
        """Sprite_Pres::MoveAwayFrameTo 0x0057E9D0 (vslot 0x2D0): AwayB open, AwayA closed."""
        return t['away'].comment_index(self.let(t, 'Away'))

    def draw_items(self, run, t):
        """Sprite_Pres::Draw 0x0057EA20: AlpoSprite::Draw; open: each child's DrawStacked, then, the
        current group's index beyond TakeOutB's, the frame as many on as the group is long (RestingC
        over RestingB: the front)."""
        st, cur, r = t['strip'], t['frame'], t['rect']
        out = [(st, cur, r[0], r[1])]
        if not self.is_open(t):
            return out
        for q in self.hosted(t):
            if q is not None and 'pet' in q:
                out.append(('pet', q))
            elif q is not None:
                out += self.draw_stacked(run, q)
        gi = st.comment_index(t['player'].comment)
        if gi > st.comment_index('TakeOutB'):
            f = cur + st.comment_count(gi)
            ob, nb = st.bounds(cur), st.bounds(f)
            out.append((st, f, r[0] + nb[0] - ob[0], r[1] + nb[1] - ob[1], True))
        return out

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10002530 (vslot 0x2AC; table 0x10002668)."""
        if kind == 0:
            F.play_sound_index(run, t, cmod(run.rand() >> 2, 3))
        elif kind in (1, 4):
            F.play_surface_contact_sound(run, t)
            F.play_sound_index(run, t, ((run.rand() >> 2) & 1) + 3)
        elif kind == 9:
            F.play_sound_index(run, t, ((run.rand() >> 2) & 1) + 7)
        elif kind == 0xA:
            F.play_sound_index(run, t, ((run.rand() >> 2) & 1) + 5)
        elif kind == 0xB:
            F.play_sound_index(run, t, 9)
        else:
            F.play_foley_sound(run, t, kind, flavor)


class Lid(GrabToy):
    """Sprite_PLid (LoadInfo 1)."""

    @staticmethod
    def name_of(index):
        return 'Surprise Lid'

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update(name='Surprise Lid', f365D=True, f3660=True, s3670=0x18)

    def init_resources(self, run, t):
        """InitToyResources 0x100021D0: PRES_W2, PRES_W2_Away, Sounds_PLid_W1, BEvent_PLid_W1."""
        t['strip'] = run.toy_strip(t['toy'], 'PRES_W2')
        t['away'] = run.toy_strip(t['toy'], 'PRES_W2_AWAY')
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100022F0."""
        if first:
            init_adj(self, run, t, LID_ADJ)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """Sprite_PLid::RemInHostExtraCode 0x0057DB00: grabbed, out of the case or the closet ->
        Reset(0), TakeOutA, GrabbedA, +0x3666 = 0; ToySprite's."""
        v, p = t['vars'], t['player']
        if v.get('s3C40') is not None and v.get('rem_host') in ('case', 'closet'):
            p.reset(False)
            p.push_group('TakeOutA')
            p.push_group('GrabbedA')
            v['f3666'] = False
        Toy.rem_in_host_extra(self, run, t, grabbed, resting)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10002370."""
        if kind == 0:
            F.play_sound_index(run, t, (run.rand() >> 2) & 1)
        elif kind in (1, 4):
            F.play_surface_contact_sound(run, t)
            F.play_sound_index(run, t, ((run.rand() >> 2) & 1) + 2)
        else:
            F.play_foley_sound(run, t, kind, flavor)


def statics(run):
    s = run.statics.get('Surprise')
    if s is None:
        s = run.statics['Surprise'] = {'count': 0, 'wind': 0.0, 'angle': 0.0, 'frame': 0.0}
    return s


class Maker(GrabToy):
    """The Bubble Maker (LoadInfo 2)."""

    @staticmethod
    def name_of(index):
        return 'Bubble Maker'

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update(name='Bubble Maker', f365C=True, f365D=True, f365E=True, f3660=True)

    def init_resources(self, run, t):
        """InitToyResources 0x10001DB0: BUBL_B1, BUBL_B1_Away, Sounds_Bubl_B1, BEvent_Bubl_B1."""
        t['strip'] = run.toy_strip(t['toy'], 'BUBL_B1')
        t['away'] = run.toy_strip(t['toy'], 'BUBL_B1_AWAY')
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001ED0: 6 rand()."""
        if first:
            init_adj(self, run, t, MAKER_ADJ)

    def update(self, run, t):
        """Host RunUpdate 0x10001FD0: AlpoSprite::RunUpdate; no frames left -> UsedA; fewer than 40
        bubbles: a new one (its ctor's and InitToyExtraCode's draws) 10 left of and 18 above the draw
        point, SetVelocity(7.0, rand() % 3 x 0.1 + PI) (vslot 0x294; a bubble is off the physics: no
        use), Oberon::MoveAlpoToHere, percentChance(20) [draw] -> PushEventToAllPetz(5, the bubble,
        this, 0); then sound 2 + rand() % 2 [draw].  UpdateFilmstripAndRect."""
        self.alpo_run_update(run, t)
        if t['player'].empty():
            t['player'].push_group('UsedA')
            if statics(run)['count'] < MAX_BUBBLES:
                q = run.dll_new(t['toy'], 3)
                run.init_toy(q, True)
                x, y = get_draw_point(t)
                set_draw_point(run, q, x - 10, y - 0x12)
                q['vars'].update(s3BD8=7.0, s3BE0=float(cmod(run.rand() >> 2, 3)) * K_WIND + PI, s3BE8=0.0, s3BF0=0.0)
                move_alpo_to_here(run, q)
                if run.percent_chance(0x14):
                    run.event(q, 'petEventFrom', 5, t)
            F.play_sound_index(run, t, ((run.rand() >> 2) & 1) + 2)
        run.update_filmstrip_and_rect(t)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10002150."""
        if kind == 0:
            F.play_sound_index(run, t, 0)
        elif kind in (1, 4):
            F.play_surface_contact_sound(run, t)
            F.play_sound_index(run, t, 1)
        else:
            F.play_foley_sound(run, t, kind, flavor)


class Bubble(GrabToy):
    """A bubble (LoadInfo 3)."""

    @staticmethod
    def name_of(index):
        return 'Bubble'

    def __init__(self, run, t):
        """The ctor 0x10001120: not saveable, not physical, +0x3668 = 0; the count; the size +0x3C70 = 0,
        its life +0x3C74 = rand() % 300 + 100 frames, popped +0x3C78 = 0, its walk: speed +0x3C80 =
        0.0, angle +0x3C88 = 0.0.  The dtor 0x10001290 takes it off the count (PORT: when it is freed;
        a bubble left at a quit is not)."""
        super().__init__(run, t)
        s = statics(run)
        s['count'] += 1

        def gone():
            s['count'] -= 1
        t.setdefault('dlinks', []).append(gone)
        t['vars'].update(name='Bubble', saveable=False, f3668=False, f366A=False, physical=False, s3C70=0,
                         s3C74=cmod(run.rand() >> 2, 300) + 100, s3C78=False, s3C80=0.0, s3C88=0.0)

    def init_resources(self, run, t):
        """InitToyResources 0x10001360: BUBL_B2 and Sounds_Bubl_B2 only."""
        t['strip'] = run.toy_strip(t['toy'], 'BUBL_B2')
        t['away'] = None
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001420: z = 20000, +0x3B7C = 1, the size [draw]; first: adj values
        (percentChance(65) -> 2 = 0x22 and 0x22 = 90 + r % 11, else 2 = 1; 8 is 5 x the size + r %
        11); then every pet of the area (PetzMatch, flags 2) LearnAboutSprite(this)."""
        v = t['vars']
        t['z'] = 20000
        t['flag'] = True
        v['s3C70'] = SIZES[cmod(run.rand() >> 2, 10)]
        if first:
            if run.percent_chance(0x41):
                init_adj(self, run, t, [(2, 0x22), (0x22, 90, 11)])
            else:
                init_adj(self, run, t, [(2, 1)])
            init_adj(self, run, t, [(6, 0xB), (7, 0xE), (8, v['s3C70'] * 5, 11), (9, 10, 11), (0xA, 1, 5), (0x13, 55, 11),
                                    (0x17, 15, 11), (0x19, 90, 11), (0x1A, 90, 11), (0x1B, 15, 11), (0x24, 0x14)])
        pets = []
        SS.get_host_list(SS.area_host(run), pets, SS.PetzMatch(SS.M_ALL), SS.F_ALL, run)
        for q in pets:
            br = brain_of(q)
            if br is not None:
                br.learn_about_sprite(t)

    def get_speed(self, run, t):
        """GetSpeed 0x10001240."""
        return 1.0

    def update(self, run, t):
        """Host RunUpdate 0x10001750 (see the docstrings above): AlpoSprite::RunUpdate; the walk's
        speed and angle += +-0.2 [2 draws], the speed within [0, 5], the angle wrapped to [-PI, PI];
        the first bubble of a frame: the wind's speed and angle += +-0.1 [2 draws], the speed within
        [0, 3].  (The code then means to wrap the wind's angle but compares the speed, which is never
        beyond PI: nothing. [ORIG-BUG OB-172])  SmoothPolarOffset of both (vslot 0x2CC).  Not popped: its life one less;
        it was 0, or the cursor in its rect and percentChance(75) [draw] -> pop.  No frames left: popped ->
        its holder's EndControlSprite (vslot 0x104), SetShouldIBeDeleted(1), else Used[size].  UpdateFilmstripAndRect."""
        self.alpo_run_update(run, t)
        v = t['vars']
        v['s3C80'] = (K_WALK if (run.rand() >> 2) & 1 else -K_WALK) + v['s3C80']
        a = (K_WALK if (run.rand() >> 2) & 1 else -K_WALK) + v['s3C88']
        v['s3C80'] = max(min(v['s3C80'], WALK_MAX), 0.0)
        while a > PI:
            a -= PI + PI
        while a < -PI:
            a += PI + PI
        v['s3C88'] = a
        s = statics(run)
        if float(run.tick) != s['frame']:
            s['wind'] = (K_WIND if (run.rand() >> 2) & 1 else -K_WIND) + s['wind']
            s['angle'] = (K_WIND if (run.rand() >> 2) & 1 else -K_WIND) + s['angle']
            s['wind'] = max(min(s['wind'], WIND_MAX), 0.0)
            s['frame'] = float(run.tick)
        smooth_polar_offset(t, v['s3C80'], v['s3C88'])
        smooth_polar_offset(t, s['wind'], s['angle'])
        if not v['s3C78']:
            n = v['s3C74']
            v['s3C74'] = n - 1
            r = t['rect']
            x, y = run.chist[0]
            if n == 0 or (r[0] <= x < r[2] and r[1] <= y < r[3] and run.percent_chance(0x4B)):
                self.pop(run, t)
        if t['player'].empty():
            if v['s3C78']:
                c = v.get('s3320')                       # +0x3320: a pet that holds it lets go
                br = brain_of(c) if isinstance(c, dict) and 'pet' in c else None
                if br is not None:
                    br._end_control_sprite()
                self.set_should_i_be_deleted(run, t)
            else:
                t['player'].push_group(USED[v['s3C70']])
        run.update_filmstrip_and_rect(t)

    def pop(self, run, t):
        """0x10001B60 (vslot 0x2F4): popped, Reset(0), Pop[size], sound rand() % (4, or 6 for the two
        big sizes)."""
        v = t['vars']
        v['s3C78'] = True
        t['player'].reset(False)
        t['player'].push_group(POP[v['s3C70']])
        F.play_sound_index(run, t, cmod(run.rand() >> 2, 6 if v['s3C70'] >= 2 else 4))

    def set_used(self, run, t, who=None):
        """SetUsed 0x10001B40."""
        self.pop(run, t)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001BE0: 0, 1, 4 nothing; else AlpoSprite's."""
        if kind not in (0, 1, 4):
            F.play_foley_sound(run, t, kind, flavor)


CLASSES = {1: Lid, 2: Maker, 3: Bubble}

FIXTURES = [
    # closed; the lid picked up (EOpen 3): the Bubble Maker inside blows bubbles, the lid put down
    # beside it; a Coconut dropped in; the open present carried and set down; the coconut taken out again,
    # bubbles popped; the lid put on again (closed: nothing inside runs)
    {'scene': 'Family_Room', 'name': 'Family Room: the Surprise opened, a coconut put in, carried, closed', 'ticks': 420,
     'seed': 4, 'place': [['Surprise', [400, 560]], ['Coconut', [640, 580]]],
     'mouse': {'20': [['press', 400, 520]], '24': [['move', 250, 540]], '28': [['move', 200, 570]],
               '32': [['release', 200, 570]], '50': [['press', 640, 575]], '54': [['move', 520, 540]],
               '58': [['move', 452, 545]], '62': [['release', 452, 545]], '90': [['press', 400, 590]],
               '94': [['move', 480, 570]], '98': [['move', 560, 570]], '104': [['release', 560, 570]],
               '130': [['press', 530, 555]], '134': [['move', 720, 540]], '140': [['release', 720, 560]],
               '330': [['press', 200, 590]], '334': [['move', 400, 540]], '340': [['move', 600, 560]],
               '346': [['release', 600, 560]]}},
]
