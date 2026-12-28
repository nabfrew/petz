#!/usr/bin/env python3
"""The breed DLLs' pet-creation overrides, as data: vslot 0x444 (InitPet), vslot 0x440
(InitBreedSprite, the travel hosts' entry) and vslot 0x448 (the InitNewPetSprite hook).

  vslot 0x444 InitPet(const LoadInfo &, bool)   (Sprite_Adpt::LoadPetz 0x005599C0, Sprite_Case::
      LoadPetz 0x0055E9E0, FixUpVersionIIPetz 0x005568B0): PetSprite::InitPetSprite 0x0054CF90(li,
      EChrz (0 cat, 1 dog), the breed's LNZ, the species SCP, the breed SCP, the bool, female %),
      then the banner-event list (pet +0x364C vslot 8: BEvent_<breed>.txt when the AncestryInfo
      +0x30 flag is set, else BEvent_<species>_Mixed.txt).  The female % is an immediate: 50, or
      75 for Calico.
  vslot 0x440 InitBreedSprite(const LoadInfo &, char *lnz, bool, bool flag)   (DownloadArea::
      CreateHostCharacter 0x00529AC0): the exe's PetSprite::InitBreedSprite 0x0054C300 is an
      empty `ret 0x10`; ten breeds (the ones the travel scenes use as hosts) override it with
      InitPetSprite(li, EChrz, lnz, species SCP, a breed SCP, the bool, flag ? 100 : 0)
      (`neg al; sbb eax, eax; and eax, 0x64`): the host's sex is the area's flag (the draw is made).
  vslot 0x448 (no arguments; InitNewPetSprite 0x0051B7B0 calls it after +0x1C / +0x28 / +0x20 /
      +0x24): the exe's slot is _purecall, every breed overrides it.  An op list:
        ['pc', var, n]                 var = percentChance(n) (vslot 0x2BC): one draw
        ['if', var, then, else]        a branch on it
        ['rand2', off, lo, hi]         PetzInfo+off = rand2(lo, hi) 0x0046C0E0 (one draw unless hi <= lo)
        ['set', off, value, size]      PetzInfo+off = value (size 4 or 1)
  InitPet's tail (only the extra breeds have one; Bunny 0x10001330): `breedFrames`, the string
      given to XBallzDataBase::LoadBreedFrames 0x00428B80 on the pet's XBallz (+0x3080) right after
      InitPetSprite and the banner list (Bunny "\\PtzFiles\\cat\\bn\\BN.bhd": the BN library, frames
      16040..16627, chained after CAT's: tools/ballz_pose.py load_breed_frames); `goals`, each
      Goal::Goal(class, name, bool, fourcc) 0x004B8520 + SBehaviorRegistry::RegisterGoal (Bunny
      0x4E96 "bunnyStuff" 'DEF ': its Filter 0x100019B0 returns 0 and nothing reads the index it
      keeps at +0x4BF4, so it is never chosen; then the 'BUN' plan,
      tools/petsprite.py).  The filmstrips it loads are the `icons` below.
  Small overrides of the class (null: the exe's): `isCatz` / `isDogz` (vslots 0x14 / 0x18: Bunny
      and Pig answer false to both), `eyesNormal` (vslot 0x3BC: null = CharacterSprite's, 'rand2'
      = Calico / Mutt's four rand2 draws, else {aim: [[fudger offset, target] x 4], pure, va}:
      immediates, no draws; Alley Cat's also calls SetPetBiorhythm3, pure false), `icons` (vslots
      0x454 GetCaseIcon / 0x458 GetAdptIcon: {case: [F, M], adpt: [F, M]} filmstrip names in the
      breed DLL, by PetzInfo+0x5BBA0), `postureLayer` (vslot 0x554 GetPostureLayerToDo's constant).

The ops come from a small forking interpreter over the override's instructions (anything it
does not know raises), and are checked against the original under Unicorn (--check): the DLL is
mapped next to the exe (tools/breedgenome.py map_dll) and its slot runs on a fake pet whose vslot
0x2BC is the exe's percentChance 0x00520D10; PetzInfo +0x1C / +0x28 / +0x5BBA1 and the draw count
must match the interpretation for every seed.

  python tools/breedinit.py              print every breed's entry
  python tools/breedinit.py --write      (re)write faithful/breedinit.js (read by tools/petinit.py and
                                          faithful/petinit.js)
  python tools/breedinit.py --check [N]  the table == the DLLs, then N seeds under Unicorn

The file also carries the exe's trick-memory tables (TRICK_TABLES): PetSprite::
GetRandomNewTrickForThisGesture 0x00517200 (vslot 0x894) picks, per gesture 0..4, one of a
table's 20-byte rows with rand2(0, n - 1) (no draw when n == 1).  GetAdjValue(1) == 1 (a dog):
the `dog` table, or `dogPlus` when g_ShlGlobals+0x274 != 0, not AmIHostChar, GetIsAdult and
percentChance(MapTraitToRange(5, 25, 75)); else (a cat) the `cat` table.  The row's first 4
dwords go to the PetzInfo trick memory (InitTrickMemory 0x00517020), its 5th is unused there.
"""
import json
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != HERE]
import capstone  # noqa: E402
from capstone import x86_const as XC  # noqa: E402
sys.path.insert(0, HERE)
import dlldis  # noqa: E402
from breedgenome import breed_dlls, map_dll  # noqa: E402
from image import Image, ROOT  # noqa: E402

