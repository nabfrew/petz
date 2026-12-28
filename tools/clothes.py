#!/usr/bin/env python3
"""Dressing pets: the CLZ clothing descriptions, the Clothing list on a pet's Linez, putting clothes
on and taking them off, and the two clothing toy classes (docs/reverse-engineering/clz.md, docs/reverse-engineering/notes/clothes.md; mirror:
faithful/clothes.js).

  python tools/clothes.py --check-all      parse every res/Clothes/*/CLZ/*.bin for cat and dog
  python tools/clothes.py --table          the clothing DLLs' kind / InitToyExtraCode table (JSON)

A clothing item is a DLL (game/<cd>/Clothes/<name>.clo, unpacked to res/Clothes/<name>/) whose
sprite is an exe Sprite_Clot_Flat (2D: <base>.flm, a ToySprite) or Sprite_Clot_More (3D: a
ToySprite3D drawn as the CLOTHES.lnz ballz).  Each holds a Clot sub-object at -0x20 (+4 the pet it
went on, +8 / +0x14 the dog / cat ClothingInfo lists).  The DLL code is only InitToyExtraCode
(0x10001120 in all 168: SetAdjValue calls, `first` only; DLL_TABLE).

CLZ parse (ClothingInfo::InitFromFile 0x00401720, docs/reverse-engineering/clz.md): LinezCache::SetupCache(path,
g_ClothingSeedBySpecies[species] 0x00597730 = (3, 2, 5, 0), lib) (THE GLOBAL MSVCRT STREAM IS
RESEEDED: srand(seed + 1), 26 rand(), srand(seed) + the variation draws, then Randomize from the
clock, as for any LNZ), then
[Add Clothing] (AddClothingInfo, wins) or [Flat Clothing] (FlatClothingInfo) and `while Parse()`
a clone per item (type filter 0 = all).  Clot::InitClot 0x005737B0 parses the dog list (species 2,
seed 5) then the cat list (species 1, seed 2): the stream ends at Randomize's srand(clock).

Put on: Clot::DropOnPet 0x00573840 -> Clothing::PutOnNearestEmptySlot 0x00405940 -> AddTo
0x00404AB0 (DoPutOn vslot 0x10: FlatClothingInfo 0x00402C50 recolours / retextures the pet's
balls and lines, AddClothingInfo 0x00403DC0 adds balls and lines with Linez::AddXtraBallz
0x0044D0A0) -> XBallz::ClothesAddBallzChanged 0x00429CB0.  Take off: PetSprite::RunClicks in
the Clothes Closet (0x0054E5E0..0x0054E7B4, tools/pethand.py) -> XBallz::HitTestForClothes
0x0042D500 -> Clothing::RemoveItemFromPet 0x00405B50 -> a new item DLLNew'ed on the cursor.

rand() draws: the item's InitToyExtraCode (the DLL_TABLE mods, `first` only); each InitFromFile's
SetupCache ends in Randomize 0x0046BA90, srand(timeGetTime() / 17) (Flat: dog then cat; More: then
InitToyLnzAndScp("Clothes"): the LNZ seed, Randomize again, 151 draws, GetResting*, tools/toyballz.py);
PlayFoleySound (toybeh/_foley.py).  Nothing else here.

A Sprite_Clot_More item is drawn as its own ballz: the CLOTHES ballz (Petz 4 Rez LNZ / BHD / SCP
CLOTHES: one ball, species 0; tools/toyballz.py) wearing the dog version of the item, its fudgers
and script stack driven by ToySprite3D's RunUpdate / RunClicksDropped / RemInHostExtraCode
(ClotMore).  XBallz::LoadTextures(1)'s second pass (the balls flagged at XBallz+0x78E9 that are
not clothing balls) is tools/paint.py ball_texture.

PORT: the drawer's scene is rebuilt after each ClothesAddBallzChanged (the original reads the
Linez arrays every frame)."""
import copy
import functools
import json
import math
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lnz as LZ  # noqa: E402
from lnz import IStream, fix_color  # noqa: E402
from ballz_pose import HEAD_AREAS, xround  # noqa: E402
from headshot import create_head_shot  # noqa: E402

ROOT = LZ.ROOT
# ClothingInfo::GetType 0x00401000: exact strcmp against the table 0x00618C54; 1 + index, else 17
TYPES = ('Shirt', 'Pant', 'Sock_FrontL', 'Sock_FrontR', 'Sock_BackL', 'Sock_BackR', 'Tail', 'Hat',
         'Hat2', 'NoseThing', 'NoseThing2', 'Glasses', 'EarringL', 'EarringR', 'EarringL2', 'EarringR2')
N_SPECS = 17                                   # pfarray<ClothingSpec, 17>
SEED_BY_SPECIES = (3, 2, 5, 0)                 # g_ClothingSeedBySpecies 0x00597730
CLZ_FMT = '\\Art\\Sprites\\Toyz\\%s\\%s.clz'   # Clot::InitClot 0x005737B0 sprintf "%s%s\%s%s"
CLOTHED_AREAS = (0x13, 0x14)                   # an added clothing ball's area (0x13; 0x14 on the head)
HOLD_MAGIC_FLAT = (0x80, 0x70)                 # Sprite_Clot_Flat::GetHoldMagic 0x00573B30
E_PUT_ON, E_TAKEN_OFF = 0xF, 0x10              # the pet's PushEvent ids (vslot 0x77C)
HEAD_SHOT = 0xF3                               # pet vslot 0x450 CreateHeadShot(0xF3)

# AddClothingInfo ball record (BallAdd, 14 dwords = Linez [Add Ball] record +0x15110)
B_BASE, B_X, B_Y, B_Z, B_COLOR, B_OUTCOL, B_FUZZ, B_GROUP, B_OUTLINE, B_SIZE, B_AREA, B_ADDGROUP, \
    B_TEX, B_SIZEBASE = range(14)
ADD_KEYS = ('base', 'x', 'y', 'z', 'color', 'outlineColor', 'fuzz', 'group', 'outline', 'ballSize',
            'bodyArea', 'addGroup', 'texture', 'sizeBaseBall')


def get_type(line):
    """ClothingInfo::GetType 0x00401000 (the whole line, case-sensitive)."""
    return TYPES.index(line) + 1 if line in TYPES else 17


def is_end(line):
    """The parsers' terminator test: _stricmp(line, "end") 0x00618EC0 on the whole line."""
    return line is None or line.lower() == 'end'


class Cursor:
    """LinezDict::GetNextLine 0x0040ECF0 over one section."""

    def __init__(self, lines):
        self.lines, self.pos = lines, 0

    def next(self):
        if self.pos >= len(self.lines):
            return None
        self.pos += 1
        return self.lines[self.pos - 1]


# --------------------------------------------------------------------------- the CLZ parsers
def live_textures(cl):
    """The textures of a pet's clothes, last first (parse_texture's `live`)."""
    return [t for info in cl.flat + cl.add for t in info['textures'] if t][::-1]


