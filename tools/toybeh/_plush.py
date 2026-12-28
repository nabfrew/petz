"""The Beach's Catz Plush and Dogz Plush (Toyz/Catz Plush.toy, Toyz/Dogz Plush.toy, the same bytes
on both CDs): DLL subclasses of the exe's Sprite_Chew (ctor 0x005727F0) with the Parrot Plush's code
shape (tools/toybeh/Parrot_Plush.py).  Mirror: faithful/toybeh/_plush.js.

                          Dogz Plush                    Catz Plush
  GetSprite ctor          0x10002D53: +0x3C74 bumps,    0x100030A3: +0x3C78 bumps, +0x3C7C
                          +0x3C78 cooldown = 0, +0x3C7C cooldown = 0, +0x3C80 last
                          last squawk = -1              sound = -1
  InitToyExtraCode        0x100012C0                    0x100012C0
  RunUpdate (Host +8)     0x10001610                    0x10001710
  SetUsed (0x278)         0x10001850                    0x10001980
  PlayFoleySound (0x2AC)  0x100018B0                    0x100019E0
  cooldowns (by sound)    0x100044C8: 65 20 35 45 15 45 0x100054E8: 50 30 35 35 20 20
  SetUsed groups          0x10006144 ChewA/B/C          0x10007144 ChewA/B/C

InitToyExtraCode(first): `first` -> adj 2 = 0x27 / 0x26, adj 6 = 9 / 8, adj 7 = 10, then 8 rand()
  (adj 8, 9 = 0x41+%11, 10 = 0x1C+%5, 11 = 0x41+%11 (the divisor register as the index), 0x13 =
  0x5A+%11, 0x17, 0x18 = 0x37+%11, 0x1A = 0x19+%11: Parrot Plush's table); always the pets'
  behaviour hooks: Dogz: +0x3C80..+0x3C94 = 0, Plan "DogPlushToy_plan" (0x70) RegisterPlan ->
  +0x3C70, Goal 0x4E92 RegisterGoal; Catz: +0x3C84 (helper 0x10003460(&+0x3C84, 4)), +0x3C94 /
  +0x3C98 = 0, Plan "catPlushToy_plan" (0x6F) -> +0x3C70, State 0x61FE RegisterState -> +0x3C74,
  Goal 0x4E91 "catPlushToy_behavior" RegisterGoal (the pets' side: tools/toybeh/_plush_pet.py; the
  +0x3C80.. / +0x3C84.. fields are its dl_time / dl_pet / dl_idx); no rand() there.
RunUpdate: ToySprite::RunUpdate; the cooldown set -> count it down, done.  Else every sprite of the
  current area (0x10003110 / 0x10003480: Host::GetHostList with a type-0 Match), last first, whose
  draw rect overlaps this one's (vslot 0x28 both) picks a sound: Dogz by adj 2 alone (4 -> 0; 5 ->
  adj 7 in 0..3 -> 2, 0xE -> 3; 6 -> 5), Catz by EType (adj 0): 0 and GetIsMice (vslot 0x1C) -> 0,
  6 -> adj 2 as the Dogz' 5 / 6.  The first such sprite: bumps < 14 -> bumps + 1; else last =
  the sound, cooldown = the table's, PlaySoundIndex(sound, 0, 100, 0, 0) (vslot 0x2A8),
  PushEventToAllPetz(0xD, this, g_EmptySprite, 0); either way done.  None: bumps = 0; last 0 ->
  PlaySoundIndex(1), last 2 or 3 -> PlaySoundIndex(4); last >= 0 -> last = -1.  No rand().
SetUsed(who): the frame stack empty -> PushGroup(groups[(rand()>>2) % 3]); PlayFoleySound(1, -1).
PlayFoleySound(kind, flavor): kinds 0, 1, 5: percentChance(20) (vslot 0x2BC) and cooldown <= 0 ->
  s = (rand()>>2) % 6, PlaySoundIndex(s), cooldown = the table's, PushEventToAllPetz(0xD); then
  AlpoSprite::PlayFoleySound(kind, flavor).
PatchDownloadedScripts (vslot 0x1F0: 0x10001950 / 0x10001A80, the pets' scripts):
  tools/toybeh/_plush_pet.py.
"""
import spritesearch as SS
from toybeh import _plush_pet as PP
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound, play_sound_index
from scenebeh._engine import cmod, intersects

CHEW = ('ChewA', 'ChewB', 'ChewC')


