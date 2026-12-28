#!/usr/bin/env python3
"""Pets of the older games (docs/reverse-engineering/oldpets.md, docs/reverse-engineering/notes/oldpets.md), mirrored by faithful/oldpets.js:
- Petz II: a .pet file of version 0x4D3 (PetzInfo::LoadAV2Pet 0x005563C0: `v2_petzinfo`; `make_v2` builds one),
  the breed names of its four languages (TranslateBreedName 0x0053EEF0), CheckForValidV2Pet 0x00555C90,
  FixUpVersionIIPetz 0x005568B0, ImportAPetzII 0x00540DA0;
- Dogz 1.0: ImportADog 0x00540820 (dogz.ini and saved.lnz);
- Catz 1.0: ImportACat 0x0053FE50 (one .ini file);
- both: CreatePet 0x00542310, a new pet of a breed of Petz 4 with the old one's name, age and coat.

There is no old file at hand: the readers are the only source for the formats, checked by running the original's code on
made-up files (tools/emu_oldpets.py).

The user's files are tools/petimport.py's `ob.disk`.  An .ini file is read as GetPrivateProfileString / Int do (PORT:
the kernel32 of Windows 11, tried out; no UTF-16 files).

rand(): `v2_petzinfo` 2 draws; the dialogs' "Don't Know" 1; a pet made or fixed up: InitPetSprite's and its portrait's.
"""
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import petfile as PF  # noqa: E402

DOG_NAMES = (('Bulldog', 'Chihuahua', 'Great Dane', 'Mutt', 'Scottish Terrier'),                   # 0x0062E8D8: English,
             ('Boxer', 'Chihuahua', 'Rottweiler', 'K\xf6ter', 'Scotchterrier'),                     # German,
             ('Bouledogue', 'Chihuahua', 'Danois', 'Corniaud', 'Scottish-terrier'),                 # French,
             ('Bulldog', 'Chihuahua', 'Grande danese', 'Meticcio', 'Terrier Scozzese'))             # Italian
CAT_NAMES = (('B+W Shorthair', 'Calico', 'Orange Shorthair', 'Persian', 'Siamese'),
             ('Schwarzweisse', 'Kattunkatze', 'Kurzhaarkatze', 'Perserkatze', 'Siamkatze'),
             ('N+B \xe0 poils ras', 'Calicot', 'Roux \xe0 poils ras', 'Persan', 'Siamois'),
             ('Pelo Corto B e N', 'Calico', 'Soriano Fulvo', 'Persiano', 'Siamese'))

# ------------------------------------------------------------------------------------------ Petz II
# the block's dwords -> PetzInfoPOD's fields (tools/petfile.py), from +0 on
V2_FIELDS = ('flag_04', 'f08', 'f0c', 'f10', 'f14', 'f18', 'neglect_limit', 'f20', 'f24', 'runaway_limit', 'flag_2c', 'time_30',
             'time_34', 'time_38', 'time_3c', 'time_40', 'time_44', 'time_saved', 'f4c')
V2_ATTITUDES = 0x4C                          # 200 x 0x1C
V2_TRICKS = 0x450C                           # 300 bytes each (15 rows of 5 dwords)
V2_TRICK_ROWS = (0x14, 0x15, 0x16, 0x17, 0xF, 0xE, 0x11, 0x10)
V2_BIO = (0x7C98, 0x7C9C, 0x7CA0, 0x7CA4, 0x7CA8, 0x7CAC, 0x7CD0, 0x7CD4, 0x7CD8)     # biorhythms 0 .. 8 (the age + 12)
V2_DWORDS, V2_U9BC, V2_THUMB_PTR = 0x7CDC, 0x7D14, 0x81C0


def _s32(v):
    return (v + 0x80000000) % 0x100000000 - 0x80000000


def translate_breed_name(dog, name):
    """TranslateBreedName 0x0053EEF0(type, char *): one of the 20 names of the type (_stricmp) becomes its English one.
    [ORIG-BUG OB-450] "Scottish Terrier" stays as it is, but Petz 4 calls the breed "Scottie": such a dog's breed is
    never found."""
    rows = DOG_NAMES if dog else CAT_NAMES
    for row in rows:
        for i, n in enumerate(row):
            if n.lower() == name.lower():
                return rows[0][i]
    return name


