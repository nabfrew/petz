#!/usr/bin/env python3
"""The shell's globals (docs/reverse-engineering/shell.md §1.6, §3.1), mirrored by faithful/shell.js.

  python tools/shell.py                -> the installed area / breed / toy lists, in order
  python tools/shell.py --self-test
  python tools/shell.py --fixture   -> fixtures/shell/downloads.json (tests/shell.test.mjs)

What is here:
- `Registry`: CDataFile g_DataFile 0x0063D878 (HKLM\\Software\\PF.Magic\\Petz 4\\4.00.00), a
  name -> value store (Python: a dict; JS: localStorage).
- `ShlGlobals`: g_ShlGlobals (CShlGlobals, ctor 0x004536A0): the fields the port reads, and
  `load_globals` = CShlGlobals::LoadGlobals 0x00454110's registry values with their defaults.
- `DlgGlobals`: CDlgGlobals (ctor 0x00455170, LoadGlobals 0x00455260), its registry values (with
  the "Warn About No Breed" BUG: one value name for +0x173 and +0x174).
- `Downloads`: DownloadInfo::LoadAll 0x005375E0: the installed areas, breeds and toys (the
  RCDATA 1003 table of every DLL, docs/reverse-engineering/areas.md) in the original's qsort orders.
- `get_new_session_id`: GetNewSessionID 0x00526690.

rand(): the CShlGlobals ctor draws `+0x368 = ((rand() >> 2) % 10 + 15) * 14` (0x00453A43) before
InitMath 0x0046BAB0 seeds the stream with srand(timeGetTime() / 17): it is the process's first
rand() (CRT seed 1: 41), so the value is always 210 (CTOR_368).  PORT: assumes no rand() before
PetzApp::Init (none found).  LoadGlobals keeps it unless First Time Run is set (then 14).
"""
import glob
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
ROOT = os.path.dirname(HERE)

REG_KEY = r'HKLM\Software\PF.Magic\Petz 4\4.00.00'   # static init 0x00452580, MakeVersionString


def _ctor_368():
    """CShlGlobals ctor 0x004536A0 (0x00453A43): the process's first rand() (seed 1)."""
    from render_ballz import MsvcRand
    return ((MsvcRand(1).rand() >> 2) % 10 + 15) * 14


CTOR_368 = 210


class Registry:
    """CDataFile g_DataFile 0x0063D878: GetInstData / GetInstPFBool / GetInstPFInt /
    GetInstCString by value name.  A value not stored reads as the caller's default."""

    def __init__(self, values=None):
        self.values = dict(values or {})

    def get(self, name, default):
        v = self.values.get(name)
        return default if v is None else v

    def set(self, name, value):
        self.values[name] = value

    def delete(self, name):
        """CDataFile's value removal (SaveToyz's empty list: 0x0053DF9B)."""
        self.values.pop(name, None)