def parse_texture(cur, dirs, find=None, live=()):
    """Linez::ParseTexture 0x00448B30 (reading on from the cursor): `file flag [w[,] h]` until a
    line whose first word starts with "end" (_strnicmp 3).  An XTexture that does not load
    (VerifyActualLoad) is a NULL entry: here None when the file is not found in `dirs`.
    live: XTexture::XTiled::FindTiled 0x0046D490 (0x0046D4C8..0x0046D558) gives a texture alive with the same
    name, size, remap and ramp, whatever library it came from, before it looks in this item's: the Jughead Hat
    CircHost's own file is POLKAPLEASE.bmp, but its polkaplease4.bmp is there while the host wears the Clown
    Sweater CircHost.  PORT: only the same pet's clothes are asked, not every texture in the game."""
    import render_ballz as RB
    find = find or (lambda f, d: RB.find_texture_file(f, d))
    out = []
    flag = 0
    while True:
        ln = cur.next()
        if ln is None:
            return out
        st = IStream(ln)
        tok = st.read_word('')
        if tok[:3].lower() == 'end':
            return out
        flag = st.read_int(flag)
        p1 = p2 = 256
        if not st.eof():
            p1 = st.read_int(p1)
            st.skip_comma()
            p2 = st.read_int(p2)
        level = (((flag - 10) // 10) if 10 <= flag < 150 else 0) if flag > 1 else -1
        same = next((t for t in live if (t['file'].lower(), t['solid'], t['level'], t['p1'], t['p2'])
                     == (tok.lower(), flag > 0, level, p1, p2)), None)
        if same is not None:
            out.append(dict(same))
            continue
        try:
            find(tok, dirs)
        except FileNotFoundError:
            out.append(None)
            continue
        out.append({'file': tok, 'flag': flag, 'solid': flag > 0, 'level': level, 'p1': p1, 'p2': p2,
                    'dirs': list(dirs)})


def parse_paint(st):
    """PaintBallInfo::Parse 0x0044EDB0 after the ball number (as tools/lnz.py, without the Linez
    v1 texture remap)."""
    pb = {'diameter': 0, 'dir': [0.0, 0.0, 0.0], 'color': 0, 'outlineColor': 0, 'fuzz': 0, 'outline': 0,
          'group': -1, 'texture': -1, 'flag44': True}
    pb['diameter'] = st.read_int(pb['diameter'])
    st.skip_comma()
    for j in range(3):
        pb['dir'][j] = st.read_double(pb['dir'][j])
        st.skip_comma()
    for k in ('color', 'outlineColor', 'fuzz', 'outline', 'group', 'texture'):
        pb[k] = st.read_int(pb[k])
        st.skip_comma()
    if not st.eof():
        pb['flag44'] = st.read_int(1) != 0
    pb['color'] = fix_color(pb['color'])
    pb['outlineColor'] = fix_color(pb['outlineColor'])
    pb['baseColor'] = pb['color']
    if pb['outline'] in (-1, -4, -3):
        pb['outlineColor'] = -1
    dx, dy, dz = pb['dir']
    n = math.sqrt((dx * dx + dy * dy) + dz * dz)
    if n == 0:
        pb['dir'] = [float('nan')] * 3
    else:
        k = 1.0 / n
        pb['dir'] = [k * d for d in pb['dir']]
    return pb


def parse_line_spec(st, after=False, thick=100):
    """Linez::ParseALineSpec(info, stream, after, thick) 0x0044D600 (tools/lnz.py _parse_linez's
    record; the clothing parsers pass false, 100).  LinezInfo: +0 start, +4 end, +8 fuzz, +0xC /
    +0x10 thicknesses, +0x14 colour, +0x18 / +0x1C left / right colours, +0x20 outline, +0x24 after."""
    li = {'start': 0, 'end': 0, 'fuzz': 0, 'color': -1, 'leftColor': 244, 'rightColor': 244,
          'startThick': thick, 'endThick': thick}
    a, b = -2, -1
    li['start'] = st.read_int(0)
    st.skip_comma()
    li['end'] = st.read_int(0)
    st.skip_comma()
    for k in ('fuzz', 'color', 'leftColor', 'rightColor', 'startThick', 'endThick'):
        li[k] = st.read_int(li[k])
        st.skip_comma()
    a = st.read_int(a)
    st.skip_comma()
    b = st.read_int(b)
    if a == -2:
        a = -1 if (li['leftColor'] == -1 and li['rightColor'] == -1) else 0
    li['field20'] = a
    li['field24'] = after if b == -1 else (b != 0)
    for k in ('color', 'leftColor', 'rightColor'):
        li[k] = fix_color(li[k])
    return li


def zero_line_spec():
    """A zero-filled LinezInfo (ZeroLineSpecs 0x00408470: memset(p, 0, n * 0x28))."""
    return {'start': 0, 'end': 0, 'fuzz': 0, 'color': 0, 'leftColor': 0, 'rightColor': 0,
            'startThick': 0, 'endThick': 0, 'field20': 0, 'field24': False}


def new_info(kind):
    """ClothingInfo ctor: +4 type, +8 dll[64], +0x48 clz[128] (the ClothingSpec +4..+0xC7), +0xC8
    the XBallz it is worn on (here the PetDrawer), +0xCC its first texture's index in the pet's
    list, +0xD0 its textures."""
    d = {'kind': kind, 'type': 0, 'dll': '', 'clz': '', 'xb': None, 'cc': -1, 'textures': []}
    if kind == 'flat':
        # +0xDC records before DoPutOn's add-ball copies, +0xE0 records (0x30), +0xEC the pet's
        # saved values, +0xF8 line specs (0x2C: LinezInfo + the pet line it replaced), +0x104 saved
        d.update(dc=-1, recs=[], saved=[], lines=[], saved_lines=[])
    else:
        # AddClothingInfo::Parse 0x004035E0 defaults: +0xDC BallAttachInfo {type, petscale 0x100,
        # ballscale 0x100, baseBallSize 0}, +0xEC / +0xF0 ball / line counts -1, +0xF4 copy-from,
        # +0x100 balls, +0x10C / +0x110 first added ball / count, +0x114 lines, +0x120 / +0x124
        d.update(attach=[0, 0x100, 0x100, 0], nballs=-1, nlines=-1, copy_from=[], balls=[], lines=[],
                 bstart=-1, bn=-1, lstart=-1, ln=-1)
    return d


def parse_flat(cur, dirs, warn, live=()):
    """FlatClothingInfo::Parse 0x00402650 -> info or None (no line / "end")."""
    ln = cur.next()
    if is_end(ln):
        return None
    info = new_info('flat')
    info['type'] = get_type(ln)
    info['textures'] = parse_texture(cur, dirs, live=live)
    while not is_end(ln := cur.next()):
        st = IStream(ln)
        v = []
        for k in range(8):                     # PORT: the locals (Parse's frame, loop-carried) are
            v.append(st.read_int(0))           # uninitialised on a failed read: 0 here (no record of
            if k < 7:                          # the game's items fails one: --check-all warns)
                st.skip_comma()
        if st.failed():
            warn('ball record %r: a read failed (the original keeps stack garbage)' % ln)
        c, o = fix_color(v[1]), fix_color(v[2])
        info['recs'].append({'ball': v[0], 'color': c, 'color2': c, 'outCol': o, 'fuzz': v[3],
                             'outType': v[4], 'sizeDiff': v[5], 'pgroup': v[6], 'texture': v[7],
                             'paint': []})
    while not is_end(ln := cur.next()):
        st = IStream(ln)
        ball = st.read_int(0)
        st.skip_comma()
        idx = next((i for i, r in enumerate(info['recs']) if r['ball'] == ball), len(info['recs']))
        pb = parse_paint(st)
        if idx < len(info['recs']):
            info['recs'][idx]['paint'].append(pb)
        else:
            warn('paint ball %d: no ballinfo record (game appends past the vector)' % ball)
    while not is_end(ln := cur.next()):
        li = parse_line_spec(IStream(ln), False, 100)
        li['idx'] = -1
        info['lines'].append(li)
    return info


def parse_add(cur, dirs, warn, live=()):
    """AddClothingInfo::Parse 0x004035E0 -> info or None."""
    ln = cur.next()
    if is_end(ln):
        return None
    info = new_info('add')
    info['type'] = get_type(ln)
    info['attach'][0] = info['type']
    info['textures'] = parse_texture(cur, dirs, live=live)
    ln = cur.next()
    st = IStream(ln or '')
    a = info['attach']
    a[1] = st.read_int(a[1])
    st.skip_comma()
    a[2] = st.read_int(a[2])
    st.skip_comma()
    a[3] = st.read_int(a[3])
    st.skip_comma()
    if not st.eof():
        info['nballs'] = st.read_int(info['nballs'])
        st.skip_comma()
        info['nlines'] = st.read_int(info['nlines'])
    while not is_end(ln := cur.next()):
        st = IStream(ln)
        r = [-1, 0, 0, 0, 0xF8, -1, 0, -1, -1, 0, 0x13, 0, -1, -1]
        for k in (B_BASE, B_X, B_Y, B_Z, B_COLOR, B_OUTCOL, B_FUZZ, B_GROUP, B_OUTLINE, B_SIZE, B_TEX):
            r[k] = st.read_int(r[k])
            st.skip_comma()
        r[B_COLOR] = fix_color(r[B_COLOR])
        r[B_OUTCOL] = fix_color(r[B_OUTCOL])
        info['copy_from'].append(-1)
        info['balls'].append(r)
    while not is_end(ln := cur.next()):
        info['lines'].append(parse_line_spec(IStream(ln), False, 100))
    if info['nballs'] < 0:
        info['nballs'] = len(info['balls'])
    if info['nlines'] < 0:
        info['nlines'] = len(info['lines'])
    k = len(info['lines'])                    # iStack_108: the line count, the read's default
    while not is_end(ln := cur.next()):
        st = IStream(ln)
        k = st.read_int(k)
        st.skip_comma()
        if 0 <= k < len(info['copy_from']):
            info['copy_from'][k] = st.read_int(info['copy_from'][k])
        else:
            warn('copy-from ball %d out of range (game writes past the vector)' % k)
    return info


def clz_cache(text, species, path='clz', warn=None):
    """LinezCache::SetupCache(path, g_ClothingSeedBySpecies[species]) 0x0040F820."""
    c = LZ.LinezCache(SEED_BY_SPECIES[species], None, warn)
    c.parse_file(text.replace('\r', ''), path)
    return c


def init_from_file(text, clz, dll, typ, species, dirs, warn=None, live=()):
    """ClothingInfo::InitFromFile(clz, dll, type, species, lib) 0x00401720 -> [info].  The
    SetupCache ends in Randomize 0x0046BA90 (srand(timeGetTime() / 17)): the caller's (init_clot;
    tools/petinit.py after_script_sprite has just done it on the same clock)."""
    warn = warn or (lambda m: None)
    c = clz_cache(text, species, clz, warn)
    if c.has('[Add Clothing]'):
        parse, sect = parse_add, '[Add Clothing]'
    elif c.has('[Flat Clothing]'):
        parse, sect = parse_flat, '[Flat Clothing]'
    else:
        return []
    cur = Cursor(c.lines(sect))
    out = []
    while True:
        info = parse(cur, dirs, warn, live)
        if info is None:
            break
        info['clz'], info['dll'] = clz[:127], dll[:63]
        if typ == 0 or info['type'] == typ:
            out.append(info)
    return out


# --------------------------------------------------------------------------- items on disk
def item_dir(name):
    return os.path.join(ROOT, 'res', 'Clothes', name.replace(' ', '_'))


def item_base(name):
    """String 1002 of the clothing DLL (Sprite_Clot_*::InitToy's LoadStringA(lib, 0x3EA))."""
    import scene as S
    return S.toy_base(name)


def item_clz(name):
    """(clz path string, CLZ text) of an item: the resource the path resolves to in its DLL."""
    base = item_base(name)
    with open(os.path.join(item_dir(name), 'CLZ', base.upper() + '.bin'), 'rb') as f:
        text = f.read().decode('latin-1')
    return CLZ_FMT % (base, base), text


def dll_path(name):
    """The ClothingSpec's DLL name (+4; GetToyDLLName 0x004484C0, DLLNew'ed on a take-off): the
    item's AlpoSprite+0x389A (Sprite_Clot_*::InitToy -> Clot::InitClot's dll), the LoadInfo+0x202
    path DLLNew was given: DownloadInfo::FindDownloadedFile 0x00537110 sprintf("%s\\%s",
    "\\Resource\\Clothes", FindFiles::GetFoundFile = the subdirectory "" + FindFirstFileA's
    cFileName), i.e. "\\Resource\\Clothes\\<file name>.clo", relative (63 chars kept)."""
    return '\\Resource\\Clothes\\%s.clo' % name


def dll_name(path):
    """dll_path's inverse (the item's display name)."""
    b = path.replace('/', '\\').split('\\')[-1]
    return b[:-4] if b.lower().endswith('.clo') else b


def is_clothing(name):
    return os.path.isdir(item_dir(name)) and not os.path.isdir(
        os.path.join(ROOT, 'res', 'Toyz', name.replace(' ', '_')))


# --------------------------------------------------------------------------- the DLL table
def _dll_file(name):
    for cd in ('catz4', 'dogz4'):
        p = os.path.join(ROOT, 'game', cd, 'Clothes', name + '.clo')
        if os.path.exists(p):
            return p
    raise FileNotFoundError(name)


def scan_dll(path):
    """A clothing DLL -> {'kind': 'Flat' | 'More', 'adj': [[index, base, mod | None], ...]}: the
    class it makes (it imports Sprite_Clot_More's or Sprite_Clot_Flat's ctor) and its
    InitToyExtraCode 0x10001120 (`first` only): SetAdjValue(index, value) (vslot 0x190) with
    value an immediate or (rand() >> 2) % mod + base (cdq / idiv; the index pushed from ecx is
    the divisor still in it: Argyle Sweater's adj[11])."""
    import dlldis
    import capstone
    img, imp = dlldis.load(path)
    names = ' '.join(v[0] for v in imp.values())
    kind = 'More' if 'Sprite_Clot_More' in names else 'Flat'
    code = img.pe.read_va(0x10001120, 0x400)
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    regs, pushes, adj = {}, [], []
    for ins in md.disasm(code, 0x10001120):
        m, ops = ins.mnemonic, ins.op_str
        if m == 'ret':
            break
        if m == 'push':
            if re.fullmatch(r'-?(0x[0-9a-f]+|\d+)', ops):
                pushes.append(int(ops, 0))
            elif ops in regs:
                pushes.append(regs[ops])
            else:
                pushes.append(None)
        elif m == 'mov' and ops.startswith('ecx, 0x'):
            regs['ecx'] = int(ops.split(', ')[1], 0)
        elif m == 'mov' and ops.startswith('ecx, '):
            regs['ecx'] = None
        elif m == 'call' and ops.startswith('edi'):
            regs['edx'] = ('rand',)
        elif m == 'idiv':
            regs['edx'] = ('mod', regs.get('ecx'))
        elif m == 'add' and ops.startswith('edx, '):
            regs['edx'] = ('rnd', regs['edx'][1], int(ops.split(', ')[1], 0))
        elif m == 'call' and '+ 0x190]' in ops:
            idx, val = pushes[-1], pushes[-2]
            pushes = pushes[:-2]
            if isinstance(val, tuple):
                adj.append([idx, val[2], val[1]])
            else:
                adj.append([idx, val, None])
        elif m == 'pop' and ops == 'edi':
            pass
    return {'kind': kind, 'adj': adj}


@functools.lru_cache(maxsize=None)
def dll_info(name):
    return scan_dll(_dll_file(name))


@functools.lru_cache(maxsize=None)
def dll_table():
    """{item name: scan_dll} for every game/*/Clothes/*.clo (data/clothes.json)."""
    out = {}
    for cd in ('catz4', 'dogz4'):
        d = os.path.join(ROOT, 'game', cd, 'Clothes')
        if not os.path.isdir(d):
            continue
        for fn in sorted(os.listdir(d)):
            if fn.lower().endswith('.clo') and fn[:-4] not in out:
                out[fn[:-4]] = scan_dll(os.path.join(d, fn))
    return out


# --------------------------------------------------------------------------- the Clothing list
class Clothing:
    """Clothing (Linez+0x3218, 0x218 bytes): +0 the FlatClothingInfo list, +0xC the
    AddClothingInfo list, +0x18 one byte per ball (clothed by a Flat item)."""

    def __init__(self):
        self.flat, self.add = [], []
        self.flags = [0] * 512

    def copy(self):
        """Clothing::Clothing(const &) 0x00404E30 (Linez::Copy): copies of both lists' items, none
        worn, the flags 0 (the source is the adult Linez's, whose items are never worn)."""
        c = Clothing()
        c.flat, c.add = copy.deepcopy(self.flat), copy.deepcopy(self.add)
        return c


def clothing_of(L):
    if getattr(L, 'clothing', None) is None:
        L.clothing = Clothing()
        L.nLinesOrig = len(L.lineSpecs)        # Linez+0x37CC (+0x37D0 = len(lineSpecs))
        L.nAddOrig = L.numAddBallz             # Linez+0x10
    return L.clothing


def _remove_textures(info):
    """The texture part of RemoveSlot / TakeOffAll / TakeOff / RemoveItemFromPet: cc + n < the pet's
    count -> those entries NULL (left in place), else the list cut back to cc."""
    pd = info['xb']
    tl = pd.L.textureList
    n, cc = len(info['textures']), info['cc']
    if cc + n < len(tl):
        for k in range(cc, cc + n):
            tl[k] = None
    else:
        del tl[cc:]


def clear_being_worn(info):
    """vslot 4 ClearBeingWorn: ClothingInfo 0x00402030 (+0xC8 = 0, +0xCC = -1); AddClothingInfo
    0x00402050 also +0x10C / +0x110 / +0x120 / +0x124 = -1."""
    info['xb'] = None
    info['cc'] = -1
    if info['kind'] == 'add':
        info['bstart'] = info['bn'] = info['lstart'] = info['ln'] = -1


def do_put_on(info):
    (flat_do_put_on if info['kind'] == 'flat' else add_do_put_on)(info)


def do_take_off(info):
    (flat_do_take_off if info['kind'] == 'flat' else add_do_take_off)(info)


def get_base_ball(info):
    """DoGetBaseBall (vslot 0x18): Flat 0x00403590 the first record's ball, Add 0x00404270 abs of
    the first ball's base; 0 when none."""
    if info['kind'] == 'flat':
        return info['recs'][0]['ball'] if info['recs'] else 0
    return abs(info['balls'][0][B_BASE]) if info['balls'] else 0


def _attach(info, pd):
    L = pd.L
    info['cc'] = len(L.textureList)
    L.textureList.extend(info['textures'])
    info['xb'] = pd
    do_put_on(info)


def add_to(cl, info, pd):
    """Clothing::AddTo(info, xb) 0x00404AB0: RemoveSlot(type); a copy appended to the flat / add
    list; xb -> +0xCC = the pet's texture count, its textures appended, +0xC8 = xb, DoPutOn."""
    remove_slot(cl, info['type'])
    info = copy.deepcopy(info)
    (cl.flat if info['kind'] == 'flat' else cl.add).append(info)
    if pd is not None:
        _attach(info, pd)
    return info


def remove_slot(cl, typ):
    """Clothing::RemoveSlot(type) 0x004047E0: the first flat item of that type (worn: textures out,
    DoTakeOff, ClearBeingWorn) erased; the same for the first add item."""
    for lst in (cl.flat, cl.add):
        for i, info in enumerate(lst):
            if info['type'] == typ:
                if info['xb'] is not None:
                    _remove_textures(info)
                    do_take_off(info)
                    clear_being_worn(info)
                del lst[i]
                break


def take_off_all(cl):
    """Clothing::TakeOffAll 0x004045C0 -> the drawer they were worn on (or None)."""
    pd = (cl.flat[0]['xb'] if cl.flat else None) or (cl.add[0]['xb'] if cl.add else None)
    any_ = False
    for info in cl.flat + cl.add:
        if info['xb'] is not None:
            _remove_textures(info)
            do_take_off(info)
            clear_being_worn(info)
            any_ = True
    if any_ and pd is not None:
        clothes_add_ballz_changed(pd)
    cl.flags[:] = [0] * 512
    return pd


def put_on_all(cl, pd, reload=False):
    """Clothing::PutOnAll(xb, reload) 0x004042D0: each item not worn -> +0xCC, textures, +0xC8,
    DoPutOn; any and !reload -> ClothesAddBallzChanged."""
    any_ = False
    for info in cl.flat + cl.add:
        if info['xb'] is None:
            _attach(info, pd)
            any_ = True
    if any_ and not reload:
        clothes_add_ballz_changed(pd)


# --------------------------------------------------------------------------- Flat: recolouring
def _group(L, g):
    """DoPutOn's colour-group remap: < 0 -> -1; Linez unused colour areas (+0xFFD8)[g], or when
    that is < 0: none left -> 0, else [g % count] (both warn)."""
    if g < 0:
        return -1
    u = L.unusedColorAreas
    v = u[g] if g < len(u) else -1
    if v < 0:
        return 0 if len(u) < 1 else u[g % len(u)]
    return v


def _tex(info, t):
    """Texture remap: < 0 or the item's texture NULL -> -1, else +0xCC + t."""
    if t < 0 or t >= len(info['textures']) or info['textures'][t] is None:
        return -1
    return info['cc'] + t


def _add_ball_at(L, i):
    """The add ball record i, also one of the pet's own that RemoveXtraBallz counted off (OB-600)."""
    return L.addBalls[i] if i < len(L.addBalls) else L.ownDropped[i]


def flat_do_put_on(info):
    """FlatClothingInfo::DoPutOn 0x00402C50 (see the module docstring)."""
    pd = info['xb']
    L, nb = pd.L, pd.xb.nb
    cl = clothing_of(L)
    if L.species == 0:
        return                                  # "can't put FlatClothing on non-petz!"
    recs = info['recs']
    info['dc'] = len(recs)
    where = {}
    for i, r in enumerate(recs):
        where[r['ball']] = i + 1
    # the pet's add balls from index 10 (sic) to its parsed count: one whose base ball has a
    # record (but not record 0: `map - 1 > 0`) gets a copy of it
    for i in range(10, L.nAddOrig):
        k = where.get(_add_ball_at(L, i)['base'], 0) - 1
        if k > 0:
            r = copy.deepcopy(recs[k])
            r['ball'] = nb + i
            recs.append(r)
    info['saved'] = []
    for r in recs:
        b = r['ball']
        info['saved'].append({'ball': b, 'color': L.color[b], 'color2': L.baseColor[b],
                              'outCol': L.outlineColor[b], 'fuzz': L.fuzz[b], 'outType': L.outlineType[b],
                              'sizeDiff': L.sizeDiff[b], 'pgroup': L.group[b], 'texture': L.ballTexture[b],
                              'paint': copy.deepcopy(L.paintBallz[b])})
    for r in recs:
        b = r['ball']
        L.color[b] = r['color']
        L.baseColor[b] = r['color2']
        L.outlineColor[b] = r['outCol']
        L.fuzz[b] = r['fuzz']
        L.outlineType[b] = r['outType']
        L.sizeDiff[b] += r['sizeDiff']
        L.group[b] = _group(L, r['pgroup'])
        L.ballTexture[b] = _tex(info, r['texture'])
        cl.flags[b] = 1
        L.paintBallz[b] = copy.deepcopy(r['paint'])
        for pb in L.paintBallz[b]:
            pb['texture'] = _tex(info, pb['texture'])
            pb['group'] = _group(L, pb['group'])
    info['saved_lines'] = [None] * len(info['lines'])
    for i, lp in enumerate(info['lines']):
        lp['idx'] = -1
        for j in range(L.nLinesOrig):
            s = L.lineSpecs[j]
            if s['start'] in (lp['start'], lp['end']) and s['end'] in (lp['start'], lp['end']):
                lp['idx'] = j
                info['saved_lines'][i] = dict(s)
                L.lineSpecs[j] = {k: v for k, v in lp.items() if k != 'idx'}
                break
    fixup_lines(L)


def flat_do_take_off(info):
    """FlatClothingInfo::DoTakeOff 0x004032F0: the saved values back (sizeDiff set, not
    subtracted), the clothed flags cleared, the records cut back to +0xDC, the lines restored."""
    pd = info['xb']
    L = pd.L
    cl = clothing_of(L)
    if L.species == 0:
        return
    for r, sv in zip(info['recs'], info['saved']):
        b = r['ball']
        L.color[b] = sv['color']
        L.baseColor[b] = sv['color2']
        L.outlineColor[b] = sv['outCol']
        L.fuzz[b] = sv['fuzz']
        L.outlineType[b] = sv['outType']
        L.sizeDiff[b] = sv['sizeDiff']
        L.group[b] = sv['pgroup']
        L.ballTexture[b] = sv['texture']
        L.paintBallz[b] = copy.deepcopy(sv['paint'])
        cl.flags[b] = 0
    del info['recs'][max(info['dc'], 0):]
    info['dc'] = -1
    for i, lp in enumerate(info['lines']):
        if lp['idx'] >= 0:
            L.lineSpecs[lp['idx']] = dict(info['saved_lines'][i])
            lp['idx'] = -1
    fixup_lines(L)


def fixup_lines(L):
    """Linez::FixupLines 0x0044D9C0: the per-ball line lists (+0x87D4) rebuilt from the specs with
    start >= 0 (AddLineSpec 0x0044D930)."""
    L.ballLines = [[] for _ in range(512)]
    for i, s in enumerate(L.lineSpecs):
        if s['start'] >= 0:
            for b in (s['start'], s['end']):
                if 0 <= b < 512:
                    L.ballLines[b].append(i & 0xFF)


# --------------------------------------------------------------------------- Add: added balls
def add_do_put_on(info):
    """AddClothingInfo::DoPutOn 0x00403DC0 (see the module docstring)."""
    pd = info['xb']
    L, nb = pd.L, pd.xb.nb
    balls = [list(r) for r in info['balls']]
    lines = [dict(li) for li in info['lines']]
    for k, r in enumerate(balls):
        if k == 0:
            r[B_BASE] = abs(r[B_BASE])
            if L.species == 0:
                r[B_BASE] = r[B_X] = r[B_Y] = r[B_Z] = 0
            if r[B_BASE] >= nb:
                p = _add_ball_at(L, r[B_BASE] - nb)
                r[B_BASE] = p['base']
                r[B_X] += p['x']
                r[B_Y] += p['y']
                r[B_Z] += p['z']
        else:
            p = balls[r[B_BASE]]
            r[B_BASE] = p[B_BASE]
            r[B_X] += p[B_X]
            r[B_Y] += p[B_Y]
            r[B_Z] += p[B_Z]
        if L.bodyArea[r[B_BASE]] in HEAD_AREAS:            # the table 0x005998A4
            r[B_AREA] = 0x14
        if L.species == 0:
            for f in (B_COLOR, B_OUTCOL):
                c = r[f]
                if 9 < c < 0x96:
                    r[f] = (cdiv(c - 10, 10) * 5 + 5) * 2 + 2
        r[B_GROUP] = _group(L, r[B_GROUP])
        r[B_TEX] = _tex(info, r[B_TEX])
        cf = info['copy_from'][k] if k < len(info['copy_from']) else -1
        if L.species != 0 and cf >= 0:
            r[B_COLOR] = L.color[cf]
            r[B_GROUP] = L.group[cf]
    if L.species != 0:
        # the counts cut or padded (0x004040AC..0x00404166): new BallAdd records (0x38 bytes) are
        # zero-filled by 0x00408510, new LinezInfo records (0x28) by ZeroLineSpecs 0x00408470 (no
        # item of the game's sets pads: Antennae, Arrow Hat and Giraffe Hat only cut)
        n = info['nballs']
        if n < len(balls):
            del balls[n:]
        else:
            balls += [[0] * 14 for _ in range(n - len(balls))]
        n = info['nlines']
        if n < len(lines):
            del lines[n:]
        else:
            lines += [zero_line_spec() for _ in range(n - len(lines))]
    info['bn'] = len(balls)
    info['ln'] = len(lines)
    bs, ls = add_xtra_ballz(pd, info['attach'], balls, lines)
    if bs is not None:
        info['bstart'] = bs
    if ls is not None:
        info['lstart'] = ls


def add_do_take_off(info):
    """AddClothingInfo::DoTakeOff 0x00404230: Linez::RemoveXtraBallz(+0x10C, +0x110, +0x120, +0x124)."""
    remove_xtra_ballz(info['xb'].L, info['bstart'], info['bn'], info['lstart'], info['ln'])


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def _free_run(n, lo, hi, free):
    """AddXtraBallz's search for n free entries in [lo, hi) (else the end, hi)."""
    i = lo
    while i < hi:
        while not free(i):
            i += 1
            if i >= hi:
                return i
        j = i
        while j < hi:
            if not free(j) or n <= j - i + 1:
                break
            j += 1
        if j >= hi or (n <= j - i + 1 and free(j)):
            return i
        i = j + 1
    return i


def _ab_dict(r, index):
    d = dict(zip(ADD_KEYS, r))
    d['index'] = index
    d['declaredBase'] = r[B_BASE]
    return d


def add_xtra_ballz(pd, attach, balls, lines):
    """Linez::AddXtraBallz(attach, balls, &bstart, lines, &lstart) 0x0044D0A0 -> (bstart, lstart)
    (None: not written).  Balls: a run of free records (bodyArea +0x28 == 0) in [Linez+0x10,
    +0xC), else appended; FixupAddBalls; +0xC = max; Linez::InitAddedBallz(start, n);
    FixupBodyAreas.  Lines: a run of free specs (start < 0) in [+0x37CC, +0x37D0), else appended;
    start / end += nb + bstart; AddLineSpec; +0x37D0 = max."""
    L, nb = pd.L, pd.xb.nb
    n = len(balls)
    if n <= 0:
        return None, None
    abl = L.addBalls
    s = _free_run(n, L.nAddOrig, len(abl), lambda i: abl[i]['bodyArea'] == 0)
    fixup_add_balls(pd, attach, balls, s)
    L.numAddBallz = len(abl)
    init_added_ballz_range(L, s, n)
    fixup_body_areas(L)
    sp = L.lineSpecs
    ls = _free_run(len(lines), L.nLinesOrig, len(sp), lambda i: sp[i]['start'] < 0)
    for k, li in enumerate(lines):
        d = dict(li)
        d['start'] += nb + s
        d['end'] += nb + s
        if ls + k < len(sp):
            sp[ls + k] = d
        else:
            sp.append(d)
        for b in (d['start'], d['end']):                # AddLineSpec 0x0044D930
            if 0 <= b < 512:
                L.ballLines[b].append((ls + k) & 0xFF)
    return s, ls


def fixup_add_balls(pd, attach, balls, start):
    """Linez::FixupAddBalls(attach, balls, start) 0x0044CDB0: the scale from the pet's base ball
    (species 0: attach.baseBallSize) and the [Adjust Clothing] record of the type; each record
    copied to start + k (omit cleared, its line list emptied), x / y XRound(v * d5), z rounded
    the same inline, + the adjustment offsets, size rounded(size * d3 * d4)."""
    L, xb = pd.L, pd.xb
    nb = xb.nb
    b0 = balls[0]
    if L.species == 0:
        real = attach[3]
    else:
        real = cdiv(xb.base[b0[B_BASE]] + L.sizeDiff[b0[B_BASE]], 2)
    d4 = float(attach[2]) / float(L.defaultScales[1])
    d3 = float(real) / (float(attach[3] + b0[B_SIZE]) * d4 - float(b0[B_SIZE]) * d4)
    adj = next((a for a in L.clothingAdjust.values() if a['slot'] == attach[0]), None)
    if adj is not None:
        d3 = d3 * adj['scale']
    d5 = d3 * (float(attach[1]) / float(L.defaultScales[0]))
    for k, r in enumerate(balls):
        i = start + k
        L.omit[nb + i] = False
        r = list(r)
        r[B_X] = xround(float(r[B_X]) * d5)
        r[B_Y] = xround(float(r[B_Y]) * d5)
        r[B_Z] = xround(float(r[B_Z]) * d5)
        if adj is not None:
            r[B_X] += adj['offset'][0]
            r[B_Y] += adj['offset'][1]
            r[B_Z] += adj['offset'][2]
        r[B_SIZE] = xround(float(r[B_SIZE]) * d3 * d4)
        d = _ab_dict(r, nb + i)
        if i < len(L.addBalls):
            L.addBalls[i] = d
        else:
            # +0xC = max(+0xC, start + n) at 0x0044D155: the pet's own records that RemoveXtraBallz
            # counted off are in again, as they were
            while len(L.addBalls) < i:
                L.addBalls.append(L.ownDropped[len(L.addBalls)])
            L.addBalls.append(d)
        if nb + i < 512:
            L.ballLines[nb + i] = []


def init_added_ballz_range(L, start, n):
    """Linez::InitAddedBallz(start, n) 0x0044D400: the records' colour (and base colour),
    outline colour, fuzz, group, outline type, texture, area into the per-ball arrays;
    CleanupTextureInfo; +0x1510C = max addGroup + 1 over the +0xC records."""
    nb = L.numBallz
    for i in range(start, start + n):
        ab = L.addBalls[i]
        b = nb + i
        if 0 <= b < 512:
            L.color[b] = L.baseColor[b] = ab['color']
            L.outlineColor[b] = ab['outlineColor']
            L.fuzz[b] = ab['fuzz']
            L.group[b] = ab['group']
            L.outlineType[b] = ab['outline']
            L.ballTexture[b] = ab['texture']
            L.bodyArea[b] = ab['bodyArea']
    L.numAddGroups = max([0] + [ab['addGroup'] + 1 for ab in L.addBalls])


def fixup_body_areas(L):
    """Linez::FixupBodyAreas 0x004493A0: each whisker's end ball area 14 (to the first start ==
    end), copied into its add record; then XSpeciesInfo::FixupBodyAreas (the head count: the port
    counts it where used)."""
    nb = L.numBallz
    for (s, e, _) in L.whiskers:
        if s == e:
            break
        if 0 <= e < 512:
            L.bodyArea[e] = 14
        if e >= nb and e - nb < len(L.addBalls):
            L.addBalls[e - nb]['bodyArea'] = 14


def remove_xtra_ballz(L, start, n, lstart, ln):
    """Linez::RemoveXtraBallz(start, n, lstart, ln) 0x0044D2D0: not the last records -> each
    omitted, area and size 0, texture -1, rotate 1, no paint balls (the +0x87F9 byte set); else
    +0xC -= n; then trailing free records dropped; FixupBodyAreas.  Lines alike (start = end =
    -1 or +0x37D0 -= ln, trailing start < 0 dropped).  Only the count +0xC goes down, the records
    stay in the Linez: the pet's own (below +0x10) are kept in L.ownDropped for fixup_add_balls.
    [ORIG-BUG OB-600] the free records at the end are dropped also below +0x10: a pet's own ball
    without a body area goes with its clothes."""
    nb = L.numBallz
    if start + n < len(L.addBalls):
        for i in range(start, start + n):
            L.omit[nb + i] = True
            L.addBalls[i]['bodyArea'] = 0
            L.addBalls[i]['ballSize'] = 0
            L.ballTexture[nb + i] = -1
            L.textureRotate[nb + i] = True
            L.paintBallz[nb + i] = []
    else:
        del L.addBalls[max(len(L.addBalls) - n, 0):]
    while L.addBalls and L.addBalls[-1]['bodyArea'] == 0:
        ab = L.addBalls.pop()
        if len(L.addBalls) < L.nAddOrig:
            L.ownDropped = {**getattr(L, 'ownDropped', {}), len(L.addBalls): ab}
    L.numAddBallz = len(L.addBalls)
    fixup_body_areas(L)
    sp = L.lineSpecs
    if lstart + ln < len(sp):
        for i in range(lstart, lstart + ln):
            sp[i] = dict(sp[i], start=-1, end=-1)
    else:
        del sp[max(len(sp) - ln, 0):]
    while sp and sp[-1]['start'] < 0:
        sp.pop()


# --------------------------------------------------------------------------- XBallz side
def clothes_add_ballz_changed(pd):
    """XBallz::ClothesAddBallzChanged 0x00429CB0: XBallz::InitAddedBallz 0x00429680 (its count
    = Linez+0xC; MorphAddedBallz(0, 100, 1), SetFatness(50, 1)), LoadTextures(1) 0x00429820, the
    4 GetCartesian cache slots invalidated.  Then (PORT) the drawer's scene rebuilt."""
    xb, L = pd.xb, pd.L
    L.numAddBallz = len(L.addBalls)
    xb.nadd = L.numAddBallz
    xb._init_added_ballz()
    xb.invalidate_cache()
    rebuild_scene(pd)


def rebuild_scene(pd):
    """PORT: the PetDrawer's render scene from the Linez again (tools/draw_pet.py)."""
    import render_ballz as RB
    sc = pd._static_scene()
    sc['texture_dirs'] = pd.scene.get('texture_dirs', [])
    pd.scene = RB.load_scene(sc, pd.pal, pd.itable)


def cartesian_xy(xb, st, rect, ball):
    fx = xb.get_cartesian(st)
    rec = fx['balls'][ball]
    return fx, rec[0] - fx['bbox'][0] + rect[0], rec[1] - fx['bbox'][1] + rect[1], rec


def ball_offset(xb, st, rect, ball):
    """XBallz::GetBallOffset(&pt, st, rect, ball) 0x0042A880."""
    _, x, y, _ = cartesian_xy(xb, st, rect, ball)
    return x, y


def hit_test_distance(xb, ball, rect, st, pt):
    """XBallz::HitTestDistance(ball, rect, st, pt) 0x0042D6A0: XRound(sqrt(z^2 + dy^2 + dx^2))."""
    _, x, y, rec = cartesian_xy(xb, st, rect, ball)
    dy, dx = y - pt[1], x - pt[0]
    return xround(math.sqrt(float(rec[2] * rec[2] + dy * dy + dx * dx)))


def hit_test_for_clothes(xb, rect, st, pt, extra):
    """XBallz::HitTestForClothes(rect, st, pt, extra) 0x0042D500: the balls from the front of the
    draw order (+0x9A20) back, active and not omitted: the first square hit (|d| < r) remembered;
    a clothing ball (area 0x13 / 0x14 or clothed by a Flat item) hit within r + extra -> it at
    once; else the remembered one (-1)."""
    fx = xb.get_cartesian(st)
    L = xb.L
    cl = getattr(L, 'clothing', None)
    ox, oy = rect[0] - fx['bbox'][0], rect[1] - fx['bbox'][1]
    first = -1
    for j in range(L.numBallz + L.numAddBallz - 1, -1, -1):
        i = xb.order[j]
        if not (i < xb.nb or xb.add_active[i - xb.nb] > 0) or L.omit[i] or i >= len(fx['balls']):
            continue
        r = fx['radii'][i]
        x, y = fx['balls'][i][0] + ox, fx['balls'][i][1] + oy
        if first < 0 and x - r < pt[0] < x + r and y - r < pt[1] < y + r:
            first = i
        if L.bodyArea[i] in CLOTHED_AREAS or (cl is not None and cl.flags[i]):
            r += extra
            if x - r < pt[0] < x + r and y - r < pt[1] < y + r:
                return i
    return first


def _glue(pet):
    return pet.vm.get_glue_ball(-1)


def _shift(pet, off0, off1):
    r = pet.s['rect']
    dx, dy = off0[0] - off1[0], off0[1] - off1[1]
    pet.set_draw_rect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy])