def v2_petzinfo(li, blk, rng, user):
    """LoadAV2Pet 0x005563C0: the block -> tools/petfile.py's PetzInfo dict, 'v2' its 14 dwords at +0x7CDC (PetzInfo
    +0x5BC04, the mark of a pet still to be fixed up; nothing reads them), 'genome' and the attitudes None: made by
    fix_up_v2.  rand(): the sex, +0x5BBBC.
    [ORIG-BUG OB-451] the 200 attitudes at +0x4C are given to AssociationMatrix::Load 0x004CE700, which is empty: the
    pet has forgotten all it knew."""
    import personality as PE
    import petinit
    u = struct.unpack_from('<19i', blk, 0)
    pod = {'magic': b'p.f.magicpetzIII\0'}
    for k, v in zip(V2_FIELDS, u):
        pod[k] = int(v != 0) if k.startswith('flag') else v
    tricks = b''.join(blk[V2_TRICKS + 300 * i:V2_TRICKS + 300 * i + 300] for i in V2_TRICK_ROWS)
    bio = [struct.unpack_from('<i', blk, o)[0] for o in V2_BIO]
    bio[8] = _s32(bio[8] + 12)
    pod['block_50'] = tricks
    pod['biorhythms'] = [max(0, min(v, 100)) for v in bio]
    pod['u9bc'] = struct.unpack_from('<I', blk, V2_U9BC)[0]
    pod['colors'] = {'b0': 0, 'b1': 0, 'u4': 0, 'bytes_008': b'\0' * 0x200, 'words_208': [0] * 0xF, 'words_244': [0] * 0x200}
    female = int(petinit.percent_chance(rng, 0x32))
    number = petinit.rand2(rng, 100000, 999999)

    def cs(b):
        return bytes(b).split(b'\0', 1)[0]
    who = user.encode('latin-1')
    return {'pod': pod, 'thumb_ptr': 0, 'v2': list(struct.unpack_from('<14I', blk, V2_DWORDS)),
            'lnz': {'linez_1e274': b'', 'linez_3c4e8': b'', 'u5a75c': 0, 'clothing_specs': b'\0' * 0xD04, 'clothing_list': []},
            'female': female, 'neutered': 0, 'dependent': 0, 'vet': {'records': [], 'biorhythms': []},
            'genome': None, 'pregnancy': None, 'sprite_attitudes': None, 'goal_attitudes': None,
            'associations': petinit.matrix_out(PE.AssociationMatrix()), 'i5bbf0': 0,
            'ancestry': {'guid': li['guid'], 'name': cs(li['name']), 'breed': cs(li['breed']), 'adopter': who, 'i18': 0, 'i14': 0,
                         'i2c': 1, 'flags': 1 | female << 1, 'parent0': None, 'parent1': None},
            'text': who, 'comment': {'text': b'', 'i0c': 0}, 'comments': [], 'dependent_pet': None,
            'i5bbbc': number, 'time_5bbc0': 0, 'time_5bbc4': 0, 'b5bbc8': 0,
            'records_5bbcc': [], 'records_5bbd8': [], 'records_5bbe4': []}


def make_v2(name, breed, dog, flags=1, sid=3000, fields=None, bio=(100, 50, 50, 0, 0, 0, 10, 0, 5), tricks=None, u9bc=0,
            dwords=(0,) * 14, attitudes=b'', thumb=None, tail=b''):
    """A Petz II file: the LoadInfo (0x320 bytes), the block (0x81C4), the picture (XDib)."""
    blk = bytearray(PF.V2_BLOCK)
    f = dict({'f08': 2, 'f0c': 10, 'f10': 10, 'f14': 1, 'f18': 10, 'neglect_limit': 40, 'f20': 0x65, 'f24': 0x65,
              'runaway_limit': 90, 'f4c': 1234}, **(fields or {}))
    for i, k in enumerate(V2_FIELDS):
        struct.pack_into('<i', blk, 4 * i, f.get(k, 0))
    for i in range(200):
        struct.pack_into('<h', blk, V2_ATTITUDES + 0x1C * i, -1)
    blk[V2_ATTITUDES:V2_ATTITUDES + len(attitudes)] = attitudes
    for i, b in enumerate(tricks or []):
        blk[V2_TRICKS + 300 * i:V2_TRICKS + 300 * i + 300] = b.ljust(300, b'\0')
    for o, v in zip(V2_BIO, bio):
        struct.pack_into('<i', blk, o, v)
    struct.pack_into('<14I', blk, V2_DWORDS, *dwords)
    struct.pack_into('<I', blk, V2_U9BC, u9bc)

    def pad(s, n):
        return (s.encode('latin-1') + b'\0' * n)[:n]
    ext = 'Dogz\\%s.dog' if dog else 'Catz\\%s.cat'
    li = {'session_id': sid, 'name': pad(name, 256), 'breed': pad(breed, 256), 'path': pad('\\Resource\\' + ext % breed, 260),
          'pad306': b'\0\0', 'dll_index': 0, 'id_30c': -1, 'load_type': int(dog), 'flags': flags, 'version': PF.VERSION2,
          'loadinfo_checksum': 0, 'petzinfo_checksum': 0}
    return seal_v2(li, bytes(blk), [thumb] if thumb is not None else [], tail)