# CShlGlobals::LoadGlobals 0x00454110, in order: (value name, field, default).  None = the
# default is computed (Time First Launched: time(); Last User Name: GetPetzString(0x1C02)).
SHL_VALUES = [
    ('Playpen Wallpaper', 'f388', 'Logo'),           # GetPetzString(7002)
    ('First Time Run', 'f1C', 1),
    ('Number Conceptions', 'f20', 0),
    ('Time First Launched', 'f24', None),
    ('Number Times Run', 'f350', 0),
]
# loaded only `if (shl+0x30)` (the retail flag, always set)
SHL_RETAIL_VALUES = [
    ('Auto Save Photos', 'f378', 0),
    ('Photo Has Background', 'f379', 0),
    ('Camera Movie Mode', 'f37A', 0),
    ('Max Number Movies', 'f37C', 210),
    ('Play Sound Effects', 'f380', 1),
    ('Play Area Sounds', 'f381', 1),
    ('Only Sound in Front', 'f382', 0),
    ('Cover Mouse Hole', 'f383', 0),
    ('No Hosts in Scene', 'f384', 0),
    ('Want Banner Help', 'f385', 1),
    ('Want Door Locked', 'f386', 0),
    ('Start in Fullscreen', 'f387', 0),
    ('Pets in Playpen', 'f348', (0, 0)),
    ('Last User Name Entered', 'f240', None),
    ('Last Run Mode', 'f27C', -1),
]
# the debug bools (GetInstPFBool) and Cprintf Channels (GetInstPFInt)
SHL_DEBUG_VALUES = [
    ('Debug To Mono', 'f1', 1), ('Fast Render', 'f2', 0), ('Very Fast Render', 'f3', 0),
    ('Keypress Debug Stuff', 'f4', 0), ('VRec Test Data', 'f5', 0), ('Profile Info', 'f6', 0),
    ('Debug Screen Saver', 'f7', 0), ('Test Exceptions', 'f8', 0), ('Hyper Mode', 'f9', 0),
    ('Show Slider Brain', 'fA', 0), ('Show Goals', 'fB', 0), ('Show Emotions', 'fC', 0),
    ('Show Palette Ramp', 'fD', 0), ('Longevity', 'fE', 0), ('No Pets in SSV', 'fF', 0),
    ('No XCursor', 'f11', 0), ('Search Files First', 'f19', 0), ('Search Resources First', 'f1A', 0),
    ('Search Default', 'f1B', 1), ('Cprintf Channels', 'f14', -1),
]
OWNER_DEFAULT = ''        # GetPetzString(0x1C02): PORT, the string is not looked up


class ShlGlobals:
    """g_ShlGlobals (CShlGlobals, ctor 0x004536A0): the fields the port reads.  A bare
    ShlGlobals() is the state after LoadGlobals on a first run with nothing stored (the case /
    brain code's default); `load_globals` reads a Registry."""

    def __init__(self):
        self.f1C = 1          # First Time Run
        self.f28 = 1          # the application is active (WM_ACTIVATEAPP 0x00473D30: SceneRun.activate)
        self.f2B = 0          # screen saver
        self.f30 = 1          # the retail flag (ctor 1, never cleared); 0 would be the trial build
        self.f274 = 2         # GetShlMode (Area 0x00527090: 2; Adoption Center 0)
        self.f278 = 2         # products installed (0 Catz, 1 Dogz, 2 both)
        self.f2C8 = None      # the pet that last came out (StateExitPetDoor)
        self.f348 = [0, 0]    # "Pets in Playpen" ids at the last exit
        self.f360 = 0         # the frame counter (run.tick)
        self.f364 = 0         # the frame of the last Case::LoadPetz
        self.f368 = 14        # CheckForPetToComeOut countdown (LoadGlobals: 14 on a first run)
        self.f386 = 0         # "Want Door Locked"
        self.f4D8 = 0
        self.f4DC = 0
        self.f49C = 0         # set to 10 by a click on a sprite (meaning TBD)
        self.b2DA = 0         # the left button this frame (SceneRun.prepare_draw_frame)
        self.b2DB = 0         # ... and the last frame
        self.b2EE = 0         # the left double click this frame (its second press; CursorSprite::RunUpdate)
        self.b2E4 = 0         # the right one (no reader)

    @property
    def b2B(self):
        return self.f2B       # petbrain / goalmanager's name for the screen-saver byte

    def load_globals(self, reg, product=2, now=0):
        """CShlGlobals::LoadGlobals 0x00454110 (the registry part): +0x28 = 1, +0x274 = 2,
        LoadResourcesAndInitMode's product +0x278 (both CDs: 2), the values above with their
        defaults; +0x368 = 14 on a first run, else the ctor's CTOR_368.  `now`: time(NULL)
        (PORT: the caller's clock)."""
        self.f28 = 1
        self.f274 = 2
        self.f278 = product
        for name, field, default in SHL_VALUES:
            setattr(self, field, reg.get(name, now if default is None else default))
        for name, field, default in SHL_RETAIL_VALUES if self.f30 else []:
            if default is None:
                default = OWNER_DEFAULT
            v = reg.get(name, default)
            setattr(self, field, list(v) if isinstance(v, (list, tuple)) else v)
        for name, field, default in SHL_DEBUG_VALUES:
            setattr(self, field, reg.get(name, default))
        self.f368 = 14 if self.f1C else CTOR_368
        return self


