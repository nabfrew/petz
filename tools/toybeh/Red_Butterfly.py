"""Red Butterfly (Toyz/Red Butterfly.toy, identical on both CDs; mirror: faithful/toybeh/Red_Butterfly.js).

Class derived from Sprite_Fbug ("flying bug", shared with Blue Butterfly and Beetle): the DLL
adds InitToyExtraCode 0x10001120 and the Sprite_FBug pure virtual slot 0x2F0 (0x100012D0, an
empty `ret 4`).  Inherited exe code: ctor Sprite_FBug 0x00577400 (+0x3669 physical = 0: no
physics; +0x3C70..+0x3C88 = 0, +0x3C8C = 0), InitToyResources 0x00577600 (the base strip only, no
_Away; Sounds_ / BEvent_ files), Host RunUpdate 0x005780E0, SetUsed 0x00578260 (+0x3C8C = 1: a
landed bug takes off at its next group).  PlayFoleySound is the exe default (never called here: no physics).

Fields (sprite-relative):
  s3C70  flight state: 0 new, 1 FlyLeft, 2 FlyRight, 3 RightToFront, 4 LeftToFront,
         5 FrontToRight, 6 FrontToLeft, 7 FlyFront, 8 Land, 9 landed, 10 Takeoff
  s3C74  ticks of the current drift, s3C78 its tick count, s3C7C drift speed x, s3C80 drift y
  s3C84  frame count of the current group, s3C88 ticks into it (the turns interpolate dx)
  s3C8C  'disturbed' (set by SetUsed; a landed bug takes off)
  s3C8D  the draw rect intersected the playpen last time (0 from calloc, then set on tick 1)
"""
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound, set_draw_rect, horizon_at
from scenebeh._engine import cdiv, cmod, intersects

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Red Butterfly, seed 4', 'ticks': 400, 'seed': 4},   # flies off, deleted at 360
            {'scene': 'South_Seas_Island', 'name': 'Red Butterfly, seed 29', 'ticks': 600, 'seed': 29}]


def _r(run, n):
    return cmod(run.rand() >> 2, n)


