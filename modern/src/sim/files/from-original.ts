// A pet out of a file of the original, or of the faithful version, whose form this game had too until it got its own.
//
// A purebred pet comes over exactly: its number says which variants of its breed it has. Of a mixed one the file has
// only what became of it, not which ancestor each part came from; it keeps that, and its children are put together anew.
import { readLabels } from '../clothes/labels';
import type { BreedLibrary } from '../family/breed-library';
import { ANCESTOR_GENES, Look } from '../family/looks-genes';
import type { PetLooks } from '../family/pet-looks';
import { BREEDS } from '../looks/breeds';
import { writeLooks } from '../looks/write-looks';
import { Part } from '../mind/genes';
import { text } from './bytes';
import { isWhole, readPet, type OriginalGenome, type OriginalLooks, type OriginalRecord } from './original-file';
import type { Rgb } from '../draw/colours';
import { moduleOfBreed, moduleOfLabel, readPetFile, writePetFile, type PetFile, type PetRecord } from './pet-file';

/** Does every gene for its looks name the pet itself? */
function isItsOwnAncestor({ a, b }: OriginalGenome, module: string, number: number): boolean {
  return [a, b].every((set) => [Look.whole, ...ANCESTOR_GENES].every((gene) => { const g = set[Part.looks]![gene]; return g?.value === BREEDS[module]!.id && g.spread === number; }));
}

function looksFrom({ linez_1e274, linez_3c4e8, u5a75c: number, clothing_list }: OriginalLooks, of: { module: string | null; number: number; genome: OriginalGenome }, library: BreedLibrary): PetLooks {
  const [grown, young] = [linez_1e274, linez_3c4e8].map((t) => text(t).replaceAll('\r', '')) as [string, string];
  if (!grown && !young) return { number };
  // (the Bunny and the Pig have no genes for their looks, and never young)
  if (of.module !== null && of.number !== 0 && (BREEDS[of.module]!.odd || isItsOwnAncestor(of.genome, of.module, of.number))) {
    const own = library.own({ module: of.module, number: of.number })?.map(writeLooks);
    if (own && own[0] === grown && own[1] === young) return { number };
  }
  return { number, described: { grown, young, breeds: clothing_list.map(([id, file]) => [id, text(file)]) } };
}

export function recordFrom({ lnz, pregnancy, dependent_pet: baby, ...rest }: OriginalRecord, module: string | null, library: BreedLibrary): PetRecord {
  const breed = (tree: { breed: Uint8Array }): string | null => moduleOfBreed(text(tree.breed));
  return {
    ...rest, looks: looksFrom(lnz, { module, number: rest.pod.f4c!, genome: rest.genome }, library), clothes: readLabels(lnz.clothing_specs),
    pregnancy: pregnancy && { genome: pregnancy.genome, ancestry: pregnancy.ancestry, conceived: pregnancy.conceived, offspring_female: pregnancy.offspring_female,
      looks: looksFrom(pregnancy.lnz, { module: breed(pregnancy.ancestry), number: pregnancy.lnz.u5a75c, genome: pregnancy.genome }, library) },
    dependent_pet: baby && recordFrom(baby, breed(baby.ancestry), library),
  };
}

/** Throws when the file is not whole, or is none of the fourth game's. */
export function readOriginal(file: Uint8Array, library: BreedLibrary): PetFile {
  const pet = readPet(file);
  if (!isWhole(pet)) throw new Error('the pet\'s file is damaged');
  return { loadinfo: pet.loadinfo, petzinfo: recordFrom(pet.petzinfo!, moduleOfLabel(pet.loadinfo), library), thumbs: pet.thumbs };
}

const isSame = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
/** As a file of ours. Throws when the same would not come out of it again. */
export function writeSafely(pet: PetFile, library: BreedLibrary, palette: readonly Rgb[]): Uint8Array {
  const ours = writePetFile(pet, library, palette);
  if (!isSame(writePetFile(readPetFile(ours, library, palette), library, palette), ours)) throw new Error('the pet does not come out of its file as it went in');
  return ours;
}
/** In our form. Throws when it is damaged. */
export const converted = (file: Uint8Array, library: BreedLibrary, palette: readonly Rgb[]): Uint8Array => writeSafely(readOriginal(file, library), library, palette);