def seal_v2(li, blk, thumbs=(), tail=b''):
    """The file with its two checksums made right."""
    li = dict(li, petzinfo_checksum=PF.checksum(blk), loadinfo_checksum=0)
    li['loadinfo_checksum'] = PF.loadinfo_checksum(li)
    return PF.write_pet({'loadinfo': li, 'petzinfo': None, 'v2_block': blk, 'thumbs': list(thumbs), 'trailing': tail})


def _find_breed(ob, name):
    """FindLoadInfo(s_DownloadedPetz, MatchByName): the installed breed (Catz and Dogz alike) of exactly that name."""
    return next((d for d in ob.downloads.petz if d['breed'] == name), None)


def check_for_valid_v2_pet(ob, data):
    """PetzInfo::CheckForValidV2Pet 0x00555C90: a whole Petz II file with its checksums right -> its type (1 dog, 0 cat),
    5 when its breed is not installed; else -1."""
    import petmodule as PM
    if data is None or len(data) < 0x320 + PF.V2_BLOCK:
        return -1
    li = PF.read_loadinfo(data)
    if PF.loadinfo_checksum(li) != li['loadinfo_checksum'] or li['version'] != PF.VERSION2 \
            or PF.checksum(data[0x320:0x320 + PF.V2_BLOCK]) != li['petzinfo_checksum']:
        return -1
    if _find_breed(ob, translate_breed_name(li['load_type'] == 1, PM.cstr(li['breed']))) is None:
        return 5
    return li['load_type']


def load_v2(ob, name, data):
    """LoadAPet 0x00553D90 for a Petz II file whose header is good -> (what: 'ok' | 'missing' (its breed) | 'bad', the
    LoadInfo, the PetzInfo, the installed breed, the picture or None).  A new GUID (LoadInfo::StreamIn 0x00545800)."""
    import adoption as AD
    import petinit
    import petmodule as PM
    li = PF.read_loadinfo(data)
    li['guid'] = petinit.ident_hash('v2:%s:%d:%d' % (name, ob.qpc(), len(ob.adopted)))         # PORT: UuidCreate
    breed = translate_breed_name(li['load_type'] == 1, PM.cstr(li['breed']))
    dl = _find_breed(ob, breed)
    if dl is None:
        return 'missing', li, None, None, None
    own = AD.make_loadinfo(dl, 0)
    li.update(breed=AD.pad(breed, 256), path=own['path'], dll_index=own['dll_index'], id_30c=own['id_30c'],
              flags=li['flags'] & 0xC00 | own['flags'])
    blk = data[0x320:0x320 + PF.V2_BLOCK]
    if len(blk) < PF.V2_BLOCK or PF.checksum(blk) != li['petzinfo_checksum']:
        return 'bad', li, None, None, None
    li['name'] = AD.pad(name, 256)
    p = v2_petzinfo(li, blk, ob.rng, ob.shl.f240)
    try:
        thumb = PF.xdib_in(PF.Reader(data[0x320 + PF.V2_BLOCK:]))
    except ValueError:                                   # XDib::Load fails: no picture, no fault
        thumb = None
    return 'ok', li, p, dl, thumb


