"""petsession of tools/emu_tests.py: whole pets inside a whole session, the original against tools/ and faithful/.

tools/emu_session.py's session (Oberon::InitOberon 0x00549150 with the carrying case, the closets, an area and all toys)
and tools/emu_pet.py's pets, nothing between them replaced: the pets are adopted ones read by PetzInfo::LoadAdoptedPets
0x00554DD0 from .pet files, Sprite_Case::LoadPetz 0x0055E9E0 makes them, they come through the pet door, live, are carried
back or go home, and travel along.  One frame is PetModule::DoDrawFrame 0x0056F3C0 itself.

    python tools/emu_petsession.py [BREED ...] [--n SEEDS] [--seed0 N] [--ticks N] [--mode door,case,...] [--area NAME]
        [--jobs N] [--trace] [--nojs] [-v]

Mode grow: days go by in the session, and between quitting and starting again.  Mode family: a couple besides, which mates: her
pregnancy over days and quits, the birth, the baby growing up.  Mode menu: the case's pet buttons and their menus, runaways.
"""
import json
import os
import random
import re
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import emu  # noqa: E402
import emu_family as F  # noqa: E402
import emu_load  # noqa: E402
import emu_pet as P  # noqa: E402
import emu_session as S  # noqa: E402
import emu_toys as T  # noqa: E402
import petfile as PF  # noqa: E402
import petfudge  # noqa: E402
import shell as SH  # noqa: E402
from emu_toys import G_OBERON  # noqa: E402
from unicorn import UC_HOOK_CODE  # noqa: E402

emu.HEAP_SIZE = 0x0FF00000                               # (what emu_family asks for)
NOW = 900000000 - 57600 + 11 * 3600 - 3                  # time(NULL) at frame 0: 10:59:57
G_VOICE = 0x006419B0
DO_DRAW_FRAME, FRAME_COUNTED = 0x0056F3C0, 0x0056F43B    # +0x360 has just been counted up
PICK_LOAD = 0x0055E620
APP, TIMER_FRAME, NO_PHOTO = 0x00641A38, 0x00473B30, 0x004880F0              # g_PetzApp; +0x10: a frame is being made (g_NoSaveRetryDialog)
BIRTH_DIALOG, GROWING_DIALOG, WINDOZ_MESSAGE, RUNAWAY_PROC = 0x00481800, 0x00480BC0, 0x0054AAB0, 0x00485BF0
RETURN_PET = 0x0047D3A0                                                   # DoReturnPetDialog
RUNAWAY_TEXT, VALIDATE = 0x492, 0x0047DD80                                        # ValidateNewPetName
VK_RETURN = 13
HOST_BREEDS = {'Arabia': ('Dogz/Mutt', 'Catz/Siamese'), 'Gypsy Circus': ('Dogz/Dachshund', 'Catz/Russian_Blue'),
               'Snow Scene': ('Dogz/Sheepdog', 'Catz/Chinchilla_Persian'), 'South Seas Island': ('Dogz/Bulldog', 'Catz/Tabby'),
               'Wild West': ('Dogz/Chihuahua', 'Catz/Alley_Cat')}
AT_HOME = ('Family Room', 'Kitchen', 'Back Yard', 'Clothes Closet', 'Toy Closet')
TRAVEL = tuple(HOST_BREEDS)                              # by their Trn, with a host
# rand() seeds whose first 5..11 draws are all >= 85 of 100: CreateHostCharacter's two 15 % draws pass whatever the area
# drew before them (an op 'seed' of `travel`, both sides alike)
HOST_SEEDS = (26410, 967, 310312, 277395, 1833834, 4396623, 3501495, 7137593, 8305003, 17869595, 31495406, 35678988, 45299010,
              92956468, 23445636, 169418903, 93804363)


class Env(S.SessionEnv):
    def _localtime(self, em, a):                         # (the DLLs' import; UTC, as the port's sessions)
        q = time.gmtime(em.u32(a[0]))
        em.write(self.tm, struct.pack('<9i', q.tm_sec, q.tm_min, q.tm_hour, q.tm_mday, q.tm_mon - 1, q.tm_year - 1900,
                                      (q.tm_wday + 1) % 7, q.tm_yday - 1, 0))
        return self.tm


