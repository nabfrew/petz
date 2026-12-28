"""planbody / planbody helpers of tools/emu_tests.py: the original's Plan::Execute bodies under Unicorn, against the
Python and JS ports.

A plan body is run once per case (plan, step field, plan status, seed) on a fake world: this pet, two other pets, three
toys (one a mouse), the cursor, the case, the pet's point sprite, their GoalManagers, the area.  Every virtual slot of
these objects is a trap.  A trap that asks something answers `value(name, receiver, arguments)`, a hash of the question
and the seed over a small domain (the compare constants of the body with their neighbours, for an int): the three
sides get the same answer to the same question however often and in whatever order they ask it.  A trap that does
something is written to the log with its arguments and the rand() draws made so far.  Compared: the log, the pet and
token fields changed, the final rand state.

The slots, their argument lists and return types come from the real vtables and the exported signatures, so a call with
an argument more or less than the original's shows.  The port's method names are the slots' names (locomote_to_sprite1 =
locomoteToSprite1 = LocomoteToSprite1); ALIAS has the ones that differ.  tools/emu_plans.mjs is the JS side; both ports
get the tables below as JSON (`spec`)."""
import csv
import os
import re
import struct
import zlib

from emu import Emu, EmuError
from image import ROOT

PET_VT, ALPO_VT, TOY_VT, CASE_VT = 0x0059EFC8, 0x0059C550, 0x005A36E0, 0x005A1700
GM_VT, AREA_VT = 0x0059BE24, 0x0059CA94
G_EMPTY, G_CURSOR, G_CASE, G_AREA, G_SHL = 0x00644018, 0x00643548, 0x00643E2C, 0x00643AD0, 0x00640A40
TRAPS, OBJS, INFOS = 0x60000000, 0x62000000, 0x63000000
# PetSprite slots that run the original's own code here, and the port's own on the other sides (OWN_PORT)
OWN = {0x2BC: 0x00520D10, 0x3DC: 0x00530990, 0x674: 0x0048E970, 0x800: 0x004EF3A0, 0x804: 0x004EF450, 0x808: 0x004EF4C0, 0x940: 0x0051CDB0, 0x97C: 0x0051E5A0, 0x980: 0x0051E640}
OWN_PORT = ('standardfacetofacegoallogic', 'setupfacetofacemaltoscript', 'startfacetofacemaltoscript', 'percentchance', 'affinitytoward', 'vetrecord', 'getspriteattitude', 'pickspriteattitudestate', 'spriteattitudestate', 'hasstate', 'pickfrom', 'lookatnone')
ATTITUDE = [-1, 1, 2, 3, 4, 8, 0x10, 0x18, 0x20, 0x40, 0x80, 50]        # a sprite attitude: bits, or a number
END = 0x40000063                                         # a script's endPos
TIME = 1000000                                           # time(NULL)
NOW = 50000                                              # g_ShlGlobals +0x360, the frame
DOOR = [300, 100, 361, 220]                              # the pet door's rect +0x3C70
BEVENT = 0x0062CFC0                                      # BannerAble::s_BEvent
OBJ = 0x5000
PETS, TOYS = ('me', 'pa', 'pb'), ('ta', 'tb', 'mouse')
NAMES = PETS + TOYS + ('cursor', 'case', 'point', 'point2', 'door', 'none', 'door2')
UBALL, UACT, UNEU = 1000, 3000, 4000                     # MapFromUBall(n) = 1000 + n; +10000 / +20000 of the other pets


def s32(v):
    v &= 0xFFFFFFFF
    return v - (1 << 32) if v & 0x80000000 else v


def canon(k):
    return k.replace('_', '').lower()


# ------------------------------------------------------------------ the tables both ports get
ANG = [-128, -127, -100, -97, -96, -95, -65, -64, -63, -50, -33, -32, -31, -20, -10, 0, 10, 31, 32, 33, 50, 63, 64, 65, 95,
       96, 97, 100, 127, 128]
DIST = [0, 1, 40, 50, 99, 100, 101, 129, 130, 131, 199, 200, 201, 260, 261, 300, 390, 391, 700]
XS = [-300, 0, 10, 90, 120, 250, 400, 512, 640, 800, 900, 1015, 1300]
YS = [-300, 0, 10, 60, 120, 250, 384, 400, 500, 600, 700, 760, 1100]
SPR = ['none', 'none', 'pa', 'ta', 'tb', 'mouse']
HOLD = ['none', 'none', 'me', 'pa', 'cursor']
PCT = [0, 5, 20, 30, 49, 50, 51, 80, 99, 100]
DOM = {                                                  # what a question can answer; missing: by its return type
    'getspriterotation1': ANG, 'getanglebetweensprites2': ANG, 'getdistancetosprite1': DIST, 'determinedistance': DIST,
    'getdistancefrompointtosprite2': DIST, 'getspritespeed1': [0, 0, 1, 5, 20, 40], 'getoverallemotionvalue': PCT,
    'maptraittorange': PCT, 'emotiontoward': PCT, 'getpetbiorhythm2': PCT, 'getspriteholdingsprite1': HOLD, 'getwhatthisspriteisholding1': SPR,
    'getpillowweweredroppedon': ['none', 'ta', 'tb'], 'findabouncyballishprop': SPR, 'findafetchprop': SPR, 'getpetiamcarrying': ['none', 'pa', 'pb'],
    'getholetoburyinto': SPR, 'getothersuitablepet': ['none', 'pa', 'pb'], 'getspeed': [0.0, 0.0, 0.5, 5.0, 20.0],
    'gethorizonat': [-1, 100, 300, 384, 450, 500], 'isthisapet': None, 'isthisamouse': None,
    'getbadpetreaction': [3, 4], 'getjuvenileage': [12], 'getswatcone': [0x20, 0x30], 'getpetcurrentstate1': [0, 0x42, 0x43, 0x44, 0x4C]}
FBOOL = [0, 1]
FDOM = {'3068': [0, 0, 1, 2, 4, 8, 0x10, 0x20, 0x40, 0x80, 0x100, 0x200, 0x400, 0x800, 0x1000, 0x2000, 0x7FFFFFFF],
        '3E08': [100, 130], '3E0C': [60, 90], '3310': [-1, 1003, 1005, 1020], '3D90': [-1, 0x64, 3], '3E30': [-1, 0, 2],
        '4904': [-1, 1, 2, 3], '4906': [1, 2, 3], '3E84': [0, 0, 0, 25, 50, 100], '4B78': [0, 1, 4, 5, 11, 12], '4B9C': [0, 1, 4, 4, 5], '3698': [1, 2, 3]}
FBYTE = '214 3B7C 3C7C 3D74 3D75 3D76 3D77 3D78 3D79 3D81 3D8C 3DA4 3E10 3E39 4924 4970 4989 4990 499C 4B98 4B99 4B9A'.split()
FWORD = '3698 4904 4906'.split()
# the states a state's body looks for in its partner and in its own successor
STATE_NEAR = {0x2049: [0x4A, 0x4A, 0x4A, 0x4B, 0x4B], 0x204A: [0x49, 0x49, 0x49, 0x4B, 0x4B, 0x4E], 0x204B: [0x49, 0x4A, 0x4A, 0x4B],
              0x204C: [0x4D, 0x4D, 0x4D, 0x4E, 0x4B], 0x204D: [0x4C, 0x4C, 0x4C, 0x4E, 0x4B], 0x204E: [0x4A, 0x4A, 0x4D, 0x4D, 0x49],
              0x204F: [0x50, 0x50, 0x51], 0x2050: [0x4F, 0x4F, 0x51], 0x2051: [0x4F, 0x50], 0x2052: [0x53, 0x53, 0x53, 0x54],
              0x2053: [0x52, 0x52, 0x52, 0x54], 0x2054: [0x52, 0x53], 0x203A: [0x3B, 0x3B, 0x3C, 0x39], 0x203B: [0x3A, 0x3A, 0x3C, 0x39],
              0x2002: [2, 2, 2]}
# the states entered with a pet in +0x4B20 / +0x4B30 only (the original does not test it)
STATE_PET = {'4B20': [0x2039, 0x201C, 0x2002, 0x203A, 0x203B, 0x2047, 0x2049, 0x204A, 0x204B, 0x204C, 0x204D, 0x204E, 0x204F, 0x2050, 0x2051, 0x2052, 0x2053,
                      0x2054, 0x2016, 0x2043, 0x2044, 0x2048], '4B30': [0x204F, 0x2050, 0x2051, 0x2016]}
FPTR = {'3DD8': ['pa', 'pb'], '4AD0': ['none'], '4AC0': SPR, '4A90': SPR, '4AA0': ['ta', 'tb'], '4AB0': SPR, '3CE4': SPR, '3EF8': ['none', 'pa', 'pb'], '3EE8': ['none', 'pa', 'pb'], '3F18': ['none', 'ta', 'tb'], '3F28': SPR, '330C': SPR, '3B8C': SPR, '3DE8': SPR, '3F08': SPR, '4B20': SPR, '4B30': SPR, '4BBC': ['none', 'pa', 'pb'],
        '4AF0': ['point'], '4AE0': ['point2'], '48D0': SPR, '48E0': SPR, '3364': SPR, '3384': SPR}
PTDW = ['%X' % o for o in list(range(0x50, 0x6C, 4)) + list(range(0x70, 0xC0, 4)) + [0xE0]]
PTB = ['6C', '6D', '6E']
SHL = {'30': FBOOL, '274': FBOOL, '2B': FBOOL, '2DA': FBOOL, '383': FBOOL, '2D0': FBOOL, '2F8': [0, 50, 300, 700], '2FC': [0, 80, 200, 500]}
SCREENS = [[0, 0, 1024, 768], [100, 50, 900, 700], [0, 0, 640, 480], [10, 20, 160, 130]]
# port name (canonical): [slot, receiver argument or -1, [argument index or [constant]] or null for all the rest]
ALIAS = {'drawpoint': ['getdrawpoint', 0], 'getadjvalueof': ['getadjvalue', 0], 'getisnewbornof': ['getisnewborn', 0], 'resetstackof': ['resetstack', 0],
         'mapfromuballof': ['mapfromuball', 0], 'getrootedof': ['getrooted', 0], 'pusheventto': ['pushevent', 0],
         'geteatoffsetof': ['geteatoffset', 0], 'areahorizonat': ['gethorizonat', -1], 'setusedof': ['setused', 0],
         'playdogaction4full': ['playdogaction4', -1], 'getpetbiorhythm2of': ['getpetbiorhythm2', -1],
         'getballpoint': ['getballpoint', 0], 'isshelfminimized': ['isshelfminimized0', -1],
         'isshelfhere': ['isshelfhere0', -1], 'pickdoor': ['getpetdoor', -1], 'emotion': ['getoverallemotionvalue', -1],
         'areagethasclimbablewalls': ['gethasclimbablewalls', -1]}
# arguments the port leaves out: the original's trailing constants
DEFAULTS = {'handlerewarded': [None, 'none', 1, 0], 'getothersuitablepet': [-1]}
HOLDERS = ('getspriteholdingsprite1', 'getwhatthisspriteisholding1')
# the port's own events that stand for a call (tools/petfudge.py acts on them)
EVENTS = {'fudger.reset': 'resetfudger', 'ballz.showOrHideBall': 'showorhideball',
          'setHeadTarget': 'setheadtarget', 'sprite.setXYZRotation': 'setxyzrotation', 'fudger.setAimTarget': 'setaimtarget',
          'setTargetSprite': 'settargetsprite', 'setUsed': 'setused', 'fudger.setNow': 'setfudgernow', 'fudger.setAimRate': 'setaimrate', 'fudger.setDriftTarget': 'setdrifttarget'}
# events that only tell what the port does beside them
LOG_ONLY = ('log', 'newState')
HAND = {'cursor.jumpCutToCursor': 'jumpcuttocursor', 'cursor.pushTransitionToNeutral': 'pushtransitiontoneutral', 'moveAlpoToHere': 'movealpotohere',
        'forceFeedback.setLevel': 'ffsetlevel', 'forceFeedback.stop': 'ffstop', 'soundStopMine': 'soundstopmine'}     # the hand's own events
SILENT = ('debuglog',)


# ------------------------------------------------------------------ the answers
def mix(s):
    h = zlib.crc32(s.encode())
    h = (h * 0x2C1B3C6D) & 0xFFFFFFFF
    h ^= h >> 12
    h = (h * 0x297A2D39) & 0xFFFFFFFF
    return h ^ (h >> 15)


