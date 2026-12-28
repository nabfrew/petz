"""Love Potion Bottle (Toyz/Love Potion Bottle.toy, byte-identical on both CDs; a closet toy):
mirror faithful/toybeh/Love_Potion_Bottle.js.

A spray bottle (tools/toybeh/_sprite_spra.py) whose mist has its own RunUpdate: LoadInfo 0 the
bottle `Spra_L1` (vtable 0x100038B4: Sprite_Spra's but InitToyExtraCode, PlayFoleySound,
GetNew), 1 its mist `Mist_L1` (vtable 0x1000355C, Host RunUpdate 0x100012F0).

The bottle:
  InitToyExtraCode 0x10001A30 (`first`): adj 2 = 0x1B, 6 = 7, 8 = 40, 9 = 40, 10 = 28+r%5, 0xF =
    20, 0x1A = 20, 0x20 = 20, 0xE = 10+r%11, 0x11 = 65+r%35 (the pets' EventAphrodisiac level,
    tools/goalevent.py) -> 3 rand().
  GetNew (vslot 0x2F0) 0x10001D50: DLLNew(2, "\\Resource\\Toyz\\Love Potion Bottle.toy", 1).
  PlayFoleySound 0x10001B10: kind 1 -> PlaySurfaceContactSound (vslot 0x2B0), then
    PlaySoundIndex((rand()>>2) % 2, 0, 100, 0, 0); else AlpoSprite::PlayFoleySound.
The mist:
  InitToyResources 0x10001120: "\\Art\\NewDownloads\\Toyz\\Spra_L1\\Mist_L1.flm" (+0x1A = 0).
  InitToyExtraCode 0x100011D0: `first` -> adj 2 = 0x1C, 4 = 100, 6 = 7, 7 = 0x17, 8 = 75+r%11,
    9 = 5+r%11, 0xF = 45+r%11, 0x20 = 55+r%11, 0xE = 90+r%11, 0x11 = 65+r%35 -> 6 rand(); always
    +0x3C78 = -0x28, +0x3C7C = -0x14.
  RunUpdate 0x100012F0: a copy of Sprite_Mist::RunUpdate 0x00580280 (_sprite_spra.py hit) with,
    after a pet's PushEvent(0xE, the bottle, who) (0x100015A6):
      q's GetOtherPetSprites(&list, -1) (vslot 0x424); for each other pet o, in order:
        the mist's percentChance(40) (vslot 0x2BC) [draw], else the next;
        q's Personality (vslot 0x2F0) DoIKnowOfSprite(o) 0x004CD690 false ->
          q's SetFreshPetAffinity(o) (vslot 0x750) [its rand2 draw];
        q's Personality GetAffinity(o +0x39B8, &d) 0x004CDE30 false -> SetFreshPetAffinity(o);
        the mist's percentChance(35) [draw] -> q's ModifyCourtshipStage(o, 1) (vslot 0x580).
    and its plant test without the exe's `q adj 7 != 4` (0x100018E5: adj 2 == 5 goes straight to
    the mist's adj 7 == 0x17 test; with this mist's 0x17 the result is the same: only adj 7 == 6
    plants change).
rand() at creation: bottle 3 (first) + the mist GetNew makes 6 (first) = 9.
"""
from toybeh._sprite_spra import SpriteSpra, SpriteMist
from toybeh._foley import play_foley_sound, play_sound_index
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Family_Room', 'name': 'Love Potion sprayed', 'ticks': 60, 'seed': 3,
             'place': [['Love Potion Bottle', [600, 420]]],
             'mouse': {'10': [['press', 600, 400]], '12': [['move', 500, 380]], '14': [['move', 420, 400]],
                       '16': [['release', 420, 400]]}}]

BOTTLE_ADJ = [(2, 27), (6, 7), (8, 40), (9, 40), (10, 28, 5), (15, 20), (26, 20), (32, 20), (14, 10, 11),
              (17, 65, 35)]
MIST_ADJ = [(2, 28), (4, 100), (6, 7), (7, 23), (8, 75, 11), (9, 5, 11), (15, 45, 11), (32, 55, 11),
            (14, 90, 11), (17, 65, 35)]


class T(SpriteSpra):
    ADJ = BOTTLE_ADJ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001A30."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001B10."""
        if kind == 1:
            self.surface_contact_sound(run, t)
            play_sound_index(run, t, (run.rand() >> 2) % 2, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)


class Mist(SpriteMist):
    """Sprite_Mist_L1 (LoadInfo 1)."""

    BASE = 'MIST_L1'
    ADJ = MIST_ADJ
    OFF = (-0x28, -0x14)
    ADJ7_4_TEST = False

    def pet_hit(self, run, t, q, br):
        """0x100015AC..0x1000176F."""
        for o in br.get_other_pet_sprites(-1):
            if not run.percent_chance(0x28):
                continue
            if not br.do_i_know_of_sprite(o):
                br.set_fresh_pet_affinity(o)
            ok, _d = br.get_affinity(o)
            if not ok:
                br.set_fresh_pet_affinity(o)
            if run.percent_chance(0x23):
                br.modify_courtship_stage(o, 1)


CLASSES = {1: Mist}
