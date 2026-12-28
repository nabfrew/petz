// A ZIP file of [[path with "/", bytes]] (deflated by the browser's CompressionStream), names in UTF-8.

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
export function crc32(b) {
  let c = ~0;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return ~c >>> 0;
}

export async function deflateRaw(b) {
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}

export async function makeZip(files, date = new Date()) {
  const parts = [], dir = [];
  const time = date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1;
  const day = Math.max(date.getFullYear() - 1980, 0) << 9 | date.getMonth() + 1 << 5 | date.getDate();
  const head = (sig, more, fields) => {                  // the fields a local and a central header share
    const b = new Uint8Array(more), dv = new DataView(b.buffer);
    dv.setUint32(0, sig, true);
    const at = sig === 0x02014B50 ? 6 : 4;
    if (at === 6) dv.setUint16(4, 20, true);
    [20, 0x800, fields.method, time, day].forEach((v, k) => dv.setUint16(at + 2 * k, v, true));
    [fields.crc, fields.packed, fields.size].forEach((v, k) => dv.setUint32(at + 10 + 4 * k, v, true));
    dv.setUint16(at + 22, fields.name.length, true);
    return [b, dv];
  };
  let at = 0;
  for (const [path, bytes] of files) {
    const z = await deflateRaw(bytes), small = z.length < bytes.length, data = small ? z : bytes;
    const f = { method: small ? 8 : 0, crc: crc32(bytes), packed: data.length, size: bytes.length, name: new TextEncoder().encode(path) };
    const [c, cv] = head(0x02014B50, 46, f);
    cv.setUint32(42, at, true);
    dir.push(c, f.name);
    parts.push(head(0x04034B50, 30, f)[0], f.name, data);
    at += 30 + f.name.length + data.length;
  }
  const size = dir.reduce((n, b) => n + b.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054B50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, at, true);
  return new Blob([...parts, ...dir, end], { type: 'application/zip' });
}