class Oracle:
    def __init__(self, spec, seed, consts, plan):
        self.spec, self.seed, self.consts, self.plan = spec, seed, consts, plan
        self.tick = 0                                    # of a whole state (World.ticks): other answers each tick

    def pick(self, key, dom):
        return dom[mix('%d|%s' % (self.seed, key)) % len(dom)]

    def point(self, key):
        return [self.pick(key + '|x', XS), self.pick(key + '|y', YS)]

    def value(self, name, recv, args):
        """The answer to a question; ret: b i s d pt rect; bpt (None or a point)."""
        ret = self.spec[name][0]
        if name == 'gethorizonat':                       # one area; it reads the point's x alone
            recv, args = 'area', args[:1]
        if name == 'getlovemood':                        # Area 0x00526FB0: only the ctor writes it, 0
            return 0
        if name == 'gethasclimbablewalls':
            recv = 'area'
        if name == 'getpetbiorhythm2':                   # (sprite, n): whoever asks
            recv = 'me'
        key = '%s|%s|%s' % (name, recv, ','.join(str(a) for a in args))
        if self.tick and name not in STEADY:
            key += '@%d' % self.tick
        if name == 'getaffinity':                        # [found, the descriptor's first two]
            return [self.pick(key, FBOOL), [self.pick(key + '|0', FBOOL), self.pick(key + '|1', PCT)]]
        if name == 'getspriterelationship':              # RelationshipType +0, +4, +8, +0xC
            return [self.pick(key + '|0', [0, 24, 25, 26, 49, 50, 51, 74, 75, 76, 100]), self.pick(key + '|4', FBOOL),
                    self.pick(key + '|8', FBOOL), self.pick(key + '|C', PCT)]
        if name == 'getpetdoor':
            return self.pick(key, ['none', 'door', 'door', 'door'])
        if name == 'getanglebetweensprites2' and 'none' in args and recv in args:
            return 0                                     # GetSpriteLocation1(NULL) is the pet's own: no angle
        if name == 'getischrz':
            return int(recv in PETS + ('mouse',))
        if name == 'getispetz':
            return int(recv in PETS)
        if name == 'getismice':
            return int(recv == 'mouse')
        if name == 'canisnaghang':                       # 0x005304C0: always
            return 1
        if name in ('getrooted', 'getspeed') and recv in ('cursor', 'case', 'point', 'point2'):
            return 0
        if name == 'isthisapet':
            return int(args[0] in PETS)
        if name == 'isthisamouse':
            return int(args[0] == 'mouse')
        if recv == 'none' or args[:1] == ['none'] and ret == 'b' or name in HOLDERS and args == ['none']:
            if ret in ('b', 'i', 'd'):                   # g_EmptySprite is nowhere, held by nobody and stands still
                return 0
            if ret == 's':
                return 'none'
        if name in ('mapfromuball', 'mapfromuaction', 'mapfromuneutral'):
            base = {'mapfromuball': UBALL, 'mapfromuaction': UACT, 'mapfromuneutral': UNEU}[name]
            return base + args[0] + 10000 * max(0, PETS.index(recv) if recv in PETS else 3)
        if ret == 'pt':
            return self.point(key)
        if ret == 'bpt':
            return self.point(key) if self.pick(key, FBOOL) else None
        if ret == 'rect':
            x, y = self.point(key)
            return [x, y, x + self.pick(key + '|w', [20, 100, 200]), y + self.pick(key + '|h', [20, 80, 150])]
        if ret == 'b':
            return self.pick(key, FBOOL)
        if name == 'getadjvalue' and args == [1]:         # the species
            return self.pick(key, [0, 1])
        return self.pick(key, DOM.get(name) or (SPR if ret == 's' else self.consts))

    def state(self, n, what):
        near = STATE_NEAR.get(self.plan, [])
        return self.pick('state|%s|%s' % (n, what), near + [0, 1, 0x13, 0x34, 9, 0xA] if near else
                         [0, 1, 9, 0xA, 0x34, 0x10, 0xD, 0x11, 0x30, 0x2C, 0x3A, 0x3B, 0x22, 0x20])

    def processing(self, n):
        return self.pick('processing|' + n, FBOOL)

    def popscript(self):
        t = '@%d' % self.tick if self.tick else ''
        return [self.pick('popscript' + t, FBOOL), self.pick('popscript|r' + t, [0, 1, 2, 3, 4, 5, 6, 7])]

    def cues(self):
        return self.pick('cues@%d' % self.tick, FDOM['3068'])

    def bio(self, n, k):
        return self.value('getpetbiorhythm2', 'me', [n, k])

    def attitude(self, n, i):
        return self.pick('attitude|%s|%d' % (n, i), ATTITUDE)

    def goal17(self, n):
        """Byte +0x17 of pet n's registry Goal (GetActiveGoal), None without one."""
        return self.pick('goal17|' + n, [None, 0, 0, 1])

    def petzinfo(self, off):
        return self.pick('petzinfo|' + off, [TIME, TIME - 86399, TIME - 86400, TIME - 200000] if off == '30' else PCT)

    def voice(self):
        """The frames of the queued phrase tokens (+0x4B5C)."""
        return self.pick('voice', [[], [NOW], [NOW - 14 * 7 - 13], [NOW - 14 * 8, NOW], [NOW - 14 * 40]])

    def field(self, recv, off):
        """The value a pet's field +off has before the body runs."""
        key = 'field|%s|%s' % (recv, off)
        if EXTRA and off in EXTRA['toy'].get(str(self.plan - STATE), {}):
            return self.pick(key, EXTRA['toy'][str(self.plan - STATE)][off])
        if off in FPTR:
            return self.pick(key, ONLY_TOY if off == '4B20' and self.plan in TOY_SP1 else ['pa', 'pb'] if self.plan in STATE_PET.get(off, ()) else FPTR[off])
        return self.pick(key, FBOOL if off in FBYTE else FDOM.get(off) or self.consts)

    def token(self, tok, off):
        key = 'token|%s|%s' % (tok, off)
        if off in PTB:
            return self.pick(key, FBOOL)
        if off in ('sp1', 'sp2'):
            pet = self.plan in (PET2 if off == 'sp2' else PET1) and tok.startswith('me')
            if self.plan in TOY_SP1 and off == 'sp1':
                return self.pick(key, ONLY_TOY)
            if self.plan == 0x5F and off == 'sp1':       # the milk bottle: never the cursor or the mouse
                return self.pick(key, NO_CURSOR)
            return self.pick(key, ['pa', 'pb'] if pet else TOKEN_SP[off])
        if self.plan == STATE + 9 and off == 'goal':
            return self.pick(key, ASLEEP)
        return self.pick(key, self.consts)

    def screen(self):
        return self.pick('screen', SCREENS)

    def edge6(self, edge, flag):
        """TryToTargetAnEdge6's answer: [edge, point, a, b]."""
        key = 'edge6|%d,%d' % (edge, flag)
        return [self.pick(key, [0, 1, 2, 5, 6, 7]), self.point(key), self.pick(key + '|a', [-0x80, 0, 0x20]), self.pick(key + '|b', [0, 0x80])]

    def shl(self, off):
        return self.pick('shl|' + off, SHL[off])


# the plans whose sp2 / sp1 is always a pet (their goals ask for one; the original does not test the cast)
PET2 = [0x1002, 0x1013, 0x1014, 0x101F, 0x1022, 0x1028, 0x102D, 0x1055, 0x105A, 0x1004, 0x1006, 0x100D, 0x1032, 0x1035, 0x1036, 0x1039, 0x1041, 0x1051, 0x1058, 0x106C,
        3, 4, 0xA, 0xB, 0xE, 0x11, 0x13, 0x14, 0x1D, 0x1F, 0x20, 0x31, 0x35, 0x37, 0x3D, 0x3F, 0x47, 0x4C, 0x4E, 0x52, 0x5F, 0x63,
        0x6E]
PET1 = []
ASLEEP = [0x57, 0x57, 0x58, 0x59, 1]
TOY_SP1, ONLY_TOY = [], ['ta', 'ta', 'tb']                 # the toy DLLs' own (tools/emu_dllplans.py): their goals take a toy only
NO_CURSOR = ['ta', 'ta', 'tb', 'pa', 'none']
TOKEN_SP = {'sp1': ['ta', 'ta', 'tb', 'pa', 'mouse', 'none', 'cursor'], 'sp2': ['pa', 'pa', 'pb', 'none', 'ta', 'cursor']}


# ------------------------------------------------------------------ signatures -> traps
def _signatures():
    out = {}
    for fn in ('labels_coff.csv', 'labels_exports.csv'):
        with open(os.path.join(ROOT, fn), newline='', encoding='utf-8') as fh:
            for r in csv.DictReader(fh):
                c = r.get('comment') or ''
                if '(' in c:
                    out[int(r['addr'], 16)] = c
    return out


def _split(s):
    out, d, cur = [], 0, ''
    for c in s:
        d += (c == '<' or c == '(') - (c == '>' or c == ')')
        if c == ',' and d == 0:
            out.append(cur)
            cur = ''
        else:
            cur += c
    return out + [cur] if cur else out


def parse_sig(sig):
    """'... int __thiscall X::F(class AlpoSprite *,struct XTPoint<int> *)const' -> (ret, [argument kinds]).
    ret: v(oid) b i s(prite) d(ouble) pt rect dpt; arguments: b i s d pt, and pointers out: opt ort oi osp os, in: ipt psp."""
    m = re.match(r'(?:public|protected|private): (?:virtual |static )?(.*?)\s*__(?:thiscall|cdecl) [\w:~<>, *]+?\((.*)\)', sig)
    if not m:
        return None
    r, a = m.group(1).strip(), [x.strip() for x in _split(m.group(2)) if x.strip() != 'void']

    def kind(t):
        t = t.replace('struct ', '').replace('class ', '').replace('enum ', '')
        if t in ('bool',):
            return 'b'
        if t == 'double':
            return 'd'
        if t.startswith('XTPoint<int>'):
            return {'': 'pt', '*': 'opt', '&': 'opt', 'const &': 'ipt'}.get(t[12:].strip(), '?')
        if t.startswith('XTPoint<double>'):
            return 'dpt'
        if t.startswith('XTRect'):
            return 'rect' if t[-1] == '>' else '?'
        if t.startswith('XTSmartPtr'):
            return 'psp' if t.endswith('const &') else 'osp'
        if re.match(r'(int|long|PetPlanName) \*$', t):
            return 'oi'
        if re.search(r'Sprite(?: const)? \*$', t):
            return 's'
        if t.endswith('*') or t.endswith('&'):
            return '?'
        return 'i'
    return ('v' if r == 'void' else kind(r)), [kind(x) for x in a]


WORDS = {'pt': 2, 'd': 2}
OUT = {'opt', 'osp', 'oi', 'ort'}


class Left(Exception):
    """The case needs something the fake world does not have."""


