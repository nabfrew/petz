"""Catnip Plant (Toyz/Catnip Plant.toy, catz4; the case shelf's slot 5 for Catz): mirror
faithful/toybeh/Catnip_Plant.js.

A Sprite_Bowl (tools/toybeh/_sprite_bowl.py) DLL: GetSprite news 0x3C9C bytes + Sprite_Bowl::
Sprite_Bowl 0x00571640 (its ONE rand(): the timer).  Main vtable 0x100024C4.  DLL code:
  InitToyExtraCode 0x10001120 (vslot 0x2E8): `first` -> adj 2 = 5, 6 = 3, 7 = 6 (catnip: the
    eating pet's IngestSprite / PetJustAteSomething, tools/goalsolo.py), 8 = 75+r%11, 9 = 55+r%11,
    10 = 26+r%5, 11 = 75+r%11, 12 = 75+r%11, 15 = 90+r%11 -> 6 rand(); then always capacity
    +0x3C70 = 5, filled +0x3C7C = 1 (the bowl never refills itself: RunAlways counts the levels
    back up), bite +0x3C88 = 10.
  PlayFoleySound 0x10001230 (vslot 0x2AC): kinds 1, 4 -> the food bowls' (PlaySurfaceContactSound,
    sound 0 on surface adj 3 or speed > 10.0 (0x10002458)); kind 5 -> PlaySoundIndex(2, 0, 100,
    0, 0); else AlpoSprite's.
  GetEatOffset(a) 0x100012F0 (vslot 0x25C): |a| <= 0x40 -> v = a, else v = (a > 0x40 ? 0x80 :
    -0x80) - a; x = -(v / 4) (C division), y = GetDrawRect().top - GetDrawPoint().y + 5.
  MoveAwayFrameTo(off, cell, pt) 0x10001380 (vslot 0x2D0): MoreAwayFrameTo(the away strip's
    GetCommentIndex(Away[level]) (table 0x10003144 "AwayA".."AwayF") + off, cell, pt): the case
    shelf shows how much is left.
  RemInHostExtraCode(host, a, b) 0x100013C0 (vslot 0x204): Sprite_Bowl's, then grabbed (+0x3C40)
    and the host g_Case's or g_TClo's -> PlaySoundIndex(1, 0, 100, 0, 0) (taken out by the cursor).
"""
from scenebeh._engine import cdiv, get_draw_point
from toybeh._sprite_bowl import SpriteBowl, grabbing
from toybeh._foley import play_sound_index

AWAY = ['AwayA', 'AwayB', 'AwayC', 'AwayD', 'AwayE', 'AwayF']      # 0x10003144


class T(SpriteBowl):
    ADJ = ((2, 5, None), (6, 3, None), (7, 6, None), (8, 75, 11), (9, 55, 11), (10, 26, 5),
           (11, 75, 11), (12, 75, 11), (15, 90, 11))
    CAPACITY = 5

    def __init__(self, run, t):
        super().__init__(run, t)
        self.t = t                      # GetEatOffset reads the sprite (goalsolo passes `a` only)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        super().init_extra(run, t, first)
        t['vars']['b3C7C'] = True
        t['vars']['s3C88'] = 10

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001230."""
        if kind == 5:
            play_sound_index(run, t, 2, False, 100, 0, 0)
        else:
            super().foley(run, t, kind, flavor)

    def get_eat_offset(self, a):
        """GetEatOffset 0x100012F0."""
        t = self.t
        v = a if abs(a) <= 0x40 else (0x80 if a > 0x40 else -0x80) - a
        return (-cdiv(v, 4), t['rect'][1] - get_draw_point(t)[1] + 5)

    def away_index(self, run, t):
        """MoveAwayFrameTo 0x10001380: Away[level]'s first frame."""
        return t['away'].comment_index(AWAY[t['vars']['s3C78']])

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x100013C0 (the port marks the host: t['vars']['rem_host'])."""
        super().rem_in_host_extra(run, t, grabbed, resting)
        if grabbing(t) and t['vars'].get('rem_host') in ('case', 'closet'):
            play_sound_index(run, t, 1, False, 100, 0, 0)
