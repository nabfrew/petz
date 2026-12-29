// The files that go with a page of the Petz Publisher that has a live pet in it: the pet's, and of the game's what this pet
// needs. They are in one script, for a page that is opened from a disk may load scripts and nothing else.
import { base64, unbase64 } from '@/sim/files/bytes';
import { inOne, packed, unpackedBy } from '@/core/packed';
import { foldMovements, unfoldMovements, type Shape } from './movements';

/** The pet's own file and the picture behind it, among those of the game. */
export const PET = 'the pet', WALLPAPER = 'the wallpaper', ABOUT = 'about the page';
/** What the script says. */
export const VARIABLE = 'petzPet';
export interface About { readonly name: string; readonly pace: string }

type Entry = readonly [name: string, length: number, shape?: Shape];
const HEADER = /\.bhd$/i, MOVEMENTS = /\.bdt$/i, BALLZ_AT = 6;
/** How many balls the bodies have whose movements are here. */
const bodiesIn = (files: ReadonlyMap<string, Uint8Array>): Set<number> => new Set([...files].filter(([name, { length }]) => HEADER.test(name) && length > BALLZ_AT + 1).map(([, b]) => b[BALLZ_AT]! | b[BALLZ_AT + 1]! << 8));

/** A list of names and lengths, and then all the bytes. Movements are written in a way that packs better (movements.ts): these have their shape in the list. */
export function joined(files: ReadonlyMap<string, Uint8Array>): Uint8Array<ArrayBuffer> {
  const bodies = bodiesIn(files), entries: Entry[] = [], parts: Uint8Array[] = [];
  for (const [name, bytes] of files) {
    const made = MOVEMENTS.test(name) ? foldMovements(bytes, bodies) : null;
    entries.push(made ? [name, bytes.length, made.shape] : [name, bytes.length]);
    parts.push(made?.bytes ?? bytes);
  }
  const list = new TextEncoder().encode(JSON.stringify(entries));
  const before = new Uint8Array(4);
  new DataView(before.buffer).setUint32(0, list.length, true);
  return inOne([before, list, ...parts]);
}
export function parted(bytes: Uint8Array): Map<string, Uint8Array> {
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))) as Entry[];
  let at = 4 + length;
  return new Map(list.map(([name, size, shape]) => { const its = bytes.subarray(at, at += size); return [name, shape ? unfoldMovements(its, shape) : its]; }));
}

export async function writeArchive(files: ReadonlyMap<string, Uint8Array>): Promise<Uint8Array> {
  const small = await packed([joined(files)], 'deflate-raw');
  if (!small) throw new Error('this browser cannot pack');
  return new TextEncoder().encode(`var ${VARIABLE}="${base64InParts(inOne(small))}";\n`);
}
/** (By parts of three bytes' multiples: a text of millions of letters is not to be made letter by letter.) */
function base64InParts(bytes: Uint8Array): string {
  const PART = 3 * 0x4000, parts: string[] = [];
  for (let at = 0; at < bytes.length; at += PART) parts.push(base64(bytes.subarray(at, at + PART)));
  return parts.join('');
}

export async function readArchive(text: string): Promise<Map<string, Uint8Array>> {
  return parted(await unpackedBy(unbase64(text) as Uint8Array<ArrayBuffer>, 'deflate-raw'));
}

/** As the game asks for them. (It writes paths as in an address.) */
export function filesOf(archive: ReadonlyMap<string, Uint8Array>): (path: string) => Promise<ArrayBuffer> {
  return async (path) => {
    const bytes = archive.get(decodeURIComponent(path));
    if (!bytes) throw new Error(`${path}: not with the page`);
    return bytes.slice().buffer as ArrayBuffer;
  };
}
