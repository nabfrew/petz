#!/usr/bin/env python3
"""Reference parser for Petz 4 LNZ ("Linez") files, emulating the game's own code.

Spec: docs/reverse-engineering/lnz.md.  Every rule below is taken from the disassembly of Petz 4.exe
(addresses in docs/reverse-engineering/lnz.md); nothing is inferred from the data files.

  python tools/lnz.py res/Catz/Calico/LNZ/CA.lnz                 summary
  python tools/lnz.py res/Catz/Calico/LNZ/CA.lnz --json          full decoded Linez
  python tools/lnz.py res/Catz/Calico/LNZ/CA.lnz --sections      resolved section text
  python tools/lnz.py FILE --seed S        seed of LinezCache::SetupCache (default 1)
  python tools/lnz.py FILE --variation N   force every '#' block to pick variant N
                                            (clamped to the block size) instead of rand
  python tools/lnz.py FILE --num-ballz N   override numBallz (normally from the BHD)
  python tools/lnz.py --check-all          parse every res/**/*.lnz, report problems

Pipeline (as in the game):
  1. LinezCache::SetupCache 0x0040F820: srand(seed+1); 26 "letter seeds" = rand()>>2.
  2. LinezCache::_parseFile 0x0040F0F0 for the file, then for the file named by its
     [Default Linez File] section, and so on.  The first file that defines a section
     wins; later (master) files cannot add lines to it.
  3. Linez::ReallyLoadLinezFile 0x0044B0F0 decodes the sections into a Linez object.
"""
import argparse
import glob
import json
import math
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RES = os.path.join(ROOT, 'res')

INT_MIN = -0x80000000
INT_MAX = 0x7FFFFFFF


def s32(v):
    v &= 0xFFFFFFFF
    return v - 0x100000000 if v & 0x80000000 else v


def c_isspace(ch):
    return ch in ' \t\n\v\f\r'


def c_isdigit(ch):
    return '0' <= ch <= '9'


# --------------------------------------------------------------------------- MSVCRT
class MsvcRand:
    """MSVCRT srand/rand (per-thread LCG)."""

    def __init__(self, seed=1):
        self.state = seed & 0xFFFFFFFF

    def srand(self, seed):
        self.state = seed & 0xFFFFFFFF

    def rand(self):
        self.state = (self.state * 214013 + 2531011) & 0xFFFFFFFF
        return (self.state >> 16) & 0x7FFF


def atoi(s):
    """MSVCRT atoi: skip white space, optional sign, decimal digits, 32-bit wrap."""
    i, n = 0, len(s)
    while i < n and c_isspace(s[i]):
        i += 1
    neg = False
    if i < n and s[i] in '+-':
        neg = s[i] == '-'
        i += 1
    v = 0
    while i < n and c_isdigit(s[i]):
        v = (v * 10 + ord(s[i]) - 48) & 0xFFFFFFFF
        i += 1
    return s32(-v if neg else v)


def strtod(s):
    """MSVCRT strtod(s, NULL) 0x78015DA4 on a buffer istream::getdouble produced: the longest prefix
    `[sign] (digits [. [digits]] | . digits) [e [sign] digits]`, 0.0 when there is none ("-",
    ".", "e5").  The value is rounded as _ld12tod 0x78001D23 does, not to nearest-even: the
    53-bit mantissa goes up only if the round bit is set and _ZeroTail 0x78027F64 finds a bit
    below it, but that test starts one bit late, so a remainder of exactly 3/4 (and 1/2) of a unit
    is dropped.  Only possible with more than 15 digits or a positive exponent (no shipped number).
    PORT: the powers of ten are exact here and 80-bit products in the original, so about 1 in 30000
    random numbers of 18 or more digits is 1 ulp off, and a negative underflow below about 1e-4950 is
    -0.0 there (tools/emu_tests.py istream; no shipped number).
    A result below the smallest normal double is +0.0."""
    m = _NUM.match(s)
    if not m:
        return 0.0
    ip, fp = m.group(2) or '', m.group(3) or m.group(4) or ''
    digits = (ip + fp).lstrip('0')
    e10 = int(m.group(5) or 0) - len(fp)
    neg = m.group(1) == '-'
    if not digits:
        return -0.0 if neg else 0.0
    if len(digits) + e10 > 310:
        v = math.inf
    elif len(digits) + e10 < -330:
        return 0.0
    elif len(digits) <= 15 and e10 <= 0:
        v = float(m.group(0))
        v = -v if neg else v
    else:
        num, den = int(digits) * 10 ** max(e10, 0), 10 ** max(-e10, 0)
        k = num.bit_length() - den.bit_length() - 52        # num / den = (q + rem / d) * 2^k
        while True:
            n, d = (num, den << k) if k >= 0 else (num << -k, den)
            q, rem = divmod(n, d)
            if q >> 52:
                break
            k -= 1
        if 2 * rem > d and 4 * rem != 3 * d:
            q += 1
        try:
            v = math.ldexp(q, k)
        except OverflowError:
            v = math.inf
    if v < 2.0 ** -1022:                    # ERANGE: strtod returns fldz, without the sign
        return 0.0
    return -v if neg else v


_NUM = re.compile(r'([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?')


def strtol(s, base):
    """MSVCRT strtol on a buffer produced by istream::getint (already validated)."""
    i, n = 0, len(s)
    neg = False
    if i < n and s[i] in '+-':
        neg = s[i] == '-'
        i += 1
    if base == 0:
        if i < n and s[i] == '0':
            base = 16 if i + 1 < n and s[i + 1] in 'xX' else 8
        else:
            base = 10
    if base == 16 and i + 1 < n and s[i] == '0' and s[i + 1] in 'xX':
        i += 2
    v = 0
    while i < n:
        d = int(s[i], 36) if s[i].isalnum() else 99
        if d >= base:
            break
        v = v * base + d
        i += 1
    if neg:
        v = -v
    return max(INT_MIN, min(INT_MAX, v))


# --------------------------------------------------------------------------- MSVCIRT
EOFBIT, FAILBIT, BADBIT = 1, 2, 4