class World(S.SessionWorld, P.PetWorld):
    """The original's side."""

    def __init__(self, product=2, breeds=()):
        was, S.SessionEnv = S.SessionEnv, Env
        try:
            S.SessionWorld.__init__(self, product)
        finally:
            S.SessionEnv = was
        e, env = self.e, self.env
        for a in self.downloads.areas:
            if a['name'] not in S.EXE:
                env.ensure('Area/' + a['name'].replace(' ', '_'))
        self.breeds = list(breeds)
        for b in self.breeds:
            m = env.module(b)
            if m not in env.dlls:
                env.map_dll(m, F.breed_path(b))
        e.call(F.CFLTCVT_INIT)
        F.FamilyWorld._files(self)
        F.FamilyWorld._windows(self)
        F.FamilyWorld._pictures(self)
        self.mtime, self.found, self.real, self.epoch = {}, [], {}, NOW
        first = e.handlers[e.slot_of['FindFirstFileA']]
        following = e.handlers[e.slot_of['FindNextFileA']]
        songs = [False]

        def find_first(pattern, data):                   # (the Music Box's songs: ToyEnv's list)
            songs[0] = e.read_cstr(pattern).lower().endswith(b'.wav')
            if songs[0]:
                return env._find_first(pattern, data)
            d = e.read_cstr(pattern).decode('latin-1').lower()
            d = d.rsplit('\\', 1)[0] if '\\' in d else self.folder
            kept = self.fs
            self.fs = {n: b for n, b in kept.items() if n.rsplit('\\', 1)[0].lstrip('.') == d.rstrip('\\').lstrip('.')}
            try:
                return first()
            finally:
                self.fs = kept

        def find_next(h, data):
            return env._find_next(h, data) if songs[0] else following()
        self.folder = ''

        def folder(p):
            self.folder = e.read_cstr(p).decode('latin-1').lower()
            return 1
        env.imp('SetCurrentDirectoryA', folder, 1)
        env.imp('FindFirstFileA', find_first, 2)
        env.imp('FindNextFileA', find_next, 2)

        def clock(p):
            t = self.epoch + env.ticks * 30 // 1000
            if p:
                e.w32(p, t)
            return t
        env.imp('time', clock, 1, cdecl=True)
        env.imp('CreateDirectoryA', lambda n, sec: 1, 2)
        self._shell()

        load = env._load_library

        def load_library(em, a):
            path = em.read_cstr(a[0]).decode('latin-1').replace('/', '\\')
            base, ext = os.path.splitext(path.split('\\')[-1])
            k = {'.cat': 'Catz/', '.dog': 'Dogz/'}.get(ext.lower())
            return env.module(k + base.replace(' ', '_')) if k else load(em, a)
        self._patch(e.resolve(emu_load.LOAD_AND_CHECK_LIBRARY), load_library, 4)
        e.call('SBehaviorRegistry::Initialize')          # the application's start: the goals, plans and states
        e.write(F.PETZ, struct.pack('<3I', e.alloc(0x430 * len(self.breeds)), 0, len(self.breeds)))
        for b in self.breeds:
            path = env.cstr('\\Resource\\%s\\%s' % (b.split('/')[0], os.path.basename(F.breed_path(b))))
            e.call('XDownload::GetLoadInfoFromDLL', F.PETZ, int(b.startswith('Dogz')), path)
        assert e.u32(F.PETZ + 4) == len(self.breeds)
        e.w32(self.shl + 0x2CC, e.alloc(0x100))          # the force feedback mouse's object, silent
        self._patch(0x004CB9F0, lambda em, a: 0, 1)
        e.write(0x0054B3B0, bytes(e.pe.read_va(0x0054B3B0, 5)))              # PushEventToAllPetz: the real one
        e.write(0x00529AC0, bytes(e.pe.read_va(0x00529AC0, 5)))              # CreateHostCharacter: the real one
        v = e.alloc(0x40)                                # VOICE: nobody speaks
        e.w32(v + 0xC, 0xFFFFFFFF)
        e.w32(G_VOICE, v)
        self.module_this = e.alloc(0x40)
        self._rand()
        self.pets, self.kinds, self.toy, self.width = [], [], '', P.widths(e)
        e.uc.hook_add(UC_HOOK_CODE, self._pushed, begin=0x0049BD30, end=0x0049BD30)
        e.uc.hook_add(UC_HOOK_CODE, self._pet_made, begin=0x0054CF90, end=0x0054CF90)
        e.uc.hook_add(UC_HOOK_CODE, self._counted, begin=FRAME_COUNTED, end=FRAME_COUNTED)
        self.reached = {}
        self.saved = None

    def _shell(self):
        """What the shell around the frame needs: files moved, menus, message boxes, dialogs, their answers at once."""
        e, env = self.e, self.env
        self.ui, self.menu, self.last_error, self.items, self.births = [], None, 0, [], 0

        def full(p):
            n = e.read_cstr(p).decode('latin-1').lower().replace('/', '\\')
            return '.' + n if n.startswith('\\') else n

        def move(a, b):
            name, (a, b) = e.read_cstr(b).decode('latin-1').split('\\')[-1], (full(a), full(b))
            self.last_error = 2 if a not in self.fs else 0xB7 if b in self.fs else 0
            if self.last_error:
                return 0
            self.fs[b], self.real[b], self.mtime[b] = self.fs.pop(a), name, self.mtime.pop(a, 0)
            return 1

        def format_message(flags, src, mid, lang, buf, size, args):
            t = {2: 'The system cannot find the file specified.\r\n'}[mid].encode()
            e.write(buf, t + b'\0')
            return len(t)
        env.imp('MoveFileA', move, 2)
        env.imp('GetLastError', lambda: self.last_error, 0)
        env.imp('FormatMessageA', format_message, 7)

        def message(h, text, cap, style):
            self.ui.append(['message', e.read_cstr(cap).decode('latin-1'), e.read_cstr(text).decode('latin-1')])
            return 1
        env.imp('MessageBoxA', message, 4)
        env.imp('GetMenuItemCount', lambda m: len(self.items), 1)

        def create_menu():
            self.items = []
            return 1

        def insert(menu, at, by, info):
            _size, _mask, _type, state, wid, _sub, _on, _off, data, text = struct.unpack('<10I', e.read(info, 40))
            self.items.insert(at, [wid, e.read_cstr(text).decode('latin-1'), int(bool(state)), data])
            return 1
        env.imp('CreatePopupMenu', create_menu, 0)
        env.imp('InsertMenuItemA', insert, 4)

        def track(em, a):                                # WinMenu::PFTrackPopupMenu: up until the user picks (op choose)
            self.menu = 'pets' if self.items else 'other'
            if self.menu == 'pets':
                self.ui.append(['menu'] + self.items)
            return 1
        self._patch(0x00477CD0, track, 7)
        env.imp('TrackPopupMenu', lambda *a: setattr(self, 'menu', 'other') or 1, 7)
        self._patch(0x00552CE0, lambda em, a: 0, 1)      # PetzIcons::GetIcon
        self._patch(0x00434FD0, lambda em, a: 0, 0)      # XDib::GetBitmap
        self._patch(NO_PHOTO, lambda em, a: 0, 1, 'cdecl')
        self._patch(0x0047DB30, lambda em, a: em.reg('ecx'), 0)                     # AdoptFonts::Init
        self._patch(0x00472BC0, self._prepare, 1)        # PetzApp::PrepareDrawFrame
        for n in ('XDrawPort::OpenScreenDrawPort', 'XDrawPort::CloseScreenDrawPort'):
            self._patch(e.resolve(n), lambda em, a: 0, 0, 'cdecl')
        # DialogBoxParamA: `asked` (what the user types); 1: the proc's WM_INITDIALOG, for the runaway's text; 2: the proc's
        # ValidateNewPetName, asked again while it refuses; the answer
        asked, answer = e.stub(self._asked, 2, 'stdcall'), e.stub(lambda em, a: self.answer, 0, 'stdcall')
        at = e.alloc(0x60)
        call = lambda pos, to: b'\xE8' + struct.pack('<i', to - at - pos - 5)     # noqa: E731
        out = b'\x55\x89\xE5'                            # push ebp; mov ebp, esp
        again = len(out)
        out += b'\xFF\x75\x18\xFF\x75\x0C'              # push [lParam]; push [template]
        out += call(len(out), asked)
        out += b'\x85\xC0\x74\x24\x83\xF8\x02\x74\x0F'  # test eax, eax; je done; cmp eax, 2; je valid
        out += b'\xFF\x75\x18\x6A\x00\x68\x10\x01\x00\x00\x6A\x01\xFF\x55\x14'[:12] + b'\xFF\x55\x14'
        out += b'\xEB\x00'                               # jmp done
        jmp = len(out) - 1
        valid = len(out)
        out += b'\xFF\x75\x18\x6A\x01'                  # push [lParam]; push 1
        out += call(len(out), VALIDATE)
        out += b'\x83\xC4\x08\x84\xC0\x74'              # add esp, 8; test al, al; je again
        out += struct.pack('b', again - len(out) - 1)
        done = len(out)
        out = bytearray(out)
        je = out.index(b'\x85\xC0\x74') + 2
        out[je + 1], out[je + 6], out[jmp] = done - je - 2, valid - je - 7, done - jmp - 1
        out = bytes(out) + call(done, answer) + b'\x5D\xC2\x14\x00'
        e.write(at, out)
        env.imp('DialogBoxParamA', lambda *a: 0, 5)
        for iat, (_d, n) in e.img.imports.items():
            if n == 'DialogBoxParamA':
                e.w32(iat, at)
        import dlgres
        text = next(q['text'] for q in dlgres.load_dialog(180)['items'] if q['id'] == RUNAWAY_TEXT)
        env.imp('GetDlgItemTextA', lambda h, i, buf, n: e.write(buf, text.encode('latin-1') + b'\0') and 0 or len(text), 4)
        env.imp('SetDlgItemTextA', lambda h, i, p: self.ui[-1].append(e.read_cstr(p).decode('latin-1')) or 1, 3)

    def _asked(self, em, a):
        """A dialog comes up: what the user does in it, as its proc leaves it; -> whether its proc makes its text."""
        tid = a[0] & 0xFFFF
        q, self.answer = answer_to(tid, self), 1
        if q:
            em.write(em.resolve('g_DlgPetName'), q[0].encode() + b'\0')
            em.write(self.shl + 0x240, q[1].encode() + b'\0')
        self.ui.append(['dialog', tid])
        return 1 if tid == 180 else 2 if q else 0

    def _prepare(self, em, a):
        e, shl = self.e, self.shl
        up = not (e.u32(shl + 0x4D8) or e.u8(shl + 0x4DC))
        self.lb = [int(up and self.down)] + self.lb[:9]
        self.rb = [int(up and self.rdown)] + self.rb[:9]
        self.cur = [self.at] + self.cur[:9]
        e.write(shl + 0x2DA, bytes(self.lb))
        e.write(shl + 0x2D0, bytes(self.rb))
        e.write(shl + 0x2F8, struct.pack('<20i', *[c for p in self.cur for c in p]))
        e.w8(shl + 0x2EE, int(up and self.ldbl))
        e.w8(shl + 0x2E4, int(up and self.rdbl))
        self.ldbl = self.rdbl = 0
        return 0

    def posted(self):
        """WM_USER 0x864 / 0x865 come round before the next timer message."""
        for a in [x for x in self.log if x[0] == 'post' and x[1] in (0x864, 0x865)]:
            self.log.remove(a)
            self.e.call(BIRTH_DIALOG if a[1] == 0x864 else GROWING_DIALOG, a[2])

    def command(self, i):
        """WM_COMMAND to the window: Oberon::HandleWindozMessage."""
        self.e.call(WINDOZ_MESSAGE, 1, 0x111, i, 0, self.buf, this=G_OBERON)

    def reach(self, va, name):
        """Counts how often the instruction at va runs (`self.reached`)."""
        def hit(uc, a, n, _):
            self.reached[name] = self.reached.get(name, 0) + 1
        self.reached[name] = 0
        self.e.uc.hook_add(UC_HOOK_CODE, hit, begin=va, end=va)

    def _pet_made(self, uc, a, size, _):                 # PetSprite::InitPetSprite
        p = self.e.reg('ecx')
        self.names[p] = 'pet%d' % len(self.pets)
        self.pets.append(p)

    def _counted(self, uc, a, size, _):
        self.n = self.e.u32(self.shl + 0x360)
        self.env.now, self.env.ticks = T.clock_at(self.n), self.n

    def start(self, c, shl, again=None):
        """The process from LoadGlobals on: `c` the case, `shl` what the registry gave the port's ShlGlobals; `again`
        (seed, time(NULL)): the next session, from what the last one's `quit` left on the disk and in the registry."""
        e = self.e
        self.exe = bool(c.get('exe'))                    # the areas inside the exe: tools/emu_petexe.py
        inst = dict(self.inst) if again else {k.encode(): S.pack(k, v) for k, v in c['registry'].items()}
        seed, self.epoch = again or (c['seed'], NOW)
        self.reset()
        self.names.clear()                               # (the last session's case, cursor and g_EmptySprite)
        self.inst.update(inst)
        self.list_of_dlls(S.AREAS, 1, [q for q in self.downloads.areas if q['name'] in S.FIXED + tuple(c['areas'])])
        self.log, self.toys, self.pets, self.asked = [], [], [], []
        self.ui, self.menu, self.items = [], None, []
        if not again:
            self.births = 0
        self.lb, self.rb, self.cur = [0] * 10, [0] * 10, [(0, 0)] * 10
        self.down = self.rdown = self.ldbl = self.rdbl = 0
        self.at, self.keys, self.n, self.shown = (0, 0), set(), 0, 0
        self.env.keys_down.clear()
        self.env.now, self.env.ticks = T.clock_at(0), 0
        g = self.shl
        e.write(g + 0x2C, b'\0\0')                      # init not done; no shutdown
        e.w8(g + 0x2B, 0)
        e.w8(g + 0x1C, shl.f1C)
        e.w32(g + 0x274, 2)
        # LoadGlobals' tail 0x004545D8..0x0045461D: a new day when localtime's tm_yday is another
        last = struct.unpack('<I', self.inst.get(b'Time Last Launched', struct.pack('<I', self.epoch)))[0]
        e.w32(g + 0x35C, int(time.gmtime(last).tm_yday != time.gmtime(self.epoch).tm_yday))
        self.inst[b'Time Last Launched'] = struct.pack('<I', self.epoch)
        for o, v in ((0x20, shl.f20), (0x24, shl.f24), (0x350, shl.f350), (0x37C, shl.f37C)):
            e.w32(g + o, v)
        for o, v in ((0x240, shl.f240), (0x388, shl.f388)):
            e.write(g + o, v.encode('latin-1') + b'\0')
        e.write(g + 0x348, struct.pack('<2h', *shl.f348))
        e.w32(g + 0x360, 0)
        e.w32(g + 0x364, 0)
        e.w32(g + 0x368, 210)                            # (the ctor's: not a first run)
        e.w8(g + 0x386, shl.f386)
        e.holdrand, e.rand_calls = seed, 0
        d = '.\\adopted petz\\'
        e.write(APP, bytes(0x30))
        e.w32(APP + 0xC, 2)
        e.w32(APP + 0x1C, self.module_this)
        e.w32(APP + 0x20, e.alloc(0x100))                # the CommandList: data, count, cap
        e.w32(APP + 0x28, 16)
        if not again:
            self.fs.clear(), self.mtime.clear(), self.real.clear()
            for n, b in c['files'].items():
                self.fs[d + n.lower()], self.mtime[d + n.lower()], self.real[d + n.lower()] = b, NOW - 86400, n
            for n, b in c.get('runaway', {}).items():
                self.fs['.\\runaway petz\\' + n.lower()] = b
        e.call(F.LOAD_ADOPTED)
        self.building = True
        e.call(S.INIT_OBERON, this=G_OBERON)
        self.building = False
        e.w8(g + 0x2C, 1)
        dlg = e.u32(T.G_DLG)
        e.w32(dlg + 0x34, 0)
        e.w8(dlg + 0x167, 1)
        self.named()

    def input(self, op):
        if op[0] == 'load':                              # the case's menu for its free button: WM_COMMAND
            if self.e.call(PICK_LOAD, this=self.case) & 0xFF:
                self.command(op[1])
                self.posted()
        elif op[0] == 'choose':                          # WinMenu::EndMenu 0x00477EF0
            self.menu = None
            self.e.w8(self.shl + 0x4DC, 0)
            if op[1] is not None:
                self.command(op[1])
                self.posted()
        elif op[0] == 'mate':
            self.mated = self.e.call(F.PET_MATE, self.pets[op[1]], self.pets[op[2]]) & 0xFF
        elif op[0] == 'lovers':                          # (tools/emu_birth.py)
            for a, b in ((op[1], op[2]), (op[2], op[1])):
                p, q = self.pets[a], self.pets[b]
                self.v(p, 0x750, q)
                self.e.call('Personality::SetTemporaryAffinity', q + 0x39B8, self.e.alloc_words([2, 4]), this=self.e.u32(p + 0x4BDC))
        elif op[0] == 'lose':                            # the pet's file deleted outside the game
            self.fs.pop('.\\adopted petz\\' + op[1].lower(), None)
        elif op[0] == 'return':                          # the Petz menu's Return Petz
            self.e.call(RETURN_PET, op[1])
            self.posted()
        elif op[0] == 'seed':
            self.e.holdrand = op[1]
        elif op[0] == 'later':                           # that many frames gone by: timeGetTime, time, g_ShlGlobals+0x360
            self.n = self.e.u32(self.shl + 0x360) + op[1]
            self.e.w32(self.shl + 0x360, self.n)
            self.env.now, self.env.ticks = T.clock_at(self.n), self.n
        elif op[0] == 'date':                            # the machine's clock put on, or the machine asleep: time(NULL) alone
            self.epoch += op[1]
        elif op[0] == 'older':                           # HandleBiorhythms 0x004BB8CB: the next frame is six years on
            self.e.w32(self.pets[op[1]] + 0x3E40, P.AGE_WRAP - 1)
        else:
            super().input(op)

    def quit(self):
        """PetzApp::Cleanup 0x00472560 (the dialogs' and the screen saver's globals left out); -> the .pet files."""
        e = self.e
        e.call('CShlGlobals::SaveGlobals', this=self.shl)
        e.call('PetzInfo::SaveAdoptedPets')
        e.call('PetzApp::DontSavePetsInPetSpriteDestructor')
        e.w8(self.shl + 0x2D, 1)
        e.call(0x00549AF0, this=G_OBERON)                # KillOberon
        self.log = []
        return self.files()

    def files(self, folder='adopted petz'):
        d = '.\\%s\\' % folder
        return {self.real.get(n, n.split('\\')[-1]): bytes(b) for n, b in self.fs.items() if n.startswith(d) and n.endswith('.pet')}

    def tick(self):
        """PetzApp_TimerFrame: PrepareDrawFrame, PetModule::DoDrawFrame, HandleShlRequests."""
        self.asked = []
        self.e.call(TIMER_FRAME, this=APP)

    def field(self, p, off, like):
        if off == 0x367C and isinstance(like, list) and like[1:] == [None]:
            return like
        return T.ToyWorld.field(self, p, off, like)

    def where(self, a):
        return S.SessionWorld.where(self, a)

    def names_in(self, lst):
        return [n for n in S.SessionWorld.names_in(self, lst) if n[:2] != 'pt']          # (a pet's own three points)

    def state(self, like):
        e = self.e
        for k, p in enumerate(self.pets):
            if p not in self.freed:
                for off, n in ((0x4AE0, 'pt4AE0'), (0x4AF0, 'pt4AF0'), (0x4B00, 'pt4B00')):
                    self.names[e.u32(p + off)] = n if not k else '%s.%d' % (n, k)
        d = S.SessionWorld.state(self, like)
        d['pets'] = {}
        for n, q in like['pets'].items():
            k = int(n[3:])
            p = self.pets[k] if k < len(self.pets) else None
            d['pets'][n] = None if p is None or p in self.freed else {} if q is None else dict(self.pet_state(p, q), host=self.host_of(p))
        for q in d['pets'].values():                     # (QueryPerformanceCounter's low dword: set or not)
            if q:
                q['pi.f9BC'] = int(q['pi.f9BC'] != 0)
        d['n_pets'] = len(self.pets)
        d['shell'] = [e.s32(self.shl + 0x4D8), e.u8(self.shl + 0x4DC), e.s32(e.u32(T.G_DLG) + 0x34)]
        d['ui'], self.ui = self.ui, []
        k = e.u32(F.ADOPTED_LI + 4)
        d['adopted'] = [[e.s16(q), e.read_cstr(q + 2).decode('latin-1')] for q in (e.u32(F.ADOPTED_LI) + 0x430 * i for i in range(k))]
        h = e.u32(T.G_HART)
        d['hart'] = [e.s32s(h + 0x140, 4), e.s32(h + 0x3C84), e.s32(h + 0x3C78)]
        c = self.case
        door = e.u32(c + 0x3D40)
        d['door'] = {'pets': [self.name(p) for p in self.ptrs(door + 0x3430) if p], 'locked': e.u8(door + 0x3C6E), 'hold': e.u8(door + 0x3C6D),
                     'slots': [self.name(e.u32(c + o)) for o in (0x3D18, 0x3D28)], 'pick': e.s32(c + 0x3D2C),
                     'shl': [e.s32(self.shl + o) for o in (0x360, 0x364, 0x368)] + e.s16s(self.shl + 0x348, 2)}
        return d

    def host_of(self, p):
        """The Host the pet is in (+0x3B68)."""
        h = self.e.u32(p + 0x3B68)
        for n, a in self.areas.items():
            if a == h:
                return n
        return self.name(h)


