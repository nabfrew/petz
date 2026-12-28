// What a pet's file says, whichever of the two forms it has: for comparing our engine with the faithful version. The faithful version's is
// brought into our form for that, the way the pets of earlier versions are; and mixed pets, whose making the faithful version's
// files do not tell, are compared by what they look like.
import type { Rgb } from '@/sim/draw/colours';
import type { BreedLibrary } from '@/sim/family/breed-library';
import { breedsOf, descriptionsOf, type PetLooks } from '@/sim/family/pet-looks';
import { readOriginal } from '@/sim/files/from-original';
import { isOurs, readPetFile, writePetFile, type PetFile, type PetRecord } from '@/sim/files/pet-file';

function seen(looks: PetLooks, library: BreedLibrary): PetLooks {
  const texts = descriptionsOf(looks, library);
  return texts ? { number: looks.number, described: { grown: texts[0], young: texts[1], breeds: breedsOf(looks).map((id) => [id, '']) } } : looks;
}
const plain = (p: PetRecord, library: BreedLibrary): PetRecord => ({ ...p, looks: seen(p.looks, library), pregnancy: p.pregnancy && { ...p.pregnancy, looks: seen(p.pregnancy.looks, library) },
  dependent_pet: p.dependent_pet && plain(p.dependent_pet, library) });

export const readEither = (file: Uint8Array, library: BreedLibrary, palette: readonly Rgb[]): PetFile => (isOurs(file) ? readPetFile(file, library, palette) : readOriginal(file, library));
/** By the parts of our form. */
export function petContents(file: Uint8Array, library: BreedLibrary, palette: readonly Rgb[]): Record<string, unknown> {
  const pet = readEither(file, library, palette);
  return JSON.parse(new TextDecoder().decode(writePetFile({ ...pet, petzinfo: plain(pet.petzinfo, library) }, library, palette)));
}
