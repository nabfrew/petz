// The tips: a line of advice about what the player has just done, or taken in the hand. They are in files that come
// with each toy, breed and visitor. Whoever has something to say leaves it here; the bar at the bottom of the screen
// (tips-bar.ts) shows it when it gets to it. Only the last one waits.
import { isOn, type Fixes } from '@/core/fixes';
import { toyBase, toyDir } from '../stage/scene-file';
import type { TipsBar } from './tips-bar';

export interface Tip {
  readonly text: string;
  /** 0: it is a text. A broken line has something else here, and is never shown. */
  readonly kind: number;
  /** Which edition of the game it is for, which species and which places (see TipsBar). -1: for none. */
  readonly edition: number;
  readonly species: number;
  readonly place: number;
  /** One time in so many its turn is taken. */
  readonly oneIn: number;
  /** How long it stays, in frames. */
  readonly frames: number;
}

type Io = Parameters<typeof toyBase>[0] & { fetchBuf(path: string): Promise<ArrayBuffer> | ArrayBuffer };

// ---------------------------------------------------------------- the files

/** The numbers behind a text; what stands between is not used. */
const COUNT = 14, KIND = 0, EDITION = 1, SPECIES = 2, PLACE = 3, ONE_IN = 11, FRAMES = 12;

/**
 * A file: in each line the text, the name of a library (always X), and numbers, with tabs between them. What is missing
 * in a line is as in the one before.
 */
export function readTips(file: string, fixes: Fixes): Tip[] {
  const lines = file.split(/[\r\n]+/), tips: Tip[] = [], numbers = Array<number>(COUNT).fill(0);
  let text = '';
  // OB-230: a last line that does not end counts too
  if (!isOn(fixes, 'OB-230')) lines.pop();
  for (const line of lines) {
    if (!line) continue;
    const [, words, rest] = /^([^\t]+)(?:\s+(.*))?$/.exec(line) ?? [];
    if (words !== undefined) text = words;
    const [, library = '', behind = ''] = /^([^\t]+)(.*)$/.exec(rest ?? '') ?? [];
    let columns = behind;
    // OB-231: where the tab before the X is missing, the X is at the end of the text and a number in its place
    if (isOn(fixes, 'OB-231') && /^-?\d+$/.test(library)) {
      text = text.replace(/\s*X$/, '');
      columns = rest!;
    }
    for (let i = 0; i < COUNT; i++) {
      const found = /^\s*([+-]?\d+)/.exec(columns);
      if (!found) break;
      numbers[i] = Number(found[1]);
      columns = columns.slice(found[0].length);
    }
    tips.push({ text, kind: numbers[KIND]!, edition: numbers[EDITION]!, species: numbers[SPECIES]!, place: numbers[PLACE]!, oneIn: numbers[ONE_IN]!, frames: numbers[FRAMES]! });
  }
  return tips;
}

/** Read once, for all sessions that play by the same rules. */
const read = new WeakMap<object, Map<string, Promise<Tip[]>>>();
function tipsIn(io: Io, folder: string, name: string, fixes: Fixes): Promise<Tip[]> {
  const path = `${folder}/TXT/${name.toUpperCase()}.txt`, key = `${path} ${isOn(fixes, 'OB-230')} ${isOn(fixes, 'OB-231')}`;
  let known = read.get(io);
  if (!known) read.set(io, known = new Map());
  let tips = known.get(key);
  if (!tips) known.set(key, tips = Promise.resolve(io.fetchBuf(path)).then((bytes) => readTips(new TextDecoder('latin1').decode(bytes), fixes)));
  return tips;
}

export const globalTips = (io: Io, name: 'BCYCLE_GLOBAL' | 'BEVENT_GLOBAL', fixes: Fixes): Promise<Tip[]> => tipsIn(io, 'Petz_4_Rez', name, fixes);

/** What comes with a toy (a treat of a box, a seed's plant) and has tips of its own: their files, from 1 on. */
const PARTS: Readonly<Record<string, readonly string[]>> = {
  'Beef Treat Box': ['TREA_B1'], 'Bone Treat Box': ['TREA_O1'], 'Candy Hearts': ['TREA_H1'], 'Carnation Seeds': ['SEED_C2'], 'Carrot Seeds': ['SEED_C1'],
  Cheese: ['CRUM_C1'], 'Chicken Treat Box': ['TREA_C1'], 'Coal Bag': ['COAL_X1'], 'Cotton Candy Treat Box': ['TREA_C2'], 'Daisy Seeds': ['SEED_D1'],
  'Fish Treat Box': ['TREA_F1'], 'Healthy Treat Box': ['TREA_L1'], 'Olive Treat Dish': ['TREA_O2'], 'Paint Can': ['PBRU_X1'], 'Popcorn Treat Box': ['TREA_P1'],
  'Rose Seeds': ['SEED_R1'], Surprise: ['PLID_W1', 'BUBL_B1'], 'Tulip Seeds': ['SEED_T1'], 'Violet Seeds': ['SEED_V1'], 'Xmas Light Box': ['XMAS_L1'],
  'Xmas Ornament Box': ['XMAS_B1'], 'Yellow Cat Dancer': ['PPOM_Y1'],
};

