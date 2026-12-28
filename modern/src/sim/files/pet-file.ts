// Our own pet files: what is known of a pet, as JSON. How it looks is in them as its ancestors, its genes and how it was
// put together (family/pet-looks.ts), never as a finished body. What the game itself has no use for, but a file of the
// original would need, is kept in the section `original`.
//
// VERSION goes up with every change that an older build could not read, and storage.ts's FORMAT with it. This file has
// to read all versions there have been.
import type { Label } from '../clothes/outfit';
import type { AncestorName, BreedLibrary } from '../family/breed-library';
import { makeLoadinfo, pad, padName } from '../family/identity';
import { letters } from '../family/letters';
import { ANCESTOR_GENES, COAT_COLOURS, Look, N_LOOKS } from '../family/looks-genes';
import type { Mark } from '../family/mix-looks';
import { ancestorOf, ancestorsIn, type MadeLooks, type PetLooks } from '../family/pet-looks';
import { asBitmap, paintingIn } from '../draw/portrait';
import type { Rgb } from '../draw/colours';
import { BREEDS } from '../looks/breeds';
import { fixColor } from '../looks/read-looks';
import type { ChosenVariants } from '../looks/variants';
import { Part, SETS } from '../mind/genes';
import { Need } from '../mind/words';
import { base64, hex, latin1, packBits, text, unbase64, unhex, unpackBits } from './bytes';
import type { Ancestry, Loadinfo, OriginalGene, OriginalGenome, OriginalMemory, OriginalPaint, OriginalRecord, OriginalTrait } from './original-file';

export const VERSION = 1;
const MARK = '{"petz-modern":';

/** All that is in a pet's file, by the names it has there. */
export interface PetRecord extends Omit<OriginalRecord, 'lnz' | 'pregnancy' | 'dependent_pet'> {
  looks: PetLooks;
  clothes: Label[];
  pregnancy: Litter | null;
  dependent_pet: PetRecord | null;
}
/** The young that a mother expects. */
export interface Litter { genome: OriginalGenome; looks: PetLooks; ancestry: Ancestry; conceived: number; offspring_female: number }
export interface PetFile {
  loadinfo: Loadinfo;
  petzinfo: PetRecord;
  /** Portraits: its own, and its baby's. */
  thumbs: Uint8Array[];
}

type Json = any;

/** Is it one of ours? The original's begin with the pet's number, which could be anything. */
export const isOurs = (file: Uint8Array): boolean => [...MARK].every((c, i) => file[i] === c.charCodeAt(0));

// ---------------------------------------------------------------- small forms

/** Without what is as it mostly is: nothing, 0, false, an empty text or list. */
function lean(of: Record<string, Json>): Record<string, Json> {
  return Object.fromEntries(Object.entries(of).filter(([, v]) => v !== null && v !== undefined && v !== 0 && v !== false && v !== '' && !(typeof v === 'object' && Object.keys(v).length === 0)));
}
/** A list without what at its end is as it mostly is; a single number by itself. */
function short(values: readonly number[], usual: readonly number[]): number | number[] {
  let n = values.length;
  while (n > 1 && values[n - 1] === usual[n - 1]) n--;
  return n === 1 ? values[0]! : values.slice(0, n);
}
const long = (value: number | readonly number[], usual: readonly number[]): number[] => { const have = typeof value === 'number' ? [value] : value; return usual.map((u, i) => have[i] ?? u); };
const whole = (n: number): number => n | 0;
const by = <T>(names: Readonly<Record<string, number>>, value: (i: number) => T): Record<string, T> => Object.fromEntries(Object.entries(names).map(([name, i]) => [name, value(i)]));

// ---------------------------------------------------------------- who it is

