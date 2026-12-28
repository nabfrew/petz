#!/usr/bin/env python3
"""Petz 4 saved-pet files (`Adopted Petz\\<name>.pet`): reader and writer.

    python tools/petfile.py FILE.pet                 # readable dump (JSON)
    python tools/petfile.py FILE.pet --full          # every byte array in hex, text in full
    python tools/petfile.py FILE.pet --thumb out.bmp # the thumbnail XDib as a .bmp
    python tools/petfile.py FILE.pet --check         # write(read(bytes)) == bytes + both checksums
    python tools/petfile.py --selftest [N]           # N random pets: read(write(x)) == x
    python tools/petfile.py --fixtures [OUT]         # tests/petfile.test.mjs's cases (faithful/petfile.js)

    from petfile import read_pet, write_pet, seal
    pet = read_pet(open(p, 'rb').read())
    data = write_pet(pet)          # byte-exact round trip
    seal(pet)                      # recompute version + checksums as SaveAPet does

Format (docs/reverse-engineering/shell.md "The .pet file format"; every function below names the original it
mirrors).  The file is written by PetzInfo::SaveAPet 0x00554520 through an MSVCIRT `ofstream`
opened with mode 0x82 (ios::out | ios::binary) and read by PetzInfo::LoadAnAdoptedPet 0x005548C0
through an `ifstream` opened with 0xA1 (in | nocreate | binary).  Every field goes through
`ostream::write` / `istream::read` as raw memory: little-endian, no padding between fields,
fixed-size structs (LoadInfo, ClothingSpec array, PetzInfoPOD's 0x960-byte block, the 24-byte
records) copied with their in-memory padding.  Strings are `u32 length` + bytes (no NUL) except
the embedded LNZ text (`Linez::StreamOutCache`): NUL-terminated text followed by AA CC BB 03.

    LoadInfo        0x320 raw bytes (+ 16-byte GUID when version == 0x0ACB0002)
    PetzInfo        PetzInfo::StreamOut 0x00556DA0 (recursive for the dependent pet)
    "PFMAGICPETZIII\\0"
    XDib            u32 size + packed DIB (the thumbnail; a second one for the dependent pet)

Checksums (LoadInfo+0x31C / +0x31E): the u16 sum of every byte the chksum_ostream received
(chksum_streambuf overflow 0x00553240 + the tail sum 0x00553220): +0x31E over the PetzInfo
stream, +0x31C over the LoadInfo stream with +0x31C itself zero.

A version-II (Petz II) file has LoadInfo version 0x4D3 and a raw 0x81C4-byte V2 block instead
of the PetzInfo stream (LoadAV2Pet 0x005563C0: tools/oldpets.py, docs/reverse-engineering/oldpets.md): kept as bytes.
"""
import hashlib
import json
import os
import random
import struct
import sys

MAGIC17 = b'p.f.magicpetzIII\x00'      # 0x005A0EA0, written 0x11 bytes
MAGIC15A = b'PfMaGiCpEtZIII\x00'       # 0x005A0EC4
MAGIC15F = b'PFMAGICPETZIII\x00'       # 0x005A0EB4 (file level, before the thumbnail)
LINEZ_MAGIC = 0x03BBCCAA               # 0x00599288, after each embedded LNZ text
VERSION3 = 0x0ACB0002                  # LoadInfo+0x318 written by LoadInfo::LoadInfo / SaveAPet
VERSION2 = 0x4D3                       # Petz II
V2_BLOCK = 0x81C4

BIORHYTHMS = ('b0', 'hunger', 'b2', 'b3', 'b4', 'b5', 'b6', 'neglect', 'age')


class Reader:
    def __init__(self, data, pos=0):
        self.d = bytes(data)
        self.p = pos

    def raw(self, n):
        if n < 0 or self.p + n > len(self.d):
            raise ValueError('short read: %d bytes at 0x%X (file is 0x%X)' % (n, self.p, len(self.d)))
        b = self.d[self.p:self.p + n]
        self.p += n
        return b

    def u8(self):
        return self.raw(1)[0]

    def u16(self):
        return struct.unpack('<H', self.raw(2))[0]

    def s16(self):
        return struct.unpack('<h', self.raw(2))[0]

    def i32(self):
        return struct.unpack('<i', self.raw(4))[0]

    def u32(self):
        return struct.unpack('<I', self.raw(4))[0]

    def count(self):
        """A `u32` element count.  The original reads it as int and loops `i < n`, so a
        negative count means no elements (and resizes nothing)."""
        n = self.i32()
        return n

    def until(self, delim=0):
        k = self.d.find(bytes([delim]), self.p)
        if k < 0:
            raise ValueError('no NUL terminator after 0x%X' % self.p)
        b = self.d[self.p:k]
        self.p = k
        return b

    def left(self):
        return len(self.d) - self.p


class Writer(bytearray):
    def raw(self, b):
        self.extend(b)

    def u8(self, v):
        self.extend(struct.pack('<B', v & 0xFF))

    def u16(self, v):
        self.extend(struct.pack('<H', v & 0xFFFF))

    def s16(self, v):
        self.extend(struct.pack('<h', v))

    def i32(self, v):
        self.extend(struct.pack('<i', v))

    def u32(self, v):
        self.extend(struct.pack('<I', v & 0xFFFFFFFF))


def _magic(r, want, where):
    got = r.raw(len(want))
    if got != want:
        raise ValueError('%s: magic %r != %r (the original sets failbit)' % (where, got, want))


# ----------------------------------------------------------------------------- LoadInfo
# LoadInfo (0x430 bytes in memory; LoadInfo::LoadInfo 0x005455A0):
#   +0x000 s16 session id (3000.. for adopted pets, -1 = none)   +0x002 char[0x100] name
#   +0x102 char[0x100] breed (file base name)    +0x202 char[0x104] breed file path
#   +0x306 2 pad   +0x308 s32 DLL index   +0x30C s32   +0x310 s32 ELoadType (0 cat, 1 dog)
#   +0x314 u32 flags   +0x318 u32 version   +0x31C u16 LoadInfo checksum
#   +0x31E u16 PetzInfo checksum   +0x320 GUID (16)   +0x330 char[0x100] (rebuilt at load)
LOADINFO_FMT = '<h256s256s260s2siiiIIHH'
assert struct.calcsize(LOADINFO_FMT) == 0x320
LOADINFO_KEYS = ('session_id', 'name', 'breed', 'path', 'pad306', 'dll_index', 'id_30c',
                 'load_type', 'flags', 'version', 'loadinfo_checksum', 'petzinfo_checksum')


