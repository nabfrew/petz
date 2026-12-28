"""Session cases of tools/gen_sceneanim_fixtures.py for tools/petimport.py (docs/reverse-engineering/notes/menus.md): Petz > Copy, the
imports, the watch on the "\\Adopted Petz\\" folder and DIALOG 167.  `disk`: {path: [store builder, file]} the
player's own files (made up here from the builders of fixtures_born.STORES, or DISK); `drop`: {frame: {file name:
a path of `disk`, or None}} files put into "\\Adopted Petz\\" by hand, or taken out of it."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_born as FB  # noqa: E402
import fixtures_petdialogs as FPD  # noqa: E402

NOW = FB.NOW
_REG = {'First Time Run': 0}
OK = {'id': 1, 'off': False}


def _flags(data, flags):
    """The .pet with LoadInfo+0x314 |= flags, sealed again (MADE UP: only a Petz II file gets them)."""
    import petfile as PF
    pet = PF.read_pet(data)
    pet['loadinfo']['flags'] |= flags
    return PF.write_pet(PF.seal(pet))


def unsexed_store(now):
    """family_tree_store with 0xC00 on every file."""
    return {k: _flags(v, 0xC00) for k, v in FPD.family_tree_store(now).items()}


def family_file(now):
    """A mother and child to put into the folder: the child's breed is another (made up)."""
    import petfile as PF
    st = FB.family_store(now, name='Dam', baby='Kid', seed=9)
    (name, data), = st.items()
    pet = PF.read_pet(data)
    pet['petzinfo']['dependent_pet']['ancestry']['breed'] = b'Siamese'
    pet['loadinfo']['session_id'] = 3700
    return {name: PF.write_pet(PF.seal(pet))}


def broken(now):
    """A pet with an id of its own, one with a bad checksum, one of a breed that is not there, no pet at all."""
    import petfile as PF
    d = FPD.guid_store(now)['Old.pet']
    s = PF.read_pet(d)
    s['loadinfo']['session_id'] = 3800
    li = PF.read_pet(d)
    li['loadinfo']['breed'] = b'Unicorn'.ljust(256, b'\0')
    return {'bad.pet': d[:-1] + bytes([d[-1] ^ 1]) if len(d) < 0x400 else d[:0x400] + bytes([d[0x400] ^ 1]) + d[0x401:],
            'stranger.pet': PF.write_pet(PF.seal(s)), 'unicorn.pet': PF.write_pet(PF.seal(li)), 'text.pet': b'no pet' * 200}


def old_files(now):
    """MADE UP files of the older games (tools/oldpets.py, docs/reverse-engineering/oldpets.md; none was at hand)."""
    import oldpets as OP
    look = '[256 Eyelid Color]\r\n%d\r\n[256 Ball Color]\r\n' + ''.join('%d ball\r\n' % (20 + i) for i in range(0x43))
    v2 = OP.make_v2('Rex', 'Mutt', True, bio=(70, 60, 40, 0, 0, 0, 10, 0, 30), fields={'f4c': 77})
    return {'rex': v2, 'rex_male': OP.make_v2('Rex', 'Mutt', True, flags=0x401), 'minka': OP.make_v2('Minka', 'Kattunkatze', False, sid=3100),
            'unicorn': OP.make_v2('Uni', 'Unicorn', True), 'spoilt': v2[:0x400] + bytes([v2[0x400] ^ 1]) + v2[0x401:],
            'dogz.ini': b'[Dogz]\r\nPet Name=Old: Boy\r\nage=3\r\nYour Pet=C:\\DOGZ\\Bulldog.lnz\r\n', 'none.ini': b'[Dogz]\r\nage=3\r\n',
            'saved.lnz': (look % 40).encode(), 'exe': b'',
            'cat': b'[Catz]\r\npetName=Bella\r\nAge1=2\r\nCat1=C:\\CATZ\\Apersian.lnz\r\nsaved Cat 256 color=' + b' '.join(b'%d' % (30 + i) for i in range(0x43)) + b'\r\n'}


def old_store(now):
    """The family tree, with a Petz II dog of a known sex, one to ask about and one of a breed that is not there."""
    f = old_files(now)
    return {**FPD.family_tree_store(now), 'Rex.pet': f['rex_male'], 'Minka.pet': f['minka'], 'Uni.pet': f['unicorn'], 'Bad.pet': f['spoilt']}


