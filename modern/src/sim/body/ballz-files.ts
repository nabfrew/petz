// The files a body's movements are in: a BHD (header) and its BDTs, one for each group of frames.
// A frame says where every ball of the body is.

const VERSION = 15;
const HEADER_SIZE = 0xc66;
const FRAME_HEADER_SIZE = 14;
const MOST_GROUPS = 499;
/** Every BDT says this about itself after its size and version. */
const COPYRIGHT = 'PFM_[V4.015] (c) 1999 The Learning Company Properties, Inc. (Hi Mom, indeed!)';

/** A ball file the game refuses. 9 is the original's number for it. */
export class BadBallzFile extends Error {
  readonly code = 9;
}

export class BallzHeader {
  readonly headerSize: number;
  readonly frameHeaderSize: number;
  readonly version: number;
  /** How many balls the body has, without those a breed adds. */
  readonly numBallz: number;
  /** The number of its first frame: a breed's own frames are numbered on from the species'. */
  readonly firstFrame: number;
  readonly numFrames: number;
  /** The frame in which the body simply stands, counted from its first; none when it is negative as a signed number. */
  readonly unk10: number;
  readonly numGroups: number;
  /** For every group the first frame after it, counted from the file's first. */
  readonly groupEnd: number[];
  /** Where each frame is in the BDT of its group. */
  readonly frameOffset: Uint32Array;

  /** Throws for a file that is not what the game expects; the frames for dogs at the Music Box are such a file (version 14). */
  constructor(file: ArrayBuffer, name = '?') {
    const v = new DataView(file), refuse = (why: string): never => { throw new BadBallzFile(why); };
    this.headerSize = v.getUint16(0, true);
    this.frameHeaderSize = v.getUint16(2, true);
    this.version = v.getUint16(4, true);
    this.numGroups = v.getInt16(0xac, true);
    if (this.version !== VERSION) refuse(`###ERROR!  File ${name} is corrupt.  Verison number is ${this.version} and should be ${VERSION}`);
    if (this.numGroups > MOST_GROUPS) refuse(`#### BIG 'OL ERROR:  You have ${this.numGroups} groups -- TOO MANY`);
    if (this.headerSize !== HEADER_SIZE) refuse(`#### ERROR: ballData->headerSize (${this.headerSize}) != sizeof(*ballData) (${HEADER_SIZE})`);
    if (this.frameHeaderSize !== FRAME_HEADER_SIZE) {
      refuse(`#### ERROR: ballData->BallFrameHeaderSize (${this.frameHeaderSize}) != sizeof(BallFrame) (${FRAME_HEADER_SIZE})`);
    }
    this.numBallz = v.getInt16(6, true);
    this.firstFrame = v.getUint32(8, true);
    this.numFrames = v.getUint32(12, true);
    this.unk10 = v.getUint32(16, true);
    this.groupEnd = Array.from({ length: this.numGroups }, (_, g) => v.getInt16(0xae + 2 * g, true));
    this.frameOffset = Uint32Array.from({ length: this.numFrames }, (_, f) => v.getUint32(HEADER_SIZE + 4 * f, true));
  }

  private static readonly read = new WeakMap<ArrayBuffer, BallzHeader>();
  /** Every body of a kind has the same file: it is read once. */
  static of(file: ArrayBuffer, name?: string): BallzHeader {
    let header = BallzHeader.read.get(file);
    if (!header) BallzHeader.read.set(file, header = new BallzHeader(file, name));
    return header;
  }

  /** The group of a frame counted from the file's first. */
  groupOf(frame: number): number {
    const g = this.groupEnd.findIndex((end) => frame < end);
    if (g < 0) throw new Error(`frame out of range ${frame}`);
    return g;
  }
}

/** Throws unless this is a whole BDT. */
export function checkBdt(file: ArrayBuffer): void {
  const v = new DataView(file);
  if (v.getUint32(0, true) !== file.byteLength) throw new Error('BDT size mismatch');
  if (v.getUint16(4, true) !== VERSION) throw new Error('BDT version');
  if (new TextDecoder('latin1').decode(new Uint8Array(file, 6, COPYRIGHT.length)) !== COPYRIGHT) throw new Error('BDT copyright string');
}

/** A ball in a frame: its place and its two angles. */
export interface RawBall { x: number; y: number; z: number; a: number; b: number }

/** One frame as the file has it: 7 numbers about it, then the balls. */
export function readRawFrame(bdt: ArrayBuffer, offset: number, numBallz: number): { header: number[]; balls: RawBall[] } {
  const v = new DataView(bdt), number = (i: number): number => v.getInt16(offset + 2 * i, true);
  const ball = (k: number): RawBall => {
    const at = 7 + 5 * k;
    return { x: number(at), y: number(at + 1), z: number(at + 2), a: number(at + 3), b: number(at + 4) };
  };
  return { header: Array.from({ length: 7 }, (_, i) => number(i)), balls: Array.from({ length: numBallz }, (_, k) => ball(k)) };
}

const SIZES_AT = 0x26;
/** How big each ball is: the diameters, before a breed changes them. */
export function ballSizes(header: ArrayBuffer, numBallz: number): number[] {
  const v = new DataView(header);
  return Array.from({ length: numBallz }, (_, i) => v.getInt16(SIZES_AT + 2 * i, true));
}

/** Numbers for each ball in a Frame: its place, then its angles: how it is tipped (about x), turned (y), leant (z). */
export const STRIDE = 6;
export const X = 0, Y = 1, Z = 2, TIP = 3, TURN = 4, LEAN = 5;

/** A frame ready for use: the balls one after the other. */
export interface Frame {
  /** 8, 16, 32, 64 for each paw that is in the air, among others. */
  flags: number;
  balls: Int16Array;
  /** Balls that have another size in this frame, and by how much. */
  sizes: (readonly [ball: number, change: number])[];
  /** Which way the body faces in it; null: it cannot be said; undefined: nobody asked (toys, mice). */
  facing?: number | null;
}

const FLAGS_AT = 6, BALL_SIZE = 10;
/** All frames of a group. */
export function readFrames(bdt: ArrayBuffer, header: BallzHeader, group: number): Frame[] {
  const v = new DataView(bdt), nb = header.numBallz, frames: Frame[] = [];
  for (let f = group ? header.groupEnd[group - 1]! : 0; f < header.groupEnd[group]!; f++) {
    const at = header.frameOffset[f]!, balls = new Int16Array(nb * STRIDE);
    for (let i = 0, from = at + FRAME_HEADER_SIZE, to = 0; i < nb; i++, from += BALL_SIZE, to += STRIDE) {
      for (let k = 0; k < 3; k++) {
        balls[to + k] = v.getInt16(from + 2 * k, true);
        balls[to + 3 + k] = v.getInt8(from + 6 + k);
      }
    }
    const changes = at + FRAME_HEADER_SIZE + BALL_SIZE * nb;
    const sizes = Array.from({ length: v.getInt16(changes, true) }, (_, k) => [v.getInt16(changes + 2 + 4 * k, true), v.getInt16(changes + 4 + 4 * k, true)] as const);
    frames.push({ flags: v.getInt16(at + 2 * FLAGS_AT, true) & 0xffff, balls, sizes });
  }
  return frames;
}