# CDlgGlobals::LoadGlobals 0x00455260: (value name, field(s), default)
DLG_VALUES = [
    ('Max Auto Save Photos', ('f2C',), 256),
    ('Photo Dialog Position', ('f3C',), None),
    ('Make Starter Position', ('f4C',), None),
    ('Family Tree Position', ('f14',), (100, 100, 600, 600)),
    ('Confirm Web Launch', ('f166',), 1),
    ('Warn Used Nametag', ('f167',), 1),
    ('Warn About Monitor', ('f16B',), 1),
    ('Warn About Sound Init', ('f16C',), 1),
    ('Warn About No ACM', ('f16D',), 1),
    ('Warn About Bad ACM', ('f16E',), 1),
    ('Warn About 8Bit Sound', ('f16F',), 1),
    ('Warn About Making Pet', ('f170',), 1),
    ('Warn About Performance', ('f171',), 1),
    ('Warn About Workspace', ('f172',), 1),
    # BUG (kept): one value name for two fields; on load both get it, on save +0x174 wins [ORIG-BUG OB-08]
    ('Warn About No Breed', ('f173', 'f174'), 1),
    ('Warn About No Voice Rec', ('f175',), 1),
    ('Warn About No Family Model', ('f176',), 1),
]


class DlgGlobals:
    """g_DlgGlobals (CDlgGlobals): the registry part of LoadGlobals 0x00455260 / SaveGlobals
    0x00455530; +0x168..+0x16A (pending warnings) = 0."""

    def load_globals(self, reg):
        for name, fields, default in DLG_VALUES:
            v = reg.get(name, default)
            for f in fields:
                setattr(self, f, v)
        self.f168 = self.f169 = self.f16A = 0
        return self

    def save_globals(self, reg):
        for name, fields, _ in DLG_VALUES:
            for f in fields:                 # the second write (+0x174) wins
                reg.set(name, getattr(self, f))


# CSSvGlobals::LoadGlobals 0x00454F90: (value name, field, default)
SSV_VALUES = [('SSV Mode', 'f0', 0), ('SSV Slide Delay', 'f4', 20), ('SSV Play Sound', 'f8', 1),
              ('SSV Use Wallpaper', 'f9', 0), ('SSV Showcase Msg', 'f11', 1)]


class SSvGlobals:
    """g_SSvGlobals 0x00640A44 (CSSvGlobals, 0x18 bytes, ctor inlined in NewGlobals 0x00455700): the screen
    saver's options.  +0xA the password asked for, +0x10 the game started by the screen saver ("/s"), +0x12 the
    main window was minimized when the saver came, +0x14 "SSV Num Adopted"."""

    def __init__(self):
        self.fA = self.f10 = self.f12 = self.f14 = 0

    def load_globals(self, reg):
        for name, field, default in SSV_VALUES:
            setattr(self, field, reg.get(name, default))
        return self

    def save_globals(self, reg):
        """CSSvGlobals::SaveGlobals 0x004550A0, at the quit."""
        reg.set('SSV Num Adopted', self.f14)
        reg.set('SSV Showcase Msg', self.f11)

    def save_options(self, reg):
        """Petz 4.scr 0x00405699, its options dialog's OK."""
        for name, field, _ in SSV_VALUES[:4]:
            reg.set(name, getattr(self, field))


