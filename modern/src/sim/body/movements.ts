// The movements a body has: those of its species, a breed's own, and now and then some that a toy brought. Their
// frames are numbered through. They are loaded in groups, when a frame is first asked for, and changed for the
// body's build (build.ts); when that changes, all is loaded anew.
import type { Looks } from '../looks/looks';
import { BallzHeader, checkBdt, readFrames, type Frame } from './ballz-files';
import { giveBuild } from './build';

/** Movements from one set of files. `dir` and `prefix`: where they are, for whoever loads them. */
export interface Library { readonly bhd: BallzHeader; /** The number of its first group: they are numbered through too. */ readonly g0: number; dir?: string; prefix?: string; /** Its groups, when it brings them itself. */ readonly files?: readonly ArrayBuffer[] }

export class Movements {
  /** The species' own first. */
  readonly libraries: Library[];
  private nextGroup: number;
  private ofBreed: Library | null = null;
  private borrowed: Library | null = null;
  /** Those given back last: a body that is still in the middle of such a movement plays it to the end. */
  private returned: Library | null = null;
  private readonly loaded = new Map<number, Frame>();
  /** The file of a group, which has to be at hand: set by whoever moves the body. */
  fileOf: (group: number) => ArrayBuffer = (group) => { throw new Error(`no movements of group ${group}`); };

  constructor(header: BallzHeader, private readonly looks: Looks) {
    this.libraries = [{ bhd: header, g0: 0 }];
    this.nextGroup = header.numGroups;
  }

  /** `name`: what a message calls the file. Throws for a file the game refuses. */
  private add(header: ArrayBuffer | null, place: Pick<Library, 'dir' | 'prefix' | 'files'>, name: string | null): Library {
    const { numBallz } = this.libraries[0]!.bhd;
    if (!header) throw new Error(name ?? '');
    const bhd = new BallzHeader(header, `${name === null ? '?' : fileStem(name)}.bhd`);
    if (bhd.numBallz !== numBallz) throw new Error(`numBallz ${bhd.numBallz} != ${numBallz}`);
    const library: Library = { bhd, g0: this.nextGroup, ...place };
    this.nextGroup += bhd.numGroups;
    this.libraries.push(library);
    return library;
  }

  private remove(library: Library | null): void {
    if (!library) return;
    this.libraries.splice(this.libraries.indexOf(library), 1);
    this.unload(library);
  }
  private unload(library: Library): void {
    for (let f = library.bhd.firstFrame; f < library.bhd.firstFrame + library.bhd.numFrames; f++) this.loaded.delete(f);
  }

  /** A breed's own. */
  addBreed(header: ArrayBuffer, place: { dir?: string; prefix?: string }): void {
    this.remove(this.ofBreed);
    this.ofBreed = null;
    this.ofBreed = this.add(header, place, null);
  }

  /** Those of a toy, for as long as the pet plays with it. */
  borrow(header: ArrayBuffer | null, files: readonly ArrayBuffer[], name: string): void {
    this.giveBack();
    this.borrowed = this.add(header, { files }, name);
    if (this.returned) this.unload(this.returned);
    this.returned = null;
  }
  giveBack(): void {
    if (!this.borrowed) return;
    this.libraries.splice(this.libraries.indexOf(this.borrowed), 1);
    this.returned = this.borrowed;
    this.borrowed = null;
  }
  isBorrowed(frame: number): boolean { return this.borrowed !== null && this.libraryOf(frame) === this.borrowed; }

  private libraryOf(frame: number, among: readonly Library[] = this.libraries): Library | undefined {
    return among.find(({ bhd }) => frame >= bhd.firstFrame && frame < bhd.firstFrame + bhd.numFrames);
  }
  has(frame: number): boolean { return this.libraryOf(frame) !== undefined; }

  frame(n: number): Frame {
    const known = this.loaded.get(n);
    if (known) return known;
    const library = this.libraryOf(n) ?? (this.returned ? this.libraryOf(n, [this.returned]) : undefined);
    if (!library) throw new Error(`frame ${n} in none of the movements`);
    const { bhd, g0, files } = library, group = bhd.groupOf(n - bhd.firstFrame), file = files?.[group] ?? this.fileOf(g0 + group);
    if (!files) checkBdt(file);                            // (what a toy brings may be of the version before: its frames are written the same way)
    const frames = readFrames(file, bhd, group);
    giveBuild(frames, this.looks, bhd.numBallz);
    const first = bhd.firstFrame + (group ? bhd.groupEnd[group - 1]! : 0);
    frames.forEach((frame, i) => this.loaded.set(first + i, frame));
    return this.loaded.get(n)!;
  }

  /** The build has changed. */
  forget(): void { this.loaded.clear(); }

  /** By how much more the body is turned in frame a than in b; 0 if that cannot be said. */
  turnBetween(a: number, b: number): number {
    const from = this.frame(b).facing, to = this.frame(a).facing;
    return from == null || to == null ? 0 : to - from;
  }
}

const fileStem = (path: string): string => path.replaceAll('/', '\\').split('\\').pop()!.replace(/\.[^.]*$/, '');