def loadinfo_in(r):
    """LoadInfo::StreamIn 0x00545800: read 0x320; version 0x0ACB0002 -> read the GUID (+0x320).
    (Version 0x4D3 instead makes a new GUID, 0x00447870 = UuidCreate; +0x330 is then filled
    from the breed's DownloadInfo entry, 0x00537470.)"""
    li = dict(zip(LOADINFO_KEYS, struct.unpack(LOADINFO_FMT, r.raw(0x320))))
    if li['version'] == VERSION3:
        li['guid'] = r.raw(16)
    return li


def loadinfo_out(w, li):
    """LoadInfo::StreamOut 0x005457C0: write 0x320 raw; + the GUID when version 0x0ACB0002."""
    w.raw(struct.pack(LOADINFO_FMT, *[li[k] for k in LOADINFO_KEYS]))
    if li['version'] == VERSION3:
        w.raw(li['guid'])


# ----------------------------------------------------------------------------- strings
def mystring_in(r):
    """mystring::StreamIn 0x0046C8E0: u32 n, n bytes (no NUL)."""
    return r.raw(r.i32())


def mystring_out(w, s):
    """mystring::StreamOut 0x0046C950: u32 strlen, the bytes."""
    w.u32(len(s))
    w.raw(s)


def lenstr_in(r):
    """TextInfo / AncestryInfo strings: u32 n; n > 0 -> n bytes."""
    n = r.i32()
    return r.raw(n) if n > 0 else b''


def lenstr_out(w, s):
    w.u32(len(s))
    if s:
        w.raw(s)


# ----------------------------------------------------------------------------- PetzInfoPOD
# PetzInfoPOD (PetzInfoPOD::PetzInfoPOD 0x005532D0): +4 u8, +8..+0x4C s32 (+0x2C u8),
# +0x50 0x960 bytes, +0x9B0 pfvector<XBrain> (9 x 0x2C), +0x9BC u32, +0x9C0 PetSavedColorInfo.
# The stream skips +0x20 (InitNewPetSprite 0x0051B7B0 sets it to 0x65; a loaded pet keeps the
# ctor's 0).  Names from InitNewPetSprite and the readers in notes/ (PetzInfo+0x..).
POD_FIELDS = (            # (key, offset, kind)
    ('flag_04', 0x04, 'u8'),       # ctor 1; InitNewPetSprite 0; LoadAnAdoptedPet sets 0 after load
    ('f08', 0x08, 'i32'),          # InitNewPetSprite: a call result
    ('f0c', 0x0C, 'i32'),          # 10
    ('f10', 0x10, 'i32'),          # 10
    ('f14', 0x14, 'i32'),          # 1; HandleDisciplined: biorhythm 7 += it
    ('f18', 0x18, 'i32'),          # 10; GotPlayedWith: b7.Decrement(it)
    ('neglect_limit', 0x1C, 'i32'),  # rand2 result; neglect when b7 >= it
    ('f24', 0x24, 'i32'),          # 0x65
    ('runaway_limit', 0x28, 'i32'),  # rand2(.., 0x50) result; GetIsRunaway: b7 >= it
    ('flag_2c', 0x2C, 'u8'),
    ('time_30', 0x30, 'i32'),      # time_t: GotPlayedWith "last played"
    ('time_34', 0x34, 'i32'),      # time_t
    ('time_38', 0x38, 'i32'),      # time_t (eating: = time(NULL))
    ('time_3c', 0x3C, 'i32'),      # time_t
    ('time_40', 0x40, 'i32'),      # time_t (discipline)
    ('time_44', 0x44, 'i32'),      # time_t (neglect / play)
    ('time_saved', 0x48, 'i32'),   # time_t: SavePetzInfo 0x0051C7D0 sets it; LoadAPet time sync
    ('f4c', 0x4C, 'i32'),
)


def saved_color_in(r):
    """PetSavedColorInfo::StreamIn 0x0042D180 (0xA44 bytes in memory): u8 +0, u8 +1, u32 +4,
    then three counted arrays (counts as read, not bounded: +8 bytes[0x200], +0x208 u32[0xF],
    +0x244 u32[0x200])."""
    d = {'b0': r.u8(), 'b1': r.u8(), 'u4': r.u32()}
    n = r.count()
    d['bytes_008'] = r.raw(max(n, 0))
    n = r.count()
    d['words_208'] = [r.u32() for _ in range(max(n, 0))]
    n = r.count()
    d['words_244'] = [r.u32() for _ in range(max(n, 0))]
    return d


def saved_color_out(w, d):
    """PetSavedColorInfo::StreamOut 0x0042D260: the original always writes the counts
    0x200 / 0xF / 0x200 (the full arrays); this writes len() of each list."""
    w.u8(d['b0'])
    w.u8(d['b1'])
    w.u32(d['u4'])
    w.u32(len(d['bytes_008']))
    w.raw(d['bytes_008'])
    w.u32(len(d['words_208']))
    for v in d['words_208']:
        w.u32(v)
    w.u32(len(d['words_244']))
    for v in d['words_244']:
        w.u32(v)


def pod_in(r):
    """PetzInfoPOD::StreamIn 0x00557B40.  The leading 17-byte magic is read and NOT checked."""
    d = {'magic': r.raw(17)}
    for key, _off, kind in POD_FIELDS:
        d[key] = r.u8() if kind == 'u8' else r.i32()
    d['block_50'] = r.raw(0x960)
    # 9 x XBrain::StreamIn 0x00431330 (vslot 0x3C): +4 the value
    d['biorhythms'] = [r.i32() for _ in range(9)]
    d['u9bc'] = r.u32()               # SaveAnAdoptedPet: QueryPerformanceCounter low part if 0
    d['colors'] = saved_color_in(r)   # +0x9C0, XBallz::SaveChangedColors 0x0042CE70 fills it
    return d


def pod_out(w, d):
    """PetzInfoPOD::StreamOut 0x00557A20."""
    w.raw(d.get('magic', MAGIC17))
    for key, _off, kind in POD_FIELDS:
        (w.u8 if kind == 'u8' else w.i32)(d[key])
    w.raw(d['block_50'])
    for v in d['biorhythms']:         # XBrain::StreamOut 0x00431310 (vslot 0x38)
        w.i32(v)
    w.u32(d['u9bc'])
    saved_color_out(w, d['colors'])


