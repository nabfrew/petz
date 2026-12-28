// What is installed: the breeds, toys, clothes and scenes the game's data has, in the order the game lists them.

/** One of them. */
export interface Installed {
  readonly id: number;
  readonly name: string;
  /** (Of a scene, the name the Go To menu has for it.) */
  readonly breed: string;
  readonly display: string;
  /** 1 for dogs. */
  readonly dog: number;
  readonly flags: number;
  /** The folder of its files. */
  readonly module: string;
  /** Its four ages, where a breed has names of its own for them. */
  readonly ages?: string;
  /** What it is in its toy's file, for what comes with one. */
  readonly extra?: string;
}
type Io = { fetchJson(path: string): Promise<unknown>; fetchBuf(path: string): Promise<ArrayBuffer> };
type Manifest = Readonly<Record<string, readonly string[]>>;

/** As the game sorts names: capitals make no difference. */
export const plainName = (name: string): string => name.replace(/[A-Z]/g, (c) => c.toLowerCase());
const inOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const byName = (a: string, b: string): number => inOrder(plainName(a), plainName(b));

/** In a file's STRING table: what it is called, its breed, and how that is written if that is something else. */
const Text = { name: 1000, breed: 1001, display: 1004, ages: 1100 } as const;
/** It is a mix or comes from another game: last in the list. */
const OTHER = 8;

/** Its records: the thing itself, then what comes with it. */
function recordsOf(file: ArrayBuffer): { what: string; name: string; id: number; flags: number }[] {
  const LENGTH = 72, NAME = 32, v = new DataView(file), bytes = new Uint8Array(file);
  const text = (at: number): string => { let end = at; while (end < at + NAME && bytes[end]) end++; return String.fromCharCode(...bytes.subarray(at, end)); };
  return Array.from({ length: v.getUint32(0, true) }, (_, i) => {
    const at = 4 + LENGTH * i;
    return { what: text(at), name: text(at + NAME), id: v.getInt32(at + 2 * NAME, true), flags: v.getInt32(at + 2 * NAME + 4, true) };
  });
}

/** The texts of a program's STRING tables, by their numbers. */
export async function textsOf(io: Pick<Io, 'fetchBuf'>, manifest: Manifest, module: string): Promise<Map<number, string>> {
  const texts = new Map<number, string>();
  for (const file of manifest[`${module}/STRING`] ?? []) {
    for (const line of new TextDecoder().decode(await io.fetchBuf(`${module}/STRING/${file}`)).split(/\r?\n/)) {
      const [, id, text] = /^\s*(\d+)\s*\t(.*)$/.exec(line) ?? [];
      if (id) texts.set(Number(id), text!);
    }
  }
  return texts;
}

/** Which game the data comes from: 0 only Catz, 1 only Dogz, 2 both. Each was sold on a CD of its own. */
export function productOf(manifest: Readonly<Record<string, readonly string[]>>): 0 | 1 | 2 {
  const has = (kind: string): boolean => Object.keys(manifest).some((folder) => folder.startsWith(`${kind}/`) && folder.endsWith('/RCDATA'));
  return has('Catz') ? (has('Dogz') ? 2 : 0) : 1;
}

/** `product`: 0 only cats, 1 only dogs, 2 both. */
export class Downloads {
  readonly toyz: Installed[] = [];
  readonly petz: Installed[] = [];
  readonly areas: Installed[] = [];

  static async load(io: Io, product = 2): Promise<Downloads> {
    const all = new Downloads(), manifest = await io.fetchJson('manifest.json') as Manifest, { toyz, petz, areas } = all, RECORDS = '1003.bin';
    const modules = (folder: string): string[] =>
      Object.keys(manifest).filter((k) => k.startsWith(`${folder}/`) && k.endsWith('/RCDATA') && manifest[k]!.includes(RECORDS)).map((k) => k.slice(0, -'/RCDATA'.length)).sort();
    /** Adds it, unless another one has its number already; and gives what comes with it. */
    const add = async (list: Installed[], module: string, dog = 0): Promise<Installed[]> => {
      const [itself, ...more] = recordsOf(await io.fetchBuf(`${module}/RCDATA/${RECORDS}`)), texts = await textsOf(io, manifest, module), breed = texts.get(Text.breed) ?? '', ages = list === petz && texts.get(Text.ages);
      if (list.some((e) => e.id === itself!.id)) return [];
      list.push({ id: itself!.id, name: texts.get(Text.name) ?? '', breed, display: texts.get(Text.display) || breed, dog, flags: itself!.flags, module, ...(ages ? { ages } : {}) });
      return more.map(({ what, name, id, flags }) => ({ id, name, breed: name, display: name, dog: 0, flags, module, extra: what }));
    };
    for (const folder of ['Toyz', 'Clothes']) for (const m of modules(folder).sort((a, b) => byName(a.split('/')[1]!, b.split('/')[1]!))) toyz.push(...await add(toyz, m));
    if (product !== 0) for (const m of modules('Dogz')) await add(petz, m, 1);
    if (product !== 1) for (const m of modules('Catz')) await add(petz, m);
    for (const m of modules('Area')) await add(areas, m);
    areas.sort((a, b) => byName(a.name, b.name));
    petz.sort((a, b) => (a.flags & OTHER) - (b.flags & OTHER) || (a.flags & OTHER ? 0 : b.dog - a.dog) || byName(a.display, b.display));
    toyz.sort((a, b) => b.id - a.id);
    return all;
  }
}
