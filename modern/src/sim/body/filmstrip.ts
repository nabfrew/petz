// Filmstrips: the drawn (not ball-built) animations of the case, doors, cursors, flat toys. A strip is
// two files: FLH lists its frames, FLM holds their pixels, one byte each, a colour of the game's palette.

/** The colour that means "nothing here". */
const TRANSPARENT = 0xfd;

type Rect = [left: number, top: number, right: number, bottom: number];

export interface StripFrame {
  index: number;
  /** Its size and its place against the other frames of the strip. */
  bounds: Rect;
  placement: Rect;
  /** The name of the group of frames that starts here ('DoorA'), or ''. */
  comment: string;
  /** 4: the last frame of its group. */
  flags: number;
  /** Where its pixels start in the FLM. */
  offset: number;
}

export interface StripHeader {
  version: number;
  numFrames: number;
  maxWidth: number;
  maxHeight: number;
  frames: StripFrame[];
}

/** A picture that is drawn on: `img` has W * H colours, the top row first. */
export interface Canvas8 { W: number; H: number; img: Uint8Array }

const LAST_OF_GROUP = 4;

function readHeader(file: ArrayBuffer): StripHeader {
  const v = new DataView(file), numFrames = v.getInt16(4, true);
  const frame = (index: number): StripFrame => {
    const at = 12 + 40 * index;
    const rect = (from: number): Rect => [0, 2, 4, 6].map((k) => v.getInt16(from + k, true)) as Rect;
    const name = new Uint8Array(file, at + 16, 16), end = name.indexOf(0);
    return { index, bounds: rect(at), placement: rect(at + 8), comment: String.fromCharCode(...(end < 0 ? name : name.subarray(0, end))),
      flags: v.getUint32(at + 32, true), offset: v.getUint32(at + 36, true) };
  };
  return { version: v.getUint32(0, true), numFrames, maxWidth: v.getInt16(6, true), maxHeight: v.getInt16(8, true),
    frames: Array.from({ length: numFrames }, (_, i) => frame(i)) };
}

export class Filmstrip {
  readonly hdr: StripHeader;
  /** The pixels of all frames. The paint can has strips of its own with other colours in here. */
  readonly flm: Uint8Array;

  constructor(readonly name: string, flh: ArrayBuffer, flm: ArrayBuffer) {
    this.hdr = readHeader(flh);
    this.flm = new Uint8Array(flm);
  }

  /** The first frame of the group of that name, -1 when there is none. */
  commentIndex(name: string): number { return this.hdr.frames.findIndex((f) => f.comment === name); }

  /** How many frames the group from frame i on has; 1 when the strip does not say where it ends (OB-46). */
  commentCount(i: number): number {
    const last = this.hdr.frames.findIndex((f, k) => k >= i && (f.flags & LAST_OF_GROUP) !== 0);
    return last < 0 ? 1 : last - i + 1;
  }

  /** Before a strip has started its frame is -1: that counts as the first. */
  private frame(i: number): StripFrame { return this.hdr.frames[Math.max(i, 0)]!; }
  bounds(i: number): Rect { return [...this.frame(i).bounds]; }
  comment(i: number): string { return this.frame(i).comment; }

  /** The picture of frame i, the top row first (in the file the bottom one is, each filled up to a multiple of 4). */
  pixels(i: number): { w: number; h: number; px: Uint8Array } {
    const { bounds: [left, top, right, bottom], offset } = this.hdr.frames[i]!;
    const w = Math.max(right - left, 0), h = Math.max(bottom - top, 0), rowLength = (w + 3) & ~3;
    const px = new Uint8Array(w * h);
    if (w) for (let y = 0; y < h; y++) { const at = offset + (h - 1 - y) * rowLength; px.set(this.flm.subarray(at, at + w), y * w); }
    return { w, h, px };
  }

  /** Draws frame i with its top left corner at (left, top). */
  draw(to: Canvas8, i: number, left: number, top: number, mirror = false): void {
    const { w, h, px } = this.pixels(i);
    for (let y = Math.max(0, -top); y < h && top + y < to.H; y++) {
      for (let x = Math.max(0, -left); x < w && left + x < to.W; x++) {
        const colour = px[y * w + (mirror ? w - 1 - x : x)]!;
        if (colour !== TRANSPARENT) to.img[(top + y) * to.W + left + x] = colour;
      }
    }
  }
}

export async function loadFilmstrip(io: { fetchBuf(path: string): Promise<ArrayBuffer> }, dir: string, name: string): Promise<Filmstrip> {
  const [flh, flm] = await Promise.all([io.fetchBuf(`${dir}/FLH/${name}.flh`), io.fetchBuf(`${dir}/FLM/${name}.flm`)]);
  return new Filmstrip(name, flh, flm);
}