# ----------------------------------------------------------------------------- LnzInfo / Linez
def linez_cache_in(r):
    """Linez::StreamInCache(istream&) 0x00449EB0: get(strstreambuf, '\\0') (the LNZ text the
    original's Linez::StreamOut 0x0044A100 generated), get() the NUL, read u32 == 0x03BBCCAA."""
    text = r.until(0)
    r.raw(1)
    magic = r.u32()
    if magic != LINEZ_MAGIC:
        raise ValueError('Linez cache magic 0x%08X != 0x%08X' % (magic, LINEZ_MAGIC))
    return text


def linez_cache_out(w, text):
    """Linez::StreamOutCache 0x0044A050: the cached text (or Linez::StreamOut into a fresh
    cache, or nothing when XSpeciesInfo::IsValid 0x004662E0 fails), put('\\0'), the magic."""
    w.raw(text)
    w.u8(0)
    w.u32(LINEZ_MAGIC)


def lnzinfo_in(r):
    """LnzInfo::StreamIn 0x00543780.  LnzInfo (0x5A764 bytes; ctor 0x00543560): +0 the working
    Linez (not saved), +0x1E274 / +0x3C4E8 two more Linez, +0x5A75C u32, +0x5A760 -> 0xD14-byte
    block: pfarray<ClothingSpec,17> (17 x 0xC4 = 0xD04 raw bytes) + pfvector of 8-byte
    {s16, mystring} at +0xD08 (count +0xD0C)."""
    d = {'linez_1e274': linez_cache_in(r), 'linez_3c4e8': linez_cache_in(r),
         'u5a75c': r.u32(), 'clothing_specs': r.raw(0xD04)}
    d['clothing_list'] = [(r.s16(), mystring_in(r)) for _ in range(max(r.count(), 0))]
    return d


def lnzinfo_out(w, d):
    """LnzInfo::StreamOut 0x005439C0 (first Clothing::SaveClothingSpec 0x00405780 refreshes the
    ClothingSpec array from the worn clothes when the species is valid and +0x3218 is set)."""
    linez_cache_out(w, d['linez_1e274'])
    linez_cache_out(w, d['linez_3c4e8'])
    w.u32(d['u5a75c'])
    w.raw(d['clothing_specs'])
    w.u32(len(d['clothing_list']))
    for k, s in d['clothing_list']:
        w.s16(k)
        mystring_out(w, s)


# ----------------------------------------------------------------------------- vet history
def vetinfo_in(r):
    """VeterinaryInfo::StreamIn 0x0056ADD0 (0x20 bytes: +0 tag, +4 s32 the most it
    keeps (0x1E), +8 vector of XTimestamp times, +0x14 IntVector values)."""
    d = {'tag': r.raw(4), 'u4': r.i32()}
    d['times'] = [r.i32() for _ in range(max(r.count(), 0))]
    d['values'] = [r.i32() for _ in range(max(r.count(), 0))]
    return d


def vetinfo_out(w, d):
    """VeterinaryInfo::StreamOut 0x0056AD40."""
    w.raw(d['tag'])
    w.i32(d['u4'])
    w.u32(len(d['times']))
    for v in d['times']:
        w.i32(v)
    w.u32(len(d['values']))
    for v in d['values']:
        w.i32(v)


def biorhythm_info_in(r):
    """BiorhythmInfo::StreamIn 0x0056A5C0 layout (0x28 bytes: +0 time_t, +4 9 x s32), as
    VeterinaryHistory reads it inline: the 9 values first, then the time."""
    vals = list(struct.unpack('<9i', r.raw(0x24)))
    return {'values': vals, 'time': r.i32()}


def biorhythm_info_out(w, d):
    """BiorhythmInfo::StreamOut 0x0056A590 layout (VeterinaryHistory writes it inline)."""
    w.raw(struct.pack('<9i', *d['values']))
    w.i32(d['time'])


def vethistory_in(r):
    """VeterinaryHistory::StreamIn 0x0056AF80: u32 n, n VeterinaryInfo; u32 m, m biorhythm
    snapshots (VeterinaryHistory::RecordBiorhythms)."""
    d = {'records': [vetinfo_in(r) for _ in range(max(r.count(), 0))]}
    d['biorhythms'] = [biorhythm_info_in(r) for _ in range(max(r.count(), 0))]
    return d


def vethistory_out(w, d):
    """VeterinaryHistory::StreamOut 0x0056AEF0."""
    w.u32(len(d['records']))
    for v in d['records']:
        vetinfo_out(w, v)
    w.u32(len(d['biorhythms']))
    for b in d['biorhythms']:
        biorhythm_info_out(w, b)


# ----------------------------------------------------------------------------- genome
def allele_in(r):
    """Allele::StreamIn 0x0053A0D0: +4 value, +8 spread (one 8-byte read), +0x12 bool kind,
    +0xC weight, +0x10 byte, +0x11 byte."""
    value, spread = struct.unpack('<ii', r.raw(8))
    kind = r.u8()
    weight = r.i32()
    return {'value': value, 'spread': spread, 'bool': kind, 'weight': weight,
            'b10': r.u8(), 'b11': r.u8()}


def allele_out(w, a):
    """Allele::StreamOut 0x0053A080 (vslot 8)."""
    w.i32(a['value'])
    w.i32(a['spread'])
    w.u8(a['bool'])
    w.i32(a['weight'])
    w.u8(a['b10'])
    w.u8(a['b11'])


def datavalue_in(r):
    """DataValue::StreamIn 0x0053A530: the Allele fields, +0x14 offset, +0x18 rate (+0x1C, the
    update time, is not saved)."""
    d = allele_in(r)
    d['offset'] = r.i32()
    d['rate'] = r.i32()
    return d


def datavalue_out(w, d):
    """DataValue::StreamOut 0x0053A4D0: DataValue::Update 0x0053A290 first (moves a nonzero
    offset toward 0 by elapsed time; the caller of this writer passes the updated value)."""
    allele_out(w, d)
    w.i32(d['offset'])
    w.i32(d['rate'])


def chromosome_in(r):
    """Chromosome::StreamIn 0x00539AB0: u32 n, n Alleles (0x14-byte elements, vslot 0xC)."""
    return [allele_in(r) for _ in range(max(r.count(), 0))]


def chromosome_out(w, c):
    """Chromosome::StreamOut 0x00539A60: u32 n, n x Allele::StreamOut."""
    w.u32(len(c))
    for a in c:
        allele_out(w, a)


