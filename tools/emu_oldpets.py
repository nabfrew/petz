"""Pets of the older games in the emulator (tools/emu_tests.py `oldpets`; docs/reverse-engineering/oldpets.md, docs/reverse-engineering/notes/oldpets.md): the
original's readers of Petz II, Dogz 1.0 and Catz 1.0 files run on files made up here, against tools/oldpets.py and
faithful/oldpets.js."""
import base64
import copy
import os
import random
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import emu_family as EF  # noqa: E402
from emu import EmuError  # noqa: E402
import petfile as PF  # noqa: E402
import oldpets as OP  # noqa: E402
import petimport as PI  # noqa: E402
import lnz as LZ  # noqa: E402

FIX_UP, SPY_UPDATE = 0x005568B0, 0x0048C180              # PetzInfo::FixUpVersionIIPetz, DirSpyTask::UpdateAdoptedPets
IMPORT_DOG, IMPORT_CAT, IMPORT_2 = 0x00540820, 0x0053FE50, 0x00540DA0
CHECK_V2 = 0x00555C90
ADOPTED_DIR = 0x0062EC90                                 # "\\Adopted Petz\\"
SEM_HANDLE = 0x7000


class OldWorld(EF.FamilyWorld):
    """FamilyWorld + the dialogs (their own procedures run, the user scripted), the message boxes, .ini files and the
    file calls of the imports."""

    def __init__(self, breeds=EF.ALL):
        self.ui, self.script = [], []
        super().__init__(breeds)
        self._dialogs()
        self._ini()

    # ------------------------------------------------------------------ dialogs
    def _dialogs(self):
        e, env = self.e, self.env
        import dlgres

        def string(mod, sid, buf, size):
            if mod in env.modules_of_dlls:
                return env_string(mod, sid, buf, size)
            b = dlgres.petz_string(sid).replace('\\r', '\r').encode('latin-1')[:size - 1]
            e.write(buf, b + b'\0')
            return len(b)
        env_string = env._string
        env.modules_of_dlls = env.dlls
        env.imp('LoadStringA', string, 4)

        def begin(em, a):                                # (id, lParam)
            self.dlg = {'id': a[0], 'texts': {}, 'cmds': None, 'result': None}
            return 0

        def command(em, a):
            """The next WM_COMMAND the user makes: what `script` says next."""
            d = self.dlg
            if d['result'] is not None:
                return 0
            if d['cmds'] is None:
                self.ui.append(['dialog', d['id'], d['texts']])
                if not self.script:
                    raise EmuError('no answer scripted for DIALOG %d' % d['id'])
                d['cmds'] = [self.script.pop(0)]
            if not d['cmds']:                            # (OK refused: the next answer)
                if not self.script:
                    raise EmuError('DIALOG %d stays up' % d['id'])
                d['cmds'] = [self.script.pop(0)]
            ans = d['cmds'].pop(0)
            d['ans'] = ans
            return 2 if ans is None else 1               # IDCANCEL / IDOK

        def end(em, a):
            self.dlg['result'] = a[1]
            return 1
        b, c = e.stub(begin, 2, 'stdcall'), e.stub(command, 0, 'stdcall')
        r = e.stub(lambda em, a: self.dlg['result'], 0, 'stdcall')

        def rel(at, to):
            return struct.pack('<i', to - (at + 4))
        at = e.alloc(0x100)
        out = bytearray(b'\x55\x8B\xEC\xFF\x75\x18\xFF\x75\x0C\xE8')                # push ebp; mov ebp, esp; push lParam; push id; call
        out += rel(at + len(out), b)
        out += b'\xFF\x75\x18\x6A\x00\x68\x10\x01\x00\x00\x6A\x01\xFF\x55\x14'      # proc(1, WM_INITDIALOG, 0, lParam)
        loop = len(out)
        out += b'\xE8'
        out += rel(at + len(out), c)
        out += b'\x85\xC0\x74\x11'                                                  # test eax, eax; je done
        out += b'\x6A\x00\x50\x68\x11\x01\x00\x00\x6A\x01\xFF\x55\x14'              # proc(1, WM_COMMAND, eax, 0)
        out += b'\xEB' + struct.pack('<b', loop - (len(out) + 2))
        out += b'\x90\x90'
        out += b'\xE8'
        out += rel(at + len(out), r)
        out += b'\x5D\xC2\x14\x00'                                                  # pop ebp; ret 0x14
        e.write(at, bytes(out))
        env.imp('DialogBoxParamA', lambda *a: 0, 5)      # (all its imports, then the code above)
        for iat, (_d, n) in e.img.imports.items():
            if n == 'DialogBoxParamA':
                e.w32(iat, at)
        env.imp('EndDialog', lambda h, n: end(e, [h, n]), 2)
        env._patch(0x004717E0, lambda em, a: end(em, em.s32s(em.reg('esp') + 4, 2)), 0)      # CleanEndDialog (cdecl; it looks for the window's place first)
        env.imp('SetDlgItemTextA', lambda h, i, p: self.dlg['texts'].__setitem__(i, e.read_cstr(p).decode('latin-1')) or 1, 3)

        def get_text(h, i, buf, size):
            t = self.dlg.get('ans') if i == 0x468 and self.dlg.get('ans') is not None else '%s|%s|%s|%s' if i == 0x46B else \
                '%s|%s|%s' if i in (0x46C, 0x46D) else '%s'
            e.write(buf, t.encode('latin-1')[:size - 1] + b'\0')
            return len(t)
        env.imp('GetDlgItemTextA', get_text, 4)
        env.imp('IsDlgButtonChecked', lambda h, i: int(self.dlg['ans'] == i), 2)
        for n, k in (('GetDlgItem', 2), ('GetWindowLongA', 2), ('SetWindowLongA', 3), ('SetFocus', 1), ('ShowWindow', 2),
                     ('UpdateWindow', 1), ('DestroyWindow', 1), ('SetEvent', 1), ('ResetEvent', 1), ('SetCursor', 1),
                     ('DeleteFileA', 1), ('SetForegroundWindow', 1)):
            env.imp(n, lambda *a: 1, k)
        env.imp('CreateDialogParamA', lambda *a: self.ui.append(['wait', a[1], e.read_cstr(a[4]).decode('latin-1')]) or 0x99, 5)

        def message(h, text, cap, style):
            self.ui.append(['message', e.read_cstr(cap).decode('latin-1'), e.read_cstr(text).decode('latin-1')])
            return 1
        env.imp('MessageBoxA', message, 4)

        def shutoff(em, a):                              # WarnErr::WarningMessageWithShutoff 0x00471460 (cdecl)
            err, _cap, _pro, flag = em.s32s(em.reg('esp') + 4, 4)
            if not em.u8(flag & 0xFFFFFFFF):
                return -1
            self.ui.append(['shutoff', err])
            return 1
        env._patch(0x00471460, shutoff, 0)
        self.window = e.alloc(4)
        env.imp('GetForegroundWindow', lambda: e.u32(self.shl + 0x4C8), 0)

    # ------------------------------------------------------------------ files
    def _full(self, p):
        n = self.e.read_cstr(p).decode('latin-1').lower().replace('/', '\\')
        return '.' + n if n.startswith('\\') else n if ':' in n else self.cwd + n

    def _ini(self):
        e, env = self.e, self.env

        def get_string(sec, key, default, buf, size, file):
            assert not e.read_cstr(default)
            b = OP.profile_string(self.fs.get(self._full(file)), e.read_cstr(sec), e.read_cstr(key), size)
            e.write(buf, b + b'\0')
            return len(b)

        def get_int(sec, key, default, file):
            v = OP.profile_int(self.fs.get(self._full(file)), e.read_cstr(sec), e.read_cstr(key), EF.ET.s32(default))
            return v & 0xFFFFFFFF
        env.imp('GetPrivateProfileStringA', get_string, 6)
        env.imp('GetPrivateProfileIntA', get_int, 4)
        env.imp('CreateDirectoryA', lambda p, s: 1, 2)
        env.imp('DeleteFileA', lambda p: int(self.fs.pop(self._full(p), None) is not None), 1)

        def move(a, b):
            a, b = self._full(a), self._full(b)
            if a not in self.fs or b in self.fs:
                return 0
            self.fs[b] = self.fs.pop(a)
            self.real[b] = self.real.get(a, a)
            return 1
        env.imp('MoveFileA', move, 2)

        def fopen(p, mode):                              # (a FILE: +0xC its flags, which the feof and ferror macros read)
            n, m = self._full(p), e.read_cstr(mode)
            if b'w' in m:
                self.fs[n] = b''
                self.real[n] = e.read_cstr(p).decode('latin-1').split('\\')[-1]
            if n not in self.fs:
                e.w32(self.errno, 2)
                return 0
            f = e.alloc(0x20)
            e.write(f, bytes(0x20))
            self.open[f] = [n, 0]
            return f

        def fread(buf, s, n, f):
            o = self.open[f]
            b = self.fs[o[0]][o[1]:o[1] + s * n]
            e.write(buf, b) if b else None
            o[1] += len(b)
            if len(b) < s * n:
                e.w32(f + 0xC, 0x10)
            return len(b) // max(s, 1)

        def fwrite(buf, s, n, f):
            self.fs[self.open[f][0]] += e.read(buf, s * n) if s * n else b''
            return n
        def find_first(pattern, data):
            ext = self._full(pattern).split('*')[-1]
            self.found = [self.real.get(n, n) for n in sorted(self.fs, key=str.upper) if n.endswith(ext) and n.startswith('.\\adopted petz\\')]
            return 1 if find_next(1, data) else 0xFFFFFFFF

        def find_next(h, data):
            if not self.found:
                return 0
            e.write(data, bytes(0x140))
            e.write(data + 0x2C, self.found.pop(0).encode('latin-1') + b'\0')
            return 1
        env.imp('FindNextFileA', find_next, 2)
        env.imp('FindFirstFileA', find_first, 2)
        self.open, self.errno, self.last_error = {}, e.alloc(4), 0
        env.imp('fopen', fopen, 2, cdecl=True)
        env.imp('fread', fread, 4, cdecl=True)
        env.imp('fwrite', fwrite, 4, cdecl=True)
        env.imp('_stat', lambda p, st: 0 if self._full(p) in self.fs else -1, 2, cdecl=True)       # (DoesFileExist)
        env.imp('_errno', lambda: self.errno, 0, cdecl=True)

        def set_error(n):
            self.last_error = n
            return 0

        def format_message(flags, src, mid, lang, buf, size, args):
            t = {2: PI.NO_FILE, 0x18: OP.BAD_LENGTH}[mid].split(' = ')[1].encode()
            if flags & 0x100:
                p = e.alloc(0x40)
                e.write(p, t + b'\0')
                e.w32(buf, p)
            else:
                e.write(buf, t + b'\0')
            return len(t)
        env.imp('SetLastError', set_error, 1)
        env.imp('GetLastError', lambda: self.last_error, 0)
        env.imp('FormatMessageA', format_message, 7)
        env.imp('LocalFree', lambda p: 0, 1)

    # ------------------------------------------------------------------ the cases
    def run(self, c):
        """A case {seed, tick, now, f274, f278, new_day, user, files {path: bytes}, steps [[op, .., the answers]]} -> [the state
        after each step]."""
        e, out = self.e, []
        self.reset()
        self.clock(c['tick'], c['now'])
        self.mode(c['f274'])
        e.w32(self.shl + 0x30, 1)
        e.w32(EF.G_SSV, e.alloc(0x40))
        e.w32(self.shl + 0x278, c['f278'])
        e.w8(self.shl + 0x2C, 0)
        e.w32(self.shl + 0x35C, c['new_day'])
        e.write(self.shl + 0x240, c['user'].encode('latin-1') + b'\0')
        e.w32(self.shl + 0x4C8, 0x77)
        self.dlgs = e.u32(e.resolve('g_DlgGlobals'))
        self.cwd = ''
        e.write(self.dlgs + 0x168, b'\0\0\0')
        e.write(self.dlgs + 0x173, b'\1\1')
        e.w32(NUM_IMPORTED, 0)
        e.holdrand = c['seed']
        self.log.clear()
        self.fs.clear()
        self.mtime.clear()
        self.real.clear()
        self.open.clear()
        self.fds.clear()
        self.put(c['files'])
        self.done = 0
        if 'TRACE' in os.environ and not hasattr(self, 'last'):
            self.last = self.trace(3000)
        self.out = out
        for step, *a, script in c['steps']:
            self.ui, self.script, self.done = [], list(script), len(out)
            if step == 'load':
                e.call(EF.LOAD_ADOPTED)
                e.w8(self.shl + 0x2C, 1)
            elif step == 'fix':
                e.call(FIX_UP, 0)
            elif step == 'update':
                self.put(a[0])
                e.call(SPY_UPDATE, self.env.cstr('\\Adopted Petz'), this=e.alloc(0x40))
            elif step == 'petz2':                        # path, dog, tell, check
                e.call(IMPORT_2, self.env.cstr(a[0]), self.env.cstr(a[0].split('\\')[-1]), *a[1:])
            elif step == 'dogz':
                self.cwd = a[0].lower()                  # (the file picker's, and the search's)
                e.call(IMPORT_DOG, self.env.cstr(a[0]), a[1])
            elif step == 'catz':
                self.cwd = a[0].lower().rpartition('\\')[0] + '\\'
                e.call(IMPORT_CAT, self.env.cstr(a[0]), a[1])
            out.append(self.result())
        return out

    def put(self, files):
        for n, b in files.items():
            k = n.lower()
            k = '.' + k if k.startswith('\\') else k
            self.fs[k], self.real[k] = b, n.split('\\')[-1]
            if k.endswith('.pet'):
                self.mtime[k] = saved_time(b)

    def raw(self, li, pi):
        """A pet of a Petz II file not yet fixed up, whose PetzInfo::StreamOut would crash: its fields."""
        e = self.e
        at = {k: o for k, o, _ in PF.POD_FIELDS}
        at['f20'] = 0x20
        anc = e.u32(pi + 0x5BBA4)
        v = {k: e.u8(pi + at[k]) if k.startswith('flag') else e.s32(pi + at[k]) for k in OP.V2_FIELDS}
        return raw_state(dict(PF.loadinfo_in(PF.Reader(li[:0x320])), guid=li[0x320:0x330]), v, e.read(pi + 0x50, 0x960),
                         [e.s32(e.u32(pi + 0x9B0) + 0x2C * i + 4) for i in range(9)], e.u32(pi + 0x9BC),
                         list(e.read(pi + 0x9C0, 2)), list(struct.unpack('<14I', e.read(e.u32(pi + 0x5BC04), 56))),
                         list(e.read(pi + 0x5BBA0, 3)), e.s32(pi + 0x5BBBC), e.s32(pi + 0x5BBF0),
                         [e.read_cstr(e.u32(anc + o)) for o in (8, 0xC, 0x10)], e.s32(anc + 0x18), e.read(anc + 0x1C, 16),
                         [e.s32(anc + 0x2C), e.u8(anc + 0x30), e.u8(anc + 0x31)], e.u32(pi + 0x5BB88))

    def result(self):
        e = self.e
        ad = []
        for li, pi in self.adopted():
            ad.append(self.raw(li, pi) if e.u32(pi + 0x5BC04) else (PF.loadinfo_in(PF.Reader(li[:0x330])), EF.parse(self.stream_out(pi))))
        return {'rand': e.holdrand, 'adopted': ad, 'ui': [ui_of(u) for u in self.ui], 'imported': e.u32(NUM_IMPORTED),
                'flags': list(e.read(self.dlgs + 0x168, 3)), 'left': len(self.script), 'f274': e.u32(self.shl + 0x274),
                'files': files_of({(n, self.real.get(n, n)): b for n, b in self.fs.items()})}


