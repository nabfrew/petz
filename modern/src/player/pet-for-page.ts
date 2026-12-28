// What of a pet goes into a page for all the web: how it looks and is, and what it wears. Not who its owner is, what he
// wrote about it, whose its family was, or the young that it has or expects.
import type { Rgb } from '@/sim/draw/colours';
import type { BreedLibrary } from '@/sim/family/breed-library';
import { latin1 } from '@/sim/files/bytes';
import { readFile } from '@/sim/files/household-files';
import type { Ancestry } from '@/sim/files/original-file';
import { writePetFile } from '@/sim/files/pet-file';

const nobody = latin1('');
const itself = (its: Ancestry): Ancestry => ({ ...its, adopter: nobody, parent0: null, parent1: null });

/** `file`: a pet's, ours or the original's. */
export function petForPage(file: Uint8Array, library: BreedLibrary, palette: readonly Rgb[]): Uint8Array {
  const { loadinfo, petzinfo, thumbs } = readFile(file, library, palette);
  return writePetFile({ loadinfo, thumbs: thumbs.slice(0, 1),
    petzinfo: { ...petzinfo, pregnancy: null, dependent_pet: null, text: nobody, comment: { ...petzinfo.comment, text: nobody }, comments: petzinfo.comments.map((c) => ({ ...c, text: nobody })), ancestry: itself(petzinfo.ancestry) } }, library, palette);
}
