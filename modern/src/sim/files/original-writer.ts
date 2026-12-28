// Writes a file of the original's fourth game ("Rex.pet"): what original-file.ts reads, in the same order, with the sums
// at its head by which the game knows that it is whole. What goes into it: to-original.ts.
import type { Letters } from '../family/letters';
import type { MedicalHistory } from '../family/medical';
import {
  AFTER_MEMORY, FILE_END, LANDMARK, LOOKS_END, NUMBERS, VERSION3, checksum, loadinfoChecksum,
  type Ancestry, type Comment, type Loadinfo, type OriginalGene, type OriginalGenome, type OriginalLooks, type OriginalMemory, type OriginalPaint, type OriginalPet, type OriginalRecord, type OriginalTrait,
} from './original-file';
import { latin1 } from './bytes';

type Bytes = Uint8Array;
/** A text of the player's: to-original.ts has seen to it that there is a byte for each letter. */
function inBytes(text: Letters): Bytes {
  if (text instanceof Uint16Array) throw new Error('a text has letters that the original does not have');
  return text;
}

class Writer {
  private bytes = new Uint8Array(1 << 16);
  private view = new DataView(this.bytes.buffer);
  private at = 0;
  private room(n: number): number {
    if (this.at + n > this.bytes.length) {
      const larger = new Uint8Array(Math.max(2 * this.bytes.length, this.at + n));
      larger.set(this.bytes);
      this.bytes = larger;
      this.view = new DataView(larger.buffer);
    }
    this.at += n;
    return this.at - n;
  }
  raw(b: Bytes): void { const at = this.room(b.length); this.bytes.set(b, at); }
  /** Exactly so many bytes, whatever there is. */
  fixed(b: Bytes, n: number): void { const at = this.room(n); this.bytes.set(b.subarray(0, n), at); }
  // (a number too large for its place is cut, as by the original)
  u8(n: number): void { this.view.setUint8(this.room(1), n); }
  n16(n: number): void { this.view.setUint16(this.room(2), n, true); }
  n32(n: number): void { this.view.setUint32(this.room(4), n, true); }
  list<T>(all: readonly T[], one: (it: T) => void): void { this.n32(all.length); all.forEach(one); }
  /** A text or picture after its length. */
  counted(b: Bytes): void { this.n32(b.length); this.raw(b); }
  get done(): Bytes { return this.bytes.slice(0, this.at); }
}

const NAME = 256, PATH = 260, ID = 16, TAG = 4, NEEDS = 9, TRICK_BYTES = 0x960, CLOTHES_BYTES = 0xd04, BALLS = 0x200, FURS = 15;
const upTo = (list: readonly number[], n: number): number[] => Array.from({ length: n }, (_, i) => list[i] ?? 0);

function head(w: Writer, li: Loadinfo): void {
  w.n16(li.session_id); w.fixed(inBytes(li.name), NAME); w.fixed(li.breed, NAME); w.fixed(li.path, PATH); w.fixed(li.pad306, 2);
  for (const n of [li.dll_index, li.id_30c, li.load_type, li.flags, li.version]) w.n32(n);
  w.n16(li.loadinfo_checksum); w.n16(li.petzinfo_checksum); w.fixed(li.guid, ID);
}