const NAME = 256, PATH = 260, NO_ID = -1;
/** The names of a breed in the original's files: 'Great Dane', '\Resource\Dogz\Great Dane.dog'. */
export function labelOf(module: string): Loadinfo {
  const breed = module.split('/')[1]!.replaceAll('_', ' ');
  return makeLoadinfo({ module, name: '', breed, display: breed, dog: module.startsWith('Dogz/') ? 1 : 0, flags: 0 }, 0);
}
export const moduleOfLabel = ({ path }: Pick<Loadinfo, 'path'>): string | null => {
  const file = text(path).replace(/\.[^.\\]*$/, '').replaceAll('\\', '/').replaceAll(' ', '_').toLowerCase();
  return Object.keys(BREEDS).find((module) => file.endsWith(`/${module.toLowerCase()}`)) ?? null;
};
export const moduleOfBreed = (breed: string): string | null => Object.keys(BREEDS).find((module) => module.split('/')[1]!.replaceAll('_', ' ') === breed) ?? null;

function whoOut(li: Loadinfo): Json {
  const module = moduleOfLabel(li), usual = module === null ? null : labelOf(module), isUsual = usual !== null && text(li.breed) === text(usual.breed) && text(li.path) === text(usual.path);
  return { name: text(li.name), breed: isUsual ? module : { name: text(li.breed), file: text(li.path), dog: li.load_type === 1 }, guid: hex(li.guid), id: li.session_id };
}
function whoIn(j: Json, { flags = 0, dll = 0, dllId = [NO_ID] }: Json): Loadinfo {
  const usual = typeof j.breed === 'string' ? labelOf(j.breed) : null, other = j.breed;
  return { ...(usual ?? { ...labelOf('Catz/Calico'), breed: pad(latin1(other.name), NAME), path: pad(latin1(other.file), PATH), load_type: other.dog ? 1 : 0 }),
    name: padName(j.name, NAME), session_id: j.id, guid: unhex(j.guid), flags, dll_index: dll, id_30c: dllId[0] };
}

// ---------------------------------------------------------------- its looks and genes

/** The ancestors that a file has named, each once if it can be. */
class Ancestors {
  constructor(readonly names: AncestorName[]) {}
  place(name: AncestorName | null): number | null {
    if (name === null) return null;
    const at = this.names.findIndex((a) => a.module === name.module && a.number === name.number);
    return at >= 0 ? at : this.names.push(name) - 1;
  }
}

const NAMED_GENES = new Set<number>([Look.whole, ...ANCESTOR_GENES]);
const GENE_PARTS = { likes: Part.likes, traits: Part.traits, looks: Part.looks } as const;
const usualGene = (part: number, i: number): number[] => [-1, 0, 100, part === Part.traits ? 0 : 1, 0, part === Part.likes && SETS.includes(i) ? 1 : 0];
const TRAIT_RATE = 60;