# ------------------------------------------------------------------ the Python port
class Port(S.PySide, P.PetSide):
    def __init__(self, area, product=2):
        S.PySide.__init__(self, area, product)
        self.pets, self.pushes, self.log, self.asked, self.tracing = [], [], [], [], False

    def start(self, c, again=None):
        """`again` (seed, time(NULL), registry, files): the next session."""
        seed, now, reg, store = again or (c['seed'], NOW, c['registry'], c['files'])
        import mice
        import oberon as OB
        import petbrain as PB
        import petinit
        import sceneanim as SA
        import voice
        side, self.toys, self.freed = self, [], []
        self.pets, self.pushes, self.log, self.asked = [], [], [], []
        mice.init_pet_module = lambda ses, reseed: setattr(ses, 'mice', [])
        voice.init_voice = lambda ob, warn=False, engine=None: None

        def real(o, name):
            f = getattr(o, name)
            return getattr(f, '__wrapped__', f)

        def wrap(o, name, make):
            f = real(o, name)
            g = make(f)
            g.__wrapped__ = f
            setattr(o, name, g)

        def making_toy(f):
            def init_toy(run, t, first=True):
                side.toys.append(t)
                return f(run, t, first)
            return init_toy

        def making_pet(f):
            def finish(np, b):
                f(np, b)
                side.pets.append(b)
            return finish

        def pushing(f):
            def push_event(b, e, s1, s2):
                side.pushes.append(['push', b, e, s1, s2])
                return f(b, e, s1, s2)
            return push_event
        def giving(f):
            def give_gift(*a):
                side.gifts += 1
                return f(*a)
            return give_gift
        side.gifts = side.gifts if again else 0
        import hostchar
        wrap(hostchar, 'give_gift', giving)
        wrap(SA.SceneRun, 'init_toy', making_toy)
        wrap(petinit.NewPet, 'finish', making_pet)
        wrap(PB.Brain, 'push_event', pushing)

        def telling(f):                                  # (the port's events reach its pets through them)
            def event(run, p, what, *a):
                side.log.append((p, what, a))
                return f(run, p, what, *a)
            return event
        wrap(SA.SceneRun, 'event', telling)
        wrap(OB.Oberon, 'event', telling)
        SA.SceneRun.sound = lambda run, p, idx, *a: side.log.append((p, 'sound', (idx,) + a))

        class Rng(OB.MsvcRand):
            draws = 0

            def rand(self):
                self.draws += 1
                side.asked.append(side.callers() if side.tracing else None)
                return super().rand()
        was, OB.MsvcRand = OB.MsvcRand, Rng
        try:
            self.ob = OB.Oberon(seed, registry=SH.Registry(dict(reg)), product=self.product,
                                only=set(S.FIXED) | set(c['areas']), stage=None, now=now, store=dict(store), desktop=c.get('desktop'))
        finally:
            OB.MsvcRand = was
        self.ob.shl.f385 = 0
        self.ob.do_photo_dialog = lambda kind: None      # (none here)
        self.ob.shl.f4D8 = self.ob.dlg.f34 = 0
        self.ui = []
        if again:
            self.ob.dlg_pet_name = self.typed            # (g_DlgPetName is not written before a dialog's OK)
        else:
            self.births, self.typed = 0, ''
            self.ob.store_runaway, self.ob.store_returned = dict(c.get('runaway', {})), {}
        for r in self.ob.runs() + [self.ob.crib_run]:
            r.clock = self.ob.wall_clock

    def tick(self):
        self.asked = []
        self.ob.timer_frame()
        self.shell()

    def shell(self):
        """The boxes and dialogs that are up, answered at once; a menu stays."""
        ob = self.ob
        while True:
            ob.dispatch_posted()
            q = ob.ui
            if q is None or q['kind'] == 'menu':
                if q is not None and not getattr(self, 'menu_seen', False) and 'icon' in (q['items'] or [{}])[0]:
                    self.ui.append(['menu'] + [[i['id'], i['text'], int(i['disabled']), i['icon']] for i in q['items']])
                self.menu_seen = q is not None
                return
            if q['kind'] == 'message':
                self.ui.append(['dialog', 0xB0] if q.get('shutoff') else ['message', q['caption'], q['text']])
                ob.answer(None)
                continue
            assert q['kind'] == 'dialog', q
            a = answer_to(q['id'], self)
            self.ui.append(['dialog', q['id']])
            if q['id'] == 180:
                import dlgres
                t = next(i['text'] for i in dlgres.load_dialog(180)['items'] if i['id'] == RUNAWAY_TEXT)
                self.ui[-1].append(t % (q['name'], q['breed'], q['name'], q['name']))
            if a:
                self.typed = a[0]
            ob.answer(a or True)

    def input(self, op):
        if op[0] == 'load':
            ob = self.ob
            if ob.case.pick_load_petz():
                ob.start_task(ob.wm_command(op[1]))
                self.shell()
        elif op[0] == 'choose':
            self.ob.answer(op[1])
            self.menu_seen = False
            self.shell()
        elif op[0] == 'mate':
            import breeding
            self.mated = int(breeding.mate(self.pets[op[1]], self.pets[op[2]], self.ob.time_now()))
        elif op[0] == 'lovers':
            for a, b in ((op[1], op[2]), (op[2], op[1])):
                p, q = self.pets[a], self.pets[b]
                p.set_fresh_pet_affinity(q.sprite)
                p.set_temporary_affinity(q.sprite, [2, 4])
        elif op[0] == 'lose':
            self.ob.store.pop(op[1], None)
        elif op[0] == 'return':
            import petmodule as PM
            self.ob.start_task(PM.return_pet(self.ob, op[1]))
            self.shell()
        elif op[0] == 'seed':
            self.run.rng.s = op[1]
        elif op[0] == 'later':
            ob = self.ob
            ob.tick = ob.shl.f360 = ob.tick + op[1]
            for r in ob.runs() + [ob.crib_run]:
                r.tick = ob.tick
        elif op[0] == 'date':
            self.ob.now += op[1]
        elif op[0] == 'older':
            self.pets[op[1]].f3E40 = P.AGE_WRAP - 1
        else:
            S.PySide.input(self, op)

    def name(self, x):
        if x is petfudge.EMPTY_STAND_IN:
            return None
        for i, b in enumerate(self.pets):
            if x is b.sprite or x is b or x is b.pet or isinstance(x, str) and x == b.sprite['id']:
                return 'pet%d' % i
            if hasattr(x, 'token') and x in (b.f4AE0, b.f4AF0, b.f4B00):
                return x.name if not i else '%s.%d' % (x.name, i)
        return S.PySide.name(self, x)

    def is_freed(self, b):
        return bool(getattr(b, 'freed', False))

    def host_of(self, b):
        ob = self.ob
        if b in ob.case.door.inside:
            return 'door'
        if any(b.sprite is q for q in ob.crib):
            return 'Crib'
        for a in ob.areas:
            if a.run is not None and any(b.sprite is q for q in a.run.area):
                return a.name
        h = b.sprite['vars'].get('host_pet') or getattr(b, 'host', None)      # (the sprite's, when one carries it)
        return self.name(h) if h is not None else None

    def state(self):
        d = S.PySide.state(self)
        ob = self.ob
        d['pets'] = {'pet%d' % i: None if self.is_freed(b) else dict(self.pet_state(b), host=self.host_of(b)) for i, b in enumerate(self.pets)}
        for q in d['pets'].values():
            if q:
                q['pi.f9BC'] = int(q['pi.f9BC'] != 0)
        d['n_pets'] = len(self.pets)
        d['shell'] = [int(ob.shl.f4D8), int(ob.shl.f4DC), ob.dlg.f34]
        d['ui'], self.ui = self.ui, []
        d['adopted'] = [[e['id'], bytes(e['loadinfo']['name']).split(b'\0')[0].decode('latin-1')] for e in ob.adopted]
        d['hart'] = [list(ob.hart.s['rect']), ob.hart.countdown, ob.hart.state]
        c = ob.case
        d['door'] = {'pets': [self.name(b) for b in c.door.inside], 'locked': int(c.door.locked), 'hold': int(c.door.hold),
                     'slots': [self.name(b) for b in c.pick_slots], 'pick': c.pick,
                     'shl': [ob.shl.f360, ob.shl.f364, ob.shl.f368] + list(ob.shl.f348)}
        import copy
        return copy.deepcopy(d)

    def events(self):
        """The sounds and what was told to the pets, in the recorder's words."""
        self.gone()
        out = []
        for who, what, a in self.log:
            who = self.name(who)
            if what == 'sound':
                a = list(a) + [False, 100, 0, 0][len(a) - 1:]
                out.append(['sound', who or 'prop'] + [int(x) for x in a])
            elif what == 'sound_global':
                out.append(['global', a[0]])
            elif what == 'sound_file':
                out.append([what, who, a[0].split('/')[-1]] + list(a[1:]))
            elif what in ('cursor.playSoundIndex', 'cursor.sound'):
                out.append(['sound', 'cursor', a[0], 0, 100, 0, 0])
            elif what in ('sound_stop', 'stopSound'):
                out.append(['stop'])
            elif what == 'XSoundStopAll':
                out.append(['stopall'])
            elif what in ('sound_stop_all', 'sound_stop_mine'):
                out.append([what.replace('sound_', '').replace('_', '')])
        out += [['push', self.name(b), e, P.unborn(self.name(s1)), P.unborn(self.name(s2))] for _, b, e, s1, s2 in self.pushes]
        self.log, self.pushes = [], []
        return out