function paint(w: Writer, p: OriginalPaint): void {
  w.u8(p.isThere); w.u8(p.unseen); w.n32(p.lids);
  // (the game reads as many as the file says, and has room for these: OB-11)
  w.n32(BALLS); w.fixed(p.painted, BALLS);
  w.list(upTo(p.furs, FURS), (c) => w.n32(c));
  w.list(upTo(p.balls, BALLS), (c) => w.n32(c));
}
function numbers(w: Writer, pod: OriginalRecord['pod']): void {
  w.fixed(pod.magic, LANDMARK.length);
  for (const name of NUMBERS) if (name.startsWith('flag')) w.u8(pod[name]!); else w.n32(pod[name]!);
  w.fixed(pod.block_50, TRICK_BYTES);
  for (const n of upTo(pod.biorhythms, NEEDS)) w.n32(n);
  w.n32(pod.u9bc);
  paint(w, pod.colors);
}
function looks(w: Writer, { linez_1e274, linez_3c4e8, u5a75c, clothing_specs, clothing_list }: OriginalLooks): void {
  for (const text of [linez_1e274, linez_3c4e8]) { w.raw(text); w.u8(0); w.n32(LOOKS_END); }
  w.n32(u5a75c);
  w.fixed(clothing_specs, CLOTHES_BYTES);
  w.list(clothing_list, ([id, file]) => { w.n16(id); w.counted(file); });
}
function history(w: Writer, { records, biorhythms }: MedicalHistory): void {
  w.list(records, (r) => { w.fixed(r.tag, TAG); w.n32(r.kept); w.list(r.times, (t) => w.n32(t)); w.list(r.values, (v) => w.n32(v)); });
  w.list(biorhythms, ({ values, time }) => { for (const n of upTo(values, NEEDS)) w.n32(n); w.n32(time); });
}
function gene(w: Writer, g: OriginalGene): void { w.n32(g.value); w.n32(g.spread); w.u8(g.bool); w.n32(g.weight); w.u8(g.b10); w.u8(g.b11); }
function trait(w: Writer, t: OriginalTrait): void { gene(w, t); w.n32(t.offset); w.n32(t.rate); }
function genome(w: Writer, { a, b }: OriginalGenome): void { for (const part of [...a, ...b]) w.list(part, (g) => gene(w, g)); }
function memory(w: Writer, m: OriginalMemory): void {
  const places = (indices: readonly number[]): void => w.list(indices, (i) => w.n32(i));
  w.list(m.sprite_keys, (k) => { places(k.indices); w.fixed(k.guid, ID); w.n16(k.class); });
  w.list(m.goal_keys, (k) => { places(k.indices); w.n16(k.goal); });
  w.list(m.values, (v) => w.n32(v));
  w.list(m.timestamps, (t) => w.n32(t));
  w.list(m.affinities, ({ guid, a, b, flag }) => { w.fixed(guid, ID); for (const n of [...upTo(a, 2), ...upTo(b, 2)]) w.n32(n); w.u8(flag); });
}
function ancestry(w: Writer, t: Ancestry): void {
  w.fixed(t.guid, ID);
  for (const text of [t.name, t.breed, t.adopter]) w.counted(inBytes(text));
  for (const n of [t.adopted, t.born, t.generations]) w.n32(n);
  w.u8(t.flags);
  for (const parent of [t.parent0, t.parent1]) { w.u8(parent ? 1 : 0); if (parent) ancestry(w, parent); }
}
function comment(w: Writer, { text, time }: Comment): void { w.counted(inBytes(text)); w.n32(time); }

function record(w: Writer, p: OriginalRecord): void {
  const landmark = latin1(LANDMARK), { pregnancy: litter } = p;
  numbers(w, p.pod);
  w.n32(p.thumb_ptr);
  w.raw(landmark);
  looks(w, p.lnz);
  w.raw(landmark);
  w.u8(p.female); w.u8(p.neutered); w.u8(p.dependent); w.u8(litter ? 1 : 0);
  history(w, p.vet);
  genome(w, p.genome);
  if (litter) { genome(w, litter.genome); looks(w, litter.lnz); ancestry(w, litter.ancestry); w.n32(litter.conceived); w.u8(litter.offspring_female); }
  w.raw(landmark);
  w.list(p.sprite_attitudes, (t) => trait(w, t));
  w.list(p.goal_attitudes, (t) => trait(w, t));
  memory(w, p.associations);
  w.raw(latin1(AFTER_MEMORY));
  w.n32(p.i5bbf0);
  ancestry(w, p.ancestry);
  w.counted(inBytes(p.text));
  comment(w, p.comment);
  w.list(p.comments, (c) => comment(w, c));
  w.u8(p.dependent_pet ? 1 : 0);
  if (p.dependent_pet) record(w, p.dependent_pet);
  for (const n of [p.i5bbbc, p.time_5bbc0, p.time_5bbc4]) w.n32(n);
  w.u8(p.b5bbc8);
  for (const all of [p.records_5bbcc, p.records_5bbd8, p.records_5bbe4]) w.list(all, ([guid, time, more]) => { w.fixed(guid, ID); w.n32(time); w.n32(more); });
}

/** `thumbs`: its portrait, and its baby's if there is one; the game does not take a file without them. */
export function writePet({ loadinfo, petzinfo, thumbs }: OriginalPet & { petzinfo: OriginalRecord }): Bytes {
  const body = new Writer();
  record(body, petzinfo);
  const inside = body.done, li: Loadinfo = { ...loadinfo, version: VERSION3, petzinfo_checksum: checksum(inside) }, w = new Writer();
  head(w, { ...li, loadinfo_checksum: loadinfoChecksum(li) });
  w.raw(inside);
  w.raw(latin1(FILE_END));
  for (const t of thumbs) w.counted(t);
  return w.done;
}
