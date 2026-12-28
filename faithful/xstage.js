// XStage (g_Stage 0x00640E30): the original's dirty-rect compositor.
import { drawCall, fillRect } from './textdraw.js';
import { drawSprite, drawClip, drawCurve, drawThread, spriteItems, W, H } from './scene.js';
import { XRegion } from './xregion.js';

const ZERO = [0, 0, 0, 0];
const nonzero = (r) => !!(r[0] || r[1] || r[2] || r[3]);
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

// The XSprite ctor 0x00468080's stage fields: +0x150 = 0, the regions +0x160 / +0x194
export function spriteXs(p) {
  if (!p.xs) p.xs = { old: [...ZERO], newreg: new XRegion(), oldreg: new XRegion(), sig: null };
  return p.xs;
}

// AlpoSprite::SetDirty(rect, b) 0x00520890 (vslot 0x48; a hosted sprite forwards it to its host: not
// modelled) = XSprite::SetDirty(rect, b) 0x0045D330: b -> +0x137 = 1; the rect into the new region +0x160
export function setDirtyRect(p, rect, b = true) {
  if (b) p.xsDirty = true;
  spriteXs(p).newreg.realAppend([...rect]);
}

// XSprite::SetDirty(bool) 0x0045D300 (vslot 0x4C): b -> +0x137 = 1; +0x13C = 1 either way
export function setDirty(p, b = true) {
  if (b) p.xsDirty = true;
  p.xsWhole = true;
}

// What the sprite's Draw shows besides its rect, for the case stand-in (the door / pets inside
// dirty their host) and the undirtied-change log. A toy Draw override's items are not compared
// here (their strips can be made per draw).
const stripIds = new WeakMap();
let nextStripId = 1;
function stripId(s) {
  if (!s) return 0;
  if (!stripIds.has(s)) stripIds.set(s, nextStripId++);
  return stripIds.get(s);
}
export function appearance(p) {
  if (p.petDraw) return null;
  if (p.caseDraw) {
    const out = [];
    for (const op of p.caseDraw()) {
      if (op[0] === 'frame') out.push(['frame', stripId(op[1]), op[2], op[3][0], op[3][1]]);
      else if (op[0] === 'clipframe') out.push(['clipframe', stripId(op[1]), op[2], ...op[3]]);
      else if (op[0] === 'pet') out.push(['pet', op[1].id, ...op[1].rect, op[1].frame, op[1].pet ? op[1].pet.vm.nbs.frame : null]);
      else if (op[0] === 'text') out.push(['text', op[1].text, ...op[1].rect]);
      else if (op[0] === 'fill') out.push(['fill', ...op[1], op[2]]);
    }
    return JSON.stringify(out);
  }
  if (p.toyDraw) return null;
  return `${stripId(p.strip)}:${p.frame}`;
}

// The ScriptSprite VM of a sprite drawn from ballz (a pet, a mouse, a ToySprite3D), else null
const scriptVm = (p) => p.pet?.vm ?? p.ballz?.vm ?? p.mouseObj?.vm ?? null;

// XSprite::SetClean 0x00468460 (vslot 0x50): flags cleared, +0x150 = rect, new region -> old.  A ScriptSprite's
// (0x00459260) then calls AdvanceToNextBallState(true)
export function setClean(p) {
  const xs = spriteXs(p);
  p.xsDirty = p.xsWhole = false;
  xs.old = [...p.rect];
  xs.oldreg.copyFrom(xs.newreg);
  xs.newreg.clear();
  xs.sig = appearance(p);
  scriptVm(p)?.advanceToNextBallState(true);
}

// XStage::Draw's clip 0x0046ACA8..0x0046AD1C: the half-open overlap, else (0, 0, 0, 0)
function intersect(b, R) {
  if (b[0] < R[2] && b[1] < R[3] && b[2] > R[0] && b[3] > R[1]) {
    return [Math.max(b[0], R[0]), Math.max(b[1], R[1]), Math.min(b[2], R[2]), Math.min(b[3], R[3])];
  }
  return [...ZERO];
}

