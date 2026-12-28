// A pet of ours as a file of the original's fourth game (original-writer.ts), for "Copy Petz".
//
// What it looks like goes along whole: the original, too, keeps two descriptions in a pet's file, grown and young, and
// its genes name the same ancestors by the same numbers. Which of a mixed pet's parts came from which ancestor the
// original does not write down, so that is lost; nothing there asks for it.
import { labelBytes } from '../clothes/labels';
import type { Label } from '../clothes/outfit';
import type { Rgb } from '../draw/colours';
import { emptyPortrait } from '../draw/portrait';
import type { BreedLibrary } from '../family/breed-library';
import { pad } from '../family/identity';
import { byteOf, type Letters } from '../family/letters';
import { breedsOf, descriptionsOf, type PetLooks } from '../family/pet-looks';
import { breedOfId } from '../looks/breeds';
import { writeLooks } from '../looks/write-looks';
import { latin1, text } from './bytes';
import { isWhole, readPet, type Ancestry, type Comment, type OriginalLooks, type OriginalPet, type OriginalRecord, type OriginalTrait } from './original-file';
import { writePet } from './original-writer';
import { labelOf, moduleOfBreed, moduleOfLabel, type PetFile, type PetRecord } from './pet-file';

// ---------------------------------------------------------------- letters

/** A text for the original: a byte for each letter, by family/letters.ts; `other` for those that have none. What has bytes already is as it is. */
function inBytes(of: Letters, other = ''): Uint8Array {
  if (of instanceof Uint8Array) return of;
  return Uint8Array.from([...text(of).normalize('NFC')].flatMap((c) => (c <= '\xff' ? [c.charCodeAt(0)] : [byteOf(c) ?? [...latin1(other)]].flat())));
}
/** Of a name of which nothing remains something else. */
const nameOut = (of: Letters, instead: Uint8Array): Uint8Array => { const its = inBytes(of); return of.length && !text(its).trim() ? instead : its; };
const LONGEST_NAME = 100;
/** The name that a pet can have there, which is also that of its file: as for pets that come in, what cannot be in it is left out, and one of which nothing remains has its breed's. */
function nameThere(name: string, breed: string): { readonly name: string; readonly bytes: Uint8Array } {
  const plain = name.normalize('NFC').replace(/[\\/:*?<>|"&]/g, ''), cut = (of: string): number[] => [...of].flatMap((c) => byteOf(c) ?? []).slice(0, LONGEST_NAME);
  const shown = (bytes: readonly number[]): string => new TextDecoder('windows-1252').decode(Uint8Array.from(bytes)).trim(), its = shown(cut(plain)) || shown(cut(breed)) || 'Petz';
  return { name: its, bytes: Uint8Array.from(cut(its)) };
}

// ---------------------------------------------------------------- the pet

function looksOut(looks: PetLooks, module: string | null, clothes: readonly Label[], library: BreedLibrary): OriginalLooks {
  const own = (): string[] | undefined => (module === null ? undefined : library.own({ module, number: looks.number })?.map(writeLooks));
  const [grown = '', young = ''] = descriptionsOf(looks, library) ?? own() ?? [];
  const breeds = looks.described?.breeds ?? breedsOf(looks).flatMap((id): [number, string][] => { const its = breedOfId(id); return its === null ? [] : [[id, text(labelOf(its).path)]]; });
  return { linez_1e274: latin1(grown), linez_3c4e8: latin1(young), u5a75c: looks.number, clothing_specs: labelBytes(clothes), clothing_list: breeds.map(([id, file]) => [id, latin1(file)]) };
}

/** Of a set the original forgets the second number while it reads (OB-12), and then the sum is not that of the file any more. */
const traitOut = (t: OriginalTrait): OriginalTrait => (t.bool ? { ...t, spread: 0 } : t);
/** (It has two of these flags in the file.) */
const familyOut = (t: Ancestry): Ancestry => ({ ...t, name: nameOut(t.name, t.breed), adopter: nameOut(t.adopter, latin1('?')), flags: t.flags & 3, parent0: t.parent0 && familyOut(t.parent0), parent1: t.parent1 && familyOut(t.parent1) });

const commentOut = ({ text: words, time }: Comment): Comment => ({ text: inBytes(words, '?'), time });

function recordOut({ looks, clothes, pregnancy: litter, dependent_pet: baby, ...p }: PetRecord, module: string | null, library: BreedLibrary): OriginalRecord {
  const breed = ({ breed: its }: Ancestry): string | null => moduleOfBreed(text(its));
  return {
    ...p, thumb_ptr: 0, text: nameOut(p.text, latin1('?')), comment: commentOut(p.comment), comments: p.comments.map(commentOut), lnz: looksOut(looks, module, clothes, library), ancestry: familyOut(p.ancestry),
    pregnancy: litter && { genome: litter.genome, lnz: looksOut(litter.looks, breed(litter.ancestry), [], library), ancestry: familyOut(litter.ancestry), conceived: litter.conceived, offspring_female: litter.offspring_female },
    sprite_attitudes: p.sprite_attitudes.map(traitOut), goal_attitudes: p.goal_attitudes.map(traitOut), dependent_pet: baby && recordOut(baby, breed(baby.ancestry), library),
  };
}

function toOriginal({ loadinfo, petzinfo, thumbs }: PetFile, name: Uint8Array, library: BreedLibrary, palette: readonly Rgb[]): OriginalPet & { petzinfo: OriginalRecord } {
  const its = recordOut(petzinfo, moduleOfLabel(loadinfo), library), portraits = petzinfo.dependent_pet ? 2 : 1;
  return { loadinfo: { ...loadinfo, name: pad(name, loadinfo.name.length) }, petzinfo: { ...its, ancestry: { ...its.ancestry, name } },
    // (without one the original takes the file for damaged)
    thumbs: Array.from({ length: portraits }, (_, i) => thumbs[i] ?? emptyPortrait(palette)) };
}

const isSame = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
/** A file for the original, and what it has to be called: the pet has its name from that. Throws when it does not come out whole. */
export function copyForOriginal(pet: PetFile, name: string, library: BreedLibrary, palette: readonly Rgb[]): { readonly file: string; readonly bytes: Uint8Array } {
  const as = nameThere(name, text(pet.loadinfo.breed)), bytes = writePet(toOriginal(pet, as.bytes, library, palette)), again = readPet(bytes);
  if (!isWhole(again) || !isSame(writePet({ ...again, petzinfo: again.petzinfo! }), bytes)) throw new Error('the pet does not come out of the original\'s file as it went in');
  return { file: `${as.name}.pet`, bytes };
}
