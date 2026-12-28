#!/usr/bin/env python3
"""Session fixtures of the areas inside Petz 4.exe (tools/exeareas.py), for tools/gen_sceneanim_fixtures.py (as
tools/fixtures_cover.py): the Playpen, the Desktop, the screen saver."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_cover as FCO  # noqa: E402
import oberon as OB  # noqa: E402
import fixtures_toys9 as FT9  # noqa: E402

NOW = FCO.NOW
CLIMB = [0x11, 0x63, None]
_CAT = ['Catz/Calico', 'Kitty', 7, 60]
_DOG = ['Dogz/Bulldog', 'Rex', 9, 60]
_BEACH = {0: 6, 2: 1, 6: 3, 7: 9, 8: 40, 9: 70, 10: 20}
_CAR = {0: 6, 2: 1, 6: 3, 7: 9, 8: 40, 9: 40, 10: 28}


def _case(name, frames, pets, area=None, out=(3000, 0), **kw):
    reg = {'First Time Run': 0, 'Pets in Playpen': list(out)}
    if area is not None:
        reg.update(FT9._reg(area, OB._info('Beach Ball', 150, [560, 300, 660, 400], _BEACH),
                            OB._info('Red Toy Car', 151, [300, 500, 400, 560], _CAR)))
        reg['Pets in Playpen'] = list(out)
    reg.update(kw.pop('reg', {}))
    return dict({'name': name, 'seed': 1, 'now': NOW, 'timer': True, 'frames': frames, 'registry': reg,
                 'store': ['cover', {'now': NOW, 'pets': pets}]}, **kw)


# the ball picked up in the middle, thrown to the right and up; the car let go
_THROW = FCO._merge({'70': [['press', 610, 350]], '72': [['move', 620, 345]], '73': [['move', 660, 335]],
                     '74': [['move', 720, 320]], '75': [['move', 790, 300]], '76': [['release', 860, 280]]},
                    {'110': [['press', 350, 530]], '113': [['move', 340, 400]], '116': [['release', 340, 380]]})

FIXTURES = [
    # Go To the Playpen (Ctrl+P): the wallpaper, the case and the pet, toys that bounce off its four walls; the pet climbs
    # a wall; the case dragged; quit there and back
    _case('playpen: toys, a pet on its walls, quit and reload', 480, [_CAT], 'Playpen', keys={'40': [16]}, mouse=_THROW,
          add_goal={'130': CLIMB, '270': CLIMB}, quit_reload={'frame': 440, 'seed': 5, 'now': NOW + 3600},
          expect={'goals': [0x11], 'calls': {'goalssv:plan_climb_wall': 3, 'toyphys:do_2d_physics': 100}}),
    # "Start in Desktop Mode"; another program in front, back; the Family Room
    _case('desktop: started in it, toys, back to a room', 230, [_CAT], 'Fullscreen', mouse=FCO._merge(_THROW, {
        '140': [['activate', False]], '150': [['activate', True]]}), reg={'Start in Fullscreen': 1}, goto={'200': 'Family Room'}),
    # Options > Activate Screen Saver Now: the pet that is out comes along; one pixel is no move; a key ends it
    _case('screen saver: the pet of the Family Room, a key ends it', 700, [_CAT], commands={'60': [20001]},
          mouse={'50': [['move', 500, 400]], '100': [['move', 501, 401]], '670': [['keydown', 65]]},
          expect={'goals': [0x5F], 'calls': {'goalssv:get_new_ss_prop': 1}}),
    # with a wallpaper, from the Playpen; both pets are at home: copies; the mouse ends it, on again, quit in it
    _case('screen saver: copies of two pets, a wallpaper, twice, quit', 640, [_CAT, _DOG], out=(0, 0), keys={'5': [16]},
          reg={'SSV Use Wallpaper': 1, 'Playpen Wallpaper': 'Logo'}, commands={'30': [20001], '420': [20001]},
          mouse={'400': [['move', 700, 300]]}, quit_reload={'frame': 600, 'seed': 5, 'now': NOW + 3600},
          expect={'goals': [0x60], 'calls': {'oberon:make_saver_pet': 3}}),
    # the Playpen's window made small, wide and high, with a pet on its walls; the size kept over a quit; then the Kitchen
    _case('playpen: a window of any size, quit and reload', 560, [_DOG], 'Playpen', keys={'20': [16]}, mouse=_THROW,
          commands={'2': [['desktop', 1600, 900, [1600, 860]]], '60': [['size', 640, 420]], '150': [['size', 1400, 2000]],
                    '330': [['size', 900, 500]]},
          add_goal={'170': CLIMB, '260': CLIMB}, quit_reload={'frame': 440, 'seed': 5, 'now': NOW + 3600}, goto={'520': 'Kitchen'},
          expect={'goals': [0x11], 'calls': {'exeareas:resize_playpen': 3}}),
    # the Desktop the size of the work area, the screen saver that of the screen, and back
    _case('desktop and screen saver of 1600 x 900', 620, [_CAT], 'Fullscreen', goto={'10': 'Fullscreen'}, mouse=FCO._merge(_THROW, {
        '520': [['move', 700, 300]]}), commands={'2': [['desktop', 1600, 900, [1600, 860]]], '180': [20001]}),
]
