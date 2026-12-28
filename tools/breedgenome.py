#!/usr/bin/env python3
"""The breed DLLs' overrides of PetSprite::ConstructGenome (pet vslot 0x480), as data.

Every shipped breed DLL (game/catz4/Catz/*.cat, game/dogz4/Dogz/*.dog) overrides vslot 0x480: it
calls the exe's PetSprite::ConstructGenome 0x0053AEA0 first, then changes a few genes with
EZSetGeneGoalTrait (vslot 0x96C) / EZSetGeneSpriteTrait (vslot 0x970), percentChance (vslot
0x2BC), rand2 0x0046C0E0 and the Allele methods (ctors 0x00539BE0 / 0x00539C20 / copy 0x00539C60,
AddState 0x00539CD0, operator= 0x00539D40).  This tool reads each override with a small
symbolic x86 interpreter and writes it as an op list (faithful/breedgenome.js, read by
tools/personality.py and faithful/personality.js):

  ['base']                          PetSprite::ConstructGenome 0x0053AEA0 (sprite / behaviour / looks)
  ['ezg', i, level] / ['ezs', i, level]   vslot 0x96C / 0x970 (level: an expression)
  ['pc', var, n]                    var = percentChance(n): one draw
  ['rand2', var, lo, hi]            var = rand2(lo, hi): one draw unless hi <= lo
  ['if', var, then_ops, else_ops]   a branch on a percentChance result
  ['let', var, expr]                a value merged after a branch
  ['bool', t, kind, w, b10]         t = Allele(bool kind, w, b10) 0x00539C20
  ['num', t, v, s, w, b10, b11]     t = Allele(v, s, w, b10, b11) 0x00539BE0
  ['copy', t, chrom, set, i]        t = Allele(genome set `set` (0 = A at +0, 1 = B at +0xC),
                                    chromosome `chrom`, allele i) 0x00539C60
  ['addstate', t, n]                t.AddState(n) 0x00539CD0
  ['assign', chrom, set, i, t]      genome[set][chrom][i] = t (Allele::operator= 0x00539D40)
Expressions: an int, a var name, or ['?', var, a, b] (var ? a : b: `neg al; sbb eax, eax; and`).

The op lists are checked against the original under Unicorn (--check): the breed DLL is mapped
next to the exe (relocated, its exe imports bound by ordinal) and its override runs on a fake pet
whose vslots 0x18C / 0x2BC / 0x96C / 0x970 are the exe's own functions; every descriptor entry
and the draw count must match tools/personality.py for each seed.

  python tools/breedgenome.py                  print every breed's ops
  python tools/breedgenome.py --write          (re)write faithful/breedgenome.js
  python tools/breedgenome.py --check [N] [BREED...]   the table == the DLLs, and N seeds
                                (default 12) of every breed (or the BREEDs, 'Catz/Tabby' ...)
                                against the original under Unicorn
"""
import copy
import glob
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != HERE]
import capstone  # noqa: E402
from capstone import x86_const as XC  # noqa: E402
sys.path.insert(0, HERE)
import dlldis  # noqa: E402
from image import ROOT  # noqa: E402

OUT_JS = os.path.join(ROOT, 'faithful', 'breedgenome.js')
BREED_DIRS = (('Catz', os.path.join(ROOT, 'game', 'catz4', 'Catz'), '.cat'),
              ('Dogz', os.path.join(ROOT, 'game', 'dogz4', 'Dogz'), '.dog'))

CONSTRUCT_GENOME = 0x0053AEA0
RAND2 = 0x0046C0E0
ALLELE_NUM, ALLELE_BOOL, ALLELE_COPY = 0x00539BE0, 0x00539C20, 0x00539C60
ALLELE_DTOR, ADD_STATE, ALLELE_ASSIGN = 0x00539CA0, 0x00539CD0, 0x00539D40
SLOT_PC, SLOT_EZG, SLOT_EZS = 0x2BC, 0x96C, 0x970
ALLELE_SIZE = 0x14