class FBug(Toy):
    """Sprite_FBug (exe).  `slot_2f0` is the DLL's pure-virtual override."""
    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['physical'] = False                    # ctor 0x00577400: +0x3669 = 0
        v['f3667'] = False                       # not grabable: the cursor's click does nothing
        for k in ('s3C70', 's3C74', 's3C78', 's3C7C', 's3C80', 's3C84', 's3C88'):
            v[k] = 0
        v['s3C8C'] = False
        v['s3C8D'] = False                       # not set by the ctor: PetzNew is calloc

    def set_used(self, run, t, who=None):
        """Sprite_FBug::SetUsed(who) 0x00578260 (vslot 0x278): +0x3C8C = 1."""
        t['vars']['s3C8C'] = True

    def slot_2f0(self, run, t, arg):
        """vslot 0x2F0 (pure in Sprite_FBug)."""

    def _reroll(self, run, t):
        """+0x3C74 = 5 + rand()%30, +0x3C7C = 3 + rand()%8, +0x3C78 = 0, +0x3C80 = rand()%7 - 3."""
        v = t['vars']
        v['s3C74'] = _r(run, 30) + 5
        v['s3C7C'] = _r(run, 8) + 3
        v['s3C78'] = 0
        v['s3C80'] = _r(run, 7) - 3

    def update(self, run, t):
        """Sprite_FBug::RunUpdate 0x005780E0."""
        self.alpo_run_update(run, t)                           # not physical: nothing
        v = t['vars']
        pl = t['player']
        if v['s3C70'] == 0:
            pp, r = run.playpen, t['rect']
            if r[2] < cdiv(pp[0] + pp[2], 2):
                v['s3C70'] = 2
                pl.push_group('FlyRight')
            else:
                v['s3C70'] = 1
                pl.push_group('FlyLeft')
            v['s3C8D'] = intersects(pp, r)
            self.slot_2f0(run, t, 0)
            self._reroll(run, t)
        elif pl.empty():
            self._stack_empty(run, t)
        self._move(run, t)                                     # 0x00577770
        run.update_filmstrip_and_rect(t)

    def _stack_empty(self, run, t):
        """0x00577FB0: on the tick the rect stops intersecting the playpen: above or below it,
        or 3% of the time, SetShouldIBeDeleted(1) (vslot 0x6C: moved to the Crib); else turn
        round (FlyLeft <-> FlyRight).  Otherwise 0x00577BC0 picks the next group."""
        v = t['vars']
        pp, r = run.playpen, t['rect']
        inside = intersects(pp, r)
        left = v['s3C8D'] and not inside
        v['s3C8D'] = inside
        if not left:
            self._next_group(run, t)
            return
        if r[3] < pp[1] or r[1] > pp[3] or _r(run, 100) < 3:
            self._delete(run, t)
            return
        s = v['s3C70']
        if s in (1, 6, 4):
            v['s3C70'] = 2
            t['player'].push_group('FlyRight')
        elif s in (2, 5, 3):
            v['s3C70'] = 1
            t['player'].push_group('FlyLeft')
        self.slot_2f0(run, t, 2)

    def _delete(self, run, t):
        """AlpoSprite::SetShouldIBeDeleted(1) 0x00522760: a sprite added by Oberon::AddAlpo
        (+0x3B6C, every toy) is moved to the Crib (Oberon::MoveAlpoToHost(GetArea("Crib")));
        +0x1C8 = 1.  The rest of this RunUpdate still runs."""
        t['vars']['delete'] = True
        run.event(t, 'delete')
        run.move_to_crib(t)

    def _group(self, run, t, name, state):
        """Count the group's frames into +0x3C84, +0x3C88 = 0, PushGroup, the new state."""
        v = t['vars']
        pl = t['player']
        v['s3C84'] = pl.strip.comment_count(pl.strip.comment_index(name))
        v['s3C88'] = 0
        pl.push_group(name)
        v['s3C70'] = state

    def _next_group(self, run, t):
        """0x00577BC0: one rand()%100 (n), then by state (table 0x00577F7C)."""
        v = t['vars']
        n = _r(run, 100)
        s = v['s3C70']
        if s in (1, 6):
            if n < 70:
                self._group(run, t, 'FlyLeft', 1)
            else:
                self._group(run, t, 'LeftToFront', 4)
        elif s in (2, 5):
            if n < 70:
                self._group(run, t, 'FlyRight', 2)
            else:
                self._group(run, t, 'RightToFront', 3)
        elif s in (3, 4, 7, 10):
            if n < 20:
                if n < 10:
                    self.slot_2f0(run, t, 1)
                self._group(run, t, 'FrontToRight', 5)
            elif n < 40:
                if n < 35:
                    self.slot_2f0(run, t, 1)
                self._group(run, t, 'FrontToLeft', 6)
            else:
                r = t['rect']
                h = horizon_at(run, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))   # area vslot 0x6C
                if r[1] > h and n < 70:
                    self._group(run, t, 'Land', 8)
                else:
                    self._group(run, t, 'FlyFront', 7)
        elif s in (8, 9):
            if not v['s3C8C'] and n >= 3:
                v['s3C70'] = 9                                 # stays landed, nothing pushed
            else:                                              # 3 % a tick, or disturbed: take off
                self.slot_2f0(run, t, 0)
                self._group(run, t, 'Takeoff', 10)
        v['s3C8C'] = False                                     # every path (0x00577F6B)

    def _move(self, run, t):
        """0x00577770: dx, dy by state (table 0x005779C4; rand() draws in this order), the drift
        counters, then SetDrawRect(rect + (dx, dy)) (vslot 0x2C, with ClipToPlaypen)."""
        v = t['vars']
        s = v['s3C70']
        c7c, c80, c84, c88 = v['s3C7C'], v['s3C80'], v['s3C84'], v['s3C88']
        dx = dy = 0
        if s == 1:                                             # FlyLeft
            dy = _r(run, 5) + c80 - 2
            dx = _r(run, 3) - c7c - 1
        elif s == 2:                                           # FlyRight
            dx = _r(run, 3) + c7c - 1
            dy = _r(run, 5) + c80 - 2
        elif s == 3:                                           # RightToFront: x slows down
            q = cdiv((c84 - c88) * c7c, c84)
            dx = q + _r(run, 3) - 1
            dy = _r(run, 5) + c80 - 2
        elif s == 4:                                           # LeftToFront
            q = cdiv((c84 - c88) * c7c, c84)
            dx = 1 - q - _r(run, 3)
            dy = _r(run, 5) + c80 - 2
        elif s == 5:                                           # FrontToRight: x speeds up
            q = cdiv(c88 * c7c, c84)
            dx = q + _r(run, 3) - 1
            dy = _r(run, 5) + c80 - 2
        elif s == 6:                                           # FrontToLeft
            q = cdiv(c88 * c7c, c84)
            dx = 1 - q - _r(run, 3)
            dy = _r(run, 5) + c80 - 2
        elif s == 7:                                           # FlyFront
            dx = _r(run, 5) - 2
            dy = _r(run, 5) + c80 - 2
        elif s == 8:                                           # Land
            dy = _r(run, 3)
            dx = _r(run, 5) - 2
        elif s == 10:                                          # Takeoff
            dx = _r(run, 5) - 2
            dy = -_r(run, 3)
        v['s3C78'] += 1
        v['s3C88'] += 1
        if v['s3C78'] >= v['s3C74']:
            self._reroll(run, t)
        r = t['rect']
        set_draw_rect(run, t, [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy])

    def foley(self, run, t, kind, flavor):
        """Not overridden: AlpoSprite::PlayFoleySound."""
        play_foley_sound(run, t, kind, flavor)


class T(FBug):
    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: only when `first`; 1 rand() draw."""
        if not first:
            return
        self.set_adj(t, 2, 0x40)
        self.set_adj(t, 6, 1)
        self.set_adj(t, 8, 100)
        self.set_adj(t, 0x22, _r(run, 11) + 0x5A)