def genome_in(r):
    """Genome::StreamIn 0x00538FD0: set A (+0: SpriteChromosome 41, Chromosome(22),
    Chromosome(25)), then set B (+0xC: Sprite-, Behavior-, LooksChromosome), each count + alleles."""
    return {'a': [chromosome_in(r) for _ in range(3)], 'b': [chromosome_in(r) for _ in range(3)]}


def genome_out(w, g):
    """Genome::StreamOut 0x00539310 (writes each chromosome inline, = Chromosome::StreamOut)."""
    for c in g['a'] + g['b']:
        chromosome_out(w, c)


def descriptor_in(r):
    """BehaviorDescriptor::StreamIn 0x004D1130: u32 n, n DataValues (0x20-byte elements).
    Sprite descriptor (41 entries, ctor 0x004CFBB0) and goal descriptor (22, 0x004D01B0).
    The original reads each into a temporary and assigns it with DataValue::operator=
    0x0053A3E0, which copies the spread (+8) only when the bool (+0x12) is 0: see
    as_loaded()."""
    return [datavalue_in(r) for _ in range(max(r.count(), 0))]


def descriptor_out(w, d):
    """BehaviorDescriptor::StreamOut 0x004D10E0."""
    w.u32(len(d))
    for v in d:
        datavalue_out(w, v)


# ----------------------------------------------------------------------------- AssociationMatrix
def intvector_in(r):
    """AssociationKey::StreamIn 0x004D1300: u32 n, n s32 (value indices)."""
    return [r.i32() for _ in range(max(r.count(), 0))]


def intvector_out(w, v):
    """AssociationKey::StreamOut 0x004D12B0."""
    w.u32(len(v))
    for x in v:
        w.i32(x)


def assoc_matrix_in(r):
    """AssociationMatrix::StreamIn 0x004D1870 (object 0x48 bytes, ctor 0x004CE250):
    sprite keys (+0xC/+0x10, 0x24 each = SpriteKey 0x004D1420: indices, GUID, u16 class),
    goal keys (+0x18/+0x1C, 0x14 each = GoalKey 0x004D1530: indices, u16 goal word),
    values (+0x24/+0x28 s32), timestamps (+0x30/+0x34 s32), affinities (+0x3C/+0x40, 0x24 each =
    One2OneDescriptor 0x004D1C00: GUID, two AffinityDescriptors 0x004D1B80 (s32, s32), u8)."""
    d = {'sprite_keys': [], 'goal_keys': []}
    for _ in range(max(r.count(), 0)):
        idx = intvector_in(r)
        d['sprite_keys'].append({'indices': idx, 'guid': r.raw(16), 'class': r.u16()})
    for _ in range(max(r.count(), 0)):
        idx = intvector_in(r)
        d['goal_keys'].append({'indices': idx, 'goal': r.u16()})
    d['values'] = [r.i32() for _ in range(max(r.count(), 0))]
    d['timestamps'] = [r.i32() for _ in range(max(r.count(), 0))]
    d['affinities'] = []
    for _ in range(max(r.count(), 0)):
        g = r.raw(16)
        d['affinities'].append({'guid': g, 'a': [r.i32(), r.i32()], 'b': [r.i32(), r.i32()],
                                'flag': r.u8()})
    return d


def assoc_matrix_out(w, d):
    """AssociationMatrix::StreamOut 0x004D1660 (keys written inline; = SpriteKey::StreamOut
    0x004D13C0 / GoalKey::StreamOut 0x004D14D0 / SpriteIdentifier::StreamOut 0x004D1600 /
    One2OneDescriptor::StreamOut 0x004D1BB0 / AffinityDescriptor::StreamOut 0x004D1B50)."""
    w.u32(len(d['sprite_keys']))
    for k in d['sprite_keys']:
        intvector_out(w, k['indices'])
        w.raw(k['guid'])
        w.u16(k['class'])
    w.u32(len(d['goal_keys']))
    for k in d['goal_keys']:
        intvector_out(w, k['indices'])
        w.u16(k['goal'])
    for key in ('values', 'timestamps'):
        w.u32(len(d[key]))
        for v in d[key]:
            w.i32(v)
    w.u32(len(d['affinities']))
    for a in d['affinities']:
        w.raw(a['guid'])
        for v in a['a'] + a['b']:
            w.i32(v)
        w.u8(a['flag'])


# ----------------------------------------------------------------------------- ancestry, text
def ancestry_in(r):
    """AncestryInfo::StreamIn 0x0056B870 (0x34 bytes, ctor 0x0056B160): GUID (+0x1C), name
    (+8), breed (+0xC), adopter (+0x10), s32 +0x18, s32 +0x14, s32 +0x2C, flag byte (bit 0 ->
    +0x30, bit 1 -> +0x31), u8 has-parent-0 [+0 AncestryInfo], u8 has-parent-1 [+4]."""
    d = {'guid': r.raw(16), 'name': lenstr_in(r), 'breed': lenstr_in(r), 'adopter': lenstr_in(r),
         'i18': r.i32(), 'i14': r.i32(), 'i2c': r.i32(), 'flags': r.u8()}
    d['parent0'] = ancestry_in(r) if r.u8() else None
    d['parent1'] = ancestry_in(r) if r.u8() else None
    return d


def ancestry_out(w, d):
    """AncestryInfo::StreamOut 0x0056B700 (recursive).  The flag byte is rebuilt from the two
    bools, so only bits 0/1 survive."""
    w.raw(d['guid'])
    for k in ('name', 'breed', 'adopter'):
        lenstr_out(w, d[k])
    w.i32(d['i18'])
    w.i32(d['i14'])
    w.i32(d['i2c'])
    w.u8(d['flags'] & 3)
    for k in ('parent0', 'parent1'):
        w.u8(1 if d[k] is not None else 0)
        if d[k] is not None:
            ancestry_out(w, d[k])


def textinfo_in(r):
    """TextInfo::StreamIn 0x00532B90 (vslot 8; 0xC bytes, ctor 0x00532930): u32 n (+8), n bytes."""
    return lenstr_in(r)


def textinfo_out(w, s):
    """TextInfo::StreamOut 0x00532B60 (vslot 4)."""
    lenstr_out(w, s)


def commentinfo_in(r):
    """CommentInfo::StreamIn 0x00532ED0 (0x10 bytes, ctor 0x00532BE0): the TextInfo part, then
    s32 +0xC."""
    return {'text': lenstr_in(r), 'i0c': r.i32()}


