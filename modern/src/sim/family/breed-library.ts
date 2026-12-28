// What the breeds look like, as the files of the game say, kept at hand: a litter is made, and a new pet gets its
// genes, in the middle of a frame.
import { readRawFrame, BallzHeader, ballSizes } from '../body/ballz-files';
import { Kind } from '../looks/body-parts';
import { FileIndex, fileText, readDescription, type Description } from '../looks/description';
import { wholeNumber } from '../looks/line-reader';
import { Looks } from '../looks/looks';
import { looksFile } from '../looks/breeds';
import { Chosen, Noted, Variants, type Choices, type ChosenVariants } from '../looks/variants';
import type { Ancestor, Skeleton } from './mix-looks';
import type { Palette } from './looks-genes';

type Manifest = Record<string, string[]>;
export interface Files {
  fetchBuf(path: string): Promise<ArrayBuffer>;
  fetchJson(path: string): Promise<any>;
  readonly manifest?: Manifest;
  readonly palette?: number[][];
}

const SKELETONS = [[Kind.Cat, 'Catz_4_Rez', 'CAT'], [Kind.Dog, 'Dogz_4_Rez', 'DOG']] as const;
const folderOf = (path: string): string => path.slice(0, path.lastIndexOf('/'));
/** 'Catz/Calico/LNZ/CA.lnz' -> 'Catz/Calico' */
const breedOf = (path: string): string => folderOf(folderOf(path));
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** The file of that name in a folder, however it is spelt. */
function fileIn(manifest: Manifest, folder: string, name: string): string | null {
  const file = manifest[folder]?.find((f) => f.toUpperCase() === name.toUpperCase());
  return file === undefined ? null : `${folder}/${file}`;
}

async function loadSkeleton(io: Files, manifest: Manifest, folder: string, name: string): Promise<Skeleton | null> {
  const file = fileIn(manifest, `${folder}/BHD`, `${name}.bhd`);
  if (file === null) return null;
  const data = await io.fetchBuf(file), header = new BallzHeader(data, file), frame = header.unk10 | 0;
  if (frame < 0) return null;
  const frames = fileIn(manifest, `${folder}/BDT`, `${name}${header.groupOf(header.firstFrame + frame)}.bdt`);
  if (frames === null) return null;
  const { balls } = readRawFrame(await io.fetchBuf(frames), header.frameOffset[header.firstFrame + frame]!, header.numBallz);
  return { sizes: ballSizes(data, header.numBallz), standing: balls.map(({ x, y, z }) => [x, y, z] as const) };
}

/** A purebred pet that others come from, or that is one itself. */
export interface AncestorName {
  /** Its breed: 'Catz/Calico'. */
  readonly module: string;
  /** Together with the breed it says which one: genes name it by the two. */
  readonly number: number;
}

export class BreedLibrary {
  /** The variants of those that came with pets' files, or were written into one. All others have those of their number. */
  private readonly known = new Map<string, ChosenVariants>();

  private constructor(private readonly manifest: Manifest, readonly palette: Palette, private readonly texts: ReadonlyMap<string, string>,
    /** By the file of a skeleton: how many balls it has. */
    private readonly ballCounts: ReadonlyMap<string, number>, private readonly skeletons: ReadonlyMap<number, Skeleton>) {}

  static async load(io: Files): Promise<BreedLibrary> {
    const manifest: Manifest = io.manifest ?? await io.fetchJson('manifest.json'), palette: number[][] = io.palette ?? await io.fetchJson('palette.json');
    const paths = Object.entries(manifest).filter(([folder]) => /^(Catz|Dogz|Catz_4_Rez|Dogz_4_Rez|Petz_4|Petz_4_Rez)\/(.*\/)?(LNZ|BHD)$/.test(folder)).flatMap(([folder, files]) => files.map((f) => `${folder}/${f}`));
    const all = async <T>(kind: RegExp, read: (data: ArrayBuffer) => T): Promise<Map<string, T>> =>
      new Map(await Promise.all(paths.filter((p) => kind.test(p)).map(async (p) => [p, read(await io.fetchBuf(p))] as const)));
    const [texts, counts, skeletons] = await Promise.all([all(/\.lnz$/i, fileText), all(/\.bhd$/i, (data) => new DataView(data).getInt16(6, true)),
      Promise.all(SKELETONS.map(async ([kind, folder, name]) => [kind, await loadSkeleton(io, manifest, folder, name)] as const))]);
    return new BreedLibrary(manifest, palette, texts, counts, new Map(skeletons.flatMap(([kind, s]) => (s ? [[kind, s] as const] : []))));
  }