def fix_up_v2(ob, no_save):
    """PetzInfo::FixUpVersionIIPetz 0x005568B0(bool), at the end of PetzApp::Init (0x00472534: false) and in
    UpdateAdoptedPets (0x0048CF4A: true: the pet itself saves nothing): every adopted pet with +0x5BC04 is made once,
    behind the scenes (DLLNew, vslot 0x444 InitPetSprite on its PetzInfo, CreateHeadShot), which gives it a genome,
    attitudes and a picture; its sex is what LoadInfo+0x314's 0x800 / 0x400 say (then cleared), or with neither the
    drawn one, and both are set: DIALOG 167 will ask.  The version becomes 0x0ACB0002, the mark goes.
    [ORIG-BUG OB-459] an id below 100 in its LoadInfo (LoadAdoptedPets gives a new one only for -1; put there or imported during the
    game it stays): the sprite gets another, GetMyAdoptedPetIndex finds no pet, and LoadPetzInfo 0x0051BA00 takes it for a new one:
    its limits, tricks, times, sex, coat seed and number are drawn anew (tools/petinit.py NewPet.unfound), and SavePetToDisk
    0x0051C720 saves nothing: the file stays a Petz II one.  In a playscene
    InitTrickMemory then reads the attitudes an adult Petz II pet does not have: access violation at 0x004CD918.  PORT: it goes on.
    [ORIG-BUG OB-452] in the Adoption Center (+0x274 == 0) the coat comes from a drawn seed, not the pet's own (+0x4C)."""
    import petmodule as PM
    for e in list(ob.adopted):
        p = e.get('petzinfo')
        if p is None or p.get('v2') is None:
            continue
        li = e['loadinfo']
        p['ancestry']['i18'] = ob.time_now()
        ask = not li['flags'] & 0xC00
        if not ask:
            female = li['flags'] >> 11 & 1
            p['female'] = female
            p['ancestry']['flags'] = p['ancestry']['flags'] & ~2 | female << 1
            li['flags'] &= ~0xC00
        run = ob.current.run
        b = ob.new_pet(run, e['module'], li, p)
        e['brain'], b.entry = b, e
        ob.event(b.pet.s, 'createHeadShot', 0xF3)
        PM.create_head_shot(b.pet)
        e['thumb'] = b.pet.head_shot
        q = PM.petzinfo_of(ob, b)
        # its LNZ (and the clothes) is only written while the pet is there (Linez::StreamOutCache 0x0044A050 asks IsValid): with `no_save` the file
        # has none and the next session takes the breed's again
        e['petzinfo'] = dict(q, pod=dict(q['pod'], colors=p['pod']['colors']), lnz=dict(q['lnz'], linez_1e274=b'', linez_3c4e8=b'',
                                                                                         clothing_specs=p['lnz']['clothing_specs']))
        b.no_save = no_save
        run.free_sprite(b.pet.s)
        if ask:
            li['flags'] |= 0xC00
        e['f314'] = li['flags']
        li['version'] = PF.VERSION3


def import_a_petz2(ob, path, dog, tell, check, count):
    """ImportAPetzII 0x00540DA0(path, title, dog, tell, check), a generator: with `check` the boxes 7167 (no Petz II
    file; without `tell` it goes on), 7174 (its breed is missing), 7168 (the other product's); DIALOG 171
    (ImportConfirmDlgProc 0x00541E00) for its sex; the file, its LoadInfo+0x314 |= 0x800 female / 0x400 male and the
    checksum made right, written into "\\Adopted Petz\\", the name taken: "%s%d.pet" from 1.
    [ORIG-BUG OB-453] read into a buffer of 65000 bytes: a file that long or longer is refused (ERROR_BAD_LENGTH,
    WarnErr 0x12)."""
    import petimport as PI
    data = ob.disk.get(path)
    if check:
        t = check_for_valid_v2_pet(ob, data)
        if t == -1:
            if tell:
                yield from PI.smart_box(ob, 7167, 7103, (path,))
                return
        elif t == 5:
            yield from PI.smart_box(ob, 7174, 7103, (path,))
            return
        elif ob.shl.f278 != 2 and ob.shl.f278 != t:
            yield from PI.smart_box(ob, 7168, 7103, (PI._kind(t), PI._kind(ob.shl.f278 == 1)))
            return
        dog = t == 1
    title = PI._base(path)
    name = PI._wo_ext(title)
    r = yield from PI.sex_dialog(ob, 171, name, dog)
    if r == 2:
        return
    k = 0
    while PI._has(ob.store, title) is not None:
        k += 1
        title = '%s%d.pet' % (name, k)
    if data is None or len(data) >= 65000:
        yield from ob.warn_err_message_box(0x12, 0x15A1, 0x15A2, (PI.NO_FILE if data is None else BAD_LENGTH, name))
        return
    b = bytearray(data)                                  # (PORT: at least a LoadInfo; the callers have checked it)
    flags, = struct.unpack_from('<I', b, 0x314)
    struct.pack_into('<I', b, 0x314, flags | (0x800 if r == PI.IDNO else 0x400))
    b[0x31C:0x31E] = b'\0\0'
    struct.pack_into('<H', b, 0x31C, PF.checksum(b[:0x320]))
    ob.store[title] = bytes(b)
    count[0] += 1


