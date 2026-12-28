// The original's pet files ("Rex.pet"), read. Our own are another thing (pet-file.ts), and
// from-original.ts makes one of ours out of what is read. The other way go to-original.ts and original-writer.ts. The
// names are those of the faithful version's petfile.js.
import type { Letters } from '../family/letters';
import type { MedicalHistory } from '../family/medical';

/** Of the fourth game and the third; of the second, which has one block of numbers in the place of the rest. */
export const VERSION3 = 0x0acb0002, VERSION2 = 0x4d3;
export const V2_BLOCK = 0x81c4;

type Bytes = Uint8Array;

/** The head of a file: who the pet is. Texts have a fixed length, and end at the first 0. */
export interface Loadinfo {
  session_id: number; name: Letters; breed: Bytes; path: Bytes; pad306: Bytes; dll_index: number; id_30c: number; load_type: number; flags: number; version: number;
  loadinfo_checksum: number; petzinfo_checksum: number;
  /** (The second game's have none.) */
  guid: Bytes;
}
export interface OriginalLooks { linez_1e274: Bytes; linez_3c4e8: Bytes; u5a75c: number; clothing_specs: Bytes; clothing_list: [id: number, file: Bytes][] }
export interface OriginalGene { value: number; spread: number; bool: number; weight: number; b10: number; b11: number }
export interface OriginalTrait extends OriginalGene { offset: number; rate: number }
export interface OriginalGenome { a: OriginalGene[][]; b: OriginalGene[][] }
export interface Ancestry { guid: Bytes; name: Letters; breed: Bytes; adopter: Letters; /** Dates. */ adopted: number; born: number; /** Of how many generations something is known. */ generations: number; flags: number; parent0: Ancestry | null; parent1: Ancestry | null }
export interface OriginalMemory {
  sprite_keys: { indices: number[]; guid: Bytes; class: number }[]; goal_keys: { indices: number[]; goal: number }[]; values: number[]; timestamps: number[];
  affinities: { guid: Bytes; a: number[]; b: number[]; flag: number }[];
}
/** See SavedColours (draw/paint.ts). */
export interface OriginalPaint { isThere: number; unseen: number; lids: number; painted: Bytes; furs: number[]; balls: number[] }
type Lover = [guid: Bytes, time: number, more: number];
export interface Comment { text: Letters; /** When it was written. */ time: number }
export interface OriginalRecord {
  pod: Record<string, number> & { magic: Bytes; block_50: Bytes; biorhythms: number[]; u9bc: number; colors: OriginalPaint };
  thumb_ptr: number; lnz: OriginalLooks; female: number; neutered: number; dependent: number; vet: MedicalHistory; genome: OriginalGenome;
  pregnancy: { genome: OriginalGenome; lnz: OriginalLooks; ancestry: Ancestry; conceived: number; offspring_female: number } | null;
  sprite_attitudes: OriginalTrait[]; goal_attitudes: OriginalTrait[]; associations: OriginalMemory; i5bbf0: number; ancestry: Ancestry; text: Letters; comment: Comment; comments: Comment[];
  dependent_pet: OriginalRecord | null; i5bbbc: number; time_5bbc0: number; time_5bbc4: number; b5bbc8: number;
  records_5bbcc: Lover[]; records_5bbd8: Lover[]; records_5bbe4: Lover[];
}
export interface OriginalPet { loadinfo: Loadinfo; petzinfo: OriginalRecord | null; thumbs: Bytes[] }

export class Reader {
  private readonly bytes: Bytes;
  private readonly view: DataView;
  constructor(data: ArrayBuffer | Bytes, private at = 0) {
    this.bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
  }
  private take(n: number): number {
    if (n < 0 || this.at + n > this.bytes.length) throw new Error(`a pet's file ends at ${this.bytes.length}, but ${n} more bytes should be at ${this.at}`);
    this.at += n;
    return this.at - n;
  }
  get place(): number { return this.at; }
  get left(): number { return this.bytes.length - this.at; }
  raw(n: number): Bytes { const at = this.take(n); return this.bytes.slice(at, at + n); }
  u8(): number { return this.bytes[this.take(1)]!; }
  u16(): number { return this.view.getUint16(this.take(2), true); }
  s16(): number { return this.view.getInt16(this.take(2), true); }
  i32(): number { return this.view.getInt32(this.take(4), true); }
  u32(): number { return this.view.getUint32(this.take(4), true); }
  /** Up to the next 0, which is passed over. */
  text(): Bytes {
    const end = this.bytes.indexOf(0, this.at);
    if (end < 0) throw new Error('a text in a pet\'s file does not end');
    const text = this.bytes.slice(this.at, end);
    this.at = end + 1;
    return text;
  }
  /** As many as the number before them says; a negative one means none. */
  list<T>(one: () => T): T[] { const n = this.i32(), out: T[] = []; for (let i = 0; i < n; i++) out.push(one()); return out; }
  /** A text or picture after its length. */
  counted(): Bytes { const n = this.i32(); return n > 0 ? this.raw(n) : new Uint8Array(0); }
}