function geneOut(g: OriginalGene, part: number, i: number, ancestors: Ancestors): Json {
  const usual = usualGene(part, i), values = [g.value, g.spread, g.weight, g.b10, g.b11, g.bool ? 1 : 0];
  if (part !== Part.looks || !NAMED_GENES.has(i) || g.value === -1) return short(values, usual);
  const place = ancestors.place(ancestorOf(g.value, g.spread)), rest = short(values.slice(2), usual.slice(2)), isUsual = rest === usual[2];
  // (a breed that is not in the game goes by its number)
  return place !== null && isUsual ? `#${place}` : { like: place ?? [g.value, g.spread], rest };
}
function geneIn(j: Json, part: number, i: number, ancestors: readonly AncestorName[]): OriginalGene {
  const usual = usualGene(part, i), of = (like: Json, rest: Json): number[] => {
    const name = Array.isArray(like) ? null : ancestors[Number(like)];
    if (name === undefined) throw new Error('a gene names an ancestor that is not there');
    return [...(name === null ? like as number[] : [BREEDS[name.module]!.id, name.number]), ...long(rest, usual.slice(2))];
  };
  const [value, spread, weight, b10, b11, bool] = (typeof j === 'string' ? of(j.slice(1), usual[2]) : typeof j === 'object' && !Array.isArray(j) ? of(j.like, j.rest) : long(j, usual)) as [number, number, number, number, number, number];
  return { value, spread, bool, weight, b10, b11 };
}
const genesOut = ({ a, b }: OriginalGenome, ancestors: Ancestors): Json => {
  const set = (parts: OriginalGene[][]): Json => by(GENE_PARTS, (part) => parts[part]!.map((g, i) => geneOut(g, part, i, ancestors)));
  return { mother: set(a), father: set(b) };
};
const genesIn = ({ mother, father }: Json, ancestors: readonly AncestorName[]): OriginalGenome => {
  const set = (j: Json): OriginalGene[][] => Object.entries(GENE_PARTS).map(([name, part]) => (j[name] as Json[]).map((g, i) => geneIn(g, part, i, ancestors)));
  return { a: set(mother), b: set(father) };
};
const traitOut = (g: OriginalTrait, i: number, part: number): Json => short([g.value, g.spread, g.weight, g.b10, g.b11, g.bool ? 1 : 0, g.offset, g.rate], [...usualGene(part, i), 0, TRAIT_RATE]);
function traitIn(j: Json, i: number, part: number): OriginalTrait {
  const [value, spread, weight, b10, b11, bool, offset, rate] = long(j, [...usualGene(part, i), 0, TRAIT_RATE]) as [number, number, number, number, number, number, number, number];
  return { value, spread, bool, weight, b10, b11, offset, rate };
}

const variantsOut = ({ letters, places }: ChosenVariants): Json => lean({ letters, places: Object.fromEntries(Object.entries(places).map(([file, all]) => [file, all.join(' ')])) });
const variantsIn = ({ letters = {}, places = {} }: Json): ChosenVariants =>
  ({ letters, places: Object.fromEntries(Object.entries(places as Record<string, string>).map(([file, all]) => [file, all.split(' ').map(Number)])) });

/** One after the other as they are laid on; those of one kind from one ancestor together. */
function marksOut(marks: readonly Mark[]): Json {
  const out: Json[][] = [];
  for (const { from, kind, which } of marks) {
    const last = out.at(-1), it = typeof which === 'number' ? which : which.join(':');
    if (last && last[0] === from && last[1] === kind) last.push(it); else out.push([from, kind, it]);
  }
  return out;
}
const marksIn = (j: Json): Mark[] => (j as Json[][]).flatMap(([from, kind, ...all]) =>
  all.map((which) => ({ from, kind, which: kind === 'spot' ? String(which).split(':').map(Number) : which }) as Mark));

const PARTS = Object.fromEntries(Object.entries(Look).filter(([name]) => name !== 'coat'));
function looksOut(looks: PetLooks, own: AncestorName | null, ancestors: Ancestors): Json {
  const { made, described } = looks;
  if (described) return { described: { grown: described.grown, young: described.young, breeds: described.breeds } };
  if (!made) return { like: ancestors.place(own) };
  return { ...by(PARTS, (gene) => made.genes[gene]!), coat: made.genes.slice(Look.coat, Look.coat + COAT_COLOURS), marks: marksOut(made.marks), ...(made.youngMarks ? { youngMarks: marksOut(made.youngMarks) } : {}) };
}
function looksIn(j: Json, ancestors: readonly AncestorName[], number: number): PetLooks {
  if (j.described) return { number, described: j.described };
  if (j.like !== undefined) return { number };
  const genes = new Array<number>(N_LOOKS).fill(0);
  for (const [name, gene] of Object.entries(PARTS)) genes[gene] = j[name];
  (j.coat as number[]).forEach((n, i) => { genes[Look.coat + i] = n; });
  if (!genes.every(Number.isInteger) || [...NAMED_GENES].some((gene) => !ancestors[genes[gene]!])) throw new Error('the looks of a pet are not whole');
  // (those that only its genes name come after those it looks like)
  const last = Math.max(...[...NAMED_GENES].map((gene) => genes[gene]!)), made: MadeLooks = { ancestors: ancestors.slice(0, last + 1), genes, marks: marksIn(j.marks), ...(j.youngMarks ? { youngMarks: marksIn(j.youngMarks) } : {}) };
  return { number, made };
}

