// The file that the Petz Player Plugin of 1999 shows in a page: a pet as the original saves it, the clothes that the plug-in
// may not have, and the wallpaper. (How the files lie in it: core/publisher/ply.ts.)
import { WALLPAPER, readPly, writePly, type NamedFile } from '@/core/publisher/ply';
import type { Rgb } from '../draw/colours';
import type { BreedLibrary } from '../family/breed-library';
import { clothesIn, readFile } from './household-files';
import { copyForOriginal } from './to-original';

interface Data { readonly manifest: Readonly<Record<string, readonly string[]>>; fetchBuf(path: string): Promise<ArrayBuffer> }
/** In the Publisher's words: the clothes that came with the plug-in. In a garment's: what its description is called there. */
const PLUGINS_OWN = 55, DESCRIPTION = 1002;
const HEAD = 54;

/** A bitmap of up to 256 colours that is not packed: all that the plug-in and the game's own wallpapers know. */
export function isWallpaper(file: Uint8Array): boolean {
  if (file.length < HEAD) return false;
  const v = new DataView(file.buffer, file.byteOffset, file.length);
  return v.getUint16(0, true) === 0x4d42 && v.getUint16(28, true) === 8 && v.getUint32(30, true) === 0;
}

const fileOf = (path: string): string => path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1);
async function textOf(io: Data, folder: string, id: number): Promise<string> {
  for (const file of io.manifest[folder] ?? []) {
    const line = new TextDecoder().decode(await io.fetchBuf(`${folder}/${file}`)).split(/\r?\n/).find((l) => l.startsWith(`${id}\t`));
    if (line) return line.slice(line.indexOf('\t') + 1);
  }
  return '';
}

/** What is worn and did not come with the plug-in: its description, and the pictures on it. */
async function clothesFor(io: Data, pet: Uint8Array): Promise<NamedFile[]> {
  const known = (await textOf(io, 'Publisher/STRING', PLUGINS_OWN)).split('\\n'), out: NamedFile[] = [];
  for (const { dll } of clothesIn(pet)) {
    const file = fileOf(dll ?? '');
    if (!file || known.includes(file)) continue;
    const folder = `Clothes/${file.replace(/\.[^.]*$/, '').replaceAll(' ', '_')}`, read = async (path: string): Promise<Uint8Array> => new Uint8Array(await io.fetchBuf(path));
    const [description] = io.manifest[`${folder}/CLZ`] ?? [];
    if (!description) throw new Error(`${file}: not among the clothes`);
    out.push([`${(await textOf(io, `${folder}/STRING`, DESCRIPTION)).trim()}.clz`, await read(`${folder}/CLZ/${description}`)]);
    for (const picture of io.manifest[`${folder}/BMP`] ?? []) out.push([`${picture.replace(/\.[^.]*$/, '')}.BMP`, await read(`${folder}/BMP/${encodeURIComponent(picture)}`)]);
  }
  return out;
}

/** `pet`: a file, ours or the original's. */
export async function makePly(io: Data, { name, pet, wallpaper }: { readonly name: string; readonly pet: Uint8Array; readonly wallpaper: Uint8Array | null }, library: BreedLibrary, palette: readonly Rgb[]): Promise<Uint8Array> {
  const { file, bytes } = copyForOriginal(readFile(pet, library, palette), name, library, palette);
  return writePly([[file, bytes], ...await clothesFor(io, pet), ...(wallpaper ? [[WALLPAPER, wallpaper] as const] : [])]);
}

/**
 * The pet that the page is about, with its wallpaper. The original put the pets of earlier previews before it (OB-626), so
 * it is the last. (Its clothes are the game's: the game has all of them.)
 */
export function petInPly(ply: Uint8Array): { readonly name: string; readonly pet: Uint8Array; readonly wallpaper: Uint8Array | null } | null {
  const files = readPly(ply), at = files?.map(([name]) => /\.pet$/i.test(name)).lastIndexOf(true) ?? -1;
  if (!files || at < 0) return null;
  const [file, pet] = files[at]!, wallpaper = files.slice(at).find(([name]) => name === WALLPAPER)?.[1];
  return { name: file.slice(0, -4), pet, wallpaper: wallpaper && isWallpaper(wallpaper) ? wallpaper : null };
}
