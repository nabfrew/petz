"""Sprite_Bask, the exe's basket class (the Wicker Basket; mirror: faithful/toybeh/_sprite_bask.js).

A ToySprite that is a Host with EOpen 3: the toys (and pets: StateJumpIntoBasket /
StateDroppedInBasket, tools/goalsolo2.py) put in it are its children, drawn by its Draw.
Vtable 0x005A3F08, Host vtable 0x005A3ED4 (`tools/dllvtbl.py "game/catz4/Toyz/Wicker Basket.toy"
--find 0x005A3388 188 --host` lists the DLL's slots: all the exe's but InitToyExtraCode and
PlayFoleySound, tools/toybeh/Wicker_Basket.py).

  ctor 0x0056FEB0: ToySprite::ToySprite; +0x365D (caseable) = 1; the inside rect +0x3C70..+0x3C7C
    = 0.  The grab cursor +0x366C stays AlpoSprite's 4.  No rand().
  InitToyHostStuff 0x005700E0 (vslot 0x2EC): Host::InitHost(3, false, 0) (tools/toybeh/_toy_host.py).
  RunUpdate 0x00570100 (Host +8): AlpoSprite::RunUpdate (Host::RunUpdate first: EOpen 3, so every
    child's RunUpdate, last first; a child is in no Area: no physics), then GetGrabbing (+0x3C40,
    any grabber) set and the frame stack empty -> PushGroup("GrabbedA"); UpdateFilmstripAndRect.
  GetDropTest 0x00570150 (vslot 0x1A8): neither the dropped sprite's draw point (vslot 0x34) nor
    the cursor (g_ShlGlobals+0x2F8) in the inside rect -> 0; the basket's host (+0x3B68) not an
    Area (RTTI cast 0x00584FA2) -> 0; the dropped one's GetBaskable (vslot 0x140, +0x365C) and
    GetMoreRoom (vslot 0x1AC: Sprite_Bask 0x0056FF80, true) -> 2, else 1.
  MoveAlpoInside 0x00570230 (Host +0x14): SetRects(sp, true) (vslot 0x2F4), Host::MoveAlpoInside
    0x0053E1E0 = Oberon::MoveAlpoToHost(sp, this, -1) 0x0054A610 (out of the area, appended here,
    Oberon_NumberSprites) -> true.
  PutStuffInShelf 0x00570260 (vslot 0x1D0; Sprite_Case::MoveAlpoInside's tail 0x0055D87A calls it
    when the basket goes on the case shelf): Host +8 set -> every child (GetHostList(Match(), 0)):
    GetCaseable (vslot 0x144) and the case's Host +0x14 MoveAlpoInside(child, this) -> on the
    shelf; else Oberon::MoveAlpoToHere(child, -1) (into the area).
  AddAlpoExtraCode 0x00570380 (Host +0x28): the dword at +0x138 += the child's, then
    AlpoSprite's.  +0x138 is XSprite's 'drawn whole' byte (tools/xstage.py xs_always; +0x139..
    +0x13B are 0): a pet (or the Yarn Ball) in the basket makes the basket redraw whole.
  RemAlpoExtraCode 0x005703B0 (Host +0x2C): the dword -= the child's, then AlpoSprite's.
  RemInHostExtraCode 0x005703E0 (vslot 0x204): grabbed (+0x3C40) and the host g_Case or g_TClo
    (the port: vars['rem_host'] 'case' / 'closet') -> Reset(0), PushGroup("TakeOutA"),
    PushGroup("GrabbedA"), +0x3666 = 0 (for good: ToySprite's group pushes in RemInHostExtraCode /
    RunClicksGrabbed / RunClicksDropped / AddInHostExtraCode test it, so from then on only the
    basket's own RunUpdate pushes a group, GrabbedA while grabbed); then ToySprite's.
  FixRects 0x00570470 (vslot 0x1B0)(flag): see fix_rects.
  SetRects 0x00570710 (vslot 0x2F4)(sp, flag): see set_rects.
  Draw 0x00570810 (vslot 0x74): see draw_items.
  IsBasketLike 0x0056FFA0 / CanBeBasketLike 0x0056FFB0 (vslots 0x244 / 0x248): true (the port:
    vars['basket'], spritesearch.is_basket_like).  GetInBasketPoint 0x0056FFC0 (vslot 0x24C): the
    draw point + (0, 0x32); GetCenterLipPoint 0x0056FFF0 (vslot 0x250): + (0, 0x23).
    GetCleanUpOrder 0x0056FF90: 2, in a slot of its own (0x2F0), not Cleanup's 0x1C8 (OB-254).

A pet in the basket (Host +0x14 MoveAlpoInside of a pet: StateJumpIntoBasket, StateDroppedInBasket,
tools/petbasket.py) is a child like a toy: out of the area list (XSprite::FixStage), its RunClicks /
RunAlways / RunUpdate through the basket's Host passes, drawn by the basket's Draw between the basket
and its lip (its own PetSprite::Draw, clipped by its BallState clip: DoBasketClipping), its rect
changes forwarded to the basket's dirty region (AlpoSprite::SetDirty 0x00521E90, tools/xstage.py),
+0x138 += its 1 (the basket redraws whole).  Oberon::MoveAlpoToHere (StateJumpOutOfBasket) puts it
back in the area (tools/petcase.py leave_host).

rand() draws: none of the class's own.
Across a quit the toys in it are the basket's own list (load_toyz / destroy: Host::LoadToyz / SaveToyz, not
overridden; a basket put on the case shelf empties itself first: PutStuffInShelf).
"""
from scenebeh._engine import cdiv, get_draw_point, set_draw_point
from toybeh._toy import Toy
from toybeh._toy_host import ToyHost, init_host, beh_of, host_name, registry
from toybeh._grab import cursor_in
from toybeh import _foley as F