# ------------------------------------------------------------------ the pets
_FILES = {}


def answer_to(tid, side):
    """What the user types into a dialog: Ann, which is taken, then Kit2; Ann, Kit4 .."""
    if tid not in (188, 187):
        return None
    side.births += 1
    return ['Ann' if side.births % 2 else 'Kit%d' % side.births, 'Me']


def pet_file(breed, sid, name, age, seed, neglect=None, sex=None):
    """A pet adopted a day ago, as a .pet file: the port makes it (`petnew` has them equal to the original's)."""
    k = breed, sid, name, age, seed, neglect, sex
    if k not in _FILES:
        py = _FILES.get('maker') or _FILES.setdefault('maker', F.PyFamily())
        import adoption as AD
        rng = random.Random('%s %d' % (breed, seed))
        py.reset(rng.randrange(1 << 32), rng.randrange(1 << 20), NOW - 86400, 0)
        b = py.new(breed)
        d = F.parse(F.pack(py.info(b)))
        dl = next(x for x in py.ob.downloads.petz if x['module'] == breed)
        li = dict(AD.make_loadinfo(dl, dl['id']), version=PF.VERSION3, session_id=sid, name=name.encode().ljust(256, b'\0'), guid=F.guid(sid))
        d['ancestry'].update(guid=F.guid(sid), name=name.encode())
        d['pod'].update(time_saved=NOW - 7200)
        d['pod']['biorhythms'][8] = age
        if sex is not None:
            d.update(female=sex, neutered=0)
        if neglect is not None:                          # and not played with nor fed for some days
            d['pod']['biorhythms'][7] = neglect
            for f in ('time_30', 'time_38', 'time_44'):
                d['pod'][f] = NOW - 5 * 86400
        _FILES[k] = PF.write_pet(PF.seal({'loadinfo': li, 'petzinfo': d, 'magic': PF.MAGIC15F, 'thumbs': [F.picture(sid)]}))
    return _FILES[k]