def commentinfo_out(w, d):
    """CommentInfo::StreamOut 0x00532E90."""
    lenstr_out(w, d['text'])
    w.i32(d['i0c'])


# ----------------------------------------------------------------------------- PetzInfo
REC24 = struct.Struct('<16sii')       # the three 24-byte record vectors (+0x5BBCC/D8/E4)


def petzinfo_in(r):
    """PetzInfo::StreamIn 0x00557090 (PetzInfo 0x5BC08 bytes, ctor 0x00553800).  The three
    17-byte and the 15-byte magics are checked (mismatch = failbit, the load fails)."""
    p = {'pod': pod_in(r), 'thumb_ptr': r.u32()}      # +0x1404 XDib* (read into a local)
    _magic(r, MAGIC17, 'PetzInfo+0x1404')
    p['lnz'] = lnzinfo_in(r)                          # +0x1414
    _magic(r, MAGIC17, 'after LnzInfo')
    p['female'] = r.u8()                              # +0x5BBA0 female (InitNewPetSprite pc(breed %); ImportConfirm 7; Mate: the 1 one conceives)
    p['neutered'] = r.u8()                            # +0x5BBA1 (DoSpayPetDialog sets 1)
    p['dependent'] = r.u8()                           # +0x5BBA2 GetIsDependent
    pregnant = r.u8()                                 # +0x5BB8C != NULL
    p['vet'] = vethistory_in(r)                       # *+0x5BB78
    p['genome'] = genome_in(r)                        # *+0x5BB88
    p['pregnancy'] = None
    if pregnant:
        p['pregnancy'] = {
            'genome': genome_in(r),                   # *+0x5BB8C the offspring's zygote (Mate)
            'lnz': lnzinfo_in(r),                     # *+0x5BB9C
            'ancestry': ancestry_in(r),               # *+0x5BB90
            'conceived': r.i32(),                     # +0x5BB94 time_t (LoadAPet shifts it)
            'offspring_female': r.u8()}                 # +0x5BB98
    _magic(r, MAGIC17, 'before the descriptors')
    p['sprite_attitudes'] = descriptor_in(r)          # *+0x5BB80 SpriteDescriptor
    p['goal_attitudes'] = descriptor_in(r)            # *+0x5BB84 GoalDescriptor
    p['associations'] = assoc_matrix_in(r)            # *+0x5BB7C
    _magic(r, MAGIC15A, 'after the AssociationMatrix')
    p['i5bbf0'] = r.i32()                             # +0x5BBF0
    p['ancestry'] = ancestry_in(r)                    # *+0x5BBA4 (IsAdopted: its +0 != 0)
    p['text'] = textinfo_in(r)                        # *+0x5BBA8 TextInfo
    p['comment'] = commentinfo_in(r)                  # *+0x5BBAC CommentInfo
    p['comments'] = [commentinfo_in(r) for _ in range(max(r.count(), 0))]   # +0x5BBB0/+0x5BBB4
    p['dependent_pet'] = petzinfo_in(r) if r.u8() else None   # *+0x5BC00 (a whole PetzInfo)
    p['i5bbbc'] = r.i32()                             # +0x5BBBC
    p['time_5bbc0'] = r.i32()                         # +0x5BBC0 courtship time_t
    p['time_5bbc4'] = r.i32()                         # +0x5BBC4 courtship time_t
    p['b5bbc8'] = r.u8()                              # +0x5BBC8
    for key in ('records_5bbcc', 'records_5bbd8', 'records_5bbe4'):
        p[key] = [REC24.unpack(r.raw(24)) for _ in range(max(r.count(), 0))]
    return p


def petzinfo_out(w, p):
    """PetzInfo::StreamOut 0x00556DA0.  The original skips the SpriteDescriptor /
    GoalDescriptor / AssociationMatrix / AncestryInfo / TextInfo / CommentInfo when their
    pointer is NULL, but StreamIn always reads them: every saved pet has all of them."""
    pod_out(w, p['pod'])
    w.u32(p['thumb_ptr'])
    w.raw(MAGIC17)
    lnzinfo_out(w, p['lnz'])
    w.raw(MAGIC17)
    w.u8(p['female'])
    w.u8(p['neutered'])
    w.u8(p['dependent'])
    w.u8(1 if p['pregnancy'] is not None else 0)
    vethistory_out(w, p['vet'])
    genome_out(w, p['genome'])
    if p['pregnancy'] is not None:
        q = p['pregnancy']
        genome_out(w, q['genome'])
        lnzinfo_out(w, q['lnz'])
        ancestry_out(w, q['ancestry'])
        w.i32(q['conceived'])
        w.u8(q['offspring_female'])
    w.raw(MAGIC17)
    descriptor_out(w, p['sprite_attitudes'])
    descriptor_out(w, p['goal_attitudes'])
    assoc_matrix_out(w, p['associations'])
    w.raw(MAGIC15A)
    w.i32(p['i5bbf0'])
    ancestry_out(w, p['ancestry'])
    textinfo_out(w, p['text'])
    commentinfo_out(w, p['comment'])
    w.u32(len(p['comments']))
    for c in p['comments']:
        commentinfo_out(w, c)
    w.u8(1 if p['dependent_pet'] is not None else 0)
    if p['dependent_pet'] is not None:
        petzinfo_out(w, p['dependent_pet'])
    w.i32(p['i5bbbc'])
    w.i32(p['time_5bbc0'])
    w.i32(p['time_5bbc4'])
    w.u8(p['b5bbc8'])
    for key in ('records_5bbcc', 'records_5bbd8', 'records_5bbe4'):
        w.u32(len(p[key]))
        for rec in p[key]:
            w.raw(REC24.pack(*rec))


def as_loaded(p):
    """The PetzInfo dict the original holds after PetzInfo::StreamIn of `p` (what its next
    StreamOut writes), for the losses that do not depend on the clock:
    - descriptor DataValues with bool (+0x12) set keep the fresh element's spread, 0
      (DataValue::operator= 0x0053A3E0 skips +8; DataValue::DataValue 0x0053A130 zeroes it);
    - AncestryInfo flag byte: only bits 0 and 1 survive (two bools, +0x30 / +0x31).
    Not modelled: DataValue::Update 0x0053A290 decaying a nonzero offset (+0x14) by
    timeGetTime in operator= and StreamOut; LoadAPet's time shifts (VeterinaryHistory::SynchTime
    0x0056ACB0, +0x5BB94) when the file is older than a day are tools/petmodule.py synch_time."""
    q = json.loads(json.dumps(p, default=_raw_default), object_hook=_raw_hook)
    _as_loaded(q)
    return q