# ----------------------------------------------------------------------------- DownloadInfo
def post_photo(run):
    """g_DlgGlobals+0x24 (the photo dialog's window) -> PostMessage(it, 0x85D, 0x84A50000, 0): the pets on stage are
    counted again (tools/shellmenu.py photo_pets_changed), between frames (Oberon.photo_message)."""
    o = getattr(run, 'session', None)
    if o is not None and o.dlg.f24:
        o.photo_post = True


def stricmp_key(s):
    """MSVCRT _stricmp (C locale): A-Z folded to a-z, then bytes."""
    return ''.join(chr(ord(c) + 32) if 'A' <= c <= 'Z' else c for c in s)


def _module_info(folder):
    """A DLL's RCDATA 1003 table and its STRINGs 1000 / 1001 / 1004 (tools/rc1003.py)."""
    import rc1003
    p = os.path.join(folder, 'RCDATA', '1003.bin')
    if not os.path.exists(p):
        return None
    _, _, recs = rc1003.records(p)
    return recs, rc1003.strings(folder)


def load_info(module, recs, strs, dog=0):
    """XDownload::GetDefaultLoadInfoFromDLL 0x004392F0's LoadInfo (0x430 bytes): +0 id = record
    0's (RCDATA +0x44), +2 name = STRING 1000, +0x102 = STRING 1001 (compared with the file name),
    +0x330 display = STRING 1004 or else 1001, +0x310 = 1 for a .dog, +0x314 flags = record 0's
    kind (+0x48)."""
    s1000, s1001 = strs.get(1000, ''), strs.get(1001, '')
    e = {'id': recs[0][2], 'name': s1000, 'breed': s1001, 'display': strs.get(1004) or s1001,
         'dog': dog, 'flags': recs[0][3], 'module': module}
    if strs.get(1100) and module[:5] in ('Catz/', 'Dogz/'):
        e['ages'] = strs[1100]           # PetzExtraDownloadInfo::Find 0x005525A0 (tools/shellmenu.py _age_words)
    return e


def _cmp_petz(a, b):
    """DownloadedPetz_Compare 0x005377E0: the ones without flags bit 3 (value 8) first, then
    +0x310 descending (dogs first), then _stricmp of the display text +0x330."""
    if (a['flags'] ^ b['flags']) & 8:
        return 1 if a['flags'] & 8 else -1
    if not a['flags'] & 8 and a['dog'] != b['dog']:
        return b['dog'] - a['dog']
    ka, kb = stricmp_key(a['display']), stricmp_key(b['display'])
    return (ka > kb) - (ka < kb)


EDITOR_COPYRIGHT = b'Playscene Editor (c) 1999 PF. Magic / Mindscape / TLC / Mattel'   # c_EditorCopywriteString 0x0062E2A8
PETZ_VERSION = 0x44000007       # g_ShlGlobals+0x34 (CShlGlobals ctor)
# PORT: a deliberate difference.  The 4.00 exe takes only its own number (cmp at 0x00536E90 and 0x00537048);
# scenes made with Ubi Soft's 4.2 (0x44000004, docs/reverse-engineering/notes/version_4_2.md, change 6) are the same but for it, and taken too.
SCENE_VERSIONS = (PETZ_VERSION, 0x44000004)


def is_valid_user_area(data):
    """UserAreaFindFiles::FoundAFile 0x00536DB0 (= DownloadInfo::IsValidUserArea 0x00536FF0): the file's
    first dword is g_ShlGlobals+0x34 (PORT: or 4.2's, SCENE_VERSIONS) and the mystring after it (StreamIn 0x0046C8E0: a dword length, the
    characters) strcmp-equals the Editor's copyright line.  The game's own .env files are DLLs: false."""
    if len(data) < 8 or struct.unpack_from('<I', data, 0)[0] not in SCENE_VERSIONS:
        return False
    n = struct.unpack_from('<I', data, 4)[0]
    return bytes(data[8:8 + n]).split(b'\0')[0] == EDITOR_COPYRIGHT