IN_BASKET_DY = 0x32           # GetInBasketPoint 0x0056FFD0
CENTER_LIP_DY = 0x23          # GetCenterLipPoint 0x00570000
INSIDE_TOP = 0x37             # FixRects 0x005705F1
INSIDE_H = 0x28               # FixRects 0x005705FA
MARGIN = 0x14                 # SetRects 0x00570752
BELOW = 0x0A                  # SetRects 0x005707C0


def set_grab_rect(q, r):
    """SetGrabRect (vslot 0x230) AlpoSprite 0x00520A90: +0x3BB4 (toyphys.grab_rect reads it)."""
    q['vars']['s3BB4'] = list(r)


def host_is_area(run, t):
    """+0x3B68 dynamic_cast to Area (0x620850): the current area or the Crib."""
    return run.in_area(t) or any(q is t for q in run.crib)


def host_is_alpo(run, t):
    """+0x3B68 dynamic_cast to AlpoSprite (0x623D50): the case, a closet, a pet or a toy (a
    sprite in neither the area nor the Crib)."""
    return not host_is_area(run, t)


def follow_log(t, kids):
    """The start of Sprite_Bask / Sprite_Pres / the vase's FixRects: GetMoved (vslot 0x23C, +0x3BD0)
    and the draw rect log (+0x3BA4, count +0x3BA8) not empty -> each kid's draw point moved by (the
    draw point - the log's first rect's centre, XTRect_Centre 0x004A7ED0), SetDrawPoint (vslot 0x38):
    the children go where this went since its last RunAlways.
    [ORIG-BUG OB-253] SetMoved is per SetDrawRect but the log is per frame: a second move in the same
    frame moves the children by the whole way again."""
    log = t['vars'].get('s3BA4')
    if not (t['vars'].get('moved') and log and kids):
        return
    lr = log[0]
    cx, cy = cdiv(lr[0] + lr[2], 2), cdiv(lr[1] + lr[3], 2)
    dx, dy = get_draw_point(t)
    for q in kids:
        qx, qy = get_draw_point(q)
        set_draw_point(q, qx + dx - cx, qy + dy - cy)