def breed_dlls():
    """[(breed key 'Catz/Calico', dll path)] for every shipped breed DLL."""
    out = []
    for mod, d, ext in BREED_DIRS:
        for p in sorted(glob.glob(os.path.join(d, '*' + ext))):
            out.append(('%s/%s' % (mod, os.path.basename(p)[:-len(ext)].replace(' ', '_')), p))
    return out


# ------------------------------------------------------------------------------------------------
# finding the override

def find_override(img, imp):
    """The function that calls the base PetSprite::ConstructGenome through its IAT entry, i.e. the
    vslot 0x480 override: the nearest start <= the call site that a data dword points at."""
    iat = [a for a, (_, va, _) in imp.items() if va == CONSTRUCT_GENOME]
    if not iat:
        raise ValueError('no import of PetSprite::ConstructGenome')
    pe = img.pe
    code = next(s for s in pe.sections if s.is_code)
    blob = pe.data[code.raw_off:code.raw_off + code.raw_size]
    k = blob.find(b'\xff\x15' + struct.pack('<I', iat[0]))
    if k < 0:
        raise ValueError('no call of PetSprite::ConstructGenome')
    site = pe.image_base + code.vaddr + k
    ptrs = set()
    for s in pe.sections:
        if s.is_code:
            continue
        d = pe.data[s.raw_off:s.raw_off + s.raw_size]
        for o in range(0, len(d) - 3, 4):
            ptrs.add(struct.unpack_from('<I', d, o)[0])
    # a function start: pointed at from data and preceded by padding (nop / int3) or a ret
    cands = [v for v in ptrs if site - 0x100 <= v <= site
             and (pe.read_va(v - 1, 1) in (b'\x90', b'\xcc', b'\xc3') or pe.read_va(v - 3, 1) == b'\xc2')]
    if not cands:
        raise ValueError('no vtable entry before 0x%08X' % site)
    return max(cands)


# ------------------------------------------------------------------------------------------------
# the symbolic interpreter

class Unhandled(Exception):
    pass


THIS, GENOME, VT, FS = ('this',), ('genome',), ('vt',), ('fs',)
REG32 = {XC.X86_REG_EAX: 'eax', XC.X86_REG_EBX: 'ebx', XC.X86_REG_ECX: 'ecx', XC.X86_REG_EDX: 'edx',
         XC.X86_REG_ESI: 'esi', XC.X86_REG_EDI: 'edi', XC.X86_REG_EBP: 'ebp', XC.X86_REG_ESP: 'esp'}
REG8 = {XC.X86_REG_AL: 'eax', XC.X86_REG_BL: 'ebx', XC.X86_REG_CL: 'ecx', XC.X86_REG_DL: 'edx'}


class State:
    def __init__(self):
        self.reg = {'ecx': THIS, 'esp': 0}
        self.mem = {4: GENOME}          # [esp+4] at entry: the Genome &
        self.objs = {}                  # stack address -> temp allele id
        self.flag = None                # the value `test al, al` looked at

    def clone(self):
        s = State.__new__(State)
        s.reg, s.mem, s.objs, s.flag = dict(self.reg), dict(self.mem), dict(self.objs), self.flag
        return s


