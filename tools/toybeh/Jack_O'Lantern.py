"""Jack O'Lantern (Toyz/Jack O'Lantern.toy, Sprite_Jack_X1, base Jack_X1; the Toy Closet's): mirror
faithful/toybeh/Jack_O'Lantern.js.

The DLL's own ToySprite subclass (main vtable 0x100044F0, Host vtable 0x100044BC):
  ctor 0x10001120: ToySprite::ToySprite; +0x365C / D / E, +0x3660 = 1; the frame of its last spoken
    foley +0x3C70 = 0, the scream flag +0x3C74 = 0 (an unused XDLink at +0x3C78).
  InitToyExtraCode 0x100012E0 (`first`): adj 2 = 1, 6 = 8, 7 = 0x1B, then 10 rand() (ADJ).
  Host RunUpdate 0x10001450; PlayFoleySound 0x100016F0; its own vslot 0x2F0 MakePetzReact
    0x10001890.

It speaks when grabbed / dropped (PlayFoleySound 0 / 1), answers itself 14 and 28 frames after a
drop's or a passing pet's line, and every 420 frames may talk to the pets within 200 pixels; each line makes the
pets react: a brave pet (trait 3 >= 75) is delighted or tries to bury it, the others play, stare or are
scared away.
"""
import petbrain  # noqa: F401  (first: petbrain loads goalfilters / goalexec)
import goalmanager as GM
import petsensors as PS
import spritesearch as SS
from scenebeh._engine import cmod
from toybeh._foley import play_foley_sound, play_sound_index
from toybeh._grab import GrabToy, get_grabbing
from toybeh.White_Pillow import init_adj

ADJ = [(2, 1), (6, 8), (7, 0x1B), (8, 40, 11), (9, 40, 11), (10, 30, 11), (11, 45, 11), (0x13, 55, 11),
       (0x17, 10, 11), (0x19, 90, 11), (0x1A, 25, 11), (0x1B, 15, 11), (0x23, 50, 11)]


def pick_from2(run, a, b):
    """PickFrom2 0x0046BF20."""
    return b if cmod(run.rand() >> 2, 2) else a


def pets_here(run):
    """RealGetAlpoList 0x10002590: Host::GetHostList(the current area, PetzMatch, flags 0)."""
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.PetzMatch(SS.M_ALL), 0, run)
    return lst


class T(GrabToy):
    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True,
                          's3C70': 0, 's3C74': False})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012E0."""
        if first:
            init_adj(self, run, t, ADJ)

    def line(self, run, t, n):
        """One of its lines: PlaySoundIndex(crand(n) [draw], 0, 100, PickFrom2(-90, 90) [draw], 0)."""
        i = cmod(run.rand() >> 2, n)
        play_sound_index(run, t, i, False, 100, pick_from2(run, -90, 90), 0)

    def update(self, run, t):
        """Host RunUpdate 0x10001450: AlpoSprite::RunUpdate; the stack empty -> PushGroup(grabbed ?
        "GrabbedA" : "RestingA"); frame (g_ShlGlobals+0x360) == +0x3C70 + 14: percentChance(50) ->
        line(9); == +0x3C70 + 28: percentChance(50) -> line(10); every 420th frame, percentChance(50):
        each pet of the area nearer than 200 (GetDistanceToSprite1, pet vslot 0x318) ->
        PlayFoleySound(1, -1).  UpdateFilmstripAndRect."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if t['player'].empty():
            t['player'].push_group('GrabbedA' if get_grabbing(t) is not None else 'RestingA')
        if run.tick == v['s3C70'] + 0xE and run.percent_chance(50):
            self.line(run, t, 9)
        if run.tick == v['s3C70'] + 0x1C and run.percent_chance(50):
            self.line(run, t, 10)
        if run.tick % 0x1A4 == 0 and run.percent_chance(50):
            for q in pets_here(run):
                b = PS.brain_of(q)
                if b is not None and b.get_distance_to_sprite1(t) < 200:
                    self.foley(run, t, 1, -1)                  # vslot 0x2AC
        run.update_filmstrip_and_rect(t)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100016F0 (vslot 0x2AC).  Kind 1: more than 70 frames after the last one
        and percentChance(50): +0x3C70 = the frame, +0x3C74 = percentChance(10); set ->
        PlaySoundIndex(10 + crand(2), 0, 100, 0, 0) (the terror sounds), else idx = crand(9), pan =
        PickFrom2(-90, 90), volume rand2(100, 100) (no draw); MakePetzReact.  Kind 0:
        percentChance(25) -> line(9), +0x3C74 = 0, MakePetzReact.  Then AlpoSprite::PlayFoleySound."""
        v = t['vars']
        if kind == 1:
            if run.tick > v['s3C70'] + 0x46 and run.percent_chance(50):
                v['s3C70'] = run.tick
                v['s3C74'] = run.percent_chance(10)
                if v['s3C74']:
                    play_sound_index(run, t, cmod(run.rand() >> 2, 2) + 10, False, 100, 0, 0)
                else:
                    self.line(run, t, 9)
                self.make_petz_react(run, t)
        elif kind == 0:
            if run.percent_chance(25):
                self.line(run, t, 9)
                v['s3C74'] = False
                self.make_petz_react(run, t)
        play_foley_sound(run, t, kind, flavor)

    def make_petz_react(self, run, t):
        """MakePetzReact 0x10001890 (vslot 0x2F0): every pet of the area (GetIsPetz) with +0x3E10
        clear, goal processing on (GM +0x20), its active goal's priority < 99, not a newborn (vslot
        0x45C) and carrying no dependent (+0x4904 == -1):
          trait 3 (GetTraitValue2, vslot 0x418) >= 75 and percentChance(MapTraitToRange(3, 0, 50)
            (vslot 0x414)) [draw] -> 9;
          else +0x3C74 -> 0x5D; else percentChance(MapTraitToRange(3, 50, 90)) [draw] ->
            PickFrom4(0x6B, 0x1D, 0x30, 0x30) [draw]; else 0x5D.
        Then (0x10002110 / 0x10002128), sprites (this, g_EmptySprite):
          9: AddEmotion(EmotionToken(4, 100, this, this)); percentChance(25) [draw] and a dog (vslot
            0x18) -> AddGoal(9 BurySprite, 0x62, -1, -1, -1);
          0x1D: AddGoal(0x1D, 0x62, 0x96, 1, 0);  0x30 / 0x6B: AddGoal(it, 0x62, -1, -1, -1);
          0x5D: AddGoal(0x5D, 0x64, +0x3C74 ? 0x1D9 : 0x1FE, 0, -1), DetachSprites(-1, 0x29A) (vslot
            0x3A4), AddEmotion(EmotionToken(6, +0x3C74 ? 0x64 : 0x63, this, this))."""
        v = t['vars']
        for q in pets_here(run):
            b = PS.brain_of(q)
            if (b is None or b.f3E10 or not b.gm.processing or b.gm.active_goal_token().priority >= 0x63
                    or b.get_is_newborn() or b.f4904 != -1):
                continue
            k = None
            if b.get_trait_value2(b.sprite, 3) >= 0x4B and run.percent_chance(b.map_trait_to_range(3, 0, 0x32)):
                k = 9
            elif v['s3C74']:
                k = 0x5D
            elif run.percent_chance(b.map_trait_to_range(3, 0x32, 0x5A)):
                k = (0x6B, 0x1D, 0x30, 0x30)[cmod(run.rand() >> 2, 4)]
            else:
                k = 0x5D

            def add(gid, prio, a=-1, b2=-1, c=-1):
                b.gm.add_goal(GM.GoalToken(gid, prio, t, GM.EMPTY_SPRITE, a, b2, c))

            if k == 9:
                b.emotions.add_emotion(PS.EmotionToken(4, t, t, 0, 100))
                if run.percent_chance(25) and b.get_adj_value(1) == 1:
                    add(9, 0x62)
            elif k == 0x1D:
                add(0x1D, 0x62, 0x96, 1, 0)
            elif k == 0x5D:
                add(0x5D, 0x64, 0x1D9 if v['s3C74'] else 0x1FE, 0, -1)
                b.detach_sprites(-1, 0x29A)
                b.emotions.add_emotion(PS.EmotionToken(6, t, t, 0, 0x64 if v['s3C74'] else 0x63))
            else:
                add(k, 0x62)
