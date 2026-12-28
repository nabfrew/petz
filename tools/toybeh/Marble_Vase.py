"""Marble Vase (Toyz/Marble Vase.toy, Sprite_Vase_M1, base VASE_M1; the Toy Closet's): mirror
faithful/toybeh/Marble_Vase.js.

A ToySprite that is a Host with EOpen 3 (main vtable 0x100034C0, Host vtable 0x1000348C): flowers
stand in it, drawn between the vase and its front (the group's B twin).

  ctor 0x10001120: +0x365C / D, +0x3660 = 1, +0x366C = 5, the inside rect +0x3C70..+0x3C7C = 0.
  InitToyExtraCode 0x10001300 (`first`): 8 adj values, no rand().
  InitToyHostStuff 0x10001380: Host::InitHost(3, false, 0).  GetMoreRoom 0x10001210: true: any
    number of flowers.  vslot 0x2F0 0x10001220 returns 2 (called by nothing in the DLL).
  What goes in: a sprite with the VaseBehavior interface that answers true (no file of the game but this
    DLL has it: Flowers.toy's plant is refused too), or a picked full bloom (Sprite_Seed neither live nor a seed any
    more).  Anything else dropped on it: 1, no drop.
"""
from scenebeh._engine import get_draw_point
from toybeh import _foley as F
from toybeh._grab import cursor_in, move_frame_rect
from toybeh._toy import Toy
from toybeh._toy_host import ToyHost, init_host, take_out, beh_of, registry, host_name
from toybeh._sprite_bask import follow_log, set_grab_rect, host_is_alpo
from toybeh._sprite_seed import SpriteSeed
from toybeh.White_Pillow import init_adj

ADJ = [(2, 0x41), (6, 0xA), (7, 0xD), (8, 0x50), (9, 0x28), (10, 0x1E), (0x13, 5), (0x1A, 5)]