// XDrawPort::XCopyBits 0x004132E0 (same rect in both, opaque), clipped to the ports
function copyRect(src, dst, r) {
  const l = Math.max(r[0], 0), t = Math.max(r[1], 0), rr = Math.min(r[2], W), b = Math.min(r[3], H);
  if (l >= rr) return;
  for (let y = t; y < b; y++) dst.set(src.subarray(y * W + l, y * W + rr), y * W + l);
}

export const FILL = 0xF4;                      // +0xB0

// XDrawPort::XFillRect, clipped to the port
function fillStageRect(dst, r, c) {
  const l = Math.max(r[0], 0), t = Math.max(r[1], 0), rr = Math.min(r[2], W), b = Math.min(r[3], H);
  if (l < rr) for (let y = t; y < b; y++) dst.fill(c, y * W + l, y * W + rr);
}

export class XStage {
  constructor(tile, playpen) {
    this.tile = tile;                          // +4 (null: XStage::KillTilePort)
    this.fB4 = false;
    this.mode = 2;                             // g_ShlGlobals+0x274
    this.save = new Uint8Array(W * H);         // +8
    this.port = new Uint8Array(W * H);         // +0xC
    this.screen = new Uint8Array(W * H);       // XDrawPort::theirScreenDrawPort
    this.r14 = new XRegion();
    this.r48 = new XRegion();
    this.r7C = new XRegion();
    this.f10 = true;                           // ctor 0x00468F50 / LoadTilePort 0x004693D0
    this.f11 = true;                           // ctor
    this.playpen = [...playpen];               // g_ShlGlobals+0x2AC
    this.last = [];
    this.fixed = [];
    this.undirtied = [];
    this.tick = 0;
  }

  // -- the areas inside the exe (exeareas.js)
  // The window has another size (CShlGlobals::SetShlRect 0x00453CE0, theirScreenDrawPort's): all of it is drawn again
  resize(playpen) {
    this.playpen = [...playpen];
    for (const k of ['save', 'port', 'screen']) this[k] = new Uint8Array(W * H);
    this.f10 = this.f11 = true;
  }

  // XStage::FillStage 0x004693A0: the whole screen again; mode 3: the screen as it is (picture) into the save port
  fillStage(mode, picture = null) {
    this.f11 = true;
    if (mode === 3) this.save.set(picture);
  }

  // XStage::KillTilePort 0x00469560
  killTilePort() {
    this.tile = null;
    this.last = [];
    this.fixed = [];
  }

  // XStage::FillSavePort 0x00469760.  Mode 3 (the Desktop) has no tile: what a stacked sprite has drawn into the
  // save port is never taken out again [ORIG-BUG OB-460]
  fillSavePort(rc) {
    if (this.tile !== null && !this.fB4) copyRect(this.tile, this.save, rc);   // XStage::CopyTilePort 0x00469580
    else if (this.mode !== 3) fillStageRect(this.save, rc, FILL);
  }

  // XStage::CopySavePort 0x00469710
  copySavePort(rc) {
    if (this.fB4) fillStageRect(this.port, rc, FILL);   // [ORIG-BUG OB-461]
    else copyRect(this.save, this.port, rc);
  }

  // XSprite::FixStage 0x00468570, from Area::RemAlpoExtraCode 0x005286B0
  fixStage(p) {
    const xs = spriteXs(p), reg = p.stacked ? this.r14 : this.r48;
    reg.realAppend(xs.old);
    for (const rc of xs.oldreg.rectList()) reg.realAppend(rc);
    xs.old = [...ZERO];
    xs.oldreg.clear();
    xs.newreg.clear();
    this.fixed.push(p);
  }

