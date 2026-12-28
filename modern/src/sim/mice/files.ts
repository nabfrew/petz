// What a mouse is made of: the files of the two mice and of the cockroach, which move alike, and how they are drawn.
import { PetDrawer } from '../draw/pet-drawer';
import { colourTables } from '../draw/drawer';
import { BallzBody } from '@/sim/body/ballz-body';
import { parseScp, type ScriptFile } from '@/sim/body/script-file';
import { DrawingMemory } from '@/sim/draw/scene';
import { Texture, readTexture } from '@/sim/draw/textures';
import { Description, fileText } from '@/sim/looks/description';
import { Looks } from '@/sim/looks/looks';
import { Variants } from '@/sim/looks/variants';
import { findTextureFile } from '../looks/art-files';

const FOLDER = 'Petz_4_Rez', LIBRARY = 'MOUSE';
/** The looks there are. Each builds on what MOUSE says. */
export type MouseLooks = 'MOUSE1' | 'MOUSE2' | 'COCKROACH';
const LOOKS: readonly MouseLooks[] = ['MOUSE1', 'MOUSE2', 'COCKROACH'];

/** What a mouse needs of its drawer (draw/pet-drawer.ts). */
export interface MouseDrawer {
  readonly xb: BallzBody;
  readonly L: { readonly defaultScales: readonly [size: number, balls: number] };
  rng: unknown;
  /** The session's outlines of balls. */
  tables: unknown;
  readonly dstate: { lines: unknown };
  drawInto(picture: unknown, state: unknown, at: readonly [number, number], eyes: unknown, tick: number, stacked: unknown): void;
}

export interface MiceFiles {
  readonly scripts: ScriptFile;
  frames(group: number): ArrayBuffer;
  /** A body that looks like that; the number decides what varies. */
  drawer(looks: MouseLooks, number: number): MouseDrawer;
}

type Io = { fetchBuf(path: string): Promise<ArrayBuffer>; fetchJson(path: string): Promise<any>; [more: string]: any };

const loaded = new WeakMap<Io, Promise<MiceFiles>>();
/** All of it ahead, since mice are made while the game runs. */
export function loadMiceFiles(io: Io): Promise<MiceFiles> {
  if (!loaded.has(io)) loaded.set(io, load(io));
  return loaded.get(io)!;
}

async function load(io: Io): Promise<MiceFiles> {
  const manifest = io.manifest ?? (io._manifest ??= await io.fetchJson('manifest.json'));
  const colours = colourTables(io.palette ?? (io._palette ??= await io.fetchJson('palette.json')));
  const texts = new Map<string, string>(), frames = new Map<number, ArrayBuffer>();
  for (const name of [...LOOKS, LIBRARY]) texts.set(name, fileText(await io.fetchBuf(`${FOLDER}/LNZ/${name}.lnz`)));
  const header = await io.fetchBuf(`${FOLDER}/BHD/${LIBRARY}.bhd`), balls = new DataView(header).getInt16(6, true);
  const scripts = parseScp(await io.fetchBuf(`${FOLDER}/SCP/${LIBRARY}.scp`), `${LIBRARY}.scp`);
  for (const file of manifest[`${FOLDER}/BDT`] ?? []) {
    const group = new RegExp(`^${LIBRARY}(\\d+)\\.bdt$`, 'i').exec(file)?.[1];
    if (group) frames.set(Number(group), await io.fetchBuf(`${FOLDER}/BDT/${file}`));
  }

  const describe = (looks: MouseLooks, number: number): Looks => {
    const all = new Description(new Variants(number)), read = new Set<string>();
    for (let name: string | null = looks; name && !read.has(name);) {
      read.add(name);
      const next = all.read(texts.get(name)!, `${FOLDER}/LNZ/${name}.lnz`);
      name = next === null ? null : /([^\\/]*?)(?:\.lnz)?$/i.exec(next.trim())![1]!.toUpperCase();
    }
    return new Looks(all, balls).load();
  };

  const exe = io.exeTables ?? (io._exeTables ??= await io.fetchJson('exe_tables.json')), pictures = new Map<string, ReturnType<typeof readTexture> | null>();
  for (const name of LOOKS) {
    for (const { file } of describe(name, 1).textureList) {
      if (pictures.has(file)) continue;
      let path: string | null = null;
      try { path = findTextureFile(file, manifest, [FOLDER]); } catch { /* some are on no CD: without texture then, as pets are */ }
      pictures.set(file, path === null ? null : readTexture(await io.fetchBuf(path), colours.pal, colours.itable));
    }
  }

  return {
    scripts,
    frames: (group) => frames.get(group)!,
    drawer: (looks, number) => {
      const L = describe(looks, number), d = new PetDrawer();
      Object.assign(d, { io, lnzPath: `${FOLDER}/LNZ/${looks}.lnz`, breed: null, L, library: [FOLDER, LIBRARY], xb: new BallzBody(header, L),
        pal: colours.pal, itable: colours.itable, translate: colours.translate, dstate: new DrawingMemory() });
      d.textures = L.textureList.map((t) => { const p = pictures.get(t.file); return p ? new Texture(p, t.flag, t.p1, t.p2, [exe.remapA, exe.remapB]) : null; });
      d.rebuildScene();
      return d as MouseDrawer;
    },
  };
}