class World:
    """The emulated side."""
    this = {}                                            # plan: the Goal / Plan / State object (tools/emu_dllplans.py)

    def __init__(self):
        self.e = e = Emu()
        e.init_math()
        self.sigs = _signatures()
        self.spec, self.log, self.o = {}, [], None
        e.uc.mem_map(TRAPS, 0x100000)
        e.uc.mem_map(OBJS, 0x100000)
        self.next, self.slots = TRAPS, {}
        self.tmp = e.alloc(64)
        from unicorn import UC_HOOK_CODE, UC_HOOK_BLOCK
        e.uc.hook_add(UC_HOOK_CODE, self._hook, begin=TRAPS, end=TRAPS + 0xFFFFF)
        self.cover = set()
        self.block = UC_HOOK_BLOCK
        vts = {}
        for kind, vt, n in (('pet', PET_VT, 0x98C), ('toy', TOY_VT, 0x338), ('case', CASE_VT, 0x2F8), ('gm', GM_VT, 0x6C),
                            ('area', AREA_VT, 0x134)):
            vts[kind] = self._vtable(kind, vt, n)
        # the original's own: DetermineDistance, ArePointsTooFarApart, EnterPetDoor0, GetOffEdgePoint, GetAnyOffEdgePoint, StandardFaceToFaceGoalLogic,
        # SetupFaceToFaceMaltoscript
        for off, va in OWN.items():
            assert e.u32(PET_VT + off) == va, hex(off)
            e.w32(vts['pet'] + off, va)
        self._bio(vts)
        self.addr = {}
        for i, n in enumerate(NAMES):
            self.addr[n] = OBJS + i * OBJ
            e.w32(self.addr[n], vts['pet' if n in PETS else 'case' if n == 'case' else 'toy'])
        extra = OBJS + len(NAMES) * OBJ
        self.gm, self.tok = {}, {}
        for i, n in enumerate(PETS):
            self.gm[n], self.tok[n] = extra + i * 0x400, extra + i * 0x400 + 0x100
            e.w32(self.gm[n], vts['gm'])
            e.w32(self.gm[n] + 0x14, self.tok[n])
            e.w32(self.addr[n] + 0x3D54, self.gm[n])
        self.area, self.shl = extra + 0x2000, extra + 0x3000
        e.w32(self.area, vts['area'])
        self.name = {v: k for k, v in self.addr.items()}
        self.name.update({v: 'gm.' + k for k, v in self.gm.items()})
        self.name[self.area] = 'area'
        for g, v in ((G_EMPTY, self.addr['none']), (G_CURSOR, self.addr['cursor']), (G_CASE, self.addr['case']),
                     (G_AREA, self.area), (G_SHL, self.shl)):
            e.w32(g, v)
        self.top = extra + 0x4000
        e.w32(extra + 0x3804, 0x10)                      # the XSmartObject bases' virtual base table: the XDLink at +0x140
        for n in NAMES:
            e.w32(self.addr[n] + 0x130, extra + 0x3800)
            self._link(self.addr[n] + 0x140, 0x00597764)
            for f in FPTR:
                self._link(self.addr[n] + int(f, 16) - 0xC, 0x0059A840)
        for t in self.tok.values():
            for o in SMART:
                self._link(t + o - 0xC, 0x0059A840 if o not in (0x10C, 0x11C) else 0x0059A82C)
        self._functions()
        self._states()
        self._emotions()
        self.lists = extra + 0x3900                      # g_PetSpriteList, the PetzInfo, the voice phrases
        e.write(self.lists, struct.pack('<3I', *[self.addr[n] for n in PETS]))
        e.w32(0x00643B0C, self.lists)
        e.w32(0x00643B10, len(PETS))
        self.petzinfo = {n: INFOS + i * 0x80000 for i, n in enumerate(PETS)}
        e.uc.mem_map(INFOS, 0x180000)
        for n in PETS:
            e.w32(self.petzinfo[n] + 0x9B0, self.bio[n])
            e.w32(self.petzinfo[n] + 0x5BB78, self.petzinfo[n])      # its VeterinaryHistory: only a name here
        e.write(self.lists + 0xE0 + 0x17, b'\x01')
        for n in PETS:
            e.w32(self.addr[n] + 0x4B74, self.petzinfo[n])
            e.w32(self.addr[n] + 0x4B5C, self.lists + 0x60)
        e.write(self.addr['door'] + 0x3C70, struct.pack('<4i', *DOOR))
        self.banner = OBJS + 0x90000                     # g_BannerSprite, line i of its BEvent_Global filled with i
        e.w32(0x00643420, self.banner)
        e.w32(self.banner + 0x3650, self.banner + 0x4000)
        for i in range(32):
            e.w32(self.banner + 0x4000 + i * 0x240, i)
        self.clean = e.read(OBJS, self.top - OBJS)

    def _link(self, a, vt):
        self.e.write(a, struct.pack('<3I', vt, a, a))

    # -- traps
    def _trap(self, kind, name, ret, args, nret, dbl):
        """One trap: 16 bytes, `ret nret` (after an fld for a double)."""
        a = self.next
        self.next += 16
        code = b'\x90' + (b'\xDD\x05' + struct.pack('<I', self.tmp) if dbl else b'')
        self.e.write(a, code + (b'\xC2' + struct.pack('<H', nret) if nret else b'\xC3'))
        self.slots[a] = (kind, name, ret, args)
        return a

    def _pops(self, va):
        """Bytes the function at va pops (its first ret; through a jmp thunk)."""
        for _ in range(4):
            code = self.e.read(va, 0x3000)
            for at, _size, mn, ops in _cs().disasm_lite(code, va):
                if mn == 'ret':
                    return int(ops or '0', 16)
                if mn == 'jmp' and at == va and ops.startswith('0x'):
                    va = int(ops, 16)
                    break
            else:
                return 0
        return 0

    def _vtable(self, kind, vt, size):
        import vtslots
        img = self.e.img
        new = OBJS + 0x80000 + {'pet': 0, 'toy': 0x1000, 'case': 0x2000, 'gm': 0x3000, 'area': 0x4000}[kind]
        for o in range(0, size, 4):
            f = self.e.u32(vt + o)
            nm = img.func_name(f) if img.is_code(f) else '?'
            name = canon(nm.split('::')[-1])
            sig = parse_sig(self.sigs.get(f, ''))
            pops = self._pops(f) if img.is_code(f) else 0
            if kind == 'toy' and o < 0x2DC:              # the toys answer to AlpoSprite's names
                f2 = self.e.u32(ALPO_VT + o)
                name = canon(img.func_name(f2).split('::')[-1]) if img.is_code(f2) else name
                sig = parse_sig(self.sigs.get(f2, '')) or sig
            if sig:
                ret, args = sig
                words = sum(WORDS.get(k, 1) for k in args) + (ret in ('pt', 'rect', 'dpt'))
                if words * 4 != pops or '?' in args:
                    sig = None
            self.e.w32(new + o, self._trap(kind, name, sig[0] if sig else None, sig[1] if sig else pops // 4, pops,
                                           bool(sig) and sig[0] == 'd'))
            if sig and name not in self.spec:
                out = [k for k in sig[1] if k in OUT]
                r = sig[0]
                if name in ANSWERS:
                    r = ANSWERS[name]
                elif r == 'b' and out == ['opt']:
                    r = 'bpt'
                elif r == 'v' and out == ['opt']:
                    r = 'pt'
                kinds = [k for q in sig[1] if q not in OUT for k in (['i', 'i'] if q in ('pt', 'ipt') else ['s' if q == 'psp' else q])]
                self.spec[name] = [r, kinds, int(name in DOES or r == 'v')]
        return new

    def do_popscript(self, ecx, w):
        self.log.append(['popscript', self.name[ecx], self.e.rand_calls])
        v = self.o.popscript()
        self.e.w32(w[0], v[1])
        return v[0]

    def do_getpersonality(self, ecx, w):
        return ecx                                       # Personality's own functions below ask by the pet

    def do_getaffinity(self, ecx, w):                    # (XGUID const&, AffinityDescriptor&)
        ok, d = self.o.value('getaffinity', self.name[ecx], [self._ptr(w[0] - 0x39B8)])
        self.e.write(w[1], struct.pack('<2i', *d))
        return ok

    def do_doiknowofsprite(self, ecx, w):                # (XTSmartPtr<AlpoSprite*> const&)
        return self.o.value('doiknowofsprite', self.name[ecx], [self._ptr(self.e.u32(w[0] + 0xC))])

    def do_getspriterelationship(self, ecx, w):          # (sprite, RelationshipType&, bool)
        self.e.write(w[1], struct.pack('<4i', *self.o.value('getspriterelationship', self.name[ecx], [self._ptr(w[0])])))
        return 0

    def do_getactivegoal(self, ecx, w):
        v = self.o.goal17(self.name[ecx])
        return 0 if v is None else self.lists + 0xC0 + 0x20 * v

    def do_getpetdoor(self, ecx, w):
        v = self.o.value('getpetdoor', 'me', [])
        if self.spec['getpetdoor'][2]:
            self.log.append(['getpetdoor', 'me', self.e.rand_calls])
        return self.addr['door'] if v == 'door' else 0

    def do_vetrecord(self, ecx, w):                      # VeterinaryHistory::Record(FourCC, value, n)
        n = next(k for k, v in self.petzinfo.items() if v == ecx)
        self.log.append(['vetrecord', n, w[0], s32(w[1]), s32(w[2]), self.e.rand_calls])

    def do_getsecondssinceframe(self, ecx, w):           # 0x0052F200, no question
        return int((NOW - s32(w[0])) / 14)

    def _bio(self, vts):
        """PetzInfo +0x9B0 -> the brain's biorhythms, 0x2C apart: vslot 0xC GetVal answers `bio|k`."""
        e = self.e
        self.bio = {n: OBJS + 0x98000 + 0x400 * i for i, n in enumerate(PETS)}
        vt = OBJS + 0x99000
        for o in range(0, 0x40, 4):
            n = {0xC: 'bioval', 0x10: 'bioset', 0x14: 'bioincrement', 0x18: 'biodecrement'}.get(o)
            e.w32(vt + o, self._trap('bio', n or 'bioslot%X' % o, 'i', [], 4 * (o in (0x10, 0x14, 0x18)), False))
        for k in range(20):
            for a in self.bio.values():
                e.w32(a + 0x2C * k, vt)

    def _emotions(self):
        """The EmotionManager at +0x3D58 of every pet: vslot 0x1C GetEmotionValueTowardsSprite is asked."""
        e, vt = self.e, OBJS + 0x9A000
        for o in range(0, 0x40, 4):
            e.w32(vt + o, self._trap('em', 'emotiontoward' if o == 0x1C else 'emslot%X' % o, 'i', ['i', 's'], {0x1C: 8, 0x14: 4, 4: 4}.get(o, 0), False))
        self.spec['emotiontoward'] = ['i', ['i', 's'], 0]
        for i, n in enumerate(PETS):
            a = vt + 0x100 + 0x10 * i
            e.w32(a, vt)
            e.w32(self.addr[n] + 0x3D58, a)
            self.name[a] = n

    def _states(self):
        """The StateMachine at +0x3D08 of every pet: GetCurState (vslot 8) and GetNextState (0xC) are asked."""
        e = self.e
        vt = OBJS + 0x9C000
        self.ballz = {}
        for i, n in enumerate(NAMES):                    # the XBallz of each: a name for ShowOrHideBall, no more
            self.ballz[vt + 0x100 + 4 * i] = n
            e.w32(self.addr[n] + 0x3080, vt + 0x100 + 4 * i)
        for o in range(0, 0x40, 4):
            n = {8: 'curstate', 0xC: 'nextstate', 0x14: 'basenewstate'}.get(o)
            e.w32(vt + o, self._trap('sm', n or 'smslot%X' % o, 'i', [], 4 * (o == 0x14), False))
        for n in PETS:
            e.w32(self.addr[n] + 0x3D08, vt)

    def do_getpetiamcarrying(self, ecx, w):
        n = self.name[ecx]
        if self.o.plan >= STATE:
            return self.e.u32(ecx + 0x3EF8)
        v = self.o.value('getpetiamcarrying', n, [])
        return 0 if v == 'none' else self.addr[v]

    def do_pushscriptelements(self, ecx, w):
        esp = self.e.reg('esp')
        a = list(struct.unpack('<32i', self.e.read(esp + 8, 128)))
        return self.add('pushscriptelements', self.name[w[0]], a[:a.index(END)])

    def do_pushtransitiontoneutralpos(self, ecx, w):
        return self.add('pushtransitiontoneutralpos', self.name[ecx], [s32(w[0])])

    def do_resetlayeredaction(self, ecx, w):
        return self.add('resetlayeredaction', self.name[ecx], [s32(w[0])])

    def do_showorhideball(self, ecx, w):
        return self.add('showorhideball', self.ballz[ecx], [s32(w[0]), int(w[1] & 0xFF != 0)])

    def do_getballsize(self, ecx, w):
        return self.o.value('getballsize', self.ballz[ecx], [s32(w[1])])

    def do_areweasleep(self, ecx, w):                    # StateHeld's port asks the token itself
        n = self.name[ecx]
        if self.o.plan != STATE + 9:
            return self.o.value('areweasleep', n, [])
        g, a = (self.e.s32(self.tok[n] + k) for k in (4, 0x28))
        return int(g in (0x57, 0x58) and a == 1 or g == 0x59)

    def do_setdrawrect(self, ecx, w):
        return self.add('setdrawrect', self.name[ecx], self.e.s32s(w[0], 4))

    def do_jumpcuttocursor(self, ecx, w):
        return self.add('jumpcuttocursor', 'me', [s32(w[0]), s32(w[1])])

    def do_pushtransitiontoneutral(self, ecx, w):
        return self.add('pushtransitiontoneutral', 'me', [s32(w[0])])

    def do_ffsetlevel(self, ecx, w):
        return self.add('ffsetlevel', 'me', [])

    def do_ffstop(self, ecx, w):
        return self.add('ffstop', 'me', [])

    def do_soundstopmine(self, ecx, w):
        return self.add('soundstopmine', 'me', [])

    def do_movealpotohere(self, ecx, w):
        if s32(w[1]) != -1 or self._ptr(w[0]) != 'me':
            raise Left('MoveAlpoToHere of another')
        return self.add('movealpotohere', 'me', [])

    def do_emslot14(self, ecx, w):                       # EmotionManager::AddEmotion(EmotionToken const &)
        e, t = self.e, w[0]
        return self.add('addemotion', self.name[ecx], [e.s32(t + 4), self._ptr(e.u32(t + 0x14)), self._ptr(e.u32(t + 0x24)), e.s32(t + 0x2C)])

    def do_setheadtarget(self, ecx, w):
        return self.add('setheadtarget', self.name[ecx], self.e.s32s(w[0], 2) + [s32(w[1])])

    def do_curstate(self, ecx, w):
        return self.o.state(self.name[ecx - 0x3D08], 'cur')

    def do_nextstate(self, ecx, w):
        return self.o.state(self.name[ecx - 0x3D08], 'next')

    def do_basenewstate(self, ecx, w):
        return self.add('basenewstate', self.name[ecx - 0x3D08], [s32(w[0])])

    def do_newstate(self, ecx, w):
        return self.add('newstate', self.name[ecx], [s32(w[0])])

    def do_setplanstepstatus(self, ecx, w):
        self._gm(ecx, 'setplanstepstatus', s32(w[0]))

    def do_setgoalprocessing(self, ecx, w):
        self._gm(ecx, 'setgoalprocessing', int(w[0] & 0xFF != 0))

    def do_setused(self, ecx, w):
        return self.add('setused', self._ptr(w[0]), [self._ptr(ecx)])

    def do_bioval(self, ecx, w):
        return self.o.bio(*self._brain(ecx))

    def _brain(self, ecx):
        return PETS[(ecx - self.bio['me']) // 0x400], (ecx - self.bio['me']) % 0x400 // 0x2C

    def do_bioset(self, ecx, w):
        n, k = self._brain(ecx)
        return self.add('bioset', n, [k, s32(w[0])])

    def do_bioincrement(self, ecx, w):
        n, k = self._brain(ecx)
        return self.add('bioincrement', n, [k, s32(w[0])])

    def do_biodecrement(self, ecx, w):
        n, k = self._brain(ecx)
        return self.add('biodecrement', n, [k, s32(w[0])])

    def _functions(self):
        """The functions of the exe that are answered or logged instead of run."""
        e = self.e

        def patch(va, name, ret, args, pops):
            t = self._trap('fn', name, ret, args, pops, False)
            e.write(va, b'\xE9' + struct.pack('<i', t - va - 5))
        patch(0x00584FA2, '__cast', 'i', 5, 0)
        patch(0x00443F50, 'setfudgernow', 'v', 1, 4)
        patch(0x004440D0, 'setaimrate', 'v', 1, 4)
        patch(0x00444020, 'setaimtarget', 'v', 1, 4)
        patch(0x00444110, 'setdrifttarget', 'v', 1, 4)
        self.original = {0x0054ED90: e.read(0x0054ED90, 0x100)}
        patch(0x0054ED90, 'newstate', 'v', 1, 4)
        patch(0x00444130, 'setupalign', 'v', 1, 4)
        patch(0x00444140, 'alignoverstepsgo', 'v', 1, 4)
        self.spec['newstate'] = ['v', ['i'], 1]
        self.spec['setdrawpoint'] = ['v', ['i', 'i'], 1]
        patch(0x0045AEE0, 'pushtransitiontoneutralpos', 'b', 1, 4)
        patch(0x0042C730, 'showorhideball', 'v', 2, 8)
        patch(0x00443FC0, 'resetfudger', 'v', 0, 0)
        patch(0x004063E0, 'debuglog', 'v', 0, 0)
        patch(0x004CDE30, 'getaffinity', 'b', 2, 8)
        patch(0x004CD690, 'doiknowofsprite', 'b', 1, 4)
        patch(0x004F33E0, 'getpetdoor', 's', 0, 0)
        self.spec['doiknowofsprite'] = ['b', ['s'], 0]
        for n, k in (('getaffinity', ['s']), ('getspriterelationship', ['s']), ('getpetdoor', [])):
            self.spec[n] = ['x', k, int(n == 'getpetdoor')]
        patch(0x0056A970, 'vetrecord', 'v', 3, 12)
        for n, code in (('time', b'\xB8' + struct.pack('<I', TIME) + b'\xC3'), ('difftime', bytes.fromhex('db442404db442408dee9c3'))):
            slot = e.slot_of[n]                          # the CRT's clock stands still; difftime: fild a; fild b; fsubp
            e.write(slot, code)
            e.slots.pop(slot)
        patch(0x00556BD0, 'getjuvenileage', 'i', [], 0)
        self.spec['getjuvenileage'] = ['i', [], 0]
        # the hand's (StateHeld): a ball's size is asked, XCursor, the force feedback, the sounds and the move are logged
        patch(0x0042A050, 'getballsize', 'i', 2, 8)
        for va, n, k in ((0x00434B10, 'jumpcuttocursor', 2), (0x00434540, 'pushtransitiontoneutral', 1), (0x004CB9F0, 'ffsetlevel', 1),
                         (0x004CBB10, 'ffstop', 0), (0x00467D60, 'soundstopmine', 0), (0x0054A5D0, 'movealpotohere', 2)):
            patch(va, n, 'v', k, 4 * k)
        self.spec['getballsize'] = ['i', ['i'], 0]
        for n in ('setfudgernow', 'setaimrate', 'setaimtarget', 'setdrifttarget'):
            self.spec[n] = ['v', ['i', 'i'], 1]

    def _hook(self, uc, addr, size, _):
        s = self.slots.get(addr)
        if s is None:
            return
        try:
            self.e.reg('eax', self._answer(*s) & 0xFFFFFFFF)
        except Exception as ex:                          # noqa: BLE001
            self.e.error = ex if isinstance(ex, (Left, EmuError)) else Left('%s: %s' % (s[1], ex))
            uc.emu_stop()

    def sprite(self, n, key=''):
        """The address; no sprite is g_EmptySprite or (one in four) NULL: the port has one value for both."""
        null = self.o.pick('null' + key, NULLS) if self.null is None else self.null
        return 0 if n == 'none' and null else self.addr[n]

    def _ptr(self, v):
        if v == 0:
            return 'none'
        if v in self.name:
            return self.name[v]
        raise Left('pointer 0x%08X' % v)

    def _answer(self, kind, name, ret, args):
        e, esp = self.e, self.e.reg('esp')
        ecx = e.reg('ecx')
        w = list(struct.unpack('<12I', e.read(esp + 4, 48)))
        h = getattr(self, 'do_' + name, None)
        if h:
            return h(ecx, w) or 0
        if name in SILENT:
            return 0
        if kind == 'fn':
            if name == 'getjuvenileage':
                return self.o.value(name, 'petzinfo', [])
            pet = self.addr['me']                        # a Fudger of this pet
            if name == 'resetfudger':
                return self.add(name, 'me', [ecx - pet])
            if not pet <= ecx < pet + OBJ:
                raise Left('fudger of another sprite')
            return self.add(name, 'me', [ecx - pet, s32(w[0])])
        recv = self._ptr(ecx)
        if recv == 'none' and kind == 'toy':
            recv = 'none'
        if ret is None:
            raise Left('%s::%s' % (kind, name))
        out = w.pop(0) if ret in ('pt', 'rect', 'dpt') else None
        a, outs = [], []
        for k in args:
            if k == 's':
                a.append(self._ptr(w.pop(0)))
            elif k == 'psp':
                a.append(self._ptr(e.u32(w.pop(0) + 0xC)))
            elif k == 'b':
                a.append(int(w.pop(0) & 0xFF != 0))
            elif k == 'pt':
                a += [s32(w.pop(0)), s32(w.pop(0))]
            elif k == 'ipt':
                a += e.s32s(w.pop(0), 2)
            elif k in OUT:
                outs.append((k, w.pop(0)))
            else:
                a.append(s32(w.pop(0)))
        sp = self.spec[name]
        if sp[2]:
            self.add(name, recv, a)
        if sp[0] == 'v':
            if outs:
                raise Left('%s::%s (out)' % (kind, name))
            return 0
        v = self.o.value(name, recv, a)
        if sp[0] in ('pt', 'bpt', 'rect') or outs:
            if outs and outs[0][0] == 'osp':
                e.w32(outs[0][1] + 0xC, 0 if v == 'none' else self.addr[v])
                return int(v != 'none')
            if v is None:
                return 0
            to = out or outs[0][1]
            e.write(to, struct.pack('<%di' % len(v), *v))
            return to if out else 1
        if sp[0] == 'd':
            e.wf64(self.tmp, v)
            return 0
        if v == 'none':                                  # what holds nothing or finds nothing returns NULL
            return 0
        return self.addr[v] if isinstance(v, str) else v

    def add(self, name, recv, a):
        self.log.append([name, recv] + list(a) + [self.e.rand_calls])
        return 0

    # -- the special ones
    def do___cast(self, ecx, w):
        """__RTDynamicCast(p, vfDelta, source, target, isReference)."""
        if w[0] == 0:
            return 0
        n = self.name.get(w[0])
        to = self.e.read_cstr(w[3] + 8).decode()
        ok = {'.?AVPetSprite@@': PETS, '.?AVCharacterSprite@@': PETS + ('mouse',), '.?AVAlpoSprite@@': NAMES,
              '.?AVToySprite@@': TOYS[:2], '.?AVToySprite3D@@': TOYS[:2]}
        if to not in ok or n is None:
            raise Left('cast to ' + to)
        return w[0] if n in ok[to] else 0

    def do_setdrawpoint(self, ecx, w):
        self.add('setdrawpoint', self._ptr(ecx), [s32(w[1]), s32(w[2])])
        self.e.write(w[0], struct.pack('<2i', 0, 0))
        return w[0]

    def do_getandrewfuturepoint(self, ecx, w):           # 0x005309D0, no question: p1 + n * (p1 - p2)
        n, x1, y1, x2, y2 = [s32(v) for v in w[1:6]]
        self.e.write(w[0], struct.pack('<2i', x1 + n * (x1 - x2), y1 + n * (y1 - y2)))
        return w[0]

    def do_getactivegoaltoken(self, ecx, w):
        return self.tok[self.name[ecx][3:]]

    def _gm(self, ecx, what, *a):
        n = self.name[ecx][3:]
        self.log.append([what, n] + list(a) + [self.e.rand_calls])
        return n

    def _moved(self, name, ecx):
        """After a GoalManager call: the token as it leaves it."""
        t = self.tok[self.name[ecx][3:]] + 0x40
        if self.o.pick('replaced', [0, 0, 1]):
            self.e.w32(t + 4, 0x7E)
        return t

    def do_plansuccess(self, ecx, w):
        self._gm(ecx, 'plansuccess')
        self._moved('plansuccess', ecx)

    def do_planfailure(self, ecx, w):
        self._gm(ecx, 'planfailure')
        self._moved('planfailure', ecx)

    def do_updateplan(self, ecx, w):
        self._gm(ecx, 'updateplan', self.e.s32(w[0] + 0x34), self.e.s32(w[0] + 0x38))
        self.e.w32(self._moved('updateplan', ecx) + 0x34, 1)

    def do_setupgotostep(self, ecx, w):
        self._gm(ecx, 'setupgotostep', s32(w[1]))
        t = self._moved('setupgotostep', ecx)
        self.e.w32(t + 0x38, w[1] | 1)
        self.e.w32(t + 0x34, 1)

    def do_trytotargetanedge6(self, ecx, w):             # (edge, bool, XTPoint *, int *, int *, XTSmartPtr<Ledge *> const &)
        edge, p, a, b = self.o.edge6(s32(w[0]), w[1] & 0xFF)
        self.e.write(w[2], struct.pack('<2i', *p))
        self.e.w32(w[3], a)
        self.e.w32(w[4], b)
        return edge

    def do_updategoals(self, ecx, w):
        self._gm(ecx, 'updategoals')

    def do_deletegoal(self, ecx, w):
        self._gm(ecx, 'deletegoal', s32(w[0]), int(w[1] & 0xFF != 0))

    def do_deleteallgoalsbeyondindex(self, ecx, w):
        self._gm(ecx, 'deleteallgoalsbeyondindex', s32(w[0]), int(w[1] & 0xFF != 0))

    def do_printoutgoals(self, ecx, w):
        self._gm(ecx, 'printoutgoals')

    def do_setactivegoalstatus(self, ecx, w):
        self.e.w32(self.tok[self.name[ecx][3:]] + 0x34, w[0])

    def do_addgoal(self, ecx, w):
        t = w[0]
        e = self.e
        a = [e.s32(t + 4), self._ptr(e.u32(t + 0x14)), self._ptr(e.u32(t + 0x24)), e.s32(t + 0x28), e.s32(t + 0x2C),
             e.s32(t + 0x30), e.s32(t + 0x38)]
        self._gm(ecx, 'addgoal', *a)

    def do_locomotetosprite1(self, ecx, w):              # the one call that tells NULL from g_EmptySprite here
        return self.add('locomotetosprite1', self._ptr(ecx), ['null' if w[0] == 0 else self._ptr(w[0])])

    def do_getgoalinfo5(self, ecx, w):
        raise Left('pet::getgoalinfo5')

    # -- a case
    def run(self, va, c, consts, null=None):
        """-> [log, {changed field: value}, rand state]; null: 0 / 1: every missing sprite is g_EmptySprite / NULL"""
        self.null = null
        e = self.e
        o = self.o = Oracle(self.spec, c['seed'], consts, c['plan'])
        mem = bytearray(self.clean)

        def put(at, off, v, size=4):
            at += off - OBJS
            mem[at:at + size] = (v & ((1 << 8 * size) - 1)).to_bytes(size, 'little')
        for n in PETS:
            put(self.addr[n], 0x3D0C, o.state(n, 'cur'))
            put(self.addr[n], 0x3D10, o.state(n, 'next'))
            put(self.gm[n], 0x20, o.processing(n), 1)
            for f in FIELDS:
                v = o.field(n, f)
                put(self.addr[n], int(f, 16), 0 if v == 'none' and (f in ('3EE8', '3EF8', '32FC') or f == '330C' and o.plan == STATE + 9) else self.sprite(v, n + f) if f in FPTR else v, 1 if f in FBYTE else 2 if f in FWORD else 4)
            t = token_init(o, n, c if n == 'me' else None)
            at = self.tok[n]
            for k, v in t.items():
                put(at, TOKEN_OFF[k], self.sprite(v, n + k) if isinstance(v, str) else v, 1 if k in TOKB else 4)
        for i, n in enumerate(TOYS + ('mouse', 'cursor', 'case', 'none')):
            if n not in PETS:
                put(self.addr[n], 0x3698, 500 + i, 2)
        for i, v in enumerate(o.screen()):
            put(self.shl, 0x2AC + 4 * i, v)
        for k in SHL:
            put(self.shl, int(k, 16), o.shl(k), 1 if k in ('2B', '2DA', '383', '2D0', '2DB', '2D1') else 4)
        for n in PETS + TOYS + ('cursor', 'case'):
            put(self.addr[n], 0x3BD8, struct.unpack('<Q', struct.pack('<d', o.value('getspeed', n, [])))[0], 8)
        for a in self.petzinfo.values():
            n = next(k for k, v in self.petzinfo.items() if v == a)
            e.w32(a + 0x5BB80, a + 0x5C000)              # its SpriteDescriptor: 41 DataValues
            e.w32(a + 0x5C004, a + 0x5C100)
            e.write(a + 0x5C100, b''.join(struct.pack('<IiiiIiiI', 0x0059DA3C, o.attitude(n, i), 0, 100, 1, 0, 0x3C, 0) for i in range(41)))
            put(self.addr[n], 0x14, self.addr[n])        # Personality +0x14: do_getpersonality answers the pet itself
            for off in ('18', '1C', '30'):
                e.w32(a + int(off, 16), o.petzinfo(off))
        for i, v in enumerate(o.voice()):
            put(self.lists, 0x60 + 0x10 * i + 8, v)
        for n in PETS:
            put(self.addr[n], 0x4B60, len(o.voice()))
        e.w32(BEVENT, 0xFFFFFFFF)
        if hasattr(self, 'extra'):                       # tools/emu_petdoor.py
            self.extra(put)
        mem = bytes(mem)
        e.write(OBJS, mem)
        self.log = []
        e.holdrand, e.rand_calls = c['seed'], 0
        mark = e.heap_mark()
        try:
            tok = self.tok['me'] + (0 if c['goal'] else 0x40)
            if 'method' in c:                            # tools/emu_methods.py
                ret = self.method(va, c)
            elif 'ticks' in c:
                self.ticks(va, c, mem)
            else:
                args = (int(c['step'] == 0), int(c['step'] == 2)) if c['plan'] >= STATE else (tok,)
                e.call(va, self.addr['me'], *args, this=self.this.get(c['plan'], 0), max_insns=200000)
        finally:
            e.heap_release(mark)
        out = self._changed(mem, e.read(OBJS, len(mem)))
        if 'method' in c:
            out['ret'] = ret
        if e.s32(BEVENT) != -1:
            out['banner'] = e.s32(BEVENT)
        return [self.log, out, e.holdrand]

    def ticks(self, va, c, mem):
        """A whole state on the same memory: enter, tick after tick with new answers and cues, the exit after the tick that asked for
        another state (or after c['ticks']).  After each tick ['tick', k, {changed since the start}] joins the log.  c['stop']: that
        many calls only, no exit (what the next one needs is not in this world)."""
        e, o, me, last = self.e, self.o, self.addr['me'], False
        for k in range(c.get('stop', 1 << 30)):
            o.tick, n = k, len(self.log)
            if k:
                e.w32(me + 0x3068, o.cues())
            try:
                e.call(va, me, int(k == 0), int(last), this=self.this.get(c['plan'], 0), max_insns=200000)
            except (Left, EmuError) as ex:
                if k and 'stop' not in c:
                    c['stop'], c['why'] = k, str(ex)
                raise
            self.log.append(['tick', k, self._changed(mem, e.read(OBJS, len(mem)))])
            if last:
                break
            last = k >= c['ticks'] or any(x[:2] == ['newstate', 'me'] for x in self.log[n:])

    def _changed(self, old, new):
        out = {}
        if old == new:
            return out
        import numpy as np
        a, b = np.frombuffer(old, '<u4'), np.frombuffer(new, '<u4')
        for i in np.nonzero(a != b)[0].tolist():
            x, y = int(a[i]), int(b[i])
            at, off = OBJS + 4 * i, None
            if at < self.addr['me'] + len(NAMES) * OBJ:
                n = NAMES[(at - OBJS) // OBJ]
                off = (at - OBJS) % OBJ
                if off < 0x200:                          # the smart pointers' chain at +0x12C..
                    continue
                key = '%s.%X' % (n, off)
                if not EXTRA and self.o.plan >= STATE and n not in PETS and off in (0x3B8C, 0x3B90):
                    continue                             # a pillow's own z-fix: the port keeps it in the toy's vars
                if '%X' % off in FPTR:
                    if self._ptr(x) != self._ptr(y):
                        out[key] = self._ptr(y)
                    continue
                if ('%X' % (off + 4) in FPTR or '%X' % (off + 8) in FPTR or '%X' % (off + 12) in FPTR):
                    continue
            elif at == self.shl + 0x2C8:                 # the pet the hand holds
                out['shl.2C8'] = self._ptr(y)
                continue
            elif at == self.shl + 0x368:
                out['shl.368'] = y
                continue
            else:
                for n, t in self.tok.items():
                    if t <= at < t + 0x140:
                        key = '%s.%s' % (n, TOKEN_NAME.get(at - t, '?%X' % (at - t)))
                        break
                    if at == self.gm[n] + 0x20:
                        out[n + '.processing'] = y & 0xFF
                        break
                else:
                    raise Left('write to 0x%08X' % at)
                if at == self.gm[n] + 0x20:
                    continue
                if TOKEN_NAME.get(at - t) in ('sp1', 'sp2', 'pt.sp1', 'pt.sp2', 'pt.sp3'):
                    if self._ptr(x) != self._ptr(y):
                        out[key] = self._ptr(y)
                    continue
                if any(o - 0xC <= at - t < o for o in SMART):
                    continue
            small = [k for k in range(4) if '%X' % ((off or 0) + k) in FBYTE + FWORD] if off else \
                [k for k in range(4) if TOKEN_NAME.get(at - t + k) in TOKB]
            if small:
                for k in small:
                    w = 2 if off and '%X' % (off + k) in FWORD else 1
                    p, q = ((v >> 8 * k) & ((1 << 8 * w) - 1) for v in (x, y))
                    if p != q:
                        out['%s.%X' % (n, off + k) if off else '%s.%s' % (n, TOKEN_NAME[at - t + k])] = q
            else:
                out[key] = s32(y)
        return out


ANSWERS = {'getothersuitablepet': 's'}                   # what the port's twin returns, where the signature says otherwise
DOES = {'ifoffscreenthenanimateonscreen'}                # returns something and does something
NULLS = [0, 0, 0, 1]                                     # a missing sprite is NULL (1) or g_EmptySprite
SMART = (0x14, 0x24, 0x54, 0x64, 0x10C, 0x11C, 0x130)     # a GoalToken's smart pointers
FIELDS = sorted(set(FBYTE + FWORD + list(FPTR) + list(FDOM) + (
    '358 2A0 303C 302C 214 3C74 3C78 3C80 3C84 3C88 3C8C 3C90 3CB8 3CC4 3CC8 3CCC 3CD0 3B70 3B90 3D60 3D64 3D68 3D6C 3D70 3D7C 3D84 '
    '3D88 3DA8 3DB0 3DB4 3DBC 3E28 3E2C 3E30 4908 490C 4B80 4B84 4B88 4B8C 4B90 4B94 4B9C 4BA0 4BA4').split()))
TOKEN_OFF = {'goal': 4, 'sp1': 0x14, 'sp2': 0x24, 'a28': 0x28, 'a2c': 0x2C, 'a30': 0x30, 'status': 0x34, 'priority': 0x38,
             '3C': 0x3C, 'pt.plan': 0x44, 'pt.sp1': 0x54, 'pt.sp2': 0x64, 'pt.a28': 0x68, 'pt.a2c': 0x6C, 'pt.a30': 0x70,
             'pt.status': 0x74, 'pt.step': 0x78, 'pt.ticks14': 0x7C, 'pt.stepticks14': 0x80, 'pt.ticks': 0x84,
             'pt.stepticks': 0x88, 'pt.goto': 0x8C, 'pt.sp3': 0x130, '134': 0x134, '138': 0x138, '139': 0x139, '13C': 0x13C}
TOKEN_OFF.update({'pt.' + k: 0x40 + int(k, 16) for k in PTDW + PTB})
TOKEN_NAME = {v: k for k, v in TOKEN_OFF.items()}
TOKB = tuple('pt.' + k for k in PTB) + ('138', '139')


GOALF = {'134': [0, 1, 2, 3], '138': [0, 1], '139': [0, 1], '13C': [0, 1]}
GOAL, STATE = 0x1000, 0x2000                             # a goal's / a state's body in a case: + its id


def token_init(o, n, c):
    """The active goal's token of pet n; c: this pet's case (step and status given)."""
    t = {k: o.token(n, k) for k in ('a28', 'a2c', 'a30', 'priority', 'goal', 'sp1', 'sp2')}
    t.update({'status': 1, '3C': 0})
    t.update({k: o.pick('token|%s|%s' % (n, k), d) for k, d in GOALF.items()})
    for k in ('a28', 'a2c', 'a30', 'ticks14', 'stepticks14', 'goto') + tuple(PTDW) + tuple(PTB):
        t['pt.' + k] = o.token(n + '.pt', k)
    same = o.pick('samesprites', [0, 0, 1])
    for k in ('sp1', 'sp2'):
        t['pt.' + k] = t[k] if same else o.token(n + '.pt', k)
    t['pt.sp3'] = 'none'
    t['pt.ticks'], t['pt.stepticks'] = 14 * t['pt.ticks14'], 14 * t['pt.stepticks14']
    if c and c['plan'] >= STATE:
        t.update({'pt.plan': o.token('me.pt', 'plan'), 'pt.step': o.token('me.pt', 'step'), 'pt.status': 1})
    elif c and c['goal']:                                  # a goal's body: goal status and mode given
        t.update({'goal': c['plan'] - GOAL, 'status': c['step'], '3C': c['mode'], 'pt.status': 1,
                  'pt.plan': o.token('me.pt', 'plan'), 'pt.step': o.token('me.pt', 'step')})
    elif c:
        t.update({'pt.plan': c['plan'], 'pt.step': c['step'], 'pt.status': c['status']})
    else:
        t.update({'pt.plan': o.token(n + '.pt', 'plan'), 'pt.step': o.token(n + '.pt', 'step'), 'pt.status': 1})
    return t


def _cs():
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    return Cs(CS_ARCH_X86, CS_MODE_32)


# ------------------------------------------------------------------ a body's own constants, steps and instructions
class Body:
    """The code of a Plan::Execute at va: its instructions (following the jump tables), the constants it compares
    with, the step fields it tests."""
    def __init__(self, e, va, end):
        from capstone import x86
        cs = _cs()
        cs.detail = True
        self.ins, todo, imm, tab = {}, [va], set(), []
        while todo:
            a = todo.pop()
            while va <= a < end and a not in self.ins:
                i = next(cs.disasm(e.read(a, 16), a), None)
                if i is None:
                    break
                self.ins[a] = i.size
                op = i.operands
                if i.mnemonic == 'cmp' and op[1].type == x86.X86_OP_IMM and op[0].size == 4 or \
                        i.mnemonic == 'cmp' and op[1].type == x86.X86_OP_IMM and op[0].size == 1:
                    v = s32(op[1].imm)
                    if abs(v) < 0x10000:
                        imm.add(v)
                if i.mnemonic == 'ret':
                    break
                if i.mnemonic[0] == 'j':
                    if op[0].type == x86.X86_OP_IMM:
                        todo.append(op[0].imm)
                    elif op[0].type == x86.X86_OP_MEM and op[0].mem.disp > 0x400000:
                        t, k = op[0].mem.disp & 0xFFFFFFFF, 0
                        while va <= e.u32(t + 4 * k) < end:
                            todo.append(e.u32(t + 4 * k))
                            k += 1
                    if i.mnemonic == 'jmp':
                        break
                a += i.size
        c = {0, 1, -1, 2, 5, 100, 1003}
        for v in imm:
            c |= {v - 1, v, v + 1}
        self.consts = sorted(c)
        self.steps = max([v for v in imm if 0 <= v <= 0x50] + [8]) + 8
        if va == 0x004FC5B0:                             # PlanLureMouse: its limit 0x40 is compared in a register
            self.steps = 0x44


    def fields(self, e):
        """The pet's own fields this body reads or writes join the ones the test sets and compares."""
        from capstone import x86
        cs = _cs()
        cs.detail = True
        inner = {int(f, 16) - k for f in FPTR for k in (4, 8, 12)} | {0x3080, 0x3D54, 0x3D58, 0x4B74, 0x4B5C, 0x4B60, 0x3D08, 0x3D0C, 0x3D10, 0x3BD8, 0x3BDC, 0x3C70}
        for a in self.ins:
            i = next(cs.disasm(e.read(a, 16), a))
            for op in i.operands:
                d = op.mem.disp if op.type == x86.X86_OP_MEM else 0
                f = '%X' % d if 0x3000 <= d < 0x5000 else ''
                if f and f not in FIELDS and d not in inner and i.mnemonic not in ('lea', 'call') and op.size in (1, 2, 4) and not op.mem.index:
                    FIELDS.append(f)
                    if op.size < 4:
                        (FBYTE if op.size == 1 else FWORD).append(f)


def o_field(o, n):
    return o.field(n, '3698') if n in PETS else 500 + (TOYS + ('mouse', 'cursor', 'case', 'none')).index(n)


class Frozen(dict):
    __hash__ = object.__hash__


def python_side(spec):
    """The port's plans on the same world: run(fn, case, consts) -> [log, changed, rand]."""
    import goalmanager as GM
    import petbrain as PB

    class Brain:
        def __init__(self, w, name):
            self.__dict__.update(_w=w, _n=name, sprite=w.sp[name], rng=w.rng, gm=Gm(w, name), cursor_sprite='cursor')

        f3B80 = property(lambda self: self.f3B8C, lambda self, v: setattr(self, 'f3B8C', v))      # as tools/petbrain.py

        def __getattr__(self, k):
            w, n = self._w, self._n
            m = re.match(r'f([0-9A-F]{3,4})$', k)
            if m:
                v = w.field0(n, m.group(1))
                self.__dict__[k] = v
                return v
            if k == 'f3DD8_null':                        # what World.run put there
                return bool(w.o.pick('null' + n + '3DD8', NULLS) if w.null is None else w.null)
            c = canon(k)
            if k in TABLES:
                return TABLES[k]
            if k == 'personality':
                import personality as PS
                return PS.Personality(None, [PS.DataValue(w.o.attitude(n, i)) for i in range(41)], [])
            if k == 'emotions':
                return Obj(add_emotion=lambda t: w.log.append(['addemotion', n, t.id, w.nm(t.sp1), w.nm(t.sp2), t.value, w.draws]),
                           init_emotions=lambda b: w.log.append(['initemotions', b._n, w.draws]))
            if k == 'EmotionToken':
                import petsensors
                return petsensors.EmotionToken
            if k == '_other':
                return lambda sp: w.b[sp['id']] if isinstance(sp, dict) and sp['id'] in PETS else None
            if k == 'state':
                return lambda: w.o.state(n, 'cur')
            h = getattr(w, 'do_' + c, None)
            if h:
                return lambda *a: h(self, *a)
            if c in OWN_PORT:
                return getattr(PB.Brain, k).__get__(self)
            if c == 'shiftsprite':                           # the held sprite's own Shift (vslot 0x10C)
                return lambda sp, x, y: w.log.append(['shift', w.nm(sp), x, y, w.draws])
            if c in ('eyetracksprite1', 'makevocalsound'):   # (null=: the port's own, NULL or g_EmptySprite)
                return lambda sp, null=False: w.ask(n, c, (sp,), k)
            return lambda *a: w.ask(n, c, a, k)

        @property
        def vm(self):
            return Vm(self)

        @property
        def voice(self):
            return [Obj(frame=v) for v in self._w.o.voice()]

        @property
        def petzinfo(self):
            return self.__dict__.setdefault('_info', Obj(**{'f' + k: self._w.o.petzinfo(k) for k in ('18', '1C', '30')}))

        @property
        def sprite(self):
            return self._w.sp[self._n]

        @property
        def shl_30(self):
            v = self._w.o.shl('30')
            return lambda: v

        @property
        def adj_species(self):
            return self._w.o.value('getadjvalue', self._n, [1])

        @property
        def sm(self):
            return Obj(cur=self._w.o.state(self._n, 'cur'), next=self._w.o.state(self._n, 'next'), base_new_state=lambda s: self._w.log.append(
                ['basenewstate', self._n, s, self._w.draws]))

        @property
        def shl(self):
            return Shl(self._w.o)

        @property
        def newborn(self):
            return bool(self._w.o.value('getisnewborn', self._n, []))

        @property
        def bio(self):
            w = self._w

            def does(what, k):
                return lambda v: w.log.append([what, self._n, k, v, w.draws])
            return [Obj(get_val=lambda k=k: w.o.bio(self._n, k), set_val=does('bioset', k), increment=does('bioincrement', k),
                        decrement=does('biodecrement', k)) for k in range(20)]

        @property
        def pet(self):
            return self._w.pet

    class Shl:
        """g_ShlGlobals: b.shl.f30, b.shl.b2B .."""
        def __init__(self, o):
            self.__dict__['o'] = o

        def __getattr__(self, k):
            if k in self.o.__dict__.get('shl_sprites', ()):      # tools/emu_petdoor.py: +0x2C8
                return self.o.shl_sprites[k]
            if k[1:] not in SHL:
                raise Left('shl.' + k)
            return self.o.shl(k[1:])

        def __setattr__(self, k, v):
            if k == 'f368':                              # when the next pet comes out (the screen saver's plan)
                self.o.f368 = v
                return
            if k != 'f2C8':
                raise Left('shl.%s =' % k)
            self.o.hand = v
            self.o.__dict__.get('shl_sprites', {})[k] = v

    class Vm:
        """The ScriptSprite part, tools/scriptvm.py: its fields are the pet's."""
        def __init__(self, b):
            self.__dict__['b'] = b

        def __getattr__(self, k):
            if k == 'env':
                return Obj(shl_30=self.b._w.o.shl('30'))
            if k in ('push_script_elements', 'push_transition_to_neutral_pos', 'reset_layered_action'):
                def call(*a):
                    a = [int(x) for x in a if x != END]
                    self.b._w.log.append([canon(k), self.b._n] + a + [self.b._w.draws])
                return call
            if k == 'nbs':
                return Nbs(self.b)
            if k == 'layered_frames_remaining':
                return lambda *a: self.b._w.ask(self.b._n, 'getlayeredframesremaining', a, k)
            if k not in VM and canon(k) in spec:         # a ScriptSprite method
                return lambda *a: self.b._w.ask(self.b._n, canon(k), a, k)
            if k not in VM:
                raise Left('vm.' + k)
            self.b._w.vmset.setdefault(self.b._n, set()).add('f' + VM[k])
            return getattr(self.b, 'f' + VM[k])

        def __setattr__(self, k, v):
            if k == 'suppress' and v:                    # vslot 0xBC SupressNextAutoTransition
                self.b._w.log.append(['supressnextautotransition', self.b._n, self.b._w.draws])
                return
            if k == 'target':                            # the VM's own copy: the event beside it is the call (StateHeld has none)
                if self.b._w.o.plan == STATE + 9:
                    self.b._w.log.append(['settargetsprite', self.b._n, self.b._w.nm(v), self.b._w.draws])
                return
            if k not in VM:
                raise Left('vm.' + k)
            self.b._w.vmset.setdefault(self.b._n, set()).add('f' + VM[k])
            setattr(self.b, 'f' + VM[k], v)

    class Nbs:
        """The next BallState (+0x31B8): BALLSTATE's keys are the pet's fields."""
        def __init__(self, b):
            self.b = b

        def __getitem__(self, k):
            if k not in BALLSTATE:
                raise Left('nbs.' + k)
            f = BALLSTATE[k]
            return [getattr(self.b, 'f' + x) for x in f] if isinstance(f, list) else getattr(self.b, 'f' + f)

        def get(self, k, _default=None):
            return self[k]

        def __setitem__(self, k, v):
            f = BALLSTATE[k]
            for x, y in zip(f, v) if isinstance(f, list) else [(f, v)]:
                setattr(self.b, 'f' + x, y)

    class Gm:
        def __init__(self, w, name):
            self.w, self.n = w, name
            self.processing = self.was = bool(w.o.processing(name))

        def active_goal_token(self):
            return self.w.tok[self.n]

        @property
        def registry(self):
            v = self.w.o.goal17(self.n)
            return Obj(goal=lambda _id: None if v is None else Obj(f17=v))

        def _do(self, what, *a):
            self.w.log.append([what, self.n] + list(a) + [self.w.draws])
            if what != 'addgoal' and self.w.o.pick('replaced', [0, 0, 1]):
                self.w.tok[self.n].pt.plan = 0x7E

        def plan_success(self):
            self._do('plansuccess')

        def plan_failure(self):
            self._do('planfailure')

        def update_plan(self, pt):
            self._do('updateplan', pt.status, pt.step)
            pt.status = 1

        def setup_go_to_step(self, pt, step):
            self._do('setupgotostep', step)
            pt.step, pt.status = step | 1, 1

        def update_goals(self):
            self.w.log.append(['updategoals', self.n, self.w.draws])

        def set_plan_step_status(self, v):
            self.w.log.append(['setplanstepstatus', self.n, v, self.w.draws])

        def set_goal_processing(self, v):
            self.w.log.append(['setgoalprocessing', self.n, int(bool(v)), self.w.draws])

        def delete_goal(self, i, show):
            self.w.log.append(['deletegoal', self.n, i, int(bool(show)), self.w.draws])

        def delete_all_goals_beyond_index(self, i, force):
            self.w.log.append(['deleteallgoalsbeyondindex', self.n, i, int(bool(force)), self.w.draws])

        def print_out_goals(self):
            self.w.log.append(['printoutgoals', self.n, self.w.draws])

        def set_active_goal_status(self, v):
            self.w.tok[self.n].status = v

        def add_goal(self, t):
            self._do('addgoal', t.goal, self.w.nm(t.sp1), self.w.nm(t.sp2), t.a28, t.a2c, t.a30, t.priority)

        def __getattr__(self, k):
            raise Left('gm.' + k)

    class Point(Frozen):
        def place(self, x, y):
            self.w.log.append(['setdrawpoint', self['id'], x, y, self.w.draws])

    class Obj:
        def __init__(self, **kw):
            self.__dict__.update(kw)

        def __getattr__(self, k):
            raise Left('.' + k)

    class PyWorld:
        def run(self, fn, c, consts):
            o = self.o = Oracle(spec, c['seed'], consts, c['plan'])
            self.log, self.draws, self.vmset = [], 0, {}
            self.null = c.get('null')
            r = self.rng = GM.MsvcRand(c['seed'])
            real = r.rand

            def rand():
                self.draws += 1
                return real()
            r.rand = rand
            self.sp = {n: Frozen(id=n, vars={'s3BD8': o.value('getspeed', n, []),
                                             'rooted': bool(o.value('getrooted', n, []))}) for n in PETS + TOYS}
            self.sp['mouse']['mouse'] = True
            for n in ('point', 'point2'):
                self.sp[n] = Point(id=n, vars={})
                self.sp[n].w = self
            self.sp.update(none=None, cursor='cursor', case='case')
            L = o.screen()
            self.pet = Obj(run=Obj(playpen=list(L), vars={}, case='case', session=None, banner=None,
                                   cursor_sprite_state=Obj(f3CC8=0, f3CCC=None, vars={}, xc=Obj(shl=True, jump_cut_to_cursor=lambda *_: None, push_transition_to_neutral=lambda *_: None))))
            self.tok = {}
            for n in PETS:
                self.tok[n] = t = GM.GoalToken()
                self.put(t, token_init(o, n, c if n == 'me' else None), n)
            old = {n: self.get(t) for n, t in self.tok.items()}
            self.b = {}
            for n in PETS:
                self.b[n] = Brain(self, n)
                self.sp[n]['pet'] = Obj(brain=self.b[n])
            self.banner = None
            if hasattr(self, 'prepare'):                 # tools/emu_petdoor.py
                self.prepare(c)
            if 'method' in c:                            # tools/emu_methods.py
                ret = self.method(fn, c)
            elif 'ticks' in c:
                last = False
                for k in range(c.get('stop', 1 << 30)):
                    self.o.tick, n = k, len(self.log)
                    if k:
                        self.vmset.setdefault('me', set()).add('f3068')
                        self.b['me'].f3068 = self.o.cues()
                    fn(self.b['me'], k == 0, last)
                    self.log.append(['tick', k, self.changed(old)])
                    if last:
                        break
                    last = k >= c['ticks'] or any(x[:2] == ['newstate', 'me'] for x in self.log[n:])
            elif c['plan'] >= STATE:
                fn(self.b['me'], c['step'] == 0, c['step'] == 2)
            else:
                fn(self.b['me'], self.tok['me'] if c['goal'] else self.tok['me'].pt)
            out = self.changed(old)
            if self.banner is not None:
                out['banner'] = self.banner
            if 'method' in c:
                out['ret'] = ret
            if hasattr(self, 'finish'):
                self.finish(out)
            return [self.log, out, r.seed]

        def changed(self, old):
            """{field: value} of what the pets and their tokens have now and had not at the start."""
            o, out = self.o, {}
            for n in PETS:
                g = self.b[n].gm
                if bool(g.processing) != g.was:
                    out[n + '.processing'] = int(g.processing)
                for k, v in self.get(self.tok[n]).items():
                    if v != old[n][k]:
                        out['%s.%s' % (n, k)] = v
                for k, v in self.b[n].__dict__.items():
                    if not re.match(r'f[0-9A-F]{3,4}$', k) or k == 'f48F0':     # emu_states.py's
                        continue
                    off = int(k[1:], 16)
                    if k[1:] in VM.values() and k not in self.vmset.get(n, ()):
                        out['%s.%s, set on the Brain, not its vm' % (n, k)] = v
                        continue
                    for i, x in enumerate(v if isinstance(v, (list, tuple)) else [v]):
                        f = '%X' % (off + 4 * i)
                        x = 'none' if f in FPTR and x == 0 else self.nm(x) if f in FPTR or isinstance(x, dict) else 0 if x is None else x if isinstance(x, str) else int(x)
                        if f not in FIELDS or x != o.field(n, f):
                            out['%s.%s' % (n, f)] = x
            if hasattr(self.o, 'f368'):
                out['shl.368'] = self.o.f368
            if hasattr(self.o, 'hand'):
                out['shl.2C8'] = self.nm(self.o.hand)
            return out

        def nm(self, v):
            if v is None:
                return 'none'
            if v is GM.NULL:
                return 'null'
            if isinstance(v, Brain):                     # g_ShlGlobals +0x2C8 of the pet door states
                return v._n
            return v['id'] if isinstance(v, dict) else v

        def put(self, t, d, n):
            for k, v in d.items():
                if v == 'none' and k[-3:] in ('sp1', 'sp2') and (self.o.pick('null' + n + k, NULLS) if self.null is None else self.null):
                    setattr(t.pt if k[:3] == 'pt.' else t, k[-3:], GM.NULL)
                    continue
                o, k = (t.pt, k[3:]) if k.startswith('pt.') else (t, k)
                setattr(o, ATTR.get(k) or (k if k[0].islower() else 'f' + k), self.sp[v] if isinstance(v, str) else v)

        def get(self, t):
            out = {}
            for k in TOKEN_OFF:
                o, a = (t.pt, k[3:]) if k.startswith('pt.') else (t, k)
                v = getattr(o, ATTR.get(a) or (a if a[0].islower() else 'f' + a))
                out[k] = self.nm(v) if a in ('sp1', 'sp2', 'sp3') else int(v)
            return out

        def field0(self, n, f):
            if f == '4B80':
                return [self.o.field(n, '4B80'), self.o.field(n, '4B84')]
            if f == '4B88':
                return [self.o.field(n, k) for k in ('4B88', '4B8C', '4B90', '4B94')]
            if f == '4908':
                return [self.o.field(n, k) for k in ('4908', '490C')]
            if f == '3CCC':
                return [self.o.field(n, k) for k in ('3CCC', '3CD0')]
            if f in ('3CA0', '3CA8') or EXTRA and f in ('4974', '497C'):
                return [self.o.field(n, f), self.o.field(n, '%X' % (int(f, 16) + 4))]
            if f not in FIELDS:
                raise Left('field +0x' + f)
            v = self.o.field(n, f)
            if f in ('3EF8', '3EE8') and v == 'none':              # the port's 0 for nobody
                return 0
            return self.sp[v] if f in FPTR else v

        # -- calls
        def ask(self, recv, c, a, k):
            a = list(a)
            if c in ALIAS:
                c, r = ALIAS[c]
                if r >= 0:
                    recv = self.nm(a.pop(r))
            if c == 'soundstopmine':                     # no virtual slot
                self.log.append([c, recv, self.draws])
                return None
            if c not in spec:
                raise Left(k)
            ret, kinds, does = spec[c]
            flat = []
            for x in a:
                for y in x if isinstance(x, (list, tuple)) else [x]:
                    flat.append(int(y) if isinstance(y, (bool, int)) else y if isinstance(y, float) else self.nm(y))
            if c in DEFAULTS and len(flat) < len(DEFAULTS[c]):
                flat += DEFAULTS[c][len(flat):]
            if c == 'getpetbiorhythm2' and len(flat) == 1:
                flat.insert(0, recv)
            flat = ['none' if t == 's' and x == 0 else x for x, t in zip(flat, kinds)] + flat[len(kinds):]
            if does:
                self.log.append([c, recv] + flat + [self.draws])
            if ret == 'v':
                return None
            v = self.o.value(c, recv, flat)
            if c == 'getonscreenifneeded':
                return v is not None, v
            if c == 'getspriterelationship':
                return Obj(f0=v[0], f4=v[1], f8=v[2], fC=v[3])
            if c == 'getpetdoor':
                return Obj(rect=list(DOOR)) if v == 'door' else None
            if ret in ('pt', 'bpt', 'rect'):
                return tuple(v) if v is not None else None
            return self.sp[v] if isinstance(v, str) else v

        def do_screen(self, b):
            return tuple(self.o.screen())

        def do_setdrawrect(self, b, r):
            if self.o.plan != STATE + 9:                 # the original's SetDrawPoint
                raise Left('set_draw_rect')
            self.log.append(['setdrawrect', b._n, *map(int, r), self.draws])

        def do_cued(self, b, n):
            return bool((b.vm.cue_main >> n) & 1)

        def do_vmsprite330c(self, b):
            return b.f330C

        def do_spritetoken(self, b, sp):
            n = self.nm(sp)
            return o_field(self.o, n)

        def do_setplanstepstatus(self, b, v):
            b.gm.set_plan_step_status(v)

        def do_newstate(self, b, v):
            self.log.append(['newstate', b._n, v, self.draws])

        def do_setused(self, b, sp):
            self.log.append(['setused', b._n, self.nm(sp), self.draws])

        def do_eyes(self, b, what, *a):
            self.log.append(['eyes' + canon(what) if what != 'resetEyelids' else 'reseteyelids', b._n, self.draws])

        def do_popscript(self, b):
            self.log.append(['popscript', b._n, self.draws])
            v = self.o.popscript()
            return bool(v[0]), v[1]

        def do_ev(self, b, what, *a):
            w = EVENTS.get(what)
            if what == 'ballz.showOrHideBall':
                self.log.append([w, b._n if a[0] == 'self' else a[0], a[1], int(a[2]), self.draws])
            elif what.startswith('sprite.') and w:
                self.log.append([w, self.nm(a[0])] + list(a[1:]) + [self.draws])
            elif what == 'fudger.alignOverSteps':
                self.log.append(['setupalign', b._n, a[0], a[1], self.draws])
                self.log.append(['alignoverstepsgo', b._n, a[0], a[2], self.draws])
            elif w:
                self.log.append([w, b._n] + [self.nm(x) if w[:4] == 'sett' or w == 'setused' else x for x in a] + [self.draws])
            elif what == 'eyes':
                self.log.append(['eyes' + canon(a[0]), b._n, self.draws])
            elif what == 'vetRecord':
                self.log.append(['vetrecord', b._n, int.from_bytes(a[0].encode(), 'big'), a[1], a[2], self.draws])
            elif what in HAND:
                self.log.append([HAND[what], b._n] + (list(a) if what[:3] == 'cur' else []) + [self.draws])
            elif what == 'banner':
                self.banner = a[1]
            elif what == 'bannerEvent':
                self.banner = a[0] // 0x240
            elif what == 'fudger.setState':
                setattr(b, 'f%X' % (a[0] + 8), a[1])
            elif what not in LOG_ONLY:                   # an event nothing here knows is a call the port may drop
                raise Left('ev ' + what)

        def do_shlbyte(self, b, k):
            return self.o.shl(k[1:])

        def do_rand2(self, b, lo, hi):
            return GM.rand2(b, lo, hi)

        def do_casesprite(self, b):
            return 'case'

        do_gcaseptr = do_casesprite

        def do_trytotargetanedge6(self, b, edge, flag, ledge):
            return self.o.edge6(edge, int(flag))

        def do_determinedistance(self, b, p, q):
            return int(((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) ** 0.5 + 0.5)

        def do_frame(self, b):
            return NOW

        def do_timenow(self, b):
            return TIME

        def do_findpetbydependentid(self, b, i):
            return next((self.sp[n] for n in PETS if self.o.field(n, '3698') == i), None)

        def do_findpetbyid(self, b, i):
            return next((self.b[n] for n in PETS if self.o.field(n, '3698') == i), None)

        def do_addgoalto(self, b, sp, t):
            self.b[self.nm(sp)].gm.add_goal(t)

        def do_getactivegoalof(self, b, sp):
            return self.tok[self.nm(sp)] if self.nm(sp) in PETS else None

        def do_vmsprite330c(self, b):
            return b.f330C
    return PyWorld()


EXTRA = None                                             # tools/emu_states.py's world
DOORS = None                                             # the pet door states' world (tools/emu_petdoor.py)
TABLES = {}                                              # b.cat_ua, dog_ua, pet_sound, breed_ua (tools/emu_methods.py)
BALLSTATE = {'heading': '32DC', 'rot': '31F8', 'tilt': '31FC', 'roll': '3200', 'head': ['320C', '3210', '3214']}
VM = {'swing': '3364', 'look_mode': '3240', 'f3230': '3230', 'head_track_mode': '3044', 'dialog': '1D8', 'cue_main': '3068', 'start_pose': '302C', 'head_track_acuteness': '303C', 'f214': '214'}
ATTR = {'3C': 'f3C', 'stepticks14': 'step_ticks14', 'stepticks': 'step_ticks'}


def plans():
    """{plan: (function, VA from its docstring)}"""
    import importlib
    import inspect
    import glob
    import sceneanim  # noqa: F401  (first: the toy modules import each other in a circle)
    out = {}
    for path in sorted(glob.glob(os.path.join(ROOT, 'tools', '*.py'))):
        with open(path, encoding='utf-8') as fh:
            if not re.search(r'^PLANS = ', fh.read(), re.M):
                continue
        for p, fn in importlib.import_module(os.path.basename(path)[:-3]).PLANS.items():
            m = re.search(r'Execute\s+0x(00[0-9A-F]{6})', inspect.getdoc(fn) or '')
            if m:
                out.setdefault(p, (fn, int(m.group(1), 16)))
    return out


def goals():
    from emu_behave import _all_goal_executes
    return _all_goal_executes()


def states():
    """{state: (function, VA from its docstring)}"""
    import inspect
    import sceneanim  # noqa: F401
    import petbrain as PB
    out = {}
    for s, fn in PB.STATES.items():
        if s in (0xD, 0xE, 0xF, 0x10):                   # the pet door's own: they pick a door from GetAlpoList's DoorList
            continue
        m = re.search(r'Execute\s+0x(00[0-9A-F]{6})', inspect.getdoc(fn) or '')
        if m:
            out[s] = (fn, int(m.group(1), 16))
    return out


def ends():
    with open(os.path.join(ROOT, 'funcs.csv'), newline='') as fh:
        return {int(r['addr'], 16): int(r['end'], 16) for r in csv.DictReader(fh)}


STEADY = ('getadjvalue', 'getspeed', 'getrooted', 'getisnewborn', 'getisinfant', 'getpetdoor')     # the same at every tick
TICKS = 0                                                # > 0: a state's cases are whole states (tools/emu_states.py)


def cases(plan, body, n):
    """n seeds for every step field, plan status 1 (0 = the plan's start, one in four, and always half at step 0)."""
    out = []
    if plan >= STATE and TICKS:
        return [{'plan': plan, 'goal': 0, 'step': 0, 'status': 1, 'seed': 1 + k, 'ticks': TICKS} for k in range(n)]
    if plan >= STATE:                                    # a state's: enter, tick, exit (as step 0, 1, 2)
        return [{'plan': plan, 'goal': 0, 'step': s, 'status': 1, 'seed': 1 + k + 4 * n * s} for s in range(3)
                for k in range(n * (1, 4, 1)[s])]
    if plan >= GOAL:                                     # a goal's body: every status, 0 eight times as often
        for st in range(6):
            for k in range(n if st else 8 * n):
                out.append({'plan': plan, 'goal': 1, 'step': st, 'status': st, 'mode': k % 6, 'seed': 1 + k + 8 * n * st})
        return out
    for step in range(body.steps):
        for k in range(n):
            seed = 1 + k + n * step
            out.append({'plan': plan, 'goal': 0, 'step': step, 'status': int(k % (2 if step == 0 else 8) != 0), 'seed': seed})
    return out


def diff(a, b):
    """The first thing two results differ in, as text."""
    for i, (x, y) in enumerate(zip(a[0], b[0])):
        if x != y:
            if x[0] == y[0] == 'tick':
                return 'tick %d: ' % x[1] + ', '.join('%s emu %r port %r' % (k, x[2].get(k, 'unchanged'), y[2].get(k, 'unchanged'))
                                                      for k in sorted(set(x[2]) | set(y[2])) if x[2].get(k, '-') != y[2].get(k, '-'))
            return 'call %d: emu %r port %r' % (i, x, y)
    if len(a[0]) != len(b[0]):
        i = min(len(a[0]), len(b[0]))
        return 'call %d: emu %r port %r' % (i, a[0][i:i + 1], b[0][i:i + 1])
    for k in sorted(set(a[1]) | set(b[1])):
        if a[1].get(k, '-') != b[1].get(k, '-'):
            return '%s: emu %r port %r' % (k, a[1].get(k, 'unchanged'), b[1].get(k, 'unchanged'))
    return 'rand: emu %d port %d' % (a[2], b[2]) if a[2] != b[2] else ''


def _walks(r):
    """A result whose LocomoteToSprite1(NULL) and (g_EmptySprite) are the same."""
    return [[[*y[:2], 'none', *y[3:]] if y[0] == 'locomotetosprite1' and y[2] == 'null' else y for y in r[0]], *r[1:]]


CRASHES = {}                                             # {eip of an access through NULL: its id in docs/reverse-engineering/orig_bugs.md}


def run_plan(w, py, p, n, full, run_js):
    """One plan's cases on the three sides -> (plan, checks, mismatches, counts, the report's lines)."""
    from collections import Counter
    e = w.e
    fn, va = _W['states'][p - STATE] if p >= STATE else _W['goals'][p - GOAL] if p >= GOAL else _W['plans'][p]
    end = _W['ends'][va]
    body = Body(e, va, end)
    w.spec['getpetdoor'][2] = int(p < STATE)             # where the states' ports ask for the door is their own affair
    if p >= STATE or p in TOY_SP1:
        body.fields(e)
    cover = set()

    def hit(uc, a, size, _):
        while size > 0 and a in body.ins:
            cover.add(a)
            size -= body.ins[a]
            a += body.ins[a]
    hk = e.uc.hook_add(w.block, hit, begin=va, end=end - 1)
    cs = cases(p, body, n)
    want, left, miss, bad, crashed, fails = [], Counter(), Counter(), [], Counter(), Counter()
    for c in cs:
        try:
            want.append(w.run(va, c, body.consts))
        except (Left, EmuError):
            try:                                         # with c['stop'] now, or: a NULL some code follows: with g_EmptySprite
                c['null'] = 0
                want.append(w.run(va, c, body.consts, 0))
            except (Left, EmuError) as ex:
                want.append(None)
                at = re.search(r'eip=0x([0-9A-F]{8})', str(ex))
                ob = CRASHES.get(int(at.group(1), 16)) if at else None
                if ob:                                   # the game's own crash: compared up to there
                    want[-1] = [list(w.log), ob]
                    crashed[ob] += 1
                    continue
                try:                                     # a slot this world's g_EmptySprite has not: with NULL
                    c['null'] = 1
                    want[-1] = w.run(va, c, body.consts, 1)
                    continue
                except (Left, EmuError):
                    pass
                left['emu ' + re.sub(r'access at 0x0000[0-9A-F]{4}|access at 0xFFFF[0-9A-F]{4}', 'access', str(ex))[:70]] += 1
    e.uc.hook_del(hk)
    js = run_js([{'kind': 'planBody', 'spec': js_spec(w.spec), 'consts': body.consts, 'cases': cs}])[0] if run_js else None
    done = jdone = either = 0
    seen, name = set(), lambda c: 'status %d ' % c['step'] if p >= GOAL else '%d.%d ' % (c['step'] // 4, c['step'] % 4)
    def start_3b90(c):                                   # the pet's +0x3B90 before the body
        was = []
        py.run(lambda b, *a: was.append(getattr(b, 'f3B90', None)), c, body.consts)
        return was[0]

    for i, (c, x) in enumerate(zip(cs, want)):
        if x is None:
            continue
        at = name(c)
        res = []
        try:
            res.append(('', py.run(fn, c, body.consts)))
            done += 1
            seen.add(at)
        except Exception as ex:                          # noqa: BLE001
            if len(x) == 2 and 'NoneType' in str(ex):    # the port fails there too (its calls before it: not compared)
                done += 1
                fails['py'] += 1
            else:
                left['py %s %s' % (type(ex).__name__, str(ex)[:60])] += 1
        if js is not None and isinstance(js[i], str) and len(x) == 2 and 'of null' in js[i]:
            jdone += 1
            fails['js'] += 1
        elif js is not None and isinstance(js[i], str):
            left['js ' + js[i][:60]] += 1
        elif js is not None:
            res.append(('JS ', js[i]))
            jdone += 1
        said = ''
        for who, got in res:
            if len(x) == 2:                              # a crash: the calls before it
                d = diff([x[0], {}, 0], [got[0][:len(x[0])], {}, 0])
                if d:
                    bad.append('%splan 0x%X seed %d: before the crash: %s' % (who, p, c['seed'], d))
                    miss[who + 'before the crash ' + d[:200]] += 1
                continue
            d = diff(x, got)
            if d and x[1].get('me.3B90', 0) > 0 and 'me.3B90' not in got[1] and start_3b90(c) == -1:
                got = [got[0], {**got[1], 'me.3B90': -1}, got[2]]    # it was -1 before, so its -1 is no change
            if d and x[1].get('me.3B90', 3) > 0 and got[1].get('me.3B90') == -1 and diff([x[0], {**x[1], 'me.3B90': -1}, x[2]], got) == '':
                d, either = '', either + 1               # the clip mode for a g_EmptySprite, as for NULL
            if d and diff(_walks(x), _walks(got)):       # the port has one value for NULL and g_EmptySprite, but for the walk's
                for null in (0, 1):
                    try:
                        if not diff(_walks(w.run(va, c, body.consts, null)), _walks(got)):
                            d, either = '', either + 1
                            break
                    except (Left, EmuError):
                        pass
            if d:
                bad.append('%splan 0x%X step %sstatus %d seed %d: %s' % (who, p, at, c['status'], c['seed'], d))
                if who and d == said:                    # as the Python port
                    continue
                said = d
                miss[who + at + (d if full else re.sub(r"(?<![\w.])-?\d+\b", '#', d))] += 1
    whole = [sum(x[0] == 'tick' for x in w_[0]) for c, w_ in zip(cs, want) if w_ and 'ticks' in c]
    ended = sum('stop' not in c and n_ < c['ticks'] + 2 for c, n_ in zip((c for c, w_ in zip(cs, want) if w_ and 'ticks' in c), whole))
    lines = ['%02X %-34s %5d/%5d js %5d code %4d/%4d  null %d miss %d' % (p % GOAL, fn.__name__, done, len(cs), jdone, len(cover), len(body.ins), either,
        len(bad))]
    if whole:
        lines.append('     %d ticks, %d to their own end; cut short: %s' % (sum(whole), ended, dict(Counter(re.sub(r'0x[0-9A-F]{8}', '..', c['why'], 1)[:80] for c in cs if 'why' in c))))
    lines += ['     the original crashes in %d (%s): compared up to there; the port fails at the same place in %s' % (v, k, dict(fails) or 'none') for k, v in crashed.items()]
    lines += ['     left %5d %s' % (v, k) for k, v in left.most_common(40 if full else 6)]
    none = sorted({c['step'] for c in cs if name(c) not in seen})
    if none:
        lines.append('     no case compared at: ' + ''.join(dict.fromkeys(name({'step': s}) for s in none)))
    lines += ['     MISS %5d %s' % (v, k) for k, v in miss.most_common(40 if full else 6)]
    if full:
        lines.append('     not reached: %s' % _ranges(body.ins, cover))
    return p, done + jdone, bad, {'cases': len(cs), 'py': done, 'js': jdone, 'ticks': sum(whole), 'ended': ended, 'ins': len(body.ins), 'hit': len(cover), 'null or empty': either}, lines


def js_spec(spec):
    return {k: globals()[k] for k in ('END', 'STATE_NEAR', 'STATE_PET', 'STATE', 'OWN_PORT', 'SPR', 'GOAL', 'GOALF', 'NOW', 'TIME', 'ATTITUDE', 'DOOR', 'PCT', 'PETS', 'TOYS', 'ALIAS', 'DEFAULTS', 'HOLDERS', 'EVENTS', 'HAND', 'LOG_ONLY', 'DOM', 'FDOM', 'FBYTE', 'FPTR', 'PTDW', 'PTB',
                                      'SHL', 'SCREENS', 'PET1', 'PET2', 'TOKEN_SP', 'NO_CURSOR', 'ASLEEP', 'FIELDS', 'XS', 'YS', 'TABLES', 'DOORS', 'STEADY', 'VM', 'EXTRA', 'TOY_SP1', 'ONLY_TOY')} | {'slots': spec}


_W = {}                                                  # a worker process's world, made once


def _worker(job):
    ps, n, full, js = job
    import emu_tests
    if not _W:
        w = World()
        _W.update(plans=plans(), goals=goals(), states=states(), ends=ends(), w=w, py=python_side(w.spec))
    return [run_plan(_W['w'], _W['py'], p, n, full, emu_tests.run_js if js else None) for p in ps]


def test_statebody(args, Result, run_js):
    return test_planbody(args, Result, run_js, STATE)


def test_goalbody(args, Result, run_js):
    return test_planbody(args, Result, run_js, GOAL)


def test_planbody(args, Result, run_js, base=0):
    from collections import Counter
    from concurrent.futures import ProcessPoolExecutor
    r = Result({0: 'Plan', GOAL: 'Goal', STATE: 'State'}[base] + '::Execute bodies')
    only = os.environ.get({0: 'PLAN', GOAL: 'GOAL', STATE: 'STATE'}[base])    # PLAN=3F,41 (GOAL=..): these alone, every reason and difference printed
    todo = [int(x, 16) for x in only.split(',')] if only else sorted({0: plans, GOAL: goals, STATE: states}[base]())
    n = args.n if only else max(24, args.n // 20)
    k = min(4, len(todo))
    todo = [p + base for p in todo]
    jobs = [([p], n, bool(only), args.js) for p in todo]
    if k == 1:
        res = _worker(jobs[0])
    else:
        with ProcessPoolExecutor(k) as ex:
            res = [x for l in ex.map(_worker, jobs) for x in l]
    total = Counter()
    for p, checks, bad, count, lines in sorted(res, key=lambda x: x[0]):
        r.n += checks
        r.bad += bad
        total.update(count)
        print('\n'.join(lines))
    r.notes.append(str(dict(total)))
    return r


def _ranges(ins, cover):
    out, run = [], None
    for a in sorted(ins):
        if a in cover:
            run = None
        elif run and a == run[1]:
            run[1] = a + ins[a]
        else:
            run = [a, a + ins[a]]
            out.append(run)
    return ' '.join('%06X-%06X' % tuple(q) for q in out)


TESTS = {'planbody': test_planbody, 'goalbody': test_goalbody, 'statebody': test_statebody}


def main(argv):
    """python tools/emu_plans.py [--n N] : the test alone (PLAN=3F,41 for some of the plans, in full)."""
    import argparse
    import emu_tests as ET
    ap = argparse.ArgumentParser()
    ap.add_argument('--n', type=int, default=1000)
    ap.add_argument('--no-js', dest='js', action='store_false')
    ap.add_argument('--goal', action='store_true')
    ap.add_argument('--state', action='store_true')
    return 0 if (test_goalbody if '--goal' in argv else test_statebody if '--state' in argv else test_planbody)(ap.parse_args(argv), ET.Result, ET.run_js).report() else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
