"""List every "[...]"-looking C string in Petz 4.exe's .rdata/.data (LNZ/SCP section
names etc.) with the functions that reference it (absolute refs via relocations).

usage: python tools/find_sections.py [substring]
"""
import re
import sys

from image import Image


def main():
    flt = sys.argv[1].lower() if len(sys.argv) > 1 else None
    img = Image()
    pe = img.pe
    # absolute refs: reloc'd dwords pointing at the string
    refs = {}
    for site in img.relocs():
        try:
            tgt = pe.u32(site)
        except Exception:
            continue
        refs.setdefault(tgt, []).append(site)
    for s in pe.sections:
        if s.name not in ('.rdata', '.data'):
            continue
        base = pe.image_base + s.vaddr
        data = pe.data[s.raw_off:s.raw_off + s.raw_size]
        for m in re.finditer(rb'\[[A-Za-z0-9 /]{2,80}?\]\x00', data):
            va = base + m.start()
            txt = m.group()[:-1].decode('latin-1')
            if flt and flt not in txt.lower():
                continue
            users = sorted(set(img.func_name(r) or '?' for r in refs.get(va, [])))
            print('0x%08X %-40s %s' % (va, txt, ', '.join(users)))


if __name__ == '__main__':
    main()