class Plush(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Chew ctor 0x005728A5
    ADJ2 = ADJ6 = None
    COOLDOWN = ()
    BUMP, CD, LAST = 's3C74', 's3C78', 's3C7C'
    CFG = None               # the pets' side (tools/toybeh/_plush_pet.py)

    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v.update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True})   # Sprite_Chew 0x0057288D..
        v[self.BUMP] = 0
        v[self.CD] = 0
        v[self.LAST] = -1

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012C0 (see the docstring)."""
        if first:
            r = lambda n: cmod(run.rand() >> 2, n)  # noqa: E731
            self.set_adj(t, 2, self.ADJ2)
            self.set_adj(t, 6, self.ADJ6)
            self.set_adj(t, 7, 10)
            self.set_adj(t, 8, r(11) + 0x41)
            self.set_adj(t, 9, r(11) + 0x41)
            self.set_adj(t, 10, r(5) + 0x1C)
            self.set_adj(t, 11, r(11) + 0x41)
            self.set_adj(t, 0x13, r(11) + 0x5A)
            self.set_adj(t, 0x17, r(11) + 0x37)
            self.set_adj(t, 0x18, r(11) + 0x37)
            self.set_adj(t, 0x1A, r(11) + 0x19)
        PP.init_dl(self.CFG, t)
        PP.register(self.CFG, run, t)

    def patch_downloaded_scripts(self, run, t, b, name, load_frames):
        """PatchDownloadedScripts (vslot 0x1F0; Dogz 0x10001950, Catz 0x10001A80)."""
        return PP.patch_downloaded_scripts(self.CFG, run, t, b, name, load_frames)

    def sound_for(self, q):
        """The sound a sprite overlapping the plush picks, or None (the class's switch)."""
        raise NotImplementedError

    @staticmethod
    def adj7_sound(q):
        a = SS.get_adj(q, 7)
        if a < 0:
            return None
        if a <= 3:
            return 2
        return 3 if a == 0xE else None

    def update(self, run, t):
        """Host RunUpdate (see the docstring)."""
        Toy.update(self, run, t)                               # ToySprite::RunUpdate 0x00567DE0
        v = t['vars']
        if v[self.CD] != 0:
            v[self.CD] -= 1
            return
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), 0, run)
        for q in reversed(lst):
            if not intersects(q['rect'], t['rect']):
                continue
            s = self.sound_for(q)
            if s is None:
                continue
            if v[self.BUMP] < 14:
                v[self.BUMP] += 1
                return
            v[self.LAST] = s
            v[self.CD] = self.COOLDOWN[s]
            play_sound_index(run, t, s, False, 100, 0, 0)
            run.event(t, 'petEvent', 0xD)       # PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
            return
        v[self.BUMP] = 0
        last = v[self.LAST]
        if last < 0:
            return
        if last == 0:
            play_sound_index(run, t, 1, False, 100, 0, 0)
        elif 2 <= last <= 3:
            play_sound_index(run, t, 4, False, 100, 0, 0)
        v[self.LAST] = -1

    def set_used(self, run, t, who=None):
        """SetUsed (vslot 0x278)."""
        p = t['player']
        if p is not None and p.empty():
            p.push_group(CHEW[cmod(run.rand() >> 2, 3)])
        self.foley(run, t, 1, -1)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound (vslot 0x2AC)."""
        v = t['vars']
        if 0 <= kind <= 1 or kind == 5:
            if run.percent_chance(20) and v[self.CD] <= 0:
                s = cmod(run.rand() >> 2, 6)
                play_sound_index(run, t, s, False, 100, 0, 0)
                v[self.CD] = self.COOLDOWN[s]
                run.event(t, 'petEvent', 0xD)
        play_foley_sound(run, t, kind, flavor)


class DogzPlush(Plush):
    ADJ2, ADJ6 = 0x27, 9
    COOLDOWN = (65, 20, 35, 45, 15, 45)                   # 0x100044C8
    CFG = PP.DOGZ

    def sound_for(self, q):
        """0x10001705: adj 2 alone."""
        k = SS.get_adj(q, 2)
        if k == 4:
            return 0
        if k == 5:
            return self.adj7_sound(q)
        return 5 if k == 6 else None


class CatzPlush(Plush):
    ADJ2, ADJ6 = 0x26, 8
    COOLDOWN = (50, 30, 35, 35, 20, 20)                   # 0x100054E8
    BUMP, CD, LAST = 's3C78', 's3C7C', 's3C80'
    CFG = PP.CATZ

    def sound_for(self, q):
        """0x10001809: EType 0 and a mouse -> 0; EType 6 -> adj 2 (5, 6)."""
        e = SS.get_adj(q, 0)
        if e == 0:
            return 0 if SS.is_mouse(q) else None
        if e != 6:
            return None
        k = SS.get_adj(q, 2)
        if k == 5:
            return self.adj7_sound(q)
        return 5 if k == 6 else None
