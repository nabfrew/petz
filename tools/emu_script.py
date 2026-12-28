"""The script VM in the emulator (tools/emu_tests.py `scriptvm`): two real ScriptSprites, loaded by the original's own
ScriptSprite::ScriptSprite 0x004566F0, InitScriptSprite 0x004575A0 and LoadScripts 0x004584C0 on a breed's files
(tools/emu_ballz.py EmuPet), driven by the same list of random operations as tools/scriptvm.py + tools/petfudge.py and
faithful/scriptvm.js + faithful/petfudge.js: actions, layers, scripts of single verbs, resets, waits for each other, and
PopScript 0x0045D830 frame after frame.  After every operation the whole state is compared: the ScriptSprite's fields,
both BallStates, the stacks, the 59 fudgers, the rects, what was called, and the rand() stream.

Their vtable is PetSprite's; replaced are only SetDrawRect (the rect is stored and logged), DoLocationClipping and
CheckForFootstepCues (logged), GetSpritePtrFromGenericType (the case's sprites), CanISoundAdult and XSoundPlay."""
import hashlib
import json
import os
import random
import struct
import zlib
from types import SimpleNamespace as NS

from emu import UC_HOOK_CODE
import emu_ballz as EB
import scriptvm as VM

CTOR, INIT, LOAD, POP = 0x004566F0, 0x004575A0, 0x004584C0, 0x0045D830
PET_VTABLE, VSLOTS = 0x0059EFC8, 611
SOUND_PLAY, TRANS_POS, TRANS_ACT = 0x00467510, 0x0045AEE0, 0x0045AFE0
G_SHL = 0x00640A40
PAIRS = (('Catz/Calico/LNZ/CA.lnz', 'Dogz/Dalmatian/LNZ/DM.lnz'), ('Dogz/Labrador/LNZ/LR.lnz', 'Dogz/Pig/LNZ/PG.lnz'),
         ('Catz/Bunny/LNZ/BN.lnz', 'Catz/Calico/LNZ/CA.lnz'), ('Dogz/Bulldog/LNZ/BD.lnz', 'Dogz/Dalmatian/LNZ/DM.lnz'))
NAMES = ('me', 'other')
TOYS = {'cursor': 1, 'toy1': 500, 'toy2': 501}
SCREEN = (0, 0, 1024, 768)

# (offset, kind, the VM's attribute[, index]); kinds: i int32, b byte, s sprite
FIELDS = [(0x3016, 'i', 'hdr', 0), (0x301A, 'i', 'hdr', 1), (0x301E, 'i', 'hdr', 2), (0x3022, 'i', 'hdr', 3),
          (0x3028, 'i', 'pose'), (0x302C, 'i', 'start_pose'), (0x3030, 'i', 'action'),
          (0x303C, 'i', 'head_track_acuteness'), (0x3040, 'i', 'head_track_default'), (0x3044, 'i', 'head_track_mode'),
          (0x3048, 'b', 'reverse_head_track'), (0x3240, 'i', 'look_mode'), (0x3034, 'b', 'track_eyes_only'),
          (0x3384, 's', 'tracked'), (0x3374, 's', 'target'), (0x3364, 's', 'swing'), (0x2D60, 'b', 'align_pending'),
          (0x2DC4, 'b', 'align_request'), (0x2DC5, 'b', 'align_setup'), (0x3389, 'b', 'dl_remove'), (0x3388, 'b', 'dl_safe'),
          (0x2FC0, 'i', 'loop_depth'), (0x2D64, 'i', 'depth'), (0x3015, 'b', 'suppress'), (0x3014, 'b', 'f3014'),
          (0x1D8, 'i', 'dialog'), (0x2F94, 'i', 'frames_played'), (0x2F88, 'i', 'glue_2f88'), (0x2F8C, 'i', 'motion_frame'),
          (0x2F90, 'i', 'motion_scale'), (0x304C, 'i', 'pivot'), (0x2DF0, 'i', 'rb_n'), (0x2DF4, 'i', 'rb_i'),
          (0x3068, 'i', 'cue_main'), (0x306C, 'i', 'cue_layer'), (0x2D49, 'b', 'advanced'),
          (0x2DC0, 'i', 'script_rand_idx'), (0x3230, 'i', 'f3230'), (0x2D38, 'b', 'swing_flag_roll'),
          (0x2D39, 'b', 'swing_flag_tilt'), (0x2D3A, 'b', 'swing_auto_len'), (0x2D3C, 'i', 'swing_len')]