class T(ToyHost):
    EOPEN = 3
    GRAB_CURS = 5               # +0x366C: the ctor

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f3660': True, 'inside': [0, 0, 0, 0],
                          'hosted': [], 'eopen': 3})
        t['drop_test'] = lambda r, d: self.get_drop_test(r, t, d)               # vslot 0x1A8
        t['move_inside'] = lambda r, q, by: self.move_alpo_inside(r, t, q, by)  # Host +0x14

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001300."""
        if first:
            init_adj(self, run, t, ADJ)

    def init_host_stuff(self, run, t):
        """InitToyHostStuff 0x10001380: Host::InitHost(3, false, 0)."""
        init_host(run, t, 3, lambda mode, refill: self.real_fill_once(run, t, mode, refill))

    def load_toyz(self, run, t):
        """Host::LoadToyz 0x0053DB60 (not overridden): the flowers in it at the last exit, each one
        through this Host's own MoveAlpoInside (vslot 0x14)."""
        import caseshelf as CS
        reg = registry(run)
        if reg is not None:
            for rec in CS.saved(reg, host_name(t)):
                self.move_alpo_inside(run, t, CS.load_one(run, rec), None)

    def destroy(self, ob, run, t):
        """At shutdown: ~ToySprite -> Host::~Host's SaveToyz(true)."""
        self.save_hosted(ob, run, t)

    def update(self, run, t):
        """ToySprite's RunUpdate: AlpoSprite::RunUpdate starts with Host::RunUpdate 0x0053D1B0
        (EOpen 3: the children, last first)."""
        for q in reversed(list(self.hosted(t))):
            if q is None or not any(x is q for x in self.hosted(t)):
                continue
            b = beh_of(run, q)
            if b is not None:
                b.update(run, q)
        Toy.update(self, run, t)

    # -- hosts -----------------------------------------------------------------------------
    def get_more_room(self, run, t):
        """GetMoreRoom 0x10001210 (vslot 0x1AC): true."""
        return True

    def get_drop_test(self, run, t, d):
        """GetDropTest 0x100013A0: d's draw point (vslot 0x34) or the cursor in the inside rect, else
        0.  d a VaseBehavior: its vslot 0 (vase) false -> 1.  Else d's adj 2 (vslot 0x18C) == 0x1F, d
        a Sprite_Seed with GetLive (vslot 0x2F0) and the seed byte +0x3C70 clear, and the vase's
        width + 10 > d's, else 1.  Then the vase's host an Area and GetMoreRoom -> 2, else 1."""
        ins = t['vars']['inside']
        x, y = get_draw_point(d)
        if not (ins[0] <= x < ins[2] and ins[1] <= y < ins[3]) and not cursor_in(run, ins):
            return 0
        b = beh_of(run, d)
        if hasattr(b, 'vase_can_enter'):                 # VaseBehavior's vslot 0
            if not b.vase_can_enter(run, d, t):
                return 1
        else:
            r, r0 = d['rect'], t['rect']
            if not (b is not None and b.get_adj(d, 2) == 0x1F and isinstance(b, SpriteSeed)
                    and not d['vars']['live'] and not d['vars']['seed'] and r0[2] - r0[0] + 10 > r[2] - r[0]):
                return 1
        return 2 if not host_is_alpo(run, t) and self.get_more_room(run, t) else 1

    def move_alpo_inside(self, run, t, q, by):
        """Host vslot 0x14 MoveAlpoInside 0x10001560: Host::MoveAlpoInside; SetInside(q, 1) (vslot
        0x2F4); q SetGrabable(1) (vslot 0x21C); a VaseBehavior: its vslot 4 (vase, &inside); a
        Sprite_Seed: ToySprite::RemInHostExtraCode(the vase, NULL, "GrabbedB"), SetDead (vslot
        0x2F8), SetSaveable(1) (vslot 0x17C), SetGrabbingOldNull 0x00523BA0 (so no RunClicksDropped
        after the drop), SetSaveable(1) again."""
        self.host_add(run, t, q)
        self.set_inside(run, t, q, True)
        q['vars']['f3667'] = True
        b = beh_of(run, q)
        if hasattr(b, 'vase_enter'):
            b.vase_enter(run, q, t, t['vars']['inside'])
        elif isinstance(b, SpriteSeed):
            Toy.rem_in_host_extra(b, run, q, None, 'GrabbedB')
            b.set_dead(run, q)
            q['vars']['f3C50'] = None
            q['vars']['saveable'] = True
        run.number_sprites()
        return True

    def put_stuff_in_shelf(self, run, t, case):
        """PutStuffInShelf 0x10001640 (vslot 0x1D0): every child to the case shelf, or the area."""
        import caseshelf as CS
        for q in [x for x in self.hosted(t) if x is not None]:
            if not (q['vars'].get('caseable', True) and CS.move_alpo_inside(case, run, q, t)):
                take_out(run, q)                         # Oberon::MoveAlpoToHere(child, -1)

    def add_alpo_extra(self, run, t, q):
        """AddAlpoExtraCode 0x10001770 (Host +0x28): +0x138 += the child's, then AlpoSprite's."""
        t['xs_always'] = int(t.get('xs_always') or 0) + int(q.get('xs_always') or 0)
        super().add_alpo_extra(run, t, q)

    def rem_alpo_extra(self, run, t, q):
        """RemAlpoExtraCode 0x100017A0 (Host +0x2C): +0x138 -= the child's, then AlpoSprite's."""
        t['xs_always'] = int(t.get('xs_always') or 0) - int(q.get('xs_always') or 0)
        super().rem_alpo_extra(run, t, q)

    # -- the rects -------------------------------------------------------------------------
    def fix_rects(self, run, t, flag):
        """FixRects 0x100017D0 (vslot 0x1B0): GetMoved (vslot 0x23C) and the draw rect log (+0x3BA4,
        count +0x3BA8) not empty -> every child moved by (the draw point - the log's first rect's
        centre).  GetMoved or flag -> flag = 1, SetMoved(0), inside = the draw rect; the host an
        AlpoSprite -> its bottom = its top, else bottom = top + 0x14, left += 10, right -= 10.
        Every child: a toy (vslot 0x20) -> SetInside(it, flag) (vslot 0x2F4); this SetDirty(its draw
        rect, 0), SetDirty(its region, 0) (vslots 0x48, 0x44)."""
        import hold
        v = t['vars']
        follow_log(t, [q for q in self.hosted(t) if q is not None])
        if v.get('moved') or flag:
            flag = True
            v['moved'] = False
            r = list(t['rect'])
            if host_is_alpo(run, t):
                r[3] = r[1]
            else:
                r[3] = r[1] + 0x14
                r[0] += 10
                r[2] -= 10
            v['inside'] = r
        for q in [q for q in self.hosted(t) if q is not None]:
            if 'toy' in q:
                self.set_inside(run, t, q, flag)
            hold.set_dirty_rect(run, t, q['rect'], False)
            hold.set_dirty_region(run, t, q, False)

    def set_inside(self, run, t, q, flag):
        """vslot 0x2F4 0x10001A20(q, flag): flag -> q's hold point (vslot 0x3C) clamped to
        [left + 5, right - 5] x [top, bottom] of the inside rect, its draw rect moved by as much
        (SetDrawRect, vslot 0x2C).  Its grab rect (vslot 0x230) = the draw rect down to the inside's
        bottom: the stem in the vase cannot be clicked."""
        from toybeh.Flowers import hold_point
        ins = t['vars']['inside']
        r = list(q['rect'])
        if flag:
            hx, hy = hold_point(run, q)
            dx = min(max(hx, ins[0] + 5), ins[2] - 5) - hx
            dy = max(min(hy, ins[3]), ins[1]) - hy
            r = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]
            F.set_draw_rect(run, q, list(r))
        r[3] = ins[3]
        set_grab_rect(q, r)

    # -- drawing ---------------------------------------------------------------------------
    def draw_items(self, run, t):
        """Draw 0x10001B00: AlpoSprite::Draw; with children, each one's DrawStacked (vslot 0x70), then
        the vase's front: the current group (the strip's comment +0x1C) with its last letter 'B', the
        frame as far into it as the current one is into its own, at MoveFrameRect 0x0043FE50."""
        st, cur, r = t['strip'], t['frame'], t['rect']
        out = [(st, cur, r[0], r[1])]
        kids = [q for q in self.hosted(t) if q is not None]
        if kids:
            for q in kids:
                out += self.draw_stacked(run, q)
            name = t['player'].comment
            f = st.comment_index(name[:-1] + 'B') + t['player'].cur - st.comment_index(name)
            fr = move_frame_rect(t, f)
            out.append((st, f, fr[0], fr[1], True))
        return out