def _raw_default(o):
    if isinstance(o, (bytes, bytearray)):
        return {'__b': bytes(o).hex()}
    raise TypeError(o)


def _raw_hook(d):
    return bytes.fromhex(d['__b']) if set(d) == {'__b'} else d


def _anc_loaded(a):
    if a is None:
        return
    a['flags'] &= 3
    _anc_loaded(a['parent0'])
    _anc_loaded(a['parent1'])


def _as_loaded(p):
    for key in ('sprite_attitudes', 'goal_attitudes'):
        for d in p[key]:
            if d['bool']:
                d['spread'] = 0
    _anc_loaded(p['ancestry'])
    for key in ('records_5bbcc', 'records_5bbd8', 'records_5bbe4'):
        p[key] = [tuple(x) for x in p[key]]
    p['lnz']['clothing_list'] = [tuple(x) for x in p['lnz']['clothing_list']]
    if p['pregnancy'] is not None:
        _anc_loaded(p['pregnancy']['ancestry'])
        p['pregnancy']['lnz']['clothing_list'] = [tuple(x) for x in p['pregnancy']['lnz']['clothing_list']]
    if p['dependent_pet'] is not None:
        _as_loaded(p['dependent_pet'])


# ----------------------------------------------------------------------------- file level
def xdib_in(r):
    """XDib::Load 0x00435140: u32 size, size bytes (a packed DIB: BITMAPINFOHEADER, palette,
    bits; remapped to the game palette by BitmapFromDibWithRemap 0x00411DC0)."""
    return r.raw(r.i32())


def xdib_out(w, dib):
    """XDib::Write 0x00435270: u32 GlobalSize(hDib), the block (no DIB: nothing, and SaveAPet
    fails)."""
    w.u32(len(dib))
    w.raw(dib)


def read_pet(data):
    """PetzInfo::LoadAPet 0x00553D90 order: LoadInfo, PetzInfo (V3) or the V2 block, the
    15-byte magic (read, not checked, V3 only), thumbnail(s).  Unparsed trailing bytes are kept."""
    r = Reader(data)
    pet = {'loadinfo': loadinfo_in(r)}
    if pet['loadinfo']['version'] == VERSION2:
        pet['v2_block'] = r.raw(V2_BLOCK)
        pet['petzinfo'] = None
        pet['magic'] = None
    else:
        pet['petzinfo'] = petzinfo_in(r)
        pet['magic'] = r.raw(15)
    pet['thumbs'] = []
    n = 2 if pet['petzinfo'] is not None and pet['petzinfo']['dependent_pet'] is not None else 1
    for _ in range(n):
        if r.left() >= 4:
            pet['thumbs'].append(xdib_in(r))
    pet['trailing'] = r.raw(r.left())
    return pet


def read_loadinfo(data):
    """The LoadInfo alone (LoadAPet's header-only mode, CheckForValidV3Pet 0x00555FB0)."""
    return loadinfo_in(Reader(data))


def write_pet(pet):
    """PetzInfo::SaveAPet 0x00554520 file order (checksums / version as stored: see seal())."""
    w = Writer()
    loadinfo_out(w, pet['loadinfo'])
    if pet['petzinfo'] is None:
        w.raw(pet['v2_block'])
    else:
        petzinfo_out(w, pet['petzinfo'])
        w.raw(pet['magic'] if pet.get('magic') is not None else MAGIC15F)
    for t in pet['thumbs']:
        xdib_out(w, t)
    w.raw(pet.get('trailing', b''))
    return bytes(w)


def checksum(b):
    """PetzInfo::CheckSum 0x00553C70 / the chksum_ostream sum: u16 sum of the bytes."""
    return sum(b) & 0xFFFF


def petzinfo_checksum(p):
    w = Writer()
    petzinfo_out(w, p)
    return checksum(w)


def loadinfo_checksum(li):
    w = Writer()
    loadinfo_out(w, dict(li, loadinfo_checksum=0))
    return checksum(w)


def check_checksums(pet):
    """As LoadAPet: LoadInfo sum (with +0x31C zeroed) == +0x31C, PetzInfo sum == +0x31E."""
    li = pet['loadinfo']
    ok_li = loadinfo_checksum(li) == li['loadinfo_checksum']
    ok_pi = pet['petzinfo'] is None or petzinfo_checksum(pet['petzinfo']) == li['petzinfo_checksum']
    return ok_li, ok_pi


def seal(pet):
    """What SaveAPet does to its LoadInfo copy before writing: version 0x0ACB0002, +0x31E =
    PetzInfo sum, +0x31C = 0 then the LoadInfo sum.  (It also writes PetzInfo+0x1404 as 0.)"""
    li = pet['loadinfo']
    li['version'] = VERSION3
    li.setdefault('guid', b'\0' * 16)
    pet['petzinfo']['thumb_ptr'] = 0
    li['petzinfo_checksum'] = petzinfo_checksum(pet['petzinfo'])
    li['loadinfo_checksum'] = 0
    li['loadinfo_checksum'] = loadinfo_checksum(li)
    return pet


def dib_to_bmp(dib):
    """A packed DIB -> .bmp file bytes (BITMAPFILEHEADER prepended)."""
    bi_size, _w, _h, _planes, bpp = struct.unpack_from('<IiiHH', dib, 0)
    clr_used = struct.unpack_from('<I', dib, 32)[0] if bi_size >= 36 else 0
    ncol = clr_used or (1 << bpp if bpp <= 8 else 0)
    off = 14 + bi_size + 4 * ncol
    return b'BM' + struct.pack('<IHHI', 14 + len(dib), 0, 0, off) + dib


# ----------------------------------------------------------------------------- dump
CSTR_KEYS = {'name', 'breed', 'path', 'adopter', 'text'}


def _cstr(b):
    k = b.find(b'\0')
    return (b if k < 0 else b[:k]).decode('latin-1')