def put_on_nearest_empty_slot(pet, lst, pt):
    """Clothing::PutOnNearestEmptySlot(pet, list, pt) 0x00405940: each item whose type is in
    neither of the pet's lists, by HitTestDistance(DoGetBaseBall, draw rect, +0x31B8, pt); the
    nearest (the first on a tie) -> GetBallOffset(+0x3084, glue) before and after AddTo +
    ClothesAddBallzChanged, the draw rect moved by the difference (SetDrawRect)."""
    pd = pet.drawer
    cl = clothing_of(pd.L)
    rect = list(pet.s['rect'])
    best, bd = None, 0x7FFFFFFF
    for info in lst:
        if info is None:
            continue
        if any(q['type'] == info['type'] for q in cl.flat + cl.add):
            continue
        d = hit_test_distance(pd.xb, get_base_ball(info), rect, pet.vm.nbs, pt)
        if best is None or d < bd:
            best, bd = info, d
    if best is None:
        return False
    off0 = ball_offset(pd.xb, pet.vm.cbs, pet.s['rect'], _glue(pet))
    add_to(cl, best, pd)
    clothes_add_ballz_changed(pd)
    off1 = ball_offset(pd.xb, pet.vm.cbs, pet.s['rect'], _glue(pet))
    _shift(pet, off0, off1)
    return True


