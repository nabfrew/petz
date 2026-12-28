// Bytes as text and back, for files that are JSON.
import type { Letters } from '../family/letters';

export const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export function unhex(text: string): Uint8Array {
  if (typeof text !== 'string' || !/^([0-9a-f]{2})*$/.test(text)) throw new Error('these are no bytes');
  return Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

/** The game's texts have one byte for a letter, and end at the first 0. */
export const latin1 = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
export function text(bytes: Letters): string {
  const end = bytes.indexOf(0), out: string[] = [];
  for (let i = 0, n = end < 0 ? bytes.length : end; i < n; i += 0x2000) out.push(String.fromCharCode(...bytes.subarray(i, Math.min(n, i + 0x2000))));
  return out.join('');
}

export function base64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
export const unbase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

const MOST = 128;
/** Runs of one byte are written once: n < 128 stands before n + 1 bytes as they are, 128 + n before one that comes n + 2 times. */
export function packBits(bytes: Uint8Array): Uint8Array {
  const out: number[] = [], runAt = (at: number): number => { let n = 1; while (n <= MOST && bytes[at + n] === bytes[at] && at + n < bytes.length) n++; return n; };
  for (let at = 0; at < bytes.length;) {
    const run = runAt(at);
    if (run > 1) { out.push(MOST + run - 2, bytes[at]!); at += run; continue; }
    let end = at + 1;
    while (end < bytes.length && end - at < MOST && runAt(end) < 3) end++;
    out.push(end - at - 1, ...bytes.subarray(at, end));
    at = end;
  }
  return Uint8Array.from(out);
}
export function unpackBits(packed: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let at = 0; at < packed.length;) {
    const n = packed[at++]!;
    if (n < MOST) { out.push(...packed.subarray(at, at + n + 1)); at += n + 1; }
    else { const b = packed[at++]!; for (let i = n - MOST + 2; i > 0; i--) out.push(b); }
  }
  return Uint8Array.from(out);
}