BAD_LENGTH = '24 = The program issued a command but the command length is incorrect.\r\n'      # PORT: FormatMessage


# ------------------------------------------------------------------------------------------ .ini files
def _trim(b):
    """Blanks and control characters off both ends."""
    i, j = 0, len(b)
    while i < j and b[i] <= 0x20:
        i += 1
    while j > i and b[j - 1] <= 0x20:
        j -= 1
    return b[i:j]


def profile_value(data, section, key):
    """The value's bytes, or None: the first section of that name ("[name" up to "]" or the line's end), the first
    "key = value" line in it; no case; one pair of quotes off."""
    if data is None:
        return None
    inside = False
    for line in data.replace(b'\r', b'\n').split(b'\n'):
        line = _trim(line)
        if line[:1] == b'[':
            if inside:
                return None
            inside = _trim(line[1:].split(b']', 1)[0]).lower() == section.lower()
        elif inside and b'=' in line:
            k, v = line.split(b'=', 1)
            if _trim(k).lower() != key.lower():
                continue
            v = _trim(v)
            if len(v) > 1 and v[0] == v[-1] and v[:1] in (b'"', b"'"):
                v = v[1:-1]
            return v
    return None


def profile_string(data, section, key, size):
    """GetPrivateProfileStringA(section, key, "", buffer, size): the string in the buffer."""
    v = profile_value(data, section, key)
    return b'' if v is None else v[:size - 1].split(b'\0', 1)[0]


def profile_int(data, section, key, default):
    """GetPrivateProfileIntA: RtlCharToInteger of the value (what is no more than a blank as a signed char passed over; a sign;
    0x, 0o, 0b; the digits up to anything else)."""
    v = profile_value(data, section, key)
    if not v:
        return default
    while v and not 0x20 < v[0] < 0x80:
        v = v[1:]
    neg = v[:1] == b'-'
    if v[:1] in (b'-', b'+'):
        v = v[1:]
    base = {b'0x': 16, b'0o': 8, b'0b': 2}.get(v[:2], 10)
    n = 0
    for c in v[2:] if base != 10 else v:
        d = b'0123456789abcdef'.find(bytes([c]).lower())
        if d < 0 or d >= base:
            break
        n = (n * base + d) & 0xFFFFFFFF
    return _s32(-n if neg else n)


# ------------------------------------------------------------------------------------------ the coats
# _findNearestRampColor 0x005404E0 for the colours 0 .. 255 of each game's palette (c_CatzI_RampInfo 0x0059E148,
# c_DogzI_RampInfo 0x0059E158): the middle of the game's nearest ramp / 10; hexadecimal (computed; checked against the original's code).
CAT_RAMPS = ('38d6ebe1c1114414eded2e9a87a6333333333311111111112222222222bbbbbbbbbb44444444446666666666aaaaaaaaaa666666666688888888887777777777'
             '12c111111122336898888858425c33224454333222c1111111116aaacc41dd3ddddddd1e1bb131be1bb3eeeeeeeeeeeee33333333333333333333311c8dae7e1')
DOG_RAMPS = ('38d6ebe1c1114414cccccccccccccccccccc66666666666666666666666666666666666666668888888888888888888855555555555555555555888888888888'
             '888888881887777a3eeeeedededde33ddeed333222c1111111116aaacc412bb95ee8156a6cac11add111ddd111c75887e7777181187887766776a711c8dae7e1')
# FixupColors 0x00540430: the balls that keep the breed's colour
KEEP_DOG = (14, 38, 8, 32, 63, 64, 55)
KEEP_CAT = (27, 28, 14, 15, 55, 56, 37, 57, 58, 59, 60, 61, 62)


def nearest_ramp_color(c, dog):
    """_findNearestRampColor 0x005404E0.  [ORIG-BUG OB-454] a Dogz 1.0 colour's ramp is taken for its place in the palette
    (its number * 6 instead of * 20): a wrong colour.  PORT: a colour past 255 (the original reads past its table)
    counts from 0 again."""
    return int((DOG_RAMPS if dog else CAT_RAMPS)[c & 0xFF], 16) * 10


