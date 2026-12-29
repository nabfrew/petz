// The files the animation scripts are in (SCP): a species' own, and a breed's, which replaces some of its
// actions and adds more. An action takes the body from one pose to another; it may have several scripts, one
// of which is picked each time.
import { Word } from './script-words';

export interface ScriptAction {
  id: number;
  fromPose: number;
  toPose: number;
  /** The ball that stays in place when another action breaks it off; -1: the usual one. */
  glue: number;
  /** It only leads from one pose to another: actions are joined with these. */
  isTransition: boolean;
  /** When two pets do something together: 0 this one goes first, 1 second, 3 it is nothing to do with another. */
  dialog: number;
  /** It came with a toy, for as long as the pet plays with that. */
  downloaded: boolean;
  scripts: readonly (readonly number[])[];
}

export interface ScriptFile {
  name: string;
  /** The number of poses, the pose a body starts in, the one that stands for any, and how many poses it adds as a toy's (those are numbered from 20000). */
  header: readonly number[];
  actions: readonly ScriptAction[];
}

const MAGIC = 'PFM_[V2.001] (c) 1997 PF. Magic, Inc. Lets not talk about me.';
/** The number of the first action that a breed or a toy adds without giving it a place of its own. */
export const FIRST_ADDED = 100000;

const read = new WeakMap<ArrayBuffer, ScriptFile>();
/** Nobody changes what is in it: all who play the same file share it. */
export function parseScp(file: ArrayBuffer, name = '?'): ScriptFile {
  let scripts = read.get(file);
  if (scripts?.name !== name) read.set(file, scripts = readScp(file, name));
  return scripts!;
}
function readScp(file: ArrayBuffer, name: string): ScriptFile {
  const v = new DataView(file);
  if (new TextDecoder('latin1').decode(new Uint8Array(file, 0, MAGIC.length + 1)) !== `${MAGIC}\0`) throw new Error(`${name}: bad magic`);
  const header = MAGIC.length + 1, first = header + 20, count = v.getInt32(header + 16, true), pool = first + 32 * count + 4;
  const word = (i: number): number => v.getInt32(pool + 4 * i, true);
  /** The scripts of an action lie one after another, each with its length in front and End behind. */
  const scripts = (at: number, n: number): number[][] => Array.from({ length: n }, () => {
    const words = [], next = at + word(at);
    for (let i = at + 1; word(i) !== Word.End; i++) words.push(word(i));
    at = next;
    return words;
  });
  return { name, header: [0, 4, 8, 12].map((k) => v.getInt32(header + k, true)), actions: Array.from({ length: count }, (_, i) => {
    const at = first + 32 * i;
    return { id: v.getInt32(at, true), fromPose: v.getInt32(at + 8, true), toPose: v.getInt32(at + 12, true), glue: v.getInt16(at + 16, true),
      isTransition: v.getInt16(at + 20, true) !== 0, dialog: v.getInt16(at + 22, true), downloaded: false,
      scripts: scripts(v.getInt32(at + 28, true), v.getInt32(at + 4, true)) };
  }) };
}

const merged = new WeakMap<ScriptFile, WeakMap<ScriptFile, ScriptFile>>();
/** A species' scripts with a breed's own. */
export function mergeScp(species: ScriptFile, breed: ScriptFile): ScriptFile {
  let ofSpecies = merged.get(species);
  if (!ofSpecies) merged.set(species, ofSpecies = new WeakMap());
  let both = ofSpecies.get(breed);
  if (!both) ofSpecies.set(breed, both = putTogether(species, breed));
  return both;
}
function putTogether(species: ScriptFile, breed: ScriptFile): ScriptFile {
  const actions = [...species.actions];
  for (const a of breed.actions) if (a.id < species.actions.length) actions[a.id] = a; else actions.push(a);
  return { name: `${species.name}+${breed.name}`, header: breed.header, actions };
}

/** The ways from pose to pose. */
export class Transitions {
  /** from -> [to, action], the poses in their order; and the other way round, to -> from. */
  private readonly out = new Map<number, [to: number, action: number][]>();
  private readonly into = new Map<number, number[]>();
  private readonly found = new Map<string, number[] | null>();