class IStream:
    """Old MSVCIRT istrstream over one LNZ line (skipws on, basefield 0).

    >>int  (0x780A51FF): ipfx fails on non-good state or EOF after white space ->
             value unchanged; otherwise getint; if no digit was accepted failbit is
             set, the consumed chars are put back and the value becomes strtol("")=0.
    >>double: ipfx failure or no char accepted -> unchanged (read_double).
    """

    def __init__(self, text):
        self.s = text
        self.pos = 0
        self.state = 0

    # -- helpers
    def eof(self):
        return bool(self.state & EOFBIT)

    def failed(self):
        return bool(self.state & (FAILBIT | BADBIT))

    def _peekc(self):
        return self.s[self.pos] if self.pos < len(self.s) else None

    def eatwhite(self):
        while self.pos < len(self.s) and c_isspace(self.s[self.pos]):
            self.pos += 1
        if self.pos >= len(self.s):
            self.state |= EOFBIT

    ws = eatwhite

    def _ipfx(self):
        if self.state:
            self.state |= FAILBIT
            return False
        self.eatwhite()
        if self.state:
            self.state |= FAILBIT
            return False
        return True

    # -- extractors
    def read_int(self, cur):
        if not self._ipfx():
            return cur
        buf = []
        base = 0
        digits = 0
        signlen = 1
        while True:
            c = self._peekc()
            if c is None:
                self.state |= EOFBIT
                break
            i = len(buf)
            if i == 0 and c in '+-':
                signlen += 1
                ok = True
            else:
                ok = None
                if i == signlen and buf[i - 1] == '0':
                    if c in 'xX' and base in (0, 16):
                        base = 16
                        digits = 0
                        ok = True
                    elif base == 0:
                        base = 8
                        ok = 'digit'
                if ok is None:
                    ok = 'xdigit' if base == 16 else 'digit'
                if ok == 'xdigit':
                    if c in '0123456789abcdefABCDEF':
                        digits += 1
                        ok = True
                    else:
                        ok = False
                elif ok == 'digit':
                    if c_isdigit(c) and not (base == 8 and c > '7'):
                        digits += 1
                        ok = True
                    else:
                        ok = False
            if not ok:
                break
            buf.append(c)
            self.pos += 1
            if len(buf) >= 15:
                break
        if digits == 0:
            self.state |= FAILBIT
            if buf:                         # each sputbackc clears eofbit again (0x780A5115): "-" ends 2, not 3
                self.state &= ~EOFBIT
            self.pos -= len(buf)
            buf = []
        return strtol(''.join(buf), base)

    def read_double(self, cur):
        """istream::operator>>(double&) 0x780A44C0: ipfx(0); n = getdouble(buf, 28); if n > 0 the
        value is strtod(buf) (MSVCRT import 0x780A901C), even when getdouble set failbit (no
        mantissa digit: "-" or "." give 0.0); otherwise unchanged.

        istream::getdouble 0x780A4D46 (buflen 28), one char at a time (sgetc / snextc):
        EOF -> eofbit, stop; '+'/'-' only as the first char or right after the 'e'; '.' once and
        not after the 'e'; 'e'/'E' once (it also closes the '.'); a digit counts as mantissa
        (before the 'e') or exponent; anything else stops (not consumed).  Afterwards an 'e' with
        no exponent digit (fExp == 1, also "e+") is put back: sputbackc(buffer[i]) 0x780A1E90
        steps the stream back one char and stores buffer[i] there, i-- and eofbit cleared.  The
        put-back char is buffer[i], one past the last char read: a stale byte of operator>>'s
        uninitialised 28-byte stack buffer, so the stream position re-reads garbage instead of the
        'e' / sign.  PORT: the stream keeps its own char there (the stale byte is unknowable; no
        shipped LNZ has such a number).  [ORIG-BUG OB-150]  failbit if no mantissa digit or
        i == 28; then buffer[i] = 0, which for i == 28 is one byte past the buffer.
        [ORIG-BUG OB-151]"""
        if not self._ipfx():
            return cur
        s = self.s
        buf = []
        digit = dec = exp = 0
        while len(buf) < 28:
            c = self._peekc()
            if c is None:
                self.state |= EOFBIT
                break
            if c in '+-' and (len(buf) == 0 or exp == 1):
                pass
            elif c == '.' and not exp and not dec:
                dec = 1
            elif c in 'eE' and not exp:
                dec += 1
                exp = 1
            elif c_isdigit(c):
                if exp:
                    exp += 1
                else:
                    digit += 1
            else:
                break
            buf.append(c)
            self.pos += 1
        if exp == 1:                        # an 'e' without exponent digits: put one char back
            buf.pop()
            self.pos -= 1                   # PORT: the original stores a stale byte there [ORIG-BUG OB-150]
            self.state &= ~EOFBIT
        if not digit or len(buf) == 28:
            self.state |= FAILBIT
        if not buf:
            return cur
        return strtod(''.join(buf))

    def read_word(self, cur):
        if not self._ipfx():
            return cur
        p = self.pos
        while self.pos < len(self.s) and not c_isspace(self.s[self.pos]):
            self.pos += 1
        if self.pos >= len(self.s):
            self.state |= EOFBIT
        return self.s[p:self.pos]

    def read_char(self):
        if not self._ipfx():
            return None
        c = self.s[self.pos]
        self.pos += 1
        return c

    def get(self):
        """istream::get() (no white-space skip)."""
        if self.state:
            self.state |= FAILBIT
            return None
        c = self._peekc()
        if c is None:
            self.state |= EOFBIT | FAILBIT
            return None
        self.pos += 1
        return c

    def get_until(self, maxlen, delim):
        """istream::get(char*, n, delim): up to n-1 chars, stops before delim."""
        if self.state:
            self.state |= FAILBIT
            return ''
        p = self.pos
        while self.pos < len(self.s) and self.pos - p < maxlen - 1 and self.s[self.pos] != delim:
            self.pos += 1
        if self.pos >= len(self.s):
            self.state |= EOFBIT
        if self.pos == p:
            self.state |= FAILBIT
        return self.s[p:self.pos]

    def peek(self):
        if self.state:
            return None
        c = self._peekc()
        if c is None:
            self.state |= EOFBIT
        return c

    def putback(self, c):
        if not self.state and self.pos > 0:
            self.pos -= 1

    def skip_comma(self):
        """SkipComma 0x004063A0: ws; if !eof { >>char c; if c != ',' putback(c) }."""
        self.ws()
        if not self.eof():
            c = self.read_char()
            if c is not None and c != ',':
                self.putback(c)


def fix_color(c):
    """Linez::FixColor 0x0044F720 (also inlined): 0->244, 255->245, 8->248, 9->7."""
    return {0: 244, 255: 245, 8: 248, 9: 7}.get(c, c)


# --------------------------------------------------------------------------- files
class Resolver:
    """Maps a name as written in an LNZ ([Default Linez File], [Little one]) to a file
    under res/.  The game asks XMemory::XFindNamedResource 0x00417010 for resource
    <basename w/o extension> of type <extension> in: the pet's own module(s), the exe,
    then every loaded *_Rez DLL.  The directory part of the name is ignored."""

    def __init__(self):
        self.index = {}
        for p in sorted(glob.glob(os.path.join(RES, '**', '*.*'), recursive=True)):
            if os.path.isfile(p):
                self.index.setdefault(os.path.basename(p).upper(), []).append(p)

    @classmethod
    def shared(cls):
        """One index of res/ for the process."""
        if '_shared' not in cls.__dict__:
            cls._shared = cls()
        return cls._shared

    def find(self, name, ref_path):
        base = name.replace('/', '\\').split('\\')[-1].strip()
        stem, _, ext = base.rpartition('.')
        if not stem:
            stem, ext = base, 'lnz'
        key = (stem + '.' + ext.strip()).upper()
        cands = self.index.get(key, [])
        if not cands:
            return None, []
        refdir = os.path.dirname(os.path.abspath(ref_path))
        same = [c for c in cands if os.path.dirname(os.path.abspath(c)) == refdir]
        rez = [c for c in cands if '_Rez' in c]
        ordered = same + [c for c in rez if c not in same] + [c for c in cands if c not in same and c not in rez]
        return ordered[0], ordered


# in-memory Linez texts by upper-case file name (a newborn's LnzInfo text: tools/genetics.py
# newborn_lnz); read_lnz_text serves them before the files
MEM_LNZ = {}


def read_lnz_text(path):
    """XMemory::XLoadFromFile(name,"rt") 0x00416A20 / XReallyLoadFromResource
    0x00416D40: text mode drops every CR byte and appends a NUL."""
    mem = MEM_LNZ.get(os.path.basename(path).upper())
    if mem is not None:
        return mem.replace('\r', '')
    with open(path, 'rb') as f:
        data = f.read()
    return data.replace(b'\r', b'').decode('latin-1')


# --------------------------------------------------------------------------- cache
class LinezCache:
    """LinezCache + LinezDict (section name -> list of comment-stripped lines)."""

    def __init__(self, seed, force_variation=None, warn=None):
        self.seed = seed & 0xFFFFFFFF
        self.force = force_variation
        self.warn = warn or (lambda m: None)
        self.rng = MsvcRand()
        self.sections = {}           # name -> [lines]   (insertion order kept)
        self.section_file = {}       # name -> file that defined it
        self.chain = []
        # SetupCache 0x0040F820: srand(seed+1); letter[i] for i = 25 .. 0
        self.rng.srand(self.seed + 1)
        self.letter = [0] * 26
        for i in range(25, -1, -1):
            self.letter[i] = self.rng.rand() >> 2
        self.choices = []            # (file, line#, header, n, chosen) log

    @staticmethod
    def strip_comments(line):
        """LinezCache::_stripComments 0x0040F6B0."""
        cut = [p for p in (line.find('//'), line.find(';')) if p >= 0]
        if not cut:
            return line
        line = line[:min(cut)]
        return line.rstrip(' \t\n\v\f\r')

    def parse_file(self, text, fname):
        """LinezCache::_parseFile 0x0040F0F0. Returns the [Default Linez File] line."""
        self.chain.append(fname)
        self.rng.srand(self.seed)
        randlist = []
        counter = 0

        def rl(k):
            while k >= len(randlist):
                randlist.append(self.rng.rand() >> 2)
            return randlist[k]

        in_section = is_default = skip = False
        cur = None
        default_name = None
        var_count = 0
        chosen = 0
        pos = 0
        n = len(text)
        lineno = 0
        while True:
            # skip leading white space but not past '\n'
            while pos < n and text[pos] != '\n' and c_isspace(text[pos]):
                pos += 1
            if pos >= n:
                break
            e = text.find('\n', pos)
            if e < 0:
                line, pos = text[pos:], n
            else:
                line, pos = text[pos:e], e + 1
            lineno = text.count('\n', 0, pos - 1) + 1
            if line.startswith(';') or line.startswith('//'):
                continue
            if in_section and (line == '' or line.startswith('[')):
                if not skip:
                    self.sections[cur].append('')        # AddLine("") terminator
                in_section = is_default = skip = False
            if line.startswith('['):
                rb = line.find(']')
                if rb < 0:
                    self.warn('%s:%d: section header without "]" (game writes through NULL)' % (fname, lineno))
                    continue
                name = line[:rb + 1]
                in_section = True
                found = name in self.sections
                skip = found
                if name == '[Default Linez File]':
                    is_default = True
                    skip = True
                elif not found:
                    self.sections[name] = []
                    self.section_file[name] = fname
                cur = name
                continue
            if line == '':
                continue
            if not in_section:
                self.warn('%s:%d: line in lnz file not inside section: %s' % (fname, lineno, line))
                continue
            if line.startswith('#'):
                p = 1
                while p < len(line) and c_isspace(line[p]):
                    p += 1
                if p < len(line) and line[p] == '#':
                    var_count = chosen = 0
                    continue
                num = atoi(line[p:])
                p += 1
                while p < len(line) and c_isdigit(line[p]):
                    p += 1
                if var_count > 0:
                    var_count = num
                    continue
                how = ''
                if p < len(line) and line[p] == '.':
                    q = line[p + 1:p + 2]
                    if q and c_isdigit(q):
                        k = atoi(line[p + 1:])
                        r = rl(k)
                        how = 'list[%d]' % k
                    else:
                        li = ord(q.lower()) - 97 if q else -97
                        if 0 <= li < 26:
                            r = self.letter[li]
                            how = 'letter %s' % q.upper()
                        else:
                            self.warn('%s:%d: "#n." suffix %r is not a letter (game reads outside letterSeed[])' % (fname, lineno, q))
                            r = 0
                            how = 'bad letter'
                else:
                    r = rl(counter)
                    how = 'list[%d] (seq)' % counter
                    counter += 1
                if num == 0:
                    self.warn('%s:%d: "#0" block header (game divides by zero)' % (fname, lineno))
                    chosen = 0
                else:
                    # C '%' (idiv): sign of the dividend; r = rand()>>2 >= 0, so r % |num|
                    chosen = r % abs(num) + 1
                if self.force is not None and num > 0:
                    chosen = max(1, min(num, self.force))
                self.choices.append((fname, lineno, line.strip(), num, chosen, how))
                var_count = num
                continue
            if var_count > 0 and var_count != chosen:
                continue
            if is_default:
                if default_name is None:
                    default_name = line
                continue
            if skip:
                continue
            self.sections[cur].append(self.strip_comments(line))
        if in_section and not skip:
            self.sections[cur].append('')
        return default_name

    # LinezDict::SetFilePosition / GetNextLine
    def lines(self, name):
        """Lines of a section up to the first empty one (GetNextLine 0x0040ECF0)."""
        out = []
        for ln in self.sections.get(name, []):
            if ln == '':
                break
            out.append(ln)
        return out

    def has(self, name):
        return name in self.sections

    def first_line(self, name):
        """LinezGetz 0x0040F9B0: first line, or None if none / empty."""
        ls = self.lines(name)
        return ls[0] if ls else None