def find_user_areas(files):
    """DownloadInfo::s_DownloadedUserArea 0x006435D0 (FindFiles("\\Resource\\Area", "*.env")) as
    GetUserAreaName 0x00536F80 gives each: the file name up to its last point.  files: {file name: bytes}, the
    scenes the Playscene Editor wrote.  PORT: in name order (FindFirstFile's on NTFS)."""
    return [f[:f.rindex('.')] for f in sorted(files, key=stricmp_key)
            if f.lower().endswith('.env') and is_valid_user_area(files[f])]


class Downloads:
    """DownloadInfo::LoadAll 0x005375E0 over the installed DLLs (res/<module>/ in Python,
    data/ in JS): Toyz then Clothes into the toy list; Dogz unless Catz-only (product 0),
    Catz unless Dogz-only (1) into the pet list; Area into the area list.  An entry is kept
    when its flags have bit 0 or g_ShlGlobals+0x30 is set (always, retail).  Then qsort:
    areas by _stricmp of LoadInfo+2 (STRING 1000, the area name; 0x005377C0), pets by
    _cmp_petz, toys by id descending (0x00537840).  Product = both CDs (2).
    PORT: FindFiles order is the folder names' (the dedupe on equal ids keeps the first)."""

    def __init__(self, product=2, f30=1, root=None, user_env=None):
        root = root or os.path.join(ROOT, 'res')
        self.toyz = []
        for kind in ('Toyz', 'Clothes'):
            for folder in sorted(glob.glob(os.path.join(root, kind, '*')), key=lambda f: stricmp_key(os.path.basename(f))):
                self._add_toy(kind, folder, f30)
        self.petz = []
        for kind, dog, skip in (('Dogz', 1, 0), ('Catz', 0, 1)):
            if product == skip:
                continue
            for folder in sorted(glob.glob(os.path.join(root, kind, '*'))):
                m = _module_info(folder)
                if m is None:
                    continue
                e = load_info(kind + '/' + os.path.basename(folder), m[0], m[1], dog)
                if (e['flags'] & 1 or f30) and not any(q['id'] == e['id'] for q in self.petz):
                    self.petz.append(e)
        self.areas = []
        for folder in sorted(glob.glob(os.path.join(root, 'Area', '*'))):
            m = _module_info(folder)
            if m is None:
                continue
            e = load_info('Area/' + os.path.basename(folder), m[0], m[1])
            if (e['flags'] & 1 or f30) and not any(q['id'] == e['id'] for q in self.areas):
                self.areas.append(e)
        import functools
        self.areas.sort(key=lambda e: stricmp_key(e['name']))
        self.petz.sort(key=functools.cmp_to_key(_cmp_petz))
        self.toyz.sort(key=lambda e: -e['id'])
        self.user_areas = find_user_areas(user_env or {})
        self.user_env = {f[:f.rindex('.')]: v for f, v in (user_env or {}).items() if '.' in f}

    def _add_toy(self, kind, folder, f30):
        m = _module_info(folder)
        if m is None:
            return
        recs, strs = m
        e = load_info(kind + '/' + os.path.basename(folder), recs, strs)
        if any(q['id'] == e['id'] for q in self.toyz):
            return
        if not (e['flags'] & 1 or f30):
            return
        self.toyz.append(e)
        for cls, disp, rid, flags in recs[1:]:          # LoadInfo::ExtraToyDllItem
            self.toyz.append({'id': rid, 'name': disp, 'breed': disp, 'display': disp, 'dog': 0,
                              'flags': flags, 'module': e['module'], 'extra': cls})

    def area_names(self):
        return [e['name'] for e in self.areas]