NUM_IMPORTED = 0x00643930                                # _theNumImportedPetz
FOLDERS = {'adopted petz': 'store', 'petz missing breedz': 'store_missing', 'invalid petz ii petz': 'store_invalid'}


def raw_state(li, fields, tricks, bio, u9bc, colors, dwords, bools, number, matchmaker, names, time, guid, more, genome):
    return li, {'fields': fields, 'tricks': tricks, 'bio': bio, 'u9bc': u9bc, 'colors': colors, 'dwords': dwords, 'bools': bools,
                'number': number, 'matchmaker': matchmaker, 'names': names, 'time': time, 'guid': guid, 'more': more, 'genome': genome,
                'thumb_ptr': 0, 'dependent_pet': None}


def raw_of(li, p):
    a = p['ancestry']
    return raw_state(li, {k: p['pod'][k] for k in OP.V2_FIELDS}, p['pod']['block_50'], p['pod']['biorhythms'], p['pod']['u9bc'],
                     [p['pod']['colors']['b0'], p['pod']['colors']['b1']], p['v2'], [p['female'], p['neutered'], p['dependent']],
                     p['i5bbbc'], p['i5bbf0'], [a['name'], a['breed'], a['adopter']], a['i18'], a['guid'],
                     [a['i2c'], a['flags'] & 1, a['flags'] >> 1 & 1], 0)