# ------------------------------------------------------------------ the user
def clamp(p):
    return [min(1000, max(5, int(p[0]))), min(740, max(5, int(p[1])))]


def user(py, c, s, rng):
    """What the user does before the tick to come: -> [ops]."""
    ob = py.ob
    pets = [b for b in py.pets if not py.is_freed(b) and any(b.sprite is q for q in py.run.area)]
    toys = [t for t in py.run.area if any(t is x for x in py.toys)]
    s['wait'] -= 1
    do = s['do']
    if ob.ui is not None:                                # a menu is up
        s['menu'] = s.get('menu', rng.choice((1, 3, 12))) - 1
        if s['menu'] > 0:
            return [['move'] + s['at']]
        del s['menu']
        free = [i['id'] for i in ob.ui['items'] if 'icon' in i and not i['disabled']]
        pick = rng.choice(free) if free and rng.random() < 0.85 else None
        gone = [e['name'] + '.pet' for e in ob.adopted if e['id'] == pick and e['name'] + '.pet' in ob.store]
        if c['mode'] == 'menu' and gone and rng.random() < 0.4:                    # his file was deleted outside the game
            return [['lose', gone[0]], ['choose', pick]]
        return [['choose', pick]]
    if do == 'rest':
        s['goto'] -= 1
        if s['goto'] <= 0 and c['goes']:
            s['goto'] = rng.choice((40, 90, 150))
            return [['goto', rng.choice([n for n in c['goes'] if n not in (ob.current.name, ob.current.name + 'Trn')])]]
        if s['wait'] > 0:
            return [['move'] + s['at']]
        out = {b.pet_id for b in py.pets if not py.is_freed(b)}
        home = [q['id'] for q in ob.adopted if q['id'] not in out]
        w = c['wish']
        kinds = [(w.get('rest', 2), 'rest')]
        if pets:
            kinds += [(w.get('pet', 1), 'pet'), (w.get('hold', 1), 'hold'), (w.get('door', 1), 'door'), (w.get('edge', 1), 'edge'), (w.get('case', 1), 'case')]
        if toys:
            kinds.append((w.get('toy', 1), 'toy'))
        if home:
            kinds.append((w.get('load', 2), 'load'))
        if c['mode'] == 'menu':
            kinds.append((16, 'button'))
        n = rng.uniform(0, sum(k for k, _ in kinds))
        for k, do in kinds:
            n -= k
            if n <= 0:
                break
        s['do'], s['who'] = do, rng.choice(pets) if pets else None
        if do == 'button':
            s['at'] = s['to'] = P.inside(ob.case.buttons[rng.choice((0, 1))], rng, 0.4)
            s['wait'], s['right'] = 3, False
            return [['press'] + s['at']]
        if do == 'load':
            s['do'], s['wait'] = 'rest', rng.choice((60, 120))
            import petmodule as PM
            mothers = [e['id'] for e in ob.adopted if e['id'] in home and PM.has_baby(e)] if c['mode'] == 'family' else []
            return [['load', rng.choice(mothers if mothers and rng.random() < 0.8 else home)]]
        if do == 'rest':
            s['wait'] = rng.choice((20, 60, 120))
            return [['move'] + s['at']]
        if do == 'pet':
            s['wait'] = rng.choice((20, 60))
            return [['move'] + P.inside(s['who'].sprite['rect'], rng)]
        q = rng.choice(toys)['rect'] if do == 'toy' else ob.case.s['vars']['s3BB4'] if do == 'case' else s['who'].sprite['rect']
        s['at'], s['wait'] = P.inside(q, rng, 0.35), rng.choice((12, 20, 40))
        s['right'] = do in ('hold', 'door', 'edge')
        r = list(ob.case.s['rect'])
        s['to'] = {'door': P.inside(ob.case.door.s['rect'], rng, 0.4),
                   'edge': clamp([rng.randrange(r[0] - 30, r[2] + 30), r[3] + rng.randrange(-140, 30)]),
                   'toy': P.inside(s['who'].sprite['rect'], rng) if s['who'] is not None and rng.random() < 0.5 else clamp([rng.randrange(1000), rng.randrange(300, 740)]),
                   'case': clamp([rng.randrange(200, 900), rng.randrange(100, 500)])}.get(do) or clamp([rng.randrange(1000), rng.randrange(300, 740)])
        return [['rpress' if s['right'] else 'press'] + s['at']]
    if do == 'pet':
        b = s['who']
        if s['wait'] <= 0 or py.is_freed(b):
            s['do'], s['wait'] = 'rest', rng.choice((10, 60))
            return [['move'] + s['at']]
        s['at'] = P.inside(b.sprite['rect'], rng, 0.2)
        return [['move'] + s['at']]
    s['at'] = clamp([a + max(-45, min(45, b - a)) for a, b in zip(s['at'], s['to'])])
    if s['wait'] <= 0:
        s['do'], s['wait'] = 'rest', rng.choice((20, 60, 150))
        return [['rrelease' if s['right'] else 'release'] + s['at']]
    return [['move'] + s['at']]


# what the user wishes to do, by mode; the areas he goes to
MODES = {'door': {'door': 3}, 'edge': {'edge': 6, 'case': 2, 'door': 0}, 'alone': {'pet': 0, 'hold': 0, 'door': 0, 'edge': 0, 'case': 0, 'toy': 0},
         'go': {'hold': 2}, 'travel': {'toy': 2}, 'grow': {'door': 2, 'load': 3},
         'family': {'door': 3, 'load': 4}, 'menu': {'door': 12, 'load': 0}}
# grow: now and then the clock leaps: frames as in tools/emu_pet.py LATER and several days, or time(NULL) alone (`date`), or a pet
# six years older; and the user quits and starts again after an hour, eight, a day or several
AWAY = (60, 1500, 3600, 8 * 3600, 86400, 3 * 86400, 9 * 86400)
LEAPS = P.LATER + (3 * P.LATER[-1],)