# ----------------------------------------------------------------------------- session ids
def get_new_session_id(start, pet_ids=(), adopted_ids=()):
    """GetNewSessionID 0x00526690 (no rand()): from `start`, one pass over the pets' +0x3698
    (g_PetSpriteList, ScreenList) and one over PetzInfo::s_AdoptedPetLoadInfo's ids, +1 on
    each match met on the way, repeated until a pass matches nothing."""
    i = start
    while True:
        hit = False
        for p in pet_ids:
            if p == i:
                i += 1
                hit = True
        for a in adopted_ids:
            if a == i:
                i += 1
                hit = True
        if not hit:
            return i


# ----------------------------------------------------------------------------- self-test
def self_test():
    assert _ctor_368() == CTOR_368
    reg = Registry()
    shl = ShlGlobals().load_globals(reg)
    assert shl.f1C == 1 and shl.f368 == 14 and shl.f348 == [0, 0] and shl.f386 == 0 and shl.f27C == -1
    reg.set('First Time Run', 0)
    reg.set('Pets in Playpen', [3001, 0])
    shl = ShlGlobals().load_globals(reg)
    assert shl.f1C == 0 and shl.f368 == CTOR_368 and shl.f348 == [3001, 0]
    dlg = DlgGlobals().load_globals(Registry({'Warn About No Breed': 0}))
    assert dlg.f173 == 0 and dlg.f174 == 0 and dlg.f175 == 1
    dlg.f173, dlg.f174 = 1, 0
    r2 = Registry()
    dlg.save_globals(r2)
    assert r2.get('Warn About No Breed', None) == 0              # +0x174 overwrote +0x173
    assert get_new_session_id(1000) == 1000
    assert get_new_session_id(3000, [3000, 3002], [3001]) == 3003
    assert get_new_session_id(3000, [3001], [3000]) == 3002
    if os.path.isdir(os.path.join(ROOT, 'res', 'Area')):
        d = Downloads()
        assert d.area_names()[:3] == ['Adoption Center', 'Arabia', 'ArabiaTrn'], d.area_names()
        assert len(d.petz) == 22 and d.petz[0]['display'] == 'Bulldog' and [e['display'] for e in d.petz[-2:]] == ['Bunny', 'Pig']
        assert all(d.toyz[i]['id'] > d.toyz[i + 1]['id'] for i in range(len(d.toyz) - 1))
    print('shell self-test OK')


FIXTURE = os.path.join(ROOT, 'fixtures', 'shell', 'downloads.json')


def write_fixture(path=FIXTURE):
    """tests/shell.test.mjs: the three products' DownloadInfo lists (id, name, display, flags,
    module) and LoadGlobals over a few registries."""
    import json
    keep = ('id', 'name', 'display', 'flags', 'module')
    out = {'downloads': {}, 'globals': []}
    for product in (0, 1, 2):
        d = Downloads(product)
        out['downloads'][str(product)] = {k: [[e.get(f) for f in keep] for e in getattr(d, k)]
                                          for k in ('areas', 'petz', 'toyz')}
    for values in ({}, {'First Time Run': 0, 'Pets in Playpen': [3001, 0]},
                   {'Show Mouse Sprite': 0, 'Lock Case': 1, "Oberon's Area": 'Kitchen'}):
        for product in (0, 1, 2):
            g = ShlGlobals().load_globals(Registry(dict(values)), product)
            out['globals'].append({'values': values, 'product': product,
                                   'shl': {k: v for k, v in sorted(vars(g).items())}})
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'))
    print('wrote', path)


def main(argv):
    if '--self-test' in argv:
        self_test()
        return 0
    if '--fixture' in argv:
        write_fixture()
        return 0
    d = Downloads()
    print('areas:', ', '.join(d.area_names()))
    print('petz: ', ', '.join('%s(%d)' % (e['display'], e['id']) for e in d.petz))
    print('toyz: %d entries, ids %d .. %d' % (len(d.toyz), d.toyz[0]['id'], d.toyz[-1]['id']))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