class _File:
    """An MSVCIRT ifstream on a text file (CR LF is LF, Ctrl-Z ends it)."""

    def __init__(self, data):
        import lnz
        self.s = lnz.IStream(data.split(b'\x1a', 1)[0].replace(b'\r\n', b'\n').decode('latin-1'))

    def line(self, n):
        """istream::get(char *, n, '\\n') 0x780A4F7E with x_delimflag: at most n - 1 characters, the line's end taken."""
        s = self.s
        if s.state:
            s.state |= 2
            return ''
        a = s.pos
        end = s.s.find('\n', a)
        stop = len(s.s) if end < 0 else end
        if stop - a >= n - 1:
            s.pos = a + n - 1
        elif end >= 0:
            s.pos = end + 1
        else:
            s.pos = stop
            s.state |= 1 if stop > a else 3
        return s.s[a:min(stop, a + n - 1)]


def read_lnz_colors(data):
    """ReadLnzColorInfoRaw 0x00540560 -> (the eyelid's colour or -1, the balls' colours), None for no file: the first
    number of each of the first 65 lines under [256 Ball Color] (67 are read), and of the one under [256 Eyelid Color], until both
    (or two of one) have been read.  [ORIG-BUG OB-455] a line without a number where one is due, with the other section still to
    come, and the original reads on for ever.  PORT: it ends there."""
    if data is None:
        return None
    f = _File(data)
    s = f.s
    eyelid, balls, n = -1, [], 0
    while n < 2:
        line = f.line(0x200)
        if s.state:                                      # (failbit alone: OB-455)
            break
        if line.startswith('[256 Eyelid Color]'):
            n += 1
            s.eatwhite()
            eyelid = s.read_int(eyelid)
            f.line(0x80000000)
        elif line.startswith('[256 Ball Color]'):
            n += 1
            i = 0
            while i < 0x43 and not s.state & 1:
                s.eatwhite()
                v = s.read_int(0)
                f.line(0x80000000)
                if s.state & 6:
                    break
                if i < 0x41:
                    balls.append(v)
                i += 1
    return eyelid, balls


def _import_color(eyelid, balls, breed, dog):
    """GetDogColor 0x00540BD6 .. / GetCatColor 0x0054029C .. from the pet's own colours and its breed's (None: not read) on.
    [ORIG-BUG OB-456] "not coloured" is asked of the first quarter of the balls only (memcmp of a number of bytes)."""
    balls = list(balls)
    if breed is not None:
        if eyelid == breed[0]:
            n = len(balls)
            if n == len(breed[1]) and struct.pack('<%di' % n, *balls)[:n] == struct.pack('<%di' % n, *breed[1])[:n]:
                return None
            eyelid = -1
        for i in range(min(len(balls), len(breed[1]))):
            if balls[i] == breed[1][i]:
                balls[i] = -1
    if len(balls) >= 0x41:
        for i in KEEP_DOG if dog else KEEP_CAT:
            balls[i] = -1
    if eyelid >= 0:
        eyelid = nearest_ramp_color(eyelid, dog)
    return import_petz1_color(eyelid, [nearest_ramp_color(c, dog) if c >= 0 else c for c in balls])


def import_petz1_color(eyelid, balls):
    """PetSavedColorInfo::ImportPetzIColor 0x0042D360.  [ORIG-BUG OB-457] +1 is set, and XBallz::LoadChangedColors 0x0042CF40 takes
    only colours with +1 clear: the pet never shows them, and its first save has the breed's in their place."""
    flags = [0] * 0x200
    words = [0] * 0x200                                  # PORT: (not set by the original where there is no colour)
    for i, c in enumerate(balls):
        if c >= 0:
            flags[i], words[i] = 1, c
    return {'b0': 1, 'b1': 1, 'u4': eyelid & 0xFFFFFFFF, 'bytes_008': bytes(flags), 'words_208': [0xFFFFFFFF] * 0xF, 'words_244': words}


def get_dog_color(files, folder, lnz):
    """GetDogColor 0x00540B60(the breed's LNZ, "saved.lnz", colours): against "Data\\<LNZ>" in the current directory (the
    file picker's or the search's: dogz.ini's own)."""
    own = read_lnz_colors(files.get(folder + 'saved.lnz'))
    if own is None:
        return None
    return _import_color(own[0], own[1], read_lnz_colors(files.get(folder + 'data\\' + lnz.lower())), True)