def saved_time(b):
    """PetzInfo+0x48 of a .pet file, which the port has for the file's time (tools/petmodule.py file_time); 0: not readable."""
    try:
        if PF.read_loadinfo(b)['version'] == PF.VERSION2:    # (its picture may be cut short: the pet still loads)
            t = struct.unpack_from('<i', b, 0x320 + 4 * OP.V2_FIELDS.index('time_saved'))[0]
        else:
            t = PF.read_pet(b)['petzinfo']['pod']['time_saved']
    except (ValueError, struct.error, KeyError, IndexError):
        return 0
    return max(0, t)


def files_of(fs):
    """{(path, real name): bytes} -> the three folders' files: Petz 4 ones parsed, others as they are."""
    out = {}
    for (n, real), b in fs.items():
        d = n.split('\\')[-2] if '\\' in n else ''
        if d not in FOLDERS:
            continue
        try:
            pet = PF.read_pet(b)
        except ValueError:
            pet = {'v2_block': b}
        out[d + '\\' + n.split('\\')[-1]] = pet if 'v2_block' not in pet else {'raw': bytes(b)}
    return out


def ui_of(u):
    """A box of the emulator's as `port_ui` says it."""
    if u[0] == 'dialog':
        t = u[2]
        if u[1] == 170:
            return ['dialog', 170, t[0x467]]
        kind, name = t[0x46B].split('|')[:2]
        assert t[0x46B] == '%s|%s|%s|%s' % (kind, name, name, kind) and t[0x46C] == t[0x46D] == '%s|%s|%s' % (name, name, name)
        return ['dialog', u[1], name, kind]
    return u


