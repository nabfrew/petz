// The looks of pets of mixed breed: each has its own, so what its body is made of can only be loaded once they are known
// (a "kit", which goes by a name). A litter's are known from the day it is conceived.
import { breedLnz } from './identity';
import { breedOf, readFile } from '../files/household-files';
import type { PetRecord } from '../files/pet-file';
import { kitName, newbornLnz } from './kit-names';
import type { BreedLibrary } from './breed-library';
import { readText, type Breed, type Household, type Resident, type Tree } from './household';
import { descriptionsOf, isMixed, type PetLooks } from './pet-looks';

type Manifest = Household['manifest'];

/** The files that say what a pet looks like: grown, and as a young one (null: as its breed does). A mixed pet's are made up here. */
export function looksOfPet(manifest: Manifest, module: string, looks: PetLooks | null | undefined, library: BreedLibrary | null | undefined): [grown: string, young: string | null] {
  const [grown, young] = descriptionsOf(looks, library) ?? [];
  return [newbornLnz(module, grown) ?? breedLnz(manifest, module), newbornLnz(module, young)];
}

const ofBreed = (petz: readonly Breed[], tree: Tree | null | undefined): Breed | null => petz.find((d) => d.breed === readText(tree?.breed)) ?? null;

/** What a mother's litter will need; null: only what its breed has. */
export function kitOfLitter({ manifest, downloads, geneticsLib }: Household, { petzinfo: { litterTree: tree, litterLooks: looks } }: Resident): string | null {
  const breed = ofBreed(downloads.petz, tree);
  return breed && isMixed(looks) ? kitName(looksOfPet(manifest, breed.module, looks, geneticsLib)) : null;
}

/** What the mixed pets in these files need: they themselves, their unborn, the babies they look after. */
export function kitsOfPets(files: ReadonlyMap<string, Uint8Array>, manifest: Manifest, petz: readonly Breed[], library: BreedLibrary): string[] {
  const kits = new Set<string>();
  const add = (breed: Breed | null, looks: PetLooks): void => { if (breed && isMixed(looks)) kits.add(kitName(looksOfPet(manifest, breed.module, looks, library))); };
  for (const bytes of files.values()) {
    let pet: { loadinfo: { path: Uint8Array }; petzinfo: PetRecord };
    try { pet = readFile(bytes, library, []); } catch { continue; }
    const { looks, pregnancy, dependent_pet: baby } = pet.petzinfo;
    add(breedOf(petz, pet.loadinfo), looks);
    if (pregnancy) add(ofBreed(petz, pregnancy.ancestry), pregnancy.looks);
    if (baby) add(ofBreed(petz, baby.ancestry), baby.looks);
  }
  return [...kits];
}
