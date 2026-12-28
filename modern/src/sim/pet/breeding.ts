// Pets mate, and what comes of it in their records (breeding.js in the faithful version).
import { draws, fixesOf } from '../context';
import { childOf, looksOf } from '../family/heredity';
import type { PetLooks } from '../family/pet-looks';
import type { BreedLibrary } from '../family/breed-library';
import { Age, Attr, Need } from '../mind/words';
import { identHash } from './pet-ids';
import { letters } from '../family/letters';
import { latin1, newAncestry, noText } from './pet-record';
import { Genome } from './personality';
import { vetRecord } from './petinit';

/** petmodule.js sets it. */
export const breedingHooks: { savePetToDisk: ((session: any, b: any) => void) | null } = { savePetToDisk: null };

const DAYS_TO_TERM = 2, DAY = 86_400;
const NOBODY = -1;

/** The mother and the father, if these two can have young. */
function canMate(one: any, other: any): [mother: any, father: any] | null {
  const both = [one, other];
  if (one.getAdjValue(Attr.species) !== other.getAdjValue(Attr.species) || !both.every((b) => b.getIsDogz() || b.getIsCatz())) return null;    // (the Bunny and the Pig are neither)
  if (both.some((b) => b.petzinfo.neutered || b.getPetBiorhythm2(Need.age) < Age.adult)) return null;
  const [mother, father] = one.petzinfo.female ? [one, other] : [other, one];
  if (!mother.petzinfo.female || father.petzinfo.female) return null;
  return mother.petzinfo.litterGenes || (mother.babyId ?? NOBODY) !== NOBODY ? null : [mother, father];
}

/** False if they cannot. */
export function mate(one: any, other: any, now: number | null = null): boolean {
  const couple = canMate(one, other);
  if (!couple) return false;
  const [mother, father] = couple, { run } = mother.pet, ob = run.session ?? null, chance = draws(run, 'litters'), pi = mother.petzinfo;
  const child = childOf(mother.personality.genome, father.personality.genome, chance, new Genome());
  pi.litterGenes = child;
  pi.litterFemale = chance.percent(50) ? 1 : 0;
  pi.conceivedAt = Math.trunc(now ?? (ob !== null ? ob.timeNow() : Date.now() / 1000));
  const number = chance.int(0x2000) + 1, litter = ob?.geneticsLib ? looksOfLitter(mother, child, number) : null;
  pi.litterLooks = litter?.looks ?? { number };
  pi.litterTree = offspringAncestry(ancestryOf(mother), ancestryOf(father), pi.litterFemale, litter?.breed ?? null);
  for (const b of [father, mother]) vetRecord(b, 'MATE', 1, 60);
  if (ob !== null) {
    pi.litterTree.guid = identHash(`born:${ob.timeNow()}:${ob.tick}:${mother.petId}`);
    breedingHooks.savePetToDisk?.(ob, mother);
    ob.reg.set('Number Conceptions', ++ob.shl.conceptions);
    ob.expecting?.(mother);                                   // (the page loads what the young will look like)
  }
  mother.ev('conception');
  return true;
}

/** What the young will look like, and the breed they count as. */
function looksOfLitter(mother: any, child: Genome, number: number): { looks: PetLooks; breed: Uint8Array } | null {
  const { run } = mother.pet, { session: ob } = run, library: BreedLibrary = ob.geneticsLib, breeds: { id: number; module: string; breed: string; dog: number }[] = ob.downloads.petz;
  const mixed = looksOf(child, number, breeds, library, draws(run, 'litters'), fixesOf(run));
  if (mixed === null) {
    mother.ev('error', 4, 'LnzInfo::Mate', 'a breed that is not in the game');
    return null;
  }
  return { looks: { number, made: mixed.made }, breed: latin1(mixed.breeds[0]!.breed) };
}

/** A pet's family tree, with the name it has now. */
export function ancestryOf(b: any): any {
  const tree = b.petzinfo.saved?.ancestry ?? newAncestry(b);
  if ((b.ancestryName ?? null) === null) return tree;
  return { ...tree, name: letters(b.ancestryName), adopter: b.ancestryAdopter === undefined ? tree.adopter : letters(b.ancestryAdopter ?? ''), adopted: b.ancestryTime ?? tree.adopted };
}

const PUREBRED = 1, FEMALE = 2;
function offspringAncestry(mother: any, father: any, female: number, breed: Uint8Array | null): any {
  const sameBreed = mother.breed.length === father.breed.length && mother.breed.every((c: number, i: number) => c === father.breed[i]);
  const purebred = sameBreed && !!(mother.flags & father.flags & PUREBRED);
  return { guid: new Uint8Array(16), name: noText(), breed: breed ?? mother.breed, adopter: noText(), adopted: 0, born: 0, generations: Math.max(mother.generations, father.generations) + 1,
    flags: (purebred ? PUREBRED : 0) | (female ? FEMALE : 0), parent0: structuredClone(mother), parent1: structuredClone(father) };
}

export const isOffspringDue = (pi: any, now: number = Date.now() / 1000): boolean => Math.trunc((now - (pi.conceivedAt ?? 0)) / DAY) >= DAYS_TO_TERM;
