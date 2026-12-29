// The files that say what a body looks like (.lnz, and .clz for garments): sections of lines under a
// "[Heading]", with variants to choose from. A file can leave sections out and name another in its
// place ("[Default Linez File]"), which in turn can name one.
import { wholeNumber } from './line-reader';
import type { Choices, Chooser } from './variants';

const NEXT_FILE = '[Default Linez File]';

const texts = new WeakMap<ArrayBuffer, string>();
/** A file's text without the carriage returns. */
export function fileText(file: ArrayBuffer): string {
  let text = texts.get(file);
  if (text === undefined) texts.set(file, text = readText(file));
  return text;
}
function readText(file: ArrayBuffer): string {
  const bytes = new Uint8Array(file), pieces: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) pieces.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  return pieces.join('').replace(/\r/g, '');
}

function withoutComment(line: string): string {
  const at = line.search(/\/\/|;/);
  return at < 0 ? line : line.slice(0, at).trimEnd();
}

/** Tells for each line whether it belongs to the variants that are chosen. */
class Chosen {
  /** The variant the lines are of, 0 outside a block. */
  private variant = 0;
  private wanted = 0;
  constructor(private readonly choose: Chooser) {}

  /** A line that begins with "#": the head of a block or of its next variant, or "##", its end. */
  mark(line: string): void {
    const head = /^#\s*(\d+)(?:\.(.))?/.exec(line);
    if (!head) this.variant = 0;
    else {
      const count = wholeNumber(head[1]!);
      if (!this.variant) this.wanted = this.choose({ count, mark: head[2] ?? '' });
      this.variant = count;
    }
  }

  get isIn(): boolean { return !this.variant || this.variant === this.wanted; }
}

/** A body's or a garment's description, with the variants chosen. */
export class Description {
  private readonly sections = new Map<string, string[]>();
  /** The files it was read from. */
  readonly chain: string[] = [];
  /** The garments the files name in any variant (clothes/labels.ts loads them). */
  clothesNamed?: Set<string>;

  constructor(private readonly variants: Choices) {}

  /** Adds a file: only the sections that no file before it has. Returns the name of the file that goes on, or null. */
  read(text: string, path: string): string | null {
    this.chain.push(path);
    const chosen = new Chosen(this.variants.forFile(path));
    let next: string | null = null, heading: string | null = null, section: string[] | null = null;
    for (const whole of text.split('\n')) {
      const line = whole.trimStart();
      if (line.startsWith(';') || line.startsWith('//')) continue;
      if (line === '') heading = null;                       // (an empty line ends a section)
      else if (line.startsWith('[')) {
        heading = line.slice(0, line.indexOf(']') + 1);
        section = null;
        if (heading !== NEXT_FILE && !this.sections.has(heading)) this.sections.set(heading, section = []);
      } else if (heading !== null) {
        if (line.startsWith('#')) chosen.mark(line);
        else if (!chosen.isIn) continue;
        else if (heading === NEXT_FILE) next ??= line;
        else section?.push(withoutComment(line));
      }
    }
    return next;
  }

  has(heading: string): boolean { return this.sections.has(heading); }
  lines(heading: string): readonly string[] { return this.sections.get(heading) ?? []; }
  firstLine(heading: string): string | null { return this.lines(heading)[0] ?? null; }
}

/** Finds data files by their name alone, as the original did: the folders in its paths are those of its makers. */
export class FileIndex {
  private static readonly known = new WeakMap<object, FileIndex>();
  /** NAME.EXT -> where files of that name are. */
  readonly index = new Map<string, string[]>();

  constructor(manifest: Record<string, string[]>) {
    for (const path of Object.entries(manifest).flatMap(([dir, files]) => files.map((f) => `${dir}/${f}`)).sort()) {
      const name = path.slice(path.lastIndexOf('/') + 1).toUpperCase(), same = this.index.get(name);
      if (same) same.push(path); else this.index.set(name, [path]);
    }
  }

  static of(manifest: Record<string, string[]>): FileIndex {
    let i = FileIndex.known.get(manifest);
    if (!i) FileIndex.known.set(manifest, i = new FileIndex(manifest));
    return i;
  }

  /** The file, and all others of its name after it: first from the folder of the file that names it, then those the species share. */
  find(name: string, namedIn: string): [first: string | null, all: string[]] {
    const folder = (p: string): string => p.slice(0, p.lastIndexOf('/'));
    const bare = name.replaceAll('/', '\\').split('\\').pop()!.trim();
    const rank = (p: string): number => (folder(p) === folder(namedIn) ? 0 : p.includes('_Rez') ? 1 : 2);
    const all = [...(this.index.get((bare.includes('.') ? bare : `${bare}.lnz`).toUpperCase()) ?? [])].sort((a, b) => rank(a) - rank(b));
    return [all[0] ?? null, all];
  }
}

/** The files of a description, one after the other: takes each one's text and hears which is next. */
function* filesOf(d: Description, first: string, files: FileIndex): Generator<string, void, string> {
  const seen = new Set<string>();
  for (let path: string | null = first; path !== null && !seen.has(path.toUpperCase());) {
    seen.add(path.toUpperCase());
    const next: string | null = d.read(yield path, path);
    path = next === null ? null : files.find(next, path)[0];
  }
}

/** Reads a description with all the files it goes on in. */
export function readDescription(path: string, variants: Choices, files: FileIndex, textOf: (path: string) => string): Description {
  const d = new Description(variants), steps = filesOf(d, path, files);
  for (let step = steps.next(''); step.done !== true;) step = steps.next(textOf(step.value));
  return d;
}

/** The same with files that have to be fetched. */
export async function fetchDescription(path: string, variants: Choices, files: FileIndex, textOf: (path: string) => Promise<string>): Promise<Description> {
  const d = new Description(variants), steps = filesOf(d, path, files);
  for (let step = steps.next(''); step.done !== true;) step = steps.next(await textOf(step.value));
  return d;
}