class SpriteBask(ToyHost):
    EOPEN = 3

    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['caseable'] = True             # +0x365D
        v['inside'] = [0, 0, 0, 0]       # +0x3C70..+0x3C7C
        v['hosted'] = []
        v['eopen'] = 3
        v['basket'] = True               # IsBasketLike (vslot 0x244)
        t['drop_test'] = lambda r, d: self.get_drop_test(r, t, d)
        t['move_inside'] = lambda r, d, by: self.move_alpo_inside(r, t, d, by)

    # -- creation --------------------------------------------------------------------------
    def init_host_stuff(self, run, t):
        """InitToyHostStuff 0x005700E0: Host::InitHost(3, false, 0)."""
        init_host(run, t, 3, lambda m, r: self.real_fill_once(run, t, m, r))

    def load_toyz(self, run, t):
        """Host::LoadToyz 0x0053DB60: the toys in it at the last quit, each through MoveAlpoInside."""
        import caseshelf as CS
        reg = registry(run)
        if reg is not None:
            for rec in CS.saved(reg, host_name(t)):
                self.move_alpo_inside(run, t, CS.load_one(run, rec), None)

    def destroy(self, ob, run, t):
        """At shutdown: ~ToySprite -> Host::~Host's SaveToyz(true)."""
        self.save_hosted(ob, run, t)

    # -- per tick --------------------------------------------------------------------------
    def update(self, run, t):
        """Sprite_Bask::RunUpdate 0x00570100 (see the docstring)."""
        kids = list(self.hosted(t))
        for i in range(len(kids) - 1, -1, -1):       # Host::RunUpdate 0x0053D1B0 (EOpen 3)
            q = kids[i]
            if q is None or not any(x is q for x in self.hosted(t)):
                continue
            b = beh_of(run, q)
            if b is not None:
                b.update(run, q)
        Toy.alpo_run_update(self, run, t)
        p = t['player']
        if t['vars'].get('s3C40') is not None and p is not None and p.empty():
            p.push_group('GrabbedA')
        run.update_filmstrip_and_rect(t)

    # -- hosts -----------------------------------------------------------------------------
    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x005703E0 (see the docstring)."""
        v = t['vars']
        p = t['player']
        if v.get('s3C40') is not None and v.get('rem_host') in ('case', 'closet') and p is not None:
            p.reset(False)
            p.push_group('TakeOutA')
            p.push_group('GrabbedA')
            v['f3666'] = False
        Toy.rem_in_host_extra(self, run, t, grabbed, resting)

    def add_alpo_extra(self, run, t, q):
        """AddAlpoExtraCode 0x00570380: +0x138 += the child's (xs_always as an int)."""
        t['xs_always'] = int(t.get('xs_always') or 0) + int(q.get('xs_always') or 0)

    def rem_alpo_extra(self, run, t, q):
        """RemAlpoExtraCode 0x005703B0: +0x138 -= the child's."""
        t['xs_always'] = int(t.get('xs_always') or 0) - int(q.get('xs_always') or 0)

    def get_drop_test(self, run, t, d):
        """GetDropTest 0x00570150 (see the docstring)."""
        r = t['vars']['inside']
        x, y = get_draw_point(d)
        if not (r[0] <= x < r[2] and r[1] <= y < r[3]) and not cursor_in(run, r):
            return 0
        if not run.in_area(t):
            return 0
        if d.get('vars', {}).get('f365C', False) and self.get_more_room(run, t):
            return 2
        return 1

    def get_more_room(self, run, t):
        """GetMoreRoom 0x0056FF80 (vslot 0x1AC): true."""
        return True

    def move_alpo_inside(self, run, t, sp, by):
        """Host vslot 0x14 MoveAlpoInside 0x00570230: SetRects(sp, true), then Host::MoveAlpoInside
        (Oberon::MoveAlpoToHost(sp, this, -1): its NumberSprites too).  A pet: its brain's host is
        the basket from then on (tools/petcase.py leave_host takes it out)."""
        self.set_rects(run, t, sp, True)
        self.host_add(run, t, sp)
        if 'pet' in sp and sp['pet'].brain is not None:
            sp['pet'].brain.host = t
        run.number_sprites()
        return True

    def put_stuff_in_shelf(self, run, t, case):
        """PutStuffInShelf 0x00570260 (vslot 0x1D0): every child to the case shelf, or the area."""
        import caseshelf as CS
        from toybeh._toy_host import take_out
        for q in [x for x in self.hosted(t) if x is not None]:
            if not (q['vars'].get('caseable', True) and CS.move_alpo_inside(case, run, q, t)):
                take_out(run, q)                     # Oberon::MoveAlpoToHere(child, -1)

    # -- the rects -------------------------------------------------------------------------
    def fix_rects(self, run, t, flag):
        """FixRects 0x00570470 (vslot 0x1B0): kids = GetHostList(Match(), 0).  GetMoved (vslot
        0x23C, +0x3BD0) and the draw rect log (+0x3BA4, count +0x3BA8) not empty and kids -> each
        kid's draw point moved by (the draw point - the log's first rect's centre (XTRect_Centre
        0x004A7ED0)), SetDrawPoint (vslot 0x38).  GetMoved or flag -> flag = 1, SetMoved(0) (vslot 0x240), the
        inside rect = the draw rect (vslot 0x28), the host an AlpoSprite -> its bottom = its top,
        else top += 0x37, bottom = top + 0x28.  Every kid with GetIsToyz (vslot 0x20) ->
        SetRects(kid, flag) (vslot 0x2F4); this SetDirty(kid's draw rect / region) (vslots 0x48 /
        0x44: the stage only).  The host an Area -> the grab rect +0x3BB4 = the draw rect with
        bottom = the inside top; else 0."""
        v = t['vars']
        kids = [q for q in self.hosted(t) if q is not None]
        follow_log(t, kids)
        if v.get('moved') or flag:
            flag = True                              # 0x0057058B: its own argument, so SetRects moves the toys
            v['moved'] = False
            r = list(t['rect'])
            if host_is_alpo(run, t):
                r[3] = r[1]
            else:
                r[1] += INSIDE_TOP
                r[3] = r[1] + INSIDE_H
            v['inside'] = r
        for q in kids:
            if 'toy' in q:
                self.set_rects(run, t, q, flag)
        if host_is_area(run, t):
            g = list(t['rect'])
            g[3] = v['inside'][1]
            set_grab_rect(t, g)
        else:
            set_grab_rect(t, [0, 0, 0, 0])

    def set_rects(self, run, t, sp, flag):
        """SetRects 0x00570710 (vslot 0x2F4)(sp, flag): r = sp's draw rect; flag -> r shifted
        right to inside.left + 20, left to inside.right - 20 (tested on r.right), up so its top is
        <= inside.bottom - 20, down to inside.top, up so its bottom is <= inside.bottom + 10 (in
        that order), sp SetDrawRect(r) (vslot 0x2C).  Then sp SetGrabRect(r with bottom =
        inside.bottom) (vslot 0x230)."""
        ins = t['vars']['inside']
        r = list(sp['rect'])
        if flag:
            if r[0] < ins[0] + MARGIN:
                d = ins[0] - r[0] + MARGIN
                r[0] += d
                r[2] += d
            if r[2] > ins[2] - MARGIN:
                d = ins[2] - r[2] - MARGIN
                r[0] += d
                r[2] += d
            if r[1] > ins[3] - MARGIN:
                d = ins[3] - r[1] - MARGIN
                r[1] += d
                r[3] += d
            if r[1] < ins[1]:
                d = ins[1] - r[1]
                r[1] += d
                r[3] += d
            if r[3] > ins[3] + BELOW:
                d = ins[3] - r[3] + BELOW
                r[1] += d
                r[3] += d
            F.set_draw_rect(run, sp, list(r))
        r[3] = ins[3]
        set_grab_rect(sp, r)

    # -- what the pets ask -----------------------------------------------------------------
    def get_in_basket_point(self, t):
        """GetInBasketPoint 0x0056FFC0 (vslot 0x24C)."""
        x, y = get_draw_point(t)
        return x, y + IN_BASKET_DY

    def get_center_lip_point(self, t):
        """GetCenterLipPoint 0x0056FFF0 (vslot 0x250)."""
        x, y = get_draw_point(t)
        return x, y + CENTER_LIP_DY

    # -- drawing ---------------------------------------------------------------------------
    def draw_items(self, run, t):
        """Draw 0x00570810: AlpoSprite::Draw (the frame at the rect's top-left); every child's
        DrawStacked(port, 0) (vslot 0x70: a toy's own Draw; a pet's PetSprite::Draw, the item
        ('pet', sprite): scene.draw_sprite / xstage draw it through its own Draw); then the current group (the strip's
        comment +0x1C, GetCommentIndex) after "TakeOutA" -> the frame GetCommentCount(group) on
        (the group's B twin: the basket's front lip over what is in it) drawn on the rect moved by
        MoveFrameRect(rect, it, cur) 0x0043FE50, the rect its clip (DrawFilmstripImage(.., 0xFD))."""
        st, cur = t['strip'], t['frame']
        out = [(st, cur, t['rect'][0], t['rect'][1])]
        for q in self.hosted(t):
            if q is not None:
                out += self.draw_stacked(run, q)
        p = t['player']
        gi = st.comment_index(p.comment if p is not None else '')
        if gi > st.comment_index('TakeOutA'):
            f = cur + st.comment_count(gi)
            ob, nb = st.bounds(cur), st.bounds(f)
            out.append((st, f, t['rect'][0] + nb[0] - ob[0], t['rect'][1] + nb[1] - ob[1], True))
        return out