  // XStage::Draw 0x0046ABA0
  draw(p, port, region, st) {
    const xs = spriteXs(p), r = p.rect, nb = xs.newreg.bound;
    let b = nonzero(r) ? [...r] : [...ZERO];
    if (nonzero(nb)) {
      b = nonzero(b) ? [Math.min(b[0], nb[0]), Math.min(b[1], nb[1]), Math.max(b[2], nb[2]), Math.max(b[3], nb[3])] : [...nb];
    }
    if (p.xsWhole) {
      this.drawClipped(port, p, b, st);
      setClean(p);
      return;
    }
    for (const R of region.rectList()) {
      const c = intersect(b, R);
      if (nonzero(c)) {
        if (p.xsAlways || same(c, b)) { this.drawClipped(port, p, b, st); break; }
        this.drawClipped(port, p, c, st);
      }
    }
    setClean(p);
  }

  // The sprite's Draw (vslot 0x74) with a clip rect: drawSprite into a copy, the clip copied back.
  // A pet's Draw (PetSprite::Draw 0x0054EEB0 -> ScriptSprite::Draw 0x0045C730) ignores the clip: it
  // draws at its rect, unclipped (XBallz::DisplayBallzFrame 0x0042E810).
  drawClipped(port, p, clip, st) {
    // the Gypsy Circus wagon shelves' Draw 0x10002050 draws each hosted toy with
    // ToySprite::DrawAwayFrameTo 0x00568080: clip = its own draw rect
    if (p.petDraw || p.shelf) { drawSprite({ W, H, img: port }, p, st); return; }
    if (p.caseDraw) {
      // Sprite_Case::Draw 0x0055F200 / Sprite_Adpt::Draw 0x0055A550 (`ownDirty`): only the first frame, their own
      // (AlpoSprite::Draw, 0x0055F265 / 0x0055A582), through the clip; the buttons, icons and shelf toys in their own
      // rects, the door (DrawStacked, 0x0055F57F / 0x0055A7E3) in its; the pets inside through their own Draw (no
      // clip): so a pet drawn again for another clip never comes to lie over the door
      for (const [i, op] of p.caseDraw().entries()) {
        if (op[0] === 'frame' && i && p.ownDirty) op[1].draw({ W, H, img: port }, op[2], op[3][0], op[3][1]);
        else if (op[0] === 'frame') {
          const tmp = { W, H, img: port.slice() };
          op[1].draw(tmp, op[2], op[3][0], op[3][1]);
          copyRect(tmp.img, port, clip);
        } else if (op[0] === 'clipframe') {
          // Sprite_TClo / CClo::Draw 0x005669E0: drawn when `where` overlaps Draw's clip, clipped by its own rect
          const w = op[3];
          if (w[0] < clip[2] && w[1] < clip[3] && clip[0] < w[2] && clip[1] < w[3]) drawClip({ W, H, img: port }, op[1], op[2], w[0], w[1], op[4]);
        } else if (op[0] === 'pet') drawSprite({ W, H, img: port }, op[1], st);
        else if (op[0] === 'text') drawCall({ W, H, img: port }, op[1]);   // XDrawText knows no clip but its rect
        else if (op[0] === 'fill') fillRect({ W, H, img: port }, op[1], op[2]);   // XFillRect (BannerSprite::Draw ignores the clip)
      }
      return;
    }
    for (const [strip, fi, x, y, own] of spriteItems(p, st)) {
      if (strip === 'pet') drawSprite({ W, H, img: port }, fi, st);   // the Wicker Basket's pet: its own Draw (no clip)
      else if (strip === 'curve') drawCurve({ W, H, img: port }, fi, x, y);   // XDrawCurveHack 0x0043E2F0: no clip
      else if (strip === 'thread') drawThread({ W, H, img: port }, fi, clip);   // the Yarn Ball's: Draw's clip only gates it
      else if (strip === 'text') drawCall({ W, H, img: port }, fi);   // XDrawText 0x00414CF0: no clip but its rect
      else if (own) strip.draw({ W, H, img: port }, fi, x, y);   // DrawFilmstripImage(.., where, clip = where)
      else {                                                 // DrawFilmstripImage(.., rect, Draw's clip)
        const tmp = { W, H, img: port.slice() };
        strip.draw(tmp, fi, x, y);
        copyRect(tmp.img, port, clip);
      }
    }
  }