def port_ui(q):
    if q['kind'] == 'dialog':
        return ['dialog', q['id'], q['name']] + ([q['what']] if 'what' in q else [])
    if q.get('shutoff'):
        return ['shutoff', q['err']]
    return ['message', q['caption'], q['text']]


# ------------------------------------------------------------------------------------------ the port
class PyOld(EF.PyFamily):
    def run_case(self, c):
        import petmodule as PM
        ob, out = self.ob, []
        self.reset(c['seed'], c['tick'], c['now'], c['f274'])
        shl, dlg = ob.shl, ob.dlg
        ob.statics.pop('Vertex4List', None)
        ob.start_pet = lambda b, was_out: None
        shl.f240, shl.f278, shl.f35C, shl.f2C = c['user'], c['f278'], c['new_day'], 0
        dlg.f168 = dlg.f169 = dlg.f16A = 0
        dlg.f173 = dlg.f174 = 1
        ob.requests.clear()
        ob.store_missing, ob.store_invalid, ob.disk = {}, {}, {}
        self.put(c['files'])
        count = [0]
        for step, *a, script in c['steps']:
            self.ui, self.script = [], list(script)

            def act():
                if step == 'load':
                    ob.load_boxes = []
                    PM.load_adopted_pets(ob)
                    yield from ob.show_load_boxes()
                    shl.f2C = 1
                elif step == 'fix':
                    OP.fix_up_v2(ob, False)
                elif step == 'update':
                    self.put(a[0])
                    yield from PI.update_adopted_pets(ob)
                elif step == 'petz2':
                    yield from OP.import_a_petz2(ob, a[0], bool(a[1]), a[2], a[3], count)
                elif step == 'dogz':
                    yield from OP.import_a_dog(ob, a[0], a[1], count)
                elif step == 'catz':
                    yield from OP.import_a_cat(ob, a[0], a[1], count)
            self.seen = len(ob.events)
            self.shelfless(lambda: self.drive(act()))
            out.append(self.result(count[0]))
        del ob.start_pet
        return out

    def drive(self, g):
        def waits():
            self.ui += [['wait', 178, ev[3][0]] for ev in self.ob.events[self.seen:] if ev[2] == 'importWait']
            self.seen = len(self.ob.events)
        again = False
        try:
            q = next(g)
            while True:
                waits()
                if q['kind'] != 'dialog' or not again:       # (OK with nothing chosen: the original's dialog stays up)
                    self.ui.append(port_ui(q))
                a = {'id': 1, 'off': False}
                if q['kind'] == 'dialog':
                    a = self.script.pop(0)
                    again = a == 0
                q = g.send(a)
        except StopIteration:
            waits()

    def put(self, files):
        ob = self.ob
        for n, b in files.items():
            d, _, f = n.rpartition('\\')
            if d.lower() == '\\adopted petz':
                for k in [k for k in ob.store if k.lower() == f.lower()]:
                    del ob.store[k]
                ob.store[f] = b
            else:
                ob.disk[n] = b

    def result(self, imported):
        ob = self.ob
        fs = {('%s\\%s' % (d, n.lower()), n): b for d, s in FOLDERS.items() for n, b in getattr(ob, s).items()}
        ad = [raw_of(e['loadinfo'], e['petzinfo']) if e['petzinfo'].get('v2') is not None else (e['loadinfo'], self.entry_info(e))
              for e in ob.adopted]
        return copy.deepcopy({'rand': self.run.rng.s, 'adopted': ad, 'ui': self.ui, 'imported': imported,
                              'flags': [int(bool(x)) for x in (ob.dlg.f168, ob.dlg.f169, ob.dlg.f16A)], 'left': len(self.script),
                              'f274': ob.shl.f274, 'files': files_of(fs)})