  skeleton(kind: Kind.Cat | Kind.Dog): Skeleton {
    const s = this.skeletons.get(kind);
    if (!s) throw new Error(`the skeleton of a ${kind === Kind.Dog ? 'dog' : 'cat'} is missing`);
    return s;
  }

  /** A few breeds have a file of their own for this, RAW_..., with looks that a pet of the breed on the screen has not. */
  forGenes(path: string): string { return fileIn(this.manifest, folderOf(path), `RAW_${nameOf(path)}`) ?? path; }

  /** A pet's file says which variants an ancestor has. */
  learn({ module, number }: AncestorName, variants: ChosenVariants): void { this.known.set(`${module} ${number}`, variants); }
  choices({ module, number }: AncestorName): Choices { const known = this.known.get(`${module} ${number}`); return known ? new Chosen(known) : new Variants(number); }

  /** To be written down. */
  variantsOf(ancestor: AncestorName): ChosenVariants {
    const known = this.known.get(`${ancestor.module} ${ancestor.number}`), plain = looksFile(ancestor.module);
    if (known || plain === null) return known ?? { letters: {}, places: {} };
    const noted = new Noted(ancestor.number), read = new Set<string>();
    // its own looks, and those its genes are taken from, grown up and young
    for (const file of [plain, this.forGenes(plain)]) {
      const young = this.nameOfYoung(file, this.description(file, noted).firstLine('[Little one]') ?? '');
      for (const path of [young, this.forGenes(young)]) if (!read.has(path)) { read.add(path); this.description(path, noted); }
    }
    this.learn(ancestor, noted.variants);
    return noted.variants;
  }

  private description(path: string, choices: Choices): Description {
    return readDescription(path, choices, FileIndex.of(this.manifest), (p) => {
      const text = this.texts.get(p);
      if (text === undefined) throw new Error(`${p} is not among the breeds' files`);
      return text;
    });
  }
  private read(path: string, choices: Choices): Looks { const d = this.description(path, choices); return new Looks(d, this.ballCount(d)).load(); }

  looks(path: string, number: number): Looks { return this.read(path, this.choices({ module: breedOf(path), number })); }

  /** How a purebred looks when it is grown up, and when it is small: as the game shows it, which for a few is not what its genes say. */
  own({ module, number }: AncestorName): [grown: Looks, young: Looks] | null {
    const file = looksFile(module);
    if (file === null) return null;
    const grown = this.looks(file, number);
    return [grown, this.looks(this.nameOfYoung(file, grown.littleOne), number)];
  }

  ancestor(path: string, number: number): Ancestor { return { file: path, number, looks: this.looks(path, number) }; }

  /** The same pet when it was young. */
  young({ file, number, looks }: Ancestor): Ancestor {
    return this.ancestor(this.forGenes(this.nameOfYoung(file, looks.littleOne)), number);
  }
  private nameOfYoung(file: string, littleOne: string): string {
    const name = littleOne.split(/[\\/]/).pop()!.trim();
    return (name ? fileIn(this.manifest, folderOf(file), name) : null) ?? file;
  }

  /** That of the skeleton with the name of one of its files, or that of a cat or dog. */
  private ballCount(d: Description): number {
    const files = FileIndex.of(this.manifest).index, count = (name: string): number | undefined => this.ballCounts.get(files.get(`${name}.BHD`)?.[0] ?? '');
    for (const path of d.chain) {
      const own = count(nameOf(path).replace(/\.[^.]*$/, '').toUpperCase());
      if (own !== undefined) return own;
    }
    const kind = wholeNumber(d.firstLine('[Species]') ?? '0'), from = d.chain.join(' ').toUpperCase();
    const name = { [Kind.Cat]: 'CAT', [Kind.Dog]: 'DOG' }[kind] ?? (from.includes('CATZ') ? 'CAT' : from.includes('DOGZ') ? 'DOG' : null);
    return (name === null ? undefined : count(name)) ?? -1;
  }
}