  // XStage::DrawSprites 0x00469830 on the area's list (after FixZOrder)
  drawSprites(order, st, tick = 0) {
    this.tick = tick;
    for (const p of this.last) if (!order.includes(p) && !this.fixed.includes(p)) this.fixStage(p);
    this.fixed = [];
    this.last = [...order];
    for (const p of order) {                                    // 0x0046985D
      const xs = spriteXs(p), r = p.rect, sig = appearance(p);
      const moved = !same(r, xs.old);
      if (moved && !(p.xsDirty && p.xsWhole)) setDirty(p); // +0x13C too when only SetDirty(rect / region) set +0x137
      if (p.caseDraw) {
        if (p.ownDirty) {        // the case, the adoption board: every SetDirty is made where the original's is, but for a
          const own = p.ownDirty();                      // shelf slot filled or emptied (Host::AddAlpo / RemAlpo)
          if (own !== (xs.own ?? own)) setDirty(p);
          xs.own = own;
        } else if (sig !== xs.sig && !p.xsWhole) setDirty(p);   // PORT: the other `caseDraw` sprites, as a whole
      } else if (p.toyDraw) {
        // a pet a toy hosts (the Wicker Basket): its SetDirty forwarded the same way
        for (const q of p.vars?.hosted ?? []) if (q !== null && q.pet && nonzero(q.rect)) setDirtyRect(p, q.rect);
      }
      if (!p.xsDirty && sig !== null && xs.sig !== null && sig !== xs.sig) this.undirtied.push([tick, p.id]);
      if (moved) xs.oldreg.realAppend(xs.old);
      if (p.xsAlways || p.xsWhole) xs.newreg.realAppend(r);
    }
    const fullSave = this.f10;
    if (this.f10) {                                             // 0x004698E2
      this.f11 = true;
      this.f10 = false;
      for (const reg of [this.r14, this.r7C]) { reg.clear(); reg.realAppend([0, 0, W, H]); }
    } else {
      this.r7C.clear();
      for (const p of order) {                                  // 0x0046998A
        if (!(p.xsDirty && p.stacked)) continue;
        for (const reg of [p.xs.oldreg, p.xs.newreg]) for (const rc of reg.rectList()) this.r14.realAppend(rc);
        if (p.xsErase !== false) {
          for (const reg of [p.xs.oldreg, p.xs.newreg]) for (const rc of reg.rectList()) this.r7C.realAppend(rc);
        }
      }
    }
    if (this.r14.count) {                                       // 0x00469AAA
      for (const rc of this.r7C.rectList()) this.fillSavePort(rc);
      for (const p of order) if (p.stacked) this.draw(p, this.save, this.r14, st);
    }
    if (this.f11) {                                             // 0x00469BAA
      this.f11 = false;
      for (const reg of [this.r48, this.r7C]) { reg.clear(); reg.realAppend(this.playpen); }
    } else {
      for (const rc of this.r14.rectList()) this.r48.realAppend(rc);   // 0x00469C1E
      this.r7C.clear();
      for (const rc of this.r48.rectList()) this.r7C.realAppend(rc);
      for (const p of order) {                                  // 0x00469CAB
        if (!p.xsDirty) continue;
        for (const reg of [p.xs.oldreg, p.xs.newreg]) for (const rc of reg.rectList()) this.r48.realAppend(rc);
        if (p.xsErase !== false) {
          for (const reg of [p.xs.oldreg, p.xs.newreg]) for (const rc of reg.rectList()) this.r7C.realAppend(rc);
        }
      }
    }
    if (this.r48.count) {                                       // 0x00469DCF
      for (const rc of this.r7C.rectList()) this.copySavePort(rc);
      for (const p of order) if (!p.stacked) this.draw(p, this.port, this.r48, st);
      for (const rc of this.r48.rectList()) copyRect(this.port, this.screen, rc); // XCopyBits -> screen
    }
    this.r14.clear();                                           // 0x00469F36
    this.r48.clear();
    return fullSave;
  }
}