def remove_item_from_pet(pet, ball):
    """Clothing::RemoveItemFromPet(pet, ball, &spec) 0x00405B50 -> the item's ClothingSpec
    (type, dll, clz) or None.  Area 0x13 / 0x14: the last add item whose balls hold it
    (GetBallOffset before, textures out, DoTakeOff, ClearBeingWorn, erased,
    ClothesAddBallzChanged, the rect moved); else a clothed ball: the last flat item with a
    record for it (offset, ClothingInfo::TakeOff 0x004024D0, erased,
    FixupAfterClothingEvent 0x004058A0)."""
    pd = pet.drawer
    L, xb = pd.L, pd.xb
    cl = clothing_of(L)
    if not any(i['xb'] is not None for i in cl.flat + cl.add):
        return None
    if L.bodyArea[ball] in CLOTHED_AREAS:
        for k in range(len(cl.add) - 1, -1, -1):
            info = cl.add[k]
            if info['xb'] is not None and info['bstart'] <= ball - xb.nb < info['bstart'] + info['bn']:
                off0 = ball_offset(xb, pet.vm.cbs, pet.s['rect'], _glue(pet))
                _remove_textures(info)
                do_take_off(info)
                clear_being_worn(info)
                spec = spec_of(info)
                del cl.add[k]
                clothes_add_ballz_changed(pd)
                off1 = ball_offset(xb, pet.vm.cbs, pet.s['rect'], _glue(pet))
                _shift(pet, off0, off1)
                return spec
        return None
    if not cl.flags[ball]:
        return None
    for k in range(len(cl.flat) - 1, -1, -1):
        info = cl.flat[k]
        if info['xb'] is not None and any(r['ball'] == ball for r in info['recs']):
            off0 = ball_offset(xb, pet.vm.cbs, pet.s['rect'], _glue(pet))
            _remove_textures(info)                  # ClothingInfo::TakeOff 0x004024D0
            do_take_off(info)
            clear_being_worn(info)
            spec = spec_of(info)
            del cl.flat[k]
            clothes_add_ballz_changed(pd)           # FixupAfterClothingEvent 0x004058A0
            off1 = ball_offset(xb, pet.vm.cbs, pet.s['rect'], _glue(pet))
            r = pet.s['rect']
            pet.set_draw_rect([r[0] + off0[0] - off1[0], r[1] + off0[1] - off1[1],
                               r[2] + off0[0] - off1[0], r[3] + off0[1] - off1[1]])
            return spec
    return None


