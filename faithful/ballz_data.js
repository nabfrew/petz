// BHD/BDT ball-animation data, parsed as the original does.
// XBallzData::_LoadBallzHeader 0x00427070, XBallzData::GetRawFramePtr 0x00427630.
// Format: REVERSE.md "Ball animation data: BHD/BDT".

export const BHD_HEADER_SIZE = 0x0c66;
export const BALLFRAME_HEADER_SIZE = 0x0e;
export const BALLZ_VERSION = 15;
export const BDT_COPYRIGHT =
  'PFM_[V4.015] (c) 1999 The Learning Company Properties, Inc. (Hi Mom, indeed!)';

// An XApex error the engine throws (XApex::theirError; `code`: its number).
export class XApexError extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}

export class BallzHeader {
  constructor(buf, name = '?') {
    const v = new DataView(buf);
    this.headerSize = v.getUint16(0, true);
    this.frameHeaderSize = v.getUint16(2, true);
    this.version = v.getUint16(4, true);
    // XBallzData::_LoadBallzHeader 0x00427070's checks, in its order, each thrown as XApex error 9
    // (the Music Box's _DOG_MBOX_H1.bhd is version 14: toybeh/Music_Box.js)
    const ng = v.getInt16(0xac, true);
    if (this.version !== BALLZ_VERSION) {
      throw new XApexError(9, `###ERROR!  File ${name} is corrupt.  Verison number is ${this.version} and should be ${BALLZ_VERSION}`);
    }
    if (ng > 499) throw new XApexError(9, `#### BIG 'OL ERROR:  You have ${ng} groups -- TOO MANY`);
    if (this.headerSize !== BHD_HEADER_SIZE) {
      throw new XApexError(9, `#### ERROR: ballData->headerSize (${this.headerSize}) != sizeof(*ballData) (${BHD_HEADER_SIZE})`);
    }
    if (this.frameHeaderSize !== BALLFRAME_HEADER_SIZE) {
      throw new XApexError(9, `#### ERROR: ballData->BallFrameHeaderSize (${this.frameHeaderSize}) != sizeof(BallFrame) (${BALLFRAME_HEADER_SIZE})`);
    }
    this.numBallz = v.getInt16(6, true);
    this.firstFrame = v.getUint32(8, true);
    this.numFrames = v.getUint32(12, true);
    this.unk10 = v.getUint32(16, true);
    this.ballSize = [];
    for (let i = 0; i < this.numBallz && i < 67; i++) this.ballSize.push(v.getInt16(0x26 + 2 * i, true));
    this.numGroups = v.getInt16(0xac, true);
    this.groupEnd = [];
    for (let g = 0; g < this.numGroups; g++) this.groupEnd.push(v.getInt16(0xae + 2 * g, true));
    this.frameOffset = new Uint32Array(this.numFrames);
    for (let f = 0; f < this.numFrames; f++) this.frameOffset[f] = v.getUint32(BHD_HEADER_SIZE + 4 * f, true);
  }

  groupOf(frame) {
    for (let g = 0; g < this.groupEnd.length; g++) if (frame < this.groupEnd[g]) return g;
    throw new Error('frame out of range ' + frame);
  }

  groupStart(g) { return g === 0 ? 0 : this.groupEnd[g - 1]; }
}

export function checkBdt(buf) {
  const v = new DataView(buf);
  if (v.getUint32(0, true) !== buf.byteLength) throw new Error('BDT size mismatch');
  if (v.getUint16(4, true) !== BALLZ_VERSION) throw new Error('BDT version');
  const s = new TextDecoder('latin1').decode(new Uint8Array(buf, 6, BDT_COPYRIGHT.length));
  if (s !== BDT_COPYRIGHT) throw new Error('BDT copyright string');
}

// Raw on-disk frame: 7 x s16 header + numBallz x (x, y, z, a, b) s16.
export function readRawFrame(bdt, offset, numBallz) {
  const v = new DataView(bdt);
  const header = [];
  for (let i = 0; i < 7; i++) header.push(v.getInt16(offset + 2 * i, true));
  const balls = [];
  let p = offset + BALLFRAME_HEADER_SIZE;
  for (let i = 0; i < numBallz; i++, p += 10) {
    balls.push({
      x: v.getInt16(p, true), y: v.getInt16(p + 2, true), z: v.getInt16(p + 4, true),
      a: v.getInt16(p + 6, true), b: v.getInt16(p + 8, true),
    });
  }
  return { header, balls };
}

// Loads `<dir>/BHD/<prefix>.bhd` and lazily `<dir>/BDT/<prefix><g>.bdt`.
export class BallzLibrary {
  constructor(dir, prefix, fetchBuf) {
    this.dir = dir;
    this.prefix = prefix;
    this.fetchBuf = fetchBuf;
    this.bdt = new Map();
  }

  async load() {
    this.header = new BallzHeader(await this.fetchBuf(`${this.dir}/BHD/${this.prefix}.bhd`), `${this.prefix}.bhd`);
    return this;
  }

  async frame(f) {
    const g = this.header.groupOf(f);
    if (!this.bdt.has(g)) {
      const buf = await this.fetchBuf(`${this.dir}/BDT/${this.prefix}${g}.bdt`);
      checkBdt(buf);
      this.bdt.set(g, buf);
    }
    return readRawFrame(this.bdt.get(g), this.header.frameOffset[f], this.header.numBallz);
  }
}
