"""petcase of tools/emu_tests.py: the pet door and the carrying case as objects, and who comes out of it, the
original's code under Unicorn against tools/petcase.py and faithful/petcase.js:

  Sprite_Door  RunUpdate 0x00561F50, RunClicks 0x00561DA0, FixRects 0x00562230, SetOpen 0x00562570, SetDone 0x005624C0
  Sprite_Case  FixRects 0x0055D9F0, RunClicks 0x0055CE30 (its buttons' actions), AreaMoveCode 0x0055E4B0
  PetModule::CheckForPetToComeOut 0x0056EC60 with its five helpers 0x0056E600..0x0056EAE0, PickLoadPetz 0x0055E620
  and Sprite_Case::LoadPetz 0x0055E9E0, with real entries, pets and slots
  LoadPetz alone as the menu calls it (errors 1): the messages of a missing product and a missing breed file

Real: the objects' memory and their own virtuals (GetDrawRect, SetDrawRect with ClipToPlaypen, GetMoved ...), Host
lists, rand().  Answered from the filmstrips' own tables: GetBounds, GetCommentIndex.  Logged: PushGroup, Reset,
JumpCut, sounds, UpdateFilmstripAndRect, the cursor, shell requests, messages, DLLNew and InitPetSprite.  Not here:
the shelf's toys (host flag +0x3438 clear in FixRects), AlpoSprite::RunClicks / RunUpdate (tools/petcase.py's
alpo_run_clicks / the physics: tests `toyphys`), the screen saver's branches, the import dialog.

    python tools/emu_case.py [--n N] [--no-js]"""
import random
import struct

from emu import Emu, EmuError
import petcase as PC
import scene as S

DOOR_VT, DOOR_HVT, CASE_VT, CASE_HVT = 0x005A1E70, 0x005A1E3C, 0x005A1700, 0x005A16CC
SHL, DLG = 0x00640A40, 0x00640A48
HOST = 0x3430
PLAY = [0, 0, 640, 480]
NOW = 1000000000
FNS = ['door.runUpdate', 'door.runClicks', 'door.fixRects', 'door.setOpen', 'door.setDone', 'case.fixRects', 'case.runClicks',
       'case.areaMoveCode']


def tables(strip):
    names = [n for n in ('DoorA', 'LockA', *PC.BUTTONS, 'IconA', 'IconB', 'ToyzA', *PC.SIZE_GROUPS, *PC.SIZE_GROUPS_TRAVEL)]
    return {'index': {n: strip.comment_index(n) for n in names}, 'bounds': [list(strip.bounds(i)) for i in range(len(strip.hdr['frames']))]}


