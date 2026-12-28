"""Session cases of tools/gen_sceneanim_fixtures.py for the Travel Diary (tools/diary.py, docs/reverse-engineering/notes/diary.md) and
the Web Fun Pack (tools/shellmenu.py do_web_fun_pack, docs/reverse-engineering/notes/funpack.md) and starting the Publisher."""
import diary as D

NOW = 946684800
BOX = {'seed': 1, 'now': NOW, 'reseed': 39, 'timer': True, 'registry': {'First Time Run': 0}, 'adopted': []}


def _a(cid, texts=('', ''), changed=(False, False), left=None):
    return {'id': cid, 'texts': list(texts), 'changed': list(changed), **({} if left is None else {'left': left})}


FIXTURES = [
    # written, a picture chosen, saved; opened again: what is new is not saved (OB-623); the next run of the program has
    # the first save's; there Cancel asks, No; then Add Pair and Next, Cancel, Yes
    {**BOX, 'name': 'diary: written and saved, opened again in the same run, quit and reload, the question of Cancel',
     'frames': 95, 'goto': {'3': 'Family Room', '65': 'Family Room'},
     'commands': {'12': [20034], '30': [20034], '68': [20034], '80': [20034]},
     'answers': {'14': _a(D.CHANGE, ('Hello\r\nDiary', ''), (True, False), True), '15': 'PetzPix\\petz1.bmp',
                 '16': _a(D.ADD_PAIR, ('Hello\r\nDiary', 'caf\u00e9'), (False, True)), '17': _a(D.NEXT, ('Hello\r\nDiary', 'caf\u00e9')),
                 '18': _a(D.INSERT, ('page 3', ''), (True, False), True), '19': _a(D.IDOK, ('', 'the end'), (False, True)),
                 '32': _a(D.PREV), '33': _a(D.IDOK, ('never saved', 'nor this'), (True, True)),
                 '70': _a(D.DELETE_PAIR), '71': _a(D.IDCANCEL), '73': {'id': 7},
                 '82': _a(D.INSERT_PAIR), '83': _a(D.IDHELP), '84': _a(D.IDCANCEL, ('new', ''), (True, False)), '86': {'id': 6}},
     'quit_reload': {'frame': 60, 'seed': 2, 'now': NOW + 86400}},
    {**BOX, 'name': 'fun pack: opened', 'frames': 16, 'goto': {'3': 'Family Room'}, 'commands': {'12': [20047]}, 'fun_pack': True},
    {**BOX, 'name': 'fun pack: not installed, WarnErr 0x3E', 'frames': 18, 'goto': {'3': 'Family Room'}, 'commands': {'12': [20047]},
     'answers': {'14': True}, 'fun_pack': False},
    {**BOX, 'name': 'publisher: opened by the Web menu and the Go To menu', 'frames': 24, 'goto': {'3': 'Family Room'},
     'commands': {'12': [20044], '16': [11022]}, 'publisher': True},
    {**BOX, 'name': 'publisher: not installed, WarnErr 6', 'frames': 18, 'goto': {'3': 'Family Room'}, 'commands': {'12': [20044]},
     'answers': {'14': True}, 'publisher': False},
]