/** Genes and looks, and the ancestors that both name. `own`: what it looks like if it looks as its breed does. */
function bodyOut(genome: OriginalGenome, looks: PetLooks, own: AncestorName | null, library: BreedLibrary): Json {
  const ancestors = new Ancestors([...(looks.made?.ancestors ?? [])]), its = looksOut(looks, own, ancestors);
  for (const name of ancestorsIn([genome.a[Part.looks]!, genome.b[Part.looks]!])) ancestors.place(name);
  const genes = genesOut(genome, ancestors);
  return { ancestors: ancestors.names.map((name) => ({ breed: name.module, number: name.number, ...variantsOut(library.variantsOf(name)) })), looks: its, genes };
}
/** `learn` hears of each ancestor. */
function bodyIn(j: Json, number: number, learn: Learn): { genome: OriginalGenome; looks: PetLooks } {
  const names = (j.ancestors as Json[]).map(({ breed: module, number: its, ...variants }): AncestorName => {
    if (!BREEDS[module]) throw new Error(`the breed ${module} is not known`);
    learn({ module, number: its }, variantsIn(variants));
    return { module, number: its };
  });
  return { genome: genesIn(j.genes, names), looks: looksIn(j.looks, names, number) };
}
type Learn = (ancestor: AncestorName, variants: ChosenVariants) => void;

// ---------------------------------------------------------------- what it has been through

const familyOut = (t: Ancestry): Json => lean({ guid: hex(t.guid), name: text(t.name), breed: text(t.breed), adopter: text(t.adopter), adopted: t.adopted, born: t.born, generation: t.generations,
  purebred: !!(t.flags & 1), female: !!(t.flags & 2), mother: t.parent0 && familyOut(t.parent0), father: t.parent1 && familyOut(t.parent1) });
const familyIn = (j: Json): Ancestry => ({ guid: unhex(j.guid), name: letters(j.name ?? ''), breed: latin1(j.breed ?? ''), adopter: letters(j.adopter ?? ''), adopted: j.adopted ?? 0, born: j.born ?? 0,
  generations: j.generation ?? 0, flags: (j.purebred ? 1 : 0) | (j.female ? 2 : 0), parent0: j.mother ? familyIn(j.mother) : null, parent1: j.father ? familyIn(j.father) : null });

const memoryOut = (m: OriginalMemory): Json => ({
  about: m.sprite_keys.map((k) => [hex(k.guid).replace(/^0+$/, ''), k.class, ...k.indices]), goals: m.goal_keys.map((k) => [k.goal, ...k.indices]), values: m.values.map(whole), times: m.timestamps.map(whole),
  affinities: m.affinities.map(({ guid, a, b, flag }) => [hex(guid), ...a, ...b, flag]),
});
const guidIn = (j: string): Uint8Array => (j ? unhex(j) : new Uint8Array(16));
const memoryIn = (j: Json): OriginalMemory => ({
  sprite_keys: j.about.map(([guid, kind, ...indices]: Json[]) => ({ indices, guid: guidIn(guid), class: kind })), goal_keys: j.goals.map(([goal, ...indices]: number[]) => ({ indices, goal })),
  values: j.values, timestamps: j.times, affinities: j.affinities.map(([guid, a0, a1, b0, b1, flag]: Json[]) => ({ guid: guidIn(guid), a: [a0, a1], b: [b0, b1], flag })),
});

