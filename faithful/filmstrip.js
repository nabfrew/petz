// Filmstrips (FLH header + FLM pixels).
// Filmstrip::GetBounds 0x0043F770, GetCommentIndex 0x0043F8F0, GetCommentCount 0x0043FA30,
// GetBits 0x0043FEE0, DrawFilmstripImage 0x00440020 (8-bit path).

export const TRANSPARENT = 0xfd;   // every caller passes 0xFD; sColorIndexTranslateTable[253] = 253

export function parseFlh(buf) {
  const v = new DataView(buf);
  const n = v.getInt16(4, true);
  const frames = [];
  for (let i = 0; i < n; i++) {
    const o = 0x0c + 0x28 * i;
    const s = (k) => v.getInt16(o + 2 * k, true);
    let comment = '';
    for (let k = 0; k < 16; k++) {
      const c = v.getUint8(o + 0x10 + k);
      if (!c) break;
      comment += String.fromCharCode(c);
    }
    frames.push({ index: i, bounds: [s(0), s(1), s(2), s(3)], placement: [s(4), s(5), s(6), s(7)], comment,
      flags: v.getUint32(o + 0x20, true), offset: v.getUint32(o + 0x24, true) });
  }
  return { version: v.getUint32(0, true), numFrames: n, maxWidth: v.getInt16(6, true),
    maxHeight: v.getInt16(8, true), frames };
}

export class Filmstrip {
  constructor(name, flhBuf, flmBuf) {
    this.name = name;
    this.hdr = parseFlh(flhBuf);
    this.flm = new Uint8Array(flmBuf);
  }

  // GetCommentIndex: first frame whose comment strcmp-equals name, else -1.
  commentIndex(name) {
    for (const f of this.hdr.frames) if (f.comment === name) return f.index;
    return -1;
  }

  // GetCommentCount quirk: 1 when no later frame has the end-of-group flag (bit 2). [ORIG-BUG OB-46]
  commentCount(i) {
    const fr = this.hdr.frames;
    for (let j = i; j < fr.length; j++) if (fr[j].flags & 4) return j - i + 1;
    return 1;
  }

  // GetBounds 0x0043F770 / GetComment 0x0043F9C0: i <= 0 reads frame 0 (no upper clamp).
  bounds(i) { return [...this.hdr.frames[Math.max(i, 0)].bounds]; }
  comment(i) { return this.hdr.frames[Math.max(i, 0)].comment; }

  // Frame i as {w, h, px: top-down Uint8Array w*h} (FLM rows are bottom-up, padded to 4).
  pixels(i) {
    const [l, t, r, b] = this.hdr.frames[i].bounds;
    const w = r - l, h = b - t;
    if (w <= 0 || h <= 0) return { w: Math.max(w, 0), h: Math.max(h, 0), px: new Uint8Array(0) };
    const stride = (w + 3) & ~3, off = this.hdr.frames[i].offset;
    const px = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) px.set(this.flm.subarray(off + (h - 1 - y) * stride, off + (h - 1 - y) * stride + w), y * w);
    return { w, h, px };
  }

  // DrawFilmstripImage(i, port, where top-left (left, top), clip = port, 0xFD, mirror):
  // skips pixels equal to the key, clips to the port.  port: {W, H, img top-down}.
  draw(port, i, left, top, mirror = false) {
    const { w, h, px } = this.pixels(i);
    for (let y = 0; y < h; y++) {
      const py = top + y;
      if (py < 0 || py >= port.H) continue;
      const o = py * port.W;
      for (let x = 0; x < w; x++) {
        const qx = left + x;
        if (qx < 0 || qx >= port.W) continue;
        const c = px[y * w + (mirror ? w - 1 - x : x)];
        if (c !== TRANSPARENT) port.img[o + qx] = c;
      }
    }
  }
}

// Load <dir>/FLH/<NAME>.flh + <dir>/FLM/<NAME>.flm through io.fetchBuf (assets.js or node).
export async function loadFilmstrip(io, dir, name) {
  const [flh, flm] = await Promise.all([io.fetchBuf(`${dir}/FLH/${name}.flh`), io.fetchBuf(`${dir}/FLM/${name}.flm`)]);
  return new Filmstrip(name, flh, flm);
}
