// Pets that were saved before the game had a form of its own for them (storage.ts, format 1) are brought into it. What
// they were made from is kept in the folder 'older'; both are written at once.
import type { Rgb } from '@/platform/assets';
import { addFile } from '@/platform/storage';
import type { BreedLibrary } from '@/sim/family/breed-library';
import { converted } from '@/sim/files/from-original';
import { isOurs } from '@/sim/files/pet-file';

/** The names of the files that could not be: they stay as they are, and the session puts them out of the way and says so. */
export function convertOlderPets({ pets, older }: { pets: Map<string, Uint8Array>; older: Map<string, Uint8Array> }, library: BreedLibrary, palette: readonly Rgb[]): Set<string> {
  const unusable = new Set<string>();
  for (const [name, file] of [...pets]) {
    if (isOurs(file)) continue;
    try {
      const ours = converted(file, library, palette);
      addFile(older, name, file);
      pets.set(name, ours);
    } catch { unusable.add(name); }
  }
  return unusable;
}