FB.STORES['menus_old'] = old_files
FB.STORES['menus_old_store'] = old_store
FB.STORES['menus_unsexed'] = unsexed_store
FB.STORES['menus_family'] = family_file
FB.STORES['menus_broken'] = broken


def disk(c):
    """{path: bytes} of a case."""
    made = {}
    out = {}
    for path, (kind, name) in c['disk'].items():
        if kind not in made:
            made[kind] = FB.STORES[kind](NOW)
        out[path] = made[kind][name]
    return out


# ----------------------------------------------------------------------------- custom scenes
# MADE UP: no scene of the Playscene Editor was shipped.  These are written from what Editor.env's reader accepts
# (tools/userscene.py write_scene), with pictures drawn here; made_up_lab has the traits of five real 4.2 scenes.
COLOURS = [(255, 0, 255), (40, 140, 60), (90, 180, 240), (200, 60, 40), (240, 220, 60), (255, 255, 255), (0, 0, 0),
           (120, 80, 40)]


def bmp(w, h, px):
    """An 8-bit BMP of COLOURS[px(x, y)]."""
    import struct
    pal = b''.join(bytes((b, g, r, 0)) for r, g, b in COLOURS).ljust(1024, b'\0')
    pitch = (w + 3) & ~3
    rows = b''.join(bytes(px(x, y) for x in range(w)).ljust(pitch, b'\0') for y in range(h - 1, -1, -1))
    return (struct.pack('<2sIHHI', b'BM', 54 + 1024 + len(rows), 0, 0, 54 + 1024)
            + struct.pack('<iiiHHIIiiII', 40, w, h, 1, 8, 0, len(rows), 0, 0, 256, 0) + pal + rows)


def blob(w, h, c):
    """A disc of colour c on colour 0."""
    return bmp(w, h, lambda x, y: c if (2 * x - w) ** 2 * h * h + (2 * y - h) ** 2 * w * w < w * w * h * h else 0)


def box(l, t, r, b):
    return [(l, t), (r, t), (r, b), (l, b), (l, t)]