class World:
    def __init__(self):
        e = self.e = Emu()
        self.log = []
        self.strips = {}
        self.shl, self.dlg = e.alloc(0x800), e.alloc(0x200)
        e.w32(SHL, self.shl)
        e.w32(DLG, self.dlg)
        self.obj = {n: e.alloc(0x5000) for n in ('door', 'case', 'p0', 'p1', 'p2')}
        self.area = e.alloc(0x400)
        self.name = {v: k for k, v in self.obj.items()}
        self.sess = e.alloc(0x100)
        e.w32(0x00640A44, self.sess)
        for n, f in (('PostMessageA', lambda a: self.add('event', 'postMessage', a[1])), ('time', lambda a: NOW)):
            slot = e.slot_of[n]
            e.write(slot, b'\xC2\x10\x00' if n == 'PostMessageA' else b'\xC3')
            e.handlers[slot] = lambda f=f: f([e.u32(e.reg('esp') + 4 + 4 * i) for i in range(4)])
        nat = e.alloc_bytes(b'\xDB\x44\x24\x04\xDB\x44\x24\x08\xDE\xE9\xC3')      # difftime: fild; fild; fsubp; ret
        e.w32(0x00597378, nat)
        self._cast()
        th = lambda f, n: e.stub(lambda _e, a: f(e.reg('ecx'), a) or 0, n, 'thiscall')  # noqa: E731

        def patch(va, stub):
            e.write(va, b'\xE9' + struct.pack('<i', stub - va - 5))
        self.th, self.patch = th, patch
        for va, n, f in ((0x0043F770, 2, self._bounds), (0x0043F8F0, 1, lambda t, a: self.strips[t][1]['index'].get(self.s(a[0]), -1)),
                         (0x0043FAD0, 1, lambda t, a: self.add('pushGroup', self.strips[t][0], self.s(a[0]))),
                         (0x0043FBF0, 1, lambda t, a: self.add('reset', self.strips[t][0], a[0] & 0xFF)),
                         (0x0043FC10, 1, self._jump),
                         (0x00521210, 0, lambda t, a: self.add('alpoRunClicks') if t - HOST == self.obj['case'] else 0),
                         (0x005217F0, 0, lambda t, a: 0),
                         (0x00434540, 1, lambda t, a: self.add('event', 'cursor.pushTransitionToNeutral', a[0])),
                         (0x0054AF90, 1, lambda t, a: self.add('event', 'goToArea', self.s(a[0]))),
                         (0x0054B050, 2, lambda t, a: self.add('event', 'pickArea', *[self.i(v) for v in a])),
                         (0x00476240, 1, lambda t, a: self.add('event', 'shellRequest', e.u32(a[0]))),
                         (0x00543130, 1, lambda t, a: e.write(self.ledge, e.read(a[0], 16)))):
            patch(va, th(f, n))
        patch(0x00471460, e.stub(lambda _e, a: self.add('event', 'warning', *a[:3]) or 0, 3, 'cdecl'))
        self.ledge = e.alloc(0x100)
        self.strip = {}
        for n, res in (('door', 'CASEDOOR'), ('case', 'CASE')):
            t = tables(S.Strip(PC.REZ, res))
            f = self.strip[n] = e.alloc(0x200)
            self.strips[f] = (n, t)
            e.w32(f + 0x14, e.alloc(0x100))
        self.tables = {n: t for n, t in self.strips.values()}
        sound = th(lambda t, a: self.add('sound', self.name[t], *a[1:]), 6)
        upd = th(lambda t, a: self.add('update', self.name[t]), 0)
        nop2, nop1 = th(lambda t, a: 0, 2), th(lambda t, a: 0, 1)
        for n, vt, hvt in (('door', DOOR_VT, DOOR_HVT), ('case', CASE_VT, CASE_HVT)):
            v = e.alloc_bytes(e.read(vt, 0x400))
            h = e.alloc_bytes(e.read(hvt, 0x34))
            for off, st in ((0x2A8, sound), (0x1FC, upd), (0x48, nop2), (0x4C, nop1)):
                e.w32(v + off, st)
            if n == 'case':
                e.w32(v + 0x2DC, th(lambda t, a: self.add('event', 'pickPetz', a[0]), 1))
                self.load = e.u32(v + 0x2E0)
            else:
                e.w32(h, th(lambda t, a: self.add('doorRunClicks'), 0))
            setattr(self, n + 'vt', (v, h))
        self.areavt = e.alloc(0x200)
        e.w32(self.areavt + 0x120, th(lambda t, a: self.travel, 0))
        self.pvt = e.alloc_bytes(e.read(0x0059EFC8, 611 * 4))
        for off, st in ((0x4C, nop1), (0x138, th(lambda t, a: self.pet(t, 'dep'), 0)),
                        (0x68, th(lambda t, a: self.pet(t, 'deleted'), 0)),
                        (0x20C, th(lambda t, a: 0, 0))):
            e.w32(self.pvt + off, st)
        self._module()

    def _module(self):
        """What CheckForPetToComeOut and LoadPetz reach."""
        e, th, patch = self.e, self.th, self.patch
        self.info = [e.alloc(0x5BC10) for _ in range(4)]
        self.entry = e.alloc(4 * 0x430)
        ptrs = e.alloc(4 * 0x10)
        for i, p in enumerate(self.info):
            e.w32(ptrs + 16 * i + 0xC, p)
        self.g = {n: e.resolve(n) for n in ('PetzInfo_s_AdoptedPetCount', 'DownloadInfo_s_DownloadedPetzCount', 'g_PetSpriteList_data',
                                            'g_PetSpriteList_count')}
        e.w32(0x00643CC8, self.entry)
        e.w32(0x00643CD8, ptrs)
        self.plist = e.alloc(0x10)
        e.w32(self.g['g_PetSpriteList_data'], self.plist)
        bio = e.alloc(0x20)                               # [PetzInfo+0x9B0]+0x134: biorhythm 7
        self.bios = [e.alloc(0x200) for _ in self.info]
        e.w32(bio + 0xC, th(lambda t, a: self.c['adopted'][self.bios.index(t - 0x134)]['bio7'], 0))
        for p, q in zip(self.info, self.bios):
            e.w32(p + 0x9B0, q)
            e.w32(q + 0x134, bio)
        patch(0x00556D50, th(lambda t, a: self.c['adopted'][self.info.index(t)]['runaway'], 0))      # GetIsRunaway
        self.new = e.alloc(0x5000)
        self.name[self.new] = 'new'
        nvt = e.alloc_bytes(e.read(self.pvt, 611 * 4))
        e.w32(nvt + 0x444, th(lambda t, a: self.add('initPetSprite', (a[0] - self.entry) // 0x430, a[1] & 0xFF), 2))
        e.w32(nvt + 0x8C4, th(lambda t, a: self.add('pushLayeredUAction', *a), 3))
        self.nvt = nvt

        def dllnew(_e, a):
            i = (a[1] - 0x202 - self.entry) // 0x430
            self.add('makePet', i)
            return self.new if self.c['adopted'][i]['module'] else 0
        patch(e.resolve('XDownload::DLLNew'), e.stub(dllnew, 3, 'cdecl'))
        patch(e.resolve('XTSmartPtr<PetzInfo>::operator='), th(lambda t, a: t, 1))
        patch(e.resolve('Sprite_Adpt::LoadPetz'), th(lambda t, a: self.add('event', 'Sprite_Adpt::LoadPetz', a[0]), 3))
        patch(e.resolve('Sprite_Adpt::PickLoadPetz'), th(lambda t, a: 1, 0))
        slot = e.slot_of['sprintf']                       # "%s%s": the game's folder (empty here) and the DLL's path

        def sprintf():
            p = e.reg('esp') + 4
            e.write(e.u32(p), (self.s(e.u32(p + 8)) + self.s(e.u32(p + 12))).encode('latin1') + b'\0')
            return 0
        e.write(slot, b'\xC3')
        e.handlers[slot] = sprintf
        patch(e.resolve('WarnErr_MessageStr2'), e.stub(lambda _e, a: self.add('warnErr', a[0], a[3], a[4], self.s(a[1]), self.s(a[2])) or 0, 7, 'cdecl'))
        patch(0x0048B340, e.stub(self._collect, 5, 'cdecl'))

        # the screen saver (shl+0x2B): GetMyAdoptedPetIndex, SwitchToNewEnvironment, Oberon::MoveAlpoToHere
        e.w32(self.pvt + 0x10, th(lambda t, a: 1, 0))
        e.w32(self.pvt + 0x8F8, th(lambda t, a: next((i for i, q in enumerate(self.c['adopted']) if q['id'] == self.pet(t, 'id')), -1), 1))
        e.w32(self.pvt + 0x918, th(lambda t, a: self.add('switchToNewEnvironment', self.name[t]), 0))
        here = e.read(0x0054A5D0, 5)

        there = th(lambda t, a: self.add('moveAlpoToHere', self.name[a[0]], self.i(a[1])), 2)

        def saver(on):
            if on:
                patch(0x0054A5D0, there)
            else:
                e.write(0x0054A5D0, here)
        self.saver = saver
        self.gms = [e.alloc(0x100) for _ in range(3)]

    def num_adopted(self, c):
        """CSSvGlobals::SetNumAdoptedPetz 0x004550E0 -> [what it stores, the registry's value]"""
        e, ssv = self.e, self.gms[0]
        if not hasattr(self, 'wrote'):                   # CDataFile::SetInstData (once: the patched code is cached)
            self.patch(0x00452830, self.th(lambda t, a: self.wrote.append((self.s(a[0]), e.s32(a[1]), a[2], a[3])) or 0, 4))
        self.wrote = wrote = []
        for i, a in enumerate(c):
            e.w8(self.info[i] + 0x5BBA2, a[0])
            e.w32(self.info[i] + 0x5BB8C, a[1])
        e.w32(0x00643CDC, len(c))
        e.w32(ssv + 0x14, 99)
        e.call(0x004550E0, this=ssv)
        assert [w[0] for w in wrote] == ['SSV Num Adopted'] and wrote[0][2:] == (4, 3), wrote
        return [e.s32(ssv + 0x14), wrote[0][1]]

    def _collect(self, e, a):                             # Area_CollectHosts(area, &list, PetzMatch, 2, 0)
        assert a[3:] == [2, 0], a
        ps = [self.obj['p%d' % i] for i, p in enumerate(self.c['pets']) if p['here']]
        e.write(a[1], struct.pack('<3I', e.alloc_words(ps or [0]), len(ps), len(ps)))
        return len(ps)

    def pet(self, t, k):
        return self.c['pets'][int(self.name[t][1])][k] if 'pets' in self.c else 0

    def add(self, *a):
        self.log.append([*a, self.e.rand_calls])
        return 0

    @staticmethod
    def i(v):
        return v - (1 << 32) if v >> 31 else v

    def s(self, va):
        b = self.e.read_cstr(va)
        return b.decode('latin1') if isinstance(b, bytes) else b

    def _bounds(self, t, a):
        self.e.write(a[0], struct.pack('<4i', *self.strips[t][1]['bounds'][self.frame(t, a[1])]))
        return a[0]

    def frame(self, t, v):
        v &= 0xFFFF
        return self.e.u16(t + 0x1A) if v == 0xFFFF else v

    def _jump(self, t, a):
        self.e.w16(t + 0x1A, a[0])
        return self.add('jumpCut', self.strips[t][0], a[0] & 0xFFFF)

    def _cast(self):
        e = self.e

        def cast(a):
            ptr, to = a[0], self.s(a[3] + 8)
            if not ptr:
                return 0
            if ptr == self.area or ptr == self.area + 4:
                return 0 if 'Alpo' in to or ('Download' in to and not self.download) else self.area
            if ptr - HOST in self.name:
                return 0 if 'Area' in to else ptr - HOST
            return ptr
        slot = e.slot_of['__RTDynamicCast']
        e.write(slot, b'\xC3')
        e.handlers[slot] = lambda: cast([e.u32(e.reg('esp') + 4 + 4 * i) for i in range(5)])

    # ------------------------------------------------------------------------------- one case
    def run(self, c):
        e = self.e
        self.c, self.log = c, []
        mark = e.heap_mark()
        try:
            for n in self.obj:
                e.write(self.obj[n], bytes(0x5000))
            e.write(self.shl, bytes(0x800))
            e.write(self.dlg, bytes(0x200))
            e.holdrand = c['seed']
            return self.come_out(c) if c['fn'] in ('comeOut', 'loadPetz') else self.sprites(c)
        finally:
            e.heap_release(mark)

    def sprites(self, c):
        e = self.e
        for n in ('door', 'case'):
            o, d = self.obj[n], c[n]
            v, h = getattr(self, n + 'vt')
            e.w32(o, v)
            e.w32(o + HOST, h)
            e.w32(o + 0x130, e.alloc_words([0, 0]))
            e.w32(o + 0x3C2C, self.strip[n])
            e.w16(self.strip[n] + 0x1A, d['cur'])
            fs = e.u32(self.strip[n] + 0x14)
            e.w32(fs + 0x90, 5)
            e.w32(fs + 0x98, 4 if d['playing'] else 5)
            e.w8(o + 0x3BD0, d['moved'])
            e.write(o + 0x140, struct.pack('<4i', *d['spr']))
        d, o = c['door'], self.obj['door']
        e.w32(o + 0x3B68, self.obj['case'] + HOST)
        e.w32(o + 0x3C68, d['state'])
        e.w8(o + 0x3C6D, d['hold'])
        e.w8(o + 0x3C6E, d['locked'])
        e.write(o + 0x3C70, struct.pack('<8i', *d['rect'], *d['lockRect']))
        la = self.tables['door']['index']['LockA']
        e.write(o + 0x3C90, struct.pack('<3i', la + d['lock'], la, la + 6))
        e.w32(o + 0x3BA8, d['logged'])
        kids = []
        for i, r in enumerate(d['inside']):
            p = self.obj['p%d' % i]
            e.w32(p, self.pvt)
            e.w32(p + HOST, self.doorvt[1])
            e.w32(p + 0x130, e.alloc_words([0, 0]))
            e.write(p + 0x140, struct.pack('<4i', *r))
            kids.append(p)
        self.host(o, kids, 3)
        d, o = c['case'], self.obj['case']
        e.w32(o + 0x3B68, self.area if c['inArea'] else 0)
        self.travel, self.download = c['travel'] or 0, c['travel'] is not None
        e.w32(self.area, self.areavt)
        e.w32(o + 0x3C68, d['size'])
        for i in range(5):
            e.write(o + 0x3C6C + 16 * i, struct.pack('<4i', *d['buttons'][i]))
            e.w32(o + 0x3CBC + 4 * i, d['bstate'][i])
            e.w32(o + 0x3CD0 + 4 * i, d['press'][i])
            e.w8(o + 0x3CE4 + i, d['out'][i])
        for i in range(2):
            e.w32(o + 0x3D18 + 16 * i, self.obj['p2'] if d['slots'][i] else 0)
        e.w32(o + 0x3D40, self.obj['door'])
        for off, v in ((0x3D54, 3), (0x3D58, 3), (0x3D5C, 9), (0x3D60, d['slotW']), (0x3D64, d['slotH']), (0x3D6C, 9), (0x3D68, e.alloc_words([0] * 36)),
                       (0x3D74, e.alloc_words([0] * 18)), (0x3678, self.ledge if d['ledge'] else 0), (0x353C, d['hostState'])):
            e.w32(o + off, v)
        e.w8(o + 0x3665, 1)
        e.write(self.ledge, bytes(16))
        e.w32(0x00643E2C, o)
        e.w32(0x00643AD0, self.area)
        s = self.shl
        e.write(s + 0x2AC, struct.pack('<4i', *PLAY))
        e.write(s + 0x2F8, struct.pack('<2i', *c['cursor']))
        e.w8(s + 0x2DA, c['button'])
        e.w8(s + 0x2DB, c['buttonPrev'])
        e.w8(s + 0x386, c['f386'])
        e.w32(self.dlg + 0x24, 0x1234)
        e.w32(0x00643204, 1 if c['grab'] else 0)
        e.w32(0x00643214, {None: 0, 'case': o, 'other': self.obj['p2']}[c['stop']])
        e.w32(self.g['PetzInfo_s_AdoptedPetCount'], c['adopted'])
        n, f = c['fn'].split('.')
        me = self.obj[n]
        va = {'door.runUpdate': 0x00561F50, 'door.runClicks': 0x00561DA0, 'door.fixRects': 0x00562230, 'door.setOpen': 0x00562570,
              'door.setDone': 0x005624C0, 'case.fixRects': 0x0055D9F0, 'case.runClicks': 0x0055CE30, 'case.areaMoveCode': 0x0055E4B0}[c['fn']]
        e.rand_calls = 0
        e.call(va, *{'fixRects': [c['force']], 'setOpen': [c['open'], c['hold']]}.get(f, []), this=me + (HOST if f in ('runUpdate', 'runClicks') else 0))
        d = self.obj['door']
        r4 = lambda a: e.s32s(a, 4)  # noqa: E731
        out = {'door': [e.s32(d + 0x3C68), e.u8(d + 0x3C6D), e.u8(d + 0x3C6E), r4(d + 0x3C70), r4(d + 0x3C80), e.s32(d + 0x3C90) - la,
                        r4(d + 0x140), e.u8(d + 0x3BD0)],
               'inside': [[r4(p + 0x140), r4(p + 0x32A8)] for p in kids],
               'shl': [e.u8(s + 0x386), e.u32(s + 0x49C)]}
        if n == 'case':
            out['case'] = [e.s32(o + 0x3C68), [r4(o + 0x3C6C + 16 * i) for i in range(5)], e.s32s(o + 0x3CBC, 5), e.s32s(o + 0x3CD0, 5),
                           [e.u8(o + 0x3CE4 + i) for i in range(5)], [r4(o + 0x3CEC), r4(o + 0x3CFC)], r4(o + 0x3D44),
                           [r4(e.u32(o + 0x3D68) + 16 * i) for i in range(9)], e.s32(o + 0x353C), r4(o + 0x140), e.u8(o + 0x3BD0),
                           r4(o + 0x3BB4), r4(self.ledge)]
        return norm([self.log, out, e.holdrand])

    def host(self, o, kids, eopen):
        e = self.e
        e.w8(o + HOST + 8, 1)
        e.w32(o + HOST + 0x10C, eopen)
        e.write(o + HOST + 0x110, struct.pack('<3I', e.alloc_words(kids or [0]), len(kids), len(kids)))

    def come_out(self, c):
        e, s, o = self.e, self.shl, self.obj['case']
        e.w32(o, self.casevt[0])
        e.w32(0x00643E2C, o)
        e.w32(0x00643AD0, self.area)
        self.download = True
        for i in range(2):
            e.w32(o + 0x3D0C + 16 * i + 4, o + 0x3D0C + 16 * i)
            e.w32(o + 0x3D0C + 16 * i + 8, o + 0x3D0C + 16 * i)
            e.w32(o + 0x3D0C + 16 * i, 0x00597764)
            e.w32(o + 0x3D18 + 16 * i, self.obj['p2'] if c['slots'][i] else 0)
        e.w32(o + 0x3D2C, c['pick'])
        for off, v in (('348', c['f348'][0] | c['f348'][1] << 16), ('274', c['f274']), ('360', c['f360']), ('364', c['f364']), ('368', c['f368']),
                       ('4D8', c['f4D8']), ('278', c['f278'])):
            e.w32(s + int(off, 16), v)
        f2B = c.get('f2B', 0)
        self.saver(f2B)
        e.w8(s + 0x2B, f2B)
        e.w8(s + 0xF, c.get('fF', 0))
        e.w8(s + 0x1C, c['f1C'])
        e.w8(s + 0x4DC, c['f4DC'])
        e.w32(self.g['DownloadInfo_s_DownloadedPetzCount'], PC.downloaded_petz_count(type('S', (), {'f278': c['f278']})))
        for i, a in enumerate(c['adopted']):
            en, p = self.entry + 0x430 * i, self.info[i]
            e.write(en, bytes(0x430))
            e.w16(en, a['id'])
            e.w32(en + 0x310, a['species'])
            e.w32(en + 0x44, 0)
            e.write(en + 2, b'Pet %d\0' % i)
            e.write(en + 0x202, b'\\Resource\\B%d.cat\0' % i)
            e.w32(en + 0x314, a.get('flags', 0))
            e.w32(p + 0x44, NOW - 86400 * a['days_since_out'] - 7)
            e.w32(p + 0x1C, a['f1C'])
            e.w8(p + 0x5BBA2, a['dependent'])
            e.w32(p + 0x5BC00, int(a.get('young') == 1))
            e.w32(p + 0x5BB8C, int(a.get('young') == 2))
        e.w32(self.g['PetzInfo_s_AdoptedPetCount'], len(c['adopted']))
        for i, p in enumerate(c['pets']):
            q = self.obj['p%d' % i]
            e.w32(q, self.pvt)
            e.w16(q + 0x3698, p['id'])
            e.w16(q + 0x3E1A, p['id'])                   # (read in the screen saver)
            e.w8(q + 0x3E10, p['f3E10'])
            e.w8(q + 0x32A0, 1)
            e.w8(q + 0x4913, 0)
            for off in (0xE18, 0xED0):                   # Fudgers 17, 18
                e.write(q + off, bytes(0x38))
                e.write(q + off + 0x34, b'\0')
            e.w32(q + 0x3D54, self.gms[i])
            e.w8(self.gms[i] + 0x20, 0)
            e.w32(q + 0x4B74, next((self.info[j] for j, a in enumerate(c['adopted']) if a['id'] == p['id']), 0))
            e.w32(self.plist + 4 * i, q)
        e.w32(self.g['g_PetSpriteList_count'], len(c['pets']))
        e.write(self.new, bytes(0x5000))
        e.w32(self.new, self.nvt)
        e.w32(self.new + 0x130, e.alloc_words([0, 0x4E00 - 0x130]))
        e.write(self.new + 0x4E00, struct.pack('<3I', 0x00597764, self.new + 0x4E00, self.new + 0x4E00))    # its XSmartObject links
        e.rand_calls = 0
        if c['fn'] == 'loadPetz':
            e.call(0x0055E9E0, c['id'], c['wasOut'], c['errors'], 0, this=o)
        else:
            e.call(0x0056EC60, this=e.alloc_words([0] * 16))
        days = [(NOW - e.u32(self.info[i] + 0x44)) // 86400 for i in range(len(c['adopted']))]
        who = {0: None, self.obj['p2']: 'p2', self.new: 'new'}
        out = {'f348': [e.u16(s + 0x348), e.u16(s + 0x34A)], 'f364': e.s32(s + 0x364), 'f368': e.s32(s + 0x368), 'pick': e.s32(o + 0x3D2C),
               'slots': [who[e.u32(o + 0x3D18 + 16 * i)] for i in range(2)], 'days': days}
        if f2B:
            qs = [self.obj['p%d' % i] for i in range(len(c['pets']))]
            out['pets'] = [[e.u8(q + 0x3E10), e.u8(q + 0x32A0), e.u8(q + 0x4913), e.u8(q + 0xE4C), e.u8(q + 0xF04), e.u8(e.u32(q + 0x3D54) + 0x20)] for q in qs]
            out['new'] = e.u32(self.new + 0x39AC) >> 9 & 1
        return norm([self.log, out, e.holdrand])


def norm(v):
    return [norm(x) for x in v] if isinstance(v, (list, tuple)) else {k: norm(x) for k, x in v.items()} if isinstance(v, dict) else int(v) if isinstance(v, bool) else v


# ------------------------------------------------------------------------------------- the port's side
def python_side(c, tabs):
    import types
    import goalmanager as GM
    N = types.SimpleNamespace
    log, rng = [], GM.MsvcRand(c['seed'])
    draws = [0]
    real = rng.rand

    def rand():
        draws[0] += 1
        return real()
    rng.rand = rand
    add = lambda *a: log.append([*a, draws[0]])  # noqa: E731
    shl = N(**{k: c.get(k, 0) for k in ('f386', 'f274', 'f360', 'f364', 'f368', 'f4D8', 'f4DC', 'f278', 'f1C')}, f49C=0, f2B=c.get('f2B', 0), fF=c.get('fF', 0),
            f348=list(c.get('f348', [0, 0])))
    run = N(rng=rng, shl=shl, playpen=PLAY, vars={}, cursor=c.get('cursor'), button=c.get('button'), button_prev=c.get('buttonPrev'),
            area=[], crib=[], session=None, tick=c.get('f360', 5), case=None, brains=[],
            sound=lambda s, *a: add('sound', s['id'], *a),
            event=lambda s, *a: add('event', *a),
            cursor_sprite_state=N(xc=N(push_transition_to_neutral=lambda t: add('event', 'cursor.pushTransitionToNeutral', t))))
    if c['fn'] in ('comeOut', 'loadPetz'):
        return come_out_py(c, run, shl, add, log, rng)

    def sprite(n, d):
        t = tabs[n]
        st = N(comment_index=lambda g: t['index'].get(g, -1), bounds=lambda i: list(t['bounds'][i]))
        pl = N(cur=d['cur'], empty=lambda: not d['playing'], push_group=lambda g: add('pushGroup', n, g), reset=lambda b: add('reset', n, int(b)))

        def jump(i):
            pl.cur = i
            add('jumpCut', n, i)
        pl.jump_cut = jump
        return st, {'id': n, 'rect': list(d['spr']), 'player': pl, 'armed': True, 'frame': 0, 'vars': {'moved': bool(d['moved'])}}
    d, k = PC.Door.__new__(PC.Door), PC.Case.__new__(PC.Case)
    q = c['door']
    d.strip, d.s = sprite('door', q)
    d.run, d.case, d.state, d.hold, d.locked = run, k, q['state'], q['hold'], q['locked']
    d.rect, d.lock_rect = list(q['rect']), list(q['lockRect'])
    la = tabs['door']['index']['LockA']
    d.lock_cur, d.lock_lo, d.lock_hi = la + q['lock'], la, la + 6
    if q['logged']:
        d.s['vars']['s3BA4'] = [[0, 0, 1, 1]]
    d.inside = []
    for r in q['inside']:
        b = PC.CaseMixin.__new__(PC.CaseMixin)
        b.pet = N(run=run, s={'rect': list(r), 'vars': {}}, update=lambda *_a: None)
        b.host, b.clip_rect = None, [0, 0, 0, 0]
        d.inside.append(b)
    d.update_filmstrip_and_rect = lambda: add('update', 'door')
    q = c['case']
    k.strip, k.s = sprite('case', q)
    k.run, k.door, k.size, k.travel, k.host_state = run, d, q['size'], bool(c['travel']), q['hostState']
    k.buttons, k.bstate, k.press, k.out = [list(r) for r in q['buttons']], list(q['bstate']), list(q['press']), list(q['out'])
    k.icons, k.toyz, k.cols, k.rows, k.nslots = [[0] * 4, [0] * 4], [0] * 4, 3, 3, 9
    k.slot_w, k.slot_h, k.slot_rects = q['slotW'], q['slotH'], [[0] * 4 for _ in range(9)]
    k.pick_slots, k.pick, k.shelf = [object() if x else None for x in q['slots']], -1, False
    k.ledge = [0] * 4 if q['ledge'] else None
    k.update_filmstrip_and_rect = lambda: add('update', 'case')
    run.adopted = [0] * c['adopted']
    if c['inArea']:
        run.area.append(k.s)
    if c['grab']:
        run.vars['sUserGrab'] = 'p2'
    if c['stop']:
        PC.set_user_stop(run, k.s if c['stop'] == 'case' else {'id': 'p2'})
    if c['fn'] == 'case.runClicks':
        d.run_clicks = lambda r: add('doorRunClicks')
        k.alpo_run_clicks = lambda r: add('alpoRunClicks')
    n, f = c['fn'].split('.')
    if f == 'runUpdate':
        d.run_update(run)
    elif c['fn'] == 'door.runClicks':
        d.run_clicks(run)
    elif f == 'fixRects':
        (d if n == 'door' else k).fix_rects(c['force'])
    elif f == 'setOpen':
        d.set_open(c['open'], c['hold'])
    elif f == 'setDone':
        d.set_done()
    elif f == 'runClicks':
        k.click(run, k.s)
    else:
        k.area_move_code(bool(c['travel']))
    out = {'door': [d.state, int(d.hold), int(d.locked), d.rect, d.lock_rect, d.lock_cur - la, d.s['rect'], int(d.s['vars']['moved'])],
           'inside': [[b.pet.s['rect'], b.clip_rect] for b in d.inside], 'shl': [int(shl.f386), shl.f49C]}
    if n == 'case':
        out['case'] = [k.size, k.buttons, k.bstate, k.press, k.out, k.icons, k.toyz, k.slot_rects, k.host_state, k.s['rect'],
                       int(k.s['vars']['moved']), k.s['vars'].get('s3BB4', [0] * 4), k.ledge or [0] * 4]
    return norm([log, out, rng.seed])


def come_out_py(c, run, shl, add, log, rng):
    import types
    N = types.SimpleNamespace
    k = PC.Case.__new__(PC.Case)
    k.run, k.pick, k.pick_slots = run, c['pick'], ['p2' if x else None for x in c['slots']]
    k.s = None                                           # no sprite, so LoadPetz's SetDirty (0x0055EA91) is not looked at here
    run.case = k
    adopted = [{**a, 'f314': 0, 'module': 'x' if a['module'] else '', 'i': i, 'name': 'Pet %d' % i,
                'loadinfo': {'flags': a.get('flags', 0), 'path': b'\\Resource\\B%d.cat' % i}, 'days_since_out': a['days_since_out']} for i, a in enumerate(c['adopted'])]
    for a in adopted:
        a['with_young'] = bool(a.get('young'))
    pets = [N(pet_id=p['id'], f3E10=p['f3E10'], deleted=bool(p['deleted']), clip_on=1, f4913=0, gm=N(processing=False),
              leave_host=lambda: None, move_alpo_to_here=lambda i=i: add('moveAlpoToHere', 'p%d' % i, -1),
              pet=N(s={'id': 'p%d' % i, 'vars': {'delete': 1} if p['deleted'] else {}},
                    vm=N(fudgers={f: N(aim_off=0, set_fudger_now=lambda v: None) for f in (17, 18)}))) for i, p in enumerate(c['pets'])]
    here = [b for b, p in zip(pets, c['pets']) if p['here'] and not p['dep']]
    new = N(gm=N(processing=True), move_alpo_to_here=lambda: None, new_state=lambda s: None,
            push_layered_uaction=lambda *a: add('pushLayeredUAction', *a))

    def make(e):
        new.i = e['i']
        add('makePet', e['i'])
        return new
    if c.get('f2B'):
        import hostchar as HC

        def make_saver_pet(_run, e):
            add('makePet', e['i'])
            if e['module']:
                add('initPetSprite', e['i'], 1)
                new.no_save = True
                return new
        run.session = N(make_saver_pet=make_saver_pet, transfer_pet=lambda b, r: None)
        env = HC.switch_to_new_environment
        HC.switch_to_new_environment = lambda b: add('switchToNewEnvironment', b.pet.s['id'])
    entry = PC._load_entry
    tail = PC.init_pet_sprite_tail

    def load_entry(case, e, *a):                          # (no such DLL: the port asks before DLLNew)
        if e['module'] == '':
            add('makePet', e['i'])
        return entry(case, e, *a)
    PC._load_entry = load_entry
    PC.init_pet_sprite_tail = lambda b, was_out=False: add('initPetSprite', b.i, int(not was_out))
    try:
        if c['fn'] == 'loadPetz':
            run.session = N(warn_err_message=lambda err, cap, pro, args: add('warnErr', err, cap, pro, *args))
            PC.load_petz(k, shl, adopted, c['id'], bool(c['wasOut']), make, pets, bool(c['errors']))
        else:
            PC.check_for_pet_to_come_out(run, shl, adopted, make, k, here, pets)
    finally:
        PC._load_entry, PC.init_pet_sprite_tail = entry, tail
        if c.get('f2B'):
            HC.switch_to_new_environment = env
    out = {'f348': shl.f348, 'f364': shl.f364, 'f368': shl.f368, 'pick': k.pick, 'slots': ['new' if s is new else s for s in k.pick_slots],
           'days': [a['days_since_out'] for a in adopted]}
    if c.get('f2B'):
        out['pets'] = [[b.f3E10, b.clip_on, b.f4913, *[b.pet.vm.fudgers[f].aim_off for f in (17, 18)], int(b.gm.processing)] for b in pets]
        out['new'] = int(getattr(new, 'no_save', False))
    return norm([log, out, rng.seed])


# ------------------------------------------------------------------------------------- the cases
def cases(n, tabs, seed=5):
    rng = random.Random(seed)
    out = []
    R, C = rng.randint, rng.choice
    bit = lambda p=.5: int(rng.random() < p)  # noqa: E731

    def rect(w, h):
        x, y = R(-90, 640), R(-60, 480)
        return [x, y, x + w, y + h]

    def size(r):
        return r[2] - r[0], r[3] - r[1]
    for i in range(n):
        fn = FNS[i % len(FNS)]
        dt, ct = tabs['door'], tabs['case']
        dc, cc = R(0, dt['index']['LockA']), C([ct['index'][g] for g in (*PC.SIZE_GROUPS, *PC.SIZE_GROUPS_TRAVEL)])
        dr, cr = rect(*size(dt['bounds'][dc])), rect(*size(ct['bounds'][cc]))
        ox, oy = cr[0] - ct['bounds'][cc][0], cr[1] - ct['bounds'][cc][1]
        butts = [PC.offset(ct['bounds'][ct['index'][b]], ox, oy) for b in PC.BUTTONS]
        door = {'cur': dc, 'playing': bit(.25), 'moved': bit(.7), 'spr': dr, 'state': R(0, 2), 'hold': bit(), 'locked': bit(), 'rect': rect(*size(dr)),
                'lockRect': PC.offset(dt['bounds'][dt['index']['LockA']], dr[0] - dt['bounds'][dc][0], dr[1] - dt['bounds'][dc][1]),
                'lock': R(0, 6), 'logged': bit(.8), 'inside': [rect(R(20, 120), R(20, 120)) for _ in range(C((0, 0, 1, 2)))] if fn == 'door.fixRects' else []}
        sz = bit()
        held = C((None, 0, 1, 2, 3, 4))
        bs = [int(held == j) for j in range(5)]
        case = {'cur': cc, 'playing': 0, 'moved': bit(.7), 'spr': cr, 'size': sz, 'buttons': butts, 'bstate': bs,
                'out': [int(b and bit(.3)) for b in bs], 'slots': [bit(), bit()], 'slotW': R(20, 40), 'slotH': R(20, 40), 'ledge': bit(.8), 'hostState': C((2 * sz, 2 * sz, 0, 2))}
        case['press'] = [int(b and not o) for b, o in zip(bs, case['out'])]
        aim = C([door['lockRect'], dr, dr] if fn.startswith('door') else [butts[held or 0]] * 4 + butts)
        cur = [R(aim[0] - 3, aim[2] + 2), R(aim[1] - 3, aim[3] + 2)]
        out.append({'fn': fn, 'seed': R(1, 1 << 30), 'door': door, 'case': case, 'cursor': cur, 'button': bit(), 'buttonPrev': bit(), 'f386': bit(),
                    'grab': bit(.1), 'stop': C((None, None, None, 'case', 'other')), 'adopted': C((0, 2, 2)), 'inArea': bit(.8) if fn != 'case.areaMoveCode' else 1,
                    'travel': C((None, 0, 1)), 'force': bit(.4), 'open': R(0, 2), 'hold': bit()})
        if not out[-1]['inArea']:
            out[-1]['travel'] = None
    return out


def come_out_cases(n, seed=6):
    rng = random.Random(seed)
    R, C = rng.randint, rng.choice
    bit = lambda p=.5: int(rng.random() < p)  # noqa: E731
    out = []
    for _ in range(n):
        na = R(0, 4)
        ids = rng.sample(range(1, 30), na)
        adopted = [{'id': i, 'species': bit(), 'days_since_out': C((0, 0, 0, 1, 5, 40)), 'f1C': C((0, 30, 50, 80)), 'bio7': R(0, 100), 'runaway': bit(.1),
                    'dependent': bit(.1), 'module': bit(.9)} for i in ids]
        pets = [{'id': i, 'f3E10': bit(.2), 'dep': bit(.15), 'deleted': bit(.1), 'here': bit(.9)} for i in rng.sample(ids + [77], C((0, 0, 1, 1, min(2, na))) )]
        for p in pets:
            p['here'] &= not p['deleted']
        f348 = [C([0] + ids) for _ in range(2)] if bit(.5) else [0, 0]
        f360 = C((1, 1, 0x38, 0x38, 0xE, 5, 300, 900, 4000))
        out.append({'fn': 'comeOut', 'seed': R(1, 1 << 30), 'adopted': adopted, 'pets': pets, 'slots': [bit(.3), bit(.3)], 'pick': C((-1, 0, 1)),
                    'f348': f348, 'f274': C((2, 2, 2, 2, 0)), 'f360': f360, 'f364': C((0, f360 - 0x690, f360 - 0x691, f360)), 'f368': C((1, 1, 1, 1, 0, 2, 40)),
                    'f4D8': int(bit(.05)), 'f4DC': bit(.05), 'f278': C((2, 2, 2, 0, 1)), 'f1C': bit(.3)})
    return out


def saver_cases(n, seed=8):
    """CheckForPetToComeOut in the screen saver: pets with young, pets out in the game, "No Pets in SSV"."""
    rng = random.Random(seed)
    out = come_out_cases(n, seed)
    for c in out:
        c.update(f2B=1, fF=int(rng.random() < .1), f274=4, f278=2)
        for a in c['adopted']:
            a['young'] = rng.choice((0, 0, 0, 0, 1, 2))
        for p in c['pets']:                              # (out in the game, not in the saver)
            p['here'] = int(p['here'] and rng.random() < .3)
    return out


def load_petz_cases(n, seed=7):
    """LoadPetz of one of the adopted, from the menu mostly (errors 1).  Its flags: bit 0, a breed of the product."""
    rng = random.Random(seed)
    out = []
    for c in come_out_cases(3 * n, seed):
        if c['adopted'] and len(out) < n:
            for a in c['adopted']:
                a['flags'], a['module'] = rng.randrange(2), int(rng.random() < .6)
            out.append({**c, 'fn': 'loadPetz', 'id': rng.choice(c['adopted'])['id'], 'wasOut': rng.randrange(2), 'pick': rng.randrange(2),
                        'errors': int(rng.random() < .8), 'f278': rng.randrange(3)})
    return out


def num_adopted_py(c):
    import types
    import petmodule as PM
    reg = {}
    ob = types.SimpleNamespace(adopted=[{'brain': None, 'petzinfo': {'dependent': a, 'pregnancy': b}} for a, b in c],
                               ssv=types.SimpleNamespace(f14=99), reg=types.SimpleNamespace(set=reg.__setitem__))
    PM.set_num_adopted_petz(ob)
    return [ob.ssv.f14, reg['SSV Num Adopted']]


def test_petcase(args, Result, run_js):
    import itertools
    from collections import Counter
    r = Result('the pet door and the case')
    w = World()
    num = [c for n in range(5) for c in itertools.combinations_with_replacement([(0, 0), (0, 1), (1, 0), (1, 1)], n)]
    num_js = run_js([{'kind': 'numAdopted', 'cases': num}])[0] if args.js else None
    for i, c in enumerate(num):
        want = w.num_adopted(c)
        for who, got in (('py', num_adopted_py(c)), ('js', num_js[i] if num_js else None)):
            if got is not None:
                r.check(got == want, '' if got == want else '%s SetNumAdoptedPetz %s: %s, emu %s' % (who, c, got, want))
    cs = cases(max(args.n, 1600), w.tables) + come_out_cases(max(args.n, 1600)) + load_petz_cases(max(args.n // 2, 800)) + saver_cases(max(args.n, 1600))
    js = run_js([{'kind': 'petcase', 'cases': cs, 'tables': w.tables, 'PLAY': PLAY}])[0] if args.js else None
    ran, bad = Counter(), Counter()
    for i, c in enumerate(cs):
        try:
            emu = w.run(c)
        except EmuError as ex:
            bad['%s: %s' % (c['fn'], ex)] += 1
            continue
        ran[c['fn'] + ' (saver)' * c.get('f2B', 0)] += 1
        for who, got in (('py', python_side(c, w.tables)), ('js', norm(js[i]) if js else None)):
            if got is not None:
                ok = got == emu
                r.check(ok, '' if ok else '%s %s case %d: %s' % (who, c['fn'], i, diff(emu, got)))
                if not ok:
                    bad['%s %s' % (who, c['fn'])] += 1
    print(dict(ran))
    for k, v in bad.most_common(20):
        print('  ', v, k)
    return r


def diff(a, b):
    if a[0] != b[0]:
        return 'calls: emu %s port %s' % (a[0], b[0])
    return {k: (v, b[1].get(k)) for k, v in a[1].items() if v != b[1].get(k)} or 'rand %s %s' % (a[2], b[2])


TESTS = {'petcase': test_petcase}


def main(argv):
    import argparse
    import emu_tests as ET
    ap = argparse.ArgumentParser()
    ap.add_argument('--n', type=int, default=1000)
    ap.add_argument('--no-js', dest='js', action='store_false')
    a = ap.parse_args(argv)
    ok = True
    for t in TESTS.values():
        ok &= t(a, ET.Result, ET.run_js).report()
    return 0 if ok else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
