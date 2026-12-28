#!/usr/bin/env python3
"""Function boundaries of `Petz 4.exe` -> funcs.csv (addr,end,kind,parent); image.py's func_name uses it.

  python tools/gen_funcs.py            write funcs.csv
  python tools/gen_funcs.py --check    compare with Ghidra's index (work/decomp/index.tsv)

Recursive descent over .text.  A function starts at: the entry point, an exported symbol, the
target of a decoded `call rel32`, the target of a `jmp` from another function (tail call), a relocated code pointer that no switch table owns (vtable
slots, callbacks, SEH handlers), a function in the COFF symbol table (pe.py coff_symbols), or the first aligned instruction after padding that none of
these reached (kind `gap`: code nothing references, or reached only by a pointer computed at run
time).  Hand labels are NOT evidence: labels.csv also names places inside functions.

  kind    export | entry | call | jmp | ptr | sym | eh (the `mov eax, FuncInfo; jmp __CxxFrameHandler` stub and
          the catch / unwind funclets its FuncInfo lists) | gap
  parent  for `eh`: the function that installs the handler (pushes the stub's address)
  end     one past the last byte reached without entering another function (switch tables that
          follow the code are not included)
"""
import bisect
import csv
import os
import struct
import sys

_here = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != _here]
import capstone  # noqa: E402
sys.path.insert(0, _here)
from image import Image, ROOT  # noqa: E402

OUT = os.path.join(ROOT, 'funcs.csv')
RANK = {'export': 0, 'entry': 1, 'eh': 2, 'call': 3, 'jmp': 4, 'ptr': 5, 'sym': 6, 'gap': 7}


