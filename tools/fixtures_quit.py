#!/usr/bin/env python3
"""Session cases of tools/gen_sceneanim_fixtures.py for the way out (Oberon::KillOberon 0x00549AF0) and the
start after it (docs/reverse-engineering/notes/quit.md).  `quit_reload` may have `crash`: the session ends there without PetzApp::Cleanup."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_basket as FBK  # noqa: E402
import fixtures_toys9 as FT9  # noqa: E402
import oberon as OB  # noqa: E402

NOW = 946684800
_PET = {'store': ['toys9_two', {'now': NOW}], 'registry': {'First Time Run': 0, 'Pets in Playpen': [3001, 0]}}
_BASKET = {0: 6, 2: 2, 6: 9, 7: 12, 8: 100, 9: 40, 10: 30, 19: 20, 21: 50, 22: 0, 26: 20}
_BALL = {0: 6, 2: 1, 6: 2, 7: 10, 8: 40, 9: 40, 21: 50, 22: 0}
_IN = {'store': _PET['store']}         # the two pets, both in the case


def _click(f, x, y):
    return {str(f): [['press', x, y]], str(f + 1): [['release', x, y]]}


def _case(name, area, frames, quit_at, **kw):
    kw = dict({'registry': {'First Time Run': 0}, 'adopted': []}, **kw)
    qr = dict({'frame': quit_at, 'seed': 5, 'now': NOW + 3600}, **kw.pop('qr', {}))
    return dict({'name': 'quit: ' + name, 'seed': 1, 'now': NOW, 'reseed': 39, 'timer': True, 'frames': frames,
                 'goto': dict({'5': area} if area else {}, **kw.pop('goto', {})), 'quit_reload': qr}, **kw)


FIXTURES = [
    # the Kitchen with a pet out, a window opened, a toy pulled off the shelf: the next session starts there and
    # the pet comes out of the case
    _case('in the Kitchen with a pet out, started again there', 'Kitchen', 130, 80, **_PET,
          mouse=FBK._merge(_click(20, 440, 60), OB._drag(30, (163, 480), (500, 600)))),
    # Wild West (its poster, trough and western toy), then straight on
    _case('in Wild West, started again there', 'Wild West', 100, 50, **_IN, mouse=_click(15, 96, 450)),
    # Beach: the crab and the shells are gone at the last exit, not in the list
    _case('on the Beach, started again there', 'Beach', 100, 50, **_IN, seed=3),
    # the wagon shelves deleted by the last KillTempAlpo with +0x2D set: their toys' own destructors run
    _case('in the Gypsy Circus, started again there', 'Gypsy Circus', 100, 50, **_IN,
          mouse={'10': [['press', 870, 160]], '14': [['move', 700, 300]], '18': [['move', 600, 420]], '22': [['release', 600, 420]]}),
    # the Adoption Center: the case stays in the Crib at the next start until another area is entered; quit
    # with two pets adopted, so nothing sends the session back there
    _case('in the Adoption Center with pets adopted, started again there', 'Adoption Center', 120, 40, **_PET, goto={'80': 'Family Room'}),
    # the Toy Closet
    _case('in the Toy Closet, started again there', 'Toy Closet', 90, 40, **_IN),
    # a Yarn Ball in the Wicker Basket from the last session, a second one dropped into it: both are in the basket's
    # own list, "Host Wicker Basket 150's AlpoInfo", at the quit
    _case('two balls in the Wicker Basket, kept', None, 110, 60, store=_PET['store'], reseed=39,
          registry=dict(FT9._reg('Family Room', OB._info('Wicker Basket', 150, [519, 554, 671, 698], _BASKET),
                                 OB._info('Yarn Ball', 151, [300, 640, 340, 680], _BALL)),
                        **{'Pets in Playpen': [0, 0], "Host Wicker Basket 150's OnceOnly": 2,
                           "Host Wicker Basket 150's ListSize": 1,
                           "Host Wicker Basket 150's AlpoInfo": [OB._info('Yarn Ball', 152, [560, 600, 600, 640], _BALL)]}),
          mouse=OB._drag(12, (320, 660), (595, 615))),
    # a pet has had a food bowl in its mouth since frame 226: the last ExitArea's ResetPet drops it, so it is in the list
    _case("a food bowl in a pet's mouth, kept", 'Kitchen', 280, 250, **_PET, knows_toys=True),
    # the program ended by an error in a transition scene (Cleanup runs then too; the page: `pagehide`): "Oberon's
    # Area" is that scene, the next start goes through it again
    _case('in Wild WestTrn by an error, started again there', None, 130, 40, **_PET, goto={'20': 'Wild WestTrn'}),
    # WM_CLOSE in a transition scene is refused (0x00472D90); the quit after the arrival is not
    _case('refused in Wild WestTrn, done in Wild West', None, 160, 110, **_PET, goto={'20': 'Wild WestTrn'},
          commands={'10': [], '25': [['wm_close']], '60': [['wm_close']]}),
    # the first session dies: every host's OnceOnly key is there and no list, so the rooms and the shelf are
    # empty from then on [ORIG-BUG OB-300]
    _case('a first session dies, the hosts stay empty', 'Kitchen', 90, 40, **_IN, qr={'crash': True}),
]
