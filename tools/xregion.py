#!/usr/bin/env python3
"""XRegion (a list of rectangles) and the current area's 31 EAreaAdj regions (faithful/xregion.js).

`XRegion::RealAppend` 0x00455C00 does not just append: it normalises the rect, drops it when an
existing rect contains it, removes the existing rects it contains, and merges it with an existing
rect (bounding box, then RealAppend again) when that wastes little area.  The stored rects are what
`Area::GetAdjRegion(n)` 0x00526EB0 (vslot 0x48) hands the brain, so the area's regions are built
here from the appends each Area DLL's `SetAdjRegion` (vslot 0x4C) makes (extract/scenes/*.json
`adjRegion`, in call order; docs/reverse-engineering/areas.md).

XRegion (0x34 bytes; ctor loop 0x0052A710): +0 rect array, +4 count,
+8 capacity (50), +0xC area array (the normalised rect's (b - t) * (r - l) per rect), +0x10 count,
+0x14 capacity (50), +0x18 merge threshold (2000; 0 in the area's 31), +0x1C bounding rect (`bound`: the union of
every stored rect, 0x00455FD0; XStage::Draw reads a sprite region's), +0x2C owner (NULL: the
count / rects are +4 / +0), +0x30 -1.  The stage's and the sprites' dirty regions (tools/xstage.py)
are XRegions too (the XSprite ctor 0x00468080 builds two the same way).

    python tools/xregion.py [SCENE ...]     the scenes' regions (all scenes by default)
    python tools/xregion.py --json fixtures/xregion/cases.json
        fixture for tests/xregion.test.mjs: every scene's regions and random append sequences
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCENES = os.path.join(os.path.dirname(HERE), 'extract', 'scenes')

AREA_ADJ_N = 31            # Area ctor: the XRegion array at [area+0x65C] (31 x 0x34 = 0x64C bytes)
REGION_CAP = 50            # 0x0052A710: +8 / +0x14 = 0x32
REGION_MERGE = 2000        # 0x0052A710: +0x18 = 0x7D0
AREA_MERGE = 0             # the Area ctor assigns an XRegion with +0x18 = 0 (0x00526D8E, 0x00526DB1) over each of its 31
# PORT: g_ShlGlobals+0x288..+0x294 (the shell rect, XStage::InitStage's ports) is the world here.
# RealAppend only uses its area as the starting "best cost"; every shipped scene's regions come out
# the same with 640x480, 800x600 and 1024x768 (checked under Unicorn, docs/reverse-engineering/notes/goalsolo.md §5).
SHL_RECT = (0, 0, 1024, 768)


def _grow(cap, need):
    """0x004565C0: max(need, max(1, cap * 2))."""
    return max(need, max(1, cap * 2))


class XRegion:
    """The rect and area arrays keep their capacity: a removal memmoves the tail down and leaves
    the last slot as it was (stale), as the original's arrays do."""

    def __init__(self, shl_rect=SHL_RECT, merge=REGION_MERGE):
        self.rects = [None] * REGION_CAP       # +0 / +4 / +8
        self.count = 0
        self.areas = [None] * REGION_CAP       # +0xC / +0x10 / +0x14
        self.acount = 0
        self.merge = merge                     # +0x18
        l, t, r, b = shl_rect
        self.shl_area = (b - t) * (r - l)      # (shl+0x294 - shl+0x28C) * (shl+0x290 - shl+0x288)
        self.bound = (0, 0, 0, 0)              # +0x1C

    def _bound_add(self, rc):
        """0x00455FD0 on +0x1C: a non-zero rect is unioned into a non-zero bound (min / max of
        each side), else it becomes the bound."""
        if rc == (0, 0, 0, 0):
            return
        b = self.bound
        if b == (0, 0, 0, 0):
            self.bound = tuple(rc)
        else:
            self.bound = (min(rc[0], b[0]), min(rc[1], b[1]), max(rc[2], b[2]), max(rc[3], b[3]))

    def clear(self):
        """0x0046AE10 (rect count +4 = 0), 0x0045CA60 (area count +0x10 = 0), XTRect_SetEmpty
        0x004260E0 on the bound +0x1C (XStage::DrawSprites' clears; XSprite::SetClean / FixStage
        store the same zeros)."""
        self.count = 0
        self.acount = 0
        self.bound = (0, 0, 0, 0)

    def copy_from(self, o):
        """XSprite::SetClean 0x00468460's copy of the new region (+0x160) into the old (+0x194):
        rects (0x004687D0 resize + 0x00456410), areas, merge threshold, bound."""
        self.rects = list(o.rects)
        self.count = o.count
        self.areas = list(o.areas)
        self.acount = o.acount
        self.merge = o.merge
        self.bound = o.bound

    def rect_list(self):
        """GetAdjRegion's view: count +4, rect i at +0 + i * 16."""
        return [tuple(self.rects[i]) for i in range(self.count)]

    def _push_rect(self, rc):
        """0x00456140 / JustAppend's rect push (growing like 0x004565C0)."""
        if self.count + 1 > len(self.rects):
            cap = _grow(len(self.rects), self.count + 1)
            self.rects = self.rects[:self.count] + [None] * (cap - self.count)
        self.rects[self.count] = tuple(rc)
        self.count += 1

    def _push_area(self, a):
        """0x00456210 / JustAppend's area push."""
        if self.acount + 1 > len(self.areas):
            cap = _grow(len(self.areas), self.acount + 1)
            self.areas = self.areas[:self.acount] + [None] * (cap - self.acount)
        self.areas[self.acount] = a
        self.acount += 1

    def just_append(self, rc):
        """XRegion::JustAppend 0x00456460: push the rect and its (r - l) * (b - t); the bound."""
        self._push_rect(rc)
        l, t, r, b = rc
        self._push_area((r - l) * (b - t))
        self._bound_add(tuple(rc))

    def _remove(self, i):
        """RealAppend's removal of rect i (0x00455DBF): count--, memmove the rects after it down
        one (the last slot keeps its old value); the same on the area array."""
        self.count -= 1
        if i < self.count:
            self.rects[i:self.count] = self.rects[i + 1:self.count + 1]
        self.acount -= 1
        if i < self.acount:
            self.areas[i:self.acount] = self.areas[i + 1:self.acount + 1]

    def real_append(self, rect):
        """XRegion::RealAppend 0x00455C00."""
        l, t, r, b = rect
        if l > r:
            l, r = r, l
        if t > b:
            t, b = b, t
        if l >= r or t >= b:
            return
        area = (b - t) * (r - l)
        if self.count == 0:
            self._push_rect((l, t, r, b))
            self._push_area(area)
            self._bound_add((l, t, r, b))              # 0x00455CAA
            return
        best = best2 = -1
        cost1 = cost2 = self.shl_area
        i = 0
        while i < self.count:
            el, et, er, eb = self.rects[i]
            if el <= l <= er and et <= t <= eb and el <= r <= er and et <= b <= eb:
                return                              # already covered
            if l <= el <= r and t <= et <= b and l <= er <= r and t <= eb <= b:
                self._remove(i)                     # covered by the new rect
                i -= 1
            else:
                ul, ut, ur, ub = min(l, el), min(t, et), max(r, er), max(b, eb)
                # 0x004560B0: the intersection, or (0, 0, 0, 0)
                if l < er and t < eb and el < r and et < b:
                    il, it, ir, ib = max(el, l), max(t, et), min(r, er), min(b, eb)
                else:
                    il = it = ir = ib = 0
                cost = (ib - it) * (ir - il) + (ub - ut) * (ur - ul) - self.areas[i] - area
                if cost < cost1:
                    cost1, best = cost, i
                if cost < cost2 and (il or ir or it or ib):
                    cost2, best2 = cost, i
            i += 1
        if best != -1 and (cost1 < self.merge or best == best2 or best2 != -1
                           or self.count >= len(self.rects)):
            # 0x00456060: the union with rect `best` (an index from before any later removal)
            el, et, er, eb = self.rects[best]
            self.real_append((min(l, el), min(t, et), max(r, er), max(b, eb)))
            return
        self.just_append((l, t, r, b))


