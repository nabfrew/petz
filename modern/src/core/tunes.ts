// The player's own tunes for the music box: their names, and their order among the game's. A tune is known by its file,
// whose name without the ending is what the tune is called, as in the original, where they were files in a folder.

/** The game's own, in the folder Songz. */
export const GAME_TUNES = ['Blinky', 'Calypso', 'Circus', 'Country', 'Dance', 'Happy', 'Leopardy', 'LoveAccordian', 'LovePiano', 'LoveStrings', 'Lullaby', 'Patio', 'Plinky', 'Pop', 'Rap', 'Rock', 'Spy'];
/** What the game writes down for a tune of the player's begins with this; for one of its own, with "Songz/". */
export const OWN_TUNES = 'Own tunes/';
const LONGEST_NAME = 60;
/** What a file's name could not have, and what cannot be seen or turns the writing round. */
const NOT_IN_NAMES = /[\\/:*?<>|"\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

const endingOf = (file: string): string => /\.[a-z0-9]{1,5}$/i.exec(file)?.[0] ?? '';
export const tuneName = (file: string): string => file.slice(0, file.length - endingOf(file).length);
export const cleanTuneName = (name: string): string => [...name.replace(NOT_IN_NAMES, '').trim()].slice(0, LONGEST_NAME).join('').trim();

/** To these pets fall in love more easily: the game goes by the name. */
export const isLoveTune = (name: string): boolean => name.slice(0, 4).toUpperCase() === 'LOVE';

/** As a folder lists them: capitals make no difference. */
export const byTuneName = (a: string, b: string): number => { const [x, y] = [a.toUpperCase(), b.toUpperCase()]; return x < y ? -1 : x > y ? 1 : 0; };

/** The file for a tune to be called `name`, with the ending of `file`. Where one of `taken` is called so already it gets a number. */
export function tuneFile(name: string, file: string, taken: Iterable<string>): string {
  const names = new Set([...taken].map((n) => n.toUpperCase())), clean = cleanTuneName(name) || 'Tune';
  let free = clean;
  for (let k = 2; names.has(free.toUpperCase()); k++) free = `${clean} (${k})`;
  return free + endingOf(file).toLowerCase();
}
