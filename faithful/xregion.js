// XRegion (a list of rectangles) and the current area's 31 EAreaAdj regions.
//
// XRegion::RealAppend 0x00455C00 normalises the rect, drops it when an existing rect contains it,
// removes the existing rects it contains, and merges it with an existing rect (bounding box, then
// RealAppend again) when that wastes little area. Area::GetAdjRegion(n) 0x00526EB0 (vslot 0x48)
// hands the brain the stored rects, so the regions are built from each Area DLL's SetAdjRegion
// (vslot 0x4C) appends (scene JSON `adjRegion`, in call order).
//
// XRegion (0x34 bytes; ctor loop 0x0052A710): +0 rects, +4 count, +8 capacity 50, +0xC areas,
// +0x10 count, +0x14 capacity 50, +0x18 merge threshold 2000, +0x1C bounding rect (`bound`, the
// union of every stored rect, 0x00455FD0), +0x2C owner NULL, +0x30 -1. The stage's and the
// sprites' dirty regions (xstage.js) are XRegions too.

export const AREA_ADJ_N = 31;     // [area+0x65C]: 31 XRegions
const REGION_CAP = 50;            // 0x0052A710: +8 / +0x14
const REGION_MERGE = 2000;        // 0x0052A710: +0x18
const AREA_MERGE = 0;             // the Area ctor assigns an XRegion with +0x18 = 0 (0x00526D8E, 0x00526DB1) over each of its 31
// PORT: g_ShlGlobals+0x288..+0x294 (the shell rect) is the world here; only its area is read (the
// starting best cost), and the shipped scenes' regions are the same at 640x480 / 800x600 / 1024x768
export const SHL_RECT = [0, 0, 1024, 768];

const grow = (cap, need) => Math.max(need, Math.max(1, cap * 2));   // 0x004565C0

// The arrays keep their capacity: a removal memmoves the tail down and leaves the last slot stale.
export class XRegion {
  constructor(shlRect = SHL_RECT, merge = REGION_MERGE) {
    this.rects = new Array(REGION_CAP).fill(null);
    this.count = 0;
    this.areas = new Array(REGION_CAP).fill(null);
    this.acount = 0;
    this.merge = merge;
    const [l, t, r, b] = shlRect;
    this.shlArea = (b - t) * (r - l);
    this.bound = [0, 0, 0, 0];      // +0x1C
  }

  // 0x00455FD0 on +0x1C: a non-zero rect is unioned into a non-zero bound, else it becomes the bound
  boundAdd(rc) {
    if (!rc[0] && !rc[1] && !rc[2] && !rc[3]) return;
    const b = this.bound;
    if (!b[0] && !b[1] && !b[2] && !b[3]) this.bound = [...rc];
    else this.bound = [Math.min(rc[0], b[0]), Math.min(rc[1], b[1]), Math.max(rc[2], b[2]), Math.max(rc[3], b[3])];
  }

  // 0x0046AE10 (count +4 = 0), 0x0045CA60 (area count = 0), XTRect_SetEmpty 0x004260E0 on the bound
  clear() { this.count = 0; this.acount = 0; this.bound = [0, 0, 0, 0]; }

  // XSprite::SetClean 0x00468460's copy of the new region (+0x160) into the old (+0x194)
  copyFrom(o) {
    this.rects = [...o.rects]; this.count = o.count;
    this.areas = [...o.areas]; this.acount = o.acount;
    this.merge = o.merge; this.bound = [...o.bound];
  }

  // GetAdjRegion's view: count +4, rect i at +0 + i * 16
  rectList() { return this.rects.slice(0, this.count).map((r) => [...r]); }

  pushRect(rc) {                  // 0x00456140 / JustAppend's push
    if (this.count + 1 > this.rects.length) {
      const cap = grow(this.rects.length, this.count + 1);
      this.rects = this.rects.slice(0, this.count).concat(new Array(cap - this.count).fill(null));
    }
    this.rects[this.count++] = [...rc];
  }