class Extractor:
    def __init__(self, img, imp, start):
        self.img, self.imp, self.start = img, imp, start
        self.md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
        self.md.detail = True
        self.code = {}
        self.nvar = 0
        self.ntmp = 0
        self._decode()
        self._postdominators()

    # -- decoding / CFG --
    def _ins(self, va):
        b = self.img.pe.read_va(va, 16)
        return next(self.md.disasm(b, va, 1))

    def _decode(self):
        todo = [self.start]
        while todo:
            a = todo.pop()
            while a not in self.code:
                i = self._ins(a)
                self.code[a] = i
                nxt = a + i.size
                if i.mnemonic == 'ret':
                    i.succ = []
                    break
                if i.mnemonic == 'jmp':
                    t = i.operands[0].imm
                    i.succ = [t]
                    todo.append(t)
                    break
                if i.mnemonic.startswith('j'):
                    t = i.operands[0].imm
                    i.succ = [nxt, t]
                    todo.append(t)
                else:
                    i.succ = [nxt]
                a = nxt

    def _postdominators(self):
        nodes = list(self.code)
        full = set(nodes)
        pd = {n: ({n} if not self.code[n].succ else set(full)) for n in nodes}
        changed = True
        while changed:
            changed = False
            for n in nodes:
                s = self.code[n].succ
                if not s:
                    continue
                new = set.intersection(*[pd[x] for x in s]) | {n}
                if new != pd[n]:
                    pd[n], changed = new, True
        self.pdom = pd

    def ipdom(self, n):
        strict = self.pdom[n] - {n}
        if not strict:
            return None
        return max(strict, key=lambda m: len(self.pdom[m]))

    # -- values --
    def newvar(self, prefix):
        v = '%s%d' % (prefix, self.nvar)
        self.nvar += 1
        return v

    def opval(self, st, op):
        if op.type == XC.X86_OP_IMM:
            return op.imm if op.imm < 0x80000000 else op.imm - (1 << 32)
        if op.type == XC.X86_OP_REG:
            if op.reg in REG32:
                return st.reg.get(REG32[op.reg])
            if op.reg in REG8:
                return st.reg.get(REG8[op.reg])
            raise Unhandled('register %d' % op.reg)
        return self.load(st, op)

    def addr(self, st, op):
        m = op.mem
        if m.segment == XC.X86_REG_FS:
            return ('fsmem',)
        if m.index:
            raise Unhandled('indexed memory')
        if not m.base:
            return ('abs', m.disp & 0xFFFFFFFF)
        if m.base == XC.X86_REG_ESP:
            return ('stk', st.reg['esp'] + m.disp)
        base = st.reg.get(REG32[m.base])
        if not isinstance(base, tuple):
            raise Unhandled('memory at %r' % (base,))
        return self.offset(base, m.disp)

    @staticmethod
    def offset(base, d):
        if isinstance(base, int):
            return base + d
        if base[0] == 'stk':
            return ('stk', base[1] + d)
        if base[0] == 'data':
            return base[:3] + (base[3] + d,)
        return ('at', base, d)

    def load(self, st, op):
        a = self.addr(st, op)
        if a == ('fsmem',):
            return FS
        if a[0] == 'abs':
            if a[1] in self.imp:
                return ('imp', self.imp[a[1]][1])
            raise Unhandled('absolute load 0x%08X' % a[1])
        if a[0] == 'stk':
            return st.mem.get(a[1])
        if a[0] == 'at':
            base, d = a[1], a[2]
            if base == THIS and d == 0:
                return VT
            if base == GENOME and d in (0, 0xC):
                return ('set', d // 0xC)
            if isinstance(base, tuple) and base[0] == 'set' and d % 4 == 0:
                return ('chr', base[1], d // 4)
            if isinstance(base, tuple) and base[0] == 'chr' and d == 4:
                return ('data', base[1], base[2], 0)
        raise Unhandled('load %r' % (a,))

    def store(self, st, op, v):
        a = self.addr(st, op)
        if a == ('fsmem',):
            return
        if a[0] == 'stk':
            st.mem[a[1]] = v
            return
        raise Unhandled('store %r' % (a,))

    def setreg(self, st, op, v):
        if op.reg in REG32:
            st.reg[REG32[op.reg]] = v
        elif op.reg in REG8:
            st.reg[REG8[op.reg]] = v          # only al of a pc result / flag value is ever used
        else:
            raise Unhandled('register %d' % op.reg)

    def stack_ptr(self, v):
        """esp-relative pointers are ('stk', offset); esp itself is an int offset."""
        return v

    def arg(self, st, k):
        return st.mem.get(st.reg['esp'] + 4 * k)

    def tmp_at(self, st, p, new=False):
        if not (isinstance(p, tuple) and p[0] == 'stk'):
            raise Unhandled('allele object at %r' % (p,))
        if not new and p[1] not in st.objs:
            raise Unhandled('no allele temp at %r' % (p,))
        if new:
            st.objs[p[1]] = 't%d' % self.ntmp
            self.ntmp += 1
        return st.objs[p[1]]

    @staticmethod
    def allele_ref(p):
        if not (isinstance(p, tuple) and p[0] == 'data' and p[3] % ALLELE_SIZE == 0):
            raise Unhandled('allele reference %r' % (p,))
        return [p[2], p[1], p[3] // ALLELE_SIZE]           # chrom, set, index

    # -- calls --
    def call(self, st, target, ops):
        esp = st.reg['esp']
        if isinstance(target, tuple) and target[0] == 'vslot':
            slot = target[1]
            if slot in (SLOT_EZG, SLOT_EZS):
                g, i, lv = self.arg(st, 0), self.arg(st, 1), self.arg(st, 2)
                if g != GENOME:
                    raise Unhandled('EZSet on %r' % (g,))
                ops.append(['ezg' if slot == SLOT_EZG else 'ezs', i, lv])
                st.reg['esp'] = esp + 12
            elif slot == SLOT_PC:
                v = self.newvar('p')
                ops.append(['pc', v, self.arg(st, 0)])
                st.reg['eax'] = v
                st.reg['esp'] = esp + 4
            else:
                raise Unhandled('vslot 0x%X' % slot)
            return
        if not (isinstance(target, tuple) and target[0] == 'imp'):
            raise Unhandled('call %r' % (target,))
        f = target[1]
        ecx = st.reg.get('ecx')
        if f == CONSTRUCT_GENOME:
            if self.arg(st, 0) != GENOME:
                raise Unhandled('base on %r' % (self.arg(st, 0),))
            ops.append(['base'])
            st.reg['esp'] = esp + 4
        elif f == RAND2:
            v = self.newvar('r')
            ops.append(['rand2', v, self.arg(st, 0), self.arg(st, 1)])
            st.reg['eax'] = v                                   # cdecl: the caller pops
        elif f == ALLELE_BOOL:
            t = self.tmp_at(st, ecx, True)
            ops.append(['bool', t, self.arg(st, 0), self.arg(st, 1), self.arg(st, 2)])
            st.reg['eax'] = ecx
            st.reg['esp'] = esp + 12
        elif f == ALLELE_NUM:
            t = self.tmp_at(st, ecx, True)
            ops.append(['num', t] + [self.arg(st, k) for k in range(5)])
            st.reg['eax'] = ecx
            st.reg['esp'] = esp + 20
        elif f == ALLELE_COPY:
            t = self.tmp_at(st, ecx, True)
            ops.append(['copy', t] + self.allele_ref(self.arg(st, 0)))
            st.reg['eax'] = ecx
            st.reg['esp'] = esp + 4
        elif f == ADD_STATE:
            ops.append(['addstate', self.tmp_at(st, ecx), self.arg(st, 0)])
            st.reg['esp'] = esp + 4
        elif f == ALLELE_ASSIGN:
            ops.append(['assign'] + self.allele_ref(ecx) + [self.tmp_at(st, self.arg(st, 0))])
            st.reg['eax'] = ecx
            st.reg['esp'] = esp + 4
        elif f == ALLELE_DTOR:
            pass
        else:
            raise Unhandled('call of exe 0x%08X' % f)

    # -- execution --
    def run(self, a, stop, st, ops):
        """Execute from `a` until `stop` (or ret); return the address reached."""
        while a != stop:
            i = self.code[a]
            m, o = i.mnemonic, i.operands
            nxt = a + i.size
            if m == 'ret':
                return None
            if m in ('je', 'jne'):
                c = st.flag
                if not isinstance(c, str):
                    raise Unhandled('branch on %r at 0x%08X' % (c, a))
                t = o[0].imm
                on_true, on_false = (nxt, t) if m == 'je' else (t, nxt)
                join = self.ipdom(a)
                st_t, st_f = st.clone(), st.clone()
                ops_t, ops_f = [], []
                self.run(on_true, join, st_t, ops_t)
                self.run(on_false, join, st_f, ops_f)
                ops.append(['if', c, ops_t, ops_f])
                self.merge(st, st_t, st_f, ops_t, ops_f)
                a = join
                continue
            if m == 'jmp':
                a = o[0].imm
                continue
            if m == 'push':
                v = self.opval(st, o[0])
                st.reg['esp'] -= 4
                st.mem[st.reg['esp']] = v
            elif m == 'pop':
                self.setreg(st, o[0], st.mem.get(st.reg['esp']))
                st.reg['esp'] += 4
            elif m == 'mov':
                v = self.opval(st, o[1])
                if o[0].type == XC.X86_OP_REG:
                    if o[0].reg == XC.X86_REG_ESP:
                        raise Unhandled('mov esp')
                    self.setreg(st, o[0], v)
                else:
                    self.store(st, o[0], v)
            elif m == 'lea':
                p = self.addr(st, o[1])
                if isinstance(p, int):
                    p = ('stk', p)
                self.setreg(st, o[0], p)
            elif m in ('sub', 'add') and o[0].type == XC.X86_OP_REG and o[0].reg == XC.X86_REG_ESP:
                d = o[1].imm
                st.reg['esp'] += d if m == 'add' else -d
            elif m == 'add' and o[0].type == XC.X86_OP_REG:
                v = st.reg.get(REG32[o[0].reg])
                d = self.opval(st, o[1])
                if isinstance(v, int) and isinstance(d, int):
                    st.reg[REG32[o[0].reg]] = v + d
                else:
                    st.reg[REG32[o[0].reg]] = self.offset(v, d)
            elif m == 'xor' and o[0].type == o[1].type == XC.X86_OP_REG and o[0].reg == o[1].reg:
                self.setreg(st, o[0], 0)
            elif m == 'test' and o[0].type == o[1].type == XC.X86_OP_REG and o[0].reg == o[1].reg:
                st.flag = self.opval(st, o[0])
            elif m == 'neg' and o[0].type == XC.X86_OP_REG and o[0].reg == XC.X86_REG_AL:
                c = st.reg.get('eax')
                if not isinstance(c, str):
                    raise Unhandled('neg al on %r' % (c,))
                st.reg['eax'] = ('neg', c)
            elif m == 'sbb' and o[0].reg == o[1].reg == XC.X86_REG_EAX:
                c = st.reg.get('eax')
                if not (isinstance(c, tuple) and c[0] == 'neg'):
                    raise Unhandled('sbb on %r' % (c,))
                st.reg['eax'] = ['?', c[1], -1, 0]
            elif m == 'and' and o[0].type == XC.X86_OP_REG and o[1].type == XC.X86_OP_IMM:
                v = st.reg.get(REG32[o[0].reg])
                k = o[1].imm
                if isinstance(v, list) and v[0] == '?':
                    st.reg[REG32[o[0].reg]] = ['?', v[1], v[2] & k, v[3] & k]
                elif isinstance(v, int):
                    st.reg[REG32[o[0].reg]] = v & k
                else:
                    raise Unhandled('and on %r' % (v,))
            elif m == 'call':
                t = o[0]
                if t.type == XC.X86_OP_MEM and t.mem.base and not t.mem.index and t.mem.segment == 0:
                    base = st.reg.get(REG32[t.mem.base])
                    if base == VT:
                        target = ('vslot', t.mem.disp)
                    else:
                        target = self.load(st, t)
                elif t.type == XC.X86_OP_MEM:
                    target = self.load(st, t)
                elif t.type == XC.X86_OP_REG:
                    target = st.reg.get(REG32[t.reg])
                else:
                    raise Unhandled('direct call at 0x%08X' % a)
                self.call(st, target, ops)
            else:
                raise Unhandled('%s %s at 0x%08X' % (m, i.op_str, a))
            a = nxt
        return a

    def merge(self, st, a, b, ops_a, ops_b):
        """st = a and b joined: every register / stack slot / temp that differs gets a var set by
        a 'let' at the end of each branch."""
        def join(x, y):
            if x == y:
                return x
            v = self.newvar('v')
            ops_a.append(['let', v, x])
            ops_b.append(['let', v, y])
            return v
        if a.reg['esp'] != b.reg['esp']:
            raise Unhandled('stack depth differs after a branch')
        for k in set(a.reg) | set(b.reg):
            st.reg[k] = join(a.reg.get(k), b.reg.get(k))
        for k in set(a.mem) | set(b.mem):
            st.mem[k] = join(a.mem.get(k), b.mem.get(k))
        st.objs = {}
        for k in set(a.objs) | set(b.objs):
            if a.objs.get(k) == b.objs.get(k):      # a temp built in one arm only is dead after it
                st.objs[k] = a.objs[k]
        st.flag = None

    def extract(self):
        ops = []
        self.run(self.start, -1, State(), ops)
        return prune(ops)


def _refs(x, out):
    if isinstance(x, str):
        out.add(x)
    elif isinstance(x, list):
        for y in x:
            _refs(y, out)


def prune(ops):
    """Drop the 'let's nothing reads (the SEH state slots and other bookkeeping the merge saw),
    repeat until stable, then renumber the vars in order of appearance."""
    while True:
        used = set()

        def scan(lst):
            for op in lst:
                if op[0] == 'let':
                    _refs(op[2], used)
                elif op[0] == 'if':
                    used.add(op[1])
                    scan(op[2])
                    scan(op[3])
                elif op[0] in ('pc', 'rand2'):
                    _refs(op[2:], used)
                else:
                    _refs(op[1:], used)
        scan(ops)
        dropped = [0]

        def drop(lst):
            out = []
            for op in lst:
                if op[0] == 'let' and op[1] not in used:
                    dropped[0] += 1
                    continue
                if op[0] == 'if':
                    op = ['if', op[1], drop(op[2]), drop(op[3])]
                out.append(op)
            return out
        ops = drop(ops)
        if not dropped[0]:
            break
    names = {}

    def ren(x):
        if isinstance(x, str) and x[0] in 'prvt' and x[1:].isdigit():
            if x not in names:
                names[x] = '%s%d' % (x[0], sum(1 for n in names.values() if n[0] == x[0]))
            return names[x]
        if isinstance(x, list):
            if x and isinstance(x[0], str) and x[0] in OP_NAMES:
                return [x[0]] + [ren(y) for y in x[1:]]
            return [ren(y) for y in x]
        return x
    return [ren(op) for op in ops]


OP_NAMES = {'base', 'ezg', 'ezs', 'pc', 'rand2', 'if', 'let', 'bool', 'num', 'copy', 'addstate',
            'assign', '?'}


def extract(path):
    img, imp = dlldis.load(path)
    start = find_override(img, imp)
    return start, Extractor(img, imp, start).extract()


def extract_all():
    out = {}
    for key, path in breed_dlls():
        start, ops = extract(path)
        out[key] = {'va': start, 'looks': looks(key), 'ops': ops}
    return out


# ------------------------------------------------------------------------------------------------
# the looks chromosome's LNZ

def breed_adult_lnz(key):
    """The breed's adult LNZ as LnzInfo::LoadAdultSexLinez 0x00543A80 picks it: the LnzInfo's
    adult Linez (+0x1E274: the breed's LNZ whose [Little one] is the breed's kitten / puppy LNZ;
    Bunny's extra BUNNY*.lnz have none), or, when the file exists, raw_<its name> in the same
    directory (Linez::LoadSexLinezFileIfExists 0x0044AF40, "raw_" at 0x0061D998).
    -> 'Catz/Calico/LNZ/CA.lnz' (relative to res/)."""
    import lnz as L
    d = os.path.join(L.RES, *key.split('/'), 'LNZ')
    names = sorted(f for f in os.listdir(d) if f.lower().endswith('.lnz'))
    upper = {f.upper() for f in names}
    adult, little = [], set()
    for f in names:
        if f.upper().startswith('RAW_'):
            continue
        ln = L.load_cache(os.path.join(d, f)).first_line('[Little one]')
        if ln and os.path.basename(ln.strip().replace('\\', '/')).upper() in upper:
            adult.append(f)
            little.add(os.path.basename(ln.strip().replace('\\', '/')).upper())
    adult = [f for f in adult if f.upper() not in little]     # (a kitten inherits its adult's)
    if len(adult) != 1:
        raise ValueError('%s: adult LNZ ambiguous: %r' % (key, adult))
    raw = [f for f in names if f.upper() == 'RAW_' + adult[0].upper()]
    return '%s/LNZ/%s' % (key, (raw or adult)[0])


def looks(key):
    """{'lnz': the adult LNZ, 'fur': its XFurInfo trait base balls (5, -1 = none; null: no
    XFurInfo)}: what ConstructGenome's looks part (0x0053BD4F) reads for its draws."""
    import lnz as L
    rel = breed_adult_lnz(key)
    _, lz, _, _ = L.load(os.path.join(L.RES, *rel.split('/')))
    fur = None
    if lz.fur is not None:
        fur = [-1 if t['baseBall'] is None else t['baseBall'] for t in lz.fur['traits']]
    return {'lnz': rel, 'fur': fur}


# ------------------------------------------------------------------------------------------------
# output

def fmt_ops(ops, ind=0):
    lines = []
    for op in ops:
        if op[0] == 'if':
            lines.append('%s["if", %s,' % (' ' * ind, json.dumps(op[1])))
            lines.append('%s [' % (' ' * ind))
            lines += fmt_ops(op[2], ind + 2)
            lines.append('%s ], [' % (' ' * ind))
            lines += fmt_ops(op[3], ind + 2)
            lines.append('%s ]],' % (' ' * ind))
        else:
            lines.append('%s%s,' % (' ' * ind, json.dumps(op)))
    return lines


def render_js(table):
    out = ['// GENERATED by tools/breedgenome.py --write: do not edit.',
           "// The breed DLLs' overrides of PetSprite::ConstructGenome (pet vslot 0x480) as op lists (see",
           '// tools/breedgenome.py for the ops; interpreted by tools/personality.py and faithful/personality.js).',
           '// Keys: the breed directory.  va: the override in the breed DLL.  looks: the adult LNZ',
           "// (LnzInfo::LoadAdultSexLinez 0x00543A80) and its [Fur Color Areas] base balls, which",
           "// ConstructGenome's looks part draws from (XPhenotype::GetTraitValueFromLnz 0x004512B0).",
           'export const BREED_GENOME = {']
    for key in sorted(table):
        e = table[key]
        out.append('  %s: {' % json.dumps(key))
        out.append('    "va": 0x%08X, "looks": %s,' % (e['va'], json.dumps(e['looks'])))
        out.append('    "ops": [')
        out += ['      ' + ln for ln in fmt_ops(e['ops'])]
        out.append('    ],')
        out.append('  },')
    out.append('};')
    return '\n'.join(out) + '\n'


def read_table(path=OUT_JS):
    """faithful/breedgenome.js -> {breed: {'va', 'looks', 'ops'}} (tools/personality.py's reader)."""
    import personality
    return personality.load_breed_genome(path)


# ------------------------------------------------------------------------------------------------
# Unicorn: the DLL's override against the port

def map_dll(e, path, base=0x20000000):
    """Map a breed DLL into an Emu at `base` (the heap sits at its preferred 0x10000000): sections,
    base relocations (type 3), and its Petz 4.exe imports bound by ordinal to the exe's VAs.  Other
    imports (MSVCRT ...) point at a trap that stops the emulation.  Returns the relocation delta."""
    from pe import PE
    pe = PE(path)
    delta = base - pe.image_base
    size = (pe.size_image + 0xFFF) & ~0xFFF
    e.uc.mem_map(base, size)
    e.uc.mem_write(base, pe.data[:pe.sections[0].raw_off])
    for s in pe.sections:
        n = min(s.raw_size, s.vsize or s.raw_size)
        if n:
            e.uc.mem_write(base + s.vaddr, pe.data[s.raw_off:s.raw_off + n])
    rva, sz = pe.dirs[5]
    p, end = pe.rva2off(rva), pe.rva2off(rva) + sz
    while p < end:
        page, blk = struct.unpack_from('<II', pe.data, p)
        if blk < 8:
            break
        for k in range(8, blk, 2):
            ent, = struct.unpack_from('<H', pe.data, p + k)
            if ent >> 12 == 3:
                a = base + page + (ent & 0xFFF)
                e.w32(a, (e.u32(a) + delta) & 0xFFFFFFFF)
        p += blk
    ords = dlldis.exe_ordinals()
    trap = e.alloc(16)
    e.write(trap, b'\xcc')                      # int3: an unbound import stops with an error
    for iat, (dll, nm) in pe.imports().items():
        a = iat + delta
        if dll.lower().startswith('petz 4') and nm.startswith('ord_'):
            e.w32(a, ords[int(nm[4:])])
        else:
            e.w32(a, trap)
    return delta


def emu_breed(path, va, seed, dog, fur):
    """Genome::Genome, the breed DLL's override at `va` and CreateSprite/BehaviorAttitudes under
    Unicorn (tools/personality.py emu_setup: the fake pet and the looks part's Linez with `fur`)
    -> (descriptor tuples, draws)."""
    import personality as PE
    e, pet, g = PE.emu_setup(seed, dog, fur)
    delta = map_dll(e, path)
    r0 = e.rand_calls
    e.call(va + delta, g, this=pet)
    if e.error:
        raise e.error
    sd = e.call(0x00538E80, this=g)
    gd = e.call(0x00538F20, this=g)
    return PE.emu_read(e, sd, PE.N_SPRITE) + PE.emu_read(e, gd, PE.N_BEHAVIOR), e.rand_calls - r0


SEEDS = [1, 2, 3, 7, 99, 12345, 0xBEEF, 31337]


def check(nseeds=12, breeds=None):
    """The table == the DLLs; then every breed (or `breeds`) over nseeds seeds under Unicorn."""
    import personality as PE
    table = read_table()
    ok = True
    ext = extract_all()
    for key in sorted(ext):
        if table.get(key) != ext[key]:
            print('%-28s faithful/breedgenome.js differs from the DLL (rerun --write)' % key)
            ok = False
    seeds = (SEEDS + list(range(100, 100 + nseeds)))[:nseeds]
    for key, path in breed_dlls():
        if breeds and key not in breeds:
            continue
        dog = key.startswith('Dogz/')
        fur = ext[key]['looks']['fur']
        bad = 0
        draws = set()
        for seed in seeds:
            want, n = emu_breed(path, ext[key]['va'], seed, dog, fur)
            p = PE.make_personality(key, dog, seed)
            got = PE.desc_tuples(p)
            draws.add(n)
            if want != got or n != p.draws:
                bad += 1
                if bad <= 2:
                    for i, (w, gt) in enumerate(zip(want, got)):
                        if w != gt:
                            print('  %s seed %d entry %d: emu %r port %r' % (key, seed, i, w, gt))
                    print('  %s seed %d draws emu %d port %d' % (key, seed, n, p.draws))
        print('emu %-26s %s (%d seeds, draws %d..%d, fur %s)' % (
            key, 'OK' if not bad else 'MISMATCH %d' % bad, len(seeds), min(draws), max(draws), fur))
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
        breeds = [x for x in argv[k + 1:] if '/' in x]
        return 0 if check(n, breeds) else 1
    for key, e in sorted(extract_all().items()):
        print('%s 0x%08X' % (key, e['va']))
        print('\n'.join('  ' + ln for ln in fmt_ops(e['ops'])))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
