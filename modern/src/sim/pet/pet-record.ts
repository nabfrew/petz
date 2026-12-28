// A pet as the faithful version keeps it: what is known of it while it plays (PetzInfo), what its file has (the object of the
// port's petfile.js, but for `looks` and `clothes`, which it has as `lnz`), and the ways from one to the other.
// What is known has our names, a file its own, which never change.
// How that is written down: src/sim/files/pet-file.ts.
import { labelsOf } from '../clothes/labels';
import { Allele, DataValue } from '../mind/genes';
import { AssociationMatrix } from '../mind/memory';
import { Personality } from '../mind/character';
import type { Letters } from '../family/letters';
import { copyHistory, newHistory, type MedicalHistory } from '../family/medical';
import { identKey, keyIdent } from './pet-ids';
import { Genome } from './personality';

const N_TRICKS = 120;
const TRICK_NUMBERS = 5;

export const latin1 = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
export const noText = (): Uint8Array => new Uint8Array(0);

export class PetzInfo {
  /** Changed since it was saved: 1. */
  newDay = 1;
  /** For how many more times it will not be taught. */
  slights = 0;
  /** By how much `neglect` grows for a day without play, for one without food, for a scolding; and shrinks for a day with play. */
  unplayedStep = 0; unfedStep = 0; scoldedStep = 0; playedStep = 0;
  /** From this much `neglect` on it feels neglected; below these a day without play, or without food, counts; from this much on it leaves for good. */
  sulksAt = 0; unplayedBelow = 0; unfedBelow = 0; leavesAt = 0;
  /** (Nobody knows what this is.) */
  f2C = 0;
  /** In seconds: when it was last played with, and fed, and when a day without either last counted; when it was last hit; since when it has been left alone; when it was saved. */
  lastPlayed = 0; unplayedAt = 0; lastFed = 0; unfedAt = 0; lastStrike = 0; aloneSince = 0; savedAt = 0;
  coat = 0;
  tricks: number[][] = Array.from({ length: N_TRICKS }, () => [0, 0, 0, 0, 0]);
  /** Female; neutered; a baby that its mother carries. */
  female = 0; neutered = 0; dependent = 0;
  /** The litter she expects: its genes (0: none), family tree, when it was conceived, its sex and looks. */
  litterGenes: Genome | 0 = 0; litterTree: any = null; conceivedAt = 0; litterFemale = 0; litterLooks: any = null;
  /** The baby she carries. */
  baby: any = null;
  lovers: { guid: Uint8Array; time: number }[] = [];
  /** Its registration, when it came out and was last seen, ..., its number for the matchmaker. */
  registration = 0; loveGrewAt = 0; loveShrankAt = 0; f5BBC8 = 0; matchmakerNumber = 0;
  stamp = 0;
  vet: MedicalHistory = newHistory();
  /** As it was loaded. */
  saved: any = null;
  commentTime?: number;
  loadedZygote?: Genome;
}

type NumberIn<Of> = { [Name in keyof Of]-?: Of[Name] extends number ? Name : never }[keyof Of];
/** The file's names for the numbers in PetzInfo. */
const NUMBERS: Readonly<Record<string, NumberIn<PetzInfo>>> = {
  flag_04: 'newDay', f08: 'slights', f0c: 'unplayedStep', f10: 'unfedStep', f14: 'scoldedStep', f18: 'playedStep', neglect_limit: 'sulksAt', f24: 'unfedBelow', runaway_limit: 'leavesAt', flag_2c: 'f2C', time_30: 'lastPlayed', time_34: 'unplayedAt',
  time_38: 'lastFed', time_3c: 'unfedAt', time_40: 'lastStrike', time_44: 'aloneSince', time_saved: 'savedAt', f4c: 'coat',
};