def get_cat_color(files, path, lnz):
    """GetCatColor 0x00540100(the breed's LNZ, the .ini file, colours): "saved Cat 256 color" has the 67 numbers, "saved Cat 256
    eyelid color" the eyelid's; against "PTZFILES\\CAT\\RESOURCE\\<LNZ>"."""
    import lnz as LZ
    ini = files.get(path.lower())
    text = profile_string(ini, b'Catz', b'saved Cat 256 color', 0x200)
    if not text:
        return None
    s = LZ.IStream(text.decode('latin-1'))
    balls, v, i = [], 0, 0
    while i < 0x43 and not s.state & 1:
        s.eatwhite()
        v = s.read_int(v)
        if i < 0x41:
            balls.append(v)
        i += 1
    eyelid = profile_int(ini, b'Catz', b'saved Cat 256 eyelid color', -1)
    folder = path[:path.rfind('\\') + 1].lower()
    return _import_color(eyelid, balls, read_lnz_colors(files.get(folder + 'ptzfiles\\cat\\resource\\' + lnz.lower())), False)


# ------------------------------------------------------------------------------------------ Dogz 1.0, Catz 1.0
DOGS_1 = (('bigdog.lnz', 'Great Dane', 0x7463), ('Bulldog.lnz', 'Bulldog', 0x2C9), ('Chiua.lnz', 'Chihuahua', 0x47B9),
          ('Scotty.lnz', 'Scottie', 0x64E2), ('Terrier.lnz', 'Mutt', 0x3CC))
CATS_1 = (('Aclown.lnz', 'Calico', 0x20E2), ('Ahunter.lnz', 'B+W Shorthair', 0x7721), ('Apersian.lnz', 'Persian', 0x52D1),
          ('Asiamese.lnz', 'Siamese', 0x221C), ('Ascaredy.lnz', 'Orange Shorthair', 0x432))


def _files(ob):
    return {k.lower(): v for k, v in ob.disk.items()}


def import_a_dog(ob, folder, tell, count):
    """ImportADog 0x00540820(the folder with its "\\", tell), a generator: "dogz.ini" [Dogz] Pet Name, age (1), Your Pet: the
    breed's LNZ behind the last "\\".  A fault: the box 7104 when told to.  DIALOG 171, CreatePet."""
    import petimport as PI
    files = _files(ob)
    ini = files.get(folder.lower() + 'dogz.ini')
    name = profile_string(ini, b'Dogz', b'Pet Name', 0x100).decode('latin-1')
    age = profile_int(ini, b'Dogz', b'age', 1)
    pet = profile_string(ini, b'Dogz', b'Your Pet', 0x100).decode('latin-1')
    row = next((r for r in DOGS_1 if '\\' in pet and pet.rsplit('\\', 1)[1].lower() == r[0].lower()), None)
    if not name or row is None:
        if tell:
            yield from PI.smart_box(ob, 7104, 7103, (folder.lower() + 'dogz.ini',))
        return
    colors = get_dog_color(files, folder.lower(), row[0])
    yield from _confirm_and_create(ob, name, age, row, colors, True, count)


def import_a_cat(ob, path, tell, count):
    """ImportACat 0x0053FE50(the .ini file, tell), a generator: [Catz] petName, Age1 (1), Cat1: the same way."""
    import petimport as PI
    files = _files(ob)
    ini = files.get(path.lower())
    name = profile_string(ini, b'Catz', b'petName', 0x100).decode('latin-1')
    age = profile_int(ini, b'Catz', b'Age1', 1)
    pet = profile_string(ini, b'Catz', b'Cat1', 0x200).decode('latin-1')
    row = next((r for r in CATS_1 if '\\' in pet and pet.rsplit('\\', 1)[1].lower() == r[0].lower()), None)
    if not name or row is None:
        if tell:
            yield from PI.smart_box(ob, 7105, 7103, (path.lower(),))
        return
    colors = get_cat_color(files, path, row[0])
    yield from _confirm_and_create(ob, name, age, row, colors, False, count)


def _confirm_and_create(ob, name, age, row, colors, dog, count):
    import petimport as PI
    r = yield from PI.sex_dialog(ob, 171, name, dog)
    if r != 2:
        yield from create_pet(ob, name, age, row[1], row[2], colors, dog, r == PI.IDNO, count)


