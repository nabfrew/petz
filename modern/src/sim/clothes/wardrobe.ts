// All garments that are loaded, by their names. Pets put them on inside a frame, so whatever a scene or a pet could
// need is loaded before.
import { artOf, colourTables, type ArtIo, type ColourTables, type LooseIo } from '../draw/drawer';
import { Texture, readTexture } from '../draw/textures';
import { findTextureFile } from '../looks/art-files';
import { Kind } from '../looks/body-parts';
import { fileText } from '../looks/description';
import type { TextureUse } from '../looks/looks';
import { toyBase, toyDir } from '../stage/scene-file';
import { readGarments, type Garment } from './garment';

/** What the game's modules say about a garment that lies about. */
interface AsToy { kind: 'Flat' | 'More'; adj: [attr: number, base: number, spread: number | null][] }

export class Kit {
  private readonly garments = new Map<number, Garment[]>();
  constructor(readonly name: string, readonly asToy: AsToy, private readonly text: string, readonly path: string, private readonly artOf: (use: TextureUse) => Texture | null) {}
  /** How it is worn by one kind of pet: one garment, or one for each foot. */
  for(kind: number): Garment[] {
    let garments = this.garments.get(kind);
    if (!garments) this.garments.set(kind, garments = readGarments(this.text, this.path, kind, this.artOf));
    return garments;
  }
}

const kits = new Map<string, Kit>();
const loading = new Map<string, Promise<Kit>>();
let table: Promise<Record<string, AsToy>> | null = null;
const colours = new WeakMap<object, ColourTables>();

export const kitOf = (name: string): Kit | undefined => kits.get(name);

export function loadGarment(io: LooseIo, name: string): Promise<Kit> {
  let kit = loading.get(name);
  if (!kit) {
    loading.set(name, kit = load(io, name));
    kit.catch(() => { loading.delete(name); });
  }
  return kit;
}

async function load(io: LooseIo, name: string): Promise<Kit> {
  table ??= io.fetchJson!('clothes.json');
  const art = await artOf(io), base = await toyBase(io, name), dir = toyDir(name);
  const text = fileText(await io.fetchBuf(`${dir}/CLZ/${base.toUpperCase()}.bin`)), path = `\\Art\\Sprites\\Toyz\\${base}\\${base}.clz`;
  const textures = new Map<string, (use: TextureUse) => Texture>();
  for (const [file] of text.matchAll(/[^\s",;]+\.bmp/gi)) {
    if (textures.has(file.toLowerCase())) continue;
    let found: string;
    try { found = findTextureFile(file, art.manifest, [dir]); } catch { continue; }          // (it is worn without)
    textures.set(file.toLowerCase(), textureFrom(await io.fetchBuf(found), art));
  }
  const kit = new Kit(name, (await table)[name]!, text, path, (use) => textures.get(use.file.toLowerCase())?.(use) ?? null);
  kits.set(name, kit);
  return kit;
}

function textureFrom(bytes: ArrayBuffer, { palette, exeTables: { remapA, remapB } }: ArtIo): (use: TextureUse) => Texture {
  let tables = colours.get(palette);
  if (!tables) colours.set(palette, tables = colourTables(palette));
  const file = readTexture(bytes, tables.pal, tables.itable);
  return ({ flag, p1, p2 }) => new Texture(file, flag, p1, p2, [remapA, remapB]);
}

/** For the kinds of pets; what lies about is a dog's. */
export const ofDog = (kit: Kit): Garment[] => kit.for(Kind.Dog);