/** Words that stand between the parts of a file, so that a reader notices when it is lost. */
export const LANDMARK = 'p.f.magicpetzIII\0', AFTER_MEMORY = 'PfMaGiCpEtZIII\0', FILE_END = 'PFMAGICPETZIII\0', LOOKS_END = 0x03bbccaa;
function passLandmark(r: Reader, word: string): void {
  if (String.fromCharCode(...r.raw(word.length)) !== word) throw new Error(`a pet's file is not as it should be before ${r.place}`);
}

export function readLoadinfo(data: ArrayBuffer | Bytes | Reader): Loadinfo {
  const r = data instanceof Reader ? data : new Reader(data);
  const li: Loadinfo = { session_id: r.s16(), name: r.raw(256), breed: r.raw(256), path: r.raw(260), pad306: r.raw(2), dll_index: r.i32(), id_30c: r.i32(), load_type: r.i32(), flags: r.u32(),
    version: r.u32(), loadinfo_checksum: r.u16(), petzinfo_checksum: r.u16(), guid: undefined as never };
  if (li.version === VERSION3) li.guid = r.raw(16);
  return li;
}

/** By their places in the original's memory, where nobody knows what they are. */
export const NUMBERS = ['flag_04', 'f08', 'f0c', 'f10', 'f14', 'f18', 'neglect_limit', 'f24', 'runaway_limit', 'flag_2c', 'time_30', 'time_34', 'time_38', 'time_3c', 'time_40', 'time_44', 'time_saved', 'f4c'];
const TRICK_BYTES = 0x960, NEEDS = 9, CLOTHES_BYTES = 0xd04;
const times = <T>(n: number, one: () => T): T[] => Array.from({ length: n }, one);

const paint = (r: Reader): OriginalPaint => ({ isThere: r.u8(), unseen: r.u8(), lids: r.u32(), painted: r.counted(), furs: r.list(() => r.u32()), balls: r.list(() => r.u32()) });
const numbers = (r: Reader): OriginalRecord['pod'] => ({
  magic: r.raw(LANDMARK.length), ...Object.fromEntries(NUMBERS.map((name) => [name, name.startsWith('flag') ? r.u8() : r.i32()])),
  block_50: r.raw(TRICK_BYTES), biorhythms: times(NEEDS, () => r.i32()), u9bc: r.u32(), colors: paint(r),
}) as OriginalRecord['pod'];
function description(r: Reader): Bytes {
  const text = r.text();
  if (r.u32() !== LOOKS_END) throw new Error('the looks in a pet\'s file do not end where they should');
  return text;
}
const looks = (r: Reader): OriginalLooks => ({ linez_1e274: description(r), linez_3c4e8: description(r), u5a75c: r.u32(), clothing_specs: r.raw(CLOTHES_BYTES),
  clothing_list: r.list(() => [r.s16(), r.counted()]) });
const history = (r: Reader): MedicalHistory => ({ records: r.list(() => ({ tag: r.raw(4), kept: r.i32(), times: r.list(() => r.i32()), values: r.list(() => r.i32()) })),
  biorhythms: r.list(() => ({ values: times(NEEDS, () => r.i32()), time: r.i32() })) });
const gene = (r: Reader): OriginalGene => ({ value: r.i32(), spread: r.i32(), bool: r.u8(), weight: r.i32(), b10: r.u8(), b11: r.u8() });
const trait = (r: Reader): OriginalTrait => ({ ...gene(r), offset: r.i32(), rate: r.i32() });
const genome = (r: Reader): OriginalGenome => { const set = (): OriginalGene[][] => times(3, () => r.list(() => gene(r))); return { a: set(), b: set() }; };
const memory = (r: Reader): OriginalMemory => ({
  sprite_keys: r.list(() => ({ indices: r.list(() => r.i32()), guid: r.raw(16), class: r.u16() })), goal_keys: r.list(() => ({ indices: r.list(() => r.i32()), goal: r.u16() })),
  values: r.list(() => r.i32()), timestamps: r.list(() => r.i32()), affinities: r.list(() => ({ guid: r.raw(16), a: [r.i32(), r.i32()], b: [r.i32(), r.i32()], flag: r.u8() })),
});
const ancestry = (r: Reader): Ancestry => ({ guid: r.raw(16), name: r.counted(), breed: r.counted(), adopter: r.counted(), adopted: r.i32(), born: r.i32(), generations: r.i32(), flags: r.u8(),
  parent0: r.u8() ? ancestry(r) : null, parent1: r.u8() ? ancestry(r) : null });