/** Those of a toy, and of each thing that comes with it. */
export async function loadToyTips(io: Io, toy: string, fixes: Fixes): Promise<Tip[][]> {
  const folder = toyDir(toy), own = tipsIn(io, folder, `BEVENT_${await toyBase(io, toy)}`, fixes);
  return Promise.all([
    // (the boots of a visitor have theirs under a name spelt otherwise: none are found)
    folder.startsWith('Clothes/') ? own.catch(() => []) : own,
    ...(PARTS[toy] ?? []).map((part) => tipsIn(io, folder, `BEVENT_${part}`, fixes)),
  ]);
}

/** Those of the breeds, by their folders, and of mixed cats and dogs. */
export async function loadBreedTips(io: Io, manifest: Readonly<Record<string, readonly string[]>>, fixes: Fixes): Promise<Map<string, Tip[]>> {
  const folders = Object.keys(manifest).filter((folder) => /^(Catz|Dogz)\/[^/]+\/TXT$/.test(folder));
  const breeds = await Promise.all(folders.map(async (folder): Promise<[string, Tip[]][]> => {
    const file = manifest[folder]!.find((name) => name.startsWith('BEVENT_')), breed = folder.slice(0, -'/TXT'.length);
    return file ? [[breed, await tipsIn(io, breed, file.replace(/\.txt$/, ''), fixes)]] : [];
  }));
  const mixed = async (kind: 'cat' | 'dog', folder: string): Promise<[string, Tip[]][]> =>
    (manifest[`${folder}/TXT`] ? [[kind, await tipsIn(io, folder, `BEVENT_${kind.toUpperCase()}_MIXED`, fixes)]] : []);
  return new Map([...await mixed('cat', 'Catz_4_Rez'), ...await mixed('dog', 'Dogz_4_Rez'), ...breeds.flat()]);
}

// ---------------------------------------------------------------- who has something to say

/** A room or the session. Without a session (in tests) nobody listens. */
type Whose = object | null | undefined;
interface HasBar { readonly banner?: TipsBar | null; readonly session?: { readonly banner?: TipsBar | null } | null }
const barOf = (whose: Whose): TipsBar | null => ((whose as HasBar | null | undefined)?.session ?? whose as HasBar | null | undefined)?.banner ?? null;

export function tell(whose: Whose, tips: readonly Tip[], i = 0): void {
  const bar = barOf(whose), tip = tips[i] ?? null;
  if (bar && (!tip || bar.isHere(tip))) bar.waiting = tip;
}
/** One of the game's own, by its place in their file. */
export function tellGlobal(whose: Whose, i: number): void {
  const bar = barOf(whose);
  if (bar) bar.waiting = bar.global[i] ?? null;
}

interface WithTips { toyKit?: { get(toy: string): unknown }; session?: { kitOf?(toy: string): unknown } | null | undefined }
interface TipsToy { readonly toy: string; readonly cls?: number | null }
export function tipsOfToy(run: object, t: object): readonly Tip[] {
  const { toy, cls } = t as TipsToy, { toyKit, session } = run as WithTips;
  return ((toyKit?.get(toy) ?? session?.kitOf?.(toy)) as { bevents: Tip[][] }).bevents[cls ?? 0] ?? [];
}
export function tellOfToy(run: object, t: object, i = 0): void {
  if (!barOf(run)) return;
  const tips = tipsOfToy(run, t);
  if (tips.length) tell(run, i === 0 ? barOf(run)!.suited(tips) : tips, i);
}

interface TipsPet {
  /** A visitor has its own. */
  readonly bevents?: readonly Tip[];
  readonly petzinfo?: { readonly saved?: { readonly ancestry?: { readonly flags: number } | null } | null } | null;
  readonly module?: string | null;
  readonly pet: { readonly run: object; readonly drawer: { readonly breed: string } };
}
/** Of one breed only, as every new pet is. */
export const isPurebred = (b: object): boolean => { const ancestry = (b as TipsPet).petzinfo?.saved?.ancestry ?? null; return ancestry === null || (ancestry.flags & 1) !== 0; };
/** What there is to say about a pet: about its breed, or that it is a mixed one. */
export function tipsOfPet(b: object): readonly (Tip | null)[] | undefined {
  const { bevents, module, pet } = b as TipsPet;
  if (bevents) return bevents;
  const breeds = barOf(pet.run)?.breeds, pure = isPurebred(b), breed = module ?? pet.drawer.breed;
  if (!breeds) return Array<null>(pure ? 1 : 4).fill(null);
  return breeds.get(pure ? breed : breed.startsWith('Catz') ? 'cat' : 'dog');
}

