// The files a start needs, in a few compressed packs instead of thousands of requests. Made by
// `npm run pack-data` (scripts/pack-data.mjs) into public/packs; without them, or with a broken one,
// every file is asked for by itself. No DOM here.

export const PACK_FORMAT = 1;

/** packs.json: small, and asked for anew at every start. */
export interface PackList {
  format: number;
  /** A fingerprint of all the game data, packed or not. */
  data: string;
  /** Names of files beside packs.json; they carry a fingerprint of their contents. */
  table: string;
  packs: { file: string; /** bytes to download */ size: number }[];
}

/** What the table says: where each packed file is, and which files a start asks for that do not exist. */
export interface PackTable {
  /** path -> [pack, offset, length] */
  files: Record<string, [number, number, number]>;
  absent: string[];
}

/** Null for anything but a list this version can read. */
export function readPackList(text: string): PackList | null {
  try {
    const l = JSON.parse(text) as PackList;
    return l.format === PACK_FORMAT && typeof l.data === 'string' && typeof l.table === 'string' && Array.isArray(l.packs) ? l : null;
  } catch { return null; }
}

/** Unpacks a gzip file; one that a server has already unpacked on the way is taken as it is. */
export async function unpack(bytes: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.slice().buffer;
  // (fails on a file that is cut short or whose checksum is wrong)
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export class Packs {
  private readonly absent: Set<string>;
  private readonly lengths: number[] = [];
  private open: (Promise<ArrayBuffer> | null)[];

  /** `load` brings a pack's contents, unpacked; the packs come in their order, `together` at a time. */
  constructor(private readonly table: PackTable, count: number, load: (pack: number) => Promise<ArrayBuffer>,
    private readonly onBroken: (pack: number, e: unknown) => void = () => {}, together = 3) {
    this.absent = new Set(table.absent);
    for (const [pack, at, length] of Object.values(table.files)) this.lengths[pack] = Math.max(this.lengths[pack] ?? 0, at + length);
    const settle: ((b: Promise<ArrayBuffer>) => void)[] = [];
    this.open = Array.from({ length: count }, (_, i) => new Promise<ArrayBuffer>((r) => { settle[i] = r; }));
    let next = 0;
    const bring = async (): Promise<void> => {
      while (next < count) {
        const i = next++;
        const pack = load(i).then((b) => {
          if (b.byteLength !== (this.lengths[i] ?? 0)) throw new Error(`${b.byteLength} bytes instead of ${this.lengths[i]}`);
          return b;
        });
        settle[i]!(pack);
        await pack.catch((e) => { this.onBroken(i, e); });
      }
    };
    for (let k = 0; k < together; k++) void bring();
  }

  /** The game asks for it, and it is not in the data. */
  isAbsent(path: string): boolean { return this.absent.has(path); }

  /** The file, its own copy; null when no pack (that works) has it. */
  async file(path: string): Promise<ArrayBuffer | null> {
    const place = Object.hasOwn(this.table.files, path) ? this.table.files[path] : undefined;
    const pack = place && this.open[place[0]];
    if (!pack) return null;
    try { return (await pack).slice(place[1], place[1] + place[2]); } catch { return null; }
  }

  /** The start is over: lets go of the packs' contents. */
  close(): void { this.open = []; }
}