# --------------------------------------------------------------------------- ClothingSpec
def spec_of(info):
    """The ClothingSpec part of an info (+4..+0xC7): type, dll[64], clz[128]."""
    return {'type': info['type'], 'dll': info['dll'], 'clz': info['clz']}


def save_clothing_spec(cl):
    """Clothing::SaveClothingSpec 0x00405780: 17 cleared specs, spec[type] = each flat then add
    item's."""
    specs = [{'type': 0, 'dll': '', 'clz': ''} for _ in range(N_SPECS)]
    for info in cl.flat + cl.add:
        if 0 <= info['type'] < N_SPECS:
            specs[info['type']] = spec_of(info)
    return specs


def load_clothing_specs(cl, specs, species, warn=None):
    """Clothing::LoadClothingSpec(array) 0x00405580: the lists cleared; specs 1..16 with a DLL and
    a CLZ name -> LoadClothingSpec(spec) 0x00405500: OpenToyDLL 0x00401070, InitFromFile(clz,
    dll, type, species, lib) (reseeding the stream), AddTo(info, NULL).  -> all loaded."""
    cl.flat, cl.add = [], []
    ok = True
    for i in range(1, N_SPECS):
        s = specs[i]
        if not s['dll'] or not s['clz']:
            continue
        name = dll_name(s['dll'])
        try:
            clz, text = item_clz(name)
        except (OSError, KeyError, ValueError):
            ok = False
            continue
        infos = init_from_file(text, s['clz'], s['dll'], s['type'], species, [item_dir(name)], warn, live_textures(cl))
        if not infos:
            ok = False
            continue
        add_to(cl, infos[0], None)
    return ok