def passing(py, c, s, rng):
    """The time that goes by before the tick to come (grow): -> [ops]; a `quit` stands alone."""
    s['next'] = s.get('next', rng.choice((10, 40))) - 1
    s['quit'] = s.get('quit', c['quits']) - 1
    if s['quit'] == 0:
        s['next'] = rng.choice((10, 40, 90))
        s['quit'] = c['quits']
        return [['quit', rng.choice(AWAY), rng.randrange(1, 1 << 30)]]
    if s['next'] > 0:
        return []
    s['next'] = rng.choice((10, 40, 90))
    ops = [['date', rng.choice(AWAY)]] if rng.random() < 0.25 else [['later', rng.choice(LEAPS)]]
    if ops[0][0] == 'later' and py.ob.tick + ops[0][1] > 50000000:       # (timeGetTime stays a positive int)
        ops = [['later', P.LATER[0]]]
    out = [i for i, b in enumerate(py.pets) if not py.is_freed(b)]
    if out and rng.random() < 0.5:
        ops.append(['older', rng.choice(out)])
    return ops


def loving(py, c, s, rng):
    """The couple (family): -> [ops].  They mate by the original's Mate as soon as both are out for a while; `courting`: by
    their own goals, from the last stage of the courtship on (tools/emu_birth.py), the heart answered with Enter."""
    h = py.ob.hart
    if h.run is not None and h.countdown == 0:
        s['enter'] = True
        return [['keydown', VK_RETURN]]
    if s.pop('enter', False):
        return [['keyup', VK_RETURN]]
    out = [(i, b) for i, b in enumerate(py.pets) if not py.is_freed(b) and not b.petzinfo.f5BBA2 and not b.f3E10
           and any(b.sprite is q for q in py.run.area) and b.bio[8].get_val() >= 20]
    pair = [next((i for i, b in out if bool(b.petzinfo.f5BBA0) == sex), None) for sex in (True, False)]
    if None in pair or py.pets[pair[0]].petzinfo.f5BB8C or py.pets[pair[0]].petzinfo.f5BC00 is not None or py.pets[pair[0]].f4904 != -1:
        s.pop('love', None)
        return []
    s['love'] = s.get('love', rng.choice((5, 20, 60))) - 1
    if s['love'] == 0:
        return [['lovers' if c['courting'] else 'mate'] + (pair if rng.random() < 0.5 else pair[::-1])]
    return []


AGES = (3, 7, 11, 12, 18, 30, 60, 94, 100)


def make_case(mode, breeds, seed, ticks, area=None, pets=1, age=None):
    rng = random.Random('petsession %s %s %d' % (mode, ' '.join(breeds), seed))
    files = {}
    area = area or (rng.choice(TRAVEL) if mode == 'travel' else rng.choice(AT_HOME[1:3]) if mode == 'go' else rng.choice(AT_HOME[:3]) if mode == 'grow' else 'Kitchen')
    areas, goes = [area], []
    if mode == 'go':
        areas, goes = list(AT_HOME[1:3]), list(AT_HOME)
    elif mode == 'travel':
        areas, goes = [area, area + 'Trn'], [area + 'Trn', area + 'Trn', 'Family Room']
    elif mode == 'grow':
        goes = [area, 'Kitchen' if area == 'Family Room' else 'Family Room'] if rng.random() < 0.5 else []
        areas = goes or areas
    ages, more = [], {}
    if mode in ('family', 'menu'):
        areas = [area]
        pets = 2 if mode == 'family' else 3
        if mode == 'menu' and rng.random() < 0.5:        # one of that name has run away before
            more['runaway'] = {'Ann.pet': b'an older one'}
        if mode == 'menu' and seed % 4 == 3:             # only Catz or only Dogz installed
            more['product'] = seed // 4 % 2
        more['courting'] = mode == 'family' and seed % 5 == 0
    for k in range(pets):
        name = PET_NAMES[k]
        ages.append(age if age is not None else rng.choice(AGES if mode == 'grow' else (30, 60, 94) if mode == 'family' else (12, 25, 40, 60)))
        files[name + '.pet'] = pet_file(breeds[k % len(breeds)], 3000 + k, name, ages[k], seed, rng.choice((None, None, 0, 45, 75, 95)) if mode == 'grow' else
                                        rng.choice((None, 0, 45)) if mode == 'family' else rng.choice((None, 78, 100, 100)) if mode == 'menu' else None,
                                        1 - k if mode == 'family' else None)
    return {'kind': 'petSession', 'mode': mode, 'seed': seed * 7 + 1, 'product': more.pop('product', 2), 'area': area, 'breeds': list(breeds), 'ticks': ticks,
            'files': files, 'registry': {**({} if mode in ('go', 'travel') else {"Oberon's Area": area}), 'First Time Run': 0, 'Pets in Playpen': [3000, 3001 if pets > 1 else 0], 'Want Banner Help': 0},
            'age': ages, 'neglect': [PF.read_pet(b)['petzinfo']['pod']['biorhythms'][7] for b in files.values()],
            'areas': areas, 'goes': goes, 'wish': MODES[mode], 'ops': [], 'quits': 80 if mode in ('grow', 'family') else 150 if mode == 'menu' else 0, **more, **({'quits': 300} if more.get('courting') else {})}, rng


# SpawnHost's two odds (`cmp edx, n`): --odds raises them in the DLL's code and in both ports (ODDS) alike, or no life would see Arabia's gem
ODDS_AT = {'Arabia': (0x10001C17, 0x10001C2D), 'Wild West': (0x10004157, 0x1000416D), 'South Seas Island': (0x10002466, 0x1000247C)}


def set_odds(w, c):
    import importlib
    n = c['odds']
    if not n:
        return
    m = 'Area/' + c['area'].replace(' ', '_')
    delta = next(d for k, (_pe, d) in w.env.dlls.items() if w.env.modules[k] == m)
    for va, x in zip(ODDS_AT[c['area']], n):
        assert w.e.read(va + delta, 2) == b'\x83\xfa'
        w.e.write(va + delta + 2, bytes((x,)))
    importlib.import_module('scenebeh.' + c['area'].replace(' ', '_')).ODDS[:] = n


_W = {}
REACHED = ('case zsort', 'host made', 'host goal', 'looks')


def world(c):
    breeds = tuple(sorted(set(c['breeds']) | set(HOST_BREEDS.get(c['area'], ()))))
    if _W.get('key') != (breeds, c['product']):
        _W.clear()
        _W.update(key=(breeds, c['product']), w=World(c['product'], breeds))
        _W['w'].reach(0x004BB1E6, 'case zsort')
        _W['w'].reach(0x00529AC0, 'host made')             # DownloadArea::CreateHostCharacter
        _W['w'].reach(0x004DE4D0, 'host goal')             # GoalHostPassThrough::Execute
        _W['w'].reach(0x0051AA30, 'looks')                 # UpdateLinezFileStuff
    return _W['w']


def pets_diff(a, b):
    out = []
    for n, q in b.items():
        p = a.get(n)
        if p is None or q is None:
            if p is not q:
                out.append((n, 'gone' if p is None else 'there', 'gone' if q is None else 'there'))
            continue
        for k, x in q.items():
            if k == 'goals':
                for i, (g, h) in enumerate(zip(p[k], x)):
                    out += [('%s.goal%d.%s' % (n, i, f), g[f], h[f]) for f in h if f != 'pt' and g[f] != h[f]]
                    out += [('%s.goal%d.pt.%s' % (n, i, f), g['pt'][f], h['pt'][f]) for f in h['pt'] if g['pt'][f] != h['pt'][f]]
            elif not T.same(p[k], x):
                out.append(('%s.%s' % (n, k), p[k], x))
    return out


# PORT: what the port does not write (tools/shellmenu.py save_globals; a pet's Host: docs/reverse-engineering/notes/quit.md), and what World.quit leaves
# out (CDlgGlobals and CSSvGlobals::SaveGlobals)
NOT_WRITTEN = {'reg Petz Root Path', 'reg Petz Full Program Name'}
DLG_NAMES = {x[0] for x in SH.DLG_VALUES}
PET_NAMES = ('Ann', 'Bob', 'Cid')


def temporary(x):
    """Event 0xB of LnzInfo::Mate's temporary pets (tools/emu_birth.py), which the port does not make."""
    return x[0] == 'push' and x[2] == 11 and str(x[3])[:3] != 'pet'


def on_disk(files):
    return {n.lower(): PF.read_pet(x) for n, x in files.items() if x[:4] != b'an o'}