const alleleOut = ({ value, spread, kind, weight, b10, b11 }: Allele) => ({ value, spread, bool: kind ? 1 : 0, weight, b10, b11 });
const traitOut = (v: DataValue) => ({ ...alleleOut(v), offset: v.offset, rate: v.rate });
const alleleIn = (d: any): Allele => new Allele(d.value, d.spread, d.weight, d.b10, d.b11, !!d.bool);
const traitIn = (d: any): DataValue => Object.assign(new DataValue(d.value, d.spread, !!d.bool, d.weight, d.b10, d.b11), { offset: d.offset, rate: d.rate });
const genomeOut = ({ a, b }: Pick<Genome, 'a' | 'b'>) => ({ a: a.map((part) => part.map(alleleOut)), b: b.map((part) => part.map(alleleOut)) });
function genomeIn({ a, b }: { a: any[][]; b: any[][] }): Genome {
  const genome = new Genome();
  genome.a = a.map((part) => part.map(alleleIn)) as Genome['a'];
  genome.b = b.map((part) => part.map(alleleIn)) as Genome['b'];
  return genome;
}

const matrixOut = (m: AssociationMatrix) => ({
  sprite_keys: m.spriteKeys.map(([who, places]) => { const [guid, kind] = identKey(who); return { indices: [...places], guid, class: kind }; }),
  goal_keys: m.goalKeys.map(([goal, places]) => ({ indices: [...places], goal: goal & 0xffff })),
  values: [...m.values], timestamps: [...m.stamps], affinities: [...(m.affinities ?? [])],
});
const matrixIn = (d: any): AssociationMatrix => Object.assign(new AssociationMatrix(), {
  spriteKeys: d.sprite_keys.map((k: any) => [keyIdent(k.guid, k.class), [...k.indices]]), goalKeys: d.goal_keys.map((k: any) => [k.goal, [...k.indices]]),
  values: [...d.values], stamps: [...d.timestamps], affinities: [...d.affinities],
});

export function personalityFromSaved(p: any): Personality {
  const personality = new Personality(genomeIn(p.genome), p.sprite_attitudes.map(traitIn), p.goal_attitudes.map(traitIn));
  personality.matrix = matrixIn(p.associations);
  return personality;
}

export function petzinfoFromSaved(pi: PetzInfo, p: any): void {
  const { pod, pregnancy: q } = p;
  for (const [name, field] of Object.entries(NUMBERS)) pi[field] = pod[name];
  pi.unplayedBelow = 0;
  const tricks = new DataView(pod.block_50.buffer, pod.block_50.byteOffset, pod.block_50.byteLength);
  pi.tricks = Array.from({ length: N_TRICKS }, (_, k) => Array.from({ length: TRICK_NUMBERS }, (__, i) => tricks.getInt32(4 * (TRICK_NUMBERS * k + i), true)));
  pi.stamp = pod.u9bc;
  [pi.female, pi.neutered, pi.dependent] = [p.female, p.neutered, p.dependent];
  [pi.registration, pi.loveGrewAt, pi.loveShrankAt, pi.f5BBC8, pi.matchmakerNumber] = [p.i5bbbc, p.time_5bbc0, p.time_5bbc4, p.b5bbc8, p.i5bbf0];
  pi.lovers = p.records_5bbcc.map(([guid, time]: [Uint8Array, number]) => ({ guid, time }));
  if (q !== null) {
    pi.litterGenes = pi.loadedZygote = genomeIn(q.genome);
    [pi.litterLooks, pi.litterTree, pi.conceivedAt, pi.litterFemale] = [q.looks, q.ancestry, q.conceived, q.offspring_female];
  }
  pi.baby = p.dependent_pet ?? null;
  pi.vet = copyHistory(p.vet);
  pi.saved = p;
}

/** petmodule.js sets it: a playing pet's file as it would be now. */
export const dependentHooks: { petzinfoOf: ((b: any) => any) | null } = { petzinfoOf: null };

/** The baby a mother carries, as it is now. */
function dependentOut({ baby }: PetzInfo): any {
  if (baby?.petzinfo === undefined) return baby ?? null;
  const b = baby.brain ?? null;
  if (b === null || b.freed || !dependentHooks.petzinfoOf) return baby.petzinfo;
  const p = dependentHooks.petzinfoOf(b);
  if (baby.petzinfo !== null) p.pod = { ...p.pod, colors: baby.petzinfo.pod.colors };
  return p;
}

