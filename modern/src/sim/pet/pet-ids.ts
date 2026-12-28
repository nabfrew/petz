// By what pets know each other in the faithful version's files: sixteen bytes for a pet and a number for what it is.

const ANYBODY = 0xfffe, NOBODY = 0xffff;
const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string): Uint8Array => Uint8Array.from(text.match(/../g)!, (pair) => parseInt(pair, 16));

/** Sixteen bytes out of a text. */
export function identHash(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text), out = new Uint8Array(16), view = new DataView(out.buffer);
  for (let salt = 0; salt < 4; salt++) view.setUint32(4 * salt, [salt, ...bytes].reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5), true);
  return out;
}

export const keyIdent = (guid: Uint8Array, kind: number): string => (guid.every((b) => b === 0) ? `0|${kind === NOBODY ? -1 : kind}` : `X:${hex(guid)}|${kind}`);
export const petIdent = (guid: Uint8Array, kind: number): string => keyIdent(guid, kind & 0xffff);

/** And back. */
export function identKey(ident: string): [guid: Uint8Array, kind: number] {
  const [, who = '', kind] = /^(.*)\|(-?\d+)$/.exec(ident) ?? [];
  if (kind !== undefined && who === '0') return [new Uint8Array(16), Number(kind) & 0xffff];
  if (kind !== undefined && /^X:.{32}$/.test(who)) return [unhex(who.slice(2)), Number(kind) & 0xffff];
  return [identHash(ident), ANYBODY];
}