def restart(w, py, c, secs, seed):
    """The user quits, and starts the program again after `secs` -> (what was saved, the differences)."""
    now = py.ob.time_now()
    files = w.quit()
    py.ob.quit()
    saved, d = S.saved(w, py)
    own = NOT_WRITTEN | {'reg ' + n for n in saved if n.startswith('SSV') or n in DLG_NAMES}
    d = [x for x in d if x[0] not in own and not (x[2] is None and re.fullmatch("reg Host .* 3\\d\\d\\d's OnceOnly", x[0]))
         and not x[0].endswith('HostInfo Key')]          # (a pointer: OB-281)
    for name, theirs, ours in (('file', files, py.ob.store), ('runaway file', w.files('runaway petz'), py.ob.store_runaway),
                               ('returned file', w.files('returned petz'), py.ob.store_returned)):
        x, y = (F.canonical([{'adopted': [], 'files': on_disk(q)}])[0]['files'] for q in (theirs, ours))
        c['pictures'] = c.get('pictures', 0) + sum(len(q['thumbs']) for q in x.values())
        c['drawn'] = c.get('drawn', set()) | {(len(t), len(set(bytes(t)[-12544:])), hash(bytes(t))) for q in x.values() for t in q['thumbs']}
        d += [(name, z) for z in F.differences(x, y)]
        if sorted(n.lower() for n in theirs) != sorted(n.lower() for n in ours):
            d.append((name + 's', sorted(theirs), sorted(ours)))
    store = dict(py.ob.store)
    if not d:
        ran, back = py.ob.store_runaway, py.ob.store_returned
        py.start(c, (seed, now + secs, saved, store))
        py.ob.store_runaway, py.ob.store_returned = ran, back
        w.start(c, py.ob.shl, (seed, now + secs))
        set_odds(w, c)
    return {'saved': saved, 'files': {n: bytes(b).hex() for n, b in [*store.items(), *(('runaway/' + n, b) for n, b in py.ob.store_runaway.items()),
                                                           *(('returned/' + n, b) for n, b in py.ob.store_returned.items())]}}, d


def run_case(c, rng, verbose=False, stop='rand', tracing=False):
    """-> ([(tick, [differences])], the port's [state, events] per tick, the text about the first rand() split)"""
    w = world(c)
    w.reached = {k: 0 for k in w.reached if k in REACHED}
    py = Port(c['area'], c['product'])
    w.tracing = py.tracing = tracing
    py.start(c)
    w.start(c, py.ob.shl)
    set_odds(w, c)
    w.pet_rand = None
    bad, frames, text, c['made'] = [], [], '', []
    s = {'do': 'rest', 'wait': rng.choice((30, 60, 120)), 'at': [500, 300], 'goto': rng.choice((60, 100, 160))}

    flagged = set()

    def look(t):
        p = py.state()
        q = w.state(p)
        pp, qp = p.pop('pets'), q.pop('pets')
        for o in list(p['toys'].values()) + list(q['toys'].values()):
            if o is not None:
                o['vars'].pop('s3B78', None)             # its index in the Host, read by nothing
        if any(temporary(x) for x in w.log):             # PrintOutGoals' flag, set by the same until the pet's next HandleEvents
            flagged.update(qp)
        for n in list(flagged) if c['mode'] == 'family' else ():
            x = qp.get(n)
            if x is None or not x['f.f4B58'] or pp.get(n) is None:
                flagged.discard(n)
            else:
                x['f.f4B58'] = pp[n]['f.f4B58']
        d = pets_diff(qp, pp) + S.diff(S.ranks(q), S.ranks(p))
        d.sort(key=lambda x: x[0] != 'rand')
        p['pets'] = pp
        flds = c.setdefault('js_fields', {})
        for q in pp.values():
            for k in q or ():
                if k[:2] == 'f.' or k[:3] == 'pi.':
                    flds[k] = 1
        ev = [x[:-1] for x in w.log if x[0] in ('push', 'sound', 'global', 'sound_file', 'stop', 'stopall', 'stopmine')]
        ev = [['stop'] if x[0] == 'stop' else x for x in ev]
        w.log = []
        pe = py.events()
        frames.append((p, pe))
        if c['mode'] == 'family':
            ev, pe = ([x for x in q if not temporary(x)] for q in (ev, pe))
        for kind in ('pushes', 'steps', 'sounds'):       # PORT: the order within a frame, tools/emu_pet.py run_case
            a, b = ([x for x in q if kind_of(x) == kind] for q in (ev, pe))
            if kind == 'sounds':
                a, b = (sorted(x, key=lambda y: str(y[1]) if y[0] == 'sound' else '') for x in (a, b))
            if a != b:
                d.append((kind, a, b))
        if verbose:
            for i, b in enumerate(py.pets):
                if pp['pet%d' % i] is not None:
                    g = b.gm.goals[0]
                    print(t, i, 'state %02X goal %02X plan %02X step %d' % (b.sm.cur, g.goal & 0xFF, g.pt.plan & 0xFF, g.pt.step),
                          pp['pet%d' % i]['rect'], pp['pet%d' % i]['host'], 'draws', len(py.asked), pe if not i else '', 'BAD %d' % len(d) if d else '')
        if d:
            bad.append((t, d))
        return d
    d = look('start')
    if any(x[0] == 'rand' for x in d):
        return bad, frames, P.compare_asked(w, py) if tracing else ''
    for t in range(c['ticks']):
        ops = passing(py, c, s, rng) if c['quits'] else []
        if ops and ops[0][0] == 'quit':
            c['ops'].append(ops)
            c['made'] += py.ob.made
            saved, d = restart(w, py, c, *ops[0][1:])
            frames.append((saved, []))
            if d:
                bad.append((t, d))
                break
            s.update(do='rest', wait=30, at=[500, 300], who=None)
            d = look(t)
            if any(x[0] == 'rand' for x in d):
                break
            continue
        ops = ops + (loving(py, c, s, rng) if c['mode'] == 'family' else [])
        if c['mode'] in ('family', 'menu') and not py.ob.tasks and rng.random() < (0 if len(py.ob.adopted) < 2 else 0.004 if len(py.ob.adopted) > 2 else 0.0004):
            import petmodule as PM                       # rather a mother with her child; sometimes his file is gone
            ks = [k for k, e in enumerate(py.ob.adopted) if PM.has_baby(e)] or list(range(len(py.ob.adopted)))
            k = rng.choice(ks)
            if rng.random() < 0.3:
                ops = ops + [['lose', py.ob.adopted[k]['name'] + '.pet']]
            ops = ops + [['return', k]]
        ops = ops + user(py, c, s, rng)
        if c['mode'] == 'travel' and py.ob.shl.f360 % 14 == 13 and py.ob.current.name in TRAVEL \
                and not any(getattr(b, 'f3E18', 0) for b in py.pets if not py.is_freed(b)) and rng.random() < 0.6:
            ops = ops + [['seed', rng.choice(HOST_SEEDS)]]
        c['ops'].append(ops)
        for op in ops:
            w.asked, py.asked = [], []
            py.input(op)
            w.input(op)
        a, b = w.asked, py.asked
        py.tick()
        w.tick()
        w.asked, py.asked = a + w.asked, b + py.asked
        d = look(t)
        if any(op[0] == 'mate' for op in ops) and w.mated != py.mated:
            d.append(('mated', w.mated, py.mated))
        if d and (stop == 'any' or any(x[0] == 'rand' for x in d)):
            text = P.compare_asked(w, py) if tracing and any(x[0] == 'rand' for x in d) else ''
            break
    if c['quits']:
        bio = [q['petzinfo']['pod']['biorhythms'] for q in py.ob.adopted]
        w.reached.update(area=py.ob.current.name, quits=sum(1 for o in c['ops'] if o and o[0][0] == 'quit'), ages=[*zip(c['age'], [b[8] for b in bio])] if c['mode'] != 'family' else {e['name']: b[8] for e, b in zip(py.ob.adopted, bio)},
                         neglect=[*zip(c['neglect'], [b[7] for b in bio])])
    ui = [q for p, _ in frames if 'ui' in p for q in p['ui']]
    if c['mode'] in ('family', 'menu'):
        w.reached.update(ui={str(k): sum(1 for q in ui if (q[1] if q[0] == 'dialog' else q[0]) == k) for k in sorted({q[1] if q[0] == 'dialog' else q[0] for q in ui}, key=str)},
                         left=[e['name'] for e in py.ob.adopted], ran=sorted(py.ob.store_runaway), returned=sorted(py.ob.store_returned))
    w.reached.update(pictures=(c.pop('pictures', 0), sorted(q[1] for q in c.pop('drawn', ()) if q[0] > 5000)))
    c['reached'] = dict(w.reached, gifts=py.gifts, **{'hosts gone': sum(1 for b in py.pets if getattr(b, 'f3E18', 0) and py.is_freed(b))})
    c['made'] += py.ob.made
    return bad, frames, text


