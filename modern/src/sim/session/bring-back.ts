// The pets that ran away or were given back, and how the player gets one back (CH-38). In the original he copies its file
// from "RunAway Petz" or "Returned Petz" into "Adopted Petz", and the game takes it in as it is (0x0048C180): with the same
// neglect too, so that one that ran away does so again when it is called. Here such a one comes back just short of that.
import { cstr } from '../family/identity';
import { entryFor, getBreedText, getIsRunaway, isOfOtherGame, readFile } from '../files/household-files';
import { readLeft, type How } from '../files/left-pets';
import type { PetFile } from '../files/pet-file';
import { TooManyPets, join } from './bring-pets';
import { Need } from '../mind/words';
import type { Task } from './asking';
import type { Game } from './game';
import type { Entry } from './pets';
import { nameAndBreed } from './words';

export interface LeftPet {
  /** Its file. */
  readonly key: string;
  readonly name: string;
  /** null: the file is damaged, and nothing more is known. */
  readonly pet: { readonly text: string; readonly how: How; /** In seconds since 1970. */ readonly when: number; /** It had enough: it comes back calmed, but not by much. */ readonly isAngry: boolean; readonly withYoung: boolean; readonly portrait: Uint8Array | null } | null;
}

/** As many numbers as there are for pets (3000 to 3999). */
const MOST = 1000;
/** How far below its own limit the neglect of one is that had enough, when it comes back. Not at none: that would make running away a way to be forgiven. */
const CALMED_BY = 10;
/** The original's second pet of a name is "Rex2". */
const SECOND = 2;

const nameOf = (key: string): string => key.replace(/\.pet$/i, '');
const read = (game: Game, key: string): { how: How; when: number; pet: PetFile } => {
  const { how, when, pet } = readLeft(game.left.get(key)!);
  return { how, when, pet: readFile(pet, game.geneticsLib, game.pal) };
};

/** One that ran away had enough, whatever its file says: that is as it was last saved, maybe before the last straw. A mother with her baby forgives by herself. */
function calm(how: How, { petzinfo: { pod, dependent_pet } }: PetFile): boolean {
  const leavesAt: number = pod.runaway_limit;
  if (how !== 'ranAway' && (dependent_pet || leavesAt > pod.biorhythms[Need.neglect]!)) return false;
  pod.biorhythms[Need.neglect] = Math.max(0, leavesAt - CALMED_BY);
  return true;
}

/** Its game is not installed: it can be in the list, but not come back. */
class OtherGame extends Error {}

/** The last one that left first. */
export function petsThatLeft(game: Game): LeftPet[] {
  const all = [...game.left.keys()].map((key): LeftPet => {
    try {
      const { how, when, pet } = read(game, key), name = cstr(pet.loadinfo.name), e: Entry = entryFor(game, name, pet), withYoung = !!e.petzinfo.dependent_pet;
      return { key, name, pet: { text: nameAndBreed(game, name, getBreedText(game, e)), how, when, isAngry: game.neglect !== 'off' && (how === 'ranAway' || getIsRunaway(e)), withYoung, portrait: e.thumb } };
    } catch { return { key, name: nameOf(key), pet: null }; }
  });
  return all.sort((a, b) => (b.pet?.when ?? 0) - (a.pet?.when ?? 0));
}

export function* bringBack(game: Game, key: string): Task {
  const { shl } = game, title = 'Bring Back Petz';
  if (shl.dialogsOpen || !game.left.has(key)) return;
  shl.dialogsOpen += 1;
  let name = nameOf(key), text: string;
  try {
    const { how, pet } = read(game, key);
    name = cstr(pet.loadinfo.name);
    if (isOfOtherGame(shl.product, pet.loadinfo.load_type)) throw new OtherGame(pet.loadinfo.load_type ? 'Dogz' : 'Catz');
    const isCalmed = calm(how, pet);
    // (both at once: it is never in neither, nor in both)
    const [e]: Entry[] = yield* join(game, pet, name, { isTried: false, second: SECOND, joined: () => { game.left.delete(key); } });
    text = `${e.name} is back. You will find ${e.name} in the carrying case.`;
    if (e.name !== name) text = `${name} is back. Another of your Petz has that name now, so this one is called ${e.name}. "Rename Petz" in the Petz menu gives it another name.\n\nYou will find ${e.name} in the carrying case.`;
    if (isCalmed && game.neglect !== 'off') text += `\n\n${e.name} still feels neglected, and will run away again soon if nobody plays with it and feeds it.`;
  } catch (error) {
    if (!(error instanceof TooManyPets || error instanceof OtherGame)) console.error(error);
    text = error instanceof OtherGame ? `${name} is one of the ${error.message}, and that game is not installed here. ${name} stays in the list until it is.` : error instanceof TooManyPets ? `There is no room for ${name}: you can have ${MOST} Petz, the young ones counted. ${name} stays in the list.` : `${name} could not be brought back. ${name} stays in the list.`;
  }
  game.dlg.skipFrames += 1;
  yield { kind: 'message', caption: title, text };
  shl.dialogsOpen -= 1;
}