OUT_JS = os.path.join(ROOT, 'faithful', 'breedinit.js')
INIT_PET_SPRITE = 0x0054CF90
RAND2 = 0x0046C0E0
PERCENT_CHANCE = 0x00520D10
CAT_VTABLE, DOG_VTABLE = 0x0059FA30, 0x005A0448
SLOT_PC = 0x2BC
PETZINFO = 0x4B74


# ------------------------------------------------------------------------------------------------
# finding the vtable

def thunks(img, imp):
    """{thunk va: exe va} for `jmp [iat]` thunks, plus {iat: exe va} for direct `call [iat]`."""
    out = {}
    ib = img.pe.image_base
    for s in img.pe.sections:
        if not s.is_code:
            continue
        code = img.pe.data[s.raw_off:s.raw_off + min(s.vsize, s.raw_size)]
        i = code.find(b'\xff\x25')
        while i >= 0:
            if i + 6 <= len(code):
                iat = struct.unpack_from('<I', code, i + 2)[0]
                if iat in imp:
                    out[ib + s.vaddr + i] = imp[iat][1]
            i = code.find(b'\xff\x25', i + 1)
    return out


def find_vtable(img, imp, dog):
    """The breed class's vtable: the run of dwords in the DLL's data whose slots 0x8E8 / 0x908 /
    0x988 forward to the exe's LoadLinezFileStuff / LoadPetzInfo / InitNewPetSprite."""
    want = {0x8E8: 0x0051A940, 0x908: 0x0051BA00, 0x988: 0x0051B7B0}
    tm = thunks(img, imp)
    ib = img.pe.image_base
    hits = []
    for s in img.pe.sections:
        if s.is_code:
            continue
        raw = img.pe.data[s.raw_off:s.raw_off + min(s.vsize, s.raw_size)]
        n = len(raw) // 4
        words = struct.unpack_from('<%dI' % n, raw)
        for k0 in range(n - 0x988 // 4):
            if all(tm.get(words[k0 + o // 4]) == v for o, v in want.items()):
                hits.append(ib + s.vaddr + 4 * k0)
    if len(hits) != 1:
        raise ValueError('vtable: %d candidates' % len(hits))
    return hits[0]


def slot(img, imp, vt, off):
    """(target, True if the slot is the DLL's own code, False if it forwards to the exe)."""
    t = img.pe.u32(vt + off)
    return t, t not in thunks(img, imp)


# ------------------------------------------------------------------------------------------------
# reading the code

_CS = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
_CS.detail = True


def insns(img, va, n=200, size=0x400):
    out = []
    for ins in _CS.disasm(img.pe.read_va(va, size), va):
        out.append(ins)
        if len(out) >= n or ins.mnemonic == 'ret':
            break
    return out


def cstr(img, va):
    b = img.pe.read_va(va, 0x200)
    return b[:b.index(b'\0')].decode('latin-1')


def iat_target(imp, ins):
    """call dword ptr [iat] -> the exe VA it is bound to, else None."""
    if ins.mnemonic != 'call' or len(ins.operands) != 1:
        return None
    op = ins.operands[0]
    if op.type == XC.X86_OP_MEM and op.mem.base == 0 and op.mem.index == 0:
        e = imp.get(op.mem.disp & 0xFFFFFFFF)
        return e[1] if e else None
    return None


def read_init_call(img, imp, va):
    """The pushes before InitPetSprite in a 0x444 / 0x440 override -> {'species', 'lnz', 'scp',
    'female'} (female: an int, or ['?', 'flag', 100, 0] for the 0x440 `neg al; sbb; and 0x64`)."""
    pushes = []
    flag_expr = None
    regs = {}
    for ins in insns(img, va, 120):
        m = ins.mnemonic
        if m == 'and' and ins.op_str.endswith(', 0x64'):
            flag_expr = ['?', 'flag', 100, 0]
            regs[ins.operands[0].reg] = flag_expr
        elif m == 'push':
            op = ins.operands[0]
            if op.type == XC.X86_OP_IMM:
                pushes.append(op.imm & 0xFFFFFFFF)
            elif op.type == XC.X86_OP_REG:
                pushes.append(regs.get(op.reg, 'reg'))
            else:
                pushes.append('mem')
        elif m == 'mov' and ins.operands[0].type == XC.X86_OP_REG:
            regs.pop(ins.operands[0].reg, None)
        elif iat_target(imp, ins) == INIT_PET_SPRITE:
            a = pushes[-7:][::-1]          # p1 .. p7
            ib = img.pe.image_base

            def s(x):
                return cstr(img, x) if isinstance(x, int) and x >= ib else x
            return {'species': a[1], 'lnz': s(a[2]), 'scp': [s(a[3]), s(a[4])], 'female': a[6]}
    raise ValueError('no InitPetSprite call at 0x%08X' % va)


class _St:
    def __init__(self):
        self.regs = {}            # capstone reg -> ('pet',) / ('pi',) / ('imm', v) / ('rand2', lo, hi) / ('pc', var) / ('fn', exe va)
        self.stack = []


def read_448(img, imp, va):
    """The vslot 0x448 override -> its op list (see the module docstring)."""
    code = {}
    for ins in _CS.disasm(img.pe.read_va(va, 0x200), va):
        code[ins.address] = ins
        if ins.mnemonic == 'ret' and ins.address >= va:
            pass
    nvar = [0]

    def run(a, st):
        ops = []
        while True:
            ins = code[a]
            m, o = ins.mnemonic, ins.operands
            nxt = a + ins.size
            if m == 'ret':
                return ops
            if m == 'push':
                if o[0].type == XC.X86_OP_IMM:
                    st.stack.append(('imm', o[0].imm))
                else:
                    st.stack.append(st.regs.get(o[0].reg, ('?',)))
            elif m == 'pop':
                if st.stack:
                    st.stack.pop()
                st.regs.pop(o[0].reg, None)
            elif m == 'mov' and o[0].type == XC.X86_OP_REG and o[1].type == XC.X86_OP_REG \
                    and o[1].reg == XC.X86_REG_ECX and 'ecx' not in st.regs:
                st.regs[o[0].reg] = ('pet',)
            elif m == 'mov' and o[0].type == XC.X86_OP_REG and o[1].type == XC.X86_OP_MEM:
                mem = o[1].mem
                base = st.regs.get(mem.base, ('pet',) if mem.base == XC.X86_REG_ECX and not st.regs else ('?',))
                if base == ('pet',) and mem.disp == PETZINFO:
                    st.regs[o[0].reg] = ('pi',)
                elif base == ('pet',) and mem.disp == 0:
                    st.regs[o[0].reg] = ('vt',)
                elif mem.base == 0 and imp.get(mem.disp & 0xFFFFFFFF, (None, None))[1] == RAND2:
                    st.regs[o[0].reg] = ('fn', RAND2)
                else:
                    raise ValueError('0x%08X: %s %s' % (a, m, ins.op_str))
            elif m == 'mov' and o[0].type == XC.X86_OP_MEM:
                mem = o[0].mem
                if st.regs.get(mem.base) != ('pi',):
                    raise ValueError('0x%08X: store %s' % (a, ins.op_str))
                if o[1].type == XC.X86_OP_IMM:
                    ops.append(['set', mem.disp, o[1].imm, o[0].size])
                else:
                    v = st.regs.get(o[1].reg)
                    if not v or v[0] != 'rand2':
                        raise ValueError('0x%08X: store of %r' % (a, v))
                    ops.append(['rand2', mem.disp, v[1], v[2]])
            elif m == 'call':
                tgt = iat_target(imp, ins)
                if tgt is None and o[0].type == XC.X86_OP_REG:
                    f = st.regs.get(o[0].reg)
                    tgt = f[1] if f and f[0] == 'fn' else None
                if tgt == RAND2:
                    lo, hi = st.stack[-1], st.stack[-2]
                    if lo[0] != 'imm' or hi[0] != 'imm':
                        raise ValueError('0x%08X: rand2 args' % a)
                    st.regs[XC.X86_REG_EAX] = ('rand2', lo[1], hi[1])          # cdecl: caller pops
                elif o[0].type == XC.X86_OP_MEM and st.regs.get(o[0].mem.base) == ('vt',) \
                        and o[0].mem.disp == SLOT_PC:
                    n = st.stack.pop()
                    if n[0] != 'imm':
                        raise ValueError('0x%08X: percentChance arg' % a)
                    var = 'p%d' % nvar[0]
                    nvar[0] += 1
                    ops.append(['pc', var, n[1]])
                    st.regs[XC.X86_REG_EAX] = ('pc', var)                      # thiscall: callee pops
                else:
                    raise ValueError('0x%08X: call %s' % (a, ins.op_str))
            elif m == 'add' and o[0].reg == XC.X86_REG_ESP:
                for _ in range(o[1].imm // 4):
                    st.stack.pop()
            elif m == 'test' and o[0].reg == XC.X86_REG_AL and o[1].reg == XC.X86_REG_AL:
                cond = st.regs.get(XC.X86_REG_EAX)
                j = code[nxt]
                if j.mnemonic != 'je' or not cond or cond[0] != 'pc':
                    raise ValueError('0x%08X: branch' % a)
                import copy
                st2 = copy.deepcopy(st)
                then = run(j.address + j.size, st)
                els = run(j.operands[0].imm, st2)
                ops.append(['if', cond[1], then, els])
                return ops
            else:
                raise ValueError('0x%08X: %s %s' % (a, m, ins.op_str))
            a = nxt

    return run(va, _St())


LOAD_BREED_FRAMES = 0x00428B80      # XBallzDataBase::LoadBreedFrames(char const *)
GOAL_CTOR = 0x004B8520              # Goal::Goal(short, char const *, bool, unsigned long)


def _linear(img, va, size):
    return list(_CS.disasm(img.pe.read_va(va, size), va))


def read_breed_frames(img, imp, va):
    """The string pushed before the 0x444 override's XBallzDataBase::LoadBreedFrames 0x00428B80
    call (the pet's XBallz +0x3080 as `this`): the breed's extension ballz library, else None."""
    last = None
    for ins in insns(img, va, 1200, 0x1000):
        if ins.mnemonic == 'push' and ins.operands[0].type == XC.X86_OP_IMM:
            last = ins.operands[0].imm & 0xFFFFFFFF
        elif iat_target(imp, ins) == LOAD_BREED_FRAMES:
            return cstr(img, last)
    return None


def read_bool_slot(img, imp, vt, off):
    """A bool getter slot (0x14 GetIsCatz, 0x18 GetIsDogz): the DLL's `xor al, al; ret` -> False,
    `mov al, 1; ret` -> True; None = the exe's (the species class's)."""
    t, own = slot(img, imp, vt, off)
    if not own:
        return None
    b = bytes(img.pe.read_va(t, 3))
    if b == b'\x32\xc0\xc3':
        return False
    if b == b'\xb0\x01\xc3':
        return True
    raise ValueError('0x%X slot at 0x%08X: %s' % (off, t, b.hex()))


def read_int_slot(img, imp, vt, off):
    """An int getter slot (0x554 GetPostureLayerToDo): `xor eax, eax; ret` -> 0, `mov eax, imm;
    ret` -> imm; None = the exe's (PetSprite::GetPostureLayerToDo 0x0054C3E0: 0)."""
    t, own = slot(img, imp, vt, off)
    if not own:
        return None
    b = bytes(img.pe.read_va(t, 6))
    if b[:3] == b'\x33\xc0\xc3':
        return 0
    if b[0] == 0xB8 and b[5] == 0xC3:
        return struct.unpack_from('<i', b, 1)[0]
    raise ValueError('0x%X slot at 0x%08X: %s' % (off, t, b.hex()))


def read_eyes_normal(img, imp, vt):
    """vslot 0x3BC EyesNormal: None = CharacterSprite::EyesNormal 0x005306E0 (no draws); 'rand2' =
    the four rand2 draws (Calico, Mutt: tools/fudger.py eyes_normal_breed); else {'aim': [[fudger
    offset, target], ...], 'bio': None or [n, v], 'pure': bool, 'va'}: Fudger::SetAimTarget(imm)
    on `this + offset` in order, no draws, then (Alley Cat) PetSprite::SetPetBiorhythm3(this, n, v)
    (vslot 0x71C); `pure` false when the override does anything else (none does)."""
    t, own = slot(img, imp, vt, 0x3BC)
    if not own:
        return None
    code = insns(img, t, 80)
    rand_iats = {a for a, e in imp.items() if e[1] == RAND2}
    if any(o.type == XC.X86_OP_MEM and (o.mem.disp & 0xFFFFFFFF) in rand_iats for ins in code for o in ins.operands):
        return 'rand2'
    out = []
    imm = None
    pure = True
    pushed = []
    bio = None
    for ins in code:
        o = ins.operands
        m = ins.mnemonic
        if m == 'push' and o[0].type == XC.X86_OP_IMM:
            imm = o[0].imm
            pushed.append(imm)
        elif m == 'lea' and o[0].reg == XC.X86_REG_ECX and o[1].type == XC.X86_OP_MEM and imm is not None:
            out.append([o[1].mem.disp, imm if imm < 0x80000000 else imm - 0x100000000])
            imm = None
            pushed = []
        elif (m == 'call' and o[0].type == XC.X86_OP_MEM and o[0].mem.base != 0 and o[0].mem.disp == 0x71C
              and len(pushed) >= 2):
            bio = [pushed[-1], pushed[-2]]       # SetPetBiorhythm3(this, n, v): push v, push n, push this
            pushed = []
        elif m == 'ret' or (m in ('push', 'pop') and o[0].type == XC.X86_OP_REG):
            pass
        elif m == 'mov' and o[0].type == XC.X86_OP_REG and (
                o[1].type == XC.X86_OP_REG
                or (o[1].type == XC.X86_OP_MEM and (o[1].mem.base == 0 or o[1].mem.disp == 0))):
            pass                                 # mov esi, ecx / mov edi, [SetAimTarget IAT] / mov eax, [esi]
        elif m == 'call' and o[0].type == XC.X86_OP_REG:
            pass
        else:
            pure = False
    return {'aim': out, 'bio': bio, 'pure': pure, 'va': t}


def read_icons(img, imp, vt, init_va):
    """vslots 0x454 GetCaseIcon / 0x458 GetAdptIcon overridden (Bunny, Pig): PetzInfo +0x5BBA0
    (female) ? this+F : this+M, the Filmstrips InitPet loaded there (Filmstrip::LoadFilmstrip of
    "\\PtzFiles\\...\\<name>.flm", the member stored between the push and the call) -> {'case':
    [F name, M name], 'adpt': [...]} (names upper-case, no extension), else None."""
    fields = {}
    pending = None
    for ins in insns(img, init_va, 1200, 0x1000):
        o = ins.operands
        if ins.mnemonic == 'push' and o[0].type == XC.X86_OP_IMM:
            v = o[0].imm & 0xFFFFFFFF
            s = cstr(img, v) if v >= img.pe.image_base else ''
            pending = s if s.lower().endswith('.flm') else pending
        elif (ins.mnemonic == 'mov' and o[0].type == XC.X86_OP_MEM and o[1].type == XC.X86_OP_REG
              and o[0].mem.disp > PETZINFO and pending):
            fields[o[0].mem.disp] = pending.split('\\')[-1][:-4].upper()
            pending = None
    out = {}
    for key, off in (('case', 0x454), ('adpt', 0x458)):
        t, own = slot(img, imp, vt, off)
        if not own:
            return None
        disp = [ins.operands[1].mem.disp for ins in _linear(img, t, 0x1E)
                if ins.mnemonic == 'mov' and ins.operands[0].reg == XC.X86_REG_EAX
                and ins.operands[1].type == XC.X86_OP_MEM and ins.operands[1].mem.base == XC.X86_REG_ECX
                and ins.operands[1].mem.disp != PETZINFO]
        out[key] = [fields[d] for d in disp[:2]]
    return out


def read_goals(img, imp, va):
    """Goal::Goal(short class, char const *name, bool, fourcc) 0x004B8520 calls in the 0x444
    override, each followed by SBehaviorRegistry::RegisterGoal 0x004A87F0 (Bunny: 0x4E96
    "bunnyStuff" 'FED ') -> [{'cls', 'name', 'flag', 'fourcc'}].  The name is a pointer read from a
    DLL global (`mov reg, [abs]; push reg`)."""
    out = []
    pushes = []
    regs = {}
    ib = img.pe.image_base
    for ins in insns(img, va, 1200, 0x1000):
        o = ins.operands
        m = ins.mnemonic
        if m == 'push':
            if o[0].type == XC.X86_OP_IMM:
                pushes.append(o[0].imm & 0xFFFFFFFF)
            elif o[0].type == XC.X86_OP_REG:
                pushes.append(regs.get(o[0].reg))
            else:
                pushes.append(None)
        elif m == 'mov' and o[0].type == XC.X86_OP_REG:
            if o[1].type == XC.X86_OP_MEM and o[1].mem.base == 0 and o[1].mem.index == 0:
                regs[o[0].reg] = ('ptr', o[1].mem.disp & 0xFFFFFFFF)
            else:
                regs.pop(o[0].reg, None)
        elif iat_target(imp, ins) == GOAL_CTOR:
            cls, name, flag, fourcc = pushes[-4:][::-1]
            p = img.pe.u32(name[1]) if isinstance(name, tuple) else name
            out.append({'cls': cls, 'name': cstr(img, p) if p and p >= ib else None, 'flag': flag & 0xFF,
                        'fourcc': struct.pack('>I', fourcc).decode('latin-1')})
    return out


def extract(path, dog):
    img, imp = dlldis.load(path)
    vt = find_vtable(img, imp, dog)
    out = {'vtable': vt}
    t, own = slot(img, imp, vt, 0x444)
    if not own:
        raise ValueError('0x444 not overridden')
    out['initPet'] = dict(read_init_call(img, imp, t), va=t)
    # InitPet's tail after InitPetSprite (Bunny 0x10001330): the extension ballz library and the
    # breed's own goals; the class's small overrides: GetIsCatz / GetIsDogz (vslots 0x14 / 0x18),
    # EyesNormal (0x3BC), the case / adoption icons (0x454 / 0x458), GetPostureLayerToDo (0x554)
    out['breedFrames'] = read_breed_frames(img, imp, t)
    out['goals'] = read_goals(img, imp, t)
    out['isCatz'] = read_bool_slot(img, imp, vt, 0x14)
    out['isDogz'] = read_bool_slot(img, imp, vt, 0x18)
    out['eyesNormal'] = read_eyes_normal(img, imp, vt)
    out['icons'] = read_icons(img, imp, vt, t)
    out['postureLayer'] = read_int_slot(img, imp, vt, 0x554)
    t, own = slot(img, imp, vt, 0x440)
    out['initBreedSprite'] = dict(read_init_call(img, imp, t), va=t) if own else None
    t, own = slot(img, imp, vt, 0x448)
    if not own:
        raise ValueError('0x448 not overridden')
    out['newPet'] = {'va': t, 'ops': read_448(img, imp, t)}
    return out


def extract_all():
    return {key: extract(p, key.startswith('Dogz/')) for key, p in breed_dlls()}


# ------------------------------------------------------------------------------------------------
# interpretation (the port's: tools/petinit.py run_new_pet_ops, faithful/petinit.js runNewPetOps)

def run_ops(ops, rng, pi):
    """Run a vslot 0x448 op list: pc(n) = (rand()>>2) % 100 < n; rand2(lo, hi) = hi <= lo ? lo :
    lo + (rand()>>2) % (hi - lo + 1); pi: {offset: value}."""
    env = {}
    for op in ops:
        k = op[0]
        if k == 'pc':
            env[op[1]] = (rng.rand() >> 2) % 100 < op[2]
        elif k == 'if':
            run_ops(op[2] if env[op[1]] else op[3], rng, pi)
        elif k == 'rand2':
            lo, hi = op[2], op[3]
            pi[op[1]] = lo if hi - lo <= 0 else lo + (rng.rand() >> 2) % (hi - lo + 1)
        elif k == 'set':
            pi[op[1]] = op[2]
        else:
            raise ValueError(op)


# ------------------------------------------------------------------------------------------------
# output

TRICK_TABLE_VAS = (       # gesture: (dog n, dogPlus n, cat n) -- the `mov esi / mov eax` pairs
    ((0x0062A158, 2), (0x0062A180, 2), (0x0062A440, 1)),
    ((0x0062A1A8, 3), (0x0062A1E8, 11), (0x0062A458, 5)),
    ((0x0062A2C8, 4), (0x0062A318, 2), (0x0062A4C0, 3)),
    ((0x0062A340, 3), (0x0062A380, 3), (0x0062A500, 3)),
    ((0x0062A3C0, 3), (0x0062A400, 3), (0x0062A540, 3)),
)


def trick_tables():
    """[{dog, dogPlus, cat: [[5 x s32], ...]}, ...] for gestures 0..4 from Petz 4.exe."""
    img = Image()
    out = []
    for row in TRICK_TABLE_VAS:
        d = {}
        for key, (va, n) in zip(('dog', 'dogPlus', 'cat'), row):
            d[key] = [list(struct.unpack('<5i', img.pe.read_va(va + 20 * i, 20))) for i in range(n)]
        out.append(d)
    return out


def render_js(table):
    lines = ['// GENERATED by tools/breedinit.py --write from the breed DLLs (game/*/Catz|Dogz): do not edit.',
             '// Per breed: vslot 0x444 InitPet (InitPetSprite 0x0054CF90 arguments: species, LNZ, SCPs, female %),',
             '// vslot 0x440 InitBreedSprite (null: the exe\'s empty one), vslot 0x448 ops (run by',
             '// faithful/petinit.js runNewPetOps: pc / if / rand2 / set on PetzInfo offsets); InitPet\'s tail:',
             '// breedFrames (XBallzDataBase::LoadBreedFrames 0x00428B80), goals (Goal::Goal + RegisterGoal);',
             '// the slots isCatz 0x14 / isDogz 0x18 / eyesNormal 0x3BC / icons 0x454, 0x458 / postureLayer',
             '// 0x554 (null: the exe\'s).',
             'export const BREED_INIT = {']
    for key in sorted(table):
        lines.append('  %s: %s,' % (json.dumps(key), json.dumps(table[key], separators=(', ', ': '))))
    lines.append('};')
    lines.append('')
    lines.append('// GetRandomNewTrickForThisGesture 0x00517200: per gesture 0..4 the rows of its tables (Petz 4.exe')
    lines.append('// 0x0062A158..0x0062A57C): dog, dogPlus (the adult playscene dog that wins a percentChance), cat.')
    lines.append('export const TRICK_TABLES = [')
    for d in trick_tables():
        lines.append('  %s,' % json.dumps(d, separators=(', ', ': ')))
    lines.append('];')
    lines.append('')
    return '\n'.join(lines)


def _export(name, path=OUT_JS):
    with open(path, encoding='utf-8') as f:
        t = f.read()
    k = t.index('export const %s = ' % name) + len('export const %s = ' % name)
    end = t.index('\n};' if t[k] == '{' else '\n];', k) + 2
    return json.loads(re.sub(r',(\s*[\]}])', r'\1', t[k:end]))


def load_table(path=OUT_JS):
    """faithful/breedinit.js BREED_INIT -> {breed key: entry}."""
    return _export('BREED_INIT', path)


def load_tricks(path=OUT_JS):
    """faithful/breedinit.js TRICK_TABLES."""
    return _export('TRICK_TABLES', path)


# ------------------------------------------------------------------------------------------------
# Unicorn

def emu_448(path, va, seed):
    """The DLL's vslot 0x448 under Unicorn on a fake pet (vslot 0x2BC = percentChance 0x00520D10,
    PetzInfo at +0x4B74 zeroed) -> ({0x1C, 0x28, 0x5BBA1}, draws)."""
    from emu import Emu
    e = Emu(seed=seed, static_init=False)
    delta = map_dll(e, path)
    pet = e.alloc(0x5000)
    vt = e.alloc(0x1000)
    e.w32(vt + SLOT_PC, PERCENT_CHANCE)
    e.w32(pet, vt)
    pi = e.alloc(0x5BC08)
    e.w32(pet + PETZINFO, pi)
    r0 = e.rand_calls
    e.call(va + delta, this=pet)
    return {0x1C: e.s32(pi + 0x1C), 0x28: e.s32(pi + 0x28), 0x5BBA1: e.u8(pi + 0x5BBA1)}, e.rand_calls - r0


class _Rand:
    def __init__(self, seed):
        self.s = seed & 0xFFFFFFFF
        self.draws = 0

    def rand(self):
        self.s = (self.s * 214013 + 2531011) & 0xFFFFFFFF
        self.draws += 1
        return (self.s >> 16) & 0x7FFF


def check(nseeds=12):
    ok = True
    table = load_table() if os.path.exists(OUT_JS) else {}
    ext = extract_all()
    for key in sorted(ext):
        if table.get(key) != json.loads(json.dumps(ext[key])):
            print('%-26s faithful/breedinit.js differs from the DLL (rerun --write)' % key)
            ok = False
    if load_tricks() != trick_tables():
        print('TRICK_TABLES differ from Petz 4.exe (rerun --write)')
        ok = False
    paths = dict(breed_dlls())
    for key in sorted(ext):
        ops = ext[key]['newPet']['ops']
        bad = 0
        for seed in range(1, nseeds + 1):
            want, n = emu_448(paths[key], ext[key]['newPet']['va'], seed)
            r = _Rand(seed)
            pi = {0x1C: 0, 0x28: 0, 0x5BBA1: 0}
            run_ops(ops, r, pi)
            if pi != want or r.draws != n:
                bad += 1
                if bad <= 2:
                    print('  %s seed %d: emu %r / %d draws, ops %r / %d' % (key, seed, want, n, pi, r.draws))
        print('emu %-26s %s (%d seeds)' % (key, 'OK' if not bad else 'MISMATCH %d' % bad, nseeds))
        ok &= not bad
    print('OK' if ok else 'FAIL')
    return ok


def main(argv):
    if '--write' in argv:
        t = extract_all()
        with open(OUT_JS, 'w', encoding='utf-8', newline='\n') as f:
            f.write(render_js(t))
        print('wrote %s (%d breeds)' % (os.path.relpath(OUT_JS, ROOT), len(t)))
        return 0
    if '--check' in argv:
        k = argv.index('--check')
        n = int(argv[k + 1]) if len(argv) > k + 1 and argv[k + 1].isdigit() else 12
        return 0 if check(n) else 1
    for key, e in sorted(extract_all().items()):
        ip, bs = e['initPet'], e['initBreedSprite']
        print('%-26s female %s%s  0x448 %s' % (
            key, ip['female'], '' if bs is None else '  host female %r scp %s' % (bs['female'], bs['scp'][1]),
            json.dumps(e['newPet']['ops'])))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