class Finder:
    def __init__(self, img):
        self.img, self.pe = img, img.pe
        t = img.text
        self.lo, self.hi = img.text_lo, img.text_hi
        self.code = self.pe.data[t.raw_off:t.raw_off + t.vsize]
        self.md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
        self.relocs = set(img.relocs())
        self.insn = {}        # va -> (size, mnemonic, op_str)
        self.owned = bytearray(len(self.code))   # 1 = decoded code, 2 = switch table
        self.starts = {}      # va -> kind
        self.parent = {}      # va -> parent va (eh)
        self.pushes = {}      # code VA used as an immediate -> [instruction VA]
        self.refs = {}        # code VA in data -> [slot VA]
        self.tables = set()   # data in .text read through a memory operand
        self.work = []

    def u32(self, va):
        return struct.unpack_from('<I', self.code, va - self.lo)[0]

    def is_code(self, va):
        return self.lo <= va < self.hi

    def add(self, va, kind):
        if not self.is_code(va):
            return
        old = self.starts.get(va)
        if old is None or RANK[kind] < RANK[old]:
            self.starts[va] = kind
        if old is None:
            self.work.append(va)

    def table(self, tab):
        """The code pointers of a switch table at tab (consecutive relocated dwords in .text)."""
        out = []
        while self.is_code(tab) and tab in self.relocs and self.owned[tab - self.lo] != 1:
            v = self.u32(tab)
            if not self.is_code(v):
                break
            out.append(v)
            for k in range(4):
                self.owned[tab - self.lo + k] = 2
            tab += 4
        return out

    def stream(self, va):
        """Instructions in address order from va, decoded a block at a time."""
        while self.is_code(va):
            off, first = va - self.lo, va
            for i in self.md.disasm_lite(self.code[off:off + 256], va):
                if i[0] + 16 > first + 256 and off + 256 < len(self.code):
                    break                               # may be cut by the block's end
                yield i
                va = i[0] + i[1]
            if va == first:
                return

    def flow(self, start):
        """Decode everything reachable from start; calls become function starts."""
        todo = [start]
        while todo:
            va = todo.pop()
            if not self.is_code(va) or va in self.insn:
                continue
            for va, size, mn, ops in self.stream(va):
                if va in self.insn:
                    break
                off = va - self.lo
                self.insn[va] = (size, mn, ops)
                self.owned[off:off + size] = b'\1' * size
                nxt = va + size
                if mn[0] == 'j':
                    if ops.startswith('0x'):
                        todo.append(int(ops, 16))
                    elif mn == 'jmp' and '*4' in ops:
                        for r in range(va + 2, nxt - 3):
                            if r in self.relocs and self.is_code(self.u32(r)):
                                todo += self.table(self.u32(r))
                    if mn == 'jmp':
                        break
                elif mn == 'call':
                    if ops.startswith('0x'):
                        self.add(int(ops, 16), 'call')
                elif mn in ('ret', 'retf', 'int3', 'hlt'):
                    break
                elif self.catch_end(va):
                    todo.append(self.u32(va + 1))       # where the function goes on
                else:
                    for r in range(va + 1, nxt - 3):
                        if r in self.relocs and self.is_code(self.u32(r)):
                            if '[' in ops and '0x%x' % self.u32(r) in ops[ops.index('['):ops.index(']')]:
                                self.tables.add(self.u32(r))    # a switch's byte index table
                            else:
                                self.pushes.setdefault(self.u32(r), []).append(va)

    def catch_end(self, va):
        """`mov eax, CODE` with a `ret` within 3 instructions: a catch block handing its
        continuation to the CRT."""
        o = va - self.lo
        if self.code[o] != 0xB8 or va + 1 not in self.relocs or not self.is_code(self.u32(va + 1)):
            return False
        for _, _, mn, ops in self.md.disasm_lite(self.code[o + 5:o + 45], va + 5, 3):
            if mn == 'ret':
                return True
            if mn[0] == 'j' or mn == 'call' or ops.startswith('eax'):
                return False
        return False

    def tails(self):
        """Aligned code after padding that only a `jmp` enters: a tail call, or the body of a
        static object's initialiser (`mov ecx, obj; jmp body`).  The compiler pads between
        functions, not inside them."""
        for va, (_, mn, ops) in list(self.insn.items()):
            if mn == 'jmp' and ops.startswith('0x'):
                v = int(ops, 16)
                if v % 16 == 0 and self.is_code(v) and v not in self.starts and not self.owned[v - self.lo - 1]:
                    self.add(v, 'jmp')
        self.drain()

    def drain(self):
        while self.work:
            self.flow(self.work.pop())

    def data_u32(self, va):
        o = self.pe.va2off(va)
        return None if o is None else struct.unpack_from('<I', self.pe.data, o)[0]

    def eh(self):
        """FuncInfo (magic 0x1993052x) -> its handler stub's unwind and catch funclets."""
        for stub in list(self.starts) + list(self.pushes):
            i = self.insn.get(stub)
            o = stub - self.lo
            if not (self.code[o:o + 1] == b'\xb8' and self.code[o + 5:o + 6] == b'\xe9'):
                continue
            fi = self.u32(stub + 1)
            if (self.data_u32(fi) or 0) & 0xFFFFFFF0 != 0x19930520:
                continue
            nun, un, ntry, tr = (self.data_u32(fi + 4 * k) for k in range(1, 5))
            fun = [stub] + [self.data_u32(un + 8 * k + 4) for k in range(nun)]
            for k in range(ntry):
                nc, ca = self.data_u32(tr + 20 * k + 12), self.data_u32(tr + 20 * k + 16)
                fun += [self.data_u32(ca + 16 * c + 12) for c in range(nc)]
            for f in fun:
                if f and self.is_code(f):
                    self.add(f, 'eh')
                    self.parent.setdefault(f, stub)     # the stub for now; its function below
        self.drain()

    def gaps(self):
        """The first unreached, padded-to instruction of each hole; False when none is left."""
        n, i, found = len(self.code), 0, False
        while i < n:
            if self.owned[i]:
                i += 1
                continue
            j = i
            while j < n and not self.owned[j] and self.code[j] in (0x90, 0xCC, 0) and self.lo + j not in self.tables:
                j += 1
            if j < n and not self.owned[j]:
                va = self.lo + j
                if va in self.tables:                   # up to the padding before aligned code
                    while j < n and not self.owned[j] and not (
                            self.code[j] in (0x90, 0xCC) and
                            set(self.code[j:(j | 15) + 1]) <= {0x90, 0xCC}):
                        self.owned[j] = 2
                        j += 1
                    i = j
                    continue
                if va in self.relocs:                   # a table no decoded jmp owns
                    self.owned[j:j + 4] = b'\2' * 4
                    i = j + 4
                    continue
                if va % 16 == 0:
                    self.add(va, 'gap')
                    self.drain()
                    if self.owned[j]:
                        found = True
                    else:                               # does not decode: data
                        self.starts.pop(va)
                        self.owned[j] = 3
                else:                                   # byte index tables, stray bytes
                    j += 1
                    while j < n and not self.owned[j] and (self.lo + j) % 16:
                        j += 1
            i = max(j, i + 1)
        return found

    def run(self):
        pe = self.pe
        self.add(pe.entry, 'entry')
        with open(os.path.join(ROOT, 'labels_exports.csv'), newline='', encoding='utf-8') as f:
            for row in csv.DictReader(f):
                self.add(int(row['addr'], 16), 'export')
        for va, name, _, cls in pe.coff_symbols():
            if cls in (2, 3) and name[0] not in '.$' or name.startswith('$E'):
                self.add(va, 'sym')
        self.drain()
        for r in self.relocs:                           # pointers in data: vtables, callbacks
            if not self.is_code(r):
                v = self.data_u32(r)
                if v is not None and self.is_code(v):
                    self.refs.setdefault(v, []).append(r)
        for v in self.refs:
            self.add(v, 'ptr')
        self.drain()
        while True:
            n = len(self.starts)
            for v in list(self.pushes):
                if self.owned[v - self.lo] != 2 and (v not in self.insn or v in self.starts):
                    self.add(v, 'ptr')
            self.drain()
            self.eh()
            self.tails()
            if len(self.starts) == n and not self.gaps():
                break
        return self.finish()

    def finish(self):
        """A start's extent: what is reachable without entering another start."""
        rows, self.owner = [], {}
        for s in sorted(self.starts):
            todo, seen, end = [s], set(), s
            while todo:
                va = todo.pop()
                while va in self.insn and va not in seen and (va == s or va not in self.starts):
                    seen.add(va)
                    self.owner.setdefault(va, s)
                    size, mn, ops = self.insn[va]
                    end = max(end, va + size)
                    if mn[0] == 'j' and ops.startswith('0x'):
                        todo.append(int(ops, 16))
                    elif mn == 'jmp' and '*4' in ops:
                        for r in range(va + 2, va + size - 3):
                            if r in self.relocs and self.is_code(self.u32(r)):
                                t = self.u32(r)
                                while self.is_code(t) and t in self.relocs and self.owned[t - self.lo] == 2 \
                                        and self.is_code(self.u32(t)):
                                    todo.append(self.u32(t))
                                    t += 4
                    elif self.catch_end(va):
                        todo.append(self.u32(va + 1))
                    if mn in ('jmp', 'ret', 'retf', 'int3', 'hlt'):
                        break
                    va += size
            rows.append([s, end])
        out = []
        for s, end in rows:
            p = None
            if s in self.parent:
                p = next((self.owner[u] for u in self.pushes.get(self.parent[s], []) if u in self.owner), None)
            out.append((s, end, self.starts[s], p))
        return out