def area_adj_regions(sc, shl_rect=SHL_RECT):
    """The area's EAreaAdj regions after its SetAdjRegion (vslot 0x4C; DownloadArea::RealInitArea
    calls it once): every scene `adjRegion` entry RealAppend'ed to region `list`, in order.
    -> {n: [(left, top, right, bottom), ...]} for the non-empty regions."""
    regs = [XRegion(shl_rect, AREA_MERGE) for _ in range(AREA_ADJ_N)]
    for e in sc.get('adjRegion') or []:
        regs[e['list']].real_append(e['rect'])
    return {n: reg.rect_list() for n, reg in enumerate(regs) if reg.count}


def area_adj_xregion(sc, n, shl_rect=SHL_RECT):
    """Area::GetAdjRegion(n) 0x00526EB0 as the XRegion itself (rects and the bound +0x1C), built
    as area_adj_regions builds them."""
    reg = XRegion(shl_rect, AREA_MERGE)
    for e in sc.get('adjRegion') or []:
        if e['list'] == n:
            reg.real_append(e['rect'])
    return reg


def load_scene(name):
    with open(os.path.join(SCENES, name + '.json'), encoding='utf-8') as f:
        return json.load(f)


def fixture_cases(seed=1, n=200):
    """Random append sequences (flipped and empty rects, heavy overlap) and their rect lists (the
    same generator matched the exe's RealAppend under Unicorn, 800 sequences)."""
    import random
    rng = random.Random(seed)
    out = []
    for _ in range(n):
        reg = XRegion()
        seq = []
        big = rng.random() < 0.5
        for _ in range(rng.randint(1, 60)):
            if big:
                x0, y0, w, h = (rng.randint(0, 1000), rng.randint(0, 740),
                                rng.randint(-20, 300), rng.randint(-20, 300))
            else:
                x0, y0, w, h = (rng.randint(0, 200), rng.randint(0, 200),
                                rng.randint(-5, 60), rng.randint(-5, 60))
            r = [x0, y0, max(0, x0 + w), max(0, y0 + h)]
            if rng.random() < 0.1:
                r = [r[2], r[3], r[0], r[1]]
            seq.append(r)
            reg.real_append(r)
        out.append({'appends': seq, 'rects': [list(x) for x in reg.rect_list()]})
    return out


def write_fixture(path):
    names = sorted(f[:-5] for f in os.listdir(SCENES) if f.endswith('.json'))
    fx = {'scenes': {n: {str(k): [list(r) for r in v]
                         for k, v in area_adj_regions(load_scene(n)).items()} for n in names},
          'random': fixture_cases()}
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(fx, f, separators=(',', ':'))
    print('wrote', path, '(%d scenes, %d random sequences)' % (len(fx['scenes']), len(fx['random'])))


def main(argv):
    if argv[:1] == ['--json']:
        write_fixture(argv[1])
        return 0
    names = argv or sorted(f[:-5] for f in os.listdir(SCENES) if f.endswith('.json'))
    for n in names:
        regs = area_adj_regions(load_scene(n))
        print(n)
        for k, v in sorted(regs.items()):
            print('  %2d: %s' % (k, ' '.join('(%d,%d,%d,%d)' % r for r in v)))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
