"""Minimal PE32 parser shared by the project tools (stdlib only).

Addresses: tools speak **VAs** (image base + RVA, e.g. 0x401000) for code/data in
`Petz 4.exe`; file offsets are written 0xXXXXXX with an `f` suffix in docs when ambiguous.
"""
import struct


class Section:
    def __init__(self, name, vaddr, vsize, raw_off, raw_size, chars):
        self.name, self.vaddr, self.vsize = name, vaddr, vsize
        self.raw_off, self.raw_size, self.chars = raw_off, raw_size, chars

    @property
    def is_code(self):
        return bool(self.chars & 0x20000000)  # MEM_EXECUTE

    def __repr__(self):
        return 'Section(%s rva=%X vsize=%X raw=%X/%X ch=%08X)' % (
            self.name, self.vaddr, self.vsize, self.raw_off, self.raw_size, self.chars)


class PE:
    def __init__(self, path):
        self.path = path
        with open(path, 'rb') as f:
            self.data = f.read()
        d = self.data
        if d[:2] != b'MZ':
            raise ValueError('not MZ')
        self.pe_off, = struct.unpack_from('<I', d, 0x3C)
        if d[self.pe_off:self.pe_off + 4] != b'PE\0\0':
            raise ValueError('not PE')
        c = self.pe_off + 4
        (self.machine, nsec, self.timestamp, _, _, self.opt_size,
         self.characteristics) = struct.unpack_from('<HHIIIHH', d, c)
        o = c + 20
        self.magic, = struct.unpack_from('<H', d, o)
        if self.magic != 0x10B:
            raise ValueError('PE32 only')
        self.linker = (d[o + 2], d[o + 3])
        (self.size_code, self.size_idata, self.size_udata, self.entry_rva,
         self.base_code, self.base_data, self.image_base, self.sect_align,
         self.file_align) = struct.unpack_from('<IIIIIIIII', d, o + 4)
        self.os_ver = struct.unpack_from('<HH', d, o + 40)
        self.subsystem, = struct.unpack_from('<H', d, o + 68)
        self.size_image, = struct.unpack_from('<I', d, o + 56)
        ndirs, = struct.unpack_from('<I', d, o + 92)
        self.dirs = [struct.unpack_from('<II', d, o + 96 + 8 * i) for i in range(ndirs)]
        s = o + self.opt_size
        self.sections = []
        for i in range(nsec):
            name = d[s:s + 8].rstrip(b'\0').decode('latin-1')
            vsize, va, rsize, roff = struct.unpack_from('<IIII', d, s + 8)
            ch, = struct.unpack_from('<I', d, s + 36)
            self.sections.append(Section(name, va, vsize, roff, rsize, ch))
            s += 40
        self._imports = None
        self._exports = None

    # ---- address conversion -------------------------------------------------
    @property
    def entry(self):
        return self.image_base + self.entry_rva

    def section_of_rva(self, rva):
        for sec in self.sections:
            if sec.vaddr <= rva < sec.vaddr + max(sec.vsize, sec.raw_size):
                return sec
        return None

    def rva2off(self, rva):
        sec = self.section_of_rva(rva)
        if sec is None:
            if rva < self.sections[0].vaddr:
                return rva
            return None
        delta = rva - sec.vaddr
        if delta >= sec.raw_size:
            return None  # uninitialised (bss) part
        return sec.raw_off + delta

    def va2off(self, va):
        return self.rva2off(va - self.image_base)

    def off2va(self, off):
        for sec in self.sections:
            if sec.raw_off <= off < sec.raw_off + sec.raw_size:
                return self.image_base + sec.vaddr + off - sec.raw_off
        return None

    def read_va(self, va, n):
        off = self.va2off(va)
        if off is None:
            return b'\0' * n
        return self.data[off:off + n]

    def u32(self, va):
        return struct.unpack('<I', self.read_va(va, 4))[0]

    def cstr_va(self, va, limit=4096):
        off = self.va2off(va)
        if off is None:
            return None
        end = self.data.find(b'\0', off, off + limit)
        if end < 0:
            return None
        return self.data[off:end].decode('latin-1')

    def cstr_rva(self, rva):
        return self.cstr_va(self.image_base + rva)

    # ---- imports / exports ---------------------------------------------------
    def imports(self):
        """{iat_va: (dll, name_or_ordinal)}"""
        if self._imports is not None:
            return self._imports
        out = {}
        rva, size = self.dirs[1]
        p = self.rva2off(rva) if rva else None
        while p is not None:
            ilt, _, _, name_rva, iat = struct.unpack_from('<IIIII', self.data, p)
            if not (ilt or name_rva or iat):
                break
            dll = self.cstr_rva(name_rva)
            t = self.rva2off(ilt or iat)
            k = 0
            while True:
                ent, = struct.unpack_from('<I', self.data, t + 4 * k)
                if not ent:
                    break
                if ent & 0x80000000:
                    nm = 'ord_%d' % (ent & 0xFFFF)
                else:
                    nm = self.cstr_rva(ent + 2)
                out[self.image_base + iat + 4 * k] = (dll, nm)
                k += 1
            p += 20
        self._imports = out
        return out

    def exports(self):
        """{va: name}"""
        if self._exports is not None:
            return self._exports
        out = {}
        rva, size = self.dirs[0]
        if rva:
            p = self.rva2off(rva)
            (_, _, _, _, _, base, nfunc, nnames, afun, anames,
             aords) = struct.unpack_from('<IIHHIIIIIII', self.data, p)
            funcs = struct.unpack_from('<%dI' % nfunc, self.data, self.rva2off(afun))
            names = {}
            for i in range(nnames):
                nrva, = struct.unpack_from('<I', self.data, self.rva2off(anames) + 4 * i)
                o, = struct.unpack_from('<H', self.data, self.rva2off(aords) + 2 * i)
                names[o] = self.cstr_rva(nrva)
            for i, f in enumerate(funcs):
                if f:
                    out[self.image_base + f] = names.get(i, 'ord_%d' % (base + i))
        self._exports = out
        return out

    def coff_symbols(self):
        """[(va, name, section number, storage class)] of the COFF symbol table the linker left in
        `Petz 4.exe` (42291 entries: every function, static data, string).  Its values are RVAs, not
        section offsets as the PE specification has it: checked against all 5719 exports.  A reader
        that adds the section address (Ghidra's importer) puts every name 0x1000 too high in .text."""
        d = self.data
        tab, n = struct.unpack_from('<II', d, self.pe_off + 12)
        out, strings, i = [], tab + 18 * n, 0
        while tab and i < n:
            nm, val, sec, _, cls, aux = struct.unpack_from('<8sIhHBB', d, tab + 18 * i)
            if nm[:4] == b'\0\0\0\0':
                p = strings + struct.unpack_from('<I', nm, 4)[0]
                nm = d[p:d.index(b'\0', p)]
            if sec > 0:
                out.append((self.image_base + val, nm.rstrip(b'\0').decode('latin-1'), sec, cls))
            i += 1 + aux
        return out

    # ---- resources -----------------------------------------------------------
    RT = {1: 'CURSOR', 2: 'BITMAP', 3: 'ICON', 4: 'MENU', 5: 'DIALOG', 6: 'STRING',
          7: 'FONTDIR', 8: 'FONT', 9: 'ACCELERATOR', 10: 'RCDATA', 11: 'MESSAGETABLE',
          12: 'GROUP_CURSOR', 14: 'GROUP_ICON', 16: 'VERSION', 23: 'HTML', 24: 'MANIFEST'}

    def resources(self):
        """List of (type, name, lang, rva, size); type/name are int or str."""
        rva, size = self.dirs[2] if len(self.dirs) > 2 else (0, 0)
        if not rva:
            return []
        base = self.rva2off(rva)
        d = self.data
        out = []

        def ident(v):
            if v & 0x80000000:
                p = base + (v & 0x7FFFFFFF)
                n, = struct.unpack_from('<H', d, p)
                return d[p + 2:p + 2 + 2 * n].decode('utf-16-le')
            return v

        def walk(off, path):
            nnamed, nid = struct.unpack_from('<HH', d, off + 12)
            for i in range(nnamed + nid):
                nm, child = struct.unpack_from('<II', d, off + 16 + 8 * i)
                key = path + [ident(nm)]
                if child & 0x80000000:
                    walk(base + (child & 0x7FFFFFFF), key)
                else:
                    drva, dsize = struct.unpack_from('<II', d, base + child)
                    t = key[0]
                    out.append((self.RT.get(t, t), key[1], key[2] if len(key) > 2 else 0,
                                drva, dsize))

        walk(base, [])
        return out

    def resource_data(self, res):
        off = self.rva2off(res[3])
        return self.data[off:off + res[4]]