def to_jsonable(x, key=None, full=False):
    if isinstance(x, dict):
        return {k: to_jsonable(v, k, full) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [to_jsonable(v, key, full) for v in x]
    if isinstance(x, (bytes, bytearray)):
        b = bytes(x)
        if key in CSTR_KEYS or key == 'tag' or key in ('linez_1e274', 'linez_3c4e8'):
            s = _cstr(b)
            if key and key.startswith('linez') and not full:
                return '<LNZ text, %d bytes, %d lines>' % (len(b), s.count('\n'))
            return s
        if len(b) <= 32 or full:
            return b.hex()
        nz = sum(1 for c in b if c)
        return '<%d bytes, %d nonzero, sha1 %s>' % (len(b), nz, hashlib.sha1(b).hexdigest()[:12])
    return x


def describe(pet, full=False):
    li = pet['loadinfo']
    out = {'loadinfo': to_jsonable(li, None, full)}
    if pet['petzinfo'] is not None:
        out['loadinfo']['version'] = '0x%08X' % li['version']
        ok_li, ok_pi = check_checksums(pet)
        out['checksums_ok'] = {'loadinfo': ok_li, 'petzinfo': ok_pi}
        pi = to_jsonable(pet['petzinfo'], None, full)
        pi['pod']['biorhythms'] = dict(zip(BIORHYTHMS, pet['petzinfo']['pod']['biorhythms']))
        out['petzinfo'] = pi
    else:
        out['v2_block'] = to_jsonable(pet['v2_block'], None, full)
    out['thumbs'] = []
    for t in pet['thumbs']:
        if len(t) >= 16:
            _s, wdt, hgt, _p, bpp = struct.unpack_from('<IiiHH', t, 0)
            out['thumbs'].append({'bytes': len(t), 'width': wdt, 'height': hgt, 'bpp': bpp})
        else:
            out['thumbs'].append({'bytes': len(t)})
    out['trailing'] = len(pet.get('trailing', b''))
    return out


# ----------------------------------------------------------------------------- random pets (tests)
def _rnd_bytes(rng, n):
    return bytes(rng.getrandbits(8) for _ in range(n))


def _rnd_allele(rng, dv=False):
    a = {'value': rng.randint(-1, 100), 'spread': rng.randint(0, 50), 'bool': rng.randint(0, 1),
         'weight': rng.randint(0, 100), 'b10': rng.randint(0, 2), 'b11': rng.randint(0, 1)}
    if dv:
        a['offset'] = 0                  # nonzero offsets move in DataValue::Update (time based)
        a['rate'] = rng.randint(0, 120)
    return a


def _rnd_ancestry(rng, depth):
    s = lambda: _rnd_bytes(rng, rng.randint(0, 12)).replace(b'\0', b'x')   # noqa: E731
    return {'guid': _rnd_bytes(rng, 16), 'name': s(), 'breed': s(), 'adopter': s(),
            'i18': rng.randint(-5, 9999), 'i14': rng.randint(-5, 9999), 'i2c': rng.randint(0, 9),
            'flags': rng.randint(0, 3),
            'parent0': _rnd_ancestry(rng, depth - 1) if depth and rng.random() < .6 else None,
            'parent1': _rnd_ancestry(rng, depth - 1) if depth and rng.random() < .6 else None}


def _rnd_lnz(rng):
    t = lambda: b''.join(b'[Sec %d]\n%d %d\n' % (i, rng.randint(0, 99), rng.randint(0, 99))  # noqa: E731
                         for i in range(rng.randint(0, 5)))
    return {'linez_1e274': t(), 'linez_3c4e8': t(), 'u5a75c': rng.getrandbits(32),
            'clothing_specs': _rnd_bytes(rng, 0xD04),
            'clothing_list': [(rng.randint(-1, 300), _rnd_bytes(rng, rng.randint(0, 9)))
                              for _ in range(rng.randint(0, 3))]}


def _rnd_genome(rng):
    return {k: [[_rnd_allele(rng) for _ in range(n)] for n in (41, 22, 25)] for k in ('a', 'b')}


def random_petzinfo(rng, depth=1):
    """A random but well-formed PetzInfo dict (counts consistent with the original's types:
    41/22/25 alleles, 41/22 descriptor entries, 9 biorhythms)."""
    n32 = lambda: rng.randint(-2 ** 31, 2 ** 31 - 1)   # noqa: E731
    pod = {'magic': MAGIC17}
    for key, _o, kind in POD_FIELDS:
        pod[key] = rng.randint(0, 1) if kind == 'u8' else n32()
    pod.update({'block_50': _rnd_bytes(rng, 0x960), 'biorhythms': [rng.randint(0, 100) for _ in range(9)],
                'u9bc': rng.getrandbits(32),
                'colors': {'b0': rng.randint(0, 255), 'b1': rng.randint(0, 255), 'u4': rng.getrandbits(32),
                           'bytes_008': _rnd_bytes(rng, 0x200),
                           'words_208': [rng.getrandbits(32) for _ in range(0xF)],
                           'words_244': [rng.getrandbits(32) for _ in range(0x200)]}})
    p = {'pod': pod, 'thumb_ptr': 0, 'lnz': _rnd_lnz(rng), 'female': rng.randint(0, 1),
         'neutered': rng.randint(0, 1), 'dependent': rng.randint(0, 1),
         'vet': {'records': [{'tag': rng.choice([b'DISC', b'PLAY', b'CATN', b'FEED']),
                              'u4': rng.randint(0, 99),
                              'values': [n32() for _ in range(rng.randint(0, 4))],
                              'times': [n32() for _ in range(rng.randint(0, 4))]}
                             for _ in range(rng.randint(0, 4))],
                 'biorhythms': [{'values': [rng.randint(0, 100) for _ in range(9)], 'time': n32()}
                                for _ in range(rng.randint(0, 3))]},
         'genome': _rnd_genome(rng), 'pregnancy': None}
    if rng.random() < .5:
        p['pregnancy'] = {'genome': _rnd_genome(rng), 'lnz': _rnd_lnz(rng),
                          'ancestry': _rnd_ancestry(rng, 1), 'conceived': n32(),
                          'offspring_female': rng.randint(0, 1)}
    p['sprite_attitudes'] = [_rnd_allele(rng, True) for _ in range(41)]
    p['goal_attitudes'] = [_rnd_allele(rng, True) for _ in range(22)]
    nv = rng.randint(0, 6)
    p['associations'] = {
        'sprite_keys': [{'indices': [rng.randint(0, max(nv - 1, 0)) for _ in range(rng.randint(0, 3))],
                         'guid': _rnd_bytes(rng, 16), 'class': rng.getrandbits(16)}
                        for _ in range(rng.randint(0, 3))],
        'goal_keys': [{'indices': [rng.randint(0, max(nv - 1, 0)) for _ in range(rng.randint(0, 3))],
                       'goal': rng.getrandbits(16)} for _ in range(rng.randint(0, 3))],
        'values': [rng.randint(-100, 100) for _ in range(nv)],
        'timestamps': [n32() for _ in range(nv)],
        'affinities': [{'guid': _rnd_bytes(rng, 16), 'a': [n32(), n32()], 'b': [n32(), n32()],
                        'flag': rng.randint(0, 1)} for _ in range(rng.randint(0, 2))]}
    p.update({'i5bbf0': n32(), 'ancestry': _rnd_ancestry(rng, 2),
              'text': _rnd_bytes(rng, rng.randint(0, 20)).replace(b'\0', b'x'),
              'comment': {'text': _rnd_bytes(rng, rng.randint(0, 20)), 'i0c': n32()},
              'comments': [{'text': _rnd_bytes(rng, rng.randint(1, 9)), 'i0c': n32()}
                           for _ in range(rng.randint(0, 3))],
              'dependent_pet': random_petzinfo(rng, depth - 1) if depth > 0 and rng.random() < .3 else None,
              'i5bbbc': n32(), 'time_5bbc0': n32(), 'time_5bbc4': n32(), 'b5bbc8': rng.randint(0, 1)})
    for key in ('records_5bbcc', 'records_5bbd8', 'records_5bbe4'):
        p[key] = [(_rnd_bytes(rng, 16), n32(), n32()) for _ in range(rng.randint(0, 3))]
    return p


def random_pet(rng):
    name = b'Rnd%d' % rng.randint(0, 999)
    pad = lambda s, n: s + b'\0' + _rnd_bytes(rng, n - len(s) - 1)   # noqa: E731  (stale bytes)
    li = {'session_id': rng.randint(3000, 3999), 'name': pad(name, 256), 'breed': pad(b'Calico', 256),
          'path': pad(b'\\Resource\\Catz\\Calico.cat', 260), 'pad306': _rnd_bytes(rng, 2),
          'dll_index': rng.randint(-1, 9), 'id_30c': rng.randint(-1, 9), 'load_type': rng.randint(0, 1),
          'flags': rng.getrandbits(32), 'version': VERSION3, 'loadinfo_checksum': 0,
          'petzinfo_checksum': 0, 'guid': _rnd_bytes(rng, 16)}
    pi = random_petzinfo(rng)
    thumbs = [struct.pack('<IiiHHIIiiII', 40, 4, 4, 1, 8, 0, 16, 0, 0, 0, 0) + _rnd_bytes(rng, 1024 + 16)]
    if pi['dependent_pet'] is not None:
        thumbs.append(thumbs[0])
    return seal({'loadinfo': li, 'petzinfo': pi, 'magic': MAGIC15F, 'thumbs': thumbs, 'trailing': b''})


def selftest(n=50, seed=1):
    rng = random.Random(seed)
    for i in range(n):
        pet = random_pet(rng)
        b = write_pet(pet)
        back = read_pet(b)
        if back != pet:
            raise AssertionError('pet %d: read(write(x)) != x' % i)
        if write_pet(back) != b:
            raise AssertionError('pet %d: write(read(b)) != b' % i)
        if check_checksums(back) != (True, True):
            raise AssertionError('pet %d: checksums' % i)
    print('selftest: %d random pets round-trip (read/write/checksums) OK' % n)


FIXTURES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        'fixtures', 'petfile', 'cases.json')