def _wav(n):
    import struct
    d = bytes(128 + (40 if i // 8 % 2 else -40) for i in range(n))
    return struct.pack('<4sI4s4sIHHIIHH4sI', b'RIFF', 36 + n, b'WAVE', b'fmt ', 16, 1, 1, 8000, 8000, 1, 8, b'data', n) + d


def made_up_scene():
    import userscene as US
    plain = {'foot': 0, 'hole': 0, 'bounce': 50, 'sounds': []}
    return US.write_scene({
        'header': {'s0': 'Made up', 'id': 7}, 'background': 'meadow.bmp', 'surface': plain, 'layout': 1,
        'picture': bmp(100, 70, lambda x, y: 1 if y > 40 else 2 if (x + y) % 9 else 5),
        'horizon': {'pts': [(0, 400), (500, 360), (1024, 420)]},
        'ledges': [{'pts': box(600, 500, 760, 520)}, {'pts': box(300, 450, 380, 460)}],
        'holes': [{'pts': box(180, 580, 240, 640)}, {'pts': box(900, 600, 950, 640)}],
        'below': [dict(plain, hole=2, bounce=95, pts=box(400, 560, 700, 740)),
                  dict(plain, hole=1, bounce=0, sounds=['step.wav'], pts=box(0, 500, 1023, 767))],
        'above': [{'kind': [1, 2], 'pts': box(0, 0, 200, 200)}],
        'interactions': [
            {'pts': box(100, 100, 200, 200), 'colour': -2, 'sounds': ['ping.wav', 'gone.wav'], 'kind': 0,
             'bmp': {'rect': [110, 110, 150, 150], 'speed': 80, 'names': ['a'],
                     'frames': [blob(40, 40, 3), blob(60, 50, 4), blob(80, 60, 7)]}},
            {'pts': box(700, 100, 800, 200), 'colour': 0xFFFF00FF - (1 << 32), 'sounds': [], 'kind': 1,
             'bmp': {'rect': [720, 120, 760, 160], 'speed': 100, 'names': ['b', 'c'],
                     'frames': [blob(40, 40, 6), blob(50, 50, 3)]}},
            {'pts': box(300, 100, 400, 200)[:4], 'colour': -1, 'sounds': ['ping.wav'], 'kind': 2,
             'bmp': {'rect': [310, 110, 350, 150], 'speed': 90, 'names': ['d'],
                     'frames': [blob(40, 40, 2), blob(40, 40, 4)]}},
            {'pts': box(130, 130, 160, 160), 'colour': 4, 'sounds': ['ping.wav'], 'kind': 0}],
        'paths': [
            {'pts': [(0, 300), (500, 200), (1024, 300)], 'speed': 99, 'interval': 0, 'mode': 2, 'names': [], 'anim': 90,
             'pingpong': 1, 'colour': -2, 'frames': [blob(30, 20, 3), blob(30, 30, 4), blob(30, 40, 6)]},
            {'pts': box(480, 300, 560, 380), 'speed': 60, 'interval': 0, 'mode': 3, 'names': [], 'anim': 95,
             'pingpong': 0, 'colour': -1, 'frames': [blob(16, 16, 7), blob(20, 20, 6)]},
            {'pts': [(850, 300), (950, 380)], 'speed': 80, 'interval': 5, 'mode': 1, 'names': [], 'anim': 50,
             'pingpong': 0, 'colour': -2, 'frames': [blob(24, 24, 4)]},
            {'pts': [(10, 10), (20, 20)], 'speed': 80, 'interval': 50, 'mode': 0, 'names': ['none.bmp'], 'anim': 50,
             'pingpong': 0, 'colour': -2, 'frames': []}],
        'timed': [['ping.wav', 'gone.wav'], ['ping.wav'], [], ['gone.wav']], 'rates': [0, 5, 62, 85],
        'sounds': {US.SOUND_DIR + 'ping.wav': _wav(400)}})


def made_up_room():
    """No outlines but the horizon, a picture of another shape scaled into the window."""
    import userscene as US
    return US.write_scene({
        'header': {'id': 8}, 'background': 'room.bmp', 'surface': {'foot': 1, 'hole': 3, 'bounce': 50}, 'layout': 0,
        'picture': bmp(60, 60, lambda x, y: 7 if y > 40 else 4 if x // 6 % 2 else 5),
        'horizon': {'pts': [(200, 500), (900, 520)]}, 'ledges': [], 'holes': [], 'below': [], 'interactions': [],
        'paths': [], 'timed': [[], [], [], []], 'rates': [15, 42, 62, 85]})


def made_up_lab():
    """As the scenes players made with 4.2: its number, a preview, zeros after "done" up to a round size, ledges of
    no height, drawn upwards and past the right edge, a horizon short of both edges, a full colour table of its own."""
    import struct
    import userscene as US
    b = bytearray(bmp(64, 48, lambda x, y: (x * 4 + y) % 256))
    b[54:54 + 1024] = b''.join(bytes((i, 255 - i, i * 7 % 256, 0)) for i in range(256))
    struct.pack_into('<I', b, 50, 256)
    d = US.write_scene({
        'version': 0x44000004,
        'header': {'preview': blob(32, 32, 3), 's0': 'Made up', 'sC': 'A room for tests.', 's8': 'Lab', 's10': 'C:\\lab.bmp',
                   'id': 1},
        'background': 'C:\\lab.bmp', 'surface': {'foot': 1, 'hole': 1, 'b8': 1, 'b9': 1, 'bounce': 50}, 'layout': 0,
        'picture': bytes(b), 'horizon': {'pts': [(3, 475), (112, 468), (571, 456), (1010, 460)]},
        'ledges': [{'pts': box(235, 174, 472, 174)}, {'pts': [(172, 403), (1065, 403), (1065, 374), (172, 374), (172, 403)]}],
        'holes': [{'pts': box(206, 457, 234, 528)}, {'pts': box(487, 458, 510, 498), 'flag': 1}], 'below': [],
        'above': [{'kind': [1, 1], 'pts': box(300, 400, 420, 480)}], 'interactions': [], 'paths': [],
        'timed': [[], [], ['ping.wav'], []], 'rates': [15, 42, 0, 85], 'sounds': {US.SOUND_DIR + 'ping.wav': _wav(400)}})
    return d.ljust(50000, b'\0')


def other_version():
    """The room with a number that neither 4.00 nor 4.2 has: refused."""
    return (0x44000005).to_bytes(4, 'little') + made_up_room()[4:]


SCENES = {'meadow': made_up_scene, 'room': made_up_room, 'lab': made_up_lab, 'other': other_version}


def ages_store(now):
    import fixtures_petdialogs as FP
    out = {}
    for k, (module, name, age) in enumerate((('Dogz/Pig', 'Ham', 20), ('Catz/Bunny', 'Hop', 3), ('Catz/Calico', 'Kat', 20))):
        dl, b = FP._pet(now, module, name, 60 + k, k == 0, days=1)
        b.bio[8].val = age
        out[name + '.pet'] = FP._file(dl, 3000 + k, name, b)
    return out


FB.STORES['menus_ages'] = ages_store
FIXTURES = [
    # 0 Bella, 1 Minou, 2 Tom.  Out to a file; onto herself (0xD); into the folder: No, then Yes with the box shut
    # off; into it over Tom's file without a word (OB-290): two Toms, one file, one pet after the restart
    {'name': 'menus: Copy to a file, onto itself, into the folder and over another pet, quit and reload',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 70, 'store': ['petdlg_tree', {'now': NOW}], 'registry': _REG,
     'disk': {},
     'commands': {'5': [25000], '10': [25000], '15': [25001], '20': [25001], '25': [25000], '30': [25099],
                  '32': [25000]},
     'answers': {'7': 'Bella away.pet', '8': True, '12': 'adopted petz\\BELLA', '13': True,
                 '17': 'Adopted Petz\\Twin.pet', '18': {'id': 7, 'off': False},
                 '22': 'Adopted Petz\\Twin.pet', '23': {'id': 6, 'off': True},
                 '27': 'Adopted Petz\\Tom.pet', '34': None},
     'quit_reload': {'frame': 45, 'seed': 2, 'now': NOW + 3600}},
    # no user name yet (DIALOG 189: spaces only, then a name).  Petz 3, Auto Search: two good files (one's name is
    # taken: Bella1), a bad checksum and no pet are passed over
    {'name': 'menus: Import Petz 3 by Auto Search, quit and reload',
     'seed': 3, 'now': NOW, 'timer': True, 'frames': 60, 'store': ['petdlg_tree', {'now': NOW}], 'registry': _REG,
     'disk': {'C:\\Petz 3\\Adopted Petz\\Ada.pet': ['petdlg_guid', 'Ada.pet'],
              'C:\\Petz 3\\Adopted Petz\\Bella.pet': ['menus_broken', 'stranger.pet'],
              'C:\\Petz 3\\bad.pet': ['menus_broken', 'bad.pet'], 'D:\\text.pet': ['menus_broken', 'text.pet']},
     'commands': {'5': [20039]},
     'answers': {'7': '   ', '9': True, '11': 'Ann', '13': {'id': 1, 'local': True}, '15': True, '17': True},
     'quit_reload': {'frame': 40, 'seed': 4, 'now': NOW + 3600}},
    # Manual Search: the three refusals; Auto Search with nothing there: 7110, Yes; the confirmation refused;
    # Bella out: "Put Petz Away"
    {'name': 'menus: Import Petz 3 refused in every way',
     'seed': 5, 'now': NOW, 'timer': True, 'frames': 70, 'store': ['petdlg_tree', {'now': NOW}],
     'registry': dict(_REG, **{'Last User Name Entered': 'Ann'}),
     'disk': {'C:\\bad.pe_': ['menus_broken', 'bad.pet'], 'C:\\unicorn.pe_': ['menus_broken', 'unicorn.pet'],
              'C:\\text.pe_': ['menus_broken', 'text.pet'], 'C:\\Ada.pe_': ['petdlg_guid', 'Ada.pet']},
     'commands': {'5': [20039], '12': [20039], '19': [20039], '26': [20039], '40': [3002], '50': [20038]},
     'answers': {'7': {'id': 1137, 'local': True}, '8': 'C:\\bad.pe_', '9': {'id': 1, 'off': False},
                 '14': {'id': 1137, 'local': True}, '15': 'C:\\unicorn.pe_', '16': None,
                 '21': {'id': 1, 'local': False}, '22': {'id': 6, 'off': False}, '23': 'C:\\text.pe_', '24': None,
                 '28': {'id': 1137, 'local': True}, '30': 'C:\\Ada.pe_', '32': None, '55': None}},
    # by hand: a mother with her child (OB-291: the child of the wrong breed), a stranger called Bella (Bella2), a bad
    # file (WarnErr 9 in both passes' first), Tom's file deleted (it comes back)
    {'name': 'menus: files put into the Adopted Petz folder by hand, quit and reload',
     'seed': 6, 'now': NOW, 'timer': True, 'frames': 60, 'store': ['petdlg_tree', {'now': NOW}], 'registry': _REG,
     'disk': {'a': ['menus_family', 'Dam.pet'], 'b': ['menus_broken', 'stranger.pet'], 'c': ['menus_broken', 'bad.pet']},
     'drop': {'5': {'Dam.pet': 'a'}, '12': {'Bella.pet': 'b'}, '20': {'Tom.pet': None}, '27': {'bad.pet': 'c'}},
     'answers': {'7': {'id': 1, 'off': False}, '14': {'id': 1, 'off': False}, '22': {'id': 1, 'off': True},
                 '29': True},
     'quit_reload': {'frame': 40, 'seed': 7, 'now': NOW + 3600}},
    # DIALOG 167 (its flags made up): OK with none chosen, Don't Know, the pet comes out; the Profile: Female, Pick A
    # Pet: closed, so male; the files have it after quit
    {'name': 'menus: the sex of an imported pet asked for, coming out and in the Profile, quit and reload',
     'seed': 8, 'now': NOW, 'timer': True, 'frames': 70, 'store': ['menus_unsexed', {'now': NOW}], 'registry': _REG,
     'disk': {},
     'commands': {'5': [3002], '20': [28001], '45': [28001]},
     'answers': {'7': 0, '8': True, '9': 1208, '22': 1207, '24': {'cmd': 1186}, '26': 3001, '28': None, '30': None,
                 '47': None},
     'quit_reload': {'frame': 38, 'seed': 9, 'now': NOW + 3600}},
    # custom scenes (MADE UP, see above): the menu's list; into the meadow, its three switches clicked (the third is
    # open on its left: OB-292), a ball let fall on its bouncy floor; the room and back (switch 0 still on); a mouse put into
    # the second mousehole by the harness is gone after the exit (OB-294); quit in the meadow and started again
    {'name': 'menus: a made-up Playscene Editor scene, its switches, paths, mouseholes and sounds, quit and reload',
     'seed': 10, 'reseed': 3, 'now': NOW, 'timer': True, 'frames': 260,
     'user_env': {'Made Up_Meadow': 'meadow', 'Made Up Room': 'room'},
     'registry': _REG, 'store': ['petdlg_tree', {'now': NOW}], 'commands': {'6': [3001]},
     'goto': {'4': 'Made Up_Meadow', '100': 'Made Up Room', '120': 'Made Up_Meadow', '160': 'Kitchen',
              '170': 'Made Up_Meadow'},
     'mouse_home': {'158': [0, 2]},
     'mouse': {'10': [['press', 150, 150]], '11': [['release', 150, 150]],
               '20': [['press', 750, 150]], '30': [['release', 750, 150]],
               '36': [['press', 350, 150]], '37': [['release', 350, 150]],
               '45': [['press', 250, 150]], '46': [['release', 250, 150]],
               '50': [['press', 259, 545]], '51': [['move', 420, 300]], '52': [['move', 500, 300]],
               '53': [['release', 500, 300]],
               '130': [['press', 190, 190]], '131': [['release', 190, 190]],
               '140': [['press', 190, 190]], '141': [['release', 190, 190]]},
     'quit_reload': {'frame': 200, 'seed': 11, 'now': NOW + 3600}},
    # a 4.00 scene, a 4.2 one (PORT: the 4.00 exe refuses it) and one with another number (not listed): the menu's second
    # is the 4.2 one; a ball thrown at its ledges; away and back, quit in it and started again
    {'name': 'menus: a made-up scene with the number of 4.2, quit and reload',
     'seed': 13, 'reseed': 3, 'now': NOW, 'timer': True, 'frames': 150,
     'user_env': {'A Room': 'room', 'B Other': 'other', 'C Lab': 'lab'},
     'registry': _REG, 'store': ['petdlg_tree', {'now': NOW}], 'commands': {'4': [12001], '20': [3001]},
     'goto': {'80': 'A Room', '90': 'C Lab'},
     'mouse': {'50': [['press', 259, 545]], '51': [['move', 420, 300]], '52': [['move', 500, 300]],
               '53': [['release', 500, 300]]},
     'quit_reload': {'frame': 120, 'seed': 14, 'now': NOW + 3600}},
    # the profiles of a Pig and a Bunny (their DLLs' own age words, 0x005525A0) and of a cat, two hours behind UTC in
    # the first hour of a UTC day; the family tree's dates
    {'name': 'menus: the Profile of a Pig, a Bunny and a cat, local dates', 'seed': 12, 'reseed': 3, 'timer': True,
     'now': NOW - NOW % 86400 + 1800, 'tz': -7200, 'frames': 40, 'registry': _REG,
     'store': ['menus_ages', {'now': NOW - NOW % 86400 + 1800}],
     'commands': {'5': [28000], '12': [28001], '20': [28002]},
     'answers': {'7': {'cmd': 1187}, '8': 22000, '10': {'id': 2}, '14': {'id': 2}, '22': {'id': 2}}},
    # Petz II (MADE UP files): Manual Search, DIALOG 171, and the pet out of the case; a spoilt one, one of no breed here;
    # Dogz 1.0 (its name is made legal: 7118) and Catz 1.0 (its name is taken: DIALOG 170)
    {'name': 'menus: Import Petz II, Dogz 1.0 and Catz 1.0, quit and reload',
     'seed': 14, 'now': NOW, 'timer': True, 'frames': 130, 'store': ['petdlg_tree', {'now': NOW}],
     'registry': dict(_REG, **{'Last User Name Entered': 'Ann'}),
     'disk': {'C:\\old\\Rex.pet': ['menus_old', 'rex'], 'C:\\old\\bad.pet': ['menus_old', 'spoilt'], 'C:\\old\\Uni.pet': ['menus_old', 'unicorn'],
              'C:\\Dogz\\dogz.exe': ['menus_old', 'exe'], 'C:\\Dogz\\dogz.ini': ['menus_old', 'dogz.ini'],
              'C:\\Dogz\\saved.lnz': ['menus_old', 'saved.lnz'], 'C:\\Catz\\Fluff.cat': ['menus_old', 'cat']},
     'commands': {'5': [20038], '20': [20038], '30': [20036], '45': [20037], '75': [3003]},
     'answers': {'7': {'id': 1137, 'local': True}, '9': 'C:\\old\\bad.pet', '11': OK,
                 '22': {'id': 1, 'local': True}, '24': 1207,
                 '32': {'id': 1, 'local': True}, '34': 0, '36': OK, '38': 1206, '40': OK, '42': OK,
                 '47': {'id': 1137, 'local': True}, '49': 'C:\\Catz\\Fluff.cat', '51': 1208, '53': 'Bella Two', '55': OK},
     'quit_reload': {'frame': 100, 'seed': 15, 'now': NOW + 3600}},
    # Petz II files in "\\Adopted Petz\\" at the start (made pets at once; the bad ones' boxes) and dropped into it
    {'name': 'menus: Petz II files in the Adopted Petz folder, the sex asked for, quit and reload',
     'seed': 16, 'now': NOW, 'timer': True, 'frames': 90, 'store': ['menus_old_store', {'now': NOW}], 'registry': _REG,
     'disk': {'a': ['menus_old', 'rex'], 'b': ['menus_old', 'spoilt'], 'c': ['menus_old', 'unicorn']},
     'drop': {'20': {'Late.pet': 'a'}, '30': {'Bad two.pet': 'b', 'Uni two.pet': 'c'}},
     'commands': {'14': [3100], '40': [3004]},
     'answers': {'3': OK, '5': OK, '16': 1207, '22': OK, '24': OK, '32': OK, '34': OK, '42': 1206},
     'quit_reload': {'frame': 60, 'seed': 17, 'now': NOW + 3600}},
    # a test pet without a PetzInfo of its own: the Profile (it crashed in the Python reference)
    {'name': 'menus: the Profile of a test pet', 'seed': 13, 'reseed': 3, 'timer': True, 'now': NOW, 'frames': 16,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'name': 'Test', 'display': 'Calico'}],
     'commands': {'5': [28000]}, 'answers': {'9': {'id': 2}}},
]