FIELDS += [(0x305C + 4 * i, 'i', 'target_args', i) for i in range(3)] + [(0x2DC8 + 4 * i, 'i', 'align_args', i) for i in range(3)]
FIELDS += [(o + 4 * i, 'i', k, i) for o, k in ((0x2D68, 'layer_base'), (0x2D7C, 'layer_action'), (0x2D90, 'layer_repeat'),
                                               (0x2DA4, 'layer_cond')) for i in range(5)]
FIELDS += [(0x2DB8 + i, 'b', 'layer_rot', i) for i in range(5)]
FIELDS += [(o + 4 * i, 'i', k, i) for o, k in ((0x2F98, 'loop_count'), (0x2FC4, 'loop_start'), (0x2FEC, 'loop_cond')) for i in range(10)]
FIELDS += [(0x3050 + 4 * i, 'i', 'wait_save', i) for i in range(3)]
BALLSTATE = [(0, 'frame'), (4, 'tick'), (8, 'scale_xyz', 0), (0xC, 'scale_xyz', 1), (0x10, 'scale_xyz', 2), (0x14, 'pet_scale'),
             (0x1C, 'leg', 0), (0x20, 'leg', 1), (0x3C, 'ball_scale'), (0x40, 'rot'), (0x44, 'tilt'), (0x48, 'roll'),
             (0x4C, 'after_tilt'), (0x54, 'head', 0), (0x58, 'head', 1), (0x5C, 'head', 2), (0x68, 'eye_size', 1),
             (0x6C, 'eye_size', 0), (0x70, 'lids', 0), (0x74, 'lids', 1), (0x78, 'eye_grow'), (0x8C, 'blend_frame'),
             (0x90, 'blend_pct'), (0x94, 'blend_off', 0), (0x98, 'blend_off', 1), (0x9C, 'blend_off', 2), (0xA0, 'pivot'),
             (0xA4, 'pre', 0), (0xA8, 'pre', 1), (0xAC, 'pre', 2), (0x124, 'heading')]
BALLSTATE += [(o + 4 * i, k, i) for o, k in ((0xB4, 'diff_a'), (0xC8, 'diff_b')) for i in range(5)]


def s32(v):
    v = int(v) & 0xFFFFFFFF
    return v - (1 << 32) if v & 0x80000000 else v


def full(count):
    """Pushing goes on while the current stack holds less than this (it has room for 5000)."""
    return count > 1200


# ---------------------------------------------------------------------------------------- the original