E = 'latin-1'
CATS, DOGS = [n for row in OP.CAT_NAMES for n in row], [n for row in OP.DOG_NAMES for n in row]


class Maker:
    """The made-up files and cases."""

    def __init__(self, rng):
        self.rng = rng

    def base(self, files, steps):
        rng = self.rng
        return {'seed': rng.randrange(1 << 32), 'tick': rng.randrange(1 << 20), 'now': 900000000 + rng.randrange(1 << 25), 'f274': rng.choice((0, 2)),
                'f278': 2, 'new_day': rng.randrange(2), 'user': rng.choice(('Me', 'Ann Other', '')), 'files': files, 'steps': steps}

    def petz2(self, name='Rex', breed=None, dog=None, **kw):
        rng = self.rng
        dog = rng.randrange(2) if dog is None else dog
        breed = breed or rng.choice(DOGS + ['Scottie'] * 4 if dog else CATS)
        t = rng.randrange(1 << 25) + 890000000

        def when():
            return t + rng.choice((0, 0, 5000, 86400, 200000, 900000))
        fields = {'flag_04': rng.randrange(3), 'f08': rng.randrange(1, 4), 'f0c': rng.choice((10, 25)), 'f10': 10, 'f14': rng.randrange(3), 'f18': 10,
                  'neglect_limit': rng.randrange(30, 51), 'f20': rng.choice((0x65, 0x65, 0, 40)), 'f24': 0x65, 'runaway_limit': rng.randrange(20, 101),
                  'flag_2c': rng.choice((0, 0, 1, 256)), 'f4c': rng.choice((0, 1, rng.randrange(1, 0x7FFF)))}
        fields.update({k: when() for k in OP.V2_FIELDS if k.startswith('time')})
        args = dict(flags=rng.choice((0, 1, 0x401, 0x801, 0xC01, 0x1801)), sid=rng.choice((3000, 3001, 2999, -1)), fields=fields,
                    bio=[rng.choice((rng.randrange(101), rng.randrange(101), -5, 300)) for _ in range(9)],
                    tricks=[rng.randbytes(300) for _ in OP.V2_TRICK_ROWS], u9bc=rng.choice((0, rng.randrange(1 << 32))),
                    dwords=[rng.randrange(1 << 32) for _ in range(14)], attitudes=rng.randbytes(5600),
                    thumb=rng.choice((None, EF.picture(rng.randrange(256)))), tail=rng.choice((b'', b'more')))
        if args['sid'] == -1 and t % 3 == 0:                 # (ids below 100: OB-459)
            args['sid'] = t % 101
        args.update(kw)
        return OP.make_v2(name, breed, bool(dog), **args)

    def spoilt(self, b, folder=True):
        """A file with a fault -> (what, the bytes).  In the game's folder none of another version: it would be read as a Petz 4
        file, whose counts are then any number (the original reads on for minutes)."""
        rng = self.rng
        k = rng.randrange(8)
        if k == 5 and folder:
            k = 6
        b = bytearray(b)
        if k == 0:
            return 'short header', bytes(b[:rng.choice((0, 1, 100, 0x31F))])
        if k == 1:
            return 'short block', bytes(b[:rng.choice((0x320, 0x321, 0x84E3))])
        if k == 2:
            b[rng.randrange(2, 0x300)] ^= 1 + rng.randrange(255)
            return 'header changed', bytes(b)
        if k == 3:
            b[rng.randrange(0x320, 0x84E4)] ^= 1 + rng.randrange(255)
            return 'block changed', bytes(b)
        if k == 4:
            return 'half a picture', bytes(b[:0x84E4]) + rng.choice((b'\0', b'\0\0\0\0', struct.pack('<I', 500) + bytes(20)))
        li = PF.read_loadinfo(bytes(b))
        blk = bytes(b[0x320:0x84E4])
        if k == 5:
            li['version'] = rng.choice((0x4D2, 0x3E8, 0))
        elif k == 6:
            li['breed'] = rng.choice((b'Ferret', b'calico', b'', b'Scottish Terrier')).ljust(256, b'\0')
        else:
            li['load_type'] = 1 - li['load_type']
        return ('version', 'breed', 'type')[k - 5], OP.seal_v2(li, blk)

    # ---------------------------------------------------------------- Dogz 1.0, Catz 1.0
    def lnz_text(self, eyelid, balls):
        rng = self.rng
        nl = rng.choice(('\r\n', '\r\n', '\n'))
        rows = ['%d%s' % (c, rng.choice(('', ' ; ball %d' % i, '\t7, 8'))) for i, c in enumerate(balls)]
        parts = ['[256 Eyelid Color]%s%d%s' % (nl, eyelid, nl), '[256 Ball Color]%s%s%s' % (nl, nl.join(rows), nl)]
        if len(rows) == 67 and rng.random() < 0.3:       # (a shorter list must be the last thing read)
            parts.reverse()
        return ('; made up' + nl + '[Ball Size]' + nl + '5' + nl + parts[0] + (nl if rng.random() < 0.5 else '') + parts[1] + '[End]' + nl).encode(E)

    def colors(self, dog):
        rng = self.rng
        n = rng.choice((67, 67, 67, 67, 40, 0))
        breed = [rng.randrange(256) for _ in range(n)]
        mine = list(breed)
        for i in range(n):
            if rng.random() < 0.4:
                mine[i] = rng.randrange(256)
        how = rng.choice(('same', 'late', 'changed', 'changed', 'changed'))
        if how == 'same':
            mine = list(breed)
        if how == 'late' and n > 30:                     # only behind the first quarter
            mine[:20] = breed[:20]
        eyelid = rng.randrange(256)
        return (eyelid, breed), (rng.choice((eyelid, eyelid, rng.randrange(256))), mine)

    def ini(self, sec, rows):
        rng = self.rng
        nl = rng.choice(('\r\n', '\r\n', '\n'))
        rows = list(rows)
        if rng.random() < 0.3:
            rng.shuffle(rows)
        s = rng.choice(('', '; mine' + nl, '[Other]%spetName=No%s' % (nl, nl))) + '[%s]%s' % (rng.choice((sec, sec.lower(), sec)), nl)
        return (s + ''.join('%s%s%s%s' % (k, rng.choice(('=', ' = ')), v, nl) for k, v in rows)).encode(E)

    def old_name(self):
        return self.rng.choice(('Fido', 'Fido', 'Mi ez', 'Fi:do', 'a ?', '  Spot  ', '"Quoted "', 'K\xf6ter', 'x' * 60, '???'))

    def dogz(self):
        """-> the files of a Dogz 1.0 folder, spoilt now and then."""
        rng = self.rng
        row = rng.choice(OP.DOGS_1)
        rows = [('Pet Name', self.old_name()), ('age', rng.choice((1, 5, 40, 90, 0, -20, 'x', '')) if rng.random() < 0.8 else '0x10'),
                ('Your Pet', rng.choice(('C:\\DOGZ\\DATA\\', 'data\\', '\\')) + rng.choice((row[0], row[0].upper())))]
        k = rng.randrange(12)
        if k < 4:
            rows = [r for i, r in enumerate(rows) if i != k] if k < 3 else rows[:2] + [('Your Pet', rng.choice(('mine.lnz', 'c:\\x\\cat.lnz', row[0])))]
        breed, mine = self.colors(True)
        d = 'C:\\Dogz\\'
        out = {d + 'DOGZ.INI': self.ini('Dogz', rows), d + 'saved.lnz': self.lnz_text(*mine), d + 'DATA\\' + row[0]: self.lnz_text(*breed)}
        for n in list(out)[1 if rng.random() < 0.95 else 0:]:
            if rng.random() < 0.15:
                del out[n]
        return d, out

    def catz(self):
        rng = self.rng
        row = rng.choice(OP.CATS_1)
        breed, mine = self.colors(False)
        rows = [('petName', self.old_name()), ('Age1', rng.choice((1, 7, 100, -3))), ('Cat1', 'C:\\CATZ\\' + rng.choice((row[0], row[0].lower()))),
                ('saved Cat 256 color', ' '.join(str(c) for c in mine[1])), ('saved Cat 256 eyelid color', mine[0])]
        k = rng.randrange(14)
        if k < 5:
            del rows[k]
        elif k == 5:
            rows[2] = ('Cat1', 'nothing')
        d = 'C:\\Catz\\'
        out = {d + 'Catz.ini': self.ini('Catz', rows), d + 'PTZFILES\\CAT\\RESOURCE\\' + row[0]: self.lnz_text(*breed)}
        if rng.random() < 0.2:
            out.popitem()
        return d + 'Catz.ini', out

    def cut_case(self):
        """One product installed, files that end in their header behind whole ones (OB-590)."""
        rng = self.rng
        own, files, what = '\\Adopted Petz\\', {}, []
        for n in ('Ann', 'Bea', 'Cis', 'Dot')[:rng.choice((2, 3, 4))]:
            dog = rng.randrange(2)
            b = self.petz2(n, breed=rng.choice(('Mutt', 'Scottish Terrier') if dog else ('Calico', 'Ferret')), dog=dog, sid=3000 + len(files))
            k = rng.choice((None, 0, 0x64, 0x310, 0x311, 0x313, 0x314, 0x31F)) if files or rng.random() < 0.3 else None
            files[own + n + '.pet'] = b if k is None else b[:k]
            what.append('%s %s' % ('dog' if dog else 'cat', 'whole' if k is None else hex(k)))
        late = rng.randrange(2)
        c = self.base({} if late else files, [['load', []], ['fix', []]] + ([['update', files, []]] if late else []))
        c['f278'] = rng.randrange(2)
        return 'cut %s' % what, c

    def case(self, i):
        """The i-th case -> (its name, the case)."""
        rng = self.rng
        kind = i % 6
        own = '\\Adopted Petz\\'
        if kind == 0:                                    # in the folder at the start
            files, what = {}, []
            for n in rng.sample(('Rex', 'Tom', 'Zoe'), rng.choice((1, 1, 2))):
                b = self.petz2(rng.choice((n, 'Other')))
                if rng.random() < 0.35:
                    w, b = self.spoilt(b)
                    what.append(w)
                files[own + n + '.pet'] = b
            c = self.base(files, [['load', []], ['fix', []]])
            c['f278'] = rng.choice((2, 2, 2, 0, 1))
            return 'start %s' % what, c
        if kind == 1:                                    # put there while the game runs
            files = {own + 'Rex.pet': self.petz2('Rex')} if rng.random() < 0.5 else {}
            new, what = {}, []
            for n in rng.sample(('Rex', 'Tom', 'Zoe', 'Kim'), rng.choice((1, 2, 3))):
                b = self.petz2(n)
                if rng.random() < 0.5:
                    w, b = self.spoilt(b)
                    what.append(w)
                new[own + n + '.pet'] = b
            return 'update %s' % what, self.base(files, [['load', []], ['fix', []], ['update', new, []]])
        sex = rng.choice(([1206], [1207], [1208], [1208], [0, 1207], [None]))
        if kind in (2, 3):
            path = 'C:\\Petz II\\Rex.pet'
            b, what = self.petz2('Rex', tail=b'' if rng.random() < 0.8 else bytes(rng.choice((31195, 31196, 40000)))), 'good'
            if rng.random() < 0.4:
                what, b = self.spoilt(b, False)
            files = {path: b}
            for n in ('Rex.pet', 'Rex1.pet'):
                if rng.random() < 0.3:
                    files[own + n] = self.petz2('Rex')
            c = self.base(files, [['load', []], ['fix', []], ['petz2', path, 0, 1, 1, sex], ['update', {}, []]])
            c['f278'] = rng.choice((2, 2, 0, 1))
            return 'Petz II %s' % what, c
        path, files = self.dogz() if kind == 4 else self.catz()
        name = '????' if rng.random() < 0.5 else 'Fido'
        if rng.random() < 0.4:
            files.update({own + n: self.petz2('Fido') for n in ('Fido.pet', 'Rex.pet')})
        return ('Dogz 1.0', 'Catz 1.0')[kind - 4], self.base(files, [['load', []], ['fix', []], [
            ('dogz', 'catz')[kind - 4], path, int(rng.random() < 0.8), sex + [rng.choice((name, 'Fido', 'Rex')), 'Bo', None]]])


