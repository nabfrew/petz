// PetSprite::CreateHeadShot 0x0054F0E0 (vslot 0x450): the pet's portrait, PetzInfo+0x1404 (an XDib).
import { Port } from './render.js';
import { ballState } from './pose.js';

export const W = 0x6C, H = 0x50, BABY_W = 0x48, BABY_H = 0x35;
export const BACK = 0xFD, SHOWN_BACK = 0xF3;
const MARGIN = 0x20, DIB_BITS = 0x428, DIB_SLACK = 4000;
const cdiv = (a, b) => Math.trunc(a / b);

// the Linez's [Head Shot] BallState (+0x30DC) at the [Default Scales] -> [st, rstate]
export function headState(L) {
  const hs = L.headShot ?? {}, v = (x) => x ?? 0;
  const lids = (hs.eyelidHeight ?? [0, 0]).map(v), tilt = (hs.eyelidTilt ?? [0, 0]).map(v);
  const look = hs.eyeTarget ?? null;
  const st = ballState({ frame: v(hs.frame), pet_scale: L.defaultScales[0], ball_scale: L.defaultScales[1],
    rot: v(hs.rotation), tilt: v(hs.tilt), roll: v(hs.roll),
    head: [v(hs.headRotation), v(hs.headTilt), v(hs.headCock)], lids: [...lids] });
  return [st, { lid0: lids[0], lid1: lids[1], lidoff1: tilt[1], lidoff0: tilt[0],
    look: look ? [...look] : [0, 0], look_mode: look ? 1 : 0 }];
}

// XBallz::Snapshot 0x004300A0 -> {bits (bottom-up), w, h}
function snapshot(pd, st, rstate, frame, rect) {
  const w = (rect[2] - rect[0] + 3) & ~3, h = rect[3] - rect[1];
  const port = new Port(w + MARGIN, h + MARGIN, 0, [-rect[0], -rect[1]]);
  for (let y = 0; y < h; y++) { const a = (port.H - 1 - y) * port.rb; port.mem.fill(BACK, a, a + w); }
  pd.drawInto(port, st, [frame[0], frame[1]], rstate, 0);
  const bits = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) { const a = (port.H - h + j) * port.rb; bits.set(port.mem.subarray(a, a + w), j * w); }
  return { bits, w, h };
}

// one pet's picture, scaled so that its bounds fill w x h
function portrait(pd, w, h) {
  const { L, xb } = pd;
  const [st, rstate] = headState(L);
  xb.getCartesian(st);
  let [l, t, r, b] = st.bounds;
  const sx = w / (r - l), sy = Math.fround(h / (b - t));   // sx is compared before it is stored
  const s = sx < sy ? Math.fround(sx) : sy;
  st.pet_scale = Math.trunc(st.pet_scale * s);
  st.ball_scale = Math.trunc(st.ball_scale * s);
  xb.getCartesian(st);
  [l, t, r, b] = st.bounds;
  const dx = cdiv(l + r, 2) - cdiv(w, 2), dy = cdiv(t + b, 2) - cdiv(h, 2);
  xb.rezorder = true;                                      // +0x78E8: sorted from scratch
  return snapshot(pd, st, rstate, [l, t], [dx, dy, w + dx, h + dy]);
}

// 0x0054F53A .. 0x0054F6DB: the mother's picture moved left, the baby's put over it
export function addBaby(bits, w, h, baby, bw, bh) {
  const blank = (x) => { for (let y = 0; y < h; y++) if (bits[y * w + x] !== BACK) return false; return true; };
  let k = 0;                                               // the first column with a pixel of the pet
  while (k < w && blank(k)) k++;
  // 0x0054F5A4: the count is one ahead of the column that ends the search: the picture loses the
  // pet's leftmost column [ORIG-BUG OB-210]
  const c = k > 0 ? Math.min(k + 1, w) : 0;
  if (c > 1) {
    for (let y = 0; y < h; y++) {
      const a = y * w;
      bits.copyWithin(a + 1, a + c, a + w);
      // 0x0054F66C: the rest of the row should be blanked, but the loop writes its one pixel
      // without moving on, a column late: the old right edge stays [ORIG-BUG OB-211]
      if (w - c + 2 < w) bits[a + w - c + 2] = BACK;
    }
  }
  for (let y = 0; y < bh; y++) {                           // from the second row up
    const a = (y + 1) * w + w - bw;
    for (let x = 0; x < bw; x++) { const v = baby[y * bw + x]; if (v !== BACK) bits[a + x] = v; }
  }
}

// MakePictureFromBuffer 0x004157D0's global block: header, g_PetzPalette, bits, 4000 zero bytes
function makeDib(bits, w, h, pal) {
  const out = new Uint8Array(DIB_BITS + w * h + DIB_SLACK);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 40, true); dv.setInt32(4, w, true); dv.setInt32(8, h, true);
  dv.setUint16(12, 1, true); dv.setUint16(14, 8, true); dv.setUint32(20, w * h, true);
  for (let i = 0; i < 256; i++) { const [r, g, b] = pal[i]; out[40 + 4 * i] = b; out[41 + 4 * i] = g; out[42 + 4 * i] = r; }
  out.set(bits, DIB_BITS);
  return out;
}

export function headShotDib(pd, babyPd = null) {
  const { bits, w, h } = portrait(pd, W, H);
  if (babyPd !== null) {
    const kid = portrait(babyPd, BABY_W, BABY_H);
    addBaby(bits, w, h, kid.bits, kid.w, kid.h);
  }
  return makeDib(bits, w, h, pd.pal);
}

// vslot 0x450: pet.headShot (and its adopted entry's thumb) = PetzInfo+0x1404's DIB.
// PORT: null for a carried baby that is nowhere; a stand-in without a drawer
export function createHeadShot(pet) {
  const pd = pet?.drawer ?? null;
  if (pd === null) return;
  const b = pet.brain ?? null;
  let baby = null;
  const i = b ? b.f4904 ?? -1 : -1;
  if (i !== -1) baby = b.findPetById(i)?.pet.drawer ?? null;
  pet.headShot = headShotDib(pd, baby);
  if (b && b.entry) b.entry.thumb = pet.headShot;
}

// A portrait in a UI request (dialogs.js draws it): for the eye only, so it is not in the request's
// JSON
export class Portrait {
  constructor(dib) { this.dib = dib; }
  toJSON() { return undefined; }
}
export const portraitOf = (e) => new Portrait(e?.thumb ?? null);
// several (the Care Alert's), left out of the request's JSON as one is
export const portraitsOf = (es) => Object.assign(es.map(portraitOf), { toJSON() { return undefined; } });

// What the dialogs show (XDib::Init: 0xFD -> 0xF3): {w, h, px (top-down indices)}
export function dibPixels(dib) {
  const dv = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
  const w = dv.getInt32(4, true), h = dv.getInt32(8, true), px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) px.set(dib.subarray(DIB_BITS + (h - 1 - y) * w, DIB_BITS + (h - y) * w), y * w);
  for (let i = 0; i < px.length; i++) if (px[i] === BACK) px[i] = SHOWN_BACK;
  return { w, h, px };
}