const TRICKS = 120, TRICK = 5;
function tricksOut(block: Uint8Array): Json {
  const v = new DataView(block.buffer, block.byteOffset, block.byteLength), rows = Array.from({ length: TRICKS }, (_, k) => Array.from({ length: TRICK }, (__, i) => v.getInt32(4 * (TRICK * k + i), true)));
  while (rows.length && rows.at(-1)!.every((n) => n === 0)) rows.pop();
  return rows.map((row) => row.join(' '));
}
function tricksIn(j: Json): Uint8Array {
  const v = new DataView(new ArrayBuffer(4 * TRICK * TRICKS));
  (j as string[]).forEach((row, k) => { row.split(' ').forEach((n, i) => { v.setInt32(4 * (TRICK * k + i), Number(n), true); }); });
  return new Uint8Array(v.buffer);
}

/** Paint covers whole kinds of fur; the colours of what is not painted are not worth a word. */
const BALLS = 0x200, FURS = 15;
/** The colour of the lids is saved with the paint, and that is the one a pet has. Only when its looks were changed by hand, outside of the game, do they say another. */
function hasOtherLids({ lids }: OriginalPaint, { described }: PetLooks): boolean {
  const said = /\[256 Eyelid Color\]\s+(-?\d+)/.exec(described?.grown ?? '');
  return !!said && whole(lids) >= 0 && whole(lids) !== fixColor(Number(said[1]));
}
function paintOut(p: OriginalPaint, looks: PetLooks): Json {
  const balls = Array.from(p.painted).flatMap((is, ball) => (is ? [[ball, whole(p.balls[ball] ?? 0)]] : [])), furs = p.furs.map(whole);
  if (!p.isThere || (!balls.length && furs.every((c) => c === -1) && !p.unseen && !hasOtherLids(p, looks))) return null;
  return { lids: whole(p.lids), furs, balls, ...(p.unseen ? { unseen: p.unseen } : {}) };
}
export const noPaint = (): OriginalPaint => ({ isThere: 0, unseen: 0, lids: 0, painted: new Uint8Array(BALLS), furs: new Array(FURS).fill(0), balls: new Array(BALLS).fill(0) });
function paintIn(j: Json): OriginalPaint {
  const p = noPaint();
  if (!j) return p;
  for (const [ball, colour] of j.balls as [number, number][]) { p.painted[ball] = 1; p.balls[ball] = colour >>> 0; }
  return { ...p, isThere: 1, unseen: j.unseen ?? 0, lids: j.lids >>> 0, furs: j.furs.map((c: number) => c >>> 0) };
}

const historyOut = ({ records, biorhythms }: PetRecord['vet']): Json => ({
  events: records.map((r) => ({ what: [...text(r.tag)].reverse().join(''), kept: r.kept, times: r.times.map(whole), values: r.values.map(whole) })), checkups: biorhythms.map((c) => [whole(c.time), ...c.values.map(whole)]),
});
const historyIn = (j: Json): PetRecord['vet'] => ({
  records: j.events.map((r: Json) => ({ tag: latin1([...r.what].reverse().join('')), kept: r.kept, times: r.times, values: r.values })), biorhythms: j.checkups.map(([time, ...values]: number[]) => ({ values, time })),
});

/** The game goes by these; what the others were is known only in part. */
const NUMBERS = { slights: 'f08', sulksAt: 'neglect_limit', leavesAt: 'runaway_limit', lastOut: 'time_44', savedAt: 'time_saved' } as const;
const OTHERS = ['flag_04', 'f0c', 'f10', 'f14', 'f18', 'f24', 'flag_2c', 'time_30', 'time_34', 'time_38', 'time_3c', 'time_40'] as const;
const LISTS = { lovers: 'records_5bbcc', second: 'records_5bbd8', third: 'records_5bbe4' } as const;
type Dated = PetRecord['records_5bbcc'];
const datedOut = (l: Dated): Json => l.map(([guid, a, b]) => [hex(guid), whole(a), whole(b)]);
const datedIn = (j: Json): Dated => ((j ?? []) as Json[][]).map(([guid, a, b]) => [unhex(guid), a, b]);
const commentOut = ({ text: words, time }: PetRecord['comment']): Json => [text(words), time];
const commentIn = (j: Json): PetRecord['comment'] => ({ text: letters(j?.[0] ?? ''), time: j?.[1] ?? 0 });
const MAGIC = 'p.f.magicpetzIII\0';