  constructor(actions: Iterable<readonly [number: number, action: ScriptAction]>) {
    for (const [i, a] of actions) {
      if (!a.isTransition || a.fromPose === a.toPose || this.step(a.fromPose, a.toPose) !== undefined) continue;
      this.out.set(a.fromPose, [...(this.out.get(a.fromPose) ?? []), [a.toPose, i]]);
      this.into.set(a.toPose, [...(this.into.get(a.toPose) ?? []), a.fromPose]);
    }
    for (const list of this.out.values()) list.sort((x, y) => x[0] - y[0]);
    for (const list of this.into.values()) list.sort((x, y) => x - y);
  }

  private from(pose: number): [to: number, action: number][] { return this.out.get(pose) ?? []; }
  private step(from: number, to: number): number | undefined { return this.from(from).find(([p]) => p === to)?.[1]; }

  /** The actions that lead from one pose to the other: as few as possible, at most five; null when that is not enough. */
  way(from: number, to: number): readonly number[] | null {
    const key = `${from},${to}`;
    let way = this.found.get(key);
    if (way === undefined) this.found.set(key, way = this.search(from, to));
    return way;
  }

  /** Among ways of the same length the choice is the original's: the first by first pose, then last, then those between. */
  private search(from: number, to: number): number[] | null {
    const direct = this.step(from, to);
    if (direct !== undefined) return [direct];
    for (const [p, a] of this.from(from)) { const b = this.step(p, to); if (b !== undefined) return [a, b]; }
    for (const [p, a] of this.from(from)) for (const [q, b] of this.from(p)) { const c = this.step(q, to); if (c !== undefined) return [a, b, c]; }
    const last = this.into.get(to) ?? [];
    for (const [p, a] of this.from(from)) for (const z of last) for (const [q, b] of this.from(p)) {
      const c = this.step(q, z);
      if (c !== undefined) return [a, b, c, this.step(z, to)!];
    }
    for (const [p, a] of this.from(from)) for (const z of last) for (const [q, b] of this.from(p)) for (const [r, c] of this.from(q)) {
      const d = this.step(r, z);
      if (d !== undefined) return [a, b, c, d, this.step(z, to)!];
    }
    return null;
  }
}

/** A script file made ready to play. Bodies with the same scripts share it. */
export class ScriptLibrary {
  readonly actions: readonly ScriptAction[];
  readonly startPose: number;
  readonly anyPose: number;
  readonly transitions: Transitions;

  private constructor(file: ScriptFile) {
    this.actions = file.actions;
    [, this.startPose, this.anyPose] = file.header as [number, number, number];
    this.transitions = new Transitions(file.actions.entries());
  }

  private static readonly made = new WeakMap<ScriptFile, ScriptLibrary>();
  static of(file: ScriptFile): ScriptLibrary {
    let lib = ScriptLibrary.made.get(file);
    if (!lib) ScriptLibrary.made.set(file, lib = new ScriptLibrary(file));
    return lib;
  }
}

const SPECIES: Record<number, [folder: string, name: string]> = { 1: ['Catz_4_Rez', 'CAT'], 2: ['Dogz_4_Rez', 'DOG'] };

/** The breed's script file that goes with its looks: 'Catz/Bunny/LNZ/BN.lnz' -> 'Catz/Bunny/SCP/BN.scp', or the only one there is. */
export function breedScpPath(lnzPath: string, manifest: Record<string, readonly string[]>): string | null {
  const folder = `${lnzPath.split('/').slice(0, -2).join('/')}/SCP`, stem = (f: string): string => f.split('/').pop()!.replace(/\.[^.]*$/, '').toUpperCase();
  const files = (manifest[folder] ?? []).filter((f) => /\.scp$/i.test(f)).sort();
  const own = files.find((f) => stem(f) === stem(lnzPath)) ?? (files.length === 1 ? files[0] : undefined);
  return own ? `${folder}/${own}` : null;
}

export interface ScriptSource { fetchBuf(path: string): Promise<ArrayBuffer>; manifest: Record<string, readonly string[]> }

/** The scripts of a pet: its species' and its breed's. `own` false: without the breed's. */
export async function loadScpFor(io: ScriptSource, lnzPath: string, species: number, own = true): Promise<ScriptFile> {
  const [folder, name] = SPECIES[species]!, breed = own ? breedScpPath(lnzPath, io.manifest) : null;
  const base = parseScp(await io.fetchBuf(`${folder}/SCP/${name}.scp`), `${name}.scp`);
  return breed ? mergeScp(base, parseScp(await io.fetchBuf(breed), breed.split('/').pop())) : base;
}
