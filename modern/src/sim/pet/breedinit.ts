// The breeds and tricks in the shape the faithful version's modules know them in (breedinit.js), as far as they still look.
import { BREEDS, type Breed } from '../looks/breeds';
import { TRICKS, type Trick } from '../mind/tricks';

const entry = (module: string, b: Breed) => ({
  initPet: { female: b.females },
  breedFrames: b.frames ?? null,
  icons: b.icons ?? null,
  isCatz: b.odd ? false : null, isDogz: b.odd ? false : null,
  postureLayer: b.gait ?? 0,
  goals: module === 'Catz/Bunny' ? [{ cls: 20118, name: 'bunnyStuff', flag: 78, fourcc: 'DEF ' }] : [],    // (its number counts; it never starts)
});

export const BREED_INIT = Object.fromEntries(Object.entries(BREEDS).map(([module, b]) => [module, entry(module, b)]));

export const tricksRow = ({ plan, movement = -1, mastered = -1, turn = -1 }: Trick): number[] => [plan, movement, mastered, turn, 0];
/** A trick as a pet remembers it: with how well it knows it. */
export const trickRow = (trick: Trick): number[] => [...tricksRow(trick).slice(0, 4), 10];
export const TRICK_TABLES = TRICKS.map(({ dog, dogPlus, cat }) => ({ dog: dog.map(tricksRow), dogPlus: dogPlus.map(tricksRow), cat: cat.map(tricksRow) }));
