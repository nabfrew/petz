// Where the data files are that looks name by a path of the makers' own: only the file's name counts, and the
// folders of the game's modules are searched for it in a fixed order.

/** Folder -> its files (manifest.json). */
export type Manifest = Record<string, string[]>;

/** Searched after a body's own folders: the game itself, then its three packs of pictures, as it loaded them. */
const COMMON = ['Petz_4', 'Petz_4_Rez', 'Dogz_4_Rez', 'Catz_4_Rez'];

/** '\\art\\textures\\hair10.bmp' -> 'HAIR10' */
const bareName = (path: string): string => path.replaceAll('/', '\\').split('\\').pop()!.replace(/\.[^.]*$/, '').toUpperCase();
const without = (file: string): string => file.slice(0, file.lastIndexOf('.'));

const others = new WeakMap<Manifest, string[]>();
/** All other modules, for a name that is in none of the usual places. */
function othersOf(manifest: Manifest): string[] {
  let rest = others.get(manifest);
  if (!rest) others.set(manifest, rest = [...new Set(Object.keys(manifest).map((k) => k.split('/')[0]!))].sort().filter((m) => !COMMON.includes(m)));
  return rest;
}

/** The path of a texture: from the body's own folders first. */
export function findTextureFile(name: string, manifest: Manifest, own: readonly string[] = []): string {
  const wanted = bareName(name);
  for (const module of [...own, ...COMMON, ...othersOf(manifest)]) {
    const files = (manifest[`${module}/BMP`] ?? []).filter((f) => /\.bmp$/i.test(f));
    const file = files.find((f) => f === `${wanted}.bmp`) ?? files.find((f) => without(f).toUpperCase() === wanted);
    if (file) return `${module}/BMP/${file}`;
  }
  throw new Error(`texture not found: ${name}`);
}

/** A file of movements: [module, file], or null. */
export function findMovements(name: string, manifest: Manifest, own: readonly string[]): [module: string, file: string] | null {
  const wanted = bareName(name);
  for (const module of [...own, ...COMMON]) {
    const file = (manifest[`${module}/BHD`] ?? []).find((f) => without(f).toUpperCase() === wanted);
    if (file) return [module, file];
  }
  return null;
}