def write_ghidra(f, rows, path):
    """What tools/ghidra/FixBounds.java needs, tab separated: `F start kind purge` and the ranges of
    its own code (`start-end`, end exclusive; shared code goes to the first owner), `I va size` for
    every instruction, `J jmp target` for every switch case."""
    body, purge = {}, {}
    for va in sorted(f.insn):
        size, mn, ops = f.insn[va]
        s = f.owner.get(va)
        if s is None:
            continue
        r = body.setdefault(s, [])
        if r and r[-1][1] == va:
            r[-1][1] = va + size
        else:
            r.append([va, va + size])
        if mn == 'ret':
            purge[s] = int(ops, 0) if ops else 0
    with open(path, 'w') as fo:
        for s, _, kind, _ in rows:
            fo.write('F\t%X\t%s\t%s\t%s\n' % (s, kind, purge.get(s, ''),
                                               ' '.join('%X-%X' % tuple(r) for r in body[s])))
        for va in sorted(f.insn):
            size, mn, ops = f.insn[va]
            fo.write('I\t%X\t%d\n' % (va, size))
            if mn == 'jmp' and '*4' in ops:
                for r in range(va + 2, va + size - 3):
                    if r in f.relocs and f.is_code(f.u32(r)):
                        t = f.u32(r)
                        while f.is_code(t) and t in f.relocs and f.owned[t - f.lo] == 2 and f.is_code(f.u32(t)):
                            fo.write('J\t%X\t%X\n' % (va, f.u32(t)))
                            t += 4


def check(rows):
    ghidra = {}
    with open(os.path.join(ROOT, 'work', 'decomp', 'index.tsv'), encoding='utf-8') as f:
        for line in f:
            c = line.rstrip('\n').split('\t')
            ghidra[int(c[0], 16)] = c[1]
    ours = {r[0]: r for r in rows}
    miss = sorted(set(ghidra) - set(ours))
    extra = sorted(set(ours) - set(ghidra))
    print('ours %d, Ghidra %d, common %d' % (len(ours), len(ghidra), len(set(ours) & set(ghidra))))
    print('only Ghidra %d:' % len(miss), ' '.join('%08X' % v for v in miss[:40]))
    kinds = {}
    for v in extra:
        kinds.setdefault(ours[v][2], []).append(v)
    for k, vs in kinds.items():
        print('only ours, %s %d:' % (k, len(vs)), ' '.join('%08X' % v for v in vs[:16]))
    starts = [r[0] for r in rows]
    over = [r for r in rows if bisect.bisect_right(starts, r[1] - 1) - 1 > bisect.bisect_right(starts, r[0]) - 1]
    print('extents running past the next start: %d' % len(over), ' '.join('%08X' % r[0] for r in over[:16]))


def main(argv):
    f = Finder(Image())
    rows = f.run()
    n = {}
    for r in rows:
        n[r[2]] = n.get(r[2], 0) + 1
    print('%d functions:' % len(rows), ', '.join('%s %d' % kv for kv in sorted(n.items())))
    done = sum(1 for b in f.owned if b == 1)
    print('.text %d bytes: %d code, %d switch tables' % (len(f.code), done, sum(1 for b in f.owned if b == 2)))
    if '--check' in argv:
        check(rows)
        return 0
    with open(OUT, 'w', newline='', encoding='utf-8') as fo:
        w = csv.writer(fo)
        w.writerow(['addr', 'end', 'kind', 'parent'])
        for s, e, k, p in rows:
            w.writerow(['0x%08X' % s, '0x%08X' % e, k, '' if p is None else '0x%08X' % p])
    print('wrote', OUT)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
