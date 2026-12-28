// The game's own texts, and what is put into them.

type Talking = { petzString(id: number): string };
/** (What lies in the game's tables as "\r" is the end of a line.) */
export const textOf = (game: Talking, id: number): string => game.petzString(id).replace(/\\r/g, '\r');
/** "%s the %s", with what goes into the holes. */
export function filled(text: string, ...into: readonly (string | number)[]): string {
  let next = 0;
  return text.replace(/%[sd]/g, (hole) => (next < into.length ? String(into[next++]) : hole));
}
/** "Rex the Dalmatian" */
export const nameAndBreed = (game: Talking, name: string, breed: string): string => filled(textOf(game, 7001), name, breed);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const dayAndYear = (day: Date): string => `${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}, ${day.getUTCFullYear()}`;