def strip_name(s):
    """XSystem::StripTrailingBlanksAndNonLegalChars 0x004165A0: first the blanks at the end, then the characters."""
    return ''.join(c for c in s.rstrip(' ') if c not in '\\/:*?<>|"')


def create_pet(ob, name, age, breed, seed, colors, dog, female, count):
    """CreatePet 0x00542310(name, age, the breed's file, the LNZ seed, colours, dog, female), a generator: the pet is made behind
    the scenes (InitPetSprite as in the Adoption Center: +0x274 = 0 meanwhile), made over (a second genome, new
    memories, its age: 12 + the old one's, at most 99), adopted at once and saved.  A name with characters no file can
    have: the box 7118; one taken: DIALOG 170 until it is free (Cancel: no pet).  DIALOG 178 "Please wait" meanwhile (an
    'importWait' event), the hourglass (cursor -0x63).
    [ORIG-BUG OB-458] the seed, chosen per breed for the old game's look, is put into +0x3E14 (0x00542810) before InitPetSprite,
    whose PetzInternals::Init 0x0054CD80 zeroes it: the coat's variation is drawn."""
    import adoption as AD
    import cursorsprite as CU
    import petimport as PI
    import petinit
    import petmodule as PM
    shl = ob.shl
    age = max(1, min(_s32(12 + age), 99))
    legal = strip_name(name)
    if legal != name:
        yield from PI.smart_box(ob, 7118, 7119, (name, legal))
        name = legal
    while PI._has(ob.store, '%s.pet' % name) is not None:
        ob.dlg.f34 += 1
        ans = yield {'kind': 'dialog', 'id': 170, 'name': name}
        if ans is None:
            return
        name = ans[:0xFF]                                # (as typed: neither blanks nor characters are looked at)
    cursor = CU.xcursor(ob.run)
    cursor.jump_cut_to_cursor(-0x63, False)              # 0x00542577
    sid = ob.new_session_id(3000)
    dl = _find_breed(ob, breed)
    ob.dlg.f34 += 1
    ob.event(None, 'importWait', name)
    if dl is None:
        file = '\\Resource\\%s\\%s%s' % (PI._kind(dog), breed, '.dog' if dog else '.cat')
        yield from PI.smart_box(ob, 7113, 7103, (name, file))
        cursor.jump_cut_to_cursor(0, True)
        return
    li = AD.make_loadinfo(dl, sid)
    li.update(name=AD.pad(name, 256), flags=1, guid=petinit.ident_hash('import:%s:%d:%d' % (name, ob.qpc(), len(ob.adopted))))
    f274, shl.f274 = shl.f274, 0
    run = ob.current.run
    b = ob.new_pet(run, dl['module'], li, None)
    import paint
    pi = b.petzinfo
    paint.load_changed_colors(b.pet.drawer, colors)
    b.bio[8].set_val(age)
    b.update_linez_file_stuff()
    ob.event(b.pet.s, 'createHeadShot', 0xF3)
    PM.create_head_shot(b.pet)
    pi.f9BC = ob.qpc()
    pi.vet = {'records': [], 'biorhythms': []}
    b.newpet.init_personality(b, dl['module'])
    pi.f5BB94 = pi.f5BB98 = 0
    pi.f5BBA0, pi.f5BBA1, pi.f5BBA2 = int(female), 0, 0
    b.ancestry_name, b.ancestry_adopter, b.ancestry_time = name, shl.f240, ob.time_now()
    b.adopt_text = shl.f240
    pi.comment_time = ob.time_now()
    pi.f5BBBC = petinit.rand2(run.rng, 100000, 999999)
    pi.f5BBC0 = pi.f5BBC4 = pi.f5BBC8 = 0
    pi.f5BBF0 = petinit.compute_matchmaker_id(b)
    b.load_pet_biorhythms()
    b.bio[8].set_val(age)
    e = PM.adopted_entry(ob, b)
    ob.adopted.append(e)
    PM.set_num_adopted_petz(ob)
    ob.event(None, 'SetNumAdoptedPetz', len(ob.adopted))
    PM.save_petz_info(ob, b)
    PM.save_an_adopted_pet(ob, e, True)
    shl.f274 = f274
    run.free_sprite(b.pet.s)
    cursor.jump_cut_to_cursor(0, True)
    yield from PI.smart_box(ob, 7101 if dog else 7102, 7100, (name, name))
    count[0] += 1