function pregnancyOut(pi: PetzInfo, saved: any): any {
  const { litterGenes: genome, litterLooks: looks, litterTree: ancestry, conceivedAt: conceived, litterFemale: offspring_female } = pi;
  if (!genome) return null;
  if (saved.pregnancy && genome === pi.loadedZygote) return { ...saved.pregnancy, conceived, offspring_female };
  return { genome: genomeOut(genome), looks: looks ?? { number: 0 }, ancestry, conceived, offspring_female };
}

/** The family tree of a pet that has no parents. */
export function newAncestry(b: any = null) {
  const li = b?.loadinfo ?? {}, text = (s: Letters = noText()): Letters => (s.includes(0) ? s.slice(0, s.indexOf(0)) : s);
  return { guid: li.guid ?? new Uint8Array(16), name: text(li.name), breed: text(li.breed), adopter: noText(), adopted: 0, born: 0, generations: 1, flags: 1 | (b?.petzinfo?.female ? 2 : 0),
    parent0: null, parent1: null };
}

/** What the file of a new pet has of the things that do not change while it plays. */
export function defaultSaved(b: any = null) {
  return {
    thumb_ptr: 0,
    looks: { number: b?.petzinfo?.coat ?? 0 }, clothes: [],
    colors: { isThere: 0, unseen: 0, lids: 0, painted: new Uint8Array(0x200), furs: new Array(0xf).fill(0), balls: new Array(0x200).fill(0) },
    vet: newHistory(), pregnancy: null, ancestry: newAncestry(b), text: noText(), comment: { text: noText(), time: b?.petzinfo?.commentTime ?? 0 }, comments: [], dependent_pet: null,
    records_5bbcc: [], records_5bbd8: [], records_5bbe4: [],
  };
}

/** A playing pet as its file has it. */
export function toPetzinfo(b: any): any {
  const pi: PetzInfo = b.petzinfo, saved = pi.saved ?? defaultSaved(b), { genome, spriteDesc, goalDesc, matrix } = b.personality as Personality;
  const tricks = new DataView(new ArrayBuffer(4 * TRICK_NUMBERS * N_TRICKS));
  pi.tricks.flat().forEach((n, i) => tricks.setInt32(4 * i, n, true));
  const pod = {
    magic: saved.pod?.magic ?? new TextEncoder().encode('p.f.magicpetzIII\0'), ...Object.fromEntries(Object.entries(NUMBERS).map(([name, field]) => [name, pi[field]])),
    block_50: new Uint8Array(tricks.buffer), biorhythms: b.bio.map((need: any) => need.val), u9bc: pi.stamp, colors: saved.pod ? saved.pod.colors : saved.colors,
  };
  const outfit = b.pet?.drawer?.L?.clothing ?? null;
  return {
    pod, thumb_ptr: 0, looks: saved.looks, clothes: outfit ? labelsOf(outfit) : saved.clothes, female: pi.female, neutered: pi.neutered, dependent: pi.dependent,
    vet: copyHistory(pi.vet), genome: genomeOut(genome), pregnancy: pregnancyOut(pi, saved), sprite_attitudes: spriteDesc.map(traitOut), goal_attitudes: goalDesc.map(traitOut),
    associations: matrixOut(matrix), i5bbf0: pi.matchmakerNumber, ancestry: saved.ancestry, text: saved.text, comment: saved.comment, comments: saved.comments, dependent_pet: dependentOut(pi),
    i5bbbc: pi.registration, time_5bbc0: pi.loveGrewAt, time_5bbc4: pi.loveShrankAt, b5bbc8: pi.f5BBC8,
    records_5bbcc: saved.records_5bbcc, records_5bbd8: saved.records_5bbd8, records_5bbe4: saved.records_5bbe4,
    // (not in the file: for a pet that is put away and taken out again)
    ...(b.bio.some((need: any) => need.phase === undefined) ? {} : { brains: b.bio.map((need: any) => [need.prev, need.next, need.phase]) }),
  };
}