def _jsonable(x):
    return json.loads(json.dumps(x, default=_raw_default))


def fixtures(out=FIXTURES, n=12, seed=7):
    """tests/petfile.test.mjs's cases: random pets (random_pet), a Petz II file (the raw V2 block)
    and new pets mapped live -> PetzInfo by tools/petinit.py (`mapping`: faithful/petinit.js must map
    them back and forth to the same bytes).  Each: the file as hex, read_pet's dict (bytes as
    {"__b": hex}), the checksums, as_loaded(petzinfo)."""
    import petinit
    rng = random.Random(seed)
    pets = [('random %d' % i, random_pet(rng), False) for i in range(n)]
    li = dict(random_pet(rng)['loadinfo'], version=VERSION2)
    li.pop('guid')
    pets.append(('petz II', {'loadinfo': li, 'v2_block': _rnd_bytes(rng, V2_BLOCK), 'petzinfo': None,
                             'magic': None, 'thumbs': [b'\x28' + _rnd_bytes(rng, 60)], 'trailing': b''}, False))
    for name, p in petinit.mapping_cases():
        base = random_pet(rng)
        base['petzinfo'] = p
        base['thumbs'] = base['thumbs'][:1]
        pets.append(('new pet ' + name, seal(base), True))
    cases = []
    for name, pet, mapping in pets:
        data = write_pet(pet)
        back = read_pet(data)
        assert write_pet(back) == data, name
        cases.append({'name': name, 'hex': data.hex(), 'pet': _jsonable(back),
                      'checksums': list(check_checksums(back)), 'mapping': mapping,
                      'as_loaded': None if back['petzinfo'] is None else _jsonable(as_loaded(back['petzinfo']))})
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(cases, f, separators=(',', ':'))
    print('wrote %s (%d cases)' % (out, len(cases)))


def main(argv):
    if argv and argv[0] == '--fixtures':
        fixtures(argv[1] if len(argv) > 1 else FIXTURES)
        return 0
    if not argv or argv[0] in ('-h', '--help'):
        print(__doc__)
        return 0
    if argv[0] == '--selftest':
        selftest(int(argv[1]) if len(argv) > 1 else 50)
        return 0
    path = argv[0]
    with open(path, 'rb') as f:
        data = f.read()
    pet = read_pet(data)
    if '--thumb' in argv:
        out = argv[argv.index('--thumb') + 1]
        if not pet['thumbs']:
            print('no thumbnail', file=sys.stderr)
            return 1
        with open(out, 'wb') as f:
            f.write(dib_to_bmp(pet['thumbs'][0]))
        print('wrote %s' % out)
        return 0
    if '--check' in argv:
        same = write_pet(pet) == data
        ok_li, ok_pi = check_checksums(pet)
        print('%s: %d bytes, round trip %s, LoadInfo checksum %s, PetzInfo checksum %s'
              % (os.path.basename(path), len(data), 'OK' if same else 'DIFFERS',
                 'OK' if ok_li else 'BAD', 'OK' if ok_pi else 'BAD'))
        return 0 if same and ok_li and ok_pi else 1
    print(json.dumps(describe(pet, full='--full' in argv), indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
