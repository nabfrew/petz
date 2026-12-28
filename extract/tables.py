"""The small tables that sit in the programs' code and data instead of in their resources.

The addresses are those of `Petz 4.exe` v.R4.00.01, the same file on both CDs."""
import functools
import re
import struct

import capstone

from pe import PE

UACTIONS = 0x2D8                                # what pets do, by number; from 0x26C on each breed has its own
BREED_UACTIONS = 0x26C
CAT_UACTIONS_VA, DOG_UACTIONS_VA = 0x0062A954, 0x0062B4B4
REMAP_VAS = 0x006218E0, 0x00621944              # 10 x 10 bytes each: shades of the balls' textures
PET_SOUND_JUMPS_VA, PET_SOUNDS = 0x0050B9E8, 0x3A
PET_VTABLES = 0x0059FA30, 0x005A0448            # CatSprite's, DogSprite's
PET_SLOTS = 611
MAP_UACTION_SLOT = 0x8D0


def exe_tables(exe):
    remap = [exe.read_va(va, 100) for va in REMAP_VAS]
    cat, dog = (list(struct.unpack(f"<{UACTIONS}i", exe.read_va(va, 4 * UACTIONS))) for va in (CAT_UACTIONS_VA, DOG_UACTIONS_VA))
    return {**{key: [list(t[i:i + 10]) for i in range(0, 100, 10)] for key, t in zip(("remapA", "remapB"), remap)},
            "uaCat": cat, "uaDog": dog, "petSound": pet_sounds(exe)}


def pet_sounds(exe):
    """MapPetSound 0x0050B6C0: [action if the pet cannot sound grown up, action if it can] for each kind of sound.
    Each case of its switch is `mov eax, n` or `neg al; sbb eax, eax; and al, d; add eax, n`."""
    out = [[0, 0]]
    for case in struct.unpack(f"<{PET_SOUNDS - 1}I", exe.read_va(PET_SOUND_JUMPS_VA, 4 * (PET_SOUNDS - 1))):
        b = exe.read_va(case, 12)
        if b[0] == 0xB8:
            n, = struct.unpack_from("<I", b, 1)
            out.append([n, n])
        elif b[:4] == b"\xf6\xd8\x1b\xc0" and b[4] == 0x24 and b[6] == 0x05:
            d, n = struct.unpack_from("<bxI", b, 5)
            out.append([n, n + d])
        else:
            raise ValueError(f"unexpected code at {case:08X}")
    return out


class Exe(PE):
    """`Petz 4.exe`, whose functions the breeds, toys and clothes import by number."""

    @functools.cached_property
    def by_ordinal(self):
        rva, _ = self.dirs[0]
        base, n, _, functions = struct.unpack_from("<4I", self.data, self.rva2off(rva) + 16)
        table = struct.unpack_from(f"<{n}I", self.data, self.rva2off(functions))
        return {base + i: self.image_base + f for i, f in enumerate(table) if f}

    def imported_by(self, dll):
        """{address of the import: the function's address in the exe}"""
        return {iat: self.by_ordinal.get(int(name[4:])) for iat, (lib, name) in dll.imports().items()
                if lib.lower().startswith("petz 4") and name.startswith("ord_")}


def breed_uactions(exe, dll):
    """A breed's own actions, 0x26C to 0x2D7. The breed overrides the pet's method that looks them up; it is found by the
    virtual table, most of whose entries just jump to the exe's functions."""
    imports, jumps = exe.imported_by(dll), {}
    for s in dll.sections:
        if s.is_code:
            code = dll.data[s.raw_off:s.raw_off + min(s.vsize, s.raw_size)]
            for m in re.finditer(rb"\xff\x25(?=(....))", code, re.S):
                target = imports.get(struct.unpack("<I", m[1])[0])
                if target:
                    jumps[dll.image_base + s.vaddr + m.start()] = target
    found = set()
    for vtable in PET_VTABLES:
        base = struct.unpack(f"<{PET_SLOTS}I", exe.read_va(vtable, 4 * PET_SLOTS))
        for s in dll.sections:
            if s.is_code:
                continue
            n = min(s.vsize, s.raw_size) // 4
            words = [jumps.get(w) for w in struct.unpack_from(f"<{n}I", dll.data, s.raw_off)]
            found.update(dll.image_base + s.vaddr + 4 * k for k in range(n - PET_SLOTS)
                         if words[k + 1] == base[1] and words[k + 2] == base[2]
                         and 2 * sum(a == b for a, b in zip(words[k:k + PET_SLOTS], base)) >= PET_SLOTS)
    if len(found) != 1:
        raise ValueError(f"{len(found)} pet classes in a breed")
    code = dll.read_va(dll.u32(found.pop() + MAP_UACTION_SLOT), 48)
    # mov eax, [reg * 4 + table], up to the first ret 4 after it
    tables = set()
    for i in range(len(code) - 7):
        if code[i:i + 3] == b"\xc2\x04\x00" and tables:
            break
        if code[i:i + 2] == b"\x8b\x04" and code[i + 2] in (0x85, 0x8D):
            tables.add(struct.unpack_from("<I", code, i + 3)[0])
    if len(tables) != 1:
        raise ValueError("a breed's actions are not in one table")
    n = UACTIONS - BREED_UACTIONS
    return list(struct.unpack(f"<{n}i", dll.read_va(tables.pop() + 4 * BREED_UACTIONS, 4 * n)))


def garment(exe, dll):
    """What a garment's program does when it is made: its class, and the traits it sets ("adj": [number, value, None], or
    [number, base, n] for a random value, base + rand % n). InitToyExtraCode, 0x10001120 in each of them."""
    names = exe.exports()
    kind = "More" if any("Sprite_Clot_More" in names.get(va, "") for va in exe.imported_by(dll).values()) else "Flat"
    regs, pushes, adj = {}, [], []
    for ins in capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32).disasm(dll.read_va(0x10001120, 0x400), 0x10001120):
        op, args = ins.mnemonic, ins.op_str
        if op == "ret":
            break
        if op == "push":
            pushes.append(int(args, 0) if re.fullmatch(r"-?(0x[0-9a-f]+|\d+)", args) else regs.get(args))
        elif op == "mov" and args.startswith("ecx, "):
            regs["ecx"] = int(args[5:], 0) if args.startswith("ecx, 0x") else None
        elif op == "idiv":
            regs["edx"] = regs.get("ecx")
        elif op == "add" and args.startswith("edx, "):
            regs["edx"] = (int(args[5:], 0), regs["edx"])
        elif op == "call" and "+ 0x190]" in args:           # SetAdjValue(number, value)
            value, number = pushes[-2:]
            pushes = pushes[:-2]
            adj.append([number, *value] if isinstance(value, tuple) else [number, value, None])
    return {"kind": kind, "adj": adj}