_BLOOM = {'seed': False, 'live': True, 'rooted': True, 'level': 1, 'variant': 1, 'timer': 3}

FIXTURES = [
    # a tulip in full bloom pulled up and dropped in the vase, the vase carried away with it and
    # dropped; a seed refused; the tulip taken out again
    {'name': 'Family Room: Marble Vase, a tulip put in, carried, taken out', 'scene': 'Family_Room', 'seed': 3,
     'product': 2, 'ticks': 230, 'place': [['Marble Vase', [300, 560]], ['Tulip Seeds', [520, 580], _BLOOM, 1],
                                           ['Tulip Seeds', [640, 580], {'timer': 9000}, 1]],
     'mouse': {'10': [['press', 520, 575]], '14': [['move', 420, 560]], '18': [['move', 302, 545]], '24': [['release', 302, 545]],
               '50': [['press', 300, 572]], '54': [['move', 360, 590]], '58': [['move', 420, 600]], '64': [['release', 420, 600]],
               '100': [['press', 640, 582]], '105': [['move', 500, 590]], '110': [['move', 422, 582]], '116': [['release', 422, 582]],
               '150': [['press', 420, 560]], '155': [['move', 480, 560]], '160': [['move', 560, 600]], '170': [['release', 560, 600]]}},
]