// ---------------------------------------------------------------- the pet

/** `module`: its breed; null when the game has not got it. */
function recordOut(p: PetRecord, module: string | null, library: BreedLibrary): Json {
  const { pod, looks, pregnancy: litter } = p, number = pod.f4c!, own = (of: string | null, its: number): AncestorName | null => (of !== null && its ? { module: of, number: its } : null);
  return {
    ...lean({ female: !!p.female, neutered: !!p.neutered, dependent: !!p.dependent }),
    needs: by(Need, (i) => whole(pod.biorhythms[i]!)), ...bodyOut(p.genome, looks, own(module, number), library),
    character: { likes: p.sprite_attitudes.map((g, i) => traitOut(g, i, Part.likes)), traits: p.goal_attitudes.map((g, i) => traitOut(g, i, Part.traits)) },
    ...lean({
      paint: paintOut(pod.colors, looks), clothes: p.clothes.map(({ type, dll, clz }) => [type, dll, clz]),
      litter: litter && { ...lean({ conceived: litter.conceived, female: !!litter.offspring_female, number: litter.looks.number }), family: familyOut(litter.ancestry),
        ...bodyOut(litter.genome, litter.looks, own(moduleOfBreed(text(litter.ancestry.breed)), litter.looks.number), library) },
      baby: p.dependent_pet && recordOut(p.dependent_pet, moduleOfBreed(text(p.dependent_pet.ancestry.breed)), library),
    }),
    family: familyOut(p.ancestry), ...lean({ owner: text(p.text), profile: p.comment.text.length || p.comment.time ? commentOut(p.comment) : null, comments: p.comments.map(commentOut) }),
    ...Object.fromEntries(Object.entries(NUMBERS).map(([name, field]) => [name, whole(pod[field]!)])),
    tricks: tricksOut(pod.block_50), memory: memoryOut(p.associations), health: historyOut(p.vet),
    original: lean({ number, litterNumber: looks.number === number ? null : [looks.number], registered: p.i5bbbc, matchNumber: p.i5bbf0, stamp: pod.u9bc >>> 0, time_5bbc0: p.time_5bbc0, time_5bbc4: p.time_5bbc4, b5bbc8: p.b5bbc8,
      ...Object.fromEntries(OTHERS.map((name) => [name, whole(pod[name]!)])), ...Object.fromEntries(Object.entries(LISTS).map(([name, field]) => [name, datedOut(p[field])])) }),
  };
}
function recordIn(j: Json, learn: Learn): PetRecord {
  const { original: o, needs, litter } = j, number: number = o.number ?? 0;
  const pod = {
    magic: latin1(MAGIC), ...Object.fromEntries(OTHERS.map((name) => [name, o[name] ?? 0])), ...Object.fromEntries(Object.entries(NUMBERS).map(([name, field]) => [field, j[name] ?? 0])), f4c: number,
    block_50: tricksIn(j.tricks), biorhythms: Object.keys(Need).map((name) => needs[name]), u9bc: o.stamp ?? 0, colors: paintIn(j.paint),
  } as unknown as PetRecord['pod'];
  if (!pod.biorhythms.every(Number.isInteger)) throw new Error('the needs of a pet are not whole');
  return {
    pod, thumb_ptr: 0, ...bodyIn(j, o.litterNumber?.[0] ?? number, learn), clothes: (j.clothes ?? []).map(([type, dll, clz]: Json[]) => ({ type, dll, clz })),
    female: j.female ? 1 : 0, neutered: j.neutered ? 1 : 0, dependent: j.dependent ? 1 : 0, vet: historyIn(j.health),
    pregnancy: litter ? { ...bodyIn(litter, litter.number ?? 0, learn), ancestry: familyIn(litter.family), conceived: litter.conceived ?? 0, offspring_female: litter.female ? 1 : 0 } : null,
    sprite_attitudes: j.character.likes.map((g: Json, i: number) => traitIn(g, i, Part.likes)), goal_attitudes: j.character.traits.map((g: Json, i: number) => traitIn(g, i, Part.traits)),
    associations: memoryIn(j.memory), i5bbf0: o.matchNumber ?? 0, ancestry: familyIn(j.family), text: letters(j.owner ?? ''), comment: commentIn(j.profile), comments: (j.comments ?? []).map(commentIn),
    dependent_pet: j.baby ? recordIn(j.baby, learn) : null, i5bbbc: o.registered ?? 0, time_5bbc0: o.time_5bbc0 ?? 0, time_5bbc4: o.time_5bbc4 ?? 0, b5bbc8: o.b5bbc8 ?? 0,
    records_5bbcc: datedIn(o.lovers), records_5bbd8: datedIn(o.second), records_5bbe4: datedIn(o.third),
  };
}