def decode_specs(raw):
    """The .pet pfarray<ClothingSpec, 17> (17 x 0xC4: u32 type, char dll[64], char clz[128])."""
    out = []
    for i in range(N_SPECS):
        b = raw[i * 0xC4:(i + 1) * 0xC4]
        t, = struct.unpack_from('<I', b, 0)
        dll = b[4:0x44].split(b'\0')[0].decode('latin-1')
        clz = b[0x44:0xC4].split(b'\0')[0].decode('latin-1')
        out.append({'type': t, 'dll': dll, 'clz': clz})
    return out


def encode_specs(specs):
    """decode_specs' inverse (zero-filled: SaveClothingSpec clears the array first)."""
    out = bytearray(N_SPECS * 0xC4)
    for i, s in enumerate(specs[:N_SPECS]):
        struct.pack_into('<I', out, i * 0xC4, s['type'] & 0xFFFFFFFF)
        d = s['dll'].encode('latin-1')[:63]
        c = s['clz'].encode('latin-1')[:127]
        out[i * 0xC4 + 4:i * 0xC4 + 4 + len(d)] = d
        out[i * 0xC4 + 0x44:i * 0xC4 + 0x44 + len(c)] = c
    return bytes(out)


def dress_loaded_pet(pet, specs):
    """LnzInfo::LoadClothes 0x00543C80 (LoadLinezFileStuff 0x0051A9E3, a .pet newer than 0x4D3)
    -> LoadClothingSpec on the ADULT Linez's Clothing (the lists, not worn: AddTo(info, NULL); PORT:
    the child's copy is never read).  They are put on by UpdateLinezFileStuff 0x0051AA30 (tools/
    petsensors.py; the last time in InitPetSprite's tail): Linez::Average gives the working Linez a
    copy of the adult's Clothing (what was put on since is lost [ORIG-BUG OB-184]), then
    XBallz::ReloadLinezFile 0x00429BF0 ends in PutOnAll(xb, true) (0x00429C9F: worn, no
    ClothesAddBallzChanged) and LoadChangedColors 0x0042CF40 takes them off (TakeOffAll ->
    ClothesAddBallzChanged), reloads the colours and puts them back (PutOnAll(xb, false) ->
    ClothesAddBallzChanged).  (LoadPetzInfo's own LoadChangedColors before it finds nothing worn:
    TakeOffAll returns the first item's +0xC8, NULL, so its PutOnAll does not run.)"""
    A = pet.drawer.load_growth().adult
    return load_clothing_specs(clothing_of(A), specs, A.species)