def js_case(c):
    """The case for tools/emu_petsession.mjs."""
    import base64
    import fudger
    import lnz as LZ
    mem = {n: LZ.MEM_LNZ[n.rsplit('/', 1)[1].upper()] for k in c['made'] for n in k.split('|') if n.rsplit('/', 1)[1].upper() in LZ.MEM_LNZ}
    q = {k: v for k, v in c.items() if k not in ('js_fields', 'reached', 'wish', 'goes')}
    import dlgres
    return dict(q, files={n: base64.b64encode(b).decode() for n, b in c['files'].items()}, now=NOW, mem_lnz=mem,
                runaway={n: base64.b64encode(b).decode() for n, b in c.get('runaway', {}).items()},
                runaway_text=next(i['text'] for i in dlgres.load_dialog(180)['items'] if i['id'] == RUNAWAY_TEXT),
                tok=[n for n, _ in P.GP.TOK], pt=[n for n, _ in P.GP.PT], vm=[n for n, _o, _c in P.VM],
                ball=[[n, k if isinstance(k, int) else 0] for n, _o, k in P.BALL], fud=[n for _o, n, _c in fudger._LAYOUT],
                fields={pre: sorted(k[len(pre):] for k in c['js_fields'] if k.startswith(pre)) for pre in ('f.', 'pi.')})


def js_diff(c, frames):
    """The Python port's frames against the JS port's -> [(tick, [differences])], the first only."""
    from emu_tests import run_js
    js, = run_js([js_case(c)])
    if len(js) != len(frames):
        return [('frames', [('n', len(frames), len(js))])]
    now = {}
    for i, ((p, pe), (d, je)) in enumerate(zip(frames, js)):
        if 'files' in p:                                 # a quit; a new session follows
            now, q = {}, json.loads(json.dumps(p['saved']))
            bad = [('reg ' + k, q.get(k), d['saved'].get(k)) for k in sorted(set(q) | set(d['saved'])) if not T.same(q.get(k), d['saved'].get(k))]
            if p['files'] != d['files']:
                a, b = ({n: PF.read_pet(bytes.fromhex(x)) for n, x in z['files'].items() if x[:8] != b'an o'.hex()} for z in (p, d))
                bad += [('file', x) for x in F.differences(a, b)] or [('files', 'the bytes differ')]
            if bad:
                return [(i, bad)]
            continue
        now.update(json.loads(json.dumps(d)))
        p, bad = json.loads(json.dumps(p)), []
        pets = p.pop('pets')
        j = {'toys': {}, 'closets': {}}
        for k, v in json.loads(json.dumps({k: v for k, v in now.items() if k[:3] != 'pet'})).items():
            a, _, n = k.partition('.')
            if n:
                j[a][n] = v
            else:
                j[a] = v
        gone = j.pop('gone')
        for n, q in pets.items():
            if (q is None) != gone.get(n, True):
                bad.append((n, q is None, gone.get(n)))
            elif q is not None:
                flat = P.flat({'pets': {n: q}, 'toys': {}, 'area': 0, 'crib': 0, 'rand': 0})
                bad += [(k, v, now.get(k, '(none)')) for k, v in flat.items() if k[:3] == 'pet' and not T.same(v, now.get(k, '(none)'))]
        for n, x in list(p['toys'].items()) + [('case', p['case'])]:
            o = j['case'] if n == 'case' else j['toys'].get(n)
            if x and o:                                  # (tools/emu_session.py js_diff)
                x['vars'] = {k.split('@')[0]: v for k, v in x['vars'].items() if k.split('@')[0] in o['vars']}
        p.pop('draws', None)
        bad += [x for x in S.diff(p, S.ranks(dict(j, draws=0))) if x[1] is not None or '.vars.' not in x[0]]
        if json.loads(json.dumps(pe)) != je:
            bad.append(('events', pe, je))
        if bad:
            return [(i - 1, bad)]
    return []


def kind_of(x):
    return 'pushes' if x[0] == 'push' else 'steps' if x[0] == 'sound' and x[1] in (None, 'prop') else 'sounds'


def parted(x):
    """Two lists: from where they part on."""
    n, a, b = (tuple(x) + (None,) * 3)[:3]
    if len(x) != 3 or not (isinstance(a, list) and isinstance(b, list)) or n not in ('pushes', 'steps', 'sounds'):
        return x
    k = next((i for i, (p, q) in enumerate(zip(a, b)) if p != q), min(len(a), len(b)))
    return '%s [%d..] of %d, %d' % (n, k, len(a), len(b)), a[k:], b[k:]


def one(a):
    """A worker's case -> (case, ticks done, lines)"""
    import traceback
    mode, breeds, seed, ticks, opt = a
    c = None
    try:
        c, rng = make_case(mode, breeds, seed, ticks, opt.get('area'), opt.get('pets', 1), opt.get('age'))
        c['odds'] = opt.get('odds')
        bad, frames, text = run_case(c, rng, opt.get('v'), opt.get('stop', 'rand'), opt.get('trace'))
    except Exception as ex:
        _W.clear()
        n = len(c['ops']) - 1 if c else -1
        return c or {'mode': mode, 'seed': seed, 'breeds': breeds, 'area': '', 'ops': []}, max(n, 0), \
            ['tick %d' % n] + traceback.format_exc().splitlines()[-24:]
    seen, out = set(), []
    if opt.get('js', True) and not bad:
        try:
            bad = [('js %s' % t, d) for t, d in js_diff(c, frames)]
        except Exception:
            return c, len(frames) - 1, traceback.format_exc().splitlines()[-24:]
    for t, d in bad:
        new = [x for x in d if x[0] not in seen]
        seen |= {x[0] for x in d}
        if new:
            out.append('  tick %s %s' % (t, c['ops'][t] if isinstance(t, int) else ''))
            out += ['     ' + ' | '.join(str(y)[:300] for y in parted(x)) for x in new[:40]]
    return c, len(frames) - 1, out + (text.splitlines() if text else [])


TESTED = ('door', 'edge', 'go', 'travel', 'grow', 'family', 'menu')


def petsession(args, Result, run_js):
    """--n 250 for one life of each mode; TICKS=n, SEED=n (the first seed)."""
    r, ticks, n = Result('petsession'), int(os.environ.get('TICKS', 200)), max(1, args.n // 250)
    seed0, zsort = int(os.environ.get('SEED', 1)), 0
    for i in range(n):
        for k, mode in enumerate(TESTED):
            breeds = [('Dogz/Labrador', 'Catz/Calico'), ('Catz/Calico', 'Dogz/Labrador')][(i + k) % 2]
            if mode == 'family':                         # (a couple; seed 3: a birth, a name refused, the kitten grown up)
                breeds = breeds[:1]
            c, t, out = one((mode, breeds, seed0 + i + 2 * (mode == 'family'), max(ticks, 500) if mode == 'family' else ticks, {'pets': 1 + k % 2, 'js': args.js}))
            for _ in range(t):
                r.check(True, '')
            r.check(not out, '%s seed %d %s: %s' % (mode, seed0 + i, breeds, ' '.join(out)[:1200]))
            zsort += c.get('reached', {}).get('case zsort', 0)
    r.check(zsort > 0, "HandleCaseZSort's case branch 0x004BB1E6 never reached")
    r.notes.append('%d lives of %d ticks (the last check of each: equal throughout); the case branch %d times' % (len(TESTED) * n, ticks, zsort))
    return r


TESTS = {'petsession': petsession}


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('breeds', nargs='*')
    ap.add_argument('--seed0', type=int, default=1)
    ap.add_argument('--n', type=int, default=1)
    ap.add_argument('--ticks', type=int, default=150)
    ap.add_argument('--age', type=int)
    ap.add_argument('--pets', type=int, default=1)
    ap.add_argument('--area', default='')
    ap.add_argument('--mode', default='door')
    ap.add_argument('--jobs', type=int, default=1)
    ap.add_argument('--trace', action='store_true', help='who asked for each rand() of the tick where they part')
    ap.add_argument('--any', action='store_true', help='stop at the first difference of any kind')
    ap.add_argument('--nojs', action='store_true')
    ap.add_argument('--odds', help='N,M of 100: a host passes through, with a gift (Arabia, Wild West, South Seas Island)')
    ap.add_argument('-v', action='store_true')
    a = ap.parse_args()
    a.area = a.area.replace('_', ' ')
    brs = a.breeds or ['Catz/Calico']
    opt = {'odds': a.odds and [int(x) for x in a.odds.split(',')], 'area': a.area, 'pets': a.pets, 'age': a.age, 'trace': a.trace, 'v': a.v, 'js': not a.nojs, 'stop': 'any' if a.any else 'rand'}
    work = [(m, (br,) + tuple(x for x in brs if x != br), sd, a.ticks, opt)
            for m in a.mode.split(',') for sd in range(a.seed0, a.seed0 + a.n) for br in brs]
    if a.jobs > 1:
        from concurrent.futures import ProcessPoolExecutor
        res = ProcessPoolExecutor(a.jobs).map(one, work)
    else:
        res = map(one, work)
    for c, n, out in res:
        print('%s seed %d %s %s: %d ticks%s %s' % (c['mode'], c['seed'] // 7, c['breeds'], c['area'], n, ' DIFFER' if out else ' equal', c.get('reached', '')))
        print('\n'.join(out), end='\n' if out else '', flush=True)