def old_from_js(s):
    """A state of tools/emu_family.mjs (Old.state) as PyOld.result gives it."""
    un = base64.b64decode

    def pet(li, p):
        li = PF.loadinfo_in(PF.Reader(un(li)))
        if isinstance(p, str):
            return li, EF.parse(un(p))
        li['guid'] = un(p['guid'])
        p['pod']['block_50'] = un(p['pod']['block_50'])
        p['ancestry'].update({k: un(p['ancestry'][k]) for k in ('guid', 'name', 'breed', 'adopter')})
        return raw_of(li, p)
    return dict(s, adopted=[pet(*x) for x in s['adopted']], files=files_of({(n, n): un(b) for n, b in s['files'].items()}))


def test_oldpets(args, Result, run_js):
    """`--n`: cases (default 60; SEED=n the first, CASES=a,b only these): Petz II files in the folder at the start, put there later and imported, Dogz 1.0 and
    Catz 1.0; a good part of them with a fault."""
    r = Result("the older games' pets")
    n = args.n if args.n != 1000 else 60
    first = int(os.environ.get('SEED', 0))
    w, py, jobs, count = OldWorld(EF.ALL), PyOld(), [], {}
    r.notes.append(readers(w, r, args, run_js))

    def check(name, want, got, steps):
        r.check(len(want) == len(got), '%s: %d | %d states' % (name, len(want), len(got)))
        for k, (x, y) in enumerate(zip(want, got)):
            for q in x:
                r.check(x[q] == y[q], '%s, %s: %s' % (name, steps[k][0], '; '.join(EF.differences(x[q], y[q], q)[:4])))
    only = os.environ.get('CASES')                       # ("78,85": just these)
    for i in [int(x) for x in only.split(',')] if only else [*range(first, first + n), *range(-1 - first - n // 5, -1 - first)]:
        m = Maker(random.Random(i if i >= 0 else 'cut%d' % i))
        name, c = m.case(i) if i >= 0 else m.cut_case()       # (below 0: files cut in their header)
        name = '%d %s' % (i, name)
        try:
            want, dead = EF.canonical(w.run(c)), None
        except EmuError as ex:
            want, dead = EF.canonical(w.out), ex
        got = EF.canonical(py.run_case(c))
        if dead is not None and 'eip=0x004CD918' in str(dead) and c['steps'][w.done][0] in ('fix', 'update') \
                and any(int(li['session_id']) < 100 for li, _p in got[w.done]['adopted']):
            count['ORIGINAL CRASH (OB-459)'] = count.get('ORIGINAL CRASH (OB-459)', 0) + 1
            got, w = got[:w.done], OldWorld(EF.ALL)
        elif dead is not None:
            ex = dead
            raise EmuError('%s, after %d states: %s %s' % (name, w.done, ex, [x for x in w.last() if x.startswith('00')][-12:][::-1] if hasattr(w, 'last') else 'TRACE=1'))
        made = list(py.ob.made)
        check(name, want, got, c['steps'])
        jobs.append((name, want, dict(c, made=made, mem_lnz={n: LZ.MEM_LNZ[n.rsplit('/', 1)[1].upper()] for k in made for n in k.split('|')
                                                                       if n.rsplit('/', 1)[1].upper() in LZ.MEM_LNZ})))
        for u in (u for s in want for u in s['ui']):
            k = '%s %s' % (u[0], u[1] if u[0] != 'message' else repr(u[2][:24]))
            count[k] = count.get(k, 0) + 1
        for x in want[-1]['adopted']:
            count['pets'] = count.get('pets', 0) + 1
    r.notes.append(', '.join('%s: %d' % q for q in sorted(count.items())))
    if args.js:
        b64 = lambda fs: {k: base64.b64encode(v).decode() for k, v in fs.items()}  # noqa: E731
        cases = [dict(c, op='old', files=b64(c['files']), steps=[[b64(x) if isinstance(x, dict) else x for x in s] for s in c['steps']])
                 for _n, _w, c in jobs]
        for (name, want, c), q in zip(jobs, run_js([{'kind': 'family', 'cases': cases}])[0]):
            check(name + ' js', want, EF.canonical([old_from_js(s) for s in q])[:len(want)], c['steps'])
    return r


def readers(w, r, args, run_js):
    """The small readers by themselves: _findNearestRampColor, TranslateBreedName, StripTrailingBlanksAndNonLegalChars, GetDogColor,
    GetCatColor (with ReadLnzColorInfoRaw and ImportPetzIColor), CheckForValidV2Pet's sums aside."""
    e, env, rng, n = w.e, w.env, random.Random(77), max(200, 4 * args.n if args.n != 1000 else 0)
    jobs = []

    def said(what, a, want, got):
        if isinstance(want, dict) and isinstance(got, dict):
            return '%s %s' % (what, '; '.join(EF.differences(want, got, '')[:6]))
        return '%s %r: %r | %r' % (what, a[1:], want if not isinstance(want, dict) else 'colours', got if not isinstance(got, dict) else 'colours')

    def job(what, a, want, got):
        r.check(want == got, said(what, a, want, got))
        jobs.append((what, a, want))
    buf = e.alloc(0x1000)
    for dog, ramp in ((0, 0x0059E148), (1, 0x0059E158)):
        for c in range(256):
            job('ramp', [c, dog], EF.ET.s32(e.call(0x005404E0, c, ramp)), OP.nearest_ramp_color(c, dog))
    for k in range(n):
        dog = rng.randrange(2)
        s = rng.choice(CATS + DOGS + ['Scottie', '', 'Persian '])
        s = rng.choice((s, s.upper().replace('\xc0', '\xe0'), s.lower()))
        if any(ord(c) > 127 for c in s):
            s = rng.choice(CATS + DOGS)
        e.write(buf, s.encode(E) + b'\0')
        e.call(0x0053EEF0, dog, buf)
        job('translate', [dog, s], e.read_cstr(buf).decode(E), OP.translate_breed_name(dog, s))
        s = ''.join(rng.choice('ab  \\/:*?<>|"\xe4.\t') for _ in range(rng.randrange(12)))
        e.write(buf, s.encode(E) + b'\0')
        e.call(0x004165A0, buf)
        job('strip', [s], e.read_cstr(buf).decode(E), OP.strip_name(s))
    shown = 0
    for k in range(n):
        m = Maker(rng)
        dog = k & 1
        path, files = m.dogz() if dog else m.catz()
        w.fs.clear()
        w.put(files)
        low = {q.lower(): b for q, b in files.items()}
        lnz = next((q.split('\\')[-1] for q in files if q.lower().split('\\')[-1] in [x[0].lower() for x in OP.DOGS_1 + OP.CATS_1]), 'none.lnz')
        e.write(buf, bytes(0xA44))
        w.cwd = path.lower().rpartition('\\')[0] + '\\'
        if dog:
            e.call(0x00540B60, env.cstr(lnz), env.cstr('C:\\Dogz\\saved.lnz'), buf)
            got = OP.get_dog_color(low, path.lower(), lnz)
        else:
            e.call(0x00540100, env.cstr(lnz), env.cstr(path), buf)
            got = OP.get_cat_color(low, path, lnz)
        want = None
        if e.u8(buf):
            shown += 1
            want = {'b0': e.u8(buf), 'b1': e.u8(buf + 1), 'u4': e.u32(buf + 4), 'bytes_008': e.read(buf + 8, 0x200),
                    'words_208': list(struct.unpack('<15I', e.read(buf + 0x208, 60))), 'words_244': list(struct.unpack('<512I', e.read(buf + 0x244, 2048)))}
        job('dog' if dog else 'cat', [{q: base64.b64encode(b).decode() for q, b in low.items()}, path.lower(), lnz], want, got)
    if args.js:
        for (what, a, want), got in zip(jobs, run_js([{'kind': 'family', 'cases': [{'op': 'oldreaders', 'jobs': [[q, a] for q, a, _w in jobs]}]}])[0][0]):
            if isinstance(got, dict):
                got['bytes_008'] = base64.b64decode(got['bytes_008'])
            r.check(want == got, 'js ' + said(what, a, want, got))
    return 'readers: %d, coats changed: %d of %d' % (len(jobs), shown, n)


TESTS = {'oldpets': test_oldpets}