def dress_saved(pet, raw):
    """A loaded .pet's ClothingSpec array (petfile lnz.clothing_specs) on its pet, when one of them
    names a clothing DLL the port knows (else nothing: no Clothing made, the bytes kept as read,
    so a PetzInfo round trip of a never-dressed pet is unchanged).  -> dressed."""
    specs = decode_specs(raw)
    table = dll_table()
    if not any(s['dll'] and s['clz'] and dll_name(s['dll']) in table for s in specs[1:]):
        return False
    dress_loaded_pet(pet, specs)
    return True


def load_clothing_lnz(cl, L, warn=None):
    """Clothing::Clothing(LinezCache&, species) 0x00404FA0 (Linez::ReallyLoadLinezFile 0x0044CC92):
    the LNZ's [Flat Clothing] lines (each a FlatClothingInfo), then its [Add Clothing] lines (an
    AddClothingInfo), by ClothingInfo::InitFromLnz(line, species, &type) 0x004010E0:
      the slot = the kind's index + 1 (17: unknown); dll "none" -> false, type = the slot:
      RemoveSlot(type, NULL) (0x00405110);
      else LoadAndCheckLibrary(dll), SetupCache(clz, g_ClothingSeedBySpecies[species], lib)
      (0x0040144A; reseeds the stream, Randomize at its end), SetFilePosition(the section of the
      info's OWN class, vtable +8: a [Flat Clothing] line naming an Add item fits nothing, unlike
      InitFromFile), records parsed until one is of the slot -> AddTo(info, NULL) (0x004050FF:
      one item a slot, the last line wins); none -> nothing.
    Only the lists: worn by XBallz::ReloadLinezFile (dress_lnz)."""
    warn = warn or (lambda m: None)
    for recs, parse, sect in ((L.flatClothing, parse_flat, '[Flat Clothing]'),
                              (L.addClothing, parse_add, '[Add Clothing]')):
        for r in recs:
            if r['removesSlot']:
                remove_slot(cl, r['slot'])
                continue
            name = dll_name(r['dll'])
            try:
                text = item_clz(name)[1]
            except (OSError, KeyError, ValueError):
                warn('%s: no item %r' % (sect, r['dll']))
                continue
            c = clz_cache(text, L.species, r['clz'], warn)
            if not c.has(sect):
                continue
            cur = Cursor(c.lines(sect))
            live = live_textures(cl)
            info = parse(cur, [item_dir(name)], warn, live)
            while info is not None and info['type'] != r['slot']:
                info = parse(cur, [item_dir(name)], warn, live)
            if info is not None:
                info['clz'], info['dll'] = r['clz'][:127], r['dll'][:63]
                add_to(cl, info, None)


def dress_lnz(pet):
    """A new pet in the clothes of its own LNZ (tools/petinit.py NewPet: a host, or a breed whose
    variation names some): the Clothing its adult Linez was loaded with (load_clothing_lnz), the
    lists only.  They are put on by UpdateLinezFileStuff, as a loaded pet's (dress_loaded_pet): on
    every age change again.  A loaded .pet newer than 0x4D3 has its specs instead: LnzInfo::LoadClothes
    0x00543C80 throws this Clothing away.  No draw is left in the stream: each SetupCache ends in
    Randomize on the clock of the LNZ's own.  -> dressed."""
    A = pet.drawer.load_growth().adult
    if not A.flatClothing and not A.addClothing:
        return False
    A.clothing = None
    load_clothing_lnz(clothing_of(A), A)
    return True


def dress_for_test(pet, names):
    """PORT (test setup): each item's first info for the pet's species, AddTo + ClothesAddBallzChanged
    (PutOnNearestEmptySlot without the hit test and the rect shift; the CLZ parse does not touch
    the stream here)."""
    pd = pet.drawer
    cl = clothing_of(pd.L)
    for name in names:
        clz, text = item_clz(name)
        infos = init_from_file(text, clz, dll_path(name), 0, pd.L.species, [item_dir(name)])
        add_to(cl, infos[0], pd)
        clothes_add_ballz_changed(pd)


# --------------------------------------------------------------------------- the toys
def init_clot(run, t, name):
    """Clot::InitClot(name, dll, lib) 0x005737B0: the dog list (species 2) then the cat list
    (species 1) from <name>.clz; Clot+4 (the pet) NULL."""
    import petinit
    clz, text = item_clz(name)
    dirs = [item_dir(name)]
    dll = dll_path(name)
    t['vars']['clot'] = {
        'pet': None,
        'dog': init_from_file(text, clz, dll, 0, 2, dirs),
        'cat': init_from_file(text, clz, dll, 0, 1, dirs)}
    petinit.randomize(run)                     # each InitFromFile's SetupCache -> Randomize 0x0046BA90


def pets_in_area(run):
    """Area_CollectHosts 0x0048B340(g_CurrentArea, list, PetzMatch(0), 0, 0)."""
    import spritesearch as SS
    out = []
    SS.get_host_list(SS.area_host(run), out, SS.PetzMatch(SS.M_ALL), 0, run)
    return out


def get_is_before(run, p, q):
    """AlpoSprite::GetIsBefore(q, true) 0x00521AD0 (vslot 0x1B8): a fresh GetHostList(area,
    Match(), 2) (0x0048B340); false when q comes after p in it, else true (p missing too)."""
    import spritesearch as SS
    out = []
    SS.get_host_list(SS.area_host(run), out, SS.Match(), SS.F_ALL, run)
    for i, x in enumerate(out):
        if x is p:
            return not any(y is q for y in out[i + 1:])
    return True


def drop_on_pet(run, t, pt):
    """Clot::DropOnPet(pt) 0x00573840 (vslot 8): only in the Clothes Closet; the first pet whose
    draw rect holds pt (pt in the case's rect: only a pet GetIsBefore(case, 1), vslot 0x1B8) and
    PutOnNearestEmptySlot(its species' list) -> CreateHeadShot(0xF3) (vslot 0x450), Clot+4 = it."""
    if run.name != 'Clothes_Closet':
        return False
    clot = t['vars']['clot']
    case = getattr(run, 'case', None)
    for s in pets_in_area(run):
        r = s['rect']
        if not (r[0] <= pt[0] < r[2] and r[1] <= pt[1] < r[3]):
            continue
        if case is not None and case.s is not None:
            c = case.s['rect']
            if c[0] <= pt[0] < c[2] and c[1] <= pt[1] < c[3] and not get_is_before(run, s, case.s):
                continue
        pet = s['pet']
        lst = clot['dog'] if pet.species == 2 else clot['cat']
        if put_on_nearest_empty_slot(pet, lst, pt):
            run.event(s, 'createHeadShot', HEAD_SHOT)
            create_head_shot(pet)
            clot['pet'] = pet
            return True
    return False