class EmuScript:
    """The two pets of a session in the emulator."""

    def __init__(self, ed, pds, seed, start):
        self.ed, self.e, self.log = ed, ed.e, []
        e = self.e
        self.pets = [EB.EmuPet(ed, pd, 1) for pd in pds]
        self.env = ed.load_env
        shl = self.shl = self.env.shl
        e.write(shl + 0x2AC, struct.pack('<4i', *SCREEN))
        e.w32(shl + 0x30, 1)
        self.adult = 1
        self._vtable()
        self.addr, self.names = {}, {0: None}
        for n in TOYS:
            self._name(n, self._new(self.pets[0]))
        e.holdrand = seed
        for n, p in zip(NAMES, self.pets):
            t = self._new(p)
            self._name(n, t)
            self._load(t, p, start[n])

    def _name(self, n, a):
        self.addr[n], self.names[a] = a, n

    def _vtable(self):
        e = self.e
        if not hasattr(self.ed, 'script_vtable'):
            words = list(struct.unpack('<%dI' % VSLOTS, e.read(PET_VTABLE, 4 * VSLOTS)))
            now = self.ed.script_now = {}

            def stub(off, n, name):
                words[off // 4] = e.stub(lambda em, a: getattr(now['s'], name)(e.reg('ecx'), a), n, 'thiscall')
            stub(0x2C, 1, 'set_draw_rect')
            stub(0xE4, 1, 'location_clipping')
            stub(0xF0, 1, 'footstep_cues')
            stub(0x118, 1, 'generic_sprite')
            stub(0x8E0, 0, 'can_i_sound_adult')
            self.ed.script_vtable = e.alloc_words(words)
            e.write(SOUND_PLAY, b'\xC2\x10\x00')                      # DxSHandle XSoundPlay(uint, XSoundFX const &, void const *): ret 0x10
            e.uc.hook_add(UC_HOOK_CODE, lambda uc, a, size, _: now['s'].sound_play(), begin=SOUND_PLAY, end=SOUND_PLAY)
        self.ed.script_now['s'] = self

    def _new(self, p):
        e = self.e
        t = e.alloc(0x5000)
        e.call(CTOR, 1, this=t)
        e.w32(t, self.ed.script_vtable)
        e.w32(t + 4, self.env.library('/'.join(p.pd.lnz_path.replace('\\', '/').split('/')[-4:-2])))
        return t

    def _load(self, t, p, start):
        import draw_pet
        e, env = self.e, self.env
        prefix = p.pd.library[1]
        path = '\\PtzFiles\\%s\\' % prefix.capitalize()
        e.call(INIT, env.cstr(path), p.lz, env.cstr(prefix), 0, 0, this=t)
        frames = draw_pet.breed_frames(p.pd.breed)
        if frames:
            e.call(EB.LOAD_BREED_FRAMES, env.cstr(frames), this=e.u32(t + 0x3080))
        child = VM.breed_scp(p.pd.lnz_path)
        e.call(LOAD, env.cstr(path + prefix + '.scp'), env.cstr(path + os.path.basename(child)) if child else 0, 0, 0, this=t)
        for bs in (0x3084, 0x31B8):
            e.write(t + bs + 0x14, struct.pack('<i', start['scales'][0]))
            e.write(t + bs + 0x3C, struct.pack('<i', start['scales'][1]))
        for i, b in enumerate(start['fudgers']):
            e.write(t + 0x1E0 + 0xB8 * i, b)
        e.w32(t + 0x3038, 8)                          # InitPetSprite 0x0054D31A
        e.w8(t + 0x2D3A, 1)                           # the PetSprite ctor 0x0054C0DC
        e.write(t + 0x140, struct.pack('<4i', *start['rect']))

    # ---- what the vtable answers
    def set_draw_rect(self, t, a):
        r = self.e.read(a[0], 16)
        self.e.write(t + 0x140, r)
        self.log.append(['setdrawrect', self.names[t], list(struct.unpack('<4i', r))])
        return 0

    def location_clipping(self, t, a):
        self.log.append(['clip', self.names[t], self.e.s32s(a[0], 4)])
        return 0

    def footstep_cues(self, t, a):
        return 0

    def generic_sprite(self, t, a):
        k = s32(a[0])
        if k == 3:
            return self.addr['other' if self.names[t] == 'me' else 'me']
        return next((self.addr[n] for n, i in TOYS.items() if i == k), 0)

    def can_i_sound_adult(self, t, a):
        return self.adult

    def sound_play(self):
        t, sp = self.e.reg('ecx'), self.e.reg('esp')
        self.log.append(['sound', self.names[t], self.e.u32(sp + 8), self.e.s32s(t + 8, 3) + [self.e.u8(t + 0x14)]])

    # ---- the operations
    def do(self, op):
        e, k = self.e, op[0]
        if k == 'rect':
            r = struct.pack('<4i', *op[2])
            e.write(self.addr[op[1]] + 0x140, r)
            return None
        if k == 'mouse':
            e.write(self.shl + 0x2F8, struct.pack('<6i', *sum(op[1], [])))
            return None
        if k == 'adult':
            self.adult = op[1]
            return None
        t = self.addr[op[1]]
        a = op[2:]
        if k == 'saved':
            e.w32(t + 0x32EC, a[0])
            return None
        if k == 'pop':
            return e.call(POP, this=t) & ~2              # (bit 1, "the target is in the focus rect": nothing reads it)
        if k in ('push', 'elements', 'transition', 'toaction') and full(e.s32(e.u32(t + 0x3418) + 0x90)):
            return 'full'
        if k == 'layer' and full(e.s32(e.u32(t + 0x341C + 4 * a[3]) + 0x90)):
            return 'full'
        if k == 'elements':
            e.call(e.u32(e.u32(t) + 0x90), t, *a[0])       # __cdecl, the sprite first
            return None
        if k == 'transition':
            e.call(TRANS_POS, a[0], this=t)
            return None
        if k == 'toaction':
            e.call(TRANS_ACT, a[0], this=t)
            return None
        slot, ret = {'push': (0xAC, 1), 'layer': (0xB8, 0), 'resetlayer': (0xB4, 0), 'reset': (0x84, 0), 'params': (0x88, 0),
                     'suppress': (0xBC, 0), 'stopwait': (0xA0, 0), 'frames': (0x98, 1), 'layerframes': (0x94, 1)}[k]
        if k == 'push':
            a = list(a) + [0]
        if k == 'stopwait':
            a = [self.addr['other' if op[1] == 'me' else 'me']]
        v = s32(e.call(e.u32(e.u32(t) + slot), *a, this=t))
        return (v & 0xFF if k == 'layerframes' else v) if ret else None

    def state(self, n):
        e, t = self.e, self.addr[n]
        mem = e.read(t, 0x3430)
        out = {}
        for f in FIELDS:
            if f[1] == 'b':
                v = mem[f[0]]
            else:
                v = struct.unpack_from('<i', mem, f[0])[0]
                if f[1] == 's':
                    v = self.names[v & 0xFFFFFFFF]
            out[f[2] + (str(f[3]) if len(f) > 3 else '')] = v
        for bs, o in (('cbs', 0x3084), ('nbs', 0x31B8)):
            for f in BALLSTATE:
                out['%s.%s%s' % (bs, f[1], f[2] if len(f) > 2 else '')] = struct.unpack_from('<i', mem, o + f[0])[0]
            out[bs + '.norot'] = list(mem[o + 0xDC:o + 0xE1])
        out['rb'] = list(struct.unpack_from('<%di' % max(0, min(out['rb_n'], 100)), mem, 0x2DF8))
        out['rect'] = list(struct.unpack_from('<4i', mem, 0x140))
        out['cur'] = next(i for i in range(6) if e.u32(t + 0x3400 + 4 * i) == e.u32(t + 0x3418))
        for i, o in enumerate(range(0x3400, 0x3430, 4)):
            if o == 0x3418:
                continue
            if not e.u32(t + o):                         # (a mouse or a toy has fewer)
                out['stack%d' % i] = [0, 0, 0, []]
                continue
            q = struct.unpack('<41I', e.read(e.u32(t + o), 0xA4))
            cnt, cur = s32(q[0x90 // 4]), s32(q[0x98 // 4])
            out['stack%d' % i] = [cnt, cur, s32(q[0x84 // 4]), e.s32s(q[0x9C // 4] + 4 * cur, max(0, cnt - cur))]
        out['last'] = hash_ints(e.s32s(e.u32(t + 0x33FC), e.s32(t + 0x339C)))
        out['fudgers'] = [mem[0x1E0 + 0xB8 * i:0x1E0 + 0xB8 * (i + 1)] for i in range(59)]
        return out


def hash_ints(v):
    """The indices and values that are not -1."""
    return [[i, x] for i, x in enumerate(v) if x != -1]


# ---------------------------------------------------------------------------------------- the port


class PyScript:
    """The same two pets on tools/scriptvm.py and tools/petfudge.py."""

    def __init__(self, paths, seed, rects):
        import petfudge
        from render_ballz import MsvcRand
        self.log, self.rng = [], MsvcRand(seed)
        self.sp = {n: {'id': n, 'pet': None, 'rect': [0, 0, 0, 0]} for n in ('me', 'other') + tuple(TOYS)}
        self.run = NS(cursor_rect=[0, 0, 0, 0], mouse_hist=[[0, 0]] * 3)
        self.vms = {}
        for n, path in zip(NAMES, paths):
            vm = self.vms[n] = self._vm(n, path)
            pet = NS(vm=vm, xb=vm.fd.xb, s=self.sp[n], run=self.run, brain=None)
            self.sp[n]['pet'], self.sp[n]['rect'] = pet, list(rects[n])
            for st in (vm.cbs, vm.nbs):
                st['pet_scale'], st['ball_scale'] = vm.fd.xb.L.defaultScales[:2]
            petfudge.PetFudge(pet)
            vm.sprite = self._sprite(n, vm)

    def _vm(self, n, path):
        keep = {}
        make = VM.MsvcRand
        VM.MsvcRand = lambda s: self.rng
        try:
            vm = VM.make_pet(path)
        finally:
            VM.MsvcRand = make
        env = vm.env
        env.screen = lambda: SCREEN
        env.can_sound_adult = True                      # (as EmuScript.adult at the start)
        env.sprites = {1: self.sp['cursor']}
        for t, i in TOYS.items():
            if i >= 100:
                env.session_id(self.sp[t], i)
        env.other_fn = lambda: self.sp['other' if n == 'me' else 'me']
        ev = vm.ev

        def hook(*a):
            if a[0] == 'soundPlay':
                self.log.append(['sound', n, a[1], list(keep['snd'])])
            elif a[0] in ('soundSetVolume', 'soundSetPan', 'soundSetPitch', 'soundLoop'):
                i = ('soundSetVolume', 'soundSetPan', 'soundSetPitch', 'soundLoop').index(a[0])
                keep['snd'][i] = a[1] if i < 3 else int(a[1] != 0)
            ev(*a)
            vm.events = []
        keep['snd'] = [100, 0, 0, 0]
        vm.ev = hook
        return vm

    def _sprite(self, n, vm):
        import petsprite as PS
        sp, xb = self.sp[n], vm.fd.xb

        def clip(rect):
            self.log.append(['clip', n, list(rect)])

        def draw_rect(rect):
            sp['rect'] = list(rect)
            self.log.append(['setdrawrect', n, list(rect)])
        return NS(get_draw_rect=lambda: list(sp['rect']), location_clipping=clip, set_draw_rect=draw_rect,
                  move_frame_rect=lambda r, a, b: PS.move_frame_rect(xb, r, a, b),
                  move_frame_rect_ball=lambda r, a, b, ball: PS.move_frame_rect_ball(xb, r, a, b, ball))

    def do(self, op):
        k = op[0]
        if k == 'rect':
            self.sp[op[1]]['rect'] = list(op[2])
            if op[1] == 'cursor':
                self.run.cursor_rect = list(op[2])
            return None
        if k == 'mouse':
            self.run.mouse_hist = [tuple(p) for p in op[1]]
            return None
        if k == 'adult':
            for vm in self.vms.values():
                vm.env.can_sound_adult = bool(op[1])
            return None
        vm, a = self.vms[op[1]], op[2:]
        if k == 'saved':
            vm.env.env_saved = a[0]
            return None
        if k == 'pop':
            return vm.pop_script()
        if k in ('push', 'elements', 'transition', 'toaction') and full(vm.cur.count):
            return 'full'
        if k == 'layer' and full(vm.layers[a[3]].count):
            return 'full'
        if k == 'elements':
            return vm.push_script_elements(*a[0])
        if k == 'push':
            return vm.push_stored_action(*a)
        if k == 'transition':
            vm.push_transition_to_neutral_pos(a[0])
        elif k == 'toaction':
            vm.push_transition_to_action(a[0])
        elif k == 'layer':
            vm.push_layered_action(*a)
        elif k == 'resetlayer':
            vm.reset_layered_action(a[0])
        elif k == 'reset':
            vm.reset_stack(*a)
        elif k == 'params':
            vm.reset_params()
        elif k == 'suppress':
            vm.suppress = 1                              # SupressNextAutoTransition 0x0045B600
        elif k == 'stopwait':
            vm.stop_waiting_for_other_pet(self.vms['other' if op[1] == 'me' else 'me'])
        elif k == 'frames':
            return vm.get_num_frames_remaining()
        elif k == 'layerframes':
            return vm.layered_frames_remaining(a[0])
        else:
            raise ValueError(k)
        return None

    def state(self, n):
        vm, out = self.vms[n], {}
        for f in FIELDS:
            v = getattr(vm, f[2])
            if len(f) > 3:
                v = v[f[3]]
            out[f[2] + (str(f[3]) if len(f) > 3 else '')] = (self._nm(v) if f[1] == 's' else int(v) & 0xFF if f[1] == 'b' else s32(v))
        for bs in ('cbs', 'nbs'):
            st = getattr(vm, bs)
            for f in BALLSTATE:
                v = st[f[1]]
                out['%s.%s%s' % (bs, f[1], f[2] if len(f) > 2 else '')] = s32(v[f[2]] if len(f) > 2 else v)
            out[bs + '.norot'] = [int(x) for x in st['diff_norot']]
        out['rb'] = [s32(v) for v in vm.rb_list[:max(0, min(vm.rb_n, 100))]]
        out['rect'] = list(self.sp[n]['rect'])
        out['cur'] = vm.stacks.index(vm.cur)
        for i, st in enumerate(vm.stacks + [None] + vm.layers):
            if st is not None:
                out['stack%d' % i] = [st.count, st.cursor, st.sdepth, [s32(v) for v in st.data[st.cursor:max(st.cursor, st.count)]]]
        out['last'] = hash_ints(vm.last_script)
        out['fudgers'] = [f.to_bytes() for f in vm.fudgers]
        return out

    @staticmethod
    def _nm(v):
        return v['id'] if isinstance(v, dict) else v

    def start(self):
        return {n: {'scales': list(self.vms[n].fd.xb.L.defaultScales[:2]), 'fudgers': [f.to_bytes() for f in self.vms[n].fudgers],
                    'rect': list(self.sp[n]['rect'])} for n in NAMES}


# ---------------------------------------------------------------------------------------- the operations of a session


def verbs_of(vm):
    """The verbs of a pet's own scripts with their arguments: {verb: [args, ...]}, and its frames."""
    out, frames, pool = {}, [], vm.pool
    for r in vm.actions:
        p = r.pool_off
        for _ in range(r.n_scripts):
            q, end = p + 2, p + pool[p]
            while q < end and pool[q] != VM.END:
                v = pool[q]
                q += 1
                if v < VM.VB:
                    frames.append(v)
                    continue
                a = q
                for _k in range(VM.NARGS[v - VM.VB]):
                    q += 3 if pool[q] == VM.RAND else 1
                out.setdefault(v - VM.VB, []).append(list(pool[a:q]))
            p += pool[p]
    return out, frames


def make_ops(rng, vms, ticks):
    """`ticks` frames for each of the two pets with random operations between them."""
    src = {n: verbs_of(vms[n]) for n in NAMES}
    ops = []
    B = VM.VB

    def rect():
        x, y = rng.randrange(0, 1000), rng.randrange(100, 760)
        w, h = rng.randrange(1, 160), rng.randrange(1, 160)
        return [x - w, y - h, x, y]

    def num(lo, hi):
        """A number, or now and then rand2(lo, hi) as the scripts have it."""
        if rng.random() < 0.15:
            a = rng.randint(lo, hi)
            return [VM.RAND, a, rng.randint(a, hi)]
        return [rng.randint(lo, hi)]

    def verb(n):
        """One verb: with the arguments of one of the breed's scripts, or made up."""
        verbs, frames = src[n]
        f = lambda: rng.choice(frames)
        a = lambda: rng.randrange(len(vms[n].actions))
        fu = lambda: [rng.randrange(0, 0x48) if rng.random() < 0.5 else (rng.choice(verbs[0x3A])[0] if 0x3A in verbs else 1)]
        tok = lambda: [rng.choice([1, 3, 3, 500, 501])]
        L = lambda: [rng.randrange(5)]
        made = {
            0x03: lambda: [], 0x04: lambda: num(-12, 40) + num(0, 1000) + num(0, 700), 0x05: lambda: [],
            0x07: lambda: fu() + num(-100, 100), 0x08: lambda: [f(), f()] + num(0, 100), 0x09: lambda: num(0, 31),
            0x0A: lambda: num(0, 9), 0x0B: fu, 0x0C: lambda: [], 0x0D: lambda: [], 0x0E: lambda: num(1, 5), 0x0F: fu,
            0x10: tok, 0x13: lambda: [], 0x14: lambda: num(-2, 70), 0x17: lambda: num(0, 1000) + num(0, 700),
            0x18: lambda: num(0, 1000) + num(0, 700), 0x19: lambda: [], 0x1A: lambda: [], 0x1B: tok, 0x1C: tok, 0x1D: lambda: [],
            0x1E: lambda: [], 0x1F: lambda: [], 0x20: lambda: [], 0x21: lambda: num(0, 9), 0x22: lambda: num(0, 9) + num(0, 9),
            0x23: lambda: num(0, 9) * 3, 0x24: lambda: num(0, 9) * 4, 0x25: lambda: num(0, 9) * 5, 0x26: lambda: num(0, 9) * 6,
            0x27: lambda: [a()] + num(0, 3), 0x28: lambda: [a()] + num(0, 2), 0x29: lambda: [a()] + num(0, 2),
            0x2A: lambda: [a()] + num(0, 3) + L(), 0x2B: lambda: [a()] + num(0, 3) + L() + [f()],
            0x2C: lambda: num(0, 2) + [a(), a()] + num(1, 2) + L(), 0x2D: lambda: num(0, 2) + [a(), a()] + num(1, 2) + L() + [f()],
            0x2E: lambda: [a()], 0x30: fu, 0x31: fu, 0x32: lambda: [rng.randrange(-1, 5)],
            0x36: lambda: [f(), f()] + num(-1, 60), 0x37: lambda: fu() + num(1, 3000) + num(0, 9) + num(0, 100) + num(0, 9),
            0x38: lambda: fu() + num(-20, 20), 0x39: lambda: fu() + num(0, 3000), 0x3A: lambda: fu() + num(-120, 120),
            0x3B: lambda: fu() + num(-120, 120), 0x3C: lambda: num(-1, 40), 0x3D: lambda: num(0, 3),
            0x3E: lambda: [f(), rng.randrange(-1, 5)], 0x3F: lambda: num(0, 100), 0x40: lambda: [f()] + num(0, 100),
            0x41: lambda: num(0, 1), 0x42: lambda: num(-2, 60), 0x43: lambda: [], 0x44: lambda: num(0, 1), 0x45: lambda: num(-99, 99),
            0x50: lambda: num(-99, 99), 0x51: lambda: num(-99, 99), 0x52: lambda: num(0, 100), 0x53: lambda: [],
            0x5B: fu, 0x5C: fu, 0x5D: lambda: [rng.randrange(-1, 5)], 0x61: lambda: [rng.choice([0, 1, 3, 500])] + num(0, 99) + num(0, 99) + num(1, 9),
            0x62: lambda: [], 0x15: lambda: [], 0x16: lambda: []}
        for k in range(10):
            made[0x46 + k] = lambda k=k: sum((num(-1, 60) for _ in range(k % 5 + 1)), [])
        v = rng.choice(list(made))
        if v in verbs and rng.random() < 0.4 and v not in (0x27, 0x28, 0x29):
            return [B + v] + rng.choice(verbs[v])
        return [B + v] + made[v]()

    def script(n, deep=0):
        frames = src[n][1]
        out = []
        for _ in range(rng.randrange(1, 6)):
            k = rng.random()
            if k < 0.35:
                v = verb(n)
                if not deep or v[0] != B + 3:             # (alignScripts eats a frame: a loop with it may never end)
                    out += v
            elif k < 0.7 or deep > 2 or len(out) > 14:
                f = rng.choice(frames)
                out += [f, f] if rng.random() < 0.3 else [f]
            else:
                o = rng.choice([0x55, 0x55, 0x56, 0x57, 0x58, 0x5A])
                head = {0x55: num(0, 3), 0x56: num(0, 2) + num(0, 100), 0x57: num(0, 100)}.get(o, [])
                # (a frame in every loop: 999 rounds without one never end)
                out += [B + o] + head + script(n, deep + 1) + [rng.choice(frames), B + rng.choice([0x11, 0x12])]
                if o in (0x56, 0x57) and rng.random() < 0.5:
                    out += [B + 0x59] + script(n, deep + 1) + [B + 0x11]
        return out

    for t in range(ticks):
        for n in NAMES:
            vm = vms[n]
            other = 'other' if n == 'me' else 'me'
            while rng.random() < 0.4:
                k = rng.choice(['push', 'push', 'push', 'elements', 'elements', 'elements', 'layer', 'resetlayer', 'reset', 'reset',
                                'params', 'suppress', 'stopwait', 'frames', 'layerframes', 'transition', 'toaction', 'rect', 'mouse',
                                'adult', 'saved'])
                if k == 'push':
                    ops.append([k, n, rng.randrange(len(vm.actions)), rng.choice([-1, -1, 0, 1, 5])])
                elif k == 'elements':
                    s = script(n)
                    if len(s) < 29:                       # PushScriptElements takes at most 30
                        ops.append([k, n, s + [VM.END]])
                elif k == 'layer':
                    ops.append([k, n, rng.randrange(len(vm.actions)), rng.choice([-1, 0, 1]), rng.choice([0, 1, 2, 999]), rng.randrange(5),
                                rng.choice([-1, -1, rng.choice(src[n][1])])])
                elif k in ('resetlayer', 'layerframes'):
                    ops.append([k, n, rng.randrange(5)])
                elif k == 'reset':
                    ops.append([k, n, rng.choice([0, 1, 1, 2]), rng.choice([5, 5, 0, 3, 12])])
                elif k == 'params':
                    if rng.random() < 0.2:
                        ops.append([k, n])
                elif k in ('suppress', 'stopwait', 'frames'):
                    ops.append([k, n])
                elif k == 'transition':
                    ops.append([k, n, rng.choice([-12, -11, rng.randrange(vm.hdr[0])])])
                elif k == 'toaction':
                    ops.append([k, n, rng.randrange(len(vm.actions))])
                elif k == 'rect':
                    ops.append([k, rng.choice([n, other, 'cursor', 'toy1', 'toy2']), rect()])
                elif k == 'mouse':
                    ops.append([k, [[rng.randrange(1024), rng.randrange(768)] for _ in range(3)]])
                elif k == 'adult':
                    ops.append([k, rng.randrange(2)])
                elif k == 'saved':
                    ops.append([k, n, int(rng.random() < 0.3)])
            ops.append(['pop', n])
    return ops


# ---------------------------------------------------------------------------------------- comparison


def same_fudger(a, b):
    import fudger as FG
    if a == b:
        return None
    x, y = FG.Fudger.from_bytes(a), FG.Fudger.from_bytes(b)
    for _off, k, c in FG._LAYOUT:
        p, q = getattr(x, k), getattr(y, k)
        if k != 'f24' and p != q and not (c == 'd' and (p != p and q != q or abs(p - q) <= 1e-9 * max(abs(p), abs(q), 1e-9))):
            return '%s %r / %r' % (k, p, q)
    return None


def first_diff(want, got):
    for k in want:
        if k == 'fudgers':
            for i, (a, b) in enumerate(zip(want[k], got[k])):
                d = same_fudger(a, b)
                if d:
                    return 'fudger %d %s' % (i, d)
        elif want[k] != got[k]:
            return '%s: emu %r port %r' % (k, want[k], got[k])
    return None


def js_diff(keys, want, got):
    for name, a, b in zip(('returns', 'calls', 'rand'), want, got):
        if a != b:
            return '%s py %r js %r' % (name, a, b)
    for n, a, b in zip(NAMES, want[3:], got[3:]):
        for k, x, y in zip(keys, a, b):
            if x != y:
                if k == 'fudgers':
                    i = next(i for i in range(59) if x[i] != y[i])
                    k, x, y = 'fudger %d' % i, x[i], y[i]
                return '%s %s: py %r js %r' % (n, k, x, y)
    return 'the same values, another JSON text'


def flat(st):
    """A state as tools/emu_script.mjs lists it."""
    return [[b.hex() for b in v] if k == 'fudgers' else v for k, v in st.items()]


def test_scriptvm(args, Result, run_js):
    """`--n`: frames per pet and session; SESSIONS=k sessions (default 8), SEED=first seed."""
    import draw_pet
    import emu_tests
    r = Result('ScriptSprite')
    first, count = int(os.environ.get('SEED', 1)), int(os.environ.get('SESSIONS', 8))
    left = 0
    for sess in range(first, first + count):
        paths = [os.path.join(VM.ROOT, 'res', p) for p in PAIRS[sess % len(PAIRS)]]
        rng = random.Random(sess)
        rects = {n: [300 + 300 * i, 400, 420 + 300 * i, 520] for i, n in enumerate(NAMES)}
        py = PyScript(paths, sess, rects)
        ops = make_ops(rng, py.vms, args.n)
        ed = emu_tests.EmuDraw(1)
        emu = EmuScript(ed, [draw_pet.PetDrawer(p, seed=1) for p in paths], sess, py.start())
        done, sums, alls = 0, [], []
        for i, op in enumerate(ops):
            want_r = got_r = None
            try:
                want_r = emu.do(op)
            except Exception as ex:                     # noqa: BLE001
                left += 1
                print('session %d op %d %r: the original stops: %s' % (sess, i, op[:4], ex))
                break
            try:
                got_r = py.do(op)
            except Exception as ex:                     # noqa: BLE001
                r.check(False, 'session %d op %d %r: the port stops: %r' % (sess, i, op, ex))
                break
            if all(any(k.startswith('stack') and v[0] < 0 for n in NAMES for k, v in s.state(n).items()) for s in (emu, py)):
                left += 1                               # both read the words below the stack, not the same ones
                print('session %d op %d: a made-up script popped more than its stack holds, in the original too' % (sess, i))
                emu.log.clear()
                break
            bad = None
            if want_r != got_r:
                bad = 'returns emu %r port %r' % (want_r, got_r)
            elif emu.log != py.log:
                bad = 'calls emu %r port %r' % (emu.log, py.log)
            elif emu.e.holdrand != py.rng.s:
                bad = 'rand'
            else:
                below = False
                for n in NAMES:
                    want, got = emu.state(n), py.state(n)
                    # popped below the stack within this very operation: its depth is a word from below it by now
                    for k in [k for k in want if k.startswith('stack') and want[k][0] < 0 and want[k][:2] == got[k][:2]]:
                        below |= want[k] != got[k]
                        want[k] = got[k]
                    d = first_diff(want, got)
                    bad = bad or d and '%s %s' % (n, d)
                if below and not bad:
                    left += 1
                    print('session %d op %d: a made-up script popped more than its stack holds, in the original too' % (sess, i))
                    break
            if args.js and not bad:
                text = json.dumps([got_r, list(py.log), py.rng.s, flat(py.state('me')), flat(py.state('other'))], separators=(',', ':')).encode()
                alls.append(zlib.compress(text, 1))
                sums.append(hashlib.md5(text).hexdigest())
            emu.log.clear()
            py.log.clear()
            r.check(bad is None, 'session %d op %d %r: %s' % (sess, i, op, bad))
            if bad:
                break
            done = i + 1
        print('session %d: %d of %d operations' % (sess, done, len(ops)))
        if args.js:
            js = run_js([{'kind': 'scriptvm', 'seed': sess, 'paths': list(PAIRS[sess % len(PAIRS)]), 'toys': TOYS, 'screen': SCREEN,
                          'rects': rects, 'fields': FIELDS, 'ballstate': BALLSTATE, 'ops': ops, 'sums': sums}])[0]
            r.n += js['at']
            if js['at'] < len(sums):
                keys = list(py.state('me'))
                r.check(False, 'session %d op %d %r: js %s' % (sess, js['at'], ops[js['at']],
                                                              js.get('stops') or js_diff(keys, json.loads(zlib.decompress(alls[js['at']])), js['all'])))
    print('left: %d' % left)
    return r


TESTS = {'scriptvm': test_scriptvm}
