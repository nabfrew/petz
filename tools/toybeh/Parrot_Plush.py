"""Parrot Plush (Toyz/Parrot Plush.toy, identical on both CDs; mirror: faithful/toybeh/Parrot_Plush.js).

Class derived from Sprite_Chew (ctor 0x005727F0); the DLL ctor (GetSprite 0x10002D00) sets
+0x3C74 = 0, +0x3C78 = 0, +0x3C7C = -1.  Overrides: InitToyExtraCode 0x100012C0, Host RunUpdate
0x10001610, PlayFoleySound 0x100018D0, SetUsed 0x10001830 (a pet playing with it), PatchDownloadedScripts
0x10001970 (the pets' side: tools/toybeh/_plush_pet.py).  Sprite_Chew's ctor sets +0x365C/D/E and
+0x3660 = 1 (0x0057288D..; +0x365C: a basket takes it).

Fields: s3C74 bump count (a sprite touching the parrot; squawks start after 14), s3C78 squawk
cooldown in ticks (from 0x100044C8).
"""
from toybeh import _plush_pet as PP
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound, play_sound_index
import spritesearch as SS
from scenebeh._engine import cmod, intersects

COOLDOWN = (50, 50, 55, 25, 25, 50)              # 0x100044C8, by the squawk sound index
GROUPS = ('DroppedA', 'BlinkLeft', 'BlinkStraight', 'TurnLeft', 'TurnRight', 'TurnRight',
          'LeanLeft', 'DroppedA', 'LeanRight', 'LeanRight', 'SquawkLeft')   # 0x10006144

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Parrot Plush', 'ticks': 300, 'seed': 3}]


class T(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Chew ctor 0x005728A5

    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v.update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True})   # Sprite_Chew 0x0057288D..
        v['s3C74'] = 0
        v['s3C78'] = 0
        v['s3C7C'] = -1

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012C0: when `first` 8 rand() draws; always +0x3C80..+0x3C94 = 0
        (dl_time / dl_pet / dl_idx) and the pet behaviour hooks: Plan 0x73 "parrotPlushToy_plan"
        registered with SBehaviorRegistry::RegisterPlan (-> +0x3C70) and Goal 0x4E97
        "parrotPlushToy_behavior" with RegisterGoal (tools/toybeh/_plush_pet.py); no rand() there."""
        if first:
            r = lambda n: cmod(run.rand() >> 2, n)  # noqa: E731
            self.set_adj(t, 2, 0x47)
            self.set_adj(t, 6, 5)
            self.set_adj(t, 7, 10)
            self.set_adj(t, 8, r(11) + 0x41)
            self.set_adj(t, 9, r(11) + 0x41)
            self.set_adj(t, 10, r(5) + 0x1C)
            self.set_adj(t, 11, r(11) + 0x41)          # the divisor register 0xB as the index
            self.set_adj(t, 0x13, r(11) + 0x5A)
            self.set_adj(t, 0x17, r(11) + 0x37)
            self.set_adj(t, 0x18, r(11) + 0x37)
            self.set_adj(t, 0x1A, r(11) + 0x19)
        PP.init_dl(PP.PARROT, t)
        PP.register(PP.PARROT, run, t)

    def patch_downloaded_scripts(self, run, t, b, name, load_frames):
        """PatchDownloadedScripts 0x10001970 (vslot 0x1F0)."""
        return PP.patch_downloaded_scripts(PP.PARROT, run, t, b, name, load_frames)

    def update(self, run, t):
        """Host RunUpdate 0x10001610: ToySprite::RunUpdate, then (cooldown 0) every area sprite,
        last first, whose draw rect intersects this one: EType (adj 0) 0 -> percentChance(10)
        sets a 'squawk anyway' flag; EType 0 or 6 with adj 2 in 5..6 or 0x3F, or the flag ->
        squawk (bump count < 14: count it instead) and stop.  The list is the current area's
        (0x10003130 = Host::GetHostList with a type-0 Match), this sprite included."""
        Toy.update(self, run, t)                               # ToySprite::RunUpdate 0x00567DE0
        v = t['vars']
        if v['s3C78'] != 0:
            v['s3C78'] -= 1
            return
        anyway = False
        lst = list(run.area)
        for q in reversed(lst):
            if not intersects(q['rect'], t['rect']):         # q.GetDrawRect vs this
                continue
            e = SS.get_adj(q, 0)
            if e == 0:
                if run.percent_chance(10):                    # vslot 0x2BC
                    anyway = True
            elif e != 6:
                continue
            k = SS.get_adj(q, 2)
            if not (5 <= k <= 6 or k == 0x3F or anyway):
                continue
            if v['s3C74'] < 14:
                v['s3C74'] += 1
                return
            s = cmod(run.rand() >> 2, 6)
            v['s3C78'] = COOLDOWN[s]
            t['player'].push_group(GROUPS[cmod(run.rand() >> 2, 11)])
            play_sound_index(run, t, s)
            run.event(t, 'petEvent', 0xD)       # PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
            return

    def set_used(self, run, t, who=None):
        """SetUsed 0x10001830 (vslot 0x278): the frame stack empty (+0x90 <= +0x98) ->
        PushGroup(0x10006144[(rand()>>2) % 11]); then percentChance(40) (vslot 0x2BC) ->
        PlaySoundIndex((rand()>>2) % 6, 0, 100, 0, 0) (no cooldown, no pet event), else
        PlayFoleySound(1, -1) (vslot 0x2AC, this class's)."""
        p = t.get('player')
        if p is not None and p.empty():
            p.push_group(GROUPS[cmod(run.rand() >> 2, 11)])
        if run.percent_chance(40):
            play_sound_index(run, t, cmod(run.rand() >> 2, 6), False, 100, 0, 0)
        else:
            self.foley(run, t, 1, -1)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100018D0: kinds 0, 1, 5: if percentChance(20) and the cooldown is
        <= 0: own sound s = rand()%6, cooldown = 0x100044C8[s], PushEventToAllPetz(0xD).  Then
        always AlpoSprite::PlayFoleySound(kind, flavor)."""
        v = t['vars']
        if 0 <= kind <= 1 or kind == 5:
            if run.percent_chance(20) and v['s3C78'] <= 0:
                s = cmod(run.rand() >> 2, 6)
                play_sound_index(run, t, s)
                v['s3C78'] = COOLDOWN[s]
                run.event(t, 'petEvent', 0xD)
        play_foley_sound(run, t, kind, flavor)