def _adj_init(beh, run, t, first):
    """The DLL's InitToyExtraCode 0x10001120 (DLL_TABLE).  Plaid Sweater's alone has no `sar eax, 2` between its
    rand() and cdq / idiv (0x10001161): rand() % mod."""
    if not first:
        return
    sh = 0 if t['toy'] == 'Plaid Sweater' else 2
    for i, base, mod in dll_info(t['toy'])['adj']:
        beh.set_adj(t, i, base if mod is None else (run.rand() >> sh) % mod + base)


def _dropped(beh, run, t, dropped, resting, base):
    """RunClicksDropped: Sprite_Clot_Flat 0x00573D60 / Sprite_Clot_More 0x00574140 (the same):
    DropOnPet(GetDrawPoint) -> the pet's PushEvent(0xF, this, cursor), PlayFoleySound(1, -1),
    SetShouldIBeDeleted(1); else ToySprite::RunClicksDropped 0x00567E80."""
    from scenebeh._engine import get_draw_point
    from toybeh._grab import CURSOR
    if drop_on_pet(run, t, get_draw_point(t)):
        pet = t['vars']['clot']['pet']
        if pet.brain is not None:
            pet.brain.push_event(E_PUT_ON, t, CURSOR)
        beh.foley(run, t, 1, -1)
        beh.set_should_i_be_deleted(run, t)
        return
    base(run, t, dropped, resting)


def toy_class(name):
    """The Sprite_Clot_* behaviour for an item (dll_info's kind)."""
    from toybeh._grab import GrabToy, toy_run_clicks_dropped
    from toybeh._toy_sprite3d import ToySprite3D

    class ClotFlat(GrabToy):
        """Sprite_Clot_Flat (vtable 0x005A5B78): GetHoldMagic 0x00573B30, InitToy 0x00573CB0,
        RunClicksDropped 0x00573D60."""
        HOLD_MAGIC = HOLD_MAGIC_FLAT
        KIND = 'Flat'

        def init_extra(self, run, t, first):
            _adj_init(self, run, t, first)

        def init_toy_after(self, run, t, first):
            """Sprite_Clot_Flat::InitToy's tail: SetAdjValue(0, 1), (0x15, 0xF), string 1002,
            Clot::InitClot."""
            self.set_adj(t, 0, 1)
            self.set_adj(t, 0x15, 0xF)
            init_clot(run, t, t['toy'])

        def run_clicks_dropped(self, run, t, dropped, resting):
            _dropped(self, run, t, dropped, resting,
                     lambda r, q, a, b: toy_run_clicks_dropped(r, self, q, a, b))

    # The hats whose DLLs override GetGrabbedX / Y (vslots 0x320 / 0x324, 0x100013E0 and 0x100013F0: a constant) and
    # GetRestingX / Y (0x32C / 0x330: a call of the grabbed one); the other 95 leave ToySprite3D's 0
    TILTS = {'Black Cap': (0, 0x20), 'White Fedora': (0, 0x20), 'Blue Baseball Cap': (0, -0x20), 'Pink Bow': (0x18, 0),
             'Wedding Veil': (-0x10, -0x10)}

    class ClotMore(ToySprite3D, GrabToy):
        """Sprite_Clot_More (vtable 0x005A5EE0, a ToySprite3D): InitToy 0x00574040,
        RunClicksDropped 0x00574140, PlayFoleySound 0x005741D0 (AlpoSprite's), GetFreeBallToAttachTo
        0x005741F0 (both balls 0); RunClicksGrabbed is ToySprite3D's 0x00568A30
        (toybeh/_toy_sprite3d.py, first in the MRO).  Its body is the CLOTHES ballz
        (tools/toyballz.py: Petz 4 Rez LNZ / BHD / SCP CLOTHES, one ball, species 0) wearing the
        dog version of the item; ToySprite3D's RunUpdate / RunClicksDropped / RemInHostExtraCode
        drive it."""
        KIND = 'More'
        LNZ = 'CLOTHES'

        def init_extra(self, run, t, first):
            _adj_init(self, run, t, first)

        def get_grabbed_x(self, run, t):
            return TILTS.get(t['toy'], (0, 0))[0]

        def get_grabbed_y(self, run, t):
            return TILTS.get(t['toy'], (0, 0))[1]

        def get_resting_x(self, run, t, b):
            return self.get_grabbed_x(run, t)

        def get_resting_y(self, run, t, b):
            return self.get_grabbed_y(run, t)

        def init_toy_after(self, run, t, first):
            """Sprite_Clot_More::InitToy's tail: SetAdjValue(0, 1), (0x15, 0xF), InitClot,
            InitToyLnzAndScp("Clothes", 0x3CDC, NULL) (vslot 0x31C), then when the dog list is not
            empty (Clot+0xC) its first item -> Clothing::AddTo(own Linez +0x3CA4's Clothing, item,
            NULL) + PutOnAll(own XBallz +0x3080, false): the Add DoPutOn on a species 0 Linez (the
            first ball's base and offsets 0, the colours folded, scaled by the item's
            baseBallSize), a Flat item's DoPutOn does nothing (the bare ball)."""
            self.set_adj(t, 0, 1)
            self.set_adj(t, 0x15, 0xF)
            init_clot(run, t, t['toy'])
            self.init_lnz_and_scp(run, t)
            dog = t['vars']['clot']['dog']
            if dog:
                pd = t['ballz'].drawer
                cl = clothing_of(pd.L)
                add_to(cl, dog[0], None)
                put_on_all(cl, pd, False)

        def get_free_ball_to_attach_to(self, run, t, attach3d, other):
            """Sprite_Clot_More::GetFreeBallToAttachTo 0x005741F0: both 0."""
            return 0, 0

        def run_clicks_dropped(self, run, t, dropped, resting):
            """Sprite_Clot_More::RunClicksDropped 0x00574140: not dropped on a pet ->
            ToySprite3D::RunClicksDropped 0x00568B20 (0x005741B4)."""
            _dropped(self, run, t, dropped, resting,
                     lambda r, q, a, b: ToySprite3D.run_clicks_dropped(self, r, q, a, b))

        def draw_items(self, run, t):
            """ToySprite3D::Draw 0x0056A0C0: the ballz ('pet_draw', tools/toyballz.py)."""
            return []

    return ClotMore if dll_info(name)['kind'] == 'More' else ClotFlat


def take_off(run, pet, ball):
    """PetSprite::RunClicks' Clothes Closet branch after HitTestForClothes (0x0054E6F3..
    0x0054E7B4): RemoveItemFromPet -> CreateHeadShot(0xF3); DLLNew(2, spec dll) +
    dynamic_cast<ToySprite>; the pet's PushEvent(0x10, item, cursor); item InitToy(1, NULL)
    (vslot 0x2DC), SetGrabbing(cursor, 0) (vslot 0x224), PlayFoleySound(0, -1) (vslot 0x2AC);
    Oberon::MoveAlpoToHere(item, -1).  -> the item or None."""
    from toybeh._grab import CURSOR, set_grabbing
    from closet import make_grabbable
    spec = remove_item_from_pet(pet, ball)
    if spec is None:
        return None
    run.event(pet.s, 'createHeadShot', HEAD_SHOT)
    create_head_shot(pet)
    t = run.dll_new(dll_name(spec['dll']))
    if pet.brain is not None:
        pet.brain.push_event(E_TAKEN_OFF, t, CURSOR)
    run.init_toy(t, True)
    make_grabbable(run, t)
    b = run.beh[t['id']]
    set_grabbing(run, t, CURSOR, None)
    b.foley(run, t, 0, -1)
    run.move_to_area(t)
    return t


# --------------------------------------------------------------------------- checks
def check_all():
    names = sorted(os.listdir(os.path.join(ROOT, 'res', 'Clothes')))
    bad = 0
    kinds = {}
    for d in names:
        name = d.replace('_', ' ')
        try:
            clz, text = item_clz(name)
        except (OSError, KeyError) as e:
            print('%-34s %s' % (d, e))
            bad += 1
            continue
        for sp in (2, 1):
            w = []
            infos = init_from_file(text, clz, dll_path(name), 0, sp, [item_dir(name)], w.append)
            if not infos:
                print('%-34s species %d: nothing parsed' % (d, sp))
                bad += 1
            for i in infos:
                kinds[i['kind']] = kinds.get(i['kind'], 0) + 1
                if i['type'] == 17:
                    w.append('unknown type')
                if any(t is None for t in i['textures']):
                    w.append('texture not found')
            for m in w:
                print('%-34s species %d: %s' % (d, sp, m))
    print('%d items, %s, %d failures' % (len(names), kinds, bad))
    return 1 if bad else 0


def main(argv):
    if '--table' in argv:
        print(json.dumps(dll_table(), indent=0))
        return 0
    return check_all()


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
