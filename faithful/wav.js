// The WAV files whose codec browsers do not decode (decodeAudioData): Microsoft ADPCM (tag 2) and IMA ADPCM (0x11), 85 % of the
// game's sounds.  The original has Windows' ACM convert them to 16-bit PCM: CWave::ConvertToPCM 0x00410EC0, the whole 'data' chunk in
// one acmStreamConvert (0x004110FF), into a zeroed buffer of acmStreamSize's length (0x00411020), all of which is the wave.
// Checked sample by sample with the ACM.

const IMA_STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173,
  190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499,
  2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385,
  24623, 27086, 29794, 32767];
const IMA_INDEX = [-1, -1, -1, -1, 2, 4, 6, 8];
const MS_ADAPT = [230, 230, 230, 230, 307, 409, 512, 614, 768, 614, 512, 409, 307, 230, 230, 230];
const clamp = (v) => (v < -32768 ? -32768 : v > 32767 ? 32767 : v);

// {tag, channels, rate, align, perBlock, coefs, data: [offset, length]} or null
export function wavInfo(buf) {
  const v = new DataView(buf), id = (p) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
  let f = null;
  for (let p = 12; p + 8 <= v.byteLength;) {
    const n = v.getUint32(p + 4, true), k = id(p);
    if (k === 'fmt ' && !f) {
      f = { tag: v.getUint16(p + 8, true), channels: v.getUint16(p + 10, true), rate: v.getUint32(p + 12, true), align: v.getUint16(p + 20, true), perBlock: 0, coefs: [] };
      if (n >= 20) f.perBlock = v.getUint16(p + 26, true);
      if (f.tag === 2) for (let i = 0, c = v.getUint16(p + 28, true); i < c; i++) f.coefs.push([v.getInt16(p + 30 + 4 * i, true), v.getInt16(p + 32 + 4 * i, true)]);
    } else if (k === 'data' && f) {
      return { ...f, data: [p + 8, Math.min(n, v.byteLength - p - 8)] };
    }
    p += 8 + n + (n & 1);
  }
  return null;
}

// Mono only: every ADPCM file of the game is.  -> Int16Array, or null for any other WAV
export function decodeAdpcm(buf, w = wavInfo(buf)) {
  if (!w || (w.tag !== 2 && w.tag !== 0x11) || w.channels !== 1) return null;
  const b = new DataView(buf, w.data[0], w.data[1]), len = b.byteLength;
  const out = new Int16Array(Math.ceil(len / w.align) * w.perBlock);
  // a last block cut short: msadp32 decodes what there is, imaadp32 leaves it silent (Windows 11's codecs)
  const head = w.tag === 2 ? 7 : w.align;
  for (let at = 0, o = 0; at + head <= len; at += w.align, o += w.perBlock) {
    const end = Math.min(at + w.align, len);
    let q = o;
    if (w.tag === 0x11) {
      let s = b.getInt16(at, true), i = b.getUint8(at + 2);
      out[q++] = s;
      for (let p = at + 4; p < end; p++) {
        const y = b.getUint8(p);
        for (const n of [y & 15, y >> 4]) {
          const st = IMA_STEP[i];
          let d = st >> 3;
          if (n & 4) d += st;
          if (n & 2) d += st >> 1;
          if (n & 1) d += st >> 2;
          s = clamp(n & 8 ? s - d : s + d);
          i = Math.max(0, Math.min(88, i + IMA_INDEX[n & 7]));
          out[q++] = s;
        }
      }
    } else {
      const [c1, c2] = w.coefs[b.getUint8(at)];
      let d = b.getInt16(at + 1, true), s1 = b.getInt16(at + 3, true), s2 = b.getInt16(at + 5, true);
      out[q++] = s2; out[q++] = s1;
      for (let p = at + 7; p < end; p++) {
        const y = b.getUint8(p);
        for (const n of [y >> 4, y & 15]) {
          const s = clamp(((s1 * c1 + s2 * c2) >> 8) + (n & 8 ? n - 16 : n) * d);
          s2 = s1; s1 = s;
          d = Math.max(16, (MS_ADAPT[n] * d) >> 8);
          out[q++] = s;
        }
      }
    }
  }
  return out;
}