  pushArea(a) {                   // 0x00456210 / JustAppend's push
    if (this.acount + 1 > this.areas.length) {
      const cap = grow(this.areas.length, this.acount + 1);
      this.areas = this.areas.slice(0, this.acount).concat(new Array(cap - this.acount).fill(null));
    }
    this.areas[this.acount++] = a;
  }

  // XRegion::JustAppend 0x00456460
  justAppend(rc) {
    this.pushRect(rc);
    const [l, t, r, b] = rc;
    this.pushArea((r - l) * (b - t));
    this.boundAdd(rc);
  }

  // RealAppend's removal of rect i (0x00455DBF): memmove the tail down one, the last slot stays
  remove(i) {
    this.count--;
    for (let k = i; k < this.count; k++) this.rects[k] = this.rects[k + 1];
    this.acount--;
    for (let k = i; k < this.acount; k++) this.areas[k] = this.areas[k + 1];
  }

  // XRegion::RealAppend 0x00455C00
  realAppend(rect) {
    let [l, t, r, b] = rect;
    if (l > r) [l, r] = [r, l];
    if (t > b) [t, b] = [b, t];
    if (l >= r || t >= b) return;
    const area = (b - t) * (r - l);
    if (this.count === 0) {
      this.pushRect([l, t, r, b]);
      this.pushArea(area);
      this.boundAdd([l, t, r, b]);                  // 0x00455CAA
      return;
    }
    let best = -1, best2 = -1, cost1 = this.shlArea, cost2 = this.shlArea;
    for (let i = 0; i < this.count; i++) {
      const [el, et, er, eb] = this.rects[i];
      if (el <= l && l <= er && et <= t && t <= eb && el <= r && r <= er && et <= b && b <= eb) {
        return;                                     // already covered
      }
      if (l <= el && el <= r && t <= et && et <= b && l <= er && er <= r && t <= eb && eb <= b) {
        this.remove(i);                             // covered by the new rect
        i--;
        continue;
      }
      const ul = Math.min(l, el), ut = Math.min(t, et), ur = Math.max(r, er), ub = Math.max(b, eb);
      let il = 0, it = 0, ir = 0, ib = 0;           // 0x004560B0: the intersection, or 0
      if (l < er && t < eb && el < r && et < b) {
        il = Math.max(el, l); it = Math.max(t, et); ir = Math.min(r, er); ib = Math.min(b, eb);
      }
      const cost = (ib - it) * (ir - il) + (ub - ut) * (ur - ul) - this.areas[i] - area;
      if (cost < cost1) { cost1 = cost; best = i; }
      if (cost < cost2 && (il || ir || it || ib)) { cost2 = cost; best2 = i; }
    }
    if (best !== -1 && (cost1 < this.merge || best === best2 || best2 !== -1
                        || this.count >= this.rects.length)) {
      // 0x00456060: the union with rect `best` (an index from before any later removal)
      const [el, et, er, eb] = this.rects[best];
      this.realAppend([Math.min(l, el), Math.min(t, et), Math.max(r, er), Math.max(b, eb)]);
      return;
    }
    this.justAppend([l, t, r, b]);
  }
}

// The area's EAreaAdj regions after its SetAdjRegion (vslot 0x4C): every scene `adjRegion` entry
// RealAppend'ed to region `list`, in order. -> {n: [[left, top, right, bottom], ...]} (non-empty)
export function areaAdjRegions(sc, shlRect = SHL_RECT) {
  const regs = Array.from({ length: AREA_ADJ_N }, () => new XRegion(shlRect, AREA_MERGE));
  for (const e of sc.adjRegion || []) regs[e.list].realAppend(e.rect);
  const out = {};
  regs.forEach((reg, n) => { if (reg.count) out[n] = reg.rectList(); });
  return out;
}

// Area::GetAdjRegion(n) 0x00526EB0 as the XRegion itself (rects and the bound +0x1C)
export function areaAdjXRegion(sc, n, shlRect = SHL_RECT) {
  const reg = new XRegion(shlRect, AREA_MERGE);
  for (const e of sc.adjRegion || []) if (e.list === n) reg.realAppend(e.rect);
  return reg;
}