def load_cache(path, seed=1, force_variation=None, resolver=None, warn=None):
    """LinezCache::SetupCache: parse path then follow [Default Linez File]."""
    resolver = resolver or Resolver.shared()
    cache = LinezCache(seed, force_variation, warn)
    cur = path
    seen = set()
    while cur:
        key = os.path.abspath(cur).upper()
        if key in seen:
            cache.warn('[Default Linez File] loop at %s (game would loop forever)' % cur)
            break
        seen.add(key)
        nxt = cache.parse_file(read_lnz_text(cur), os.path.relpath(cur, ROOT).replace('\\', '/'))
        if nxt is None:
            break
        found, cands = resolver.find(nxt, cur)
        if not found:
            cache.warn('default linez file %r not found' % nxt)
            break
        cur = found
    return cache


# --------------------------------------------------------------------------- Linez
ONE_INT = [  # GetOneIntVal 0x00449880 table (atoi of the first line)
    ('[Num Ballz]', 'numBallz'), ('[Lnz Version]', 'lnzVersion'), ('[Species]', 'species'),
    ('[Draw Linez Before Ballz]', 'drawLinezBeforeBallz'), ('[Circle Render Mode]', 'circleRenderMode'),
    ('[Line Render Mode]', 'lineRenderMode'), ('[Default Glue Ball]', 'defaultGlueBall'),
    ('[Z Shade Slope]', 'zShadeSlope'), ('[Force To Female]', 'forceToFemale'),
    ('[Force To Male]', 'forceToMale'), ('[Draw Small Balls]', 'drawSmallBalls'),
    ('[Body Extension]', 'bodyExtension'), ('[Face Extension]', 'faceExtension'),
    ('[Ear Extension]', 'earExtension'),
]
ONE_STR = [  # GetOneStrVal 0x00449A40
    ('[Sounds]', 'sounds', 0x104), ('[Breed Name]', 'breedName', 0x64),
    ('[Little one]', 'littleOne', 0x104), ('[Additional Frames]', 'additionalFrames', 0x104),
]
TWO_INT = [  # GetTwoIntVal 0x00449B50 (two lines, atoi each)
    ('[Leg Extension]', 'legExtension'), ('[Head Enlargement]', 'headEnlargement'),
    ('[Feet Enlargement]', 'feetEnlargement'), ('[Default Scales]', 'defaultScales'),
]
TWO_INT_ONE_LINE = [  # GetTwoIntOneLineVal 0x00449CB0
    ('[Head Rotation Limits]', 'headRotationLimits'), ('[Head Tilt Limits]', 'headTiltLimits'),
]
KEY_BALLS = ['head', 'chest', 'neck', 'jaw', 'tongue1', 'tongue2', 'chin', 'nose', 'butt', 'belly']

# body-area table 0x005998A0: index -> (section, isHeadArea)
BODY_AREAS = [
    (None, 0), ('[Body Balls]', 0), ('[Right Leg Balls]', 0), ('[Left Leg Balls]', 0),
    ('[Right Hand Balls]', 0), ('[Left Hand Balls]', 0), ('[Right Foot Balls]', 0),
    ('[Left Foot Balls]', 0), ('[Head Balls]', 1), ('[Right Arm Balls]', 0),
    ('[Left Arm Balls]', 0), ('[Right Ear Balls]', 1), ('[Left Ear Balls]', 1),
    ('[Tail Balls]', 0), ('[Whisker Balls]', 1), ('[Jowlz Balls]', 1), (None, 1),
    ('[Right Brow Balls]', 1), ('[Left Brow Balls]', 1), ('[Extra Balls]', 0),
    ('[Extra Head Balls]', 1),
]
# XSpeciesInfo::InitBodyAreaDefaults 0x00466370: tables 0x0059994C (cat), 0x00599B64 (dog)
DEFAULT_AREAS = {
    1: [3, 2, 1, 1, 15, 15, 1, 15, 12, 12, 11, 11, 10, 9, 8, 8, 5, 5, 5, 4, 4, 4, 5, 4, 8, 3, 2, 8, 8,
        15, 15, 15, 3, 2, 7, 6, 8, 15, 10, 9, 15, 7, 6, 13, 13, 13, 13, 13, 13, 7, 7, 7, 6, 6, 6, 16,
        16, 14, 14, 14, 14, 14, 14, 10, 9, 0, 0],
    2: [3, 18, 18, 18, 12, 12, 12, 10, 8, 5, 5, 5, 7, 5, 8, 15, 3, 15, 10, 3, 7, 7, 7, 10, 2, 17, 17,
        17, 11, 11, 11, 9, 8, 4, 4, 4, 6, 4, 8, 15, 2, 15, 9, 2, 6, 6, 6, 9, 1, 1, 1, 15, 8, 15, 8, 15,
        15, 13, 13, 13, 13, 13, 13, 16, 16, 0, 0],
}
CLOTHING_SLOTS = ['Shirt', 'Pant', 'Sock_FrontL', 'Sock_FrontR', 'Sock_BackL', 'Sock_BackR', 'Tail',
                  'Hat', 'Hat2', 'NoseThing', 'NoseThing2', 'Glasses', 'EarringL', 'EarringR',
                  'EarringL2', 'EarringR2']  # table 0x00618C54, slot = index + 1


def _mix(a, b, w):
    """Linez::Average's int: a + (b - a) * w / 100 (32-bit arithmetic, truncated)."""
    d = s32((b - a) * w)
    q = abs(d) // 100
    return s32(a + (q if d >= 0 else -q))


def _copy_value(v):
    if isinstance(v, list):
        return [_copy_value(x) for x in v]
    if isinstance(v, dict):
        return {k: _copy_value(x) for k, x in v.items()}
    return v