const comment = (r: Reader): Comment => ({ text: r.counted(), time: r.i32() });
const lover = (r: Reader): Lover => [r.raw(16), r.i32(), r.i32()];

/** All that is known of a pet; with a baby that she looks after all that is known of that. */
function record(r: Reader): OriginalRecord {
  const pod = numbers(r), thumb_ptr = r.u32();
  passLandmark(r, LANDMARK);
  const lnz = looks(r);
  passLandmark(r, LANDMARK);
  const female = r.u8(), neutered = r.u8(), dependent = r.u8(), isExpecting = r.u8();
  const head = { pod, thumb_ptr, lnz, female, neutered, dependent, vet: history(r), genome: genome(r),
    pregnancy: isExpecting ? { genome: genome(r), lnz: looks(r), ancestry: ancestry(r), conceived: r.i32(), offspring_female: r.u8() } : null };
  passLandmark(r, LANDMARK);
  const mind = { sprite_attitudes: r.list(() => trait(r)), goal_attitudes: r.list(() => trait(r)), associations: memory(r) };
  passLandmark(r, AFTER_MEMORY);
  return { ...head, ...mind, i5bbf0: r.i32(), ancestry: ancestry(r), text: r.counted(), comment: comment(r), comments: r.list(() => comment(r)), dependent_pet: r.u8() ? record(r) : null,
    i5bbbc: r.i32(), time_5bbc0: r.i32(), time_5bbc4: r.i32(), b5bbc8: r.u8(), records_5bbcc: r.list(() => lover(r)), records_5bbd8: r.list(() => lover(r)), records_5bbe4: r.list(() => lover(r)) };
}

/** A picture, as a bitmap without the head that a file would have. */
export const xdibIn = (r: Reader): Bytes => r.counted();

/** What the bytes of a record add up to: a file says at its head what they should. */
const sums = new WeakMap<OriginalRecord, number>();
export const checksum = (bytes: Letters): number => { let sum = 0; for (const b of bytes) sum += b; return sum & 0xffff; };

export function readPet(data: ArrayBuffer | Bytes): OriginalPet {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data), r = new Reader(bytes), loadinfo = readLoadinfo(r);
  let petzinfo: OriginalRecord | null = null;
  if (loadinfo.version === VERSION2) r.raw(V2_BLOCK);
  else {
    const from = r.place;
    petzinfo = record(r);
    sums.set(petzinfo, checksum(bytes.subarray(from, r.place)));
    r.raw(FILE_END.length);
  }
  const thumbs: Bytes[] = [];
  // (hers, and her baby's)
  for (let i = petzinfo?.dependent_pet ? 2 : 1; i > 0 && r.left >= 4; i--) thumbs.push(xdibIn(r));
  return { loadinfo, petzinfo, thumbs };
}

/** Of a record as it was read. */
export const petzinfoChecksum = (petzinfo: OriginalRecord): number => sums.get(petzinfo) ?? -1;
export function loadinfoChecksum(li: Loadinfo): number {
  const both = (n: number, size: number): number => { let sum = 0; for (let i = 0; i < size; i++) sum += (n >>> (8 * i)) & 0xff; return sum; };
  return ([li.name, li.breed, li.path, li.pad306, ...(li.version === VERSION3 ? [li.guid] : [])].reduce((sum, bytes) => sum + checksum(bytes), 0)
    + both(li.session_id, 2) + both(li.petzinfo_checksum, 2) + [li.dll_index, li.id_30c, li.load_type, li.flags, li.version].reduce((sum, n) => sum + both(n, 4), 0)) & 0xffff;
}
/** Is it whole? */
export const isWhole = ({ loadinfo, petzinfo }: OriginalPet): boolean =>
  loadinfoChecksum(loadinfo) === loadinfo.loadinfo_checksum && petzinfo !== null && petzinfoChecksum(petzinfo) === loadinfo.petzinfo_checksum;