/** Portraits are in the game's palette; what is not says its colours. */
function portraitOut(file: Uint8Array, palette: readonly Rgb[]): Json {
  const p = paintingIn(file);
  if (!p) return { bitmap: base64(file) };
  const others = [...new Set(p.pixels)].sort((a, b) => a - b).filter((c) => p.colourAt(c).some((v, i) => v !== palette[c]?.[i]));
  return { width: p.w, height: p.h, pixels: base64(packBits(p.pixels)), ...(others.length ? { colours: Object.fromEntries(others.map((c) => [c, hex(Uint8Array.from(p.colourAt(c)))])) } : {}) };
}
function portraitIn(j: Json, palette: readonly Rgb[]): Uint8Array {
  if (j.bitmap) return unbase64(j.bitmap);
  const pixels = unpackBits(unbase64(j.pixels)), own = palette.map((c, i): Rgb => (j.colours?.[i] ? [...unhex(j.colours[i])] as Rgb : c));
  if (pixels.length !== j.width * j.height) throw new Error('a portrait is not whole');
  return asBitmap({ w: j.width, h: j.height, pixels }, own);
}

export function writePetFile({ loadinfo, petzinfo, thumbs }: PetFile, library: BreedLibrary, palette: readonly Rgb[]): Uint8Array {
  const { original, ...rest } = recordOut(petzinfo, moduleOfLabel(loadinfo), library);
  return new TextEncoder().encode(JSON.stringify({ 'petz-modern': VERSION, ...whoOut(loadinfo), ...rest, portraits: thumbs.map((t) => portraitOut(t, palette)),
    original: { ...original, ...lean({ flags: loadinfo.flags, dll: loadinfo.dll_index, dllId: loadinfo.id_30c === NO_ID ? null : [loadinfo.id_30c] }) } }));
}

function parsed(file: Uint8Array): Json {
  if (!isOurs(file)) throw new Error('this is no pet of ours');
  const j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(file));
  if (!(j['petz-modern'] <= VERSION)) throw new Error(`a pet's file of a newer version (${j['petz-modern']})`);
  return j;
}
/** Tells the library which variants its ancestors have. */
export function readPetFile(file: Uint8Array, library: BreedLibrary, palette: readonly Rgb[]): PetFile {
  const j = parsed(file), learnt: Parameters<Learn>[] = [], petzinfo = recordIn(j, (...one) => { learnt.push(one); });
  const pet = { loadinfo: whoIn(j, j.original), petzinfo, thumbs: (j.portraits as Json[]).map((p) => portraitIn(p, palette)) };
  for (const one of learnt) library.learn(...one);
  return pet;
}
/** What a pet and its baby wear, for loading it ahead. */
export function clothesInPetFile(file: Uint8Array): Label[] {
  const j = parsed(file);
  return [j, j.baby].flatMap((p) => p?.clothes ?? []).map(([type, dll, clz]: Json[]) => ({ type, dll, clz }));
}