class Linez:
    """Decoded Linez object (field comments give the Linez offset)."""

    def __init__(self, cache, num_ballz=-1, warn=None):
        self.c = cache
        self.warn = warn or (lambda m: None)
        self._set_defaults(num_ballz)

    # Linez::SetDefaults 0x004494B0 (+ XSpeciesInfo::SetDefaults 0x004662F0,
    # Linez::SetBallInfoDefaults 0x00449440)
    def _set_defaults(self, nb):
        self.numBallz = nb                      # +0x08 (XBallz numBallz or -1)
        self.numAddBallz = 0                    # +0x0C / +0x10
        self.lnzVersion = 1                     # +0x14
        self.species = 0                        # +0x18
        self.bodyArea = [0] * 512               # +0x74
        self.keyBalls = {k: -1 for k in KEY_BALLS}  # +0x874
        self.hasTongue = self.hasChin = self.hasJaw = False  # +0x89C..E
        self.eyes = {'rightEye': -1, 'leftEye': -1, 'rightIris': -1, 'leftIris': -1}  # +0x8A0
        self.textureList = []                   # +0x8CC
        self.ballTexture = [-1] * 512           # +0x8DC + i*20
        self.textureRotate = [True] * 512       # +0x8E0 + i*20
        self.paintBallz = [[] for _ in range(512)]  # +0x8E4 + i*20
        self.headShot = None                    # +0x30DC BallState
        self.drawLinezBeforeBallz = 1           # +0x3220
        self.circleRenderMode = 0               # +0x3224
        self.lineRenderMode = 0                 # +0x3228
        self.defaultGlueBall = -1               # +0x322C
        self.zShadeSlope = 0                    # +0x3230
        self.forceToFemale = 0                  # +0x3234
        self.forceToMale = 0                    # +0x3238
        self.drawSmallBalls = 1                 # +0x323C
        self.sounds = ''                        # +0x3240
        self.breedName = ''                     # +0x3344
        self.littleOne = ''                     # +0x33A8
        self.additionalFrames = ''              # +0x34AC
        self.headRotationLimits = [-80, 80]     # +0x35B0
        self.headTiltLimits = [-75, 75]         # +0x35B8
        self.eyelidColor = [244, 244, -1]       # +0x35C0 color, +0x35C4 copy, +0x35C8 second value
        self.omit = [False] * 512               # +0x35CC
        self.lineSpecs = []                     # +0x37D4 (count +0x37CC)
        self.ballLines = [[] for _ in range(512)]  # +0x87D4 per-ball line index lists
        self.color = [248] * 512                # +0xD7D4
        self.baseColor = [248] * 512            # +0xDFD4
        self.outlineColor = [244] * 512         # +0xE7D4
        self.outlineType = [2] * 512            # +0xEFD4
        self.group = [-1] * 512                 # +0xF7D4
        self.whiskers = [(0, 0, 0)] * 16        # +0x10014
        self.bodyExtension = 0                  # +0x118D8
        self.faceExtension = 0                  # +0x118DC
        self.earExtension = 100                 # +0x118E0
        self.legExtension = [0, 0]              # +0x118E4
        self.headEnlargement = [100, 0]         # +0x118EC
        self.feetEnlargement = [100, 0]         # +0x118F4
        self.defaultScales = [100, 130]         # +0x118FC pet scale, +0x11900 ball scale
        self.thin = [0] * 512                   # +0x11904
        self.fat = [0] * 512                    # +0x12104
        self.moves = []                         # +0x12904 count, +0x12908 records
        self.addBalls = []                      # +0x15110 records (0x38 bytes)
        self.addBallSizeBaseUsed = False        # +0x15108
        self.numAddGroups = 0                   # +0x1510C
        self.projectBalls = []                  # +0x1B26C count, +0x1B270 records
        self.projectUsesAddBalls = False        # +0x1B268
        self.fuzz = [1] * 512                   # +0x1CA70
        self.sizeDiff = [0] * 512               # +0x1D270
        self.defaultLinezThickness = 100
        self.unusedColorAreas = list(range(15))  # +0xFFD4/+0xFFD8
        self.flatClothing = []
        self.addClothing = []
        self.clothingAdjust = {}
        self.fur = None

    # ------------------------------------------------------------------ helpers
    def _int_line(self, lines, i, cur):
        """LinezCache::GetAOneIntLine 0x0040FA20: atoi of next line, else unchanged."""
        if i < len(lines):
            return atoi(lines[i]), True
        return cur, False

    def _two_int_line(self, line, a, b):
        """LinezCache::GetATwoIntLine 0x0040FA70: >>a, SkipComma, >>b."""
        st = IStream(line)
        a = st.read_int(a)
        st.skip_comma()
        b = st.read_int(b)
        return a, b

    def _ball_ref(self, ball):
        return ball - self.numBallz if ball >= self.numBallz else None

    # ------------------------------------------------------------------ main
    def load(self):
        """Linez::ReallyLoadLinezFile 0x0044B0F0, section by section in game order."""
        c = self.c
        self._parse_textures()
        for name, attr in ONE_INT:
            ln = c.first_line(name)
            if ln is not None:
                setattr(self, attr, atoi(ln))
        for name, attr, size in ONE_STR:
            ln = c.first_line(name)
            if ln is not None:
                if len(ln) >= size:
                    self.warn('%s value truncated to %d chars' % (name, size - 1))
                setattr(self, attr, ln[:size - 1])
        if self.littleOne == 'X':
            self.littleOne = ''
        for name, attr in TWO_INT:
            if c.has(name):
                ls = c.lines(name)
                v = list(getattr(self, attr))
                v[0], _ = self._int_line(ls, 0, v[0])
                v[1], _ = self._int_line(ls, 1, v[1])
                setattr(self, attr, v)
        for name, attr in TWO_INT_ONE_LINE:
            ln = c.first_line(name)
            if ln is not None:
                setattr(self, attr, list(self._two_int_line(ln, *getattr(self, attr))))
        self._parse_no_texture_rotate()
        self._parse_head_shot()
        self._parse_key_balls()
        if self.defaultGlueBall < 0:
            self.defaultGlueBall = max(self.keyBalls['chest'], 0)
        if c.has('[256 Eyelid Color]'):
            ln = c.first_line('[256 Eyelid Color]')
            a, b = self.eyelidColor[0], self.eyelidColor[2]
            if ln is not None:
                a, b = self._two_int_line(ln, a, b)
            a = fix_color(a)
            self.eyelidColor = [a, a, b]
        self._parse_add_ball()
        self._parse_thin_fat()
        self._parse_omissions()
        self._parse_move()
        self._parse_project_ball()
        ln = c.first_line('[Default Linez Thickness]')
        if ln is not None:
            self.defaultLinezThickness = atoi(ln)
        self._parse_linez()
        self._parse_ballz_info()
        self._parse_color_info_override()
        self._gen_override('[Ball Size Override]', self.sizeDiff, 'ballSize')
        self._gen_override('[Fuzz Override]', self.fuzz, 'fuzz')
        self._gen_override('[Outline Color Override]', self.outlineColor, 'outlineColor')
        self._parse_add_ball_override()
        self._parse_whiskers()
        self._set_body_area_defaults()
        self._parse_body_areas()
        self._parse_paint_ballz()
        self._parse_clothing()
        self._parse_adjust_clothing()
        self._parse_fur()
        self._init_added_ballz()
        self._calc_unused_color_areas()
        self.baseColor = list(self.color)
        return self

    # ------------------------------------------------------------------ sections
    def _parse_textures(self):
        """Linez::ParseTexture 0x00448B30."""
        flag = 0
        for ln in self.c.lines('[Texture List]'):
            st = IStream(ln)
            tok = st.read_word('')
            if tok[:3].lower() == 'end':
                break
            flag = st.read_int(flag)
            p1 = p2 = 256
            st.ws()
            if not st.eof():
                p1 = st.read_int(p1)
                st.skip_comma()
                p2 = st.read_int(p2)
            solid = flag > 0
            level = (((flag - 10) // 10) if 10 <= flag < 150 else 0) if flag > 1 else -1
            self.textureList.append({'file': tok, 'flag': flag, 'solid': solid,
                                     'level': level, 'p1': p1, 'p2': p2})

    def _parse_no_texture_rotate(self):
        if not self.c.has('[No Texture Rotate]'):
            return
        self.textureRotate = [True] * 512
        for i, ln in enumerate(self.c.lines('[No Texture Rotate]')):
            v = atoi(ln)
            if i == 0 and v == -1:
                self.textureRotate = [False] * 512
                continue
            if 0 <= v < 512:
                self.textureRotate[v] = False
            else:
                self.warn('[No Texture Rotate] ball %d out of range' % v)

    def _parse_head_shot(self):
        if not self.c.has('[Head Shot]'):
            return
        ls = self.c.lines('[Head Shot]')
        hs = {'scale': self.defaultScales[0]}
        tmp = 0  # stale temp: TBD initial value
        for i, key in enumerate(['frame', 'rotation', 'roll', 'tilt']):
            tmp, _ = self._int_line(ls, i, tmp)
            hs[key] = tmp
        for i, key in enumerate(['headRotation', 'headTilt', 'headCock']):
            hs[key], ok = self._int_line(ls, 4 + i, None)
        r = l_ = None
        if len(ls) > 7:
            r, l_ = self._two_int_line(ls[7], None, None)
        hs['eyelidHeight'] = [r, l_]
        a = b = None
        if len(ls) > 8:
            a, b = self._two_int_line(ls[8], None, None)
        hs['eyelidTilt'] = [a, b]   # a -> +0x3140, b -> +0x313C
        x = y = 0
        if len(ls) > 9:
            x, y = self._two_int_line(ls[9], 0, 0)
        hs['eyeTarget'] = [x, y] if (x or y) else None
        self.headShot = hs

    def _parse_key_balls(self):
        """XSpeciesInfo::ParseKeyBalls 0x004663B0."""
        if self.c.has('[Key Balls]'):
            ls = self.c.lines('[Key Balls]')
            for i, k in enumerate(KEY_BALLS):
                if i < len(ls):
                    self.keyBalls[k] = atoi(ls[i])
        kb = self.keyBalls
        self.hasTongue = kb['tongue1'] >= 0 and kb['tongue2'] >= 0
        self.hasChin = self.hasTongue and kb['chin'] >= 0
        self.hasJaw = self.hasTongue and kb['jaw'] >= 0
        ls = self.c.lines('[Eyes]')
        if ls:
            self.eyes['rightEye'], self.eyes['leftEye'] = self._two_int_line(
                ls[0], self.eyes['rightEye'], self.eyes['leftEye'])
        if len(ls) > 1:
            self.eyes['rightIris'], self.eyes['leftIris'] = self._two_int_line(
                ls[1], self.eyes['rightIris'], self.eyes['leftIris'])

    def _parse_add_ball(self):
        for ln in self.c.lines('[Add Ball]'):
            st = IStream(ln)
            r = {'base': -1, 'x': 0, 'y': 0, 'z': 0, 'color': 248, 'outlineColor': -1,
                 'fuzz': 0, 'group': -1, 'outline': -1, 'ballSize': 0, 'bodyArea': 0,
                 'addGroup': 0, 'texture': -1, 'sizeBaseBall': -1}
            for k in ('base', 'x', 'y', 'z', 'color', 'outlineColor', 'speckle', 'fuzz', 'group',
                      'outline', 'ballSize', 'bodyArea', 'addGroup'):
                r[k] = st.read_int(r.get(k, 0))
                st.skip_comma()
            del r['speckle']
            st.ws()
            if not st.eof():
                r['texture'] = st.read_int(r['texture'])
                st.skip_comma()
            st.ws()
            if not st.eof():
                r['sizeBaseBall'] = st.read_int(r['sizeBaseBall'])
            if r['sizeBaseBall'] >= 0:
                self.addBallSizeBaseUsed = True
            r['color'] = fix_color(r['color'])
            r['outlineColor'] = fix_color(r['outlineColor'])
            r['declaredBase'] = r['base']
            if r['base'] >= self.numBallz:
                pi = r['base'] - self.numBallz
                if pi < len(self.addBalls):
                    p = self.addBalls[pi]
                    r['base'] = p['base']
                    r['x'] += p['x']
                    r['y'] += p['y']
                    r['z'] += p['z']
                else:
                    self.warn('[Add Ball] %d chains to not-yet-defined add ball %d (game reads stale record)'
                              % (self.numBallz + len(self.addBalls), r['base']))
            r['index'] = self.numBallz + len(self.addBalls)
            self.addBalls.append(r)
        self.numAddBallz = len(self.addBalls)

    def _parse_thin_fat(self):
        if not self.c.has('[Thin/Fat]'):
            return
        ball = 0
        for ln in self.c.lines('[Thin/Fat]'):
            st = IStream(ln)
            ball = st.read_int(ball)
            st.skip_comma()
            if not 0 <= ball < 512:
                self.warn('[Thin/Fat] ball %d out of range (no bounds check in game)' % ball)
                continue
            self.thin[ball] = st.read_int(self.thin[ball])
            st.skip_comma()
            self.fat[ball] = st.read_int(self.fat[ball])

    def _parse_omissions(self):
        for ln in self.c.lines('[Omissions]'):
            v = atoi(ln)
            if 0 <= v < 512:
                self.omit[v] = True
            else:
                self.warn('[Omissions] ball %d out of range' % v)

    def _parse_move(self):
        for ln in self.c.lines('[Move]'):
            st = IStream(ln)
            m = {'ball': 0, 'x': 0, 'y': 0, 'z': 0}
            for k in ('ball', 'x', 'y', 'z'):
                m[k] = st.read_int(m[k])
                st.skip_comma()
            st.ws()
            if not st.eof():
                m['key2'] = st.read_int(0)
            else:
                m['key2'] = m['ball']
            self.moves.append(m)

    def _parse_project_ball(self):
        for ln in self.c.lines('[Project Ball]'):
            st = IStream(ln)
            a = st.read_int(0)
            st.skip_comma()
            b = st.read_int(0)
            st.skip_comma()
            amt = st.read_int(0)
            self.projectBalls.append({'stationary': a, 'projected': b, 'amount': amt})
            if a >= self.numBallz or b >= self.numBallz:
                self.projectUsesAddBalls = True

    def _parse_linez(self):
        """[Linez] -> Linez::ParseALineSpec 0x0044D600 / AddLineSpec 0x0044D930."""
        def_bool = self.drawLinezBeforeBallz == 0
        thick = self.defaultLinezThickness
        for ln in self.c.lines('[Linez]'):
            st = IStream(ln)
            li = {'start': 0, 'end': 0, 'fuzz': 0, 'color': -1, 'leftColor': 244,
                  'rightColor': 244, 'startThick': thick, 'endThick': thick}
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
            st.skip_comma()
            if a == -2:
                a = -1 if (li['leftColor'] == -1 and li['rightColor'] == -1) else 0
            li['field20'] = a
            li['field24'] = def_bool if b == -1 else (b != 0)
            for k in ('color', 'leftColor', 'rightColor'):
                li[k] = fix_color(li[k])
            s, e = li['start'], li['end']
            if (0 <= s < 512 and self.omit[s]) or (0 <= e < 512 and self.omit[e]):
                self.warn('#### WARNING: drawing line to omited ball (%d, %d)' % (s, e))
                continue
            idx = len(self.lineSpecs)
            if idx > 255:
                self.warn('[Linez] line %d: per-ball index stored as a byte (truncated)' % idx)
            self.lineSpecs.append(li)
            for bnum in (s, e):
                if 0 <= bnum < 512:
                    self.ballLines[bnum].append(idx & 0xFF)

    def _parse_ballz_info(self):
        if not self.c.has('[Ballz Info]'):
            return
        self.color = [248] * 512
        self.outlineColor = [244] * 512
        self.outlineType = [2] * 512
        self.baseColor = list(self.color)
        self.group = [-1] * 512
        for i, ln in enumerate(self.c.lines('[Ballz Info]')):
            if i >= 512:
                self.warn('[Ballz Info] more than 512 lines')
                break
            st = IStream(ln)
            self.color[i] = st.read_int(self.color[i])
            st.skip_comma()
            self.outlineColor[i] = st.read_int(self.outlineColor[i])
            st.skip_comma()
            st.read_int(0)          # speckle colour, discarded
            st.skip_comma()
            self.fuzz[i] = st.read_int(self.fuzz[i])
            st.skip_comma()
            self.outlineType[i] = st.read_int(self.outlineType[i])
            st.skip_comma()
            self.sizeDiff[i] = st.read_int(self.sizeDiff[i])
            st.skip_comma()
            self.group[i] = st.read_int(self.group[i])
            st.skip_comma()
            self.ballTexture[i] = st.read_int(self.ballTexture[i])
            st.skip_comma()
            self.color[i] = fix_color(self.color[i])
            self.outlineColor[i] = fix_color(self.outlineColor[i])
        self._cleanup_texture_info()

    def _cleanup_texture_info(self):
        """Linez::CleanupTextureInfo 0x00449160 (textures assumed to load)."""
        n = len(self.textureList)
        tot = self.numBallz + self.numAddBallz
        for i in range(max(0, min(tot, 512))):
            t = self.ballTexture[i]
            if t >= n:
                self.warn('ball %d texture %d >= texture count %d (game reads past list)' % (i, t, n))

    def _parse_color_info_override(self):
        if not self.c.has('[Color Info Override]'):
            return
        color = 0
        for ln in self.c.lines('[Color Info Override]'):
            st = IStream(ln)
            ball = st.read_int(0)
            st.skip_comma()
            color = st.read_int(color)
            st.skip_comma()
            color = fix_color(color)
            group = texture = INT_MIN
            st.ws()
            if not st.eof():
                group = st.read_int(group)
                st.skip_comma()
            st.ws()
            if not st.eof():
                texture = st.read_int(texture)
            if ball < self.numBallz:
                if ball < 0:
                    self.warn('[Color Info Override] negative ball %d' % ball)
                    continue
                self.color[ball] = color
                if group >= -1:
                    self.group[ball] = group
                if texture >= -1:
                    self.ballTexture[ball] = texture
            else:
                ab = self._add(ball, '[Color Info Override]')
                if ab is None:
                    continue
                ab['color'] = color
                if group >= -1:
                    ab['group'] = group
                if texture >= -1:
                    ab['texture'] = texture
        self._cleanup_texture_info()

    def _add(self, ball, sect):
        i = ball - self.numBallz
        if 0 <= i < len(self.addBalls):
            return self.addBalls[i]
        self.warn('%s: add ball %d not defined (game writes out of bounds)' % (sect, ball))
        return None

    def _gen_override(self, sect, arr, addfield):
        """Linez::DoGenOverride 0x0044DA10."""
        for ln in self.c.lines(sect):
            st = IStream(ln)
            ball = st.read_int(0)
            st.skip_comma()
            v = st.read_int(0)
            st.skip_comma()
            if ball < self.numBallz:
                if 0 <= ball < 512:
                    arr[ball] = v
            else:
                ab = self._add(ball, sect)
                if ab is not None:
                    ab[addfield] = v

    def _parse_add_ball_override(self):
        for ln in self.c.lines('[Add Ball Override]'):
            st = IStream(ln)
            ball = st.read_int(0)
            st.skip_comma()
            ab = self._add(ball, '[Add Ball Override]')
            if ab is None:
                continue
            for k in ('x', 'y', 'z'):
                ab[k] = st.read_int(ab[k])
                st.skip_comma()

    def _color_of(self, ball):
        if ball < self.numBallz:
            return self.color[ball] if 0 <= ball < 512 else 0
        ab = self._add(ball, '[Whiskers]')
        return ab['color'] if ab else 0

    def _parse_whiskers(self):
        if self.c.has('[Whiskers]'):
            w = [(0, 0, 0)] * 16
            for i, ln in enumerate(self.c.lines('[Whiskers]')):
                if i >= 16:
                    self.warn('[Whiskers] more than 16 lines')
                    break
                st = IStream(ln)
                s = st.read_int(0)
                st.skip_comma()
                e = st.read_int(0)
                w[i] = (s, e, self._color_of(e))
            self.whiskers = w
        else:
            self.whiskers = [(s, e, self._color_of(e)) if s != e else (s, e, col)
                             for (s, e, col) in self.whiskers]

    def _set_body_area_defaults(self):
        """Linez::SetBodyAreaDefaults 0x004492A0."""
        tbl = DEFAULT_AREAS.get(self.species)
        if tbl:
            self.bodyArea[:len(tbl)] = tbl
        nb = self.numBallz
        for i, ab in enumerate(self.addBalls):
            area = ab['bodyArea']
            if area == 0:
                area = self.bodyArea[ab['base']] if 0 <= ab['base'] < 512 else 0
            if 0 <= nb + i < 512:
                if self.omit[nb + i]:
                    area = 0
                self.bodyArea[nb + i] = area
            ab['bodyArea'] = area
        for i, ab in enumerate(self.addBalls):
            ball = nb + i
            if not 0 <= ball < 512 or self.bodyArea[ball] != 8:
                continue
            area = 8
            for li in reversed(self.ballLines[ball]):
                spec = self.lineSpecs[li] if li < len(self.lineSpecs) else None
                if spec is None:
                    continue
                other = spec['end'] if spec['start'] == ball else spec['start']
                oa = self.bodyArea[other] if 0 <= other < 512 else 0
                if oa not in (8, 1):
                    area = oa
            self.bodyArea[ball] = area
            ab['bodyArea'] = area
        # Linez::FixupBodyAreas 0x004493A0: whisker end balls -> area 14,
        # stopping at the first whisker with start == end
        for (s, e, _) in self.whiskers:
            if s == e:
                break
            if 0 <= e < 512:
                self.bodyArea[e] = 14
            if e >= nb:
                ab = self._add(e, '[Whiskers]')
                if ab:
                    ab['bodyArea'] = 14

    def _parse_body_areas(self):
        """XSpeciesInfo::ParseBodyAreas 0x004664C0 (only species 0 or lnzVersion > 1)."""
        if not (self.species == 0 or self.lnzVersion > 1):
            for idx, (name, _) in enumerate(BODY_AREAS):
                if name and self.c.has(name):
                    self.warn('%s ignored: species %d with [Lnz Version] %d' % (name, self.species, self.lnzVersion))
            return
        for idx, (name, _) in enumerate(BODY_AREAS):
            if not name or not self.c.has(name):
                continue
            for ln in self.c.lines(name):
                v = atoi(ln)
                if 0 <= v < 512:
                    self.bodyArea[v] = idx
                else:
                    self.warn('%s ball %d out of range' % (name, v))

    def _parse_paint_ballz(self):
        """[Paint Ballz] -> PaintBallInfo::Parse 0x0044EDB0."""
        ball = 0
        for ln in self.c.lines('[Paint Ballz]'):
            st = IStream(ln)
            ball = st.read_int(ball)
            st.skip_comma()
            pb = {'diameter': 0, 'dir': [0.0, 0.0, 0.0], 'color': 0, 'outlineColor': 0,
                  'fuzz': 0, 'outline': 0, 'group': -1, 'texture': -1, 'flag44': True}
            pb['diameter'] = st.read_int(pb['diameter'])
            st.skip_comma()
            for j in range(3):
                pb['dir'][j] = st.read_double(pb['dir'][j])
                st.skip_comma()
            for k in ('color', 'outlineColor', 'fuzz', 'outline', 'group', 'texture'):
                pb[k] = st.read_int(pb[k])
                st.skip_comma()
            st.ws()
            if not st.eof():
                pb['flag44'] = st.read_int(1) != 0
            pb['color'] = fix_color(pb['color'])
            pb['outlineColor'] = fix_color(pb['outlineColor'])
            pb['baseColor'] = pb['color']
            if pb['outline'] in (-1, -4, -3):
                pb['outlineColor'] = -1
            dx, dy, dz = pb['dir']
            ln_ = math.sqrt((dx * dx + dy * dy) + dz * dz)
            if ln_ == 0:
                self.warn('[Paint Ballz] zero direction vector (game divides by zero)')
                pb['dir'] = [float('nan')] * 3
            else:
                # 0x0044F034: k = 1.0 / sqrt(..) (fdivr), then each component *= k (not d / len)
                k = 1.0 / ln_
                pb['dir'] = [k * d for d in pb['dir']]
            if pb['texture'] >= 0 and self.lnzVersion <= 1:
                t = pb['texture']
                mapped = self.ballTexture[t] if 0 <= t < 512 else -1
                if mapped != t:
                    self.warn('[Paint Ballz] v1 texture %d remapped to ballTexture[%d] = %d' % (t, t, mapped))
                pb['texture'] = mapped
            if 0 <= ball < 512:
                pb['ball'] = ball
                self.paintBallz[ball].append(pb)
            else:
                self.warn('[Paint Ballz] ball %d out of range' % ball)

    def _parse_clothing(self):
        """Clothing::Clothing 0x00404FA0 -> ClothingInfo::InitFromLnz 0x004010E0."""
        for sect, out in (('[Flat Clothing]', self.flatClothing), ('[Add Clothing]', self.addClothing)):
            for ln in self.c.lines(sect):
                st = IStream(ln)
                st.ws()
                kind = st.read_word('')
                st.ws()
                d1 = st.read_char()
                dll = st.get_until(0x40, d1) if d1 else ''
                st.get()
                st.ws()
                d2 = st.read_char()
                clz = st.get_until(0x80, d2) if d2 else ''
                slot = CLOTHING_SLOTS.index(kind) + 1 if kind in CLOTHING_SLOTS else 17
                if slot == 17:
                    self.warn('%s: unknown kind %r -> slot 17' % (sect, kind))
                out.append({'kind': kind, 'slot': slot, 'dll': dll, 'clz': clz,
                            'removesSlot': dll == 'none'})

    def _parse_adjust_clothing(self):
        """ClothingAdjustment::ClothingAdjustment 0x00405F50."""
        for ln in self.c.lines('[Adjust Clothing]'):
            st = IStream(ln)
            st.ws()
            name = st.read_word('')
            st.skip_comma()
            slot = CLOTHING_SLOTS.index(name) + 1 if name in CLOTHING_SLOTS else 17
            if slot == 17:
                self.warn('[Adjust Clothing] unknown slot %r: game writes record 17 past the 17-entry array' % name)
            x = st.read_int(0)
            st.skip_comma()
            y = st.read_int(0)
            st.skip_comma()
            z = st.read_int(0)
            st.skip_comma()
            scale = st.read_double(1.0)
            self.clothingAdjust[name] = {'slot': slot, 'offset': [x, y, z], 'scale': scale}

    def _parse_fur(self):
        """XFurInfo::DoParse 0x00444C20 / XFurInfo::Parse 0x004450C0."""
        c = self.c
        names = ['[Fur Color Areas]', '[Fur Pattern Balls]', '[Fur Markings]',
                 '[Marking Factor]', '[Spot Factor]']
        # Parse's result (0x004450C0) is true for a line of the first two sections only: [Fur Markings] or a
        # factor alone leave no XFurInfo (+0x3214 NULL)
        if not any(c.lines(n) for n in names[:2]):
            return
        fur = {'traits': [{'baseBall': None, 'rampBase': None} for _ in range(5)],
               'colorAreaTrait': [-1] * 15, 'excluded': [], 'patternAddBalls': [],
               'markings': [], 'markingFactor': None, 'spotFactor': None}
        for ln in c.lines('[Fur Color Areas]'):
            st = IStream(ln)
            trait = st.read_int(0)
            base = st.read_int(0)
            st.ws()
            idx = trait - 1
            if not 0 <= idx < 5:
                self.warn('[Fur Color Areas] trait %d out of range' % trait)
                continue
            fur['traits'][idx]['baseBall'] = base
            if st.peek() == 'r':
                st.read_word('')
                st.ws()
                fur['traits'][idx]['rampBase'] = st.read_int(0) - 1
            guard = 0
            while not st.eof():
                if st.peek() == '-':
                    v = st.read_int(0)
                    st.skip_comma()
                    fur['excluded'].append([idx, -v])
                else:
                    a = st.read_int(0)
                    st.skip_comma()
                    if 0 <= a < 15:
                        fur['colorAreaTrait'][a] = idx
                    else:
                        self.warn('[Fur Color Areas] area %d out of range' % a)
                if st.failed() and not st.eof():
                    self.warn('[Fur Color Areas] unparsable text %r: game loops forever' % ln)
                    break
                guard += 1
        for ln in c.lines('[Fur Pattern Balls]'):
            st = IStream(ln)
            st.ws()
            w = st.read_word('')
            if w != 'addballs:':
                continue
            while not st.eof():
                v = st.read_int(0)
                st.skip_comma()
                fur['patternAddBalls'].append(v - self.numBallz)
                if st.failed() and not st.eof():
                    self.warn('[Fur Pattern Balls] unparsable text %r: game loops forever' % ln)
                    break
        for ln in c.lines('[Fur Markings]'):
            st = IStream(ln)
            g = {'groupType': st.read_int(0), 'balls': [], 'paintBalls': []}
            st.ws()
            while not st.eof():
                b = st.read_int(0)
                if st.peek() == ':':
                    st.get()
                    p = st.read_int(0)
                    g['paintBalls'].append([b, p])
                else:
                    g['balls'].append(b)
                st.skip_comma()
                if st.failed() and not st.eof():
                    self.warn('[Fur Markings] unparsable text %r: game loops forever' % ln)
                    break
            fur['markings'].append(g)
        for sect, key in (('[Marking Factor]', 'markingFactor'), ('[Spot Factor]', 'spotFactor')):
            ln = c.first_line(sect)
            if ln is not None:
                fur[key] = atoi(ln)  # then clamped to XPhenotype::GetStaticInfo's range (tools/xsex.py)
        # DoParse copies its local XFurInfo with +0x8C into both +0x8C and +0x90 (0x00444E70..0x00444E9A)
        fur['spotFactor'] = fur['markingFactor']  # [ORIG-BUG OB-330]
        self.fur = fur

    def _init_added_ballz(self):
        """Linez::InitAddedBallz(0, n) 0x0044D400."""
        nb = self.numBallz
        for i, ab in enumerate(self.addBalls):
            b = nb + i
            if not 0 <= b < 512:
                continue
            self.color[b] = ab['color']
            self.outlineColor[b] = ab['outlineColor']
            self.fuzz[b] = ab['fuzz']
            self.group[b] = ab['group']
            self.outlineType[b] = ab['outline']
            self.ballTexture[b] = ab['texture']
            self.bodyArea[b] = ab['bodyArea']
        self.numAddGroups = max([0] + [ab['addGroup'] + 1 for ab in self.addBalls])

    def _calc_unused_color_areas(self):
        """Linez::CalcUnusedColorAreas 0x0044D4F0: groups 0..14 used by no ball."""
        if self.numBallz <= 0:
            self.unusedColorAreas = list(range(15))
            return
        used = [0] * 15
        for i in range(min(self.numBallz + self.numAddBallz, 512)):
            g = self.group[i]
            if 0 <= g < 15:
                used[g] += 1
            for pb in self.paintBallz[i]:
                if 0 <= pb['group'] < 15:
                    used[pb['group']] += 1
        self.unusedColorAreas = [g for g in range(15) if used[g] == 0]

    # ------------------------------------------------------------------ the growth blend
    def average(self, adult, child, w):
        """Linez::Average(adult, child, w) 0x0044E080 on the working Linez (LnzInfo+0): w percent of the
        child, 100 - w of the adult; every int = A + trunc((B - A) * w / 100) (_mix).  No rand().
          1. Linez::Copy(adult, false) 0x0044DC80: everything first comes from the ADULT, and what is
             not listed below stays the adult's (ball counts, areas, colours, lines, textures, omissions,
             whiskers, eyelids, head limits, sounds, options, clothes: a new Clothing copy, not worn).
             The XFurInfo copy sets the spot factor to the marking factor (0x0044DF88) [ORIG-BUG OB-180].
          2. body / face / ear / leg extensions, head / feet enlargements, default scales.
          3. AverageTextureInfo 0x0044E490: per ball, paint ball lists of equal length: diameter, fuzz and
             direction (normalised again); else the adult's list [ORIG-BUG OB-181].
          4. thin / fat.
          5. AverageBallMoveList 0x0044E720: an adult move and the first child move of the same ball and
             reference ball -> mixed offsets; a move only one of them has comes whole [ORIG-BUG OB-182].
          6. AverageBallAddedList 0x0044E910: equal counts -> position, fuzz and size by index; else the
             adult's [ORIG-BUG OB-181].
          7. AverageBallProjectList 0x0044EAD0: by index; other balls at an index -> the adult's pair, its
             amount toward 100, the child's lost [ORIG-BUG OB-183]; one past the shorter list goes toward
             100; one of a ball the working Linez does not have is dropped.
          8. fuzz, size differences, extra fuzz.
          9. ClothingAdjustment::Average 0x00406280 (PORT: a child without one is a NULL read in the
             original, no shipped pair: the adult's stays)."""
        A, B = adult, child
        self.copy(adult)
        if self.fur is not None:
            self.fur['spotFactor'] = self.fur['markingFactor']   # [ORIG-BUG OB-180]
        for k in ('bodyExtension', 'faceExtension', 'earExtension'):
            setattr(self, k, _mix(getattr(A, k), getattr(B, k), w))
        for k in ('legExtension', 'headEnlargement', 'feetEnlargement', 'defaultScales', 'thin', 'fat',
                  'fuzz', 'sizeDiff'):
            setattr(self, k, [_mix(a, b, w) for a, b in zip(getattr(A, k), getattr(B, k))])
        ea, eb = getattr(A, 'extraFuzz', None), getattr(B, 'extraFuzz', None)
        self.extraFuzz = [_mix(a, b, w) for a, b in zip(ea or [0] * 512, eb or [0] * 512)]
        for pc, pa, pb in zip(self.paintBallz, A.paintBallz, B.paintBallz):
            if len(pa) != len(pb):
                continue                    # "#### WARNING: paintball lists don't match (ball %d)"
            for c, a, b in zip(pc, pa, pb):
                c['diameter'] = _mix(a['diameter'], b['diameter'], w)
                c['fuzz'] = _mix(a['fuzz'], b['fuzz'], w)
                x, y, z = [(q - p) * float(w) * 0.01 + p for p, q in zip(a['dir'], b['dir'])]
                n = math.sqrt((x * x + y * y) + z * z)
                k = 1.0 / n if n else math.inf                   # (fdivr: 1 / 0 = inf)
                c['dir'] = [k * x, k * y, k * z]
        self._average_moves(A.moves, B.moves, w)
        if len(A.addBalls) == len(B.addBalls):                   # (+0xC and +0x10 both equal)
            for c, a, b in zip(self.addBalls, A.addBalls, B.addBalls):
                for k in ('x', 'y', 'z', 'fuzz', 'ballSize'):
                    c[k] = _mix(a[k], b[k], w)
        self._average_projects(A.projectBalls, B.projectBalls, w)
        for name, c in self.clothingAdjust.items():
            a, b = A.clothingAdjust[name], B.clothingAdjust.get(name)
            if b is not None:
                c['offset'] = [_mix(p, q, w) for p, q in zip(a['offset'], b['offset'])]
                c['scale'] = (b['scale'] - a['scale']) * float(w) * 0.01 + a['scale']
        return self

    def copy(self, src):
        """Every field of src (its Clothing: Clothing::Clothing(const &) 0x00404E30)."""
        for k in list(self.__dict__):
            if k not in src.__dict__:
                del self.__dict__[k]
        for k, v in src.__dict__.items():
            if k == 'clothing':
                self.clothing = v.copy() if v is not None else None
            elif k not in ('c', 'warn'):
                self.__dict__[k] = _copy_value(v)
        self.c, self.warn = src.c, src.warn

    def _average_moves(self, am, bm, w):
        """Linez::AverageBallMoveList 0x0044E720."""
        def match(m, lst):
            return next((q for q in lst if q['ball'] == m['ball'] and q['key2'] == m['key2']), None)
        out = []
        for a in am:
            c, b = dict(a), match(a, bm)
            if b is not None:
                for k in ('x', 'y', 'z'):
                    c[k] = _mix(a[k], b[k], w)
            out.append(c)
        out += [dict(b) for b in bm if match(b, am) is None]     # [ORIG-BUG OB-182]
        self.moves = out

    def _average_projects(self, ap, bp, w):
        """Linez::AverageBallProjectList 0x0044EAD0."""
        self.projectUsesAddBalls = False
        nb, tot = self.numBallz, self.numBallz + self.numAddBallz
        out = []
        for i in range(max(len(ap), len(bp))):
            a = ap[i] if i < len(ap) else None
            b = bp[i] if i < len(bp) else None
            if a is not None:
                c, amt = dict(a), 100
                if b is not None and (a['stationary'], a['projected']) == (b['stationary'], b['projected']):
                    amt = b['amount']
                c['amount'] = _mix(a['amount'], amt, w)          # "can't average project ballz" [ORIG-BUG OB-183]
            else:
                c = dict(b)
                c['amount'] = _mix(100, b['amount'], w)
            if c['stationary'] >= tot or c['projected'] >= tot:
                continue                    # "projectBall %d from second list refers to non-existant addball!"
            if c['stationary'] >= nb or c['projected'] >= nb:
                self.projectUsesAddBalls = True
            out.append(c)
        self.projectBalls = out

    # ------------------------------------------------------------------ output
    def to_json(self):
        tot = max(0, min(self.numBallz + self.numAddBallz, 512))
        balls = []
        for i in range(tot):
            balls.append({'ball': i, 'color': self.color[i], 'outlineColor': self.outlineColor[i],
                          'outlineType': self.outlineType[i], 'fuzz': self.fuzz[i],
                          'sizeDiff': self.sizeDiff[i], 'group': self.group[i],
                          'texture': self.ballTexture[i], 'textureRotate': self.textureRotate[i],
                          'bodyArea': self.bodyArea[i], 'omit': self.omit[i],
                          'thin': self.thin[i], 'fat': self.fat[i],
                          'paintBallz': self.paintBallz[i]})
        d = {k: getattr(self, k) for k in (
            'numBallz', 'numAddBallz', 'lnzVersion', 'species', 'drawLinezBeforeBallz',
            'circleRenderMode', 'lineRenderMode', 'defaultGlueBall', 'zShadeSlope',
            'forceToFemale', 'forceToMale', 'drawSmallBalls', 'sounds', 'breedName', 'littleOne',
            'additionalFrames', 'headRotationLimits', 'headTiltLimits', 'eyelidColor',
            'bodyExtension', 'faceExtension', 'earExtension', 'legExtension', 'headEnlargement',
            'feetEnlargement', 'defaultScales', 'keyBalls', 'hasTongue', 'hasChin', 'hasJaw', 'eyes',
            'headShot', 'textureList', 'defaultLinezThickness', 'lineSpecs', 'addBalls',
            'addBallSizeBaseUsed', 'numAddGroups', 'moves', 'projectBalls', 'projectUsesAddBalls',
            'whiskers', 'unusedColorAreas', 'flatClothing', 'addClothing', 'clothingAdjust', 'fur')}
        d['balls'] = balls
        return d


# --------------------------------------------------------------------------- driver
def guess_num_ballz(cache, resolver, path):
    """numBallz normally comes from the XBallz (BHD) the Linez is loaded with."""
    for f in cache.chain:
        stem = os.path.splitext(os.path.basename(f))[0].upper()
        hits = resolver.index.get(stem + '.BHD')
        if hits:
            return _bhd_num(hits[0]), hits[0]
    sp = atoi(cache.first_line('[Species]') or '0')
    stem = {1: 'CAT.BHD', 2: 'DOG.BHD'}.get(sp)
    if stem is None:
        chain = ' '.join(cache.chain).upper()
        stem = 'CAT.BHD' if 'CATZ' in chain else 'DOG.BHD' if 'DOGZ' in chain else None
    if stem and resolver.index.get(stem):
        h = resolver.index[stem][0]
        return _bhd_num(h), h
    return -1, None


def _bhd_num(path):
    with open(path, 'rb') as f:
        d = f.read(8)
    n = int.from_bytes(d[6:8], 'little', signed=True)
    return n


def load(path, seed=1, variation=None, num_ballz=None, resolver=None):
    warnings = []
    resolver = resolver or Resolver()
    cache = load_cache(path, seed, variation, resolver, warnings.append)
    src = '--num-ballz'
    if num_ballz is None:
        num_ballz, src = guess_num_ballz(cache, resolver, path)
        src = os.path.relpath(src, ROOT).replace('\\', '/') if src else 'none'
    lz = Linez(cache, num_ballz, warnings.append).load()
    return cache, lz, warnings, src


def summary(cache, lz, warnings, src):
    out = []
    out.append('chain: %s' % ' -> '.join(cache.chain))
    out.append('seed %d; numBallz %d (from %s); add balls %d; lnzVersion %d; species %d'
               % (cache.seed, lz.numBallz, src, lz.numAddBallz, lz.lnzVersion, lz.species))
    out.append('breed %r sounds %r littleOne %r scales %s' % (lz.breedName, lz.sounds, lz.littleOne, lz.defaultScales))
    out.append('textures %d, linez %d, paint balls %d, moves %d, projections %d, whiskers %d'
               % (len(lz.textureList), len(lz.lineSpecs), sum(len(p) for p in lz.paintBallz),
                  len(lz.moves), len(lz.projectBalls), sum(1 for w in lz.whiskers if w[0] != w[1])))
    out.append('variation blocks: %d' % len(cache.choices))
    for ch in cache.choices:
        out.append('  %s:%d %-14s n=%d -> %d (%s)' % ch)
    for w in warnings:
        out.append('warning: ' + w)
    return '\n'.join(out)


def check_all(seeds=(1, 2, 12345)):
    resolver = Resolver()
    files = sorted(p for p in glob.glob(os.path.join(RES, '**', '*'), recursive=True)
                   if p.lower().endswith('.lnz'))
    bad = 0
    for p in files:
        rel = os.path.relpath(p, ROOT).replace('\\', '/')
        try:
            ws = set()
            for s in seeds:
                cache, lz, warnings, src = load(p, s, None, None, resolver)
                ws.update(warnings)
                json.dumps(lz.to_json())
            print('ok   %-55s balls %3d+%-3d lines %3d paint %3d warn %d'
                  % (rel, lz.numBallz, lz.numAddBallz, len(lz.lineSpecs),
                     sum(len(x) for x in lz.paintBallz), len(ws)))
            for w in sorted(ws):
                print('       ' + w)
        except Exception as e:  # noqa: BLE001
            bad += 1
            print('FAIL %s: %r' % (rel, e))
    print('%d files, %d failed' % (len(files), bad))
    return 1 if bad else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('file', nargs='?')
    ap.add_argument('--seed', type=lambda s: int(s, 0), default=1)
    ap.add_argument('--variation', type=int)
    ap.add_argument('--num-ballz', type=int)
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--sections', action='store_true')
    ap.add_argument('--check-all', action='store_true')
    a = ap.parse_args()
    if a.check_all:
        sys.exit(check_all())
    if not a.file:
        ap.error('file required')
    cache, lz, warnings, src = load(a.file, a.seed, a.variation, a.num_ballz)
    if a.sections:
        for name, ls in cache.sections.items():
            print('%s   ; from %s' % (name, cache.section_file.get(name)))
            for ln in cache.lines(name):
                print('  ' + ln)
        return
    if a.json:
        d = {'chain': cache.chain, 'seed': cache.seed, 'numBallzSource': src,
             'variations': [{'file': f, 'line': l, 'header': h, 'n': n, 'chosen': c, 'source': how}
                            for (f, l, h, n, c, how) in cache.choices],
             'warnings': warnings, 'linez': lz.to_json()}
        print(json.dumps(d, indent=1))
        return
    print(summary(cache, lz, warnings, src))


if __name__ == '__main__':
    main()
